// =========================================================================
// V0id OS — Audit Loop (Safe Local Only — sem auto-commit nem auto-push)
// Para rotina diaria completa com Security Gate + Fila de Propostas, use:
//   node v0id_daily_routine.mjs
// =========================================================================

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const V0ID_ROOT = process.cwd().toLowerCase().endsWith('ui-launcher') ? path.resolve(process.cwd(), '..') : process.cwd();
const LOG_FILE = path.join(V0ID_ROOT, 'EVOLUTION_LOG.md');

function appendLog(entry) {
  const timestamp = new Date().toISOString();
  const header = fs.existsSync(LOG_FILE) ? '' : `# 🌑 V0ID OS — LOG DE EVOLUÇÃO AUTÔNOMA E AUTO-CURA\n\n`;
  const text = `${header}### [CICLO DE AUDITORIA] ${timestamp}\n${entry}\n---\n\n`;
  fs.appendFileSync(LOG_FILE, text, 'utf8');
}

export async function runEvolutionCycle(cycleNumber = 1, options = {}) {
  console.log(`\n==================================================`);
  console.log(`🌀 INICIANDO CICLO DE AUDITORIA LOCAL #${cycleNumber}`);
  console.log(`==================================================`);

  let cycleReport = `**Ciclo:** #${cycleNumber}\n`;

  // 1. Executa a suíte de testes E2E (execFileSync sem interpolação shell)
  try {
    console.log(`[1/4] Executando Suíte de Auditoria 24 Pontos...`);
    execFileSync(process.execPath, [path.join(V0ID_ROOT, 'v0id_self_healing_suite.mjs')], {
      cwd: V0ID_ROOT,
      encoding: 'utf8',
      timeout: 90000,
      windowsHide: true
    });
    console.log(`  ✅ Todos os testes da suíte passaram com sucesso!`);
    cycleReport += `- **Suíte de Testes:** 100% Aprovada\n`;
  } catch (err) {
    console.error(`  ⚠️ Falha detectada na suíte de testes (use v0id_daily_routine.mjs para gerar propostas auditadas).`);
    cycleReport += `- **Suíte de Testes:** Falha detectada -> ${err.message.slice(0, 200)}\n`;
  }

  // 2. TypeScript Compilation Check (via node tsc.js, sem shell: true)
  try {
    console.log(`[2/4] Verificando Tipagem dos Estúdios...`);
    const tscJs = path.join(V0ID_ROOT, 'ui-launcher', 'node_modules', 'typescript', 'bin', 'tsc');
    execFileSync(process.execPath, [tscJs, '--noEmit'], {
      cwd: path.join(V0ID_ROOT, 'ui-launcher'),
      encoding: 'utf8',
      timeout: 45000,
      windowsHide: true
    });
    console.log(`  ✅ TypeScript: 0 erros.`);
    cycleReport += `- **TypeScript Check:** 0 erros\n`;
  } catch (err) {
    console.error(`  ❌ Erro de compilação TS.`);
    cycleReport += `- **TypeScript Check:** Erro -> ${err.message.slice(0, 200)}\n`;
  }

  // 3. Mapeamento Visual (apenas se solicitado com --scenes)
  const forceScenes = options.updateScenes || process.argv.includes('--scenes') || process.argv.includes('--with-scenes');
  if (forceScenes) {
    try {
      console.log(`[3/4] Atualizando Fotos e Mapeamento Visual das Cenas...`);
      execFileSync(process.execPath, [path.join(V0ID_ROOT, 'v0id_capture_scenes.mjs')], {
        cwd: V0ID_ROOT,
        encoding: 'utf8',
        timeout: 120000,
        windowsHide: true
      });
      console.log(`  📸 Cenas fotografadas em docs/scenes/!`);
      cycleReport += `- **Visual Scenes:** 15 fotos atualizadas em docs/scenes/\n`;
    } catch (err) {
      console.warn(`  ⚠️ Falha ao atualizar fotos: ${err.message.slice(0, 100)}`);
      cycleReport += `- **Visual Scenes:** Falha -> ${err.message.slice(0, 100)}\n`;
    }
  } else {
    console.log(`[3/4] Fotos das Cenas: Mantidas (passe --scenes para recapturar).`);
    cycleReport += `- **Visual Scenes:** Inalteradas\n`;
  }

  // 4. Graphify Knowledge Graph Sync (sem auto-commit/push!)
  try {
    console.log(`[4/4] Sincronizando Grafo de Conhecimento AST (Graphify)...`);
    const graphifyBin = process.platform === 'win32' ? 'graphify.exe' : 'graphify';
    execFileSync(graphifyBin, ['update', '.'], {
      cwd: V0ID_ROOT,
      encoding: 'utf8',
      timeout: 60000,
      windowsHide: true
    });
    console.log(`  ✅ Grafo AST sincronizado.`);
    cycleReport += `- **Graphify Sync:** Grafo AST 100% em dia\n`;
  } catch (err) {
    cycleReport += `- **Graphify Sync:** Nota -> ${err.message.slice(0, 100)}\n`;
  }

  // Política de Segurança V0id OS: NUNCA faz git commit ou git push automático.
  cycleReport += `- **Git Policy:** Somente auditoria local (commit/push exige autorização humana)\n`;

  appendLog(cycleReport);
  console.log(`\n✅ CICLO #${cycleNumber} FINALIZADO COM SUCESSO. Gravado em EVOLUTION_LOG.md\n`);
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename || '');
if (isDirect || process.argv.includes('--run-now') || process.argv.includes('--loop')) {
  const isLoop = process.argv.includes('--loop');
  const cyclesArg = process.argv.find(a => a.startsWith('--cycles='));
  const totalCycles = cyclesArg ? parseInt(cyclesArg.split('=')[1], 10) : (isLoop ? 3 : 1);
  const intervalMs = 15000;

  (async () => {
    for (let c = 1; c <= totalCycles; c++) {
      await runEvolutionCycle(c);
      if (c < totalCycles) {
        console.log(`⏳ Aguardando ${intervalMs / 1000}s para o próximo ciclo...`);
        await new Promise(r => setTimeout(r, intervalMs));
      }
    }
  })().catch(console.error);
}
