import fs from 'node:fs';
import path from 'node:path';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { V0ID_ROOT, getNexus, getRouterModule, getToolsModule, resolveProjectDir } from './v0idServer';

const execFileAsync = promisify(execFile);

export const WINDOWS_TASK_NAME = 'V0id_OS_Daily_Routine';
export const DAILY_PID_FILE = path.join(V0ID_ROOT, 'v0id_daily.pid');
export const DAILY_LOG_FILE = path.join(V0ID_ROOT, 'daily_runner.log');

export interface WindowsTaskStatus {
  supported: boolean;
  exists: boolean;
  taskName: string;
  state: string;
  enabled: boolean;
  scheduleTime: string | null;
  nextRunTime: string | null;
  lastRunTime: string | null;
  lastTaskResult: number | null;
  error?: string;
}

export function isDailyRoutineRunning(): { running: boolean; pid: number | null } {
  if (!fs.existsSync(DAILY_PID_FILE)) return { running: false, pid: null };
  try {
    const pid = parseInt(fs.readFileSync(DAILY_PID_FILE, 'utf8').trim(), 10);
    if (!pid || Number.isNaN(pid)) return { running: false, pid: null };
    process.kill(pid, 0);
    return { running: true, pid };
  } catch {
    try { fs.unlinkSync(DAILY_PID_FILE); } catch {}
    return { running: false, pid: null };
  }
}

export function readDailyRunnerLog(): string {
  if (!fs.existsSync(DAILY_LOG_FILE)) return '';
  try {
    return fs.readFileSync(DAILY_LOG_FILE, 'utf8').split(/\r?\n/).slice(-50).join('\n').trim();
  } catch {
    return '';
  }
}

let winTaskCache: { data: WindowsTaskStatus; ts: number } | null = null;
const WIN_TASK_CACHE_TTL_MS = 30_000;

export function getWindowsDailyTaskStatus(forceRefresh = false): WindowsTaskStatus {
  if (!forceRefresh && winTaskCache && (Date.now() - winTaskCache.ts) < WIN_TASK_CACHE_TTL_MS) {
    return winTaskCache.data;
  }
  if (process.platform !== 'win32') {
    return {
      supported: false,
      exists: false,
      taskName: WINDOWS_TASK_NAME,
      state: 'UNSUPPORTED',
      enabled: false,
      scheduleTime: null,
      nextRunTime: null,
      lastRunTime: null,
      lastTaskResult: null
    };
  }

  const psScript = `
$ErrorActionPreference = 'SilentlyContinue'
$t = Get-ScheduledTask -TaskName '${WINDOWS_TASK_NAME}'
if (-not $t) { '{"exists":false}'; exit 0 }
$info = Get-ScheduledTaskInfo -TaskName '${WINDOWS_TASK_NAME}'
$trig = $t.Triggers | Select-Object -First 1
$startBoundary = if ($trig -and $trig.StartBoundary) { [string]$trig.StartBoundary } else { '' }
$timeStr = if ($startBoundary -match 'T(\\d{2}:\\d{2})') { $Matches[1] } else { '' }
[PSCustomObject]@{
  exists = $true
  state = [string]$t.State
  enabled = [bool]$t.Settings.Enabled
  scheduleTime = $timeStr
  nextRunTime = if ($info.NextRunTime -and $info.NextRunTime.Year -gt 1999) { $info.NextRunTime.ToString('yyyy-MM-dd HH:mm') } else { $null }
  lastRunTime = if ($info.LastRunTime -and $info.LastRunTime.Year -gt 1999) { $info.LastRunTime.ToString('yyyy-MM-dd HH:mm') } else { $null }
  lastTaskResult = [int]$info.LastTaskResult
} | ConvertTo-Json -Compress
`.trim();

  try {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
      encoding: 'utf8',
      timeout: 12000,
      windowsHide: true
    }).trim();
    const parsed = JSON.parse(out || '{"exists":false}');
    if (!parsed.exists) {
      const notFound: WindowsTaskStatus = {
        supported: true,
        exists: false,
        taskName: WINDOWS_TASK_NAME,
        state: 'NOT_REGISTERED',
        enabled: false,
        scheduleTime: null,
        nextRunTime: null,
        lastRunTime: null,
        lastTaskResult: null
      };
      winTaskCache = { data: notFound, ts: Date.now() };
      return notFound;
    }
    const status: WindowsTaskStatus = {
      supported: true,
      exists: true,
      taskName: WINDOWS_TASK_NAME,
      state: parsed.state || 'Ready',
      enabled: Boolean(parsed.enabled),
      scheduleTime: parsed.scheduleTime || null,
      nextRunTime: parsed.nextRunTime || null,
      lastRunTime: parsed.lastRunTime || null,
      lastTaskResult: typeof parsed.lastTaskResult === 'number' ? parsed.lastTaskResult : null
    };
    winTaskCache = { data: status, ts: Date.now() };
    return status;
  } catch (err: any) {
    return {
      supported: true,
      exists: false,
      taskName: WINDOWS_TASK_NAME,
      state: 'ERROR',
      enabled: false,
      scheduleTime: null,
      nextRunTime: null,
      lastRunTime: null,
      lastTaskResult: null,
      error: err.message
    };
  }
}

export function syncWindowsDailyTask(scheduleTime = '04:00', enabled = true): { ok: boolean; status: WindowsTaskStatus; error?: string } {
  if (process.platform !== 'win32') {
    return { ok: false, status: getWindowsDailyTaskStatus(), error: 'Agendador do Windows disponivel apenas no Windows.' };
  }

  const cleanTime = String(scheduleTime || '04:00').trim();
  if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(cleanTime)) {
    return { ok: false, status: getWindowsDailyTaskStatus(), error: 'Horario invalido. Use formato HH:MM (ex: 04:00).' };
  }

  const nodePath = process.execPath;
  const scriptPath = path.join(V0ID_ROOT, 'v0id_daily_routine.mjs');

  const psScript = `
$ErrorActionPreference = 'Stop'
$taskName = '${WINDOWS_TASK_NAME}'
$action = New-ScheduledTaskAction -Execute $env:V0ID_NODE_EXE -Argument ('"' + $env:V0ID_DAILY_SCRIPT + '" --trigger=scheduled') -WorkingDirectory $env:V0ID_ROOT_DIR
$trigger = New-ScheduledTaskTrigger -Daily -At '${cleanTime}'
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 20) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'V0id OS: Auto-Forge viral, Research diario, Security Scan e Propostas de Auto-Melhora (com aprovacao obrigatoria)' -Force | Out-Null
if ($env:V0ID_TASK_ENABLED -eq '0') {
  Disable-ScheduledTask -TaskName $taskName | Out-Null
} else {
  Enable-ScheduledTask -TaskName $taskName | Out-Null
}
Write-Output 'OK'
`.trim();

  try {
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
      encoding: 'utf8',
      timeout: 15000,
      windowsHide: true,
      env: {
        ...process.env,
        V0ID_NODE_EXE: nodePath,
        V0ID_DAILY_SCRIPT: scriptPath,
        V0ID_ROOT_DIR: V0ID_ROOT,
        V0ID_TASK_ENABLED: enabled ? '1' : '0'
      }
    });
    return { ok: true, status: getWindowsDailyTaskStatus(true) };
  } catch (err: any) {
    return { ok: false, status: getWindowsDailyTaskStatus(true), error: (err.stderr || err.message || 'Falha ao registrar tarefa no Windows').slice(0, 300) };
  }
}

export function spawnDailyRoutineNow(trigger = 'manual'): { started: boolean; pid: number | null; message: string } {
  const cur = isDailyRoutineRunning();
  if (cur.running) {
    return { started: false, pid: cur.pid, message: `Rotina diaria ja esta rodando (PID ${cur.pid}).` };
  }
  const scriptPath = path.join(V0ID_ROOT, 'v0id_daily_routine.mjs');
  const outFd = fs.openSync(DAILY_LOG_FILE, 'w');
  try {
    const child = spawn(process.execPath, [scriptPath, `--trigger=${trigger}`], {
      cwd: V0ID_ROOT,
      detached: true,
      windowsHide: true,
      env: { ...process.env, V0ID_DAILY_STDOUT_REDIRECTED: '1' },
      stdio: ['ignore', outFd, outFd]
    });
    child.unref();
    return { started: true, pid: child.pid || null, message: '🚀 Rotina diaria (Auto-Forge + Research + Security Scan + Auto-Melhora) iniciada em segundo plano!' };
  } finally {
    try { fs.closeSync(outFd); } catch {}
  }
}

// =========================================================================
// MOTOR DE CRON IN-APP PARA cron_flows (executa fluxos agendados enquanto o app esta aberto)
// =========================================================================
function isFlowDue(flow: any, now: Date): boolean {
  if (!flow || !flow.active) return false;
  const sched = String(flow.schedule || 'manual').trim().toLowerCase();
  if (!sched || sched === 'manual') return false;

  const lastRunMs = flow.last_run ? Date.parse(flow.last_run.includes('T') ? flow.last_run : `${flow.last_run.replace(' ', 'T')}Z`) : 0;

  // Formato: every:30m ou every:2h
  const everyMatch = sched.match(/^every:(\d+)(m|h)$/);
  if (everyMatch) {
    const amount = parseInt(everyMatch[1], 10);
    const intervalMs = everyMatch[2] === 'h' ? amount * 3600_000 : amount * 60_000;
    if (intervalMs < 60_000) return false;
    return !lastRunMs || (now.getTime() - lastRunMs) >= intervalMs;
  }

  // Formato: daily ou daily@HH:MM
  const dailyMatch = sched.match(/^daily(?:@(\d{2}):(\d{2}))?$/);
  if (dailyMatch) {
    const targetH = dailyMatch[1] ? parseInt(dailyMatch[1], 10) : 4;
    const targetM = dailyMatch[2] ? parseInt(dailyMatch[2], 10) : 0;
    const todayTarget = new Date(now.getFullYear(), now.getMonth(), now.getDate(), targetH, targetM, 0, 0);
    if (now.getTime() < todayTarget.getTime()) return false;
    return !lastRunMs || lastRunMs < todayTarget.getTime();
  }

  return false;
}

export function ensureInAppCronTicker() {
  const g = globalThis as any;
  if (g.__v0idInAppCronTicker) return;

  const tick = async () => {
    if (g.__v0idCronTickBusy) return;
    g.__v0idCronTickBusy = true;
    try {
      const nexus = await getNexus();
      const { analyzeCommand, redactSecrets } = await getToolsModule();
      const now = new Date();
      const flows = nexus.getCronFlows();
      for (const flow of flows) {
        if (!isFlowDue(flow, now)) continue;
        const targetDir = (await resolveProjectDir(flow.project_id)) || V0ID_ROOT;
        try {
          if (flow.trigger_type === 'prompt') {
            const { OmniRouter } = await getRouterModule();
            const router = new OmniRouter({ activeProject: flow.project_id });
            const r = await router.route(flow.payload, { fastResponse: true, noHibernationWait: true });
            nexus.recordCronFlowRun(flow.id, 'ok', `[${r.providerUsed}] ${r.text}`);
          } else {
            const verdict = analyzeCommand(flow.payload, { selfPid: process.pid, parentPid: process.ppid });
            if (verdict.verdict === 'block' || verdict.verdict === 'approve') {
              nexus.logSecurityEvent({
                projectId: flow.project_id,
                severity: verdict.verdict === 'block' ? 'critical' : 'warn',
                category: verdict.ruleId || 'CRON_FIREWALL',
                detail: `Cron "${flow.name}" bloqueado (${verdict.verdict}): ${verdict.reason}`,
                actionTaken: 'blocked'
              });
              nexus.recordCronFlowRun(flow.id, 'blocked', `Bloqueado em modo autônomo [${verdict.ruleId}]: ${verdict.reason}`);
              continue;
            }
            const { stdout, stderr } = await execFileAsync(
              'powershell.exe',
              ['-NoProfile', '-NonInteractive', '-Command', flow.payload],
              { cwd: targetDir, encoding: 'utf8', timeout: 30000, windowsHide: true }
            );
            nexus.recordCronFlowRun(flow.id, 'ok', redactSecrets([stdout, stderr].filter(Boolean).join('\n').trim() || 'Executado sem saida.'));
          }
        } catch (err: any) {
          nexus.recordCronFlowRun(flow.id, 'error', String(err.message || err).slice(0, 1000));
        }
      }
    } catch {} finally {
      g.__v0idCronTickBusy = false;
    }
  };

  g.__v0idInAppCronTicker = setInterval(tick, 60_000);
  if (typeof g.__v0idInAppCronTicker.unref === 'function') {
    g.__v0idInAppCronTicker.unref();
  }
}
