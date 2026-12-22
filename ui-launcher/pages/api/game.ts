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
  getGuardModule,
  getToolsModule,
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
    // Se o usuário já criou um projeto Godot numa subpasta padrão, detecta automaticamente
    for (const sub of ['godot', 'game', path.join('src', 'v0id-game-engine')]) {
      const cand = path.join(base, sub);
      if (fs.existsSync(path.join(cand, 'project.godot'))) return cand;
    }
    return cleanId === 'v0id' ? path.join(base, 'src', 'v0id-game-engine') : base;
  }
  return path.join(VAULT_ROOT, cleanId === 'global' ? 'v0id_game' : cleanId);
}

const ALLOWED_TEXT_EXT = /\.(tscn|gd|cs|gdshader|shader|godot|cfg|tres|json|md|txt|py)$/i;

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const action = String(req.query.action || req.body?.action || 'status');
    const rt = await getGameRuntimeModule();

    // 1. SERVIR ARQUIVO .GLB/.GLTF REAL DO PROJETO PARA O VIEWER 3D WEBGL ('self')
    if (req.method === 'GET' && action === 'model_file') {
      const projectId = String(req.query.projectId || 'v0id');
      const relFile = String(req.query.file || '').trim();
      if (!relFile || !/\.(glb|gltf)$/i.test(relFile)) {
        return res.status(400).json({ error: 'Arquivo 3D inválido (.glb/.gltf)' });
      }
      const engineDir = await resolveEngineDir(projectId);
      const fullPath = safeResolve(engineDir, relFile)
        || safeResolve(path.join(engineDir, 'assets', 'models'), path.basename(relFile));
      if (!fullPath || !fs.existsSync(fullPath)) {
        return res.status(404).json({ error: 'Modelo 3D não encontrado.' });
      }
      const buf = fs.readFileSync(fullPath);
      res.setHeader('Content-Type', relFile.toLowerCase().endsWith('.gltf') ? 'model/gltf+json' : 'model/gltf-binary');
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(buf);
    }

    // 1.1 LER ARQUIVO REAL DO PROJETO GODOT (.tscn com árvore de nós real, .gd, project.godot, etc.)
    if (req.method === 'GET' && action === 'read_file') {
      const projectId = String(req.query.projectId || 'v0id');
      const relFile = String(req.query.file || '').trim();
      if (!relFile || !ALLOWED_TEXT_EXT.test(relFile)) {
        return res.status(400).json({ success: false, error: 'Tipo de arquivo não suportado para edição no Game Studio.' });
      }
      const engineDir = await resolveEngineDir(projectId);
      const fullPath = safeResolve(engineDir, relFile);
      if (!fullPath || !fs.existsSync(fullPath)) {
        return res.status(404).json({ success: false, error: `Arquivo não encontrado: ${relFile}` });
      }
      const { checkFileAccess } = await getGuardModule();
      const access = checkFileAccess(fullPath, 'read');
      if (!access.allowed || access.redactEnv) {
        return res.status(403).json({ success: false, error: `Leitura bloqueada: ${access.reason}` });
      }
      const content = fs.readFileSync(fullPath, 'utf8');
      const parsedScene = relFile.toLowerCase().endsWith('.tscn') ? rt.parseTscnScene(content) : null;
      return res.status(200).json({ success: true, file: relFile, content, parsedScene });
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

    // 1.5 STATUS REAL DO GAME STUDIO (ARQUIVOS REAIS GODOT/BLENDER + MOTORES + CONSOLE)
    if (req.method === 'GET' && action === 'status') {
      const projectId = String(req.query.projectId || 'v0id').toLowerCase().trim();
      const engineDir = await resolveEngineDir(projectId);
      const workspace = rt.scanGameWorkspace(engineDir);
      const godotInfo = rt.findGodotPaths();
      const blenderInfo = rt.findBlenderPath();

      return res.status(200).json({
        engine: 'V0id Game Hub (Godot 4.3 + Blender Integrados)',
        engineDir,
        hasProjectGodot: workspace.hasProjectGodot,
        hasBridgePlugin: fs.existsSync(path.join(engineDir, 'addons', 'v0id_bridge', 'plugin.cfg')),
        workspace,
        godot: {
          installed: godotInfo.installed,
          source: godotInfo.source,
          path: godotInfo.guiExe,
          consolePath: godotInfo.consoleExe
        },
        blender: {
          installed: blenderInfo.installed,
          source: blenderInfo.source,
          path: blenderInfo.path
        },
        installs: rt.getInstallStates(),
        godotRun: rt.getGodotRunStatus(projectId)
      });
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

    // 2. SALVAR ARQUIVO REAL DO PROJETO GODOT (.gd, .tscn, project.godot) COM SNAPSHOT
    if (action === 'save_file') {
      const { projectId = 'v0id', file, content } = req.body || {};
      const relFile = String(file || '').trim();
      if (!relFile || typeof content !== 'string' || !ALLOWED_TEXT_EXT.test(relFile)) {
        return res.status(400).json({ success: false, error: 'Arquivo ou conteúdo inválido.' });
      }
      const engineDir = await resolveEngineDir(String(projectId));
      const fullPath = safeResolve(engineDir, relFile);
      if (!fullPath) return res.status(403).json({ success: false, error: 'Caminho fora do projeto bloqueado.' });

      const { checkFileAccess } = await getGuardModule();
      const access = checkFileAccess(fullPath, 'write');
      if (!access.allowed) return res.status(403).json({ success: false, error: access.reason });

      const { createSnapshot } = await getToolsModule();
      const snapId = createSnapshot(fullPath);
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, content, 'utf8');
      const parsedScene = relFile.toLowerCase().endsWith('.tscn') ? rt.parseTscnScene(content) : null;
      return res.status(200).json({
        success: true,
        file: relFile,
        snapshotId: snapId,
        parsedScene,
        message: `${relFile} salvo no disco (Godot Live Bridge recarrega automaticamente).`
      });
    }

    // 3. INSTALADOR PORTÁTIL 1-CLIQUE (GODOT 4.3 / BLENDER 4.3.2 DENTRO DO V0ID)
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

    // 4. CRIAR PROJETO GODOT 4.3 LIMPO (3D OU 2D — ZERO DEMO FAKE)
    if (action === 'init_godot_project' || action === 'scaffold_engine') {
      const { projectId = 'v0id', projectName = 'V0idGame', dimension = '3d' } = req.body || {};
      const projectDir = await resolveEngineDir(String(projectId));
      const projGodotFile = path.join(projectDir, 'project.godot');
      if (fs.existsSync(projGodotFile) && req.body?.force !== true) {
        const bridgeFiles = rt.installGodotBridgePlugin(projectDir);
        return res.status(200).json({
          success: true,
          alreadyExisted: true,
          path: projectDir,
          files: bridgeFiles,
          message: `Projeto Godot existente preservado em ${projectDir} — V0id Live Bridge ativado!`
        });
      }

      for (const d of ['assets/models', 'assets/textures', 'assets/audio', 'scenes', 'scripts']) {
        fs.mkdirSync(path.join(projectDir, d), { recursive: true });
      }

      const safeName = String(projectName).replace(/"/g, '') || 'V0idGame';
      const is3d = String(dimension).toLowerCase() !== '2d';

      const projectGodotContent = `; Godot 4.3 Project — Criado via V0id OS
config_version=5

[application]
config/name="${safeName}"
run/main_scene="res://scenes/main.tscn"
config/features=PackedStringArray("4.3", "Forward Plus")

[display]
window/size/viewport_width=1280
window/size/viewport_height=720

[editor_plugins]
enabled=PackedStringArray("res://addons/v0id_bridge/plugin.cfg")
`;
      fs.writeFileSync(projGodotFile, projectGodotContent, 'utf8');

      const mainTscn = is3d
        ? `[gd_scene load_steps=2 format=3]

[ext_resource type="Script" path="res://scripts/main.gd" id="1_main"]

[node name="Main" type="Node3D"]
script = ExtResource("1_main")

[node name="Camera3D" type="Camera3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 0.94, 0.34, 0, -0.34, 0.94, 0, 2.5, 6)

[node name="DirectionalLight3D" type="DirectionalLight3D" parent="."]
transform = Transform3D(0.86, -0.35, 0.35, 0, 0.71, 0.71, -0.5, -0.61, 0.61, 0, 5, 0)
`
        : `[gd_scene load_steps=2 format=3]

[ext_resource type="Script" path="res://scripts/main.gd" id="1_main"]

[node name="Main" type="Node2D"]
script = ExtResource("1_main")

[node name="Camera2D" type="Camera2D" parent="."]
position = Vector2(640, 360)
`;
      fs.writeFileSync(path.join(projectDir, 'scenes', 'main.tscn'), mainTscn, 'utf8');
      fs.writeFileSync(
        path.join(projectDir, 'scripts', 'main.gd'),
        `extends ${is3d ? 'Node3D' : 'Node2D'}\n\nfunc _ready() -> void:\n\tprint("[Godot 4.3] Projeto '${safeName}' iniciado.")\n`,
        'utf8'
      );

      const bridgeFiles = rt.installGodotBridgePlugin(projectDir);
      return res.status(200).json({
        success: true,
        path: projectDir,
        files: ['project.godot', 'scenes/main.tscn', 'scripts/main.gd', ...bridgeFiles],
        message: `Projeto Godot 4.3 (${is3d ? '3D' : '2D'}) limpo criado em ${projectDir}!`
      });
    }

    // 4.5 INSTALAR/ATUALIZAR APENAS O LIVE BRIDGE EM QUALQUER PROJETO GODOT EXISTENTE
    if (action === 'install_bridge') {
      const projectId = String(req.body?.projectId || 'v0id').toLowerCase().trim();
      const engineDir = await resolveEngineDir(projectId);
      if (!fs.existsSync(path.join(engineDir, 'project.godot'))) {
        return res.status(404).json({ success: false, error: 'Nenhum project.godot encontrado nesta pasta.' });
      }
      const files = rt.installGodotBridgePlugin(engineDir);
      return res.status(200).json({ success: true, files, message: 'Plugin V0id Live Bridge instalado e ativado no project.godot!' });
    }

    // 5. RODAR JOGO GODOT REAL COM CONSOLE AO VIVO NO V0ID
    if (action === 'run_godot') {
      const projectId = String(req.body?.projectId || 'v0id').toLowerCase().trim();
      const engineDir = await resolveEngineDir(projectId);
      const runInfo = rt.runGodotGame(engineDir, projectId);
      return res.status(200).json({
        success: true,
        godotRun: runInfo,
        message: `Godot 4.3 rodando "${projectId}" (PID ${runInfo.pid}) — logs capturados ao vivo!`
      });
    }

    // 6. PARAR JOGO GODOT EM EXECUÇÃO
    if (action === 'stop_godot') {
      const projectId = String(req.body?.projectId || 'v0id').toLowerCase().trim();
      rt.stopGodotGame(projectId);
      return res.status(200).json({
        success: true,
        godotRun: rt.getGodotRunStatus(projectId),
        message: 'Instância do Godot encerrada.'
      });
    }

    // 7. ABRIR PROJETO (OU CENA SELECIONADA) NO GODOT EDITOR
    if (action === 'open_godot') {
      const projectId = String(req.body?.projectId || 'v0id').toLowerCase().trim();
      const engineDir = await resolveEngineDir(projectId);
      const rawScene = String(req.body?.scene || '').trim();
      const sceneRes = rawScene
        ? (rawScene.startsWith('res://') ? rawScene : `res://${rawScene.replace(/^\/+/, '')}`)
        : 'res://scenes/main.tscn';
      const launched = rt.openGodotEditor(engineDir, sceneRes);
      return res.status(200).json({
        success: true,
        message: `Godot 4.3 Editor aberto em ${sceneRes} (PID ${launched.pid})!`
      });
    }

    // 8. INSTALAR ADDON V0ID NO BLENDER EM 1 CLIQUE
    if (action === 'install_blender_addon') {
      const { customPath } = req.body || {};
      const result = await rt.installBlenderAddon(customPath);
      return res.status(200).json({
        success: true,
        output: result.output,
        message: 'Addon "V0id OS 3D Pipeline" instalado e ativado permanentemente no Blender!'
      });
    }

    // 9. GERAR MODELO 3D (.GLB) PROCEDURAL VIA IA (OMNIROUTE -> BPY -> BLENDER HEADLESS -> GODOT)
    if (action === 'generate_3d_ai') {
      const { projectId = 'v0id', prompt, modelName = 'v0id_3d_asset', customPath } = req.body || {};
      if (!prompt || !String(prompt).trim()) {
        return res.status(400).json({ success: false, error: 'Descreva o modelo 3D a ser gerado.' });
      }
      const engineDir = await resolveEngineDir(String(projectId));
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
        filename: `assets/models/${result.filename}`,
        outputPath: result.outputPath,
        size: result.size,
        provider: result.provider,
        script: result.script,
        output: result.output,
        message: `Modelo 3D "${result.filename}" gerado no Blender headless e salvo no projeto Godot!`
      });
    }

    // 10. ABRIR BLENDER (COM .BLEND OU AUTO-IMPORTANDO .GLB) OU EXPORTAR .BLEND -> .GLB
    if (action === 'blender_action') {
      const { actionType = 'open', customPath, projectId = 'v0id', blendFile, glbFile } = req.body || {};
      const engineDir = await resolveEngineDir(String(projectId));

      const resolveProjectAsset = (raw?: string) => {
        if (!raw || !String(raw).trim()) return undefined;
        const s = String(raw).trim();
        if (path.isAbsolute(s) && fs.existsSync(s)) return s;
        const rel = safeResolve(engineDir, s);
        if (rel && fs.existsSync(rel)) return rel;
        const inModels = safeResolve(path.join(engineDir, 'assets', 'models'), path.basename(s));
        if (inModels && fs.existsSync(inModels)) return inModels;
        return undefined;
      };

      const resolvedBlend = resolveProjectAsset(blendFile);
      const resolvedGlb = resolveProjectAsset(glbFile);

      if (actionType === 'open') {
        const opened = rt.openBlenderGui({
          customBlenderPath: customPath,
          blendFile: resolvedBlend,
          glbFile: resolvedGlb
        });
        return res.status(200).json({
          success: true,
          message: resolvedBlend
            ? `Blender aberto com "${path.basename(resolvedBlend)}"!`
            : resolvedGlb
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
            error: 'Blender não encontrado. Instale o Blender portátil ou informe o caminho do blender.exe.'
          });
        }

        const scriptPath = path.join(V0ID_ROOT, '04_studios_tools', 'game-studio', 'blender', 'blender_headless_pipeline.py');
        const baseName = resolvedBlend ? path.basename(resolvedBlend, path.extname(resolvedBlend)) : `v0id_asset_${Date.now()}`;
        const outName = `${baseName}.glb`;
        const targetGlb = path.join(engineDir, 'assets', 'models', outName);
        fs.mkdirSync(path.dirname(targetGlb), { recursive: true });

        const args = ['-b'];
        if (resolvedBlend) args.push(resolvedBlend);
        else args.push('--factory-startup');
        args.push('--python-exit-code', '1', '-P', scriptPath, '--', '--output', targetGlb, '--decimate', '0.75', '--triangulate');

        await new Promise<void>((resolve) => {
          execFile(candidateExe, args, { timeout: 60000, windowsHide: true }, (err, stdout, stderr) => {
            res.status(200).json({
              success: !err && fs.existsSync(targetGlb),
              filename: `assets/models/${outName}`,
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
