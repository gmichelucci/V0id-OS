import React, { useState, useEffect } from 'react';
import MarkdownRenderer from '../MarkdownRenderer';

interface FinanceEntry {
  id: number;
  type: 'income' | 'expense';
  category: string;
  description: string;
  amount: number;
  entry_date: string;
}

interface PncpItem {
  id: string;
  orgao: string;
  uf: string;
  objeto: string;
  valorEstimado: number;
  dataPublicacao: string;
  link: string;
}

function fmtBRL(val: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0);
}

export default function ExecutiveStudioView({
  activeProject,
  projectId = 'global',
  studioName = 'Finanças & Caixa'
}: {
  activeProject: string;
  projectId?: string;
  studioId?: string;
  studioName?: string;
}) {
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [entries, setEntries] = useState<FinanceEntry[]>([]);
  const [summary, setSummary] = useState({ income: 0, expense: 0, balance: 0 });

  // Novo lançamento
  const [entryType, setEntryType] = useState<'income' | 'expense'>('income');
  const [category, setCategory] = useState('servico');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');

  // PNCP Real
  const [pncpKeyword, setPncpKeyword] = useState('software');
  const [pncpUf, setPncpUf] = useState('');
  const [pncpTenders, setPncpTenders] = useState<PncpItem[]>([]);
  const [isScanningPncp, setIsScanningPncp] = useState(false);
  const [analysisModal, setAnalysisModal] = useState<{ title: string; content: string } | null>(null);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const loadFinances = async () => {
    try {
      const res = await fetch(`/api/system?action=finances&projectId=${encodeURIComponent(projectId)}`);
      const data = await res.json();
      if (data.success) {
        setEntries(data.entries || []);
        if (data.summary) setSummary(data.summary);
      }
    } catch {}
  };

  useEffect(() => {
    loadFinances();
  }, [projectId]);

  const handleAddEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount.replace(',', '.'));
    if (!description.trim() || !Number.isFinite(num) || num <= 0) {
      showToast('Informe descrição e valor positivo válido.');
      return;
    }
    try {
      const res = await fetch('/api/system?action=finances', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, type: entryType, category, description: description.trim(), amount: num })
      });
      const data = await res.json();
      if (data.success) {
        setEntries(data.entries || []);
        setSummary(data.summary);
        setDescription('');
        setAmount('');
        showToast('Lançamento gravado no Nexus DB!');
      } else {
        showToast(`Erro: ${data.error}`);
      }
    } catch { showToast('Falha ao registrar lançamento.'); }
  };

  const handleDeleteEntry = async (id: number) => {
    const res = await fetch(`/api/system?action=finances&id=${id}&projectId=${encodeURIComponent(projectId)}`, { method: 'DELETE' });
    const data = await res.json();
    if (data.success) {
      setEntries(data.entries || []);
      setSummary(data.summary);
    }
  };

  const handleScanPncp = async () => {
    setIsScanningPncp(true);
    try {
      const res = await fetch('/api/system?action=pncp_scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keyword: pncpKeyword.trim(), uf: pncpUf.trim().toUpperCase() })
      });
      const data = await res.json();
      if (data.success) {
        setPncpTenders(data.items || []);
        if (data.fallbackUnfiltered) {
          showToast(`Nenhum edital com "${pncpKeyword.trim()}" nesta página — exibindo ${data.items?.length || 0} pregões recentes.`);
        } else {
          showToast(`PNCP consultado: ${data.items?.length || 0} edital(is) encontrados.`);
        }
      } else {
        showToast(data.error || 'Erro ao consultar PNCP.');
      }
    } catch (e: any) {
      showToast(`Erro: ${e.message}`);
    } finally {
      setIsScanningPncp(false);
    }
  };

  const handleAnalyzeEdital = async (item: PncpItem) => {
    setAnalyzingId(item.id);
    try {
      const res = await fetch('/api/system?action=analyze_edital', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ edital: item })
      });
      const data = await res.json();
      if (data.success) {
        setAnalysisModal({ title: `${item.orgao} (${item.uf})`, content: data.analysis });
      } else {
        showToast(`Erro: ${data.error}`);
      }
    } catch (e: any) {
      showToast(`Falha: ${e.message}`);
    } finally {
      setAnalyzingId(null);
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
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#1c1c2a]">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xl">💰</span>
            <h2 className="text-base font-extrabold text-white">{studioName} — Livro-Caixa SQLite & API PNCP</h2>
            <span className="text-[10px] bg-amber-950 text-amber-300 border border-amber-800 px-2.5 py-0.5 rounded-full font-mono font-bold">
              {activeProject}
            </span>
          </div>
          <p className="text-xs text-gray-400">
            Controle financeiro persistido no Nexus DB + consulta real à API oficial do Portal Nacional de Contratações Públicas (pncp.gov.br).
          </p>
        </div>
      </div>

      {/* Cards de Resumo */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-4">
          <span className="text-[11px] text-gray-400">Saldo Atual</span>
          <p className={`text-lg font-extrabold font-mono mt-1 ${summary.balance >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
            {fmtBRL(summary.balance)}
          </p>
        </div>
        <div className="bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-4">
          <span className="text-[11px] text-gray-400">Total Entradas</span>
          <p className="text-lg font-extrabold font-mono text-emerald-300 mt-1">{fmtBRL(summary.income)}</p>
        </div>
        <div className="bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-4">
          <span className="text-[11px] text-gray-400">Total Saídas</span>
          <p className="text-lg font-extrabold font-mono text-rose-300 mt-1">{fmtBRL(summary.expense)}</p>
        </div>
      </div>

      {/* Fluxo de Caixa Real */}
      <div className="bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-5 space-y-4">
        <h3 className="text-xs font-bold uppercase text-emerald-400">💵 Novo Lançamento & Extrato (SQLite)</h3>
        <form onSubmit={handleAddEntry} className="grid grid-cols-1 md:grid-cols-6 gap-2">
          <select value={entryType} onChange={e => setEntryType(e.target.value as any)} className="bg-[#05050a] border border-[#222236] rounded-xl px-3 py-2 text-xs text-white">
            <option value="income">+ Entrada</option>
            <option value="expense">- Saída</option>
          </select>
          <input value={category} onChange={e => setCategory(e.target.value)} placeholder="Categoria" className="bg-[#05050a] border border-[#222236] rounded-xl px-3 py-2 text-xs text-white outline-none" />
          <input value={description} onChange={e => setDescription(e.target.value)} placeholder="Descrição..." required className="md:col-span-2 bg-[#05050a] border border-[#222236] rounded-xl px-3 py-2 text-xs text-white outline-none" />
          <input value={amount} onChange={e => setAmount(e.target.value)} placeholder="Valor (ex: 150.00)" required className="bg-[#05050a] border border-[#222236] rounded-xl px-3 py-2 text-xs text-white font-mono outline-none" />
          <button type="submit" className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl px-4 py-2 cursor-pointer">Registrar</button>
        </form>

        <div className="bg-[#05050a] border border-[#181826] rounded-xl overflow-hidden">
          {entries.length === 0 ? (
            <div className="p-6 text-center text-xs text-gray-500">Nenhuma movimentação registrada ainda.</div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-[#080812] text-gray-400 font-bold border-b border-[#181826] text-[10px] uppercase">
                <tr>
                  <th className="py-2 px-4">Data</th>
                  <th className="py-2 px-4">Categoria</th>
                  <th className="py-2 px-4">Descrição</th>
                  <th className="py-2 px-4 text-right">Valor</th>
                  <th className="py-2 px-4 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#141420] font-mono text-[11px]">
                {entries.map(cf => (
                  <tr key={cf.id} className="hover:bg-white/[0.02]">
                    <td className="py-2 px-4 text-gray-500">{cf.entry_date}</td>
                    <td className="py-2 px-4 text-indigo-300">{cf.category}</td>
                    <td className="py-2 px-4 text-gray-200 font-sans">{cf.description}</td>
                    <td className={`py-2 px-4 text-right font-bold ${cf.type === 'income' ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {cf.type === 'income' ? '+' : '-'} {fmtBRL(cf.amount)}
                    </td>
                    <td className="py-2 px-4 text-right">
                      <button onClick={() => handleDeleteEntry(cf.id)} className="text-gray-500 hover:text-rose-400 cursor-pointer">✕</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Radar PNCP Oficial */}
      <div className="bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase text-amber-400">🎯 Consulta Real PNCP (pncp.gov.br — últimos 14 dias)</h3>
          <div className="flex items-center gap-2">
            <input value={pncpKeyword} onChange={e => setPncpKeyword(e.target.value)} placeholder="Palavra-chave (ex: software)" className="bg-[#05050a] border border-[#222236] rounded-xl px-3 py-1.5 text-xs text-white outline-none w-44" />
            <input value={pncpUf} onChange={e => setPncpUf(e.target.value)} maxLength={2} placeholder="UF" className="bg-[#05050a] border border-[#222236] rounded-xl px-2.5 py-1.5 text-xs text-white font-mono uppercase outline-none w-16" />
            <button onClick={handleScanPncp} disabled={isScanningPncp} className="text-xs bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-bold px-4 py-1.5 rounded-xl cursor-pointer">
              {isScanningPncp ? '🔄 Consultando...' : '🔍 Consultar PNCP'}
            </button>
          </div>
        </div>

        <div className="space-y-3">
          {pncpTenders.length === 0 ? (
            <div className="bg-[#050508] p-6 rounded-xl border border-[#181824] text-center text-xs text-gray-500">
              Clique em <strong>Consultar PNCP</strong> para buscar contratações públicas reais na API oficial do governo.
            </div>
          ) : (
            pncpTenders.map(t => (
              <div key={t.id} className="bg-[#07070f] p-4 rounded-xl border border-[#1c1c2c] flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-xs font-bold text-white">{t.orgao}</span>
                    {t.uf && <span className="text-[10px] bg-indigo-950 text-indigo-300 px-1.5 py-0.5 rounded font-mono">{t.uf}</span>}
                  </div>
                  <p className="text-xs text-gray-300 leading-snug">{t.objeto}</p>
                  <p className="text-[10px] text-gray-500 font-mono mt-1">Publicado: {t.dataPublicacao || '—'}</p>
                </div>
                <div className="text-right flex-shrink-0 space-y-1">
                  <p className="text-sm font-extrabold text-emerald-400 font-mono">{t.valorEstimado > 0 ? fmtBRL(t.valorEstimado) : 'Sigiloso / N/I'}</p>
                  <div className="flex items-center justify-end gap-2">
                    {t.link && (
                      <a href={t.link} target="_blank" rel="noopener noreferrer" className="text-[11px] text-gray-400 hover:text-white underline">Abrir ↗</a>
                    )}
                    <button
                      onClick={() => handleAnalyzeEdital(t)}
                      disabled={analyzingId === t.id}
                      className="text-[11px] bg-indigo-600/30 hover:bg-indigo-600/50 text-indigo-300 border border-indigo-500/40 px-3 py-1 rounded-lg cursor-pointer"
                    >
                      {analyzingId === t.id ? 'Analisando...' : 'Analisar c/ IA'}
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {analysisModal && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-md flex items-center justify-center p-6 z-50">
          <div className="bg-[#0b0b14] border border-[#27273c] rounded-2xl max-w-2xl w-full p-6 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-[#1e1e2e] mb-3">
              <h3 className="text-sm font-bold text-white">📊 Análise de Viabilidade — {analysisModal.title}</h3>
              <button onClick={() => setAnalysisModal(null)} className="text-gray-400 hover:text-white cursor-pointer">✕</button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <MarkdownRenderer content={analysisModal.content} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
