// =========================================================================
// V0id OS — Google Jules Official REST API Client (v1alpha)
// Endpoint: https://jules.googleapis.com/v1alpha
// Auth: X-Goog-Api-Key (JULES_API_KEY em C:\V0id\.env, gerada em jules.google.com/settings)
// =========================================================================

import { redactSecrets, scanUntrustedContent } from '../security-guard/guard.js';

export const JULES_API_BASE = 'https://jules.googleapis.com/v1alpha';

export function isJulesConfigured() {
  return Boolean(String(process.env.JULES_API_KEY || '').trim());
}

export function normalizeSessionId(idOrName) {
  const s = String(idOrName || '').trim().replace(/^sessions\//i, '');
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(s)) {
    throw new Error('ID de sessão Jules inválido.');
  }
  return s;
}

async function julesFetch(relPath, { method = 'GET', body, timeoutMs = 20000 } = {}) {
  const apiKey = String(process.env.JULES_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('JULES_API_KEY não configurada. Gere sua chave em https://jules.google.com/settings e salve no V0id.');
  }

  const url = `${JULES_API_BASE}${relPath.startsWith('/') ? relPath : '/' + relPath}`;
  const headers = {
    'X-Goog-Api-Key': apiKey,
    'Accept': 'application/json'
  };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs)
  });

  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }

  if (!res.ok) {
    const errMsg = json?.error?.message || json?.message || text.slice(0, 300) || `HTTP ${res.status}`;
    throw new Error(`Jules API (${res.status}): ${redactSecrets(errMsg)}`);
  }

  return json;
}

export async function listJulesSources(pageSize = 50) {
  const data = await julesFetch(`/sources?pageSize=${Math.min(100, Math.max(1, Number(pageSize) || 50))}`);
  return Array.isArray(data.sources) ? data.sources : [];
}

export async function listJulesSessions(pageSize = 20) {
  const data = await julesFetch(`/sessions?pageSize=${Math.min(50, Math.max(1, Number(pageSize) || 20))}`);
  return Array.isArray(data.sessions) ? data.sessions : [];
}

export async function getJulesSession(sessionId) {
  const cleanId = normalizeSessionId(sessionId);
  return await julesFetch(`/sessions/${encodeURIComponent(cleanId)}`);
}

export async function createJulesSession({
  prompt,
  title = '',
  source = '',
  branch = 'main',
  requirePlanApproval = true,
  autoCreatePr = true
} = {}) {
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanPrompt) throw new Error('Descreva a tarefa (prompt) para delegar ao Jules.');

  const payload = {
    prompt: cleanPrompt,
    requirePlanApproval: Boolean(requirePlanApproval)
  };
  if (title && String(title).trim()) {
    payload.title = String(title).trim().slice(0, 120);
  }
  if (source && String(source).trim()) {
    const srcName = String(source).trim().startsWith('sources/')
      ? String(source).trim()
      : `sources/${String(source).trim()}`;
    payload.sourceContext = {
      source: srcName,
      githubRepoContext: {
        startingBranch: String(branch || 'main').trim() || 'main'
      }
    };
  }
  if (autoCreatePr && payload.sourceContext) {
    payload.automationMode = 'AUTO_CREATE_PR';
  }

  return await julesFetch('/sessions', { method: 'POST', body: payload, timeoutMs: 30000 });
}

export async function approveJulesPlan(sessionId) {
  const cleanId = normalizeSessionId(sessionId);
  return await julesFetch(`/sessions/${encodeURIComponent(cleanId)}:approvePlan`, {
    method: 'POST',
    body: {}
  });
}

export async function sendJulesMessage(sessionId, prompt) {
  const cleanId = normalizeSessionId(sessionId);
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanPrompt) throw new Error('Mensagem vazia.');
  return await julesFetch(`/sessions/${encodeURIComponent(cleanId)}:sendMessage`, {
    method: 'POST',
    body: { prompt: cleanPrompt }
  });
}

export async function listJulesActivities(sessionId, pageSize = 30) {
  const cleanId = normalizeSessionId(sessionId);
  const data = await julesFetch(`/sessions/${encodeURIComponent(cleanId)}/activities?pageSize=${Math.min(100, Math.max(1, Number(pageSize) || 30))}`);
  const rawList = Array.isArray(data.activities) ? data.activities : [];

  return rawList.map(act => {
    const safeDesc = redactSecrets(String(act.description || ''));
    const inj = scanUntrustedContent(safeDesc, `jules:${cleanId}`);
    return {
      ...act,
      description: inj.suspicious ? inj.wrapped : safeDesc,
      suspicious: Boolean(inj.suspicious)
    };
  });
}
