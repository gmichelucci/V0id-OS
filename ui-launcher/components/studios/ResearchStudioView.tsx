import React, { useState, useEffect, useCallback, useMemo } from 'react';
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
  const projectSlug = (projectId || 'global').toLowerCase().trim();
  const [items, setItems] = useState<ResearchItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [scope, setScope] = useState<'all' | 'project'>(projectSlug === 'global' ? 'all' : 'project');
  const [filterText, setFilterText] = useState('');

  // Pesquisa Web
  const [query, setQuery] = useState('');
  const [synthesize, setSynthesize] = useState(true);
  const [isScanning, setIsScanning] = useState(false);

  // Ler URL específica ou Nota Manual
  const [activeTool, setActiveTool] = useState<'none' | 'url' | 'note'>('none');
  const [urlInput, setUrlInput] = useState('');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [noteTags, setNoteTags] = useState('nota,arquitetura');

  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const loadItems = useCallback(async (overrideScope?: 'all' | 'project') => {
    const sc = overrideScope || scope;
    try {
      const res = await fetch(`/api/system?action=research&scope=${sc}&projectId=${encodeURIComponent(projectSlug)}`);
      const data = await res.json();
      if (data.success && Array.isArray(data.items)) {
        setItems(data.items);
        setSelectedId(prev => (prev && data.items.some((x: ResearchItem) => x.id === prev) ? prev : data.items[0]?.id || null));
      }
    } catch {}
  }, [scope, projectSlug]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  const handleSearch = async () => {
    if (!query.trim() || isScanning) return;
    setIsScanning(true);
    try {
      const res = await fetch('/api/system?action=research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'search', query: query.trim(), projectId: projectSlug, scope, synthesize })
      });
      const data = await res.json();
      if (data.success) {
        setItems(data.items || []);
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

  const handleFetchUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim() || isScanning) return;
    setIsScanning(true);
    try {
      const res = await fetch('/api/system?action=research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'fetch_url', url: urlInput.trim(), projectId: projectSlug, scope, synthesize })
      });
      const data = await res.json();
      if (data.success) {
        setItems(data.items || []);
        if (data.created?.[0]?.id) setSelectedId(data.created[0].id);
        setUrlInput('');
        setActiveTool('none');
        showToast('Página capturada e sintetizada no Nexus DB!');
      } else {
        showToast(`Erro: ${data.error}`);
      }
    } catch (err: any) {
      showToast(`Erro: ${err.message}`);
    } finally {
      setIsScanning(false);
    }
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() || !noteBody.trim()) return;
    try {
      const res = await fetch('/api/system?action=research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'save_note',
          projectId: projectSlug,
          scope,
          title: noteTitle.trim(),
          summary: noteBody.trim(),
          tags: noteTags.trim() || 'nota'
        })
      });
      const data = await res.json();
      if (data.success) {
        setItems(data.items || []);
        if (data.created?.[0]?.id) setSelectedId(data.created[0].id);
        setNoteTitle('');
        setNoteBody('');
        setActiveTool('none');
        showToast('Nota técnica salva no Nexus DB!');
      } else {
        showToast(`Erro: ${data.error}`);
      }
    } catch (err: any) {
      showToast(`Erro: ${err.message}`);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const res = await fetch(`/api/system?action=research&id=${encodeURIComponent(id)}&scope=${scope}&projectId=${encodeURIComponent(projectSlug)}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        setItems(data.items || []);
        if (selectedId === id) setSelectedId(data.items?.[0]?.id || null);
      }
    } catch {}
  };

  const filteredItems = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return items;
    return items.filter(i => `${i.title} ${i.source} ${i.tags} ${i.summary}`.toLowerCase().includes(q));
  }, [items, filterText]);

  const selected = filteredItems.find(i => i.id === selectedId) || items.find(i => i.id === selectedId) || null;

  const exportSelectedMd = () => {
    if (!selected) return;
    const md = `# ${selected.title}\n\n- Fonte: ${selected.source}\n- Projeto: ${selected.project_id}\n- Tags: ${selected.tags || '-'}\n${selected.url ? `- URL: ${selected.url}\n` : ''}\n---\n\n${selected.summary}\n`;
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selected.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[#030306]">
      {toastMsg && (
        <div className="fixed top-4 right-4 z-50 bg-indigo-600 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-2xl border border-indigo-400/40 animate-fade-in">
          {toastMsg}
        </div>
      )}

      {/* Header com Barra de Pesquisa Real */}
      <div className="min-h-[3.5rem] border-b border-[#1c1c2a] px-5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 bg-[#07070e] flex-shrink-0">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="text-xl">🔬</span>
          <h2 className="text-sm font-extrabold text-white">Research Studio</h2>
          <div className="flex bg-[#0d0d18] p-0.5 rounded-lg border border-[#1f1f32]">
            <button
              onClick={() => setScope('project')}
              disabled={projectSlug === 'global'}
              className={`text-[10px] px-2.5 py-0.5 rounded font-mono cursor-pointer disabled:opacity-40 ${scope === 'project' ? 'bg-indigo-600 text-white font-bold' : 'text-gray-400'}`}
            >
              Projeto ({activeProject})
            </button>
            <button
              onClick={() => setScope('all')}
              className={`text-[10px] px-2.5 py-0.5 rounded font-mono cursor-pointer ${scope === 'all' ? 'bg-indigo-600 text-white font-bold' : 'text-gray-400'}`}
            >
              Todos
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleSearch()}
            placeholder="Pesquisar GitHub, StackOverflow, Wikipedia..."
            className="bg-[#05050a] border border-[#24243a] rounded-xl px-3 py-1.5 text-xs text-white outline-none focus:border-indigo-500 w-64"
          />
          <label className="flex items-center gap-1.5 text-[11px] text-gray-300 cursor-pointer">
            <input type="checkbox" checked={synthesize} onChange={e => setSynthesize(e.target.checked)} className="accent-indigo-500" />
            <span>Síntese IA</span>
          </label>
          <button onClick={handleSearch} disabled={isScanning || !query.trim()} className="text-xs bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold px-3.5 py-1.5 rounded-xl cursor-pointer">
            {isScanning ? '🔄 Buscando...' : '🔍 Pesquisar'}
          </button>
          <button onClick={() => setActiveTool(t => t === 'url' ? 'none' : 'url')} className="text-xs bg-[#141422] hover:bg-[#1f1f34] text-cyan-300 border border-cyan-800/50 px-3 py-1.5 rounded-xl cursor-pointer">
            🌐 Ler URL
          </button>
          <button onClick={() => setActiveTool(t => t === 'note' ? 'none' : 'note')} className="text-xs bg-[#141422] hover:bg-[#1f1f34] text-emerald-300 border border-emerald-800/50 px-3 py-1.5 rounded-xl cursor-pointer">
            📝 Nota
          </button>
        </div>
      </div>

      {/* Drawer Ler URL */}
      {activeTool === 'url' && (
        <form onSubmit={handleFetchUrl} className="p-3.5 border-b border-[#1c1c2a] bg-[#090915] flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-cyan-300">🌐 Capturar & Resumir URL:</span>
          <input
            value={urlInput}
            onChange={e => setUrlInput(e.target.value)}
            placeholder="https://docs.godotengine.org/..."
            required
            className="flex-1 min-w-[240px] bg-[#05050a] border border-[#24243a] rounded-xl px-3 py-1.5 text-xs text-white font-mono outline-none"
          />
          <button type="submit" disabled={isScanning} className="bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-bold px-4 py-1.5 rounded-xl cursor-pointer">
            {isScanning ? 'Lendo...' : 'Capturar Página'}
          </button>
        </form>
      )}

      {/* Drawer Nova Nota */}
      {activeTool === 'note' && (
        <form onSubmit={handleSaveNote} className="p-3.5 border-b border-[#1c1c2a] bg-[#090915] space-y-2">
          <div className="flex flex-wrap gap-2">
            <input value={noteTitle} onChange={e => setNoteTitle(e.target.value)} placeholder="Título da nota técnica..." required className="flex-1 min-w-[200px] bg-[#05050a] border border-[#24243a] rounded-xl px-3 py-1.5 text-xs text-white outline-none" />
            <input value={noteTags} onChange={e => setNoteTags(e.target.value)} placeholder="Tags (ex: arquitetura,api)" className="w-48 bg-[#05050a] border border-[#24243a] rounded-xl px-3 py-1.5 text-xs text-indigo-300 font-mono outline-none" />
            <button type="submit" className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold px-4 py-1.5 rounded-xl cursor-pointer">Salvar Nota</button>
          </div>
          <textarea value={noteBody} onChange={e => setNoteBody(e.target.value)} rows={3} placeholder="Escreva sua anotação em Markdown..." required className="w-full bg-[#05050a] border border-[#24243a] rounded-xl p-2.5 text-xs text-gray-200 outline-none" />
        </form>
      )}

      {/* Lista + Detalhes */}
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden min-h-0">
        <div className="w-full lg:w-96 max-h-60 lg:max-h-none border-b lg:border-b-0 lg:border-r border-[#181824] bg-[#05050a] p-3.5 flex flex-col overflow-hidden flex-shrink-0 space-y-2.5">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#181824]">
            <span className="text-xs font-bold uppercase text-gray-400">
              Pesquisas ({filteredItems.length})
            </span>
            <input
              value={filterText}
              onChange={e => setFilterText(e.target.value)}
              placeholder="Filtrar..."
              className="bg-[#0a0a14] border border-[#1f1f32] rounded-lg px-2 py-0.5 text-[11px] text-white outline-none w-36"
            />
          </div>
          <div className="flex-1 overflow-y-auto space-y-2">
            {filteredItems.length === 0 ? (
              <p className="text-xs text-gray-500 py-8 text-center">Nenhum item encontrado neste escopo. Pesquise acima, capture uma URL ou crie uma nota.</p>
            ) : (
              filteredItems.map(rep => (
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
                  <p className="text-[10px] text-indigo-400 font-mono truncate">{rep.source} • {rep.project_id} • {rep.tags}</p>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="flex-1 flex flex-col p-6 overflow-y-auto bg-[#040408]">
          {selected ? (
            <div className="max-w-4xl space-y-4">
              <div className="pb-3 border-b border-[#1c1c2a] flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] bg-indigo-950 text-indigo-300 border border-indigo-800 px-2 py-0.5 rounded font-mono">{selected.source}</span>
                    <span className="text-[10px] bg-[#121220] text-gray-400 px-2 py-0.5 rounded font-mono">{selected.project_id}</span>
                  </div>
                  <h1 className="text-base font-extrabold text-white mt-2">{selected.title}</h1>
                  {selected.url && (
                    <a href={selected.url} target="_blank" rel="noopener noreferrer" className="text-xs text-amber-400 hover:underline font-mono mt-1 inline-block break-all">
                      {selected.url} ↗
                    </a>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => navigator.clipboard?.writeText(selected.summary || '').then(() => showToast('Resumo copiado!'))}
                    className="text-[11px] bg-[#141422] hover:bg-[#1e1e34] text-gray-200 px-2.5 py-1 rounded-lg border border-[#242438] cursor-pointer"
                  >
                    📋 Copiar
                  </button>
                  <button
                    onClick={exportSelectedMd}
                    className="text-[11px] bg-[#141422] hover:bg-[#1e1e34] text-gray-200 px-2.5 py-1 rounded-lg border border-[#242438] cursor-pointer"
                  >
                    ⬇️ .md
                  </button>
                </div>
              </div>
              <div className="bg-[#080812] border border-[#1a1a28] rounded-2xl p-5">
                <MarkdownRenderer content={selected.summary || 'Sem resumo.'} />
              </div>
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center text-xs text-gray-500">
              Faça uma busca real acima, capture uma URL ou selecione um relatório à esquerda.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
