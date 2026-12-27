import assert from 'node:assert';
import http from 'node:http';
import { OmniRouter, Gatekeeper } from './index.js';
import { findLlamaServer, getLocalEngineStatus } from './local_engine.js';
import { RateLimitError, TOOL_DEFINITIONS, discoverLocalModels, findAgyExecutable, isAgyAvailable, getAgyStatus } from './providers.js';
import { tools } from '../v0id-cli/tools.js';
import { nexus } from '../../03_chat_projects_nexus/nexus-db/nexus.js';

console.log('[TEST] Initializing OmniRouter, Gatekeeper & Tools hierarchy verification...');

// 1. Gatekeeper Test: Fast classification and Caveman mode
const gatekeeper = new Gatekeeper();
const simpleCheck = await gatekeeper.process('ping');
assert(simpleCheck.isSimple === true, 'Ping should be simple query');
assert(simpleCheck.directResponse.includes('V0id OS Ativo'), 'Ping should have direct response');
assert(simpleCheck.tier === 'fast_flash', 'Gatekeeper must operate on fast_flash tier');
console.log('[TEST] Gatekeeper fast_flash tier verified.');

const complexCheck = await gatekeeper.process('Crie um endpoint /api/teste e refatore o router.js');
assert(complexCheck.isSimple === false, 'Refactoring query must be marked complex');
assert(complexCheck.complexity === 'complex', 'Complexity must be complex');

const cavemanCheck = await gatekeeper.process('Crie um script', 'Space Tide', { cavemanMode: true });
assert(cavemanCheck.superPrompt.includes('CAVE-MAN MODE'), 'Caveman mode toggle must be respected');
console.log('[TEST] Gatekeeper classification & Caveman mode verified.');

// 2. OmniRouter Model Hierarchy Verification
const logs = [];
const router = new OmniRouter({
  onStatus: (msg) => logs.push(msg)
});

const providers = router.getAvailableProviders();
console.log(`[TEST] Available providers in hierarchy: ${providers.length}`);
providers.forEach((p, idx) => console.log(` [${idx + 1}] Tier ${p.tier} | ${p.name} (${p.model || 'bridge'})`));

// Tier 1 contains Pro / Argon or agy
const tier1 = providers.filter(p => p.tier === 1);
assert(tier1.length > 0, 'Tier 1 (Elite) must contain models');
assert(tier1.some(p => p.model?.includes('pro') || p.type === 'agy_cli'), 'Tier 1 must contain Pro or agy bridge');
console.log('[TEST] Tier 1 (Pro/Argon Elite) verified!');

// Tier 2 contains Flash models
const tier2 = providers.filter(p => p.tier === 2);
assert(tier2.length > 0, 'Tier 2 (Flash) must contain models');
assert(tier2.some(p => p.model?.includes('flash')), 'Tier 2 must contain Flash models');
console.log('[TEST] Tier 2 (Alta Disponibilidade Flash) verified!');

// Tier 3 contains 120B models (Cerebras / Groq) if configured
const tier3 = providers.filter(p => p.tier === 3);
if (process.env.CEREBRAS_API_KEY || process.env.GROQ_API_KEY) {
  assert(tier3.length > 0, 'Tier 3 (120B) must contain models when API key present');
  console.log('[TEST] Tier 3 (120B Ultra-Fast Cerebras/Groq) verified!');
}

// 3. Uncensored route verification
if (process.env.OPENROUTER_API_KEY) {
  const uncensoredProviders = router.getAvailableProviders({ uncensored: true });
  assert(uncensoredProviders.some(p => p.id === 'openrouter_uncensored'), 'Uncensored route must point to uncensored model');
  console.log('[TEST] Uncensored route verified.');
}

// 4. RateLimit & Hibernation Verification
const rle = new RateLimitError('test_prov', 'Too many requests', 2);
assert(rle.isRateLimit === true);
assert(rle.retryAfterSec === 2);

nexus.setHibernation('gemini_test_hier', 500, '429 Rate Limit', 1);
assert(nexus.isProviderHibernating('gemini_test_hier').hibernating === true);
await new Promise(r => setTimeout(r, 600));
assert(nexus.isProviderHibernating('gemini_test_hier') === false);
console.log('[TEST] Hibernation timing & auto-expiration verified.');

// 5. Verification of Tools without RTK-Mutilation
console.log('[TEST] Verifying tools engine...');
const selfContent = tools.read_file({ filePath: 'V0ID_SPEC.md', startLine: 1, endLine: 30 });
assert(selfContent.includes('V0ID OS'), 'read_file must return accurate lines without truncation');
assert(!selfContent.includes('RTK SLIM'), 'read_file must not apply destructive RTK compression to files');

const searchRes = tools.search_code({ query: 'resolveV0idPath' });
assert(searchRes.includes('tools.js'), 'search_code must find resolveV0idPath in tools.js');

const findRes = tools.find_files({ pattern: 'providers.js' });
assert(findRes.includes('providers.js'), 'find_files must locate providers.js');

// TOOL_DEFINITIONS completeness
const toolNames = TOOL_DEFINITIONS.map(t => t.function.name);
assert(toolNames.includes('read_file'));
assert(toolNames.includes('write_file'));
assert(toolNames.includes('apply_diff'));
assert(toolNames.includes('search_code'));
assert(toolNames.includes('find_files'));
assert(toolNames.includes('run_command'));
assert(toolNames.includes('graphify'));
assert(toolNames.includes('generate_image'));
console.log(`[TEST] All ${toolNames.length} native tools registered in TOOL_DEFINITIONS: ${toolNames.join(', ')}`);

// 6. Local AI (Ollama / LM Studio / llama.cpp OpenAI-compatible) End-to-End Verification
console.log('[TEST] Verifying Local AI discovery, routing without API key, and tool-fallback...');
let rejectToolsOnce = false;
const mockServer = http.createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.url === '/v1/models') {
    res.end(JSON.stringify({ data: [{ id: 'qwen2.5-coder:7b' }, { id: 'llava:7b' }] }));
    return;
  }
  if (req.url === '/v1/chat/completions') {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      assert(!req.headers.authorization, 'Local AI must not require Authorization header when no key is set');
      const parsed = JSON.parse(body || '{}');
      if (rejectToolsOnce && parsed.tools) {
        rejectToolsOnce = false;
        res.statusCode = 400;
        res.end(JSON.stringify({ error: { message: 'registry.ollama.ai/library/dolphin does not support tools' } }));
        return;
      }
      if (parsed.tools) {
        res.end(JSON.stringify({
          choices: [{
            message: {
              content: '',
              tool_calls: [{ function: { name: 'list_dir', arguments: '{"dirPath":"."}' } }]
            }
          }]
        }));
      } else {
        res.end(JSON.stringify({ choices: [{ message: { content: 'LOCAL_FALLBACK_OK' } }] }));
      }
    });
    return;
  }
  res.statusCode = 404;
  res.end('{}');
});
await new Promise(resolve => mockServer.listen(0, '127.0.0.1', resolve));
const mockPort = mockServer.address().port;
const mockBase = `http://127.0.0.1:${mockPort}/v1`;
try {
  const disc = await discoverLocalModels(mockBase);
  assert(disc.models.some(m => m.model === 'qwen2.5-coder:7b' && !m.supportsVision), 'must discover local coder model');
  assert(disc.models.some(m => m.model === 'llava:7b' && m.supportsVision), 'must flag local vision model');

  const localRes = await router.route('Liste os arquivos', {
    chatMode: 'local_ai',
    tools: TOOL_DEFINITIONS,
    localModel: { engine: 'Ollama', baseUrl: mockBase, model: 'qwen2.5-coder:7b' }
  });
  assert.strictEqual(localRes.tier, 'local');
  assert.strictEqual(localRes.toolCalls?.[0]?.tool, 'list_dir');

  // Auto-recovery quando modelo local não suporta tools nativas
  rejectToolsOnce = true;
  const fallbackRes = await router.route('Responda ok', {
    chatMode: 'local_ai',
    tools: TOOL_DEFINITIONS,
    localModel: { engine: 'Ollama', baseUrl: mockBase, model: 'dolphin' }
  });
  assert.strictEqual(fallbackRes.text, 'LOCAL_FALLBACK_OK');
  console.log('[TEST] Local AI discovery, tool-calling, and non-tool fallback verified!');

  // OmniRoute Local Proxy Tier 1 detection via OMNIROUTE_URL
  const prevOmniUrl = process.env.OMNIROUTE_URL;
  process.env.OMNIROUTE_URL = mockBase;
  const withProxy = router.getAvailableProviders({ complexity: 'complex' });
  assert.strictEqual(withProxy[0]?.id, 'omniroute_local_proxy', 'OMNIROUTE_URL must register as Tier 1 local proxy');
  if (prevOmniUrl === undefined) delete process.env.OMNIROUTE_URL;
  else process.env.OMNIROUTE_URL = prevOmniUrl;

  const leStatus = getLocalEngineStatus();
  assert.strictEqual(typeof leStatus.runtimeInstalled, 'boolean');
  assert.strictEqual(Array.isArray(leStatus.models), true);
  assert(findLlamaServer(), 'Portable llama-server.exe must be detected after installation');

  // Antigravity CLI (agy) discovery & opt-in routing guard (must NOT hijack normal Tier 1 without forceAgy)
  const agyPath = findAgyExecutable();
  assert.strictEqual(isAgyAvailable(), Boolean(agyPath));
  const defaultProvs = router.getAvailableProviders({ complexity: 'complex' });
  assert(!defaultProvs.some(p => p.type === 'agy_cli'), 'agy_cli must NOT hijack default OmniRoute requests without forceAgy');
  if (agyPath) {
    const forceProvs = router.getAvailableProviders({ complexity: 'complex', forceAgy: true });
    assert(forceProvs.some(p => p.type === 'agy_cli'), 'agy_cli must appear when forceAgy is true');
    const agySt = await getAgyStatus();
    assert.strictEqual(agySt.installed, true);
    assert(agySt.version, 'Installed agy must report version');
  }
  console.log('[TEST] OmniRoute local proxy, Antigravity CLI (opt-in) & embedded llama-server helpers verified!');
} finally {
  mockServer.close();
}

console.log('[TEST] ALL TESTS PASSED! OmniRouter, Gatekeeper & Tools are 100% operational.');
