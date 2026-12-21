import React, { useState, useRef, useEffect, useCallback } from 'react';
import MarkdownRenderer from '../MarkdownRenderer';
import { useStudioChat } from '../../lib/useStudioChat';

type EntityType = 'Player' | 'Camera' | 'Light' | 'Physics' | 'Tilemap' | 'Enemy' | 'Audio';

interface GameObject {
  id: string;
  name: string;
  type: EntityType;
  x: number;
  y: number;
  width?: number;
  height?: number;
  rotation: number;
  scale: number;
  hasCollider: boolean;
  isRigidBody: boolean;
}

const ENTITY_TYPES: EntityType[] = ['Player', 'Tilemap', 'Physics', 'Enemy', 'Camera', 'Light', 'Audio'];

const DEFAULT_OBJECTS: GameObject[] = [
  { id: 'obj-cam', name: 'MainCamera', type: 'Camera', x: 320, y: 180, width: 40, height: 40, rotation: 0, scale: 1, hasCollider: false, isRigidBody: false },
  { id: 'obj-player', name: 'PlayerController', type: 'Player', x: 110, y: 240, width: 32, height: 32, rotation: 0, scale: 1, hasCollider: true, isRigidBody: true },
  { id: 'obj-plat1', name: 'Platform_Left', type: 'Tilemap', x: 240, y: 295, width: 160, height: 22, rotation: 0, scale: 1, hasCollider: true, isRigidBody: false },
  { id: 'obj-plat2', name: 'Platform_High', type: 'Tilemap', x: 450, y: 225, width: 150, height: 22, rotation: 0, scale: 1, hasCollider: true, isRigidBody: false },
  { id: 'obj-crate', name: 'PhysicsCrate', type: 'Physics', x: 250, y: 210, width: 34, height: 34, rotation: 0, scale: 1, hasCollider: true, isRigidBody: true },
  { id: 'obj-enemy', name: 'PatrolDrone', type: 'Enemy', x: 450, y: 192, width: 32, height: 32, rotation: 0, scale: 1, hasCollider: true, isRigidBody: false }
];

function getEntitySize(o: GameObject): { w: number; h: number } {
  const s = Number(o.scale || 1);
  const baseW = Number(o.width) || (o.type === 'Tilemap' ? 180 : 36);
  const baseH = Number(o.height) || (o.type === 'Tilemap' ? 24 : 36);
  return { w: baseW * s, h: baseH * s };
}

function entityIcon(type: EntityType): string {
  switch (type) {
    case 'Player': return '🚀';
    case 'Camera': return '🎥';
    case 'Tilemap': return '🧱';
    case 'Enemy': return '👾';
    case 'Light': return '💡';
    case 'Audio': return '🔊';
    default: return '📦';
  }
}

function overlapsAABB(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number }
): boolean {
  return Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2;
}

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
  const [snapToGrid, setSnapToGrid] = useState(true);

  const [isScaffolding, setIsScaffolding] = useState(false);
  const [isExportingHtml5, setIsExportingHtml5] = useState(false);
  const [engineDir, setEngineDir] = useState('');
  const [hasScaffold, setHasScaffold] = useState(false);
  const [engineFiles, setEngineFiles] = useState<string[]>([]);
  const [projectAssets, setProjectAssets] = useState<string[]>([]);
  const [godotInstalled, setGodotInstalled] = useState(false);
  const [godotPath, setGodotPath] = useState('');

  const [blenderInstalled, setBlenderInstalled] = useState(false);
  const [blenderPath, setBlenderPath] = useState('');
  const [blenderCustomPath, setBlenderCustomPath] = useState('');
  const [blendInputFile, setBlendInputFile] = useState('');
  const [isBlenderRunning, setIsBlenderRunning] = useState(false);
  const [blenderOutput, setBlenderOutput] = useState('Aguardando execução do pipeline Blender 3D...');

  const [reaVersion, setReaVersion] = useState('');
  const [reaAvailable, setReaAvailable] = useState(false);
  const [reaProviders, setReaProviders] = useState<string[]>([]);
  const [reaCommand, setReaCommand] = useState('analyze');
  const [reaTarget, setReaTarget] = useState('project.godot');
  const [reaOutput, setReaOutput] = useState('Aguardando comando REA...');
  const [isReaRunning, setIsReaRunning] = useState(false);

  const [gravity, setGravity] = useState(0.5);
  const [friction, setFriction] = useState(0.86);
  const [playtestResetTick, setPlaytestResetTick] = useState(0);

  const playerRef = useRef({ x: 110, y: 240, w: 32, h: 32, vx: 0, vy: 0, grounded: false, hits: 0, flash: 0 });
  const simBodiesRef = useRef<Array<GameObject & { w: number; h: number; vx: number; vy: number }>>([]);
  const keysRef = useRef<Set<string>>(new Set());
  const draggingRef = useRef<{ id: string; offsetX: number; offsetY: number } | null>(null);

  const [inputVal, setInputVal] = useState('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  }, []);

  const refreshStatus = useCallback(async (preserveScene = false) => {
    try {
      const r = await fetch(`/api/game?action=status&projectId=${encodeURIComponent(projectSlug)}`);
      const data = await r.json();
      if (data.engineDir) setEngineDir(data.engineDir);
      setHasScaffold(Boolean(data.hasScaffold));
      if (Array.isArray(data.assets)) setProjectAssets(data.assets);
      if (!preserveScene) {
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
      }
      if (data.godot) {
        setGodotInstalled(!!data.godot.installed);
        setGodotPath(data.godot.path || '');
      }
      if (data.blender) {
        setBlenderInstalled(!!data.blender.installed);
        setBlenderPath(data.blender.path || '');
      }
    } catch {}
  }, [projectSlug]);

  useEffect(() => {
    refreshStatus(false);
    fetch('/api/rea?action=status')
      .then(r => r.json())
      .then(data => {
        setReaAvailable(!!data.available);
        setReaVersion(data.version || '');
        setReaProviders(Array.isArray(data.providers) ? data.providers : []);
      })
      .catch(() => {});
  }, [refreshStatus]);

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
    greetingSender: 'V0id Game Engine Core',
    greeting: `Workbench pronta para **${activeProject}** (\`${projectSlug}\`). Arraste entidades no canvas, teste física/colisões reais no Playtest 2D, exporte HTML5 jogável ou gere projeto Godot 4.3.`,
    onTurnComplete: () => refreshStatus(true)
  });

  useEffect(() => {
    if (chatScrollRef.current) chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
  }, [messages, isThinking, liveSteps, pendingApproval]);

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
        body: JSON.stringify({ projectId: projectSlug, projectName: activeProject, objects, physics: { gravity, friction } })
      });
      const data = await res.json();
      if (data.success) {
        setEngineFiles(data.files || []);
        setHasScaffold(true);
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

  const handleExportHtml5 = async () => {
    setIsExportingHtml5(true);
    try {
      const res = await fetch('/api/game?action=export_html5', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: projectSlug, projectName: activeProject, objects, physics: { gravity, friction } })
      });
      const data = await res.json();
      showToast(data.success ? data.message : `Erro: ${data.error}`);
    } catch (e: any) {
      showToast(`Erro HTML5: ${e.message}`);
    } finally {
      setIsExportingHtml5(false);
    }
  };

  const handleOpenHtml5InBrowser = async () => {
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

  const handleOpenGodot = async () => {
    try {
      const res = await fetch('/api/game?action=open_godot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: projectSlug })
      });
      const data = await res.json();
      showToast(data.success ? data.message : `Godot: ${data.error}`);
    } catch (e: any) {
      showToast(`Erro Godot: ${e.message}`);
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

  const handleAddObject = (type: EntityType = 'Tilemap') => {
    const newId = `obj-${Date.now().toString().slice(-4)}`;
    const isPlat = type === 'Tilemap';
    const newObj: GameObject = {
      id: newId,
      name: `${type}_${objects.length + 1}`,
      type,
      x: 320,
      y: isPlat ? 260 : 160,
      width: isPlat ? 140 : 36,
      height: isPlat ? 22 : 36,
      rotation: 0,
      scale: 1,
      hasCollider: type !== 'Camera' && type !== 'Light' && type !== 'Audio',
      isRigidBody: type === 'Physics'
    };
    setObjects(prev => [...prev, newObj]);
    setSelectedObjId(newId);
  };

  const handleDuplicateSelected = () => {
    if (!selectedObj) return;
    const newId = `obj-${Date.now().toString().slice(-4)}`;
    const clone: GameObject = {
      ...selectedObj,
      id: newId,
      name: `${selectedObj.name}_Copy`,
      x: Math.min(600, selectedObj.x + 28),
      y: Math.min(360, selectedObj.y + 16)
    };
    setObjects(prev => [...prev, clone]);
    setSelectedObjId(newId);
  };

  const handleDeleteObject = (id: string) => {
    if (objects.length <= 1) return;
    const remaining = objects.filter(o => o.id !== id);
    setObjects(remaining);
    if (selectedObjId === id) setSelectedObjId(remaining[0].id);
  };

  const updateSelectedProp = (key: keyof GameObject, val: any) => {
    setObjects(prev => prev.map(o => (o.id === selectedObjId ? { ...o, [key]: val } : o)));
  };

  // Drag & Click-to-Select no Canvas (Viewport)
  const canvasCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height
    };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activeTab !== 'viewport') return;
    const { x, y } = canvasCoords(e);
    // Busca de cima para baixo (últimos desenhados primeiro)
    for (let i = objects.length - 1; i >= 0; i--) {
      const obj = objects[i];
      const { w, h } = getEntitySize(obj);
      if (Math.abs(x - obj.x) <= Math.max(w / 2, 18) && Math.abs(y - obj.y) <= Math.max(h / 2, 18)) {
        setSelectedObjId(obj.id);
        draggingRef.current = { id: obj.id, offsetX: x - obj.x, offsetY: y - obj.y };
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activeTab !== 'viewport' || !draggingRef.current) return;
    const { x, y } = canvasCoords(e);
    const drag = draggingRef.current;
    let nx = Math.max(16, Math.min(624, x - drag.offsetX));
    let ny = Math.max(16, Math.min(384, y - drag.offsetY));
    if (snapToGrid) {
      nx = Math.round(nx / 16) * 16;
      ny = Math.round(ny / 16) * 16;
    } else {
      nx = Math.round(nx);
      ny = Math.round(ny);
    }
    setObjects(prev => prev.map(o => (o.id === drag.id ? { ...o, x: nx, y: ny } : o)));
  };

  const handleCanvasPointerUp = () => {
    draggingRef.current = null;
  };

  // Inicializa simulação + teclado para Playtest 2D com física AABB real
  useEffect(() => {
    if (activeTab !== 'playtest') return;
    const pObj = objects.find(o => o.type === 'Player') || objects[0];
    const pSize = pObj ? getEntitySize(pObj) : { w: 32, h: 32 };
    playerRef.current = {
      x: pObj?.x || 110,
      y: pObj?.y || 240,
      w: pSize.w,
      h: pSize.h,
      vx: 0,
      vy: 0,
      grounded: false,
      hits: 0,
      flash: 0
    };
    simBodiesRef.current = objects.map(o => ({
      ...o,
      ...getEntitySize(o),
      vx: 0,
      vy: 0
    }));

    const down = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
      if (e.key.toLowerCase() === 'r') {
        setPlaytestResetTick(t => t + 1);
        return;
      }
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
  }, [activeTab, playtestResetTick, objects]);

  // Canvas 60fps Viewport + Playtest com colisões AABB reais & RigidBody
  useEffect(() => {
    if (activeTab !== 'viewport' && activeTab !== 'playtest') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const FLOOR_Y = 384;
    let animId: number;
    const render = () => {
      if (document.hidden) {
        animId = requestAnimationFrame(render);
        return;
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Grade 32px
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
      ctx.lineWidth = 1;
      for (let x = 0; x < canvas.width; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke(); }
      for (let y = 0; y < canvas.height; y += 32) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke(); }

      // Piso base
      ctx.fillStyle = '#141428';
      ctx.fillRect(0, FLOOR_Y, canvas.width, canvas.height - FLOOR_Y);

      if (activeTab === 'playtest') {
        const p = playerRef.current;
        const keys = keysRef.current;
        const bodies = simBodiesRef.current;
        const solids = bodies.filter(b => b.type !== 'Player' && b.type !== 'Camera' && b.type !== 'Light' && b.type !== 'Audio' && b.type !== 'Enemy' && b.hasCollider);

        // Movimento horizontal + resolução AABB X
        if (keys.has('arrowleft') || keys.has('a')) p.vx -= 0.85;
        if (keys.has('arrowright') || keys.has('d')) p.vx += 0.85;
        if ((keys.has('arrowup') || keys.has('w') || keys.has(' ')) && p.grounded) {
          p.vy = -10.5;
          p.grounded = false;
        }
        p.vx *= friction;
        p.x = Math.max(p.w / 2, Math.min(canvas.width - p.w / 2, p.x + p.vx));
        for (const s of solids) {
          if (overlapsAABB(p, s)) {
            if (p.vx > 0) p.x = s.x - (s.w + p.w) / 2;
            else if (p.vx < 0) p.x = s.x + (s.w + p.w) / 2;
            p.vx = 0;
          }
        }

        // Gravidade vertical + resolução AABB Y (plataformas + chão)
        p.vy += gravity;
        p.y += p.vy;
        p.grounded = false;
        for (const s of solids) {
          if (overlapsAABB(p, s)) {
            if (p.vy >= 0) {
              p.y = s.y - (s.h + p.h) / 2;
              p.vy = 0;
              p.grounded = true;
            } else {
              p.y = s.y + (s.h + p.h) / 2;
              p.vy = 0;
            }
          }
        }
        if (p.y + p.h / 2 >= FLOOR_Y) {
          p.y = FLOOR_Y - p.h / 2;
          p.vy = 0;
          p.grounded = true;
        }
        if (p.y - p.h / 2 < 0) {
          p.y = p.h / 2;
          p.vy = 0;
        }

        // RigidBodies dinâmicos + colisões com Enemy
        for (const b of bodies) {
          if (b.type === 'Player' || b.type === 'Camera' || b.type === 'Light' || b.type === 'Audio') continue;
          if (b.isRigidBody && b.type !== 'Tilemap') {
            b.vy += gravity * 0.7;
            b.y += b.vy;
            for (const s of solids) {
              if (s.id !== b.id && overlapsAABB(b, s) && b.vy >= 0) {
                b.y = s.y - (s.h + b.h) / 2;
                b.vy = 0;
              }
            }
            if (b.y + b.h / 2 >= FLOOR_Y) {
              b.y = FLOOR_Y - b.h / 2;
              b.vy = 0;
            }
          }
          if (b.type === 'Enemy' && b.hasCollider && overlapsAABB(p, b)) {
            if (p.flash === 0) {
              p.hits++;
              p.flash = 22;
              p.vy = -7;
              p.vx = p.x < b.x ? -6 : 6;
            }
          }
        }
        if (p.flash > 0) p.flash--;

        // Desenha entidades simuladas
        for (const b of bodies) {
          if (b.type === 'Player' || b.type === 'Camera') continue;
          ctx.fillStyle =
            b.type === 'Tilemap' ? 'rgba(16, 185, 129, 0.25)' :
            b.type === 'Enemy' ? 'rgba(244, 63, 94, 0.32)' :
            'rgba(245, 158, 11, 0.26)';
          ctx.strokeStyle =
            b.type === 'Tilemap' ? '#10b981' :
            b.type === 'Enemy' ? '#f43f5e' :
            '#f59e0b';
          ctx.lineWidth = 1.5;
          ctx.fillRect(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h);
          ctx.strokeRect(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h);
          ctx.fillStyle = '#e2e8f0';
          ctx.font = '9px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(b.name, b.x, b.y + 3);
        }

        // Desenha Player
        ctx.fillStyle = p.flash > 0 ? '#f43f5e' : '#6366f1';
        ctx.shadowBlur = 12;
        ctx.shadowColor = p.flash > 0 ? '#f43f5e' : '#6366f1';
        ctx.fillRect(p.x - p.w / 2, p.y - p.h / 2, p.w, p.h);
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#fff';
        ctx.font = '10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`PLAYER (${Math.round(p.x)},${Math.round(p.y)})`, p.x, p.y - p.h / 2 - 8);

        // HUD canto inferior esquerdo
        ctx.fillStyle = 'rgba(8,8,18,0.85)';
        ctx.fillRect(10, 354, 340, 22);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '10px monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`Chão: ${p.grounded ? 'SIM' : 'NO AR'} | Hits: ${p.hits} | R: Reiniciar`, 18, 369);
      } else {
        // Modo Viewport (Edição + Drag)
        for (const obj of objects) {
          const isSelected = obj.id === selectedObjId;
          const { w, h } = getEntitySize(obj);
          ctx.save();
          ctx.translate(obj.x, obj.y);
          ctx.rotate((obj.rotation * Math.PI) / 180);

          ctx.fillStyle = isSelected
            ? 'rgba(99, 102, 241, 0.32)'
            : obj.type === 'Tilemap'
              ? 'rgba(16, 185, 129, 0.16)'
              : obj.type === 'Enemy'
                ? 'rgba(244, 63, 94, 0.18)'
                : 'rgba(255, 255, 255, 0.08)';
          ctx.strokeStyle = isSelected ? '#818cf8' : obj.type === 'Tilemap' ? '#10b981' : '#475569';
          ctx.lineWidth = isSelected ? 2 : 1;
          ctx.fillRect(-w / 2, -h / 2, w, h);
          ctx.strokeRect(-w / 2, -h / 2, w, h);

          ctx.fillStyle = isSelected ? '#ffffff' : '#94a3b8';
          ctx.font = '12px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(entityIcon(obj.type), 0, 4);
          ctx.font = '9px monospace';
          ctx.fillText(obj.name, 0, h / 2 + 12);

          if (obj.hasCollider) {
            ctx.strokeStyle = '#10b981';
            ctx.setLineDash([3, 3]);
            ctx.strokeRect(-w / 2 - 3, -h / 2 - 3, w + 6, h + 6);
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

  const handleSendMessage = async (customText?: string) => {
    const raw = (customText ?? inputVal).trim();
    if (!raw || isThinking) return;
    if (customText === undefined) setInputVal('');
    await sendMessage(`[GAME STUDIO | Projeto: ${activeProject} | Entidades: ${objects.length}] ${raw}`);
  };

  const handleCopyCode = (code: string) => {
    navigator.clipboard?.writeText(code).catch(() => {});
    showToast('Código copiado!');
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[#030306]">
      {toastMsg && (
        <div className="fixed top-4 right-4 z-50 bg-indigo-600 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-2xl border border-indigo-400/40 animate-fade-in">
          {toastMsg}
        </div>
      )}

      {/* Header */}
      <div className="min-h-[3.5rem] border-b border-[#1c1c2a] px-5 py-2 flex flex-wrap items-center justify-between gap-2 bg-[#07070e] flex-shrink-0">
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

        <div className="flex items-center gap-2 flex-wrap">
          <div className="bg-[#10101c] p-1 rounded-xl border border-[#222236] flex gap-1 flex-wrap">
            {[
              { id: 'viewport', label: '🎨 Viewport' },
              { id: 'playtest', label: '▶️ Playtest 2D' },
              { id: 'v0id-engine', label: '🌑 Godot / HTML5' },
              { id: 'blender', label: '🧊 Blender 3D' },
              { id: 'rea', label: '🔬 REA Lab' }
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as any)}
                className={`text-xs px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer ${
                  activeTab === tab.id ? 'bg-indigo-600 text-white' : 'text-gray-400 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExportHtml5}
            disabled={isExportingHtml5}
            title="Exportar cena atual como jogo HTML5 jogável em output/index.html"
            className="text-xs bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white font-bold px-3 py-1.5 rounded-xl cursor-pointer"
          >
            🌐 {isExportingHtml5 ? 'Exportando...' : 'Exportar HTML5'}
          </button>
        </div>
      </div>

      {/* 3 Colunas */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        {/* Coluna 1: Hierarquia */}
        <div className="w-60 border-r border-[#181824] bg-[#05050a] p-3 flex flex-col overflow-hidden flex-shrink-0">
          <div className="flex items-center justify-between mb-2 pb-2 border-b border-[#181824]">
            <span className="text-[11px] font-bold uppercase text-gray-400">Hierarquia ({objects.length})</span>
            <div className="flex gap-1">
              <button type="button" onClick={() => handleAddObject('Tilemap')} className="text-[10px] bg-indigo-600/30 text-indigo-300 border border-indigo-500/40 px-1.5 py-0.5 rounded cursor-pointer" title="Adicionar Plataforma">+ Plat</button>
              <button type="button" onClick={() => handleAddObject('Enemy')} className="text-[10px] bg-rose-600/20 text-rose-300 border border-rose-500/40 px-1.5 py-0.5 rounded cursor-pointer" title="Adicionar Inimigo">+ Obj</button>
              <button type="button" onClick={handleSaveScene} className="text-[10px] bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 px-1.5 py-0.5 rounded cursor-pointer" title="Salvar scenes/v0id_scene.json">💾</button>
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
                <span className="truncate font-mono text-[11px]">{entityIcon(obj.type)} {obj.name}</span>
                {objects.length > 1 && (
                  <button type="button" onClick={e => { e.stopPropagation(); handleDeleteObject(obj.id); }} className="text-gray-500 hover:text-red-400 px-1 cursor-pointer">✕</button>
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
        <div className="flex-1 flex flex-col bg-[#020205] overflow-y-auto items-center justify-center p-4 min-w-0">
          {(activeTab === 'viewport' || activeTab === 'playtest') && (
            <div className="w-full max-w-[660px] space-y-2">
              <div className="flex items-center justify-between text-[11px] px-1">
                <div className="flex items-center gap-2 text-gray-300 font-mono">
                  <span className={`w-2 h-2 rounded-full ${activeTab === 'playtest' ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400'}`}></span>
                  <span>
                    {activeTab === 'playtest'
                      ? 'PLAYTEST AABB — WASD / Setas + Espaço para Pular + R Reiniciar'
                      : 'Clique e arraste entidades no canvas • Salve em 💾'}
                  </span>
                </div>
                {activeTab === 'viewport' ? (
                  <label className="flex items-center gap-1.5 text-gray-400 cursor-pointer select-none">
                    <input type="checkbox" checked={snapToGrid} onChange={e => setSnapToGrid(e.target.checked)} className="accent-indigo-500" />
                    <span>Snap 16px</span>
                  </label>
                ) : (
                  <button
                    type="button"
                    onClick={() => setPlaytestResetTick(t => t + 1)}
                    className="px-2.5 py-0.5 rounded-lg bg-[#141426] hover:bg-[#1e1e38] border border-[#2a2a44] text-amber-300 font-mono text-[10px] cursor-pointer"
                  >
                    🔄 Reiniciar (R)
                  </button>
                )}
              </div>

              <div className="w-full aspect-[16/10] border border-[#202034] rounded-2xl overflow-hidden shadow-2xl relative bg-[#04040a]">
                <canvas
                  ref={canvasRef}
                  width={640}
                  height={400}
                  onPointerDown={handleCanvasPointerDown}
                  onPointerMove={handleCanvasPointerMove}
                  onPointerUp={handleCanvasPointerUp}
                  onPointerLeave={handleCanvasPointerUp}
                  className={`w-full h-full block ${activeTab === 'viewport' ? 'cursor-grab active:cursor-grabbing' : ''}`}
                />
              </div>
            </div>
          )}

          {activeTab === 'v0id-engine' && (
            <div className="w-full max-w-3xl bg-[#070712] border border-[#1e1e36] rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#181828]">
                <div>
                  <h3 className="text-sm font-extrabold text-white">🌑 Exportador Godot 4.3 + HTML5 Jogável</h3>
                  <p className="text-[11px] text-gray-400 font-mono mt-0.5 truncate max-w-md">{engineDir || projectSlug}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleScaffoldV0idEngine}
                    disabled={isScaffolding}
                    className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold px-3.5 py-2 rounded-xl cursor-pointer"
                  >
                    🚀 {isScaffolding ? 'Gerando...' : 'Gerar Projeto Godot (.tscn)'}
                  </button>
                  <button
                    type="button"
                    onClick={handleExportHtml5}
                    disabled={isExportingHtml5}
                    className="bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white text-xs font-bold px-3.5 py-2 rounded-xl cursor-pointer"
                  >
                    🌐 Exportar HTML5
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenHtml5InBrowser}
                    className="bg-[#161628] hover:bg-[#22223a] border border-[#2a2a44] text-sky-300 text-xs font-semibold px-3 py-2 rounded-xl cursor-pointer"
                  >
                    ▶ Abrir no Navegador
                  </button>
                  {godotInstalled && hasScaffold && (
                    <button
                      type="button"
                      onClick={handleOpenGodot}
                      className="bg-sky-700 hover:bg-sky-600 text-white text-xs font-bold px-3.5 py-2 rounded-xl cursor-pointer"
                    >
                      🎮 Abrir no Godot
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="bg-[#04040a] border border-[#1a1a2e] rounded-xl p-3">
                  <span className="font-bold text-indigo-300">Godot 4.3 Engine</span>
                  <p className="text-[11px] text-gray-400 mt-1">
                    {godotInstalled
                      ? `✅ Detectado em ${godotPath}`
                      : '⚠️ Não instalado no PATH (opcional — instale com `winget install GodotEngine.GodotEngine`).'}
                  </p>
                </div>
                <div className="bg-[#04040a] border border-[#1a1a2e] rounded-xl p-3">
                  <span className="font-bold text-emerald-300">HTML5 Standalone</span>
                  <p className="text-[11px] text-gray-400 mt-1">
                    ✅ 100% nativo, roda em qualquer navegador sem instalar Godot ou Blender (`output/index.html`).
                  </p>
                </div>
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
                O scaffold Godot agora exporta todos os {objects.length} nós com seus tipos reais (`CharacterBody2D`, `StaticBody2D`, `Area2D`, `Camera2D`), `CollisionShape2D` automáticos, gravidade física sincronizada e `scripts/player.gd` jogável.
              </p>
            </div>
          )}

          {activeTab === 'blender' && (
            <div className="w-full max-w-3xl bg-[#070712] border border-[#1e1e36] rounded-2xl p-5 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#181828]">
                <div>
                  <h3 className="text-sm font-extrabold text-white">🧊 Blender 3D Pipeline ({blenderInstalled ? 'Detectado' : 'Não detectado'})</h3>
                  <p className="text-[11px] text-gray-400">Exporta `.glb` otimizado direto para `assets/models/` de [{activeProject}].</p>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => handleBlenderAction('open')} disabled={isBlenderRunning} className="bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-bold px-3.5 py-2 rounded-xl cursor-pointer">
                    🎨 Abrir Blender
                  </button>
                  <button type="button" onClick={() => handleBlenderAction('run_pipeline')} disabled={isBlenderRunning} className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold px-3.5 py-2 rounded-xl cursor-pointer">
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
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#181828]">
                <div>
                  <h3 className="text-sm font-extrabold text-white">🔬 REA Reverse Engineering Lab</h3>
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    Ferramentas locais detectadas: {reaProviders.length > 0 ? reaProviders.join(', ') : 'nenhuma no PATH (usa npx rea-agents)'}
                  </p>
                </div>
                <button type="button" onClick={handleRunRea} disabled={isReaRunning} className="bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-bold px-4 py-2 rounded-xl cursor-pointer">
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

        {/* Coluna 3: Inspetor Editável + Assets + Game Design AI (SSE) */}
        <div className="w-80 lg:w-96 border-l border-[#181824] bg-[#05050a] flex flex-col overflow-hidden flex-shrink-0 p-3 space-y-3">
          {/* Inspetor Completo */}
          {selectedObj && (
            <div className="bg-[#0a0a14] border border-[#1c1c2a] rounded-2xl p-3 space-y-2 text-xs shrink-0">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold uppercase text-[11px] text-indigo-300">Inspetor</h3>
                <button
                  type="button"
                  onClick={handleDuplicateSelected}
                  className="text-[10px] px-2 py-0.5 rounded bg-[#141424] hover:bg-indigo-950/60 border border-[#24243a] text-gray-300 cursor-pointer"
                >
                  📋 Duplicar
                </button>
              </div>
              <div className="grid grid-cols-12 gap-1.5">
                <input
                  type="text"
                  value={selectedObj.name}
                  onChange={e => updateSelectedProp('name', e.target.value)}
                  className="col-span-7 bg-[#050508] border border-[#202030] rounded-lg px-2 py-1 text-gray-100 font-mono text-[11px]"
                  placeholder="Nome"
                />
                <select
                  value={selectedObj.type}
                  onChange={e => updateSelectedProp('type', e.target.value as EntityType)}
                  className="col-span-5 bg-[#050508] border border-[#202030] rounded-lg px-1.5 py-1 text-indigo-300 font-mono text-[11px]"
                >
                  {ENTITY_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-4 gap-1.5 text-[10px] font-mono">
                <label className="text-gray-500">X
                  <input type="number" value={selectedObj.x} onChange={e => updateSelectedProp('x', Number(e.target.value))} className="w-full mt-0.5 bg-[#050508] border border-[#202030] rounded px-1.5 py-1 text-gray-200" />
                </label>
                <label className="text-gray-500">Y
                  <input type="number" value={selectedObj.y} onChange={e => updateSelectedProp('y', Number(e.target.value))} className="w-full mt-0.5 bg-[#050508] border border-[#202030] rounded px-1.5 py-1 text-gray-200" />
                </label>
                <label className="text-gray-500">Larg
                  <input type="number" min={12} max={640} value={selectedObj.width || (selectedObj.type === 'Tilemap' ? 180 : 36)} onChange={e => updateSelectedProp('width', Number(e.target.value))} className="w-full mt-0.5 bg-[#050508] border border-[#202030] rounded px-1.5 py-1 text-gray-200" />
                </label>
                <label className="text-gray-500">Alt
                  <input type="number" min={12} max={400} value={selectedObj.height || (selectedObj.type === 'Tilemap' ? 24 : 36)} onChange={e => updateSelectedProp('height', Number(e.target.value))} className="w-full mt-0.5 bg-[#050508] border border-[#202030] rounded px-1.5 py-1 text-gray-200" />
                </label>
              </div>
              <div className="flex items-center justify-between pt-0.5 text-[11px]">
                <label className="flex items-center gap-1.5 cursor-pointer text-gray-300">
                  <input type="checkbox" checked={selectedObj.hasCollider} onChange={e => updateSelectedProp('hasCollider', e.target.checked)} className="accent-indigo-500" />
                  <span>Collider</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer text-gray-300">
                  <input type="checkbox" checked={selectedObj.isRigidBody} onChange={e => updateSelectedProp('isRigidBody', e.target.checked)} className="accent-indigo-500" />
                  <span>RigidBody</span>
                </label>
                <span className="text-[10px] text-gray-500 font-mono">Rot {selectedObj.rotation}°</span>
              </div>
            </div>
          )}

          {/* Assets .GLB */}
          <div className="bg-[#0a0a14] border border-[#1c1c2a] rounded-2xl p-3 shrink-0">
            <h3 className="text-[11px] font-bold uppercase text-amber-400 mb-1.5">Modelos .GLB / Assets ({projectAssets.length})</h3>
            {projectAssets.length === 0 ? (
              <p className="text-[11px] text-gray-500">Nenhum modelo em assets/models/ ainda.</p>
            ) : (
              <div className="space-y-1 max-h-20 overflow-y-auto">
                {projectAssets.map((a, i) => (
                  <div key={i} className="bg-[#050508] px-2 py-1 rounded text-[11px] font-mono text-emerald-300 truncate">🧊 {a}</div>
                ))}
              </div>
            )}
          </div>

          {/* Chat Game Design AI com SSE + Approval Gate + Histórico */}
          <div className="bg-[#0a0a14] border border-[#1c1c2a] rounded-2xl p-3 flex-1 flex flex-col min-h-0">
            <div className="flex items-center justify-between mb-2 shrink-0">
              <div className="flex items-center gap-1.5">
                <h3 className="text-xs font-bold uppercase text-indigo-300">🤖 Game Design AI</h3>
                <span className="text-[9px] text-emerald-400 bg-emerald-950/60 border border-emerald-800/50 px-1.5 py-0.5 rounded font-mono">SSE</span>
              </div>
              <button
                type="button"
                onClick={async () => {
                  const ok = await markLastGold();
                  showToast(ok ? '⭐ Resposta marcada como [APPROVED_GOLD]!' : 'Nenhuma resposta salva para marcar.');
                }}
                className="text-[10px] px-1.5 py-0.5 rounded bg-[#141424] hover:bg-amber-950/60 text-amber-300 cursor-pointer"
                title="Aprovar última resposta como GOLD"
              >
                ⭐
              </button>
            </div>

            <div className="flex gap-1 mb-2 overflow-x-auto shrink-0">
              {[
                { label: 'GDScript Inimigo', q: 'Crie um script GDScript em scripts/enemy.gd com patrulha horizontal e dano no Player.' },
                { label: 'Melhorar Física', q: 'Analise scripts/player.gd e sugira coyote time + jump buffer.' }
              ].map((chip, i) => (
                <button
                  key={i}
                  type="button"
                  disabled={isThinking}
                  onClick={() => handleSendMessage(chip.q)}
                  className="text-[10px] px-2 py-0.5 rounded-lg bg-[#121222] hover:bg-indigo-950/50 border border-[#222238] text-gray-300 shrink-0 cursor-pointer disabled:opacity-40"
                >
                  ⚡ {chip.label}
                </button>
              ))}
            </div>

            <div ref={chatScrollRef} className="flex-1 overflow-y-auto space-y-2 mb-2 text-xs min-h-0">
              {messages.map((m, idx) => (
                <div key={idx} className="bg-[#06060c] p-2 rounded-lg border border-[#181824]">
                  <div className="flex items-center gap-1.5 mb-0.5">
                    <p className="text-[9px] text-gray-500">{m.sender}</p>
                    {m.isGold && <span className="text-[9px] text-amber-400 font-bold">★ GOLD</span>}
                  </div>
                  {m.sender === 'Você' ? (
                    <p className="text-gray-200 text-[11px] whitespace-pre-wrap">{m.text}</p>
                  ) : (
                    <MarkdownRenderer content={m.text || (isThinking ? '...' : '')} onCopyCode={handleCopyCode} />
                  )}
                </div>
              ))}

              {isThinking && liveSteps.length > 0 && (
                <div className="space-y-1 bg-[#0b0b16] border border-[#1d1d30] rounded-lg p-2">
                  {liveSteps.slice(-5).map((s, i) => (
                    <div key={i} className="flex items-center gap-1 text-[10px] font-mono text-gray-300 truncate">
                      <span>{s.status === 'running' ? '⚙️' : s.status === 'error' ? '❌' : '✅'}</span>
                      <span className="text-indigo-300">{s.tool}</span>
                    </div>
                  ))}
                </div>
              )}

              {pendingApproval && (
                <div className="p-2.5 rounded-xl bg-amber-950/50 border border-amber-500/50 space-y-1.5">
                  <div className="text-[10px] font-bold text-amber-300">⚠️ Autorizar comando ({pendingApproval.tool})</div>
                  <pre className="text-[10px] font-mono bg-black/50 text-amber-200 p-1.5 rounded overflow-x-auto">{pendingApproval.command}</pre>
                  <div className="flex gap-1.5">
                    <button type="button" onClick={() => respondApproval(pendingApproval.approvalId, true)} className="flex-1 py-1 rounded bg-emerald-600 text-white text-[10px] font-bold cursor-pointer">Autorizar</button>
                    <button type="button" onClick={() => respondApproval(pendingApproval.approvalId, false)} className="flex-1 py-1 rounded bg-rose-700 text-white text-[10px] font-bold cursor-pointer">Recusar</button>
                  </div>
                </div>
              )}

              {isThinking && liveSteps.length === 0 && !pendingApproval && (
                <p className="text-[10px] text-indigo-400 animate-pulse">Pensando...</p>
              )}
            </div>

            <div className="flex gap-2 shrink-0">
              <input
                value={inputVal}
                onChange={e => setInputVal(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleSendMessage()}
                placeholder="Peça scripts Godot/HTML5..."
                className="flex-1 bg-[#050508] border border-[#202030] rounded-xl px-2.5 py-1.5 text-xs text-gray-200 outline-none"
              />
              {isThinking ? (
                <button type="button" onClick={stop} className="bg-rose-600 hover:bg-rose-500 text-white text-xs px-3 py-1.5 rounded-xl font-bold cursor-pointer">⏹</button>
              ) : (
                <button type="button" onClick={() => handleSendMessage()} className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs px-3 py-1.5 rounded-xl font-bold cursor-pointer">↵</button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
