import React, { useState, useEffect } from 'react';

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
  const [commitMsg, setCommitMsg] = useState('V0id auto-sync checkpoint');

  const [gdrivePath, setGdrivePath] = useState('');
  const [gdriveSyncing, setGdriveSyncing] = useState(false);
  const [gdriveLogs, setGdriveLogs] = useState<string[]>([
    'Pronto para copiar arquivos do projeto para uma pasta de backup ou sincronização (Drive/OneDrive/HD externo).'
  ]);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const runGit = async (cmd: 'status' | 'diff' | 'log' | 'init' | 'commit' | 'push') => {
    if (isUnbound) {
      setGitStatusOutput('Modo Geral não possui pasta de projeto vinculada. Selecione um projeto no Launcher.');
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
          message: cmd === 'commit' ? commitMsg : undefined
        })
      });
      const data = await res.json();
      setGitStatusOutput(data.output || 'Comando executado sem retorno textual.');
      if (data.cwd) setGitCwd(data.cwd);
      showToast(data.success ? `Git ${cmd} concluído.` : `Git ${cmd} retornou erro — veja o console abaixo.`);
    } catch (e: any) {
      setGitStatusOutput(`Erro ao executar comando Git: ${e.message}`);
      showToast(`Erro no Git: ${e.message}`);
    } finally {
      setGitRunning(false);
    }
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
    if (!isUnbound) runGit('status');
    else setGitStatusOutput('Modo Geral ativo (nenhum repositório Git vinculado).');
  }, [projectSlug]);

  return (
    <div className="flex-1 flex flex-col p-6 overflow-hidden bg-[#050509]">
      {toastMsg && (
        <div className="fixed top-4 right-4 z-50 bg-indigo-600 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-2xl border border-indigo-400/40 animate-fade-in">
          {toastMsg}
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between mb-4 pb-3 border-b border-[#1c1c2a] flex-shrink-0">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xl">📦</span>
            <h2 className="text-base font-extrabold text-white tracking-wide">
              Repository Hub — Git Real & Backup Recursivo
            </h2>
            <span className="text-[10px] bg-indigo-950 text-indigo-300 border border-indigo-800 px-2.5 py-0.5 rounded-full font-mono font-bold">
              {activeProject} ({projectSlug})
            </span>
          </div>
          <p className="text-xs text-gray-400">
            Executa comandos Git reais na pasta do projeto ativo (incluindo pastas locais vinculadas) e espelha arquivos para pasta de backup/nuvem montada.
          </p>
        </div>
      </div>

      {/* Split-Screen 50/50 */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 gap-5 min-h-0">
        {/* Esquerda: Git Bridge */}
        <div className="flex flex-col bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-5 overflow-hidden">
          <div className="flex items-center justify-between mb-3 flex-shrink-0 gap-2">
            <span className="text-xs font-bold text-purple-300">🐙 Git Terminal Bridge</span>
            <span className="text-[10px] text-gray-400 font-mono truncate max-w-xs" title={gitCwd}>
              {gitCwd || (isUnbound ? 'Sem repositório' : projectSlug)}
            </span>
          </div>

          <div className="flex flex-wrap gap-2 mb-3 flex-shrink-0">
            {(['status', 'diff', 'log', 'init', 'push'] as const).map(cmd => (
              <button
                key={cmd}
                onClick={() => runGit(cmd)}
                disabled={gitRunning || isUnbound}
                className="text-xs bg-[#181826] hover:bg-[#222236] disabled:opacity-40 text-gray-200 px-3 py-1.5 rounded-xl border border-[#2d2d42] transition cursor-pointer font-mono"
              >
                git {cmd}
              </button>
            ))}
          </div>

          {/* Input real de mensagem de commit */}
          <div className="flex gap-2 mb-3 flex-shrink-0">
            <input
              type="text"
              value={commitMsg}
              onChange={e => setCommitMsg(e.target.value)}
              disabled={isUnbound}
              placeholder="Mensagem do commit..."
              className="flex-1 bg-[#06060c] border border-[#1f1f2e] rounded-xl px-3 py-1.5 text-xs text-gray-200 font-mono outline-none focus:border-purple-500"
            />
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
