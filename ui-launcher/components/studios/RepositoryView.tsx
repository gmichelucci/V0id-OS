import React, { useState, useEffect, useCallback } from 'react';

type GitCmd = 'status' | 'diff' | 'log' | 'init' | 'commit' | 'push' | 'pull' | 'branches' | 'checkout' | 'create_branch' | 'stash' | 'stash_pop' | 'remotes' | 'suggest_commit';

export default function RepositoryView({
  activeProject,
  projectId
}: {
  activeProject: string;
  projectId?: string;
}) {
  const projectSlug = (projectId || 'global').toLowerCase().trim();
  const isUnbound = projectSlug === 'global' || projectSlug === 'geral';

  const [gitStatusOutput, setGitStatusOutput] = useState('');
  const [gitCwd, setGitCwd] = useState('');
  const [gitRunning, setGitRunning] = useState(false);
  const [commitMsg, setCommitMsg] = useState('');
  const [branches, setBranches] = useState<string[]>([]);
  const [currentBranch, setCurrentBranch] = useState('');
  const [newBranchName, setNewBranchName] = useState('');
  const [showNewBranch, setShowNewBranch] = useState(false);

  const [gdrivePath, setGdrivePath] = useState('');
  const [gdriveSyncing, setGdriveSyncing] = useState(false);
  const [agyPrompt, setAgyPrompt] = useState('');
  const [agyBusy, setAgyBusy] = useState(false);
  const [gdriveLogs, setGdriveLogs] = useState<string[]>([
    'Pronto para copiar arquivos do projeto para uma pasta de backup ou sincronização (Drive/OneDrive/HD externo).'
  ]);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const refreshBranches = useCallback(async () => {
    if (isUnbound) return;
    try {
      const res = await fetch('/api/system?action=git', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gitCmd: 'branches', projectId: projectSlug })
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.branches)) {
        setBranches(data.branches);
        setCurrentBranch(data.currentBranch || '');
      }
      if (data.cwd) setGitCwd(data.cwd);
    } catch {}
  }, [isUnbound, projectSlug]);

  const runGit = async (cmd: GitCmd, extra?: { branch?: string; message?: string }) => {
    if (isUnbound) {
      setGitStatusOutput('Modo Geral não possui pasta de projeto vinculada. Selecione um projeto no Launcher.');
      return;
    }
    if (cmd === 'push' && !confirm(`Executar "git push" na branch "${currentBranch || 'atual'}" do projeto "${activeProject}"?`)) {
      return;
    }
    setGitRunning(true);
    try {
      const res = await fetch('/api/system?action=git', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gitCmd: cmd,
          projectId: projectSlug,
          message: extra?.message ?? (cmd === 'commit' ? commitMsg : undefined),
          branch: extra?.branch
        })
      });
      const data = await res.json();
      setGitStatusOutput(data.output || 'Comando executado sem retorno textual.');
      if (data.cwd) setGitCwd(data.cwd);
      if (cmd === 'suggest_commit' && data.success && data.suggested) {
        setCommitMsg(data.suggested);
      }
      if (cmd === 'branches' && Array.isArray(data.branches)) {
        setBranches(data.branches);
        setCurrentBranch(data.currentBranch || '');
      }
      if (cmd === 'checkout' || cmd === 'create_branch' || cmd === 'init') {
        refreshBranches();
      }
      showToast(data.success ? `Git ${cmd} concluído.` : `Git ${cmd} retornou aviso/erro — veja o console.`);
    } catch (e: any) {
      setGitStatusOutput(`Erro ao executar comando Git: ${e.message}`);
      showToast(`Erro no Git: ${e.message}`);
    } finally {
      setGitRunning(false);
    }
  };

  const handleRunAgyCloud = async (e: React.FormEvent) => {
    e.preventDefault();
    const prompt = agyPrompt.trim();
    if (!prompt || agyBusy) return;
    setAgyBusy(true);
    setGitStatusOutput('☁️ Enviando tarefa ao Antigravity Remote Agent (agy --remote-agent)...');
    try {
      const res = await fetch('/api/agy?action=run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, remoteAgent: true, projectId: projectSlug })
      });
      const data = await res.json();
      if (data.success) {
        const meta = data.conversationId ? `Sessão: ${data.conversationId}\n\n` : '';
        setGitStatusOutput(`☁️ Antigravity Remote Agent (${data.status || 'OK'})\n${meta}${data.text || ''}`);
        setAgyPrompt('');
        showToast('Tarefa concluída no Antigravity Remote Agent!');
      } else {
        setGitStatusOutput(`❌ Erro Antigravity Cloud: ${data.error}`);
        showToast(`Erro AGY Cloud: ${data.error}`);
      }
    } catch (err: any) {
      setGitStatusOutput(`❌ Erro de rede: ${err.message}`);
    } finally {
      setAgyBusy(false);
    }
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBranchName.trim()) return;
    await runGit('create_branch', { branch: newBranchName.trim() });
    setNewBranchName('');
    setShowNewBranch(false);
  };

  const runBackupSync = async () => {
    if (isUnbound) {
      showToast('Selecione um projeto com pasta antes de sincronizar.');
      return;
    }
    setGdriveSyncing(true);
    setGdriveLogs(prev => [`[INICIANDO] Copiando arquivos de "${activeProject}"...`, ...prev]);
    try {
      const res = await fetch('/api/system?action=gdrive_sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: projectSlug, gdrivePath })
      });
      const data = await res.json();
      if (data.success) {
        setGdriveLogs(prev => [`[OK] ${data.message}`, ...prev]);
        showToast(data.message);
      } else {
        setGdriveLogs(prev => [`[ERRO] ${data.error}`, ...prev]);
        showToast(`Erro: ${data.error}`);
      }
    } catch (e: any) {
      setGdriveLogs(prev => [`[FALHA] ${e.message}`, ...prev]);
      showToast('Falha na requisição de sincronização.');
    } finally {
      setGdriveSyncing(false);
    }
  };

  useEffect(() => {
    if (!isUnbound) {
      runGit('status');
      refreshBranches();
    } else {
      setGitStatusOutput('Modo Geral ativo (nenhum repositório Git vinculado).');
      setBranches([]);
      setCurrentBranch('');
    }
  }, [projectSlug]);

  return (
    <div className="flex-1 flex flex-col p-6 overflow-hidden bg-[#050509]">
      {toastMsg && (
        <div className="fixed top-4 right-4 z-50 bg-indigo-600 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-2xl border border-indigo-400/40 animate-fade-in">
          {toastMsg}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-3 border-b border-[#1c1c2a] flex-shrink-0">
        <div>
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <span className="text-xl">📦</span>
            <h2 className="text-base font-extrabold text-white tracking-wide">
              Repository Hub — Git Branches, Pull/Push, Commit IA & Backup
            </h2>
            <span className="text-[10px] bg-indigo-950 text-indigo-300 border border-indigo-800 px-2.5 py-0.5 rounded-full font-mono font-bold">
              {activeProject} ({projectSlug})
            </span>
            {currentBranch && (
              <span className="text-[10px] bg-emerald-950 text-emerald-300 border border-emerald-700 px-2.5 py-0.5 rounded-full font-mono font-bold">
                🌿 {currentBranch}
              </span>
            )}
          </div>
          <p className="text-xs text-gray-400">
            Operações Git reais sem shell injection (branches, pull, stash, commit assistido por IA) + espelhamento recursivo de backup.
          </p>
          <form onSubmit={handleRunAgyCloud} className="mt-3 flex flex-wrap items-center gap-2">
            <input
              value={agyPrompt}
              onChange={e => setAgyPrompt(e.target.value)}
              placeholder="Delegar tarefa na VM em nuvem via Antigravity Remote Agent (agy --remote-agent)..."
              className="flex-1 min-w-[220px] bg-[#06060c] border border-sky-800/50 focus:border-sky-500 rounded-xl px-3 py-1.5 text-xs text-white outline-none"
            />
            <button
              type="submit"
              disabled={agyBusy || !agyPrompt.trim()}
              className="text-xs bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-bold px-3.5 py-1.5 rounded-xl transition cursor-pointer shrink-0"
            >
              {agyBusy ? '⏳ Executando na nuvem...' : '☁️ Enviar p/ AGY Cloud'}
            </button>
          </form>
        </div>
      </div>

      {/* Split-Screen 50/50 */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 gap-5 min-h-0">
        {/* Esquerda: Git Bridge */}
        <div className="flex flex-col bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-5 overflow-hidden space-y-3">
          <div className="flex items-center justify-between flex-shrink-0 gap-2 flex-wrap">
            <span className="text-xs font-bold text-purple-300">🐙 Git Terminal Bridge</span>
            <span className="text-[10px] text-gray-400 font-mono truncate max-w-xs" title={gitCwd}>
              {gitCwd || (isUnbound ? 'Sem repositório' : projectSlug)}
            </span>
          </div>

          {/* Seletor de Branches */}
          {!isUnbound && (
            <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
              <select
                value={currentBranch}
                disabled={gitRunning || branches.length === 0}
                onChange={e => e.target.value && e.target.value !== currentBranch && runGit('checkout', { branch: e.target.value })}
                className="bg-[#06060c] border border-[#24243a] rounded-xl px-2.5 py-1.5 text-xs text-emerald-300 font-mono outline-none"
              >
                {branches.length === 0 ? (
                  <option value="">Sem branches</option>
                ) : (
                  branches.map(b => <option key={b} value={b}>🌿 {b}</option>)
                )}
              </select>
              <button
                onClick={() => setShowNewBranch(p => !p)}
                disabled={gitRunning}
                className="text-xs bg-[#181826] hover:bg-[#222236] text-emerald-300 border border-emerald-800/50 px-2.5 py-1.5 rounded-xl cursor-pointer font-mono"
              >
                + Branch
              </button>
              {showNewBranch && (
                <form onSubmit={handleCreateBranch} className="flex items-center gap-1.5 flex-1 min-w-[180px]">
                  <input
                    value={newBranchName}
                    onChange={e => setNewBranchName(e.target.value)}
                    placeholder="feat/minha-branch"
                    className="flex-1 bg-[#06060c] border border-emerald-700/60 rounded-xl px-2.5 py-1 text-xs text-white font-mono outline-none"
                  />
                  <button type="submit" className="text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-2.5 py-1 rounded-xl cursor-pointer">Criar</button>
                </form>
              )}
            </div>
          )}

          {/* Ações Git */}
          <div className="flex flex-wrap gap-1.5 flex-shrink-0">
            {([
              { cmd: 'status', label: 'status' },
              { cmd: 'diff', label: 'diff' },
              { cmd: 'log', label: 'log' },
              { cmd: 'pull', label: 'pull' },
              { cmd: 'push', label: 'push' },
              { cmd: 'stash', label: 'stash' },
              { cmd: 'stash_pop', label: 'stash pop' },
              { cmd: 'remotes', label: 'remotes' },
              { cmd: 'init', label: 'init' }
            ] as Array<{ cmd: GitCmd; label: string }>).map(item => (
              <button
                key={item.cmd}
                onClick={() => runGit(item.cmd)}
                disabled={gitRunning || isUnbound}
                className={`text-xs px-2.5 py-1.5 rounded-xl border transition cursor-pointer font-mono disabled:opacity-40 ${
                  item.cmd === 'push'
                    ? 'bg-amber-950/50 hover:bg-amber-900/60 text-amber-200 border-amber-700/50'
                    : 'bg-[#181826] hover:bg-[#222236] text-gray-200 border-[#2d2d42]'
                }`}
              >
                git {item.label}
              </button>
            ))}
          </div>

          {/* Input de commit + Sugerir com IA */}
          <div className="flex gap-2 flex-shrink-0">
            <input
              type="text"
              value={commitMsg}
              onChange={e => setCommitMsg(e.target.value)}
              disabled={isUnbound}
              placeholder="Mensagem do commit (ou clique em ✨ IA)..."
              className="flex-1 bg-[#06060c] border border-[#1f1f2e] rounded-xl px-3 py-1.5 text-xs text-gray-200 font-mono outline-none focus:border-purple-500"
            />
            <button
              onClick={() => runGit('suggest_commit')}
              disabled={gitRunning || isUnbound}
              title="Gerar mensagem Conventional Commit com IA baseada no git diff"
              className="text-xs bg-indigo-600/35 hover:bg-indigo-600/60 disabled:opacity-40 text-indigo-200 px-3 py-1.5 rounded-xl border border-indigo-500/40 font-semibold cursor-pointer shrink-0"
            >
              ✨ IA
            </button>
            <button
              onClick={() => runGit('commit')}
              disabled={gitRunning || isUnbound || !commitMsg.trim()}
              className="text-xs bg-purple-600/40 hover:bg-purple-600/70 disabled:opacity-40 text-purple-100 px-3.5 py-1.5 rounded-xl border border-purple-500/40 transition font-semibold cursor-pointer shrink-0"
            >
              git commit
            </button>
          </div>

          <div className="flex-1 bg-[#06060c] border border-[#191928] rounded-xl p-3.5 font-mono text-xs text-gray-300 whitespace-pre-wrap overflow-y-auto">
            {gitRunning ? 'Executando comando Git...' : (gitStatusOutput || 'Nenhuma saída do Git.')}
          </div>
        </div>

        {/* Direita: Backup / Sync de Pasta Local ou Drive Montado */}
        <div className="flex flex-col bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-5 overflow-hidden">
          <div className="flex items-center justify-between mb-3 flex-shrink-0">
            <span className="text-xs font-bold text-emerald-300">
              ☁️ Espelhamento Recursivo (Pasta Local / Google Drive Desktop / OneDrive)
            </span>
          </div>

          <div className="space-y-3 mb-3 flex-shrink-0">
            <div>
              <label className="text-[10px] font-bold text-gray-400 block mb-1">
                Pasta de destino (vazio = C:\V0id\backup_drive\{projectSlug}):
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={gdrivePath}
                  placeholder="ex: G:\Meu Drive\V0id_Backups ou D:\Backups"
                  onChange={e => setGdrivePath(e.target.value)}
                  className="flex-1 bg-[#06060c] border border-[#1f1f2e] rounded-xl px-3 py-2 text-xs text-gray-200 font-mono outline-none focus:border-emerald-500"
                />
                <button
                  onClick={runBackupSync}
                  disabled={gdriveSyncing || isUnbound}
                  className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-bold px-4 py-2 rounded-xl transition flex items-center gap-1.5 flex-shrink-0 cursor-pointer"
                >
                  <span>🚀</span>
                  <span>{gdriveSyncing ? 'Copiando...' : 'Espelhar'}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="flex-1 bg-[#06060c] border border-[#191928] rounded-xl p-3.5 font-mono text-xs text-emerald-400 overflow-y-auto space-y-1">
            {gdriveLogs.map((log, idx) => (
              <p key={idx}>{log}</p>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
