import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = process.cwd();
const MODELS_DIR = path.join(ROOT, 'public', 'models');

/** Raw-buffer audited Chen Mo rigs kept uncompressed for verify-char-chenmo-glb / verify-fp-legs-glb */
const UNCOMPRESSED_AUDITED_RIGS = new Set([
  'char_chenmo.glb',
  'char_chenmo_fp_arms.glb',
  'char_chenmo_fp_legs.glb',
]);

function readGlbJson(filePath: string): Record<string, unknown> {
  const buf = fs.readFileSync(filePath);
  assert.ok(buf.byteLength > 1024, `${path.basename(filePath)} is unexpectedly tiny (${buf.byteLength} B)`);
  assert.equal(buf.subarray(0, 4).toString('ascii'), 'glTF', `${path.basename(filePath)} invalid glTF magic`);
  const jsonLen = buf.readUInt32LE(12);
  const jsonType = buf.readUInt32LE(16);
  assert.equal(jsonType, 0x4e4f534a, `${path.basename(filePath)} missing JSON chunk`);
  return JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as Record<string, unknown>;
}

test('all 60 optimized scene/prop/wall/ghost GLBs strip redundant PBR auxiliary maps and use Meshopt + WebP within budget', () => {
  const glbFiles = fs
    .readdirSync(MODELS_DIR)
    .filter((f) => f.endsWith('.glb'))
    .sort();

  const targetFiles = glbFiles.filter((f) => !UNCOMPRESSED_AUDITED_RIGS.has(f));
  assert.equal(targetFiles.length, 60, `Expected 60 optimized GLBs, found ${targetFiles.length}`);

  let totalBytes = 0;
  let totalTextures = 0;

  for (const fileName of targetFiles) {
    const filePath = path.join(MODELS_DIR, fileName);
    totalBytes += fs.statSync(filePath).size;

    const json = readGlbJson(filePath);
    const extsUsed = (json.extensionsUsed as string[] | undefined) ?? [];
    assert.ok(
      extsUsed.includes('EXT_meshopt_compression'),
      `${fileName} missing EXT_meshopt_compression`
    );

    const materials = (json.materials as Array<Record<string, unknown>> | undefined) ?? [];
    for (const mat of materials) {
      const matName = String(mat.name ?? '(unnamed)');
      const pbr = (mat.pbrMetallicRoughness as Record<string, unknown> | undefined) ?? {};
      assert.equal(mat.normalTexture, undefined, `${fileName} material "${matName}" still embeds normalTexture`);
      assert.equal(
        mat.occlusionTexture,
        undefined,
        `${fileName} material "${matName}" still embeds occlusionTexture`
      );
      assert.equal(
        pbr.metallicRoughnessTexture,
        undefined,
        `${fileName} material "${matName}" still embeds metallicRoughnessTexture`
      );
    }

    const images = (json.images as Array<Record<string, unknown>> | undefined) ?? [];
    if (images.length > 0) {
      assert.ok(
        extsUsed.includes('EXT_texture_webp'),
        `${fileName} has ${images.length} images but does not declare EXT_texture_webp`
      );
      for (const img of images) {
        assert.equal(
          img.mimeType,
          'image/webp',
          `${fileName} embedded image should be image/webp, got ${String(img.mimeType)}`
        );
      }
      totalTextures += images.length;
    }
  }

  assert.ok(totalTextures >= 180, `Expected surviving baseColor/emissive WebP textures, got ${totalTextures}`);
  assert.ok(
    totalBytes <= 6.0 * 1024 * 1024,
    `Total size of 60 optimized GLBs (${(totalBytes / (1024 * 1024)).toFixed(2)} MB) exceeds 6.00 MB budget`
  );
});

test('all 5 runtime GLB scene loaders use the shared Meshopt-configured gltfLoaderFactory', () => {
  const loaderFiles = [
    'src/scene/propModelsLoader.ts',
    'src/scene/wallPlasterTextures.ts',
    'src/scene/corridorModels.ts',
    'src/scene/chenMoFpArms.ts',
    'src/scene/chenMoFpLegs.ts',
  ];
  for (const rel of loaderFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.match(
      src,
      /createConfiguredGltfLoader/,
      `${rel} must use createConfiguredGltfLoader() so EXT_meshopt_compression GLBs decode cleanly`
    );
  }
});
