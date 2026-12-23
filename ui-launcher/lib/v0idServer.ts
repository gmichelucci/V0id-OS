import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const V0ID_ROOT = fs.existsSync(path.resolve(process.cwd(), 'V0ID_SPEC.md'))
  ? process.cwd()
  : path.resolve(process.cwd(), '..');

export const VAULT_ROOT = path.join(V0ID_ROOT, 'projetos');
export const SPEC_PATH = fs.existsSync(path.join(V0ID_ROOT, 'V0ID_SPEC.md'))
  ? path.join(V0ID_ROOT, 'V0ID_SPEC.md')
  : path.join(V0ID_ROOT, 'v0id_master_blueprint_spec.md');
export const SOUL_PATH = path.join(V0ID_ROOT, 'SOUL.md');
export const ENV_PATH = path.join(V0ID_ROOT, '.env');
export const GENERATED_DIR = path.join(V0ID_ROOT, 'ui-launcher', 'public', 'generated');

const dynamicImport = new Function('specifier', 'return import(specifier)');
const g = globalThis as any;

export async function getNexus() {
  if (!g.__v0idNexusInstance) {
    const nexusUrl = pathToFileURL(path.join(V0ID_ROOT, '03_chat_projects_nexus', 'nexus-db', 'nexus.js')).href;
    const mod = await dynamicImport(nexusUrl);
    g.__v0idNexusInstance = mod.nexus;
  }
  return g.__v0idNexusInstance;
}

export async function getEnvModule() {
  if (!g.__v0idEnvModule) {
    const envUrl = pathToFileURL(path.join(V0ID_ROOT, '01_core_security', 'omni-router', 'env_loader.js')).href;
    g.__v0idEnvModule = await dynamicImport(envUrl);
  }
  return g.__v0idEnvModule;
}

export async function getToolsModule() {
  if (!g.__v0idToolsModule) {
    const toolsUrl = pathToFileURL(path.join(V0ID_ROOT, '01_core_security', 'v0id-cli', 'tools.js')).href;
    g.__v0idToolsModule = await dynamicImport(toolsUrl);
  }
  return g.__v0idToolsModule;
}

export async function getRouterModule() {
  if (!g.__v0idRouterModule) {
    const routerUrl = pathToFileURL(path.join(V0ID_ROOT, '01_core_security', 'omni-router', 'index.js')).href;
    g.__v0idRouterModule = await dynamicImport(routerUrl);
  }
  return g.__v0idRouterModule;
}

export async function getGuardModule() {
  if (!g.__v0idGuardModule) {
    const guardUrl = pathToFileURL(path.join(V0ID_ROOT, '01_core_security', 'security-guard', 'guard.js')).href;
    g.__v0idGuardModule = await dynamicImport(guardUrl);
  }
  return g.__v0idGuardModule;
}

export async function getScannerModule() {
  if (!g.__v0idScannerModule) {
    const scannerUrl = pathToFileURL(path.join(V0ID_ROOT, '01_core_security', 'security-guard', 'scanner.js')).href;
    g.__v0idScannerModule = await dynamicImport(scannerUrl);
  }
  return g.__v0idScannerModule;
}

export async function getAgentModule() {
  if (!g.__v0idAgentModule) {
    const agentUrl = pathToFileURL(path.join(V0ID_ROOT, '01_core_security', 'v0id-cli', 'agent.js')).href;
    g.__v0idAgentModule = await dynamicImport(agentUrl);
  }
  return g.__v0idAgentModule;
}

export async function getFlowBridgeModule() {
  if (!g.__v0idFlowBridgeModule) {
    const flowUrl = pathToFileURL(path.join(V0ID_ROOT, '01_core_security', 'flow-bridge', 'flow_client.js')).href;
    g.__v0idFlowBridgeModule = await dynamicImport(flowUrl);
  }
  return g.__v0idFlowBridgeModule;
}

export async function getGameRuntimeModule() {
  if (!g.__v0idGameRuntimeModule) {
    const rtUrl = pathToFileURL(path.join(V0ID_ROOT, '04_studios_tools', 'game-studio', 'engine_runtime.js')).href;
    g.__v0idGameRuntimeModule = await dynamicImport(rtUrl);
  }
  return g.__v0idGameRuntimeModule;
}

export async function getMcpClientModule() {
  if (!g.__v0idMcpClientModule) {
    const mcpUrl = pathToFileURL(path.join(V0ID_ROOT, '02_plugins_automations_rules', 'mcp-gateway', 'mcp_client.js')).href;
    g.__v0idMcpClientModule = await dynamicImport(mcpUrl);
  }
  return g.__v0idMcpClientModule;
}

export async function getJulesModule() {
  if (!g.__v0idJulesModule) {
    const julesUrl = pathToFileURL(path.join(V0ID_ROOT, '01_core_security', 'omni-router', 'jules.js')).href;
    g.__v0idJulesModule = await dynamicImport(julesUrl);
  }
  return g.__v0idJulesModule;
}

export async function getLocalEngineModule() {
  if (!g.__v0idLocalEngineModule) {
    const leUrl = pathToFileURL(path.join(V0ID_ROOT, '01_core_security', 'omni-router', 'local_engine.js')).href;
    g.__v0idLocalEngineModule = await dynamicImport(leUrl);
  }
  return g.__v0idLocalEngineModule;
}

export async function resolveProjectDir(projectId?: string): Promise<string | null> {
  const cleanId = String(projectId || 'global').toLowerCase().trim();
  if (cleanId === 'global' || cleanId === 'geral') return null;
  if (cleanId === 'v0id') return V0ID_ROOT;
  const nexus = await getNexus();
  const root = nexus.getProjectRoot(cleanId);
  if (root && fs.existsSync(root)) return root;
  const fallback = path.join(VAULT_ROOT, cleanId);
  return fs.existsSync(fallback) ? fallback : null;
}

export function safeResolve(baseDir: string, ...segments: string[]): string | null {
  const root = path.resolve(baseDir);
  const target = path.resolve(root, ...segments);
  const rel = path.relative(root, target);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return target;
}

export const DEFAULT_SYSTEM_RULES = {
  ponytail: true,
  cavemanMode: false,
  uncensoredMode: false,
  promptImprover: true,
  forceAgy: false,
  graphify: true,
  rtkSlim: true
};

export async function seedDefaultPluginsIfEmpty(nexus: any) {
  const existing = nexus.getPlugins();
  if (existing && existing.length > 0) return existing;

  const reaMcpPath = path.join(V0ID_ROOT, '02_plugins_automations_rules', 'mcp-gateway', 'rea-mcp.json');
  let reaConfig = '{}';
  try {
    if (fs.existsSync(reaMcpPath)) reaConfig = fs.readFileSync(reaMcpPath, 'utf8');
  } catch {}

  const seeds = [
    {
      id: 'omniroute-core',
      name: 'OmniRoute Multi-LLM & IA Local',
      description: 'Roteador nativo com fallback Gemini/Groq/Cerebras/OpenRouter e descoberta Ollama/LM Studio.',
      category: 'core',
      source_url: 'local://01_core_security/omni-router',
      config_json: JSON.stringify({ tiers: 5, localDiscovery: true }),
      enabled: 1
    },
    {
      id: 'v0id-tools-engine',
      name: 'V0id Deterministic Tools (15 Tools)',
      description: 'Leitura/escrita com snapshots, search_code, terminal com approval gate, browser headless e mídia.',
      category: 'core',
      source_url: 'local://01_core_security/v0id-cli/tools.js',
      config_json: JSON.stringify({ toolCount: 15, snapshots: true }),
      enabled: 1
    },
    {
      id: 'graphify-ast',
      name: 'Graphify AST Knowledge Graph',
      description: 'Grafo de conhecimento local (graphify-out/graph.json) usado para autocompletar #símbolos e queries.',
      category: 'mcp',
      source_url: 'local://graphify-out',
      config_json: JSON.stringify({ graphFile: 'graphify-out/graph.json' }),
      enabled: 1
    },
    {
      id: 'rea-reverse-mcp',
      name: 'REA Reverse Engineering MCP',
      description: 'Gateway MCP local configurado em 02_plugins_automations_rules/mcp-gateway/rea-mcp.json.',
      category: 'mcp',
      source_url: 'local://02_plugins_automations_rules/mcp-gateway/rea-mcp.json',
      config_json: reaConfig,
      enabled: 1
    },
    {
      id: 'google-flow-bridge',
      name: 'Google Flow CDP Bridge (Nano Banana)',
      description: 'Ponte CDP Edge (:9222) para geração de imagens Nano Banana e leitura de créditos reais.',
      category: 'media',
      source_url: 'local://01_core_security/flow-bridge/flow_client.js',
      config_json: JSON.stringify({ cdpPort: 9222 }),
      enabled: 1
    }
  ];

  for (const s of seeds) {
    nexus.upsertPlugin(s);
  }
  return nexus.getPlugins();
}
