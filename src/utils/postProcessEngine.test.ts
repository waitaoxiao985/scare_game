import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ANALOG_HORROR_FILM_SHADER, computeHorrorPostParams } from './postProcessEngine';
import { applyPixelRetroMaterials } from '../scene/pixelMaterialPass';

test('computeHorrorPostParams stays subtle and crisp at calm resting exploration', () => {
  const calm = computeHorrorPostParams({
    heartbeatTension: 0.02,
    ghostGazeIntensity: 0,
    beamHitIntensity: 0,
    triggerIntensity: 0,
    lowBatterySeverity: 0,
    cardiacOverloadRatio: 0,
  });

  assert.ok(calm.grainAmount >= 0.025 && calm.grainAmount <= 0.045);
  assert.ok(calm.chromaShift > 0 && calm.chromaShift <= 0.0015);
  assert.ok(calm.bloomStrength >= 0.3 && calm.bloomStrength <= 0.42);
  assert.equal(calm.lensWarp, 0);
});

test('computeHorrorPostParams escalates RGB chroma shift, grain, and lens warp smoothly under panic and ghost gaze', () => {
  const calm = computeHorrorPostParams({
    heartbeatTension: 0.1,
    ghostGazeIntensity: 0,
    beamHitIntensity: 0,
    triggerIntensity: 0,
    lowBatterySeverity: 0,
    cardiacOverloadRatio: 0,
  });

  const tense = computeHorrorPostParams({
    heartbeatTension: 0.65,
    ghostGazeIntensity: 0.55,
    beamHitIntensity: 0.7,
    triggerIntensity: 0,
    lowBatterySeverity: 0,
    cardiacOverloadRatio: 0,
  });

  const critical = computeHorrorPostParams({
    heartbeatTension: 0.98,
    ghostGazeIntensity: 0.95,
    beamHitIntensity: 1.0,
    triggerIntensity: 0.85,
    lowBatterySeverity: 0.7,
    cardiacOverloadRatio: 0.9,
  });

  assert.ok(tense.chromaShift > calm.chromaShift * 3);
  assert.ok(critical.chromaShift > tense.chromaShift);
  assert.ok(critical.grainAmount > tense.grainAmount);
  assert.ok(critical.lensWarp > tense.lensWarp);
  assert.ok(critical.bloomStrength > calm.bloomStrength);

  // Safe upper bounds so the frame stays readable even at 196 BPM
  assert.ok(critical.chromaShift <= 0.012);
  assert.ok(critical.grainAmount <= 0.115);
  assert.ok(critical.vignetteStrength <= 0.64);
  assert.ok(critical.lensWarp <= 0.042);
});

test('computeHorrorPostParams safely clamps out-of-range and NaN inputs', () => {
  const safe = computeHorrorPostParams({
    heartbeatTension: Number.NaN,
    ghostGazeIntensity: 99,
    beamHitIntensity: -5,
    triggerIntensity: Infinity,
    lowBatterySeverity: -1,
    cardiacOverloadRatio: 5,
  });

  assert.ok(Number.isFinite(safe.chromaShift) && safe.chromaShift <= 0.012);
  assert.ok(Number.isFinite(safe.grainAmount) && safe.grainAmount <= 0.115);
  assert.ok(Number.isFinite(safe.bloomStrength) && safe.bloomStrength <= 0.72);
});

test('ANALOG_HORROR_FILM_SHADER preserves legacy uniforms and exposes VHS pixel-retro uniforms', () => {
  const u = ANALOG_HORROR_FILM_SHADER.uniforms;

  // Legacy uniforms remain intact with backward-compatible defaults
  assert.equal(u.tDiffuse.value, null);
  assert.equal(u.uTime.value, 0);
  assert.equal(u.uGrainAmount.value, 0.034);
  assert.equal(u.uChromaShift.value, 0.001);
  assert.equal(u.uVignetteStrength.value, 0.26);
  assert.equal(u.uLensWarp.value, 0.0);
  assert.equal(u.uHallucMix.value, 0);
  assert.equal(u.uHallucHue.value, 0);
  assert.equal(u.uHallucSat.value, 1);
  assert.equal(u.uHallucContrast.value, 1);
  assert.equal(u.uHallucBright.value, 1);
  assert.equal(u.uHallucInvert.value, 0);
  assert.equal(u.uHallucTintAmount.value, 0);

  // New 540p crisp pixel-retro & VHS uniforms and defaults
  assert.equal(u.uPixelEnabled.value, 1.0);
  assert.equal(u.uPixelResolution.value.x, 960);
  assert.equal(u.uPixelResolution.value.y, 540);
  assert.equal(u.uColorLevels.value, 16.0);
  assert.equal(u.uDitherStrength.value, 0.78);
  assert.equal(u.uVhsTracking.value, 0.12);
  assert.equal(u.uScanlineStrength.value, 0.085);
  assert.equal(u.uCrtCurvature.value, 0.038);

  // Fragment shader contains CRT curvature, crushed shadows, Bayer 4x4 dithering, VHS head-switching & scanlines
  const frag = ANALOG_HORROR_FILM_SHADER.fragmentShader;
  assert.match(frag, /uCrtCurvature/);
  assert.match(frag, /uPixelEnabled/);
  assert.match(frag, /shadowCrush/);
  assert.match(frag, /bayer4x4/);
  assert.match(frag, /0\.028/);
  assert.match(frag, /uColorLevels/);
  assert.match(frag, /uScanlineStrength/);
});

test('applyPixelRetroMaterials preserves mipmapped minFilter on text/clipboard textures while keeping wall textures nearest', () => {
  const root = new THREE.Group();

  // 1. Regular corridor wall mesh -> NearestFilter + mipmaps off + normalMap stripped + roughness >= 0.78
  const wallTex = new THREE.Texture();
  const wallNormal = new THREE.Texture();
  const wallMat = new THREE.MeshStandardMaterial({
    name: 'corridor_plaster',
    map: wallTex,
    normalMap: wallNormal,
    roughness: 0.35,
  });
  const wallMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), wallMat);
  wallMesh.name = 'wall_segment';
  root.add(wallMesh);

  // 2. Chen Mo left-hand clipboard nested 2 levels beneath clipboard_left -> LinearMipmapLinearFilter + Nearest mag
  const clipboardRoot = new THREE.Group();
  clipboardRoot.name = 'clipboard_left';
  const paperHolder = new THREE.Group();
  paperHolder.name = 'holder_inner';
  const rulesTex = new THREE.Texture();
  const rulesMat = new THREE.MeshStandardMaterial({ name: 'sheet_mat', map: rulesTex, roughness: 0.4 });
  const rulesMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.3), rulesMat);
  rulesMesh.name = 'mesh_01';
  paperHolder.add(rulesMesh);
  clipboardRoot.add(paperHolder);
  root.add(clipboardRoot);

  // 3. Texture explicitly flagged with __preserveTextReadability (even on a generic node)
  const plaqueTex = new THREE.Texture();
  plaqueTex.userData = { __preserveTextReadability: true };
  const plaqueMat = new THREE.MeshStandardMaterial({ name: 'generic_mat', map: plaqueTex });
  const plaqueMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.2), plaqueMat);
  plaqueMesh.name = 'generic_plane';
  root.add(plaqueMesh);

  const count = applyPixelRetroMaterials(root);
  assert.equal(count, 3);

  // Wall gets crunchy NearestFilter + stripped normal map + matte roughness
  assert.equal(wallTex.minFilter, THREE.NearestFilter);
  assert.equal(wallTex.magFilter, THREE.NearestFilter);
  assert.equal(wallTex.generateMipmaps, false);
  assert.equal(wallTex.anisotropy, 1);
  assert.equal(wallMat.normalMap, null);
  assert.ok(wallMat.roughness >= 0.78);

  // Clipboard child (2 levels under clipboard_left) preserves mipmapped minFilter + anisotropy 4
  assert.equal(rulesTex.minFilter, THREE.LinearMipmapLinearFilter);
  assert.equal(rulesTex.magFilter, THREE.NearestFilter);
  assert.equal(rulesTex.generateMipmaps, true);
  assert.equal(rulesTex.anisotropy, 4);

  // Explicitly flagged texture preserves mipmapped minFilter + anisotropy 4
  assert.equal(plaqueTex.minFilter, THREE.LinearMipmapLinearFilter);
  assert.equal(plaqueTex.magFilter, THREE.NearestFilter);
  assert.equal(plaqueTex.generateMipmaps, true);
  assert.equal(plaqueTex.anisotropy, 4);

  // Idempotent on second pass
  assert.equal(applyPixelRetroMaterials(root), 0);
});
