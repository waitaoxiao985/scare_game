import React, { useEffect, useRef, useState } from 'react';
import { ambientAudio } from '../audio/ambientAudio';
import {
  TAPE_INTRO_FALL_MS,
  TAPE_INTRO_STORY_CUES,
  advanceTapeCorruptIntro,
  computeFallingCameraSample,
  createTapeCorruptIntroState,
  getActiveTapeIntroCue,
  type TapeCorruptIntroPhase,
  type TapeCorruptIntroState,
  type TapeIntroStoryCue,
} from '../utils/tapeCorruptIntroEngine';
import { formatTapeCode, getTapeMeta } from '../utils/tapeDeskEngine';

export interface TapeCorruptIntroOverlayProps {
  /** Target floor number (1..7). */
  floor: number;
  /** True once background Corridor3DScene has loaded & warmed up and is ready for Stage B stand-up. */
  sceneReady: boolean;
  /** Optional custom floor title override for the VHS OSD. */
  floorTitle?: string;
  /**
   * Invoked once the cutscene finishes collapsing onto the floor and enters `frozen_mosaic`.
   * Parent defers mounting/compiling `Corridor3DScene` until this fires so the 10s cutscene
   * plays with 0% WebGL/shader-compile contention (100% butter-smooth!).
   */
  onEnterFrozenMosaic?: () => void;
  /** Invoked once `handoff_flash` finishes so the parent transitions seamlessly to 3D stand-up. */
  onStageAComplete: () => void;
}

const CANVAS_W = 960;
const CANVAS_H = 540;
const CUTSCENE_VIDEO_URL = './video/tape_corrupt_intro.webm';

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Fallback procedural corridor renderer used ONLY if the pre-rendered 3D WebM video
 * is still buffering frame 0 or unavailable in an isolated test environment.
 */
function drawFallbackCorridor(
  ctx: CanvasRenderingContext2D,
  eyeY: number,
  rollRad: number,
  pitchOffsetRad: number,
  swayX: number,
  timeSec: number
): void {
  const w = CANVAS_W;
  const h = CANVAS_H;
  ctx.fillStyle = '#050404';
  ctx.fillRect(0, 0, w, h);

  const lieRatio = Math.max(0, Math.min(1, (1.56 - eyeY) / (1.56 - 0.24)));
  ctx.save();
  ctx.translate(w * 0.5, h * 0.5);
  ctx.rotate(-rollRad);

  const vpX = -swayX * 140;
  const vpY = -20 - pitchOffsetRad * 210 + lieRatio * 84;
  const L = -w * 0.85;
  const R = w * 0.85;
  const T = -h * 0.95;
  const B = h * 0.95;
  const farHalfW = 54;
  const farTop = vpY - 68;
  const farBot = vpY + 56;

  const floorGrad = ctx.createLinearGradient(0, farBot, 0, B);
  floorGrad.addColorStop(0, '#070505');
  floorGrad.addColorStop(0.5, '#191412');
  floorGrad.addColorStop(1, '#100c0b');
  ctx.fillStyle = floorGrad;
  ctx.beginPath();
  ctx.moveTo(vpX - farHalfW, farBot);
  ctx.lineTo(vpX + farHalfW, farBot);
  ctx.lineTo(R, B);
  ctx.lineTo(L, B);
  ctx.closePath();
  ctx.fill();

  const wallGrad = ctx.createLinearGradient(L, 0, vpX - farHalfW, 0);
  wallGrad.addColorStop(0, '#36231a');
  wallGrad.addColorStop(1, '#090606');
  ctx.fillStyle = wallGrad;
  ctx.beginPath();
  ctx.moveTo(L, T);
  ctx.lineTo(vpX - farHalfW, farTop);
  ctx.lineTo(vpX - farHalfW, farBot);
  ctx.lineTo(L, B);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(R, T);
  ctx.lineTo(vpX + farHalfW, farTop);
  ctx.lineTo(vpX + farHalfW, farBot);
  ctx.lineTo(R, B);
  ctx.closePath();
  ctx.fill();

  const flicker = 0.82 + Math.sin(timeSec * 14) * 0.12;
  const glow = ctx.createRadialGradient(vpX, farTop - 16, 4, vpX, farTop - 16, 130);
  glow.addColorStop(0, `rgba(255, 86, 62, ${0.7 * flicker})`);
  glow.addColorStop(1, 'rgba(255, 40, 20, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(vpX - 140, farTop - 150, 280, 280);
  ctx.restore();
}

/**
 * Draws retro VHS tape artifacts (subtle scanlines, shot-cut tracking tears, wide-open-eyes
 * peripheral breath vignette) over the live 3D pre-rendered video frame without ever obscuring
 * the cinematic imagery or blacking out the protagonist's open eyes.
 */
function drawVhsTapePostOverlay(
  ctx: CanvasRenderingContext2D,
  state: TapeCorruptIntroState,
  timeSec: number,
  shotCutPulse: number
): void {
  const w = CANVAS_W;
  const h = CANVAS_H;

  // Fine horizontal CRT scanlines
  ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
  for (let y = 0; y < h; y += 4) {
    ctx.fillRect(0, y, w, 1);
  }

  // Brief analog head-switch tear on shot cuts or impact
  const tearStrength = Math.max(
    shotCutPulse,
    state.phase === 'frozen_mosaic' ? 0.24 : 0.08
  );
  if (tearStrength > 0.1) {
    const rng = makeRng(Math.floor(timeSec * 28) * 7919 + state.floor * 131);
    const lines = Math.ceil(tearStrength * 7);
    for (let i = 0; i < lines; i++) {
      const ty = Math.floor(rng() * h);
      const th = 2 + Math.floor(rng() * 7);
      ctx.fillStyle =
        i % 3 === 0
          ? `rgba(220, 96, 84, ${tearStrength * 0.22})`
          : `rgba(210, 232, 220, ${tearStrength * 0.18})`;
      ctx.fillRect(0, ty, w, th);
    }
  }

  // Subtle letterbox cinema bars that gently open during handoff_flash into 3D gameplay
  const barScale =
    state.phase === 'handoff_flash'
      ? Math.max(0, 1 - state.handoffProgress * 1.4)
      : 1;
  const barH = Math.round(34 * barScale);
  if (barH > 0) {
    ctx.fillStyle = 'rgba(3, 4, 4, 0.94)';
    ctx.fillRect(0, 0, w, barH);
    ctx.fillRect(0, h - barH, w, barH);
  }

  // Subtle open-eyes peripheral breathing vignette (NEVER blacks out!)
  const vigAlpha = 0.42 + Math.sin(timeSec * 2.4) * 0.04;
  const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.28, w * 0.5, h * 0.5, w * 0.64);
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(1, `rgba(2, 3, 3, ${vigAlpha})`);
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);
}

/**
 * Draws the prominent stuttering damaged-tape mosaic corruption block right in the center
 * of the frozen lying-on-floor POV frame while background 3D loads & warms up.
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

  // Stuttering irregular jam clock so the tape visibly feels stuck & damaged
  const stutterBucket = Math.floor(timeSec * 9.0 + Math.sin(timeSec * 3.3) * 1.6);
  const rng = makeRng(stutterBucket * 104729 + floor * 997 + 1999);

  const mw = Math.round(w * 0.36); // ~346px
  const mh = Math.round(h * 0.28); // ~151px
  const jitterX = rng() > 0.66 ? Math.round((rng() - 0.5) * 16) : 0;
  const jitterY = rng() > 0.76 ? Math.round((rng() - 0.5) * 8) : 0;
  const x0 = Math.round((w - mw) * 0.5) + jitterX;
  const y0 = Math.round((h - mh) * 0.5) + jitterY;

  const fadeScale = phase === 'handoff_flash' ? Math.max(0, 1 - handoffProgress * 1.35) : 1;
  if (fadeScale <= 0.02) return;

  ctx.save();
  ctx.globalAlpha = fadeScale;

  // Corrupted dark macroblock frame
  ctx.fillStyle = '#070908';
  ctx.fillRect(x0 - 4, y0 - 4, mw + 8, mh + 8);

  const palette = [
    '#14241b',
    '#2a4838',
    '#4d6e5b',
    '#1b1e1d',
    '#090b0a',
    '#5e4935',
    '#876d50',
    '#7c2924',
    '#345c63',
    '#94a298',
    '#232b28',
    '#5c2630',
  ];

  const cellW = 20;
  const cellH = 16;
  for (let cy = 0; cy < mh; cy += cellH) {
    const rowShift = rng() > 0.75 ? Math.round((rng() - 0.5) * 26) : 0;
    const ch = Math.min(cellH, mh - cy);
    for (let cx = 0; cx < mw; cx += cellW) {
      const cw = Math.min(cellW, mw - cx);
      ctx.fillStyle = palette[Math.floor(rng() * palette.length)];
      ctx.fillRect(x0 + cx + rowShift, y0 + cy, cw, ch);

      if (rng() > 0.86) {
        ctx.fillStyle = rng() > 0.5 ? 'rgba(92, 232, 168, 0.44)' : 'rgba(224, 68, 56, 0.46)';
        ctx.fillRect(x0 + cx + rowShift, y0 + cy + 3, cw, Math.max(3, ch - 8));
      }
    }
  }

  // Horizontal RGB tracking-tear slivers poking past edges of central mosaic
  for (let i = 0; i < 6; i++) {
    const ty = y0 + Math.floor(rng() * mh);
    const th = 2 + Math.floor(rng() * 5);
    const protrude = 16 + Math.floor(rng() * 44);
    const onLeft = rng() > 0.5;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(196, 236, 214, 0.55)' : 'rgba(224, 72, 60, 0.52)';
    if (onLeft) {
      ctx.fillRect(x0 - protrude, ty, protrude + 28, th);
    } else {
      ctx.fillRect(x0 + mw - 28, ty, protrude + 28, th);
    }
  }

  // Corner tracking brackets
  ctx.strokeStyle = 'rgba(228, 244, 234, 0.72)';
  ctx.lineWidth = 2.5;
  const bLen = 18;
  ctx.beginPath();
  ctx.moveTo(x0 - 8, y0 - 8 + bLen);
  ctx.lineTo(x0 - 8, y0 - 8);
  ctx.lineTo(x0 - 8 + bLen, y0 - 8);
  ctx.moveTo(x0 + mw + 8 - bLen, y0 - 8);
  ctx.lineTo(x0 + mw + 8, y0 - 8);
  ctx.lineTo(x0 + mw + 8, y0 - 8 + bLen);
  ctx.moveTo(x0 - 8, y0 + mh + 8 - bLen);
  ctx.lineTo(x0 - 8, y0 + mh + 8);
  ctx.lineTo(x0 - 8 + bLen, y0 + mh + 8);
  ctx.moveTo(x0 + mw + 8 - bLen, y0 + mh + 8);
  ctx.lineTo(x0 + mw + 8, y0 + mh + 8);
  ctx.lineTo(x0 + mw + 8, y0 + mh + 8 - bLen);
  ctx.stroke();

  // Status caption bar directly beneath central mosaic
  const dots = '.'.repeat(Math.floor(timeSec * 3.2) % 4);
  const labelText =
    phase === 'handoff_flash'
      ? 'SIGNAL LOCKED · 磁带信号已恢复'
      : `TRACKING ERROR · 磁带画面受损 · 读取中${dots}`;

  const pillW = Math.max(mw + 86, 440);
  const pillX = Math.round((w - pillW) * 0.5);
  const pillY = y0 + mh + 16;
  ctx.fillStyle = 'rgba(6, 9, 8, 0.88)';
  ctx.fillRect(pillX, pillY, pillW, 32);
  ctx.strokeStyle =
    phase === 'handoff_flash' ? 'rgba(122, 255, 178, 0.7)' : 'rgba(232, 192, 108, 0.55)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(pillX, pillY, pillW, 32);

  ctx.fillStyle = phase === 'handoff_flash' ? '#7effb4' : '#f4e2b4';
  ctx.font = 'bold 17px "IBM Plex Mono", "Noto Serif SC", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(labelText, w * 0.5, pillY + 16.5);
  ctx.restore();
}

function drawVhsHudAndSubtitle(
  ctx: CanvasRenderingContext2D,
  floor: number,
  floorTitle: string,
  state: TapeCorruptIntroState,
  activeCue: TapeIntroStoryCue | null,
  timeSec: number
): void {
  const w = CANVAS_W;
  const h = CANVAS_H;
  const tapeCode = formatTapeCode(floor);

  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  // Top-left VHS deck OSD inside safe area below top letterbox
  if (state.phase === 'falling' && state.phaseElapsedMs < 1300) {
    ctx.fillStyle = '#7effb2';
    ctx.font = 'bold 26px "IBM Plex Mono", monospace';
    ctx.fillText(`PLAY ▶  ${tapeCode} · ${floor}F`, 32, 46);

    ctx.fillStyle = 'rgba(240, 246, 236, 0.92)';
    ctx.font = 'bold 18px "Noto Serif SC", "SimHei", serif';
    ctx.fillText(floorTitle, 32, 80);
  } else {
    const blink = Math.floor(timeSec * 2.2) % 2 === 0;
    ctx.fillStyle =
      state.phase === 'frozen_mosaic'
        ? blink
          ? '#ff9d6e'
          : '#d97b52'
        : 'rgba(136, 244, 184, 0.9)';
    ctx.font = 'bold 18px "IBM Plex Mono", monospace';
    ctx.fillText(
      state.phase === 'frozen_mosaic'
        ? `TRACKING // ${tapeCode}`
        : `PLAY ▶  ${tapeCode} · ${floor}F`,
      32,
      46
    );
  }

  // Top-right 1999 VHS camcorder timestamp
  const secVal = Math.min(10, Math.floor(state.elapsedMs / 1000));
  const frVal = Math.floor((state.elapsedMs % 1000) / (1000 / 24));
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(220, 232, 224, 0.78)';
  ctx.font = 'bold 16px "IBM Plex Mono", monospace';
  ctx.fillText(
    `1999-11-27  00:0${floor}:${String(secVal).padStart(2, '0')}:${String(frVal).padStart(2, '0')}  SP`,
    w - 32,
    48
  );

  // Cinematic narrative subtitle above bottom letterbox during the 7-shot sequence
  if (state.phase === 'falling' && activeCue) {
    const lineText = activeCue.speaker ? `${activeCue.speaker}：${activeCue.text}` : activeCue.text;
    const isGhost = activeCue.speaker === '？？？';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = isGhost
      ? 'bold 21px "Noto Serif SC", "SimHei", serif'
      : 'bold 19px "Noto Serif SC", "SimHei", serif';

    const textW = ctx.measureText(lineText).width;
    const boxW = Math.min(w - 80, textW + 44);
    const boxX = Math.round((w - boxW) * 0.5);
    const boxY = h - 86;

    ctx.fillStyle = 'rgba(4, 5, 5, 0.76)';
    ctx.fillRect(boxX, boxY, boxW, 38);
    ctx.fillStyle = isGhost ? '#ff8b7d' : '#f2ece0';
    ctx.fillText(lineText, w * 0.5, boxY + 19.5);
  }

  // Brief bright horizontal signal-lock sweep during handoff_flash
  if (state.phase === 'handoff_flash') {
    const sweepAlpha = Math.sin(state.handoffProgress * Math.PI) * 0.68;
    ctx.fillStyle = `rgba(216, 246, 228, ${sweepAlpha})`;
    ctx.fillRect(0, 0, w, h);
    const barY = Math.round(h * state.handoffProgress);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.fillRect(0, barY - 6, w, 12);
  }

  ctx.restore();
}

function triggerStorySfx(sfx: TapeIntroStoryCue['sfx']): void {
  if (!sfx) return;
  try {
    switch (sfx) {
      case 'vcr_play':
        ambientAudio.playVcrInsert();
        break;
      case 'walkie_open':
        ambientAudio.playWalkieSquelch(true);
        break;
      case 'lamp_blackout':
        ambientAudio.playFlashlightClick(false);
        break;
      case 'opera_shriek':
        ambientAudio.playGhostWhisper(0.9);
        break;
      case 'footstep_pair':
        ambientAudio.playFootstepVariant('concrete floor', 1.05);
        break;
      case 'fall_thud':
        ambientAudio.playDoorThudBehindDoor();
        break;
      case 'ghost_whisper':
        ambientAudio.playGhostWhisper(0.6);
        break;
    }
  } catch {
    // Ignore audio unlock restrictions in headless browsers
  }
}

export const TapeCorruptIntroOverlay: React.FC<TapeCorruptIntroOverlayProps> = ({
  floor,
  sceneReady,
  floorTitle,
  onEnterFrozenMosaic,
  onStageAComplete,
}) => {
  const meta = getTapeMeta(floor);
  const resolvedTitle = floorTitle?.trim() || `${meta.code} ${meta.labelTitle}`;

  const [phase, setPhase] = useState<TapeCorruptIntroPhase>('falling');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stateRef = useRef<TapeCorruptIntroState>(createTapeCorruptIntroState(floor));
  const sceneReadyRef = useRef<boolean>(sceneReady);
  const completedRef = useRef<boolean>(false);
  const frozenNotifiedRef = useRef<boolean>(false);
  const onEnterFrozenMosaicRef = useRef(onEnterFrozenMosaic);
  const onCompleteRef = useRef(onStageAComplete);

  sceneReadyRef.current = sceneReady;
  onEnterFrozenMosaicRef.current = onEnterFrozenMosaic;
  onCompleteRef.current = onStageAComplete;

  useEffect(() => {
    completedRef.current = false;
    frozenNotifiedRef.current = false;
    stateRef.current = createTapeCorruptIntroState(floor);
    setPhase('falling');
  }, [floor]);

  useEffect(() => {
    document.body.dataset.tapeIntroPhase = phase;
    return () => {
      delete document.body.dataset.tapeIntroPhase;
    };
  }, [phase]);

      // Allow player to press Space/Esc after 1.2s to jump straight to the frozen mosaic hold if replaying
      const handleSkipToMosaic = () => {
        const cur = stateRef.current;
        if (cur.phase === 'falling' && cur.elapsedMs >= 1200) {
          const jumped = advanceTapeCorruptIntro(
            cur,
            Math.max(0, TAPE_INTRO_FALL_MS - cur.elapsedMs + 10),
            sceneReadyRef.current
          );
          stateRef.current = jumped;
          setPhase(jumped.phase);
          const vid = videoRef.current;
          if (vid && Number.isFinite(vid.duration) && vid.duration > 0.2) {
            try {
              vid.currentTime = Math.max(0, vid.duration - 0.06);
              vid.pause();
            } catch {
              // Ignore seek errors before metadata load
            }
          }
        }
      };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const video = videoRef.current;
    if (video) {
      try {
        video.currentTime = 0;
        const p = video.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            // Video frame-stepping fallback still works even if autoplay is throttled
          });
        }
      } catch {
        // Ignore playback init errors
      }
    }

    let cancelled = false;
    let rafId = 0;
    let lastNowMs = performance.now();
    let lastDrawMs = 0;
    const startMs = lastNowMs;

    const firedCues = new Set<string>();
    let mosaicGlitchPlayed = false;
    let handoffLockPlayed = false;
    let lastShotIdx = -1;
    let shotCutPulse = 0;

    // Static offscreen snapshot of the immobilized lying-on-floor video frame so that once
    // `frozen_mosaic` begins we pause `<video>` completely and yield 95%+ CPU/GPU to 3D warmup.
    const frozenSnapshotCanvas = document.createElement('canvas');
    frozenSnapshotCanvas.width = CANVAS_W;
    frozenSnapshotCanvas.height = CANVAS_H;
    const frozenSnapshotCtx = frozenSnapshotCanvas.getContext('2d');
    let hasFrozenSnapshot = false;

    // Subtle analog tracking-flick checkpoints aligned to the 1st-person narrative beats
    const SHOT_BOUNDARIES_MS = [0, 1900, 3300, 4500, 6050, 7550, 8800];

    const onVideoSeeked = () => {
      if (
        video &&
        frozenSnapshotCtx &&
        stateRef.current.phase !== 'falling' &&
        video.readyState >= 2 &&
        video.videoWidth > 0 &&
        video.currentTime >= 8.5
      ) {
        frozenSnapshotCtx.imageSmoothingEnabled = false;
        frozenSnapshotCtx.drawImage(video, 0, 0, CANVAS_W, CANVAS_H);
        hasFrozenSnapshot = true;
      }
    };
    video?.addEventListener('seeked', onVideoSeeked);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Escape') {
        handleSkipToMosaic();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    const tick = (nowMs: number) => {
      if (cancelled) return;
      const rawDtMs = Math.max(0, nowMs - lastNowMs);
      lastNowMs = nowMs;

      const prevState = stateRef.current;
      // Lock Stage A's subtitle/SFX/state-machine clock directly to the playing video's currentTime
      // so background 3D compile hiccups can NEVER desync subtitles or shots from the video frame!
      let dtMs = Math.min(80, rawDtMs);
      if (
        prevState.phase === 'falling' &&
        video &&
        video.readyState >= 2 &&
        Number.isFinite(video.currentTime) &&
        !video.paused
      ) {
        const videoElapsedMs = video.currentTime * 1000;
        if (video.ended || videoElapsedMs >= TAPE_INTRO_FALL_MS - 30) {
          dtMs = Math.max(dtMs, TAPE_INTRO_FALL_MS - prevState.elapsedMs + 5);
        } else {
          dtMs = Math.max(0, videoElapsedMs - prevState.elapsedMs);
        }
      }

      const nextState = advanceTapeCorruptIntro(prevState, dtMs, sceneReadyRef.current);
      stateRef.current = nextState;

      if (nextState.phase !== prevState.phase) {
        setPhase(nextState.phase);
      }

      // Trigger story SFX beats cleanly in sync with the 7-shot Blender cinema cuts
      if (nextState.phase === 'falling') {
        for (let i = 0; i < TAPE_INTRO_STORY_CUES.length; i++) {
          const cue = TAPE_INTRO_STORY_CUES[i];
          if (!firedCues.has(cue.id) && nextState.elapsedMs >= cue.startMs) {
            firedCues.add(cue.id);
            triggerStorySfx(cue.sfx);
          }
        }
        // Detect shot-cut boundary for a crisp 180ms VHS tracking flick
        let shotIdx = 0;
        for (let i = SHOT_BOUNDARIES_MS.length - 1; i >= 0; i--) {
          if (nextState.elapsedMs >= SHOT_BOUNDARIES_MS[i]) {
            shotIdx = i;
            break;
          }
        }
        if (lastShotIdx !== -1 && shotIdx !== lastShotIdx) {
          shotCutPulse = 0.72;
        }
        lastShotIdx = shotIdx;
      }
      shotCutPulse = Math.max(0, shotCutPulse - dtMs * 0.0038);

      // Pause video right on the final immobilized floor-POV frame when entering frozen_mosaic,
      // snapshot it once (without resetting currentTime when already at the end!), and notify
      // parent so deferred 3D loading begins ONLY now (zero cutscene lag!).
      if (!mosaicGlitchPlayed && nextState.phase === 'frozen_mosaic') {
        mosaicGlitchPlayed = true;
        if (video) {
          try {
            const alreadyNearEnd =
              video.ended || (Number.isFinite(video.currentTime) && video.currentTime >= 8.8);
            if (alreadyNearEnd && frozenSnapshotCtx && video.readyState >= 2 && video.videoWidth > 0) {
              frozenSnapshotCtx.imageSmoothingEnabled = false;
              frozenSnapshotCtx.drawImage(video, 0, 0, CANVAS_W, CANVAS_H);
              hasFrozenSnapshot = true;
              video.pause();
            } else if (Number.isFinite(video.duration) && video.duration > 0.2) {
              // User skipped early: seek asynchronously to final lying-on-floor frame; `seeked` listener snapshots it
              video.pause();
              video.currentTime = Math.max(0, video.duration - 0.06);
            } else {
              video.pause();
            }
          } catch {
            // Ignore pause/seek errors
          }
        }
        if (!frozenNotifiedRef.current) {
          frozenNotifiedRef.current = true;
          onEnterFrozenMosaicRef.current?.();
        }
        try {
          ambientAudio.playRadioCutoffBehindDoor();
        } catch {
          // Ignore audio errors
        }
      }
      if (!handoffLockPlayed && nextState.phase === 'handoff_flash') {
        handoffLockPlayed = true;
        try {
          ambientAudio.playWalkieSquelch(true);
        } catch {
          // Ignore audio errors
        }
      }

      if (nextState.phase === 'done') {
        if (!completedRef.current) {
          completedRef.current = true;
          onCompleteRef.current();
        }
        return;
      }

      // During frozen_mosaic, render lightweight ~12fps mosaic ticks over the cached frozen frame
      // so background 3D compilation owns almost 100% of CPU & GPU bandwidth!
      const minIntervalMs = nextState.phase === 'frozen_mosaic' ? 80 : 16;
      if (nowMs - lastDrawMs >= minIntervalMs) {
        lastDrawMs = nowMs;
        const timeSec = (nowMs - startMs) / 1000;

        const hasVideoFrame =
          Boolean(video) && video!.readyState >= 2 && video!.videoWidth > 0 && video!.videoHeight > 0;

        if (nextState.phase !== 'falling' && hasFrozenSnapshot) {
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(frozenSnapshotCanvas, 0, 0, CANVAS_W, CANVAS_H);
        } else if (hasVideoFrame) {
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(video!, 0, 0, CANVAS_W, CANVAS_H);
          // Continuously capture lying-on-floor POV frame during the final second (t >= 9.0s)
          // so frozen_mosaic is guaranteed to display the exact floor-lying open-eyes frame!
          if (frozenSnapshotCtx && video!.currentTime >= 9.0) {
            frozenSnapshotCtx.imageSmoothingEnabled = false;
            frozenSnapshotCtx.drawImage(video!, 0, 0, CANVAS_W, CANVAS_H);
            hasFrozenSnapshot = true;
          }
        } else {
          const cam = computeFallingCameraSample(nextState.fallProgress);
          drawFallbackCorridor(ctx, cam.eyeY, cam.rollRad, cam.pitchOffsetRad, cam.swayX, timeSec);
        }

        drawVhsTapePostOverlay(ctx, nextState, timeSec, shotCutPulse);

        if (nextState.mosaicActive) {
          drawCenterCorruptMosaic(
            ctx,
            nextState.phase,
            nextState.handoffProgress,
            timeSec,
            nextState.floor
          );
        }

        const activeCue = nextState.phase === 'falling' ? getActiveTapeIntroCue(nextState.elapsedMs) : null;
        drawVhsHudAndSubtitle(ctx, nextState.floor, resolvedTitle, nextState, activeCue, timeSec);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      video?.removeEventListener('seeked', onVideoSeeked);
      if (video) {
        try {
          video.pause();
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, [floor, resolvedTitle]);

  return (
    <div
      data-testid="tape-corrupt-intro"
      data-tape-intro-phase={phase}
      data-floor={floor}
      role="status"
      aria-live="polite"
      aria-label={`正在播放 ${floor}F 受损录像带过场`}
      className="fixed inset-0 z-40 select-none overflow-hidden bg-[#040505]"
    >
      {/* Hidden hardware-decoded 7-shot Blender EEVEE 3D cutscene video (zero WebGL contention!) */}
      <video
        ref={videoRef}
        src={CUTSCENE_VIDEO_URL}
        muted
        playsInline
        preload="auto"
        aria-hidden="true"
        className="pointer-events-none fixed h-px w-px opacity-0"
      />
      <canvas
        ref={canvasRef}
        width={CANVAS_W}
        height={CANVAS_H}
        className="pixel-retro-canvas block h-full w-full"
        style={{ imageRendering: 'pixelated' }}
      />
      {phase === 'falling' && (
        <button
          type="button"
          onClick={handleSkipToMosaic}
          data-testid="tape-intro-skip-btn"
          className="fixed right-6 bottom-3 z-50 border border-stone-500/40 bg-black/65 px-3 py-1 font-mono text-[11px] tracking-wider text-stone-300/80 transition hover:border-amber-400/60 hover:text-amber-200"
        >
          跳过过场 [Space]
        </button>
      )}
    </div>
  );
};
