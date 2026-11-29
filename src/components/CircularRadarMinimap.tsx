import React, { useEffect, useRef, useState } from 'react';
import { INITIAL_BATTERY_PICKUPS } from '../utils/batteryEngine';
import { FLOOR_METER_BOXES, FLOOR_SLABS, FLOOR_WALLS, PLAYER_SPAWN } from '../utils/floorLayout';
import {
  computeSweepPingBoost,
  createRadarExplorationState,
  evaluateGhostRadarSignal,
  RADAR_CONFIG,
  stampExploredArea,
  worldToRadarOffset,
  type RadarTelemetryPayload,
} from '../utils/radarMapEngine';

interface CircularRadarMinimapProps {
  telemetryRef: React.MutableRefObject<RadarTelemetryPayload>;
  checkedMeterIds: readonly string[];
  collectedPickupIds: readonly string[];
  paused: boolean;
}

const RADAR_SIZE_PX = 152;

/**
 * 1999 CRT green-phosphor circular fog-of-war radar minimap (Heading-Up).
 * - Full clarity within live 7.5m radius around player (walls, corridors, meters, nearby batteries)
 * - Persistent faint phosphor green trail for visited corridors (0.75m grid memory)
 * - Unexplored regions remain veiled in darkness
 * - Manifested ghost within 10.5m triggers unstable crimson radar blip + phosphor static interference
 */
export const CircularRadarMinimap: React.FC<CircularRadarMinimapProps> = ({
  telemetryRef,
  checkedMeterIds,
  collectedPickupIds,
  paused,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const explorationRef = useRef(createRadarExplorationState());
  const checkedSetRef = useRef<Set<string>>(new Set(checkedMeterIds));
  const collectedSetRef = useRef<Set<string>>(new Set(collectedPickupIds));
  const pausedRef = useRef(paused);
  const [ghostAlertActive, setGhostAlertActive] = useState(false);

  useEffect(() => {
    checkedSetRef.current = new Set(checkedMeterIds);
  }, [checkedMeterIds]);

  useEffect(() => {
    collectedSetRef.current = new Set(collectedPickupIds);
  }, [collectedPickupIds]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = RADAR_SIZE_PX * dpr;
    canvas.height = RADAR_SIZE_PX * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Seed initial spawn room immediately so radar is populated on frame 1
    stampExploredArea(
      explorationRef.current,
      telemetryRef.current.playerX || PLAYER_SPAWN.x,
      telemetryRef.current.playerZ || PLAYER_SPAWN.z
    );

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let lastDrawMs = 0;
    let sweepAngle = -Math.PI / 2;
    let lastAlertState = false;

    const drawRadar = (nowMs: number) => {
      rafId = window.requestAnimationFrame(drawRadar);

      // Throttle canvas redraw to ~24fps to keep WebGL headroom generous
      const dtMs = lastDrawMs > 0 ? nowMs - lastDrawMs : 42;
      if (dtMs < 40) return;
      lastDrawMs = nowMs;

      const t = telemetryRef.current;
      const dtSec = Math.min(0.12, dtMs / 1000);
      if (!pausedRef.current) {
        sweepAngle = (sweepAngle + dtSec * (prefersReducedMotion ? 0.55 : 1.85)) % (Math.PI * 2);
        stampExploredArea(explorationRef.current, t.playerX, t.playerZ);
      }

      const cx = RADAR_SIZE_PX * 0.5;
      const cy = RADAR_SIZE_PX * 0.5;
      const outerR = RADAR_SIZE_PX * 0.5 - 4;
      const displayRange = RADAR_CONFIG.displayRangeMeters;
      const liveRatio = RADAR_CONFIG.liveRadiusMeters / displayRange;
      const liveR = outerR * liveRatio;
      const pxPerMeter = outerR / displayRange;

      const ghostSignal = evaluateGhostRadarSignal(
        t.ghostVisible,
        t.ghostX,
        t.ghostZ,
        t.ghostOpacity,
        t.ghostGaze,
        t.playerX,
        t.playerZ
      );

      if (ghostSignal.detected !== lastAlertState) {
        lastAlertState = ghostSignal.detected;
        setGhostAlertActive(ghostSignal.detected);
      }
      document.body.dataset.radarExploredCells = String(explorationRef.current.cells.size);
      document.body.dataset.radarGhostDetected = ghostSignal.detected ? '1' : '0';

      ctx.clearRect(0, 0, RADAR_SIZE_PX, RADAR_SIZE_PX);

      ctx.save();
      // Circular radar scope clip
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
      ctx.clip();

      // 1. Deep 1999 CRT phosphor obsidian background
      const bgGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, outerR);
      bgGrad.addColorStop(0, '#08150c');
      bgGrad.addColorStop(liveRatio, '#050e08');
      bgGrad.addColorStop(1, '#020503');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, RADAR_SIZE_PX, RADAR_SIZE_PX);

      // 2. Explored corridor memory trail (faint phosphor cells outside & inside live ring)
      const cellPx = RADAR_CONFIG.exploreCellSize * pxPerMeter + 1.4;
      const cosY = Math.cos(t.playerYaw);
      const sinY = Math.sin(t.playerYaw);

      explorationRef.current.cells.forEach((cell) => {
        const dx = cell.cx - t.playerX;
        const dz = cell.cz - t.playerZ;
        const dist = Math.hypot(dx, dz);
        if (dist > displayRange + 0.8) return;

        const localRight = dx * cosY - dz * sinY;
        const localForward = -dx * sinY - dz * cosY;
        const sx = cx + localRight * pxPerMeter;
        const sy = cy - localForward * pxPerMeter;

        const edgeFade = Math.max(0, Math.min(1, 1 - (dist - displayRange * 0.72) / (displayRange * 0.32)));
        const inLive = dist <= RADAR_CONFIG.liveRadiusMeters;
        const alpha = inLive ? 0.14 : 0.18 * edgeFade;
        ctx.fillStyle = `rgba(88, 166, 108, ${alpha.toFixed(3)})`;
        ctx.fillRect(sx - cellPx * 0.5, sy - cellPx * 0.5, cellPx, cellPx);
      });

      // 3. Dimly recalled architectural walls along previously explored areas (outside live ring)
      ctx.save();
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = 'rgba(72, 134, 88, 0.24)';
      for (let i = 0; i < FLOOR_WALLS.length; i++) {
        const w = FLOOR_WALLS[i];
        const midX = (w.x1 + w.x2) * 0.5;
        const midZ = (w.z1 + w.z2) * 0.5;
        const step = RADAR_CONFIG.exploreCellSize;
        const key = `${Math.floor(midX / step)},${Math.floor(midZ / step)}`;
        // Also check slight inward neighbor keys so corridor boundary walls show along visited trails
        const exploredNear =
          explorationRef.current.cells.has(key) ||
          explorationRef.current.cells.has(`${Math.floor((midX + 0.7) / step)},${Math.floor(midZ / step)}`) ||
          explorationRef.current.cells.has(`${Math.floor((midX - 0.7) / step)},${Math.floor(midZ / step)}`) ||
          explorationRef.current.cells.has(`${Math.floor(midX / step)},${Math.floor((midZ + 0.7) / step)}`) ||
          explorationRef.current.cells.has(`${Math.floor(midX / step)},${Math.floor((midZ - 0.7) / step)}`);
        if (!exploredNear) continue;

        const p1 = worldToRadarOffset(w.x1, w.z1, t.playerX, t.playerZ, t.playerYaw, outerR, displayRange);
        const p2 = worldToRadarOffset(w.x2, w.z2, t.playerX, t.playerZ, t.playerYaw, outerR, displayRange);
        ctx.beginPath();
        ctx.moveTo(cx + p1.rx, cy + p1.ry);
        ctx.lineTo(cx + p2.rx, cy + p2.ry);
        ctx.stroke();
      }
      ctx.restore();

      // 4. Crisp LIVE local visibility region (strictly clipped to 7.5m live radius)
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, liveR, 0, Math.PI * 2);
      ctx.clip();

      // Live walkable floor slabs
      ctx.fillStyle = 'rgba(98, 178, 114, 0.22)';
      for (let i = 0; i < FLOOR_SLABS.length; i++) {
        const s = FLOOR_SLABS[i];
        const halfW = s.width * 0.5;
        const halfD = s.depth * 0.5;
        const c1 = worldToRadarOffset(
          s.centerX - halfW,
          s.centerZ - halfD,
          t.playerX,
          t.playerZ,
          t.playerYaw,
          outerR,
          displayRange
        );
        const c2 = worldToRadarOffset(
          s.centerX + halfW,
          s.centerZ - halfD,
          t.playerX,
          t.playerZ,
          t.playerYaw,
          outerR,
          displayRange
        );
        const c3 = worldToRadarOffset(
          s.centerX + halfW,
          s.centerZ + halfD,
          t.playerX,
          t.playerZ,
          t.playerYaw,
          outerR,
          displayRange
        );
        const c4 = worldToRadarOffset(
          s.centerX - halfW,
          s.centerZ + halfD,
          t.playerX,
          t.playerZ,
          t.playerYaw,
          outerR,
          displayRange
        );
        ctx.beginPath();
        ctx.moveTo(cx + c1.rx, cy + c1.ry);
        ctx.lineTo(cx + c2.rx, cy + c2.ry);
        ctx.lineTo(cx + c3.rx, cy + c3.ry);
        ctx.lineTo(cx + c4.rx, cy + c4.ry);
        ctx.closePath();
        ctx.fill();
      }

      // Live crisp corridor walls
      ctx.lineWidth = 1.75;
      ctx.strokeStyle = 'rgba(138, 224, 152, 0.86)';
      for (let i = 0; i < FLOOR_WALLS.length; i++) {
        const w = FLOOR_WALLS[i];
        const p1 = worldToRadarOffset(w.x1, w.z1, t.playerX, t.playerZ, t.playerYaw, outerR, displayRange);
        const p2 = worldToRadarOffset(w.x2, w.z2, t.playerX, t.playerZ, t.playerYaw, outerR, displayRange);
        ctx.beginPath();
        ctx.moveTo(cx + p1.rx, cy + p1.ry);
        ctx.lineTo(cx + p2.rx, cy + p2.ry);
        ctx.stroke();
      }

      // Live nearby uncollected batteries (subtle pale-gold specks)
      for (let i = 0; i < INITIAL_BATTERY_PICKUPS.length; i++) {
        const b = INITIAL_BATTERY_PICKUPS[i];
        if (collectedSetRef.current.has(b.id)) continue;
        const pos = worldToRadarOffset(b.x, b.z, t.playerX, t.playerZ, t.playerYaw, outerR, displayRange);
        if (pos.distMeters > RADAR_CONFIG.liveRadiusMeters) continue;
        const ping = computeSweepPingBoost(pos.rx, pos.ry, sweepAngle);
        ctx.fillStyle = `rgba(232, 206, 128, ${(0.52 + ping * 0.44).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(cx + pos.rx, cy + pos.ry, 1.9, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 5. Meter Boxes (crisp inside 7.5m live radius, dim amber/green if previously explored)
      for (let i = 0; i < FLOOR_METER_BOXES.length; i++) {
        const m = FLOOR_METER_BOXES[i];
        const pos = worldToRadarOffset(m.x, m.z, t.playerX, t.playerZ, t.playerYaw, outerR, displayRange);
        if (pos.distMeters > displayRange - 0.5) continue;
        const inLive = pos.distMeters <= RADAR_CONFIG.liveRadiusMeters;
        const step = RADAR_CONFIG.exploreCellSize;
        const explored = explorationRef.current.cells.has(
          `${Math.floor(m.interactX / step)},${Math.floor(m.interactZ / step)}`
        );
        if (!inLive && !explored) continue;

        const isChecked = checkedSetRef.current.has(m.id);
        const ping = computeSweepPingBoost(pos.rx, pos.ry, sweepAngle);
        const alpha = inLive ? 0.85 + ping * 0.15 : 0.42;
        ctx.fillStyle = isChecked
          ? `rgba(128, 224, 152, ${alpha.toFixed(3)})`
          : `rgba(232, 186, 86, ${alpha.toFixed(3)})`;
        ctx.fillRect(cx + pos.rx - 2.6, cy + pos.ry - 2.6, 5.2, 5.2);
      }

      // 6. Flashlight beam heading wedge (heading-up -> always points straight UP)
      if (t.flashlightOn && t.batteryPercent > 0) {
        const coneGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, liveR * 0.92);
        coneGrad.addColorStop(0, 'rgba(240, 224, 162, 0.28)');
        coneGrad.addColorStop(0.65, 'rgba(150, 214, 146, 0.09)');
        coneGrad.addColorStop(1, 'rgba(120, 198, 128, 0)');
        ctx.fillStyle = coneGrad;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, liveR * 0.92, -Math.PI / 2 - 0.46, -Math.PI / 2 + 0.46);
        ctx.closePath();
        ctx.fill();
      }

      // 7. Concentric CRT radar range rings & crosshairs
      ctx.strokeStyle = 'rgba(116, 178, 128, 0.20)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, liveR * 0.5, 0, Math.PI * 2);
      ctx.stroke();

      // Highlighted 7.5m live visibility boundary ring
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(132, 206, 144, 0.42)';
      ctx.beginPath();
      ctx.arc(cx, cy, liveR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      ctx.strokeStyle = 'rgba(116, 178, 128, 0.14)';
      ctx.beginPath();
      ctx.moveTo(cx - outerR, cy);
      ctx.lineTo(cx + outerR, cy);
      ctx.moveTo(cx, cy - outerR);
      ctx.lineTo(cx, cy + outerR);
      ctx.stroke();

      // 8. Rotating phosphor radar sweep arm + trailing fan
      if (!prefersReducedMotion) {
        const fanSteps = 10;
        const fanArc = 0.62;
        for (let s = 0; s < fanSteps; s++) {
          const a0 = sweepAngle - (s / fanSteps) * fanArc;
          const a1 = sweepAngle - ((s + 1) / fanSteps) * fanArc;
          const fade = (1 - s / fanSteps) * 0.14;
          ctx.fillStyle = ghostSignal.detected
            ? `rgba(218, 92, 82, ${(fade * 0.65).toFixed(3)})`
            : `rgba(124, 214, 140, ${fade.toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.arc(cx, cy, outerR, a1, a0);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.strokeStyle = ghostSignal.detected
        ? 'rgba(255, 118, 108, 0.72)'
        : 'rgba(154, 238, 166, 0.72)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(sweepAngle) * outerR, cy + Math.sin(sweepAngle) * outerR);
      ctx.stroke();

      // 9. Ghost Crimson Interference Blip & Static Snow (<= 10.5m when manifested)
      if (ghostSignal.detected) {
        const gPos = worldToRadarOffset(
          t.ghostX,
          t.ghostZ,
          t.playerX,
          t.playerZ,
          t.playerYaw,
          outerR,
          displayRange
        );
        const jitterAmp = prefersReducedMotion ? 0 : (1.2 + ghostSignal.interferenceStrength * 2.6);
        const jx = (Math.sin(nowMs * 0.047) * 0.6 + Math.cos(nowMs * 0.113) * 0.4) * jitterAmp;
        const jy = (Math.cos(nowMs * 0.061) * 0.6 + Math.sin(nowMs * 0.097) * 0.4) * jitterAmp;
        const gx = cx + gPos.rx + jx;
        const gy = cy + gPos.ry + jy;

        const ping = computeSweepPingBoost(gPos.rx, gPos.ry, sweepAngle);
        const pulse = 0.55 + 0.45 * Math.sin(nowMs * 0.018);
        const blipAlpha = Math.min(1, ghostSignal.blipAlpha * (0.68 + ping * 0.35 + pulse * 0.18));

        // Expanding crimson sonar ripple
        const rippleR = 4 + ((nowMs * 0.025) % 11);
        ctx.strokeStyle = `rgba(255, 74, 64, ${((1 - rippleR / 15) * 0.68 * blipAlpha).toFixed(3)})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(gx, gy, rippleR, 0, Math.PI * 2);
        ctx.stroke();

        // Core flickering crimson ghost blip
        ctx.fillStyle = `rgba(255, 62, 52, ${blipAlpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(gx, gy, 3.2, 0, Math.PI * 2);
        ctx.fill();

        // Subtle CRT crimson electromagnetic interference horizontal glitches
        const glitchCount = Math.max(2, Math.round(ghostSignal.interferenceStrength * 7));
        for (let g = 0; g < glitchCount; g++) {
          const gyLine = ((nowMs * 0.17 + g * 31.7) % RADAR_SIZE_PX);
          ctx.fillStyle = `rgba(255, 78, 66, ${(0.08 + ghostSignal.interferenceStrength * 0.14).toFixed(3)})`;
          ctx.fillRect(0, gyLine, RADAR_SIZE_PX, 1.2);
        }
      }

      // 10. Center Player Directional Arrow (heading-up -> points straight North on screen)
      ctx.fillStyle = '#f2eed8';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 5.2);
      ctx.lineTo(cx + 3.6, cy + 3.6);
      ctx.lineTo(cx, cy + 1.6);
      ctx.lineTo(cx - 3.6, cy + 3.6);
      ctx.closePath();
      ctx.fill();

      // Subtle CRT scanline sheen over radar glass
      ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
      for (let y = 0; y < RADAR_SIZE_PX; y += 3) {
        ctx.fillRect(0, y, RADAR_SIZE_PX, 1);
      }

      ctx.restore();

      // 11. Outer Circular Brass-Phosphor Bezel Ring & Rotating Cardinal 'N' Marker
      ctx.strokeStyle = ghostSignal.detected
        ? 'rgba(226, 74, 66, 0.72)'
        : 'rgba(104, 152, 114, 0.58)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
      ctx.stroke();

      // World North (0, -1) direction on heading-up rim
      const northPos = worldToRadarOffset(
        t.playerX,
        t.playerZ - 10,
        t.playerX,
        t.playerZ,
        t.playerYaw,
        outerR - 6,
        10
      );
      ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#e2b857';
      ctx.fillText('N', cx + northPos.rx, cy + northPos.ry);
    };

    rafId = window.requestAnimationFrame(drawRadar);
    return () => {
      window.cancelAnimationFrame(rafId);
      delete document.body.dataset.radarExploredCells;
      delete document.body.dataset.radarGhostDetected;
    };
  }, [telemetryRef]);

  return (
    <div
      data-testid="circular-radar-minimap"
      aria-label="圆形楼层迷雾雷达"
      className="pointer-events-none absolute right-5 top-[68px] flex flex-col items-center"
    >
      <div className="relative h-[152px] w-[152px] rounded-full bg-[#030705]/82 shadow-[0_10px_28px_rgba(0,0,0,0.78)]">
        <canvas
          ref={canvasRef}
          width={RADAR_SIZE_PX}
          height={RADAR_SIZE_PX}
          className="block h-[152px] w-[152px] rounded-full"
        />
      </div>

      {/* Quiet unboxed radar readout (no pill boxes) */}
      <div
        className={`font-mono-meter mt-1.5 text-[10px] tabular-nums tracking-[0.16em] ${
          ghostAlertActive ? 'font-semibold text-[#ff6c62]' : 'text-[#89a88e]/90'
        }`}
      >
        {ghostAlertActive ? '异常干扰 · 勿直视' : `雷达探测 · ${RADAR_CONFIG.liveRadiusMeters.toFixed(1)}m`}
      </div>
    </div>
  );
};
