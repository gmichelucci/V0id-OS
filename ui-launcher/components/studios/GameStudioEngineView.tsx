import React, { useState, useRef, useEffect } from 'react';
import MarkdownRenderer from '../MarkdownRenderer';

interface GameObject {
  id: string;
  name: string;
  type: 'Player' | 'Camera' | 'Light' | 'Physics' | 'Tilemap' | 'Enemy' | 'Audio';
  x: number;
  y: number;
  rotation: number;
  scale: number;
  hasCollider: boolean;
  isRigidBody: boolean;
}

const DEFAULT_OBJECTS: GameObject[] = [
  { id: 'obj-cam', name: 'MainCamera', type: 'Camera', x: 320, y: 200, rotation: 0, scale: 1, hasCollider: false, isRigidBody: false },
  { id: 'obj-player', name: 'PlayerController', type: 'Player', x: 140, y: 220, rotation: 0, scale: 1, hasCollider: true, isRigidBody: true },
  { id: 'obj-tile', name: 'TilemapFloor', type: 'Tilemap', x: 320, y: 340, rotation: 0, scale: 1, hasCollider: true, isRigidBody: false },
  { id: 'obj-spawner', name: 'EnemySpawner', type: 'Enemy', x: 460, y: 180, rotation: 0, scale: 1, hasCollider: true, isRigidBody: true }
];

export default function GameStudioEngineView({
  activeProject,
  projectId
}: {
  activeProject: string;
  projectId?: string;
}) {
  const projectSlug = (projectId || 'v0id').toLowerCase().trim();
  const [objects, setObjects] = useState<GameObject[]>(DEFAULT_OBJECTS);
  const [selectedObjId, setSelectedObjId] = useState<string>('obj-player');
  const [activeTab, setActiveTab] = useState<'viewport' | 'playtest' | 'v0id-engine' | 'blender' | 'rea'>('viewport');

  const [isScaffolding, setIsScaffolding] = useState(false);
  const [engineDir, setEngineDir] = useState('');
  const [engineFiles, setEngineFiles] = useState<string[]>([]);
  const [projectAssets, setProjectAssets] = useState<string[]>([]);

  const [blenderInstalled, setBlenderInstalled] = useState(false);
  const [blenderPath, setBlenderPath] = useState('');
  const [blenderCustomPath, setBlenderCustomPath] = useState('');
  const [blendInputFile, setBlendInputFile] = useState('');
  const [isBlenderRunning, setIsBlenderRunning] = useState(false);
  const [blenderOutput, setBlenderOutput] = useState('Aguardando execução do pipeline Blender 3D...');

  const [reaVersion, setReaVersion] = useState('');
  const [reaAvailable, setReaAvailable] = useState(false);
  const [reaCommand, setReaCommand] = useState('analyze');
  const [reaTarget, setReaTarget] = useState('project.godot');
  const [reaOutput, setReaOutput] = useState('Aguardando comando REA...');
  const [isReaRunning, setIsReaRunning] = useState(false);

  const [gravity, setGravity] = useState(0.5);
  const [friction, setFriction] = useState(0.86);
  const playerRef = useRef({ x: 140, y: 220, vx: 0, vy: 0 });
  const keysRef = useRef<Set<string>>(new Set());

  const [messages, setMessages] = useState<{ sender: string; text: string; time: string }[]>([
    {
      sender: 'V0id Game Engine Core',
      text: `Workbench inicializada para **${activeProject}** (\`${projectSlug}\`).`,
      time: 'Agora'
    }
  ]);
  const [inputVal, setInputVal] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3200);
  };

  useEffect(() => {
    fetch(`/api/game?action=status&projectId=${encodeURIComponent(projectSlug)}`)
      .then(r => r.json())
      .then(data => {
        if (data.engineDir) setEngineDir(data.engineDir);
        if (Array.isArray(data.assets)) setProjectAssets(data.assets);
        if (data.savedScene?.objects?.length) {
          setObjects(data.savedScene.objects);
          setSelectedObjId(data.savedScene.objects[0].id);
        } else {
          setObjects(DEFAULT_OBJECTS);
          setSelectedObjId('obj-player');
        }
        if (data.savedScene?.physics) {
          if (typeof data.savedScene.physics.gravity === 'number') setGravity(data.savedScene.physics.gravity);
          if (typeof data.savedScene.physics.friction === 'number') setFriction(data.savedScene.physics.friction);
        }
        if (data.blender) {
          setBlenderInstalled(!!data.blender.installed);
          setBlenderPath(data.blender.path || '');
        }
      })
      .catch(() => {});

    fetch('/api/rea?action=status')
      .then(r => r.json())
      .then(data => {
        setReaAvailable(!!data.available);
        setReaVersion(data.version || '');
      })
      .catch(() => {});
  }, [projectSlug]);

  const handleSaveScene = async () => {
    try {
      const res = await fetch('/api/game?action=save_scene', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: projectSlug, objects, physics: { gravity, friction } })
      });
      const data = await res.json();
      showToast(data.success ? data.message : `Erro: ${data.error}`);
    } catch (e: any) { showToast(`Erro: ${e.message}`); }
  };

  const handleScaffoldV0idEngine = async () => {
    setIsScaffolding(true);
    try {
      const res = await fetch('/api/game?action=scaffold_engine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: projectSlug, projectName: activeProject, objects })
      });
      const data = await res.json();
      if (data.success) {
        setEngineFiles(data.files || []);
        if (data.path) setEngineDir(data.path);
        showToast(data.message || 'V0id Game Engine gerada no disco!');
      } else {
        showToast(`Erro: ${data.error}`);
      }
    } catch (e: any) {
      showToast(`Erro: ${e.message}`);
    } finally {
      setIsScaffolding(false);
    }
  };

  const handleBlenderAction = async (actionType: 'open' | 'run_pipeline') => {
    setIsBlenderRunning(true);
    try {
      const res = await fetch('/api/game?action=blender_action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actionType,
          customPath: blenderCustomPath.trim() || blenderPath || undefined,
          projectId: projectSlug,
          blendFile: blendInputFile.trim() || undefined
        })
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message || 'Blender executado com sucesso.');
        if (data.output) setBlenderOutput(data.output);
        if (data.outputPath) {
          setProjectAssets(prev => [data.outputPath.split(/[\\/]/).pop() || 'asset.glb', ...prev]);
        }
      } else {
        showToast(`Blender: ${data.error || 'Falha na execução'}`);
        setBlenderOutput(`[ERRO] ${data.error || data.output || 'Falha'}`);
      }
    } catch (e: any) {
      showToast(`Erro Blender: ${e.message}`);
    } finally {
      setIsBlenderRunning(false);
    }
  };

  const handleRunRea = async () => {
    setIsReaRunning(true);
    setReaOutput(`[REA] Executando "${reaCommand}" em "${reaTarget}"...`);
    try {
      const res = await fetch('/api/rea?action=analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetPath: reaTarget, command: reaCommand, projectId: projectSlug })
      });
      const data = await res.json();
      setReaOutput(data.output || 'Operação finalizada.');
      showToast(data.success ? 'Análise REA concluída!' : 'REA retornou erro — veja o console.');
    } catch (e: any) {
      setReaOutput(`[ERRO REA] ${e.message}`);
      showToast(`Erro REA: ${e.message}`);
    } finally {
      setIsReaRunning(false);
    }
  };

  const selectedObj = objects.find(o => o.id === selectedObjId) || objects[0];

  const handleAddObject = () => {
    const newId = `obj-${Date.now().toString().slice(-4)}`;
    const newObj: GameObject = {
      id: newId, name: `Entity_${objects.length + 1}`, type: 'Enemy',
      x: 240, y: 160, rotation: 0, scale: 1, hasCollider: true, isRigidBody: true
    };
    setObjects(prev => [...prev, newObj]);
    setSelectedObjId(newId);
  };

  const handleDeleteObject = (id: string) => {
    if (objects.length <= 1) return;
    const remaining = objects.filter(o => o.id !== id);
    setObjects(remaining);
    if (selectedObjId === id) setSelectedObjId(remaining[0].id);
  };

  const updateSelectedProp = (key: keyof GameObject, val: any) => {
    setObjects(prev => prev.map(o => o.id === selectedObjId ? { ...o, [key]: val } : o));
  };

  // Teclado contínuo para Playtest 2D real (WASD / Setas / Espaço para pular)
  useEffect(() => {
    if (activeTab !== 'playtest') return;
    const playerObj = objects.find(o => o.type === 'Player') || objects[0];
    playerRef.current = { x: playerObj?.x || 140, y: playerObj?.y || 220, vx: 0, vy: 0 };

    const down = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
      keysRef.current.add(e.key.toLowerCase());
    };
    const up = (e: KeyboardEvent) => keysRef.current.delete(e.key.toLowerCase());
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      keysRef.current.clear();
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [activeTab]);

  // Canvas 60fps Viewport + Playtest com física real (gravidade + atrito + colisão com chão)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId: number;
    const render = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
      ctx.lineWidth = 1;
      for (let x = 0; x < canvas.width; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke(); }
      for (let y = 0; y < canvas.height; y += 32) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke(); }

      if (activeTab === 'playtest') {
        const p = playerRef.current;
        const keys = keysRef.current;
        if (keys.has('arrowleft') || keys.has('a')) p.vx -= 0.9;
        if (keys.has('arrowright') || keys.has('d')) p.vx += 0.9;
        if ((keys.has('arrowup') || keys.has('w') || keys.has(' ')) && p.y >= 303) p.vy = -10.5;
        p.vy += gravity;
        p.vx *= friction;
        p.x = Math.max(20, Math.min(canvas.width - 20, p.x + p.vx));
        p.y += p.vy;
        if (p.y >= 304) { p.y = 304; p.vy = 0; }
        if (p.y < 20) { p.y = 20; p.vy = 0; }

        ctx.fillStyle = '#1e1e30';
        ctx.fillRect(0, 320, canvas.width, 80);

        // Obstáculos/entidades da cena
        for (const obj of objects) {
          if (obj.type === 'Player' || obj.type === 'Tilemap' || obj.type === 'Camera') continue;
          ctx.fillStyle = 'rgba(245,158,11,0.25)';
          ctx.strokeStyle = '#f59e0b';
          ctx.fillRect(obj.x - 18, obj.y - 18, 36, 36);
          ctx.strokeRect(obj.x - 18, obj.y - 18, 36, 36);
        }

        ctx.fillStyle = '#6366f1';
        ctx.shadowBlur = 14;
        ctx.shadowColor = '#6366f1';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 16, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;

        ctx.fillStyle = '#fff';
        ctx.font = '10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`PLAYER (${Math.round(p.x)}, ${Math.round(p.y)})`, p.x, p.y - 24);
      } else {
        for (const obj of objects) {
          const isSelected = obj.id === selectedObjId;
          ctx.save();
          ctx.translate(obj.x, obj.y);
          ctx.rotate((obj.rotation * Math.PI) / 180);
          ctx.scale(obj.scale, obj.scale);
          ctx.fillStyle = isSelected ? 'rgba(99, 102, 241, 0.3)' : 'rgba(255, 255, 255, 0.08)';
          ctx.strokeStyle = isSelected ? '#818cf8' : '#475569';
          ctx.lineWidth = isSelected ? 2 : 1;
          ctx.fillRect(-20, -20, 40, 40);
          ctx.strokeRect(-20, -20, 40, 40);
          ctx.fillStyle = isSelected ? '#ffffff' : '#94a3b8';
          ctx.font = '11px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(obj.type === 'Player' ? '🚀' : obj.type === 'Camera' ? '🎥' : '📦', 0, 4);
          ctx.font = '9px monospace';
          ctx.fillText(obj.name, 0, 32);
          if (obj.hasCollider) {
            ctx.strokeStyle = '#10b981';
            ctx.setLineDash([3, 3]);
            ctx.strokeRect(-24, -24, 48, 48);
            ctx.setLineDash([]);
          }
          ctx.restore();
        }
      }

      animId = requestAnimationFrame(render);
    };
    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, [objects, selectedObjId, activeTab, gravity, friction]);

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
        body: JSON.stringify({
          message: `[GAME STUDIO ASSISTANT] ${userMsg}`,
          project: projectSlug,
          session_id: `game_studio_${projectSlug}`
        })
      });
      const data = await res.json();
      setMessages(prev => [...prev, {
        sender: data.success ? `${data.provider}` : 'Erro',
        text: data.success ? data.text : (data.error || 'Falha'),
        time: new Date().toLocaleTimeString()
      }]);
    } catch {
      setMessages(prev => [...prev, { sender: 'Erro', text: 'Falha ao comunicar com o agente.', time: new Date().toLocaleTimeString() }]);
    } finally {
      setIsThinking(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[#030306]">
      {toastMsg && (
        <div className="fixed top-4 right-4 z-50 bg-indigo-600 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-2xl border border-indigo-400/40 animate-fade-in">
          {toastMsg}
        </div>
      )}

      {/* Header */}
      <div className="min-h-[3.5rem] border-b border-[#1c1c2a] px-6 py-2 flex flex-wrap items-center justify-between gap-2 bg-[#07070e] flex-shrink-0">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="text-xl">🎮</span>
          <h2 className="text-sm font-extrabold text-white">V0id Game Engine Studio</h2>
          <span className="text-[10px] bg-indigo-950 text-indigo-300 border border-indigo-700 px-2 py-0.5 rounded font-mono">
            {activeProject} ({projectSlug})
          </span>
          {reaAvailable && (
            <span className="text-[10px] bg-emerald-950 text-emerald-300 border border-emerald-700 px-2 py-0.5 rounded font-mono">
              REA {reaVersion}
            </span>
          )}
        </div>

        <div className="bg-[#10101c] p-1 rounded-xl border border-[#222236] flex gap-1 flex-wrap">
          {[
            { id: 'viewport', label: '🎨 Viewport' },
            { id: 'playtest', label: '▶️ Playtest 2D' },
            { id: 'v0id-engine', label: '🌑 Godot / C++' },
            { id: 'blender', label: '🧊 Blender 3D' },
            { id: 'rea', label: '🔬 REA Lab' }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`text-xs px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer ${
                activeTab === tab.id ? 'bg-indigo-600 text-white' : 'text-gray-400 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* 3 Colunas */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        {/* Coluna 1: Hierarquia */}
        <div className="w-60 border-r border-[#181824] bg-[#05050a] p-3 flex flex-col overflow-hidden flex-shrink-0">
          <div className="flex items-center justify-between mb-2 pb-2 border-b border-[#181824]">
            <span className="text-[11px] font-bold uppercase text-gray-400">Hierarquia</span>
            <div className="flex gap-1">
              <button onClick={handleAddObject} className="text-[10px] bg-indigo-600/30 text-indigo-300 border border-indigo-500/40 px-2 py-0.5 rounded cursor-pointer">+ Obj</button>
              <button onClick={handleSaveScene} className="text-[10px] bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded cursor-pointer" title="Salvar scenes/v0id_scene.json">💾</button>
            </div>
          </div>

          <div className="space-y-1 flex-1 overflow-y-auto">
            {objects.map(obj => (
              <div
                key={obj.id}
                onClick={() => setSelectedObjId(obj.id)}
                className={`p-2 rounded-xl text-xs flex items-center justify-between cursor-pointer ${
                  selectedObjId === obj.id ? 'bg-indigo-950/60 text-white border border-indigo-500/50' : 'text-gray-400 hover:bg-[#0f0f1c]'
                }`}
              >
                <span className="truncate font-mono text-[11px]">{obj.type === 'Player' ? '🚀' : obj.type === 'Camera' ? '🎥' : '📦'} {obj.name}</span>
                {objects.length > 1 && (
                  <button onClick={e => { e.stopPropagation(); handleDeleteObject(obj.id); }} className="text-gray-500 hover:text-red-400 px-1 cursor-pointer">✕</button>
                )}
              </div>
            ))}
          </div>

          {/* Física do Playtest */}
          <div className="pt-3 mt-2 border-t border-[#181824] space-y-2 text-[11px]">
            <div className="flex items-center justify-between text-gray-400">
              <span>Gravidade:</span>
              <span className="font-mono text-indigo-300">{gravity.toFixed(2)}</span>
            </div>
            <input type="range" min="0" max="1.5" step="0.05" value={gravity} onChange={e => setGravity(Number(e.target.value))} className="w-full accent-indigo-500" />
            <div className="flex items-center justify-between text-gray-400">
              <span>Atrito:</span>
              <span className="font-mono text-indigo-300">{friction.toFixed(2)}</span>
            </div>
            <input type="range" min="0.5" max="0.99" step="0.01" value={friction} onChange={e => setFriction(Number(e.target.value))} className="w-full accent-indigo-500" />
          </div>
        </div>

        {/* Coluna 2: Viewport / Playtest / Godot / Blender / REA */}
        <div className="flex-1 flex flex-col bg-[#020205] overflow-y-auto items-center justify-center p-4">
          {(activeTab === 'viewport' || activeTab === 'playtest') && (
            <div className="w-full max-w-[640px] h-[400px] border border-[#202034] rounded-2xl overflow-hidden shadow-2xl relative bg-[#04040a]">
              <canvas ref={canvasRef} width={640} height={400} className="w-full h-full block" />
              <div className="absolute top-3 left-3 bg-[#0a0a14]/90 px-3 py-1.5 rounded-lg border border-white/[0.1] text-[10px] text-gray-300 font-mono flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full ${activeTab === 'playtest' ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400'}`}></span>
                <span>{activeTab === 'playtest' ? 'PLAYTEST ATIVO — WASD / Setas + Espaço para Pular' : 'Modo Edição — Salve em 💾 ou gere main.tscn em Godot / C++'}</span>
              </div>
            </div>
          )}

          {activeTab === 'v0id-engine' && (
            <div className="w-full max-w-3xl bg-[#070712] border border-[#1e1e36] rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#181828]">
                <div>
                  <h3 className="text-sm font-extrabold text-white">🌑 Scaffold Godot 4.3 + C++ GDExtension</h3>
                  <p className="text-[11px] text-gray-400 font-mono mt-0.5 truncate max-w-md">{engineDir || projectSlug}</p>
                </div>
                <button
                  onClick={handleScaffoldV0idEngine}
                  disabled={isScaffolding}
                  className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold px-4 py-2 rounded-xl cursor-pointer"
                >
                  🚀 {isScaffolding ? 'Gerando...' : 'Gerar Engine + Exportar Cena Atual (.tscn)'}
                </button>
              </div>
              {engineFiles.length > 0 && (
                <div className="bg-[#04040a] border border-emerald-500/30 rounded-xl p-3 space-y-1">
                  <span className="text-[11px] font-bold text-emerald-400">Arquivos gravados no disco:</span>
                  {engineFiles.map((f, i) => (
                    <div key={i} className="text-[11px] font-mono text-gray-300">✓ {f}</div>
                  ))}
                </div>
              )}
              <p className="text-xs text-gray-400">
                Cria `project.godot`, `scenes/main.tscn` (contendo os {objects.length} nós atuais da sua Hierarquia), `scenes/v0id_scene.json`, `scripts/main.gd`, `src_cpp/v0id_engine.{'{h,cpp}'}` e `tools/blender_export_pipeline.py` direto na pasta do projeto ativo.
              </p>
            </div>
          )}

          {activeTab === 'blender' && (
            <div className="w-full max-w-3xl bg-[#070712] border border-[#1e1e36] rounded-2xl p-5 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#181828]">
                <div>
                  <h3 className="text-sm font-extrabold text-white">🧊 Blender 3D Pipeline ({blenderInstalled ? 'Detectado' : 'Não detectado'})</h3>
                  <p className="text-[11px] text-gray-400">Exporta `.glb` direto para a pasta `assets/models/` de [{activeProject}].</p>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => handleBlenderAction('open')} disabled={isBlenderRunning} className="bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-bold px-3.5 py-2 rounded-xl cursor-pointer">
                    🎨 Abrir Blender
                  </button>
                  <button onClick={() => handleBlenderAction('run_pipeline')} disabled={isBlenderRunning} className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold px-3.5 py-2 rounded-xl cursor-pointer">
                    ⚡ Exportar .GLB Headless
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                <input
                  value={blenderCustomPath}
                  onChange={e => setBlenderCustomPath(e.target.value)}
                  placeholder={blenderPath || 'Caminho do blender.exe (se não detectado)'}
                  className="bg-[#030308] border border-[#1c1c2c] rounded-xl px-3 py-2 text-xs text-white font-mono outline-none"
                />
                <input
                  value={blendInputFile}
                  onChange={e => setBlendInputFile(e.target.value)}
                  placeholder="Opcional: caminho do arquivo .blend de entrada"
                  className="bg-[#030308] border border-[#1c1c2c] rounded-xl px-3 py-2 text-xs text-white font-mono outline-none"
                />
              </div>
              <pre className="bg-[#020204] border border-[#191928] rounded-xl p-3 font-mono text-[11px] text-cyan-300 max-h-60 overflow-y-auto whitespace-pre-wrap">
                {blenderOutput}
              </pre>
            </div>
          )}

          {activeTab === 'rea' && (
            <div className="w-full max-w-3xl bg-[#070712] border border-[#1e1e36] rounded-2xl p-5 flex flex-col gap-3">
              <div className="flex items-center justify-between pb-3 border-b border-[#181828]">
                <h3 className="text-sm font-extrabold text-white">🔬 REA Reverse Engineering Lab</h3>
                <button onClick={handleRunRea} disabled={isReaRunning} className="bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-bold px-4 py-2 rounded-xl cursor-pointer">
                  {isReaRunning ? 'Analisando...' : '⚡ Executar REA'}
                </button>
              </div>
              <div className="grid grid-cols-12 gap-2">
                <select value={reaCommand} onChange={e => setReaCommand(e.target.value)} className="col-span-4 bg-[#030308] border border-[#1e1e30] rounded-xl px-2.5 py-2 text-xs text-amber-300 font-mono">
                  <option value="analyze">analyze</option>
                  <option value="inspect">inspect</option>
                  <option value="strings">strings</option>
                  <option value="decompile">decompile</option>
                  <option value="info">info</option>
                </select>
                <input value={reaTarget} onChange={e => setReaTarget(e.target.value)} placeholder="Arquivo alvo no projeto..." className="col-span-8 bg-[#030308] border border-[#1e1e30] rounded-xl px-3 py-2 text-xs text-white font-mono outline-none" />
              </div>
              <pre className="bg-[#020204] border border-[#191928] rounded-xl p-3 font-mono text-[11px] text-emerald-400 max-h-60 overflow-y-auto whitespace-pre-wrap">
                {reaOutput}
              </pre>
            </div>
          )}
        </div>

        {/* Coluna 3: Inspetor + Assets Reais + Chat */}
        <div className="w-80 border-l border-[#181824] bg-[#05050a] flex flex-col overflow-y-auto flex-shrink-0 p-4 space-y-4">
          <div className="bg-[#0a0a14] border border-[#1c1c2a] rounded-2xl p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-bold uppercase text-indigo-300">Inspetor: {selectedObj.name}</h3>
              <span className="text-[10px] text-gray-500 font-mono">{selectedObj.type}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input type="number" value={selectedObj.x} onChange={e => updateSelectedProp('x', Number(e.target.value))} className="bg-[#050508] border border-[#202030] rounded-lg px-2 py-1 text-gray-200 font-mono" />
              <input type="number" value={selectedObj.y} onChange={e => updateSelectedProp('y', Number(e.target.value))} className="bg-[#050508] border border-[#202030] rounded-lg px-2 py-1 text-gray-200 font-mono" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input type="number" step="0.1" value={selectedObj.scale} onChange={e => updateSelectedProp('scale', Number(e.target.value))} className="bg-[#050508] border border-[#202030] rounded-lg px-2 py-1 text-gray-200 font-mono" />
              <input type="number" value={selectedObj.rotation} onChange={e => updateSelectedProp('rotation', Number(e.target.value))} className="bg-[#050508] border border-[#202030] rounded-lg px-2 py-1 text-gray-200 font-mono" />
            </div>
            <div className="flex gap-3 pt-1 text-[11px]">
              <label className="flex items-center gap-1.5 cursor-pointer text-gray-300">
                <input type="checkbox" checked={selectedObj.hasCollider} onChange={e => updateSelectedProp('hasCollider', e.target.checked)} className="accent-indigo-500" />
                <span>Collider</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer text-gray-300">
                <input type="checkbox" checked={selectedObj.isRigidBody} onChange={e => updateSelectedProp('isRigidBody', e.target.checked)} className="accent-indigo-500" />
                <span>RigidBody</span>
              </label>
            </div>
          </div>

          <div className="bg-[#0a0a14] border border-[#1c1c2a] rounded-2xl p-4">
            <h3 className="text-xs font-bold uppercase text-amber-400 mb-2">Modelos .GLB / Assets ({projectAssets.length})</h3>
            {projectAssets.length === 0 ? (
              <p className="text-[11px] text-gray-500">Nenhum modelo em assets/models/ ainda.</p>
            ) : (
              <div className="space-y-1 max-h-28 overflow-y-auto">
                {projectAssets.map((a, i) => (
                  <div key={i} className="bg-[#050508] px-2 py-1 rounded text-[11px] font-mono text-emerald-300 truncate">🧊 {a}</div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-[#0a0a14] border border-[#1c1c2a] rounded-2xl p-4 flex-1 flex flex-col min-h-[200px]">
            <h3 className="text-xs font-bold uppercase text-indigo-300 mb-2">🤖 Game Design AI</h3>
            <div className="flex-1 overflow-y-auto space-y-2 mb-2 text-xs">
              {messages.map((m, idx) => (
                <div key={idx} className="bg-[#06060c] p-2 rounded-lg border border-[#181824]">
                  <p className="text-[9px] text-gray-500 mb-0.5">{m.sender}</p>
                  {m.sender === 'Você' ? <p className="text-gray-200 text-[11px]">{m.text}</p> : <MarkdownRenderer content={m.text} />}
                </div>
              ))}
              {isThinking && <p className="text-[10px] text-indigo-400 animate-pulse">Pensando...</p>}
            </div>
            <div className="flex gap-2">
              <input value={inputVal} onChange={e => setInputVal(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleSendMessage()} placeholder="Peça scripts Godot/JS..." className="flex-1 bg-[#050508] border border-[#202030] rounded-xl px-2.5 py-1.5 text-xs text-gray-200 outline-none" />
              <button onClick={handleSendMessage} disabled={isThinking} className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs px-3 py-1.5 rounded-xl font-bold cursor-pointer">↵</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
