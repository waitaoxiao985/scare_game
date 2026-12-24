import React, { useEffect, useRef, useState } from 'react';
import { ambientAudio } from '../audio/ambientAudio';
import {
  advanceTapeCorruptIntro,
  computeFallingCameraSample,
  createTapeCorruptIntroState,
  type TapeCorruptIntroPhase,
  type TapeCorruptIntroState,
} from '../utils/tapeCorruptIntroEngine';
import { formatTapeCode, getTapeMeta } from '../utils/tapeDeskEngine';

export interface TapeCorruptIntroOverlayProps {
  /** Target floor number (1..7). */
  floor: number;
  /** True once background Corridor3DScene has loaded & warmed up and is ready for Stage B stand-up. */
  sceneReady: boolean;
  /** Optional custom floor title override for the VHS OSD. */
  floorTitle?: string;
  /** Invoked once `handoff_flash` finishes so the parent transitions seamlessly to 3D stand-up. */
  onStageAComplete: () => void;
}

const CANVAS_W = 480;
const CANVAS_H = 270;

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Draws the 1999 damp Xingfuli 404 corridor from a first-person perspective driven by
 * `eyeY`, `rollRad`, `pitchOffsetRad`, `swayX`, and `forwardWalk`.
 * Pure 2D HTML5 Canvas — zero WebGL context, zero GPU contention during background 3D load.
 */
function drawCorridorView(
  ctx: CanvasRenderingContext2D,
  eyeY: number,
  rollRad: number,
  pitchOffsetRad: number,
  swayX: number,
  forwardWalk: number,
  timeSec: number,
  impactShock: number,
  trackingTear: number
): void {
  const w = CANVAS_W;
  const h = CANVAS_H;

  // Deep pitch backdrop behind rotated canvas
  ctx.fillStyle = '#040605';
  ctx.fillRect(0, 0, w, h);

  // Subtle overhead tungsten flicker
  const lampFlicker =
    0.86 +
    Math.sin(timeSec * 6.3) * 0.05 +
    (Math.sin(timeSec * 23.1) > 0.91 ? -0.22 : 0) +
    (Math.sin(timeSec * 41.7) > 0.96 ? 0.14 : 0);

  // Floor height normalization: 0 = standing (1.56m), 1 = lying on floor (0.24m)
  const lieRatio = Math.max(0, Math.min(1, (1.56 - eyeY) / (1.56 - 0.24)));

  ctx.save();
  // Overscan transform centered at screen middle so 32-degree side-fall never clips edges
  const shakeX = impactShock > 0 ? Math.sin(timeSec * 95) * impactShock * 7 : 0;
  const shakeY = impactShock > 0 ? Math.cos(timeSec * 82) * impactShock * 6 : 0;
  ctx.translate(w * 0.5 + shakeX, h * 0.5 + shakeY);
  ctx.rotate(-rollRad);

  // Vanishing point shifts dramatically down/up as head drops close to terrazzo floor
  const vpX = -swayX * 85;
  const vpY = -12 - pitchOffsetRad * 125 + lieRatio * 46;

  // Overscan bounds in local rotated coordinates
  const L = -w * 0.82;
  const R = w * 0.82;
  const T = -h * 0.95;
  const B = h * 0.95;

  // Far dark hallway opening rectangle (slightly grows during initial walk)
  const depthScale = 1 + forwardWalk * 0.22;
  const farHalfW = 28 * depthScale;
  const farTop = vpY - (34 + lieRatio * 20) * depthScale;
  const farBot = vpY + (28 - lieRatio * 14) * depthScale;

  // 1. Ceiling plane (damp concrete-grey receding into darkness)
  const ceilGrad = ctx.createLinearGradient(0, T, 0, farTop);
  ceilGrad.addColorStop(0, '#161714');
  ceilGrad.addColorStop(0.65, '#1d1e19');
  ceilGrad.addColorStop(1, '#080908');
  ctx.fillStyle = ceilGrad;
  ctx.beginPath();
  ctx.moveTo(L, T);
  ctx.lineTo(R, T);
  ctx.lineTo(vpX + farHalfW, farTop);
  ctx.lineTo(vpX - farHalfW, farTop);
  ctx.closePath();
  ctx.fill();

  // 2. Wet cold terrazzo floor plane
  const floorGrad = ctx.createLinearGradient(0, farBot, 0, B);
  floorGrad.addColorStop(0, '#070908');
  floorGrad.addColorStop(0.38, '#171c19');
  floorGrad.addColorStop(0.75, '#252b25');
  floorGrad.addColorStop(1, '#1a201b');
  ctx.fillStyle = floorGrad;
  ctx.beginPath();
  ctx.moveTo(vpX - farHalfW, farBot);
  ctx.lineTo(vpX + farHalfW, farBot);
  ctx.lineTo(R, B);
  ctx.lineTo(L, B);
  ctx.closePath();
  ctx.fill();

  // 3. Left & Right Walls — upper stained plaster + lower Xingfuli 404 dark-green wainscot
  const wainscotRatio = 0.56;
  const farWainscotY = farTop + (farBot - farTop) * wainscotRatio;
  const nearWainscotY = T + (B - T) * wainscotRatio + lieRatio * 48;

  // Upper plaster walls (ochre-grey 1999 damp plaster)
  const leftUpperGrad = ctx.createLinearGradient(L, 0, vpX - farHalfW, 0);
  leftUpperGrad.addColorStop(0, '#443d2f');
  leftUpperGrad.addColorStop(0.55, '#2d281f');
  leftUpperGrad.addColorStop(1, '#0b0c0a');
  ctx.fillStyle = leftUpperGrad;
  ctx.beginPath();
  ctx.moveTo(L, T);
  ctx.lineTo(vpX - farHalfW, farTop);
  ctx.lineTo(vpX - farHalfW, farWainscotY);
  ctx.lineTo(L, nearWainscotY);
  ctx.closePath();
  ctx.fill();

  const rightUpperGrad = ctx.createLinearGradient(R, 0, vpX + farHalfW, 0);
  rightUpperGrad.addColorStop(0, '#3e372a');
  rightUpperGrad.addColorStop(0.55, '#28241c');
  rightUpperGrad.addColorStop(1, '#0b0c0a');
  ctx.fillStyle = rightUpperGrad;
  ctx.beginPath();
  ctx.moveTo(R, T);
  ctx.lineTo(vpX + farHalfW, farTop);
  ctx.lineTo(vpX + farHalfW, farWainscotY);
  ctx.lineTo(R, nearWainscotY);
  ctx.closePath();
  ctx.fill();

  // Lower dark-green wainscot walls
  const leftLowerGrad = ctx.createLinearGradient(L, 0, vpX - farHalfW, 0);
  leftLowerGrad.addColorStop(0, '#1e3a2a');
  leftLowerGrad.addColorStop(0.55, '#13261c');
  leftLowerGrad.addColorStop(1, '#060a08');
  ctx.fillStyle = leftLowerGrad;
  ctx.beginPath();
  ctx.moveTo(L, nearWainscotY);
  ctx.lineTo(vpX - farHalfW, farWainscotY);
  ctx.lineTo(vpX - farHalfW, farBot);
  ctx.lineTo(L, B);
  ctx.closePath();
  ctx.fill();

  const rightLowerGrad = ctx.createLinearGradient(R, 0, vpX + farHalfW, 0);
  rightLowerGrad.addColorStop(0, '#1a3425');
  rightLowerGrad.addColorStop(0.55, '#112118');
  rightLowerGrad.addColorStop(1, '#060a08');
  ctx.fillStyle = rightLowerGrad;
  ctx.beginPath();
  ctx.moveTo(R, nearWainscotY);
  ctx.lineTo(vpX + farHalfW, farWainscotY);
  ctx.lineTo(vpX + farHalfW, farBot);
  ctx.lineTo(R, B);
  ctx.closePath();
  ctx.fill();

  // Dark wood dado rail trim separating plaster & green wainscot
  ctx.strokeStyle = '#0c140f';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(L, nearWainscotY);
  ctx.lineTo(vpX - farHalfW, farWainscotY);
  ctx.moveTo(R, nearWainscotY);
  ctx.lineTo(vpX + farHalfW, farWainscotY);
  ctx.stroke();

  // 4. Perspective terrazzo floor tile seams & damp light reflection streaks
  ctx.strokeStyle = 'rgba(10, 14, 12, 0.55)';
  ctx.lineWidth = 1;
  for (let i = -3; i <= 3; i++) {
    const t = i / 3;
    ctx.beginPath();
    ctx.moveTo(vpX + t * farHalfW, farBot);
    ctx.lineTo(vpX + t * (R - L) * 0.5, B);
    ctx.stroke();
  }
  const tileSteps = 9;
  for (let i = 1; i <= tileSteps; i++) {
    const raw = ((i + forwardWalk * 1.8) % tileSteps) / tileSteps;
    const persp = raw * raw;
    const y = farBot + (B - farBot) * persp;
    const leftX = (vpX - farHalfW) + (L - (vpX - farHalfW)) * persp;
    const rightX = (vpX + farHalfW) + (R - (vpX + farHalfW)) * persp;
    ctx.strokeStyle = `rgba(8, 12, 10, ${0.22 + persp * 0.45})`;
    ctx.beginPath();
    ctx.moveTo(leftX, y);
    ctx.lineTo(rightX, y);
    ctx.stroke();

    // Recessed side-wall tenement door silhouettes & ceiling crossbeams
    if (i % 3 === 1 && persp > 0.08 && persp < 0.78) {
      const topY = farTop + (T - farTop) * persp;
      ctx.strokeStyle = `rgba(12, 13, 11, ${0.35 + persp * 0.4})`;
      ctx.lineWidth = 2 + persp * 4;
      ctx.beginPath();
      ctx.moveTo(leftX, topY);
      ctx.lineTo(rightX, topY);
      ctx.stroke();
      ctx.lineWidth = 1;

      // Side apartment dark wood doors on left & right walls
      const p2 = Math.min(0.95, persp * 1.28);
      const lx1 = (vpX - farHalfW) + (L - (vpX - farHalfW)) * persp;
      const lx2 = (vpX - farHalfW) + (L - (vpX - farHalfW)) * p2;
      const lyBot1 = farBot + (B - farBot) * persp;
      const lyBot2 = farBot + (B - farBot) * p2;
      const lyTop1 = farTop + (T - farTop) * persp + (lyBot1 - (farTop + (T - farTop) * persp)) * 0.16;
      const lyTop2 = farTop + (T - farTop) * p2 + (lyBot2 - (farTop + (T - farTop) * p2)) * 0.16;
      ctx.fillStyle = `rgba(19, 14, 11, ${0.5 + persp * 0.4})`;
      ctx.beginPath();
      ctx.moveTo(lx1, lyTop1);
      ctx.lineTo(lx2, lyTop2);
      ctx.lineTo(lx2, lyBot2);
      ctx.lineTo(lx1, lyBot1);
      ctx.closePath();
      ctx.fill();

      const rx1 = (vpX + farHalfW) + (R - (vpX + farHalfW)) * persp;
      const rx2 = (vpX + farHalfW) + (R - (vpX + farHalfW)) * p2;
      ctx.beginPath();
      ctx.moveTo(rx1, lyTop1);
      ctx.lineTo(rx2, lyTop2);
      ctx.lineTo(rx2, lyBot2);
      ctx.lineTo(rx1, lyBot1);
      ctx.closePath();
      ctx.fill();
    }
  }

  // 5. Far dark corridor end wall & ominous doorway silhouette
  ctx.fillStyle = '#050706';
  ctx.fillRect(vpX - farHalfW, farTop, farHalfW * 2, farBot - farTop);
  ctx.strokeStyle = 'rgba(42, 62, 48, 0.35)';
  ctx.lineWidth = 1;
  ctx.strokeRect(vpX - farHalfW * 0.52, farTop + (farBot - farTop) * 0.14, farHalfW * 1.04, (farBot - farTop) * 0.86);

  // 6. Flickering overhead warm tungsten corridor bulbs + damp floor puddle gleam
  const bulbDepths = [0.12, 0.34, 0.68];
  for (let b = 0; b < bulbDepths.length; b++) {
    const d = bulbDepths[b];
    const by = farTop + (T - farTop) * d + 4 + d * 12;
    const radius = (14 + d * 42) * lampFlicker;
    const glow = ctx.createRadialGradient(vpX, by, 1, vpX, by, radius);
    glow.addColorStop(0, `rgba(255, 224, 148, ${0.72 * lampFlicker})`);
    glow.addColorStop(0.28, `rgba(222, 162, 74, ${0.28 * lampFlicker})`);
    glow.addColorStop(1, 'rgba(222, 162, 74, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(vpX - radius, by - radius, radius * 2, radius * 2);

    // Crisp pixel bulb core
    ctx.fillStyle = '#fff1c2';
    ctx.fillRect(Math.round(vpX - 2 - d * 2), Math.round(by - 1), Math.round(4 + d * 4), Math.round(2 + d * 2));

    // Faint wet terrazzo floor reflection streak directly below bulb
    const reflY = farBot + (B - farBot) * d;
    const reflGrad = ctx.createRadialGradient(vpX, reflY, 1, vpX, reflY, radius * 0.85);
    reflGrad.addColorStop(0, `rgba(218, 178, 108, ${0.18 * lampFlicker})`);
    reflGrad.addColorStop(1, 'rgba(218, 178, 108, 0)');
    ctx.fillStyle = reflGrad;
    ctx.fillRect(vpX - radius, reflY - radius * 0.45, radius * 2, radius * 0.9);
  }

  // 7. When lying cheek-down on the floor, show subtle close terrazzo grit at bottom foreground
  if (lieRatio > 0.65) {
    const gritAlpha = (lieRatio - 0.65) / 0.35;
    const fgGrad = ctx.createLinearGradient(0, h * 0.32, 0, B);
    fgGrad.addColorStop(0, 'rgba(12, 16, 14, 0)');
    fgGrad.addColorStop(1, `rgba(10, 14, 12, ${0.58 * gritAlpha})`);
    ctx.fillStyle = fgGrad;
    ctx.fillRect(L, h * 0.32, R - L, B - h * 0.32);
  }

  ctx.restore();

  // 8. Analog VHS horizontal scanlines & subtle rolling tracking distortion
  ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
  for (let y = 0; y < h; y += 3) {
    ctx.fillRect(0, y, w, 1);
  }

  if (trackingTear > 0.05) {
    const tearRng = makeRng(Math.floor(timeSec * 30) * 7919 + 404);
    const bandCount = Math.ceil(trackingTear * 5);
    for (let i = 0; i < bandCount; i++) {
      const by = Math.floor(tearRng() * h);
      const bh = 2 + Math.floor(tearRng() * 5);
      ctx.fillStyle = `rgba(205, 224, 212, ${trackingTear * (0.1 + tearRng() * 0.16)})`;
      ctx.fillRect(0, by, w, bh);
    }
  }

  // Subtle wide-open-eyes peripheral breath vignette (NEVER blacks out — eyes remain wide open!)
  const breathVig = 0.5 + Math.sin(timeSec * 2.4) * 0.04;
  const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.24, w * 0.5, h * 0.5, w * 0.66);
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(1, `rgba(2, 4, 3, ${breathVig})`);
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);
}

/**
 * Draws the prominent stuttering damaged-tape mosaic block dead-center in the frame
 * while the protagonist lies immobilized staring down the corridor.
 */
function drawCenterCorruptMosaic(
  ctx: CanvasRenderingContext2D,
  phase: TapeCorruptIntroPhase,
  handoffProgress: number,
  timeSec: number,
  floor: number
): void {
  const w = CANVAS_W;
  const h = CANVAS_H;

  // Stuttering VHS corruption clock: irregular pauses & sudden jumps feel genuinely jammed
  const stutterBucket = Math.floor(timeSec * 8.5 + Math.sin(timeSec * 3.1) * 1.4);
  const rng = makeRng(stutterBucket * 104729 + floor * 997 + 1999);

  const mw = Math.round(w * 0.36); // ~173px
  const mh = Math.round(h * 0.28); // ~76px
  const jitterX = rng() > 0.68 ? Math.round((rng() - 0.5) * 8) : 0;
  const jitterY = rng() > 0.78 ? Math.round((rng() - 0.5) * 4) : 0;
  const x0 = Math.round((w - mw) * 0.5) + jitterX;
  const y0 = Math.round((h - mh) * 0.5) + jitterY;

  const fadeScale = phase === 'handoff_flash' ? Math.max(0, 1 - handoffProgress * 1.35) : 1;
  if (fadeScale <= 0.02) return;

  ctx.save();
  ctx.globalAlpha = fadeScale;

  // Dark corrupted block backing
  ctx.fillStyle = '#070a09';
  ctx.fillRect(x0 - 2, y0 - 2, mw + 4, mh + 4);

  // Chunky corrupted macroblock mosaic cells
  const palette = [
    '#14241b',
    '#284536',
    '#4b6b59',
    '#1a1d1c',
    '#090b0a',
    '#524634',
    '#7c6c52',
    '#662b26',
    '#345c63',
    '#8c9990',
    '#212926',
    '#4f2c3f',
  ];

  const cellW = 11;
  const cellH = 9;
  for (let cy = 0; cy < mh; cy += cellH) {
    const rowShift = rng() > 0.76 ? Math.round((rng() - 0.5) * 14) : 0;
    const ch = Math.min(cellH, mh - cy);
    for (let cx = 0; cx < mw; cx += cellW) {
      const cw = Math.min(cellW, mw - cx);
      const col = palette[Math.floor(rng() * palette.length)];
      ctx.fillStyle = col;
      ctx.fillRect(x0 + cx + rowShift, y0 + cy, cw, ch);

      // Occasional horizontal RGB chroma dropout slice inside block
      if (rng() > 0.87) {
        ctx.fillStyle = rng() > 0.5 ? 'rgba(92, 232, 168, 0.42)' : 'rgba(218, 68, 56, 0.42)';
        ctx.fillRect(x0 + cx + rowShift, y0 + cy + 2, cw, Math.max(2, ch - 5));
      }
    }
  }

  // Horizontal RGB tracking-tear slivers poking slightly past left/right edges of central mosaic
  const tearCount = 5;
  for (let i = 0; i < tearCount; i++) {
    const ty = y0 + Math.floor(rng() * mh);
    const th = 1 + Math.floor(rng() * 3);
    const protrude = 8 + Math.floor(rng() * 24);
    const onLeft = rng() > 0.5;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(196, 234, 212, 0.55)' : 'rgba(214, 72, 60, 0.48)';
    if (onLeft) {
      ctx.fillRect(x0 - protrude, ty, protrude + 18, th);
    } else {
      ctx.fillRect(x0 + mw - 18, ty, protrude + 18, th);
    }
  }

  // Corner tracking brackets around damaged central mosaic
  ctx.strokeStyle = 'rgba(222, 240, 228, 0.65)';
  ctx.lineWidth = 1.5;
  const bLen = 10;
  ctx.beginPath();
  // TL
  ctx.moveTo(x0 - 4, y0 - 4 + bLen);
  ctx.lineTo(x0 - 4, y0 - 4);
  ctx.lineTo(x0 - 4 + bLen, y0 - 4);
  // TR
  ctx.moveTo(x0 + mw + 4 - bLen, y0 - 4);
  ctx.lineTo(x0 + mw + 4, y0 - 4);
  ctx.lineTo(x0 + mw + 4, y0 - 4 + bLen);
  // BL
  ctx.moveTo(x0 - 4, y0 + mh + 4 - bLen);
  ctx.lineTo(x0 - 4, y0 + mh + 4);
  ctx.lineTo(x0 - 4 + bLen, y0 + mh + 4);
  // BR
  ctx.moveTo(x0 + mw + 4 - bLen, y0 + mh + 4);
  ctx.lineTo(x0 + mw + 4, y0 + mh + 4);
  ctx.lineTo(x0 + mw + 4, y0 + mh + 4 - bLen);
  ctx.stroke();

  // Crisp retro caption strip anchored cleanly below the central corrupt mosaic block
  const dotPhase = Math.floor(timeSec * 3) % 4;
  const dots = '.'.repeat(dotPhase);
  const labelText =
    phase === 'handoff_flash'
      ? 'SIGNAL LOCKED · 磁带信号已恢复'
      : `TRACKING ERROR · 磁带画面受损 · 读取中${dots}`;

  const pillW = Math.max(mw + 52, 232);
  const pillX = Math.round((w - pillW) * 0.5);
  const pillY = y0 + mh + 9;
  ctx.fillStyle = 'rgba(6, 9, 8, 0.84)';
  ctx.fillRect(pillX, pillY, pillW, 18);
  ctx.strokeStyle =
    phase === 'handoff_flash' ? 'rgba(122, 255, 178, 0.6)' : 'rgba(228, 192, 108, 0.45)';
  ctx.lineWidth = 1;
  ctx.strokeRect(pillX, pillY, pillW, 18);

  ctx.fillStyle = phase === 'handoff_flash' ? '#7effb4' : '#f2dfaf';
  ctx.font = 'bold 10px "IBM Plex Mono", "Noto Serif SC", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(labelText, w * 0.5, pillY + 9.5);
  ctx.restore();
}

function drawVhsOsd(
  ctx: CanvasRenderingContext2D,
  floor: number,
  floorTitle: string,
  state: TapeCorruptIntroState,
  timeSec: number
): void {
  const w = CANVAS_W;
  const h = CANVAS_H;
  const tapeCode = formatTapeCode(floor);

  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  // 0..0.45s bold PLAY ▶ OSD banner + initial tape static snow burst
  if (state.phase === 'falling' && state.phaseElapsedMs < 460) {
    const burst = 1 - state.phaseElapsedMs / 460;
    const rng = makeRng(Math.floor(timeSec * 60) * 3571 + floor * 31);
    ctx.fillStyle = `rgba(186, 212, 198, ${burst * 0.24})`;
    for (let i = 0; i < 65; i++) {
      ctx.fillRect(Math.floor(rng() * w), Math.floor(rng() * h), 4 + Math.floor(rng() * 14), 2);
    }

    ctx.fillStyle = '#7effb2';
    ctx.font = 'bold 18px "IBM Plex Mono", monospace';
    ctx.fillText(`PLAY ▶  ${tapeCode} · ${floor}F`, 22, 22);

    ctx.fillStyle = 'rgba(232, 246, 236, 0.92)';
    ctx.font = 'bold 13px "Noto Serif SC", "SimHei", serif';
    ctx.fillText(floorTitle, 22, 46);
  } else {
    // Persistent compact VHS deck HUD stamp
    const blink = Math.floor(timeSec * 2.2) % 2 === 0;
    ctx.fillStyle =
      state.phase === 'frozen_mosaic'
        ? blink
          ? '#ff7a6b'
          : '#d6a962'
        : '#7effb2';
    ctx.font = 'bold 11px "IBM Plex Mono", monospace';
    const statusTag =
      state.phase === 'frozen_mosaic'
        ? `TRACKING // ${tapeCode}`
        : `PLAY ▶  ${tapeCode} · ${floor}F`;
    ctx.fillText(statusTag, 16, 14);
  }

  // Bottom-right 1999 date code
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(218, 232, 222, 0.72)';
  ctx.font = 'bold 10px "IBM Plex Mono", monospace';
  ctx.fillText(`1999-11-27  SP  ${floor}F`, w - 16, h - 22);

  // Brief bright horizontal signal-lock sweep during handoff_flash
  if (state.phase === 'handoff_flash') {
    const sweepAlpha = Math.sin(state.handoffProgress * Math.PI) * 0.62;
    ctx.fillStyle = `rgba(210, 242, 224, ${sweepAlpha})`;
    ctx.fillRect(0, 0, w, h);
    const barY = Math.round(h * state.handoffProgress);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.fillRect(0, barY - 4, w, 8);
  }

  ctx.restore();
}

export const TapeCorruptIntroOverlay: React.FC<TapeCorruptIntroOverlayProps> = ({
  floor,
  sceneReady,
  floorTitle,
  onStageAComplete,
}) => {
  const meta = getTapeMeta(floor);
  const resolvedTitle = floorTitle?.trim() || `${meta.code} ${meta.labelTitle}`;

  const [phase, setPhase] = useState<TapeCorruptIntroPhase>('falling');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<TapeCorruptIntroState>(createTapeCorruptIntroState(floor));
  const sceneReadyRef = useRef<boolean>(sceneReady);
  const completedRef = useRef<boolean>(false);
  const onCompleteRef = useRef(onStageAComplete);

  sceneReadyRef.current = sceneReady;
  onCompleteRef.current = onStageAComplete;

  // Reset cleanly if invoked for a different floor
  useEffect(() => {
    completedRef.current = false;
    stateRef.current = createTapeCorruptIntroState(floor);
    setPhase('falling');
  }, [floor]);

  // Publish read-only DOM probe for automated verification
  useEffect(() => {
    document.body.dataset.tapeIntroPhase = phase;
    return () => {
      delete document.body.dataset.tapeIntroPhase;
    };
  }, [phase]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cancelled = false;
    let rafId = 0;
    let lastNowMs = performance.now();
    let lastDrawMs = 0;
    const startMs = lastNowMs;

    let fallThudPlayed = false;
    let mosaicGlitchPlayed = false;
    let handoffLockPlayed = false;

    const tick = (nowMs: number) => {
      if (cancelled) return;
      const dtMs = Math.min(80, Math.max(0, nowMs - lastNowMs));
      lastNowMs = nowMs;

      const prevState = stateRef.current;
      const nextState = advanceTapeCorruptIntro(prevState, dtMs, sceneReadyRef.current);
      stateRef.current = nextState;

      if (nextState.phase !== prevState.phase) {
        setPhase(nextState.phase);
      }

      // Authentic real-sample .ogg audio cues (zero hand synthesis!)
      if (!fallThudPlayed && nextState.fallProgress >= 0.76) {
        fallThudPlayed = true;
        try {
          ambientAudio.playDoorThudBehindDoor();
        } catch {
          // Ignore audio errors in headless environments
        }
      }
      if (!mosaicGlitchPlayed && nextState.phase === 'frozen_mosaic') {
        mosaicGlitchPlayed = true;
        try {
          ambientAudio.playRadioCutoffBehindDoor();
        } catch {
          // Ignore audio errors in headless environments
        }
      }
      if (!handoffLockPlayed && nextState.phase === 'handoff_flash') {
        handoffLockPlayed = true;
        try {
          ambientAudio.playWalkieSquelch(true);
        } catch {
          // Ignore audio errors in headless environments
        }
      }

      if (nextState.phase === 'done') {
        if (!completedRef.current) {
          completedRef.current = true;
          onCompleteRef.current();
        }
        return;
      }

      // Lightly throttle 2D redraw during `frozen_mosaic` (~24fps) to yield maximum CPU/GPU to background 3D load
      const minIntervalMs = nextState.phase === 'frozen_mosaic' ? 40 : 16;
      if (nowMs - lastDrawMs >= minIntervalMs) {
        lastDrawMs = nowMs;
        const timeSec = (nowMs - startMs) / 1000;
        const cam = computeFallingCameraSample(nextState.fallProgress);

        drawCorridorView(
          ctx,
          cam.eyeY,
          cam.rollRad,
          cam.pitchOffsetRad,
          cam.swayX,
          cam.forwardWalk,
          timeSec,
          nextState.phase === 'falling' ? cam.impactShock : 0,
          nextState.phase === 'falling' ? cam.trackingTear : 0.14
        );

        if (nextState.mosaicActive) {
          drawCenterCorruptMosaic(ctx, nextState.phase, nextState.handoffProgress, timeSec, nextState.floor);
        }

        drawVhsOsd(ctx, nextState.floor, resolvedTitle, nextState, timeSec);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [floor, resolvedTitle]);

  return (
    <div
      data-testid="tape-corrupt-intro"
      data-tape-intro-phase={phase}
      data-floor={floor}
      role="status"
      aria-live="polite"
      aria-label={`正在读取 ${floor}F 受损录像带`}
      className="fixed inset-0 z-40 select-none overflow-hidden bg-[#040605]"
    >
      <canvas
        ref={canvasRef}
        width={CANVAS_W}
        height={CANVAS_H}
        className="pixel-retro-canvas block h-full w-full"
        style={{ imageRendering: 'pixelated' }}
      />
    </div>
  );
};
