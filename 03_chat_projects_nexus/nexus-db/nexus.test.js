import { NexusDB } from './nexus.js';
import { mergeEnvContent, parseEnvContent } from '../../01_core_security/omni-router/env_loader.js';
import { createSnapshot, listSnapshots, rollbackSnapshot } from '../../01_core_security/v0id-cli/tools.js';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

console.log('[TEST] Initializing Nexus DB & Core P0/P1 regression verification...');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'v0id-test-'));
const dbFile = path.join(tmpDir, 'fresh_nexus.db');

try {
  // 1. Fresh-install schema MUST include projects.type and projects.sync_target (P0 fix)
  const db = new NexusDB(dbFile);
  db.upsertProject({ id: 'demo_proj', name: 'Demo', type: 'local', sync_target: `local:${tmpDir}` });
  const projs = db.getProjects();
  assert(projs.some(p => p.id === 'demo_proj' && p.type === 'local' && p.sync_target === `local:${tmpDir}`), 'Fresh DB must support projects.type and sync_target');
  assert.strictEqual(db.getProjectRoot('demo_proj'), tmpDir, 'getProjectRoot must resolve local: folder');

  // 2. getChatMessages MUST return the NEWEST N messages in ascending order (P0 fix)
  for (let i = 1; i <= 15; i++) {
    db.saveChatMessage({ projectId: 'demo_proj', sessionId: 's1', sender: 'Você', text: `msg_${i}` });
  }
  const latest5 = db.getChatMessages('demo_proj', 's1', 5);
  assert.strictEqual(latest5.length, 5);
  assert.strictEqual(latest5[0].text, 'msg_11', 'Oldest of latest 5 must be msg_11');
  assert.strictEqual(latest5[4].text, 'msg_15', 'Newest of latest 5 must be msg_15');

  // 3. markLastMessageGold must scope by session_id, work with real provider names, and populate getGoldMessages
  db.saveChatMessage({ projectId: 'demo_proj', sessionId: 's1', sender: 'Gemini 3.5 Flash (Ultra-Fluido) [Key 1]', text: 'gold_answer_s1' });
  db.saveChatMessage({ projectId: 'demo_proj', sessionId: 's1', sender: 'Você', text: 'user_followup_ignored' });
  db.saveChatMessage({ projectId: 'demo_proj', sessionId: 's2', sender: 'OmniRoute Core', text: 'other_answer_s2' });
  const marked = db.markLastMessageGold('demo_proj', 's1');
  assert.strictEqual(marked?.text, 'gold_answer_s1', 'Gold mark must target last assistant reply even when sender is provider name');
  assert(db.getGoldMessages(10).some(m => m.text === 'gold_answer_s1'), 'getGoldMessages must return marked message');
  db.unmarkGoldMessage(marked.id);
  assert(!db.getGoldMessages(10).some(m => m.id === marked.id), 'unmarkGoldMessage must remove gold flag');

  // Research scoping & tag exclusions (Studio 6)
  db.upsertResearchItem({ id: 'r_proj', project_id: 'demo_proj', title: 'Proj Doc', tags: 'react' });
  db.upsertResearchItem({ id: 'r_pncp', project_id: 'demo_proj', title: 'PNCP Tender', tags: 'pncp,SP' });
  db.upsertResearchItem({ id: 'r_af', project_id: 'global', title: 'AutoForge Repo', tags: 'autoforge,github' });
  const scopedRes = db.getResearchItemsFiltered({ projectId: 'demo_proj' });
  assert.strictEqual(scopedRes.length, 1, 'Filtered research must exclude autoforge/pncp and scope by project');
  assert.strictEqual(scopedRes[0].id, 'r_proj');
  db.clearHibernations();

  // 4. Persisted studio tables (settings, security_events, cron_flows, plugins, research, finances, marketing)
  db.setSetting('v0id_rules', { ponytail: true, cavemanMode: true });
  assert.strictEqual(db.getSetting('v0id_rules').cavemanMode, true);
  db.logSecurityEvent({ projectId: 'demo_proj', severity: 'warn', category: 'TEST', detail: 'ok', actionTaken: 'logged' });
  assert.strictEqual(db.getSecurityEvents(5).length, 1);
  const flow = db.upsertCronFlow({ name: 'Echo', payload: 'echo hi', project_id: 'demo_proj' });
  assert.strictEqual(db.getCronFlows().length, 1);
  db.recordCronFlowRun(flow.id, 'ok', 'hi');
  db.upsertPlugin({ id: 'p1', name: 'Plugin 1' });
  assert.strictEqual(db.getPlugins().length, 1);
  const fin1 = db.addFinanceEntry({ project_id: 'demo_proj', type: 'income', description: 'Venda Demo', amount: 120.5, entry_date: '2026-12-01' });
  db.addFinanceEntry({ project_id: 'other_proj', type: 'expense', description: 'Servidor Outro', amount: 50 });
  assert.strictEqual(db.getFinanceEntries(5, 'demo_proj').length, 1, 'Finances must filter by project_id');
  assert.strictEqual(db.getFinanceEntries(5, 'demo_proj')[0].amount, 120.5);
  const fin1Updated = db.updateFinanceEntry(fin1.id, { amount: 250.75, category: 'saas', description: 'Venda Demo Atualizada' });
  assert.strictEqual(fin1Updated.amount, 250.75);
  assert.strictEqual(fin1Updated.category, 'saas');
  assert.strictEqual(db.getFinanceEntries(5, 'global').length, 2, 'Global finances must show consolidated view');
  const mkt1 = db.addMarketingPost({ project_id: 'demo_proj', channel: 'github', title: 'Release', content: 'v1' });
  assert.strictEqual(db.getMarketingPosts('demo_proj', 5).length, 1);
  const mktUpdated = db.updateMarketingPost(mkt1.id, { title: 'Release v1.1', status: 'published' });
  assert.strictEqual(mktUpdated.title, 'Release v1.1');
  assert.strictEqual(mktUpdated.status, 'published');

  // 5. deleteProject cleans orphan sessions and messages
  db.deleteProject('demo_proj');
  assert.strictEqual(db.getSessions('demo_proj').length, 0);
  assert.strictEqual(db.getChatMessages('demo_proj', 's1', 10).length, 0);

  // 6. mergeEnvContent MUST NEVER wipe unrelated keys (Marketing P0 fix)
  const originalEnv = '# Secrets\nGEMINI_API_KEY=secret_gem\nGROQ_API_KEY=secret_groq\nINSTAGRAM_ACCOUNT_ID=old\n';
  const mergedEnv = mergeEnvContent(originalEnv, { INSTAGRAM_ACCOUNT_ID: 'new_id', GITHUB_TOKEN: 'ghp_test' });
  const parsedEnv = parseEnvContent(mergedEnv);
  assert.strictEqual(parsedEnv.GEMINI_API_KEY, 'secret_gem', 'GEMINI_API_KEY must be preserved');
  assert.strictEqual(parsedEnv.GROQ_API_KEY, 'secret_groq', 'GROQ_API_KEY must be preserved');
  assert.strictEqual(parsedEnv.INSTAGRAM_ACCOUNT_ID, 'new_id', 'Existing key must be updated');
  assert.strictEqual(parsedEnv.GITHUB_TOKEN, 'ghp_test', 'New key must be appended');

  // 7. Scoped snapshots & new-file rollback cleanup
  const dirA = path.join(tmpDir, 'projA');
  const dirB = path.join(tmpDir, 'projB');
  fs.mkdirSync(dirA, { recursive: true });
  fs.mkdirSync(dirB, { recursive: true });
  const fileA = path.join(dirA, 'a.txt');
  const fileB = path.join(dirB, 'b.txt');
  fs.writeFileSync(fileA, 'beforeA', 'utf8');
  const snapA = createSnapshot(fileA);
  const snapNewB = createSnapshot(fileB);
  fs.writeFileSync(fileA, 'afterA', 'utf8');
  fs.writeFileSync(fileB, 'createdB', 'utf8');

  const snapsA = listSnapshots(20, dirA);
  assert(snapsA.some(s => s.id === snapA), 'listSnapshots(dirA) must include snapA');
  assert(!snapsA.some(s => s.id === snapNewB), 'listSnapshots(dirA) must NOT leak snapNewB from dirB');

  rollbackSnapshot(snapA);
  assert.strictEqual(fs.readFileSync(fileA, 'utf8'), 'beforeA', 'Rollback must restore original content');
  assert(!listSnapshots(20, dirA).some(s => s.id === snapA), 'Reverted snapshot must be removed');

  rollbackSnapshot(snapNewB);
  assert(!fs.existsSync(fileB), 'Rollback of new file must delete the created file');

  db.db.close();
  console.log('[TEST] Nexus DB, .env merge, and scoped snapshot regression suite PASSED 100%!');
} finally {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
}
