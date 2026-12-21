import type { NextApiRequest, NextApiResponse } from 'next';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { getGuardModule, getNexus, resolveProjectDir, safeResolve } from '../../lib/v0idServer';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '25mb'
    }
  }
};

const IGNORED_NAMES = new Set([
  'node_modules', '.git', '.next', 'dist', 'build', '.godot', '__pycache__',
  '.cache', '.turbo', '.idea', '.vscode', 'coverage', 'out', 'bin', 'obj', '.flow_browser'
]);

const TEXT_EXTS = new Set([
  '.js', '.ts', '.tsx', '.jsx', '.json', '.md', '.txt', '.html', '.css', '.scss', '.py', '.rs', '.go',
  '.gd', '.tscn', '.tres', '.yaml', '.yml', '.toml', '.env', '.sh', '.bat', '.ps1', '.sql', '.svg',
  '.c', '.cpp', '.h', '.hpp', '.cs', '.xml', '.cfg', '.ini', '.svelte', '.vue', '.mjs', '.cjs', '.dockerfile', '.log', '.csv'
]);

const EXTENSIONLESS_TEXT = new Set([
  'dockerfile', 'makefile', 'license', 'readme', 'procfile', 'gemfile',
  '.gitignore', '.gitattributes', '.env', '.env.example', '.env.local', '.editorconfig', '.npmrc', '.prettierrc', '.eslintrc'
]);

const PREVIEW_MEDIA_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.ico', '.mp4', '.webm', '.wav', '.mp3', '.ogg']);
const MAX_INLINE_BASE64_BYTES = 5 * 1024 * 1024; // 5 MB (evita OOM em binários grandes)

function isTextFileName(name: string): boolean {
  const lower = path.basename(name).toLowerCase();
  const ext = path.extname(lower);
  return TEXT_EXTS.has(ext) || EXTENSIONLESS_TEXT.has(lower);
}

function scanDir(dir: string, baseDir: string, depth = 0, maxDepth = 6, state = { count: 0, limit: 1200 }): any[] {
  if (!fs.existsSync(dir) || depth > maxDepth || state.count >= state.limit) return [];
  let list: any[] = [];
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const e of entries) {
      if (state.count >= state.limit) break;
      if (IGNORED_NAMES.has(e.name)) continue;

      const full = path.join(dir, e.name);
      const rel = path.relative(baseDir, full).replace(/\\/g, '/');

      if (e.isDirectory()) {
        list = list.concat(scanDir(full, baseDir, depth + 1, maxDepth, state));
      } else {
        state.count++;
        let stat;
        try { stat = fs.statSync(full); } catch { continue; }
        const ext = path.extname(e.name).toLowerCase();
        const isText = isTextFileName(e.name);
        const isMedia = PREVIEW_MEDIA_EXTS.has(ext) || ext === '.glb' || ext === '.gltf';
        list.push({
          name: e.name,
          relPath: rel,
          fullPath: full,
          size: stat.size,
          modified: stat.mtime.toISOString(),
          ext,
          isText,
          isMedia
        });
      }
    }
  } catch {}
  return list;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const projectId = String((req.query.projectId as string) || 'v0id').toLowerCase().trim();
    const projDir = await resolveProjectDir(projectId);

    if (!projDir) {
      if (projectId === 'global' || projectId === 'geral') {
        if (req.method === 'GET' && !req.query.file) {
          return res.status(200).json({
            success: true,
            files: [],
            projectDir: null,
            message: 'Modo Geral ativo (nenhum repositório vinculado).'
          });
        }
        return res.status(400).json({
          success: false,
          error: 'Modo Geral não possui pasta vinculada. Selecione um projeto ou vincule uma pasta antes de ler/gravar arquivos.'
        });
      }
      return res.status(404).json({ error: `Repositório "${projectId}" não possui pasta associada.` });
    }

    if (!fs.existsSync(projDir)) {
      fs.mkdirSync(projDir, { recursive: true });
    }

    // 1. ACTION: ABRIR ARQUIVO NO PROGRAMA PADRÃO DO WINDOWS (via env var, sem shell/cmd metacharacter injection)
    if (req.method === 'POST' && req.query.action === 'open_local') {
      const { relPath } = req.body || {};
      const fullPath = relPath ? safeResolve(projDir, String(relPath)) : null;
      if (!fullPath) return res.status(403).json({ error: 'Caminho fora do projeto bloqueado' });
      const { checkFileAccess } = await getGuardModule();
      const access = checkFileAccess(fullPath, 'read');
      if (!access.allowed) return res.status(403).json({ error: access.reason });
      if (fs.existsSync(fullPath)) {
        execFile(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process -FilePath $env:V0ID_OPEN_TARGET'],
          { windowsHide: true, env: { ...process.env, V0ID_OPEN_TARGET: fullPath } },
          () => {}
        );
        return res.status(200).json({ success: true, message: `Arquivo aberto no Windows: ${fullPath}` });
      }
      return res.status(404).json({ error: 'Arquivo não encontrado' });
    }

    // 2. GET: LER CONTEÚDO DE UM ARQUIVO OU LISTAR PASTA DO PROJETO
    if (req.method === 'GET') {
      const fileReq = req.query.file as string;
      if (fileReq) {
        const target = safeResolve(projDir, fileReq);
        if (!target) return res.status(403).json({ error: 'Caminho fora do projeto bloqueado' });
        const { checkFileAccess, maskEnvContent } = await getGuardModule();
        const access = checkFileAccess(target, 'read');
        if (!access.allowed) return res.status(403).json({ error: access.reason });
        if (!fs.existsSync(target)) return res.status(404).json({ error: 'Arquivo não encontrado' });

        const stat = fs.statSync(target);
        const ext = path.extname(target).toLowerCase();
        const isText = isTextFileName(target);

        if (isText) {
          if (stat.size > 2 * 1024 * 1024) {
            const fd = fs.openSync(target, 'r');
            const buf = Buffer.alloc(200 * 1024);
            const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
            fs.closeSync(fd);
            const rawSlice = buf.subarray(0, bytesRead).toString('utf8');
            const maskedSlice = access.redactEnv ? maskEnvContent(rawSlice) : rawSlice;
            return res.status(200).json({
              success: true,
              content: maskedSlice + `\n\n... [Arquivo grande: ${(stat.size / 1048576).toFixed(2)} MB — exibindo os primeiros 200 KB]`,
              isText: true,
              envMasked: access.redactEnv,
              truncated: true,
              size: stat.size,
              path: fileReq
            });
          }
          const rawContent = fs.readFileSync(target, 'utf8');
          const content = access.redactEnv ? maskEnvContent(rawContent) : rawContent;
          return res.status(200).json({ success: true, content, isText: true, envMasked: access.redactEnv, size: stat.size, path: fileReq });
        } else {
          // Só serializa base64 para mídias leves (<= 5 MB), evitando OOM em .mp4/.zip/.db grandes
          if (PREVIEW_MEDIA_EXTS.has(ext) && stat.size <= MAX_INLINE_BASE64_BYTES) {
            const buffer = fs.readFileSync(target);
            return res.status(200).json({
              success: true,
              base64: buffer.toString('base64'),
              isText: false,
              ext,
              size: buffer.length,
              path: fileReq
            });
          }
          return res.status(200).json({
            success: true,
            base64: null,
            isText: false,
            tooLarge: stat.size > MAX_INLINE_BASE64_BYTES,
            ext,
            size: stat.size,
            path: fileReq
          });
        }
      }

      const files = scanDir(projDir, projDir);
      return res.status(200).json({ success: true, files, projectDir: projDir });
    }

    // 3. PUT: SALVAR EDIÇÕES DE TEXTO/CÓDIGO DE VERDADE NO DISCO (com Security Guard)
    if (req.method === 'PUT') {
      const { relPath, content } = req.body || {};
      if (!relPath) return res.status(400).json({ error: 'relPath é obrigatório' });
      const target = safeResolve(projDir, String(relPath));
      if (!target) return res.status(403).json({ error: 'Caminho fora do projeto bloqueado' });
      const { checkFileAccess } = await getGuardModule();
      const access = checkFileAccess(target, 'write');
      if (!access.allowed) {
        const nexus = await getNexus();
        nexus.logSecurityEvent({ projectId, severity: 'critical', category: 'SENSITIVE_FILE_WRITE_BLOCK', detail: `PUT /api/files bloqueado em ${relPath}: ${access.reason}`, actionTaken: 'blocked' });
        return res.status(403).json({ error: access.reason });
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, String(content ?? ''), 'utf8');
      return res.status(200).json({ success: true, message: `Arquivo [${relPath}] gravado com sucesso no disco.` });
    }

    // 4. POST: UPLOAD OU COLAR PRINT / IMAGEM NO PROJETO (com Security Guard)
    if (req.method === 'POST') {
      const { filename, base64Data, folder = 'assets' } = req.body || {};
      if (!filename || !base64Data) {
        return res.status(400).json({ error: 'filename e base64Data são obrigatórios' });
      }

      const targetDir = safeResolve(projDir, String(folder));
      const targetFile = targetDir ? safeResolve(targetDir, path.basename(String(filename))) : null;
      if (!targetDir || !targetFile) return res.status(403).json({ error: 'Caminho fora do projeto bloqueado' });
      const { checkFileAccess } = await getGuardModule();
      const access = checkFileAccess(targetFile, 'write');
      if (!access.allowed) {
        const nexus = await getNexus();
        nexus.logSecurityEvent({ projectId, severity: 'critical', category: 'SENSITIVE_FILE_WRITE_BLOCK', detail: `POST /api/files bloqueado em ${filename}: ${access.reason}`, actionTaken: 'blocked' });
        return res.status(403).json({ error: access.reason });
      }
      fs.mkdirSync(targetDir, { recursive: true });

      const cleanBase64 = String(base64Data).replace(/^data:[a-zA-Z0-9_\-\/]+;base64,/, '');
      const buffer = Buffer.from(cleanBase64, 'base64');
      fs.writeFileSync(targetFile, buffer);

      return res.status(201).json({
        success: true,
        message: `Arquivo [${filename}] salvo com sucesso na pasta ${folder}.`,
        relPath: `${folder}/${path.basename(String(filename))}`
      });
    }

    // 5. DELETE: EXCLUIR ARQUIVO NO DISCO (com Security Guard)
    if (req.method === 'DELETE') {
      const fileReq = (req.query.file as string) || req.body?.relPath;
      if (!fileReq) return res.status(400).json({ error: 'file é obrigatório' });
      const target = safeResolve(projDir, String(fileReq));
      if (!target) return res.status(403).json({ error: 'Caminho fora do projeto bloqueado' });
      const { checkFileAccess } = await getGuardModule();
      const access = checkFileAccess(target, 'write');
      if (!access.allowed) {
        const nexus = await getNexus();
        nexus.logSecurityEvent({ projectId, severity: 'critical', category: 'SENSITIVE_FILE_WRITE_BLOCK', detail: `DELETE /api/files bloqueado em ${fileReq}: ${access.reason}`, actionTaken: 'blocked' });
        return res.status(403).json({ error: access.reason });
      }
      if (fs.existsSync(target)) {
        fs.unlinkSync(target);
        return res.status(200).json({ success: true, message: `Arquivo [${fileReq}] excluído com sucesso.` });
      }
      return res.status(404).json({ error: 'Arquivo não encontrado' });
    }

    return res.status(405).json({ error: 'Método não permitido' });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
}
