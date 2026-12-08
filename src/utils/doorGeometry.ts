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

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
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
  return doorWorldToLocal(door, worldX, worldZ).z;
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
  const hinge = doorHingeWorld(door);
  const tipLocal = doorLeafTipLocal(door, angle);
  const tip = doorLocalToWorld(door, tipLocal.x, tipLocal.z);
  return { x1: hinge.x, z1: hinge.z, x2: tip.x, z2: tip.z };
}

export function computeDoorGap(door: DoorLeafGeometry, angle: number): DoorGap {
  const hingeX = door.hingeLocalX;
  const farX = hingeX + door.leafDir * door.clearWidth;
  const tip = doorLeafTipLocal(door, angle);

  let lo: number;
  let hi: number;
  if (door.leafDir > 0) {
    lo = clamp(tip.x, hingeX, farX);
    hi = farX;
  } else {
    lo = farX;
    hi = clamp(tip.x, farX, hingeX);
  }

  const width = Math.max(0, hi - lo);
  const centerLocalX =
    width > MIN_GAP_FOR_CENTER ? (lo + hi) / 2 : (hingeX + farX) / 2;
  const center = doorLocalToWorld(door, centerLocalX, door.planeLocalZ ?? 0);
  const tipWorld = doorLocalToWorld(door, tip.x, tip.z);
  const c = Math.cos(door.rotY);
  const s = Math.sin(door.rotY);

  return {
    centerX: Number(center.x.toFixed(4)),
    centerZ: Number(center.z.toFixed(4)),
    width: Number(width.toFixed(4)),
    normalX: Number(s.toFixed(6)),
    normalZ: Number(c.toFixed(6)),
    axisX: Number(c.toFixed(6)),
    axisZ: Number((-s).toFixed(6)),
    tipX: Number(tipWorld.x.toFixed(4)),
    tipZ: Number(tipWorld.z.toFixed(4)),
  };
}

export function doorLeafSegments(
  door: DoorLeafGeometry,
  angle: number,
  segmentCount = 6
): DoorLeafSegment[] {
  const count = Math.max(2, Math.floor(segmentCount));
  const segments: DoorLeafSegment[] = [];
  const hinge = doorHingeWorld(door);
  for (let i = 0; i < count; i++) {
    const d0 = (i / count) * door.leafWidth;
    const d1 = ((i + 1) / count) * door.leafWidth;
    const p0 = doorLocalToWorld(
      door,
      door.hingeLocalX + door.leafDir * d0 * Math.cos(angle),
      (door.planeLocalZ ?? 0) - door.leafDir * d0 * Math.sin(angle)
    );
    const p1 = doorLocalToWorld(
      door,
      door.hingeLocalX + door.leafDir * d1 * Math.cos(angle),
      (door.planeLocalZ ?? 0) - door.leafDir * d1 * Math.sin(angle)
    );
    // Keep the hinge point exact even when the caller passes a tiny angle.
    if (i === 0) {
      p0.x = hinge.x;
      p0.z = hinge.z;
    }
    segments.push({ x1: p0.x, z1: p0.z, x2: p1.x, z2: p1.z });
  }
  return segments;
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
  const halfThickness = (door.thickness ?? DEFAULT_THICKNESS) * 0.5;
  const segments = doorLeafSegments(door, angle, segmentCount);
  return segments.map((segment, index) => {
    const minX = Math.min(segment.x1, segment.x2) - halfThickness;
    const maxX = Math.max(segment.x1, segment.x2) + halfThickness;
    const minZ = Math.min(segment.z1, segment.z2) - halfThickness;
    const maxZ = Math.max(segment.z1, segment.z2) + halfThickness;
    return {
      id: `door-leaf-col-${door.id}-${index}`,
      minX: Number(minX.toFixed(4)),
      maxX: Number(maxX.toFixed(4)),
      minZ: Number(minZ.toFixed(4)),
      maxZ: Number(maxZ.toFixed(4)),
    };
  });
}

function pointSegmentDistanceSq(
  px: number,
  pz: number,
  x1: number,
  z1: number,
  x2: number,
  z2: number
): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-10) {
    const ex = px - x1;
    const ez = pz - z1;
    return ex * ex + ez * ez;
  }
  const t = clamp(((px - x1) * dx + (pz - z1) * dz) / lenSq, 0, 1);
  const cx = x1 + dx * t;
  const cz = z1 + dz * t;
  const ex = px - cx;
  const ez = pz - cz;
  return ex * ex + ez * ez;
}

/**
 * True when a circle at (x, z) intersects any part of the leaf's swept sector
 * from closed (0) to the supplied limit angle. Used before opening/closing so
 * the player cannot be clipped by a moving leaf.
 */
export function isPointInDoorSweep(
  door: DoorLeafGeometry,
  x: number,
  z: number,
  angleLimit: number = door.openAngle,
  radius = 0.34
): boolean {
  const limit = angleLimit;
  const steps = Math.max(8, Math.min(48, Math.ceil(Math.abs(limit) / 0.06)));
  const padding = (door.thickness ?? DEFAULT_THICKNESS) * 0.5 + radius + 0.015;
  const paddingSq = padding * padding;

  for (let i = 0; i <= steps; i++) {
    const angle = (limit * i) / steps;
    const segments = doorLeafSegments(door, angle, 4);
    for (let s = 0; s < segments.length; s++) {
      const seg = segments[s];
      if (pointSegmentDistanceSq(x, z, seg.x1, seg.z1, seg.x2, seg.z2) <= paddingSq) {
        return true;
      }
    }
  }
  return false;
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
  const gap = computeDoorGap(door, angle);
  return gap.width >= radius * 2 + clearance;
}

export function isPointInDoorGap(
  door: DoorLeafGeometry,
  angle: number,
  x: number,
  z: number,
  radius: number
): boolean {
  const local = doorWorldToLocal(door, x, z);
  const gap = computeDoorGap(door, angle);
  const gapLocal = doorWorldToLocal(door, gap.centerX, gap.centerZ);
  const halfWidth = gap.width * 0.5;
  return (
    Math.abs(local.z - (door.planeLocalZ ?? 0)) <= radius + 0.18 &&
    Math.abs(local.x - gapLocal.x) <= halfWidth + radius
  );
}
