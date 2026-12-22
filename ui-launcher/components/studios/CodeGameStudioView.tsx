import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import MarkdownRenderer from '../MarkdownRenderer';
import IntegratedTerminalDrawer from '../IntegratedTerminalDrawer';
import VisualDiffModal from '../VisualDiffModal';
import JulesDrawer from '../JulesDrawer';
import { useStudioChat } from '../../lib/useStudioChat';

interface ProjectFile {
  name: string;
  relPath: string;
  size: number;
  ext: string;
  isText: boolean;
  isMedia: boolean;
}

interface TreeNode {
  name: string;
  path: string;
  isDir: boolean;
  file?: ProjectFile;
  children: TreeNode[];
}

function buildFileTree(files: ProjectFile[]): TreeNode[] {
  const root: TreeNode[] = [];
  const dirs = new Map<string, TreeNode>();

  for (const file of files) {
    const parts = file.relPath.split('/').filter(Boolean);
    let children = root;
    let acc = '';
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      acc = acc ? `${acc}/${part}` : part;
      const isLeaf = i === parts.length - 1;
      if (isLeaf) {
        children.push({ name: part, path: acc, isDir: false, file, children: [] });
      } else {
        let dir = dirs.get(acc);
        if (!dir) {
          dir = { name: part, path: acc, isDir: true, children: [] };
          dirs.set(acc, dir);
          children.push(dir);
        }
        children = dir.children;
      }
    }
  }

  const sortNodes = (list: TreeNode[]) => {
    list.sort((a, b) => (a.isDir !== b.isDir ? (a.isDir ? -1 : 1) : a.name.localeCompare(b.name)));
    list.forEach(n => n.isDir && sortNodes(n.children));
  };
  sortNodes(root);
  return root;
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
  const [projectDir, setProjectDir] = useState<string>('');
  const [activeFile, setActiveFile] = useState<string>('');
  const [codeContent, setCodeContent] = useState<string>('');
  const [savedContent, setSavedContent] = useState<string>('');
  const [mediaPreview, setMediaPreview] = useState<{ ext: string; base64: string } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [centerTab, setCenterTab] = useState<'editor' | 'preview'>('editor');
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [previewHtml, setPreviewHtml] = useState<string>('');

  const [fileSearch, setFileSearch] = useState('');
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [diffModalOpen, setDiffModalOpen] = useState(false);
  const [julesOpen, setJulesOpen] = useState(false);

  const [inputVal, setInputVal] = useState('');
  const [planMode, setPlanMode] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const activeFileRef = useRef<string>('');

  useEffect(() => {
    activeFileRef.current = activeFile;
  }, [activeFile]);

  const isDirty = Boolean(activeFile && !mediaPreview && codeContent !== savedContent);
  const lineCount = useMemo(() => Math.max(1, codeContent.split('\n').length), [codeContent]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3200);
  }, []);

  const loadFileContent = useCallback(async (relPath: string) => {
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
        const content = data.content || '';
        setCodeContent(content);
        setSavedContent(content);
      } else if (data.base64) {
        setCodeContent('');
        setSavedContent('');
        setMediaPreview({ ext: data.ext || '.png', base64: data.base64 });
      } else {
        setCodeContent('');
        setSavedContent('');
        setMediaPreview(null);
        showToast(`Arquivo binário (${data.ext || '?'}) — use "Abrir no PC".`);
      }
    } catch {}
  }, [isUnbound, projectSlug, showToast]);

  const loadFiles = useCallback(async (autoOpen = false) => {
    if (isUnbound) {
      setFiles([]);
      setProjectDir('');
      return;
    }
    try {
      const res = await fetch(`/api/files?projectId=${encodeURIComponent(projectSlug)}`);
      const data = await res.json();
      if (data.success && Array.isArray(data.files)) {
        setFiles(data.files);
        setProjectDir(data.projectDir || '');
        if (autoOpen && data.files.length > 0) {
          const defaultF =
            data.files.find((f: any) => f.isText && (f.relPath.includes('src/') || f.relPath.includes('index.html') || f.name === 'README.md')) ||
            data.files.find((f: any) => f.isText);
          if (defaultF) {
            const topDir = defaultF.relPath.includes('/') ? defaultF.relPath.split('/')[0] : '';
            if (topDir) setExpandedDirs(prev => ({ ...prev, [topDir]: true }));
            await loadFileContent(defaultF.relPath);
          }
        }
      }
    } catch {}
  }, [isUnbound, projectSlug, loadFileContent]);

  const loadPreviewHtml = useCallback(async () => {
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
  }, [isUnbound, projectSlug, activeProject]);

  const handleTurnComplete = useCallback(async () => {
    await loadFiles(false);
    if (activeFileRef.current) await loadFileContent(activeFileRef.current);
    await loadPreviewHtml();
  }, [loadFiles, loadFileContent, loadPreviewHtml]);

  const {
    messages,
    isThinking,
    liveSteps,
    pendingApproval,
    sendMessage,
    stop,
    respondApproval,
    markLastGold
  } = useStudioChat({
    projectId: projectSlug,
    sessionId: sessionKey,
    greetingSender: 'V0id Architect',
    greeting: `IDE pronta para **${activeProject}** (\`${projectSlug}\`). Use a árvore à esquerda, o terminal integrado, diffs/rollback ou peça edições com \`@arquivo\` ao agente.`,
    onTurnComplete: handleTurnComplete
  });

  useEffect(() => {
    setActiveFile('');
    setCodeContent('');
    setSavedContent('');
    setMediaPreview(null);
    setFileSearch('');
    setExpandedDirs({});
    loadFiles(true);
    loadPreviewHtml();
  }, [projectSlug, loadFiles, loadPreviewHtml]);

  useEffect(() => {
    if (chatScrollRef.current) chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
  }, [messages, isThinking, liveSteps, pendingApproval]);

  const filteredFiles = useMemo(() => {
    if (!fileSearch.trim()) return files;
    const q = fileSearch.toLowerCase();
    return files.filter(f => f.relPath.toLowerCase().includes(q));
  }, [files, fileSearch]);

  const fileTree = useMemo(() => buildFileTree(filteredFiles), [filteredFiles]);

  const handleSelectFile = async (relPath: string) => {
    if (isDirty && !confirm(`Há alterações não salvas em "${activeFile}". Descartar e abrir "${relPath}"?`)) {
      return;
    }
    await loadFileContent(relPath);
    setCenterTab('editor');
  };

  const handleNewFile = async () => {
    if (isUnbound) { showToast('Selecione um projeto com pasta antes de criar arquivos.'); return; }
    const filename = prompt('Caminho relativo do novo arquivo (ex: src/main.ts ou output/index.html):');
    if (!filename || !filename.trim()) return;
    try {
      const clean = filename.trim().replace(/\\/g, '/').replace(/^\/+/, '');
      const res = await fetch(`/api/files?projectId=${encodeURIComponent(projectSlug)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relPath: clean, content: `// ${clean}\n` })
      });
      const data = await res.json();
      if (data.success) {
        showToast(`Arquivo [${clean}] criado!`);
        await loadFiles(false);
        await loadFileContent(clean);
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
        if (activeFile === relPath) {
          setActiveFile('');
          setCodeContent('');
          setSavedContent('');
          setMediaPreview(null);
        }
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
        setSavedContent(codeContent);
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

  const handleOpenFolder = async () => {
    if (isUnbound) return;
    try {
      const res = await fetch('/api/projects?action=open_folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: projectSlug })
      });
      const data = await res.json();
      if (!data.success) showToast(data.message || data.error || 'Pasta indisponível');
    } catch {}
  };

  const handleRunInBrowser = async () => {
    if (isUnbound) return;
    try {
      const res = await fetch('/api/projects?action=run_app', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: projectSlug })
      });
      const data = await res.json();
      showToast(data.message || data.error || 'App aberto.');
    } catch {}
  };

  const handleRollbackSnapshot = async (snapshotId: string) => {
    try {
      const res = await fetch('/api/projects?action=rollback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ snapshotId })
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message || 'Snapshot revertido!');
        await handleTurnComplete();
      } else {
        showToast(`Erro no rollback: ${data.error}`);
      }
    } catch { showToast('Falha ao reverter snapshot.'); }
  };

  const handleSend = async (customText?: string) => {
    const raw = (customText ?? inputVal).trim();
    if (!raw || isThinking) return;
    if (customText === undefined) setInputVal('');
    const prompt = planMode && !raw.startsWith('/plan') ? `/plan ${raw}` : raw;
    await sendMessage(prompt);
  };

  const handleQuickFileAction = (instruction: string) => {
    if (!activeFile) {
      showToast('Abra um arquivo primeiro para rodar ações rápidas.');
      return;
    }
    handleSend(`${instruction} @${activeFile}`);
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      handleSaveFile();
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const updated = codeContent.slice(0, start) + '  ' + codeContent.slice(end);
      setCodeContent(updated);
      requestAnimationFrame(() => {
        el.selectionStart = el.selectionEnd = start + 2;
      });
    }
  };

  const handleCopyCode = (code: string) => {
    navigator.clipboard?.writeText(code).catch(() => {});
    showToast('Código copiado para a área de transferência!');
  };

  const renderTree = (nodes: TreeNode[], depth = 0): React.ReactNode => {
    return nodes.map(node => {
      if (node.isDir) {
        const isOpen = Boolean(fileSearch.trim()) || Boolean(expandedDirs[node.path]);
        return (
          <div key={node.path}>
            <button
              type="button"
              onClick={() => setExpandedDirs(prev => ({ ...prev, [node.path]: !isOpen }))}
              style={{ paddingLeft: `${depth * 12 + 6}px` }}
              className="w-full py-1 pr-2 rounded-lg text-left text-[11px] font-mono text-gray-300 hover:bg-[#10101c] flex items-center gap-1.5 cursor-pointer"
            >
              <span className="text-[9px] text-gray-500 w-3">{isOpen ? '▾' : '▸'}</span>
              <span>📁</span>
              <span className="truncate">{node.name}</span>
            </button>
            {isOpen && <div>{renderTree(node.children, depth + 1)}</div>}
          </div>
        );
      }

      const f = node.file!;
      const selected = activeFile === f.relPath;
      return (
        <div
          key={f.relPath}
          onClick={() => handleSelectFile(f.relPath)}
          style={{ paddingLeft: `${depth * 12 + 12}px` }}
          className={`py-1.5 pr-2 rounded-lg text-xs flex items-center justify-between cursor-pointer transition group ${
            selected
              ? 'bg-indigo-950/60 text-white border border-indigo-500/40'
              : 'text-gray-400 hover:bg-[#10101c] hover:text-gray-200'
          }`}
        >
          <div className="flex items-center gap-1.5 truncate flex-1 mr-1">
            <span className="text-[11px]">{f.isText ? '📜' : f.isMedia ? '🖼️' : '📄'}</span>
            <span className="truncate font-mono text-[11px]">{node.name}</span>
            {selected && isDirty && <span className="text-amber-400 text-[10px]" title="Não salvo">●</span>}
          </div>
          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100">
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                setInputVal(prev => `${prev ? prev + ' ' : ''}@${f.relPath} `);
              }}
              title="Mencionar no chat"
              className="text-[10px] text-indigo-300 hover:text-white px-1 cursor-pointer"
            >
              @
            </button>
            <button
              type="button"
              onClick={e => handleDeleteFile(f.relPath, e)}
              title={`Excluir ${f.name}`}
              className="text-gray-500 hover:text-rose-400 text-[10px] px-1 cursor-pointer"
            >
              🗑️
            </button>
          </div>
        </div>
      );
    });
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[#050509]">
      {toastMsg && (
        <div className="fixed top-4 right-4 z-50 bg-indigo-600 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-2xl border border-indigo-400/40 animate-fade-in">
          {toastMsg}
        </div>
      )}

      {/* Header */}
      <div className="h-12 border-b border-[#1c1c2a] px-4 flex items-center justify-between bg-[#080810] flex-shrink-0 gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-sm font-bold text-white shrink-0">💻 {studioName}</span>
          <span className="text-[10px] bg-emerald-950 text-emerald-300 border border-emerald-800 px-2 py-0.5 rounded font-mono shrink-0">
            {activeProject}
          </span>
          {activeFile && (
            <span className="text-xs text-gray-400 font-mono truncate">
              / {activeFile} {isDirty && <span className="text-amber-400">●</span>}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="bg-[#12121e] p-1 rounded-xl border border-[#202034] flex gap-1">
            <button
              type="button"
              onClick={() => setCenterTab('editor')}
              className={`text-xs px-2.5 py-1 rounded-lg font-semibold transition cursor-pointer ${
                centerTab === 'editor' ? 'bg-indigo-600 text-white' : 'text-gray-400 hover:text-white'
              }`}
            >
              📝 Editor
            </button>
            <button
              type="button"
              onClick={() => setCenterTab('preview')}
              className={`text-xs px-2.5 py-1 rounded-lg font-semibold transition cursor-pointer ${
                centerTab === 'preview' ? 'bg-emerald-600 text-white' : 'text-gray-400 hover:text-white'
              }`}
            >
              ▶️ Preview
            </button>
          </div>

          <button
            type="button"
            onClick={() => setTerminalOpen(v => !v)}
            disabled={isUnbound}
            className={`text-xs px-2.5 py-1.5 rounded-xl border transition cursor-pointer disabled:opacity-40 ${
              terminalOpen
                ? 'bg-amber-950/60 border-amber-500/50 text-amber-300 font-semibold'
                : 'bg-[#141422] hover:bg-[#1e1e30] border-[#26263a] text-gray-300'
            }`}
          >
            💻 Terminal
          </button>

          <button
            type="button"
            onClick={() => setJulesOpen(true)}
            className="text-xs px-2.5 py-1.5 rounded-xl bg-indigo-950/60 hover:bg-indigo-900/70 border border-indigo-700/60 text-indigo-200 font-semibold transition cursor-pointer"
          >
            ☁️ Jules
          </button>

          <button
            type="button"
            onClick={() => setDiffModalOpen(true)}
            disabled={isUnbound}
            className="text-xs px-2.5 py-1.5 rounded-xl bg-[#141422] hover:bg-[#1e1e30] border border-[#26263a] text-gray-300 disabled:opacity-40 transition cursor-pointer"
          >
            🔀 Diffs
          </button>

          {centerTab === 'editor' && (
            <>
              <button
                type="button"
                onClick={handleSaveFile}
                disabled={isSaving || isUnbound || !activeFile || !!mediaPreview}
                className="text-xs bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-bold px-3 py-1.5 rounded-xl transition cursor-pointer"
              >
                💾 {isSaving ? 'Salvando...' : isDirty ? 'Salvar *' : 'Salvar'}
              </button>
              <button
                type="button"
                onClick={handleOpenLocal}
                disabled={isUnbound || !activeFile}
                title="Abrir arquivo no programa padrão do Windows"
                className="text-xs bg-[#181826] hover:bg-[#222236] disabled:opacity-40 text-gray-200 border border-[#2c2c40] px-2.5 py-1.5 rounded-xl transition cursor-pointer"
              >
                🖥️
              </button>
            </>
          )}
        </div>
      </div>

      {/* Corpo 3 Colunas */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        {/* Coluna 1: Árvore Hierárquica de Arquivos */}
        <div className="w-64 border-r border-[#181824] bg-[#07070d] p-3 flex flex-col overflow-hidden flex-shrink-0">
          <div className="flex items-center justify-between mb-2 pb-2 border-b border-[#181824]">
            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Arquivos ({files.length})</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={isUnbound}
                onClick={handleNewFile}
                className="text-[10px] bg-indigo-600/30 hover:bg-indigo-600/50 disabled:opacity-40 text-indigo-300 border border-indigo-500/40 px-1.5 py-0.5 rounded font-bold cursor-pointer"
              >
                + Novo
              </button>
              <button
                type="button"
                disabled={isUnbound}
                onClick={handleOpenFolder}
                className="text-xs text-gray-400 hover:text-white disabled:opacity-30 cursor-pointer"
                title="Abrir pasta no Explorer"
              >
                📂
              </button>
              <button
                type="button"
                onClick={() => loadFiles(false)}
                className="text-xs text-gray-400 hover:text-white cursor-pointer"
                title="Atualizar lista"
              >
                🔄
              </button>
            </div>
          </div>

          <input
            type="text"
            value={fileSearch}
            onChange={e => setFileSearch(e.target.value)}
            placeholder="Filtrar árvore..."
            className="w-full mb-2 bg-[#040409] border border-[#1e1e2d] focus:border-indigo-500/50 rounded-lg px-2 py-1 text-[11px] text-gray-200 outline-none font-mono"
          />

          <div className="space-y-0.5 flex-1 overflow-y-auto">
            {isUnbound ? (
              <p className="text-xs text-gray-500 p-3 text-center">Modo Geral sem pasta. Selecione um projeto no Launcher.</p>
            ) : fileTree.length === 0 ? (
              <p className="text-xs text-gray-500 p-3 text-center">Nenhum arquivo encontrado.</p>
            ) : (
              renderTree(fileTree)
            )}
          </div>
        </div>

        {/* Coluna 2: Editor/Preview + Terminal Drawer */}
        <div className="flex-1 flex flex-col overflow-hidden bg-[#040408] min-w-0">
          <div className="flex-1 flex flex-col overflow-hidden min-h-0">
            {centerTab === 'preview' ? (
              <div className="flex-1 flex flex-col overflow-hidden">
                <div className="h-9 border-b border-[#181826] bg-[#080812] px-3 flex items-center gap-2 shrink-0">
                  <input
                    type="text"
                    value={previewUrl}
                    onChange={e => setPreviewUrl(e.target.value)}
                    placeholder="Opcional: URL local (ex: http://localhost:5173) ou vazio para output/index.html"
                    className="flex-1 bg-[#040409] border border-[#1e1e2e] rounded-lg px-2.5 py-1 text-[11px] text-gray-200 font-mono outline-none"
                  />
                  <button type="button" onClick={loadPreviewHtml} className="text-[11px] bg-[#181826] hover:bg-[#222236] text-emerald-300 px-2.5 py-1 rounded-lg cursor-pointer">
                    🔄 Recarregar
                  </button>
                  <button type="button" onClick={handleRunInBrowser} disabled={isUnbound} className="text-[11px] bg-[#181826] hover:bg-[#222236] disabled:opacity-40 text-sky-300 px-2.5 py-1 rounded-lg cursor-pointer">
                    🌐 Navegador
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
                {/* Barra de contexto do arquivo + ações rápidas de IA */}
                <div className="h-8 border-b border-[#181826] bg-[#070710] px-3 flex items-center justify-between gap-2 text-[10px] font-mono text-gray-400 shrink-0">
                  <div className="flex items-center gap-2 truncate">
                    <span>{activeFile ? `📄 ${activeFile}` : 'Nenhum arquivo aberto'}</span>
                    {activeFile && !mediaPreview && (
                      <span className="text-gray-600">{lineCount} linhas</span>
                    )}
                    {isDirty && (
                      <button
                        type="button"
                        onClick={() => setCodeContent(savedContent)}
                        className="text-amber-400 hover:text-amber-200 underline cursor-pointer"
                      >
                        ↩ Descartar
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {activeFile && !mediaPreview && (
                      <>
                        <button type="button" disabled={isThinking} onClick={() => handleQuickFileAction('Revise este arquivo buscando bugs, falhas de segurança e melhorias objetivas em')} className="px-1.5 py-0.5 rounded bg-[#141424] hover:bg-indigo-950/60 text-indigo-300 border border-[#23233a] cursor-pointer disabled:opacity-40">
                          🔍 Revisar
                        </button>
                        <button type="button" disabled={isThinking} onClick={() => handleQuickFileAction('Refatore para ficar mais limpo e enxuto sem quebrar comportamento em')} className="px-1.5 py-0.5 rounded bg-[#141424] hover:bg-emerald-950/60 text-emerald-300 border border-[#23233a] cursor-pointer disabled:opacity-40">
                          ⚡ Refatorar
                        </button>
                        <button type="button" disabled={isThinking} onClick={() => handleQuickFileAction('Explique de forma concisa a arquitetura e o papel de')} className="px-1.5 py-0.5 rounded bg-[#141424] hover:bg-sky-950/60 text-sky-300 border border-[#23233a] cursor-pointer disabled:opacity-40">
                          📖 Explicar
                        </button>
                      </>
                    )}
                    <span className="text-gray-600 ml-1 hidden sm:inline">Ctrl+S</span>
                  </div>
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
                  <div className="flex-1 flex overflow-hidden bg-[#05050a]">
                    {/* Gutter de numeração de linhas sincronizado */}
                    <div
                      ref={gutterRef}
                      aria-hidden="true"
                      className="w-11 py-4 pr-2 bg-[#040408] border-r border-[#141422] text-right font-mono text-[11px] leading-relaxed text-gray-600 select-none overflow-hidden shrink-0"
                    >
                      {Array.from({ length: lineCount }, (_, i) => (
                        <div key={i}>{i + 1}</div>
                      ))}
                    </div>
                    <textarea
                      ref={editorRef}
                      value={codeContent}
                      onChange={e => setCodeContent(e.target.value)}
                      onKeyDown={handleEditorKeyDown}
                      onScroll={e => {
                        if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop;
                      }}
                      spellCheck={false}
                      className="flex-1 w-full h-full p-4 bg-[#05050a] text-gray-200 font-mono text-xs outline-none resize-none leading-relaxed whitespace-pre overflow-auto"
                      placeholder={isUnbound ? 'Selecione um projeto no Launcher para editar arquivos...' : 'Selecione um arquivo na árvore à esquerda...'}
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          <IntegratedTerminalDrawer
            isOpen={terminalOpen}
            onClose={() => setTerminalOpen(false)}
            projectId={projectSlug}
            projectName={activeProject}
            projectPath={projectDir}
          />
        </div>

        {/* Coluna 3: Agente Construtor (SSE Streaming + Approval Gate + Histórico) */}
        <div className="w-80 lg:w-96 border-l border-[#181824] bg-[#07070d] flex flex-col overflow-hidden flex-shrink-0">
          <div className="p-3 border-b border-[#181824] flex items-center justify-between bg-[#0a0a12]">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-indigo-300">🤖 Agente Construtor</span>
              <span className="text-[9px] text-emerald-400 bg-emerald-950/60 border border-emerald-800/50 px-1.5 py-0.5 rounded font-mono">
                SSE Live
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPlanMode(v => !v)}
                title="Modo /plan (somente leitura: planeja sem editar arquivos)"
                className={`text-[10px] px-2 py-0.5 rounded-lg border font-mono cursor-pointer transition ${
                  planMode
                    ? 'bg-sky-950/70 border-sky-500/60 text-sky-300 font-bold'
                    : 'bg-[#121220] border-[#242438] text-gray-400 hover:text-white'
                }`}
              >
                {planMode ? '📋 /plan ON' : '/plan'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const ok = await markLastGold();
                  showToast(ok ? '⭐ Resposta marcada como [APPROVED_GOLD] no SOUL.md!' : 'Nenhuma resposta salva para marcar.');
                }}
                title="Aprovar última resposta como [APPROVED_GOLD]"
                className="text-[10px] px-2 py-0.5 rounded-lg bg-[#121220] hover:bg-amber-950/60 border border-[#242438] hover:border-amber-500/50 text-amber-300 cursor-pointer"
              >
                ⭐
              </button>
            </div>
          </div>

          <div ref={chatScrollRef} className="flex-1 overflow-y-auto p-3 space-y-3">
            {messages.map((m, idx) => (
              <div key={idx} className={`flex flex-col ${m.sender === 'Você' ? 'items-end' : 'items-start'}`}>
                <div className="flex items-center gap-1.5 mb-0.5">
                  <span className="text-[9px] text-gray-500">{m.sender}</span>
                  {m.isGold && <span className="text-[9px] text-amber-400 font-bold">★ GOLD</span>}
                </div>
                <div
                  className={`p-2.5 rounded-xl text-xs leading-relaxed max-w-full overflow-x-auto ${
                    m.sender === 'Você'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-[#10101a] border border-[#1e1e2d] text-gray-200'
                  }`}
                >
                  {m.sender === 'Você' ? (
                    <span className="whitespace-pre-wrap">{m.text}</span>
                  ) : (
                    <MarkdownRenderer content={m.text || (isThinking ? '...' : '')} onCopyCode={handleCopyCode} />
                  )}
                </div>
              </div>
            ))}

            {/* Passos de ferramentas ao vivo */}
            {isThinking && liveSteps.length > 0 && (
              <div className="space-y-1 bg-[#0b0b16] border border-[#1d1d30] rounded-xl p-2">
                {liveSteps.slice(-6).map((s, i) => (
                  <div key={i} className="flex items-center gap-1.5 text-[10px] font-mono text-gray-300 truncate">
                    <span>{s.status === 'running' ? '⚙️' : s.status === 'error' ? '❌' : '✅'}</span>
                    <span className="text-indigo-300">{s.tool}</span>
                    {s.args?.filePath && <span className="text-gray-500 truncate">{s.args.filePath}</span>}
                    {s.args?.command && <span className="text-amber-300/80 truncate">{s.args.command}</span>}
                  </div>
                ))}
              </div>
            )}

            {/* Approval Gate interativo ao vivo */}
            {pendingApproval && (
              <div className="p-3 rounded-xl bg-amber-950/50 border border-amber-500/50 space-y-2">
                <div className="text-[11px] font-bold text-amber-300">⚠️ Autorização necessária ({pendingApproval.tool})</div>
                <div className="text-[10px] text-amber-100/90">{pendingApproval.reason}</div>
                <pre className="text-[10px] font-mono bg-black/50 text-amber-200 p-2 rounded-lg overflow-x-auto">{pendingApproval.command}</pre>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => respondApproval(pendingApproval.approvalId, true)}
                    className="flex-1 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] cursor-pointer"
                  >
                    Autorizar
                  </button>
                  <button
                    type="button"
                    onClick={() => respondApproval(pendingApproval.approvalId, false)}
                    className="flex-1 py-1 rounded-lg bg-rose-700 hover:bg-rose-600 text-white font-bold text-[11px] cursor-pointer"
                  >
                    Recusar
                  </button>
                </div>
              </div>
            )}

            {isThinking && liveSteps.length === 0 && !pendingApproval && (
              <div className="text-[10px] text-indigo-400 animate-pulse">Pensando e inspecionando o projeto...</div>
            )}
          </div>

          <div className="p-2.5 border-t border-[#181824] bg-[#090910]">
            <div className="flex gap-2 bg-[#12121c] border border-[#222234] rounded-xl px-2.5 py-1.5 focus-within:border-indigo-500">
              <input
                type="text"
                value={inputVal}
                onChange={e => setInputVal(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleSend()}
                placeholder={planMode ? 'Descreva o que planejar (somente leitura)...' : 'Peça alterações de código (use @arquivo)...'}
                className="flex-1 bg-transparent text-xs text-gray-100 outline-none"
              />
              {isThinking ? (
                <button
                  type="button"
                  onClick={stop}
                  className="bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold px-2.5 py-1 rounded-lg cursor-pointer"
                >
                  ⏹
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleSend()}
                  className="bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold px-2.5 py-1 rounded-lg cursor-pointer"
                >
                  ↵
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <VisualDiffModal
        isOpen={diffModalOpen}
        onClose={() => setDiffModalOpen(false)}
        projectId={projectSlug}
        projectName={activeProject}
        onRollback={handleRollbackSnapshot}
      />

      <JulesDrawer
        open={julesOpen}
        onClose={() => setJulesOpen(false)}
        activeProject={activeProject}
        projectId={projectSlug}
        initialPrompt={inputVal}
      />
    </div>
  );
}
