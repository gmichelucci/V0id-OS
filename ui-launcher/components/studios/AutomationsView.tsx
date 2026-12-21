import React, { useState, useEffect, useRef } from 'react';
import BlackHoleIcon from '../icons/BlackHoleIcon';

interface CheckpointItem {
  tag: string;
  commit: string;
  date: string;
  subject: string;
}

interface PersistedFlow {
  id: string;
  name: string;
  schedule: string;
  trigger_type: 'command' | 'prompt';
  payload: string;
  project_id: string;
  active: number;
  last_run?: string;
  last_status?: string;
  last_output?: string;
}

interface WindowsTaskStatus {
  supported: boolean;
  exists: boolean;
  taskName: string;
  state: string;
  enabled: boolean;
  scheduleTime: string | null;
  nextRunTime: string | null;
  lastRunTime: string | null;
  lastTaskResult: number | null;
  error?: string;
}

interface DailyConfig {
  enabled: boolean;
  scheduleTime: string;
  topics: string[];
  maxProposalsPerRun: number;
  autoSelfImprove: boolean;
}

interface DailyRunItem {
  id: string;
  trigger_source: string;
  status: string;
  repos_found: number;
  research_found: number;
  security_score: number;
  sast_findings: number;
  tests_passed: number;
  tests_failed: number;
  proposals_created: number;
  proposals_blocked: number;
  summary: string;
  started_at: string;
  finished_at?: string;
}

interface ProposalItem {
  id: string;
  title: string;
  category: string;
  rationale: string;
  target_file: string;
  diff_preview: string;
  source_context?: string;
  security_status: 'PASSED' | 'BLOCKED';
  security_score: number;
  securityReport?: {
    passed?: boolean;
    score?: number;
    blockers?: string[];
    warnings?: string[];
    rulesChecked?: number;
  };
  status: 'PENDING_APPROVAL' | 'BLOCKED_BY_SECURITY' | 'APPROVED_APPLIED' | 'REJECTED' | 'ROLLED_BACK' | 'FAILED';
  validation_output?: string;
  hasBackup?: boolean;
  applied_at?: string;
  created_at: string;
}

export default function AutomationsView({ activeProject, projectId = 'v0id' }: { activeProject: string; projectId?: string }) {
  const [flows, setFlows] = useState<PersistedFlow[]>([]);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [isLoopRunning, setIsLoopRunning] = useState(false);
  const [loopPid, setLoopPid] = useState<number | null>(null);
  const [recentLogs, setRecentLogs] = useState<string>('Carregando registros...');
  const [currentCommit, setCurrentCommit] = useState<string>('');
  const [currentBranch, setCurrentBranch] = useState<string>('main');
  const [checkpoints, setCheckpoints] = useState<CheckpointItem[]>([]);
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [isActionPending, setIsActionPending] = useState(false);
  const [rollbackModalOpen, setRollbackModalOpen] = useState(false);

  // Rotina Diaria (04:00 Windows Task Scheduler) & Fila de Auto-Melhora
  const [windowsTask, setWindowsTask] = useState<WindowsTaskStatus | null>(null);
  const [dailyRunning, setDailyRunning] = useState(false);
  const [dailyPid, setDailyPid] = useState<number | null>(null);
  const [dailyLog, setDailyLog] = useState<string>('');
  const [dailyRuns, setDailyRuns] = useState<DailyRunItem[]>([]);
  const [proposals, setProposals] = useState<ProposalItem[]>([]);
  const [expandedProposalId, setExpandedProposalId] = useState<string | null>(null);
  const [proposalBusyId, setProposalBusyId] = useState<string | null>(null);

  const configLoadedRef = useRef(false);
  const [scheduleTime, setScheduleTime] = useState('04:00');
  const [dailyEnabled, setDailyEnabled] = useState(true);
  const [autoSelfImprove, setAutoSelfImprove] = useState(true);
  const [topicsText, setTopicsText] = useState('');

  const [editingFlow, setEditingFlow] = useState<Partial<PersistedFlow> | null>(null);
  const [runningFlowId, setRunningFlowId] = useState<string | null>(null);

  const logTerminalRef = useRef<HTMLPreElement | null>(null);
  const dailyLogRef = useRef<HTMLPreElement | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 4200);
  };

  const fetchStatus = async () => {
    try {
      const res = await fetch(`/api/automations?t=${Date.now()}`);
      const data = await res.json();
      if (data.success) {
        setIsLoopRunning(data.isRunning);
        setLoopPid(data.pid);
        setRecentLogs(data.recentLogs || 'Nenhum log disponível.');
        setCurrentCommit(data.currentCommit || '');
        setCurrentBranch(data.currentBranch || 'main');
        const tags: CheckpointItem[] = data.checkpoints || [];
        setCheckpoints(tags);
        setSelectedTag(prev => (prev && tags.some(t => t.tag === prev) ? prev : tags[0]?.tag || ''));
        if (Array.isArray(data.flows)) setFlows(data.flows);

        setWindowsTask(data.windowsTask || null);
        setDailyRunning(Boolean(data.dailyRunning));
        setDailyPid(data.dailyPid || null);
        setDailyLog(data.dailyLog || '');
        if (Array.isArray(data.dailyRuns)) setDailyRuns(data.dailyRuns);
        if (Array.isArray(data.proposals)) setProposals(data.proposals);

        if (data.dailyConfig && !configLoadedRef.current) {
          const cfg: DailyConfig = data.dailyConfig;
          setScheduleTime(cfg.scheduleTime || '04:00');
          setDailyEnabled(cfg.enabled !== false);
          setAutoSelfImprove(cfg.autoSelfImprove !== false);
          setTopicsText((cfg.topics || []).join('\n'));
          configLoadedRef.current = true;
        }
      }
    } catch {}
  };

  useEffect(() => {
    fetchStatus();
  }, []);

  useEffect(() => {
    // Poll lento (15s) em idle e rápido (4s) apenas enquanto algum loop/rotina estiver rodando
    const ms = (isLoopRunning || dailyRunning) ? 4000 : 15000;
    const interval = setInterval(fetchStatus, ms);
    return () => clearInterval(interval);
  }, [isLoopRunning, dailyRunning]);

  useEffect(() => {
    if (logTerminalRef.current) {
      logTerminalRef.current.scrollTop = logTerminalRef.current.scrollHeight;
    }
  }, [recentLogs]);

  useEffect(() => {
    if (dailyLogRef.current) {
      dailyLogRef.current.scrollTop = dailyLogRef.current.scrollHeight;
    }
  }, [dailyLog]);

  const callControl = async (action: string, body?: any) => {
    setIsActionPending(true);
    try {
      const res = await fetch(`/api/automations?action=${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {})
      });
      const data = await res.json();
      showToast(data.success ? (data.message || 'Operação concluída.') : `❌ ${data.error || 'Falha na operação'}`);
      await fetchStatus();
    } catch (err: any) {
      showToast(`Erro: ${err.message}`);
    } finally {
      setIsActionPending(false);
    }
  };

  const handleSaveDailyConfig = async () => {
    const topics = topicsText.split(/\r?\n|,/).map(s => s.trim()).filter(Boolean);
    await callControl('save_daily_config', {
      enabled: dailyEnabled,
      scheduleTime,
      autoSelfImprove,
      topics
    });
  };

  const handleProposalAction = async (action: 'approve_proposal' | 'reject_proposal' | 'rollback_proposal', prop: ProposalItem) => {
    if (action === 'approve_proposal') {
      if (!confirm(`Autorizar aplicação do patch "${prop.title}" em ${prop.target_file}?\n\nO V0id re-executará o Security Scan ao vivo + validação TypeScript/Testes (com rollback automático se falhar).`)) return;
    }
    setProposalBusyId(prop.id);
    try {
      const res = await fetch(`/api/automations?action=${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: prop.id })
      });
      const data = await res.json();
      showToast(data.success ? (data.message || 'Atualizado!') : `❌ ${data.error || 'Ação recusada'}`);
      await fetchStatus();
    } catch (err: any) {
      showToast(`Erro: ${err.message}`);
    } finally {
      setProposalBusyId(null);
    }
  };

  const executeRollback = async () => {
    if (!selectedTag) {
      showToast('Selecione um checkpoint válido antes de reverter.');
      return;
    }
    setRollbackModalOpen(false);
    await callControl('rollback', { targetTag: selectedTag });
  };

  const handleSaveFlow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFlow?.name || !editingFlow?.payload) return;
    try {
      const res = await fetch('/api/automations?action=save_flow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingFlow.id,
          name: editingFlow.name,
          schedule: editingFlow.schedule || 'manual',
          trigger_type: editingFlow.trigger_type || 'command',
          payload: editingFlow.payload,
          project_id: editingFlow.project_id || projectId || 'v0id',
          active: editingFlow.active !== 0
        })
      });
      const data = await res.json();
      if (data.success) {
        setFlows(data.flows || []);
        setEditingFlow(null);
        showToast('Fluxo salvo no Nexus DB!');
      } else {
        showToast(`Erro: ${data.error}`);
      }
    } catch (err: any) {
      showToast(`Erro: ${err.message}`);
    }
  };

  const handleRunFlow = async (flow: PersistedFlow, confirmed = false) => {
    setRunningFlowId(flow.id);
    try {
      const res = await fetch('/api/automations?action=run_flow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: flow.id, confirmed })
      });
      const data = await res.json();
      if (data.approvalRequired && !confirmed) {
        if (confirm(`⚠️ Autorização necessária (${data.ruleId || 'RISKY'}):\n${data.reason}\n\nComando: ${flow.payload}\n\nDeseja autorizar a execução deste fluxo?`)) {
          setRunningFlowId(null);
          await handleRunFlow(flow, true);
          return;
        }
        showToast('Execução do fluxo cancelada.');
        return;
      }
      if (Array.isArray(data.flows)) setFlows(data.flows);
      showToast(data.success ? `Fluxo "${flow.name}" executado!` : (data.error || `Fluxo "${flow.name}" retornou erro.`));
    } catch (err: any) {
      showToast(`Erro ao executar fluxo: ${err.message}`);
    } finally {
      setRunningFlowId(null);
    }
  };

  const handleDeleteFlow = async (id: string) => {
    if (!confirm('Excluir este fluxo do SQLite?')) return;
    try {
      const res = await fetch('/api/automations?action=delete_flow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id })
      });
      const data = await res.json();
      if (data.success) setFlows(data.flows || []);
    } catch {}
  };

  const pendingProposals = proposals.filter(p => p.status === 'PENDING_APPROVAL');

  const statusBadge = (status: ProposalItem['status']) => {
    switch (status) {
      case 'PENDING_APPROVAL': return 'bg-amber-950/70 text-amber-300 border-amber-500/50';
      case 'APPROVED_APPLIED': return 'bg-emerald-950/70 text-emerald-300 border-emerald-500/50';
      case 'BLOCKED_BY_SECURITY': return 'bg-rose-950/80 text-rose-300 border-rose-500/60';
      case 'REJECTED': return 'bg-gray-900 text-gray-400 border-gray-700';
      case 'ROLLED_BACK': return 'bg-sky-950/70 text-sky-300 border-sky-500/50';
      case 'FAILED': return 'bg-red-950/70 text-red-300 border-red-500/50';
    }
  };

  return (
    <div className="flex-1 flex flex-col p-6 overflow-y-auto bg-[#040408] text-gray-200 select-text space-y-6">
      {toastMsg && (
        <div className="fixed top-4 right-4 z-50 bg-indigo-600 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-2xl border border-indigo-400/40 animate-fade-in">
          {toastMsg}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#181824]">
        <div>
          <div className="flex items-center gap-2.5 mb-1 flex-wrap">
            <span className="text-xl">🤖</span>
            <h2 className="text-base font-extrabold text-white tracking-wide">
              Automações Diárias (04:00), Auto-Melhora c/ Aprovação & Fluxos
            </h2>
            <span className="text-[10px] bg-indigo-950 text-indigo-300 border border-indigo-800 px-2.5 py-0.5 rounded-full font-mono font-bold">
              HEAD: {currentBranch}@{currentCommit || '?'}
            </span>
          </div>
          <p className="text-xs text-gray-400">
            Varredura e Security Scan automáticos todo dia no Windows; melhorias reais no código só são aplicadas com sua autorização + aprovação no V0id Security Scan.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => callControl('checkpoint')}
            disabled={isActionPending}
            className="bg-[#121220] hover:bg-[#1c1c30] text-gray-200 border border-[#26263e] text-xs font-bold px-3.5 py-2 rounded-xl transition cursor-pointer"
          >
            💾 Salvar Checkpoint (HEAD)
          </button>
          <button
            onClick={() => setRollbackModalOpen(true)}
            disabled={isActionPending || checkpoints.length === 0}
            className="bg-red-950/40 hover:bg-red-900/60 disabled:opacity-40 text-red-300 border border-red-500/40 text-xs font-bold px-3.5 py-2 rounded-xl transition cursor-pointer"
          >
            ⏪ Rollback Seguro ({checkpoints.length} tags)
          </button>
        </div>
      </div>

      {/* 1. ROTINA DIARIA AUTOMATICA (WINDOWS TASK SCHEDULER 04:00) */}
      <div className="bg-[#090912] border border-cyan-500/35 rounded-3xl p-5 shadow-2xl space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#1c1c2e]">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap mb-1">
              <span className="text-lg">🕒</span>
              <h3 className="text-sm font-black text-white">Rotina Diária Automática — Windows Task Scheduler</h3>
              <span className={`text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-full border ${
                windowsTask?.exists && windowsTask.enabled
                  ? 'bg-emerald-950 text-emerald-300 border-emerald-500/60'
                  : 'bg-rose-950 text-rose-300 border-rose-500/60'
              }`}>
                {windowsTask?.exists
                  ? (windowsTask.enabled ? `ATIVA NO WINDOWS (${windowsTask.scheduleTime || scheduleTime})` : 'PAUSADA NO WINDOWS')
                  : 'NÃO REGISTRADA'}
              </span>
              {dailyRunning && (
                <span className="text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-full border bg-cyan-950 text-cyan-300 border-cyan-500/60 animate-pulse">
                  EXECUTANDO AGORA (PID {dailyPid})
                </span>
              )}
            </div>
            <p className="text-xs text-gray-400">
              Tarefa <code className="text-cyan-300">{windowsTask?.taskName || 'V0id_OS_Daily_Routine'}</code> — roda mesmo com o V0id fechado (e executa ao ligar o PC se perdeu o horário).
              {windowsTask?.nextRunTime && <span className="ml-2 text-emerald-400 font-mono">Próxima: {windowsTask.nextRunTime}</span>}
              {windowsTask?.lastRunTime && <span className="ml-2 text-gray-500 font-mono">• Última: {windowsTask.lastRunTime}</span>}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => callControl('run_daily')}
              disabled={isActionPending || dailyRunning}
              className="bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-black font-black text-xs px-4 py-2.5 rounded-xl cursor-pointer"
            >
              {dailyRunning ? '⏳ Varrendo...' : '▶️ Executar Rotina Agora'}
            </button>
            <button
              onClick={handleSaveDailyConfig}
              disabled={isActionPending}
              className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold text-xs px-4 py-2.5 rounded-xl cursor-pointer"
            >
              💾 Salvar & Sincronizar Windows
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="bg-[#05050b] border border-[#1a1a2c] rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-gray-300">Horário Diário (24h)</label>
              <input
                type="time"
                value={scheduleTime}
                onChange={e => setScheduleTime(e.target.value)}
                className="bg-[#0d0d18] border border-[#282840] rounded-lg px-2.5 py-1 text-xs font-mono text-cyan-300 outline-none"
              />
            </div>
            <label className="flex items-center justify-between text-xs text-gray-300 cursor-pointer">
              <span>Ativar no Agendador do Windows</span>
              <input type="checkbox" checked={dailyEnabled} onChange={e => setDailyEnabled(e.target.checked)} className="accent-cyan-500" />
            </label>
            <label className="flex items-center justify-between text-xs text-gray-300 cursor-pointer">
              <span>Gerar Propostas de Auto-Melhora (Gate Segurança)</span>
              <input type="checkbox" checked={autoSelfImprove} onChange={e => setAutoSelfImprove(e.target.checked)} className="accent-emerald-500" />
            </label>
            <div className="text-[10px] text-gray-500 pt-1 border-t border-[#181828]">
              Auto-Forge + Research + SAST rodam automaticamente. Patches no código NUNCA são aplicados sem sua autorização explícita.
            </div>
          </div>

          <div className="lg:col-span-2 bg-[#05050b] border border-[#1a1a2c] rounded-2xl p-4 space-y-2">
            <label className="text-xs font-bold text-gray-300">
              Palavras-Chave & Tópicos Monitorados Todo Dia (1 por linha — Auto-Forge + Research)
            </label>
            <textarea
              rows={4}
              value={topicsText}
              onChange={e => setTopicsText(e.target.value)}
              className="w-full bg-[#030308] border border-[#202034] rounded-xl p-2.5 text-xs font-mono text-gray-200 outline-none focus:border-cyan-500"
              placeholder="viral open source AI agents&#10;reverse engineering ghidra frida&#10;cybersecurity appsec..."
            />
          </div>
        </div>

        {dailyLog && (
          <pre
            ref={dailyLogRef}
            className="bg-[#030308] border border-[#181828] rounded-2xl p-3 font-mono text-[10px] text-cyan-300 max-h-40 overflow-y-auto whitespace-pre-wrap"
          >
            {dailyLog}
          </pre>
        )}

        {dailyRuns.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-[11px] font-mono text-left">
              <thead>
                <tr className="text-gray-500 border-b border-[#181828]">
                  <th className="py-1.5 pr-3">Execução</th>
                  <th className="py-1.5 pr-3">Status</th>
                  <th className="py-1.5 pr-3">Auto-Forge</th>
                  <th className="py-1.5 pr-3">Research</th>
                  <th className="py-1.5 pr-3">Segurança</th>
                  <th className="py-1.5 pr-3">Testes</th>
                  <th className="py-1.5">Propostas</th>
                </tr>
              </thead>
              <tbody>
                {dailyRuns.slice(0, 5).map(r => (
                  <tr key={r.id} className="border-b border-[#121220] text-gray-300">
                    <td className="py-1.5 pr-3">{r.started_at} ({r.trigger_source})</td>
                    <td className={`py-1.5 pr-3 font-bold ${r.status === 'COMPLETED' ? 'text-emerald-400' : r.status === 'RUNNING' ? 'text-cyan-400' : 'text-rose-400'}`}>{r.status}</td>
                    <td className="py-1.5 pr-3">{r.repos_found} repos</td>
                    <td className="py-1.5 pr-3">{r.research_found} itens</td>
                    <td className="py-1.5 pr-3">{r.security_score}/100 ({r.sast_findings} SAST)</td>
                    <td className="py-1.5 pr-3">{r.tests_passed}/{r.tests_passed + r.tests_failed}</td>
                    <td className="py-1.5 text-amber-300">{r.proposals_created} prontas {r.proposals_blocked > 0 ? `(${r.proposals_blocked} bloq.)` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 2. FILA DE AUTO-MELHORA (AUTORIZACAO HUMANA + SECURITY SCAN OBRIGATORIO) */}
      <div className="bg-[#090912] border border-emerald-500/35 rounded-3xl p-5 shadow-2xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#1c1c2e]">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-lg">🧬</span>
              <h3 className="text-sm font-black text-white">Fila de Auto-Melhora do V0id (Aprovação Obrigatória)</h3>
              <span className={`text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-full border ${
                pendingProposals.length > 0
                  ? 'bg-amber-950 text-amber-300 border-amber-500/60'
                  : 'bg-gray-900 text-gray-400 border-gray-700'
              }`}>
                {pendingProposals.length} AGUARDANDO AUTORIZAÇÃO
              </span>
            </div>
            <p className="text-xs text-gray-400 mt-0.5">
              Cada melhoria passa pelo Security Scan do V0id (SAST + DLP + Firewall + Anti-Regressão). Ao autorizar, o V0id re-escaneia ao vivo, aplica, valida TypeScript/testes e faz rollback automático se algo falhar.
            </p>
          </div>
        </div>

        {proposals.length === 0 ? (
          <div className="p-6 text-center text-xs text-gray-500 bg-[#05050a] border border-[#181826] rounded-2xl">
            Nenhuma proposta de auto-melhora gerada ainda. Clique em <strong>▶️ Executar Rotina Agora</strong> acima ou aguarde a execução diária das <strong>{scheduleTime}</strong>.
          </div>
        ) : (
          <div className="space-y-3">
            {proposals.map(p => {
              const isExpanded = expandedProposalId === p.id;
              const canApprove = p.status === 'PENDING_APPROVAL' && p.security_status === 'PASSED';
              const blockers = p.securityReport?.blockers || [];
              return (
                <div key={p.id} className="bg-[#05050c] border border-[#1c1c30] rounded-2xl p-4 space-y-2.5">
                  <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border ${statusBadge(p.status)}`}>
                          {p.status}
                        </span>
                        <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border ${
                          p.security_status === 'PASSED'
                            ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/50'
                            : 'bg-rose-950/80 text-rose-300 border-rose-500/60'
                        }`}>
                          {p.security_status === 'PASSED'
                            ? `🛡️ SECURITY SCAN OK (${p.security_score}/100)`
                            : `🚫 BLOQUEADO NO SECURITY SCAN (${p.security_score}/100)`}
                        </span>
                        <span className="text-[10px] font-mono text-indigo-300 bg-indigo-950/50 px-2 py-0.5 rounded">{p.category}</span>
                      </div>
                      <h4 className="text-xs font-bold text-white">{p.title}</h4>
                      <div className="text-[11px] font-mono text-cyan-300">{p.target_file}</div>
                      <p className="text-xs text-gray-400">{p.rationale}</p>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap flex-shrink-0">
                      <button
                        onClick={() => setExpandedProposalId(isExpanded ? null : p.id)}
                        className="text-[11px] bg-[#141424] hover:bg-[#1e1e34] text-gray-200 px-3 py-1.5 rounded-lg border border-[#26263e] cursor-pointer"
                      >
                        {isExpanded ? 'Ocultar Diff' : '👁️ Ver Diff'}
                      </button>
                      {p.status === 'PENDING_APPROVAL' && (
                        <>
                          <button
                            onClick={() => handleProposalAction('approve_proposal', p)}
                            disabled={!canApprove || proposalBusyId === p.id}
                            className="text-[11px] bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold px-3 py-1.5 rounded-lg cursor-pointer"
                          >
                            {proposalBusyId === p.id ? '⏳ Validando...' : '✅ Autorizar e Aplicar'}
                          </button>
                          <button
                            onClick={() => handleProposalAction('reject_proposal', p)}
                            disabled={proposalBusyId === p.id}
                            className="text-[11px] bg-rose-950/70 hover:bg-rose-900/70 text-rose-300 border border-rose-500/40 px-3 py-1.5 rounded-lg cursor-pointer"
                          >
                            ❌ Rejeitar
                          </button>
                        </>
                      )}
                      {p.status === 'APPROVED_APPLIED' && p.hasBackup && (
                        <button
                          onClick={() => handleProposalAction('rollback_proposal', p)}
                          disabled={proposalBusyId === p.id}
                          className="text-[11px] bg-sky-950/70 hover:bg-sky-900/70 text-sky-300 border border-sky-500/40 px-3 py-1.5 rounded-lg cursor-pointer"
                        >
                          ⏪ Reverter Patch
                        </button>
                      )}
                    </div>
                  </div>

                  {blockers.length > 0 && (
                    <div className="bg-rose-950/35 border border-rose-500/40 rounded-xl p-2.5 text-[11px] font-mono text-rose-300 space-y-1">
                      <div className="font-bold">Motivos do bloqueio no V0id Security Scan:</div>
                      {blockers.map((b, i) => <div key={i}>• {b}</div>)}
                    </div>
                  )}

                  {p.validation_output && (
                    <div className="text-[10px] font-mono text-gray-400 bg-[#030308] border border-[#161626] rounded-lg px-2.5 py-1.5">
                      Validação: {p.validation_output}
                    </div>
                  )}

                  {isExpanded && (
                    <pre className="bg-[#020206] border border-[#1b1b2e] rounded-xl p-3 text-[11px] font-mono overflow-x-auto max-h-72 overflow-y-auto leading-relaxed">
                      {String(p.diff_preview || '').split(/\r?\n/).map((line, i) => (
                        <div
                          key={i}
                          className={
                            line.startsWith('+ ') ? 'text-emerald-300 bg-emerald-950/25' :
                            line.startsWith('- ') ? 'text-rose-300 bg-rose-950/25' :
                            line.startsWith('@@') ? 'text-cyan-400' : 'text-gray-400'
                          }
                        >
                          {line}
                        </div>
                      ))}
                    </pre>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 3. Fluxos Executáveis Reais (SQLite + Cron In-App + Daily 04:00) */}
      <div className="bg-[#090912] border border-[#1c1c2e] rounded-3xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-white">⚙️ Fluxos Executáveis Persistidos (Nexus DB)</h3>
            <p className="text-xs text-gray-400">Comandos PowerShell (filtrados pelo Command Firewall) ou prompts OmniRoute com agendamento real (`daily@04:00`, `every:60m` ou manual).</p>
          </div>
          <button
            onClick={() => setEditingFlow({ name: '', schedule: 'daily@04:00', trigger_type: 'command', payload: 'git status --short', project_id: projectId || 'v0id', active: 1 })}
            className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold px-4 py-2 rounded-xl cursor-pointer"
          >
            ➕ Novo Fluxo Real
          </button>
        </div>

        {flows.length === 0 ? (
          <div className="p-6 text-center text-xs text-gray-500 bg-[#05050a] border border-[#181826] rounded-2xl">
            Nenhum fluxo cadastrado ainda. Clique em <strong>➕ Novo Fluxo Real</strong> para criar um comando ou rotina IA agendada.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {flows.map(f => (
              <div key={f.id} className="bg-[#06060d] border border-[#1a1a2c] rounded-2xl p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-white">{f.name}</h4>
                    <span className="text-[10px] font-mono text-gray-500">
                      {f.trigger_type === 'prompt' ? '🧠 Prompt IA' : '💻 PowerShell'} • Agenda: <span className="text-cyan-400">{f.schedule || 'manual'}</span> • Projeto: {f.project_id}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => handleRunFlow(f)}
                      disabled={runningFlowId === f.id}
                      className="text-[11px] bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold px-3 py-1 rounded-lg cursor-pointer"
                    >
                      {runningFlowId === f.id ? '⏳...' : '▶️ Executar'}
                    </button>
                    <button
                      onClick={() => setEditingFlow(f)}
                      className="text-[11px] bg-[#161624] text-gray-300 px-2 py-1 rounded-lg cursor-pointer"
                    >
                      ✏️
                    </button>
                    <button
                      onClick={() => handleDeleteFlow(f.id)}
                      className="text-[11px] bg-red-950/50 text-red-300 px-2 py-1 rounded-lg cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                </div>
                <div className="bg-[#030308] border border-[#141422] rounded-lg p-2 font-mono text-[11px] text-amber-300 truncate">
                  {f.payload}
                </div>
                {f.last_run && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-mono">
                      <span className="text-gray-500">Última execução: {f.last_run}</span>
                      <span className={f.last_status === 'ok' ? 'text-emerald-400' : 'text-rose-400'}>
                        {f.last_status?.toUpperCase()}
                      </span>
                    </div>
                    {f.last_output && (
                      <pre className="bg-[#030308] border border-[#141422] rounded-lg p-2 text-[10px] font-mono text-gray-300 max-h-28 overflow-y-auto whitespace-pre-wrap">
                        {f.last_output}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 4. Auditor E2E / Visual Manual (sem git push cego — envia propostas para a fila acima) */}
      <div className="bg-[#090912] border border-amber-500/25 rounded-3xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-3 border-b border-[#1c1c2e]">
          <div>
            <div className="flex items-center gap-3 flex-wrap mb-1">
              <BlackHoleIcon className="w-5 h-5 text-amber-400" />
              <h3 className="text-sm font-black text-white">Auditor Visual E2E (Playwright Manual)</h3>
              <span className={`text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-full border ${
                isLoopRunning ? 'bg-emerald-950 text-emerald-300 border-emerald-500/60 animate-pulse' : 'bg-gray-900 text-gray-400 border-gray-700'
              }`}>
                {isLoopRunning ? `RODANDO (PID ${loopPid || '?'})` : 'PARADO'}
              </span>
            </div>
            <p className="text-xs text-gray-400">Opcional: executa testes visuais E2E enquanto a UI está aberta. Sem git push automático — qualquer sugestão vai para a Fila de Aprovação acima.</p>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={fetchStatus} className="text-xs bg-[#141422] hover:bg-[#1e1e32] text-gray-300 px-3 py-2 rounded-xl border border-[#24243a] cursor-pointer">
              🔄 Atualizar
            </button>
            {isLoopRunning ? (
              <button onClick={() => callControl('stop')} disabled={isActionPending} className="bg-red-600 hover:bg-red-500 text-white font-bold text-xs px-5 py-2 rounded-xl cursor-pointer">
                ⏹ Interromper
              </button>
            ) : (
              <button onClick={() => callControl('start')} disabled={isActionPending} className="bg-amber-600 hover:bg-amber-500 text-black font-black text-xs px-5 py-2 rounded-xl cursor-pointer">
                ⚡ Iniciar Auditor E2E
              </button>
            )}
          </div>
        </div>

        <pre
          ref={logTerminalRef}
          className="bg-[#04040a] border border-[#1a1a2a] rounded-2xl p-4 font-mono text-[11px] text-emerald-300 max-h-48 overflow-y-auto whitespace-pre-wrap leading-relaxed"
        >
          {recentLogs}
        </pre>
      </div>

      {/* Modal de Rollback Seguro */}
      {rollbackModalOpen && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-md flex items-center justify-center p-6 z-50">
          <div className="bg-[#0b0b14] border border-red-500/40 rounded-2xl max-w-lg w-full p-6 space-y-4">
            <h3 className="text-sm font-bold text-red-300">⏪ Rollback Seguro de Checkpoint Git</h3>
            <p className="text-xs text-gray-400">
              Escolha explicitamente a tag Git de destino. Antes de aplicar <code className="text-amber-300">git reset --hard</code>, suas alterações atuais serão salvas automaticamente em <code className="text-emerald-300">git stash</code>.
            </p>
            <select
              value={selectedTag}
              onChange={e => setSelectedTag(e.target.value)}
              className="w-full bg-[#05050a] border border-[#252538] rounded-xl px-3 py-2 text-xs text-white font-mono outline-none"
            >
              {checkpoints.map(c => (
                <option key={c.tag} value={c.tag}>
                  {c.tag} ({c.commit} • {c.date})
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setRollbackModalOpen(false)} className="px-4 py-2 rounded-xl text-xs bg-[#181826] text-gray-300 cursor-pointer">
                Cancelar
              </button>
              <button onClick={executeRollback} disabled={!selectedTag} className="px-4 py-2 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-500 text-white cursor-pointer">
                Confirmar Rollback para {selectedTag}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Criar/Editar Fluxo */}
      {editingFlow && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-md flex items-center justify-center p-6 z-50">
          <form onSubmit={handleSaveFlow} className="bg-[#0b0b14] border border-[#252538] rounded-2xl max-w-lg w-full p-6 space-y-3">
            <h3 className="text-sm font-bold text-white">{editingFlow.id ? 'Editar Fluxo' : 'Novo Fluxo Executável'}</h3>
            <input
              required
              value={editingFlow.name || ''}
              onChange={e => setEditingFlow({ ...editingFlow, name: e.target.value })}
              placeholder="Nome do fluxo (ex: Rodar Testes Unitários)"
              className="w-full bg-[#05050a] border border-[#222236] rounded-xl px-3 py-2 text-xs text-white outline-none"
            />
            <div className="grid grid-cols-3 gap-2">
              <select
                value={editingFlow.trigger_type || 'command'}
                onChange={e => setEditingFlow({ ...editingFlow, trigger_type: e.target.value as any })}
                className="bg-[#05050a] border border-[#222236] rounded-xl px-3 py-2 text-xs text-white outline-none"
              >
                <option value="command">💻 PowerShell</option>
                <option value="prompt">🧠 Prompt IA</option>
              </select>
              <select
                value={editingFlow.schedule || 'manual'}
                onChange={e => setEditingFlow({ ...editingFlow, schedule: e.target.value })}
                className="bg-[#05050a] border border-[#222236] rounded-xl px-3 py-2 text-xs text-cyan-300 font-mono outline-none"
              >
                <option value="manual">manual</option>
                <option value="daily@04:00">daily@04:00</option>
                <option value="every:60m">every:60m</option>
                <option value="every:6h">every:6h</option>
                <option value="every:24h">every:24h</option>
              </select>
              <input
                value={editingFlow.project_id || projectId || 'v0id'}
                onChange={e => setEditingFlow({ ...editingFlow, project_id: e.target.value })}
                placeholder="Projeto (v0id)"
                className="bg-[#05050a] border border-[#222236] rounded-xl px-3 py-2 text-xs text-white font-mono outline-none"
              />
            </div>
            <textarea
              required
              rows={3}
              value={editingFlow.payload || ''}
              onChange={e => setEditingFlow({ ...editingFlow, payload: e.target.value })}
              placeholder={editingFlow.trigger_type === 'prompt' ? 'Prompt para enviar ao OmniRoute...' : 'Comando PowerShell (ex: node 01_core_security/security-guard/guard.test.js)'}
              className="w-full bg-[#05050a] border border-[#222236] rounded-xl p-3 text-xs text-white font-mono outline-none"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingFlow(null)} className="px-4 py-2 rounded-xl text-xs bg-[#181826] text-gray-300 cursor-pointer">
                Cancelar
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer">
                Salvar no SQLite
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
