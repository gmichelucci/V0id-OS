// =========================================================================
// V0id OS — Headless Daily Automation Routine (04:00 Windows Task Scheduler)
// 1. Auto-Forge: varre repositorios virais (GitHub + Hugging Face) nos topicos configurados
// 2. Research: coleta inteligencia real (HN, GitHub, StackOverflow) e sintetiza briefing diario
// 3. Ciberseguranca & Saude: SAST (18 regras), postura, npm audit, testes unitarios e tsc
// 4. Auto-Melhora Real (Gate Obrigatorio): gera patches cirurgicos, passa pelo Security Scan
//    do V0id e enfileira em improvement_proposals aguardando autorizacao explicita do usuario.
//    NUNCA aplica codigo nem faz git push sem aprovacao humana + aprovacao no Security Scan.
// =========================================================================

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';

import { loadEnv } from './01_core_security/omni-router/env_loader.js';
import { OmniRouter } from './01_core_security/omni-router/index.js';
import { nexus } from './03_chat_projects_nexus/nexus-db/nexus.js';
import {
  analyzeCommand,
  redactSecrets,
  scanUntrustedContent,
  validateOutboundUrl
} from './01_core_security/security-guard/guard.js';
import {
  evaluateProposalSecurity,
  evaluateSecurityPosture,
  runNpmAudit,
  runStaticSecurityAudit
} from './01_core_security/security-guard/scanner.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const V0ID_ROOT = __dirname;
const PID_FILE = path.join(V0ID_ROOT, 'v0id_daily.pid');
const LOG_FILE = path.join(V0ID_ROOT, 'daily_runner.log');
const EVOLUTION_LOG = path.join(V0ID_ROOT, 'EVOLUTION_LOG.md');

const args = process.argv.slice(2);
const triggerArg = args.find(a => a.startsWith('--trigger='))?.split('=')[1] || 'scheduled';
const skipLlm = args.includes('--no-llm');

function logLine(msg) {
  const line = `[${new Date().toISOString()}] ${redactSecrets(String(msg || ''), process.env)}`;
  console.log(line);
  if (process.env.V0ID_DAILY_STDOUT_REDIRECTED !== '1') {
    try { fs.appendFileSync(LOG_FILE, `${line}\n`, 'utf8'); } catch {}
  }
}

function acquireLock() {
  if (fs.existsSync(PID_FILE)) {
    try {
      const oldPid = parseInt(fs.readFileSync(PID_FILE, 'utf8').trim(), 10);
      if (oldPid && oldPid !== process.pid) {
        process.kill(oldPid, 0);
        console.log(`[DAILY] Outra instancia ja esta em execucao (PID ${oldPid}). Abortando duplicata.`);
        process.exit(0);
      }
    } catch {
      // Processo anterior ja encerrou; segue normalmente
    }
  }
  fs.writeFileSync(PID_FILE, String(process.pid), 'utf8');
}

function releaseLock() {
  try {
    if (fs.existsSync(PID_FILE) && fs.readFileSync(PID_FILE, 'utf8').trim() === String(process.pid)) {
      fs.unlinkSync(PID_FILE);
    }
  } catch {}
}

async function safeJsonFetch(url, headers = {}, timeoutMs = 12000) {
  const verdict = await validateOutboundUrl(url, { allowLocalhost: false });
  if (!verdict.allowed) {
    nexus.logSecurityEvent({
      projectId: 'v0id',
      severity: 'warn',
      category: 'DAILY_SSRF_BLOCK',
      detail: `URL bloqueada na rotina diaria: ${url} (${verdict.reason})`,
      actionTaken: 'blocked'
    });
    return null;
  }
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'V0idOS-DailyRoutine/2.0', ...headers },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!res.ok) return null;
    const finalCheck = await validateOutboundUrl(res.url || url, { allowLocalhost: false });
    if (!finalCheck.allowed) return null;
    return await res.json();
  } catch {
    return null;
  }
}

function buildUnifiedDiff(relFile, searchBlock, replaceBlock) {
  const oldLines = String(searchBlock || '').split(/\r?\n/).map(l => `- ${l}`);
  const newLines = String(replaceBlock || '').split(/\r?\n/).map(l => `+ ${l}`);
  return `--- a/${relFile}\n+++ b/${relFile}\n@@ proposta cirurgica @@\n${oldLines.join('\n')}\n${newLines.join('\n')}`;
}

function checkJsSyntaxInTemp(relFile, patchedContent) {
  const ext = path.extname(relFile).toLowerCase();
  if (ext !== '.js' && ext !== '.mjs' && ext !== '.cjs') return { ok: true };
  const tmpFile = path.join(os.tmpdir(), `v0id_prop_check_${Date.now()}${ext}`);
  try {
    fs.writeFileSync(tmpFile, patchedContent, 'utf8');
    const res = spawnSync(process.execPath, ['--check', tmpFile], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15000
    });
    if (res.status !== 0) {
      return { ok: false, error: (res.stderr || res.stdout || 'Erro de sintaxe JS').slice(0, 400) };
    }
    return { ok: true };
  } finally {
    try { fs.unlinkSync(tmpFile); } catch {}
  }
}

// =========================================================================
// FASE 1: AUTO-FORGE — VARREDURA REAL DE REPOS VIRAIS & TOPICOS
// =========================================================================
async function runDailyAutoForge(config) {
  logLine('🔍 [FASE 1/5] Auto-Forge: varrendo repositorios virais (GitHub + Hugging Face)...');
  const ghHeaders = { Accept: 'application/vnd.github+json' };
  if (process.env.GITHUB_TOKEN) {
    ghHeaders.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  const thirtyDaysAgo = new Date(Date.now() - 30 * 86400 * 1000).toISOString().slice(0, 10);
  const queries = [
    { label: 'viral-trending', q: `created:>${thirtyDaysAgo} stars:>80` },
    ...config.topics.slice(0, 6).map((t, idx) => ({ label: `topic-${idx + 1}`, q: t }))
  ];

  const discovered = [];
  const seen = new Set();

  for (const item of queries) {
    const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(item.q)}&sort=stars&order=desc&per_page=4`;
    const data = await safeJsonFetch(url, ghHeaders, 12000);
    const repos = Array.isArray(data?.items) ? data.items : [];
    for (const repo of repos) {
      if (!repo?.full_name || seen.has(repo.full_name)) continue;
      seen.add(repo.full_name);

      const rawDesc = String(repo.description || 'Repositorio open-source em destaque no GitHub.');
      const inj = scanUntrustedContent(`${repo.full_name}\n${rawDesc}`, repo.html_url || 'github');
      if (inj.suspicious) {
        nexus.logSecurityEvent({
          projectId: 'v0id',
          severity: 'warn',
          category: 'PROMPT_INJECTION_REPO',
          detail: `Descricao suspeita isolada em ${repo.full_name}: ${inj.detections.join(', ')}`,
          actionTaken: 'quarantined'
        });
      }

      const stars = Number(repo.stargazers_count || 0);
      const score = Math.min(99, 65 + Math.round(Math.log10(stars + 10) * 8));
      const slug = `gh_${String(repo.full_name).toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
      const safeDesc = inj.suspicious ? `[Conteudo sinalizado pelo guard] ${rawDesc.slice(0, 180)}` : rawDesc;

      const entry = {
        id: slug,
        name: repo.full_name,
        sourceType: 'github',
        source: `GitHub ★${stars.toLocaleString('pt-BR')} (${repo.language || 'Multi'})`,
        url: repo.html_url,
        stars,
        score,
        desc: safeDesc,
        reportSummary: `Descoberto na rotina diaria (${item.q})\nRepositorio: ${repo.full_name}\nLinguagem: ${repo.language || 'N/A'}\nStars: ${stars} | Forks: ${repo.forks_count || 0}\nLicenca: ${repo.license?.spdx_id || 'Verificar'}\nAtualizado em: ${repo.updated_at || '?'}\n\n${safeDesc}`
      };

      nexus.upsertResearchItem({
        id: slug,
        project_id: 'global',
        source: entry.source,
        title: entry.name,
        summary: JSON.stringify(entry),
        url: entry.url,
        tags: `autoforge,daily,github,${item.label}`
      });
      discovered.push(entry);
    }
    // Pausa curta para respeitar rate limit da API publica do GitHub
    await new Promise(r => setTimeout(r, 450));
  }

  // Hugging Face trending models (agentes / coding / qwen / seguranca)
  const hfUrls = [
    'https://huggingface.co/api/models?search=qwen%20coder&sort=downloads&direction=-1&limit=3',
    'https://huggingface.co/api/models?search=agent%20security&sort=downloads&direction=-1&limit=3'
  ];
  for (const hfUrl of hfUrls) {
    const models = await safeJsonFetch(hfUrl, {}, 10000);
    if (!Array.isArray(models)) continue;
    for (const model of models) {
      const modelId = model.id || model.modelId;
      if (!modelId || seen.has(modelId)) continue;
      seen.add(modelId);
      const downloads = Number(model.downloads || 0);
      const score = Math.min(98, 65 + Math.round(Math.log10(downloads + 10) * 6));
      const slug = `hf_${String(modelId).toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
      const tags = Array.isArray(model.tags) ? model.tags.slice(0, 6).join(', ') : '';
      const entry = {
        id: slug,
        name: modelId,
        sourceType: 'hf',
        source: `Hugging Face (${downloads.toLocaleString('pt-BR')} downloads)`,
        url: `https://huggingface.co/${modelId}`,
        stars: Number(model.likes || 0),
        score,
        desc: `Modelo aberto (${model.pipeline_tag || 'general'}). Tags: ${tags || 'n/a'}`,
        reportSummary: `Modelo Hugging Face (Rotina Diaria): ${modelId}\nPipeline: ${model.pipeline_tag || 'N/A'}\nDownloads (30d): ${downloads}\nLikes: ${model.likes || 0}\nTags: ${tags}`
      };
      nexus.upsertResearchItem({
        id: slug,
        project_id: 'global',
        source: entry.source,
        title: entry.name,
        summary: JSON.stringify(entry),
        url: entry.url,
        tags: 'autoforge,daily,hf'
      });
      discovered.push(entry);
    }
  }

  logLine(`✅ [FASE 1/5] Auto-Forge concluido: ${discovered.length} repositorio(s)/modelo(s) sincronizados no SQLite.`);
  return discovered;
}

// =========================================================================
// FASE 2: RESEARCH — COLETA DIARIA (HN + GITHUB + SINTESE IA ISOLADA)
// =========================================================================
async function runDailyResearch(config, discoveredRepos, router) {
  logLine('🔬 [FASE 2/5] Research: coletando noticias tecnicas (HN Algolia + Topicos)...');
  const today = new Date().toISOString().slice(0, 10);
  const hnTopics = [
    'reverse engineering',
    'cybersecurity vulnerability',
    'AI agent MCP',
    'automation local LLM'
  ];

  const stories = [];
  const seenIds = new Set();

  for (const q of hnTopics) {
    const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(q)}&tags=story&numericFilters=points>25&hitsPerPage=4`;
    const data = await safeJsonFetch(url, {}, 10000);
    const hits = Array.isArray(data?.hits) ? data.hits : [];
    for (const hit of hits) {
      if (!hit?.objectID || seenIds.has(hit.objectID)) continue;
      seenIds.add(hit.objectID);
      const title = String(hit.title || '').trim();
      const storyUrl = hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`;
      if (!title) continue;
      stories.push({
        id: `hn_${hit.objectID}`,
        topic: q,
        title,
        points: hit.points || 0,
        comments: hit.num_comments || 0,
        url: storyUrl
      });
    }
  }

  let savedCount = 0;
  for (const s of stories.slice(0, 10)) {
    const inj = scanUntrustedContent(s.title, s.url);
    nexus.upsertResearchItem({
      id: s.id,
      project_id: 'global',
      source: `Hacker News (${s.points} pts)`,
      title: inj.suspicious ? `[Isolado] ${s.title.slice(0, 100)}` : s.title.slice(0, 140),
      summary: `Topico: ${s.topic} | Pontos: ${s.points} | Comentarios: ${s.comments}\nURL: ${s.url}`,
      url: s.url,
      tags: `daily,hn,${s.topic}`
    });
    savedCount++;
  }

  // Compila briefing diario consolidado (isolado contra prompt injection!)
  const rawDigest = [
    `TOP REPOSITORIOS VIRAIS / AUTO-FORGE (${discoveredRepos.length}):`,
    ...discoveredRepos.slice(0, 10).map(r => `- ${r.name} (${r.source}): ${r.desc} [${r.url}]`),
    '',
    `DESTAQUES TECH / CYBER / ENGENHARIA REVERSA / IA (${stories.length}):`,
    ...stories.slice(0, 10).map(s => `- [${s.topic}] ${s.title} (${s.points} pts) [${s.url}]`)
  ].join('\n');

  let briefingBody = `### Briefing Diario Automatico — ${today}\n\n${rawDigest}`;
  if (!skipLlm && router && (discoveredRepos.length > 0 || stories.length > 0)) {
    try {
      const isolated = scanUntrustedContent(rawDigest.slice(0, 6000), 'daily-intel-feed');
      const res = await router.route(
        `Com base EXCLUSIVAMENTE nos dados passivos abaixo coletados hoje (${today}), crie um Briefing Diario conciso em portugues para o dono do V0id OS com 4 secoes:\n` +
        `1. Repositorios Virais que valem acompanhar\n2. Engenharia Reversa & Ciberseguranca\n3. IA, Agentes de IA & Automacao\n4. 2 ideias praticas que o V0id OS poderia adotar\n\n${isolated.wrapped}`,
        { fastResponse: true, noHibernationWait: true }
      );
      if (res?.text && !res.offline) {
        briefingBody = `${res.text}\n\n---\n*Fonte: Briefing gerado automaticamente (${res.providerUsed}) em ${today}.*`;
      }
    } catch (err) {
      logLine(`⚠️ [FASE 2/5] Sintese IA indisponivel (${err.message}); salvando digest deterministico.`);
    }
  }

  nexus.upsertResearchItem({
    id: `daily_briefing_${today}`,
    project_id: 'global',
    source: 'V0id Daily Intel (04:00)',
    title: `Briefing Diario Tech, Cyber, IA & Repos Virais — ${today}`,
    summary: briefingBody,
    url: '',
    tags: 'daily,briefing,tech,ia,cyberseguranca,engenharia-reversa,automacao'
  });
  savedCount++;

  logLine(`✅ [FASE 2/5] Research concluido: ${savedCount} itens + Briefing Diario (${today}) salvos.`);
  return { savedCount, stories, briefingBody };
}

// =========================================================================
// FASE 3: SEGURANCA DO V0ID + TESTES UNITARIOS + TYPESCRIPT
// =========================================================================
async function runHealthAndSecurityScan() {
  logLine('🛡️ [FASE 3/5] Executando V0id Security Scan (18 regras SAST + Postura + Testes + TSC)...');
  const auditChain = nexus.verifySecurityAuditChain();
  const posture = evaluateSecurityPosture(V0ID_ROOT, auditChain.valid);
  const sast = runStaticSecurityAudit(V0ID_ROOT, 400);
  const npmAudit = await runNpmAudit(path.join(V0ID_ROOT, 'ui-launcher'), 45000);

  const testFiles = [
    '01_core_security/security-guard/guard.test.js',
    '03_chat_projects_nexus/nexus-db/nexus.test.js',
    '01_core_security/omni-router/omni_router.test.js',
    '01_core_security/v0id-cli/agent.test.js',
    '04_studios_tools/game-studio/engine_runtime.test.js',
    '02_plugins_automations_rules/mcp-gateway/mcp_client.test.js'
  ];

  let testsPassed = 0;
  let testsFailed = 0;
  const failedDetails = [];

  for (const tf of testFiles) {
    const abs = path.join(V0ID_ROOT, tf);
    if (!fs.existsSync(abs)) continue;
    const r = spawnSync(process.execPath, [abs], {
      cwd: V0ID_ROOT,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 60000
    });
    if (r.status === 0) {
      testsPassed++;
    } else {
      testsFailed++;
      failedDetails.push(`${tf}: ${(r.stderr || r.stdout || 'falhou').slice(-300)}`);
    }
  }

  // TypeScript check no ui-launcher (executa tsc via node.exe diretamente, evitando EINVAL em .cmd no Node 22 Windows)
  const tscJs = path.join(V0ID_ROOT, 'ui-launcher', 'node_modules', 'typescript', 'bin', 'tsc');
  const tscRes = fs.existsSync(tscJs)
    ? spawnSync(process.execPath, [tscJs, '--noEmit'], {
        cwd: path.join(V0ID_ROOT, 'ui-launcher'),
        encoding: 'utf8',
        windowsHide: true,
        timeout: 60000
      })
    : { status: 0, stdout: '', stderr: '' };
  const tscOk = tscRes.status === 0;
  const tscErrors = tscOk ? '' : (tscRes.stdout || tscRes.stderr || '').slice(0, 1200);

  const critHigh = sast.findings.filter(f => f.severity === 'critical' || f.severity === 'high').length;
  nexus.logSecurityEvent({
    projectId: 'v0id',
    severity: critHigh > 0 || !auditChain.valid ? 'warn' : 'info',
    category: 'DAILY_SECURITY_SCAN',
    detail: `Scan diario 04:00: Postura ${posture.score}/100 | SAST ${sast.findings.length} achados (${critHigh} crit/high) | Testes ${testsPassed}/${testsPassed + testsFailed} | TSC ${tscOk ? 'OK' : 'ERRO'} | Chain ${auditChain.valid ? 'VALID' : 'BROKEN'}`,
    actionTaken: critHigh > 0 ? 'reported' : 'clean'
  });

  logLine(`✅ [FASE 3/5] Seguranca: ${posture.score}/100 | SAST: ${sast.findings.length} achados | Testes: ${testsPassed}/${testsPassed + testsFailed} | TSC: ${tscOk ? 'OK' : 'ERRO'}`);
  return {
    posture,
    auditChain,
    sast,
    npmAudit,
    testsPassed,
    testsFailed,
    failedDetails,
    tscOk,
    tscErrors
  };
}

// =========================================================================
// FASE 4: AUTO-MELHORA REAL COM GATE OBRIGATORIO DE SEGURANCA + APROVACAO
// =========================================================================
const ROTATING_CANDIDATE_FILES = [
  'ui-launcher/components/studios/AutoForgeView.tsx',
  'ui-launcher/components/studios/ResearchStudioView.tsx',
  'ui-launcher/components/studios/SecurityView.tsx',
  'ui-launcher/components/studios/CoreSoulView.tsx',
  'ui-launcher/components/studios/GlobalChatView.tsx',
  'ui-launcher/pages/api/autoforge.ts',
  'ui-launcher/pages/api/projects.ts',
  'ui-launcher/pages/api/system.ts',
  '01_core_security/v0id-cli/tools.js',
  '01_core_security/omni-router/router.js'
];

function selectCandidateTargets(health, maxTargets = 2, pendingFiles = new Set()) {
  const targets = [];
  const seen = new Set();

  // 1. Prioridade maxima: arquivos com achados reais no SAST
  for (const f of health.sast.findings) {
    const rel = String(f.file || '').replace(/\\/g, '/');
    if (!rel || seen.has(rel) || pendingFiles.has(rel)) continue;
    if (rel.startsWith('01_core_security/security-guard/') || rel === 'ui-launcher/middleware.ts') continue;
    const abs = path.join(V0ID_ROOT, rel);
    if (!fs.existsSync(abs)) continue;
    seen.add(rel);
    targets.push({
      file: rel,
      category: 'security',
      focus: `Corrigir achado SAST [${f.rule}] linha ${f.line}: ${f.desc} (${f.snippet})`
    });
    if (targets.length >= maxTargets) return targets;
  }

  // 2. Prioridade secundaria: rotacao deterministica pelo dia do ano sobre modulos reais do V0id
  const dayOfYear = Math.floor((Date.now() - new Date(new Date().getFullYear(), 0, 0).getTime()) / 86400000);
  for (let offset = 0; offset < ROTATING_CANDIDATE_FILES.length && targets.length < maxTargets; offset++) {
    const rel = ROTATING_CANDIDATE_FILES[(dayOfYear + offset) % ROTATING_CANDIDATE_FILES.length];
    if (seen.has(rel) || pendingFiles.has(rel)) continue;
    const abs = path.join(V0ID_ROOT, rel);
    if (!fs.existsSync(abs)) continue;
    seen.add(rel);
    targets.push({
      file: rel,
      category: 'improvement',
      focus: 'Encontrar 1 melhoria real, cirurgica e de alto valor (tratamento de erro/edge-case, resiliencia, acessibilidade, performance ou hardening defensivo sem adicionar bloat).'
    });
  }

  return targets;
}

async function runSelfImprovementProposals(runId, config, health, intel, router) {
  if (!config.autoSelfImprove) {
    logLine('⏭️ [FASE 4/5] Auto-melhora desativada nas configuracoes.');
    return { created: 0, blocked: 0 };
  }

  logLine('🧬 [FASE 4/5] Auto-Melhora: sintetizando melhorias reais + executando V0id Security Gate...');
  const maxProposals = Math.max(1, Math.min(5, Number(config.maxProposalsPerRun || 3)));
  const existingPending = nexus.getProposals(60).filter(p => p.status === 'PENDING_APPROVAL');
  const pendingFiles = new Set(existingPending.map(p => String(p.target_file || '').replace(/\\/g, '/')));
  const targets = selectCandidateTargets(health, maxProposals, pendingFiles);

  let created = 0;
  let blocked = 0;

  if (skipLlm || !router) {
    logLine('ℹ️ [FASE 4/5] Modo --no-llm ativo; pulando sintese por IA.');
    return { created, blocked };
  }

  for (const target of targets) {
    const absPath = path.join(V0ID_ROOT, target.file);
    let originalContent = '';
    try {
      originalContent = fs.readFileSync(absPath, 'utf8');
    } catch { continue; }

    // Evita exceder janela de contexto com arquivos gigantes
    if (originalContent.length > 36000) continue;

    const prompt = `Voce e o Engenheiro Senior de Auto-Melhora do V0id OS (estilo Ponytail: menor diff cirurgico que resolve um problema REAL, zero bloat).
Arquivo alvo: ${target.file}
Objetivo prioritario: ${target.focus}
Contexto de saude hoje: Postura=${health.posture.score}/100, SAST=${health.sast.findings.length} achados, TSC=${health.tscOk ? 'OK' : 'ERRO'}.

REGRAS ESTRITAS DE SEGURANCA:
- JAMAIS use execucao dinamica de codigo, shell: true, injecao de HTML sem sanitizacao, http:// externo, chaves hardcoded ou git push.
- JAMAIS remova validacoes ou guardrails de seguranca existentes.
- Se o arquivo ja estiver limpo e nao houver melhoria genuina e segura, responda {"skip": true, "reason": "..."}.

Codigo atual de ${target.file}:
\`\`\`
${originalContent}
\`\`\`

Responda EXCLUSIVAMENTE em JSON puro (sem markdown):
{
  "skip": false,
  "title": "Titulo curto e claro em portugues (max 80 chars)",
  "category": "security | reliability | ux | performance",
  "rationale": "Explicacao objetiva em 2 frases do problema real e do ganho concreto",
  "search_block": "trecho EXATO existente no arquivo (3 a 25 linhas, unico no arquivo)",
  "replace_block": "trecho substituto completo, pronto para compilar"
}`;

    try {
      const res = await router.route(prompt, {
        forceComplex: true,
        noHibernationWait: true,
        systemPrompt: 'Voce retorna APENAS JSON valido com patches cirurgicos, seguros e compilaveis.'
      });

      if (!res?.text || res.offline) continue;
      const cleaned = res.text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
      const match = cleaned.match(/\{[\s\S]*\}/);
      if (!match) continue;

      const parsed = JSON.parse(match[0]);
      if (parsed.skip) {
        logLine(`  ✨ [${target.file}] Nenhuma melhoria necessaria: ${parsed.reason || 'codigo limpo'}`);
        continue;
      }

      const searchBlock = String(parsed.search_block || '');
      const replaceBlock = String(parsed.replace_block || '');
      if (!searchBlock || !replaceBlock || searchBlock === replaceBlock) continue;

      // Garante ocorrencia unica exata no arquivo (nunca corrompe por match ambiguo)
      const firstIdx = originalContent.indexOf(searchBlock);
      if (firstIdx === -1 || originalContent.indexOf(searchBlock, firstIdx + 1) !== -1) {
        logLine(`  ⚠️ [${target.file}] Proposta descartada: search_block nao encontrado de forma unica.`);
        continue;
      }

      // Evita duplicar proposta identica ja pendente
      if (existingPending.some(p => p.target_file === target.file && p.search_block === searchBlock)) {
        logLine(`  ⏭️ [${target.file}] Proposta equivalente ja aguarda autorizacao.`);
        continue;
      }

      const patchedContent = originalContent.slice(0, firstIdx) + replaceBlock + originalContent.slice(firstIdx + searchBlock.length);

      // Pre-validacao sintatica em arquivo temporario (zero toque na arvore de trabalho!)
      const syntaxCheck = checkJsSyntaxInTemp(target.file, patchedContent);
      if (!syntaxCheck.ok) {
        logLine(`  ⚠️ [${target.file}] Proposta descartada por erro de sintaxe: ${syntaxCheck.error}`);
        continue;
      }

      // GATE OBRIGATORIO: V0id Security Scan na proposta ANTES de enfileirar!
      const secGate = evaluateProposalSecurity({
        v0idRoot: V0ID_ROOT,
        targetFile: target.file,
        originalContent,
        patchedContent,
        searchBlock,
        replaceBlock
      });

      const diffPreview = buildUnifiedDiff(target.file, searchBlock, replaceBlock);
      const saved = nexus.createProposal({
        run_id: runId,
        title: parsed.title || `Melhoria em ${path.basename(target.file)}`,
        category: parsed.category || target.category,
        rationale: parsed.rationale || target.focus,
        target_file: target.file,
        search_block: searchBlock,
        replace_block: replaceBlock,
        diff_preview: diffPreview,
        source_context: `Rotina Diaria (${triggerArg}) • ${target.focus}`,
        security_status: secGate.status,
        security_score: secGate.score,
        security_report_json: secGate
      });

      if (secGate.passed) {
        created++;
        existingPending.push(saved);
        logLine(`  🛡️✅ [PROPOSTA APROVADA NO SCAN ${secGate.score}/100] "${saved.title}" (${target.file}) — Aguardando autorizacao do usuario.`);
      } else {
        blocked++;
        nexus.logSecurityEvent({
          projectId: 'v0id',
          severity: 'warn',
          category: 'PROPOSAL_SECURITY_BLOCK',
          detail: `Proposta "${saved.title}" (${target.file}) BLOQUEADA pelo Security Scan: ${secGate.blockers.join(' | ')}`,
          actionTaken: 'blocked'
        });
        logLine(`  🚫 [BLOQUEADA PELO SECURITY SCAN] "${saved.title}" (${target.file}): ${secGate.blockers.join('; ')}`);
      }
    } catch (err) {
      logLine(`  ⚠️ [${target.file}] Falha ao sintetizar proposta: ${err.message}`);
    }
  }

  logLine(`✅ [FASE 4/5] Auto-Melhora finalizada: ${created} proposta(s) prontas p/ autorizacao, ${blocked} bloqueada(s) pelo Security Scan.`);
  return { created, blocked };
}

// =========================================================================
// FASE 5: EXECUTA FLUXOS AGENDADOS (cron_flows marcados como daily)
// =========================================================================
async function runScheduledFlows(router) {
  const flows = nexus.getCronFlows().filter(f => f.active && /^daily/i.test(String(f.schedule || '').trim()));
  if (flows.length === 0) return 0;

  logLine(`⚙️ [FASE 5/5] Executando ${flows.length} fluxo(s) diario(s) ativos do Nexus DB...`);
  let ran = 0;

  for (const flow of flows) {
    const cwd = nexus.getProjectRoot(flow.project_id) || V0ID_ROOT;
    try {
      if (flow.trigger_type === 'prompt') {
        if (!router || skipLlm) continue;
        const r = await router.route(flow.payload, { fastResponse: true, noHibernationWait: true });
        nexus.recordCronFlowRun(flow.id, 'ok', `[${r.providerUsed}] ${r.text}`);
        ran++;
      } else {
        const verdict = analyzeCommand(flow.payload, { selfPid: process.pid, parentPid: process.ppid });
        if (verdict.verdict === 'block' || verdict.verdict === 'approve') {
          nexus.logSecurityEvent({
            projectId: flow.project_id,
            severity: verdict.verdict === 'block' ? 'critical' : 'warn',
            category: verdict.ruleId || 'DAILY_FLOW_BLOCK',
            detail: `Fluxo diario "${flow.name}" bloqueado pelo Command Firewall (${verdict.verdict}): ${verdict.reason}`,
            actionTaken: 'blocked'
          });
          nexus.recordCronFlowRun(flow.id, 'blocked', `Bloqueado em rotina autonoma [${verdict.ruleId}]: ${verdict.reason}`);
          continue;
        }
        const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', flow.payload], {
          cwd,
          encoding: 'utf8',
          timeout: 30000,
          windowsHide: true
        });
        nexus.recordCronFlowRun(flow.id, 'ok', redactSecrets(out.trim() || 'Executado sem saida.', process.env));
        ran++;
      }
    } catch (err) {
      nexus.recordCronFlowRun(flow.id, 'error', redactSecrets(String(err.message || err), process.env));
    }
  }
  return ran;
}

// =========================================================================
// ORQUESTRADOR PRINCIPAL
// =========================================================================
async function main() {
  acquireLock();
  loadEnv();
  fs.writeFileSync(LOG_FILE, '', 'utf8');

  const runId = `daily_${Date.now()}`;
  const config = nexus.getDailyConfig();
  nexus.startDailyRun(runId, triggerArg);

  logLine(`🌑 ==================================================`);
  logLine(`🌑 V0ID OS — ROTINA DIARIA AUTOMATICA (${runId})`);
  logLine(`🌑 Gatilho: ${triggerArg} | Agendamento: ${config.scheduleTime} | Topicos: ${config.topics.length}`);
  logLine(`🌑 Politica: Busca & Scan AUTOMATICOS | Aplicacao SOMENTE com Autorizacao + V0id Security Scan`);
  logLine(`🌑 ==================================================`);

  const router = new OmniRouter({ activeProject: 'v0id', onStatus: (s) => logLine(`  [OmniRoute] ${s}`) });

  try {
    const discoveredRepos = await runDailyAutoForge(config);
    const research = await runDailyResearch(config, discoveredRepos, router);
    const health = await runHealthAndSecurityScan();
    const proposals = await runSelfImprovementProposals(runId, config, health, research, router);
    const flowsRan = await runScheduledFlows(router);

    const summary = `Repos Auto-Forge: ${discoveredRepos.length} | Research: ${research.savedCount} | Postura Seguranca: ${health.posture.score}/100 | SAST: ${health.sast.findings.length} | Testes: ${health.testsPassed}/${health.testsPassed + health.testsFailed} | TSC: ${health.tscOk ? 'OK' : 'ERRO'} | Propostas prontas p/ autorizacao: ${proposals.created} (bloqueadas pelo scan: ${proposals.blocked}) | Fluxos diarios: ${flowsRan}`;

    nexus.finishDailyRun(runId, {
      status: 'COMPLETED',
      repos_found: discoveredRepos.length,
      research_found: research.savedCount,
      security_score: health.posture.score,
      sast_findings: health.sast.findings.length,
      tests_passed: health.testsPassed,
      tests_failed: health.testsFailed,
      proposals_created: proposals.created,
      proposals_blocked: proposals.blocked,
      summary
    });

    const mdEntry = `\n### [Rotina Diaria ${new Date().toISOString()}] (${triggerArg})\n- ${summary}\n`;
    try { fs.appendFileSync(EVOLUTION_LOG, mdEntry, 'utf8'); } catch {}

    logLine(`🏁 ROTINA DIARIA CONCLUIDA: ${summary}`);
  } catch (err) {
    logLine(`❌ ERRO NA ROTINA DIARIA: ${err.message}`);
    nexus.finishDailyRun(runId, { status: 'FAILED', summary: err.message });
    process.exitCode = 1;
  } finally {
    releaseLock();
  }
}

main();
