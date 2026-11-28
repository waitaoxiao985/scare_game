import type { CoverPreset, FramingMode, LightingMood, LightingMoodId } from '../data/gameData';
import { GAME_META } from '../data/gameData';

/** Classic 4x4 Bayer ordered dithering matrix matching PixelRenderer.js aesthetic */
export const BAYER_4X4: readonly (readonly number[])[] = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

export interface CoverConfig {
  presetId: CoverPreset['id'];
  moodId: LightingMoodId;
  framing: FramingMode;
  pixelStrength: number; // 0..100
  crtStrength: number; // 0..100
  flashlightEnabled: boolean;
  showLogline: boolean;
}

export interface ComputedLighting {
  brightness: number;
  contrast: number;
  saturate: number;
  hueRotate: number;
  lampOpacity: number;
  cssFilter: string;
}

/**
 * Pure lighting calculator for the corridor bulb & blackout states.
 * Deterministic and unit-tested.
 */
export function computeLightingState(
  mood: LightingMood,
  flickerPulse: number,
  stompBoost: number,
  flashlightOn: boolean
): ComputedLighting {
  const clampedPulse = Math.max(-0.35, Math.min(0.25, flickerPulse));
  const clampedBoost = Math.max(0, Math.min(1, stompBoost));

  const baseBrightness =
    mood.id === 'blackout'
      ? mood.brightness + (flashlightOn ? 0.14 : -0.1) + clampedBoost * 0.12
      : mood.brightness + clampedPulse * 0.22 + clampedBoost * 0.24;

  const brightness = Number(Math.max(0.32, Math.min(1.45, baseBrightness)).toFixed(3));
  const contrast = Number((mood.contrast + clampedBoost * 0.05).toFixed(3));
  const saturate = Number(mood.saturate.toFixed(3));
  const hueRotate = mood.hueRotate;
  const lampOpacity = Number(
    Math.max(
      0.08,
      Math.min(
        1,
        (mood.id === 'blackout' ? 0.22 : 0.78) + clampedPulse * 0.6 + clampedBoost * 0.35
      )
    ).toFixed(3)
  );

  const cssFilter = `brightness(${brightness}) contrast(${contrast}) saturate(${saturate}) hue-rotate(${hueRotate}deg)`;
  return { brightness, contrast, saturate, hueRotate, lampOpacity, cssFilter };
}

/**
 * Normalizes a Bayer 4x4 matrix threshold at pixel coordinate (x, y) into [-0.5, 0.5).
 */
export function getBayerThreshold(x: number, y: number): number {
  const bx = ((Math.floor(x) % 4) + 4) % 4;
  const by = ((Math.floor(y) % 4) + 4) % 4;
  return BAYER_4X4[by][bx] / 16 - 0.5;
}

/**
 * Computes deterministic export canvas dimensions for a chosen framing mode.
 */
export function getExportDimensions(framing: FramingMode): { width: number; height: number } {
  if (framing === 'poster') {
    return { width: 1080, height: 1440 };
  }
  return { width: 1920, height: 1080 };
}

/**
 * Builds a clean, predictable download filename for exported cover PNGs.
 */
export function buildExportFilename(
  presetId: CoverPreset['id'],
  framing: FramingMode,
  moodId: LightingMoodId
): string {
  return `xingfuli404-cover-${presetId}-${framing}-${moodId}.png`;
}

/**
 * Generates clean, copy-ready HTML + CSS drop-in code specifically matching
 * waitaoxiao985/scare_game's index.html IDs (#title-screen, #btn-start, #btn-archive).
 */
export function generateDropInSnippet(
  preset: CoverPreset,
  mood: LightingMood,
  config: CoverConfig
): string {
  const scanlineAlpha = (0.04 + (config.crtStrength / 100) * 0.14).toFixed(2);
  const bgFile = `./docs/cover-${preset.id}.png`;
  return `<!-- 适配 waitaoxiao985/scare_game/index.html 的标题封面改版片段 -->
<!-- 1. 将导出的高清封面图保存至 ${bgFile}（或在 #title-screen 背景下保留 3D 实时镜头） -->
<style>
  #title-screen {
    position: fixed;
    inset: 0;
    z-index: 32;
    display: flex;
    align-items: center;
    padding: clamp(32px, 6vw, 88px);
    background:
      linear-gradient(92deg, rgba(5, 7, 6, 0.94) 0%, rgba(5, 7, 6, 0.78) 38%, rgba(5, 7, 6, 0.18) 72%, rgba(5, 7, 6, 0.45) 100%),
      url('${bgFile}') center right / cover no-repeat;
    color: #ece6cf;
  }

  #title-screen::after {
    content: '';
    position: absolute;
    inset: 0;
    pointer-events: none;
    background:
      repeating-linear-gradient(
        to bottom,
        rgba(0, 0, 0, ${scanlineAlpha}) 0px,
        rgba(0, 0, 0, ${scanlineAlpha}) 1px,
        transparent 2px,
        transparent 4px
      );
  }

  .cover-lockup {
    position: relative;
    z-index: 2;
    max-width: 460px;
    text-align: left;
  }

  .cover-plaque {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    border: 1px solid rgba(226, 184, 87, 0.42);
    background: rgba(20, 38, 28, 0.86);
    padding: 4px 12px;
    font-size: 12px;
    letter-spacing: 3px;
    color: #e2b857;
    margin-bottom: 18px;
  }

  .cover-title {
    font-size: clamp(44px, 5.2vw, 68px);
    font-weight: 900;
    letter-spacing: 8px;
    line-height: 1.08;
    color: #f0e8d0;
    text-shadow: 0 4px 24px rgba(0, 0, 0, 0.92), 0 0 28px ${mood.lampGlowRgba};
  }

  .cover-subtitle {
    margin-top: 10px;
    font-size: 18px;
    letter-spacing: 10px;
    color: #c93b32;
  }

  .cover-logline {
    margin: 22px 0 32px;
    font-size: 14px;
    line-height: 1.85;
    color: rgba(220, 224, 206, 0.82);
  }

  .cover-actions {
    display: flex;
    flex-direction: column;
    gap: 12px;
    max-width: 260px;
  }
</style>

<div id="title-screen" class="full-screen">
  <div class="cover-lockup">
    <div class="cover-plaque">${GAME_META.docNo} · 1999-11-27</div>
    <h1 class="cover-title">${GAME_META.title}</h1>
    <div class="cover-subtitle">${GAME_META.subtitle}</div>
    <p class="cover-logline">${GAME_META.logline}</p>
    <div class="cover-actions">
      <button class="btn primary" id="btn-start">开 始 巡 楼</button>
      <button class="btn" id="btn-archive">异 常 档 案 簿</button>
    </div>
  </div>
</div>`;
}

/**
 * Composites the selected cover artwork + Bayer pixelation + lighting grade +
 * CRT scanlines + bespoke 1999 Chinese plaque title lockup onto a target 2D canvas
 * for high-resolution PNG export.
 */
export function renderExportCoverToCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  img: HTMLImageElement,
  preset: CoverPreset,
  mood: LightingMood,
  config: CoverConfig
): void {
  ctx.save();
  ctx.fillStyle = '#050706';
  ctx.fillRect(0, 0, width, height);

  // 1. Draw image with cover-fit (and optional pixelation downscale pass)
  const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
  const canvasRatio = width / height;
  let drawW = width;
  let drawH = height;
  let offsetX = 0;
  let offsetY = 0;

  if (imgRatio > canvasRatio) {
    drawH = height;
    drawW = height * imgRatio;
    offsetX = (width - drawW) * 0.65; // bias slightly right to preserve focal corridor
  } else {
    drawW = width;
    drawH = width / imgRatio;
    offsetY = (height - drawH) * 0.5;
  }

  const lighting = computeLightingState(mood, 0, 0, config.flashlightEnabled);

  if (config.pixelStrength > 12) {
    // Low-res offscreen pass to faithfully recreate scgame's retro pixel aesthetic
    const scaleFactor = 1 - (config.pixelStrength / 100) * 0.72; // down to ~28% res
    const lowW = Math.max(240, Math.round(width * scaleFactor));
    const lowH = Math.max(180, Math.round(height * scaleFactor));
    const off = document.createElement('canvas');
    off.width = lowW;
    off.height = lowH;
    const octx = off.getContext('2d');
    if (octx) {
      octx.filter = lighting.cssFilter;
      const sx = lowW / width;
      const sy = lowH / height;
      octx.drawImage(img, offsetX * sx, offsetY * sy, drawW * sx, drawH * sy);

      // Apply subtle Bayer 4x4 ordered dithering quantization
      const imageData = octx.getImageData(0, 0, lowW, lowH);
      const data = imageData.data;
      const ditherAmp = (config.pixelStrength / 100) * 18;
      for (let y = 0; y < lowH; y++) {
        for (let x = 0; x < lowW; x++) {
          const idx = (y * lowW + x) * 4;
          const bayer = getBayerThreshold(x, y) * ditherAmp;
          data[idx] = Math.max(0, Math.min(255, data[idx] + bayer));
          data[idx + 1] = Math.max(0, Math.min(255, data[idx + 1] + bayer));
          data[idx + 2] = Math.max(0, Math.min(255, data[idx + 2] + bayer));
        }
      }
      octx.putImageData(imageData, 0, 0);

      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(off, 0, 0, width, height);
      ctx.imageSmoothingEnabled = true;
    }
  } else {
    ctx.filter = lighting.cssFilter;
    ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
    ctx.filter = 'none';
  }

  // 2. Mood color wash & directional legibility scrim
  ctx.fillStyle = mood.tintRgba;
  ctx.fillRect(0, 0, width, height);

  const isPoster = config.framing === 'poster';
  if (isPoster) {
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, 'rgba(5, 7, 6, 0.90)');
    grad.addColorStop(0.32, 'rgba(5, 7, 6, 0.56)');
    grad.addColorStop(0.55, 'rgba(5, 7, 6, 0.08)');
    grad.addColorStop(0.84, 'rgba(5, 7, 6, 0.35)');
    grad.addColorStop(1, 'rgba(5, 7, 6, 0.92)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else {
    const grad = ctx.createLinearGradient(0, 0, width, 0);
    grad.addColorStop(0, 'rgba(5, 7, 6, 0.95)');
    grad.addColorStop(0.32, 'rgba(5, 7, 6, 0.80)');
    grad.addColorStop(0.56, 'rgba(5, 7, 6, 0.14)');
    grad.addColorStop(1, 'rgba(5, 7, 6, 0.28)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }

  // 3. Radial corridor lamp halo
  const lx = preset.lampOrigin.x * width;
  const ly = preset.lampOrigin.y * height;
  const halo = ctx.createRadialGradient(lx, ly, 4, lx, ly, Math.min(width, height) * 0.36);
  halo.addColorStop(0, mood.lampGlowRgba);
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, width, height);

  // 4. CRT scanlines & vignette
  if (config.crtStrength > 0) {
    const alpha = (config.crtStrength / 100) * 0.22;
    ctx.fillStyle = `rgba(0, 0, 0, ${alpha.toFixed(3)})`;
    for (let y = 0; y < height; y += 4) {
      ctx.fillRect(0, y, width, 1.5);
    }
  }

  const vig = ctx.createRadialGradient(
    width * 0.5,
    height * 0.5,
    Math.min(width, height) * 0.32,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.72
  );
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(2,4,3,0.68)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  // 5. Title Lockup (1999 Enamel Building Plaque + Title + Crimson Seal)
  ctx.textBaseline = 'top';
  if (isPoster) {
    const centerX = width * 0.5;
    // Top lead-print colophon
    ctx.font = '500 22px "IBM Plex Mono", monospace';
    ctx.fillStyle = 'rgba(226, 184, 87, 0.84)';
    ctx.textAlign = 'center';
    ctx.fillText('城南供电所 · 一九九九年十一月廿七日 · 供南字第 044 号', centerX, 76);

    // Enamel plaque frame
    const plaqueW = 680;
    const plaqueH = 196;
    const px = centerX - plaqueW / 2;
    const py = 132;
    ctx.fillStyle = 'rgba(18, 34, 24, 0.88)';
    ctx.fillRect(px, py, plaqueW, plaqueH);
    ctx.strokeStyle = 'rgba(226, 184, 87, 0.58)';
    ctx.lineWidth = 3;
    ctx.strokeRect(px, py, plaqueW, plaqueH);
    ctx.strokeStyle = 'rgba(226, 184, 87, 0.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(px + 10, py + 10, plaqueW - 20, plaqueH - 20);

    // Main title inside plaque
    ctx.font = '900 104px "Noto Serif SC", "Songti SC", serif';
    ctx.fillStyle = '#f2ebd4';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
    ctx.shadowBlur = 18;
    ctx.fillText('幸福里 404', centerX, py + 42);
    ctx.shadowBlur = 0;

    // Subtitle
    ctx.font = '700 38px "Noto Serif SC", "Songti SC", serif';
    ctx.fillStyle = '#d43f35';
    ctx.fillText('夜 间 抄 表 守 则', centerX, py + plaqueH + 34);

    // Bottom logline
    if (config.showLogline) {
      ctx.font = '400 26px "Noto Serif SC", "Songti SC", serif';
      ctx.fillStyle = 'rgba(232, 228, 210, 0.86)';
      ctx.fillText(`「${GAME_META.logline}」`, centerX, height - 118);
    }
  } else {
    const leftX = 120;
    const topY = config.framing === 'capsule' ? 300 : 250;
    ctx.textAlign = 'left';

    // Top document metadata
    ctx.font = '500 20px "IBM Plex Mono", monospace';
    ctx.fillStyle = 'rgba(226, 184, 87, 0.82)';
    ctx.fillText('城南供电所 · 1999-11-27 · 供南字第 044 号', leftX, topY - 52);

    // Enamel house-number plaque accent bar
    ctx.fillStyle = 'rgba(24, 48, 34, 0.92)';
    ctx.fillRect(leftX, topY, 640, 178);
    ctx.strokeStyle = 'rgba(226, 184, 87, 0.55)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(leftX, topY, 640, 178);
    ctx.strokeStyle = 'rgba(226, 184, 87, 0.2)';
    ctx.lineWidth = 1;
    ctx.strokeRect(leftX + 10, topY + 10, 620, 158);

    // Corner rivets
    const rivets = [
      [leftX + 20, topY + 20],
      [leftX + 620, topY + 20],
      [leftX + 20, topY + 158],
      [leftX + 620, topY + 158],
    ];
    ctx.fillStyle = 'rgba(226, 184, 87, 0.55)';
    for (const [rx, ry] of rivets) {
      ctx.beginPath();
      ctx.arc(rx, ry, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Main title
    ctx.font = '900 102px "Noto Serif SC", "Songti SC", serif';
    ctx.fillStyle = '#f3ecd6';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
    ctx.shadowBlur = 16;
    ctx.fillText('幸福里 404', leftX + 42, topY + 36);
    ctx.shadowBlur = 0;

    // Crimson seal stamp
    ctx.save();
    ctx.translate(leftX + 676, topY + 24);
    ctx.rotate(-0.12);
    ctx.strokeStyle = '#c4342b';
    ctx.lineWidth = 3;
    ctx.strokeRect(0, 0, 82, 82);
    ctx.font = '700 22px "Noto Serif SC", serif';
    ctx.fillStyle = '#c4342b';
    ctx.textAlign = 'center';
    ctx.fillText('封存', 41, 16);
    ctx.fillText('待拆', 41, 46);
    ctx.restore();

    // Subtitle
    ctx.textAlign = 'left';
    ctx.font = '700 38px "Noto Serif SC", "Songti SC", serif';
    ctx.fillStyle = '#d43f35';
    ctx.fillText('夜 间 抄 表 守 则', leftX + 6, topY + 206);

    // Subtle hairline rule
    ctx.fillStyle = 'rgba(226, 184, 87, 0.32)';
    ctx.fillRect(leftX + 6, topY + 266, 420, 1.5);

    if (config.showLogline) {
      ctx.font = '400 26px "Noto Serif SC", "Songti SC", serif';
      ctx.fillStyle = 'rgba(225, 228, 212, 0.84)';
      ctx.fillText(GAME_META.logline, leftX + 6, topY + 292);
    }

    // Footer imprint
    ctx.font = '400 18px "IBM Plex Mono", monospace';
    ctx.fillStyle = 'rgba(164, 176, 156, 0.65)';
    ctx.fillText('FIRST-PERSON RETRO 3D PIXEL FOLKLORE HORROR · 1F–7F', leftX + 6, height - 86);
  }

  ctx.restore();
}
