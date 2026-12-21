import type { NextApiRequest, NextApiResponse } from 'next';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  V0ID_ROOT,
  SPEC_PATH,
  SOUL_PATH,
  ENV_PATH,
  DEFAULT_SYSTEM_RULES,
  getNexus,
  getEnvModule,
  getToolsModule,
  getRouterModule,
  getGuardModule,
  getMcpClientModule,
  resolveProjectDir,
  seedDefaultPluginsIfEmpty
} from '../../lib/v0idServer';

const BACKUP_IGNORE = new Set(['node_modules', '.git', '.next', '.flow_browser', 'dist', 'build', '.godot', '__pycache__']);

function copyDirRecursive(srcDir: string, dstDir: string, counter: { count: number; max: number }) {
  if (!fs.existsSync(srcDir) || counter.count >= counter.max) return;
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (counter.count >= counter.max) break;
    if (BACKUP_IGNORE.has(entry.name)) continue;
    const src = path.join(srcDir, entry.name);
    const dst = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(src, dst, counter);
    } else if (entry.isFile()) {
      try {
        fs.copyFileSync(src, dst);
        counter.count++;
      } catch {}
    }
  }
}

function syncRulesToSoul(rules: Record<string, any>) {
  try {
    const existing = fs.existsSync(SOUL_PATH) ? fs.readFileSync(SOUL_PATH, 'utf8') : '# SOUL.md — Regras e Preferências do V0id OS\n';
    const startMarker = '<!-- V0ID_RULES_START -->';
    const endMarker = '<!-- V0ID_RULES_END -->';
    const block = [
      startMarker,
      '## Regras Ativas do Sistema (Sincronizadas)',
      ...Object.entries(rules).map(([k, v]) => `- \`${k}\`: **${v ? 'ATIVO' : 'INATIVO'}**`),
      endMarker
    ].join('\n');

    if (existing.includes(startMarker) && existing.includes(endMarker)) {
      const updated = existing.replace(new RegExp(`${startMarker}[\\s\\S]*?${endMarker}`), block);
      fs.writeFileSync(SOUL_PATH, updated, 'utf8');
    } else {
      fs.writeFileSync(SOUL_PATH, `${existing.trimEnd()}\n\n${block}\n`, 'utf8');
    }
  } catch {}
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const action = String(req.query.action || req.body?.action || '');
    const nexus = await getNexus();
    const { mergeEnvContent, parseEnvContent, reloadEnv } = await getEnvModule();
    const { ensureGitInPath, tools } = await getToolsModule();
    const { maskEnvContent, unmaskPreservedEnvLines } = await getGuardModule();

    // 1. LER V0ID_SPEC.md, SOUL.md, .env (MASCARADO por padrão!), regras e padrões GOLD
    if (req.method === 'GET' && action === 'config_files') {
      const revealEnv = req.query.revealEnv === '1';
      const spec = fs.existsSync(SPEC_PATH) ? fs.readFileSync(SPEC_PATH, 'utf8') : '';
      const soul = fs.existsSync(SOUL_PATH) ? fs.readFileSync(SOUL_PATH, 'utf8') : '';
      const rawEnv = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, 'utf8') : '';
      const envParsed = parseEnvContent(rawEnv);
      const env = revealEnv ? rawEnv : maskEnvContent(rawEnv);
      const savedRules = nexus.getSetting('v0id_rules', DEFAULT_SYSTEM_RULES);
      const rules = { ...DEFAULT_SYSTEM_RULES, ...(typeof savedRules === 'object' ? savedRules : {}) };
      const goldMessages = nexus.getGoldMessages(20);
      return res.status(200).json({
        success: true,
        spec,
        soul,
        env,
        envMasked: !revealEnv,
        envKeys: Object.keys(envParsed),
        socialAccounts: {
          igTokenConfigured: Boolean(envParsed.INSTAGRAM_ACCESS_TOKEN),
          igAccountId: envParsed.INSTAGRAM_ACCOUNT_ID || '',
          githubTokenConfigured: Boolean(envParsed.GITHUB_TOKEN)
        },
        rules,
        goldMessages
      });
    }

    // 2. SALVAR V0ID_SPEC.md, SOUL.md e .env NO DISCO (COM MERGE SEGURO + PRESERVAÇÃO DE LINHAS MASCARADAS + HOT-RELOAD)
    if (req.method === 'POST' && action === 'save_config') {
      const { spec, soul, env, envUpdates, replaceEnv = false } = req.body || {};
      if (typeof spec === 'string' && SPEC_PATH) fs.writeFileSync(SPEC_PATH, spec, 'utf8');
      if (typeof soul === 'string' && SOUL_PATH) fs.writeFileSync(SOUL_PATH, soul, 'utf8');

      const existingEnv = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, 'utf8') : '';

      if (envUpdates && typeof envUpdates === 'object') {
        const merged = mergeEnvContent(existingEnv, envUpdates);
        fs.writeFileSync(ENV_PATH, merged, 'utf8');
        reloadEnv(ENV_PATH);
        nexus.logSecurityEvent({ projectId: 'v0id', severity: 'info', category: 'ENV_UPDATE', detail: `Chaves mescladas no .env: ${Object.keys(envUpdates).join(', ')}`, actionTaken: 'merged' });
      } else if (typeof env === 'string') {
        const unmasked = unmaskPreservedEnvLines(env, existingEnv);
        if (replaceEnv === true) {
          fs.writeFileSync(ENV_PATH, unmasked, 'utf8');
        } else {
          const incomingMap = parseEnvContent(unmasked);
          const merged = mergeEnvContent(existingEnv, incomingMap);
          fs.writeFileSync(ENV_PATH, merged, 'utf8');
        }
        reloadEnv(ENV_PATH);
        nexus.logSecurityEvent({ projectId: 'v0id', severity: 'info', category: 'ENV_UPDATE', detail: 'Arquivo .env atualizado via CoreSoul (chaves mascaradas preservadas).', actionTaken: 'saved' });
      }

      return res.status(200).json({
        success: true,
        message: 'Configurações gravadas no disco e recarregadas em memória com sucesso.'
      });
    }

    // 3. REGRAS UNIFICADAS (Chat Global + PluginsRulesView + CoreSoul)
    if (action === 'rules') {
      if (req.method === 'GET') {
        const saved = nexus.getSetting('v0id_rules', DEFAULT_SYSTEM_RULES);
        const rules = { ...DEFAULT_SYSTEM_RULES, ...(typeof saved === 'object' ? saved : {}) };
        return res.status(200).json({ success: true, rules });
      }
      if (req.method === 'POST') {
        const incoming = req.body?.rules || req.body || {};
        const current = nexus.getSetting('v0id_rules', DEFAULT_SYSTEM_RULES);
        const merged = { ...DEFAULT_SYSTEM_RULES, ...(typeof current === 'object' ? current : {}), ...incoming };
        delete merged.action;
        nexus.setSetting('v0id_rules', merged);
        syncRulesToSoul(merged);
        return res.status(200).json({ success: true, rules: merged });
      }
    }

    // 4. PLUGINS & MCP REGISTRY PERSISTIDO NO SQLITE
    if (action === 'plugins') {
      if (req.method === 'GET') {
        const plugins = await seedDefaultPluginsIfEmpty(nexus);
        return res.status(200).json({ success: true, plugins });
      }
      if (req.method === 'POST') {
        const { id, name, description, category, source_url, config_json, enabled } = req.body || {};
        if (!id || !name) return res.status(400).json({ error: 'id e name são obrigatórios' });
        const saved = nexus.upsertPlugin({
          id,
          name,
          description: description || '',
          category: category || 'mcp',
          source_url: source_url || '',
          config_json: config_json || '{}',
          enabled: enabled !== undefined ? (enabled ? 1 : 0) : 1
        });
        if (enabled === 0 || enabled === false) {
          try { (await getMcpClientModule()).disconnectMcpServer(String(id)); } catch {}
        }
        return res.status(200).json({ success: true, plugin: saved, plugins: nexus.getPlugins() });
      }
      if (req.method === 'DELETE') {
        const id = String(req.query.id || req.body?.id || '');
        if (!id) return res.status(400).json({ error: 'id é obrigatório' });
        try { (await getMcpClientModule()).disconnectMcpServer(id); } catch {}
        nexus.deletePlugin(id);
        return res.status(200).json({ success: true, deleted: id, plugins: nexus.getPlugins() });
      }
    }

    // 5. RESEARCH STUDIO (Pesquisa Web/GitHub real + persistência SQLite)
    if (action === 'research') {
      if (req.method === 'GET') {
        return res.status(200).json({ success: true, items: nexus.getResearchItemsExcludingTag('autoforge', 80) });
      }
      if (req.method === 'POST') {
        const { query, projectId = 'global', synthesize = false } = req.body || {};
        const q = String(query || '').trim();
        if (!q) return res.status(400).json({ error: 'Informe um tema para pesquisar.' });

        const rawSearch = await tools.web_search({ query: q });
        const created: any[] = [];
        const lines = String(rawSearch || '').split('\n').filter(l => l.trim().startsWith('•') || l.trim().startsWith('**Resposta'));

        for (const line of lines.slice(0, 8)) {
          const urlMatch = line.match(/https?:\/\/[^\s)]+/);
          const url = urlMatch ? urlMatch[0] : '';
          const srcMatch = line.match(/\[(StackOverflow[^\]]*|GitHub[^\]]*|Wikipedia)\]/);
          const source = srcMatch ? srcMatch[1] : 'Web';
          const clean = line.replace(/^•\s*/, '').replace(/\s*—\s*https?:\/\/\S+/, '').trim();
          const item = nexus.upsertResearchItem({
            id: `res_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            project_id: projectId,
            source,
            title: clean.slice(0, 120),
            summary: clean,
            url,
            tags: q
          });
          created.push(item);
        }

        let synthesis = '';
        if (synthesize && created.length > 0) {
          try {
            const { OmniRouter } = await getRouterModule();
            const router = new OmniRouter({ activeProject: projectId });
            const syn = await router.route(
              `Sintetize em 5 bullets objetivos os achados reais abaixo sobre "${q}":\n\n${rawSearch.slice(0, 5000)}`,
              { fastResponse: true }
            );
            synthesis = syn.text || '';
            if (synthesis) {
              const synItem = nexus.upsertResearchItem({
                id: `syn_${Date.now()}`,
                project_id: projectId,
                source: 'OmniRoute Síntese',
                title: `Síntese Técnica: ${q}`,
                summary: synthesis,
                url: '',
                tags: `${q},sintese`
              });
              created.unshift(synItem);
            }
          } catch {}
        }

        return res.status(200).json({
          success: true,
          query: q,
          created,
          synthesis,
          items: nexus.getResearchItemsExcludingTag('autoforge', 80)
        });
      }
      if (req.method === 'DELETE') {
        const id = String(req.query.id || req.body?.id || '');
        if (!id) return res.status(400).json({ error: 'id obrigatório' });
        nexus.deleteResearchItem(id);
        return res.status(200).json({ success: true, items: nexus.getResearchItemsExcludingTag('autoforge', 80) });
      }
    }

    // 6. FINANÇAS & PNCP REAL (Ledger SQLite escopado por projeto + API pública pncp.gov.br)
    if (action === 'finances') {
      const projectId = String((req.query.projectId as string) || req.body?.projectId || 'global').toLowerCase().trim();
      const summarize = (list: any[]) => {
        const income = list.filter((e: any) => e.type === 'income').reduce((a: number, e: any) => a + Number(e.amount || 0), 0);
        const expense = list.filter((e: any) => e.type === 'expense').reduce((a: number, e: any) => a + Number(e.amount || 0), 0);
        return { income, expense, balance: income - expense };
      };
      if (req.method === 'GET') {
        const entries = nexus.getFinanceEntries(200, projectId);
        return res.status(200).json({ success: true, projectId, entries, summary: summarize(entries) });
      }
      if (req.method === 'POST') {
        const { type, category, description, amount, entry_date } = req.body || {};
        if (!type || !description || !amount) {
          return res.status(400).json({ error: 'type, description e amount são obrigatórios' });
        }
        const entry = nexus.addFinanceEntry({ project_id: projectId, type, category, description, amount, entry_date });
        const entries = nexus.getFinanceEntries(200, projectId);
        return res.status(201).json({ success: true, projectId, entry, entries, summary: summarize(entries) });
      }
      if (req.method === 'DELETE') {
        const id = req.query.id || req.body?.id;
        if (!id) return res.status(400).json({ error: 'id obrigatório' });
        nexus.deleteFinanceEntry(id);
        const entries = nexus.getFinanceEntries(200, projectId);
        return res.status(200).json({ success: true, projectId, entries, summary: summarize(entries) });
      }
    }

    if (req.method === 'POST' && action === 'pncp_scan') {
      const { keyword = 'software', uf = '' } = req.body || {};
      const today = new Date();
      const start = new Date(today.getTime() - 14 * 86400000);
      const fmt = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, '');
      const url = `https://pncp.gov.br/api/consulta/v1/contratacoes/publicacao?dataInicial=${fmt(start)}&dataFinal=${fmt(today)}&codigoModalidadeContratacao=6&pagina=1&tamanhoPagina=20${uf ? `&uf=${encodeURIComponent(uf)}` : ''}`;

      try {
        const resp = await fetch(url, {
          headers: { 'Accept': 'application/json', 'User-Agent': 'V0idOS/1.0' },
          signal: AbortSignal.timeout(12000)
        });
        if (!resp.ok) {
          return res.status(200).json({
            success: false,
            items: [],
            error: `API pública do PNCP respondeu HTTP ${resp.status}. Tente novamente em instantes.`
          });
        }
        const json = await resp.json() as any;
        const rawList = Array.isArray(json.data) ? json.data : [];
        const kw = String(keyword || '').toLowerCase().trim();
        const mapped = rawList
          .map((item: any) => ({
            id: item.numeroControlePNCP || `${item.anoCompra}_${item.sequencialCompra}`,
            orgao: item.orgaoEntidade?.razaoSocial || 'Órgão Público',
            uf: item.unidadeOrgao?.ufSigla || '',
            objeto: item.objetoCompra || 'Sem descrição',
            valorEstimado: Number(item.valorTotalEstimado || 0),
            dataPublicacao: item.dataPublicacaoPncp || '',
            link: item.linkSistemaOrigem || `https://pncp.gov.br/app/editais`
          }))
          .filter((it: any) => !kw || it.objeto.toLowerCase().includes(kw) || it.orgao.toLowerCase().includes(kw));

        const fallbackUnfiltered = Boolean(kw) && mapped.length === 0 && rawList.length > 0;
        return res.status(200).json({
          success: true,
          source: 'pncp.gov.br (API Oficial)',
          totalFetched: rawList.length,
          fallbackUnfiltered,
          items: (mapped.length > 0 ? mapped : rawList.slice(0, 10).map((item: any) => ({
            id: item.numeroControlePNCP || `${item.anoCompra}_${item.sequencialCompra}`,
            orgao: item.orgaoEntidade?.razaoSocial || 'Órgão Público',
            uf: item.unidadeOrgao?.ufSigla || '',
            objeto: item.objetoCompra || 'Sem descrição',
            valorEstimado: Number(item.valorTotalEstimado || 0),
            dataPublicacao: item.dataPublicacaoPncp || '',
            link: item.linkSistemaOrigem || `https://pncp.gov.br/app/editais`
          })))
        });
      } catch (err: any) {
        return res.status(200).json({
          success: false,
          items: [],
          error: `Não foi possível consultar pncp.gov.br: ${err.message}`
        });
      }
    }

    if (req.method === 'POST' && action === 'analyze_edital') {
      const { edital } = req.body || {};
      if (!edital) return res.status(400).json({ error: 'edital obrigatório' });
      const { OmniRouter } = await getRouterModule();
      const router = new OmniRouter({ activeProject: 'v0id' });
      const prompt = `Analise objetivamente esta licitação pública do PNCP (riscos, viabilidade técnica para uma software house enxuta, estimativa de esforço e recomendação Sim/Não):\n\nÓrgão: ${edital.orgao} (${edital.uf})\nValor Estimado: R$ ${edital.valorEstimado}\nObjeto: ${edital.objeto}`;
      const r = await router.route(prompt, { fastResponse: true });
      return res.status(200).json({ success: true, analysis: r.text, provider: r.providerUsed });
    }

    // 7. MARKETING AGENCY REAL (Posts persistidos + geração via LLM lendo o projeto real)
    if (action === 'marketing') {
      const proj = String(req.query.projectId || req.body?.projectId || 'v0id');
      if (req.method === 'GET') {
        return res.status(200).json({ success: true, posts: nexus.getMarketingPosts(proj, 50) });
      }
      if (req.method === 'POST') {
        const { mode = 'save_post', channel = 'github', title, content, postId, status } = req.body || {};
        if (mode === 'update_status' && postId) {
          const updated = nexus.updateMarketingPostStatus(postId, status || 'ready');
          return res.status(200).json({ success: true, post: updated, posts: nexus.getMarketingPosts(proj, 50) });
        }
        if (mode === 'generate_readme' || mode === 'generate_post') {
          const projDir = await resolveProjectDir(proj);
          let context = `Projeto ID: ${proj}`;
          if (projDir && fs.existsSync(projDir)) {
            const entries = fs.readdirSync(projDir).slice(0, 30).join(', ');
            context += `\nPasta: ${projDir}\nArquivos na raiz: ${entries}`;
            for (const f of ['package.json', 'README.md', 'V0ID_SPEC.md', 'project.godot']) {
              const fp = path.join(projDir, f);
              if (fs.existsSync(fp)) {
                try { context += `\n\n--- ${f} ---\n${fs.readFileSync(fp, 'utf8').slice(0, 2500)}`; } catch {}
              }
            }
          }
          const { OmniRouter } = await getRouterModule();
          const router = new OmniRouter({ activeProject: proj });
          const prompt = mode === 'generate_readme'
            ? `Gere um README.md profissional, honesto e bem formatado em Markdown (com badges Shields.io, resumo, arquitetura e como executar) baseado APENAS nos arquivos reais abaixo:\n\n${context}`
            : `Crie um post curto e autêntico para ${channel} divulgando o projeto abaixo (com base apenas nos fatos reais dos arquivos):\n\n${context}`;
          const r = await router.route(prompt, { fastResponse: true });
          const generatedText = r.text || '';
          let savedPost = null;
          if (mode === 'generate_post') {
            savedPost = nexus.addMarketingPost({
              project_id: proj,
              channel,
              title: title || `Post ${channel} — ${proj}`,
              content: generatedText,
              status: 'draft'
            });
          }
          return res.status(200).json({
            success: true,
            markdown: generatedText,
            post: savedPost,
            provider: r.providerUsed,
            posts: nexus.getMarketingPosts(proj, 50)
          });
        }
        if (!title || !content) return res.status(400).json({ error: 'title e content obrigatórios' });
        const post = nexus.addMarketingPost({ project_id: proj, channel, title, content, status: status || 'draft' });
        return res.status(201).json({ success: true, post, posts: nexus.getMarketingPosts(proj, 50) });
      }
      if (req.method === 'DELETE') {
        const id = req.query.id || req.body?.id;
        if (!id) return res.status(400).json({ error: 'id obrigatório' });
        nexus.deleteMarketingPost(id);
        return res.status(200).json({ success: true, posts: nexus.getMarketingPosts(proj, 50) });
      }
    }

    // 8. AÇÕES GIT (REPOSITORY HUB — sem shell injection + com ensureGitInPath)
    if (req.method === 'POST' && action === 'git') {
      const { gitCmd, projectId, message } = req.body || {};
      const cleanProj = String(projectId || 'global').toLowerCase().trim();
      if (cleanProj === 'global' || cleanProj === 'geral') {
        return res.status(400).json({ success: false, output: 'Modo Geral não possui repositório Git. Selecione um projeto ou vincule uma pasta local.' });
      }
      const targetDir = await resolveProjectDir(cleanProj);
      if (!targetDir || !fs.existsSync(targetDir)) {
        return res.status(404).json({ success: false, output: `Pasta do projeto "${cleanProj}" não encontrada no disco.` });
      }

      ensureGitInPath();
      try {
        let output = '';
        if (gitCmd === 'status') {
          output = execFileSync('git', ['status', '--short', '--branch'], { cwd: targetDir, encoding: 'utf8', timeout: 15000, windowsHide: true });
        } else if (gitCmd === 'diff') {
          output = execFileSync('git', ['diff', '-U3'], { cwd: targetDir, encoding: 'utf8', timeout: 15000, windowsHide: true });
        } else if (gitCmd === 'log') {
          output = execFileSync('git', ['log', '-n', '15', '--oneline'], { cwd: targetDir, encoding: 'utf8', timeout: 15000, windowsHide: true });
        } else if (gitCmd === 'init') {
          output = execFileSync('git', ['init'], { cwd: targetDir, encoding: 'utf8', timeout: 15000, windowsHide: true });
        } else if (gitCmd === 'commit') {
          const commitMessage = String(message || '').trim() || 'V0id auto-sync checkpoint';
          execFileSync('git', ['add', '-A'], { cwd: targetDir, encoding: 'utf8', timeout: 20000, windowsHide: true });
          output = execFileSync('git', ['commit', '-m', commitMessage], { cwd: targetDir, encoding: 'utf8', timeout: 20000, windowsHide: true });
        } else if (gitCmd === 'push') {
          output = execFileSync('git', ['push'], { cwd: targetDir, encoding: 'utf8', timeout: 30000, windowsHide: true });
        } else {
          return res.status(400).json({ success: false, output: `Comando Git não suportado: ${gitCmd}` });
        }
        return res.status(200).json({ success: true, output: output.trim() || 'Comando Git executado sem saída.', cwd: targetDir });
      } catch (err: any) {
        const combined = [err.stdout, err.stderr, err.message].filter(Boolean).join('\n').trim();
        return res.status(200).json({ success: false, output: combined || 'Erro ao executar Git.', cwd: targetDir });
      }
    }

    // 9. SINCRONIZAÇÃO / BACKUP LOCAL DE PASTA (Funciona para v0id, internos e local:)
    if (req.method === 'POST' && action === 'gdrive_sync') {
      const { projectId, gdrivePath } = req.body || {};
      const cleanProj = String(projectId || 'v0id').toLowerCase().trim();
      const sourceDir = await resolveProjectDir(cleanProj);
      if (!sourceDir || !fs.existsSync(sourceDir)) {
        return res.status(404).json({ error: `Pasta de origem não encontrada para o projeto "${cleanProj}".` });
      }
      const targetRoot = String(gdrivePath || process.env.GDRIVE_SYNC_PATH || path.join(V0ID_ROOT, 'backup_drive')).trim();
      const targetDir = path.join(targetRoot, cleanProj);

      // Evita recursão infinita se destino estiver dentro da origem
      const relCheck = path.relative(path.resolve(sourceDir), path.resolve(targetDir));
      if (!relCheck.startsWith('..') && !path.isAbsolute(relCheck)) {
        return res.status(400).json({ error: 'A pasta de destino não pode ficar dentro da pasta de origem.' });
      }

      const counter = { count: 0, max: 2000 };
      const preferredSubs = ['output', 'assets', 'vault', 'src'];
      const hasSub = preferredSubs.some(s => fs.existsSync(path.join(sourceDir, s)));
      if (hasSub && cleanProj !== 'v0id') {
        for (const sub of preferredSubs) {
          const subPath = path.join(sourceDir, sub);
          if (fs.existsSync(subPath)) {
            copyDirRecursive(subPath, path.join(targetDir, sub), counter);
          }
        }
      } else {
        copyDirRecursive(sourceDir, targetDir, counter);
      }

      return res.status(200).json({
        success: true,
        count: counter.count,
        targetDir,
        message: `${counter.count} arquivo(s) copiados para a pasta de backup/sync: [${targetDir}]`
      });
    }

    return res.status(400).json({ error: `Ação inválida: ${action}` });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
}
