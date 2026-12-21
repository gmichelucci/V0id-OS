import React, { useState, useEffect } from 'react';
import PluginsMcpAuditView from './PluginsMcpAuditView';

const RULE_DEFS = [
  { key: 'ponytail', label: 'Modo Ponytail (Menor Diff Completo)', desc: 'Impõe a menor mudança funcional sem abstrações extras ou código morto.' },
  { key: 'cavemanMode', label: 'Modo Caveman (Respostas Ultracurtas)', desc: 'Respostas diretas ao ponto, sem rodeios, economizando tokens.' },
  { key: 'promptImprover', label: 'Prompt Improver / Gatekeeper', desc: 'Classifica a complexidade da tarefa e roteia entre tier rápido ou elite.' },
  { key: 'graphify', label: 'Graphify AST & Símbolos (#)', desc: 'Injeta consciência do grafo AST do projeto ativo no system prompt do Chat.' },
  { key: 'rtkSlim', label: 'RTK Output Slim', desc: 'Comprime saídas extensas de terminal para economizar janela de contexto.' },
  { key: 'uncensoredMode', label: 'Modo Sem Censura (Dolphin / FLUX)', desc: 'Roteia para modelos abertos no OpenRouter e libera síntese FLUX sem bloqueios.' },
  { key: 'forceAgy', label: 'Forçar Antigravity CLI (agy)', desc: 'Prioriza execução via CLI local `agy` quando disponível na máquina.' }
];

export default function PluginsRulesView({
  activeProject,
  projectId,
  isRulesOnly = false
}: {
  activeProject: string;
  projectId?: string;
  isRulesOnly?: boolean;
}) {
  const [rules, setRules] = useState<Record<string, boolean>>({
    ponytail: true,
    cavemanMode: false,
    promptImprover: true,
    graphify: true,
    rtkSlim: true,
    uncensoredMode: false,
    forceAgy: false
  });
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2800);
  };

  useEffect(() => {
    fetch('/api/system?action=rules')
      .then(r => r.json())
      .then(d => {
        if (d.success && d.rules) setRules(prev => ({ ...prev, ...d.rules }));
      })
      .catch(() => {});
  }, []);

  const toggleRule = async (key: string) => {
    const updated = { ...rules, [key]: !rules[key] };
    setRules(updated);
    if (typeof window !== 'undefined') {
      try { localStorage.setItem('v0id_chat_toggles', JSON.stringify(updated)); } catch {}
    }
    try {
      const res = await fetch('/api/system?action=rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rules: updated })
      });
      const data = await res.json();
      if (data.success) {
        showToast(`Regra "${key}" salva no Nexus DB e sincronizada no SOUL.md (${updated[key] ? 'ON' : 'OFF'}).`);
      }
    } catch {
      showToast('Falha ao salvar regra no servidor.');
    }
  };

  return (
    <div className="flex-1 flex flex-col p-6 overflow-y-auto bg-[#050509] space-y-6">
      {toastMsg && (
        <div className="fixed top-4 right-4 z-50 bg-indigo-600 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-2xl border border-indigo-400/40 animate-fade-in">
          {toastMsg}
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between pb-4 border-b border-[#1c1c2a]">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xl">📜</span>
            <h2 className="text-base font-extrabold text-white tracking-wide">
              {isRulesOnly ? 'Regras do Sistema (Sincronizadas com Chat & SOUL.md)' : 'Regras & Plugins do Sistema'}
            </h2>
            <span className="text-[10px] bg-purple-950 text-purple-300 border border-purple-800 px-2.5 py-0.5 rounded-full font-mono font-bold">
              Projeto: {activeProject}
            </span>
          </div>
          <p className="text-xs text-gray-400">
            Qualquer alteração aqui é salva no SQLite (`app_settings`), sincronizada em `SOUL.md` e aplicada imediatamente no Chat Global.
          </p>
        </div>
      </div>

      {/* Editor Real de Regras */}
      <div className="bg-[#0a0a14] border border-[#1c1c2a] rounded-2xl p-5">
        <h3 className="text-xs font-bold uppercase tracking-wider text-amber-400 mb-3 flex items-center justify-between">
          <span>📜 Diretrizes Ativas do Agente</span>
          <span className="text-[10px] text-emerald-400 font-mono">Nexus DB ↔ SOUL.md ↔ Chat</span>
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {RULE_DEFS.map(item => {
            const active = !!rules[item.key];
            return (
              <div
                key={item.key}
                onClick={() => toggleRule(item.key)}
                className={`p-3.5 rounded-xl border transition cursor-pointer flex items-center justify-between ${
                  active ? 'bg-indigo-950/40 border-indigo-500/40' : 'bg-[#06060c] border-[#181824] opacity-60 hover:opacity-90'
                }`}
              >
                <div>
                  <p className={`font-semibold ${active ? 'text-indigo-200' : 'text-gray-400'}`}>{item.label}</p>
                  <p className="text-[10px] text-gray-500 leading-snug mt-0.5">{item.desc}</p>
                </div>
                <span className={`text-[10px] px-2.5 py-1 rounded font-mono font-bold flex-shrink-0 ml-3 ${
                  active ? 'bg-indigo-600 text-white' : 'bg-gray-800 text-gray-400'
                }`}>
                  {active ? 'ON' : 'OFF'}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Só exibe Plugins se isRulesOnly for false */}
      {!isRulesOnly && (
        <div className="flex-1 min-h-[380px] border border-[#1c1c2a] rounded-2xl overflow-hidden flex">
          <PluginsMcpAuditView activeProject={activeProject} projectId={projectId} embedded />
        </div>
      )}
    </div>
  );
}
