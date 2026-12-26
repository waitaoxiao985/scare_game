/**
 * Syncs existing 90s Blender GLB models, real OGG audio, and folklore decals
 * from the web repo into godot-client/assets/ so Godot 4.8 can natively import them.
 *
 * Automatically decodes EXT_meshopt_compression (and converts EXT_texture_webp to PNG)
 * into clean standard GLB files inside godot-client/assets/models/ without touching public/models/.
 */
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const GODOT_ASSETS = path.join(ROOT, 'godot-client', 'assets');

function findGltfTransformNodeModules() {
  const localPkg = path.join(ROOT, 'node_modules', '@gltf-transform', 'core', 'package.json');
  if (fs.existsSync(localPkg)) {
    return path.join(ROOT, 'node_modules');
  }
  const npmCache = execSync('npm config get cache', { encoding: 'utf8' }).trim();
  const npxDir = path.join(npmCache, '_npx');
  if (fs.existsSync(npxDir)) {
    for (const entry of fs.readdirSync(npxDir)) {
      const candidate = path.join(npxDir, entry, 'node_modules');
      if (fs.existsSync(path.join(candidate, '@gltf-transform', 'core', 'package.json'))) {
        return candidate;
      }
    }
  }
  return null;
}

async function importFromDir(nodeModulesDir, pkgName) {
  const req = createRequire(path.join(nodeModulesDir, '__resolver__.cjs'));
  const resolved = req.resolve(pkgName);
  return import(pathToFileURL(resolved).href);
}

function copyDir(src, dst) {
  if (!fs.existsSync(src)) return 0;
  fs.mkdirSync(dst, { recursive: true });
  let count = 0;
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      count += copyDir(s, d);
    } else if (entry.isFile()) {
      const needCopy =
        !fs.existsSync(d) ||
        fs.statSync(s).size !== fs.statSync(d).size ||
        fs.statSync(s).mtimeMs > fs.statSync(d).mtimeMs;
      if (needCopy) {
        fs.copyFileSync(s, d);
      }
      count += 1;
    }
  }
  return count;
}

async function syncAndDecodeModels() {
  const srcModels = path.join(ROOT, 'public', 'models');
  const dstModels = path.join(GODOT_ASSETS, 'models');
  fs.mkdirSync(dstModels, { recursive: true });

  // Copy non-glb files (e.g. char_chenmo_variant_*.png)
  let nonGlbCount = 0;
  const texSrc = path.join(srcModels, 'textures');
  if (fs.existsSync(texSrc)) {
    nonGlbCount = copyDir(texSrc, path.join(dstModels, 'textures'));
  }

  let io = null;
  let sharp = null;
  const nmDir = findGltfTransformNodeModules();
  if (nmDir) {
    const core = await importFromDir(nmDir, '@gltf-transform/core');
    const exts = await importFromDir(nmDir, '@gltf-transform/extensions');
    const meshopt = await importFromDir(nmDir, 'meshoptimizer');
    await meshopt.MeshoptDecoder.ready;
    const registeredExts = [
      exts.EXTMeshoptCompression,
      exts.EXTTextureWebP,
      exts.KHRMaterialsEmissiveStrength,
      exts.KHRMaterialsSpecular,
    ].filter(Boolean);
    io = new core.NodeIO()
      .registerExtensions(registeredExts)
      .registerDependencies({ 'meshopt.decoder': meshopt.MeshoptDecoder });
    try {
      const sharpMod = await importFromDir(nmDir, 'sharp');
      sharp = sharpMod.default ?? sharpMod;
    } catch {
      sharp = null;
    }
  }

  const glbFiles = fs.readdirSync(srcModels).filter((f) => f.endsWith('.glb')).sort();
  let decodedCount = 0;
  let copiedCount = 0;

  for (const f of glbFiles) {
    const srcPath = path.join(srcModels, f);
    const dstPath = path.join(dstModels, f);
    const buf = fs.readFileSync(srcPath);
    const hasMeshopt = buf.includes('EXT_meshopt_compression');
    const hasWebp = buf.includes('EXT_texture_webp');

    if ((hasMeshopt || hasWebp) && !io) {
      // Never overwrite an already-decoded clean Godot GLB with a raw meshopt/webp file
      if (fs.existsSync(dstPath)) {
        const dstBuf = fs.readFileSync(dstPath);
        if (!dstBuf.includes('EXT_meshopt_compression') && !dstBuf.includes('EXT_texture_webp')) {
          copiedCount += 1;
          continue;
        }
      }
      console.warn(`[sync-godot-assets] Warning: @gltf-transform unavailable to decode ${f}`);
      fs.copyFileSync(srcPath, dstPath);
      copiedCount += 1;
    } else if ((hasMeshopt || hasWebp) && io) {
      const doc = await io.readBinary(new Uint8Array(buf));
      // Strip meshopt extension so Godot 4.8 natively imports standard GLB buffers
      for (const ext of doc.getRoot().listExtensionsUsed()) {
        const name = ext.extensionName;
        if (name === 'EXT_meshopt_compression') {
          ext.dispose();
        }
      }
      if (hasWebp && sharp) {
        for (const tex of doc.getRoot().listTextures()) {
          if (tex.getMimeType() === 'image/webp') {
            const imgBytes = tex.getImage();
            if (imgBytes) {
              const pngBuf = await sharp(Buffer.from(imgBytes)).png().toBuffer();
              tex.setImage(new Uint8Array(pngBuf));
              tex.setMimeType('image/png');
            }
          }
        }
        for (const ext of doc.getRoot().listExtensionsUsed()) {
          if (ext.extensionName === 'EXT_texture_webp') {
            ext.dispose();
          }
        }
      }
      const outBin = await io.writeBinary(doc);
      fs.writeFileSync(dstPath, Buffer.from(outBin));
      // Remove stale failed .import sidecar so Godot cleanly re-imports decoded GLB
      const staleImport = `${dstPath}.import`;
      if (fs.existsSync(staleImport)) {
        const txt = fs.readFileSync(staleImport, 'utf8');
        if (txt.includes('valid=false')) {
          fs.unlinkSync(staleImport);
        }
      }
      decodedCount += 1;
    } else {
      fs.copyFileSync(srcPath, dstPath);
      copiedCount += 1;
    }
  }

  return { totalGlb: glbFiles.length, decodedCount, copiedCount, nonGlbCount, sharp };
}

function clearStaleImport(filePath) {
  const sidecar = `${filePath}.import`;
  if (fs.existsSync(sidecar)) {
    const txt = fs.readFileSync(sidecar, 'utf8');
    if (txt.includes('valid=false')) {
      fs.unlinkSync(sidecar);
    }
  }
}

/**
 * Exact Node port of `bakeSeamlessPlasterTile` from `src/scene/wallPlasterTextures.ts`:
 * - Crops lower 47% (`cropY = Math.round(srcH * 0.53)`) to exclude upper UV-bake bleed & brick strip
 * - Builds vertically seamless 512x512 tile (top normal, bottom vertically mirrored; G inverted for normal map)
 * - Applies toroidal horizontal half-shift + 128px cosine cross-fade across center seam
 */
async function bakeSeamlessPlasterWithSharp(sharp, srcPath, dstPath, isNormalMap) {
  const size = 512;
  const half = size >> 1;
  const meta = await sharp(srcPath).metadata();
  const srcW = meta.width;
  const srcH = meta.height;
  const cropY = Math.round(srcH * 0.53);
  const cropH = Math.max(16, srcH - cropY);

  const topBuf = await sharp(srcPath)
    .extract({ left: 0, top: cropY, width: srcW, height: cropH })
    .resize(size, half, { fit: 'fill', kernel: 'cubic' })
    .removeAlpha()
    .raw()
    .toBuffer();

  const vBuf = Buffer.allocUnsafe(size * size * 3);
  topBuf.copy(vBuf, 0, 0, size * half * 3);
  for (let y = half; y < size; y++) {
    const srcRow = (size - 1 - y) * size * 3;
    const dstRow = y * size * 3;
    for (let x = 0; x < size; x++) {
      const si = srcRow + x * 3;
      const di = dstRow + x * 3;
      vBuf[di] = topBuf[si];
      vBuf[di + 1] = isNormalMap ? 255 - topBuf[si + 1] : topBuf[si + 1];
      vBuf[di + 2] = topBuf[si + 2];
    }
  }

  const outBuf = Buffer.allocUnsafe(size * size * 3);
  for (let y = 0; y < size; y++) {
    const rowOff = y * size * 3;
    vBuf.copy(outBuf, rowOff, rowOff + half * 3, rowOff + size * 3);
    vBuf.copy(outBuf, rowOff + half * 3, rowOff, rowOff + half * 3);
  }

  const blendHalf = 64;
  const xStart = half - blendHalf;
  const blendW = blendHalf * 2;
  const weights = new Float32Array(blendW);
  for (let bx = 0; bx < blendW; bx++) {
    const t = (bx - blendHalf) / blendHalf;
    weights[bx] = 0.5 * (1 + Math.cos(Math.PI * t));
  }
  for (let y = 0; y < size; y++) {
    const rowOff = y * size * 3;
    for (let bx = 0; bx < blendW; bx++) {
      const w = weights[bx];
      const inv = 1 - w;
      const idx = rowOff + (xStart + bx) * 3;
      outBuf[idx] = Math.round(outBuf[idx] * inv + vBuf[idx] * w);
      outBuf[idx + 1] = Math.round(outBuf[idx + 1] * inv + vBuf[idx + 1] * w);
      outBuf[idx + 2] = Math.round(outBuf[idx + 2] * inv + vBuf[idx + 2] * w);
    }
  }

  await sharp(outBuf, { raw: { width: size, height: size, channels: 3 } })
    .png()
    .toFile(dstPath);
}

function bakeSeamlessPlasterWithPython(srcPath, dstPath, isNormalMap) {
  const pyCode = [
    'import math, sys',
    'from PIL import Image',
    'src_path, dst_path, is_nrm = sys.argv[1], sys.argv[2], sys.argv[3] == "1"',
    'size, half = 512, 256',
    'im = Image.open(src_path).convert("RGB")',
    'w, h = im.size',
    'crop_y = round(h * 0.53)',
    'crop_h = max(16, h - crop_y)',
    'top = im.crop((0, crop_y, w, crop_y + crop_h)).resize((size, half), Image.BICUBIC)',
    'top_bytes = top.tobytes()',
    'v_buf = bytearray(size * size * 3)',
    'v_buf[:size * half * 3] = top_bytes',
    'for y in range(half, size):',
    '    srow = (size - 1 - y) * size * 3',
    '    drow = y * size * 3',
    '    if is_nrm:',
    '        for x in range(size):',
    '            si = srow + x * 3; di = drow + x * 3',
    '            v_buf[di] = top_bytes[si]',
    '            v_buf[di + 1] = 255 - top_bytes[si + 1]',
    '            v_buf[di + 2] = top_bytes[si + 2]',
    '    else:',
    '        v_buf[drow:drow + size * 3] = top_bytes[srow:srow + size * 3]',
    'out = bytearray(size * size * 3)',
    'for y in range(size):',
    '    ro = y * size * 3',
    '    out[ro:ro + half * 3] = v_buf[ro + half * 3:ro + size * 3]',
    '    out[ro + half * 3:ro + size * 3] = v_buf[ro:ro + half * 3]',
    'bh = 64; xs = half - bh; bw = bh * 2',
    'ws = [0.5 * (1.0 + math.cos(math.pi * ((bx - bh) / bh))) for bx in range(bw)]',
    'for y in range(size):',
    '    ro = y * size * 3',
    '    for bx in range(bw):',
    '        w_ = ws[bx]; inv = 1.0 - w_; idx = ro + (xs + bx) * 3',
    '        out[idx] = round(out[idx] * inv + v_buf[idx] * w_)',
    '        out[idx + 1] = round(out[idx + 1] * inv + v_buf[idx + 1] * w_)',
    '        out[idx + 2] = round(out[idx + 2] * inv + v_buf[idx + 2] * w_)',
    'Image.frombytes("RGB", (size, size), bytes(out)).save(dst_path, "PNG")',
  ].join('\n');
  execFileSync('python', ['-c', pyCode, srcPath, dstPath, isNormalMap ? '1' : '0'], {
    stdio: 'inherit',
  });
}

async function syncWallPlasterTextures(sharp) {
  const srcTexDir = path.join(ROOT, 'src', 'assets', 'textures');
  const dstTexDir = path.join(GODOT_ASSETS, 'textures');
  fs.mkdirSync(dstTexDir, { recursive: true });

  const specs = [
    { src: 'wall_plaster_albedo.jpg', seamless: 'wall_plaster_seamless_albedo.png', isNormal: false },
    { src: 'wall_plaster_normal.jpg', seamless: 'wall_plaster_seamless_normal.png', isNormal: true },
    { src: 'wall_plaster_roughness.jpg', seamless: 'wall_plaster_seamless_roughness.png', isNormal: false },
  ];

  let syncedRaw = 0;
  let bakedSeamless = 0;

  for (const spec of specs) {
    const srcPath = path.join(srcTexDir, spec.src);
    if (!fs.existsSync(srcPath)) {
      console.warn(`[sync-godot-assets] Missing wall plaster texture: ${srcPath}`);
      continue;
    }
    const rawDst = path.join(dstTexDir, spec.src);
    const needCopy =
      !fs.existsSync(rawDst) ||
      fs.statSync(srcPath).size !== fs.statSync(rawDst).size ||
      fs.statSync(srcPath).mtimeMs > fs.statSync(rawDst).mtimeMs;
    if (needCopy) {
      fs.copyFileSync(srcPath, rawDst);
    }
    clearStaleImport(rawDst);
    syncedRaw += 1;

    const seamlessDst = path.join(dstTexDir, spec.seamless);
    if (sharp) {
      await bakeSeamlessPlasterWithSharp(sharp, srcPath, seamlessDst, spec.isNormal);
    } else {
      bakeSeamlessPlasterWithPython(srcPath, seamlessDst, spec.isNormal);
    }
    clearStaleImport(seamlessDst);
    bakedSeamless += 1;
  }

  return { syncedRaw, bakedSeamless };
}

function findFfmpegExecutable() {
  const candidates = [];
  if (process.env.FFMPEG_EXE) {
    candidates.push(process.env.FFMPEG_EXE);
  }
  candidates.push('ffmpeg');

  // Scan Windows WinGet Gyan.FFmpeg package directory if present
  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    const wingetPkgs = path.join(localAppData, 'Microsoft', 'WinGet', 'Packages');
    if (fs.existsSync(wingetPkgs)) {
      for (const pkg of fs.readdirSync(wingetPkgs)) {
        if (!pkg.toLowerCase().includes('ffmpeg')) continue;
        const pkgDir = path.join(wingetPkgs, pkg);
        try {
          for (const sub of fs.readdirSync(pkgDir, { withFileTypes: true })) {
            if (!sub.isDirectory()) continue;
            const exe = path.join(pkgDir, sub.name, 'bin', 'ffmpeg.exe');
            if (fs.existsSync(exe)) candidates.push(exe);
          }
          const directExe = path.join(pkgDir, 'bin', 'ffmpeg.exe');
          if (fs.existsSync(directExe)) candidates.push(directExe);
        } catch {
          // Ignore unreadable entries
        }
      }
    }
  }

  candidates.push('C:/ffmpeg/bin/ffmpeg.exe');

  for (const bin of candidates) {
    try {
      execFileSync(bin, ['-version'], { stdio: 'ignore' });
      return bin;
    } catch {
      // Try next candidate
    }
  }
  return null;
}

/**
 * Incrementally syncs the original dark title BGM (`src/assets/audio/title_bgm_404.mp3`)
 * into `godot-client/assets/audio/title_bgm_404.ogg` via local ffmpeg post-processing
 * (Vorbis transcode only, zero synthesis). Falls back to copying `.mp3` if ffmpeg is absent.
 */
function syncTitleBgmAudio() {
  const srcMp3 = path.join(ROOT, 'src', 'assets', 'audio', 'title_bgm_404.mp3');
  if (!fs.existsSync(srcMp3)) {
    console.warn(`[sync-godot-assets] Missing original title BGM: ${srcMp3}`);
    return { mode: 'missing', file: '' };
  }

  const dstAudioDir = path.join(GODOT_ASSETS, 'audio');
  fs.mkdirSync(dstAudioDir, { recursive: true });
  const dstOgg = path.join(dstAudioDir, 'title_bgm_404.ogg');
  const srcStat = fs.statSync(srcMp3);

  const ffmpeg = findFfmpegExecutable();
  if (ffmpeg) {
    const needTranscode =
      !fs.existsSync(dstOgg) ||
      fs.statSync(dstOgg).size === 0 ||
      srcStat.mtimeMs > fs.statSync(dstOgg).mtimeMs;
    if (needTranscode) {
      execFileSync(
        ffmpeg,
        ['-y', '-loglevel', 'error', '-i', srcMp3, '-vn', '-c:a', 'libvorbis', '-q:a', '5', dstOgg],
        { stdio: 'inherit' }
      );
    }
    clearStaleImport(dstOgg);
    return { mode: needTranscode ? 'transcoded_ogg' : 'cached_ogg', file: 'title_bgm_404.ogg' };
  }

  // Fallback when ffmpeg is unavailable: copy original MP3 without touching existing OGG
  const dstMp3 = path.join(dstAudioDir, 'title_bgm_404.mp3');
  const needCopy =
    !fs.existsSync(dstMp3) ||
    fs.statSync(dstMp3).size !== srcStat.size ||
    srcStat.mtimeMs > fs.statSync(dstMp3).mtimeMs;
  if (needCopy) {
    fs.copyFileSync(srcMp3, dstMp3);
  }
  clearStaleImport(dstMp3);
  console.warn('[sync-godot-assets] ffmpeg not found; synced fallback title_bgm_404.mp3');
  return { mode: 'fallback_mp3', file: 'title_bgm_404.mp3' };
}

/**
 * Incrementally syncs original cover / opening-act key art (`src/assets/images/cover_*.jpg`)
 * into `godot-client/assets/images/` without removing any existing Godot assets.
 */
function syncOriginalImages() {
  const srcImgDir = path.join(ROOT, 'src', 'assets', 'images');
  const dstImgDir = path.join(GODOT_ASSETS, 'images');
  const count = copyDir(srcImgDir, dstImgDir);
  if (fs.existsSync(dstImgDir)) {
    for (const entry of fs.readdirSync(dstImgDir, { withFileTypes: true })) {
      if (entry.isFile() && !entry.name.endsWith('.import')) {
        clearStaleImport(path.join(dstImgDir, entry.name));
      }
    }
  }
  return count;
}

async function main() {
  const modelStats = await syncAndDecodeModels();
  const wallShellPath = path.join(GODOT_ASSETS, 'models', 'wall_plaster_shell.glb');
  if (!fs.existsSync(wallShellPath)) {
    throw new Error(`[sync-godot-assets] Missing synced wall shell GLB: ${wallShellPath}`);
  }
  const plasterStats = await syncWallPlasterTextures(modelStats.sharp);
  const audioCount = copyDir(
    path.join(ROOT, 'public', 'audio'),
    path.join(GODOT_ASSETS, 'audio')
  );
  const titleBgmStats = syncTitleBgmAudio();
  const decalsCount = copyDir(
    path.join(ROOT, 'src', 'assets', 'textures', 'decals'),
    path.join(GODOT_ASSETS, 'decals')
  );
  const imagesCount = syncOriginalImages();

  console.log(
    `[sync-godot-assets] GLB=${modelStats.totalGlb} (decoded=${modelStats.decodedCount}, raw=${modelStats.copiedCount}), textures=${modelStats.nonGlbCount}, wallPlaster=(raw=${plasterStats.syncedRaw}, seamless=${plasterStats.bakedSeamless}), audio=${audioCount}, titleBgm=${titleBgmStats.file}(${titleBgmStats.mode}), decals=${decalsCount}, images=${imagesCount}`
  );
}

main().catch((err) => {
  console.error('[sync-godot-assets] Failed:', err);
  process.exit(1);
});
