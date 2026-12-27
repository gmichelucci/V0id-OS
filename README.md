<div align="center">

<img src="./v0id_logo.png" alt="V0id OS Logo" width="130" />

# V0ID OS
### Sistema Operacional Autônomo Soberano & Motor de Produção com IA

🇧🇷 **Português** • [🇺🇸 English Version](./README_EN.md)

<br/>

[![TypeScript](https://img.shields.io/badge/TypeScript-5.6-blue.svg?style=for-the-badge&logo=typescript)](https://www.typescriptlang.org/)
[![Next.js](https://img.shields.io/badge/Next.js-14.2-black.svg?style=for-the-badge&logo=next.js)](https://nextjs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-emerald.svg?style=for-the-badge)](./LICENSE)
[![Remotion](https://img.shields.io/badge/Remotion-Video_Engine-red.svg?style=for-the-badge&logo=react)](https://www.remotion.dev/)
[![SQLite](https://img.shields.io/badge/SQLite-Local_Vault-003B57.svg?style=for-the-badge&logo=sqlite)](https://sqlite.org/)
[![Self-Healing](https://img.shields.io/badge/Self--Healing-Automated_Suite-purple.svg?style=for-the-badge)](./EVOLUTION_LOG.md)

<br/>

**V0id OS** é uma plataforma soberana e sistema operacional autônomo projetado para orquestração de múltiplos estúdios de desenvolvimento de software, criação de jogos, engenharia reversa de ferramentas, produção audiovisual multimodal com IA e automação 24/7 com rotinas de auto-cura (*self-healing*).

> 🌐 **English Overview:** *V0id OS is a sovereign, local-first autonomous developer operating system and creative workstation engineered for multi-agent AI orchestration, full-stack software development, 2D/3D game design, multimodal media synthesis, and self-healing automated loops. Full documentation in English is available in [README_EN.md](./README_EN.md).*

[Instalação Rápida](#-instalação-rápida-onboarding-em-1-clique) • [Configuração de Modelos](#-configuração-de-modelos-e-chaves-omniroute) • [Catálogo dos Estúdios](#-catálogo-dos-14-estúdios-de-produção) • [Arquitetura & Segurança](#-arquitetura-de-privacidade--zero-leak) • [Licença](#-licença)

</div>

---

## 🌟 Visão Geral & Recursos Principais

* **🔄 OmniRoute + IA Local Embutida + Antigravity CLI:** Roteador multi-LLM em 5 tiers (Gemini, Groq, Cerebras, OpenRouter) com hibernação anti-429, **IA Local offline sem censura embutida** (`llama-server` Vulkan + `Qwen3-8B-Abliterated` sob demanda com liberação total de RAM) e integração direta com **Google Antigravity CLI (`agy`) & Remote Agents** na nuvem (`/agy`, `/agy-cloud`, `/agy status`).
* **🧠 3 Especialistas Intrínsecos (Chat + Autopilot `/goal`):**
  * **🔬 REA 6.8.0 (`gmichelucci/rea`):** 230 ferramentas MCP via proxy inteligente de 2 meta-tools + controles nativos Windows + **Ghidra 12.1.4** + **Temurin JDK 21** + **JADX 0.7.1** + análise .NET/IL2CPP/Electron/WASM/Godot `.pck`.
  * **🎮 Godot 4.3 Portátil:** inspeção real de `.tscn`, plugin hot-sync `addons/v0id_bridge` e validação headless `--check-only` via tool `godot_studio`.
  * **🎨 Blender 4.x Headless:** execução segura de `bpy` pelo Security Guard, pipeline `.blend → .glb` com convenções de colisão Godot (`-col`/`-rigid`) e Viewer 3D WebGL via tool `blender_studio`.
* **🎬 Workstation Multimodal Unificada (OmniMedia Studio):** Geração real de imagens (Google Flow CDP + Pollinations FLUX), voz nativa Windows SAPI `.wav`, montagem de vídeo multi-cena com **FFmpeg** e Cofre de consistência por projeto.
* **🔒 Cofre de Consistência (`nexus.db`):** Banco relacional SQLite local (`node:sqlite`, 18 tabelas) com histórico de sessões, projetos, plugins MCP, propostas de auto-melhora, pesquisas, marketing e livro-caixa.
* **🛡️ Defesa em Profundidade (Security Guard):** Loopback + CSRF, Command Firewall com decodificador Base64 e Approval Gate, DLP/redação de `.env`, proteção anti-SSRF, SAST nativo (18 regras) e log de auditoria com hash-chain SHA-256.
* **⚡ Rotina Diária Autônoma (04:00) & Graphify AST:** Agendada no Windows Task Scheduler (`v0id_daily_routine.mjs`) rodando 6 suítes de teste, SAST, radar GitHub/HF e gerando propostas cirúrgicas com gate de aprovação humana obrigatória.

---

## ⚡ Instalação Rápida (Onboarding em 1 Clique)

O V0id OS foi arquitetado para ser completamente auto-contido, rápido e portátil em ambientes Windows, Linux e macOS.

### Pré-requisitos:
* **Node.js 18+ ou 22+ (LTS recomendado):** [Baixar Node.js](https://nodejs.org/)
* **FFmpeg (Recomendado para aceleração de vídeo e renderização Remotion):**  
  No Windows (PowerShell): `winget install Gyan.FFmpeg`  
  No Linux (Ubuntu/Debian): `sudo apt-get install ffmpeg`  
  No macOS (Homebrew): `brew install ffmpeg`

---

### Executando no Windows:

```powershell
# 1. Clone o repositório:
git clone https://github.com/gmichelucci/V0id-OS.git
cd V0id-OS

# 2. Execute o instalador automático:
.\instalar_v0id.bat
# (Ou manualmente: npm run setup)
```

O assistente de onboarding realiza o setup completo em segundos:
* ✅ Instala automaticamente as dependências do núcleo e da interface Next.js/Tailwind;
* ✅ Gera o seu arquivo de ambiente local seguro `.env` a partir de `.env.example`;
* ✅ Inicializa uma base SQLite limpa e isolada no seu disco local (`nexus.db`);
* ✅ Detecta e valida o binário nativo do FFmpeg.

### Para Iniciar o Sistema:
Dê um duplo clique em **`iniciar_v0id.bat`** (ou execute `npm run dev`).  
A interface abrirá automaticamente no seu navegador em **`http://localhost:3000`**.

---

## 🔑 Configuração de Modelos e Chaves (OmniRoute)

O **OmniRouter** permite alternar e rotacionar provedores sem interromper pipelines de produção:

Abra o arquivo `.env` criado na raiz do projeto e insira as credenciais dos provedores que desejar:

| Provedor | Modelos Atendidos | Como Obter |
| :--- | :--- | :--- |
| **Google Gemini** | *Gemini 2.5 Flash, Gemini 2.0 Flash, Gemini 3.1 Pro* | Gratuito em [aistudio.google.com](https://aistudio.google.com/) |
| **Groq** | *Llama 3.3 70B Versatile (Inferência de Alta Velocidade)* | Gratuito em [console.groq.com](https://console.groq.com/) |
| **Cerebras** | *Llama 3.3 70B (Taxa de até 1.200 tokens/seg)* | Gratuito em [cloud.cerebras.ai](https://cloud.cerebras.ai/) |
| **OpenRouter** | *Modelos Abertos (:free) e Rotas Flexíveis* | Gratuito em [openrouter.ai](https://openrouter.ai/) |

> [!TIP]
> **Modo Local Offline & Nuvem Antigravity:** O V0id OS roda offline com `llama-server` Vulkan (`Qwen3-8B-Abliterated`) embutido sob demanda — ou conecta em proxies locais (OmniRoute Proxy `:20128`, Ollama, LM Studio) e dispara tarefas remotas na nuvem via **Antigravity CLI (`agy --remote-agent`)**.

---

## 🎨 Catálogo dos 14 Estúdios de Produção

| # | Estúdio | Identificador | Categoria | Descrição Principal | Preview |
|---|---|---|---|---|---|
| **01** | **Chat Global** | `chat` | Controle | Orquestrador ReAct SSE, 15 tools, IA Local Qwen3-8B, `/agy-cloud`, `/rea`, `/godot`, `/blender` | [Preview](./docs/scenes/01_chat_global.png) |
| **02** | **Core Soul** | `core` | Controle | Blueprint (`V0ID_SPEC.md`), `SOUL.md`, `.env` mascarado com hot-reload e telemetria | [Preview](./docs/scenes/02_core_soul.png) |
| **03** | **Auto-Forge** | `auto-forge` | Controle | Radar real GitHub/Hugging Face, auditoria IA, detecção MCP e `git clone` | [Preview](./docs/scenes/03_auto_forge.png) |
| **04** | **Segurança Sandbox** | `security` | Controle | SAST nativo (18 regras), firewall de comandos, DLP, SSRF e audit log hash-chain | [Preview](./docs/scenes/04_security_sandbox.png) |
| **05** | **Plugins MCP** | `plugins` | Infra | Gateway MCP `stdio`/`HTTP` real com Playground interativo (230 tools do REA) | [Preview](./docs/scenes/05_plugins_mcp.png) |
| **06** | **Regras do Sistema** | `rules` | Infra | Regras modulares (Caveman, Ponytail Senior Dev, Graphify) sincronizadas com `SOUL.md` | [Preview](./docs/scenes/06_rules_system.png) |
| **07** | **Automações** | `automations` | Infra | Rotina diária 04:00, aprovação de propostas de auto-melhora, checkpoints Git e cron flows | [Preview](./docs/scenes/07_automations_n8n.png) |
| **08** | **Repository Hub** | `repository` | Infra | Git CLI seguro (branches, pull, stash, commit IA), backup recursivo e **AGY Cloud** | [Preview](./docs/scenes/08_repository_hub.png) |
| **09** | **Code Studio** | `code` | Estúdio | Árvore hierárquica, editor, Live Preview, diffs/snapshots e terminal PowerShell | [Preview](./docs/scenes/09_code_studio.png) |
| **10** | **Game Studio Engine** | `game` | Estúdio | Hub real Godot 4.3 portátil, Blender 4.x headless + Viewer 3D WebGL e aba **🔬 REA (Ghidra/JADX)** | [Preview](./docs/scenes/10_game_engine.png) |
| **11** | **OmniMedia Studio** | `omnimedia` | Estúdio | Imagem (Google Flow / FLUX), áudio `.wav` (Windows SAPI), timeline FFmpeg e Cofre | [Preview](./docs/scenes/11_omnimedia_studio.png) |
| **12** | **Research Studio** | `research` | Estúdio | Busca real Web/GitHub/SO/Wikipedia, fetch de URLs e notas sintetizadas no SQLite | [Preview](./docs/scenes/12_research_studio.png) |
| **13** | **Marketing Agency** | `marketing` | Negócios | Geração de `README.md`/posts lendo o projeto + publicação (GitHub Releases/Instagram/Webhook) | [Preview](./docs/scenes/13_marketing_agency.png) |
| **14** | **Finanças & Caixa** | `finances` | Negócios | Livro-caixa SQLite (CSV/gráficos/CFO IA) + consulta oficial à API do PNCP | [Preview](./docs/scenes/14_finances_caixa.png) |

---

## 🔒 Arquitetura de Privacidade & Zero-Leak

O V0id OS foi projetado para uso comercial sério e segurança corporativa:
1. **Isolamento de Estado no Disco Local:** Todos os prompts, sessões, checkpoints e históricos residem em bancos SQLite protegidos (`nexus.db`), ignorados por padrão no controle de versão.
2. **Assets e Mídias Privados:** Imagens, vídeos, modelos 3D e áudios sintetizados permanecem estritamente no armazenamento local (`public/generated/` e `assets/`).
3. **Auditoria Transparente:** Código 100% aberto, sem telemetria embutida, sem conexões ocultas e auditável por qualquer ferramenta SAST/DAST.

---

## 🛠️ Comandos de Desenvolvimento & Testes

```powershell
# Executar a suíte completa de auto-cura e integridade:
npm run test:suite

# Executar testes unitários do roteador e provedores:
npm run test:omniroute

# Executar testes unitários do agente de terminal:
npm run test:agent

# Atualizar o grafo de conhecimento semântico AST (Graphify):
graphify update .
```

---

## 📄 Licença

Este projeto é distribuído sob a licença **MIT**. Consulte o arquivo [LICENSE](./LICENSE) para obter todos os termos e condições.

<br/>

<div align="center">
<sub>V0id OS — Engenharia de Software Soberana & Autonomia Criativa.</sub>
</div>
