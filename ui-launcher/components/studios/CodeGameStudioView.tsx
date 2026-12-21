import React, { useState, useEffect, useRef } from 'react';
import MarkdownRenderer from '../MarkdownRenderer';

interface ProjectFile {
  name: string;
  relPath: string;
  size: number;
  ext: string;
  isText: boolean;
  isMedia: boolean;
}

export default function CodeGameStudioView({
  activeProject,
  projectId,
  studioName = 'Code Studio'
}: {
  activeProject: string;
  projectId?: string;
  studioName?: string;
}) {
  const projectSlug = (projectId || 'global').toLowerCase().trim();
  const isUnbound = projectSlug === 'global' || projectSlug === 'geral';
  const sessionKey = `code_studio_${projectSlug}`;

  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [activeFile, setActiveFile] = useState<string>('');
  const [codeContent, setCodeContent] = useState<string>('');
  const [mediaPreview, setMediaPreview] = useState<{ ext: string; base64: string } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [centerTab, setCenterTab] = useState<'editor' | 'preview'>('editor');
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [previewHtml, setPreviewHtml] = useState<string>('');

  const [messages, setMessages] = useState<{ sender: string; text: string; time: string }[]>([]);
  const [inputVal, setInputVal] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [fileSearch, setFileSearch] = useState('');

  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3200);
  };

  const loadFiles = async (autoOpen = false) => {
    if (isUnbound) {
      setFiles([]);
      return;
    }
    try {
      const res = await fetch(`/api/files?projectId=${encodeURIComponent(projectSlug)}`);
      const data = await res.json();
      if (data.success && Array.isArray(data.files)) {
        setFiles(data.files);
        if (autoOpen && data.files.length > 0) {
          const defaultF = data.files.find((f: any) => f.isText && (f.relPath.includes('src/') || f.relPath.includes('index.html') || f.name === 'README.md')) || data.files.find((f: any) => f.isText);
          if (defaultF) loadFileContent(defaultF.relPath);
        }
      }
    } catch {}
  };

  const loadFileContent = async (relPath: string) => {
    if (isUnbound) return;
    try {
      const res = await fetch(`/api/files?projectId=${encodeURIComponent(projectSlug)}&file=${encodeURIComponent(relPath)}`);
      const data = await res.json();
      if (!data.success) {
        showToast(data.error || 'Falha ao abrir arquivo');
        return;
      }
      setActiveFile(relPath);
      if (data.isText) {
        setMediaPreview(null);
        setCodeContent(data.content || '');
      } else if (data.base64) {
        setCodeContent('');
        setMediaPreview({ ext: data.ext || '.png', base64: data.base64 });
      } else {
        setCodeContent('');
        setMediaPreview(null);
        showToast(`Arquivo binário (${data.ext || '?'}) — use "Abrir no PC".`);
      }
    } catch {}
  };

  const loadPreviewHtml = async () => {
    if (isUnbound) {
      setPreviewHtml('<html><body style="background:#05050a;color:#9ca3af;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh">Selecione um projeto com pasta para visualizar output/index.html ou informe uma URL acima.</body></html>');
      return;
    }
    try {
      const res = await fetch(`/api/files?projectId=${encodeURIComponent(projectSlug)}&file=output/index.html`);
      const data = await res.json();
      if (data.success && data.content) {
        setPreviewHtml(data.content);
      } else {
        setPreviewHtml(`<html><body style="background:#05050a;color:#9ca3af;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;text-align:center;padding:24px"><div><h3 style="color:#f59e0b;margin-bottom:8px">${activeProject}</h3><p>Nenhum <code>output/index.html</code> encontrado neste projeto.<br/>Crie um arquivo HTML ou informe uma URL local (ex: <code>http://localhost:3000</code>) na barra acima.</p></div></body></html>`);
      }
    } catch {}
  };

  const loadChatHistory = async () => {
    try {
      const res = await fetch(`/api/chat?project=${encodeURIComponent(projectSlug)}&session_id=${encodeURIComponent(sessionKey)}`);
      const data = await res.json();
      if (data.success && Array.isArray(data.messages) && data.messages.length > 0) {
        setMessages(data.messages.map((m: any) => ({
          sender: m.sender,
          text: m.text,
          time: m.created_at ? new Date(m.created_at).toLocaleTimeString() : 'Agora'
        })));
      } else {
        setMessages([{
          sender: 'V0id Architect',
          text: `IDE pronta para **${activeProject}** (\`${projectSlug}\`). Edite arquivos à esquerda ou peça alterações ao agente.`,
          time: 'Agora'
        }]);
      }
    } catch {}
  };

  useEffect(() => {
    setActiveFile('');
    setCodeContent('');
    setMediaPreview(null);
    setFileSearch('');
    loadFiles(true);
    loadPreviewHtml();
    loadChatHistory();
  }, [projectSlug]);

  useEffect(() => {
    if (chatScrollRef.current) chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
  }, [messages, isThinking]);

  const handleNewFile = async () => {
    if (isUnbound) { showToast('Selecione um projeto com pasta antes de criar arquivos.'); return; }
    const filename = prompt('Caminho relativo do novo arquivo (ex: src/main.js ou output/index.html):');
    if (!filename || !filename.trim()) return;
    try {
      const res = await fetch(`/api/files?projectId=${encodeURIComponent(projectSlug)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relPath: filename.trim(), content: `// ${filename.trim()}\n` })
      });
      const data = await res.json();
      if (data.success) {
        showToast(`Arquivo [${filename.trim()}] criado!`);
        await loadFiles(false);
        await loadFileContent(filename.trim());
        setCenterTab('editor');
      } else {
        showToast(`Erro: ${data.error}`);
      }
    } catch { showToast('Erro ao criar arquivo.'); }
  };

  const handleDeleteFile = async (relPath: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (isUnbound) return;
    if (!confirm(`Excluir permanentemente [${relPath}] do disco?`)) return;
    try {
      const res = await fetch(`/api/files?projectId=${encodeURIComponent(projectSlug)}&file=${encodeURIComponent(relPath)}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        showToast(`Arquivo [${relPath}] excluído.`);
        if (activeFile === relPath) { setActiveFile(''); setCodeContent(''); setMediaPreview(null); }
        await loadFiles(false);
      } else {
        showToast(`Erro: ${data.error}`);
      }
    } catch { showToast('Erro ao excluir arquivo.'); }
  };

  const handleSaveFile = async () => {
    if (!activeFile || isUnbound || mediaPreview) return;
    setIsSaving(true);
    try {
      const res = await fetch(`/api/files?projectId=${encodeURIComponent(projectSlug)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relPath: activeFile, content: codeContent })
      });
      const data = await res.json();
      if (data.success) {
        showToast(`Salvo: ${activeFile}`);
        if (activeFile === 'output/index.html') loadPreviewHtml();
      } else {
        showToast(`Erro ao salvar: ${data.error}`);
      }
    } catch { showToast('Erro ao salvar arquivo.'); } finally { setIsSaving(false); }
  };

  const handleOpenLocal = async () => {
    if (!activeFile || isUnbound) return;
    try {
      const res = await fetch(`/api/files?projectId=${encodeURIComponent(projectSlug)}&action=open_local`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relPath: activeFile })
      });
      const data = await res.json();
      showToast(data.success ? `Aberto no Windows: ${activeFile}` : `Erro: ${data.error}`);
    } catch { showToast('Falha ao abrir arquivo no Windows.'); }
  };

  const handleSendMessage = async () => {
    if (!inputVal.trim() || isThinking) return;
    const userMsg = inputVal;
    setInputVal('');
    setMessages(prev => [...prev, { sender: 'Você', text: userMsg, time: new Date().toLocaleTimeString() }]);
    setIsThinking(true);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: userMsg, project: projectSlug, session_id: sessionKey })
      });
      const data = await res.json();
      if (data.success) {
        setMessages(prev => [...prev, {
          sender: `${data.provider} (${data.tier || 'Elite'})`,
          text: data.text,
          time: new Date().toLocaleTimeString()
        }]);
        await loadFiles(false);
        // Recarrega o arquivo aberto caso a IA tenha editado ele no disco!
        if (activeFile) await loadFileContent(activeFile);
        loadPreviewHtml();
      } else {
        setMessages(prev => [...prev, { sender: 'Erro', text: data.error || 'Falha no agente.', time: new Date().toLocaleTimeString() }]);
      }
    } catch {
      setMessages(prev => [...prev, { sender: 'Erro', text: 'Falha ao executar comando de código.', time: new Date().toLocaleTimeString() }]);
    } finally {
      setIsThinking(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[#050509]">
      {toastMsg && (
        <div className="fixed top-4 right-4 z-50 bg-indigo-600 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-2xl border border-indigo-400/40 animate-fade-in">
          {toastMsg}
        </div>
      )}

      {/* Header */}
      <div className="h-12 border-b border-[#1c1c2a] px-5 flex items-center justify-between bg-[#080810] flex-shrink-0 gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-sm font-bold text-white shrink-0">💻 {studioName}</span>
          <span className="text-[10px] bg-emerald-950 text-emerald-300 border border-emerald-800 px-2 py-0.5 rounded font-mono shrink-0">
            {activeProject}
          </span>
          {activeFile && <span className="text-xs text-gray-400 font-mono truncate">/ {activeFile}</span>}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="bg-[#12121e] p-1 rounded-xl border border-[#202034] flex gap-1">
            <button onClick={() => setCenterTab('editor')} className={`text-xs px-3 py-1 rounded-lg font-semibold transition cursor-pointer ${centerTab === 'editor' ? 'bg-indigo-600 text-white' : 'text-gray-400 hover:text-white'}`}>
              📝 Editor
            </button>
            <button onClick={() => setCenterTab('preview')} className={`text-xs px-3 py-1 rounded-lg font-semibold transition cursor-pointer ${centerTab === 'preview' ? 'bg-emerald-600 text-white' : 'text-gray-400 hover:text-white'}`}>
              ▶️ Preview
            </button>
          </div>

          {centerTab === 'editor' && (
            <>
              <button onClick={handleSaveFile} disabled={isSaving || isUnbound || !activeFile || !!mediaPreview} className="text-xs bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-bold px-3 py-1.5 rounded-xl transition cursor-pointer">
                💾 {isSaving ? 'Salvando...' : 'Salvar'}
              </button>
              <button onClick={handleOpenLocal} disabled={isUnbound || !activeFile} className="text-xs bg-[#181826] hover:bg-[#222236] disabled:opacity-40 text-gray-200 border border-[#2c2c40] px-3 py-1.5 rounded-xl transition cursor-pointer">
                🖥️ Abrir no PC
              </button>
            </>
          )}
        </div>
      </div>

      {/* Corpo 3 Colunas */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        {/* Coluna 1: File Tree */}
        <div className="w-64 border-r border-[#181824] bg-[#07070d] p-3 flex flex-col overflow-hidden flex-shrink-0">
          <div className="flex items-center justify-between mb-2 pb-2 border-b border-[#181824]">
            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Arquivos ({files.length})</span>
            <div className="flex items-center gap-1.5">
              <button type="button" disabled={isUnbound} onClick={handleNewFile} className="text-[10px] bg-indigo-600/30 hover:bg-indigo-600/50 disabled:opacity-40 text-indigo-300 border border-indigo-500/40 px-1.5 py-0.5 rounded font-bold cursor-pointer">
                + Novo
              </button>
              <button type="button" onClick={() => loadFiles(false)} className="text-xs text-gray-400 hover:text-white cursor-pointer" title="Atualizar">🔄</button>
            </div>
          </div>

          <input
            type="text"
            value={fileSearch}
            onChange={e => setFileSearch(e.target.value)}
            placeholder="Filtrar arquivos..."
            className="w-full mb-2 bg-[#040409] border border-[#1e1e2d] focus:border-indigo-500/50 rounded-lg px-2 py-1 text-[11px] text-gray-200 outline-none font-mono"
          />

          <div className="space-y-1 flex-1 overflow-y-auto">
            {isUnbound ? (
              <p className="text-xs text-gray-500 p-3 text-center">Modo Geral sem pasta. Selecione um projeto no Launcher.</p>
            ) : (
              files
                .filter(f => !fileSearch || f.relPath.toLowerCase().includes(fileSearch.toLowerCase()))
                .map(f => (
                  <div
                    key={f.relPath}
                    onClick={() => { loadFileContent(f.relPath); setCenterTab('editor'); }}
                    className={`p-2 rounded-xl text-xs flex items-center justify-between cursor-pointer transition group ${
                      activeFile === f.relPath ? 'bg-indigo-950/60 text-white border border-indigo-500/40' : 'text-gray-400 hover:bg-[#10101c] hover:text-gray-200'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate flex-1 mr-1">
                      <span>{f.isText ? '📜' : f.isMedia ? '🖼️' : '📄'}</span>
                      <span className="truncate font-mono text-[11px]">{f.relPath}</span>
                    </div>
                    <button type="button" onClick={e => handleDeleteFile(f.relPath, e)} title={`Excluir ${f.name}`} className="opacity-0 group-hover:opacity-100 text-gray-500 hover:text-rose-400 text-[10px] px-1 cursor-pointer">
                      🗑️
                    </button>
                  </div>
                ))
            )}
          </div>
        </div>

        {/* Coluna 2: Editor ou Preview */}
        <div className="flex-1 flex flex-col overflow-hidden bg-[#040408]">
          {centerTab === 'preview' ? (
            <div className="flex-1 flex flex-col overflow-hidden">
              <div className="h-9 border-b border-[#181826] bg-[#080812] px-3 flex items-center gap-2 shrink-0">
                <input
                  type="text"
                  value={previewUrl}
                  onChange={e => setPreviewUrl(e.target.value)}
                  placeholder="Opcional: URL local (ex: http://localhost:3000) ou vazio para output/index.html"
                  className="flex-1 bg-[#040409] border border-[#1e1e2e] rounded-lg px-2.5 py-1 text-[11px] text-gray-200 font-mono outline-none"
                />
                <button onClick={loadPreviewHtml} className="text-[11px] bg-[#181826] hover:bg-[#222236] text-emerald-300 px-2.5 py-1 rounded-lg cursor-pointer">
                  🔄 Recarregar
                </button>
              </div>
              {previewUrl && /^https?:\/\//i.test(previewUrl.trim()) ? (
                <iframe title="Live URL Preview" src={previewUrl.trim()} className="w-full flex-1 border-none bg-white" />
              ) : (
                <iframe title="Live HTML Preview" srcDoc={previewHtml} className="w-full flex-1 border-none bg-black" sandbox="allow-scripts allow-modals" />
              )}
            </div>
          ) : (
            <div className="flex-1 flex flex-col overflow-hidden">
              <div className="h-7 border-b border-[#181826] bg-[#070710] px-3 flex items-center justify-between text-[10px] font-mono text-gray-400 shrink-0">
                <span>{activeFile ? `📄 ${activeFile}` : 'Nenhum arquivo aberto'}</span>
                <span>Ctrl+S para salvar no disco</span>
              </div>
              {mediaPreview ? (
                <div className="flex-1 flex items-center justify-center p-6 bg-[#040409] overflow-auto">
                  <img
                    src={`data:image/${mediaPreview.ext === '.svg' ? 'svg+xml' : mediaPreview.ext.replace('.', '')};base64,${mediaPreview.base64}`}
                    alt={activeFile}
                    className="max-h-full max-w-full rounded-xl border border-[#222238] object-contain"
                  />
                </div>
              ) : (
                <textarea
                  value={codeContent}
                  onChange={e => setCodeContent(e.target.value)}
                  onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); handleSaveFile(); } }}
                  className="flex-1 w-full h-full p-4 bg-[#05050a] text-gray-200 font-mono text-xs outline-none resize-none leading-relaxed"
                  placeholder={isUnbound ? 'Selecione um projeto no Launcher para editar arquivos...' : 'Selecione um arquivo à esquerda...'}
                />
              )}
            </div>
          )}
        </div>

        {/* Coluna 3: Chat Persistido do Agente Construtor */}
        <div className="w-80 border-l border-[#181824] bg-[#07070d] flex flex-col overflow-hidden flex-shrink-0">
          <div className="p-3 border-b border-[#181824] flex items-center justify-between bg-[#0a0a12]">
            <span className="text-xs font-bold text-indigo-300">🤖 Agente Construtor</span>
            <span className="text-[10px] text-emerald-400 font-mono">Sessão Persistida</span>
          </div>

          <div ref={chatScrollRef} className="flex-1 overflow-y-auto p-3 space-y-3">
            {messages.map((m, idx) => (
              <div key={idx} className={`flex flex-col ${m.sender === 'Você' ? 'items-end' : 'items-start'}`}>
                <span className="text-[9px] text-gray-500 mb-0.5">{m.sender}</span>
                <div className={`p-2.5 rounded-xl text-xs leading-relaxed max-w-full overflow-x-auto ${
                  m.sender === 'Você' ? 'bg-indigo-600 text-white' : 'bg-[#10101a] border border-[#1e1e2d] text-gray-200'
                }`}>
                  {m.sender === 'Você' ? <span className="whitespace-pre-wrap">{m.text}</span> : <MarkdownRenderer content={m.text} />}
                </div>
              </div>
            ))}
            {isThinking && <div className="text-[10px] text-indigo-400 animate-pulse">Executando ferramentas no disco...</div>}
          </div>

          <div className="p-2.5 border-t border-[#181824] bg-[#090910]">
            <div className="flex gap-2 bg-[#12121c] border border-[#222234] rounded-xl px-2.5 py-1.5 focus-within:border-indigo-500">
              <input
                type="text"
                value={inputVal}
                onChange={e => setInputVal(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleSendMessage()}
                placeholder="Peça alterações de código..."
                className="flex-1 bg-transparent text-xs text-gray-100 outline-none"
              />
              <button onClick={handleSendMessage} disabled={isThinking} className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-[11px] font-bold px-2.5 py-1 rounded-lg cursor-pointer">
                ↵
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
