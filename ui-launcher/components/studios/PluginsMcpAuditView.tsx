import React, { useState, useEffect, useCallback } from 'react';

interface McpToolSchema {
  name: string;
  description?: string;
  inputSchema?: {
    type?: string;
    properties?: Record<string, { type?: string; description?: string; default?: any }>;
    required?: string[];
  };
}

interface McpRuntimeState {
  pluginId: string;
  transport?: string;
  status: 'connected' | 'connecting' | 'disconnected' | 'error' | 'builtin';
  serverInfo?: { name?: string; version?: string } | null;
  tools: McpToolSchema[];
  toolCount: number;
  lastError: string | null;
  stderr?: string[];
  connectedAt?: string | null;
}

interface PersistedPlugin {
  id: string;
  name: string;
  description: string;
  category: string;
  source_url: string;
  config_json: string;
  enabled: number;
  installed: number;
  created_at?: string;
  isExecutableMcp?: boolean;
  mcpConfig?: {
    transport?: string;
    command?: string;
    args?: string[];
    env?: Record<string, string>;
    url?: string;
  } | null;
  runtime?: McpRuntimeState;
}

interface McpPreset {
  id: string;
  name: string;
  description: string;
  category: string;
  source_url: string;
  config: any;
}

function buildDefaultArgsTemplate(tool: McpToolSchema | null): string {
  if (!tool?.inputSchema?.properties) return '{}';
  const obj: Record<string, any> = {};
  for (const [key, prop] of Object.entries(tool.inputSchema.properties)) {
    if (prop.default !== undefined) obj[key] = prop.default;
    else if (prop.type === 'number' || prop.type === 'integer') obj[key] = 0;
    else if (prop.type === 'boolean') obj[key] = false;
    else if (prop.type === 'array') obj[key] = [];
    else if (prop.type === 'object') obj[key] = {};
    else obj[key] = '';
  }
  return JSON.stringify(obj, null, 2);
}

export default function PluginsMcpAuditView({
  activeProject,
  projectId = 'v0id',
  embedded = false
}: {
  activeProject: string;
  projectId?: string;
  embedded?: boolean;
}) {
  const [plugins, setPlugins] = useState<PersistedPlugin[]>([]);
  const [presets, setPresets] = useState<McpPreset[]>([]);
  const [summary, setSummary] = useState({ totalPlugins: 0, activePlugins: 0, connectedServers: 0, liveMcpToolCount: 0 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Drawers: Presets & Add Custom MCP
  const [showPresets, setShowPresets] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newTransport, setNewTransport] = useState<'stdio' | 'http'>('stdio');
  const [newCommand, setNewCommand] = useState('npx');
  const [newArgs, setNewArgs] = useState('-y @modelcontextprotocol/server-memory');
  const [newUrl, setNewUrl] = useState('');

  // Editor de config do plugin selecionado
  const [configDraft, setConfigDraft] = useState('{}');
  const [savingConfig, setSavingConfig] = useState(false);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [installingPresetId, setInstallingPresetId] = useState<string | null>(null);

  // Playground de Tools MCP
  const [selectedToolName, setSelectedToolName] = useState<string>('');
  const [toolArgsJson, setToolArgsJson] = useState('{}');
  const [callingTool, setCallingTool] = useState(false);
  const [toolOutput, setToolOutput] = useState<{ text: string; isError?: boolean; suspicious?: boolean; durationMs?: number } | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/mcp?action=status');
      const data = await res.json();
      if (data.success && Array.isArray(data.plugins)) {
        setPlugins(data.plugins);
        if (Array.isArray(data.presets)) setPresets(data.presets);
        if (data.summary) setSummary(data.summary);
        setSelectedId(prev => (prev && data.plugins.some((p: PersistedPlugin) => p.id === prev) ? prev : data.plugins[0]?.id || null));
      }
    } catch {}
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const selectedPlugin = plugins.find(p => p.id === selectedId) || null;

  // Sincroniza o rascunho de config_json e playground ao trocar de plugin
  useEffect(() => {
    if (!selectedPlugin) return;
    try {
      const pretty = JSON.stringify(JSON.parse(selectedPlugin.config_json || '{}'), null, 2);
      setConfigDraft(pretty);
    } catch {
      setConfigDraft(selectedPlugin.config_json || '{}');
    }
    const tools = selectedPlugin.runtime?.tools || [];
    if (tools.length > 0) {
      setSelectedToolName(prev => (tools.some(t => t.name === prev) ? prev : tools[0].name));
    } else {
      setSelectedToolName('');
    }
    setToolOutput(null);
  }, [selectedPlugin?.id, selectedPlugin?.config_json, selectedPlugin?.runtime?.toolCount]);

  // Preenche template de argumentos ao trocar de tool no playground
  useEffect(() => {
    const tool = selectedPlugin?.runtime?.tools?.find(t => t.name === selectedToolName) || null;
    if (tool) {
      setToolArgsJson(buildDefaultArgsTemplate(tool));
      setToolOutput(null);
    }
  }, [selectedToolName, selectedPlugin?.id]);

  const handleToggleEnabled = async (plugin: PersistedPlugin) => {
    try {
      const nextEnabled = plugin.enabled ? 0 : 1;
      const res = await fetch('/api/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_config',
          id: plugin.id,
          name: plugin.name,
          description: plugin.description,
          category: plugin.category,
          source_url: plugin.source_url,
          config_json: plugin.config_json || '{}',
          enabled: nextEnabled
        })
      });
      const data = await res.json();
      if (data.success) {
        await loadStatus();
        showToast(`Plugin "${plugin.name}" ${nextEnabled ? 'ativado' : 'desativado'}.`);
      } else {
        showToast(`Erro: ${data.error}`);
      }
    } catch (e: any) {
      showToast(`Erro: ${e.message}`);
    }
  };

  const handleSaveConfig = async () => {
    if (!selectedPlugin) return;
    setSavingConfig(true);
    try {
      const res = await fetch('/api/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_config',
          id: selectedPlugin.id,
          name: selectedPlugin.name,
          description: selectedPlugin.description,
          category: selectedPlugin.category,
          source_url: selectedPlugin.source_url,
          config_json: configDraft,
          enabled: selectedPlugin.enabled
        })
      });
      const data = await res.json();
      if (data.success) {
        await loadStatus();
        showToast(data.message || 'Configuração salva.');
      } else {
        showToast(`Erro: ${data.error}`);
      }
    } catch (e: any) {
      showToast(`Falha: ${e.message}`);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleConnect = async (plugin: PersistedPlugin) => {
    setConnectingId(plugin.id);
    try {
      const res = await fetch('/api/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'connect', id: plugin.id, projectId })
      });
      const data = await res.json();
      await loadStatus();
      if (data.success) {
        showToast(data.message || `MCP "${plugin.name}" conectado!`);
      } else {
        showToast(`Erro MCP: ${data.error}`);
      }
    } catch (e: any) {
      showToast(`Erro MCP: ${e.message}`);
    } finally {
      setConnectingId(null);
    }
  };

  const handleDisconnect = async (plugin: PersistedPlugin) => {
    setConnectingId(plugin.id);
    try {
      const res = await fetch('/api/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'disconnect', id: plugin.id })
      });
      const data = await res.json();
      await loadStatus();
      showToast(data.message || 'Desconectado.');
    } catch {} finally {
      setConnectingId(null);
    }
  };

  const handleCallTool = async () => {
    if (!selectedPlugin || !selectedToolName) return;
    let parsedArgs: any = {};
    try {
      parsedArgs = toolArgsJson.trim() ? JSON.parse(toolArgsJson) : {};
    } catch (e: any) {
      showToast(`JSON de argumentos inválido: ${e.message}`);
      return;
    }

    setCallingTool(true);
    setToolOutput(null);
    try {
      const res = await fetch('/api/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'call_tool',
          id: selectedPlugin.id,
          toolName: selectedToolName,
          args: parsedArgs,
          projectId
        })
      });
      const data = await res.json();
      if (data.success) {
        setToolOutput({
          text: data.output || '(saída vazia)',
          isError: data.isError,
          suspicious: data.suspicious,
          durationMs: data.durationMs
        });
      } else {
        setToolOutput({ text: `Erro: ${data.error}`, isError: true });
      }
    } catch (e: any) {
      setToolOutput({ text: `Falha na chamada: ${e.message}`, isError: true });
    } finally {
      setCallingTool(false);
    }
  };

  const handleUninstall = async (id: string) => {
    const target = plugins.find(item => item.id === id);
    if (!target || !confirm(`Desinstalar e desconectar "${target.name}" do catálogo do V0id OS?`)) return;
    try {
      const res = await fetch(`/api/system?action=plugins&id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        await loadStatus();
        showToast(`Plugin "${target.name}" removido.`);
      }
    } catch {}
  };

  const handleInstallPreset = async (presetId: string, autoConnect: boolean) => {
    setInstallingPresetId(presetId);
    try {
      const res = await fetch('/api/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'install_preset', presetId, autoConnect, projectId })
      });
      const data = await res.json();
      await loadStatus();
      if (data.success) {
        setSelectedId(presetId);
        setShowPresets(false);
        showToast(data.message);
      } else {
        showToast(`Erro: ${data.error}`);
      }
    } catch (e: any) {
      showToast(`Erro: ${e.message}`);
    } finally {
      setInstallingPresetId(null);
    }
  };

  const handleAddPlugin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const slug = newName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `mcp-${Date.now()}`;
    const configObj = newTransport === 'http'
      ? { transport: 'http', url: newUrl.trim() }
      : {
          transport: 'stdio',
          command: newCommand.trim(),
          args: newArgs.trim() ? newArgs.trim().match(/"[^"]+"|'[^']+'|\S+/g)?.map(s => s.replace(/^["']|["']$/g, '')) || [] : [],
          env: {}
        };

    try {
      const res = await fetch('/api/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_config',
          id: slug,
          name: newName.trim(),
          description: newDesc.trim() || `Servidor MCP (${newTransport})`,
          category: 'mcp',
          source_url: newTransport === 'http' ? newUrl.trim() : `${newCommand.trim()} ${newArgs.trim()}`.trim(),
          config_json: configObj,
          enabled: 1
        })
      });
      const data = await res.json();
      if (data.success) {
        await loadStatus();
        setSelectedId(slug);
        setNewName('');
        setNewDesc('');
        setNewUrl('');
        setShowAddForm(false);
        showToast(`MCP "${newName.trim()}" registrado! Clique em Conectar para carregar as tools.`);
      } else {
        showToast(`Bloqueado/Erro: ${data.error}`);
      }
    } catch (err: any) {
      showToast(`Erro: ${err.message}`);
    }
  };

  const activeTool = selectedPlugin?.runtime?.tools?.find(t => t.name === selectedToolName) || null;
  const isConnected = selectedPlugin?.runtime?.status === 'connected';

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[#030306]">
      {toastMsg && (
        <div className="fixed top-4 right-4 z-50 bg-indigo-600 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-2xl border border-indigo-400/40 animate-fade-in">
          {toastMsg}
        </div>
      )}

      {/* Header */}
      <div className="min-h-[3.5rem] border-b border-[#1c1c2a] px-5 py-2 flex flex-wrap items-center justify-between gap-2 bg-[#07070e] flex-shrink-0">
        <div className="flex items-center gap-2.5 flex-wrap min-w-0">
          <span className="text-lg shrink-0">🔌</span>
          <h2 className="text-sm font-extrabold text-white tracking-wide truncate">
            {embedded ? 'Gateway MCP & Plugins' : 'Plugins & Gateway MCP Real (JSON-RPC 2.0)'}
          </h2>
          <span className="text-[10px] bg-purple-950 text-purple-300 border border-purple-800 px-2 py-0.5 rounded font-mono font-bold">
            {summary.activePlugins}/{summary.totalPlugins} Ativos
          </span>
          <span className={`text-[10px] px-2 py-0.5 rounded font-mono font-bold border ${
            summary.connectedServers > 0
              ? 'bg-emerald-950 text-emerald-300 border-emerald-700'
              : 'bg-gray-900 text-gray-400 border-gray-700'
          }`}>
            {summary.connectedServers} MCP Online • {summary.liveMcpToolCount} Tools no Chat
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => { setShowPresets(p => !p); setShowAddForm(false); }}
            className="text-xs bg-indigo-600 hover:bg-indigo-500 text-white font-bold px-3 py-1.5 rounded-xl transition cursor-pointer"
          >
            ✨ Presets MCP
          </button>
          <button
            onClick={() => { setShowAddForm(p => !p); setShowPresets(false); }}
            className="text-xs bg-amber-600 hover:bg-amber-500 text-white font-bold px-3 py-1.5 rounded-xl transition cursor-pointer"
          >
            + Custom MCP
          </button>
          <button
            onClick={loadStatus}
            className="text-xs bg-[#141422] hover:bg-[#1e1e34] text-gray-300 border border-[#25253a] px-2.5 py-1.5 rounded-xl transition cursor-pointer"
            title="Atualizar status MCP"
          >
            ↻
          </button>
        </div>
      </div>

      {/* Presets MCP Curados */}
      {showPresets && (
        <div className="p-4 border-b border-[#1c1c2a] bg-[#090915]">
          <div className="flex items-center justify-between mb-2.5">
            <h3 className="text-xs font-bold text-indigo-300 uppercase tracking-wider">
              Catálogo 1-Clique de Servidores MCP Reais (stdio)
            </h3>
            <button onClick={() => setShowPresets(false)} className="text-xs text-gray-400 hover:text-white cursor-pointer">✕</button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-2.5">
            {presets.map(pr => {
              const already = plugins.some(p => p.id === pr.id);
              const busy = installingPresetId === pr.id;
              return (
                <div key={pr.id} className="bg-[#05050b] border border-[#1d1d30] rounded-xl p-3 flex flex-col justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-white leading-snug">{pr.name}</div>
                    <p className="text-[10px] text-gray-400 mt-1 leading-relaxed">{pr.description}</p>
                    <code className="block mt-1.5 text-[9px] text-indigo-300 bg-[#0b0b16] px-1.5 py-1 rounded truncate">
                      {pr.config.command} {(pr.config.args || []).join(' ')}
                    </code>
                  </div>
                  <div className="flex gap-1.5 pt-1">
                    <button
                      disabled={busy}
                      onClick={() => handleInstallPreset(pr.id, true)}
                      className="flex-1 text-[10px] bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold py-1.5 rounded-lg cursor-pointer"
                    >
                      {busy ? 'Conectando...' : already ? '⚡ Reconectar' : '⚡ Instalar + Conectar'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Formulário Custom MCP */}
      {showAddForm && (
        <form onSubmit={handleAddPlugin} className="p-4 border-b border-[#1c1c2a] bg-[#0a0a14] space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={newName}
              onChange={e => setNewName(e.target.value)}
              placeholder="Nome do servidor MCP (ex: GitHub MCP)"
              required
              className="flex-1 min-w-[180px] bg-[#05050a] border border-[#222236] rounded-xl px-3 py-1.5 text-xs text-white outline-none"
            />
            <input
              value={newDesc}
              onChange={e => setNewDesc(e.target.value)}
              placeholder="Descrição curta"
              className="flex-1 min-w-[180px] bg-[#05050a] border border-[#222236] rounded-xl px-3 py-1.5 text-xs text-white outline-none"
            />
            <select
              value={newTransport}
              onChange={e => setNewTransport(e.target.value as 'stdio' | 'http')}
              className="bg-[#05050a] border border-[#222236] rounded-xl px-3 py-1.5 text-xs text-amber-300 font-mono outline-none"
            >
              <option value="stdio">stdio (local CLI/npx/uvx)</option>
              <option value="http">http (JSON-RPC / Streamable HTTP)</option>
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {newTransport === 'stdio' ? (
              <>
                <input
                  value={newCommand}
                  onChange={e => setNewCommand(e.target.value)}
                  placeholder="Comando (ex: npx, node, uvx, python)"
                  required
                  className="w-44 bg-[#05050a] border border-[#222236] rounded-xl px-3 py-1.5 text-xs text-indigo-300 font-mono outline-none"
                />
                <input
                  value={newArgs}
                  onChange={e => setNewArgs(e.target.value)}
                  placeholder="Argumentos (ex: -y @modelcontextprotocol/server-memory)"
                  className="flex-1 min-w-[240px] bg-[#05050a] border border-[#222236] rounded-xl px-3 py-1.5 text-xs text-gray-200 font-mono outline-none"
                />
              </>
            ) : (
              <input
                value={newUrl}
                onChange={e => setNewUrl(e.target.value)}
                placeholder="Endpoint MCP HTTP (ex: http://localhost:3001/mcp)"
                required
                className="flex-1 bg-[#05050a] border border-[#222236] rounded-xl px-3 py-1.5 text-xs text-indigo-300 font-mono outline-none"
              />
            )}
            <button type="submit" className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl px-4 py-1.5 cursor-pointer">
              Salvar MCP
            </button>
          </div>
        </form>
      )}

      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden min-h-0">
        {/* Lista Esquerda */}
        <div className="w-full lg:w-72 max-h-56 lg:max-h-none border-b lg:border-b-0 lg:border-r border-[#181824] bg-[#05050a] p-3 flex flex-col overflow-y-auto flex-shrink-0 space-y-2">
          {plugins.map(p => {
            const st = p.runtime?.status || 'builtin';
            const badge = !p.enabled
              ? { txt: 'OFF', cls: 'bg-gray-800 text-gray-400' }
              : st === 'connected'
                ? { txt: `ONLINE • ${p.runtime?.toolCount || 0}`, cls: 'bg-emerald-950 text-emerald-300 border border-emerald-700/60' }
                : st === 'error'
                  ? { txt: 'ERRO', cls: 'bg-red-950 text-red-300 border border-red-700/60' }
                  : p.isExecutableMcp
                    ? { txt: 'MCP OFF', cls: 'bg-amber-950/60 text-amber-300 border border-amber-800/50' }
                    : { txt: 'CORE', cls: 'bg-indigo-950/60 text-indigo-300 border border-indigo-800/50' };

            return (
              <div
                key={p.id}
                onClick={() => setSelectedId(p.id)}
                className={`p-3 rounded-2xl border transition cursor-pointer ${
                  selectedId === p.id
                    ? 'bg-purple-950/40 border-purple-500/60 shadow-lg'
                    : 'bg-[#0a0a14] border-[#181826] hover:border-gray-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2 mb-1">
                  <h4 className="text-xs font-bold text-white truncate">{p.name}</h4>
                  <span className={`text-[9px] font-mono px-2 py-0.5 rounded font-bold shrink-0 ${badge.cls}`}>
                    {badge.txt}
                  </span>
                </div>
                <p className="text-[10px] text-gray-500 font-mono truncate">
                  {p.mcpConfig?.transport ? `mcp:${p.mcpConfig.transport}` : p.category} • {p.id}
                </p>
              </div>
            );
          })}
          {plugins.length === 0 && (
            <p className="text-xs text-gray-500 p-4 text-center">Nenhum plugin registrado.</p>
          )}
        </div>

        {/* Detalhes & Playground Direita */}
        <div className="flex-1 flex flex-col p-5 overflow-y-auto bg-[#040408]">
          {selectedPlugin ? (
            <div className="max-w-4xl space-y-4">
              {/* Cabeçalho do plugin */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#1c1c2a]">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h1 className="text-base font-extrabold text-white truncate">{selectedPlugin.name}</h1>
                    {selectedPlugin.runtime?.serverInfo?.version && (
                      <span className="text-[10px] font-mono bg-[#141422] text-gray-300 px-2 py-0.5 rounded">
                        v{selectedPlugin.runtime.serverInfo.version}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-gray-400 font-mono mt-0.5 truncate">{selectedPlugin.source_url || selectedPlugin.id}</p>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {selectedPlugin.isExecutableMcp && (
                    isConnected ? (
                      <button
                        disabled={connectingId === selectedPlugin.id}
                        onClick={() => handleDisconnect(selectedPlugin)}
                        className="text-xs font-bold px-3.5 py-2 rounded-xl border bg-amber-950/50 hover:bg-amber-900/60 text-amber-300 border-amber-700/50 transition cursor-pointer"
                      >
                        🔌 Desconectar MCP
                      </button>
                    ) : (
                      <button
                        disabled={connectingId === selectedPlugin.id || !selectedPlugin.enabled}
                        onClick={() => handleConnect(selectedPlugin)}
                        className="text-xs font-bold px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white transition cursor-pointer"
                      >
                        {connectingId === selectedPlugin.id ? '⏳ Handshake...' : '⚡ Conectar & Listar Tools'}
                      </button>
                    )
                  )}
                  <button
                    onClick={() => handleToggleEnabled(selectedPlugin)}
                    className={`text-xs font-bold px-3.5 py-2 rounded-xl border transition cursor-pointer ${
                      selectedPlugin.enabled
                        ? 'bg-indigo-950/40 text-indigo-300 border-indigo-700/50 hover:bg-indigo-900/50'
                        : 'bg-gray-900 text-gray-300 border-gray-700 hover:bg-gray-800'
                    }`}
                  >
                    {selectedPlugin.enabled ? '✓ Ativo (Desativar)' : 'Ativar'}
                  </button>
                  <button
                    onClick={() => handleUninstall(selectedPlugin.id)}
                    className="bg-red-950/40 hover:bg-red-900/60 text-red-300 border border-red-800/40 text-xs font-bold px-3 py-2 rounded-xl transition cursor-pointer"
                  >
                    🗑️
                  </button>
                </div>
              </div>

              <p className="text-xs text-gray-300 leading-relaxed">{selectedPlugin.description}</p>

              {/* Banner de status ao vivo */}
              {isConnected && selectedPlugin.enabled ? (
                <div className="bg-emerald-950/30 border border-emerald-700/50 rounded-xl px-4 py-2.5 text-xs text-emerald-200 flex items-center justify-between gap-2">
                  <span>
                    🟢 <strong>Conectado ao V0id Runtime:</strong> {selectedPlugin.runtime?.toolCount || 0} ferramenta(s) MCP disponíveis no Playground abaixo e injetadas automaticamente no Chat Global e Estúdios.
                  </span>
                </div>
              ) : selectedPlugin.runtime?.lastError ? (
                <div className="bg-red-950/30 border border-red-800/60 rounded-xl p-3 text-xs text-red-200 space-y-1.5">
                  <div className="font-bold">⚠️ Erro de conexão MCP:</div>
                  <div className="font-mono text-[11px] whitespace-pre-wrap">{selectedPlugin.runtime.lastError}</div>
                  {selectedPlugin.runtime.stderr && selectedPlugin.runtime.stderr.length > 0 && (
                    <pre className="bg-black/40 p-2 rounded text-[10px] text-red-300/80 overflow-x-auto max-h-28">
                      {selectedPlugin.runtime.stderr.join('\n')}
                    </pre>
                  )}
                </div>
              ) : null}

              {/* Playground Real de Tools MCP */}
              {isConnected && selectedPlugin.runtime && selectedPlugin.runtime.tools.length > 0 && (
                <div className="bg-[#090915] border border-emerald-900/50 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                      🧪 Playground Real — Tools MCP Descobertas ({selectedPlugin.runtime.tools.length})
                    </h3>
                    <span className="text-[10px] font-mono text-gray-400">
                      tools/call JSON-RPC 2.0
                    </span>
                  </div>

                  {/* Seletor de Tools */}
                  <div className="flex flex-wrap gap-1.5">
                    {selectedPlugin.runtime.tools.map(t => (
                      <button
                        key={t.name}
                        onClick={() => setSelectedToolName(t.name)}
                        className={`text-[11px] font-mono px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                          selectedToolName === t.name
                            ? 'bg-emerald-600 text-white border-emerald-400 font-bold'
                            : 'bg-[#05050a] text-gray-300 border-[#222236] hover:border-emerald-700'
                        }`}
                      >
                        {t.name}
                      </button>
                    ))}
                  </div>

                  {activeTool && (
                    <div className="space-y-2.5 pt-2 border-t border-[#1a1a2a]">
                      <div className="text-xs text-gray-300">
                        <span className="font-mono font-bold text-emerald-300">{activeTool.name}</span>
                        {activeTool.description && <span className="text-gray-400"> — {activeTool.description}</span>}
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] uppercase tracking-wider text-gray-400 font-bold">
                          Argumentos JSON
                        </label>
                        <textarea
                          value={toolArgsJson}
                          onChange={e => setToolArgsJson(e.target.value)}
                          rows={4}
                          className="w-full bg-[#050508] border border-[#222236] rounded-xl p-2.5 text-xs font-mono text-indigo-200 outline-none focus:border-emerald-500"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          disabled={callingTool}
                          onClick={handleCallTool}
                          className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold px-4 py-1.5 rounded-xl cursor-pointer"
                        >
                          {callingTool ? '⏳ Executando...' : `▶ Executar ${activeTool.name}`}
                        </button>
                      </div>
                      {toolOutput && (
                        <div className={`rounded-xl border p-3 ${
                          toolOutput.isError
                            ? 'bg-red-950/30 border-red-800/60'
                            : 'bg-[#050509] border-[#1d1d30]'
                        }`}>
                          <div className="flex items-center justify-between text-[10px] font-mono text-gray-400 mb-1.5">
                            <span>{toolOutput.isError ? '❌ Erro retornado pelo MCP' : '✅ Resposta MCP'}</span>
                            <span>{toolOutput.durationMs ? `${toolOutput.durationMs}ms` : ''}</span>
                          </div>
                          {toolOutput.suspicious && (
                            <div className="text-[10px] text-amber-300 mb-1.5 font-semibold">
                              🛡️ Padrões suspeitos de Prompt Injection isolados automaticamente pelo Security Guard.
                            </div>
                          )}
                          <pre className="text-[11px] font-mono text-gray-200 whitespace-pre-wrap overflow-x-auto max-h-64">
                            {toolOutput.text}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Editor Editável de Configuração JSON */}
              <div className="bg-[#090912] border border-[#1c1c2a] rounded-2xl p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-gray-300">
                    Configuração Persistida (JSON) — Contexto: {activeProject}
                  </h3>
                  <button
                    disabled={savingConfig}
                    onClick={handleSaveConfig}
                    className="text-[11px] bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold px-3 py-1 rounded-lg cursor-pointer"
                  >
                    {savingConfig ? 'Salvando...' : '💾 Salvar JSON'}
                  </button>
                </div>
                <textarea
                  value={configDraft}
                  onChange={e => setConfigDraft(e.target.value)}
                  rows={8}
                  spellCheck={false}
                  className="w-full bg-[#050508] border border-[#181824] p-3 rounded-xl text-[11px] font-mono text-indigo-300 outline-none focus:border-indigo-500"
                />
                <p className="text-[10px] text-gray-500">
                  Para tornar qualquer plugin um servidor MCP conectável, inclua <code>{`{"transport":"stdio","command":"npx","args":["-y","..."]}`}</code> ou <code>{`{"transport":"http","url":"http://localhost:3001/mcp"}`}</code>.
                </p>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center text-xs text-gray-500">
              Selecione um plugin à esquerda ou adicione um servidor MCP acima.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
