import React, { useState, useRef, useEffect, useCallback } from 'react';
import dynamic from 'next/dynamic';
import MarkdownRenderer from '../MarkdownRenderer';
import { useStudioChat } from '../../lib/useStudioChat';

const Model3DViewer = dynamic(() => import('../Model3DViewer'), { ssr: false });

interface EngineInstallState {
  state: 'idle' | 'downloading' | 'extracting' | 'done' | 'error';
  percent: number;
  downloadedMB: number;
  totalMB: number;
  message: string;
  error: string | null;
}

interface GodotRunState {
  running: boolean;
  pid: number | null;
  exitCode: number | null;
  logs: string[];
  errors: string[];
}

interface GodotWorkspace {
  exists: boolean;
  hasProjectGodot: boolean;
  projectName: string;
  mainScene: string;
  scenes: string[];
  scripts: string[];
  models: string[];
  blends: string[];
  shaders: string[];
  configs: string[];
}

interface ParsedTscnNode {
  name: string;
  type: string;
  parent: string | null;
  depth: number;
  instancePath: string | null;
  scriptPath: string | null;
  transform: string | null;
}

interface ParsedTscn {
  extResources: Array<{ id: string; type: string; path: string }>;
  nodes: ParsedTscnNode[];
}

const EMPTY_WS: GodotWorkspace = {
  exists: false,
  hasProjectGodot: false,
  projectName: '',
  mainScene: '',
  scenes: [],
  scripts: [],
  models: [],
  blends: [],
  shaders: [],
  configs: []
};

export default function GameStudioEngineView({
  activeProject,
  projectId
}: {
  activeProject: string;
  projectId?: string;
}) {
  const projectSlug = (projectId || 'v0id').toLowerCase().trim();
  const [activeTab, setActiveTab] = useState<'godot' | 'blender3d' | 'rea'>('godot');

  // Workspace REAL do disco (Godot + Blender — zero cena demo fake!)
  const [engineDir, setEngineDir] = useState('');
  const [workspace, setWorkspace] = useState<GodotWorkspace>(EMPTY_WS);
  const [hasBridgePlugin, setHasBridgePlugin] = useState(false);

  // Arquivo Godot ativo (.tscn, .gd, .cs, .gdshader, project.godot)
  const [activeFile, setActiveFile] = useState<string>('');
  const [fileContent, setFileContent] = useState<string>('');
  const [savedContent, setSavedContent] = useState<string>('');
  const [parsedScene, setParsedScene] = useState<ParsedTscn | null>(null);
  const [sceneViewMode, setSceneViewMode] = useState<'tree' | 'raw'>('tree');
  const [savingFile, setSavingFile] = useState(false);

  // Assets 3D & Blender reais
  const [selectedModel, setSelectedModel] = useState<string>('');
  const [selectedBlend, setSelectedBlend] = useState<string>('');

  // Motores (Godot 4.3 + Blender)
  const [godotInfo, setGodotInfo] = useState<{ installed: boolean; source: string | null; path: string }>({ installed: false, source: null, path: '' });
  const [blenderInfo, setBlenderInfo] = useState<{ installed: boolean; source: string | null; path: string }>({ installed: false, source: null, path: '' });
  const [installs, setInstalls] = useState<{ godot: EngineInstallState; blender: EngineInstallState }>({
    godot: { state: 'idle', percent: 0, downloadedMB: 0, totalMB: 0, message: '', error: null },
    blender: { state: 'idle', percent: 0, downloadedMB: 0, totalMB: 0, message: '', error: null }
  });
  const [godotRun, setGodotRun] = useState<GodotRunState>({ running: false, pid: null, exitCode: null, logs: [], errors: [] });
  const [initBusy, setInitBusy] = useState(false);

  // Blender Headless & AI 3D
  const [blenderCustomPath, setBlenderCustomPath] = useState('');
  const [isBlenderRunning, setIsBlenderRunning] = useState(false);
  const [blenderOutput, setBlenderOutput] = useState('Selecione um .blend do projeto para exportar .glb, ou gere um modelo 3D com IA via bpy.');
  const [ai3dPrompt, setAi3dPrompt] = useState('');
  const [ai3dName, setAi3dName] = useState('v0id_asset');
  const [isGenerating3d, setIsGenerating3d] = useState(false);

  // REA Lab
  const [reaVersion, setReaVersion] = useState('');
  const [reaAvailable, setReaAvailable] = useState(false);
  const [reaProviders, setReaProviders] = useState<string[]>([]);
  const [reaCommand, setReaCommand] = useState('doctor');
  const [reaTarget, setReaTarget] = useState('');
  const [reaOutput, setReaOutput] = useState('Aguardando comando REA...');
  const [isReaRunning, setIsReaRunning] = useState(false);
  const [isReaSyncing, setIsReaSyncing] = useState(false);

  // Chat & Toast
  const [inputVal, setInputVal] = useState('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const godotConsoleRef = useRef<HTMLPreElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3800);
  }, []);

  const openGodotFile = useCallback(async (relPath: string) => {
    if (!relPath) return;
    try {
      const res = await fetch(`/api/game?action=read_file&projectId=${encodeURIComponent(projectSlug)}&file=${encodeURIComponent(relPath)}`);
      const data = await res.json();
      if (data.success) {
        setActiveFile(relPath);
        setFileContent(data.content || '');
        setSavedContent(data.content || '');
        setParsedScene(data.parsedScene || null);
        setSceneViewMode(relPath.toLowerCase().endsWith('.tscn') ? 'tree' : 'raw');
        setActiveTab('godot');
      } else {
        showToast(`Erro ao ler ${relPath}: ${data.error}`);
      }
    } catch (e: any) {
      showToast(`Falha ao abrir arquivo: ${e.message}`);
    }
  }, [projectSlug, showToast]);

  const refreshStatus = useCallback(async (autoOpenFirst = false) => {
    try {
      const r = await fetch(`/api/game?action=status&projectId=${encodeURIComponent(projectSlug)}`);
      const data = await r.json();
      if (data.engineDir) setEngineDir(data.engineDir);
      setHasBridgePlugin(Boolean(data.hasBridgePlugin));
      if (data.workspace) {
        const ws: GodotWorkspace = data.workspace;
        setWorkspace(ws);
        setSelectedModel(prev => (prev && ws.models.includes(prev) ? prev : ws.models.find(m => /\.(glb|gltf)$/i.test(m)) || ''));
        setSelectedBlend(prev => (prev && ws.blends.includes(prev) ? prev : ws.blends[0] || ''));

        if (autoOpenFirst) {
          const first = ws.scenes[0] || ws.scripts[0] || ws.configs[0] || '';
          if (first) openGodotFile(first);
          else {
            setActiveFile('');
            setFileContent('');
            setSavedContent('');
            setParsedScene(null);
          }
        }
      }
      if (data.godot) setGodotInfo({ installed: !!data.godot.installed, source: data.godot.source || null, path: data.godot.path || '' });
      if (data.blender) setBlenderInfo({ installed: !!data.blender.installed, source: data.blender.source || null, path: data.blender.path || '' });
      if (data.installs) setInstalls(data.installs);
      if (data.godotRun) setGodotRun(data.godotRun);
    } catch {}
  }, [projectSlug, openGodotFile]);

  useEffect(() => {
    refreshStatus(true);
    fetch('/api/rea?action=status')
      .then(r => r.json())
      .then(data => {
        setReaAvailable(!!data.available);
        setReaVersion(data.version || '');
        setReaProviders(Array.isArray(data.providers) ? data.providers : []);
      })
      .catch(() => {});
  }, [refreshStatus]);

  // Polling leve ONLY enquanto Godot está rodando ou instalador portátil está baixando
  const isInstalling =
    installs.godot.state === 'downloading' ||
    installs.godot.state === 'extracting' ||
    installs.blender.state === 'downloading' ||
    installs.blender.state === 'extracting';

  useEffect(() => {
    if (!godotRun.running && !isInstalling) return;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/game?action=godot_logs&projectId=${encodeURIComponent(projectSlug)}`);
        const data = await res.json();
        if (data.success) {
          if (data.godotRun) setGodotRun(data.godotRun);
          if (data.installs) setInstalls(data.installs);
          if (data.godot) setGodotInfo({ installed: !!data.godot.installed, source: data.godot.source || null, path: data.godot.guiExe || '' });
          if (data.blender) setBlenderInfo({ installed: !!data.blender.installed, source: data.blender.source || null, path: data.blender.path || '' });
        }
      } catch {}
    }, 1500);
    return () => clearInterval(timer);
  }, [godotRun.running, isInstalling, projectSlug]);

  useEffect(() => {
    if (godotConsoleRef.current) godotConsoleRef.current.scrollTop = godotConsoleRef.current.scrollHeight;
  }, [godotRun.logs]);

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
    sessionId: `game_studio_${projectSlug}`,
    greetingSender: 'V0id Game Hub',
    greeting: `Central integrada **Godot 4.3 + Blender + 3D Viewer** conectada aos arquivos reais de **${activeProject}** (\`${projectSlug}\`). Peça scripts GDScript, cenas \`.tscn\`, shaders ou ajustes direto no projeto.`,
    onTurnComplete: () => {
      refreshStatus(false);
      if (activeFile) openGodotFile(activeFile);
    }
  });

  useEffect(() => {
    if (chatScrollRef.current) chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
  }, [messages, isThinking, liveSteps, pendingApproval]);

  const handleInstallEngine = async (engine: 'godot' | 'blender') => {
    const res = await fetch('/api/game?action=install_engine', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ engine })
    });
    const data = await res.json();
    if (data.installs) setInstalls(data.installs);
    showToast(data.message || data.error || 'Download iniciado!');
  };

  const handleInitGodotProject = async (dimension: '3d' | '2d') => {
    setInitBusy(true);
    try {
      const res = await fetch('/api/game?action=init_godot_project', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: projectSlug, projectName: activeProject, dimension })
      });
      const data = await res.json();
      showToast(data.success ? data.message : `Erro: ${data.error}`);
      if (data.success) await refreshStatus(true);
    } finally {
      setInitBusy(false);
    }
  };

  const handleInstallBridge = async () => {
    const res = await fetch('/api/game?action=install_bridge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId: projectSlug })
    });
    const data = await res.json();
    showToast(data.success ? data.message : `Erro: ${data.error}`);
    if (data.success) setHasBridgePlugin(true);
  };

  const handleSaveFile = async () => {
    if (!activeFile) return;
    setSavingFile(true);
    try {
      const res = await fetch('/api/game?action=save_file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: projectSlug, file: activeFile, content: fileContent })
      });
      const data = await res.json();
      if (data.success) {
        setSavedContent(fileContent);
        if (data.parsedScene) setParsedScene(data.parsedScene);
        showToast(data.message);
      } else {
        showToast(`Erro ao salvar: ${data.error}`);
      }
    } finally {
      setSavingFile(false);
    }
  };

  const handleRunGodot = async () => {
    const res = await fetch('/api/game?action=run_godot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId: projectSlug })
    });
    const data = await res.json();
    if (data.godotRun) setGodotRun(data.godotRun);
    showToast(data.success ? data.message : `Godot: ${data.error}`);
  };

  const handleStopGodot = async () => {
    const res = await fetch('/api/game?action=stop_godot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId: projectSlug })
    });
    const data = await res.json();
    if (data.godotRun) setGodotRun(data.godotRun);
    showToast(data.message || 'Godot parado.');
  };

  const handleOpenGodotEditor = async (scenePath?: string) => {
    const targetScene = scenePath || (activeFile.endsWith('.tscn') ? activeFile : workspace.scenes[0] || '');
    const res = await fetch('/api/game?action=open_godot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId: projectSlug, scene: targetScene })
    });
    const data = await res.json();
    showToast(data.success ? data.message : `Erro: ${data.error}`);
  };

  const handleInstallBlenderAddon = async () => {
    setIsBlenderRunning(true);
    try {
      const res = await fetch('/api/game?action=install_blender_addon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customPath: blenderCustomPath.trim() || undefined })
      });
      const data = await res.json();
      setBlenderOutput(data.output || data.message || data.error || '');
      showToast(data.success ? data.message : `Erro: ${data.error}`);
    } finally {
      setIsBlenderRunning(false);
    }
  };

  const handleBlenderAction = async (actionType: 'open' | 'run_pipeline', opts?: { blendFile?: string; glbFile?: string }) => {
    setIsBlenderRunning(true);
    try {
      const res = await fetch('/api/game?action=blender_action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actionType,
          customPath: blenderCustomPath.trim() || undefined,
          projectId: projectSlug,
          blendFile: opts?.blendFile ?? (selectedBlend || undefined),
          glbFile: opts?.glbFile
        })
      });
      const data = await res.json();
      if (data.output) setBlenderOutput(data.output);
      if (data.success && data.filename) {
        await refreshStatus(false);
        setSelectedModel(data.filename);
        setActiveTab('blender3d');
      }
      showToast(data.success ? (data.message || `Exportado: ${data.filename}`) : `Erro: ${data.error}`);
    } finally {
      setIsBlenderRunning(false);
    }
  };

  const handleGenerate3DWithAI = async () => {
    if (!ai3dPrompt.trim() || isGenerating3d) return;
    setIsGenerating3d(true);
    setBlenderOutput('Gerando script bpy via OmniRouter e executando Blender headless...');
    try {
      const res = await fetch('/api/game?action=generate_3d_ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: projectSlug,
          prompt: ai3dPrompt.trim(),
          modelName: ai3dName.trim() || 'v0id_asset',
          customPath: blenderCustomPath.trim() || undefined
        })
      });
      const data = await res.json();
      if (data.success) {
        setBlenderOutput(`✅ Gerado via ${data.provider}: ${data.filename} (${Math.round((data.size || 0) / 1024)} KB)\n\n${data.output || ''}`);
        await refreshStatus(false);
        setSelectedModel(data.filename);
        setAi3dPrompt('');
        showToast(data.message);
      } else {
        setBlenderOutput(`❌ ${data.error}`);
        showToast(`Erro: ${data.error}`);
      }
    } finally {
      setIsGenerating3d(false);
    }
  };

  const handleSyncRea = async () => {
    setIsReaSyncing(true);
    setReaOutput('Sincronizando fork gmichelucci/rea (git pull --ff-only + npm run compile)...');
    try {
      const res = await fetch('/api/rea?action=sync', { method: 'POST' });
      const data = await res.json();
      setReaOutput(data.output || 'Sincronização finalizada.');
      if (data.version) setReaVersion(data.version);
      showToast(data.success ? `Fork REA atualizado (${data.version || reaVersion})!` : 'Falha ao sincronizar fork REA.');
    } catch (e: any) {
      setReaOutput(`Erro ao sincronizar fork REA: ${e.message}`);
    } finally {
      setIsReaSyncing(false);
    }
  };

  const handleRunRea = async () => {
    setIsReaRunning(true);
    try {
      const res = await fetch('/api/rea?action=analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: projectSlug, command: reaCommand, targetPath: reaTarget.trim() || 'project.godot' })
      });
      const data = await res.json();
      setReaOutput(data.output || data.error || 'Concluído.');
    } finally {
      setIsReaRunning(false);
    }
  };

  const handleSendChat = async (override?: string) => {
    const txt = (override ?? inputVal).trim();
    if (!txt || isThinking) return;
    setInputVal('');
    const ctx = `[CONTEXTO REAL GAME HUB] Pasta Godot: "${engineDir}" | project.godot: ${workspace.hasProjectGodot ? 'SIM' : 'NÃO'} | Arquivo aberto: "${activeFile || 'nenhum'}" | Cenas: ${workspace.scenes.join(', ') || 'nenhuma'} | Modelos 3D: ${workspace.models.join(', ') || 'nenhum'}.\nPedido: ${txt}`;
    await sendMessage(ctx, { displayText: txt });
  };

  const isDirty = fileContent !== savedContent;
  const activeModelUrl = selectedModel
    ? `/api/game?action=model_file&projectId=${encodeURIComponent(projectSlug)}&file=${encodeURIComponent(selectedModel)}`
    : null;

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[#040409] text-gray-200">
      {toastMsg && (
        <div className="fixed top-4 right-4 z-50 bg-indigo-600 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-2xl border border-indigo-400/40">
          {toastMsg}
        </div>
      )}

      {/* Top Bar */}
      <div className="min-h-[3rem] border-b border-[#1c1c2a] px-4 py-2 flex flex-wrap items-center justify-between gap-2 bg-[#07070f] flex-shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-base">🎮</span>
          <h2 className="text-sm font-extrabold text-white">Game Hub — Godot 4.3 + Blender (Arquivos Reais)</h2>
          <span className="text-[10px] font-mono bg-indigo-950 text-indigo-300 border border-indigo-800 px-2 py-0.5 rounded">
            {activeProject}
          </span>
          <span className={`text-[10px] font-mono px-2 py-0.5 rounded border ${godotInfo.installed ? 'bg-emerald-950 text-emerald-300 border-emerald-800' : 'bg-amber-950 text-amber-300 border-amber-800'}`}>
            Godot: {godotInfo.installed ? '4.3 OK' : 'Não instalado'}
          </span>
          <span className={`text-[10px] font-mono px-2 py-0.5 rounded border ${blenderInfo.installed ? 'bg-emerald-950 text-emerald-300 border-emerald-800' : 'bg-amber-950 text-amber-300 border-amber-800'}`}>
            Blender: {blenderInfo.installed ? 'OK' : 'Não instalado'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <div className="bg-[#10101c] p-0.5 rounded-xl border border-[#222236] flex gap-1">
            {[
              { id: 'godot', label: '🌑 Godot 4.3' },
              { id: 'blender3d', label: '🧊 3D & Blender' },
              { id: 'rea', label: '🔬 REA' }
            ].map(t => (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id as any)}
                className={`text-xs px-3 py-1 rounded-lg font-bold transition cursor-pointer ${
                  activeTab === t.id ? 'bg-indigo-600 text-white' : 'text-gray-400 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <button
            onClick={() => refreshStatus(false)}
            className="text-xs bg-[#141422] hover:bg-[#1e1e34] text-gray-300 border border-[#242438] px-2.5 py-1 rounded-xl cursor-pointer"
            title="Reescanear arquivos reais do projeto Godot/Blender"
          >
            ↻
          </button>
        </div>
      </div>

      {/* 3 Colunas Reais */}
      <div className="flex-1 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden min-h-0">
        {/* COLUNA 1: EXPLORER REAL GODOT + BLENDER */}
        <div className="w-full lg:w-64 max-h-52 lg:max-h-none border-b lg:border-b-0 lg:border-r border-[#181826] bg-[#05050b] p-3 flex flex-col overflow-y-auto flex-shrink-0 space-y-3">
          <div className="text-[10px] font-mono text-gray-500 break-all pb-2 border-b border-[#161624]" title={engineDir}>
            📁 {engineDir || 'Pasta não resolvida'}
          </div>

          {!workspace.hasProjectGodot ? (
            <div className="bg-[#0a0a16] border border-[#1f1f34] rounded-xl p-3 space-y-2.5">
              <p className="text-xs font-bold text-amber-300">Nenhum `project.godot` nesta pasta</p>
              <p className="text-[11px] text-gray-400 leading-relaxed">
                Crie um projeto Godot 4.3 limpo aqui, ou selecione no Launcher uma pasta que já contenha seu jogo Godot/Blender.
              </p>
              <button
                disabled={initBusy}
                onClick={() => handleInitGodotProject('3d')}
                className="w-full text-xs bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold py-1.5 rounded-lg cursor-pointer"
              >
                {initBusy ? 'Criando...' : '➕ Novo Godot 4.3 (3D)'}
              </button>
              <button
                disabled={initBusy}
                onClick={() => handleInitGodotProject('2d')}
                className="w-full text-xs bg-[#161626] hover:bg-[#222238] disabled:opacity-50 text-gray-200 border border-[#282842] font-bold py-1.5 rounded-lg cursor-pointer"
              >
                ➕ Novo Godot 4.3 (2D)
              </button>
            </div>
          ) : (
            <>
              {/* Cenas .tscn reais */}
              <div className="space-y-1">
                <div className="text-[10px] font-bold uppercase text-indigo-400">📜 Cenas Godot ({workspace.scenes.length})</div>
                {workspace.scenes.length === 0 ? (
                  <p className="text-[10px] text-gray-500 pl-1">Nenhuma .tscn encontrada</p>
                ) : (
                  workspace.scenes.map(s => (
                    <button
                      key={s}
                      onClick={() => openGodotFile(s)}
                      className={`w-full text-left px-2 py-1 rounded-lg text-[11px] font-mono truncate cursor-pointer ${
                        activeFile === s ? 'bg-indigo-600/30 text-white border border-indigo-500/50' : 'text-gray-300 hover:bg-[#10101e]'
                      }`}
                    >
                      🎬 {s}
                    </button>
                  ))
                )}
              </div>

              {/* Scripts .gd/.cs reais */}
              <div className="space-y-1">
                <div className="text-[10px] font-bold uppercase text-emerald-400">💻 Scripts ({workspace.scripts.length})</div>
                {workspace.scripts.map(sc => (
                  <button
                    key={sc}
                    onClick={() => openGodotFile(sc)}
                    className={`w-full text-left px-2 py-1 rounded-lg text-[11px] font-mono truncate cursor-pointer ${
                      activeFile === sc ? 'bg-emerald-950/60 text-emerald-200 border border-emerald-600/50' : 'text-gray-300 hover:bg-[#10101e]'
                    }`}
                  >
                    📄 {sc}
                  </button>
                ))}
              </div>

              {/* Config / Shaders */}
              {(workspace.configs.length > 0 || workspace.shaders.length > 0) && (
                <div className="space-y-1">
                  <div className="text-[10px] font-bold uppercase text-gray-400">⚙️ Config & Shaders</div>
                  {[...workspace.configs, ...workspace.shaders].map(f => (
                    <button
                      key={f}
                      onClick={() => openGodotFile(f)}
                      className={`w-full text-left px-2 py-1 rounded-lg text-[11px] font-mono truncate cursor-pointer ${
                        activeFile === f ? 'bg-amber-950/60 text-amber-200 border border-amber-600/50' : 'text-gray-400 hover:bg-[#10101e]'
                      }`}
                    >
                      ⚙️ {f}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {/* Modelos 3D .GLB/.GLTF reais */}
          <div className="space-y-1 pt-2 border-t border-[#161624]">
            <div className="text-[10px] font-bold uppercase text-cyan-400">🧊 Modelos 3D ({workspace.models.length})</div>
            {workspace.models.length === 0 ? (
              <p className="text-[10px] text-gray-500 pl-1">Nenhum .glb/.gltf na pasta</p>
            ) : (
              workspace.models.map(m => (
                <button
                  key={m}
                  onClick={() => { setSelectedModel(m); setActiveTab('blender3d'); }}
                  className={`w-full text-left px-2 py-1 rounded-lg text-[11px] font-mono truncate cursor-pointer ${
                    selectedModel === m ? 'bg-cyan-950/60 text-cyan-200 border border-cyan-600/50' : 'text-gray-300 hover:bg-[#10101e]'
                  }`}
                >
                  🧊 {m}
                </button>
              ))
            )}
          </div>

          {/* Projetos Blender .blend reais */}
          <div className="space-y-1 pt-2 border-t border-[#161624]">
            <div className="text-[10px] font-bold uppercase text-orange-400">🎨 Blender (.blend) ({workspace.blends.length})</div>
            {workspace.blends.length === 0 ? (
              <p className="text-[10px] text-gray-500 pl-1">Nenhum .blend na pasta</p>
            ) : (
              workspace.blends.map(b => (
                <button
                  key={b}
                  onClick={() => { setSelectedBlend(b); setActiveTab('blender3d'); }}
                  className={`w-full text-left px-2 py-1 rounded-lg text-[11px] font-mono truncate cursor-pointer ${
                    selectedBlend === b ? 'bg-orange-950/60 text-orange-200 border border-orange-600/50' : 'text-gray-300 hover:bg-[#10101e]'
                  }`}
                >
                  🎨 {b}
                </button>
              ))
            )}
          </div>
        </div>

        {/* COLUNA 2: CENTRO — GODOT REAL / 3D & BLENDER / REA */}
        <div className="flex-1 flex flex-col overflow-hidden min-h-[380px] lg:min-h-0 bg-[#04040a]">
          {/* TAB 1: GODOT 4.3 REAL */}
          {activeTab === 'godot' && (
            <div className="flex-1 flex flex-col overflow-hidden p-4 gap-3">
              {/* Barra de Ações Reais do Godot */}
              <div className="bg-[#090915] border border-[#1d1d30] rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2 flex-shrink-0">
                <div className="flex items-center gap-2 flex-wrap">
                  {!godotInfo.installed ? (
                    <button
                      onClick={() => handleInstallEngine('godot')}
                      disabled={installs.godot.state === 'downloading' || installs.godot.state === 'extracting'}
                      className="text-xs bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold px-3.5 py-1.5 rounded-xl cursor-pointer"
                    >
                      {installs.godot.state === 'downloading' || installs.godot.state === 'extracting'
                        ? `⏳ ${installs.godot.message}`
                        : '⬇️ Instalar Godot 4.3 Portátil'}
                    </button>
                  ) : (
                    <>
                      {godotRun.running ? (
                        <button onClick={handleStopGodot} className="text-xs bg-rose-600 hover:bg-rose-500 text-white font-bold px-3.5 py-1.5 rounded-xl cursor-pointer">
                          ⏹️ Parar Godot (PID {godotRun.pid})
                        </button>
                      ) : (
                        <button
                          onClick={handleRunGodot}
                          disabled={!workspace.hasProjectGodot}
                          className="text-xs bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold px-3.5 py-1.5 rounded-xl cursor-pointer"
                        >
                          ▶️ Rodar Jogo no Godot 4.3
                        </button>
                      )}
                      <button
                        onClick={() => handleOpenGodotEditor()}
                        disabled={!workspace.hasProjectGodot}
                        className="text-xs bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-bold px-3.5 py-1.5 rounded-xl cursor-pointer"
                      >
                        🛠️ Abrir no Godot Editor
                      </button>
                      {workspace.hasProjectGodot && !hasBridgePlugin && (
                        <button onClick={handleInstallBridge} className="text-xs bg-amber-600 hover:bg-amber-500 text-white font-bold px-3 py-1.5 rounded-xl cursor-pointer">
                          🔌 Ativar Live Bridge
                        </button>
                      )}
                    </>
                  )}
                </div>

                {activeFile && (
                  <div className="flex items-center gap-2">
                    {parsedScene && (
                      <div className="flex bg-[#05050b] p-0.5 rounded-lg border border-[#222236]">
                        <button onClick={() => setSceneViewMode('tree')} className={`text-[10px] px-2 py-0.5 rounded font-bold cursor-pointer ${sceneViewMode === 'tree' ? 'bg-indigo-600 text-white' : 'text-gray-400'}`}>
                          🌳 Árvore Godot
                        </button>
                        <button onClick={() => setSceneViewMode('raw')} className={`text-[10px] px-2 py-0.5 rounded font-bold cursor-pointer ${sceneViewMode === 'raw' ? 'bg-indigo-600 text-white' : 'text-gray-400'}`}>
                          📝 .tscn
                        </button>
                      </div>
                    )}
                    <button
                      onClick={handleSaveFile}
                      disabled={!isDirty || savingFile}
                      className="text-xs bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold px-3 py-1 rounded-xl cursor-pointer"
                    >
                      {savingFile ? 'Salvando...' : isDirty ? '💾 Salvar ●' : '✓ Salvo'}
                    </button>
                  </div>
                )}
              </div>

              {/* Inspector Real da Cena .tscn OU Editor de Script .gd */}
              <div className="flex-1 min-h-0 bg-[#070710] border border-[#1a1a2c] rounded-2xl overflow-hidden flex flex-col">
                {!activeFile ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2">
                    <span className="text-3xl">🌑</span>
                    <p className="text-sm font-bold text-gray-200">
                      {workspace.hasProjectGodot
                        ? 'Selecione uma cena (.tscn) ou script (.gd) à esquerda'
                        : 'Nenhum projeto Godot 4.3 aberto nesta pasta'}
                    </p>
                    <p className="text-xs text-gray-500 max-w-md">
                      Aqui aparecem apenas os nós, cenas e scripts reais do seu projeto Godot — sincronizados em tempo real com o Godot Editor via Live Bridge.
                    </p>
                  </div>
                ) : parsedScene && sceneViewMode === 'tree' ? (
                  <div className="flex-1 overflow-y-auto p-4 space-y-3">
                    <div className="flex items-center justify-between pb-2 border-b border-[#181828]">
                      <div>
                        <h3 className="text-xs font-bold text-indigo-300 font-mono">🎬 {activeFile}</h3>
                        <p className="text-[10px] text-gray-400">
                          {parsedScene.nodes.length} nó(s) reais lidos diretamente do arquivo `.tscn` no disco
                        </p>
                      </div>
                      <button
                        onClick={() => handleOpenGodotEditor(activeFile)}
                        className="text-[11px] bg-indigo-950 hover:bg-indigo-900 text-indigo-200 border border-indigo-700/60 px-3 py-1 rounded-lg cursor-pointer"
                      >
                        Abrir esta cena no Godot ↗
                      </button>
                    </div>
                    <div className="space-y-1 font-mono text-xs">
                      {parsedScene.nodes.map((n, idx) => (
                        <div
                          key={`${n.name}-${idx}`}
                          style={{ paddingLeft: `${n.depth * 18 + 10}px` }}
                          className="py-1.5 pr-3 rounded-lg bg-[#0b0b16] border border-[#171728] flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-white font-bold">{n.name}</span>
                            <span className="text-[10px] bg-indigo-950 text-indigo-300 px-1.5 py-0.5 rounded">{n.type}</span>
                            {n.instancePath && (
                              <span className="text-[10px] text-cyan-300 truncate">{n.instancePath}</span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 text-[10px]">
                            {n.scriptPath && (
                              <button
                                onClick={() => openGodotFile(n.scriptPath!.replace(/^res:\/\//, ''))}
                                className="text-emerald-300 hover:underline cursor-pointer"
                              >
                                📜 {n.scriptPath}
                              </button>
                            )}
                            {n.transform && <span className="text-gray-500 truncate max-w-[220px]">{n.transform}</span>}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="flex-1 flex flex-col min-h-0">
                    <div className="px-4 py-2 bg-[#0a0a16] border-b border-[#181828] flex items-center justify-between text-xs font-mono">
                      <span className="text-gray-300">{activeFile}</span>
                      <span className="text-[10px] text-gray-500">{fileContent.split('\n').length} linhas</span>
                    </div>
                    <textarea
                      value={fileContent}
                      onChange={e => setFileContent(e.target.value)}
                      spellCheck={false}
                      className="flex-1 w-full bg-[#05050a] p-4 text-xs font-mono text-gray-200 outline-none resize-none leading-relaxed"
                    />
                  </div>
                )}
              </div>

              {/* Console Ao Vivo Godot */}
              <div className="h-40 bg-[#06060d] border border-[#1a1a2c] rounded-2xl p-3 flex flex-col flex-shrink-0">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-bold font-mono text-gray-300">
                    📟 Console Godot {godotRun.running ? '🟢 RODANDO' : godotRun.exitCode !== null ? `(exit ${godotRun.exitCode})` : '(parado)'}
                  </span>
                  {godotRun.errors.length > 0 && (
                    <button
                      onClick={() => handleSendChat(`Corrija estes erros reais do Godot 4.3 no projeto:\n\n${godotRun.errors.slice(-8).join('\n')}`)}
                      className="text-[10px] bg-rose-600 hover:bg-rose-500 text-white font-bold px-2.5 py-0.5 rounded-lg cursor-pointer"
                    >
                      🤖 Corrigir {godotRun.errors.length} erro(s) com IA
                    </button>
                  )}
                </div>
                <pre ref={godotConsoleRef} className="flex-1 overflow-y-auto text-[11px] font-mono text-gray-300 whitespace-pre-wrap">
                  {godotRun.logs.length > 0 ? godotRun.logs.join('\n') : 'Clique em "Rodar Jogo no Godot 4.3" para ver a saída real do motor aqui.'}
                </pre>
              </div>
            </div>
          )}

          {/* TAB 2: 3D VIEWER & BLENDER REAL */}
          {activeTab === 'blender3d' && (
            <div className="flex-1 flex flex-col overflow-y-auto p-4 gap-3">
              {/* Viewer 3D WebGL real do .glb */}
              <div className="h-[340px] flex-shrink-0 rounded-2xl overflow-hidden border border-[#1d1d30]">
                <Model3DViewer
                  modelUrl={activeModelUrl}
                  modelName={selectedModel || undefined}
                  blenderAvailable={blenderInfo.installed}
                  onEditInBlender={() => handleBlenderAction('open', { glbFile: selectedModel })}
                />
              </div>

              {/* Ações Blender Reais */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                <div className="bg-[#090915] border border-[#1d1d30] rounded-2xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold text-orange-300">🎨 Blender Pipeline Real</h3>
                    <span className="text-[10px] font-mono text-gray-400">
                      {blenderInfo.installed ? `✔ ${blenderInfo.source}` : 'Não detectado'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {!blenderInfo.installed && (
                      <button
                        onClick={() => handleInstallEngine('blender')}
                        disabled={installs.blender.state === 'downloading' || installs.blender.state === 'extracting'}
                        className="text-xs bg-orange-600 hover:bg-orange-500 text-white font-bold px-3 py-1.5 rounded-xl cursor-pointer"
                      >
                        {installs.blender.state === 'downloading' ? `⏳ ${installs.blender.message}` : '⬇️ Instalar Blender Portátil'}
                      </button>
                    )}
                    <button
                      onClick={() => handleBlenderAction('open', { blendFile: selectedBlend || undefined, glbFile: !selectedBlend ? selectedModel || undefined : undefined })}
                      disabled={isBlenderRunning}
                      className="text-xs bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white font-bold px-3 py-1.5 rounded-xl cursor-pointer"
                    >
                      🎨 Abrir {selectedBlend ? selectedBlend.split('/').pop() : selectedModel ? selectedModel.split('/').pop() : 'Blender'}
                    </button>
                    <button
                      onClick={() => handleBlenderAction('run_pipeline', { blendFile: selectedBlend || undefined })}
                      disabled={isBlenderRunning}
                      className="text-xs bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold px-3 py-1.5 rounded-xl cursor-pointer"
                    >
                      ⚡ Exportar .blend → .GLB (Godot)
                    </button>
                    <button
                      onClick={handleInstallBlenderAddon}
                      disabled={isBlenderRunning}
                      className="text-xs bg-[#161628] hover:bg-[#22223c] text-gray-200 border border-[#2a2a44] font-bold px-3 py-1.5 rounded-xl cursor-pointer"
                    >
                      🔌 Instalar Addon V0id
                    </button>
                  </div>
                  <input
                    value={blenderCustomPath}
                    onChange={e => setBlenderCustomPath(e.target.value)}
                    placeholder={`Caminho blender.exe (detectado: ${blenderInfo.path || 'nenhum'})`}
                    className="w-full bg-[#05050a] border border-[#202034] rounded-xl px-3 py-1.5 text-[11px] font-mono text-gray-300 outline-none"
                  />
                </div>

                {/* Gerador 3D IA -> bpy -> Blender Headless -> .GLB */}
                <div className="bg-[#090915] border border-[#1d1d30] rounded-2xl p-4 space-y-2.5">
                  <h3 className="text-xs font-bold text-cyan-300">✨ Gerar Modelo 3D (.GLB) com IA no Blender Headless</h3>
                  <div className="flex gap-2">
                    <input
                      value={ai3dName}
                      onChange={e => setAi3dName(e.target.value)}
                      placeholder="Nome (ex: nave_espacial)"
                      className="w-36 bg-[#05050a] border border-[#202034] rounded-xl px-2.5 py-1.5 text-xs font-mono text-cyan-200 outline-none"
                    />
                    <input
                      value={ai3dPrompt}
                      onChange={e => setAi3dPrompt(e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && handleGenerate3DWithAI()}
                      placeholder="Descreva o objeto 3D low-poly/PBR..."
                      className="flex-1 bg-[#05050a] border border-[#202034] rounded-xl px-3 py-1.5 text-xs text-white outline-none"
                    />
                  </div>
                  <button
                    onClick={handleGenerate3DWithAI}
                    disabled={isGenerating3d || !ai3dPrompt.trim()}
                    className="w-full text-xs bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-bold py-1.5 rounded-xl cursor-pointer"
                  >
                    {isGenerating3d ? '⏳ Gerando .GLB no Blender headless...' : '🧊 Gerar .GLB direto no projeto Godot'}
                  </button>
                </div>
              </div>

              <pre className="bg-[#06060d] border border-[#1a1a2c] rounded-xl p-3 text-[11px] font-mono text-gray-300 whitespace-pre-wrap max-h-36 overflow-y-auto">
                {blenderOutput}
              </pre>
            </div>
          )}

          {/* TAB 3: REA REVERSE ENGINEERING */}
          {activeTab === 'rea' && (
            <div className="flex-1 flex flex-col p-4 gap-3 overflow-hidden">
              <div className="bg-[#090915] border border-[#1d1d30] rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h3 className="text-xs font-bold text-purple-300">🔬 REA — Reverse Engineering & Inspeção de Assets/Binários</h3>
                  <span className="text-[10px] font-mono text-gray-400">
                    {reaAvailable ? `rea-agents ${reaVersion}` : 'npx rea-agents sob demanda'} • Tools: {reaProviders.join(', ') || 'nenhuma'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <select value={reaCommand} onChange={e => setReaCommand(e.target.value)} className="bg-[#05050a] border border-[#222236] rounded-xl px-3 py-1.5 text-xs font-mono text-purple-200">
                    <option value="doctor">doctor (diagnóstico REA)</option>
                    <option value="providers">providers (Ghidra/JADX ativos)</option>
                    <option value="capabilities">capabilities (capacidades)</option>
                    <option value="analyze">analyze (Ghidra / visão geral)</option>
                    <option value="decompile">decompile (pseudocódigo nativo)</option>
                    <option value="inspect-android-package">inspect-android-package (APK/JADX)</option>
                    <option value="analyze-javascript-application">analyze-javascript-application</option>
                    <option value="search">search (strings/funções)</option>
                    <option value="--help">--help (todos comandos)</option>
                  </select>
                  <input
                    value={reaTarget}
                    onChange={e => setReaTarget(e.target.value)}
                    placeholder="Caminho relativo no projeto (ex: project.godot)"
                    className="flex-1 bg-[#05050a] border border-[#222236] rounded-xl px-3 py-1.5 text-xs font-mono text-white outline-none"
                  />
                  <button onClick={handleRunRea} disabled={isReaRunning || isReaSyncing} className="bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-xs font-bold px-4 py-1.5 rounded-xl cursor-pointer">
                    {isReaRunning ? 'Analisando...' : 'Executar REA'}
                  </button>
                  <button
                    onClick={handleSyncRea}
                    disabled={isReaRunning || isReaSyncing}
                    title="Atualizar e recompilar o fork local gmichelucci/rea preservando os controles nativos Windows"
                    className="bg-[#161628] hover:bg-[#22223c] disabled:opacity-50 text-purple-200 border border-purple-700/40 text-xs font-bold px-3 py-1.5 rounded-xl cursor-pointer"
                  >
                    {isReaSyncing ? '⏳ Sync...' : '🔄 Sync Fork'}
                  </button>
                </div>
              </div>
              <pre className="flex-1 bg-[#06060d] border border-[#1a1a2c] rounded-2xl p-4 text-xs font-mono text-gray-300 whitespace-pre-wrap overflow-y-auto">
                {reaOutput}
              </pre>
            </div>
          )}
        </div>

        {/* COLUNA 3: CHAT IA DO GAME HUB (SSE + FERRAMENTAS REAIS NO DISCO) */}
        <div className="w-full lg:w-80 xl:w-96 border-t lg:border-t-0 lg:border-l border-[#181826] bg-[#06060d] flex flex-col overflow-hidden flex-shrink-0">
          <div className="px-3.5 py-2.5 border-b border-[#181826] flex items-center justify-between">
            <span className="text-xs font-bold text-indigo-300">🤖 Game Dev AI (Godot / Blender)</span>
            <button onClick={markLastGold} className="text-[10px] text-amber-400 hover:text-amber-300 cursor-pointer" title="Aprovar última resposta como GOLD">⭐ GOLD</button>
          </div>

          <div ref={chatScrollRef} className="flex-1 overflow-y-auto p-3 space-y-2.5">
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`rounded-xl p-2.5 text-xs ${
                  m.sender === 'Você'
                    ? 'bg-indigo-950/60 border border-indigo-800/50 ml-4'
                    : 'bg-[#0b0b16] border border-[#1a1a2c] mr-2'
                }`}
              >
                <div className="text-[10px] font-mono text-gray-400 mb-1 flex justify-between">
                  <span>{m.sender}</span>
                  <span>{m.time}</span>
                </div>
                <MarkdownRenderer content={m.text} />
              </div>
            ))}

            {liveSteps.length > 0 && (
              <div className="bg-[#0a0a18] border border-indigo-900/50 rounded-xl p-2 text-[10px] font-mono text-indigo-300 space-y-1">
                {liveSteps.map((s, i) => (
                  <div key={i}>{s.status === 'running' ? '⏳' : s.status === 'error' ? '❌' : '✅'} {s.tool}</div>
                ))}
              </div>
            )}

            {pendingApproval && (
              <div className="bg-amber-950/50 border border-amber-600/60 rounded-xl p-2.5 text-xs space-y-2">
                <p className="text-amber-200 font-bold">⚠️ Autorizar comando?</p>
                <code className="block text-[10px] text-amber-100 bg-black/40 p-1.5 rounded">{pendingApproval.command}</code>
                <div className="flex gap-2">
                  <button onClick={() => respondApproval(pendingApproval.approvalId, true)} className="flex-1 bg-emerald-600 text-white text-[11px] font-bold py-1 rounded-lg cursor-pointer">Aprovar</button>
                  <button onClick={() => respondApproval(pendingApproval.approvalId, false)} className="flex-1 bg-rose-600 text-white text-[11px] font-bold py-1 rounded-lg cursor-pointer">Recusar</button>
                </div>
              </div>
            )}
          </div>

          <div className="p-2.5 border-t border-[#181826] flex gap-1.5">
            <input
              value={inputVal}
              onChange={e => setInputVal(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleSendChat()}
              placeholder="Pedir script GDScript, cena .tscn, shader..."
              className="flex-1 bg-[#0a0a14] border border-[#222236] rounded-xl px-3 py-1.5 text-xs text-white outline-none focus:border-indigo-500"
            />
            {isThinking ? (
              <button onClick={stop} className="bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold px-3 rounded-xl cursor-pointer">⏹</button>
            ) : (
              <button onClick={() => handleSendChat()} className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold px-3 rounded-xl cursor-pointer">↵</button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
