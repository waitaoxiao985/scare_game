import * as THREE from 'three';

export type ResidentUnitId = '101' | '102' | '103' | '104' | '105' | '106' | '107';

export type KoupiDecalKind = '疏通' | '开锁' | '办证' | '家电';

export interface CorridorDecalTextures {
  fuNormal: THREE.Texture;
  fuInverted: THREE.Texture;
  fuBlood: THREE.Texture;
  fuMourning: THREE.Texture;
  chunlianFaded: THREE.Texture;
  chunlianMourning: THREE.Texture;
  chunlianBlood: THREE.Texture;
  posterSafetyNormal: THREE.Texture;
  posterSafetyBurnt: THREE.Texture;
  noticeNormal: THREE.Texture;
  noticeFakeBlackstamp: THREE.Texture;
  koupi: Record<KoupiDecalKind, THREE.Texture>;
}

const DECAL_URLS = {
  doorplate404: new URL('../assets/textures/decals/doorplate_404.png', import.meta.url).href,
  doorplate101: new URL('../assets/textures/decals/doorplate_101.png', import.meta.url).href,
  doorplate102: new URL('../assets/textures/decals/doorplate_102.png', import.meta.url).href,
  doorplate103: new URL('../assets/textures/decals/doorplate_103.png', import.meta.url).href,
  doorplate104: new URL('../assets/textures/decals/doorplate_104.png', import.meta.url).href,
  chunlianNormal: new URL('../assets/textures/decals/chunlian_normal.png', import.meta.url).href,
  chunlianFaded: new URL('../assets/textures/decals/chunlian_faded.png', import.meta.url).href,
  chunlianMourning: new URL('../assets/textures/decals/chunlian_mourning.png', import.meta.url).href,
  chunlianBlood: new URL('../assets/textures/decals/chunlian_blood.png', import.meta.url).href,
  fuNormal: new URL('../assets/textures/decals/fu_normal.png', import.meta.url).href,
  fuInverted: new URL('../assets/textures/decals/fu_inverted.png', import.meta.url).href,
  fuBlood: new URL('../assets/textures/decals/fu_blood.png', import.meta.url).href,
  fuMourning: new URL('../assets/textures/decals/fu_mourning.png', import.meta.url).href,
  posterSafetyNormal: new URL('../assets/textures/decals/poster_safety_normal.png', import.meta.url).href,
  posterSafetyBurnt: new URL('../assets/textures/decals/poster_safety_burnt.png', import.meta.url).href,
  noticeNormal: new URL('../assets/textures/decals/notice_normal.png', import.meta.url).href,
  noticeFakeBlackstamp: new URL('../assets/textures/decals/notice_fake_blackstamp.png', import.meta.url).href,
  koupiDredge: new URL('../assets/textures/decals/koupi_疏通.png', import.meta.url).href,
  koupiUnlock: new URL('../assets/textures/decals/koupi_开锁.png', import.meta.url).href,
  koupiCert: new URL('../assets/textures/decals/koupi_办证.png', import.meta.url).href,
  koupiAppliance: new URL('../assets/textures/decals/koupi_家电.png', import.meta.url).href,
} as const;

export interface CorridorTextureSet {
  terrazzoMap: THREE.CanvasTexture;
  terrazzoBump: THREE.CanvasTexture;
  terrazzoRoughnessMap: THREE.CanvasTexture;
  terrazzoNormalMap: THREE.DataTexture;
  wallMap: THREE.Texture;
  wallBump: THREE.CanvasTexture;
  wallRoughnessMap: THREE.Texture;
  wallNormalMap: THREE.Texture;
  hazardSignMap: THREE.CanvasTexture;
  coupletMap: THREE.Texture;
  doorPlaqueMap: THREE.Texture;
  contactShadowMap: THREE.CanvasTexture;
  bulletinBoardMap: THREE.CanvasTexture;
  stairStencilMap: THREE.CanvasTexture;
  abyssFadeMap: THREE.CanvasTexture;
  batteryLabelMap: THREE.CanvasTexture;
  ghostShroudMap: THREE.CanvasTexture;
  ghostFaceMap: THREE.CanvasTexture;
  flashlightCookieMap: THREE.CanvasTexture;
  flashlightBarrelMap: THREE.CanvasTexture;
  flashlightBarrelBump: THREE.CanvasTexture;
  concreteMap: THREE.CanvasTexture;
  concreteBump: THREE.CanvasTexture;
  concreteNormalMap: THREE.DataTexture;
  roomWoodMap: THREE.CanvasTexture;
  woodNormalMap: THREE.DataTexture;
  roomTileMap: THREE.CanvasTexture;
  roomPlasterMap: THREE.CanvasTexture;
  roomBurntMap: THREE.CanvasTexture;
  unitPlaques: Record<ResidentUnitId, THREE.Texture>;
  decals: CorridorDecalTextures;
  ready?: Promise<void>;
  allTextures: readonly THREE.Texture[];
  dispose: () => void;
}

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

/**
 * Fast Sobel 3x3 tangent-space normal map builder from a [0..1] Float32Array height field.
 * Uses a branchless interior fast path and outputs tightly packed RGBA Uint8Array aligned
 * with Three.js TangentSpaceNormalMap (flipY = true).
 */
export function buildSobelNormalData(
  heightField: Float32Array,
  width: number,
  height: number,
  strength: number,
  wrapX = true,
  wrapY = true
): Uint8Array {
  const out = new Uint8Array(width * height * 4);
  if (width <= 0 || height <= 0) return out;
  const wLast = width - 1;
  const hLast = height - 1;

  for (let y = 0; y < height; y++) {
    const ym = y > 0 ? y - 1 : wrapY ? hLast : 0;
    const yp = y < hLast ? y + 1 : wrapY ? 0 : hLast;
    const rowM = ym * width;
    const rowC = y * width;
    const rowP = yp * width;

    // Left border (x = 0)
    {
      const xm = wrapX ? wLast : 0;
      const xp = wLast > 0 ? 1 : 0;
      const nx =
        (heightField[rowM + xm] +
          2 * heightField[rowC + xm] +
          heightField[rowP + xm] -
          (heightField[rowM + xp] + 2 * heightField[rowC + xp] + heightField[rowP + xp])) *
        strength;
      const ny =
        (heightField[rowP + xm] +
          2 * heightField[rowP] +
          heightField[rowP + xp] -
          (heightField[rowM + xm] + 2 * heightField[rowM] + heightField[rowM + xp])) *
        strength;
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      const scale = 127.5 * invLen;
      const o = rowC << 2;
      out[o] = (128 + nx * scale) | 0;
      out[o + 1] = (128 + ny * scale) | 0;
      out[o + 2] = (128 + scale) | 0;
      out[o + 3] = 255;
    }

    // Branchless interior fast path (x = 1 .. width - 2)
    let tl = heightField[rowM];
    let t = heightField[rowM + 1];
    let l = heightField[rowC];
    let bl = heightField[rowP];
    let b = heightField[rowP + 1];

    for (let x = 1; x < wLast; x++) {
      const xp = x + 1;
      const tr = heightField[rowM + xp];
      const r = heightField[rowC + xp];
      const br = heightField[rowP + xp];

      const nx = (tl + 2 * l + bl - (tr + 2 * r + br)) * strength;
      const ny = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      const scale = 127.5 * invLen;

      const o = (rowC + x) << 2;
      out[o] = (128 + nx * scale) | 0;
      out[o + 1] = (128 + ny * scale) | 0;
      out[o + 2] = (128 + scale) | 0;
      out[o + 3] = 255;

      // Slide 3x3 window horizontally (saves 6 array loads per pixel!)
      tl = t;
      t = tr;
      l = heightField[rowC + x];
      bl = b;
      b = br;
    }

    // Right border (x = width - 1)
    if (wLast > 0) {
      const xm = wLast - 1;
      const xp = wrapX ? 0 : wLast;
      const nx =
        (heightField[rowM + xm] +
          2 * heightField[rowC + xm] +
          heightField[rowP + xm] -
          (heightField[rowM + xp] + 2 * heightField[rowC + xp] + heightField[rowP + xp])) *
        strength;
      const ny =
        (heightField[rowP + xm] +
          2 * heightField[rowP + wLast] +
          heightField[rowP + xp] -
          (heightField[rowM + xm] + 2 * heightField[rowM + wLast] + heightField[rowM + xp])) *
        strength;
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      const scale = 127.5 * invLen;
      const o = (rowC + wLast) << 2;
      out[o] = (128 + nx * scale) | 0;
      out[o + 1] = (128 + ny * scale) | 0;
      out[o + 2] = (128 + scale) | 0;
      out[o + 3] = 255;
    }
  }
  return out;
}

function createNormalMapFromHeightCanvas(
  srcCanvas: HTMLCanvasElement,
  srcCtx: CanvasRenderingContext2D,
  strength: number,
  wrapX: boolean,
  wrapY: boolean,
  maxAnisotropy: number,
  scratchHeight: Float32Array
): THREE.DataTexture {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const imgData = srcCtx.getImageData(0, 0, w, h).data;
  const total = w * h;
  const heightBuf = scratchHeight.length >= total ? scratchHeight : new Float32Array(total);
  const inv255 = 1 / 255;
  for (let i = 0; i < total; i++) {
    heightBuf[i] = imgData[i << 2] * inv255;
  }
  const normalRgba = buildSobelNormalData(heightBuf, w, h, strength, wrapX, wrapY);
  const tex = new THREE.DataTexture(normalRgba, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.flipY = true;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = wrapX ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = wrapY ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function markReadableTextTexture<T extends THREE.Texture>(tex: T): T {
  tex.userData = { ...(tex.userData || {}), __preserveTextReadability: true };
  return tex;
}

function buildEnamelPlaqueTexture(
  label: string,
  maxAnisotropy: number,
  accentBorder = '#d4bc80'
): THREE.CanvasTexture {
  const [pCanvas, pCtx] = createCanvas(384, 160);
  pCtx.fillStyle = '#142f20';
  pCtx.fillRect(0, 0, 384, 160);
  pCtx.fillStyle = 'rgba(72, 34, 18, 0.32)';
  pCtx.fillRect(0, 0, 42, 32);
  pCtx.fillRect(342, 128, 42, 32);
  pCtx.strokeStyle = accentBorder;
  pCtx.lineWidth = 8;
  pCtx.strokeRect(8, 8, 368, 144);
  pCtx.font = '900 96px "Microsoft YaHei", "SimHei", monospace';
  pCtx.textAlign = 'center';
  pCtx.textBaseline = 'middle';
  pCtx.lineJoin = 'round';
  pCtx.strokeStyle = '#08150d';
  pCtx.lineWidth = 7;
  pCtx.strokeText(label, 192, 84);
  pCtx.fillStyle = '#fff8e6';
  pCtx.fillText(label, 192, 84);

  const tex = new THREE.CanvasTexture(pCanvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = Math.max(maxAnisotropy, 4);
  return markReadableTextTexture(tex);
}

/**
 * Generates 100% procedural 1999 Chinese residential corridor & pale-shroud Onryo ghost textures.
 */
export function createCorridorTextures(
  maxAnisotropy: number,
  wallSurface?: { albedo: THREE.Texture; normal: THREE.Texture; roughness: THREE.Texture } | null
): CorridorTextureSet {
  const scratchHeight = new Float32Array(256 * 256);
  let seed = 19991127;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  // 1. 512x512 Realistic 1999 Terrazzo Floor (Multi-scale stone chips + brass strips + dark seam grime + 256px supersampled Sobel normal)
  const [tCanvas, tCtx] = createCanvas(512, 512);
  const [tbCanvas, tbCtx] = createCanvas(256, 256);
  tbCtx.scale(0.5, 0.5);
  const [trCanvas, trCtx] = createCanvas(256, 256);
  trCtx.scale(0.5, 0.5);

  tCtx.fillStyle = '#343831';
  tCtx.fillRect(0, 0, 512, 512);
  tbCtx.fillStyle = '#808080';
  tbCtx.fillRect(0, 0, 512, 512);
  // High-roughness dry cement/terrazzo base (~0.85)
  trCtx.fillStyle = 'rgb(218,218,218)';
  trCtx.fillRect(0, 0, 512, 512);

  // Subtle poured-cement tonal mottling (no periodic water blobs; puddles live in floorWetnessShader)
  for (let i = 0; i < 42; i++) {
    const mx = rand() * 512;
    const my = rand() * 512;
    const mr = 24 + rand() * 68;
    tCtx.fillStyle = rand() > 0.5 ? 'rgba(22, 25, 20, 0.14)' : 'rgba(92, 96, 84, 0.10)';
    tCtx.fillRect(mx - mr * 0.5, my - mr * 0.5, mr, mr * (0.7 + rand() * 0.6));
    const hb = rand() > 0.5 ? 'rgba(116,116,116,0.22)' : 'rgba(142,142,142,0.22)';
    tbCtx.fillStyle = hb;
    tbCtx.fillRect(mx - mr * 0.4, my - mr * 0.4, mr * 0.8, mr * 0.8);
  }

  // Multi-scale real terrazzo aggregate chips: large marble/granite, medium quartz, fine mineral flecks
  const largeChips = ['#6f7566', '#8d8873', '#232721', '#54594d', '#9e9782', '#3f4439', '#615648'];
  const fineChips = ['#a7a28c', '#181c17', '#7b8072', '#4c5146', '#2b2f28'];

  // Tier A: Large angular stone aggregate (240 pieces, 5..12px)
  for (let i = 0; i < 240; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const w = 5.0 + rand() * 7.5;
    const h = 3.5 + rand() * 6.5;
    const ang = rand() * Math.PI;
    const col = largeChips[Math.floor(rand() * largeChips.length)];
    tCtx.save();
    tCtx.translate(x, y);
    tCtx.rotate(ang);
    tCtx.fillStyle = col;
    tCtx.fillRect(-w * 0.5, -h * 0.5, w, h);
    // Crisp dark mortar collar around larger chips
    tCtx.strokeStyle = 'rgba(18, 20, 16, 0.42)';
    tCtx.lineWidth = 0.9;
    tCtx.strokeRect(-w * 0.5, -h * 0.5, w, h);
    tCtx.restore();

    const bVal = Math.floor(136 + rand() * 48);
    tbCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
    tbCtx.fillRect(x - w * 0.45, y - h * 0.45, w * 0.9, h * 0.9);
    // Polished stone chip catches subtle specular micro-glints under raking flashlight
    const rVal = Math.floor(156 + rand() * 38);
    trCtx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
    trCtx.fillRect(x - w * 0.45, y - h * 0.45, w * 0.9, h * 0.9);
  }

  // Tier B: Medium aggregate (950 pieces, 2..5.5px)
  for (let i = 0; i < 950; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const s = 2.0 + rand() * 3.6;
    const sh = s * (0.65 + rand() * 0.65);
    tCtx.fillStyle = largeChips[Math.floor(rand() * largeChips.length)];
    tCtx.fillRect(x, y, s, sh);
    const bVal = Math.floor(114 + rand() * 58);
    tbCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
    tbCtx.fillRect(x, y, s, sh);
    if (i % 3 === 0) {
      const rVal = Math.floor(170 + rand() * 44);
      trCtx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
      trCtx.fillRect(x, y, s, sh);
    }
  }

  // Tier C: Fine mineral sand grit (1200 pieces, 1..2.2px)
  for (let i = 0; i < 1200; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const s = 1.0 + rand() * 1.4;
    tCtx.fillStyle = fineChips[Math.floor(rand() * fineChips.length)];
    tCtx.fillRect(x, y, s, s);
    const bVal = Math.floor(96 + rand() * 68);
    tbCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
    tbCtx.fillRect(x, y, s, s);
  }

  // Classic 2x2 terrazzo brass divider strips + dirt-packed recessed micro-grooves
  const tileRects: [number, number, number, number][] = [
    [2, 2, 252, 252],
    [258, 2, 252, 252],
    [2, 258, 252, 252],
    [258, 258, 252, 252],
  ];
  // Outer grime shadow hugging every divider seam
  tCtx.strokeStyle = 'rgba(14, 16, 13, 0.58)';
  tCtx.lineWidth = 8;
  for (const [rx, ry, rw, rh] of tileRects) tCtx.strokeRect(rx, ry, rw, rh);
  // Oxidized brass strip
  tCtx.strokeStyle = 'rgba(144, 130, 92, 0.48)';
  tCtx.lineWidth = 2.6;
  for (const [rx, ry, rw, rh] of tileRects) tCtx.strokeRect(rx, ry, rw, rh);

  tbCtx.strokeStyle = '#2c2c2c';
  tbCtx.lineWidth = 5;
  for (const [rx, ry, rw, rh] of tileRects) tbCtx.strokeRect(rx, ry, rw, rh);
  tbCtx.strokeStyle = '#9a9a9a';
  tbCtx.lineWidth = 2;
  for (const [rx, ry, rw, rh] of tileRects) tbCtx.strokeRect(rx, ry, rw, rh);

  // Brass divider strips catch metallic-satin glints (lower roughness)
  trCtx.strokeStyle = 'rgb(96,96,96)';
  trCtx.lineWidth = 3;
  for (const [rx, ry, rw, rh] of tileRects) trCtx.strokeRect(rx, ry, rw, rh);

  // Fine aged hairline cracks & foot-traffic scuff marks
  for (let i = 0; i < 36; i++) {
    let sx = rand() * 512;
    let sy = rand() * 512;
    const isCrack = i < 12;
    tCtx.strokeStyle = isCrack
      ? 'rgba(15, 17, 14, 0.52)'
      : rand() > 0.5
        ? 'rgba(18, 21, 17, 0.24)'
        : 'rgba(142, 138, 122, 0.14)';
    tCtx.lineWidth = isCrack ? 1.1 : 1.0 + rand() * 1.4;
    tCtx.beginPath();
    tCtx.moveTo(sx, sy);
    const segs = isCrack ? 4 : 1;
    for (let s = 0; s < segs; s++) {
      const ang = rand() * Math.PI * 2;
      const len = isCrack ? 14 + rand() * 26 : 16 + rand() * 44;
      sx += Math.cos(ang) * len;
      sy += Math.sin(ang) * len;
      tCtx.lineTo(sx, sy);
    }
    tCtx.stroke();
    if (isCrack) {
      tbCtx.strokeStyle = '#3c3c3c';
      tbCtx.lineWidth = 1.6;
      tbCtx.stroke();
    }
    const rShade = Math.floor(190 + rand() * 42);
    trCtx.fillStyle = `rgba(${rShade},${rShade},${rShade},0.32)`;
    trCtx.fillRect(sx - 8, sy - 8, 12 + rand() * 24, 12 + rand() * 24);
  }

  const terrazzoMap = new THREE.CanvasTexture(tCanvas);
  terrazzoMap.colorSpace = THREE.SRGBColorSpace;
  terrazzoMap.wrapS = terrazzoMap.wrapT = THREE.RepeatWrapping;
  terrazzoMap.repeat.set(1, 1);
  terrazzoMap.anisotropy = maxAnisotropy;

  const terrazzoBump = new THREE.CanvasTexture(tbCanvas);
  terrazzoBump.wrapS = terrazzoBump.wrapT = THREE.RepeatWrapping;
  terrazzoBump.repeat.set(1, 1);

  const terrazzoRoughnessMap = new THREE.CanvasTexture(trCanvas);
  terrazzoRoughnessMap.colorSpace = THREE.NoColorSpace;
  terrazzoRoughnessMap.wrapS = terrazzoRoughnessMap.wrapT = THREE.RepeatWrapping;
  terrazzoRoughnessMap.repeat.set(1, 1);
  terrazzoRoughnessMap.anisotropy = maxAnisotropy;

  const terrazzoNormalMap = createNormalMapFromHeightCanvas(
    tbCanvas,
    tbCtx,
    2.4,
    true,
    true,
    maxAnisotropy,
    scratchHeight
  );

  // 2. 512x512 Corridor Wall: Peeling 1990s Lime Plaster (top 54%) + Dark Green Oil-Paint Dado (bottom 46%) + Rising Damp & Black Mold AO
  const [wCanvas, wCtx] = createCanvas(512, 512);
  const [wbCanvas, wbCtx] = createCanvas(256, 256);
  wbCtx.scale(0.5, 0.5);
  const [wrCanvas, wrCtx] = createCanvas(256, 256);
  wrCtx.scale(0.5, 0.5);

  // Upper yellowed lime plaster (y = 0..278)
  wCtx.fillStyle = '#928868';
  wCtx.fillRect(0, 0, 512, 278);
  wbCtx.fillStyle = '#8e8e8e';
  wbCtx.fillRect(0, 0, 512, 278);
  wrCtx.fillStyle = 'rgb(232,232,232)';
  wrCtx.fillRect(0, 0, 512, 278);

  // Ceiling cornice AO shadow + subtle vertical leak stains from upstairs pipes
  const topAoGrad = wCtx.createLinearGradient(0, 0, 0, 74);
  topAoGrad.addColorStop(0, 'rgba(20, 19, 14, 0.56)');
  topAoGrad.addColorStop(0.55, 'rgba(38, 34, 24, 0.18)');
  topAoGrad.addColorStop(1, 'rgba(38, 34, 24, 0)');
  wCtx.fillStyle = topAoGrad;
  wCtx.fillRect(0, 0, 512, 74);

  for (let i = 0; i < 24; i++) {
    const lx = rand() * 512;
    const lw = 4 + rand() * 16;
    const lh = 48 + rand() * 185;
    const lGrad = wCtx.createLinearGradient(lx, 0, lx, lh);
    lGrad.addColorStop(0, `rgba(42, 36, 24, ${(0.18 + rand() * 0.22).toFixed(2)})`);
    lGrad.addColorStop(1, 'rgba(42, 36, 24, 0)');
    wCtx.fillStyle = lGrad;
    wCtx.fillRect(lx, 0, lw, lh);
    wrCtx.fillStyle = 'rgba(136, 136, 136, 0.42)';
    wrCtx.fillRect(lx, 0, lw, lh * 0.85);
  }

  // Aged mottled limewash texture & chalk grain
  for (let i = 0; i < 220; i++) {
    const x = rand() * 512;
    const y = rand() * 270;
    const rw = 6 + rand() * 38;
    const rh = 4 + rand() * 24;
    wCtx.fillStyle = rand() > 0.4 ? 'rgba(54, 48, 34, 0.18)' : 'rgba(196, 188, 158, 0.16)';
    wCtx.fillRect(x, y, rw, rh);
    wbCtx.fillStyle = rand() > 0.5 ? 'rgba(116,116,116,0.45)' : 'rgba(162,162,162,0.45)';
    wbCtx.fillRect(x, y, rw, rh);
  }

  // Peeling & blistering plaster patches (exposed gray-brown mortar inside + bright curled paint rim)
  for (let i = 0; i < 28; i++) {
    const px = rand() * 512;
    const py = 18 + rand() * 242;
    const pw = 14 + rand() * 38;
    const ph = 10 + rand() * 28;
    wCtx.beginPath();
    wCtx.moveTo(px, py);
    wCtx.lineTo(px + pw * 0.65, py - ph * 0.2);
    wCtx.lineTo(px + pw, py + ph * 0.35);
    wCtx.lineTo(px + pw * 0.72, py + ph);
    wCtx.lineTo(px - pw * 0.12, py + ph * 0.78);
    wCtx.closePath();
    wCtx.fillStyle = '#5a5343';
    wCtx.fill();
    wCtx.strokeStyle = 'rgba(214, 206, 178, 0.62)';
    wCtx.lineWidth = 2.0;
    wCtx.stroke();

    // Recessed exposed mortar + raised curled peel lip in height canvas
    wbCtx.beginPath();
    wbCtx.moveTo(px, py);
    wbCtx.lineTo(px + pw * 0.65, py - ph * 0.2);
    wbCtx.lineTo(px + pw, py + ph * 0.35);
    wbCtx.lineTo(px + pw * 0.72, py + ph);
    wbCtx.lineTo(px - pw * 0.12, py + ph * 0.78);
    wbCtx.closePath();
    wbCtx.fillStyle = '#4c4c4c';
    wbCtx.fill();
    wbCtx.strokeStyle = '#d4d4d4';
    wbCtx.lineWidth = 2.6;
    wbCtx.stroke();
  }

  // Hairline plaster stress cracks
  for (let c = 0; c < 14; c++) {
    let cx2 = rand() * 512;
    let cy2 = 12 + rand() * 230;
    wCtx.strokeStyle = 'rgba(36, 32, 24, 0.54)';
    wCtx.lineWidth = 1.2;
    wCtx.beginPath();
    wCtx.moveTo(cx2, cy2);
    wbCtx.strokeStyle = '#383838';
    wbCtx.lineWidth = 1.8;
    wbCtx.beginPath();
    wbCtx.moveTo(cx2, cy2);
    for (let s = 0; s < 5; s++) {
      cx2 += (rand() - 0.5) * 34;
      cy2 += 8 + rand() * 22;
      if (cy2 > 274) break;
      wCtx.lineTo(cx2, cy2);
      wbCtx.lineTo(cx2, cy2);
    }
    wCtx.stroke();
    wbCtx.stroke();
  }

  // Lower 46% Dark Green Oil-Paint Wainscot (y = 278..512)
  wCtx.fillStyle = '#1a3426';
  wCtx.fillRect(0, 278, 512, 234);
  wbCtx.fillStyle = '#767676';
  wbCtx.fillRect(0, 278, 512, 234);
  // Glossy damp 1990s enamel oil-paint base (~0.29 roughness)
  wrCtx.fillStyle = 'rgb(74,74,74)';
  wrCtx.fillRect(0, 278, 512, 234);

  // Subtle vertical oil-paint brush/roller strokes & paint runs
  for (let x = 0; x < 512; x += 6) {
    const vAlpha = (0.04 + rand() * 0.08).toFixed(3);
    wCtx.fillStyle = rand() > 0.5 ? `rgba(10, 22, 16, ${vAlpha})` : `rgba(48, 84, 64, ${vAlpha})`;
    wCtx.fillRect(x, 282, 3 + rand() * 4, 220);
    const bh = Math.floor(110 + rand() * 22);
    wbCtx.fillStyle = `rgba(${bh},${bh},${bh},0.28)`;
    wbCtx.fillRect(x, 282, 3, 220);
  }

  // Raised dark painted dado divider strip (y = 274..284)
  wCtx.fillStyle = '#0f1e16';
  wCtx.fillRect(0, 274, 512, 10);
  wCtx.fillStyle = 'rgba(92, 126, 104, 0.28)';
  wCtx.fillRect(0, 274, 512, 2);
  wbCtx.fillStyle = '#c8c8c8';
  wbCtx.fillRect(0, 274, 512, 9);
  wbCtx.fillStyle = '#484848';
  wbCtx.fillRect(0, 283, 512, 3);
  wrCtx.fillStyle = 'rgb(58,58,58)';
  wrCtx.fillRect(0, 274, 512, 10);

  // Scuffed matte rub marks, chipped enamel flakes & glossy condensation streaks on green wainscot
  for (let i = 0; i < 95; i++) {
    const x = rand() * 512;
    const y = 290 + rand() * 190;
    const rw = 6 + rand() * 24;
    const rh = 3 + rand() * 14;
    const isChip = i < 18;
    if (isChip) {
      wCtx.fillStyle = 'rgba(132, 126, 106, 0.55)';
      wCtx.fillRect(x, y, rw * 0.55, rh * 0.55);
      wbCtx.fillStyle = '#424242';
      wbCtx.fillRect(x, y, rw * 0.55, rh * 0.55);
      wrCtx.fillStyle = 'rgb(210,210,210)';
      wrCtx.fillRect(x, y, rw * 0.55, rh * 0.55);
    } else {
      wCtx.fillStyle = 'rgba(8, 16, 11, 0.28)';
      wCtx.fillRect(x, y, rw, rh);
      wrCtx.fillStyle = rand() > 0.45 ? 'rgba(38, 38, 38, 0.65)' : 'rgba(168, 168, 168, 0.52)';
      wrCtx.fillRect(x, y, rw, rh * 1.8);
    }
  }

  // Rising damp & black mold AO gradient along wall base (y = 418..512)
  const dampAo = wCtx.createLinearGradient(0, 418, 0, 512);
  dampAo.addColorStop(0, 'rgba(8, 13, 10, 0)');
  dampAo.addColorStop(0.55, 'rgba(8, 13, 9, 0.48)');
  dampAo.addColorStop(1, 'rgba(5, 9, 6, 0.88)');
  wCtx.fillStyle = dampAo;
  wCtx.fillRect(0, 418, 512, 94);

  // Organic black-green mold colonies & chalky damp efflorescence near baseboard
  for (let i = 0; i < 42; i++) {
    const mx = rand() * 512;
    const my = 424 + rand() * 78;
    const mr = 10 + rand() * 34;
    const moldGrad = wCtx.createRadialGradient(mx, my, 2, mx, my, mr);
    moldGrad.addColorStop(0, rand() > 0.2 ? 'rgba(6, 11, 7, 0.64)' : 'rgba(138, 144, 126, 0.26)');
    moldGrad.addColorStop(1, 'rgba(6, 11, 7, 0)');
    wCtx.fillStyle = moldGrad;
    wCtx.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
    wbCtx.fillStyle = 'rgba(92,92,92,0.35)';
    wbCtx.fillRect(mx - mr * 0.5, my - mr * 0.5, mr, mr);
    wrCtx.fillStyle = 'rgba(186,186,186,0.45)';
    wrCtx.fillRect(mx - mr * 0.6, my - mr * 0.6, mr * 1.2, mr * 1.2);
  }

  // Heavy dark baseboard skirting band (y = 482..512)
  wCtx.fillStyle = '#0b120d';
  wCtx.fillRect(0, 482, 512, 30);
  wbCtx.fillStyle = '#a8a8a8';
  wbCtx.fillRect(0, 480, 512, 5);
  wrCtx.fillStyle = 'rgb(192,192,192)';
  wrCtx.fillRect(0, 482, 512, 30);

  const wallMap = new THREE.CanvasTexture(wCanvas);
  wallMap.colorSpace = THREE.SRGBColorSpace;
  wallMap.wrapS = THREE.RepeatWrapping;
  wallMap.wrapT = THREE.ClampToEdgeWrapping;
  wallMap.repeat.set(1, 1);
  wallMap.anisotropy = maxAnisotropy;

  const wallBump = new THREE.CanvasTexture(wbCanvas);
  wallBump.wrapS = THREE.RepeatWrapping;
  wallBump.wrapT = THREE.ClampToEdgeWrapping;
  wallBump.repeat.set(1, 1);

  const wallRoughnessMap = new THREE.CanvasTexture(wrCanvas);
  wallRoughnessMap.colorSpace = THREE.NoColorSpace;
  wallRoughnessMap.wrapS = THREE.RepeatWrapping;
  wallRoughnessMap.wrapT = THREE.ClampToEdgeWrapping;
  wallRoughnessMap.repeat.set(1, 1);
  wallRoughnessMap.anisotropy = maxAnisotropy;

  const wallNormalMap = createNormalMapFromHeightCanvas(
    wbCanvas,
    wbCtx,
    2.6,
    true,
    false,
    maxAnisotropy,
    scratchHeight
  );

  // 3. High-Voltage Yellow Lightning Hazard Sign for Electric Meter Box
  const [hCanvas, hCtx] = createCanvas(128, 128);
  hCtx.fillStyle = '#1f3c2b';
  hCtx.fillRect(0, 0, 128, 128);
  hCtx.strokeStyle = '#5c2d1d';
  hCtx.lineWidth = 6;
  hCtx.strokeRect(3, 3, 122, 122);
  hCtx.fillStyle = '#d4a637';
  hCtx.beginPath();
  hCtx.moveTo(64, 18);
  hCtx.lineTo(108, 102);
  hCtx.lineTo(20, 102);
  hCtx.closePath();
  hCtx.fill();
  hCtx.strokeStyle = '#141712';
  hCtx.lineWidth = 4;
  hCtx.stroke();
  hCtx.fillStyle = '#141712';
  hCtx.beginPath();
  hCtx.moveTo(67, 36);
  hCtx.lineTo(50, 68);
  hCtx.lineTo(63, 68);
  hCtx.lineTo(57, 94);
  hCtx.lineTo(79, 60);
  hCtx.lineTo(66, 60);
  hCtx.closePath();
  hCtx.fill();

  const hazardSignMap = new THREE.CanvasTexture(hCanvas);
  hazardSignMap.colorSpace = THREE.SRGBColorSpace;
  hazardSignMap.anisotropy = maxAnisotropy;

  const decalPending: Promise<void>[] = [];
  const decalLoader = typeof window !== 'undefined' ? new THREE.TextureLoader() : null;
  const loadDecalTex = (
    url: string,
    onLoaded?: (tex: THREE.Texture) => void
  ): THREE.Texture => {
    if (!decalLoader) {
      const stub = new THREE.Texture();
      stub.colorSpace = THREE.SRGBColorSpace;
      stub.anisotropy = maxAnisotropy;
      return stub;
    }
    let resolveLoad!: () => void;
    decalPending.push(
      new Promise<void>((res) => {
        resolveLoad = res;
      })
    );
    const tex = decalLoader.load(
      url,
      (loaded) => {
        loaded.colorSpace = THREE.SRGBColorSpace;
        loaded.anisotropy = maxAnisotropy;
        loaded.needsUpdate = true;
        onLoaded?.(loaded);
        resolveLoad();
      },
      undefined,
      () => {
        resolveLoad();
      }
    );
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAnisotropy;
    return tex;
  };

  // 4. Spring Festival Couplet (normal decal PNG)
  const coupletMap = loadDecalTex(DECAL_URLS.chunlianNormal);

  // 5. Enamel Door Plaques (404 sealed decal + 101..104 decals, 105..107 procedural fallback)
  const doorPlaqueMap = markReadableTextTexture(loadDecalTex(DECAL_URLS.doorplate404));
  const unitPlaques: Record<ResidentUnitId, THREE.Texture> = {
    '101': markReadableTextTexture(loadDecalTex(DECAL_URLS.doorplate101)),
    '102': markReadableTextTexture(loadDecalTex(DECAL_URLS.doorplate102)),
    '103': markReadableTextTexture(loadDecalTex(DECAL_URLS.doorplate103)),
    '104': markReadableTextTexture(loadDecalTex(DECAL_URLS.doorplate104)),
    '105': buildEnamelPlaqueTexture('105', maxAnisotropy, '#9eb59c'),
    '106': buildEnamelPlaqueTexture('106', maxAnisotropy, '#9eb59c'),
    '107': buildEnamelPlaqueTexture('107', maxAnisotropy, '#9eb59c'),
  };

  // 6. 1999 Residential Bulletin Board Texture (768x528 crisp backing + notice_normal.png left slot)
  const [bCanvas, bCtx] = createCanvas(768, 528);
  const drawBulletinBackdrop = (noticeImg?: CanvasImageSource | null) => {
    bCtx.save();
    bCtx.scale(3, 3);
    bCtx.fillStyle = '#153121';
    bCtx.fillRect(0, 0, 256, 176);
    bCtx.fillStyle = '#7e1a15';
    bCtx.fillRect(0, 0, 256, 33);
    bCtx.font = '900 16.5px "Microsoft YaHei", "SimHei", "Noto Serif SC", serif';
    bCtx.textAlign = 'center';
    bCtx.lineJoin = 'round';
    bCtx.strokeStyle = '#2b0907';
    bCtx.lineWidth = 2.4;
    bCtx.strokeText('幸福里 4 号楼 物业通知栏', 128, 22.5);
    bCtx.fillStyle = '#fff5db';
    bCtx.fillText('幸福里 4 号楼 物业通知栏', 128, 22.5);

    if (noticeImg) {
      bCtx.drawImage(noticeImg, 14, 40, 94, 125);
    } else {
      bCtx.fillStyle = '#ebe1c4';
      bCtx.fillRect(14, 40, 94, 125);
    }
    // Red thumbtack above left notice
    bCtx.fillStyle = '#a8231c';
    bCtx.beginPath();
    bCtx.arc(14 + 47, 45, 3, 0, Math.PI * 2);
    bCtx.fill();

    const sideNotices = [
      { x: 124, y: 44, w: 118, h: 58, bg: '#f0dbc0', title: '停水检修公告' },
      { x: 128, y: 110, w: 112, h: 52, bg: '#e3e8d8', title: '切勿直视拐角' },
    ];
    sideNotices.forEach((n) => {
      bCtx.fillStyle = n.bg;
      bCtx.fillRect(n.x, n.y, n.w, n.h);
      bCtx.fillStyle = '#12100c';
      bCtx.font = '900 13.5px "Microsoft YaHei", "SimHei", sans-serif';
      bCtx.textAlign = 'left';
      bCtx.fillText(n.title, n.x + 7, n.y + 21);
      bCtx.fillStyle = 'rgba(28, 24, 18, 0.62)';
      for (let line = 0; line < Math.floor((n.h - 28) / 11); line++) {
        bCtx.fillRect(n.x + 8, n.y + 31 + line * 11, n.w - 18 - (line % 2) * 14, 3);
      }
      bCtx.fillStyle = '#a8231c';
      bCtx.beginPath();
      bCtx.arc(n.x + n.w / 2, n.y + 6, 3, 0, Math.PI * 2);
      bCtx.fill();
    });
    bCtx.restore();
  };
  drawBulletinBackdrop(null);

  const bulletinBoardMap = markReadableTextTexture(new THREE.CanvasTexture(bCanvas));
  bulletinBoardMap.colorSpace = THREE.SRGBColorSpace;
  bulletinBoardMap.minFilter = THREE.LinearMipmapLinearFilter;
  bulletinBoardMap.magFilter = THREE.NearestFilter;
  bulletinBoardMap.generateMipmaps = true;
  bulletinBoardMap.anisotropy = Math.max(maxAnisotropy, 4);

  const noticeNormal = markReadableTextTexture(
    loadDecalTex(DECAL_URLS.noticeNormal, (loaded) => {
      const img = loaded.image as CanvasImageSource | undefined;
      if (img) {
        drawBulletinBackdrop(img);
        bulletinBoardMap.needsUpdate = true;
      }
    })
  );

  const decals: CorridorDecalTextures = {
    fuNormal: loadDecalTex(DECAL_URLS.fuNormal),
    fuInverted: loadDecalTex(DECAL_URLS.fuInverted),
    fuBlood: loadDecalTex(DECAL_URLS.fuBlood),
    fuMourning: loadDecalTex(DECAL_URLS.fuMourning),
    chunlianFaded: loadDecalTex(DECAL_URLS.chunlianFaded),
    chunlianMourning: loadDecalTex(DECAL_URLS.chunlianMourning),
    chunlianBlood: loadDecalTex(DECAL_URLS.chunlianBlood),
    posterSafetyNormal: markReadableTextTexture(loadDecalTex(DECAL_URLS.posterSafetyNormal)),
    posterSafetyBurnt: markReadableTextTexture(loadDecalTex(DECAL_URLS.posterSafetyBurnt)),
    noticeNormal,
    noticeFakeBlackstamp: markReadableTextTexture(loadDecalTex(DECAL_URLS.noticeFakeBlackstamp)),
    koupi: {
      疏通: loadDecalTex(DECAL_URLS.koupiDredge),
      开锁: loadDecalTex(DECAL_URLS.koupiUnlock),
      办证: loadDecalTex(DECAL_URLS.koupiCert),
      家电: loadDecalTex(DECAL_URLS.koupiAppliance),
    },
  };

  // 7. Stairwell 2F Concrete Stencil Sign
  const [stCanvas, stCtx] = createCanvas(256, 96);
  stCtx.fillStyle = '#6f6b57';
  stCtx.fillRect(0, 0, 256, 96);
  stCtx.strokeStyle = '#7e201a';
  stCtx.lineWidth = 4;
  stCtx.strokeRect(8, 8, 240, 80);
  stCtx.fillStyle = '#7e201a';
  stCtx.font = 'bold 28px serif';
  stCtx.textAlign = 'center';
  stCtx.fillText('2F 暂未开放', 128, 46);
  stCtx.fillStyle = '#22211d';
  stCtx.font = 'bold 15px monospace';
  stCtx.fillText('夜间查完 1F 四处电表即止', 128, 74);

  const stairStencilMap = new THREE.CanvasTexture(stCanvas);
  stairStencilMap.colorSpace = THREE.SRGBColorSpace;
  stairStencilMap.anisotropy = maxAnisotropy;

  // 8. 1999 Vintage D-Cell Battery Label ("虎头牌 · R20 · 1.5V")
  const [batCanvas, batCtx] = createCanvas(256, 128);
  batCtx.fillStyle = '#1c5a40';
  batCtx.fillRect(0, 0, 256, 128);
  batCtx.fillStyle = '#b9261f';
  batCtx.fillRect(0, 32, 256, 52);
  batCtx.fillStyle = '#dfb54c';
  batCtx.fillRect(0, 28, 256, 4);
  batCtx.fillRect(0, 84, 256, 4);
  batCtx.fillStyle = '#f5e8c2';
  batCtx.font = 'bold 24px serif';
  batCtx.textAlign = 'center';
  batCtx.fillText('虎头一号', 64, 66);
  batCtx.fillText('R20 1.5V', 192, 66);
  batCtx.fillStyle = '#e8cf86';
  batCtx.font = 'bold 13px monospace';
  batCtx.fillText('+ HEAVY DUTY +', 64, 19);
  batCtx.fillText('1999 · DRY CELL', 192, 112);

  const batteryLabelMap = new THREE.CanvasTexture(batCanvas);
  batteryLabelMap.colorSpace = THREE.SRGBColorSpace;
  batteryLabelMap.wrapS = THREE.RepeatWrapping;
  batteryLabelMap.anisotropy = maxAnisotropy;

  // 9. Soft Radial Contact Shadow Disc
  const [sCanvas, sCtx] = createCanvas(128, 128);
  const sGrad = sCtx.createRadialGradient(64, 64, 8, 64, 64, 60);
  sGrad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  sGrad.addColorStop(0.55, 'rgba(0, 0, 0, 0.34)');
  sGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  sCtx.fillStyle = sGrad;
  sCtx.fillRect(0, 0, 128, 128);

  const contactShadowMap = new THREE.CanvasTexture(sCanvas);

  // 10. Smooth Transparent-to-Pitch-Black Abyssal Fade Gradient (matches 0x010201 void)
  const [aCanvas, aCtx] = createCanvas(128, 32);
  const aGrad = aCtx.createLinearGradient(0, 0, 128, 0);
  aGrad.addColorStop(0, 'rgba(1, 2, 1, 0)');
  aGrad.addColorStop(0.26, 'rgba(1, 2, 1, 0.28)');
  aGrad.addColorStop(0.6, 'rgba(1, 2, 1, 0.76)');
  aGrad.addColorStop(0.84, 'rgba(1, 2, 1, 0.96)');
  aGrad.addColorStop(1, 'rgba(1, 2, 1, 1)');
  aCtx.fillStyle = aGrad;
  aCtx.fillRect(0, 0, 128, 32);

  const abyssFadeMap = new THREE.CanvasTexture(aCanvas);
  abyssFadeMap.colorSpace = THREE.SRGBColorSpace;
  abyssFadeMap.wrapS = THREE.ClampToEdgeWrapping;
  abyssFadeMap.wrapT = THREE.ClampToEdgeWrapping;

  // 11. 512x512 青衣惨白残旧殓衣/水袖布纹 (clinging vertical folds, mildew blotches, scorched singed hem)
  const [gsCanvas, gsCtx] = createCanvas(512, 512);
  const shroudGrad = gsCtx.createLinearGradient(0, 0, 0, 512);
  shroudGrad.addColorStop(0, '#c8d6cd');
  shroudGrad.addColorStop(0.36, '#a9b8ae');
  shroudGrad.addColorStop(0.68, '#66746b');
  shroudGrad.addColorStop(0.86, '#2e2c28');
  shroudGrad.addColorStop(1, '#11100f');
  gsCtx.fillStyle = shroudGrad;
  gsCtx.fillRect(0, 0, 512, 512);

  // Fine woven damp funeral linen warp/weft crosshatch
  gsCtx.fillStyle = 'rgba(20, 28, 24, 0.08)';
  for (let y = 0; y < 512; y += 4) {
    gsCtx.fillRect(0, y, 512, 1);
  }
  for (let x = 0; x < 512; x += 4) {
    gsCtx.fillRect(x, 0, 1, 512);
  }

  // Deep clinging vertical water-sleeve drapery pleats (shadow trough + damp highlight ridge)
  for (let x = 0; x < 512; x += 8) {
    const wave = Math.sin(x * 0.11) * 0.5 + 0.5;
    const shadowAlpha = 0.08 + wave * 0.16 + rand() * 0.06;
    gsCtx.fillStyle = `rgba(14, 20, 17, ${shadowAlpha.toFixed(3)})`;
    gsCtx.fillRect(x, 0, 3 + rand() * 5, 512);
    if (wave > 0.65) {
      gsCtx.fillStyle = 'rgba(222, 236, 228, 0.09)';
      gsCtx.fillRect(x + 3, 0, 2, 420);
    }
  }

  // Faint cyan-indigo funeral embroidery collar trim hint & damp mildew/blood stains
  gsCtx.fillStyle = 'rgba(34, 56, 52, 0.28)';
  gsCtx.fillRect(0, 0, 512, 18);
  gsCtx.fillStyle = 'rgba(130, 32, 28, 0.24)';
  gsCtx.fillRect(0, 18, 512, 4);

  for (let i = 0; i < 85; i++) {
    const bx = rand() * 512;
    const by = 140 + rand() * 365;
    const br = 10 + rand() * 38;
    const isBlood = rand() > 0.72;
    const st = gsCtx.createRadialGradient(bx, by, 2, bx, by, br);
    st.addColorStop(0, isBlood ? 'rgba(68, 18, 16, 0.36)' : 'rgba(22, 28, 24, 0.42)');
    st.addColorStop(1, 'rgba(22, 28, 24, 0)');
    gsCtx.fillStyle = st;
    gsCtx.fillRect(bx - br, by - br, br * 2, br * 2);
  }

  // Charred/scorched water-sleeve & hem burn edge (404 arson residue)
  for (let i = 0; i < 48; i++) {
    const cx3 = rand() * 512;
    const cy3 = 380 + rand() * 132;
    const cr = 12 + rand() * 36;
    const charGrad = gsCtx.createRadialGradient(cx3, cy3, 2, cx3, cy3, cr);
    charGrad.addColorStop(0, 'rgba(10, 8, 7, 0.86)');
    charGrad.addColorStop(0.55, 'rgba(54, 28, 18, 0.44)');
    charGrad.addColorStop(1, 'rgba(18, 12, 10, 0)');
    gsCtx.fillStyle = charGrad;
    gsCtx.fillRect(cx3 - cr, cy3 - cr, cr * 2, cr * 2);
  }

  const ghostShroudMap = new THREE.CanvasTexture(gsCanvas);
  ghostShroudMap.colorSpace = THREE.SRGBColorSpace;
  ghostShroudMap.wrapS = THREE.RepeatWrapping;
  ghostShroudMap.wrapT = THREE.ClampToEdgeWrapping;
  ghostShroudMap.anisotropy = maxAnisotropy;

  // 12. 512x512 青衣惨白残妆女鬼面容 (sunken bruised orbits, cracked blood tears, faded rouge, gaunt hollows)
  const [gfCanvas, gfCtx] = createCanvas(512, 512);
  // Stark bluish corpse-pale porcelain base
  gfCtx.fillStyle = '#e2ede5';
  gfCtx.fillRect(0, 0, 512, 512);

  // Gaunt cheek hollows, temple lividity & skull perimeter shading
  const faceShade = gfCtx.createRadialGradient(256, 240, 28, 256, 256, 236);
  faceShade.addColorStop(0, 'rgba(246, 252, 247, 0.56)');
  faceShade.addColorStop(0.48, 'rgba(164, 178, 170, 0.26)');
  faceShade.addColorStop(0.78, 'rgba(62, 74, 70, 0.58)');
  faceShade.addColorStop(1, 'rgba(10, 14, 13, 0.90)');
  gfCtx.fillStyle = faceShade;
  gfCtx.fillRect(0, 0, 512, 512);

  // Sunken gaunt cheek shadows & smeared faded opera/burial cheek rouge
  [184, 328].forEach((cx4, sideIdx) => {
    const hollow = gfCtx.createRadialGradient(cx4, 304, 6, cx4, 304, 52);
    hollow.addColorStop(0, 'rgba(34, 42, 42, 0.44)');
    hollow.addColorStop(1, 'rgba(34, 42, 42, 0)');
    gfCtx.fillStyle = hollow;
    gfCtx.fillRect(cx4 - 52, 252, 104, 104);

    // Ghostly cracked crimson残妆 rouge high on gaunt cheekbones
    const rougeX = sideIdx === 0 ? 196 : 316;
    const rouge = gfCtx.createRadialGradient(rougeX, 266, 4, rougeX, 266, 36);
    rouge.addColorStop(0, 'rgba(146, 36, 44, 0.24)');
    rouge.addColorStop(0.6, 'rgba(118, 28, 36, 0.10)');
    rouge.addColorStop(1, 'rgba(118, 28, 36, 0)');
    gfCtx.fillStyle = rouge;
    gfCtx.fillRect(rougeX - 36, 230, 72, 72);
  });

  // Subtle forehead soot & fine dry porcelain skin crackle veins
  gfCtx.strokeStyle = 'rgba(42, 48, 46, 0.22)';
  gfCtx.lineWidth = 1.1;
  for (let i = 0; i < 24; i++) {
    let vx = 152 + rand() * 208;
    let vy = 152 + rand() * 224;
    gfCtx.beginPath();
    gfCtx.moveTo(vx, vy);
    for (let s = 0; s < 4; s++) {
      vx += (rand() - 0.5) * 26;
      vy += (rand() - 0.5) * 24;
      gfCtx.lineTo(vx, vy);
    }
    gfCtx.stroke();
  }

  // Deeply sunken dark bruised eye sockets + cracked dried-blood tear tracks (left x=212, right x=300, y=228)
  [212, 300].forEach((ex, eyeIdx) => {
    const sock = gfCtx.createRadialGradient(ex, 228, 8, ex, 228, 42);
    sock.addColorStop(0, 'rgba(3, 4, 5, 0.99)');
    sock.addColorStop(0.48, 'rgba(16, 18, 22, 0.92)');
    sock.addColorStop(0.76, 'rgba(46, 26, 34, 0.52)');
    sock.addColorStop(1, 'rgba(34, 38, 40, 0)');
    gfCtx.fillStyle = sock;
    gfCtx.beginPath();
    gfCtx.arc(ex, 228, 42, 0, Math.PI * 2);
    gfCtx.fill();

    // Swept thin bruised opera eyebrow arch
    gfCtx.strokeStyle = 'rgba(12, 14, 15, 0.85)';
    gfCtx.lineWidth = 3.2;
    gfCtx.beginPath();
    const browSign = eyeIdx === 0 ? -1 : 1;
    gfCtx.moveTo(ex - browSign * 26, 200);
    gfCtx.quadraticCurveTo(ex + browSign * 2, 188, ex + browSign * 30, 198);
    gfCtx.stroke();

    // Multi-branching cracked blood-tear tracks weeping down cheeks
    const tearGrad = gfCtx.createLinearGradient(ex, 236, ex, 376);
    tearGrad.addColorStop(0, 'rgba(72, 8, 12, 0.94)');
    tearGrad.addColorStop(0.35, 'rgba(104, 14, 18, 0.72)');
    tearGrad.addColorStop(0.75, 'rgba(54, 10, 14, 0.36)');
    tearGrad.addColorStop(1, 'rgba(24, 8, 10, 0)');
    gfCtx.fillStyle = tearGrad;
    gfCtx.fillRect(ex - 6, 236, 12, 134);

    // Jagged branching dried-blood capillary cracks from lower eyelid
    for (let tIdx = 0; tIdx < 3; tIdx++) {
      let tx = ex + (tIdx - 1) * 9;
      let ty = 240;
      gfCtx.strokeStyle = tIdx === 1 ? 'rgba(98, 10, 14, 0.88)' : 'rgba(62, 10, 14, 0.62)';
      gfCtx.lineWidth = tIdx === 1 ? 2.4 : 1.3;
      gfCtx.beginPath();
      gfCtx.moveTo(tx, ty);
      for (let seg = 0; seg < 6; seg++) {
        tx += (rand() - 0.5) * 10 + (tIdx - 1) * 1.4;
        ty += 14 + rand() * 14;
        gfCtx.lineTo(tx, ty);
      }
      gfCtx.stroke();
    }

    // Wide unblinking stark sclera with fine bloodshot veins + tiny pinpoint black pupil
    gfCtx.fillStyle = '#f3fbf5';
    gfCtx.beginPath();
    gfCtx.ellipse(ex, 228, 16.5, 9.6, 0, 0, Math.PI * 2);
    gfCtx.fill();

    // Bloodshot corner tint
    gfCtx.strokeStyle = 'rgba(136, 20, 24, 0.65)';
    gfCtx.lineWidth = 1.2;
    gfCtx.beginPath();
    gfCtx.moveTo(ex - 15, 228);
    gfCtx.lineTo(ex - 8, 226);
    gfCtx.moveTo(ex + 15, 228);
    gfCtx.lineTo(ex + 8, 230);
    gfCtx.stroke();

    gfCtx.fillStyle = '#040506';
    gfCtx.beginPath();
    gfCtx.arc(ex, 228, 4.6, 0, Math.PI * 2);
    gfCtx.fill();
    // Cold pinpoint wet glint
    gfCtx.fillStyle = 'rgba(220, 242, 235, 0.85)';
    gfCtx.beginPath();
    gfCtx.arc(ex - 1.5, 226.5, 1.4, 0, Math.PI * 2);
    gfCtx.fill();
  });

  // Gaunt sharp nasal bridge shadow & dark sunken nostrils
  const noseGrad = gfCtx.createLinearGradient(242, 236, 270, 294);
  noseGrad.addColorStop(0, 'rgba(34, 42, 40, 0.62)');
  noseGrad.addColorStop(0.5, 'rgba(218, 230, 222, 0.34)');
  noseGrad.addColorStop(1, 'rgba(26, 32, 30, 0.68)');
  gfCtx.fillStyle = noseGrad;
  gfCtx.beginPath();
  gfCtx.moveTo(256, 234);
  gfCtx.lineTo(244, 292);
  gfCtx.lineTo(268, 292);
  gfCtx.closePath();
  gfCtx.fill();
  gfCtx.fillStyle = 'rgba(8, 10, 10, 0.88)';
  gfCtx.beginPath();
  gfCtx.ellipse(249, 290, 4.2, 2.6, -0.25, 0, Math.PI * 2);
  gfCtx.ellipse(263, 290, 4.2, 2.6, 0.25, 0, Math.PI * 2);
  gfCtx.fill();

  // Slack parted mouth with cracked dried-blood & bruised cyan-crimson opera lip殘妆
  const mouthOuter = gfCtx.createRadialGradient(256, 338, 6, 256, 338, 42);
  mouthOuter.addColorStop(0, 'rgba(8, 3, 5, 0.99)');
  mouthOuter.addColorStop(0.52, 'rgba(88, 22, 28, 0.82)');
  mouthOuter.addColorStop(0.78, 'rgba(54, 26, 34, 0.42)');
  mouthOuter.addColorStop(1, 'rgba(48, 36, 42, 0)');
  gfCtx.fillStyle = mouthOuter;
  gfCtx.beginPath();
  gfCtx.ellipse(256, 338, 34, 24, 0, 0, Math.PI * 2);
  gfCtx.fill();

  gfCtx.fillStyle = '#040102';
  gfCtx.beginPath();
  gfCtx.ellipse(256, 338, 22, 15, 0.03, 0, Math.PI * 2);
  gfCtx.fill();

  // Subtle grim upper teeth ridge peeking inside dark mouth cavity + corner blood cracks
  gfCtx.fillStyle = 'rgba(182, 186, 174, 0.45)';
  for (let ti = -2; ti <= 2; ti++) {
    gfCtx.fillRect(253 + ti * 6, 326, 4.2, 5.5);
  }
  gfCtx.strokeStyle = 'rgba(78, 10, 14, 0.78)';
  gfCtx.lineWidth = 2.0;
  gfCtx.beginPath();
  gfCtx.moveTo(234, 338);
  gfCtx.lineTo(222, 345);
  gfCtx.moveTo(278, 338);
  gfCtx.lineTo(290, 346);
  gfCtx.stroke();

  // Back of head darkened underneath wet black hair cap
  gfCtx.fillStyle = '#050706';
  gfCtx.fillRect(0, 0, 102, 512);
  gfCtx.fillRect(410, 0, 102, 512);
  gfCtx.fillRect(0, 0, 512, 122);

  const ghostFaceMap = new THREE.CanvasTexture(gfCanvas);
  ghostFaceMap.colorSpace = THREE.SRGBColorSpace;
  ghostFaceMap.anisotropy = maxAnisotropy;

  // 13. Procedural 1999 Iron-Shell Tungsten Flashlight Reflector Cookie/Gobo (Soft Photorealistic Rings + Hot-Spot)
  const [fcCanvas, fcCtx] = createCanvas(256, 256);
  fcCtx.fillStyle = '#000000';
  fcCtx.fillRect(0, 0, 256, 256);

  const cx = 128;
  const cy = 128;
  // Smooth continuous incandescent parabolic falloff with subtle organic corona ridges
  const outerGrad = fcCtx.createRadialGradient(cx, cy, 4, cx, cy, 122);
  outerGrad.addColorStop(0.0, 'rgba(255, 252, 238, 1.0)');
  outerGrad.addColorStop(0.18, 'rgba(255, 246, 218, 0.94)');
  outerGrad.addColorStop(0.32, 'rgba(244, 224, 182, 0.72)');
  outerGrad.addColorStop(0.42, 'rgba(250, 232, 190, 0.78)');
  outerGrad.addColorStop(0.56, 'rgba(218, 194, 152, 0.50)');
  outerGrad.addColorStop(0.68, 'rgba(228, 204, 160, 0.54)');
  outerGrad.addColorStop(0.84, 'rgba(148, 130, 98, 0.18)');
  outerGrad.addColorStop(0.96, 'rgba(0, 0, 0, 0.0)');
  fcCtx.fillStyle = outerGrad;
  fcCtx.fillRect(0, 0, 256, 256);

  // Subtle off-center incandescent filament hot-spot asymmetry
  const filamentGrad = fcCtx.createRadialGradient(cx + 4, cy - 3, 2, cx + 2, cy - 1, 44);
  filamentGrad.addColorStop(0.0, 'rgba(255, 255, 246, 0.72)');
  filamentGrad.addColorStop(0.55, 'rgba(255, 238, 198, 0.28)');
  filamentGrad.addColorStop(1.0, 'rgba(255, 220, 165, 0.0)');
  fcCtx.fillStyle = filamentGrad;
  fcCtx.fillRect(0, 0, 256, 256);

  // Optically defocused subtle aluminum parabolic reflector rings & glass-lens dust
  fcCtx.save();
  fcCtx.filter = 'blur(4px)';
  const ringSpecs = [
    { r: 44, lw: 4.0, alpha: 0.09, dark: true },
    { r: 58, lw: 5.5, alpha: 0.13, dark: false },
    { r: 78, lw: 5.0, alpha: 0.10, dark: true },
    { r: 92, lw: 6.0, alpha: 0.11, dark: false },
  ];
  for (const ring of ringSpecs) {
    fcCtx.strokeStyle = ring.dark
      ? `rgba(22, 18, 12, ${ring.alpha})`
      : `rgba(255, 242, 206, ${ring.alpha})`;
    fcCtx.lineWidth = ring.lw;
    fcCtx.beginPath();
    fcCtx.arc(cx + 1.5, cy - 1, ring.r, 0, Math.PI * 2);
    fcCtx.stroke();
  }

  for (let d = 0; d < 24; d++) {
    const ang = rand() * Math.PI * 2;
    const rad = 16 + rand() * 84;
    const dx = cx + Math.cos(ang) * rad;
    const dy = cy + Math.sin(ang) * rad;
    fcCtx.fillStyle = `rgba(18, 14, 10, ${0.05 + rand() * 0.08})`;
    fcCtx.beginPath();
    fcCtx.ellipse(dx, dy, 2.0 + rand() * 5.0, 1.5 + rand() * 3.5, rand() * Math.PI, 0, Math.PI * 2);
    fcCtx.fill();
  }
  fcCtx.restore();

  // Smooth circular edge fade so SpotLight.map never bleeds a rectangular seam
  fcCtx.globalCompositeOperation = 'destination-in';
  const maskGrad = fcCtx.createRadialGradient(cx, cy, 86, cx, cy, 124);
  maskGrad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  maskGrad.addColorStop(0.82, 'rgba(255, 255, 255, 0.42)');
  maskGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  fcCtx.fillStyle = maskGrad;
  fcCtx.fillRect(0, 0, 256, 256);
  fcCtx.globalCompositeOperation = 'source-over';

  const flashlightCookieMap = new THREE.CanvasTexture(fcCanvas);
  flashlightCookieMap.colorSpace = THREE.SRGBColorSpace;
  flashlightCookieMap.wrapS = THREE.ClampToEdgeWrapping;
  flashlightCookieMap.wrapT = THREE.ClampToEdgeWrapping;
  flashlightCookieMap.anisotropy = maxAnisotropy;

  // 14. 1999 Vintage Chinese Iron-Shell Flashlight Ribbed Barrel Texture & Bump Map
  const [fbCanvas, fbCtx] = createCanvas(256, 256);
  const [fbbCanvas, fbbCtx] = createCanvas(256, 256);

  // Brushed vintage chrome-nickel steel base with subtle cylindrical sheen
  const barrelGrad = fbCtx.createLinearGradient(0, 0, 256, 0);
  barrelGrad.addColorStop(0.0, '#78827e');
  barrelGrad.addColorStop(0.22, '#aeb8b2');
  barrelGrad.addColorStop(0.48, '#d0d8d2');
  barrelGrad.addColorStop(0.75, '#96a09a');
  barrelGrad.addColorStop(1.0, '#78827e');
  fbCtx.fillStyle = barrelGrad;
  fbCtx.fillRect(0, 0, 256, 256);

  fbbCtx.fillStyle = '#808080';
  fbbCtx.fillRect(0, 0, 256, 256);

  // Stamped horizontal grip ribs across middle/lower barrel (classic 1999 iron-shell pattern)
  for (let y = 24; y < 232; y += 10) {
    if (y > 46 && y < 86) continue;
    fbCtx.fillStyle = 'rgba(28, 34, 32, 0.44)';
    fbCtx.fillRect(0, y, 256, 3);
    fbCtx.fillStyle = 'rgba(235, 242, 238, 0.36)';
    fbCtx.fillRect(0, y + 3, 256, 2);

    fbbCtx.fillStyle = '#323232';
    fbbCtx.fillRect(0, y, 256, 3);
    fbbCtx.fillStyle = '#d4d4d4';
    fbbCtx.fillRect(0, y + 3, 256, 3);
  }

  // Subtle vertical knurling & stamped seam lines
  for (let x = 0; x < 256; x += 6) {
    fbCtx.fillStyle = x % 12 === 0 ? 'rgba(255, 255, 255, 0.08)' : 'rgba(20, 24, 22, 0.10)';
    fbCtx.fillRect(x, 90, 2, 134);
    fbbCtx.fillStyle = x % 12 === 0 ? '#a2a2a2' : '#5e5e5e';
    fbbCtx.fillRect(x, 90, 2, 134);
  }

  // Classic 1999 weathered crimson-and-brass brand collar band near upper barrel
  fbCtx.fillStyle = '#75231d';
  fbCtx.fillRect(0, 52, 256, 28);
  fbCtx.fillStyle = '#d2aa58';
  fbCtx.fillRect(0, 50, 256, 3);
  fbCtx.fillRect(0, 79, 256, 3);

  // Subtle worn specular scratches & aged oxidation flecks
  for (let s = 0; s < 55; s++) {
    const sx = rand() * 256;
    const sy = rand() * 256;
    const sw = 4 + rand() * 26;
    fbCtx.fillStyle = rand() > 0.5 ? 'rgba(244, 248, 244, 0.16)' : 'rgba(34, 28, 22, 0.22)';
    fbCtx.fillRect(sx, sy, sw, 1.2);
  }

  const flashlightBarrelMap = new THREE.CanvasTexture(fbCanvas);
  flashlightBarrelMap.colorSpace = THREE.SRGBColorSpace;
  flashlightBarrelMap.wrapS = THREE.RepeatWrapping;
  flashlightBarrelMap.wrapT = THREE.ClampToEdgeWrapping;
  flashlightBarrelMap.anisotropy = maxAnisotropy;

  const flashlightBarrelBump = new THREE.CanvasTexture(fbbCanvas);
  flashlightBarrelBump.wrapS = THREE.RepeatWrapping;
  flashlightBarrelBump.wrapT = THREE.ClampToEdgeWrapping;
  flashlightBarrelBump.anisotropy = maxAnisotropy;

  // 15. 512x512 天台裸露混凝土（含雨水冲刷痕、模板拼缝、蜂窝麻面与钢筋锈迹）+ 切线法线贴图
  const [ccCanvas, ccCtx] = createCanvas(512, 512);
  const [ccbCanvas, ccbCtx] = createCanvas(256, 256);
  ccbCtx.scale(0.5, 0.5);

  ccCtx.fillStyle = '#6c7067';
  ccCtx.fillRect(0, 0, 512, 512);
  ccbCtx.fillStyle = '#8a8a8a';
  ccbCtx.fillRect(0, 0, 512, 512);

  // 骨料麻面 & 粗颗粒砂浆起伏
  for (let i = 0; i < 2200; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const s = 1.0 + rand() * 3.8;
    const tone = 78 + Math.floor(rand() * 54);
    ccCtx.fillStyle = `rgba(${tone},${tone + 3},${tone - 2},${(0.18 + rand() * 0.30).toFixed(2)})`;
    ccCtx.fillRect(x, y, s, s);
    const b = Math.floor(110 + rand() * 72);
    ccbCtx.fillStyle = `rgb(${b},${b},${b})`;
    ccbCtx.fillRect(x, y, s, s);
  }

  // 雨水自模板缝下淌的竖直暗痕
  for (let i = 0; i < 42; i++) {
    const x = rand() * 512;
    const w = 3 + rand() * 14;
    const h = 110 + rand() * 380;
    const streak = ccCtx.createLinearGradient(x, 0, x, h);
    streak.addColorStop(0, `rgba(24, 28, 24, ${(0.18 + rand() * 0.18).toFixed(2)})`);
    streak.addColorStop(1, 'rgba(24, 28, 24, 0)');
    ccCtx.fillStyle = streak;
    ccCtx.fillRect(x, 0, w, h);
    ccbCtx.fillStyle = 'rgba(70,70,70,0.42)';
    ccbCtx.fillRect(x, 0, w, h);
  }

  // 水平模板拼缝 + 对拉螺栓凹孔 + 蜂窝麻面孔洞
  ccCtx.strokeStyle = 'rgba(34, 38, 34, 0.56)';
  ccCtx.lineWidth = 3.2;
  ccbCtx.strokeStyle = '#323232';
  ccbCtx.lineWidth = 4.2;
  [128, 336].forEach((sy) => {
    ccCtx.beginPath();
    ccCtx.moveTo(0, sy);
    ccCtx.lineTo(512, sy);
    ccCtx.stroke();
    ccbCtx.beginPath();
    ccbCtx.moveTo(0, sy);
    ccbCtx.lineTo(512, sy);
    ccbCtx.stroke();
  });
  for (let i = 0; i < 90; i++) {
    const px = rand() * 512;
    const py = rand() * 512;
    const pr = 1.2 + rand() * 4.6;
    ccCtx.fillStyle = `rgba(20, 23, 20, ${(0.34 + rand() * 0.42).toFixed(2)})`;
    ccCtx.beginPath();
    ccCtx.arc(px, py, pr, 0, Math.PI * 2);
    ccCtx.fill();
    ccbCtx.fillStyle = '#343434';
    ccbCtx.beginPath();
    ccbCtx.arc(px, py, pr, 0, Math.PI * 2);
    ccbCtx.fill();
  }

  // 钢筋锈迹渗出的赭红
  for (let i = 0; i < 16; i++) {
    const rx = rand() * 512;
    const ry = 80 + rand() * 420;
    const rr = 14 + rand() * 42;
    const rust = ccCtx.createRadialGradient(rx, ry, 2, rx, ry, rr);
    rust.addColorStop(0, `rgba(116, 56, 32, ${(0.24 + rand() * 0.22).toFixed(2)})`);
    rust.addColorStop(1, 'rgba(116, 56, 32, 0)');
    ccCtx.fillStyle = rust;
    ccCtx.fillRect(rx - rr, ry - rr, rr * 2, rr * 2);
  }

  const concreteMap = new THREE.CanvasTexture(ccCanvas);
  concreteMap.colorSpace = THREE.SRGBColorSpace;
  concreteMap.wrapS = THREE.RepeatWrapping;
  concreteMap.wrapT = THREE.RepeatWrapping;
  concreteMap.anisotropy = maxAnisotropy;

  const concreteBump = new THREE.CanvasTexture(ccbCanvas);
  concreteBump.wrapS = THREE.RepeatWrapping;
  concreteBump.wrapT = THREE.RepeatWrapping;
  concreteBump.anisotropy = maxAnisotropy;

  const concreteNormalMap = createNormalMapFromHeightCanvas(
    ccbCanvas,
    ccbCtx,
    2.5,
    true,
    true,
    maxAnisotropy,
    scratchHeight
  );

  // 16. 512x512 1999 老式木地板（红棕漆面剥落、错缝拼板、木纹纤维与切线法线）
  const [rwCanvas, rwCtx] = createCanvas(512, 512);
  const [rwbCanvas, rwbCtx] = createCanvas(256, 256);
  rwbCtx.scale(0.5, 0.5);
  rwCtx.fillStyle = '#452a1b';
  rwCtx.fillRect(0, 0, 512, 512);
  rwbCtx.fillStyle = '#888888';
  rwbCtx.fillRect(0, 0, 512, 512);

  const plankRows = 8;
  const plankH = 512 / plankRows;
  for (let row = 0; row < plankRows; row++) {
    const py = row * plankH;
    const seamX = ((row % 2) * 256 + 76 + Math.floor(rand() * 96)) % 512;
    // Two staggered planks per row with subtle natural tone & varnish wear variation
    const segments: [number, number][] = [
      [0, seamX],
      [seamX, 512 - seamX],
    ];
    for (const [sx, sw] of segments) {
      if (sw <= 2) continue;
      const toneShift = Math.floor((rand() - 0.5) * 24);
      const rCol = 69 + toneShift;
      const gCol = 42 + Math.floor(toneShift * 0.62);
      const bCol = 26 + Math.floor(toneShift * 0.42);
      rwCtx.fillStyle = `rgb(${rCol}, ${gCol}, ${bCol})`;
      rwCtx.fillRect(sx, py + 2, sw, plankH - 4);

      const baseH = 132 + Math.floor((rand() - 0.5) * 16);
      rwbCtx.fillStyle = `rgb(${baseH},${baseH},${baseH})`;
      rwbCtx.fillRect(sx, py + 2, sw, plankH - 4);

      // Authentic wavy wood-grain fibers & subtle varnish wear
      const grainCount = 16;
      for (let g = 0; g < grainCount; g++) {
        const gy = py + 4 + (g / grainCount) * (plankH - 8);
        const darkGrain = rand() > 0.44;
        rwCtx.strokeStyle = darkGrain ? 'rgba(26, 13, 7, 0.28)' : 'rgba(128, 84, 52, 0.18)';
        rwCtx.lineWidth = 1.0 + rand() * 1.4;
        rwCtx.beginPath();
        rwCtx.moveTo(sx, gy);
        const waveAmp = 1.2 + rand() * 2.2;
        const phase = rand() * Math.PI * 2;
        for (let wx = sx + 24; wx <= sx + sw; wx += 24) {
          rwCtx.lineTo(Math.min(sx + sw, wx), gy + Math.sin(wx * 0.032 + phase) * waveAmp);
        }
        rwCtx.stroke();

        rwbCtx.strokeStyle = darkGrain ? 'rgba(98,98,98,0.45)' : 'rgba(156,156,156,0.35)';
        rwbCtx.lineWidth = 1.2;
        rwbCtx.stroke();
      }

      // Occasional dark wood knot
      if (rand() > 0.58 && sw > 80) {
        const kx = sx + 24 + rand() * (sw - 48);
        const ky = py + 14 + rand() * (plankH - 28);
        rwCtx.fillStyle = 'rgba(24, 12, 7, 0.52)';
        rwCtx.beginPath();
        rwCtx.ellipse(kx, ky, 9 + rand() * 7, 3.5 + rand() * 2.5, 0, 0, Math.PI * 2);
        rwCtx.fill();
        rwbCtx.fillStyle = '#585858';
        rwbCtx.beginPath();
        rwbCtx.ellipse(kx, ky, 9, 3.5, 0, 0, Math.PI * 2);
        rwbCtx.fill();
      }
    }

    // Deeply beveled plank horizontal & vertical staggered seams
    rwCtx.fillStyle = '#180d07';
    rwCtx.fillRect(0, py, 512, 3);
    rwCtx.fillRect(seamX, py, 3, plankH);
    // Subtle worn highlight lip along plank edge
    rwCtx.fillStyle = 'rgba(138, 92, 58, 0.18)';
    rwCtx.fillRect(0, py + 3, 512, 1.5);

    rwbCtx.fillStyle = '#202020';
    rwbCtx.fillRect(0, py, 512, 4);
    rwbCtx.fillRect(seamX, py, 4, plankH);
  }

  // Foot-traffic worn lacquer patches & floor dust
  for (let i = 0; i < 24; i++) {
    const dx = rand() * 512;
    const dy = rand() * 512;
    const dw = 24 + rand() * 64;
    const dh = 10 + rand() * 26;
    rwCtx.fillStyle = rand() > 0.5 ? 'rgba(20, 12, 7, 0.16)' : 'rgba(136, 98, 68, 0.10)';
    rwCtx.fillRect(dx, dy, dw, dh);
  }

  const roomWoodMap = new THREE.CanvasTexture(rwCanvas);
  roomWoodMap.colorSpace = THREE.SRGBColorSpace;
  roomWoodMap.wrapS = THREE.RepeatWrapping;
  roomWoodMap.wrapT = THREE.RepeatWrapping;
  roomWoodMap.anisotropy = maxAnisotropy;

  const woodNormalMap = createNormalMapFromHeightCanvas(
    rwbCanvas,
    rwbCtx,
    2.8,
    true,
    true,
    maxAnisotropy,
    scratchHeight
  );

  // 17. 1999 厨房/公共浴室潮湿白绿小瓷砖
  const [rtCanvas, rtCtx] = createCanvas(256, 256);
  rtCtx.fillStyle = '#5f6f66';
  rtCtx.fillRect(0, 0, 256, 256);
  const tileStep = 32;
  for (let ty = 0; ty < 256; ty += tileStep) {
    for (let tx = 0; tx < 256; tx += tileStep) {
      const shade = 148 + Math.floor((rand() - 0.5) * 26);
      rtCtx.fillStyle = `rgb(${shade - 12}, ${shade}, ${shade - 8})`;
      rtCtx.fillRect(tx + 2, ty + 2, tileStep - 3, tileStep - 3);
      if (rand() > 0.72) {
        rtCtx.fillStyle = 'rgba(34, 48, 38, 0.26)';
        rtCtx.fillRect(tx + 2, ty + tileStep - 10, tileStep - 3, 8);
      }
    }
  }
  for (let i = 0; i < 16; i++) {
    const gx = rand() * 256;
    const gy = rand() * 256;
    const gr = 10 + rand() * 24;
    const grime = rtCtx.createRadialGradient(gx, gy, 2, gx, gy, gr);
    grime.addColorStop(0, 'rgba(26, 36, 28, 0.42)');
    grime.addColorStop(1, 'rgba(26, 36, 28, 0)');
    rtCtx.fillStyle = grime;
    rtCtx.fillRect(gx - gr, gy - gr, gr * 2, gr * 2);
  }
  const roomTileMap = new THREE.CanvasTexture(rtCanvas);
  roomTileMap.colorSpace = THREE.SRGBColorSpace;
  roomTileMap.wrapS = THREE.RepeatWrapping;
  roomTileMap.wrapT = THREE.RepeatWrapping;
  roomTileMap.anisotropy = maxAnisotropy;

  // 18. 512x512 1999 室内发黄起皮老墙皮（带淡暗条纹、墙顶阴角 AO、返潮黑霉斑与老式红木踢脚线）
  const [rpCanvas, rpCtx] = createCanvas(512, 512);
  rpCtx.fillStyle = '#978b6b';
  rpCtx.fillRect(0, 0, 512, 512);
  for (let x = 0; x < 512; x += 24) {
    rpCtx.fillStyle = 'rgba(64, 56, 38, 0.08)';
    rpCtx.fillRect(x, 0, 9, 464);
  }
  // Top ceiling AO + lower rising damp AO above wooden skirting
  const rpTopAo = rpCtx.createLinearGradient(0, 0, 0, 68);
  rpTopAo.addColorStop(0, 'rgba(24, 21, 14, 0.52)');
  rpTopAo.addColorStop(1, 'rgba(24, 21, 14, 0)');
  rpCtx.fillStyle = rpTopAo;
  rpCtx.fillRect(0, 0, 512, 68);

  const rpBotAo = rpCtx.createLinearGradient(0, 390, 0, 468);
  rpBotAo.addColorStop(0, 'rgba(18, 22, 15, 0)');
  rpBotAo.addColorStop(1, 'rgba(14, 18, 12, 0.62)');
  rpCtx.fillStyle = rpBotAo;
  rpCtx.fillRect(0, 390, 512, 78);

  // Peeling plaster blisters & mold colonies
  for (let i = 0; i < 65; i++) {
    const mx = rand() * 512;
    const my = rand() * 454;
    const mr = 14 + rand() * 48;
    const mold = rpCtx.createRadialGradient(mx, my, 3, mx, my, mr);
    mold.addColorStop(0, rand() > 0.35 ? 'rgba(34, 38, 26, 0.34)' : 'rgba(184, 174, 140, 0.24)');
    mold.addColorStop(1, 'rgba(34, 38, 26, 0)');
    rpCtx.fillStyle = mold;
    rpCtx.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
  }
  for (let i = 0; i < 18; i++) {
    const px = rand() * 512;
    const py = 40 + rand() * 380;
    const pw = 12 + rand() * 30;
    const ph = 8 + rand() * 22;
    rpCtx.fillStyle = 'rgba(84, 76, 58, 0.55)';
    rpCtx.fillRect(px, py, pw, ph);
    rpCtx.strokeStyle = 'rgba(216, 208, 178, 0.45)';
    rpCtx.lineWidth = 1.6;
    rpCtx.strokeRect(px, py, pw, ph);
  }
  // Wooden skirting board along bottom with top bevel trim
  rpCtx.fillStyle = '#332014';
  rpCtx.fillRect(0, 464, 512, 48);
  rpCtx.fillStyle = '#4c3220';
  rpCtx.fillRect(0, 464, 512, 5);
  rpCtx.fillStyle = '#1b100a';
  rpCtx.fillRect(0, 469, 512, 3);
  const roomPlasterMap = new THREE.CanvasTexture(rpCanvas);
  roomPlasterMap.colorSpace = THREE.SRGBColorSpace;
  roomPlasterMap.wrapS = THREE.RepeatWrapping;
  roomPlasterMap.wrapT = THREE.ClampToEdgeWrapping;
  roomPlasterMap.anisotropy = maxAnisotropy;

  // 19. 512x512 404 / 603 烟熏龟裂焦炭墙面与焦黑过火地板
  const [rbCanvas, rbCtx] = createCanvas(512, 512);
  rbCtx.fillStyle = '#231f1d';
  rbCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 130; i++) {
    const sx = rand() * 512;
    const sy = rand() * 512;
    const sr = 18 + rand() * 64;
    const soot = rbCtx.createRadialGradient(sx, sy, 3, sx, sy, sr);
    soot.addColorStop(
      0,
      rand() > 0.72 ? 'rgba(92, 38, 24, 0.34)' : rand() > 0.35 ? 'rgba(8, 8, 8, 0.62)' : 'rgba(54, 48, 44, 0.32)'
    );
    soot.addColorStop(1, 'rgba(8, 8, 8, 0)');
    rbCtx.fillStyle = soot;
    rbCtx.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
  }
  // Alligatoring charcoal blister scales & branching scorched plaster fissures
  for (let i = 0; i < 160; i++) {
    const bx = rand() * 512;
    const by = rand() * 512;
    const bw = 6 + rand() * 14;
    const bh = 5 + rand() * 12;
    rbCtx.fillStyle = rand() > 0.5 ? 'rgba(12, 11, 10, 0.56)' : 'rgba(66, 56, 48, 0.24)';
    rbCtx.fillRect(bx, by, bw, bh);
  }
  for (let c = 0; c < 34; c++) {
    let cx2 = rand() * 512;
    let cy2 = rand() * 512;
    rbCtx.strokeStyle = c % 3 === 0 ? 'rgba(148, 108, 84, 0.32)' : 'rgba(7, 6, 6, 0.78)';
    rbCtx.lineWidth = c % 3 === 0 ? 1.4 : 2.2;
    rbCtx.beginPath();
    rbCtx.moveTo(cx2, cy2);
    for (let s = 0; s < 5; s++) {
      cx2 += (rand() - 0.5) * 62;
      cy2 += (rand() - 0.5) * 62;
      rbCtx.lineTo(cx2, cy2);
    }
    rbCtx.stroke();
  }
  const roomBurntMap = new THREE.CanvasTexture(rbCanvas);
  roomBurntMap.colorSpace = THREE.SRGBColorSpace;
  roomBurntMap.wrapS = THREE.RepeatWrapping;
  roomBurntMap.wrapT = THREE.RepeatWrapping;
  roomBurntMap.anisotropy = maxAnisotropy;

  // Photo plaster override: keep the procedural trio as fallback, but once the photo
  // maps are adopted the canvas copies are disposed immediately (they are never sampled).
  const resolvedWallMap = wallSurface?.albedo ?? wallMap;
  const resolvedWallRoughnessMap = wallSurface?.roughness ?? wallRoughnessMap;
  const resolvedWallNormalMap = wallSurface?.normal ?? wallNormalMap;
  if (wallSurface) {
    wallMap.dispose();
    wallRoughnessMap.dispose();
    wallNormalMap.dispose();
  }

  return {
    terrazzoMap,
    terrazzoBump,
    terrazzoRoughnessMap,
    terrazzoNormalMap,
    wallMap: resolvedWallMap,
    wallBump,
    wallRoughnessMap: resolvedWallRoughnessMap,
    wallNormalMap: resolvedWallNormalMap,
    hazardSignMap,
    coupletMap,
    doorPlaqueMap,
    contactShadowMap,
    bulletinBoardMap,
    stairStencilMap,
    abyssFadeMap,
    batteryLabelMap,
    ghostShroudMap,
    ghostFaceMap,
    flashlightCookieMap,
    flashlightBarrelMap,
    flashlightBarrelBump,
    concreteMap,
    concreteBump,
    concreteNormalMap,
    roomWoodMap,
    woodNormalMap,
    roomTileMap,
    roomPlasterMap,
    roomBurntMap,
    unitPlaques,
    decals,
    ready: decalPending.length > 0 ? Promise.all(decalPending).then(() => undefined) : Promise.resolve(),
    allTextures: [
      terrazzoMap,
      terrazzoBump,
      terrazzoRoughnessMap,
      terrazzoNormalMap,
      resolvedWallMap,
      wallBump,
      resolvedWallRoughnessMap,
      resolvedWallNormalMap,
      hazardSignMap,
      coupletMap,
      doorPlaqueMap,
      contactShadowMap,
      bulletinBoardMap,
      stairStencilMap,
      abyssFadeMap,
      batteryLabelMap,
      ghostShroudMap,
      ghostFaceMap,
      flashlightCookieMap,
      flashlightBarrelMap,
      flashlightBarrelBump,
      concreteMap,
      concreteBump,
      concreteNormalMap,
      roomWoodMap,
      woodNormalMap,
      roomTileMap,
      roomPlasterMap,
      roomBurntMap,
      ...(Object.keys(unitPlaques) as ResidentUnitId[]).map((k) => unitPlaques[k]),
      decals.fuNormal,
      decals.fuInverted,
      decals.fuBlood,
      decals.fuMourning,
      decals.chunlianFaded,
      decals.chunlianMourning,
      decals.chunlianBlood,
      decals.posterSafetyNormal,
      decals.posterSafetyBurnt,
      decals.noticeNormal,
      decals.noticeFakeBlackstamp,
      decals.koupi['疏通'],
      decals.koupi['开锁'],
      decals.koupi['办证'],
      decals.koupi['家电'],
    ],
    dispose: () => {
      terrazzoMap.dispose();
      terrazzoBump.dispose();
      terrazzoRoughnessMap.dispose();
      terrazzoNormalMap.dispose();
      resolvedWallMap.dispose();
      wallBump.dispose();
      resolvedWallRoughnessMap.dispose();
      resolvedWallNormalMap.dispose();
      hazardSignMap.dispose();
      coupletMap.dispose();
      doorPlaqueMap.dispose();
      contactShadowMap.dispose();
      bulletinBoardMap.dispose();
      stairStencilMap.dispose();
      abyssFadeMap.dispose();
      batteryLabelMap.dispose();
      ghostShroudMap.dispose();
      ghostFaceMap.dispose();
      flashlightCookieMap.dispose();
      flashlightBarrelMap.dispose();
      flashlightBarrelBump.dispose();
      concreteMap.dispose();
      concreteBump.dispose();
      concreteNormalMap.dispose();
      roomWoodMap.dispose();
      woodNormalMap.dispose();
      roomTileMap.dispose();
      roomPlasterMap.dispose();
      roomBurntMap.dispose();
      (Object.keys(unitPlaques) as ResidentUnitId[]).forEach((k) => unitPlaques[k].dispose());
      decals.fuNormal.dispose();
      decals.fuInverted.dispose();
      decals.fuBlood.dispose();
      decals.fuMourning.dispose();
      decals.chunlianFaded.dispose();
      decals.chunlianMourning.dispose();
      decals.chunlianBlood.dispose();
      decals.posterSafetyNormal.dispose();
      decals.posterSafetyBurnt.dispose();
      decals.noticeNormal.dispose();
      decals.noticeFakeBlackstamp.dispose();
      decals.koupi['疏通'].dispose();
      decals.koupi['开锁'].dispose();
      decals.koupi['办证'].dispose();
      decals.koupi['家电'].dispose();
    },
  };
}

/**
 * Dynamic enamel room door plaque texture (e.g. "203 厨房", "3F 总配电房", "404 室") for zero-minimap navigation.
 */
export function createDynamicPlaqueTexture(
  code: string,
  maxAnisotropy: number,
  is404 = false
): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(512, 192);
  ctx.fillStyle = is404 ? '#420d0b' : '#122c1e';
  ctx.fillRect(0, 0, 512, 192);
  ctx.fillStyle = 'rgba(72, 34, 18, 0.30)';
  ctx.fillRect(0, 0, 48, 36);
  ctx.fillRect(464, 156, 48, 36);
  ctx.strokeStyle = is404 ? '#f29b82' : '#e2cc90';
  ctx.lineWidth = 9;
  ctx.strokeRect(10, 10, 492, 172);
  const fontSize = code.length > 6 ? 56 : code.length > 4 ? 66 : code.length > 3 ? 76 : 96;
  ctx.font = `900 ${fontSize}px "Microsoft YaHei", "SimHei", "Noto Serif SC", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = is404 ? '#1e0403' : '#07140c';
  ctx.lineWidth = 7;
  ctx.strokeText(code, 256, 100, 460);
  ctx.fillStyle = is404 ? '#ffe8df' : '#fff8e8';
  ctx.fillText(code, 256, 100, 460);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = Math.max(maxAnisotropy, 4);
  return markReadableTextTexture(tex);
}

const WALL_PAINT_FONT_FAMILY = 'WallPaintBrush';
const WALL_PAINT_FONT_URL = new URL('../assets/fonts/WallPaintBrush.woff2', import.meta.url).href;
const WALL_PAINT_FONT_STACK = `"${WALL_PAINT_FONT_FAMILY}", "Ma Shan Zheng", "SimHei", "Microsoft YaHei", serif`;

interface PendingWallSignRedraw {
  redraw: () => void;
  detach: () => void;
}

let wallPaintFontLoaded = false;
let wallPaintFontPromise: Promise<boolean> | null = null;
const pendingWallSignRedraws = new Set<PendingWallSignRedraw>();

/**
 * Loads the bundled SIL OFL 1.1 ZhiMangXing subset ("WallPaintBrush") via FontFace,
 * registers it in `document.fonts`, and automatically repaints any wall sign textures
 * created before font load finished so they never stay stuck on a system fallback font.
 */
export function preloadWallPaintFont(): Promise<boolean> {
  if (wallPaintFontLoaded) return Promise.resolve(true);
  if (wallPaintFontPromise) return wallPaintFontPromise;
  if (typeof document === 'undefined' || typeof FontFace === 'undefined' || !('fonts' in document)) {
    return Promise.resolve(false);
  }

  wallPaintFontPromise = (async () => {
    try {
      const face = new FontFace(WALL_PAINT_FONT_FAMILY, `url("${WALL_PAINT_FONT_URL}") format("woff2")`, {
        style: 'normal',
        weight: '400',
        display: 'swap',
      });
      const loadedFace = await face.load();
      document.fonts.add(loadedFace);
      wallPaintFontLoaded = true;
      for (const entry of Array.from(pendingWallSignRedraws)) {
        entry.detach();
        entry.redraw();
      }
      pendingWallSignRedraws.clear();
      return true;
    } catch {
      return false;
    }
  })();

  return wallPaintFontPromise;
}

if (typeof window !== 'undefined' && typeof FontFace !== 'undefined') {
  void preloadWallPaintFont();
}

function registerWallSignFontRedraw(tex: THREE.CanvasTexture, redraw: () => void): void {
  if (wallPaintFontLoaded) return;
  const entry: PendingWallSignRedraw = {
    redraw: () => {
      redraw();
      tex.needsUpdate = true;
    },
    detach: () => {
      tex.removeEventListener('dispose', onDispose);
    },
  };
  const onDispose = () => {
    pendingWallSignRedraws.delete(entry);
    tex.removeEventListener('dispose', onDispose);
  };
  tex.addEventListener('dispose', onDispose);
  pendingWallSignRedraws.add(entry);
  void preloadWallPaintFont();
}

const WALL_SIGN_ARROWS = new Set(['↑', '↓', '←', '→', '↖', '↗', '↘', '↙']);

const WALL_ARROW_ANGLES: Record<string, number> = {
  '→': 0,
  '↘': Math.PI * 0.25,
  '↓': Math.PI * 0.5,
  '↙': Math.PI * 0.75,
  '←': Math.PI,
  '↖': -Math.PI * 0.75,
  '↑': -Math.PI * 0.5,
  '↗': -Math.PI * 0.25,
};

function hashWallSignSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 0x9e3779b9;
}

function createWallSignRng(seedText: string): () => number {
  let state = hashWallSignSeed(seedText);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface WallTextBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface BrushedWallLineOptions {
  text: string;
  centerX: number;
  centerY: number;
  maxWidth: number;
  baseFontSize: number;
  minFontSize: number;
  fontFamily: string;
  primaryColor: string;
  bleedColor: string;
  highlightColor: string;
  seepColor: string;
  seepWidth: number;
  strokeThicken?: number;
  arrowColor?: string;
  arrowHighlightColor?: string;
  arrowScale?: number;
  jitterX: number;
  jitterY: number;
  maxTilt: number;
  dripChance: number;
  minDripLength: number;
  maxDripLength: number;
  canvasHeight: number;
  rand: () => number;
}

function snapPixelGrid(value: number, step = 4): number {
  return Math.floor(value / step) * step;
}

/**
 * Paints a raw, wild, hand-brushed oil-paint directional arrow directly onto the wall canvas
 * (coarse multi-bristle shaft, asymmetrical sweeping arrowhead, dark plaster soak & splatters).
 */
function drawHandBrushedPaintArrow(
  ctx: CanvasRenderingContext2D,
  arrowChar: string,
  cx: number,
  cy: number,
  size: number,
  opts: {
    mainColor: string;
    bleedColor: string;
    highlightColor: string;
    seepColor: string;
    density: number;
    rand: () => number;
  }
): void {
  const { mainColor, bleedColor, highlightColor, seepColor, density, rand } = opts;
  const angle = (WALL_ARROW_ANGLES[arrowChar] ?? 0) + (rand() - 0.5) * 0.14;
  const halfLen = size * 0.44;
  const headSpread = size * 0.34;
  const headBack = size * 0.12;
  const shaftW = Math.max(8, size * 0.145);

  const bendY = (rand() - 0.5) * size * 0.08;
  const upperWingY = -headSpread * (0.9 + rand() * 0.22);
  const lowerWingY = headSpread * (0.88 + rand() * 0.24);
  const upperWingX = halfLen - headBack * (2.6 + rand() * 0.65);
  const lowerWingX = halfLen - headBack * (2.4 + rand() * 0.65);

  const traceArrowStrokes = (ox: number, oy: number) => {
    ctx.beginPath();
    ctx.moveTo(-halfLen + ox, bendY * 0.4 + oy);
    ctx.quadraticCurveTo(ox, bendY + oy, halfLen * 0.86 + ox, oy);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(upperWingX + ox, upperWingY + oy);
    ctx.quadraticCurveTo(halfLen * 0.48 + ox, upperWingY * 0.32 + oy, halfLen + ox, oy);
    ctx.quadraticCurveTo(halfLen * 0.44 + ox, lowerWingY * 0.3 + oy, lowerWingX + ox, lowerWingY + oy);
    ctx.stroke();
  };

  ctx.save();
  ctx.translate(Math.round(cx), Math.round(cy));
  ctx.rotate(angle);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Dark charcoal-brown plaster soak behind the heavy paint arrow
  ctx.strokeStyle = seepColor;
  ctx.lineWidth = shaftW + 9;
  ctx.globalAlpha = density * 0.62;
  traceArrowStrokes(2, 3);

  // Porous brush bleed
  ctx.strokeStyle = bleedColor;
  ctx.lineWidth = shaftW + 4;
  ctx.globalAlpha = density * 0.44;
  traceArrowStrokes(-2, 2);

  // Main coarse multi-bristle paint pass
  ctx.strokeStyle = mainColor;
  ctx.lineWidth = shaftW;
  ctx.globalAlpha = density;
  traceArrowStrokes(0, 0);

  // Secondary ragged bristle drag along shaft & flared tail hairs
  ctx.lineWidth = Math.max(3, shaftW * 0.38);
  ctx.globalAlpha = density * 0.72;
  for (let b = -1; b <= 1; b += 1) {
    const tailExtend = halfLen + 4 + rand() * (size * 0.12);
    const by = b * (shaftW * 0.34) + (rand() - 0.5) * 2;
    ctx.beginPath();
    ctx.moveTo(-tailExtend, by + bendY * 0.3);
    ctx.lineTo(halfLen * 0.55, by * 0.6 + bendY * 0.5);
    ctx.stroke();
  }

  // Impasto highlight ridge
  ctx.strokeStyle = highlightColor;
  ctx.lineWidth = Math.max(3, shaftW * 0.34);
  ctx.globalAlpha = density * 0.38;
  traceArrowStrokes(-1, -2);

  // Paint flick splatters near the arrow tip
  ctx.fillStyle = mainColor;
  for (let s = 0; s < 4; s += 1) {
    const sx = snapPixelGrid(halfLen * (0.2 + rand() * 0.95), 2);
    const sy = snapPixelGrid((rand() - 0.5) * headSpread * 2.1, 2);
    const sr = rand() < 0.4 ? 4 : 3;
    ctx.globalAlpha = density * (0.45 + rand() * 0.35);
    ctx.fillRect(sx, sy, sr, sr);
  }

  ctx.restore();
}

/**
 * Paints an irregular hand-dabbed paint dot for `·` separators so no system fallback font appears.
 */
function drawHandBrushedDot(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  opts: {
    mainColor: string;
    highlightColor: string;
    seepColor: string;
    density: number;
    rand: () => number;
  }
): void {
  const { mainColor, highlightColor, seepColor, density, rand } = opts;
  const rx = Math.max(5, size * (0.095 + rand() * 0.025));
  const ry = Math.max(5, size * (0.085 + rand() * 0.025));

  ctx.save();
  ctx.translate(Math.round(cx), Math.round(cy));
  ctx.rotate((rand() - 0.5) * 0.6);

  ctx.fillStyle = seepColor;
  ctx.globalAlpha = density * 0.58;
  ctx.beginPath();
  ctx.ellipse(2, 2, rx + 3, ry + 3, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = mainColor;
  ctx.globalAlpha = density;
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = highlightColor;
  ctx.globalAlpha = density * 0.34;
  ctx.beginPath();
  ctx.ellipse(-1, -2, rx * 0.55, ry * 0.48, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawBrushedWallLine(
  ctx: CanvasRenderingContext2D,
  opts: BrushedWallLineOptions
): WallTextBounds {
  const {
    text,
    centerX,
    centerY,
    maxWidth,
    baseFontSize,
    minFontSize,
    fontFamily,
    primaryColor,
    bleedColor,
    highlightColor,
    seepColor,
    seepWidth,
    strokeThicken = 2.4,
    arrowColor,
    arrowHighlightColor,
    arrowScale = 1.15,
    jitterX,
    jitterY,
    maxTilt,
    dripChance,
    minDripLength,
    maxDripLength,
    canvasHeight,
    rand,
  } = opts;

  const makeFont = (size: number) => `400 ${size}px ${fontFamily}`;
  const chars = Array.from(text);

  const measureCharWidth = (ch: string, size: number): number => {
    if (ch === ' ') return size * 0.24;
    if (WALL_SIGN_ARROWS.has(ch)) return size * arrowScale * 0.96;
    if (ch === '·') return size * 0.42;
    ctx.font = makeFont(size);
    return Math.max(ctx.measureText(ch).width, size * 0.42);
  };

  let fontSize = baseFontSize;
  const computeTotalWidth = (size: number): { widths: number[]; spacing: number; total: number } => {
    const widths = chars.map((ch) => measureCharWidth(ch, size));
    const spacing = Math.max(2, Math.round(size * 0.04));
    const total =
      widths.reduce((sum, w) => sum + w, 0) + Math.max(0, chars.length - 1) * spacing;
    return { widths, spacing, total };
  };

  let layout = computeTotalWidth(fontSize);
  if (layout.total > maxWidth && layout.total > 0) {
    fontSize = Math.max(minFontSize, Math.floor((fontSize * maxWidth) / layout.total));
    layout = computeTotalWidth(fontSize);
  }

  ctx.font = makeFont(fontSize);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  let cursorX = centerX - layout.total / 2;
  const dripSeeds: Array<{ x: number; y: number; color: string; seep: string; heavy: boolean }> = [];

  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    const cw = layout.widths[i];
    const gx = cursorX + cw * 0.5;
    cursorX += cw + layout.spacing;

    if (ch.trim().length === 0) continue;

    const dx = Math.round((rand() - 0.5) * 2 * jitterX);
    const dy = Math.round((rand() - 0.5) * 2 * jitterY);
    const density = 0.88 + rand() * 0.11;

    if (WALL_SIGN_ARROWS.has(ch)) {
      const aColor = arrowColor ?? primaryColor;
      const aHighlight = arrowHighlightColor ?? '#f57c60';
      drawHandBrushedPaintArrow(ctx, ch, gx + dx, centerY + dy, fontSize * arrowScale, {
        mainColor: aColor,
        bleedColor: aColor,
        highlightColor: aHighlight,
        seepColor,
        density,
        rand,
      });
      if (rand() < Math.min(0.85, dripChance + 0.35)) {
        dripSeeds.push({
          x: snapPixelGrid(gx + dx + (rand() - 0.5) * cw * 0.35, 3),
          y: snapPixelGrid(centerY + dy + fontSize * 0.28, 3),
          color: aColor,
          seep: seepColor,
          heavy: true,
        });
      }
      continue;
    }

    if (ch === '·') {
      drawHandBrushedDot(ctx, gx + dx, centerY + dy, fontSize, {
        mainColor: primaryColor,
        highlightColor,
        seepColor,
        density,
        rand,
      });
      continue;
    }

    const tilt = (rand() - 0.5) * 2 * maxTilt;

    ctx.save();
    ctx.font = makeFont(fontSize);
    ctx.translate(Math.round(gx + dx), Math.round(centerY + dy));
    ctx.rotate(tilt);

    // Restrained dark charcoal-brown pigment soak into porous plaster (high local contrast at 270p)
    ctx.lineWidth = seepWidth;
    ctx.strokeStyle = seepColor;
    ctx.globalAlpha = density * 0.62;
    ctx.strokeText(ch, 1, 3);
    ctx.globalAlpha = density * 0.4;
    ctx.strokeText(ch, -1, 1);

    // Porous wall brush bleed & coarse edge spread
    ctx.globalAlpha = density * 0.42;
    ctx.fillStyle = bleedColor;
    ctx.fillText(ch, -2, 2);
    ctx.fillText(ch, 2, 0);

    // Thick oil-paint calligraphic body (reinforced strokes survive 270p NearestFilter)
    ctx.globalAlpha = density;
    ctx.fillStyle = primaryColor;
    if (strokeThicken > 0) {
      ctx.lineWidth = strokeThicken;
      ctx.strokeStyle = primaryColor;
      ctx.strokeText(ch, 0, 0);
    }
    ctx.fillText(ch, 0, 0);

    // Impasto upper bristle highlight ridge
    ctx.globalAlpha = density * 0.34;
    ctx.fillStyle = highlightColor;
    ctx.fillText(ch, 0, -2);

    ctx.restore();

    // Occasional paint flick micro-splatters right beside vigorous brush strokes
    if (rand() < 0.38) {
      ctx.fillStyle = primaryColor;
      const sx = snapPixelGrid(gx + dx + (rand() - 0.5) * cw * 0.9, 3);
      const sy = snapPixelGrid(centerY + dy + (rand() - 0.5) * fontSize * 0.85, 3);
      ctx.globalAlpha = 0.5 + rand() * 0.32;
      ctx.fillRect(sx, sy, rand() < 0.45 ? 4 : 3, 3);
    }

    if (rand() < dripChance) {
      dripSeeds.push({
        x: snapPixelGrid(gx + dx + (rand() - 0.5) * cw * 0.46, 3),
        y: snapPixelGrid(centerY + dy + fontSize * 0.3, 3),
        color: primaryColor,
        seep: seepColor,
        heavy: rand() < 0.42,
      });
    }
  }

  // Long, heavy dried oil-paint drips hanging directly off painted strokes
  for (const drip of dripSeeds) {
    const maxAllowed = Math.max(12, canvasHeight - drip.y - 12);
    const targetLen = drip.heavy
      ? minDripLength + (maxDripLength - minDripLength) * (0.55 + rand() * 0.45)
      : minDripLength + (maxDripLength - minDripLength) * (rand() * 0.55);
    const dripLen = Math.min(Math.max(12, snapPixelGrid(targetLen, 3)), maxAllowed);
    const baseW = drip.heavy ? (rand() < 0.5 ? 6 : 5) : 4;

    let runX = drip.x;
    for (let dy = 0; dy < dripLen; dy += 3) {
      const progress = dy / dripLen;
      if (dy >= 12 && rand() < 0.24) {
        runX += rand() < 0.5 ? -1 : 1;
      }
      const segW = Math.max(3, Math.round(baseW * (1 - progress * 0.36)));

      // Subtle dark soak behind the paint run
      ctx.fillStyle = drip.seep;
      ctx.globalAlpha = 0.36 * (1 - progress * 0.45);
      ctx.fillRect(runX - 1, drip.y + dy + 1, segW + 2, 4);

      // Thick glossy-dried paint run
      ctx.fillStyle = drip.color;
      ctx.globalAlpha = 0.82 * (1 - progress * 0.42);
      ctx.fillRect(runX, drip.y + dy, segW, 3);
    }

    // Swollen dried teardrop bead pooled at bottom of drip
    const beadW = baseW + 2;
    const beadH = baseW + 3;
    ctx.fillStyle = drip.seep;
    ctx.globalAlpha = 0.42;
    ctx.fillRect(runX - 2, drip.y + dripLen - 1, beadW + 2, beadH + 1);
    ctx.fillStyle = drip.color;
    ctx.globalAlpha = 0.78;
    ctx.fillRect(runX - 1, drip.y + dripLen - 2, beadW, beadH);
  }
  ctx.globalAlpha = 1;

  return {
    left: Math.max(12, snapPixelGrid(centerX - layout.total / 2 - 16, 4)),
    right: Math.min(ctx.canvas.width - 12, snapPixelGrid(centerX + layout.total / 2 + 16, 4)),
    top: Math.max(12, snapPixelGrid(centerY - fontSize * 0.62, 4)),
    bottom: Math.min(ctx.canvas.height - 12, snapPixelGrid(centerY + fontSize * 0.62, 4)),
  };
}

function applyWallPaintWeathering(
  ctx: CanvasRenderingContext2D,
  bounds: WallTextBounds,
  opts: {
    mottleDark: string;
    mottleLight: string;
    mottleCount: number;
    flakeClusters: number;
    flakeSpread: number;
    flakeMaxAlpha: number;
    dryBrushCount: number;
    skipMaxAlpha: number;
    crackCount: number;
    pitCount: number;
    pitMaxAlpha: number;
    rand: () => number;
  }
): void {
  const {
    mottleDark,
    mottleLight,
    mottleCount,
    flakeClusters,
    flakeSpread,
    flakeMaxAlpha,
    dryBrushCount,
    skipMaxAlpha,
    crackCount,
    pitCount,
    pitMaxAlpha,
    rand,
  } = opts;
  const spanW = Math.max(48, bounds.right - bounds.left);
  const spanH = Math.max(36, bounds.bottom - bounds.top);

  // 1. Modulate painted ink only (preserves 100% transparent background outside strokes)
  ctx.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < mottleCount; i += 1) {
    const px = snapPixelGrid(bounds.left + rand() * spanW, 4);
    const py = snapPixelGrid(bounds.top + rand() * spanH, 4);
    const pw = snapPixelGrid(12 + rand() * 28, 4);
    const ph = snapPixelGrid(8 + rand() * 18, 4);
    ctx.fillStyle = rand() < 0.6 ? mottleDark : mottleLight;
    ctx.globalAlpha = 0.15 + rand() * 0.16;
    ctx.fillRect(px, py, pw, ph);
  }
  // Coarse paintbrush horizontal bristle pull streaks across ink
  for (let i = 0; i < dryBrushCount; i += 1) {
    const px = snapPixelGrid(bounds.left + rand() * Math.max(16, spanW - 48), 4);
    const py = snapPixelGrid(bounds.top + rand() * spanH, 3);
    const pw = snapPixelGrid(36 + rand() * 120, 4);
    ctx.fillStyle = rand() < 0.5 ? mottleDark : mottleLight;
    ctx.globalAlpha = 0.14 + rand() * 0.14;
    ctx.fillRect(px, py, pw, rand() < 0.45 ? 4 : 3);
  }

  // 2. Carve dry-brush bristle skips, dry wall plaster cracks & flaking chips via destination-out
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000000';

  // Coarse dry-brush bristle drag gaps
  for (let i = 0; i < dryBrushCount; i += 1) {
    const sx = snapPixelGrid(bounds.left + rand() * Math.max(16, spanW - 36), 4);
    const sy = snapPixelGrid(bounds.top + rand() * spanH, 3);
    const sw = snapPixelGrid(28 + rand() * 92, 4);
    ctx.globalAlpha = skipMaxAlpha * (0.48 + rand() * 0.52);
    ctx.fillRect(sx, sy, sw, rand() < 0.4 ? 4 : 3);
  }

  // Jagged dry-cracked plaster fissures cutting through the dried oil paint
  for (let i = 0; i < crackCount; i += 1) {
    let cx = snapPixelGrid(bounds.left + 20 + rand() * Math.max(20, spanW - 40), 4);
    let cy = snapPixelGrid(bounds.top + rand() * Math.max(12, spanH * 0.35), 4);
    const segs = 5 + Math.floor(rand() * 5);
    const dirX = rand() < 0.5 ? 1 : -1;
    for (let s = 0; s < segs; s += 1) {
      const stepX = snapPixelGrid(dirX * (4 + rand() * 14), 3);
      const stepY = snapPixelGrid(8 + rand() * 14, 3);
      ctx.globalAlpha = flakeMaxAlpha * (0.65 + rand() * 0.35);
      ctx.fillRect(cx, cy, Math.abs(stepX) > 6 ? 4 : 3, Math.max(6, stepY));
      if (Math.abs(stepX) > 4) {
        ctx.fillRect(Math.min(cx, cx + stepX), cy + Math.floor(stepY * 0.5), Math.abs(stepX), 3);
      }
      cx += stepX;
      cy += stepY;
    }
  }

  // Stepped pixel-art plaster flaking chips
  for (let i = 0; i < flakeClusters; i += 1) {
    const cx = snapPixelGrid(bounds.left + rand() * spanW, 4);
    const cy = snapPixelGrid(bounds.top + rand() * spanH, 4);
    const subPieces = 2 + Math.floor(rand() * 3);
    for (let k = 0; k < subPieces; k += 1) {
      const ox = snapPixelGrid((rand() - 0.5) * flakeSpread, 4);
      const oy = snapPixelGrid((rand() - 0.5) * Math.max(8, flakeSpread * 0.7), 4);
      const rw = snapPixelGrid(4 + rand() * Math.max(8, flakeSpread * 0.55), 4);
      const rh = snapPixelGrid(4 + rand() * Math.max(6, flakeSpread * 0.38), 4);
      ctx.globalAlpha = flakeMaxAlpha * (0.48 + rand() * 0.52);
      ctx.fillRect(cx + ox, cy + oy, rw, rh);
    }
  }

  // Rough concrete micro-pitting across the painted lettering
  for (let i = 0; i < pitCount; i += 1) {
    const px = snapPixelGrid(bounds.left + rand() * spanW, 4);
    const py = snapPixelGrid(bounds.top + rand() * spanH, 4);
    ctx.globalAlpha = pitMaxAlpha * (0.45 + rand() * 0.55);
    ctx.fillRect(px, py, rand() < 0.3 ? 6 : 4, 4);
  }

  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
}

/**
 * Giant diegetic corridor directional paint art brushed directly onto peeling plaster walls
 * (SIL OFL 1.1 ZhiMangXing "WallPaintBrush", hand-brushed arrows, long paint drips, 100% transparent canvas, NearestFilter).
 */
export function createDirectionalSignTexture(
  text: string,
  subtext: string | undefined,
  maxAnisotropy: number
): THREE.CanvasTexture {
  void maxAnisotropy;
  const width = 1024;
  const height = 424;
  const [c, ctx] = createCanvas(width, height);

  const paint = () => {
    ctx.clearRect(0, 0, width, height);
    const rand = createWallSignRng(`directional|${text}|${subtext ?? ''}`);

    const mainBounds = drawBrushedWallLine(ctx, {
      text,
      centerX: width / 2,
      centerY: subtext ? 138 : 194,
      maxWidth: width - 88,
      baseFontSize: 98,
      minFontSize: 64,
      fontFamily: WALL_PAINT_FONT_STACK,
      primaryColor: '#eee6cc',
      bleedColor: '#c2b48d',
      highlightColor: '#faf5e3',
      seepColor: '#1a110b',
      seepWidth: 9.0,
      strokeThicken: 2.6,
      arrowColor: '#d93d28',
      arrowHighlightColor: '#f57c60',
      arrowScale: 1.18,
      jitterX: 3.2,
      jitterY: 5.0,
      maxTilt: 0.042,
      dripChance: 0.36,
      minDripLength: 26,
      maxDripLength: 92,
      canvasHeight: height,
      rand,
    });

    applyWallPaintWeathering(ctx, mainBounds, {
      mottleDark: '#8a7c5d',
      mottleLight: '#f6efda',
      mottleCount: 24,
      flakeClusters: 10,
      flakeSpread: 22,
      flakeMaxAlpha: 0.62,
      dryBrushCount: 16,
      skipMaxAlpha: 0.38,
      crackCount: 4,
      pitCount: 52,
      pitMaxAlpha: 0.34,
      rand,
    });

    if (subtext) {
      const subBounds = drawBrushedWallLine(ctx, {
        text: subtext,
        centerX: width / 2,
        centerY: 274,
        maxWidth: width - 96,
        baseFontSize: 68,
        minFontSize: 48,
        fontFamily: WALL_PAINT_FONT_STACK,
        primaryColor: '#e2dac0',
        bleedColor: '#aba084',
        highlightColor: '#f3edda',
        seepColor: '#1a110b',
        seepWidth: 7.5,
        strokeThicken: 2.2,
        arrowColor: '#d93d28',
        arrowHighlightColor: '#f57c60',
        arrowScale: 1.18,
        jitterX: 2.4,
        jitterY: 3.8,
        maxTilt: 0.032,
        dripChance: 0.28,
        minDripLength: 22,
        maxDripLength: 82,
        canvasHeight: height,
        rand,
      });

      // Gentler plaster flaking on subtext so it stays razor-clear at 270p
      applyWallPaintWeathering(ctx, subBounds, {
        mottleDark: '#877a5e',
        mottleLight: '#f0e9d4',
        mottleCount: 14,
        flakeClusters: 6,
        flakeSpread: 14,
        flakeMaxAlpha: 0.36,
        dryBrushCount: 10,
        skipMaxAlpha: 0.24,
        crackCount: 2,
        pitCount: 30,
        pitMaxAlpha: 0.22,
        rand,
      });
    }
  };

  paint();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.anisotropy = 1;
  tex.userData = { ...(tex.userData || {}), __preserveTextReadability: true };
  registerWallSignFontRedraw(tex, paint);
  return tex;
}

/**
 * Giant 1999 concrete floor-entry brush-painted lettering ("1F 幸福里四号楼") directly on plaster
 * (SIL OFL 1.1 ZhiMangXing "WallPaintBrush", heavy crimson oil drips, dry-cracked peel, 100% transparent canvas, NearestFilter).
 */
export function createFloorStencilTexture(
  text: string,
  subtext: string | undefined,
  maxAnisotropy: number
): THREE.CanvasTexture {
  void maxAnisotropy;
  const width = 1024;
  const height = 424;
  const [c, ctx] = createCanvas(width, height);

  const paint = () => {
    ctx.clearRect(0, 0, width, height);
    const rand = createWallSignRng(`floor_stencil|${text}|${subtext ?? ''}`);

    const mainBounds = drawBrushedWallLine(ctx, {
      text,
      centerX: width / 2,
      centerY: subtext ? 142 : 196,
      maxWidth: width - 84,
      baseFontSize: 114,
      minFontSize: 72,
      fontFamily: WALL_PAINT_FONT_STACK,
      primaryColor: '#c42b1f',
      bleedColor: '#7c1710',
      highlightColor: '#e85a44',
      seepColor: '#190e0a',
      seepWidth: 10.0,
      strokeThicken: 2.8,
      jitterX: 3.6,
      jitterY: 5.0,
      maxTilt: 0.036,
      dripChance: 0.44,
      minDripLength: 32,
      maxDripLength: 112,
      canvasHeight: height,
      rand,
    });

    applyWallPaintWeathering(ctx, mainBounds, {
      mottleDark: '#69140f',
      mottleLight: '#df7862',
      mottleCount: 26,
      flakeClusters: 11,
      flakeSpread: 24,
      flakeMaxAlpha: 0.64,
      dryBrushCount: 18,
      skipMaxAlpha: 0.38,
      crackCount: 4,
      pitCount: 56,
      pitMaxAlpha: 0.34,
      rand,
    });

    if (subtext) {
      const subBounds = drawBrushedWallLine(ctx, {
        text: subtext,
        centerX: width / 2,
        centerY: 280,
        maxWidth: width - 96,
        baseFontSize: 66,
        minFontSize: 46,
        fontFamily: WALL_PAINT_FONT_STACK,
        primaryColor: '#e8e0c8',
        bleedColor: '#afa58b',
        highlightColor: '#f7f1df',
        seepColor: '#190e0a',
        seepWidth: 7.5,
        strokeThicken: 2.2,
        jitterX: 2.2,
        jitterY: 3.4,
        maxTilt: 0.028,
        dripChance: 0.24,
        minDripLength: 20,
        maxDripLength: 74,
        canvasHeight: height,
        rand,
      });

      // Gentler plaster flaking on subtext so floor instructions stay crisp at 270p
      applyWallPaintWeathering(ctx, subBounds, {
        mottleDark: '#857b65',
        mottleLight: '#f2ebd7',
        mottleCount: 14,
        flakeClusters: 6,
        flakeSpread: 14,
        flakeMaxAlpha: 0.34,
        dryBrushCount: 10,
        skipMaxAlpha: 0.22,
        crackCount: 2,
        pitCount: 28,
        pitMaxAlpha: 0.22,
        rand,
      });
    }
  };

  paint();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.anisotropy = 1;
  tex.userData = { ...(tex.userData || {}), __preserveTextReadability: true };
  registerWallSignFontRedraw(tex, paint);
  return tex;
}

/**
 * Classic 1999 green emergency EXIT lightbox texture (dim when power cut, glowing emerald when powered).
 */
export function createExitLightboxTexture(
  text: string,
  subtext: string | undefined,
  lit: boolean,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(448, 160);
  ctx.fillStyle = lit ? '#124a2c' : '#1b241e';
  ctx.fillRect(0, 0, 448, 160);
  ctx.strokeStyle = lit ? '#78f5ad' : '#4a5a50';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 432, 144);
  ctx.fillStyle = lit ? '#e4ffef' : '#7b8a80';
  ctx.font = 'bold 38px "Noto Serif SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 224, subtext ? 60 : 80);
  if (subtext) {
    ctx.fillStyle = lit ? '#9ef5c0' : '#65756a';
    ctx.font = 'bold 28px monospace';
    ctx.fillText(subtext, 224, 116);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = Math.max(maxAnisotropy, 4);
  return markReadableTextTexture(tex);
}

