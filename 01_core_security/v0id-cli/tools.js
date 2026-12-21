// V0id CLI - Core Deterministic Local Tools Engine
import fs from 'node:fs';
import path from 'node:path';
import { execSync, execFileSync, execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
const execFileAsync = promisify(execFile);
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { flowBridge } from '../flow-bridge/flow_client.js';
import {
  analyzeCommand,
  checkFileAccess,
  redactSecrets,
  maskEnvContent,
  validateOutboundUrl,
  scanUntrustedContent
} from '../security-guard/guard.js';

/** Resolve e injeta git.exe no PATH no Windows (cobre atualizações do GitHub Desktop). */
export function ensureGitInPath() {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore', timeout: 3000 });
    return 'git';
  } catch {}
  if (process.platform !== 'win32') return null;

  const candidates = [
    'C:\\Program Files\\Git\\cmd\\git.exe',
    'C:\\Program Files (x86)\\Git\\cmd\\git.exe'
  ];
  const ghRoot = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'GitHubDesktop');
  if (fs.existsSync(ghRoot)) {
    try {
      const dirs = fs.readdirSync(ghRoot, { withFileTypes: true })
        .filter(d => d.isDirectory() && d.name.startsWith('app-'))
        .map(d => d.name)
        .sort()
        .reverse();
      for (const d of dirs) {
        candidates.push(path.join(ghRoot, d, 'resources', 'app', 'git', 'cmd', 'git.exe'));
      }
    } catch {}
  }

  for (const exe of candidates) {
    if (fs.existsSync(exe)) {
      const dir = path.dirname(exe);
      const cur = process.env.PATH || process.env.Path || '';
      if (!cur.toLowerCase().includes(dir.toLowerCase())) {
        process.env.PATH = `${dir}${path.delimiter}${cur}`;
      }
      return exe;
    }
  }
  return null;
}

ensureGitInPath();

export function compressOutput(text, maxLines = 80) {
  if (!text || typeof text !== 'string') return '';
  const lines = text.split('\n');
  if (lines.length <= maxLines) return text;
  const half = Math.floor(maxLines / 2);
  return [
    ...lines.slice(0, half),
    `... [RTK SLIM: ${lines.length - maxLines} linhas comprimidas] ...`,
    ...lines.slice(lines.length - half)
  ].join('\n');
}

export function getActiveProjectRoot(overrideRoot) {
  if (overrideRoot && fs.existsSync(overrideRoot)) return overrideRoot;
  if (process.env.V0ID_PROJECT_ROOT && fs.existsSync(process.env.V0ID_PROJECT_ROOT)) {
    return process.env.V0ID_PROJECT_ROOT;
  }
  const cwd = process.cwd();
  return cwd.toLowerCase().endsWith('ui-launcher') ? path.resolve(cwd, '..') : cwd;
}

export function resolveV0idPath(rawPath, customProjectRoot) {
  if (!rawPath) return getActiveProjectRoot(customProjectRoot);
  if (path.isAbsolute(rawPath)) return rawPath;

  const projectRoot = getActiveProjectRoot(customProjectRoot);
  const cwd = process.cwd();
  const isUiLauncher = cwd.toLowerCase().endsWith('ui-launcher');
  const v0idRoot = isUiLauncher ? path.resolve(cwd, '..') : cwd;

  // 1. Se há um projeto ativo e o arquivo existe dentro dele, prioridade máxima
  if (projectRoot) {
    const projCandidate = path.resolve(projectRoot, rawPath);
    if (fs.existsSync(projCandidate)) return projCandidate;
  }

  // 2. Tenta a partir de V0ID_ROOT (ex: c:\V0id\SOUL.md ou c:\V0id\V0ID_SPEC.md)
  const rootCandidate = path.resolve(v0idRoot, rawPath);
  if (fs.existsSync(rootCandidate)) return rootCandidate;

  // 3. Tenta a partir do diretório de execução atual
  const cwdCandidate = path.resolve(cwd, rawPath);
  if (fs.existsSync(cwdCandidate)) return cwdCandidate;

  // 4. Tenta dentro de c:\V0id\projetos\<rawPath>
  const projCandidate = path.resolve(v0idRoot, 'projetos', rawPath);
  if (fs.existsSync(projCandidate)) return projCandidate;

  // Se for criação de novo arquivo, grava na raiz do projeto ativo se configurado!
  if (projectRoot && !rawPath.startsWith('..') && !rawPath.includes('01_core') && !rawPath.includes('ui-launcher')) {
    return path.resolve(projectRoot, rawPath);
  }

  // Fallback padrão: raiz do V0id
  return rootCandidate;
}

export const snapshotRegistry = new Map();

// Processos em background ficam no globalThis: chat.ts reimporta este módulo (?t=) a cada request
const bgProcs = (globalThis.__v0idBgProcs ??= new Map());

// shortcut: denylist por regex, não é sandbox — bloqueia só o catastrófico/irreversível; ampliar se surgirem novos casos
export const DANGEROUS_CMD = new RegExp([
  String.raw`\bformat\s+[a-z]:`,
  String.raw`\b(diskpart|clear-disk|initialize-disk|format-volume|shutdown|restart-computer|stop-computer|bcdedit)\b`,
  String.raw`\bvssadmin\s+delete\b`,
  String.raw`\breg\s+delete\s+hklm`,
  String.raw`\brm\s+-rf?\s+[\/~](\s|$)`,
  String.raw`\b(remove-item|rm|del|rd|rmdir|erase)\b[^|;&]*\s["']?[a-z]:\\?\*?["']?(\s|$)`,
  String.raw`\bgit\s+push\b[^|;&]*\s(--force|-f)\b`
].join('|'), 'i');

// Comandos com efeitos colaterais relevantes (usa motor central de firewall de comandos)
export function getRiskyCommandReason(cmd) {
  const verdict = analyzeCommand(cmd);
  if (verdict.verdict === 'approve') return verdict.reason;
  return null;
}

export { analyzeCommand, checkFileAccess, redactSecrets, validateOutboundUrl, scanUntrustedContent };

export function pruneOldScreenshots(dir, maxKeep = 20) {
  try {
    const shots = fs.readdirSync(dir)
      .filter(f => /^shot_\d+\.png$/.test(f))
      .sort()
      .reverse();
    for (const old of shots.slice(maxKeep)) {
      try { fs.unlinkSync(path.join(dir, old)); } catch {}
    }
  } catch {}
}

export function htmlToText(html) {
  return String(html)
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

const capChars = (s, n = 12000) => s.length > n ? `${s.slice(0, n)} ... [cortado: ${s.length} caracteres no total]` : s;

const BROWSER_PATHS = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
];

function v0idRootDir() {
  return process.cwd().toLowerCase().endsWith('ui-launcher') ? path.resolve(process.cwd(), '..') : process.cwd();
}

function killTree(pid) {
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-pid, 'SIGTERM');
  } catch {}
}

export function createSnapshot(filePath) {
  try {
    const fullPath = path.isAbsolute(filePath) ? filePath : resolveV0idPath(filePath);
    const exists = fs.existsSync(fullPath);
    const content = exists ? fs.readFileSync(fullPath, 'utf8') : '';
    const isNewFile = !exists;
    const snapId = `snap_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const record = { filePath: fullPath, content, isNewFile, timestamp: Date.now() };
    snapshotRegistry.set(snapId, record);

    // Persiste no disco para compartilhamento entre processos e sobrevivência a reinicializações
    const snapDir = path.resolve(v0idRootDir(), '03_chat_projects_nexus', 'nexus-db', 'snapshots');
    fs.mkdirSync(snapDir, { recursive: true });
    fs.writeFileSync(path.join(snapDir, `${snapId}.json`), JSON.stringify(record), 'utf8');

    return snapId;
  } catch {}
  return null;
}

export function rollbackSnapshot(snapId) {
  const snapDir = path.resolve(v0idRootDir(), '03_chat_projects_nexus', 'nexus-db', 'snapshots');
  const snapFile = path.resolve(snapDir, `${snapId}.json`);
  let item = snapshotRegistry.get(snapId);
  if (!item && fs.existsSync(snapFile)) {
    try {
      item = JSON.parse(fs.readFileSync(snapFile, 'utf8'));
    } catch {}
  }
  if (!item) throw new Error(`Snapshot expirado ou não encontrado: ${snapId}`);
  if (item.isNewFile) {
    if (fs.existsSync(item.filePath)) fs.unlinkSync(item.filePath);
  } else {
    fs.mkdirSync(path.dirname(item.filePath), { recursive: true });
    fs.writeFileSync(item.filePath, item.content, 'utf8');
  }
  snapshotRegistry.delete(snapId);
  try { if (fs.existsSync(snapFile)) fs.unlinkSync(snapFile); } catch {}
  return `OK: Alteração no arquivo ${path.basename(item.filePath)} revertida com sucesso!`;
}

export function recordSnapshotAfter(snapId, newContent) {
  try {
    if (!snapId) return;
    const item = snapshotRegistry.get(snapId);
    if (item) {
      item.newContent = newContent;
      snapshotRegistry.set(snapId, item);
    }
    const snapFile = path.resolve(v0idRootDir(), '03_chat_projects_nexus', 'nexus-db', 'snapshots', `${snapId}.json`);
    if (fs.existsSync(snapFile)) {
      try {
        const diskItem = JSON.parse(fs.readFileSync(snapFile, 'utf8'));
        diskItem.newContent = newContent;
        fs.writeFileSync(snapFile, JSON.stringify(diskItem), 'utf8');
      } catch {}
    }
  } catch {}
}

export function listSnapshots(limit = 20, projectRoot = null) {
  const snapDir = path.resolve(v0idRootDir(), '03_chat_projects_nexus', 'nexus-db', 'snapshots');
  if (!fs.existsSync(snapDir)) return [];
  const normRoot = projectRoot ? path.resolve(projectRoot).toLowerCase() : null;
  const files = fs.readdirSync(snapDir).filter(f => f.endsWith('.json'));
  const list = [];
  for (const f of files) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(snapDir, f), 'utf8'));
      if (normRoot && data.filePath) {
        const resolved = path.resolve(data.filePath).toLowerCase();
        if (resolved !== normRoot && !resolved.startsWith(normRoot + path.sep)) continue;
      }
      list.push({
        id: f.replace('.json', ''),
        filePath: data.filePath,
        fileName: path.basename(data.filePath),
        timestamp: data.timestamp,
        isNewFile: !!data.isNewFile,
        hasOld: !data.isNewFile && !!data.content,
        hasNew: !!data.newContent,
        oldContent: data.content || '',
        newContent: data.newContent || ''
      });
    } catch {}
  }
  return list.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)).slice(0, limit);
}

export const tools = {
  read_file: (args = {}) => {
    const rawPath = args.filePath || args.filepath || args.path || args.file;
    if (!rawPath) throw new Error('read_file: parâmetro filePath ausente.');
    const fullPath = resolveV0idPath(rawPath, args.projectRoot);
    const access = checkFileAccess(fullPath, 'read');
    if (!access.allowed) {
      throw new Error(`BLOQUEADO pelo Security Guard: ${access.reason}`);
    }
    if (!fs.existsSync(fullPath)) {
      throw new Error(`File not found: ${rawPath} (buscado em ${fullPath})`);
    }
    let content = fs.readFileSync(fullPath, 'utf8');
    if (access.redactEnv) {
      content = `# [V0ID DLP: Valores secretos mascarados automaticamente para proteger suas chaves]\n${maskEnvContent(content)}`;
    }
    const lines = content.split('\n');
    const start = args.startLine ? Math.max(1, args.startLine) : 1;
    const end = args.endLine ? Math.min(lines.length, args.endLine) : lines.length;

    // Se o arquivo for muito longo e nenhuma faixa foi pedida, lê até 350 linhas (ou 1000 se RTK Slim estiver OFF)
    const maxLines = args.rtkSlim === false ? 1000 : 350;
    if (!args.endLine && end - start + 1 > maxLines) {
      const last = start + maxLines - 1;
      const slice = lines.slice(start - 1, last).join('\n');
      return `${slice}\n\n... [Arquivo longo: mostrando linhas ${start} a ${last} de ${lines.length}. Use startLine e endLine para ler outras seções com precisão.]`;
    }
    return lines.slice(start - 1, end).join('\n');
  },

  write_file: (args = {}) => {
    const rawPath = args.filePath || args.filepath || args.path || args.file;
    if (!rawPath) throw new Error('write_file: parâmetro filePath ausente.');
    const content = args.content !== undefined ? args.content : (args.code !== undefined ? args.code : args.text);
    if (content === undefined || content === null) throw new Error('write_file: parâmetro content ausente.');
    const fullPath = resolveV0idPath(rawPath, args.projectRoot);
    const access = checkFileAccess(fullPath, 'write');
    if (!access.allowed) {
      throw new Error(`BLOQUEADO pelo Security Guard: ${access.reason}`);
    }
    const snapId = createSnapshot(fullPath);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, String(content), 'utf8');
    if (snapId) recordSnapshotAfter(snapId, String(content));
    const snapSuffix = snapId ? ` [SNAPSHOT:${snapId}]` : '';
    return `OK: ${rawPath} gravado com sucesso (${Buffer.byteLength(String(content), 'utf8')} bytes em ${fullPath})${snapSuffix}`;
  },

  rollback_diff: (args = {}) => {
    const snapId = args.snapshotId || args.snapId || args.id;
    if (!snapId) throw new Error('rollback_diff: parâmetro snapshotId ausente.');
    return rollbackSnapshot(snapId);
  },

  apply_diff: (args = {}) => {
    const rawPath = args.filePath || args.filepath || args.path || args.file;
    if (!rawPath) throw new Error('apply_diff: parâmetro filePath ausente.');
    const fullPath = resolveV0idPath(rawPath, args.projectRoot);
    const access = checkFileAccess(fullPath, 'write');
    if (!access.allowed) {
      throw new Error(`BLOQUEADO pelo Security Guard: ${access.reason}`);
    }
    if (!fs.existsSync(fullPath)) {
      throw new Error(`File not found: ${rawPath}`);
    }
    const target = args.target;
    const replacement = args.replacement !== undefined ? args.replacement : '';
    if (!target) throw new Error('apply_diff: parâmetro target ausente.');
    const original = fs.readFileSync(fullPath, 'utf8');

    // Casa o trecho no estilo de quebra de linha do próprio arquivo, sem converter o resto do arquivo (evita diff gigante no git)
    const eol = original.includes('\r\n') ? '\r\n' : '\n';
    const toEol = (s) => s.replace(/\r\n/g, '\n').replace(/\n/g, eol);
    const t = original.includes(target) ? target : toEol(target);
    const occurrences = original.split(t).length - 1;
    if (occurrences === 0) {
      throw new Error(`Target string not found in ${rawPath}. Leia o arquivo com read_file e copie o trecho exato (incluindo indentação).`);
    }
    if (occurrences > 1) {
      throw new Error(`Target ambíguo: aparece ${occurrences} vezes em ${rawPath}. Inclua mais linhas de contexto ao redor para identificar um único trecho.`);
    }
    const snapId = createSnapshot(fullPath);
    const snapSuffix = snapId ? ` [SNAPSHOT:${snapId}]` : '';
    const idx = original.indexOf(t);
    const updated = original.slice(0, idx) + toEol(replacement) + original.slice(idx + t.length);
    fs.writeFileSync(fullPath, updated, 'utf8');
    if (snapId) recordSnapshotAfter(snapId, updated);
    return `OK: Diff aplicado com sucesso em ${rawPath}${snapSuffix}`;
  },

  list_dir: (args = {}) => {
    const rawPath = args.dirPath || args.dir || args.path || '.';
    const root = getActiveProjectRoot(args.projectRoot);
    const fullPath = (rawPath === '.' || rawPath === './') ? root : resolveV0idPath(rawPath, root);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`Directory not found: ${rawPath} (${fullPath})`);
    }
    const entries = fs.readdirSync(fullPath, { withFileTypes: true });
    const formatted = entries.map(e => {
      const type = e.isDirectory() ? '[DIR]' : '[FILE]';
      return `${type.padEnd(7)} ${e.name}`;
    }).join('\n');
    return args.rtkSlim === false ? formatted : compressOutput(formatted, 60);
  },

  search_code: (args = {}) => {
    const query = args.query || args.term || args.pattern;
    if (!query) throw new Error('search_code: parâmetro query ausente.');
    const root = getActiveProjectRoot(args.projectRoot);
    const dir = args.dirPath ? resolveV0idPath(args.dirPath, root) : root;
    // Args em array (sem shell): aspas/símbolos na query não quebram nem injetam comandos.
    // --no-index cobre pastas que não são repositório git; excludes evitam varrer dependências.
    const base = ['grep', '-n', '-I', '-i', '--max-count', '20', '-e', String(query)];
    const excludes = ['--', '.', ':!node_modules', ':!.next', ':!dist', ':!build', ':!.git'];
    for (const extra of [[], ['--no-index', '--exclude-standard']]) {
      try {
        const out = execFileSync('git', [...base.slice(0, 1), ...extra, ...base.slice(1), ...excludes], {
          cwd: dir, encoding: 'utf8', timeout: 15000, maxBuffer: 20 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore']
        });
        return args.rtkSlim === false ? out.trim() : compressOutput(out.trim(), 80);
      } catch (err) {
        if (err.status === 1) return `Nenhum resultado para "${query}" em ${dir}.`; // git grep: 1 = sem matches
      }
    }
    return `Busca falhou em ${dir} (git indisponível ou pasta inválida).`;
  },

  find_files: (args = {}) => {
    const rawPattern = String(args.pattern || args.glob || '*').trim() || '*';
    const root = getActiveProjectRoot(args.projectRoot);
    const dir = args.dirPath ? resolveV0idPath(args.dirPath, root) : root;
    if (!fs.existsSync(dir)) return `Diretório não encontrado: ${dir}`;
    // Walk nativo em Node.js (zero shell / imune a Command Injection)
    const skip = new Set(['node_modules', '.next', '.git', '.godot', 'dist', 'build', '.flow_browser', '__pycache__']);
    const escaped = rawPattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
    const matcher = new RegExp(`^${escaped}$`, 'i');
    const matches = [];
    const maxMatches = args.rtkSlim === false ? 200 : 45;
    const walk = (cur, depth = 0) => {
      if (depth > 8 || matches.length >= maxMatches) return;
      let entries;
      try { entries = fs.readdirSync(cur, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (matches.length >= maxMatches) break;
        if (skip.has(e.name)) continue;
        const full = path.join(cur, e.name);
        if (e.isDirectory()) {
          walk(full, depth + 1);
        } else {
          const rel = path.relative(dir, full).replace(/\\/g, '/');
          if (matcher.test(e.name) || matcher.test(rel)) {
            matches.push(full);
          }
        }
      }
    };
    walk(dir);
    if (matches.length === 0) return 'Nenhum arquivo encontrado com esse padrão.';
    return args.rtkSlim === false ? matches.join('\n') : compressOutput(matches.join('\n'), 45);
  },

  generate_image: async (args = {}) => {
    const prompt = args.prompt || args.description;
    if (!prompt) throw new Error('generate_image: parâmetro prompt ausente.');

    const aspectRatio = args.aspectRatio || '1:1';
    const width = args.width || (aspectRatio === '16:9' ? 1280 : (aspectRatio === '9:16' ? 720 : 1024));
    const height = args.height || (aspectRatio === '16:9' ? 720 : (aspectRatio === '9:16' ? 1280 : 1024));
    const seed = args.seed || Math.floor(Math.random() * 1000000);
    const uncensored = args.uncensored === true;
    const cwd = process.cwd().toLowerCase().endsWith('ui-launcher') ? path.resolve(process.cwd(), '..') : process.cwd();

    // Resolução de imagem de referência para Image-to-Image (Img2Img)
    const imageInput = args.imagePath || args.image || args.referenceImage;
    let refImageUri = null;
    if (imageInput && typeof imageInput === 'string') {
      if (imageInput.startsWith('data:image/') || imageInput.startsWith('http://') || imageInput.startsWith('https://')) {
        refImageUri = imageInput;
      } else {
        const candidatePaths = [
          path.resolve(imageInput),
          path.resolve(cwd, imageInput),
          path.resolve(cwd, 'ui-launcher', 'public', imageInput.replace(/^\//, '')),
          path.resolve(cwd, 'ui-launcher', imageInput)
        ];
        for (const p of candidatePaths) {
          if (fs.existsSync(p)) {
            const buf = fs.readFileSync(p);
            const ext = path.extname(p).toLowerCase().replace('.', '');
            const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : (ext === 'webp' ? 'image/webp' : 'image/png');
            refImageUri = `data:${mime};base64,${buf.toString('base64')}`;
            break;
          }
        }
      }
    }

    // Normaliza modelo solicitado pelo chat ou usuário
    let rawModel = String(args.model || (uncensored ? 'flux' : 'auto')).toLowerCase().trim();
    let requestedModel = 'nano-banana';
    if (uncensored || rawModel === '4' || rawModel.includes('flux')) {
      requestedModel = 'flux';
    } else if (rawModel === '1' || rawModel.includes('pro')) {
      requestedModel = 'nano-banana-pro';
    } else if (rawModel === '3' || rawModel.includes('lite')) {
      requestedModel = 'nano-banana-lite';
    } else if (rawModel === '2' || rawModel.includes('banana') || rawModel.includes('bana') || rawModel.includes('flow') || rawModel === 'auto') {
      requestedModel = 'nano-banana';
    } else {
      requestedModel = rawModel;
    }

    const saveAndReturn = (buffer, modelLabel, ext = 'png') => {
      const timestamp = Date.now();
      const filename = `img_${timestamp}_${seed.toString(36)}.${ext}`;
      const publicPath = path.resolve(cwd, 'ui-launcher', 'public', 'generated', filename);
      fs.mkdirSync(path.dirname(publicPath), { recursive: true });
      fs.writeFileSync(publicPath, buffer);
      try {
        const projDir = path.resolve(cwd, 'projetos', 'global', 'assets', 'images');
        fs.mkdirSync(projDir, { recursive: true });
        fs.writeFileSync(path.resolve(projDir, filename), buffer);
      } catch {}
      const webUrl = `/generated/${filename}`;
      const cleanPrompt = prompt.replace(/[\[\]\r\n]/g, ' ').slice(0, 80);
      return `OK: Imagem sintetizada com sucesso!\nURL: ${webUrl}\nArquivo salvo: ${publicPath}\nModelo: ${modelLabel} (${width}x${height}, seed: ${seed})\nExibição:\n![${cleanPrompt}](${webUrl})`;
    };

    // 1. Tenta Google Flow Bridge (Nano Banana via Edge com Google Pro)
    const isBananaRequested = !uncensored && (requestedModel.includes('banana') || requestedModel.includes('flow') || requestedModel === 'auto');
    if (isBananaRequested) {
      try {
        const clientPath = pathToFileURL(path.resolve(cwd, '01_core_security', 'flow-bridge', 'flow_client.js')).href + `?t=${Date.now()}`;
        const { flowBridge: liveBridge } = await import(clientPath);
        const bridge = liveBridge || flowBridge;
        if (bridge && bridge.isConfigured()) {
          const flowRes = await bridge.generateImage({ prompt, aspectRatio, timeoutMs: 65000 });
          if (flowRes && flowRes.buffer) {
            return saveAndReturn(flowRes.buffer, flowRes.modelUsed, flowRes.format || 'jpg');
          }
        }
      } catch (flowErr) {
        console.warn('[GoogleFlowBridge] Fallback ativo:', flowErr.message);
      }
    }

    // 2. Tenta Google Nano Banana Pro via Google AI Studio se houver GEMINI_API_KEY
    if (!uncensored && isBananaRequested && process.env.GEMINI_API_KEY) {
      const nanoModels = ['nano-banana-pro-preview', 'gemini-nano-banana-2.1', 'gemini-3.1-flash-image'];
      for (const nm of nanoModels) {
        try {
          const gUrl = `https://generativelanguage.googleapis.com/v1beta/models/${nm}:generateContent?key=${process.env.GEMINI_API_KEY}`;
          const gParts = [];
          if (refImageUri) {
            const m = refImageUri.match(/^data:([^;]+);base64,(.+)$/);
            if (m) {
              gParts.push({ inlineData: { mimeType: m[1], data: m[2] } });
            }
          }
          gParts.push({
            text: refImageUri
              ? `Transform and edit this reference image according to instructions: ${prompt}`
              : `Generate a high quality detailed image: ${prompt}`
          });

          const gRes = await fetch(gUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ contents: [{ parts: gParts }] }),
            signal: AbortSignal.timeout(35000)
          });
          if (gRes.ok) {
            const gJson = await gRes.json();
            const parts = gJson.candidates?.[0]?.content?.parts || [];
            const imgPart = parts.find(p => p.inlineData && p.inlineData.data);
            if (imgPart) {
              const buf = Buffer.from(imgPart.inlineData.data, 'base64');
              const ext = imgPart.inlineData.mimeType?.includes('jpeg') ? 'jpg' : 'png';
              const label = refImageUri ? `Google Nano Banana Img2Img (${nm})` : `Google Nano Banana (${nm})`;
              return saveAndReturn(buf, label, ext);
            }
          }
        } catch {}
      }
    }

    // 3. Motor Neural FLUX.1 (Black Forest Labs 12B - Qualidade Estúdio Midjourney-Tier) & Fallbacks
    const buildUrl = (m) => {
      const encoded = encodeURIComponent(prompt);
      let u = `https://image.pollinations.ai/prompt/${encoded}?width=${width}&height=${height}&model=${m}&nologo=true&seed=${seed}`;
      if (uncensored) u += '&safe=false';
      if (refImageUri) u += `&image=${encodeURIComponent(refImageUri)}`;
      if (process.env.POLLINATIONS_API_KEY) u += `&key=${encodeURIComponent(process.env.POLLINATIONS_API_KEY)}`;
      return u;
    };

    const fetchImage = async (url) => {
      try {
        let r = await fetch(url, { signal: AbortSignal.timeout(50000) });
        if (r.status === 402 || r.status === 503) {
          let waitSec = 0;
          try {
            const clone = r.clone();
            const errJson = await clone.json();
            const match = (errJson.error?.message || '').match(/Retry after (\d+)s/i);
            if (match) waitSec = parseInt(match[1], 10);
          } catch {}
          if (waitSec > 0 && waitSec <= 45) {
            await new Promise(resolve => setTimeout(resolve, (waitSec + 1) * 1000));
            r = await fetch(url, { signal: AbortSignal.timeout(50000) });
          }
        }
        return r;
      } catch (e) {
        return { ok: false, status: 500, statusText: e.message || 'Timeout' };
      }
    };

    // Ordem de prioridade para máxima qualidade visual:
    // flux (12B photoreal) -> turbo (rápido e sem limites de cota) -> sana
    const candidateModels = (requestedModel !== 'auto' && !requestedModel.includes('banana'))
      ? [requestedModel, 'flux', 'turbo']
      : ['flux', 'turbo', 'sana'];

    let usedModel = 'flux';
    let res = null;

    for (const m of candidateModels) {
      usedModel = m;
      res = await fetchImage(buildUrl(m));
      if (res && res.ok && (res.headers.get('content-type') || '').includes('image')) break;
    }

    if (!res || !res.ok || !(res.headers.get('content-type') || '').includes('image')) {
      throw new Error(`Falha ao sintetizar imagem (${res?.status || 500}): ${res?.statusText || 'Todos os motores de imagem falharam'}`);
    }

    const buffer = Buffer.from(await res.arrayBuffer());
    const modelLabels = {
      flux: 'FLUX.1 Schnell/Dev (12B High-Res)',
      turbo: 'SDXL Turbo (Fast Fallback)',
      sana: 'Sana Efficient (600M)'
    };
    const modelLabel = modelLabels[usedModel] || `Neural Engine (${usedModel})`;
    return saveAndReturn(buffer, modelLabel);
  },

  generate_video: async (args = {}) => {
    const prompt = args.prompt || args.description || 'Cinematic video animation';
    const duration = Math.min(Math.max(Number(args.duration) || 5, 2), 15);
    const aspectRatio = args.aspectRatio || '1:1';
    const motion = String(args.motion || 'rotate').toLowerCase();
    const withMusic = args.withMusic !== false;

    const cwd = process.cwd().toLowerCase().endsWith('ui-launcher') ? path.resolve(process.cwd(), '..') : process.cwd();
    const timestamp = Date.now();
    const seed = Math.floor(Math.random() * 1000000);
    const videoFilename = `video_${timestamp}_${seed.toString(36)}.mp4`;
    const publicVideoPath = path.resolve(cwd, 'ui-launcher', 'public', 'generated', videoFilename);
    fs.mkdirSync(path.dirname(publicVideoPath), { recursive: true });

    // 1. Localiza a imagem base para animar
    let sourceImgPath = null;
    if (args.imagePath) {
      const cleanPath = args.imagePath.replace(/^\//, '').replace(/^generated\//, 'ui-launcher/public/generated/');
      const candidate = resolveV0idPath(cleanPath);
      if (fs.existsSync(candidate)) sourceImgPath = candidate;
    }

    if (!sourceImgPath) {
      // Procura a imagem mais recente gerada em ui-launcher/public/generated/
      const genDir = path.resolve(cwd, 'ui-launcher', 'public', 'generated');
      if (fs.existsSync(genDir)) {
        const files = fs.readdirSync(genDir)
          .filter(f => /\.(jpg|jpeg|png)$/i.test(f) && !f.includes('test_'))
          .map(f => ({ name: f, time: fs.statSync(path.join(genDir, f)).mtimeMs }))
          .sort((a, b) => b.time - a.time);
        if (files.length > 0) {
          sourceImgPath = path.join(genDir, files[0].name);
        }
      }
    }

    // Se ainda não houver imagem base, sintetiza uma imagem via generate_image
    if (!sourceImgPath || !fs.existsSync(sourceImgPath)) {
      const imgRes = await tools.generate_image({ prompt, aspectRatio });
      const match = typeof imgRes === 'string' ? imgRes.match(/Arquivo salvo:\s*(.*)/) : null;
      if (match && fs.existsSync(match[1].trim())) {
        sourceImgPath = match[1].trim();
      }
    }

    if (!sourceImgPath || !fs.existsSync(sourceImgPath)) {
      throw new Error('generate_video: Nenhuma imagem base disponível para animar.');
    }

    const width = aspectRatio === '16:9' ? 1280 : (aspectRatio === '9:16' ? 720 : 1024);
    const height = aspectRatio === '16:9' ? 720 : (aspectRatio === '9:16' ? 1280 : 1024);
    const fps = 30;
    const totalFrames = duration * fps;

    // Filtros de movimento cinematográfico
    let filter = '';
    if (motion.includes('zoom') || motion.includes('b') || motion.includes('aproxima')) {
      // Zoom in dinâmico em direção ao centro e relevo
      filter = `scale=2048:2048,zoompan=z='min(zoom+0.0016,1.4)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${width}x${height}:fps=${fps}`;
    } else if (motion.includes('rotac') || motion.includes('gir') || motion.includes('orbit')) {
      // Rotação orbital majestosa
      filter = `scale=2048:2048,rotate=angle='0.025*t':ow=${width}:oh=${height}:c=black@0`;
    } else if (motion.includes('pan') || motion.includes('a')) {
      // Pan horizontal suave
      filter = `scale=2560:1440,zoompan=z='1.2':x='if(lte(on,1),(iw-iw/zoom)/2,x+1.5)':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${width}x${height}:fps=${fps}`;
    } else {
      // Cinematic: zoom lento + leve deriva senoidal
      filter = `scale=2048:2048,zoompan=z='min(zoom+0.0015,1.35)':x='iw/2-(iw/zoom/2)+sin(in/30)*15':y='ih/2-(ih/zoom/2)+cos(in/30)*15':d=${totalFrames}:s=${width}x${height}:fps=${fps}`;
    }

    // Áudio: tom ambiente sintético (senoides via lavfi), não é Flow Music
    const audioSynth = `aevalsrc=exprs='0.16*sin(2*PI*55*t)+0.08*sin(2*PI*110*t)+0.05*sin(2*PI*220*t+sin(2*PI*0.1*t))':s=44100,afade=t=in:ss=0:d=1,afade=t=out:st=${duration - 1}:d=1`;

    // Execução segura sem shell interpolation via execFileSync('ffmpeg', [...])
    const ffmpegArgs = [
      '-y', '-loop', '1', '-t', String(duration), '-i', sourceImgPath,
      '-f', 'lavfi', '-t', String(duration), '-i', audioSynth,
      '-filter_complex', `[0:v]${filter},format=yuv420p[v];[1:a]volume=1.0[a]`,
      '-map', '[v]', '-map', '[a]',
      '-c:v', 'libx264', '-preset', 'fast', '-crf', '20',
      '-c:a', 'aac', '-b:a', '192k', '-shortest', publicVideoPath
    ];

    try {
      execFileSync('ffmpeg', ffmpegArgs, { stdio: 'pipe', windowsHide: true });
    } catch {
      const fallbackArgs = [
        '-y', '-loop', '1', '-t', String(duration), '-i', sourceImgPath,
        '-vf', `${filter},format=yuv420p`,
        '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', publicVideoPath
      ];
      execFileSync('ffmpeg', fallbackArgs, { stdio: 'pipe', windowsHide: true });
    }

    try {
      const projDir = path.resolve(cwd, 'projetos', 'global', 'assets', 'videos');
      fs.mkdirSync(projDir, { recursive: true });
      fs.copyFileSync(publicVideoPath, path.join(projDir, videoFilename));
    } catch {}

    const webUrl = `/generated/${videoFilename}`;
    const cleanPrompt = prompt.replace(/[\[\]\r\n]/g, ' ').slice(0, 80);
    return `OK: Vídeo sintetizado com sucesso!\nURL: ${webUrl}\nArquivo salvo: ${publicVideoPath}\nModelo: FFmpeg local (animação de câmera sobre imagem estática + tom ambiente sintético — NÃO é Veo/Google Flow) (${width}x${height}, ${duration}s, 30fps)\nExibição:\n![${cleanPrompt}](${webUrl})`;
  },

  run_command: (args = {}) => {
    const command = args.command || args.cmd;
    if (!command) throw new Error('run_command: parâmetro command ausente.');
    const verdict = analyzeCommand(command, { selfPid: process.pid, parentPid: process.ppid });
    if (verdict.verdict === 'block' || DANGEROUS_CMD.test(command)) {
      throw new Error(`BLOQUEADO pelo Security Firewall [${verdict.ruleId || 'DANGEROUS_CMD'}]: ${verdict.reason || 'comando destrutivo/perigoso'}. Não tente contornar.`);
    }
    const root = getActiveProjectRoot(args.projectRoot);
    const cwd = args.cwd ? resolveV0idPath(args.cwd, root) : root;
    const isWindows = process.platform === 'win32';

    // Modo background: servidores de dev, watchers, builds longos. Retorna um id para command_status.
    if (args.background === true || args.background === 'true') {
      const id = `bg_${Date.now().toString(36)}`;
      const proc = isWindows
        ? spawn('powershell.exe', ['-NoProfile', '-Command', command], { cwd, windowsHide: true })
        : spawn('/bin/sh', ['-c', command], { cwd, detached: true });
      const entry = { id, command, cwd, pid: proc.pid, log: [], exitCode: null, startedAt: Date.now() };
      const push = (d) => {
        const clean = redactSecrets(String(d));
        entry.log.push(...clean.split(/\r?\n/).filter(l => l.trim()));
        if (entry.log.length > 400) entry.log.splice(0, entry.log.length - 400);
      };
      proc.stdout.on('data', push);
      proc.stderr.on('data', push);
      proc.on('exit', (code) => { entry.exitCode = code ?? -1; });
      proc.on('error', (e) => { push(`ERRO: ${e.message}`); entry.exitCode = -1; });
      bgProcs.set(id, entry);
      const waitMs = Math.min(Number(args.waitMs) || 4000, 30000);
      return new Promise(resolve => setTimeout(() => resolve(
        `Processo em background: id=${id} pid=${entry.pid} ${entry.exitCode === null ? 'RODANDO' : `ENCERRADO (código ${entry.exitCode})`}\nÚltimas linhas:\n${entry.log.slice(-30).join('\n') || '(sem saída ainda)'}\n\nUse command_status({id:"${id}"}) para ver mais saída, ou action:"kill" para encerrar.`
      ), waitMs));
    }

    try {
      const raw = execSync(command, {
        cwd,
        encoding: 'utf8',
        timeout: args.timeoutMs || 45000,
        shell: isWindows ? 'powershell.exe' : '/bin/sh'
      });
      const scrubbed = redactSecrets(raw);
      return args.rtkSlim === false ? scrubbed : compressOutput(scrubbed, 120);
    } catch (err) {
      const stdout = err.stdout ? (args.rtkSlim === false ? redactSecrets(String(err.stdout)) : compressOutput(redactSecrets(String(err.stdout)), 60)) : '';
      const stderr = err.stderr ? (args.rtkSlim === false ? redactSecrets(String(err.stderr)) : compressOutput(redactSecrets(String(err.stderr)), 60)) : '';
      throw new Error(`Command failed with code ${err.status}\nSTDOUT: ${stdout}\nSTDERR: ${stderr}\nError: ${redactSecrets(err.message)}`);
    }
  },

  graphify: (args = {}) => {
    const action = args.action || 'query';
    const query = args.query || '';
    const cwd = process.cwd().toLowerCase().endsWith('ui-launcher') ? path.resolve(process.cwd(), '..') : process.cwd();
    try {
      if (action === 'update') {
        const out = execFileSync('graphify', ['update', '.'], { cwd, encoding: 'utf8', timeout: 60000, windowsHide: true });
        return compressOutput(out, 30);
      }
      if (action === 'query') {
        const q = query || 'arquitetura geral';
        const out = execFileSync('graphify', ['query', q], { cwd, encoding: 'utf8', timeout: 30000, windowsHide: true });
        return compressOutput(out, 40);
      }
      if (action === 'stats') {
        const out = execFileSync('graphify', ['stats'], { cwd, encoding: 'utf8', timeout: 15000, windowsHide: true });
        return compressOutput(out, 30);
      }
      return `Ação do graphify desconhecida: ${action}. Use 'query', 'update' ou 'stats'.`;
    } catch (err) {
      return `Graphify note: ${err.message}`;
    }
  },

  web_search: async (args = {}) => {
    const query = args.query || args.q || args.search;
    if (!query) throw new Error('web_search: parâmetro query ausente.');
    const q = encodeURIComponent(query);
    const get = (url) => fetch(url, { headers: { 'User-Agent': 'V0idOS/1.0' }, signal: AbortSignal.timeout(8000) }).then(r => r.ok ? r.json() : {});
    const strip = (s = '') => s.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&');
    // APIs públicas sem chave: Stack Overflow (dúvidas técnicas), GitHub (libs/repos), Wikipedia (conceitos), DDG (respostas diretas)
    const [so, gh, wiki, ddg] = await Promise.allSettled([
      get(`https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&q=${q}&site=stackoverflow&pagesize=4`),
      get(`https://api.github.com/search/repositories?q=${q}&per_page=4`),
      get(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${q}&format=json&srlimit=3`),
      get(`https://api.duckduckgo.com/?q=${q}&format=json&no_html=1`)
    ]).then(rs => rs.map(r => r.status === 'fulfilled' ? r.value : {}));
    const parts = [];
    if (ddg.AbstractText) parts.push(`**Resposta direta:** ${ddg.AbstractText} (${ddg.AbstractURL})`);
    for (const i of so.items || []) parts.push(`• [StackOverflow${i.is_answered ? ' ✔' : ''}] ${strip(i.title)} — ${i.link}`);
    for (const r of gh.items || []) parts.push(`• [GitHub ★${r.stargazers_count}] ${r.full_name}: ${(r.description || '').slice(0, 140)} — ${r.html_url}`);
    for (const s of wiki.query?.search || []) parts.push(`• [Wikipedia] ${s.title}: ${strip(s.snippet).slice(0, 160)} — https://en.wikipedia.org/wiki/${encodeURIComponent(s.title.replace(/ /g, '_'))}`);
    if (parts.length === 0) return `Nenhum resultado para "${query}". Tente termos em inglês ou mais curtos.`;
    const rawSearch = `Resultados para "${query}" (use fetch_web na URL mais promissora para ler o conteúdo):\n\n${parts.join('\n')}`;
    return scanUntrustedContent(rawSearch, `web_search:${query}`).wrapped;
  },

  fetch_web: async (args = {}) => {
    const rawUrl = args.url || args.link;
    if (!rawUrl) throw new Error('fetch_web: parâmetro url ausente.');
    const ssrfCheck = await validateOutboundUrl(rawUrl, { allowLocalhost: false });
    if (!ssrfCheck.allowed) {
      throw new Error(`BLOQUEADO pelo SSRF Guard: ${ssrfCheck.reason}`);
    }
    try {
      const res = await fetch(rawUrl, {
        redirect: 'manual',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        },
        signal: AbortSignal.timeout(15000)
      });
      // Valida redirect contra SSRF (impede open-redirect -> 169.254.169.254 ou 127.0.0.1)
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        const nextUrl = new URL(res.headers.get('location'), rawUrl).href;
        const redirCheck = await validateOutboundUrl(nextUrl, { allowLocalhost: false });
        if (!redirCheck.allowed) {
          throw new Error(`BLOQUEADO pelo SSRF Guard (redirect): ${redirCheck.reason}`);
        }
        const res2 = await fetch(nextUrl, {
          redirect: 'error',
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
          signal: AbortSignal.timeout(15000)
        });
        const text2 = capChars(htmlToText(await res2.text()));
        return scanUntrustedContent(text2, nextUrl).wrapped;
      }
      const text = capChars(htmlToText(await res.text()));
      return scanUntrustedContent(text, rawUrl).wrapped;
    } catch (err) {
      return `Falha ao carregar [${rawUrl}]: ${err.message}`;
    }
  },

  command_status: (args = {}) => {
    const id = args.id || args.taskId;
    if (!id) {
      if (bgProcs.size === 0) return 'Nenhum processo em background.';
      return [...bgProcs.values()].map(e =>
        `${e.id} pid=${e.pid} ${e.exitCode === null ? 'RODANDO' : `ENCERRADO(${e.exitCode})`} ${Math.round((Date.now() - e.startedAt) / 1000)}s :: ${e.command}`
      ).join('\n');
    }
    const entry = bgProcs.get(id);
    if (!entry) throw new Error(`command_status: processo ${id} não encontrado (use sem id para listar).`);
    if (args.action === 'kill') {
      if (entry.exitCode === null) killTree(entry.pid);
      entry.exitCode = entry.exitCode ?? -1;
      return `OK: processo ${id} (pid ${entry.pid}) encerrado.`;
    }
    const n = Math.min(Number(args.lines) || 60, 400);
    return `${id} ${entry.exitCode === null ? 'RODANDO' : `ENCERRADO (código ${entry.exitCode})`} :: ${entry.command}\n--- últimas ${n} linhas ---\n${entry.log.slice(-n).join('\n') || '(sem saída)'}`;
  },

  browser: async (args = {}) => {
    const url = args.url;
    if (!url || !/^https?:\/\//i.test(url)) throw new Error('browser: parâmetro url ausente ou não começa com http(s)://');
    const urlCheck = await validateOutboundUrl(url, { allowLocalhost: true });
    if (!urlCheck.allowed) {
      throw new Error(`BLOQUEADO pelo Browser SSRF Guard: ${urlCheck.reason}`);
    }
    const exe = BROWSER_PATHS.find(p => fs.existsSync(p));
    if (!exe) throw new Error('browser: Edge/Chrome não encontrado no sistema.');
    const width = Number(args.width) || 1280;
    const height = Number(args.height) || 800;
    // Perfil isolado: não toca no navegador/perfil do usuário nem no perfil do Google Flow
    const base = ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars',
      `--user-data-dir=${path.join(os.tmpdir(), 'v0id_headless_profile')}`,
      `--window-size=${width},${height}`, '--virtual-time-budget=6000'];

    if (args.action === 'dom' || args.action === 'text') {
      const { stdout: html } = await execFileAsync(exe, [...base, '--dump-dom', url], { encoding: 'utf8', timeout: 40000, maxBuffer: 50 * 1024 * 1024 });
      const extracted = capChars(htmlToText(html)) || '(página renderizou sem texto)';
      return scanUntrustedContent(extracted, url).wrapped;
    }

    const dir = path.resolve(v0idRootDir(), 'ui-launcher', 'public', 'generated');
    fs.mkdirSync(dir, { recursive: true });
    const name = `shot_${Date.now()}.png`;
    const file = path.join(dir, name);
    await execFileAsync(exe, [...base, `--screenshot=${file}`, url], { timeout: 40000 });
    if (!fs.existsSync(file)) throw new Error(`browser: screenshot falhou para ${url}`);
    pruneOldScreenshots(dir, 20);
    return `OK: screenshot de ${url} (${width}x${height}) — a imagem foi anexada para você analisar visualmente.\n[IMAGE_PATH:${file}]\n![screenshot](/generated/${name})`;
  },

  view_image: (args = {}) => {
    const rawPath = args.filePath || args.path || args.file;
    if (!rawPath) throw new Error('view_image: parâmetro filePath ausente.');
    const fullPath = rawPath.startsWith('/generated/')
      ? path.resolve(v0idRootDir(), 'ui-launcher', 'public', rawPath.slice(1))
      : resolveV0idPath(rawPath, args.projectRoot);
    if (!fs.existsSync(fullPath)) throw new Error(`view_image: arquivo não encontrado: ${fullPath}`);
    if (!/\.(png|jpe?g|webp|gif)$/i.test(fullPath)) throw new Error('view_image: formato suportado: png, jpg, webp, gif.');
    return `OK: imagem ${path.basename(fullPath)} anexada para análise visual.\n[IMAGE_PATH:${fullPath}]`;
  }
};
