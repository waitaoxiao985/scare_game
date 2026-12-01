import type { CompiledWardrobeSpec } from '../utils/buildingLayouts';
import type {
  GhostBehaviorMode,
  GhostRuntimeState,
  GhostStepInput,
  GhostStepOutput,
  GhostWardrobeTarget,
} from '../utils/ghostEngine';

/**
 * Ghost behavior mode union (kept as an exported alias for scene-layer callers).
 */
export type ExtendedGhostBehaviorMode = GhostBehaviorMode;

export type GhostImpactKind = 'caught' | 'wardrobe_breach';

export interface ExtendedGhostRuntimeState extends GhostRuntimeState {
  /** Optional target wardrobe id if supplied by caller/test harnesses */
  stalkWardrobeId?: string | null;
}

export type ExtendedGhostStepInput = GhostStepInput;

export interface ExtendedGhostStepOutput
  extends Omit<GhostStepOutput, 'state' | 'justCaughtPlayer' | 'justBreachedWardrobe'> {
  state: ExtendedGhostRuntimeState;
  justCaughtPlayer?: boolean;
  justBreachedWardrobe?: boolean;
}

export interface NormalizedGhostStepSignals {
  mode: ExtendedGhostBehaviorMode;
  justCaughtPlayer: boolean;
  justBreachedWardrobe: boolean;
  stalkWardrobeId: string | null;
}

/**
 * Safely reads extended mode & attack trigger flags from `stepGhostBehavior` output.
 */
export function normalizeGhostStepSignals(
  step: GhostStepOutput | ExtendedGhostStepOutput
): NormalizedGhostStepSignals {
  const ext = step as ExtendedGhostStepOutput;
  const rawMode = String(ext.state.mode);
  const mode: ExtendedGhostBehaviorMode =
    rawMode === 'pursuing' ||
    rawMode === 'wardrobe_stalk' ||
    rawMode === 'corner_peek' ||
    rawMode === 'flicker_approach' ||
    rawMode === 'retreating'
      ? rawMode
      : 'hidden';

  return {
    mode,
    justCaughtPlayer: Boolean(ext.justCaughtPlayer),
    justBreachedWardrobe: Boolean(ext.justBreachedWardrobe),
    stalkWardrobeId:
      typeof ext.state.stalkWardrobeId === 'string' ? ext.state.stalkWardrobeId : null,
  };
}

/**
 * Resolves the compiled wardrobe spec being stalked by the ghost, preferring the
 * player's active hiding wardrobe and falling back to coordinate match on `stalkWardrobe`.
 */
export function findStalkTargetWardrobe(
  wardrobes: readonly CompiledWardrobeSpec[],
  hidingWardrobe: CompiledWardrobeSpec | null,
  stalkTarget: GhostWardrobeTarget | null | undefined,
  stalkWardrobeId?: string | null
): CompiledWardrobeSpec | null {
  if (hidingWardrobe) return hidingWardrobe;
  const targetId = stalkWardrobeId ?? stalkTarget?.id ?? null;
  if (targetId) {
    const byId = wardrobes.find((w) => w.id === targetId);
    if (byId) return byId;
  }
  if (!stalkTarget) return null;
  for (let i = 0; i < wardrobes.length; i++) {
    const w = wardrobes[i];
    if (
      Math.abs(w.insideX - stalkTarget.insideX) < 0.05 &&
      Math.abs(w.insideZ - stalkTarget.insideZ) < 0.05
    ) {
      return w;
    }
  }
  return null;
}

/**
 * Computes a smooth [0..1] blend from live pathfinding approach into exact outside-louver
 * anchoring during `wardrobe_stalk`:
 * - 0 while still gliding down the corridor toward the wardrobe (> 1.05m from interact point)
 * - 0..1 smooth blend as she steps up to the front doors (1.05m -> 0.45m)
 * - 1 once arrived / sniffing outside the louvers (`wardrobeSniffSec > 0` or dist <= 0.45m)
 */
export function computeWardrobeStalkArrivalBlend(
  ghostX: number,
  ghostZ: number,
  wardrobe: Pick<CompiledWardrobeSpec, 'interactX' | 'interactZ'>,
  wardrobeSniffSec: number
): number {
  if (wardrobeSniffSec > 0) return 1;
  const distToFront = Math.hypot(wardrobe.interactX - ghostX, wardrobe.interactZ - ghostZ);
  if (distToFront <= 0.45) return 1;
  if (distToFront >= 1.05) return 0;
  return 1 - (distToFront - 0.45) / 0.6;
}

export interface WardrobeStalkAnchorPose {
  x: number;
  z: number;
  /** World Y rotation so the ghost (+Z local) faces straight into the slatted doors */
  yaw: number;
  /** Horizontal lateral sway [-1..1] across the louvered doors */
  lateralPhase: number;
  /** World-space unit normal pointing outward from the wardrobe front doors */
  frontX: number;
  frontZ: number;
  /** Recommended exterior key-light position (guaranteed outside the wardrobe doors) */
  lightX: number;
  lightZ: number;
}

/**
 * Distance from wardrobe center to the stalking ghost's center.
 * Wardrobe front doors sit at local +Z = 0.34m; 0.92m leaves ~0.58m from the louver face
 * so her pale visage fills the slatted view without clipping through the door leaves.
 */
export const WARDROBE_STALK_BASE_DIST = 0.92;
export const WARDROBE_STALK_LATERAL_AMP = 0.21;
export const WARDROBE_STALK_DEPTH_AMP = 0.048;

/**
 * Computes the ghost's exact world position and door-facing yaw when stalking right outside
 * the player's hiding wardrobe, swaying subtly left and right to peer through the slats.
 */
export function computeWardrobeStalkAnchor(
  wardrobe: Pick<CompiledWardrobeSpec, 'x' | 'z' | 'rotY'>,
  elapsedSec: number,
  reducedMotion = false
): WardrobeStalkAnchorPose {
  // Wardrobe local +Z (front doors) rotated by rotY -> (sin(rotY), cos(rotY))
  const frontX = Math.sin(wardrobe.rotY);
  const frontZ = Math.cos(wardrobe.rotY);
  // Wardrobe local +X (parallel to front doors) rotated by rotY -> (cos(rotY), -sin(rotY))
  const rightX = Math.cos(wardrobe.rotY);
  const rightZ = -Math.sin(wardrobe.rotY);

  const motionScale = reducedMotion ? 0.3 : 1;
  const primarySway = Math.sin(elapsedSec * 1.15);
  const microJitter = Math.sin(elapsedSec * 2.55) * 0.16;
  const lateralPhase = Math.max(-1, Math.min(1, primarySway * 0.86 + microJitter));
  const lateralOffset = lateralPhase * WARDROBE_STALK_LATERAL_AMP * motionScale;
  const depthOffset = Math.cos(elapsedSec * 1.45) * WARDROBE_STALK_DEPTH_AMP * motionScale;

  const dist = WARDROBE_STALK_BASE_DIST + depthOffset;
  const x = wardrobe.x + frontX * dist + rightX * lateralOffset;
  const z = wardrobe.z + frontZ * dist + rightZ * lateralOffset;

  // Face back toward the wardrobe center (local +Z faces the louvered doors)
  const yaw = Math.atan2(wardrobe.x - x, wardrobe.z - z);

  // Place subtle cold silhouette rim light ~0.30m in front of the ghost (still ~0.28m outside the doors)
  const lightDist = Math.max(0.56, dist - 0.3);
  const lightX = wardrobe.x + frontX * lightDist + rightX * lateralOffset * 0.65;
  const lightZ = wardrobe.z + frontZ * lightDist + rightZ * lateralOffset * 0.65;

  return {
    x,
    z,
    yaw,
    lateralPhase,
    frontX,
    frontZ,
    lightX,
    lightZ,
  };
}

export interface PursuitRedPulse {
  /** 0..1 blend weight toward crimson for corridor ceiling lamps */
  lampRedMix: number;
  /** Multiplier for corridor lamp intensity (oppressive voltage sag + flicker) */
  lampIntensityMult: number;
  /** 0..1 crimson saturation shift for the ghost's close proximity light */
  ghostLightRedMix: number;
  /** Intensity multiplier for the ghost's close crimson pressure light */
  ghostLightIntensity: number;
  /** Extra subtle trauma/dread boost for existing film post-process uniforms */
  postDreadBoost: number;
}

/**
 * Evaluates oppressive crimson flicker weights while the ghost is actively `pursuing`.
 * Pure uniform modulation only — introduces zero new lights or shader variants.
 */
export function computePursuitRedPulse(
  elapsedSec: number,
  distanceToPlayer: number,
  reducedMotion = false
): PursuitRedPulse {
  const safeDist = Number.isFinite(distanceToPlayer) ? Math.max(0.4, distanceToPlayer) : 8;
  // Escalates smoothly as the ghost closes from 10m down to 1.5m
  const proximity = Math.max(0, Math.min(1, 1 - (safeDist - 1.5) / 8.5));

  const slowPulse = 0.5 + 0.5 * Math.sin(elapsedSec * 6.8);
  const rawMicroFlicker =
    0.5 + 0.5 * Math.sin(elapsedSec * 23.5) * Math.cos(elapsedSec * 14.2);
  const microFlicker = reducedMotion ? 0.5 : rawMicroFlicker;

  const flickerWave = slowPulse * 0.62 + microFlicker * 0.38;
  const lampRedMix = Math.min(0.76, 0.26 + proximity * 0.3 + flickerWave * 0.2);
  const lampIntensityMult = reducedMotion
    ? 0.94 + slowPulse * 0.1
    : 0.76 + slowPulse * 0.24 + (microFlicker > 0.78 ? 0.22 : -0.06 * (1 - microFlicker));

  const ghostLightRedMix = Math.min(1, 0.65 + proximity * 0.2 + flickerWave * 0.15);
  const ghostLightIntensity = 2.5 + proximity * 1.45 + flickerWave * (reducedMotion ? 0.45 : 1.15);
  const postDreadBoost = Math.min(0.52, 0.18 + proximity * 0.26 + slowPulse * 0.08);

  return {
    lampRedMix,
    lampIntensityMult,
    ghostLightRedMix,
    ghostLightIntensity,
    postDreadBoost,
  };
}

export interface WardrobeStalkCameraRig {
  /** Tightened horizontal peek clamp inside the wardrobe (radians) */
  maxYawDelta: number;
  /** Tightened pitch clamp [minPitch, maxPitch] (radians) */
  minPitch: number;
  maxPitch: number;
  /** Subtle held-breath vertical head heave (meters) */
  eyeYOffset: number;
  /** Subtle claustrophobic pitch/roll sway (radians) */
  pitchOffset: number;
  rollOffset: number;
  /** Subtle tunnel-vision FOV tightening (degrees, <= 0) */
  fovOffset: number;
  /** Mild post-process vignette/grain tension lift [0..0.45] */
  postTensionLift: number;
}

const DEFAULT_WARDROBE_YAW_CLAMP = 0.42;
const STALK_WARDROBE_YAW_CLAMP = 0.26;
const DEFAULT_WARDROBE_MIN_PITCH = -0.28;
const STALK_WARDROBE_MIN_PITCH = -0.18;
const DEFAULT_WARDROBE_MAX_PITCH = 0.22;
const STALK_WARDROBE_MAX_PITCH = 0.16;

/**
 * Evaluates claustrophobic held-breath camera restraint while hiding inside a wardrobe
 * with the ghost stalking right outside the louvers (`stalkWeight` in [0..1]).
 */
export function computeWardrobeStalkCameraRig(
  elapsedSec: number,
  stalkWeight: number,
  reducedMotion = false
): WardrobeStalkCameraRig {
  const w = Math.max(0, Math.min(1, Number.isFinite(stalkWeight) ? stalkWeight : 0));

  const maxYawDelta =
    DEFAULT_WARDROBE_YAW_CLAMP + (STALK_WARDROBE_YAW_CLAMP - DEFAULT_WARDROBE_YAW_CLAMP) * w;
  const minPitch =
    DEFAULT_WARDROBE_MIN_PITCH + (STALK_WARDROBE_MIN_PITCH - DEFAULT_WARDROBE_MIN_PITCH) * w;
  const maxPitch =
    DEFAULT_WARDROBE_MAX_PITCH + (STALK_WARDROBE_MAX_PITCH - DEFAULT_WARDROBE_MAX_PITCH) * w;

  if (w <= 0.0001) {
    return {
      maxYawDelta,
      minPitch,
      maxPitch,
      eyeYOffset: 0,
      pitchOffset: 0,
      rollOffset: 0,
      fovOffset: 0,
      postTensionLift: 0,
    };
  }

  // Slow tense breath (~0.42 Hz) + micro cardiac tremor
  const breath = Math.sin(elapsedSec * 2.65);
  const motionMult = reducedMotion ? 0 : 1;

  const eyeYOffset = breath * 0.011 * w * motionMult;
  const pitchOffset = (Math.sin(elapsedSec * 2.65 - 0.35) * 0.0065 + Math.sin(elapsedSec * 11.4) * 0.0012) * w * motionMult;
  const rollOffset = Math.cos(elapsedSec * 1.325) * 0.0085 * w * motionMult;
  const fovOffset = (-2.3 - (reducedMotion ? 0 : breath * 0.7)) * w;
  const postTensionLift = 0.38 * w;

  return {
    maxYawDelta,
    minPitch,
    maxPitch,
    eyeYOffset,
    pitchOffset,
    rollOffset,
    fovOffset,
    postTensionLift,
  };
}

export interface HitShakeRuntimeState {
  active: boolean;
  kind: GhostImpactKind | null;
  elapsedSec: number;
  durationSec: number;
  strength: number;
}

export interface HitShakeSample {
  yaw: number;
  pitch: number;
  roll: number;
  fovKick: number;
  /** 0..1 post-process impact surge */
  postSurge: number;
  /** 0..1 wardrobe door slam/rip burst when breached */
  doorBurstOpen: number;
  active: boolean;
}

export function createHitShakeState(): HitShakeRuntimeState {
  return {
    active: false,
    kind: null,
    elapsedSec: 0,
    durationSec: 0.42,
    strength: 0,
  };
}

/**
 * Triggers a sharp, short-lived camera impact jolt on ghost grab or wardrobe breach.
 */
export function triggerHitShake(
  state: HitShakeRuntimeState,
  kind: GhostImpactKind
): HitShakeRuntimeState {
  return {
    active: true,
    kind,
    elapsedSec: 0,
    durationSec: kind === 'wardrobe_breach' ? 0.48 : 0.42,
    strength: kind === 'wardrobe_breach' ? 1.0 : 0.92,
  };
}

/**
 * Advances and samples the short impact camera shake with fast exponential decay.
 */
export function stepHitShake(
  state: HitShakeRuntimeState,
  dt: number,
  elapsedSec: number,
  reducedMotion = false
): { state: HitShakeRuntimeState; sample: HitShakeSample } {
  if (!state.active || state.strength <= 0) {
    return {
      state,
      sample: {
        yaw: 0,
        pitch: 0,
        roll: 0,
        fovKick: 0,
        postSurge: 0,
        doorBurstOpen: 0,
        active: false,
      },
    };
  }

  const nextElapsed = state.elapsedSec + Math.max(0, dt);
  if (nextElapsed >= state.durationSec) {
    return {
      state: createHitShakeState(),
      sample: {
        yaw: 0,
        pitch: 0,
        roll: 0,
        fovKick: 0,
        postSurge: 0,
        doorBurstOpen: 0,
        active: false,
      },
    };
  }

  const progress = nextElapsed / Math.max(0.001, state.durationSec);
  const decay = Math.exp(-progress * 4.4) * (1 - progress * 0.35);
  const amp = state.strength * decay;
  const motionScale = reducedMotion ? 0.2 : 1;
  const isBreach = state.kind === 'wardrobe_breach';

  const yaw = Math.sin(elapsedSec * 78 + 0.6) * 0.088 * amp * motionScale;
  const pitch =
    (Math.cos(elapsedSec * 67) * 0.068 + (isBreach ? 0.045 : 0.025) * decay) *
    amp *
    motionScale;
  const roll = Math.sin(elapsedSec * 59 + 1.4) * (isBreach ? 0.11 : 0.085) * amp * motionScale;
  const fovKick = (isBreach ? 7.5 : 5.5) * amp * motionScale;
  const postSurge = Math.min(1, amp * 0.95);
  const doorBurstOpen = isBreach ? Math.min(1, Math.exp(-progress * 2.2)) : 0;

  return {
    state: {
      ...state,
      elapsedSec: nextElapsed,
    },
    sample: {
      yaw,
      pitch,
      roll,
      fovKick,
      postSurge,
      doorBurstOpen,
      active: true,
    },
  };
}

export interface GhostPoseAnimationInput {
  elapsed: number;
  peekAmount: number;
  leanSign: 1 | -1;
  gazeIntensity: number;
  beamHitIntensity: number;
  beamSnapPulse: number;
  mode?: ExtendedGhostBehaviorMode;
}

export interface GhostPoseAnimationOutput {
  shiver: number;
  bodyY: number;
  bodyRotX: number;
  bodyRotZ: number;
  headRotX: number;
  headRotY: number;
  headRotZ: number;
  hairRotX: number;
  hairRotZ: number;
  leftArmRotX: number;
  rightArmRotX: number;
  veilRotY: number;
}

/**
 * Pure kinematic solver for the pale Onryo ghost rig across all behavior modes:
 * - Default (`corner_peek` / `flicker_approach` / `retreating`): eerie hovering corner-lean & broken-neck snap
 * - `pursuing`: aggressive forward torso hunch, rapid gliding stride cadence, reaching dead arms
 * - `wardrobe_stalk`: stooped close-range peering posture scanning left/right through the wardrobe louvers
 */
export function computeGhostPoseAnimation(
  input: GhostPoseAnimationInput
): GhostPoseAnimationOutput {
  const {
    elapsed,
    peekAmount,
    leanSign,
    gazeIntensity,
    beamHitIntensity,
    beamSnapPulse,
    mode,
  } = input;

  const snapJerk =
    beamSnapPulse > 0.02 ? Math.sin(beamSnapPulse * Math.PI * 5.0) * beamSnapPulse * 0.28 : 0;
  const twitchGate = Math.sin(elapsed * 5.7) * Math.sin(elapsed * 13.3);
  const twitchBurst =
    twitchGate > 0.74
      ? Math.sin(elapsed * 58) * (0.12 + gazeIntensity * 0.18 + beamHitIntensity * 0.12)
      : 0;

  if (mode === 'pursuing') {
    // High-cadence predatory glide + pronounced forward torso lean
    const glideCadence = elapsed * 7.8;
    const shiver = Math.min(
      1.85,
      0.88 + gazeIntensity * 0.65 + beamHitIntensity * 0.7 + beamSnapPulse * 1.15
    );
    const bodyY = 0.014 + Math.abs(Math.sin(glideCadence)) * 0.044;
    const bodyRotX =
      0.27 +
      Math.sin(glideCadence * 0.5) * 0.036 +
      gazeIntensity * 0.05 +
      beamSnapPulse * 0.08;
    const bodyRotZ = Math.sin(glideCadence) * 0.072;

    const pursueTwitch =
      Math.sin(elapsed * 9.1) * Math.sin(elapsed * 17.3) > 0.62
        ? Math.sin(elapsed * 64) * 0.16
        : 0;
    const headRotZ = leanSign * (0.62 + gazeIntensity * 0.16 + beamSnapPulse * 0.2) + pursueTwitch + snapJerk;
    // Counter-pitch slightly upward so her pale eyes stay locked straight ahead despite the deep torso lean
    const headRotX = -0.11 + Math.sin(glideCadence) * 0.035 - beamSnapPulse * 0.08;
    const headRotY = Math.sin(elapsed * 4.2) * 0.06 + pursueTwitch * 0.35;

    const hairRotZ = -(headRotZ + bodyRotZ) * 0.94 + Math.sin(glideCadence) * 0.04 + snapJerk * 0.35;
    const hairRotX = -(headRotX + bodyRotX) * 0.78;

    // Negative X rotation reaches her pale hands forward (+Z) in rapid alternating strokes
    const leftArmRotX = -0.36 + Math.sin(glideCadence) * 0.16 - gazeIntensity * 0.08;
    const rightArmRotX = -0.32 - Math.sin(glideCadence) * 0.16 - gazeIntensity * 0.1;
    const veilRotY = Math.sin(glideCadence * 0.85) * 0.095;

    return {
      shiver,
      bodyY,
      bodyRotX,
      bodyRotZ,
      headRotX,
      headRotY,
      headRotZ,
      hairRotX,
      hairRotZ,
      leftArmRotX,
      rightArmRotX,
      veilRotY,
    };
  }

  if (mode === 'wardrobe_stalk') {
    // Stooped closely outside the louvered doors, scanning left & right through the slats
    const scanWave = Math.sin(elapsed * 1.15);
    const shiver = Math.min(1.35, 0.38 + beamHitIntensity * 0.85 + beamSnapPulse * 1.1);
    const bodyY = -0.045 + Math.sin(elapsed * 1.7) * 0.016;
    // Slight forward stoop lowers her eye line right toward the player's louver view height
    const bodyRotX = 0.155 + Math.cos(elapsed * 1.45) * 0.025 + beamSnapPulse * 0.07;
    const bodyRotZ = scanWave * 0.095 + Math.sin(elapsed * 2.4) * 0.018;

    // Broken-neck curiosity tilt + eerie horizontal peering scan across the slats
    const headRotZ =
      leanSign * 0.56 + scanWave * 0.24 + twitchBurst * 0.7 + snapJerk;
    const headRotX = 0.04 + Math.sin(elapsed * 2.1) * 0.028 - beamSnapPulse * 0.1;
    const headRotY = scanWave * 0.3 + Math.sin(elapsed * 2.75) * 0.065;

    const hairRotZ = -(headRotZ + bodyRotZ) * 0.96 + Math.sin(elapsed * 1.9) * 0.025 + snapJerk * 0.35;
    const hairRotX = -(headRotX + bodyRotX) * 0.82;

    // Hands hover subtly forward as if feeling along the wooden door slats
    const leftArmRotX = -0.18 + Math.sin(elapsed * 1.3) * 0.065;
    const rightArmRotX = -0.22 + Math.cos(elapsed * 1.15) * 0.065;
    const veilRotY = Math.sin(elapsed * 1.2) * 0.035;

    return {
      shiver,
      bodyY,
      bodyRotX,
      bodyRotZ,
      headRotX,
      headRotY,
      headRotZ,
      hairRotX,
      hairRotZ,
      leftArmRotX,
      rightArmRotX,
      veilRotY,
    };
  }

  // Baseline eerie hover & blind-corner peek behavior (unchanged for existing modes)
  const shiver = Math.min(1.6, gazeIntensity * 0.65 + beamHitIntensity * 0.7 + beamSnapPulse * 1.15);
  const bodyY = Math.sin(elapsed * 1.85) * 0.022;
  const cornerLean = (1 - Math.abs(peekAmount - 0.85)) * 0.12 * leanSign;
  const bodyRotZ = cornerLean + Math.sin(elapsed * 1.3) * 0.022;
  const bodyRotX = 0.06 + gazeIntensity * 0.04 + beamSnapPulse * 0.07;

  const unlitTurnAway = (1 - Math.max(beamHitIntensity, gazeIntensity)) * leanSign * 0.42;
  const baseTilt = leanSign * (0.68 + gazeIntensity * 0.14 + beamSnapPulse * 0.24);
  const headRotZ = baseTilt + twitchBurst + snapJerk;
  const headRotX = 0.14 + Math.sin(elapsed * 2.4) * 0.03 - beamSnapPulse * 0.12;
  const headRotY =
    unlitTurnAway * (1 - beamSnapPulse) + Math.sin(elapsed * 1.7) * 0.04 + twitchBurst * 0.4;

  const hairRotZ = -(headRotZ + bodyRotZ) * 0.96 + Math.sin(elapsed * 1.9) * 0.025 + snapJerk * 0.35;
  const hairRotX = -(headRotX + bodyRotX) * 0.8;

  const leftArmRotX = 0.14 + Math.sin(elapsed * 1.55) * 0.045 + gazeIntensity * 0.12 + beamSnapPulse * 0.16;
  const rightArmRotX = 0.18 + Math.cos(elapsed * 1.4) * 0.045 + gazeIntensity * 0.16 + beamSnapPulse * 0.2;
  const veilRotY = Math.sin(elapsed * 1.4) * 0.04;

  return {
    shiver,
    bodyY,
    bodyRotX,
    bodyRotZ,
    headRotX,
    headRotY,
    headRotZ,
    hairRotX,
    hairRotZ,
    leftArmRotX,
    rightArmRotX,
    veilRotY,
  };
}
