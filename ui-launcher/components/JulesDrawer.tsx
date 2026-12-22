import React, { useState, useEffect, useCallback } from 'react';

interface JulesSource {
  name: string;
  id?: string;
  githubRepo?: {
    owner: string;
    repo: string;
    defaultBranch?: { displayName?: string };
    branches?: Array<{ displayName?: string }>;
  };
}

interface JulesSession {
  name: string;
  id?: string;
  title?: string;
  prompt?: string;
  state?: string;
  url?: string;
  createTime?: string;
  updateTime?: string;
  outputs?: Array<{ pullRequest?: { url?: string; title?: string } }>;
}

interface JulesActivity {
  name?: string;
  id?: string;
  originator?: string;
  description?: string;
  createTime?: string;
  planGenerated?: { plan?: { steps?: Array<{ title?: string; description?: string }> } };
  agentMessaged?: { agentMessage?: string };
  userMessaged?: { userMessage?: string };
}

function sessionShortId(s: JulesSession): string {
  return s.id || (s.name || '').replace(/^sessions\//i, '');
}

const STATE_STYLE: Record<string, string> = {
  COMPLETED: 'bg-emerald-950 text-emerald-300 border-emerald-700',
  AWAITING_PLAN_APPROVAL: 'bg-amber-950 text-amber-300 border-amber-700',
  IN_PROGRESS: 'bg-indigo-950 text-indigo-300 border-indigo-700',
  PLANNING: 'bg-purple-950 text-purple-300 border-purple-700',
  QUEUED: 'bg-gray-900 text-gray-300 border-gray-700',
  FAILED: 'bg-rose-950 text-rose-300 border-rose-700'
};

export default function JulesDrawer({
  open,
  onClose,
  activeProject,
  projectId = 'v0id',
  initialPrompt = ''
}: {
  open: boolean;
  onClose: () => void;
  activeProject: string;
  projectId?: string;
  initialPrompt?: string;
}) {
  const [loading, setLoading] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [savingKey, setSavingKey] = useState(false);
  const [sources, setSources] = useState<JulesSource[]>([]);
  const [sessions, setSessions] = useState<JulesSession[]>([]);
  const [apiError, setApiError] = useState<string | null>(null);

  // Nova delegação
  const [selectedSource, setSelectedSource] = useState('');
  const [branch, setBranch] = useState('main');
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState(initialPrompt);
  const [requirePlanApproval, setRequirePlanApproval] = useState(true);
  const [autoCreatePr, setAutoCreatePr] = useState(true);
  const [creating, setCreating] = useState(false);

  // Sessão inspecionada
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [activeSessionDetail, setActiveSessionDetail] = useState<JulesSession | null>(null);
  const [activities, setActivities] = useState<JulesActivity[]>([]);
  const [loadingActivities, setLoadingActivities] = useState(false);
  const [followUp, setFollowUp] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3800);
  };

  useEffect(() => {
    if (initialPrompt) setPrompt(initialPrompt);
  }, [initialPrompt]);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setApiError(null);
    try {
      const res = await fetch(`/api/jules?action=status&projectId=${encodeURIComponent(projectId)}`);
      const data = await res.json();
      setConfigured(Boolean(data.configured));
      setSources(Array.isArray(data.sources) ? data.sources : []);
      setSessions(Array.isArray(data.sessions) ? data.sessions : []);
      if (data.error) setApiError(data.error);

      if (Array.isArray(data.sources) && data.sources.length > 0) {
        const det = String(data.detectedRepo || '').toLowerCase();
        const matched = data.sources.find((s: JulesSource) => {
          const full = s.githubRepo ? `${s.githubRepo.owner}/${s.githubRepo.repo}`.toLowerCase() : '';
          return det && full === det;
        }) || data.sources[0];
        setSelectedSource(prev => prev || matched.name);
        if (data.detectedBranch) setBranch(data.detectedBranch);
        else if (matched.githubRepo?.defaultBranch?.displayName) setBranch(matched.githubRepo.defaultBranch.displayName);
      }
    } catch (e: any) {
      setApiError(e.message);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (open) loadStatus();
  }, [open, loadStatus]);

  const loadActivities = async (sid: string) => {
    setActiveSessionId(sid);
    setLoadingActivities(true);
    try {
      const res = await fetch(`/api/jules?action=activities&sessionId=${encodeURIComponent(sid)}`);
      const data = await res.json();
      if (data.success) {
        setActiveSessionDetail(data.session || null);
        setActivities(Array.isArray(data.activities) ? data.activities : []);
      } else {
        showToast(`Erro: ${data.error}`);
      }
    } catch (e: any) {
      showToast(`Falha: ${e.message}`);
    } finally {
      setLoadingActivities(false);
    }
  };

  const handleSaveKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKeyInput.trim()) return;
    setSavingKey(true);
    try {
      const res = await fetch('/api/jules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save_key', apiKey: apiKeyInput.trim(), projectId })
      });
      const data = await res.json();
      if (data.success) {
        setApiKeyInput('');
        showToast(data.message);
        await loadStatus();
      } else {
        showToast(`Erro: ${data.error}`);
      }
    } finally {
      setSavingKey(false);
    }
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || creating) return;
    setCreating(true);
    try {
      const res = await fetch('/api/jules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_session',
          projectId,
          prompt: prompt.trim(),
          title: title.trim() || `${activeProject}: ${prompt.trim().slice(0, 60)}`,
          source: selectedSource,
          branch: branch.trim() || 'main',
          requirePlanApproval,
          autoCreatePr
        })
      });
      const data = await res.json();
      if (data.success && data.session) {
        setPrompt('');
        setTitle('');
        showToast(data.message);
        await loadStatus();
        loadActivities(sessionShortId(data.session));
      } else {
        showToast(`Erro Jules: ${data.error}`);
      }
    } catch (err: any) {
      showToast(`Erro: ${err.message}`);
    } finally {
      setCreating(false);
    }
  };

  const handleApprovePlan = async (sid: string) => {
    const res = await fetch('/api/jules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'approve_plan', sessionId: sid, projectId })
    });
    const data = await res.json();
    showToast(data.success ? data.message : `Erro: ${data.error}`);
    if (data.success) {
      await loadStatus();
      loadActivities(sid);
    }
  };

  const handleSendFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSessionId || !followUp.trim()) return;
    const res = await fetch('/api/jules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'send_message', sessionId: activeSessionId, prompt: followUp.trim(), projectId })
    });
    const data = await res.json();
    if (data.success) {
      setFollowUp('');
      showToast('Mensagem enviada ao Jules!');
      loadActivities(activeSessionId);
    } else {
      showToast(`Erro: ${data.error}`);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-[#090914] border border-[#24243c] rounded-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#1c1c2e] bg-[#070710] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="text-lg">☁️</span>
            <h2 className="text-sm font-extrabold text-white">Google Jules — Agente Assíncrono na Nuvem (API v1alpha)</h2>
            <span className="text-[10px] font-mono bg-indigo-950 text-indigo-300 border border-indigo-800 px-2 py-0.5 rounded">
              {activeProject}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={loadStatus} disabled={loading} className="text-xs bg-[#141424] hover:bg-[#1f1f36] text-gray-300 border border-[#26263e] px-2.5 py-1 rounded-lg cursor-pointer">
              {loading ? '...' : '↻ Atualizar'}
            </button>
            <button onClick={onClose} className="text-gray-400 hover:text-white text-sm px-2 py-1 cursor-pointer">✕</button>
          </div>
        </div>

        {toast && (
          <div className="px-5 py-2 bg-indigo-950/80 border-b border-indigo-700/50 text-xs text-indigo-200 font-semibold">
            {toast}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {!configured ? (
            <div className="max-w-xl mx-auto bg-[#0c0c18] border border-indigo-800/40 rounded-2xl p-6 space-y-4">
              <h3 className="text-sm font-bold text-white">🔑 Conectar Google Jules (1 minuto)</h3>
              <p className="text-xs text-gray-300 leading-relaxed">
                O Jules executa tarefas de código, testes e Pull Requests de forma assíncrona nos servidores do Google usando seus repositórios GitHub conectados.
              </p>
              <ol className="text-xs text-gray-400 list-decimal pl-5 space-y-1">
                <li>Conecte seus repositórios GitHub em <a href="https://jules.google.com" target="_blank" rel="noopener noreferrer" className="text-indigo-400 underline">jules.google.com</a>.</li>
                <li>Gere uma chave de API em <a href="https://jules.google.com/settings" target="_blank" rel="noopener noreferrer" className="text-indigo-400 underline">jules.google.com/settings</a>.</li>
                <li>Cole a chave abaixo (salva com merge seguro em <code>C:\V0id\.env</code> como <code>JULES_API_KEY</code>):</li>
              </ol>
              <form onSubmit={handleSaveKey} className="flex gap-2">
                <input
                  type="password"
                  value={apiKeyInput}
                  onChange={e => setApiKeyInput(e.target.value)}
                  placeholder="Cole sua JULES_API_KEY..."
                  required
                  className="flex-1 bg-[#05050a] border border-[#24243a] rounded-xl px-3 py-2 text-xs font-mono text-white outline-none focus:border-indigo-500"
                />
                <button type="submit" disabled={savingKey} className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold px-4 py-2 rounded-xl cursor-pointer">
                  {savingKey ? 'Salvando...' : 'Conectar Jules'}
                </button>
              </form>
            </div>
          ) : (
            <>
              {apiError && (
                <div className="bg-rose-950/40 border border-rose-800/60 rounded-xl px-4 py-2.5 text-xs text-rose-200 font-mono">
                  ⚠️ {apiError}
                </div>
              )}

              {/* Delegar Nova Tarefa */}
              <form onSubmit={handleCreateSession} className="bg-[#0c0c18] border border-[#1f1f34] rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-xs font-bold uppercase text-indigo-300">🚀 Delegar Tarefa Assíncrona na Nuvem</h3>
                  <a href="https://jules.google.com" target="_blank" rel="noopener noreferrer" className="text-[11px] text-gray-400 hover:text-white underline">
                    Abrir jules.google.com ↗
                  </a>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                  <select
                    value={selectedSource}
                    onChange={e => setSelectedSource(e.target.value)}
                    className="bg-[#05050a] border border-[#24243a] rounded-xl px-3 py-2 text-xs text-gray-200 font-mono"
                  >
                    <option value="">Sem repositório (Repoless)</option>
                    {sources.map(s => (
                      <option key={s.name} value={s.name}>
                        {s.githubRepo ? `${s.githubRepo.owner}/${s.githubRepo.repo}` : s.name}
                      </option>
                    ))}
                  </select>
                  <input
                    value={branch}
                    onChange={e => setBranch(e.target.value)}
                    placeholder="Branch base (ex: main)"
                    className="bg-[#05050a] border border-[#24243a] rounded-xl px-3 py-2 text-xs text-emerald-300 font-mono outline-none"
                  />
                  <input
                    value={title}
                    onChange={e => setTitle(e.target.value)}
                    placeholder="Título curto (opcional)"
                    className="bg-[#05050a] border border-[#24243a] rounded-xl px-3 py-2 text-xs text-white outline-none"
                  />
                </div>

                <textarea
                  value={prompt}
                  onChange={e => setPrompt(e.target.value)}
                  rows={3}
                  required
                  placeholder="Descreva a tarefa para o Jules implementar em background na nuvem (ex: criar testes unitários, refatorar módulo, corrigir bug e abrir PR)..."
                  className="w-full bg-[#05050a] border border-[#24243a] rounded-xl p-3 text-xs text-gray-200 outline-none focus:border-indigo-500"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-4 text-[11px] text-gray-300 flex-wrap">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={requirePlanApproval} onChange={e => setRequirePlanApproval(e.target.checked)} className="accent-indigo-500" />
                      <span>Exigir aprovação do plano</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={autoCreatePr} onChange={e => setAutoCreatePr(e.target.checked)} className="accent-emerald-500" />
                      <span>Abrir Pull Request automático</span>
                    </label>
                  </div>
                  <button
                    type="submit"
                    disabled={creating || !prompt.trim()}
                    className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold px-5 py-2 rounded-xl cursor-pointer"
                  >
                    {creating ? 'Enviando...' : '☁️ Delegar ao Jules'}
                  </button>
                </div>
              </form>

              {/* Sessões + Timeline de Atividades */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-5 space-y-2">
                  <h3 className="text-xs font-bold uppercase text-gray-400">Sessões Recentes ({sessions.length})</h3>
                  <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                    {sessions.length === 0 ? (
                      <p className="text-xs text-gray-500 bg-[#070710] border border-[#1a1a2c] rounded-xl p-4 text-center">
                        Nenhuma sessão Jules encontrada ainda.
                      </p>
                    ) : (
                      sessions.map(s => {
                        const sid = sessionShortId(s);
                        const stCls = STATE_STYLE[s.state || ''] || 'bg-gray-900 text-gray-300 border-gray-700';
                        return (
                          <div
                            key={sid}
                            onClick={() => loadActivities(sid)}
                            className={`p-3 rounded-xl border transition cursor-pointer ${
                              activeSessionId === sid
                                ? 'bg-indigo-950/40 border-indigo-500/60'
                                : 'bg-[#070710] border-[#1a1a2c] hover:border-gray-700'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <span className="text-xs font-bold text-white truncate">{s.title || sid}</span>
                              <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded border shrink-0 ${stCls}`}>
                                {s.state || 'UNKNOWN'}
                              </span>
                            </div>
                            <p className="text-[11px] text-gray-400 line-clamp-2">{s.prompt}</p>
                            {s.outputs?.[0]?.pullRequest?.url && (
                              <a
                                href={s.outputs[0].pullRequest.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={e => e.stopPropagation()}
                                className="inline-block mt-1.5 text-[10px] text-emerald-400 hover:underline font-mono"
                              >
                                🔀 PR Criado ↗
                              </a>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                <div className="lg:col-span-7 bg-[#070710] border border-[#1a1a2c] rounded-2xl p-4 flex flex-col max-h-96">
                  {activeSessionId ? (
                    <>
                      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#181828] mb-3">
                        <div className="min-w-0">
                          <h4 className="text-xs font-bold text-white truncate">
                            {activeSessionDetail?.title || activeSessionId}
                          </h4>
                          <span className="text-[10px] font-mono text-gray-400">{activeSessionDetail?.state || ''}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {activeSessionDetail?.state === 'AWAITING_PLAN_APPROVAL' && (
                            <button
                              onClick={() => handleApprovePlan(activeSessionId)}
                              className="text-[11px] bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-3 py-1 rounded-lg cursor-pointer"
                            >
                              ✅ Aprovar Plano
                            </button>
                          )}
                          {activeSessionDetail?.url && (
                            <a href={activeSessionDetail.url} target="_blank" rel="noopener noreferrer" className="text-[11px] text-indigo-400 hover:underline">
                              Abrir ↗
                            </a>
                          )}
                        </div>
                      </div>

                      <div className="flex-1 overflow-y-auto space-y-2 mb-3">
                        {loadingActivities ? (
                          <p className="text-xs text-gray-500">Carregando atividades do Jules...</p>
                        ) : activities.length === 0 ? (
                          <p className="text-xs text-gray-500">Aguardando primeira atividade do Jules...</p>
                        ) : (
                          activities.map((act, idx) => (
                            <div key={act.id || idx} className="bg-[#0b0b16] border border-[#1a1a2e] rounded-xl p-2.5 text-xs space-y-1">
                              <div className="flex justify-between text-[10px] font-mono text-indigo-300">
                                <span>{act.originator || 'JULES'}</span>
                                <span className="text-gray-500">{act.createTime ? new Date(act.createTime).toLocaleTimeString('pt-BR') : ''}</span>
                              </div>
                              {act.description && <p className="text-gray-300 whitespace-pre-wrap">{act.description}</p>}
                              {act.agentMessaged?.agentMessage && <p className="text-gray-200 whitespace-pre-wrap">{act.agentMessaged.agentMessage}</p>}
                              {act.userMessaged?.userMessage && <p className="text-amber-200 whitespace-pre-wrap">Você: {act.userMessaged.userMessage}</p>}
                              {act.planGenerated?.plan?.steps && (
                                <ol className="list-decimal pl-4 text-[11px] text-emerald-300 space-y-0.5">
                                  {act.planGenerated.plan.steps.map((st, i) => (
                                    <li key={i}>{st.title || st.description}</li>
                                  ))}
                                </ol>
                              )}
                            </div>
                          ))
                        )}
                      </div>

                      <form onSubmit={handleSendFollowUp} className="flex gap-2">
                        <input
                          value={followUp}
                          onChange={e => setFollowUp(e.target.value)}
                          placeholder="Enviar instrução adicional para esta sessão..."
                          className="flex-1 bg-[#05050a] border border-[#24243a] rounded-xl px-3 py-1.5 text-xs text-white outline-none"
                        />
                        <button type="submit" className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold px-3.5 py-1.5 rounded-xl cursor-pointer">
                          Enviar
                        </button>
                      </form>
                    </>
                  ) : (
                    <div className="flex-1 flex items-center justify-center text-xs text-gray-500">
                      Selecione uma sessão à esquerda para ver o plano, logs e aprovar/interagir.
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
