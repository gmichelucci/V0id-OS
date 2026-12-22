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
    const { ensureGitInPath, tools, createSnapshot } = await getToolsModule();
    const { maskEnvContent, unmaskPreservedEnvLines, checkFileAccess, validateOutboundUrl } = await getGuardModule();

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
          githubTokenConfigured: Boolean(envParsed.GITHUB_TOKEN),
          webhookConfigured: Boolean(envParsed.MARKETING_WEBHOOK_URL)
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

    // 5. RESEARCH STUDIO (Pesquisa Web/GitHub + Fetch URL + Notas + Escopo por projeto)
    if (action === 'research') {
      const scope = String(req.query.scope || req.body?.scope || 'all');
      const projectId = String(req.query.projectId || req.body?.projectId || 'global').toLowerCase().trim();
      const listResearch = () => nexus.getResearchItemsFiltered({
        excludeTags: ['autoforge', 'pncp'],
        projectId: scope === 'project' ? projectId : null,
        limit: 100
      });

      if (req.method === 'GET') {
        return res.status(200).json({ success: true, items: listResearch() });
      }
      if (req.method === 'POST') {
        const mode = String(req.body?.mode || 'search');

        if (mode === 'save_note') {
          const title = String(req.body?.title || '').trim();
          const summary = String(req.body?.summary || '').trim();
          const url = String(req.body?.url || '').trim();
          const tags = String(req.body?.tags || 'nota').trim();
          if (!title || !summary) return res.status(400).json({ error: 'Título e conteúdo da nota são obrigatórios.' });
          const created = nexus.upsertResearchItem({
            id: `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            project_id: projectId,
            source: 'Nota Manual',
            title: title.slice(0, 140),
            summary,
            url,
            tags
          });
          return res.status(201).json({ success: true, created: [created], items: listResearch() });
        }

        if (mode === 'fetch_url') {
          const rawUrl = String(req.body?.url || '').trim();
          const synthesize = req.body?.synthesize !== false;
          if (!/^https?:\/\//i.test(rawUrl)) {
            return res.status(400).json({ error: 'Informe uma URL válida começando com http:// ou https://.' });
          }
          const fetched = await tools.fetch_web({ url: rawUrl, maxChars: 12000 });
          let summary = String(fetched || '');
          let source = `URL (${new URL(rawUrl).hostname})`;
          if (synthesize && summary.length > 200 && !summary.startsWith('Erro')) {
            try {
              const { OmniRouter } = await getRouterModule();
              const router = new OmniRouter({ activeProject: projectId });
              const syn = await router.route(
                `Resuma em Markdown claro (pontos-chave, arquitetura/ideias principais e aplicabilidade prática) o conteúdo capturado de ${rawUrl}:\n\n${summary.slice(0, 8000)}`,
                { fastResponse: true }
              );
              if (syn.text) {
                summary = `${syn.text}\n\n---\n\n### Trecho Original Extraído\n\n${summary.slice(0, 2500)}`;
                source = `URL + Síntese IA (${new URL(rawUrl).hostname})`;
              }
            } catch {}
          }
          const created = nexus.upsertResearchItem({
            id: `url_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            project_id: projectId,
            source,
            title: String(req.body?.title || new URL(rawUrl).hostname + new URL(rawUrl).pathname).slice(0, 140),
            summary,
            url: rawUrl,
            tags: String(req.body?.tags || 'url,referencia')
          });
          return res.status(200).json({ success: true, created: [created], items: listResearch() });
        }

        const { query, synthesize = false } = req.body || {};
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
          items: listResearch()
        });
      }
      if (req.method === 'DELETE') {
        const id = String(req.query.id || req.body?.id || '');
        if (!id) return res.status(400).json({ error: 'id obrigatório' });
        nexus.deleteResearchItem(id);
        return res.status(200).json({ success: true, items: listResearch() });
      }
    }

    // 6. FINANÇAS & PNCP REAL (Ledger SQLite escopado por projeto + CSV + CFO IA + API oficial pncp.gov.br)
    if (action === 'finances') {
      const projectId = String((req.query.projectId as string) || req.body?.projectId || 'global').toLowerCase().trim();
      const summarize = (list: any[]) => {
        const income = list.filter((e: any) => e.type === 'income').reduce((a: number, e: any) => a + Number(e.amount || 0), 0);
        const expense = list.filter((e: any) => e.type === 'expense').reduce((a: number, e: any) => a + Number(e.amount || 0), 0);
        return { income, expense, balance: income - expense };
      };
      if (req.method === 'GET') {
        const entries = nexus.getFinanceEntries(500, projectId);
        return res.status(200).json({ success: true, projectId, entries, summary: summarize(entries) });
      }
      if (req.method === 'POST') {
        const mode = String(req.body?.mode || 'add');

        if (mode === 'update') {
          const { id, type, category, description, amount, entry_date } = req.body || {};
          if (!id) return res.status(400).json({ error: 'id obrigatório para atualizar lançamento.' });
          const updated = nexus.updateFinanceEntry(id, { type, category, description, amount, entry_date });
          const entries = nexus.getFinanceEntries(500, projectId);
          return res.status(200).json({ success: true, projectId, entry: updated, entries, summary: summarize(entries) });
        }

        if (mode === 'import_csv') {
          const csvText = String(req.body?.csv || '').trim();
          if (!csvText) return res.status(400).json({ error: 'Conteúdo CSV vazio.' });
          const lines = csvText.replace(/^\uFEFF/, '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
          let imported = 0;
          let skipped = 0;
          for (let i = 0; i < lines.length && imported < 500; i++) {
            const line = lines[i];
            if (i === 0 && /data|date|descri|valor|amount/i.test(line)) continue;
            const sep = line.includes(';') ? ';' : ',';
            const cols = line.split(sep).map(c => c.trim().replace(/^"|"$/g, ''));
            if (cols.length < 3) { skipped++; continue; }
            // Aceita: [data, tipo, categoria, descricao, valor] OU [descricao, valor, tipo]
            let entryDate: string | null = null;
            let rawType = 'expense';
            let cat = 'importado';
            let desc = '';
            let rawAmt = '';
            if (cols.length >= 5) {
              entryDate = /^\d{4}-\d{2}-\d{2}$/.test(cols[0]) ? cols[0] : null;
              rawType = cols[1];
              cat = cols[2] || 'importado';
              desc = cols[3];
              rawAmt = cols[4];
            } else if (cols.length === 4) {
              entryDate = /^\d{4}-\d{2}-\d{2}$/.test(cols[0]) ? cols[0] : null;
              cat = cols[1] || 'importado';
              desc = cols[2];
              rawAmt = cols[3];
            } else {
              desc = cols[0];
              rawAmt = cols[1];
              rawType = cols[2] || 'expense';
            }
            const cleanNumStr = rawAmt.replace(/[R$\s]/g, '').replace(/\.(?=\d{3}(?:[,.]|$))/g, '').replace(',', '.');
            const parsedVal = Number(cleanNumStr);
            if (!desc || !Number.isFinite(parsedVal) || parsedVal === 0) { skipped++; continue; }
            const normType = /in|entr|receit|\+/i.test(rawType) || (!/exp|sai|desp|-/i.test(rawType) && parsedVal > 0 && cols.length === 4)
              ? 'income'
              : 'expense';
            try {
              nexus.addFinanceEntry({
                project_id: projectId,
                type: normType,
                category: cat,
                description: desc,
                amount: Math.abs(parsedVal),
                entry_date: entryDate
              });
              imported++;
            } catch {
              skipped++;
            }
          }
          const entries = nexus.getFinanceEntries(500, projectId);
          return res.status(200).json({
            success: true,
            projectId,
            imported,
            skipped,
            entries,
            summary: summarize(entries),
            message: `${imported} lançamento(s) importados${skipped ? ` (${skipped} ignorados)` : ''}.`
          });
        }

        if (mode === 'ai_cfo') {
          const entries = nexus.getFinanceEntries(120, projectId);
          const sum = summarize(entries);
          const byCat: Record<string, { income: number; expense: number }> = {};
          for (const e of entries) {
            const k = e.category || 'geral';
            byCat[k] ||= { income: 0, expense: 0 };
            if (e.type === 'income') byCat[k].income += Number(e.amount || 0);
            else byCat[k].expense += Number(e.amount || 0);
          }
          const { OmniRouter } = await getRouterModule();
          const router = new OmniRouter({ activeProject: projectId });
          const prompt = `Você é o CFO enxuto do V0id OS. Analise os números reais do projeto "${projectId}" e entregue um relatório direto em Markdown (saúde do caixa, principais centros de custo, margem, alertas e 3 ações concretas):\n\n` +
            `Resumo: Entradas R$ ${sum.income.toFixed(2)} | Saídas R$ ${sum.expense.toFixed(2)} | Saldo R$ ${sum.balance.toFixed(2)} | Total lançamentos: ${entries.length}\n` +
            `Por categoria: ${JSON.stringify(byCat)}\n` +
            `Últimos 15 lançamentos:\n${entries.slice(0, 15).map((e: any) => `- ${e.entry_date} | ${e.type} | ${e.category} | ${e.description} | R$ ${Number(e.amount).toFixed(2)}`).join('\n')}`;
          const r = await router.route(prompt, { fastResponse: true });
          return res.status(200).json({ success: true, analysis: r.text, provider: r.providerUsed });
        }

        const { type, category, description, amount, entry_date } = req.body || {};
        if (!type || !description || !amount) {
          return res.status(400).json({ error: 'type, description e amount são obrigatórios' });
        }
        const entry = nexus.addFinanceEntry({ project_id: projectId, type, category, description, amount, entry_date });
        const entries = nexus.getFinanceEntries(500, projectId);
        return res.status(201).json({ success: true, projectId, entry, entries, summary: summarize(entries) });
      }
      if (req.method === 'DELETE') {
        const id = req.query.id || req.body?.id;
        if (!id) return res.status(400).json({ error: 'id obrigatório' });
        nexus.deleteFinanceEntry(id);
        const entries = nexus.getFinanceEntries(500, projectId);
        return res.status(200).json({ success: true, projectId, entries, summary: summarize(entries) });
      }
    }

    if (action === 'pncp_saved') {
      if (req.method === 'GET') {
        const items = nexus.getResearchItemsByTag('pncp', 50).map((r: any) => {
          try { return { ...JSON.parse(r.summary || '{}'), savedId: r.id }; }
          catch { return { id: r.id, savedId: r.id, orgao: r.title, uf: '', objeto: r.summary, valorEstimado: 0, dataPublicacao: r.created_at, link: r.url }; }
        });
        return res.status(200).json({ success: true, items });
      }
      if (req.method === 'POST') {
        const { edital, projectId = 'global' } = req.body || {};
        if (!edital || !edital.id) return res.status(400).json({ error: 'edital obrigatório' });
        const savedId = `pncp_${String(edital.id).replace(/[^a-zA-Z0-9_-]+/g, '_')}`;
        nexus.upsertResearchItem({
          id: savedId,
          project_id: String(projectId).toLowerCase(),
          source: `PNCP (${edital.uf || 'BR'})`,
          title: edital.orgao || 'Edital PNCP',
          summary: JSON.stringify(edital),
          url: edital.link || 'https://pncp.gov.br/app/editais',
          tags: `pncp,${edital.uf || 'BR'}`
        });
        return res.status(200).json({ success: true, savedId });
      }
      if (req.method === 'DELETE') {
        const id = String(req.query.id || req.body?.id || '');
        if (!id) return res.status(400).json({ error: 'id obrigatório' });
        nexus.deleteResearchItem(id);
        return res.status(200).json({ success: true, deleted: id });
      }
    }

    if (req.method === 'POST' && action === 'pncp_scan') {
      const { keyword = 'software', uf = '', modalidade = '6', pagina = 1 } = req.body || {};
      const modCode = ['4', '6', '8'].includes(String(modalidade)) ? String(modalidade) : '6';
      const pageNum = Math.max(1, Math.min(20, Number(pagina) || 1));
      const today = new Date();
      const start = new Date(today.getTime() - 14 * 86400000);
      const fmt = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, '');
      const url = `https://pncp.gov.br/api/consulta/v1/contratacoes/publicacao?dataInicial=${fmt(start)}&dataFinal=${fmt(today)}&codigoModalidadeContratacao=${modCode}&pagina=${pageNum}&tamanhoPagina=25${uf ? `&uf=${encodeURIComponent(uf)}` : ''}`;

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

    // 7. MARKETING AGENCY REAL (Posts persistidos + README no disco + publicação GitHub/Instagram/Webhook)
    if (action === 'marketing') {
      const proj = String(req.query.projectId || req.body?.projectId || 'v0id');
      const detectGitHubRepo = async (projectKey: string) => {
        try {
          const dir = await resolveProjectDir(projectKey);
          if (!dir || !fs.existsSync(dir)) return '';
          ensureGitInPath();
          const remote = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: dir, encoding: 'utf8', timeout: 4000, windowsHide: true }).trim();
          const m = remote.match(/github\.com[:/]([a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+?)(?:\.git)?$/i);
          return m ? m[1] : '';
        } catch {
          return '';
        }
      };

      if (req.method === 'GET') {
        const detectedRepo = await detectGitHubRepo(proj);
        return res.status(200).json({ success: true, posts: nexus.getMarketingPosts(proj, 80), detectedRepo });
      }
      if (req.method === 'POST') {
        const { mode = 'save_post', channel = 'github', title, content, postId, status, brief = '', repoSlug = '', tagName = '', imageUrl = '', webhookUrl = '' } = req.body || {};

        if (mode === 'update_status' && postId) {
          const updated = nexus.updateMarketingPostStatus(postId, status || 'ready');
          return res.status(200).json({ success: true, post: updated, posts: nexus.getMarketingPosts(proj, 80) });
        }

        if (mode === 'edit_post' && postId) {
          const updated = nexus.updateMarketingPost(postId, { channel, title, content, status });
          return res.status(200).json({ success: true, post: updated, posts: nexus.getMarketingPosts(proj, 80) });
        }

        // Grava README.md direto no projeto com snapshot de rollback e Security Guard
        if (mode === 'save_readme') {
          const md = String(content || '').trim();
          if (!md) return res.status(400).json({ error: 'Conteúdo do README vazio.' });
          const projDir = await resolveProjectDir(proj);
          if (!projDir || !fs.existsSync(projDir)) {
            return res.status(400).json({ error: `Projeto "${proj}" não possui pasta local vinculada para gravar README.md.` });
          }
          const readmePath = path.join(projDir, 'README.md');
          const access = checkFileAccess(readmePath, 'write');
          if (!access.allowed) {
            return res.status(403).json({ error: `Escrita bloqueada: ${access.reason}` });
          }
          const snapId = createSnapshot(readmePath);
          fs.writeFileSync(readmePath, md + '\n', 'utf8');
          return res.status(200).json({
            success: true,
            readmePath,
            snapshotId: snapId,
            message: `README.md gravado em ${readmePath} (snapshot ${snapId} criado para rollback).`
          });
        }

        // Publica Release real no GitHub API usando GITHUB_TOKEN
        if (mode === 'publish_github_release') {
          const token = process.env.GITHUB_TOKEN || '';
          if (!token) {
            return res.status(400).json({ error: 'Configure GITHUB_TOKEN nas credenciais acima antes de publicar uma Release.' });
          }
          const targetRepo = String(repoSlug || (await detectGitHubRepo(proj)) || '').trim();
          if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(targetRepo)) {
            return res.status(400).json({ error: 'Informe o repositório no formato owner/repo (ex: usuario/meu-app).' });
          }
          const tag = String(tagName || `v${new Date().toISOString().slice(0, 10).replace(/-/g, '.')}`).trim();
          const ghResp = await fetch(`https://api.github.com/repos/${targetRepo}/releases`, {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${token}`,
              'Accept': 'application/vnd.github+json',
              'Content-Type': 'application/json',
              'User-Agent': 'V0idOS-Marketing/1.0'
            },
            body: JSON.stringify({
              tag_name: tag,
              name: title || tag,
              body: content || '',
              draft: false,
              prerelease: false
            }),
            signal: AbortSignal.timeout(15000)
          });
          const ghJson = await ghResp.json().catch(() => ({})) as any;
          if (!ghResp.ok) {
            return res.status(ghResp.status).json({ error: `GitHub API (${ghResp.status}): ${ghJson.message || 'Falha ao criar Release.'}` });
          }
          if (postId) nexus.updateMarketingPostStatus(postId, 'published');
          nexus.logSecurityEvent({ projectId: proj, severity: 'info', category: 'MARKETING_PUBLISH', detail: `GitHub Release ${tag} publicada em ${targetRepo}`, actionTaken: 'published' });
          return res.status(200).json({
            success: true,
            url: ghJson.html_url,
            posts: nexus.getMarketingPosts(proj, 80),
            message: `Release "${tag}" publicada no GitHub (${ghJson.html_url})!`
          });
        }

        // Publica post real na Instagram Graph API v21.0 (requer imageUrl pública HTTPS + IG account/token)
        if (mode === 'publish_instagram') {
          const igId = process.env.INSTAGRAM_ACCOUNT_ID || '';
          const igToken = process.env.INSTAGRAM_ACCESS_TOKEN || '';
          if (!igId || !igToken) {
            return res.status(400).json({ error: 'Configure INSTAGRAM_ACCOUNT_ID e INSTAGRAM_ACCESS_TOKEN antes de publicar no Instagram.' });
          }
          const cleanImg = String(imageUrl || '').trim();
          if (!/^https:\/\//i.test(cleanImg)) {
            return res.status(400).json({ error: 'A Instagram Graph API exige uma URL HTTPS pública de imagem (imageUrl) para publicar.' });
          }
          const urlCheck = validateOutboundUrl(cleanImg);
          if (!urlCheck.allowed) {
            return res.status(403).json({ error: `URL de imagem bloqueada: ${urlCheck.reason}` });
          }
          const createRes = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(igId)}/media`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ image_url: cleanImg, caption: `${title ? title + '\n\n' : ''}${content || ''}`.slice(0, 2200), access_token: igToken }),
            signal: AbortSignal.timeout(20000)
          });
          const createJson = await createRes.json().catch(() => ({})) as any;
          if (!createRes.ok || !createJson.id) {
            return res.status(400).json({ error: `Instagram API (container): ${createJson.error?.message || `HTTP ${createRes.status}`}` });
          }
          const pubRes = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(igId)}/media_publish`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ creation_id: createJson.id, access_token: igToken }),
            signal: AbortSignal.timeout(20000)
          });
          const pubJson = await pubRes.json().catch(() => ({})) as any;
          if (!pubRes.ok || !pubJson.id) {
            return res.status(400).json({ error: `Instagram API (publish): ${pubJson.error?.message || `HTTP ${pubRes.status}`}` });
          }
          if (postId) nexus.updateMarketingPostStatus(postId, 'published');
          nexus.logSecurityEvent({ projectId: proj, severity: 'info', category: 'MARKETING_PUBLISH', detail: `Post publicado no Instagram (media_id=${pubJson.id})`, actionTaken: 'published' });
          return res.status(200).json({
            success: true,
            mediaId: pubJson.id,
            posts: nexus.getMarketingPosts(proj, 80),
            message: `Post publicado no Instagram com sucesso (ID ${pubJson.id})!`
          });
        }

        // Publica em Webhook real (Discord, Slack, n8n, Make) com proteção SSRF
        if (mode === 'publish_webhook') {
          const targetUrl = String(webhookUrl || process.env.MARKETING_WEBHOOK_URL || '').trim();
          if (!targetUrl) {
            return res.status(400).json({ error: 'Configure MARKETING_WEBHOOK_URL (Discord/Slack/n8n/Make) ou informe a URL do webhook.' });
          }
          const urlCheck = validateOutboundUrl(targetUrl);
          if (!urlCheck.allowed) {
            return res.status(403).json({ error: `Webhook bloqueado pelo SSRF Guard: ${urlCheck.reason}` });
          }
          const formatted = `**${title || `Atualização ${proj}`}** (${channel})\n\n${content || ''}`.slice(0, 1950);
          const whResp = await fetch(targetUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'User-Agent': 'V0idOS-Marketing/1.0' },
            body: JSON.stringify({
              content: formatted, // Discord
              text: formatted,    // Slack
              title: title || '',
              body: content || '',
              channel,
              projectId: proj
            }),
            signal: AbortSignal.timeout(12000)
          });
          if (!whResp.ok) {
            const errTxt = (await whResp.text().catch(() => '')).slice(0, 200);
            return res.status(400).json({ error: `Webhook respondeu HTTP ${whResp.status}: ${errTxt}` });
          }
          if (postId) nexus.updateMarketingPostStatus(postId, 'published');
          nexus.logSecurityEvent({ projectId: proj, severity: 'info', category: 'MARKETING_PUBLISH', detail: `Post enviado para webhook (${new URL(targetUrl).hostname})`, actionTaken: 'published' });
          return res.status(200).json({
            success: true,
            posts: nexus.getMarketingPosts(proj, 80),
            message: 'Post publicado no Webhook com sucesso!'
          });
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
          const briefLine = String(brief || '').trim() ? `\nFoco / Briefing do usuário: ${String(brief).trim()}\n` : '';
          const { OmniRouter } = await getRouterModule();
          const router = new OmniRouter({ activeProject: proj });
          const prompt = mode === 'generate_readme'
            ? `Gere um README.md profissional, honesto e bem formatado em Markdown (com badges Shields.io, resumo, arquitetura e como executar) baseado APENAS nos arquivos reais abaixo:${briefLine}\n${context}`
            : `Crie um post curto, envolvente e autêntico para ${channel} divulgando o projeto abaixo (com base apenas nos fatos reais dos arquivos):${briefLine}\n${context}`;
          const r = await router.route(prompt, { fastResponse: true });
          const generatedText = r.text || '';
          let savedPost = null;
          if (mode === 'generate_post') {
            savedPost = nexus.addMarketingPost({
              project_id: proj,
              channel,
              title: title || (brief ? `${brief.slice(0, 48)} (${channel})` : `Post ${channel} — ${proj}`),
              content: generatedText,
              status: 'draft'
            });
          }
          return res.status(200).json({
            success: true,
            markdown: generatedText,
            post: savedPost,
            provider: r.providerUsed,
            posts: nexus.getMarketingPosts(proj, 80)
          });
        }
        if (!title || !content) return res.status(400).json({ error: 'title e content obrigatórios' });
        const post = nexus.addMarketingPost({ project_id: proj, channel, title, content, status: status || 'draft' });
        return res.status(201).json({ success: true, post, posts: nexus.getMarketingPosts(proj, 80) });
      }
      if (req.method === 'DELETE') {
        const id = req.query.id || req.body?.id;
        if (!id) return res.status(400).json({ error: 'id obrigatório' });
        nexus.deleteMarketingPost(id);
        return res.status(200).json({ success: true, posts: nexus.getMarketingPosts(proj, 80) });
      }
    }

    // 8. AÇÕES GIT (REPOSITORY HUB — branches, pull, stash, remotes, IA commit + sem shell injection)
    if (req.method === 'POST' && action === 'git') {
      const { gitCmd, projectId, message, branch } = req.body || {};
      const cleanProj = String(projectId || 'global').toLowerCase().trim();
      if (cleanProj === 'global' || cleanProj === 'geral') {
        return res.status(400).json({ success: false, output: 'Modo Geral não possui repositório Git. Selecione um projeto ou vincule uma pasta local.' });
      }
      const targetDir = await resolveProjectDir(cleanProj);
      if (!targetDir || !fs.existsSync(targetDir)) {
        return res.status(404).json({ success: false, output: `Pasta do projeto "${cleanProj}" não encontrada no disco.` });
      }

      ensureGitInPath();
      const safeBranchName = (raw: any) => {
        const s = String(raw || '').trim();
        return /^[a-zA-Z0-9][a-zA-Z0-9._\/-]{0,79}$/.test(s) && !s.includes('..') ? s : null;
      };

      try {
        let output = '';
        let extra: Record<string, any> = {};

        if (gitCmd === 'status') {
          output = execFileSync('git', ['status', '--short', '--branch'], { cwd: targetDir, encoding: 'utf8', timeout: 15000, windowsHide: true });
        } else if (gitCmd === 'diff') {
          output = execFileSync('git', ['diff', '-U3'], { cwd: targetDir, encoding: 'utf8', timeout: 15000, windowsHide: true });
        } else if (gitCmd === 'log') {
          output = execFileSync('git', ['log', '-n', '20', '--oneline', '--decorate'], { cwd: targetDir, encoding: 'utf8', timeout: 15000, windowsHide: true });
        } else if (gitCmd === 'branches') {
          const raw = execFileSync('git', ['branch', '--no-color'], { cwd: targetDir, encoding: 'utf8', timeout: 10000, windowsHide: true });
          const list = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
          const currentBranch = (list.find(l => l.startsWith('* ')) || '').replace(/^\*\s*/, '');
          const branches = list.map(l => l.replace(/^\*\s*/, ''));
          output = raw;
          extra = { currentBranch, branches };
        } else if (gitCmd === 'checkout') {
          const targetBranch = safeBranchName(branch);
          if (!targetBranch) return res.status(400).json({ success: false, output: 'Nome de branch inválido.' });
          output = execFileSync('git', ['checkout', targetBranch], { cwd: targetDir, encoding: 'utf8', timeout: 15000, windowsHide: true });
        } else if (gitCmd === 'create_branch') {
          const targetBranch = safeBranchName(branch);
          if (!targetBranch) return res.status(400).json({ success: false, output: 'Nome de branch inválido (use letras, números, -, _, /).' });
          output = execFileSync('git', ['checkout', '-b', targetBranch], { cwd: targetDir, encoding: 'utf8', timeout: 15000, windowsHide: true });
        } else if (gitCmd === 'pull') {
          output = execFileSync('git', ['pull'], { cwd: targetDir, encoding: 'utf8', timeout: 30000, windowsHide: true });
        } else if (gitCmd === 'stash') {
          output = execFileSync('git', ['stash', 'push', '-m', String(message || 'v0id-stash').slice(0, 80)], { cwd: targetDir, encoding: 'utf8', timeout: 15000, windowsHide: true });
        } else if (gitCmd === 'stash_pop') {
          output = execFileSync('git', ['stash', 'pop'], { cwd: targetDir, encoding: 'utf8', timeout: 15000, windowsHide: true });
        } else if (gitCmd === 'remotes') {
          output = execFileSync('git', ['remote', '-v'], { cwd: targetDir, encoding: 'utf8', timeout: 10000, windowsHide: true });
        } else if (gitCmd === 'init') {
          output = execFileSync('git', ['init'], { cwd: targetDir, encoding: 'utf8', timeout: 15000, windowsHide: true });
        } else if (gitCmd === 'suggest_commit') {
          const st = execFileSync('git', ['status', '--short'], { cwd: targetDir, encoding: 'utf8', timeout: 10000, windowsHide: true }).trim();
          const df = execFileSync('git', ['diff', '--stat'], { cwd: targetDir, encoding: 'utf8', timeout: 10000, windowsHide: true }).trim();
          if (!st) {
            return res.status(200).json({ success: false, output: 'Nenhuma alteração pendente no Git para gerar mensagem de commit.', cwd: targetDir });
          }
          const { OmniRouter } = await getRouterModule();
          const router = new OmniRouter({ activeProject: cleanProj });
          const r = await router.route(
            `Gere APENAS uma linha de Conventional Commit em inglês (ex: feat(ui): add branch switcher) sem aspas e sem crases baseada neste git status/diff:\n\nSTATUS:\n${st.slice(0, 2000)}\n\nDIFF STAT:\n${df.slice(0, 2000)}`,
            { fastResponse: true }
          );
          const suggested = String(r.text || '').split(/\r?\n/)[0].replace(/^[`"' ]+|[`"' ]+$/g, '').slice(0, 110);
          return res.status(200).json({ success: true, suggested, output: `Sugestão IA (${r.providerUsed || 'OmniRoute'}): ${suggested}`, cwd: targetDir });
        } else if (gitCmd === 'commit') {
          const commitMessage = String(message || '').trim() || 'V0id auto-sync checkpoint';
          execFileSync('git', ['add', '-A'], { cwd: targetDir, encoding: 'utf8', timeout: 20000, windowsHide: true });
          output = execFileSync('git', ['commit', '-m', commitMessage], { cwd: targetDir, encoding: 'utf8', timeout: 20000, windowsHide: true });
        } else if (gitCmd === 'push') {
          output = execFileSync('git', ['push'], { cwd: targetDir, encoding: 'utf8', timeout: 30000, windowsHide: true });
        } else {
          return res.status(400).json({ success: false, output: `Comando Git não suportado: ${gitCmd}` });
        }
        return res.status(200).json({ success: true, output: output.trim() || 'Comando Git executado sem saída.', cwd: targetDir, ...extra });
      } catch (err: any) {
        const combined = [err.stdout, err.stderr, err.message].filter(Boolean).join('\n').trim();
        return res.status(200).json({ success: false, output: combined || 'Erro ao executar Git.', cwd: targetDir });
      }
    }

    // 8B. CORE SOUL HELPERS (limpar hibernações 429, ping OmniRoute, remover GOLD)
    if (req.method === 'POST' && action === 'clear_hibernations') {
      nexus.clearHibernations();
      return res.status(200).json({ success: true, message: 'Hibernações de provedores (429) limpas com sucesso.' });
    }

    if (req.method === 'POST' && action === 'unmark_gold') {
      const id = Number(req.body?.id || 0);
      if (!id) return res.status(400).json({ error: 'id obrigatório' });
      nexus.unmarkGoldMessage(id);
      return res.status(200).json({ success: true, goldMessages: nexus.getGoldMessages(20) });
    }

    if (req.method === 'POST' && action === 'test_router') {
      const started = Date.now();
      const { OmniRouter } = await getRouterModule();
      const router = new OmniRouter({ activeProject: 'v0id' });
      const r = await router.route('Responda apenas: OK', { fastResponse: true });
      return res.status(200).json({
        success: true,
        provider: r.providerUsed || 'OmniRoute',
        model: r.model || '',
        latencyMs: Date.now() - started,
        reply: String(r.text || '').slice(0, 120)
      });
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
