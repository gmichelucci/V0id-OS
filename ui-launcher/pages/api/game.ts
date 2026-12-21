import type { NextApiRequest, NextApiResponse } from 'next';
import { execFile, execFileSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { V0ID_ROOT, VAULT_ROOT, resolveProjectDir } from '../../lib/v0idServer';

export function findBlenderPath(): string | null {
  try {
    const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
    const out = execFileSync(cmd, ['blender'], { encoding: 'utf8', windowsHide: true, timeout: 4000 }).trim();
    const first = out.split(/\r?\n/)[0]?.trim();
    if (first && fs.existsSync(first)) return first;
  } catch {}

  // Escaneia versões instaladas dinamicamente (cobre Blender 4.5, 5.0, etc.)
  const dynamicRoots = [
    'C:\\Program Files\\Blender Foundation',
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Blender Foundation')
  ];
  for (const base of dynamicRoots) {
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

  const commonPaths = [
    '/usr/bin/blender',
    '/usr/local/bin/blender',
    '/opt/blender/blender',
    path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Steam', 'steamapps', 'common', 'Blender', 'blender.exe')
  ];

  for (const p of commonPaths) {
    if (p && fs.existsSync(p)) return p;
  }
  return null;
}

function isValidBlenderExecutable(exePath: string): boolean {
  const base = path.basename(String(exePath || '')).toLowerCase();
  return (base === 'blender.exe' || base === 'blender') && fs.existsSync(exePath);
}

export function findGodotPath(): string | null {
  try {
    const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
    for (const name of ['godot', 'godot4']) {
      try {
        const out = execFileSync(cmd, [name], { encoding: 'utf8', windowsHide: true, timeout: 3000 }).trim();
        const first = out.split(/\r?\n/)[0]?.trim();
        if (first && fs.existsSync(first)) return first;
      } catch {}
    }
  } catch {}
  return null;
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
      return { w: (Number(o.width) || (o.type === 'Tilemap' ? 240 : 40)) * s, h: (Number(o.height) || (o.type === 'Tilemap' ? 28 : 40)) * s };
    }
    function resetState() {
      const pObj = SCENE.objects.find(o => o.type === 'Player') || { x: 140, y: 200 };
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
          b.vy += grav * 0.6;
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
      ctx.fillText('Colisões c/ Inimigos: ' + hits + ' | Pos: (' + Math.round(player.x) + ',' + Math.round(player.y) + ')', 12, 20);
      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  </script>
</body>
</html>`;
}

async function resolveEngineDir(projectId?: string): Promise<string> {
  const cleanId = String(projectId || 'v0id').toLowerCase().trim();
  const base = await resolveProjectDir(cleanId);
  if (base) {
    // Se o próprio projeto já é um projeto Godot (project.godot na raiz), usa ele direto
    if (fs.existsSync(path.join(base, 'project.godot'))) return base;
    return path.join(base, 'src', 'v0id-game-engine');
  }
  return path.join(VAULT_ROOT, cleanId === 'global' ? 'v0id_game' : cleanId, 'src', 'v0id-game-engine');
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const action = String(req.query.action || 'status');

  // 1. STATUS GERAL DO AMBIENTE
  if (req.method === 'GET' && action === 'status') {
    const blenderExe = findBlenderPath();
    const godotExe = findGodotPath();
    const projectId = String(req.query.projectId || 'v0id');
    const engineDir = await resolveEngineDir(projectId);
    const sceneFile = path.join(engineDir, 'scenes', 'v0id_scene.json');
    let savedScene: any = null;
    if (fs.existsSync(sceneFile)) {
      try { savedScene = JSON.parse(fs.readFileSync(sceneFile, 'utf8')); } catch {}
    }
    const modelsDir = path.join(engineDir, 'assets', 'models');
    const assets = fs.existsSync(modelsDir) ? fs.readdirSync(modelsDir) : [];

    return res.status(200).json({
      engine: 'V0id Game Engine (Godot 4.3 Architecture - MIT)',
      speedTier: 'C++ Native / GDExtension + GDScript',
      engineDir,
      hasScaffold: fs.existsSync(path.join(engineDir, 'project.godot')),
      savedScene,
      assets,
      godot: {
        installed: !!godotExe,
        path: godotExe || ''
      },
      blender: {
        isFree: true,
        license: 'GNU GPL v2+ (100% Gratuito & Livre)',
        installed: !!blenderExe,
        path: blenderExe || ''
      }
    });
  }

  // 2. SALVAR CENA DA UI NO DISCO (scenes/v0id_scene.json)
  if (req.method === 'POST' && action === 'save_scene') {
    const { projectId = 'v0id', objects = [], physics = { gravity: 9.8, friction: 0.2 } } = req.body || {};
    const engineDir = await resolveEngineDir(projectId);
    const scenesDir = path.join(engineDir, 'scenes');
    fs.mkdirSync(scenesDir, { recursive: true });
    const sceneFile = path.join(scenesDir, 'v0id_scene.json');
    fs.writeFileSync(sceneFile, JSON.stringify({ objects, physics, updatedAt: new Date().toISOString() }, null, 2), 'utf8');
    return res.status(200).json({ success: true, path: sceneFile, message: `Cena salva em ${sceneFile}` });
  }

  // 3. GERAR V0ID GAME ENGINE NO DISCO DO PROJETO ATIVO (INCLUINDO PASTAS local:!)
  if (req.method === 'POST' && action === 'scaffold_engine') {
    const { projectId = 'v0id', projectName = 'V0idGame', objects = [], physics } = req.body || {};
    const projectDir = await resolveEngineDir(projectId);

    try {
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
config/description="Desenvolvido no V0id Game Studio com Godot 4 + Blender Pipeline."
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

[physics]
2d/default_gravity=${godotGravity}
`;
      fs.writeFileSync(path.join(projectDir, 'project.godot'), projectGodotContent, 'utf8');

      // Serializa nós reais da Hierarquia da UI no main.tscn (com CollisionShape2D & script de player)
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
            const scriptLine = normType === 'player' ? `\nscript = ExtResource("2_player")` : '';
            let block = `\n[node name="${nodeName}" type="${nodeType}" parent="."]\nposition = Vector2(${Number(o.x) || 0}, ${Number(o.y) || 0})\nscale = Vector2(${Number(o.scale) || 1}, ${Number(o.scale) || 1})${scriptLine}`;
            if (o.hasCollider && normType !== 'camera') {
              const shapeId = `RectangleShape2D_${idx + 1}`;
              const w = Number(o.width) || (normType === 'tilemap' ? 240 : 40);
              const h = Number(o.height) || (normType === 'tilemap' ? 28 : 40);
              subResources.push(`[sub_resource type="RectangleShape2D" id="${shapeId}"]\nsize = Vector2(${w}, ${h})`);
              block += `\n\n[node name="CollisionShape2D" type="CollisionShape2D" parent="${nodeName}"]\nshape = SubResource("${shapeId}")`;
            }
            return block;
          }).join('\n')
        : '';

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

      const mainGdContent = `extends Node2D

func _ready():
\tprint("V0id Game Engine inicializada — Projeto: ${safeName}")

func _process(_delta):
\tpass
`;
      fs.writeFileSync(path.join(projectDir, 'scripts', 'main.gd'), mainGdContent, 'utf8');

      const playerGdContent = `extends CharacterBody2D

const SPEED = 280.0
const JUMP_VELOCITY = -460.0

func _physics_process(delta: float) -> void:
\tif not is_on_floor():
\t\tvelocity += get_gravity() * delta

\tif Input.is_action_just_pressed("ui_accept") and is_on_floor():
\t\tvelocity.y = JUMP_VELOCITY

\tvar direction := Input.get_axis("ui_left", "ui_right")
\tif direction:
\t\tvelocity.x = direction * SPEED
\telse:
\t\tvelocity.x = move_toward(velocity.x, 0, SPEED)

\tmove_and_slide()
`;
      fs.writeFileSync(path.join(projectDir, 'scripts', 'player.gd'), playerGdContent, 'utf8');

      const cppHeaderContent = `#pragma once
#include <godot_cpp/classes/node2d.hpp>

namespace godot {
class V0idHighSpeedController : public Node2D {
    GDCLASS(V0idHighSpeedController, Node2D)
protected:
    static void _bind_methods();
public:
    void _physics_process(double delta) override;
};
}
`;
      fs.writeFileSync(path.join(projectDir, 'src_cpp', 'v0id_engine.h'), cppHeaderContent, 'utf8');
      fs.writeFileSync(path.join(projectDir, 'src_cpp', 'v0id_engine.cpp'), `#include "v0id_engine.h"\nusing namespace godot;\nvoid V0idHighSpeedController::_bind_methods() {}\nvoid V0idHighSpeedController::_physics_process(double) {}\n`, 'utf8');

      const blenderScriptContent = `import bpy, os
out_dir = os.path.dirname(os.path.abspath(__file__))
target_glb = os.path.join(out_dir, "..", "assets", "models", "asset_v0id.glb")
os.makedirs(os.path.dirname(target_glb), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=target_glb, export_format='GLB', export_apply=True, export_yup=True)
print("[V0id Pipeline] GLB exportado:", target_glb)
`;
      fs.writeFileSync(path.join(projectDir, 'tools', 'blender_export_pipeline.py'), blenderScriptContent, 'utf8');

      return res.status(200).json({
        success: true,
        path: projectDir,
        message: `V0id Game Engine gerada com sucesso em: ${projectDir}`,
        files: [
          'project.godot',
          'scenes/main.tscn',
          'scenes/v0id_scene.json',
          'scripts/main.gd',
          'scripts/player.gd',
          'src_cpp/v0id_engine.{h,cpp}',
          'tools/blender_export_pipeline.py'
        ]
      });
    } catch (e: any) {
      return res.status(500).json({ success: false, error: e.message });
    }
  }

  // 3.5 EXPORTAR JOGO HTML5 JOGÁVEL STANDALONE (output/index.html)
  if (req.method === 'POST' && action === 'export_html5') {
    const { projectId = 'v0id', projectName = 'V0idGame', objects = [], physics = { gravity: 0.5, friction: 0.86 } } = req.body || {};
    const base = (await resolveProjectDir(String(projectId))) || path.join(VAULT_ROOT, String(projectId || 'v0id_game'));
    const outDir = path.join(base, 'output');
    fs.mkdirSync(outDir, { recursive: true });
    const outFile = path.join(outDir, 'index.html');
    const html = buildStandaloneHtml5Game(projectName, Array.isArray(objects) ? objects : [], physics);
    fs.writeFileSync(outFile, html, 'utf8');
    return res.status(200).json({
      success: true,
      path: outFile,
      message: `Jogo HTML5 jogável exportado em ${outFile} (abra no Code Studio Preview ou no navegador!).`
    });
  }

  // 3.6 ABRIR PROJETO NO GODOT (se instalado)
  if (req.method === 'POST' && action === 'open_godot') {
    const { projectId = 'v0id' } = req.body || {};
    const godotExe = findGodotPath();
    if (!godotExe) {
      return res.status(404).json({
        success: false,
        error: 'Godot não detectado no PATH. Instale com "winget install GodotEngine.GodotEngine".'
      });
    }
    const engineDir = await resolveEngineDir(String(projectId));
    const projFile = path.join(engineDir, 'project.godot');
    if (!fs.existsSync(projFile)) {
      return res.status(404).json({ success: false, error: 'Gere o scaffold Godot primeiro (project.godot não encontrado).' });
    }
    execFile(godotExe, ['--editor', '--path', engineDir], { windowsHide: false }, () => {});
    return res.status(200).json({ success: true, message: `Godot Editor iniciado em ${engineDir}` });
  }

  // 4. ABRIR BLENDER OU EXECUTAR PIPELINE HEADLESS (whitelist estrita de executável blender)
  if (req.method === 'POST' && action === 'blender_action') {
    const { actionType = 'open', customPath, projectId = 'v0id', blendFile } = req.body || {};
    let candidateExe: string | null = null;
    if (typeof customPath === 'string' && customPath.trim()) {
      const cleaned = path.resolve(customPath.trim());
      if (!isValidBlenderExecutable(cleaned)) {
        return res.status(403).json({
          success: false,
          error: 'Executável inválido: apenas o binário oficial blender.exe / blender é permitido.'
        });
      }
      candidateExe = cleaned;
    } else {
      candidateExe = findBlenderPath();
    }

    if (!candidateExe || !isValidBlenderExecutable(candidateExe)) {
      return res.status(404).json({
        success: false,
        error: 'Blender não encontrado. Instale com "winget install BlenderFoundation.Blender" ou informe o caminho do blender.exe.'
      });
    }

    if (actionType === 'open') {
      const openArgs = (blendFile && fs.existsSync(String(blendFile))) ? [String(blendFile)] : [];
      execFile(candidateExe, openArgs, { windowsHide: false }, () => {});
      return res.status(200).json({ success: true, message: `Blender iniciado (${candidateExe}).` });
    }

    if (actionType === 'run_pipeline') {
      const scriptPath = path.join(V0ID_ROOT, '04_studios_tools', 'game-studio', 'blender', 'blender_headless_pipeline.py');
      const engineDir = await resolveEngineDir(projectId);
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
}
