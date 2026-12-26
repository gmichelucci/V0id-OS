// =========================================================================
// V0id OS — Integrated Godot 4.3 & Blender 4.3 Portable Runtime & Bridge
// - Portable 1-click download/install inside 04_studios_tools/game-studio/engines/
// - Live Godot runner with captured stdout/stderr logs & error extraction
// - Automatic Godot EditorPlugin (addons/v0id_bridge/) for hot-sync
// - Blender 1-click addon installer, headless .glb pipeline & AI bpy 3D generator
// =========================================================================

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const GAME_STUDIO_DIR = __dirname;
export const ENGINES_DIR = path.join(GAME_STUDIO_DIR, 'engines');
export const PORTABLE_GODOT_DIR = path.join(ENGINES_DIR, 'godot');
export const PORTABLE_BLENDER_DIR = path.join(ENGINES_DIR, 'blender');
export const BLENDER_ADDON_PATH = path.join(GAME_STUDIO_DIR, 'blender', 'v0id_blender_addon.py');
export const BLENDER_PIPELINE_PATH = path.join(GAME_STUDIO_DIR, 'blender', 'blender_headless_pipeline.py');

export const GODOT_PORTABLE_URL = 'https://github.com/godotengine/godot/releases/download/4.3-stable/Godot_v4.3-stable_win64.exe.zip';
export const BLENDER_PORTABLE_URL = 'https://download.blender.org/release/Blender4.3/blender-4.3.2-windows-x64.zip';

const installStates = (globalThis.__v0idEngineInstalls ??= {
  godot: { state: 'idle', percent: 0, downloadedMB: 0, totalMB: 0, message: '', error: null },
  blender: { state: 'idle', percent: 0, downloadedMB: 0, totalMB: 0, message: '', error: null }
});

const godotRuns = (globalThis.__v0idGodotRuns ??= new Map());

function findExeRecursive(rootDir, matcherFn, maxDepth = 3) {
  if (!rootDir || !fs.existsSync(rootDir)) return null;
  const walk = (dir, depth) => {
    if (depth > maxDepth) return null;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (!e.isDirectory() && matcherFn(e.name)) return full;
    }
    for (const e of entries) {
      if (e.isDirectory()) {
        const hit = walk(path.join(dir, e.name), depth + 1);
        if (hit) return hit;
      }
    }
    return null;
  };
  return walk(rootDir, 0);
}

// =========================================================================
// 1. ENGINE DETECTION (PORTABLE INSIDE V0ID FIRST, THEN SYSTEM PATH/DIRS)
// =========================================================================

export function findGodotPaths() {
  // 1. Portátil embutido dentro do V0id
  const portGui = findExeRecursive(
    PORTABLE_GODOT_DIR,
    (n) => /^godot.*\.exe$/i.test(n) && !/console/i.test(n)
  );
  const portConsole = findExeRecursive(
    PORTABLE_GODOT_DIR,
    (n) => /^godot.*console\.exe$/i.test(n)
  );
  if (portGui || portConsole) {
    return {
      installed: true,
      source: 'portable',
      guiExe: portGui || portConsole,
      consoleExe: portConsole || portGui,
      dir: PORTABLE_GODOT_DIR
    };
  }

  // 2. PATH do sistema
  try {
    const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
    for (const name of ['godot4', 'godot']) {
      try {
        const out = execFileSync(cmd, [name], { encoding: 'utf8', windowsHide: true, timeout: 3000 }).trim();
        const first = out.split(/\r?\n/)[0]?.trim();
        if (first && fs.existsSync(first)) {
          return { installed: true, source: 'system', guiExe: first, consoleExe: first, dir: path.dirname(first) };
        }
      } catch {}
    }
  } catch {}

  // 3. Pastas comuns Windows
  const localApp = process.env.LOCALAPPDATA || '';
  const candidates = [
    path.join(localApp, 'Microsoft', 'WinGet', 'Packages'),
    'C:\\Program Files\\Godot',
    path.join(localApp, 'Programs', 'Godot')
  ];
  for (const c of candidates) {
    const found = findExeRecursive(c, (n) => /^godot.*\.exe$/i.test(n) && !/console/i.test(n), 3);
    if (found) {
      return { installed: true, source: 'system', guiExe: found, consoleExe: found, dir: path.dirname(found) };
    }
  }

  return { installed: false, source: null, guiExe: '', consoleExe: '', dir: '' };
}

export function findBlenderPath() {
  // 1. Portátil embutido dentro do V0id
  const portExe = findExeRecursive(PORTABLE_BLENDER_DIR, (n) => n.toLowerCase() === 'blender.exe', 3);
  if (portExe) return { installed: true, source: 'portable', path: portExe };

  // 2. PATH do sistema
  try {
    const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
    const out = execFileSync(cmd, ['blender'], { encoding: 'utf8', windowsHide: true, timeout: 3000 }).trim();
    const first = out.split(/\r?\n/)[0]?.trim();
    if (first && fs.existsSync(first)) return { installed: true, source: 'system', path: first };
  } catch {}

  // 3. Diretórios Blender Foundation (todas as versões)
  const dynamicRoots = [
    'C:\\Program Files\\Blender Foundation',
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Blender Foundation')
  ];
  for (const base of dynamicRoots) {
    if (!base || !fs.existsSync(base)) continue;
    try {
      const dirs = fs.readdirSync(base, { withFileTypes: true })
        .filter(d => d.isDirectory() && d.name.toLowerCase().startsWith('blender'))
        .map(d => d.name)
        .sort()
        .reverse();
      for (const d of dirs) {
        const exe = path.join(base, d, 'blender.exe');
        if (fs.existsSync(exe)) return { installed: true, source: 'system', path: exe };
      }
    } catch {}
  }

  const steamExe = path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Steam', 'steamapps', 'common', 'Blender', 'blender.exe');
  if (fs.existsSync(steamExe)) return { installed: true, source: 'system', path: steamExe };

  return { installed: false, source: null, path: '' };
}

export function isValidBlenderExecutable(exePath) {
  const base = path.basename(String(exePath || '')).toLowerCase();
  return (base === 'blender.exe' || base === 'blender') && fs.existsSync(exePath);
}

export function getInstallStates() {
  return {
    godot: { ...installStates.godot },
    blender: { ...installStates.blender }
  };
}

// =========================================================================
// 2. PORTABLE 1-CLICK INSTALLER (STREAMING DOWNLOAD + SAFE EXPAND-ARCHIVE)
// =========================================================================

async function downloadAndExtractPortable({ key, url, destDir, label }) {
  const st = installStates[key];
  if (st.state === 'downloading' || st.state === 'extracting') {
    return { started: false, message: `Instalação de ${label} já está em andamento (${st.percent}%).` };
  }

  st.state = 'downloading';
  st.percent = 0;
  st.downloadedMB = 0;
  st.totalMB = 0;
  st.error = null;
  st.message = `Baixando ${label} oficial...`;

  const tmpZip = path.join(os.tmpdir(), `v0id_${key}_${Date.now()}.zip`);

  try {
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(600_000) });
    if (!res.ok || !res.body) {
      throw new Error(`HTTP ${res.status} ao baixar ${label}`);
    }
    const totalBytes = Number(res.headers.get('content-length') || 0);
    st.totalMB = Number((totalBytes / 1048576).toFixed(1));

    const ws = fs.createWriteStream(tmpZip);
    const reader = res.body.getReader();
    let received = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      ws.write(Buffer.from(value));
      received += value.byteLength;
      st.downloadedMB = Number((received / 1048576).toFixed(1));
      if (totalBytes > 0) {
        st.percent = Math.min(95, Math.round((received / totalBytes) * 90));
        st.message = `Baixando ${label}: ${st.downloadedMB} / ${st.totalMB} MB`;
      } else {
        st.message = `Baixando ${label}: ${st.downloadedMB} MB`;
      }
    }
    await new Promise((resolve, reject) => {
      ws.end(() => resolve(undefined));
      ws.on('error', reject);
    });

    // Valida assinatura ZIP (PK\x03\x04)
    const fd = fs.openSync(tmpZip, 'r');
    const hdr = Buffer.alloc(4);
    fs.readSync(fd, hdr, 0, 4, 0);
    fs.closeSync(fd);
    if (hdr[0] !== 0x50 || hdr[1] !== 0x4b) {
      throw new Error(`Arquivo baixado para ${label} não é um ZIP válido.`);
    }

    st.state = 'extracting';
    st.percent = 92;
    st.message = `Extraindo ${label} em ${destDir}...`;

    fs.mkdirSync(destDir, { recursive: true });
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', 'Expand-Archive -LiteralPath $env:V0ID_ZIP -DestinationPath $env:V0ID_DEST -Force'],
      {
        timeout: 300_000,
        windowsHide: true,
        env: { ...process.env, V0ID_ZIP: tmpZip, V0ID_DEST: destDir }
      }
    );

    st.state = 'done';
    st.percent = 100;
    st.message = `${label} portátil instalado com sucesso dentro do V0id!`;
    return { started: true, done: true, message: st.message };
  } catch (err) {
    st.state = 'error';
    st.error = err.message;
    st.message = `Erro ao instalar ${label}: ${err.message}`;
    throw err;
  } finally {
    try { if (fs.existsSync(tmpZip)) fs.unlinkSync(tmpZip); } catch {}
  }
}

export function startPortableInstall(engine) {
  if (engine === 'godot') {
    const cur = installStates.godot;
    if (cur.state === 'downloading' || cur.state === 'extracting') {
      return { started: false, status: getInstallStates().godot };
    }
    downloadAndExtractPortable({
      key: 'godot',
      url: GODOT_PORTABLE_URL,
      destDir: PORTABLE_GODOT_DIR,
      label: 'Godot 4.3 Win64'
    }).catch(() => {});
    return { started: true, status: getInstallStates().godot };
  }
  if (engine === 'blender') {
    const cur = installStates.blender;
    if (cur.state === 'downloading' || cur.state === 'extracting') {
      return { started: false, status: getInstallStates().blender };
    }
    downloadAndExtractPortable({
      key: 'blender',
      url: BLENDER_PORTABLE_URL,
      destDir: PORTABLE_BLENDER_DIR,
      label: 'Blender 4.3.2 Win64'
    }).catch(() => {});
    return { started: true, status: getInstallStates().blender };
  }
  throw new Error(`Motor desconhecido: ${engine}`);
}

export async function installPortableSync(engine) {
  if (engine === 'godot') {
    return await downloadAndExtractPortable({
      key: 'godot',
      url: GODOT_PORTABLE_URL,
      destDir: PORTABLE_GODOT_DIR,
      label: 'Godot 4.3 Win64'
    });
  }
  if (engine === 'blender') {
    return await downloadAndExtractPortable({
      key: 'blender',
      url: BLENDER_PORTABLE_URL,
      destDir: PORTABLE_BLENDER_DIR,
      label: 'Blender 4.3.2 Win64'
    });
  }
  throw new Error(`Motor desconhecido: ${engine}`);
}

// =========================================================================
// 3. GODOT 4.3 EDITOR PLUGIN (addons/v0id_bridge) + LIVE RUNNER
// =========================================================================

export function installGodotBridgePlugin(engineDir) {
  const addonDir = path.join(engineDir, 'addons', 'v0id_bridge');
  fs.mkdirSync(addonDir, { recursive: true });

  const pluginCfg = `[plugin]

name="V0id OS Live Bridge"
description="Sincroniza cenas (.tscn), assets (.glb) e scripts gerados pelo V0id OS automaticamente no Editor Godot."
author="V0id OS"
version="1.0.0"
script="v0id_bridge.gd"
`;

  const bridgeGd = `@tool
extends EditorPlugin

var _sync_btn: Button
var _timer: Timer
var _last_scene_mtime: int = 0
var _last_json_mtime: int = 0

func _enter_tree() -> void:
\t_sync_btn = Button.new()
\t_sync_btn.text = "V0id Sync"
\t_sync_btn.tooltip_text = "Reescanear assets/cenas atualizados pelo V0id OS"
\t_sync_btn.pressed.connect(_on_manual_sync)
\tadd_control_to_container(CONTAINER_TOOLBAR, _sync_btn)

\t_last_scene_mtime = _get_mtime("res://scenes/main.tscn")
\t_last_json_mtime = _get_mtime("res://scenes/v0id_scene.json")

\t_timer = Timer.new()
\t_timer.wait_time = 1.5
\t_timer.autostart = true
\t_timer.timeout.connect(_poll_v0id_changes)
\tadd_child(_timer)
\tprint("[V0id OS Bridge] Conectado ao Godot Editor (hot-sync ativo).")

func _exit_tree() -> void:
\tif _timer:
\t\t_timer.queue_free()
\tif _sync_btn:
\t\tremove_control_from_container(CONTAINER_TOOLBAR, _sync_btn)
\t\t_sync_btn.queue_free()

func _get_mtime(res_path: String) -> int:
\tvar abs_p := ProjectSettings.globalize_path(res_path)
\treturn FileAccess.get_modified_time(abs_p) if FileAccess.file_exists(abs_p) else 0

func _poll_v0id_changes() -> void:
\tvar m_scene := _get_mtime("res://scenes/main.tscn")
\tvar m_json := _get_mtime("res://scenes/v0id_scene.json")
\tif (m_scene > 0 and m_scene != _last_scene_mtime) or (m_json > 0 and m_json != _last_json_mtime):
\t\t_last_scene_mtime = m_scene
\t\t_last_json_mtime = m_json
\t\t_on_manual_sync()

func _on_manual_sync() -> void:
\tvar efs := EditorInterface.get_resource_filesystem()
\tif efs:
\t\tefs.scan()
\tif FileAccess.file_exists(ProjectSettings.globalize_path("res://scenes/main.tscn")):
\t\tEditorInterface.reload_scene_from_path("res://scenes/main.tscn")
\tprint("[V0id OS Bridge] Cena e assets sincronizados a partir do V0id OS.")
`;

  fs.writeFileSync(path.join(addonDir, 'plugin.cfg'), pluginCfg, 'utf8');
  fs.writeFileSync(path.join(addonDir, 'v0id_bridge.gd'), bridgeGd, 'utf8');

  // Ativa o plugin no project.godot se existir e ainda não estiver listado
  const projGodot = path.join(engineDir, 'project.godot');
  if (fs.existsSync(projGodot)) {
    let raw = fs.readFileSync(projGodot, 'utf8');
    if (!raw.includes('addons/v0id_bridge/plugin.cfg')) {
      raw = raw.trimEnd() + '\n\n[editor_plugins]\nenabled=PackedStringArray("res://addons/v0id_bridge/plugin.cfg")\n';
      fs.writeFileSync(projGodot, raw, 'utf8');
    }
  }
  return ['addons/v0id_bridge/plugin.cfg', 'addons/v0id_bridge/v0id_bridge.gd'];
}

export function runGodotGame(engineDir, projectId = 'v0id') {
  const godot = findGodotPaths();
  if (!godot.installed) {
    throw new Error('Godot 4.3 não encontrado. Clique em "Instalar Godot 4.3 Portátil" na aba Motores.');
  }
  if (!fs.existsSync(path.join(engineDir, 'project.godot'))) {
    throw new Error('Projeto Godot ainda não gerado. Clique em "Gerar Projeto Godot (.tscn)" primeiro.');
  }

  // Encerra instância anterior do mesmo projeto se ainda estiver ativa
  stopGodotGame(projectId);

  const exe = godot.consoleExe || godot.guiExe;
  const proc = spawn(exe, ['--path', engineDir], {
    cwd: engineDir,
    windowsHide: false
  });

  const entry = {
    projectId,
    engineDir,
    pid: proc.pid,
    running: true,
    exitCode: null,
    startedAt: Date.now(),
    logs: [`[V0id → Godot] Iniciando "${path.basename(exe)}" --path "${engineDir}" (PID ${proc.pid})...`],
    errors: []
  };

  const pushLines = (chunk, isErr = false) => {
    const lines = String(chunk || '').split(/\r?\n/).filter(l => l.trim().length > 0);
    for (const line of lines) {
      const formatted = isErr ? `[STDERR] ${line}` : line;
      entry.logs.push(formatted);
      if (isErr || /ERROR:|SCRIPT ERROR:|Parse Error|Invalid/i.test(line)) {
        entry.errors.push(line);
        if (entry.errors.length > 40) entry.errors.shift();
      }
    }
    if (entry.logs.length > 300) {
      entry.logs.splice(0, entry.logs.length - 300);
    }
  };

  proc.stdout.on('data', (d) => pushLines(d, false));
  proc.stderr.on('data', (d) => pushLines(d, true));
  proc.on('exit', (code) => {
    entry.running = false;
    entry.exitCode = code ?? 0;
    entry.logs.push(`[V0id → Godot] Processo encerrado (exit ${entry.exitCode}).`);
  });
  proc.on('error', (err) => {
    entry.running = false;
    entry.exitCode = -1;
    pushLines(`Falha ao iniciar Godot: ${err.message}`, true);
  });

  godotRuns.set(projectId, { proc, entry });
  return {
    pid: entry.pid,
    running: true,
    exe,
    logs: entry.logs,
    errors: entry.errors
  };
}

export function stopGodotGame(projectId = 'v0id') {
  const item = godotRuns.get(projectId);
  if (!item) return { stopped: false };
  try {
    if (item.entry.running && item.entry.pid) {
      if (process.platform === 'win32') {
        execFileSync('taskkill', ['/pid', String(item.entry.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      } else {
        item.proc.kill('SIGTERM');
      }
    }
  } catch {}
  item.entry.running = false;
  return { stopped: true, pid: item.entry.pid };
}

export function getGodotRunStatus(projectId = 'v0id') {
  const item = godotRuns.get(projectId);
  if (!item) {
    return { running: false, pid: null, exitCode: null, logs: [], errors: [] };
  }
  const { entry } = item;
  return {
    running: entry.running,
    pid: entry.pid,
    exitCode: entry.exitCode,
    logs: entry.logs.slice(-150),
    errors: entry.errors.slice(-20)
  };
}

export function openGodotEditor(engineDir, sceneRelPath = 'res://scenes/main.tscn') {
  const godot = findGodotPaths();
  if (!godot.installed) {
    throw new Error('Godot 4.3 não encontrado. Clique em "Instalar Godot 4.3 Portátil".');
  }
  if (!fs.existsSync(path.join(engineDir, 'project.godot'))) {
    throw new Error('Gere o projeto Godot primeiro (project.godot não encontrado).');
  }
  installGodotBridgePlugin(engineDir);
  const args = ['--editor', '--path', engineDir];
  if (sceneRelPath && fs.existsSync(path.join(engineDir, sceneRelPath.replace(/^res:\/\//, '')))) {
    args.push(sceneRelPath);
  }
  const proc = spawn(godot.guiExe, args, { detached: true, stdio: 'ignore', windowsHide: false });
  proc.unref();
  return { exe: godot.guiExe, pid: proc.pid };
}

// =========================================================================
// 4. BLENDER 4.3 ADDON INSTALLER, GLB EDITOR LAUNCH & AI BPY 3D GENERATOR
// =========================================================================

const FORBIDDEN_BPY_PATTERNS = [
  { id: 'SUBPROCESS', regex: /\bsubprocess\b/i },
  { id: 'OS_EXEC', regex: /\bos\.(?:system|popen|spawn\w*|exec\w*|remove|unlink|rmdir)\b|\bfrom\s+os\s+import\b/i },
  { id: 'SHUTIL_RM', regex: /\bshutil\.rmtree\b/i },
  { id: 'NETWORK', regex: /(?:\bimport[^\n;#]*|\bfrom\s+)\b(?:socket|urllib|http|requests|ftplib|smtplib)\b|\b(?:socket|urllib|requests)\./i },
  { id: 'DYNAMIC_EXEC', regex: /\b(?:eval|exec|__import__|compile)\s*\(|\bimportlib\b/i },
  { id: 'FILE_IO', regex: /(?:^|[^.\w])open\s*\(|\bpathlib\b/i },
  { id: 'CTYPES_WINREG', regex: /\b(?:ctypes|winreg)\b/i }
];

export function validateBpyScript(code) {
  const src = String(code || '');
  if (!src.trim()) return { ok: false, reason: 'Script Python bpy vazio.' };
  for (const rule of FORBIDDEN_BPY_PATTERNS) {
    if (rule.regex.test(src)) {
      return { ok: false, reason: `Script bpy bloqueado pelo Security Guard (${rule.id}).` };
    }
  }
  if (!/\b(?:import[^\n;#]*|from\s+)\bbpy\b/.test(src)) {
    return { ok: false, reason: 'O script gerado não importa bpy.' };
  }
  return { ok: true };
}

export async function installBlenderAddon(customBlenderPath) {
  const detected = findBlenderPath();
  const exe = customBlenderPath && isValidBlenderExecutable(customBlenderPath)
    ? customBlenderPath
    : detected.path;
  if (!exe || !isValidBlenderExecutable(exe)) {
    throw new Error('Blender não encontrado. Clique em "Instalar Blender 4.3 Portátil" primeiro.');
  }
  if (!fs.existsSync(BLENDER_ADDON_PATH)) {
    throw new Error(`Addon não encontrado em ${BLENDER_ADDON_PATH}`);
  }

  const pyExpr = [
    'import bpy, os',
    "p = os.environ['V0ID_ADDON_PATH']",
    'bpy.ops.preferences.addon_install(filepath=p, overwrite=True)',
    "bpy.ops.preferences.addon_enable(module='v0id_blender_addon')",
    'bpy.ops.wm.save_userpref()',
    "print('[V0ID_ADDON_INSTALLED]', p)"
  ].join('; ');

  const { stdout, stderr } = await execFileAsync(exe, ['--background', '--python-expr', pyExpr], {
    timeout: 45_000,
    windowsHide: true,
    env: { ...process.env, V0ID_ADDON_PATH: BLENDER_ADDON_PATH }
  });
  return {
    exe,
    addonPath: BLENDER_ADDON_PATH,
    output: [stdout, stderr].filter(Boolean).join('\n').trim()
  };
}

export function openBlenderGui({ customBlenderPath, blendFile, glbFile }) {
  const detected = findBlenderPath();
  const exe = customBlenderPath && isValidBlenderExecutable(customBlenderPath)
    ? customBlenderPath
    : detected.path;
  if (!exe || !isValidBlenderExecutable(exe)) {
    throw new Error('Blender não encontrado. Instale o Blender 4.3 portátil ou informe o caminho do blender.exe.');
  }

  const env = { ...process.env };
  const args = [];
  if (blendFile && fs.existsSync(blendFile)) {
    args.push(blendFile);
  } else if (glbFile && fs.existsSync(glbFile)) {
    env.V0ID_GLB_FILE = glbFile;
    args.push(
      '--python-expr',
      "import bpy, os; bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(); bpy.ops.import_scene.gltf(filepath=os.environ['V0ID_GLB_FILE'])"
    );
  }

  const proc = spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: false, env });
  proc.unref();
  return { exe, pid: proc.pid };
}

export async function generate3DModelWithAI({ prompt, modelName, engineDir, customBlenderPath, router }) {
  const detected = findBlenderPath();
  const exe = customBlenderPath && isValidBlenderExecutable(customBlenderPath)
    ? customBlenderPath
    : detected.path;
  if (!exe || !isValidBlenderExecutable(exe)) {
    throw new Error('Blender não encontrado. Instale o Blender 4.3 portátil para gerar modelos 3D com IA.');
  }

  const cleanSlug = String(modelName || 'ai_model')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'ai_model';
  const glbFilename = `${cleanSlug}_${Date.now().toString().slice(-5)}.glb`;
  const modelsDir = path.join(engineDir, 'assets', 'models');
  fs.mkdirSync(modelsDir, { recursive: true });
  const targetGlb = path.join(modelsDir, glbFilename);

  const bpyPrompt = `Você é um Technical Artist especialista em Blender 4.3 Python (bpy).
Crie um script Python 100% autocontido para Blender 4.3 headless que construa o seguinte modelo 3D estilizado/low-poly com materiais PBR coloridos:
"${String(prompt).trim()}"

REGRAS OBRIGATÓRIAS:
1. Importe APENAS \`bpy\`, \`math\`, \`bmesh\` (se precisar) e \`os\`. NUNCA use subprocess, socket, urllib, eval, exec ou escrita em outros arquivos.
2. Limpe a cena padrão logo no início: \`bpy.ops.wm.read_factory_settings(use_empty=True)\`.
3. Construa o objeto centralizado na origem (0, 0, 0), escala ~2 unidades, combinando primitivas/bmesh com materiais \`Principled BSDF\` (Base Color, Metallic, Roughness, Emission se fizer sentido).
4. Use APENAS APIs válidas no Blender 4.3 (use \`mat.node_tree.nodes['Principled BSDF']\`, NÃO use propriedades removidas do Blender 2.8/3.x).
5. No final do script, exporte EXATAMENTE para \`os.environ['V0ID_OUTPUT_GLB']\` usando:
   \`bpy.ops.export_scene.gltf(filepath=os.environ['V0ID_OUTPUT_GLB'], export_format='GLB', export_apply=True, export_yup=True)\`
6. Responda APENAS com um único bloco \`\`\`python ... \`\`\`.`;

  const aiRes = await router.route(bpyPrompt, {
    forceComplex: true,
    systemPrompt: 'Você gera scripts Python bpy limpos e funcionais para Blender 4.3. Retorne apenas o bloco de código Python.'
  });

  const rawText = String(aiRes.text || '');
  const codeMatch = rawText.match(/```(?:python|py)?\s*([\s\S]*?)```/i);
  const scriptCode = (codeMatch ? codeMatch[1] : rawText).trim();

  const sec = validateBpyScript(scriptCode);
  if (!sec.ok) {
    throw new Error(sec.reason);
  }

  // Garante exportação mesmo se a IA esqueceu o export_scene.gltf
  const finalScript = scriptCode.includes('export_scene.gltf')
    ? scriptCode
    : `${scriptCode}\n\nimport os\nbpy.ops.export_scene.gltf(filepath=os.environ['V0ID_OUTPUT_GLB'], export_format='GLB', export_apply=True, export_yup=True)\n`;

  const tmpScript = path.join(os.tmpdir(), `v0id_bpy_${Date.now()}.py`);
  fs.writeFileSync(tmpScript, finalScript, 'utf8');

  try {
    const { stdout, stderr } = await execFileAsync(
      exe,
      ['--background', '--factory-startup', '--python-exit-code', '1', '--python', tmpScript],
      {
        timeout: 60_000,
        windowsHide: true,
        env: { ...process.env, V0ID_OUTPUT_GLB: targetGlb }
      }
    );

    if (!fs.existsSync(targetGlb)) {
      throw new Error(`Blender executou sem erro, mas o arquivo .glb não foi gravado.\n${stderr || stdout}`);
    }

    return {
      filename: glbFilename,
      outputPath: targetGlb,
      size: fs.statSync(targetGlb).size,
      provider: aiRes.providerUsed || 'OmniRoute',
      script: finalScript,
      output: [stdout, stderr].filter(Boolean).join('\n').trim().slice(-2000)
    };
  } finally {
    try { fs.unlinkSync(tmpScript); } catch {}
  }
}

// =========================================================================
// 5. REAL GODOT (.tscn / project.godot) & BLENDER WORKSPACE INSPECTOR
// =========================================================================

const IGNORED_GAME_DIRS = new Set(['.godot', '.git', 'node_modules', '.import', '__pycache__', '.vscode']);

export function parseTscnScene(content) {
  const src = String(content || '');
  const extResources = {};
  const nodes = [];

  for (const m of src.matchAll(/^\[ext_resource\s+([^\]]+)\]/gm)) {
    const attrs = m[1];
    const id = (attrs.match(/id="([^"]+)"/) || attrs.match(/id=(\d+)/))?.[1];
    const type = attrs.match(/type="([^"]+)"/)?.[1] || '';
    const resPath = attrs.match(/path="([^"]+)"/)?.[1] || '';
    if (id) extResources[id] = { id, type, path: resPath };
  }

  const lines = src.split(/\r?\n/);
  let currentNode = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('[')) {
      if (currentNode) {
        nodes.push(currentNode);
        currentNode = null;
      }
      if (trimmed.startsWith('[node ')) {
        const name = trimmed.match(/name="([^"]+)"/)?.[1] || 'Node';
        const type = trimmed.match(/type="([^"]+)"/)?.[1] || (trimmed.includes('instance=') ? 'PackedScene' : 'Node');
        const parent = trimmed.match(/parent="([^"]+)"/)?.[1] ?? null;
        const instId = trimmed.match(/instance=ExtResource\(\s*"?([^")\s]+)"?\s*\)/)?.[1];
        const depth = parent === null ? 0 : parent === '.' ? 1 : parent.split('/').length + 1;
        currentNode = {
          name,
          type,
          parent,
          depth,
          instancePath: instId ? (extResources[instId]?.path || instId) : null,
          scriptPath: null,
          transform: null
        };
      }
      continue;
    }

    if (currentNode) {
      const scrMatch = trimmed.match(/^script\s*=\s*ExtResource\(\s*"?([^")\s]+)"?\s*\)/);
      if (scrMatch) {
        currentNode.scriptPath = extResources[scrMatch[1]]?.path || scrMatch[1];
      } else if (/^(?:position|transform|global_position)\s*=/.test(trimmed)) {
        currentNode.transform = trimmed;
      }
    }
  }
  if (currentNode) nodes.push(currentNode);

  return { extResources: Object.values(extResources), nodes };
}

export function scanGameWorkspace(engineDir) {
  const result = {
    exists: false,
    hasProjectGodot: false,
    projectName: '',
    mainScene: '',
    scenes: [],
    scripts: [],
    models: [],
    blends: [],
    shaders: [],
    configs: []
  };

  if (!engineDir || !fs.existsSync(engineDir)) return result;
  result.exists = true;

  const projFile = path.join(engineDir, 'project.godot');
  if (fs.existsSync(projFile)) {
    result.hasProjectGodot = true;
    try {
      const raw = fs.readFileSync(projFile, 'utf8');
      result.projectName = raw.match(/config\/name="([^"]+)"/)?.[1] || '';
      result.mainScene = raw.match(/run\/main_scene="([^"]+)"/)?.[1] || '';
    } catch {}
  }

  let count = 0;
  const MAX_ENTRIES = 600;
  const walk = (dir, relBase) => {
    if (count >= MAX_ENTRIES) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (count >= MAX_ENTRIES) break;
      if (e.isDirectory()) {
        if (IGNORED_GAME_DIRS.has(e.name) || e.name.startsWith('.')) continue;
        walk(path.join(dir, e.name), relBase ? `${relBase}/${e.name}` : e.name);
      } else if (e.isFile()) {
        const rel = relBase ? `${relBase}/${e.name}` : e.name;
        const lower = e.name.toLowerCase();
        if (lower.endsWith('.tscn')) { result.scenes.push(rel); count++; }
        else if (lower.endsWith('.gd') || lower.endsWith('.cs')) { result.scripts.push(rel); count++; }
        else if (/\.(glb|gltf|obj|fbx)$/.test(lower)) { result.models.push(rel); count++; }
        else if (lower.endsWith('.blend')) { result.blends.push(rel); count++; }
        else if (lower.endsWith('.gdshader') || lower.endsWith('.shader')) { result.shaders.push(rel); count++; }
        else if (lower === 'project.godot' || lower === 'export_presets.cfg') { result.configs.push(rel); count++; }
      }
    }
  };
  walk(engineDir, '');

  result.scenes.sort();
  result.scripts.sort();
  result.models.sort();
  result.blends.sort();
  result.shaders.sort();
  result.configs.sort();
  return result;
}

// =========================================================================
// 6. INTRINSIC GODOT 4.3 & BLENDER 4.x SPECIALIST RUNTIME (CHAT + AUTOPILOT)
// =========================================================================

const GODOT_BLENDER_INTENT_RE = /(?:^\/(?:godot|blender)\b|\b(?:godot|gdscript|gdshader|project\.godot|characterbody[23]d|rigidbody[23]d|area[23]d|node[23]d|packedscene|tilemap|navigationagent|animationplayer|blender|bpy|bmesh|geometry\s+nodes|principled\s+bsdf|uv\s*unwrap|rigging|armature|mesh\s*3d|modelo\s+3d|cena\s+3d|shader\s+godot|exportar\s+glb|export_scene\.gltf)\b|\.(?:tscn|tres|gd|gdshader|blend|glb|gltf)\b)/i;

export function hasGodotBlenderIntent(text = '') {
  return GODOT_BLENDER_INTENT_RE.test(String(text || ''));
}

export function resolveGameEngineDir(projectRoot) {
  if (!projectRoot) return '';
  if (fs.existsSync(path.join(projectRoot, 'project.godot'))) return projectRoot;
  for (const sub of ['godot', 'game', path.join('src', 'v0id-game-engine')]) {
    const cand = path.join(projectRoot, sub);
    if (fs.existsSync(path.join(cand, 'project.godot'))) return cand;
  }
  return projectRoot;
}

function resolveInsideDir(baseDir, rawRel) {
  if (!baseDir || !rawRel) return null;
  const cleaned = String(rawRel).trim().replace(/^res:\/\//i, '');
  const resolved = path.isAbsolute(cleaned) ? path.resolve(cleaned) : path.resolve(baseDir, cleaned);
  const rel = path.relative(baseDir, resolved);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return resolved;
}

export async function checkGodotHeadless(engineDir, scriptRelPath = '') {
  const godot = findGodotPaths();
  if (!godot.installed) {
    return { ok: false, error: 'Godot 4.3 não encontrado no V0id.' };
  }
  if (!engineDir || !fs.existsSync(path.join(engineDir, 'project.godot'))) {
    return { ok: false, error: `project.godot não encontrado em "${engineDir || '(vazio)'}".` };
  }

  const exe = godot.consoleExe || godot.guiExe;
  const args = ['--headless', '--path', engineDir];
  let checkedTarget = 'project.godot';

  if (scriptRelPath && String(scriptRelPath).trim()) {
    const absScript = resolveInsideDir(engineDir, scriptRelPath);
    if (!absScript || !fs.existsSync(absScript)) {
      return { ok: false, error: `Script não encontrado dentro do projeto Godot: ${scriptRelPath}` };
    }
    const relPosix = path.relative(engineDir, absScript).replace(/\\/g, '/');
    args.push('--check-only', '--script', `res://${relPosix}`);
    checkedTarget = `res://${relPosix}`;
  } else {
    args.push('--quit');
  }

  try {
    const { stdout, stderr } = await execFileAsync(exe, args, {
      cwd: engineDir,
      timeout: 30_000,
      windowsHide: true
    });
    const combined = [stdout, stderr].filter(Boolean).join('\n').trim();
    const errorLines = combined.split(/\r?\n/).filter(l => /ERROR:|SCRIPT ERROR:|Parse Error/i.test(l));
    return {
      ok: errorLines.length === 0,
      target: checkedTarget,
      exitCode: 0,
      errors: errorLines,
      output: combined.slice(-4000)
    };
  } catch (err) {
    const combined = [err.stdout, err.stderr, err.message].filter(Boolean).join('\n').trim();
    const errorLines = combined.split(/\r?\n/).filter(l => /ERROR:|SCRIPT ERROR:|Parse Error/i.test(l));
    return {
      ok: false,
      target: checkedTarget,
      exitCode: typeof err.code === 'number' ? err.code : 1,
      errors: errorLines.length > 0 ? errorLines : [err.message],
      output: combined.slice(-4000)
    };
  }
}

export async function runBlenderHeadlessBpy({ scriptCode, outputGlbName = '', blendFile = '', engineDir }) {
  const detected = findBlenderPath();
  if (!detected.installed || !isValidBlenderExecutable(detected.path)) {
    return { ok: false, error: 'Blender não encontrado. Instale o Blender portátil na aba Game Studio.' };
  }
  const sec = validateBpyScript(scriptCode);
  if (!sec.ok) {
    return { ok: false, error: sec.reason };
  }
  if (!engineDir) {
    return { ok: false, error: 'Selecione um projeto/pasta ativa para gravar o ativo do Blender.' };
  }

  let resolvedBlend = '';
  if (blendFile && String(blendFile).trim()) {
    const safeBlend = resolveInsideDir(engineDir, blendFile);
    if (!safeBlend || !fs.existsSync(safeBlend)) {
      return { ok: false, error: `Arquivo .blend não encontrado no projeto: ${blendFile}` };
    }
    resolvedBlend = safeBlend;
  }

  const cleanSlug = String(outputGlbName || 'v0id_asset')
    .replace(/\.glb$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'v0id_asset';
  const modelsDir = path.join(engineDir, 'assets', 'models');
  fs.mkdirSync(modelsDir, { recursive: true });
  const targetGlb = path.join(modelsDir, `${cleanSlug}.glb`);

  const tmpScript = path.join(os.tmpdir(), `v0id_bpy_tool_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.py`);
  fs.writeFileSync(tmpScript, String(scriptCode), 'utf8');

  const args = ['--background', '--factory-startup'];
  if (resolvedBlend) args.push(resolvedBlend);
  args.push('--python-exit-code', '1', '--python', tmpScript);

  try {
    const { stdout, stderr } = await execFileAsync(detected.path, args, {
      cwd: engineDir,
      timeout: 60_000,
      windowsHide: true,
      env: { ...process.env, V0ID_OUTPUT_GLB: targetGlb, V0ID_ENGINE_DIR: engineDir }
    });
    const glbExists = fs.existsSync(targetGlb);
    const glbSize = glbExists ? fs.statSync(targetGlb).size : 0;
    const magic = glbExists && glbSize >= 4 ? fs.readFileSync(targetGlb).subarray(0, 4).toString('ascii') : '';
    return {
      ok: true,
      exe: detected.path,
      outputPath: glbExists ? path.relative(engineDir, targetGlb).replace(/\\/g, '/') : null,
      absoluteOutputPath: glbExists ? targetGlb : null,
      glbSize,
      validGlbMagic: magic === 'glTF',
      output: [stdout, stderr].filter(Boolean).join('\n').trim().slice(-3000)
    };
  } catch (err) {
    return {
      ok: false,
      exe: detected.path,
      error: [err.stderr, err.stdout, err.message].filter(Boolean).join('\n').trim().slice(-3000)
    };
  } finally {
    try { fs.unlinkSync(tmpScript); } catch {}
  }
}

export function getGodotBlenderSpecialistPlaybook(engineDir = '') {
  const godot = findGodotPaths();
  const blender = findBlenderPath();
  const ws = engineDir ? scanGameWorkspace(engineDir) : null;

  const envSummary = [
    `- Godot 4.3: ${godot.installed ? `ATIVO (${godot.source})` : 'não instalado'}`,
    `- Blender 4.x: ${blender.installed ? `ATIVO (${blender.source})` : 'não instalado'}`,
    ws && ws.exists
      ? `- Projeto ativo: "${engineDir}" (${ws.hasProjectGodot ? `project.godot="${ws.projectName || 'Godot'}"` : 'sem project.godot'}, ${ws.scenes.length} cenas .tscn, ${ws.scripts.length} scripts, ${ws.models.length} .glb, ${ws.blends.length} .blend)`
      : '- Projeto ativo: selecione um projeto na barra lateral para gravar cenas/modelos.'
  ].join('\n');

  return `[ESPECIALISTA INTRÍNSECO GODOT 4.3 & BLENDER 4.x — PROTOCOLO DE ENGENHARIA DE JOGOS E 3D]
Você domina nativamente Godot 4.3 (GDScript 2.0, .tscn format=3, GDShader, arquitetura de nós) e Blender 4.x Python (\`bpy\`, \`bmesh\`, PBR Principled BSDF, pipeline glTF/GLB → Godot) usando as tools \`godot_studio\` e \`blender_studio\`, além de \`read_file\`, \`write_file\` e \`apply_diff\`.

AMBIENTE DETECTADO AGORA:
${envSummary}

1. PROTOCOLO GODOT 4.3 (GDScript 2.0 & Cenas):
- Antes de editar um projeto Godot existente, inspecione a estrutura com \`godot_studio(action: "scan_workspace")\` e leia a árvore real da cena com \`godot_studio(action: "inspect_scene", scenePath: "...")\`.
- Escreva SEMPRE GDScript 2.0 tipado (\`var speed: float = 5.0\`, \`func _physics_process(delta: float) -> void:\`), usando \`@export\`, \`@onready\`, \`CharacterBody3D\`/\`CharacterBody2D\`, \`move_and_slide()\` SEM argumentos (nunca sintaxe Godot 3), \`Input.get_vector(...)\` e sinais com \`signal.connect(callable)\` (nunca strings).
- Ao criar/editar \`.tscn\`, use \`[gd_scene format=3]\`, \`[ext_resource]\` com IDs consistentes e caminhos \`res://...\`. O plugin \`addons/v0id_bridge\` sincroniza mudanças automaticamente no Editor Godot aberto.
- VALIDAÇÃO OBRIGATÓRIA: após criar ou modificar qualquer \`.gd\` ou \`.tscn\`, chame \`godot_studio(action: "check_headless", scriptPath: "...")\` (ou sem \`scriptPath\` para checar o projeto inteiro) para garantir ZERO \`Parse Error\` / \`SCRIPT ERROR\` no Godot 4.3 real antes de responder.

2. PROTOCOLO BLENDER 4.x (\`bpy\` Headless & Pipeline → Godot):
- Para gerar, modificar ou inspecionar modelos 3D, use \`blender_studio(action: "run_bpy", scriptCode: "...", outputGlbName: "nome")\` — seu script passa pelo Security Guard e grava direto em \`assets/models/<nome>.glb\` via \`os.environ['V0ID_OUTPUT_GLB']\`.
- Regras obrigatórias de \`bpy\` no Blender 4.x:
  * Importe apenas \`bpy\`, \`bmesh\`, \`math\`, \`mathutils\`, \`os\` (nunca \`subprocess\`, \`socket\`, \`eval\`, \`open()\`).
  * Para cenas novas: comece com \`bpy.ops.wm.read_factory_settings(use_empty=True)\`; construa malha limpa/manifold, escala em metros com pivô coerente na base/origem.
  * Materiais PBR 4.x: use \`Principled BSDF\` com sockets válidos no Blender 4.x (\`Base Color\`, \`Metallic\`, \`Roughness\`, \`IOR\`, \`Specular IOR Level\`, \`Emission Color\`, \`Emission Strength\` — NUNCA sockets removidos do 3.x como \`Specular\` ou \`Subsurface Color\`).
  * Exportação pronta para Godot: \`bpy.ops.export_scene.gltf(filepath=os.environ['V0ID_OUTPUT_GLB'], export_format='GLB', export_apply=True, export_yup=True)\`.
  * Convenções nativas Godot de colisão nos nomes de objetos Blender: sufixos \`-col\` (StaticBody trimesh), \`-colonly\` (colisor invisível), \`-convcol\` (convexo), \`-rigid\` (RigidBody3D), \`-noimp\` (ignorar importação).
- Para exportar um \`.blend\` existente para o Godot, use \`blender_studio(action: "export_blend_to_glb", blendFile: "...")\`.`;
}

export function getGodotBlenderToolRuntime(projectRoot = '', projectId = 'v0id') {
  const engineDir = resolveGameEngineDir(projectRoot);

  const toolDefinitions = [
    {
      type: 'function',
      function: {
        name: 'godot_studio',
        description: 'Operações nativas no Godot 4.3 integrado ao V0id: escanear projeto, inspecionar árvore .tscn, validar sintaxe/cena em modo headless (--check-only/--quit), abrir Editor ou rodar/ler logs do jogo.',
        parameters: {
          type: 'object',
          properties: {
            action: {
              type: 'string',
              enum: ['scan_workspace', 'inspect_scene', 'check_headless', 'open_editor', 'run_game', 'stop_game', 'logs'],
              description: 'Ação a executar no Godot 4.3'
            },
            scenePath: { type: 'string', description: 'Caminho relativo da cena .tscn (ex: scenes/main.tscn)' },
            scriptPath: { type: 'string', description: 'Caminho relativo do script .gd para check_headless (ex: scripts/player.gd)' }
          },
          required: ['action']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'blender_studio',
        description: 'Operações nativas no Blender 4.x integrado ao V0id: status, executar script Python bpy headless seguro para gerar/editar e exportar .glb direto para assets/models/, exportar .blend -> .glb ou abrir no Blender GUI.',
        parameters: {
          type: 'object',
          properties: {
            action: {
              type: 'string',
              enum: ['status', 'run_bpy', 'export_blend_to_glb', 'open_gui'],
              description: 'Ação a executar no Blender 4.x'
            },
            scriptCode: { type: 'string', description: 'Código Python bpy completo (para action="run_bpy"). Use os.environ["V0ID_OUTPUT_GLB"] no export_scene.gltf.' },
            outputGlbName: { type: 'string', description: 'Nome base do .glb de saída em assets/models/ (ex: espada_cyber)' },
            blendFile: { type: 'string', description: 'Caminho relativo de um .blend do projeto (opcional)' },
            glbFile: { type: 'string', description: 'Caminho relativo de um .glb para abrir no Blender GUI' }
          },
          required: ['action']
        }
      }
    }
  ];

  const toolHandlers = {
    godot_studio: async (args = {}) => {
      const targetDir = resolveGameEngineDir(args.projectRoot || engineDir);
      const act = String(args.action || 'scan_workspace');

      if (act === 'scan_workspace') {
        const godot = findGodotPaths();
        const ws = scanGameWorkspace(targetDir);
        return JSON.stringify({ engineDir: targetDir, godot: { installed: godot.installed, source: godot.source }, workspace: ws }, null, 2);
      }
      if (act === 'inspect_scene') {
        const abs = resolveInsideDir(targetDir, args.scenePath || 'scenes/main.tscn');
        if (!abs || !fs.existsSync(abs)) return JSON.stringify({ ok: false, error: `Cena não encontrada: ${args.scenePath || 'scenes/main.tscn'}` });
        const parsed = parseTscnScene(fs.readFileSync(abs, 'utf8'));
        return JSON.stringify({ ok: true, scene: path.relative(targetDir, abs).replace(/\\/g, '/'), ...parsed }, null, 2);
      }
      if (act === 'check_headless') {
        const chk = await checkGodotHeadless(targetDir, args.scriptPath || '');
        return JSON.stringify(chk, null, 2);
      }
      if (act === 'open_editor') {
        const opened = openGodotEditor(targetDir, args.scenePath || 'res://scenes/main.tscn');
        return JSON.stringify({ ok: true, ...opened });
      }
      if (act === 'run_game') {
        const run = runGodotGame(targetDir, projectId);
        return JSON.stringify({ ok: true, pid: run.pid, running: run.running, logs: run.logs });
      }
      if (act === 'stop_game') {
        return JSON.stringify({ ok: true, ...stopGodotGame(projectId) });
      }
      if (act === 'logs') {
        return JSON.stringify({ ok: true, ...getGodotRunStatus(projectId) }, null, 2);
      }
      return JSON.stringify({ ok: false, error: `Ação godot_studio desconhecida: ${act}` });
    },

    blender_studio: async (args = {}) => {
      const targetDir = resolveGameEngineDir(args.projectRoot || engineDir);
      const act = String(args.action || 'status');

      if (act === 'status') {
        const bl = findBlenderPath();
        const ws = scanGameWorkspace(targetDir);
        return JSON.stringify({
          blender: bl,
          engineDir: targetDir,
          blends: ws.blends,
          models: ws.models
        }, null, 2);
      }
      if (act === 'run_bpy') {
        const res = await runBlenderHeadlessBpy({
          scriptCode: args.scriptCode || '',
          outputGlbName: args.outputGlbName || 'v0id_asset',
          blendFile: args.blendFile || '',
          engineDir: targetDir
        });
        return JSON.stringify(res, null, 2);
      }
      if (act === 'export_blend_to_glb') {
        const bl = findBlenderPath();
        if (!bl.installed) return JSON.stringify({ ok: false, error: 'Blender não encontrado.' });
        const absBlend = resolveInsideDir(targetDir, args.blendFile || '');
        if (!absBlend || !fs.existsSync(absBlend)) return JSON.stringify({ ok: false, error: `Arquivo .blend não encontrado: ${args.blendFile}` });
        const slug = String(args.outputGlbName || path.basename(absBlend, path.extname(absBlend))).replace(/[^a-zA-Z0-9_-]+/g, '_');
        const outDir = path.join(targetDir, 'assets', 'models');
        fs.mkdirSync(outDir, { recursive: true });
        const outGlb = path.join(outDir, `${slug}.glb`);
        try {
          const { stdout, stderr } = await execFileAsync(
            bl.path,
            ['--background', absBlend, '--python-exit-code', '1', '--python', BLENDER_PIPELINE_PATH, '--', '--output', outGlb, '--triangulate'],
            { cwd: targetDir, timeout: 60_000, windowsHide: true }
          );
          const size = fs.existsSync(outGlb) ? fs.statSync(outGlb).size : 0;
          return JSON.stringify({
            ok: size > 0,
            outputPath: path.relative(targetDir, outGlb).replace(/\\/g, '/'),
            glbSize: size,
            output: [stdout, stderr].filter(Boolean).join('\n').trim().slice(-2000)
          }, null, 2);
        } catch (err) {
          return JSON.stringify({ ok: false, error: [err.stderr, err.stdout, err.message].filter(Boolean).join('\n').trim().slice(-2000) });
        }
      }
      if (act === 'open_gui') {
        const blendAbs = args.blendFile ? resolveInsideDir(targetDir, args.blendFile) : '';
        const glbAbs = args.glbFile ? resolveInsideDir(targetDir, args.glbFile) : '';
        const opened = openBlenderGui({ blendFile: blendAbs || undefined, glbFile: glbAbs || undefined });
        return JSON.stringify({ ok: true, ...opened });
      }
      return JSON.stringify({ ok: false, error: `Ação blender_studio desconhecida: ${act}` });
    }
  };

  return { toolDefinitions, toolHandlers, engineDir };
}
