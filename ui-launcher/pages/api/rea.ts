import type { NextApiRequest, NextApiResponse } from 'next';
import { execFile, execFileSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { V0ID_ROOT, getGuardModule, resolveProjectDir, safeResolve } from '../../lib/v0idServer';

const ALLOWED_REA_COMMANDS = new Set(['analyze', 'inspect', 'strings', 'decompile', 'info', '--help', '--version']);

// Node 22+ no Windows lança EINVAL ao chamar .cmd via execFile sem shell; invocamos npx-cli.js direto via node.exe
function resolveNpxInvocation(extraArgs: string[]): { bin: string; args: string[] } {
  const npxCliJs = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npx-cli.js');
  if (fs.existsSync(npxCliJs)) {
    return { bin: process.execPath, args: [npxCliJs, ...extraArgs] };
  }
  return { bin: 'npx', args: extraArgs };
}

function detectLocalReTools(): string[] {
  const checkCmd = process.platform === 'win32' ? 'where.exe' : 'which';
  const candidates = ['ghidra', 'radare2', 'r2', 'rizin', 'cutter', 'objdump', 'strings', 'python'];
  const found: string[] = [];
  for (const tool of candidates) {
    try {
      execFileSync(checkCmd, [tool], { stdio: 'ignore', timeout: 2000, windowsHide: true });
      found.push(tool);
    } catch {}
  }
  return found;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const action = String(req.query.action || 'status');

  // 1. STATUS E CAPACIDADES REAIS DO REA
  if (req.method === 'GET' && action === 'status') {
    const { bin, args } = resolveNpxInvocation(['--yes', 'rea-agents', '--version']);
    const detectedTools = detectLocalReTools();
    await new Promise<void>((resolve) => {
      execFile(bin, args, { timeout: 15000, windowsHide: true }, (err, stdout) => {
        if (err) {
          res.status(200).json({
            available: false,
            version: null,
            providers: detectedTools,
            error: err.message
          });
        } else {
          res.status(200).json({
            available: true,
            version: stdout.trim(),
            engine: 'REA (Reverse Engineer Anything)',
            providers: detectedTools
          });
        }
        resolve();
      });
    });
    return;
  }

  // 2. EXECUTAR ANÁLISE REA (SEM SHELL INJECTION + ESCOPADO NO PROJETO ATIVO / V0ID_ROOT)
  if (req.method === 'POST' && action === 'analyze') {
    const { targetPath, command = 'analyze', projectId = 'v0id' } = req.body || {};
    const safeCmd = ALLOWED_REA_COMMANDS.has(String(command)) ? String(command) : 'analyze';
    const projDir = (await resolveProjectDir(String(projectId))) || V0ID_ROOT;

    const rawTarget = String(targetPath || '').trim();
    let target: string | null = null;
    if (!rawTarget) {
      target = path.join(V0ID_ROOT, 'V0ID_SPEC.md');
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
      return res.status(404).json({ success: false, output: `Arquivo alvo não encontrado: ${target}` });
    }

    const { bin, args } = resolveNpxInvocation(['--yes', 'rea-agents', safeCmd, target]);
    await new Promise<void>((resolve) => {
      execFile(bin, args, { cwd: projDir, timeout: 35000, windowsHide: true }, (err, stdout, stderr) => {
        res.status(200).json({
          success: !err,
          command: `rea-agents ${safeCmd} "${path.basename(target!)}"`,
          cwd: projDir,
          output: [stdout, stderr, err?.message].filter(Boolean).join('\n').trim() || 'Análise concluída.'
        });
        resolve();
      });
    });
    return;
  }

  return res.status(400).json({ error: 'Ação não suportada' });
}
