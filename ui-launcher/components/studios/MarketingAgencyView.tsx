import React, { useState, useEffect, useCallback } from 'react';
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

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  draft: { label: 'Rascunho', cls: 'bg-gray-800 text-gray-300 border-gray-700' },
  ready: { label: 'Pronto', cls: 'bg-amber-950/70 text-amber-300 border-amber-700/60' },
  published: { label: 'Publicado', cls: 'bg-emerald-950/70 text-emerald-300 border-emerald-700/60' }
};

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
  const [webhookInput, setWebhookInput] = useState('');
  const [accountStatus, setAccountStatus] = useState({
    igTokenConfigured: false,
    githubTokenConfigured: false,
    webhookConfigured: false
  });
  const [detectedRepo, setDetectedRepo] = useState('');

  // Geração IA
  const [brief, setBrief] = useState('');
  const [readmeOutput, setReadmeOutput] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [savingReadme, setSavingReadme] = useState(false);

  // Fila de posts
  const [posts, setPosts] = useState<MarketingPost[]>([]);
  const [postChannel, setPostChannel] = useState('github');
  const [filterStatus, setFilterStatus] = useState<'all' | 'draft' | 'ready' | 'published'>('all');
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');

  // Edição inline
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editChannel, setEditChannel] = useState('github');
  const [editStatus, setEditStatus] = useState('draft');
  const [editContent, setEditContent] = useState('');

  // Publicação real por post
  const [publishingPost, setPublishingPost] = useState<MarketingPost | null>(null);
  const [publishTarget, setPublishTarget] = useState<'github' | 'instagram' | 'webhook'>('github');
  const [pubRepoSlug, setPubRepoSlug] = useState('');
  const [pubTagName, setPubTagName] = useState(() => `v${new Date().toISOString().slice(0, 10).replace(/-/g, '.')}`);
  const [pubImageUrl, setPubImageUrl] = useState('');
  const [pubWebhookUrl, setPubWebhookUrl] = useState('');
  const [isPublishing, setIsPublishing] = useState(false);

  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 4000);
  };

  const loadData = useCallback(async () => {
    try {
      const [cfgRes, mktRes] = await Promise.all([
        fetch('/api/system?action=config_files'),
        fetch(`/api/system?action=marketing&projectId=${encodeURIComponent(projectSlug)}`)
      ]);
      const cfg = await cfgRes.json();
      if (cfg.success && cfg.socialAccounts) {
        setAccountStatus({
          igTokenConfigured: !!cfg.socialAccounts.igTokenConfigured,
          githubTokenConfigured: !!cfg.socialAccounts.githubTokenConfigured,
          webhookConfigured: !!cfg.socialAccounts.webhookConfigured
        });
        if (cfg.socialAccounts.igAccountId) setInstaAccountId(cfg.socialAccounts.igAccountId);
      }
      const mkt = await mktRes.json();
      if (mkt.success) {
        if (Array.isArray(mkt.posts)) setPosts(mkt.posts);
        if (mkt.detectedRepo) {
          setDetectedRepo(mkt.detectedRepo);
          setPubRepoSlug(prev => prev || mkt.detectedRepo);
        }
      }
    } catch {}
  }, [projectSlug]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // MERGE SEGURO: envia apenas envUpdates preenchidos — preserva 100% das chaves GEMINI/GROQ/CEREBRAS/OPENROUTER!
  const handleSaveCredentials = async () => {
    const envUpdates: Record<string, string> = {};
    if (instaAccountId.trim()) envUpdates.INSTAGRAM_ACCOUNT_ID = instaAccountId.trim();
    if (instaToken.trim()) envUpdates.INSTAGRAM_ACCESS_TOKEN = instaToken.trim();
    if (ghToken.trim()) envUpdates.GITHUB_TOKEN = ghToken.trim();
    if (webhookInput.trim()) envUpdates.MARKETING_WEBHOOK_URL = webhookInput.trim();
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
        setWebhookInput('');
        showToast('Chaves mescladas com segurança no .env (chaves de IA preservadas!).');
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
        body: JSON.stringify({ mode, projectId: projectSlug, channel: postChannel, brief: brief.trim() })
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

  const handleSaveReadmeToDisk = async () => {
    if (!readmeOutput.trim()) return;
    if (!confirm(`Gravar README.md diretamente na raiz do projeto "${activeProject}"? (Um snapshot automático será criado para rollback.)`)) return;
    setSavingReadme(true);
    try {
      const res = await fetch('/api/system?action=marketing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'save_readme', projectId: projectSlug, content: readmeOutput })
      });
      const data = await res.json();
      showToast(data.success ? data.message : `Erro: ${data.error}`);
    } catch (e: any) {
      showToast(`Falha: ${e.message}`);
    } finally {
      setSavingReadme(false);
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

  const startEdit = (post: MarketingPost) => {
    setEditingId(post.id);
    setEditTitle(post.title);
    setEditChannel(post.channel);
    setEditStatus(post.status || 'draft');
    setEditContent(post.content);
  };

  const handleSaveEdit = async (postId: number) => {
    const res = await fetch('/api/system?action=marketing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'edit_post',
        projectId: projectSlug,
        postId,
        title: editTitle.trim(),
        channel: editChannel,
        status: editStatus,
        content: editContent
      })
    });
    const data = await res.json();
    if (data.success) {
      setPosts(data.posts || []);
      setEditingId(null);
      showToast('Post atualizado!');
    } else {
      showToast(`Erro: ${data.error}`);
    }
  };

  const handleCycleStatus = async (post: MarketingPost) => {
    const next = post.status === 'draft' ? 'ready' : post.status === 'ready' ? 'published' : 'draft';
    const res = await fetch('/api/system?action=marketing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'update_status', projectId: projectSlug, postId: post.id, status: next })
    });
    const data = await res.json();
    if (data.success) setPosts(data.posts || []);
  };

  const openPublishModal = (post: MarketingPost) => {
    setPublishingPost(post);
    if (post.channel === 'instagram') setPublishTarget('instagram');
    else if (post.channel === 'webhook') setPublishTarget('webhook');
    else setPublishTarget('github');
    if (detectedRepo && !pubRepoSlug) setPubRepoSlug(detectedRepo);
  };

  const handleRealPublish = async () => {
    if (!publishingPost) return;
    setIsPublishing(true);
    try {
      const mode = publishTarget === 'github'
        ? 'publish_github_release'
        : publishTarget === 'instagram'
          ? 'publish_instagram'
          : 'publish_webhook';

      const res = await fetch('/api/system?action=marketing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          projectId: projectSlug,
          postId: publishingPost.id,
          channel: publishingPost.channel,
          title: publishingPost.title,
          content: publishingPost.content,
          repoSlug: pubRepoSlug.trim(),
          tagName: pubTagName.trim(),
          imageUrl: pubImageUrl.trim(),
          webhookUrl: pubWebhookUrl.trim()
        })
      });
      const data = await res.json();
      if (data.success) {
        if (Array.isArray(data.posts)) setPosts(data.posts);
        setPublishingPost(null);
        showToast(data.message || 'Publicado com sucesso!');
      } else {
        showToast(`Erro ao publicar: ${data.error}`);
      }
    } catch (e: any) {
      showToast(`Falha: ${e.message}`);
    } finally {
      setIsPublishing(false);
    }
  };

  const handleExportMarkdown = () => {
    const md = posts.map(p => `## [${p.channel.toUpperCase()} • ${p.status}] ${p.title}\n\n${p.content}\n`).join('\n---\n\n');
    const blob = new Blob([`# Campanha de Marketing — ${activeProject}\n\n${md}`], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `marketing_${projectSlug}.md`;
    a.click();
    URL.revokeObjectURL(url);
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

  const visiblePosts = filterStatus === 'all' ? posts : posts.filter(p => (p.status || 'draft') === filterStatus);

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
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <span className="text-xl">📢</span>
            <h2 className="text-base font-extrabold text-white">Marketing Agency — Gerador IA, README & Publicação Real</h2>
            <span className="text-[10px] bg-emerald-950 text-emerald-300 border border-emerald-800 px-2.5 py-0.5 rounded-full font-mono font-bold">
              {activeProject} ({projectSlug})
            </span>
          </div>
          <p className="text-xs text-gray-400">
            Gera README.md (gravável direto no disco com snapshot), cria posts por canal e publica de verdade via GitHub Releases, Instagram Graph API ou Webhook (Discord/Slack/n8n).
          </p>
        </div>

        <button onClick={handleSaveCredentials} className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold px-4 py-2 rounded-xl cursor-pointer">
          💾 Mesclar Credenciais no .env
        </button>
      </div>

      {/* Credenciais & Geradores */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="bg-[#090912] border border-[#1e1e30] rounded-2xl p-5 space-y-2.5">
          <div className="flex items-center justify-between pb-2 border-b border-[#181824]">
            <span className="text-xs font-bold text-pink-400">🔑 Credenciais de Publicação (.env Seguro)</span>
            <span className="text-[10px] font-mono text-gray-400">
              GH: {accountStatus.githubTokenConfigured ? '✔' : '—'} | IG: {accountStatus.igTokenConfigured ? '✔' : '—'} | WH: {accountStatus.webhookConfigured ? '✔' : '—'}
            </span>
          </div>
          <input value={instaAccountId} onChange={e => setInstaAccountId(e.target.value)} placeholder="INSTAGRAM_ACCOUNT_ID (ID numérico da conta Business)" className="w-full bg-[#050508] border border-[#202030] rounded-xl px-3 py-1.5 text-xs text-gray-200 font-mono outline-none" />
          <input type="password" value={instaToken} onChange={e => setInstaToken(e.target.value)} placeholder="INSTAGRAM_ACCESS_TOKEN (deixe vazio para manter atual)" className="w-full bg-[#050508] border border-[#202030] rounded-xl px-3 py-1.5 text-xs text-gray-200 font-mono outline-none" />
          <input type="password" value={ghToken} onChange={e => setGhToken(e.target.value)} placeholder="GITHUB_TOKEN (repo scope p/ GitHub Releases)" className="w-full bg-[#050508] border border-[#202030] rounded-xl px-3 py-1.5 text-xs text-gray-200 font-mono outline-none" />
          <input type="password" value={webhookInput} onChange={e => setWebhookInput(e.target.value)} placeholder="MARKETING_WEBHOOK_URL (Discord / Slack / n8n / Make)" className="w-full bg-[#050508] border border-[#202030] rounded-xl px-3 py-1.5 text-xs text-gray-200 font-mono outline-none" />
        </div>

        <div className="bg-[#090912] border border-[#1e1e30] rounded-2xl p-5 space-y-3 flex flex-col justify-between">
          <div className="space-y-2.5">
            <h3 className="text-xs font-bold text-purple-300 pb-2 border-b border-[#181824]">⚡ Gerador IA Baseado no Código Real</h3>
            <input
              value={brief}
              onChange={e => setBrief(e.target.value)}
              placeholder="Foco / briefing opcional (ex: anunciar integração Godot 4.3 + Blender em tom técnico)"
              className="w-full bg-[#050508] border border-[#202030] rounded-xl px-3 py-2 text-xs text-gray-200 outline-none focus:border-purple-500"
            />
            <div className="flex gap-2">
              <select value={postChannel} onChange={e => setPostChannel(e.target.value)} className="bg-[#050508] border border-[#202030] rounded-xl px-3 py-2 text-xs text-gray-200">
                <option value="github">GitHub Release</option>
                <option value="instagram">Instagram / Carrossel</option>
                <option value="linkedin">LinkedIn</option>
                <option value="x">X / Twitter</option>
                <option value="webhook">Discord / Slack / Webhook</option>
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
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-xs font-bold uppercase text-purple-300">📄 README.md Gerado</h3>
            <div className="flex items-center gap-2">
              <button onClick={() => copyText(readmeOutput, 'README copiado!')} className="text-xs bg-[#181826] hover:bg-[#222236] text-gray-200 font-bold px-3 py-1 rounded-lg cursor-pointer">
                📋 Copiar
              </button>
              <button
                onClick={handleSaveReadmeToDisk}
                disabled={savingReadme}
                className="text-xs bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold px-3.5 py-1 rounded-lg cursor-pointer"
              >
                {savingReadme ? 'Gravando...' : '💾 Gravar README.md no Projeto'}
              </button>
            </div>
          </div>
          <div className="bg-[#050508] border border-[#181824] rounded-xl p-4 max-h-72 overflow-y-auto">
            <MarkdownRenderer content={readmeOutput} />
          </div>
        </div>
      )}

      {/* Fila Real de Posts (SQLite) */}
      <div className="bg-[#090912] border border-[#1e1e30] rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-xs font-bold uppercase text-emerald-400">📅 Fila de Conteúdo ({visiblePosts.length}/{posts.length})</h3>
            {(['all', 'draft', 'ready', 'published'] as const).map(st => (
              <button
                key={st}
                onClick={() => setFilterStatus(st)}
                className={`text-[10px] px-2.5 py-0.5 rounded-lg border font-mono cursor-pointer ${
                  filterStatus === st
                    ? 'bg-emerald-600 text-white border-emerald-500 font-bold'
                    : 'bg-[#050508] text-gray-400 border-[#202030] hover:text-white'
                }`}
              >
                {st === 'all' ? 'Todos' : STATUS_BADGE[st].label}
              </button>
            ))}
          </div>
          {posts.length > 0 && (
            <button onClick={handleExportMarkdown} className="text-[11px] bg-[#141422] hover:bg-[#1e1e34] text-gray-200 border border-[#242438] px-3 py-1 rounded-lg cursor-pointer">
              ⬇️ Exportar .md
            </button>
          )}
        </div>

        <form onSubmit={handleAddPost} className="grid grid-cols-1 md:grid-cols-4 gap-2">
          <input value={newTitle} onChange={e => setNewTitle(e.target.value)} placeholder="Título do post..." className="bg-[#050508] border border-[#202030] rounded-xl px-3 py-1.5 text-xs text-white outline-none" />
          <input value={newContent} onChange={e => setNewContent(e.target.value)} placeholder="Texto / copy..." className="md:col-span-2 bg-[#050508] border border-[#202030] rounded-xl px-3 py-1.5 text-xs text-white outline-none" />
          <button type="submit" className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl px-4 py-1.5 cursor-pointer">+ Salvar Rascunho</button>
        </form>

        <div className="space-y-2.5">
          {visiblePosts.map(post => {
            const stInfo = STATUS_BADGE[post.status || 'draft'] || STATUS_BADGE.draft;
            const isEditing = editingId === post.id;
            return (
              <div key={post.id} className="bg-[#050508] border border-[#181824] p-3.5 rounded-xl space-y-2">
                {isEditing ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-2">
                      <input value={editTitle} onChange={e => setEditTitle(e.target.value)} className="flex-1 min-w-[180px] bg-[#0a0a14] border border-[#26263c] rounded-lg px-2.5 py-1 text-xs text-white outline-none" />
                      <select value={editChannel} onChange={e => setEditChannel(e.target.value)} className="bg-[#0a0a14] border border-[#26263c] rounded-lg px-2 py-1 text-xs text-gray-200">
                        <option value="github">github</option>
                        <option value="instagram">instagram</option>
                        <option value="linkedin">linkedin</option>
                        <option value="x">x</option>
                        <option value="webhook">webhook</option>
                      </select>
                      <select value={editStatus} onChange={e => setEditStatus(e.target.value)} className="bg-[#0a0a14] border border-[#26263c] rounded-lg px-2 py-1 text-xs text-gray-200">
                        <option value="draft">Rascunho</option>
                        <option value="ready">Pronto</option>
                        <option value="published">Publicado</option>
                      </select>
                    </div>
                    <textarea value={editContent} onChange={e => setEditContent(e.target.value)} rows={4} className="w-full bg-[#0a0a14] border border-[#26263c] rounded-lg p-2.5 text-xs text-gray-200 outline-none" />
                    <div className="flex justify-end gap-2">
                      <button onClick={() => setEditingId(null)} className="text-xs bg-[#181826] text-gray-300 px-3 py-1 rounded-lg cursor-pointer">Cancelar</button>
                      <button onClick={() => handleSaveEdit(post.id)} className="text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-3.5 py-1 rounded-lg cursor-pointer">Salvar</button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-white">{post.title}</span>
                        <span className="text-[10px] bg-indigo-950 text-indigo-300 px-2 py-0.5 rounded font-mono">{post.channel}</span>
                        <button
                          onClick={() => handleCycleStatus(post)}
                          title="Clique para alternar status"
                          className={`text-[10px] px-2 py-0.5 rounded border font-mono cursor-pointer ${stInfo.cls}`}
                        >
                          {stInfo.label}
                        </button>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button onClick={() => openPublishModal(post)} className="text-[11px] bg-emerald-600/30 hover:bg-emerald-600/50 text-emerald-300 border border-emerald-700/50 px-2.5 py-1 rounded-lg font-semibold cursor-pointer">
                          🚀 Publicar
                        </button>
                        <button onClick={() => startEdit(post)} className="text-[11px] bg-[#161624] hover:bg-[#222236] text-gray-200 px-2.5 py-1 rounded-lg cursor-pointer">
                          ✏️ Editar
                        </button>
                        <button onClick={() => copyText(post.content, 'Texto do post copiado!')} className="text-[11px] bg-[#161624] text-gray-200 px-2.5 py-1 rounded-lg cursor-pointer">
                          📋
                        </button>
                        <button onClick={() => handleDeletePost(post.id)} className="text-[11px] bg-red-950/50 text-red-300 px-2 py-1 rounded-lg cursor-pointer">
                          ✕
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-gray-300 whitespace-pre-wrap">{post.content}</p>
                  </>
                )}
              </div>
            );
          })}
          {visiblePosts.length === 0 && <p className="text-xs text-gray-500">Nenhum post neste filtro para {activeProject}.</p>}
        </div>
      </div>

      {/* Modal de Publicação Real */}
      {publishingPost && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-md flex items-center justify-center p-6 z-50">
          <div className="bg-[#0b0b14] border border-[#27273c] rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#1e1e2e]">
              <h3 className="text-sm font-bold text-white truncate">🚀 Publicar — {publishingPost.title}</h3>
              <button onClick={() => setPublishingPost(null)} className="text-gray-400 hover:text-white cursor-pointer">✕</button>
            </div>

            <div className="flex gap-2">
              {[
                { id: 'github', label: 'GitHub Release' },
                { id: 'instagram', label: 'Instagram API' },
                { id: 'webhook', label: 'Webhook (Discord/Slack/n8n)' }
              ].map(t => (
                <button
                  key={t.id}
                  onClick={() => setPublishTarget(t.id as any)}
                  className={`flex-1 text-[11px] py-1.5 rounded-xl border font-bold cursor-pointer ${
                    publishTarget === t.id
                      ? 'bg-emerald-600 text-white border-emerald-500'
                      : 'bg-[#05050a] text-gray-400 border-[#222236]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {publishTarget === 'github' && (
              <div className="space-y-2.5 text-xs">
                <p className="text-[11px] text-gray-400">
                  Usa <code>GITHUB_TOKEN</code> do `.env` ({accountStatus.githubTokenConfigured ? '✔ configurado' : '⚠️ não configurado'}).
                </p>
                <input value={pubRepoSlug} onChange={e => setPubRepoSlug(e.target.value)} placeholder="owner/repo (ex: usuario/meu-app)" className="w-full bg-[#050508] border border-[#222236] rounded-xl px-3 py-2 font-mono text-white outline-none" />
                <input value={pubTagName} onChange={e => setPubTagName(e.target.value)} placeholder="Tag da release (ex: v1.0.0)" className="w-full bg-[#050508] border border-[#222236] rounded-xl px-3 py-2 font-mono text-white outline-none" />
              </div>
            )}

            {publishTarget === 'instagram' && (
              <div className="space-y-2.5 text-xs">
                <p className="text-[11px] text-gray-400">
                  Usa Instagram Graph API v21.0 ({accountStatus.igTokenConfigured ? '✔ token ok' : '⚠️ configure token + Account ID'}). A Meta exige URL HTTPS pública de imagem:
                </p>
                <input value={pubImageUrl} onChange={e => setPubImageUrl(e.target.value)} placeholder="https://.../capa.png (URL pública HTTPS)" className="w-full bg-[#050508] border border-[#222236] rounded-xl px-3 py-2 font-mono text-white outline-none" />
              </div>
            )}

            {publishTarget === 'webhook' && (
              <div className="space-y-2.5 text-xs">
                <p className="text-[11px] text-gray-400">
                  Envia JSON compatível com Discord, Slack, n8n e Make ({accountStatus.webhookConfigured ? '✔ MARKETING_WEBHOOK_URL salvo no .env' : 'informe a URL abaixo ou salve no .env'}).
                </p>
                <input value={pubWebhookUrl} onChange={e => setPubWebhookUrl(e.target.value)} placeholder="URL do Webhook (deixe vazio para usar MARKETING_WEBHOOK_URL do .env)" className="w-full bg-[#050508] border border-[#222236] rounded-xl px-3 py-2 font-mono text-white outline-none" />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setPublishingPost(null)} className="bg-[#181826] text-gray-300 text-xs px-4 py-2 rounded-xl cursor-pointer">
                Cancelar
              </button>
              <button
                onClick={handleRealPublish}
                disabled={isPublishing}
                className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold px-5 py-2 rounded-xl cursor-pointer"
              >
                {isPublishing ? 'Publicando...' : '🚀 Confirmar Publicação'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
