import type { NextApiRequest, NextApiResponse } from 'next';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import fs from 'node:fs';
import { V0ID_ROOT, getGuardModule, getMcpClientModule, getToolsModule, resolveProjectDir, safeResolve } from '../../lib/v0idServer';

const execFileAsync = promisify(execFile);
const RE_TOOLS_CACHE_TTL_MS = 60_000;
let reToolsCache: { data: string[]; ts: number } | null = null;

const ALLOWED_REA_COMMANDS = new Set([
  'doctor',
  'providers',
  'capabilities',
  'analyze',
  'analyze-javascript-application',
  'inspect-android-package',
  'search',
  'decompile',
  '--help',
  '--version'
]);

const NO_TARGET_COMMANDS = new Set(['doctor', 'providers', 'capabilities', '--help', '--version']);

const LOCAL_REA_DIR = path.join(V0ID_ROOT, '02_plugins_automations_rules', 'mcp-gateway', 'rea');
const LOCAL_REA_SCRIPT = path.join(LOCAL_REA_DIR, 'scripts', 'rea.mjs');
const LOCAL_REA_DIST = path.join(LOCAL_REA_DIR, 'dist', 'mcp', 'main.js');
const LOCAL_REA_TOOLS_DIR = path.join(V0ID_ROOT, '02_plugins_automations_rules', 'mcp-gateway', 'rea-tools');

function buildReaEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  const ghidraDir = env.GHIDRA_INSTALL_DIR || path.join(LOCAL_REA_TOOLS_DIR, 'ghidra');
  const jdkDir = env.JAVA_HOME || path.join(LOCAL_REA_TOOLS_DIR, 'jdk-21');
  const jadxJar = env.REA_JADX_MCP_JAR || path.join(LOCAL_REA_TOOLS_DIR, 'android', 'jadx-headless-mcp-0.7.1-all.jar');

  if (fs.existsSync(path.join(ghidraDir, 'support', 'analyzeHeadless.bat')) || fs.existsSync(path.join(ghidraDir, 'support', 'analyzeHeadless'))) {
    env.GHIDRA_INSTALL_DIR = ghidraDir;
    if (!env.REA_ANALYSIS_PROVIDER) env.REA_ANALYSIS_PROVIDER = 'ghidra';
  }
  if (fs.existsSync(path.join(jdkDir, 'bin', process.platform === 'win32' ? 'javac.exe' : 'javac'))) {
    env.JAVA_HOME = jdkDir;
  }
  if (fs.existsSync(jadxJar)) {
    env.REA_JADX_MCP_JAR = jadxJar;
  }
  return env;
}

// Prioriza o fork local compilado (gmichelucci/rea — resposta <1s), com fallback para npx-cli.js sem shell
function resolveReaInvocation(extraArgs: string[]): { bin: string; args: string[]; source: 'local_fork' | 'npx' } {
  if (fs.existsSync(LOCAL_REA_SCRIPT) && fs.existsSync(LOCAL_REA_DIST)) {
    return { bin: process.execPath, args: [LOCAL_REA_SCRIPT, ...extraArgs], source: 'local_fork' };
  }
  const npxCliJs = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npx-cli.js');
  if (fs.existsSync(npxCliJs)) {
    return { bin: process.execPath, args: [npxCliJs, '--yes', 'rea-agents', ...extraArgs], source: 'npx' };
  }
  return { bin: 'npx', args: ['--yes', 'rea-agents', ...extraArgs], source: 'npx' };
}

async function detectLocalReTools(forceRefresh = false): Promise<string[]> {
  if (!forceRefresh && reToolsCache && (Date.now() - reToolsCache.ts) < RE_TOOLS_CACHE_TTL_MS) {
    return [...reToolsCache.data];
  }
  const env = buildReaEnv();
  const found: string[] = [];
  if (env.GHIDRA_INSTALL_DIR) found.push('ghidra');
  if (env.JAVA_HOME) found.push('jdk-21');
  if (env.REA_JADX_MCP_JAR) found.push('jadx');
  if (fs.existsSync(path.join(V0ID_ROOT, '02_plugins_automations_rules', 'mcp-gateway', 'rea', 'native', 'windows', 'build', 'rea-windows-x64.node'))) {
    found.push('win-native');
  }
  if (fs.existsSync(path.join(LOCAL_REA_TOOLS_DIR, 'umodel', 'umodel_64.exe')) || fs.existsSync(path.join(LOCAL_REA_TOOLS_DIR, 'umodel', 'umodel.exe'))) {
    found.push('umodel');
  }
  const checkCmd = process.platform === 'win32' ? 'where.exe' : 'which';
  const candidates = ['radare2', 'r2', 'rizin', 'cutter', 'objdump', 'strings', 'python'];
  const probeResults = await Promise.all(
    candidates.map(async (tool) => {
      try {
        await execFileAsync(checkCmd, [tool], { timeout: 2000, windowsHide: true });
        return tool;
      } catch {
        return null;
      }
    })
  );
  for (const hit of probeResults) {
    if (hit) found.push(hit);
  }
  reToolsCache = { data: found, ts: Date.now() };
  return [...found];
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const action = String(req.query.action || 'status');

  // 1. STATUS E CAPACIDADES REAIS DO REA (gmichelucci/rea local primeiro!)
  if (req.method === 'GET' && action === 'status') {
    // --version --json evita carregar o bundle CLI de 3.3 MB (~0.5s em vez de ~4s+)
    const { bin, args, source } = resolveReaInvocation(['--version', '--json']);
    const forceRefresh = req.query.forceRefresh === '1' || req.query.forceRefresh === 'true';
    const [detectedTools, verResult] = await Promise.all([
      detectLocalReTools(forceRefresh),
      execFileAsync(bin, args, { timeout: 20000, windowsHide: true })
        .then(({ stdout }) => ({ ok: true as const, stdout }))
        .catch((err: any) => ({ ok: false as const, error: err?.message || String(err) }))
    ]);
    if (!verResult.ok) {
      return res.status(200).json({
        available: false,
        source,
        version: null,
        providers: detectedTools,
        error: 'error' in verResult ? verResult.error : ''
      });
    }
    let parsedVer = verResult.stdout.trim();
    try {
      const j = JSON.parse(parsedVer);
      if (j?.version) parsedVer = String(j.version);
    } catch {}
    return res.status(200).json({
      available: true,
      source,
      repository: 'https://github.com/gmichelucci/rea',
      version: parsedVer,
      engine: 'REA (Reverse Engineer Anything — gmichelucci/rea)',
      providers: detectedTools
    });
  }

  // 2. EXECUTAR COMANDO REA REAL (SEM SHELL INJECTION + ESCOPADO NO PROJETO ATIVO / V0ID_ROOT)
  if (req.method === 'POST' && action === 'analyze') {
    const { targetPath, command = 'doctor', projectId = 'v0id' } = req.body || {};
    const safeCmd = ALLOWED_REA_COMMANDS.has(String(command)) ? String(command) : 'doctor';
    const projDir = (await resolveProjectDir(String(projectId))) || V0ID_ROOT;

    const cliArgs: string[] = [safeCmd];
    let displayTarget = '';

    if (!NO_TARGET_COMMANDS.has(safeCmd)) {
      const rawTarget = String(targetPath || '').trim();
      let target: string | null = null;
      if (!rawTarget) {
        target = projDir;
      } else if (path.isAbsolute(rawTarget)) {
        const norm = path.resolve(rawTarget);
        const inProj = !path.relative(projDir, norm).startsWith('..') && !path.isAbsolute(path.relative(projDir, norm));
        const inRoot = !path.relative(V0ID_ROOT, norm).startsWith('..') && !path.isAbsolute(path.relative(V0ID_ROOT, norm));
        target = (inProj || inRoot) ? norm : null;
      } else {
        target = safeResolve(projDir, rawTarget) || safeResolve(V0ID_ROOT, rawTarget);
      }

      if (!target) {
        return res.status(403).json({ success: false, output: 'Caminho alvo fora do projeto ativo bloqueado por segurança.' });
      }
      const { checkFileAccess } = await getGuardModule();
      const access = checkFileAccess(target, 'read');
      if (!access.allowed || access.redactEnv) {
        return res.status(403).json({ success: false, output: `Leitura bloqueada pelo Security Guard: ${access.reason}` });
      }
      if (!fs.existsSync(target)) {
        return res.status(404).json({ success: false, output: `Alvo não encontrado: ${target}` });
      }
      cliArgs.push(target);
      displayTarget = ` "${path.basename(target)}"`;
    }

    const { bin, args, source } = resolveReaInvocation(cliArgs);
    const reaEnv = buildReaEnv();
    const timeoutMs = NO_TARGET_COMMANDS.has(safeCmd) ? 45000 : 180000;
    await new Promise<void>((resolve) => {
      execFile(bin, args, { cwd: projDir, env: reaEnv, timeout: timeoutMs, windowsHide: true }, (err, stdout, stderr) => {
        res.status(200).json({
          success: !err,
          source,
          command: `rea ${safeCmd}${displayTarget}`,
          cwd: projDir,
          output: [stdout, stderr, err?.message].filter(Boolean).join('\n').trim() || 'Análise concluída.'
        });
        resolve();
      });
    });
    return;
  }

  // 3. SINCRONIZAR FORK LOCAL gmichelucci/rea (git pull --ff-only + npm run compile, preservando native/windows/build)
  if (req.method === 'POST' && action === 'sync') {
    if (!fs.existsSync(path.join(LOCAL_REA_DIR, '.git'))) {
      return res.status(404).json({ success: false, output: 'Clone local de gmichelucci/rea não encontrado em mcp-gateway/rea/.' });
    }
    const { ensureGitInPath } = await getToolsModule();
    ensureGitInPath();
    const runStep = (bin: string, args: string[], timeoutMs = 120000) => new Promise<{ ok: boolean; out: string }>((resolve) => {
      execFile(bin, args, { cwd: LOCAL_REA_DIR, timeout: timeoutMs, windowsHide: true }, (err, stdout, stderr) => {
        resolve({ ok: !err, out: [stdout, stderr, err?.message].filter(Boolean).join('\n').trim() });
      });
    });

    const pullRes = await runStep('git', ['pull', '--ff-only', 'origin', 'main'], 45000);
    if (!pullRes.ok) {
      return res.status(200).json({ success: false, output: `[git pull falhou]\n${pullRes.out}` });
    }

    const npmCliJs = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
    const compileRes = fs.existsSync(npmCliJs)
      ? await runStep(process.execPath, [npmCliJs, 'run', 'compile'], 180000)
      : await runStep('npm', ['run', 'compile'], 180000);

    reToolsCache = null;

    try {
      const { disconnectMcpServer } = await getMcpClientModule();
      disconnectMcpServer('rea-reverse-mcp');
    } catch {}

    const verRes = await runStep(process.execPath, [LOCAL_REA_SCRIPT, '--version', '--json'], 15000);
    let syncVer: string | null = null;
    if (verRes.ok) {
      syncVer = verRes.out.trim();
      try {
        const j = JSON.parse(syncVer);
        if (j?.version) syncVer = String(j.version);
      } catch {}
    }
    return res.status(200).json({
      success: compileRes.ok,
      version: syncVer,
      output: [
        `=== git pull --ff-only origin main ===\n${pullRes.out || 'Already up to date.'}`,
        `=== npm run compile ===\n${compileRes.out || 'Compilado com sucesso.'}`,
        syncVer ? `=== versão ativa ===\nrea ${syncVer} (servidor MCP reiniciado sob demanda)` : ''
      ].filter(Boolean).join('\n\n')
    });
  }

  // 4. LISTAR / EXTRAIR ASSETS UNREAL (.pak / .uasset -> .gltf + .png via UModel 64-bit integrado)
  if (req.method === 'POST' && (action === 'unreal_list' || action === 'unreal_extract')) {
    try {
      const { inspectUnrealPaks, extractUnrealAssets } = await getMcpClientModule();
      const body = req.body || {};
      const projDir = body.projectId ? ((await resolveProjectDir(String(body.projectId))) || V0ID_ROOT) : undefined;
      if (action === 'unreal_list') {
        const result = inspectUnrealPaks(body.targetPath, {
          query: body.query,
          category: body.category,
          limit: body.limit
        });
        return res.status(200).json({ success: true, ...result });
      }
      const result = await extractUnrealAssets({
        targetPath: body.targetPath,
        assetPaths: body.assetPaths,
        gameTag: body.gameTag,
        format: body.format,
        textureFormat: body.textureFormat,
        outDir: body.outDir,
        includeAnims: body.includeAnims === true,
        aesKey: body.aesKey,
        projectRoot: projDir
      });
      return res.status(200).json({ ...result });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err.message });
    }
  }

  return res.status(400).json({ error: 'Ação REA não suportada.' });
}
