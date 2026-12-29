import type { NextApiRequest, NextApiResponse } from 'next';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  SOUL_PATH,
  GENERATED_DIR,
  DEFAULT_SYSTEM_RULES,
  getNexus,
  getRouterModule,
  getToolsModule,
  getAgentModule,
  getFlowBridgeModule,
  getMcpClientModule,
  getGameRuntimeModule,
  getReflectionModule,
  safeResolve
} from '../../lib/v0idServer';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '25mb'
    }
  }
};

const pendingApprovals: Map<string, (approved: boolean) => void> =
  ((globalThis as any).__v0idPendingApprovals ??= new Map());

const READ_ONLY_TOOLS = new Set([
  'read_file', 'list_dir', 'search_code', 'find_files',
  'graphify', 'web_search', 'fetch_web', 'view_image', 'browser', 'command_status'
]);

function splitSimpleArgs(raw: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    out.push(m[1] ?? m[2] ?? m[3]);
  }
  return out;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const nexus = await getNexus();

  // 1. GET: Histórico persistido ou lista de sessões
  if (req.method === 'GET') {
    try {
      const proj = ((req.query.project as string) || 'global').toLowerCase();
      const action = req.query.action as string;

      if (action === 'all_sessions') {
        const sessions = nexus.getAllSessions(200);
        return res.status(200).json({ success: true, sessions });
      }
      if (action === 'sessions') {
        const sessions = nexus.getSessions(proj);
        return res.status(200).json({ success: true, sessions });
      }

      const sessionId = (req.query.session_id as string) || null;
      const history = nexus.getChatMessages(proj, sessionId, 100);
      return res.status(200).json({ success: true, messages: history });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  // 2. DELETE: Exclui uma sessão de conversa
  if (req.method === 'DELETE') {
    try {
      const sessionId = (req.query.session_id as string) || (req.body && req.body.session_id);
      if (sessionId) {
        nexus.deleteSession(sessionId);
        return res.status(200).json({ success: true, deleted: sessionId });
      }
      return res.status(400).json({ success: false, error: 'session_id obrigatório' });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  // 3. POST (action=new_session)
  if (req.method === 'POST' && req.query.action === 'new_session') {
    try {
      const { project = 'global', title = 'Nova Conversa' } = req.body || {};
      const session = nexus.createSession(String(project).toLowerCase(), title);
      return res.status(200).json({ success: true, session });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  // 4. POST (action=gold): Marca última resposta da sessão como [APPROVED_GOLD] + Reflection Loop -> memory_notes (FTS5) + SOUL.md
  if (req.method === 'POST' && req.query.action === 'gold') {
    try {
      const { project = 'global', session_id = null } = req.body || {};
      const normProj = String(project).toLowerCase();
      const marked = nexus.markLastMessageGold(normProj, session_id || null);
      let memoryNote = null;
      if (marked && marked.text) {
        try {
          const { reflectOnGold } = await getReflectionModule();
          const { Gatekeeper } = await getRouterModule();
          const sessHist = nexus.getChatMessages(normProj, marked.session_id || session_id || null, 20);
          const idx = sessHist.findIndex((m: any) => m.id === marked.id);
          let prevUserPrompt = '';
          for (let i = (idx > 0 ? idx - 1 : sessHist.length - 1); i >= 0; i--) {
            if (/^voc[eê]$|^user$/i.test(String(sessHist[i]?.sender || ''))) {
              prevUserPrompt = String(sessHist[i].text || '');
              break;
            }
          }
          const reflected = await reflectOnGold({
            nexus,
            markedMessage: marked,
            userPrompt: prevUserPrompt,
            projectId: normProj,
            soulPath: SOUL_PATH,
            gatekeeper: new Gatekeeper({ timeoutMs: 5000 })
          });
          memoryNote = reflected?.note || null;
        } catch {}
      }
      return res.status(200).json({ success: true, marked, memoryNote });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  // 5. POST (action=approve): Aprova ou recusa comando arriscado pendente no loop ReAct
  if (req.method === 'POST' && req.query.action === 'approve') {
    const { approvalId, approved } = req.body || {};
    const resolveFn = approvalId ? pendingApprovals.get(String(approvalId)) : undefined;
    if (!resolveFn) {
      return res.status(404).json({ success: false, error: 'Solicitação de aprovação expirada ou não encontrada.' });
    }
    pendingApprovals.delete(String(approvalId));
    resolveFn(approved === true);
    return res.status(200).json({ success: true, approvalId, approved: approved === true });
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  const { message: rawMessage, displayText, skipPersistUser, project, toggles: reqToggles, session_id, attachments, chatMode, localModel, localBaseUrl, stream } = req.body || {};
  const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
  const trimmedMsg = typeof rawMessage === 'string' ? rawMessage.trim() : '';

  if (!trimmedMsg && !hasAttachments) {
    return res.status(400).json({ error: 'Mensagem vazia' });
  }
  const message = trimmedMsg || 'Analise os arquivos/imagens anexados.';

  const isStreaming = stream === true || req.headers.accept?.includes('text/event-stream');
  let isAborted = false;
  let currentApprovalId: string | null = null;
  res.on('close', () => {
    if (!res.writableEnded) {
      isAborted = true;
      if (currentApprovalId) {
        const cancelFn = pendingApprovals.get(currentApprovalId);
        pendingApprovals.delete(currentApprovalId);
        cancelFn?.(false);
        currentApprovalId = null;
      }
    }
  });

  if (isStreaming) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    // @ts-ignore
    if (res.flushHeaders) res.flushHeaders();
  }

  const emitEvent = (event: string, data: any) => {
    if (isStreaming && !isAborted) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      // @ts-ignore
      if (res.flush) res.flush();
    }
  };

  const sendFinalResponse = (resObj: any) => {
    if (isStreaming) {
      emitEvent('done', resObj);
      return res.end();
    }
    return res.status(200).json(resObj);
  };

  try {
    // Reutiliza módulos ESM cacheados (elimina vazamento de memória V8 por ?t=Date.now() a cada requisição)
    const { OmniRouter, TOOL_DEFINITIONS, getAgyStatus, runAgyTask } = await getRouterModule();
    const { tools, analyzeCommand, checkFileAccess, redactSecrets, ensureGitInPath, listSnapshots, rollbackSnapshot } = await getToolsModule();
    const { V0idAgent } = await getAgentModule();
    const {
      getActiveMcpToolRuntime,
      isBuiltinPluginEnabled,
      hasReaIntent,
      ensureReaConnected,
      getReaSpecialistPlaybook
    } = await getMcpClientModule();
    const {
      hasGodotBlenderIntent,
      resolveGameEngineDir,
      getGodotBlenderSpecialistPlaybook,
      getGodotBlenderToolRuntime
    } = await getGameRuntimeModule();

    const graphifyPluginEnabled = isBuiltinPluginEnabled(nexus, 'graphify-ast');
    const flowPluginEnabled = isBuiltinPluginEnabled(nexus, 'google-flow-bridge');
    const reaPluginEnabled = isBuiltinPluginEnabled(nexus, 'rea-reverse-mcp');

    // Mescla toggles enviados pela UI com as regras persistidas em SQLite
    const savedRules = nexus.getSetting('v0id_rules', DEFAULT_SYSTEM_RULES);
    const toggles = { ...DEFAULT_SYSTEM_RULES, ...(typeof savedRules === 'object' ? savedRules : {}), ...(reqToggles || {}) };

    const activeProj = String(project || 'global').toLowerCase().trim();
    const activeSession = session_id || 'default';
    const projectRoot = nexus.getProjectRoot(activeProj);
    const projectRow = nexus.getProject(activeProj);
    const projectName = projectRow?.name || (activeProj === 'v0id' ? 'V0id OS' : 'Geral');

    // Carrega histórico recente antecipadamente para detectar continuidade de sessões REA / Godot / Blender
    const previousHistory = nexus.getChatMessages(activeProj, activeSession, 40);
    const recentTools = previousHistory.slice(-6).flatMap((h: any) => {
      const trs = h?.tool_results ?? h?.toolResults;
      return Array.isArray(trs) ? trs.map((tr: any) => String(tr?.tool || '')) : [];
    });
    const hadRecentReaTool = recentTools.some((t: string) => t.startsWith('mcp__rea_reverse_mcp__') || t === 'unreal_asset_extractor');
    const hadRecentGameTool = recentTools.some((t: string) => t === 'godot_studio' || t === 'blender_studio');
    const hasReaTargetIntent = hasReaIntent(message) || hadRecentReaTool;
    const gameEngineDir = projectRoot ? resolveGameEngineDir(projectRoot) : '';
    const hasGameIntent = hasGodotBlenderIntent(message) || hadRecentGameTool;

    if (hasReaTargetIntent && reaPluginEnabled) {
      await ensureReaConnected(nexus, projectRoot || undefined);
    }
    const mcpRuntime = getActiveMcpToolRuntime(nexus);
    const reaConnected = mcpRuntime.activeServers.some((s: any) => s.id === 'rea-reverse-mcp');
    const gameRuntime = hasGameIntent ? getGodotBlenderToolRuntime(projectRoot || '', activeProj) : { toolDefinitions: [], toolHandlers: {}, engineDir: gameEngineDir };
    const activeSpecialists: string[] = [];
    if (reaConnected && hasReaTargetIntent) activeSpecialists.push('REA');
    if (hasGameIntent) {
      if (/\b(godot|gdscript|gdshader|characterbody|rigidbody|node[23]d|packedscene|tilemap)\b|\.(?:tscn|tres|gd|gdshader)\b|^\/godot\b/i.test(message) || recentTools.includes('godot_studio')) {
        activeSpecialists.push('Godot');
      }
      if (/\b(blender|bpy|bmesh|principled\s+bsdf|rigging|armature|modelo\s+3d|geometry\s+nodes)\b|\.(?:blend|glb|gltf)\b|^\/blender\b/i.test(message) || recentTools.includes('blender_studio')) {
        activeSpecialists.push('Blender');
      }
      if (!activeSpecialists.includes('Godot') && !activeSpecialists.includes('Blender')) {
        activeSpecialists.push('Godot', 'Blender');
      }
    }

    const agent = new V0idAgent({ activeProject: activeProj });

    const repoSection = (activeProj === 'global' || !projectRoot)
      ? `WORKSPACE / REPOSITÓRIO ATIVO:
- Modo: "Geral" (Nenhum repositório vinculado — Modo Livre e Conversação Geral)
- ESCOPO: Nenhum repositório de código está vinculado a este chat. Se o usuário quiser editar código de um projeto, oriente-o a selecionar um projeto ou clicar em "+ Abrir Pasta".`
      : `WORKSPACE / REPOSITÓRIO ATIVO:
- Projeto Selecionado: "${projectName}" (ID: ${activeProj})
- Raiz do Repositório: "${projectRoot}"
- ESCOPO DE OPERAÇÃO: Suas ferramentas operam DIRETAMENTE dentro de "${projectRoot}" (e em qualquer caminho absoluto solicitado no Windows).`;

    let soulExcerpt = '';
    try {
      if (fs.existsSync(SOUL_PATH)) {
        soulExcerpt = fs.readFileSync(SOUL_PATH, 'utf8').trim().slice(0, 2500);
      }
    } catch {}

    let systemPrompt = `Você é o V0id OS Core, assistente de inteligência artificial soberano, culto, prestativo e altamente competente (padrão Google Antigravity / Gemini Elite).

${repoSection}

CONSCIÊNCIA DE SISTEMA & FERRAMENTAS REAIS:
- Você tem acesso real ao disco rígido, terminal PowerShell (Windows), browser headless, web_search, fetch_web, graphify, generate_image, generate_video, engenharia reversa embutida via REA 6.8.0 (230 tools MCP + Ghidra 12.1.4 + JDK 21 + JADX 0.7.1 + extrator Unreal UModel 64-bit \`unreal_asset_extractor\` para \`.pak\`/\`.uasset\` → \`.gltf\`/\`.png\`) e desenvolvimento de jogos/3D nativo via Godot 4.3 + Blender 4.x (\`godot_studio\` e \`blender_studio\`).
- Se o usuário pedir para ler, criar, corrigir, testar ou investigar algo no projeto, use suas ferramentas reais autonomamente até concluir e verificar.
- Ao apresentar resultados de ferramentas de mídia ou comandos, relate APENAS fatos reais retornados pelas ferramentas.
- Responda em português natural, claro e bem formatado em Markdown.`;

    if (soulExcerpt) {
      systemPrompt += `\n\n=== MEMÓRIA & PREFERÊNCIAS DO USUÁRIO (SOUL.md) ===\n${soulExcerpt}`;
    }

    // Injeta os 3-5 trechos mais relevantes da memória de longo prazo (SQLite FTS5) conforme o prompt
    try {
      const relevantMemories = nexus.searchMemoryNotes(message, { projectId: activeProj, limit: 5 });
      if (Array.isArray(relevantMemories) && relevantMemories.length > 0) {
        const memLines = relevantMemories.map((m: any) =>
          `- [${String(m.kind || 'note').toUpperCase()} | ${m.project_id}] **${m.title}**: ${String(m.content || '').slice(0, 420)}`
        );
        systemPrompt += `\n\n=== MEMÓRIA DE LONGO PRAZO RELEVANTE (Nexus FTS5) ===\n${memLines.join('\n')}`;
      }
    } catch {}

    const hasUncensoredIntent = toggles?.uncensoredMode === true ||
      /\b(sem censura|uncensored|\+18|nudez|sensual|er[oó]tic|dolphin)\b/i.test(message);

    if (hasUncensoredIntent) {
      systemPrompt += '\n\n[MODO SEM CENSURA ATIVO]: Opere com total liberdade criativa/técnica. Para pedidos de imagem artística/sem censura, invoque `generate_image` com model: "flux" e uncensored: true.';
    }
    if (toggles?.cavemanMode) {
      systemPrompt += '\n\n[MODO CAVEMAN ATIVO]: Economia máxima de tokens. Respostas cirúrgicas e diretas, sem floreios.';
    }
    if (toggles?.ponytail) {
      systemPrompt += '\n\n[MODO PONYTAIL ATIVO]: Pragmatismo sênior. Resolva o problema completo com o menor diff funcional possível, sem abstrações extras.';
    }
    if (toggles?.graphify && graphifyPluginEnabled && projectRoot && fs.existsSync(path.join(projectRoot, 'graphify-out', 'graph.json'))) {
      systemPrompt += '\n\n[GRAPHIFY ATIVO]: Existe um grafo AST em `graphify-out/`. Prefira consultar `graphify(action: "query")` para dúvidas de arquitetura.';
    }
    if (mcpRuntime.activeServers.length > 0) {
      const srvList = mcpRuntime.activeServers.map((s: any) => `${s.name} (${s.toolCount} tools)`).join(', ');
      systemPrompt += `\n\n[SERVIDORES MCP CONECTADOS]: Você tem acesso real às ferramentas dos servidores MCP ativos: ${srvList}. Use as tools prefixadas com \`mcp__\` quando relevantes.`;
    }
    if (reaConnected && hasReaTargetIntent) {
      systemPrompt += `\n\n${getReaSpecialistPlaybook()}`;
    }
    if (hasGameIntent) {
      systemPrompt += `\n\n${getGodotBlenderSpecialistPlaybook(gameRuntime.engineDir)}`;
    }
    if (toggles?.rtkSlim === false) {
      systemPrompt += '\n\n[MODO DETALHADO]: Apresente saídas técnicas completas sem resumir excessivamente.';
    }

    // Créditos reais do Google Flow — APENAS quando a mensagem mencionar geração de mídia ou Flow explicitamente
    if (flowPluginEnabled && /\b(imagem|imagens|image|foto|v[íi]deo|animar|anima[çc][ãa]o|nano\s*banana|google\s*flow|cr[ée]ditos?\s*(do\s*)?flow)\b/i.test(message)) {
      try {
        const { flowBridge } = await getFlowBridgeModule();
        if (flowBridge.isConfigured()) {
          const c = await Promise.race([
            flowBridge.getCredits(),
            new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 10000))
          ]) as any;
          if (c && c.balance != null) {
            systemPrompt += `\n\n[CRÉDITOS GOOGLE FLOW — DADOS REAIS]: Saldo: ${c.balance} créditos (renova em ${c.resetAt || '?'}). Imagem = ${c.imageCost ?? '?'} créditos; Vídeo = ${c.videoCost ?? '?'} créditos. Pollinations FLUX e FFmpeg local custam 0 créditos do Flow.`;
          }
        }
      } catch {
        systemPrompt += '\n\n[CRÉDITOS GOOGLE FLOW]: Saldo indisponível no momento. Não invente números.';
      }
    }

    // Processa anexos
    let fullUserPrompt = message;
    const extractedImages: any[] = [];
    const textFileBlocks: string[] = [];
    const toolResultsFromAttachments: any[] = [];

    if (hasAttachments) {
      fs.mkdirSync(GENERATED_DIR, { recursive: true });
      for (const att of attachments) {
        const isImage = att.type?.startsWith('image/') ||
          (typeof att.content === 'string' && att.content.startsWith('data:image/'));

        if (isImage) {
          extractedImages.push(att.content);
          let localPath = '';
          try {
            const matches = typeof att.content === 'string' && att.content.match(/^data:image\/([a-zA-Z0-9]+);base64,(.+)$/);
            if (matches) {
              const ext = matches[1] === 'jpeg' ? 'jpg' : matches[1];
              const filename = `upload_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;
              const diskPath = path.join(GENERATED_DIR, filename);
              fs.writeFileSync(diskPath, Buffer.from(matches[2], 'base64'));
              localPath = `/generated/${filename}`;
            }
          } catch {}
          toolResultsFromAttachments.push({
            tool: 'attach_image',
            args: { name: att.name, size: att.size || 0, path: localPath },
            result: `Imagem de referência carregada: ${att.name}${localPath ? ` (salva em ${localPath})` : ''}`
          });
        } else {
          toolResultsFromAttachments.push({
            tool: 'attach_file',
            args: { name: att.name, size: att.size || (att.content?.length || 0) },
            result: `Arquivo anexado: ${att.name}`
          });
          textFileBlocks.push(`\n\n--- [ARQUIVO ANEXADO: ${att.name}] ---\n${att.content || ''}\n----------------------------------`);
        }
      }
      fullUserPrompt = `${message}${textFileBlocks.join('')}`;
    }

    // Detecção de menções @arquivo (ignora e-mails e protege contra projectRoot === null!)
    const mentionMatches = message.match(/(?<![a-zA-Z0-9._%+-])@([a-zA-Z0-9_\-\.\/\\]+\.[a-zA-Z0-9]+)/g);
    if (mentionMatches) {
      for (const m of mentionMatches) {
        const cleanFile = m.slice(1).trim();
        const candidatePaths: string[] = [];
        if (projectRoot) candidatePaths.push(path.resolve(projectRoot, cleanFile));
        if (path.isAbsolute(cleanFile)) candidatePaths.push(path.resolve(cleanFile));
        for (const p of candidatePaths) {
          if (fs.existsSync(p) && !fs.statSync(p).isDirectory()) {
            const fAccess = checkFileAccess(p, 'read');
            if (!fAccess.allowed) {
              nexus.logSecurityEvent({ projectId: activeProj, severity: 'critical', category: 'SENSITIVE_FILE_BLOCK', detail: `@${cleanFile}: ${fAccess.reason}`, actionTaken: 'blocked' });
              continue;
            }
            try {
              const rawContent = fs.readFileSync(p, 'utf8');
              const fileContent = fAccess.redactEnv ? redactSecrets(rawContent) : rawContent;
              toolResultsFromAttachments.push({
                tool: 'read_file',
                args: { filePath: cleanFile, isMention: true },
                result: `[MENÇÃO @${cleanFile}]: ${fileContent.split('\n').length} linhas lidas do disco.`
              });
              textFileBlocks.push(`\n\n--- [ARQUIVO @MENCIONADO: ${cleanFile}] ---\n${fileContent.slice(0, 15000)}\n-----------------------------------------`);
              break;
            } catch {}
          }
        }
      }
      if (textFileBlocks.length > 0) fullUserPrompt = `${message}${textFileBlocks.join('')}`;
    }

    // Detecção de menções de símbolos AST com # (escopado no projeto ativo e respeitando toggle graphify)
    const symbolMatches = toggles?.graphify !== false ? message.match(/(?<![a-zA-Z0-9_])#([a-zA-Z0-9_\.]{2,}(?:\(\))?)/g) : null;
    if (symbolMatches && projectRoot) {
      const graphFile = path.resolve(projectRoot, 'graphify-out', 'graph.json');
      if (fs.existsSync(graphFile)) {
        try {
          const graphData = JSON.parse(fs.readFileSync(graphFile, 'utf8'));
          if (Array.isArray(graphData.nodes)) {
            for (const sm of symbolMatches) {
              const cleanSym = sm.slice(1).trim().replace(/\(\)$/, '');
              const node = graphData.nodes.find((n: any) =>
                (n.label && n.label.replace(/\(\)$/, '').toLowerCase() === cleanSym.toLowerCase()) ||
                (n.norm_label && n.norm_label === cleanSym.toLowerCase())
              );
              if (node && node.source_file) {
                const srcPath = safeResolve(projectRoot, String(node.source_file));
                if (!srcPath) {
                  nexus.logSecurityEvent({ projectId: activeProj, severity: 'critical', category: 'PATH_TRAVERSAL_BLOCK', detail: `#${cleanSym} source_file fora do projeto: ${node.source_file}`, actionTaken: 'blocked' });
                  continue;
                }
                if (fs.existsSync(srcPath) && !fs.statSync(srcPath).isDirectory()) {
                  const fAccess = checkFileAccess(srcPath, 'read');
                  if (!fAccess.allowed) {
                    nexus.logSecurityEvent({ projectId: activeProj, severity: 'critical', category: 'SENSITIVE_FILE_BLOCK', detail: `#${cleanSym}: ${fAccess.reason}`, actionTaken: 'blocked' });
                    continue;
                  }
                  const rawContent = fs.readFileSync(srcPath, 'utf8');
                  const content = fAccess.redactEnv ? redactSecrets(rawContent) : rawContent;
                  toolResultsFromAttachments.push({
                    tool: 'graphify',
                    args: { symbol: node.label, file: node.source_file, location: node.source_location },
                    result: `[SÍMBOLO AST #${node.label}]: Localizado em ${node.source_file} (${node.source_location || 'L1'})`
                  });
                  textFileBlocks.push(`\n\n--- [SÍMBOLO AST #${node.label} (${node.source_file}:${node.source_location || 'L1'})] ---\n${content.slice(0, 10000)}\n---------------------------------------------------------`);
                }
              }
            }
          }
        } catch {}
      }
      if (textFileBlocks.length > 0) fullUserPrompt = `${message}${textFileBlocks.join('')}`;
    }

    // Histórico já carregado acima (ORDER BY id DESC -> ASC)
    if (!skipPersistUser) {
      const persistedUserText = (typeof displayText === 'string' && displayText.trim()) ? displayText.trim() : message;
      try {
        nexus.saveChatMessage({
          projectId: activeProj,
          sessionId: activeSession,
          sender: 'Você',
          text: persistedUserText,
          toolResults: toolResultsFromAttachments
        });
      } catch (e: any) {
        console.warn('Erro ao persistir mensagem do usuário:', e.message);
      }
    }

    // Slash Commands: /agy, /agy-cloud, /remote (Antigravity CLI local & Remote Agents na nuvem)
    if (/^\/(agy-cloud|remote|agy)\b/i.test(message)) {
      const isCloud = /^\/(agy-cloud|remote)\b/i.test(message);
      const agyArg = message.replace(/^\/(agy-cloud|remote|agy)\s*/i, '').trim();

      if (!agyArg || /^(status|usage)$/i.test(agyArg)) {
        const st = await getAgyStatus();
        const statusReply = st.installed
          ? `☁️ **[ANTIGRAVITY CLI — ATIVO]**\n- **Versão:** \`${st.version || '?'}\`\n- **Binário:** \`${st.path}\`\n- **Modelos disponíveis:** ${st.models.length}\n- **Uso / Cota:**\n${st.usage.length > 0 ? st.usage.map((u: string) => `  - ${u}`).join('\n') : '  - (execute \`agy login\` se ainda não estiver autenticado)'}\n\n**Comandos no Chat:**\n- \`/agy-cloud <tarefa>\` → dispara na VM em nuvem (**Remote Agent**)\n- \`/agy <tarefa>\` → executa via Antigravity CLI no workspace atual`
          : `⚠️ **[ANTIGRAVITY CLI NÃO ENCONTRADO]**\nInstale com:\n\`\`\`powershell\nirm https://antigravity.google/cli/install.ps1 | iex\n\`\`\``;
        try {
          nexus.saveChatMessage({ projectId: activeProj, sessionId: activeSession, sender: 'Antigravity CLI', text: statusReply, provider: 'Antigravity CLI', tier: 'Cloud' });
        } catch {}
        return sendFinalResponse({ success: true, text: statusReply, provider: 'Antigravity CLI', tier: 'Cloud', toolResults: [] });
      }

      emitEvent('tool_start', { tool: isCloud ? 'agy_remote_agent' : 'agy_cli', args: { prompt: agyArg.slice(0, 120), remoteAgent: isCloud }, turn: 1 });
      try {
        const agyOut = await runAgyTask(agyArg, {
          remoteAgent: isCloud,
          cwd: projectRoot || undefined
        });
        emitEvent('tool_end', { tool: isCloud ? 'agy_remote_agent' : 'agy_cli', args: { remoteAgent: isCloud }, result: `OK (${agyOut.status})`, turn: 1 });
        const meta = [
          agyOut.conversationId ? `**Sessão:** \`${agyOut.conversationId}\`` : '',
          agyOut.durationSeconds ? `**Tempo:** ${agyOut.durationSeconds.toFixed(1)}s` : '',
          agyOut.usage?.total_tokens ? `**Tokens:** ${agyOut.usage.total_tokens.toLocaleString('pt-BR')}` : ''
        ].filter(Boolean).join(' • ');
        const header = isCloud ? '☁️ **[ANTIGRAVITY REMOTE AGENT — NUVEM]**' : '⚡ **[ANTIGRAVITY CLI — LOCAL]**';
        const agyReply = `${header}${meta ? `\n${meta}` : ''}\n\n${agyOut.text}`;
        const label = isCloud ? 'Antigravity Remote Agent' : 'Antigravity CLI';
        try {
          nexus.saveChatMessage({ projectId: activeProj, sessionId: activeSession, sender: label, text: agyReply, provider: label, tier: isCloud ? 'Cloud' : 'CLI' });
        } catch {}
        return sendFinalResponse({ success: true, text: agyReply, provider: label, tier: isCloud ? 'Cloud' : 'CLI', toolResults: [{ tool: isCloud ? 'agy_remote_agent' : 'agy_cli', args: { remoteAgent: isCloud }, result: meta || 'Concluído' }] });
      } catch (agyErr: any) {
        emitEvent('tool_end', { tool: isCloud ? 'agy_remote_agent' : 'agy_cli', args: { remoteAgent: isCloud }, error: agyErr.message, turn: 1 });
        const errReply = `❌ **[ANTIGRAVITY ${isCloud ? 'REMOTE AGENT' : 'CLI'} ERRO]**\n\n${redactSecrets(String(agyErr.message || 'Falha na execução'))}`;
        return sendFinalResponse({ success: true, text: errReply, provider: 'Antigravity CLI', tier: 'Error', toolResults: [] });
      }
    }

    // Slash Command: /project ou /repo
    if (/^\/(project|repo|workspace)$/i.test(message)) {
      const exists = !!(projectRoot && fs.existsSync(projectRoot));
      let fileCount = 0;
      try { if (exists && projectRoot) fileCount = fs.readdirSync(projectRoot).length; } catch {}

      const repoReply = projectRoot
        ? `📁 **[WORKSPACE / REPOSITÓRIO LOCAL ATIVO]**\n\n- **Projeto:** **${projectName}** (\`${activeProj}\`)\n- **Caminho no Disco:** \`${projectRoot}\`\n- **Status:** ${exists ? `✅ Ativo no disco (${fileCount} itens na raiz)` : '⚠️ Pasta será criada na primeira escrita'}`
        : `💬 **[MODO GERAL — SEM PASTA VINCULADA]**\n\nNenhum repositório de código está selecionado neste chat. Escolha um projeto na barra lateral ou clique em **+ Abrir Pasta** para vincular uma pasta do seu computador.`;

      try {
        nexus.saveChatMessage({ projectId: activeProj, sessionId: activeSession, sender: 'V0id Workspace Core', text: repoReply, provider: 'V0id Workspace', tier: 'Workspace' });
      } catch {}
      return sendFinalResponse({ success: true, text: repoReply, provider: 'V0id Workspace', tier: 'Workspace', toolResults: [] });
    }

    // Slash Command: /git (validado pelo Command Firewall antes de execFileSync)
    if (message.startsWith('/git')) {
      if (!projectRoot) {
        const noRepo = '⚠️ Comando `/git` exige um projeto com pasta vinculada. Selecione um repositório na barra lateral.';
        return sendFinalResponse({ success: true, text: noRepo, provider: 'V0id Git', tier: 'System', toolResults: [] });
      }
      ensureGitInPath();
      const rawArgs = message.replace(/^\/git\s*/i, '').trim() || 'status --short';
      const argsList = splitSimpleArgs(rawArgs);
      const rawVerdict = analyzeCommand(`git ${rawArgs}`, { selfPid: process.pid, parentPid: process.ppid });
      const parsedVerdict = analyzeCommand(`git ${argsList.join(' ')}`, { selfPid: process.pid, parentPid: process.ppid });
      const verdict = rawVerdict.verdict === 'block'
        ? rawVerdict
        : parsedVerdict.verdict === 'block'
          ? parsedVerdict
          : rawVerdict.verdict === 'approve'
            ? rawVerdict
            : parsedVerdict;

      if (verdict.verdict === 'block') {
        nexus.logSecurityEvent({
          projectId: activeProj,
          severity: 'critical',
          category: verdict.ruleId || 'GIT_COMMAND_FIREWALL',
          detail: `/git bloqueado [${verdict.ruleId}]: ${verdict.reason} (git ${rawArgs})`,
          actionTaken: 'blocked'
        });
        const blockedReply = `⛔ **Comando \`/git\` bloqueado pelo Security Firewall [${verdict.ruleId}]**: ${verdict.reason}`;
        return sendFinalResponse({ success: true, text: blockedReply, provider: 'V0id Git', tier: 'System', toolResults: [] });
      }

      if (verdict.verdict === 'approve') {
        const riskyReason = verdict.reason || 'Comando Git com efeito colateral';
        if (!isStreaming) {
          nexus.logSecurityEvent({ projectId: activeProj, severity: 'warn', category: 'GIT_APPROVAL_BLOCKED', detail: `${riskyReason}: git ${rawArgs}`, actionTaken: 'blocked_non_stream' });
          const denyReply = `⚠️ **Aprovação necessária [${verdict.ruleId}]**: ${riskyReason} (\`git ${rawArgs}\`). Execute no chat interativo para confirmar.`;
          return sendFinalResponse({ success: true, text: denyReply, provider: 'V0id Git', tier: 'System', toolResults: [] });
        }
        const approvalId = `apr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        currentApprovalId = approvalId;
        emitEvent('approval_required', { approvalId, tool: 'git', command: `git ${rawArgs}`, reason: riskyReason });
        const approved = await new Promise<boolean>((resolve) => {
          const timer = setTimeout(() => {
            pendingApprovals.delete(approvalId);
            resolve(false);
          }, 300000);
          pendingApprovals.set(approvalId, (ok: boolean) => {
            clearTimeout(timer);
            resolve(ok);
          });
        });
        currentApprovalId = null;
        nexus.logSecurityEvent({
          projectId: activeProj,
          severity: approved ? 'info' : 'warn',
          category: 'GIT_APPROVAL_GATE',
          detail: `${riskyReason}: git ${rawArgs}`,
          actionTaken: approved ? 'approved' : 'denied'
        });
        if (!approved) {
          const deniedReply = `🚫 Comando \`git ${rawArgs}\` recusado pelo usuário (${riskyReason}).`;
          return sendFinalResponse({ success: true, text: deniedReply, provider: 'V0id Git', tier: 'System', toolResults: [] });
        }
      }

      let gitOutput = '';
      try {
        gitOutput = execFileSync('git', argsList, { cwd: projectRoot, encoding: 'utf8', timeout: 15000, windowsHide: true });
      } catch (err: any) {
        gitOutput = [err.stdout, err.stderr, err.message].filter(Boolean).join('\n');
      }
      const safeOut = redactSecrets(gitOutput).trim();
      const gitReply = `🌿 **[GIT — ${projectName}]** (\`git ${rawArgs}\`)\n\n\`\`\`bash\n${safeOut || 'Comando executado sem saída.'}\n\`\`\``;
      try {
        nexus.saveChatMessage({ projectId: activeProj, sessionId: activeSession, sender: 'V0id Git Core', text: gitReply, provider: 'V0id Git', tier: 'System' });
      } catch {}
      return sendFinalResponse({ success: true, text: gitReply, provider: 'V0id Git', tier: 'System', toolResults: [] });
    }

    // Slash Command: /rollback (escopado no projeto ativo)
    if (message.startsWith('/rollback')) {
      try {
        const snaps = listSnapshots(1, projectRoot);
        if (!snaps || snaps.length === 0) {
          const noSnapReply = `⚠️ **[NENHUM SNAPSHOT PENDENTE]**: Não há alterações recentes gravadas no projeto **${projectName}** para reverter.`;
          return sendFinalResponse({ success: true, text: noSnapReply, provider: 'V0id Rollback', tier: 'System', toolResults: [] });
        }
        const lastSnap = snaps[0];
        rollbackSnapshot(lastSnap.id);
        const rollbackReply = `↩️ **[ROLLBACK CONCLUÍDO]**\n\n- **Arquivo Restaurado:** \`${lastSnap.fileName}\` (\`${lastSnap.filePath}\`)\n- **Snapshot ID:** \`${lastSnap.id}\``;
        try {
          nexus.saveChatMessage({ projectId: activeProj, sessionId: activeSession, sender: 'V0id Rollback Core', text: rollbackReply, provider: 'V0id Rollback', tier: 'System' });
        } catch {}
        return sendFinalResponse({ success: true, text: rollbackReply, provider: 'V0id Rollback', tier: 'System', toolResults: [] });
      } catch (err: any) {
        return sendFinalResponse({ success: false, text: `❌ Erro no rollback: ${err.message}`, provider: 'V0id Rollback', tier: 'System', toolResults: [] });
      }
    }

    // Slash Command: /compact
    if (message.startsWith('/compact')) {
      const history = nexus.getChatMessages(activeProj, activeSession, 80);
      if (history.length <= 2) {
        const noCompactReply = `ℹ️ **[COMPACTAÇÃO DISPENSADA]**: Esta sessão possui apenas ${history.length} mensagens.`;
        return sendFinalResponse({ success: true, text: noCompactReply, provider: 'V0id Memory Compact', tier: 'Memory', toolResults: [] });
      }
      const conversationText = history.map((h: any) => `${h.sender}: ${h.text}`).join('\n\n');
      const compactPrompt = `Gere um RESUMO EXECUTIVO CONCISO em Markdown da sessão abaixo (Decisões técnicas, Arquivos alterados, Próximos passos):\n\n${conversationText.slice(0, 32000)}`;
      const compactRouter = new OmniRouter({ activeProject: activeProj });
      const summaryRes = await compactRouter.route(compactPrompt, { fastResponse: true });
      const summaryText = summaryRes.text || 'Histórico consolidado com sucesso.';

      nexus.db.prepare('DELETE FROM chat_messages WHERE LOWER(project_id) = ? AND session_id = ?').run(activeProj, activeSession);
      const compactFinalText = `📦 **[HISTÓRICO COMPACTADO — SESSÃO CONSOLIDADA]**\n\n${summaryText}`;
      nexus.saveChatMessage({
        projectId: activeProj,
        sessionId: activeSession,
        sender: 'V0id Memory Compact',
        text: compactFinalText,
        provider: summaryRes.providerUsed || 'OmniRoute Fast',
        tier: 'Memory'
      });

      return sendFinalResponse({
        success: true,
        compacted: true,
        text: compactFinalText,
        provider: summaryRes.providerUsed || 'OmniRoute Fast',
        tier: 'Memory',
        toolResults: []
      });
    }

    // Slash Command: /plan (READ-ONLY real: remove write_file/apply_diff/run_command!)
    const isPlanMode = message.startsWith('/plan');
    if (isPlanMode) {
      const planTopic = message.replace(/^\/plan\s*/i, '').trim();
      systemPrompt += `\n\n[MODO DE PLANEJAMENTO READ-ONLY (/plan)]:
O usuário pediu um plano estruturado para: "${planTopic}".
Você está em modo SOMENTE LEITURA (ferramentas de escrita desabilitadas). Inspecione arquivos se precisar e entregue um plano claro com Objetivo, Arquivos Afetados, Passos e Validação.`;
    }

    // Slash Command: /goal (vincula ao projeto ativo real!)
    if (message.startsWith('/goal')) {
      const goalDesc = message.replace(/^\/goal\s*/i, '').trim();
      if (!goalDesc) {
        return sendFinalResponse({ success: true, text: 'Uso: `/goal <descrição do objetivo autônomo>`', provider: 'V0id Autopilot', tier: 'Autonomous', toolResults: [] });
      }
      const goalId = await agent.planGoal(goalDesc, activeProj);
      agent.runLoop().catch(console.error);
      const autopilotReply = `🚀 **[AUTOPILOT V0ID INICIADO]**\n- **Projeto:** ${projectName} (\`${activeProj}\`)\n- **Objetivo:** "${goalDesc}"\n- **Goal ID:** \`${goalId}\`\n\nAs micro-tarefas foram enfileiradas no Nexus DB e o loop autônomo foi iniciado.`;
      try {
        nexus.saveChatMessage({ projectId: activeProj, sessionId: activeSession, sender: 'V0id Autopilot Agent', text: autopilotReply, provider: 'V0id Autopilot Agent', tier: 'Autonomous', model: 'OmniRoute Autopilot' });
      } catch {}
      return sendFinalResponse({ success: true, text: autopilotReply, provider: 'V0id Autopilot Agent', tier: 'Autonomous', model: 'OmniRoute Autopilot', toolResults: [] });
    }

    const router = new OmniRouter({ activeProject: activeProj });
    let currentPrompt = fullUserPrompt;
    const allToolResults: any[] = [...toolResultsFromAttachments];
    let finalAnswer = '';
    let chosenProvider = 'OmniRoute Core';
    let chosenTier: any = 1;
    let chosenModel = 'default';

    const allowGraphifyTool = toggles?.graphify !== false && graphifyPluginEnabled;
    const coreToolDefs = allowGraphifyTool
      ? TOOL_DEFINITIONS
      : TOOL_DEFINITIONS.filter((t: any) => t.function?.name !== 'graphify');
    const baseToolDefs = [...coreToolDefs, ...mcpRuntime.toolDefinitions, ...gameRuntime.toolDefinitions];
    const activeToolsMap: Record<string, any> = { ...tools, ...mcpRuntime.toolHandlers, ...gameRuntime.toolHandlers };
    const allowedToolDefs = isPlanMode
      ? coreToolDefs.filter((t: any) => READ_ONLY_TOOLS.has(t.function?.name))
      : baseToolDefs;

    const MAX_TURNS = 20;
    const scratchpad: string[] = [];
    const SCRATCHPAD_MAX_CHARS = 18000;
    const viewedImages: string[] = [];

    const buildPrompt = (instruction: string) => {
      let steps = scratchpad.join('\n\n');
      if (steps.length > SCRATCHPAD_MAX_CHARS) {
        steps = `[... passos antigos omitidos por tamanho ...]\n${steps.slice(-SCRATCHPAD_MAX_CHARS)}`;
      }
      return `${fullUserPrompt}\n\n=== PASSOS JÁ EXECUTADOS NESTA TAREFA (resultados reais do sistema) ===\n${steps}\n\nINSTRUÇÃO:\n${instruction}`;
    };

    let streamedAny = false;
    let compiledSuperPrompt: string | null = null;

    const routeOpts = (withTools: boolean, allowImprover = false) => ({
      forceComplex: toggles?.forceComplex === true,
      tools: withTools ? allowedToolDefs : [],
      systemPrompt,
      history: previousHistory,
      images: [...extractedImages, ...viewedImages],
      uncensored: toggles?.uncensoredMode === true || hasUncensoredIntent,
      forceAgy: chatMode === 'local_ai' ? false : toggles?.forceAgy === true,
      promptImprover: allowImprover && chatMode !== 'local_ai' && toggles?.promptImprover !== false,
      cavemanMode: toggles?.cavemanMode === true,
      ponytail: toggles?.ponytail !== false,
      chatMode: chatMode === 'local_ai' ? 'local_ai' : 'local',
      localModel,
      localBaseUrl,
      ...(isStreaming
        ? {
            onChunk: (chunk: string) => {
              if (!chunk || isAborted) return;
              streamedAny = true;
              emitEvent('delta', { chunk });
            }
          }
        : {})
    });

    for (let turn = 0; turn < MAX_TURNS && !isAborted; turn++) {
      let response: any;
      try {
        response = await router.route(currentPrompt, routeOpts(true, turn === 0));
      } catch (routeErr: any) {
        if (allToolResults.length > 0) {
          const summaryLines = allToolResults.slice(-6).map((t: any) => {
            const out = typeof t.result === 'string' ? t.result.slice(0, 700) : (t.error ? `ERRO: ${t.error}` : JSON.stringify(t.result).slice(0, 700));
            return `### \`${t.tool}\`\n\`\`\`\n${out}\n\`\`\``;
          }).join('\n\n');
          finalAnswer = `⚠️ **Provedores pausaram após ${allToolResults.length} ferramenta(s) executada(s)** (\`${routeErr?.message || 'erro de roteamento'}\`). Resultados reais coletados até aqui:\n\n${summaryLines}`;
          break;
        }
        throw routeErr;
      }

      if (turn === 0 && response.promptImproved && response.improvedSuperPrompt) {
        compiledSuperPrompt = String(response.improvedSuperPrompt);
      }

      chosenProvider = response.providerUsed || chosenProvider;
      chosenTier = response.tier || chosenTier;
      chosenModel = response.model || chosenModel;
      const responseText = response.text || '';

      const toolCalls = agent.parseTools(responseText, response.toolCalls, { tools: activeToolsMap, allowGhostWrite: false });
      const filteredCalls = toolCalls.filter((c: any) => {
        if (!allowGraphifyTool && c.tool === 'graphify') return false;
        if (isPlanMode && !READ_ONLY_TOOLS.has(c.tool)) return false;
        return true;
      });

      if (filteredCalls.length === 0) {
        finalAnswer = responseText;
        break;
      }

      const turnResults: any[] = [];
      for (const tc of filteredCalls) {
        if (isAborted) break;
        if (activeToolsMap[tc.tool]) {
          emitEvent('tool_start', { tool: tc.tool, args: tc.args, turn: turn + 1 });
          try {
            if (tc.tool === 'generate_image') {
              if (toggles?.uncensoredMode || hasUncensoredIntent) {
                tc.args = { ...tc.args, uncensored: true, model: 'flux' };
              }
              if (!tc.args.imagePath && extractedImages.length > 0) {
                tc.args.imagePath = extractedImages[0];
              }
            }
            if (tc.tool === 'run_command') {
              const cmdStr = String(tc.args?.command || tc.args?.cmd || '');
              const verdict = analyzeCommand(cmdStr, { selfPid: process.pid, parentPid: process.ppid });
              if (verdict.verdict === 'block') {
                nexus.logSecurityEvent({
                  projectId: activeProj,
                  severity: 'critical',
                  category: verdict.ruleId || 'COMMAND_FIREWALL',
                  detail: `${verdict.reason}: ${cmdStr}`,
                  actionTaken: 'blocked'
                });
                throw new Error(`BLOQUEADO pelo Security Firewall [${verdict.ruleId}]: ${verdict.reason}`);
              }
              if (verdict.verdict === 'approve') {
                const riskyReason = verdict.reason || 'Comando com efeito colateral';
                if (!isStreaming) {
                  nexus.logSecurityEvent({ projectId: activeProj, severity: 'warn', category: 'APPROVAL_BLOCKED', detail: `${riskyReason}: ${cmdStr}`, actionTaken: 'blocked_non_stream' });
                  throw new Error(`APROVAÇÃO NECESSÁRIA (${riskyReason}): comando "${cmdStr}" exige confirmação do usuário no chat.`);
                }
                const approvalId = `apr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
                currentApprovalId = approvalId;
                emitEvent('approval_required', { approvalId, tool: 'run_command', command: cmdStr, reason: riskyReason });
                const approved = await new Promise<boolean>((resolve) => {
                  const timer = setTimeout(() => {
                    pendingApprovals.delete(approvalId);
                    resolve(false);
                  }, 300000);
                  pendingApprovals.set(approvalId, (ok: boolean) => {
                    clearTimeout(timer);
                    resolve(ok);
                  });
                });
                currentApprovalId = null;
                nexus.logSecurityEvent({
                  projectId: activeProj,
                  severity: approved ? 'info' : 'warn',
                  category: 'APPROVAL_GATE',
                  detail: `${riskyReason}: ${cmdStr}`,
                  actionTaken: approved ? 'approved' : 'denied'
                });
                if (!approved) {
                  throw new Error(`Ação recusada pelo usuário (${riskyReason}): "${cmdStr}". Não tente executar novamente sem permissão.`);
                }
              }
            }
            const r = await activeToolsMap[tc.tool]({
              ...(tc.args || {}),
              projectRoot: projectRoot || undefined,
              rtkSlim: toggles?.rtkSlim !== false
            });
            if (typeof r === 'string' && r.includes('ALERTA DE SEGURANÇA: padrões suspeitos de Prompt Injection')) {
              nexus.logSecurityEvent({
                projectId: activeProj,
                severity: 'warn',
                category: 'PROMPT_INJECTION_SUSPECT',
                detail: `Conteúdo externo suspeito isolado em ${tc.tool}(${JSON.stringify(tc.args).slice(0, 180)})`,
                actionTaken: 'isolated'
              });
            }
            if (typeof r === 'string') {
              for (const m of Array.from(r.matchAll(/\[IMAGE_PATH:(.+?)\]/g))) {
                try {
                  const ext = (m[1].split('.').pop() || 'png').toLowerCase().replace('jpg', 'jpeg');
                  viewedImages.push(`data:image/${ext};base64,${fs.readFileSync(m[1]).toString('base64')}`);
                } catch {}
              }
              if (viewedImages.length > 3) viewedImages.splice(0, viewedImages.length - 3);
            }
            emitEvent('tool_end', { tool: tc.tool, args: tc.args, result: r, turn: turn + 1 });
            turnResults.push({ tool: tc.tool, args: tc.args, result: r });
            allToolResults.push({ tool: tc.tool, args: tc.args, result: r });
          } catch (err: any) {
            emitEvent('tool_end', { tool: tc.tool, args: tc.args, error: err.message, turn: turn + 1 });
            turnResults.push({ tool: tc.tool, args: tc.args, error: err.message });
            allToolResults.push({ tool: tc.tool, args: tc.args, error: err.message });
          }
        }
      }

      const toolSummary = turnResults.map(t => {
        const argStr = JSON.stringify(t.args).slice(0, 600);
        const resStr = typeof t.result === 'string' ? t.result.slice(0, 3500) : (t.error ? `ERRO: ${t.error}` : JSON.stringify(t.result).slice(0, 3500));
        return `[FERRAMENTA: ${t.tool}(${argStr})]\nRESULTADO:\n${resStr}`;
      }).join('\n\n');
      scratchpad.push(`--- Passo ${turn + 1} ---\n${toolSummary}`);

      currentPrompt = buildPrompt('Analise as saídas reais acima. Se algo falhou, corrija e tente de novo. Se a tarefa está concluída e verificada, escreva a resposta final em Markdown. Se ainda falta algo, chame a próxima ferramenta.');
    }

    if (!finalAnswer && scratchpad.length > 0 && !isAborted) {
      try {
        const wrap = await router.route(buildPrompt('O limite de passos desta rodada acabou. NÃO chame ferramentas. Resuma honestamente o que foi concluído e o que falta.'), routeOpts(false));
        finalAnswer = wrap.text || '';
      } catch {}
    }

    let text = finalAnswer;
    const mediaTool = allToolResults.find(t => (t.tool === 'generate_video' || t.tool === 'generate_image') && t.result);

    if (!text) {
      if (mediaTool) {
        text = `✨ **${mediaTool.tool === 'generate_video' ? 'Vídeo renderizado' : 'Imagem sintetizada'} com sucesso pelo V0id OS Core:**\n\n${mediaTool.result}`;
      } else if (allToolResults.length > 0) {
        const lastTool = allToolResults[allToolResults.length - 1];
        text = `Ação executada no sistema: **${lastTool.tool}**\n\n${typeof lastTool.result === 'string' ? lastTool.result : JSON.stringify(lastTool.result, null, 2)}`;
      } else {
        text = 'Operação processada pelo V0id OS Core.';
      }
    }

    if (/^\s*```(?:markdown)?\s*[\s\S]*```\s*$/i.test(text.trim())) {
      text = text.trim().replace(/^```(?:markdown)?\s*/i, '').replace(/\s*```$/, '').trim();
    }

    if (mediaTool && typeof mediaTool.result === 'string') {
      text = text.replace(/https?:\/\/[^\/]+\/generated\//g, '/generated/');
      const officialMediaTag = mediaTool.result.match(/!\[.*?\]\(\/generated\/[^\)]+\)/);
      if (officialMediaTag && !text.includes(officialMediaTag[0])) {
        if (/!\[.*?\]\([^\)]*\/generated\/[^\)]+\)/.test(text)) {
          text = text.replace(/!\[.*?\]\([^\)]*\/generated\/[^\)]+\)/g, officialMediaTag[0]);
        } else {
          text = `${officialMediaTag[0]}\n\n${text}`;
        }
      }
    }

    try {
      nexus.saveChatMessage({
        projectId: activeProj,
        sessionId: activeSession,
        sender: chosenProvider || 'OmniRoute Core',
        text,
        provider: chosenProvider || 'OmniRoute Core',
        tier: chosenTier,
        model: chosenModel,
        toolResults: allToolResults
      });
    } catch {}

    if (isAborted && !text) text = 'Operação interrompida pelo usuário.';

    if (isStreaming) {
      if (!streamedAny) {
        emitEvent('delta', { chunk: text });
      }
      emitEvent('done', {
        success: true,
        text,
        provider: chosenProvider || 'OmniRoute Core',
        tier: chosenTier,
        model: chosenModel,
        specialists: activeSpecialists,
        toolResults: allToolResults,
        ...(compiledSuperPrompt ? { superPrompt: compiledSuperPrompt } : {})
      });
      return res.end();
    }

    return res.status(200).json({
      success: true,
      text,
      provider: chosenProvider || 'OmniRoute Core',
      tier: chosenTier,
      model: chosenModel,
      specialists: activeSpecialists,
      toolResults: allToolResults,
      ...(compiledSuperPrompt ? { superPrompt: compiledSuperPrompt } : {})
    });
  } catch (err: any) {
    console.error('CHAT API ERROR:', err.stack || err);
    const safeMsg = String(err.message || 'Erro interno').replace(/\b(?:AIza[0-9A-Za-z\-_]{30,}|sk-[A-Za-z0-9\-_]{20,}|gsk_[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,})\b/g, '[REDACTED]');
    if (isStreaming) {
      emitEvent('error', { error: safeMsg });
      return res.end();
    }
    return res.status(500).json({ success: false, error: safeMsg, provider: 'OmniRoute Error' });
  }
}
