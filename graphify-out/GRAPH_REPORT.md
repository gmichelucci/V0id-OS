# Graph Report - V0id  (2026-12-27)

## Corpus Check
- 97 files · ~201,283 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 21 file(s) not represented in the graph (top: .bat 6, (none) 4, .ico 3)

## Summary
- 885 nodes · 1804 edges · 49 communities (34 shown, 15 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 16 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- CodeGameStudioView.tsx
- GlobalChatView.tsx
- NexusDB
- omni_router.test.js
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
- ref_node_url
- VISUAL_INSPECTION_REPORT.md
- INTERACTIVE_TEST_REPORT.md
- SCENES_INDEX.md
- v0id_engine.cpp
- StudioView.tsx
- mcp_client.js
- tools.js
- v0id_daily_routine.mjs
- StdioMcpConnection
- StudioView
- GameStudioEngineView.tsx
- PluginsMcpAuditView.tsx
- react
- middleware.ts
- local_engine.js
- scanner.js
- ref_node_path
- ref_node_fs
- v0id_token_budget_loop.mjs
- EdgeCDPClient
- setup.js
- generate_multi_res_icon.mjs
- v0id_autonomous_evolution_loop.mjs

## God Nodes (most connected - your core abstractions)
1. `NexusDB` - 72 edges
2. `🌑 V0ID OS — LOG DE EVOLUÇÃO AUTÔNOMA E AUTO-CURA` - 31 edges
3. `react` - 27 edges
4. `resolveProjectDir()` - 24 edges
5. `getNexus()` - 23 edges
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
- `runScheduledFlows()` --calls--> `analyzeCommand()`  [EXTRACTED]
  v0id_daily_routine.mjs → 01_core_security/security-guard/guard.js
- `runHealthAndSecurityScan()` --calls--> `runStaticSecurityAudit()`  [EXTRACTED]
  v0id_daily_routine.mjs → 01_core_security/security-guard/scanner.js
- `runSelfImprovementProposals()` --calls--> `evaluateProposalSecurity()`  [EXTRACTED]
  v0id_daily_routine.mjs → 01_core_security/security-guard/scanner.js

## Import Cycles
- None detected.

## Communities (49 total, 15 thin omitted)

### Community 0 - "CodeGameStudioView.tsx"
Cohesion: 0.24
Nodes (9): IntegratedTerminalDrawer(), IntegratedTerminalDrawerProps, buildFileTree(), CodeGameStudioView(), ProjectFile, TreeNode, SnapshotItem, VisualDiffModal() (+1 more)

### Community 1 - "GlobalChatView.tsx"
Cohesion: 0.14
Nodes (16): buildTree(), formatSize(), PreviewState, ProjectFileTree(), ProjectFileTreeProps, RepoFileItem, TreeNode, AttachedFile (+8 more)

### Community 3 - "omni_router.test.js"
Cohesion: 0.09
Nodes (35): CANONICAL_ENV_PATH, loadEnv(), reloadEnv(), __dirname, Gatekeeper, V0ID_ROOT, findRes, gatekeeper (+27 more)

### Community 4 - "package.json"
Cohesion: 0.10
Nodes (19): bin, v0id, dependencies, ws, description, name, scripts, capture (+11 more)

### Community 5 - "v0idServer.ts"
Cohesion: 0.06
Nodes (91): next, DAILY_LOG_FILE, DAILY_PID_FILE, ensureInAppCronTicker(), execFileAsync, getWindowsDailyTaskStatus(), isDailyRoutineRunning(), isFlowDue() (+83 more)

### Community 6 - "🌑 V0ID OS — BLUEPRINT MESTRE & ESPECIFICAÇÃO OFICIAL (v4.0 FINAL)"
Cohesion: 0.22
Nodes (8): 1. COMO O V0ID FUNCIONA (RESUMO EXECUTIVO EM 5 PASSOS), 2. DIAGRAMA GERAL UNIFICADO DO SISTEMA (v4.0), 3. DESENHO DAS TELAS: OS 16 APPS (PS5 UI) + OS ESTÚDIOS (3 COLUNAS), 4. ESTRUTURA MODULAR DE PASTAS (`c:\V0id\`), 5. PROMPT DE PARTIDA (PARA COLAR NO ANTIGRAVITY OU NO `agy` CLI), Tela 1: O Launcher Principal (Estilo PS5 / Apple TV), Tela 2: Interior de Qualquer Estúdio (As 3 Colunas), 🌑 V0ID OS — BLUEPRINT MESTRE & ESPECIFICAÇÃO OFICIAL (v4.0 FINAL)

### Community 7 - "🌑 V0ID OS — BLUEPRINT MESTRE & ESPECIFICAÇÃO OFICIAL (v4.0 FINAL)"
Cohesion: 0.22
Nodes (8): 1. COMO O V0ID FUNCIONA (RESUMO EXECUTIVO EM 5 PASSOS), 2. DIAGRAMA GERAL UNIFICADO DO SISTEMA (v4.0), 3. DESENHO DAS TELAS: OS 16 APPS (PS5 UI) + OS ESTÚDIOS (3 COLUNAS), 4. ESTRUTURA MODULAR DE PASTAS (`c:\V0id\`), 5. PROMPT DE PARTIDA (PARA COLAR NO ANTIGRAVITY OU NO `agy` CLI), Tela 1: O Launcher Principal (Estilo PS5 / Apple TV), Tela 2: Interior de Qualquer Estúdio (As 3 Colunas), 🌑 V0ID OS — BLUEPRINT MESTRE & ESPECIFICAÇÃO OFICIAL (v4.0 FINAL)

### Community 8 - "🌑 V0ID OS"
Cohesion: 0.06
Nodes (31): [CICLO DE AUDITORIA] 2026-10-26T02:37:26.445Z, [CICLO DE AUDITORIA] 2026-10-26T02:55:06.270Z, [CICLO DE AUDITORIA] 2026-10-26T02:55:52.445Z, [CICLO DE EVOLUÇÃO CONTÍNUA] 2026-10-26T06:09:59.521Z, [CICLO DE EVOLUÇÃO CONTÍNUA] 2026-10-26T06:17:49.491Z, [CICLO DE EVOLUÇÃO CONTÍNUA] 2026-10-26T06:23:42.644Z, [CICLO DE EVOLUÇÃO CONTÍNUA] 2026-10-26T06:26:12.239Z, [CICLO DE EVOLUÇÃO CONTÍNUA] 2026-10-26T06:27:57.041Z (+23 more)

### Community 9 - "ui-launcher/package.json"
Cohesion: 0.06
Nodes (32): autoprefixer, postcss, react-dom, remotion, @remotion/cli, tailwindcss, @types/node, @types/react (+24 more)

### Community 10 - "🌑 V0ID OS — SOUL (Identidade, Regras & Memória Evolutiva)"
Cohesion: 0.33
Nodes (5): 1. OBJETIVOS CENTRAIS (GOALS), 2. REGRAS FINANCEIRAS & OPERACIONAIS, 3. PADRÕES APRENDIDOS [APPROVED_GOLD], Regras Ativas do Sistema (Sincronizadas), 🌑 V0ID OS — SOUL (Identidade, Regras & Memória Evolutiva)

### Community 11 - "MarkdownRenderer"
Cohesion: 0.16
Nodes (16): isTableSeparator(), MarkdownRenderer(), MarkdownRendererProps, parseTableRow(), renderInline(), sanitizeHref(), ExecutiveStudioView(), FinanceEntry (+8 more)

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

### Community 19 - "ref_node_url"
Cohesion: 0.20
Nodes (9): child, __dirname, EDGE_PATH, EDGE_PATHS, PROFILE_DIR, logFail(), logPass(), results (+1 more)

### Community 24 - "StudioView.tsx"
Cohesion: 0.19
Nodes (9): AutoForgeView(), ToolItem, GitCmd, RepositoryView(), Finding, PostureCheck, SecurityEvent, SecurityView() (+1 more)

### Community 25 - "mcp_client.js"
Cohesion: 0.07
Nodes (33): analyzeCommand(), __dirname, V0ID_ROOT, V0idAgent, agent, rl, wsServer, tools (+25 more)

### Community 26 - "tools.js"
Cohesion: 0.06
Nodes (27): __dirname, EDGE_PATHS, flowBridge, GoogleFlowBridge, PROFILE_DIR, ROOT_DIR, snapDir, snapsBefore (+19 more)

### Community 27 - "v0id_daily_routine.mjs"
Cohesion: 0.05
Nodes (53): APPROVAL_COMMAND_RULES, BLOCKED_COMMAND_RULES, BLOCKED_READ_PATTERNS, BLOCKED_WRITE_PATTERNS, checkFileAccess(), computeAuditHash(), decodeEncodedPowerShell(), isEnvSecretFile() (+45 more)

### Community 29 - "StudioView"
Cohesion: 0.19
Nodes (14): BlackHoleIcon(), BlackHoleIconProps, AutomationsView(), ConfiguredProvider, CoreSoulView(), GoldMessage, ProviderMetric, GlobalChatView() (+6 more)

### Community 30 - "GameStudioEngineView.tsx"
Cohesion: 0.10
Nodes (20): three, MeshStats, Model3DViewerProps, EMPTY_WS, EngineInstallState, GameStudioEngineView(), GodotRunState, GodotWorkspace (+12 more)

### Community 31 - "PluginsMcpAuditView.tsx"
Cohesion: 0.27
Nodes (8): buildDefaultArgsTemplate(), McpPreset, McpRuntimeState, McpToolSchema, PersistedPlugin, PluginsMcpAuditView(), PluginsRulesView(), RULE_DEFS

### Community 33 - "react"
Cohesion: 0.15
Nodes (8): react, CheckpointItem, DailyConfig, DailyRunItem, PersistedFlow, ProposalItem, WindowsTaskStatus, ErrorProps

### Community 35 - "middleware.ts"
Cohesion: 0.38
Nodes (6): applySecurityHeaders(), checkRateLimit(), config, HEAVY_API_PREFIXES, middleware(), MUTATING_METHODS

### Community 37 - "local_engine.js"
Cohesion: 0.15
Nodes (21): deleteLocalModel(), __dirname, downloadLlamaRuntimeSync(), downloadModelSync(), execFileAsync, findLlamaServer(), getLocalEngineStatus(), listLocalGgufModels() (+13 more)

### Community 39 - "scanner.js"
Cohesion: 0.19
Nodes (12): evaluateProposalSecurity(), GUARDRAIL_SYMBOLS, PATCH_EXTRA_BLOCK_RULES, PROTECTED_SECURITY_FILES, runStaticSecurityAudit(), SCAN_EXTS, scanCodeContent(), SECURITY_RULES (+4 more)

### Community 40 - "ref_node_path"
Cohesion: 0.23
Nodes (7): __dirname, mergeEnvContent(), parseEnvContent(), DB_PATH, __dirname, dbFile, tmpDir

### Community 41 - "ref_node_fs"
Cohesion: 0.29
Nodes (6): OUTPUT_DIR, SCENES, REPORT_FILE, REPORT_FILE, runVisualInspection(), SCENES_DIR

### Community 42 - "v0id_token_budget_loop.mjs"
Cohesion: 0.33
Nodes (9): appendLog(), LOG_FILE, logLive(), main(), PID_FILE, RUNNER_LOG, runSingleCycle(), shouldStop() (+1 more)

### Community 45 - "EdgeCDPClient"
Cohesion: 0.53
Nodes (3): captureAllScenes(), EdgeCDPClient, runInteractiveTest()

### Community 46 - "setup.js"
Cohesion: 0.29
Nodes (6): __dirname, envExamplePath, envPath, generatedDir, [major, minor], UI_DIR

### Community 47 - "generate_multi_res_icon.mjs"
Cohesion: 0.33
Nodes (3): pngEntries, sizes, TEMP_DIR

### Community 48 - "v0id_autonomous_evolution_loop.mjs"
Cohesion: 0.67
Nodes (3): appendLog(), LOG_FILE, runEvolutionCycle()

## Knowledge Gaps
- **11 isolated node(s):** `speed`, `@remotion/cli`, `react-dom`, `remotion`, `@types/node` (+6 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 443 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **15 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `next` connect `v0idServer.ts` to `react`, `middleware.ts`, `_app.tsx`, `ui-launcher/package.json`, `GameStudioEngineView.tsx`?**
  _High betweenness centrality (0.258) - this node is a cross-community bridge._
- **What connects `speed`, `@remotion/cli`, `react-dom` to the rest of the system?**
  _11 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `GlobalChatView.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.1437908496732026 - nodes in this community are weakly interconnected._
- **Why does `NexusDB` connect `NexusDB` to `.getProject`, `.clearHibernation`, `.constructor`, `ref_node_path`, `.getDailyConfig`, `.getProposal`, `tools.js`, `v0id_daily_routine.mjs`?**
  _High betweenness centrality (0.121) - this node is a cross-community bridge._
- **Should `NexusDB` be split into smaller, more focused modules?**
  _Cohesion score 0.038461538461538464 - nodes in this community are weakly interconnected._
- **Why does `react` connect `react` to `CodeGameStudioView.tsx`, `GlobalChatView.tsx`, `ui-launcher/package.json`, `MarkdownRenderer`, `StudioView.tsx`, `StudioView`, `GameStudioEngineView.tsx`, `PluginsMcpAuditView.tsx`?**
  _High betweenness centrality (0.101) - this node is a cross-community bridge._
- **Should `omni_router.test.js` be split into smaller, more focused modules?**
  _Cohesion score 0.08780841799709724 - nodes in this community are weakly interconnected._