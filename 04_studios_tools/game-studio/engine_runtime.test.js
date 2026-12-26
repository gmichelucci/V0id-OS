import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  BLENDER_ADDON_PATH,
  BLENDER_PIPELINE_PATH,
  findGodotPaths,
  findBlenderPath,
  isValidBlenderExecutable,
  validateBpyScript,
  installGodotBridgePlugin,
  parseTscnScene,
  scanGameWorkspace,
  hasGodotBlenderIntent,
  checkGodotHeadless,
  runBlenderHeadlessBpy,
  getGodotBlenderSpecialistPlaybook,
  getGodotBlenderToolRuntime
} from './engine_runtime.js';

console.log('[ENGINE-TEST] Validating Godot 4.3 + Blender + 3D pipeline integration...');

// 1. Portable Godot 4.3 detection & real CLI version check
const godot = findGodotPaths();
assert.strictEqual(godot.installed, true, 'Godot 4.3 portable must be detected');
assert.strictEqual(godot.source, 'portable', 'Godot should load from portable V0id engines dir');
assert(fs.existsSync(godot.guiExe), 'Godot GUI executable must exist');
assert(fs.existsSync(godot.consoleExe), 'Godot Console executable must exist');
const godotVer = execFileSync(godot.consoleExe, ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 15_000 }).trim();
assert(godotVer.startsWith('4.3'), `Expected Godot 4.3 version, got: ${godotVer}`);
console.log(`  OK Godot ${godotVer} (${godot.source})`);

// 2. Blender detection & real CLI version check + path validation
const blender = findBlenderPath();
assert.strictEqual(blender.installed, true, 'Blender must be detected');
assert(isValidBlenderExecutable(blender.path), 'Detected Blender path must pass validator');
assert.strictEqual(isValidBlenderExecutable('C:\\Windows\\System32\\cmd.exe'), false, 'cmd.exe must be rejected');
assert.strictEqual(isValidBlenderExecutable('C:\\nonexistent\\blender.exe'), false, 'missing blender.exe must be rejected');
assert(fs.existsSync(BLENDER_ADDON_PATH), 'v0id_blender_addon.py must exist');
assert(fs.existsSync(BLENDER_PIPELINE_PATH), 'blender_headless_pipeline.py must exist');
const blenderVer = execFileSync(blender.path, ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 15_000 }).split(/\r?\n/)[0].trim();
assert(/^Blender\s+\d+/i.test(blenderVer), `Expected Blender version string, got: ${blenderVer}`);
console.log(`  OK ${blenderVer} (${blender.source})`);

// 3. Security Guard for AI-generated bpy scripts
const maliciousScripts = [
  '',
  'print("no bpy here")',
  'import bpy, subprocess\nsubprocess.run(["calc"])',
  'import bpy, os\nos.system("whoami")',
  'import bpy\nfrom os import system\nsystem("whoami")',
  'import bpy, socket\nsocket.create_connection(("1.1.1.1", 80))',
  'import bpy\neval("__import__(\'os\').system(\'dir\')")',
  'import bpy\nimport importlib',
  'import bpy\nopen("C:/V0id/.env").read()',
  'import bpy, ctypes'
];
for (const bad of maliciousScripts) {
  const res = validateBpyScript(bad);
  assert.strictEqual(res.ok, false, `Malicious/invalid bpy script MUST be blocked: ${bad}`);
}

const cleanScript = `import bpy, math, os
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.mesh.primitive_cube_add(size=2)
bpy.ops.export_scene.gltf(filepath=os.environ['V0ID_OUTPUT_GLB'], export_format='GLB')
`;
assert.strictEqual(validateBpyScript(cleanScript).ok, true, 'Valid bpy script must be allowed');
console.log('  OK bpy Security Guard rules passed');

// 4. Godot Live Bridge plugin scaffold + idempotency + real Blender headless GLB export
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'v0id-engine-test-'));
try {
  fs.writeFileSync(path.join(tmpDir, 'project.godot'), 'config_version=5\n[application]\nconfig/name="Smoke"\n', 'utf8');
  const created = installGodotBridgePlugin(tmpDir);
  assert.strictEqual(created.length, 2);
  assert(fs.existsSync(path.join(tmpDir, 'addons', 'v0id_bridge', 'plugin.cfg')));
  assert(fs.existsSync(path.join(tmpDir, 'addons', 'v0id_bridge', 'v0id_bridge.gd')));

  // Calling twice must not duplicate plugin registration
  installGodotBridgePlugin(tmpDir);
  const projTxt = fs.readFileSync(path.join(tmpDir, 'project.godot'), 'utf8');
  const matches = projTxt.match(/addons\/v0id_bridge\/plugin\.cfg/g) || [];
  assert.strictEqual(matches.length, 1, 'v0id_bridge plugin must be registered once in project.godot');
  console.log('  OK Godot addons/v0id_bridge scaffold & idempotency passed');

  // 4.5 Real .tscn scene parser + workspace scanner
  fs.mkdirSync(path.join(tmpDir, 'scenes'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, 'scripts'), { recursive: true });
  const sampleTscn = `[gd_scene load_steps=2 format=3]
[ext_resource type="Script" path="res://scripts/ship.gd" id="1_abc"]
[node name="World" type="Node3D"]
[node name="PlayerShip" type="CharacterBody3D" parent="."]
position = Vector3(0, 1, 0)
script = ExtResource("1_abc")
[node name="Camera3D" type="Camera3D" parent="PlayerShip"]
`;
  fs.writeFileSync(path.join(tmpDir, 'scenes', 'space.tscn'), sampleTscn, 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'scripts', 'ship.gd'), 'extends CharacterBody3D\n', 'utf8');
  const parsed = parseTscnScene(sampleTscn);
  assert.strictEqual(parsed.nodes.length, 3, 'Must parse all 3 Godot nodes');
  assert.strictEqual(parsed.nodes[0].depth, 0);
  assert.strictEqual(parsed.nodes[1].scriptPath, 'res://scripts/ship.gd');
  assert.strictEqual(parsed.nodes[2].depth, 2);
  const ws = scanGameWorkspace(tmpDir);
  assert.strictEqual(ws.hasProjectGodot, true);
  assert(ws.scenes.includes('scenes/space.tscn'));
  assert(ws.scripts.includes('scripts/ship.gd'));
  console.log('  OK Real Godot .tscn parser & workspace scanner passed');

  // Real Blender headless pipeline export -> verify valid GLB binary magic ("glTF")
  const outGlb = path.join(tmpDir, 'smoke_cube.glb');
  execFileSync(
    blender.path,
    ['--background', '--factory-startup', '--python-exit-code', '1', '--python', BLENDER_PIPELINE_PATH, '--', '--output', outGlb, '--triangulate'],
    { encoding: 'utf8', windowsHide: true, timeout: 45_000 }
  );
  assert(fs.existsSync(outGlb), 'Blender headless pipeline must output .glb');
  const stat = fs.statSync(outGlb);
  assert(stat.size > 100, `GLB output too small: ${stat.size} bytes`);
  const magic = fs.readFileSync(outGlb).subarray(0, 4).toString('ascii');
  assert.strictEqual(magic, 'glTF', `Expected glTF binary magic, got: ${magic}`);
  console.log(`  OK Blender headless GLB smoke export (${stat.size} bytes, magic="${magic}")`);

  // 5. Intrinsic Godot & Blender specialist runtime (intent, playbook, live headless check & bpy tool)
  assert.strictEqual(hasGodotBlenderIntent('crie um CharacterBody3D em Godot com GDScript'), true);
  assert.strictEqual(hasGodotBlenderIntent('modele uma espada low-poly no Blender e exporte .glb'), true);
  assert.strictEqual(hasGodotBlenderIntent('/godot validar scenes/main.tscn'), true);
  assert.strictEqual(hasGodotBlenderIntent('corrija o SQL de faturamento no Postgres'), false);

  const gbPlaybook = getGodotBlenderSpecialistPlaybook(tmpDir);
  assert(gbPlaybook.includes('godot_studio') && gbPlaybook.includes('blender_studio') && gbPlaybook.includes('Principled BSDF'));

  // Godot 4.3 real headless validation: valid GDScript passes, broken GDScript fails with Parse Error
  fs.writeFileSync(path.join(tmpDir, 'scripts', 'good.gd'), 'extends Node\nvar hp: int = 100\nfunc _ready() -> void:\n\tpass\n', 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'scripts', 'broken.gd'), 'extends Node\nfunc _ready() -> void:\n\tbroken(((\n', 'utf8');
  const goodChk = await checkGodotHeadless(tmpDir, 'scripts/good.gd');
  assert.strictEqual(goodChk.ok, true, `Valid GDScript must pass Godot headless check: ${goodChk.output}`);
  const badChk = await checkGodotHeadless(tmpDir, 'scripts/broken.gd');
  assert.strictEqual(badChk.ok, false, 'Broken GDScript MUST fail Godot headless check');
  assert(/Parse Error|SCRIPT ERROR/i.test(badChk.output), `Expected Parse Error in Godot output, got: ${badChk.output}`);

  // Intrinsic tools runtime (godot_studio + blender_studio)
  const gbRt = getGodotBlenderToolRuntime(tmpDir, 'smoke');
  assert.strictEqual(gbRt.toolDefinitions.length, 2);
  const sceneInspect = JSON.parse(await gbRt.toolHandlers.godot_studio({ action: 'inspect_scene', scenePath: 'scenes/space.tscn' }));
  assert.strictEqual(sceneInspect.ok, true);
  assert.strictEqual(sceneInspect.nodes.length, 3);

  const blockedBpy = await runBlenderHeadlessBpy({ scriptCode: 'import bpy, subprocess\nsubprocess.run(["calc"])', outputGlbName: 'evil', engineDir: tmpDir });
  assert.strictEqual(blockedBpy.ok, false, 'Malicious bpy script must be blocked');

  const bpyOut = JSON.parse(await gbRt.toolHandlers.blender_studio({
    action: 'run_bpy',
    outputGlbName: 'intrinsic_box',
    scriptCode: cleanScript
  }));
  assert.strictEqual(bpyOut.ok, true, `blender_studio run_bpy failed: ${bpyOut.error}`);
  assert.strictEqual(bpyOut.validGlbMagic, true, 'Generated GLB must have valid glTF binary header');
  console.log(`  OK Intrinsic Godot 4.3 headless check (good=OK, broken=ParseError) & blender_studio run_bpy (${bpyOut.glbSize}B glTF) passed`);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log('[ENGINE-TEST] ALL CHECKS PASSED.');
