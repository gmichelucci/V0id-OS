import React, { useEffect, useMemo, useState } from 'react';

export interface RepoFileItem {
  name: string;
  relPath: string;
  size: number;
  isText?: boolean;
  isMedia?: boolean;
  ext?: string;
}

interface TreeNode {
  name: string;
  path: string;
  isDir: boolean;
  file?: RepoFileItem;
  children: TreeNode[];
}

interface PreviewState {
  relPath: string;
  isText: boolean;
  content?: string;
  base64?: string;
  ext?: string;
  loading?: boolean;
  error?: string;
}

interface ProjectFileTreeProps {
  projectId: string;
  projectName: string;
  folderPath?: string;
  files: RepoFileItem[];
  loading: boolean;
  onRefresh: () => void;
  onAddMention: (relPath: string) => void;
  onOpenExternal: (relPath: string) => void;
  onOpenFolderInExplorer: () => void;
  onOpenFolderPicker: () => void;
  onClose: () => void;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function buildTree(files: RepoFileItem[]): TreeNode[] {
  const root: TreeNode[] = [];
  const dirMap = new Map<string, TreeNode>();

  for (const file of files) {
    const parts = file.relPath.split('/').filter(Boolean);
    let currentChildren = root;
    let accumPath = '';

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      accumPath = accumPath ? `${accumPath}/${part}` : part;
      const isLeaf = i === parts.length - 1;

      if (isLeaf) {
        currentChildren.push({
          name: part,
          path: accumPath,
          isDir: false,
          file,
          children: []
        });
      } else {
        let dirNode = dirMap.get(accumPath);
        if (!dirNode) {
          dirNode = { name: part, path: accumPath, isDir: true, children: [] };
          dirMap.set(accumPath, dirNode);
          currentChildren.push(dirNode);
        }
        currentChildren = dirNode.children;
      }
    }
  }

  const sortNodes = (nodes: TreeNode[]) => {
    nodes.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const n of nodes) {
      if (n.isDir) sortNodes(n.children);
    }
  };
  sortNodes(root);
  return root;
}

export default function ProjectFileTree({
  projectId,
  projectName,
  folderPath,
  files,
  loading,
  onRefresh,
  onAddMention,
  onOpenExternal,
  onOpenFolderInExplorer,
  onOpenFolderPicker,
  onClose
}: ProjectFileTreeProps) {
  const [search, setSearch] = useState('');
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});
  const [preview, setPreview] = useState<PreviewState | null>(null);

  // Reseta busca, árvore expandida e prévia ao trocar de projeto (evita stale state)
  useEffect(() => {
    setSearch('');
    setExpandedDirs({});
    setPreview(null);
  }, [projectId]);

  const normalizedQuery = search.trim().toLowerCase();

  const filteredFiles = useMemo(() => {
    if (!normalizedQuery) return files;
    return files.filter(
      f => f.name.toLowerCase().includes(normalizedQuery) || f.relPath.toLowerCase().includes(normalizedQuery)
    );
  }, [files, normalizedQuery]);

  const tree = useMemo(() => buildTree(filteredFiles), [filteredFiles]);

  const toggleDir = (dirPath: string) => {
    setExpandedDirs(prev => ({ ...prev, [dirPath]: !prev[dirPath] }));
  };

  const openPreview = async (file: RepoFileItem) => {
    setPreview({ relPath: file.relPath, isText: !!file.isText, loading: true });
    try {
      const res = await fetch(`/api/files?projectId=${encodeURIComponent(projectId)}&file=${encodeURIComponent(file.relPath)}`);
      const data = await res.json();
      if (!data.success) {
        setPreview({ relPath: file.relPath, isText: true, error: data.error || 'Falha ao carregar pré-visualização.' });
        return;
      }
      setPreview({
        relPath: file.relPath,
        isText: !!data.isText,
        content: data.content,
        base64: data.base64,
        ext: data.ext
      });
    } catch (err: any) {
      setPreview({ relPath: file.relPath, isText: true, error: err.message });
    }
  };

  const renderNodes = (nodes: TreeNode[], depth = 0): React.ReactNode => {
    return nodes.map(node => {
      const padLeft = 8 + depth * 12;
      if (node.isDir) {
        const isOpen = !!normalizedQuery || !!expandedDirs[node.path];
        return (
          <div key={node.path}>
            <button
              type="button"
              onClick={() => toggleDir(node.path)}
              style={{ paddingLeft: `${padLeft}px` }}
              className="w-full py-1 pr-2 text-left text-xs text-gray-300 hover:text-white hover:bg-white/[0.04] rounded-md flex items-center gap-1.5 transition cursor-pointer"
            >
              <span className="text-[10px] text-gray-500 w-3 text-center">{isOpen ? '▾' : '▸'}</span>
              <span className="text-[11px]">{isOpen ? '📂' : '📁'}</span>
              <span className="truncate font-medium">{node.name}</span>
            </button>
            {isOpen && <div>{renderNodes(node.children, depth + 1)}</div>}
          </div>
        );
      }

      const file = node.file!;
      const isSelected = preview?.relPath === file.relPath;

      return (
        <div
          key={file.relPath}
          style={{ paddingLeft: `${padLeft + 10}px` }}
          onClick={() => openPreview(file)}
          className={`group py-1 pr-2 rounded-md text-xs flex items-center justify-between cursor-pointer transition ${
            isSelected
              ? 'bg-amber-500/15 text-amber-200 border border-amber-500/30'
              : 'text-gray-400 hover:text-gray-100 hover:bg-white/[0.04] border border-transparent'
          }`}
          title={`${file.relPath} (${formatSize(file.size)})`}
        >
          <div className="flex items-center gap-1.5 truncate min-w-0">
            <span className="text-[11px] shrink-0">{file.isMedia ? '🖼️' : '📄'}</span>
            <span className="truncate font-mono text-[11px]">{node.name}</span>
          </div>
          <div
            className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition shrink-0 ml-1"
            onClick={e => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => onAddMention(file.relPath)}
              title={`Adicionar @${file.relPath} ao chat`}
              className="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] hover:bg-amber-500/30 text-amber-300 font-mono cursor-pointer"
            >
              +@
            </button>
            <button
              type="button"
              onClick={() => onOpenExternal(file.relPath)}
              title="Abrir no programa padrão do Windows"
              className="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] hover:bg-white/[0.15] text-gray-300 cursor-pointer"
            >
              ↗
            </button>
          </div>
        </div>
      );
    });
  };

  return (
    <aside className="fixed inset-y-0 right-0 z-40 shadow-2xl xl:static xl:z-auto xl:shadow-none w-72 sm:w-80 xl:w-72 border-l border-white/[0.08] bg-[#0d0d13] flex flex-col flex-shrink-0 h-full overflow-hidden">
      {/* Cabeçalho */}
      <div className="h-12 px-3.5 border-b border-white/[0.08] flex items-center justify-between flex-shrink-0">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-gray-100 truncate flex items-center gap-1.5">
            <span>📁</span>
            <span className="truncate">{projectId === 'global' ? 'Arquivos do Projeto' : projectName}</span>
          </div>
          {folderPath && (
            <div className="text-[10px] text-gray-500 font-mono truncate">{folderPath}</div>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {projectId !== 'global' && (
            <button
              type="button"
              onClick={onRefresh}
              title="Recarregar árvore"
              className="p-1.5 text-gray-400 hover:text-white hover:bg-white/[0.06] rounded-lg text-xs cursor-pointer"
            >
              ↻
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            title="Fechar painel"
            className="p-1.5 text-gray-400 hover:text-white hover:bg-white/[0.06] rounded-lg text-xs cursor-pointer"
          >
            ✕
          </button>
        </div>
      </div>

      {/* Empty State no Chat Normal */}
      {projectId === 'global' ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3">
          <div className="w-11 h-11 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-xl">
            📂
          </div>
          <div className="space-y-1">
            <p className="text-xs font-semibold text-gray-200">Nenhuma pasta vinculada</p>
            <p className="text-[11px] text-gray-500 leading-relaxed">
              Este é um chat normal sem projeto. Abra uma pasta do computador para navegar nos arquivos e mencioná-los com <code className="text-amber-300">@</code>.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenFolderPicker}
            className="px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-xs font-semibold transition cursor-pointer"
          >
            📂 Abrir Pasta do Computador
          </button>
        </div>
      ) : (
        <>
          {/* Busca */}
          <div className="p-2.5 border-b border-white/[0.06] flex-shrink-0">
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Filtrar arquivos (@)..."
              className="w-full bg-[#14141c] border border-white/[0.08] focus:border-amber-500/50 rounded-lg px-2.5 py-1.5 text-xs text-gray-200 placeholder-gray-500 outline-none font-mono"
            />
          </div>

          {/* Árvore */}
          <div className="flex-1 overflow-y-auto p-2 space-y-0.5 min-h-0">
            {loading && (
              <div className="text-xs text-gray-500 text-center py-6">Lendo arquivos do disco...</div>
            )}
            {!loading && filteredFiles.length === 0 && (
              <div className="text-xs text-gray-500 text-center py-6">
                {search ? 'Nenhum arquivo corresponde ao filtro.' : 'Pasta vazia.'}
              </div>
            )}
            {!loading && renderNodes(tree)}
          </div>

          {/* Pré-visualizador Inline */}
          {preview && (
            <div className="h-56 border-t border-white/[0.08] bg-[#09090e] flex flex-col flex-shrink-0">
              <div className="px-3 py-1.5 border-b border-white/[0.06] flex items-center justify-between text-[11px] bg-[#111118]">
                <span className="font-mono text-gray-300 truncate">{preview.relPath}</span>
                <div className="flex items-center gap-1 shrink-0 ml-2">
                  <button
                    type="button"
                    onClick={() => onAddMention(preview.relPath)}
                    className="text-[10px] px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 font-mono font-semibold cursor-pointer"
                  >
                    +@ Chat
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreview(null)}
                    className="text-gray-500 hover:text-white px-1 cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div className="flex-1 overflow-auto p-2.5">
                {preview.loading && <div className="text-[11px] text-gray-500">Carregando...</div>}
                {preview.error && <div className="text-[11px] text-rose-400">{preview.error}</div>}
                {!preview.loading && !preview.error && preview.isText && (
                  <pre className="text-[10px] leading-relaxed font-mono text-gray-300 whitespace-pre-wrap break-words">
                    {(preview.content || '').slice(0, 6000)}
                    {(preview.content?.length || 0) > 6000 ? '\n... [prévia limitada a 6000 caracteres]' : ''}
                  </pre>
                )}
                {!preview.loading && !preview.error && !preview.isText && preview.base64 && ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'].includes((preview.ext || '').toLowerCase()) && (
                  <img
                    src={`data:image/${preview.ext === '.svg' ? 'svg+xml' : (preview.ext || '.png').replace('.', '')};base64,${preview.base64}`}
                    alt={preview.relPath}
                    className="max-h-full max-w-full rounded border border-white/[0.08] mx-auto object-contain"
                  />
                )}
                {!preview.loading && !preview.error && !preview.isText && (!preview.base64 || !['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'].includes((preview.ext || '').toLowerCase())) && (
                  <div className="text-[11px] text-gray-500">
                    {preview.base64 === null
                      ? `Arquivo binário ou grande demais (${preview.ext || 'binário'}) para prévia inline. Use ↗ para abrir no Windows.`
                      : `Arquivo binário (${preview.ext || 'desconhecido'}). Use ↗ para abrir no Windows.`}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Rodapé */}
          <div className="px-3 py-2 border-t border-white/[0.08] flex items-center justify-between text-[10px] text-gray-500 flex-shrink-0">
            <span className="font-mono">{files.length} arquivos</span>
            <div className="flex items-center gap-2">
              {folderPath && (
                <button
                  type="button"
                  onClick={onOpenFolderInExplorer}
                  className="text-gray-400 hover:text-amber-300 cursor-pointer"
                >
                  Explorer ↗
                </button>
              )}
              <button
                type="button"
                onClick={onOpenFolderPicker}
                className="text-amber-400 hover:text-amber-300 font-semibold cursor-pointer"
              >
                Trocar Pasta
              </button>
            </div>
          </div>
        </>
      )}
    </aside>
  );
}
