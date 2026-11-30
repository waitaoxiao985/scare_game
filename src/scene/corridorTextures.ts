import * as THREE from 'three';

export type ResidentUnitId = '101' | '102' | '103' | '104' | '105' | '106' | '107';

export interface CorridorTextureSet {
  terrazzoMap: THREE.CanvasTexture;
  terrazzoBump: THREE.CanvasTexture;
  terrazzoRoughnessMap: THREE.CanvasTexture;
  wallMap: THREE.CanvasTexture;
  wallBump: THREE.CanvasTexture;
  wallRoughnessMap: THREE.CanvasTexture;
  hazardSignMap: THREE.CanvasTexture;
  coupletMap: THREE.CanvasTexture;
  doorPlaqueMap: THREE.CanvasTexture;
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
  roomWoodMap: THREE.CanvasTexture;
  roomTileMap: THREE.CanvasTexture;
  roomPlasterMap: THREE.CanvasTexture;
  roomBurntMap: THREE.CanvasTexture;
  unitPlaques: Record<ResidentUnitId, THREE.CanvasTexture>;
  allTextures: readonly THREE.CanvasTexture[];
  dispose: () => void;
}

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function buildEnamelPlaqueTexture(
  label: string,
  maxAnisotropy: number,
  accentBorder = '#d4bc80'
): THREE.CanvasTexture {
  const [pCanvas, pCtx] = createCanvas(160, 72);
  pCtx.fillStyle = '#1a3626';
  pCtx.fillRect(0, 0, 160, 72);
  pCtx.fillStyle = 'rgba(72, 34, 18, 0.35)';
  pCtx.fillRect(0, 0, 18, 16);
  pCtx.fillRect(142, 54, 18, 18);
  pCtx.strokeStyle = accentBorder;
  pCtx.lineWidth = 4;
  pCtx.strokeRect(4, 4, 152, 64);
  pCtx.fillStyle = '#f2e8ce';
  pCtx.font = 'bold 42px monospace';
  pCtx.textAlign = 'center';
  pCtx.textBaseline = 'middle';
  pCtx.fillText(label, 80, 38);

  const tex = new THREE.CanvasTexture(pCanvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates 100% procedural 1999 Chinese residential corridor & pale-shroud Onryo ghost textures.
 */
export function createCorridorTextures(maxAnisotropy: number): CorridorTextureSet {
  // 1. Speckled Terrazzo Floor (Color + Bump + Wet Puddle Roughness Map)
  const [tCanvas, tCtx] = createCanvas(256, 256);
  const [tbCanvas, tbCtx] = createCanvas(256, 256);
  const [trCanvas, trCtx] = createCanvas(256, 256);

  tCtx.fillStyle = '#363a33';
  tCtx.fillRect(0, 0, 256, 256);
  tbCtx.fillStyle = '#808080';
  tbCtx.fillRect(0, 0, 256, 256);
  // High-roughness dry concrete/terrazzo base (~0.84)
  trCtx.fillStyle = 'rgb(214,214,214)';
  trCtx.fillRect(0, 0, 256, 256);

  tCtx.strokeStyle = 'rgba(128, 118, 88, 0.32)';
  tCtx.lineWidth = 2;
  tCtx.strokeRect(1, 1, 126, 126);
  tCtx.strokeRect(129, 1, 126, 126);
  tCtx.strokeRect(1, 129, 126, 126);
  tCtx.strokeRect(129, 129, 126, 126);

  tbCtx.strokeStyle = '#383838';
  tbCtx.lineWidth = 3;
  tbCtx.strokeRect(1, 1, 126, 126);
  tbCtx.strokeRect(129, 1, 126, 126);
  tbCtx.strokeRect(1, 129, 126, 126);
  tbCtx.strokeRect(129, 129, 126, 126);

  // Brass terrazzo divider strips catch subtle specular glints (lower roughness)
  trCtx.strokeStyle = 'rgb(115,115,115)';
  trCtx.lineWidth = 2;
  trCtx.strokeRect(1, 1, 126, 126);
  trCtx.strokeRect(129, 1, 126, 126);
  trCtx.strokeRect(1, 129, 126, 126);
  trCtx.strokeRect(129, 129, 126, 126);

  const chipColors = ['#5e6357', '#20231e', '#827e6a', '#464b40', '#181b16'];
  let seed = 19991127;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  for (let i = 0; i < 650; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const s = 1.5 + rand() * 3.8;
    tCtx.fillStyle = chipColors[Math.floor(rand() * chipColors.length)];
    tCtx.fillRect(x, y, s, s * (0.7 + rand() * 0.6));

    const bVal = Math.floor(110 + rand() * 55);
    tbCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
    tbCtx.fillRect(x, y, s, s);
  }

  // Subtle authentic aged 1999 terrazzo micro-wear & fine hairline scuffs (zero repeating water blobs;
  // seamless non-repeating puddles & damp reflections are computed in world-space by floorWetnessShader)
  for (let i = 0; i < 24; i++) {
    const sx = rand() * 256;
    const sy = rand() * 256;
    const len = 10 + rand() * 28;
    const ang = rand() * Math.PI * 2;
    tCtx.strokeStyle = rand() > 0.5 ? 'rgba(20, 23, 19, 0.22)' : 'rgba(130, 128, 114, 0.14)';
    tCtx.lineWidth = 0.8 + rand() * 0.9;
    tCtx.beginPath();
    tCtx.moveTo(sx, sy);
    tCtx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
    tCtx.stroke();

    // Subtle stone grain roughness variation (0.76..0.88 dry satin terrazzo)
    const rShade = Math.floor(194 + rand() * 34);
    trCtx.fillStyle = `rgba(${rShade},${rShade},${rShade},0.35)`;
    trCtx.fillRect(sx, sy, 6 + rand() * 14, 6 + rand() * 14);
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

  // 2. Corridor Wall: Peeling Yellowed Plaster (top 54%, matte) + Dark Green Enamel Wainscot (bottom 46%, glossy damp oil-paint)
  const [wCanvas, wCtx] = createCanvas(256, 256);
  const [wbCanvas, wbCtx] = createCanvas(256, 256);
  const [wrCanvas, wrCtx] = createCanvas(256, 256);

  wCtx.fillStyle = '#928868';
  wCtx.fillRect(0, 0, 256, 140);
  wbCtx.fillStyle = '#8a8a8a';
  wbCtx.fillRect(0, 0, 256, 140);
  // Upper chalky plaster: matte high roughness (~0.90)
  wrCtx.fillStyle = 'rgb(230,230,230)';
  wrCtx.fillRect(0, 0, 256, 140);

  for (let i = 0; i < 95; i++) {
    const x = rand() * 256;
    const y = rand() * 136;
    const rw = 6 + rand() * 24;
    const rh = 4 + rand() * 16;
    wCtx.fillStyle = rand() > 0.38 ? 'rgba(56, 50, 36, 0.26)' : 'rgba(192, 184, 156, 0.22)';
    wCtx.fillRect(x, y, rw, rh);
    wbCtx.fillStyle = rand() > 0.5 ? '#6e6e6e' : '#a8a8a8';
    wbCtx.fillRect(x, y, rw, rh);
    if (rand() > 0.72) {
      // Occasional damp seepage patch on upper plaster slightly lowers roughness
      wrCtx.fillStyle = 'rgba(135, 135, 135, 0.45)';
      wrCtx.fillRect(x, y, rw, rh);
    }
  }

  wCtx.fillStyle = '#1b3527';
  wCtx.fillRect(0, 140, 256, 116);
  wbCtx.fillStyle = '#707070';
  wbCtx.fillRect(0, 140, 256, 116);
  // Lower 1999 green oil-paint wainscot: noticeably glossier (~0.30) to catch cold flashlight sheen
  wrCtx.fillStyle = 'rgb(78,78,78)';
  wrCtx.fillRect(0, 140, 256, 116);

  wCtx.fillStyle = '#112018';
  wCtx.fillRect(0, 138, 256, 5);
  wbCtx.fillStyle = '#b4b4b4';
  wbCtx.fillRect(0, 138, 256, 5);
  wrCtx.fillStyle = 'rgb(64,64,64)';
  wrCtx.fillRect(0, 138, 256, 5);

  // Vertical damp condensation streaks & scuffed matte patches on green oil-paint dado
  for (let i = 0; i < 55; i++) {
    const x = rand() * 256;
    const y = 148 + rand() * 96;
    const rw = 4 + rand() * 14;
    const rh = 2 + rand() * 8;
    wCtx.fillStyle = 'rgba(8, 15, 11, 0.3)';
    wCtx.fillRect(x, y, rw, rh);
    wrCtx.fillStyle = rand() > 0.45 ? 'rgba(42, 42, 42, 0.65)' : 'rgba(155, 155, 155, 0.5)';
    wrCtx.fillRect(x, y, rw, rh * 1.6);
  }
  wCtx.fillStyle = '#0e1510';
  wCtx.fillRect(0, 240, 256, 16);
  wrCtx.fillStyle = 'rgb(185,185,185)';
  wrCtx.fillRect(0, 240, 256, 16);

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

  // 4. Faded Red Spring Festival Couplet
  const [cCanvas, cCtx] = createCanvas(64, 256);
  cCtx.fillStyle = '#8b241d';
  cCtx.fillRect(0, 0, 64, 256);
  cCtx.fillStyle = 'rgba(20, 14, 10, 0.25)';
  cCtx.fillRect(0, 0, 64, 18);
  cCtx.fillRect(0, 224, 64, 32);
  cCtx.fillStyle = '#1a1410';
  cCtx.font = 'bold 34px serif';
  cCtx.textAlign = 'center';
  ['平', '安', '顺', '遂', '夜', '宁'].forEach((ch, idx) => {
    cCtx.fillText(ch, 32, 46 + idx * 36);
  });

  const coupletMap = new THREE.CanvasTexture(cCanvas);
  coupletMap.colorSpace = THREE.SRGBColorSpace;
  coupletMap.anisotropy = maxAnisotropy;

  // 5. Enamel Door Plaques (404 + 101..107)
  const doorPlaqueMap = buildEnamelPlaqueTexture('404', maxAnisotropy, '#d4bc80');
  const unitPlaques: Record<ResidentUnitId, THREE.CanvasTexture> = {
    '101': buildEnamelPlaqueTexture('101', maxAnisotropy, '#9eb59c'),
    '102': buildEnamelPlaqueTexture('102', maxAnisotropy, '#9eb59c'),
    '103': buildEnamelPlaqueTexture('103', maxAnisotropy, '#9eb59c'),
    '104': buildEnamelPlaqueTexture('104', maxAnisotropy, '#9eb59c'),
    '105': buildEnamelPlaqueTexture('105', maxAnisotropy, '#9eb59c'),
    '106': buildEnamelPlaqueTexture('106', maxAnisotropy, '#9eb59c'),
    '107': buildEnamelPlaqueTexture('107', maxAnisotropy, '#9eb59c'),
  };

  // 6. 1999 Residential Bulletin Board Texture
  const [bCanvas, bCtx] = createCanvas(256, 176);
  bCtx.fillStyle = '#1a3827';
  bCtx.fillRect(0, 0, 256, 176);
  bCtx.fillStyle = '#8b231d';
  bCtx.fillRect(0, 0, 256, 32);
  bCtx.fillStyle = '#f2e6c6';
  bCtx.font = 'bold 16px serif';
  bCtx.textAlign = 'center';
  bCtx.fillText('幸福里 4 号楼 物业通知栏', 128, 22);

  const notices = [
    { x: 14, y: 44, w: 102, h: 114, bg: '#dfd4b2', title: '夜间抄表须知' },
    { x: 132, y: 46, w: 108, h: 56, bg: '#e6c8a8', title: '停水检修公告' },
    { x: 136, y: 110, w: 102, h: 50, bg: '#d4d9c8', title: '切勿直视拐角' },
  ];
  notices.forEach((n) => {
    bCtx.fillStyle = n.bg;
    bCtx.fillRect(n.x, n.y, n.w, n.h);
    bCtx.fillStyle = '#25211c';
    bCtx.font = 'bold 12px sans-serif';
    bCtx.textAlign = 'left';
    bCtx.fillText(n.title, n.x + 8, n.y + 20);
    bCtx.fillStyle = 'rgba(42, 38, 32, 0.55)';
    for (let line = 0; line < Math.floor((n.h - 28) / 11); line++) {
      bCtx.fillRect(n.x + 8, n.y + 30 + line * 11, n.w - 20 - (line % 2) * 14, 3);
    }
    bCtx.fillStyle = '#a8231c';
    bCtx.beginPath();
    bCtx.arc(n.x + n.w / 2, n.y + 6, 3, 0, Math.PI * 2);
    bCtx.fill();
  });

  const bulletinBoardMap = new THREE.CanvasTexture(bCanvas);
  bulletinBoardMap.colorSpace = THREE.SRGBColorSpace;
  bulletinBoardMap.anisotropy = maxAnisotropy;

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

  // 11. Pale Damp Burial Shroud Linen Texture (for Onryo 3D female ghost gown)
  const [gsCanvas, gsCtx] = createCanvas(256, 256);
  const shroudGrad = gsCtx.createLinearGradient(0, 0, 0, 256);
  shroudGrad.addColorStop(0, '#cfd8d2');
  shroudGrad.addColorStop(0.55, '#b8c2ba');
  shroudGrad.addColorStop(0.8, '#6a736c');
  shroudGrad.addColorStop(1, '#1e2420');
  gsCtx.fillStyle = shroudGrad;
  gsCtx.fillRect(0, 0, 256, 256);

  // Vertical damp fabric folds & clinging crease shadows
  for (let x = 0; x < 256; x += 6) {
    const alpha = 0.08 + Math.sin(x * 0.21) * 0.06 + rand() * 0.08;
    gsCtx.fillStyle = `rgba(18, 24, 21, ${alpha.toFixed(3)})`;
    gsCtx.fillRect(x, 0, 2 + rand() * 4, 256);
  }
  // Soiled moisture blotches & decayed brownish-gray water stains near lower hem
  for (let i = 0; i < 65; i++) {
    const bx = rand() * 256;
    const by = 95 + rand() * 160;
    const br = 6 + rand() * 22;
    const st = gsCtx.createRadialGradient(bx, by, 1, bx, by, br);
    st.addColorStop(0, rand() > 0.72 ? 'rgba(54, 22, 18, 0.28)' : 'rgba(28, 34, 30, 0.34)');
    st.addColorStop(1, 'rgba(28, 34, 30, 0)');
    gsCtx.fillStyle = st;
    gsCtx.fillRect(bx - br, by - br, br * 2, br * 2);
  }

  const ghostShroudMap = new THREE.CanvasTexture(gsCanvas);
  ghostShroudMap.colorSpace = THREE.SRGBColorSpace;
  ghostShroudMap.wrapS = THREE.RepeatWrapping;
  ghostShroudMap.wrapT = THREE.ClampToEdgeWrapping;
  ghostShroudMap.anisotropy = maxAnisotropy;

  // 12. Corpse-Pale Onryo Ghost Face Texture (centered at u=0.5, v=0.5)
  const [gfCanvas, gfCtx] = createCanvas(256, 256);
  // Stark bluish corpse-pale skin base
  gfCtx.fillStyle = '#e4eee6';
  gfCtx.fillRect(0, 0, 256, 256);

  // Gaunt cheek hollows & temple bruising shading
  const faceShade = gfCtx.createRadialGradient(128, 122, 16, 128, 128, 118);
  faceShade.addColorStop(0, 'rgba(244, 250, 245, 0.48)');
  faceShade.addColorStop(0.56, 'rgba(138, 154, 146, 0.28)');
  faceShade.addColorStop(1, 'rgba(14, 20, 18, 0.82)');
  gfCtx.fillStyle = faceShade;
  gfCtx.fillRect(0, 0, 256, 256);

  // Deeply sunken dark bruised eye sockets (left x=106, right x=150, y=114)
  [106, 150].forEach((ex) => {
    const sock = gfCtx.createRadialGradient(ex, 114, 4, ex, 114, 19);
    sock.addColorStop(0, 'rgba(4, 5, 6, 0.98)');
    sock.addColorStop(0.56, 'rgba(18, 22, 24, 0.86)');
    sock.addColorStop(1, 'rgba(28, 34, 34, 0)');
    gfCtx.fillStyle = sock;
    gfCtx.beginPath();
    gfCtx.arc(ex, 114, 19, 0, Math.PI * 2);
    gfCtx.fill();

    // Dark vertical tear/bruise streak descending from inner eye hollow
    const tearGrad = gfCtx.createLinearGradient(ex, 120, ex, 170);
    tearGrad.addColorStop(0, 'rgba(12, 8, 10, 0.78)');
    tearGrad.addColorStop(0.6, 'rgba(34, 14, 16, 0.42)');
    tearGrad.addColorStop(1, 'rgba(16, 14, 18, 0)');
    gfCtx.fillStyle = tearGrad;
    gfCtx.fillRect(ex - 3.5, 120, 7, 50);

    // Wide unblinking pale sclera & tiny pinpoint pupil
    gfCtx.fillStyle = '#f2faf4';
    gfCtx.beginPath();
    gfCtx.ellipse(ex, 114, 8.2, 4.8, 0, 0, Math.PI * 2);
    gfCtx.fill();

    gfCtx.fillStyle = '#050607';
    gfCtx.beginPath();
    gfCtx.arc(ex, 114, 2.4, 0, Math.PI * 2);
    gfCtx.fill();
  });

  // Subtle gaunt nasal shadow
  gfCtx.fillStyle = 'rgba(32, 40, 38, 0.56)';
  gfCtx.beginPath();
  gfCtx.moveTo(128, 118);
  gfCtx.lineTo(122, 144);
  gfCtx.lineTo(134, 144);
  gfCtx.closePath();
  gfCtx.fill();

  // Slack dark parted mouth with bruised cyan-crimson lip shadow
  const mouthOuter = gfCtx.createRadialGradient(128, 168, 3, 128, 168, 20);
  mouthOuter.addColorStop(0, 'rgba(8, 4, 6, 0.98)');
  mouthOuter.addColorStop(0.58, 'rgba(54, 24, 28, 0.72)');
  mouthOuter.addColorStop(1, 'rgba(48, 36, 42, 0)');
  gfCtx.fillStyle = mouthOuter;
  gfCtx.beginPath();
  gfCtx.ellipse(128, 168, 16, 12, 0, 0, Math.PI * 2);
  gfCtx.fill();

  gfCtx.fillStyle = '#050203';
  gfCtx.beginPath();
  gfCtx.ellipse(128, 168, 10.5, 7.2, 0.04, 0, Math.PI * 2);
  gfCtx.fill();

  // Back of head darkened underneath wet black hair cap
  gfCtx.fillStyle = '#060807';
  gfCtx.fillRect(0, 0, 52, 256);
  gfCtx.fillRect(204, 0, 52, 256);
  gfCtx.fillRect(0, 0, 256, 62);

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

  // 15. 天台裸露混凝土（含雨水冲刷痕、蜂窝麻面与钢筋锈迹），用于女儿墙与水箱基座
  const [ccCanvas, ccCtx] = createCanvas(256, 256);
  const [ccbCanvas, ccbCtx] = createCanvas(256, 256);

  ccCtx.fillStyle = '#6d7168';
  ccCtx.fillRect(0, 0, 256, 256);
  ccbCtx.fillStyle = '#8c8c8c';
  ccbCtx.fillRect(0, 0, 256, 256);

  // 骨料麻面
  for (let i = 0; i < 900; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const s = 0.8 + rand() * 2.4;
    const tone = 84 + Math.floor(rand() * 46);
    ccCtx.fillStyle = `rgba(${tone},${tone + 3},${tone - 2},${0.2 + rand() * 0.3})`;
    ccCtx.fillRect(x, y, s, s);
    const b = Math.floor(120 + rand() * 60);
    ccbCtx.fillStyle = `rgb(${b},${b},${b})`;
    ccbCtx.fillRect(x, y, s, s);
  }

  // 雨水自模板缝下淌的竖直暗痕
  for (let i = 0; i < 26; i++) {
    const x = rand() * 256;
    const w = 2 + rand() * 9;
    const h = 60 + rand() * 190;
    const streak = ccCtx.createLinearGradient(x, 0, x, h);
    streak.addColorStop(0, `rgba(28, 32, 28, ${0.16 + rand() * 0.16})`);
    streak.addColorStop(1, 'rgba(28, 32, 28, 0)');
    ccCtx.fillStyle = streak;
    ccCtx.fillRect(x, 0, w, h);
    ccbCtx.fillStyle = 'rgba(60,60,60,0.5)';
    ccbCtx.fillRect(x, 0, w, h);
  }

  // 模板拼缝（水平）+ 少量蜂窝孔洞
  ccCtx.strokeStyle = 'rgba(40, 44, 40, 0.42)';
  ccCtx.lineWidth = 2;
  [64, 168].forEach((sy) => {
    ccCtx.beginPath();
    ccCtx.moveTo(0, sy);
    ccCtx.lineTo(256, sy);
    ccCtx.stroke();
  });
  for (let i = 0; i < 40; i++) {
    ccCtx.fillStyle = `rgba(24, 27, 24, ${0.3 + rand() * 0.4})`;
    ccCtx.beginPath();
    ccCtx.arc(rand() * 256, rand() * 256, 1 + rand() * 3.5, 0, Math.PI * 2);
    ccCtx.fill();
  }

  // 钢筋锈迹渗出的赭红
  for (let i = 0; i < 9; i++) {
    const rx = rand() * 256;
    const ry = 60 + rand() * 196;
    const rr = 8 + rand() * 22;
    const rust = ccCtx.createRadialGradient(rx, ry, 1, rx, ry, rr);
    rust.addColorStop(0, `rgba(112, 58, 34, ${0.24 + rand() * 0.2})`);
    rust.addColorStop(1, 'rgba(112, 58, 34, 0)');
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

  // 16. 1999 老式木地板（红棕漆面剥落与木纹接缝）
  const [rwCanvas, rwCtx] = createCanvas(256, 256);
  rwCtx.fillStyle = '#472c1d';
  rwCtx.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 8; row++) {
    const py = row * 32;
    const toneShift = Math.floor((rand() - 0.5) * 18);
    rwCtx.fillStyle = `rgb(${68 + toneShift}, ${42 + Math.floor(toneShift * 0.6)}, ${27 + Math.floor(toneShift * 0.4)})`;
    rwCtx.fillRect(0, py + 1, 256, 30);
    // Plank vertical seams staggered
    const seamX = ((row % 2) * 128 + 42 + Math.floor(rand() * 44)) % 256;
    rwCtx.fillStyle = '#1f120b';
    rwCtx.fillRect(0, py, 256, 2);
    rwCtx.fillRect(seamX, py, 2, 32);
    // Wood grain streaks
    for (let g = 0; g < 8; g++) {
      rwCtx.fillStyle = rand() > 0.5 ? 'rgba(28, 15, 9, 0.25)' : 'rgba(118, 76, 46, 0.16)';
      rwCtx.fillRect(0, py + 4 + g * 3, 256, 1.5);
    }
  }
  const roomWoodMap = new THREE.CanvasTexture(rwCanvas);
  roomWoodMap.colorSpace = THREE.SRGBColorSpace;
  roomWoodMap.wrapS = THREE.RepeatWrapping;
  roomWoodMap.wrapT = THREE.RepeatWrapping;
  roomWoodMap.anisotropy = maxAnisotropy;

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

  // 18. 1999 室内发黄老墙皮（带淡暗条纹与霉斑）
  const [rpCanvas, rpCtx] = createCanvas(256, 256);
  rpCtx.fillStyle = '#978b6b';
  rpCtx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 16) {
    rpCtx.fillStyle = 'rgba(64, 56, 38, 0.08)';
    rpCtx.fillRect(x, 0, 6, 256);
  }
  // Wooden skirting board along bottom
  rpCtx.fillStyle = '#332014';
  rpCtx.fillRect(0, 232, 256, 24);
  for (let i = 0; i < 45; i++) {
    const mx = rand() * 256;
    const my = rand() * 230;
    const mr = 8 + rand() * 28;
    const mold = rpCtx.createRadialGradient(mx, my, 2, mx, my, mr);
    mold.addColorStop(0, rand() > 0.4 ? 'rgba(42, 46, 34, 0.28)' : 'rgba(176, 166, 134, 0.22)');
    mold.addColorStop(1, 'rgba(42, 46, 34, 0)');
    rpCtx.fillStyle = mold;
    rpCtx.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
  }
  const roomPlasterMap = new THREE.CanvasTexture(rpCanvas);
  roomPlasterMap.colorSpace = THREE.SRGBColorSpace;
  roomPlasterMap.wrapS = THREE.RepeatWrapping;
  roomPlasterMap.wrapT = THREE.ClampToEdgeWrapping;
  roomPlasterMap.anisotropy = maxAnisotropy;

  // 19. 404 / 603 焦黑过火墙面与焦炭灰地板
  const [rbCanvas, rbCtx] = createCanvas(256, 256);
  rbCtx.fillStyle = '#25211f';
  rbCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 95; i++) {
    const sx = rand() * 256;
    const sy = rand() * 256;
    const sr = 10 + rand() * 34;
    const soot = rbCtx.createRadialGradient(sx, sy, 2, sx, sy, sr);
    soot.addColorStop(0, rand() > 0.7 ? 'rgba(84, 34, 24, 0.28)' : 'rgba(10, 10, 10, 0.52)');
    soot.addColorStop(1, 'rgba(10, 10, 10, 0)');
    rbCtx.fillStyle = soot;
    rbCtx.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
  }
  // Faint scorched plaster cracks
  rbCtx.strokeStyle = 'rgba(120, 92, 74, 0.24)';
  rbCtx.lineWidth = 1.5;
  for (let c = 0; c < 18; c++) {
    let cx2 = rand() * 256;
    let cy2 = rand() * 256;
    rbCtx.beginPath();
    rbCtx.moveTo(cx2, cy2);
    for (let s = 0; s < 4; s++) {
      cx2 += (rand() - 0.5) * 38;
      cy2 += (rand() - 0.5) * 38;
      rbCtx.lineTo(cx2, cy2);
    }
    rbCtx.stroke();
  }
  const roomBurntMap = new THREE.CanvasTexture(rbCanvas);
  roomBurntMap.colorSpace = THREE.SRGBColorSpace;
  roomBurntMap.wrapS = THREE.RepeatWrapping;
  roomBurntMap.wrapT = THREE.RepeatWrapping;
  roomBurntMap.anisotropy = maxAnisotropy;

  return {
    terrazzoMap,
    terrazzoBump,
    terrazzoRoughnessMap,
    wallMap,
    wallBump,
    wallRoughnessMap,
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
    roomWoodMap,
    roomTileMap,
    roomPlasterMap,
    roomBurntMap,
    unitPlaques,
    allTextures: [
      terrazzoMap,
      terrazzoBump,
      terrazzoRoughnessMap,
      wallMap,
      wallBump,
      wallRoughnessMap,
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
      roomWoodMap,
      roomTileMap,
      roomPlasterMap,
      roomBurntMap,
      ...(Object.keys(unitPlaques) as ResidentUnitId[]).map((k) => unitPlaques[k]),
    ],
    dispose: () => {
      terrazzoMap.dispose();
      terrazzoBump.dispose();
      terrazzoRoughnessMap.dispose();
      wallMap.dispose();
      wallBump.dispose();
      wallRoughnessMap.dispose();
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
      roomWoodMap.dispose();
      roomTileMap.dispose();
      roomPlasterMap.dispose();
      roomBurntMap.dispose();
      (Object.keys(unitPlaques) as ResidentUnitId[]).forEach((k) => unitPlaques[k].dispose());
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
  const [c, ctx] = createCanvas(224, 88);
  ctx.fillStyle = is404 ? '#4a1210' : '#183625';
  ctx.fillRect(0, 0, 224, 88);
  ctx.fillStyle = 'rgba(72, 34, 18, 0.35)';
  ctx.fillRect(0, 0, 22, 18);
  ctx.fillRect(202, 68, 22, 20);
  ctx.strokeStyle = is404 ? '#e88b72' : '#d4bc80';
  ctx.lineWidth = 4;
  ctx.strokeRect(5, 5, 214, 78);
  ctx.fillStyle = is404 ? '#ffd6c8' : '#f4ead2';
  const fontSize = code.length > 5 ? 26 : code.length > 3 ? 32 : 44;
  ctx.font = `bold ${fontSize}px "Noto Serif SC", serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(code, 112, 46);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Diegetic corridor directional wayfinding board (white-on-green 1999 painted enamel sign).
 */
export function createDirectionalSignTexture(
  text: string,
  subtext: string | undefined,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(512, 160);
  ctx.fillStyle = '#183324';
  ctx.fillRect(0, 0, 512, 160);
  // Rust corner wear
  ctx.fillStyle = 'rgba(84, 42, 22, 0.38)';
  ctx.fillRect(0, 0, 34, 28);
  ctx.fillRect(472, 128, 40, 32);
  ctx.strokeStyle = '#c8b88a';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 144);
  ctx.fillStyle = '#f2e8cf';
  ctx.font = 'bold 34px "Noto Serif SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, subtext ? 58 : 80);
  if (subtext) {
    ctx.fillStyle = '#d4c392';
    ctx.font = 'bold 26px "Noto Serif SC", serif';
    ctx.fillText(subtext, 256, 114);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Painted concrete floor-entry stencil board ("3F 断电层 · 中空天井").
 */
export function createFloorStencilTexture(
  text: string,
  subtext: string | undefined,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(512, 176);
  ctx.fillStyle = '#c8be9e';
  ctx.fillRect(0, 0, 512, 176);
  ctx.fillStyle = 'rgba(64, 52, 34, 0.16)';
  ctx.fillRect(0, 0, 512, 18);
  ctx.fillRect(0, 158, 512, 18);
  ctx.strokeStyle = '#8e1f18';
  ctx.lineWidth = 7;
  ctx.strokeRect(10, 10, 492, 156);
  ctx.fillStyle = '#9c1d15';
  ctx.font = 'bold 42px "Noto Serif SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, subtext ? 64 : 88);
  if (subtext) {
    ctx.fillStyle = '#1b1914';
    ctx.font = 'bold 26px "Noto Serif SC", serif';
    ctx.fillText(subtext, 256, 126);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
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
  const [c, ctx] = createCanvas(384, 128);
  ctx.fillStyle = lit ? '#124a2c' : '#1b241e';
  ctx.fillRect(0, 0, 384, 128);
  ctx.strokeStyle = lit ? '#78f5ad' : '#4a5a50';
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, 372, 116);
  ctx.fillStyle = lit ? '#e4ffef' : '#7b8a80';
  ctx.font = 'bold 30px "Noto Serif SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 192, subtext ? 48 : 64);
  if (subtext) {
    ctx.fillStyle = lit ? '#9ef5c0' : '#65756a';
    ctx.font = 'bold 20px monospace';
    ctx.fillText(subtext, 192, 92);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

