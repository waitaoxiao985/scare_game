/**
 * @module ghostEngine
 * Pure-function AI state machine & grid BFS pathfinder for the Onryo ghost (Dept 2 — Core Gameplay).
 * Handles corner peeks, flicker approaches, door-opening pursuit, wardrobe stalking, and line-of-sight.
 */
import {
  ALL_COLLIDERS,
  resolveCircleWallCollision,
  WALL_COLLIDERS,
  type Aabb2D,
  type FloorZoneId,
} from './floorLayout';
import {
  computeDoorGap,
  doorPlaneDepth,
  isDoorPassable,
  type DoorLeafGeometry,
} from './doorGeometry';

export type GhostBehaviorMode =
  | 'hidden'
  | 'corner_peek'
  | 'flicker_approach'
  | 'pursuing'
  | 'wardrobe_stalk'
  | 'retreating';

export interface GhostWardrobeTarget {
  id?: string;
  interactX: number;
  interactZ: number;
  insideX: number;
  insideZ: number;
}

export interface GhostNavDoor {
  id: string;
  x: number;
  z: number;
  orientation: 'horizontal' | 'vertical';
  /** Door assembly yaw (local +Z faces the corridor). */
  rotY?: number;
  /** Fully-open angle in radians (signed; positive swings into the room). */
  openAngle?: number;
  /** Physical leaf width. */
  leafWidth?: number;
  /** Clear width between jambs. */
  clearWidth?: number;
  /** Whether the ghost is allowed to open this door at all. */
  openable?: boolean;
}

export interface GhostNavFloor {
  gridCols?: number;
  gridRows?: number;
  grid: readonly string[];
  doors: readonly GhostNavDoor[];
}

export interface GhostCornerAnchor {
  id: string;
  label: string;
  zone: FloorZoneId;
  /** Concealed standing point behind the blind corner wall */
  hideX: number;
  hideZ: number;
  /** Exposed peeking point when leaning half-body/head out from the corner */
  peekX: number;
  peekZ: number;
  /** Direction the ghost faces while peeking (radians, 0 = +Z south) */
  faceYaw: number;
  /** Direction of head/shoulder lean (+1 or -1) so her pale face tilts out past the corner jamb */
  leanSign: 1 | -1;
}

export interface GhostRuntimeState {
  mode: GhostBehaviorMode;
  anchorId: string | null;
  x: number;
  z: number;
  yaw: number;
  /** 0 = hidden behind corner, 1 = fully leaning out / visible */
  peekAmount: number;
  /** 0..1 visibility alpha for ghost fade/flicker */
  opacity: number;
  /** Seconds remaining in current phase or cooldown before next manifestation */
  timerSec: number;
  /** Elapsed seconds inside current manifestation */
  elapsedInModeSec: number;
  /** Discrete flicker-step count for flicker_approach mode */
  approachStep: number;
  /** Lean tilt sign (+1 / -1) */
  leanSign: 1 | -1;
  /** Accumulated direct player gaze seconds during current encounter */
  staredAtSec: number;
  /** Total times the ghost manifested during this patrol */
  encounterCount: number;
  /** Whether the player's flashlight beam was illuminating the ghost on the prior tick */
  wasLitByBeam: boolean;
  /** Cooldown seconds before another sudden head-snap reaction can trigger */
  beamSnapCooldownSec: number;
  /** 0..1 decaying surge pulse driving violent snapped-neck lock-on & shroud shiver */
  beamSnapPulse: number;
  /** Continuous seconds the ghost has stayed inside the player's flashlight beam */
  beamLitAccumSec: number;
  /** Seconds spent sniffing directly outside the player's hiding wardrobe */
  wardrobeSniffSec: number;
  /** Accumulated seconds with !isHoldingBreath during wardrobe sniffing */
  unheldBreathSec: number;
  /** Cached wardrobe coordinates locked when entering wardrobe_stalk */
  stalkWardrobe: GhostWardrobeTarget | null;
  /** Optional wardrobe id locked when entering wardrobe_stalk */
  stalkWardrobeId?: string | null;
  /** Door the ghost is waiting outside while it opens. */
  waitingDoorId?: string | null;
  /** Seconds spent waiting at the current door. */
  doorWaitSec?: number;
  /** Door the ghost is holding open while crossing. */
  doorHoldId?: string | null;
  /** Seconds since the ghost cleared the door plane (for delayed release). */
  doorHoldReleaseSec?: number;
  /** Seconds spent stuck near a door before re-pathing. */
  doorStuckSec?: number;
}

export interface GhostStepInput {
  playerX: number;
  playerZ: number;
  playerYaw: number;
  playerPitch: number;
  flashlightOn: boolean;
  batteryPercent: number;
  corridorElapsedSec: number;
  dt: number;
  /** Optional dynamic floor colliders for multi-floor room topologies */
  wallColliders?: readonly Aabb2D[];
  allColliders?: readonly Aabb2D[];
  cornerAnchors?: readonly GhostCornerAnchor[];
  /** True when player is concealed inside a slatted wardrobe with flashlight off */
  isPlayerHidden?: boolean;
  /** Floor number (1..7); 4F+ enables escalated hunting manifestations */
  floorNumber?: number;
  /** True when player is sprinting (close-range sprinting provokes pursuit) */
  isPlayerSprinting?: boolean;
  /** True when player is actively holding breath inside a wardrobe */
  isHoldingBreath?: boolean;
  /** Active wardrobe target coordinates when player hides inside a wardrobe */
  targetWardrobe?: GhostWardrobeTarget | null;
  /** Optional active hiding wardrobe id (synced into stalkWardrobeId) */
  hidingWardrobeId?: string | null;
  /** Floor grid + doors for BFS pathfinding across corridors and opened doors */
  navFloor?: GhostNavFloor;
  /** Opened door IDs allowing the ghost to pathfind into rooms */
  openDoorIds?: ReadonlySet<string>;
  /** Closed-but-openable door IDs; BFS may plan through them, movement waits outside. */
  openableDoorIds?: ReadonlySet<string>;
  /** Doors that are locked/story-blocked and must never be planned through. */
  blockedDoorIds?: ReadonlySet<string>;
  /** Current leaf angles in radians, keyed by door id. */
  doorAngles?: Readonly<Record<string, number>>;
  /** Current doors that are geometrically passable for this ghost radius. */
  passableDoorIds?: ReadonlySet<string>;
  /** When true (e.g. during active walkie-talkie dialogue), freezes hidden spawn timer & prevents ambient manifestation */
  pauseAmbientSpawn?: boolean;
  /** Optional deterministic RNG for testing */
  rng?: () => number;
}

export interface GhostStepOutput {
  state: GhostRuntimeState;
  /** 0..1 direct gaze terror intensity (0 when hidden or occluded by walls) */
  gazeIntensity: number;
  /** 0..1 normalized flashlight cone illumination hitting the ghost */
  beamHitIntensity: number;
  /** Horizontal distance from player to ghost */
  distanceToPlayer: number;
  /** True on the exact tick a new manifestation begins (for whisper/rattle audio cue) */
  justManifested: boolean;
  /** True on the exact tick a flicker-step blink jumps closer */
  justFlickerStepped: boolean;
  /** True on the exact tick the flashlight beam first sweeps across the ghost -> head-snap reaction */
  justLitSnap: boolean;
  /** True on the exact tick a visible ghost instantaneously blink-vanishes into retreating */
  justBlinkVanished?: boolean;
  /** True on the exact tick a pursuing ghost catches the player outside a wardrobe (< 1.15m) */
  justCaughtPlayer?: boolean;
  /** True on the exact tick a stalking ghost breaches the wardrobe due to unheld breath (> 0.45s) */
  justBreachedWardrobe?: boolean;
  /** Door the ghost wants opened this tick (openable but not yet passable). */
  requestDoorOpenId?: string | null;
  /** Door the ghost is currently holding open so it can pass through. */
  ghostDoorHoldId?: string | null;
}

/**
 * Eight curated blind-corner peek & dark-corridor stalking anchors mapped to the expanded 1F layout.
 */
export const GHOST_CORNER_ANCHORS: readonly GhostCornerAnchor[] = [
  {
    id: 'corner-sw-junction',
    label: '西南拐角暗影',
    zone: 'main_corridor',
    hideX: -2.85,
    hideZ: -2.18,
    peekX: -2.18,
    peekZ: -2.18,
    faceYaw: Math.PI / 2 - 0.35,
    leanSign: 1,
  },
  {
    id: 'corner-east-junction',
    label: '东翼路口暗角',
    zone: 'main_corridor',
    hideX: 2.88,
    hideZ: -2.28,
    peekX: 2.18,
    peekZ: -2.28,
    faceYaw: -Math.PI / 2 + 0.35,
    leanSign: -1,
  },
  {
    id: 'corner-sw-turn',
    label: '102 户北折暗角',
    zone: 'west_wing',
    hideX: -7.15,
    hideZ: -3.25,
    peekX: -7.15,
    peekZ: -2.35,
    faceYaw: 0.35,
    leanSign: 1,
  },
  {
    id: 'corner-nw-junction',
    label: '西北支廊拐角',
    zone: 'main_corridor',
    hideX: -2.92,
    hideZ: -9.45,
    peekX: -2.18,
    peekZ: -9.45,
    faceYaw: Math.PI / 2 - 0.3,
    leanSign: 1,
  },
  {
    id: 'corner-nw-turn',
    label: '105 杂物折角',
    zone: 'nw_laundry_wing',
    hideX: -7.35,
    hideZ: -12.78,
    peekX: -7.35,
    peekZ: -11.78,
    faceYaw: 0.32,
    leanSign: 1,
  },
  {
    id: 'corner-ne-junction',
    label: '东北水表廊拐角',
    zone: 'main_corridor',
    hideX: 2.92,
    hideZ: -12.82,
    peekX: 2.18,
    peekZ: -12.82,
    faceYaw: -Math.PI / 2 + 0.3,
    leanSign: -1,
  },
  {
    id: 'corner-ne-turn',
    label: '106 户南折盲角',
    zone: 'ne_meter_wing',
    hideX: 7.42,
    hideZ: -11.62,
    peekX: 7.42,
    peekZ: -12.56,
    faceYaw: Math.PI - 0.32,
    leanSign: -1,
  },
  {
    id: 'corner-north-404',
    label: '404 门前长廊深处',
    zone: 'main_corridor',
    hideX: -1.75,
    hideZ: -17.85,
    peekX: -0.92,
    peekZ: -17.4,
    faceYaw: 0.18,
    leanSign: 1,
  },
];

export const GHOST_CONFIG = {
  initialCooldownMinSec: 20.0,
  initialCooldownMaxSec: 30.0,
  cooldownMinSec: 18.0,
  cooldownMaxSec: 32.0,
  peekDurationSec: 6.2,
  flickerDurationSec: 7.0,
  retreatDurationSec: 0.14,
  minSpawnDist: 3.1,
  maxSpawnDist: 12.8,
  closeSpookDist: 2.15,
  maxGazeDist: 12.5,
  /** Seconds of continuous direct staring before the ghost recoils behind cover */
  maxStareSec: 3.2,
  /** Seconds of continuous direct staring that escalates the ghost into active pursuit */
  starePursuitThresholdSec: 2.1,
  /** Close-range sprint distance (m) that provokes pursuit */
  sprintProvokeDist: 5.2,
  /** Pursuit phase max duration before giving up if player evades */
  pursuitDurationSec: 12.0,
  /** Pursuit movement speed (m/s) on 1F–3F */
  pursuitSpeedMps: 3.15,
  /** Pursuit movement speed (m/s) on 4F–7F */
  pursuitHighFloorSpeedMps: 3.55,
  /** Catch distance (m) outside wardrobe that triggers justCaughtPlayer */
  catchDist: 1.15,
  /** Speed (m/s) while stalking toward a hiding wardrobe */
  wardrobeStalkApproachSpeedMps: 3.35,
  /** Arrival tolerance (m) at wardrobe front interact point to begin sniffing */
  wardrobeStalkArriveDist: 0.45,
  /** Required seconds to survive outside-wardrobe sniffing before ghost retreats */
  wardrobeSniffDurationSec: 2.5,
  /** Maximum unheld-breath seconds tolerated during wardrobe sniffing before breach */
  wardrobeBreathFailSec: 0.45,
  /** Overall timeout for approaching an unreachable wardrobe before retreating */
  wardrobeStalkTimeoutSec: 14.0,
  /** Continuous flashlight beam hold seconds before escalating into pursuit (2F+) */
  beamPursuitHoldSec: 1.25,
  /** Collision radius used by pathing and movement. */
  collisionRadius: 0.39,
  /** Maximum distance at which the ghost asks the scene to open a door. */
  doorRequestDist: 2.35,
  /** Distance outside the door plane where the ghost waits for the leaf. */
  doorWaitDist: 1.35,
  /** Distance past the door plane before the ghost releases its hold. */
  doorReleaseDist: 0.55,
  /** Delay after clearing the door before checking whether to release the hold. */
  doorHoldReleaseDelaySec: 1.0,
  /** Door angle must be this close to fully open before crossing. */
  doorOpenAngleTolerance: 0.08,
  /** Extra clearance beyond twice the ghost radius. */
  doorGapClearance: 0.06,
  /** How far past the door plane the ghost steers before resuming direct pursuit. */
  doorClearCrossDist: 0.42,
  /** If a passable door still blocks movement for this long, give up and retreat. */
  doorStuckTimeoutSec: 1.5,
} as const;

export const GHOST_COLLISION_RADIUS = GHOST_CONFIG.collisionRadius;

/** Floor-tiered initial ghost manifestation safe-window cooldown (seconds). */
export function getInitialGhostCooldownForFloor(floorNumber: number): number {
  if (floorNumber <= 1) return 52;
  if (floorNumber <= 3) return 32;
  return 28;
}

export function createInitialGhostState(initialDelaySec?: number): GhostRuntimeState {
  return {
    mode: 'hidden',
    anchorId: null,
    x: 0,
    z: -16.8,
    yaw: 0,
    peekAmount: 0,
    opacity: 0,
    timerSec: initialDelaySec ?? getInitialGhostCooldownForFloor(1),
    elapsedInModeSec: 0,
    approachStep: 0,
    leanSign: 1,
    staredAtSec: 0,
    encounterCount: 0,
    wasLitByBeam: false,
    beamSnapCooldownSec: 0,
    beamSnapPulse: 0,
    beamLitAccumSec: 0,
    wardrobeSniffSec: 0,
    unheldBreathSec: 0,
    stalkWardrobe: null,
    stalkWardrobeId: null,
    waitingDoorId: null,
    doorWaitSec: 0,
    doorHoldId: null,
    doorHoldReleaseSec: 0,
    doorStuckSec: 0,
  };
}

/**
 * Slab-method 2D segment vs AABB intersection test.
 */
function segmentIntersectsAabb2D(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  box: Aabb2D
): boolean {
  const dx = x2 - x1;
  const dz = z2 - z1;
  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-8) {
    if (x1 < box.minX || x1 > box.maxX) return false;
  } else {
    const invDx = 1 / dx;
    let t1 = (box.minX - x1) * invDx;
    let t2 = (box.maxX - x1) * invDx;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  if (Math.abs(dz) < 1e-8) {
    if (z1 < box.minZ || z1 > box.maxZ) return false;
  } else {
    const invDz = 1 / dz;
    let t1 = (box.minZ - z1) * invDz;
    let t2 = (box.maxZ - z1) * invDz;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  return tMax >= 0 && tMin <= 1;
}

/**
 * Checks whether a clear horizontal line of sight exists between two points without hitting solid walls.
 */
export function hasLineOfSight2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  wallColliders: readonly Aabb2D[] = WALL_COLLIDERS,
  radius = 0
): boolean {
  if (radius <= 1e-6) {
    for (let i = 0; i < wallColliders.length; i++) {
      if (segmentIntersectsAabb2D(ax, az, bx, bz, wallColliders[i])) {
        return false;
      }
    }
    return true;
  }

  // Inflate each wall by the ghost radius so a wide body cannot "see" through
  // a gap that is narrower than itself.
  for (let i = 0; i < wallColliders.length; i++) {
    const box = wallColliders[i];
    const inflated: Aabb2D = {
      id: box.id,
      minX: box.minX - radius,
      maxX: box.maxX + radius,
      minZ: box.minZ - radius,
      maxZ: box.maxZ + radius,
    };
    if (segmentIntersectsAabb2D(ax, az, bx, bz, inflated)) {
      return false;
    }
  }
  return true;
}

/**
 * Evaluates normalized [0..1] direct gaze terror intensity when the player looks at the visible ghost.
 * Returns 0 if hidden, behind a wall, behind the player, or too far away.
 */
export function computeGhostGazeIntensity(
  playerX: number,
  playerZ: number,
  playerYaw: number,
  ghostX: number,
  ghostZ: number,
  ghostOpacity: number,
  flashlightEffectiveOn: boolean,
  wallColliders: readonly Aabb2D[] = WALL_COLLIDERS
): { gazeIntensity: number; distance: number; alignedDot: number; hasLos: boolean } {
  const toX = ghostX - playerX;
  const toZ = ghostZ - playerZ;
  const distance = Math.hypot(toX, toZ);

  if (ghostOpacity < 0.14 || distance < 0.1 || distance > GHOST_CONFIG.maxGazeDist) {
    return { gazeIntensity: 0, distance, alignedDot: -1, hasLos: false };
  }

  // At yaw = 0, camera forward is (0, -1)
  const fwdX = -Math.sin(playerYaw);
  const fwdZ = -Math.cos(playerYaw);
  const alignedDot = (fwdX * toX + fwdZ * toZ) / distance;

  // Outside ~46 deg half-FOV cone
  if (alignedDot < 0.68) {
    return { gazeIntensity: 0, distance, alignedDot, hasLos: false };
  }

  const hasLos = hasLineOfSight2D(playerX, playerZ, ghostX, ghostZ, wallColliders);
  if (!hasLos) {
    return { gazeIntensity: 0, distance, alignedDot, hasLos: false };
  }

  // Smooth central-cone focus [0..1] (strongest within center ~20 deg)
  const angleFocus = Math.max(0, Math.min(1, (alignedDot - 0.68) / 0.28));
  // Distance pressure: very intense at <= 5.5m, still palpable at 10m
  const distFactor = Math.max(0, Math.min(1, 1 - (distance - 2.0) / 10.5));
  // Flashlight beam reveals her pale visage starkly; darkness still chills at close range
  const visibilityMult = flashlightEffectiveOn ? 1.0 : distance < 5.5 ? 0.84 : 0.48;

  const raw = angleFocus * (0.42 + distFactor * 0.72) * Math.min(1, ghostOpacity * 1.15) * visibilityMult;
  return {
    gazeIntensity: Number(Math.max(0, Math.min(1, raw)).toFixed(4)),
    distance: Number(distance.toFixed(3)),
    alignedDot: Number(alignedDot.toFixed(4)),
    hasLos: true,
  };
}

/**
 * Evaluates normalized [0..1] flashlight cone illumination hitting the visible ghost.
 * Returns 0 when flashlight is off/depleted, ghost is hidden, outside beam cone/range, or behind a wall.
 */
export function computeFlashlightBeamHit(
  playerX: number,
  playerZ: number,
  playerYaw: number,
  ghostX: number,
  ghostZ: number,
  ghostOpacity: number,
  flashlightEffectiveOn: boolean,
  wallColliders: readonly Aabb2D[] = WALL_COLLIDERS
): { beamHitIntensity: number; inBeam: boolean } {
  if (!flashlightEffectiveOn || ghostOpacity < 0.16) {
    return { beamHitIntensity: 0, inBeam: false };
  }

  const toX = ghostX - playerX;
  const toZ = ghostZ - playerZ;
  const distance = Math.hypot(toX, toZ);
  if (distance < 0.12 || distance > 15.5) {
    return { beamHitIntensity: 0, inBeam: false };
  }

  const fwdX = -Math.sin(playerYaw);
  const fwdZ = -Math.cos(playerYaw);
  const dot = (fwdX * toX + fwdZ * toZ) / distance;
  // Matches SpotLight cone (~32° half-angle => cos ~0.848)
  if (dot < 0.84) {
    return { beamHitIntensity: 0, inBeam: false };
  }

  if (!hasLineOfSight2D(playerX, playerZ, ghostX, ghostZ, wallColliders)) {
    return { beamHitIntensity: 0, inBeam: false };
  }

  const coneFocus = Math.max(0, Math.min(1, (dot - 0.84) / 0.14));
  const rangeFalloff = Math.max(0, Math.min(1, 1 - (distance - 1.5) / 14.0));
  const intensity = Math.max(
    0,
    Math.min(1, coneFocus * (0.35 + rangeFalloff * 0.65) * Math.min(1, ghostOpacity * 1.15))
  );
  return {
    beamHitIntensity: Number(intensity.toFixed(4)),
    inBeam: intensity >= 0.34,
  };
}

/**
 * Selects the best blind-corner peek anchor ahead of the player within [minSpawnDist, maxSpawnDist].
 */
export function pickCornerPeekAnchor(
  playerX: number,
  playerZ: number,
  playerYaw: number,
  lastAnchorId: string | null,
  rng: () => number = Math.random,
  anchors: readonly GhostCornerAnchor[] = GHOST_CORNER_ANCHORS,
  wallColliders: readonly Aabb2D[] = WALL_COLLIDERS
): GhostCornerAnchor | null {
  const fwdX = -Math.sin(playerYaw);
  const fwdZ = -Math.cos(playerYaw);

  const scored: { anchor: GhostCornerAnchor; score: number }[] = [];
  for (const anchor of anchors) {
    const dx = anchor.peekX - playerX;
    const dz = anchor.peekZ - playerZ;
    const dist = Math.hypot(dx, dz);
    if (dist < GHOST_CONFIG.minSpawnDist || dist > GHOST_CONFIG.maxSpawnDist) continue;
    const dot = (fwdX * dx + fwdZ * dz) / dist;
    // Prefer corners generally in front of or diagonally ahead of the player
    if (dot < -0.1) continue;
    if (!hasLineOfSight2D(playerX, playerZ, anchor.peekX, anchor.peekZ, wallColliders)) continue;
    const repeatPenalty = anchor.id === lastAnchorId ? 0.5 : 1.0;
    const idealDistScore = 1 - Math.abs(dist - 6.2) / 8.0;
    scored.push({ anchor, score: Math.max(0.1, (dot + 0.55) * (0.6 + idealDistScore) * repeatPenalty) });
  }

  if (scored.length === 0) return null;
  scored.sort((a, b) => b.score - a.score);
  const topPool = scored.slice(0, Math.min(3, scored.length));
  const pickIdx = Math.floor(Math.max(0, Math.min(0.99999, rng())) * topPool.length);
  return topPool[pickIdx].anchor;
}

/**
 * Finds a clear point down the corridor ahead of the player for flicker-step approach spawning.
 */
function findFlickerCorridorSpawn(
  playerX: number,
  playerZ: number,
  playerYaw: number,
  wallColliders: readonly Aabb2D[] = WALL_COLLIDERS,
  allColliders: readonly Aabb2D[] = ALL_COLLIDERS
): { x: number; z: number } | null {
  const fwdX = -Math.sin(playerYaw);
  const fwdZ = -Math.cos(playerYaw);
  const distances = [7.8, 6.4, 5.2, 4.4];

  for (const d of distances) {
    const cx = playerX + fwdX * d;
    const cz = playerZ + fwdZ * d;
    // Ensure clear sightline & not inside any collider
    let blocked = false;
    for (let i = 0; i < allColliders.length; i++) {
      const box = allColliders[i];
      if (cx >= box.minX - 0.35 && cx <= box.maxX + 0.35 && cz >= box.minZ - 0.35 && cz <= box.maxZ + 0.35) {
        blocked = true;
        break;
      }
    }
    if (!blocked && hasLineOfSight2D(playerX, playerZ, cx, cz, wallColliders)) {
      return { x: cx, z: cz };
    }
  }
  return null;
}

/**
 * Forces the pale ghost to manifest directly ahead of the player (for debug/test hooks or peak scares).
 */
export function createForcedAheadGhostState(
  playerX: number,
  playerZ: number,
  playerYaw: number,
  wallColliders: readonly Aabb2D[] = WALL_COLLIDERS,
  allColliders: readonly Aabb2D[] = ALL_COLLIDERS
): GhostRuntimeState {
  const fwdX = -Math.sin(playerYaw);
  const fwdZ = -Math.cos(playerYaw);
  const rightX = Math.cos(playerYaw);
  const rightZ = -Math.sin(playerYaw);

  // Prefer dramatic 3.15m framing slightly offset so the pale shroud & contorted head read cleanly
  const candidateDists = [3.15, 3.8, 2.7];
  let spawn: { x: number; z: number } | null = null;
  for (const dist of candidateDists) {
    const cx = playerX + fwdX * dist + rightX * 0.14;
    const cz = playerZ + fwdZ * dist + rightZ * 0.14;
    const safe = resolveCircleWallCollision(cx, cz, 0, 0, 0.34, allColliders);
    if (!safe.collided && hasLineOfSight2D(playerX, playerZ, cx, cz, wallColliders)) {
      spawn = { x: cx, z: cz };
      break;
    }
  }
  if (!spawn) {
    spawn = findFlickerCorridorSpawn(playerX, playerZ, playerYaw, wallColliders, allColliders) ?? {
      x: playerX + fwdX * 3.15,
      z: playerZ + fwdZ * 3.15,
    };
  }
  const faceYaw = Math.atan2(playerX - spawn.x, playerZ - spawn.z);
  return {
    mode: 'flicker_approach',
    anchorId: null,
    x: spawn.x,
    z: spawn.z,
    yaw: faceYaw,
    peekAmount: 1,
    opacity: 0.98,
    timerSec: 18,
    elapsedInModeSec: 0,
    approachStep: 0,
    leanSign: 1,
    staredAtSec: 0,
    encounterCount: 1,
    wasLitByBeam: false,
    beamSnapCooldownSec: 0,
    beamSnapPulse: 0.92,
    beamLitAccumSec: 0,
    wardrobeSniffSec: 0,
    unheldBreathSec: 0,
    stalkWardrobe: null,
    stalkWardrobeId: null,
  };
}

// ================= GRID BFS PATHFINDING (PURSUING & WARDROBE STALK) =================

const NAV_CELL_SIZE = 3.2;

function isNavWalkable(ch: string | undefined): boolean {
  return Boolean(ch && ch !== '#' && ch !== ' ' && ch !== 'V');
}

function isNavRoom(ch: string | undefined): boolean {
  return Boolean(ch && ch >= 'A' && ch <= 'Z' && ch !== 'S' && ch !== 'X' && ch !== 'V');
}

function navEdgeKey(c1: number, r1: number, c2: number, r2: number): string {
  return c1 < c2 || (c1 === c2 && r1 < r2)
    ? `${c1},${r1}|${c2},${r2}`
    : `${c2},${r2}|${c1},${r1}`;
}

function navCellToWorld(col: number, row: number, cols: number, rows: number): { x: number; z: number } {
  return {
    x: Number(((col - (cols - 1) / 2) * NAV_CELL_SIZE).toFixed(3)),
    z: Number(((row - (rows - 1) / 2) * NAV_CELL_SIZE).toFixed(3)),
  };
}

function navWorldToCell(x: number, z: number, cols: number, rows: number): { col: number; row: number } {
  const col = Math.round(x / NAV_CELL_SIZE + (cols - 1) / 2);
  const row = Math.round(z / NAV_CELL_SIZE + (rows - 1) / 2);
  return {
    col: Math.max(0, Math.min(cols - 1, col)),
    row: Math.max(0, Math.min(rows - 1, row)),
  };
}

/**
 * Pure 2D grid BFS pathfinder across corridors and room doors.
 *
 * Door model:
 * - open: in `openDoorIds` and geometrically passable;
 * - openable: in `openableDoorIds` (closed but the ghost may request it);
 * - blocked: everything else. Locked/story doors are excluded by the caller.
 *
 * BFS deliberately plans through both open and openable doors. The movement
 * layer is what stops the ghost outside a closed door and asks the scene to
 * open it; if BFS treated closed doors as walls the ghost could never reach
 * the request point.
 */
export function findGhostGridPath(
  startX: number,
  startZ: number,
  targetX: number,
  targetZ: number,
  navFloor: GhostNavFloor,
  openDoorIds?: ReadonlySet<string>,
  openableDoorIds?: ReadonlySet<string>,
  doorAngles?: Readonly<Record<string, number>>,
  blockedDoorIds?: ReadonlySet<string>
): {
  waypoints: {
    x: number;
    z: number;
    doorId?: string;
    doorPassable?: boolean;
    doorExitSign?: 1 | -1;
  }[];
  reachedTarget: boolean;
} {
  const rows = navFloor.gridRows ?? navFloor.grid.length;
  const cols = navFloor.gridCols ?? (rows > 0 ? navFloor.grid[0].length : 0);
  if (rows === 0 || cols === 0) {
    return { waypoints: [{ x: targetX, z: targetZ }], reachedTarget: true };
  }

  const start = navWorldToCell(startX, startZ, cols, rows);
  const goal = navWorldToCell(targetX, targetZ, cols, rows);

  if (start.col === goal.col && start.row === goal.row) {
    return { waypoints: [{ x: targetX, z: targetZ }], reachedTarget: true };
  }

  const doorByEdge = new Map<string, GhostNavDoor>();
  const doorState = (door: GhostNavDoor): 'open' | 'openable' | 'blocked' => {
    if (blockedDoorIds?.has(door.id)) return 'blocked';
    if (openDoorIds?.has(door.id)) return 'open';
    if (openableDoorIds?.has(door.id) && door.openable !== false) return 'openable';
    return 'blocked';
  };
  for (let i = 0; i < navFloor.doors.length; i++) {
    const d = navFloor.doors[i];
    if (d.orientation === 'horizontal') {
      const a = navWorldToCell(d.x, d.z - NAV_CELL_SIZE * 0.5, cols, rows);
      const b = navWorldToCell(d.x, d.z + NAV_CELL_SIZE * 0.5, cols, rows);
      doorByEdge.set(navEdgeKey(a.col, a.row, b.col, b.row), d);
    } else {
      const a = navWorldToCell(d.x - NAV_CELL_SIZE * 0.5, d.z, cols, rows);
      const b = navWorldToCell(d.x + NAV_CELL_SIZE * 0.5, d.z, cols, rows);
      doorByEdge.set(navEdgeKey(a.col, a.row, b.col, b.row), d);
    }
  }

  const startKey = `${start.col},${start.row}`;
  const goalKey = `${goal.col},${goal.row}`;
  const parent = new Map<string, string | null>([[startKey, null]]);
  const queue: [number, number][] = [[start.col, start.row]];
  const dirs: readonly [number, number][] = [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ];

  let found = false;
  let closestKey = startKey;
  let closestDistSq = (start.col - goal.col) ** 2 + (start.row - goal.row) ** 2;

  for (let head = 0; head < queue.length; head++) {
    const [c, r] = queue[head];
    const currKey = `${c},${r}`;
    if (currKey === goalKey) {
      found = true;
      closestKey = goalKey;
      break;
    }

    const ch1 = navFloor.grid[r]?.[c];
    const room1 = isNavRoom(ch1) ? ch1 : null;

    for (let dIdx = 0; dIdx < dirs.length; dIdx++) {
      const nc = c + dirs[dIdx][0];
      const nr = r + dirs[dIdx][1];
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
      const nextKey = `${nc},${nr}`;
      if (parent.has(nextKey)) continue;

      const ch2 = navFloor.grid[nr]?.[nc];
      if (!isNavWalkable(ch2)) continue;

      const room2 = isNavRoom(ch2) ? ch2 : null;
      if (room1 !== room2) {
        const door = doorByEdge.get(navEdgeKey(c, r, nc, nr));
        if (!door || doorState(door) === 'blocked') continue;
      }

      parent.set(nextKey, currKey);
      const dSq = (nc - goal.col) ** 2 + (nr - goal.row) ** 2;
      if (dSq < closestDistSq) {
        closestDistSq = dSq;
        closestKey = nextKey;
      }
      queue.push([nc, nr]);
    }
  }

  const cellChain: { col: number; row: number }[] = [];
  let cursor: string | null | undefined = found ? goalKey : closestKey;
  while (cursor) {
    const [cs, rs] = cursor.split(',');
    cellChain.push({ col: Number(cs), row: Number(rs) });
    cursor = parent.get(cursor);
  }
  cellChain.reverse();

  const waypoints: {
    x: number;
    z: number;
    doorId?: string;
    doorPassable?: boolean;
    doorExitSign?: 1 | -1;
  }[] = [];
  for (let i = 1; i < cellChain.length; i++) {
    const prevCell = cellChain[i - 1];
    const nextCell = cellChain[i];
    const door = doorByEdge.get(navEdgeKey(prevCell.col, prevCell.row, nextCell.col, nextCell.row));
    if (door) {
      const angle = doorAngles?.[door.id] ?? 0;
      const leafWidth = door.leafWidth ?? 1.02;
      const clearWidth = door.clearWidth ?? 1.02;
      const geometry: DoorLeafGeometry = {
        id: door.id,
        x: door.x,
        z: door.z,
        rotY: door.rotY ?? (door.orientation === 'horizontal' ? 0 : Math.PI / 2),
        openAngle: door.openAngle ?? 1.68,
        leafWidth,
        clearWidth,
        hingeLocalX: -clearWidth / 2,
        leafDir: 1,
      };
      const gap = computeDoorGap(geometry, angle);
      const nextWorld = navCellToWorld(nextCell.col, nextCell.row, cols, rows);
      const exitDepth = doorPlaneDepth(geometry, nextWorld.x, nextWorld.z);
      // Always steer through the real free-gap centre, never door.x/z: those are
      // only correct for a 90° outward-swinging leaf.
      waypoints.push({
        x: gap.centerX,
        z: gap.centerZ,
        doorId: door.id,
        doorPassable: doorState(door) === 'open',
        doorExitSign: exitDepth >= 0 ? 1 : -1,
      });
    }
    if (i < cellChain.length - 1 || !found) {
      waypoints.push(navCellToWorld(nextCell.col, nextCell.row, cols, rows));
    }
  }
  if (found) {
    waypoints.push({ x: targetX, z: targetZ });
  }
  if (waypoints.length === 0) {
    const fallback = navCellToWorld(start.col, start.row, cols, rows);
    waypoints.push(found ? { x: targetX, z: targetZ } : fallback);
  }

  return { waypoints, reachedTarget: found };
}

interface GhostNavContext {
  navFloor?: GhostNavFloor;
  openDoorIds?: ReadonlySet<string>;
  openableDoorIds?: ReadonlySet<string>;
  blockedDoorIds?: ReadonlySet<string>;
  doorAngles?: Readonly<Record<string, number>>;
  passableDoorIds?: ReadonlySet<string>;
}

interface GhostMoveResult {
  x: number;
  z: number;
  yaw: number;
  moved: boolean;
  waitingDoorId: string | null;
  requestDoorOpenId: string | null;
  holdDoorId: string | null;
  passableDoorAhead: boolean;
}

interface GhostUpcomingDoor {
  door: GhostNavDoor;
  geometry: DoorLeafGeometry;
  angle: number;
  gap: ReturnType<typeof computeDoorGap>;
  exitSign: 1 | -1;
  depth: number;
}

function navDoorGeometry(door: GhostNavDoor): DoorLeafGeometry {
  const leafWidth = door.leafWidth ?? 1.02;
  const clearWidth = door.clearWidth ?? leafWidth;
  return {
    id: door.id,
    x: door.x,
    z: door.z,
    rotY: door.rotY ?? (door.orientation === 'horizontal' ? 0 : Math.PI / 2),
    openAngle: door.openAngle ?? 1.68,
    leafWidth,
    clearWidth,
    hingeLocalX: -clearWidth / 2,
    planeLocalZ: 0,
    leafDir: 1,
    thickness: 0.07,
  };
}

function isNavDoorPassable(door: GhostNavDoor, context: GhostNavContext): boolean {
  if (context.passableDoorIds) return context.passableDoorIds.has(door.id);
  const angle = context.doorAngles?.[door.id] ?? 0;
  if (context.doorAngles) {
    return isDoorPassable(
      navDoorGeometry(door),
      angle,
      GHOST_COLLISION_RADIUS,
      GHOST_CONFIG.doorGapClearance,
      GHOST_CONFIG.doorOpenAngleTolerance
    );
  }
  return context.openDoorIds?.has(door.id) ?? false;
}

function findUpcomingDoor(
  waypoints: readonly {
    x: number;
    z: number;
    doorId?: string;
    doorExitSign?: 1 | -1;
  }[],
  doors: readonly GhostNavDoor[],
  x: number,
  z: number,
  context: GhostNavContext
): GhostUpcomingDoor | null {
  const doorById = new Map(doors.map((door) => [door.id, door]));
  for (let i = 0; i < waypoints.length; i++) {
    const wp = waypoints[i];
    if (!wp.doorId) continue;
    const door = doorById.get(wp.doorId);
    if (!door) continue;
    const geometry = navDoorGeometry(door);
    const depth = doorPlaneDepth(geometry, x, z);
    const exitSign = wp.doorExitSign ?? 1;
    const crossed = exitSign > 0 ? depth > 0.02 : depth < -0.02;
    if (crossed) continue;
    const angle = context.doorAngles?.[door.id] ?? 0;
    return { door, geometry, angle, gap: computeDoorGap(geometry, angle), exitSign, depth };
  }
  return null;
}

function nextPathWaypoint(
  waypoints: readonly { x: number; z: number; doorId?: string; doorExitSign?: 1 | -1 }[],
  x: number,
  z: number
): { x: number; z: number } | null {
  for (let i = 0; i < waypoints.length; i++) {
    const wp = waypoints[i];
    // Door waypoints are handled by findUpcomingDoor(). Once we are past them,
    // steering back toward the doorway would make the ghost oscillate in place.
    if (wp.doorId) continue;
    if (Math.hypot(wp.x - x, wp.z - z) > 0.04) return wp;
  }
  return null;
}

function moveGhostTowardTarget(
  x: number,
  z: number,
  targetX: number,
  targetZ: number,
  speedMps: number,
  dt: number,
  allColliders: readonly Aabb2D[],
  context: GhostNavContext = {}
): GhostMoveResult {
  const maxStep = speedMps * dt;
  const directDx = targetX - x;
  const directDz = targetZ - z;
  const directDist = Math.hypot(directDx, directDz);
  if (directDist < 1e-4) {
    return {
      x,
      z,
      yaw: 0,
      moved: false,
      waitingDoorId: null,
      requestDoorOpenId: null,
      holdDoorId: null,
      passableDoorAhead: false,
    };
  }

  const path = context.navFloor
    ? findGhostGridPath(
        x,
        z,
        targetX,
        targetZ,
        context.navFloor,
        context.openDoorIds,
        context.openableDoorIds,
        context.doorAngles,
        context.blockedDoorIds
      )
    : null;
  const upcoming = path
    ? findUpcomingDoor(path.waypoints, context.navFloor?.doors ?? [], x, z, context)
    : null;
  const hasDirectClear = hasLineOfSight2D(
    x,
    z,
    targetX,
    targetZ,
    allColliders,
    GHOST_COLLISION_RADIUS
  );

  let steerX = targetX;
  let steerZ = targetZ;
  let waitingDoorId: string | null = null;
  let requestDoorOpenId: string | null = null;
  let holdDoorId: string | null = null;
  let passableDoorAhead = false;

  if (upcoming) {
    const { door, geometry, angle, gap, exitSign, depth } = upcoming;
    const passable = isNavDoorPassable(door, context);
    passableDoorAhead = passable;
    const gapDist = Math.hypot(gap.centerX - x, gap.centerZ - z);
    const nearDoor = gapDist <= GHOST_CONFIG.doorRequestDist;
    const logicalOpen = context.openDoorIds?.has(door.id) ?? false;
    const openable =
      door.openable !== false && (context.openableDoorIds?.has(door.id) ?? false);

    if (!passable) {
      if (nearDoor) {
        waitingDoorId = door.id;
        requestDoorOpenId = openable && !logicalOpen ? door.id : null;
        if (openable || logicalOpen) holdDoorId = door.id;
        const side = depth >= 0 ? 1 : -1;
        const waitX = gap.centerX + gap.normalX * side * GHOST_CONFIG.doorWaitDist;
        const waitZ = gap.centerZ + gap.normalZ * side * GHOST_CONFIG.doorWaitDist;
        const waitClear = hasLineOfSight2D(
          x,
          z,
          waitX,
          waitZ,
          allColliders,
          GHOST_COLLISION_RADIUS
        );
        if (waitClear) {
          steerX = waitX;
          steerZ = waitZ;
        } else if (path) {
          const wp = nextPathWaypoint(path.waypoints, x, z);
          if (wp) {
            steerX = wp.x;
            steerZ = wp.z;
          }
        }
        if (Math.hypot(steerX - x, steerZ - z) <= 0.06) {
          return {
            x,
            z,
            yaw: Math.atan2(gap.centerX - x, gap.centerZ - z),
            moved: false,
            waitingDoorId,
            requestDoorOpenId,
            holdDoorId,
            passableDoorAhead,
          };
        }
      } else if (!hasDirectClear && path) {
        const wp = nextPathWaypoint(path.waypoints, x, z);
        if (wp) {
          steerX = wp.x;
          steerZ = wp.z;
        }
      }
    } else {
      if (nearDoor) holdDoorId = door.id;
      const crossed = exitSign > 0 ? depth > 0.02 : depth < -0.02;
      if (nearDoor && !crossed) {
        if (gapDist > 0.1) {
          steerX = gap.centerX;
          steerZ = gap.centerZ;
        } else {
          steerX = gap.centerX + gap.normalX * exitSign * GHOST_CONFIG.doorClearCrossDist;
          steerZ = gap.centerZ + gap.normalZ * exitSign * GHOST_CONFIG.doorClearCrossDist;
        }
      } else if (!hasDirectClear && path) {
        const wp = nextPathWaypoint(path.waypoints, x, z);
        if (wp) {
          steerX = wp.x;
          steerZ = wp.z;
        }
      }
    }
  } else if (!hasDirectClear && path) {
    const wp = nextPathWaypoint(path.waypoints, x, z);
    if (wp) {
      steerX = wp.x;
      steerZ = wp.z;
    }
  }

  const dx = steerX - x;
  const dz = steerZ - z;
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-4) {
    return {
      x,
      z,
      yaw: Math.atan2(directDx, directDz),
      moved: false,
      waitingDoorId,
      requestDoorOpenId,
      holdDoorId,
      passableDoorAhead,
    };
  }

  const step = Math.min(maxStep, dist);
  const moveX = (dx / dist) * step;
  const moveZ = (dz / dist) * step;
  const resolved = resolveCircleWallCollision(
    x,
    z,
    moveX,
    moveZ,
    GHOST_COLLISION_RADIUS,
    allColliders
  );
  const actualDist = Math.hypot(resolved.x - x, resolved.z - z);

  // If direct movement snagged on a corner while navFloor is available, retry along grid path.
  // Never retry through a doorway that is not passable yet; the wait point is deliberate.
  if (
    !upcoming &&
    hasDirectClear &&
    path &&
    actualDist < step * 0.25 &&
    directDist > 0.5
  ) {
    const wp = nextPathWaypoint(path.waypoints, x, z);
    if (wp) {
      const wdx = wp.x - x;
      const wdz = wp.z - z;
      const wdist = Math.hypot(wdx, wdz);
      const wstep = Math.min(maxStep, wdist);
      const retry = resolveCircleWallCollision(
        x,
        z,
        (wdx / wdist) * wstep,
        (wdz / wdist) * wstep,
        GHOST_COLLISION_RADIUS,
        allColliders
      );
      return {
        x: Number(retry.x.toFixed(3)),
        z: Number(retry.z.toFixed(3)),
        yaw: Math.atan2(wdx, wdz),
        moved: Math.hypot(retry.x - x, retry.z - z) > 1e-4,
        waitingDoorId,
        requestDoorOpenId,
        holdDoorId,
        passableDoorAhead,
      };
    }
  }

  return {
    x: Number(resolved.x.toFixed(3)),
    z: Number(resolved.z.toFixed(3)),
    yaw: Math.atan2(dx, dz),
    moved: actualDist > 1e-4,
    waitingDoorId,
    requestDoorOpenId,
    holdDoorId,
    passableDoorAhead,
  };
}

function clearGhostDoorState(next: GhostRuntimeState): void {
  next.waitingDoorId = null;
  next.doorWaitSec = 0;
  next.doorHoldId = null;
  next.doorHoldReleaseSec = 0;
  next.doorStuckSec = 0;
}

function advanceGhostDoorHold(
  next: GhostRuntimeState,
  dt: number,
  context: GhostNavContext
): void {
  if (!next.doorHoldId) {
    next.doorHoldReleaseSec = 0;
    return;
  }
  const door = context.navFloor?.doors.find((entry) => entry.id === next.doorHoldId);
  if (!door) {
    next.doorHoldId = null;
    next.doorHoldReleaseSec = 0;
    return;
  }
  const depth = doorPlaneDepth(navDoorGeometry(door), next.x, next.z);
  const cleared =
    next.waitingDoorId !== door.id &&
    Math.abs(depth) >=
      Math.max(GHOST_CONFIG.doorReleaseDist, GHOST_COLLISION_RADIUS + 0.15);
  if (!cleared) {
    next.doorHoldReleaseSec = 0;
    return;
  }
  next.doorHoldReleaseSec = Number(((next.doorHoldReleaseSec ?? 0) + dt).toFixed(4));
  if (next.doorHoldReleaseSec >= GHOST_CONFIG.doorHoldReleaseDelaySec) {
    next.doorHoldId = null;
    next.doorHoldReleaseSec = 0;
  }
}

function applyGhostDoorMoveState(
  next: GhostRuntimeState,
  move: GhostMoveResult,
  dt: number,
  context: GhostNavContext
): boolean {
  next.waitingDoorId = move.waitingDoorId;
  next.doorWaitSec = move.waitingDoorId
    ? Number(((next.doorWaitSec ?? 0) + dt).toFixed(4))
    : 0;

  if (move.holdDoorId && move.holdDoorId !== next.doorHoldId) {
    next.doorHoldId = move.holdDoorId;
    next.doorHoldReleaseSec = 0;
  }

  if (move.moved || move.waitingDoorId) {
    next.doorStuckSec = 0;
  } else if (move.passableDoorAhead) {
    next.doorStuckSec = Number(((next.doorStuckSec ?? 0) + dt).toFixed(4));
  } else {
    next.doorStuckSec = 0;
  }

  advanceGhostDoorHold(next, dt, context);

  if ((next.doorStuckSec ?? 0) >= GHOST_CONFIG.doorStuckTimeoutSec) {
    clearGhostDoorState(next);
    return false;
  }
  return true;
}

function enterPursuingState(
  next: GhostRuntimeState,
  targetX: number,
  targetZ: number,
  floorNumber: number
): void {
  next.mode = 'pursuing';
  next.anchorId = null;
  next.peekAmount = 1;
  next.opacity = 0.98;
  next.timerSec =
    floorNumber >= 4
      ? GHOST_CONFIG.pursuitDurationSec + 2.5
      : GHOST_CONFIG.pursuitDurationSec;
  next.elapsedInModeSec = 0;
  next.beamLitAccumSec = 0;
  next.wardrobeSniffSec = 0;
  next.unheldBreathSec = 0;
  next.stalkWardrobe = null;
  next.stalkWardrobeId = null;
  clearGhostDoorState(next);
  next.yaw = Math.atan2(targetX - next.x, targetZ - next.z);
}

function enterRetreatingState(next: GhostRuntimeState, keepAnchor = false): void {
  next.mode = 'retreating';
  if (!keepAnchor) next.anchorId = null;
  next.opacity = 0;
  next.peekAmount = 0;
  next.timerSec = GHOST_CONFIG.retreatDurationSec;
  next.elapsedInModeSec = 0;
  next.beamLitAccumSec = 0;
  next.wardrobeSniffSec = 0;
  next.unheldBreathSec = 0;
  next.stalkWardrobe = null;
  next.stalkWardrobeId = null;
  clearGhostDoorState(next);
}

/**
 * Advances the 3D female ghost state machine
 * (hidden -> corner_peek / flicker_approach / pursuing -> wardrobe_stalk -> retreating)
 * and computes live direct-gaze terror intensity.
 */
export function stepGhostBehavior(
  prev: GhostRuntimeState,
  input: GhostStepInput
): GhostStepOutput {
  const dt = Math.max(0.001, Math.min(0.25, input.dt));
  const rng = input.rng ?? Math.random;
  const wallColliders = input.wallColliders ?? WALL_COLLIDERS;
  const allColliders = input.allColliders ?? ALL_COLLIDERS;
  const cornerAnchors = input.cornerAnchors ?? GHOST_CORNER_ANCHORS;
  const isPlayerHidden = Boolean(input.isPlayerHidden);
  const floorNumber = input.floorNumber ?? 1;
  const allowPursuitEscalation = floorNumber >= 2;
  const isPlayerSprinting = Boolean(input.isPlayerSprinting);
  const isHoldingBreath = Boolean(input.isHoldingBreath);
  const flashEffectiveOn = input.flashlightOn && input.batteryPercent > 0;
  const wasVisibleBeforeStep =
    prev.mode !== 'hidden' && prev.mode !== 'retreating' && prev.opacity > 0;
  let justManifested = false;
  let justFlickerStepped = false;
  let justCaughtPlayer = false;
  let justBreachedWardrobe = false;
  let requestDoorOpenId: string | null = null;
  const doorContext: GhostNavContext = {
    navFloor: input.navFloor,
    openDoorIds: input.openDoorIds,
    openableDoorIds: input.openableDoorIds,
    blockedDoorIds: input.blockedDoorIds,
    doorAngles: input.doorAngles,
    passableDoorIds: input.passableDoorIds,
  };

  const next: GhostRuntimeState = {
    ...prev,
    beamLitAccumSec: prev.beamLitAccumSec ?? 0,
    wardrobeSniffSec: prev.wardrobeSniffSec ?? 0,
    unheldBreathSec: prev.unheldBreathSec ?? 0,
    stalkWardrobe: prev.stalkWardrobe ?? null,
  };
  next.elapsedInModeSec += dt;

  if (next.mode === 'hidden') {
    next.peekAmount = 0;
    next.opacity = 0;
    next.staredAtSec = 0;
    next.beamLitAccumSec = 0;
    next.wardrobeSniffSec = 0;
    next.unheldBreathSec = 0;
    next.stalkWardrobe = null;
    clearGhostDoorState(next);
    // Darkness or longer patrol slightly accelerates next ghost manifestation; hiding in wardrobe pauses spawns
    // Walkie-talkie / narrative calls freeze the hidden timer completely so ghosts never interrupt dialogue
    if (!input.pauseAmbientSpawn) {
      const paceBoost = isPlayerHidden ? 0.15 : flashEffectiveOn ? 1.0 : 1.32;
      next.timerSec -= dt * paceBoost;
    }

    if (!input.pauseAmbientSpawn && next.timerSec <= 0 && !isPlayerHidden) {
      // 4F+ roaming hunt chance: manifests directly into active pursuit from corridor sightline or corner
      const highFloorHuntChance = floorNumber >= 6 ? 0.55 : floorNumber >= 4 ? 0.35 : 0;
      const shouldDirectHunt = highFloorHuntChance > 0 && rng() < highFloorHuntChance;

      const preferFlicker = !flashEffectiveOn ? rng() < 0.55 : rng() < 0.36;
      const cornerAnchor = pickCornerPeekAnchor(
        input.playerX,
        input.playerZ,
        input.playerYaw,
        next.anchorId,
        rng,
        cornerAnchors,
        wallColliders
      );

      if (shouldDirectHunt) {
        const huntSpot =
          findFlickerCorridorSpawn(
            input.playerX,
            input.playerZ,
            input.playerYaw,
            wallColliders,
            allColliders
          ) ??
          (cornerAnchor ? { x: cornerAnchor.peekX, z: cornerAnchor.peekZ } : null);

        if (huntSpot) {
          next.x = huntSpot.x;
          next.z = huntSpot.z;
          next.leanSign = rng() < 0.5 ? 1 : -1;
          next.approachStep = 0;
          next.encounterCount += 1;
          enterPursuingState(next, input.playerX, input.playerZ, floorNumber);
          justManifested = true;
        } else {
          next.timerSec = 1.8;
        }
      } else if (!preferFlicker && cornerAnchor) {
        next.mode = 'corner_peek';
        next.anchorId = cornerAnchor.id;
        next.x = cornerAnchor.hideX;
        next.z = cornerAnchor.hideZ;
        next.yaw = cornerAnchor.faceYaw;
        next.leanSign = cornerAnchor.leanSign;
        next.peekAmount = 0.08;
        next.opacity = 0.94;
        next.timerSec = GHOST_CONFIG.peekDurationSec;
        next.elapsedInModeSec = 0;
        next.approachStep = 0;
        next.encounterCount += 1;
        justManifested = true;
      } else {
        const corridorSpot = findFlickerCorridorSpawn(
          input.playerX,
          input.playerZ,
          input.playerYaw,
          wallColliders,
          allColliders
        );
        if (corridorSpot) {
          next.mode = 'flicker_approach';
          next.anchorId = null;
          next.x = corridorSpot.x;
          next.z = corridorSpot.z;
          next.yaw = Math.atan2(input.playerX - corridorSpot.x, input.playerZ - corridorSpot.z);
          next.leanSign = rng() < 0.5 ? 1 : -1;
          next.peekAmount = 1;
          next.opacity = 0.92;
          next.timerSec = GHOST_CONFIG.flickerDurationSec;
          next.elapsedInModeSec = 0;
          next.approachStep = 0;
          next.encounterCount += 1;
          justManifested = true;
        } else if (cornerAnchor) {
          next.mode = 'corner_peek';
          next.anchorId = cornerAnchor.id;
          next.x = cornerAnchor.hideX;
          next.z = cornerAnchor.hideZ;
          next.yaw = cornerAnchor.faceYaw;
          next.leanSign = cornerAnchor.leanSign;
          next.peekAmount = 0.08;
          next.opacity = 0.94;
          next.timerSec = GHOST_CONFIG.peekDurationSec;
          next.elapsedInModeSec = 0;
          next.approachStep = 0;
          next.encounterCount += 1;
          justManifested = true;
        } else {
          // Retry shortly once player enters a new corridor sightline
          next.timerSec = 1.8;
        }
      }
    }
  } else if (next.mode === 'corner_peek') {
    const anchor = cornerAnchors.find((a) => a.id === next.anchorId);
    if (!anchor || isPlayerHidden) {
      enterRetreatingState(next, Boolean(anchor));
    } else {
      // Smoothly lean pale head & wet hair out around the blind corner
      next.peekAmount = Math.min(1, next.peekAmount + dt * 1.45);
      next.x = anchor.hideX + (anchor.peekX - anchor.hideX) * next.peekAmount;
      next.z = anchor.hideZ + (anchor.peekZ - anchor.hideZ) * next.peekAmount;
      // Head turns subtly to lock onto player while peeking
      next.yaw = Math.atan2(input.playerX - next.x, input.playerZ - next.z);
      next.opacity = 0.95;
      next.timerSec -= dt;

      const dist = Math.hypot(next.x - input.playerX, next.z - input.playerZ);
      // 1F newbie protection: never auto-escalate into pursuing; stare/approach recoils cleanly
      if (
        allowPursuitEscalation &&
        (next.staredAtSec >= GHOST_CONFIG.starePursuitThresholdSec ||
          (isPlayerSprinting && dist < GHOST_CONFIG.sprintProvokeDist))
      ) {
        enterPursuingState(next, input.playerX, input.playerZ, floorNumber);
      } else if (
        dist < GHOST_CONFIG.closeSpookDist ||
        next.timerSec <= 0 ||
        next.staredAtSec >= GHOST_CONFIG.starePursuitThresholdSec ||
        next.staredAtSec > GHOST_CONFIG.maxStareSec
      ) {
        enterRetreatingState(next, true);
      }
    }
  } else if (next.mode === 'flicker_approach') {
    if (isPlayerHidden) {
      // Player slipped into a dark wardrobe before pursuit started -> ghost loses sight and retreats
      enterRetreatingState(next);
    } else {
      next.yaw = Math.atan2(input.playerX - next.x, input.playerZ - next.z);
      next.timerSec -= dt;

      // Discrete unsettling flicker-step blink closer every ~2.2s up to 2 jumps (stops safely at >= 2.4m)
      const desiredStep = Math.min(2, Math.floor(next.elapsedInModeSec / 2.2));
      if (desiredStep > next.approachStep) {
        next.approachStep = desiredStep;
        const dx = input.playerX - next.x;
        const dz = input.playerZ - next.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 3.0) {
          const jump = Math.min(1.85, dist - 2.45);
          const candX = next.x + (dx / dist) * jump;
          const candZ = next.z + (dz / dist) * jump;
          if (hasLineOfSight2D(input.playerX, input.playerZ, candX, candZ, wallColliders)) {
            next.x = candX;
            next.z = candZ;
            justFlickerStepped = true;
          }
        }
      }

      // Brief flicker opacity stutter on blink
      const stepWindow = next.elapsedInModeSec % 2.2;
      next.opacity = stepWindow < 0.14 && next.approachStep > 0 ? 0.25 : 0.96;

      const dist = Math.hypot(next.x - input.playerX, next.z - input.playerZ);
      if (
        allowPursuitEscalation &&
        (next.staredAtSec >= GHOST_CONFIG.starePursuitThresholdSec ||
          (isPlayerSprinting && dist < GHOST_CONFIG.sprintProvokeDist) ||
          (floorNumber >= 4 && next.approachStep >= 2 && next.elapsedInModeSec >= 4.4))
      ) {
        enterPursuingState(next, input.playerX, input.playerZ, floorNumber);
      } else if (
        dist < GHOST_CONFIG.closeSpookDist ||
        next.timerSec <= 0 ||
        next.staredAtSec >= GHOST_CONFIG.starePursuitThresholdSec
      ) {
        enterRetreatingState(next);
      }
    }
  } else if (next.mode === 'pursuing') {
    if (isPlayerHidden) {
      if (input.targetWardrobe) {
        // Player dove into a wardrobe mid-pursuit -> ghost stalks directly to the wardrobe door!
        next.mode = 'wardrobe_stalk';
        next.anchorId = null;
        next.peekAmount = 1;
        next.opacity = 0.98;
        next.timerSec = GHOST_CONFIG.wardrobeStalkTimeoutSec;
        next.elapsedInModeSec = 0;
        next.wardrobeSniffSec = 0;
        next.unheldBreathSec = 0;
        next.stalkWardrobe = { ...input.targetWardrobe };
        next.stalkWardrobeId = input.targetWardrobe.id ?? input.hidingWardrobeId ?? null;
      } else {
        enterRetreatingState(next);
      }
    } else {
      next.peekAmount = 1;
      next.opacity = 0.98;
      next.timerSec -= dt;

      const pursuitSpeed =
        floorNumber >= 4 ? GHOST_CONFIG.pursuitHighFloorSpeedMps : GHOST_CONFIG.pursuitSpeedMps;
      const step = moveGhostTowardTarget(
        next.x,
        next.z,
        input.playerX,
        input.playerZ,
        pursuitSpeed,
        dt,
        allColliders,
        doorContext
      );
      next.x = step.x;
      next.z = step.z;
      next.yaw = step.moved ? step.yaw : Math.atan2(input.playerX - next.x, input.playerZ - next.z);

      if (!applyGhostDoorMoveState(next, step, dt, doorContext)) {
        enterRetreatingState(next);
      } else {
        requestDoorOpenId = step.requestDoorOpenId;
        const dist = Math.hypot(next.x - input.playerX, next.z - input.playerZ);
        if (dist < GHOST_CONFIG.catchDist) {
          justCaughtPlayer = true;
          enterRetreatingState(next);
          requestDoorOpenId = null;
        } else if (next.timerSec <= 0) {
          enterRetreatingState(next);
          requestDoorOpenId = null;
        }
      }
    }
  } else if (next.mode === 'wardrobe_stalk') {
    const targetW = input.targetWardrobe ?? next.stalkWardrobe;
    if (!targetW) {
      enterRetreatingState(next);
    } else if (!isPlayerHidden) {
      // Player stepped out of the wardrobe while ghost was stalking it -> resume immediate pursuit!
      enterPursuingState(next, input.playerX, input.playerZ, floorNumber);
      next.timerSec = Math.max(6.0, next.timerSec);
    } else {
      next.stalkWardrobe = { ...targetW };
      next.peekAmount = 1;
      next.opacity = 0.98;
      next.timerSec -= dt;

      const distToFront = Math.hypot(targetW.interactX - next.x, targetW.interactZ - next.z);
      if (next.wardrobeSniffSec === 0 && distToFront > GHOST_CONFIG.wardrobeStalkArriveDist) {
        const step = moveGhostTowardTarget(
          next.x,
          next.z,
          targetW.interactX,
          targetW.interactZ,
          GHOST_CONFIG.wardrobeStalkApproachSpeedMps,
          dt,
          allColliders,
          doorContext
        );
        next.x = step.x;
        next.z = step.z;
        const doorStateOk = applyGhostDoorMoveState(next, step, dt, doorContext);
        requestDoorOpenId = doorStateOk ? step.requestDoorOpenId : null;
        const postDist = Math.hypot(targetW.interactX - next.x, targetW.interactZ - next.z);
        if (postDist <= GHOST_CONFIG.wardrobeStalkArriveDist) {
          next.yaw = Math.atan2(targetW.insideX - next.x, targetW.insideZ - next.z);
        } else {
          next.yaw = step.moved
            ? step.yaw
            : Math.atan2(targetW.interactX - next.x, targetW.interactZ - next.z);
        }

        if (!doorStateOk || next.timerSec <= 0) {
          enterRetreatingState(next);
          requestDoorOpenId = null;
        }
      } else {
        // Arrived in front of slatted wardrobe doors -> sniff for 2.5s; fail if !isHoldingBreath > 0.45s
        next.waitingDoorId = null;
        advanceGhostDoorHold(next, dt, doorContext);
        next.yaw = Math.atan2(targetW.insideX - next.x, targetW.insideZ - next.z);
        next.wardrobeSniffSec = Number((next.wardrobeSniffSec + dt).toFixed(4));
        if (!isHoldingBreath) {
          next.unheldBreathSec = Number((next.unheldBreathSec + dt).toFixed(4));
        }

        if (next.unheldBreathSec > GHOST_CONFIG.wardrobeBreathFailSec) {
          justBreachedWardrobe = true;
          enterRetreatingState(next);
        } else if (next.wardrobeSniffSec >= GHOST_CONFIG.wardrobeSniffDurationSec) {
          enterRetreatingState(next);
        }
      }
    }
  } else if (next.mode === 'retreating') {
    // Instant hard-cut blink vanish: stay completely invisible at 0 opacity without sliding back
    next.timerSec -= dt;
    next.opacity = 0;
    next.peekAmount = 0;
    if (next.timerSec <= 1e-6) {
      next.mode = 'hidden';
      next.opacity = 0;
      next.peekAmount = 0;
      next.staredAtSec = 0;
      next.wasLitByBeam = false;
      next.beamSnapPulse = 0;
      next.beamLitAccumSec = 0;
      next.wardrobeSniffSec = 0;
      next.unheldBreathSec = 0;
      next.stalkWardrobe = null;
      next.stalkWardrobeId = null;
      clearGhostDoorState(next);
      const span = GHOST_CONFIG.cooldownMaxSec - GHOST_CONFIG.cooldownMinSec;
      next.timerSec = GHOST_CONFIG.cooldownMinSec + rng() * span;
      next.elapsedInModeSec = 0;
    }
  }

  const justBlinkVanished =
    wasVisibleBeforeStep &&
    next.mode === 'retreating' &&
    !justCaughtPlayer &&
    !justBreachedWardrobe;

  const gaze = isPlayerHidden
    ? { gazeIntensity: 0, distance: Math.hypot(next.x - input.playerX, next.z - input.playerZ), alignedDot: -1, hasLos: false }
    : computeGhostGazeIntensity(
        input.playerX,
        input.playerZ,
        input.playerYaw,
        next.x,
        next.z,
        next.opacity,
        flashEffectiveOn,
        wallColliders
      );

  const beam = isPlayerHidden
    ? { beamHitIntensity: 0, inBeam: false }
    : computeFlashlightBeamHit(
        input.playerX,
        input.playerZ,
        input.playerYaw,
        next.x,
        next.z,
        next.opacity,
        flashEffectiveOn,
        wallColliders
      );

  next.beamSnapCooldownSec = Math.max(0, next.beamSnapCooldownSec - dt);
  next.beamSnapPulse = Math.max(0, next.beamSnapPulse - dt * 1.45);

  let justLitSnap = false;
  if (!isPlayerHidden && next.mode !== 'hidden' && beam.inBeam && !next.wasLitByBeam && next.beamSnapCooldownSec <= 0) {
    justLitSnap = true;
    next.beamSnapPulse = 1.0;
    next.beamSnapCooldownSec = 3.2;
    // Immediately snap ghost body yaw straight toward the player's light source
    next.yaw = Math.atan2(input.playerX - next.x, input.playerZ - next.z);
  }
  next.wasLitByBeam = !isPlayerHidden && next.mode !== 'hidden' && beam.inBeam;

  // Flashlight pursuit buffer: requires continuous illumination >= beamPursuitHoldSec (1.25s) on 2F+
  const inActiveBeam =
    !isPlayerHidden &&
    !justManifested &&
    (next.mode === 'corner_peek' || next.mode === 'flicker_approach') &&
    beam.inBeam;
  if (inActiveBeam) {
    next.beamLitAccumSec = Number((next.beamLitAccumSec + dt).toFixed(4));
    if (allowPursuitEscalation && next.beamLitAccumSec >= GHOST_CONFIG.beamPursuitHoldSec) {
      enterPursuingState(next, input.playerX, input.playerZ, floorNumber);
    }
  } else {
    next.beamLitAccumSec = Number(Math.max(0, next.beamLitAccumSec - dt * 2.0).toFixed(4));
  }

  if (gaze.gazeIntensity > 0.22) {
    next.staredAtSec += dt;
  }

  return {
    state: next,
    gazeIntensity: gaze.gazeIntensity,
    beamHitIntensity: beam.beamHitIntensity,
    distanceToPlayer: gaze.distance,
    justManifested,
    justFlickerStepped,
    justLitSnap,
    justBlinkVanished,
    justCaughtPlayer,
    justBreachedWardrobe,
    requestDoorOpenId,
    ghostDoorHoldId: next.doorHoldId ?? null,
  };
}
