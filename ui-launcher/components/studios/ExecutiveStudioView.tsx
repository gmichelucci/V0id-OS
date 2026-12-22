import React, { useState, useEffect, useMemo, useCallback } from 'react';
import MarkdownRenderer from '../MarkdownRenderer';

interface FinanceEntry {
  id: number;
  project_id?: string;
  type: 'income' | 'expense';
  category: string;
  description: string;
  amount: number;
  entry_date: string;
}

interface PncpItem {
  id: string;
  savedId?: string;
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

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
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

  // Novo lançamento
  const [entryType, setEntryType] = useState<'income' | 'expense'>('income');
  const [entryDate, setEntryDate] = useState(todayIso);
  const [category, setCategory] = useState('servico');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');

  // Filtros & Edição inline
  const [filterMonth, setFilterMonth] = useState('all');
  const [filterType, setFilterType] = useState<'all' | 'income' | 'expense'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState({ type: 'income' as 'income' | 'expense', category: '', description: '', amount: '', entry_date: '' });

  // CSV Import & CFO IA
  const [showImportModal, setShowImportModal] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [importingCsv, setImportingCsv] = useState(false);
  const [runningCfo, setRunningCfo] = useState(false);

  // PNCP Real + Editais Salvos
  const [pncpKeyword, setPncpKeyword] = useState('software');
  const [pncpUf, setPncpUf] = useState('');
  const [pncpMod, setPncpMod] = useState('6');
  const [pncpPage, setPncpPage] = useState(1);
  const [pncpTab, setPncpTab] = useState<'search' | 'saved'>('search');
  const [pncpTenders, setPncpTenders] = useState<PncpItem[]>([]);
  const [savedTenders, setSavedTenders] = useState<PncpItem[]>([]);
  const [isScanningPncp, setIsScanningPncp] = useState(false);
  const [analysisModal, setAnalysisModal] = useState<{ title: string; content: string } | null>(null);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const loadFinances = useCallback(async () => {
    try {
      const [finRes, savedRes] = await Promise.all([
        fetch(`/api/system?action=finances&projectId=${encodeURIComponent(projectId)}`),
        fetch('/api/system?action=pncp_saved')
      ]);
      const data = await finRes.json();
      if (data.success) setEntries(data.entries || []);
      const sData = await savedRes.json();
      if (sData.success && Array.isArray(sData.items)) setSavedTenders(sData.items);
    } catch {}
  }, [projectId]);

  useEffect(() => {
    loadFinances();
  }, [loadFinances]);

  const months = useMemo(() => {
    const set = new Set<string>();
    for (const e of entries) {
      if (e.entry_date && e.entry_date.length >= 7) set.add(e.entry_date.slice(0, 7));
    }
    return Array.from(set).sort().reverse();
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return entries.filter(e => {
      if (filterMonth !== 'all' && !(e.entry_date || '').startsWith(filterMonth)) return false;
      if (filterType !== 'all' && e.type !== filterType) return false;
      if (q && !`${e.description} ${e.category}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [entries, filterMonth, filterType, searchTerm]);

  const summary = useMemo(() => {
    const income = filteredEntries.filter(e => e.type === 'income').reduce((a, e) => a + Number(e.amount || 0), 0);
    const expense = filteredEntries.filter(e => e.type === 'expense').reduce((a, e) => a + Number(e.amount || 0), 0);
    const balance = income - expense;
    const margin = income > 0 ? Math.round((balance / income) * 100) : 0;
    return { income, expense, balance, margin };
  }, [filteredEntries]);

  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, { category: string; income: number; expense: number; total: number }>();
    for (const e of filteredEntries) {
      const cat = (e.category || 'geral').toLowerCase();
      const cur = map.get(cat) || { category: cat, income: 0, expense: 0, total: 0 };
      if (e.type === 'income') cur.income += Number(e.amount || 0);
      else cur.expense += Number(e.amount || 0);
      cur.total = cur.income + cur.expense;
      map.set(cat, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total).slice(0, 6);
  }, [filteredEntries]);

  const monthlySeries = useMemo(() => {
    const map = new Map<string, { month: string; income: number; expense: number }>();
    for (const e of entries) {
      const m = (e.entry_date || todayIso()).slice(0, 7);
      const cur = map.get(m) || { month: m, income: 0, expense: 0 };
      if (e.type === 'income') cur.income += Number(e.amount || 0);
      else cur.expense += Number(e.amount || 0);
      map.set(m, cur);
    }
    return Array.from(map.values()).sort((a, b) => a.month.localeCompare(b.month)).slice(-6);
  }, [entries]);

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
        body: JSON.stringify({
          projectId,
          type: entryType,
          category: category.trim() || 'geral',
          description: description.trim(),
          amount: num,
          entry_date: entryDate || todayIso()
        })
      });
      const data = await res.json();
      if (data.success) {
        setEntries(data.entries || []);
        setDescription('');
        setAmount('');
        showToast('Lançamento gravado no Nexus DB!');
      } else {
        showToast(`Erro: ${data.error}`);
      }
    } catch { showToast('Falha ao registrar lançamento.'); }
  };

  const startEditEntry = (cf: FinanceEntry) => {
    setEditingId(cf.id);
    setEditDraft({
      type: cf.type,
      category: cf.category || 'geral',
      description: cf.description,
      amount: String(cf.amount),
      entry_date: cf.entry_date || todayIso()
    });
  };

  const handleSaveEditEntry = async (id: number) => {
    const num = Number(editDraft.amount.replace(',', '.'));
    if (!editDraft.description.trim() || !Number.isFinite(num) || num <= 0) {
      showToast('Valor ou descrição inválidos.');
      return;
    }
    const res = await fetch('/api/system?action=finances', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'update',
        projectId,
        id,
        type: editDraft.type,
        category: editDraft.category.trim() || 'geral',
        description: editDraft.description.trim(),
        amount: num,
        entry_date: editDraft.entry_date
      })
    });
    const data = await res.json();
    if (data.success) {
      setEntries(data.entries || []);
      setEditingId(null);
      showToast('Lançamento atualizado!');
    } else {
      showToast(`Erro: ${data.error}`);
    }
  };

  const handleDeleteEntry = async (id: number) => {
    const res = await fetch(`/api/system?action=finances&id=${id}&projectId=${encodeURIComponent(projectId)}`, { method: 'DELETE' });
    const data = await res.json();
    if (data.success) setEntries(data.entries || []);
  };

  const handleExportCsv = () => {
    const header = 'Data;Tipo;Categoria;Descricao;Valor';
    const rows = filteredEntries.map(e =>
      `${e.entry_date};${e.type === 'income' ? 'entrada' : 'saida'};"${String(e.category || '').replace(/"/g, '""')}";"${String(e.description || '').replace(/"/g, '""')}";${Number(e.amount).toFixed(2).replace('.', ',')}`
    );
    const blob = new Blob(['\uFEFF' + [header, ...rows].join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `caixa_${projectId}_${filterMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`${filteredEntries.length} lançamento(s) exportados para CSV.`);
  };

  const handleImportCsv = async () => {
    if (!csvText.trim()) return;
    setImportingCsv(true);
    try {
      const res = await fetch('/api/system?action=finances', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'import_csv', projectId, csv: csvText })
      });
      const data = await res.json();
      if (data.success) {
        setEntries(data.entries || []);
        setCsvText('');
        setShowImportModal(false);
        showToast(data.message || 'CSV importado!');
      } else {
        showToast(`Erro: ${data.error}`);
      }
    } catch (e: any) {
      showToast(`Falha: ${e.message}`);
    } finally {
      setImportingCsv(false);
    }
  };

  const handleCfoReport = async () => {
    setRunningCfo(true);
    try {
      const res = await fetch('/api/system?action=finances', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'ai_cfo', projectId })
      });
      const data = await res.json();
      if (data.success) {
        setAnalysisModal({ title: `Relatório CFO IA — ${activeProject} (${data.provider || 'OmniRoute'})`, content: data.analysis });
      } else {
        showToast(`Erro: ${data.error}`);
      }
    } catch (e: any) {
      showToast(`Erro: ${e.message}`);
    } finally {
      setRunningCfo(false);
    }
  };

  const handleScanPncp = async (nextPage = 1) => {
    setIsScanningPncp(true);
    setPncpTab('search');
    setPncpPage(nextPage);
    try {
      const res = await fetch('/api/system?action=pncp_scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keyword: pncpKeyword.trim(), uf: pncpUf.trim().toUpperCase(), modalidade: pncpMod, pagina: nextPage })
      });
      const data = await res.json();
      if (data.success) {
        setPncpTenders(data.items || []);
        if (data.fallbackUnfiltered) {
          showToast(`Nenhum edital com "${pncpKeyword.trim()}" nesta página — exibindo ${data.items?.length || 0} recentes.`);
        } else {
          showToast(`PNCP página ${nextPage}: ${data.items?.length || 0} edital(is) encontrados.`);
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

  const handleSavePncp = async (item: PncpItem) => {
    const res = await fetch('/api/system?action=pncp_saved', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ edital: item, projectId })
    });
    const data = await res.json();
    if (data.success) {
      loadFinances();
      showToast('Edital salvo no Nexus DB!');
    }
  };

  const handleRemoveSavedPncp = async (savedId: string) => {
    const res = await fetch(`/api/system?action=pncp_saved&id=${encodeURIComponent(savedId)}`, { method: 'DELETE' });
    const data = await res.json();
    if (data.success) setSavedTenders(prev => prev.filter(s => s.savedId !== savedId));
  };

  const handlePrefillFromEdital = (item: PncpItem) => {
    setEntryType('income');
    setCategory('licitacao');
    setDescription(`Edital ${item.orgao} (${item.uf}): ${item.objeto.slice(0, 80)}`);
    if (item.valorEstimado > 0) setAmount(String(item.valorEstimado));
    showToast('Dados do edital preenchidos no formulário de lançamento acima.');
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

  const maxCatTotal = Math.max(1, ...categoryBreakdown.map(c => c.total));
  const maxMonthVal = Math.max(1, ...monthlySeries.flatMap(m => [m.income, m.expense]));
  const displayedTenders = pncpTab === 'saved' ? savedTenders : pncpTenders;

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
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <span className="text-xl">💰</span>
            <h2 className="text-base font-extrabold text-white">{studioName} — Livro-Caixa, CSV, CFO IA & PNCP</h2>
            <span className="text-[10px] bg-amber-950 text-amber-300 border border-amber-800 px-2.5 py-0.5 rounded-full font-mono font-bold">
              {activeProject}
            </span>
          </div>
          <p className="text-xs text-gray-400">
            Controle financeiro persistido por projeto no Nexus DB, gráficos de categoria/mês, importação/exportação CSV e consulta oficial PNCP.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={handleCfoReport}
            disabled={runningCfo || entries.length === 0}
            className="text-xs bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-bold px-3.5 py-2 rounded-xl cursor-pointer"
          >
            {runningCfo ? '🧠 Analisando...' : '🧠 Relatório CFO IA'}
          </button>
          <button onClick={() => setShowImportModal(true)} className="text-xs bg-[#141422] hover:bg-[#1e1e34] text-gray-200 border border-[#26263c] font-bold px-3 py-2 rounded-xl cursor-pointer">
            ⬆️ Importar CSV
          </button>
          <button onClick={handleExportCsv} disabled={filteredEntries.length === 0} className="text-xs bg-[#141422] hover:bg-[#1e1e34] disabled:opacity-40 text-gray-200 border border-[#26263c] font-bold px-3 py-2 rounded-xl cursor-pointer">
            ⬇️ Exportar CSV
          </button>
        </div>
      </div>

      {/* Cards de Resumo */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-4">
          <span className="text-[11px] text-gray-400">Saldo ({filterMonth === 'all' ? 'Total' : filterMonth})</span>
          <p className={`text-lg font-extrabold font-mono mt-1 ${summary.balance >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
            {fmtBRL(summary.balance)}
          </p>
        </div>
        <div className="bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-4">
          <span className="text-[11px] text-gray-400">Entradas</span>
          <p className="text-lg font-extrabold font-mono text-emerald-300 mt-1">{fmtBRL(summary.income)}</p>
        </div>
        <div className="bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-4">
          <span className="text-[11px] text-gray-400">Saídas</span>
          <p className="text-lg font-extrabold font-mono text-rose-300 mt-1">{fmtBRL(summary.expense)}</p>
        </div>
        <div className="bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-4">
          <span className="text-[11px] text-gray-400">Margem / Itens</span>
          <p className="text-lg font-extrabold font-mono text-indigo-300 mt-1">
            {summary.margin}% <span className="text-xs text-gray-500">({filteredEntries.length})</span>
          </p>
        </div>
      </div>

      {/* Gráficos Visuais Sem Dependência */}
      {entries.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-4 space-y-2.5">
            <h3 className="text-[11px] font-bold uppercase text-indigo-300">📊 Top Categorias</h3>
            {categoryBreakdown.map(c => (
              <div key={c.category} className="space-y-1">
                <div className="flex justify-between text-[11px] font-mono">
                  <span className="text-gray-300">{c.category}</span>
                  <span className="text-gray-400">
                    {c.income > 0 && <span className="text-emerald-400">+{fmtBRL(c.income)} </span>}
                    {c.expense > 0 && <span className="text-rose-400">-{fmtBRL(c.expense)}</span>}
                  </span>
                </div>
                <div className="h-2 bg-[#05050a] rounded-full overflow-hidden flex">
                  {c.income > 0 && <div className="bg-emerald-500 h-full" style={{ width: `${Math.max(4, (c.income / maxCatTotal) * 100)}%` }} />}
                  {c.expense > 0 && <div className="bg-rose-500 h-full" style={{ width: `${Math.max(4, (c.expense / maxCatTotal) * 100)}%` }} />}
                </div>
              </div>
            ))}
          </div>

          <div className="bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-4 space-y-2.5">
            <h3 className="text-[11px] font-bold uppercase text-emerald-300">📈 Fluxo Mensal (Entradas vs Saídas)</h3>
            <div className="flex items-end gap-3 h-32 pt-2">
              {monthlySeries.map(m => (
                <div key={m.month} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                  <div className="w-full flex items-end justify-center gap-1 flex-1">
                    <div
                      title={`Entradas ${m.month}: ${fmtBRL(m.income)}`}
                      className="w-3 bg-emerald-500 rounded-t"
                      style={{ height: `${Math.max(m.income > 0 ? 6 : 0, (m.income / maxMonthVal) * 100)}%` }}
                    />
                    <div
                      title={`Saídas ${m.month}: ${fmtBRL(m.expense)}`}
                      className="w-3 bg-rose-500 rounded-t"
                      style={{ height: `${Math.max(m.expense > 0 ? 6 : 0, (m.expense / maxMonthVal) * 100)}%` }}
                    />
                  </div>
                  <span className="text-[9px] font-mono text-gray-500">{m.month.slice(2)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Fluxo de Caixa Real */}
      <div className="bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase text-emerald-400">💵 Livro-Caixa Persistido (SQLite)</h3>
          <div className="flex flex-wrap items-center gap-2">
            <select value={filterMonth} onChange={e => setFilterMonth(e.target.value)} className="bg-[#05050a] border border-[#222236] rounded-lg px-2.5 py-1 text-[11px] text-gray-200 font-mono">
              <option value="all">Todos os meses</option>
              {months.map(m => <option key={m} value={m}>{m}</option>)}
            </select>
            <select value={filterType} onChange={e => setFilterType(e.target.value as any)} className="bg-[#05050a] border border-[#222236] rounded-lg px-2.5 py-1 text-[11px] text-gray-200">
              <option value="all">Todos</option>
              <option value="income">Só Entradas</option>
              <option value="expense">Só Saídas</option>
            </select>
            <input value={searchTerm} onChange={e => setSearchTerm(e.target.value)} placeholder="Filtrar descrição/categoria..." className="bg-[#05050a] border border-[#222236] rounded-lg px-2.5 py-1 text-[11px] text-white outline-none w-44" />
          </div>
        </div>

        <form onSubmit={handleAddEntry} className="grid grid-cols-1 md:grid-cols-7 gap-2">
          <input type="date" value={entryDate} onChange={e => setEntryDate(e.target.value)} className="bg-[#05050a] border border-[#222236] rounded-xl px-2.5 py-2 text-xs text-gray-200 font-mono" />
          <select value={entryType} onChange={e => setEntryType(e.target.value as any)} className="bg-[#05050a] border border-[#222236] rounded-xl px-2.5 py-2 text-xs text-white">
            <option value="income">+ Entrada</option>
            <option value="expense">- Saída</option>
          </select>
          <input value={category} onChange={e => setCategory(e.target.value)} placeholder="Categoria" className="bg-[#05050a] border border-[#222236] rounded-xl px-3 py-2 text-xs text-white outline-none" />
          <input value={description} onChange={e => setDescription(e.target.value)} placeholder="Descrição..." required className="md:col-span-2 bg-[#05050a] border border-[#222236] rounded-xl px-3 py-2 text-xs text-white outline-none" />
          <input value={amount} onChange={e => setAmount(e.target.value)} placeholder="Valor (ex: 150.00)" required className="bg-[#05050a] border border-[#222236] rounded-xl px-3 py-2 text-xs text-white font-mono outline-none" />
          <button type="submit" className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl px-4 py-2 cursor-pointer">Registrar</button>
        </form>

        <div className="bg-[#05050a] border border-[#181826] rounded-xl overflow-x-auto">
          {filteredEntries.length === 0 ? (
            <div className="p-6 text-center text-xs text-gray-500">Nenhuma movimentação encontrada para este filtro.</div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-[#080812] text-gray-400 font-bold border-b border-[#181826] text-[10px] uppercase">
                <tr>
                  <th className="py-2 px-3">Data</th>
                  <th className="py-2 px-3">Categoria</th>
                  <th className="py-2 px-3">Descrição</th>
                  <th className="py-2 px-3 text-right">Valor</th>
                  <th className="py-2 px-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#141420] font-mono text-[11px]">
                {filteredEntries.map(cf => {
                  const isEd = editingId === cf.id;
                  return isEd ? (
                    <tr key={cf.id} className="bg-indigo-950/20">
                      <td className="py-2 px-2"><input type="date" value={editDraft.entry_date} onChange={e => setEditDraft(d => ({ ...d, entry_date: e.target.value }))} className="bg-[#0a0a14] border border-[#26263c] rounded px-1.5 py-1 text-[11px] text-white" /></td>
                      <td className="py-2 px-2"><input value={editDraft.category} onChange={e => setEditDraft(d => ({ ...d, category: e.target.value }))} className="w-24 bg-[#0a0a14] border border-[#26263c] rounded px-1.5 py-1 text-[11px] text-white" /></td>
                      <td className="py-2 px-2"><input value={editDraft.description} onChange={e => setEditDraft(d => ({ ...d, description: e.target.value }))} className="w-full bg-[#0a0a14] border border-[#26263c] rounded px-1.5 py-1 text-[11px] text-white font-sans" /></td>
                      <td className="py-2 px-2 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <select value={editDraft.type} onChange={e => setEditDraft(d => ({ ...d, type: e.target.value as any }))} className="bg-[#0a0a14] border border-[#26263c] rounded px-1 py-1 text-[11px] text-white">
                            <option value="income">+</option>
                            <option value="expense">-</option>
                          </select>
                          <input value={editDraft.amount} onChange={e => setEditDraft(d => ({ ...d, amount: e.target.value }))} className="w-20 bg-[#0a0a14] border border-[#26263c] rounded px-1.5 py-1 text-[11px] text-white text-right" />
                        </div>
                      </td>
                      <td className="py-2 px-2 text-right space-x-1">
                        <button onClick={() => handleSaveEditEntry(cf.id)} className="text-emerald-400 hover:text-emerald-300 font-bold cursor-pointer">✓</button>
                        <button onClick={() => setEditingId(null)} className="text-gray-400 hover:text-white cursor-pointer">✕</button>
                      </td>
                    </tr>
                  ) : (
                    <tr key={cf.id} className="hover:bg-[#0d0d18]">
                      <td className="py-2 px-3 text-gray-500">{cf.entry_date}</td>
                      <td className="py-2 px-3 text-indigo-300">{cf.category}</td>
                      <td className="py-2 px-3 text-gray-200 font-sans">{cf.description}</td>
                      <td className={`py-2 px-3 text-right font-bold ${cf.type === 'income' ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {cf.type === 'income' ? '+' : '-'} {fmtBRL(cf.amount)}
                      </td>
                      <td className="py-2 px-3 text-right space-x-2">
                        <button onClick={() => startEditEntry(cf)} className="text-gray-400 hover:text-indigo-300 cursor-pointer" title="Editar">✏️</button>
                        <button onClick={() => handleDeleteEntry(cf.id)} className="text-gray-500 hover:text-rose-400 cursor-pointer" title="Excluir">✕</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Radar PNCP Oficial */}
      <div className="bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-xs font-bold uppercase text-amber-400">🎯 Radar PNCP Oficial (pncp.gov.br)</h3>
            <button onClick={() => setPncpTab('search')} className={`text-[10px] px-2.5 py-0.5 rounded-lg border font-mono cursor-pointer ${pncpTab === 'search' ? 'bg-amber-600 text-white border-amber-500' : 'bg-[#05050a] text-gray-400 border-[#222236]'}`}>
              Consulta ({pncpTenders.length})
            </button>
            <button onClick={() => setPncpTab('saved')} className={`text-[10px] px-2.5 py-0.5 rounded-lg border font-mono cursor-pointer ${pncpTab === 'saved' ? 'bg-amber-600 text-white border-amber-500' : 'bg-[#05050a] text-gray-400 border-[#222236]'}`}>
              ⭐ Salvos ({savedTenders.length})
            </button>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <select value={pncpMod} onChange={e => setPncpMod(e.target.value)} className="bg-[#05050a] border border-[#222236] rounded-xl px-2.5 py-1.5 text-xs text-gray-200">
              <option value="6">Pregão Eletrônico</option>
              <option value="8">Dispensa</option>
              <option value="4">Concorrência</option>
            </select>
            <input value={pncpKeyword} onChange={e => setPncpKeyword(e.target.value)} placeholder="Palavra-chave" className="bg-[#05050a] border border-[#222236] rounded-xl px-3 py-1.5 text-xs text-white outline-none w-36" />
            <input value={pncpUf} onChange={e => setPncpUf(e.target.value)} maxLength={2} placeholder="UF" className="bg-[#05050a] border border-[#222236] rounded-xl px-2.5 py-1.5 text-xs text-white font-mono uppercase outline-none w-14" />
            <button onClick={() => handleScanPncp(1)} disabled={isScanningPncp} className="text-xs bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-bold px-3.5 py-1.5 rounded-xl cursor-pointer">
              {isScanningPncp ? '🔄 Consultando...' : '🔍 Consultar'}
            </button>
            {pncpTenders.length > 0 && pncpTab === 'search' && (
              <button onClick={() => handleScanPncp(pncpPage + 1)} disabled={isScanningPncp} className="text-xs bg-[#141422] hover:bg-[#1e1e34] text-gray-300 border border-[#25253a] px-2.5 py-1.5 rounded-xl cursor-pointer">
                Pág {pncpPage + 1} →
              </button>
            )}
          </div>
        </div>

        <div className="space-y-3">
          {displayedTenders.length === 0 ? (
            <div className="bg-[#050508] p-6 rounded-xl border border-[#181824] text-center text-xs text-gray-500">
              {pncpTab === 'saved'
                ? 'Nenhum edital salvo ainda. Clique em ⭐ nos resultados da consulta para acompanhar aqui.'
                : 'Clique em Consultar para buscar contratações públicas reais na API oficial do governo.'}
            </div>
          ) : (
            displayedTenders.map(t => (
              <div key={t.savedId || t.id} className="bg-[#07070f] p-4 rounded-xl border border-[#1c1c2c] flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-xs font-bold text-white">{t.orgao}</span>
                    {t.uf && <span className="text-[10px] bg-indigo-950 text-indigo-300 px-1.5 py-0.5 rounded font-mono">{t.uf}</span>}
                  </div>
                  <p className="text-xs text-gray-300 leading-snug">{t.objeto}</p>
                  <p className="text-[10px] text-gray-500 font-mono mt-1">Publicado: {t.dataPublicacao || '—'}</p>
                </div>
                <div className="text-right flex-shrink-0 space-y-1.5">
                  <p className="text-sm font-extrabold text-emerald-400 font-mono">{t.valorEstimado > 0 ? fmtBRL(t.valorEstimado) : 'Sigiloso / N/I'}</p>
                  <div className="flex items-center justify-end gap-1.5 flex-wrap">
                    {t.link && (
                      <a href={t.link} target="_blank" rel="noopener noreferrer" className="text-[11px] text-gray-400 hover:text-white underline mr-1">Abrir ↗</a>
                    )}
                    <button onClick={() => handlePrefillFromEdital(t)} className="text-[11px] bg-emerald-950/50 hover:bg-emerald-900/60 text-emerald-300 border border-emerald-800/50 px-2 py-1 rounded-lg cursor-pointer" title="Preencher no livro-caixa">
                      💰 Caixa
                    </button>
                    {pncpTab === 'saved' && t.savedId ? (
                      <button onClick={() => handleRemoveSavedPncp(t.savedId!)} className="text-[11px] bg-red-950/50 text-red-300 border border-red-800/40 px-2 py-1 rounded-lg cursor-pointer">
                        ✕
                      </button>
                    ) : (
                      <button onClick={() => handleSavePncp(t)} className="text-[11px] bg-amber-950/50 hover:bg-amber-900/60 text-amber-300 border border-amber-800/50 px-2 py-1 rounded-lg cursor-pointer" title="Salvar edital">
                        ⭐
                      </button>
                    )}
                    <button
                      onClick={() => handleAnalyzeEdital(t)}
                      disabled={analyzingId === t.id}
                      className="text-[11px] bg-indigo-600/30 hover:bg-indigo-600/50 text-indigo-300 border border-indigo-500/40 px-2.5 py-1 rounded-lg cursor-pointer"
                    >
                      {analyzingId === t.id ? 'Analisando...' : '🧠 IA'}
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Modal Importação CSV */}
      {showImportModal && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-md flex items-center justify-center p-6 z-50">
          <div className="bg-[#0b0b14] border border-[#27273c] rounded-2xl max-w-xl w-full p-6 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between pb-2 border-b border-[#1e1e2e]">
              <h3 className="text-sm font-bold text-white">⬆️ Importar Extrato CSV para {activeProject}</h3>
              <button onClick={() => setShowImportModal(false)} className="text-gray-400 hover:text-white cursor-pointer">✕</button>
            </div>
            <p className="text-[11px] text-gray-400">
              Cole linhas CSV (separadas por <code>;</code> ou <code>,</code>) no formato: <code>Data;Tipo;Categoria;Descrição;Valor</code> (ex: <code>2026-12-01;entrada;servico;Projeto Web;2500,00</code>) ou selecione um arquivo `.csv`:
            </p>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={e => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => setCsvText(String(reader.result || ''));
                reader.readAsText(file, 'utf-8');
              }}
              className="text-xs text-gray-300"
            />
            <textarea
              value={csvText}
              onChange={e => setCsvText(e.target.value)}
              rows={7}
              placeholder={'Data;Tipo;Categoria;Descricao;Valor\n2026-12-01;entrada;servico;Cliente A;1500,00\n2026-12-02;saida;infra;VPS Cloud;89,90'}
              className="w-full bg-[#05050a] border border-[#222236] rounded-xl p-3 text-xs font-mono text-indigo-200 outline-none"
            />
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowImportModal(false)} className="bg-[#181826] text-gray-300 text-xs px-4 py-2 rounded-xl cursor-pointer">Cancelar</button>
              <button onClick={handleImportCsv} disabled={importingCsv || !csvText.trim()} className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold px-5 py-2 rounded-xl cursor-pointer">
                {importingCsv ? 'Importando...' : 'Importar Lançamentos'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Relatório CFO / Análise de Edital */}
      {analysisModal && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-md flex items-center justify-center p-6 z-50">
          <div className="bg-[#0b0b14] border border-[#27273c] rounded-2xl max-w-2xl w-full p-6 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-[#1e1e2e] mb-3">
              <h3 className="text-sm font-bold text-white">📊 {analysisModal.title}</h3>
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
