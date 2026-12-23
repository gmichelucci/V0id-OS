import type { NextApiRequest, NextApiResponse } from 'next';
import fs from 'node:fs';
import {
  ENV_PATH,
  getEnvModule,
  getLocalEngineModule
} from '../../lib/v0idServer';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const le = await getLocalEngineModule();
    const action = String((req.method === 'POST' ? req.body?.action : req.query.action) || 'status');

    if (req.method === 'GET' || action === 'status') {
      return res.status(200).json({
        success: true,
        ...le.getLocalEngineStatus(),
        catalog: le.LOCAL_MODEL_CATALOG
      });
    }

    if (req.method !== 'POST') {
      return res.status(405).json({ success: false, error: 'Método não permitido.' });
    }

    if (action === 'download_runtime') {
      const r = le.startRuntimeDownload();
      return res.status(200).json({
        success: true,
        ...r,
        ...le.getLocalEngineStatus(),
        message: r.started ? 'Download do llama-server Vulkan (~30 MB) iniciado!' : 'Download do runtime já está em andamento.'
      });
    }

    if (action === 'download_model') {
      const modelId = String(req.body?.modelId || 'qwen3-8b-abliterated');
      const r = le.startModelDownload(modelId);
      return res.status(200).json({
        success: true,
        ...r,
        ...le.getLocalEngineStatus(),
        message: r.started ? `Download do modelo ${modelId} iniciado em segundo plano!` : 'Download de modelo já está em andamento.'
      });
    }

    if (action === 'start') {
      const { modelFile, useGpu = true, port = 8080, ctxSize = 8192 } = req.body || {};
      const status = await le.startLocalServer({ modelFile, useGpu, port, ctxSize });
      // Atualiza LOCAL_AI_URL e LOCAL_AI_MODEL no .env com merge seguro para servir de Tier 5 automático
      try {
        const { mergeEnvContent, reloadEnv } = await getEnvModule();
        const existing = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, 'utf8') : '';
        fs.writeFileSync(ENV_PATH, mergeEnvContent(existing, {
          LOCAL_AI_URL: status.baseUrl,
          LOCAL_AI_MODEL: status.activeModel
        }), 'utf8');
        reloadEnv(ENV_PATH);
      } catch {}
      return res.status(200).json({
        success: true,
        ...status,
        message: `Motor Local ligado: ${status.activeModel} (${status.backend}) em ${status.baseUrl}!`
      });
    }

    if (action === 'stop') {
      le.stopLocalServer();
      return res.status(200).json({
        success: true,
        ...le.getLocalEngineStatus(),
        message: 'Motor Local desligado — RAM liberada!'
      });
    }

    if (action === 'delete_model') {
      const filename = String(req.body?.filename || '');
      const r = le.deleteLocalModel(filename);
      return res.status(200).json({
        success: true,
        ...r,
        ...le.getLocalEngineStatus(),
        message: `Modelo ${r.deleted} removido do disco.`
      });
    }

    return res.status(400).json({ success: false, error: `Ação inválida: ${action}` });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
}
