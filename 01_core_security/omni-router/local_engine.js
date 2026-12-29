// =========================================================================
// V0id OS — Embedded Portable Local LLM Engine (llama.cpp Vulkan / CPU)
// Roda modelos .gguf (ex: Qwen3-8B-Abliterated) 100% dentro do V0id sem
// precisar instalar Ollama ou LM Studio. Expõe OpenAI API em 127.0.0.1:8080/v1
// =========================================================================

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const LOCAL_ENGINE_DIR = path.join(__dirname, 'local-engine');
export const LOCAL_BIN_DIR = path.join(LOCAL_ENGINE_DIR, 'bin');
export const LOCAL_MODELS_DIR = path.join(LOCAL_ENGINE_DIR, 'models');

export const LLAMA_VULKAN_URL =
  'https://github.com/ggml-org/llama.cpp/releases/download/b13669/llama-b13669-bin-win-vulkan-x64.zip';

export const LOCAL_MODEL_CATALOG = [
  {
    id: 'qwen3-8b-abliterated',
    name: 'Qwen3 8B Abliterated (Q4_K_M)',
    filename: 'mlabonne_Qwen3-8B-abliterated-Q4_K_M.gguf',
    sizeGB: 4.68,
    description: 'Sem censura, excelente em código + raciocínio + tool-calling nativo (--jinja). Ideal para 16-24 GB RAM.',
    url: 'https://huggingface.co/bartowski/mlabonne_Qwen3-8B-abliterated-GGUF/resolve/main/mlabonne_Qwen3-8B-abliterated-Q4_K_M.gguf'
  },
  {
    id: 'qwen3-8b-abliterated-iq4xs',
    name: 'Qwen3 8B Abliterated Compact (IQ4_XS)',
    filename: 'mlabonne_Qwen3-8B-abliterated-IQ4_XS.gguf',
    sizeGB: 4.25,
    description: 'Versão ~430 MB mais leve do Qwen3-8B sem censura, mantendo alta qualidade de código.',
    url: 'https://huggingface.co/bartowski/mlabonne_Qwen3-8B-abliterated-GGUF/resolve/main/mlabonne_Qwen3-8B-abliterated-IQ4_XS.gguf'
  }
];

const engineState = (globalThis.__v0idLocalLlmState ??= {
  proc: null,
  pid: null,
  running: false,
  starting: false,
  port: 8080,
  backend: 'idle',
  activeModel: '',
  startedAt: null,
  lastError: null,
  logs: [],
  downloads: {
    runtime: { state: 'idle', percent: 0, downloadedMB: 0, totalMB: 0, message: '', error: null },
    model: { state: 'idle', percent: 0, downloadedMB: 0, totalMB: 0, modelId: '', message: '', error: null }
  }
});

function pushLog(line) {
  const clean = String(line || '').trim();
  if (!clean) return;
  engineState.logs.push(clean);
  if (engineState.logs.length > 150) engineState.logs.splice(0, engineState.logs.length - 150);
}

export function findLlamaServer() {
  if (!fs.existsSync(LOCAL_BIN_DIR)) return null;
  const walk = (dir, depth = 0) => {
    if (depth > 3) return null;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (!e.isDirectory() && e.name.toLowerCase() === 'llama-server.exe') return full;
    }
    for (const e of entries) {
      if (e.isDirectory()) {
        const hit = walk(path.join(dir, e.name), depth + 1);
        if (hit) return hit;
      }
    }
    return null;
  };
  return walk(LOCAL_BIN_DIR);
}

export function listLocalGgufModels() {
  if (!fs.existsSync(LOCAL_MODELS_DIR)) return [];
  try {
    return fs.readdirSync(LOCAL_MODELS_DIR)
      .filter(f => f.toLowerCase().endsWith('.gguf') && !f.toLowerCase().endsWith('.part'))
      .map(filename => {
        const fullPath = path.join(LOCAL_MODELS_DIR, filename);
        const stat = fs.statSync(fullPath);
        const cat = LOCAL_MODEL_CATALOG.find(c => c.filename === filename);
        return {
          filename,
          name: cat?.name || filename.replace(/\.gguf$/i, ''),
          sizeMB: Math.round(stat.size / 1048576),
          sizeGB: Number((stat.size / 1073741824).toFixed(2)),
          path: fullPath
        };
      })
      .sort((a, b) => a.filename.localeCompare(b.filename));
  } catch {
    return [];
  }
}

export function getLocalEngineStatus() {
  const serverExe = findLlamaServer();
  const models = listLocalGgufModels();
  return {
    runtimeInstalled: Boolean(serverExe),
    serverExe: serverExe || '',
    modelsDir: LOCAL_MODELS_DIR,
    models,
    running: engineState.running,
    starting: engineState.starting,
    pid: engineState.pid,
    port: engineState.port,
    baseUrl: `http://127.0.0.1:${engineState.port}/v1`,
    backend: engineState.backend,
    activeModel: engineState.activeModel,
    startedAt: engineState.startedAt,
    lastError: engineState.lastError,
    logs: engineState.logs.slice(-60),
    downloads: {
      runtime: { ...engineState.downloads.runtime },
      model: { ...engineState.downloads.model }
    }
  };
}

async function streamDownloadToFile(url, destFile, progressObj, label, expectedMagic) {
  progressObj.state = 'downloading';
  progressObj.percent = 0;
  progressObj.downloadedMB = 0;
  progressObj.totalMB = 0;
  progressObj.error = null;
  progressObj.message = `Baixando ${label}...`;

  const tmpFile = `${destFile}.part`;
  fs.mkdirSync(path.dirname(destFile), { recursive: true });

  try {
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(1_800_000) });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} ao baixar ${label}`);
    const totalBytes = Number(res.headers.get('content-length') || 0);
    progressObj.totalMB = Number((totalBytes / 1048576).toFixed(1));

    const ws = fs.createWriteStream(tmpFile);
    const reader = res.body.getReader();
    let received = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!ws.write(Buffer.from(value))) {
        await new Promise(resolve => ws.once('drain', resolve));
      }
      received += value.byteLength;
      progressObj.downloadedMB = Number((received / 1048576).toFixed(1));
      if (totalBytes > 0) {
        progressObj.percent = Math.min(98, Math.round((received / totalBytes) * 98));
        progressObj.message = `Baixando ${label}: ${progressObj.downloadedMB} / ${progressObj.totalMB} MB (${progressObj.percent}%)`;
      }
    }

    await new Promise((resolve, reject) => {
      ws.end(() => resolve(undefined));
      ws.on('error', reject);
    });

    if (expectedMagic) {
      const fd = fs.openSync(tmpFile, 'r');
      const hdr = Buffer.alloc(expectedMagic.length);
      fs.readSync(fd, hdr, 0, expectedMagic.length, 0);
      fs.closeSync(fd);
      if (hdr.toString('ascii') !== expectedMagic) {
        throw new Error(`Assinatura inválida em ${label} (esperado "${expectedMagic}").`);
      }
    }

    if (fs.existsSync(destFile)) fs.unlinkSync(destFile);
    fs.renameSync(tmpFile, destFile);
    return destFile;
  } catch (err) {
    progressObj.state = 'error';
    progressObj.error = err.message;
    progressObj.message = `Erro: ${err.message}`;
    try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch {}
    throw err;
  }
}

export async function downloadLlamaRuntimeSync() {
  const st = engineState.downloads.runtime;
  if (st.state === 'downloading' || st.state === 'extracting') {
    return { started: false, status: { ...st } };
  }
  const tmpZip = path.join(os.tmpdir(), `v0id_llama_vulkan_${Date.now()}.zip`);
  try {
    await streamDownloadToFile(LLAMA_VULKAN_URL, tmpZip, st, 'llama.cpp Vulkan Win64', 'PK');
    st.state = 'extracting';
    st.percent = 99;
    st.message = 'Extraindo llama-server.exe (Vulkan)...';
    fs.mkdirSync(LOCAL_BIN_DIR, { recursive: true });
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', 'Expand-Archive -LiteralPath $env:V0ID_ZIP -DestinationPath $env:V0ID_DEST -Force'],
      { timeout: 180_000, windowsHide: true, env: { ...process.env, V0ID_ZIP: tmpZip, V0ID_DEST: LOCAL_BIN_DIR } }
    );
    st.state = 'done';
    st.percent = 100;
    st.message = 'llama-server (Vulkan + CPU) instalado no V0id!';
    return { started: true, done: true, serverExe: findLlamaServer() };
  } finally {
    try { if (fs.existsSync(tmpZip)) fs.unlinkSync(tmpZip); } catch {}
  }
}

export function startRuntimeDownload() {
  const st = engineState.downloads.runtime;
  if (st.state === 'downloading' || st.state === 'extracting') {
    return { started: false, status: { ...st } };
  }
  downloadLlamaRuntimeSync().catch(() => {});
  return { started: true, status: { ...st } };
}

export async function downloadModelSync(modelId = 'qwen3-8b-abliterated') {
  const entry = LOCAL_MODEL_CATALOG.find(m => m.id === modelId) || LOCAL_MODEL_CATALOG[0];
  const st = engineState.downloads.model;
  if (st.state === 'downloading') {
    return { started: false, status: { ...st } };
  }
  st.modelId = entry.id;
  const target = path.join(LOCAL_MODELS_DIR, entry.filename);
  await streamDownloadToFile(entry.url, target, st, entry.name, 'GGUF');
  st.state = 'done';
  st.percent = 100;
  st.message = `${entry.name} pronto no V0id!`;
  return { started: true, done: true, path: target, filename: entry.filename };
}

export function startModelDownload(modelId = 'qwen3-8b-abliterated') {
  const st = engineState.downloads.model;
  if (st.state === 'downloading') {
    return { started: false, status: { ...st } };
  }
  downloadModelSync(modelId).catch(() => {});
  return { started: true, status: { ...st } };
}

async function waitForHealth(port, proc, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  let exited = false;
  let exitCode = null;
  const onExit = (code) => { exited = true; exitCode = code; };
  proc.once('exit', onExit);
  try {
    while (Date.now() < deadline) {
      if (exited) {
        throw new Error(`llama-server encerrou durante a carga (exit ${exitCode}).`);
      }
      try {
        const r = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1500) });
        if (r.ok) {
          const j = await r.json().catch(() => ({}));
          if (!j.status || j.status === 'ok') return true;
        }
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 750));
    }
    throw new Error(`Timeout aguardando llama-server ficar pronto na porta ${port}.`);
  } finally {
    proc.off('exit', onExit);
  }
}

function spawnAttempt({ serverExe, modelPath, port, ctxSize, gpuLayers, threads }) {
  const alias = path.basename(modelPath, '.gguf');
  const args = [
    '--model', modelPath,
    '--alias', alias,
    '--host', '127.0.0.1',
    '--port', String(port),
    '--ctx-size', String(ctxSize),
    '--threads', String(threads),
    '--n-gpu-layers', String(gpuLayers),
    '--timeout', '86400', // padrão 600s cortaria respostas longas da IA local
    '--jinja'
  ];
  const proc = spawn(serverExe, args, {
    cwd: path.dirname(serverExe),
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  proc.stdout.on('data', d => String(d).split(/\r?\n/).forEach(pushLog));
  proc.stderr.on('data', d => String(d).split(/\r?\n/).forEach(pushLog));
  return proc;
}

export function stopLocalServer() {
  const pid = engineState.pid;
  if (pid) {
    try {
      if (process.platform === 'win32') {
        execFileSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      } else {
        engineState.proc?.kill('SIGTERM');
      }
    } catch {}
  }
  engineState.proc = null;
  engineState.pid = null;
  engineState.running = false;
  engineState.starting = false;
  engineState.backend = 'idle';
  engineState.activeModel = '';
  engineState.startedAt = null;
  return { stopped: true, pid };
}

export async function startLocalServer({ modelFile, port = 8080, useGpu = true, ctxSize = 8192 } = {}) {
  const serverExe = findLlamaServer();
  if (!serverExe) {
    throw new Error('Motor portátil llama-server não instalado. Baixe o runtime Vulkan primeiro.');
  }

  const models = listLocalGgufModels();
  const chosen = modelFile
    ? models.find(m => m.filename === path.basename(modelFile))
    : models[0];
  if (!chosen) {
    throw new Error('Nenhum modelo .gguf encontrado em local-engine/models/. Baixe o Qwen3-8B primeiro.');
  }

  stopLocalServer();
  engineState.starting = true;
  engineState.lastError = null;
  engineState.logs = [];
  engineState.port = Number(port) || 8080;

  const threads = Math.max(2, Math.min(8, Math.floor(os.cpus().length / 2) || 4));
  const attempts = useGpu
    ? [
        { label: 'Vulkan GPU (Iris Xe)', gpuLayers: 99 },
        { label: 'CPU AVX2 (Fallback)', gpuLayers: 0 }
      ]
    : [{ label: 'CPU AVX2', gpuLayers: 0 }];

  let lastErr = null;
  for (const att of attempts) {
    pushLog(`[V0id Local Engine] Iniciando ${chosen.filename} via ${att.label} (porta ${engineState.port})...`);
    const proc = spawnAttempt({
      serverExe,
      modelPath: chosen.path,
      port: engineState.port,
      ctxSize,
      gpuLayers: att.gpuLayers,
      threads
    });
    engineState.proc = proc;
    engineState.pid = proc.pid;

    try {
      await waitForHealth(engineState.port, proc, 90_000);
      engineState.running = true;
      engineState.starting = false;
      engineState.backend = att.label;
      engineState.activeModel = chosen.filename.replace(/\.gguf$/i, '');
      engineState.startedAt = new Date().toISOString();

      proc.once('exit', (code) => {
        if (engineState.pid === proc.pid) {
          engineState.running = false;
          engineState.starting = false;
          engineState.pid = null;
          engineState.proc = null;
          engineState.backend = 'idle';
          pushLog(`[V0id Local Engine] Processo encerrado (exit ${code ?? 0}).`);
        }
      });

      return getLocalEngineStatus();
    } catch (err) {
      lastErr = err;
      pushLog(`[V0id Local Engine] ${att.label} falhou: ${err.message}`);
      try {
        if (process.platform === 'win32' && proc.pid) {
          execFileSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
        } else {
          proc.kill('SIGKILL');
        }
      } catch {}
    }
  }

  engineState.starting = false;
  engineState.running = false;
  engineState.pid = null;
  engineState.proc = null;
  engineState.backend = 'error';
  engineState.lastError = lastErr?.message || 'Falha ao iniciar llama-server.';
  throw new Error(engineState.lastError);
}

export function deleteLocalModel(filename) {
  const base = path.basename(String(filename || ''));
  if (!base.toLowerCase().endsWith('.gguf')) throw new Error('Arquivo inválido.');
  const target = path.join(LOCAL_MODELS_DIR, base);
  if (!fs.existsSync(target)) throw new Error('Modelo não encontrado.');
  if (engineState.running && engineState.activeModel === base.replace(/\.gguf$/i, '')) {
    stopLocalServer();
  }
  fs.unlinkSync(target);
  return { deleted: base };
}
