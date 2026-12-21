import React, { useState, useEffect } from 'react';
import MarkdownRenderer from '../MarkdownRenderer';

interface ResearchItem {
  id: string;
  project_id: string;
  source: string;
  title: string;
  summary: string;
  url: string;
  tags: string;
  created_at: string;
}

export default function ResearchStudioView({ activeProject, projectId = 'global' }: { activeProject: string; projectId?: string }) {
  const [items, setItems] = useState<ResearchItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [synthesize, setSynthesize] = useState(true);
  const [isScanning, setIsScanning] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3200);
  };

  const loadItems = async () => {
    try {
      const res = await fetch('/api/system?action=research');
      const data = await res.json();
      if (data.success && Array.isArray(data.items)) {
        const filtered = data.items.filter((i: ResearchItem) => !i.tags?.startsWith('autoforge,'));
        setItems(filtered);
        setSelectedId(prev => (prev && filtered.some((x: ResearchItem) => x.id === prev) ? prev : filtered[0]?.id || null));
      }
    } catch {}
  };

  useEffect(() => {
    loadItems();
  }, []);

  const handleSearch = async () => {
    if (!query.trim() || isScanning) return;
    setIsScanning(true);
    try {
      const res = await fetch('/api/system?action=research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: query.trim(), projectId, synthesize })
      });
      const data = await res.json();
      if (data.success) {
        const filtered = (data.items || []).filter((i: ResearchItem) => !i.tags?.startsWith('autoforge,'));
        setItems(filtered);
        if (data.created?.[0]?.id) setSelectedId(data.created[0].id);
        showToast(`Pesquisa concluída: ${data.created?.length || 0} resultados salvos no Nexus DB.`);
      } else {
        showToast(`Erro: ${data.error}`);
      }
    } catch (e: any) {
      showToast(`Erro: ${e.message}`);
    } finally {
      setIsScanning(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const res = await fetch(`/api/system?action=research&id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        const filtered = (data.items || []).filter((i: ResearchItem) => !i.tags?.startsWith('autoforge,'));
        setItems(filtered);
        if (selectedId === id) setSelectedId(filtered[0]?.id || null);
      }
    } catch {}
  };

  const selected = items.find(i => i.id === selectedId) || null;

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[#030306]">
      {toastMsg && (
        <div className="fixed top-4 right-4 z-50 bg-indigo-600 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-2xl border border-indigo-400/40 animate-fade-in">
          {toastMsg}
        </div>
      )}

      {/* Header com Barra de Pesquisa Real */}
      <div className="min-h-[3.5rem] border-b border-[#1c1c2a] px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 bg-[#07070e] flex-shrink-0">
        <div className="flex items-center gap-3">
          <span className="text-xl">🔬</span>
          <h2 className="text-sm font-extrabold text-white">Research Studio — Pesquisa Web/GitHub & Síntese IA</h2>
          <span className="text-[10px] bg-indigo-950 text-indigo-300 border border-indigo-800 px-2 py-0.5 rounded font-mono">{activeProject}</span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleSearch()}
            placeholder="Pesquisar GitHub, StackOverflow, Wikipedia..."
            className="bg-[#05050a] border border-[#24243a] rounded-xl px-3 py-1.5 text-xs text-white outline-none focus:border-indigo-500 w-72"
          />
          <label className="flex items-center gap-1.5 text-[11px] text-gray-300 cursor-pointer">
            <input type="checkbox" checked={synthesize} onChange={e => setSynthesize(e.target.checked)} className="accent-indigo-500" />
            <span>Sintetizar c/ IA</span>
          </label>
          <button onClick={handleSearch} disabled={isScanning || !query.trim()} className="text-xs bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold px-4 py-1.5 rounded-xl cursor-pointer">
            {isScanning ? '🔄 Pesquisando...' : '🔍 Pesquisar'}
          </button>
        </div>
      </div>

      {/* Lista + Detalhes */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        <div className="w-96 border-r border-[#181824] bg-[#05050a] p-4 flex flex-col overflow-y-auto flex-shrink-0 space-y-2">
          <span className="text-xs font-bold uppercase text-gray-400 pb-2 border-b border-[#181824]">
            Pesquisas Salvas ({items.length})
          </span>
          {items.length === 0 ? (
            <p className="text-xs text-gray-500 py-8 text-center">Digite um tema acima para buscar fontes reais e salvar no Nexus DB.</p>
          ) : (
            items.map(rep => (
              <div
                key={rep.id}
                onClick={() => setSelectedId(rep.id)}
                className={`p-3 rounded-2xl border transition cursor-pointer ${
                  selectedId === rep.id ? 'bg-indigo-950/50 border-indigo-500/60' : 'bg-[#0a0a14] border-[#181826] hover:border-gray-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2 mb-1">
                  <h4 className="text-xs font-bold text-white leading-tight">{rep.title}</h4>
                  <button onClick={e => { e.stopPropagation(); handleDelete(rep.id); }} className="text-gray-500 hover:text-rose-400 text-[10px] cursor-pointer">✕</button>
                </div>
                <p className="text-[10px] text-indigo-400 font-mono">{rep.source} • {rep.tags}</p>
              </div>
            ))
          )}
        </div>

        <div className="flex-1 flex flex-col p-6 overflow-y-auto bg-[#040408]">
          {selected ? (
            <div className="max-w-4xl space-y-4">
              <div className="pb-3 border-b border-[#1c1c2a]">
                <span className="text-[10px] bg-indigo-950 text-indigo-300 border border-indigo-800 px-2 py-0.5 rounded font-mono">{selected.source}</span>
                <h1 className="text-base font-extrabold text-white mt-2">{selected.title}</h1>
                {selected.url && (
                  <a href={selected.url} target="_blank" rel="noopener noreferrer" className="text-xs text-amber-400 hover:underline font-mono mt-1 inline-block">
                    {selected.url} ↗
                  </a>
                )}
              </div>
              <div className="bg-[#080812] border border-[#1a1a28] rounded-2xl p-5">
                <MarkdownRenderer content={selected.summary || 'Sem resumo.'} />
              </div>
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center text-xs text-gray-500">
              Faça uma busca real acima ou selecione um relatório à esquerda.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
