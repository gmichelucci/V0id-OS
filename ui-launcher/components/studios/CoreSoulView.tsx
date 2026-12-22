import React, { useState, useEffect, useCallback } from 'react';
import BlackHoleIcon from '../icons/BlackHoleIcon';
import MarkdownRenderer from '../MarkdownRenderer';

interface ProviderMetric {
  provider_id: string;
  success_count: number;
  error_count: number;
  avg_latency_ms: number;
  last_error?: string;
  last_used?: string;
}

interface ConfiguredProvider {
  id: string;
  name: string;
  tier: number | string;
  model?: string;
}

interface GoldMessage {
  id: number;
  project_id: string;
  text: string;
  model?: string;
  created_at?: string;
}

export default function CoreSoulView({ activeProject }: { activeProject: string; projectId?: string }) {
  const [docTab, setDocTab] = useState<'spec' | 'soul'>('spec');
  const [previewMd, setPreviewMd] = useState(false);
  const [specContent, setSpecContent] = useState('');
  const [soulContent, setSoulContent] = useState('');
  const [envContent, setEnvContent] = useState('');
  const [dirty, setDirty] = useState(false);
  const [revealEnv, setRevealEnv] = useState(false);
  const [quickKey, setQuickKey] = useState('');
  const [quickVal, setQuickVal] = useState('');

  const [rules, setRules] = useState<Record<string, boolean>>({});
  const [metrics, setMetrics] = useState<ProviderMetric[]>([]);
  const [configuredProviders, setConfiguredProviders] = useState<ConfiguredProvider[]>([]);
  const [hibernations, setHibernations] = useState<any[]>([]);
  const [goldMessages, setGoldMessages] = useState<GoldMessage[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [testingRouter, setTestingRouter] = useState(false);
  const [routerPing, setRouterPing] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const loadAll = useCallback(async (revealOverride?: boolean) => {
    const shouldReveal = revealOverride !== undefined ? revealOverride : revealEnv;
    try {
      const [cfgRes, metRes] = await Promise.all([
        fetch(`/api/system?action=config_files${shouldReveal ? '&revealEnv=1' : ''}`),
        fetch('/api/projects?action=omniroute_metrics')
      ]);
      const cfg = await cfgRes.json();
      if (cfg.success) {
        setSpecContent(cfg.spec || '');
        setSoulContent(cfg.soul || '');
        setEnvContent(cfg.env || '');
        setDirty(false);
        if (cfg.rules) setRules(cfg.rules);
        if (Array.isArray(cfg.goldMessages)) setGoldMessages(cfg.goldMessages);
      }
      const met = await metRes.json();
      if (met.success) {
        setMetrics(met.metrics || []);
        setConfiguredProviders(met.configuredProviders || []);
        setHibernations(met.hibernations || []);
        if (Array.isArray(met.goldMessages)) setGoldMessages(met.goldMessages);
      }
    } catch {
      showToast('Erro ao carregar configurações ou telemetria.');
    }
  }, [revealEnv]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const res = await fetch('/api/system?action=save_config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spec: specContent,
          soul: soulContent,
          env: envContent,
          replaceEnv: true
        })
      });
      const data = await res.json();
      if (data.success) {
        setDirty(false);
        showToast('💾 V0ID_SPEC.md, SOUL.md e .env gravados e recarregados em memória!');
        loadAll();
      } else {
        showToast(`Erro ao gravar: ${data.error}`);
      }
    } catch {
      showToast('Falha na requisição de gravação.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleQuickAddKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const k = quickKey.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '');
    if (!k || !quickVal.trim()) return;
    try {
      const res = await fetch('/api/system?action=save_config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ envUpdates: { [k]: quickVal.trim() } })
      });
      const data = await res.json();
      if (data.success) {
        setQuickKey('');
        setQuickVal('');
        showToast(`Chave ${k} mesclada no .env com hot-reload!`);
        loadAll();
      } else {
        showToast(`Erro: ${data.error}`);
      }
    } catch {}
  };

  const handleClearHibernations = async () => {
    try {
      const res = await fetch('/api/system?action=clear_hibernations', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        setHibernations([]);
        showToast(data.message || 'Hibernações limpas!');
      }
    } catch {}
  };

  const handleTestRouter = async () => {
    setTestingRouter(true);
    setRouterPing(null);
    try {
      const res = await fetch('/api/system?action=test_router', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        const msg = `✅ ${data.provider} (${data.model || 'default'}) respondeu em ${data.latencyMs}ms`;
        setRouterPing(msg);
        showToast(msg);
        loadAll();
      } else {
        setRouterPing(`❌ Falha: ${data.error}`);
        showToast(`Erro OmniRoute: ${data.error}`);
      }
    } catch (e: any) {
      setRouterPing(`❌ Erro: ${e.message}`);
    } finally {
      setTestingRouter(false);
    }
  };

  const handleUnmarkGold = async (id: number) => {
    try {
      const res = await fetch('/api/system?action=unmark_gold', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id })
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.goldMessages)) {
        setGoldMessages(data.goldMessages);
        showToast('Padrão GOLD removido.');
      }
    } catch {}
  };

  return (
    <div className="flex-1 flex flex-col p-6 overflow-hidden bg-[#030306]">
      {toastMsg && (
        <div className="fixed top-4 right-4 z-50 bg-amber-600 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-2xl border border-amber-400/40 animate-fade-in">
          {toastMsg}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-3 border-b border-[#1c1c2a] flex-shrink-0">
        <div>
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <BlackHoleIcon className="w-6 h-6 text-amber-400" />
            <h2 className="text-base font-extrabold text-white tracking-wide">
              Core Soul — Blueprint, SOUL.md, Chaves & Telemetria Real
            </h2>
            {dirty && (
              <span className="text-[10px] bg-amber-950 text-amber-300 border border-amber-700 px-2 py-0.5 rounded-full font-mono font-bold">
                ● Não salvo
              </span>
            )}
            <span className={`text-[10px] border px-2.5 py-0.5 rounded-full font-mono font-bold ${
              rules.cavemanMode
                ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                : 'bg-gray-900 text-gray-400 border-gray-700'
            }`}>
              Caveman: {rules.cavemanMode ? 'ATIVO' : 'OFF'}
            </span>
            <span className="text-[10px] bg-indigo-950 text-indigo-300 border border-indigo-800 px-2.5 py-0.5 rounded-full font-mono">
              {configuredProviders.length} provedores configurados
            </span>
          </div>
          <p className="text-xs text-gray-400">
            Edição direta de V0ID_SPEC.md, SOUL.md (injetado no Chat) e C:\V0id\.env com hot-reload e diagnóstico ao vivo. Contexto: {activeProject}.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={handleTestRouter}
            disabled={testingRouter}
            className="text-xs bg-indigo-600/35 hover:bg-indigo-600/55 disabled:opacity-50 text-indigo-200 border border-indigo-500/40 px-3 py-2 rounded-xl font-bold cursor-pointer"
          >
            {testingRouter ? '⏳ Testando...' : '🧪 Ping OmniRoute'}
          </button>
          <button
            onClick={() => loadAll()}
            className="text-xs bg-[#12121e] hover:bg-[#1a1a2e] text-gray-300 border border-[#232338] px-3 py-2 rounded-xl transition cursor-pointer"
          >
            🔄 Recarregar
          </button>
          <button
            onClick={handleSave}
            disabled={isSaving}
            className="bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-bold px-4 py-2 rounded-xl transition shadow-xl shadow-amber-950/60 flex items-center gap-2 cursor-pointer"
          >
            <span>💾</span>
            <span>{isSaving ? 'Gravando...' : 'Salvar Tudo & Hot-Reload'}</span>
          </button>
        </div>
      </div>

      {routerPing && (
        <div className="mb-3 px-4 py-2 rounded-xl bg-[#090915] border border-indigo-800/50 text-xs font-mono text-indigo-200 flex items-center justify-between flex-shrink-0">
          <span>{routerPing}</span>
          <button onClick={() => setRouterPing(null)} className="text-gray-400 hover:text-white cursor-pointer">✕</button>
        </div>
      )}

      {/* Grid de 3 Colunas */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0">
        {/* Coluna 1 (5 cols): V0ID_SPEC.md / SOUL.md */}
        <div className="lg:col-span-5 flex flex-col bg-[#080812] border border-[#1e1e30] rounded-2xl p-4 overflow-hidden">
          <div className="flex items-center justify-between mb-2 flex-shrink-0 gap-2">
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setDocTab('spec')}
                className={`text-xs font-bold px-2.5 py-1 rounded-lg transition cursor-pointer ${
                  docTab === 'spec' ? 'bg-amber-600/30 text-amber-300 border border-amber-500/40' : 'text-gray-400 hover:text-white'
                }`}
              >
                📜 V0ID_SPEC.md
              </button>
              <button
                onClick={() => setDocTab('soul')}
                className={`text-xs font-bold px-2.5 py-1 rounded-lg transition cursor-pointer ${
                  docTab === 'soul' ? 'bg-amber-600/30 text-amber-300 border border-amber-500/40' : 'text-gray-400 hover:text-white'
                }`}
              >
                ✨ SOUL.md
              </button>
            </div>
            <button
              onClick={() => setPreviewMd(p => !p)}
              className="text-[10px] bg-[#141424] hover:bg-[#1f1f34] text-gray-300 border border-[#2a2a42] px-2.5 py-1 rounded-lg cursor-pointer"
            >
              {previewMd ? '✏️ Editar' : '👁️ Preview'}
            </button>
          </div>
          {previewMd ? (
            <div className="flex-1 bg-[#04040a] border border-[#191928] rounded-xl p-4 overflow-y-auto">
              <MarkdownRenderer content={docTab === 'spec' ? specContent : soulContent} />
            </div>
          ) : (
            <textarea
              value={docTab === 'spec' ? specContent : soulContent}
              onChange={e => {
                setDirty(true);
                if (docTab === 'spec') setSpecContent(e.target.value);
                else setSoulContent(e.target.value);
              }}
              className="flex-1 bg-[#04040a] border border-[#191928] rounded-xl p-3.5 text-xs font-mono text-gray-200 outline-none resize-none focus:border-amber-500 leading-relaxed"
              placeholder={docTab === 'spec' ? 'Conteúdo do V0ID_SPEC.md...' : 'Conteúdo do SOUL.md (lido pelo Chat Global)...'}
            />
          )}
        </div>

        {/* Coluna 2 (3 cols): .env + Merge rápido de chave */}
        <div className="lg:col-span-3 flex flex-col bg-[#080812] border border-[#1e1e30] rounded-2xl p-4 overflow-hidden gap-2.5">
          <div className="flex items-center justify-between flex-shrink-0 gap-2">
            <span className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
              🔑 .env {revealEnv ? '(Visível)' : '(Mascarado)'}
            </span>
            <button
              type="button"
              onClick={() => {
                const next = !revealEnv;
                setRevealEnv(next);
                loadAll(next);
              }}
              className="text-[10px] bg-[#141424] hover:bg-[#1f1f34] text-amber-300 border border-[#2a2a42] px-2 py-0.5 rounded-lg cursor-pointer"
            >
              {revealEnv ? '🙈 Ocultar' : '👁️ Revelar'}
            </button>
          </div>

          <form onSubmit={handleQuickAddKey} className="flex gap-1.5 flex-shrink-0">
            <input
              value={quickKey}
              onChange={e => setQuickKey(e.target.value)}
              placeholder="CHAVE"
              className="w-24 bg-[#04040a] border border-[#1f1f30] rounded-lg px-2 py-1 text-[10px] font-mono text-emerald-300 uppercase outline-none"
            />
            <input
              type="password"
              value={quickVal}
              onChange={e => setQuickVal(e.target.value)}
              placeholder="Novo valor..."
              className="flex-1 min-w-0 bg-[#04040a] border border-[#1f1f30] rounded-lg px-2 py-1 text-[10px] font-mono text-gray-200 outline-none"
            />
            <button type="submit" className="text-[10px] bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-2 py-1 rounded-lg cursor-pointer shrink-0">+</button>
          </form>

          <textarea
            value={envContent}
            onChange={e => { setDirty(true); setEnvContent(e.target.value); }}
            className="flex-1 bg-[#04040a] border border-[#191928] rounded-xl p-3 text-xs font-mono text-gray-200 outline-none resize-none focus:border-emerald-500 leading-relaxed"
            placeholder="GEMINI_API_KEY=..."
          />
        </div>

        {/* Coluna 3 (4 cols): Telemetria Real OmniRoute & Padrões Gold */}
        <div className="lg:col-span-4 flex flex-col gap-4 overflow-y-auto">
          <div className="bg-[#080812] border border-[#1e1e30] rounded-2xl p-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-300 mb-3 flex items-center justify-between">
              <span>⚡ Telemetria Real OmniRoute</span>
              <span className="text-[10px] text-emerald-400 font-mono">{metrics.length} rotas usadas</span>
            </h3>

            {hibernations.length > 0 && (
              <div className="mb-3 p-2.5 rounded-xl bg-rose-950/30 border border-rose-500/30 text-[10px] text-rose-300 font-mono flex items-center justify-between gap-2">
                <span className="truncate">⏸ Hibernando (429): {hibernations.map(h => h.provider).join(', ')}</span>
                <button
                  onClick={handleClearHibernations}
                  className="bg-rose-700 hover:bg-rose-600 text-white px-2 py-0.5 rounded font-sans font-bold shrink-0 cursor-pointer"
                >
                  Acordar
                </button>
              </div>
            )}

            <div className="space-y-2 max-h-56 overflow-y-auto">
              {metrics.length === 0 ? (
                <p className="text-[11px] text-gray-500">Nenhuma chamada registrada ainda. Clique em 🧪 Ping OmniRoute acima para testar.</p>
              ) : (
                metrics.map((m, idx) => (
                  <div key={idx} className="bg-[#05050a] p-2.5 rounded-xl border border-[#161624]">
                    <div className="flex items-center justify-between mb-1 gap-2">
                      <span className="text-[11px] font-bold text-gray-200 truncate font-mono">{m.provider_id}</span>
                      <span className="text-[9px] font-mono text-amber-300 bg-amber-950/60 px-1.5 py-0.5 rounded shrink-0">
                        {m.avg_latency_ms}ms avg
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-mono">
                      <span className="text-emerald-400">✔ {m.success_count} ok</span>
                      <span className={m.error_count > 0 ? 'text-rose-400' : 'text-gray-500'}>✕ {m.error_count} erros</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="bg-[#080812] border border-[#1e1e30] rounded-2xl p-4 flex-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-amber-400 mb-3 flex items-center justify-between">
              <span>⭐ Padrões [APPROVED_GOLD]</span>
              <span className="text-[10px] text-gray-400 font-mono">{goldMessages.length} salvos</span>
            </h3>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {goldMessages.length === 0 ? (
                <p className="text-[11px] text-gray-500">
                  Clique em ⭐ em uma resposta no Chat Global para memorizá-la no Nexus DB e no SOUL.md.
                </p>
              ) : (
                goldMessages.map(g => (
                  <div key={g.id} className="bg-[#05050a] p-2.5 rounded-xl border border-amber-900/30 text-xs">
                    <div className="flex items-center justify-between text-[9px] font-mono text-amber-400/80 mb-1">
                      <span>[{g.project_id}] {g.model || ''}</span>
                      <div className="flex items-center gap-2">
                        <span>{g.created_at ? new Date(g.created_at).toLocaleDateString('pt-BR') : ''}</span>
                        <button onClick={() => handleUnmarkGold(g.id)} className="text-gray-500 hover:text-rose-400 cursor-pointer" title="Desmarcar GOLD">✕</button>
                      </div>
                    </div>
                    <p className="text-gray-300 leading-snug text-[11px]">{g.text.slice(0, 220)}{g.text.length > 220 ? '...' : ''}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
