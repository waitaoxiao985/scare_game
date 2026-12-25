/**
 * 《幸福里 404：百鬼夜签》540p 复古像素 **纯第一人称** 3D 雨夜拆迁大沙盘渲染器
 * -------------------------------------------------------------------------------
 * - 复用现有 58 套 90s GLB（propModelsLoader.ts）、第一人称 5 指铁壳手电双臂（chenMoFpArms.ts）、
 *   夜空穹顶与星云（rooftopSky.ts）、char_chenmo.glb（01–04 皮肤变体 + 臂章）、lin_suqiu.glb、
 *   pixelMaterialPass.ts、ANALOG_HORROR_FILM_SHADER 与 540p 清晰像素管线
 * - 彻底移除地面 2D 暗雾遮罩；改为真实 3D 强手电 SpotLight + 体积光锥 + 4 盏池化就近路灯 PointLight
 * - 阴阳眼（冷青透视 + 隔墙鬼影轮廓）、鬼阵营（猩红暗夜夜视）、红雾煞（血雾骤浓致盲）
 * - 零循环内 `.clone()`、rAF 分帧挂载 90s GLB、严守 sharedPropGeometry/sharedPropMaterial 释放保护
 */

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  buildDistrictMap,
  type DistrictAnchor,
  type DistrictMap,
  type DistrictRect,
} from '../multiplayer/districtMap';
import type {
  MpAiGhostSnapshot,
  MpPhase,
  MpPlayerSnapshot,
  MpSealNodeSnapshot,
  MpSnapshotMessage,
  MpSoundRipple,
  MpWorldObjectSnapshot,
} from '../multiplayer/protocol';
import {
  computeTapePixelBufferSize,
  computeVhsRetroUniforms,
} from '../utils/pixelRetroEngine';
import {
  ANALOG_HORROR_FILM_SHADER,
  createVolumetricBeamMaterial,
} from '../utils/postProcessEngine';
import { loadChenMoFpArmsRig, type ChenMoFpArmsRig } from './chenMoFpArms';
import { createConfiguredGltfLoader } from './gltfLoaderFactory';
import {
  addMpCameraShake,
  clampFpPitch,
  createMpCameraPose,
  createMpCameraState,
  resetMpCameraState,
  snapMpCameraToActive,
  startMpCameraIntro,
  updateMpCamera,
  type MpCameraMode,
} from './mpCameraEngine';
import { applyPixelRetroMaterials } from './pixelMaterialPass';
import {
  isSharedPropGeometry,
  isSharedPropMaterial,
  loadPropModelTemplates,
  type PropModelTemplates,
} from './propModelsLoader';
import { createRooftopSky, type RooftopSkyRig } from './rooftopSky';

export interface MpDistrictRenderOptions {
  canvas: HTMLCanvasElement;
  onCameraModeChange?: (mode: MpCameraMode) => void;
}

interface PlayerVisual {
  root: THREE.Group;
  modelHolder: THREE.Group;
  armbandMesh: THREE.Mesh;
  armbandMat: THREE.MeshStandardMaterial;
  flashlightPivot: THREE.Group;
  flashlightConeMat: THREE.MeshBasicMaterial;
  ghostHaloMesh: THREE.Mesh;
  ghostHaloMat: THREE.MeshBasicMaterial;
  xrayBeacon: THREE.Mesh;
  xrayMat: THREE.MeshBasicMaterial;
  speakRing: THREE.Mesh;
  speakRingMat: THREE.MeshBasicMaterial;
  nameSprite: THREE.Sprite;
  nameKey: string;
  currentX: number;
  currentZ: number;
  currentYaw: number;
  currentPitch: number;
  targetX: number;
  targetZ: number;
  targetYaw: number;
  targetPitch: number;
  skinVariant: number;
  usingGlb: boolean;
  isDisguisedVisual: boolean;
  dispose: () => void;
}

interface AiGhostVisual {
  root: THREE.Group;
  modelHolder: THREE.Group;
  auraMesh: THREE.Mesh;
  auraMat: THREE.MeshBasicMaterial;
  xrayBeacon: THREE.Mesh;
  xrayMat: THREE.MeshBasicMaterial;
  nameSprite: THREE.Sprite;
  currentX: number;
  currentZ: number;
  currentYaw: number;
  targetX: number;
  targetZ: number;
  targetYaw: number;
  usingGlb: boolean;
  dispose: () => void;
}

interface SealNodeVisual {
  root: THREE.Group;
  pillarMat: THREE.MeshBasicMaterial;
  ringMat: THREE.ShaderMaterial;
  outerRing: THREE.Mesh;
  outerRingMat: THREE.MeshBasicMaterial;
  labelSprite: THREE.Sprite;
  dispose: () => void;
}

interface WorldObjVisual {
  root: THREE.Group;
  kind: MpWorldObjectSnapshot['kind'];
  mainMat?: THREE.Material;
  accentMesh?: THREE.Object3D;
  dispose: () => void;
}

interface RippleVisual {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  createdAt: number;
  maxRadius: number;
}

const LAMP_POOL_SIZE = 2;
const BASE_FOG_COLOR = new THREE.Color(0x162230);
const MIST_FOG_COLOR = new THREE.Color(0x4a0910);
const GHOST_FOG_COLOR = new THREE.Color(0x21080d);
const YINYANG_FOG_COLOR = new THREE.Color(0x0b242c);
const BASE_FOG_DENSITY = 0.015;

const USED_PROP_KEYS: ReadonlyArray<keyof PropModelTemplates> = [
  'meterBox', 'furn401Brazier', 'furnFloor4CorridorAltar', 'furn501FuneralWreath',
  'mailbox', 'furnCourtyardRailing', 'furnCorridorClutter', 'furnLantern',
  'transformer', 'furnElecCabinet', 'breaker', 'furnFloor3Clutter', 'lockerIron',
  'furnTofuStove', 'furnStoneMill', 'furnConsoleTable', 'furnShelfCabinet',
  'furnDesk', 'furnStool', 'furnBookshelfRadio', 'furn7fWaterTankPump',
  'furnCoalHeap', 'furn402CoalCrate', 'furn6fWaterManifold', 'furn5fFirePump',
  'furn403EmergencyLamp', 'furn303Fan', 'furn7fRoofAntennaJunk', 'furn303Sofa',
  'furnTvCabinet', 'furn7fRoofAcUnit', 'furn505OperaTrunk', 'furn405PaperEffigy',
  'furn505CostumeRack', 'furn405WhiteLantern', 'furnArmchair', 'furnScreen',
  'furn603BurntStove', 'wardrobeWood', 'furnSewingMachine', 'furn7fDryingRack',
];

function disposeObjectTreeSafely(root: THREE.Object3D): void {
  const uniqueGeos = new Set<THREE.BufferGeometry>();
  const uniqueMats = new Set<THREE.Material>();
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh || obj instanceof THREE.Sprite)) return;
    if (obj instanceof THREE.Mesh && obj.geometry && !isSharedPropGeometry(obj.geometry)) {
      uniqueGeos.add(obj.geometry);
    }
    const mat = obj.material;
    const mats = Array.isArray(mat) ? mat : [mat];
    for (const m of mats) {
      if (!m || isSharedPropMaterial(m)) continue;
      uniqueMats.add(m);
    }
  });
  for (const g of uniqueGeos) g.dispose();
  for (const m of uniqueMats) {
    if (m instanceof THREE.SpriteMaterial && m.map && !m.map.userData?.__rendererSharedTex) {
      m.map.dispose();
    }
    m.dispose();
  }
}

function normalizeAngleDelta(from: number, to: number): number {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function createSoftRadialGlowTexture(
  innerRgba: string,
  midRgba: string,
  edgeRgba = 'rgba(0,0,0,0)'
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  grad.addColorStop(0.0, innerRgba);
  grad.addColorStop(0.32, midRgba);
  grad.addColorStop(0.72, edgeRgba);
  grad.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.__rendererSharedTex = true;
  return tex;
}

function createBaguaSealTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(128, 128, 114, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(128, 128, 86, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.save();
    ctx.translate(128 + Math.cos(a) * 100, 128 + Math.sin(a) * 100);
    ctx.rotate(a + Math.PI / 2);
    ctx.fillStyle = 'rgba(248, 113, 113, 0.92)';
    for (let row = -1; row <= 1; row++) {
      if ((i + row) % 2 === 0) {
        ctx.fillRect(-14, row * 7 - 2, 28, 3);
      } else {
        ctx.fillRect(-14, row * 7 - 2, 11, 3);
        ctx.fillRect(3, row * 7 - 2, 11, 3);
      }
    }
    ctx.restore();
  }

  ctx.fillStyle = 'rgba(220, 38, 38, 0.28)';
  ctx.beginPath();
  ctx.arc(128, 128, 52, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fca5a5';
  ctx.font = 'bold 64px "Microsoft YaHei", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('封', 128, 132);

  const tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.__preserveTextReadability = true;
  tex.userData.__rendererSharedTex = true;
  return tex;
}

function createBrickTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#5a433d';
  ctx.fillRect(0, 0, 256, 256);
  const brickH = 16;
  const brickW = 32;
  for (let row = 0; row < 16; row++) {
    const offset = row % 2 === 0 ? 0 : 16;
    for (let col = -1; col < 9; col++) {
      const shade = 78 + ((row * 31 + col * 17) & 31);
      ctx.fillStyle = `rgb(${shade + 32}, ${shade + 6}, ${shade - 2})`;
      ctx.fillRect(col * brickW + offset + 1, row * brickH + 1, brickW - 2, brickH - 2);
    }
  }
  ctx.fillStyle = 'rgba(14, 18, 20, 0.34)';
  ctx.fillRect(0, 198, 256, 58);
  for (let sx = 12; sx < 256; sx += 54) {
    ctx.fillStyle = 'rgba(18, 20, 18, 0.24)';
    ctx.fillRect(sx, 0, 10, 256);
  }
  // 1999 green-painted iron-frame windows (dark, dim amber, eerie red 404 window)
  const winCols = [26, 108, 190];
  const winRows = [28, 118];
  for (let r = 0; r < winRows.length; r++) {
    for (let col = 0; col < winCols.length; col++) {
      const wx = winCols[col];
      const wy = winRows[r];
      ctx.fillStyle = '#20332d';
      ctx.fillRect(wx - 4, wy - 4, 48, 56);
      const mode = (r * 3 + col) % 6;
      ctx.fillStyle = mode === 1 ? '#d99a4e' : mode === 4 ? '#991b1b' : '#10161d';
      ctx.fillRect(wx, wy, 40, 48);
      ctx.fillStyle = '#2a453b';
      ctx.fillRect(wx + 19, wy, 2, 48);
      ctx.fillRect(wx, wy + 22, 40, 2);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 2);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.__rendererSharedTex = true;
  return tex;
}

function createWallTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#4e4843';
  ctx.fillRect(0, 0, 128, 128);
  for (let row = 0; row < 8; row++) {
    const offset = row % 2 === 0 ? 0 : 16;
    for (let col = -1; col < 5; col++) {
      const s = 68 + ((row * 19 + col * 23) & 27);
      ctx.fillStyle = `rgb(${s + 14}, ${s + 4}, ${s})`;
      ctx.fillRect(col * 32 + offset + 1, row * 16 + 1, 30, 14);
    }
  }
  // Red-circled demolition "拆" stencil stays strictly on ground-level perimeter walls (never high floors)
  ctx.strokeStyle = 'rgba(186, 46, 46, 0.82)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(64, 58, 22, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(205, 58, 58, 0.88)';
  ctx.font = 'bold 26px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('拆', 64, 60);
  // Yellow-black demolition stripe near bottom
  for (let x = 0; x < 128; x += 16) {
    ctx.fillStyle = (x / 16) % 2 === 0 ? 'rgba(214, 168, 52, 0.72)' : 'rgba(22, 24, 24, 0.78)';
    ctx.fillRect(x, 108, 16, 14);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.__preserveTextReadability = true;
  tex.userData.__rendererSharedTex = true;
  return tex;
}

function createRoofConcreteTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#333b42';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 200; i++) {
    const x = (i * 47) % 128;
    const y = (i * 89) % 128;
    const v = 38 + (i % 24);
    ctx.fillStyle = `rgba(${v}, ${v + 4}, ${v + 7}, 0.35)`;
    ctx.fillRect(x, y, 4, 4);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.__rendererSharedTex = true;
  return tex;
}

function createWetGroundTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#262c2e';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(14, 18, 20, 0.72)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 256; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();
  }
  for (let i = 0; i < 360; i++) {
    const x = (i * 73) % 256;
    const y = (i * 151) % 256;
    const v = 42 + (i % 24);
    ctx.fillStyle = `rgba(${v}, ${v + 4}, ${v + 6}, 0.28)`;
    ctx.fillRect(x, y, 3, 3);
  }
  ctx.fillStyle = 'rgba(58, 82, 96, 0.34)';
  ctx.beginPath();
  ctx.ellipse(76, 84, 34, 22, 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(186, 178, 42, 24, -0.4, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.__rendererSharedTex = true;
  return tex;
}

function createRoadTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#2d3237';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 160; i++) {
    const x = (i * 59) % 128;
    const y = (i * 97) % 128;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(84,90,96,0.22)' : 'rgba(18,20,24,0.28)';
    ctx.fillRect(x, y, 2, 2);
  }
  ctx.fillStyle = 'rgba(218, 182, 82, 0.62)';
  ctx.fillRect(61, 14, 6, 36);
  ctx.fillRect(61, 78, 6, 36);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.__rendererSharedTex = true;
  return tex;
}

function createZoneSignMesh(name: string): THREE.Group {
  const g = new THREE.Group();
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#12221c';
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = '#d4b483';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 248, 56);
  ctx.fillStyle = '#f5ead2';
  ctx.font = 'bold 28px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name.slice(0, 10), 128, 33);

  const tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.__preserveTextReadability = true;

  const board = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 0.8, 0.14),
    new THREE.MeshBasicMaterial({ map: tex })
  );
  board.position.y = 3.1;
  g.add(board);

  const postMat = new THREE.MeshStandardMaterial({ color: 0x3b4248, roughness: 0.9 });
  const postGeo = new THREE.BoxGeometry(0.12, 3.0, 0.12);
  for (const px of [-1.25, 1.25]) {
    const p = new THREE.Mesh(postGeo, postMat);
    p.position.set(px, 1.5, 0);
    g.add(p);
  }
  return g;
}

function createBusStopSignTexture(label: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0d261a';
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = '#9fe2bf';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 248, 88);
  ctx.fillStyle = '#e8f5ec';
  ctx.font = 'bold 26px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('05:55 末班公交', 128, 34);
  ctx.fillStyle = '#facc15';
  ctx.font = '18px "Microsoft YaHei", sans-serif';
  ctx.fillText(label || '幸福里总站', 128, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.__preserveTextReadability = true;
  return tex;
}

function createNameplateSprite(text: string, colorHex: string, subBadge?: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 64);

  ctx.fillStyle = 'rgba(8, 10, 12, 0.72)';
  ctx.fillRect(20, 10, 216, 44);
  ctx.strokeStyle = colorHex;
  ctx.lineWidth = 3;
  ctx.strokeRect(20, 10, 216, 44);

  ctx.fillStyle = '#f5f0e2';
  ctx.font = 'bold 24px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const display = subBadge ? `${text} · ${subBadge}` : text;
  ctx.fillText(display.slice(0, 12), 128, 33);

  const tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.__preserveTextReadability = true;

  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.85, 0.46, 1);
  sprite.renderOrder = 30;
  return sprite;
}

function updateNameplateTexture(sprite: THREE.Sprite, text: string, colorHex: string, subBadge?: string): void {
  const mat = sprite.material as THREE.SpriteMaterial;
  const oldMap = mat.map;
  const next = createNameplateSprite(text, colorHex, subBadge);
  mat.map = (next.material as THREE.SpriteMaterial).map;
  mat.needsUpdate = true;
  if (oldMap) oldMap.dispose();
  (next.material as THREE.SpriteMaterial).dispose();
}

function createProceduralHumanFallback(armbandHex: string): THREE.Group {
  const g = new THREE.Group();
  const torso = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.72, 0.28),
    new THREE.MeshStandardMaterial({ color: 0x3b4d5a, roughness: 0.88 })
  );
  torso.position.y = 1.1;
  g.add(torso);
  const head = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 0.3, 0.28),
    new THREE.MeshStandardMaterial({ color: 0xcbb39a, roughness: 0.86 })
  );
  head.position.y = 1.62;
  g.add(head);
  const helmet = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.14, 0.34),
    new THREE.MeshStandardMaterial({ color: armbandHex, roughness: 0.82 })
  );
  helmet.position.y = 1.77;
  g.add(helmet);
  const legs = new THREE.Mesh(
    new THREE.BoxGeometry(0.38, 0.76, 0.24),
    new THREE.MeshStandardMaterial({ color: 0x222629, roughness: 0.92 })
  );
  legs.position.y = 0.38;
  g.add(legs);
  return g;
}

function createProceduralGhostFallback(): THREE.Group {
  const g = new THREE.Group();
  const robe = new THREE.Mesh(
    new THREE.ConeGeometry(0.42, 1.78, 8),
    new THREE.MeshStandardMaterial({
      color: 0xc7c2ba,
      emissive: 0x360a0e,
      emissiveIntensity: 0.5,
      roughness: 0.9,
      transparent: true,
      opacity: 0.9,
    })
  );
  robe.position.y = 0.92;
  g.add(robe);
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.2, 8, 8),
    new THREE.MeshStandardMaterial({ color: 0xd8d3c9, roughness: 0.86 })
  );
  head.position.y = 1.76;
  g.add(head);
  return g;
}

function cloneTemplateWithScale(
  template: THREE.Group,
  targetHeight: number,
  yaw = 0
): THREE.Group {
  const clone = template.clone(true);
  clone.rotation.set(0, yaw, 0);
  const box = new THREE.Box3().setFromObject(clone);
  const size = box.getSize(new THREE.Vector3());
  if (size.y > 0.01) {
    const s = targetHeight / size.y;
    clone.scale.multiplyScalar(s);
    const scaledBox = new THREE.Box3().setFromObject(clone);
    clone.position.y -= scaledBox.min.y;
  }
  clone.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = false;
      child.receiveShadow = false;
    }
  });
  return clone;
}

function markSharedTemplate(root: THREE.Group): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.geometry) {
      obj.geometry.userData = { ...obj.geometry.userData, sharedPropGeometry: true };
    }
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (m) m.userData = { ...m.userData, sharedPropMaterial: true };
    }
  });
}

function createSealRingMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uProgress: { value: 0 },
      uColor: { value: new THREE.Color(0x38bdf8) },
      uBgColor: { value: new THREE.Color(0x1f2937) },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uProgress;
      uniform vec3 uColor;
      uniform vec3 uBgColor;
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv - 0.5;
        float r = length(p) * 2.0;
        if (r < 0.66 || r > 0.96) discard;
        float ang = fract(atan(p.x, p.y) / 6.28318530718);
        float fill = step(ang, clamp(uProgress, 0.0, 1.0));
        float pulse = 0.85 + 0.15 * sin(uTime * 4.0);
        vec3 col = mix(uBgColor, uColor * pulse, fill);
        float alpha = mix(0.42, 0.95, fill);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

export class MpDistrictRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private readonly filmPass: ShaderPass;
  private readonly fog: THREE.FogExp2;
  private readonly skyRig: RooftopSkyRig;

  private readonly staticRoot = new THREE.Group();
  private readonly dynamicRoot = new THREE.Group();
  private readonly fxRoot = new THREE.Group();

  private readonly phoneBoothBeacons = new Map<string, { lampMat: THREE.MeshBasicMaterial; group: THREE.Group }>();
  private readonly staticLampBulbs: THREE.MeshBasicMaterial[] = [];
  private readonly playerVisuals = new Map<string, PlayerVisual>();
  private readonly aiGhostVisuals = new Map<string, AiGhostVisual>();
  private readonly sealVisuals = new Map<string, SealNodeVisual>();
  private readonly worldObjVisuals = new Map<string, WorldObjVisual>();
  private readonly activeRipples: RippleVisual[] = [];
  private readonly seenRippleIds = new Set<string>();

  private readonly sharedBrickTex: THREE.CanvasTexture;
  private readonly sharedWallTex: THREE.CanvasTexture;
  private readonly sharedRoofTex: THREE.CanvasTexture;
  private readonly sharedGroundTex: THREE.CanvasTexture;
  private readonly sharedRoadTex: THREE.CanvasTexture;
  private readonly sharedAmberGlowTex: THREE.CanvasTexture;
  private readonly sharedBaguaTex: THREE.CanvasTexture;

  private readonly rainPoints: THREE.Points;
  private readonly rainPositions: Float32Array;
  private readonly rainGeo: THREE.BufferGeometry;
  private readonly rainMat: THREE.PointsMaterial;

  // First-person camera-space flashlight & volumetric cone
  private readonly fpSpotLight: THREE.SpotLight;
  private readonly fpSpotTarget = new THREE.Object3D();
  private readonly fpVolBeamMat: THREE.ShaderMaterial;
  private readonly fpVolBeamMesh: THREE.Mesh;
  private fpArms: ChenMoFpArmsRig | null = null;
  private readonly flashColor = new THREE.Color(0xffe7bf);

  // Ambient + Moon + 4 pooled dynamic sodium streetlamp PointLights (zero shader recompiles!)
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly moonDirLight: THREE.DirectionalLight;
  private readonly pooledLampLights: THREE.PointLight[] = [];
  private lastLampPoolUpdateMs = 0;

  private propTemplates: PropModelTemplates | null = null;
  private chenMoTemplate: THREE.Group | null = null;
  private chenMoVariantTextures: Array<THREE.Texture | null> = [null, null, null, null];
  private linSuqiuTemplate: THREE.Group | null = null;

  private districtMap: DistrictMap;
  private lastBuiltPlayerCount = -1;
  private landmarkBuildGen = 0;
  private tier2Timer: ReturnType<typeof setTimeout> | null = null;

  private readonly cameraState = createMpCameraState(0, 0, 0, 0);
  private readonly cameraPose = createMpCameraPose();
  private lastReportedCameraMode: MpCameraMode = 'fp_intro';
  private readonly onCameraModeChange?: (mode: MpCameraMode) => void;

  private localPlayerId: string | null = null;
  private localSelfState: MpPlayerSnapshot | null = null;
  private localYaw = 0;
  private localPitch = 0;
  private localFlashlightOn = true;
  private localMoveSpeedRatio = 0;
  private localSprinting = false;
  private localPhase: MpPhase = 'lobby';
  private activeYinyangEye = false;
  private latestLampList: Array<{ x: number; z: number }> = [];
  private latestRedMists: Array<{ x: number; z: number; radius: number }> = [];
  private latestSealNodes: MpSealNodeSnapshot[] = [];
  private latestPhoneBooths: MpWorldObjectSnapshot[] = [];

  private smoothMistBlind = 0;
  private smoothYinYang = 0;
  private smoothGhostVision = 0;
  private pixelWidth = 960;
  private pixelHeight = 540;
  private elapsedSec = 0;
  private lastFrameMs = 0;
  private disposed = false;

  constructor(options: MpDistrictRenderOptions) {
    this.canvas = options.canvas;
    this.onCameraModeChange = options.onCameraModeChange;

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: false,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = false;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0f1924);
    this.fog = new THREE.FogExp2(BASE_FOG_COLOR.getHex(), BASE_FOG_DENSITY);
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.08, 220);
    this.scene.add(this.camera);

    // Camera-attached 1999 tungsten flashlight SpotLight positioned ahead of flashlight head
    this.fpSpotLight = new THREE.SpotLight(0xffe6ba, 28.0, 28, Math.PI * 0.25, 0.62, 1.8);
    this.fpSpotLight.position.set(0.19, -0.09, -0.48);
    this.fpSpotLight.castShadow = false;
    this.fpSpotTarget.position.set(0, -0.04, -12.0);
    this.camera.add(this.fpSpotLight);
    this.camera.add(this.fpSpotTarget);
    this.fpSpotLight.target = this.fpSpotTarget;

    // Disabled camera-space volumetric cone (avoids reversed/clipped polygon streaks in FP view)
    this.fpVolBeamMat = createVolumetricBeamMaterial();
    this.fpVolBeamMat.uniforms.uOpacity.value = 0;
    this.fpVolBeamMat.uniforms.uCeilingY.value = 999.0;
    const beamGeo = new THREE.ConeGeometry(1.55, 8.2, 16, 1, true);
    this.fpVolBeamMesh = new THREE.Mesh(beamGeo, this.fpVolBeamMat);
    this.fpVolBeamMesh.visible = false;
    this.fpVolBeamMesh.frustumCulled = false;
    this.camera.add(this.fpVolBeamMesh);

    // Night sky dome with GPU starfield & cold moon scaled for outdoor district
    this.skyRig = createRooftopSky();
    this.skyRig.group.scale.setScalar(3.6);
    this.scene.add(this.skyRig.group);

    // Ambient night fill & crisp cool moonlight
    this.hemiLight = new THREE.HemisphereLight(0x88b0d8, 0x565048, 2.2);
    this.scene.add(this.hemiLight);

    this.moonDirLight = new THREE.DirectionalLight(0xaad0f5, 1.65);
    this.moonDirLight.position.set(-28, 48, 22);
    this.scene.add(this.moonDirLight);

    // Pool of 4 dynamic sodium-vapor streetlamp PointLights (bound to nearest 4 lamps, zero recompile)
    for (let i = 0; i < LAMP_POOL_SIZE; i++) {
      const pl = new THREE.PointLight(0xffcb78, 18.0, 20.0, 1.35);
      pl.castShadow = false;
      pl.visible = false;
      this.scene.add(pl);
      this.pooledLampLights.push(pl);
    }

    this.staticRoot.name = 'mp_fp_static_district';
    this.dynamicRoot.name = 'mp_fp_dynamic_entities';
    this.fxRoot.name = 'mp_fp_fx_layer';
    this.scene.add(this.staticRoot, this.dynamicRoot, this.fxRoot);

    this.sharedBrickTex = createBrickTexture();
    this.sharedWallTex = createWallTexture();
    this.sharedRoofTex = createRoofConcreteTexture();
    this.sharedGroundTex = createWetGroundTexture();
    this.sharedRoadTex = createRoadTexture();
    this.sharedAmberGlowTex = createSoftRadialGlowTexture(
      'rgba(255, 224, 140, 0.78)',
      'rgba(245, 180, 74, 0.28)',
      'rgba(217, 130, 38, 0.04)'
    );
    this.sharedBaguaTex = createBaguaSealTexture();

    // Lightweight 1999 diagonal night rain streak particles (480 pts, zero GC)
    const rainCount = 480;
    this.rainPositions = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount; i++) {
      this.rainPositions[i * 3] = (Math.random() - 0.5) * 34;
      this.rainPositions[i * 3 + 1] = Math.random() * 14;
      this.rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 34;
    }
    this.rainGeo = new THREE.BufferGeometry();
    this.rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainMat = new THREE.PointsMaterial({
      color: 0xb2cadc,
      size: 0.09,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    this.rainPoints = new THREE.Points(this.rainGeo, this.rainMat);
    this.rainPoints.frustumCulled = false;
    this.scene.add(this.rainPoints);

    // Post-processing: 540p crisp retro pixel + 4x4 Bayer + bloom
    this.composer = new EffectComposer(this.renderer);
    const renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(renderPass);

    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(960, 540), 0.08, 0.3, 0.98);
    this.composer.addPass(this.bloomPass);

    this.filmPass = new ShaderPass(ANALOG_HORROR_FILM_SHADER);
    this.composer.addPass(this.filmPass);

    this.districtMap = buildDistrictMap(8);
    this.rebuildMap(8);
    this.resize(this.canvas.clientWidth || 1280, this.canvas.clientHeight || 720);

    void this.loadSharedAssets();
    this.lastFrameMs = performance.now();
  }

  private async loadSharedAssets(): Promise<void> {
    if (this.disposed || typeof window === 'undefined') return;
    const maxAniso = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    const texLoader = new THREE.TextureLoader();
    const loadVariant = (url: string) =>
      new Promise<THREE.Texture | null>((resolve) => {
        texLoader.load(
          url,
          (tex) => {
            tex.flipY = false;
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.minFilter = THREE.NearestFilter;
            tex.magFilter = THREE.NearestFilter;
            tex.generateMipmaps = false;
            resolve(tex);
          },
          undefined,
          () => resolve(null)
        );
      });

    // TIER 1 (immediate parallel): FP flashlight arms + Chen Mo + Lin Suqiu + skin variants
    const gltfLoader = await createConfiguredGltfLoader();
    if (this.disposed) return;

    const [fpArms, chenMoGltf, linGltf, v2, v3, v4] = await Promise.all([
      loadChenMoFpArmsRig('./models/char_chenmo_fp_arms.glb').catch(() => null),
      gltfLoader ? gltfLoader.loadAsync('./models/char_chenmo.glb').catch(() => null) : Promise.resolve(null),
      gltfLoader ? gltfLoader.loadAsync('./models/lin_suqiu.glb').catch(() => null) : Promise.resolve(null),
      loadVariant('./models/textures/char_chenmo_variant_02.png'),
      loadVariant('./models/textures/char_chenmo_variant_03.png'),
      loadVariant('./models/textures/char_chenmo_variant_04.png'),
    ]);

    if (this.disposed) {
      fpArms?.dispose();
      v2?.dispose();
      v3?.dispose();
      v4?.dispose();
      return;
    }

    if (fpArms) {
      applyPixelRetroMaterials(fpArms.group);
      this.fpArms = fpArms;
      this.camera.add(fpArms.group);
      fpArms.setLocomotion('idle');
      fpArms.setFlashlightVisible(true);
      fpArms.group.visible = this.localSelfState?.role !== 'ghost';
    }

    this.chenMoVariantTextures = [null, v2, v3, v4];

    if (chenMoGltf?.scene) {
      markSharedTemplate(chenMoGltf.scene);
      applyPixelRetroMaterials(chenMoGltf.scene);
      this.chenMoTemplate = chenMoGltf.scene;
      for (const av of this.playerVisuals.values()) {
        if (!av.usingGlb && !av.isDisguisedVisual) {
          this.attachPlayerModel(av, av.skinVariant, av.root.userData.isGhostVisual === true);
        }
      }
    }

    if (linGltf?.scene) {
      markSharedTemplate(linGltf.scene);
      applyPixelRetroMaterials(linGltf.scene);
      this.linSuqiuTemplate = linGltf.scene;
      for (const g of this.aiGhostVisuals.values()) {
        if (!g.usingGlb) this.attachAiGhostModel(g);
      }
    }

    // TIER 2 (deferred background): 58 prop GLBs loaded AFTER Tier 1 renders cleanly
    this.tier2Timer = setTimeout(() => {
      this.tier2Timer = null;
      if (this.disposed) return;
      void loadPropModelTemplates(maxAniso, './models/').then((templates) => {
        if (this.disposed) {
          templates?.dispose();
          return;
        }
        if (!templates) return;
        this.propTemplates = templates;
        for (const k of USED_PROP_KEYS) {
          const val = templates[k];
          if (val instanceof THREE.Group) {
            applyPixelRetroMaterials(val);
          }
        }
        this.populateStaticLandmarks();
        if (templates.meterBox) {
          for (const visual of this.sealVisuals.values()) {
            const boxSlot = visual.root.getObjectByName('seal_meter_slot');
            if (boxSlot && boxSlot.children.length > 0 && !boxSlot.userData.upgradedGlb) {
              while (boxSlot.children.length > 0) {
                const old = boxSlot.children[0];
                boxSlot.remove(old);
                disposeObjectTreeSafely(old);
              }
              boxSlot.add(cloneTemplateWithScale(templates.meterBox, 1.35, 0));
              boxSlot.userData.upgradedGlb = true;
            }
          }
        }
      });
    }, 350);
  }

  public resize(viewportWidth: number, viewportHeight: number): void {
    if (this.disposed) return;
    const w = Math.max(320, Math.round(viewportWidth));
    const h = Math.max(240, Math.round(viewportHeight));
    const buf = computeTapePixelBufferSize(w, h, 540);
    this.pixelWidth = buf.width;
    this.pixelHeight = buf.height;

    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();

    this.renderer.setPixelRatio(1);
    this.renderer.setSize(buf.width, buf.height, false);
    this.composer.setSize(buf.width, buf.height);
    this.bloomPass.setSize(buf.width, buf.height);

    const retro = computeVhsRetroUniforms({
      width: buf.width,
      height: buf.height,
      tension: 0.25,
      triggerIntensity: 0,
      ghostGazeIntensity: 0,
      overloadRatio: 0,
    });
    const u = this.filmPass.uniforms;
    u.uPixelResolution.value.set(retro.pixelResolutionX, retro.pixelResolutionY);
    u.uColorLevels.value = retro.colorLevels;
    u.uDitherStrength.value = retro.ditherStrength;
    u.uVhsTracking.value = retro.vhsTracking;
    u.uScanlineStrength.value = retro.scanlineStrength;
    u.uCrtCurvature.value = retro.crtCurvature;
  }

  private clearGroupSafely(group: THREE.Group): void {
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      disposeObjectTreeSafely(child);
    }
  }

  public rebuildMap(playerCount: number): void {
    const map = buildDistrictMap(playerCount);
    if (
      this.lastBuiltPlayerCount !== -1 &&
      map.mapSize === this.districtMap.mapSize &&
      map.ringCount === this.districtMap.ringCount
    ) {
      return;
    }

    this.districtMap = map;
    this.lastBuiltPlayerCount = playerCount;
    this.landmarkBuildGen += 1;
    this.clearGroupSafely(this.staticRoot);
    this.phoneBoothBeacons.clear();
    this.staticLampBulbs.length = 0;

    // 1. Wet concrete ground plane
    const groundSize = map.mapSize + 18;
    const groundGeo = new THREE.PlaneGeometry(groundSize, groundSize);
    groundGeo.rotateX(-Math.PI / 2);
    const ground = new THREE.Mesh(
      groundGeo,
      new THREE.MeshStandardMaterial({
        map: this.sharedGroundTex,
        color: 0xc8d4d0,
        roughness: 0.85,
        metalness: 0.08,
      })
    );
    this.staticRoot.add(ground);

    // 2. District zone floor tint pads + eye-level 1999 doorway lightbox signs
    for (const z of map.zones) {
      const padGeo = new THREE.PlaneGeometry(z.halfW * 2, z.halfD * 2);
      padGeo.rotateX(-Math.PI / 2);
      const pad = new THREE.Mesh(
        padGeo,
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(z.color).multiplyScalar(0.62),
          roughness: 0.9,
        })
      );
      pad.position.set(z.centerX, 0.015, z.centerZ);
      this.staticRoot.add(pad);

      // Human-scale 1999 signboard facing courtyard center
      const sign = createZoneSignMesh(z.name);
      const dirX = z.centerX === 0 && z.centerZ === 0 ? 0 : -z.centerX;
      const dirZ = z.centerX === 0 && z.centerZ === 0 ? 1 : -z.centerZ;
      const dist = Math.hypot(dirX, dirZ) || 1;
      sign.position.set(
        z.centerX + (dirX / dist) * Math.min(4.2, z.halfW * 0.38),
        0,
        z.centerZ + (dirZ / dist) * Math.min(4.2, z.halfD * 0.38)
      );
      sign.rotation.y = Math.atan2(dirX, dirZ);
      this.staticRoot.add(sign);
    }

    // 3. Roads (zero cloning inside loops!)
    const roadMat = new THREE.MeshStandardMaterial({
      map: this.sharedRoadTex,
      color: 0xbac2bf,
      roughness: 0.84,
    });
    const stripeMat = new THREE.MeshBasicMaterial({
      color: 0xe5dec9,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    });
    const stripeGeoX = new THREE.PlaneGeometry(0.45, 2.2);
    stripeGeoX.rotateX(-Math.PI / 2);
    const barricadeMat = new THREE.MeshStandardMaterial({ color: 0x5c3a35, roughness: 0.92 });
    const barGeo = new THREE.BoxGeometry(1.8, 0.68, 0.18);

    for (const r of map.roads) {
      const rGeo = new THREE.PlaneGeometry(r.width, r.depth);
      rGeo.rotateX(-Math.PI / 2);
      const roadMesh = new THREE.Mesh(rGeo, roadMat);
      roadMesh.position.set(r.x, 0.032, r.z);
      this.staticRoot.add(roadMesh);

      if (r.axis !== 'plaza' && Math.abs(r.x) <= 22 && Math.abs(r.z) <= 22) {
        for (let s = 0; s < 4; s++) {
          const offset = (s - 1.5) * 1.15;
          const stripe = new THREE.Mesh(stripeGeoX, stripeMat);
          if (r.axis === 'x') {
            stripe.position.set(r.x + (r.x >= 0 ? -r.width * 0.2 : r.width * 0.2), 0.038, r.z + offset);
            stripe.rotation.y = Math.PI / 2;
          } else {
            stripe.position.set(r.x + offset, 0.038, r.z + (r.z >= 0 ? -r.depth * 0.2 : r.depth * 0.2));
          }
          this.staticRoot.add(stripe);
        }
      }
    }
    for (const [bx, bz, rot] of [
      [-11, -13, 0],
      [11, -13, 0],
      [-11, 13, 0],
      [11, 13, 0],
      [-13, 0, Math.PI / 2],
      [13, 0, Math.PI / 2],
    ]) {
      const bar = new THREE.Mesh(barGeo, barricadeMat);
      bar.position.set(bx, 0.34, bz);
      bar.rotation.y = rot;
      this.staticRoot.add(bar);
    }

    // 4. Instanced tall 1999 buildings & demolition perimeter walls
    const buildings: DistrictRect[] = [];
    const walls: DistrictRect[] = [];
    for (const ob of map.obstacles) {
      if (ob.kind === 'building') buildings.push(ob);
      else walls.push(ob);
    }

    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const dummy = new THREE.Object3D();

    if (buildings.length > 0) {
      const bMat = new THREE.MeshStandardMaterial({
        map: this.sharedBrickTex,
        color: 0xc2aba0,
        roughness: 0.9,
      });
      const instBuildings = new THREE.InstancedMesh(unitBox.clone(), bMat, buildings.length);
      buildings.forEach((b, idx) => {
        const h = Math.max(b.height, 6.2);
        dummy.position.set(b.x, h * 0.5, b.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(b.width, h, b.depth);
        dummy.updateMatrix();
        instBuildings.setMatrixAt(idx, dummy.matrix);
      });
      instBuildings.instanceMatrix.needsUpdate = true;
      this.staticRoot.add(instBuildings);

      const capMat = new THREE.MeshStandardMaterial({
        map: this.sharedRoofTex,
        color: 0x5c6873,
        roughness: 0.94,
      });
      const instCaps = new THREE.InstancedMesh(unitBox.clone(), capMat, buildings.length);
      buildings.forEach((b, idx) => {
        const h = Math.max(b.height, 6.2);
        dummy.position.set(b.x, h + 0.14, b.z);
        dummy.scale.set(b.width + 0.42, 0.28, b.depth + 0.42);
        dummy.updateMatrix();
        instCaps.setMatrixAt(idx, dummy.matrix);
      });
      instCaps.instanceMatrix.needsUpdate = true;
      this.staticRoot.add(instCaps);
    }

    if (walls.length > 0) {
      const wMat = new THREE.MeshStandardMaterial({
        map: this.sharedWallTex,
        color: 0x9b9088,
        roughness: 0.92,
      });
      const instWalls = new THREE.InstancedMesh(unitBox.clone(), wMat, walls.length);
      walls.forEach((w, idx) => {
        dummy.position.set(w.x, w.height * 0.5, w.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(w.width, w.height, w.depth);
        dummy.updateMatrix();
        instWalls.setMatrixAt(idx, dummy.matrix);
      });
      instWalls.instanceMatrix.needsUpdate = true;
      this.staticRoot.add(instWalls);
    }
    unitBox.dispose();

    // 5. Bus Stop 05:55 shelter
    this.buildBusStopShelter(map.busStop.x, map.busStop.z, map.busStop.label);

    // 6. Public Phone Booths
    for (const pb of map.phoneBooths) {
      this.buildPhoneBooth(pb);
    }

    // 7. Tall 5.2m sodium streetlamps (shared geometries & materials, zero hard ground disc!)
    if (map.streetLampAnchors.length > 0) {
      const poleGeo = new THREE.CylinderGeometry(0.08, 0.12, 5.2, 6);
      const armGeo = new THREE.BoxGeometry(0.88, 0.08, 0.1);
      const bulbGeo = new THREE.BoxGeometry(0.46, 0.16, 0.28);
      const poleMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.88 });
      const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe8a8 });
      const haloMat = new THREE.SpriteMaterial({
        map: this.sharedAmberGlowTex,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.staticLampBulbs.push(bulbMat);

      for (const lamp of map.streetLampAnchors) {
        const pole = new THREE.Mesh(poleGeo, poleMat);
        pole.position.set(lamp.x, 2.6, lamp.z);
        const arm = new THREE.Mesh(armGeo, poleMat);
        arm.position.set(lamp.x + 0.36, 5.14, lamp.z);
        const bulb = new THREE.Mesh(bulbGeo, bulbMat);
        bulb.position.set(lamp.x + 0.68, 5.08, lamp.z);
        const halo = new THREE.Sprite(haloMat);
        halo.position.set(lamp.x + 0.68, 5.08, lamp.z);
        halo.scale.set(4.2, 4.2, 1);
        this.staticRoot.add(pole, arm, bulb, halo);
      }
    }

    if (this.propTemplates) {
      this.populateStaticLandmarks();
    }
  }

  private buildBusStopShelter(x: number, z: number, label: string): void {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x2d4a3a, roughness: 0.85 });
    const roof = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.22, 2.2), frameMat);
    roof.position.y = 2.6;
    g.add(roof);

    const postGeo = new THREE.BoxGeometry(0.16, 2.6, 0.16);
    for (const px of [-2.5, 2.5]) {
      const post = new THREE.Mesh(postGeo, frameMat);
      post.position.set(px, 1.3, -0.8);
      g.add(post);
    }

    const signTex = createBusStopSignTexture(label);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 0.96),
      new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide })
    );
    sign.position.set(0, 2.05, 0.12);
    g.add(sign);
    this.staticRoot.add(g);
  }

  private buildPhoneBooth(pb: DistrictAnchor): void {
    const g = new THREE.Group();
    g.position.set(pb.x, 0, pb.z);

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(1.12, 2.3, 1.12),
      new THREE.MeshStandardMaterial({ color: 0x8f2424, roughness: 0.82 })
    );
    body.position.y = 1.15;
    g.add(body);

    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(1.16, 1.05, 0.74),
      new THREE.MeshBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.28 })
    );
    glass.position.y = 1.38;
    g.add(glass);

    const lampMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.24, 0.46), lampMat);
    lamp.position.y = 2.45;
    g.add(lamp);

    this.phoneBoothBeacons.set(pb.id, { lampMat, group: g });
    this.staticRoot.add(g);
  }

  private populateStaticLandmarks(): void {
    const t = this.propTemplates;
    if (!t) return;
    const gen = this.landmarkBuildGen;
    const zones = [...this.districtMap.zones];

    const queue: Array<() => void> = [];
    const place = (tpl: THREE.Group | null, x: number, z: number, height: number, yaw = 0) => {
      if (!tpl) return;
      queue.push(() => {
        const inst = cloneTemplateWithScale(tpl, height, yaw);
        inst.position.set(x, inst.position.y, z);
        this.staticRoot.add(inst);
      });
    };

    const placeZone = (zone: DistrictMap['zones'][number]) => {
      const cx = zone.centerX;
      const cz = zone.centerZ;
      switch (zone.id) {
        case 'courtyard_b4':
          place(t.furn401Brazier, cx - 2.8, cz + 2.6, 1.05, 0.3);
          place(t.furnFloor4CorridorAltar, cx + 3.2, cz - 2.8, 1.65, -0.5);
          place(t.furn501FuneralWreath, cx - 5.4, cz - 3.6, 1.9, 0.8);
          place(t.furn501FuneralWreath, cx + 5.4, cz - 3.6, 1.85, -0.7);
          place(t.mailbox, cx + 6.0, cz + 4.4, 1.35, -Math.PI * 0.5);
          place(t.furnCourtyardRailing, cx - 3.0, cz - 7.4, 1.15, 0);
          place(t.furnCourtyardRailing, cx + 3.0, cz - 7.4, 1.15, 0);
          place(t.furnCorridorClutter, cx - 6.8, cz + 5.2, 1.25, 0.9);
          place(t.furnLantern, cx - 1.4, cz - 5.6, 0.95, 0.2);
          place(t.furnLantern, cx + 1.4, cz - 5.6, 0.95, -0.2);
          break;
        case 'substation':
          place(t.transformer, cx - 3.4, cz + 2.2, 2.55, 0);
          place(t.transformer, cx + 3.6, cz + 2.6, 2.4, Math.PI);
          place(t.furnElecCabinet, cx + 3.8, cz - 2.2, 2.05, Math.PI * 0.5);
          place(t.furnElecCabinet, cx - 3.8, cz - 2.8, 2.0, -Math.PI * 0.5);
          place(t.breaker, cx - 1.6, cz - 4.8, 1.5, 0.4);
          place(t.meterBox, cx + 1.2, cz - 4.8, 1.35, 0);
          place(t.furnFloor3Clutter, cx - 5.2, cz + 4.8, 1.3, 1.1);
          place(t.lockerIron, cx + 5.6, cz + 4.2, 1.85, -Math.PI * 0.5);
          break;
        case 'supply_market':
          place(t.furnTofuStove, cx - 3.6, cz + 1.8, 1.55, 0.1);
          place(t.furnStoneMill, cx + 2.8, cz + 2.6, 1.2, 0.8);
          place(t.furnConsoleTable, cx - 1.4, cz - 4.2, 1.1, 0);
          place(t.furnShelfCabinet, cx + 3.8, cz - 3.8, 1.85, 0.2);
          place(t.furnDesk, cx - 4.4, cz - 3.4, 1.0, 0.6);
          place(t.furnStool, cx - 3.2, cz - 2.6, 0.55, 0.2);
          place(t.furnCorridorClutter, cx + 5.0, cz + 4.8, 1.25, -0.4);
          place(t.furnBookshelfRadio, cx + 1.8, cz - 4.6, 1.45, 0);
          break;
        case 'water_tower_coal':
          place(t.furn7fWaterTankPump, cx - 2.4, cz - 1.6, 3.1, 0.3);
          place(t.furnCoalHeap, cx + 3.2, cz + 2.8, 1.55, -0.2);
          place(t.furnCoalHeap, cx - 4.2, cz + 3.6, 1.35, 1.2);
          place(t.furn402CoalCrate, cx - 2.6, cz + 4.2, 1.1, 0.6);
          place(t.furn6fWaterManifold, cx + 3.8, cz - 2.8, 1.8, -0.6);
          place(t.furn5fFirePump, cx + 0.8, cz - 4.2, 1.65, 0.2);
          place(t.furnFloor3Clutter, cx + 5.2, cz + 0.4, 1.25, -0.9);
          break;
        case 'bus_stop_0555':
          place(t.mailbox, cx - 4.4, cz + 2.2, 1.35, 0);
          place(t.furnCorridorClutter, cx + 4.8, cz + 2.4, 1.15, 0.5);
          place(t.furn403EmergencyLamp, cx - 2.8, cz - 3.2, 1.6, 0.3);
          place(t.furnStool, cx + 2.6, cz - 2.0, 0.55, -0.2);
          place(t.furn303Fan, cx + 4.2, cz - 1.8, 1.25, -0.8);
          place(t.furnFloor3Clutter, cx - 5.2, cz - 2.4, 1.2, 1.4);
          break;
        default:
          if (zone.theme === 'salvage') {
            place(t.furnCorridorClutter, cx - 2.6, cz + 1.4, 1.5, 0.5);
            place(t.furn7fRoofAntennaJunk, cx + 2.8, cz - 1.6, 2.25, 1.1);
            place(t.furn402CoalCrate, cx - 3.8, cz - 2.8, 1.15, 0.2);
            place(t.furn303Sofa, cx + 3.6, cz + 2.6, 1.0, -0.8);
            place(t.furnTvCabinet, cx - 1.2, cz - 3.6, 1.35, 0.4);
            place(t.furn7fRoofAcUnit, cx + 4.2, cz - 3.4, 1.55, -0.3);
          } else if (zone.theme === 'cinema') {
            place(t.furn505OperaTrunk, cx - 2.2, cz + 2.4, 1.3, 0.4);
            place(t.furn405PaperEffigy, cx + 2.6, cz - 1.8, 1.9, -0.4);
            place(t.furn505CostumeRack, cx - 3.6, cz - 2.2, 1.85, 0.7);
            place(t.furn405WhiteLantern, cx + 0.6, cz - 3.4, 1.3, 0);
            place(t.furnArmchair, cx + 3.4, cz + 2.4, 1.05, -1.1);
            place(t.furnScreen, cx - 4.0, cz + 1.0, 1.9, 0.9);
          } else if (zone.theme === 'boiler') {
            place(t.furn5fFirePump, cx - 2.4, cz, 1.95, 0.2);
            place(t.furn603BurntStove, cx + 2.6, cz + 1.4, 1.45, -0.6);
            place(t.furnCoalHeap, cx - 3.6, cz + 2.8, 1.5, 0.9);
            place(t.furn6fWaterManifold, cx + 3.4, cz - 2.8, 1.75, -0.5);
            place(t.furn401Brazier, cx - 0.8, cz - 3.4, 1.0, 0.4);
            place(t.furnElecCabinet, cx + 4.2, cz - 0.4, 1.95, -Math.PI * 0.5);
          } else {
            place(t.furn7fRoofAcUnit, cx - 2.2, cz - 1.4, 1.6, 0.3);
            place(t.furnFloor3Clutter, cx + 2.4, cz + 2.0, 1.3, 0.9);
            place(t.wardrobeWood, cx - 3.8, cz + 2.2, 1.9, 0.5);
            place(t.lockerIron, cx + 3.8, cz - 2.4, 1.85, -0.4);
            place(t.furnSewingMachine, cx - 0.6, cz - 3.4, 1.05, 0.2);
            place(t.furn7fDryingRack, cx + 1.8, cz - 3.6, 1.7, 0.8);
          }
          break;
      }
    };

    for (const z of zones) placeZone(z);
    let idx = 0;
    const step = () => {
      if (this.disposed || this.landmarkBuildGen !== gen) return;
      if (idx >= queue.length) return;
      queue[idx++]();
      if (idx < queue.length) window.requestAnimationFrame(step);
    };
    if (queue.length > 0) window.requestAnimationFrame(step);
  }

  private attachPlayerModel(av: PlayerVisual, skinVariant: number, asGhost: boolean): void {
    while (av.modelHolder.children.length > 0) {
      const c = av.modelHolder.children[0];
      av.modelHolder.remove(c);
      disposeObjectTreeSafely(c);
    }
    if (asGhost && this.linSuqiuTemplate) {
      av.modelHolder.add(cloneTemplateWithScale(this.linSuqiuTemplate, 1.92, Math.PI));
      av.usingGlb = true;
      return;
    }
    if (!asGhost && this.chenMoTemplate) {
      const charMesh = cloneTemplateWithScale(this.chenMoTemplate, 1.78, Math.PI);
      const variantTex = this.chenMoVariantTextures[skinVariant % 4];
      if (variantTex) {
        charMesh.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          const m = obj.material;
          if (m instanceof THREE.MeshStandardMaterial) {
            const cloned = m.clone();
            cloned.userData = { ...cloned.userData, sharedPropMaterial: false };
            cloned.map = variantTex;
            cloned.needsUpdate = true;
            obj.material = cloned;
          }
        });
      }
      av.modelHolder.add(charMesh);
      av.usingGlb = true;
      return;
    }
    av.modelHolder.add(
      asGhost
        ? createProceduralGhostFallback()
        : createProceduralHumanFallback(av.armbandMat.color.getStyle())
    );
    av.usingGlb = false;
  }

  private createPlayerVisual(p: MpPlayerSnapshot): PlayerVisual {
    const root = new THREE.Group();
    root.position.set(p.x, 0, p.z);

    const modelHolder = new THREE.Group();
    root.add(modelHolder);

    const armbandMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(p.armbandColor || '#38bdf8'),
      emissive: new THREE.Color(p.armbandColor || '#38bdf8'),
      emissiveIntensity: 0.72,
      roughness: 0.4,
    });
    const armbandMesh = new THREE.Mesh(
      new THREE.TorusGeometry(0.4, 0.048, 6, 18),
      armbandMat
    );
    armbandMesh.rotation.x = Math.PI / 2;
    armbandMesh.position.y = 1.18;
    root.add(armbandMesh);

    const speakRingMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const speakRing = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.65, 20), speakRingMat);
    speakRing.rotation.x = -Math.PI / 2;
    speakRing.position.y = 0.08;
    root.add(speakRing);

    // Teammate 3D volumetric flashlight cone pivoting with yaw + pitch (apex at hand, mouth forward -Z)
    const flashlightPivot = new THREE.Group();
    flashlightPivot.position.set(0.18, 1.24, -0.22);
    const coneGeo = new THREE.ConeGeometry(1.45, 7.5, 14, 1, true);
    coneGeo.translate(0, -3.75, 0);
    coneGeo.rotateX(-Math.PI / 2);
    const flashlightConeMat = new THREE.MeshBasicMaterial({
      color: 0xffe4a8,
      transparent: true,
      opacity: 0.06,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    flashlightPivot.add(new THREE.Mesh(coneGeo, flashlightConeMat));
    root.add(flashlightPivot);

    const ghostHaloMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ghostHaloMesh = new THREE.Mesh(new THREE.RingGeometry(0.48, 0.85, 20), ghostHaloMat);
    ghostHaloMesh.rotation.x = -Math.PI / 2;
    ghostHaloMesh.position.y = 0.09;
    root.add(ghostHaloMesh);

    // X-ray silhouette beacon visible straight through walls under Yin-Yang Eye / ghost vision
    const xrayMat = new THREE.MeshBasicMaterial({
      color: 0x38f2ff,
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
    });
    const xrayBeacon = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.42, 1.85, 8), xrayMat);
    xrayBeacon.position.y = 0.95;
    xrayBeacon.renderOrder = 36;
    root.add(xrayBeacon);

    const nameSprite = createNameplateSprite(p.name, p.armbandColor);
    nameSprite.position.y = 2.25;
    root.add(nameSprite);

    const av: PlayerVisual = {
      root,
      modelHolder,
      armbandMesh,
      armbandMat,
      flashlightPivot,
      flashlightConeMat,
      ghostHaloMesh,
      ghostHaloMat,
      xrayBeacon,
      xrayMat,
      speakRing,
      speakRingMat,
      nameSprite,
      nameKey: '',
      currentX: p.x,
      currentZ: p.z,
      currentYaw: p.yaw,
      currentPitch: (p as { pitch?: number }).pitch ?? 0,
      targetX: p.x,
      targetZ: p.z,
      targetYaw: p.yaw,
      targetPitch: (p as { pitch?: number }).pitch ?? 0,
      skinVariant: p.skinVariant,
      usingGlb: false,
      isDisguisedVisual: false,
      dispose: () => disposeObjectTreeSafely(root),
    };

    const showAsGhost = this.shouldShowPlayerAsGhost(p);
    root.userData.isGhostVisual = showAsGhost;
    this.attachPlayerModel(av, p.skinVariant, showAsGhost);
    this.dynamicRoot.add(root);
    return av;
  }

  private shouldShowPlayerAsGhost(p: MpPlayerSnapshot): boolean {
    if (p.role !== 'ghost') return false;
    const selfIsGhost = this.localSelfState?.role === 'ghost';
    if (p.disguisedAsName && !p.revealed && !selfIsGhost && !this.activeYinyangEye) {
      return false;
    }
    return true;
  }

  private attachAiGhostModel(g: AiGhostVisual): void {
    while (g.modelHolder.children.length > 0) {
      const c = g.modelHolder.children[0];
      g.modelHolder.remove(c);
      disposeObjectTreeSafely(c);
    }
    if (this.linSuqiuTemplate) {
      g.modelHolder.add(cloneTemplateWithScale(this.linSuqiuTemplate, 1.98, Math.PI));
      g.usingGlb = true;
    } else {
      g.modelHolder.add(createProceduralGhostFallback());
      g.usingGlb = false;
    }
  }

  private createAiGhostVisual(g: MpAiGhostSnapshot): AiGhostVisual {
    const root = new THREE.Group();
    root.position.set(g.x, 0, g.z);
    const modelHolder = new THREE.Group();
    root.add(modelHolder);

    const auraMat = new THREE.MeshBasicMaterial({
      color: 0xdc2626,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const auraMesh = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.96, 22), auraMat);
    auraMesh.rotation.x = -Math.PI / 2;
    auraMesh.position.y = 0.08;
    root.add(auraMesh);

    const xrayMat = new THREE.MeshBasicMaterial({
      color: 0xff3b5c,
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
    });
    const xrayBeacon = new THREE.Mesh(new THREE.ConeGeometry(0.44, 2.0, 8), xrayMat);
    xrayBeacon.position.y = 1.0;
    xrayBeacon.renderOrder = 38;
    root.add(xrayBeacon);

    const nameSprite = createNameplateSprite(g.name || '林素秋', '#ef4444', '怨灵');
    nameSprite.position.y = 2.45;
    root.add(nameSprite);

    const av: AiGhostVisual = {
      root,
      modelHolder,
      auraMesh,
      auraMat,
      xrayBeacon,
      xrayMat,
      nameSprite,
      currentX: g.x,
      currentZ: g.z,
      currentYaw: g.yaw,
      targetX: g.x,
      targetZ: g.z,
      targetYaw: g.yaw,
      usingGlb: false,
      dispose: () => disposeObjectTreeSafely(root),
    };
    this.attachAiGhostModel(av);
    this.dynamicRoot.add(root);
    return av;
  }

  private createSealNodeVisual(node: MpSealNodeSnapshot): SealNodeVisual {
    const root = new THREE.Group();
    root.position.set(node.x, 0, node.z);

    const bagua = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 3.4),
      new THREE.MeshBasicMaterial({
        map: this.sharedBaguaTex,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    bagua.rotation.x = -Math.PI / 2;
    bagua.position.y = 0.06;
    root.add(bagua);

    const pillarMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.75, 9.0, 12, 1, true), pillarMat);
    pillar.position.y = 4.5;
    root.add(pillar);

    const ringMat = createSealRingMaterial();
    const ringMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.7, 3.7), ringMat);
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.y = 0.07;
    root.add(ringMesh);

    const outerRingMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const outerRing = new THREE.Mesh(new THREE.RingGeometry(1.75, 1.9, 24), outerRingMat);
    outerRing.rotation.x = -Math.PI / 2;
    outerRing.position.y = 0.075;
    root.add(outerRing);

    const boxSlot = new THREE.Group();
    boxSlot.name = 'seal_meter_slot';
    if (this.propTemplates?.meterBox) {
      boxSlot.add(cloneTemplateWithScale(this.propTemplates.meterBox, 1.35, 0));
      boxSlot.userData.upgradedGlb = true;
    } else {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 1.2, 0.42),
        new THREE.MeshStandardMaterial({ color: 0x56615f, roughness: 0.85 })
      );
      box.position.y = 0.6;
      boxSlot.add(box);
    }
    root.add(boxSlot);

    const labelSprite = createNameplateSprite(node.label || '电表封印', '#facc15');
    labelSprite.position.y = 2.3;
    root.add(labelSprite);

    this.dynamicRoot.add(root);
    return {
      root,
      pillarMat,
      ringMat,
      outerRing,
      outerRingMat,
      labelSprite,
      dispose: () => disposeObjectTreeSafely(root),
    };
  }

  private createWorldObjectVisual(obj: MpWorldObjectSnapshot): WorldObjVisual {
    const root = new THREE.Group();
    root.position.set(obj.x, 0, obj.z);
    if (obj.rotation) root.rotation.y = obj.rotation;

    let mainMat: THREE.Material | undefined;
    let accentMesh: THREE.Object3D | undefined;

    if (obj.kind === 'maze_wall') {
      const mat = new THREE.MeshStandardMaterial({
        map: this.sharedBrickTex,
        color: 0x7c3aed,
        emissive: 0x2e1065,
        emissiveIntensity: 0.45,
        roughness: 0.9,
      });
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(obj.width ?? 3.8, 3.2, obj.depth ?? 0.75),
        mat
      );
      wall.position.y = 1.6;
      root.add(wall);
      mainMat = mat;
    } else if (obj.kind === 'talisman_ward') {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xf43f5e,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const disc = new THREE.Mesh(new THREE.RingGeometry(obj.radius * 0.55, obj.radius, 20), mat);
      disc.rotation.x = -Math.PI / 2;
      disc.position.y = 0.08;
      root.add(disc);
      mainMat = mat;
      accentMesh = disc;
    } else if (obj.kind === 'red_mist') {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x991b1b,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const cloud = new THREE.Mesh(new THREE.CircleGeometry(obj.radius, 24), mat);
      cloud.rotation.x = -Math.PI / 2;
      cloud.position.y = 0.65;
      root.add(cloud);
      const upper = new THREE.Mesh(new THREE.CircleGeometry(obj.radius * 0.8, 20), mat);
      upper.rotation.x = -Math.PI / 2;
      upper.position.y = 2.0;
      root.add(upper);
      mainMat = mat;
      accentMesh = cloud;
    } else if (obj.kind === 'street_lamp') {
      const mat = new THREE.MeshBasicMaterial({
        map: this.sharedAmberGlowTex,
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const size = (obj.radius || 11) * 1.4;
      const halo = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = 0.06;
      root.add(halo);
      mainMat = mat;
    } else if (obj.kind === 'blackout_zone') {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x040507,
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const disc = new THREE.Mesh(new THREE.CircleGeometry(obj.radius, 24), mat);
      disc.rotation.x = -Math.PI / 2;
      disc.position.y = 0.1;
      root.add(disc);
      mainMat = mat;
    }

    this.fxRoot.add(root);
    return {
      root,
      kind: obj.kind,
      mainMat,
      accentMesh,
      dispose: () => disposeObjectTreeSafely(root),
    };
  }

  private spawnSoundRipple(r: MpSoundRipple): void {
    if (this.seenRippleIds.has(r.id)) return;
    this.seenRippleIds.add(r.id);
    if (this.seenRippleIds.size > 200) {
      const first = this.seenRippleIds.values().next().value;
      if (first) this.seenRippleIds.delete(first);
    }
    const color =
      r.kind === 'bell'
        ? 0x34d399
        : r.kind === 'phone'
          ? 0xf59e0b
          : r.kind === 'seal'
            ? 0x38bdf8
            : r.sourceRole === 'ghost' || r.sourceRole === 'ai'
              ? 0xf43f5e
              : 0xe2e8f0;
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.56, 24), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(r.x, 0.1, r.z);
    this.fxRoot.add(mesh);
    this.activeRipples.push({
      mesh,
      mat,
      createdAt: this.elapsedSec,
      maxRadius: Math.max(2.5, Math.min(12, r.radius || 5.5)),
    });
  }

  public triggerShake(intensity: number): void {
    addMpCameraShake(this.cameraState, intensity);
  }

  public triggerArmsAction(action: 'sign' | 'knock' | 'pull_breaker' | 'flashlight_on'): void {
    this.fpArms?.playOneShot(action);
  }

  public setLocalControlState(
    yaw: number,
    pitch: number,
    flashlightOn: boolean,
    moveSpeedRatio = 0,
    sprinting = false
  ): void {
    this.localYaw = yaw;
    this.localPitch = clampFpPitch(pitch);
    this.localFlashlightOn = flashlightOn;
    this.localMoveSpeedRatio = moveSpeedRatio;
    this.localSprinting = sprinting;
  }

  public getNearbyInteractLabel(): string | null {
    const self = this.localSelfState;
    if (!self || self.role !== 'human' || !self.alive) return null;
    for (const node of this.latestSealNodes) {
      if (!node.sealed && Math.hypot(node.x - self.x, node.z - self.z) <= 3.4) {
        return `按住 E 封印 · ${node.label}`;
      }
    }
    for (const pb of this.latestPhoneBooths) {
      if (pb.ringing && Math.hypot(pb.x - self.x, pb.z - self.z) <= 3.4) {
        return '按 E 接听公用电话';
      }
    }
    return null;
  }

  public applySnapshot(snapshot: MpSnapshotMessage, localPlayerId: string | null): void {
    if (this.disposed) return;
    this.localPlayerId = localPlayerId;

    if (snapshot.mapSize !== this.districtMap.mapSize) {
      this.rebuildMap(snapshot.totalPlayers || snapshot.threat.playerCount);
    }

    const prevPhase = this.localPhase;
    this.localPhase = snapshot.phase;

    const self =
      snapshot.selfState ??
      (localPlayerId ? snapshot.players.find((p) => p.id === localPlayerId) ?? null : null);
    this.localSelfState = self;

    if (snapshot.phase === 'intro_ascend') {
      if (prevPhase !== 'intro_ascend') {
        startMpCameraIntro(this.cameraState, this.localYaw);
      }
      const serverElapsed = Math.max(0, Math.min(1.15, 1.2 - (snapshot.phaseRemainingSec ?? 1.2)));
      if (serverElapsed > this.cameraState.introElapsedSec) {
        this.cameraState.introElapsedSec = serverElapsed;
      }
    } else if (snapshot.phase === 'playing' && this.cameraState.mode === 'fp_intro') {
      snapMpCameraToActive(this.cameraState, self?.x ?? 0, self?.z ?? 0);
    } else if (snapshot.phase === 'lobby' && prevPhase !== 'lobby') {
      resetMpCameraState(this.cameraState, self?.x ?? 0, self?.z ?? 0, this.localYaw);
    }

    this.activeYinyangEye = Boolean(
      self && self.role === 'human' && self.classId === 'yinyang_eye' && self.skillActiveSec > 0.05
    );
    if (this.fpArms) {
      this.fpArms.group.visible = self?.role !== 'ghost';
    }

    this.latestSealNodes = snapshot.sealNodes;

    // Sync players (hide local player's own 3rd-person body mesh!)
    const aliveIds = new Set<string>();
    for (const p of snapshot.players) {
      aliveIds.add(p.id);
      let av = this.playerVisuals.get(p.id);
      if (!av) {
        av = this.createPlayerVisual(p);
        this.playerVisuals.set(p.id, av);
      }
      av.targetX = p.x;
      av.targetZ = p.z;
      av.targetYaw = p.yaw;
      av.targetPitch = (p as { pitch?: number }).pitch ?? 0;
      av.armbandMat.color.set(p.armbandColor || '#38bdf8');
      av.armbandMat.emissive.set(p.armbandColor || '#38bdf8');

      const showAsGhost = this.shouldShowPlayerAsGhost(p);
      const isDisguised = Boolean(p.role === 'ghost' && p.disguisedAsName && !showAsGhost);
      if (av.root.userData.isGhostVisual !== showAsGhost || av.skinVariant !== p.skinVariant) {
        av.root.userData.isGhostVisual = showAsGhost;
        av.skinVariant = p.skinVariant;
        av.isDisguisedVisual = isDisguised;
        this.attachPlayerModel(av, p.skinVariant, showAsGhost);
      }

      const displayName = isDisguised && p.disguisedAsName ? p.disguisedAsName : p.name;
      const badge = showAsGhost ? '鬼' : p.revealed && p.role === 'ghost' ? '伪人!' : '';
      const key = `${displayName}|${badge}|${p.armbandColor}`;
      if (av.nameKey !== key) {
        av.nameKey = key;
        updateNameplateTexture(
          av.nameSprite,
          displayName,
          showAsGhost ? '#ef4444' : p.armbandColor,
          badge || undefined
        );
      }

      const isLocal = p.id === localPlayerId;
      av.flashlightPivot.visible = !isLocal && p.flashlightOn && p.alive && !showAsGhost;
      av.ghostHaloMat.opacity = showAsGhost ? 0.48 : 0;
      av.speakRingMat.opacity = p.speaking ? Math.min(0.85, 0.35 + p.micLevel * 0.9) : 0;

      const highlightXray =
        (this.activeYinyangEye && (p.role === 'ghost' || p.markedByYinyang)) ||
        (self?.role === 'ghost' && !isLocal && p.role === 'human');
      av.xrayMat.opacity = highlightXray ? 0.44 : 0;
      av.xrayMat.color.set(p.role === 'ghost' ? 0xf43f5e : 0x38bdf8);

      // Hide self third-person body in pure first-person mode
      av.root.visible = !isLocal && !p.awaitingReincarnation;
    }

    for (const [id, av] of this.playerVisuals.entries()) {
      if (!aliveIds.has(id)) {
        this.dynamicRoot.remove(av.root);
        av.dispose();
        this.playerVisuals.delete(id);
      }
    }

    // Sync AI Lin Suqiu ghosts
    const aiIds = new Set<string>();
    for (const g of snapshot.aiGhosts) {
      aiIds.add(g.id);
      let av = this.aiGhostVisuals.get(g.id);
      if (!av) {
        av = this.createAiGhostVisual(g);
        this.aiGhostVisuals.set(g.id, av);
      }
      av.targetX = g.x;
      av.targetZ = g.z;
      av.targetYaw = g.yaw;
      av.auraMat.color.set(g.stunnedSec > 0 ? 0xfacc15 : g.buffedSec > 0 ? 0xff1744 : 0xdc2626);
      av.xrayMat.opacity = this.activeYinyangEye || self?.role === 'ghost' || g.revealed ? 0.5 : 0;
    }
    for (const [id, av] of this.aiGhostVisuals.entries()) {
      if (!aiIds.has(id)) {
        this.dynamicRoot.remove(av.root);
        av.dispose();
        this.aiGhostVisuals.delete(id);
      }
    }

    // Sync seal nodes
    const sealIds = new Set<string>();
    for (const node of snapshot.sealNodes) {
      sealIds.add(node.id);
      let visual = this.sealVisuals.get(node.id);
      if (!visual) {
        visual = this.createSealNodeVisual(node);
        this.sealVisuals.set(node.id, visual);
      }
      visual.ringMat.uniforms.uProgress.value = node.sealed ? 1 : node.progress;
      const col = node.sealed
        ? 0x34d399
        : node.redMistAffected || node.corrupted
          ? 0xef4444
          : node.sealingByCount > 0
            ? 0xfacc15
            : 0x38bdf8;
      visual.ringMat.uniforms.uColor.value.setHex(col);
      visual.pillarMat.color.setHex(col);
      visual.pillarMat.opacity = node.sealed ? 0.08 : node.sealingByCount > 0 ? 0.36 : 0.2;
      visual.outerRingMat.color.setHex(col);
    }
    for (const [id, visual] of this.sealVisuals.entries()) {
      if (!sealIds.has(id)) {
        this.dynamicRoot.remove(visual.root);
        visual.dispose();
        this.sealVisuals.delete(id);
      }
    }

    // Sync world objects & phone booths
    this.latestLampList = [];
    this.latestRedMists = [];
    this.latestPhoneBooths = [];
    const objIds = new Set<string>();

    for (const obj of snapshot.worldObjects) {
      if (obj.kind === 'phone_booth') {
        this.latestPhoneBooths.push(obj);
        const beacon = this.phoneBoothBeacons.get(obj.id);
        if (beacon) {
          beacon.lampMat.color.setHex(obj.ringing ? 0xff1e42 : 0xf59e0b);
          beacon.group.position.y = obj.ringing ? Math.sin(this.elapsedSec * 42) * 0.04 : 0;
        }
        continue;
      }
      if (obj.kind === 'street_lamp' && obj.active) {
        this.latestLampList.push({ x: obj.x, z: obj.z });
      } else if (obj.kind === 'red_mist' && obj.active) {
        this.latestRedMists.push({ x: obj.x, z: obj.z, radius: obj.radius || 10 });
      }

      objIds.add(obj.id);
      let visual = this.worldObjVisuals.get(obj.id);
      if (!visual || visual.kind !== obj.kind) {
        if (visual) {
          this.fxRoot.remove(visual.root);
          visual.dispose();
        }
        visual = this.createWorldObjectVisual(obj);
        this.worldObjVisuals.set(obj.id, visual);
      }
      visual.root.position.set(obj.x, 0, obj.z);
      if (obj.rotation !== undefined) visual.root.rotation.y = obj.rotation;
      visual.root.visible = obj.active;
    }

    for (const [id, visual] of this.worldObjVisuals.entries()) {
      if (!objIds.has(id)) {
        this.fxRoot.remove(visual.root);
        visual.dispose();
        this.worldObjVisuals.delete(id);
      }
    }

    for (const r of snapshot.ripples) this.spawnSoundRipple(r);
  }

  private updatePooledStreetLampLights(px: number, pz: number, nowMs: number): void {
    if (nowMs - this.lastLampPoolUpdateMs < 140) return;
    this.lastLampPoolUpdateMs = nowMs;

    const candidates: Array<{ x: number; z: number; d2: number; skill: boolean }> = [];
    for (const l of this.latestLampList) {
      const dx = l.x - px;
      const dz = l.z - pz;
      candidates.push({ x: l.x, z: l.z, d2: dx * dx + dz * dz, skill: true });
    }
    for (const a of this.districtMap.streetLampAnchors) {
      const dx = a.x - px;
      const dz = a.z - pz;
      candidates.push({ x: a.x, z: a.z, d2: dx * dx + dz * dz, skill: false });
    }
    candidates.sort((a, b) => a.d2 - b.d2);

    for (let i = 0; i < LAMP_POOL_SIZE; i++) {
      const pl = this.pooledLampLights[i];
      const c = candidates[i];
      if (!c || c.d2 > 42 * 42) {
        pl.visible = false;
      } else {
        pl.visible = true;
        pl.position.set(c.x + 0.5, c.skill ? 4.2 : 4.8, c.z);
        pl.intensity = c.skill ? 34.0 : 22.0;
        pl.distance = c.skill ? 24.0 : 20.0;
        pl.color.setHex(c.skill ? 0xffe094 : 0xffc66e);
      }
    }
  }

  public renderFrame(): void {
    if (this.disposed) return;
    const nowMs = performance.now();
    const dt = Math.max(0.001, Math.min(0.1, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;
    this.elapsedSec += dt;

    const lerpAlpha = 1 - Math.exp(-14 * dt);

    // 1. Interpolate remote player avatars
    for (const av of this.playerVisuals.values()) {
      const prevX = av.currentX;
      const prevZ = av.currentZ;
      av.currentX += (av.targetX - av.currentX) * lerpAlpha;
      av.currentZ += (av.targetZ - av.currentZ) * lerpAlpha;
      const moveSpeed = Math.hypot(av.currentX - prevX, av.currentZ - prevZ) / dt;
      av.currentYaw += normalizeAngleDelta(av.currentYaw, av.targetYaw) * lerpAlpha;
      av.currentPitch += (av.targetPitch - av.currentPitch) * lerpAlpha;
      av.root.position.set(av.currentX, 0, av.currentZ);
      av.root.rotation.y = av.currentYaw;
      av.flashlightPivot.rotation.x = av.currentPitch;

      if (av.root.userData.isGhostVisual) {
        av.modelHolder.position.y = 0.08 + Math.sin(this.elapsedSec * 3.4 + av.currentX) * 0.075;
        av.modelHolder.rotation.z = Math.sin(this.elapsedSec * 2.1 + av.currentZ) * 0.05;
      } else if (moveSpeed > 0.25) {
        av.modelHolder.position.y = Math.abs(Math.sin(this.elapsedSec * 11.5)) * 0.08;
        av.modelHolder.rotation.z = Math.sin(this.elapsedSec * 11.5) * 0.04;
      } else {
        av.modelHolder.position.y *= 0.85;
        av.modelHolder.rotation.z *= 0.85;
      }
    }

    // 2. Interpolate AI Lin Suqiu ghosts
    for (const g of this.aiGhostVisuals.values()) {
      g.currentX += (g.targetX - g.currentX) * lerpAlpha;
      g.currentZ += (g.targetZ - g.currentZ) * lerpAlpha;
      g.currentYaw += normalizeAngleDelta(g.currentYaw, g.targetYaw) * lerpAlpha;
      const hover = 0.08 + Math.sin(this.elapsedSec * 3.1 + g.currentX) * 0.09;
      g.root.position.set(g.currentX, hover, g.currentZ);
      g.root.rotation.y = g.currentYaw;
      g.modelHolder.rotation.z = Math.sin(this.elapsedSec * 2.4 + g.currentZ) * 0.06;
    }

    // 3. Animate seal rings & expanding sound ripples
    for (const visual of this.sealVisuals.values()) {
      visual.ringMat.uniforms.uTime.value = this.elapsedSec;
      visual.outerRing.rotation.z += dt * 0.45;
    }
    for (const visual of this.worldObjVisuals.values()) {
      if (visual.kind === 'talisman_ward' && visual.accentMesh) {
        visual.accentMesh.rotation.z -= dt * 0.8;
      } else if (visual.kind === 'red_mist' && visual.accentMesh) {
        visual.accentMesh.rotation.z += dt * 0.25;
      }
    }
    for (let i = this.activeRipples.length - 1; i >= 0; i--) {
      const rp = this.activeRipples[i];
      const age = this.elapsedSec - rp.createdAt;
      if (age >= 1.15) {
        this.fxRoot.remove(rp.mesh);
        rp.mesh.geometry.dispose();
        rp.mat.dispose();
        this.activeRipples.splice(i, 1);
      } else {
        const p = age / 1.15;
        const s = 1 + p * rp.maxRadius;
        rp.mesh.scale.set(s, s, 1);
        rp.mat.opacity = (1 - p) * 0.72;
      }
    }

    // 4. Flickering streetlamp bulbs
    for (let i = 0; i < this.staticLampBulbs.length; i++) {
      const f = 0.88 + 0.12 * Math.sin(this.elapsedSec * 3.8 + i * 1.9);
      this.staticLampBulbs[i].color.setRGB(f, f * 0.89, f * 0.64);
    }

    // 5. Update pure first-person camera
    const self = this.localSelfState;
    const focusX = self ? self.x : 0;
    const focusZ = self ? self.z : 0;

    updateMpCamera(
      this.cameraState,
      {
        dt,
        targetX: focusX,
        targetZ: focusZ,
        targetYaw: this.localYaw,
        targetPitch: this.localPitch,
        moveSpeedRatio: this.localMoveSpeedRatio,
        sprinting: this.localSprinting,
      },
      this.cameraPose
    );

    this.camera.position.set(this.cameraPose.posX, this.cameraPose.posY, this.cameraPose.posZ);
    this.camera.lookAt(this.cameraPose.lookAtX, this.cameraPose.lookAtY, this.cameraPose.lookAtZ);
    if (Math.abs(this.camera.fov - this.cameraPose.fov) > 0.05) {
      this.camera.fov = this.cameraPose.fov;
      this.camera.updateProjectionMatrix();
    }

    if (this.cameraPose.mode !== this.lastReportedCameraMode) {
      this.lastReportedCameraMode = this.cameraPose.mode;
      this.onCameraModeChange?.(this.cameraPose.mode);
    }

    // 6. Keep night sky dome & rain centered around player
    this.skyRig.update(this.elapsedSec, this.cameraPose.posX, this.cameraPose.posZ, this.cameraPose.posY);

    const rPos = this.rainPositions;
    for (let i = 0; i < rPos.length; i += 3) {
      rPos[i] -= dt * 1.4;
      rPos[i + 1] -= dt * 12.0;
      rPos[i + 2] += dt * 0.9;
      if (rPos[i + 1] < 0) {
        rPos[i] = focusX + (Math.random() - 0.5) * 34;
        rPos[i + 1] = 12.5 + Math.random() * 2;
        rPos[i + 2] = focusZ + (Math.random() - 0.5) * 34;
      }
    }
    this.rainGeo.attributes.position.needsUpdate = true;

    // 7. Re-bind pooled streetlamp PointLights
    this.updatePooledStreetLampLights(focusX, focusZ, nowMs);

    // 8. Drive supernatural vision states (Red Mist blind / Yin-Yang Eye / Ghost Night Vision)
    let targetMist = self && (self.blindedSec ?? 0) > 0 ? 0.92 : 0;
    if (self && targetMist < 0.9) {
      for (const m of this.latestRedMists) {
        const d = Math.hypot(self.x - m.x, self.z - m.z);
        if (d < m.radius) {
          targetMist = Math.max(targetMist, 0.72 * (1 - d / m.radius) + 0.25);
        }
      }
    }
    const targetGhostVis = self?.role === 'ghost' ? 1 : 0;
    const targetYinYang = this.activeYinyangEye ? 1 : 0;
    const vBlend = 1 - Math.exp(-7.5 * dt);
    this.smoothMistBlind += (targetMist - this.smoothMistBlind) * vBlend;
    this.smoothGhostVision += (targetGhostVis - this.smoothGhostVision) * vBlend;
    this.smoothYinYang += (targetYinYang - this.smoothYinYang) * vBlend;

    // Flashlight visibility & intensity
    const flashOn = this.localFlashlightOn && self?.role !== 'ghost';
    this.fpSpotLight.visible = flashOn;
    this.fpSpotLight.intensity = flashOn ? 28.0 * (1 - this.smoothMistBlind * 0.62) : 0;
    this.fpVolBeamMesh.visible = false;

    if (this.fpArms) {
      const loco =
        this.localMoveSpeedRatio > 0.12
          ? this.localSprinting
            ? 'run'
            : 'walk'
          : 'idle';
      this.fpArms.setLocomotion(loco);
      this.fpArms.update(dt, flashOn ? 1 : 0, this.flashColor, flashOn);
    }

    // Dynamic ambient + fog blend
    this.hemiLight.intensity = 2.2 + this.smoothGhostVision * 0.9 + this.smoothYinYang * 0.45;
    this.moonDirLight.intensity = 1.65 + this.smoothGhostVision * 0.45;

    this.fog.color.copy(BASE_FOG_COLOR);
    if (this.smoothYinYang > 0.01) this.fog.color.lerp(YINYANG_FOG_COLOR, this.smoothYinYang * 0.75);
    if (this.smoothGhostVision > 0.01) this.fog.color.lerp(GHOST_FOG_COLOR, this.smoothGhostVision * 0.75);
    if (this.smoothMistBlind > 0.01) this.fog.color.lerp(MIST_FOG_COLOR, this.smoothMistBlind * 0.85);
    this.fog.density = BASE_FOG_DENSITY + this.smoothMistBlind * 0.072 - this.smoothGhostVision * 0.008;

    // 9. Update 540p VHS analog horror shader uniforms & in-shader supernatural tint
    const dread =
      self?.role === 'ghost'
        ? 0.45
        : this.smoothMistBlind * 0.75 + this.smoothYinYang * 0.25 + 0.12;
    const retro = computeVhsRetroUniforms({
      width: this.pixelWidth,
      height: this.pixelHeight,
      tension: dread,
      triggerIntensity: this.smoothMistBlind * 0.42,
      ghostGazeIntensity: 0,
      overloadRatio: 0,
    });
    const u = this.filmPass.uniforms;
    u.uTime.value = this.elapsedSec;
    u.uVhsTracking.value = retro.vhsTracking;
    u.uColorLevels.value = retro.colorLevels;
    u.uDitherStrength.value = retro.ditherStrength;
    u.uScanlineStrength.value = retro.scanlineStrength;
    u.uCrtCurvature.value = retro.crtCurvature;

    if (this.smoothYinYang > 0.02) {
      u.uHallucMix.value = this.smoothYinYang * 0.45;
      (u.uHallucTint.value as THREE.Color).setHex(0x164e63);
      u.uHallucTintAmount.value = 0.55;
      u.uHallucContrast.value = 1.15;
    } else if (this.smoothGhostVision > 0.02) {
      u.uHallucMix.value = this.smoothGhostVision * 0.42;
      (u.uHallucTint.value as THREE.Color).setHex(0x5c071c);
      u.uHallucTintAmount.value = 0.52;
      u.uHallucContrast.value = 1.12;
    } else if (this.smoothMistBlind > 0.02) {
      u.uHallucMix.value = this.smoothMistBlind * 0.48;
      (u.uHallucTint.value as THREE.Color).setHex(0x6b0b14);
      u.uHallucTintAmount.value = 0.55;
      u.uHallucContrast.value = 1.18;
    } else {
      u.uHallucMix.value = 0;
    }

    this.composer.render();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.tier2Timer !== null) {
      clearTimeout(this.tier2Timer);
      this.tier2Timer = null;
    }

    for (const av of this.playerVisuals.values()) av.dispose();
    this.playerVisuals.clear();
    for (const g of this.aiGhostVisuals.values()) g.dispose();
    this.aiGhostVisuals.clear();
    for (const s of this.sealVisuals.values()) s.dispose();
    this.sealVisuals.clear();
    for (const w of this.worldObjVisuals.values()) w.dispose();
    this.worldObjVisuals.clear();
    for (const rp of this.activeRipples) {
      rp.mesh.geometry.dispose();
      rp.mat.dispose();
    }
    this.activeRipples.length = 0;

    this.clearGroupSafely(this.staticRoot);
    this.clearGroupSafely(this.dynamicRoot);
    this.clearGroupSafely(this.fxRoot);

    this.fpVolBeamMesh.geometry.dispose();
    this.fpVolBeamMat.dispose();
    this.fpArms?.dispose();
    this.fpArms = null;
    this.skyRig.dispose();

    this.rainGeo.dispose();
    this.rainMat.dispose();
    this.sharedBrickTex.dispose();
    this.sharedWallTex.dispose();
    this.sharedRoofTex.dispose();
    this.sharedGroundTex.dispose();
    this.sharedRoadTex.dispose();
    this.sharedAmberGlowTex.dispose();
    this.sharedBaguaTex.dispose();

    for (const tex of this.chenMoVariantTextures) tex?.dispose();
    this.chenMoVariantTextures = [];

    this.propTemplates?.dispose();
    this.propTemplates = null;

    if (this.chenMoTemplate) {
      const gs = new Set<THREE.BufferGeometry>();
      const ms = new Set<THREE.Material>();
      this.chenMoTemplate.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          if (o.geometry) gs.add(o.geometry);
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m && ms.add(m));
        }
      });
      gs.forEach((g) => g.dispose());
      ms.forEach((m) => m.dispose());
      this.chenMoTemplate = null;
    }
    if (this.linSuqiuTemplate) {
      const gs = new Set<THREE.BufferGeometry>();
      const ms = new Set<THREE.Material>();
      this.linSuqiuTemplate.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          if (o.geometry) gs.add(o.geometry);
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m && ms.add(m));
        }
      });
      gs.forEach((g) => g.dispose());
      ms.forEach((m) => m.dispose());
      this.linSuqiuTemplate = null;
    }

    this.composer.dispose();
    this.renderer.dispose();
  }
}
