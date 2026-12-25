/**
 * @module tapeCorruptIntroEngine
 * Pure TypeScript state machine, 7-shot horror director timeline, and Stage-B 3D stand-up
 * camera-pose curves for the damaged-VHS floor-entry cutscene
 * ("电影级 7 镜头受损磁带过场 → 躺地睁眼+中央马赛克等待后台加载 → 真实 3D 惊魂环顾缓慢站起").
 *
 * Zero DOM / Zero React / Zero Three.js dependencies so `npm test -- src/utils/tapeCorruptIntroEngine.test.ts`
 * executes deterministically in milliseconds under `tsx --test`.
 */

import { TAPE_FLOOR_MAX, TAPE_FLOOR_MIN } from './tapeDeskEngine';

/** Stage A Phase 1: Full 7-shot 3D cinematic intro (10.0s @ 24fps = 240 Blender EEVEE frames). */
export const TAPE_INTRO_FALL_MS = 10000;
/** Stage A Phase 2: Minimum hold time on the immobilized floor + central corrupt mosaic frame. */
export const TAPE_INTRO_MIN_MOSAIC_HOLD_MS = 1100;
/** Stage A Phase 3: Signal-lock tracking flash handing off seamlessly to real 3D stand-up. */
export const TAPE_INTRO_HANDOFF_MS = 260;
/** Stage B: Real 3D camera stand-up duration (floor brace -> stunned head-glance -> rise to stand). */
export const FLOOR_STAND_UP_DURATION_MS = 2600;
/** Floor-clear exit transition: smooth 1st-person fainting collapse onto the floor before Tape Desk. */
export const FLOOR_EXIT_COLLAPSE_DURATION_MS = 2300;

export const FLOOR_LYING_EYE_Y = 0.24;
export const FLOOR_STANDING_EYE_Y = 1.56;
export const FLOOR_LYING_ROLL_RAD = 0.56;
export const FLOOR_LYING_PITCH_OFFSET_RAD = 0.08;

export type TapeCorruptIntroPhase = 'falling' | 'frozen_mosaic' | 'handoff_flash' | 'done';

export interface TapeIntroStoryCue {
  id: string;
  startMs: number;
  endMs: number;
  speaker: string;
  text: string;
  shotLabel: string;
  /** Optional SFX hook fired once when this beat begins. */
  sfx?:
    | 'vcr_play'
    | 'footstep_pair'
    | 'walkie_open'
    | 'lamp_blackout'
    | 'opera_shriek'
    | 'fall_thud'
    | 'ghost_whisper';
}

/**
 * 100% First-Person POV horror narrative beats synced to `public/video/tape_corrupt_intro.webm` (24fps, 10.0s):
 * - Beat 1 (0.00-2.00s): First-person walking down 1999 damp corridor, sweeping iron flashlight & clipboard
 * - Beat 2 (2.00-3.75s): Far 404 door creaks open; overhead corridor bulbs flicker & snap blood-red
 * - Beat 3 (3.75-6.00s): Lin Suqiu steps out of 404 shadows with a natural slow stalking walk & surges closer
 * - Beat 4 (6.00-7.75s): Frantic first-person backstep, iron flashlight slips from hand & tumbles across terrazzo
 * - Beat 5 (7.75-10.0s): Heavy sideways impact onto cold floor (eyes wide open!) -> Lin Suqiu walks out of sight -> mosaic freeze
 */
export const TAPE_INTRO_STORY_CUES: readonly TapeIntroStoryCue[] = [
  {
    id: 'shot1_corridor',
    startMs: 180,
    endMs: 1850,
    speaker: '',
    text: '1999年11月27日 · 幸福里四号楼 · 磁带回放',
    shotLabel: 'POV 01 · WALK IN',
    sfx: 'vcr_play',
  },
  {
    id: 'shot2_chenmo_walk',
    startMs: 1900,
    endMs: 3250,
    speaker: '何所长',
    text: '“小陈，进楼别回头——记住了，这栋楼是认纸的。”',
    shotLabel: 'POV 02 · CORRIDOR SWEEP',
    sfx: 'walkie_open',
  },
  {
    id: 'shot3_closeup_red',
    startMs: 3300,
    endMs: 4450,
    speaker: '陈默',
    text: '“……灯怎么红了？前面 404 那扇门刚才自己开了。”',
    shotLabel: 'POV 03 · CRIMSON BLACKOUT',
    sfx: 'lamp_blackout',
  },
  {
    id: 'shot4_linsuqiu',
    startMs: 4500,
    endMs: 6000,
    speaker: '？？？',
    text: '“……把名字签下来……替我留在里面……”',
    shotLabel: 'POV 04 · STALKING REVEAL',
    sfx: 'opera_shriek',
  },
  {
    id: 'shot5_collapse',
    startMs: 6050,
    endMs: 7500,
    speaker: '陈默',
    text: '“唔——！手电……！”',
    shotLabel: 'POV 05 · BACKSTEP & DROP',
    sfx: 'footstep_pair',
  },
  {
    id: 'shot6_impact',
    startMs: 7550,
    endMs: 8750,
    speaker: '',
    text: '脚底一滑重重摔在湿冷的水磨石地上，四肢像灌了铅一样动弹不得……',
    shotLabel: 'POV 06 · FLOOR IMPACT',
    sfx: 'fall_thud',
  },
  {
    id: 'shot7_immobilized',
    startMs: 8800,
    endMs: 10000,
    speaker: '',
    text: '睁着眼盯着走廊尽头，手电光在潮湿瓷砖上发颤，磁带画面开始撕裂……',
    shotLabel: 'POV 07 · IMMOBILIZED',
    sfx: 'ghost_whisper',
  },
];

export function getActiveTapeIntroCue(elapsedMs: number): TapeIntroStoryCue | null {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return null;
  for (let i = 0; i < TAPE_INTRO_STORY_CUES.length; i++) {
    const cue = TAPE_INTRO_STORY_CUES[i];
    if (elapsedMs >= cue.startMs && elapsedMs <= cue.endMs) {
      return cue;
    }
  }
  return null;
}

export interface TapeCorruptIntroState {
  floor: number;
  phase: TapeCorruptIntroPhase;
  /** Total elapsed milliseconds since Stage A started. */
  elapsedMs: number;
  /** Milliseconds elapsed within the current phase. */
  phaseElapsedMs: number;
  /** 0..1 progress through `falling` (clamped to 1 once on the floor). */
  fallProgress: number;
  /** 0..1 progress through `handoff_flash` (0 before handoff, 1 when done). */
  handoffProgress: number;
  /** True when the protagonist is lying immobilized on the floor staring ahead with eyes open. */
  immobilizedOnFloor: boolean;
  /** True when the central stuttering corrupt-tape mosaic block is active. */
  mosaicActive: boolean;
  /** True once minimum mosaic hold elapsed while still waiting for background 3D `sceneReady`. */
  waitingForScene: boolean;
}

export interface FloorStandUpPose {
  eyeY: number;
  rollRad: number;
  pitchOffsetRad: number;
  /** Cinematic stunned head look-around yaw offset (rad): glances right->left->center while rising! */
  yawOffsetRad: number;
  swayX: number;
  armLiftRatio: number;
  /** Subtle focal-length breathing FOV delta (deg) as vision clears from floor shock. */
  fovOffsetDeg: number;
}

export interface FallingCameraSample {
  /** Simulated eye height in meters (1.56 standing -> 0.24 lying on floor). */
  eyeY: number;
  /** Camera roll in radians (0 upright -> 0.56 lying sideways). */
  rollRad: number;
  /** Vertical pitch offset in radians (0 level -> 0.08 gazing down corridor from floor). */
  pitchOffsetRad: number;
  /** Lateral stumble offset in meters. */
  swayX: number;
  /** Forward hallway progression (0..1) during initial stumble. */
  forwardWalk: number;
  /** 0..1 transient impact jolt right when body hits the wet floor (~t=0.76). */
  impactShock: number;
  /** 0..1 VHS tracking tear intensity during initial signal lock & impact. */
  trackingTear: number;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampFloor(floor: number): number {
  if (!Number.isFinite(floor)) return TAPE_FLOOR_MIN;
  const rounded = Math.round(floor);
  if (rounded < TAPE_FLOOR_MIN) return TAPE_FLOOR_MIN;
  if (rounded > TAPE_FLOOR_MAX) return TAPE_FLOOR_MAX;
  return rounded;
}

function easeInOutCubic(t: number): number {
  const c = clamp01(t);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function easeInCubic(t: number): number {
  const c = clamp01(t);
  return c * c * c;
}

function easeOutCubic(t: number): number {
  const c = clamp01(t);
  return 1 - Math.pow(1 - c, 3);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function createTapeCorruptIntroState(floor: number): TapeCorruptIntroState {
  return {
    floor: clampFloor(floor),
    phase: 'falling',
    elapsedMs: 0,
    phaseElapsedMs: 0,
    fallProgress: 0,
    handoffProgress: 0,
    immobilizedOnFloor: false,
    mosaicActive: false,
    waitingForScene: false,
  };
}

/**
 * Pure deterministic state-machine stepper for Stage A:
 * - `falling` (0..2400ms): first-person dizzy stumble & side-fall onto the wet corridor floor.
 * - `frozen_mosaic` (>=900ms, waits indefinitely until `sceneReady === true`): protagonist lies
 *   immobilized on the floor staring ahead with eyes open while a central mosaic block stutters.
 * - `handoff_flash` (220ms): VHS tracking signal locks in, then transitions to `done`.
 */
export function advanceTapeCorruptIntro(
  state: TapeCorruptIntroState,
  dtMs: number,
  sceneReady: boolean
): TapeCorruptIntroState {
  if (state.phase === 'done') {
    return state;
  }

  const dt = Number.isFinite(dtMs) && dtMs > 0 ? dtMs : 0;
  let phase: TapeCorruptIntroPhase = state.phase;
  let elapsedMs = state.elapsedMs + dt;
  let phaseElapsedMs = state.phaseElapsedMs;
  let remainingDt = dt;

  // Phase 1: falling (0..2400ms)
  if (phase === 'falling') {
    phaseElapsedMs += remainingDt;
    if (phaseElapsedMs < TAPE_INTRO_FALL_MS) {
      const fallProgress = clamp01(phaseElapsedMs / TAPE_INTRO_FALL_MS);
      return {
        floor: state.floor,
        phase: 'falling',
        elapsedMs,
        phaseElapsedMs,
        fallProgress,
        handoffProgress: 0,
        immobilizedOnFloor: fallProgress >= 0.8,
        mosaicActive: false,
        waitingForScene: false,
      };
    }
    remainingDt = phaseElapsedMs - TAPE_INTRO_FALL_MS;
    phase = 'frozen_mosaic';
    phaseElapsedMs = 0;
  }

  // Phase 2: frozen_mosaic (>= 900ms AND waits indefinitely until sceneReady === true)
  if (phase === 'frozen_mosaic') {
    const prevElapsed = phaseElapsedMs;
    phaseElapsedMs += remainingDt;

    if (!sceneReady || phaseElapsedMs < TAPE_INTRO_MIN_MOSAIC_HOLD_MS) {
      return {
        floor: state.floor,
        phase: 'frozen_mosaic',
        elapsedMs,
        phaseElapsedMs,
        fallProgress: 1,
        handoffProgress: 0,
        immobilizedOnFloor: true,
        mosaicActive: true,
        waitingForScene: !sceneReady && phaseElapsedMs >= TAPE_INTRO_MIN_MOSAIC_HOLD_MS,
      };
    }

    // Never let long waiting time swallow the 220ms handoff_flash when sceneReady finally arrives:
    // carry at most the portion of `remainingDt` that crossed the threshold.
    const carryFromTick =
      prevElapsed >= TAPE_INTRO_MIN_MOSAIC_HOLD_MS
        ? 0
        : Math.min(remainingDt, phaseElapsedMs - TAPE_INTRO_MIN_MOSAIC_HOLD_MS);
    remainingDt = carryFromTick;
    phase = 'handoff_flash';
    phaseElapsedMs = 0;
  }

  // Phase 3: handoff_flash (220ms)
  if (phase === 'handoff_flash') {
    phaseElapsedMs += remainingDt;
    if (phaseElapsedMs < TAPE_INTRO_HANDOFF_MS) {
      return {
        floor: state.floor,
        phase: 'handoff_flash',
        elapsedMs,
        phaseElapsedMs,
        fallProgress: 1,
        handoffProgress: clamp01(phaseElapsedMs / TAPE_INTRO_HANDOFF_MS),
        immobilizedOnFloor: true,
        mosaicActive: true,
        waitingForScene: false,
      };
    }

    return {
      floor: state.floor,
      phase: 'done',
      elapsedMs,
      phaseElapsedMs: TAPE_INTRO_HANDOFF_MS,
      fallProgress: 1,
      handoffProgress: 1,
      immobilizedOnFloor: false,
      mosaicActive: false,
      waitingForScene: false,
    };
  }

  return state;
}

/**
 * Pure three-beat cinematic 3D camera stand-up curve (Stage B, `FLOOR_STAND_UP_DURATION_MS = 2600ms`):
 * - `progress01 === 0`: exact alignment with lying floor pose (`eyeY: 0.24`, `rollRad: 0.56`,
 *   `pitchOffsetRad: 0.08`, `yawOffsetRad: 0`, `swayX: 0`, `armLiftRatio: 0`, `fovOffsetDeg: -4`).
 * - Beat 1 (`0.00 -> 0.34`): stunned exhale on wet floor, palm braces & head un-tilts (`rollRad: 0.56 -> 0.14`)
 *   while dipping gaze slightly toward hands (`eyeY: 0.24 -> 0.52`).
 * - Beat 2 (`0.34 -> 0.72`): pushes off knees to crouching/rising height (`eyeY: 0.52 -> 1.32`) while
 *   glancing nervously right (+0.26 rad) then left (-0.22 rad) checking the empty corridor!
 * - Beat 3 (`0.72 -> 1.00`): steadies upright to full eye height (`eyeY: 1.56`), centers gaze (`yawOffsetRad -> 0`),
 *   raises 5-finger flashlight & clipboard arms (`armLiftRatio -> 1`), clears lens focus (`fovOffsetDeg -> 0`).
 */
export function computeFloorStandUpPose(progress01: number): FloorStandUpPose {
  const p = clamp01(progress01);
  if (p <= 0) {
    return {
      eyeY: FLOOR_LYING_EYE_Y,
      rollRad: FLOOR_LYING_ROLL_RAD,
      pitchOffsetRad: FLOOR_LYING_PITCH_OFFSET_RAD,
      yawOffsetRad: 0,
      swayX: 0,
      armLiftRatio: 0,
      fovOffsetDeg: -4.0,
    };
  }
  if (p >= 1) {
    return {
      eyeY: FLOOR_STANDING_EYE_Y,
      rollRad: 0,
      pitchOffsetRad: 0,
      yawOffsetRad: 0,
      swayX: 0,
      armLiftRatio: 1,
      fovOffsetDeg: 0,
    };
  }

  const BEAT1_END = 0.34;
  const BEAT2_END = 0.72;
  const BEAT1_EYE_Y = 0.52;
  const BEAT1_ROLL = 0.14;
  const BEAT1_PITCH = -0.09;
  const BEAT1_ARM = 0.16;
  const BEAT2_EYE_Y = 1.34;
  const BEAT2_ROLL = -0.03;
  const BEAT2_PITCH = 0.02;
  const BEAT2_ARM = 0.72;

  if (p <= BEAT1_END) {
    const u = easeInOutCubic(p / BEAT1_END);
    const eyeY = FLOOR_LYING_EYE_Y + (BEAT1_EYE_Y - FLOOR_LYING_EYE_Y) * u;
    const rollRad = FLOOR_LYING_ROLL_RAD + (BEAT1_ROLL - FLOOR_LYING_ROLL_RAD) * u;
    const pitchOffsetRad =
      FLOOR_LYING_PITCH_OFFSET_RAD +
      (BEAT1_PITCH - FLOOR_LYING_PITCH_OFFSET_RAD) * u -
      Math.sin(u * Math.PI) * 0.055;
    const yawOffsetRad = Math.sin(u * Math.PI * 0.5) * 0.08;
    const swayX = -Math.sin(u * Math.PI) * 0.082;
    const armLiftRatio = BEAT1_ARM * u;
    const fovOffsetDeg = -4.0 + u * 1.4;
    return { eyeY, rollRad, pitchOffsetRad, yawOffsetRad, swayX, armLiftRatio, fovOffsetDeg };
  }

  if (p <= BEAT2_END) {
    const u = easeInOutCubic((p - BEAT1_END) / (BEAT2_END - BEAT1_END));
    const kneeDip = -Math.sin(u * Math.PI * 2) * 0.018 * (1 - u * 0.5);
    const eyeY = BEAT1_EYE_Y + (BEAT2_EYE_Y - BEAT1_EYE_Y) * u + kneeDip;
    const rollRad = BEAT1_ROLL + (BEAT2_ROLL - BEAT1_ROLL) * u;
    const pitchOffsetRad = BEAT1_PITCH + (BEAT2_PITCH - BEAT1_PITCH) * u;
    // Nervous corridor check: glances right (+0.26 rad) then swings left (-0.19 rad) as he rises!
    const yawOffsetRad =
      0.08 * (1 - u) + Math.sin(u * Math.PI * 2) * 0.22 - u * 0.12;
    const swayX = Math.sin(u * Math.PI) * 0.055;
    const armLiftRatio = BEAT1_ARM + (BEAT2_ARM - BEAT1_ARM) * u;
    const fovOffsetDeg = -2.6 + u * 1.8;
    return { eyeY, rollRad, pitchOffsetRad, yawOffsetRad, swayX, armLiftRatio, fovOffsetDeg };
  }

  const u3 = easeInOutCubic((p - BEAT2_END) / (1 - BEAT2_END));
  const eyeY = Math.min(
    FLOOR_STANDING_EYE_Y,
    BEAT2_EYE_Y + (FLOOR_STANDING_EYE_Y - BEAT2_EYE_Y) * u3
  );
  const rollRad = BEAT2_ROLL * (1 - u3);
  const pitchOffsetRad = BEAT2_PITCH * (1 - u3);
  const yawOffsetRad = -0.12 * (1 - u3);
  const swayX = Math.sin(u3 * Math.PI) * -0.016;
  const armLiftRatio = BEAT2_ARM + (1 - BEAT2_ARM) * smoothstep(0.05, 0.96, u3);
  const fovOffsetDeg = -0.8 * (1 - u3);
  return { eyeY, rollRad, pitchOffsetRad, yawOffsetRad, swayX, armLiftRatio, fovOffsetDeg };
}

export interface FloorExitCollapsePose {
  eyeY: number;
  rollRad: number;
  pitchOffsetRad: number;
  yawOffsetRad: number;
  swayX: number;
  /** 1 -> 0 as hands & flashlight slacken during fainting collapse. */
  armLiftRatio: number;
  /** 1 -> 0.08 as the handheld beam dips and dims out. */
  flashlightScale: number;
  /** Subtle tunnel-vision FOV contraction (deg). */
  fovOffsetDeg: number;
  /** 0 -> 1 smooth fade-to-black/VHS-static veil as consciousness slips away. */
  blackoutAlpha: number;
  /** True right when the body hits the corridor floor (~progress 0.70) for one-shot thud SFX. */
  impactPhase: boolean;
}

/**
 * Pure three-beat first-person fainting & sideways collapse curve after clearing a floor
 * (`FLOOR_EXIT_COLLAPSE_DURATION_MS = 2300ms`):
 * - Beat 1 (`0.00 -> 0.30`): dizzy blackout wave — vision tunnels, head sways & knees soften.
 * - Beat 2 (`0.30 -> 0.72`): continuous gravity collapse sideways onto the corridor floor
 *   (`eyeY: 1.38 -> 0.24`, `rollRad: 0.11 -> 0.58`), hands drop & beam dims.
 * - Beat 3 (`0.72 -> 1.00`): heavy damp floor impact bounce -> smooth fade to black/static
 *   ready to hand off back to the 1999 Tape Desk without any abrupt teleport!
 */
export function computeFloorExitCollapsePose(progress01: number): FloorExitCollapsePose {
  const p = clamp01(progress01);
  if (p <= 0) {
    return {
      eyeY: FLOOR_STANDING_EYE_Y,
      rollRad: 0,
      pitchOffsetRad: 0,
      yawOffsetRad: 0,
      swayX: 0,
      armLiftRatio: 1,
      flashlightScale: 1,
      fovOffsetDeg: 0,
      blackoutAlpha: 0,
      impactPhase: false,
    };
  }
  if (p >= 1) {
    return {
      eyeY: FLOOR_LYING_EYE_Y,
      rollRad: 0.58,
      pitchOffsetRad: 0.1,
      yawOffsetRad: 0.14,
      swayX: 0.12,
      armLiftRatio: 0,
      flashlightScale: 0.08,
      fovOffsetDeg: -8.5,
      blackoutAlpha: 1,
      impactPhase: true,
    };
  }

  const BEAT1_END = 0.3;
  const BEAT2_END = 0.72;
  const B1_EYE = 1.38;
  const B1_ROLL = 0.11;
  const B1_PITCH = -0.06;
  const B1_YAW = 0.05;
  const B1_SWAY = 0.05;

  if (p <= BEAT1_END) {
    const u = easeInOutCubic(p / BEAT1_END);
    return {
      eyeY: FLOOR_STANDING_EYE_Y + (B1_EYE - FLOOR_STANDING_EYE_Y) * u,
      rollRad: B1_ROLL * u + Math.sin(u * Math.PI) * 0.03,
      pitchOffsetRad: B1_PITCH * u,
      yawOffsetRad: B1_YAW * Math.sin(u * Math.PI * 0.8),
      swayX: B1_SWAY * u,
      armLiftRatio: 1 - 0.18 * u,
      flashlightScale: 1 - 0.18 * u,
      fovOffsetDeg: -4.2 * u,
      blackoutAlpha: 0.18 * u,
      impactPhase: false,
    };
  }

  if (p <= BEAT2_END) {
    const u = (p - BEAT1_END) / (BEAT2_END - BEAT1_END);
    const drop = easeInCubic(u);
    const tilt = easeInOutCubic(u);
    return {
      eyeY: B1_EYE + (FLOOR_LYING_EYE_Y - B1_EYE) * drop,
      rollRad: B1_ROLL + (0.58 - B1_ROLL) * tilt,
      pitchOffsetRad: B1_PITCH + (0.1 - B1_PITCH) * tilt - Math.sin(u * Math.PI) * 0.05,
      yawOffsetRad: B1_YAW + (0.14 - B1_YAW) * tilt,
      swayX: B1_SWAY + (0.12 - B1_SWAY) * drop,
      armLiftRatio: Math.max(0, 0.82 * (1 - easeOutCubic(u))),
      flashlightScale: Math.max(0.12, 0.82 * (1 - u * 0.85)),
      fovOffsetDeg: -4.2 - 3.6 * tilt,
      blackoutAlpha: 0.18 + 0.42 * tilt,
      impactPhase: u >= 0.92,
    };
  }

  const u3 = (p - BEAT2_END) / (1 - BEAT2_END);
  const bounce = Math.sin(u3 * Math.PI * 1.8) * Math.exp(-u3 * 4.2);
  return {
    eyeY: FLOOR_LYING_EYE_Y + Math.max(0, bounce) * 0.04,
    rollRad: 0.58 + bounce * 0.035,
    pitchOffsetRad: 0.1 + bounce * 0.02,
    yawOffsetRad: 0.14,
    swayX: 0.12,
    armLiftRatio: 0,
    flashlightScale: Math.max(0.08, 0.12 * (1 - u3)),
    fovOffsetDeg: -7.8 - 0.7 * easeOutCubic(u3),
    blackoutAlpha: 0.6 + 0.4 * easeInOutCubic(u3),
    impactPhase: true,
  };
}

/**
 * Pure camera curve for Stage A's 2D pixel cutscene (`fallProgress` in `[0, 1]`):
 * Ends at the exact same floor-lying pose as `computeFloorStandUpPose(0)` so Stage A -> Stage B
 * hands off with zero jump!
 */
export function computeFallingCameraSample(fallProgress01: number): FallingCameraSample {
  const t = clamp01(fallProgress01);

  // 0.00 - 0.19 (0..0.45s): VHS signal lock & standing arrival
  if (t < 0.19) {
    const u = t / 0.19;
    return {
      eyeY: FLOOR_STANDING_EYE_Y,
      rollRad: Math.sin(u * Math.PI) * 0.025,
      pitchOffsetRad: 0,
      swayX: Math.sin(u * Math.PI * 1.5) * 0.03,
      forwardWalk: u * 0.22,
      impactShock: 0,
      trackingTear: 1 - easeOutCubic(u) * 0.72,
    };
  }

  // 0.19 - 0.48 (0.45..1.15s): dizzy stagger forward, knees weakening
  if (t < 0.48) {
    const u = (t - 0.19) / 0.29;
    const stepBob = Math.abs(Math.sin(u * Math.PI * 2)) * 0.045;
    return {
      eyeY: FLOOR_STANDING_EYE_Y - 0.16 * easeInCubic(u) - stepBob,
      rollRad: Math.sin(u * Math.PI * 1.5) * 0.09 + 0.09 * u,
      pitchOffsetRad: -0.04 * Math.sin(u * Math.PI) + 0.02 * u,
      swayX: Math.sin(u * Math.PI * 2.2) * 0.11,
      forwardWalk: 0.22 + u * 0.48,
      impactShock: 0,
      trackingTear: 0.28 + Math.sin(u * Math.PI) * 0.18,
    };
  }

  // 0.48 - 0.78 (1.15..1.87s): violent gravity drop & sideways collapse onto the floor
  if (t < 0.78) {
    const u = (t - 0.48) / 0.3;
    const drop = easeInCubic(u);
    return {
      eyeY: (FLOOR_STANDING_EYE_Y - 0.16) + (FLOOR_LYING_EYE_Y - (FLOOR_STANDING_EYE_Y - 0.16)) * drop,
      rollRad: 0.09 + (FLOOR_LYING_ROLL_RAD - 0.09) * easeInOutCubic(u),
      pitchOffsetRad: 0.02 + (FLOOR_LYING_PITCH_OFFSET_RAD - 0.02) * drop - Math.sin(u * Math.PI) * 0.06,
      swayX: 0.06 * (1 - u) + 0.14 * drop,
      forwardWalk: 0.7 + u * 0.3,
      impactShock: u > 0.88 ? (u - 0.88) / 0.12 : 0,
      trackingTear: 0.25 + drop * 0.55,
    };
  }

  // 0.78 - 1.00 (1.87..2.40s): floor impact recoil -> completely immobilized lying on cold floor, eyes open
  const u = (t - 0.78) / 0.22;
  const bounce = Math.sin(u * Math.PI * 2.2) * Math.exp(-u * 4.5);
  return {
    eyeY: FLOOR_LYING_EYE_Y + Math.max(0, bounce) * 0.045,
    rollRad: FLOOR_LYING_ROLL_RAD + bounce * 0.04,
    pitchOffsetRad: FLOOR_LYING_PITCH_OFFSET_RAD + bounce * 0.025,
    swayX: 0.14 * (1 - easeOutCubic(u)),
    forwardWalk: 1,
    impactShock: Math.max(0, 1 - u * 2.4),
    trackingTear: Math.max(0.18, (1 - u) * 0.82),
  };
}
