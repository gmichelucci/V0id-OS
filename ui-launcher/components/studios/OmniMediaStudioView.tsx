import React, { useState, useEffect, useRef, useCallback } from 'react';
import MarkdownRenderer from '../MarkdownRenderer';
import { useStudioChat } from '../../lib/useStudioChat';

interface GeneratedItem {
  name: string;
  url: string;
  kind: 'image' | 'audio' | 'video';
  size?: number;
  modified?: string;
  locked?: boolean;
  belongsToProject?: boolean;
}

interface ConsistencyProfile {
  enabled: boolean;
  seed: number | null;
  stylePrompt: string;
  referenceImage: string;
  voiceName: string;
  voiceRate: number;
}

interface TimelineScene {
  id: string;
  imageUrl: string;
  motion: 'zoom_in' | 'pan' | 'cinematic' | 'rotate';
  duration: number;
}

export default function OmniMediaStudioView({
  activeProject,
  projectId
}: {
  activeProject: string;
  projectId?: string;
}) {
  const projectSlug = (projectId || 'v0id').toLowerCase().trim();
  const [activeBench, setActiveBench] = useState<'vault' | 'image' | 'audio' | 'video'>('image');
  const [galleryScope, setGalleryScope] = useState<'all' | 'project'>('all');
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [generated, setGenerated] = useState<GeneratedItem[]>([]);
  const [vaultItems, setVaultItems] = useState<any[]>([]);
  const [voices, setVoices] = useState<string[]>([]);
  const [capabilities, setCapabilities] = useState({ blenderInstalled: false, ffmpegInstalled: false, windowsTtsAvailable: true });

  // Cofre de Consistência REAL (Seed + Style DNA + Ref Img2Img + Voz)
  const [consistency, setConsistency] = useState<ConsistencyProfile>({
    enabled: true,
    seed: null,
    stylePrompt: '',
    referenceImage: '',
    voiceName: '',
    voiceRate: 0
  });
  const [seedDraft, setSeedDraft] = useState('');
  const [isSavingConsistency, setIsSavingConsistency] = useState(false);

  // Imagem
  const [imagePrompt, setImagePrompt] = useState('');
  const [imageModel, setImageModel] = useState<'flux' | 'nano-banana-pro' | 'nano-banana'>('flux');
  const [aspectRatio, setAspectRatio] = useState<'1:1' | '16:9' | '9:16'>('1:1');
  const [uncensoredFlux, setUncensoredFlux] = useState(false);
  const [useConsistency, setUseConsistency] = useState(true);
  const [isGeneratingImg, setIsGeneratingImg] = useState(false);

  // Áudio
  const [audioPrompt, setAudioPrompt] = useState('');
  const [selectedVoice, setSelectedVoice] = useState('');
  const [voiceRate, setVoiceRate] = useState(0);
  const [isGeneratingAudio, setIsGeneratingAudio] = useState(false);

  // Vídeo & Timeline Multi-Cena
  const [videoMode, setVideoMode] = useState<'timeline' | 'quick'>('timeline');
  const [videoPrompt, setVideoPrompt] = useState('');
  const [videoMotion, setVideoMotion] = useState<'zoom_in' | 'pan' | 'cinematic' | 'rotate'>('zoom_in');
  const [videoDuration, setVideoDuration] = useState(5);
  const [videoSourceImage, setVideoSourceImage] = useState('');
  const [videoWithMusic, setVideoWithMusic] = useState(true);
  const [timelineScenes, setTimelineScenes] = useState<TimelineScene[]>([]);
  const [timelineAudioUrl, setTimelineAudioUrl] = useState('');
  const [isGeneratingVideo, setIsGeneratingVideo] = useState(false);

  // Chat lateral SSE
  const [inputVal, setInputVal] = useState('');
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3600);
  }, []);

  const loadLibrary = useCallback(async () => {
    try {
      const res = await fetch(`/api/omnimedia?projectId=${encodeURIComponent(projectSlug)}&scope=${galleryScope}`);
      const data = await res.json();
      if (data.success) {
        setGenerated(data.generated || []);
        setVaultItems(data.vault || []);
        if (Array.isArray(data.voices)) setVoices(data.voices);
        if (data.capabilities) setCapabilities(data.capabilities);
        if (data.consistency) {
          setConsistency(data.consistency);
          setSeedDraft(data.consistency.seed ? String(data.consistency.seed) : '');
          if (data.consistency.voiceName) setSelectedVoice(data.consistency.voiceName);
          if (typeof data.consistency.voiceRate === 'number') setVoiceRate(data.consistency.voiceRate);
        }
      }
    } catch {}
  }, [projectSlug, galleryScope]);

  useEffect(() => {
    loadLibrary();
  }, [loadLibrary]);

  // Sincroniza "Sem Censura" com regra global v0id_rules
  useEffect(() => {
    fetch('/api/system?action=rules')
      .then(r => r.json())
      .then(d => {
        if (d.success && d.rules) setUncensoredFlux(Boolean(d.rules.uncensoredMode));
      })
      .catch(() => {});
  }, []);

  const {
    messages,
    isThinking,
    liveSteps,
    pendingApproval,
    sendMessage,
    stop,
    respondApproval,
    markLastGold
  } = useStudioChat({
    projectId: projectSlug,
    sessionId: `omnimedia_${projectSlug}`,
    greetingSender: 'V0id OmniMedia Director',
    greeting: `Workstation conectada a **${activeProject}** (\`${projectSlug}\`). Configure o **Cofre de Consistência** (DNA visual, seed e imagem de referência), sintetize imagens/vozes e monte vídeos multi-cena no compositor FFmpeg.`,
    onTurnComplete: loadLibrary
  });

  useEffect(() => {
    if (chatScrollRef.current) chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
  }, [messages, isThinking, liveSteps, pendingApproval]);

  const handleSaveConsistency = async (override?: Partial<ConsistencyProfile>) => {
    setIsSavingConsistency(true);
    try {
      const payload: ConsistencyProfile = {
        ...consistency,
        seed: seedDraft.trim() ? Math.abs(Math.floor(Number(seedDraft))) || null : null,
        ...override
      };
      const res = await fetch('/api/omnimedia', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save_consistency', projectId: projectSlug, consistency: payload })
      });
      const data = await res.json();
      if (data.success) {
        setConsistency(data.consistency);
        setSeedDraft(data.consistency.seed ? String(data.consistency.seed) : '');
        showToast(data.message || 'Cofre de Consistência atualizado!');
      } else {
        showToast(`Erro: ${data.error}`);
      }
    } catch (e: any) {
      showToast(`Erro: ${e.message}`);
    } finally {
      setIsSavingConsistency(false);
    }
  };

  const handleToggleLock = async (lockKey: string) => {
    try {
      const res = await fetch('/api/omnimedia', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'toggle_lock', projectId: projectSlug, lockKey })
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.locked ? `🔒 Protegido no cofre: ${lockKey}` : `Destravado: ${lockKey}`);
        loadLibrary();
      }
    } catch {}
  };

  const handleDeleteAsset = async (filename: string) => {
    if (!confirm(`Excluir permanentemente "${filename}" do disco?`)) return;
    try {
      const res = await fetch('/api/omnimedia', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete_asset', projectId: projectSlug, filename })
      });
      const data = await res.json();
      showToast(data.success ? data.message : `⚠️ ${data.error}`);
      if (data.success) {
        const deletedUrl = `/generated/${filename}`;
        setTimelineScenes(prev => prev.filter(s => s.imageUrl !== deletedUrl));
        setVideoSourceImage(prev => (prev === deletedUrl ? '' : prev));
        setTimelineAudioUrl(prev => (prev === deletedUrl ? '' : prev));
        loadLibrary();
      }
    } catch (e: any) {
      showToast(`Erro: ${e.message}`);
    }
  };

  const handleGenerateImage = async () => {
    if (!imagePrompt.trim() || isGeneratingImg) return;
    setIsGeneratingImg(true);
    try {
      const res = await fetch('/api/omnimedia', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'generate_image',
          prompt: imagePrompt.trim(),
          engine: imageModel,
          aspectRatio,
          uncensored: uncensoredFlux,
          useConsistency,
          projectId: projectSlug
        })
      });
      const data = await res.json();
      if (data.success) {
        setImagePrompt('');
        showToast(data.message || 'Imagem gerada!');
        await loadLibrary();
      } else {
        showToast(`Erro: ${data.error}`);
      }
    } catch (e: any) {
      showToast(`Erro: ${e.message}`);
    } finally {
      setIsGeneratingImg(false);
    }
  };

  const handleGenerateAudio = async () => {
    if (!audioPrompt.trim() || isGeneratingAudio) return;
    setIsGeneratingAudio(true);
    try {
      const res = await fetch('/api/omnimedia', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'generate_audio',
          prompt: audioPrompt.trim(),
          voiceName: selectedVoice,
          voiceRate,
          useConsistency,
          projectId: projectSlug
        })
      });
      const data = await res.json();
      if (data.success) {
        setAudioPrompt('');
        showToast(data.message || 'Áudio .wav sintetizado!');
        await loadLibrary();
      } else {
        showToast(`Erro: ${data.error}`);
      }
    } catch (e: any) {
      showToast(`Erro: ${e.message}`);
    } finally {
      setIsGeneratingAudio(false);
    }
  };

  const handleGenerateVideo = async () => {
    if (isGeneratingVideo) return;
    setIsGeneratingVideo(true);
    try {
      const payload = videoMode === 'timeline'
        ? {
            action: 'compose_timeline',
            scenes: timelineScenes.map(s => ({ imageUrl: s.imageUrl, motion: s.motion, duration: s.duration })),
            audioUrl: timelineAudioUrl || undefined,
            aspectRatio,
            projectId: projectSlug
          }
        : {
            action: 'generate_video',
            prompt: videoPrompt.trim() || 'Cinematic scene animation',
            motion: videoMotion,
            duration: videoDuration,
            aspectRatio,
            withMusic: videoWithMusic,
            imagePath: videoSourceImage || undefined,
            useConsistency,
            projectId: projectSlug
          };

      const res = await fetch('/api/omnimedia', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message || 'Vídeo MP4 renderizado!');
        await loadLibrary();
      } else {
        showToast(`Erro: ${data.error}`);
      }
    } catch (e: any) {
      showToast(`Erro: ${e.message}`);
    } finally {
      setIsGeneratingVideo(false);
    }
  };

  const handleBlender = async (actionType: 'open' | 'run_pipeline') => {
    try {
      const res = await fetch('/api/game?action=blender_action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actionType, projectId: projectSlug })
      });
      const data = await res.json();
      showToast(data.success ? (data.message || 'Blender concluído!') : `Blender: ${data.error}`);
    } catch (e: any) {
      showToast(`Erro Blender: ${e.message}`);
    }
  };

  const addImageToTimeline = (url: string) => {
    if (timelineScenes.length >= 8) {
      showToast('Máximo de 8 cenas na timeline.');
      return;
    }
    setTimelineScenes(prev => [...prev, { id: `sc_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`, imageUrl: url, motion: 'zoom_in', duration: 4 }]);
    showToast('Cena adicionada à Timeline de Vídeo!');
  };

  const moveScene = (idx: number, delta: -1 | 1) => {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= timelineScenes.length) return;
    setTimelineScenes(prev => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const handleSendMessage = async () => {
    if (!inputVal.trim() || isThinking) return;
    const text = inputVal.trim();
    setInputVal('');
    await sendMessage(text, { uncensoredMode: uncensoredFlux });
  };

  const handleCopyCode = (code: string) => {
    navigator.clipboard?.writeText(code).catch(() => {});
    showToast('Copiado!');
  };

  const images = generated.filter(g => g.kind === 'image');
  const audios = generated.filter(g => g.kind === 'audio');
  const videos = generated.filter(g => g.kind === 'video');

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[#030306]">
      {toastMsg && (
        <div className="fixed top-4 right-4 z-50 bg-amber-600 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-2xl border border-amber-400/40 animate-fade-in">
          {toastMsg}
        </div>
      )}

      {/* Top Bar */}
      <div className="min-h-[3.5rem] border-b border-[#1c1c2a] px-5 py-2 flex flex-wrap items-center justify-between gap-2 bg-[#07070e] flex-shrink-0">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="text-xl">🎬</span>
          <h2 className="text-sm font-extrabold text-white">OmniMedia Studio</h2>
          <span className="text-[10px] bg-amber-950 text-amber-300 border border-amber-800 px-2 py-0.5 rounded font-mono font-bold">
            {activeProject}
          </span>
          <div className="bg-[#10101c] p-0.5 rounded-lg border border-[#222236] flex text-[10px] font-mono">
            <button
              type="button"
              onClick={() => setGalleryScope('project')}
              className={`px-2 py-0.5 rounded cursor-pointer ${galleryScope === 'project' ? 'bg-amber-600 text-white' : 'text-gray-400 hover:text-white'}`}
            >
              Só Projeto
            </button>
            <button
              type="button"
              onClick={() => setGalleryScope('all')}
              className={`px-2 py-0.5 rounded cursor-pointer ${galleryScope === 'all' ? 'bg-amber-600 text-white' : 'text-gray-400 hover:text-white'}`}
            >
              Todos
            </button>
          </div>
          {consistency.enabled && (consistency.stylePrompt || consistency.seed || consistency.referenceImage) && (
            <span className="text-[10px] bg-emerald-950 text-emerald-300 border border-emerald-700 px-2 py-0.5 rounded-full font-mono">
              🔒 DNA Ativo
            </span>
          )}
        </div>

        <div className="bg-[#10101c] p-1 rounded-xl border border-[#222236] flex gap-1 flex-wrap">
          {[
            { id: 'vault', label: `🔒 Cofre & DNA (${vaultItems.length + generated.length})` },
            { id: 'image', label: `🎨 Imagem & 3D (${images.length})` },
            { id: 'audio', label: `🎙️ Áudio .WAV (${audios.length})` },
            { id: 'video', label: `🎞️ Timeline MP4 (${videos.length})` }
          ].map(bench => (
            <button
              key={bench.id}
              type="button"
              onClick={() => setActiveBench(bench.id as any)}
              className={`text-xs px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer ${
                activeBench === bench.id ? 'bg-amber-600 text-white' : 'text-gray-400 hover:text-white'
              }`}
            >
              {bench.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 flex overflow-hidden min-h-0">
        {/* Bancada Principal */}
        <div className="flex-1 flex flex-col p-5 overflow-y-auto bg-[#040409] space-y-5 min-w-0">
          {activeBench === 'vault' && (
            <div className="space-y-5">
              {/* Perfil Real do Cofre de Consistência */}
              <div className="bg-[#0b0b14] border border-emerald-500/30 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-white">🧬 Cofre de Consistência Real ({activeProject})</h3>
                    <p className="text-[11px] text-gray-400">
                      DNA Visual, Seed e Imagem de Referência são injetados de verdade em todas as gerações deste projeto.
                    </p>
                  </div>
                  <label className="flex items-center gap-1.5 text-xs text-emerald-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consistency.enabled}
                      onChange={e => setConsistency(prev => ({ ...prev, enabled: e.target.checked }))}
                      className="accent-emerald-500"
                    />
                    <span>Ativar Consistência</span>
                  </label>
                </div>

                <div>
                  <label className="text-[11px] text-gray-400 block mb-1">DNA de Estilo / Personagem (prefixo aplicado ao prompt):</label>
                  <textarea
                    rows={2}
                    value={consistency.stylePrompt}
                    onChange={e => setConsistency(prev => ({ ...prev, stylePrompt: e.target.value }))}
                    placeholder="Ex: cyberpunk space captain with amber visor, dark sci-fi lighting, ultra detailed concept art"
                    className="w-full bg-[#06060c] border border-[#202034] rounded-xl p-2.5 text-xs text-gray-100 outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
                  <div>
                    <label className="text-[11px] text-gray-400 block mb-1">Seed Travada (opcional):</label>
                    <div className="flex gap-1">
                      <input
                        type="number"
                        value={seedDraft}
                        onChange={e => setSeedDraft(e.target.value)}
                        placeholder="Aleatória"
                        className="flex-1 bg-[#06060c] border border-[#202034] rounded-lg px-2.5 py-1.5 text-gray-100 font-mono outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setSeedDraft(String(Math.floor(100000 + Math.random() * 899999)))}
                        className="px-2 py-1 rounded-lg bg-[#161626] hover:bg-[#222238] text-amber-300 cursor-pointer"
                        title="Gerar seed fixa"
                      >
                        🎲
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="text-[11px] text-gray-400 block mb-1">Imagem de Referência (Img2Img):</label>
                    <select
                      value={consistency.referenceImage}
                      onChange={e => setConsistency(prev => ({ ...prev, referenceImage: e.target.value }))}
                      className="w-full bg-[#06060c] border border-[#202034] rounded-lg px-2.5 py-1.5 text-gray-200 font-mono"
                    >
                      <option value="">Nenhuma referência fixa</option>
                      {images.map(img => <option key={img.name} value={img.url}>{img.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] text-gray-400 block mb-1">Voz Padrão do Projeto:</label>
                    <select
                      value={consistency.voiceName}
                      onChange={e => setConsistency(prev => ({ ...prev, voiceName: e.target.value }))}
                      className="w-full bg-[#06060c] border border-[#202034] rounded-lg px-2.5 py-1.5 text-gray-200 font-mono"
                    >
                      <option value="">Padrão do Windows</option>
                      {voices.map(v => <option key={v} value={v}>{v}</option>)}
                    </select>
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={isSavingConsistency}
                    onClick={() => handleSaveConsistency()}
                    className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-xs px-4 py-2 rounded-xl cursor-pointer"
                  >
                    💾 {isSavingConsistency ? 'Salvando...' : 'Salvar Cofre de Consistência'}
                  </button>
                </div>
              </div>

              {/* Ativos Protegidos */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-white">📁 Biblioteca & Trava Anti-Exclusão</h3>
                  <button type="button" onClick={loadLibrary} className="text-xs text-amber-400 hover:text-amber-300 cursor-pointer">↻ Atualizar</button>
                </div>
                {vaultItems.length === 0 && generated.length === 0 ? (
                  <p className="text-xs text-gray-500">Nenhum arquivo no cofre ou gerado ainda.</p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {generated.map(item => (
                      <div key={item.name} className="bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-3 flex flex-col gap-2">
                        {item.kind === 'image' && <img src={item.url} alt={item.name} className="w-full h-32 object-cover rounded-xl bg-black" />}
                        {item.kind === 'video' && <video src={item.url} controls className="w-full h-32 object-cover rounded-xl bg-black" />}
                        {item.kind === 'audio' && <audio src={item.url} controls className="w-full mt-2" />}
                        <div className="flex items-center justify-between gap-1.5 text-[11px]">
                          <span className="font-mono text-gray-300 truncate">{item.name}</span>
                          <div className="flex items-center gap-1 shrink-0">
                            {item.kind === 'image' && (
                              <button
                                type="button"
                                onClick={() => handleSaveConsistency({ referenceImage: item.url })}
                                title="Usar como imagem de referência Img2Img"
                                className={`text-[10px] px-1.5 py-0.5 rounded border cursor-pointer ${
                                  consistency.referenceImage === item.url ? 'bg-indigo-950 text-indigo-300 border-indigo-500' : 'bg-[#151524] text-gray-400 border-[#252538]'
                                }`}
                              >
                                📌
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleToggleLock(item.name)}
                              className={`text-[10px] px-2 py-0.5 rounded border cursor-pointer ${
                                item.locked ? 'bg-emerald-950 text-emerald-300 border-emerald-700' : 'bg-[#151524] text-gray-400 border-[#252538]'
                              }`}
                            >
                              {item.locked ? '🔒' : 'Travar'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteAsset(item.name)}
                              disabled={item.locked}
                              title={item.locked ? 'Destrave antes de excluir' : 'Excluir arquivo'}
                              className="text-[10px] px-1.5 py-0.5 rounded bg-[#151524] hover:bg-rose-950/60 disabled:opacity-30 text-gray-400 hover:text-rose-300 cursor-pointer"
                            >
                              🗑️
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                    {vaultItems.map(v => (
                      <div key={v.relPath} className="bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-3 flex items-center justify-between text-xs">
                        <span className="font-mono text-gray-300 truncate">📁 {v.relPath}</span>
                        <button
                          type="button"
                          onClick={() => handleToggleLock(v.relPath)}
                          className={`text-[10px] px-2 py-0.5 rounded border cursor-pointer shrink-0 ${
                            v.locked ? 'bg-emerald-950 text-emerald-300 border-emerald-700' : 'bg-[#151524] text-gray-400 border-[#252538]'
                          }`}
                        >
                          {v.locked ? '🔒' : 'Travar'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeBench === 'image' && (
            <div className="space-y-5">
              <div className="bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-white">🎨 Síntese Real de Imagem (FLUX.1 / Google Nano Banana)</h3>
                  {useConsistency && consistency.enabled && (consistency.stylePrompt || consistency.seed || consistency.referenceImage) && (
                    <span className="text-[10px] font-mono text-emerald-300 bg-emerald-950/60 border border-emerald-700/50 px-2 py-0.5 rounded">
                      🔒 Cofre ativo{consistency.seed ? ` • Seed ${consistency.seed}` : ''}{consistency.referenceImage ? ' • Img2Img' : ''}
                    </span>
                  )}
                </div>
                <textarea
                  value={imagePrompt}
                  onChange={e => setImagePrompt(e.target.value)}
                  placeholder="Descreva a cena ou personagem (em inglês para maior fidelidade)..."
                  rows={3}
                  className="w-full bg-[#06060c] border border-[#202034] rounded-xl p-3 text-xs text-gray-100 outline-none focus:border-amber-500"
                />
                <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <select value={imageModel} onChange={e => setImageModel(e.target.value as any)} className="bg-[#06060c] border border-[#202034] rounded-lg px-2.5 py-1.5 text-amber-300">
                      <option value="flux">⚡ FLUX.1 (Pollinations Cloud)</option>
                      <option value="nano-banana-pro">🍌 Google Nano Banana Pro</option>
                      <option value="nano-banana">🍌 Google Nano Banana</option>
                    </select>
                    <select value={aspectRatio} onChange={e => setAspectRatio(e.target.value as any)} className="bg-[#06060c] border border-[#202034] rounded-lg px-2.5 py-1.5 text-gray-200 font-mono">
                      <option value="1:1">1:1</option>
                      <option value="16:9">16:9</option>
                      <option value="9:16">9:16</option>
                    </select>
                    <label className="flex items-center gap-1.5 cursor-pointer text-gray-300">
                      <input type="checkbox" checked={useConsistency} onChange={e => setUseConsistency(e.target.checked)} className="accent-emerald-500" />
                      <span>Usar Cofre</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer text-gray-300">
                      <input type="checkbox" checked={uncensoredFlux} onChange={e => setUncensoredFlux(e.target.checked)} className="accent-amber-500" />
                      <span>Sem Censura</span>
                    </label>
                  </div>
                  <button type="button" onClick={handleGenerateImage} disabled={isGeneratingImg} className="bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-bold px-5 py-2 rounded-xl cursor-pointer">
                    {isGeneratingImg ? '⏳ Sintetizando...' : '✨ Gerar Imagem'}
                  </button>
                </div>
              </div>

              {/* Blender 3D Real */}
              <div className="bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-xs font-bold text-white">🧊 Blender 3D Suite </span>
                  <span className={`text-[10px] px-2 py-0.5 rounded font-mono ml-2 ${capabilities.blenderInstalled ? 'bg-emerald-950 text-emerald-300' : 'bg-gray-900 text-gray-400'}`}>
                    {capabilities.blenderInstalled ? 'Detectado no Windows' : 'Não detectado'}
                  </span>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => handleBlender('open')} className="bg-amber-600/30 hover:bg-amber-600/50 text-amber-300 border border-amber-500/40 text-xs font-bold px-3 py-1.5 rounded-xl cursor-pointer">
                    🎨 Abrir Blender
                  </button>
                  <button type="button" onClick={() => handleBlender('run_pipeline')} className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold px-3 py-1.5 rounded-xl cursor-pointer">
                    ⚡ Exportar .GLB
                  </button>
                </div>
              </div>

              {/* Galeria Real */}
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                {images.map(img => (
                  <div key={img.name} className="bg-[#090912] border border-[#1a1a26] rounded-xl overflow-hidden flex flex-col">
                    <img src={img.url} alt={img.name} className="w-full h-44 object-cover bg-black" loading="lazy" />
                    <div className="p-2 flex items-center justify-between gap-1 text-[10px] font-mono">
                      <span className="truncate text-gray-300">{img.name}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => addImageToTimeline(img.url)}
                          title="Enviar imagem para a Timeline de Vídeo"
                          className="px-1.5 py-0.5 rounded bg-purple-950/60 hover:bg-purple-800/60 text-purple-300 cursor-pointer"
                        >
                          ➕ Cena
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveConsistency({ referenceImage: img.url })}
                          title="Definir como referência Img2Img no Cofre"
                          className={`px-1.5 py-0.5 rounded cursor-pointer ${
                            consistency.referenceImage === img.url ? 'bg-indigo-700 text-white' : 'bg-[#161624] text-gray-300 hover:text-white'
                          }`}
                        >
                          📌
                        </button>
                        <a href={img.url} target="_blank" rel="noopener noreferrer" className="text-amber-400 px-1">↗</a>
                        <button
                          type="button"
                          onClick={() => handleDeleteAsset(img.name)}
                          title={img.locked ? 'Travado no Cofre (destrave na aba Cofre antes de excluir)' : 'Excluir imagem permanentemente'}
                          className={`px-1.5 py-0.5 rounded cursor-pointer ${
                            img.locked
                              ? 'bg-[#141420] text-gray-600'
                              : 'bg-rose-950/50 hover:bg-rose-800/70 text-rose-300'
                          }`}
                        >
                          🗑️
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeBench === 'audio' && (
            <div className="space-y-5">
              <div className="bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-4 space-y-3">
                <h3 className="text-sm font-bold text-white">🎙️ Síntese de Voz Offline (.WAV via Windows SAPI)</h3>
                <textarea
                  value={audioPrompt}
                  onChange={e => setAudioPrompt(e.target.value)}
                  placeholder="Digite o roteiro / narração para gerar o arquivo .wav e usar na Timeline de vídeo..."
                  rows={3}
                  className="w-full bg-[#06060c] border border-[#202034] rounded-xl p-3 text-xs text-gray-100 outline-none focus:border-amber-500"
                />
                <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <select
                      value={selectedVoice}
                      onChange={e => setSelectedVoice(e.target.value)}
                      className="bg-[#06060c] border border-[#202034] rounded-lg px-2.5 py-1.5 text-amber-300 font-mono max-w-[260px]"
                    >
                      <option value="">Voz padrão do Windows</option>
                      {voices.map(v => <option key={v} value={v}>{v}</option>)}
                    </select>
                    <label className="flex items-center gap-2 text-gray-300">
                      <span>Velocidade ({voiceRate > 0 ? `+${voiceRate}` : voiceRate}):</span>
                      <input type="range" min={-5} max={5} step={1} value={voiceRate} onChange={e => setVoiceRate(Number(e.target.value))} className="w-24 accent-amber-500" />
                    </label>
                  </div>
                  <button type="button" onClick={handleGenerateAudio} disabled={isGeneratingAudio} className="bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-bold text-xs px-5 py-2 rounded-xl cursor-pointer">
                    {isGeneratingAudio ? '⏳ Sintetizando .WAV...' : '🔊 Gerar Narração .WAV'}
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                {audios.map(a => (
                  <div key={a.name} className="bg-[#090912] border border-[#1a1a26] p-3 rounded-xl space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs font-mono">
                      <span className="text-emerald-300 truncate">🔊 {a.name}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setTimelineAudioUrl(a.url);
                            setActiveBench('video');
                            setVideoMode('timeline');
                            showToast(`Narração "${a.name}" selecionada na Timeline!`);
                          }}
                          className="text-[11px] px-2 py-0.5 rounded bg-purple-950/60 hover:bg-purple-800/60 text-purple-300 cursor-pointer"
                        >
                          🎞️ Usar na Timeline
                        </button>
                        <a href={a.url} download className="text-amber-400 text-[11px]">Baixar .wav</a>
                        <button
                          type="button"
                          onClick={() => handleDeleteAsset(a.name)}
                          title={a.locked ? 'Travado no Cofre' : 'Excluir áudio permanentemente'}
                          className="text-[11px] px-1.5 py-0.5 rounded bg-rose-950/50 hover:bg-rose-800/70 text-rose-300 cursor-pointer"
                        >
                          🗑️
                        </button>
                      </div>
                    </div>
                    <audio src={a.url} controls className="w-full h-8" />
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeBench === 'video' && (
            <div className="space-y-5">
              <div className="bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-white">🎞️ Compositor de Vídeo MP4 (FFmpeg)</h3>
                    <span className={`text-[10px] font-mono px-2 py-0.5 rounded ${capabilities.ffmpegInstalled ? 'bg-emerald-950 text-emerald-300' : 'bg-rose-950 text-rose-300'}`}>
                      {capabilities.ffmpegInstalled ? 'FFmpeg Pronto' : 'FFmpeg ausente'}
                    </span>
                  </div>
                  <div className="bg-[#06060c] p-0.5 rounded-lg border border-[#202034] flex text-[11px]">
                    <button
                      type="button"
                      onClick={() => setVideoMode('timeline')}
                      className={`px-2.5 py-1 rounded font-semibold cursor-pointer ${videoMode === 'timeline' ? 'bg-purple-600 text-white' : 'text-gray-400'}`}
                    >
                      🎬 Timeline Multi-Cena ({timelineScenes.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setVideoMode('quick')}
                      className={`px-2.5 py-1 rounded font-semibold cursor-pointer ${videoMode === 'quick' ? 'bg-purple-600 text-white' : 'text-gray-400'}`}
                    >
                      ⚡ Cena Única
                    </button>
                  </div>
                </div>

                {videoMode === 'timeline' ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <select
                        value=""
                        onChange={e => { if (e.target.value) addImageToTimeline(e.target.value); }}
                        className="flex-1 bg-[#06060c] border border-[#202034] rounded-lg px-2.5 py-1.5 text-gray-200 font-mono"
                      >
                        <option value="">+ Adicionar imagem da galeria à timeline...</option>
                        {images.map(img => <option key={img.name} value={img.url}>{img.name}</option>)}
                      </select>
                      <select
                        value={timelineAudioUrl}
                        onChange={e => setTimelineAudioUrl(e.target.value)}
                        className="bg-[#06060c] border border-[#202034] rounded-lg px-2.5 py-1.5 text-emerald-300 font-mono"
                      >
                        <option value="">Sem áudio / mudo</option>
                        {audios.map(a => <option key={a.name} value={a.url}>🎙️ {a.name}</option>)}
                      </select>
                      <select value={aspectRatio} onChange={e => setAspectRatio(e.target.value as any)} className="bg-[#06060c] border border-[#202034] rounded-lg px-2.5 py-1.5 text-gray-200 font-mono">
                        <option value="16:9">16:9 (1280x720)</option>
                        <option value="9:16">9:16 (720x1280)</option>
                        <option value="1:1">1:1 (1024x1024)</option>
                      </select>
                    </div>

                    {timelineScenes.length === 0 ? (
                      <div className="border border-dashed border-[#24243c] rounded-xl p-4 text-center text-xs text-gray-500">
                        Nenhuma cena na timeline ainda. Selecione imagens acima ou clique em <b>➕ Cena</b> na aba Imagem.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {timelineScenes.map((sc, idx) => (
                          <div key={sc.id} className="bg-[#06060c] border border-[#1d1d30] rounded-xl p-2 flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-mono text-purple-400 font-bold w-6 text-center">#{idx + 1}</span>
                            <img src={sc.imageUrl} alt="" className="w-12 h-9 object-cover rounded bg-black shrink-0" />
                            <span className="font-mono text-[11px] text-gray-300 truncate flex-1 min-w-[100px]">{sc.imageUrl.split('/').pop()}</span>
                            <select
                              value={sc.motion}
                              onChange={e => setTimelineScenes(prev => prev.map(x => x.id === sc.id ? { ...x, motion: e.target.value as any } : x))}
                              className="bg-[#0d0d18] border border-[#222238] rounded px-2 py-1 text-[11px] text-amber-300"
                            >
                              <option value="zoom_in">Zoom In</option>
                              <option value="cinematic">Cinematográfico</option>
                              <option value="pan">Pan</option>
                              <option value="rotate">Rotação</option>
                            </select>
                            <label className="flex items-center gap-1 text-[11px] text-gray-400">
                              <input
                                type="number"
                                min={2}
                                max={12}
                                value={sc.duration}
                                onChange={e => setTimelineScenes(prev => prev.map(x => x.id === sc.id ? { ...x, duration: Number(e.target.value) } : x))}
                                className="w-12 bg-[#0d0d18] border border-[#222238] rounded px-1.5 py-0.5 text-gray-200 font-mono"
                              />
                              <span>s</span>
                            </label>
                            <div className="flex items-center gap-1">
                              <button type="button" onClick={() => moveScene(idx, -1)} className="px-1.5 py-0.5 rounded bg-[#141424] text-gray-300 cursor-pointer">↑</button>
                              <button type="button" onClick={() => moveScene(idx, 1)} className="px-1.5 py-0.5 rounded bg-[#141424] text-gray-300 cursor-pointer">↓</button>
                              <button type="button" onClick={() => setTimelineScenes(prev => prev.filter(x => x.id !== sc.id))} className="px-1.5 py-0.5 rounded bg-[#141424] hover:text-rose-400 text-gray-400 cursor-pointer">✕</button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[11px] text-gray-400 font-mono">
                        Duração total: {timelineScenes.reduce((acc, s) => acc + (Number(s.duration) || 4), 0)}s
                      </span>
                      <button
                        type="button"
                        onClick={handleGenerateVideo}
                        disabled={isGeneratingVideo || timelineScenes.length === 0 || !capabilities.ffmpegInstalled}
                        className="bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white font-bold text-xs px-5 py-2 rounded-xl cursor-pointer"
                      >
                        {isGeneratingVideo ? '⏳ Compondo MP4...' : '🎬 Compor Timeline MP4'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <input
                      value={videoPrompt}
                      onChange={e => setVideoPrompt(e.target.value)}
                      placeholder="Prompt (usado se nenhuma imagem base for selecionada)..."
                      className="w-full bg-[#06060c] border border-[#202034] rounded-xl px-3 py-2 text-xs text-gray-100 outline-none"
                    />
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-xs">
                      <select value={videoSourceImage} onChange={e => setVideoSourceImage(e.target.value)} className="bg-[#06060c] border border-[#202034] rounded-lg px-2.5 py-1.5 text-gray-200 font-mono">
                        <option value="">Usar imagem do Cofre / mais recente</option>
                        {images.map(img => <option key={img.name} value={img.url}>{img.name}</option>)}
                      </select>
                      <select value={videoMotion} onChange={e => setVideoMotion(e.target.value as any)} className="bg-[#06060c] border border-[#202034] rounded-lg px-2.5 py-1.5 text-amber-300">
                        <option value="zoom_in">Zoom In Cinematográfico</option>
                        <option value="cinematic">Deriva Cinematográfica</option>
                        <option value="rotate">Rotação Orbital</option>
                        <option value="pan">Pan Horizontal</option>
                      </select>
                      <input type="number" min={2} max={15} value={videoDuration} onChange={e => setVideoDuration(Number(e.target.value))} className="bg-[#06060c] border border-[#202034] rounded-lg px-2.5 py-1.5 text-gray-200 font-mono" />
                    </div>
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-1.5 text-xs text-gray-300 cursor-pointer">
                        <input type="checkbox" checked={videoWithMusic} onChange={e => setVideoWithMusic(e.target.checked)} className="accent-purple-500" />
                        <span>Incluir tom ambiente sintético (lavfi)</span>
                      </label>
                      <button type="button" onClick={handleGenerateVideo} disabled={isGeneratingVideo} className="bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-bold text-xs px-5 py-2 rounded-xl cursor-pointer">
                        {isGeneratingVideo ? '⏳ Renderizando MP4...' : '🚀 Renderizar Cena MP4'}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {videos.map(v => (
                  <div key={v.name} className="bg-[#090912] border border-[#1a1a26] rounded-xl overflow-hidden">
                    <video src={v.url} controls className="w-full max-h-64 bg-black" />
                    <div className="p-2 flex items-center justify-between gap-2 text-[11px] font-mono">
                      <span className="truncate text-cyan-300">{v.name}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <a href={v.url} download className="text-amber-400">Baixar .mp4</a>
                        <button
                          type="button"
                          onClick={() => handleDeleteAsset(v.name)}
                          title={v.locked ? 'Travado no Cofre' : 'Excluir vídeo permanentemente'}
                          className="px-1.5 py-0.5 rounded bg-rose-950/50 hover:bg-rose-800/70 text-rose-300 cursor-pointer"
                        >
                          🗑️
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Diretor Multimodal (SSE Streaming + Approval Gate + Histórico) */}
        <div className="w-80 lg:w-96 border-l border-[#181824] bg-[#07070e] flex flex-col overflow-hidden flex-shrink-0">
          <div className="p-3 border-b border-[#181824] flex items-center justify-between bg-[#0a0a14]">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-amber-300">🎬 Diretor Multimodal</span>
              <span className="text-[9px] text-emerald-400 bg-emerald-950/60 border border-emerald-800/50 px-1.5 py-0.5 rounded font-mono">SSE</span>
            </div>
            <button
              type="button"
              onClick={async () => {
                const ok = await markLastGold();
                showToast(ok ? '⭐ Marcado como [APPROVED_GOLD]!' : 'Nenhuma resposta salva para marcar.');
              }}
              className="text-[10px] px-1.5 py-0.5 rounded bg-[#141424] hover:bg-amber-950/60 text-amber-300 cursor-pointer"
              title="Aprovar última resposta como GOLD"
            >
              ⭐
            </button>
          </div>

          <div ref={chatScrollRef} className="flex-1 overflow-y-auto p-3 space-y-3">
            {messages.map((m, idx) => (
              <div key={idx} className={`flex flex-col ${m.sender === 'Você' ? 'items-end' : 'items-start'}`}>
                <div className="flex items-center gap-1.5 mb-0.5">
                  <span className="text-[9px] text-gray-500">{m.sender}</span>
                  {m.isGold && <span className="text-[9px] text-amber-400 font-bold">★ GOLD</span>}
                </div>
                <div className={`p-2.5 rounded-xl text-xs max-w-full overflow-x-auto ${m.sender === 'Você' ? 'bg-amber-600 text-white' : 'bg-[#10101c] border border-[#1e1e30] text-gray-200'}`}>
                  {m.sender === 'Você' ? (
                    <span className="whitespace-pre-wrap">{m.text}</span>
                  ) : (
                    <MarkdownRenderer content={m.text || (isThinking ? '...' : '')} onCopyCode={handleCopyCode} />
                  )}
                </div>
              </div>
            ))}

            {isThinking && liveSteps.length > 0 && (
              <div className="space-y-1 bg-[#0b0b16] border border-[#1d1d30] rounded-lg p-2">
                {liveSteps.slice(-5).map((s, i) => (
                  <div key={i} className="flex items-center gap-1 text-[10px] font-mono text-gray-300 truncate">
                    <span>{s.status === 'running' ? '⚙️' : s.status === 'error' ? '❌' : '✅'}</span>
                    <span className="text-amber-300">{s.tool}</span>
                  </div>
                ))}
              </div>
            )}

            {pendingApproval && (
              <div className="p-2.5 rounded-xl bg-amber-950/50 border border-amber-500/50 space-y-1.5">
                <div className="text-[10px] font-bold text-amber-300">⚠️ Autorizar comando ({pendingApproval.tool})</div>
                <pre className="text-[10px] font-mono bg-black/50 text-amber-200 p-1.5 rounded overflow-x-auto">{pendingApproval.command}</pre>
                <div className="flex gap-1.5">
                  <button type="button" onClick={() => respondApproval(pendingApproval.approvalId, true)} className="flex-1 py-1 rounded bg-emerald-600 text-white text-[10px] font-bold cursor-pointer">Autorizar</button>
                  <button type="button" onClick={() => respondApproval(pendingApproval.approvalId, false)} className="flex-1 py-1 rounded bg-rose-700 text-white text-[10px] font-bold cursor-pointer">Recusar</button>
                </div>
              </div>
            )}

            {isThinking && liveSteps.length === 0 && !pendingApproval && (
              <div className="text-[10px] text-amber-400 animate-pulse">Processando...</div>
            )}
          </div>

          <div className="p-2.5 border-t border-[#181824] bg-[#080812]">
            <div className="flex gap-2 bg-[#10101a] border border-[#222234] rounded-xl px-2.5 py-1.5">
              <input
                value={inputVal}
                onChange={e => setInputVal(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleSendMessage()}
                placeholder="Peça imagens, roteiros ou vídeos..."
                className="flex-1 bg-transparent text-xs text-gray-100 outline-none"
              />
              {isThinking ? (
                <button type="button" onClick={stop} className="bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold px-2.5 py-1 rounded-lg cursor-pointer">⏹</button>
              ) : (
                <button type="button" onClick={handleSendMessage} className="bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold px-2.5 py-1 rounded-lg cursor-pointer">↵</button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
