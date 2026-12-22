import type { NextApiRequest, NextApiResponse } from 'next';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import {
  ENV_PATH,
  getNexus,
  getEnvModule,
  getToolsModule,
  getJulesModule,
  resolveProjectDir
} from '../../lib/v0idServer';

async function detectGitHubRepo(projectId: string): Promise<{ repo: string; branch: string }> {
  try {
    const dir = await resolveProjectDir(projectId);
    if (!dir || !fs.existsSync(dir)) return { repo: '', branch: 'main' };
    const { ensureGitInPath } = await getToolsModule();
    ensureGitInPath();
    const remote = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: dir, encoding: 'utf8', timeout: 4000, windowsHide: true }).trim();
    const m = remote.match(/github\.com[:/]([a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+?)(?:\.git)?$/i);
    let branch = 'main';
    try {
      branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: dir, encoding: 'utf8', timeout: 3000, windowsHide: true }).trim() || 'main';
    } catch {}
    return { repo: m ? m[1] : '', branch };
  } catch {
    return { repo: '', branch: 'main' };
  }
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const nexus = await getNexus();
    const jules = await getJulesModule();
    const action = String((req.method === 'POST' ? req.body?.action : req.query.action) || 'status');
    const projectId = String((req.method === 'POST' ? req.body?.projectId : req.query.projectId) || 'v0id').toLowerCase().trim();

    // GET status: retorna se JULES_API_KEY existe, sources conectados e sessões recentes
    if (req.method === 'GET' && action === 'status') {
      const detected = await detectGitHubRepo(projectId);
      const configured = jules.isJulesConfigured();
      if (!configured) {
        return res.status(200).json({
          success: true,
          configured: false,
          sources: [],
          sessions: [],
          detectedRepo: detected.repo,
          detectedBranch: detected.branch
        });
      }

      const [sourcesRes, sessionsRes] = await Promise.allSettled([
        jules.listJulesSources(50),
        jules.listJulesSessions(20)
      ]);

      const error = sourcesRes.status === 'rejected'
        ? sourcesRes.reason?.message
        : sessionsRes.status === 'rejected'
          ? sessionsRes.reason?.message
          : null;

      return res.status(200).json({
        success: !error,
        configured: true,
        sources: sourcesRes.status === 'fulfilled' ? sourcesRes.value : [],
        sessions: sessionsRes.status === 'fulfilled' ? sessionsRes.value : [],
        detectedRepo: detected.repo,
        detectedBranch: detected.branch,
        error
      });
    }

    // GET activities: detalhes da sessão + timeline de atividades
    if (req.method === 'GET' && action === 'activities') {
      const sessionId = String(req.query.sessionId || '').trim();
      if (!sessionId) return res.status(400).json({ success: false, error: 'sessionId obrigatório.' });
      const [session, activities] = await Promise.all([
        jules.getJulesSession(sessionId),
        jules.listJulesActivities(sessionId, 40)
      ]);
      return res.status(200).json({ success: true, session, activities });
    }

    if (req.method !== 'POST') {
      return res.status(405).json({ success: false, error: 'Método não permitido.' });
    }

    // POST save_key: salva JULES_API_KEY com merge seguro no .env + hot-reload
    if (action === 'save_key') {
      const apiKey = String(req.body?.apiKey || '').trim();
      if (!apiKey) return res.status(400).json({ success: false, error: 'Informe a JULES_API_KEY.' });
      const { mergeEnvContent, reloadEnv } = await getEnvModule();
      const existing = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, 'utf8') : '';
      fs.writeFileSync(ENV_PATH, mergeEnvContent(existing, { JULES_API_KEY: apiKey }), 'utf8');
      reloadEnv(ENV_PATH);
      nexus.logSecurityEvent({
        projectId,
        severity: 'info',
        category: 'ENV_UPDATE',
        detail: 'JULES_API_KEY configurada via painel Jules (merge seguro).',
        actionTaken: 'saved'
      });
      return res.status(200).json({ success: true, message: 'JULES_API_KEY salva no .env e recarregada em memória!' });
    }

    // POST create_session: delega tarefa assíncrona real ao Google Jules
    if (action === 'create_session') {
      const { prompt, title, source, branch, requirePlanApproval = true, autoCreatePr = true } = req.body || {};
      const session = await jules.createJulesSession({
        prompt,
        title,
        source,
        branch,
        requirePlanApproval,
        autoCreatePr
      });
      nexus.logSecurityEvent({
        projectId,
        severity: 'info',
        category: 'JULES_DELEGATE',
        detail: `Sessão Jules criada (${session.id || session.name}) para ${source || 'repoless'}: ${String(prompt || '').slice(0, 140)}`,
        actionTaken: 'created'
      });
      return res.status(200).json({
        success: true,
        session,
        message: `Tarefa delegada ao Google Jules (${session.state || 'QUEUED'})!`
      });
    }

    // POST approve_plan: aprova plano pendente do Jules
    if (action === 'approve_plan') {
      const sessionId = String(req.body?.sessionId || '').trim();
      if (!sessionId) return res.status(400).json({ success: false, error: 'sessionId obrigatório.' });
      const result = await jules.approveJulesPlan(sessionId);
      nexus.logSecurityEvent({
        projectId,
        severity: 'info',
        category: 'JULES_APPROVE_PLAN',
        detail: `Plano Jules aprovado na sessão ${sessionId}`,
        actionTaken: 'approved'
      });
      return res.status(200).json({ success: true, result, message: 'Plano aprovado! Jules iniciou a execução.' });
    }

    // POST send_message: envia mensagem de acompanhamento para uma sessão ativa do Jules
    if (action === 'send_message') {
      const { sessionId, prompt } = req.body || {};
      if (!sessionId || !prompt) return res.status(400).json({ success: false, error: 'sessionId e prompt obrigatórios.' });
      const result = await jules.sendJulesMessage(sessionId, prompt);
      return res.status(200).json({ success: true, result, message: 'Mensagem enviada ao Jules.' });
    }

    return res.status(400).json({ success: false, error: `Ação Jules não suportada: ${action}` });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
}
