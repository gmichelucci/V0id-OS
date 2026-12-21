import React, { useState, useEffect } from 'react';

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
}

export default function PluginsMcpAuditView({
  activeProject,
  embedded = false
}: {
  activeProject: string;
  projectId?: string;
  embedded?: boolean;
}) {
  const [plugins, setPlugins] = useState<PersistedPlugin[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newUrl, setNewUrl] = useState('');

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  };

  const loadPlugins = async () => {
    try {
      const res = await fetch('/api/system?action=plugins');
      const data = await res.json();
      if (data.success && Array.isArray(data.plugins)) {
        setPlugins(data.plugins);
        setSelectedId(prev => (prev && data.plugins.some((p: PersistedPlugin) => p.id === prev) ? prev : data.plugins[0]?.id || null));
      }
    } catch {}
  };

  useEffect(() => {
    loadPlugins();
  }, []);

  const selectedPlugin = plugins.find(p => p.id === selectedId) || null;

  const handleToggleEnabled = async (plugin: PersistedPlugin) => {
    try {
      const res = await fetch('/api/system?action=plugins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...plugin, enabled: plugin.enabled ? 0 : 1 })
      });
      const data = await res.json();
      if (data.success) {
        setPlugins(data.plugins || []);
        showToast(`Plugin "${plugin.name}" ${plugin.enabled ? 'desativado' : 'ativado'} no Nexus DB.`);
      }
    } catch {}
  };

  const handleUninstall = async (id: string) => {
    const target = plugins.find(item => item.id === id);
    if (!target || !confirm(`Desinstalar e remover "${target.name}" do catálogo do V0id OS?`)) return;
    try {
      const res = await fetch(`/api/system?action=plugins&id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        const remaining: PersistedPlugin[] = data.plugins || [];
        setPlugins(remaining);
        if (selectedId === id) setSelectedId(remaining[0]?.id || null);
        showToast(`Plugin "${target.name}" removido do SQLite.`);
      }
    } catch {}
  };

  const handleAddPlugin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const slug = newName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `plugin-${Date.now()}`;
    try {
      const res = await fetch('/api/system?action=plugins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: slug,
          name: newName.trim(),
          description: newDesc.trim() || 'Plugin / servidor MCP customizado.',
          category: 'mcp',
          source_url: newUrl.trim(),
          enabled: 1
        })
      });
      const data = await res.json();
      if (data.success) {
        setPlugins(data.plugins || []);
        setSelectedId(slug);
        setNewName('');
        setNewDesc('');
        setNewUrl('');
        setAdding(false);
        showToast(`Plugin "${newName.trim()}" salvo no Nexus DB.`);
      }
    } catch {}
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[#030306]">
      {toastMsg && (
        <div className="fixed top-4 right-4 z-50 bg-indigo-600 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-2xl border border-indigo-400/40 animate-fade-in">
          {toastMsg}
        </div>
      )}

      {!embedded && (
        <div className="min-h-[3.5rem] border-b border-[#1c1c2a] px-6 py-2 flex flex-wrap items-center justify-between gap-2 bg-[#07070e] flex-shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-xl shrink-0">🔌</span>
            <h2 className="text-sm font-extrabold text-white tracking-wide truncate">
              Plugins & Servidores MCP (Nexus DB)
            </h2>
            <span className="text-[10px] bg-purple-950 text-purple-300 border border-purple-800 px-2.5 py-0.5 rounded font-mono font-bold shrink-0">
              {plugins.filter(p => p.enabled).length}/{plugins.length} Ativos
            </span>
          </div>
          <button
            onClick={() => setAdding(prev => !prev)}
            className="text-xs bg-amber-600 hover:bg-amber-500 text-white font-bold px-3.5 py-1.5 rounded-xl transition cursor-pointer"
          >
            + Registrar Plugin / MCP
          </button>
        </div>
      )}

      {adding && (
        <form onSubmit={handleAddPlugin} className="p-4 border-b border-[#1c1c2a] bg-[#0a0a14] grid grid-cols-1 md:grid-cols-4 gap-2">
          <input
            value={newName}
            onChange={e => setNewName(e.target.value)}
            placeholder="Nome do plugin / MCP"
            required
            className="bg-[#05050a] border border-[#222236] rounded-xl px-3 py-1.5 text-xs text-white outline-none"
          />
          <input
            value={newDesc}
            onChange={e => setNewDesc(e.target.value)}
            placeholder="Descrição"
            className="bg-[#05050a] border border-[#222236] rounded-xl px-3 py-1.5 text-xs text-white outline-none"
          />
          <input
            value={newUrl}
            onChange={e => setNewUrl(e.target.value)}
            placeholder="URL ou caminho local (opcional)"
            className="bg-[#05050a] border border-[#222236] rounded-xl px-3 py-1.5 text-xs text-white font-mono outline-none"
          />
          <button type="submit" className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl px-4 py-1.5 cursor-pointer">
            Salvar no SQLite
          </button>
        </form>
      )}

      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden min-h-0">
        {/* Lista Esquerda */}
        <div className="w-full lg:w-72 max-h-52 lg:max-h-none border-b lg:border-b-0 lg:border-r border-[#181824] bg-[#05050a] p-3 flex flex-col overflow-y-auto flex-shrink-0 space-y-2">
          {plugins.map(p => (
            <div
              key={p.id}
              onClick={() => setSelectedId(p.id)}
              className={`p-3.5 rounded-2xl border transition cursor-pointer ${
                selectedId === p.id
                  ? 'bg-purple-950/40 border-purple-500/60 shadow-lg'
                  : 'bg-[#0a0a14] border-[#181826] hover:border-gray-700'
              }`}
            >
              <div className="flex items-start justify-between gap-2 mb-1">
                <h4 className="text-xs font-bold text-white truncate">{p.name}</h4>
                <span className={`text-[9px] font-mono px-2 py-0.5 rounded font-bold shrink-0 ${
                  p.enabled ? 'bg-emerald-950 text-emerald-300' : 'bg-gray-800 text-gray-400'
                }`}>
                  {p.enabled ? 'ATIVO' : 'OFF'}
                </span>
              </div>
              <p className="text-[10px] text-gray-500 font-mono truncate">{p.category} • {p.id}</p>
            </div>
          ))}
          {plugins.length === 0 && (
            <p className="text-xs text-gray-500 p-4 text-center">Nenhum plugin registrado.</p>
          )}
        </div>

        {/* Detalhes Direita */}
        <div className="flex-1 flex flex-col p-6 overflow-y-auto bg-[#040408]">
          {selectedPlugin ? (
            <div className="max-w-4xl space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#1c1c2a]">
                <div className="min-w-0">
                  <h1 className="text-base font-extrabold text-white truncate">{selectedPlugin.name}</h1>
                  <p className="text-xs text-gray-400 font-mono mt-0.5 truncate">{selectedPlugin.source_url || selectedPlugin.id}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleToggleEnabled(selectedPlugin)}
                    className={`text-xs font-bold px-3.5 py-2 rounded-xl border transition cursor-pointer ${
                      selectedPlugin.enabled
                        ? 'bg-emerald-950/40 text-emerald-300 border-emerald-700/50 hover:bg-emerald-900/50'
                        : 'bg-gray-900 text-gray-300 border-gray-700 hover:bg-gray-800'
                    }`}
                  >
                    {selectedPlugin.enabled ? '✓ Ativo (Desativar)' : 'Ativar'}
                  </button>
                  <button
                    onClick={() => handleUninstall(selectedPlugin.id)}
                    className="bg-red-950/40 hover:bg-red-900/60 text-red-300 border border-red-800/40 text-xs font-bold px-3.5 py-2 rounded-xl transition cursor-pointer"
                  >
                    🗑️ Remover
                  </button>
                </div>
              </div>

              <p className="text-xs text-gray-300 leading-relaxed">{selectedPlugin.description}</p>

              <div className="bg-[#090912] border border-[#1c1c2a] rounded-2xl p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-300 mb-2">
                  Configuração Persistida (JSON) — Contexto: {activeProject}
                </h3>
                <pre className="bg-[#050508] border border-[#181824] p-3 rounded-xl text-[11px] font-mono text-indigo-300 overflow-x-auto whitespace-pre-wrap">
                  {selectedPlugin.config_json || '{}'}
                </pre>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center text-xs text-gray-500">
              Selecione um plugin à esquerda ou adicione um novo acima.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
