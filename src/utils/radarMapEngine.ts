import { FLOOR_SLABS, type FloorSlabSpec } from './floorLayout';

export interface RadarConfig {
  /** Radius (meters) around the player with full crisp live radar clarity. */
  liveRadiusMeters: number;
  /** Full display radius (meters) of the circular radar scope (shows explored trail outside live ring). */
  displayRangeMeters: number;
  /** Radius (meters) stamped into persistent explored-corridor memory as the player walks. */
  exploreBrushRadiusMeters: number;
  /** Grid cell size (meters) for explored floor trail memory. */
  exploreCellSize: number;
  /** Maximum distance (meters) at which a manifested ghost produces radar red-blip interference. */
  ghostDetectRadiusMeters: number;
}

export const RADAR_CONFIG: RadarConfig = {
  liveRadiusMeters: 7.5,
  displayRangeMeters: 12.0,
  exploreBrushRadiusMeters: 5.2,
  exploreCellSize: 0.75,
  ghostDetectRadiusMeters: 10.5,
};

export interface ExploredCell {
  key: string;
  cx: number;
  cz: number;
}

export interface RadarExplorationState {
  cells: Map<string, ExploredCell>;
}

export interface RadarTelemetryPayload {
  playerX: number;
  playerZ: number;
  playerYaw: number;
  flashlightOn: boolean;
  batteryPercent: number;
  ghostVisible: boolean;
  ghostX: number;
  ghostZ: number;
  ghostOpacity: number;
  ghostGaze: number;
}

export interface GhostRadarSignal {
  detected: boolean;
  distance: number;
  interferenceStrength: number;
  blipAlpha: number;
}

export function createRadarExplorationState(): RadarExplorationState {
  return { cells: new Map<string, ExploredCell>() };
}

/**
 * Checks whether a world-space point falls inside any walkable 1F floor slab.
 * Ensures the explored phosphor trail cleanly follows real corridors rather than solid outer void.
 */
export function isPointInsideFloorSlabs(
  x: number,
  z: number,
  slabs: readonly FloorSlabSpec[] = FLOOR_SLABS,
  margin = 0.25
): boolean {
  for (let i = 0; i < slabs.length; i++) {
    const s = slabs[i];
    const halfW = s.width * 0.5 + margin;
    const halfD = s.depth * 0.5 + margin;
    if (
      x >= s.centerX - halfW &&
      x <= s.centerX + halfW &&
      z >= s.centerZ - halfD &&
      z <= s.centerZ + halfD
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Quantizes and records visited floor cells within `exploreBrushRadiusMeters` of the player.
 * Mutates the Map in place (zero per-frame GC churn when stationary) and returns count of newly added cells.
 */
export function stampExploredArea(
  state: RadarExplorationState,
  playerX: number,
  playerZ: number,
  config: RadarConfig = RADAR_CONFIG,
  slabs: readonly FloorSlabSpec[] = FLOOR_SLABS
): number {
  if (!Number.isFinite(playerX) || !Number.isFinite(playerZ)) return 0;
  const step = config.exploreCellSize;
  const radius = config.exploreBrushRadiusMeters;
  const radiusSq = radius * radius;

  const minIx = Math.floor((playerX - radius) / step);
  const maxIx = Math.ceil((playerX + radius) / step);
  const minIz = Math.floor((playerZ - radius) / step);
  const maxIz = Math.ceil((playerZ + radius) / step);

  let added = 0;
  for (let ix = minIx; ix <= maxIx; ix++) {
    const cx = (ix + 0.5) * step;
    const dx = cx - playerX;
    for (let iz = minIz; iz <= maxIz; iz++) {
      const cz = (iz + 0.5) * step;
      const dz = cz - playerZ;
      if (dx * dx + dz * dz > radiusSq) continue;
      const key = `${ix},${iz}`;
      if (state.cells.has(key)) continue;
      if (!isPointInsideFloorSlabs(cx, cz, slabs)) continue;
      state.cells.set(key, { key, cx, cz });
      added += 1;
    }
  }
  return added;
}

/**
 * Projects a world-space point (worldX, worldZ) into heading-up circular radar canvas offsets
 * relative to radar center (0, 0). Forward along playerYaw always maps to negative Y (straight UP).
 */
export function worldToRadarOffset(
  worldX: number,
  worldZ: number,
  playerX: number,
  playerZ: number,
  playerYaw: number,
  radarRadiusPx: number,
  rangeMeters: number = RADAR_CONFIG.displayRangeMeters
): { rx: number; ry: number; distMeters: number; normalizedDist: number } {
  const dx = worldX - playerX;
  const dz = worldZ - playerZ;
  const distMeters = Math.hypot(dx, dz);

  const cosY = Math.cos(playerYaw);
  const sinY = Math.sin(playerYaw);

  // World basis: forward = (-sinYaw, -cosYaw), right = (cosYaw, -sinYaw)
  const localRight = dx * cosY - dz * sinY;
  const localForward = -dx * sinY - dz * cosY;

  const scale = radarRadiusPx / Math.max(0.1, rangeMeters);
  return {
    rx: localRight * scale,
    ry: -localForward * scale,
    distMeters,
    normalizedDist: distMeters / Math.max(0.1, rangeMeters),
  };
}

/**
 * Evaluates whether the manifested female ghost creates an unstable crimson radar interference blip.
 */
export function evaluateGhostRadarSignal(
  ghostVisible: boolean,
  ghostX: number,
  ghostZ: number,
  ghostOpacity: number,
  ghostGaze: number,
  playerX: number,
  playerZ: number,
  config: RadarConfig = RADAR_CONFIG
): GhostRadarSignal {
  if (
    !ghostVisible ||
    !Number.isFinite(ghostX) ||
    !Number.isFinite(ghostZ) ||
    ghostOpacity <= 0.05
  ) {
    return { detected: false, distance: Infinity, interferenceStrength: 0, blipAlpha: 0 };
  }

  const distance = Math.hypot(ghostX - playerX, ghostZ - playerZ);
  if (distance > config.ghostDetectRadiusMeters) {
    return { detected: false, distance, interferenceStrength: 0, blipAlpha: 0 };
  }

  const prox = Math.max(0, Math.min(1, 1 - distance / config.ghostDetectRadiusMeters));
  const clampedGaze = Math.max(0, Math.min(1, Number.isFinite(ghostGaze) ? ghostGaze : 0));
  const clampedOpacity = Math.max(0, Math.min(1, ghostOpacity));

  const interferenceStrength = Math.min(1, (prox * 0.72 + clampedGaze * 0.45) * clampedOpacity);
  const blipAlpha = Math.min(1, (0.38 + prox * 0.62) * clampedOpacity);

  return {
    detected: true,
    distance,
    interferenceStrength,
    blipAlpha,
  };
}

/**
 * Computes phosphor sweep-arm ping resonance [0..1] for a radar target at canvas offset (rx, ry).
 * Peaks right after the clockwise rotating sweep arm passes over the target angle.
 */
export function computeSweepPingBoost(rx: number, ry: number, sweepAngleRad: number): number {
  if (Math.abs(rx) < 0.001 && Math.abs(ry) < 0.001) return 1;
  const targetAngle = Math.atan2(ry, rx);
  let delta = (sweepAngleRad - targetAngle) % (Math.PI * 2);
  if (delta < 0) delta += Math.PI * 2;
  // Trailing phosphor glow decays smoothly over ~120 degrees behind the sweep arm
  const decayArc = Math.PI * 0.72;
  if (delta > decayArc) return 0;
  return Math.pow(1 - delta / decayArc, 2.2);
}
