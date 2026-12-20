import type { NextApiRequest, NextApiResponse } from 'next';
import fs from 'node:fs';
import path from 'node:path';
import { exec, execFile, execSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
// @ts-ignore
import { DatabaseSync } from 'node:sqlite';

const DB_PATH = path.resolve(process.cwd(), '../03_chat_projects_nexus/nexus-db/nexus.db');
// Repositório central de projetos na raiz do V0id OS: c:\V0id\projetos\
const VAULT_ROOT = path.resolve(process.cwd(), '../projetos');

function getDb() {
  return new DatabaseSync(DB_PATH);
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    fs.mkdirSync(VAULT_ROOT, { recursive: true });
    const db = getDb();

    // 1. ACTION: ABRIR PASTA NO WINDOWS EXPLORER
    if (req.method === 'POST' && req.query.action === 'open_folder') {
      const { id } = req.body;
      if (!id || id === 'global') {
        return res.status(200).json({ success: false, message: 'Modo Geral não possui repositório vinculado.' });
      }
      let folderPath = '';
      if (id === 'v0id') {
        folderPath = process.cwd().toLowerCase().endsWith('ui-launcher') ? path.resolve(process.cwd(), '..') : process.cwd();
      } else {
        const row = db.prepare('SELECT type, sync_target FROM projects WHERE id = ?').get(id) as any;
        if (row && row.type === 'local' && row.sync_target?.startsWith('local:')) {
          folderPath = row.sync_target.substring(6);
        } else {
          folderPath = path.join(VAULT_ROOT, id);
        }
      }
      if (folderPath && fs.existsSync(folderPath)) {
        exec(`explorer.exe "${folderPath}"`, () => {});
        return res.status(200).json({ success: true, message: `Pasta aberta no Windows: ${folderPath}` });
      }
      return res.status(404).json({ error: `Pasta não encontrada: ${folderPath}` });
    }

    // 1.1 ACTION: VINCULAR REPOSITÓRIO LOCAL EXISTENTE
    if (req.method === 'POST' && req.query.action === 'link_repo') {
      const { id, name, localPath, description } = req.body;
      if (!localPath || typeof localPath !== 'string') {
        return res.status(400).json({ error: 'Caminho local da pasta é obrigatório' });
      }
      const fullLocalPath = path.resolve(localPath.trim());
      if (!fs.existsSync(fullLocalPath)) {
        return res.status(400).json({ error: 'A pasta informada não foi encontrada no Windows: ' + fullLocalPath });
      }

      const slug = id || (name || path.basename(fullLocalPath)).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
      const projName = name || path.basename(fullLocalPath);

      db.prepare(`
        INSERT OR REPLACE INTO projects (id, name, description, type, sync_target, active)
        VALUES (?, ?, ?, 'local', ?, 1)
      `).run(slug, projName, description || ('Repositório local em ' + fullLocalPath), 'local:' + fullLocalPath);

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
        message: 'Repositório "' + projName + '" vinculado com sucesso em ' + fullLocalPath + '!'
      });
    }

    // 1.2 ACTION: ABRIR DIÁLOGO MODERNO DO WINDOWS EXPLORER (IFileDialog) PARA ESCOLHER PASTA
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
      const targetPath = (req.query.path as string) || 'C:\\Projetos';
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

    // 1.3 ACTION: LISTAR PASTAS RÁPIDAS SUGERIDAS E DRIVES DO COMPUTADOR DO USUÁRIO
    if (req.method === 'GET' && req.query.action === 'quick_paths') {
      const os = await import('node:os');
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
        'C:\\V0id',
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

    // 1.4 ACTION: AUTOCOMPLETAR ARQUIVOS DO PROJETO PARA MENÇÃO COM @ (PADRÃO ANTIGRAVITY)
    if (req.method === 'GET' && req.query.action === 'suggest_files') {
      const { id, query } = req.query;
      if (!id || id === 'global') {
        return res.status(200).json({ success: true, suggestions: [] });
      }

      let projectFolder = '';
      if (id === 'v0id') {
        projectFolder = process.cwd().toLowerCase().endsWith('ui-launcher') ? path.resolve(process.cwd(), '..') : process.cwd();
      } else {
        const row = db.prepare('SELECT type, sync_target FROM projects WHERE id = ?').get(id as string) as any;
        if (row && row.type === 'local' && row.sync_target?.startsWith('local:')) {
          projectFolder = row.sync_target.substring(6);
        } else {
          projectFolder = path.join(VAULT_ROOT, id as string);
        }
      }

      if (!projectFolder || !fs.existsSync(projectFolder) || projectFolder === 'C:\\') {
        return res.status(200).json({ success: true, suggestions: [] });
      }

      const q = typeof query === 'string' ? query.toLowerCase().trim() : '';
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
      const { snapshotId } = req.body;
      try {
        const dynamicImport = new Function('specifier', 'return import(specifier)');
        const toolsPath = pathToFileURL(path.resolve(process.cwd(), '../01_core_security/v0id-cli/tools.js')).href + `?t=${Date.now()}`;
        const { rollbackSnapshot } = await dynamicImport(toolsPath);
        const result = rollbackSnapshot(snapshotId);
        return res.status(200).json({ success: true, message: result });
      } catch (err: any) {
        return res.status(400).json({ error: err.message });
      }
    }

    // 1.6 ACTION: LISTAR DIFFS E SNAPSHOTS RECENTES (INSPEÇÃO VISUAL)
    if (req.method === 'GET' && req.query.action === 'diffs') {
      const { id } = req.query;
      let projectFolder = VAULT_ROOT;
      if (id && id !== 'global') {
        const row = db.prepare('SELECT type, sync_target FROM projects WHERE id = ?').get(id as string) as any;
        if (row && row.type === 'local' && row.sync_target?.startsWith('local:')) {
          projectFolder = row.sync_target.substring(6);
        } else {
          projectFolder = path.join(VAULT_ROOT, id as string);
        }
      } else if (id === 'global') {
        projectFolder = process.cwd().toLowerCase().endsWith('ui-launcher') ? path.resolve(process.cwd(), '..') : process.cwd();
      }

      let snapshots: any[] = [];
      let ensureGitFn: (() => any) | undefined;
      try {
        const dynamicImport = new Function('specifier', 'return import(specifier)');
        const toolsPath = pathToFileURL(path.resolve(process.cwd(), '../01_core_security/v0id-cli/tools.js')).href + `?t=${Date.now()}`;
        const { listSnapshots, ensureGitInPath } = await dynamicImport(toolsPath);
        ensureGitFn = ensureGitInPath;
        snapshots = listSnapshots(20);
      } catch {}

      let gitDiff = '';
      try {
        ensureGitFn?.();
        if (fs.existsSync(projectFolder)) {
          gitDiff = execSync('git diff -U3', { cwd: projectFolder, encoding: 'utf8', timeout: 8000 });
        }
      } catch {}

      return res.status(200).json({ success: true, snapshots, gitDiff, projectFolder });
    }

    // 1.7 ACTION: EXECUTAR COMANDO NO TERMINAL INTEGRADO DO PROJETO
    if (req.method === 'POST' && req.query.action === 'run_terminal_cmd') {
      const { cmd, id } = req.body;
      if (!cmd || typeof cmd !== 'string') return res.status(400).json({ error: 'Comando ausente' });
      
      let targetDir = process.cwd().toLowerCase().endsWith('ui-launcher') ? path.resolve(process.cwd(), '..') : process.cwd();
      if (id && id !== 'global' && id !== 'v0id') {
        const row = db.prepare('SELECT type, sync_target FROM projects WHERE id = ?').get(id as string) as any;
        if (row && row.type === 'local' && row.sync_target?.startsWith('local:')) {
          targetDir = row.sync_target.substring(6);
        } else {
          targetDir = path.join(VAULT_ROOT, id as string);
        }
      }

      try {
        const output = execSync(cmd, { cwd: targetDir, encoding: 'utf8', timeout: 20000, shell: 'powershell.exe' });
        return res.status(200).json({ success: true, output: output || 'Executado com sucesso (sem saída).', cwd: targetDir, exitCode: 0 });
      } catch (err: any) {
        return res.status(200).json({ success: false, output: err.stdout || err.stderr || err.message, cwd: targetDir, exitCode: err.status || 1 });
      }
    }

    // 1.8 ACTION: AUTOCOMPLETAR SÍMBOLOS DO GRAFO E AST COM # (PADRÃO ANTIGRAVITY)
    if (req.method === 'GET' && req.query.action === 'suggest_symbols') {
      const { query } = req.query;
      const q = typeof query === 'string' ? query.toLowerCase().trim() : '';
      const v0idRoot = process.cwd().toLowerCase().endsWith('ui-launcher') ? path.resolve(process.cwd(), '..') : process.cwd();
      const graphFile = path.resolve(v0idRoot, 'graphify-out', 'graph.json');
      const symbols: Array<{ label: string; file: string; line?: string; kind?: string; community?: string }> = [];

      if (fs.existsSync(graphFile)) {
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

    // 1.9 ACTION: MÉTRICAS E HEALTH SCORECARD DO OMNIROUTE
    if (req.method === 'GET' && req.query.action === 'omniroute_metrics') {
      try {
        const dynamicImport = new Function('specifier', 'return import(specifier)');
        const nexusPath = pathToFileURL(path.resolve(process.cwd(), '../03_chat_projects_nexus/nexus-db/nexus.js')).href + `?t=${Date.now()}`;
        const { nexus } = await dynamicImport(nexusPath);
        const metrics = nexus.getProviderMetrics();
        const hibernations = nexus.getAllHibernations();
        return res.status(200).json({ success: true, metrics, hibernations });
      } catch (err: any) {
        return res.status(500).json({ success: false, error: err.message });
      }
    }

    // 1.10 ACTION: DETECTAR MODELOS DE IA LOCAL (OLLAMA / LM STUDIO / LLAMA.CPP)
    if (req.method === 'GET' && req.query.action === 'local_models') {
      try {
        const dynamicImport = new Function('specifier', 'return import(specifier)');
        const providersPath = pathToFileURL(path.resolve(process.cwd(), '../01_core_security/omni-router/providers.js')).href + `?t=${Date.now()}`;
        const { discoverLocalModels } = await dynamicImport(providersPath);
        const customUrl = typeof req.query.url === 'string' && req.query.url.trim() ? req.query.url.trim() : undefined;
        const { engines, models } = await discoverLocalModels(customUrl);
        return res.status(200).json({ success: true, engines, models });
      } catch (err: any) {
        return res.status(500).json({ success: false, error: err.message });
      }
    }

    // 2. ACTION: RODAR / ABRIR APP NO NAVEGADOR
    if (req.method === 'POST' && req.query.action === 'run_app') {
      const { id } = req.body;
      let projDir = VAULT_ROOT;
      if (id && id !== 'global') {
        const row = db.prepare('SELECT type, sync_target FROM projects WHERE id = ?').get(id) as any;
        if (row && row.type === 'local' && row.sync_target?.startsWith('local:')) {
          projDir = row.sync_target.substring(6);
        } else {
          projDir = path.join(VAULT_ROOT, id);
        }
      }
      const htmlFile = path.join(projDir, 'output', 'index.html');
      if (fs.existsSync(htmlFile)) {
        exec(`start "" "${htmlFile}"`, () => {});
        return res.status(200).json({ success: true, message: `App aberto no navegador: ${htmlFile}` });
      } else {
        // Fallback abre a pasta se ainda não houver index.html
        exec(`explorer.exe "${projDir}"`, () => {});
        return res.status(200).json({ success: true, message: `Arquivo output/index.html não encontrado. Pasta aberta: ${projDir}` });
      }
    }

    // 3. GET: LISTAR PROJETOS REAIS DO BANCO E DISCO
    if (req.method === 'GET') {
      const rows = db.prepare('SELECT id, name, description, type, sync_target, active FROM projects ORDER BY created_at ASC').all() as any[];

      const hasGlobal = rows.some(r => r.id === 'global');
      const hasV0id = rows.some(r => r.id === 'v0id');

      if (!hasGlobal) {
        db.prepare("INSERT OR IGNORE INTO projects (id, name, description, type, sync_target, active) VALUES ('global', 'Geral', 'Nenhum repositório vinculado — Modo Livre e Conversação Geral', 'unbound', '', 1)").run();
        rows.unshift({ id: 'global', name: 'Geral', description: 'Nenhum repositório vinculado — Modo Livre e Conversação Geral', type: 'unbound', sync_target: '', active: 1 });
      }

      const cwd = process.cwd();
      const rootPath = cwd.toLowerCase().endsWith('ui-launcher') ? path.resolve(cwd, '..') : cwd;

      if (!hasV0id) {
        db.prepare("INSERT OR IGNORE INTO projects (id, name, description, type, sync_target, active) VALUES ('v0id', 'V0id OS', 'Repositório Central do V0id OS', 'local', ?, 1)").run(`local:${rootPath}`);
        rows.push({ id: 'v0id', name: 'V0id OS', description: 'Repositório Central do V0id OS', type: 'local', sync_target: `local:${rootPath}`, active: 1 });
      }

      const enriched = rows.map(r => {
        if (r.id === 'global') {
          return {
            ...r,
            name: 'Geral',
            description: 'Nenhum repositório vinculado — Modo Livre e Conversação Geral',
            type: 'unbound',
            folderExists: false,
            folderPath: '',
            isUnbound: true
          };
        }
        if (r.id === 'v0id') {
          return {
            ...r,
            name: 'V0id OS',
            folderExists: true,
            folderPath: rootPath
          };
        }
        const folder = (r.type === 'local' && r.sync_target?.startsWith('local:'))
          ? r.sync_target.substring(6)
          : path.join(VAULT_ROOT, r.id);
        const folderExists = fs.existsSync(folder);
        return {
          ...r,
          folderExists,
          folderPath: folder
        };
      });
      return res.status(200).json({ success: true, projects: enriched });
    }

    // 4. POST: CRIAR NOVO PROJETO REAL (NO BANCO E NO DISCO)
    if (req.method === 'POST') {
      const { id, name, description, type, syncTarget, localPath } = req.body;
      if (!name) return res.status(400).json({ error: 'Nome do projeto é obrigatório' });

      const slug = id || name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
      const syncType = type || 'git';
      
      let sync = syncTarget;
      if (!sync) {
        if (syncType === 'git') sync = `https://github.com/v0id-os/${slug}`;
        else if (syncType === 'drive') sync = `Google Drive: V0id_Vault/${slug}`;
        else if (syncType === 'both') sync = `GitHub + Google Drive (${slug})`;
        else if (syncType === 'local' && localPath) sync = `local:${localPath}`;
        else sync = 'Apenas Local';
      }

      // Se for diretório local customizado e ele existir/precisar ser criado:
      let projDir = path.join(VAULT_ROOT, slug);
      if (syncType === 'local' && localPath) {
        projDir = localPath;
        if (!fs.existsSync(projDir)) {
          fs.mkdirSync(projDir, { recursive: true });
        }
      } else {
        // Cria a estrutura física de pastas dentro de c:\V0id\projetos\<slug>\
        for (const sub of ['src', 'assets', 'vault', 'output']) {
          fs.mkdirSync(path.join(projDir, sub), { recursive: true });
        }
        // Cria arquivo inicial de documentação no projeto
        const docPath = path.join(projDir, 'vault', 'README.md');
        if (!fs.existsSync(docPath)) {
          fs.writeFileSync(docPath, `# ${name}\n\n${description || 'Projeto criado no V0id OS.'}\n\nSincronização: ${sync} (${syncType})\nDiretório: ${projDir}\n`, 'utf8');
        }
      }

      // Salva no SQLite
      const stmt = db.prepare('INSERT OR REPLACE INTO projects (id, name, description, type, sync_target, active) VALUES (?, ?, ?, ?, ?, 1)');
      stmt.run(slug, name, description || '', syncType, sync);

      return res.status(201).json({
        success: true,
        project: { id: slug, name, description, type: syncType, syncTarget: sync, folderPath: projDir }
      });
    }

    // 5. DELETE: EXCLUIR PROJETO DO BANCO E DO DISCO
    if (req.method === 'DELETE') {
      const { id } = req.query;
      if (!id || id === 'global') {
        return res.status(400).json({ error: 'Não é permitido excluir o contexto raiz Global' });
      }

      let projDir = path.join(VAULT_ROOT, id as string);
      const row = db.prepare('SELECT type, sync_target FROM projects WHERE id = ?').get(id as string) as any;
      if (row && row.type === 'local' && row.sync_target?.startsWith('local:')) {
        projDir = row.sync_target.substring(6);
      }

      // Remove do banco
      db.prepare('DELETE FROM projects WHERE id = ?').run(id as string);
      db.prepare('DELETE FROM history_cross_tags WHERE project_id = ?').run(id as string);

      // Remove pasta física com segurança apenas se estiver em VAULT_ROOT (para não apagar repositórios de fora acidentalmente)
      if (projDir.startsWith(VAULT_ROOT) && fs.existsSync(projDir)) {
        fs.rmSync(projDir, { recursive: true, force: true });
      }

      return res.status(200).json({ success: true, message: `Projeto [${id}] removido do banco.` });
    }

    return res.status(405).json({ error: 'Método não permitido' });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
}
