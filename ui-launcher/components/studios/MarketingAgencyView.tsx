import React, { useState, useEffect } from 'react';
import MarkdownRenderer from '../MarkdownRenderer';

interface MarketingPost {
  id: number;
  project_id: string;
  channel: string;
  title: string;
  content: string;
  status: string;
  created_at: string;
}

export default function MarketingAgencyView({
  activeProject,
  projectId
}: {
  activeProject: string;
  projectId?: string;
}) {
  const projectSlug = (projectId || 'v0id').toLowerCase().trim();

  // Credenciais (salvas com MERGE seguro — nunca sobrescreve chaves de IA no .env!)
  const [instaAccountId, setInstaAccountId] = useState('');
  const [instaToken, setInstaToken] = useState('');
  const [ghToken, setGhToken] = useState('');
  const [accountStatus, setAccountStatus] = useState({ igTokenConfigured: false, githubTokenConfigured: false });

  const [readmeOutput, setReadmeOutput] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [posts, setPosts] = useState<MarketingPost[]>([]);
  const [postChannel, setPostChannel] = useState('github');
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const loadData = async () => {
    try {
      const [cfgRes, mktRes] = await Promise.all([
        fetch('/api/system?action=config_files'),
        fetch(`/api/system?action=marketing&projectId=${encodeURIComponent(projectSlug)}`)
      ]);
      const cfg = await cfgRes.json();
      if (cfg.success && cfg.socialAccounts) {
        setAccountStatus({
          igTokenConfigured: !!cfg.socialAccounts.igTokenConfigured,
          githubTokenConfigured: !!cfg.socialAccounts.githubTokenConfigured
        });
        if (cfg.socialAccounts.igAccountId) setInstaAccountId(cfg.socialAccounts.igAccountId);
      }
      const mkt = await mktRes.json();
      if (mkt.success && Array.isArray(mkt.posts)) setPosts(mkt.posts);
    } catch {}
  };

  useEffect(() => {
    loadData();
  }, [projectSlug]);

  // MERGE SEGURO: envia apenas envUpdates preenchidos — preserva 100% das chaves GEMINI/GROQ/CEREBRAS/OPENROUTER!
  const handleSaveCredentials = async () => {
    const envUpdates: Record<string, string> = {};
    if (instaAccountId.trim()) envUpdates.INSTAGRAM_ACCOUNT_ID = instaAccountId.trim();
    if (instaToken.trim()) envUpdates.INSTAGRAM_ACCESS_TOKEN = instaToken.trim();
    if (ghToken.trim()) envUpdates.GITHUB_TOKEN = ghToken.trim();
    if (Object.keys(envUpdates).length === 0) {
      showToast('Preencha pelo menos um campo para salvar no .env.');
      return;
    }
    try {
      const res = await fetch('/api/system?action=save_config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ envUpdates })
      });
      const data = await res.json();
      if (data.success) {
        setInstaToken('');
        setGhToken('');
        showToast('Chaves mescladas com segurança no C:\\V0id\\.env (suas chaves de IA foram preservadas!).');
        loadData();
      } else {
        showToast(`Erro: ${data.error}`);
      }
    } catch {
      showToast('Falha ao salvar credenciais.');
    }
  };

  const handleGenerate = async (mode: 'generate_readme' | 'generate_post') => {
    setIsGenerating(true);
    try {
      const res = await fetch('/api/system?action=marketing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, projectId: projectSlug, channel: postChannel })
      });
      const data = await res.json();
      if (data.success) {
        if (mode === 'generate_readme') setReadmeOutput(data.markdown || '');
        if (Array.isArray(data.posts)) setPosts(data.posts);
        showToast(mode === 'generate_readme' ? `README gerado via ${data.provider || 'OmniRoute'}!` : 'Rascunho de post gerado e salvo no SQLite!');
      } else {
        showToast(`Erro: ${data.error}`);
      }
    } catch (e: any) {
      showToast(`Erro: ${e.message}`);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleAddPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newContent.trim()) return;
    const res = await fetch('/api/system?action=marketing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId: projectSlug, channel: postChannel, title: newTitle.trim(), content: newContent.trim(), status: 'draft' })
    });
    const data = await res.json();
    if (data.success) {
      setPosts(data.posts || []);
      setNewTitle('');
      setNewContent('');
      showToast('Post salvo no Nexus DB!');
    }
  };

  const copyText = (text: string, label = 'Copiado!') => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text).then(() => showToast(label)).catch(() => showToast('Não foi possível copiar.'));
    }
  };

  const handleDeletePost = async (id: number) => {
    const res = await fetch(`/api/system?action=marketing&id=${id}&projectId=${encodeURIComponent(projectSlug)}`, { method: 'DELETE' });
    const data = await res.json();
    if (data.success) setPosts(data.posts || []);
  };

  return (
    <div className="flex-1 flex flex-col p-6 overflow-y-auto bg-[#030306] space-y-6">
      {toastMsg && (
        <div className="fixed top-4 right-4 z-50 bg-emerald-600 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-2xl border border-emerald-400/40 animate-fade-in">
          {toastMsg}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#1c1c2a]">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xl">📢</span>
            <h2 className="text-base font-extrabold text-white">Marketing Agency — Gerador IA & Fila Persistida</h2>
            <span className="text-[10px] bg-emerald-950 text-emerald-300 border border-emerald-800 px-2.5 py-0.5 rounded-full font-mono font-bold">
              {activeProject} ({projectSlug})
            </span>
          </div>
          <p className="text-xs text-gray-400">
            Lê os arquivos reais do projeto para gerar README.md e posts com OmniRoute. Salvar credenciais usa merge seguro no `.env` (sem apagar chaves de IA).
          </p>
        </div>

        <button onClick={handleSaveCredentials} className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold px-4 py-2 rounded-xl cursor-pointer">
          💾 Mesclar Credenciais no .env (Seguro)
        </button>
      </div>

      {/* Credenciais & Geradores */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="bg-[#090912] border border-[#1e1e30] rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-[#181824]">
            <span className="text-xs font-bold text-pink-400">🔑 Credenciais Sociais (.env Merge Seguro)</span>
            <span className="text-[10px] font-mono text-gray-400">
              IG: {accountStatus.igTokenConfigured ? '✔' : '—'} | GH: {accountStatus.githubTokenConfigured ? '✔' : '—'}
            </span>
          </div>
          <input value={instaAccountId} onChange={e => setInstaAccountId(e.target.value)} placeholder="INSTAGRAM_ACCOUNT_ID (opcional)" className="w-full bg-[#050508] border border-[#202030] rounded-xl px-3 py-2 text-xs text-gray-200 font-mono outline-none" />
          <input type="password" value={instaToken} onChange={e => setInstaToken(e.target.value)} placeholder="Novo INSTAGRAM_ACCESS_TOKEN (deixe vazio para manter atual)" className="w-full bg-[#050508] border border-[#202030] rounded-xl px-3 py-2 text-xs text-gray-200 font-mono outline-none" />
          <input type="password" value={ghToken} onChange={e => setGhToken(e.target.value)} placeholder="Novo GITHUB_TOKEN (deixe vazio para manter atual)" className="w-full bg-[#050508] border border-[#202030] rounded-xl px-3 py-2 text-xs text-gray-200 font-mono outline-none" />
        </div>

        <div className="bg-[#090912] border border-[#1e1e30] rounded-2xl p-5 space-y-3 flex flex-col justify-between">
          <div>
            <h3 className="text-xs font-bold text-purple-300 pb-2 border-b border-[#181824] mb-3">⚡ Gerador IA Baseado no Código Real</h3>
            <div className="flex gap-2 mb-3">
              <select value={postChannel} onChange={e => setPostChannel(e.target.value)} className="bg-[#050508] border border-[#202030] rounded-xl px-3 py-2 text-xs text-gray-200">
                <option value="github">GitHub Release</option>
                <option value="instagram">Instagram / Carrossel</option>
                <option value="linkedin">LinkedIn</option>
                <option value="x">X / Twitter</option>
              </select>
              <button onClick={() => handleGenerate('generate_post')} disabled={isGenerating} className="flex-1 text-xs bg-indigo-600/40 hover:bg-indigo-600/60 disabled:opacity-50 text-indigo-200 border border-indigo-500/40 py-2 rounded-xl font-bold cursor-pointer">
                {isGenerating ? 'Gerando...' : '✨ Gerar Post IA'}
              </button>
            </div>
          </div>
          <button onClick={() => handleGenerate('generate_readme')} disabled={isGenerating} className="w-full text-xs bg-purple-600/40 hover:bg-purple-600/60 disabled:opacity-50 text-purple-100 border border-purple-500/40 py-2.5 rounded-xl font-bold cursor-pointer">
            {isGenerating ? 'Lendo arquivos do projeto...' : '📄 Gerar README.md Real do Projeto'}
          </button>
        </div>
      </div>

      {/* README Gerado */}
      {readmeOutput && (
        <div className="bg-[#090912] border border-[#1e1e30] rounded-2xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-bold uppercase text-purple-300">📄 README.md Gerado</h3>
            <button onClick={() => copyText(readmeOutput, 'README copiado para a área de transferência!')} className="text-xs bg-indigo-600 hover:bg-indigo-500 text-white font-bold px-3 py-1 rounded-lg cursor-pointer">
              📋 Copiar Markdown
            </button>
          </div>
          <div className="bg-[#050508] border border-[#181824] rounded-xl p-4 max-h-72 overflow-y-auto">
            <MarkdownRenderer content={readmeOutput} />
          </div>
        </div>
      )}

      {/* Fila Real de Posts (SQLite) */}
      <div className="bg-[#090912] border border-[#1e1e30] rounded-2xl p-5 space-y-4">
        <h3 className="text-xs font-bold uppercase text-emerald-400">📅 Fila Persistida de Conteúdo ({posts.length})</h3>
        <form onSubmit={handleAddPost} className="grid grid-cols-1 md:grid-cols-4 gap-2">
          <input value={newTitle} onChange={e => setNewTitle(e.target.value)} placeholder="Título do post..." className="bg-[#050508] border border-[#202030] rounded-xl px-3 py-1.5 text-xs text-white outline-none" />
          <input value={newContent} onChange={e => setNewContent(e.target.value)} placeholder="Texto / copy..." className="md:col-span-2 bg-[#050508] border border-[#202030] rounded-xl px-3 py-1.5 text-xs text-white outline-none" />
          <button type="submit" className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl px-4 py-1.5 cursor-pointer">+ Salvar Rascunho</button>
        </form>

        <div className="space-y-2.5">
          {posts.map(post => (
            <div key={post.id} className="bg-[#050508] border border-[#181824] p-3.5 rounded-xl space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-white">{post.title}</span>
                  <span className="text-[10px] bg-indigo-950 text-indigo-300 px-2 py-0.5 rounded font-mono">{post.channel}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => copyText(post.content, 'Texto do post copiado!')} className="text-[11px] bg-[#161624] text-gray-200 px-2.5 py-1 rounded-lg cursor-pointer">📋 Copiar</button>
                  <button onClick={() => handleDeletePost(post.id)} className="text-[11px] bg-red-950/50 text-red-300 px-2 py-1 rounded-lg cursor-pointer">✕</button>
                </div>
              </div>
              <p className="text-xs text-gray-300 whitespace-pre-wrap">{post.content}</p>
            </div>
          ))}
          {posts.length === 0 && <p className="text-xs text-gray-500">Nenhum post salvo ainda para este projeto.</p>}
        </div>
      </div>
    </div>
  );
}
