import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tools, compressOutput, DANGEROUS_CMD, getRiskyCommandReason, pruneOldScreenshots } from './tools.js';
import { V0idAgent } from './agent.js';
import { V0idWSServer } from './ws_server.js';
import { NexusDB } from '../../03_chat_projects_nexus/nexus-db/nexus.js';

console.log('[TEST] Starting V0id Agent & Tools verification...');

// Isola banco SQLite em pasta temporária para nunca poluir nexus.db de produção
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'v0id-agent-test-'));
const testNexus = new NexusDB(path.join(tmpRoot, 'agent_test.db'));
const snapDir = path.resolve(process.cwd(), '03_chat_projects_nexus', 'nexus-db', 'snapshots');
const snapsBefore = new Set(fs.existsSync(snapDir) ? fs.readdirSync(snapDir) : []);

try {

// 1. Test Tools
// a) write_file & read_file with normalized parameters
const testFile = 'test_tmp_tool.txt';
tools.write_file({ path: testFile, text: 'Line 1\nLine 2\nLine 3\nLine 4' });
const readContent = tools.read_file({ file: testFile, startLine: 2, endLine: 3 });
assert(readContent.includes('Line 2') && readContent.includes('Line 3'), 'read_file failed');
assert(!readContent.includes('Line 1'), 'Line 1 should be excluded by line bounds');

// b) apply_diff
tools.apply_diff({ file: testFile, target: 'Line 2', replacement: 'Line TWO' });
const diffContent = tools.read_file({ filePath: testFile });
assert(diffContent.includes('Line TWO'), 'apply_diff failed');

// b2) apply_diff recusa target ambíguo em vez de editar o trecho errado
tools.write_file({ path: testFile, content: 'x = 1\nx = 1\n' });
assert.throws(() => tools.apply_diff({ file: testFile, target: 'x = 1', replacement: 'x = 2' }), /ambíguo/);

// b3) apply_diff preserva CRLF do arquivo (não converte o arquivo inteiro para LF)
tools.write_file({ path: testFile, content: 'a\r\nb\r\nc\r\n' });
tools.apply_diff({ file: testFile, target: 'a\nb', replacement: 'A\nB' });
assert.strictEqual(fs.readFileSync(path.resolve(process.cwd(), testFile), 'utf8'), 'A\r\nB\r\nc\r\n', 'CRLF must be preserved');

// b4) read_file respeita startLine em arquivo longo sem endLine
tools.write_file({ path: testFile, content: Array.from({ length: 1000 }, (_, i) => `L${i + 1}`).join('\n') });
const longRead = tools.read_file({ file: testFile, startLine: 500 });
assert(longRead.startsWith('L500\n') && longRead.includes('linhas 500 a 849'), 'read_file must honor startLine on long files');

// b5) search_code com aspas na query não quebra (sem shell) — encontra a própria linha deste teste
const quoted = tools.search_code({ query: 'const q = "nunca"; rm -rf' });
assert(quoted.includes('agent.test.js'), 'search_code must handle quotes safely');

// b5b) find_files sem shell: payload malicioso em pattern nunca executa comando
const injectedMarker = path.join(tmpRoot, 'pwned.txt');
const findOut = tools.find_files({ pattern: `*.json"; New-Item -Path "${injectedMarker}" -ItemType File #`, dirPath: '.' });
assert(!fs.existsSync(injectedMarker), 'find_files MUST NOT execute shell commands');
assert(typeof findOut === 'string', 'find_files must return string safely');
const foundSpec = tools.find_files({ pattern: 'V0ID_SPEC.md', dirPath: '.' });
assert(foundSpec.includes('V0ID_SPEC.md'), 'find_files must locate real files');

// b6) guarda de comandos destrutivos — só o regex, NUNCA executar esses comandos num teste
for (const bad of ['format C:', 'Format-Volume -DriveLetter C', 'Remove-Item C:\\ -Recurse', 'rm -rf /', 'del /s /q C:\\*', 'git push -f', 'git push origin main --force', 'shutdown /s', 'diskpart']) {
  assert(DANGEROUS_CMD.test(bad), `guard deveria bloquear: ${bad}`);
}
for (const ok of ['git status', 'rm -rf node_modules', 'del C:\\V0id\\tmp\\a.txt', 'git push origin main', 'npm run format']) {
  assert(!DANGEROUS_CMD.test(ok), `guard não deveria bloquear: ${ok}`);
}

// b7) comandos arriscados pedem confirmação interativa, comandos seguros passam direto
for (const risky of ['rm -rf dist', 'Remove-Item foo.txt', 'git push origin main', 'git reset --hard HEAD~1', 'npm install lodash', 'pip install requests', 'taskkill /PID 9999']) {
  assert(getRiskyCommandReason(risky), `deveria pedir confirmação: ${risky}`);
}
for (const safe of ['git status --short', 'git diff', 'npm test', 'npm run build', 'node -v', 'dir']) {
  assert.strictEqual(getRiskyCommandReason(safe), null, `não deveria pedir confirmação: ${safe}`);
}

// b8) limpeza automática de screenshots antigos mantém os N mais recentes e ignora outros arquivos
const tmpShotsDir = path.resolve(process.cwd(), 'tmp_shots_test_' + Date.now());
fs.mkdirSync(tmpShotsDir, { recursive: true });
for (let i = 1; i <= 5; i++) fs.writeFileSync(path.join(tmpShotsDir, `shot_1000${i}.png`), 'x');
fs.writeFileSync(path.join(tmpShotsDir, 'img_keep.png'), 'x');
pruneOldScreenshots(tmpShotsDir, 2);
const remainingShots = fs.readdirSync(tmpShotsDir).sort();
assert.deepStrictEqual(remainingShots, ['img_keep.png', 'shot_10004.png', 'shot_10005.png'], 'pruneOldScreenshots deve manter apenas os 2 mais recentes + outros arquivos');
fs.rmSync(tmpShotsDir, { recursive: true, force: true });

// c) list_dir
const dirList = tools.list_dir({ dir: '.' });
assert(dirList.includes('V0ID_SPEC.md'), 'list_dir failed');

// d) run_command
const cmdOut = tools.run_command({ cmd: 'node -v' });
assert(cmdOut.startsWith('v22'), 'run_command node -v failed');

// e) compressOutput & rtkSlim=false honor check
const bigText = Array.from({ length: 100 }, (_, i) => `Line ${i}`).join('\n');
const compressed = compressOutput(bigText, 40);
assert(compressed.includes('linhas comprimidas'), 'RTK compression failed');
const fullDirOut = tools.list_dir({ dir: '.', rtkSlim: false });
assert(!fullDirOut.includes('RTK SLIM'), 'list_dir with rtkSlim:false must not truncate');

// Clean temp test file
fs.unlinkSync(path.resolve(process.cwd(), testFile));
console.log('[TEST] Real tools (write, read, diff, list, run_command, RTK) verified!');

// 2. Test WebSocket Server
const testWs = new V0idWSServer(7780);
const started = testWs.start();
assert(started === true, 'WebSocket Server start failed');
testWs.stop();
console.log('[TEST] WebSocket Server lifecycle verified!');

// 3. Test Agent Tool Parsing (Native, JSON, Array, Markdown File Annotations)
const agent = new V0idAgent();

// 3a. Native tool calls
const nativeCalls = [{ tool: 'run_command', args: { command: 'node -v' } }];
const parsedNative = agent.parseTools('', nativeCalls);
assert(parsedNative.length === 1 && parsedNative[0].tool === 'run_command');

// 3b. JSON block
const jsonBlock = '```json\n{"tool": "write_file", "args": {"filePath": "test.txt", "content": "123"}}\n```';
const parsedJson = agent.parseTools(jsonBlock);
assert(parsedJson.length === 1 && parsedJson[0].tool === 'write_file');

// 3c. Markdown code block with filepath comment (Rescue parser)
const mdCommentBlock = '```html\n<!-- filepath: ui-launcher/index.html -->\n<!DOCTYPE html><html><body>Test</body></html>\n```';
const parsedRescue = agent.parseTools(mdCommentBlock, [], { allowGhostWrite: true });
assert(parsedRescue.length === 1 && parsedRescue[0].tool === 'write_file');
assert(parsedRescue[0].args.filePath === 'ui-launcher/index.html');
console.log('[TEST] Tool parsing (native, JSON, rescue markdown) verified!');

// 4. Test Anti-Ghost-Write & Real File Writing Enforcement
console.log('[TEST] Verifying Anti-Ghost-Write and Real File Creation...');

const targetRealFile = 'ui-launcher/test_real_output.html';
if (fs.existsSync(targetRealFile)) fs.unlinkSync(targetRealFile);

let ghostAttempts = 0;
const ghostRouter = {
  async route(prompt) {
    if (prompt.includes('micro-tarefas sequenciais')) {
      return {
        text: JSON.stringify([
          { step: 1, prompt: 'Criar arquivo real ui-launcher/test_real_output.html com HTML do estúdio' }
        ])
      };
    }
    ghostAttempts++;
    if (ghostAttempts === 1) {
      // Attempt 1: Ghost Write (Model returns only text without invoking tools)
      return {
        text: 'Claro! Eu criei o arquivo ui-launcher/test_real_output.html com sucesso. Tudo está pronto.',
        toolCalls: []
      };
    }
    // Attempt 2: After being rejected and re-prompted, model calls write_file
    return {
      text: 'Entendido. Gravando agora o arquivo real via write_file.',
      toolCalls: [
        {
          tool: 'write_file',
          args: {
            filePath: targetRealFile,
            content: '<!DOCTYPE html><h1>V0id Real UI</h1>'
          }
        }
      ]
    };
  }
};

const antiGhostAgent = new V0idAgent({ router: ghostRouter, nexus: testNexus });
const ghostGoalId = await antiGhostAgent.planGoal('Teste Anti-Ghost-Write');
await antiGhostAgent.runLoop();

// Verify that Ghost Attempt 1 was rejected and Attempt 2 actually wrote to disk!
assert(ghostAttempts >= 2, 'Agent should have re-prompted model after Ghost Write attempt');
assert(fs.existsSync(path.resolve(process.cwd(), targetRealFile)), 'File MUST exist on disk before task is done');
const fileContents = fs.readFileSync(path.resolve(process.cwd(), targetRealFile), 'utf8');
assert(fileContents.includes('V0id Real UI'), 'File contents on disk must match tool args');

// Verify task status in SQLite is DONE and recorded toolsExecuted >= 1
const ghostTasks = testNexus.getTasksByGoal(ghostGoalId);
assert(ghostTasks[0].status === 'DONE', 'Task should be DONE after real write');
const checkpoint = JSON.parse(ghostTasks[0].checkpoint_data);
assert(checkpoint.toolsExecuted >= 1, 'Checkpoint must record toolsExecuted >= 1');

// Clean up
fs.unlinkSync(path.resolve(process.cwd(), targetRealFile));
console.log('[TEST] Anti-Ghost-Write successfully rejected text-only and forced real disk write!');

// 5. Test Stubborn Ghost Write Rejection (Never marks DONE if 0 tools executed)
const stubbornRouter = {
  async route() {
    return {
      text: 'Desculpe, sou apenas um modelo de linguagem e não vou chamar ferramentas.',
      toolCalls: []
    };
  }
};
const stubbornAgent = new V0idAgent({ router: stubbornRouter, nexus: testNexus });
const stubbornGoalId = 'goal_stubborn_' + Date.now();
testNexus.createGoal(stubbornGoalId, 'Stubborn Goal');
testNexus.enqueueTask(stubbornGoalId, 1, 'Tarefa que recusa ferramentas');

await stubbornAgent.runLoop();
const stubbornTasks = testNexus.getTasksByGoal(stubbornGoalId);
assert(stubbornTasks[0].status === 'FAILED', 'Stubborn task with zero tools MUST be FAILED, never DONE');
assert(stubbornTasks[0].last_error.includes('Ghost Write'), 'Last error must report Ghost Write');
console.log('[TEST] Fake checkpoint prevention verified: tasks with zero tools are marked FAILED!');

// 6. Test Autopilot blocks approve-verdict risky commands in unattended mode
const riskyRouter = {
  async route() {
    return {
      text: 'Executando limpeza',
      toolCalls: [{ tool: 'run_command', args: { command: 'rm -rf dist' } }]
    };
  }
};
const riskyAgent = new V0idAgent({ router: riskyRouter, nexus: testNexus });
const riskyGoalId = 'goal_risky_' + Date.now();
testNexus.createGoal(riskyGoalId, 'Risky Autopilot Goal');
testNexus.enqueueTask(riskyGoalId, 1, 'Apagar dist automaticamente');
await riskyAgent.runLoop();
const riskyTasks = testNexus.getTasksByGoal(riskyGoalId);
assert(riskyTasks[0].status === 'FAILED', 'Unattended autopilot must block approve-verdict commands');
assert(riskyTasks[0].last_error.includes('Autopilot recusou'), 'Error must explain autopilot firewall refusal');
console.log('[TEST] Unattended autopilot risky-command block verified!');

console.log('[TEST] All Agent, Tools, Anti-Ghost-Write, and Loop tests passed 100%!');
} finally {
  try { testNexus.db.close(); } catch {}
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
  // Remove apenas snapshots gerados durante esta execução de teste
  if (fs.existsSync(snapDir)) {
    for (const f of fs.readdirSync(snapDir)) {
      if (!snapsBefore.has(f)) {
        try { fs.unlinkSync(path.join(snapDir, f)); } catch {}
      }
    }
  }
}
