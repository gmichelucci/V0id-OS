// Minimal .env loader without external dependencies
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const CANONICAL_ENV_PATH = path.resolve(__dirname, '..', '..', '.env');

export function parseEnvContent(content) {
  const map = {};
  for (const line of String(content || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key) map[key] = val;
  }
  return map;
}

/**
 * Mescla chaves atualizadas em um .env existente sem apagar nenhuma chave ou comentário pré-existente.
 */
export function mergeEnvContent(existingContent, updates = {}) {
  const cleanUpdates = {};
  for (const [k, v] of Object.entries(updates || {})) {
    const key = String(k || '').trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    cleanUpdates[key] = String(v ?? '').replace(/[\r\n]/g, ' ');
  }
  const seen = new Set();
  const lines = String(existingContent || '').split(/\r?\n/);
  const out = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return line;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) return line;
    const key = trimmed.slice(0, eqIdx).trim();
    if (Object.prototype.hasOwnProperty.call(cleanUpdates, key)) {
      seen.add(key);
      return `${key}=${cleanUpdates[key]}`;
    }
    return line;
  });

  const missing = Object.keys(cleanUpdates).filter(k => !seen.has(k));
  if (missing.length > 0) {
    if (out.length > 0 && out[out.length - 1].trim() !== '') out.push('');
    for (const key of missing) {
      out.push(`${key}=${cleanUpdates[key]}`);
    }
  }
  return out.join('\n');
}

export function loadEnv(envPath, options = {}) {
  const force = options === true || options?.force === true;
  const env = {};
  // Ordem de prioridade: envPath explícito > raiz canônica C:\V0id\.env > fallbacks
  const candidates = [
    envPath,
    CANONICAL_ENV_PATH,
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '..', '.env')
  ].filter(Boolean);

  const visited = new Set();
  for (const p of candidates) {
    const resolved = path.resolve(p);
    if (visited.has(resolved) || !fs.existsSync(resolved)) continue;
    visited.add(resolved);
    try {
      const parsed = parseEnvContent(fs.readFileSync(resolved, 'utf8'));
      for (const [key, val] of Object.entries(parsed)) {
        if (env[key] === undefined) {
          env[key] = val;
        }
        if (force || process.env[key] === undefined) {
          process.env[key] = val;
        }
      }
    } catch {}
  }

  return env;
}

export function reloadEnv(envPath = CANONICAL_ENV_PATH) {
  return loadEnv(envPath, { force: true });
}
