#!/usr/bin/env node
/**
 * 《幸福里 404》 UE5 Lumen + Nanite 1999 筒子楼走廊试拍 Demo
 * Free CC0 2K/4K Photogrammetry PBR + 2K Night HDRI + 48kHz PCM WAV Audio Pipeline
 *
 * Strictly writes ONLY inside:
 *   - ue5-demo/RawAssets/Textures/
 *   - ue5-demo/RawAssets/HDRI/
 *   - ue5-demo/RawAssets/Audio/
 *   - ue5-demo/RawAssets/asset_manifest.json
 *
 * Reads existing real CC0 / Flow Music .ogg files (read-only) from public/audio/
 * and transcodes them via ffmpeg to UE5-native 48kHz 16-bit PCM .wav.
 *
 * Usage:
 *   node ue5-demo/scripts/fetch-ue5-pbr-assets.mjs
 *   node ue5-demo/scripts/fetch-ue5-pbr-assets.mjs --force
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const UE5_DEMO_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(UE5_DEMO_DIR, '..');
const RAW_ASSETS_DIR = path.join(UE5_DEMO_DIR, 'RawAssets');
const TEXTURES_DIR = path.join(RAW_ASSETS_DIR, 'Textures');
const DECALS_DIR = path.join(TEXTURES_DIR, 'Decals');
const HDRI_DIR = path.join(RAW_ASSETS_DIR, 'HDRI');
const AUDIO_DIR = path.join(RAW_ASSETS_DIR, 'Audio');
const MANIFEST_PATH = path.join(RAW_ASSETS_DIR, 'asset_manifest.json');
const SOURCE_AUDIO_ROOT = path.join(REPO_ROOT, 'public', 'audio');

const USER_AGENT = 'Xingfuli404-UE5PBRScout/1.0 (https://github.com/xingfuli404)';
const FORCE = process.argv.includes('--force');

// ============================================================================
// Curated 1999 Chinese Tenement Photogrammetry Catalog (100% CC0)
// ============================================================================

const POLYHAVEN_PBR_SETS = [
  {
    id: 'wall_plaster_upper',
    source: 'polyhaven',
    source_id: 'concrete_wall_003',
    resolution: '4k',
    role: 'Upper corridor yellowed/damp lime plaster wall (1.25m-3.10m)',
    ue5_material_instance: 'MI_Wall_PlasterUpper',
    physical_size_m: 2.0,
    recommended_uv_tiling: [1.5, 1.0],
    suggested_tint_rgb: [0.88, 0.86, 0.80],
    suggested_roughness_mult: 1.05,
    normal_strength: 1.0,
    has_metal: false,
  },
  {
    id: 'wall_plaster_damaged',
    source: 'polyhaven',
    source_id: 'damaged_plaster',
    resolution: '2k',
    role: 'Peeling lime plaster exposing crumbling red brick recesses on upper walls',
    ue5_material_instance: 'MI_Wall_PlasterDamaged',
    physical_size_m: 1.5,
    recommended_uv_tiling: [1.0, 1.0],
    suggested_tint_rgb: [0.85, 0.82, 0.78],
    suggested_roughness_mult: 1.0,
    normal_strength: 1.15,
    has_metal: false,
  },
  {
    id: 'wall_wainscot_damp',
    source: 'polyhaven',
    source_id: 'concrete_wall_008',
    resolution: '4k',
    role: 'Lower corridor 1.25m damp oil-painted wainscot dado (tintable to 1999 institutional green)',
    ue5_material_instance: 'MI_Wall_WainscotDamp',
    physical_size_m: 2.0,
    recommended_uv_tiling: [1.5, 0.75],
    suggested_tint_rgb: [0.54, 0.68, 0.56],
    suggested_roughness_mult: 0.78,
    normal_strength: 0.95,
    has_metal: false,
  },
  {
    id: 'floor_concrete_worn',
    source: 'polyhaven',
    source_id: 'concrete_floor_worn_001',
    resolution: '4k',
    role: 'Worn damp corridor concrete threshold, skirting & puddle-blend secondary floor',
    ue5_material_instance: 'MI_Floor_ConcreteWorn',
    physical_size_m: 2.0,
    recommended_uv_tiling: [1.5, 1.5],
    suggested_tint_rgb: [0.68, 0.68, 0.66],
    suggested_roughness_mult: 0.72,
    normal_strength: 1.0,
    has_metal: false,
  },
  {
    id: 'ceiling_concrete_mold',
    source: 'polyhaven',
    source_id: 'dirty_concrete',
    resolution: '4k',
    role: 'Moldy, water-stained concrete ceiling slab with damp seepage patches',
    ue5_material_instance: 'MI_Ceiling_ConcreteMold',
    physical_size_m: 2.4,
    recommended_uv_tiling: [1.2, 1.2],
    suggested_tint_rgb: [0.76, 0.76, 0.72],
    suggested_roughness_mult: 1.05,
    normal_strength: 1.1,
    has_metal: false,
  },
  {
    id: 'concrete_structural_damp',
    source: 'polyhaven',
    source_id: 'concrete_wall_006',
    resolution: '2k',
    role: 'Dark rough poured concrete for structural corner pillars, ceiling beams, sills & baseboards',
    ue5_material_instance: 'MI_Concrete_StructuralDamp',
    physical_size_m: 1.8,
    recommended_uv_tiling: [1.0, 1.5],
    suggested_tint_rgb: [0.72, 0.71, 0.68],
    suggested_roughness_mult: 0.95,
    normal_strength: 1.1,
    has_metal: false,
  },
  {
    id: 'brick_weathered_red',
    source: 'polyhaven',
    source_id: 'red_brick_plaster_patch_02',
    resolution: '4k',
    role: 'Weathered 1999 red brick with mortar decay for exterior opposite building facade & broken wall cores',
    ue5_material_instance: 'MI_Brick_WeatheredRed',
    physical_size_m: 2.0,
    recommended_uv_tiling: [2.0, 2.0],
    suggested_tint_rgb: [0.80, 0.74, 0.70],
    suggested_roughness_mult: 1.0,
    normal_strength: 1.2,
    has_metal: false,
  },
  {
    id: 'wood_aged_door',
    source: 'polyhaven',
    source_id: 'wood_table_worn',
    resolution: '2k',
    role: 'Aged dark chestnut varnished solid wood for 1999 apartment inner doors & stair handrails',
    ue5_material_instance: 'MI_Wood_AgedDoor',
    physical_size_m: 1.2,
    recommended_uv_tiling: [1.0, 2.0],
    suggested_tint_rgb: [0.78, 0.68, 0.60],
    suggested_roughness_mult: 0.85,
    normal_strength: 0.9,
    has_metal: false,
  },
  {
    id: 'wood_peeling_paint',
    source: 'polyhaven',
    source_id: 'wood_peeling_paint_weathered',
    resolution: '2k',
    role: 'Flaking old-paint timber for weathered door frames, wainscot molding & trim strips',
    ue5_material_instance: 'MI_Wood_PeelingPaint',
    physical_size_m: 1.2,
    recommended_uv_tiling: [1.0, 2.0],
    suggested_tint_rgb: [0.82, 0.80, 0.76],
    suggested_roughness_mult: 0.95,
    normal_strength: 1.1,
    has_metal: false,
  },
  {
    id: 'metal_rusted_iron',
    source: 'polyhaven',
    source_id: 'rusty_metal_04',
    resolution: '2k',
    role: 'Corroded cast iron & rusty steel for window security bars, radiators, exposed conduit pipes & chains',
    ue5_material_instance: 'MI_Metal_RustedIron',
    physical_size_m: 1.0,
    recommended_uv_tiling: [2.0, 2.0],
    suggested_tint_rgb: [0.85, 0.82, 0.80],
    suggested_roughness_mult: 0.9,
    normal_strength: 1.1,
    has_metal: true,
  },
  {
    id: 'metal_green_painted_rust',
    source: 'polyhaven',
    source_id: 'green_metal_rust',
    resolution: '2k',
    role: '1999 dark army-green oil-painted iron with rust chips for security grille doors, unit gate, steel window frames & meter boxes',
    ue5_material_instance: 'MI_Metal_GreenPaintedRust',
    physical_size_m: 1.0,
    recommended_uv_tiling: [1.5, 1.5],
    suggested_tint_rgb: [0.76, 0.84, 0.76],
    suggested_roughness_mult: 0.78,
    normal_strength: 0.95,
    has_metal: false,
    suggested_metallic_scalar: 0.35,
  },
];

const AMBIENTCG_PBR_SETS = [
  {
    id: 'floor_terrazzo_worn',
    source: 'ambientcg',
    source_id: 'Terrazzo005',
    zip_variant: '4K-JPG',
    resolution: '4k',
    role: 'Classic 1990s Chinese tenement speckled grey terrazzo corridor floor (pair with 3D brass divider strips & wetness roughness blend)',
    ue5_material_instance: 'MI_Floor_TerrazzoWorn',
    physical_size_m: 1.5,
    recommended_uv_tiling: [2.0, 2.0],
    suggested_tint_rgb: [0.58, 0.58, 0.54],
    suggested_roughness_mult: 0.65,
    normal_strength: 0.85,
    has_metal: false,
  },
];

const AMBIENTCG_DECAL_SPECS = [
  { id: 'Leaking001', kind: 'baseboard_stain', role: 'Wide damp wall/baseboard water-seepage mold stain (native opacity)' },
  { id: 'Leaking003', kind: 'baseboard_stain', role: 'Heavy mottled ceiling/wall leak grunge patch (native opacity)' },
  { id: 'Leaking006', kind: 'vertical_streak', role: 'Tall narrow pipe-drip rust & algae vertical run (native opacity)' },
  { id: 'Leaking009', kind: 'horizontal_band', role: 'Horizontal ceiling-seam / skirting damp grime strip (native opacity)' },
  { id: 'Leaking012A', kind: 'wet_drip', role: 'Multi-channel wet seepage drip trails below window sill / pipes' },
  { id: 'Leaking016A', kind: 'wet_drip', role: 'Branching dark rain-leak moisture streaks for plaster walls' },
  { id: 'Leaking018A', kind: 'wet_drip', role: 'Heavy corner leak & mildew runoff streaks' },
  { id: 'Leaking019A', kind: 'wet_drip', role: 'Dense ceiling-to-wall seepage trickle streaks' },
];

const POLYHAVEN_HDRI_SPECS = [
  {
    id: 'kloppenheim_07_puresky',
    resolution: '2k',
    role: 'Primary rainy overcast moonlit night sky backdrop & subtle cold-blue skylight ambient',
    suggested_skylight_intensity: 0.14,
  },
  {
    id: 'dikhololo_night',
    resolution: '2k',
    role: 'Alternative ultra-dark deep night environment map',
    suggested_skylight_intensity: 0.10,
  },
];

const AUDIO_TRANSCODE_SPECS = [
  {
    id: 'AMB_1F_DutyTenement_Loop',
    srcRel: 'f1_duty_tenement_loop.ogg',
    category: 'ambient',
    loop: true,
    role: '1F tenement corridor oppressive low room-tone & distant night ambience',
  },
  {
    id: 'AMB_RainCourtyard_Loop',
    srcRel: 'f3_courtyard_rain_loop.ogg',
    category: 'ambient',
    loop: true,
    role: 'Exterior heavy night rain hitting courtyard & window eaves (place near end window)',
  },
  {
    id: 'AMB_DampCorridor_Loop',
    srcRel: 'f2_damp_bath_loop.ogg',
    category: 'ambient',
    loop: true,
    role: 'Damp dripping pipe / wet concrete corridor corner ambience',
  },
  {
    id: 'AMB_FluorescentHum_Loop',
    srcRel: 'sfx/corridor_hum_loop.ogg',
    category: 'spatial_ambient',
    loop: true,
    role: '3D spatialized 50Hz ballast buzz for flickering overhead fluorescent light',
  },
  {
    id: 'SFX_Flashlight_Click',
    srcRel: 'sfx/flashlight_click.ogg',
    category: 'sfx',
    loop: false,
    role: '1999 mechanical metal flashlight toggle switch click (F key)',
  },
  {
    id: 'SFX_Footstep_Concrete',
    srcRel: 'sfx/footstep_concrete.ogg',
    category: 'sfx',
    loop: false,
    role: 'Dry concrete / terrazzo corridor footstep',
  },
  {
    id: 'SFX_Footstep_Damp',
    srcRel: 'sfx/footstep_damp.ogg',
    category: 'sfx',
    loop: false,
    role: 'Wet puddle terrazzo footstep',
  },
  {
    id: 'SFX_Footstep_Creak',
    srcRel: 'sfx/footstep_creak.ogg',
    category: 'sfx',
    loop: false,
    role: 'Worn threshold / loose board subtle footstep variation',
  },
  {
    id: 'SFX_Door_Creak',
    srcRel: 'sfx/door_creak.ogg',
    category: 'sfx',
    loop: false,
    role: 'Rusty iron/wood apartment door hinge creak',
  },
  {
    id: 'SFX_Door_LockedIron',
    srcRel: 'sfx/locked_iron_rattle.ogg',
    category: 'sfx',
    loop: false,
    role: 'Chained & sealed unit iron gate / security grille rattle',
  },
  {
    id: 'SFX_Door_LockedWood',
    srcRel: 'sfx/locked_wood_rattle.ogg',
    category: 'sfx',
    loop: false,
    role: 'Locked wooden apartment door knob rattle',
  },
  {
    id: 'SFX_Knock_Wood',
    srcRel: 'sfx/knock_wood.ogg',
    category: 'sfx',
    loop: false,
    role: 'Hollow knock behind locked corridor apartment door',
  },
  {
    id: 'SFX_Meter_ArcJolt',
    srcRel: 'sfx/meter_arc_jolt.ogg',
    category: 'sfx',
    loop: false,
    role: 'Electrical arc crackle inside 1999 meter alcove box',
  },
  {
    id: 'SFX_Breaker_Throw',
    srcRel: 'sfx/breaker_throw.ogg',
    category: 'sfx',
    loop: false,
    role: 'Heavy ceramic knife-switch / breaker clunk',
  },
  {
    id: 'SFX_Horror_SubImpact',
    srcRel: 'sfx/horror_sub_impact.ogg',
    category: 'sfx',
    loop: false,
    role: 'Low-end psychological horror stinger for corner turn tension',
  },
];

// ============================================================================
// Utilities
// ============================================================================

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function toPosixRel(fromDir, absPath) {
  return path.relative(fromDir, absPath).split(path.sep).join('/');
}

function md5File(filePath) {
  const hash = crypto.createHash('md5');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function isFileValid(filePath, expectedSize = null, expectedMd5 = null) {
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

async function fetchWithRetry(url, options = {}, retries = 4) {
  let lastErr = null;
  for (let attempt = 1; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 120_000);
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
        const delayMs = 900 * attempt * attempt;
        console.warn(`  [retry ${attempt}/${retries - 1}] ${url}: ${err.message}`);
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }
  throw lastErr;
}

async function downloadFile(url, destPath, expectedSize = null, expectedMd5 = null) {
  if (isFileValid(destPath, expectedSize, expectedMd5)) {
    return { skipped: true, bytes: fs.statSync(destPath).size, httpStatus: 200 };
  }
  ensureDir(path.dirname(destPath));
  const res = await fetchWithRetry(url);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length === 0) {
    throw new Error(`Empty response body (0 bytes) for ${url}`);
  }
  if (expectedMd5) {
    const actualMd5 = crypto.createHash('md5').update(buf).digest('hex');
    if (actualMd5 !== expectedMd5) {
      throw new Error(`MD5 mismatch for ${url}: expected ${expectedMd5}, got ${actualMd5}`);
    }
  }
  const tmpPath = `${destPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, buf);
  fs.renameSync(tmpPath, destPath);
  return { skipped: false, bytes: buf.length, httpStatus: res.status };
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
// 1. Poly Haven 2K/4K PBR Material Sets (DirectX Normal!)
// ============================================================================

const PH_SLOTS = [
  { key: 'albedo', apiKey: 'Diffuse', suffix: 'albedo', required: true },
  { key: 'normal', apiKey: 'nor_dx', suffix: 'normal_dx', required: true },
  { key: 'roughness', apiKey: 'Rough', suffix: 'roughness', required: true },
  { key: 'ao', apiKey: 'AO', suffix: 'ao', required: true },
  { key: 'displacement', apiKey: 'Displacement', suffix: 'displacement', required: true },
  { key: 'metallic', apiKey: 'Metal', suffix: 'metallic', required: false },
];

async function fetchPolyHavenPbrSet(spec) {
  const apiUrl = `https://api.polyhaven.com/files/${spec.source_id}`;
  const outDir = path.join(TEXTURES_DIR, spec.id);
  ensureDir(outDir);

  const res = await fetchWithRetry(apiUrl);
  const data = await res.json();

  const maps = {};
  let downloaded = 0;
  let cached = 0;
  let totalBytes = 0;

  for (const slot of PH_SLOTS) {
    const resNode = data?.[slot.apiKey]?.[spec.resolution];
    const entry = resNode?.jpg || resNode?.png;
    if (!entry?.url) {
      if (slot.required) {
        throw new Error(`[${spec.id}] Missing required ${spec.resolution} map '${slot.apiKey}' on Poly Haven '${spec.source_id}'`);
      }
      continue;
    }
    const ext = resNode?.jpg ? 'jpg' : 'png';
    const destPath = path.join(outDir, `${spec.id}_${slot.suffix}.${ext}`);
    const out = await downloadFile(entry.url, destPath, entry.size, entry.md5);
    if (out.skipped) cached++;
    else downloaded++;
    totalBytes += out.bytes;
    maps[slot.key] = toPosixRel(RAW_ASSETS_DIR, destPath);
  }

  console.log(
    `[PH PBR] OK ${spec.id.padEnd(25)} (${spec.source_id} ${spec.resolution.toUpperCase()}) -> ` +
      `${Object.keys(maps).length} maps (${downloaded} new, ${cached} cached, ${(totalBytes / 1024 / 1024).toFixed(2)} MB)`
  );

  return {
    id: spec.id,
    source: 'polyhaven',
    source_id: spec.source_id,
    license: 'CC0-1.0',
    resolution_tag: spec.resolution.toUpperCase(),
    normal_format: 'directx',
    role: spec.role,
    ue5_material_instance: spec.ue5_material_instance,
    ue5_content_dir: `/Game/Textures/${spec.id}`,
    physical_size_m: spec.physical_size_m,
    recommended_uv_tiling: spec.recommended_uv_tiling,
    suggested_tint_rgb: spec.suggested_tint_rgb,
    suggested_roughness_mult: spec.suggested_roughness_mult,
    normal_strength: spec.normal_strength,
    ...(spec.suggested_metallic_scalar !== undefined ? { suggested_metallic_scalar: spec.suggested_metallic_scalar } : {}),
    maps,
    total_bytes: totalBytes,
  };
}

// ============================================================================
// 2. AmbientCG 4K Terrazzo PBR Set (DirectX Normal!)
// ============================================================================

const PY_EXTRACT_ACG_PBR = String.raw`
import sys, os, zipfile, json

zip_path, out_dir, mat_id = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(out_dir, exist_ok=True)

SLOT_SUFFIXES = {
    'albedo': ('_color.jpg', '_color.png'),
    'normal': ('_normaldx.jpg', '_normaldx.png'),
    'roughness': ('_roughness.jpg', '_roughness.png'),
    'ao': ('_ambientocclusion.jpg', '_ambientocclusion.png'),
    'displacement': ('_displacement.jpg', '_displacement.png'),
    'metallic': ('_metalness.jpg', '_metalness.png'),
}

OUT_NAMES = {
    'albedo': 'albedo',
    'normal': 'normal_dx',
    'roughness': 'roughness',
    'ao': 'ao',
    'displacement': 'displacement',
    'metallic': 'metallic',
}

extracted = {}
with zipfile.ZipFile(zip_path, 'r') as zf:
    names = [n for n in zf.namelist() if not os.path.basename(n).startswith('.')]
    for slot, suffixes in SLOT_SUFFIXES.items():
        hit = None
        for n in names:
            nl = n.lower()
            if any(nl.endswith(s) for s in suffixes):
                hit = n
                break
        if hit:
            ext = os.path.splitext(hit)[1].lower().lstrip('.')
            out_name = f"{mat_id}_{OUT_NAMES[slot]}.{ext}"
            out_path = os.path.join(out_dir, out_name)
            with open(out_path, 'wb') as f:
                f.write(zf.read(hit))
            extracted[slot] = out_path

for req in ('albedo', 'normal', 'roughness', 'displacement'):
    if req not in extracted:
        raise RuntimeError(f"{mat_id}: missing required map '{req}' in {names}")

print(json.dumps(extracted))
`;

async function fetchAmbientCgPbrSet(spec) {
  const outDir = path.join(TEXTURES_DIR, spec.id);
  ensureDir(outDir);

  const expectedExt = spec.zip_variant.toLowerCase().includes('png') ? 'png' : 'jpg';
  const reqFiles = {
    albedo: path.join(outDir, `${spec.id}_albedo.${expectedExt}`),
    normal: path.join(outDir, `${spec.id}_normal_dx.${expectedExt}`),
    roughness: path.join(outDir, `${spec.id}_roughness.${expectedExt}`),
    displacement: path.join(outDir, `${spec.id}_displacement.${expectedExt}`),
  };
  const optAo = path.join(outDir, `${spec.id}_ao.${expectedExt}`);

  const allCached = !FORCE && Object.values(reqFiles).every((p) => isFileValid(p));
  let mapAbsPaths = null;

  if (allCached) {
    mapAbsPaths = { ...reqFiles };
    if (isFileValid(optAo)) mapAbsPaths.ao = optAo;
  } else {
    const zipUrl = `https://ambientcg.com/get?file=${spec.source_id}_${spec.zip_variant}.zip`;
    const tmpZip = path.join(os.tmpdir(), `xf404_ue5_${spec.source_id}_${process.pid}_${Date.now()}.zip`);
    try {
      const res = await fetchWithRetry(zipUrl);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length === 0) throw new Error(`Empty zip for ${zipUrl}`);
      fs.writeFileSync(tmpZip, buf);

      const py = spawnSync('python', ['-', tmpZip, outDir, spec.id], {
        input: PY_EXTRACT_ACG_PBR,
        encoding: 'utf8',
      });
      if (py.status !== 0) {
        throw new Error(`AmbientCG PBR extract failed (${py.status}): ${py.stderr || py.stdout}`);
      }
      mapAbsPaths = JSON.parse(py.stdout.trim());
    } finally {
      if (fs.existsSync(tmpZip)) {
        try { fs.unlinkSync(tmpZip); } catch {}
      }
    }
  }

  const maps = {};
  let totalBytes = 0;
  for (const [k, absPath] of Object.entries(mapAbsPaths)) {
    totalBytes += fs.statSync(absPath).size;
    maps[k] = toPosixRel(RAW_ASSETS_DIR, absPath);
  }

  console.log(
    `[ACG PBR] OK ${spec.id.padEnd(24)} (${spec.source_id} ${spec.zip_variant}) -> ` +
      `${Object.keys(maps).length} maps (${allCached ? 'cached' : 'extracted'}, ${(totalBytes / 1024 / 1024).toFixed(2)} MB)`
  );

  return {
    id: spec.id,
    source: 'ambientcg',
    source_id: spec.source_id,
    license: 'CC0-1.0',
    resolution_tag: spec.resolution.toUpperCase(),
    normal_format: 'directx',
    role: spec.role,
    ue5_material_instance: spec.ue5_material_instance,
    ue5_content_dir: `/Game/Textures/${spec.id}`,
    physical_size_m: spec.physical_size_m,
    recommended_uv_tiling: spec.recommended_uv_tiling,
    suggested_tint_rgb: spec.suggested_tint_rgb,
    suggested_roughness_mult: spec.suggested_roughness_mult,
    normal_strength: spec.normal_strength,
    maps,
    total_bytes: totalBytes,
  };
}

// ============================================================================
// 3. AmbientCG 2K-PNG Grime / Water-Leak Transparent RGBA Decals (DirectX Normal!)
// ============================================================================

const PY_PROCESS_UE5_DECAL = String.raw`
import sys, os, zipfile, io, json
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
    normal_dx_name = pick('_normaldx.png')
    normal_gl_name = pick('_normalgl.png')
    rough_name = pick('_roughness.png')

    if not color_name:
        raise RuntimeError(f"{decal_id}: missing Color in {names}")
    if not (normal_dx_name or normal_gl_name) or not rough_name:
        raise RuntimeError(f"{decal_id}: missing Normal or Roughness in {names}")

    color_raw = Image.open(io.BytesIO(zf.read(color_name)))
    color_img = color_raw.convert('RGB')
    w, h = color_img.size
    rgb = np.asarray(color_img, dtype=np.float32)

    if opacity_name:
        opacity_img = Image.open(io.BytesIO(zf.read(opacity_name))).convert('L')
        if opacity_img.size != (w, h):
            opacity_img = opacity_img.resize((w, h), Image.Resampling.LANCZOS)
        alpha_f = np.asarray(opacity_img, dtype=np.float32)
        alpha_f = np.where(alpha_f < 5.0, 0.0, alpha_f)

        fade = 6.0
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
        disp_raw = np.asarray(Image.open(io.BytesIO(zf.read(disp_name))), dtype=np.float32)
        if disp_raw.shape[:2] != (h, w):
            disp_im = Image.fromarray(np.clip(disp_raw / max(disp_raw.max(), 1.0) * 255.0, 0, 255).astype(np.uint8)).resize((w, h), Image.Resampling.LANCZOS)
            disp_norm = np.asarray(disp_im, dtype=np.float32) / 255.0
        else:
            p985 = float(np.percentile(disp_raw[disp_raw > 0], 98.5)) if np.any(disp_raw > 0) else max(float(disp_raw.max()), 1.0)
            disp_norm = np.clip(disp_raw / max(p985, 1.0), 0.0, 1.0)

        color_l = np.asarray(color_raw.convert('L'), dtype=np.float32)
        stain_dark = np.clip((255.0 - color_l) / max(float(255.0 - np.percentile(color_l, 1.5)), 12.0), 0.0, 1.0)

        raw_streak = np.clip(np.power(disp_norm, 0.62) * 0.85 + np.power(stain_dark, 0.78) * 0.55, 0.0, 1.0)
        aura_im = Image.fromarray(np.round(raw_streak * 255.0).astype(np.uint8), mode='L').filter(ImageFilter.GaussianBlur(radius=7.0))
        aura = np.asarray(aura_im, dtype=np.float32) / 255.0

        density = np.clip(raw_streak * 0.92 + aura * 0.48, 0.0, 1.0)
        density = np.clip((density - 0.055) / 0.945, 0.0, 1.0)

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

    # Guarantee 2px clean border to prevent clamp bleed on UE5 DeferredDecal
    alpha[:2, :] = 0
    alpha[-2:, :] = 0
    alpha[:, :2] = 0
    alpha[:, -2:] = 0

    opaque_mask = alpha > 24
    mean_rgb = np.round(rgb_u8[opaque_mask].mean(axis=0)).astype(np.uint8) if np.any(opaque_mask) else np.array([48, 44, 36], dtype=np.uint8)
    clean_rgb = rgb_u8.copy()
    clean_rgb[alpha == 0] = mean_rgb

    rgba = np.dstack([clean_rgb, alpha])
    albedo_path = os.path.join(out_dir, f"{decal_id}_albedo.png")
    Image.fromarray(rgba, mode='RGBA').save(albedo_path, format='PNG', optimize=True)

    # Always output DirectX Normal for UE5 native convention
    if normal_dx_name:
        normal_img = Image.open(io.BytesIO(zf.read(normal_dx_name))).convert('RGB')
        normal_fmt = 'directx'
    else:
        normal_gl = np.asarray(Image.open(io.BytesIO(zf.read(normal_gl_name))).convert('RGB'), dtype=np.uint8).copy()
        normal_gl[:, :, 1] = 255 - normal_gl[:, :, 1]
        normal_img = Image.fromarray(normal_gl, mode='RGB')
        normal_fmt = 'directx'
    normal_path = os.path.join(out_dir, f"{decal_id}_normal_dx.png")
    normal_img.save(normal_path, format='PNG', optimize=True)

    rough_img = Image.open(io.BytesIO(zf.read(rough_name))).convert('L')
    rough_path = os.path.join(out_dir, f"{decal_id}_roughness.png")
    rough_img.save(rough_path, format='PNG', optimize=True)

    print(json.dumps({
        "width": w,
        "height": h,
        "aspect": round(w / max(h, 1), 4),
        "mode": mode_tag,
        "normal_format": normal_fmt,
        "opaque_pct": round(float((alpha > 0).mean() * 100.0), 2),
    }))
`;

async function fetchAmbientCgDecal(spec) {
  ensureDir(DECALS_DIR);
  const albedoPath = path.join(DECALS_DIR, `${spec.id}_albedo.png`);
  const normalPath = path.join(DECALS_DIR, `${spec.id}_normal_dx.png`);
  const roughPath = path.join(DECALS_DIR, `${spec.id}_roughness.png`);

  const cached = !FORCE && isFileValid(albedoPath) && isFileValid(normalPath) && isFileValid(roughPath);
  let meta = null;

  if (!cached) {
    const zipUrl = `https://ambientcg.com/get?file=${spec.id}_2K-PNG.zip`;
    const tmpZip = path.join(os.tmpdir(), `xf404_ue5_decal_${spec.id}_${process.pid}_${Date.now()}.zip`);
    try {
      const res = await fetchWithRetry(zipUrl);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length === 0) throw new Error(`Empty zip for ${zipUrl}`);
      fs.writeFileSync(tmpZip, buf);

      const py = spawnSync('python', ['-', tmpZip, DECALS_DIR, spec.id], {
        input: PY_PROCESS_UE5_DECAL,
        encoding: 'utf8',
      });
      if (py.status !== 0) {
        throw new Error(`Decal processor failed (${py.status}): ${py.stderr || py.stdout}`);
      }
      meta = JSON.parse(py.stdout.trim());
    } finally {
      if (fs.existsSync(tmpZip)) {
        try { fs.unlinkSync(tmpZip); } catch {}
      }
    }
  }

  const totalBytes =
    fs.statSync(albedoPath).size + fs.statSync(normalPath).size + fs.statSync(roughPath).size;

  console.log(
    `[Decal]   OK ${spec.id.padEnd(14)} (${cached ? 'cached' : meta.mode + ' ' + meta.width + 'x' + meta.height}) -> ` +
      `${(totalBytes / 1024 / 1024).toFixed(2)} MB`
  );

  return {
    id: spec.id,
    source: 'ambientcg',
    source_id: spec.id,
    license: 'CC0-1.0',
    kind: spec.kind,
    role: spec.role,
    normal_format: 'directx',
    albedo_has_alpha: true,
    ue5_material_instance: `MI_Decal_${spec.id}`,
    ue5_content_dir: '/Game/Textures/Decals',
    maps: {
      albedo: toPosixRel(RAW_ASSETS_DIR, albedoPath),
      normal: toPosixRel(RAW_ASSETS_DIR, normalPath),
      roughness: toPosixRel(RAW_ASSETS_DIR, roughPath),
    },
    total_bytes: totalBytes,
  };
}

// ============================================================================
// 4. Poly Haven 2K Night Sky HDRIs
// ============================================================================

async function fetchPolyHavenHdri(spec) {
  ensureDir(HDRI_DIR);
  const apiUrl = `https://api.polyhaven.com/files/${spec.id}`;
  const res = await fetchWithRetry(apiUrl);
  const data = await res.json();
  const entry = data?.hdri?.[spec.resolution]?.hdr;
  if (!entry?.url) {
    throw new Error(`No ${spec.resolution} .hdr entry found for Poly Haven HDRI '${spec.id}'`);
  }
  const filename = `${spec.id}_${spec.resolution}.hdr`;
  const destPath = path.join(HDRI_DIR, filename);
  const out = await downloadFile(entry.url, destPath, entry.size, entry.md5);

  console.log(
    `[HDRI]    OK ${filename.padEnd(32)} (${out.skipped ? 'cached' : 'downloaded'}, ${(out.bytes / 1024 / 1024).toFixed(2)} MB)`
  );

  return {
    id: spec.id,
    source: 'polyhaven',
    source_id: spec.id,
    license: 'CC0-1.0',
    resolution_tag: spec.resolution.toUpperCase(),
    format: 'hdr',
    role: spec.role,
    suggested_skylight_intensity: spec.suggested_skylight_intensity,
    ue5_content_path: `/Game/HDRI/${spec.id}_${spec.resolution}`,
    file: toPosixRel(RAW_ASSETS_DIR, destPath),
    bytes: out.bytes,
  };
}

// ============================================================================
// 5. Real CC0 / Flow Music Audio -> UE5 Native 48kHz 16-bit PCM WAV
// ============================================================================

function transcodeAudioSpec(spec) {
  ensureDir(AUDIO_DIR);
  const srcPath = path.join(SOURCE_AUDIO_ROOT, ...spec.srcRel.split('/'));
  if (!fs.existsSync(srcPath)) {
    throw new Error(`Missing source audio file: ${srcPath}`);
  }
  const destPath = path.join(AUDIO_DIR, `${spec.id}.wav`);
  const cached = !FORCE && isFileValid(destPath);

  if (!cached) {
    const tmpPath = `${destPath}.${process.pid}.tmp.wav`;
    const ff = spawnSync(
      'ffmpeg',
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        srcPath,
        '-ar',
        '48000',
        '-c:a',
        'pcm_s16le',
        tmpPath,
      ],
      { encoding: 'utf8' }
    );
    if (ff.status !== 0) {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      throw new Error(`ffmpeg failed on ${spec.srcRel}: ${ff.stderr || ff.stdout}`);
    }
    fs.renameSync(tmpPath, destPath);
  }

  const probe = spawnSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-select_streams',
      'a:0',
      '-show_entries',
      'stream=codec_name,sample_rate,channels,bits_per_sample,duration',
      '-of',
      'json',
      destPath,
    ],
    { encoding: 'utf8' }
  );
  if (probe.status !== 0) {
    throw new Error(`ffprobe failed on ${destPath}: ${probe.stderr}`);
  }
  const stream = JSON.parse(probe.stdout).streams?.[0];
  if (!stream || Number(stream.sample_rate) !== 48000 || stream.codec_name !== 'pcm_s16le') {
    throw new Error(`Unexpected WAV format for ${destPath}: ${JSON.stringify(stream)}`);
  }

  const bytes = fs.statSync(destPath).size;
  console.log(
    `[Audio]   OK ${spec.id.padEnd(28)} (${cached ? 'cached' : '48kHz PCM16'}, ${stream.channels}ch, ${Number(stream.duration).toFixed(2)}s, ${(bytes / 1024).toFixed(0)} KB)`
  );

  return {
    id: spec.id,
    source_repo_rel: `public/audio/${spec.srcRel}`,
    category: spec.category,
    loop: spec.loop,
    role: spec.role,
    file: toPosixRel(RAW_ASSETS_DIR, destPath),
    ue5_content_path: `/Game/Audio/${spec.id}`,
    format: 'wav',
    codec: stream.codec_name,
    sample_rate: Number(stream.sample_rate),
    channels: Number(stream.channels),
    bit_depth: Number(stream.bits_per_sample || 16),
    duration_sec: Number(Number(stream.duration).toFixed(3)),
    bytes,
  };
}

// ============================================================================
// 6. Full Integrity Verification (Dimensions, Mode, Non-Zero Bytes)
// ============================================================================

const PY_AUDIT_IMAGES = String.raw`
import sys, os, json
from PIL import Image

raw_dir = sys.argv[1]
rel_paths = json.loads(sys.stdin.read())
out = {}
for rel in rel_paths:
    abs_p = os.path.join(raw_dir, rel)
    if not os.path.isfile(abs_p):
        raise RuntimeError(f"Missing image: {abs_p}")
    sz = os.path.getsize(abs_p)
    if sz <= 0:
        raise RuntimeError(f"Empty image (0 bytes): {abs_p}")
    with Image.open(abs_p) as im:
        im.verify()
    with Image.open(abs_p) as im:
        w, h = im.size
        mode = im.mode
        fmt = im.format
    out[rel] = {"width": w, "height": h, "mode": mode, "format": fmt, "bytes": sz}

print(json.dumps(out))
`;

function runImageAudit(relPaths) {
  const tmpScript = path.join(os.tmpdir(), `xf404_audit_imgs_${process.pid}.py`);
  fs.writeFileSync(tmpScript, PY_AUDIT_IMAGES, 'utf8');
  try {
    const py = spawnSync('python', [tmpScript, RAW_ASSETS_DIR], {
      input: JSON.stringify(relPaths),
      encoding: 'utf8',
    });
    if (py.status !== 0) {
      throw new Error(`Image integrity audit failed: ${py.stderr || py.stdout}`);
    }
    return JSON.parse(py.stdout);
  } finally {
    if (fs.existsSync(tmpScript)) {
      try { fs.unlinkSync(tmpScript); } catch {}
    }
  }
}

// ============================================================================
// Main Pipeline
// ============================================================================

async function main() {
  const startedAt = Date.now();
  ensureDir(TEXTURES_DIR);
  ensureDir(DECALS_DIR);
  ensureDir(HDRI_DIR);
  ensureDir(AUDIO_DIR);

  console.log('=== [1/5] Fetching Poly Haven 2K/4K CC0 PBR Material Sets (DirectX Normals) ===');
  const phMaterials = await runPool(POLYHAVEN_PBR_SETS, 3, fetchPolyHavenPbrSet);

  console.log('\n=== [2/5] Fetching AmbientCG 4K CC0 Terrazzo Floor Material ===');
  const acgMaterials = await runPool(AMBIENTCG_PBR_SETS, 1, fetchAmbientCgPbrSet);

  console.log('\n=== [3/5] Fetching & Processing AmbientCG 2K-PNG CC0 Decals ===');
  const decals = await runPool(AMBIENTCG_DECAL_SPECS, 3, fetchAmbientCgDecal);

  console.log('\n=== [4/5] Fetching Poly Haven 2K CC0 Night Sky HDRIs ===');
  const hdris = await runPool(POLYHAVEN_HDRI_SPECS, 2, fetchPolyHavenHdri);

  console.log('\n=== [5/5] Transcoding Repo CC0 / Flow Music Audio -> 48kHz 16-bit PCM WAV ===');
  const audioList = AUDIO_TRANSCODE_SPECS.map(transcodeAudioSpec);

  // Build ordered material list (put floor_terrazzo_worn right before floor_concrete_worn)
  const allMaterials = [
    ...phMaterials.slice(0, 3),
    ...acgMaterials,
    ...phMaterials.slice(3),
  ];

  // Audit every image file on disk
  console.log('\n=== [Audit] Verifying every texture, decal, HDRI & WAV on disk ===');
  const imagePaths = [];
  for (const m of allMaterials) {
    for (const rel of Object.values(m.maps)) imagePaths.push(rel);
  }
  for (const d of decals) {
    for (const rel of Object.values(d.maps)) imagePaths.push(rel);
  }
  const imgMeta = runImageAudit(imagePaths);

  const materialsById = {};
  for (const m of allMaterials) {
    const primaryMeta = imgMeta[m.maps.albedo];
    const mapDetails = {};
    for (const [slot, rel] of Object.entries(m.maps)) {
      mapDetails[slot] = {
        path: rel,
        width: imgMeta[rel].width,
        height: imgMeta[rel].height,
        mode: imgMeta[rel].mode,
        bytes: imgMeta[rel].bytes,
      };
    }
    materialsById[m.id] = {
      ...m,
      resolution: `${primaryMeta.width}x${primaryMeta.height}`,
      width: primaryMeta.width,
      height: primaryMeta.height,
      map_details: mapDetails,
    };
  }

  const decalsById = {};
  for (const d of decals) {
    const albMeta = imgMeta[d.maps.albedo];
    if (albMeta.mode !== 'RGBA') {
      throw new Error(`Decal ${d.id} albedo is not RGBA (got ${albMeta.mode})`);
    }
    decalsById[d.id] = {
      ...d,
      resolution: `${albMeta.width}x${albMeta.height}`,
      width: albMeta.width,
      height: albMeta.height,
      aspect: Number((albMeta.width / Math.max(albMeta.height, 1)).toFixed(4)),
    };
  }

  // Verify HDRI headers & non-zero size
  const hdrisById = {};
  for (const h of hdris) {
    const absH = path.join(RAW_ASSETS_DIR, h.file);
    const fd = fs.openSync(absH, 'r');
    const hdrHead = Buffer.alloc(32);
    fs.readSync(fd, hdrHead, 0, 32, 0);
    fs.closeSync(fd);
    const headStr = hdrHead.toString('ascii');
    if (!headStr.startsWith('#?RADIANCE') && !headStr.startsWith('#?RGBE')) {
      throw new Error(`Invalid Radiance HDR header in ${absH}: ${JSON.stringify(headStr)}`);
    }
    hdrisById[h.id] = h;
  }

  const audioById = {};
  for (const a of audioList) {
    const absA = path.join(RAW_ASSETS_DIR, a.file);
    const st = fs.statSync(absA);
    if (st.size === 0) throw new Error(`Empty WAV file: ${absA}`);
    audioById[a.id] = a;
  }

  const totalFiles =
    imagePaths.length + hdris.length + audioList.length;
  const totalBytes =
    Object.values(imgMeta).reduce((acc, v) => acc + v.bytes, 0) +
    hdris.reduce((acc, h) => acc + h.bytes, 0) +
    audioList.reduce((acc, a) => acc + a.bytes, 0);

  const manifest = {
    schema_version: '1.0.0',
    project: 'Xingfuli404_UE5_PTDemo',
    generated_at: new Date().toISOString(),
    paths_base: 'RawAssets',
    conventions: {
      ue5_normal_format: 'directx',
      all_normals_are_directx: true,
      blender_note: 'All normal maps are DirectX (-Y green). In Blender Cycles, invert the G channel (SeparateColor -> 1-G -> CombineColor) before the NormalMap node.',
      ue5_import_note: 'DirectX normal maps require flip_green_channel=False (UE5 default) and compression TC_Normalmap. Set sRGB=False on roughness, ao, displacement, and metallic.',
      audio_format: '48kHz 16-bit signed PCM WAV (pcm_s16le)',
    },
    summary: {
      pbr_material_count: allMaterials.length,
      decal_count: decals.length,
      hdri_count: hdris.length,
      audio_count: audioList.length,
      total_asset_files: totalFiles,
      total_mb: Number((totalBytes / 1024 / 1024).toFixed(2)),
    },
    materials: materialsById,
    decals: decalsById,
    hdris: hdrisById,
    audio: audioById,
  };

  const tmpManifest = `${MANIFEST_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmpManifest, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpManifest, MANIFEST_PATH);

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log('\n============================================================');
  console.log(`ALL ASSETS READY & VERIFIED in ${elapsedSec}s`);
  console.log(
    `  Materials: ${manifest.summary.pbr_material_count} | Decals: ${manifest.summary.decal_count} | ` +
      `HDRIs: ${manifest.summary.hdri_count} | Audio WAVs: ${manifest.summary.audio_count}`
  );
  console.log(`  Total files: ${totalFiles} | Total disk size: ${manifest.summary.total_mb} MB`);
  console.log(`  Manifest: ${MANIFEST_PATH}`);
  console.log('============================================================');
}

main().catch((err) => {
  console.error('\n[FATAL]', err);
  process.exit(1);
});
