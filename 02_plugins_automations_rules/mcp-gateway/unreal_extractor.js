// =========================================================================
// V0id OS — Portable Unreal Engine Asset Extractor (UModel / UE Viewer 64-bit)
// Lista e extrai malhas 3D (.gltf / .psk), esqueletos e texturas (.png / .dds)
// diretamente de arquivos Unreal .pak (UE4/UE5) sem depender de GUI externa.
// =========================================================================

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { checkFileAccess } from '../../01_core_security/security-guard/guard.js';

const execFileAsync = promisify(execFile);
const __dir = path.dirname(fileURLToPath(import.meta.url));
const V0ID_ROOT = path.resolve(__dir, '..', '..');
const UMODEL_DIR = path.join(__dir, 'rea-tools', 'umodel');
const UE_PAK_MAGIC = Buffer.from([0xE1, 0x12, 0x6F, 0x5A]); // 0x5A6F12E1 LE
const MAX_BATCH_ASSETS = 25;
const MAX_INDEX_BYTES = 128 * 1024 * 1024;

export function findUmodelBinary() {
  for (const name of ['umodel_64.exe', 'umodel.exe']) {
    const candidate = path.join(UMODEL_DIR, name);
    if (fs.existsSync(candidate)) return candidate;
  }
  return '';
}

export function getUmodelStatus() {
  const exe = findUmodelBinary();
  return {
    available: Boolean(exe),
    binary: exe,
    engine: 'UE Viewer (UModel 64-bit)',
    formats: ['gltf', 'psk', 'png', 'tga', 'dds']
  };
}

function readSteamAppInstallDir(appId) {
  const steamRoots = [
    'C:\\Program Files (x86)\\Steam',
    'C:\\Program Files\\Steam'
  ];
  const libraries = new Set(steamRoots);

  for (const root of steamRoots) {
    const vdf = path.join(root, 'steamapps', 'libraryfolders.vdf');
    if (!fs.existsSync(vdf)) continue;
    try {
      const txt = fs.readFileSync(vdf, 'utf8');
      for (const m of txt.matchAll(/"path"\s+"([^"]+)"/gi)) {
        libraries.add(m[1].replace(/\\\\/g, '\\'));
      }
    } catch {}
  }

  for (const lib of libraries) {
    const acf = path.join(lib, 'steamapps', `appmanifest_${appId}.acf`);
    if (!fs.existsSync(acf)) continue;
    try {
      const txt = fs.readFileSync(acf, 'utf8');
      const m = txt.match(/"installdir"\s+"([^"]+)"/i);
      if (m) {
        const full = path.join(lib, 'steamapps', 'common', m[1]);
        if (fs.existsSync(full)) return full;
      }
    } catch {}
  }
  return null;
}

function readPakFooter(pakPath) {
  const st = fs.statSync(pakPath);
  if (st.size < 64) return null;
  const tailLen = Math.min(256, st.size);
  const fd = fs.openSync(pakPath, 'r');
  try {
    const tail = Buffer.alloc(tailLen);
    fs.readSync(fd, tail, 0, tailLen, st.size - tailLen);
    const mi = tail.lastIndexOf(UE_PAK_MAGIC);
    if (mi < 0 || mi + 24 > tailLen) return null;

    const version = tail.readUInt32LE(mi + 4);
    const indexOffset = Number(tail.readBigInt64LE(mi + 8));
    const indexSize = Number(tail.readBigInt64LE(mi + 16));
    const encryptedIndex = mi >= 1 ? tail[mi - 1] === 1 : false;

    const compression = [];
    for (let i = 0; i < 5; i++) {
      const start = mi + 44 + i * 32;
      if (start + 32 > tailLen) break;
      const name = tail.slice(start, start + 32).toString('ascii').replace(/\0.*$/, '').trim();
      if (name && /^[A-Za-z0-9_.-]+$/.test(name)) compression.push(name);
    }

    return {
      path: pakPath,
      fileName: path.basename(pakPath),
      sizeMB: Number((st.size / (1024 * 1024)).toFixed(1)),
      version,
      encryptedIndex,
      indexOffset,
      indexSize,
      compression
    };
  } finally {
    fs.closeSync(fd);
  }
}

function findUnrealPaksRecursive(dir, depth = 0, out = []) {
  if (depth > 4) return out;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (!e.isDirectory() && e.name.toLowerCase().endsWith('.pak')) {
      try {
        const footer = readPakFooter(full);
        if (footer) out.push(footer);
      } catch {}
    } else if (e.isDirectory() && !/^(?:ThirdParty|CEF3|locales|EasyAntiCheat|Redist)$/i.test(e.name)) {
      findUnrealPaksRecursive(full, depth + 1, out);
    }
  }
  return out;
}

export function resolveUnrealPaksDir(targetPath) {
  let raw = String(targetPath || '').trim().replace(/^["']|["']$/g, '');
  if (!raw) throw new Error('Informe targetPath (pasta do jogo, pasta Paks, arquivo .pak ou atalho Steam .url).');
  raw = path.resolve(raw);

  const readCheck = checkFileAccess(raw, 'read');
  if (!readCheck.allowed) throw new Error(`Leitura bloqueada pelo Security Guard: ${readCheck.reason}`);
  if (!fs.existsSync(raw)) throw new Error(`Caminho não encontrado: ${raw}`);

  let resolvedRoot = raw;
  if (raw.toLowerCase().endsWith('.url')) {
    const content = fs.readFileSync(raw, 'utf8');
    const steamMatch = content.match(/steam:\/\/rungameid\/(\d+)/i);
    if (!steamMatch) throw new Error(`Atalho .url não aponta para um jogo Steam suportado: ${raw}`);
    const gameDir = readSteamAppInstallDir(steamMatch[1]);
    if (!gameDir) throw new Error(`Não foi possível localizar a pasta instalada do Steam AppID ${steamMatch[1]}.`);
    resolvedRoot = gameDir;
  }

  const stat = fs.statSync(resolvedRoot);
  if (stat.isFile()) {
    const footer = readPakFooter(resolvedRoot);
    if (!footer) throw new Error(`Arquivo não é um pacote Unreal (.pak) válido: ${resolvedRoot}`);
    return {
      gameRoot: path.dirname(resolvedRoot),
      gameName: path.basename(path.dirname(resolvedRoot)),
      paksDir: path.dirname(resolvedRoot),
      paks: [footer]
    };
  }

  const paks = findUnrealPaksRecursive(resolvedRoot).sort((a, b) => b.sizeMB - a.sizeMB);
  if (paks.length === 0) {
    throw new Error(`Nenhum arquivo Unreal .pak válido encontrado em: ${resolvedRoot}`);
  }

  const primaryPak = paks[0];
  const paksDir = path.dirname(primaryPak.path);
  return {
    gameRoot: resolvedRoot,
    gameName: path.basename(resolvedRoot),
    paksDir,
    paks: paks.filter(p => path.dirname(p.path).toLowerCase() === paksDir.toLowerCase())
  };
}

function classifyAsset(relPath, category) {
  const isTexOrMat = /(?:^|\/)(?:T_|MI_|M_|MAT_)|(?:_C|_N|_M|_ARM|_U|_ORM|_D|_R|_S|_Mask|_Mat|_Inst|_Physics|_Skeleton)\.uasset$/i.test(relPath);
  if (category === 'textures') return isTexOrMat;
  if (category === 'characters') {
    return !isTexOrMat && /(?:Character|Knight|Footman|Vanguard|Archer|Player|Hero|NPC|Mount|Horse|Armor|Helmet|Head|Torso|Legs|SKM_|SK_)/i.test(relPath);
  }
  if (category === 'structures') {
    return !isTexOrMat && /(?:Environment|Architecture|Building|Castle|Fort|Village|Prop|Wall|Tower|Door|Gate|Bridge|Rock|Tree|Foliage|SM_)/i.test(relPath);
  }
  if (category === 'weapons') {
    return !isTexOrMat && /(?:Weapon|Sword|Axe|Bow|Shield|Mace|Spear|Lance|Hammer|Dagger|Crossbow|Halberd)/i.test(relPath);
  }
  return true;
}

export function inspectUnrealPaks(targetPath, { query = '', category = 'all', limit = 60 } = {}) {
  const resolved = resolveUnrealPaksDir(targetPath);
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 60));
  const tokens = String(query || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
  const cat = String(category || 'all').toLowerCase().trim();

  let totalAssets = 0;
  let totalMatched = 0;
  const matched = [];
  const pakSummaries = [];

  for (const pak of resolved.paks) {
    const summary = {
      fileName: pak.fileName,
      sizeMB: pak.sizeMB,
      pakVersion: pak.version,
      encryptedIndex: pak.encryptedIndex,
      compression: pak.compression.length ? pak.compression : ['Uncompressed/Default'],
      uassetCount: 0
    };

    if (!pak.encryptedIndex && pak.indexSize > 0 && pak.indexSize <= MAX_INDEX_BYTES) {
      const fd = fs.openSync(pak.path, 'r');
      try {
        const buf = Buffer.alloc(pak.indexSize);
        fs.readSync(fd, buf, 0, pak.indexSize, pak.indexOffset);
        const text = buf.toString('latin1');
        const hits = text.match(/[A-Za-z0-9_\/\.\-]{4,}\.uasset/g) || [];
        summary.uassetCount = hits.length;
        totalAssets += hits.length;

        for (const h of hits) {
          if (!classifyAsset(h, cat)) continue;
          const lower = h.toLowerCase();
          if (tokens.length > 0 && !tokens.every(tk => lower.includes(tk))) continue;
          totalMatched++;
          if (matched.length < safeLimit) matched.push(h);
        }
      } finally {
        fs.closeSync(fd);
      }
    }
    pakSummaries.push(summary);
  }

  return {
    gameRoot: resolved.gameRoot,
    paksDir: resolved.paksDir,
    umodelAvailable: getUmodelStatus().available,
    paks: pakSummaries,
    totalUassets: totalAssets,
    category: cat,
    query: String(query || ''),
    totalMatched,
    showing: matched.length,
    assets: matched
  };
}

function candidateGameTags(pakVersion, requestedTag) {
  const clean = String(requestedTag || 'auto').trim();
  if (clean && clean.toLowerCase() !== 'auto') {
    if (!/^[a-z0-9._+-]{2,20}$/i.test(clean)) throw new Error(`Tag -game inválida: ${clean}`);
    return [clean];
  }
  if (pakVersion === 9) return ['ue4.25+', 'ue4.25', 'ue4.26', 'ue4.27'];
  if (pakVersion >= 11) return ['ue4.27', 'ue4.26', 'ue4.25+', 'ue5.0'];
  if (pakVersion === 8) return ['ue4.24', 'ue4.23', 'ue4.22', 'ue4.25'];
  return ['ue4.25+', 'ue4.25', 'ue4.27', 'ue4.22'];
}

function listFilesRecursive(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) listFilesRecursive(full, out);
    else {
      const st = fs.statSync(full);
      out.push({ path: full, sizeKB: Number((st.size / 1024).toFixed(1)), mtimeMs: st.mtimeMs });
    }
  }
  return out;
}

function resolveSafeOutDir(outDir, gameName, projectRoot) {
  const slug = String(gameName || 'unreal_game').replace(/[^a-z0-9_\-]+/gi, '_').slice(0, 48) || 'unreal_game';
  const defaultBase = path.join(projectRoot || path.join(V0ID_ROOT, 'projetos', 'global'), 'assets', 'extracted', slug);
  const chosen = outDir ? path.resolve(projectRoot || V0ID_ROOT, String(outDir)) : defaultBase;

  const allowedRoots = [V0ID_ROOT, ...(projectRoot ? [path.resolve(projectRoot)] : [])];
  const insideAllowed = allowedRoots.some(root => {
    const rel = path.relative(root, chosen);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  });
  if (!insideAllowed) {
    throw new Error(`Diretório de saída fora do workspace do V0id bloqueado por segurança: ${chosen}`);
  }
  const writeCheck = checkFileAccess(chosen, 'write');
  if (!writeCheck.allowed) throw new Error(`Escrita bloqueada: ${writeCheck.reason}`);
  return chosen;
}

export async function extractUnrealAssets({
  targetPath,
  assetPaths = [],
  gameTag = 'auto',
  format = 'gltf',
  textureFormat = 'png',
  outDir = '',
  includeAnims = false,
  aesKey = '',
  projectRoot = ''
} = {}) {
  const umodelExe = findUmodelBinary();
  if (!umodelExe) {
    throw new Error('UModel (umodel_64.exe) não encontrado em 02_plugins_automations_rules/mcp-gateway/rea-tools/umodel/.');
  }

  const list = Array.isArray(assetPaths) ? assetPaths : (typeof assetPaths === 'string' && assetPaths.trim() ? [assetPaths.trim()] : []);
  if (list.length === 0) {
    throw new Error('Informe assetPaths (lista de caminhos .uasset retornados por action: "list").');
  }
  if (list.length > MAX_BATCH_ASSETS) {
    throw new Error(`Limite de segurança: máximo de ${MAX_BATCH_ASSETS} assets por chamada (recebido ${list.length}). Extraia em lotes.`);
  }

  const safeAssets = list.map(a => {
    const clean = String(a || '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (!clean || clean.startsWith('-') || clean.includes('..') || /[\r\n\0]/.test(clean)) {
      throw new Error(`Caminho de asset inválido: ${a}`);
    }
    return clean;
  });

  const resolved = resolveUnrealPaksDir(targetPath);
  const primaryPakVersion = resolved.paks[0]?.version || 9;
  const tagsToTry = candidateGameTags(primaryPakVersion, gameTag);
  const finalOutDir = resolveSafeOutDir(outDir, resolved.gameName, projectRoot);
  fs.mkdirSync(finalOutDir, { recursive: true });

  const meshFlag = String(format).toLowerCase() === 'psk' ? '-psk' : '-gltf';
  const texNorm = String(textureFormat || 'png').toLowerCase();
  const texFlag = texNorm === 'dds' ? '-dds' : (texNorm === 'tga' ? '' : '-png');
  const cleanAes = String(aesKey || '').trim();
  if (cleanAes && !/^(?:0x)?[0-9a-fA-F]{64}$/.test(cleanAes)) {
    throw new Error('Chave AES inválida (esperado 64 dígitos hex, com ou sem prefixo 0x).');
  }

  const startMs = Date.now();
  const perAsset = [];
  let winningTag = tagsToTry[0];

  for (const asset of safeAssets) {
    let exported = false;
    let lastLog = '';
    let usedTag = winningTag;
    const tryOrder = [winningTag, ...tagsToTry.filter(t => t !== winningTag)];

    for (const tag of tryOrder) {
      const args = [
        `-path=${resolved.paksDir}`,
        `-game=${tag}`,
        ...(includeAnims ? [] : ['-noanim']),
        '-export',
        meshFlag,
        ...(texFlag ? [texFlag] : []),
        ...(cleanAes ? [`-aes=${cleanAes}`] : []),
        `-out=${finalOutDir}`,
        asset
      ];
      try {
        const { stdout, stderr } = await execFileAsync(umodelExe, args, {
          cwd: UMODEL_DIR,
          timeout: 120000,
          maxBuffer: 8 * 1024 * 1024,
          windowsHide: true
        });
        const combined = [stdout, stderr].filter(Boolean).join('\n');
        lastLog = combined;
        const m = combined.match(/Exported\s+(\d+)\/(\d+)\s+objects/i);
        const count = m ? Number(m[1]) : 0;
        const hasFatal = /\*\*\*\s*ERROR:|ERROR:\s+unknown game tag/i.test(combined);
        if (!hasFatal && count > 0) {
          exported = true;
          usedTag = tag;
          winningTag = tag;
          perAsset.push({ asset, ok: true, gameTag: tag, exportedObjects: count });
          break;
        }
        if (!hasFatal && count === 0) {
          perAsset.push({ asset, ok: false, gameTag: tag, exportedObjects: 0, note: 'Pacote sem objetos exportáveis (ex: asset de dados/blueprint, não malha/textura).' });
          exported = true;
          break;
        }
      } catch (err) {
        lastLog = [err.stdout, err.stderr, err.message].filter(Boolean).join('\n');
      }
    }

    if (!exported) {
      perAsset.push({
        asset,
        ok: false,
        gameTag: usedTag,
        error: lastLog.split(/\r?\n/).filter(l => /ERROR|appMalloc|Serialize/i.test(l)).slice(0, 3).join(' | ') || lastLog.slice(-300)
      });
    }
  }

  const allFiles = listFilesRecursive(finalOutDir)
    .filter(f => f.mtimeMs >= startMs - 2000)
    .map(f => ({
      file: path.relative(finalOutDir, f.path),
      fullPath: f.path,
      sizeKB: f.sizeKB
    }));

  const meshes = allFiles.filter(f => /\.(?:gltf|glb|psk|pskx)$/i.test(f.file));
  const textures = allFiles.filter(f => /\.(?:png|tga|dds|hdr)$/i.test(f.file));

  return {
    success: perAsset.some(r => r.ok),
    gameTagUsed: winningTag,
    paksDir: resolved.paksDir,
    outDir: finalOutDir,
    results: perAsset,
    exportedCounts: {
      totalFiles: allFiles.length,
      meshes: meshes.length,
      textures: textures.length
    },
    meshes,
    textures: textures.slice(0, 40)
  };
}

export const UNREAL_ASSET_TOOL_DEFINITION = {
  type: 'function',
  function: {
    name: 'unreal_asset_extractor',
    description: '[UModel 64-bit integrado ao V0id] Lista e extrai modelos 3D (.gltf / .psk), esqueletos e texturas PBR (.png / .dds) diretamente de pacotes Unreal Engine (.pak / .uasset) ou atalhos Steam (.url) para o workspace do V0id (prontos para Blender/Godot).',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['status', 'list', 'extract'],
          description: 'status: verifica UModel; list: lista assets .uasset dentro do .pak filtrando por categoria/busca; extract: exporta os assets escolhidos para .gltf/.psk + .png'
        },
        targetPath: {
          type: 'string',
          description: 'Caminho absoluto da pasta do jogo, pasta Paks, arquivo .pak ou atalho Steam .url'
        },
        category: {
          type: 'string',
          enum: ['all', 'characters', 'structures', 'weapons', 'textures'],
          description: 'Para action=list: filtra por personagens/armaduras, estruturas/cenário, armas/escudos ou texturas (padrão: all)'
        },
        query: {
          type: 'string',
          description: 'Para action=list: palavras-chave separadas por espaço (ex: "knight helmet", "castle tower", "sword")'
        },
        limit: {
          type: 'number',
          description: 'Para action=list: máximo de resultados retornados (padrão: 60, máx: 200)'
        },
        assetPaths: {
          type: 'array',
          items: { type: 'string' },
          description: 'Para action=extract: lista de 1 a 25 caminhos .uasset exatos retornados por action=list'
        },
        format: {
          type: 'string',
          enum: ['gltf', 'psk'],
          description: 'Para action=extract: formato 3D de saída — gltf (padrão, abre direto no Blender/Godot) ou psk (ActorX)'
        },
        textureFormat: {
          type: 'string',
          enum: ['png', 'tga', 'dds'],
          description: 'Para action=extract: formato das texturas (padrão: png)'
        },
        gameTag: {
          type: 'string',
          description: 'Opcional: versão Unreal para o UModel (ex: "auto", "ue4.25+", "ue4.27", "ue5.0"). Padrão: "auto"'
        },
        outDir: {
          type: 'string',
          description: 'Opcional: pasta relativa dentro do projeto/V0id para salvar os arquivos extraídos'
        },
        includeAnims: {
          type: 'boolean',
          description: 'Opcional: incluir animações (padrão: false, evita falhas em jogos com ACL)'
        },
        aesKey: {
          type: 'string',
          description: 'Opcional: chave AES 64-hex caso o .pak seja criptografado'
        }
      },
      required: ['action']
    }
  }
};

export async function handleUnrealAssetTool(args = {}) {
  const action = String(args.action || 'status').toLowerCase().trim();
  if (action === 'status') {
    return JSON.stringify(getUmodelStatus(), null, 2);
  }
  if (action === 'list') {
    return JSON.stringify(inspectUnrealPaks(args.targetPath, {
      query: args.query,
      category: args.category,
      limit: args.limit
    }), null, 2);
  }
  if (action === 'extract') {
    return JSON.stringify(await extractUnrealAssets({
      targetPath: args.targetPath,
      assetPaths: args.assetPaths,
      gameTag: args.gameTag,
      format: args.format,
      textureFormat: args.textureFormat,
      outDir: args.outDir,
      includeAnims: args.includeAnims === true,
      aesKey: args.aesKey,
      projectRoot: args.projectRoot
    }), null, 2);
  }
  return JSON.stringify({ error: `Ação inválida para unreal_asset_extractor: ${action}. Use status, list ou extract.` });
}
