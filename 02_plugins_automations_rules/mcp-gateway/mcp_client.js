// =========================================================================
// V0id OS — Real MCP Gateway Runtime (JSON-RPC 2.0 over stdio & HTTP)
// Zero external dependencies. Supports:
// - Standard MCP stdio (NDJSON + Content-Length framing)
// - Streamable HTTP / JSON-RPC POST MCP servers (JSON + SSE responses)
// - Security Guard command validation + output secret redaction & injection scan
// - Dynamic injection of active MCP tools into V0id Chat/Agent runtime
// =========================================================================

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawn } from 'node:child_process';
import {
  analyzeCommand,
  redactSecrets,
  scanUntrustedContent,
  validateOutboundUrl
} from '../../01_core_security/security-guard/guard.js';
import {
  getUmodelStatus,
  inspectUnrealPaks,
  extractUnrealAssets,
  UNREAL_ASSET_TOOL_DEFINITION,
  handleUnrealAssetTool
} from './unreal_extractor.js';

export { getUmodelStatus, inspectUnrealPaks, extractUnrealAssets };

const __mcpDir = path.dirname(fileURLToPath(import.meta.url));
const V0ID_ROOT_DIR = path.resolve(__mcpDir, '..', '..');

function expandV0idVars(val) {
  if (typeof val !== 'string') return val;
  if (val.startsWith('${V0ID_ROOT}')) {
    return path.normalize(val.replace(/\$\{V0ID_ROOT\}/g, V0ID_ROOT_DIR));
  }
  return val.replace(/\$\{V0ID_ROOT\}/g, V0ID_ROOT_DIR);
}

const clients = (globalThis.__v0idMcpClients ??= new Map());

const FORBIDDEN_MCP_BINS = new Set([
  'cmd', 'cmd.exe', 'powershell', 'powershell.exe', 'pwsh', 'pwsh.exe',
  'bash', 'sh', 'zsh', 'wscript', 'cscript', 'mshta', 'rundll32', 'regsvr32'
]);

export const MCP_PRESETS = [
  {
    id: 'mcp-memory',
    name: 'Memory Knowledge Graph MCP',
    description: 'Servidor MCP oficial de memória persistente em grafo de entidades e relações.',
    category: 'mcp',
    source_url: 'https://github.com/modelcontextprotocol/servers',
    config: {
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-memory'],
      env: {}
    }
  },
  {
    id: 'mcp-sequential-thinking',
    name: 'Sequential Thinking MCP',
    description: 'Servidor MCP oficial para raciocínio passo a passo estruturado e revisão de hipóteses.',
    category: 'mcp',
    source_url: 'https://github.com/modelcontextprotocol/servers',
    config: {
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-sequential-thinking'],
      env: {}
    }
  },
  {
    id: 'mcp-filesystem',
    name: 'Filesystem Sandbox MCP',
    description: 'Servidor MCP oficial de acesso estruturado a arquivos dentro de uma pasta permitida.',
    category: 'mcp',
    source_url: 'https://github.com/modelcontextprotocol/servers',
    config: {
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-filesystem', 'projetos'],
      env: {}
    }
  },
  {
    id: 'mcp-context7',
    name: 'Context7 Live Docs MCP',
    description: 'Busca documentação atualizada de bibliotecas e frameworks direto no chat do V0id.',
    category: 'mcp',
    source_url: 'https://github.com/upstash/context7',
    config: {
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@upstash/context7-mcp@latest'],
      env: {}
    }
  },
  {
    id: 'mcp-fetch',
    name: 'Web Fetch MCP (Python uvx)',
    description: 'Busca páginas web em Markdown limpo via mcp-server-fetch (requer uvx).',
    category: 'mcp',
    source_url: 'https://github.com/modelcontextprotocol/servers',
    config: {
      transport: 'stdio',
      command: 'uvx',
      args: ['mcp-server-fetch'],
      env: {}
    }
  }
];

/** Node 22+ no Windows lança EINVAL ao spawnar .cmd sem shell; invocamos npx-cli.js via node.exe */
export function resolveSpawnCommand(command, args = []) {
  const cleanCmd = String(command || '').trim();
  const safeArgs = Array.isArray(args) ? args.map(a => String(a)) : [];
  if (process.platform === 'win32' && /^npx(?:\.cmd)?$/i.test(cleanCmd)) {
    const npxCliJs = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npx-cli.js');
    if (fs.existsSync(npxCliJs)) {
      return { bin: process.execPath, args: [npxCliJs, ...safeArgs] };
    }
  }
  if (process.platform === 'win32' && /^node(?:\.exe)?$/i.test(cleanCmd)) {
    return { bin: process.execPath, args: safeArgs };
  }
  return { bin: cleanCmd, args: safeArgs };
}

export async function validateMcpConfig(cfg) {
  if (!cfg || typeof cfg !== 'object') {
    return { ok: false, reason: 'Configuração MCP ausente.' };
  }

  const transport = String(cfg.transport || (cfg.url ? 'http' : cfg.command ? 'stdio' : '')).toLowerCase();

  if (transport === 'http' || transport === 'sse') {
    const rawUrl = String(cfg.url || '').trim();
    if (!rawUrl) return { ok: false, reason: 'URL do servidor MCP HTTP não informada.' };
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return { ok: false, reason: `URL MCP inválida: ${rawUrl}` };
    }
    const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    const rawHostMatch = rawUrl.match(/^https?:\/\/(?:[^@/?#]*@)?(\[[^\]]+\]|[^:/?#]+)/i);
    const rawHost = (rawHostMatch?.[1] || '').replace(/^\[|\]$/g, '').toLowerCase();
    const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1';
    const isLiteralLoopback = rawHost === 'localhost' || rawHost === '127.0.0.1' || rawHost === '::1';
    const v0idPort = String(process.env.PORT || '3000');
    const targetPort = parsed.port || (parsed.protocol === 'https:' ? '443' : '80');
    if (isLoopback && targetPort === v0idPort) {
      return { ok: false, reason: `Acesso SSRF à porta interna do V0id OS (${host}:${targetPort}) bloqueado.` };
    }
    const ssrf = await validateOutboundUrl(parsed.toString(), { allowLocalhost: isLiteralLoopback });
    if (!ssrf.allowed) {
      return { ok: false, reason: `URL MCP bloqueada pelo SSRF Guard: ${ssrf.reason}` };
    }
    return { ok: true, transport: 'http', url: parsed.toString(), headers: cfg.headers || {} };
  }

  if (transport === 'stdio') {
    const command = String(cfg.command || '').trim();
    if (!command) return { ok: false, reason: 'Campo "command" obrigatório para servidor MCP stdio.' };
    const baseBin = path.basename(command).toLowerCase();
    if (FORBIDDEN_MCP_BINS.has(baseBin)) {
      return { ok: false, reason: `Interpretador de shell bloqueado pelo Security Guard: ${baseBin}` };
    }
    const args = Array.isArray(cfg.args) ? cfg.args.map(a => expandV0idVars(String(a))) : [];
    const joined = [command, ...args].join(' ');
    const verdict = analyzeCommand(joined);
    if (verdict.verdict === 'block') {
      return { ok: false, reason: `Comando MCP bloqueado pelo Firewall [${verdict.ruleId}]: ${verdict.reason}` };
    }
    const rawEnv = cfg.env && typeof cfg.env === 'object' ? cfg.env : {};
    const env = {};
    for (const [k, v] of Object.entries(rawEnv)) {
      if (v !== undefined && v !== null) env[k] = expandV0idVars(String(v));
    }
    const callTimeoutMs = Number.isFinite(Number(cfg.callTimeoutMs))
      ? Math.max(5000, Math.min(330000, Number(cfg.callTimeoutMs)))
      : 45000;
    return {
      ok: true,
      transport: 'stdio',
      command: expandV0idVars(command),
      args,
      env,
      cwd: cfg.cwd ? expandV0idVars(cfg.cwd) : undefined,
      callTimeoutMs
    };
  }

  return { ok: false, reason: 'Este plugin não define um servidor MCP executável (informe command+args ou url).' };
}

export function parsePluginMcpConfig(plugin) {
  if (!plugin) return null;
  let parsed = {};
  try {
    parsed = typeof plugin.config_json === 'string'
      ? JSON.parse(plugin.config_json || '{}')
      : (plugin.config_json || {});
  } catch {
    parsed = {};
  }

  // Suporta formato padrão { mcpServers: { name: { command, args, env } } }
  if (parsed.mcpServers && typeof parsed.mcpServers === 'object') {
    const firstKey = Object.keys(parsed.mcpServers)[0];
    if (firstKey && typeof parsed.mcpServers[firstKey] === 'object') {
      parsed = { ...parsed, ...parsed.mcpServers[firstKey] };
    }
  }

  if (parsed.command || parsed.url || parsed.transport === 'stdio' || parsed.transport === 'http') {
    return {
      transport: parsed.transport || (parsed.url ? 'http' : 'stdio'),
      command: parsed.command || '',
      args: Array.isArray(parsed.args) ? parsed.args : [],
      env: parsed.env && typeof parsed.env === 'object' ? parsed.env : {},
      url: parsed.url || '',
      headers: parsed.headers && typeof parsed.headers === 'object' ? parsed.headers : {},
      cwd: parsed.cwd || undefined,
      callTimeoutMs: parsed.callTimeoutMs ? Number(parsed.callTimeoutMs) : undefined
    };
  }
  return null;
}

function sanitizeToolIdPart(raw) {
  return String(raw || 'mcp')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28) || 'mcp';
}

// Campos de metadados internos repetitivos (preserva rva, va, offset, file_offset, bytes, locations, limitations e evidence_links exigidos pelo REA)
const MCP_NOISE_KEYS = /^(\w+_rva|thunk_hex|hint|structure_location|time_date_stamp|forwarder_chain|raw_result|identity|namespace_id|view_digest|parent_digest|callback_array_locations)$/;

export function compactMcpJson(value) {
  if (Array.isArray(value)) return value.map(compactMcpJson);
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (v === null || MCP_NOISE_KEYS.test(k)) continue;
    out[k] = compactMcpJson(v);
  }
  const keys = Object.keys(out);
  return keys.length === 1 && keys[0] === 'name' ? out.name : out;
}

function formatMcpToolOutput(result, serverName, toolName) {
  let rawText = '';
  if (result && Array.isArray(result.content)) {
    rawText = result.content.map(block => {
      if (typeof block === 'string') return block;
      if (block?.type === 'text') return String(block.text || '');
      if (block?.type === 'resource') return `[Resource ${block.resource?.uri || ''}]: ${block.resource?.text || ''}`;
      return JSON.stringify(block);
    }).join('\n');
  } else if (typeof result === 'string') {
    rawText = result;
  } else {
    rawText = JSON.stringify(result ?? {}, null, 2);
  }

  try {
    const trimmed = rawText.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      rawText = JSON.stringify(compactMcpJson(JSON.parse(trimmed)));
    }
  } catch {}

  const redacted = redactSecrets(rawText);
  const inj = scanUntrustedContent(redacted, `mcp:${serverName}/${toolName}`);
  const finalText = inj.suspicious ? inj.wrapped : redacted;
  return {
    text: finalText.slice(0, 24000),
    isError: Boolean(result?.isError),
    suspicious: Boolean(inj.suspicious)
  };
}

// =========================================================================
// STDIO MCP CONNECTION (NDJSON + Content-Length JSON-RPC 2.0)
// =========================================================================

class StdioMcpConnection {
  constructor(pluginId, name, config, cwdFallback) {
    this.pluginId = pluginId;
    this.name = name;
    this.config = config;
    this.cwdFallback = cwdFallback;
    this.proc = null;
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = Buffer.alloc(0);
    this.stderrLines = [];
    this.tools = [];
    this.serverInfo = null;
    this.status = 'disconnected';
    this.lastError = null;
    this.connectedAt = null;
  }

  _pushStderr(chunk) {
    const lines = String(chunk || '').split(/\r?\n/).filter(l => l.trim());
    for (const l of lines) {
      this.stderrLines.push(redactSecrets(l));
      if (this.stderrLines.length > 60) this.stderrLines.shift();
    }
  }

  _handleMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.id !== undefined && this.pending.has(msg.id)) {
      const p = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) {
        p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      } else {
        p.resolve(msg.result);
      }
    }
  }

  _consumeBuffer() {
    while (this.buffer.length > 0) {
      // 1. Suporta framing Content-Length (LSP/MCP legado)
      const headStr = this.buffer.subarray(0, Math.min(64, this.buffer.length)).toString('utf8');
      if (/^Content-Length:\s*\d+/i.test(headStr)) {
        const sepIdx = this.buffer.indexOf('\r\n\r\n');
        if (sepIdx === -1) return;
        const headerText = this.buffer.subarray(0, sepIdx).toString('utf8');
        const m = headerText.match(/Content-Length:\s*(\d+)/i);
        const len = m ? Number(m[1]) : 0;
        const total = sepIdx + 4 + len;
        if (this.buffer.length < total) return;
        const body = this.buffer.subarray(sepIdx + 4, total).toString('utf8');
        this.buffer = this.buffer.subarray(total);
        try { this._handleMessage(JSON.parse(body)); } catch {}
        continue;
      }

      // 2. Framing padrão MCP stdio: JSON delimitado por linha (\n)
      const nlIdx = this.buffer.indexOf(0x0a);
      if (nlIdx === -1) return;
      const line = this.buffer.subarray(0, nlIdx).toString('utf8').trim();
      this.buffer = this.buffer.subarray(nlIdx + 1);
      if (!line) continue;
      try {
        this._handleMessage(JSON.parse(line));
      } catch {
        // Ignora logs soltos no stdout que não sejam JSON-RPC
        this._pushStderr(`[stdout] ${line}`);
      }
    }
  }

  request(method, params = {}, timeoutMs = 25000) {
    if (!this.proc || this.proc.killed || !this.proc.stdin?.writable) {
      return Promise.reject(new Error('Servidor MCP stdio não está conectado.'));
    }
    const id = this.nextId++;
    const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timeout (${Math.round(timeoutMs / 1000)}s) aguardando "${method}" do MCP "${this.name}".`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.proc.stdin.write(payload, 'utf8');
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  notify(method, params = {}) {
    if (!this.proc || !this.proc.stdin?.writable) return;
    try {
      this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n', 'utf8');
    } catch {}
  }

  async connect() {
    this.disconnect();
    this.status = 'connecting';
    this.lastError = null;
    this.stderrLines = [];

    const { bin, args } = resolveSpawnCommand(this.config.command, this.config.args);
    const mergedEnv = { ...process.env, ...(this.config.env || {}) };
    const cwd = this.config.cwd && fs.existsSync(this.config.cwd) ? this.config.cwd : this.cwdFallback;

    const proc = spawn(bin, args, {
      cwd,
      env: mergedEnv,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
    });
    this.proc = proc;

    proc.stdout.on('data', (chunk) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this._consumeBuffer();
    });
    proc.stderr.on('data', (chunk) => this._pushStderr(chunk));

    const earlyExit = new Promise((_, reject) => {
      proc.once('error', (err) => {
        this.status = 'error';
        this.lastError = `Falha ao iniciar processo MCP (${bin}): ${err.message}`;
        reject(new Error(this.lastError));
      });
      proc.once('exit', (code) => {
        const tail = this.stderrLines.slice(-4).join(' | ');
        const msg = `Servidor MCP encerrou inesperadamente (exit ${code ?? '?'}).${tail ? ` Detalhes: ${tail}` : ''}`;
        if (this.status === 'connecting') {
          this.status = 'error';
          this.lastError = msg;
          reject(new Error(msg));
        } else {
          this.status = 'disconnected';
        }
        for (const [, p] of this.pending) {
          clearTimeout(p.timer);
          p.reject(new Error(msg));
        }
        this.pending.clear();
      });
    });

    try {
      const initResult = await Promise.race([
        this.request('initialize', {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          clientInfo: { name: 'V0id-OS', version: '1.0.0' }
        }, 30000),
        earlyExit
      ]);
      this.serverInfo = initResult?.serverInfo || null;
      this.notify('notifications/initialized', {});

      const listed = await Promise.race([
        this.request('tools/list', {}, 15000),
        earlyExit
      ]);
      this.tools = Array.isArray(listed?.tools) ? listed.tools : [];
      this.status = 'connected';
      this.connectedAt = new Date().toISOString();
      return this.getSummary();
    } catch (err) {
      this.status = 'error';
      this.lastError = err.message;
      this.disconnect(false);
      throw err;
    }
  }

  async callTool(toolName, args = {}) {
    if (this.status !== 'connected') {
      await this.connect();
    }
    const started = Date.now();
    const callTimeout = Number(this.config.callTimeoutMs) || 45000;
    const result = await this.request('tools/call', { name: toolName, arguments: args || {} }, callTimeout);
    const formatted = formatMcpToolOutput(result, this.name, toolName);
    return { ...formatted, raw: result, durationMs: Date.now() - started };
  }

  disconnect(resetStatus = true, killTree = false) {
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error('Servidor MCP desconectado.'));
    }
    this.pending.clear();
    if (this.proc) {
      const pid = this.proc.pid;
      if (killTree && process.platform === 'win32' && pid) {
        try {
          execFileSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
        } catch {
          try { this.proc.kill(); } catch {}
        }
      } else {
        try { this.proc.kill(); } catch {}
      }
      this.proc = null;
    }
    this.buffer = Buffer.alloc(0);
    if (resetStatus) {
      this.status = 'disconnected';
    }
  }

  getSummary() {
    return {
      pluginId: this.pluginId,
      name: this.name,
      transport: 'stdio',
      status: this.status,
      serverInfo: this.serverInfo,
      tools: this.tools,
      toolCount: this.tools.length,
      lastError: this.lastError,
      stderr: this.stderrLines.slice(-20),
      connectedAt: this.connectedAt
    };
  }
}

// =========================================================================
// HTTP / STREAMABLE HTTP MCP CONNECTION (JSON-RPC 2.0 POST)
// =========================================================================

class HttpMcpConnection {
  constructor(pluginId, name, config) {
    this.pluginId = pluginId;
    this.name = name;
    this.config = config;
    this.nextId = 1;
    this.sessionId = null;
    this.tools = [];
    this.serverInfo = null;
    this.status = 'disconnected';
    this.lastError = null;
    this.connectedAt = null;
  }

  async _rpc(method, params = {}, timeoutMs = 25000, isNotification = false) {
    const body = isNotification
      ? { jsonrpc: '2.0', method, params }
      : { jsonrpc: '2.0', id: this.nextId++, method, params };

    const headers = {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/event-stream',
      ...(this.config.headers || {})
    };
    if (this.sessionId) headers['Mcp-Session-Id'] = this.sessionId;

    const resp = await fetch(this.config.url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs)
    });

    const sid = resp.headers.get('mcp-session-id');
    if (sid) this.sessionId = sid;

    if (isNotification) return null;
    if (!resp.ok) {
      const errTxt = (await resp.text().catch(() => '')).slice(0, 300);
      throw new Error(`HTTP ${resp.status} do servidor MCP ${this.config.url}: ${errTxt}`);
    }

    const ctype = (resp.headers.get('content-type') || '').toLowerCase();
    let parsed = null;
    if (ctype.includes('text/event-stream')) {
      const sseText = await resp.text();
      const dataLines = sseText.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).trim());
      for (let i = dataLines.length - 1; i >= 0; i--) {
        try {
          const obj = JSON.parse(dataLines[i]);
          if (obj && (obj.result !== undefined || obj.error !== undefined)) {
            parsed = obj;
            break;
          }
        } catch {}
      }
    } else {
      parsed = await resp.json();
    }

    if (!parsed) throw new Error('Resposta JSON-RPC vazia do servidor MCP HTTP.');
    if (parsed.error) throw new Error(parsed.error.message || JSON.stringify(parsed.error));
    return parsed.result;
  }

  async connect() {
    this.status = 'connecting';
    this.lastError = null;
    try {
      const initResult = await this._rpc('initialize', {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        clientInfo: { name: 'V0id-OS', version: '1.0.0' }
      });
      this.serverInfo = initResult?.serverInfo || null;
      await this._rpc('notifications/initialized', {}, 5000, true).catch(() => {});
      const listed = await this._rpc('tools/list', {}, 15000);
      this.tools = Array.isArray(listed?.tools) ? listed.tools : [];
      this.status = 'connected';
      this.connectedAt = new Date().toISOString();
      return this.getSummary();
    } catch (err) {
      this.status = 'error';
      this.lastError = err.message;
      throw err;
    }
  }

  async callTool(toolName, args = {}) {
    if (this.status !== 'connected') {
      await this.connect();
    }
    const started = Date.now();
    const result = await this._rpc('tools/call', { name: toolName, arguments: args || {} }, 45000);
    const formatted = formatMcpToolOutput(result, this.name, toolName);
    return { ...formatted, raw: result, durationMs: Date.now() - started };
  }

  disconnect() {
    this.sessionId = null;
    this.status = 'disconnected';
  }

  getSummary() {
    return {
      pluginId: this.pluginId,
      name: this.name,
      transport: 'http',
      status: this.status,
      serverInfo: this.serverInfo,
      tools: this.tools,
      toolCount: this.tools.length,
      lastError: this.lastError,
      stderr: [],
      connectedAt: this.connectedAt
    };
  }
}

// =========================================================================
// PUBLIC GATEWAY API
// =========================================================================

export async function connectMcpServer(plugin, cwdFallback = process.cwd()) {
  const cfg = parsePluginMcpConfig(plugin);
  const valid = await validateMcpConfig(cfg);
  if (!valid.ok) {
    throw new Error(valid.reason);
  }

  const existing = clients.get(plugin.id);
  if (existing) existing.disconnect();

  const conn = valid.transport === 'http'
    ? new HttpMcpConnection(plugin.id, plugin.name || plugin.id, valid)
    : new StdioMcpConnection(plugin.id, plugin.name || plugin.id, valid, cwdFallback);

  clients.set(plugin.id, conn);
  return await conn.connect();
}

export function disconnectMcpServer(pluginId) {
  const existing = clients.get(pluginId);
  if (!existing) return { disconnected: false };
  existing.disconnect();
  clients.delete(pluginId);
  return { disconnected: true, pluginId };
}

export function disconnectAllMcpServers({ killTree = false } = {}) {
  let count = 0;
  for (const [, conn] of clients.entries()) {
    try { conn.disconnect(true, killTree); } catch {}
    count++;
  }
  clients.clear();
  return { disconnectedCount: count };
}

function registerMcpLifecycleHooks() {
  if (globalThis.__v0idMcpLifecycleRegistered) return;
  globalThis.__v0idMcpLifecycleRegistered = true;

  const onSignal = (sig) => {
    try { disconnectAllMcpServers({ killTree: true }); } catch {}
    setImmediate(() => {
      if (process.listeners(sig).every(fn => fn.__v0idShutdown)) {
        process.exit(sig === 'SIGINT' ? 130 : 143);
      }
    });
  };
  const onBeforeExit = () => {
    try { disconnectAllMcpServers({ killTree: true }); } catch {}
  };

  const sigintHandler = () => onSignal('SIGINT');
  const sigtermHandler = () => onSignal('SIGTERM');
  sigintHandler.__v0idShutdown = true;
  sigtermHandler.__v0idShutdown = true;

  process.once('SIGINT', sigintHandler);
  process.once('SIGTERM', sigtermHandler);
  process.once('beforeExit', onBeforeExit);
}

registerMcpLifecycleHooks();

export function getMcpStatuses() {
  const out = {};
  for (const [id, conn] of clients.entries()) {
    out[id] = conn.getSummary();
  }
  return out;
}

export async function callMcpTool(plugin, toolName, args = {}, cwdFallback = process.cwd()) {
  let conn = clients.get(plugin.id);
  if (!conn || conn.status !== 'connected') {
    await connectMcpServer(plugin, cwdFallback);
    conn = clients.get(plugin.id);
  }
  if (!conn) throw new Error(`Servidor MCP "${plugin.id}" não disponível.`);
  return await conn.callTool(toolName, args);
}

export function isBuiltinPluginEnabled(nexus, pluginId) {
  try {
    const plugins = nexus.getPlugins();
    const hit = plugins.find(p => p.id === pluginId);
    return hit ? Boolean(hit.enabled) : true;
  } catch {
    return true;
  }
}

/**
 * Monta definições e handlers dinâmicos de todas as tools dos servidores MCP
 * conectados e ativos no Nexus DB para injeção direta no Chat/Agent ReAct.
 */
export function getActiveMcpToolRuntime(nexus) {
  const toolDefinitions = [];
  const toolHandlers = {};
  const activeServers = [];

  let enabledIds = new Set();
  try {
    enabledIds = new Set(
      nexus.getPlugins().filter(p => p.enabled).map(p => p.id)
    );
  } catch {}

  for (const [pluginId, conn] of clients.entries()) {
    if (conn.status !== 'connected') continue;
    if (enabledIds.size > 0 && !enabledIds.has(pluginId)) continue;
    if (!Array.isArray(conn.tools) || conn.tools.length === 0) continue;

    const srvSlug = sanitizeToolIdPart(pluginId);
    activeServers.push({ id: pluginId, name: conn.name, toolCount: conn.tools.length });

    // Servidores gigantes (ex: REA com 230 tools) usam 2 meta-tools (list + call) para não estourar limite de tools/tokens do LLM
    if (conn.tools.length > 25) {
      const listName = `mcp__${srvSlug}__list_tools`;
      const callName = `mcp__${srvSlug}__call_tool`;

      toolDefinitions.push({
        type: 'function',
        function: {
          name: listName,
          description: `[MCP ${conn.name} — ${conn.tools.length} tools] Lista ou filtra por palavra-chave as ferramentas disponíveis neste servidor MCP e seus parâmetros.`,
          parameters: {
            type: 'object',
            properties: {
              query: { type: 'string', description: 'Filtro opcional (ex: binary, wasm, javascript, decompile, adb, web)' }
            },
            required: []
          }
        }
      });

      toolDefinitions.push({
        type: 'function',
        function: {
          name: callName,
          description: `[MCP ${conn.name}] Executa qualquer uma das ${conn.tools.length} ferramentas deste servidor MCP pelo nome exato retornado por ${listName}.`,
          parameters: {
            type: 'object',
            properties: {
              toolName: { type: 'string', description: 'Nome exato da tool MCP' },
              arguments: { type: 'object', description: 'Objeto JSON de argumentos da tool' }
            },
            required: ['toolName']
          }
        }
      });

      toolHandlers[listName] = async (callArgs = {}) => {
        const q = String(callArgs.query || '').toLowerCase().trim();
        const matches = q
          ? conn.tools
            .filter(t => `${t.name} ${t.description || ''}`.toLowerCase().includes(q))
            .sort((a, b) => {
              const aExact = a.name.toLowerCase() === q ? 0 : a.name.toLowerCase().includes(q) ? 1 : 2;
              const bExact = b.name.toLowerCase() === q ? 0 : b.name.toLowerCase().includes(q) ? 1 : 2;
              return aExact - bExact;
            })
          : conn.tools;
        const slice = matches.slice(0, 30);
        const includeAllSchemas = matches.length > 0 && matches.length <= 5;
        return JSON.stringify({
          server: conn.name,
          totalTools: conn.tools.length,
          matched: matches.length,
          showing: slice.length,
          tools: slice.map(t => {
            const props = t.inputSchema?.properties || {};
            const isExact = q && t.name.toLowerCase() === q;
            const showSchema = includeAllSchemas || isExact;
            const base = {
              name: t.name,
              description: String(t.description || '').slice(0, showSchema ? 280 : 160),
              required: t.inputSchema?.required || []
            };
            if (showSchema) {
              const schemaSummary = {};
              for (const [k, v] of Object.entries(props)) {
                schemaSummary[k] = `${v?.type || 'any'}${v?.description ? ` — ${String(v.description).slice(0, 100)}` : ''}`;
              }
              return { ...base, parameters: schemaSummary };
            }
            return { ...base, properties: Object.keys(props) };
          })
        }, null, 2);
      };

      toolHandlers[callName] = async (callArgs = {}) => {
        const target = String(callArgs.toolName || '').trim();
        if (!target) return '[MCP ERRO] Informe toolName.';
        const argsObj = callArgs.arguments && typeof callArgs.arguments === 'object' ? callArgs.arguments : {};
        const res = await conn.callTool(target, argsObj);
        return res.isError ? `[MCP ERRO] ${res.text}` : res.text;
      };
      if (pluginId === 'rea-reverse-mcp' && getUmodelStatus().available) {
        toolDefinitions.push(UNREAL_ASSET_TOOL_DEFINITION);
        toolHandlers.unreal_asset_extractor = handleUnrealAssetTool;
      }
      continue;
    }

    for (const tool of conn.tools) {
      if (!tool?.name) continue;
      const toolSlug = sanitizeToolIdPart(tool.name);
      const fullName = `mcp__${srvSlug}__${toolSlug}`;
      const schema = tool.inputSchema && typeof tool.inputSchema === 'object'
        ? tool.inputSchema
        : { type: 'object', properties: {} };

      toolDefinitions.push({
        type: 'function',
        function: {
          name: fullName,
          description: `[MCP ${conn.name}] ${tool.description || tool.name}`,
          parameters: {
            type: 'object',
            properties: schema.properties || {},
            required: Array.isArray(schema.required) ? schema.required : []
          }
        }
      });

      const originalToolName = tool.name;
      toolHandlers[fullName] = async (callArgs = {}) => {
        // Remove metadados internos injetados pelo chat.ts antes de enviar ao MCP externo
        const cleanArgs = { ...callArgs };
        delete cleanArgs.projectRoot;
        delete cleanArgs.rtkSlim;
        const res = await conn.callTool(originalToolName, cleanArgs);
        return res.isError ? `[MCP ERRO] ${res.text}` : res.text;
      };
    }
  }

  return { toolDefinitions, toolHandlers, activeServers };
}

// =========================================================================
// REA INTRINSIC SPECIALIST RUNTIME (Intent + Auto-Connect + Official Playbook)
// =========================================================================

const REA_INTENT_RE = /(?:^\/rea\b|\b(?:rea|ghidra|jadx|umodel|ue\s*viewer|il2cpp|decompil\w*|descompil\w*|disassembl\w*|engenharia\s+reversa|reverse\s+engineer\w*|xrefs?|pe\s+imports?|global-metadata\.dat|bytecode|opcode|pseudoc[oó]digo|asar|nativeaot|mach-o|elf\s+notes|extrair\s+(?:os\s+)?(?:assets?|modelos?\s*3d|personagens?|estruturas?|texturas?))\b|\.(?:exe|dll|apk|aab|asar|wasm|pck|pak|uasset|utoc|ucas|pyc|beam|elf|so|dylib|ipa|msix|appx|saz|har|pcap|gguf|safetensors|ips|ko)\b)/i;

export function hasReaIntent(text = '') {
  return REA_INTENT_RE.test(String(text || ''));
}

export async function ensureReaConnected(nexus, cwdFallback = V0ID_ROOT_DIR) {
  const pluginId = 'rea-reverse-mcp';
  const existing = clients.get(pluginId);
  if (existing && existing.status === 'connected') {
    return { connected: true, alreadyConnected: true, toolCount: existing.tools.length };
  }

  let plugin = null;
  try {
    const plugins = nexus?.getPlugins ? nexus.getPlugins() : [];
    plugin = plugins.find(p => p.id === pluginId) || null;
  } catch {}

  if (plugin && !plugin.enabled) {
    return { connected: false, disabled: true, reason: 'Plugin rea-reverse-mcp desativado no Nexus DB.' };
  }

  if (!plugin) {
    const reaJsonPath = path.join(__mcpDir, 'rea-mcp.json');
    if (!fs.existsSync(reaJsonPath)) {
      return { connected: false, reason: 'rea-mcp.json não encontrado.' };
    }
    plugin = {
      id: pluginId,
      name: 'REA (gmichelucci/rea)',
      enabled: 1,
      config_json: fs.readFileSync(reaJsonPath, 'utf8')
    };
  }

  try {
    const summary = await connectMcpServer(plugin, cwdFallback || V0ID_ROOT_DIR);
    return { connected: summary.status === 'connected', toolCount: summary.toolCount, serverInfo: summary.serverInfo };
  } catch (err) {
    return { connected: false, error: err.message };
  }
}

export function getReaSpecialistPlaybook() {
  const refsDir = path.join(__mcpDir, 'rea', '.agents', 'skills', 'reverse-engineer-anything', 'references');
  return `[ESPECIALISTA INTRÍNSECO REA 6.8.0 — PROTOCOLO OFICIAL DE ENGENHARIA REVERSA]
Você domina nativamente o REA (230 tools MCP via \`mcp__rea_reverse_mcp__list_tools\` e \`mcp__rea_reverse_mcp__call_tool\`) com Ghidra 12.1.4, JDK 21, JADX 0.7.1 e controles nativos Windows já operacionais.
NÃO rode \`rea doctor\` nem diagnóstico genérico antes de investigar — vá direto ao alvo. Só pule o REA quando a tarefa for leitura comum de código-fonte já disponível no repositório.

1. ROTEAMENTO DIRETO POR TIPO DE ALVO (sempre consulte o schema exato com \`mcp__rea_reverse_mcp__list_tools(query: "<nome>")\` antes da 1ª chamada se tiver dúvida nos campos):
- Executável/DLL nativo (PE x86/x64/ARM/ARM64, NativeAOT): \`open_binary\` (com \`provider_id: "ghidra"\` se precisar forçar) → \`binary_overview\`, \`list_procedures\`, \`search_procedures\`, \`search_strings\`, \`analyze_function\`, \`procedure_pseudo_code\`, \`xrefs\`. Para tabelas PE sem abrir Ghidra: \`inspect_pe_imports\`, \`inspect_pe_certificates\`, \`inspect_pe_load_config\`, \`inspect_pe_resources\`, \`inspect_native_exports\`.
- App JS / Electron / \`.asar\`: \`analyze_javascript_application\` (com \`detail: "summary"\` em apps grandes) e \`recover_javascript_sources\`.
- Android APK / AAB: \`inspect_android_package\` (usa JADX 0.7.1) → \`search_android_classes\`, \`inspect_android_class\`, \`inspect_android_method\`, \`trace_android_references\`.
- .NET / C# managed (Unity Mono / Godot C#): \`inspect_managed_artifact\` e \`inspect_managed_members\`.
- Unity IL2CPP (\`global-metadata.dat\`): \`inspect_il2cpp_metadata\` (aceita \`binary_path\` opcional).
- Godot \`.pck\` / ZIP / arquivos empacotados: \`inspect_artifact\` (e \`extract_artifact\` se pedido).
- Unreal Engine \`.pak\` / \`.uasset\` (modelos 3D, personagens, estruturas, armas e texturas): use \`unreal_asset_extractor\` (UModel 64-bit portátil já integrado): primeiro \`action: "list"\` com \`targetPath\` (aceita pasta do jogo, pasta Paks, \`.pak\` ou atalho Steam \`.url\`), \`category\` (\`characters\`/\`structures\`/\`weapons\`/\`textures\`) e \`query\`; depois \`action: "extract"\` com \`assetPaths\` (até 25 por lote) para exportar \`.gltf\` + \`.png\` direto na pasta \`assets/extracted/\` do workspace (pronto para abrir no Blender/Godot).
- Go / Rust / Python \`.pyc\` / WASM / GGUF / HAR-SAZ: \`inspect_go_binary\`, \`inspect_rust_binary\`, \`inspect_python_pyc\`, \`inspect_wasm_artifact\`, \`inspect_model_artifact\`, \`inspect_web_network_capture\`.

2. DISCIPLINA DE EVIDÊNCIA & ECONOMIA DE CONTEXTO:
- Comece sempre summary-first (\`detail: "summary"\` quando suportado; \`analyze_function\` no MCP já é summary-first) e pagine detalhes com \`inspect_analysis_view\` usando o \`parent_evidence_id\` retornado (ou \`get_evidence_bundle\` / \`export_evidence_bundle\`).
- Separe rigorosamente **observações diretas** (com Evidence ID / endereço / offset), **inferências** e **incógnitas**. Nunca afirme comportamento de runtime a partir de análise apenas estática, nem invente alvos se o usuário não indicou qual arquivo analisar.
- Não repita chamadas idênticas que deram timeout/erro sem alterar parâmetros ou checar \`binary_session\`.
- Ao encerrar uma investigação com \`open_binary\`, feche a sessão chamando \`close_binary\`.
- Guias aprofundados locais disponíveis via \`read_file\` em \`${refsDir}\` (native-and-artifacts.md, javascript-applications.md, android-applications.md, runtime-observation.md, evidence-workflows.md).`;
}
