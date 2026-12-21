import type { NextApiRequest, NextApiResponse } from 'next';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import {
  V0ID_ROOT,
  VAULT_ROOT,
  getNexus,
  getToolsModule,
  getRouterModule,
  resolveProjectDir
} from '../../lib/v0idServer';

const execFileAsync = promisify(execFile);

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    fs.mkdirSync(VAULT_ROOT, { recursive: true });
    const nexus = await getNexus();
    const { listSnapshots, rollbackSnapshot, ensureGitInPath, analyzeCommand, redactSecrets } = await getToolsModule();

    // 1. ACTION: ABRIR PASTA NO WINDOWS EXPLORER (sem shell injection)
    if (req.method === 'POST' && req.query.action === 'open_folder') {
      const { id } = req.body || {};
      const cleanId = String(id || '').toLowerCase().trim();
      if (!cleanId || cleanId === 'global') {
        return res.status(200).json({ success: false, message: 'Modo Geral não possui repositório vinculado.' });
      }
      const folderPath = await resolveProjectDir(cleanId);
      if (folderPath && fs.existsSync(folderPath)) {
        execFile('explorer.exe', [folderPath], { windowsHide: true }, () => {});
        return res.status(200).json({ success: true, message: `Pasta aberta no Windows: ${folderPath}` });
      }
      return res.status(404).json({ error: `Pasta não encontrada para projeto: ${cleanId}` });
    }

const SENSITIVE_DIR_RE = /^[a-z]:\\(?:windows|program files(?: \(x86\))?|programdata)(?:\\|$)|[\\/]\.(?:ssh|aws|azure|kube|gnupg|docker|flow_browser)(?:[\\/]|$)|[\\/]user data[\\/]/i;

    // 1.1 ACTION: VINCULAR REPOSITÓRIO LOCAL EXISTENTE
    if (req.method === 'POST' && req.query.action === 'link_repo') {
      const { id, name, localPath, description } = req.body || {};
      if (!localPath || typeof localPath !== 'string') {
        return res.status(400).json({ error: 'Caminho local da pasta é obrigatório' });
      }
      const fullLocalPath = path.resolve(localPath.trim());
      if (SENSITIVE_DIR_RE.test(fullLocalPath)) {
        nexus.logSecurityEvent({ projectId: 'v0id', severity: 'critical', category: 'SENSITIVE_DIR_LINK_BLOCK', detail: `Tentativa de vincular pasta sensível: ${fullLocalPath}`, actionTaken: 'blocked' });
        return res.status(403).json({ error: 'Vinculação bloqueada em pasta protegida do sistema ou credenciais.' });
      }
      if (!fs.existsSync(fullLocalPath)) {
        return res.status(400).json({ error: 'A pasta informada não foi encontrada no Windows: ' + fullLocalPath });
      }

      const slug = id || (name || path.basename(fullLocalPath)).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || `repo_${Date.now()}`;
      const projName = name || path.basename(fullLocalPath);

      nexus.upsertProject({
        id: slug,
        name: projName,
        description: description || ('Repositório local em ' + fullLocalPath),
        type: 'local',
        sync_target: 'local:' + fullLocalPath,
        active: 1
      });

      return res.status(200).json({
        success: true,
        project: {
          id: slug,
          name: projName,
          type: 'local',
          sync_target: 'local:' + fullLocalPath,
          folderPath: fullLocalPath,
          folderExists: true
        },
        message: `Repositório "${projName}" vinculado com sucesso em ${fullLocalPath}!`
      });
    }

    // 1.2 ACTION: ABRIR DIÁLOGO MODERNO DO WINDOWS EXPLORER (IFileDialog)
    if (req.method === 'POST' && req.query.action === 'browse_folder') {
      try {
        const psScript = `$cs = @'
using System;
using System.Runtime.InteropServices;
public static class V0idFolderPicker {
  [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class FileOpenDialogRCW {}
  [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IFileDialog {
    [PreserveSig] int Show(IntPtr parent);
    void SetFileTypes(); void SetFileTypeIndex(); void GetFileTypeIndex(); void Advise(); void Unadvise();
    void SetOptions(uint fos); void GetOptions(out uint pfos);
    void SetDefaultFolder(IShellItem psi); void SetFolder(IShellItem psi); void GetFolder(out IShellItem ppsi);
    void GetCurrentSelection(out IShellItem ppsi);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string pszName);
    void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string pszName);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string pszTitle);
    void SetOkButtonLabel(); void SetFileNameLabel();
    void GetResult(out IShellItem ppsi);
  }
  [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItem {
    void BindToHandler(); void GetParent();
    void GetDisplayName(uint sigdnName, [MarshalAs(UnmanagedType.LPWStr)] out string ppszName);
  }
  public static string Pick(string title) {
    var dlg = (IFileDialog)new FileOpenDialogRCW();
    uint opt; dlg.GetOptions(out opt);
    dlg.SetOptions(opt | 0x20u | 0x40u | 0x800u);
    dlg.SetTitle(title);
    int hr = dlg.Show(IntPtr.Zero);
    if (hr != 0) return "";
    IShellItem item; dlg.GetResult(out item);
    string p; item.GetDisplayName(0x80058000u, out p);
    return p;
  }
}
'@
Add-Type -TypeDefinition $cs
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$chosen = [V0idFolderPicker]::Pick('Selecione a pasta do projeto')
if ($chosen) { Write-Output $chosen }`;
        const b64 = Buffer.from(psScript, 'utf16le').toString('base64');
        const selected = await new Promise<string>((resolve) => {
          execFile('powershell.exe', ['-Sta', '-NoProfile', '-WindowStyle', 'Hidden', '-EncodedCommand', b64], {
            encoding: 'utf8',
            timeout: 120000
          }, (err, stdout) => {
            if (err && !stdout) return resolve('');
            resolve((stdout || '').trim());
          });
        });

        if (selected && fs.existsSync(selected)) {
          return res.status(200).json({ success: true, folderPath: selected, name: path.basename(selected) });
        }
        return res.status(200).json({ success: false, message: 'Nenhuma pasta selecionada' });
      } catch (err: any) {
        return res.status(500).json({ error: 'Erro ao abrir seletor: ' + err.message });
      }
    }

    // 1.2.1 ACTION: EXPLORAR PASTAS E ARQUIVOS DE UM CAMINHO ESPECÍFICO DO PC
    if (req.method === 'GET' && req.query.action === 'explore_dir') {
      const targetPath = path.resolve((req.query.path as string) || 'C:\\Projetos');
      if (SENSITIVE_DIR_RE.test(targetPath)) {
        return res.status(403).json({ error: 'Exploração bloqueada em diretório protegido ou de credenciais do sistema.' });
      }
      if (!fs.existsSync(targetPath)) {
        return res.status(404).json({ error: 'Diretório não encontrado: ' + targetPath });
      }
      try {
        const entries = fs.readdirSync(targetPath, { withFileTypes: true });
        const folders: Array<{ name: string; path: string }> = [];
        const files: Array<{ name: string; path: string; size: number; ext: string }> = [];
        let hasGit = false;
        let hasPkg = false;

        for (const e of entries) {
          if (e.name === '.git') hasGit = true;
          if (['package.json', 'Cargo.toml', 'pyproject.toml', 'requirements.txt', 'go.mod', 'project.godot', 'tsconfig.json'].includes(e.name)) {
            hasPkg = true;
          }
          if (e.name.startsWith('.') && e.name !== '.env.example') continue;
          if (e.name === 'node_modules' || e.name === '.next' || e.name === '.godot') continue;

          const full = path.join(targetPath, e.name);
          if (e.isDirectory()) {
            folders.push({ name: e.name, path: full });
          } else {
            let size = 0;
            try { size = fs.statSync(full).size; } catch {}
            files.push({ name: e.name, path: full, size, ext: path.extname(e.name).toLowerCase() });
          }
        }

        const parent = path.dirname(targetPath);
        return res.status(200).json({
          success: true,
          currentPath: targetPath,
          parentPath: parent !== targetPath ? parent : null,
          name: path.basename(targetPath) || targetPath,
          isRepo: hasGit || hasPkg,
          folders: folders.sort((a, b) => a.name.localeCompare(b.name)),
          files: files.slice(0, 80).sort((a, b) => a.name.localeCompare(b.name))
        });
      } catch (err: any) {
        return res.status(500).json({ error: 'Erro ao explorar diretório: ' + err.message });
      }
    }

    // 1.3 ACTION: LISTAR PASTAS RÁPIDAS SUGERIDAS E DRIVES DO COMPUTADOR
    if (req.method === 'GET' && req.query.action === 'quick_paths') {
      const home = os.homedir();
      const drives: string[] = [];
      for (let code = 67; code <= 90; code++) {
        const drv = `${String.fromCharCode(code)}:\\`;
        if (fs.existsSync(drv)) drives.push(drv);
      }
      const candidates = [
        'C:\\Projetos',
        path.join(home, 'Projects'),
        path.join(home, 'Desktop'),
        path.join(home, 'Documents'),
        path.join(home, 'Downloads'),
        path.join(home, 'OneDrive'),
        V0ID_ROOT,
        ...drives
      ];
      const seen = new Set<string>();
      const valid: Array<{ name: string; path: string }> = [];
      const addPath = (name: string, target: string) => {
        const norm = target.toLowerCase();
        if (seen.has(norm)) return;
        seen.add(norm);
        valid.push({ name, path: target });
      };
      for (const p of candidates) {
        if (fs.existsSync(p)) {
          addPath(path.basename(p) || p, p);
          if (p === 'C:\\Projetos' || p.toLowerCase().endsWith('projects')) {
            try {
              const subs = fs.readdirSync(p, { withFileTypes: true });
              for (const s of subs) {
                if (s.isDirectory() && !s.name.startsWith('.')) {
                  addPath(s.name, path.join(p, s.name));
                }
              }
            } catch {}
          }
        }
      }
      return res.status(200).json({ success: true, paths: valid });
    }

    // 1.4 ACTION: AUTOCOMPLETAR ARQUIVOS DO PROJETO PARA MENÇÃO COM @
    if (req.method === 'GET' && req.query.action === 'suggest_files') {
      const id = String(req.query.id || 'global');
      const projectFolder = await resolveProjectDir(id);
      if (!projectFolder || !fs.existsSync(projectFolder) || projectFolder === 'C:\\') {
        return res.status(200).json({ success: true, suggestions: [] });
      }

      const q = typeof req.query.query === 'string' ? req.query.query.toLowerCase().trim() : '';
      const results: Array<{ name: string; relativePath: string; isDir: boolean }> = [];

      try {
        const crawl = (currentDir: string, depth = 0) => {
          if (depth > 4 || results.length >= 30) return;
          const entries = fs.readdirSync(currentDir, { withFileTypes: true });
          for (const e of entries) {
            if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === '.next' || e.name === '.godot') continue;
            const full = path.join(currentDir, e.name);
            const rel = path.relative(projectFolder, full).replace(/\\/g, '/');
            if (!q || rel.toLowerCase().includes(q) || e.name.toLowerCase().includes(q)) {
              results.push({ name: e.name, relativePath: rel, isDir: e.isDirectory() });
            }
            if (e.isDirectory() && results.length < 30) {
              crawl(full, depth + 1);
            }
          }
        };
        crawl(projectFolder);
      } catch {}

      return res.status(200).json({ success: true, suggestions: results.slice(0, 20) });
    }

    // 1.5 ACTION: REVERTER ALTERAÇÃO DE DIFF
    if (req.method === 'POST' && req.query.action === 'rollback') {
      const { snapshotId } = req.body || {};
      try {
        const result = rollbackSnapshot(snapshotId);
        return res.status(200).json({ success: true, message: result });
      } catch (err: any) {
        return res.status(400).json({ error: err.message });
      }
    }

    // 1.6 ACTION: LISTAR DIFFS E SNAPSHOTS RECENTES ESCOPADOS POR PROJETO
    if (req.method === 'GET' && req.query.action === 'diffs') {
      const id = String(req.query.id || 'global');
      const projectFolder = await resolveProjectDir(id);

      if (!projectFolder) {
        return res.status(200).json({ success: true, snapshots: [], gitDiff: '', projectFolder: null });
      }

      const snapshots = listSnapshots(25, projectFolder);
      let gitDiff = '';
      try {
        ensureGitInPath();
        if (fs.existsSync(projectFolder)) {
          gitDiff = execFileSync('git', ['diff', '-U3'], { cwd: projectFolder, encoding: 'utf8', timeout: 8000, windowsHide: true });
        }
      } catch {}

      return res.status(200).json({ success: true, snapshots, gitDiff, projectFolder });
    }

    // 1.7 ACTION: TERMINAL INTEGRADO ASSÍNCRONO (FIREWALL + APPROVAL GATE + BASE64 DECODER + DLP REDACTION)
    if (req.method === 'POST' && req.query.action === 'run_terminal_cmd') {
      const { cmd, id, confirmed } = req.body || {};
      if (!cmd || typeof cmd !== 'string') return res.status(400).json({ error: 'Comando ausente' });

      const verdict = analyzeCommand(cmd, { selfPid: process.pid, parentPid: process.ppid });
      if (verdict.verdict === 'block') {
        nexus.logSecurityEvent({
          projectId: String(id || 'global'),
          severity: 'critical',
          category: verdict.ruleId || 'COMMAND_FIREWALL',
          detail: `Terminal bloqueou [${verdict.ruleId}]: ${verdict.reason} (${cmd})`,
          actionTaken: 'blocked'
        });
        return res.status(403).json({
          success: false,
          output: `⛔ Bloqueado pelo Security Firewall [${verdict.ruleId}]: ${verdict.reason}`,
          exitCode: 126
        });
      }
      if (verdict.verdict === 'approve' && confirmed !== true) {
        return res.status(200).json({
          success: false,
          approvalRequired: true,
          ruleId: verdict.ruleId,
          reason: verdict.reason,
          cmd,
          output: `⚠️ Aprovação necessária [${verdict.ruleId}]: ${verdict.reason}. Confirme para executar.`,
          exitCode: 126
        });
      }
      if (verdict.verdict === 'approve' && confirmed === true) {
        nexus.logSecurityEvent({
          projectId: String(id || 'global'),
          severity: 'info',
          category: 'TERMINAL_APPROVAL_GATE',
          detail: `Comando arriscado autorizado no terminal [${verdict.ruleId}]: ${cmd}`,
          actionTaken: 'approved'
        });
      }

      const resolved = await resolveProjectDir(String(id || 'global'));
      const targetDir = resolved || V0ID_ROOT;
      ensureGitInPath();

      try {
        const { stdout, stderr } = await execFileAsync(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', cmd],
          { cwd: targetDir, encoding: 'utf8', timeout: 25000, maxBuffer: 2 * 1024 * 1024, windowsHide: true }
        );
        const combined = redactSecrets([stdout, stderr].filter(Boolean).join('\n').trim());
        return res.status(200).json({
          success: true,
          output: combined || 'Executado com sucesso (sem saída).',
          cwd: targetDir,
          exitCode: 0
        });
      } catch (err: any) {
        const combined = redactSecrets([err.stdout, err.stderr, err.message].filter(Boolean).join('\n').trim());
        return res.status(200).json({
          success: false,
          output: combined || 'Erro na execução do comando.',
          cwd: targetDir,
          exitCode: typeof err.code === 'number' ? err.code : 1
        });
      }
    }

    // 1.8 ACTION: AUTOCOMPLETAR SÍMBOLOS AST COM # (ESCOPADO NO PROJETO ATIVO)
    if (req.method === 'GET' && req.query.action === 'suggest_symbols') {
      const q = typeof req.query.query === 'string' ? req.query.query.toLowerCase().trim() : '';
      const id = String(req.query.id || 'v0id');
      const projDir = await resolveProjectDir(id);
      const graphFile = projDir ? path.resolve(projDir, 'graphify-out', 'graph.json') : null;
      const symbols: Array<{ label: string; file: string; line?: string; kind?: string; community?: string }> = [];

      if (graphFile && fs.existsSync(graphFile)) {
        try {
          const graphData = JSON.parse(fs.readFileSync(graphFile, 'utf8'));
          if (Array.isArray(graphData.nodes)) {
            for (const n of graphData.nodes) {
              if (symbols.length >= 25) break;
              const lbl = n.label || '';
              const file = n.source_file || '';
              if (!lbl) continue;
              if (!q || lbl.toLowerCase().includes(q) || file.toLowerCase().includes(q)) {
                symbols.push({
                  label: lbl,
                  file,
                  line: n.source_location || '',
                  kind: n._callable_class ? 'class' : (n._callable ? 'function' : 'module'),
                  community: n.community_name || ''
                });
              }
            }
          }
        } catch {}
      }
      return res.status(200).json({ success: true, symbols });
    }

    // 1.9 ACTION: MÉTRICAS REAIS E HEALTH SCORECARD DO OMNIROUTE
    if (req.method === 'GET' && req.query.action === 'omniroute_metrics') {
      const { OmniRouter } = await getRouterModule();
      const router = new OmniRouter();
      const configuredProviders = router.getAvailableProviders({});
      const metrics = nexus.getProviderMetrics();
      const hibernations = nexus.getAllHibernations();
      const goldMessages = nexus.getGoldMessages(20);
      return res.status(200).json({
        success: true,
        metrics,
        hibernations,
        configuredProviders: configuredProviders.map((p: any) => ({ id: p.id, name: p.name, tier: p.tier, model: p.model })),
        goldMessages
      });
    }

    // 1.10 ACTION: DETECTAR MODELOS DE IA LOCAL (OLLAMA / LM STUDIO / LLAMA.CPP)
    if (req.method === 'GET' && req.query.action === 'local_models') {
      const { discoverLocalModels } = await getRouterModule();
      const customUrl = typeof req.query.url === 'string' && req.query.url.trim() ? req.query.url.trim() : undefined;
      const { engines, models } = await discoverLocalModels(customUrl);
      return res.status(200).json({ success: true, engines, models });
    }

    // 2. ACTION: RODAR / ABRIR APP NO NAVEGADOR (via env var, sem cmd.exe metacharacter injection)
    if (req.method === 'POST' && req.query.action === 'run_app') {
      const { id } = req.body || {};
      const projDir = await resolveProjectDir(String(id || 'v0id'));
      if (!projDir) return res.status(400).json({ error: 'Projeto sem pasta vinculada.' });
      const htmlFile = path.join(projDir, 'output', 'index.html');
      if (fs.existsSync(htmlFile)) {
        execFile(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process -FilePath $env:V0ID_OPEN_TARGET'],
          { windowsHide: true, env: { ...process.env, V0ID_OPEN_TARGET: htmlFile } },
          () => {}
        );
        return res.status(200).json({ success: true, message: `App aberto no navegador: ${htmlFile}` });
      }
      execFile('explorer.exe', [projDir], { windowsHide: true }, () => {});
      return res.status(200).json({ success: true, message: `Arquivo output/index.html não encontrado. Pasta aberta: ${projDir}` });
    }

    // 3. GET: LISTAR PROJETOS REAIS DO BANCO E DISCO
    if (req.method === 'GET') {
      const rows = nexus.getProjects() as any[];

      if (!rows.some(r => r.id === 'global')) {
        nexus.upsertProject({
          id: 'global',
          name: 'Geral',
          description: 'Nenhum repositório vinculado — Modo Livre e Conversação Geral',
          type: 'unbound',
          sync_target: '',
          active: 1
        });
      }
      if (!rows.some(r => r.id === 'v0id')) {
        nexus.upsertProject({
          id: 'v0id',
          name: 'V0id OS',
          description: 'Repositório Central do V0id OS',
          type: 'local',
          sync_target: `local:${V0ID_ROOT}`,
          active: 1
        });
      }

      const freshRows = nexus.getProjects() as any[];
      const enriched = freshRows.map(r => {
        if (r.id === 'global') {
          return {
            ...r,
            name: 'Geral',
            description: 'Nenhum repositório vinculado — Modo Livre e Conversação Geral',
            type: 'unbound',
            folderExists: false,
            folderPath: '',
            isUnbound: true,
            isProtected: true
          };
        }
        if (r.id === 'v0id') {
          return {
            ...r,
            name: 'V0id OS',
            folderExists: true,
            folderPath: V0ID_ROOT,
            isProtected: true
          };
        }
        const folder = (r.type === 'local' && r.sync_target?.startsWith('local:'))
          ? r.sync_target.substring(6)
          : path.join(VAULT_ROOT, r.id);
        return {
          ...r,
          folderExists: fs.existsSync(folder),
          folderPath: folder,
          isInternal: folder.toLowerCase().startsWith(VAULT_ROOT.toLowerCase())
        };
      });
      return res.status(200).json({ success: true, projects: enriched });
    }

    // 4. POST: CRIAR NOVO PROJETO REAL (NO BANCO E NO DISCO)
    if (req.method === 'POST') {
      const { id, name, description, type, syncTarget, localPath } = req.body || {};
      if (!name) return res.status(400).json({ error: 'Nome do projeto é obrigatório' });

      const slug = id || String(name).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || `proj_${Date.now()}`;
      const syncType = type || 'local';
      let sync = syncTarget;
      let projDir = path.join(VAULT_ROOT, slug);

      if (syncType === 'local' && localPath) {
        projDir = path.resolve(String(localPath));
        fs.mkdirSync(projDir, { recursive: true });
        sync = `local:${projDir}`;
      } else {
        for (const sub of ['src', 'assets', 'vault', 'output']) {
          fs.mkdirSync(path.join(projDir, sub), { recursive: true });
        }
        const docPath = path.join(projDir, 'vault', 'README.md');
        if (!fs.existsSync(docPath)) {
          fs.writeFileSync(docPath, `# ${name}\n\n${description || 'Projeto criado no V0id OS.'}\n\nDiretório: ${projDir}\n`, 'utf8');
        }
        if (syncType === 'git' || syncType === 'both') {
          try {
            ensureGitInPath();
            if (!fs.existsSync(path.join(projDir, '.git'))) {
              execFileSync('git', ['init'], { cwd: projDir, windowsHide: true });
            }
          } catch {}
        }
        sync = sync || (syncType === 'git' ? `git:${projDir}` : syncType === 'drive' ? `backup:${slug}` : `local:${projDir}`);
      }

      nexus.upsertProject({ id: slug, name, description: description || '', type: syncType, sync_target: sync, active: 1 });

      return res.status(201).json({
        success: true,
        project: { id: slug, name, description, type: syncType, syncTarget: sync, folderPath: projDir }
      });
    }

    // 5. DELETE: DESVINCULAR (PADRÃO SEGURO) OU EXCLUIR DO DISCO APENAS SE deleteFiles=true
    if (req.method === 'DELETE') {
      const id = String(req.query.id || '').toLowerCase().trim();
      const deleteFiles = req.query.deleteFiles === 'true';

      if (!id || id === 'global' || id === 'v0id') {
        return res.status(400).json({ error: 'Os contextos protegidos "Geral" e "V0id OS" não podem ser excluídos.' });
      }

      const row = nexus.getProject(id) as any;
      let projDir = path.join(VAULT_ROOT, id);
      if (row && row.type === 'local' && row.sync_target?.startsWith('local:')) {
        projDir = row.sync_target.substring(6);
      }

      nexus.deleteProject(id);
      try { nexus.db.prepare('DELETE FROM history_cross_tags WHERE project_id = ?').run(id); } catch {}

      let deletedFromDisk = false;
      const resolvedVault = path.resolve(VAULT_ROOT).toLowerCase();
      const resolvedProj = path.resolve(projDir).toLowerCase();
      if (deleteFiles && resolvedProj.startsWith(resolvedVault + path.sep) && fs.existsSync(projDir)) {
        fs.rmSync(projDir, { recursive: true, force: true });
        deletedFromDisk = true;
      }

      return res.status(200).json({
        success: true,
        deletedFromDisk,
        message: deletedFromDisk
          ? `Projeto [${id}] removido do banco e da pasta interna.`
          : `Projeto [${id}] desvinculado do V0id (arquivos no disco preservados).`
      });
    }

    return res.status(405).json({ error: 'Método não permitido' });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
}
