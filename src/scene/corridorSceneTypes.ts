/**
 * @module corridorSceneTypes
 * Public telemetry payloads, component props, and stateless helpers shared with
 * `src/components/Corridor3DScene.tsx`.
 */

import type { ResidentDoorAnchor } from '../data/storyClues';
import type { BatteryPickupSpec } from '../utils/batteryEngine';
import type { VoidFogConfig } from '../utils/floorLayout';
import type { FootstepVariant } from '../utils/footstepEngine';
import type { FpArmsActionEvent } from '../utils/fpArmsEngine';
import type { GameSettings } from '../utils/gameSettings';
import type { GameStore } from '../utils/gameStore';
import type { HallucinationGrade } from '../utils/hallucinationEngine';
import type { HorrorTriggerEvent } from '../utils/horrorTriggers';
import type { ActiveTabooType, TabooPhase } from '../utils/ruleEngine';
import type { ExtendedGhostBehaviorMode } from './ghostPresentation';

export interface ActiveHorrorTriggerState {
  event: HorrorTriggerEvent;
  startedAt: number;
}

export interface GhostTelemetryPayload {
  mode: ExtendedGhostBehaviorMode;
  gazeIntensity: number;
  beamHitIntensity: number;
  distance: number;
  isStationary: boolean;
  encounterCount: number;
  justManifested: boolean;
  justFlickerStepped: boolean;
  justLitSnap: boolean;
  justCaughtPlayer: boolean;
  justBreachedWardrobe: boolean;
}

export interface PlayerTelemetryPayload {
  pitch: number;
  isStationary: boolean;
  isSprinting: boolean;
  stamina: number;
  /** Live world position (for React-layer systems like battery replenish placement). */
  x: number;
  z: number;
}

export interface LocationTelemetryPayload {
  label: string;
  roomKey: string | null;
  isAtStairwell: boolean;
}

export type { FpArmsActionEvent };

export interface FakeDoorImpulseEvent {
  seq: number;
  unitSuffix: string;
  kind: 'rattle' | 'knock_back' | 'door_thud' | 'scratch';
  cameraShake?: number;
}

export type CorruptIntroScenePhase = 'none' | 'stage_a' | 'stage_b';

export interface Corridor3DSceneProps {
  paused: boolean;
  /** Suspends render loop after prewarm completes (used while OpeningIntroOverlay covers viewport) */
  suspendLoop?: boolean;
  /**
   * Damaged-VHS floor-entry cutscene phase:
   * - `'stage_a'`: 2D damaged-tape overlay is covering the screen while 3D warms up; camera locked to lying pose.
   * - `'stage_b'`: Real 3D 1.85s two-beat stand-up from floor (`computeFloorStandUpPose`).
   * - `'none'`: Normal first-person exploration.
   */
  corruptIntroPhase?: CorruptIntroScenePhase;
  /** Fires once when the Stage B 3D stand-up finishes and hands control to the player. */
  onStandUpComplete?: () => void;
  /**
   * True once all floor tasks (meters + breaker) complete: plays a smooth continuous 2.3s
   * first-person fainting & sideways collapse animation onto the corridor floor before
   * transitioning back to the 1999 Tape Desk (or 7F ending).
   */
  floorExitCollapseActive?: boolean;
  /** Fires once when the 2.3s floor-exit collapse animation finishes. */
  onFloorExitCollapseComplete?: () => void;
  /**
   * High-frequency DOM-ref callback (0..1 blackout veil opacity) driven directly from rAF
   * with zero React re-renders during the floor-exit fainting collapse.
   */
  onFloorExitCollapseAlpha?: (alpha: number) => void;
  flashlightOn: boolean;
  /** Active building floor (1..7), compiled dynamically with unique winding topology & enterable rooms */
  floorNumber?: number;
  openMeterIds: readonly string[];
  checkedMeterIds: readonly string[];
  openDoorIds: readonly string[];
  unlockedDoorIds: readonly string[];
  collectedKeyIds: readonly string[];
  powerRestored: boolean;
  /** Ids of breakers already pulled on the active floor (4F v5.0 先副后主 chain). */
  pulledBreakerIds?: readonly string[];
  /** Reports which breaker the crosshair currently focuses (null when none). */
  onFocusedBreakerChange?: (breakerId: string | null) => void;
  hidingWardrobeId: string | null;
  /** Optional explicit breath-hold state inside a wardrobe (falls back to gameStore.isHoldingBreath) */
  isHoldingBreath?: boolean;
  /** Optional prologue spawn position & yaw override (ignored when URL has ?pos=) */
  spawnOverride?: { x: number; z: number; yaw: number } | null;
  /** Suppresses random ghost manifestations while hidden (e.g., early prologue beats) */
  suppressRandomGhost?: boolean;
  /** Freezes ambient ghost countdown timer while ghost is hidden (without resetting it) */
  pauseAmbientGhost?: boolean;
  /** Keeps meter-box door animation running behind the readout modal. */
  animateMeterDoor?: boolean;
  /** Plays the scripted 1.85s 3D 404-doorway lunge & floor-tackle jump-scare cutscene */
  prologueJumpScareActive?: boolean;
  /** Fires once when the 1.85s prologue jump-scare cutscene finishes */
  onPrologueJumpScareComplete?: () => void;
  /**
   * 死亡突脸演出：父层每次触发死亡 +1，引擎播放一次性「鬼脸贴脸急推 + 血红频闪」，
   * 约 0.8s 后自行收场（结算由父层的 CSS 白闪接管）。不新增逐帧 React 渲染。
   */
  deathScareTick?: number;
  /**
   * 楼层过渡「推开防火门」：父层每次 +1 启动一次第一人称推门演出
   * （首次进入 / 登上新楼层 / 读档继续巡楼）。全程在帧循环内脚本化，零逐帧 React 渲染。
   */
  doorTransitionTick?: number;
  /** 'reduced' 时只做短黑场淡入淡出：不搭门景、不推镜头（prefers-reduced-motion）。 */
  doorTransitionMode?: 'full' | 'reduced';
  /** 父层请求提前收场（任意键/点击跳过、死亡打断）：+1 即撤掉门景与黑幕。 */
  doorTransitionAbortTick?: number;
  /** 演出自然走完（非跳过）时触发一次，父层据此恢复 HUD 与输入。 */
  onDoorTransitionComplete?: () => void;
  /**
   * 常闭式楼梯间防火门：父层每次 +1 = 玩家在门前按 E 推门。
   * 由引擎在帧循环里驱动门扇开合动画（含自动回弹），不触发 React 逐帧渲染。
   */
  stairDoorToggleTick?: number;
  /** 玩家站到了某扇关闭的楼梯门/单元门前（'out'），或离开（null）。 */
  onNearbyStairDoorChange?: (side: 'out' | 'open' | null) => void;
  /**
   * 1F 单元入口大门：父层每次 +1 = 玩家在门前按 E 推门（或门已开时续撑）。
   * 门扇在帧循环内往玩家对面双向摆开并自动回弹，零逐帧 React 渲染。
   */
  entranceDoorToggleTick?: number;
  /** 玩家准星对准可触达的 1F 单元门（'out' 关闭可推 / 'open' 已开可撑），或离开（null）。 */
  onNearbyEntranceDoorChange?: (side: 'out' | 'open' | null) => void;
  /** Optional physical door-leaf vibration & micro-shake for wall-mounted fake wooden doors. */
  fakeDoorImpulse?: FakeDoorImpulseEvent | null;
  /** Discrete one-shot first-person arm action trigger (`sign` / `knock` / `pull_breaker` / `flashlight_on`). */
  fpActionEvent?: FpArmsActionEvent | null;
  /** Triggers a scripted ghost spawn (`pursuing` or direct `wardrobe_stalk`) whenever `tick` increments */
  scriptedPursuitSpawn?: {
    tick: number;
    x: number;
    z: number;
    mode?: 'pursuing' | 'wardrobe_stalk';
    wardrobeId?: string | null;
  } | null;
  collectedNoteIds?: readonly string[];
  activeTaboo?: { type: ActiveTabooType; phase: TabooPhase } | null;
  stompTimestamp: number;
  activeTrigger: ActiveHorrorTriggerState | null;
  /** 游戏状态中心：tick 内直接读心率/电量等高频值，避免经 React props 往返 */
  gameStore?: GameStore;
  /**
   * 固定步长游戏逻辑回调（1/20s）。由本组件的帧循环驱动，
   * 因此不再需要 setInterval(200)。暂停 / 过场时自动停步。
   */
  onFixedStep?: (dtSec: number) => void;
  heartbeatTension?: number;
  cardiacOverloadRatio?: number;
  lastHeartbeatAt?: number;
  hallucinationGrade?: HallucinationGrade | null;
  /** 未传时从 gameStore 读取（避免高频 props 往返） */
  batteryPercent?: number;
  /** Overrides the floor's static battery layout when provided (dynamic respawn support). */
  batteryPickups?: readonly BatteryPickupSpec[];
  collectedPickupIds: readonly string[];
  /** IDs of emergency-respawned batteries (dropped on floor swap, never in the static layout). */
  respawnedPickupIds?: readonly string[];
  /** Collected subset of the respawned batteries. */
  respawnedCollectedIds?: readonly string[];
  voidFogConfig?: VoidFogConfig;
  forceGhostTick?: number;
  onNearbyPickupChange: (pickupId: string | null) => void;
  onHoveredPickupChange?: (pickupId: string | null) => void;
  onCollectPickup?: (pickupId: string) => void;
  onNearbyMeterChange: (meterId: string | null) => void;
  onNearbyNoteChange?: (noteId: string | null) => void;
  onNearbyDoorChange?: (unitSuffix: ResidentDoorAnchor['unitSuffix'] | null) => void;
  onNearbyInteractiveDoorChange?: (doorId: string | null) => void;
  onNearbyKeyChange?: (keyId: string | null) => void;
  onNearbyBreakerChange?: (near: boolean) => void;
  onNearbyWardrobeChange?: (wardrobeId: string | null) => void;
  onLocationChange?: (loc: LocationTelemetryPayload) => void;
  onPlayerTelemetry?: (payload: PlayerTelemetryPayload) => void;
  onFootstep?: (variant: FootstepVariant) => void;
  onGhostTelemetry?: (payload: GhostTelemetryPayload) => void;
  /** Fires immediately when the pursuing ghost catches the player in the open */
  onGhostCaughtPlayer?: () => void;
  /** Fires immediately when the ghost breaches the player's hiding wardrobe */
  onGhostBreachedWardrobe?: (wardrobeId: string | null) => void;
  onLoadProgress?: (percent: number, label: string) => void;
  onSceneReady?: () => void;
  /** Reports per-stage progress while a stairwell floor swap constructs behind the curtain */
  onFloorSwapProgress?: (percent: number, label: string) => void;
  /** Fires once the swapped floor's geometry + shaders are built and the first frame is painted */
  onFloorSwapComplete?: () => void;
  onFpsSample?: (sample: { fps: number; frameMs: number }) => void;
  /**
   * Reports pointer-lock acquisition / unexpected loss / deliberate release
   * (double-click) so the parent can pause, restore the cursor and decide when
   * to re-acquire the lock.
   */
  onPointerLockStateChange?: (
    locked: boolean,
    reason: 'acquired' | 'lost' | 'manual'
  ) => void;
  gameSettings?: GameSettings;
}

export function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

/** Normalizes angular difference into [-PI, PI] for smooth wardrobe peek clamping. */
export function wrapAngleDelta(delta: number): number {
  let d = delta;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Floor-scaled initial cooldown before the first ambient ghost manifestation. */
export function getInitialGhostCooldownSec(floorNum: number): number {
  return floorNum <= 1 ? 52 : floorNum <= 3 ? 32 : 28;
}
