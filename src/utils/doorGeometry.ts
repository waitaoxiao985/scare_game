import type { Aabb2D } from './floorLayout';

/**
 * Shared door-leaf geometry.
 *
 * The compiled room doors use a local frame where the doorway centre is (0, 0),
 * the hinge sits on the local X axis and the leaf extends along local +X when
 * closed. A positive rotation swings the leaf toward local −Z (into the room);
 * a negative rotation swings it toward local +Z (toward the corridor).
 *
 * Keeping this in one pure module means the player collider, ghost pathfinder
 * and interaction checks all agree on hinge side, swing direction and the real
 * clear gap.
 */

export interface DoorLeafGeometry {
  id: string;
  /** World position of the doorway centre (not the hinge). */
  x: number;
  z: number;
  /** Y rotation of the door assembly. */
  rotY: number;
  /** Angle reached when the door is fully open. */
  openAngle: number;
  /** Physical leaf width. */
  leafWidth: number;
  /** Clear width between the two jambs. */
  clearWidth: number;
  /** Hinge position in the door-local X axis. */
  hingeLocalX: number;
  /** Door plane offset in the door-local Z axis (usually 0). */
  planeLocalZ?: number;
  /** +1 when the leaf extends toward local +X, −1 toward local −X. */
  leafDir: 1 | -1;
  /** Leaf thickness used for collider padding. */
  thickness?: number;
}

export interface DoorGap {
  /** Centre of the actual free opening, in world space. */
  centerX: number;
  centerZ: number;
  /** Free width across the doorway plane. */
  width: number;
  /** Door-plane normal (local +Z) in world space. */
  normalX: number;
  normalZ: number;
  /** Door-plane tangent (local +X) in world space. */
  axisX: number;
  axisZ: number;
  /** Leaf tip in world space. */
  tipX: number;
  tipZ: number;
}

export interface DoorLeafSegment {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}

const DEFAULT_THICKNESS = 0.07;
const MIN_GAP_FOR_CENTER = 0.02;
const TWO_PI = Math.PI * 2;

const leafIdCache6 = new Map<string, readonly string[]>();
const leafIdCache4 = new Map<string, readonly string[]>();

function round4(value: number): number {
  const r = Math.round(value * 1e4) / 1e4;
  return r === 0 ? 0 : r;
}

function round6(value: number): number {
  const r = Math.round(value * 1e6) / 1e6;
  return r === 0 ? 0 : r;
}

function getLeafColliderIds(doorId: string, count: number): readonly string[] {
  if (count === 6) {
    let ids = leafIdCache6.get(doorId);
    if (!ids) {
      ids = [
        `door-leaf-col-${doorId}-0`,
        `door-leaf-col-${doorId}-1`,
        `door-leaf-col-${doorId}-2`,
        `door-leaf-col-${doorId}-3`,
        `door-leaf-col-${doorId}-4`,
        `door-leaf-col-${doorId}-5`,
      ];
      leafIdCache6.set(doorId, ids);
    }
    return ids;
  }
  if (count === 4) {
    let ids = leafIdCache4.get(doorId);
    if (!ids) {
      ids = [
        `door-leaf-col-${doorId}-0`,
        `door-leaf-col-${doorId}-1`,
        `door-leaf-col-${doorId}-2`,
        `door-leaf-col-${doorId}-3`,
      ];
      leafIdCache4.set(doorId, ids);
    }
    return ids;
  }
  const ids = new Array<string>(count);
  for (let i = 0; i < count; i++) {
    ids[i] = `door-leaf-col-${doorId}-${i}`;
  }
  return ids;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function doorLocalToWorld(
  door: DoorLeafGeometry,
  localX: number,
  localZ: number
): { x: number; z: number } {
  const c = Math.cos(door.rotY);
  const s = Math.sin(door.rotY);
  return {
    x: door.x + localX * c + localZ * s,
    z: door.z - localX * s + localZ * c,
  };
}

export function doorWorldToLocal(
  door: DoorLeafGeometry,
  worldX: number,
  worldZ: number
): { x: number; z: number } {
  const c = Math.cos(door.rotY);
  const s = Math.sin(door.rotY);
  const dx = worldX - door.x;
  const dz = worldZ - door.z;
  return {
    x: dx * c - dz * s,
    z: dx * s + dz * c,
  };
}

export function doorPlaneDepth(door: DoorLeafGeometry, worldX: number, worldZ: number): number {
  const c = Math.cos(door.rotY);
  const s = Math.sin(door.rotY);
  return (worldX - door.x) * s + (worldZ - door.z) * c;
}

/**
 * Swing sign (+1 / -1) that makes the leaf open AWAY from an actor standing at (x, z).
 *
 * A positive angle swings toward local -Z, so an actor on the local +Z side gets +1
 * (leaf swings to -Z, i.e. away from them) and an actor on the local -Z side gets -1.
 * Actors standing exactly in the doorway plane keep the authored +1 direction.
 */
export function doorSwingSignAwayFrom(door: DoorLeafGeometry, x: number, z: number): 1 | -1 {
  return doorPlaneDepth(door, x, z) >= 0 ? 1 : -1;
}

/**
 * Signed swing angle for bidirectional doors.
 * Uses `Math.abs(openAngle)` so negative cinematic constants (e.g. `STAIR_DOOR_OPEN_ANGLE = -1.62`)
 * never invert `doorSwingSignAwayFrom`.
 */
export function computeSignedDoorAngle(
  openAmount: number,
  openAngle: number,
  swingSign: 1 | -1
): number {
  if (openAmount === 0) return 0;
  return openAmount * Math.abs(openAngle) * swingSign;
}

export function doorHingeWorld(door: DoorLeafGeometry): { x: number; z: number } {
  return doorLocalToWorld(door, door.hingeLocalX, door.planeLocalZ ?? 0);
}

export function doorLeafTipLocal(door: DoorLeafGeometry, angle: number): { x: number; z: number } {
  return {
    x: door.hingeLocalX + door.leafDir * door.leafWidth * Math.cos(angle),
    z: (door.planeLocalZ ?? 0) - door.leafDir * door.leafWidth * Math.sin(angle),
  };
}

/** World-space hinge-to-tip segment of the swinging door leaf at `angle` radians. */
export function doorLeafSpanWorld(door: DoorLeafGeometry, angle: number): DoorLeafSegment {
  const c = Math.cos(door.rotY);
  const s = Math.sin(door.rotY);
  const planeZ = door.planeLocalZ ?? 0;
  const x1 = door.x + door.hingeLocalX * c + planeZ * s;
  const z1 = door.z - door.hingeLocalX * s + planeZ * c;
  const tipLocalX = door.hingeLocalX + door.leafDir * door.leafWidth * Math.cos(angle);
  const tipLocalZ = planeZ - door.leafDir * door.leafWidth * Math.sin(angle);
  return {
    x1,
    z1,
    x2: door.x + tipLocalX * c + tipLocalZ * s,
    z2: door.z - tipLocalX * s + tipLocalZ * c,
  };
}

export function computeDoorGap(door: DoorLeafGeometry, angle: number): DoorGap {
  const hingeX = door.hingeLocalX;
  const planeZ = door.planeLocalZ ?? 0;
  const farX = hingeX + door.leafDir * door.clearWidth;
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const tipLocalX = hingeX + door.leafDir * door.leafWidth * ca;
  const tipLocalZ = planeZ - door.leafDir * door.leafWidth * sa;

  let lo: number;
  let hi: number;
  if (door.leafDir > 0) {
    lo = clamp(tipLocalX, hingeX, farX);
    hi = farX;
  } else {
    lo = farX;
    hi = clamp(tipLocalX, farX, hingeX);
  }

  const width = hi > lo ? hi - lo : 0;
  const centerLocalX =
    width > MIN_GAP_FOR_CENTER ? (lo + hi) * 0.5 : (hingeX + farX) * 0.5;
  const c = Math.cos(door.rotY);
  const s = Math.sin(door.rotY);
  const centerX = door.x + centerLocalX * c + planeZ * s;
  const centerZ = door.z - centerLocalX * s + planeZ * c;
  const tipX = door.x + tipLocalX * c + tipLocalZ * s;
  const tipZ = door.z - tipLocalX * s + tipLocalZ * c;

  return {
    centerX: round4(centerX),
    centerZ: round4(centerZ),
    width: round4(width),
    normalX: round6(s),
    normalZ: round6(c),
    axisX: round6(c),
    axisZ: round6(-s),
    tipX: round4(tipX),
    tipZ: round4(tipZ),
  };
}

export function doorLeafSegments(
  door: DoorLeafGeometry,
  angle: number,
  segmentCount = 6
): DoorLeafSegment[] {
  const count = Math.max(2, Math.floor(segmentCount));
  const segments = new Array<DoorLeafSegment>(count);
  const c = Math.cos(door.rotY);
  const s = Math.sin(door.rotY);
  const planeZ = door.planeLocalZ ?? 0;
  const hx = door.x + door.hingeLocalX * c + planeZ * s;
  const hz = door.z - door.hingeLocalX * s + planeZ * c;
  const stepLen = (door.leafDir * door.leafWidth) / count;
  const localStepX = stepLen * Math.cos(angle);
  const localStepZ = -stepLen * Math.sin(angle);
  const stepX = localStepX * c + localStepZ * s;
  const stepZ = -localStepX * s + localStepZ * c;

  let x0 = hx;
  let z0 = hz;
  for (let i = 0; i < count; i++) {
    const nextIdx = i + 1;
    const x1 = hx + stepX * nextIdx;
    const z1 = hz + stepZ * nextIdx;
    segments[i] = { x1: x0, z1: z0, x2: x1, z2: z1 };
    x0 = x1;
    z0 = z1;
  }
  return segments;
}

/**
 * Appends a chain of thin AABBs along the leaf directly into `out` without
 * intermediate segment array allocation or `.toFixed()` string conversions.
 */
export function appendDoorLeafAabbs(
  out: Aabb2D[],
  door: DoorLeafGeometry,
  angle: number,
  segmentCount = 6
): void {
  const count = Math.max(2, Math.floor(segmentCount));
  const halfThickness = (door.thickness ?? DEFAULT_THICKNESS) * 0.5;
  const c = Math.cos(door.rotY);
  const s = Math.sin(door.rotY);
  const planeZ = door.planeLocalZ ?? 0;
  const hx = door.x + door.hingeLocalX * c + planeZ * s;
  const hz = door.z - door.hingeLocalX * s + planeZ * c;
  const stepLen = (door.leafDir * door.leafWidth) / count;
  const localStepX = stepLen * Math.cos(angle);
  const localStepZ = -stepLen * Math.sin(angle);
  const stepX = localStepX * c + localStepZ * s;
  const stepZ = -localStepX * s + localStepZ * c;
  const ids = getLeafColliderIds(door.id, count);

  let x0 = hx;
  let z0 = hz;
  for (let i = 0; i < count; i++) {
    const nextIdx = i + 1;
    const x1 = hx + stepX * nextIdx;
    const z1 = hz + stepZ * nextIdx;
    const minX = (x0 < x1 ? x0 : x1) - halfThickness;
    const maxX = (x0 > x1 ? x0 : x1) + halfThickness;
    const minZ = (z0 < z1 ? z0 : z1) - halfThickness;
    const maxZ = (z0 > z1 ? z0 : z1) + halfThickness;
    out.push({
      id: ids[i],
      minX: round4(minX),
      maxX: round4(maxX),
      minZ: round4(minZ),
      maxZ: round4(maxZ),
    });
    x0 = x1;
    z0 = z1;
  }
}

/**
 * Builds a chain of thin AABBs along the leaf. This is deliberately not one
 * rotated world AABB: at 45° a single AABB would span the whole doorway and
 * seal it even when the leaf is nowhere near the free gap.
 */
export function buildDoorLeafAabbs(
  door: DoorLeafGeometry,
  angle: number,
  segmentCount = 6
): Aabb2D[] {
  const out: Aabb2D[] = [];
  appendDoorLeafAabbs(out, door, angle, segmentCount);
  return out;
}

/**
 * True when a circle at (x, z) intersects any part of the leaf's swept sector
 * from closed (0) to the supplied limit angle. Used before opening/closing so
 * the player cannot be clipped by a moving leaf.
 *
 * Analytic O(1) zero-allocation point-to-circular-sector distance test in hinge-local frame.
 */
export function isPointInDoorSweep(
  door: DoorLeafGeometry,
  x: number,
  z: number,
  angleLimit: number = door.openAngle,
  radius = 0.34
): boolean {
  const padding = (door.thickness ?? DEFAULT_THICKNESS) * 0.5 + radius + 0.015;
  const maxReach = door.leafWidth + padding;
  const c = Math.cos(door.rotY);
  const s = Math.sin(door.rotY);
  const dx = x - door.x;
  const dz = z - door.z;
  const lx = dx * c - dz * s - door.hingeLocalX;
  const lz = dx * s + dz * c - (door.planeLocalZ ?? 0);

  const distSq = lx * lx + lz * lz;
  if (distSq > maxReach * maxReach) return false;
  const paddingSq = padding * padding;
  if (distSq <= paddingSq) return true;

  // Map hinge-local coords so leaf at angle θ points along (cos θ, sin θ)
  const ux = door.leafDir * lx;
  const uz = -door.leafDir * lz;
  const L = door.leafWidth;

  if (angleLimit >= 0) {
    if (angleLimit >= TWO_PI) return true;
    const phi = Math.atan2(uz, ux);
    const phiPos = phi < 0 ? phi + TWO_PI : phi;
    if (phiPos <= angleLimit) return true;
  } else {
    if (-angleLimit >= TWO_PI) return true;
    const phi = Math.atan2(uz, ux);
    const phiNeg = phi > 0 ? phi - TWO_PI : phi;
    if (phiNeg >= angleLimit) return true;
  }

  // Closest point lies on one of the two sector boundary segments: θ = 0 or θ = angleLimit
  const t0 = ux < 0 ? 0 : ux > L ? L : ux;
  const d0x = ux - t0;
  if (d0x * d0x + uz * uz <= paddingSq) return true;

  const cl = Math.cos(angleLimit);
  const sl = Math.sin(angleLimit);
  const proj = ux * cl + uz * sl;
  const t1 = proj < 0 ? 0 : proj > L ? L : proj;
  const d1x = ux - cl * t1;
  const d1z = uz - sl * t1;
  return d1x * d1x + d1z * d1z <= paddingSq;
}

/**
 * Passability uses both an angle gate (the leaf must be nearly fully open) and
 * the real free gap. A radius of 0.39 plus 6 cm clearance needs ~0.84 m.
 */
export function isDoorPassable(
  door: DoorLeafGeometry,
  angle: number,
  radius: number,
  clearance = 0.06,
  angleTolerance = 0.08
): boolean {
  const angleReady =
    Math.abs(angle) >=
    Math.max(1.606, Math.abs(door.openAngle) - angleTolerance);
  if (!angleReady) return false;
  const proj = clamp(door.leafWidth * Math.cos(angle), 0, door.clearWidth);
  const width = round4(Math.max(0, door.clearWidth - proj));
  return width >= radius * 2 + clearance;
}

export function isPointInDoorGap(
  door: DoorLeafGeometry,
  angle: number,
  x: number,
  z: number,
  radius: number
): boolean {
  const c = Math.cos(door.rotY);
  const s = Math.sin(door.rotY);
  const dx = x - door.x;
  const dz = z - door.z;
  const localX = dx * c - dz * s;
  const localZ = dx * s + dz * c;
  const planeZ = door.planeLocalZ ?? 0;
  if (Math.abs(localZ - planeZ) > radius + 0.18) return false;

  const hingeX = door.hingeLocalX;
  const farX = hingeX + door.leafDir * door.clearWidth;
  const tipLocalX = hingeX + door.leafDir * door.leafWidth * Math.cos(angle);
  let lo: number;
  let hi: number;
  if (door.leafDir > 0) {
    lo = clamp(tipLocalX, hingeX, farX);
    hi = farX;
  } else {
    lo = farX;
    hi = clamp(tipLocalX, farX, hingeX);
  }
  const rawWidth = hi > lo ? hi - lo : 0;
  const width = round4(rawWidth);
  const centerLocalX =
    rawWidth > MIN_GAP_FOR_CENTER ? (lo + hi) * 0.5 : (hingeX + farX) * 0.5;
  return Math.abs(localX - centerLocalX) <= width * 0.5 + radius;
}
