import type { NextApiRequest, NextApiResponse } from 'next';
import { getGuardModule, getRouterModule, resolveProjectDir } from '../../lib/v0idServer';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const action = String(req.query.action || (req.method === 'GET' ? 'status' : 'run'));

  try {
    const { getAgyStatus, runAgyTask } = await getRouterModule();

    if (req.method === 'GET' && action === 'status') {
      const status = await getAgyStatus();
      return res.status(200).json({ success: true, ...status });
    }

    if (req.method === 'POST' && action === 'run') {
      const {
        prompt,
        remoteAgent = false,
        project = '',
        projectId = 'v0id',
        conversationId = '',
        mode = '',
        model = '',
        effort = ''
      } = req.body || {};

      const cleanPrompt = String(prompt || '').trim();
      if (!cleanPrompt) {
        return res.status(400).json({ success: false, error: 'Prompt obrigatório para o Antigravity CLI.' });
      }

      const cwd = (await resolveProjectDir(String(projectId))) || undefined;
      const result = await runAgyTask(cleanPrompt, {
        remoteAgent: remoteAgent === true,
        project: String(project || '').trim(),
        conversationId: String(conversationId || '').trim(),
        mode: String(mode || '').trim(),
        model: String(model || '').trim(),
        effort: String(effort || '').trim(),
        cwd
      });

      return res.status(200).json({ success: true, ...result });
    }

    return res.status(400).json({ success: false, error: 'Ação /api/agy não suportada.' });
  } catch (err: any) {
    let msg = String(err?.message || 'Erro ao executar Antigravity CLI.');
    try {
      const { redactSecrets } = await getGuardModule();
      msg = redactSecrets(msg);
    } catch {}
    return res.status(500).json({ success: false, error: msg });
  }
}
