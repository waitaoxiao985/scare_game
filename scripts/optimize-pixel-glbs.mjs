#!/usr/bin/env node
/**
 * Surgical GLB optimizer for 《幸福里 404》 540p retro pixel-art pipeline:
 * 1. Strips redundant PBR auxiliary textures already discarded at runtime by `pixelMaterialPass.ts`
 *    (`normalTexture`, `metallicRoughnessTexture`, `occlusionTexture`).
 * 2. Preserves EVERY node name, pivot transform, bone rig, animation clip, and material name
 *    (NO flatten / join / prune of nodes or materials).
 * 3. Compresses surviving `baseColor` / `emissive` textures to pixel-art-sized `EXT_texture_webp`.
 * 4. Compresses geometry & animations with `EXT_meshopt_compression` (decoded by Three.js MeshoptDecoder).
 * 5. Leaves the 3 raw-buffer-audited Chen Mo GLBs untouched (`char_chenmo*.glb`).
 *
 * Usage:
 *   node scripts/optimize-pixel-glbs.mjs --dry-run <outDir>
 *   node scripts/optimize-pixel-glbs.mjs --apply
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const MODELS_DIR = path.join(ROOT, 'public', 'models');

const SKIP_FILES = new Set([
  'char_chenmo.glb',
  'char_chenmo_fp_arms.glb',
  'char_chenmo_fp_legs.glb',
]);

const GLOSS_EXEMPT_NAME_RE =
  /glass|mirror|lens|window|chrome|reflect|bulb|lamp|led|glow|emissive|screen|water|puddle|flame|candle/i;

function getTextureBudget(fileName) {
  if (fileName === 'prop_meterbox_90s.glb') {
    return { maxDim: 512, quality: 90 };
  }
  if (fileName === 'lin_suqiu.glb') {
    return { maxDim: 512, quality: 86 };
  }
  if (fileName === 'wall_plaster_shell.glb') {
    return { maxDim: 512, quality: 84 };
  }
  return { maxDim: 256, quality: 84 };
}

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
  throw new Error(
    'Could not locate @gltf-transform/core. Run `npx --yes @gltf-transform/cli --version` once first.'
  );
}

async function importFromDir(nodeModulesDir, pkgName) {
  const req = createRequire(path.join(nodeModulesDir, '__resolver__.cjs'));
  const resolved = req.resolve(pkgName);
  return import(pathToFileURL(resolved).href);
}

function snapshotStructure(doc) {
  const root = doc.getRoot();
  const nodeNames = root.listNodes().map((n) => n.getName()).sort();
  const materialNames = root.listMaterials().map((m) => m.getName()).sort();
  const animNames = root.listAnimations().map((a) => a.getName()).sort();
  const meshCount = root.listMeshes().length;
  const skinCount = root.listSkins().length;
  return { nodeNames, materialNames, animNames, meshCount, skinCount };
}

function assertSameArray(label, before, after, fileName) {
  if (before.length !== after.length || before.some((v, i) => v !== after[i])) {
    throw new Error(
      `[${fileName}] ${label} changed! before=${JSON.stringify(before)} after=${JSON.stringify(after)}`
    );
  }
}

async function main() {
  const args = process.argv.slice(2);
  const applyMode = args.includes('--apply');
  const dryRunIdx = args.indexOf('--dry-run');
  const outDir = dryRunIdx >= 0 ? path.resolve(args[dryRunIdx + 1]) : applyMode ? MODELS_DIR : null;

  if (!outDir) {
    console.error('Usage: node scripts/optimize-pixel-glbs.mjs --dry-run <outDir> | --apply');
    process.exit(1);
  }
  fs.mkdirSync(outDir, { recursive: true });

  const filterIdx = args.indexOf('--only');
  const onlySet =
    filterIdx >= 0 ? new Set(args[filterIdx + 1].split(',').map((s) => s.trim())) : null;

  const nmDir = findGltfTransformNodeModules();
  const core = await importFromDir(nmDir, '@gltf-transform/core');
  const exts = await importFromDir(nmDir, '@gltf-transform/extensions');
  const fns = await importFromDir(nmDir, '@gltf-transform/functions');
  const meshoptMod = await importFromDir(nmDir, 'meshoptimizer');
  const sharpMod = await importFromDir(nmDir, 'sharp');

  const MeshoptEncoder = meshoptMod.MeshoptEncoder ?? meshoptMod.default?.MeshoptEncoder;
  const MeshoptDecoder = meshoptMod.MeshoptDecoder ?? meshoptMod.default?.MeshoptDecoder;
  const sharp = sharpMod.default ?? sharpMod;

  await MeshoptEncoder.ready;
  await MeshoptDecoder.ready;

  const io = new core.NodeIO()
    .registerExtensions(exts.ALL_EXTENSIONS)
    .registerDependencies({
      'meshopt.decoder': MeshoptDecoder,
      'meshopt.encoder': MeshoptEncoder,
    });

  const allFiles = fs
    .readdirSync(MODELS_DIR)
    .filter((f) => f.endsWith('.glb'))
    .sort();

  let totalBefore = 0;
  let totalAfter = 0;
  let strippedTexturesTotal = 0;
  let processedCount = 0;

  for (const fileName of allFiles) {
    if (SKIP_FILES.has(fileName)) continue;
    if (onlySet && !onlySet.has(fileName)) continue;

    const inPath = path.join(MODELS_DIR, fileName);
    const outPath = path.join(outDir, fileName);
    const beforeSize = fs.statSync(inPath).size;

    const doc = await io.read(inPath);
    const beforeSnap = snapshotStructure(doc);

    // 1. Surgically strip PBR auxiliary maps already discarded at runtime by pixelMaterialPass.ts
    for (const mat of doc.getRoot().listMaterials()) {
      const hadMR = Boolean(mat.getMetallicRoughnessTexture());
      mat.setNormalTexture(null);
      mat.setMetallicRoughnessTexture(null);
      mat.setOcclusionTexture(null);

      // Keep matte roughness sane once roughnessMap is removed (exempt glass/lens/emissive/chrome)
      const matName = mat.getName() || '';
      const em = mat.getEmissiveFactor();
      const isEmissive = em[0] + em[1] + em[2] > 0.25 || Boolean(mat.getEmissiveTexture());
      const isTransparent = mat.getAlphaMode() !== 'OPAQUE' || mat.getAlpha() < 0.98;
      const isChrome = mat.getMetallicFactor() >= 0.85 && mat.getRoughnessFactor() <= 0.2;
      const exempt =
        isTransparent || isEmissive || isChrome || GLOSS_EXEMPT_NAME_RE.test(matName);

      if (!exempt) {
        if (hadMR || mat.getRoughnessFactor() < 0.78) {
          mat.setRoughnessFactor(Math.max(0.78, mat.getRoughnessFactor()));
        }
        if (mat.getMetallicFactor() > 0.35) {
          mat.setMetallicFactor(0.35);
        }
      }
    }

    // Dispose ONLY unreferenced Texture objects (never drop materials/nodes/meshes/clips)
    let strippedHere = 0;
    for (const tex of [...doc.getRoot().listTextures()]) {
      if (tex.listParents().length <= 1) {
        tex.dispose();
        strippedHere += 1;
      }
    }
    strippedTexturesTotal += strippedHere;

    // 2. Transcode surviving baseColor/emissive textures to pixel-art WebP (EXT_texture_webp)
    const { maxDim, quality } = getTextureBudget(fileName);
    if (doc.getRoot().listTextures().length > 0) {
      await doc.transform(
        fns.textureCompress({
          encoder: sharp,
          targetFormat: 'webp',
          resize: [maxDim, maxDim],
          quality,
          effort: 60,
        })
      );
    }

    // 3. Compress geometry, morphs & animations losslessly with EXT_meshopt_compression (FILTER mode:
    //    bit-exact vertex coordinates, pivots, skins, UVs & 100% identical node/material hierarchy)
    doc
      .createExtension(exts.EXTMeshoptCompression)
      .setRequired(true)
      .setEncoderOptions({
        method: exts.EXTMeshoptCompression.EncoderMethod.FILTER,
      });

    const afterSnap = snapshotStructure(doc);
    assertSameArray('nodeNames', beforeSnap.nodeNames, afterSnap.nodeNames, fileName);
    assertSameArray('materialNames', beforeSnap.materialNames, afterSnap.materialNames, fileName);
    assertSameArray('animNames', beforeSnap.animNames, afterSnap.animNames, fileName);
    if (beforeSnap.meshCount !== afterSnap.meshCount) {
      throw new Error(`[${fileName}] meshCount changed ${beforeSnap.meshCount} -> ${afterSnap.meshCount}`);
    }
    if (beforeSnap.skinCount !== afterSnap.skinCount) {
      throw new Error(`[${fileName}] skinCount changed ${beforeSnap.skinCount} -> ${afterSnap.skinCount}`);
    }

    // Write self-contained binary GLB atomically via writeBinary() (never .tmp extension!)
    const glbBytes = await io.writeBinary(doc);
    if (
      glbBytes.byteLength < 1024 ||
      glbBytes[0] !== 0x67 ||
      glbBytes[1] !== 0x6c ||
      glbBytes[2] !== 0x54 ||
      glbBytes[3] !== 0x46
    ) {
      throw new Error(`[${fileName}] Invalid GLB binary output (${glbBytes.byteLength} bytes)`);
    }
    const tmpPath = `${outPath}.tmp`;
    fs.writeFileSync(tmpPath, glbBytes);
    fs.renameSync(tmpPath, outPath);

    const afterSize = glbBytes.byteLength;
    totalBefore += beforeSize;
    totalAfter += afterSize;
    processedCount += 1;

    const pct = ((1 - afterSize / beforeSize) * 100).toFixed(1);
    console.log(
      `${fileName.padEnd(36)} ${(beforeSize / 1024).toFixed(1).padStart(6)} KB -> ${(afterSize / 1024).toFixed(1).padStart(6)} KB (-${pct}%)  strippedTex=${strippedHere}`
    );
  }

  const savedMB = ((totalBefore - totalAfter) / (1024 * 1024)).toFixed(2);
  const pctTotal = ((1 - totalAfter / totalBefore) * 100).toFixed(1);
  console.log('------------------------------------------------------------------------');
  console.log(
    `Processed ${processedCount} GLBs: ${(totalBefore / 1024 / 1024).toFixed(2)} MB -> ${(totalAfter / 1024 / 1024).toFixed(2)} MB (saved ${savedMB} MB, -${pctTotal}%), stripped ${strippedTexturesTotal} redundant PBR textures.`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
