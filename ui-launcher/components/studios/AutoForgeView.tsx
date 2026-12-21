import React, { useState, useEffect } from 'react';

interface ToolItem {
  id: string;
  name: string;
  source: string;
  sourceType: 'github' | 'rea' | 'hf';
  url?: string;
  stars?: number;
  score: number;
  desc: string;
  status: 'PENDENTE' | 'INSTALADO';
  reportSummary?: string;
}

export default function AutoForgeView({ activeProject }: { activeProject: string; projectId?: string }) {
  const [tools, setTools] = useState<ToolItem[]>([]);
  const [filter, setFilter] = useState<'all' | 'hf' | 'github' | 'rea'>('all');
  const [searchQuery, setSearchQuery] = useState('ai coding agent mcp local llm');
  const [cloneUrl, setCloneUrl] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const [isCloning, setIsCloning] = useState(false);
  const [reportModal, setReportModal] = useState<ToolItem | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const loadPersisted = async () => {
    try {
      const res = await fetch('/api/autoforge?action=list');
      const data = await res.json();
      if (data.success && Array.isArray(data.tools)) {
        setTools(data.tools);
      }
    } catch {}
  };

  useEffect(() => {
    loadPersisted();
  }, []);

  const handleScanWeb = async () => {
    setIsScanning(true);
    try {
      const res = await fetch('/api/autoforge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'scan', query: searchQuery.trim() || 'mcp agent llm' })
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.tools)) {
        setTools(prev => {
          const map = new Map<string, ToolItem>();
          for (const t of data.tools) map.set(t.id, t);
          for (const p of prev) if (!map.has(p.id)) map.set(p.id, p);
          return Array.from(map.values());
        });
        showToast(data.message || `Varredura concluída (${data.tools.length} itens).`);
      } else {
        showToast(`Erro: ${data.error || 'Falha na varredura.'}`);
      }
    } catch (e: any) {
      showToast(`Erro na varredura: ${e.message}`);
    } finally {
      setIsScanning(false);
    }
  };

  const handleAnalyzeRepo = async () => {
    if (!cloneUrl.trim()) return;
    setIsCloning(true);
    try {
      const res = await fetch('/api/autoforge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'analyze_repo', repoUrl: cloneUrl.trim() })
      });
      const data = await res.json();
      if (data.success && data.tool) {
        setTools(prev => [data.tool, ...prev.filter(t => t.id !== data.tool.id)]);
        setCloneUrl('');
        showToast(`Repositório ${data.tool.name} analisado via GitHub API!`);
      } else {
        showToast(`Erro: ${data.error || 'URL inválida.'}`);
      }
    } catch (e: any) {
      showToast(`Falha: ${e.message}`);
    } finally {
      setIsCloning(false);
    }
  };

  const handleInstall = async (tool: ToolItem) => {
    try {
      const res = await fetch('/api/autoforge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'install', tool })
      });
      const data = await res.json();
      if (data.success) {
        setTools(prev => prev.map(t => t.id === tool.id ? { ...t, status: 'INSTALADO' } : t));
        showToast(data.message || `"${tool.name}" registrado no catálogo de Plugins!`);
      } else {
        showToast(`Erro: ${data.error}`);
      }
    } catch (e: any) {
      showToast(`Falha: ${e.message}`);
    }
  };

  const handleReject = async (id: string) => {
    try {
      await fetch('/api/autoforge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'discard', id })
      });
      setTools(prev => prev.filter(t => t.id !== id));
      showToast('Item removido do catálogo.');
    } catch {}
  };

  const filtered = filter === 'all' ? tools : tools.filter(t => t.sourceType === filter);

  return (
    <div className="flex-1 flex flex-col p-6 overflow-y-auto bg-[#030306]">
      {toastMsg && (
        <div className="fixed top-4 right-4 z-50 bg-amber-600 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-2xl border border-amber-400/40 animate-fade-in">
          {toastMsg}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-5 pb-4 border-b border-[#1c1c2a]">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xl">⚡</span>
            <h2 className="text-base font-extrabold text-white tracking-wide">
              Auto-Forge — Descoberta Real (GitHub + Hugging Face)
            </h2>
            <span className="text-[10px] bg-emerald-950 text-emerald-300 border border-emerald-800 px-2.5 py-0.5 rounded-full font-mono font-bold">
              Integrado ao Plugins DB
            </span>
          </div>
          <p className="text-xs text-gray-400">
            Busca real nas APIs públicas do GitHub e Hugging Face, inspeção de README e registro direto no catálogo de Plugins do V0id ({activeProject}).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleScanWeb()}
            placeholder="Tema da varredura..."
            className="bg-[#080812] border border-[#222236] rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-amber-500 w-56"
          />
          <button
            onClick={handleScanWeb}
            disabled={isScanning}
            className="text-xs bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-bold px-4 py-2 rounded-xl transition cursor-pointer shrink-0"
          >
            {isScanning ? '🔄 Buscando APIs...' : '🔍 Varrer GitHub + HF'}
          </button>
        </div>
      </div>

      {/* Analisar URL do GitHub */}
      <div className="bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-4 mb-5 flex flex-col md:flex-row gap-3 items-center">
        <span className="text-xs font-bold text-amber-300 flex-shrink-0">🕵️ Analisar Repositório GitHub:</span>
        <input
          type="text"
          value={cloneUrl}
          onChange={e => setCloneUrl(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && handleAnalyzeRepo()}
          placeholder="https://github.com/owner/repo"
          className="flex-1 bg-[#06060c] border border-[#222236] rounded-xl px-3.5 py-2 text-xs text-gray-200 font-mono outline-none focus:border-amber-500"
        />
        <button
          onClick={handleAnalyzeRepo}
          disabled={isCloning}
          className="bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-xs font-bold px-4 py-2 rounded-xl transition flex-shrink-0 cursor-pointer"
        >
          {isCloning ? 'Analisando...' : 'Analisar README & Metadados'}
        </button>
      </div>

      {/* Filtros */}
      <div className="flex gap-2 mb-4 flex-wrap">
        {[
          { key: 'all', label: `Todas (${tools.length})` },
          { key: 'github', label: `GitHub (${tools.filter(t => t.sourceType === 'github').length})` },
          { key: 'hf', label: `Hugging Face (${tools.filter(t => t.sourceType === 'hf').length})` },
          { key: 'rea', label: `Analisados (${tools.filter(t => t.sourceType === 'rea').length})` }
        ].map(item => (
          <button
            key={item.key}
            onClick={() => setFilter(item.key as any)}
            className={`text-xs px-3.5 py-1.5 rounded-xl border transition cursor-pointer ${
              filter === item.key
                ? 'bg-amber-600 text-white border-amber-500 font-bold'
                : 'bg-[#0a0a14] text-gray-400 border-[#1c1c28] hover:text-white'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Grid */}
      {filtered.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center py-12 bg-[#070710] border border-[#181826] rounded-2xl">
          <p className="text-sm font-bold text-gray-300 mb-1">Nenhuma ferramenta salva ainda</p>
          <p className="text-xs text-gray-500 max-w-md">
            Clique em <strong>🔍 Varrer GitHub + HF</strong> acima ou cole uma URL do GitHub para buscar projetos reais e salvar no Nexus DB.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map(tool => (
            <div key={tool.id} className="bg-[#090912] border border-[#1d1d2e] rounded-2xl p-4 flex flex-col justify-between hover:border-amber-500/50 transition">
              <div>
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <h3 className="text-xs font-bold text-white leading-tight break-all">{tool.name}</h3>
                  <span className="text-[10px] font-bold text-amber-400 bg-amber-950/70 border border-amber-800 px-2 py-0.5 rounded-md font-mono flex-shrink-0">
                    {tool.score}/100
                  </span>
                </div>
                <div className="text-[10px] text-gray-400 mb-2 font-mono">{tool.source}</div>
                <p className="text-xs text-gray-300 mb-3 leading-relaxed">{tool.desc}</p>
              </div>

              <div className="space-y-2 pt-2 border-t border-[#181826]">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setReportModal(tool)}
                    className="flex-1 text-[11px] bg-indigo-950/40 hover:bg-indigo-900/60 text-indigo-300 border border-indigo-800/40 py-1 rounded-xl transition font-semibold cursor-pointer"
                  >
                    📄 Ver Relatório
                  </button>
                  {tool.url && (
                    <a
                      href={tool.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] bg-[#141422] hover:bg-[#1d1d30] text-gray-300 px-2.5 py-1 rounded-xl border border-[#242438]"
                    >
                      Abrir ↗
                    </a>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {tool.status !== 'INSTALADO' ? (
                    <button
                      onClick={() => handleInstall(tool)}
                      className="flex-1 bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold py-1.5 rounded-xl transition cursor-pointer"
                    >
                      ⚡ Registrar em Plugins
                    </button>
                  ) : (
                    <span className="flex-1 text-center py-1.5 text-[11px] font-bold text-emerald-400 bg-emerald-950/50 border border-emerald-800 rounded-xl">
                      ✅ Registrado em Plugins
                    </span>
                  )}
                  <button
                    onClick={() => handleReject(tool.id)}
                    className="text-[11px] bg-red-950/40 hover:bg-red-900/60 text-red-300 border border-red-800/40 px-2.5 py-1.5 rounded-xl transition cursor-pointer"
                    title="Descartar"
                  >
                    ✕
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal Relatório */}
      {reportModal && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-md flex items-center justify-center p-6 z-50 animate-fade-in">
          <div className="bg-[#0b0b14] border border-[#27273c] rounded-2xl max-w-2xl w-full p-6 shadow-2xl flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between pb-3 border-b border-[#1e1e2e] mb-4">
              <h3 className="text-sm font-bold text-white">{reportModal.name}</h3>
              <button onClick={() => setReportModal(null)} className="text-gray-400 hover:text-white cursor-pointer">✕</button>
            </div>
            <pre className="flex-1 overflow-y-auto bg-[#06060c] p-4 rounded-xl border border-[#1a1a28] text-xs font-mono text-gray-300 whitespace-pre-wrap mb-4">
              {reportModal.reportSummary || reportModal.desc}
            </pre>
            <div className="flex justify-end gap-2">
              {reportModal.status !== 'INSTALADO' && (
                <button
                  onClick={() => { handleInstall(reportModal); setReportModal(null); }}
                  className="bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold px-5 py-2 rounded-xl cursor-pointer"
                >
                  Registrar no Catálogo de Plugins
                </button>
              )}
              <button onClick={() => setReportModal(null)} className="bg-[#181826] text-gray-300 text-xs px-4 py-2 rounded-xl cursor-pointer">
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
