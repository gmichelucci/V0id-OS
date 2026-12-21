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
`;
      fs.writeFileSync(path.join(projectDir, 'project.godot'), projectGodotContent, 'utf8');

      // Serializa nós reais da Hierarquia da UI no main.tscn! (case-insensitive)
      const extraNodes = Array.isArray(objects)
        ? objects.map((o: any, idx: number) => {
            const nodeName = String(o.name || `Object_${idx}`).replace(/[^a-zA-Z0-9_]/g, '_');
            const normType = String(o.type || '').toLowerCase();
            const nodeType = normType === 'player' ? 'CharacterBody2D' : (normType === 'camera' ? 'Camera2D' : 'Node2D');
            return `\n[node name="${nodeName}" type="${nodeType}" parent="."]\nposition = Vector2(${Number(o.x) || 0}, ${Number(o.y) || 0})\nscale = Vector2(${Number(o.scale) || 1}, ${Number(o.scale) || 1})`;
          }).join('\n')
        : '';

      const mainSceneContent = `[gd_scene load_steps=2 format=3 uid="uid://v0id_main_scene"]

[ext_resource type="Script" path="res://scripts/main.gd" id="1_main"]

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
          JSON.stringify({ objects, physics: preservedPhysics || { gravity: 9.8, friction: 0.2 }, updatedAt: new Date().toISOString() }, null, 2),
          'utf8'
        );
      }

      const mainGdContent = `extends Node2D

func _ready():
    print("V0id Game Engine inicializada — Projeto: ${safeName}")

func _process(_delta):
    pass
`;
      fs.writeFileSync(path.join(projectDir, 'scripts', 'main.gd'), mainGdContent, 'utf8');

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
          'src_cpp/v0id_engine.{h,cpp}',
          'tools/blender_export_pipeline.py'
        ]
      });
    } catch (e: any) {
      return res.status(500).json({ success: false, error: e.message });
    }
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
