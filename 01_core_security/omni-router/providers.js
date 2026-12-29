// OmniRoute Real Providers Engine with Native Tool Calling & Parameter Normalization
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { Readable } from 'node:stream';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

// timeoutMs === 0 = sem limite. Usa node:http porque o fetch (undici) corta em 300s (headersTimeout/bodyTimeout).
function postJson(url, headers, body, timeoutMs) {
  if (timeoutMs > 0) {
    return fetch(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(timeoutMs) });
  }
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https:') ? https : http;
    const req = lib.request(url, { method: 'POST', headers: { ...headers, 'Content-Length': Buffer.byteLength(body) } }, (res) => {
      const resHeaders = new Headers();
      for (const [k, v] of Object.entries(res.headers)) {
        if (v != null) resHeaders.set(k, Array.isArray(v) ? v.join(', ') : String(v));
      }
      resolve(new Response(Readable.toWeb(res), { status: res.statusCode || 500, headers: resHeaders }));
    });
    req.setTimeout(0);
    req.on('error', reject);
    req.end(body);
  });
}

export class RateLimitError extends Error {
  constructor(provider, message, retryAfterSec = 65) {
    super(`RateLimit [${provider}]: ${message}`);
    this.provider = provider;
    this.retryAfterSec = retryAfterSec;
    this.isRateLimit = true;
  }
}

export const TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Cria ou sobrescreve um arquivo no disco com o conteúdo especificado.',
      parameters: {
        type: 'object',
        properties: {
          filePath: { type: 'string', description: 'Caminho do arquivo (ex: ui-launcher/pages/index.tsx)' },
          content: { type: 'string', description: 'Conteúdo completo a ser gravado no arquivo' }
        },
        required: ['filePath', 'content']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Lê o conteúdo de um arquivo do disco com suporte a linhas iniciais e finais.',
      parameters: {
        type: 'object',
        properties: {
          filePath: { type: 'string', description: 'Caminho do arquivo a ser lido' },
          startLine: { type: 'number', description: 'Linha inicial (opcional)' },
          endLine: { type: 'number', description: 'Linha final (opcional)' }
        },
        required: ['filePath']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'apply_diff',
      description: 'Aplica substituição cirúrgica em um arquivo existente sem precisar reescrever o arquivo inteiro.',
      parameters: {
        type: 'object',
        properties: {
          filePath: { type: 'string', description: 'Caminho do arquivo a modificar' },
          target: { type: 'string', description: 'Trecho exato existente no arquivo a ser substituído' },
          replacement: { type: 'string', description: 'Novo trecho substituto' }
        },
        required: ['filePath', 'target', 'replacement']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'search_code',
      description: 'Busca por padrões de texto, símbolos, nomes de funções ou classes através dos arquivos do repositório (estilo grep).',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Termo, símbolo ou regex a buscar' },
          dirPath: { type: 'string', description: 'Subdiretório onde focar a busca (opcional)' }
        },
        required: ['query']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'find_files',
      description: 'Localiza arquivos pelo nome ou padrão glob (ex: *.tsx, *router*, *.json).',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string', description: 'Padrão ou nome de arquivo a buscar' },
          dirPath: { type: 'string', description: 'Subdiretório raiz da busca (opcional)' }
        },
        required: ['pattern']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'list_dir',
      description: 'Lista os arquivos e subpastas de um diretório.',
      parameters: {
        type: 'object',
        properties: {
          dirPath: { type: 'string', description: 'Caminho do diretório (padrão: raiz do projeto)' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'run_command',
      description: 'Executa um comando no PowerShell 5 do Windows (use `;` para encadear comandos, NUNCA `&&`). Use background:true para servidores/watchers/processos longos.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Comando PowerShell a executar' },
          background: { type: 'boolean', description: 'Roda sem bloquear e retorna um id para command_status (dev servers, builds longos)' },
          timeoutMs: { type: 'number', description: 'Timeout em ms para comandos normais (padrão 45000)' }
        },
        required: ['command']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'command_status',
      description: 'Lê a saída de um processo em background pelo id, lista todos os processos (sem id) ou encerra um (action: kill).',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Id retornado por run_command background (omitir para listar)' },
          action: { type: 'string', enum: ['status', 'kill'], description: 'status (padrão) ou kill' },
          lines: { type: 'number', description: 'Quantas linhas finais de log mostrar (padrão 60)' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'browser',
      description: 'Abre uma URL em navegador headless real. screenshot: tira print e anexa a imagem para análise visual. dom: texto renderizado após JavaScript (SPAs, localhost).',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'URL http(s), ex: http://localhost:5173' },
          action: { type: 'string', enum: ['screenshot', 'dom'], description: 'screenshot (padrão) ou dom' },
          width: { type: 'number', description: 'Largura da janela (padrão 1280)' },
          height: { type: 'number', description: 'Altura da janela (padrão 800)' }
        },
        required: ['url']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'view_image',
      description: 'Anexa uma imagem do disco (png/jpg/webp/gif) para você analisá-la visualmente.',
      parameters: {
        type: 'object',
        properties: {
          filePath: { type: 'string', description: 'Caminho da imagem (absoluto, relativo ao projeto, ou /generated/arquivo.png)' }
        },
        required: ['filePath']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'graphify',
      description: 'Consulta ou sincroniza o grafo de conhecimento semântico e AST do código (Graphify Knowledge Graph).',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['query', 'update', 'stats'], description: 'Ação a executar no grafo (padrão: query)' },
          query: { type: 'string', description: 'Pergunta ou conceito de arquitetura a consultar no grafo' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'generate_image',
      description: 'Sintetiza e gera uma imagem, ilustração ou fotografia com base em uma descrição textual detalhada.',
      parameters: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: 'Prompt descritivo detalhado em inglês para sintetizar a imagem' },
          imagePath: { type: 'string', description: 'Caminho local ou data URL de imagem de referência para Image-to-Image (Img2Img) / edição ou estilo' },
          aspectRatio: { type: 'string', enum: ['1:1', '16:9', '9:16'], description: 'Proporção da imagem (padrão: 1:1)' },
          model: { type: 'string', enum: ['nano-banana-pro', 'nano-banana', 'nano-banana-lite', 'flux', 'turbo'], description: 'Motor de geração' },
          uncensored: { type: 'boolean', description: 'Ativa síntese sem censura (safe=false)' }
        },
        required: ['prompt']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'generate_video',
      description: 'Gera e renderiza um vídeo de alta definição (MP4) animando uma imagem (Image-to-Video com rotação, zoom ou pan cinematográfico) ou a partir de um prompt com áudio e trilha sonora.',
      parameters: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: 'Descrição da cena, movimento de câmera ou animação do vídeo' },
          imagePath: { type: 'string', description: 'Caminho ou URL da imagem base para animar (ex: public/generated/img_...jpg)' },
          motion: { type: 'string', enum: ['zoom_in', 'zoom_out', 'rotate', 'pan', 'cinematic'], description: 'Estilo do movimento de câmera (padrão: cinematic)' },
          aspectRatio: { type: 'string', enum: ['1:1', '16:9', '9:16'], description: 'Proporção do vídeo (padrão: 1:1)' },
          duration: { type: 'number', description: 'Duração em segundos (padrão: 5)' },
          withMusic: { type: 'boolean', description: 'Gera e anexa trilha sonora ambiente imersiva' },
          model: { type: 'string', description: 'Motor de vídeo (ex: "veo", "flow", "motion", "ffmpeg")' }
        },
        required: ['prompt']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'web_search',
      description: 'Pesquisa na web por informações, documentações de bibliotecas, APIs e soluções técnicas.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Termo ou pergunta a pesquisar na internet' }
        },
        required: ['query']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'fetch_web',
      description: 'Acessa uma URL web (HTTP/HTTPS) e extrai o conteúdo textual de documentação, página ou API.',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'URL web a carregar (ex: https://docs.github.com/...)' }
        },
        required: ['url']
      }
    }
  }
];

export async function callGemini(apiKey, model, systemPrompt, userPrompt, options = {}) {
  const m = model || 'gemini-3.5-flash';
  const isStreaming = typeof options.onChunk === 'function' && (!options.tools || options.tools.length === 0);
  const action = isStreaming ? 'streamGenerateContent?alt=sse&key=' : 'generateContent?key=';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${m}:${action}${apiKey}`;

  const rawTurns = [];
  if (Array.isArray(options.history) && options.history.length > 0) {
    for (const h of options.history) {
      if (!h.text || !h.text.trim()) continue;
      const isUser = h.sender === 'Você' || h.role === 'user';
      rawTurns.push({
        role: isUser ? 'user' : 'model',
        text: h.text
      });
    }
  }

  const userParts = [{ text: userPrompt }];
  if (Array.isArray(options.images) && options.images.length > 0) {
    for (const img of options.images) {
      let b64 = typeof img === 'string' ? img : img.data;
      let mime = (typeof img === 'object' && img.mimeType) || 'image/png';
      if (typeof b64 === 'string' && b64.startsWith('data:')) {
        const match = b64.match(/^data:([^;]+);base64,(.+)$/);
        if (match) {
          mime = match[1];
          b64 = match[2];
        }
      }
      userParts.push({
        inlineData: {
          mimeType: mime,
          data: b64
        }
      });
    }
  }

  // Normalização estrita para alternância perfeita da API Gemini (user -> model -> user)
  const contents = [];
  for (const t of rawTurns) {
    if (contents.length === 0) {
      if (t.role === 'user') contents.push({ role: 'user', parts: [{ text: t.text }] });
    } else {
      const last = contents[contents.length - 1];
      if (last.role === t.role) {
        last.parts[0].text += `\n${t.text}`;
      } else {
        contents.push({ role: t.role, parts: [{ text: t.text }] });
      }
    }
  }

  if (contents.length > 0 && contents[contents.length - 1].role === 'user') {
    const lastText = contents[contents.length - 1].parts[0]?.text || '';
    if (lastText) userParts.unshift({ text: lastText + '\n' });
    contents.pop();
  }

  contents.push({ role: 'user', parts: userParts });

  const body = {
    contents,
    systemInstruction: systemPrompt ? { parts: [{ text: systemPrompt }] } : undefined,
    generationConfig: { temperature: 0.2 },
    safetySettings: [
      { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
      { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
      { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
      { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' }
    ]
  };

  if (options.tools && options.tools.length > 0) {
    const declarations = options.tools.map(t => ({
      name: t.function.name,
      description: t.function.description,
      parameters: t.function.parameters
    }));
    body.tools = [{ functionDeclarations: declarations }];
  }

  const timeoutMs = options.timeout || options.timeoutMs || ((options.images?.length || options.tools?.length || String(userPrompt || '').length > 8000) ? 60000 : 35000);
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs)
  });

  if (res.status === 429 || res.status === 503) {
    const retryAfter = parseInt(res.headers.get('retry-after') || '65', 10);
    throw new RateLimitError('gemini', `Rate limit / high demand (${res.status})`, isNaN(retryAfter) ? 65 : retryAfter);
  }

  // Live SSE Streaming para Gemini
  if (isStreaming && res.body && res.ok) {
    const reader = res.body.getReader ? res.body.getReader() : null;
    if (reader) {
      let text = '';
      const toolCalls = [];
      let buffer = '';
      const decoder = new TextDecoder();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (trimmed.startsWith('data: ')) {
            const jsonStr = trimmed.slice(6).trim();
            if (jsonStr === '[DONE]') continue;
            try {
              const data = JSON.parse(jsonStr);
              const parts = data.candidates?.[0]?.content?.parts || [];
              for (const part of parts) {
                if (part.text) {
                  text += part.text;
                  options.onChunk(part.text);
                }
                if (part.functionCall) {
                  toolCalls.push({
                    tool: part.functionCall.name,
                    args: part.functionCall.args || {}
                  });
                }
              }
            } catch {}
          }
        }
      }
      return { text, toolCalls };
    }
  }

  const data = await res.json();
  if (data.error) {
    const msg = data.error.message || '';
    if (data.error.code === 429 || data.error.code === 503 || /quota|exhausted|rate|demand|overload|spikes/i.test(msg)) {
      throw new RateLimitError('gemini', msg, 65);
    }
    throw new Error(`Gemini Error: ${msg}`);
  }

  const candidate = data.candidates?.[0]?.content?.parts || [];
  let text = '';
  const toolCalls = [];

  for (const part of candidate) {
    if (part.text) text += part.text;
    if (part.functionCall) {
      toolCalls.push({
        tool: part.functionCall.name,
        args: part.functionCall.args || {}
      });
    }
  }

  return { text, toolCalls };
}

export async function callOpenAICompatible(providerName, baseUrl, apiKey, model, systemPrompt, userPrompt, options = {}) {
  const url = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`;
  const messages = [];
  if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });

  if (Array.isArray(options.history) && options.history.length > 0) {
    for (const h of options.history) {
      if (!h.text || !h.text.trim()) continue;
      const isUser = h.sender === 'Você' || h.role === 'user';
      messages.push({
        role: isUser ? 'user' : 'assistant',
        content: h.text
      });
    }
  }
  const supportsVision = options.supportsVision === true;
  if (supportsVision && Array.isArray(options.images) && options.images.length > 0) {
    const userContent = [{ type: 'text', text: userPrompt }];
    for (const img of options.images) {
      const b64 = typeof img === 'string' ? img : img.data;
      const mime = (typeof img === 'object' && img.mimeType) || 'image/png';
      const imgUrl = b64.startsWith('http') || b64.startsWith('data:') ? b64 : `data:${mime};base64,${b64}`;
      userContent.push({
        type: 'image_url',
        image_url: { url: imgUrl }
      });
    }
    if (messages.length > 0 && messages[messages.length - 1].role === 'user') messages.pop();
    messages.push({ role: 'user', content: userContent });
  } else {
    let finalPrompt = userPrompt;
    if (Array.isArray(options.images) && options.images.length > 0 && !finalPrompt.includes('[IMAGEM ANEXADA]')) {
      finalPrompt = `[IMAGEM DE REFERÊNCIA ANEXADA PELO USUÁRIO NO DISCO PARA IMAGE-TO-IMAGE]\n${finalPrompt}`;
    }
    if (messages.length > 0 && messages[messages.length - 1].role === 'user') messages.pop();
    messages.push({ role: 'user', content: finalPrompt });
  }

  const payload = {
    model,
    messages: [...messages],
    temperature: 0.2,
    // 1500 truncava write_file de arquivos médios (JSON da tool call cortado). repetition_penalty removido: Groq/Cerebras rejeitam.
    max_tokens: 8000
  };
  // Modelos locais pequenos (Qwen3 8B) entram em loop de repetição com temp baixa; valores recomendados pela Qwen p/ modo sem thinking
  if (options.localSampling) {
    Object.assign(payload, { temperature: 0.7, top_p: 0.8, top_k: 20, presence_penalty: 1.5, repeat_penalty: 1.1, max_tokens: 4096 });
  }

  const isStreaming = typeof options.onChunk === 'function' && (!options.tools || options.tools.length === 0);
  if (isStreaming) {
    payload.stream = true;
  }

  const supportsNativeTools = options.supportsNativeTools !== false;
  if (supportsNativeTools && options.tools && options.tools.length > 0) {
    payload.tools = options.tools;
    payload.tool_choice = options.toolChoice || 'auto';
  } else if (!supportsNativeTools && options.tools && options.tools.length > 0) {
    const toolList = options.tools.map(t => `- ${t.function.name}: ${t.function.description}`).join('\n');
    const toolInstructions = `\n\n[FERRAMENTAS DO SISTEMA DISPONÍVEIS]:\n${toolList}\nPara invocar uma ferramenta, responda EXCLUSIVAMENTE com o bloco:\n\`\`\`json\n{\n  "tool": "<nome_da_ferramenta>",\n  "args": { ... }\n}\n\`\`\`\nImportante: Se invocar generate_image, faça o prompt conciso (máximo 30 palavras) em inglês e NUNCA repita palavras ou adjetivos.`;
    if (payload.messages.length > 0 && payload.messages[0].role === 'system') {
      payload.messages[0] = { ...payload.messages[0], content: payload.messages[0].content + toolInstructions };
    } else {
      payload.messages.unshift({ role: 'system', content: toolInstructions });
    }
  }

  const timeoutMs = options.timeoutMs === 0 ? 0 : (options.timeoutMs || ((options.tools?.length || String(userPrompt || '').length > 8000) ? 55000 : 28000));
  const reqHeaders = {
    'Content-Type': 'application/json',
    'HTTP-Referer': 'https://v0id-os.local',
    'X-Title': 'V0id OS'
  };
  if (apiKey) reqHeaders['Authorization'] = `Bearer ${apiKey}`;

  let res = await postJson(url, reqHeaders, JSON.stringify(payload), timeoutMs);

  if (res.status === 429 || res.status === 503) {
    const retryAfter = parseInt(res.headers.get('retry-after') || '65', 10);
    throw new RateLimitError(providerName, `Rate limit exceeded (${res.status})`, isNaN(retryAfter) ? 65 : retryAfter);
  }

  // Live SSE Streaming para OpenAI-compatible (Groq, Cerebras, OpenRouter)
  if (isStreaming && res.body && res.ok && !payload.tools) {
    const reader = res.body.getReader ? res.body.getReader() : null;
    if (reader) {
      let text = '';
      let reasoningText = '';
      const toolCalls = [];
      let buffer = '';
      const decoder = new TextDecoder();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (trimmed.startsWith('data: ')) {
            const jsonStr = trimmed.slice(6).trim();
            if (jsonStr === '[DONE]') continue;
            try {
              const parsed = JSON.parse(jsonStr);
              const delta = parsed.choices?.[0]?.delta;
              if (delta?.content) {
                text += delta.content;
                options.onChunk(delta.content);
              } else if (delta?.reasoning_content) {
                reasoningText += delta.reasoning_content;
              }
            } catch {}
          }
        }
      }
      if (!text.trim() && reasoningText.trim()) {
        text = reasoningText.replace(/<\/?think>/gi, '').trim();
        options.onChunk(text);
      }
      return { text, toolCalls };
    }
  }

  let data = await res.json().catch(() => ({}));

  // Auto-recuperação: se o provedor (OpenRouter ou modelo local como Ollama) rejeitar ferramentas nativas
  if (!res.ok && payload.tools && /support tool use|tool compatibility|filter by tool|does not support tools|tool_choice|function calling|tools/i.test(JSON.stringify(data))) {
    delete payload.tools;
    delete payload.tool_choice;
    const toolList = options.tools.map(t => `- ${t.function.name}: ${t.function.description}`).join('\n');
    const toolInstructions = `\n\n[FERRAMENTAS DO SISTEMA DISPONÍVEIS]:\n${toolList}\nPara invocar uma ferramenta, responda EXCLUSIVAMENTE com o bloco:\n\`\`\`json\n{\n  "tool": "<nome_da_ferramenta>",\n  "args": { ... }\n}\n\`\`\``;
    if (payload.messages.length > 0 && payload.messages[0].role === 'system') {
      payload.messages[0] = { ...payload.messages[0], content: payload.messages[0].content + toolInstructions };
    } else {
      payload.messages.unshift({ role: 'system', content: toolInstructions });
    }
    res = await postJson(url, reqHeaders, JSON.stringify(payload), timeoutMs);
    if (res.status === 429 || res.status === 503) {
      const retryAfter = parseInt(res.headers.get('retry-after') || '65', 10);
      throw new RateLimitError(providerName, `Rate limit exceeded (${res.status})`, isNaN(retryAfter) ? 65 : retryAfter);
    }
    data = await res.json().catch(() => ({}));
  }
  if (data.error || data.message || !data.choices) {
    const msg = data.error
      ? (typeof data.error === 'string' ? data.error : data.error.message || JSON.stringify(data.error))
      : (data.message || JSON.stringify(data));
    if (/quota|rate limit|429|503|demand|overload/i.test(msg)) {
      throw new RateLimitError(providerName, msg, 65);
    }
    throw new Error(`${providerName} Error: ${msg}`);
  }

  const choice = data.choices?.[0]?.message || {};
  let text = choice.content || '';
  const reasoning = typeof choice.reasoning_content === 'string' ? choice.reasoning_content : '';
  const toolCalls = [];

  if (Array.isArray(choice.tool_calls)) {
    for (const tc of choice.tool_calls) {
      if (tc.function) {
        let args = {};
        try {
          args = typeof tc.function.arguments === 'string' ? JSON.parse(tc.function.arguments) : (tc.function.arguments || {});
        } catch {}
        toolCalls.push({
          tool: tc.function.name,
          args
        });
      }
    }
  }

  // Fallback para modelos locais (ex: Qwen3 em llama-server --jinja) que emitem <tool_call>{...}</tool_call> em content ou reasoning_content
  if (toolCalls.length === 0) {
    const parseXmlToolCalls = (src) => {
      if (!src) return false;
      let found = false;
      for (const m of src.matchAll(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi)) {
        try {
          const parsed = JSON.parse(m[1].trim());
          const toolName = parsed?.name || parsed?.tool;
          if (typeof toolName === 'string' && toolName.trim()) {
            const rawArgs = parsed.arguments ?? parsed.args ?? {};
            const args = typeof rawArgs === 'string' ? JSON.parse(rawArgs) : (rawArgs && typeof rawArgs === 'object' ? rawArgs : {});
            toolCalls.push({ tool: toolName.trim(), args });
            found = true;
          }
        } catch {}
      }
      return found;
    };

    if (parseXmlToolCalls(text)) {
      text = text.replace(/<tool_call>[\s\S]*?<\/tool_call>/gi, '').trim();
    } else if (!text.trim() && reasoning) {
      parseXmlToolCalls(reasoning);
    }
  }

  // Evita resposta em branco quando modelos com reasoning (Qwen3/DeepSeek) omitem </think>
  if (!text.trim() && toolCalls.length === 0 && reasoning.trim()) {
    text = reasoning.replace(/<\/?think>/gi, '').trim();
  }

  return { text, toolCalls };
}

const ALLOWED_AGY_MODES = new Set(['plan', 'accept-edits', 'auto']);
const ALLOWED_AGY_EFFORTS = new Set(['none', 'low', 'medium', 'high', 'xhigh', 'max']);

export function findAgyExecutable() {
  const candidates = [];
  if (process.platform === 'win32') {
    const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    candidates.push(path.join(localApp, 'agy', 'bin', 'agy.exe'));
  } else {
    candidates.push(path.join(os.homedir(), '.local', 'bin', 'agy'));
  }
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  try {
    const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
    const out = execFileSync(cmd, ['agy'], { encoding: 'utf8', timeout: 3000, windowsHide: true }).trim();
    const first = out.split(/\r?\n/)[0]?.trim();
    if (first && fs.existsSync(first)) return first;
  } catch {}
  return '';
}

export function isAgyAvailable() {
  return Boolean(findAgyExecutable());
}

export async function getAgyStatus() {
  const exe = findAgyExecutable();
  if (!exe) {
    return { installed: false, path: '', version: null, usage: [], models: [] };
  }
  const safeRun = async (args, timeout = 8000) => {
    try {
      const { stdout } = await execFileAsync(exe, args, { encoding: 'utf8', timeout, windowsHide: true });
      return String(stdout || '').trim();
    } catch {
      return '';
    }
  };
  const [version, usageRaw, modelsRaw] = await Promise.all([
    safeRun(['--version'], 5000),
    safeRun(['usage'], 8000),
    safeRun(['models'], 8000)
  ]);
  const usage = usageRaw ? usageRaw.split(/\r?\n/).map(l => l.trim()).filter(Boolean) : [];
  const models = modelsRaw
    ? modelsRaw.split(/\r?\n/).map(l => l.trim()).filter(l => l && !/^fetching/i.test(l)).map(l => {
      const [id, ...rest] = l.split(/\t+/);
      return { id: id.trim(), label: rest.join(' ').trim() || id.trim() };
    })
    : [];
  return { installed: true, path: exe, version: version || null, usage, models };
}

export async function runAgyTask(prompt, options = {}) {
  const exe = findAgyExecutable();
  if (!exe) {
    throw new Error('Antigravity CLI (agy) não encontrado. Instale com: irm https://antigravity.google/cli/install.ps1 | iex');
  }
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanPrompt) throw new Error('Informe um prompt para o Antigravity CLI.');

  const args = [];
  if (options.remoteAgent === true) args.push('--remote-agent');
  if (options.project && /^[a-zA-Z0-9._:/ -]{1,80}$/.test(String(options.project).trim())) {
    args.push('--project', String(options.project).trim());
  }
  if (options.conversationId && /^[a-zA-Z0-9_-]{4,80}$/.test(String(options.conversationId).trim())) {
    args.push('--conversation', String(options.conversationId).trim());
  }
  if (options.mode && ALLOWED_AGY_MODES.has(String(options.mode))) {
    args.push('--mode', String(options.mode));
  }
  if (options.model && /^[a-zA-Z0-9._-]{2,80}$/.test(String(options.model).trim())) {
    args.push('--model', String(options.model).trim());
  }
  if (options.effort && ALLOWED_AGY_EFFORTS.has(String(options.effort))) {
    args.push('--effort', String(options.effort));
  }

  const timeoutSec = Math.max(30, Math.min(600, Number(options.timeoutSec) || (options.remoteAgent ? 300 : 180)));
  args.push('--print-timeout', `${timeoutSec}s`, '--output-format', 'json', '-p', cleanPrompt);

  const cwd = options.cwd && fs.existsSync(options.cwd) ? options.cwd : process.cwd();
  try {
    const { stdout, stderr } = await execFileAsync(exe, args, {
      cwd,
      encoding: 'utf8',
      timeout: (timeoutSec + 15) * 1000,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true
    });
    const raw = String(stdout || '').trim();
    let parsed = null;
    try {
      const jsonLine = raw.split(/\r?\n/).reverse().find(l => l.trim().startsWith('{'));
      if (jsonLine) parsed = JSON.parse(jsonLine);
    } catch {}

    if (parsed && typeof parsed === 'object') {
      if (parsed.error && !parsed.response) {
        throw new Error(String(parsed.error));
      }
      return {
        text: String(parsed.response || raw || 'Tarefa concluída via Antigravity.').trim(),
        conversationId: parsed.conversation_id || null,
        status: parsed.status || 'SUCCESS',
        durationSeconds: parsed.duration_seconds ?? null,
        usage: parsed.usage || null,
        remoteAgent: options.remoteAgent === true,
        toolCalls: []
      };
    }
    return {
      text: raw || String(stderr || '').trim() || 'Tarefa executada via Antigravity CLI.',
      conversationId: null,
      status: 'SUCCESS',
      durationSeconds: null,
      usage: null,
      remoteAgent: options.remoteAgent === true,
      toolCalls: []
    };
  } catch (err) {
    const detail = [err.stderr, err.stdout, err.message].filter(Boolean).join('\n').trim();
    throw new Error(`Antigravity CLI falhou: ${detail.slice(0, 1200)}`);
  }
}

export function callAgyCli(prompt) {
  const exe = findAgyExecutable();
  if (!exe) throw new Error('Antigravity CLI (agy) não encontrado.');
  try {
    const out = execFileSync(exe, ['-p', String(prompt || '')], { encoding: 'utf8', timeout: 60000, windowsHide: true });
    return { text: out.trim(), toolCalls: [] };
  } catch (err) {
    throw new Error(`agy CLI execution failed: ${err.message}`);
  }
}

const LOCAL_VISION_RE = /llava|vision|[-_]vl\b|minicpm-v|gemma-?3|gemma-?4|pixtral|moondream|bakllava|qwen[\d.]*-vl/i;

export function isLocalOrLanUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const h = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (h === 'localhost' || h === '127.0.0.1' || h === '::1') return true;
    if (/^10\.\d+\.\d+\.\d+$/.test(h) || /^192\.168\.\d+\.\d+$/.test(h)) return true;
    if (/^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(h)) return true;
    return false;
  } catch {
    return false;
  }
}

export function normalizeOpenAIBaseUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  return /\/v1$/i.test(trimmed) ? trimmed : `${trimmed}/v1`;
}

/**
 * Descobre motores locais (Ollama, LM Studio, llama.cpp / custom) rodando na máquina ou LAN.
 */
export async function discoverLocalModels(customUrl) {
  const targets = [];
  const seenBase = new Set();
  const addTarget = (engine, rawBase, probeType = 'openai') => {
    const baseUrl = normalizeOpenAIBaseUrl(rawBase);
    if (!baseUrl || seenBase.has(baseUrl) || !isLocalOrLanUrl(baseUrl)) return;
    seenBase.add(baseUrl);
    targets.push({ engine, baseUrl, rootUrl: baseUrl.replace(/\/v1$/i, ''), probeType });
  };

  if (customUrl) addTarget('Local Custom', customUrl, 'auto');
  if (process.env.OMNIROUTE_URL) addTarget('OmniRoute Proxy (.env)', process.env.OMNIROUTE_URL, 'openai');
  if (process.env.LOCAL_AI_URL) addTarget('Local (.env)', process.env.LOCAL_AI_URL, 'auto');
  addTarget('OmniRoute Proxy', 'http://127.0.0.1:20128/v1', 'openai');
  addTarget('Ollama', 'http://127.0.0.1:11434/v1', 'ollama');
  addTarget('LM Studio', 'http://127.0.0.1:1234/v1', 'openai');
  addTarget('llama.cpp', 'http://127.0.0.1:8080/v1', 'openai');

  const results = await Promise.all(targets.map(async (t) => {
    const models = [];
    let online = false;
    try {
      if (t.probeType === 'ollama' || t.probeType === 'auto') {
        const r = await fetch(`${t.rootUrl}/api/tags`, { signal: AbortSignal.timeout(1200) });
        if (r.ok) {
          const j = await r.json().catch(() => ({}));
          if (Array.isArray(j.models)) {
            online = true;
            for (const m of j.models) {
              if (m?.name) models.push(m.name);
            }
          }
        }
      }
    } catch {}

    if (!online) {
      try {
        const r = await fetch(`${t.baseUrl}/models`, { signal: AbortSignal.timeout(1200) });
        if (r.ok) {
          const j = await r.json().catch(() => ({}));
          if (Array.isArray(j.data)) {
            online = true;
            for (const m of j.data) {
              if (m?.id) models.push(m.id);
            }
          }
        }
      } catch {}
    }

    return {
      engine: t.engine,
      baseUrl: t.baseUrl,
      online,
      models: models.map(name => ({
        id: `${t.baseUrl}::${name}`,
        label: `${t.engine} — ${name}`,
        engine: t.engine,
        baseUrl: t.baseUrl,
        model: name,
        supportsVision: LOCAL_VISION_RE.test(name)
      }))
    };
  }));

  const engines = results.map(({ engine, baseUrl, online, models }) => ({ engine, baseUrl, online, count: models.length }));
  const models = results.flatMap(r => r.models);
  return { engines, models };
}
