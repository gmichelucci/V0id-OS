# Graph Report - V0id  (2026-12-29)

## Corpus Check
- 114 files · ~1,651,088 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 34 file(s) not represented in the graph (top: .mat 8, .bat 6, (none) 4)

## Summary
- 982 nodes · 2166 edges · 47 communities (30 shown, 17 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 22 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- CodeGameStudioView.tsx
- GlobalChatView.tsx
- NexusDB
- omni_router.test.js
- package.json
- v0idServer.ts
- 🌑 V0ID OS — BLUEPRINT MESTRE & ESPECIFICAÇÃO OFICIAL (v4.0 FINAL)
- remoteAuth.ts
- 🌑 V0ID OS
- ui-launcher/package.json
- 🌑 V0ID OS — SOUL (Identidade, Regras & Memória Evolutiva)
- MarkdownRenderer
- compilerOptions
- v0id_blender_addon.py
- engine_runtime.js
- V0ID OS
- v0id_token_budget_loop.mjs
- VISUAL_INSPECTION_REPORT.md
- INTERACTIVE_TEST_REPORT.md
- SCENES_INDEX.md
- v0id_engine.cpp
- StudioView.tsx
- mcp_client.js
- tools.js
- v0id_daily_routine.mjs
- GoogleFlowBridge
- generate_multi_res_icon.mjs
- GameStudioEngineView.tsx
- react
- _error.tsx
- middleware.ts
- local_engine.js
- agent.test.js
- nexus.js
- guard.js
- v0id_autonomous_evolution_loop.mjs
- redactSecrets

## God Nodes (most connected - your core abstractions)
1. `NexusDB` - 77 edges
2. `react` - 33 edges
3. `🌑 V0ID OS — LOG DE EVOLUÇÃO AUTÔNOMA E AUTO-CURA` - 32 edges
4. `useToast()` - 31 edges
5. `resolveProjectDir()` - 27 edges
6. `getToolsModule()` - 26 edges
7. `getRouterModule()` - 26 edges
8. `getNexus()` - 23 edges
9. `MarkdownRenderer()` - 20 edges
10. `getGuardModule()` - 20 edges

## Surprising Connections (you probably didn't know these)
- `main()` --calls--> `loadEnv()`  [EXTRACTED]
  v0id_daily_routine.mjs → 01_core_security/omni-router/env_loader.js
- `main()` --calls--> `OmniRouter`  [EXTRACTED]
  v0id_daily_routine.mjs → 01_core_security/omni-router/router.js
- `validateMcpConfig()` --calls--> `analyzeCommand()`  [EXTRACTED]
  02_plugins_automations_rules/mcp-gateway/mcp_client.js → 01_core_security/security-guard/guard.js
- `runScheduledFlows()` --calls--> `analyzeCommand()`  [EXTRACTED]
  v0id_daily_routine.mjs → 01_core_security/security-guard/guard.js
- `formatMcpToolOutput()` --calls--> `redactSecrets()`  [EXTRACTED]
  02_plugins_automations_rules/mcp-gateway/mcp_client.js → 01_core_security/security-guard/guard.js

## Import Cycles
- None detected.

## Communities (47 total, 17 thin omitted)

### Community 0 - "CodeGameStudioView.tsx"
Cohesion: 0.15
Nodes (16): IntegratedTerminalDrawer(), IntegratedTerminalDrawerProps, formatSize(), PreviewState, ProjectFileTree(), ProjectFileTreeProps, RepoFileItem, TreeNode (+8 more)

### Community 1 - "GlobalChatView.tsx"
Cohesion: 0.17
Nodes (28): ChatComposer(), ChatComposerProps, ChatMessageList(), ChatMessageListProps, QuickPromptItem, ChatSidebar(), ChatSidebarProps, AttachedFile (+20 more)

### Community 3 - "omni_router.test.js"
Cohesion: 0.07
Nodes (39): CANONICAL_ENV_PATH, __dirname, loadEnv(), mergeEnvContent(), parseEnvContent(), reloadEnv(), __dirname, Gatekeeper (+31 more)

### Community 4 - "package.json"
Cohesion: 0.06
Nodes (24): agent, rl, safeEqual(), V0idWSServer, bin, v0id, dependencies, ws (+16 more)

### Community 5 - "v0idServer.ts"
Cohesion: 0.05
Nodes (104): next, DAILY_LOG_FILE, DAILY_PID_FILE, ensureInAppCronTicker(), execFileAsync, getWindowsDailyTaskStatus(), isDailyRoutineRunning(), isFlowDue() (+96 more)

### Community 6 - "🌑 V0ID OS — BLUEPRINT MESTRE & ESPECIFICAÇÃO OFICIAL (v4.0 FINAL)"
Cohesion: 0.22
Nodes (8): 1. COMO O V0ID FUNCIONA (RESUMO EXECUTIVO EM 5 PASSOS), 2. DIAGRAMA GERAL UNIFICADO DO SISTEMA (v4.0), 3. DESENHO DAS TELAS: OS 16 APPS (PS5 UI) + OS ESTÚDIOS (3 COLUNAS), 4. ESTRUTURA MODULAR DE PASTAS (`c:\V0id\`), 5. PROMPT DE PARTIDA (PARA COLAR NO ANTIGRAVITY OU NO `agy` CLI), Tela 1: O Launcher Principal (Estilo PS5 / Apple TV), Tela 2: Interior de Qualquer Estúdio (As 3 Colunas), 🌑 V0ID OS — BLUEPRINT MESTRE & ESPECIFICAÇÃO OFICIAL (v4.0 FINAL)

### Community 7 - "remoteAuth.ts"
Cohesion: 0.32
Nodes (4): extractHostWithoutPort(), isTailscaleIp(), isTailscaleOrigin(), MIN_REMOTE_TOKEN_LENGTH

### Community 8 - "🌑 V0ID OS"
Cohesion: 0.06
Nodes (32): [CICLO DE AUDITORIA] 2026-10-26T02:37:26.445Z, [CICLO DE AUDITORIA] 2026-10-26T02:55:06.270Z, [CICLO DE AUDITORIA] 2026-10-26T02:55:52.445Z, [CICLO DE EVOLUÇÃO CONTÍNUA] 2026-10-26T06:09:59.521Z, [CICLO DE EVOLUÇÃO CONTÍNUA] 2026-10-26T06:17:49.491Z, [CICLO DE EVOLUÇÃO CONTÍNUA] 2026-10-26T06:23:42.644Z, [CICLO DE EVOLUÇÃO CONTÍNUA] 2026-10-26T06:26:12.239Z, [CICLO DE EVOLUÇÃO CONTÍNUA] 2026-10-26T06:27:57.041Z (+24 more)

### Community 9 - "ui-launcher/package.json"
Cohesion: 0.06
Nodes (33): autoprefixer, postcss, react-dom, tailwindcss, three, @types/node, @types/react, @types/three (+25 more)

### Community 10 - "🌑 V0ID OS — SOUL (Identidade, Regras & Memória Evolutiva)"
Cohesion: 0.33
Nodes (5): 1. OBJETIVOS CENTRAIS (GOALS), 2. REGRAS FINANCEIRAS & OPERACIONAIS, 3. PADRÕES APRENDIDOS [APPROVED_GOLD], Regras Ativas do Sistema (Sincronizadas), 🌑 V0ID OS — SOUL (Identidade, Regras & Memória Evolutiva)

### Community 11 - "MarkdownRenderer"
Cohesion: 0.16
Nodes (15): isTableSeparator(), MarkdownRenderer(), MarkdownRendererProps, parseTableRow(), renderInline(), sanitizeHref(), ConfiguredProvider, GoldMessage (+7 more)

### Community 14 - "compilerOptions"
Cohesion: 0.12
Nodes (15): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+7 more)

### Community 16 - "v0id_blender_addon.py"
Cohesion: 0.14
Nodes (5): optimize_and_export(), parse_args(), V0ID_OT_ExportGameModel, V0ID_OT_ExportOmniMediaRender, V0ID_PT_MainPanel

### Community 17 - "engine_runtime.js"
Cohesion: 0.07
Nodes (52): V0idAgent, wsServer, hasReaIntent(), BLENDER_ADDON_PATH, BLENDER_PIPELINE_PATH, BLENDER_PORTABLE_URL, BPY_AST_CHECKER_PY, buildSanitizedBlenderEnv() (+44 more)

### Community 18 - "V0ID OS"
Cohesion: 0.08
Nodes (24): 🔒 Arquitetura de Privacidade & Zero-Leak, 🎨 Catálogo dos 14 Estúdios de Produção, 🛠️ Comandos de Desenvolvimento & Testes, 🔑 Configuração de Modelos e Chaves (OmniRoute), 🛠️ Developer Commands & Test Suites, 🌟 Key Features & Architectural Highlights, 📄 License, 🔑 OmniRoute Model Routing & Free Tiers (+16 more)

### Community 19 - "v0id_token_budget_loop.mjs"
Cohesion: 0.16
Nodes (17): runSelfHealing(), captureAllScenes(), OUTPUT_DIR, EdgeCDPClient, REPORT_FILE, runInteractiveTest(), SCENES, appendLog() (+9 more)

### Community 24 - "StudioView.tsx"
Cohesion: 0.14
Nodes (26): BlackHoleIcon(), AutoForgeView(), AutomationsView(), CoreSoulView(), MarketingAgencyView(), OmniMediaStudioView(), buildDefaultArgsTemplate(), McpPreset (+18 more)

### Community 25 - "mcp_client.js"
Cohesion: 0.06
Nodes (48): checkFileAccess(), callMcpTool(), compactMcpJson(), connectMcpServer(), disconnectAllMcpServers(), disconnectMcpServer(), ensureReaConnected(), expandV0idVars() (+40 more)

### Community 26 - "tools.js"
Cohesion: 0.11
Nodes (18): __dirname, EDGE_PATHS, flowBridge, PROFILE_DIR, ROOT_DIR, BROWSER_PATHS, createSnapshot(), execAsync (+10 more)

### Community 27 - "v0id_daily_routine.mjs"
Cohesion: 0.12
Nodes (32): scanUntrustedContent(), evaluateProposalSecurity(), evaluateSecurityPosture(), GUARDRAIL_SYMBOLS, PATCH_EXTRA_BLOCK_RULES, PROTECTED_SECURITY_FILES, runNpmAudit(), runStaticSecurityAudit() (+24 more)

### Community 29 - "generate_multi_res_icon.mjs"
Cohesion: 0.29
Nodes (3): pngEntries, sizes, TEMP_DIR

### Community 30 - "GameStudioEngineView.tsx"
Cohesion: 0.13
Nodes (16): EMPTY_WS, EngineInstallState, GameStudioEngineView(), GodotRunState, GodotWorkspace, Model3DViewer, ParsedTscn, ParsedTscnNode (+8 more)

### Community 31 - "react"
Cohesion: 0.11
Nodes (14): react, BlackHoleIconProps, ToolItem, CheckpointItem, DailyConfig, DailyRunItem, PersistedFlow, ProposalItem (+6 more)

### Community 35 - "middleware.ts"
Cohesion: 0.28
Nodes (8): applySecurityHeaders(), BODY_MUTATING_METHODS, BODYLESS_POST_ROUTES, checkRateLimit(), config, HEAVY_API_PREFIXES, middleware(), MUTATING_METHODS

### Community 37 - "local_engine.js"
Cohesion: 0.16
Nodes (22): deleteLocalModel(), __dirname, downloadLlamaRuntimeSync(), downloadModelSync(), execFileAsync, findLlamaServer(), getLocalEngineStatus(), listLocalGgufModels() (+14 more)

### Community 39 - "agent.test.js"
Cohesion: 0.16
Nodes (12): analyzeCommand(), decodeEncodedPowerShell(), __dirname, snapDir, snapsBefore, testNexus, tmpRoot, V0ID_ROOT (+4 more)

### Community 40 - "nexus.js"
Cohesion: 0.08
Nodes (24): child, __dirname, EDGE_PATH, EDGE_PATHS, PROFILE_DIR, DB_PATH, __dirname, nexus (+16 more)

### Community 41 - "guard.js"
Cohesion: 0.07
Nodes (28): APPROVAL_COMMAND_RULES, BLOCKED_COMMAND_RULES, BLOCKED_READ_PATTERNS, BLOCKED_WRITE_PATTERNS, computeAuditHash(), isEnvSecretFile(), isPrivateOrReservedIp(), maskEnvContent() (+20 more)

### Community 45 - "v0id_autonomous_evolution_loop.mjs"
Cohesion: 0.67
Nodes (3): appendLog(), LOG_FILE, runEvolutionCycle()

### Community 47 - "redactSecrets"
Cohesion: 0.43
Nodes (4): redactSecrets(), distillLearningDeterministic(), reflectOnGold(), STOP_TAGS

## Knowledge Gaps
- **10 isolated node(s):** `speed`, `react-dom`, `v0id-os`, `@types/node`, `@types/react` (+5 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 449 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **17 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `next` connect `v0idServer.ts` to `_error.tsx`, `middleware.ts`, `_app.tsx`, `ui-launcher/package.json`, `GameStudioEngineView.tsx`, `react`?**
  _High betweenness centrality (0.272) - this node is a cross-community bridge._
- **What connects `speed`, `react-dom`, `v0id-os` to the rest of the system?**
  _10 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `CodeGameStudioView.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.14761904761904762 - nodes in this community are weakly interconnected._
- **Why does `NexusDB` connect `NexusDB` to `.getProject`, `.clearHibernation`, `.constructor`, `agent.test.js`, `nexus.js`, `guard.js`, `.enqueueTask`, `.getDailyConfig`, `.getProposal`, `redactSecrets`, `tools.js`?**
  _High betweenness centrality (0.118) - this node is a cross-community bridge._
- **Should `NexusDB` be split into smaller, more focused modules?**
  _Cohesion score 0.038461538461538464 - nodes in this community are weakly interconnected._
- **Why does `react` connect `react` to `CodeGameStudioView.tsx`, `GlobalChatView.tsx`, `_error.tsx`, `ui-launcher/package.json`, `MarkdownRenderer`, `StudioView.tsx`, `GameStudioEngineView.tsx`?**
  _High betweenness centrality (0.108) - this node is a cross-community bridge._
- **Should `omni_router.test.js` be split into smaller, more focused modules?**
  _Cohesion score 0.07291666666666667 - nodes in this community are weakly interconnected._