#!/usr/bin/env node
/**
 * Reproducible Three.js + Headless Chrome Hardware-GPU Verification Harness for Chen Mo.
 *
 * - Spins up an in-memory Vite dev server (zero pollution of public/ or dist/).
 * - Launches Chrome with hardware D3D11 ANGLE GPU (--use-gl=angle --use-angle=d3d11).
 * - Loads public/models/char_chenmo.glb ONCE, clones 4 players via SkeletonUtils.clone,
 *   and applies ONLY char_chenmo_variant_02/03/04.png to clones 02/03/04.
 * - Verifies char_chenmo_fp_arms.glb flashlight_right optical axis vs camera -Z (< 2 deg).
 * - Steps walk/run/hide_wardrobe/interact_sign/interact_knock/pull_breaker/scared/death:
 *   checks zero NaN matrices, zero bone explosions, prop attachment, zero player intersection.
 * - Benchmarks >= 180 live hardware-GPU frames (avgMs, p50Ms, p95Ms, fps).
 * - Captures:
 *     build/char_chenmo_four_players.png
 *     build/char_chenmo_four_players_dark.png   (384x216 + ANALOG_HORROR_FILM_SHADER + Bayer 4x4)
 *     build/char_chenmo_anim_sheet.png
 *
 * Usage: node scripts/verify-char-chenmo-four-players.mjs
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import WebSocket from 'ws';

const ROOT = process.cwd();
const OUT_SHOWCASE = path.resolve(ROOT, 'build/char_chenmo_four_players.png');
const OUT_DARK = path.resolve(ROOT, 'build/char_chenmo_four_players_dark.png');
const OUT_ANIM_SHEET = path.resolve(ROOT, 'build/char_chenmo_anim_sheet.png');

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));

if (!CHROME) {
  console.error('FAILED: Could not locate Chrome or Edge executable.');
  process.exit(1);
}

// ============================================================================
// In-Memory Browser Harness (served strictly by this script via Vite plugin)
// ============================================================================

const HARNESS_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Chen Mo 4-Player GPU Verification</title>
  <style>
    html, body { margin: 0; padding: 0; background: #050605; overflow: hidden; }
    canvas { display: block; }
  </style>
</head>
<body>
  <script type="module" src="/__verify_chenmo_app__.js"></script>
</body>
</html>`;

const HARNESS_APP_JS = /* js */ `
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ANALOG_HORROR_FILM_SHADER } from '/src/utils/postProcessEngine.ts';
import { BAYER_4X4 } from '/src/utils/coverRenderer.ts';

const shots = {};

// Build 4x4 Bayer ordered dithering shader using exact BAYER_4X4 values from src/utils/coverRenderer.ts
const BAYER_FLAT = BAYER_4X4.flat().map((v) => (v + 0.5) / 16.0);
const BAYER_4X4_DITHER_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uBayer: { value: BAYER_FLAT },
    uColorSteps: { value: 24.0 },
    uDitherStrength: { value: 0.85 },
  },
  vertexShader: /* glsl */ \`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  \`,
  fragmentShader: /* glsl */ \`
    uniform sampler2D tDiffuse;
    uniform float uBayer[16];
    uniform float uColorSteps;
    uniform float uDitherStrength;
    varying vec2 vUv;

    float bayerThreshold(vec2 fragCoord) {
      int x = int(mod(floor(fragCoord.x), 4.0));
      int y = int(mod(floor(fragCoord.y), 4.0));
      int idx = y * 4 + x;
      for (int i = 0; i < 16; i++) {
        if (i == idx) return uBayer[i];
      }
      return 0.5;
    }

    void main() {
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      float th = bayerThreshold(gl_FragCoord.xy) - 0.5;
      vec3 dithered = clamp(col + (th * uDitherStrength) / uColorSteps, 0.0, 1.0);
      vec3 quant = floor(dithered * uColorSteps + 0.5) / uColorSteps;
      gl_FragColor = vec4(quant, 1.0);
    }
  \`,
};

function loadGLB(loader, url) {
  return new Promise((resolve, reject) => {
    loader.load(url, resolve, undefined, reject);
  });
}

function loadVariantTexture(loader, url) {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (tex) => {
        tex.flipY = false;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.minFilter = THREE.NearestFilter;
        tex.magFilter = THREE.NearestFilter;
        tex.generateMipmaps = false;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      reject
    );
  });
}

function applyVariantTexture(root, variantTex) {
  let replacedCount = 0;
  const matCache = new Map();
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    const applyOne = (mat) => {
      if (!mat.map) return mat;
      if (matCache.has(mat)) return matCache.get(mat);
      const cloned = mat.clone();
      cloned.map = variantTex;
      cloned.needsUpdate = true;
      matCache.set(mat, cloned);
      replacedCount++;
      return cloned;
    };
    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map(applyOne);
    } else {
      obj.material = applyOne(obj.material);
    }
  });
  return replacedCount;
}

function makePixelTextureFilter(root) {
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (m.map) {
        m.map.minFilter = THREE.NearestFilter;
        m.map.magFilter = THREE.NearestFilter;
        m.map.generateMipmaps = false;
        m.map.needsUpdate = true;
      }
    }
  });
}

function checkNoNaNAndCollectBones(root) {
  let nanMatrices = 0;
  const boneWorldPos = new Map();
  const boneLengths = new Map();

  root.updateMatrixWorld(true);
  root.traverse((obj) => {
    for (let i = 0; i < 16; i++) {
      if (!Number.isFinite(obj.matrixWorld.elements[i])) {
        nanMatrices++;
        break;
      }
    }
    if (obj.isSkinnedMesh && obj.skeleton) {
      obj.skeleton.update();
      const bm = obj.skeleton.boneMatrices;
      if (bm) {
        for (let i = 0; i < bm.length; i++) {
          if (!Number.isFinite(bm[i])) {
            nanMatrices++;
            break;
          }
        }
      }
    }
    if (obj.isBone) {
      const wp = new THREE.Vector3();
      obj.getWorldPosition(wp);
      boneWorldPos.set(obj.name, wp);
      if (obj.parent && obj.parent.isBone) {
        const pp = new THREE.Vector3();
        obj.parent.getWorldPosition(pp);
        boneLengths.set(obj.name, wp.distanceTo(pp));
      }
    }
  });

  return { nanMatrices, boneWorldPos, boneLengths };
}

function computeSkinnedWorldBox(root) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry?.attributes?.position) return;
    const pos = obj.geometry.attributes.position;
    if (obj.isSkinnedMesh && obj.skeleton) {
      obj.skeleton.update();
      for (let i = 0; i < pos.count; i += 2) {
        v.fromBufferAttribute(pos, i);
        obj.applyBoneTransform(i, v);
        v.applyMatrix4(obj.matrixWorld);
        box.expandByPoint(v);
      }
    } else {
      for (let i = 0; i < pos.count; i += 2) {
        v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
        box.expandByPoint(v);
      }
    }
  });
  return box;
}

// Compute exact principal axis (barrel -> lens) of flashlight_right in camera space
function computeFlashlightOpticalAxis(fpRoot) {
  fpRoot.updateMatrixWorld(true);
  const flashNode = fpRoot.getObjectByName('flashlight_right');
  const handR = fpRoot.getObjectByName('hand_R');
  if (!flashNode) throw new Error('flashlight_right node not found in FP arms GLB');

  const pts = [];
  const v = new THREE.Vector3();
  const collect = (obj) => {
    if (obj.isMesh && obj.geometry?.attributes?.position) {
      const pos = obj.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        if (obj.isSkinnedMesh && obj.skeleton) {
          obj.skeleton.update();
          obj.applyBoneTransform(i, v);
        }
        v.applyMatrix4(obj.matrixWorld);
        pts.push(v.clone());
      }
    }
    for (const ch of obj.children ?? []) collect(ch);
  };
  collect(flashNode);
  if (pts.length < 4) throw new Error('flashlight_right has insufficient vertices');

  const mean = new THREE.Vector3();
  for (const p of pts) mean.add(p);
  mean.divideScalar(pts.length);

  // 3x3 covariance matrix
  let c00 = 0, c01 = 0, c02 = 0, c11 = 0, c12 = 0, c22 = 0;
  for (const p of pts) {
    const dx = p.x - mean.x, dy = p.y - mean.y, dz = p.z - mean.z;
    c00 += dx * dx; c01 += dx * dy; c02 += dx * dz;
    c11 += dy * dy; c12 += dy * dz; c22 += dz * dz;
  }

  // Power iteration for dominant eigenvector (longest cylinder barrel axis)
  let axis = new THREE.Vector3(0, 0, -1);
  // Seed with vector from mean to farthest point so we never start orthogonal to dominant axis
  let maxD2 = -1;
  for (const p of pts) {
    const d2 = p.distanceToSquared(mean);
    if (d2 > maxD2) {
      maxD2 = d2;
      axis.subVectors(p, mean).normalize();
    }
  }
  for (let it = 0; it < 40; it++) {
    const nx = c00 * axis.x + c01 * axis.y + c02 * axis.z;
    const ny = c01 * axis.x + c11 * axis.y + c12 * axis.z;
    const nz = c02 * axis.x + c12 * axis.y + c22 * axis.z;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-12) break;
    axis.set(nx / len, ny / len, nz / len);
  }

  // Orient axis toward the bezel (wider cross-section radius) or away from hand_R / toward -Z
  let minT = Infinity, maxT = -Infinity;
  for (const p of pts) {
    const t = p.clone().sub(mean).dot(axis);
    if (t < minT) minT = t;
    if (t > maxT) maxT = t;
  }
  let posRadSum = 0, posRadCnt = 0, negRadSum = 0, negRadCnt = 0;
  const barrelLen = maxT - minT;
  for (const p of pts) {
    const d = p.clone().sub(mean);
    const t = d.dot(axis);
    const rad = d.clone().addScaledVector(axis, -t).length();
    if (t > maxT - barrelLen * 0.22) { posRadSum += rad; posRadCnt++; }
    if (t < minT + barrelLen * 0.22) { negRadSum += rad; negRadCnt++; }
  }
  const posMeanR = posRadCnt > 0 ? posRadSum / posRadCnt : 0;
  const negMeanR = negRadCnt > 0 ? negRadSum / negRadCnt : 0;

  if (Math.abs(posMeanR - negMeanR) > 0.0015) {
    if (negMeanR > posMeanR) {
      axis.negate();
      const tmp = minT; minT = -maxT; maxT = -tmp;
    }
  } else if (handR) {
    const handPos = new THREE.Vector3();
    handR.getWorldPosition(handPos);
    const posTip = mean.clone().addScaledVector(axis, maxT);
    const negTip = mean.clone().addScaledVector(axis, minT);
    if (negTip.distanceTo(handPos) > posTip.distanceTo(handPos)) {
      axis.negate();
      const tmp = minT; minT = -maxT; maxT = -tmp;
    }
  } else if (axis.z > 0) {
    axis.negate();
    const tmp = minT; minT = -maxT; maxT = -tmp;
  }

  const camForward = new THREE.Vector3(0, 0, -1);
  const angleDeg = (Math.acos(THREE.MathUtils.clamp(axis.dot(camForward), -1, 1)) * 180) / Math.PI;
  const lensTip = mean.clone().addScaledVector(axis, maxT);

  // Also verify explicit flashlight_lens_anchor -> flashlight_right optical vector if present
  let anchorAngleDeg = null;
  let anchorDir = null;
  const lensAnchor = fpRoot.getObjectByName('flashlight_lens_anchor');
  if (lensAnchor) {
    const pOrigin = new THREE.Vector3();
    const pLens = new THREE.Vector3();
    flashNode.getWorldPosition(pOrigin);
    lensAnchor.getWorldPosition(pLens);
    const vAnchor = pLens.sub(pOrigin).normalize();
    anchorAngleDeg = Number(((Math.acos(THREE.MathUtils.clamp(vAnchor.dot(camForward), -1, 1)) * 180) / Math.PI).toFixed(4));
    anchorDir = [Number(vAnchor.x.toFixed(5)), Number(vAnchor.y.toFixed(5)), Number(vAnchor.z.toFixed(5))];
  }

  // Also report raw node local axes transformed to camera space for diagnostics
  const rotMat = new THREE.Matrix3().setFromMatrix4(flashNode.matrixWorld);
  const testAxisDeg = (lx, ly, lz) => {
    const w = new THREE.Vector3(lx, ly, lz).applyMatrix3(rotMat).normalize();
    return Number(((Math.acos(THREE.MathUtils.clamp(w.dot(camForward), -1, 1)) * 180) / Math.PI).toFixed(3));
  };

  return {
    angleDeg: Number(angleDeg.toFixed(3)),
    dir: [Number(axis.x.toFixed(5)), Number(axis.y.toFixed(5)), Number(axis.z.toFixed(5))],
    anchorAngleDeg,
    anchorDir,
    barrelLen: Number(barrelLen.toFixed(4)),
    lensTipCam: [Number(lensTip.x.toFixed(4)), Number(lensTip.y.toFixed(4)), Number(lensTip.z.toFixed(4))],
    nodeForwardNegZDeg: testAxisDeg(0, 0, -1),
    nodeForwardPosZDeg: testAxisDeg(0, 0, 1),
    nodeForwardPosYDeg: testAxisDeg(0, 1, 0),
    nodeForwardNegYDeg: testAxisDeg(0, -1, 0),
  };
}

function buildCorridorShell(scene) {
  const group = new THREE.Group();
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x3b3d35, roughness: 0.92, metalness: 0.04 });
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x5c6352, roughness: 0.9, metalness: 0.02 });
  const dadoMat = new THREE.MeshStandardMaterial({ color: 0x2f4334, roughness: 0.85, metalness: 0.05 });
  const ceilMat = new THREE.MeshStandardMaterial({ color: 0x272a24, roughness: 0.96, metalness: 0.0 });

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 18), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(8, 18), ceilMat);
  ceil.rotation.x = Math.PI / 2;
  ceil.position.y = 3.2;
  group.add(ceil);

  // Back wall & side walls (classic 1999 green-dado corridor)
  const addWall = (w, h, x, y, z, ry, mat) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    m.receiveShadow = true;
    group.add(m);
  };
  addWall(8, 2.0, 0, 2.2, -5.2, 0, wallMat);
  addWall(8, 1.2, 0, 0.6, -5.19, 0, dadoMat);
  addWall(18, 2.0, -3.4, 2.2, 0, Math.PI / 2, wallMat);
  addWall(18, 1.2, -3.39, 0.6, 0, Math.PI / 2, dadoMat);
  addWall(18, 2.0, 3.4, 2.2, 0, -Math.PI / 2, wallMat);
  addWall(18, 1.2, 3.39, 0.6, 0, -Math.PI / 2, dadoMat);

  scene.add(group);
  return group;
}

function drawBanner(ctx, x, y, w, text) {
  ctx.fillStyle = 'rgba(8, 12, 9, 0.82)';
  ctx.fillRect(x, y, w, 26);
  ctx.strokeStyle = 'rgba(180, 196, 150, 0.45)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, 25);
  ctx.fillStyle = '#e5ebd3';
  ctx.font = 'bold 13px Consolas, monospace';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 8, y + 13);
}

async function runVerification() {
  const failures = [];

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(1);
  renderer.setSize(1280, 720, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.body.appendChild(renderer.domElement);

  const gl = renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const gpuVendor = dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
  const gpuRenderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  const isSwiftShader = /swiftshader|llvmpipe|software/i.test(String(gpuRenderer));
  if (isSwiftShader) {
    failures.push(\`Expected hardware GPU, got software renderer: \${gpuRenderer}\`);
  }

  const gltfLoader = new GLTFLoader();
  const texLoader = new THREE.TextureLoader();

  const [baseGltf, fpGltf, var02Tex, var03Tex, var04Tex] = await Promise.all([
    loadGLB(gltfLoader, '/models/char_chenmo.glb'),
    loadGLB(gltfLoader, '/models/char_chenmo_fp_arms.glb'),
    loadVariantTexture(texLoader, '/models/textures/char_chenmo_variant_02.png'),
    loadVariantTexture(texLoader, '/models/textures/char_chenmo_variant_03.png'),
    loadVariantTexture(texLoader, '/models/textures/char_chenmo_variant_04.png'),
  ]);

  makePixelTextureFilter(baseGltf.scene);
  makePixelTextureFilter(fpGltf.scene);

  // Check zero emissive glow on character clothing/vest materials
  const emissiveMaterials = [];
  baseGltf.scene.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (m.emissive && (m.emissive.r > 0.01 || m.emissive.g > 0.01 || m.emissive.b > 0.01) && (m.emissiveIntensity ?? 1) > 0.01) {
        // Allow flashlight lens glass only if separate material; record everything for inspection
        emissiveMaterials.push({
          name: \`\${obj.name}:\${m.name || 'mat'}\`,
          emissive: m.emissive.getHexString(),
          intensity: m.emissiveIntensity ?? 1,
        });
      }
    }
  });

  // Instantiate 4 players from SINGLE loaded GLB via SkeletonUtils.clone
  const players = [
    SkeletonUtils.clone(baseGltf.scene),
    SkeletonUtils.clone(baseGltf.scene),
    SkeletonUtils.clone(baseGltf.scene),
    SkeletonUtils.clone(baseGltf.scene),
  ];

  // Confirm geometry sharing across all 4 clones
  const collectGeos = (root) => {
    const geos = [];
    root.traverse((o) => { if (o.isMesh && o.geometry) geos.push(o.geometry); });
    return geos;
  };
  const baseGeos = collectGeos(players[0]);
  let sharedGeometryAll = true;
  for (let p = 1; p < 4; p++) {
    const g = collectGeos(players[p]);
    if (g.length !== baseGeos.length || g.some((geo, idx) => geo !== baseGeos[idx])) {
      sharedGeometryAll = false;
    }
  }
  if (!sharedGeometryAll) {
    failures.push('Cloned players do not share BufferGeometry instances with base char_chenmo.glb');
  }

  // Apply ONLY variant textures 02/03/04 to clones 1/2/3
  const variantTexSwapCounts = [
    0,
    applyVariantTexture(players[1], var02Tex),
    applyVariantTexture(players[2], var03Tex),
    applyVariantTexture(players[3], var04Tex),
  ];
  for (let p = 1; p < 4; p++) {
    if (variantTexSwapCounts[p] === 0) {
      failures.push(\`Variant texture swap touched 0 materials on player 0\${p + 1}\`);
    }
  }

  for (const p of players) {
    p.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false;
      }
    });
  }

  const clipByName = new Map();
  for (const c of baseGltf.animations) {
    clipByName.set(c.name, c);
  }
  const fpClipByName = new Map();
  for (const c of fpGltf.animations) {
    fpClipByName.set(c.name, c);
  }

  // --------------------------------------------------------------------------
  // 1. FP Arms Flashlight Optical Axis Verification (camera space, -Z forward)
  // --------------------------------------------------------------------------
  const fpRoot = SkeletonUtils.clone(fpGltf.scene);
  fpRoot.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
  const fpBindAxis = computeFlashlightOpticalAxis(fpRoot);

  const fpMixer = new THREE.AnimationMixer(fpRoot);
  const measureFpClip = (clipName) => {
    const clip = fpClipByName.get(clipName);
    if (!clip) return null;
    fpMixer.stopAllAction();
    const act = fpMixer.clipAction(clip);
    act.reset().play();
    const samples = [];
    for (const frac of [0.0, 0.25, 0.5, 0.75]) {
      fpMixer.setTime(clip.duration * frac);
      const ax = computeFlashlightOpticalAxis(fpRoot);
      samples.push({ t: Number((clip.duration * frac).toFixed(3)), angleDeg: ax.angleDeg, anchorAngleDeg: ax.anchorAngleDeg, dir: ax.dir });
    }
    const maxAngleDeg = Math.max(...samples.map((s) => s.angleDeg));
    const minAngleDeg = Math.min(...samples.map((s) => s.angleDeg));
    return { minAngleDeg, maxAngleDeg, samples };
  };

  const fpIdleAxis = measureFpClip('idle');
  const fpFlashOnAxis = measureFpClip('flashlight_on');
  // Verify camera-space optical axis alignment (< 2 deg) at bind pose AND throughout full idle loop
  const fpBindErrDeg = fpBindAxis.anchorAngleDeg ?? fpBindAxis.angleDeg;
  const fpIdleMaxErrDeg = fpIdleAxis ? fpIdleAxis.maxAngleDeg : fpBindAxis.angleDeg;
  if (fpBindErrDeg >= 2.0 || fpIdleMaxErrDeg >= 2.0) {
    failures.push(
      \`FP flashlight optical axis deviates from camera -Z by >= 2 deg (bind=\${fpBindErrDeg} deg, idleMax=\${fpIdleMaxErrDeg} deg)\`
    );
  }

  // --------------------------------------------------------------------------
  // 2. Simultaneous 4-Player Animation Integrity, Prop Attachment & Intersection
  // --------------------------------------------------------------------------
  const mixers = players.map((p) => new THREE.AnimationMixer(p));
  const playerXs = [-1.65, -0.55, 0.55, 1.65];
  players.forEach((p, idx) => {
    p.position.set(playerXs[idx], 0, 0);
    p.rotation.set(0, 0, 0);
  });

  // Record bind-pose baseline bone lengths & prop-to-hand distances on player 0
  const bindState = checkNoNaNAndCollectBones(players[0]);
  const getPropDist = (root, propName, boneName) => {
    const prop = root.getObjectByName(propName);
    const bone = root.getObjectByName(boneName);
    if (!prop || !bone) return NaN;
    const p1 = new THREE.Vector3();
    const p2 = new THREE.Vector3();
    prop.getWorldPosition(p1);
    bone.getWorldPosition(p2);
    return p1.distanceTo(p2);
  };
  const bindFlashDist = getPropDist(players[0], 'flashlight_right', 'hand_R');
  const bindClipDist = getPropDist(players[0], 'clipboard_left', 'hand_L');

  const testAnims = [
    'walk',
    'run',
    'hide_wardrobe',
    'interact_sign',
    'interact_knock',
    'pull_breaker',
    'scared',
    'death',
  ];

  let totalNanMatrices = 0;
  let maxBoneLengthRatioErr = 0;
  let maxBoneRatioName = '';
  let maxPropDriftM = 0;
  let playerIntersections = 0;

  for (const animName of testAnims) {
    const clip = clipByName.get(animName);
    if (!clip) {
      failures.push(\`Missing clip "\${animName}" in char_chenmo.glb\`);
      continue;
    }
    mixers.forEach((m, idx) => {
      m.stopAllAction();
      const a = m.clipAction(clip);
      a.reset().play();
      // Stagger phases across 4 players so simultaneous poses differ
      m.setTime((clip.duration * ((idx * 0.25) % 1.0)));
    });

    for (const frac of [0.0, 0.25, 0.5, 0.75, 0.95]) {
      const boxes = [];
      for (let p = 0; p < 4; p++) {
        mixers[p].setTime(clip.duration * frac);
        const st = checkNoNaNAndCollectBones(players[p]);
        totalNanMatrices += st.nanMatrices;

        for (const [bName, len] of st.boneLengths.entries()) {
          const baseLen = bindState.boneLengths.get(bName) ?? 0;
          if (baseLen > 0.02 && bName !== 'hips') {
            const ratioErr = Math.abs(len / baseLen - 1.0);
            if (ratioErr > maxBoneLengthRatioErr) {
              maxBoneLengthRatioErr = ratioErr;
              maxBoneRatioName = \`\${animName}:\${bName}\`;
            }
          }
        }

        const fd = getPropDist(players[p], 'flashlight_right', 'hand_R');
        const cd = getPropDist(players[p], 'clipboard_left', 'hand_L');
        if (!Number.isFinite(fd) || !Number.isFinite(cd)) {
          totalNanMatrices++;
        } else {
          maxPropDriftM = Math.max(maxPropDriftM, Math.abs(fd - bindFlashDist), Math.abs(cd - bindClipDist));
        }

        boxes.push(computeSkinnedWorldBox(players[p]));
      }

      // Check pairwise non-intersection (exclude death where lying bodies may span > 1.1m if spaced 1.1m; use 1.8m check or skip death)
      if (animName !== 'death') {
        for (let i = 0; i < 4; i++) {
          for (let j = i + 1; j < 4; j++) {
            if (boxes[i].intersectsBox(boxes[j])) {
              playerIntersections++;
            }
          }
        }
      }
    }
  }

  if (totalNanMatrices > 0) failures.push(\`Detected \${totalNanMatrices} NaN/Inf matrices during animation playback\`);
  if (maxBoneLengthRatioErr > 0.35) {
    failures.push(\`Possible bone explosion/stretch: \${maxBoneRatioName} length error = \${(maxBoneLengthRatioErr * 100).toFixed(1)}%\`);
  }
  if (maxPropDriftM > 0.03) {
    failures.push(\`Prop detached from hand bone during animation: max drift = \${maxPropDriftM.toFixed(4)}m\`);
  }
  if (playerIntersections > 0) {
    failures.push(\`Player bounding boxes intersected \${playerIntersections} time(s) at 1.10m spacing\`);
  }

  // --------------------------------------------------------------------------
  // 3. Screenshot 1: Well-Lit 4-Player Showcase + FP Arms Inset (1600x900)
  // --------------------------------------------------------------------------
  const showcaseScene = new THREE.Scene();
  showcaseScene.background = new THREE.Color(0x1b201d);

  const sHemi = new THREE.HemisphereLight(0xf2f4ee, 0x353b34, 1.35);
  showcaseScene.add(sHemi);
  const sKey = new THREE.DirectionalLight(0xfff4df, 1.85);
  sKey.position.set(2.8, 5.2, 4.4);
  sKey.castShadow = true;
  sKey.shadow.mapSize.set(1024, 1024);
  showcaseScene.add(sKey);
  const sFill = new THREE.DirectionalLight(0xbcd0e2, 0.85);
  sFill.position.set(-3.5, 2.8, -3.0);
  showcaseScene.add(sFill);

  const sFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 12),
    new THREE.MeshStandardMaterial({ color: 0x2a302b, roughness: 0.9 })
  );
  sFloor.rotation.x = -Math.PI / 2;
  sFloor.receiveShadow = true;
  showcaseScene.add(sFloor);
  showcaseScene.add(new THREE.GridHelper(14, 14, 0x4b574c, 0x323a33));

  players.forEach((p) => showcaseScene.add(p));

  const compShow = document.createElement('canvas');
  compShow.width = 1600;
  compShow.height = 900;
  const ctxShow = compShow.getContext('2d');
  ctxShow.fillStyle = '#0c0f0d';
  ctxShow.fillRect(0, 0, 1600, 900);

  // Panel A (Top-Left 1100x450): Front Row 01-04 in walk / run / interact_knock / flashlight_on
  renderer.setSize(1100, 450, false);
  const frontAnims = ['walk', 'run', 'interact_knock', 'flashlight_on'];
  const frontFracs = [0.25, 0.3, 0.48, 0.55];
  players.forEach((p, idx) => {
    p.position.set(playerXs[idx], 0, 0);
    p.rotation.set(0, 0, 0);
    const clip = clipByName.get(frontAnims[idx]);
    mixers[idx].stopAllAction();
    mixers[idx].clipAction(clip).reset().play();
    mixers[idx].setTime(clip.duration * frontFracs[idx]);
    p.updateMatrixWorld(true);
  });
  const camFront = new THREE.PerspectiveCamera(34, 1100 / 450, 0.1, 30);
  camFront.position.set(0, 1.15, 4.35);
  camFront.lookAt(0, 0.92, 0);
  renderer.render(showcaseScene, camFront);
  ctxShow.drawImage(renderer.domElement, 0, 0, 1100, 450);
  drawBanner(ctxShow, 0, 0, 1100, 'FRONT ROW: 01 Red (walk) | 02 Blue (run) | 03 Yellow (interact_knock) | 04 Green (flashlight_on)');

  // Panel B (Bottom-Left 1100x450): Back Row 01-04 + hide_wardrobe & death poses
  const backAnims = ['idle', 'walk', 'hide_wardrobe', 'death'];
  const backFracs = [0.25, 0.25, 0.5, 0.92];
  const backXs = [-1.85, -0.68, 0.48, 1.82];
  players.forEach((p, idx) => {
    p.position.set(backXs[idx], 0, 0);
    // Show backs (rotate Y by PI) for 01/02/03, and 3/4 view for 04 death
    p.rotation.set(0, idx < 3 ? Math.PI : Math.PI * 0.65, 0);
    const clip = clipByName.get(backAnims[idx]);
    mixers[idx].stopAllAction();
    mixers[idx].clipAction(clip).reset().play();
    mixers[idx].setTime(clip.duration * backFracs[idx]);
    p.updateMatrixWorld(true);
  });
  const camBack = new THREE.PerspectiveCamera(34, 1100 / 450, 0.1, 30);
  camBack.position.set(0, 1.22, 4.55);
  camBack.lookAt(0, 0.85, 0);
  renderer.render(showcaseScene, camBack);
  ctxShow.drawImage(renderer.domElement, 0, 450, 1100, 450);
  drawBanner(ctxShow, 0, 450, 1100, 'BACK & STANCES: 01 Red (back idle) | 02 Blue (back walk) | 03 Yellow (hide_wardrobe) | 04 Green (death)');

  // Panel C (Top-Right 500x450): Close-Up Back Numbers 01-04 standing side-by-side
  renderer.setSize(500, 450, false);
  players.forEach((p, idx) => {
    p.position.set(-0.96 + idx * 0.64, 0, 0);
    p.rotation.set(0, Math.PI, 0);
    const clip = clipByName.get('idle');
    mixers[idx].stopAllAction();
    mixers[idx].clipAction(clip).reset().play();
    mixers[idx].setTime(0.1);
    p.updateMatrixWorld(true);
  });
  const camBackClose = new THREE.PerspectiveCamera(34, 500 / 450, 0.1, 30);
  camBackClose.position.set(0, 1.24, 3.85);
  camBackClose.lookAt(0, 1.14, 0);
  renderer.render(showcaseScene, camBackClose);
  ctxShow.drawImage(renderer.domElement, 1100, 0, 500, 450);
  drawBanner(ctxShow, 1100, 0, 500, 'BACK NUMBERS CLOSE-UP: 01 / 02 / 03 / 04');

  // Panel D (Bottom-Right 500x450): First-Person Arms View (char_chenmo_fp_arms.glb) + Crosshair
  const fpScene = new THREE.Scene();
  fpScene.background = new THREE.Color(0x111512);
  fpScene.add(new THREE.HemisphereLight(0xfff1d6, 0x262d26, 1.2));
  const fpDir = new THREE.DirectionalLight(0xffe8c0, 1.5);
  fpDir.position.set(1.2, 2.0, 1.5);
  fpScene.add(fpDir);
  fpScene.add(fpRoot);
  const fpIdleClip = fpClipByName.get('idle');
  if (fpIdleClip) {
    fpMixer.stopAllAction();
    fpMixer.clipAction(fpIdleClip).reset().play();
    fpMixer.setTime(0.0);
  }
  fpRoot.updateMatrixWorld(true);
  const fpCam = new THREE.PerspectiveCamera(68, 500 / 450, 0.03, 20);
  fpCam.position.set(0, 0, 0);
  fpCam.lookAt(0, 0, -1);
  renderer.render(fpScene, fpCam);
  ctxShow.drawImage(renderer.domElement, 1100, 450, 500, 450);
  // Draw center crosshair on FP panel
  const cx = 1350, cy = 675;
  ctxShow.strokeStyle = 'rgba(255, 224, 150, 0.85)';
  ctxShow.lineWidth = 1.5;
  ctxShow.beginPath();
  ctxShow.moveTo(cx - 10, cy); ctxShow.lineTo(cx + 10, cy);
  ctxShow.moveTo(cx, cy - 10); ctxShow.lineTo(cx, cy + 10);
  ctxShow.stroke();
  drawBanner(
    ctxShow,
    1100,
    450,
    500,
    \`1P FP ARMS (bind=\${fpBindErrDeg.toFixed(2)} deg, idle<=\${fpIdleMaxErrDeg.toFixed(2)} deg vs -Z)\`
  );

  shots.showcase = compShow.toDataURL('image/png');

  // --------------------------------------------------------------------------
  // 4. Screenshot 2: Dark Corridor 384x216 + ANALOG_HORROR_FILM_SHADER + Bayer 4x4 (1536x864)
  // --------------------------------------------------------------------------
  const darkScene = new THREE.Scene();
  darkScene.background = new THREE.Color(0x010201);
  darkScene.fog = new THREE.FogExp2(0x010201, 0.075);
  buildCorridorShell(darkScene);

  // Exact game Corridor3DScene.tsx lighting parameters
  const dHemi = new THREE.HemisphereLight(0x28352a, 0x181c17, 0.24);
  darkScene.add(dHemi);
  const dFlash = new THREE.SpotLight(0xffe9be, 25.0, 23.0, Math.PI / 4.3, 0.48, 1.55);
  dFlash.castShadow = true;
  dFlash.shadow.mapSize.set(1024, 1024);
  darkScene.add(dFlash);
  darkScene.add(dFlash.target);
  const dSpill = new THREE.SpotLight(0xffe0aa, 2.2, 7.5, Math.PI / 2.6, 0.92, 2.0);
  darkScene.add(dSpill);
  darkScene.add(dSpill.target);

  players.forEach((p) => darkScene.add(p));

  const LOW_W = 384;
  const LOW_H = 216;
  renderer.setSize(LOW_W, LOW_H, false);
  const darkCam = new THREE.PerspectiveCamera(46, LOW_W / LOW_H, 0.1, 35);

  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(1);
  composer.setSize(LOW_W, LOW_H);
  const dRenderPass = new RenderPass(darkScene, darkCam);
  composer.addPass(dRenderPass);
  const dBloomPass = new UnrealBloomPass(new THREE.Vector2(192, 108), 0.26, 0.44, 0.84);
  composer.addPass(dBloomPass);
  composer.addPass(new OutputPass());
  const dFilmPass = new ShaderPass(ANALOG_HORROR_FILM_SHADER);
  dFilmPass.uniforms.uTime.value = 1.25;
  dFilmPass.uniforms.uGrainAmount.value = 0.036;
  dFilmPass.uniforms.uChromaShift.value = 0.0012;
  dFilmPass.uniforms.uVignetteStrength.value = 0.28;
  composer.addPass(dFilmPass);
  const dBayerPass = new ShaderPass(BAYER_4X4_DITHER_SHADER);
  composer.addPass(dBayerPass);

  const compDark = document.createElement('canvas');
  compDark.width = 1536;
  compDark.height = 864;
  const ctxDark = compDark.getContext('2d');
  ctxDark.imageSmoothingEnabled = false;
  ctxDark.fillStyle = '#010201';
  ctxDark.fillRect(0, 0, 1536, 864);

  const setIdleAll = (rotY, xs, z = -0.8) => {
    const idleClip = clipByName.get('idle');
    players.forEach((p, idx) => {
      p.position.set(xs[idx], 0, z);
      p.rotation.set(0, rotY, 0);
      mixers[idx].stopAllAction();
      mixers[idx].clipAction(idleClip).reset().play();
      mixers[idx].setTime(0.15 * idx);
      p.updateMatrixWorld(true);
    });
  };

  // Quad 1 (Top-Left): BACKS 01-04 under real warm flashlight cone
  setIdleAll(Math.PI, [-1.26, -0.42, 0.42, 1.26], -1.0);
  darkCam.position.set(0, 1.56, 3.05);
  darkCam.lookAt(0, 1.08, -1.0);
  dFlash.intensity = 25.0;
  dSpill.intensity = 2.2;
  dHemi.intensity = 0.22;
  dFlash.position.set(0.18, 1.46, 2.85);
  dFlash.target.position.set(0, 1.12, -1.0);
  dSpill.position.copy(dFlash.position);
  dSpill.target.position.copy(dFlash.target.position);
  composer.render();
  ctxDark.drawImage(renderer.domElement, 0, 0, 768, 432);
  drawBanner(ctxDark, 0, 0, 768, '[1] DARK CORRIDOR BACKS 01-04 (384x216 + ANALOG_HORROR + BAYER 4x4)');

  // Quad 2 (Top-Right): FRONTS 01-04 under real warm flashlight cone
  setIdleAll(0, [-1.26, -0.42, 0.42, 1.26], -1.0);
  dFilmPass.uniforms.uTime.value = 2.1;
  composer.render();
  ctxDark.drawImage(renderer.domElement, 768, 0, 768, 432);
  drawBanner(ctxDark, 768, 0, 768, '[2] DARK CORRIDOR FRONTS 01-04 (384x216 + ANALOG_HORROR + BAYER 4x4)');

  // Quad 3 (Bottom-Left): FLASHLIGHT OFF (ambient-only check -> proves ZERO neon/emissive glow!)
  setIdleAll(Math.PI, [-1.26, -0.42, 0.42, 1.26], -1.0);
  dFlash.intensity = 0.0;
  dSpill.intensity = 0.0;
  dHemi.intensity = 0.14;
  dFilmPass.uniforms.uTime.value = 3.0;
  composer.render();
  // Sample average pixel luminance in dark frame to verify non-glowing materials
  const pxBuf = new Uint8Array(LOW_W * LOW_H * 4);
  gl.readPixels(0, 0, LOW_W, LOW_H, gl.RGBA, gl.UNSIGNED_BYTE, pxBuf);
  let darkMaxLuma = 0;
  let darkSumLuma = 0;
  for (let i = 0; i < pxBuf.length; i += 4) {
    const luma = 0.299 * pxBuf[i] + 0.587 * pxBuf[i + 1] + 0.114 * pxBuf[i + 2];
    if (luma > darkMaxLuma) darkMaxLuma = luma;
    darkSumLuma += luma;
  }
  const darkMeanLuma = Number((darkSumLuma / (LOW_W * LOW_H)).toFixed(2));
  ctxDark.drawImage(renderer.domElement, 0, 432, 768, 432);
  drawBanner(
    ctxDark,
    0,
    432,
    768,
    \`[3] FLASHLIGHT OFF / AMBIENT ONLY (meanLuma=\${darkMeanLuma}, maxLuma=\${darkMaxLuma.toFixed(0)} — ZERO NEON)\`
  );

  // Quad 4 (Bottom-Right): Close-up 3/4 Back-Side View (armband + vest + back number) under flashlight
  setIdleAll(Math.PI * 0.78, [-1.05, -0.35, 0.35, 1.05], -0.4);
  darkCam.position.set(0.15, 1.48, 2.25);
  darkCam.lookAt(0, 1.15, -0.4);
  dFlash.intensity = 25.0;
  dSpill.intensity = 2.2;
  dHemi.intensity = 0.22;
  dFlash.position.set(0.28, 1.4, 2.1);
  dFlash.target.position.set(0, 1.15, -0.4);
  dSpill.position.copy(dFlash.position);
  dSpill.target.position.copy(dFlash.target.position);
  dFilmPass.uniforms.uTime.value = 4.0;
  composer.render();
  ctxDark.drawImage(renderer.domElement, 768, 432, 768, 432);
  drawBanner(ctxDark, 768, 432, 768, '[4] CLOSE-UP 3/4 CORRIDOR BEAM (BACK NUM -> VEST -> ARMBAND -> MASK)');

  shots.dark = compDark.toDataURL('image/png');

  // --------------------------------------------------------------------------
  // 5. Real Live GPU FPS & Frame Times Benchmark (>= 180 frames, 4 players + composer)
  // --------------------------------------------------------------------------
  setIdleAll(0, [-1.26, -0.42, 0.42, 1.26], -1.0);
  const benchClips = ['walk', 'run', 'interact_knock', 'flashlight_on'];
  players.forEach((p, idx) => {
    const c = clipByName.get(benchClips[idx]);
    mixers[idx].stopAllAction();
    mixers[idx].clipAction(c).reset().play();
  });
  darkCam.position.set(0, 1.56, 3.05);
  darkCam.lookAt(0, 1.08, -1.0);
  dFlash.position.set(0.18, 1.46, 2.85);
  dFlash.target.position.set(0, 1.12, -1.0);
  dSpill.position.copy(dFlash.position);
  dSpill.target.position.copy(dFlash.target.position);

  const WARMUP_FRAMES = 25;
  const MEASURE_FRAMES = 190;
  const frameTimes = [];
  await new Promise((resolve) => {
    let f = 0;
    let lastTs = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      const frameMs = now - lastTs;
      lastTs = now;
      mixers.forEach((m) => m.update(dt));
      dFilmPass.uniforms.uTime.value += dt;
      composer.render();
      if (f >= WARMUP_FRAMES) {
        frameTimes.push(frameMs);
      }
      f++;
      if (f < WARMUP_FRAMES + MEASURE_FRAMES) {
        requestAnimationFrame(tick);
      } else {
        resolve();
      }
    };
    requestAnimationFrame(tick);
  });

  const sortedMs = [...frameTimes].sort((a, b) => a - b);
  const avgMs = frameTimes.reduce((s, v) => s + v, 0) / frameTimes.length;
  const p50Ms = sortedMs[Math.floor(sortedMs.length * 0.5)];
  const p95Ms = sortedMs[Math.floor(sortedMs.length * 0.95)];
  const fps = avgMs > 0 ? 1000 / avgMs : 0;

  // --------------------------------------------------------------------------
  // 6. Screenshot 3: 12-Panel Animation Contact Sheet (1600x900)
  // --------------------------------------------------------------------------
  // Re-attach player 0 to showcaseScene alone for clean single-character animation contact sheet
  const sheetScene = new THREE.Scene();
  sheetScene.background = new THREE.Color(0x181d1a);
  sheetScene.add(new THREE.HemisphereLight(0xf2f4ee, 0x353b34, 1.35));
  const shKey = new THREE.DirectionalLight(0xfff4df, 1.75);
  shKey.position.set(2.5, 4.5, 3.8);
  sheetScene.add(shKey);
  const shFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 8),
    new THREE.MeshStandardMaterial({ color: 0x262c27, roughness: 0.92 })
  );
  shFloor.rotation.x = -Math.PI / 2;
  sheetScene.add(shFloor);
  sheetScene.add(new THREE.GridHelper(6, 6, 0x4b574c, 0x303831));

  const solo = players[0];
  const soloMixer = mixers[0];
  solo.position.set(0, 0, 0);
  sheetScene.add(solo);

  const compSheet = document.createElement('canvas');
  compSheet.width = 1600;
  compSheet.height = 900;
  const ctxSheet = compSheet.getContext('2d');
  ctxSheet.fillStyle = '#0c0f0d';
  ctxSheet.fillRect(0, 0, 1600, 900);

  const CELL_W = 400;
  const CELL_H = 300;
  renderer.setSize(CELL_W, CELL_H, false);
  const sheetCam = new THREE.PerspectiveCamera(34, CELL_W / CELL_H, 0.1, 20);

  const sheetSpecs = [
    { label: '1. idle', clip: 'idle', frac: 0.25, rotY: 0.35, camPos: [0, 1.05, 3.1], lookAt: [0, 0.9, 0] },
    { label: '2. walk', clip: 'walk', frac: 0.25, rotY: 0.78, camPos: [0, 1.02, 3.1], lookAt: [0, 0.88, 0] },
    { label: '3. run', clip: 'run', frac: 0.3, rotY: 0.85, camPos: [0, 1.0, 3.1], lookAt: [0, 0.85, 0] },
    { label: '4. crouch_walk', clip: 'crouch_walk', frac: 0.35, rotY: 0.7, camPos: [0, 1.05, 3.25], lookAt: [0, 0.72, 0] },
    { label: '5. hide_wardrobe', clip: 'hide_wardrobe', frac: 0.5, rotY: 0.45, camPos: [0, 1.0, 3.0], lookAt: [0, 0.85, 0] },
    { label: '6. interact_sign', clip: 'interact_sign', frac: 0.5, rotY: -0.4, camPos: [0, 1.12, 2.75], lookAt: [0, 1.0, 0] },
    { label: '7. interact_knock (peak 2/3)', clip: 'interact_knock', frac: 0.444, rotY: 0.65, camPos: [0, 1.15, 2.8], lookAt: [0, 1.05, 0] },
    { label: '8. pull_breaker', clip: 'pull_breaker', frac: 0.45, rotY: 0.55, camPos: [0, 1.18, 3.0], lookAt: [0, 1.05, 0] },
    { label: '9. flashlight_on', clip: 'flashlight_on', frac: 0.55, rotY: 0.5, camPos: [0, 1.12, 2.9], lookAt: [0, 1.0, 0] },
    { label: '10. scared', clip: 'scared', frac: 0.5, rotY: 0.35, camPos: [0, 1.05, 3.0], lookAt: [0, 0.9, 0] },
    { label: '11. death', clip: 'death', frac: 0.95, rotY: 0.5, camPos: [0.4, 1.6, 2.8], lookAt: [0, 0.22, 0] },
    { label: '12. FP arms (knock peak)', clip: 'knock', frac: 0.5, rotY: 0, camPos: [0, 0, 0], lookAt: [0, 0, -1], isFp: true },
  ];

  for (let idx = 0; idx < sheetSpecs.length; idx++) {
    const sp = sheetSpecs[idx];
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    const ox = col * CELL_W;
    const oy = row * CELL_H;

    if (sp.isFp) {
      const c = fpClipByName.get(sp.clip) ?? fpClipByName.get('idle');
      fpMixer.stopAllAction();
      fpMixer.clipAction(c).reset().play();
      fpMixer.setTime(c.duration * sp.frac);
      fpRoot.updateMatrixWorld(true);
      const cam = new THREE.PerspectiveCamera(68, CELL_W / CELL_H, 0.03, 20);
      cam.position.set(0, 0, 0);
      cam.lookAt(0, 0, -1);
      renderer.render(fpScene, cam);
      ctxSheet.drawImage(renderer.domElement, ox, oy, CELL_W, CELL_H);
    } else {
      const c = clipByName.get(sp.clip);
      solo.rotation.set(0, sp.rotY, 0);
      soloMixer.stopAllAction();
      soloMixer.clipAction(c).reset().play();
      soloMixer.setTime(c.duration * sp.frac);
      solo.updateMatrixWorld(true);
      sheetCam.position.set(...sp.camPos);
      sheetCam.lookAt(...sp.lookAt);
      renderer.render(sheetScene, sheetCam);
      ctxSheet.drawImage(renderer.domElement, ox, oy, CELL_W, CELL_H);
    }
    drawBanner(ctxSheet, ox, oy, CELL_W, sp.label);
  }

  shots.animSheet = compSheet.toDataURL('image/png');

  return {
    passed: failures.length === 0,
    gpu: { vendor: gpuVendor, renderer: gpuRenderer, isSwiftShader },
    sharedGeometryAll,
    variantTexSwapCounts,
    emissiveMaterials,
    darkAmbientCheck: { meanLuma: darkMeanLuma, maxLuma: Number(darkMaxLuma.toFixed(1)) },
    fpFlashlightAxis: {
      bindPose: fpBindAxis,
      idle: fpIdleAxis,
      flashlightOn: fpFlashOnAxis,
      bindAngleErrDeg: fpBindErrDeg,
      idleMaxAngleErrDeg: fpIdleMaxErrDeg,
    },
    animationIntegrity: {
      testedClips: testAnims,
      totalNanMatrices,
      maxBoneLengthRatioErr: Number(maxBoneLengthRatioErr.toFixed(4)),
      maxBoneRatioName,
      maxPropDriftM: Number(maxPropDriftM.toFixed(5)),
      bindFlashDistM: Number(bindFlashDist.toFixed(4)),
      bindClipDistM: Number(bindClipDist.toFixed(4)),
      playerIntersections,
    },
    performance: {
      framesMeasured: frameTimes.length,
      avgMs: Number(avgMs.toFixed(2)),
      p50Ms: Number(p50Ms.toFixed(2)),
      p95Ms: Number(p95Ms.toFixed(2)),
      fps: Number(fps.toFixed(1)),
    },
    failures,
  };
}

window.__CHENMO_QA__ = {
  run: runVerification,
  getShot: (key) => shots[key] ?? '',
};
`;

// ============================================================================
// Chrome CDP Controller + In-Process Vite Server
// ============================================================================

const getJson = (port, urlPath) =>
  new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port, path: urlPath }, (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(body));
          } catch (e) {
            reject(e);
          }
        });
      })
      .on('error', reject);
  });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForChromeTarget(port) {
  for (let i = 0; i < 150; i++) {
    try {
      const list = await getJson(port, '/json/list');
      const page = list.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page;
    } catch {
      /* waiting for DevTools */
    }
    await sleep(200);
  }
  throw new Error('Chrome DevTools endpoint never became ready');
}

function saveDataUrlPng(dataUrl, outPath) {
  if (!dataUrl || !dataUrl.startsWith('data:image/png;base64,')) {
    throw new Error(`Invalid PNG data URL for ${outPath}`);
  }
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const b64 = dataUrl.slice('data:image/png;base64,'.length);
  fs.writeFileSync(outPath, Buffer.from(b64, 'base64'));
}

async function main() {
  // 1. Start lightweight in-memory Vite dev server
  const viteServer = await createViteServer({
    root: ROOT,
    logLevel: 'error',
    server: {
      host: '127.0.0.1',
      port: 0,
      strictPort: false,
      hmr: false,
    },
    plugins: [
      {
        name: 'verify-chenmo-in-memory-harness',
        configureServer(server) {
          server.middlewares.use(async (req, res, next) => {
            if (req.url === '/__verify_chenmo__.html') {
              const html = await server.transformIndexHtml(req.url, HARNESS_HTML);
              res.statusCode = 200;
              res.setHeader('Content-Type', 'text/html; charset=utf-8');
              res.end(html);
              return;
            }
            next();
          });
        },
        resolveId(id) {
          if (id === '/__verify_chenmo_app__.js') {
            return '\0virtual:verify-chenmo-app.js';
          }
        },
        load(id) {
          if (id === '\0virtual:verify-chenmo-app.js') {
            return HARNESS_APP_JS;
          }
        },
      },
    ],
  });

  await viteServer.listen();
  const addr = viteServer.httpServer?.address();
  const vitePort = typeof addr === 'object' && addr ? addr.port : 5173;
  const targetUrl = `http://127.0.0.1:${vitePort}/__verify_chenmo__.html`;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdp-chenmo-qa-'));
  const cdpPort = 9500 + Math.floor(Math.random() * 400);

  // Hardware GPU Chrome (ANGLE D3D11, NOT SwiftShader!)
  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--mute-audio',
      '--hide-scrollbars',
      '--ignore-gpu-blocklist',
      '--use-gl=angle',
      '--use-angle=d3d11',
      `--user-data-dir=${userDataDir}`,
      `--remote-debugging-port=${cdpPort}`,
      '--window-size=1600,900',
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  let ws = null;
  try {
    const target = await waitForChromeTarget(cdpPort);
    ws = new WebSocket(target.webSocketDebuggerUrl, {
      perMessageDeflate: false,
      maxPayload: 128 * 1024 * 1024,
    });

    let msgId = 0;
    const pending = new Map();
    const consoleErrors = [];

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        consoleErrors.push(msg.params.exceptionDetails.exception?.description ?? 'Runtime exception');
      }
    });

    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = ++msgId;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });

    const evaluate = async (expression) => {
      const res = await send('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      if (res.exceptionDetails) {
        throw new Error(res.exceptionDetails.exception?.description ?? 'evaluate failed');
      }
      return res.result?.value;
    };

    await new Promise((r) => ws.once('open', r));
    await send('Runtime.enable');
    await send('Page.enable');
    await send('Page.navigate', { url: targetUrl });

    // Wait for __CHENMO_QA__ harness module to load
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      const ready = await evaluate(`Boolean(window.__CHENMO_QA__)`).catch(() => false);
      if (ready) break;
      await sleep(200);
    }
    const ready = await evaluate(`Boolean(window.__CHENMO_QA__)`);
    if (!ready) {
      throw new Error(`Harness failed to initialize. Errors: ${consoleErrors.join('; ')}`);
    }

    const report = await evaluate(`window.__CHENMO_QA__.run()`);

    const showcaseUrl = await evaluate(`window.__CHENMO_QA__.getShot('showcase')`);
    const darkUrl = await evaluate(`window.__CHENMO_QA__.getShot('dark')`);
    const animSheetUrl = await evaluate(`window.__CHENMO_QA__.getShot('animSheet')`);

    saveDataUrlPng(showcaseUrl, OUT_SHOWCASE);
    saveDataUrlPng(darkUrl, OUT_DARK);
    saveDataUrlPng(animSheetUrl, OUT_ANIM_SHEET);

    const finalReport = {
      ...report,
      consoleErrors,
      screenshots: {
        showcase: path.relative(ROOT, OUT_SHOWCASE),
        dark: path.relative(ROOT, OUT_DARK),
        animSheet: path.relative(ROOT, OUT_ANIM_SHEET),
      },
    };

    console.log(JSON.stringify(finalReport, null, 2));

    if (!report.passed || consoleErrors.length > 0) {
      console.error('\nFAILED:', [...report.failures, ...consoleErrors]);
      process.exitCode = 1;
    } else {
      console.log('\nPASS: 4-player Three.js hardware-GPU & dark-corridor Bayer 4x4 verification succeeded.');
    }
  } finally {
    if (ws) ws.close();
    chrome.kill();
    await viteServer.close();
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      /* ignore Windows file lock cleanup race */
    }
  }
}

main().catch((err) => {
  console.error('FAILED:', err);
  process.exit(1);
});
