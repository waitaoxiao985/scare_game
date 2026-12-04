import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { CoverPreset, LightingMood } from '../data/gameData';
import type { CoverConfig } from '../utils/coverRenderer';
import {
  computeLightingState,
  getBayerThreshold,
} from '../utils/coverRenderer';
import { getHallucinationNoiseDataUri } from '../utils/noiseTexture';

interface CoverStageProps {
  preset: CoverPreset;
  mood: LightingMood;
  config: CoverConfig;
  flashlightOn: boolean;
  stompTimestamp: number;
  /** Optional interactive spotlight override when in corridor preview */
  intensifyFlashlight?: boolean;
}

interface DustParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  phase: number;
}

/**
 * Generates an 8x8 Bayer 4x4 ordered-dither PNG data URI once so the pixel grid
 * is composited statically by the browser with zero per-frame Canvas2D overhead.
 */
function createBayerTileDataUrl(): string {
  if (typeof document === 'undefined') return '';
  const tile = document.createElement('canvas');
  tile.width = 8;
  tile.height = 8;
  const bctx = tile.getContext('2d');
  if (!bctx) return '';
  for (let y = 0; y < 8; y += 2) {
    for (let x = 0; x < 8; x += 2) {
      const t = getBayerThreshold(x / 2, y / 2);
      if (t > 0.08) {
        bctx.fillStyle = `rgba(0, 0, 0, ${(t * 0.44).toFixed(3)})`;
        bctx.fillRect(x, y, 2, 2);
      } else if (t < -0.22) {
        bctx.fillStyle = `rgba(214, 206, 174, ${(Math.abs(t) * 0.12).toFixed(3)})`;
        bctx.fillRect(x, y, 2, 2);
      }
    }
  }
  return tile.toDataURL('image/png');
}

/**
 * Full-viewport atmospheric key-art stage with static CSS Bayer dithering,
 * compositor-only lamp flicker, and half-res 24fps Canvas2D flashlight & dust motes.
 */
export const CoverStage: React.FC<CoverStageProps> = ({
  preset,
  mood,
  config,
  flashlightOn,
  stompTimestamp,
  intensifyFlashlight = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgImgRef = useRef<HTMLImageElement | null>(null);
  const lampRef = useRef<HTMLDivElement | null>(null);
  const flickerVeilRef = useRef<HTMLDivElement | null>(null);
  const pointerRef = useRef({ x: 0.68, y: 0.48, targetX: 0.68, targetY: 0.48 });
  const stompRef = useRef(stompTimestamp);
  const configRef = useRef({ preset, mood, config, flashlightOn, intensifyFlashlight });
  const [imgFailed, setImgFailed] = useState(false);

  const bayerTileUrl = useMemo(() => createBayerTileDataUrl(), []);
  // 复用已烘焙的 128px 噪点贴图做整屏胶片颗粒；不逐帧重绘，只靠 CSS 位移抖动。
  const grainTileUrl = useMemo(() => getHallucinationNoiseDataUri(), []);

  // Compute lightweight overlay dimness instead of expensive full-screen CSS img filter
  const moodDarknessOverlay = useMemo(() => {
    const state = computeLightingState(mood, 0, 0, flashlightOn);
    return Number(Math.max(0, 1 - state.brightness).toFixed(3));
  }, [mood, flashlightOn]);

  useEffect(() => {
    setImgFailed(false);
  }, [preset.imageUrl]);

  useEffect(() => {
    stompRef.current = stompTimestamp;
  }, [stompTimestamp]);

  useEffect(() => {
    configRef.current = { preset, mood, config, flashlightOn, intensifyFlashlight };
  }, [preset, mood, config, flashlightOn, intensifyFlashlight]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      pointerRef.current.targetX = e.clientX / w;
      pointerRef.current.targetY = e.clientY / h;
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  // Lightweight half-res atmospheric canvas (flashlight cone + dust motes + stomp wave)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const dustPool: DustParticle[] = Array.from({ length: 28 }, (_, i) => ({
      x: ((i * 73) % 100) / 100,
      y: ((i * 41 + 17) % 100) / 100,
      vx: ((i % 5) - 2) * 0.004,
      vy: -0.006 - (i % 4) * 0.003,
      r: 1 + (i % 2) * 0.6,
      alpha: 0.2 + (i % 5) * 0.06,
      phase: i * 0.7,
    }));

    const SCALE = 0.4; // Retro low-res atmospheric buffer for instant fill & pixel feel
    const resize = () => {
      canvas.width = Math.max(1, Math.floor(window.innerWidth * SCALE));
      canvas.height = Math.max(1, Math.floor(window.innerHeight * SCALE));
    };
    resize();
    window.addEventListener('resize', resize);

    let rafId = 0;
    let lastTime = performance.now();
    let lastDraw = 0;
    let elapsed = 0;
    let lastPx = 0;
    let lastPy = 0;
    const FRAME_INTERVAL_MS = 1000 / 16; // Smooth 16fps VHS cadence, minimal CPU load

    const drawFrame = (now: number) => {
      rafId = window.requestAnimationFrame(drawFrame);
      if (now - lastDraw < FRAME_INTERVAL_MS) return;
      const rawDt = (now - lastTime) / 1000;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
      lastTime = now;
      lastDraw = now;
      elapsed += dt;

      const w = canvas.width;
      const h = canvas.height;
      const {
        preset: curPreset,
        mood: curMood,
        config: curConfig,
        flashlightOn: curFlash,
        intensifyFlashlight: curIntense,
      } = configRef.current;

      const lerp = prefersReducedMotion ? 1 : Math.min(1, dt * 8);
      pointerRef.current.x += (pointerRef.current.targetX - pointerRef.current.x) * lerp;
      pointerRef.current.y += (pointerRef.current.targetY - pointerRef.current.y) * lerp;

      const timeSinceStomp = (Date.now() - stompRef.current) / 1000;
      const stompBoost =
        timeSinceStomp >= 0 && timeSinceStomp < 2.2 ? Math.max(0, 1 - timeSinceStomp / 2.2) : 0;

      let flickerPulse = 0;
      if (!prefersReducedMotion) {
        const cycle = elapsed % 9.2;
        if (cycle > 4.2 && cycle < 4.46) {
          flickerPulse = Math.sin(elapsed * 58) * 0.24 - 0.1;
        } else if (cycle > 8.55 && cycle < 8.75) {
          flickerPulse = -0.26;
        } else {
          flickerPulse = Math.sin(elapsed * 2.1) * 0.03;
        }
      }

      const lighting = computeLightingState(curMood, flickerPulse, stompBoost, curFlash);

      // Update parallax transform only when pointer actually moved
      if (bgImgRef.current) {
        const nextPx =
          !prefersReducedMotion && curConfig.framing !== 'poster'
            ? Number(((pointerRef.current.x - 0.5) * -10).toFixed(1))
            : 0;
        const nextPy =
          !prefersReducedMotion && curConfig.framing !== 'poster'
            ? Number(((pointerRef.current.y - 0.5) * -6).toFixed(1))
            : 0;
        if (nextPx !== lastPx || nextPy !== lastPy) {
          lastPx = nextPx;
          lastPy = nextPy;
          bgImgRef.current.style.transform =
            curConfig.framing !== 'poster'
              ? `translate3d(${nextPx}px, ${nextPy}px, 0) scale(1.03)`
              : 'translate3d(0, 0, 0) scale(1)';
        }
      }

      if (lampRef.current) {
        lampRef.current.style.opacity = String(lighting.lampOpacity);
      }

      if (flickerVeilRef.current) {
        const dimOpacity = Math.max(0, -flickerPulse * 0.65);
        flickerVeilRef.current.style.opacity = dimOpacity.toFixed(3);
      }

      ctx.clearRect(0, 0, w, h);

      // 1. Dynamic Iron-Shell Flashlight Cone
      if (curConfig.flashlightEnabled && curFlash) {
        const fx = pointerRef.current.x * w;
        const fy = pointerRef.current.y * h;
        const radius = curIntense ? Math.min(w, h) * 0.44 : Math.min(w, h) * 0.36;
        const beam = ctx.createRadialGradient(fx, fy, 4, fx, fy, radius);
        if (curMood.id === 'blackout' || curIntense) {
          beam.addColorStop(0, 'rgba(255, 234, 176, 0.34)');
          beam.addColorStop(0.45, 'rgba(232, 188, 102, 0.14)');
          beam.addColorStop(1, 'rgba(0, 0, 0, 0)');
        } else {
          beam.addColorStop(0, 'rgba(246, 224, 168, 0.18)');
          beam.addColorStop(0.5, 'rgba(226, 184, 87, 0.07)');
          beam.addColorStop(1, 'rgba(0, 0, 0, 0)');
        }
        ctx.fillStyle = beam;
        ctx.fillRect(0, 0, w, h);
      } else if (curMood.id === 'blackout') {
        ctx.fillStyle = 'rgba(2, 4, 3, 0.52)';
        ctx.fillRect(0, 0, w, h);
      }

      // 2. Stomp shockwave pulse
      if (stompBoost > 0.05) {
        const progress = 1 - stompBoost;
        const ringR = 20 + progress * Math.min(w, h) * 0.45;
        ctx.strokeStyle = `rgba(226, 184, 87, ${(stompBoost * 0.4).toFixed(3)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(
          curPreset.lampOrigin.x * w,
          h * 0.78,
          ringR,
          ringR * 0.24,
          0,
          0,
          Math.PI * 2
        );
        ctx.stroke();
      }

      // 3. Drifting corridor dust motes
      if (!prefersReducedMotion) {
        const lx = curPreset.lampOrigin.x * w;
        const ly = curPreset.lampOrigin.y * h;
        const fx = pointerRef.current.x * w;
        const fy = pointerRef.current.y * h;

        for (let i = 0; i < dustPool.length; i++) {
          const p = dustPool[i];
          p.x += p.vx * dt + Math.sin(elapsed * 0.7 + p.phase) * 0.002 * dt;
          p.y += p.vy * dt;
          if (p.y < -0.02) {
            p.y = 1.02;
            p.x = ((i * 53 + Math.floor(elapsed * 13)) % 100) / 100;
          }
          if (p.x < -0.02) p.x = 1.02;
          if (p.x > 1.02) p.x = -0.02;

          const px = p.x * w;
          const py = p.y * h;
          const distLamp = Math.hypot(px - lx, py - ly);
          const distFlash = curConfig.flashlightEnabled && curFlash ? Math.hypot(px - fx, py - fy) : 9999;
          const proximity = Math.max(
            0.14,
            1 - Math.min(distLamp / (w * 0.45), distFlash / (w * 0.3), 1)
          );

          ctx.fillStyle =
            curMood.id === 'crimson'
              ? `rgba(244, 152, 134, ${(p.alpha * proximity).toFixed(3)})`
              : `rgba(235, 224, 186, ${(p.alpha * proximity).toFixed(3)})`;
          ctx.fillRect(Math.round(px), Math.round(py), 1, 1);
        }
      }
    };

    rafId = window.requestAnimationFrame(drawFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  const isPoster = config.framing === 'poster';
  const crtOpacity = (config.crtStrength / 100) * 0.24;
  const bayerOpacity = (config.pixelStrength / 100) * 0.56;

  return (
    <div
      className="pointer-events-none fixed inset-0 overflow-hidden bg-[#050706]"
      data-testid="cover-stage"
      aria-hidden="true"
    >
      {/* Background Key Art Layer */}
      {isPoster ? (
        <div className="absolute inset-0 flex items-center justify-center bg-[radial-gradient(ellipse_at_center,#101913_0%,#050706_72%)] p-6 sm:p-10">
          <div className="relative aspect-[3/4] h-full max-h-[860px] overflow-hidden border border-[#e2b857]/25 bg-[#080d0a] shadow-[0_32px_90px_rgba(0,0,0,0.92)]">
            <div className="cover-breath absolute inset-0">
              {!imgFailed ? (
                <img
                  ref={bgImgRef}
                  src={preset.imageUrl}
                  alt={preset.alt}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className={`h-full w-full object-cover ${config.pixelStrength > 55 ? 'pixel-crisp' : ''}`}
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-gradient-to-b from-[#112117] to-[#050706] text-xs tracking-widest text-[#8a9984]">
                  幸福里 404 · 3:4 海报画面
                </div>
              )}
            </div>
            <div
              className="absolute inset-0"
              style={{
                background:
                  'linear-gradient(180deg, rgba(5,7,6,0.88) 0%, rgba(5,7,6,0.48) 32%, rgba(5,7,6,0.06) 56%, rgba(5,7,6,0.34) 84%, rgba(5,7,6,0.92) 100%)',
              }}
            />
            <div className="absolute inset-0" style={{ backgroundColor: mood.tintRgba }} />
            {moodDarknessOverlay > 0 && (
              <div
                className="absolute inset-0 bg-[#020403]"
                style={{ opacity: moodDarknessOverlay }}
              />
            )}
          </div>
        </div>
      ) : (
        <div className="absolute inset-0">
          <div className="cover-breath absolute inset-0">
            {!imgFailed ? (
              <img
                ref={bgImgRef}
                src={preset.imageUrl}
                alt={preset.alt}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className={`h-full w-full object-cover object-right will-change-transform ${
                  config.pixelStrength > 55 ? 'pixel-crisp' : ''
                }`}
              />
            ) : (
              <div className="h-full w-full bg-gradient-to-r from-[#050706] via-[#132219] to-[#090d0a]" />
            )}
          </div>

          {/* Mood color grade wash & darkness veil (compositor-friendly, zero CSS filter stalls) */}
          <div
            className="absolute inset-0 transition-colors duration-300"
            style={{ backgroundColor: mood.tintRgba }}
          />
          {moodDarknessOverlay > 0 && (
            <div
              className="absolute inset-0 bg-[#020403] transition-opacity duration-300"
              style={{ opacity: moodDarknessOverlay }}
            />
          )}

          {/* Smooth directional negative-space scrim bridging left lockup into right corridor */}
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(96deg, rgba(5,7,6,0.95) 0%, rgba(5,7,6,0.82) 26%, rgba(5,7,6,0.42) 45%, rgba(5,7,6,0.06) 68%, rgba(5,7,6,0.28) 100%)',
            }}
          />

          <div
            className="absolute inset-x-0 bottom-0 h-32"
            style={{
              background: 'linear-gradient(to top, rgba(5,7,6,0.86) 0%, rgba(5,7,6,0) 100%)',
            }}
          />
        </div>
      )}

      {/* Corridor Sound-Activated Bulb Ambient Halo (compositor-only opacity) */}
      {!isPoster && (
        <div
          ref={lampRef}
          className="absolute inset-0 will-change-[opacity]"
          style={{
            background: `radial-gradient(circle at ${preset.lampOrigin.x * 100}% ${
              preset.lampOrigin.y * 100
            }%, ${mood.lampGlowRgba} 0%, rgba(0,0,0,0) 44%)`,
          }}
        />
      )}

      {/* Subtle blackout flicker dim veil (compositor-only opacity) */}
      <div
        ref={flickerVeilRef}
        className="absolute inset-0 bg-black opacity-0 will-change-[opacity]"
      />

      {/* Lightweight Half-Res 24fps Canvas2D Atmosphere (Flashlight beam + dust motes + stomp wave) */}
      <canvas ref={canvasRef} className="pixel-crisp absolute inset-0 h-full w-full" />

      {/* Static CSS Bayer 4x4 Pixel Dithering Overlay (0ms per frame) */}
      {bayerTileUrl && bayerOpacity > 0 && (
        <div
          className="pixel-crisp absolute inset-0"
          style={{
            backgroundImage: `url(${bayerTileUrl})`,
            backgroundRepeat: 'repeat',
            opacity: bayerOpacity,
          }}
        />
      )}

      {/* Film grain: one pre-baked 128px noise tile, moved by a compositor-only CSS jitter */}
      {grainTileUrl && (
        <div
          className="cover-grain absolute inset-[-56px] opacity-[0.05] mix-blend-overlay"
          style={{
            backgroundImage: grainTileUrl,
            backgroundRepeat: 'repeat',
            backgroundSize: '168px 168px',
          }}
        />
      )}

      {/* Subtle CRT Phosphor Scanlines & Edge Vignette */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: `repeating-linear-gradient(to bottom, rgba(0, 0, 0, ${crtOpacity.toFixed(
            3
          )}) 0px, rgba(0, 0, 0, ${crtOpacity.toFixed(
            3
          )}) 1px, transparent 2px, transparent 4px), radial-gradient(ellipse at center, rgba(0,0,0,0) 58%, rgba(2,4,3,0.62) 100%)`,
        }}
      />
    </div>
  );
};
