import type { NextApiRequest, NextApiResponse } from 'next';
import fs from 'node:fs';
import path from 'node:path';
import { execFile, execFileSync, spawn, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { V0ID_ROOT, getNexus, getToolsModule, getRouterModule, getScannerModule, resolveProjectDir, safeResolve } from '../../lib/v0idServer';
import {
  ensureInAppCronTicker,
  getWindowsDailyTaskStatus,
  isDailyRoutineRunning,
  readDailyRunnerLog,
  spawnDailyRoutineNow,
  syncWindowsDailyTask
} from '../../lib/dailyScheduler';

const execFileAsync = promisify(execFile);
const PID_FILE = path.join(V0ID_ROOT, 'v0id_loop.pid');
const STOP_FILE = path.join(V0ID_ROOT, 'v0id_loop.stop');
const LOG_FILE = path.join(V0ID_ROOT, 'EVOLUTION_LOG.md');
const RUNNER_LOG = path.join(V0ID_ROOT, 'loop_runner.log');

function isLoopRunning(): { running: boolean; pid?: number } {
  if (!fs.existsSync(PID_FILE)) return { running: false };
  try {
    const pid = parseInt(fs.readFileSync(PID_FILE, 'utf8').trim(), 10);
    if (!pid || isNaN(pid)) return { running: false };
    process.kill(pid, 0);
    return { running: true, pid };
  } catch {
    try { fs.unlinkSync(PID_FILE); } catch {}
    return { running: false };
  }
}

function getRecentLogs(): string {
  let output = '';
  if (fs.existsSync(LOG_FILE)) {
    try {
      const content = fs.readFileSync(LOG_FILE, 'utf8').trim();
      if (content) output += `📜 [HISTÓRICO CONSOLIDADO (EVOLUTION_LOG.md)]\n${content.split('\n').slice(-20).join('\n')}\n\n`;
    } catch {}
  }
  if (fs.existsSync(RUNNER_LOG)) {
    try {
      const runnerContent = fs.readFileSync(RUNNER_LOG, 'utf8').trim();
      if (runnerContent) output += `⚡ [STREAMING AO VIVO DO MOTOR]\n${runnerContent.split('\n').slice(-45).join('\n')}`;
    } catch {}
  }
  return output.trim() || 'Nenhum log de evolução gerado ainda. Clique em "Iniciar Loop de Auto-Melhoria" para começar.';
}

function listCheckpoints(): Array<{ tag: string; commit: string; date: string; subject: string }> {
  try {
    const raw = execFileSync(
      'git',
      ['for-each-ref', '--sort=-creatordate', '--format=%(refname:short)|%(objectname:short)|%(creatordate:short)|%(contents:subject)', 'refs/tags'],
      { cwd: V0ID_ROOT, encoding: 'utf8', windowsHide: true }
    ).trim();
    if (!raw) return [];
    return raw.split(/\r?\n/).slice(0, 20).map(line => {
      const [tag, commit, date, subject] = line.split('|');
      return { tag: tag || '', commit: commit || '', date: date || '', subject: subject || '' };
    }).filter(x => x.tag);
  } catch {
    return [];
  }
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  const nexus = await getNexus();
  const { ensureGitInPath, analyzeCommand, redactSecrets } = await getToolsModule();
  ensureGitInPath();
  ensureInAppCronTicker();

  // 1. GET: Status do loop, rotina diaria 04:00 (Windows Task), fila de auto-melhora, checkpoints e fluxos
  if (req.method === 'GET') {
    try {
      const { running, pid } = isLoopRunning();
      const recentLogs = getRecentLogs();
      const dailyState = isDailyRoutineRunning();
      const dailyLog = readDailyRunnerLog();
      const windowsTask = getWindowsDailyTaskStatus();
      const dailyConfig = nexus.getDailyConfig();
      const dailyRuns = nexus.getDailyRuns(15);
      const proposals = nexus.getProposals(50).map((p: any) => {
        let report = {};
        try { report = JSON.parse(p.security_report_json || '{}'); } catch {}
        return {
          ...p,
          hasBackup: Boolean(p.backup_content),
          backup_content: undefined,
          securityReport: report
        };
      });

      let gitCommit = 'Desconhecido';
      let gitBranch = 'main';
      try {
        gitCommit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: V0ID_ROOT, encoding: 'utf8', windowsHide: true }).trim();
        gitBranch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: V0ID_ROOT, encoding: 'utf8', windowsHide: true }).trim();
      } catch {}

      const checkpoints = listCheckpoints();
      const flows = nexus.getCronFlows();

      return res.status(200).json({
        success: true,
        isRunning: running,
        pid: pid || null,
        recentLogs,
        dailyRunning: dailyState.running,
        dailyPid: dailyState.pid,
        dailyLog,
        windowsTask,
        dailyConfig,
        dailyRuns,
        proposals,
        currentCommit: gitCommit,
        currentBranch: gitBranch,
        checkpoints,
        safeCheckpointTag: checkpoints[0]?.tag || null,
        flows
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  if (req.method === 'POST') {
    const action = String((req.query.action as string) || req.body?.action || '');

    // INICIAR LOOP EM BACKGROUND
    if (action === 'start') {
      try {
        const { running, pid } = isLoopRunning();
        if (running) {
          return res.status(200).json({ success: true, message: `Loop já está em execução (PID ${pid}).`, isRunning: true });
        }
        if (fs.existsSync(STOP_FILE)) {
          try { fs.unlinkSync(STOP_FILE); } catch {}
        }
        const scriptPath = path.join(V0ID_ROOT, 'v0id_token_budget_loop.mjs');
        const outFd = fs.openSync(RUNNER_LOG, 'a');
        try {
          const child = spawn('node', [scriptPath], {
            cwd: V0ID_ROOT,
            detached: true,
            windowsHide: true,
            stdio: ['ignore', outFd, outFd]
          });
          child.unref();
          fs.writeFileSync(PID_FILE, String(child.pid), 'utf8');
          return res.status(200).json({
            success: true,
            message: '🚀 Loop de auto-evolução iniciado em background!',
            isRunning: true,
            pid: child.pid
          });
        } finally {
          try { fs.closeSync(outFd); } catch {}
        }
      } catch (err: any) {
        return res.status(500).json({ success: false, error: err.message });
      }
    }

    // PARAR LOOP
    if (action === 'stop') {
      try {
        fs.writeFileSync(STOP_FILE, 'stop', 'utf8');
        const { running, pid } = isLoopRunning();
        if (running && pid) {
          try {
            execFileSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
          } catch {
            try { process.kill(pid, 'SIGTERM'); } catch {}
          }
        }
        try { if (fs.existsSync(PID_FILE)) fs.unlinkSync(PID_FILE); } catch {}
        return res.status(200).json({ success: true, message: '⏹ Loop interrompido com sucesso.', isRunning: false });
      } catch (err: any) {
        return res.status(500).json({ success: false, error: err.message });
      }
    }

    // CRIAR NOVO CHECKPOINT REAL (TAG GIT NO HEAD ATUAL)
    if (action === 'checkpoint') {
      try {
        const label = String(req.body?.label || '').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 32);
        const tagName = `checkpoint_${label ? label + '_' : ''}${Date.now()}`;
        execFileSync('git', ['tag', '-a', tagName, '-m', `Checkpoint criado pelo V0id UI em ${new Date().toISOString()}`], {
          cwd: V0ID_ROOT,
          encoding: 'utf8',
          windowsHide: true
        });
        return res.status(200).json({
          success: true,
          message: `💾 Checkpoint "${tagName}" criado no HEAD atual!`,
          checkpointTag: tagName,
          checkpoints: listCheckpoints()
        });
      } catch (err: any) {
        return res.status(500).json({ success: false, error: err.message });
      }
    }

    // ROLLBACK SEGURO PARA CHECKPOINT EXPLICITAMENTE ESCOLHIDO (COM STASH DE SEGURANÇA, SEM git clean -fd!)
    if (action === 'rollback') {
      try {
        const targetTag = String(req.body?.targetTag || '').trim();
        const validTags = listCheckpoints().map(c => c.tag);
        if (!targetTag || !validTags.includes(targetTag)) {
          return res.status(400).json({
            success: false,
            error: 'Selecione um checkpoint válido da lista antes de executar o rollback.'
          });
        }

        fs.writeFileSync(STOP_FILE, 'stop', 'utf8');
        const { running, pid } = isLoopRunning();
        if (running && pid) {
          try { execFileSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch {}
        }
        try { if (fs.existsSync(PID_FILE)) fs.unlinkSync(PID_FILE); } catch {}

        // Guarda alterações não commitadas em stash antes de resetar (nunca destrói arquivos untracked com git clean -fd)
        try {
          execFileSync('git', ['stash', 'push', '-u', '-m', `v0id-pre-rollback-${Date.now()}`], {
            cwd: V0ID_ROOT,
            encoding: 'utf8',
            windowsHide: true
          });
        } catch {}

        execFileSync('git', ['reset', '--hard', targetTag], { cwd: V0ID_ROOT, encoding: 'utf8', windowsHide: true });
        nexus.logSecurityEvent({
          projectId: 'v0id',
          severity: 'warn',
          category: 'GIT_ROLLBACK',
          detail: `Rollback executado para tag ${targetTag} (alterações anteriores preservadas em git stash).`,
          actionTaken: 'executed'
        });

        return res.status(200).json({
          success: true,
          message: `⏪ Rollback seguro concluído para "${targetTag}". Alterações locais anteriores foram salvas em git stash.`,
          restoredTo: targetTag
        });
      } catch (err: any) {
        return res.status(500).json({ success: false, error: `Falha no rollback: ${err.message}` });
      }
    }

    // SALVAR CONFIG DA ROTINA DIARIA + SINCRONIZAR AGENDADOR DO WINDOWS (04:00)
    if (action === 'save_daily_config') {
      const body = req.body || {};
      const topics = Array.isArray(body.topics)
        ? body.topics.map((t: any) => String(t || '').trim()).filter(Boolean).slice(0, 12)
        : undefined;
      const saved = nexus.saveDailyConfig({
        enabled: body.enabled !== false,
        scheduleTime: body.scheduleTime || '04:00',
        ...(topics && topics.length > 0 ? { topics } : {}),
        autoSelfImprove: body.autoSelfImprove !== false,
        maxProposalsPerRun: body.maxProposalsPerRun
      });
      const winSync = syncWindowsDailyTask(saved.scheduleTime, saved.enabled);
      nexus.logSecurityEvent({
        projectId: 'v0id',
        severity: 'info',
        category: 'DAILY_SCHEDULE_SYNC',
        detail: `Rotina diaria ${saved.enabled ? 'ATIVA' : 'PAUSADA'} as ${saved.scheduleTime} (${saved.topics.length} topicos). Windows Task: ${winSync.ok ? 'OK' : winSync.error}`,
        actionTaken: winSync.ok ? 'configured' : 'error'
      });
      return res.status(200).json({
        success: winSync.ok,
        dailyConfig: saved,
        windowsTask: winSync.status,
        message: winSync.ok
          ? `🕒 Agendamento diario sincronizado no Windows para ${saved.scheduleTime} (${saved.enabled ? 'Ativo' : 'Pausado'}).`
          : `Configuracao salva no SQLite, mas falhou ao registrar no Windows: ${winSync.error}`,
        error: winSync.ok ? undefined : winSync.error
      });
    }

    // DISPARAR ROTINA DIARIA AGORA (AUTO-FORGE + RESEARCH + SECURITY SCAN + PROPOSTAS)
    if (action === 'run_daily') {
      const spawned = spawnDailyRoutineNow('manual');
      return res.status(200).json({
        success: true,
        started: spawned.started,
        pid: spawned.pid,
        message: spawned.message
      });
    }

    // AUTORIZAR E APLICAR PROPOSTA DE AUTO-MELHORA (RE-VALIDACAO OBRIGATORIA NO SECURITY SCAN + ROLLBACK AUTOMATICO)
    if (action === 'approve_proposal') {
      const id = String(req.body?.id || '').trim();
      if (!id) return res.status(400).json({ success: false, error: 'ID da proposta obrigatorio.' });

      const proposal = nexus.getProposal(id);
      if (!proposal) return res.status(404).json({ success: false, error: 'Proposta nao encontrada.' });
      if (proposal.status !== 'PENDING_APPROVAL') {
        return res.status(400).json({ success: false, error: `Proposta nao esta aguardando autorizacao (status atual: ${proposal.status}).` });
      }
      if (proposal.security_status !== 'PASSED') {
        nexus.logSecurityEvent({
          projectId: 'v0id',
          severity: 'critical',
          category: 'SECURITY_GATE_ENFORCED',
          detail: `Tentativa de aplicar proposta bloqueada pelo Security Scan (${proposal.id} / ${proposal.target_file}).`,
          actionTaken: 'blocked'
        });
        return res.status(403).json({
          success: false,
          error: 'Bloqueado: esta proposta NAO passou no Security Scan do V0id e nao pode ser aplicada.'
        });
      }

      const absTarget = safeResolve(V0ID_ROOT, proposal.target_file);
      if (!absTarget || !fs.existsSync(absTarget)) {
        return res.status(404).json({ success: false, error: `Arquivo alvo nao encontrado no disco: ${proposal.target_file}` });
      }

      const originalContent = fs.readFileSync(absTarget, 'utf8');
      const idx = originalContent.indexOf(proposal.search_block);
      if (idx === -1 || originalContent.indexOf(proposal.search_block, idx + 1) !== -1) {
        nexus.updateProposal(id, { status: 'FAILED', validation_output: 'O arquivo mudou desde a criacao da proposta; trecho alvo nao encontrado de forma unica.' });
        return res.status(409).json({
          success: false,
          error: 'O arquivo foi alterado apos a geracao da proposta. Trecho alvo nao encontrado de forma unica.'
        });
      }

      const patchedContent = originalContent.slice(0, idx) + proposal.replace_block + originalContent.slice(idx + proposal.search_block.length);

      // Defesa em profundidade: re-executa o Security Scan do proprio V0id AO VIVO antes de tocar no disco
      const scanner = await getScannerModule();
      const liveGate = scanner.evaluateProposalSecurity({
        v0idRoot: V0ID_ROOT,
        targetFile: proposal.target_file,
        originalContent,
        patchedContent,
        searchBlock: proposal.search_block,
        replaceBlock: proposal.replace_block
      });

      if (!liveGate.passed) {
        nexus.updateProposal(id, {
          status: 'BLOCKED_BY_SECURITY',
          security_status: 'BLOCKED',
          security_score: liveGate.score,
          security_report_json: liveGate
        });
        nexus.logSecurityEvent({
          projectId: 'v0id',
          severity: 'critical',
          category: 'PROPOSAL_LIVE_SECURITY_BLOCK',
          detail: `Re-scan ao vivo bloqueou proposta ${proposal.id} (${proposal.target_file}): ${liveGate.blockers.join(' | ')}`,
          actionTaken: 'blocked'
        });
        return res.status(403).json({
          success: false,
          error: `Bloqueado pelo Security Scan ao vivo: ${liveGate.blockers.join('; ')}`
        });
      }

      // Aplica no disco + valida compilacao/testes de seguranca; se falhar, reverte automaticamente
      fs.writeFileSync(absTarget, patchedContent, 'utf8');
      const validationSteps: string[] = [];
      let failedError: string | null = null;

      try {
        const ext = path.extname(absTarget).toLowerCase();
        if (ext === '.js' || ext === '.mjs' || ext === '.cjs') {
          const chk = spawnSync(process.execPath, ['--check', absTarget], { encoding: 'utf8', windowsHide: true, timeout: 15000 });
          if (chk.status !== 0) failedError = `node --check falhou: ${(chk.stderr || chk.stdout || '').slice(0, 400)}`;
          else validationSteps.push('node --check OK');
        }

        if (!failedError && proposal.target_file.replace(/\\/g, '/').startsWith('ui-launcher/')) {
          const tscJs = path.join(V0ID_ROOT, 'ui-launcher', 'node_modules', 'typescript', 'bin', 'tsc');
          if (fs.existsSync(tscJs)) {
            const tsc = spawnSync(process.execPath, [tscJs, '--noEmit'], { cwd: path.join(V0ID_ROOT, 'ui-launcher'), encoding: 'utf8', windowsHide: true, timeout: 60000 });
            if (tsc.status !== 0) failedError = `TypeScript falhou: ${(tsc.stdout || tsc.stderr || '').slice(0, 500)}`;
            else validationSteps.push('tsc --noEmit OK');
          }
        }

        if (!failedError) {
          const secTest = spawnSync(process.execPath, [path.join(V0ID_ROOT, '01_core_security', 'security-guard', 'guard.test.js')], {
            cwd: V0ID_ROOT,
            encoding: 'utf8',
            windowsHide: true,
            timeout: 30000
          });
          if (secTest.status !== 0) failedError = `Suite de Ciberseguranca falhou: ${(secTest.stderr || secTest.stdout || '').slice(0, 400)}`;
          else validationSteps.push('guard.test.js OK');
        }
      } catch (valErr: any) {
        failedError = valErr.message;
      }

      if (failedError) {
        fs.writeFileSync(absTarget, originalContent, 'utf8');
        nexus.updateProposal(id, { status: 'FAILED', validation_output: `Revertido automaticamente: ${failedError}` });
        nexus.logSecurityEvent({
          projectId: 'v0id',
          severity: 'warn',
          category: 'PROPOSAL_AUTO_ROLLBACK',
          detail: `Proposta ${proposal.id} revertida apos falha de validacao: ${failedError}`,
          actionTaken: 'rolled_back'
        });
        return res.status(200).json({
          success: false,
          error: `Validacao falhou e o arquivo foi restaurado automaticamente: ${failedError}`
        });
      }

      nexus.updateProposal(id, {
        status: 'APPROVED_APPLIED',
        security_score: liveGate.score,
        security_report_json: liveGate,
        backup_content: originalContent,
        validation_output: validationSteps.join(' • '),
        applied_at: new Date().toISOString()
      });

      nexus.logSecurityEvent({
        projectId: 'v0id',
        severity: 'info',
        category: 'PROPOSAL_APPROVED_APPLIED',
        detail: `Proposta "${proposal.title}" (${proposal.target_file}) autorizada pelo usuario, aprovada no Security Scan (${liveGate.score}/100) e validada (${validationSteps.join(', ')}).`,
        actionTaken: 'approved'
      });

      // Atualiza grafo local em background (best-effort)
      try {
        const graphifyBin = process.platform === 'win32' ? 'graphify.exe' : 'graphify';
        const gChild = spawn(graphifyBin, ['update', '.'], { cwd: V0ID_ROOT, detached: true, windowsHide: true, stdio: 'ignore' });
        gChild.unref();
      } catch {}

      return res.status(200).json({
        success: true,
        message: `✅ Melhoria "${proposal.title}" aplicada com sucesso! (${validationSteps.join(' • ')})`
      });
    }

    // REJEITAR PROPOSTA DE AUTO-MELHORA
    if (action === 'reject_proposal') {
      const id = String(req.body?.id || '').trim();
      const proposal = nexus.getProposal(id);
      if (!proposal) return res.status(404).json({ success: false, error: 'Proposta nao encontrada.' });
      nexus.updateProposal(id, { status: 'REJECTED' });
      nexus.logSecurityEvent({
        projectId: 'v0id',
        severity: 'info',
        category: 'PROPOSAL_REJECTED',
        detail: `Proposta rejeitada pelo usuario: "${proposal.title}" (${proposal.target_file})`,
        actionTaken: 'denied'
      });
      return res.status(200).json({ success: true, message: `Proposta "${proposal.title}" rejeitada.` });
    }

    // REVERTER PROPOSTA APLICADA (1-CLICK ROLLBACK)
    if (action === 'rollback_proposal') {
      const id = String(req.body?.id || '').trim();
      const proposal = nexus.getProposal(id);
      if (!proposal || proposal.status !== 'APPROVED_APPLIED' || !proposal.backup_content) {
        return res.status(400).json({ success: false, error: 'Proposta nao possui backup aplicavel para reversao.' });
      }
      const absTarget = safeResolve(V0ID_ROOT, proposal.target_file);
      if (!absTarget) return res.status(400).json({ success: false, error: 'Caminho invalido.' });
      fs.writeFileSync(absTarget, proposal.backup_content, 'utf8');
      nexus.updateProposal(id, { status: 'ROLLED_BACK', validation_output: 'Revertido manualmente pelo usuario.' });
      nexus.logSecurityEvent({
        projectId: 'v0id',
        severity: 'warn',
        category: 'PROPOSAL_ROLLED_BACK',
        detail: `Patch revertido manualmente pelo usuario: "${proposal.title}" (${proposal.target_file})`,
        actionTaken: 'rolled_back'
      });
      return res.status(200).json({ success: true, message: `⏪ Patch "${proposal.title}" revertido com sucesso!` });
    }

    // CRUD + EXECUÇÃO REAL DE FLUXOS PERSISTIDOS
    if (action === 'save_flow') {
      const { id, name, schedule, trigger_type, payload, project_id, active } = req.body || {};
      if (!name || !payload) return res.status(400).json({ error: 'name e payload são obrigatórios' });
      const flow = nexus.upsertCronFlow({
        id,
        name,
        schedule: schedule || 'manual',
        trigger_type: trigger_type || 'command',
        payload,
        project_id: project_id || 'v0id',
        active: active !== false
      });
      return res.status(200).json({ success: true, flow, flows: nexus.getCronFlows() });
    }

    if (action === 'delete_flow') {
      const { id } = req.body || {};
      if (!id) return res.status(400).json({ error: 'id obrigatório' });
      nexus.deleteCronFlow(id);
      return res.status(200).json({ success: true, flows: nexus.getCronFlows() });
    }

    if (action === 'run_flow') {
      const { id, confirmed } = req.body || {};
      const flows = nexus.getCronFlows();
      const flow = flows.find((f: any) => f.id === id);
      if (!flow) return res.status(404).json({ error: 'Fluxo não encontrado' });

      const targetDir = (await resolveProjectDir(flow.project_id)) || V0ID_ROOT;
      try {
        let output = '';
        if (flow.trigger_type === 'prompt') {
          const { OmniRouter } = await getRouterModule();
          const router = new OmniRouter({ activeProject: flow.project_id });
          const r = await router.route(flow.payload, { fastResponse: true });
          output = `[${r.providerUsed}] ${r.text}`;
        } else {
          const verdict = analyzeCommand(flow.payload, { selfPid: process.pid, parentPid: process.ppid });
          if (verdict.verdict === 'block') {
            nexus.logSecurityEvent({ projectId: flow.project_id, severity: 'critical', category: verdict.ruleId || 'FLOW_FIREWALL', detail: `Fluxo "${flow.name}" bloqueado: ${verdict.reason}`, actionTaken: 'blocked' });
            nexus.recordCronFlowRun(flow.id, 'blocked', `Bloqueado [${verdict.ruleId}]: ${verdict.reason}`);
            return res.status(403).json({ success: false, error: `Fluxo bloqueado pelo Security Firewall [${verdict.ruleId}]: ${verdict.reason}` });
          }
          if (verdict.verdict === 'approve' && confirmed !== true) {
            return res.status(200).json({
              success: false,
              approvalRequired: true,
              ruleId: verdict.ruleId,
              reason: verdict.reason,
              error: `Fluxo contém comando arriscado [${verdict.ruleId}]: ${verdict.reason}. Confirme para executar.`
            });
          }
          if (verdict.verdict === 'approve' && confirmed === true) {
            nexus.logSecurityEvent({ projectId: flow.project_id, severity: 'info', category: 'FLOW_APPROVAL_GATE', detail: `Fluxo "${flow.name}" autorizado manualmente [${verdict.ruleId}]: ${flow.payload}`, actionTaken: 'approved' });
          }
          const { stdout, stderr } = await execFileAsync(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-Command', flow.payload],
            { cwd: targetDir, encoding: 'utf8', timeout: 30000, windowsHide: true }
          );
          output = redactSecrets([stdout, stderr].filter(Boolean).join('\n').trim() || 'Executado sem saída.');
        }
        const updated = nexus.recordCronFlowRun(flow.id, 'ok', output);
        return res.status(200).json({ success: true, flow: updated, output, flows: nexus.getCronFlows() });
      } catch (err: any) {
        const errText = [err.stdout, err.stderr, err.message].filter(Boolean).join('\n').trim();
        const updated = nexus.recordCronFlowRun(flow.id, 'error', errText);
        return res.status(200).json({ success: false, flow: updated, output: errText, flows: nexus.getCronFlows() });
      }
    }
  }

  return res.status(405).json({ error: 'Método não permitido' });
}
