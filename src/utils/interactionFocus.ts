/**
 * Shared crosshair-center 3D interaction focus (single source of truth).
 *
 * When a target provides physical 3D bounds (`bounds` or `orientedBounds`),
 * interaction requires the center-screen 3D camera ray to literally intersect
 * the physical object volume (plus a 4cm micro-tolerance only on tiny pickups
 * like keys, batteries and notes) and remain unoccluded in 3D by walls/doors.
 *
 * Pure TypeScript (zero React / Three.js dependencies) so unit tests run directly.
 */

export type InteractionFocusKind =
  | 'door'
  | 'meter'
  | 'key'
  | 'wardrobe'
  | 'breaker'
  | 'pickup'
  | 'note'
  | 'residentDoor'
  | 'stairDoor';

export interface InteractionBox3 {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

/**
 * Y-axis oriented 3D box for swinging door leaves (room doors, 404 door, stairwell fire door).
 * Local X runs along the leaf span (`[-halfWidth, +halfWidth]`), local Z along thickness
 * (`[-halfThickness, +halfThickness]`), rotated around Y by `yaw` (Three.js convention:
 * worldX = centerX + localX * cos(yaw) + localZ * sin(yaw),
 * worldZ = centerZ - localX * sin(yaw) + localZ * cos(yaw)).
 */
export interface InteractionOrientedBox3 {
  centerX: number;
  centerZ: number;
  minY: number;
  maxY: number;
  halfWidth: number;
  halfThickness: number;
  yaw: number;
}

/** 2D wall / door-leaf collider extended vertically for 3D ray occlusion. */
export interface InteractionSightBlocker {
  id?: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY?: number;
  maxY?: number;
}

export interface InteractionFocusTarget {
  id: string;
  kind: InteractionFocusKind;
  /** World-space aim point (used for fallback cone mode and tie-breaking). */
  x: number;
  y: number;
  z: number;
  /** Optional proximity point; defaults to the aim point. */
  distanceX?: number;
  distanceZ?: number;
  /** Maximum horizontal interaction distance in metres. */
  maxDistance: number;
  /** Legacy fallback angular tolerance in radians (only used when no 3D bounds are provided). */
  maxAimAngle?: number;
  /** Physical world-space axis-aligned 3D bounding box of the visible object. */
  bounds?: InteractionBox3;
  /** Physical Y-oriented 3D bounding box (used for swinging door leaves). */
  orientedBounds?: InteractionOrientedBox3;
  /** Optional explicit hitbox padding in metres; defaults by kind (4cm for small pickups, 0 for large props). */
  hitboxPadding?: number;
}

export interface InteractionFocusView {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

export interface FocusedInteraction<T extends InteractionFocusTarget> {
  target: T;
  distance: number;
  aimError: number;
  /** 3D ray intersection distance in metres when matched via physical 3D bounds. */
  rayDistance: number;
  /** Exact 3D world-space hit point on the object's bounding volume. */
  hitX: number;
  hitY: number;
  hitZ: number;
}

export interface RayBoxHit {
  hit: boolean;
  t: number;
  hitX: number;
  hitY: number;
  hitZ: number;
}

export const DEFAULT_INTERACTION_AIM_ANGLE = 0.34;
export const PLAYER_EYE_HEIGHT = 1.56;
/** Small-item micro-tolerance (4 cm) so tiny keys/batteries/notes stay fair without false triggers in empty air. */
export const SMALL_PICKUP_HITBOX_PADDING = 0.04;
const DEFAULT_BLOCKER_MIN_Y = 0;
const DEFAULT_BLOCKER_MAX_Y = 3.0;
const RAY_EPSILON = 1e-8;

export function isSmallPickupKind(kind: InteractionFocusKind): boolean {
  return kind === 'key' || kind === 'pickup' || kind === 'note';
}

export function getDefaultHitboxPadding(kind: InteractionFocusKind): number {
  return isSmallPickupKind(kind) ? SMALL_PICKUP_HITBOX_PADDING : 0;
}

/** Normalizes an angle into [-PI, PI]. */
export function normalizeInteractionAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Unit 3D forward vector matching Corridor3DScene's camera convention:
 * yaw 0 looks toward -Z, positive yaw turns left (-X), positive pitch looks up (+Y).
 */
export function computeViewRayDirection(
  yaw: number,
  pitch: number
): { x: number; y: number; z: number } {
  const cosPitch = Math.cos(pitch);
  return {
    x: -Math.sin(yaw) * cosPitch,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * cosPitch,
  };
}

/**
 * Exact slab-method 3D ray-vs-AABB intersection.
 * Returns the nearest non-negative intersection distance `t <= maxRayDistance`.
 */
export function rayIntersectBox3(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  box: InteractionBox3,
  maxRayDistance: number,
  padding = 0
): RayBoxHit {
  const minX = box.minX - padding;
  const maxX = box.maxX + padding;
  const minY = box.minY - padding;
  const maxY = box.maxY + padding;
  const minZ = box.minZ - padding;
  const maxZ = box.maxZ + padding;

  let tMin = 0;
  let tMax = maxRayDistance;

  // X slab
  if (Math.abs(dx) < RAY_EPSILON) {
    if (ox < minX || ox > maxX) return { hit: false, t: Infinity, hitX: 0, hitY: 0, hitZ: 0 };
  } else {
    const invD = 1 / dx;
    let t1 = (minX - ox) * invD;
    let t2 = (maxX - ox) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return { hit: false, t: Infinity, hitX: 0, hitY: 0, hitZ: 0 };
  }

  // Y slab
  if (Math.abs(dy) < RAY_EPSILON) {
    if (oy < minY || oy > maxY) return { hit: false, t: Infinity, hitX: 0, hitY: 0, hitZ: 0 };
  } else {
    const invD = 1 / dy;
    let t1 = (minY - oy) * invD;
    let t2 = (maxY - oy) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return { hit: false, t: Infinity, hitX: 0, hitY: 0, hitZ: 0 };
  }

  // Z slab
  if (Math.abs(dz) < RAY_EPSILON) {
    if (oz < minZ || oz > maxZ) return { hit: false, t: Infinity, hitX: 0, hitY: 0, hitZ: 0 };
  } else {
    const invD = 1 / dz;
    let t1 = (minZ - oz) * invD;
    let t2 = (maxZ - oz) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return { hit: false, t: Infinity, hitX: 0, hitY: 0, hitZ: 0 };
  }

  if (tMax < 0 || tMin > maxRayDistance) {
    return { hit: false, t: Infinity, hitX: 0, hitY: 0, hitZ: 0 };
  }

  const t = Math.max(0, tMin);
  return {
    hit: true,
    t,
    hitX: ox + dx * t,
    hitY: oy + dy * t,
    hitZ: oz + dz * t,
  };
}

/**
 * Exact 3D ray intersection against a Y-oriented box (e.g. a door leaf swung to any angle).
 * Transforms the ray into the leaf's local frame so a 45°-opened door keeps a razor-tight slab hitbox.
 */
export function rayIntersectOrientedBox3(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  obox: InteractionOrientedBox3,
  maxRayDistance: number,
  padding = 0
): RayBoxHit {
  const c = Math.cos(obox.yaw);
  const s = Math.sin(obox.yaw);
  const rx = ox - obox.centerX;
  const rz = oz - obox.centerZ;

  // Inverse of Three.js Y-rotation matrix:
  // localX =  rx * c - rz * s
  // localZ =  rx * s + rz * c
  const localOx = rx * c - rz * s;
  const localOz = rx * s + rz * c;
  const localDx = dx * c - dz * s;
  const localDz = dx * s + dz * c;

  const localHit = rayIntersectBox3(
    localOx,
    oy,
    localOz,
    localDx,
    dy,
    localDz,
    {
      minX: -obox.halfWidth,
      maxX: obox.halfWidth,
      minY: obox.minY,
      maxY: obox.maxY,
      minZ: -obox.halfThickness,
      maxZ: obox.halfThickness,
    },
    maxRayDistance,
    padding
  );

  if (!localHit.hit) return localHit;
  return {
    hit: true,
    t: localHit.t,
    hitX: ox + dx * localHit.t,
    hitY: oy + dy * localHit.t,
    hitZ: oz + dz * localHit.t,
  };
}

/**
 * Builds an exact Y-oriented 3D door-leaf box from a world-space hinge-to-tip segment.
 */
export function buildOrientedDoorBoxFromSegment(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  minY: number,
  maxY: number,
  thickness = 0.08
): InteractionOrientedBox3 {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const length = Math.max(0.05, Math.hypot(dx, dz));
  // Matches worldX = centerX + localX * cos(yaw), worldZ = centerZ - localX * sin(yaw)
  const yaw = Math.atan2(-dz, dx);
  return {
    centerX: (x1 + x2) * 0.5,
    centerZ: (z1 + z2) * 0.5,
    minY,
    maxY,
    halfWidth: length * 0.5,
    halfThickness: Math.max(0.02, thickness * 0.5),
    yaw,
  };
}

/**
 * True if any 3D wall or closed-door blocker intercepts the crosshair ray strictly
 * before `targetRayDistance` (with a small 3 cm seam margin so wall-mounted boxes aren't self-occluded).
 */
export function isRayOccludedByBlockers(
  view: InteractionFocusView,
  targetRayDistance: number,
  blockers: readonly InteractionSightBlocker[],
  seamMargin = 0.03
): boolean {
  const limit = targetRayDistance - seamMargin;
  if (limit <= 0.02) return false;
  const dir = computeViewRayDirection(view.yaw, view.pitch);
  for (let i = 0; i < blockers.length; i++) {
    const b = blockers[i];
    const hit = rayIntersectBox3(
      view.x,
      view.y,
      view.z,
      dir.x,
      dir.y,
      dir.z,
      {
        minX: b.minX,
        maxX: b.maxX,
        minY: b.minY ?? DEFAULT_BLOCKER_MIN_Y,
        maxY: b.maxY ?? DEFAULT_BLOCKER_MAX_Y,
        minZ: b.minZ,
        maxZ: b.maxZ,
      },
      limit,
      0
    );
    if (hit.hit && hit.t > 0.01 && hit.t < limit) {
      return true;
    }
  }
  return false;
}

export interface InteractionAimResult {
  /** Horizontal distance used for the existing proximity ranges. */
  distance: number;
  /** 3D angular distance in radians between view ray and vector to target point. */
  aimError: number;
  /** True when the target is in the forward half-space. */
  inFront: boolean;
}

/**
 * Measures the true 3D angle between the camera's view ray and a world-space point.
 * Polar-safe at ±89° pitch (no yaw singularity when looking straight down or up).
 */
export function computeInteractionAim(
  view: InteractionFocusView,
  target: Pick<InteractionFocusTarget, 'x' | 'y' | 'z'>
): InteractionAimResult {
  const vx = target.x - view.x;
  const vy = target.y - view.y;
  const vz = target.z - view.z;
  const horizDist = Math.hypot(vx, vz);
  const dist3d = Math.hypot(vx, vy, vz);

  if (dist3d < 1e-6) {
    return { distance: 0, aimError: 0, inFront: true };
  }

  const dir = computeViewRayDirection(view.yaw, view.pitch);
  const dot = Math.max(-1, Math.min(1, (vx * dir.x + vy * dir.y + vz * dir.z) / dist3d));
  const aimError = Math.acos(dot);

  return {
    distance: horizDist,
    aimError,
    inFront: dot > 0,
  };
}

function testTargetHit(
  view: InteractionFocusView,
  dir: { x: number; y: number; z: number },
  target: InteractionFocusTarget,
  defaultMaxAimAngle: number
): Omit<FocusedInteraction<InteractionFocusTarget>, 'target'> | null {
  const proximityDistance = Math.hypot(
    (target.distanceX ?? target.x) - view.x,
    (target.distanceZ ?? target.z) - view.z
  );
  if (proximityDistance > target.maxDistance + 1e-6) return null;

  // Exact 3D physical volume raycast when bounds are present
  if (target.orientedBounds || target.bounds) {
    const padding = target.hitboxPadding ?? getDefaultHitboxPadding(target.kind);
    // Allow ray length to cover eye-to-floor vertical drop when standing beside low pickups
    const maxRayDist = Math.hypot(target.maxDistance + 0.35, PLAYER_EYE_HEIGHT + 0.6);
    const rayHit = target.orientedBounds
      ? rayIntersectOrientedBox3(
          view.x,
          view.y,
          view.z,
          dir.x,
          dir.y,
          dir.z,
          target.orientedBounds,
          maxRayDist,
          padding
        )
      : rayIntersectBox3(
          view.x,
          view.y,
          view.z,
          dir.x,
          dir.y,
          dir.z,
          target.bounds!,
          maxRayDist,
          padding
        );
    if (!rayHit.hit) return null;
    const aim = computeInteractionAim(view, target);
    return {
      distance: proximityDistance,
      aimError: aim.aimError,
      rayDistance: rayHit.t,
      hitX: rayHit.hitX,
      hitY: rayHit.hitY,
      hitZ: rayHit.hitZ,
    };
  }

  // Fallback cone mode for legacy callers without 3D bounds
  const aim = computeInteractionAim(view, target);
  if (!aim.inFront) return null;
  const maxAimAngle = target.maxAimAngle ?? defaultMaxAimAngle;
  if (aim.aimError > maxAimAngle + 1e-6) return null;
  const dist3d = Math.hypot(target.x - view.x, target.y - view.y, target.z - view.z);
  return {
    distance: proximityDistance,
    aimError: aim.aimError,
    rayDistance: dist3d,
    hitX: target.x,
    hitY: target.y,
    hitZ: target.z,
  };
}

/**
 * Returns all eligible targets hit by the center-screen ray (or fallback cone when no
 * 3D bounds are provided), ordered by nearest physical ray hit first, then aim error.
 */
export function rankFocusedInteractions<T extends InteractionFocusTarget>(
  view: InteractionFocusView,
  targets: readonly T[],
  defaultMaxAimAngle = DEFAULT_INTERACTION_AIM_ANGLE
): FocusedInteraction<T>[] {
  const focused: FocusedInteraction<T>[] = [];
  const dir = computeViewRayDirection(view.yaw, view.pitch);

  for (const target of targets) {
    const match = testTargetHit(view, dir, target, defaultMaxAimAngle);
    if (!match) continue;
    focused.push({ target, ...match });
  }

  focused.sort((a, b) => {
    const aHasBox = Boolean(a.target.bounds || a.target.orientedBounds);
    const bHasBox = Boolean(b.target.bounds || b.target.orientedBounds);
    if (aHasBox && bHasBox) {
      return a.rayDistance - b.rayDistance || a.aimError - b.aimError;
    }
    return a.aimError - b.aimError || a.distance - b.distance;
  });
  return focused;
}

export function pickFocusedInteraction<T extends InteractionFocusTarget>(
  view: InteractionFocusView,
  targets: readonly T[],
  defaultMaxAimAngle = DEFAULT_INTERACTION_AIM_ANGLE
): T | null {
  return rankFocusedInteractions(view, targets, defaultMaxAimAngle)[0]?.target ?? null;
}

export function isInteractionTargetFocused(
  view: InteractionFocusView,
  target: InteractionFocusTarget,
  defaultMaxAimAngle = DEFAULT_INTERACTION_AIM_ANGLE
): boolean {
  const dir = computeViewRayDirection(view.yaw, view.pitch);
  return testTargetHit(view, dir, target, defaultMaxAimAngle) !== null;
}
