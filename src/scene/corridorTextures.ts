import * as THREE from 'three';

export type ResidentUnitId = '101' | '102' | '103' | '104' | '105' | '106' | '107';

export interface CorridorTextureSet {
  terrazzoMap: THREE.CanvasTexture;
  terrazzoBump: THREE.CanvasTexture;
  wallMap: THREE.CanvasTexture;
  wallBump: THREE.CanvasTexture;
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
  unitPlaques: Record<ResidentUnitId, THREE.CanvasTexture>;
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
  // 1. Speckled Terrazzo Floor (Color + Bump)
  const [tCanvas, tCtx] = createCanvas(256, 256);
  const [tbCanvas, tbCtx] = createCanvas(256, 256);

  tCtx.fillStyle = '#363a33';
  tCtx.fillRect(0, 0, 256, 256);
  tbCtx.fillStyle = '#808080';
  tbCtx.fillRect(0, 0, 256, 256);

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

  const terrazzoMap = new THREE.CanvasTexture(tCanvas);
  terrazzoMap.colorSpace = THREE.SRGBColorSpace;
  terrazzoMap.wrapS = terrazzoMap.wrapT = THREE.RepeatWrapping;
  terrazzoMap.repeat.set(1, 1);
  terrazzoMap.anisotropy = maxAnisotropy;

  const terrazzoBump = new THREE.CanvasTexture(tbCanvas);
  terrazzoBump.wrapS = terrazzoBump.wrapT = THREE.RepeatWrapping;
  terrazzoBump.repeat.set(1, 1);

  // 2. Corridor Wall: Peeling Yellowed Plaster (top 54%) + Dark Green Enamel Wainscot (bottom 46%)
  const [wCanvas, wCtx] = createCanvas(256, 256);
  const [wbCanvas, wbCtx] = createCanvas(256, 256);

  wCtx.fillStyle = '#928868';
  wCtx.fillRect(0, 0, 256, 140);
  wbCtx.fillStyle = '#8a8a8a';
  wbCtx.fillRect(0, 0, 256, 140);

  for (let i = 0; i < 95; i++) {
    const x = rand() * 256;
    const y = rand() * 136;
    const rw = 6 + rand() * 24;
    const rh = 4 + rand() * 16;
    wCtx.fillStyle = rand() > 0.38 ? 'rgba(56, 50, 36, 0.26)' : 'rgba(192, 184, 156, 0.22)';
    wCtx.fillRect(x, y, rw, rh);
    wbCtx.fillStyle = rand() > 0.5 ? '#6e6e6e' : '#a8a8a8';
    wbCtx.fillRect(x, y, rw, rh);
  }

  wCtx.fillStyle = '#1b3527';
  wCtx.fillRect(0, 140, 256, 116);
  wbCtx.fillStyle = '#707070';
  wbCtx.fillRect(0, 140, 256, 116);

  wCtx.fillStyle = '#112018';
  wCtx.fillRect(0, 138, 256, 5);
  wbCtx.fillStyle = '#b4b4b4';
  wbCtx.fillRect(0, 138, 256, 5);

  for (let i = 0; i < 55; i++) {
    const x = rand() * 256;
    const y = 148 + rand() * 96;
    wCtx.fillStyle = 'rgba(8, 15, 11, 0.3)';
    wCtx.fillRect(x, y, 4 + rand() * 14, 2 + rand() * 8);
  }
  wCtx.fillStyle = '#0e1510';
  wCtx.fillRect(0, 240, 256, 16);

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

  return {
    terrazzoMap,
    terrazzoBump,
    wallMap,
    wallBump,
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
    unitPlaques,
    dispose: () => {
      terrazzoMap.dispose();
      terrazzoBump.dispose();
      wallMap.dispose();
      wallBump.dispose();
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
      (Object.keys(unitPlaques) as ResidentUnitId[]).forEach((k) => unitPlaques[k].dispose());
    },
  };
}
