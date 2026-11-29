import {
  ALL_COLLIDERS,
  resolveCircleWallCollision,
  WALL_COLLIDERS,
  type Aabb2D,
  type FloorZoneId,
} from './floorLayout';

export type GhostBehaviorMode = 'hidden' | 'corner_peek' | 'flicker_approach' | 'retreating';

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
  retreatDurationSec: 0.65,
  minSpawnDist: 3.1,
  maxSpawnDist: 12.8,
  closeSpookDist: 2.15,
  maxGazeDist: 12.5,
  /** Seconds of continuous direct staring before the ghost recoils behind cover */
  maxStareSec: 3.2,
} as const;

export function createInitialGhostState(initialDelaySec?: number): GhostRuntimeState {
  return {
    mode: 'hidden',
    anchorId: null,
    x: 0,
    z: -16.8,
    yaw: 0,
    peekAmount: 0,
    opacity: 0,
    timerSec: initialDelaySec ?? GHOST_CONFIG.initialCooldownMinSec,
    elapsedInModeSec: 0,
    approachStep: 0,
    leanSign: 1,
    staredAtSec: 0,
    encounterCount: 0,
    wasLitByBeam: false,
    beamSnapCooldownSec: 0,
    beamSnapPulse: 0,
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
  wallColliders: readonly Aabb2D[] = WALL_COLLIDERS
): boolean {
  for (let i = 0; i < wallColliders.length; i++) {
    if (segmentIntersectsAabb2D(ax, az, bx, bz, wallColliders[i])) {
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
  };
}

/**
 * Advances the 3D female ghost state machine (hidden -> corner_peek / flicker_approach -> retreating)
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
  const flashEffectiveOn = input.flashlightOn && input.batteryPercent > 0;
  let justManifested = false;
  let justFlickerStepped = false;

  const next: GhostRuntimeState = { ...prev };
  next.elapsedInModeSec += dt;

  if (next.mode === 'hidden') {
    next.peekAmount = 0;
    next.opacity = 0;
    next.staredAtSec = 0;
    // Darkness or longer patrol slightly accelerates next ghost manifestation; hiding in wardrobe pauses spawns
    const paceBoost = isPlayerHidden ? 0.15 : flashEffectiveOn ? 1.0 : 1.32;
    next.timerSec -= dt * paceBoost;

    if (next.timerSec <= 0 && !isPlayerHidden) {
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

      if (!preferFlicker && cornerAnchor) {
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
      next.mode = 'retreating';
      next.timerSec = GHOST_CONFIG.retreatDurationSec;
      next.elapsedInModeSec = 0;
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
      // If player walks right up to the corner or stares too long, she recoils behind the wall
      if (dist < GHOST_CONFIG.closeSpookDist || next.timerSec <= 0 || next.staredAtSec > GHOST_CONFIG.maxStareSec) {
        next.mode = 'retreating';
        next.timerSec = GHOST_CONFIG.retreatDurationSec;
        next.elapsedInModeSec = 0;
      }
    }
  } else if (next.mode === 'flicker_approach') {
    if (isPlayerHidden) {
      // Player slipped into a dark wardrobe -> ghost loses sight and retreats past the slats!
      next.mode = 'retreating';
      next.timerSec = GHOST_CONFIG.retreatDurationSec;
      next.elapsedInModeSec = 0;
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
      if (dist < GHOST_CONFIG.closeSpookDist || next.timerSec <= 0) {
        next.mode = 'retreating';
        next.timerSec = GHOST_CONFIG.retreatDurationSec;
        next.elapsedInModeSec = 0;
      }
    }
  } else if (next.mode === 'retreating') {
    next.timerSec -= dt;
    const t = Math.max(0, next.timerSec / GHOST_CONFIG.retreatDurationSec);
    next.opacity = Number((t * 0.92).toFixed(3));
    if (next.anchorId) {
      const anchor = cornerAnchors.find((a) => a.id === next.anchorId);
      if (anchor) {
        next.peekAmount = t;
        next.x = anchor.hideX + (anchor.peekX - anchor.hideX) * t;
        next.z = anchor.hideZ + (anchor.peekZ - anchor.hideZ) * t;
      }
    }
    if (next.timerSec <= 0) {
      next.mode = 'hidden';
      next.opacity = 0;
      next.peekAmount = 0;
      next.staredAtSec = 0;
      next.wasLitByBeam = false;
      next.beamSnapPulse = 0;
      const span = GHOST_CONFIG.cooldownMaxSec - GHOST_CONFIG.cooldownMinSec;
      next.timerSec = GHOST_CONFIG.cooldownMinSec + rng() * span;
      next.elapsedInModeSec = 0;
    }
  }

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
  };
}
