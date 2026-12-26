import React, { useState, useEffect, useRef } from 'react';
import MarkdownRenderer from '../MarkdownRenderer';
import BlackHoleIcon from '../icons/BlackHoleIcon';
import VisualDiffModal from '../VisualDiffModal';
import JulesDrawer from '../JulesDrawer';
import IntegratedTerminalDrawer from '../IntegratedTerminalDrawer';
import ProjectFileTree, { RepoFileItem } from '../ProjectFileTree';
import PluginsMcpAuditView from './PluginsMcpAuditView';
import AutomationsView from './AutomationsView';

interface AttachedFile {
  name: string;
  size: number;
  content: string;
  type: string;
}

interface ChatSession {
  id: string;
  project_id: string;
  title: string;
  updated_at?: string;
  created_at?: string;
}

interface MessageItem {
  id?: number;
  sender: string;
  text: string;
  time: string;
  isGold?: boolean;
  toolResults?: any[];
  specialists?: string[];
}

interface ProjectItem {
  id: string;
  name: string;
  description?: string;
  type?: string;
  sync_target?: string;
  folderPath?: string;
  folderExists?: boolean;
}

const DEFAULT_TOGGLES = {
  promptImprover: true,
  forceAgy: false,
  graphify: true,
  ponytail: true,
  rtkSlim: true,
  uncensoredMode: false,
  cavemanMode: false
};

const RULE_CARDS: Array<{ key: keyof typeof DEFAULT_TOGGLES; label: string; desc: string; tag: string }> = [
  { key: 'promptImprover', label: 'Prompt Improver (Gatekeeper)', desc: 'Classifica a complexidade da tarefa e roteia entre tier rápido ou elite.', tag: 'Core' },
  { key: 'ponytail', label: 'Modo Ponytail (Minimal Diff)', desc: 'Impõe a menor mudança completa que funciona, sem boilerplate nem abstração extra.', tag: 'Regra' },
  { key: 'graphify', label: 'Graphify AST & Símbolos (#)', desc: 'Resolve menções #simbolo no grafo AST do projeto ativo e injeta consciência arquitetural.', tag: 'AST' },
  { key: 'rtkSlim', label: 'RTK Output Slim', desc: 'Resume saídas técnicas longas para economizar janela de contexto.', tag: 'Tokens' },
  { key: 'cavemanMode', label: 'Modo Caveman', desc: 'Respostas cirúrgicas, diretas e sem rodeios para máxima economia de tokens.', tag: 'Estilo' },
  { key: 'uncensoredMode', label: 'Modo Sem Censura', desc: 'Roteia para modelos abertos e síntese artística sem recusas artificiais quando solicitado.', tag: 'Mídia' },
  { key: 'forceAgy', label: 'Forçar agy CLI', desc: 'Delega diretamente para o CLI local do Antigravity quando instalado no sistema.', tag: 'Ponte' }
];

const SLASH_COMMANDS = [
  { cmd: '/plan', desc: 'Planejar arquitetura antes de alterar arquivos', icon: '📋' },
  { cmd: '/git status', desc: 'Verificar status Git do projeto ativo', icon: '🌿' },
  { cmd: '/git diff', desc: 'Inspecionar alterações pendentes no Git', icon: '🔍' },
  { cmd: '/diff', desc: 'Abrir Inspetor Visual de Diffs & Snapshots', icon: '📝' },
  { cmd: '/terminal', desc: 'Abrir/fechar Terminal Integrado PowerShell', icon: '💻' },
  { cmd: '/rollback', desc: 'Reverter a última alteração gravada em disco', icon: '↩️' },
  { cmd: '/compact', desc: 'Compactar histórico com resumo executivo', icon: '📦' },
  { cmd: '/repo', desc: 'Mostrar pasta física e status do workspace', icon: '📁' },
  { cmd: '/mcp', desc: 'Abrir Gateway de Plugins & Servidores MCP', icon: '🔌' },
  { cmd: '/jules', desc: 'Delegar tarefa assíncrona / PR ao Google Jules', icon: '☁️' },
  { cmd: '/rea', desc: 'Ativar especialista REA (Ghidra/JADX/Binários)', icon: '🔬' },
  { cmd: '/godot', desc: 'Ativar especialista Godot 4.3 (GDScript/.tscn/headless)', icon: '🎮' },
  { cmd: '/blender', desc: 'Ativar especialista Blender 4.x (bpy/.blend/.glb)', icon: '🎨' },
  { cmd: '/goal', desc: 'Enviar tarefa longa para execução no Autopilot', icon: '🚀' }
];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatToolBadge(t: any): string {
  const toolName = t.tool || 'ferramenta';
  if (toolName === 'read_file') {
    const file = t.args?.filePath || t.args?.path || t.args?.file || 'arquivo';
    const lines = typeof t.result === 'string' ? t.result.split('\n').length : 0;
    return `${toolName} -> ${file} (${lines} linhas)`;
  }
  if (toolName === 'write_file') return `${toolName} -> ${t.args?.filePath || t.args?.path || 'arquivo'}`;
  if (toolName === 'apply_diff') return `${toolName} -> ${t.args?.filePath || t.args?.path || 'arquivo'}`;
  if (toolName === 'search_code') return `${toolName} -> "${t.args?.query || ''}"`;
  if (toolName === 'find_files') return `${toolName} -> "${t.args?.pattern || '*'}"`;
  if (toolName === 'run_command') return `${toolName} -> ${t.args?.command || t.args?.cmd || 'comando'}`;
  if (toolName === 'command_status') return `${toolName} -> ${t.args?.id || 'processos'} (${t.args?.action || 'status'})`;
  if (toolName === 'list_dir') return `${toolName} -> ${t.args?.dirPath || '.'}`;
  if (toolName === 'browser') return `${toolName} -> ${t.args?.url || ''} (${t.args?.action || 'screenshot'})`;
  if (toolName === 'view_image') return `${toolName} -> ${t.args?.filePath || 'imagem'}`;
  if (toolName === 'web_search') return `${toolName} -> "${t.args?.query || ''}"`;
  if (toolName === 'fetch_web') return `${toolName} -> ${t.args?.url || ''}`;
  if (toolName === 'graphify') return `${toolName} -> ${t.args?.action || 'query'}`;
  if (toolName === 'generate_image') return `${toolName} -> ${String(t.args?.prompt || 'imagem').slice(0, 42)}`;
  if (toolName === 'attach_image') return `visão -> ${t.args?.name || 'imagem'}`;
  if (toolName === 'attach_file') return `anexo -> ${t.args?.name || 'arquivo'} (${formatFileSize(t.args?.size || 0)})`;
  if (toolName === 'godot_studio') return `🎮 Godot -> ${t.args?.action || 'scan'}${t.args?.scriptPath || t.args?.scenePath ? ` (${t.args.scriptPath || t.args.scenePath})` : ''}`;
  if (toolName === 'blender_studio') return `🎨 Blender -> ${t.args?.action || 'status'}${t.args?.outputGlbName ? ` (${t.args.outputGlbName}.glb)` : ''}`;
  if (toolName.startsWith('mcp__')) {
    const parts = toolName.split('__');
    return `🔌 MCP ${parts[1] || 'srv'} -> ${parts.slice(2).join('_') || toolName}`;
  }
  return toolName;
}

export default function GlobalChatView({
  activeProject,
  projectId,
  onBackToLauncher
}: {
  activeProject: string;
  projectId?: string;
  onBackToLauncher?: () => void;
}) {
  const normalizedActive = activeProject && !activeProject.includes('(')
    ? activeProject.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
    : 'global';
  const initialSlug = projectId
    ? projectId.toLowerCase()
    : (normalizedActive === 'geral' ? 'global' : normalizedActive);

  const [activeView, setActiveView] = useState<'chat' | 'customizations' | 'automations'>('chat');
  const [customTab, setCustomTab] = useState<'rules' | 'plugins'>('rules');
  const [mcpSummary, setMcpSummary] = useState({ connectedServers: 0, liveMcpToolCount: 0 });
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [filesPanelOpen, setFilesPanelOpen] = useState(false);

  const [projectList, setProjectList] = useState<ProjectItem[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>(initialSlug);
  const [expandedProjects, setExpandedProjects] = useState<Record<string, boolean>>(() => ({
    v0id: true,
    ...(initialSlug !== 'global' ? { [initialSlug]: true } : {})
  }));

  const [allSessions, setAllSessions] = useState<ChatSession[]>([]);
  const [sessionId, setSessionId] = useState<string>('');
  const [chatMode, setChatMode] = useState<string>('local');
  const [localModels, setLocalModels] = useState<Array<{ id: string; label: string; engine: string; baseUrl: string; model: string; supportsVision?: boolean }>>([]);
  const [localEngines, setLocalEngines] = useState<Array<{ engine: string; baseUrl: string; online: boolean; count: number }>>([]);
  const [selectedLocalModelId, setSelectedLocalModelId] = useState<string>('');
  const [localCustomUrl, setLocalCustomUrl] = useState<string>('');
  const [localModelsLoading, setLocalModelsLoading] = useState<boolean>(false);
  const [localEngine, setLocalEngine] = useState<{
    runtimeInstalled: boolean;
    running: boolean;
    starting: boolean;
    backend: string;
    activeModel: string;
    models: Array<{ filename: string; name: string; sizeGB: number }>;
  }>({ runtimeInstalled: false, running: false, starting: false, backend: 'idle', activeModel: '', models: [] });
  const [localEngineBusy, setLocalEngineBusy] = useState(false);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [inputVal, setInputVal] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Anexos & Drag-and-Drop
  const [attachments, setAttachments] = useState<AttachedFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  // Modal Abrir Pasta / Vincular Projeto
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [linkPathInput, setLinkPathInput] = useState('');
  const [linkNameInput, setLinkNameInput] = useState('');
  const [nameManuallyEdited, setNameManuallyEdited] = useState(false);
  const [quickPaths, setQuickPaths] = useState<Array<{ name: string; path: string }>>([]);
  const [isBrowsingFolder, setIsBrowsingFolder] = useState(false);
  const [exploredDir, setExploredDir] = useState<{
    currentPath: string;
    parentPath: string | null;
    name: string;
    isRepo: boolean;
    folders: Array<{ name: string; path: string }>;
    files: Array<{ name: string; path: string; size: number; ext: string }>;
  } | null>(null);
  const [isExploring, setIsExploring] = useState(false);

  // Árvore de Arquivos do Projeto
  const [repoFiles, setRepoFiles] = useState<RepoFileItem[]>([]);
  const [repoFilesLoading, setRepoFilesLoading] = useState(false);

  // Popovers @arquivo, #simbolo, /comando
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionSuggestions, setMentionSuggestions] = useState<Array<{ name: string; relativePath: string; isDir: boolean }>>([]);
  const [mentionIndex, setMentionIndex] = useState(0);

  const [symbolQuery, setSymbolQuery] = useState<string | null>(null);
  const [symbolSuggestions, setSymbolSuggestions] = useState<Array<{ label: string; file: string; line?: string; kind?: string }>>([]);
  const [symbolIndex, setSymbolIndex] = useState(0);

  const [slashQuery, setSlashQuery] = useState<string | null>(null);
  const [slashSuggestions, setSlashSuggestions] = useState<Array<{ cmd: string; desc: string; icon: string }>>([]);
  const [slashIndex, setSlashIndex] = useState(0);

  // Diffs, Terminal, Jules & Live Tools
  const [diffModalOpen, setDiffModalOpen] = useState(false);
  const [julesOpen, setJulesOpen] = useState(false);
  const [hibernations, setHibernations] = useState<Array<{ provider: string; hibernating_until?: number }>>([]);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [liveToolSteps, setLiveToolSteps] = useState<Array<{
    tool: string;
    args: any;
    status: 'running' | 'done' | 'error';
    result?: any;
    error?: string;
  }>>([]);
  const [pendingApproval, setPendingApproval] = useState<{
    approvalId: string;
    tool: string;
    command: string;
    reason: string;
  } | null>(null);

  // Toggles / Regras persistidos
  const [toggles, setToggles] = useState(DEFAULT_TOGGLES);

  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const projectSlug = selectedProjectId || 'global';
  const currentProjectObj = projectList.find(p => p.id === selectedProjectId) || {
    id: selectedProjectId,
    name: selectedProjectId === 'global' ? 'Chat Normal' : selectedProjectId === 'v0id' ? 'V0id OS' : selectedProjectId,
    folderPath: ''
  };

  const activeSessionObj = allSessions.find(s => s.id === sessionId);
  const normalChats = allSessions.filter(s => (s.project_id || 'global').toLowerCase() === 'global');
  const workspaceProjects = projectList.filter(p => p.id !== 'global');
  const sessionsByProject: Record<string, ChatSession[]> = {};
  for (const s of allSessions) {
    const pid = (s.project_id || 'global').toLowerCase();
    if (!sessionsByProject[pid]) sessionsByProject[pid] = [];
    sessionsByProject[pid].push(s);
  }

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3200);
  };

  const copyToClipboard = (text: string, label = 'Copiado!') => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text).then(() => showToast(label)).catch(() => {});
    }
  };

  const exploreDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadLocalEngineStatus = async () => {
    try {
      const r = await fetch('/api/local-llm?action=status');
      const d = await r.json();
      if (d.success) {
        setLocalEngine({
          runtimeInstalled: Boolean(d.runtimeInstalled),
          running: Boolean(d.running),
          starting: Boolean(d.starting),
          backend: d.backend || 'idle',
          activeModel: d.activeModel || '',
          models: Array.isArray(d.models) ? d.models : []
        });
      }
    } catch {}
  };

  const handleToggleLocalEngine = async (modelFile?: string) => {
    setLocalEngineBusy(true);
    try {
      const action = localEngine.running ? 'stop' : 'start';
      const res = await fetch('/api/local-llm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, modelFile })
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message || (action === 'start' ? 'Motor local ligado!' : 'Motor local desligado!'));
      } else {
        showToast(`Erro IA Local: ${data.error}`);
      }
      await loadLocalEngineStatus();
      await loadLocalModels();
    } catch (e: any) {
      showToast(`Erro IA Local: ${e.message}`);
    } finally {
      setLocalEngineBusy(false);
    }
  };

  useEffect(() => {
    if (chatMode === 'local_ai' || activeView === 'customizations') {
      loadLocalEngineStatus();
    }
  }, [chatMode, activeView]);

  useEffect(() => {
    if (activeView !== 'chat') return;
    fetch('/api/mcp?action=status')
      .then(r => r.json())
      .then(d => {
        if (d.success && d.summary) {
          setMcpSummary({
            connectedServers: Number(d.summary.connectedServers || 0),
            liveMcpToolCount: Number(d.summary.liveMcpToolCount || 0)
          });
        }
      })
      .catch(() => {});
    fetch('/api/projects?action=omniroute_metrics')
      .then(r => r.json())
      .then(d => {
        if (d.success && Array.isArray(d.hibernations)) {
          setHibernations(d.hibernations);
        }
      })
      .catch(() => {});
  }, [activeView]);

  const handleWakeProviders = async () => {
    try {
      const res = await fetch('/api/system?action=clear_hibernations', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        setHibernations([]);
        showToast('Provedores em cooldown reativados!');
      }
    } catch {}
  };
  const lastUserAttachmentsRef = useRef<AttachedFile[]>([]);

  const toggleSwitch = (key: keyof typeof DEFAULT_TOGGLES) => {
    setToggles(prev => {
      const updated = { ...prev, [key]: !prev[key] };
      if (typeof window !== 'undefined') {
        try { localStorage.setItem('v0id_chat_toggles', JSON.stringify(updated)); } catch {}
      }
      fetch('/api/system?action=rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rules: updated })
      }).catch(() => {});
      return updated;
    });
  };

  const loadProjects = async (): Promise<ProjectItem[]> => {
    try {
      const res = await fetch('/api/projects');
      const data = await res.json();
      if (data.success && Array.isArray(data.projects)) {
        setProjectList(data.projects);
        return data.projects;
      }
    } catch {}
    return [];
  };

  const loadAllSessions = async (): Promise<ChatSession[]> => {
    try {
      const res = await fetch('/api/chat?action=all_sessions');
      const data = await res.json();
      if (data.success && Array.isArray(data.sessions)) {
        setAllSessions(data.sessions);
        return data.sessions;
      }
    } catch {}
    return [];
  };

  const loadPersistedHistory = async (targetSession: string, targetSlug?: string) => {
    const slug = (targetSlug || projectSlug).toLowerCase();
    try {
      const res = await fetch(`/api/chat?project=${encodeURIComponent(slug)}&session_id=${encodeURIComponent(targetSession)}`);
      const data = await res.json();
      if (data.success && Array.isArray(data.messages) && data.messages.length > 0) {
        setMessages(data.messages.map((m: any) => ({
          id: m.id,
          sender: m.sender,
          text: m.text,
          time: m.created_at ? new Date(m.created_at).toLocaleTimeString() : 'Agora',
          isGold: !!m.is_gold,
          toolResults: m.tool_results
        })));
      } else {
        setMessages([]);
      }
    } catch {
      setMessages([]);
    }
  };

  const loadRepoFiles = async (projId: string) => {
    if (!projId || projId === 'global') {
      setRepoFiles([]);
      return;
    }
    setRepoFilesLoading(true);
    try {
      const res = await fetch(`/api/files?projectId=${encodeURIComponent(projId)}`);
      const data = await res.json();
      setRepoFiles(data.success && Array.isArray(data.files) ? data.files : []);
    } catch {
      setRepoFiles([]);
    } finally {
      setRepoFilesLoading(false);
    }
  };

  const loadLocalModels = async (customUrlOverride?: string) => {
    setLocalModelsLoading(true);
    try {
      const targetUrl = (customUrlOverride !== undefined ? customUrlOverride : localCustomUrl).trim();
      const qs = targetUrl ? `&url=${encodeURIComponent(targetUrl)}` : '';
      const res = await fetch(`/api/projects?action=local_models${qs}`);
      const data = await res.json();
      if (data.success) {
        const list = Array.isArray(data.models) ? data.models : [];
        setLocalModels(list);
        setLocalEngines(Array.isArray(data.engines) ? data.engines : []);
        setSelectedLocalModelId(prev => {
          if (prev && list.some((m: any) => m.id === prev)) return prev;
          const saved = typeof window !== 'undefined' ? localStorage.getItem('v0id_local_model') : null;
          if (saved && list.some((m: any) => m.id === saved)) return saved;
          return list[0]?.id || '';
        });
      }
    } catch {} finally {
      setLocalModelsLoading(false);
    }
  };

  // Inicialização única no cliente (sem conflitos de SSR ou troca automática ao clicar em sessão)
  useEffect(() => {
    let savedLocalUrl = '';
    if (typeof window !== 'undefined') {
      try {
        const rawToggles = localStorage.getItem('v0id_chat_toggles');
        if (rawToggles) setToggles(prev => ({ ...prev, ...JSON.parse(rawToggles) }));
        savedLocalUrl = localStorage.getItem('v0id_local_url') || '';
        if (savedLocalUrl) setLocalCustomUrl(savedLocalUrl);
        const savedMode = localStorage.getItem('v0id_chat_mode');
        if (savedMode && savedMode !== 'nuvem') setChatMode(savedMode);
      } catch {}
    }

    const init = async () => {
      // Sincroniza regras reais do SQLite (unificadas com Regras do Sistema & SOUL.md)
      try {
        const rRes = await fetch('/api/system?action=rules');
        const rData = await rRes.json();
        if (rData.success && rData.rules) {
          setToggles(prev => ({ ...prev, ...rData.rules }));
        }
      } catch {}
      await loadProjects();
      loadLocalModels(savedLocalUrl);
      const all = await loadAllSessions();
      const savedProj = typeof window !== 'undefined' ? localStorage.getItem('v0id_last_selected_project') : null;
      const startProj = (projectId && projectId !== 'global') ? projectId : (savedProj || initialSlug || 'global');
      setSelectedProjectId(startProj);
      if (startProj !== 'global') {
        setExpandedProjects(prev => ({ ...prev, [startProj]: true }));
        loadRepoFiles(startProj);
      }

      const projSessions = all.filter(s => (s.project_id || 'global').toLowerCase() === startProj.toLowerCase());
      const savedSess = typeof window !== 'undefined' ? localStorage.getItem(`v0id_active_session_${startProj}`) : null;
      const chosen = (savedSess && projSessions.some(s => s.id === savedSess))
        ? savedSess
        : (projSessions[0]?.id || `session_${Date.now()}`);

      setSessionId(chosen);
      if (projSessions.some(s => s.id === chosen)) {
        await loadPersistedHistory(chosen, startProj);
      } else {
        setMessages([]);
      }
    };
    init();
  }, []);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [messages, isThinking, liveToolSteps, pendingApproval]);

  const selectSession = async (sess: ChatSession) => {
    const slug = (sess.project_id || 'global').toLowerCase();
    setSelectedProjectId(slug);
    setSessionId(sess.id);
    setActiveView('chat');
    setAttachments([]);
    if (typeof window !== 'undefined') {
      localStorage.setItem('v0id_last_selected_project', slug);
      localStorage.setItem(`v0id_active_session_${slug}`, sess.id);
    }
    if (slug !== 'global') {
      setExpandedProjects(prev => ({ ...prev, [slug]: true }));
      loadRepoFiles(slug);
    } else {
      setRepoFiles([]);
    }
    await loadPersistedHistory(sess.id, slug);
  };

  const startNewConversation = (targetProjId?: string) => {
    const proj = (targetProjId || projectSlug || 'global').toLowerCase();
    const newId = `session_${Date.now()}`;
    setSelectedProjectId(proj);
    setSessionId(newId);
    setActiveView('chat');
    setAttachments([]);
    setMessages([]);
    if (typeof window !== 'undefined') {
      localStorage.setItem('v0id_last_selected_project', proj);
      localStorage.setItem(`v0id_active_session_${proj}`, newId);
    }
    if (proj !== 'global') {
      setExpandedProjects(prev => ({ ...prev, [proj]: true }));
      loadRepoFiles(proj);
    } else {
      setRepoFiles([]);
    }
    setTimeout(() => textareaRef.current?.focus(), 40);
  };

  const openProjectFiles = (projId: string) => {
    const slug = projId.toLowerCase();
    setExpandedProjects(prev => ({ ...prev, [slug]: true }));
    setSelectedProjectId(slug);
    setActiveView('chat');
    setFilesPanelOpen(true);
    if (typeof window !== 'undefined') {
      localStorage.setItem('v0id_last_selected_project', slug);
    }
    loadRepoFiles(slug);
    if (projectSlug !== slug) {
      const latest = (sessionsByProject[slug] || [])[0];
      if (latest) {
        setSessionId(latest.id);
        loadPersistedHistory(latest.id, slug);
      } else {
        const newId = `session_${Date.now()}`;
        setSessionId(newId);
        setMessages([]);
      }
    }
  };

  const handleDeleteSession = async (sId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await fetch(`/api/chat?session_id=${encodeURIComponent(sId)}`, { method: 'DELETE' });
      const updated = await loadAllSessions();
      showToast('Conversa excluída');
      if (sessionId === sId) {
        const fallback = updated.find(s => (s.project_id || 'global').toLowerCase() === projectSlug) || updated[0];
        if (fallback) await selectSession(fallback);
        else startNewConversation(projectSlug);
      }
    } catch {}
  };

  const exploreDirectory = async (dirPath: string, forceUpdateName = false, silentError = false) => {
    setIsExploring(true);
    try {
      const res = await fetch(`/api/projects?action=explore_dir&path=${encodeURIComponent(dirPath)}`);
      const data = await res.json();
      if (data.success) {
        setExploredDir(data);
        setLinkPathInput(data.currentPath);
        if (!nameManuallyEdited || forceUpdateName) {
          setLinkNameInput(data.name || '');
        }
      } else if (!silentError) {
        showToast(data.error || 'Não foi possível explorar a pasta');
      }
    } catch (err: any) {
      if (!silentError) showToast(`Falha na leitura: ${err.message}`);
    } finally {
      setIsExploring(false);
    }
  };

  const handleLinkDirect = async (folderPath: string, name?: string) => {
    try {
      const res = await fetch('/api/projects?action=link_repo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name || undefined, localPath: folderPath })
      });
      const data = await res.json();
      if (data.success) {
        showToast(`Pasta "${data.project.name}" aberta`);
        setLinkModalOpen(false);
        setLinkPathInput('');
        setLinkNameInput('');
        setNameManuallyEdited(false);
        setExploredDir(null);
        await loadProjects();
        setExpandedProjects(prev => ({ ...prev, [data.project.id]: true }));
        startNewConversation(data.project.id);
        setFilesPanelOpen(true);
      } else {
        showToast(`Erro: ${data.error || 'Falha ao abrir pasta'}`);
      }
    } catch (err: any) {
      showToast(`Erro: ${err.message}`);
    }
  };

  const handleLinkRepoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkPathInput.trim()) return;
    await handleLinkDirect(linkPathInput.trim(), linkNameInput.trim() || undefined);
  };

  const openLinkModal = async () => {
    setNameManuallyEdited(false);
    setLinkNameInput('');
    setLinkModalOpen(true);
    try {
      const res = await fetch('/api/projects?action=quick_paths');
      const data = await res.json();
      if (data.success && Array.isArray(data.paths)) {
        setQuickPaths(data.paths);
        const preferred = data.paths.find((p: any) => p.path === 'C:\\Projetos') || data.paths[0];
        if (preferred) exploreDirectory(preferred.path, true);
      }
    } catch {}
  };

  const handleBrowseFolderNative = async () => {
    setIsBrowsingFolder(true);
    setNameManuallyEdited(false);
    try {
      const res = await fetch('/api/projects?action=browse_folder', { method: 'POST' });
      const data = await res.json();
      if (data.success && data.folderPath) {
        await handleLinkDirect(data.folderPath, data.name);
      } else if (data.message) {
        showToast(data.message);
      }
    } catch (err: any) {
      showToast(`Erro ao abrir seletor: ${err.message}`);
    } finally {
      setIsBrowsingFolder(false);
    }
  };

  const handleUnlinkProject = async (projId: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (projId === 'global' || projId === 'v0id') return;
    const target = projectList.find(p => p.id === projId);
    if (!confirm(`Remover "${target?.name || projId}" da lista de projetos? (Os arquivos no disco não serão apagados)`)) return;
    try {
      const res = await fetch(`/api/projects?id=${encodeURIComponent(projId)}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        showToast(`Projeto removido`);
        await loadProjects();
        if (selectedProjectId === projId) startNewConversation('global');
      }
    } catch {}
  };

  const handleOpenFolderInExplorer = async (projId = selectedProjectId) => {
    try {
      await fetch('/api/projects?action=open_folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: projId })
      });
    } catch {}
  };

  const handleOpenFileInWindows = async (relPath: string) => {
    try {
      await fetch(`/api/files?projectId=${encodeURIComponent(selectedProjectId)}&action=open_local`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relPath })
      });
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
      showToast(data.success ? `Revertido: ${data.message}` : `Erro: ${data.error}`);
    } catch (err: any) {
      showToast(`Falha: ${err.message}`);
    }
  };

  const handleStop = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      setIsThinking(false);
      setLiveToolSteps([]);
      showToast('Execução interrompida');
    }
  };

  // Acrescenta @arquivo direto da árvore de arquivos sem exigir @ digitado
  const addFileMention = (relPath: string) => {
    const token = `@${relPath}`;
    setInputVal(prev => {
      if (prev.includes(token)) return prev;
      const sep = prev && !/\s$/.test(prev) ? ' ' : '';
      return `${prev}${sep}${token} `;
    });
    showToast(`@${relPath} incluído no prompt`);
    setTimeout(() => textareaRef.current?.focus(), 40);
  };

  const insertMention = (relPath: string) => {
    if (!textareaRef.current) return;
    const caret = textareaRef.current.selectionStart;
    const before = inputVal.slice(0, caret).replace(/@([a-zA-Z0-9_\-\.\/]*)$/, `@${relPath} `);
    setInputVal(before + inputVal.slice(caret));
    setMentionQuery(null);
    setMentionSuggestions([]);
    setTimeout(() => textareaRef.current?.focus(), 40);
  };

  const insertSymbolMention = (symLabel: string) => {
    if (!textareaRef.current) return;
    const caret = textareaRef.current.selectionStart;
    const before = inputVal.slice(0, caret).replace(/#([a-zA-Z0-9_\.]*)$/, `#${symLabel} `);
    setInputVal(before + inputVal.slice(caret));
    setSymbolQuery(null);
    setSymbolSuggestions([]);
    setTimeout(() => textareaRef.current?.focus(), 40);
  };

  const insertSlashCommand = (cmd: string) => {
    if (cmd === '/diff') {
      setDiffModalOpen(true);
      setInputVal('');
    } else if (cmd === '/terminal') {
      setTerminalOpen(prev => !prev);
      setInputVal('');
    } else if (cmd === '/mcp') {
      setActiveView('customizations');
      setCustomTab('plugins');
      setInputVal('');
    } else if (cmd === '/jules') {
      setJulesOpen(true);
      setInputVal('');
    } else {
      setInputVal(cmd + ' ');
    }
    setSlashQuery(null);
    setSlashSuggestions([]);
    setTimeout(() => textareaRef.current?.focus(), 40);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setInputVal(val);
    e.target.style.height = 'auto';
    e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;

    const caret = e.target.selectionStart;
    const textBeforeCaret = val.slice(0, caret);

    const atMatch = textBeforeCaret.match(/@([a-zA-Z0-9_\-\.\/]*)$/);
    if (atMatch) {
      const query = atMatch[1];
      setMentionQuery(query);
      setSymbolQuery(null);
      setSlashQuery(null);
      fetch(`/api/projects?action=suggest_files&id=${encodeURIComponent(selectedProjectId)}&query=${encodeURIComponent(query)}`)
        .then(r => r.json())
        .then(d => {
          if (d.success && Array.isArray(d.suggestions)) {
            setMentionSuggestions(d.suggestions);
            setMentionIndex(0);
          }
        })
        .catch(() => {});
      return;
    }
    setMentionQuery(null);
    setMentionSuggestions([]);

    const hashMatch = textBeforeCaret.match(/#([a-zA-Z0-9_\.]*)$/);
    if (hashMatch) {
      const query = hashMatch[1];
      setSymbolQuery(query);
      setSlashQuery(null);
      fetch(`/api/projects?action=suggest_symbols&id=${encodeURIComponent(selectedProjectId)}&query=${encodeURIComponent(query)}`)
        .then(r => r.json())
        .then(d => {
          if (d.success && Array.isArray(d.symbols)) {
            setSymbolSuggestions(d.symbols);
            setSymbolIndex(0);
          }
        })
        .catch(() => {});
      return;
    }
    setSymbolQuery(null);
    setSymbolSuggestions([]);

    const slashMatch = textBeforeCaret.match(/^\/([a-z0-9_]*)$/i);
    if (slashMatch) {
      const query = slashMatch[1].toLowerCase();
      setSlashQuery(query);
      setSlashSuggestions(SLASH_COMMANDS.filter(s => s.cmd.toLowerCase().includes(query) || s.desc.toLowerCase().includes(query)));
      setSlashIndex(0);
      return;
    }
    setSlashQuery(null);
    setSlashSuggestions([]);
  };

  const handleFiles = (files: FileList | File[]) => {
    const fileList = Array.from(files);
    fileList.forEach(file => {
      const reader = new FileReader();
      const isText = file.type.startsWith('text/') ||
        /\.(txt|ts|tsx|js|jsx|json|md|py|css|html|yml|yaml|sql|sh|bat|ps1|gd|tscn|spec)$/i.test(file.name);
      if (isText) {
        reader.onload = ev => {
          setAttachments(prev => [...prev, {
            name: file.name,
            size: file.size,
            content: (ev.target?.result as string) || '',
            type: file.type || 'text/plain'
          }]);
        };
        reader.readAsText(file);
      } else {
        reader.onload = ev => {
          setAttachments(prev => [...prev, {
            name: file.name,
            size: file.size,
            content: (ev.target?.result as string) || '',
            type: file.type || 'application/octet-stream'
          }]);
        };
        reader.readAsDataURL(file);
      }
    });
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].kind === 'file') {
        const file = items[i].getAsFile();
        if (file) {
          const name = file.name && file.name !== 'image.png' ? file.name : `print_${Date.now()}.png`;
          files.push(new File([file], name, { type: file.type || 'image/png' }));
        }
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      handleFiles(files);
      showToast('Imagem colada do clipboard');
    }
  };

  const sendMessage = async (overrideMsg?: string, options?: { reuseAttachments?: AttachedFile[]; skipAppendUser?: boolean }) => {
    const textToSend = overrideMsg ?? inputVal;
    const currentAttachments = options?.reuseAttachments ? [...options.reuseAttachments] : [...attachments];
    if ((!textToSend.trim() && currentAttachments.length === 0) || isThinking) return;

    // Intercepta comandos de UI /diff e /terminal mesmo quando enviados via Enter
    const cleanCmd = textToSend.trim().toLowerCase();
    if (cleanCmd === '/diff') {
      setDiffModalOpen(true);
      setInputVal('');
      return;
    }
    if (cleanCmd === '/terminal') {
      setTerminalOpen(prev => !prev);
      setInputVal('');
      return;
    }
    if (cleanCmd === '/mcp') {
      setActiveView('customizations');
      setCustomTab('plugins');
      setInputVal('');
      return;
    }
    if (cleanCmd === '/jules' || cleanCmd.startsWith('/jules ')) {
      setJulesOpen(true);
      setInputVal(textToSend.replace(/^\/jules\s*/i, '').trim());
      return;
    }

    const userMsg = textToSend;
    lastUserAttachmentsRef.current = currentAttachments;
    const activeSessId = sessionId || `session_${Date.now()}`;
    if (!sessionId) setSessionId(activeSessId);

    setInputVal('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    setAttachments([]);

    let displayUserText = userMsg;
    if (currentAttachments.length > 0) {
      displayUserText += '\n\n📎 ' + currentAttachments.map(a => `${a.name} (${formatFileSize(a.size)})`).join(', ');
    }

    if (!options?.skipAppendUser) {
      setMessages(prev => [...prev, {
        sender: 'Você',
        text: displayUserText || '📎 Anexo enviado',
        time: new Date().toLocaleTimeString()
      }]);
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setLiveToolSteps([]);
    setIsThinking(true);

    let streamText = '';
    let streamProvider = 'OmniRoute';
    let streamTier = 'Direct';

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        signal: controller.signal,
        body: JSON.stringify({
          message: userMsg,
          project: selectedProjectId,
          session_id: activeSessId,
          toggles,
          attachments: currentAttachments,
          chatMode,
          localModel: chatMode === 'local_ai' ? (localModels.find(m => m.id === selectedLocalModelId) || undefined) : undefined,
          localBaseUrl: localCustomUrl.trim() || undefined,
          stream: true
        })
      });

      if (!res.ok) throw new Error(`Erro no servidor (${res.status})`);

      if (res.headers.get('content-type')?.includes('text/event-stream') && res.body) {
        setMessages(prev => [...prev, {
          sender: 'V0id',
          text: '',
          time: new Date().toLocaleTimeString(),
          toolResults: []
        }]);

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const blocks = buffer.split('\n\n');
          buffer = blocks.pop() || '';

          for (const block of blocks) {
            if (!block.trim()) continue;
            const eventMatch = block.match(/^event:\s*([a-zA-Z0-9_]+)/m);
            const dataMatch = block.match(/^data:\s*(.+)$/m);
            const eventName = eventMatch ? eventMatch[1] : 'message';
            if (!dataMatch) continue;

            let dataObj: any = {};
            try { dataObj = JSON.parse(dataMatch[1]); } catch { continue; }

            if (eventName === 'tool_start') {
              setLiveToolSteps(prev => [...prev, { tool: dataObj.tool, args: dataObj.args, status: 'running' }]);
            } else if (eventName === 'approval_required') {
              setPendingApproval(dataObj);
            } else if (eventName === 'tool_end') {
              setPendingApproval(null);
              setLiveToolSteps(prev => {
                const copy = [...prev];
                const lastIdx = copy.map(t => t.tool).lastIndexOf(dataObj.tool);
                const nextItem = {
                  tool: dataObj.tool,
                  args: dataObj.args,
                  status: (dataObj.error ? 'error' : 'done') as 'error' | 'done',
                  result: dataObj.result,
                  error: dataObj.error
                };
                if (lastIdx !== -1) copy[lastIdx] = nextItem;
                else copy.push(nextItem);
                return copy;
              });
            } else if (eventName === 'delta' && dataObj.chunk) {
              streamText += dataObj.chunk;
              setMessages(prev => {
                const copy = [...prev];
                const last = copy[copy.length - 1];
                if (last && !last.sender.includes('Você')) {
                  copy[copy.length - 1] = { ...last, text: streamText };
                }
                return copy;
              });
            } else if (eventName === 'done') {
              streamText = dataObj.text || streamText;
              streamProvider = dataObj.provider || streamProvider;
              streamTier = dataObj.tier || streamTier;
              if (dataObj.compacted) {
                setMessages([{
                  sender: `${streamProvider} (${streamTier})`,
                  text: streamText,
                  time: new Date().toLocaleTimeString(),
                  toolResults: []
                }]);
              } else {
                setMessages(prev => {
                  const copy = [...prev];
                  const last = copy[copy.length - 1];
                  if (last && !last.sender.includes('Você')) {
                    copy[copy.length - 1] = {
                      ...last,
                      sender: `${streamProvider} (${streamTier})`,
                      text: streamText,
                      specialists: Array.isArray(dataObj.specialists) ? dataObj.specialists : [],
                      toolResults: dataObj.toolResults || []
                    };
                  }
                  return copy;
                });
              }
              loadAllSessions();
            } else if (eventName === 'error') {
              throw new Error(dataObj.error || 'Erro no processamento');
            }
          }
        }
      } else {
        const data = await res.json();
        if (data.success) {
          setMessages(prev => [...prev, {
            sender: `${data.provider} (${data.tier || 'Direct'})`,
            text: data.text,
            time: new Date().toLocaleTimeString(),
            specialists: Array.isArray(data.specialists) ? data.specialists : [],
            toolResults: data.toolResults
          }]);
          loadAllSessions();
        } else {
          setMessages(prev => [...prev, {
            sender: 'OmniRoute Error',
            text: `Erro na resposta: ${data.error || 'Falha de comunicação'}`,
            time: new Date().toLocaleTimeString()
          }]);
        }
      }
    } catch (err: any) {
      if (err.name === 'AbortError') {
        showToast('Resposta interrompida');
      } else {
        setMessages(prev => [...prev, {
          sender: 'OmniRoute Error',
          text: `Falha na requisição: ${err.message}`,
          time: new Date().toLocaleTimeString()
        }]);
      }
    } finally {
      setIsThinking(false);
      setLiveToolSteps([]);
      setPendingApproval(null);
      abortControllerRef.current = null;
    }
  };

  const handleApprovalDecision = async (approved: boolean) => {
    if (!pendingApproval) return;
    const id = pendingApproval.approvalId;
    setPendingApproval(null);
    try {
      await fetch('/api/chat?action=approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approvalId: id, approved })
      });
    } catch {}
  };

  const handleRegenerate = async () => {
    const lastUserMsg = [...messages].reverse().find(m => m.sender.includes('Você'));
    if (!lastUserMsg) return;
    // Remove a última resposta do assistente para não duplicar o turno na tela
    setMessages(prev => (prev.length > 0 && !prev[prev.length - 1].sender.includes('Você')) ? prev.slice(0, -1) : prev);
    const cleanPrompt = lastUserMsg.text.replace(/\n\n📎[\s\S]*$/, '').trim();
    await sendMessage(cleanPrompt, { reuseAttachments: lastUserAttachmentsRef.current, skipAppendUser: true });
  };

  const markLastGold = async () => {
    const lastAiIdx = [...messages].map(m => !m.sender.includes('Você')).lastIndexOf(true);
    if (lastAiIdx === -1) {
      showToast('Nenhuma resposta do assistente nesta conversa para marcar.');
      return;
    }
    try {
      const res = await fetch('/api/chat?action=gold', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project: projectSlug, session_id: sessionId || null })
      });
      const data = await res.json();
      if (data.success && data.marked) {
        setMessages(prev => prev.map((m, idx) => idx === lastAiIdx ? { ...m, isGold: true } : m));
        showToast('Marcado como [APPROVED_GOLD] no SOUL.md');
      } else {
        showToast(data.error || 'Nenhuma resposta salva encontrada para marcar como GOLD.');
      }
    } catch {
      showToast('Falha ao gravar [APPROVED_GOLD].');
    }
  };

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionQuery !== null && mentionSuggestions.length > 0) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setMentionIndex(i => (i + 1) % mentionSuggestions.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setMentionIndex(i => (i - 1 + mentionSuggestions.length) % mentionSuggestions.length); return; }
      if (e.key === 'Tab' || e.key === 'Enter') { e.preventDefault(); insertMention(mentionSuggestions[mentionIndex].relativePath); return; }
      if (e.key === 'Escape') { e.preventDefault(); setMentionQuery(null); setMentionSuggestions([]); return; }
    }
    if (symbolQuery !== null && symbolSuggestions.length > 0) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSymbolIndex(i => (i + 1) % symbolSuggestions.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setSymbolIndex(i => (i - 1 + symbolSuggestions.length) % symbolSuggestions.length); return; }
      if (e.key === 'Tab' || e.key === 'Enter') { e.preventDefault(); insertSymbolMention(symbolSuggestions[symbolIndex].label); return; }
      if (e.key === 'Escape') { e.preventDefault(); setSymbolQuery(null); setSymbolSuggestions([]); return; }
    }
    if (slashQuery !== null && slashSuggestions.length > 0) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSlashIndex(i => (i + 1) % slashSuggestions.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setSlashIndex(i => (i - 1 + slashSuggestions.length) % slashSuggestions.length); return; }
      if (e.key === 'Tab' || e.key === 'Enter') { e.preventDefault(); insertSlashCommand(slashSuggestions[slashIndex].cmd); return; }
      if (e.key === 'Escape') { e.preventDefault(); setSlashQuery(null); setSlashSuggestions([]); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const activeRulePills = [
    toggles.uncensoredMode ? 'Sem Censura' : null,
    toggles.cavemanMode ? 'Caveman' : null,
    toggles.forceAgy ? 'agy CLI' : null
  ].filter(Boolean) as string[];

  const quickPrompts = selectedProjectId === 'global'
    ? [
        { label: '📂 Abrir pasta de um projeto', action: openLinkModal },
        { label: '🌐 Pesquisar biblioteca ou erro na web', text: 'Pesquise na web sobre ' },
        { label: '⚡ Criar um script utilitário', text: 'Crie um script em ' },
        { label: '🎨 Gerar conceito visual', text: 'Quero gerar uma imagem de ' }
      ]
    : [
        { label: '🧭 Explicar arquitetura deste projeto', text: 'Inspecione os arquivos principais deste projeto e me explique a arquitetura.' },
        { label: '🔍 Procurar bugs ou pontos frágeis', text: 'Revise os arquivos principais deste projeto e aponte bugs ou melhorias concretas.' },
        { label: '📋 Planejar uma nova feature (/plan)', text: '/plan ' },
        { label: '🌿 Verificar status do Git (/git status)', text: '/git status' }
      ];

  return (
    <div
      onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
      onDragLeave={e => { e.preventDefault(); setIsDragging(false); }}
      onDrop={e => {
        e.preventDefault();
        setIsDragging(false);
        if (e.dataTransfer.files?.length) handleFiles(e.dataTransfer.files);
      }}
      className="flex-1 flex h-full w-full overflow-hidden bg-[#0a0a0f] text-gray-200 relative"
    >
      {/* Overlay de Drag and Drop */}
      {isDragging && (
        <div className="absolute inset-0 z-50 bg-black/75 backdrop-blur-sm border-2 border-dashed border-amber-400/70 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-3xl mb-2">📎</span>
          <p className="text-sm font-semibold text-white">Solte arquivos ou imagens para anexar</p>
        </div>
      )}

      {/* Toast discreto */}
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 bg-[#1a1a26] text-gray-100 text-xs font-medium px-3.5 py-2 rounded-xl shadow-2xl border border-white/[0.12]">
          {toastMsg}
        </div>
      )}

      {/* Modal Abrir Pasta / Adicionar Projeto */}
      {linkModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-[#111118] border border-white/[0.1] rounded-2xl w-full max-w-2xl p-4 sm:p-5 shadow-2xl space-y-3 max-h-[92vh] overflow-y-auto flex flex-col my-auto">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3 shrink-0">
              <div>
                <h3 className="text-sm font-semibold text-white">Abrir Pasta do Computador</h3>
                <p className="text-[11px] text-gray-400">Selecione qualquer pasta local para torná-la um workspace com árvore de arquivos e ferramentas no disco.</p>
              </div>
              <button type="button" onClick={() => setLinkModalOpen(false)} className="text-gray-400 hover:text-white text-xs px-2 py-1 cursor-pointer">✕</button>
            </div>

            <button
              type="button"
              onClick={handleBrowseFolderNative}
              disabled={isBrowsingFolder}
              className="w-full py-2.5 px-4 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-500/35 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition shrink-0"
            >
              <span>📂</span>
              <span>{isBrowsingFolder ? 'Aguardando seleção no Windows Explorer...' : 'Escolher Pasta no Windows Explorer'}</span>
            </button>

            {quickPaths.length > 0 && (
              <div className="shrink-0">
                <span className="block text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Atalhos & Unidades</span>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                  {quickPaths.map((qp, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => exploreDirectory(qp.path)}
                      title={qp.path}
                      className={`text-[11px] px-2.5 py-1 rounded-lg font-mono truncate max-w-[200px] cursor-pointer transition border ${
                        exploredDir?.currentPath === qp.path
                          ? 'bg-amber-500/20 text-amber-200 border-amber-500/40'
                          : 'bg-[#171722] hover:bg-white/[0.06] text-gray-300 border-white/[0.06]'
                      }`}
                    >
                      📁 {qp.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {exploredDir && (
              <div className="min-h-[120px] max-h-48 overflow-hidden flex flex-col bg-[#0a0a10] border border-white/[0.08] rounded-xl p-3 shrink-0">
                <div className="flex items-center justify-between pb-2 border-b border-white/[0.06] text-xs">
                  <div className="flex items-center gap-2 truncate min-w-0">
                    {exploredDir.parentPath && (
                      <button
                        type="button"
                        onClick={() => exploreDirectory(exploredDir.parentPath!)}
                        className="text-[11px] bg-[#181824] hover:bg-white/[0.08] text-gray-200 border border-white/[0.08] px-2 py-0.5 rounded cursor-pointer shrink-0"
                      >
                        ↑ Subir
                      </button>
                    )}
                    <span className="font-mono text-[11px] text-gray-300 truncate">{exploredDir.currentPath}</span>
                    {isExploring && <span className="text-[10px] text-gray-500">...</span>}
                    {exploredDir.isRepo && (
                      <span className="text-[10px] bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 px-1.5 py-0.5 rounded shrink-0">Repo</span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleLinkDirect(exploredDir.currentPath, linkNameInput.trim() || exploredDir.name)}
                    className="text-[11px] bg-amber-600 hover:bg-amber-500 text-white font-semibold px-3 py-1 rounded-lg cursor-pointer shrink-0 ml-2"
                  >
                    Abrir Esta Pasta
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto pt-2 grid grid-cols-2 gap-3 text-xs font-mono">
                  <div className="space-y-1">
                    <span className="text-[10px] text-gray-500 font-sans font-semibold uppercase block">Pastas ({exploredDir.folders.length})</span>
                    {exploredDir.folders.map((f, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => exploreDirectory(f.path)}
                        className="w-full text-left px-2 py-1 rounded-lg bg-[#12121b] hover:bg-white/[0.06] text-gray-300 hover:text-white truncate text-[11px] flex items-center gap-1.5 cursor-pointer"
                      >
                        <span>📁</span>
                        <span className="truncate">{f.name}</span>
                      </button>
                    ))}
                    {exploredDir.folders.length === 0 && <span className="text-[10px] text-gray-600 italic font-sans">Nenhuma subpasta</span>}
                  </div>
                  <div className="space-y-1">
                    <span className="text-[10px] text-gray-500 font-sans font-semibold uppercase block">Arquivos ({exploredDir.files.length})</span>
                    {exploredDir.files.map((file, i) => (
                      <div key={i} className="px-2 py-1 rounded-lg bg-[#0f0f17] text-gray-400 text-[11px] flex items-center justify-between">
                        <span className="truncate">📄 {file.name}</span>
                        <span className="text-[9px] text-gray-600 ml-1 shrink-0">{formatFileSize(file.size)}</span>
                      </div>
                    ))}
                    {exploredDir.files.length === 0 && <span className="text-[10px] text-gray-600 italic font-sans">Nenhum arquivo na raiz</span>}
                  </div>
                </div>
              </div>
            )}

            <form onSubmit={handleLinkRepoSubmit} className="grid grid-cols-3 gap-2 pt-2 border-t border-white/[0.08] shrink-0">
              <input
                type="text"
                required
                placeholder="Caminho ex: C:\Projetos\space-tides"
                value={linkPathInput}
                onChange={e => {
                  const val = e.target.value;
                  setLinkPathInput(val);
                  if (exploreDebounceRef.current) clearTimeout(exploreDebounceRef.current);
                  if (val.trim().length > 3) {
                    exploreDebounceRef.current = setTimeout(() => {
                      exploreDirectory(val.trim(), false, true);
                    }, 500);
                  }
                }}
                className="col-span-2 bg-[#0a0a10] border border-white/[0.1] focus:border-amber-500/50 rounded-xl px-3 py-1.5 text-xs text-white outline-none font-mono"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Nome"
                  value={linkNameInput}
                  onChange={e => {
                    setLinkNameInput(e.target.value);
                    setNameManuallyEdited(e.target.value.trim().length > 0);
                  }}
                  className="w-full bg-[#0a0a10] border border-white/[0.1] focus:border-amber-500/50 rounded-xl px-3 py-1.5 text-xs text-white outline-none"
                />
                <button type="submit" className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-white cursor-pointer shrink-0">
                  Abrir
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 1. SIDEBAR ESQUERDA ANTIGRAVITY */}
      {sidebarOpen && (
        <aside className="w-[260px] border-r border-white/[0.08] bg-[#0f0f15] flex flex-col flex-shrink-0 h-full select-none">
          {/* Topo da Sidebar */}
          <div className="h-12 px-3 flex items-center justify-between border-b border-white/[0.06] shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <BlackHoleIcon className="w-5 h-5 text-amber-400 shrink-0" />
              <span className="text-sm font-bold tracking-tight text-white">V0id</span>
            </div>
            <div className="flex items-center gap-1">
              {onBackToLauncher && (
                <button
                  type="button"
                  onClick={onBackToLauncher}
                  title="Voltar à Órbita de Estúdios"
                  className="text-[11px] text-gray-400 hover:text-white px-2 py-1 rounded-lg hover:bg-white/[0.06] transition cursor-pointer"
                >
                  ← Estúdios
                </button>
              )}
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                title="Recolher barra lateral"
                className="text-gray-400 hover:text-white p-1.5 rounded-lg hover:bg-white/[0.06] text-xs cursor-pointer"
              >
                ◧
              </button>
            </div>
          </div>

          {/* Botão Primário + Novo Chat */}
          <div className="p-2.5 shrink-0">
            <button
              type="button"
              onClick={() => startNewConversation(selectedProjectId)}
              className="w-full py-2 px-3 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-semibold text-white flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <span>+</span>
              <span>Novo Chat</span>
            </button>
          </div>

          {/* Listas Roláveis: Chats Normais & Projetos */}
          <div className="flex-1 overflow-y-auto px-2.5 py-1 space-y-5 min-h-0">
            {/* Seção: Chats Normais (sem projeto) */}
            <div>
              <div className="px-2 pb-1.5 flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">Chats</span>
                <button
                  type="button"
                  onClick={() => startNewConversation('global')}
                  title="Novo chat normal"
                  className="text-xs text-gray-500 hover:text-white px-1 rounded cursor-pointer"
                >
                  +
                </button>
              </div>
              <div className="space-y-0.5">
                {normalChats.length === 0 ? (
                  <div className="px-2 py-1 text-[11px] text-gray-600">Sem conversas ainda</div>
                ) : (
                  normalChats.map(s => {
                    const active = activeView === 'chat' && sessionId === s.id;
                    return (
                      <div
                        key={s.id}
                        onClick={() => selectSession(s)}
                        className={`group px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between cursor-pointer transition ${
                          active ? 'bg-white/[0.09] text-white font-medium' : 'text-gray-400 hover:text-gray-200 hover:bg-white/[0.04]'
                        }`}
                      >
                        <span className="truncate pr-2">{s.title || 'Nova Conversa'}</span>
                        <button
                          type="button"
                          onClick={e => handleDeleteSession(s.id, e)}
                          title="Excluir"
                          className="opacity-0 group-hover:opacity-100 text-gray-500 hover:text-rose-400 text-[11px] px-1 cursor-pointer"
                        >
                          ✕
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Seção: Projetos (pastas locais) */}
            <div>
              <div className="px-2 pb-1.5 flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">Projetos</span>
                <button
                  type="button"
                  onClick={openLinkModal}
                  className="text-[10px] text-amber-400 hover:text-amber-300 font-semibold cursor-pointer"
                >
                  + Abrir Pasta
                </button>
              </div>
              <div className="space-y-1">
                {workspaceProjects.map(proj => {
                  const isExpanded = !!expandedProjects[proj.id];
                  const isProjActive = selectedProjectId === proj.id;
                  const projChats = sessionsByProject[proj.id.toLowerCase()] || [];

                  return (
                    <div key={proj.id} className="space-y-0.5">
                      <div
                        onClick={() => {
                          setExpandedProjects(prev => ({ ...prev, [proj.id]: !prev[proj.id] }));
                          if (selectedProjectId !== proj.id) {
                            const latest = projChats[0];
                            if (latest) {
                              selectSession(latest);
                            } else {
                              startNewConversation(proj.id);
                            }
                          }
                        }}
                        className={`group px-2 py-1.5 rounded-lg text-xs flex items-center justify-between cursor-pointer transition ${
                          isProjActive ? 'bg-white/[0.06] text-gray-100' : 'text-gray-400 hover:text-gray-200 hover:bg-white/[0.04]'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 truncate min-w-0">
                          <span className="text-[10px] text-gray-500 w-3 text-center">{isExpanded ? '▾' : '▸'}</span>
                          <span className="text-[11px]">{proj.id === 'v0id' ? '🪐' : '📁'}</span>
                          <span className="truncate font-medium">{proj.name}</span>
                        </div>
                        <div className="flex items-center gap-0.5 opacity-70 group-hover:opacity-100 shrink-0" onClick={e => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => startNewConversation(proj.id)}
                            title={`Novo chat em ${proj.name}`}
                            className="p-1 text-gray-400 hover:text-white rounded hover:bg-white/[0.08] cursor-pointer text-[11px]"
                          >
                            +
                          </button>
                          <button
                            type="button"
                            onClick={() => openProjectFiles(proj.id)}
                            title={`Selecionar arquivos de ${proj.name}`}
                            className="p-1 text-gray-400 hover:text-amber-300 rounded hover:bg-white/[0.08] cursor-pointer text-[11px]"
                          >
                            📑
                          </button>
                          {proj.id !== 'v0id' && (
                            <button
                              type="button"
                              onClick={e => handleUnlinkProject(proj.id, e)}
                              title="Desvincular pasta"
                              className="p-1 text-gray-500 hover:text-rose-400 rounded hover:bg-white/[0.08] cursor-pointer text-[10px]"
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="pl-5 space-y-0.5 border-l border-white/[0.06] ml-3">
                          {projChats.length === 0 ? (
                            <button
                              type="button"
                              onClick={() => startNewConversation(proj.id)}
                              className="w-full text-left px-2 py-1 text-[11px] text-gray-500 hover:text-gray-300 cursor-pointer"
                            >
                              + Iniciar conversa aqui
                            </button>
                          ) : (
                            projChats.map(s => {
                              const active = activeView === 'chat' && sessionId === s.id;
                              return (
                                <div
                                  key={s.id}
                                  onClick={() => selectSession(s)}
                                  className={`group px-2 py-1 rounded-md text-[11px] flex items-center justify-between cursor-pointer transition ${
                                    active ? 'bg-white/[0.09] text-white font-medium' : 'text-gray-400 hover:text-gray-200 hover:bg-white/[0.04]'
                                  }`}
                                >
                                  <span className="truncate pr-1">{s.title || 'Conversa'}</span>
                                  <button
                                    type="button"
                                    onClick={e => handleDeleteSession(s.id, e)}
                                    className="opacity-0 group-hover:opacity-100 text-gray-500 hover:text-rose-400 text-[10px] px-1 cursor-pointer"
                                  >
                                    ✕
                                  </button>
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Rodapé Fixo: Customizações & Automações */}
          <div className="p-2.5 border-t border-white/[0.08] space-y-1 shrink-0">
            <button
              type="button"
              onClick={() => setActiveView('customizations')}
              className={`w-full px-2.5 py-2 rounded-xl text-xs flex items-center gap-2 transition cursor-pointer ${
                activeView === 'customizations'
                  ? 'bg-white/[0.1] text-white font-semibold'
                  : 'text-gray-400 hover:text-gray-200 hover:bg-white/[0.05]'
              }`}
            >
              <span>✨</span>
              <span>Customizações</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveView('automations')}
              className={`w-full px-2.5 py-2 rounded-xl text-xs flex items-center gap-2 transition cursor-pointer ${
                activeView === 'automations'
                  ? 'bg-white/[0.1] text-white font-semibold'
                  : 'text-gray-400 hover:text-gray-200 hover:bg-white/[0.05]'
              }`}
            >
              <span>⚡</span>
              <span>Automações</span>
            </button>
          </div>
        </aside>
      )}

      {/* 2. ÁREA CENTRAL */}
      <main className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {activeView === 'customizations' && (
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[#0a0a0f]">
            <header className="min-h-[3rem] px-4 py-1.5 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2 shrink-0 bg-[#0d0d13]">
              <div className="flex items-center gap-2.5 flex-wrap">
                {!sidebarOpen && (
                  <button type="button" onClick={() => setSidebarOpen(true)} className="text-gray-400 hover:text-white p-1 cursor-pointer">◧</button>
                )}
                <h2 className="text-sm font-semibold text-white">Customizações</h2>
                <div className="flex bg-[#15151f] p-0.5 rounded-lg border border-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => setCustomTab('rules')}
                    className={`px-3 py-1 rounded-md text-xs transition cursor-pointer ${customTab === 'rules' ? 'bg-white/[0.12] text-white font-medium' : 'text-gray-400 hover:text-white'}`}
                  >
                    Regras & Modos
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomTab('plugins')}
                    className={`px-3 py-1 rounded-md text-xs transition cursor-pointer ${customTab === 'plugins' ? 'bg-white/[0.12] text-white font-medium' : 'text-gray-400 hover:text-white'}`}
                  >
                    Plugins & MCPs
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveView('chat')}
                className="text-xs text-gray-400 hover:text-white px-3 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] cursor-pointer"
              >
                Voltar ao Chat
              </button>
            </header>

            {customTab === 'rules' ? (
              <div className="flex-1 overflow-y-auto p-6">
                <div className="max-w-4xl mx-auto space-y-5">
                  {/* Motor de IA Local (Embutido V0id llama.cpp Vulkan + Ollama / LM Studio) */}
                  <div className="p-4 rounded-xl border border-white/[0.09] bg-[#12121b] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-semibold text-white flex items-center gap-2 flex-wrap">
                          <span>🖥️ IA Local Offline (Motor Embutido V0id + Ollama / LM Studio / Proxy)</span>
                          <span className={`text-[10px] px-2 py-0.5 rounded-full font-mono ${
                            localModels.length > 0 || localEngine.running
                              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                              : 'bg-white/[0.06] text-gray-400'
                          }`}>
                            {localEngine.running
                              ? `🟢 ${localEngine.activeModel} (${localEngine.backend})`
                              : localModels.length > 0
                                ? `${localModels.length} modelo(s) ativo(s)`
                                : 'Parado (0 MB RAM)'}
                          </span>
                        </h3>
                        <p className="text-[11px] text-gray-400 mt-0.5">
                          Roda 100% na sua máquina via motor portátil <code>llama-server</code> (Vulkan Iris Xe / CPU AVX2) sem instalar programas extras — só consome RAM quando ligado.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {localEngine.runtimeInstalled && localEngine.models.length > 0 && (
                          <button
                            type="button"
                            onClick={() => handleToggleLocalEngine(localEngine.models[0]?.filename)}
                            disabled={localEngineBusy}
                            className={`text-xs px-3 py-1.5 rounded-lg font-bold cursor-pointer disabled:opacity-50 ${
                              localEngine.running
                                ? 'bg-rose-600/25 hover:bg-rose-600/40 text-rose-200 border border-rose-500/40'
                                : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                            }`}
                          >
                            {localEngineBusy ? '⏳ Aguarde...' : localEngine.running ? '⏹️ Desligar (Liberar RAM)' : `▶️ Ligar ${localEngine.models[0]?.name}`}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => { loadLocalEngineStatus(); loadLocalModels(); }}
                          disabled={localModelsLoading}
                          className="text-xs px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-500/35 cursor-pointer"
                        >
                          {localModelsLoading ? 'Detectando...' : '↻ Detectar'}
                        </button>
                      </div>
                    </div>

                    {localEngine.models.length > 0 && (
                      <div className="flex flex-wrap gap-2 text-[10px] font-mono">
                        {localEngine.models.map(m => (
                          <span key={m.filename} className="px-2 py-0.5 rounded bg-indigo-950/60 border border-indigo-700/40 text-indigo-200">
                            📦 {m.name} ({m.sizeGB} GB)
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2 items-center">
                      <input
                        type="text"
                        value={localCustomUrl}
                        onChange={e => {
                          setLocalCustomUrl(e.target.value);
                          if (typeof window !== 'undefined') localStorage.setItem('v0id_local_url', e.target.value);
                        }}
                        placeholder="URL opcional (ex: http://127.0.0.1:11434/v1 ou http://192.168.1.50:1234/v1)"
                        className="flex-1 min-w-[240px] bg-[#0a0a10] border border-white/[0.1] focus:border-amber-500/50 rounded-lg px-3 py-1.5 text-xs text-gray-200 font-mono outline-none"
                      />
                      {localModels.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setChatMode('local_ai');
                            if (typeof window !== 'undefined') localStorage.setItem('v0id_chat_mode', 'local_ai');
                            setActiveView('chat');
                          }}
                          className="text-xs px-3 py-1.5 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/35 text-emerald-200 border border-emerald-500/30 cursor-pointer"
                        >
                          Usar no Chat →
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2 text-[10px] font-mono text-gray-400">
                      {localEngines.map(eng => (
                        <span key={eng.baseUrl} className={`px-2 py-0.5 rounded border ${eng.online ? 'border-emerald-500/30 text-emerald-300 bg-emerald-500/10' : 'border-white/[0.06] text-gray-500 bg-[#0c0c12]'}`}>
                          {eng.online ? '●' : '○'} {eng.engine} ({eng.count})
                        </span>
                      ))}
                      {localModels.length === 0 && (
                        <span className="text-gray-500 font-sans">
                          Dica: instale o Ollama e rode <code className="text-amber-300 font-mono">ollama pull qwen2.5-coder:7b</code> ou ative o Local Server no LM Studio.
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="text-xs text-gray-400">
                    Estas regras e modos controlam diretamente o prompt e o roteamento do agente em cada mensagem enviada.
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {RULE_CARDS.map(item => {
                      const active = toggles[item.key];
                      return (
                        <div
                          key={item.key}
                          onClick={() => toggleSwitch(item.key)}
                          className={`p-4 rounded-xl border transition cursor-pointer flex flex-col justify-between ${
                            active
                              ? 'bg-[#151520] border-amber-500/40'
                              : 'bg-[#101016] border-white/[0.07] opacity-75 hover:opacity-100'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-white">{item.label}</span>
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] text-gray-400 font-mono">{item.tag}</span>
                            </div>
                            <span className={`text-[10px] px-2 py-0.5 rounded-full font-mono font-bold ${
                              active ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40' : 'bg-white/[0.06] text-gray-500'
                            }`}>
                              {active ? 'ON' : 'OFF'}
                            </span>
                          </div>
                          <p className="text-[11px] text-gray-400 leading-relaxed">{item.desc}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
                <PluginsMcpAuditView activeProject={currentProjectObj.name} projectId={selectedProjectId} embedded />
              </div>
            )}
          </div>
        )}

        {activeView === 'automations' && (
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[#0a0a0f]">
            <header className="h-12 px-5 border-b border-white/[0.08] flex items-center justify-between shrink-0 bg-[#0d0d13]">
              <div className="flex items-center gap-3">
                {!sidebarOpen && (
                  <button type="button" onClick={() => setSidebarOpen(true)} className="text-gray-400 hover:text-white p-1 cursor-pointer">◧</button>
                )}
                <h2 className="text-sm font-semibold text-white">Automações & Workflows em Background</h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveView('chat')}
                className="text-xs text-gray-400 hover:text-white px-3 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] cursor-pointer"
              >
                Voltar ao Chat
              </button>
            </header>
            <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
              <AutomationsView activeProject={currentProjectObj.name} projectId={selectedProjectId} />
            </div>
          </div>
        )}

        {activeView === 'chat' && (
          <>
            {/* Top Bar Única e Limpa (48px) */}
            <header className="h-12 px-3 sm:px-4 border-b border-white/[0.08] bg-[#0d0d13] flex items-center justify-between gap-2 overflow-hidden shrink-0">
              <div className="flex items-center gap-2 flex-1 min-w-0 overflow-hidden">
                {!sidebarOpen && (
                  <button
                    type="button"
                    onClick={() => setSidebarOpen(true)}
                    title="Abrir barra lateral"
                    className="text-gray-400 hover:text-white p-1.5 rounded-lg hover:bg-white/[0.06] text-xs cursor-pointer shrink-0"
                  >
                    ◧
                  </button>
                )}
                <span className="text-xs font-semibold text-gray-100 truncate">
                  {activeSessionObj?.title || (selectedProjectId === 'global' ? 'Chat Normal' : currentProjectObj.name)}
                </span>
                {selectedProjectId !== 'global' && (
                  <button
                    type="button"
                    onClick={() => handleOpenFolderInExplorer()}
                    title={currentProjectObj.folderPath || 'Abrir pasta no Windows Explorer'}
                    className="hidden xl:flex text-[11px] bg-white/[0.05] hover:bg-white/[0.1] text-gray-300 border border-white/[0.08] px-2.5 py-1 rounded-lg items-center gap-1.5 cursor-pointer max-w-[220px] shrink-0"
                  >
                    <span>📁</span>
                    <span className="font-mono text-[10px] truncate">{currentProjectObj.folderPath || currentProjectObj.name}</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {hibernations.length > 0 && (
                  <button
                    type="button"
                    onClick={handleWakeProviders}
                    title={`Provedores em cooldown (429): ${hibernations.map(h => h.provider).join(', ')} — clique para acordar`}
                    className="flex text-[11px] px-2 py-1 rounded-lg transition items-center gap-1 cursor-pointer border bg-amber-950/50 hover:bg-amber-900/60 text-amber-300 border-amber-600/40 font-mono"
                  >
                    <span>⏳</span>
                    <span className="hidden sm:inline">{hibernations.length} cooldown</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setJulesOpen(true)}
                  title="Delegar tarefa assíncrona ou Pull Request ao Google Jules"
                  className="flex text-xs px-2 py-1 rounded-lg transition items-center gap-1 cursor-pointer border bg-indigo-950/50 hover:bg-indigo-900/60 text-indigo-300 border-indigo-700/50"
                >
                  <span>☁️</span>
                  <span className="hidden sm:inline font-mono text-[11px]">Jules</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setActiveView('customizations'); setCustomTab('plugins'); }}
                  title="Abrir Gateway MCP & Plugins"
                  className={`flex text-xs px-2 py-1 rounded-lg transition items-center gap-1 cursor-pointer border ${
                    mcpSummary.connectedServers > 0
                      ? 'bg-emerald-950/50 text-emerald-300 border-emerald-700/50'
                      : 'bg-white/[0.04] hover:bg-white/[0.08] text-gray-300 border-white/[0.08]'
                  }`}
                >
                  <span>🔌</span>
                  <span className="hidden sm:inline font-mono text-[11px]">
                    {mcpSummary.connectedServers > 0 ? `MCP (${mcpSummary.liveMcpToolCount})` : 'MCP'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = !filesPanelOpen;
                    setFilesPanelOpen(next);
                    if (next && selectedProjectId !== 'global') loadRepoFiles(selectedProjectId);
                  }}
                  className={`text-xs px-2.5 py-1 rounded-lg transition flex items-center gap-1.5 cursor-pointer border ${
                    filesPanelOpen
                      ? 'bg-amber-500/15 text-amber-200 border-amber-500/35'
                      : 'bg-white/[0.04] hover:bg-white/[0.08] text-gray-300 border-white/[0.08]'
                  }`}
                >
                  <span>📑</span>
                  <span>Arquivos</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDiffModalOpen(true)}
                  className="text-xs px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] text-gray-300 border border-white/[0.08] cursor-pointer"
                >
                  Diffs
                </button>
                <button
                  type="button"
                  onClick={() => setTerminalOpen(prev => !prev)}
                  className={`text-xs px-2.5 py-1 rounded-lg cursor-pointer border ${
                    terminalOpen
                      ? 'bg-white/[0.14] text-white border-white/[0.2]'
                      : 'bg-white/[0.04] hover:bg-white/[0.08] text-gray-300 border-white/[0.08]'
                  }`}
                >
                  Terminal
                </button>
                {messages.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const md = messages.map(m => `### ${m.sender} (${m.time})\n\n${m.text}\n`).join('\n---\n\n');
                        const blob = new Blob([`# ${activeSessionObj?.title || currentProjectObj.name}\n\n${md}`], { type: 'text/markdown;charset=utf-8' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `chat_${projectSlug}_${Date.now()}.md`;
                        a.click();
                        URL.revokeObjectURL(url);
                      }}
                      title="Exportar conversa em Markdown (.md)"
                      className="text-xs px-2 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-gray-300 border border-white/[0.08] cursor-pointer"
                    >
                      ⬇️
                    </button>
                    <button
                      type="button"
                      onClick={markLastGold}
                      title="Aprovar última resposta como padrão GOLD"
                      className="text-xs px-2 py-1 rounded-lg bg-white/[0.04] hover:bg-amber-500/20 text-amber-300 border border-white/[0.08] cursor-pointer"
                    >
                      ⭐
                    </button>
                  </>
                )}
              </div>
            </header>

            {/* Feed de Mensagens */}
            <div ref={chatScrollRef} className="flex-1 overflow-y-auto px-4 py-6">
              {messages.length === 0 && !isThinking ? (
                <div className="max-w-2xl mx-auto h-full flex flex-col items-center justify-center text-center space-y-5 py-12">
                  <div className="w-12 h-12 rounded-2xl bg-[#151520] border border-white/[0.08] flex items-center justify-center">
                    <BlackHoleIcon className="w-7 h-7 text-amber-400" />
                  </div>
                  <div className="space-y-1.5">
                    <h1 className="text-lg font-semibold text-white">
                      {selectedProjectId === 'global' ? 'Como posso ajudar?' : `Trabalhando em ${currentProjectObj.name}`}
                    </h1>
                    <p className="text-xs text-gray-400">
                      {selectedProjectId === 'global'
                        ? 'Chat livre com acesso à web, terminal e imagem — ou abra uma pasta do seu computador.'
                        : `${currentProjectObj.folderPath || 'Repositório ativo'} • Use @ para arquivos, # para símbolos e / para comandos.`}
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full max-w-xl">
                    {quickPrompts.map((qp, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => {
                          if ('action' in qp && qp.action) qp.action();
                          else if ('text' in qp && qp.text) {
                            setInputVal(qp.text);
                            setTimeout(() => textareaRef.current?.focus(), 40);
                          }
                        }}
                        className="text-left px-3.5 py-2.5 rounded-xl bg-[#13131b] hover:bg-[#1a1a25] border border-white/[0.07] text-xs text-gray-300 hover:text-white transition cursor-pointer"
                      >
                        {qp.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="max-w-3xl mx-auto space-y-6">
                  {messages.map((m, idx) => {
                    const isUser = m.sender.includes('Você');
                    const isLastAssistant = !isUser && idx === messages.length - 1;

                    if (isUser) {
                      return (
                        <div key={idx} className="flex justify-end group">
                          <div className="max-w-[82%] bg-[#181824] border border-white/[0.09] text-gray-100 rounded-2xl rounded-br-sm px-4 py-3 text-xs leading-relaxed">
                            <MarkdownRenderer content={m.text} onCopyCode={c => copyToClipboard(c, 'Código copiado!')} />
                            <div className="mt-1.5 flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 transition text-[10px] text-gray-500">
                              <button type="button" onClick={() => setInputVal(m.text)} className="hover:text-white cursor-pointer">Editar</button>
                              <button type="button" onClick={() => copyToClipboard(m.text)} className="hover:text-white cursor-pointer">Copiar</button>
                            </div>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div key={idx} className="group space-y-2">
                        <div className="flex items-center gap-2 text-[11px] text-gray-500">
                          <BlackHoleIcon className="w-3.5 h-3.5 text-amber-400" />
                          <span className="font-medium text-gray-400">{m.sender}</span>
                          <span>•</span>
                          <span>{m.time}</span>
                          {m.isGold && (
                            <span className="text-[10px] text-amber-300 bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 rounded">GOLD</span>
                          )}
                          {(() => {
                            const tags = new Set<string>(Array.isArray(m.specialists) ? m.specialists : []);
                            if (Array.isArray(m.toolResults)) {
                              for (const tr of m.toolResults) {
                                const tn = String(tr?.tool || '');
                                if (tn.startsWith('mcp__rea_reverse_mcp__')) tags.add('REA');
                                else if (tn === 'godot_studio') tags.add('Godot');
                                else if (tn === 'blender_studio') tags.add('Blender');
                              }
                            }
                            return Array.from(tags).map(tag => (
                              <span
                                key={tag}
                                className={`text-[10px] px-1.5 py-0.5 rounded border font-mono ${
                                  tag === 'REA'
                                    ? 'text-purple-300 bg-purple-500/15 border-purple-500/30'
                                    : tag === 'Godot'
                                      ? 'text-sky-300 bg-sky-500/15 border-sky-500/30'
                                      : 'text-orange-300 bg-orange-500/15 border-orange-500/30'
                                }`}
                              >
                                {tag === 'REA' ? '🔬 REA' : tag === 'Godot' ? '🎮 Godot' : '🎨 Blender'}
                              </span>
                            ));
                          })()}
                          <div className="opacity-0 group-hover:opacity-100 transition flex items-center gap-2 ml-2">
                            <button type="button" onClick={() => copyToClipboard(m.text)} className="hover:text-white cursor-pointer">Copiar</button>
                            {isLastAssistant && !isThinking && (
                              <button type="button" onClick={handleRegenerate} className="hover:text-white cursor-pointer">Regenerar</button>
                            )}
                          </div>
                        </div>

                        {m.toolResults && m.toolResults.length > 0 && (
                          <details className="rounded-xl border border-white/[0.07] bg-[#101017] text-[11px]">
                            <summary className="px-3 py-1.5 cursor-pointer text-gray-400 hover:text-gray-200 font-mono flex items-center justify-between select-none">
                              <span>{m.toolResults.length} ação(ões) executada(s)</span>
                              <span className="text-[10px] text-gray-600">Detalhes</span>
                            </summary>
                            <div className="p-2.5 space-y-1.5 font-mono text-[10px] border-t border-white/[0.06] max-h-60 overflow-y-auto">
                              {m.toolResults.map((t: any, tidx: number) => (
                                <div key={tidx} className="bg-[#0a0a0f] p-2 rounded-lg border border-white/[0.05]">
                                  <div className="text-amber-300 font-semibold">{formatToolBadge(t)}</div>
                                  {t.result && typeof t.result === 'string' && (
                                    <pre className="text-gray-400 mt-1 whitespace-pre-wrap max-h-24 overflow-y-auto text-[10px] leading-tight">
                                      {t.result.slice(0, 900)}
                                    </pre>
                                  )}
                                  {t.error && <div className="text-rose-400 mt-1">Erro: {t.error}</div>}
                                  {t.result && typeof t.result === 'string' && t.result.includes('[SNAPSHOT:') && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const match = (t.result as string).match(/\[SNAPSHOT:([a-zA-Z0-9_]+)\]/);
                                        if (match) handleRollbackSnapshot(match[1]);
                                      }}
                                      className="mt-1.5 text-[10px] bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded cursor-pointer"
                                    >
                                      ↩ Reverter alteração
                                    </button>
                                  )}
                                </div>
                              ))}
                            </div>
                          </details>
                        )}

                        <div className="text-sm leading-relaxed text-gray-200 pl-0.5">
                          <MarkdownRenderer content={m.text} onCopyCode={c => copyToClipboard(c, 'Código copiado!')} />
                        </div>
                      </div>
                    );
                  })}

                  {liveToolSteps.length > 0 && (
                    <div className="rounded-xl border border-white/[0.09] bg-[#111119] p-3 font-mono text-xs space-y-1.5">
                      <div className="text-[11px] text-amber-300 font-semibold flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
                        <span>Executando ({liveToolSteps.length})</span>
                      </div>
                      {liveToolSteps.map((step, sIdx) => {
                        const target = step.args?.filePath || step.args?.path || step.args?.query || step.args?.command || step.args?.url || '';
                        return (
                          <div key={sIdx} className="flex items-center justify-between text-[11px] py-1 px-2 rounded-lg bg-[#0b0b11]">
                            <div className="flex items-center gap-2 truncate">
                              <span className={step.status === 'running' ? 'text-amber-400' : step.status === 'error' ? 'text-rose-400' : 'text-emerald-400'}>
                                {step.status === 'running' ? '⋯' : step.status === 'error' ? '✕' : '✓'}
                              </span>
                              <span className="text-gray-200 font-semibold">{step.tool}</span>
                              {target && <span className="text-gray-500 truncate max-w-sm">{String(target).slice(0, 60)}</span>}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {pendingApproval && (
                    <div className="rounded-xl border border-amber-500/45 bg-[#191512] p-3.5 space-y-2.5 shadow-xl">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-amber-300 flex items-center gap-1.5">
                          <span>⚠️</span>
                          <span>Confirmação necessária — {pendingApproval.reason}</span>
                        </span>
                        <span className="text-[10px] font-mono text-gray-500">{pendingApproval.tool}</span>
                      </div>
                      <pre className="bg-[#0b0b10] border border-white/[0.08] rounded-lg px-3 py-2 text-[11px] font-mono text-amber-100 whitespace-pre-wrap break-all">
                        {pendingApproval.command}
                      </pre>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => handleApprovalDecision(false)}
                          className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/[0.06] hover:bg-rose-500/20 text-gray-300 hover:text-rose-200 border border-white/[0.08] cursor-pointer transition"
                        >
                          Recusar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApprovalDecision(true)}
                          className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-white cursor-pointer transition"
                        >
                          Aprovar e Executar
                        </button>
                      </div>
                    </div>
                  )}

                  {isThinking && liveToolSteps.length === 0 && !pendingApproval && (
                    <div className="flex items-center gap-2 text-xs text-gray-400">
                      <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                      <span>Pensando...</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Terminal Integrado */}
            <IntegratedTerminalDrawer
              isOpen={terminalOpen}
              onClose={() => setTerminalOpen(false)}
              projectId={selectedProjectId}
              projectName={currentProjectObj.name}
              projectPath={currentProjectObj.folderPath}
            />

            {/* Composer Estilo Antigravity */}
            <div className="px-4 pb-4 pt-2 shrink-0">
              <div className="max-w-3xl mx-auto">
                {attachments.length > 0 && (
                  <div className="flex items-center gap-2 flex-wrap mb-2">
                    {attachments.map((att, i) => (
                      <div key={i} className="flex items-center gap-1.5 bg-[#161620] border border-white/[0.1] text-gray-200 text-[11px] px-2.5 py-1 rounded-lg">
                        {att.type?.startsWith('image/') || (typeof att.content === 'string' && att.content.startsWith('data:image/')) ? (
                          <img src={att.content} alt={att.name} className="w-4 h-4 rounded object-cover" />
                        ) : (
                          <span>📄</span>
                        )}
                        <span className="font-mono max-w-[180px] truncate">{att.name}</span>
                        <button type="button" onClick={() => setAttachments(prev => prev.filter((_, idx) => idx !== i))} className="text-gray-500 hover:text-rose-400 cursor-pointer">✕</button>
                      </div>
                    ))}
                  </div>
                )}

                <div
                  className="relative bg-[#14141c] border border-white/[0.1] focus-within:border-amber-500/45 rounded-2xl p-3 shadow-xl transition"
                >
                  {/* Popover @arquivo */}
                  {mentionQuery !== null && mentionSuggestions.length > 0 && (
                    <div className="absolute bottom-full mb-2 left-0 w-80 sm:w-96 bg-[#14141e] border border-white/[0.12] rounded-xl shadow-2xl p-1.5 z-50 font-mono max-h-56 overflow-y-auto">
                      <div className="text-[10px] font-semibold text-gray-400 px-2 py-1 border-b border-white/[0.06] mb-1 flex justify-between">
                        <span>Arquivos (@)</span>
                        <span className="font-sans text-gray-600">Enter</span>
                      </div>
                      {mentionSuggestions.map((s, idx) => (
                        <div
                          key={idx}
                          onClick={() => insertMention(s.relativePath)}
                          className={`px-2 py-1.5 rounded-lg text-xs flex items-center justify-between cursor-pointer ${
                            idx === mentionIndex ? 'bg-amber-500/20 text-amber-200' : 'text-gray-300 hover:bg-white/[0.05]'
                          }`}
                        >
                          <span className="truncate">{s.isDir ? '📁' : '📄'} {s.relativePath}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Popover #simbolo */}
                  {symbolQuery !== null && symbolSuggestions.length > 0 && (
                    <div className="absolute bottom-full mb-2 left-0 w-80 sm:w-96 bg-[#14141e] border border-white/[0.12] rounded-xl shadow-2xl p-1.5 z-50 font-mono max-h-56 overflow-y-auto">
                      <div className="text-[10px] font-semibold text-gray-400 px-2 py-1 border-b border-white/[0.06] mb-1">Símbolos AST (#)</div>
                      {symbolSuggestions.map((s, idx) => (
                        <div
                          key={idx}
                          onClick={() => insertSymbolMention(s.label)}
                          className={`px-2 py-1.5 rounded-lg text-xs flex items-center justify-between cursor-pointer ${
                            idx === symbolIndex ? 'bg-amber-500/20 text-amber-200' : 'text-gray-300 hover:bg-white/[0.05]'
                          }`}
                        >
                          <span className="truncate font-semibold">{s.label} <span className="text-gray-500 font-normal">{s.file}</span></span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Popover /comando */}
                  {slashQuery !== null && slashSuggestions.length > 0 && (
                    <div className="absolute bottom-full mb-2 left-0 w-80 sm:w-96 bg-[#14141e] border border-white/[0.12] rounded-xl shadow-2xl p-1.5 z-50 max-h-56 overflow-y-auto">
                      {slashSuggestions.map((s, idx) => (
                        <div
                          key={idx}
                          onClick={() => insertSlashCommand(s.cmd)}
                          className={`px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between cursor-pointer ${
                            idx === slashIndex ? 'bg-amber-500/20 text-amber-200' : 'text-gray-300 hover:bg-white/[0.05]'
                          }`}
                        >
                          <span className="font-mono font-semibold text-amber-300">{s.icon} {s.cmd}</span>
                          <span className="text-[10px] text-gray-400 truncate max-w-[180px] ml-2">{s.desc}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <input
                    type="file"
                    ref={fileInputRef}
                    multiple
                    onChange={e => e.target.files && handleFiles(e.target.files)}
                    className="hidden"
                  />

                  <textarea
                    ref={textareaRef}
                    rows={1}
                    value={inputVal}
                    onChange={handleInputChange}
                    onPaste={handlePaste}
                    onKeyDown={handleComposerKeyDown}
                    placeholder={selectedProjectId === 'global'
                      ? 'Pergunte qualquer coisa, cole um print ou digite / ...'
                      : `Peça algo em ${currentProjectObj.name} (@arquivo, #símbolo, /comando)...`}
                    className="w-full bg-transparent text-sm text-gray-100 placeholder-gray-500 outline-none resize-none max-h-40 min-h-[28px] leading-relaxed"
                  />

                  {/* Barra Interna Inferior do Composer */}
                  <div className="flex items-center justify-between pt-2 mt-1.5 border-t border-white/[0.06]">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="text-[11px] text-gray-400 hover:text-white px-2 py-1 rounded-lg hover:bg-white/[0.06] cursor-pointer"
                        title="Anexar arquivo ou imagem"
                      >
                        📎 Anexar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (selectedProjectId === 'global') {
                            openLinkModal();
                          } else {
                            setFilesPanelOpen(prev => !prev);
                            loadRepoFiles(selectedProjectId);
                          }
                        }}
                        className="text-[11px] text-gray-400 hover:text-white px-2 py-1 rounded-lg hover:bg-white/[0.06] cursor-pointer"
                        title={selectedProjectId === 'global' ? 'Abrir pasta do computador' : 'Selecionar arquivos do projeto'}
                      >
                        @ Arquivos
                      </button>
                      <select
                        value={chatMode}
                        onChange={e => {
                          const next = e.target.value;
                          setChatMode(next);
                          if (typeof window !== 'undefined') localStorage.setItem('v0id_chat_mode', next);
                          if (next === 'local_ai') loadLocalModels();
                        }}
                        className="bg-[#1b1b26] border border-white/[0.07] text-[11px] text-gray-300 rounded-lg px-2 py-1 outline-none cursor-pointer"
                      >
                        <option value="local" className="bg-[#14141c]">OmniRoute V0id (Auto: APIs + Local)</option>
                        <option value="local_ai" className="bg-[#14141c]">IA Local / Proxy (Ollama / LM Studio / OmniRoute)</option>
                      </select>
                      {chatMode === 'local_ai' && (
                        localModels.length > 0 ? (
                          <div className="flex items-center gap-1">
                            <select
                              value={selectedLocalModelId}
                              onChange={e => {
                                setSelectedLocalModelId(e.target.value);
                                if (typeof window !== 'undefined') localStorage.setItem('v0id_local_model', e.target.value);
                              }}
                              className="bg-[#17221d] border border-emerald-500/30 text-[11px] text-emerald-200 rounded-lg px-2 py-1 outline-none cursor-pointer max-w-[200px]"
                            >
                              {localModels.map(m => (
                                <option key={m.id} value={m.id} className="bg-[#14141c] text-gray-200">{m.label}</option>
                              ))}
                            </select>
                            {localEngine.running && (
                              <button
                                type="button"
                                onClick={() => handleToggleLocalEngine()}
                                disabled={localEngineBusy}
                                title={`Desligar motor local (${localEngine.backend}) para liberar RAM`}
                                className="text-[10px] px-2 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 cursor-pointer"
                              >
                                ⏹️
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => { loadLocalEngineStatus(); loadLocalModels(); }}
                              title="Atualizar modelos locais"
                              className="text-[11px] text-gray-400 hover:text-white px-1.5 py-1 rounded-lg hover:bg-white/[0.06] cursor-pointer"
                            >
                              {localModelsLoading ? '…' : '↻'}
                            </button>
                          </div>
                        ) : localEngine.runtimeInstalled && localEngine.models.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => handleToggleLocalEngine(localEngine.models[0]?.filename)}
                            disabled={localEngineBusy}
                            className="text-[10px] px-2.5 py-1 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 text-emerald-200 border border-emerald-500/40 font-semibold cursor-pointer"
                          >
                            {localEngineBusy ? '⏳ Ligando Qwen3...' : `▶️ Ligar ${localEngine.models[0]?.name}`}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => { setActiveView('customizations'); setCustomTab('rules'); loadLocalEngineStatus(); loadLocalModels(); }}
                            title="Nenhum motor local detectado — clique para configurar"
                            className="text-[10px] px-2 py-1 rounded-lg bg-rose-500/15 text-rose-300 border border-rose-500/30 cursor-pointer"
                          >
                            {localModelsLoading ? 'Detectando...' : 'IA Local offline • Configurar'}
                          </button>
                        )
                      )}
                      {activeRulePills.map(label => (
                        <button
                          key={label}
                          type="button"
                          onClick={() => setActiveView('customizations')}
                          className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/25 cursor-pointer"
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <div>
                      {isThinking ? (
                        <button
                          type="button"
                          onClick={handleStop}
                          className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer"
                        >
                          ■ Parar
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => sendMessage()}
                          disabled={!inputVal.trim() && attachments.length === 0}
                          className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                            !inputVal.trim() && attachments.length === 0
                              ? 'bg-white/[0.06] text-gray-600 cursor-not-allowed'
                              : 'bg-amber-600 hover:bg-amber-500 text-white'
                          }`}
                        >
                          ↑
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </main>

      {/* 3. PAINEL DIREITO RECOLHÍVEL: ÁRVORE DE ARQUIVOS & PREVIEW */}
      {activeView === 'chat' && filesPanelOpen && (
        <ProjectFileTree
          projectId={selectedProjectId}
          projectName={currentProjectObj.name}
          folderPath={currentProjectObj.folderPath}
          files={repoFiles}
          loading={repoFilesLoading}
          onRefresh={() => loadRepoFiles(selectedProjectId)}
          onAddMention={addFileMention}
          onOpenExternal={handleOpenFileInWindows}
          onOpenFolderInExplorer={() => handleOpenFolderInExplorer()}
          onOpenFolderPicker={openLinkModal}
          onClose={() => setFilesPanelOpen(false)}
        />
      )}

      {/* Modal Visual de Diffs & Snapshots */}
      <VisualDiffModal
        isOpen={diffModalOpen}
        onClose={() => setDiffModalOpen(false)}
        projectId={selectedProjectId}
        projectName={currentProjectObj.name}
        onRollback={handleRollbackSnapshot}
      />

      {/* Drawer Google Jules (API v1alpha) */}
      <JulesDrawer
        open={julesOpen}
        onClose={() => setJulesOpen(false)}
        activeProject={currentProjectObj.name}
        projectId={selectedProjectId}
        initialPrompt={inputVal}
      />
    </div>
  );
}
