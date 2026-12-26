#!/usr/bin/env node
/**
 * Idempotent Free CC0 AAA Asset Pipeline for 《幸福里 404》 Godot 4.8 Forward+ Client
 *
 * Fetches:
 *  1. 23 Poly Haven CC0 1K GLTF models (+ full PBR textures & .bin) -> godot-client/assets/cc0_models/<id>/
 *  2. 6 AmbientCG CC0 1K-PNG leaking/grime decals (Color RGB + Opacity A -> RGBA albedo, + NormalGL, Roughness) -> godot-client/assets/cc0_decals/
 *  3. Realistic 512x512 1999 chrome-reflector optical flashlight projector -> godot-client/assets/textures/flashlight_projector.png
 *  4. Runs Godot 4.8 headless --import and probes exact combined AABBs + submeshes -> godot-client/data/cc0_asset_manifest.json
 *
 * Strictly leaves public/models/, godot-client/assets/models/, src/, and all .gd/.gdshader files untouched.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const GODOT_DIR = path.join(REPO_ROOT, 'godot-client');
const MODELS_DIR = path.join(GODOT_DIR, 'assets', 'cc0_models');
const DECALS_DIR = path.join(GODOT_DIR, 'assets', 'cc0_decals');
const HDRIS_DIR = path.join(GODOT_DIR, 'assets', 'cc0_hdris');
const TEXTURES_DIR = path.join(GODOT_DIR, 'assets', 'textures');
const EXT_TEXTURES_DIR = path.join(TEXTURES_DIR, 'cc0_exterior');
const FLASHLIGHT_OUT = path.join(TEXTURES_DIR, 'flashlight_projector.png');
const MANIFEST_OUT = path.join(GODOT_DIR, 'data', 'cc0_asset_manifest.json');

const DEFAULT_GODOT_BIN =
  process.env.GODOT_BIN || 'F:\\Godot\\4.8-stable\\Godot_v4.8-stable_win64_console.exe';
const USER_AGENT = 'Xingfuli404-CC0AssetPipeline/1.0 (https://github.com/xingfuli404)';

const POLYHAVEN_MODEL_IDS = [
  // Corridor Pipes, Cables & Fixtures
  'modular_pipes',
  'modular_electric_cables',
  'caged_hanging_light',
  'mounted_fluorescent_lights',
  'fire_alarm',
  'power_box_01',
  // 1999 Lived-in Corridor & Tenement Clutter
  'small_lpg_tank',
  'trashbag',
  'korean_fire_extinguisher_01',
  'cardboard_box_01',
  'plastic_crate_01',
  'metal_trash_can',
  'wooden_broom',
  'wooden_ladder',
  'wicker_basket_01',
  'compost_bags',
  'vintage_suitcase',
  'wheelchair_01',
  // Duty Office (传达室) & 90s Details
  'plastic_thermos',
  'retro_multimeter',
  'wall_clock',
  'vintage_radio_transceiver',
  'brass_candleholders',
  // 1F Diegetic Barriers: Structural & Sightline Depth (6)
  'modular_chainlink_fence',
  'rollershutter_door',
  'rollershutter_window_01',
  'modular_industrial_pipes_01',
  'modular_metal_gutter',
  'industrial_caged_sconce',
  // 1F Diegetic Barriers: Barricade & Eviction Clutter (9)
  'cement_bag',
  'hand_truck',
  'worn_metal_rack',
  'old_bed_frame',
  'wooden_crate_02',
  'plastic_crate_02',
  'Barrel_02',
  'old_tyre',
  'compost_bag_02',
  // 1F Diegetic Barriers: Utility & Tenement Details (3)
  'utility_box_01',
  'crowbar_01',
  'rubber_boots',
  // 1F Exterior World: Courtyard Vegetation & Shrubs (5, lightweight 1K GLTF)
  'shrub_02',
  'shrub_03',
  'shrub_04',
  'fern_02',
  'weed_plant_02',
  // 1F Exterior World: Courtyard & Street Props (11, lightweight 1K GLTF)
  'street_lamp_01',
  'street_lamp_02',
  'security_light',
  'painted_wooden_bench',
  'concrete_road_barrier_02',
  'covered_car',
  'exterior_aircon_unit',
  'large_iron_gate',
  'utility_box_02',
  'barrel_stove',
  'planter_box_01',
];

const POLYHAVEN_HDRI_IDS = [
  'kloppenheim_07_puresky',
  'qwantani_night_puresky',
];

const POLYHAVEN_TEXTURE_IDS = [
  'worn_asphalt',
  'red_brick_plaster_patch_02',
  'concrete_pavement',
  'rusty_corrugated_iron',
];

const AMBIENTCG_DECAL_IDS = [
  // Requested wet-drip seepage decals (Displacement + Color -> crisp RGBA grime streaks)
  'Leaking012A',
  'Leaking013A',
  'Leaking016A',
  'Leaking017A',
  'Leaking018A',
  'Leaking019A',
  // Bonus native Color+Opacity photogrammetry wall stain & baseboard grime decals
  'Leaking001',
  'Leaking003',
  'Leaking006',
  'Leaking009',
  // 1F Ground Drains, Cracks & Additional Wall Seepage (6)
  'ManholeCover006',
  'ManholeCover008',
  'AsphaltDamage001',
  'Leaking004',
  'Leaking005',
  'Leaking008',
];

const args = new Set(process.argv.slice(2));
const FORCE = args.has('--force');
const SKIP_GODOT = args.has('--skip-godot');
const ONLY_MANIFEST = args.has('--only-manifest');
const ONLY_FLASHLIGHT = args.has('--only-flashlight');

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function md5File(filePath) {
  const hash = crypto.createHash('md5');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function isFileValid(filePath, expectedSize, expectedMd5) {
  if (FORCE) return false;
  if (!fs.existsSync(filePath)) return false;
  const st = fs.statSync(filePath);
  if (!st.isFile() || st.size === 0) return false;
  if (typeof expectedSize === 'number' && expectedSize > 0 && st.size !== expectedSize) {
    return false;
  }
  if (expectedMd5 && md5File(filePath) !== expectedMd5) {
    return false;
  }
  return true;
}

async function fetchWithRetry(url, options = {}, retries = 3) {
  let lastErr = null;
  for (let attempt = 1; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90_000);
    try {
      const res = await fetch(url, {
        redirect: 'follow',
        ...options,
        headers: {
          'User-Agent': USER_AGENT,
          ...(options.headers || {}),
        },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText} for ${url}`);
      }
      return res;
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt < retries) {
        const delayMs = 800 * attempt * attempt;
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }
  throw lastErr;
}

async function downloadFile(url, destPath, expectedSize = null, expectedMd5 = null) {
  if (isFileValid(destPath, expectedSize, expectedMd5)) {
    return { skipped: true, bytes: fs.statSync(destPath).size };
  }
  ensureDir(path.dirname(destPath));
  const res = await fetchWithRetry(url);
  const buf = Buffer.from(await res.arrayBuffer());
  if (expectedMd5) {
    const actualMd5 = crypto.createHash('md5').update(buf).digest('hex');
    if (actualMd5 !== expectedMd5) {
      throw new Error(`MD5 mismatch for ${url}: expected ${expectedMd5}, got ${actualMd5}`);
    }
  }
  const tmpPath = `${destPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, buf);
  fs.renameSync(tmpPath, destPath);
  return { skipped: false, bytes: buf.length };
}

async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let nextIdx = 0;
  async function runner() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) return;
      results[idx] = await worker(items[idx], idx);
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => runner());
  await Promise.all(workers);
  return results;
}

// ============================================================================
// 1. Poly Haven CC0 Models
// ============================================================================

async function fetchSinglePolyHavenModel(id) {
  const apiUrl = `https://api.polyhaven.com/files/${id}`;
  const modelDir = path.join(MODELS_DIR, id);
  ensureDir(modelDir);

  try {
    const res = await fetchWithRetry(apiUrl);
    const data = await res.json();
    const gltfEntry = data?.gltf?.['1k']?.gltf;
    if (!gltfEntry || !gltfEntry.url) {
      throw new Error(`No data.gltf['1k'].gltf entry found in Poly Haven API response`);
    }

    const gltfFilename = path.basename(new URL(gltfEntry.url).pathname);
    const filesToFetch = [
      {
        relPath: gltfFilename,
        url: gltfEntry.url,
        size: gltfEntry.size,
        md5: gltfEntry.md5,
      },
    ];

    if (gltfEntry.include && typeof gltfEntry.include === 'object') {
      for (const [relPath, meta] of Object.entries(gltfEntry.include)) {
        if (!meta?.url) continue;
        // Guard against any path traversal
        const normalizedRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
        if (normalizedRel.includes('..')) {
          throw new Error(`Unsafe relative path in include map: ${relPath}`);
        }
        filesToFetch.push({
          relPath: normalizedRel,
          url: meta.url,
          size: meta.size,
          md5: meta.md5,
        });
      }
    }

    let downloaded = 0;
    let skipped = 0;
    let totalBytes = 0;

    await runPool(filesToFetch, 4, async (item) => {
      const destPath = path.join(modelDir, ...item.relPath.split('/'));
      const out = await downloadFile(item.url, destPath, item.size, item.md5);
      if (out.skipped) skipped++;
      else downloaded++;
      totalBytes += out.bytes;
    });

    console.log(
      `[PolyHaven] OK ${id} -> ${gltfFilename} (${downloaded} downloaded, ${skipped} cached, ${(
        totalBytes /
        1024 /
        1024
      ).toFixed(2)} MB)`
    );
    return {
      id,
      ok: true,
      gltfFilename,
      resPath: `res://assets/cc0_models/${id}/${gltfFilename}`,
      fileCount: filesToFetch.length,
    };
  } catch (err) {
    console.warn(`[PolyHaven] WARN failed ${id}: ${err.message}`);
    return { id, ok: false, error: err.message };
  }
}

async function fetchAllPolyHavenModels() {
  ensureDir(MODELS_DIR);
  console.log(`\n=== [1/4] Poly Haven CC0 Models (${POLYHAVEN_MODEL_IDS.length} targets) ===`);
  const results = await runPool(POLYHAVEN_MODEL_IDS, 4, fetchSinglePolyHavenModel);
  const okCount = results.filter((r) => r.ok).length;
  console.log(`[PolyHaven] Summary: ${okCount}/${POLYHAVEN_MODEL_IDS.length} models ready.`);
  return results;
}

// ============================================================================
// 1b. Poly Haven CC0 Night Sky HDRIs (1K .hdr)
// ============================================================================

async function fetchSinglePolyHavenHdri(id) {
  const apiUrl = `https://api.polyhaven.com/files/${id}`;
  ensureDir(HDRIS_DIR);
  try {
    const res = await fetchWithRetry(apiUrl);
    const data = await res.json();
    const hdrEntry = data?.hdri?.['1k']?.hdr;
    if (!hdrEntry?.url) {
      throw new Error(`No data.hdri['1k'].hdr entry found`);
    }
    const filename = `${id}_1k.hdr`;
    const destPath = path.join(HDRIS_DIR, filename);
    const out = await downloadFile(hdrEntry.url, destPath, hdrEntry.size, hdrEntry.md5);
    console.log(
      `[PolyHaven HDRI] ${out.skipped ? 'CACHED' : 'OK'} ${id} -> ${filename} (${(
        out.bytes /
        1024 /
        1024
      ).toFixed(2)} MB)`
    );
    return { id, ok: true, filename, resPath: `res://assets/cc0_hdris/${filename}` };
  } catch (err) {
    console.warn(`[PolyHaven HDRI] WARN failed ${id}: ${err.message}`);
    return { id, ok: false, error: err.message };
  }
}

async function fetchAllPolyHavenHdris() {
  ensureDir(HDRIS_DIR);
  console.log(`\n=== [1b/4] Poly Haven CC0 Night Sky HDRIs (${POLYHAVEN_HDRI_IDS.length} targets) ===`);
  const results = await runPool(POLYHAVEN_HDRI_IDS, 2, fetchSinglePolyHavenHdri);
  const okCount = results.filter((r) => r.ok).length;
  console.log(`[PolyHaven HDRI] Summary: ${okCount}/${POLYHAVEN_HDRI_IDS.length} HDRIs ready.`);
  return results;
}

// ============================================================================
// 1c. Poly Haven CC0 1K Exterior PBR Textures (Diffuse, nor_gl, Rough, arm)
// ============================================================================

const POLYHAVEN_TEX_MAP_SLOTS = [
  { apiKey: 'Diffuse', outSuffix: 'albedo.jpg' },
  { apiKey: 'nor_gl', outSuffix: 'normal.jpg' },
  { apiKey: 'Rough', outSuffix: 'roughness.jpg' },
  { apiKey: 'arm', outSuffix: 'arm.jpg' },
];

async function fetchSinglePolyHavenTexture(id) {
  const apiUrl = `https://api.polyhaven.com/files/${id}`;
  const texDir = path.join(EXT_TEXTURES_DIR, id);
  ensureDir(texDir);
  try {
    const res = await fetchWithRetry(apiUrl);
    const data = await res.json();
    let downloaded = 0;
    let skipped = 0;
    let totalBytes = 0;
    for (const slot of POLYHAVEN_TEX_MAP_SLOTS) {
      const entry = data?.[slot.apiKey]?.['1k']?.jpg;
      if (!entry?.url) {
        throw new Error(`Missing 1k jpg map '${slot.apiKey}' for texture ${id}`);
      }
      const destPath = path.join(texDir, `${id}_${slot.outSuffix}`);
      const out = await downloadFile(entry.url, destPath, entry.size, entry.md5);
      if (out.skipped) skipped++;
      else downloaded++;
      totalBytes += out.bytes;
    }
    console.log(
      `[PolyHaven Tex] OK ${id} (${downloaded} downloaded, ${skipped} cached, ${(
        totalBytes /
        1024 /
        1024
      ).toFixed(2)} MB)`
    );
    return { id, ok: true };
  } catch (err) {
    console.warn(`[PolyHaven Tex] WARN failed ${id}: ${err.message}`);
    return { id, ok: false, error: err.message };
  }
}

async function fetchAllPolyHavenTextures() {
  ensureDir(EXT_TEXTURES_DIR);
  console.log(`\n=== [1c/4] Poly Haven CC0 1K Exterior PBR Textures (${POLYHAVEN_TEXTURE_IDS.length} targets) ===`);
  const results = await runPool(POLYHAVEN_TEXTURE_IDS, 4, fetchSinglePolyHavenTexture);
  const okCount = results.filter((r) => r.ok).length;
  console.log(`[PolyHaven Tex] Summary: ${okCount}/${POLYHAVEN_TEXTURE_IDS.length} texture sets ready.`);
  return results;
}

// ============================================================================
// 2. AmbientCG CC0 1K-PNG Decals (Color RGB + Opacity A -> RGBA Albedo)
// ============================================================================

const PY_PROCESS_DECAL = String.raw`
import sys, os, zipfile, io
import numpy as np
from PIL import Image, ImageFilter

zip_path, out_dir, decal_id = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(out_dir, exist_ok=True)

with zipfile.ZipFile(zip_path, 'r') as zf:
    names = zf.namelist()
    def pick(suffix):
        low = suffix.lower()
        for n in names:
            if n.lower().endswith(low) and not os.path.basename(n).startswith('.'):
                return n
        return None

    color_name = pick('_color.png')
    opacity_name = pick('_opacity.png')
    disp_name = pick('_displacement.png')
    normal_name = pick('_normalgl.png') or pick('_normaldx.png')
    rough_name = pick('_roughness.png')

    if not color_name:
        raise RuntimeError(f"{decal_id}: missing Color in {names}")
    if not normal_name or not rough_name:
        raise RuntimeError(f"{decal_id}: missing NormalGL ({normal_name}) or Roughness ({rough_name}) in {names}")

    color_raw = Image.open(io.BytesIO(zf.read(color_name)))
    color_img = color_raw.convert('RGB')
    w, h = color_img.size
    rgb = np.asarray(color_img, dtype=np.float32)

    if opacity_name:
        # Native AmbientCG Color + Opacity decal (e.g. Leaking001..009)
        opacity_img = Image.open(io.BytesIO(zf.read(opacity_name))).convert('L')
        if opacity_img.size != (w, h):
            opacity_img = opacity_img.resize((w, h), Image.Resampling.LANCZOS)
        alpha_f = np.asarray(opacity_img, dtype=np.float32)
        alpha_f = np.where(alpha_f < 5.0, 0.0, alpha_f)

        # Gentle border fade (4px) so Godot Decal CLAMP_TO_EDGE never draws a hard rectangle
        fade = 4.0
        yy = np.arange(h, dtype=np.float32)[:, None]
        xx = np.arange(w, dtype=np.float32)[None, :]
        edge_mask = np.minimum(
            np.minimum(np.clip(xx / fade, 0.0, 1.0), np.clip((w - 1 - xx) / fade, 0.0, 1.0)),
            np.minimum(np.clip(yy / fade, 0.0, 1.0), np.clip((h - 1 - yy) / fade, 0.0, 1.0)),
        )
        alpha = np.clip(np.round(alpha_f * edge_mask), 0, 255).astype(np.uint8)
        rgb_u8 = np.clip(np.round(rgb), 0, 255).astype(np.uint8)
        mode_tag = "native_opacity"
    elif disp_name:
        # AmbientCG wet-drip decal without separate Opacity (Leaking012A..019A):
        # Extract real photogrammetry leak streaks from 16-bit Displacement + inverted Color darkness!
        disp_raw = np.asarray(Image.open(io.BytesIO(zf.read(disp_name))), dtype=np.float32)
        if disp_raw.shape[:2] != (h, w):
            disp_im = Image.fromarray(np.clip(disp_raw / max(disp_raw.max(), 1.0) * 255.0, 0, 255).astype(np.uint8)).resize((w, h), Image.Resampling.LANCZOS)
            disp_norm = np.asarray(disp_im, dtype=np.float32) / 255.0
        else:
            p995 = float(np.percentile(disp_raw[disp_raw > 0], 98.5)) if np.any(disp_raw > 0) else max(float(disp_raw.max()), 1.0)
            disp_norm = np.clip(disp_raw / max(p995, 1.0), 0.0, 1.0)

        color_l = np.asarray(color_raw.convert('L'), dtype=np.float32)
        stain_dark = np.clip((255.0 - color_l) / max(float(255.0 - np.percentile(color_l, 1.5)), 12.0), 0.0, 1.0)

        # Combine real drip height + dark streak deposit into organic leak density
        # Soft blurred aura around streaks mimics damp moisture wicking into old lime plaster
        raw_streak = np.clip(np.power(disp_norm, 0.62) * 0.85 + np.power(stain_dark, 0.78) * 0.55, 0.0, 1.0)
        aura_im = Image.fromarray(np.round(raw_streak * 255.0).astype(np.uint8), mode='L').filter(ImageFilter.GaussianBlur(radius=4.5))
        aura = np.asarray(aura_im, dtype=np.float32) / 255.0

        density = np.clip(raw_streak * 0.92 + aura * 0.48, 0.0, 1.0)
        # Clean dry floor so background plaster stays 100% transparent
        density = np.clip((density - 0.055) / 0.945, 0.0, 1.0)

        # Smooth edge feather (~7% margins) so vertical drip streaks taper naturally with ZERO box edge!
        yy = np.arange(h, dtype=np.float32)[:, None] / max(h - 1, 1)
        xx = np.arange(w, dtype=np.float32)[None, :] / max(w - 1, 1)
        def sstep(e0, e1, v):
            t = np.clip((v - e0) / (e1 - e0), 0.0, 1.0)
            return t * t * (3.0 - 2.0 * t)
        edge_x = sstep(0.01, 0.085, xx) * sstep(0.01, 0.085, 1.0 - xx)
        edge_y = sstep(0.01, 0.075, yy) * sstep(0.01, 0.095, 1.0 - yy)
        alpha_f = np.clip(density * edge_x * edge_y * 235.0, 0.0, 255.0)
        alpha_f = np.where(alpha_f < 4.0, 0.0, alpha_f)
        alpha = np.round(alpha_f).astype(np.uint8)

        # Authentic 1999 damp tenement grime/mold/rust seepage color (dark wet core -> dusty olive-brown edge)
        core = np.clip(raw_streak, 0.0, 1.0)
        r_ch = 72.0 * (1.0 - core) + 26.0 * core - stain_dark * 10.0
        g_ch = 66.0 * (1.0 - core) + 24.0 * core - stain_dark * 8.0
        b_ch = 52.0 * (1.0 - core) + 19.0 * core - stain_dark * 6.0
        rgb_u8 = np.dstack([
            np.clip(np.round(r_ch), 12, 110),
            np.clip(np.round(g_ch), 10, 102),
            np.clip(np.round(b_ch), 8, 86),
        ]).astype(np.uint8)
        mode_tag = "disp_drip"
    else:
        raise RuntimeError(f"{decal_id}: neither Opacity nor Displacement found in {names}")

    # Guarantee outermost 2px border is exact alpha=0 for zero Decal clamp bleeding
    alpha[:2, :] = 0
    alpha[-2:, :] = 0
    alpha[:, :2] = 0
    alpha[:, -2:] = 0

    # Replace RGB in fully transparent pixels with average opaque grime color so mipmaps/bilinear never halo
    opaque_mask = alpha > 24
    if np.any(opaque_mask):
        mean_rgb = np.round(rgb_u8[opaque_mask].mean(axis=0)).astype(np.uint8)
    else:
        mean_rgb = np.array([48, 44, 36], dtype=np.uint8)
    clean_rgb = rgb_u8.copy()
    clean_rgb[alpha == 0] = mean_rgb

    rgba = np.dstack([clean_rgb, alpha])
    albedo_path = os.path.join(out_dir, f"{decal_id}_albedo.png")
    Image.fromarray(rgba, mode='RGBA').save(albedo_path, format='PNG', optimize=True)

    # Save NormalGL as clean RGB PNG (strips unneeded alpha channel if present)
    normal_img = Image.open(io.BytesIO(zf.read(normal_name))).convert('RGB')
    normal_img.save(os.path.join(out_dir, f"{decal_id}_normal.png"), format='PNG', optimize=True)

    # Save Roughness as clean L PNG
    rough_img = Image.open(io.BytesIO(zf.read(rough_name))).convert('L')
    rough_img.save(os.path.join(out_dir, f"{decal_id}_roughness.png"), format='PNG', optimize=True)

    nonzero_pct = float((alpha > 0).mean() * 100.0)
    border_max = int(max(alpha[0,:].max(), alpha[-1,:].max(), alpha[:,0].max(), alpha[:,-1].max()))
    print(f"DECAL_OK {decal_id} ({mode_tag}) {w}x{h} opaque={nonzero_pct:.1f}% border_alpha={border_max} mean_rgb={mean_rgb.tolist()}")
`;

async function fetchSingleAmbientCGDecal(id) {
  const albedoPath = path.join(DECALS_DIR, `${id}_albedo.png`);
  const normalPath = path.join(DECALS_DIR, `${id}_normal.png`);
  const roughPath = path.join(DECALS_DIR, `${id}_roughness.png`);

  if (
    !FORCE &&
    isFileValid(albedoPath) &&
    isFileValid(normalPath) &&
    isFileValid(roughPath)
  ) {
    console.log(`[AmbientCG] CACHED ${id}`);
    return { id, ok: true, cached: true };
  }

  const zipUrl = `https://ambientcg.com/get?file=${id}_1K-PNG.zip`;
  const tmpZip = path.join(os.tmpdir(), `xf404_${id}_${process.pid}_${Date.now()}.zip`);
  try {
    const res = await fetchWithRetry(zipUrl);
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(tmpZip, buf);

    const py = spawnSync('python', ['-', tmpZip, DECALS_DIR, id], {
      input: PY_PROCESS_DECAL,
      encoding: 'utf8',
    });
    if (py.status !== 0) {
      throw new Error(`Python decal processor failed (${py.status}): ${py.stderr || py.stdout}`);
    }
    console.log(`[AmbientCG] OK ${py.stdout.trim()}`);
    return { id, ok: true, cached: false };
  } catch (err) {
    console.warn(`[AmbientCG] WARN failed ${id}: ${err.message}`);
    return { id, ok: false, error: err.message };
  } finally {
    if (fs.existsSync(tmpZip)) {
      try {
        fs.unlinkSync(tmpZip);
      } catch {}
    }
  }
}

async function fetchAllAmbientCGDecals() {
  ensureDir(DECALS_DIR);
  console.log(`\n=== [2/4] AmbientCG 1K-PNG Wall Leak Decals (${AMBIENTCG_DECAL_IDS.length} targets) ===`);
  const results = await runPool(AMBIENTCG_DECAL_IDS, 3, fetchSingleAmbientCGDecal);
  const okCount = results.filter((r) => r.ok).length;
  console.log(`[AmbientCG] Summary: ${okCount}/${AMBIENTCG_DECAL_IDS.length} decals ready.`);
  return results;
}

// ============================================================================
// 3. Realistic 1999 Chrome-Reflector Flashlight Optical Projector (512x512)
// ============================================================================

const PY_GENERATE_FLASHLIGHT = String.raw`
import sys, os
import numpy as np
from PIL import Image, ImageFilter

out_path = sys.argv[1]
os.makedirs(os.path.dirname(out_path), exist_ok=True)

N = 512
rng = np.random.default_rng(19990404)

# Normalized coordinates centered at (0, 0), radius 1.0 at image borders
coords = (np.arange(N, dtype=np.float32) + 0.5 - N * 0.5) / (N * 0.5)
xx, yy = np.meshgrid(coords, coords)
r = np.sqrt(xx * xx + yy * yy)
theta = np.arctan2(yy, xx)

def smoothstep(edge0, edge1, x):
    t = np.clip((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)

# Subtle authentic tungsten filament + parabolic chrome cup asymmetry (smooth & round, never polygonal)
lobe_inner = (
    1.0
    + 0.032 * np.cos(2.0 * theta - 0.48)
    + 0.014 * np.cos(3.0 * theta + 1.12)
    + 0.008 * np.sin(4.0 * theta - 0.30)
)
lobe_outer = (
    1.0
    + 0.010 * np.cos(2.0 * theta + 0.35)
    + 0.006 * np.cos(3.0 * theta - 0.75)
)

# Subtle smooth glass-lens aging cloudiness / dust smudge (deterministic)
def make_blurred_noise(scale_px, blur_rad, seed_offset):
    g = np.random.default_rng(19990404 + seed_offset)
    small = g.normal(0.0, 1.0, (scale_px, scale_px)).astype(np.float32)
    img = Image.fromarray(((np.clip(small, -3.0, 3.0) + 3.0) / 6.0 * 255.0).astype(np.uint8), mode='L')
    img = img.resize((N, N), Image.Resampling.BICUBIC).filter(ImageFilter.GaussianBlur(radius=blur_rad))
    return np.asarray(img, dtype=np.float32) / 255.0 - 0.5

smudge_coarse = make_blurred_noise(24, 14.0, 1)
smudge_fine = make_blurred_noise(64, 5.5, 2)

# Delicate organic glass dust specks (subtle analog imperfection, no harsh geometric lines)
dust_field = np.ones((N, N), dtype=np.float32)
for _ in range(32):
    rad_pos = rng.uniform(0.08, 0.82)
    ang_pos = rng.uniform(0.0, 2.0 * np.pi)
    cx = rad_pos * np.cos(ang_pos)
    cy = rad_pos * np.sin(ang_pos)
    sr = rng.uniform(0.007, 0.024)
    depth = rng.uniform(0.025, 0.085)
    d2 = (xx - cx) ** 2 + (yy - cy) ** 2
    dust_field *= 1.0 - depth * np.exp(-d2 / (2.0 * sr * sr))

# Radial optical profile (1999 incandescent parabolic chrome reflector — bright AAA Forward+ punch)
def eval_optical_profile(r_ch, chroma_shift=0.0):
    r_in = r_ch / lobe_inner
    r_out = r_ch / lobe_outer

    # 1. Punchy warm-white inner filament hotspot (r < 0.22, wide luminous plateau)
    hotspot = 0.74 * np.exp(-((r_in / 0.205) ** 2.6)) + 0.16 * np.exp(-((r_in / 0.105) ** 2.0))

    # 2. Broad parabolic reflector flood base
    base_flood = 0.68 * np.exp(-((r_out / 0.74) ** 2.8))

    # 3. Distinct subtle darker optical valley ring (r ~= 0.25..0.33, readable dip ~115/255 sRGB)
    valley_dip = 1.0 - 0.42 * np.exp(-(((r_out - 0.285) / 0.050) ** 2))

    # 4. Bright crisp secondary Fresnel chrome-reflector halo (r ~= 0.40..0.66, ~195-210/255 sRGB)
    halo_main = 0.56 * np.exp(-(np.abs((r_out - 0.515) / 0.145) ** 2.2))
    halo_fresnel_rim = 0.16 * np.exp(-(((r_out - 0.620) / 0.048) ** 2))
    # Subtle soft outer rim transition before vignette cutoff
    outer_scatter = 0.15 * np.exp(-(((r_out - 0.745) / 0.080) ** 2))

    val = (hotspot + base_flood) * valley_dip + halo_main + halo_fresnel_rim + outer_scatter
    val = np.maximum(val, 0.0)

    # Organic glass lens dust & cloudiness
    lens_mod = 1.0 + 0.09 * smudge_coarse + 0.06 * smudge_fine
    val *= lens_mod * dust_field

    # Smooth circular vignette falloff to exact 0.0 at r >= 0.915 (zero square projector border!)
    outer_cut = 1.0 - smoothstep(0.67, 0.912 + chroma_shift, r_ch)
    hard_guard = np.where(r >= 0.918, 0.0, 1.0)
    val *= outer_cut * hard_guard
    return val

# Subtle incandescent warm-white core + faint cheap convex glass chromatic edge dispersion
raw_r = eval_optical_profile(r * 0.990, chroma_shift=0.004) * 1.000
raw_g = eval_optical_profile(r * 1.000, chroma_shift=0.000) * 0.972
raw_b = eval_optical_profile(r * 1.012, chroma_shift=-0.004) * 0.912

peak = max(float(raw_r.max()), 1e-6)
r_norm = np.clip(raw_r / peak * 1.06, 0.0, 1.0)
g_norm = np.clip(raw_g / peak * 1.06, 0.0, 1.0)
b_norm = np.clip(raw_b / peak * 1.06, 0.0, 1.0)

# Lift midtones gently in sRGB so Fresnel halo hits ~185-208/255 with crisp linear Forward+ punch
r_srgb = np.clip(np.power(r_norm, 0.78), 0.0, 1.0)
g_srgb = np.clip(np.power(g_norm, 0.79), 0.0, 1.0)
b_srgb = np.clip(np.power(b_norm, 0.81), 0.0, 1.0)

zero_mask = r >= 0.918
r_srgb[zero_mask] = 0.0
g_srgb[zero_mask] = 0.0
b_srgb[zero_mask] = 0.0

rgb_u8 = np.dstack([
    np.round(r_srgb * 255.0).astype(np.uint8),
    np.round(g_srgb * 255.0).astype(np.uint8),
    np.round(b_srgb * 255.0).astype(np.uint8),
])

border_vals = rgb_u8[r >= 0.92]
assert int(border_vals.max()) == 0, f"Non-zero border pixel detected: {border_vals.max()}"

Image.fromarray(rgb_u8, mode='RGB').save(out_path, format='PNG', optimize=True)
center_val = rgb_u8[N // 2, N // 2].tolist()
ring_dark = rgb_u8[N // 2, int(N // 2 + 0.288 * (N // 2))].tolist()
ring_halo = rgb_u8[N // 2, int(N // 2 + 0.52 * (N // 2))].tolist()
mean_luma = float(rgb_u8.mean())
print(f"FLASHLIGHT_OK {N}x{N} mean={mean_luma:.1f}/255 center={center_val} valley={ring_dark} halo={ring_halo} border_max=0")
`;

function generateFlashlightProjector() {
  ensureDir(TEXTURES_DIR);
  console.log(`\n=== [3/4] 1999 Chrome-Reflector Flashlight Projector (512x512) ===`);
  if (!FORCE && !ONLY_FLASHLIGHT && isFileValid(FLASHLIGHT_OUT)) {
    console.log(`[Flashlight] CACHED ${path.relative(REPO_ROOT, FLASHLIGHT_OUT)}`);
    return true;
  }
  const py = spawnSync('python', ['-', FLASHLIGHT_OUT], {
    input: PY_GENERATE_FLASHLIGHT,
    encoding: 'utf8',
  });
  if (py.status !== 0) {
    throw new Error(`Flashlight generator failed (${py.status}): ${py.stderr || py.stdout}`);
  }
  console.log(`[Flashlight] OK ${py.stdout.trim()}`);
  return true;
}

// ============================================================================
// 4. Godot 4.8 Headless Native Import + Exact AABB Measurement Manifest
// ============================================================================

const GDSCRIPT_AABB_PROBE = `extends SceneTree

func _round3(v: float) -> float:
	return snappedf(v, 0.0001)

func _vec3_arr(v: Vector3) -> Array:
	return [_round3(v.x), _round3(v.y), _round3(v.z)]

func _collect_meshes(node: Node, parent_xform: Transform3D, is_root: bool, out_list: Array, root_node: Node) -> void:
	var xform := parent_xform
	if not is_root and node is Node3D:
		xform = parent_xform * (node as Node3D).transform
	if node is MeshInstance3D:
		var mi := node as MeshInstance3D
		if mi.mesh != null:
			var local_aabb: AABB = mi.mesh.get_aabb()
			var world_aabb: AABB = xform * local_aabb
			out_list.append({
				"name": String(mi.name),
				"path": String(root_node.get_path_to(mi)),
				"world_aabb": world_aabb,
				"local_aabb": local_aabb,
				"origin": xform.origin
			})
	for child in node.get_children():
		_collect_meshes(child, xform, false, out_list, root_node)

func _init() -> void:
	var out_json_path: String = OS.get_environment("XF404_MANIFEST_OUT")
	if out_json_path == "":
		push_error("XF404_MANIFEST_OUT env var missing")
		quit(2)
		return

	var models_dict: Dictionary = {}
	var models_root := "res://assets/cc0_models"
	var dir := DirAccess.open(models_root)
	var ids: Array[String] = []
	if dir != null:
		dir.list_dir_begin()
		var entry := dir.get_next()
		while entry != "":
			if dir.current_is_dir() and not entry.begins_with("."):
				ids.append(entry)
			entry = dir.get_next()
		dir.list_dir_end()
	ids.sort()

	var err_count := 0
	for id in ids:
		var sub_path := "%s/%s" % [models_root, id]
		var sdir := DirAccess.open(sub_path)
		if sdir == null:
			continue
		var gltf_file := ""
		sdir.list_dir_begin()
		var f := sdir.get_next()
		while f != "":
			if not sdir.current_is_dir() and (f.ends_with(".gltf") or f.ends_with(".glb")):
				gltf_file = f
				break
			f = sdir.get_next()
		sdir.list_dir_end()
		if gltf_file == "":
			push_error("No .gltf/.glb found in %s" % sub_path)
			err_count += 1
			continue

		var res_path := "%s/%s" % [sub_path, gltf_file]
		var packed := ResourceLoader.load(res_path) as PackedScene
		if packed == null:
			push_error("Failed to load PackedScene: %s" % res_path)
			err_count += 1
			continue
		var inst := packed.instantiate()
		if inst == null:
			push_error("Failed to instantiate: %s" % res_path)
			err_count += 1
			continue

		var mesh_entries: Array = []
		_collect_meshes(inst, Transform3D.IDENTITY, true, mesh_entries, inst)
		inst.free()

		if mesh_entries.is_empty():
			push_error("Zero MeshInstance3D nodes in %s" % res_path)
			err_count += 1
			continue

		var combined: AABB = mesh_entries[0]["world_aabb"]
		var submesh_names: Array[String] = []
		var submesh_bounds: Dictionary = {}
		for m in mesh_entries:
			var wa: AABB = m["world_aabb"]
			var la: AABB = m["local_aabb"]
			combined = combined.merge(wa)
			var mname: String = m["name"]
			submesh_names.append(mname)
			submesh_bounds[mname] = {
				"path": m["path"],
				"min": _vec3_arr(wa.position),
				"max": _vec3_arr(wa.end),
				"size": _vec3_arr(wa.size),
				"local_min": _vec3_arr(la.position),
				"local_max": _vec3_arr(la.end),
				"local_size": _vec3_arr(la.size),
				"origin": _vec3_arr(m["origin"])
			}

		models_dict[id] = {
			"res_path": res_path,
			"min": _vec3_arr(combined.position),
			"max": _vec3_arr(combined.end),
			"size": _vec3_arr(combined.size),
			"submeshes": submesh_names,
			"submesh_bounds": submesh_bounds
		}
		print("MEASURED %s size=%s min_y=%.4f submeshes=%d" % [id, str(combined.size), combined.position.y, submesh_names.size()])

	# Discover verified decals (must have albedo + normal + roughness loadable by ResourceLoader)
	var decals_list: Array[String] = []
	var decal_meta: Dictionary = {}
	var decals_root := "res://assets/cc0_decals"
	var ddir := DirAccess.open(decals_root)
	if ddir != null:
		ddir.list_dir_begin()
		var df := ddir.get_next()
		while df != "":
			if not ddir.current_is_dir() and df.ends_with("_albedo.png"):
				var did := df.trim_suffix("_albedo.png")
				var p_alb := "%s/%s_albedo.png" % [decals_root, did]
				var p_nor := "%s/%s_normal.png" % [decals_root, did]
				var p_rgh := "%s/%s_roughness.png" % [decals_root, did]
				var t_alb := ResourceLoader.load(p_alb) as Texture2D
				var t_nor := ResourceLoader.load(p_nor) as Texture2D
				var t_rgh := ResourceLoader.load(p_rgh) as Texture2D
				if t_alb != null and t_nor != null and t_rgh != null:
					decals_list.append(did)
					var w_px: int = t_alb.get_width()
					var h_px: int = t_alb.get_height()
					decal_meta[did] = {
						"albedo": p_alb,
						"normal": p_nor,
						"roughness": p_rgh,
						"width": w_px,
						"height": h_px,
						"aspect": _round3(float(w_px) / maxf(float(h_px), 1.0))
					}
				else:
					push_error("Failed to load decal textures for %s" % did)
					err_count += 1
			df = ddir.get_next()
		ddir.list_dir_end()
	decals_list.sort()

	# Discover verified HDRIs (res://assets/cc0_hdris/*.hdr)
	var hdris_dict: Dictionary = {}
	var hdris_root := "res://assets/cc0_hdris"
	var hdir := DirAccess.open(hdris_root)
	var hdri_files: Array[String] = []
	if hdir != null:
		hdir.list_dir_begin()
		var hf := hdir.get_next()
		while hf != "":
			if not hdir.current_is_dir() and (hf.ends_with(".hdr") or hf.ends_with(".exr")):
				hdri_files.append(hf)
			hf = hdir.get_next()
		hdir.list_dir_end()
	hdri_files.sort()
	for hf in hdri_files:
		var h_path := "%s/%s" % [hdris_root, hf]
		var h_tex := ResourceLoader.load(h_path) as Texture2D
		if h_tex == null:
			push_error("Failed to load HDRI texture: %s" % h_path)
			err_count += 1
		else:
			var hid := hf.get_basename()
			if hid.ends_with("_1k"):
				hid = hid.trim_suffix("_1k")
			hdris_dict[hid] = {
				"res_path": h_path,
				"width": h_tex.get_width(),
				"height": h_tex.get_height()
			}
			print("HDRI_OK %s -> %s (%dx%d)" % [hid, h_path, h_tex.get_width(), h_tex.get_height()])

	# Discover verified exterior PBR texture sets (res://assets/textures/cc0_exterior/<id>/)
	var ext_textures_dict: Dictionary = {}
	var ext_tex_root := "res://assets/textures/cc0_exterior"
	var tdir := DirAccess.open(ext_tex_root)
	var tex_ids: Array[String] = []
	if tdir != null:
		tdir.list_dir_begin()
		var tid := tdir.get_next()
		while tid != "":
			if tdir.current_is_dir() and not tid.begins_with("."):
				tex_ids.append(tid)
			tid = tdir.get_next()
		tdir.list_dir_end()
	tex_ids.sort()
	for tid in tex_ids:
		var p_alb := "%s/%s/%s_albedo.jpg" % [ext_tex_root, tid, tid]
		var p_nor := "%s/%s/%s_normal.jpg" % [ext_tex_root, tid, tid]
		var p_rgh := "%s/%s/%s_roughness.jpg" % [ext_tex_root, tid, tid]
		var p_arm := "%s/%s/%s_arm.jpg" % [ext_tex_root, tid, tid]
		var t_alb := ResourceLoader.load(p_alb) as Texture2D
		var t_nor := ResourceLoader.load(p_nor) as Texture2D
		var t_rgh := ResourceLoader.load(p_rgh) as Texture2D
		var t_arm := ResourceLoader.load(p_arm) as Texture2D
		if t_alb != null and t_nor != null and t_rgh != null and t_arm != null:
			ext_textures_dict[tid] = {
				"albedo": p_alb,
				"normal": p_nor,
				"roughness": p_rgh,
				"arm": p_arm,
				"width": t_alb.get_width(),
				"height": t_alb.get_height()
			}
			print("EXT_TEX_OK %s (%dx%d)" % [tid, t_alb.get_width(), t_alb.get_height()])
		else:
			push_error("Failed to load exterior PBR texture set: %s" % tid)
			err_count += 1

	# Also verify flashlight projector loads cleanly with mipmaps enabled
	var proj_path := "res://assets/textures/flashlight_projector.png"
	var proj_tex := ResourceLoader.load(proj_path) as Texture2D
	if proj_tex == null:
		push_error("Failed to load flashlight projector: %s" % proj_path)
		err_count += 1
	else:
		var proj_img := proj_tex.get_image()
		var has_mips := proj_img != null and proj_img.has_mipmaps()
		print("PROJECTOR_OK size=%dx%d mipmaps=%s" % [proj_tex.get_width(), proj_tex.get_height(), str(has_mips)])
		if not has_mips:
			push_error("Flashlight projector lacks mipmaps (required by Forward+ SpotLight3D.light_projector): %s" % proj_path)
			err_count += 1

	var manifest := {
		"models": models_dict,
		"decals": decals_list,
		"decal_meta": decal_meta,
		"hdris": hdris_dict,
		"textures": ext_textures_dict,
		"flashlight_projector": proj_path
	}

	var f_out := FileAccess.open(out_json_path, FileAccess.WRITE)
	if f_out == null:
		push_error("Cannot open manifest output: %s" % out_json_path)
		quit(3)
		return
	f_out.store_string(JSON.stringify(manifest, "  ", true) + "\\n")
	f_out.close()

	print("MANIFEST_DONE models=%d decals=%d hdris=%d textures=%d errors=%d" % [models_dict.size(), decals_list.size(), hdris_dict.size(), ext_textures_dict.size(), err_count])
	quit(1 if err_count > 0 else 0)
`;

function checkGodotOutputForErrors(label, stdout, stderr, assetOnly = false) {
  const combined = `${stdout || ''}\n${stderr || ''}`;
  const lines = combined.split(/\r?\n/);
  const errorLines = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!/\b(SCRIPT ERROR|ERROR:|Cannot open|Failed to load|Parse Error)\b/i.test(line)) continue;
    if (assetOnly) {
      // Ignore unrelated in-progress GDScript edits in res://scripts/ during parallel asset import
      const nextLine = lines[i + 1] || '';
      const ctx = `${line}\n${nextLine}`;
      if (/res:\/\/scripts\/.*\.gd/i.test(ctx) || /gdscript_resource_format/i.test(ctx)) {
        continue;
      }
    }
    errorLines.push(line);
  }
  if (errorLines.length > 0) {
    console.error(`[Godot ${label}] Detected error lines:\n${errorLines.join('\n')}`);
  }
  return errorLines;
}

function verifyImportSidecars() {
  const missing = [];
  for (const id of POLYHAVEN_MODEL_IDS) {
    const mdir = path.join(MODELS_DIR, id);
    if (!fs.existsSync(mdir)) continue;
    for (const f of fs.readdirSync(mdir)) {
      if (f.endsWith('.gltf') || f.endsWith('.glb')) {
        const imp = path.join(mdir, `${f}.import`);
        if (!fs.existsSync(imp)) missing.push(path.relative(GODOT_DIR, imp));
      }
    }
  }
  for (const id of AMBIENTCG_DECAL_IDS) {
    for (const suf of ['_albedo.png', '_normal.png', '_roughness.png']) {
      const p = path.join(DECALS_DIR, `${id}${suf}`);
      if (fs.existsSync(p) && !fs.existsSync(`${p}.import`)) {
        missing.push(path.relative(GODOT_DIR, `${p}.import`));
      }
    }
  }
  for (const id of POLYHAVEN_HDRI_IDS) {
    const p = path.join(HDRIS_DIR, `${id}_1k.hdr`);
    if (fs.existsSync(p) && !fs.existsSync(`${p}.import`)) {
      missing.push(path.relative(GODOT_DIR, `${p}.import`));
    }
  }
  for (const id of POLYHAVEN_TEXTURE_IDS) {
    for (const slot of POLYHAVEN_TEX_MAP_SLOTS) {
      const p = path.join(EXT_TEXTURES_DIR, id, `${id}_${slot.outSuffix}`);
      if (fs.existsSync(p) && !fs.existsSync(`${p}.import`)) {
        missing.push(path.relative(GODOT_DIR, `${p}.import`));
      }
    }
  }
  if (fs.existsSync(FLASHLIGHT_OUT) && !fs.existsSync(`${FLASHLIGHT_OUT}.import`)) {
    missing.push(path.relative(GODOT_DIR, `${FLASHLIGHT_OUT}.import`));
  }
  if (missing.length > 0) {
    throw new Error(`Missing Godot .import sidecars (${missing.length}): ${missing.slice(0, 8).join(', ')}`);
  }
  console.log(`[Godot] Verified .import sidecars for all CC0 models, decals, HDRIs, exterior textures, and flashlight projector.`);
}

function ensureMipmapsInImportFiles() {
  const targets = [`${FLASHLIGHT_OUT}.import`];
  for (const id of AMBIENTCG_DECAL_IDS) {
    for (const suf of ['_albedo.png', '_normal.png', '_roughness.png']) {
      targets.push(path.join(DECALS_DIR, `${id}${suf}.import`));
    }
  }
  for (const id of POLYHAVEN_TEXTURE_IDS) {
    for (const slot of POLYHAVEN_TEX_MAP_SLOTS) {
      targets.push(path.join(EXT_TEXTURES_DIR, id, `${id}_${slot.outSuffix}.import`));
    }
  }
  let changed = 0;
  for (const impPath of targets) {
    if (!fs.existsSync(impPath)) continue;
    const raw = fs.readFileSync(impPath, 'utf8');
    if (raw.includes('mipmaps/generate=false')) {
      const updated = raw.replace('mipmaps/generate=false', 'mipmaps/generate=true');
      fs.writeFileSync(impPath, updated, 'utf8');
      changed++;
    }
  }
  if (changed > 0) {
    console.log(`[Godot] Enabled mipmaps/generate=true in ${changed} .import files (flashlight projector + decals).`);
  }
  return changed;
}

function runGodotImportPass(label = 'import') {
  const imp = spawnSync(
    DEFAULT_GODOT_BIN,
    ['--headless', '--path', GODOT_DIR, '--import'],
    { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }
  );
  if (imp.stdout) process.stdout.write(imp.stdout);
  if (imp.stderr) process.stderr.write(imp.stderr);
  const impErrors = checkGodotOutputForErrors(label, imp.stdout, imp.stderr, true);
  if (imp.status !== 0 || impErrors.length > 0) {
    throw new Error(`Godot --import (${label}) exited with status=${imp.status}, assetErrors=${impErrors.length}`);
  }
}

function runGodotImportAndProbe() {
  console.log(`\n=== [4/4] Godot 4.8 Headless Native Import & Exact AABB Probe ===`);
  if (!fs.existsSync(DEFAULT_GODOT_BIN)) {
    throw new Error(`Godot 4.8 console binary not found at: ${DEFAULT_GODOT_BIN}`);
  }

  console.log(`[Godot] Running --headless --import ...`);
  runGodotImportPass('import');
  verifyImportSidecars();

  if (ensureMipmapsInImportFiles() > 0) {
    console.log(`[Godot] Re-importing textures with mipmaps/generate=true ...`);
    runGodotImportPass('reimport-mipmaps');
  }

  ensureDir(path.dirname(MANIFEST_OUT));
  const tmpScript = path.join(os.tmpdir(), `xf404_cc0_probe_${process.pid}_${Date.now()}.gd`);
  fs.writeFileSync(tmpScript, GDSCRIPT_AABB_PROBE, 'utf8');

  try {
    console.log(`[Godot] Measuring exact AABBs & submeshes -> ${path.relative(REPO_ROOT, MANIFEST_OUT)} ...`);
    const probe = spawnSync(
      DEFAULT_GODOT_BIN,
      ['--headless', '--path', GODOT_DIR, '--script', tmpScript],
      {
        encoding: 'utf8',
        maxBuffer: 20 * 1024 * 1024,
        env: { ...process.env, XF404_MANIFEST_OUT: MANIFEST_OUT },
      }
    );
    if (probe.stdout) process.stdout.write(probe.stdout);
    if (probe.stderr) process.stderr.write(probe.stderr);
    const probeErrors = checkGodotOutputForErrors('probe', probe.stdout, probe.stderr);
    if (probe.status !== 0 || probeErrors.length > 0) {
      throw new Error(`Godot AABB probe failed with status=${probe.status}, errors=${probeErrors.length}`);
    }
  } finally {
    if (fs.existsSync(tmpScript)) {
      try {
        fs.unlinkSync(tmpScript);
      } catch {}
    }
  }
}

async function main() {
  if (ONLY_FLASHLIGHT) {
    generateFlashlightProjector();
    return;
  }

  if (!ONLY_MANIFEST) {
    await fetchAllPolyHavenModels();
    await fetchAllPolyHavenHdris();
    await fetchAllPolyHavenTextures();
    await fetchAllAmbientCGDecals();
    generateFlashlightProjector();
  }

  if (!SKIP_GODOT) {
    runGodotImportAndProbe();
  }

  console.log('\n[DONE] CC0 AAA asset pipeline complete.');
}

main().catch((err) => {
  console.error(`[FATAL] ${err.stack || err.message}`);
  process.exit(1);
});
