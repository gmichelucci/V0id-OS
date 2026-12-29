// OmniRouter - Multi-LLM Automatic Rotation with Rate-Limit Hibernation Engine
import { loadEnv } from './env_loader.js';
import { callGemini, callOpenAICompatible, runAgyTask, isAgyAvailable, discoverLocalModels, normalizeOpenAIBaseUrl, isLocalOrLanUrl, RateLimitError } from './providers.js';
import { Gatekeeper } from './gatekeeper.js';
import { nexus } from '../../03_chat_projects_nexus/nexus-db/nexus.js';

export class OmniRouter {
  constructor(options = {}) {
    loadEnv();
    this.gatekeeper = new Gatekeeper(options);
    this.activeProject = options.activeProject || 'v0id';
    this.onStatus = options.onStatus || console.log;
  }

  getAvailableProviders(options = {}) {
    const isUncensored = options.uncensored === true;

    // Chaves Gemini com suporte a múltiplas chaves separadas por vírgula
    const geminiKeys = (process.env.GEMINI_API_KEYS || process.env.GEMINI_API_KEY || '')
      .split(',')
      .map(k => k.trim())
      .filter(Boolean);

    // =========================================================================
    // ROTA SEM CENSURA (Se flag uncensored ativa)
    // =========================================================================
    if (isUncensored && process.env.OPENROUTER_API_KEY) {
      return [
        {
          id: 'openrouter_uncensored',
          name: 'OpenRouter (Uncensored Dolphin Mistral Venice)',
          tier: 1,
          type: 'openai_compatible',
          supportsNativeTools: false,
          baseUrl: 'https://openrouter.ai/api/v1',
          key: process.env.OPENROUTER_API_KEY,
          model: 'cognitivecomputations/dolphin-mistral-24b-venice-edition'
        },
        {
          id: 'openrouter_uncensored_hermes',
          name: 'OpenRouter (Uncensored Hermes 4 405B)',
          tier: 2,
          type: 'openai_compatible',
          supportsNativeTools: false,
          baseUrl: 'https://openrouter.ai/api/v1',
          key: process.env.OPENROUTER_API_KEY,
          model: 'nousresearch/hermes-4-405b'
        }
      ];
    }

    const eliteCandidates = [];
    const fastFlashCandidates = [];
    const ultraSpeed120bCandidates = [];
    const openRouterFreeCandidates = [];

    // =========================================================================
    // 1º TIER ELITE: OmniRoute Proxy Local (.env OMNIROUTE_URL), Antigravity CLI & Gemini 3.1 Pro
    // =========================================================================
    if (process.env.OMNIROUTE_URL) {
      const proxyUrl = normalizeOpenAIBaseUrl(process.env.OMNIROUTE_URL);
      if (proxyUrl && isLocalOrLanUrl(proxyUrl)) {
        eliteCandidates.push({
          id: 'omniroute_local_proxy',
          name: `OmniRoute Proxy Local (${process.env.OMNIROUTE_MODEL || 'auto'})`,
          tier: 1,
          type: 'openai_compatible',
          baseUrl: proxyUrl,
          key: process.env.OMNIROUTE_API_KEY || '',
          model: process.env.OMNIROUTE_MODEL || 'auto',
          supportsVision: true
        });
      }
    }

    // Antigravity CLI entra apenas quando explicitamente solicitado (evita consumir cota AGY em chats comuns)
    if (options.forceAgy && isAgyAvailable()) {
      eliteCandidates.push({
        id: 'agy_cli_bridge',
        name: 'Antigravity CLI (agy)',
        tier: 1,
        type: 'agy_cli'
      });
    }

    if (geminiKeys.length > 0) {
      geminiKeys.forEach((key, idx) => {
        eliteCandidates.push({
          id: `gemini_pro_${idx}`,
          name: `Gemini 3.1 Pro (Elite Reasoning) [Key ${idx + 1}]`,
          tier: 1,
          type: 'gemini',
          key,
          model: 'gemini-3.1-pro-preview'
        });
      });
    }

    // =========================================================================
    // 2º TIER FAST FLASH: Gemini 3.5 Flash & 3.8 Flash (Alta Cota & Inteligência Fluida)
    // =========================================================================
    if (geminiKeys.length > 0) {
      geminiKeys.forEach((key, idx) => {
        fastFlashCandidates.push({
          id: `gemini_flash35_${idx}`,
          name: `Gemini 3.5 Flash (Ultra-Fluido) [Key ${idx + 1}]`,
          tier: 2,
          type: 'gemini',
          key,
          model: 'gemini-3.5-flash'
        });
        fastFlashCandidates.push({
          id: `gemini_flash38_${idx}`,
          name: `Gemini 3.8 Flash (Alta Cota) [Key ${idx + 1}]`,
          tier: 2,
          type: 'gemini',
          key,
          model: 'gemini-3.8-flash'
        });
      });
    }

    // =========================================================================
    // 3º TIER ULTRA-SPEED: Groq e Cerebras (Alta Concorrência & Latência Mínima)
    // =========================================================================
    if (process.env.GROQ_API_KEY) {
      ultraSpeed120bCandidates.push({
        id: 'groq_120b',
        name: 'Groq (GPT-OSS 120B)',
        tier: 3,
        type: 'openai_compatible',
        baseUrl: 'https://api.groq.com/openai/v1',
        key: process.env.GROQ_API_KEY,
        model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b'
      });
      ultraSpeed120bCandidates.push({
        id: 'groq_qwen38',
        name: 'Groq (Qwen 3.8 27B)',
        tier: 3,
        type: 'openai_compatible',
        baseUrl: 'https://api.groq.com/openai/v1',
        key: process.env.GROQ_API_KEY,
        model: 'qwen/qwen3.8-27b'
      });
    }

    if (process.env.CEREBRAS_API_KEY) {
      ultraSpeed120bCandidates.push({
        id: 'cerebras_120b',
        name: 'Cerebras (GPT-OSS 120B Extreme Speed)',
        tier: 3,
        type: 'openai_compatible',
        baseUrl: 'https://api.cerebras.ai/v1',
        key: process.env.CEREBRAS_API_KEY,
        model: process.env.CEREBRAS_MODEL || 'gpt-oss-120b'
      });
      ultraSpeed120bCandidates.push({
        id: 'cerebras_qwen38',
        name: 'Cerebras (Qwen 3.8 27B)',
        tier: 3,
        type: 'openai_compatible',
        baseUrl: 'https://api.cerebras.ai/v1',
        key: process.env.CEREBRAS_API_KEY,
        model: 'qwen-3.8-27b'
      });
    }

    // =========================================================================
    // 4º TIER OPENROUTER FREE: Modelos Livres de Respaldo Atualizados
    // =========================================================================
    // shortcut: slugs :free do OpenRouter mudam com frequência (lista de 2026-11 via /api/v1/models, todos com tools); revisar quando falharem
    if (process.env.OPENROUTER_API_KEY) {
      openRouterFreeCandidates.push({
        id: 'openrouter_nemotron_ultra_free',
        name: 'OpenRouter Free (Nemotron 3 Ultra 550B)',
        tier: 4,
        type: 'openai_compatible',
        baseUrl: 'https://openrouter.ai/api/v1',
        key: process.env.OPENROUTER_API_KEY,
        model: 'nvidia/nemotron-3-ultra-550b-a55b:free'
      });
      openRouterFreeCandidates.push({
        id: 'openrouter_nemotron_vl_free',
        name: 'OpenRouter Free (Nemotron 3.5 Super VL)',
        tier: 4,
        type: 'openai_compatible',
        baseUrl: 'https://openrouter.ai/api/v1',
        key: process.env.OPENROUTER_API_KEY,
        model: 'nvidia/nemotron-3.5-super-vl:free',
        supportsVision: true
      });
      openRouterFreeCandidates.push({
        id: 'openrouter_gemma4_free',
        name: 'OpenRouter Free (Gemma 4 31B)',
        tier: 4,
        type: 'openai_compatible',
        baseUrl: 'https://openrouter.ai/api/v1',
        key: process.env.OPENROUTER_API_KEY,
        model: 'google/gemma-4-31b-it:free',
        supportsVision: true
      });
    }

    // =========================================================================
    // 5º TIER OFFLINE / LOCAL (.env LOCAL_AI_MODEL ou OLLAMA_MODEL)
    // =========================================================================
    const envLocalModel = process.env.LOCAL_AI_MODEL || process.env.OLLAMA_MODEL;
    const envLocalUrl = normalizeOpenAIBaseUrl(process.env.LOCAL_AI_URL || process.env.OLLAMA_URL || 'http://127.0.0.1:11434/v1');
    const localCandidates = [];
    if (envLocalModel && isLocalOrLanUrl(envLocalUrl)) {
      localCandidates.push({
        id: `local_env_${envLocalModel}`,
        name: `IA Local (${envLocalModel})`,
        tier: 5,
        type: 'openai_compatible',
        baseUrl: envLocalUrl,
        key: process.env.LOCAL_AI_KEY || '',
        model: envLocalModel,
        timeoutMs: 0 // sem limite: IA local em GPU integrada gera ~2-3 tok/s
      });
    }

    // Classificação de complexidade dita a prioridade da fila:
    // Se for moderada/conversacional: Flash & 120B vêm antes para resposta instantânea com muitos tokens.
    // Se for complexa (código/sistema): Elite vem primeiro.
    let list = [];
    if (options.complexity === 'moderate' || options.fastResponse) {
      list = [...fastFlashCandidates, ...ultraSpeed120bCandidates, ...eliteCandidates, ...openRouterFreeCandidates, ...localCandidates];
    } else {
      list = [...eliteCandidates, ...fastFlashCandidates, ...ultraSpeed120bCandidates, ...openRouterFreeCandidates, ...localCandidates];
    }

    // Se requisição inclui imagens (visão computacional), roteia apenas para modelos com suporte a visão
    if (options.images && options.images.length > 0) {
      list = list.filter(p => p.type === 'gemini' || p.supportsVision === true);
    }

    return list;
  }

  async sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  async executeRoute(provider, systemPrompt, prompt, options = {}) {
    if (provider.type === 'agy_cli') {
      return await runAgyTask(prompt, options);
    }
    if (provider.type === 'gemini') {
      return await callGemini(provider.key, provider.model, systemPrompt, prompt, options);
    }
    if (provider.type === 'openai_compatible') {
      const mergedOptions = {
        ...options,
        supportsNativeTools: provider.supportsNativeTools !== false,
        supportsVision: provider.supportsVision === true,
        timeoutMs: provider.timeoutMs ?? options.timeoutMs,
        localSampling: provider.tier === 'local' || provider.tier === 5
      };
      return await callOpenAICompatible(provider.name, provider.baseUrl, provider.key, provider.model, systemPrompt, prompt, mergedOptions);
    }
    throw new Error(`Unknown provider type: ${provider.type}`);
  }

  async route(userPrompt, options = {}) {
    // Estágio 1: Gatekeeper & Classificador de Complexidade
    let compiledPrompt = userPrompt;
    let detectedComplexity = options.complexity || 'complex';

    if (options.promptImprover !== false && options.chatMode !== 'local_ai') {
      const gateResult = await this.gatekeeper.process(userPrompt, this.activeProject, options);
      detectedComplexity = gateResult.complexity;

      if (gateResult.isSimple && !options.forceComplex) {
        this.onStatus?.(`[Gatekeeper] Pergunta simples resolvida no Gatekeeper (custo zero de tokens).`);
        return {
          text: gateResult.directResponse,
          providerUsed: 'Gatekeeper Fast Core',
          tier: 'gatekeeper',
          tokensSaved: true
        };
      }
      compiledPrompt = gateResult.superPrompt || userPrompt;
    }

    const routerOptions = {
      ...options,
      complexity: detectedComplexity
    };

    const systemPrompt = options.systemPrompt || `Você é o V0id OS Core, assistente de inteligência artificial soberano, culto, prestativo e altamente competente (padrão Antigravity / Gemini Elite).
Você possui CONSCIÊNCIA DE SISTEMA: você não é um mero chatbot, você é o núcleo do sistema operacional.
Responda em português natural, fluido, articulado e incrivelmente inteligente (nível Antigravity), com excelente formatação em Markdown.`;

    // Rota explícita Antigravity CLI (local ou Remote Agent na nuvem)
    if (options.forceAgy) {
      const modeLabel = options.remoteAgent ? 'agy --remote-agent' : 'agy -p';
      this.onStatus?.(`[OmniRoute] Executando rota Antigravity CLI (${modeLabel})...`);
      const output = await runAgyTask(compiledPrompt, options);
      return {
        text: output.text,
        providerUsed: options.remoteAgent ? 'Antigravity Remote Agent' : 'Antigravity CLI',
        tier: 1,
        conversationId: output.conversationId
      };
    }

    // Estágio 2: Loop de Provedores Hierárquico com Hibernação Anti-429
    while (true) {
      let activeCandidates = [];
      let minWaitMs = Infinity;

      if (options.chatMode === 'local_ai') {
        const chosen = options.localModel;
        if (chosen && chosen.baseUrl && chosen.model && isLocalOrLanUrl(chosen.baseUrl)) {
          activeCandidates = [{
            id: `local_${chosen.model}`,
            name: `${chosen.engine || 'IA Local'} (${chosen.model})`,
            tier: 'local',
            type: 'openai_compatible',
            baseUrl: normalizeOpenAIBaseUrl(chosen.baseUrl),
            key: process.env.LOCAL_AI_KEY || '',
            model: chosen.model,
            supportsVision: chosen.supportsVision === true,
            timeoutMs: 0 // sem limite: IA local em GPU integrada gera ~2-3 tok/s
          }];
        } else {
          const discovered = await discoverLocalModels(options.localBaseUrl);
          if (discovered.models.length > 0) {
            const first = discovered.models[0];
            activeCandidates = [{
              id: `local_${first.model}`,
              name: `${first.engine} (${first.model})`,
              tier: 'local',
              type: 'openai_compatible',
              baseUrl: first.baseUrl,
              key: process.env.LOCAL_AI_KEY || '',
              model: first.model,
              supportsVision: first.supportsVision,
              timeoutMs: 0 // sem limite: IA local em GPU integrada gera ~2-3 tok/s
            }];
          } else {
            throw new Error('Nenhum modelo de IA local detectado (Ollama :11434, LM Studio :1234 ou llama.cpp :8080). Inicie o Ollama (`ollama serve` e `ollama pull qwen2.5-coder:7b`) ou ative o Local Server no LM Studio, ou configure a URL em Customizações.');
          }
        }
      } else {
        const providers = this.getAvailableProviders(routerOptions);

        if (providers.length === 0) {
          this.onStatus?.(`[OmniRoute Warning] Nenhuma API key configurada no .env. Operando em modo offline.`);
          return {
            text: `[OFFLINE_STUB] Super-Prompt compilado com sucesso:\n${compiledPrompt}`,
            providerUsed: 'offline_stub',
            tier: 0,
            offline: true
          };
        }

        for (const p of providers) {
          const hib = nexus.isProviderHibernating(p.id);
          if (hib && hib.hibernating) {
            if (hib.remainingMs < minWaitMs) minWaitMs = hib.remainingMs;
          } else {
            activeCandidates.push(p);
          }
        }
      }

      // Se todos os provedores elegíveis estiverem em 429, aguarda o reset do primeiro (ou falha rápido em jobs headless)
      if (activeCandidates.length === 0) {
        if (options.noHibernationWait) {
          throw new RateLimitError('Todos os provedores OmniRoute estão em hibernação por limite de cota (429).', Math.ceil((minWaitMs === Infinity ? 65000 : minWaitMs) / 1000));
        }
        const waitMs = minWaitMs === Infinity ? 65000 : Math.max(1000, minWaitMs);
        const waitSec = Math.ceil(waitMs / 1000);
        this.onStatus?.(`[HIBERNAÇÃO ANTI-LIMITE] Cotas ativas esgotadas! Hibernando por ${waitSec}s até o reset...`);
        await this.sleep(waitMs);
        this.onStatus?.(`[HIBERNAÇÃO ANTI-LIMITE] Despertando da hibernação. Retomando fila...`);
        continue;
      }

      let lastErr = null;
      let sawRateLimit = false;
      for (const provider of activeCandidates) {
        const routeStartTime = Date.now();
        try {
          this.onStatus?.(`[OmniRoute Tier ${provider.tier}] Roteando para: ${provider.name} (Complexidade: ${detectedComplexity})...`);
          const result = await this.executeRoute(provider, systemPrompt, compiledPrompt, routerOptions);
          const latencyMs = Date.now() - routeStartTime;
          try { nexus.recordProviderMetric(provider.id, true, latencyMs); } catch {}
          const text = typeof result === 'string' ? result : (result?.text || '');
          const toolCalls = Array.isArray(result?.toolCalls) ? result.toolCalls : [];
          return {
            text,
            toolCalls,
            providerUsed: provider.name,
            tier: provider.tier,
            model: provider.model,
            latencyMs,
            superPrompt: compiledPrompt,
            complexity: detectedComplexity
          };
        } catch (err) {
          const latencyMs = Date.now() - routeStartTime;
          const errMsg = String(err?.message || '');
          try { nexus.recordProviderMetric(provider.id, false, latencyMs, errMsg); } catch {}
          if (err.isRateLimit) {
            sawRateLimit = true;
            const waitSec = err.retryAfterSec || 65;
            this.onStatus?.(`[OmniRoute 429 | Tier ${provider.tier}] ${provider.name} esgotou cota. Hibernando por ${waitSec}s.`);
            nexus.setHibernation(provider.id, waitSec * 1000, errMsg, waitSec);
            lastErr = err;
            continue; // Cascata automática para o próximo modelo no ranking
          } else {
            // Provedor sem faturamento/descontinuado hiberna 30 min; Tier 5 local offline hiberna 2 min sem mascarar 429 dos provedores nuvem
            if (/payment required|billing|no longer available|not a valid model/i.test(errMsg)) {
              nexus.setHibernation(provider.id, 1800 * 1000, errMsg, 1800);
            } else if (provider.tier === 5 && /fetch failed|ECONNREFUSED|ENOTFOUND/i.test(errMsg)) {
              nexus.setHibernation(provider.id, 120 * 1000, 'Motor Local offline (porta não ativa)', 120);
            }
            this.onStatus?.(`[OmniRoute Erro | Tier ${provider.tier}] ${provider.name} falhou: ${errMsg}. Rotacionando...`);
            if (!sawRateLimit) lastErr = err;
          }
        }
      }

      if (sawRateLimit && !options.noHibernationWait) {
        continue;
      }

      throw lastErr || new Error('OmniRoute: Todos os provedores falharam sem resposta.');
    }
  }
}
