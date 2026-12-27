import type { NextApiRequest, NextApiResponse } from 'next';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { GENERATED_DIR, getNexus, getToolsModule, resolveProjectDir, safeResolve } from '../../lib/v0idServer';
import { findBlenderPath } from './game';

const execFileAsync = promisify(execFile);

interface ConsistencyProfile {
  enabled: boolean;
  seed: number | null;
  stylePrompt: string;
  referenceImage: string;
  voiceName: string;
  voiceRate: number;
}

const DEFAULT_CONSISTENCY: ConsistencyProfile = {
  enabled: true,
  seed: null,
  stylePrompt: '',
  referenceImage: '',
  voiceName: '',
  voiceRate: 0
};

let voicesCache: { list: string[]; ts: number } | null = null;

function hasFfmpeg(): boolean {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore', timeout: 3000, windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

async function listWindowsVoices(): Promise<string[]> {
  if (process.platform !== 'win32') return [];
  if (voicesCache && Date.now() - voicesCache.ts < 60_000) return voicesCache.list;
  try {
    const ps = `Add-Type -AssemblyName System.Speech; (New-Object System.Speech.Synthesis.SpeechSynthesizer).GetInstalledVoices() | ForEach-Object { $_.VoiceInfo.Name }`;
    const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
      timeout: 8000,
      windowsHide: true
    });
    const list = stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    voicesCache = { list, ts: Date.now() };
    return list;
  } catch {
    return [];
  }
}

function recordProjectAsset(nexus: any, projectId: string, filename: string) {
  if (!filename) return;
  const key = `omnimedia_assets_${projectId}`;
  const cur: string[] = nexus.getSetting(key, []) || [];
  if (!cur.includes(filename)) {
    nexus.setSetting(key, [filename, ...cur].slice(0, 200));
  }
}

function buildMotionFilter(motion: string, width: number, height: number, totalFrames: number, fps: number): string {
  const m = String(motion || 'zoom_in').toLowerCase();
  if (m === 'rotate') {
    return `scale=1600:1600,rotate=angle='0.022*t':ow=${width}:oh=${height}:c=black@0`;
  }
  if (m === 'pan') {
    return `scale=2048:1152,zoompan=z='1.18':x='if(lte(on,1),(iw-iw/zoom)/2,x+1.3)':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${width}x${height}:fps=${fps}`;
  }
  if (m === 'cinematic') {
    return `scale=1600:1600,zoompan=z='min(zoom+0.0014,1.3)':x='iw/2-(iw/zoom/2)+sin(in/30)*12':y='ih/2-(ih/zoom/2)+cos(in/30)*12':d=${totalFrames}:s=${width}x${height}:fps=${fps}`;
  }
  return `scale=1600:1600,zoompan=z='min(zoom+0.0015,1.35)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${width}x${height}:fps=${fps}`;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const nexus = await getNexus();
    const { tools } = await getToolsModule();
    fs.mkdirSync(GENERATED_DIR, { recursive: true });

    // GET: Lista ativos reais gerados, escopo por projeto, perfil do Cofre de Consistência, vozes e capacidades
    if (req.method === 'GET') {
      const projectId = String(req.query.projectId || 'v0id').toLowerCase().trim();
      const scope = String(req.query.scope || 'all').toLowerCase();
      const projDir = await resolveProjectDir(projectId);
      const lockedFiles: string[] = nexus.getSetting(`vault_locks_${projectId}`, []) || [];
      const projectAssetsList: string[] = nexus.getSetting(`omnimedia_assets_${projectId}`, []) || [];
      const consistency: ConsistencyProfile = {
        ...DEFAULT_CONSISTENCY,
        ...(nexus.getSetting(`omnimedia_consistency_${projectId}`, null) || {})
      };

      let generatedFiles = fs.readdirSync(GENERATED_DIR)
        .filter(f => /\.(png|jpe?g|webp|gif|mp4|webm|wav|mp3)$/i.test(f) && !f.startsWith('test_'))
        .map(f => {
          const full = path.join(GENERATED_DIR, f);
          const stat = fs.statSync(full);
          const ext = path.extname(f).toLowerCase();
          const kind = /\.(mp4|webm)$/.test(ext) ? 'video' : (/\.(wav|mp3)$/.test(ext) ? 'audio' : 'image');
          return {
            name: f,
            url: `/generated/${f}`,
            kind,
            size: stat.size,
            modified: stat.mtime.toISOString(),
            locked: lockedFiles.includes(f),
            belongsToProject: projectAssetsList.includes(f)
          };
        })
        .sort((a, b) => b.modified.localeCompare(a.modified));

      if (scope === 'project' && projectId !== 'global') {
        generatedFiles = generatedFiles.filter(f => f.belongsToProject || f.locked);
      }
      generatedFiles = generatedFiles.slice(0, 80);

      const vaultItems: any[] = [];
      if (projDir) {
        for (const sub of ['vault', 'assets', 'output']) {
          const dir = path.join(projDir, sub);
          if (!fs.existsSync(dir)) continue;
          try {
            for (const f of fs.readdirSync(dir)) {
              const full = path.join(dir, f);
              if (fs.statSync(full).isFile()) {
                vaultItems.push({
                  name: f,
                  relPath: `${sub}/${f}`,
                  folder: sub,
                  size: fs.statSync(full).size,
                  locked: lockedFiles.includes(`${sub}/${f}`)
                });
              }
            }
          } catch {}
        }
      }

      const [blenderExe, voices] = await Promise.all([
        Promise.resolve(findBlenderPath()),
        listWindowsVoices()
      ]);

      return res.status(200).json({
        success: true,
        generated: generatedFiles,
        vault: vaultItems,
        consistency,
        voices,
        capabilities: {
          blenderInstalled: !!blenderExe,
          blenderPath: blenderExe,
          ffmpegInstalled: hasFfmpeg(),
          windowsTtsAvailable: process.platform === 'win32'
        }
      });
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

    const {
      action,
      prompt,
      engine,
      aspectRatio = '1:1',
      uncensored = false,
      motion = 'zoom_in',
      duration = 5,
      imagePath,
      withMusic = true,
      projectId: rawProjectId = 'v0id',
      lockKey,
      consistency: incomingConsistency,
      useConsistency = true,
      voiceName,
      voiceRate = 0,
      scenes,
      audioUrl,
      filename: targetFilename
    } = req.body || {};

    const projectId = String(rawProjectId || 'v0id').toLowerCase().trim();

    // 0. SALVAR PERFIL DO COFRE DE CONSISTÊNCIA (SEED + STYLE DNA + IMAGEM REF + VOZ)
    if (action === 'save_consistency') {
      const cur: ConsistencyProfile = {
        ...DEFAULT_CONSISTENCY,
        ...(nexus.getSetting(`omnimedia_consistency_${projectId}`, null) || {})
      };
      const rawSeed = incomingConsistency?.seed;
      const parsedSeed = rawSeed === '' || rawSeed === null || rawSeed === undefined
        ? null
        : (Number.isFinite(Number(rawSeed)) ? Math.abs(Math.floor(Number(rawSeed))) : cur.seed);
      const next: ConsistencyProfile = {
        enabled: incomingConsistency?.enabled !== undefined ? Boolean(incomingConsistency.enabled) : cur.enabled,
        seed: parsedSeed,
        stylePrompt: typeof incomingConsistency?.stylePrompt === 'string' ? incomingConsistency.stylePrompt.slice(0, 800) : cur.stylePrompt,
        referenceImage: typeof incomingConsistency?.referenceImage === 'string' ? incomingConsistency.referenceImage.trim() : cur.referenceImage,
        voiceName: typeof incomingConsistency?.voiceName === 'string' ? incomingConsistency.voiceName.trim() : cur.voiceName,
        voiceRate: Number.isFinite(Number(incomingConsistency?.voiceRate)) ? Math.max(-5, Math.min(5, Math.round(Number(incomingConsistency.voiceRate)))) : cur.voiceRate
      };
      nexus.setSetting(`omnimedia_consistency_${projectId}`, next);
      return res.status(200).json({ success: true, consistency: next, message: 'Perfil de Consistência salvo no Nexus DB!' });
    }

    // 0.1 TRAVAR / DESTRAVAR ATIVO NO COFRE (PROTEGE CONTRA EXCLUSÃO + MARCA FAVORITO)
    if (action === 'toggle_lock') {
      if (!lockKey) return res.status(400).json({ error: 'lockKey obrigatório' });
      const key = `vault_locks_${projectId}`;
      const cur: string[] = nexus.getSetting(key, []) || [];
      const next = cur.includes(lockKey) ? cur.filter(x => x !== lockKey) : [...cur, lockKey];
      nexus.setSetting(key, next);
      return res.status(200).json({ success: true, locked: next.includes(lockKey), lockedFiles: next });
    }

    // 0.2 EXCLUIR ATIVO GERADO (RESPEITA TRAVA DO COFRE + LIMPA CÓPIA ESPELHADA & REFERÊNCIAS!)
    if (action === 'delete_asset') {
      const base = path.basename(String(targetFilename || ''));
      if (!base) return res.status(400).json({ error: 'filename obrigatório' });
      const lockedFiles: string[] = nexus.getSetting(`vault_locks_${projectId}`, []) || [];
      if (lockedFiles.includes(base)) {
        return res.status(403).json({ success: false, error: `Ativo "${base}" está TRAVADO no Cofre de Consistência. Destrave antes de excluir.` });
      }
      const target = safeResolve(GENERATED_DIR, base);
      if (!target || !fs.existsSync(target)) {
        return res.status(404).json({ success: false, error: 'Arquivo não encontrado em public/generated.' });
      }
      fs.unlinkSync(target);

      // Remove também cópias espelhadas em projetos/<proj>/assets/{images,audio,videos}/<base> e projetos/global/assets/
      const projDir = await resolveProjectDir(projectId);
      const mirrorDirs = [
        projDir ? path.join(projDir, 'assets', 'images') : '',
        projDir ? path.join(projDir, 'assets', 'audio') : '',
        projDir ? path.join(projDir, 'assets', 'videos') : '',
        projDir ? path.join(projDir, 'output') : '',
        path.join(path.dirname(GENERATED_DIR), '..', '..', 'projetos', 'global', 'assets', 'images'),
        path.join(path.dirname(GENERATED_DIR), '..', '..', 'projetos', 'global', 'assets', 'audio'),
        path.join(path.dirname(GENERATED_DIR), '..', '..', 'projetos', 'global', 'assets', 'videos')
      ].filter(Boolean);
      for (const dir of mirrorDirs) {
        const mirrored = safeResolve(dir, base);
        if (mirrored && fs.existsSync(mirrored)) {
          try { fs.unlinkSync(mirrored); } catch {}
        }
      }

      // Remove da lista do projeto e limpa referenceImage se apontava para o arquivo excluído
      const assetsKey = `omnimedia_assets_${projectId}`;
      const curAssets: string[] = nexus.getSetting(assetsKey, []) || [];
      if (curAssets.includes(base)) {
        nexus.setSetting(assetsKey, curAssets.filter(x => x !== base));
      }
      const curCons: ConsistencyProfile | null = nexus.getSetting(`omnimedia_consistency_${projectId}`, null);
      if (curCons && curCons.referenceImage === `/generated/${base}`) {
        nexus.setSetting(`omnimedia_consistency_${projectId}`, { ...curCons, referenceImage: '' });
      }

      return res.status(200).json({ success: true, message: `Ativo "${base}" excluído.` });
    }

    const consistency: ConsistencyProfile = {
      ...DEFAULT_CONSISTENCY,
      ...(nexus.getSetting(`omnimedia_consistency_${projectId}`, null) || {})
    };

    // 1. GERAÇÃO REAL DE IMAGEM (APLICA COFRE DE CONSISTÊNCIA: STYLE DNA + SEED + REFERENCE IMAGE)
    if (action === 'generate_image') {
      if (!prompt || !String(prompt).trim()) return res.status(400).json({ error: 'Prompt obrigatório' });
      const model = engine === 'nano-banana-pro' || engine === 'nano-banana' ? engine : 'flux';
      const applyVault = Boolean(useConsistency && consistency.enabled);
      const finalPrompt = applyVault && consistency.stylePrompt.trim()
        ? `${consistency.stylePrompt.trim()}, ${String(prompt).trim()}`
        : String(prompt).trim();
      const refImg = imagePath || (applyVault && consistency.referenceImage ? consistency.referenceImage : undefined);
      const lockedSeed = applyVault && consistency.seed ? consistency.seed : undefined;

      const resultText = await tools.generate_image({
        prompt: finalPrompt,
        aspectRatio,
        model,
        uncensored: Boolean(uncensored),
        seed: lockedSeed,
        imagePath: refImg
      });
      const urlMatch = String(resultText).match(/\/generated\/[^\s)\]]+/);
      const url = urlMatch ? urlMatch[0] : '';
      const file = url ? path.basename(url) : '';
      if (!url || !file) {
        return res.status(500).json({ success: false, error: 'Falha ao localizar imagem gerada.', rawResult: resultText });
      }

      recordProjectAsset(nexus, projectId, file);

      const projDir = await resolveProjectDir(projectId);
      if (projDir && fs.existsSync(path.join(GENERATED_DIR, file))) {
        try {
          const assetsDir = path.join(projDir, 'assets');
          fs.mkdirSync(assetsDir, { recursive: true });
          fs.copyFileSync(path.join(GENERATED_DIR, file), path.join(assetsDir, file));
        } catch {}
      }

      return res.status(200).json({
        success: true,
        asset: {
          name: file,
          url,
          kind: 'image',
          engine: model,
          prompt: finalPrompt,
          seed: lockedSeed || null,
          usedConsistency: applyVault,
          time: new Date().toLocaleTimeString('pt-BR')
        },
        rawResult: resultText,
        message: applyVault
          ? `Imagem gerada com Cofre de Consistência${lockedSeed ? ` (seed ${lockedSeed})` : ''}: ${file}`
          : `Imagem gerada de verdade: ${file}`
      });
    }

    // 2. SÍNTESE REAL DE ÁUDIO OFFLINE (.WAV via Windows System.Speech com voz e velocidade reais)
    if (action === 'generate_audio') {
      const textToSpeak = String(prompt || '').trim();
      if (!textToSpeak) return res.status(400).json({ error: 'Informe o texto para sintetizar em áudio.' });
      if (process.platform !== 'win32') {
        return res.status(400).json({ error: 'Síntese nativa disponível apenas no Windows.' });
      }
      const chosenVoice = String(voiceName || (useConsistency && consistency.enabled ? consistency.voiceName : '') || '').trim();
      const chosenRate = Math.max(-5, Math.min(5, Math.round(Number(voiceRate ?? consistency.voiceRate ?? 0))));
      const filename = `audio_${Date.now()}.wav`;
      const outPath = path.join(GENERATED_DIR, filename);

      const ps = `
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
if ($env:V0ID_TTS_VOICE) { try { $synth.SelectVoice($env:V0ID_TTS_VOICE) } catch {} }
$synth.Rate = [int]$env:V0ID_TTS_RATE
$synth.SetOutputToWaveFile($env:V0ID_TTS_OUT)
$synth.Speak($env:V0ID_TTS_TEXT)
$synth.Dispose()
`;
      await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
        timeout: 30000,
        windowsHide: true,
        env: {
          ...process.env,
          V0ID_TTS_VOICE: chosenVoice,
          V0ID_TTS_RATE: String(chosenRate),
          V0ID_TTS_OUT: outPath,
          V0ID_TTS_TEXT: textToSpeak
        }
      });
      if (!fs.existsSync(outPath)) {
        return res.status(500).json({ error: 'Falha ao gerar arquivo .wav via Windows Speech.' });
      }

      recordProjectAsset(nexus, projectId, filename);
      const projDir = await resolveProjectDir(projectId);
      if (projDir) {
        try {
          const assetsDir = path.join(projDir, 'assets');
          fs.mkdirSync(assetsDir, { recursive: true });
          fs.copyFileSync(outPath, path.join(assetsDir, filename));
        } catch {}
      }

      return res.status(200).json({
        success: true,
        asset: {
          name: filename,
          url: `/generated/${filename}`,
          kind: 'audio',
          engine: chosenVoice ? `Windows SAPI (${chosenVoice})` : 'Windows SAPI Speech (.WAV)',
          prompt: textToSpeak,
          time: new Date().toLocaleTimeString('pt-BR')
        },
        message: `Áudio .wav sintetizado: ${filename}`
      });
    }

    // 3. RENDERIZAÇÃO RÁPIDA DE 1 CENA MP4 (FFmpeg)
    if (action === 'generate_video') {
      const resultText = await tools.generate_video({
        prompt: String(prompt || 'Cinematic animation').trim(),
        motion,
        aspectRatio,
        duration: Number(duration) || 5,
        withMusic: Boolean(withMusic),
        imagePath: imagePath || (useConsistency && consistency.enabled && consistency.referenceImage ? consistency.referenceImage : undefined)
      });
      const urlMatch = String(resultText).match(/\/generated\/[^\s)\]]+\.mp4/i);
      const url = urlMatch ? urlMatch[0] : '';
      const file = url ? path.basename(url) : '';
      if (!url || !file) {
        return res.status(500).json({ success: false, error: 'Falha ao localizar vídeo renderizado.', rawResult: resultText });
      }
      recordProjectAsset(nexus, projectId, file);
      const projDir = await resolveProjectDir(projectId);
      if (projDir && fs.existsSync(path.join(GENERATED_DIR, file))) {
        try {
          const outDir = path.join(projDir, 'output');
          fs.mkdirSync(outDir, { recursive: true });
          fs.copyFileSync(path.join(GENERATED_DIR, file), path.join(outDir, file));
        } catch {}
      }
      return res.status(200).json({
        success: true,
        asset: {
          name: file,
          url,
          kind: 'video',
          engine: 'FFmpeg Cinema Pipeline',
          prompt: prompt || '',
          time: new Date().toLocaleTimeString('pt-BR')
        },
        rawResult: resultText,
        message: `Vídeo MP4 renderizado: ${file}`
      });
    }

    // 4. COMPOSITOR MULTI-CENA + TRILHA/NARRAÇÃO REAL (FFmpeg Timeline)
    if (action === 'compose_timeline') {
      if (!hasFfmpeg()) {
        return res.status(400).json({ success: false, error: 'FFmpeg não encontrado no PATH.' });
      }
      if (!Array.isArray(scenes) || scenes.length === 0) {
        return res.status(400).json({ success: false, error: 'Adicione pelo menos 1 cena na timeline.' });
      }
      const cleanScenes = scenes.slice(0, 8);
      const width = aspectRatio === '16:9' ? 1280 : (aspectRatio === '9:16' ? 720 : 1024);
      const height = aspectRatio === '16:9' ? 720 : (aspectRatio === '9:16' ? 1280 : 1024);
      const fps = 30;

      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'v0id-timeline-'));
      try {
        const clipPaths: string[] = [];
        for (let i = 0; i < cleanScenes.length; i++) {
          const sc = cleanScenes[i];
          const baseName = path.basename(String(sc.imageUrl || ''));
          const imgPath = safeResolve(GENERATED_DIR, baseName);
          if (!imgPath || !fs.existsSync(imgPath)) {
            throw new Error(`Cena #${i + 1}: imagem "${baseName}" não encontrada em public/generated.`);
          }
          const sec = Math.max(2, Math.min(12, Number(sc.duration) || 4));
          const filter = buildMotionFilter(sc.motion || 'zoom_in', width, height, sec * fps, fps);
          const clipOut = path.join(tmpDir, `clip_${i}.mp4`);
          await execFileAsync('ffmpeg', [
            '-y', '-loop', '1', '-t', String(sec), '-i', imgPath,
            '-vf', `${filter},format=yuv420p`,
            '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-r', String(fps),
            clipOut
          ], { timeout: 60000, windowsHide: true });
          clipPaths.push(clipOut);
        }

        const listFile = path.join(tmpDir, 'concat.txt');
        fs.writeFileSync(listFile, clipPaths.map(p => `file '${p.replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');

        const finalName = `timeline_${Date.now()}.mp4`;
        const finalOut = path.join(GENERATED_DIR, finalName);

        let audioFile: string | null = null;
        if (audioUrl) {
          const audioBase = path.basename(String(audioUrl));
          const candidate = safeResolve(GENERATED_DIR, audioBase);
          if (candidate && fs.existsSync(candidate)) audioFile = candidate;
        }

        const concatArgs = audioFile
          ? ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-i', audioFile, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', finalOut]
          : ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', finalOut];

        await execFileAsync('ffmpeg', concatArgs, { timeout: 60000, windowsHide: true });

        recordProjectAsset(nexus, projectId, finalName);
        const projDir = await resolveProjectDir(projectId);
        if (projDir) {
          try {
            const outDir = path.join(projDir, 'output');
            fs.mkdirSync(outDir, { recursive: true });
            fs.copyFileSync(finalOut, path.join(outDir, finalName));
          } catch {}
        }

        return res.status(200).json({
          success: true,
          asset: {
            name: finalName,
            url: `/generated/${finalName}`,
            kind: 'video',
            engine: `FFmpeg Timeline (${cleanScenes.length} cena(s)${audioFile ? ' + Narração real' : ''})`,
            time: new Date().toLocaleTimeString('pt-BR')
          },
          message: `Timeline renderizada com sucesso (${cleanScenes.length} cena(s)): ${finalName}`
        });
      } finally {
        try {
          const resolvedTmp = path.resolve(tmpDir);
          const osTmpRoot = path.resolve(os.tmpdir());
          if (resolvedTmp.startsWith(osTmpRoot + path.sep) && fs.existsSync(resolvedTmp)) {
            for (const f of fs.readdirSync(resolvedTmp)) {
              try { fs.unlinkSync(path.join(resolvedTmp, f)); } catch {}
            }
            fs.rmdirSync(resolvedTmp);
          }
        } catch {}
      }
    }

    return res.status(400).json({ error: 'Ação não suportada' });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
}
