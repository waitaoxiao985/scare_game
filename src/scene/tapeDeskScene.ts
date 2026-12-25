/**
 * @module tapeDeskScene
 * Buckshot-Roulette-style coarse-pixel 3D darkroom desk hub (Reality Desk Hub).
 *
 * Renders at 960x540 crisp pixel-retro resolution (NearestFilter canvas + CSS `.pixel-retro-canvas` +
 * full-screen 4x4 Bayer ordered dithering & 16-level color quantization pass; text/label textures use
 * mipmapped minFilter + anisotropy=4 to prevent broken CJK strokes while wood/walls keep NearestFilter) with:
 * - Walk-in -> sit-down -> desk-lamp click-ON intro sequence (`entering_room`, 2.4s, acceleratable)
 * - Seated POV breathing sway + Buckshot-Roulette head-parallax camera feel
 * - High-contrast warm vintage desk lamp pool casting bold Bayer-dithered shadow edges
 * - Brushed-black 1999 VHS VCR deck with motorized hinged flap & LED indicators
 * - 14-inch CRT monitor with live NearestFilter snow / EJECT / REWIND / PLAY OSD
 * - 7 physical VHS cassettes + hollow kraft sleeves (01·1F ~ 07·7F) + "已通关 · 封存托盘"
 * - Raycast hover slide-out/glow, smooth keyframe ritual animations, CRT dolly-in, and full dispose().
 */
import * as THREE from 'three';

import {
  ENTERING_ROOM_LAMP_ON_RATIO,
  TAPE_CATALOG,
  TAPE_DESK_ANIMATION_MS,
  formatTapeCode,
  getTapeMeta,
  isTapeDeskTargetAccepted,
  isTapeDeskTargetMatch,
  type CrtDisplayMode,
  type TapeDeskClickTarget,
  type TapeDeskState,
  type TapeMetadata,
  type TapeSlotSnapshot,
} from '../utils/tapeDeskEngine';

export interface TapeDeskSceneCallbacks {
  onClickTarget: (target: TapeDeskClickTarget) => void;
  onAnimationComplete: (completedStep: TapeDeskState['step']) => void;
  onRewrapPhaseWrap?: () => void;
  onLampSwitchOn?: () => void;
}

export interface TapeDeskSceneController {
  syncState: (state: TapeDeskState) => void;
  accelerateEntry: () => void;
  dispose: () => void;
}

interface DeskSlotLayout {
  floor: number;
  x: number;
  z: number;
  rotY: number;
}

interface TapeRig {
  floor: number;
  meta: TapeMetadata;
  slotLayout: DeskSlotLayout;
  sleeveGroup: THREE.Group;
  sleeveHighlight: THREE.Mesh;
  sleeveSealOverlay: THREE.Mesh;
  cassetteGroup: THREE.Group;
  cassetteHighlight: THREE.Mesh;
  cassetteSealOverlay: THREE.Mesh;
  leftReel: THREE.Mesh;
  rightReel: THREE.Mesh;
}

interface ActiveAnimation {
  step:
    | 'entering_room'
    | 'animating_eject'
    | 'animating_store'
    | 'animating_rewrap'
    | 'animating_insert'
    | 'zoom_into_tv';
  floor: number | null;
  startMs: number;
  durationMs: number;
  startPos: THREE.Vector3;
  startQuat: THREE.Quaternion;
  wrapCueFired: boolean;
  lampCueFired: boolean;
  clearedStackIndex: number;
}

const DESK_PIXEL_TARGET_HEIGHT = 540;
const DESK_COLOR_LEVELS = 16.0;
const DESK_DITHER_STRENGTH = 0.78;

function computeDeskPixelSize(cssW: number, cssH: number): { width: number; height: number } {
  const safeW = Math.max(1, cssW);
  const safeH = Math.max(1, cssH);
  const aspect = Math.max(0.6, Math.min(2.6, safeW / safeH));
  const height = Math.max(450, Math.min(560, DESK_PIXEL_TARGET_HEIGHT));
  const width = Math.max(640, Math.min(1024, Math.round(height * aspect)));
  return { width, height };
}

function configurePixelTexture<T extends THREE.Texture>(tex: T): T {
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.anisotropy = 1;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Preserves sharp CJK strokes & high-contrast typography on VHS labels, kraft sleeves,
 * tray nameplate, VCR front fascia, and CRT screen while still keeping pixelated magFilter.
 */
function configureCrispLabelTexture<T extends THREE.Texture>(tex: T): T {
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.userData = { ...(tex.userData || {}), __preserveTextReadability: true };
  tex.needsUpdate = true;
  return tex;
}

const DESK_SLOT_LAYOUTS: readonly DeskSlotLayout[] = [
  // Front-center spotlight slot under warm desk lamp: 00 · 序章 (locked 1:1 with opening_cinema_1999.webm Act 4)
  { floor: 0, x: -0.04, z: 0.25, rotY: -0.04 },
  // Back foreground row: 1F - 4F
  { floor: 1, x: -0.46, z: -0.05, rotY: 0.04 },
  { floor: 2, x: -0.25, z: -0.06, rotY: -0.03 },
  { floor: 3, x: -0.04, z: -0.05, rotY: 0.02 },
  { floor: 4, x: 0.17, z: -0.04, rotY: -0.03 },
  // Middle foreground row: 5F - 7F
  { floor: 5, x: -0.36, z: 0.105, rotY: 0.03 },
  { floor: 6, x: -0.15, z: 0.115, rotY: -0.02 },
  { floor: 7, x: 0.06, z: 0.105, rotY: 0.03 },
];

const VCR_POS = new THREE.Vector3(0.02, 0.0, -0.34);
const VCR_SEATED_POS = new THREE.Vector3(0.02 - 0.05, 0.055, -0.34 + 0.082);
const VCR_JAMMED_POS = new THREE.Vector3(0.02 - 0.05, 0.055, -0.34 + 0.126);
const VCR_FRONT_ALIGN_POS = new THREE.Vector3(0.02 - 0.05, 0.06, -0.34 + 0.22);
const HAND_HOLD_POS = new THREE.Vector3(-0.02, 0.22, 0.16);
const CLEARED_TRAY_POS = new THREE.Vector3(0.49, 0.0, 0.07);

// Walk-in -> Stand-behind-chair -> Seated POV -> CRT Dolly-In
const CAM_WALK_START_POS = new THREE.Vector3(0.04, 0.96, 1.82);
const CAM_WALK_START_LOOK = new THREE.Vector3(0.0, 0.19, -0.22);
const CAM_STAND_CHAIR_POS = new THREE.Vector3(0.0, 0.99, 1.19);
const CAM_STAND_CHAIR_LOOK = new THREE.Vector3(0.0, 0.16, -0.15);
const CAM_REST_POS = new THREE.Vector3(0.0, 0.76, 1.04);
const CAM_REST_LOOK = new THREE.Vector3(0.0, 0.12, -0.1);
const CRT_SCREEN_CENTER = new THREE.Vector3(0.02, 0.285, -0.205);
const CAM_ZOOM_END_POS = new THREE.Vector3(0.02, 0.285, -0.05);

function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function easeOutBack(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  const c1 = 1.45;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
}

/** Buckshot Roulette coarse-pixel 4x4 Bayer dithering + 12-level color quantization pass. */
const BUCKSHOT_DESK_POST_SHADER = {
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uColorLevels;
    uniform float uDitherStrength;
    uniform float uLampFlash;
    varying vec2 vUv;

    float bayer2(vec2 a) {
      a = floor(a);
      return fract(a.x * 0.5 + a.y * a.y * 0.75);
    }

    float bayer4x4(vec2 pixelCoord) {
      vec2 p = floor(pixelCoord);
      return bayer2(p * 0.5) * 0.25 + bayer2(p) - 0.46875;
    }

    vec3 acesFilm(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    void main() {
      vec2 pixelCoord = floor(vUv * uResolution);
      vec2 snappedUv = (pixelCoord + 0.5) / uResolution;
      vec3 linearCol = texture2D(tDiffuse, snappedUv).rgb;

      // ACES Filmic tone mapping + sRGB encoding from linear WebGLRenderTarget
      vec3 col = pow(acesFilm(linearCol * 1.18), vec3(1.0 / 2.2));

      // Buckshot Roulette gritty darkroom contrast: crush deep shadows, punch tungsten pools
      col = max(vec3(0.0), (col - 0.015) * 1.1);
      col += vec3(0.09, 0.065, 0.025) * uLampFlash;

      // Peripheral darkroom vignette (no VHS bezel — preserves reality vs tape contrast)
      vec2 centered = snappedUv * 2.0 - 1.0;
      float vig = 1.0 - dot(centered, centered) * 0.34;
      col *= clamp(vig, 0.2, 1.0);

      // Ordered 4x4 Bayer checkerboard dithering + 12-level color quantization
      float bayer = bayer4x4(pixelCoord);
      float levels = max(4.0, uColorLevels);
      vec3 dithered = col + (bayer * uDitherStrength) / levels;
      col = floor(clamp(dithered, 0.0, 1.0) * levels + 0.5) / levels;

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

function createWoodDeskTexture(): THREE.CanvasTexture {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  ctx.fillStyle = '#332216';
  ctx.fillRect(0, 0, size, size);

  const plankCount = 7;
  const plankH = size / plankCount;
  let seed = 4041999;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let p = 0; p < plankCount; p++) {
    const y0 = p * plankH;
    const toneShift = (rand() - 0.5) * 18;
    ctx.fillStyle = `rgb(${Math.round(54 + toneShift)}, ${Math.round(36 + toneShift * 0.7)}, ${Math.round(23 + toneShift * 0.5)})`;
    ctx.fillRect(0, y0, size, plankH);

    for (let i = 0; i < 110; i++) {
      const y = y0 + rand() * plankH;
      const alpha = 0.06 + rand() * 0.13;
      const dark = rand() > 0.35;
      ctx.strokeStyle = dark ? `rgba(12, 7, 3, ${alpha})` : `rgba(116, 80, 48, ${alpha * 0.75})`;
      ctx.lineWidth = 1.0 + rand() * 2.0;
      ctx.beginPath();
      ctx.moveTo(0, y);
      const midY = y + (rand() - 0.5) * 10;
      ctx.bezierCurveTo(size * 0.33, midY, size * 0.66, y - (midY - y) * 0.6, size, y + (rand() - 0.5) * 6);
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(8, 5, 2, 0.65)';
    ctx.fillRect(0, y0, size, 2.5);
  }

  for (let i = 0; i < 45; i++) {
    const x1 = rand() * size;
    const y1 = rand() * size;
    const len = 12 + rand() * 55;
    const ang = (rand() - 0.5) * 0.6;
    ctx.strokeStyle = `rgba(136, 98, 62, ${0.08 + rand() * 0.09})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 + Math.cos(ang) * len, y1 + Math.sin(ang) * len);
    ctx.stroke();
  }

  // Cup ring stain near right-back
  ctx.strokeStyle = 'rgba(20, 12, 6, 0.34)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(size * 0.81, size * 0.28, 20, 0, Math.PI * 2);
  ctx.stroke();

  const grad = ctx.createRadialGradient(size * 0.45, size * 0.5, size * 0.14, size * 0.5, size * 0.5, size * 0.68);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(5,3,2,0.58)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return configurePixelTexture(map);
}

function createVcrFrontTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0, '#202328');
  bg.addColorStop(0.5, '#15171b');
  bg.addColorStop(1, '#0e1013');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 256);

  ctx.fillStyle = '#32363f';
  ctx.fillRect(0, 18, 1024, 4);
  ctx.fillStyle = '#08090b';
  ctx.fillRect(0, 22, 1024, 4);

  ctx.fillStyle = '#cfd6df';
  ctx.font = 'bold 26px "IBM Plex Mono", monospace';
  ctx.fillText('VHS HQ · HI-FI', 36, 62);

  ctx.fillStyle = '#929aa4';
  ctx.font = 'bold 19px "IBM Plex Mono", monospace';
  ctx.fillText('NV-404A  1999 ARCHIVE DECK', 36, 228);

  // Cassette slot bezel graphic aligned with 3D slotMouth
  ctx.strokeStyle = '#484e58';
  ctx.lineWidth = 4;
  ctx.strokeRect(184, 65, 428, 90);
  ctx.fillStyle = '#060708';
  ctx.fillRect(188, 69, 420, 82);

  ctx.fillStyle = '#a4acb6';
  ctx.font = 'bold 20px "IBM Plex Mono", monospace';
  ctx.fillText('VIDEO CASSETTE', 298, 118);

  // Right-side green VFD counter window
  ctx.fillStyle = '#05110b';
  ctx.fillRect(672, 56, 308, 88);
  ctx.strokeStyle = '#323f39';
  ctx.lineWidth = 3;
  ctx.strokeRect(672, 56, 308, 88);

  ctx.fillStyle = '#58f6ae';
  ctx.font = 'bold 36px "IBM Plex Mono", monospace';
  ctx.fillText('CH-04 00:05', 694, 112);

  const buttons = ['EJECT', 'REW', 'PLAY', 'STOP'];
  buttons.forEach((lbl, idx) => {
    const bx = 672 + idx * 78;
    ctx.fillStyle = '#252930';
    ctx.fillRect(bx, 168, 70, 40);
    ctx.strokeStyle = '#4c5360';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, 168, 70, 40);
    ctx.fillStyle = '#c2cad4';
    ctx.font = 'bold 15px "IBM Plex Mono", monospace';
    ctx.fillText(lbl, bx + 9, 194);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return configureCrispLabelTexture(tex);
}

function createKraftSleeveTexture(meta: TapeMetadata): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 320;
  const ctx = canvas.getContext('2d')!;
  const isPrologueTape = meta.floor === 0;

  const g = ctx.createLinearGradient(0, 0, 512, 320);
  if (isPrologueTape) {
    // Dusty weathered archive kraft paper for 老周 11.24 失联实录
    g.addColorStop(0, '#a88357');
    g.addColorStop(0.55, '#8f6b41');
    g.addColorStop(1, '#6f4e2d');
  } else {
    g.addColorStop(0, '#c09c6c');
    g.addColorStop(0.55, '#aa8554');
    g.addColorStop(1, '#8c683d');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 320);

  let s = (meta.floor + 1) * 7919 + 31337;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const grainCount = isPrologueTape ? 520 : 360;
  for (let i = 0; i < grainCount; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(55,34,16,0.11)' : 'rgba(244,222,184,0.09)';
    ctx.fillRect(rand() * 512, rand() * 320, 3 + rand() * 9, 2 + rand() * 3);
  }
  if (isPrologueTape) {
    // Subtle gray dust film along top edge
    const dustGrad = ctx.createLinearGradient(0, 0, 0, 120);
    dustGrad.addColorStop(0, 'rgba(218, 212, 198, 0.16)');
    dustGrad.addColorStop(1, 'rgba(218, 212, 198, 0)');
    ctx.fillStyle = dustGrad;
    ctx.fillRect(0, 0, 512, 120);
  }

  ctx.strokeStyle = isPrologueTape ? 'rgba(92, 24, 20, 0.85)' : 'rgba(38, 22, 10, 0.72)';
  ctx.lineWidth = 6;
  ctx.strokeRect(14, 14, 484, 292);

  // Colored archive band at top
  ctx.fillStyle = meta.accentHex;
  ctx.globalAlpha = isPrologueTape ? 0.62 : 0.42;
  ctx.fillRect(20, 20, 472, 46);
  ctx.globalAlpha = 1;

  ctx.fillStyle = isPrologueTape ? '#f8ede0' : '#1b1108';
  ctx.font = 'bold 24px "Microsoft YaHei", "SimHei", "Noto Serif SC", sans-serif';
  ctx.fillText(
    isPrologueTape ? '城南供电所 · 老周失联留档' : '城南供电所 · 幸福里四号楼',
    32,
    52
  );

  // Bright high-contrast ivory paper label card so text reads effortlessly from seated POV
  ctx.fillStyle = isPrologueTape ? '#f4e8cd' : '#f7efd8';
  ctx.fillRect(24, 76, 464, 196);
  ctx.strokeStyle = isPrologueTape ? '#6a231e' : '#2b1e12';
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 76, 464, 196);

  // Left color-code bar on label card
  ctx.fillStyle = meta.accentHex;
  ctx.fillRect(26, 78, isPrologueTape ? 22 : 18, 192);

  // Clean horizontal divider between tape number and Chinese title
  ctx.strokeStyle = isPrologueTape ? 'rgba(150, 42, 34, 0.4)' : 'rgba(52, 68, 88, 0.34)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(56, 178);
  ctx.lineTo(474, 178);
  ctx.stroke();

  // Extra-large bold tape code `00 · 序章` / `01 · 1F`..`07 · 7F`
  ctx.fillStyle = isPrologueTape ? '#6c1712' : '#0c0907';
  ctx.font = '900 72px "IBM Plex Mono", "Microsoft YaHei", "Consolas", monospace';
  ctx.fillText(meta.code, 58, 154, 408);

  // Enlarged bold Chinese title (dynamically fitted for longer prologue subtitle)
  ctx.fillStyle = '#17100a';
  const sleeveTitlePx = meta.labelTitle.length > 8 ? 38 : 46;
  ctx.font = `bold ${sleeveTitlePx}px "Microsoft YaHei", "SimHei", "Noto Serif SC", sans-serif`;
  ctx.fillText(meta.labelTitle, 58, 240, 408);

  // Crimson corner tag for TAPE-00
  if (isPrologueTape) {
    ctx.save();
    ctx.translate(422, 114);
    ctx.rotate(0.14);
    ctx.strokeStyle = 'rgba(196, 42, 34, 0.9)';
    ctx.lineWidth = 3.5;
    ctx.strokeRect(-42, -18, 84, 34);
    ctx.fillStyle = 'rgba(196, 42, 34, 0.92)';
    ctx.font = 'bold 20px "Microsoft YaHei", "SimHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('序章', 0, 1);
    ctx.restore();
  }

  ctx.fillStyle = '#24170c';
  ctx.font = 'bold 20px "IBM Plex Mono", monospace';
  ctx.fillText(`${meta.archiveStamp}   VHS E-180`, 30, 298);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return configureCrispLabelTexture(tex);
}

function createCassetteTopLabelTexture(meta: TapeMetadata): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  const isPrologueTape = meta.floor === 0;

  ctx.fillStyle = isPrologueTape ? '#f3e5c7' : '#f8f0da';
  ctx.fillRect(0, 0, 512, 192);

  ctx.fillStyle = meta.accentHex;
  ctx.fillRect(0, 0, isPrologueTape ? 32 : 26, 192);

  ctx.strokeStyle = isPrologueTape ? 'rgba(164, 44, 36, 0.42)' : 'rgba(54, 72, 96, 0.35)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(42, 102);
  ctx.lineTo(494, 102);
  ctx.stroke();

  ctx.fillStyle = isPrologueTape ? '#6e1812' : '#0c0907';
  ctx.font = '900 70px "IBM Plex Mono", "Microsoft YaHei", "Consolas", monospace';
  ctx.fillText(meta.code, 44, 82, 444);

  ctx.fillStyle = '#17100a';
  const cassetteTitlePx = meta.labelTitle.length > 8 ? 36 : 46;
  ctx.font = `bold ${cassetteTitlePx}px "Microsoft YaHei", "SimHei", "Noto Serif SC", sans-serif`;
  ctx.fillText(meta.labelTitle, 44, 160, 444);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return configureCrispLabelTexture(tex);
}

function createRedSealStampTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 128);

  ctx.save();
  ctx.translate(128, 64);
  ctx.rotate(-0.14);

  ctx.strokeStyle = 'rgba(202, 36, 28, 0.96)';
  ctx.lineWidth = 7;
  ctx.strokeRect(-104, -40, 208, 80);

  ctx.fillStyle = 'rgba(202, 36, 28, 0.96)';
  ctx.font = 'bold 40px "Microsoft YaHei", "SimHei", "Noto Serif SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('已阅封存', 0, 2);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return configureCrispLabelTexture(tex);
}

function createClearedTrayPlateTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#14221a';
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = '#d4ae6a';
  ctx.lineWidth = 7;
  ctx.strokeRect(8, 8, 496, 144);

  ctx.fillStyle = '#faf0d2';
  ctx.font = 'bold 50px "Microsoft YaHei", "SimHei", "Noto Serif SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('已通关 · 封存托盘', 256, 84);

  ctx.fillStyle = '#b4c6b2';
  ctx.font = 'bold 24px "IBM Plex Mono", monospace';
  ctx.fillText('CLEARED ARCHIVE', 256, 130);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return configureCrispLabelTexture(tex);
}

function createDustParticleTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 16;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(255, 224, 162, 0.85)';
  ctx.fillRect(5, 5, 6, 6);
  return configurePixelTexture(new THREE.CanvasTexture(canvas));
}

/** Live CRT screen renderer reusing a single offscreen canvas + ImageData (zero per-frame GC). */
class CrtScreenRenderer {
  public readonly texture: THREE.CanvasTexture;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly imgData: ImageData;
  private readonly w = 256;
  private readonly h = 192;
  private rng = 991127;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.w;
    this.canvas.height = this.h;
    this.ctx = this.canvas.getContext('2d')!;
    this.imgData = this.ctx.createImageData(this.w, this.h);
    this.texture = configureCrispLabelTexture(new THREE.CanvasTexture(this.canvas));
    this.texture.colorSpace = THREE.SRGBColorSpace;
  }

  private nextRand(): number {
    this.rng = (this.rng * 1664525 + 1013904223) >>> 0;
    return this.rng >>> 24;
  }

  public render(
    mode: CrtDisplayMode,
    tapeFloor: number | null,
    deathLabel: string | null,
    timeSec: number,
    zoomProgress: number,
    dimStandby: boolean
  ): void {
    const data = this.imgData.data;
    const w = this.w;
    const h = this.h;

    const isFault = mode === 'fault_jam';
    const isPlay = mode === 'play' || mode === 'zoom_enter';
    const isRew = mode === 'rewind';

    const dimScale = dimStandby ? 0.42 : 1.0;
    const baseR = (isFault ? 42 : isPlay ? 16 : 18) * dimScale;
    const baseG = (isFault ? 12 : isPlay ? 32 : 22) * dimScale;
    const baseB = (isFault ? 12 : isPlay ? 48 : 28) * dimScale;
    const snowAmp = (isFault ? 95 : isPlay ? 44 + zoomProgress * 80 : isRew ? 76 : 54) * dimScale;
    const rollBandY = Math.floor(((timeSec * (isRew ? 190 : 38)) % h + h) % h);

    for (let y = 0; y < h; y++) {
      const scanDim = y % 2 === 0 ? 1.0 : 0.72;
      const bandDist = Math.abs(y - rollBandY);
      const tearBoost = bandDist < (isRew ? 14 : 6) ? (isRew ? 52 : 28) * dimScale : 0;
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const n = (this.nextRand() / 255) * snowAmp + tearBoost;
        data[idx] = Math.min(255, (baseR + n * (isFault ? 1.35 : 0.92)) * scanDim);
        data[idx + 1] = Math.min(255, (baseG + n * (isFault ? 0.5 : 1.0)) * scanDim);
        data[idx + 2] = Math.min(255, (baseB + n * (isFault ? 0.5 : 1.08)) * scanDim);
        data[idx + 3] = 255;
      }
    }

    this.ctx.putImageData(this.imgData, 0, 0);

    const vg = this.ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.22, w * 0.5, h * 0.5, w * 0.66);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.64)');
    this.ctx.fillStyle = vg;
    this.ctx.fillRect(0, 0, w, h);

    if (dimStandby) {
      this.ctx.fillStyle = 'rgba(130, 180, 152, 0.45)';
      this.ctx.font = 'bold 17px "IBM Plex Mono", monospace';
      this.ctx.fillText('VIDEO-1', 16, 32);
      this.texture.needsUpdate = true;
      return;
    }

    const tapeCode = tapeFloor !== null ? formatTapeCode(tapeFloor) : 'NO TAPE';
    const meta = tapeFloor !== null ? getTapeMeta(tapeFloor) : null;
    const blinkOn = Math.floor(timeSec * 2.6) % 2 === 0;

    this.ctx.textAlign = 'left';
    if (mode === 'static_standby') {
      this.ctx.fillStyle = 'rgba(186, 236, 208, 0.92)';
      this.ctx.font = 'bold 19px "IBM Plex Mono", monospace';
      this.ctx.fillText('VIDEO-1  SP', 16, 32);
      if (blinkOn) {
        this.ctx.fillStyle = 'rgba(218, 240, 228, 0.82)';
        this.ctx.font = 'bold 16px "IBM Plex Mono", monospace';
        this.ctx.fillText('WAIT TAPE...', 16, 174);
      }
    } else if (mode === 'fault_jam') {
      this.ctx.fillStyle = blinkOn ? '#ff5248' : '#a8221c';
      this.ctx.font = 'bold 21px "IBM Plex Mono", monospace';
      this.ctx.fillText('ERR // JAM', 16, 34);
      this.ctx.fillStyle = '#f8d8d0';
      this.ctx.font = 'bold 17px "IBM Plex Mono", monospace';
      this.ctx.fillText(tapeCode, 16, 64);
      if (deathLabel) {
        this.ctx.fillStyle = 'rgba(255, 202, 188, 0.95)';
        this.ctx.font = 'bold 15px "Microsoft YaHei", "SimHei", sans-serif';
        this.ctx.fillText(deathLabel.slice(0, 14), 16, 144);
      }
      this.ctx.fillStyle = '#ffbcb0';
      this.ctx.font = 'bold 15px "IBM Plex Mono", monospace';
      this.ctx.fillText('PRESS EJECT', 16, 174);
    } else if (mode === 'eject') {
      this.ctx.fillStyle = '#f8de90';
      this.ctx.font = 'bold 22px "IBM Plex Mono", monospace';
      this.ctx.fillText('EJECT ⏏', 16, 38);
      this.ctx.fillStyle = 'rgba(248, 232, 194, 0.92)';
      this.ctx.font = 'bold 17px "IBM Plex Mono", monospace';
      this.ctx.fillText(tapeCode, 16, 68);
    } else if (mode === 'rewind') {
      this.ctx.fillStyle = '#f8d67e';
      this.ctx.font = 'bold 22px "IBM Plex Mono", monospace';
      this.ctx.fillText('◀◀ REWIND', 16, 38);
      this.ctx.fillStyle = 'rgba(240, 244, 232, 0.92)';
      this.ctx.font = 'bold 17px "IBM Plex Mono", monospace';
      this.ctx.fillText(`${tapeCode} 00:00`, 16, 68);
    } else {
      this.ctx.fillStyle = '#7effb6';
      this.ctx.font = 'bold 24px "IBM Plex Mono", monospace';
      this.ctx.fillText('PLAY ▶', 16, 38);
      this.ctx.fillStyle = '#e0faec';
      this.ctx.font = 'bold 18px "IBM Plex Mono", monospace';
      this.ctx.fillText(tapeCode, 16, 66);
      if (meta) {
        this.ctx.fillStyle = 'rgba(232, 248, 238, 0.96)';
        this.ctx.font = 'bold 18px "Microsoft YaHei", "SimHei", sans-serif';
        this.ctx.fillText(`${meta.code} ${meta.labelTitle}`, 16, 146, 224);
      }
      this.ctx.fillStyle = 'rgba(186, 240, 208, 0.92)';
      this.ctx.font = 'bold 15px "IBM Plex Mono", monospace';
      const dateStamp = meta ? meta.archiveStamp.slice(0, 10) : '1999-11-27';
      this.ctx.fillText(`${dateStamp} SP`, 16, 174);

      if (mode === 'zoom_enter' && zoomProgress > 0.65) {
        const flash = (zoomProgress - 0.65) / 0.35;
        this.ctx.fillStyle = `rgba(218, 242, 226, ${Math.min(0.84, flash * 0.84)})`;
        this.ctx.fillRect(0, 0, w, h);
      }
    }

    this.texture.needsUpdate = true;
  }

  public dispose(): void {
    this.texture.dispose();
  }
}

export function mountTapeDeskScene(
  container: HTMLElement,
  initialState: TapeDeskState,
  callbacks: TapeDeskSceneCallbacks
): TapeDeskSceneController {
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const animScale = prefersReducedMotion ? 0.38 : 1.0;

  // 1. Crisp 960x540 pixel-retro WebGLRenderer (`setPixelRatio(1)` + `.pixel-retro-canvas`)
  const cssW = container.clientWidth || window.innerWidth;
  const cssH = Math.max(1, container.clientHeight || window.innerHeight);
  let pixelBuf = computeDeskPixelSize(cssW, cssH);

  const renderer = new THREE.WebGLRenderer({
    antialias: false,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(1);
  renderer.setSize(pixelBuf.width, pixelBuf.height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.16;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const canvas = renderer.domElement;
  canvas.classList.add('pixel-retro-canvas');
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.imageRendering = 'pixelated';
  canvas.style.touchAction = 'none';
  container.appendChild(canvas);

  // Offscreen linear HDR render target + full-screen 4x4 Bayer + 16-level color quantization pass
  const renderTarget = new THREE.WebGLRenderTarget(pixelBuf.width, pixelBuf.height, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    generateMipmaps: false,
    type: renderer.capabilities.isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType,
    depthBuffer: true,
    stencilBuffer: false,
  });

  const postScene = new THREE.Scene();
  const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const postUniforms = {
    tDiffuse: { value: renderTarget.texture },
    uResolution: { value: new THREE.Vector2(pixelBuf.width, pixelBuf.height) },
    uColorLevels: { value: DESK_COLOR_LEVELS },
    uDitherStrength: { value: DESK_DITHER_STRENGTH },
    uLampFlash: { value: 0.0 },
  };
  const postMat = new THREE.ShaderMaterial({
    uniforms: postUniforms,
    vertexShader: BUCKSHOT_DESK_POST_SHADER.vertexShader,
    fragmentShader: BUCKSHOT_DESK_POST_SHADER.fragmentShader,
    depthTest: false,
    depthWrite: false,
  });
  const postQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat);
  postScene.add(postQuad);

  // 2. Scene & Camera
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x030305);
  scene.fog = new THREE.FogExp2(0x030305, 0.44);

  const camera = new THREE.PerspectiveCamera(38, cssW / cssH, 0.02, 18);
  if (initialState.step === 'entering_room') {
    camera.position.copy(CAM_WALK_START_POS);
    camera.lookAt(CAM_WALK_START_LOOK);
  } else {
    camera.position.copy(CAM_REST_POS);
    camera.lookAt(CAM_REST_LOOK);
  }

  // 3. Darkroom High-Contrast Lighting — dramatic Buckshot Roulette lamp cone
  const hemiLight = new THREE.HemisphereLight(0x232836, 0x120c07, initialState.lampOn ? 0.3 : 0.07);
  scene.add(hemiLight);

  const lampSpot = new THREE.SpotLight(0xffc978, initialState.lampOn ? 5.2 : 0, 4.4, 0.98, 0.78, 1.42);
  lampSpot.position.set(-0.44, 0.395, -0.13);
  lampSpot.target.position.set(-0.02, 0.02, 0.04);
  lampSpot.castShadow = true;
  lampSpot.shadow.mapSize.set(1024, 1024);
  lampSpot.shadow.bias = -0.0005;
  lampSpot.shadow.normalBias = 0.015;
  lampSpot.shadow.camera.near = 0.1;
  lampSpot.shadow.camera.far = 3.2;
  scene.add(lampSpot);
  scene.add(lampSpot.target);

  const lampBounce = new THREE.PointLight(0xffba60, initialState.lampOn ? 1.0 : 0, 1.85, 1.75);
  lampBounce.position.set(-0.45, 0.35, -0.11);
  scene.add(lampBounce);

  const lampShadeRim = new THREE.PointLight(0xffd088, initialState.lampOn ? 0.58 : 0, 0.9, 1.9);
  lampShadeRim.position.set(-0.34, 0.54, 0.1);
  scene.add(lampShadeRim);

  const crtLight = new THREE.PointLight(0x7ca3b8, initialState.lampOn ? 0.42 : 0.14, 1.8, 1.8);
  crtLight.position.set(0.02, 0.3, -0.06);
  scene.add(crtLight);

  // 4. Darkroom Back Wall & Worn Wooden Desk (matte gritty PBR, zero glossy reflections)
  const backWallMat = new THREE.MeshStandardMaterial({
    color: 0x0e0f12,
    roughness: 0.96,
    metalness: 0.0,
  });
  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 3.2), backWallMat);
  backWall.position.set(0, 1.0, -0.95);
  backWall.receiveShadow = true;
  scene.add(backWall);

  const woodMap = createWoodDeskTexture();
  const deskMat = new THREE.MeshStandardMaterial({
    map: woodMap,
    roughness: 0.92,
    metalness: 0.0,
  });
  const deskTop = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.055, 1.24), deskMat);
  deskTop.position.set(0, -0.0275, 0.02);
  deskTop.receiveShadow = true;
  scene.add(deskTop);

  // Small atmospheric desk props
  const inkTin = new THREE.Mesh(
    new THREE.CylinderGeometry(0.036, 0.038, 0.018, 16),
    new THREE.MeshStandardMaterial({ color: 0x6b221e, roughness: 0.82, metalness: 0.15 })
  );
  inkTin.position.set(0.56, 0.009, -0.18);
  inkTin.castShadow = true;
  inkTin.receiveShadow = true;
  scene.add(inkTin);

  const pencil = new THREE.Mesh(
    new THREE.CylinderGeometry(0.004, 0.004, 0.16, 6),
    new THREE.MeshStandardMaterial({ color: 0xc89a3d, roughness: 0.85, metalness: 0.0 })
  );
  pencil.rotation.z = Math.PI / 2;
  pencil.rotation.y = 0.28;
  pencil.position.set(-0.56, 0.004, 0.22);
  pencil.castShadow = true;
  scene.add(pencil);

  // 5. Top-Left Vintage Desk Lamp (watertight brass arm + green enamel dome + warm glowing lining)
  const lampGroup = new THREE.Group();
  lampGroup.position.set(-0.58, 0, -0.24);
  scene.add(lampGroup);

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0x876c42,
    roughness: 0.72,
    metalness: 0.28,
  });
  const enamelOuterMat = new THREE.MeshStandardMaterial({
    color: 0x26523b,
    emissive: 0x162d1e,
    emissiveIntensity: initialState.lampOn ? 0.44 : 0.04,
    roughness: 0.78,
    metalness: 0.08,
    side: THREE.FrontSide,
  });
  const enamelInnerMat = new THREE.MeshStandardMaterial({
    color: 0xffe4b3,
    emissive: 0xffb95c,
    emissiveIntensity: initialState.lampOn ? 1.4 : 0.0,
    roughness: 0.82,
    metalness: 0.0,
    side: THREE.BackSide,
  });
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff0c8,
    emissive: 0xffc86e,
    emissiveIntensity: initialState.lampOn ? 3.2 : 0.0,
    roughness: 0.5,
  });

  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.088, 0.026, 20), brassMat);
  lampBase.position.y = 0.013;
  lampBase.castShadow = true;
  lampBase.receiveShadow = true;
  lampGroup.add(lampBase);

  const stemBasePt = new THREE.Vector3(0, 0.022, 0);
  const elbowPt = new THREE.Vector3(-0.022, 0.285, -0.012);
  const headSocketPt = new THREE.Vector3(0.095, 0.435, 0.068);
  const upAxis = new THREE.Vector3(0, 1, 0);

  const lowerVec = elbowPt.clone().sub(stemBasePt);
  const lowerStem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.009, 0.011, lowerVec.length(), 10),
    brassMat
  );
  lowerStem.position.copy(stemBasePt).add(elbowPt).multiplyScalar(0.5);
  lowerStem.quaternion.setFromUnitVectors(upAxis, lowerVec.clone().normalize());
  lowerStem.castShadow = true;
  lampGroup.add(lowerStem);

  const elbowJoint = new THREE.Mesh(new THREE.SphereGeometry(0.0155, 10, 8), brassMat);
  elbowJoint.position.copy(elbowPt);
  lampGroup.add(elbowJoint);

  const upperVec = headSocketPt.clone().sub(elbowPt);
  const upperStem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0085, 0.0095, upperVec.length(), 10),
    brassMat
  );
  upperStem.position.copy(elbowPt).add(headSocketPt).multiplyScalar(0.5);
  upperStem.quaternion.setFromUnitVectors(upAxis, upperVec.clone().normalize());
  upperStem.castShadow = true;
  lampGroup.add(upperStem);

  const swivelJoint = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), brassMat);
  swivelJoint.position.copy(headSocketPt);
  lampGroup.add(swivelJoint);

  const lampHead = new THREE.Group();
  lampHead.position.set(0.118, 0.415, 0.086);
  lampHead.rotation.set(0.4, 0.24, -0.62);
  lampGroup.add(lampHead);

  const lampCap = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.034, 0.042, 14), brassMat);
  lampCap.position.y = 0.068;
  lampHead.add(lampCap);

  const lampShadeOuter = new THREE.Mesh(new THREE.ConeGeometry(0.112, 0.132, 20, 1, true), enamelOuterMat);
  lampHead.add(lampShadeOuter);

  const lampShadeInner = new THREE.Mesh(new THREE.ConeGeometry(0.109, 0.129, 20, 1, true), enamelInnerMat);
  lampHead.add(lampShadeInner);

  const shadeBrassRim = new THREE.Mesh(new THREE.TorusGeometry(0.111, 0.004, 8, 24), brassMat);
  shadeBrassRim.rotation.x = Math.PI / 2;
  shadeBrassRim.position.y = -0.065;
  lampHead.add(shadeBrassRim);

  const lampBulb = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 10), bulbMat);
  lampBulb.position.y = -0.036;
  lampHead.add(lampBulb);

  // Subtle floating dust pixels inside the lamp cone
  const dustCount = 34;
  const dustPositions = new Float32Array(dustCount * 3);
  const dustBaseY = new Float32Array(dustCount);
  const dustPhase = new Float32Array(dustCount);
  for (let i = 0; i < dustCount; i++) {
    const t = i / dustCount;
    dustPositions[i * 3] = -0.58 + (Math.sin(i * 12.7) * 0.5 + 0.5) * 0.88;
    const y = 0.05 + t * 0.42;
    dustPositions[i * 3 + 1] = y;
    dustBaseY[i] = y;
    dustPositions[i * 3 + 2] = -0.24 + (Math.cos(i * 7.3) * 0.5 + 0.5) * 0.54;
    dustPhase[i] = i * 1.37;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  const dustMat = new THREE.PointsMaterial({
    map: createDustParticleTexture(),
    size: 0.014,
    transparent: true,
    opacity: initialState.lampOn ? 0.36 : 0.0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  scene.add(dustPoints);

  // 6. 1999 Black VCR Deck
  const vcrGroup = new THREE.Group();
  vcrGroup.position.copy(VCR_POS);
  scene.add(vcrGroup);

  const vcrBodyMat = new THREE.MeshStandardMaterial({
    color: 0x17191d,
    roughness: 0.84,
    metalness: 0.18,
  });
  const vcrFrontMat = new THREE.MeshStandardMaterial({
    map: createVcrFrontTexture(),
    roughness: 0.82,
    metalness: 0.14,
  });
  const vcrMaterials = [vcrBodyMat, vcrBodyMat, vcrBodyMat, vcrBodyMat, vcrFrontMat, vcrBodyMat];
  const vcrChassis = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.096, 0.28), vcrMaterials);
  vcrChassis.position.y = 0.048;
  vcrChassis.castShadow = true;
  vcrChassis.receiveShadow = true;
  vcrGroup.add(vcrChassis);

  const slotMouth = new THREE.Mesh(
    new THREE.BoxGeometry(0.185, 0.032, 0.012),
    new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.95 })
  );
  slotMouth.position.set(-0.05, 0.055, 0.138);
  vcrGroup.add(slotMouth);

  const flapPivot = new THREE.Group();
  flapPivot.position.set(-0.05, 0.071, 0.141);
  vcrGroup.add(flapPivot);

  const slotFlap = new THREE.Mesh(
    new THREE.BoxGeometry(0.182, 0.029, 0.005),
    new THREE.MeshStandardMaterial({ color: 0x22252b, roughness: 0.78, metalness: 0.2 })
  );
  slotFlap.position.set(0, -0.0145, 0);
  flapPivot.add(slotFlap);

  const playLedMat = new THREE.MeshStandardMaterial({
    color: 0x1c3d28,
    emissive: 0x2ce878,
    emissiveIntensity: 0.25,
    roughness: 0.4,
  });
  const playLed = new THREE.Mesh(new THREE.SphereGeometry(0.006, 8, 8), playLedMat);
  playLed.position.set(0.082, 0.072, 0.142);
  vcrGroup.add(playLed);

  const faultLedMat = new THREE.MeshStandardMaterial({
    color: 0x3b1212,
    emissive: 0xff2824,
    emissiveIntensity: 0.05,
    roughness: 0.4,
  });
  const faultLed = new THREE.Mesh(new THREE.SphereGeometry(0.0065, 8, 8), faultLedMat);
  faultLed.position.set(0.104, 0.072, 0.142);
  vcrGroup.add(faultLed);

  const vcrSlotHighlightMat = new THREE.MeshBasicMaterial({
    color: 0xf4c36a,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const vcrSlotFrame = new THREE.Group();
  vcrSlotFrame.position.set(-0.05, 0.055, 0.146);
  const frameBarH = new THREE.BoxGeometry(0.208, 0.005, 0.002);
  const frameBarV = new THREE.BoxGeometry(0.005, 0.044, 0.002);
  const topBar = new THREE.Mesh(frameBarH, vcrSlotHighlightMat);
  topBar.position.y = 0.022;
  const botBar = new THREE.Mesh(frameBarH, vcrSlotHighlightMat);
  botBar.position.y = -0.022;
  const leftBar = new THREE.Mesh(frameBarV, vcrSlotHighlightMat);
  leftBar.position.x = -0.102;
  const rightBar = new THREE.Mesh(frameBarV, vcrSlotHighlightMat);
  rightBar.position.x = 0.102;
  vcrSlotFrame.add(topBar, botBar, leftBar, rightBar);
  vcrGroup.add(vcrSlotFrame);

  const interactiveMeshes: THREE.Object3D[] = [];
  const vcrHitbox = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.11, 0.3),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  vcrHitbox.position.set(0, 0.05, 0.01);
  vcrHitbox.userData.clickTarget = { kind: 'vcr_slot' } satisfies TapeDeskClickTarget;
  vcrGroup.add(vcrHitbox);
  interactiveMeshes.push(vcrHitbox);

  // 7. 14-inch Vintage CRT Television stacked on top of the VCR
  const crtGroup = new THREE.Group();
  crtGroup.position.set(0.02, 0.096, -0.37);
  scene.add(crtGroup);

  const crtPlasticMat = new THREE.MeshStandardMaterial({
    color: 0x202327,
    roughness: 0.86,
    metalness: 0.08,
  });
  const crtDarkBezelMat = new THREE.MeshStandardMaterial({
    color: 0x111316,
    roughness: 0.84,
    metalness: 0.08,
  });

  const crtFrontHousing = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.345, 0.22), crtPlasticMat);
  crtFrontHousing.position.set(0, 0.1725, 0.04);
  crtFrontHousing.castShadow = true;
  crtFrontHousing.receiveShadow = true;
  crtGroup.add(crtFrontHousing);

  const crtRearBox = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.24, 0.16), crtPlasticMat);
  crtRearBox.position.set(0, 0.165, -0.12);
  crtRearBox.castShadow = true;
  crtGroup.add(crtRearBox);

  const crtBezel = new THREE.Mesh(new THREE.BoxGeometry(0.365, 0.27, 0.018), crtDarkBezelMat);
  crtBezel.position.set(0, 0.19, 0.148);
  crtGroup.add(crtBezel);

  // Self-emissive matte CRT screen (zero white specular glare dot!)
  const crtRenderer = new CrtScreenRenderer();
  const crtScreenMat = new THREE.MeshStandardMaterial({
    color: 0x050608,
    emissiveMap: crtRenderer.texture,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.98,
    roughness: 0.96,
    metalness: 0.0,
  });
  const crtScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.335, 0.246), crtScreenMat);
  crtScreen.position.set(0, 0.19, 0.16);
  crtGroup.add(crtScreen);

  // Glowing red CRT standby dot (distinct focal beacon in the pitch-black walk-in!)
  const crtLed = new THREE.Mesh(
    new THREE.SphereGeometry(0.0055, 8, 8),
    new THREE.MeshStandardMaterial({ color: 0x3b1210, emissive: 0xff3b2f, emissiveIntensity: 2.2 })
  );
  crtLed.position.set(0.165, 0.032, 0.152);
  crtGroup.add(crtLed);

  for (let k = 0; k < 3; k++) {
    const knob = new THREE.Mesh(
      new THREE.CylinderGeometry(0.007, 0.007, 0.008, 8),
      new THREE.MeshStandardMaterial({ color: 0x353940, roughness: 0.82, metalness: 0.18 })
    );
    knob.rotation.x = Math.PI / 2;
    knob.position.set(-0.15 + k * 0.025, 0.032, 0.152);
    crtGroup.add(knob);
  }

  // 8. Right-Side "已通关 · 封存托盘" Cleared Archive Tray
  const trayGroup = new THREE.Group();
  trayGroup.position.copy(CLEARED_TRAY_POS);
  trayGroup.rotation.y = -0.09;
  scene.add(trayGroup);

  const trayWoodMat = new THREE.MeshStandardMaterial({
    color: 0x2a1b12,
    roughness: 0.88,
    metalness: 0.0,
  });
  const trayFeltMat = new THREE.MeshStandardMaterial({
    color: 0x162920,
    roughness: 0.96,
    metalness: 0.0,
  });

  const trayBase = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.014, 0.34), trayWoodMat);
  trayBase.position.y = 0.007;
  trayBase.castShadow = true;
  trayBase.receiveShadow = true;
  trayGroup.add(trayBase);

  const trayFelt = new THREE.Mesh(new THREE.BoxGeometry(0.214, 0.004, 0.312), trayFeltMat);
  trayFelt.position.y = 0.015;
  trayFelt.receiveShadow = true;
  trayGroup.add(trayFelt);

  const rimLR = new THREE.BoxGeometry(0.012, 0.024, 0.34);
  const rimFB = new THREE.BoxGeometry(0.24, 0.024, 0.012);
  const rimL = new THREE.Mesh(rimLR, trayWoodMat);
  rimL.position.set(-0.114, 0.016, 0);
  const rimR = new THREE.Mesh(rimLR, trayWoodMat);
  rimR.position.set(0.114, 0.016, 0);
  const rimB = new THREE.Mesh(rimFB, trayWoodMat);
  rimB.position.set(0, 0.016, -0.164);
  const rimF = new THREE.Mesh(rimFB, trayWoodMat);
  rimF.position.set(0, 0.016, 0.164);
  trayGroup.add(rimL, rimR, rimB, rimF);

  const trayPlate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.19, 0.058),
    new THREE.MeshStandardMaterial({ map: createClearedTrayPlateTexture(), roughness: 0.85, metalness: 0.0 })
  );
  trayPlate.rotation.x = -Math.PI / 2;
  trayPlate.position.set(0, 0.0185, 0.12);
  trayGroup.add(trayPlate);

  const trayHighlightMat = new THREE.MeshBasicMaterial({
    color: 0xe8bc6b,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const trayHighlight = new THREE.Mesh(new THREE.PlaneGeometry(0.262, 0.362), trayHighlightMat);
  trayHighlight.rotation.x = -Math.PI / 2;
  trayHighlight.position.y = 0.003;
  trayGroup.add(trayHighlight);

  const trayHitbox = new THREE.Mesh(
    new THREE.BoxGeometry(0.26, 0.14, 0.36),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  trayHitbox.position.y = 0.06;
  trayHitbox.userData.clickTarget = { kind: 'cleared_tray' } satisfies TapeDeskClickTarget;
  trayGroup.add(trayHitbox);
  interactiveMeshes.push(trayHitbox);

  // 9. Build 7 Physical VHS Cassettes + Hollow Kraft Sleeves (1F - 7F)
  const sealTex = createRedSealStampTexture();
  const sealMatBase = new THREE.MeshBasicMaterial({
    map: sealTex,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
  });
  const vhsShellMat = new THREE.MeshStandardMaterial({
    color: 0x16181c,
    roughness: 0.84,
    metalness: 0.08,
  });
  const vhsGuardMat = new THREE.MeshStandardMaterial({
    color: 0x262930,
    roughness: 0.78,
    metalness: 0.16,
  });
  const reelMat = new THREE.MeshStandardMaterial({
    color: 0xdcd6c6,
    roughness: 0.82,
    metalness: 0.0,
  });
  const windowMat = new THREE.MeshStandardMaterial({
    color: 0x0b0c0e,
    roughness: 0.78,
    metalness: 0.05,
    transparent: true,
    opacity: 0.48,
  });
  const sleeveSideMat = new THREE.MeshStandardMaterial({
    color: 0x8f6d43,
    roughness: 0.94,
    metalness: 0.0,
  });
  const sleeveInnerMat = new THREE.MeshStandardMaterial({
    color: 0x3b2a19,
    roughness: 0.96,
    metalness: 0.0,
  });

  const tapeRigs: TapeRig[] = [];
  const tapeRigByFloor = new Map<number, TapeRig>();

  function getSlotSnap(state: TapeDeskState, floor: number): TapeSlotSnapshot | undefined {
    return state.slots.find((s) => s.floor === floor);
  }

  for (let i = 0; i < TAPE_CATALOG.length; i++) {
    const meta = TAPE_CATALOG[i];
    const layout =
      DESK_SLOT_LAYOUTS.find((item) => item.floor === meta.floor) ?? DESK_SLOT_LAYOUTS[i];

    const sleeveGroup = new THREE.Group();
    sleeveGroup.position.set(layout.x, 0, layout.z);
    sleeveGroup.rotation.y = layout.rotY;
    scene.add(sleeveGroup);

    const sleeveTex = createKraftSleeveTexture(meta);
    const sleeveTopMat = new THREE.MeshStandardMaterial({
      map: sleeveTex,
      roughness: 0.92,
      metalness: 0.0,
    });

    const sleeveTop = new THREE.Mesh(new THREE.BoxGeometry(0.168, 0.0025, 0.104), sleeveTopMat);
    sleeveTop.position.y = 0.0255;
    sleeveTop.castShadow = true;
    sleeveTop.receiveShadow = true;
    sleeveGroup.add(sleeveTop);

    const sleeveBottom = new THREE.Mesh(new THREE.BoxGeometry(0.168, 0.0025, 0.104), [
      sleeveSideMat,
      sleeveSideMat,
      sleeveInnerMat,
      sleeveSideMat,
      sleeveSideMat,
      sleeveSideMat,
    ]);
    sleeveBottom.position.y = 0.00125;
    sleeveBottom.receiveShadow = true;
    sleeveGroup.add(sleeveBottom);

    const sleeveBackWall = new THREE.Mesh(new THREE.BoxGeometry(0.168, 0.024, 0.0028), sleeveSideMat);
    sleeveBackWall.position.set(0, 0.013, -0.0506);
    sleeveGroup.add(sleeveBackWall);

    const sleeveFrontWall = new THREE.Mesh(new THREE.BoxGeometry(0.168, 0.024, 0.0028), sleeveSideMat);
    sleeveFrontWall.position.set(0, 0.013, 0.0506);
    sleeveGroup.add(sleeveFrontWall);

    const sleeveLeftSpine = new THREE.Mesh(new THREE.BoxGeometry(0.0028, 0.024, 0.104), sleeveSideMat);
    sleeveLeftSpine.position.set(-0.0826, 0.013, 0);
    sleeveGroup.add(sleeveLeftSpine);

    const sleeveHighlight = new THREE.Mesh(
      new THREE.PlaneGeometry(0.192, 0.126),
      new THREE.MeshBasicMaterial({
        color: 0xf4c468,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    sleeveHighlight.rotation.x = -Math.PI / 2;
    sleeveHighlight.position.y = 0.002;
    sleeveGroup.add(sleeveHighlight);

    const sleeveSealOverlay = new THREE.Mesh(new THREE.PlaneGeometry(0.092, 0.046), sealMatBase.clone());
    sleeveSealOverlay.rotation.x = -Math.PI / 2;
    sleeveSealOverlay.position.set(0.026, 0.0274, 0.012);
    sleeveSealOverlay.visible = false;
    sleeveGroup.add(sleeveSealOverlay);

    const sleeveHitbox = new THREE.Mesh(
      new THREE.BoxGeometry(0.186, 0.044, 0.118),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    sleeveHitbox.position.set(0.006, 0.022, 0);
    sleeveHitbox.userData.slotFloor = meta.floor;
    sleeveHitbox.userData.isSleeveHitbox = true;
    sleeveGroup.add(sleeveHitbox);
    interactiveMeshes.push(sleeveHitbox);

    // Physical Black VHS Cassette
    const cassetteGroup = new THREE.Group();
    scene.add(cassetteGroup);

    const shell = new THREE.Mesh(new THREE.BoxGeometry(0.162, 0.02, 0.096), vhsShellMat);
    shell.castShadow = true;
    shell.receiveShadow = true;
    cassetteGroup.add(shell);

    const guardLip = new THREE.Mesh(new THREE.BoxGeometry(0.162, 0.018, 0.008), vhsGuardMat);
    guardLip.position.set(0, 0, -0.046);
    cassetteGroup.add(guardLip);

    // Dual white spinning tape reels cleanly in the rear half (zero overlap with front label!)
    const reelGeo = new THREE.CylinderGeometry(0.0135, 0.0135, 0.005, 12);
    const leftReel = new THREE.Mesh(reelGeo, reelMat);
    leftReel.position.set(-0.043, 0.0085, -0.019);
    const rightReel = new THREE.Mesh(reelGeo, reelMat);
    rightReel.position.set(0.043, 0.0085, -0.019);
    const spokeGeo = new THREE.BoxGeometry(0.022, 0.006, 0.003);
    const spokeMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.9 });
    leftReel.add(new THREE.Mesh(spokeGeo, spokeMat));
    rightReel.add(new THREE.Mesh(spokeGeo, spokeMat));
    cassetteGroup.add(leftReel, rightReel);

    const winLeft = new THREE.Mesh(new THREE.PlaneGeometry(0.031, 0.031), windowMat);
    winLeft.rotation.x = -Math.PI / 2;
    winLeft.position.set(-0.043, 0.0112, -0.019);
    const winRight = new THREE.Mesh(new THREE.PlaneGeometry(0.031, 0.031), windowMat);
    winRight.rotation.x = -Math.PI / 2;
    winRight.position.set(0.043, 0.0112, -0.019);
    cassetteGroup.add(winLeft, winRight);

    // Wide handwritten VHS front sticker label cleanly below the reel windows
    const topLabel = new THREE.Mesh(
      new THREE.PlaneGeometry(0.132, 0.042),
      new THREE.MeshStandardMaterial({
        map: createCassetteTopLabelTexture(meta),
        roughness: 0.88,
        metalness: 0.0,
      })
    );
    topLabel.rotation.x = -Math.PI / 2;
    topLabel.position.set(0, 0.0108, 0.021);
    cassetteGroup.add(topLabel);

    const cassetteSealOverlay = new THREE.Mesh(new THREE.PlaneGeometry(0.072, 0.036), sealMatBase.clone());
    cassetteSealOverlay.rotation.x = -Math.PI / 2;
    cassetteSealOverlay.position.set(0.036, 0.0118, 0.021);
    cassetteSealOverlay.visible = false;
    cassetteGroup.add(cassetteSealOverlay);

    const cassetteHighlight = new THREE.Mesh(
      new THREE.PlaneGeometry(0.184, 0.116),
      new THREE.MeshBasicMaterial({
        color: 0xf7c96d,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    cassetteHighlight.rotation.x = -Math.PI / 2;
    cassetteHighlight.position.y = -0.008;
    cassetteGroup.add(cassetteHighlight);

    const cassetteHitbox = new THREE.Mesh(
      new THREE.BoxGeometry(0.172, 0.036, 0.106),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    cassetteHitbox.userData.slotFloor = meta.floor;
    cassetteHitbox.userData.isCassetteHitbox = true;
    cassetteGroup.add(cassetteHitbox);
    interactiveMeshes.push(cassetteHitbox);

    const rig: TapeRig = {
      floor: meta.floor,
      meta,
      slotLayout: layout,
      sleeveGroup,
      sleeveHighlight,
      sleeveSealOverlay,
      cassetteGroup,
      cassetteHighlight,
      cassetteSealOverlay,
      leftReel,
      rightReel,
    };
    tapeRigs.push(rig);
    tapeRigByFloor.set(meta.floor, rig);
  }

  // Helper pose calculators
  const tmpEuler = new THREE.Euler();
  const tmpQuat = new THREE.Quaternion();
  const tmpPos = new THREE.Vector3();

  function getSleeveCassetteRestPose(rig: TapeRig, outPos: THREE.Vector3, outQuat: THREE.Quaternion): void {
    const cos = Math.cos(rig.slotLayout.rotY);
    const sin = Math.sin(rig.slotLayout.rotY);
    const poke = 0.014;
    outPos.set(rig.slotLayout.x + poke * cos, 0.0135, rig.slotLayout.z - poke * sin);
    tmpEuler.set(0, rig.slotLayout.rotY, 0);
    outQuat.setFromEuler(tmpEuler);
  }

  function getSleeveDrawOutPose(rig: TapeRig, outPos: THREE.Vector3, outQuat: THREE.Quaternion): void {
    const cos = Math.cos(rig.slotLayout.rotY);
    const sin = Math.sin(rig.slotLayout.rotY);
    const pull = 0.165;
    outPos.set(rig.slotLayout.x + pull * cos, 0.032, rig.slotLayout.z - pull * sin);
    tmpEuler.set(0, rig.slotLayout.rotY, 0);
    outQuat.setFromEuler(tmpEuler);
  }

  function getClearedStackPose(stackIdx: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion): void {
    const rotOffset = (stackIdx % 2 === 0 ? 1 : -1) * 0.045 - 0.09;
    outPos.set(
      CLEARED_TRAY_POS.x + ((stackIdx % 3) - 1) * 0.006,
      0.028 + stackIdx * 0.0225,
      CLEARED_TRAY_POS.z - 0.025 + ((stackIdx % 2) * 0.008 - 0.004)
    );
    tmpEuler.set(0, rotOffset, 0);
    outQuat.setFromEuler(tmpEuler);
  }

  function getHandHoldPose(outPos: THREE.Vector3, outQuat: THREE.Quaternion): void {
    outPos.copy(HAND_HOLD_POS);
    tmpEuler.set(0.36, 0.06, -0.05);
    outQuat.setFromEuler(tmpEuler);
  }

  function getVcrPose(jammed: boolean, outPos: THREE.Vector3, outQuat: THREE.Quaternion): void {
    outPos.copy(jammed ? VCR_JAMMED_POS : VCR_SEATED_POS);
    tmpEuler.set(0, 0, 0);
    outQuat.setFromEuler(tmpEuler);
  }

  // State & animation tracking
  let currentState: TapeDeskState = initialState;
  let activeAnim: ActiveAnimation | null = null;
  let hoveredTarget: TapeDeskClickTarget | null = null;
  const pointerNdc = new THREE.Vector2(0, 0);
  let pointerInside = false;
  let smoothedParallaxX = 0;
  let smoothedParallaxY = 0;
  let lampSwitchTimestampMs = initialState.lampOn ? -9999 : 0;
  const raycaster = new THREE.Raycaster();

  function startAnimationForStep(state: TapeDeskState): void {
    if (
      state.step === 'entering_room' ||
      state.step === 'animating_eject' ||
      state.step === 'animating_store' ||
      state.step === 'animating_rewrap' ||
      state.step === 'animating_insert' ||
      state.step === 'zoom_into_tv'
    ) {
      const floor =
        state.step === 'entering_room'
          ? null
          : state.step === 'zoom_into_tv'
            ? state.targetFloor
            : state.inHandFloor ?? state.oldFloor ?? state.targetFloor;
      const rig = floor !== null ? tapeRigByFloor.get(floor) ?? null : null;

      activeAnim = {
        step: state.step,
        floor,
        startMs: performance.now(),
        durationMs: Math.max(220, Math.round(TAPE_DESK_ANIMATION_MS[state.step] * animScale)),
        startPos: rig ? rig.cassetteGroup.position.clone() : new THREE.Vector3(),
        startQuat: rig ? rig.cassetteGroup.quaternion.clone() : new THREE.Quaternion(),
        wrapCueFired: false,
        lampCueFired: false,
        clearedStackIndex: state.archivedClearedFloors.length,
      };
    } else {
      activeAnim = null;
    }
  }

  function resolveClickTargetFromObject(obj: THREE.Object3D): TapeDeskClickTarget | null {
    if (obj.userData.clickTarget) {
      return obj.userData.clickTarget as TapeDeskClickTarget;
    }
    const floor = obj.userData.slotFloor as number | undefined;
    if (typeof floor !== 'number') return null;

    const slotSnap = getSlotSnap(currentState, floor);
    if (!slotSnap) return null;

    if (
      obj.userData.isCassetteHitbox &&
      (slotSnap.status === 'in_vcr_fault' || slotSnap.status === 'in_vcr_played')
    ) {
      return { kind: 'vcr_slot' };
    }
    if (obj.userData.isCassetteHitbox && slotSnap.status === 'stored_cleared') {
      return { kind: 'cleared_tray' };
    }
    if (obj.userData.isSleeveHitbox && slotSnap.sleeveEmpty) {
      return { kind: 'kraft_sleeve', floor };
    }
    return { kind: 'tape', floor };
  }

  function snapStaticTapePoses(state: TapeDeskState): void {
    for (const rig of tapeRigs) {
      const snap = getSlotSnap(state, rig.floor);
      if (!snap) continue;
      rig.sleeveSealOverlay.visible = snap.sealed;
      rig.cassetteSealOverlay.visible = snap.sealed;

      if (activeAnim && activeAnim.floor === rig.floor) {
        continue;
      }

      if (snap.status === 'in_vcr_fault') {
        getVcrPose(true, rig.cassetteGroup.position, rig.cassetteGroup.quaternion);
        rig.cassetteGroup.visible = true;
      } else if (snap.status === 'in_vcr_played' || snap.status === 'in_vcr_playing') {
        getVcrPose(false, rig.cassetteGroup.position, rig.cassetteGroup.quaternion);
        rig.cassetteGroup.visible = true;
      } else if (snap.status === 'ejected_in_hand') {
        getHandHoldPose(rig.cassetteGroup.position, rig.cassetteGroup.quaternion);
        rig.cassetteGroup.visible = true;
      } else if (snap.status === 'stored_cleared') {
        const stackIdx = Math.max(0, state.archivedClearedFloors.indexOf(rig.floor));
        getClearedStackPose(stackIdx, rig.cassetteGroup.position, rig.cassetteGroup.quaternion);
        rig.cassetteGroup.visible = true;
      } else {
        getSleeveCassetteRestPose(rig, rig.cassetteGroup.position, rig.cassetteGroup.quaternion);
        rig.cassetteGroup.visible = true;
      }
    }
  }

  function syncState(nextState: TapeDeskState): void {
    const prevStep = currentState.step;
    currentState = nextState;

    if (nextState.step !== prevStep) {
      startAnimationForStep(nextState);
      if (nextState.step === 'entering_room') {
        lampSwitchTimestampMs = 0;
        camera.position.copy(CAM_WALK_START_POS);
        camera.lookAt(CAM_WALK_START_LOOK);
      } else if (nextState.lampOn && lampSwitchTimestampMs === 0) {
        lampSwitchTimestampMs = -9999;
      }
    }

    snapStaticTapePoses(nextState);
  }

  /** Accelerates the `entering_room` walk-in animation on click / Space / Enter without skipping the lamp-on click! */
  function accelerateEntry(): void {
    if (!activeAnim || activeAnim.step !== 'entering_room') return;
    const now = performance.now();
    const rawT = (now - activeAnim.startMs) / activeAnim.durationMs;
    if (rawT < ENTERING_ROOM_LAMP_ON_RATIO - 0.04) {
      // Jump straight to just before the lamp clicks ON (~120ms to sit + click ON + bloom)
      activeAnim.startMs = now - activeAnim.durationMs * (ENTERING_ROOM_LAMP_ON_RATIO - 0.03);
    } else {
      // Already past lamp click -> finish smoothly right away
      if (!activeAnim.lampCueFired) {
        activeAnim.lampCueFired = true;
        lampSwitchTimestampMs = now;
        callbacks.onLampSwitchOn?.();
      }
      activeAnim.startMs = now - activeAnim.durationMs;
    }
  }

  // Initial pose placement & entrance boot
  snapStaticTapePoses(currentState);
  startAnimationForStep(currentState);
  crtRenderer.render(
    currentState.crtMode,
    currentState.crtTapeFloor,
    currentState.deathLabel,
    0,
    0,
    !currentState.lampOn
  );

  // Pointer & Resize event listeners
  function updateHoverFromEvent(e: PointerEvent): void {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    pointerInside = true;

    if (currentState.step === 'entering_room') {
      hoveredTarget = null;
      canvas.style.cursor = 'pointer';
      return;
    }

    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(interactiveMeshes, false);
    let picked: TapeDeskClickTarget | null = null;
    for (const hit of hits) {
      const candidate = resolveClickTargetFromObject(hit.object);
      if (candidate) {
        if (isTapeDeskTargetMatch(currentState.expectedTarget, candidate)) {
          picked = candidate;
          break;
        }
        if (isTapeDeskTargetAccepted(currentState, candidate)) {
          picked = candidate;
          continue;
        }
        if (!picked) picked = candidate;
      }
    }
    hoveredTarget = picked;
    const isActionable =
      !currentState.isAnimating &&
      hoveredTarget !== null &&
      isTapeDeskTargetAccepted(currentState, hoveredTarget);
    canvas.style.cursor = isActionable ? 'pointer' : 'default';
  }

  function onPointerMove(e: PointerEvent): void {
    updateHoverFromEvent(e);
  }

  function onPointerLeave(): void {
    pointerInside = false;
    hoveredTarget = null;
    canvas.style.cursor = 'default';
  }

  function onPointerDown(e: PointerEvent): void {
    if (e.button !== 0) return;
    if (currentState.step === 'entering_room') {
      accelerateEntry();
      return;
    }
    updateHoverFromEvent(e);
    if (hoveredTarget) {
      callbacks.onClickTarget(hoveredTarget);
    }
  }

  function onResize(): void {
    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    pixelBuf = computeDeskPixelSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(1);
    renderer.setSize(pixelBuf.width, pixelBuf.height, false);
    renderTarget.setSize(pixelBuf.width, pixelBuf.height);
    postUniforms.uResolution.value.set(pixelBuf.width, pixelBuf.height);
  }

  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('resize', onResize);

  // Main render & animation loop
  let rafId = 0;
  let disposed = false;
  let lastCrtDrawMs = 0;
  const startClockMs = performance.now();
  const hoverLiftOffset = new Float32Array(TAPE_CATALOG.length);
  const goalPosA = new THREE.Vector3();
  const goalQuatA = new THREE.Quaternion();
  const goalPosB = new THREE.Vector3();
  const goalQuatB = new THREE.Quaternion();
  const lookTarget = new THREE.Vector3();

  function tick(nowMs: number): void {
    if (disposed) return;
    const elapsedSec = (nowMs - startClockMs) / 1000;

    // 1. Active animation progression (including `entering_room` walk-in -> sit -> lamp click)
    let flapOpenAmount =
      currentState.mode === 'death_retry' && currentState.step === 'eject_old' ? 0.62 : 0;
    let zoomProgress = 0;
    let entryCamDriven = false;
    let lampPower = currentState.lampOn ? 1.0 : 0.0;
    let lampFlashBoost = 0.0;

    if (activeAnim) {
      const rawT = Math.min(1, Math.max(0, (nowMs - activeAnim.startMs) / activeAnim.durationMs));
      const rig = activeAnim.floor !== null ? tapeRigByFloor.get(activeAnim.floor) ?? null : null;

      if (activeAnim.step === 'entering_room') {
        entryCamDriven = true;
        // 0.000 - 0.625 (0.0s - 1.5s): slow footsteps walking through pitch-black room toward desk
        // 0.625 - 0.875 (1.5s - 2.1s): lower into wooden chair facing desk & 7 tapes
        // 0.875 - 1.000 (2.1s - 2.4s): desk lamp clicks ON with warm surge!
        if (rawT < 0.625) {
          const walkU = easeInOutCubic(rawT / 0.625);
          const stepCycle = (rawT / 0.625) * Math.PI * 3.0;
          const bobY = Math.abs(Math.sin(stepCycle)) * (prefersReducedMotion ? 0.004 : 0.026);
          const swayX = Math.sin(stepCycle) * (prefersReducedMotion ? 0.003 : 0.018);
          camera.position.lerpVectors(CAM_WALK_START_POS, CAM_STAND_CHAIR_POS, walkU);
          camera.position.y += bobY;
          camera.position.x += swayX;
          lookTarget.lerpVectors(CAM_WALK_START_LOOK, CAM_STAND_CHAIR_LOOK, walkU);
          lookTarget.y += bobY * 0.35;
          camera.lookAt(lookTarget);
          camera.rotation.z += Math.sin(stepCycle) * (prefersReducedMotion ? 0 : 0.011);
          lampPower = 0.0;
        } else if (rawT < ENTERING_ROOM_LAMP_ON_RATIO) {
          const sitU = easeInOutCubic((rawT - 0.625) / (ENTERING_ROOM_LAMP_ON_RATIO - 0.625));
          const seatDip = Math.sin(sitU * Math.PI) * (prefersReducedMotion ? 0 : -0.014);
          camera.position.lerpVectors(CAM_STAND_CHAIR_POS, CAM_REST_POS, sitU);
          camera.position.y += seatDip;
          lookTarget.lerpVectors(CAM_STAND_CHAIR_LOOK, CAM_REST_LOOK, sitU);
          camera.lookAt(lookTarget);
          lampPower = 0.0;
        } else {
          if (!activeAnim.lampCueFired) {
            activeAnim.lampCueFired = true;
            lampSwitchTimestampMs = nowMs;
            callbacks.onLampSwitchOn?.();
          }
          const litU = Math.min(1, (rawT - ENTERING_ROOM_LAMP_ON_RATIO) / (1 - ENTERING_ROOM_LAMP_ON_RATIO));
          // Authentic tungsten bulb ignition surge (snaps bright -> settles)
          lampPower = litU < 0.35 ? 0.45 + (litU / 0.35) * 0.78 : 1.23 - ((litU - 0.35) / 0.65) * 0.23;
          lampFlashBoost = Math.max(0, 1.0 - litU * 1.45);
          camera.position.copy(CAM_REST_POS);
          camera.lookAt(CAM_REST_LOOK);
        }
      } else if (activeAnim.step === 'animating_eject' && rig) {
        flapOpenAmount = rawT < 0.72 ? Math.sin((rawT / 0.72) * Math.PI) : 0;
        if (rawT < 0.48) {
          const u = easeInOutCubic(rawT / 0.48);
          rig.cassetteGroup.position.lerpVectors(activeAnim.startPos, VCR_FRONT_ALIGN_POS, u);
          rig.cassetteGroup.quaternion.copy(activeAnim.startQuat);
        } else {
          const u = easeOutBack((rawT - 0.48) / 0.52);
          getHandHoldPose(goalPosA, goalQuatA);
          rig.cassetteGroup.position.lerpVectors(VCR_FRONT_ALIGN_POS, goalPosA, u);
          rig.cassetteGroup.position.y += Math.sin(((rawT - 0.48) / 0.52) * Math.PI) * 0.06;
          rig.cassetteGroup.quaternion.copy(activeAnim.startQuat).slerp(goalQuatA, Math.min(1, u));
        }
      } else if (activeAnim.step === 'animating_rewrap' && rig) {
        getSleeveDrawOutPose(rig, goalPosA, goalQuatA);
        getSleeveCassetteRestPose(rig, goalPosB, goalQuatB);
        if (rawT < 0.52) {
          const u = easeInOutCubic(rawT / 0.52);
          const hoverAbove = goalPosA.clone();
          hoverAbove.y += 0.09;
          rig.cassetteGroup.position.lerpVectors(activeAnim.startPos, hoverAbove, u);
          rig.cassetteGroup.quaternion.copy(activeAnim.startQuat).slerp(goalQuatA, u);
          rig.leftReel.rotation.y += 0.44;
          rig.rightReel.rotation.y += 0.44;
        } else {
          if (!activeAnim.wrapCueFired) {
            activeAnim.wrapCueFired = true;
            callbacks.onRewrapPhaseWrap?.();
          }
          const sub = (rawT - 0.52) / 0.48;
          if (sub < 0.42) {
            const u = easeInOutCubic(sub / 0.42);
            const hoverAbove = goalPosA.clone();
            hoverAbove.y += 0.09;
            rig.cassetteGroup.position.lerpVectors(hoverAbove, goalPosA, u);
            rig.cassetteGroup.quaternion.copy(goalQuatA);
          } else {
            const u = easeInOutCubic((sub - 0.42) / 0.58);
            rig.cassetteGroup.position.lerpVectors(goalPosA, goalPosB, u);
            rig.cassetteGroup.quaternion.copy(goalQuatB);
          }
        }
      } else if (activeAnim.step === 'animating_store' && rig) {
        const u = easeInOutCubic(rawT);
        getClearedStackPose(activeAnim.clearedStackIndex, goalPosA, goalQuatA);
        rig.cassetteGroup.position.lerpVectors(activeAnim.startPos, goalPosA, u);
        rig.cassetteGroup.position.y += Math.sin(rawT * Math.PI) * 0.14;
        rig.cassetteGroup.quaternion.copy(activeAnim.startQuat).slerp(goalQuatA, u);
        if (rawT > 0.78) {
          rig.cassetteSealOverlay.visible = true;
          rig.sleeveSealOverlay.visible = true;
        }
      } else if (activeAnim.step === 'animating_insert' && rig) {
        getSleeveDrawOutPose(rig, goalPosA, goalQuatA);
        if (rawT < 0.28) {
          const u = easeInOutCubic(rawT / 0.28);
          rig.cassetteGroup.position.lerpVectors(activeAnim.startPos, goalPosA, u);
          rig.cassetteGroup.quaternion.copy(activeAnim.startQuat);
        } else if (rawT < 0.68) {
          const u = easeInOutCubic((rawT - 0.28) / 0.4);
          rig.cassetteGroup.position.lerpVectors(goalPosA, VCR_FRONT_ALIGN_POS, u);
          rig.cassetteGroup.position.y += Math.sin(u * Math.PI) * 0.15;
          tmpQuat.identity();
          rig.cassetteGroup.quaternion.copy(goalQuatA).slerp(tmpQuat, u);
          flapOpenAmount = Math.max(0, (u - 0.55) / 0.45);
        } else {
          const u = easeInOutCubic((rawT - 0.68) / 0.32);
          rig.cassetteGroup.position.lerpVectors(VCR_FRONT_ALIGN_POS, VCR_SEATED_POS, u);
          rig.cassetteGroup.quaternion.identity();
          flapOpenAmount = 1 - u * 0.85;
        }
      } else if (activeAnim.step === 'zoom_into_tv') {
        zoomProgress = easeInOutCubic(rawT);
        crtScreenMat.emissiveIntensity = 0.98 + zoomProgress * 0.92;
        crtLight.intensity = 0.8 + zoomProgress * 1.1;
      }

      if (rawT >= 1) {
        const finishedStep = activeAnim.step;
        activeAnim = null;
        callbacks.onAnimationComplete(finishedStep);
      }
    } else {
      crtScreenMat.emissiveIntensity = currentState.lampOn ? 0.98 : 0.45;
      // Gentle residual tungsten fade right after lamp turns on
      if (lampSwitchTimestampMs > 0) {
        const sinceOnSec = (nowMs - lampSwitchTimestampMs) / 1000;
        if (sinceOnSec < 0.55) {
          lampFlashBoost = Math.max(0, (0.55 - sinceOnSec) * 0.45);
        }
      }
    }

    // 2. Warm desk lamp intensity & high-contrast filament flicker
    const lampBreath =
      1.0 +
      Math.sin(elapsedSec * 1.45) * 0.036 +
      Math.sin(elapsedSec * 6.1) * 0.014 +
      (Math.sin(elapsedSec * 19.3) > 0.94 ? -0.06 : 0);
    const effectiveLamp = lampPower * lampBreath;
    lampSpot.intensity = 5.2 * effectiveLamp;
    lampBounce.intensity = 1.0 * effectiveLamp;
    lampShadeRim.intensity = 0.58 * effectiveLamp;
    enamelOuterMat.emissiveIntensity = 0.04 + 0.4 * Math.min(1, lampPower);
    enamelInnerMat.emissiveIntensity = 1.4 * effectiveLamp;
    bulbMat.emissiveIntensity = 3.2 * effectiveLamp;
    hemiLight.intensity = 0.07 + 0.23 * Math.min(1, lampPower);
    dustMat.opacity = 0.36 * Math.min(1, lampPower);
    postUniforms.uLampFlash.value = lampFlashBoost;

    // 3. Dust motes gentle drift inside lamp cone
    const posAttr = dustGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < dustCount; i++) {
      const phase = dustPhase[i];
      posAttr.setY(i, dustBaseY[i] + Math.sin(elapsedSec * 0.45 + phase) * 0.018);
    }
    posAttr.needsUpdate = true;

    // 4. VCR LED states & CRT glow tint
    const faultBlink = Math.sin(elapsedSec * 9.5) > 0;
    if (currentState.step === 'entering_room' && lampPower < 0.1) {
      faultLedMat.emissiveIntensity = 0.04;
      playLedMat.emissiveIntensity = 0.28;
      crtLight.color.setHex(0x526b7c);
      crtLight.intensity = 0.16;
    } else if (currentState.vcrLed === 'fault_blink') {
      faultLedMat.emissiveIntensity = faultBlink ? 3.2 : 0.15;
      playLedMat.emissiveIntensity = 0.08;
      crtLight.color.setHex(0xb8483c);
      crtLight.intensity = faultBlink ? 0.62 : 0.35;
    } else if (currentState.vcrLed === 'playing') {
      faultLedMat.emissiveIntensity = 0.04;
      playLedMat.emissiveIntensity = 2.6;
      crtLight.color.setHex(0x88d4b2);
      crtLight.intensity = 0.78;
    } else if (currentState.vcrLed === 'ejecting' || currentState.vcrLed === 'rewinding') {
      faultLedMat.emissiveIntensity = 0.8 + Math.sin(elapsedSec * 14) * 0.6;
      playLedMat.emissiveIntensity = 0.8;
      crtLight.color.setHex(0xd4b678);
      crtLight.intensity = 0.56;
    } else {
      faultLedMat.emissiveIntensity = 0.06;
      playLedMat.emissiveIntensity = 0.44;
      crtLight.color.setHex(0x7699ad);
      crtLight.intensity = 0.42;
    }

    flapPivot.rotation.x = -flapOpenAmount * 1.18;

    // 5. Interactive Target Highlights & Zero-Clip Slide-Out Hover Feedback
    const pulse = 0.55 + Math.sin(elapsedSec * 4.4) * 0.35;
    const expectVcr = !currentState.isAnimating && currentState.expectedTarget?.kind === 'vcr_slot';
    const hoverVcr = expectVcr && hoveredTarget?.kind === 'vcr_slot';
    vcrSlotHighlightMat.color.setHex(currentState.mode === 'death_retry' ? 0xff5a4a : 0xf4c468);
    vcrSlotHighlightMat.opacity = expectVcr ? (hoverVcr ? 0.95 : 0.36 + pulse * 0.35) : 0;

    const expectTray = !currentState.isAnimating && currentState.expectedTarget?.kind === 'cleared_tray';
    const hoverTray = expectTray && hoveredTarget?.kind === 'cleared_tray';
    trayHighlightMat.opacity = expectTray ? (hoverTray ? 0.55 : 0.16 + pulse * 0.2) : 0;

    for (let i = 0; i < tapeRigs.length; i++) {
      const rig = tapeRigs[i];
      const snap = getSlotSnap(currentState, rig.floor);
      if (!snap) continue;
      const isExpectedTape =
        !currentState.isAnimating &&
        currentState.expectedTarget?.kind === 'tape' &&
        currentState.expectedTarget.floor === rig.floor;
      const isAlternateTape =
        !isExpectedTape &&
        !currentState.isAnimating &&
        isTapeDeskTargetAccepted(currentState, { kind: 'tape', floor: rig.floor });
      const isExpectedSleeve =
        !currentState.isAnimating &&
        currentState.expectedTarget?.kind === 'kraft_sleeve' &&
        currentState.expectedTarget.floor === rig.floor;
      const isHovered =
        ((isExpectedTape || isAlternateTape) &&
          hoveredTarget?.kind === 'tape' &&
          hoveredTarget.floor === rig.floor) ||
        (isExpectedSleeve && hoveredTarget?.kind === 'kraft_sleeve' && hoveredTarget.floor === rig.floor);

      const sleeveHlMat = rig.sleeveHighlight.material as THREE.MeshBasicMaterial;
      const tapeHlMat = rig.cassetteHighlight.material as THREE.MeshBasicMaterial;
      sleeveHlMat.opacity = isExpectedSleeve
        ? isHovered
          ? 0.68
          : 0.24 + pulse * 0.28
        : isExpectedTape
          ? isHovered
            ? 0.42
            : 0.16 + pulse * 0.16
          : isAlternateTape
            ? isHovered
              ? 0.36
              : 0.08 + pulse * 0.06
            : 0;
      tapeHlMat.opacity = isExpectedTape
        ? isHovered
          ? 0.66
          : 0.22 + pulse * 0.24
        : isAlternateTape
          ? isHovered
            ? 0.56
            : 0.12 + pulse * 0.08
          : 0;

      const targetLift = isHovered
        ? 0.007
        : isExpectedTape
          ? 0.002 + Math.sin(elapsedSec * 3.1) * 0.0012
          : isAlternateTape
            ? 0.001
            : 0;
      hoverLiftOffset[i] += (targetLift - hoverLiftOffset[i]) * 0.18;

      if (!activeAnim && !snap.sleeveEmpty && snap.status !== 'stored_cleared') {
        rig.sleeveGroup.position.y = hoverLiftOffset[i];
        getSleeveCassetteRestPose(rig, tmpPos, tmpQuat);
        const slideOut = isHovered
          ? 0.026
          : isExpectedTape
            ? 0.01 + Math.sin(elapsedSec * 3.1) * 0.004
            : isAlternateTape
              ? 0.005
              : 0;
        const cos = Math.cos(rig.slotLayout.rotY);
        const sin = Math.sin(rig.slotLayout.rotY);
        rig.cassetteGroup.position.set(
          tmpPos.x + slideOut * cos,
          tmpPos.y + hoverLiftOffset[i],
          tmpPos.z - slideOut * sin
        );
        rig.cassetteGroup.quaternion.copy(tmpQuat);
      } else {
        rig.sleeveGroup.position.y = 0;
        if (!activeAnim && snap.status === 'ejected_in_hand') {
          getHandHoldPose(tmpPos, tmpQuat);
          rig.cassetteGroup.position.set(
            tmpPos.x,
            tmpPos.y + Math.sin(elapsedSec * 2.2) * 0.006,
            tmpPos.z
          );
          rig.cassetteGroup.quaternion.copy(tmpQuat);
        }
      }
    }

    // 6. Buckshot Roulette Seated POV Breathing + Head-Parallax OR CRT Dolly-In
    if (!entryCamDriven) {
      if (zoomProgress > 0 || currentState.step === 'done') {
        const zp = currentState.step === 'done' ? 1 : zoomProgress;
        camera.position.lerpVectors(CAM_REST_POS, CAM_ZOOM_END_POS, zp);
        lookTarget.lerpVectors(CAM_REST_LOOK, CRT_SCREEN_CENTER, zp);
        camera.fov = 38 - zp * 13;
        camera.updateProjectionMatrix();
        camera.lookAt(lookTarget);
      } else {
        const targetPx = pointerInside && !prefersReducedMotion ? pointerNdc.x : 0;
        const targetPy = pointerInside && !prefersReducedMotion ? pointerNdc.y : 0;
        smoothedParallaxX += (targetPx - smoothedParallaxX) * 0.085;
        smoothedParallaxY += (targetPy - smoothedParallaxY) * 0.085;

        const breatheY = prefersReducedMotion ? 0 : Math.sin(elapsedSec * 0.92) * 0.006;
        const breatheX = prefersReducedMotion ? 0 : Math.cos(elapsedSec * 0.46) * 0.004;

        camera.position.set(
          CAM_REST_POS.x + smoothedParallaxX * 0.056 + breatheX,
          CAM_REST_POS.y + smoothedParallaxY * 0.026 + breatheY,
          CAM_REST_POS.z - Math.abs(smoothedParallaxX) * 0.012
        );
        lookTarget.set(
          CAM_REST_LOOK.x + smoothedParallaxX * 0.085,
          CAM_REST_LOOK.y + smoothedParallaxY * 0.048 + breatheY * 0.45,
          CAM_REST_LOOK.z
        );
        if (Math.abs(camera.fov - 38) > 0.05) {
          camera.fov = 38;
          camera.updateProjectionMatrix();
        }
        camera.lookAt(lookTarget);
        // Subtle seated head tilt roll following horizontal gaze
        camera.rotation.z += -smoothedParallaxX * (prefersReducedMotion ? 0 : 0.016);
      }
    }

    // 7. Throttled CRT dynamic snow & OSD refresh (~18fps)
    if (nowMs - lastCrtDrawMs >= 54) {
      lastCrtDrawMs = nowMs;
      crtRenderer.render(
        currentState.crtMode,
        currentState.crtTapeFloor,
        currentState.deathLabel,
        elapsedSec,
        zoomProgress,
        lampPower < 0.2
      );
    }

    // 8. Two-pass render: 3D scene -> 480x270 NearestFilter RT -> 4x4 Bayer 12-level quantize to canvas
    renderer.setRenderTarget(renderTarget);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(postScene, postCamera);

    rafId = window.requestAnimationFrame(tick);
  }

  rafId = window.requestAnimationFrame(tick);

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    window.cancelAnimationFrame(rafId);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerleave', onPointerLeave);
    canvas.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('resize', onResize);

    crtRenderer.dispose();
    renderTarget.dispose();
    postQuad.geometry.dispose();
    postMat.dispose();

    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    const disposedTexs = new Set<THREE.Texture>();

    scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
        if (obj.geometry && !disposedGeos.has(obj.geometry)) {
          disposedGeos.add(obj.geometry);
          obj.geometry.dispose();
        }
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (!mat || disposedMats.has(mat)) continue;
          disposedMats.add(mat);
          const std = mat as THREE.MeshStandardMaterial;
          if (std.map && !disposedTexs.has(std.map)) {
            disposedTexs.add(std.map);
            std.map.dispose();
          }
          if (std.roughnessMap && !disposedTexs.has(std.roughnessMap)) {
            disposedTexs.add(std.roughnessMap);
            std.roughnessMap.dispose();
          }
          if (std.emissiveMap && !disposedTexs.has(std.emissiveMap)) {
            disposedTexs.add(std.emissiveMap);
            std.emissiveMap.dispose();
          }
          mat.dispose();
        }
      }
    });

    renderer.dispose();
    if (canvas.parentElement === container) {
      container.removeChild(canvas);
    }
  }

  return {
    syncState,
    accelerateEntry,
    dispose,
  };
}
