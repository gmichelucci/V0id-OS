import React, { useState, useEffect } from 'react';
import MarkdownRenderer from '../MarkdownRenderer';

interface GeneratedItem {
  name: string;
  url: string;
  kind: 'image' | 'audio' | 'video';
  size?: number;
  modified?: string;
  locked?: boolean;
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
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [generated, setGenerated] = useState<GeneratedItem[]>([]);
  const [vaultItems, setVaultItems] = useState<any[]>([]);
  const [capabilities, setCapabilities] = useState({ blenderInstalled: false, ffmpegInstalled: false, windowsTtsAvailable: true });

  // Imagem
  const [imagePrompt, setImagePrompt] = useState('');
  const [imageModel, setImageModel] = useState<'flux' | 'nano-banana-pro' | 'nano-banana'>('flux');
  const [aspectRatio, setAspectRatio] = useState<'1:1' | '16:9' | '9:16'>('1:1');
  const [uncensoredFlux, setUncensoredFlux] = useState(false);
  const [isGeneratingImg, setIsGeneratingImg] = useState(false);

  // Áudio
  const [audioPrompt, setAudioPrompt] = useState('');
  const [isGeneratingAudio, setIsGeneratingAudio] = useState(false);

  // Vídeo
  const [videoPrompt, setVideoPrompt] = useState('');
  const [videoMotion, setVideoMotion] = useState('zoom_in');
  const [videoDuration, setVideoDuration] = useState(5);
  const [videoSourceImage, setVideoSourceImage] = useState('');
  const [isGeneratingVideo, setIsGeneratingVideo] = useState(false);

  // Chat lateral
  const [messages, setMessages] = useState<{ sender: string; text: string; time: string }[]>([
    {
      sender: 'V0id OmniMedia Director',
      text: `Workstation real conectada a **${activeProject}** (\`${projectSlug}\`). Gere imagens, áudios .WAV e vídeos MP4 reais.`,
      time: 'Agora'
    }
  ]);
  const [inputVal, setInputVal] = useState('');
  const [isThinking, setIsThinking] = useState(false);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const loadLibrary = async () => {
    try {
      const res = await fetch(`/api/omnimedia?projectId=${encodeURIComponent(projectSlug)}`);
      const data = await res.json();
      if (data.success) {
        setGenerated(data.generated || []);
        setVaultItems(data.vault || []);
        if (data.capabilities) setCapabilities(data.capabilities);
      }
    } catch {}
  };

  useEffect(() => {
    loadLibrary();
  }, [projectSlug]);

  const handleToggleLock = async (lockKey: string) => {
    try {
      const res = await fetch('/api/omnimedia', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'toggle_lock', projectId: projectSlug, lockKey })
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.locked ? `Travado no cofre: ${lockKey}` : `Destravado: ${lockKey}`);
        loadLibrary();
      }
    } catch {}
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
        body: JSON.stringify({ action: 'generate_audio', prompt: audioPrompt.trim(), projectId: projectSlug })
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
      const res = await fetch('/api/omnimedia', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'generate_video',
          prompt: videoPrompt.trim() || 'Cinematic scene animation',
          motion: videoMotion,
          duration: videoDuration,
          aspectRatio,
          imagePath: videoSourceImage || undefined,
          projectId: projectSlug
        })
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

  const handleSendMessage = async () => {
    if (!inputVal.trim() || isThinking) return;
    const userMsg = inputVal;
    setInputVal('');
    setMessages(prev => [...prev, { sender: 'Você', text: userMsg, time: new Date().toLocaleTimeString() }]);
    setIsThinking(true);
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: userMsg,
          project: projectSlug,
          session_id: `omnimedia_${projectSlug}`
        })
      });
      const data = await res.json();
      setMessages(prev => [...prev, {
        sender: data.success ? `${data.provider}` : 'Erro',
        text: data.success ? data.text : (data.error || 'Falha'),
        time: new Date().toLocaleTimeString()
      }]);
      await loadLibrary();
    } catch {
      setMessages(prev => [...prev, { sender: 'Erro', text: 'Falha no processamento multimodal.', time: new Date().toLocaleTimeString() }]);
    } finally {
      setIsThinking(false);
    }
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
      <div className="min-h-[3.5rem] border-b border-[#1c1c2a] px-6 py-2 flex flex-wrap items-center justify-between gap-2 bg-[#07070e] flex-shrink-0">
        <div className="flex items-center gap-3">
          <span className="text-xl">🎬</span>
          <h2 className="text-sm font-extrabold text-white">OmniMedia Studio — Motor Real</h2>
          <span className="text-[10px] bg-amber-950 text-amber-300 border border-amber-800 px-2 py-0.5 rounded font-mono font-bold">
            {activeProject}
          </span>
        </div>

        <div className="bg-[#10101c] p-1 rounded-xl border border-[#222236] flex gap-1 flex-wrap">
          {[
            { id: 'vault', label: `🔒 Cofre (${vaultItems.length + generated.length})` },
            { id: 'image', label: `🎨 Imagem & 3D (${images.length})` },
            { id: 'audio', label: `🎙️ Áudio .WAV (${audios.length})` },
            { id: 'video', label: `🎞️ Vídeo MP4 (${videos.length})` }
          ].map(bench => (
            <button
              key={bench.id}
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
        <div className="flex-1 flex flex-col p-6 overflow-y-auto bg-[#040409] space-y-6">
          {activeBench === 'vault' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-white">🔒 Cofre de Arquivos & Ativos Reais ({projectSlug})</h3>
                <button onClick={loadLibrary} className="text-xs text-amber-400 hover:text-amber-300 cursor-pointer">↻ Atualizar</button>
              </div>
              {vaultItems.length === 0 && generated.length === 0 ? (
                <p className="text-xs text-gray-500">Nenhum arquivo no cofre ou gerado ainda. Use as abas Imagem, Áudio ou Vídeo para criar ativos reais.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {generated.map(item => (
                    <div key={item.name} className="bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-3 flex flex-col gap-2">
                      {item.kind === 'image' && <img src={item.url} alt={item.name} className="w-full h-32 object-cover rounded-xl bg-black" />}
                      {item.kind === 'video' && <video src={item.url} controls className="w-full h-32 object-cover rounded-xl bg-black" />}
                      {item.kind === 'audio' && <audio src={item.url} controls className="w-full mt-2" />}
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono text-gray-300 truncate">{item.name}</span>
                        <button
                          onClick={() => handleToggleLock(item.name)}
                          className={`text-[10px] px-2 py-0.5 rounded border cursor-pointer shrink-0 ${
                            item.locked ? 'bg-emerald-950 text-emerald-300 border-emerald-700' : 'bg-[#151524] text-gray-400 border-[#252538]'
                          }`}
                        >
                          {item.locked ? '🔒 Travado' : 'Travar'}
                        </button>
                      </div>
                    </div>
                  ))}
                  {vaultItems.map(v => (
                    <div key={v.relPath} className="bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-3 flex items-center justify-between text-xs">
                      <span className="font-mono text-gray-300 truncate">📁 {v.relPath}</span>
                      <button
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
          )}

          {activeBench === 'image' && (
            <div className="space-y-5">
              <div className="bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-4 space-y-3">
                <h3 className="text-sm font-bold text-white">🎨 Síntese Real de Imagem (FLUX.1 12B / Google Nano Banana)</h3>
                <textarea
                  value={imagePrompt}
                  onChange={e => setImagePrompt(e.target.value)}
                  placeholder="Descreva a imagem em detalhes (preferencialmente em inglês para melhor fidelidade)..."
                  rows={3}
                  className="w-full bg-[#06060c] border border-[#202034] rounded-xl p-3 text-xs text-gray-100 outline-none focus:border-amber-500"
                />
                <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <select value={imageModel} onChange={e => setImageModel(e.target.value as any)} className="bg-[#06060c] border border-[#202034] rounded-lg px-2.5 py-1.5 text-amber-300">
                      <option value="flux">⚡ FLUX.1 12B (Grátis / Sem Censura)</option>
                      <option value="nano-banana-pro">🍌 Google Nano Banana Pro</option>
                      <option value="nano-banana">🍌 Google Nano Banana</option>
                    </select>
                    <select value={aspectRatio} onChange={e => setAspectRatio(e.target.value as any)} className="bg-[#06060c] border border-[#202034] rounded-lg px-2.5 py-1.5 text-gray-200 font-mono">
                      <option value="1:1">1:1</option>
                      <option value="16:9">16:9</option>
                      <option value="9:16">9:16</option>
                    </select>
                    <label className="flex items-center gap-1.5 cursor-pointer text-gray-300">
                      <input type="checkbox" checked={uncensoredFlux} onChange={e => setUncensoredFlux(e.target.checked)} className="accent-amber-500" />
                      <span>Sem Censura</span>
                    </label>
                  </div>
                  <button onClick={handleGenerateImage} disabled={isGeneratingImg} className="bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-bold px-5 py-2 rounded-xl cursor-pointer">
                    {isGeneratingImg ? '⏳ Sintetizando...' : '✨ Gerar Imagem Real'}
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
                  <button onClick={() => handleBlender('open')} className="bg-amber-600/30 hover:bg-amber-600/50 text-amber-300 border border-amber-500/40 text-xs font-bold px-3 py-1.5 rounded-xl cursor-pointer">
                    🎨 Abrir Blender
                  </button>
                  <button onClick={() => handleBlender('run_pipeline')} className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold px-3 py-1.5 rounded-xl cursor-pointer">
                    ⚡ Exportar .GLB
                  </button>
                </div>
              </div>

              {/* Galeria Real */}
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                {images.map(img => (
                  <div key={img.name} className="bg-[#090912] border border-[#1a1a26] rounded-xl overflow-hidden">
                    <img src={img.url} alt={img.name} className="w-full h-44 object-cover bg-black" loading="lazy" />
                    <div className="p-2 flex items-center justify-between text-[10px] font-mono">
                      <span className="truncate text-gray-300">{img.name}</span>
                      <a href={img.url} target="_blank" rel="noopener noreferrer" className="text-amber-400 shrink-0 ml-2">Abrir ↗</a>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeBench === 'audio' && (
            <div className="space-y-5">
              <div className="bg-[#0b0b14] border border-[#1e1e30] rounded-2xl p-4 space-y-3">
                <h3 className="text-sm font-bold text-white">🎙️ Síntese Real de Áudio Offline (.WAV via Windows SAPI)</h3>
                <textarea
                  value={audioPrompt}
                  onChange={e => setAudioPrompt(e.target.value)}
                  placeholder="Digite o texto da narração ou fala para sintetizar um arquivo .wav real..."
                  rows={3}
                  className="w-full bg-[#06060c] border border-[#202034] rounded-xl p-3 text-xs text-gray-100 outline-none focus:border-amber-500"
                />
                <div className="flex justify-end">
                  <button onClick={handleGenerateAudio} disabled={isGeneratingAudio} className="bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-bold text-xs px-5 py-2 rounded-xl cursor-pointer">
                    {isGeneratingAudio ? '⏳ Sintetizando .WAV...' : '🔊 Gerar Áudio .WAV Real'}
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                {audios.map(a => (
                  <div key={a.name} className="bg-[#090912] border border-[#1a1a26] p-3 rounded-xl space-y-2">
                    <div className="flex items-center justify-between text-xs font-mono">
                      <span className="text-emerald-300">🔊 {a.name}</span>
                      <a href={a.url} download className="text-amber-400 text-[11px]">Baixar .wav</a>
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
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-white">🎞️ Renderizador Real de Vídeo MP4 (FFmpeg)</h3>
                  <span className={`text-[10px] font-mono px-2 py-0.5 rounded ${capabilities.ffmpegInstalled ? 'bg-emerald-950 text-emerald-300' : 'bg-rose-950 text-rose-300'}`}>
                    {capabilities.ffmpegInstalled ? 'FFmpeg Instalado' : 'FFmpeg não encontrado no PATH'}
                  </span>
                </div>
                <input
                  value={videoPrompt}
                  onChange={e => setVideoPrompt(e.target.value)}
                  placeholder="Prompt (usado se nenhuma imagem base for selecionada)..."
                  className="w-full bg-[#06060c] border border-[#202034] rounded-xl px-3 py-2 text-xs text-gray-100 outline-none"
                />
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-xs">
                  <select value={videoSourceImage} onChange={e => setVideoSourceImage(e.target.value)} className="bg-[#06060c] border border-[#202034] rounded-lg px-2.5 py-1.5 text-gray-200 font-mono">
                    <option value="">Usar imagem mais recente / gerar nova</option>
                    {images.map(img => <option key={img.name} value={img.url}>{img.name}</option>)}
                  </select>
                  <select value={videoMotion} onChange={e => setVideoMotion(e.target.value)} className="bg-[#06060c] border border-[#202034] rounded-lg px-2.5 py-1.5 text-amber-300">
                    <option value="zoom_in">Zoom In Cinematográfico</option>
                    <option value="rotate">Rotação Orbital</option>
                    <option value="pan">Pan Horizontal</option>
                  </select>
                  <input type="number" min={2} max={15} value={videoDuration} onChange={e => setVideoDuration(Number(e.target.value))} className="bg-[#06060c] border border-[#202034] rounded-lg px-2.5 py-1.5 text-gray-200 font-mono" />
                </div>
                <div className="flex justify-end">
                  <button onClick={handleGenerateVideo} disabled={isGeneratingVideo} className="bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-bold text-xs px-5 py-2 rounded-xl cursor-pointer">
                    {isGeneratingVideo ? '⏳ Renderizando MP4...' : '🚀 Renderizar Vídeo MP4 Real'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {videos.map(v => (
                  <div key={v.name} className="bg-[#090912] border border-[#1a1a26] rounded-xl overflow-hidden">
                    <video src={v.url} controls className="w-full max-h-64 bg-black" />
                    <div className="p-2 flex items-center justify-between text-[11px] font-mono">
                      <span className="truncate text-cyan-300">{v.name}</span>
                      <a href={v.url} download className="text-amber-400">Baixar .mp4</a>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Chat Multimodal com MarkdownRenderer */}
        <div className="w-80 border-l border-[#181824] bg-[#07070e] flex flex-col overflow-hidden flex-shrink-0">
          <div className="p-3 border-b border-[#181824] flex items-center justify-between bg-[#0a0a14]">
            <span className="text-xs font-bold text-amber-300">🎬 Diretor Multimodal</span>
            <span className="text-[10px] text-emerald-400 font-mono">{projectSlug}</span>
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {messages.map((m, idx) => (
              <div key={idx} className={`flex flex-col ${m.sender === 'Você' ? 'items-end' : 'items-start'}`}>
                <span className="text-[9px] text-gray-500 mb-0.5">{m.sender}</span>
                <div className={`p-2.5 rounded-xl text-xs max-w-full overflow-x-auto ${m.sender === 'Você' ? 'bg-amber-600 text-white' : 'bg-[#10101c] border border-[#1e1e30] text-gray-200'}`}>
                  {m.sender === 'Você' ? <span>{m.text}</span> : <MarkdownRenderer content={m.text} />}
                </div>
              </div>
            ))}
            {isThinking && <div className="text-[10px] text-amber-400 animate-pulse">Processando...</div>}
          </div>
          <div className="p-2.5 border-t border-[#181824] bg-[#080812]">
            <div className="flex gap-2 bg-[#10101a] border border-[#222234] rounded-xl px-2.5 py-1.5">
              <input value={inputVal} onChange={e => setInputVal(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleSendMessage()} placeholder="Peça mídia ao Diretor..." className="flex-1 bg-transparent text-xs text-gray-100 outline-none" />
              <button onClick={handleSendMessage} disabled={isThinking} className="bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold px-2.5 py-1 rounded-lg cursor-pointer">↵</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
