# Graph Report - V0id  (2026-12-26)

## Corpus Check
- 99 files · ~225,712 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 21 file(s) not represented in the graph (top: .bat 6, (none) 4, .ico 3)

## Summary
- 899 nodes · 1841 edges · 52 communities (36 shown, 16 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 16 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- CodeGameStudioView.tsx
- GlobalChatView.tsx
- NexusDB
- providers.js
- package.json
- v0idServer.ts
- 🌑 V0ID OS — BLUEPRINT MESTRE & ESPECIFICAÇÃO OFICIAL (v4.0 FINAL)
- 🌑 V0ID OS — BLUEPRINT MESTRE & ESPECIFICAÇÃO OFICIAL (v4.0 FINAL)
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
- JulesDrawer.tsx
- mcp_client.js
- tools.js
- v0id_daily_routine.mjs
- GoogleFlowBridge
- react
- GameStudioEngineView.tsx
- PluginsMcpAuditView.tsx
- ProjectFileTree.tsx
- middleware.ts
- local_engine.js
- guard.js
- guard.test.js
- redactSecrets
- scanner.js
- omni_router.test.js
- cli.js
- computeAuditHash
- setup.js
- agent.test.js
- Gatekeeper
- index.js
- flow_client.js

## God Nodes (most connected - your core abstractions)
1. `NexusDB` - 72 edges
2. `🌑 V0ID OS — LOG DE EVOLUÇÃO AUTÔNOMA E AUTO-CURA` - 30 edges
3. `react` - 28 edges
4. `getNexus()` - 25 edges
5. `resolveProjectDir()` - 24 edges
6. `MarkdownRenderer()` - 20 edges
7. `getToolsModule()` - 20 edges
8. `next` - 19 edges
9. `getGodotBlenderToolRuntime()` - 18 edges
10. `StudioView()` - 18 edges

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

## Communities (52 total, 16 thin omitted)

### Community 0 - "CodeGameStudioView.tsx"
Cohesion: 0.24
Nodes (9): IntegratedTerminalDrawer(), IntegratedTerminalDrawerProps, buildFileTree(), CodeGameStudioView(), ProjectFile, TreeNode, SnapshotItem, VisualDiffModal() (+1 more)

### Community 1 - "GlobalChatView.tsx"
Cohesion: 0.13
Nodes (19): BlackHoleIcon(), BlackHoleIconProps, AutomationsView(), CheckpointItem, DailyConfig, DailyRunItem, PersistedFlow, ProposalItem (+11 more)

### Community 3 - "providers.js"
Cohesion: 0.27
Nodes (11): __dirname, V0ID_ROOT, callAgyCli(), callGemini(), callOpenAICompatible(), discoverLocalModels(), isAgyAvailable(), isLocalOrLanUrl() (+3 more)

### Community 4 - "package.json"
Cohesion: 0.10
Nodes (19): bin, v0id, dependencies, ws, description, name, scripts, capture (+11 more)

### Community 5 - "v0idServer.ts"
Cohesion: 0.06
Nodes (92): next, DAILY_LOG_FILE, DAILY_PID_FILE, ensureInAppCronTicker(), execFileAsync, getWindowsDailyTaskStatus(), isDailyRoutineRunning(), isFlowDue() (+84 more)

### Community 6 - "🌑 V0ID OS — BLUEPRINT MESTRE & ESPECIFICAÇÃO OFICIAL (v4.0 FINAL)"
Cohesion: 0.22
Nodes (8): 1. COMO O V0ID FUNCIONA (RESUMO EXECUTIVO EM 5 PASSOS), 2. DIAGRAMA GERAL UNIFICADO DO SISTEMA (v4.0), 3. DESENHO DAS TELAS: OS 16 APPS (PS5 UI) + OS ESTÚDIOS (3 COLUNAS), 4. ESTRUTURA MODULAR DE PASTAS (`c:\V0id\`), 5. PROMPT DE PARTIDA (PARA COLAR NO ANTIGRAVITY OU NO `agy` CLI), Tela 1: O Launcher Principal (Estilo PS5 / Apple TV), Tela 2: Interior de Qualquer Estúdio (As 3 Colunas), 🌑 V0ID OS — BLUEPRINT MESTRE & ESPECIFICAÇÃO OFICIAL (v4.0 FINAL)

### Community 7 - "🌑 V0ID OS — BLUEPRINT MESTRE & ESPECIFICAÇÃO OFICIAL (v4.0 FINAL)"
Cohesion: 0.22
Nodes (8): 1. COMO O V0ID FUNCIONA (RESUMO EXECUTIVO EM 5 PASSOS), 2. DIAGRAMA GERAL UNIFICADO DO SISTEMA (v4.0), 3. DESENHO DAS TELAS: OS 16 APPS (PS5 UI) + OS ESTÚDIOS (3 COLUNAS), 4. ESTRUTURA MODULAR DE PASTAS (`c:\V0id\`), 5. PROMPT DE PARTIDA (PARA COLAR NO ANTIGRAVITY OU NO `agy` CLI), Tela 1: O Launcher Principal (Estilo PS5 / Apple TV), Tela 2: Interior de Qualquer Estúdio (As 3 Colunas), 🌑 V0ID OS — BLUEPRINT MESTRE & ESPECIFICAÇÃO OFICIAL (v4.0 FINAL)

### Community 8 - "🌑 V0ID OS"
Cohesion: 0.06
Nodes (30): [CICLO DE AUDITORIA] 2026-10-26T02:37:26.445Z, [CICLO DE AUDITORIA] 2026-10-26T02:55:06.270Z, [CICLO DE AUDITORIA] 2026-10-26T02:55:52.445Z, [CICLO DE EVOLUÇÃO CONTÍNUA] 2026-10-26T06:09:59.521Z, [CICLO DE EVOLUÇÃO CONTÍNUA] 2026-10-26T06:17:49.491Z, [CICLO DE EVOLUÇÃO CONTÍNUA] 2026-10-26T06:23:42.644Z, [CICLO DE EVOLUÇÃO CONTÍNUA] 2026-10-26T06:26:12.239Z, [CICLO DE EVOLUÇÃO CONTÍNUA] 2026-10-26T06:27:57.041Z (+22 more)

### Community 9 - "ui-launcher/package.json"
Cohesion: 0.06
Nodes (32): autoprefixer, postcss, react-dom, remotion, @remotion/cli, tailwindcss, @types/node, @types/react (+24 more)

### Community 10 - "🌑 V0ID OS — SOUL (Identidade, Regras & Memória Evolutiva)"
Cohesion: 0.33
Nodes (5): 1. OBJETIVOS CENTRAIS (GOALS), 2. REGRAS FINANCEIRAS & OPERACIONAIS, 3. PADRÕES APRENDIDOS [APPROVED_GOLD], Regras Ativas do Sistema (Sincronizadas), 🌑 V0ID OS — SOUL (Identidade, Regras & Memória Evolutiva)

### Community 11 - "MarkdownRenderer"
Cohesion: 0.13
Nodes (18): isTableSeparator(), MarkdownRenderer(), MarkdownRendererProps, parseTableRow(), renderInline(), sanitizeHref(), ConfiguredProvider, GoldMessage (+10 more)

### Community 14 - "compilerOptions"
Cohesion: 0.12
Nodes (15): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+7 more)

### Community 16 - "v0id_blender_addon.py"
Cohesion: 0.14
Nodes (5): optimize_and_export(), parse_args(), V0ID_OT_ExportGameModel, V0ID_OT_ExportOmniMediaRender, V0ID_PT_MainPanel

### Community 17 - "engine_runtime.js"
Cohesion: 0.10
Nodes (43): BLENDER_ADDON_PATH, BLENDER_PIPELINE_PATH, BLENDER_PORTABLE_URL, checkGodotHeadless(), __dirname, downloadAndExtractPortable(), ENGINES_DIR, execFileAsync (+35 more)

### Community 18 - "V0ID OS"
Cohesion: 0.08
Nodes (24): 🔒 Arquitetura de Privacidade & Zero-Leak, 🎨 Catálogo dos 14 Estúdios de Produção, 🛠️ Comandos de Desenvolvimento & Testes, 🔑 Configuração de Modelos e Chaves (OmniRoute), 🛠️ Developer Commands & Test Suites, 🌟 Key Features & Architectural Highlights, 📄 License, 🔑 OmniRoute Model Routing & Free Tiers (+16 more)

### Community 19 - "v0id_token_budget_loop.mjs"
Cohesion: 0.07
Nodes (33): child, __dirname, EDGE_PATH, EDGE_PATHS, PROFILE_DIR, pngEntries, sizes, TEMP_DIR (+25 more)

### Community 24 - "JulesDrawer.tsx"
Cohesion: 0.27
Nodes (8): JulesActivity, JulesDrawer(), JulesSession, JulesSource, sessionShortId(), STATE_STYLE, GitCmd, RepositoryView()

### Community 25 - "mcp_client.js"
Cohesion: 0.06
Nodes (32): __dirname, V0ID_ROOT, V0idAgent, wsServer, BLOCKED_META_HOSTS, callMcpTool(), connectMcpServer(), disconnectMcpServer() (+24 more)

### Community 26 - "tools.js"
Cohesion: 0.17
Nodes (12): BROWSER_PATHS, createSnapshot(), execFileAsync, getActiveProjectRoot(), listSnapshots(), recordSnapshotAfter(), resolveV0idPath(), rollbackSnapshot() (+4 more)

### Community 27 - "v0id_daily_routine.mjs"
Cohesion: 0.16
Nodes (24): scanUntrustedContent(), evaluateSecurityPosture(), runNpmAudit(), runStaticSecurityAudit(), acquireLock(), args, buildUnifiedDiff(), checkJsSyntaxInTemp() (+16 more)

### Community 29 - "react"
Cohesion: 0.14
Nodes (10): react, Finding, PostureCheck, SecurityEvent, V0idLogoBlackHoleBackdrop(), ErrorProps, AppItem, APPS (+2 more)

### Community 30 - "GameStudioEngineView.tsx"
Cohesion: 0.10
Nodes (20): three, MeshStats, Model3DViewerProps, EMPTY_WS, EngineInstallState, GameStudioEngineView(), GodotRunState, GodotWorkspace (+12 more)

### Community 31 - "PluginsMcpAuditView.tsx"
Cohesion: 0.18
Nodes (15): AutoForgeView(), ToolItem, CoreSoulView(), MarketingAgencyView(), buildDefaultArgsTemplate(), McpPreset, McpRuntimeState, McpToolSchema (+7 more)

### Community 33 - "ProjectFileTree.tsx"
Cohesion: 0.32
Nodes (7): buildTree(), formatSize(), PreviewState, ProjectFileTree(), ProjectFileTreeProps, RepoFileItem, TreeNode

### Community 35 - "middleware.ts"
Cohesion: 0.38
Nodes (6): applySecurityHeaders(), checkRateLimit(), config, HEAVY_API_PREFIXES, middleware(), MUTATING_METHODS

### Community 37 - "local_engine.js"
Cohesion: 0.15
Nodes (21): deleteLocalModel(), __dirname, downloadLlamaRuntimeSync(), downloadModelSync(), execFileAsync, findLlamaServer(), getLocalEngineStatus(), listLocalGgufModels() (+13 more)

### Community 38 - "guard.js"
Cohesion: 0.14
Nodes (13): APPROVAL_COMMAND_RULES, BLOCKED_COMMAND_RULES, BLOCKED_READ_PATTERNS, BLOCKED_WRITE_PATTERNS, checkFileAccess(), isEnvSecretFile(), isPrivateOrReservedIp(), maskEnvContent() (+5 more)

### Community 39 - "guard.test.js"
Cohesion: 0.13
Nodes (15): analyzeCommand(), decodeEncodedPowerShell(), blockedCmds, blockedUrls, decoded, editedMasked, encodedShutdown, envRead (+7 more)

### Community 40 - "redactSecrets"
Cohesion: 0.27
Nodes (13): approveJulesPlan(), createJulesSession(), getJulesSession(), isJulesConfigured(), JULES_API_BASE, julesFetch(), listJulesActivities(), listJulesSessions() (+5 more)

### Community 41 - "scanner.js"
Cohesion: 0.14
Nodes (13): evaluateProposalSecurity(), GUARDRAIL_SYMBOLS, PATCH_EXTRA_BLOCK_RULES, PROTECTED_SECURITY_FILES, SCAN_EXTS, scanCodeContent(), SECURITY_RULES, SKIP_DIRS (+5 more)

### Community 42 - "omni_router.test.js"
Cohesion: 0.13
Nodes (14): findRes, gatekeeper, logs, mockServer, providers, rle, router, searchRes (+6 more)

### Community 45 - "cli.js"
Cohesion: 0.19
Nodes (5): agent, rl, safeEqual(), V0idWSServer, ws

### Community 47 - "setup.js"
Cohesion: 0.29
Nodes (6): __dirname, envExamplePath, envPath, generatedDir, [major, minor], UI_DIR

### Community 48 - "agent.test.js"
Cohesion: 0.18
Nodes (8): snapDir, snapsBefore, testNexus, tmpRoot, compressOutput(), DANGEROUS_CMD, pruneOldScreenshots(), tools

### Community 50 - "index.js"
Cohesion: 0.50
Nodes (6): CANONICAL_ENV_PATH, __dirname, loadEnv(), mergeEnvContent(), parseEnvContent(), reloadEnv()

### Community 51 - "flow_client.js"
Cohesion: 0.33
Nodes (5): __dirname, EDGE_PATHS, flowBridge, PROFILE_DIR, ROOT_DIR

## Knowledge Gaps
- **11 isolated node(s):** `speed`, `@remotion/cli`, `react-dom`, `remotion`, `@types/node` (+6 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 444 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **16 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `next` connect `v0idServer.ts` to `ui-launcher/package.json`, `middleware.ts`, `react`, `GameStudioEngineView.tsx`?**
  _High betweenness centrality (0.264) - this node is a cross-community bridge._
- **What connects `speed`, `@remotion/cli`, `react-dom` to the rest of the system?**
  _11 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `GlobalChatView.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.1341991341991342 - nodes in this community are weakly interconnected._
- **Why does `NexusDB` connect `NexusDB` to `.getProject`, `.clearHibernation`, `.constructor`, `guard.test.js`, `redactSecrets`, `scanner.js`, `.getDailyConfig`, `.getProposal`, `computeAuditHash`, `agent.test.js`, `tools.js`?**
  _High betweenness centrality (0.120) - this node is a cross-community bridge._
- **Should `NexusDB` be split into smaller, more focused modules?**
  _Cohesion score 0.038461538461538464 - nodes in this community are weakly interconnected._
- **Why does `react` connect `react` to `CodeGameStudioView.tsx`, `GlobalChatView.tsx`, `ProjectFileTree.tsx`, `ui-launcher/package.json`, `MarkdownRenderer`, `JulesDrawer.tsx`, `GameStudioEngineView.tsx`, `PluginsMcpAuditView.tsx`?**
  _High betweenness centrality (0.110) - this node is a cross-community bridge._
- **Should `package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.1 - nodes in this community are weakly interconnected._