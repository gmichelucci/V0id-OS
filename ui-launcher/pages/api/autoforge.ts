import type { NextApiRequest, NextApiResponse } from 'next';
import { getNexus, seedDefaultPluginsIfEmpty } from '../../lib/v0idServer';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const nexus = await getNexus();
    const action = String((req.method === 'POST' ? req.body?.action : req.query.action) || 'list');

    // GET / list: Retorna descobertas persistidas + plugins instalados reais
    if (req.method === 'GET' || action === 'list') {
      const plugins = await seedDefaultPluginsIfEmpty(nexus);
      const installedIds = new Set(plugins.map((p: any) => p.id));
      const items = nexus.getResearchItemsByTag('autoforge', 80)
        .map((r: any) => {
          let meta: any = {};
          try { meta = JSON.parse(r.summary || '{}'); } catch { meta = { desc: r.summary }; }
          const slug = r.id;
          return {
            id: slug,
            name: r.title,
            sourceType: meta.sourceType || (r.source?.toLowerCase().includes('hugging') ? 'hf' : 'github'),
            source: r.source,
            url: r.url,
            score: meta.score || 85,
            stars: meta.stars || 0,
            desc: meta.desc || r.summary || '',
            reportSummary: meta.reportSummary || meta.desc || '',
            status: installedIds.has(slug) ? 'INSTALADO' : 'PENDENTE'
          };
        });
      return res.status(200).json({ success: true, tools: items, installedCount: plugins.length });
    }

    // POST scan: Busca REAL na API pública do GitHub e Hugging Face
    if (req.method === 'POST' && action === 'scan') {
      const query = String(req.body?.query || 'ai coding agent mcp local llm').trim();
      const qEnc = encodeURIComponent(query);
      const plugins = await seedDefaultPluginsIfEmpty(nexus);
      const installedIds = new Set(plugins.map((p: any) => p.id));

      const [ghRes, hfRes] = await Promise.allSettled([
        fetch(`https://api.github.com/search/repositories?q=${qEnc}&sort=stars&order=desc&per_page=6`, {
          headers: { 'User-Agent': 'V0idOS-AutoForge/1.0', 'Accept': 'application/vnd.github+json' },
          signal: AbortSignal.timeout(10000)
        }).then(r => r.ok ? r.json() : { items: [] }),
        fetch(`https://huggingface.co/api/models?search=${qEnc}&sort=downloads&direction=-1&limit=4`, {
          headers: { 'User-Agent': 'V0idOS-AutoForge/1.0' },
          signal: AbortSignal.timeout(10000)
        }).then(r => r.ok ? r.json() : [])
      ]);

      const discovered: any[] = [];

      if (ghRes.status === 'fulfilled' && Array.isArray((ghRes.value as any)?.items)) {
        for (const repo of (ghRes.value as any).items) {
          const slug = `gh_${String(repo.full_name || repo.id).toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
          const stars = Number(repo.stargazers_count || 0);
          const score = Math.min(99, 65 + Math.round(Math.log10(stars + 10) * 8));
          const desc = repo.description || 'Repositório open-source encontrado no GitHub.';
          const item = {
            id: slug,
            name: repo.full_name,
            sourceType: 'github',
            source: `GitHub ★${stars.toLocaleString('pt-BR')} (${repo.language || 'Multi'})`,
            url: repo.html_url,
            stars,
            score,
            desc,
            reportSummary: `Repositório: ${repo.full_name}\nLinguagem: ${repo.language || 'N/A'}\nStars: ${stars} | Forks: ${repo.forks_count || 0}\nLicença: ${repo.license?.spdx_id || 'Verificar'}\nAtualizado em: ${repo.updated_at || '?'}\n\n${desc}`,
            status: installedIds.has(slug) ? 'INSTALADO' : 'PENDENTE'
          };
          discovered.push(item);
          nexus.upsertResearchItem({
            id: slug,
            project_id: 'global',
            source: item.source,
            title: item.name,
            summary: JSON.stringify(item),
            url: item.url,
            tags: `autoforge,github,${query}`
          });
        }
      }

      if (hfRes.status === 'fulfilled' && Array.isArray(hfRes.value)) {
        for (const model of hfRes.value as any[]) {
          const modelId = model.id || model.modelId;
          if (!modelId) continue;
          const slug = `hf_${String(modelId).toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
          const downloads = Number(model.downloads || 0);
          const score = Math.min(98, 65 + Math.round(Math.log10(downloads + 10) * 6));
          const tags = Array.isArray(model.tags) ? model.tags.slice(0, 6).join(', ') : '';
          const item = {
            id: slug,
            name: modelId,
            sourceType: 'hf',
            source: `Hugging Face (${downloads.toLocaleString('pt-BR')} downloads)`,
            url: `https://huggingface.co/${modelId}`,
            stars: Number(model.likes || 0),
            score,
            desc: `Modelo aberto (${model.pipeline_tag || 'general'}). Tags: ${tags || 'n/a'}`,
            reportSummary: `Modelo Hugging Face: ${modelId}\nPipeline: ${model.pipeline_tag || 'N/A'}\nDownloads (30d): ${downloads}\nLikes: ${model.likes || 0}\nTags: ${tags}`,
            status: installedIds.has(slug) ? 'INSTALADO' : 'PENDENTE'
          };
          discovered.push(item);
          nexus.upsertResearchItem({
            id: slug,
            project_id: 'global',
            source: item.source,
            title: item.name,
            summary: JSON.stringify(item),
            url: item.url,
            tags: `autoforge,hf,${query}`
          });
        }
      }

      return res.status(200).json({
        success: true,
        query,
        tools: discovered,
        message: discovered.length > 0
          ? `Varredura real concluída: ${discovered.length} ferramenta(s)/modelo(s) encontrados para "${query}".`
          : `Nenhum resultado retornado para "${query}" (verifique conexão ou tente outro termo).`
      });
    }

    // POST analyze_repo: Analisa URL de repositório GitHub de verdade (API + README)
    if (req.method === 'POST' && action === 'analyze_repo') {
      const rawUrl = String(req.body?.repoUrl || '').trim();
      const match = rawUrl.match(/github\.com\/([^\/\s]+)\/([^\/\s#?]+)/i);
      if (!match) {
        return res.status(400).json({ error: 'Informe uma URL válida do GitHub (ex: https://github.com/owner/repo).' });
      }
      const owner = match[1];
      const repo = match[2].replace(/\.git$/, '');
      const metaRes = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
        headers: { 'User-Agent': 'V0idOS-AutoForge/1.0' },
        signal: AbortSignal.timeout(10000)
      });
      if (!metaRes.ok) {
        return res.status(metaRes.status).json({ error: `GitHub API retornou HTTP ${metaRes.status} para ${owner}/${repo}` });
      }
      const meta = await metaRes.json() as any;
      let readmePreview = '';
      try {
        const rm = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/${meta.default_branch || 'main'}/README.md`, {
          signal: AbortSignal.timeout(8000)
        });
        if (rm.ok) readmePreview = (await rm.text()).slice(0, 1800);
      } catch {}

      const slug = `rea_${owner}_${repo}`.toLowerCase().replace(/[^a-z0-9]+/g, '_');
      const item = {
        id: slug,
        name: `${owner}/${repo}`,
        sourceType: 'rea',
        source: `GitHub Analisado ★${meta.stargazers_count || 0} (${meta.language || 'N/A'})`,
        url: meta.html_url,
        stars: Number(meta.stargazers_count || 0),
        score: Math.min(99, 70 + Math.round(Math.log10((meta.stargazers_count || 0) + 10) * 7)),
        desc: meta.description || 'Repositório analisado via GitHub API.',
        reportSummary: `Análise real de ${owner}/${repo}\nLicença: ${meta.license?.spdx_id || 'Não declarada'}\nStars: ${meta.stargazers_count} | Issues abertas: ${meta.open_issues_count}\n\n--- README (trecho) ---\n${readmePreview || '(README não disponível)'}`,
        status: 'PENDENTE'
      };
      nexus.upsertResearchItem({
        id: slug,
        project_id: 'global',
        source: item.source,
        title: item.name,
        summary: JSON.stringify(item),
        url: item.url,
        tags: 'autoforge,rea'
      });

      return res.status(200).json({ success: true, tool: item });
    }

    // POST install: Registra a ferramenta de verdade na tabela plugins_registry do SQLite!
    if (req.method === 'POST' && action === 'install') {
      const { tool } = req.body || {};
      if (!tool || !tool.id || !tool.name) return res.status(400).json({ error: 'Dados da ferramenta ausentes.' });
      const plugin = nexus.upsertPlugin({
        id: tool.id,
        name: tool.name,
        description: tool.desc || '',
        category: tool.sourceType || 'autoforge',
        source_url: tool.url || '',
        config_json: JSON.stringify({ source: tool.source, stars: tool.stars || 0 }),
        enabled: 1,
        installed: 1
      });
      nexus.logSecurityEvent({
        projectId: 'v0id',
        severity: 'info',
        category: 'PLUGIN_INSTALL',
        detail: `Plugin registrado via Auto-Forge: ${tool.name} (${tool.url || tool.id})`,
        actionTaken: 'installed'
      });
      return res.status(200).json({ success: true, plugin, message: `${tool.name} registrado no catálogo real de Plugins do V0id.` });
    }

    // POST discard: Remove descoberta do SQLite
    if (req.method === 'POST' && action === 'discard') {
      const { id } = req.body || {};
      if (id) nexus.deleteResearchItem(String(id));
      return res.status(200).json({ success: true, deleted: id });
    }

    return res.status(400).json({ error: 'Ação não suportada' });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
}
