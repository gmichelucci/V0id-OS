import type { NextApiRequest, NextApiResponse } from 'next';
import fs from 'node:fs';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { GENERATED_DIR, getNexus, getToolsModule, resolveProjectDir } from '../../lib/v0idServer';
import { findBlenderPath } from './game';

const execFileAsync = promisify(execFile);

function hasFfmpeg(): boolean {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore', timeout: 3000, windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const nexus = await getNexus();
    const { tools } = await getToolsModule();
    fs.mkdirSync(GENERATED_DIR, { recursive: true });

    // GET: Lista ativos reais gerados + cofre do projeto + status real de Blender e FFmpeg
    if (req.method === 'GET') {
      const projectId = String(req.query.projectId || 'v0id');
      const projDir = await resolveProjectDir(projectId);
      const lockedFiles: string[] = nexus.getSetting(`vault_locks_${projectId}`, []) || [];

      const generatedFiles = fs.readdirSync(GENERATED_DIR)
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
            locked: lockedFiles.includes(f)
          };
        })
        .sort((a, b) => b.modified.localeCompare(a.modified))
        .slice(0, 60);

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

      const blenderExe = findBlenderPath();
      return res.status(200).json({
        success: true,
        generated: generatedFiles,
        vault: vaultItems,
        capabilities: {
          blenderInstalled: !!blenderExe,
          blenderPath: blenderExe,
          ffmpegInstalled: hasFfmpeg(),
          windowsTtsAvailable: process.platform === 'win32'
        }
      });
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

    const { action, prompt, engine, aspectRatio = '1:1', uncensored = false, motion = 'zoom_in', duration = 5, imagePath, projectId = 'v0id', lockKey } = req.body || {};

    // TRAVAR / DESTRAVAR ATIVO NO COFRE (PERSISTIDO EM SQLITE)
    if (action === 'toggle_lock') {
      if (!lockKey) return res.status(400).json({ error: 'lockKey obrigatório' });
      const key = `vault_locks_${projectId}`;
      const cur: string[] = nexus.getSetting(key, []) || [];
      const next = cur.includes(lockKey) ? cur.filter(x => x !== lockKey) : [...cur, lockKey];
      nexus.setSetting(key, next);
      return res.status(200).json({ success: true, locked: next.includes(lockKey), lockedFiles: next });
    }

    // 1. GERAÇÃO REAL DE IMAGEM (tools.generate_image -> Nano Banana / FLUX 12B)
    if (action === 'generate_image') {
      if (!prompt || !String(prompt).trim()) return res.status(400).json({ error: 'Prompt obrigatório' });
      const model = engine === 'nano-banana-pro' || engine === 'nano-banana' ? engine : 'flux';
      const resultText = await tools.generate_image({
        prompt: String(prompt).trim(),
        aspectRatio,
        model,
        uncensored: Boolean(uncensored)
      });
      const urlMatch = String(resultText).match(/\/generated\/[^\s)\]]+/);
      const url = urlMatch ? urlMatch[0] : '';
      const file = url ? path.basename(url) : '';

      // Copia também para assets/ do projeto ativo se houver
      const projDir = await resolveProjectDir(projectId);
      if (projDir && file && fs.existsSync(path.join(GENERATED_DIR, file))) {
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
          prompt,
          time: new Date().toLocaleTimeString('pt-BR')
        },
        rawResult: resultText,
        message: `Imagem gerada de verdade: ${file}`
      });
    }

    // 2. SÍNTESE REAL DE ÁUDIO OFFLINE (.WAV via Windows System.Speech)
    if (action === 'generate_audio') {
      const textToSpeak = String(prompt || '').trim();
      if (!textToSpeak) return res.status(400).json({ error: 'Informe o texto para sintetizar em áudio.' });
      if (process.platform !== 'win32') {
        return res.status(400).json({ error: 'Síntese nativa disponível apenas no Windows.' });
      }
      const filename = `audio_${Date.now()}.wav`;
      const outPath = path.join(GENERATED_DIR, filename);
      const safeTextB64 = Buffer.from(textToSpeak, 'utf8').toString('base64');
      const ps = `
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$synth.SetOutputToWaveFile('${outPath.replace(/'/g, "''")}')
$text = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${safeTextB64}'))
$synth.Speak($text)
$synth.Dispose()
`;
      await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { timeout: 25000, windowsHide: true });
      if (!fs.existsSync(outPath)) {
        return res.status(500).json({ error: 'Falha ao gerar arquivo .wav via Windows Speech.' });
      }

      return res.status(200).json({
        success: true,
        asset: {
          name: filename,
          url: `/generated/${filename}`,
          kind: 'audio',
          engine: 'Windows SAPI Speech (Offline .WAV)',
          prompt: textToSpeak,
          time: new Date().toLocaleTimeString('pt-BR')
        },
        message: `Áudio .wav real sintetizado: ${filename}`
      });
    }

    // 3. RENDERIZAÇÃO REAL DE VÍDEO MP4 (tools.generate_video -> FFmpeg)
    if (action === 'generate_video') {
      const resultText = await tools.generate_video({
        prompt: String(prompt || 'Cinematic animation').trim(),
        motion,
        aspectRatio,
        duration: Number(duration) || 5,
        withMusic: true,
        imagePath: imagePath || undefined
      });
      const urlMatch = String(resultText).match(/\/generated\/[^\s)\]]+\.mp4/i);
      const url = urlMatch ? urlMatch[0] : '';
      const file = url ? path.basename(url) : '';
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
        message: `Vídeo MP4 real renderizado: ${file}`
      });
    }

    return res.status(400).json({ error: 'Ação não suportada' });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
}
