// Nexus DB - SQLite Cross-Tag & Autonomous Task Queue Engine
// Zero external dependencies, uses Node.js native node:sqlite DatabaseSync

import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { computeAuditHash, verifyAuditChain, redactSecrets } from '../../01_core_security/security-guard/guard.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = path.join(__dirname, 'nexus.db');

export class NexusDB {
  constructor(dbPath = DB_PATH) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
  }

  initSchema() {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        type TEXT DEFAULT 'internal',
        sync_target TEXT,
        created_at TEXT DEFAULT (datetime('now')),
        active INTEGER DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS history_cross_tags (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id TEXT,
        studio TEXT,
        tags TEXT,
        title TEXT,
        content TEXT,
        metadata TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS autonomous_goals (
        id TEXT PRIMARY KEY,
        project_id TEXT DEFAULT 'v0id',
        title TEXT NOT NULL,
        description TEXT,
        status TEXT CHECK(status IN ('PENDING', 'IN_PROGRESS', 'HIBERNATING', 'DONE', 'FAILED')) DEFAULT 'PENDING',
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS task_queue (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        goal_id TEXT NOT NULL,
        step_order INTEGER NOT NULL,
        self_prompt TEXT NOT NULL,
        status TEXT CHECK(status IN ('PENDING', 'IN_PROGRESS', 'HIBERNATING', 'DONE', 'FAILED')) DEFAULT 'PENDING',
        checkpoint_data TEXT,
        last_error TEXT,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (goal_id) REFERENCES autonomous_goals(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS token_hibernation (
        provider TEXT PRIMARY KEY,
        hibernating_until INTEGER NOT NULL,
        reason TEXT,
        retry_after_seconds INTEGER,
        updated_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS provider_metrics (
        provider_id TEXT PRIMARY KEY,
        success_count INTEGER DEFAULT 0,
        error_count INTEGER DEFAULT 0,
        last_latency_ms INTEGER DEFAULT 0,
        avg_latency_ms INTEGER DEFAULT 0,
        last_error TEXT,
        last_used TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS chat_sessions (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        title TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS chat_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id TEXT NOT NULL,
        session_id TEXT DEFAULT 'default',
        sender TEXT NOT NULL,
        text TEXT NOT NULL,
        provider TEXT,
        tier TEXT,
        model TEXT,
        tool_results TEXT,
        is_gold INTEGER DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS security_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id TEXT DEFAULT 'v0id',
        severity TEXT DEFAULT 'info',
        category TEXT NOT NULL,
        detail TEXT NOT NULL,
        action_taken TEXT DEFAULT 'logged',
        prev_hash TEXT,
        entry_hash TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS cron_flows (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        schedule TEXT DEFAULT 'manual',
        trigger_type TEXT DEFAULT 'command',
        payload TEXT NOT NULL,
        project_id TEXT DEFAULT 'v0id',
        active INTEGER DEFAULT 1,
        last_run TEXT,
        last_status TEXT,
        last_output TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS plugins_registry (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        category TEXT DEFAULT 'mcp',
        source_url TEXT,
        config_json TEXT,
        enabled INTEGER DEFAULT 1,
        installed INTEGER DEFAULT 1,
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS research_items (
        id TEXT PRIMARY KEY,
        project_id TEXT DEFAULT 'global',
        source TEXT DEFAULT 'web',
        title TEXT NOT NULL,
        summary TEXT,
        url TEXT,
        tags TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS finance_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id TEXT DEFAULT 'global',
        type TEXT CHECK(type IN ('income', 'expense')) NOT NULL,
        category TEXT DEFAULT 'geral',
        description TEXT NOT NULL,
        amount REAL NOT NULL,
        entry_date TEXT DEFAULT (date('now')),
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS marketing_posts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id TEXT DEFAULT 'v0id',
        channel TEXT DEFAULT 'github',
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        status TEXT DEFAULT 'draft',
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS improvement_proposals (
        id TEXT PRIMARY KEY,
        run_id TEXT,
        title TEXT NOT NULL,
        category TEXT DEFAULT 'quality',
        rationale TEXT NOT NULL,
        target_file TEXT NOT NULL,
        search_block TEXT NOT NULL,
        replace_block TEXT NOT NULL,
        diff_preview TEXT NOT NULL,
        source_context TEXT,
        security_status TEXT CHECK(security_status IN ('PASSED', 'BLOCKED')) NOT NULL,
        security_score INTEGER DEFAULT 0,
        security_report_json TEXT,
        status TEXT CHECK(status IN ('PENDING_APPROVAL', 'BLOCKED_BY_SECURITY', 'APPROVED_APPLIED', 'REJECTED', 'ROLLED_BACK', 'FAILED')) DEFAULT 'PENDING_APPROVAL',
        backup_content TEXT,
        validation_output TEXT,
        applied_at TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS daily_runs (
        id TEXT PRIMARY KEY,
        trigger_source TEXT DEFAULT 'scheduled',
        status TEXT DEFAULT 'RUNNING',
        repos_found INTEGER DEFAULT 0,
        research_found INTEGER DEFAULT 0,
        security_score INTEGER DEFAULT 0,
        sast_findings INTEGER DEFAULT 0,
        tests_passed INTEGER DEFAULT 0,
        tests_failed INTEGER DEFAULT 0,
        proposals_created INTEGER DEFAULT 0,
        proposals_blocked INTEGER DEFAULT 0,
        summary TEXT,
        started_at TEXT DEFAULT (datetime('now')),
        finished_at TEXT
      );

      DELETE FROM chat_messages WHERE LENGTH(TRIM(text)) = 0 OR text IS NULL;
    `);

    for (const ddl of [
      "ALTER TABLE projects ADD COLUMN type TEXT DEFAULT 'internal'",
      'ALTER TABLE projects ADD COLUMN sync_target TEXT',
      "ALTER TABLE chat_messages ADD COLUMN session_id TEXT DEFAULT 'default'",
      'ALTER TABLE security_events ADD COLUMN prev_hash TEXT',
      'ALTER TABLE security_events ADD COLUMN entry_hash TEXT',
      "ALTER TABLE finance_entries ADD COLUMN project_id TEXT DEFAULT 'global'"
    ]) {
      try { this.db.exec(ddl); } catch {}
    }
  }

  // Projects
  getProjects() {
    return this.db.prepare('SELECT * FROM projects ORDER BY created_at ASC').all();
  }

  getProject(projectId) {
    if (!projectId) return null;
    return this.db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  }

  getProjectRoot(projectId) {
    const cwd = process.cwd();
    const v0idRoot = cwd.toLowerCase().endsWith('ui-launcher') ? path.resolve(cwd, '..') : cwd;
    const cleanId = String(projectId || 'global').toLowerCase().trim();

    if (cleanId === 'global') {
      return null;
    }

    if (cleanId === 'v0id') {
      return v0idRoot;
    }

    const row = this.getProject(cleanId);
    if (row) {
      if (row.type === 'local' && row.sync_target && row.sync_target.startsWith('local:')) {
        const localPath = row.sync_target.substring(6).trim();
        if (fs.existsSync(localPath)) return localPath;
      }
    }

    // Se houver diretório dedicado em c:\V0id\projetos\<cleanId>
    const candidate = path.resolve(v0idRoot, 'projetos', cleanId);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    return null;
  }

  // Cross-tag History
  addHistory(projectId, studio, tags, title, content, metadata = {}) {
    const stmt = this.db.prepare(`
      INSERT INTO history_cross_tags (project_id, studio, tags, title, content, metadata)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    return stmt.run(projectId, studio, tags, title, content, JSON.stringify(metadata));
  }

  queryHistoryByTag(tag) {
    const stmt = this.db.prepare(`
      SELECT * FROM history_cross_tags WHERE tags LIKE ? ORDER BY created_at DESC
    `);
    return stmt.all(`%${tag}%`);
  }

  upsertProject({ id, name, description = '', type = 'internal', sync_target = null, active = 1 }) {
    this.db.prepare(`
      INSERT INTO projects (id, name, description, type, sync_target, active)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        description = excluded.description,
        type = excluded.type,
        sync_target = excluded.sync_target,
        active = excluded.active
    `).run(id, name, description, type, sync_target, active);
    return this.getProject(id);
  }

  deleteProject(projectId) {
    const norm = String(projectId || '').toLowerCase();
    this.db.prepare('DELETE FROM chat_messages WHERE LOWER(project_id) = ?').run(norm);
    this.db.prepare('DELETE FROM chat_sessions WHERE LOWER(project_id) = ?').run(norm);
    this.db.prepare('DELETE FROM marketing_posts WHERE LOWER(project_id) = ?').run(norm);
    this.db.prepare('DELETE FROM cron_flows WHERE LOWER(project_id) = ?').run(norm);
    this.db.prepare('DELETE FROM research_items WHERE LOWER(project_id) = ?').run(norm);
    this.db.prepare('DELETE FROM finance_entries WHERE LOWER(project_id) = ?').run(norm);
    this.db.prepare('DELETE FROM projects WHERE id = ?').run(projectId);
    return true;
  }

  // Autonomous Goals
  createGoal(id, title, description = '', projectId = 'v0id') {
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO autonomous_goals (id, project_id, title, description, status, updated_at)
      VALUES (?, ?, ?, ?, 'PENDING', datetime('now'))
    `);
    stmt.run(id, projectId, title, description);
    return id;
  }

  getGoal(id) {
    return this.db.prepare('SELECT * FROM autonomous_goals WHERE id = ?').get(id);
  }

  updateGoalStatus(id, status) {
    const stmt = this.db.prepare(`
      UPDATE autonomous_goals SET status = ?, updated_at = datetime('now') WHERE id = ?
    `);
    return stmt.run(status, id);
  }

  // Task Queue
  enqueueTask(goalId, stepOrder, selfPrompt, checkpointData = null) {
    const stmt = this.db.prepare(`
      INSERT INTO task_queue (goal_id, step_order, self_prompt, status, checkpoint_data)
      VALUES (?, ?, ?, 'PENDING', ?)
    `);
    return stmt.run(goalId, stepOrder, selfPrompt, checkpointData ? JSON.stringify(checkpointData) : null);
  }

  getNextPendingTask() {
    return this.db.prepare(`
      SELECT * FROM task_queue 
      WHERE status IN ('PENDING', 'HIBERNATING')
      ORDER BY step_order ASC, id ASC 
      LIMIT 1
    `).get();
  }

  getTasksByGoal(goalId) {
    return this.db.prepare('SELECT * FROM task_queue WHERE goal_id = ? ORDER BY step_order ASC').all(goalId);
  }

  updateTaskStatus(taskId, status, checkpointData = null, lastError = null) {
    const stmt = this.db.prepare(`
      UPDATE task_queue 
      SET status = ?, 
          checkpoint_data = COALESCE(?, checkpoint_data), 
          last_error = ?, 
          updated_at = datetime('now')
      WHERE id = ?
    `);
    return stmt.run(status, checkpointData ? JSON.stringify(checkpointData) : null, lastError, taskId);
  }

  // Hibernation Management
  setHibernation(provider, durationMs, reason = 'Rate limit 429', retryAfterSec = 65) {
    const until = Date.now() + durationMs;
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO token_hibernation (provider, hibernating_until, reason, retry_after_seconds, updated_at)
      VALUES (?, ?, ?, ?, datetime('now'))
    `);
    stmt.run(provider, until, reason, retryAfterSec);
    return until;
  }

  isProviderHibernating(provider) {
    const record = this.db.prepare('SELECT * FROM token_hibernation WHERE provider = ?').get(provider);
    if (!record) return false;
    if (Date.now() < record.hibernating_until) {
      return { hibernating: true, remainingMs: record.hibernating_until - Date.now(), reason: record.reason };
    }
    this.clearHibernation(provider);
    return false;
  }

  clearHibernation(provider) {
    this.db.prepare('DELETE FROM token_hibernation WHERE provider = ?').run(provider);
  }

  getAllHibernations() {
    return this.db.prepare('SELECT * FROM token_hibernation').all();
  }

  // Provider Metrics & Adaptive Health Tracking
  recordProviderMetric(providerId, success = true, latencyMs = 0, errorMsg = null) {
    try {
      const row = this.db.prepare('SELECT * FROM provider_metrics WHERE provider_id = ?').get(providerId);
      if (row) {
        const newSuccess = success ? row.success_count + 1 : row.success_count;
        const newError = success ? row.error_count : row.error_count + 1;
        const totalReqs = newSuccess + newError;
        const newAvg = Math.round(((row.avg_latency_ms || 0) * (totalReqs - 1) + latencyMs) / totalReqs);
        this.db.prepare(`
          UPDATE provider_metrics 
          SET success_count = ?, error_count = ?, last_latency_ms = ?, avg_latency_ms = ?, last_error = ?, last_used = datetime('now')
          WHERE provider_id = ?
        `).run(newSuccess, newError, latencyMs, newAvg, errorMsg || row.last_error, providerId);
      } else {
        this.db.prepare(`
          INSERT INTO provider_metrics (provider_id, success_count, error_count, last_latency_ms, avg_latency_ms, last_error, last_used)
          VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
        `).run(providerId, success ? 1 : 0, success ? 0 : 1, latencyMs, latencyMs, errorMsg);
      }
    } catch {}
  }

  getProviderMetrics() {
    try {
      return this.db.prepare('SELECT * FROM provider_metrics ORDER BY last_used DESC').all();
    } catch {
      return [];
    }
  }

  // Chat Sessions Management
  getSessions(projectId = 'global') {
    const normProj = (projectId || 'global').toLowerCase();
    return this.db.prepare('SELECT * FROM chat_sessions WHERE LOWER(project_id) = ? ORDER BY updated_at DESC').all(normProj);
  }

  getAllSessions(limit = 200) {
    return this.db.prepare('SELECT * FROM chat_sessions ORDER BY updated_at DESC LIMIT ?').all(limit);
  }

  createSession(projectId = 'global', title = 'Nova Conversa') {
    const normProj = (projectId || 'global').toLowerCase();
    const id = `session_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    this.db.prepare(`
      INSERT INTO chat_sessions (id, project_id, title)
      VALUES (?, ?, ?)
    `).run(id, normProj, title);
    return { id, project_id: normProj, title };
  }

  deleteSession(sessionId) {
    this.db.prepare('DELETE FROM chat_messages WHERE session_id = ?').run(sessionId);
    this.db.prepare('DELETE FROM chat_sessions WHERE id = ?').run(sessionId);
    return true;
  }

  // Persistent Chat History
  saveChatMessage({ projectId = 'global', sessionId = 'default', sender, text, provider = null, tier = null, model = null, toolResults = [] }) {
    if (!text || typeof text !== 'string' || !text.trim()) return null;
    const normProj = (projectId || 'global').toLowerCase();

    // Garante que a sessão existe e atualiza timestamp
    try {
      const sess = this.db.prepare('SELECT id FROM chat_sessions WHERE id = ?').get(sessionId);
      if (!sess) {
        const title = text.replace(/[\r\n]+/g, ' ').slice(0, 32) + (text.length > 32 ? '...' : '');
        this.db.prepare("INSERT OR IGNORE INTO chat_sessions (id, project_id, title) VALUES (?, ?, ?)").run(sessionId, normProj, title);
      } else {
        this.db.prepare("UPDATE chat_sessions SET updated_at = datetime('now') WHERE id = ?").run(sessionId);
      }
    } catch {}

    const scrubbedTools = toolResults && toolResults.length > 0
      ? redactSecrets(JSON.stringify(toolResults))
      : null;

    const stmt = this.db.prepare(`
      INSERT INTO chat_messages (project_id, session_id, sender, text, provider, tier, model, tool_results)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    return stmt.run(
      normProj,
      sessionId,
      sender,
      text,
      provider,
      tier,
      model,
      scrubbedTools
    );
  }

  getChatMessages(projectId = 'global', sessionId = null, limit = 100) {
    const normProj = (projectId || 'global').toLowerCase();
    const rows = sessionId
      ? this.db.prepare(`
          SELECT * FROM (
            SELECT id, project_id, session_id, sender, text, provider, tier, model, tool_results, is_gold, created_at
            FROM chat_messages
            WHERE LOWER(project_id) = ? AND LENGTH(TRIM(text)) > 0 AND session_id = ?
            ORDER BY id DESC LIMIT ?
          ) ORDER BY id ASC
        `).all(normProj, sessionId, limit)
      : this.db.prepare(`
          SELECT * FROM (
            SELECT id, project_id, session_id, sender, text, provider, tier, model, tool_results, is_gold, created_at
            FROM chat_messages
            WHERE LOWER(project_id) = ? AND LENGTH(TRIM(text)) > 0
            ORDER BY id DESC LIMIT ?
          ) ORDER BY id ASC
        `).all(normProj, limit);
    return rows.map(r => ({
      ...r,
      tool_results: r.tool_results ? JSON.parse(r.tool_results) : []
    }));
  }

  markLastMessageGold(projectId = 'global', sessionId = null) {
    const normProj = (projectId || 'global').toLowerCase();
    let last;
    // Assistentes gravam o nome do provedor (ex: "Gemini 3.5 Flash", "OmniRoute Core") ou "v0id" — excluímos apenas o usuário
    if (sessionId) {
      last = this.db.prepare("SELECT id, project_id, session_id, sender, text, created_at FROM chat_messages WHERE LOWER(project_id) = ? AND session_id = ? AND LOWER(sender) NOT IN ('você', 'voce', 'user') ORDER BY id DESC LIMIT 1").get(normProj, sessionId);
    }
    if (!last) {
      last = this.db.prepare("SELECT id, project_id, session_id, sender, text, created_at FROM chat_messages WHERE LOWER(project_id) = ? AND LOWER(sender) NOT IN ('você', 'voce', 'user') ORDER BY id DESC LIMIT 1").get(normProj);
    }
    if (last) {
      this.db.prepare('UPDATE chat_messages SET is_gold = 1 WHERE id = ?').run(last.id);
    }
    return last || null;
  }

  getGoldMessages(limit = 20) {
    return this.db.prepare('SELECT id, project_id, session_id, sender, text, model, created_at FROM chat_messages WHERE is_gold = 1 ORDER BY id DESC LIMIT ?').all(limit);
  }

  // App Settings (shared rules / preferences)
  getSetting(key, fallback = null) {
    const row = this.db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key);
    if (!row) return fallback;
    try { return JSON.parse(row.value); } catch { return row.value; }
  }

  setSetting(key, value) {
    const raw = typeof value === 'string' ? value : JSON.stringify(value);
    this.db.prepare(`
      INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
    `).run(key, raw);
    return value;
  }

  // Security Events Audit Log (Tamper-Evident SHA-256 Hash Chain + DLP Scrub)
  logSecurityEvent({ projectId = 'v0id', severity = 'info', category, detail, actionTaken = 'logged' }) {
    const cleanDetail = redactSecrets(String(detail || '').slice(0, 1000));
    const prevRow = this.db.prepare('SELECT entry_hash FROM security_events WHERE entry_hash IS NOT NULL ORDER BY id DESC LIMIT 1').get();
    const prevHash = prevRow?.entry_hash || 'GENESIS';
    const entryHash = computeAuditHash(prevHash, {
      project_id: projectId,
      severity,
      category,
      detail: cleanDetail,
      action_taken: actionTaken
    });
    return this.db.prepare(`
      INSERT INTO security_events (project_id, severity, category, detail, action_taken, prev_hash, entry_hash)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(projectId, severity, category, cleanDetail, actionTaken, prevHash, entryHash);
  }

  getSecurityEvents(limit = 50) {
    return this.db.prepare('SELECT * FROM security_events ORDER BY id DESC LIMIT ?').all(limit);
  }

  verifySecurityAuditChain() {
    const rowsAsc = this.db.prepare('SELECT * FROM security_events ORDER BY id ASC').all();
    return verifyAuditChain(rowsAsc);
  }

  // Persisted Automation Flows
  getCronFlows() {
    return this.db.prepare('SELECT * FROM cron_flows ORDER BY created_at DESC').all();
  }

  upsertCronFlow({ id, name, schedule = 'manual', trigger_type = 'command', payload, project_id = 'v0id', active = 1 }) {
    const flowId = id || `flow_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    this.db.prepare(`
      INSERT INTO cron_flows (id, name, schedule, trigger_type, payload, project_id, active)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        schedule = excluded.schedule,
        trigger_type = excluded.trigger_type,
        payload = excluded.payload,
        project_id = excluded.project_id,
        active = excluded.active
    `).run(flowId, name, schedule, trigger_type, payload, project_id, active ? 1 : 0);
    return this.db.prepare('SELECT * FROM cron_flows WHERE id = ?').get(flowId);
  }

  recordCronFlowRun(id, status, output) {
    this.db.prepare(`
      UPDATE cron_flows SET last_run = datetime('now'), last_status = ?, last_output = ? WHERE id = ?
    `).run(status, String(output || '').slice(0, 4000), id);
    return this.db.prepare('SELECT * FROM cron_flows WHERE id = ?').get(id);
  }

  deleteCronFlow(id) {
    return this.db.prepare('DELETE FROM cron_flows WHERE id = ?').run(id);
  }

  // Persisted Plugins / MCP Registry
  getPlugins() {
    return this.db.prepare('SELECT * FROM plugins_registry ORDER BY created_at ASC').all();
  }

  upsertPlugin({ id, name, description = '', category = 'mcp', source_url = '', config_json = '{}', enabled = 1, installed = 1 }) {
    this.db.prepare(`
      INSERT INTO plugins_registry (id, name, description, category, source_url, config_json, enabled, installed)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        description = excluded.description,
        category = excluded.category,
        source_url = excluded.source_url,
        config_json = excluded.config_json,
        enabled = excluded.enabled,
        installed = excluded.installed
    `).run(id, name, description, category, source_url, typeof config_json === 'string' ? config_json : JSON.stringify(config_json), enabled ? 1 : 0, installed ? 1 : 0);
    return this.db.prepare('SELECT * FROM plugins_registry WHERE id = ?').get(id);
  }

  deletePlugin(id) {
    return this.db.prepare('DELETE FROM plugins_registry WHERE id = ?').run(id);
  }

  // Research & Discovery Items
  getResearchItems(limit = 50) {
    return this.db.prepare('SELECT * FROM research_items ORDER BY created_at DESC LIMIT ?').all(limit);
  }

  getResearchItemsByTag(tagFragment, limit = 80) {
    return this.db.prepare('SELECT * FROM research_items WHERE tags LIKE ? ORDER BY created_at DESC LIMIT ?').all(`%${tagFragment}%`, limit);
  }

  getResearchItemsExcludingTag(excludeFragment, limit = 80) {
    return this.db.prepare("SELECT * FROM research_items WHERE COALESCE(tags, '') NOT LIKE ? ORDER BY created_at DESC LIMIT ?").all(`%${excludeFragment}%`, limit);
  }

  getResearchItemsFiltered({ excludeTags = ['autoforge', 'pncp'], projectId = null, limit = 100 } = {}) {
    const norm = projectId ? String(projectId).toLowerCase().trim() : '';
    const scoped = Boolean(norm && norm !== 'global' && norm !== 'geral');
    const fetchCap = Math.max(limit * 4, 250);
    const rows = scoped
      ? this.db.prepare("SELECT * FROM research_items WHERE LOWER(COALESCE(project_id, 'global')) = ? ORDER BY created_at DESC LIMIT ?").all(norm, fetchCap)
      : this.db.prepare('SELECT * FROM research_items ORDER BY created_at DESC LIMIT ?').all(fetchCap);
    const blocked = (excludeTags || []).map(t => String(t).toLowerCase()).filter(Boolean);
    return rows.filter(r => {
      const tagStr = String(r.tags || '').toLowerCase();
      return !blocked.some(b => tagStr.includes(b));
    }).slice(0, limit);
  }

  clearHibernations() {
    return this.db.prepare('DELETE FROM token_hibernation').run();
  }

  unmarkGoldMessage(id) {
    return this.db.prepare('UPDATE chat_messages SET is_gold = 0 WHERE id = ?').run(Number(id));
  }

  upsertResearchItem({ id, project_id = 'global', source = 'web', title, summary = '', url = '', tags = '' }) {
    const itemId = id || `res_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    this.db.prepare(`
      INSERT INTO research_items (id, project_id, source, title, summary, url, tags)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        summary = excluded.summary,
        url = excluded.url,
        tags = excluded.tags
    `).run(itemId, project_id, source, title, summary, url, tags);
    return this.db.prepare('SELECT * FROM research_items WHERE id = ?').get(itemId);
  }

  deleteResearchItem(id) {
    return this.db.prepare('DELETE FROM research_items WHERE id = ?').run(id);
  }

  // Finance Ledger (escopado por projeto; 'global' retorna visão consolidada)
  getFinanceEntries(limit = 100, projectId = null) {
    const norm = projectId ? String(projectId).toLowerCase().trim() : '';
    if (norm && norm !== 'global' && norm !== 'geral') {
      return this.db.prepare('SELECT * FROM finance_entries WHERE LOWER(COALESCE(project_id, \'global\')) = ? ORDER BY entry_date DESC, id DESC LIMIT ?').all(norm, limit);
    }
    return this.db.prepare('SELECT * FROM finance_entries ORDER BY entry_date DESC, id DESC LIMIT ?').all(limit);
  }

  addFinanceEntry({ project_id = 'global', type, category = 'geral', description, amount, entry_date = null }) {
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) throw new Error('Valor inválido');
    const normType = type === 'expense' ? 'expense' : 'income';
    const normProj = String(project_id || 'global').toLowerCase().trim() || 'global';
    const stmt = entry_date
      ? this.db.prepare('INSERT INTO finance_entries (project_id, type, category, description, amount, entry_date) VALUES (?, ?, ?, ?, ?, ?)')
      : this.db.prepare('INSERT INTO finance_entries (project_id, type, category, description, amount) VALUES (?, ?, ?, ?, ?)');
    const info = entry_date
      ? stmt.run(normProj, normType, String(category || 'geral').slice(0, 60), String(description).slice(0, 300), num, entry_date)
      : stmt.run(normProj, normType, String(category || 'geral').slice(0, 60), String(description).slice(0, 300), num);
    return this.db.prepare('SELECT * FROM finance_entries WHERE id = ?').get(info.lastInsertRowid);
  }

  updateFinanceEntry(id, { type, category, description, amount, entry_date } = {}) {
    const existing = this.db.prepare('SELECT * FROM finance_entries WHERE id = ?').get(Number(id));
    if (!existing) return null;
    const nextType = type === 'income' || type === 'expense' ? type : existing.type;
    const nextAmount = amount !== undefined ? Number(amount) : Number(existing.amount);
    if (!Number.isFinite(nextAmount) || nextAmount <= 0) throw new Error('Valor inválido');
    const nextCat = category !== undefined ? String(category || 'geral').slice(0, 60) : existing.category;
    const nextDesc = description !== undefined ? String(description).slice(0, 300) : existing.description;
    const nextDate = entry_date || existing.entry_date;
    this.db.prepare(`
      UPDATE finance_entries SET type = ?, category = ?, description = ?, amount = ?, entry_date = ?
      WHERE id = ?
    `).run(nextType, nextCat, nextDesc, nextAmount, nextDate, Number(id));
    return this.db.prepare('SELECT * FROM finance_entries WHERE id = ?').get(Number(id));
  }

  deleteFinanceEntry(id) {
    return this.db.prepare('DELETE FROM finance_entries WHERE id = ?').run(Number(id));
  }

  // Marketing Posts
  getMarketingPosts(projectId = null, limit = 50) {
    if (projectId && projectId !== 'global') {
      return this.db.prepare('SELECT * FROM marketing_posts WHERE LOWER(project_id) = ? ORDER BY id DESC LIMIT ?').all(projectId.toLowerCase(), limit);
    }
    return this.db.prepare('SELECT * FROM marketing_posts ORDER BY id DESC LIMIT ?').all(limit);
  }

  addMarketingPost({ project_id = 'v0id', channel = 'github', title, content, status = 'draft' }) {
    const info = this.db.prepare(`
      INSERT INTO marketing_posts (project_id, channel, title, content, status)
      VALUES (?, ?, ?, ?, ?)
    `).run(project_id, channel, title, content, status);
    return this.db.prepare('SELECT * FROM marketing_posts WHERE id = ?').get(info.lastInsertRowid);
  }

  updateMarketingPost(id, { channel, title, content, status } = {}) {
    const existing = this.db.prepare('SELECT * FROM marketing_posts WHERE id = ?').get(Number(id));
    if (!existing) return null;
    this.db.prepare(`
      UPDATE marketing_posts SET channel = ?, title = ?, content = ?, status = ?
      WHERE id = ?
    `).run(
      channel ?? existing.channel,
      title ?? existing.title,
      content ?? existing.content,
      status ?? existing.status,
      Number(id)
    );
    return this.db.prepare('SELECT * FROM marketing_posts WHERE id = ?').get(Number(id));
  }

  updateMarketingPostStatus(id, status) {
    this.db.prepare('UPDATE marketing_posts SET status = ? WHERE id = ?').run(status, Number(id));
    return this.db.prepare('SELECT * FROM marketing_posts WHERE id = ?').get(Number(id));
  }

  deleteMarketingPost(id) {
    return this.db.prepare('DELETE FROM marketing_posts WHERE id = ?').run(Number(id));
  }

  // Daily Routine Config (persisted in app_settings)
  getDailyConfig() {
    const defaults = {
      enabled: true,
      scheduleTime: '04:00',
      topics: [
        'viral open source AI agents',
        'reverse engineering ghidra frida radare2 decompiler',
        'cybersecurity appsec offensive defensive security',
        'workflow automation mcp server cli tools',
        'local llm inference qwen ollama coding agent',
        'tech developer tools rust typescript performance'
      ],
      researchQueries: [
        'viral github repositories AI agents MCP',
        'reverse engineering binary analysis tools',
        'cybersecurity vulnerability defense automation',
        'autonomous AI agents local LLM tech trends'
      ],
      maxProposalsPerRun: 3,
      autoSelfImprove: true
    };
    const saved = this.getSetting('daily_routine_config', null);
    if (!saved || typeof saved !== 'object') return defaults;
    return {
      ...defaults,
      ...saved,
      topics: Array.isArray(saved.topics) && saved.topics.length > 0 ? saved.topics : defaults.topics,
      researchQueries: Array.isArray(saved.researchQueries) && saved.researchQueries.length > 0 ? saved.researchQueries : defaults.researchQueries
    };
  }

  saveDailyConfig(cfg) {
    const current = this.getDailyConfig();
    const merged = {
      ...current,
      ...cfg,
      scheduleTime: /^\d{2}:\d{2}$/.test(String(cfg?.scheduleTime || '')) ? String(cfg.scheduleTime) : current.scheduleTime,
      maxProposalsPerRun: Math.max(1, Math.min(5, Number(cfg?.maxProposalsPerRun || current.maxProposalsPerRun || 3)))
    };
    this.setSetting('daily_routine_config', merged);
    return merged;
  }

  // Self-Improvement Proposals (Security-Gated, Approval-Required)
  createProposal(p) {
    const id = p.id || `prop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const secStatus = p.security_status === 'PASSED' ? 'PASSED' : 'BLOCKED';
    const initialStatus = secStatus === 'PASSED' ? 'PENDING_APPROVAL' : 'BLOCKED_BY_SECURITY';
    this.db.prepare(`
      INSERT INTO improvement_proposals (
        id, run_id, title, category, rationale, target_file, search_block, replace_block,
        diff_preview, source_context, security_status, security_score, security_report_json, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      p.run_id || null,
      String(p.title || 'Melhoria V0id').slice(0, 180),
      String(p.category || 'quality').slice(0, 40),
      String(p.rationale || '').slice(0, 2000),
      String(p.target_file || ''),
      String(p.search_block || ''),
      String(p.replace_block || ''),
      String(p.diff_preview || '').slice(0, 12000),
      String(p.source_context || '').slice(0, 1000),
      secStatus,
      Number(p.security_score || 0),
      typeof p.security_report_json === 'string' ? p.security_report_json : JSON.stringify(p.security_report_json || {}),
      initialStatus
    );
    return this.getProposal(id);
  }

  getProposal(id) {
    return this.db.prepare('SELECT * FROM improvement_proposals WHERE id = ?').get(id);
  }

  getProposals(limit = 50) {
    return this.db.prepare('SELECT * FROM improvement_proposals ORDER BY created_at DESC LIMIT ?').all(limit);
  }

  updateProposal(id, fields = {}) {
    const cur = this.getProposal(id);
    if (!cur) return null;
    const has = (k) => Object.prototype.hasOwnProperty.call(fields, k);
    const secReport = has('security_report_json')
      ? (typeof fields.security_report_json === 'string' ? fields.security_report_json : JSON.stringify(fields.security_report_json))
      : cur.security_report_json;
    this.db.prepare(`
      UPDATE improvement_proposals
      SET status = ?, security_status = ?, security_score = ?, security_report_json = ?,
          backup_content = ?, validation_output = ?, applied_at = ?
      WHERE id = ?
    `).run(
      has('status') ? fields.status : cur.status,
      has('security_status') ? fields.security_status : cur.security_status,
      has('security_score') ? fields.security_score : cur.security_score,
      secReport,
      has('backup_content') ? fields.backup_content : cur.backup_content,
      has('validation_output') ? fields.validation_output : cur.validation_output,
      has('applied_at') ? fields.applied_at : cur.applied_at,
      id
    );
    return this.getProposal(id);
  }

  // Daily Runs Telemetry
  startDailyRun(id, triggerSource = 'scheduled') {
    const runId = id || `daily_${Date.now()}`;
    this.db.prepare(`
      INSERT INTO daily_runs (id, trigger_source, status) VALUES (?, ?, 'RUNNING')
    `).run(runId, triggerSource);
    return this.db.prepare('SELECT * FROM daily_runs WHERE id = ?').get(runId);
  }

  finishDailyRun(id, stats = {}) {
    this.db.prepare(`
      UPDATE daily_runs
      SET status = ?,
          repos_found = ?,
          research_found = ?,
          security_score = ?,
          sast_findings = ?,
          tests_passed = ?,
          tests_failed = ?,
          proposals_created = ?,
          proposals_blocked = ?,
          summary = ?,
          finished_at = datetime('now')
      WHERE id = ?
    `).run(
      stats.status || 'COMPLETED',
      Number(stats.repos_found || 0),
      Number(stats.research_found || 0),
      Number(stats.security_score || 0),
      Number(stats.sast_findings || 0),
      Number(stats.tests_passed || 0),
      Number(stats.tests_failed || 0),
      Number(stats.proposals_created || 0),
      Number(stats.proposals_blocked || 0),
      String(stats.summary || '').slice(0, 4000),
      id
    );
    return this.db.prepare('SELECT * FROM daily_runs WHERE id = ?').get(id);
  }

  getDailyRuns(limit = 20) {
    return this.db.prepare('SELECT * FROM daily_runs ORDER BY started_at DESC LIMIT ?').all(limit);
  }
}

export const nexus = new NexusDB();
