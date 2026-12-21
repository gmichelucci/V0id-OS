import type { NextApiRequest, NextApiResponse } from 'next';
import { execFile, execFileSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import {
  V0ID_ROOT,
  VAULT_ROOT,
  resolveProjectDir,
  safeResolve,
  getRouterModule,
  getGameRuntimeModule
} from '../../lib/v0idServer';

// Mantido para compatibilidade com omnimedia.ts
export function findBlenderPath(): string | null {
  const portableRoot = path.join(V0ID_ROOT, '04_studios_tools', 'game-studio', 'engines', 'blender');
  if (fs.existsSync(portableRoot)) {
    const walk = (d: string, depth = 0): string | null => {
      if (depth > 3) return null;
      try {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
          const full = path.join(d, e.name);
          if (!e.isDirectory() && e.name.toLowerCase() === 'blender.exe') return full;
          if (e.isDirectory()) {
            const hit = walk(full, depth + 1);
            if (hit) return hit;
          }
        }
      } catch {}
      return null;
    };
    const portHit = walk(portableRoot);
    if (portHit) return portHit;
  }

  try {
    const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
    const out = execFileSync(cmd, ['blender'], { encoding: 'utf8', windowsHide: true, timeout: 3000 }).trim();
    const first = out.split(/\r?\n/)[0]?.trim();
    if (first && fs.existsSync(first)) return first;
  } catch {}

  for (const base of ['C:\\Program Files\\Blender Foundation', path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Blender Foundation')]) {
    if (!base || !fs.existsSync(base)) continue;
    try {
      const dirs = fs.readdirSync(base, { withFileTypes: true })
        .filter(d => d.isDirectory() && d.name.toLowerCase().startsWith('blender'))
        .map(d => d.name)
        .sort()
        .reverse();
      for (const d of dirs) {
        const exe = path.join(base, d, 'blender.exe');
        if (fs.existsSync(exe)) return exe;
      }
    } catch {}
  }
  return null;
}

async function resolveEngineDir(projectId?: string): Promise<string> {
  const cleanId = String(projectId || 'v0id').toLowerCase().trim();
  const base = await resolveProjectDir(cleanId);
  if (base) {
    if (fs.existsSync(path.join(base, 'project.godot'))) return base;
    return path.join(base, 'src', 'v0id-game-engine');
  }
  return path.join(VAULT_ROOT, cleanId === 'global' ? 'v0id_game' : cleanId, 'src', 'v0id-game-engine');
}

function buildStandaloneHtml5Game(projectName: string, objects: any[], physics: { gravity: number; friction: number }): string {
  const safeTitle = String(projectName || 'V0id Game').replace(/[<>&"]/g, '');
  const sceneJson = JSON.stringify({ objects, physics }).replace(/<\/script/gi, '<\\/script');
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle} — V0id Game Engine (HTML5)</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { background: #04040a; color: #e2e8f0; font-family: ui-monospace, monospace; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 100vh; gap: 12px; }
    canvas { border: 1px solid #262642; border-radius: 14px; background: #070712; box-shadow: 0 20px 60px rgba(0,0,0,0.65); max-width: 96vw; }
    .hud { font-size: 12px; color: #94a3b8; display: flex; gap: 16px; }
    .hud b { color: #818cf8; }
  </style>
</head>
<body>
  <div class="hud"><span><b>${safeTitle}</b></span><span>WASD / Setas: Mover</span><span>Espaço / W: Pular</span><span>R: Reiniciar</span></div>
  <canvas id="game" width="640" height="400"></canvas>
  <script>
    const SCENE = ${sceneJson};
    const canvas = document.getElementById('game');
    const ctx = canvas.getContext('2d');
    const grav = Number(SCENE.physics?.gravity ?? 0.5);
    const fric = Number(SCENE.physics?.friction ?? 0.86);
    const keys = new Set();
    let hits = 0, flash = 0;

    function sizeOf(o) {
      const s = Number(o.scale || 1);
      return { w: (Number(o.width) || (o.type === 'Tilemap' ? 180 : 36)) * s, h: (Number(o.height) || (o.type === 'Tilemap' ? 24 : 36)) * s };
    }
    function resetState() {
      const pObj = SCENE.objects.find(o => o.type === 'Player') || { x: 110, y: 240 };
      player = { x: pObj.x, y: pObj.y, w: 32, h: 32, vx: 0, vy: 0, grounded: false };
      bodies = SCENE.objects.map(o => ({ ...o, ...sizeOf(o), vx: 0, vy: 0 }));
      hits = 0; flash = 0;
    }
    let player, bodies;
    resetState();

    window.addEventListener('keydown', e => {
      if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(e.key)) e.preventDefault();
      if (e.key.toLowerCase() === 'r') resetState();
      keys.add(e.key.toLowerCase());
    });
    window.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));

    function overlaps(a, b) {
      return Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2;
    }

    function step() {
      if (keys.has('arrowleft') || keys.has('a')) player.vx -= 0.85;
      if (keys.has('arrowright') || keys.has('d')) player.vx += 0.85;
      if ((keys.has('arrowup') || keys.has('w') || keys.has(' ')) && player.grounded) { player.vy = -10.5; player.grounded = false; }
      player.vy += grav;
      player.vx *= fric;
      player.x = Math.max(player.w/2, Math.min(canvas.width - player.w/2, player.x + player.vx));
      const solids = bodies.filter(b => b.type !== 'Player' && b.type !== 'Camera' && b.type !== 'Enemy' && b.hasCollider);
      for (const s of solids) {
        if (overlaps(player, s)) {
          if (player.vx > 0) player.x = s.x - (s.w + player.w) / 2;
          else if (player.vx < 0) player.x = s.x + (s.w + player.w) / 2;
          player.vx = 0;
        }
      }
      player.y += player.vy;
      player.grounded = false;
      for (const s of solids) {
        if (overlaps(player, s)) {
          if (player.vy >= 0) { player.y = s.y - (s.h + player.h) / 2; player.vy = 0; player.grounded = true; }
          else { player.y = s.y + (s.h + player.h) / 2; player.vy = 0; }
        }
      }
      if (player.y + player.h/2 >= canvas.height - 16) { player.y = canvas.height - 16 - player.h/2; player.vy = 0; player.grounded = true; }
      if (player.y < player.h/2) { player.y = player.h/2; player.vy = 0; }

      for (const b of bodies) {
        if (b.type === 'Player' || b.type === 'Camera' || b.type === 'Tilemap') continue;
        if (b.isRigidBody) {
          b.vy += grav * 0.7;
          b.y += b.vy;
          for (const s of solids) {
            if (s.id !== b.id && overlaps(b, s) && b.vy >= 0) { b.y = s.y - (s.h + b.h) / 2; b.vy = 0; }
          }
          if (b.y + b.h/2 >= canvas.height - 16) { b.y = canvas.height - 16 - b.h/2; b.vy = 0; }
        }
        if (b.type === 'Enemy' && b.hasCollider && overlaps(player, b)) {
          if (flash === 0) { hits++; flash = 20; player.vy = -7; player.vx = player.x < b.x ? -6 : 6; }
        }
      }
      if (flash > 0) flash--;

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = 'rgba(255,255,255,0.04)';
      for (let x = 0; x < canvas.width; x += 32) { ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,canvas.height); ctx.stroke(); }
      for (let y = 0; y < canvas.height; y += 32) { ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(canvas.width,y); ctx.stroke(); }
      ctx.fillStyle = '#141428';
      ctx.fillRect(0, canvas.height - 16, canvas.width, 16);

      for (const b of bodies) {
        if (b.type === 'Player' || b.type === 'Camera') continue;
        ctx.fillStyle = b.type === 'Tilemap' ? 'rgba(16,185,129,0.28)' : b.type === 'Enemy' ? 'rgba(244,63,94,0.35)' : 'rgba(245,158,11,0.28)';
        ctx.strokeStyle = b.type === 'Tilemap' ? '#10b981' : b.type === 'Enemy' ? '#f43f5e' : '#f59e0b';
        ctx.fillRect(b.x - b.w/2, b.y - b.h/2, b.w, b.h);
        ctx.strokeRect(b.x - b.w/2, b.y - b.h/2, b.w, b.h);
      }
      ctx.fillStyle = flash > 0 ? '#f43f5e' : '#6366f1';
      ctx.fillRect(player.x - player.w/2, player.y - player.h/2, player.w, player.h);
      ctx.fillStyle = '#fff';
      ctx.font = '11px monospace';
      ctx.fillText('Hits: ' + hits + ' | Pos: (' + Math.round(player.x) + ',' + Math.round(player.y) + ')', 12, 20);
      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  </script>
</body>
</html>`;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const action = String(req.query.action || 'status');
    const rt = await getGameRuntimeModule();

    // 1. SERVIR ARQUIVO .GLB/.GLTF LOCAL COM SEGURANÇA PARA O VIEWER 3D WEBGL ('self')
    if (req.method === 'GET' && action === 'model_file') {
      const projectId = String(req.query.projectId || 'v0id');
      const file = path.basename(String(req.query.file || ''));
      if (!file || !/\.(glb|gltf)$/i.test(file)) {
        return res.status(400).json({ error: 'Arquivo 3D inválido (.glb/.gltf)' });
      }
      const engineDir = await resolveEngineDir(projectId);
      const modelsDir = path.join(engineDir, 'assets', 'models');
      const fullPath = safeResolve(modelsDir, file);
      if (!fullPath || !fs.existsSync(fullPath)) {
        return res.status(404).json({ error: 'Modelo 3D não encontrado.' });
      }
      const buf = fs.readFileSync(fullPath);
      res.setHeader('Content-Type', file.endsWith('.gltf') ? 'model/gltf+json' : 'model/gltf-binary');
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(buf);
    }

    // 1.2 POLLING LEVE DE LOGS DO GODOT + PROGRESSO DE INSTALAÇÃO PORTÁTIL
    if (req.method === 'GET' && action === 'godot_logs') {
      const projectId = String(req.query.projectId || 'v0id').toLowerCase().trim();
      return res.status(200).json({
        success: true,
        godotRun: rt.getGodotRunStatus(projectId),
        installs: rt.getInstallStates(),
        godot: rt.findGodotPaths(),
        blender: rt.findBlenderPath()
      });
    }

    // 1.5 STATUS COMPLETO DO GAME STUDIO (GODOT + BLENDER + CENA + ASSETS 3D + RUNS)
    if (req.method === 'GET' && action === 'status') {
      const projectId = String(req.query.projectId || 'v0id').toLowerCase().trim();
      const engineDir = await resolveEngineDir(projectId);
      const sceneFile = path.join(engineDir, 'scenes', 'v0id_scene.json');
      let savedScene: any = null;
      if (fs.existsSync(sceneFile)) {
        try { savedScene = JSON.parse(fs.readFileSync(sceneFile, 'utf8')); } catch {}
      }
      const modelsDir = path.join(engineDir, 'assets', 'models');
      const assets = fs.existsSync(modelsDir)
        ? fs.readdirSync(modelsDir).filter(f => /\.(glb|gltf|obj|fbx|blend)$/i.test(f))
        : [];
      const godotInfo = rt.findGodotPaths();
      const blenderInfo = rt.findBlenderPath();

      return res.status(200).json({
        engine: 'V0id Game Engine (Godot 4.3 + Blender 4.3 Integrados)',
        speedTier: 'Godot 4.3 Native + Three.js 3D Viewer + Blender Headless',
        engineDir,
        hasScaffold: fs.existsSync(path.join(engineDir, 'project.godot')),
        hasBridgePlugin: fs.existsSync(path.join(engineDir, 'addons', 'v0id_bridge', 'plugin.cfg')),
        savedScene,
        assets,
        godot: {
          installed: godotInfo.installed,
          source: godotInfo.source,
          path: godotInfo.guiExe,
          consolePath: godotInfo.consoleExe
        },
        blender: {
          isFree: true,
          license: 'GNU GPL v2+ (100% Gratuito & Livre)',
          installed: blenderInfo.installed,
          source: blenderInfo.source,
          path: blenderInfo.path
        },
        installs: rt.getInstallStates(),
        godotRun: rt.getGodotRunStatus(projectId)
      });
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

    // 2. INSTALADOR PORTÁTIL 1-CLIQUE (GODOT 4.3 / BLENDER 4.3.2 DENTRO DO V0ID)
    if (action === 'install_engine') {
      const { engine } = req.body || {};
      if (engine !== 'godot' && engine !== 'blender') {
        return res.status(400).json({ success: false, error: 'engine deve ser "godot" ou "blender".' });
      }
      const result = rt.startPortableInstall(engine);
      return res.status(200).json({
        success: true,
        started: result.started,
        installs: rt.getInstallStates(),
        message: result.started
          ? `Download oficial do ${engine === 'godot' ? 'Godot 4.3 (~55 MB)' : 'Blender 4.3.2 (~386 MB)'} iniciado em segundo plano!`
          : `Instalação do ${engine} já está em andamento.`
      });
    }

    // 3. SALVAR CENA DA UI NO DISCO (scenes/v0id_scene.json)
    if (action === 'save_scene') {
      const { projectId = 'v0id', objects = [], physics = { gravity: 0.5, friction: 0.86 } } = req.body || {};
      const engineDir = await resolveEngineDir(projectId);
      const scenesDir = path.join(engineDir, 'scenes');
      fs.mkdirSync(scenesDir, { recursive: true });
      const sceneFile = path.join(scenesDir, 'v0id_scene.json');
      fs.writeFileSync(sceneFile, JSON.stringify({ objects, physics, updatedAt: new Date().toISOString() }, null, 2), 'utf8');
      return res.status(200).json({ success: true, path: sceneFile, message: `Cena salva em ${sceneFile}` });
    }

    // 4. GERAR PROJETO GODOT 4.3 + PLUGIN LIVE BRIDGE (addons/v0id_bridge)
    if (action === 'scaffold_engine') {
      const { projectId = 'v0id', projectName = 'V0idGame', objects = [], physics } = req.body || {};
      const projectDir = await resolveEngineDir(projectId);

      const dirs = [
        path.join(projectDir, 'assets', 'models'),
        path.join(projectDir, 'assets', 'textures'),
        path.join(projectDir, 'assets', 'audio'),
        path.join(projectDir, 'scenes'),
        path.join(projectDir, 'scripts'),
        path.join(projectDir, 'src_cpp'),
        path.join(projectDir, 'tools')
      ];
      dirs.forEach(d => fs.mkdirSync(d, { recursive: true }));

      const sourceIcon = path.join(V0ID_ROOT, '04_studios_tools', 'game-studio', 'v0id_icon.svg');
      const targetIcon = path.join(projectDir, 'assets', 'v0id_icon.svg');
      if (fs.existsSync(sourceIcon)) {
        fs.copyFileSync(sourceIcon, targetIcon);
      } else {
        fs.writeFileSync(targetIcon, `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><circle cx="50" cy="50" r="23" fill="#000"/><circle cx="50" cy="50" r="24" stroke="#f59e0b" fill="none"/></svg>`, 'utf8');
      }

      const safeName = String(projectName).replace(/"/g, '');
      const gravVal = Number(physics?.gravity ?? 0.5);
      const godotGravity = Math.round(gravVal * 1960);
      const projectGodotContent = `; V0ID GAME ENGINE — CONFIGURAÇÃO DO PROJETO (Godot 4.3 MIT)
config_version=5

[application]
config/name="${safeName}"
config/description="Desenvolvido no V0id Game Studio com Godot 4.3 + Blender 4.3 Integrados."
config/version="1.0.0"
run/main_scene="res://scenes/main.tscn"
config/features=PackedStringArray("4.3", "Forward Plus")
config/icon="res://assets/v0id_icon.svg"

[boot_splash]
bg_color=Color(0.012, 0.012, 0.02, 1.0)
image="res://assets/v0id_icon.svg"
fullsize=true
use_filter=true

[display]
window/size/viewport_width=1280
window/size/viewport_height=720
window/stretch/mode="canvas_items"
window/stretch/aspect="keep"

[editor_plugins]
enabled=PackedStringArray("res://addons/v0id_bridge/plugin.cfg")

[physics]
2d/default_gravity=${godotGravity}
`;
      fs.writeFileSync(path.join(projectDir, 'project.godot'), projectGodotContent, 'utf8');

      // Serializa nós reais + CollisionShape2D + ColorRect visível dentro do Godot
      const subResources: string[] = [];
      const extraNodes = Array.isArray(objects)
        ? objects.map((o: any, idx: number) => {
            const nodeName = String(o.name || `Object_${idx}`).replace(/[^a-zA-Z0-9_]/g, '_');
            const normType = String(o.type || '').toLowerCase();
            const nodeType =
              normType === 'player' ? 'CharacterBody2D' :
              normType === 'camera' ? 'Camera2D' :
              normType === 'tilemap' ? 'StaticBody2D' :
              normType === 'enemy' ? 'Area2D' :
              normType === 'physics' && o.isRigidBody ? 'RigidBody2D' :
              'Node2D';
            const w = Number(o.width) || (normType === 'tilemap' ? 180 : 36);
            const h = Number(o.height) || (normType === 'tilemap' ? 24 : 36);
            const scriptLine = normType === 'player' ? `\nscript = ExtResource("2_player")` : '';
            // Escala coordenadas do viewport 640x400 para 1280x720 no Godot
            const gx = Math.round((Number(o.x) || 0) * 1.8);
            const gy = Math.round((Number(o.y) || 0) * 1.7);
            let block = `\n[node name="${nodeName}" type="${nodeType}" parent="."]\nposition = Vector2(${gx}, ${gy})\nscale = Vector2(${Number(o.scale) || 1}, ${Number(o.scale) || 1})${scriptLine}`;
            if (normType !== 'camera') {
              const color =
                normType === 'player' ? 'Color(0.39, 0.4, 0.95, 1)' :
                normType === 'tilemap' ? 'Color(0.06, 0.72, 0.51, 1)' :
                normType === 'enemy' ? 'Color(0.96, 0.25, 0.37, 1)' :
                'Color(0.96, 0.62, 0.04, 1)';
              block += `\n\n[node name="Visual" type="ColorRect" parent="${nodeName}"]\noffset_left = ${-w}\noffset_top = ${-h}\noffset_right = ${w}\noffset_bottom = ${h}\ncolor = ${color}`;
            }
            if (o.hasCollider && normType !== 'camera') {
              const shapeId = `RectangleShape2D_${idx + 1}`;
              subResources.push(`[sub_resource type="RectangleShape2D" id="${shapeId}"]\nsize = Vector2(${w * 2}, ${h * 2})`);
              block += `\n\n[node name="CollisionShape2D" type="CollisionShape2D" parent="${nodeName}"]\nshape = SubResource("${shapeId}")`;
            }
            return block;
          }).join('\n')
        : '';

      // Piso base sólido no Godot
      const floorShapeId = 'RectangleShape2D_Floor';
      subResources.push(`[sub_resource type="RectangleShape2D" id="${floorShapeId}"]\nsize = Vector2(1280, 48)`);

      const loadSteps = 3 + subResources.length;
      const mainSceneContent = `[gd_scene load_steps=${loadSteps} format=3 uid="uid://v0id_main_scene"]

[ext_resource type="Script" path="res://scripts/main.gd" id="1_main"]
[ext_resource type="Script" path="res://scripts/player.gd" id="2_player"]
${subResources.join('\n\n')}

[node name="World" type="Node2D"]
script = ExtResource("1_main")

[node name="Background" type="ColorRect" parent="."]
offset_right = 1280.0
offset_bottom = 720.0
color = Color(0.015, 0.015, 0.03, 1)

[node name="Ground" type="StaticBody2D" parent="."]
position = Vector2(640, 696)

[node name="GroundVisual" type="ColorRect" parent="Ground"]
offset_left = -640.0
offset_top = -24.0
offset_right = 640.0
offset_bottom = 24.0
color = Color(0.09, 0.09, 0.16, 1)

[node name="CollisionShape2D" type="CollisionShape2D" parent="Ground"]
shape = SubResource("${floorShapeId}")
${extraNodes}
`;
      fs.writeFileSync(path.join(projectDir, 'scenes', 'main.tscn'), mainSceneContent, 'utf8');

      if (Array.isArray(objects) && objects.length > 0) {
        const scenePath = path.join(projectDir, 'scenes', 'v0id_scene.json');
        let preservedPhysics = physics;
        if (!preservedPhysics && fs.existsSync(scenePath)) {
          try { preservedPhysics = JSON.parse(fs.readFileSync(scenePath, 'utf8'))?.physics; } catch {}
        }
        fs.writeFileSync(
          scenePath,
          JSON.stringify({ objects, physics: preservedPhysics || { gravity: 0.5, friction: 0.86 }, updatedAt: new Date().toISOString() }, null, 2),
          'utf8'
        );
      }

      fs.writeFileSync(
        path.join(projectDir, 'scripts', 'main.gd'),
        `extends Node2D\n\nfunc _ready():\n\tprint("[V0id Game Engine] Cena iniciada — Projeto: ${safeName}")\n`,
        'utf8'
      );

      fs.writeFileSync(
        path.join(projectDir, 'scripts', 'player.gd'),
        `extends CharacterBody2D\n\nconst SPEED = 320.0\nconst JUMP_VELOCITY = -520.0\n\nfunc _physics_process(delta: float) -> void:\n\tif not is_on_floor():\n\t\tvelocity += get_gravity() * delta\n\n\tif Input.is_action_just_pressed("ui_accept") and is_on_floor():\n\t\tvelocity.y = JUMP_VELOCITY\n\n\tvar direction := Input.get_axis("ui_left", "ui_right")\n\tif direction:\n\t\tvelocity.x = direction * SPEED\n\telse:\n\t\tvelocity.x = move_toward(velocity.x, 0, SPEED)\n\n\tmove_and_slide()\n`,
        'utf8'
      );

      const bridgeFiles = rt.installGodotBridgePlugin(projectDir);

      const blenderScriptContent = `import bpy, os\nout_dir = os.path.dirname(os.path.abspath(__file__))\ntarget_glb = os.path.join(out_dir, "..", "assets", "models", "asset_v0id.glb")\nos.makedirs(os.path.dirname(target_glb), exist_ok=True)\nbpy.ops.export_scene.gltf(filepath=target_glb, export_format='GLB', export_apply=True, export_yup=True)\nprint("[V0id Pipeline] GLB exportado:", target_glb)\n`;
      fs.writeFileSync(path.join(projectDir, 'tools', 'blender_export_pipeline.py'), blenderScriptContent, 'utf8');

      return res.status(200).json({
        success: true,
        path: projectDir,
        message: `Projeto Godot 4.3 + Live Bridge gerados em: ${projectDir}`,
        files: [
          'project.godot',
          'scenes/main.tscn',
          'scenes/v0id_scene.json',
          'scripts/main.gd',
          'scripts/player.gd',
          ...bridgeFiles,
          'tools/blender_export_pipeline.py'
        ]
      });
    }

    // 5. EXPORTAR JOGO HTML5 JOGÁVEL STANDALONE
    if (action === 'export_html5') {
      const { projectId = 'v0id', projectName = 'V0idGame', objects = [], physics = { gravity: 0.5, friction: 0.86 } } = req.body || {};
      const base = (await resolveProjectDir(String(projectId))) || path.join(VAULT_ROOT, String(projectId || 'v0id_game'));
      const outDir = path.join(base, 'output');
      fs.mkdirSync(outDir, { recursive: true });
      const outFile = path.join(outDir, 'index.html');
      fs.writeFileSync(outFile, buildStandaloneHtml5Game(projectName, Array.isArray(objects) ? objects : [], physics), 'utf8');
      return res.status(200).json({
        success: true,
        path: outFile,
        message: `Jogo HTML5 jogável exportado em ${outFile}!`
      });
    }

    // 6. RODAR JOGO GODOT REAL COM CONSOLE AO VIVO NO V0ID
    if (action === 'run_godot') {
      const projectId = String(req.body?.projectId || 'v0id').toLowerCase().trim();
      const engineDir = await resolveEngineDir(projectId);
      const runInfo = rt.runGodotGame(engineDir, projectId);
      return res.status(200).json({
        success: true,
        godotRun: runInfo,
        message: `Godot 4.3 rodando projeto "${projectId}" (PID ${runInfo.pid}) — logs capturados ao vivo!`
      });
    }

    // 7. PARAR JOGO GODOT EM EXECUÇÃO
    if (action === 'stop_godot') {
      const projectId = String(req.body?.projectId || 'v0id').toLowerCase().trim();
      rt.stopGodotGame(projectId);
      return res.status(200).json({
        success: true,
        godotRun: rt.getGodotRunStatus(projectId),
        message: 'Instância do Godot encerrada.'
      });
    }

    // 8. ABRIR PROJETO NO GODOT EDITOR (COM PLUGIN LIVE BRIDGE ATIVADO)
    if (action === 'open_godot') {
      const projectId = String(req.body?.projectId || 'v0id').toLowerCase().trim();
      const engineDir = await resolveEngineDir(projectId);
      const launched = rt.openGodotEditor(engineDir, req.body?.scene || 'res://scenes/main.tscn');
      return res.status(200).json({
        success: true,
        message: `Godot 4.3 Editor aberto com V0id Live Bridge (PID ${launched.pid})!`
      });
    }

    // 9. INSTALAR ADDON V0ID NO BLENDER EM 1 CLIQUE
    if (action === 'install_blender_addon') {
      const { customPath } = req.body || {};
      const result = await rt.installBlenderAddon(customPath);
      return res.status(200).json({
        success: true,
        output: result.output,
        message: 'Addon "V0id OS 3D Pipeline" instalado e ativado permanentemente no Blender!'
      });
    }

    // 10. GERAR MODELO 3D (.GLB) PROCEDURAL VIA IA (OMNIROUTE -> BPY -> BLENDER HEADLESS -> GODOT)
    if (action === 'generate_3d_ai') {
      const { projectId = 'v0id', prompt, modelName = 'v0id_3d_asset', customPath } = req.body || {};
      if (!prompt || !String(prompt).trim()) {
        return res.status(400).json({ success: false, error: 'Descreva o modelo 3D a ser gerado.' });
      }
      const engineDir = await resolveEngineDir(projectId);
      const { OmniRouter } = await getRouterModule();
      const router = new OmniRouter({ activeProject: String(projectId) });
      const result = await rt.generate3DModelWithAI({
        prompt: String(prompt).trim(),
        modelName,
        engineDir,
        customBlenderPath: customPath,
        router
      });
      return res.status(200).json({
        success: true,
        filename: result.filename,
        outputPath: result.outputPath,
        size: result.size,
        provider: result.provider,
        script: result.script,
        output: result.output,
        message: `Modelo 3D "${result.filename}" gerado no Blender headless e pronto no Viewer 3D + Godot!`
      });
    }

    // 11. ABRIR BLENDER (COM .BLEND OU AUTO-IMPORTANDO .GLB) OU EXECUTAR PIPELINE HEADLESS
    if (action === 'blender_action') {
      const { actionType = 'open', customPath, projectId = 'v0id', blendFile, glbFile } = req.body || {};
      const engineDir = await resolveEngineDir(projectId);

      if (actionType === 'open') {
        let resolvedGlb: string | undefined;
        if (glbFile) {
          const candidate = safeResolve(path.join(engineDir, 'assets', 'models'), path.basename(String(glbFile)));
          if (candidate && fs.existsSync(candidate)) resolvedGlb = candidate;
        }
        const opened = rt.openBlenderGui({
          customBlenderPath: customPath,
          blendFile: blendFile && fs.existsSync(String(blendFile)) ? String(blendFile) : undefined,
          glbFile: resolvedGlb
        });
        return res.status(200).json({
          success: true,
          message: resolvedGlb
            ? `Blender aberto já importando "${path.basename(resolvedGlb)}"!`
            : `Blender iniciado (${opened.exe}).`
        });
      }

      if (actionType === 'run_pipeline') {
        const detected = rt.findBlenderPath();
        const candidateExe = typeof customPath === 'string' && customPath.trim()
          ? path.resolve(customPath.trim())
          : detected.path;
        if (!candidateExe || !rt.isValidBlenderExecutable(candidateExe)) {
          return res.status(404).json({
            success: false,
            error: 'Blender não encontrado. Instale o Blender 4.3 portátil ou informe o caminho do blender.exe.'
          });
        }

        const scriptPath = path.join(V0ID_ROOT, '04_studios_tools', 'game-studio', 'blender', 'blender_headless_pipeline.py');
        const targetGlb = path.join(engineDir, 'assets', 'models', `v0id_asset_${Date.now()}.glb`);
        fs.mkdirSync(path.dirname(targetGlb), { recursive: true });

        const args = ['-b'];
        if (blendFile && fs.existsSync(String(blendFile))) {
          args.push(String(blendFile));
        }
        args.push('-P', scriptPath, '--', '--output', targetGlb, '--decimate', '0.75');

        await new Promise<void>((resolve) => {
          execFile(candidateExe, args, { timeout: 45000, windowsHide: true }, (err, stdout, stderr) => {
            res.status(200).json({
              success: !err && fs.existsSync(targetGlb),
              filename: path.basename(targetGlb),
              outputPath: targetGlb,
              output: [stdout, stderr, err?.message].filter(Boolean).join('\n').trim() || 'Pipeline Blender finalizada.'
            });
            resolve();
          });
        });
        return;
      }
    }

    return res.status(400).json({ error: 'Ação não suportada' });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
}
