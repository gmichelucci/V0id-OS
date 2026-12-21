import type { NextApiRequest, NextApiResponse } from 'next';
import {
  V0ID_ROOT,
  getNexus,
  getMcpClientModule,
  resolveProjectDir,
  seedDefaultPluginsIfEmpty
} from '../../lib/v0idServer';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const nexus = await getNexus();
    const {
      MCP_PRESETS,
      parsePluginMcpConfig,
      validateMcpConfig,
      connectMcpServer,
      disconnectMcpServer,
      getMcpStatuses,
      callMcpTool
    } = await getMcpClientModule();

    const action = String((req.method === 'POST' ? req.body?.action : req.query.action) || 'status');

    // GET status: lista plugins persistidos + status MCP ao vivo + presets curados
    if (req.method === 'GET' || action === 'status') {
      const plugins = await seedDefaultPluginsIfEmpty(nexus);
      const statuses = getMcpStatuses();

      const enriched = plugins.map((p: any) => {
        const parsedCfg = parsePluginMcpConfig(p);
        const live = statuses[p.id] || null;
        return {
          ...p,
          isExecutableMcp: Boolean(parsedCfg),
          mcpConfig: parsedCfg,
          runtime: live || {
            pluginId: p.id,
            status: parsedCfg ? 'disconnected' : 'builtin',
            tools: [],
            toolCount: 0,
            lastError: null,
            stderr: []
          }
        };
      });

      const connectedServers = enriched.filter((p: any) => p.runtime?.status === 'connected');
      const liveMcpToolCount = connectedServers
        .filter((p: any) => p.enabled)
        .reduce((acc: number, p: any) => acc + Number(p.runtime?.toolCount || 0), 0);

      return res.status(200).json({
        success: true,
        plugins: enriched,
        presets: MCP_PRESETS,
        summary: {
          totalPlugins: enriched.length,
          activePlugins: enriched.filter((p: any) => p.enabled).length,
          connectedServers: connectedServers.length,
          liveMcpToolCount
        }
      });
    }

    if (req.method !== 'POST') {
      return res.status(405).json({ success: false, error: 'Método não permitido.' });
    }

    const projectId = String(req.body?.projectId || 'v0id');
    const cwdFallback = (await resolveProjectDir(projectId)) || V0ID_ROOT;

    // POST connect: faz handshake JSON-RPC 2.0 real (initialize + tools/list)
    if (action === 'connect') {
      const id = String(req.body?.id || '').trim();
      const plugins = await seedDefaultPluginsIfEmpty(nexus);
      const plugin = plugins.find((p: any) => p.id === id);
      if (!plugin) return res.status(404).json({ success: false, error: `Plugin "${id}" não encontrado.` });

      const summary = await connectMcpServer(plugin, cwdFallback);
      nexus.logSecurityEvent({
        projectId,
        severity: 'info',
        category: 'MCP_CONNECT',
        detail: `Servidor MCP conectado: ${plugin.name} (${summary.transport}, ${summary.toolCount} tools descobertas)`,
        actionTaken: 'connected'
      });
      return res.status(200).json({
        success: true,
        runtime: summary,
        message: `MCP "${plugin.name}" conectado (${summary.toolCount} ferramenta(s) disponíveis no Chat e Playground).`
      });
    }

    // POST disconnect: encerra processo stdio / limpa sessão HTTP
    if (action === 'disconnect') {
      const id = String(req.body?.id || '').trim();
      if (!id) return res.status(400).json({ success: false, error: 'id obrigatório.' });
      const result = disconnectMcpServer(id);
      return res.status(200).json({ success: true, ...result, message: `Servidor MCP "${id}" desconectado.` });
    }

    // POST call_tool: executa tools/call real no servidor MCP
    if (action === 'call_tool') {
      const { id, toolName, args } = req.body || {};
      if (!id || !toolName) {
        return res.status(400).json({ success: false, error: 'id e toolName são obrigatórios.' });
      }
      const plugins = await seedDefaultPluginsIfEmpty(nexus);
      const plugin = plugins.find((p: any) => p.id === String(id));
      if (!plugin) return res.status(404).json({ success: false, error: `Plugin "${id}" não encontrado.` });

      const callResult = await callMcpTool(plugin, String(toolName), args || {}, cwdFallback);
      if (callResult.suspicious) {
        nexus.logSecurityEvent({
          projectId,
          severity: 'warn',
          category: 'MCP_PROMPT_INJECTION_SUSPECT',
          detail: `Saída suspeita isolada em MCP ${plugin.name}/${toolName}`,
          actionTaken: 'isolated'
        });
      }
      return res.status(200).json({
        success: true,
        toolName,
        output: callResult.text,
        isError: callResult.isError,
        suspicious: callResult.suspicious,
        durationMs: callResult.durationMs
      });
    }

    // POST save_config: salva config_json / enabled / source_url / description validando MCP se aplicável
    if (action === 'save_config') {
      const { id, name, description, category, source_url, config_json, enabled } = req.body || {};
      if (!id || !name) return res.status(400).json({ success: false, error: 'id e name são obrigatórios.' });

      let parsedObj: any = {};
      if (typeof config_json === 'string' && config_json.trim()) {
        try {
          parsedObj = JSON.parse(config_json);
        } catch (err: any) {
          return res.status(400).json({ success: false, error: `JSON de configuração inválido: ${err.message}` });
        }
      } else if (config_json && typeof config_json === 'object') {
        parsedObj = config_json;
      }

      if (parsedObj.command || parsedObj.url || parsedObj.transport === 'stdio' || parsedObj.transport === 'http') {
        const check = validateMcpConfig(parsedObj);
        if (!check.ok) {
          return res.status(403).json({ success: false, error: check.reason });
        }
      }

      const saved = nexus.upsertPlugin({
        id: String(id),
        name: String(name),
        description: String(description || ''),
        category: String(category || 'mcp'),
        source_url: String(source_url || ''),
        config_json: JSON.stringify(parsedObj, null, 2),
        enabled: enabled !== undefined ? (enabled ? 1 : 0) : 1
      });

      if (enabled === 0 || enabled === false) {
        disconnectMcpServer(String(id));
      }

      return res.status(200).json({
        success: true,
        plugin: saved,
        message: `Configuração de "${name}" salva no Nexus DB.`
      });
    }

    // POST install_preset: instala preset MCP curado (com opção de conectar imediatamente)
    if (action === 'install_preset') {
      const presetId = String(req.body?.presetId || '').trim();
      const autoConnect = req.body?.autoConnect === true;
      const preset = MCP_PRESETS.find((p: any) => p.id === presetId);
      if (!preset) return res.status(404).json({ success: false, error: `Preset "${presetId}" não encontrado.` });

      const saved = nexus.upsertPlugin({
        id: preset.id,
        name: preset.name,
        description: preset.description,
        category: preset.category,
        source_url: preset.source_url,
        config_json: JSON.stringify(preset.config, null, 2),
        enabled: 1,
        installed: 1
      });

      let runtime = null;
      let connectError = null;
      if (autoConnect) {
        try {
          runtime = await connectMcpServer(saved, cwdFallback);
        } catch (err: any) {
          connectError = err.message;
        }
      }

      return res.status(200).json({
        success: true,
        plugin: saved,
        runtime,
        connectError,
        message: connectError
          ? `Preset "${preset.name}" salvo, mas conexão falhou: ${connectError}`
          : runtime
            ? `Preset "${preset.name}" instalado e conectado (${runtime.toolCount} tools).`
            : `Preset "${preset.name}" instalado no catálogo MCP.`
      });
    }

    return res.status(400).json({ success: false, error: `Ação MCP não suportada: ${action}` });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
}
