/**
 * @module CorridorPreview
 * Main gameplay coordinator (Dept 0 — Lead & Integration exclusive).
 *
 * Responsibilities:
 * - Owns discrete gameplay progression (floor number, checked meters, keys, doors, endings, prologue)
 * - Hosts `GameStoreProvider` + 20Hz fixed-step logic callbacks (battery, heartbeat, taboos, hallucinations, walkie)
 * - Wires `<Corridor3DScene>` telemetry to HUD components, modals, and `document.body.dataset` QA probes
 *
 * See `docs/CODEBASE_MAP.md` for exact line ranges of each `// ===== ...` section.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  FileText,
  Flashlight,
  HeartPulse,
  LogOut,
  Pause,
  Play,
  RotateCcw,
  Settings,
  ShieldAlert,
  Sparkles,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react';
import { ambientAudio } from '../audio/ambientAudio';
import {
  formatDoorLabel,
  getStoryNoteForFloor,
  STORY_NOTES,
  type ResidentDoorAnchor,
  type StoryNoteSpec,
} from '../data/storyClues';
import { FloorTransitionOverlay } from './FloorTransitionOverlay';
import { MeterInspectModal } from './MeterInspectModal';
import { SceneWarmupOverlay } from './SceneWarmupOverlay';
import { StoryNoteModal } from './StoryNoteModal';
import { TapeCorruptIntroOverlay } from './TapeCorruptIntroOverlay';
import type { ClipboardPatrolSummary } from './ClipboardModal';
import { computePrimaryObjective, formatShortInteractPrompt } from '../utils/hudObjective';
import { FLOOR_THEMES, getFloorTheme, type FloorTheme } from '../scene/floorTheme';
import { SCENE_WARMUP_STAGES } from '../utils/sceneWarmupEngine';
import { createInitialGameState, type GameStore, type GameStoreState } from '../utils/gameStore';
import { GameStoreProvider, useCreateGameStore, useGameSelector } from '../hooks/useGameStore';
import { HudHeartbeatMeter } from './hud/HudHeartbeatMeter';
import { HudDarknessStatus } from './hud/HudDarknessStatus';
import { HudBatteryGauge } from './hud/HudBatteryGauge';
import { HudLowBatteryOverlay } from './hud/HudLowBatteryOverlay';
import { HudHeartbeatVignette } from './hud/HudHeartbeatVignette';
import { HudWalkieTalkie } from './hud/HudWalkieTalkie';
import { HudWardrobeStealth } from './hud/HudWardrobeStealth';
import { HudWaypointBeacon } from './hud/HudWaypointBeacon';
import { HudCrosshair } from './hud/HudCrosshair';
import { VhsTapeFrameOverlay } from './hud/VhsTapeFrameOverlay';
import { PrologueClimaxOverlay } from './PrologueClimaxOverlay';
import {
  ENDING_COPY,
  ENDING_TONE_CLASS,
  NORMAL_ENDING_HINT,
  getEndingToast,
} from '../data/endings';
import {
  DEFAULT_GAME_SETTINGS,
  getHudFontStyle,
  getHudTextScale,
  type GameSettings,
} from '../utils/gameSettings';
import {
  clearRunCheckpoint,
  loadArchiveState,
  recordDeathInArchive,
  recordRunCompletionInArchive,
  saveArchiveState,
  saveRunCheckpoint,
  unlockAnomalyInArchive,
  unlockNoteInArchive,
  type EndingKind,
  type PersistentArchiveState,
  type RunCheckpoint,
} from '../utils/archiveStore';
import {
  applyBatteryPickup,
  BATTERY_CONFIG,
  computeLowBatteryWarningState,
  drainBattery,
  estimateBatteryRemainingSec,
  isPlayerInDarkness,
  type BatteryPickupSpec,
} from '../utils/batteryEngine';
import {
  BATTERY_REPLENISH_CONFIG,
  pickReplenishSpot,
  shouldReplenishBattery,
} from '../utils/batteryRespawnEngine';
import {
  advanceTutorial,
  clearTutorialState,
  evaluateTutorialZone,
  getTutorialWaypoint,
  getTutorialHint,
  isTutorialComplete,
  loadTutorialState,
  saveTutorialState,
  saveTutorialCompleted,
  type TutorialState,
} from '../utils/tutorialEngine';
import {
  advancePrologueState,
  createInitialPrologueState,
  getPrologueGuidance,
  PROLOGUE_GHOST_PURSUIT_SPAWN,
  PROLOGUE_INITIAL_OPEN_DOORS,
  PROLOGUE_LOCKED_DISTRACTION_DOORS,
  PROLOGUE_SPAWN,
  shouldTriggerPrologueFakeDeath,
  validatePrologueMeterDecision,
  type PrologueState,
} from '../utils/prologueEngine';
import {
  compileFloorLayout,
  compiledDoorGeometry,
  type CompiledFloorData,
} from '../utils/buildingLayouts';
import {
  evaluateBreakerPull,
  nextBreakerInChain,
} from '../utils/breakerChain';
import { PLAYER_RADIUS, PLAYER_SPAWN, VOID_FOG_CONFIG } from '../utils/floorLayout';
import { getPlayerPose } from '../utils/playerPoseStore';
import { doorSwingSignAwayFrom, isPointInDoorSweep } from '../utils/doorGeometry';
import type { FootstepVariant } from '../utils/footstepEngine';
import {
  advanceDarknessExposure,
  canTriggerHallucination,
  computeNextHallucinationDelay,
  HALLUCINATION_CONFIG,
  isFloorHorrorArmed,
  pickNextHallucinationEffect,
  type HallucinationEffect,
  type HallucinationEffectId,
} from '../utils/hallucinationEngine';
import { getHallucinationNoiseDataUri } from '../utils/noiseTexture';
import {
  advanceAcuteStress,
  advanceCardiacOverload,
  applyBatteryCalmRelief,
  canPlayHeartbeat,
  computeHeartbeatState,
  HEARTBEAT_CONFIG,
  type HeartbeatState,
} from '../utils/heartbeatEngine';
import {
  canScheduleHorrorTrigger,
  computeNextTriggerDelay,
  DEFAULT_TRIGGER_INTERVAL,
  pickNextHorrorEvent,
  type HorrorTriggerEvent,
} from '../utils/horrorTriggers';
import {
  buildFloorScenario,
  canAscendFloor,
  createRuleTaboo,
  evaluateDoorInteract,
  evaluateDoorKnock,
  evaluateEnding,
  evaluateMeterJudgment,
  formatFakeDoorLockedMessage,
  isHiddenEndingSign,
  MASTER_METER_ID,
  OPERA_LOOK_DOWN_PITCH_RAD,
  stepRuleTaboo,
  type ActiveRuleTaboo,
  type MeterDecision,
} from '../utils/ruleEngine';
import {
  chooseWalkieReply,
  createInitialWalkieState,
  queueWalkieBeat,
  resolveWalkieReplyKey,
  stepWalkie,
  WALKIE_SCRIPT,
  type WalkieBeatId,
  type WalkieState,
  type WalkieStepResult,
} from '../utils/walkieTalkieEngine';
import type { GhostBehaviorMode } from '../utils/ghostEngine';
import {
  formatClockForFloor,
  parseDebugAllMetersFromUrl,
  parseDisableRandomTriggersFromUrl,
  parseInitialBatteryFromUrl,
  parseInitialFloorFromUrl,
  parseInitialStressFromUrl,
  parseInitialTabooFromUrl,
} from '../utils/corridorUrlParams';
import type {
  CardiacArrestSummary,
  DeathCause,
  DeathFxMode,
  DeathFxRuntime,
  DoorTransitionRuntime,
  FloorCurtainState,
} from './corridorPreviewTypes';
import type {
  CorruptIntroScenePhase,
  FakeDoorImpulseEvent,
  FpArmsActionEvent,
} from '../scene/corridorSceneTypes';
import {
  Corridor3DScene,
  type ActiveHorrorTriggerState,
  type GhostTelemetryPayload,
  type LocationTelemetryPayload,
  type PlayerTelemetryPayload,
} from './Corridor3DScene';

export type { CardiacArrestSummary, DeathCause } from './corridorPreviewTypes';

const HALLUCINATION_NOISE_DATA_URI = getHallucinationNoiseDataUri();

/** Highest reachable floor; 7F is the rooftop finale floor (single source: floorTheme). */
const MAX_FLOOR = FLOOR_THEMES.length;

/**
 * Stairwell curtain timing. The curtain is lifted by the 3D engine's onFloorSwapComplete
 * (geometry + shaders + painted first frame), never by a fixed timer — but a fast machine
 * still gets a minimum show so the floor stamp doesn't flash, and a safety timer guarantees
 * the player is never trapped behind the curtain if the engine misbehaves.
 */
const CURTAIN_MIN_SHOW_MS = 1250;
/**
 * Hard ceiling on the stairwell curtain. The 3D engine builds floors in frame-sliced
 * chunks and reports completion itself; this only exists so a WebGL context loss or a
 * throttled background tab can never trap the player. 7F (rooftop sky + rain + the
 * heaviest prop set) legitimately needs ~5s on a mid-range machine, so keep this generous.
 */
const CURTAIN_SAFETY_MS = 20000;

/** 死亡突脸演出总时长：鬼脸急推 + 花屏撕裂 + 白闪压黑，到点后进入静态结算框。 */
const DEATH_FX_TOTAL_MS = 1000;
/** prefers-reduced-motion 简化模式：只白闪一下（约 0.24s）就直接结算。 */
const DEATH_FX_REDUCED_MS = 240;
/** 跳过保护窗口：避免「触发死亡的同一次按键」立刻把演出跳过。 */
const DEATH_FX_SKIP_GRACE_MS = 160;

/** 楼层过渡「推开防火门」演出兜底时长（3D 引擎会在演出自然走完时回报完成）。 */
const DOOR_TRANSITION_TOTAL_MS = 2400;
/** prefers-reduced-motion 简化版：0.6s 短黑场淡入淡出后直接恢复操作。 */
const DOOR_TRANSITION_REDUCED_MS = 700;
/** 跳过保护窗口：避免「触发进入/换层的那次按键」把演出瞬间跳过。 */
const DOOR_TRANSITION_SKIP_GRACE_MS = 180;

/**
 * Strips any redundant leading floor prefix (`1F · `, `1F `) from a zone label
 * when the floor number is already rendered separately in `hud-floor-value`.
 */
function stripLeadingFloorPrefix(label: string, floorNumber: number): string {
  const re = new RegExp(`^\\s*${floorNumber}F(?:\\s*[·•\\-—/|]\\s*|\\s+)`, 'i');
  const stripped = label.replace(re, '').trim();
  return stripped || label;
}

/**
 * Precomputed concentric almond/squinting-eye feather shells for the wardrobe
 * peek overlay. Each evenodd path fills outside the eye cutout so stacking
 * them creates a silky-smooth organic eyelid penumbra with zero SVG blur or
 * backdrop-filter cost over WebGL.
 */
const WARDROBE_EYE_APERTURE_RINGS: readonly { d: string; opacity: number }[] = (() => {
  const count = 24;
  const cx = 800;
  const cy = 440;
  const rings: { d: string; opacity: number }[] = [];
  let prevTrans = 1;

  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const rx = 320 + (565 - 320) * t;
    const topPeak = 142 + (292 - 142) * t;
    const botPeak = 148 + (302 - 148) * t;
    // Soft C1 vertical corner tangents eliminate sharp '<' wedges while keeping
    // an unmistakable tapered almond-eye silhouette well inside the screen edges.
    const lidHandleX = rx * (0.5 + 0.04 * t);
    const cornerRatio = 0.18 + 0.16 * t;
    const cornerTop = topPeak * cornerRatio;
    const cornerBot = botPeak * cornerRatio;

    const left = (cx - rx).toFixed(1);
    const right = (cx + rx).toFixed(1);
    const topY = (cy - topPeak).toFixed(1);
    const botY = (cy + botPeak).toFixed(1);
    const lidLeft = (cx - lidHandleX).toFixed(1);
    const lidRight = (cx + lidHandleX).toFixed(1);
    const cTopY = (cy - cornerTop).toFixed(1);
    const cBotY = (cy + cornerBot).toFixed(1);

    const u = (i + 1) / count;
    const cumAlpha = i === count - 1 ? 0.995 : Math.pow(u, 1.8) * 0.965;
    const nextTrans = 1 - cumAlpha;
    const stepAlpha = Math.max(0, Math.min(1, 1 - nextTrans / prevTrans));
    prevTrans = nextTrans;

    rings.push({
      d:
        `M -160 -225 H 1760 V 1125 H -160 Z ` +
        `M ${left} ${cy} ` +
        `C ${left} ${cTopY}, ${lidLeft} ${topY}, ${cx} ${topY} ` +
        `C ${lidRight} ${topY}, ${right} ${cTopY}, ${right} ${cy} ` +
        `C ${right} ${cBotY}, ${lidRight} ${botY}, ${cx} ${botY} ` +
        `C ${lidLeft} ${botY}, ${left} ${cBotY}, ${left} ${cy} Z`,
      opacity: Number(stepAlpha.toFixed(4)),
    });
  }

  return rings;
})();

const selectIsHoldingBreath = (s: GameStoreState): boolean =>
  s.hidingWardrobeId !== null && s.isHoldingBreath;

const HudWardrobeEyeMask = React.memo(function HudWardrobeEyeMask({
  visible,
}: {
  visible: boolean;
}) {
  const isHoldingBreath = useGameSelector(selectIsHoldingBreath);
  const holding = visible && isHoldingBreath;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-[16] overflow-hidden"
      data-testid="wardrobe-peek-overlay"
      data-holding-breath={holding ? 'true' : 'false'}
      aria-hidden={!visible}
      style={{
        opacity: visible ? 1 : 0,
        transition: 'opacity 140ms linear',
        willChange: 'opacity',
      }}
    >
      {/* Subtle peripheral optical darkness falloff */}
      <div
        className={`wardrobe-eye-vignette ${holding ? 'wardrobe-eye-vignette-holding' : ''}`}
      />

      {/* Smoothly squinting almond eye aperture directly framing the real 3D wardrobe interior */}
      <div className={`wardrobe-eye-squint ${holding ? 'wardrobe-eye-squint-holding' : ''}`}>
        <svg
          className={`wardrobe-eye-aperture ${
            visible
              ? holding
                ? 'wardrobe-eye-aperture-holding'
                : 'wardrobe-eye-aperture-calm'
              : ''
          }`}
          viewBox="-160 -225 1920 1350"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {WARDROBE_EYE_APERTURE_RINGS.map((ring, idx) => (
            <path
              key={idx}
              d={ring.d}
              fill="#020102"
              fillRule="evenodd"
              fillOpacity={ring.opacity}
            />
          ))}
        </svg>
      </div>
    </div>
  );
});

interface CorridorPreviewProps {
  mode?: 'patrol' | 'prologue';
  initialCheckpoint?: RunCheckpoint | null;
  /** Optional floor override when entering from the HD 3D tape desk without a saved checkpoint. */
  initialFloor?: number;
  /** When true, plays Stage A (2D damaged-VHS fall + central mosaic) -> Stage B (1.85s 3D stand-up). */
  playTapeCorruptIntro?: boolean;
  /** Increments on each tape insertion / floor entry to cleanly reset the damaged-VHS intro. */
  tapeIntroNonce?: number;
  paused: boolean;
  gameOver: boolean;
  clipboardOpen: boolean;
  archiveOpen: boolean;
  settingsOpen?: boolean;
  gameSettings?: GameSettings;
  isDesktopExe?: boolean;
  /** True while the 10.5s opening cinematic still covers the viewport (scene pre-warms silently) */
  introCovering?: boolean;
  flashlightOn: boolean;
  stompTimestamp: number;
  audioOn: boolean;
  onToggleFlashlight: () => void;
  onSetFlashlight?: (on: boolean) => void;
  onToggleAudio: () => void;
  onStomp: () => void;
  onOpenClipboard: () => void;
  onOpenSettings?: () => void;
  onQuitDesktop?: () => void;
  onPause: () => void;
  onResume: () => void;
  onCardiacArrest: () => void;
  onRestartPatrol: () => void;
  onRetryCheckpoint?: () => void;
  onRequestFloorAdvanceTapeDesk?: (
    fromFloor: number,
    nextFloor: number,
    nextCheckpoint: RunCheckpoint
  ) => void;
  onRequestDeathRetryTapeDesk?: (floorNumber: number, deathLabel?: string) => void;
  onCheckpointChange?: (cp: RunCheckpoint | null) => void;
  onPatrolSummaryChange?: (summary: ClipboardPatrolSummary | null) => void;
  onCompletePrologue?: () => void;
  onSkipPrologue?: () => void;
  onReturnTitle: () => void;
}

/**
 * Interactive expanded 1F 3D residential floor gameplay phase.
 * Coordinates elongated multi-corner exploration, 4 meter checkpoints, 10 batteries,
 * pale-shroud 3D female ghost encounters, transparent bottom hint bar, and >=180 BPM
 * 5-second sudden cardiac death (Game Over) with standstill & battery self-rescue.
 */
const CorridorPreviewBody: React.FC<CorridorPreviewProps & { gameStore: GameStore }> = ({
  gameStore,
  mode = 'patrol',
  initialCheckpoint = null,
  initialFloor,
  playTapeCorruptIntro = false,
  tapeIntroNonce = 0,
  paused,
  gameOver,
  clipboardOpen,
  archiveOpen,
  settingsOpen = false,
  gameSettings = DEFAULT_GAME_SETTINGS,
  isDesktopExe = false,
  introCovering = false,
  flashlightOn,
  stompTimestamp,
  audioOn,
  onToggleFlashlight,
  onSetFlashlight,
  onToggleAudio,
  onStomp,
  onOpenClipboard,
  onOpenSettings,
  onQuitDesktop,
  onPause,
  onResume,
  onCardiacArrest,
  onRestartPatrol,
  onRetryCheckpoint,
  onRequestFloorAdvanceTapeDesk,
  onRequestDeathRetryTapeDesk,
  onCheckpointChange,
  onPatrolSummaryChange,
  onCompletePrologue,
  onSkipPrologue,
  onReturnTitle,
}) => {
  const isPrologue = mode === 'prologue';
  const resolvedStartFloor = isPrologue
    ? 6
    : initialCheckpoint
      ? initialCheckpoint.floorNumber
      : initialFloor !== undefined
        ? Math.max(1, Math.min(MAX_FLOOR, Math.round(initialFloor)))
        : parseInitialFloorFromUrl();
  const [activeCheckpoint, setActiveCheckpoint] = useState<RunCheckpoint | null>(() =>
    isPrologue ? null : initialCheckpoint
  );
  // 渲染探针：验收脚本（scripts/verify-no-rerender.mjs）读取它统计 10 秒内的重渲染次数。
  // 站着不动时这个数字应该几乎不再增长。
  const renderCountRef = useRef(0);
  renderCountRef.current += 1;
  if (typeof document !== 'undefined') {
    document.body.dataset.corridorPreviewRenders = String(renderCountRef.current);
  }

  const [initialStress] = useState<number>(() => (isPrologue ? 0 : parseInitialStressFromUrl()));
  /** ?notriggers=1：关闭随机恐怖事件（性能验收用） */
  const disableRandomTriggers = useRef(
    isPrologue || parseDisableRandomTriggersFromUrl()
  ).current;
  const [floorNumber, setFloorNumber] = useState<number>(() => resolvedStartFloor);
  const activeFloor = useMemo(() => compileFloorLayout(floorNumber), [floorNumber]);
  const [openMeterIds, setOpenMeterIds] = useState<string[]>([]);
  const [checkedMeterIds, setCheckedMeterIds] = useState<string[]>(() => {
    if (isPrologue || !parseDebugAllMetersFromUrl()) return [];
    return compileFloorLayout(resolvedStartFloor).meters.map((m) => m.id);
  });
  const [nearbyMeterId, setNearbyMeterId] = useState<string | null>(null);
  const [openDoorIds, setOpenDoorIds] = useState<string[]>(() =>
    isPrologue ? [...PROLOGUE_INITIAL_OPEN_DOORS] : []
  );
  const [unlockedDoorIds, setUnlockedDoorIds] = useState<string[]>([]);
  const [collectedKeyIds, setCollectedKeyIds] = useState<string[]>([]);
  const [powerRestored, setPowerRestored] = useState<boolean>(false);
  /** 已拉合的闸 id（4F v5.0 起一条链上有多把闸：先副后主） */
  const [pulledBreakerIds, setPulledBreakerIds] = useState<string[]>([]);
  /** 每层探索安全期开关：首次打开任意电表箱或拉合总闸后解除，女鬼/黑暗幻象/随机恐怖随之开始计时 */
  const floorHorrorArmed = isFloorHorrorArmed({
    openMeterCount: openMeterIds.length,
    checkedMeterCount: checkedMeterIds.length,
    powerRestored,
    isPrologue,
  });
  const floorHorrorArmedRef = useRef(floorHorrorArmed);
  floorHorrorArmedRef.current = floorHorrorArmed;
  const [hidingWardrobeId, setHidingWardrobeId] = useState<string | null>(null);
  /**
   * Pointer-lock status mirrored from the 3D engine (low-frequency events only).
   * `engaged` flips on once the player has actually grabbed the mouse; a later loss
   * then shows the non-blocking "click to re-lock" hint — completely separate from pause.
   */
  const [pointerLockStatus, setPointerLockStatus] = useState<{
    active: boolean;
    engaged: boolean;
  }>({ active: false, engaged: false });
  const [nearbyInteractiveDoorId, setNearbyInteractiveDoorId] = useState<string | null>(null);
  const [nearbyKeyId, setNearbyKeyId] = useState<string | null>(null);
  const [nearbyBreaker, setNearbyBreaker] = useState<boolean>(false);
  const [nearbyBreakerId, setNearbyBreakerId] = useState<string | null>(null);
  const [nearbyWardrobeId, setNearbyWardrobeId] = useState<string | null>(null);
  const [locationInfo, setLocationInfo] = useState<LocationTelemetryPayload>(() => {
    const initialFloorData = compileFloorLayout(resolvedStartFloor);
    return {
      label: isPrologue ? '老周留宿间' : initialFloorData.topologyTitle,
      roomKey: isPrologue ? 'A' : null,
      isAtStairwell: false,
    };
  });
  const [muted, setMuted] = useState(() => ambientAudio.isMuted());
  const [toast, setToast] = useState<string>(() => {
    if (isPrologue) {
      return '1999 年 11 月 24 日 00:05 · 六楼留宿间。今晚总觉得姓何的账不对劲，先试亮手电、翻看守则夹板再出门。';
    }
    if (initialCheckpoint) {
      const compiled = compileFloorLayout(initialCheckpoint.floorNumber);
      return `已从 ${initialCheckpoint.floorNumber}F「${compiled.topologyTitle}」自动存档点恢复巡楼（电量 ${initialCheckpoint.batteryPercent}%，已带老周笔记 ${initialCheckpoint.thisRunNoteIds.length}/6）。`;
    }
    const f = resolvedStartFloor;
    const compiled = compileFloorLayout(f);
    const theme = getFloorTheme(f);
    return f === 1
      ? `已进入幸福里 4 号楼 1F「${compiled.topologyTitle}」。无地图硬核巡楼——留意墙面门牌与导向牌，进屋查表、寻钥匙、必要时躲进木柜！`
      : `已进入 ${f}F「${compiled.topologyTitle}」。${theme.tagline}`;
  });
  const [prologueState, setPrologueState] = useState<PrologueState>(() =>
    createInitialPrologueState()
  );
  const [prologueMovedOrLit, setPrologueMovedOrLit] = useState(false);
  const [prologueClipboardSeen, setPrologueClipboardSeen] = useState(false);
  const [prologueGhostMode, setPrologueGhostMode] = useState<GhostBehaviorMode>('hidden');
  const [prologueModalError, setPrologueModalError] = useState<string | null>(null);
  const [prologueJumpScarePlaying, setPrologueJumpScarePlaying] = useState(false);
  const [prologueShowAftermath, setPrologueShowAftermath] = useState(false);
  const [scriptedPursuitRequest, setScriptedPursuitRequest] = useState<{
    tick: number;
    mode: 'pursuing' | 'wardrobe_stalk';
    wardrobeId: string | null;
  }>({ tick: 0, mode: 'pursuing', wardrobeId: null });
  const prologueClipboardOpenedOnceRef = useRef(false);
  const prologueRetryTimerRef = useRef<number | null>(null);
  const initialFlashlightRef = useRef(flashlightOn);
  const [activeTrigger, setActiveTrigger] = useState<ActiveHorrorTriggerState | null>(null);
  const [encounterCount, setEncounterCount] = useState(0);
  // 心率 / 心跳脉冲已迁入 gameStore：200ms 逻辑步与 2Hz 心跳调度只写 store，
  // 由 <HudHeartbeatMeter> / <HudHeartbeatVignette> 各自订阅，不再重渲染本组件。
  const [cardiacOverloadSec, setCardiacOverloadSec] = useState(0);
  const [forceGhostTick, setForceGhostTick] = useState(0);
  const [arrestSummary, setArrestSummary] = useState<CardiacArrestSummary | null>(null);
  /** 死亡突脸演出（所有死因共用）：非空时整屏演出中，结束才真正进结算。 */
  const [deathFx, setDeathFx] = useState<DeathFxRuntime | null>(null);
  /** 每次 +1 通知 3D 引擎播放一次性鬼脸急推（不新增逐帧 React 渲染）。 */
  const [deathScareTick, setDeathScareTick] = useState(0);
  const [activeHallucination, setActiveHallucination] = useState<HallucinationEffect | null>(null);
  const [lowBatFlickerPulse, setLowBatFlickerPulse] = useState(false);
  const [collectedPickupIds, setCollectedPickupIds] = useState<string[]>([]);
  const [nearbyPickupId, setNearbyPickupId] = useState<string | null>(null);
  const [hoveredPickupId, setHoveredPickupId] = useState<string | null>(null);
  // Dynamically respawned emergency batteries (low-battery anti-softlock); merged over the static floor layout
  const [respawnedPickups, setRespawnedPickups] = useState<BatteryPickupSpec[]>([]);
  const [respawnedCollectedIds, setRespawnedCollectedIds] = useState<string[]>([]);
  const batteryRespawnCooldownRef = useRef(0);
  // First-patrol step-by-step tutorial ( veterans never see it again — persisted via localStorage)
  const [tutorialState, setTutorialState] = useState<TutorialState>(() => loadTutorialState());
  const tutorialStep = tutorialState.step;
  const tutorialInProgress = !isPrologue && !isTutorialComplete(tutorialState);
  const tutorialStateRef = useRef(tutorialState);
  const tutorialStepShownAtRef = useRef(Date.now());
  const tutorialPrevStepRef = useRef(tutorialStep);
  const [tutorialStepTick, setTutorialStepTick] = useState(0);
  const entryBannerKey = isPrologue ? 'prologue' : tutorialInProgress ? 'tutorial' : null;
  const [entryBannerVisible, setEntryBannerVisible] = useState(false);
  const entryBannerShownRef = useRef<string | null>(null);
  const [skipConfirmOpen, setSkipConfirmOpen] = useState(false);
  const [fakeDeathVisible, setFakeDeathVisible] = useState(false);
  const [tutorialZoneId, setTutorialZoneId] = useState<string | null>(null);
  const [tutorialZone, setTutorialZone] = useState<{
    zoneId: string;
    distanceM: number;
  } | null>(null);
  const tutorialGhostTriggeredRef = useRef(false);
  const tutorialGhostTimerRef = useRef<number | null>(null);
  const [tutorialGhostTick, setTutorialGhostTick] = useState(0);
  const prologueFakeDeathDoneRef = useRef(false);
  const tutorialZoneToastRef = useRef<string | null>(null);
  // Stomp full-screen warm flash overlay intensity (0..1, decays in an effect)
  const [stompFlash, setStompFlash] = useState(0);
  // H 键按需展开极简键位速查，默认隐藏以保持主画面绝对干净
  const [dockCollapsed, setDockCollapsed] = useState(true);
  const [runComplete, setRunComplete] = useState(false);
  /** 同步护栏：结算回调可能在同一次输入里被重复触发，state 更新有延迟，用 ref 先挡住。 */
  const runCompleteRef = useRef(false);
  const [endingKind, setEndingKind] = useState<EndingKind>('normal');
  const [finalNoteCount, setFinalNoteCount] = useState(0);
  // 所长对讲机：引擎状态放在 ref，由 20Hz 固定步长推进；HUD 只订阅 store 里的离散视图
  const walkieRef = useRef<WalkieState>((() => {
    const base = createInitialWalkieState();
    if (!isPrologue && initialCheckpoint) {
      return {
        ...base,
        playedBeatIds: initialCheckpoint.walkiePlayedBeatIds as WalkieBeatId[],
        stanceCounts: { ...initialCheckpoint.walkieStanceCounts },
      };
    }
    return base;
  })());

  // Interactive Rule-Horror Gameplay State (Meter Inspection, Story Notes, Door Knocking, Rule 3/4 Taboos, Sprint, Archive)
  const [archiveState, setArchiveState] = useState<PersistentArchiveState>(() => loadArchiveState());
  const [inspectingMeterId, setInspectingMeterId] = useState<string | null>(null);
  const [flaggedAnomalyMeterIds, setFlaggedAnomalyMeterIds] = useState<string[]>([]);
  const [blackoutVerified, setBlackoutVerified] = useState(false);
  const [nearbyNoteId, setNearbyNoteId] = useState<string | null>(null);
  const [activeStoryNote, setActiveStoryNote] = useState<StoryNoteSpec | null>(null);
  const [collectedNoteIds, setCollectedNoteIds] = useState<string[]>(() =>
    !isPrologue && initialCheckpoint ? [...initialCheckpoint.thisRunNoteIds] : []
  );
  const collectedNoteIdsRef = useRef<string[]>(collectedNoteIds);
  useEffect(() => {
    collectedNoteIdsRef.current = collectedNoteIds;
  }, [collectedNoteIds]);
  const [nearbyDoorSuffix, setNearbyDoorSuffix] = useState<ResidentDoorAnchor['unitSuffix'] | null>(null);
  const [triedFakeDoorSuffixes, setTriedFakeDoorSuffixes] = useState<string[]>([]);
  const [fakeDoorImpulse, setFakeDoorImpulse] = useState<FakeDoorImpulseEvent | null>(null);
  const fakeDoorImpulseSeqRef = useRef(0);
  const [fpActionEvent, setFpActionEvent] = useState<FpArmsActionEvent | null>(null);
  const fpActionSeqRef = useRef(0);
  const triggerFpAction = useCallback((action: FpArmsActionEvent['action']) => {
    fpActionSeqRef.current += 1;
    setFpActionEvent({ seq: fpActionSeqRef.current, action });
  }, []);
  const fakeDoorKnockCountsRef = useRef<Record<string, number>>({});
  const fakeDoorReactionTimersRef = useRef<number[]>([]);
  useEffect(() => {
    return () => {
      for (const id of fakeDoorReactionTimersRef.current) window.clearTimeout(id);
      fakeDoorReactionTimersRef.current = [];
    };
  }, []);
  const [activeTaboo, setActiveTaboo] = useState<ActiveRuleTaboo | null>(() => parseInitialTabooFromUrl());
  const [sprintStamina, setSprintStamina] = useState(100);
  const [isSprinting, setIsSprinting] = useState(false);
  const [floorTransition, setFloorTransition] = useState<FloorCurtainState | null>(null);
  const [sceneReady, setSceneReady] = useState(false);
  const shouldPlayCorruptIntro = !isPrologue && playTapeCorruptIntro;
  const [corruptIntroPhase, setCorruptIntroPhase] = useState<CorruptIntroScenePhase>(() =>
    shouldPlayCorruptIntro ? 'stage_a' : 'none'
  );
  // Defer mounting heavy 3D scene until Stage A finishes its 10s first-person cutscene and
  // enters `frozen_mosaic`, guaranteeing 100% stutter-free video playback with 0 WebGL contention!
  const [allow3dMount, setAllow3dMount] = useState<boolean>(() => !shouldPlayCorruptIntro);
  // Smooth continuous 1st-person fainting collapse when all floor tasks complete (before Tape Desk)
  const [floorExitCollapseActive, setFloorExitCollapseActive] = useState<boolean>(false);
  const floorExitVeilRef = useRef<HTMLDivElement | null>(null);
  const prevTapeIntroKeyRef = useRef<string>(`${floorNumber}:${tapeIntroNonce}`);
  useEffect(() => {
    const nextKey = `${floorNumber}:${tapeIntroNonce}`;
    if (nextKey === prevTapeIntroKeyRef.current) return;
    prevTapeIntroKeyRef.current = nextKey;
    setFloorExitCollapseActive(false);
    if (floorExitVeilRef.current) floorExitVeilRef.current.style.opacity = '0';
    if (shouldPlayCorruptIntro) {
      setSceneReady(false);
      setAllow3dMount(false);
      setCorruptIntroPhase('stage_a');
    } else {
      setAllow3dMount(true);
      setCorruptIntroPhase('none');
    }
  }, [floorNumber, tapeIntroNonce, shouldPlayCorruptIntro]);

  const handleTapeIntroEnterFrozenMosaic = useCallback(() => {
    setAllow3dMount(true);
  }, []);

  const handleFloorExitCollapseAlpha = useCallback((alpha: number) => {
    const el = floorExitVeilRef.current;
    if (!el) return;
    el.style.opacity = Math.max(0, Math.min(1, alpha)).toFixed(3);
  }, []);

  const handleTapeIntroStageAComplete = useCallback(() => {
    setCorruptIntroPhase('stage_b');
    if (typeof document !== 'undefined') {
      document.body.dataset.tapeIntroPhase = 'standing_up';
    }
  }, []);

  const handleTapeIntroStandUpComplete = useCallback(() => {
    setCorruptIntroPhase('none');
    if (typeof document !== 'undefined') {
      document.body.dataset.tapeIntroPhase = '';
    }
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (corruptIntroPhase === 'stage_b') {
      document.body.dataset.tapeIntroPhase = 'standing_up';
    } else if (corruptIntroPhase === 'none') {
      if (document.body.dataset.tapeIntroPhase === 'standing_up') {
        document.body.dataset.tapeIntroPhase = '';
      }
    }
  }, [corruptIntroPhase]);

  useEffect(() => {
    return () => {
      if (typeof document !== 'undefined' && document.body.dataset.tapeIntroPhase === 'standing_up') {
        document.body.dataset.tapeIntroPhase = '';
      }
    };
  }, []);
  // 独立录像带空间：已彻底移除推门入场过场、楼梯防火门与 1F 身后单元大门（保留过渡完成/清理接口兼容）
  const [doorTransition, setDoorTransition] = useState<DoorTransitionRuntime | null>(null);
  const [doorTransitionTick] = useState(0);
  const [doorTransitionAbortTick, setDoorTransitionAbortTick] = useState(0);
  const doorTransitionRef = useRef<DoorTransitionRuntime | null>(null);
  const doorTransitionTimerRef = useRef<number | null>(null);
  const [fpsSample, setFpsSample] = useState<{ fps: number; frameMs: number } | null>(null);
  const [warmupProgress, setWarmupProgress] = useState<{ percent: number; label: string }>(() => ({
    percent: 6,
    label: SCENE_WARMUP_STAGES[0].label,
  }));

  const handleSceneLoadProgress = useCallback((percent: number, label: string) => {
    setWarmupProgress((prev) =>
      prev.percent === percent && prev.label === label ? prev : { percent, label }
    );
  }, []);

  const handleSceneReady = useCallback(() => {
    setSceneReady(true);
  }, []);

  const handleFpsSample = useCallback((sample: { fps: number; frameMs: number }) => {
    setFpsSample((prev) =>
      prev && prev.fps === sample.fps && prev.frameMs === sample.frameMs ? prev : sample
    );
  }, []);

  const floorScenario = useMemo(
    () => buildFloorScenario(floorNumber, 0, activeFloor.meters),
    [floorNumber, activeFloor.meters]
  );
  const floorNote = useMemo(() => getStoryNoteForFloor(floorNumber), [floorNumber]);

  const lastTriggerIdRef = useRef<HorrorTriggerEvent['id'] | null>(null);
  const hasTriggeredOnceRef = useRef(false);
  const clearTriggerTimerRef = useRef<number | null>(null);
  const floorTransitionTimersRef = useRef<number[]>([]);
  // Stairwell curtain lifecycle. The 3D engine drives progress + completion (the curtain
  // only lifts once the new floor's geometry, shaders and first frame are ready); the shell
  // just enforces a minimum show time and a safety timeout so nobody is ever trapped.
  // Mirrors `floorTransition` synchronously: the engine's completion callback can fire
  // between React commits, so reading state from a ref avoids a one-frame stale read.
  const floorTransitionRef = useRef<FloorCurtainState | null>(null);
  /**
   * Last curtain snapshot, kept after `floorTransition` clears so the overlay can fade
   * out over the finished 3D frame instead of vanishing on a hard cut.
   */
  const lastCurtainSnapshotRef = useRef<FloorCurtainState | null>(null);
  if (floorTransition) lastCurtainSnapshotRef.current = floorTransition;
  const curtainSnapshot = floorTransition ?? lastCurtainSnapshotRef.current;
  const curtainShownAtRef = useRef(0);
  const curtainCompleteLatchRef = useRef(false);
  const curtainSafetyTimerRef = useRef<number | null>(null);

  /**
   * 收尾「推开防火门」演出：清掉兜底定时器并撤掉遮罩 / 隐藏状态。
   * 由 3D 引擎自然播完回报，或任意键 / 点击 / 死亡打断时调用；幂等。
   */
  const finishDoorTransition = useCallback((skipped: boolean) => {
    if (doorTransitionTimerRef.current !== null) {
      window.clearTimeout(doorTransitionTimerRef.current);
      doorTransitionTimerRef.current = null;
    }
    if (!doorTransitionRef.current) return;
    doorTransitionRef.current = null;
    setDoorTransition(null);
    document.body.dataset.doorTransition = 'done';
    document.body.dataset.doorTransitionEndedAt = String(Date.now());
    if (skipped) document.body.dataset.doorTransitionSkipped = '1';
  }, []);

  const handleDoorTransitionComplete = useCallback(() => {
    finishDoorTransition(false);
  }, [finishDoorTransition]);

  const showFloorCurtain = useCallback((next: FloorCurtainState) => {
    floorTransitionRef.current = next;
    curtainShownAtRef.current = Date.now();
    curtainCompleteLatchRef.current = false;
    setFloorTransition(next);
  }, []);

  const hideFloorCurtain = useCallback(() => {
    const ft = floorTransitionRef.current;
    floorTransitionRef.current = null;
    if (curtainSafetyTimerRef.current !== null) {
      window.clearTimeout(curtainSafetyTimerRef.current);
      curtainSafetyTimerRef.current = null;
    }
    if (!ft) return;
    setFloorTransition(null);
    setToast(
      ft.targetFloor >= MAX_FLOOR
        ? `已切入 ${ft.targetFloor}F 顶层天台「${ft.topologyTitle}」。查验总表并拉闸，结束这一夜的巡楼。`
        : `已切入 ${ft.targetFloor}F「${ft.topologyTitle}」。${ft.theme.tagline}`
    );
  }, []);

  const handleFloorSwapProgress = useCallback((percent: number, label: string) => {
    const ft = floorTransitionRef.current;
    if (!ft) return;
    // Monotonic only: a late stage report must never drag the bar backwards.
    if (percent < ft.progress.percent) return;
    if (ft.progress.percent === percent && ft.progress.label === label) return;
    const next = { ...ft, progress: { percent, label } };
    floorTransitionRef.current = next;
    setFloorTransition(next);
  }, []);

  const handleFloorSwapComplete = useCallback(() => {
    if (curtainCompleteLatchRef.current) return;
    curtainCompleteLatchRef.current = true;
    const elapsed = Date.now() - curtainShownAtRef.current;
    const wait = Math.max(0, CURTAIN_MIN_SHOW_MS - elapsed);
    floorTransitionTimersRef.current.push(window.setTimeout(hideFloorCurtain, wait));
  }, [hideFloorCurtain]);
  const corridorDwellSecRef = useRef(initialStress > 0.8 ? 40 : 0);
  const darknessSecRef = useRef(0);
  // Tracks continuous lit time since the last dark period, so brief flashlight
  // flickers don't reset the hallucination cadence back to its fast initial delay.
  const litRecoverySecRef = useRef(0);
  const batteryPercentRef = useRef<number>(gameStore.getState().batteryPercent);
  const collectedPickupIdsRef = useRef<Set<string>>(new Set());
  const lowBatAudioCountRef = useRef(0);
  const lowBatFlickerTimerRef = useRef<number | null>(null);
  const lastHallucinationIdRef = useRef<HallucinationEffectId | null>(null);
  const hasHallucinatedInDarkRef = useRef(false);
  const clearHallucinationTimerRef = useRef<number | null>(null);
  const triggerTimestampsRef = useRef<number[]>(initialStress > 0.8 ? [Date.now() - 1000] : []);
  const activeTriggerRef = useRef<ActiveHorrorTriggerState | null>(null);
  const activeTabooRef = useRef<ActiveRuleTaboo | null>(activeTaboo);
  const archiveStateRef = useRef<PersistentArchiveState>(archiveState);
  const flashlightOnRef = useRef(flashlightOn);
  const heartbeatStateRef = useRef<HeartbeatState>(gameStore.getState().heartbeat);
  /** 上一次写入 store 的心率快照，用于字段级去重（固定步长 20Hz 调用） */
  const heartbeatSnapshotRef = useRef<HeartbeatState | null>(null);
  const calmingRef = useRef(false);
  /** 禁忌横幅的显示签名，避免 20Hz step 每步都 setState */
  const tabooSignatureRef = useRef('');
  const acuteStressRef = useRef<number>(initialStress);
  const ghostGazeRef = useRef<number>(initialStress > 0.8 ? 0.95 : 0);
  const ghostDistanceRef = useRef<number>(initialStress > 0.8 ? 3.5 : Infinity);
  const isStationaryRef = useRef<boolean>(true);
  const isSprintingRef = useRef<boolean>(false);
  const cameraPitchRef = useRef<number>(PLAYER_SPAWN.pitch);
  const justStompedRef = useRef<boolean>(false);
  const cardiacOverloadSecRef = useRef<number>(0);
  const peakBpmRef = useRef<number>(gameStore.getState().heartbeat.bpm);
  const encounterCountRef = useRef<number>(0);
  const checkedMetersCountRef = useRef<number>(0);
  const gameOverFiredRef = useRef<boolean>(false);
  // ===== 死亡演出（突脸）调度：演出期间仍保持 phase='playing'，播完才 onCardiacArrest =====
  const pendingArrestSummaryRef = useRef<CardiacArrestSummary | null>(null);
  const deathFinalizedRef = useRef<boolean>(false);
  const deathFinalizeTimerRef = useRef<number | null>(null);
  const beatFlashTimerRef = useRef<number | null>(null);
  const footstepCountRef = useRef(0);
  const locationLabelRef = useRef<string>(activeFloor.topologyTitle);
  const hidingWardrobeIdRef = useRef<string | null>(null);
  const holdingBreathRef = useRef<boolean>(false);
  const breathStaminaRef = useRef<number>(1);
  const prevGhostModeRef = useRef<GhostBehaviorMode>('hidden');
  // Live player world position (pushed via player telemetry at ~10Hz; feeds battery replenish)
  const playerPosRef = useRef<{ x: number; z: number }>({
    x: PLAYER_SPAWN.x,
    z: PLAYER_SPAWN.z,
  });

  const isPrologueClimaxOpen = isPrologue && prologueState.step === 'climax';
  const isModalOverlayOpen =
    inspectingMeterId !== null ||
    activeStoryNote !== null ||
    floorTransition !== null ||
    (isPrologueClimaxOpen && !prologueJumpScarePlaying) ||
    fakeDeathVisible ||
    settingsOpen;
  const animateMeterDoor = inspectingMeterId !== null;
  const isCorruptIntroActive = corruptIntroPhase !== 'none';
  const isEnginePaused = paused || gameOver || runComplete || isModalOverlayOpen;
  const isSceneFrozen = isEnginePaused || !sceneReady || isCorruptIntroActive;
  const isWalkieSpeaking = useGameSelector((s) => s.walkieView !== null);
  const showPointerLockHint =
    !isSceneFrozen && doorTransition === null && pointerLockStatus.engaged && !pointerLockStatus.active;

  const handlePointerLockStateChange = useCallback(
    (locked: boolean, reason: 'acquired' | 'lost' | 'manual') => {
      setPointerLockStatus((prev) => {
        if (locked) {
          if (prev.active && prev.engaged) return prev;
          return { active: true, engaged: true };
        }
        if (reason === 'manual') {
          if (!prev.active && !prev.engaged) return prev;
          return { active: false, engaged: false };
        }
        // Unexpected loss (native Esc release / Alt-Tab / browser chrome):
        // keep the game running and surface a click-to-re-lock hint instead of pausing.
        if (!prev.active) return prev;
        return { active: false, engaged: prev.engaged };
      });
      if (locked) return;
      if (reason === 'manual') {
        // Double-click releases the mouse on purpose: pause and open settings.
        onPause();
        onOpenSettings?.();
        return;
      }
      // Native Esc / Alt-Tab / browser chrome loss. If a modal or pause overlay is
      // already holding the scene, do not stack another pause on top of it.
      if (!isSceneFrozen) {
        onPause();
      }
    },
    [isSceneFrozen, onPause, onOpenSettings]
  );

  const resumePatrol = useCallback(
    (shouldRequestPointerLock = true) => {
      onResume();
      if (!shouldRequestPointerLock) return;
      // The click/keypress that resumed is the user gesture Chromium needs for
      // pointer lock. Target the actual WebGL <canvas> inside the mount wrapper
      // (NOT the outer [data-testid="corridor-3d-canvas"] div, which would cause
      // Corridor3DScene's isPointerLocked() check to read false and immediately re-pause).
      try {
        const mountOrCanvas = document.querySelector<HTMLElement>(
          '[data-testid="corridor-3d-canvas"]'
        );
        const canvas =
          mountOrCanvas instanceof HTMLCanvasElement
            ? mountOrCanvas
            : mountOrCanvas?.querySelector('canvas');
        const req = canvas?.requestPointerLock?.();
        if (req && typeof (req as Promise<void>).catch === 'function') {
          void (req as Promise<void>).catch(() => undefined);
        }
      } catch {
        // Drag-to-look fallback remains available.
      }
    },
    [onResume]
  );

  // Release pointer lock whenever any modal opens so the player immediately regains cursor control.
  useEffect(() => {
    if (isSceneFrozen && typeof document !== 'undefined' && document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  }, [isSceneFrozen]);

  useEffect(() => {
    return () => {
      if (prologueRetryTimerRef.current !== null) {
        window.clearTimeout(prologueRetryTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isPrologue) return;
    if (flashlightOn !== initialFlashlightRef.current && !prologueMovedOrLit) {
      setPrologueMovedOrLit(true);
    }
  }, [isPrologue, flashlightOn, prologueMovedOrLit]);

  useEffect(() => {
    if (!isPrologue) return;
    if (clipboardOpen) {
      prologueClipboardOpenedOnceRef.current = true;
    } else if (prologueClipboardOpenedOnceRef.current && !prologueClipboardSeen) {
      setPrologueClipboardSeen(true);
    }
  }, [isPrologue, clipboardOpen, prologueClipboardSeen]);

  useEffect(() => {
    setPrologueModalError(null);
  }, [inspectingMeterId]);

  useEffect(() => {
    if (!isPrologue) return;
    setPrologueState((prev) => {
      const next = advancePrologueState(prev, {
        movedOrToggledFlashlight: prologueMovedOrLit,
        clipboardSeen: prologueClipboardSeen,
        openDoorIds,
        checkedMeterIds,
        powerRestored,
        collectedKeyIds,
        hidingWardrobeId,
        ghostMode: prologueGhostMode,
        inspectingMeterId,
      });
      if (next.shouldRespawnWardrobeStalkGhost) {
        setScriptedPursuitRequest((req) => ({
          tick: req.tick + 1,
          mode: 'wardrobe_stalk',
          wardrobeId: hidingWardrobeId,
        }));
        ambientAudio.playHorrorTrigger('opera_whisper_flicker');
        setToast(
          '门缝外又飘来戏腔——她寻着气味折回来了！按住 [Space] 屏息，熄掉手电等她离开！'
        );
      } else if (next.shouldSpawnPursuitGhost) {
        setScriptedPursuitRequest((req) => ({
          tick: req.tick + 1,
          mode: 'pursuing',
          wardrobeId: null,
        }));
        ambientAudio.playHorrorTrigger('opera_whisper_flicker');
        setToast(
          '警报：404 门轴一响，西廊深处飘来戏腔——快冲进右手边的「6F 404 廊储物铁柜」按 [E] 躲避！'
        );
      } else if (next.pursuitGhostMissed && !prev.pursuitGhostMissed) {
        setToast(
          '女鬼暂时隐入暗处，但戏腔未散——去 404 门外右手边储物铁柜按 [E] 躲避屏息（或直接进 404 查电表）。'
        );
      }
      const unchanged =
        next.step === prev.step &&
        next.movedOrLit === prev.movedOrLit &&
        next.clipboardSeen === prev.clipboardSeen &&
        next.waterDoorOpened === prev.waterDoorOpened &&
        next.waterMeterChecked === prev.waterMeterChecked &&
        next.breakerPulled === prev.breakerPulled &&
        next.fireDoorOpened === prev.fireDoorOpened &&
        next.fireMeterChecked === prev.fireMeterChecked &&
        next.key404Collected === prev.key404Collected &&
        next.door404Opened === prev.door404Opened &&
        next.pursuitGhostSpawned === prev.pursuitGhostSpawned &&
        next.pursuitGhostActiveOnce === prev.pursuitGhostActiveOnce &&
        next.pursuitGhostMissed === prev.pursuitGhostMissed &&
        next.hidInCorridorWardrobe === prev.hidInCorridorWardrobe &&
        next.hidingInCorridorWardrobe === prev.hidingInCorridorWardrobe &&
        next.witnessedWardrobeStalk === prev.witnessedWardrobeStalk &&
        next.survivedWardrobeStalk === prev.survivedWardrobeStalk &&
        next.shouldSpawnPursuitGhost === prev.shouldSpawnPursuitGhost &&
        next.shouldRespawnWardrobeStalkGhost === prev.shouldRespawnWardrobeStalkGhost &&
        next.wardrobeRespawnPending === prev.wardrobeRespawnPending;
      return unchanged ? prev : next;
    });
  }, [
    isPrologue,
    prologueMovedOrLit,
    prologueClipboardSeen,
    openDoorIds,
    checkedMeterIds,
    powerRestored,
    collectedKeyIds,
    hidingWardrobeId,
    prologueGhostMode,
    inspectingMeterId,
  ]);

  useEffect(() => {
    activeTabooRef.current = activeTaboo;
  }, [activeTaboo]);

  useEffect(() => {
    archiveStateRef.current = archiveState;
  }, [archiveState]);

  useEffect(() => {
    if (!isPrologue && floorNumber > archiveStateRef.current.maxFloorReached) {
      const nextArch = { ...archiveStateRef.current, maxFloorReached: floorNumber };
      archiveStateRef.current = nextArch;
      saveArchiveState(nextArch);
      setArchiveState(nextArch);
    }
  }, [floorNumber, isPrologue]);

  const unlockAnomaly = useCallback((anomalyId: number | null) => {
    if (anomalyId === null) return;
    const { next, isNew } = unlockAnomalyInArchive(archiveStateRef.current, anomalyId);
    if (isNew) {
      archiveStateRef.current = next;
      saveArchiveState(next);
      setArchiveState(next);
    }
  }, []);

  const unlockStoryNote = useCallback((noteId: string) => {
    const { next, isNew } = unlockNoteInArchive(archiveStateRef.current, noteId);
    if (isNew) {
      archiveStateRef.current = next;
      saveArchiveState(next);
      setArchiveState(next);
    }
  }, []);

  // ===== 所长对讲机 =====
  /** 把引擎一步的结果写回 ref；有离散事件时才更新 HUD 视图并配音效 */
  const applyWalkieResult = useCallback(
    (res: WalkieStepResult) => {
      walkieRef.current = res.state;
      if (res.events.length === 0) return;
      gameStore.setState({ walkieView: res.view });
      for (const evt of res.events) {
        if (evt.type === 'line_start' && evt.lineIndex === 0) {
          if (WALKIE_SCRIPT[evt.beatId].coughBefore) ambientAudio.playCoughBehindDoor();
          ambientAudio.playWalkieSquelch(true);
        } else if (evt.type === 'response_start') {
          ambientAudio.playWalkieSquelch(true);
        } else if (evt.type === 'beat_end') {
          ambientAudio.playWalkieSquelch(false);
        }
      }
    },
    [gameStore]
  );

  const queueWalkie = useCallback((beatId: WalkieBeatId, delaySec = 0) => {
    walkieRef.current = queueWalkieBeat(walkieRef.current, beatId, delaySec);
  }, []);

  /** 玩家按 1/2/3 回应；选项没弹出或按键不匹配时返回 false */
  const replyWalkie = useCallback(
    (key: string): boolean => {
      const res = chooseWalkieReply(walkieRef.current, key);
      if (res.events.length === 0) return false;
      applyWalkieResult(res);
      return true;
    },
    [applyWalkieResult]
  );

  // 开场白：进楼约 5 秒后，所长的第一通呼叫（老周序章期间不播；从检查点恢复则播对应楼层呼叫）
  useEffect(() => {
    if (isPrologue) return;
    if (initialCheckpoint && initialCheckpoint.floorNumber >= 2) {
      queueWalkie(`floor_${initialCheckpoint.floorNumber}` as WalkieBeatId, 3.5);
      return;
    }
    queueWalkie('start', 5);
  }, [queueWalkie, isPrologue, initialCheckpoint]);

  /**
   * 结束这一夜并结算结局：7F 楼梯间交单，或在全楼总表上签字。
   * 图鉴（异常 / 笔记 / 结局）照常跨周目累计，结局本身只看本周目。
   */
  const finishPatrol = useCallback(
    (kind: EndingKind) => {
      if (runCompleteRef.current) return;
      runCompleteRef.current = true;
      document.body.dataset.runComplete = '1';
      clearRunCheckpoint();
      setActiveCheckpoint(null);
      onCheckpointChange?.(null);
      const finalNotes = collectedNoteIds.length;
      const updatedArchive = recordRunCompletionInArchive(archiveStateRef.current, kind, MAX_FLOOR);
      archiveStateRef.current = updatedArchive;
      saveArchiveState(updatedArchive);
      setArchiveState(updatedArchive);
      setFinalNoteCount(finalNotes);
      setEndingKind(kind);
      setRunComplete(true);
      gameStore.setState({ walkieView: null });
      walkieRef.current = { ...walkieRef.current, phase: 'idle', beat: null, lines: [], queue: [] };
      if (kind === 'hidden') {
        ambientAudio.playHorrorTrigger('meter_arc_jolt');
      } else {
        ambientAudio.playSignCheck();
      }
      setToast(getEndingToast(kind));
    },
    [gameStore, collectedNoteIds.length, onCheckpointChange]
  );

  const handleTrigger3DJumpScare = useCallback(() => {
    setPrologueJumpScarePlaying(true);
    ambientAudio.playPrologue3DJumpScare();
  }, []);

  const handlePrologueJumpScareComplete = useCallback(() => {
    setPrologueJumpScarePlaying(false);
    setPrologueShowAftermath(true);
  }, []);

  const handlePlayerTelemetry = useCallback((payload: PlayerTelemetryPayload) => {
    cameraPitchRef.current = payload.pitch;
    isStationaryRef.current = payload.isStationary;
    isSprintingRef.current = payload.isSprinting;
    playerPosRef.current.x = payload.x;
    playerPosRef.current.z = payload.z;
    // Throttled at the source (100ms) — but only re-render when the visible values actually change
      setSprintStamina((prev) => {
      const rounded = Math.round(payload.stamina);
      return prev === rounded ? prev : rounded;
    });
      setIsSprinting((prev) => (prev === payload.isSprinting ? prev : payload.isSprinting));
  }, []);

  useEffect(() => {
    checkedMetersCountRef.current = checkedMeterIds.length;
  }, [checkedMeterIds.length]);

  useEffect(() => {
    tutorialStateRef.current = tutorialState;
  }, [tutorialState]);

  useEffect(() => {
    if (tutorialPrevStepRef.current !== tutorialStep) {
      tutorialPrevStepRef.current = tutorialStep;
      tutorialStepShownAtRef.current = Date.now();
    }
    if (tutorialStep !== 'judge_meter') return;
    const remainingMs = Math.max(0, 4500 - (Date.now() - tutorialStepShownAtRef.current));
    const timer = window.setTimeout(() => setTutorialStepTick((tick) => tick + 1), remainingMs);
    return () => window.clearTimeout(timer);
  }, [tutorialStep]);

  // ===== Tutorial progression: derive next step from live floor state =====
  useEffect(() => {
    setTutorialState((prev) => {
      if (prev.step === 'done') return prev;
      if (prev.step === 'judge_meter' && Date.now() - tutorialStepShownAtRef.current < 4500) {
        return prev;
      }
      const next = advanceTutorial(prev, {
        floorNumber,
        checkedMeters: checkedMeterIds.length,
        totalMeters: activeFloor.meters.length,
        checkedMeterIds,
        flaggedMeterIds: flaggedAnomalyMeterIds,
        openedMeterId: inspectingMeterId,
        zoneId: tutorialZoneId,
        powerRestored,
        hasBreaker: Boolean(activeFloor.breaker),
        ghostEncountered: tutorialGhostTriggeredRef.current,
        redLightSeen: tutorialGhostTriggeredRef.current,
      });
      if (next.step === 'done') {
        saveTutorialCompleted();
      }
      saveTutorialState(next);
      return next;
    });
  }, [
    floorNumber,
    checkedMeterIds,
    flaggedAnomalyMeterIds,
    activeFloor.meters.length,
    inspectingMeterId,
    powerRestored,
    tutorialZoneId,
    activeFloor.breaker,
    tutorialStep,
    tutorialGhostTick,
    tutorialStepTick,
  ]);

  useEffect(() => {
    if (!tutorialInProgress || tutorialState.step !== 'ghost_rules') return;
    if (tutorialGhostTriggeredRef.current) return;
    setToast('教学演练：远处飘来一句戏腔，头顶灯色转暗红。按 [F] 关手电、站定；红光退去按 [Space] 跺脚。正篇里做错会真的死。');
    if (tutorialGhostTimerRef.current !== null) {
      window.clearTimeout(tutorialGhostTimerRef.current);
    }
    tutorialGhostTimerRef.current = window.setTimeout(() => {
      tutorialGhostTimerRef.current = null;
      tutorialGhostTriggeredRef.current = true;
      setTutorialGhostTick((tick) => tick + 1);
    }, 5000);
    return () => {
      if (tutorialGhostTimerRef.current !== null) {
        window.clearTimeout(tutorialGhostTimerRef.current);
        tutorialGhostTimerRef.current = null;
      }
    };
  }, [tutorialInProgress, tutorialState.step]);

  // 已移除「请玩家多注意UI提示」破壁进场横幅，保持开场沉浸感
  useEffect(() => {
    setEntryBannerVisible(false);
  }, [entryBannerKey]);

  // 低频评估触发区：200ms 采样玩家位置，只在区域/距离明显变化时更新 React。
  // 这样既能做「走到表箱前弹提示」，又不会把 20Hz 位置写进组件状态。
  useEffect(() => {
    if (!tutorialInProgress || isSceneFrozen) {
      setTutorialZone((prev) => (prev === null ? prev : null));
      setTutorialZoneId((prev) => (prev === null ? prev : null));
      return;
    }

    let disposed = false;
    const evaluate = () => {
      if (disposed) return;
      const pose = getPlayerPose();
      const next = evaluateTutorialZone(tutorialStateRef.current, activeFloor, {
        floorNumber,
        checkedMeters: checkedMeterIds.length,
        totalMeters: activeFloor.meters.length,
        x: pose.x,
        z: pose.z,
      });
      if (!next) {
        setTutorialZone((prev) => (prev === null ? prev : null));
        setTutorialZoneId((prev) => (prev === null ? prev : null));
        return;
      }
      setTutorialZone((prev) =>
        prev &&
        prev.zoneId === next.zoneId &&
        Math.abs(prev.distanceM - next.distanceM) < 0.08
          ? prev
          : next
      );
      setTutorialZoneId((prev) => (prev === next.zoneId ? prev : next.zoneId));
    };

    evaluate();
    const timer = window.setInterval(evaluate, 200);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [
    tutorialInProgress,
    isSceneFrozen,
    activeFloor,
    floorNumber,
    checkedMeterIds.length,
  ]);

  // ===== Stomp full-screen warm flash: bright snap then slow fade =====
  useEffect(() => {
    if (!stompTimestamp) return;
    setStompFlash(1);
    const raf = { id: 0 };
    const startMs = performance.now();
    const FLASH_TOTAL_MS = 1900;
    const animate = (now: number) => {
      const t = (now - startMs) / FLASH_TOTAL_MS;
      if (t >= 1) {
        setStompFlash(0);
        return;
      }
      // Fast attack (~80ms) then exponential decay — reads as a light-surge "pop"
      const attack = Math.min(1, (now - startMs) / 80);
      const decay = Math.pow(1 - t, 2.2);
      setStompFlash(Number((attack * decay).toFixed(3)));
      raf.id = window.requestAnimationFrame(animate);
    };
    raf.id = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(raf.id);
  }, [stompTimestamp]);

  const handleFootstep = useCallback(
    (variant: FootstepVariant) => {
      footstepCountRef.current += 1;
      document.body.dataset.lastFootstep = variant;
      document.body.dataset.footstepCount = String(footstepCountRef.current);
      if (isPrologue) {
        setPrologueMovedOrLit((prev) => (prev ? prev : true));
      }
    },
    [isPrologue]
  );

  const setHoldingBreath = useCallback(
    (next: boolean) => {
      if (holdingBreathRef.current === next) return;
      holdingBreathRef.current = next;
      gameStore.setState({ isHoldingBreath: next });
    },
    [gameStore]
  );

  useEffect(() => {
    hidingWardrobeIdRef.current = hidingWardrobeId;
    gameStore.setState({ hidingWardrobeId });
    if (!hidingWardrobeId) {
      setHoldingBreath(false);
    }
  }, [hidingWardrobeId, gameStore, setHoldingBreath]);

  useEffect(() => {
    if (isSceneFrozen) {
      setHoldingBreath(false);
    }
  }, [isSceneFrozen, setHoldingBreath]);

  const handleLocationChange = useCallback((loc: LocationTelemetryPayload) => {
    locationLabelRef.current = loc.label;
      setLocationInfo(loc);
  }, []);

  const totalMetersOnFloor = isPrologue
    ? activeFloor.meters.filter((meter) => meter.id !== 'meter-6f-601').length
    : activeFloor.meters.length;
  const prologueCheckedMeters = isPrologue
    ? checkedMeterIds.filter((meterId) => meterId !== 'meter-6f-601').length
    : checkedMeterIds.length;
  const allMetersChecked = (isPrologue ? prologueCheckedMeters : checkedMeterIds.length) >= totalMetersOnFloor;
  const ascendGate = canAscendFloor(
    checkedMeterIds.length,
    totalMetersOnFloor,
    Boolean(activeFloor.breaker),
    powerRestored
  );

  // ===== Dynamic battery layer: static floor layout + low-battery emergency respawns =====
  const allFloorBatteries = useMemo<BatteryPickupSpec[]>(
    () => [...activeFloor.batteries, ...respawnedPickups],
    [activeFloor.batteries, respawnedPickups]
  );
  const collectedBatteryIdSet = useMemo(
    () => new Set<string>([...collectedPickupIds, ...respawnedCollectedIds]),
    [collectedPickupIds, respawnedCollectedIds]
  );

  // ===== First-patrol tutorial hint & 3D Waypoint Beacon =====
  const tutorialHint = useMemo(
    () => (isPrologue ? null : getTutorialHint(tutorialState)),
    [isPrologue, tutorialState]
  );

  useEffect(() => {
    if (
      !tutorialInProgress ||
      tutorialState.step === 'basics' ||
      !tutorialHint ||
      !tutorialZone ||
      tutorialZone.zoneId !== tutorialHint.zoneId ||
      tutorialZone.distanceM > 2.5
    ) {
      return;
    }
    const key = `${tutorialState.step}:${tutorialZone.zoneId}`;
    if (tutorialZoneToastRef.current === key) return;
    tutorialZoneToastRef.current = key;
    setToast(
      `教学提示：已到「${tutorialHint.waypointLabel}」附近${
        tutorialHint.waypointKey ? ` · 按 [${tutorialHint.waypointKey}]` : ''
      }。`
    );
  }, [tutorialInProgress, tutorialState.step, tutorialHint, tutorialZone]);

  const prologueGuidance = useMemo(
    () => (isPrologue ? getPrologueGuidance(prologueState, activeFloor, openDoorIds) : null),
    [isPrologue, prologueState, activeFloor, openDoorIds]
  );
  const firstFloorWaypoint = useMemo(
    () =>
      !isPrologue && floorNumber === 1
        ? getTutorialWaypoint(tutorialState, activeFloor, powerRestored)
        : null,
    [isPrologue, floorNumber, tutorialState, activeFloor, powerRestored]
  );
  const activeWaypointTarget = isPrologue ? prologueGuidance?.waypoint ?? null : firstFloorWaypoint;
  const prologueSpawnOverride = useMemo(
    () => (isPrologue ? PROLOGUE_SPAWN : null),
    [isPrologue]
  );
  // 每层都是独立录像带空间：常规正篇直接用 activeFloor.spawn 出生，仅序章保留留宿间覆盖点
  const sceneSpawnOverride = isPrologue ? prologueSpawnOverride : null;
  const prologuePursuitSpawn = useMemo(
    () =>
      isPrologue && scriptedPursuitRequest.tick > 0
        ? {
            tick: scriptedPursuitRequest.tick,
            mode: scriptedPursuitRequest.mode,
            wardrobeId: scriptedPursuitRequest.wardrobeId,
            x: PROLOGUE_GHOST_PURSUIT_SPAWN.x,
            z: PROLOGUE_GHOST_PURSUIT_SPAWN.z,
          }
        : null,
    [isPrologue, scriptedPursuitRequest]
  );

  const activePickupId = hoveredPickupId ?? nearbyPickupId;
  const activePickup = activePickupId
    ? allFloorBatteries.find((p) => p.id === activePickupId) ?? null
    : null;
  const hasInteractionFocus = Boolean(
    nearbyMeterId ||
      nearbyInteractiveDoorId ||
      nearbyKeyId ||
      nearbyBreaker ||
      nearbyWardrobeId ||
      activePickupId ||
      nearbyNoteId ||
      nearbyDoorSuffix
  );
  const nearbyMeter = nearbyMeterId
    ? activeFloor.meters.find((m) => m.id === nearbyMeterId) ?? null
    : null;
  const nearbyNoteSpec = nearbyNoteId
    ? STORY_NOTES.find((n) => n.id === nearbyNoteId) ?? null
    : null;
  const nearbyInteractiveDoor = nearbyInteractiveDoorId
    ? activeFloor.doors.find((d) => d.id === nearbyInteractiveDoorId) ?? null
    : null;
  const nearbyFakeDoorAnchor = useMemo(() => {
    if (!nearbyDoorSuffix || nearbyInteractiveDoor) return null;
    const anchor = activeFloor.residentDoors.find((d) => d.unitSuffix === nearbyDoorSuffix);
    return anchor?.wall ? anchor : null;
  }, [nearbyDoorSuffix, nearbyInteractiveDoor, activeFloor.residentDoors]);
  const nearbyKey = nearbyKeyId
    ? activeFloor.keys.find((k) => k.id === nearbyKeyId) ?? null
    : null;
  const nearbyWardrobe = nearbyWardrobeId
    ? activeFloor.wardrobes.find((w) => w.id === nearbyWardrobeId) ?? null
    : null;
  const hidingWardrobe = hidingWardrobeId
    ? activeFloor.wardrobes.find((w) => w.id === hidingWardrobeId) ?? null
    : null;
  const heldKeyLabels = useMemo(
    () =>
      activeFloor.keys
        .filter((k) => collectedKeyIds.includes(k.id))
        .map((k) => k.label),
    [activeFloor.keys, collectedKeyIds]
  );
  const inspectingManifest = inspectingMeterId
    ? floorScenario.meters[inspectingMeterId] ?? null
    : null;
  const floorTheme = useMemo(() => getFloorTheme(floorNumber), [floorNumber]);
  const clockString = useMemo(() => formatClockForFloor(floorNumber), [floorNumber]);
  // 布尔切片：只有「电量归零 / 关灯」这一瞬间才重渲染，而不是每次电量下降
  const inDarkness = useGameSelector((s) => isPlayerInDarkness(flashlightOn, s.batteryPercent));
  /** 手电还有电（布尔切片：只在归零瞬间翻转） */
  const batteryAlive = useGameSelector((s) => s.batteryPercent > 0);
  useEffect(() => {
    if (hidingWardrobeId && flashlightOn && batteryAlive) {
      setToast('警告：柜内开灯会透出百叶门缝！请按 [F] 关灯！');
    }
  }, [hidingWardrobeId, flashlightOn, batteryAlive]);
  // 同上：只有跨过 15% 临界点才翻转
  const lowBatteryWarningRaw = useGameSelector((s) =>
    computeLowBatteryWarningState(s.batteryPercent, flashlightOn, 0).isWarningActive
  );
  const lowBatteryWarningActive =
    !isSceneFrozen && !clipboardOpen && !archiveOpen && lowBatteryWarningRaw;
  const remainingPickupsCount = Math.max(
    0,
    allFloorBatteries.length - collectedBatteryIdSet.size
  );

  useEffect(() => {
    activeTriggerRef.current = activeTrigger;
  }, [activeTrigger]);

  const recalcHeartbeat = useCallback(() => {
    const calmingNow =
      isStationaryRef.current && ghostGazeRef.current <= 0.12 && acuteStressRef.current > 0.08;
    const next = computeHeartbeatState({
      corridorElapsedSec: corridorDwellSecRef.current,
      triggerTimestampsMs: triggerTimestampsRef.current,
      nowMs: Date.now(),
      activeTriggerBoost: activeTriggerRef.current ? 1 : 0,
      flashlightOff: isPlayerInDarkness(flashlightOnRef.current, batteryPercentRef.current),
      acuteStress: acuteStressRef.current,
      ghostGazeIntensity: ghostGazeRef.current,
      isCalmingBreath: calmingNow,
    });
    heartbeatStateRef.current = next;
    if (next.bpm > peakBpmRef.current) {
      peakBpmRef.current = next.bpm;
    }
    // 直接写 store：HUD 各自订阅量化切片，本组件不因此重渲染。
    // 固定步长现在每秒调用 20 次，这里先做字段级去重，
    // 避免「新对象但数值全等」导致 20 次/秒的无意义通知与 dataset 写入。
    const prev = heartbeatSnapshotRef.current;
    const identical =
      prev !== null &&
      prev.bpm === next.bpm &&
      prev.tension === next.tension &&
      prev.level === next.level &&
      prev.volume === next.volume &&
      prev.intervalMs === next.intervalMs &&
      prev.isCriticalOverload === next.isCriticalOverload;
    if (!identical) {
      heartbeatSnapshotRef.current = next;
      gameStore.setState({ heartbeat: next });
    }
    if (calmingRef.current !== calmingNow) {
      calmingRef.current = calmingNow;
      gameStore.setState({ isCalmingBreath: calmingNow });
    }
    return next;
  }, [gameStore]);

  /**
   * 演出播完后真正进入静态结算框（幂等；跳过时会被提前调用）。
   */
  const finalizeDeath = useCallback(() => {
    if (deathFinalizedRef.current) return;
    deathFinalizedRef.current = true;
    if (deathFinalizeTimerRef.current !== null) {
      window.clearTimeout(deathFinalizeTimerRef.current);
      deathFinalizeTimerRef.current = null;
    }
    const summary = pendingArrestSummaryRef.current;
    pendingArrestSummaryRef.current = null;
    if (summary) setArrestSummary(summary);
    setDeathFx(null);
    document.body.dataset.deathFx = 'done';
    document.body.dataset.deathFxEndedAt = String(Date.now());
    onCardiacArrest();
  }, [onCardiacArrest]);

  /**
   * 统一死亡漏斗：所有死因共用同一段 0.6–1.2s 的突脸演出
   * （3D 鬼脸急推 + 花屏撕裂 + 红闪蜂鸣 + 白闪压黑 + 环境声骤停），
   * 播完才 onCardiacArrest 进入结算；期间任意按键/点击可跳过。
   * prefers-reduced-motion：只保留一次白闪（~0.24s）后直接结算。
   */
  const triggerDeath = useCallback(
    (cause: DeathCause, peakBpmOverride?: number, detail?: string) => {
      if (gameOverFiredRef.current) return;
      gameOverFiredRef.current = true;
      // 死亡若发生在进楼 / 换层推门演出中：立刻收场，把画面让给死亡突脸。
      if (doorTransitionRef.current) {
        setDoorTransitionAbortTick((t) => t + 1);
        finishDoorTransition(true);
      }
      setHoldingBreath(false);
      // 演出前先拆掉所有会挡镜头的状态：柜内视角、电表弹窗、禁忌红雾、惊吓花屏
      setHidingWardrobeId(null);
      gameStore.setState({ hidingWardrobeId: null, isHoldingBreath: false });
      setInspectingMeterId(null);
      setActiveTrigger(null);
      activeTriggerRef.current = null;
      activeTabooRef.current = null;
      setActiveTaboo(null);
      setActiveHallucination(null);

      const updatedArchive = recordDeathInArchive(archiveStateRef.current, floorNumber);
      archiveStateRef.current = updatedArchive;
      saveArchiveState(updatedArchive);
      setArchiveState(updatedArchive);

      pendingArrestSummaryRef.current = {
        elapsedSec: corridorDwellSecRef.current,
        metersChecked: checkedMetersCountRef.current,
        totalMeters: totalMetersOnFloor,
        peakBpm: Math.max(peakBpmRef.current, peakBpmOverride ?? heartbeatStateRef.current.bpm),
        encounters: encounterCountRef.current,
        zoneName: locationLabelRef.current,
        cause,
        detail,
      };

      // 声音骤停：环境电流底噪瞬间掐断，余下交给死亡演出
      ambientAudio.stop();
      // 蜂鸣/红闪并入演出本身（不再弹 toast 打断）
      if (cause === 'rule_violation') {
        ambientAudio.playRuleViolationBuzz();
      }

      const prefersReduced =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const mode: DeathFxMode = prefersReduced ? 'flash' : 'full';
      document.body.dataset.deathCause = cause;
      document.body.dataset.deathFx = mode === 'full' ? 'active' : 'flash';
      document.body.dataset.deathFxStartedAt = String(Date.now());
      setDeathFx({ cause, mode, startedAt: Date.now() });
      if (mode === 'full') {
        setDeathScareTick((t) => t + 1);
      }
      if (mode === 'full' && cause === 'rule_violation') {
        // 白闪落下的一瞬接一声心电拉直，把「签错必死」钉死
        window.setTimeout(() => ambientAudio.playCardiacFlatline(), 640);
      }
      if (deathFinalizeTimerRef.current !== null) {
        window.clearTimeout(deathFinalizeTimerRef.current);
      }
      deathFinalizeTimerRef.current = window.setTimeout(
        () => finalizeDeath(),
        mode === 'full' ? DEATH_FX_TOTAL_MS : DEATH_FX_REDUCED_MS
      );
    },
    [floorNumber, totalMetersOnFloor, gameStore, finalizeDeath, setHoldingBreath, finishDoorTransition]
  );

  // 结算前按任意键/点击 = 跳过剩余演出，直接进结算（带 160ms 防误触窗口）
  useEffect(() => {
    if (!deathFx) return;
    const trySkip = (e: Event) => {
      if (Date.now() - deathFx.startedAt < DEATH_FX_SKIP_GRACE_MS) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      document.body.dataset.deathFxSkipped = '1';
      finalizeDeath();
    };
    window.addEventListener('keydown', trySkip, true);
    window.addEventListener('pointerdown', trySkip, true);
    return () => {
      window.removeEventListener('keydown', trySkip, true);
      window.removeEventListener('pointerdown', trySkip, true);
    };
  }, [deathFx, finalizeDeath]);

  // 卸载（重开巡楼会按 sessionKey 重挂载）时清理演出计时器与 dataset 探针
  useEffect(() => {
    return () => {
      if (deathFinalizeTimerRef.current !== null) {
        window.clearTimeout(deathFinalizeTimerRef.current);
        deathFinalizeTimerRef.current = null;
      }
      delete document.body.dataset.deathFx;
      delete document.body.dataset.deathCause;
      delete document.body.dataset.deathFxSkipped;
      delete document.body.dataset.deathFxStartedAt;
      delete document.body.dataset.deathFxEndedAt;
    };
  }, []);

  const scheduleProloguePursuitRetry = useCallback((delayMs = 1700) => {
    if (prologueRetryTimerRef.current !== null) {
      window.clearTimeout(prologueRetryTimerRef.current);
    }
    prologueRetryTimerRef.current = window.setTimeout(() => {
      prologueRetryTimerRef.current = null;
      setScriptedPursuitRequest((req) => ({
        tick: req.tick + 1,
        mode: 'pursuing',
        wardrobeId: null,
      }));
    }, delayMs);
  }, []);

  const handleGhostCaughtPlayer = useCallback(() => {
    if (gameOverFiredRef.current) return;
    if (isPrologue) {
      ambientAudio.playGhostBeamSnap();
      acuteStressRef.current = 0.64;
      recalcHeartbeat();
      setToast('险些被她贴身抓住！快顺着红色路标冲进「6F 404 廊储物铁柜」按 [E] 躲起来！');
      scheduleProloguePursuitRetry(1600);
      return;
    }
    ambientAudio.playGhostBeamSnap();
    ambientAudio.playCardiacFlatline();
    triggerDeath('ghost_caught');
  }, [isPrologue, recalcHeartbeat, scheduleProloguePursuitRetry, triggerDeath]);

  const handleGhostBreachedWardrobe = useCallback(() => {
    if (gameOverFiredRef.current) return;
    if (isPrologue) {
      ambientAudio.playWardrobeBreach();
      setHidingWardrobeId(null);
      setHoldingBreath(false);
      gameStore.setState({ hidingWardrobeId: null, isHoldingBreath: false });
      acuteStressRef.current = 0.66;
      recalcHeartbeat();
      setPrologueState((prev) => ({
        ...prev,
        hidInCorridorWardrobe: false,
        hidingInCorridorWardrobe: false,
        witnessedWardrobeStalk: false,
        survivedWardrobeStalk: false,
      }));
      setToast(
        '屏息松早了被她猛地拽开柜门！稳住心神，重新钻回走廊储物铁柜并按住 [Space] 屏息撑到她离开！'
      );
      scheduleProloguePursuitRetry(1800);
      return;
    }
    ambientAudio.playWardrobeBreach();
    triggerDeath('wardrobe_breach');
  }, [
    isPrologue,
    gameStore,
    recalcHeartbeat,
    scheduleProloguePursuitRetry,
    setHoldingBreath,
    triggerDeath,
  ]);

  const handleGhostTelemetry = useCallback(
    (payload: GhostTelemetryPayload) => {
      if (gameOverFiredRef.current) return;
      // Preserve ?stress=1 test override if ghost hasn't manifested yet
      if (!(initialStress > 0.8 && payload.mode === 'hidden')) {
        ghostGazeRef.current = payload.gazeIntensity;
        ghostDistanceRef.current = payload.distance;
      }
      isStationaryRef.current = payload.isStationary;
      // 只把 2 位小数量化后的对视强度与模式写进 store（HUD 靠它们跨阈值提示）
      const quantizedGaze = Math.round(ghostGazeRef.current * 100) / 100;
      gameStore.setState({ ghostGazeLevel: quantizedGaze, ghostMode: payload.mode });

      const prevMode = prevGhostModeRef.current;
      prevGhostModeRef.current = payload.mode;
      if (isPrologue && payload.mode !== prevMode) {
        setPrologueGhostMode(payload.mode as GhostBehaviorMode);
      }

      if (payload.justManifested) {
        encounterCountRef.current += 1;
        setEncounterCount(encounterCountRef.current);
      }

      if (payload.mode === 'pursuing' && prevMode !== 'pursuing') {
        ambientAudio.playGhostPursuitStinger();
        setToast('危险：她追上来了！快冲进房门或钻进衣柜避险！');
      } else if (payload.mode === 'wardrobe_stalk' && prevMode !== 'wardrobe_stalk') {
        ambientAudio.playWardrobeSniff();
        setToast('她在木柜百叶门缝外停住了！按住 [Space] 屏息，切勿松手！');
      } else if (payload.justManifested) {
        ambientAudio.playGhostWhisper(0.86);
        setToast(
          payload.mode === 'corner_peek'
            ? '前方拐角探出一张苍白扭曲的脸——快移开视线，别直视她！'
            : '黑暗走廊深处浮现一道湿冷寿衣女鬼——心率正在飙升！'
        );
      } else if (payload.justLitSnap) {
        ambientAudio.playGhostBeamSnap();
        setToast('手电光扫过那道身影的瞬间，她猛地折颈转头盯住了你！');
      } else if (payload.justFlickerStepped) {
        ambientAudio.playGhostWhisper(0.96);
        setToast('灯光闪灭一瞬，那道苍白寿衣身影猛地逼近了一步！');
      }
    },
    [initialStress, gameStore, isPrologue]
  );

  useEffect(() => {
    flashlightOnRef.current = flashlightOn;
    recalcHeartbeat();
    if (!isPlayerInDarkness(flashlightOn, batteryPercentRef.current)) {
      // Reset is handled by the 1s dwell interval once the flashlight stays ON
      // for lightRecoverySec — check hasHallucinatedInDarkRef there. Here we just
      // dismiss any in-flight visual hallucination overlay the moment light returns.
      if (clearHallucinationTimerRef.current !== null) {
        window.clearTimeout(clearHallucinationTimerRef.current);
        clearHallucinationTimerRef.current = null;
      }
      setActiveHallucination(null);
    }
  }, [flashlightOn, recalcHeartbeat]);

  const collectBatteryById = useCallback(
    (pickupId: string) => {
      if (gameOverFiredRef.current) return false;
      const spec = allFloorBatteries.find((p) => p.id === pickupId);
      if (!spec || collectedBatteryIdSet.has(spec.id)) return false;

      if (respawnedPickups.some((p) => p.id === spec.id)) {
        // Emergency respawned battery: track separately so it never persists across floors
        setRespawnedCollectedIds((prev) => (prev.includes(spec.id) ? prev : [...prev, spec.id]));
      } else {
        collectedPickupIdsRef.current.add(spec.id);
        setCollectedPickupIds((prev) => (prev.includes(spec.id) ? prev : [...prev, spec.id]));
      }

      const restored = applyBatteryPickup(batteryPercentRef.current);
      batteryPercentRef.current = restored;
      gameStore.setState({ batteryPercent: restored });

      // Self-rescue bonus: picking up a spare battery calms panic & drops elevated BPM
      const prevStress = acuteStressRef.current;
      const relieved = applyBatteryCalmRelief(prevStress);
      acuteStressRef.current = relieved;
      if (relieved < prevStress) {
        cardiacOverloadSecRef.current = Math.max(0, cardiacOverloadSecRef.current - 1.2);
        setCardiacOverloadSec(cardiacOverloadSecRef.current);
      }

      setNearbyPickupId((prev) => (prev === spec.id ? null : prev));
      setHoveredPickupId((prev) => (prev === spec.id ? null : prev));
      ambientAudio.playBatteryPickup();
      const calmMsg = prevStress > 0.12 ? '，惊慌稍缓、心率回落' : '';
      setToast(`已拾取「${spec.label}」，电量恢复至 ${Math.round(restored)}%${calmMsg}。`);
      recalcHeartbeat();
      return true;
    },
    [allFloorBatteries, collectedBatteryIdSet, respawnedPickups, recalcHeartbeat]
  );

  const collectActiveBattery = useCallback(() => {
    const targetId = hoveredPickupId ?? nearbyPickupId;
    if (!targetId) return false;
    return collectBatteryById(targetId);
  }, [hoveredPickupId, nearbyPickupId, collectBatteryById]);

  const collectNearbyNote = useCallback(() => {
    if (!nearbyNoteId || gameOverFiredRef.current) return false;
    const note = STORY_NOTES.find((n) => n.id === nearbyNoteId);
    if (!note || collectedNoteIds.includes(note.id)) return false;

    setCollectedNoteIds((prev) => (prev.includes(note.id) ? prev : [...prev, note.id]));
    unlockStoryNote(note.id);
    setNearbyNoteId(null);
    ambientAudio.playPaperFlip();
    setActiveStoryNote(note);
    return true;
  }, [nearbyNoteId, collectedNoteIds, unlockStoryNote]);

  const collectNearbyKey = useCallback(() => {
    if (!nearbyKeyId || gameOverFiredRef.current) return false;
    const keySpec = activeFloor.keys.find((k) => k.id === nearbyKeyId);
    if (!keySpec || collectedKeyIds.includes(keySpec.id)) return false;

    setCollectedKeyIds((prev) => (prev.includes(keySpec.id) ? prev : [...prev, keySpec.id]));
    setNearbyKeyId(null);
    ambientAudio.playKeyPickup();
    setToast(`已拾取「${keySpec.label}」——${keySpec.description}`);
    return true;
  }, [nearbyKeyId, activeFloor.keys, collectedKeyIds]);

  const throwNearbyBreaker = useCallback(() => {
    if (gameOverFiredRef.current) return false;
    const target = activeFloor.breakers.find((b) => b.id === nearbyBreakerId) ?? null;
    if (!target) return false;

    const result = evaluateBreakerPull(activeFloor.breakers, pulledBreakerIds, target.id);
    if (result.outcome === 'already_pulled' || result.outcome === 'unknown_breaker') {
      return false;
    }

    if (result.outcome === 'out_of_order') {
      // 先拉了主闸：闸刀跳回不合闸，整层断电（按现有断电规则处理 —— 楼梯间断电闭锁不解锁，不新增死法）
      triggerFpAction('pull_breaker');
      ambientAudio.playBreakerThrow();
      acuteStressRef.current = Math.max(0, Math.min(1, acuteStressRef.current + 0.12));
      recalcHeartbeat();
      setToast(
        `「${target.label}」刚合上就「啪」地跳回——整层断电，楼梯间门禁纹丝不动。` +
          `先副后主：得先去拉「${result.missingBreakerLabel ?? '副闸'}」，再来合这把主闸。`
      );
      return true;
    }

    setPulledBreakerIds([...result.pulledIds]);
    triggerFpAction('pull_breaker');
    ambientAudio.playBreakerThrow();
    if (result.chainComplete) {
      setPowerRestored(true);
      setToast(
        `「${target.label}」已拉合！走廊应急绿灯亮起，安全出口铁门电磁锁已解除。`
      );
    } else {
      const next = nextBreakerInChain(activeFloor.breakers, result.pulledIds);
      setToast(
        `「${target.label}」已拉合。本层还有「${next?.label ?? '主闸'}」待拉——先副后主，两把都合上才能解除楼梯间门禁。`
      );
    }
    return true;
  }, [activeFloor.breakers, nearbyBreakerId, pulledBreakerIds, recalcHeartbeat, triggerFpAction]);

  const interactNearbyMeter = useCallback(() => {
    if (!nearbyMeterId || gameOverFiredRef.current) return false;
    const spec = activeFloor.meters.find((m) => m.id === nearbyMeterId);
    if (!spec) return false;

    if (isPrologue && spec.id === 'meter-6f-404') {
      if (prologueState.step !== 'inspect_404_climax' && prologueState.step !== 'climax') {
        ambientAudio.playRuleViolationBuzz();
        setToast('外头戏腔还没散干净——先按指引躲进「6F 404 廊储物铁柜」按住 [Space] 屏息避险！');
        return true;
      }
      ambientAudio.playHorrorTrigger('meter_arc_jolt');
      setOpenMeterIds((prev) => (prev.includes(spec.id) ? prev : [...prev, spec.id]));
      setPrologueState((prev) => ({ ...prev, step: 'climax' }));
      return true;
    }

    ambientAudio.playPaperFlip();
    setOpenMeterIds((prev) => (prev.includes(spec.id) ? prev : [...prev, spec.id]));
    setInspectingMeterId(spec.id);
    return true;
  }, [nearbyMeterId, activeFloor.meters, isPrologue, prologueState.step]);

  const interactNearbyDoor = useCallback(() => {
    if (!nearbyInteractiveDoorId || gameOverFiredRef.current) return false;
    const door = activeFloor.doors.find((d) => d.id === nearbyInteractiveDoorId);
    if (!door) return false;

    if (isPrologue && PROLOGUE_LOCKED_DISTRACTION_DOORS.includes(door.id)) {
      ambientAudio.playLockedDoorRattle();
      setToast('601 猫眼后有人屏着气往外窥看——今晚别节外生枝，跟着指引先查清疑点电表。');
      return true;
    }

    const isOpen = openDoorIds.includes(door.id);
    const isUnlocked = unlockedDoorIds.includes(door.id);
    const hasKey = door.lockedByKeyId ? collectedKeyIds.includes(door.lockedByKeyId) : true;
    const evalRes = evaluateDoorInteract(door, isOpen, isUnlocked, hasKey);

    // 门扇永远往玩家对面摆，所以这里用"远离玩家"的那个摆角做安全网：
    // 只有玩家正好跨在门洞平面上才会被拦（关门时人本来也站不进扇面里）。
    const doorGeometry = compiledDoorGeometry(door);
    const awaySign = doorSwingSignAwayFrom(
      doorGeometry,
      playerPosRef.current.x,
      playerPosRef.current.z
    );
    if (
      evalRes.action !== 'locked' &&
      isPointInDoorSweep(
        doorGeometry,
        playerPosRef.current.x,
        playerPosRef.current.z,
        door.openAngle * awaySign,
        PLAYER_RADIUS
      )
    ) {
      ambientAudio.playLockedDoorRattle();
      setToast('门扇扫掠区内有人——先退开半步再推门。');
      return true;
    }

    if (evalRes.action === 'locked') {
      ambientAudio.playLockedDoorRattle();
      setToast(evalRes.message);
      return true;
    }
    if (evalRes.action === 'unlock_and_open') {
      setUnlockedDoorIds((prev) => (prev.includes(door.id) ? prev : [...prev, door.id]));
      setOpenDoorIds((prev) => (prev.includes(door.id) ? prev : [...prev, door.id]));
      ambientAudio.playUnlockPadlock();
      if (door.isDoor404) {
        unlockAnomaly(4);
      }
      setToast(evalRes.message);
      return true;
    }
    if (evalRes.action === 'open') {
      setOpenDoorIds((prev) => (prev.includes(door.id) ? prev : [...prev, door.id]));
      ambientAudio.playDoorCreak(true);
      setToast(evalRes.message);
      return true;
    }
    setOpenDoorIds((prev) => prev.filter((id) => id !== door.id));
    ambientAudio.playDoorCreak(false);
    setToast(evalRes.message);
    return true;
  }, [
    nearbyInteractiveDoorId,
    activeFloor.doors,
    openDoorIds,
    unlockedDoorIds,
    collectedKeyIds,
    unlockAnomaly,
    isPrologue,
  ]);

  const toggleHideInWardrobe = useCallback(() => {
    if (gameOverFiredRef.current) return false;
    if (hidingWardrobeId) {
      setHidingWardrobeId(null);
      setHoldingBreath(false);
      gameStore.setState({ hidingWardrobeId: null, isHoldingBreath: false });
      ambientAudio.playWardrobeToggle(false);
      setToast('你轻手轻脚推开百叶柜门走了出来。');
      return true;
    }
    if (!nearbyWardrobeId) return false;
    const wb = activeFloor.wardrobes.find((w) => w.id === nearbyWardrobeId);
    if (!wb) return false;
    setHidingWardrobeId(wb.id);
    setHoldingBreath(false);
    gameStore.setState({ hidingWardrobeId: wb.id, isHoldingBreath: false });
    if (flashlightOnRef.current) {
      if (onSetFlashlight) onSetFlashlight(false);
      else onToggleFlashlight();
    }
    ambientAudio.playWardrobeToggle(true);
    setToast(`已藏身「${wb.label}」内，手电已自动熄灭——若她追至门外，按住 [Space] 屏息；再按 [E] 离开。`);
    return true;
  }, [
    hidingWardrobeId,
    nearbyWardrobeId,
    activeFloor.wardrobes,
    gameStore,
    setHoldingBreath,
    onSetFlashlight,
    onToggleFlashlight,
  ]);

  // ===== 交互决策：电表签字 / 拒签 / 敲门 / 主交互 E =====
  const handleMeterDecision = useCallback(
    (decision: MeterDecision) => {
      if (!inspectingMeterId || gameOverFiredRef.current) return;
      if (
        isPrologue &&
        shouldTriggerPrologueFakeDeath({
          step: prologueState.step,
          meterId: inspectingMeterId,
          decision,
          alreadyPlayed: prologueFakeDeathDoneRef.current,
        })
      ) {
        prologueFakeDeathDoneRef.current = true;
        setFakeDeathVisible(true);
        setInspectingMeterId(null);
        setPrologueModalError(null);
        setToast('演练结束：这一笔若在正篇落下，会当场判死，没有重试。序章只替你挡一次，现在按守则 [Q] 标记异常。');
        return;
      }
      const manifest = floorScenario.meters[inspectingMeterId];
      if (!manifest) return;

      if (isPrologue) {
        const guard = validatePrologueMeterDecision(prologueState.step, inspectingMeterId, decision);
        if (!guard.allowed) {
          ambientAudio.playRuleViolationBuzz();
          if (guard.blockReason) {
            setPrologueModalError(guard.blockReason);
            setToast(guard.blockReason);
          }
          return;
        }
        setPrologueModalError(null);
      }

      // 在全楼总表上签字 = 隐藏结局「顶替」（电表弹窗里已做过二次确认）
      if (isHiddenEndingSign(manifest, decision)) {
        setInspectingMeterId(null);
        finishPatrol('hidden');
        return;
      }

      const result = evaluateMeterJudgment(manifest, decision);
      acuteStressRef.current = Math.max(0, Math.min(1, acuteStressRef.current + result.stressDelta));
      recalcHeartbeat();

      if (result.anomalyIdToUnlock !== null) {
        unlockAnomaly(result.anomalyIdToUnlock);
      }
      // On 5F–6F with forged black-stamp notice, refusing to be deceived unlocks anomaly #9!
      if (floorScenario.hasForgedNotice && manifest.isAnomalous && decision === 'flag') {
        unlockAnomaly(9);
      }

      // 签错必死（C 方案）：对异常电表落笔 = 当场判死，蜂鸣/红闪并入统一死亡演出，
      // 不弹预先 toast，也不给补救机会。
      if (result.lethal) {
        setInspectingMeterId(null);
        triggerDeath('rule_violation', undefined, manifest.label);
        return;
      }

      if (result.correct) {
        ambientAudio.playSignCheck();
      } else {
        ambientAudio.playRuleViolationBuzz();
        if (result.severity === 'violation') {
          encounterCountRef.current += 1;
          setEncounterCount(encounterCountRef.current);
        }
      }

      if (result.completed) {
        triggerFpAction('sign');
        // 所长对讲机：头一回签字、头一回标记异常、标记全楼总表，他都有话说（老周序章不播）
        if (!isPrologue) {
          queueWalkie(
            decision === 'flag'
              ? manifest.isMasterMeter
                ? 'master_flag'
                : 'first_flag'
              : 'first_meter',
            manifest.isMasterMeter ? 0.6 : 0.9
          );
        }
        const nextChecked = checkedMeterIds.includes(manifest.meterId)
          ? checkedMeterIds
          : [...checkedMeterIds, manifest.meterId];
        setCheckedMeterIds(nextChecked);
        if (decision === 'flag') {
          setFlaggedAnomalyMeterIds((prev) =>
            prev.includes(manifest.meterId) ? prev : [...prev, manifest.meterId]
          );
        }
        setInspectingMeterId(null);
        if (isPrologue) {
          setToast(
            decision === 'sign'
              ? '水表室正常分表已签字入账！顺手把墙边「6F 水表控制室总闸」按 [E] 拉上去。'
              : '603 狂转起火表已标记异常拒签！别忘了按 [E] 拾取脚边的「焦黑 404 铜钥匙」。'
          );
        } else if (nextChecked.length >= totalMetersOnFloor) {
          const pendingBreaker = nextBreakerInChain(activeFloor.breakers, pulledBreakerIds);
          const needBreakerHint =
            pendingBreaker
              ? `请再拉合「${pendingBreaker.label}」解除楼梯间断电闭锁！`
              : `请按墙面绿牌前往「${activeFloor.stairExit.label}」上楼！`;
          setToast(
            `${result.message} ${floorNumber}F 全部 ${totalMetersOnFloor} 处电表核验完毕，${needBreakerHint}`
          );
        } else {
          setToast(
            `${result.message}（本层进度 ${nextChecked.length}/${totalMetersOnFloor}）`
          );
        }
      } else {
        setToast(result.message);
      }
    },
    [
      inspectingMeterId,
      floorScenario,
      checkedMeterIds,
      totalMetersOnFloor,
      activeFloor.breaker,
      activeFloor.breakers,
      activeFloor.stairExit.label,
      powerRestored,
      pulledBreakerIds,
      floorNumber,
      recalcHeartbeat,
      unlockAnomaly,
      finishPatrol,
      queueWalkie,
      triggerDeath,
      isPrologue,
      prologueState.step,
      triggerFpAction,
    ]
  );

  const triggerFakeDoorImpulse = useCallback(
    (unitSuffix: string, kind: FakeDoorImpulseEvent['kind'], cameraShake?: number) => {
      fakeDoorImpulseSeqRef.current += 1;
      setFakeDoorImpulse({
        seq: fakeDoorImpulseSeqRef.current,
        unitSuffix,
        kind,
        cameraShake,
      });
    },
    []
  );

  const handleKnockDoor = useCallback(() => {
    if (!nearbyDoorSuffix || gameOverFiredRef.current || isSceneFrozen) return false;
    const targetSuffix = nearbyDoorSuffix;
    const matchedAnchor = activeFloor.residentDoors.find((d) => d.unitSuffix === targetSuffix);
    const isFakeDoor = Boolean(matchedAnchor?.wall && !nearbyInteractiveDoor);
    const knockCount = isFakeDoor ? (fakeDoorKnockCountsRef.current[targetSuffix] ?? 0) : 0;
    if (isFakeDoor) {
      fakeDoorKnockCountsRef.current[targetSuffix] = knockCount + 1;
    }

    const res = evaluateDoorKnock(
      targetSuffix,
      floorNumber,
      floorScenario.blackoutTargetUnit,
      blackoutVerified,
      { isFakeDoor, knockCount }
    );

    triggerFpAction('knock');
    ambientAudio.playKnockDoor();

    const isDelayedAtmosphericReaction =
      res.kind === 'knock_back' ||
      res.kind === 'door_thud' ||
      res.kind === 'footsteps_retreat' ||
      res.kind === 'radio_cutoff' ||
      res.kind === 'deadbolt_lock' ||
      (res.kind === 'scratching' && Boolean(res.delayMs));

    if (isDelayedAtmosphericReaction) {
      setToast(`你轻叩了三下 ${res.doorLabel} 木门……`);
      const timerId = window.setTimeout(() => {
        fakeDoorReactionTimersRef.current = fakeDoorReactionTimersRef.current.filter(
          (id) => id !== timerId
        );
        if (gameOverFiredRef.current) return;
        switch (res.kind) {
          case 'knock_back':
            ambientAudio.playKnockBackBehindDoor();
            break;
          case 'door_thud':
            ambientAudio.playDoorThudBehindDoor();
            break;
          case 'footsteps_retreat':
            ambientAudio.playFootstepsRetreatBehindDoor();
            break;
          case 'radio_cutoff':
            ambientAudio.playRadioCutoffBehindDoor();
            break;
          case 'scratching':
            ambientAudio.playScratchBehindDoor();
            break;
          case 'deadbolt_lock':
            ambientAudio.playDeadboltClickBehindDoor();
            break;
        }
        if (res.doorImpulse && res.doorImpulse !== 'none') {
          triggerFakeDoorImpulse(targetSuffix, res.doorImpulse, res.cameraShake);
        }
        if (res.anomalyIdToUnlock !== null) {
          unlockAnomaly(res.anomalyIdToUnlock);
        }
        acuteStressRef.current = Math.max(0, Math.min(1, acuteStressRef.current + res.stressDelta));
        recalcHeartbeat();
        setToast(res.message);
      }, res.delayMs ?? 520);
      fakeDoorReactionTimersRef.current.push(timerId);
      return true;
    }

    if (res.kind === 'cough_verified') {
      const coughTimer = window.setTimeout(() => {
        fakeDoorReactionTimersRef.current = fakeDoorReactionTimersRef.current.filter(
          (id) => id !== coughTimer
        );
        ambientAudio.playCoughBehindDoor();
      }, 360);
      fakeDoorReactionTimersRef.current.push(coughTimer);
      setBlackoutVerified(true);
      queueWalkie('blackout_ok', 1.5);
    } else if (res.kind === 'slam_404') {
      ambientAudio.playHorrorTrigger('door_404_hands');
      encounterCountRef.current += 1;
      setEncounterCount(encounterCountRef.current);
    } else if (res.kind === 'peephole_stare') {
      ambientAudio.playGhostWhisper(0.75);
      encounterCountRef.current += 1;
      setEncounterCount(encounterCountRef.current);
    }

    if (res.anomalyIdToUnlock !== null) {
      unlockAnomaly(res.anomalyIdToUnlock);
    }
    acuteStressRef.current = Math.max(0, Math.min(1, acuteStressRef.current + res.stressDelta));
    recalcHeartbeat();
    setToast(res.message);
    return true;
  }, [
    nearbyDoorSuffix,
    nearbyInteractiveDoor,
    activeFloor.residentDoors,
    isSceneFrozen,
    floorNumber,
    floorScenario.blackoutTargetUnit,
    blackoutVerified,
    unlockAnomaly,
    recalcHeartbeat,
    queueWalkie,
    triggerFakeDoorImpulse,
    triggerFpAction,
  ]);

  // Ascend to the next floor with brief stairwell transition curtain, or finish on 7F with one of three endings.
  const ascendGuardRef = useRef(0);
  const ascendFloor = useCallback(() => {
    if (isPrologue) {
      ambientAudio.playLockedDoorRattle();
      setToast('通往天台的铁门已被从外头反锁——跟着路标先把 404 室的电表查清！');
      return;
    }
    const now = Date.now();
    if (now - ascendGuardRef.current < 1600) return;
    ascendGuardRef.current = now;

    if (floorNumber >= MAX_FLOOR) {
      // 只算本周目：标记了全楼总表，且六页纸都带出来了，才是真结局
      const computedEnding = evaluateEnding({
        masterMeterFlagged: flaggedAnomalyMeterIds.includes(MASTER_METER_ID),
        thisRunNoteCount: collectedNoteIds.length,
      });
      finishPatrol(computedEnding);
      return;
    }

    const nextFloor = floorNumber + 1;

    // 先安全保存下一层 RunCheckpoint 与更新 maxFloorReached，再进入高清暗室换带桌
    if (onRequestFloorAdvanceTapeDesk) {
      const safeFloorBat = Math.max(55, Math.round(batteryPercentRef.current));
      batteryPercentRef.current = safeFloorBat;
      const savedCp = saveRunCheckpoint({
        floorNumber: nextFloor,
        thisRunNoteIds: [...collectedNoteIdsRef.current],
        batteryPercent: safeFloorBat,
        walkiePlayedBeatIds: [...walkieRef.current.playedBeatIds],
        walkieStanceCounts: { ...walkieRef.current.stanceCounts },
        savedAt: Date.now(),
      });
      setActiveCheckpoint(savedCp);
      onCheckpointChange?.(savedCp);

      if (nextFloor > archiveStateRef.current.maxFloorReached) {
        const nextArch = { ...archiveStateRef.current, maxFloorReached: nextFloor };
        archiveStateRef.current = nextArch;
        saveArchiveState(nextArch);
        setArchiveState(nextArch);
      }

      ambientAudio.playStairAscend();
      onRequestFloorAdvanceTapeDesk(floorNumber, nextFloor, savedCp);
      return;
    }

    const nextTheme = getFloorTheme(nextFloor);
    const nextCompiled = compileFloorLayout(nextFloor);
    ambientAudio.playStairAscend();
    queueWalkie(`floor_${nextFloor}` as WalkieBeatId, 3.5);
    showFloorCurtain({
      targetFloor: nextFloor,
      theme: nextTheme,
      clockString: formatClockForFloor(nextFloor),
      topologyTitle: nextCompiled.topologyTitle,
      progress: { percent: 3, label: `离开 ${floorNumber}F · 走向折返楼梯间` },
    });

    // Safety net: if the 3D engine never reports completion (context loss, build crash
    // before the try/catch, tab throttled) the curtain still lifts instead of trapping the player.
    const safety = window.setTimeout(hideFloorCurtain, CURTAIN_SAFETY_MS);
    curtainSafetyTimerRef.current = safety;
    floorTransitionTimersRef.current.push(safety);

    const tSwap = window.setTimeout(() => {
      const safeFloorBat = Math.max(55, Math.round(batteryPercentRef.current));
      batteryPercentRef.current = safeFloorBat;
      const savedCp = saveRunCheckpoint({
        floorNumber: nextFloor,
        thisRunNoteIds: [...collectedNoteIdsRef.current],
        batteryPercent: safeFloorBat,
        walkiePlayedBeatIds: [...walkieRef.current.playedBeatIds],
        walkieStanceCounts: { ...walkieRef.current.stanceCounts },
        savedAt: Date.now(),
      });
      setActiveCheckpoint(savedCp);
      onCheckpointChange?.(savedCp);

      setFloorNumber(nextFloor);
      setOpenMeterIds([]);
      setCheckedMeterIds([]);
      setFlaggedAnomalyMeterIds([]);
      setOpenDoorIds([]);
      setUnlockedDoorIds([]);
      setCollectedKeyIds([]);
      setPowerRestored(false);
      setPulledBreakerIds([]);
      setHidingWardrobeId(null);
      setHoldingBreath(false);
      breathStaminaRef.current = 1;
      prevGhostModeRef.current = 'hidden';
      hasTriggeredOnceRef.current = false;
      darknessSecRef.current = 0;
      litRecoverySecRef.current = 0;
      hasHallucinatedInDarkRef.current = false;
      gameStore.setState({
        batteryPercent: safeFloorBat,
        darknessSec: 0,
        hidingWardrobeId: null,
        isHoldingBreath: false,
        breathStamina: 1,
        ghostMode: 'hidden',
      });
      setNearbyInteractiveDoorId(null);
      setNearbyKeyId(null);
      setNearbyBreaker(false);
      setNearbyBreakerId(null);
      setNearbyWardrobeId(null);
      setBlackoutVerified(false);
      setInspectingMeterId(null);
      setNearbyMeterId(null);
      setNearbyNoteId(null);
      setNearbyDoorSuffix(null);
      setTriedFakeDoorSuffixes([]);
      setFakeDoorImpulse(null);
      fakeDoorKnockCountsRef.current = {};
      for (const id of fakeDoorReactionTimersRef.current) window.clearTimeout(id);
      fakeDoorReactionTimersRef.current = [];
      locationLabelRef.current = nextCompiled.topologyTitle;
      setLocationInfo({
        label: nextCompiled.topologyTitle,
        roomKey: null,
        isAtStairwell: false,
      });
      activeTabooRef.current = null;
      setActiveTaboo(null);
      collectedPickupIdsRef.current = new Set();
      setCollectedPickupIds([]);
      setNearbyPickupId(null);
      setHoveredPickupId(null);
      // Emergency respawned batteries never persist across floors; refresh their pool
      setRespawnedPickups([]);
      setRespawnedCollectedIds([]);
      batteryRespawnCooldownRef.current = 0;

      // Update persistent max floor reached
      if (nextFloor > archiveStateRef.current.maxFloorReached) {
        const nextArch = { ...archiveStateRef.current, maxFloorReached: nextFloor };
        archiveStateRef.current = nextArch;
        saveArchiveState(nextArch);
        setArchiveState(nextArch);
      }
    }, 450);

    floorTransitionTimersRef.current.push(tSwap);
  }, [
    floorNumber,
    collectedNoteIds.length,
    flaggedAnomalyMeterIds,
    finishPatrol,
    onCheckpointChange,
    onRequestFloorAdvanceTapeDesk,
    queueWalkie,
    showFloorCurtain,
    hideFloorCurtain,
  ]);

  // 通关连贯晕倒摔地退场演出：1F–6F 查完本层全部电表且拉合配电闸后，不再突兀硬切回录像带桌，
  // 而是播放 2.3s 第一人称眼前发黑→踉跄晕倒摔地→画面渐隐，结束后平滑回到暗室封存换带；
  // 7F 核验完含全楼总表在内的全部任务后同样先晕倒渐隐再进入三结局结算。
  const autoEjectedFloorRef = useRef<number | null>(null);
  const handleFloorExitCollapseComplete = useCallback(() => {
    if (gameOverFiredRef.current || runCompleteRef.current) return;
    setFloorExitCollapseActive(false);
    ascendFloor();
  }, [ascendFloor]);

  useEffect(() => {
    if (
      isPrologue ||
      !sceneReady ||
      paused ||
      introCovering ||
      gameOver ||
      runComplete ||
      inspectingMeterId !== null ||
      !ascendGate.allowed
    ) {
      return;
    }
    if (autoEjectedFloorRef.current === floorNumber) return;
    autoEjectedFloorRef.current = floorNumber;

    if (floorNumber >= MAX_FLOOR) {
      setToast('全楼总表与配电已核结……一阵晕眩袭来，眼前骤然发黑……');
    } else {
      setToast('本层任务已核清……双腿一软，意识在电流嗡鸣中坠入黑暗……');
    }
    try {
      ambientAudio.playRadioCutoffBehindDoor();
    } catch {
      // ignore audio unlock edge cases
    }

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      const timer = window.setTimeout(() => {
        if (gameOverFiredRef.current || runCompleteRef.current) return;
        ascendFloor();
      }, 650);
      return () => {
        window.clearTimeout(timer);
        if (!runCompleteRef.current && autoEjectedFloorRef.current === floorNumber) {
          autoEjectedFloorRef.current = null;
        }
      };
    }

    setFloorExitCollapseActive(true);
    return undefined;
  }, [
    isPrologue,
    sceneReady,
    paused,
    introCovering,
    gameOver,
    runComplete,
    inspectingMeterId,
    ascendGate.allowed,
    floorNumber,
    ascendFloor,
  ]);

  const handlePrimaryInteract = useCallback(() => {
    if (gameOverFiredRef.current) return;
    if (hidingWardrobeId) {
      toggleHideInWardrobe();
      return;
    }
    if (collectNearbyNote()) return;
    if (collectNearbyKey()) return;
    if (collectActiveBattery()) return;
    if (throwNearbyBreaker()) return;
    if (interactNearbyMeter()) return;
    if (interactNearbyDoor()) return;
    if (nearbyFakeDoorAnchor) {
      const suffix = nearbyFakeDoorAnchor.unitSuffix;
      const alreadyTried = triedFakeDoorSuffixes.includes(suffix);
      ambientAudio.playWoodDoorLockedRattle();
      triggerFakeDoorImpulse(suffix, 'rattle');
      if (!alreadyTried) {
        setTriedFakeDoorSuffixes((prev) => (prev.includes(suffix) ? prev : [...prev, suffix]));
      }
      setToast(formatFakeDoorLockedMessage(suffix, floorNumber, alreadyTried));
      return;
    }
    if (toggleHideInWardrobe()) return;
    const remaining = Math.max(0, totalMetersOnFloor - checkedMeterIds.length);
    if (remaining > 0) {
      setToast(
        `附近暂无可交互物件。本层尚余 ${remaining} 处电表，请沿走廊推开各房间门牌搜寻钥匙、电表与配电闸。`
      );
    } else if (nextBreakerInChain(activeFloor.breakers, pulledBreakerIds)) {
      setToast(
        `本层电表已全数核验，请前往拉合「${nextBreakerInChain(activeFloor.breakers, pulledBreakerIds)?.label}」完成通电封存！`
      );
    } else {
      setToast('本盘录像带即将封存退仓，返回暗室换下一层磁带。');
    }
  }, [
    hidingWardrobeId,
    toggleHideInWardrobe,
    collectNearbyNote,
    collectNearbyKey,
    collectActiveBattery,
    throwNearbyBreaker,
    interactNearbyMeter,
    interactNearbyDoor,
    nearbyFakeDoorAnchor,
    triedFakeDoorSuffixes,
    triggerFakeDoorImpulse,
    totalMetersOnFloor,
    checkedMeterIds.length,
    activeFloor.breakers,
    pulledBreakerIds,
    floorNumber,
  ]);

  const fireHorrorTrigger = useCallback(() => {
    if (
      isPrologue ||
      tutorialInProgress ||
      gameOverFiredRef.current ||
      isModalOverlayOpen ||
      hidingWardrobeIdRef.current
    ) return;
    const evt = pickNextHorrorEvent(lastTriggerIdRef.current, Math.random);
    lastTriggerIdRef.current = evt.id;
    hasTriggeredOnceRef.current = true;
    const now = Date.now();
    triggerTimestampsRef.current = [...triggerTimestampsRef.current, now];

    const nextActive: ActiveHorrorTriggerState = { event: evt, startedAt: now };
    activeTriggerRef.current = nextActive;
    setActiveTrigger(nextActive);
    encounterCountRef.current += 1;
    setEncounterCount(encounterCountRef.current);

    // Bridge random horror triggers into live playable Rule 3 & Rule 4 taboos!
    if (evt.id === 'red_light_surge' && !activeTabooRef.current && floorNumber < MAX_FLOOR) {
      const redTaboo = createRuleTaboo('red_light_freeze');
      activeTabooRef.current = redTaboo;
      setActiveTaboo(redTaboo);
      setToast('第三条【红灯屏息】触发！楼道声控灯泛起暗红——立刻按 [F] 关手电并站定不动！');
    } else if (
      evt.id === 'opera_whisper_flicker' &&
      !activeTabooRef.current &&
      floorNumber < MAX_FLOOR
    ) {
      const operaTaboo = createRuleTaboo('opera_look_down');
      activeTabooRef.current = operaTaboo;
      setActiveTaboo(operaTaboo);
      setToast('第四条【非礼勿视】触发！远处传来京剧青衣唱腔——立刻低头盯死脚下地砖！');
    } else {
      setToast(`【${locationLabelRef.current}】${evt.caption}`);
    }

    if (evt.id === 'door_404_hands') {
      unlockAnomaly(4);
    }

    ambientAudio.playHorrorTrigger(evt.id);
    recalcHeartbeat();

    if (clearTriggerTimerRef.current !== null) {
      window.clearTimeout(clearTriggerTimerRef.current);
    }
    clearTriggerTimerRef.current = window.setTimeout(() => {
      activeTriggerRef.current = null;
      setActiveTrigger(null);
      clearTriggerTimerRef.current = null;
      recalcHeartbeat();
    }, evt.durationMs);
  }, [recalcHeartbeat, isModalOverlayOpen, floorNumber, unlockAnomaly]);

  // Mirror gameplay state onto document.body.dataset for deterministic verification
  useEffect(() => {
    document.body.dataset.horrorTrigger = activeTrigger ? activeTrigger.event.id : 'idle';
    return () => {
      document.body.dataset.horrorTrigger = 'idle';
    };
  }, [activeTrigger]);

  // 心率三键由 store 直接写 DOM：2Hz 的心跳不再经过 React 渲染。
  // （键名与格式与旧实现完全一致，scripts/verify-fixes.mjs 依赖它们）
  useEffect(() => {
    const write = () => {
      const st = gameStore.getState();
      const hb = st.heartbeat;
      document.body.dataset.heartbeatBpm = String(hb.bpm);
      document.body.dataset.heartbeatVolume = hb.volume.toFixed(2);
      document.body.dataset.heartbeatLevel = hb.level;
      // scripts/verify-*.mjs 读取：暗处滞留秒（取整）
      document.body.dataset.darknessSec = String(Math.floor(st.darknessSec));
    };
    write();
    return gameStore.subscribe(write);
  }, [gameStore]);

  useEffect(() => {
    document.body.dataset.cardiacOverloadSec = cardiacOverloadSec.toFixed(2);
    return () => {
      delete document.body.dataset.cardiacOverloadSec;
    };
  }, [cardiacOverloadSec]);

  useEffect(() => {
    document.body.dataset.floor = String(floorNumber);
    document.body.dataset.location = locationInfo.label;
    document.body.dataset.metersChecked = String(checkedMeterIds.length);
    document.body.dataset.nearbyMeter = nearbyMeterId ?? 'none';
    document.body.dataset.nearbyDoor = nearbyInteractiveDoorId ?? 'none';
    document.body.dataset.nearbyKey = nearbyKeyId ?? 'none';
    document.body.dataset.nearbyBreaker = nearbyBreaker ? 'yes' : 'no';
    document.body.dataset.nearbyWardrobe = nearbyWardrobeId ?? 'none';
    document.body.dataset.hidingWardrobe = hidingWardrobeId ?? 'none';
    document.body.dataset.openDoors = String(openDoorIds.length);
    document.body.dataset.keysCollected = String(collectedKeyIds.length);
    document.body.dataset.powerRestored = powerRestored ? 'yes' : 'no';
    document.body.dataset.floorHorrorArmed = floorHorrorArmed ? 'yes' : 'no';
    document.body.dataset.hallucination = activeHallucination ? activeHallucination.id : 'none';
    document.body.dataset.lowBatteryWarning = lowBatteryWarningActive ? 'active' : 'idle';
    document.body.dataset.lowBatteryAudioCount = String(lowBatAudioCountRef.current);
    document.body.dataset.batteriesCollected = String(collectedPickupIds.length);
    document.body.dataset.nearbyPickup = nearbyPickupId ?? 'none';
    document.body.dataset.hoveredPickup = hoveredPickupId ?? 'none';
    return () => {
      delete document.body.dataset.floor;
      delete document.body.dataset.location;
      delete document.body.dataset.metersChecked;
      delete document.body.dataset.nearbyMeter;
      delete document.body.dataset.nearbyDoor;
      delete document.body.dataset.nearbyKey;
      delete document.body.dataset.nearbyBreaker;
      delete document.body.dataset.nearbyWardrobe;
      delete document.body.dataset.hidingWardrobe;
      delete document.body.dataset.openDoors;
      delete document.body.dataset.keysCollected;
      delete document.body.dataset.powerRestored;
      delete document.body.dataset.floorHorrorArmed;
      delete document.body.dataset.hallucination;
      delete document.body.dataset.battery;
      delete document.body.dataset.lowBatteryWarning;
      delete document.body.dataset.lowBatteryAudioCount;
      delete document.body.dataset.batteriesCollected;
      delete document.body.dataset.nearbyPickup;
      delete document.body.dataset.hoveredPickup;
    };
  }, [
    floorNumber,
    locationInfo.label,
    checkedMeterIds.length,
    nearbyMeterId,
    nearbyInteractiveDoorId,
    nearbyKeyId,
    nearbyBreaker,
    nearbyWardrobeId,
    hidingWardrobeId,
    openDoorIds.length,
    collectedKeyIds.length,
    powerRestored,
    floorHorrorArmed,
    activeHallucination,
    lowBatteryWarningActive,
    collectedPickupIds.length,
    nearbyPickupId,
    hoveredPickupId,
  ]);

  // ===== 固定步长游戏逻辑（1/20s，由 <Corridor3DScene> 的帧循环驱动）=====
  // 取代旧的 window.setInterval(…, 200)：
  //  - 逻辑速度与帧率解耦（60/30fps/软渲染一致）
  //  - 掉帧时最多追赶 5 步，多余时间丢弃
  //  - 处理器每次渲染重建到 ref，闭包始终读到最新的存档 / 楼层等低频状态
  const gameplayStepHandlerRef = useRef<(dtSec: number) => void>(() => {});
  const perSecondAccumRef = useRef(0);

  useEffect(() => {
    gameplayStepHandlerRef.current = (dtSec: number) => {
      const phase = gameOver || runComplete ? 'gameover' : paused ? 'paused' : 'playing';
      if (!canPlayHeartbeat(phase, clipboardOpen, archiveOpen) || isModalOverlayOpen) {
        return;
      }
      if (gameOverFiredRef.current) return;
      // 进楼 / 换层推门演出期间：冻结心跳、压力、禁忌与电量等固定步长逻辑，
      // 避免黑幕遮挡时偷偷推进死因；演出结束自动恢复。
      if (doorTransitionRef.current) return;

      // 所长对讲机：躲柜 / 犯禁忌 / 惊吓演出 / 心率过载期间整段通话原地冻结
      const walkieRes = stepWalkie(walkieRef.current, dtSec, {
        canAir:
          hidingWardrobeIdRef.current === null &&
          activeTabooRef.current === null &&
          activeTriggerRef.current === null &&
          cardiacOverloadSecRef.current <= 0.05,
      });
      if (walkieRes.events.length > 0) applyWalkieResult(walkieRes);
      else walkieRef.current = walkieRes.state;

      const isHidingNow = hidingWardrobeIdRef.current !== null;
      const prevBreath = breathStaminaRef.current;
      if (holdingBreathRef.current && isHidingNow) {
        breathStaminaRef.current = Math.max(0, prevBreath - 0.22 * dtSec);
        if (breathStaminaRef.current <= 0) {
          setHoldingBreath(false);
          setToast('屏息气力耗尽——你忍不住急促喘了一口气！');
        }
      } else if (prevBreath < 1) {
        breathStaminaRef.current = Math.min(1, prevBreath + 0.25 * dtSec);
      }
      if (breathStaminaRef.current !== prevBreath) {
        gameStore.setState({ breathStamina: breathStaminaRef.current });
      }

      let nextStress = advanceAcuteStress(acuteStressRef.current, {
        ghostGazeIntensity: ghostGazeRef.current,
        ghostDistance: ghostDistanceRef.current,
        activeTrigger: activeTriggerRef.current !== null,
        isStationary: isStationaryRef.current,
        inDarkness: isPlayerInDarkness(flashlightOnRef.current, batteryPercentRef.current),
        dtSec,
        isHiding: isHidingNow,
      });

      // Sprinting elevates heart rate slightly, adding tactical tension when fleeing
      if (isSprintingRef.current) {
        nextStress = Math.min(1, nextStress + 0.04 * dtSec);
      }

      // Advance active Rule 3 (Red-Light Freeze) or Rule 4 (Opera Look-Down) taboo
      if (activeTabooRef.current) {
        const tabooRes = stepRuleTaboo(activeTabooRef.current, {
          dtSec,
          flashlightOn: flashlightOnRef.current,
          isStationary: isStationaryRef.current,
          cameraPitchRad: cameraPitchRef.current,
          justStomped: justStompedRef.current,
          isHiding: isHidingNow,
        });
        justStompedRef.current = false;
        nextStress = Math.max(0, Math.min(1, nextStress + tabooRes.stressDelta));

        if (tabooRes.anomalyIdToUnlock !== null) {
          unlockAnomaly(tabooRes.anomalyIdToUnlock);
        }
        if (tabooRes.statusMessage) {
          setToast(tabooRes.statusMessage);
        }
        if (tabooRes.justResolved) {
          activeTabooRef.current = null;
          tabooSignatureRef.current = '';
          setActiveTaboo(null);
          ambientAudio.playSignCheck();
        } else {
          activeTabooRef.current = tabooRes.taboo;
          // 每 50ms 一步都会产出新对象；只按「类型|阶段|违规|进度%」变化才 setState，
          // 否则玩家站定躲禁忌时整棵树会以 20Hz 重渲染。
          const nextTaboo = tabooRes.taboo;
          const progressPercent =
            nextTaboo.requiredHoldSec > 0
              ? Math.round((nextTaboo.holdProgressSec / nextTaboo.requiredHoldSec) * 20) * 5
              : 0;
          const signature = `${nextTaboo.type}|${nextTaboo.phase}|${nextTaboo.isViolating}|${progressPercent}`;
          if (signature !== tabooSignatureRef.current) {
            tabooSignatureRef.current = signature;
            setActiveTaboo(nextTaboo);
          }
        }
      } else {
        justStompedRef.current = false;
      }

      acuteStressRef.current = isPrologue ? Math.min(0.68, nextStress) : nextStress;
      const liveHb = recalcHeartbeat();

      const overloadStep = isPrologue
        ? { overloadSec: 0, remainingSec: HEARTBEAT_CONFIG.lethalHoldSeconds, progress: 0, isCardiacArrest: false }
        : advanceCardiacOverload(cardiacOverloadSecRef.current, liveHb.bpm, dtSec);
      cardiacOverloadSecRef.current = overloadStep.overloadSec;
      setCardiacOverloadSec((prev) => (prev === overloadStep.overloadSec ? prev : overloadStep.overloadSec));

      if (overloadStep.isCardiacArrest) {
        ambientAudio.playCardiacFlatline();
        triggerDeath('cardiac_arrest', liveHb.bpm);
        return;
      }

      // ===== 每秒一次：走廊滞留 / 电量消耗 / 暗处累积 / 应急电池补给 =====
      perSecondAccumRef.current += dtSec;
      if (perSecondAccumRef.current < 1) return;
      perSecondAccumRef.current -= 1;

      corridorDwellSecRef.current += 1;

      const prevBat = batteryPercentRef.current;
      const rawNextBat = drainBattery(prevBat, flashlightOnRef.current, 1);
      const nextBat = isPrologue ? Math.max(35, rawNextBat) : rawNextBat;
      batteryPercentRef.current = nextBat;
      gameStore.setState({ batteryPercent: nextBat });

      if (prevBat > 0 && nextBat === 0 && flashlightOnRef.current) {
        ambientAudio.playBatteryDepleted();
        setToast('铁壳手电电池耗尽！楼层陷入漆黑，快沿支廊寻找散落的一号电池。');
      } else if (
        prevBat >= BATTERY_CONFIG.criticalThreshold &&
        nextBat < BATTERY_CONFIG.criticalThreshold &&
        nextBat > 0 &&
        flashlightOnRef.current
      ) {
        setToast('警告：手电电量低于 15%！灯丝剧烈闪烁，随时可能熄灭——快找备用电池！');
      } else if (
        prevBat > BATTERY_CONFIG.lowThreshold &&
        nextBat <= BATTERY_CONFIG.lowThreshold &&
        flashlightOnRef.current
      ) {
        setToast('手电电量不足，灯光开始发暗——留意各条支廊与拐角处的备用电池。');
      }

      const inDarkNow = isPlayerInDarkness(flashlightOnRef.current, nextBat);
      const nextDark = floorHorrorArmedRef.current
        ? advanceDarknessExposure(darknessSecRef.current, inDarkNow, 1)
        : 0;
      darknessSecRef.current = nextDark;
      gameStore.setState({ darknessSec: nextDark });
      // Track continuous lit time so a brief flashlight flicker cannot reset the
      // hallucination cadence back to its fast initial delay.
      if (!floorHorrorArmedRef.current) {
        litRecoverySecRef.current = 0;
        hasHallucinatedInDarkRef.current = false;
      } else {
        litRecoverySecRef.current = inDarkNow ? 0 : litRecoverySecRef.current + 1;
        if (
          litRecoverySecRef.current >= HALLUCINATION_CONFIG.lightRecoverySec &&
          hasHallucinatedInDarkRef.current
        ) {
          hasHallucinatedInDarkRef.current = false;
        }
      }
      recalcHeartbeat();

      // ===== Low-battery emergency battery replenish (anti-softlock) =====
      batteryRespawnCooldownRef.current = Math.max(0, batteryRespawnCooldownRef.current - 1);
      const respawnCtx = {
        batteryPercent: nextBat,
        playerX: playerPosRef.current.x,
        playerZ: playerPosRef.current.z,
        pickups: allFloorBatteries,
        collectedIds: collectedBatteryIdSet,
      };
      if (shouldReplenishBattery(respawnCtx, batteryRespawnCooldownRef.current)) {
        const anchors = activeFloor.slabs.map((s) => ({ x: s.centerX, z: s.centerZ }));
        const spawn = pickReplenishSpot(respawnCtx, { rng: Math.random, anchors });
        if (spawn) {
          batteryRespawnCooldownRef.current = BATTERY_REPLENISH_CONFIG.cooldownSec;
          setRespawnedPickups((prev) => [...prev, spawn.pickup]);
          setToast('拐角阴影里不知何时多了一节崭新的一号电池——循着微光去捡起来吧。');
        }
      }
    };
  });

  // 稳定引用：3D 场景不会因为 processor 重建而重挂载
  const handleFixedStep = useCallback(
    (dtSec: number) => gameplayStepHandlerRef.current(dtSec),
    []
  );


  // Corridor dwell timer + battery drainage + darkness exposure + dynamic heartbeat audio loop
  // （每秒逻辑已并入上面的固定步长处理器，这里只保留心跳音频调度）
  useEffect(() => {
    const phase = gameOver || runComplete ? 'gameover' : paused ? 'paused' : 'playing';
    if (!canPlayHeartbeat(phase, clipboardOpen, archiveOpen)) {
      return;
    }

    let cancelled = false;
    let beatTimerId = 0;

    const scheduleBeat = (initialDelayMs?: number) => {
      if (cancelled || gameOverFiredRef.current) return;
      const delay = initialDelayMs ?? heartbeatStateRef.current.intervalMs;
      beatTimerId = window.setTimeout(() => {
        if (cancelled || gameOverFiredRef.current) return;
        const live = recalcHeartbeat();
        ambientAudio.playHeartbeatPulse(live.volume, live.tension, live.lubDubGapMs);
        // 心跳脉冲只写 store：暗角组件订阅 beatFlashActive，本组件不重渲染。
        gameStore.setState({ lastHeartbeatAt: Date.now(), beatFlashActive: true });
        if (beatFlashTimerRef.current !== null) {
          window.clearTimeout(beatFlashTimerRef.current);
        }
        beatFlashTimerRef.current = window.setTimeout(() => {
          gameStore.setState({ beatFlashActive: false });
          beatFlashTimerRef.current = null;
        }, Math.min(260, live.lubDubGapMs + 85));
        scheduleBeat(live.intervalMs);
      }, delay);
    };

    scheduleBeat(600);

    return () => {
      cancelled = true;
      window.clearTimeout(beatTimerId);
    };
  }, [paused, gameOver, runComplete, clipboardOpen, archiveOpen, recalcHeartbeat]);

  // Low-battery (<15%) synchronized audio warning + visual flicker pulse scheduler
  useEffect(() => {
    if (!lowBatteryWarningActive) {
      setLowBatFlickerPulse(false);
      if (lowBatFlickerTimerRef.current !== null) {
        window.clearTimeout(lowBatFlickerTimerRef.current);
        lowBatFlickerTimerRef.current = null;
      }
      return;
    }

    let cancelled = false;
    let warnTimerId = 0;

    const triggerWarningPulse = () => {
      if (cancelled) return;
      const liveWarn = computeLowBatteryWarningState(
        batteryPercentRef.current,
        flashlightOnRef.current,
        performance.now() / 1000
      );
      if (!liveWarn.isWarningActive) {
        setLowBatFlickerPulse(false);
        return;
      }

      ambientAudio.playLowBatteryWarning(liveWarn.severity);
      lowBatAudioCountRef.current += 1;
      document.body.dataset.lowBatteryAudioCount = String(lowBatAudioCountRef.current);

      setLowBatFlickerPulse(true);
      if (lowBatFlickerTimerRef.current !== null) {
        window.clearTimeout(lowBatFlickerTimerRef.current);
      }
      const pulseMs = Math.round(160 + liveWarn.severity * 110);
      lowBatFlickerTimerRef.current = window.setTimeout(() => {
        if (!cancelled) {
          setLowBatFlickerPulse(false);
        }
        lowBatFlickerTimerRef.current = null;
      }, pulseMs);

      warnTimerId = window.setTimeout(triggerWarningPulse, liveWarn.warningIntervalMs);
    };

    warnTimerId = window.setTimeout(triggerWarningPulse, 140);

    return () => {
      cancelled = true;
      window.clearTimeout(warnTimerId);
      if (lowBatFlickerTimerRef.current !== null) {
        window.clearTimeout(lowBatFlickerTimerRef.current);
        lowBatFlickerTimerRef.current = null;
      }
      setLowBatFlickerPulse(false);
    };
  }, [lowBatteryWarningActive]);

  // Hallucination scheduler
  // 暗处秒数来自 store；这里只取「是否满足触发条件」的布尔值，
  // 因此每秒增长的 darknessSec 不会让本组件重渲染（只在跨过阈值时变一次）。
  const darknessHallucinationReady = useGameSelector((s) =>
    canTriggerHallucination(
      gameOver || runComplete ? 'gameover' : paused ? 'paused' : 'playing',
      clipboardOpen,
      archiveOpen,
      inDarkness,
      s.darknessSec
    )
  );
  const hallucinationEligible = floorHorrorArmed && darknessHallucinationReady;

  useEffect(() => {
    if (!hallucinationEligible) {
      if (clearHallucinationTimerRef.current !== null) {
        window.clearTimeout(clearHallucinationTimerRef.current);
        clearHallucinationTimerRef.current = null;
      }
      setActiveHallucination(null);
      return;
    }

    let cancelled = false;
    let nextTimerId = 0;

    const triggerEpisode = () => {
      if (cancelled) return;
      const effect = pickNextHallucinationEffect(lastHallucinationIdRef.current);
      lastHallucinationIdRef.current = effect.id;
      hasHallucinatedInDarkRef.current = true;

      setActiveHallucination(effect);
      setToast(effect.caption);
      ambientAudio.playHallucinationDistortion();

      if (clearHallucinationTimerRef.current !== null) {
        window.clearTimeout(clearHallucinationTimerRef.current);
      }
      clearHallucinationTimerRef.current = window.setTimeout(() => {
        if (cancelled) return;
        setActiveHallucination(null);
        clearHallucinationTimerRef.current = null;
        const nextDelay = computeNextHallucinationDelay(darknessSecRef.current);
        nextTimerId = window.setTimeout(triggerEpisode, nextDelay);
      }, effect.durationMs);
    };

    const initialDelay = hasHallucinatedInDarkRef.current
      ? computeNextHallucinationDelay(darknessSecRef.current)
      : Math.round(550 + Math.random() * 650);

    nextTimerId = window.setTimeout(triggerEpisode, initialDelay);

    return () => {
      cancelled = true;
      window.clearTimeout(nextTimerId);
      if (clearHallucinationTimerRef.current !== null) {
        window.clearTimeout(clearHallucinationTimerRef.current);
        clearHallucinationTimerRef.current = null;
      }
    };
  }, [hallucinationEligible]);

  // Zone-aware random-interval horror trigger scheduler
  useEffect(() => {
    const phase = gameOver || runComplete ? 'gameover' : paused ? 'paused' : 'playing';
    if (
      disableRandomTriggers ||
      tutorialInProgress ||
      !floorHorrorArmed ||
      !canScheduleHorrorTrigger(phase, clipboardOpen, archiveOpen)
    ) {
      return;
    }

    let cancelled = false;
    let scheduleId = 0;

    const scheduleNext = () => {
      if (cancelled) return;
      const delay = hasTriggeredOnceRef.current
        ? computeNextTriggerDelay(DEFAULT_TRIGGER_INTERVAL.minMs, DEFAULT_TRIGGER_INTERVAL.maxMs)
        : computeNextTriggerDelay(
            DEFAULT_TRIGGER_INTERVAL.initialMinMs,
            DEFAULT_TRIGGER_INTERVAL.initialMaxMs
          );

      scheduleId = window.setTimeout(() => {
        if (cancelled) return;
        fireHorrorTrigger();
        scheduleNext();
      }, delay);
    };

    scheduleNext();

    return () => {
      cancelled = true;
      window.clearTimeout(scheduleId);
    };
  }, [
    paused,
    gameOver,
    runComplete,
    clipboardOpen,
    archiveOpen,
    tutorialInProgress,
    floorHorrorArmed,
    fireHorrorTrigger,
  ]);

  useEffect(() => {
    return () => {
      if (clearTriggerTimerRef.current !== null) {
        window.clearTimeout(clearTriggerTimerRef.current);
      }
      if (beatFlashTimerRef.current !== null) {
        window.clearTimeout(beatFlashTimerRef.current);
      }
      if (clearHallucinationTimerRef.current !== null) {
        window.clearTimeout(clearHallucinationTimerRef.current);
      }
      floorTransitionTimersRef.current.forEach((id) => window.clearTimeout(id));
      floorTransitionTimersRef.current = [];
      delete document.body.dataset.lastFootstep;
      delete document.body.dataset.footstepCount;
      delete document.body.dataset.runComplete;
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 4200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const toggleMute = useCallback(() => {
    const nextMuted = !ambientAudio.isMuted();
    ambientAudio.setMuted(nextMuted);
    setMuted(nextMuted);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // 离散操作只认「按下」那一帧：长按产生的 repeat 不能连续交互/签字/跺脚；
      // 结算画面出现后更要整体冻结输入，避免再次触发 finishPatrol 刷归档统计。
      if (e.repeat || runComplete) return;
      // 推门演出期间键盘整体让位（捕获阶段的跳过监听已吞掉按键，这里是双保险）。
      if (doorTransitionRef.current) return;
      if (introCovering) return;
      if (gameOver) {
        if (e.key === 'Enter' || e.key.toLowerCase() === 'r') {
          e.preventDefault();
          onRestartPatrol();
        }
        return;
      }
      if (clipboardOpen || archiveOpen || isModalOverlayOpen || skipConfirmOpen) return;
      if (paused) {
        if (e.key === 'Escape' || e.key.toLowerCase() === 'p') {
          e.preventDefault();
          resumePatrol(e.key !== 'Escape');
        }
        return;
      }

      const lower = e.key.toLowerCase();
      const walkieReplyKey = resolveWalkieReplyKey(e);
      if (e.key === 'Escape' || lower === 'p') {
        e.preventDefault();
        onPause();
      } else if (lower === 'm') {
        e.preventDefault();
        toggleMute();
      } else if (lower === 'r') {
        if (nearbyDoorSuffix) {
          e.preventDefault();
          handleKnockDoor();
        }
      } else if (lower === ' ' || e.code === 'Space') {
        e.preventDefault();
        if (hidingWardrobeIdRef.current) {
          if (!e.repeat && breathStaminaRef.current > 0.04) {
            setHoldingBreath(true);
          }
          return;
        }
        // Normal player action: stomp to wake the sound-activated light (or purge Rule 3 await_stomp!).
        onStomp();
        ambientAudio.playStomp();
        if (
          activeTabooRef.current?.type === 'red_light_freeze' &&
          activeTabooRef.current.phase === 'await_stomp'
        ) {
          const resolved = stepRuleTaboo(activeTabooRef.current, {
            dtSec: 0.1,
            flashlightOn: flashlightOnRef.current,
            isStationary: true,
            cameraPitchRad: cameraPitchRef.current,
            justStomped: true,
            isHiding: false,
          });
          activeTabooRef.current = null;
          setActiveTaboo(null);
          acuteStressRef.current = Math.max(0, Math.min(1, acuteStressRef.current + resolved.stressDelta));
          recalcHeartbeat();
          if (resolved.anomalyIdToUnlock !== null) {
            unlockAnomaly(resolved.anomalyIdToUnlock);
          }
          ambientAudio.playSignCheck();
          if (resolved.statusMessage) setToast(resolved.statusMessage);
        } else {
          justStompedRef.current = true;
          setToast('你用力跺了一脚，远处头顶微弱的声控灯滋滋亮了一下。');
        }
      } else if (lower === 'e') {
        e.preventDefault();
        handlePrimaryInteract();
      } else if (walkieReplyKey) {
        // 所长对讲机的回应选项（支持奔跑按住 Shift 时的 Digit1/2/3 与小键盘 Numpad1/2/3）
        if (replyWalkie(walkieReplyKey)) e.preventDefault();
      } else if (lower === 'h') {
        // Player-facing HUD toggle (also exposed as an on-screen button).
        e.preventDefault();
        setDockCollapsed((prev) => !prev);
      } else if (import.meta.env.DEV && lower === 'g') {
        // Debug-only: force a horror trigger. Never compiled into production builds.
        e.preventDefault();
        fireHorrorTrigger();
      } else if (import.meta.env.DEV && lower === 'v') {
        // Debug-only: force the ghost to manifest ahead. Never in production builds.
        e.preventDefault();
        setForceGhostTick((t) => t + 1);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.code === 'Space') {
        setHoldingBreath(false);
      }
    };
    const onWindowBlur = () => {
      setHoldingBreath(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [
    paused,
    introCovering,
    gameOver,
    runComplete,
    clipboardOpen,
    archiveOpen,
    isModalOverlayOpen,
    skipConfirmOpen,
    nearbyDoorSuffix,
    onPause,
    resumePatrol,
    onRestartPatrol,
    onStomp,
    toggleMute,
    fireHorrorTrigger,
    handlePrimaryInteract,
    handleKnockDoor,
    recalcHeartbeat,
    unlockAnomaly,
    replyWalkie,
    setDockCollapsed,
    setHoldingBreath,
  ]);

  const overloadRemainingSec = Math.max(
    0,
    HEARTBEAT_CONFIG.lethalHoldSeconds - cardiacOverloadSec
  );
  const overloadRatio = Math.min(1, cardiacOverloadSec / HEARTBEAT_CONFIG.lethalHoldSeconds);
  const showCriticalOverloadBar =
    !isSceneFrozen &&
    (cardiacOverloadSec > 0.05 || gameStore.getState().heartbeat.isCriticalOverload);
  const showRuleTabooBanner =
    !isSceneFrozen && !showCriticalOverloadBar && activeTaboo !== null;
  const isLookingDownNow = cameraPitchRef.current <= OPERA_LOOK_DOWN_PITCH_RAD;

  const nearbyDoorState:
    | 'none'
    | 'open'
    | 'closed'
    | 'unlockable'
    | 'locked'
    | 'fake_disguised'
    | 'fake_locked' = useMemo(() => {
    if (nearbyInteractiveDoor) {
      if (openDoorIds.includes(nearbyInteractiveDoor.id)) return 'open';
      const isUnlocked = unlockedDoorIds.includes(nearbyInteractiveDoor.id);
      if (nearbyInteractiveDoor.lockedByKeyId && !isUnlocked) {
        return collectedKeyIds.includes(nearbyInteractiveDoor.lockedByKeyId) ? 'unlockable' : 'locked';
      }
      return 'closed';
    }
    if (nearbyFakeDoorAnchor) {
      return triedFakeDoorSuffixes.includes(nearbyFakeDoorAnchor.unitSuffix)
        ? 'fake_locked'
        : 'fake_disguised';
    }
    return 'none';
  }, [
    nearbyInteractiveDoor,
    nearbyFakeDoorAnchor,
    triedFakeDoorSuffixes,
    openDoorIds,
    unlockedDoorIds,
    collectedKeyIds,
  ]);

  const shortInteractPrompt = useMemo(
    () =>
      formatShortInteractPrompt({
        hidingWardrobe: Boolean(hidingWardrobe),
        nearbyNote: Boolean(nearbyNoteSpec),
        nearbyKey: Boolean(nearbyKey),
        nearbyBattery: Boolean(activePickup),
        nearbyBreakerUnpulled: Boolean(nearbyBreaker && nearbyBreakerId),
        nearbyMeter: Boolean(nearbyMeter),
        nearbyDoorState,
        nearbyDoorRequiredKey: nearbyInteractiveDoor?.requiredKeyLabel ?? null,
        nearbyWardrobe: Boolean(nearbyWardrobe),
        nearbyStairDoor: false,
        nearbyStairDoorOpen: false,
        nearbyEntranceDoor: false,
        nearbyEntranceDoorOpen: false,
        isAtStairwell: false,
        ascendAllowed: ascendGate.allowed,
        floorNumber,
        maxFloor: MAX_FLOOR,
      }),
    [
      hidingWardrobe,
      nearbyNoteSpec,
      nearbyKey,
      activePickup,
      nearbyBreaker,
      nearbyBreakerId,
      powerRestored,
      nearbyMeter,
      nearbyDoorState,
      nearbyInteractiveDoor?.requiredKeyLabel,
      nearbyWardrobe,
      ascendGate.allowed,
      floorNumber,
    ]
  );

  const primaryObjective = useMemo(
    () =>
      computePrimaryObjective({
        isPrologue,
        prologueStep: prologueState.step,
        prologueTitle: prologueGuidance?.title ?? null,
        prologueUrgent: prologueGuidance?.waypoint?.urgent,
        floorNumber,
        maxFloor: MAX_FLOOR,
        checkedMeters: isPrologue ? prologueCheckedMeters : checkedMeterIds.length,
        totalMeters: totalMetersOnFloor,
        collectedKeys: collectedKeyIds.length,
        totalKeys: activeFloor.keys.length,
        hasBreaker: Boolean(activeFloor.breaker),
        powerRestored,
        hasBlackoutTarget: Boolean(floorScenario.blackoutTargetUnit),
        blackoutVerified,
        ascendAllowed: ascendGate.allowed,
        isHiding: Boolean(hidingWardrobe),
      }),
    [
      isPrologue,
      prologueState.step,
      prologueGuidance?.title,
      prologueGuidance?.waypoint?.urgent,
      floorNumber,
      prologueCheckedMeters,
      checkedMeterIds.length,
      totalMetersOnFloor,
      collectedKeyIds.length,
      activeFloor.keys.length,
      activeFloor.breaker,
      powerRestored,
      floorScenario.blackoutTargetUnit,
      blackoutVerified,
      ascendGate.allowed,
      hidingWardrobe,
    ]
  );

  // 低频同步本层巡楼登记单给 Tab 夹板（仅在离散状态变化时触发，零高频重渲染）
  useEffect(() => {
    if (!onPatrolSummaryChange) return;
    onPatrolSummaryChange({
      floorNumber,
      maxFloor: MAX_FLOOR,
      clockString,
      locationLabel: locationInfo.label,
      topologyTitle: activeFloor.topologyTitle,
      checkedMeters: isPrologue ? prologueCheckedMeters : checkedMeterIds.length,
      totalMeters: totalMetersOnFloor,
      flaggedAnomalies: flaggedAnomalyMeterIds.length,
      collectedKeys: collectedKeyIds.length,
      totalKeys: activeFloor.keys.length,
      heldKeyLabels,
      breakerLabel:
        (nextBreakerInChain(activeFloor.breakers, pulledBreakerIds) ?? activeFloor.breaker)?.label ?? null,
      powerRestored,
      hasFloorNote: Boolean(floorNote),
      floorNoteCollected: Boolean(floorNote && collectedNoteIds.includes(floorNote.id)),
      floorNoteRoomLabel: activeFloor.storyNotePos?.roomLabel ?? null,
      blackoutTargetLabel: floorScenario.blackoutTargetUnit
        ? formatDoorLabel(floorScenario.blackoutTargetUnit, floorNumber)
        : null,
      blackoutVerified,
      hasForgedNotice: floorScenario.hasForgedNotice,
      totalNotesCollected: archiveState.collectedNoteIds.length,
      totalNotes: STORY_NOTES.length,
      unlockedAnomalies: archiveState.unlockedAnomalyIds.length,
      ascendAllowed: ascendGate.allowed,
    });
  }, [
    onPatrolSummaryChange,
    floorNumber,
    clockString,
    locationInfo.label,
    activeFloor.topologyTitle,
    activeFloor.keys.length,
    activeFloor.breaker?.label,
    activeFloor.breakers,
    pulledBreakerIds,
    activeFloor.storyNotePos?.roomLabel,
    isPrologue,
    prologueCheckedMeters,
    checkedMeterIds.length,
    totalMetersOnFloor,
    flaggedAnomalyMeterIds.length,
    collectedKeyIds.length,
    heldKeyLabels,
    powerRestored,
    floorNote,
    collectedNoteIds,
    floorScenario.blackoutTargetUnit,
    floorScenario.hasForgedNotice,
    blackoutVerified,
    archiveState.collectedNoteIds.length,
    archiveState.unlockedAnomalyIds.length,
    ascendGate.allowed,
  ]);

  const primaryPromptText = shortInteractPrompt?.label ?? null;

  const primaryPromptTestId = hidingWardrobe
    ? 'exit-wardrobe-prompt'
    : nearbyNoteSpec
      ? 'pickup-note-prompt'
      : nearbyKey
        ? 'pickup-key-prompt'
        : activePickup
          ? 'pickup-battery-prompt'
          : nearbyBreaker && activeFloor.breaker && !powerRestored
            ? 'pull-breaker-prompt'
            : nearbyMeter
              ? 'inspect-meter-prompt'
              : nearbyInteractiveDoor
                ? 'interact-door-prompt'
                : 'hide-wardrobe-prompt';

  // ===== JSX 渲染树：3D 场景、常驻氛围覆盖层、HUD 与各类弹窗 =====
  return (
    <>
      {/* Live Full-Viewport Multi-Room Modular 3D 1999 Residential Floor Scene.
          Deferred until Stage A enters `frozen_mosaic` so the 10s 1st-person cutscene runs
          with ZERO shader-compile / texture-upload lag! */}
      {allow3dMount && (
        <Corridor3DScene
          paused={isEnginePaused}
          suspendLoop={introCovering}
          corruptIntroPhase={corruptIntroPhase}
          onStandUpComplete={handleTapeIntroStandUpComplete}
          floorExitCollapseActive={floorExitCollapseActive}
          onFloorExitCollapseComplete={handleFloorExitCollapseComplete}
          onFloorExitCollapseAlpha={handleFloorExitCollapseAlpha}
          animateMeterDoor={animateMeterDoor}
          floorNumber={floorNumber}
          spawnOverride={sceneSpawnOverride}
          suppressRandomGhost={isPrologue || floorExitCollapseActive}
          pauseAmbientGhost={!isPrologue && (isWalkieSpeaking || !floorHorrorArmed || floorExitCollapseActive)}
        prologueJumpScareActive={prologueJumpScarePlaying}
        onPrologueJumpScareComplete={handlePrologueJumpScareComplete}
        deathScareTick={deathScareTick}
        doorTransitionTick={doorTransitionTick}
        doorTransitionMode={doorTransition?.mode ?? 'full'}
        doorTransitionAbortTick={doorTransitionAbortTick}
        onDoorTransitionComplete={handleDoorTransitionComplete}
        fakeDoorImpulse={fakeDoorImpulse}
        fpActionEvent={fpActionEvent}
        scriptedPursuitSpawn={prologuePursuitSpawn}
        flashlightOn={flashlightOn}
        openMeterIds={openMeterIds}
        checkedMeterIds={checkedMeterIds}
        openDoorIds={openDoorIds}
        unlockedDoorIds={unlockedDoorIds}
        collectedKeyIds={collectedKeyIds}
        powerRestored={powerRestored}
        pulledBreakerIds={pulledBreakerIds}
        onFocusedBreakerChange={setNearbyBreakerId}
        hidingWardrobeId={hidingWardrobeId}
        collectedNoteIds={isPrologue ? STORY_NOTES.map((n) => n.id) : collectedNoteIds}
        activeTaboo={activeTaboo ? { type: activeTaboo.type, phase: activeTaboo.phase } : null}
        stompTimestamp={stompTimestamp}
        activeTrigger={activeTrigger}
        gameStore={gameStore}
        onFixedStep={handleFixedStep}
        cardiacOverloadRatio={overloadRatio}
        hallucinationGrade={!isSceneFrozen && activeHallucination ? activeHallucination.grade : null}
        batteryPickups={allFloorBatteries}
        collectedPickupIds={collectedPickupIds}
        respawnedPickupIds={respawnedPickups.map((p) => p.id)}
        respawnedCollectedIds={respawnedCollectedIds}
        voidFogConfig={VOID_FOG_CONFIG}
        forceGhostTick={forceGhostTick}
        onNearbyPickupChange={setNearbyPickupId}
        onHoveredPickupChange={setHoveredPickupId}
        onCollectPickup={collectBatteryById}
        onNearbyMeterChange={setNearbyMeterId}
        onNearbyNoteChange={setNearbyNoteId}
        onNearbyDoorChange={setNearbyDoorSuffix}
        onNearbyInteractiveDoorChange={setNearbyInteractiveDoorId}
        onNearbyKeyChange={setNearbyKeyId}
        onNearbyBreakerChange={setNearbyBreaker}
        onNearbyWardrobeChange={setNearbyWardrobeId}
        onLocationChange={handleLocationChange}
        onPlayerTelemetry={handlePlayerTelemetry}
        onFootstep={handleFootstep}
        onGhostTelemetry={handleGhostTelemetry}
        onGhostCaughtPlayer={handleGhostCaughtPlayer}
        onGhostBreachedWardrobe={handleGhostBreachedWardrobe}
        onLoadProgress={handleSceneLoadProgress}
        onSceneReady={handleSceneReady}
        onFloorSwapProgress={handleFloorSwapProgress}
        onFloorSwapComplete={handleFloorSwapComplete}
        onFpsSample={handleFpsSample}
        onPointerLockStateChange={handlePointerLockStateChange}
        gameSettings={gameSettings}
      />
      )}

      {/* Smooth zero-rerender blackout veil driven directly by Corridor3DScene rAF during
          the 2.3s floor-completion fainting collapse animation before returning to Tape Desk. */}
      <div
        ref={floorExitVeilRef}
        data-testid="floor-exit-collapse-veil"
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[38]"
        style={{
          opacity: 0,
          background:
            'radial-gradient(ellipse at center, rgba(6, 5, 5, 0.88) 0%, rgba(2, 2, 2, 0.99) 70%, #000000 100%)',
          willChange: 'opacity',
        }}
      />

      {/* Stage A Damaged-VHS Cutscene (100% 1st-person POV -> eyes-open lying + central mosaic triggering deferred 3D warm-up) */}
      {corruptIntroPhase === 'stage_a' && (
        <TapeCorruptIntroOverlay
          floor={floorNumber}
          sceneReady={sceneReady}
          floorTitle={activeFloor.topologyTitle}
          onEnterFrozenMosaic={handleTapeIntroEnterFrozenMosaic}
          onStageAComplete={handleTapeIntroStageAComplete}
        />
      )}

      {/* Real 3D WebGL Engine & 6-Frame GPU Warm-Up Curtain (shown when entering directly without damaged-tape cutscene) */}
      <SceneWarmupOverlay
        visible={corruptIntroPhase === 'none' && !sceneReady}
        percent={warmupProgress.percent}
        label={warmupProgress.label}
      />

      {/* Organic squinting/almond eye-shaped dark aperture framing the real 3D wardrobe interior
          (zero backdrop-filter over WebGL; permanently mounted at opacity 0 to avoid first-hide
          layer-promotion hitches). */}
      <HudWardrobeEyeMask visible={!isSceneFrozen && Boolean(hidingWardrobe)} />

      {/* Stomp Light-Surge: full-screen warm flash that pops bright then decays slowly.
          Permanently mounted (opacity 0) to avoid first-use layer promotion. */}
      <div
        className="pointer-events-none fixed inset-0 z-[13] transition-none"
        data-testid="stomp-light-surge-overlay"
        aria-hidden="true"
        style={{
          opacity: !isSceneFrozen ? stompFlash : 0,
          background:
            'radial-gradient(ellipse at center, rgba(255, 236, 178, 0.34) 0%, rgba(240, 196, 110, 0.22) 34%, rgba(120, 88, 36, 0.10) 68%, transparent 100%)',
          mixBlendMode: 'screen',
          willChange: 'opacity',
        }}
      />

      {/* Temporary Visual Noise & Color Wash Overlay during Darkness Hallucinations.
          Kept permanently mounted at opacity 0 so the browser never has to build a new
          full-screen compositing layer on the first hallucination (that first-paint layer
          promotion was a visible hitch right after the torch was switched off). */}
      <div
        className="pointer-events-none fixed inset-0 z-[13] overflow-hidden"
        data-testid="hallucination-noise-overlay"
        aria-hidden="true"
        style={{
          opacity: !isSceneFrozen && activeHallucination ? 1 : 0,
          transition: 'opacity 180ms linear',
          willChange: 'opacity',
        }}
      >
        <div
          className="absolute inset-0"
          style={{ backgroundColor: activeHallucination?.tintColor ?? 'transparent' }}
        />
        <div
          className="absolute inset-0 bg-repeat"
          style={{
            backgroundImage: HALLUCINATION_NOISE_DATA_URI,
            backgroundSize: '120px 120px',
            opacity: activeHallucination?.noiseOpacity ?? 0,
            mixBlendMode: 'overlay',
          }}
        />
        <div
          className="absolute inset-x-0 top-[22%] h-[2px] bg-[#d8f0e2]/35"
          style={{
            boxShadow: '0 36vh 0 rgba(235, 196, 128, 0.28), 0 54vh 0 rgba(196, 56, 72, 0.32)',
          }}
        />
      </div>

      {/* Peripheral Heartbeat & >=180 BPM Cardiac Overload Crimson Vignette */}
      <HudHeartbeatVignette
        frozen={isSceneFrozen}
        overloadRatio={overloadRatio}
        critical={gameStore.getState().heartbeat.isCriticalOverload}
      />

      {/* Low-Battery (<15%) Dying-Filament Visual Flicker（订阅整数电量 + 脉冲） */}
      <HudLowBatteryOverlay flashlightOn={flashlightOn} />
      {/* Active Rule 3 (Red-Light Freeze) / Rule 4 (Opera Look-Down) Peripheral Atmosphere Wash.
          Permanently mounted (opacity 0) to avoid first-use layer promotion. */}
      <div
        className="pointer-events-none fixed inset-0 z-[14] transition-opacity duration-200"
        data-testid="rule-taboo-atmosphere-overlay"
        aria-hidden="true"
        style={{
          opacity:
            !isSceneFrozen && activeTaboo && activeTaboo.phase !== 'await_stomp' ? 1 : 0,
          willChange: 'opacity',
          background:
            !isSceneFrozen && activeTaboo && activeTaboo.phase !== 'await_stomp'
              ? activeTaboo.type === 'red_light_freeze'
                ? activeTaboo.isViolating
                  ? 'radial-gradient(ellipse at center, rgba(140, 12, 10, 0.22) 22%, rgba(168, 16, 12, 0.56) 76%, rgba(40, 2, 2, 0.88) 100%)'
                  : 'radial-gradient(ellipse at center, rgba(120, 14, 12, 0.14) 28%, rgba(135, 16, 14, 0.42) 78%, rgba(28, 3, 3, 0.78) 100%)'
                : activeTaboo.isViolating
                  ? 'radial-gradient(ellipse at center, transparent 32%, rgba(108, 28, 56, 0.45) 80%, rgba(18, 4, 12, 0.86) 100%)'
                  : 'radial-gradient(ellipse at center, transparent 48%, rgba(42, 68, 56, 0.25) 84%, rgba(6, 12, 10, 0.65) 100%)'
              : 'transparent',
        }}
      />

      {/* Sudden Horror Visual Flash & Glitch Tear Overlay.
          Permanently mounted (opacity 0) so the first trigger never pays a layer-promotion hitch. */}
      <div
        className="pointer-events-none fixed inset-0 z-[15] overflow-hidden"
        data-testid="horror-trigger-overlay"
        aria-hidden="true"
        style={{
          opacity: activeTrigger && !isSceneFrozen ? 1 : 0,
          transition: 'opacity 120ms linear',
          willChange: 'opacity',
        }}
      >
        <div
          className="absolute inset-0 transition-opacity duration-150"
          style={{
            background:
              activeTrigger && !isSceneFrozen
                ? `radial-gradient(ellipse at center, rgba(6, 2, 2, 0.14) 15%, ${activeTrigger.event.flashColor} 78%, rgba(4, 1, 1, 0.72) 100%)`
                : 'transparent',
          }}
        />
        <div
          className="absolute inset-x-0 top-[34%] h-[3px] bg-[#f4d8c8]/50"
          style={{
            boxShadow:
              '0 18vh 0 rgba(217, 65, 54, 0.48), 0 -14vh 0 rgba(160, 215, 195, 0.28)',
          }}
        />
      </div>

      {/* 死亡突脸演出（所有死因共用，纯 CSS 一次性动画；不新增逐帧 React 渲染）：
          红闪蜂鸣 → 花屏撕裂 → 白闪 → 压黑，结束后进入静态结算框。
          prefers-reduced-motion 时 data-mode=flash，只播一次白闪。 */}
      {deathFx && (
        <div
          className={`death-fx pointer-events-none fixed inset-0 z-[45] overflow-hidden ${
            deathFx.mode === 'flash' ? 'death-fx-flash' : ''
          }`}
          data-testid="death-fx-overlay"
          data-mode={deathFx.mode}
          data-cause={deathFx.cause}
          aria-hidden="true"
        >
          <div className="death-fx-red" />
          {deathFx.mode === 'full' && (
            <>
              <div className="death-fx-tear death-fx-tear-a" />
              <div className="death-fx-tear death-fx-tear-b" />
              <div className="death-fx-tear death-fx-tear-c" />
              <div className="death-fx-grain" />
            </>
          )}
          <div className="death-fx-white" />
          <div className="death-fx-black" />
        </div>
      )}

      {/* 1999 实体 VHS 录像带 / 老 CRT 监视器边框与 VCR OSD（零高频重渲染，自动避让交互 HUD） */}
      <VhsTapeFrameOverlay
        floorNumber={floorNumber}
        clockString={clockString}
        isPrologue={isPrologue}
        hidden={Boolean(doorTransition) || introCovering || !sceneReady || corruptIntroPhase === 'stage_a'}
      />

      {/* World-Matched Playing HUD (zero backdrop-filter over WebGL)。
          受损磁带倒地/站起过场或通关晕倒摔地期间整层 HUD 淡出并禁用指针命中，站起完毕自动恢复。 */}
      <div
        className={`pointer-events-none fixed inset-0 z-20 transition-opacity duration-200 ${
          doorTransition || isCorruptIntroActive || floorExitCollapseActive
            ? 'door-transition-hidden opacity-0'
            : 'opacity-100'
        }`}
        data-testid="playing-hud"
        style={getHudFontStyle(gameSettings.hudTextSize)}
        data-door-transition={doorTransition ? doorTransition.mode : undefined}
        aria-hidden={doorTransition !== null ? true : undefined}
      >
        {/* Top-Left Minimalist Borderless Single-Line Objective (Chilla's Art / RE7 style) */}
        <div className="pointer-events-none absolute left-6 top-5 select-none">
          <div className="font-mono-meter flex items-center gap-2 text-[11px] tracking-[0.18em] text-[#d5dece]/65 [text-shadow:0_1px_6px_rgba(0,0,0,0.98)]">
            <span data-testid="hud-floor-value">{floorNumber}F</span>
            <span aria-hidden="true" className="text-[#8fa08a]/55">·</span>
            <span data-testid="hud-zone-label">
              {stripLeadingFloorPrefix(locationInfo.label, floorNumber)}
            </span>
          </div>
          <div
            data-testid="hud-primary-objective"
            className={`mt-1 text-[15px] font-medium tracking-[0.14em] [text-shadow:0_2px_10px_rgba(0,0,0,0.98)] ${
              primaryObjective.urgent
                ? 'danger-toast-pulse text-[#ff6f61]'
                : primaryObjective.done
                  ? 'text-[#92d6a0]'
                  : 'text-[#f2ebd6]/92'
            }`}
          >
            {primaryObjective.text}
          </div>
        </div>

        {/* Top-Right Ultra-Minimal Corner (only FPS if enabled + subtle prologue skip) */}
        <div className="pointer-events-auto absolute right-6 top-5 flex items-center gap-3">
          {gameSettings.showFps && fpsSample && (
            <div
              data-testid="fps-hud-badge"
              className="font-mono-meter pointer-events-none text-[11px] tabular-nums tracking-[0.1em] text-[#b9c9b2]/75 [text-shadow:0_1px_5px_rgba(0,0,0,0.98)]"
              title="实时帧率与单帧耗时"
            >
              {fpsSample.fps} FPS
            </div>
          )}
          {isPrologue && onSkipPrologue && (
            <button
              type="button"
              data-testid="skip-prologue-btn"
              onClick={(e) => {
                e.currentTarget.blur();
                setSkipConfirmOpen(true);
              }}
              className="cursor-pointer whitespace-nowrap border border-white/15 bg-black/35 px-3 py-1 text-xs tracking-[0.16em] text-[#dfd8c0]/75 transition-colors hover:border-[#e2b857]/70 hover:bg-black/65 hover:text-[#fff5d4]"
            >
              跳过序章
            </button>
          )}
        </div>

        {/* Bottom-Left Dynamic-Fade Pure Status Icons (zero permanent text chrome) */}
        <div className="pointer-events-none absolute bottom-6 left-6 flex items-center gap-4">
          <HudBatteryGauge
            flashlightOn={flashlightOn}
            totalBatteries={allFloorBatteries.length}
            remainingPickups={remainingPickupsCount}
          />
          <HudHeartbeatMeter />
          <HudDarknessStatus inDarkness={inDarkness} hallucination={activeHallucination} />
        </div>

        {/* Subtle Sprint Stamina Hairline (only visible while sprinting / recovering) */}
        {!isSceneFrozen && (isSprinting || sprintStamina < 98) && (
          <div
            aria-hidden="true"
            className="pointer-events-none fixed bottom-4 left-1/2 h-[2px] w-[120px] -translate-x-1/2 overflow-hidden bg-white/15"
          >
            <div
              className="h-full transition-[width] duration-100"
              style={{
                width: `${sprintStamina}%`,
                backgroundColor: sprintStamina < 25 ? '#e28c4b' : 'rgba(235, 232, 214, 0.72)',
              }}
            />
          </div>
        )}

        {/* Configurable center crosshair (default: a tiny faint bone-white dot) */}
        {!isSceneFrozen && (
          <HudCrosshair
            enabled={gameSettings.crosshairEnabled}
            style={gameSettings.crosshairStyle}
            size={gameSettings.crosshairSize}
            color={gameSettings.crosshairColor}
            opacity={gameSettings.crosshairOpacity}
            focused={hasInteractionFocus}
          />
        )}

        {/* Crosshair-Adjacent Minimalist Action Verb (2–4 chars directly beneath reticle) */}
        {!isSceneFrozen && (shortInteractPrompt || (!hidingWardrobe && nearbyDoorSuffix)) && (
          <div
            className="pointer-events-none fixed left-1/2 top-[calc(50%+24px)] z-[22] flex -translate-x-1/2 flex-col items-center gap-1"
            data-testid="bottom-hint-dock"
          >
            {shortInteractPrompt && (
              <button
                type="button"
                tabIndex={-1}
                data-testid={primaryPromptTestId}
                onClick={(e) => {
                  e.currentTarget.blur();
                  handlePrimaryInteract();
                }}
                className="pointer-events-auto flex cursor-pointer items-center gap-1.5 whitespace-nowrap px-2 py-0.5 text-[13px] font-medium tracking-[0.14em] text-[#f5efd8] [text-shadow:0_2px_8px_rgba(0,0,0,0.98)] transition-opacity hover:text-white"
              >
                <span className="font-mono-meter border border-[#e2b857]/60 bg-black/55 px-1.5 py-[1px] text-[11px] text-[#f0cf7b]">
                  {shortInteractPrompt.key}
                </span>
                <span>{shortInteractPrompt.verb}</span>
                {shortInteractPrompt.note && (
                  <span className="text-[11px] font-normal text-[#c5cfc0]/75">
                    · {shortInteractPrompt.note}
                  </span>
                )}
              </button>
            )}

            {!hidingWardrobe && nearbyDoorSuffix && (
              <button
                type="button"
                tabIndex={-1}
                data-testid="knock-door-prompt"
                onClick={(e) => {
                  e.currentTarget.blur();
                  handleKnockDoor();
                }}
                className="pointer-events-auto flex cursor-pointer items-center gap-1.5 whitespace-nowrap px-2 py-0.5 text-[12px] tracking-[0.14em] text-[#dce4d6]/90 [text-shadow:0_2px_8px_rgba(0,0,0,0.98)] hover:text-white"
              >
                <span className="font-mono-meter border border-white/35 bg-black/55 px-1.5 py-[1px] text-[10px] text-[#e5eee0]">
                  R
                </span>
                <span>敲门</span>
              </button>
            )}
          </div>
        )}

        {/* Pointer-lock released: quiet single-line recovery hint */}
        {showPointerLockHint && (
          <div
            role="status"
            data-testid="pointer-lock-hint"
            className="font-mono-meter pointer-events-none fixed left-1/2 top-[12vh] z-[24] -translate-x-1/2 whitespace-nowrap text-xs tracking-[0.18em] text-[#efe8cf]/85 [text-shadow:0_2px_10px_rgba(0,0,0,0.98)]"
          >
            点击画面继续 · Esc 暂停
          </div>
        )}

        {/* Top-Center >=180 BPM Cardiac Overload Compact Alert (borderless, 1-second scan) */}
        {showCriticalOverloadBar && (
          <div
            role="alert"
            data-testid="cardiac-overload-alert"
            className="danger-toast-pulse pointer-events-none fixed left-1/2 top-7 flex -translate-x-1/2 flex-col items-center text-center"
          >
            <div className="font-mono-meter flex items-center gap-2 text-sm font-bold tracking-[0.18em] text-[#ff7369] tabular-nums [text-shadow:0_2px_12px_rgba(0,0,0,0.98)]">
              <HeartPulse className="h-4 w-4 text-[#ff4438]" />
              <span>
                心率过载 {gameStore.getState().heartbeat.bpm} · {overloadRemainingSec.toFixed(1)}s
              </span>
            </div>
            <div className="mt-1.5 h-[3px] w-[220px] overflow-hidden bg-black/60">
              <div
                className="h-full bg-[#ff3428] transition-[width] duration-150"
                style={{ width: `${Math.round(overloadRatio * 100)}%` }}
              />
            </div>
            <div className="mt-1 text-[11px] tracking-[0.18em] text-[#ffb8ae]/90 [text-shadow:0_1px_6px_rgba(0,0,0,0.98)]">
              移开视线 · 停步缓气
            </div>
          </div>
        )}

        {/* Top-Center Active Rule 3 / Rule 4 Taboo Reflex Command (borderless, instant read) */}
        {showRuleTabooBanner && activeTaboo && (
          <div
            role="alert"
            data-testid="active-rule-taboo-banner"
            className="danger-toast-pulse pointer-events-none fixed left-1/2 top-7 flex -translate-x-1/2 flex-col items-center text-center"
          >
            <div
              className={`font-mono-meter flex items-center gap-2 text-base font-bold tracking-[0.2em] [text-shadow:0_2px_14px_rgba(0,0,0,0.98)] ${
                activeTaboo.isViolating
                  ? 'text-[#ff594d]'
                  : activeTaboo.phase === 'await_stomp'
                    ? 'text-[#f7da7c]'
                    : 'text-[#f2dfd4]'
              }`}
            >
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>
                {activeTaboo.type === 'red_light_freeze'
                  ? activeTaboo.phase === 'await_stomp'
                    ? '按 [Space] 跺脚'
                    : '[F] 关手电 · 站定'
                  : '低头看地'}
              </span>
            </div>

            {activeTaboo.phase !== 'await_stomp' && (
              <>
                <div className="mt-1.5 h-[3px] w-[220px] overflow-hidden bg-black/65">
                  <div
                    className="h-full transition-[width,background-color] duration-150"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round((activeTaboo.holdProgressSec / activeTaboo.requiredHoldSec) * 100)
                      )}%`,
                      backgroundColor: activeTaboo.isViolating ? '#ff3428' : '#7ac98c',
                    }}
                  />
                </div>
                <div className="font-mono-meter mt-1 flex items-center gap-4 text-[11px] tracking-[0.14em] [text-shadow:0_1px_6px_rgba(0,0,0,0.98)]">
                  {activeTaboo.type === 'red_light_freeze' ? (
                    <>
                      <span className={!flashlightOn ? 'text-[#84d195]' : 'text-[#ff766b]'}>
                        {!flashlightOn ? '✓ 关灯' : '✗ 按 F 关灯'}
                      </span>
                      <span className={isStationaryRef.current ? 'text-[#84d195]' : 'text-[#ff766b]'}>
                        {isStationaryRef.current ? '✓ 站定' : '✗ 停步'}
                      </span>
                    </>
                  ) : (
                    <span className={isLookingDownNow ? 'text-[#84d195]' : 'text-[#ff766b]'}>
                      {isLookingDownNow ? '✓ 已低头' : '✗ 向下看地'}
                    </span>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* ===== 3D Viewport Dynamic Waypoint Beacon (Prologue & 1F only) ===== */}
        <HudWaypointBeacon
          target={activeWaypointTarget}
          frozen={isSceneFrozen || Boolean(hidingWardrobe) || prologueJumpScarePlaying}
        />

        {/* ===== Minimalist Cinema-Subtitle Guidance (Prologue & 1F Tutorial) ===== */}
        {!isSceneFrozen &&
          !prologueJumpScarePlaying &&
          !showCriticalOverloadBar &&
          !showRuleTabooBanner &&
          isPrologue &&
          prologueGuidance &&
          prologueState.step !== 'climax' && (
          <div
            role="status"
            data-testid="prologue-guidance-card"
            className="pointer-events-none fixed bottom-9 left-1/2 z-[20] w-[min(640px,88vw)] -translate-x-1/2 text-center"
          >
            <span className="inline-block rounded-sm bg-black/48 px-4 py-1.5 text-[14px] leading-relaxed tracking-[0.08em] text-[#f2ebd4] [text-shadow:0_2px_8px_rgba(0,0,0,0.98)]">
              <span className="font-mono-meter mr-2 text-[11px] text-[#e2b857]">老周</span>
              {prologueGuidance.body}
            </span>
          </div>
        )}

        {!isSceneFrozen &&
          tutorialHint &&
          !isPrologue &&
          !showCriticalOverloadBar &&
          !showRuleTabooBanner &&
          !isWalkieSpeaking && (
          <div
            role="status"
            data-testid="tutorial-guidance-card"
            data-tutorial-zone={
              tutorialZone?.zoneId === tutorialHint.zoneId
                ? tutorialZone.zoneId
                : tutorialHint.zoneId
            }
            className="pointer-events-none fixed bottom-9 left-1/2 z-[20] w-[min(600px,88vw)] -translate-x-1/2 text-center"
          >
            <span className="inline-block rounded-sm bg-black/45 px-4 py-1.5 text-[13px] tracking-[0.1em] text-[#efe8d0]/92 [text-shadow:0_2px_8px_rgba(0,0,0,0.98)]">
              {tutorialHint.body}
            </span>
          </div>
        )}

        {fakeDeathVisible && (
          <div className="xfl-fake-death" role="alertdialog" data-testid="prologue-fake-death">
            <div>
              <div className="xfl-fake-death-face">签了名</div>
              <div className="xfl-fake-death-copy">
                <strong>演练 · 不计入死亡存档</strong><br />
                正篇给异常表签字会直接判死。<br />
                回去按 <strong>[Q]</strong> 标记异常。
              </div>
              <button
                type="button"
                data-testid="prologue-fake-death-retry"
                className="xfl-fake-death-retry"
                onClick={() => {
                  setFakeDeathVisible(false);
                  setPrologueModalError(null);
                  if (isPrologue && prologueState.step === 'fire_anomaly_key') {
                    setInspectingMeterId('meter-6f-603');
                    setToast('异常表按 [Q] 拒签');
                  }
                }}
              >
                回到 603 表前
              </button>
            </div>
          </div>
        )}

        {skipConfirmOpen && (
          <div className="pointer-events-auto fixed inset-0 z-[58] flex items-center justify-center bg-[#030504]/88 p-6" role="dialog" aria-modal="true">
            <div className="w-full max-w-[380px] border border-[#e2b857]/60 bg-[#0d120b] p-6 text-center shadow-[0_24px_70px_rgba(0,0,0,0.92)]">
              <h2 className="font-display-horror text-xl tracking-[0.2em] text-[#f0e8d0]">跳过序章？</h2>
              <p className="mt-2.5 text-xs leading-relaxed tracking-wider text-[#c7d3be]">
                将直接进入 1F 正篇（仍保留基础路标引导）。
              </p>
              <div className="mt-5 flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setSkipConfirmOpen(false)}
                  className="flex-1 cursor-pointer border border-[#588060]/55 bg-[#121e16] py-2 text-xs text-[#dfe5d2] hover:border-[#e2b857]"
                >
                  继续序章
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSkipConfirmOpen(false);
                    onSkipPrologue?.();
                  }}
                  className="flex-1 cursor-pointer border border-[#b52a24]/80 bg-[#4a1410] py-2 text-xs text-[#ffe6df] hover:bg-[#6a1c16]"
                >
                  确认跳过
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ===== Minimalist Single-Line Event Whisper (zero boxed chrome) ===== */}
        {toast &&
          !isSceneFrozen &&
          !prologueJumpScarePlaying &&
          !showCriticalOverloadBar &&
          !showRuleTabooBanner && (
          <div
            role="status"
            data-testid={activeTrigger ? 'event-toast-danger' : 'event-toast-normal'}
            className={`pointer-events-none fixed left-1/2 top-7 max-w-[min(560px,86vw)] -translate-x-1/2 text-center tracking-[0.12em] [text-shadow:0_2px_10px_rgba(0,0,0,0.98)] ${
              activeTrigger
                ? 'danger-toast-pulse text-sm font-semibold text-[#ff7369]'
                : 'text-[13px] text-[#f2ebd4]/90'
            }`}
          >
            {toast}
          </div>
        )}

        {/* 所长对讲机电影字幕（订阅 store.walkieView，非阻塞，支持 1/2/3 回应） */}
        <HudWalkieTalkie
          hidden={isPrologue || isSceneFrozen || gameOver || runComplete || Boolean(hidingWardrobe)}
          onChoose={replyWalkie}
        />

        {/* 衣柜避险状态与门外窥探 10 段屏息气力条 */}
        <HudWardrobeStealth
          frozen={isSceneFrozen}
          wardrobeLabel={hidingWardrobe?.label}
          flashlightLeaking={flashlightOn && batteryAlive}
        />

        {/* Optional Keybind Cheat-Sheet (only shown if player explicitly presses H) */}
        {!dockCollapsed && !isSceneFrozen && (
          <div
            data-testid="bottom-hint-bar"
            className="font-mono-meter pointer-events-none fixed bottom-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-sm bg-black/60 px-3.5 py-1 text-[11px] tracking-[0.12em] text-[#dce5d4]/85 [text-shadow:0_1px_4px_rgba(0,0,0,0.98)]"
          >
            WASD 移动 · Shift 跑 · E 交互 · R 敲门 · F 手电 · Space 跺脚/屏息 · Tab 夹板 · H 隐藏
          </div>
        )}

        {/* Focused Pause Modal (hosts audio/flashlight toggles, keybinds & tutorial replay) */}
        {paused && !introCovering && !gameOver && (
          <div
            data-testid="pause-modal"
            className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[#020403]/86 p-6"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pause-heading"
          >
            <div className="w-full max-w-[420px] border border-[#588060]/45 bg-[#090f0b] p-7 text-center shadow-[0_24px_70px_rgba(0,0,0,0.92)]">
              <h2
                id="pause-heading"
                className="font-display-horror text-2xl tracking-[0.28em] text-[#f0e8d0]"
              >
                巡楼暂停
              </h2>
              <p className="font-mono-meter mt-2 text-xs text-[#8d9d88]">
                {floorNumber}F · {stripLeadingFloorPrefix(locationInfo.label, floorNumber)} · 查表{' '}
                {isPrologue ? prologueCheckedMeters : checkedMeterIds.length}/{totalMetersOnFloor}
              </p>

              {/* Quick Audio & Flashlight Controls (moved off the gameplay viewport) */}
              <div className="mt-4 flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={onToggleFlashlight}
                  className={`flex flex-1 cursor-pointer items-center justify-center gap-1.5 border py-2 text-xs tracking-wider transition-colors ${
                    flashlightOn
                      ? 'border-[#e2b857]/55 bg-[#122017] text-[#f3e4b4]'
                      : 'border-[#588060]/35 bg-[#0c140f] text-[#8d9d88]'
                  }`}
                >
                  <Flashlight className="h-3.5 w-3.5" />
                  <span>{flashlightOn ? '手电开' : '手电关'}</span>
                </button>
                <button
                  type="button"
                  onClick={onToggleAudio}
                  className={`flex flex-1 cursor-pointer items-center justify-center gap-1.5 border py-2 text-xs tracking-wider transition-colors ${
                    audioOn
                      ? 'border-[#e2b857]/50 bg-[#101c15] text-[#f3e4b4]'
                      : 'border-[#588060]/35 bg-[#0c140f] text-[#8d9d88]'
                  }`}
                >
                  <Waves className="h-3.5 w-3.5" />
                  <span>{audioOn ? '环境音开' : '环境音关'}</span>
                </button>
                <button
                  type="button"
                  onClick={toggleMute}
                  className={`flex flex-1 cursor-pointer items-center justify-center gap-1.5 border py-2 text-xs tracking-wider transition-colors ${
                    !muted
                      ? 'border-[#e2b857]/50 bg-[#101c15] text-[#f3e4b4]'
                      : 'border-[#588060]/35 bg-[#0c140f] text-[#8d9d88]'
                  }`}
                >
                  {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                  <span>{muted ? '已静音' : '音效开'}</span>
                </button>
              </div>

              <div className="mt-4 flex flex-col gap-2.5">
                <button
                  type="button"
                  data-testid="pause-resume-btn"
                  onClick={() => resumePatrol(true)}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 border border-[#d94136] bg-[#9c241e]/85 py-3 text-sm tracking-[0.25em] text-[#fff4ea] transition-colors hover:bg-[#b52a24]"
                >
                  <Play className="h-4 w-4" />
                  <span>继续巡楼</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenClipboard}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 border border-[#e2b857]/45 bg-[#151c12] py-2.5 text-sm tracking-[0.2em] text-[#f2e7c6] transition-colors hover:border-[#e2b857]"
                >
                  <FileText className="h-4 w-4 text-[#e2b857]" />
                  <span>巡楼夹板与守则 (Tab)</span>
                </button>
                {onOpenSettings && (
                  <button
                    type="button"
                    data-testid="pause-settings-btn"
                    onClick={onOpenSettings}
                    className="flex w-full cursor-pointer items-center justify-center gap-2 border border-[#588060]/50 bg-[#121e16] py-2.5 text-sm tracking-[0.25em] text-[#dfe5d2] transition-colors hover:border-[#e2b857] hover:text-[#f5eac8]"
                  >
                    <Settings className="h-4 w-4" />
                    <span>系统设置</span>
                  </button>
                )}
                {!isPrologue && floorNumber === 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      clearTutorialState();
                      setTutorialState(loadTutorialState());
                      tutorialGhostTriggeredRef.current = false;
                      if (tutorialGhostTimerRef.current !== null) {
                        window.clearTimeout(tutorialGhostTimerRef.current);
                        tutorialGhostTimerRef.current = null;
                      }
                      tutorialZoneToastRef.current = null;
                      setTutorialGhostTick(0);
                      setTutorialStepTick(0);
                      resumePatrol();
                    }}
                    className="w-full cursor-pointer border border-[#588060]/35 bg-[#0d1610] py-2 text-xs tracking-[0.2em] text-[#b4c4ac] transition-colors hover:border-[#e2b857] hover:text-[#f5eac8]"
                  >
                    重播 1F 新手提示
                  </button>
                )}
                <button
                  type="button"
                  onClick={onReturnTitle}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 border border-[#588060]/50 bg-[#121e16] py-2.5 text-sm tracking-[0.25em] text-[#dfe5d2] transition-colors hover:border-[#e2b857] hover:text-[#f5eac8]"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>返回游戏封面</span>
                </button>
                {isDesktopExe && onQuitDesktop && (
                  <button
                    type="button"
                    onClick={onQuitDesktop}
                    className="flex w-full cursor-pointer items-center justify-center gap-2 border border-[#7c2e2a]/60 bg-[#220c0b] py-2.5 text-xs tracking-[0.25em] text-[#f0c7c2] transition-colors hover:border-[#d94136] hover:bg-[#3a1210]"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>退出游戏</span>
                  </button>
                )}
              </div>

              {/* Compact Keybind Reference */}
              <div className="font-mono-meter mt-4 border-t border-[#588060]/25 pt-3 text-[11px] leading-relaxed tracking-wider text-[#8d9d88]">
                WASD 移动 · Shift 跑 · E 交互 · R 敲门 · F 手电 · Space 跺脚/屏息 · Tab 夹板
              </div>
            </div>
          </div>
        )}

        {/* Game Over Modal (Cardiac Arrest / Caught in Corridor / Wardrobe Breached) */}
        {gameOver && (() => {
          const deathCause = arrestSummary?.cause ?? 'cardiac_arrest';
          const deathZone = arrestSummary?.zoneName ?? locationInfo.label;
          const deathDetail = arrestSummary?.detail ?? null;
          const deathCopy =
            deathCause === 'ghost_caught'
              ? {
                  tag: 'GAME OVER · CAUGHT IN CORRIDOR',
                  title: '被她认出了',
                  desc: `苍白寿衣的身影在「${deathZone}」的廊道深处追上了你——回头看清那张脸的瞬间，呼吸戛然而止。`,
                }
              : deathCause === 'wardrobe_breach'
                ? {
                    tag: 'GAME OVER · WARDROBE BREACHED',
                    title: '柜门被拽开了',
                    desc: `她在「${deathZone}」的百叶柜门外听见了你的喘息——木条应声碎裂，冷风直扑面门。`,
                  }
                : deathCause === 'rule_violation'
                  ? {
                      tag: 'GAME OVER · RULE 2 VIOLATION',
                      title: '签字即认账',
                      desc: `你给「${deathDetail ?? deathZone}」落了笔。墨迹未干，认账的回执便已生效——冰凉的手指从背后搭上了你的肩，心跳声停在了这一页。`,
                    }
                  : {
                      tag: 'GAME OVER · CARDIAC ARREST',
                      title: '心源性猝死',
                      desc: `心率持续达到 180 BPM 以上超过 6.5 秒，你在「${deathZone}」的浓黑长廊中骤然倒下。`,
                    };

          return (
          <div
            className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[#060101]/92 p-6"
            role="dialog"
            aria-modal="true"
            aria-labelledby="gameover-heading"
            data-testid="gameover-modal"
          >
            <div className="w-full max-w-[440px] border border-[#d9382e]/75 bg-[#0d0404] p-8 text-center shadow-[0_28px_80px_rgba(0,0,0,0.96)]">
              <div className="font-mono-meter text-[11px] tracking-[0.3em] text-[#ef5a4f]">
                {deathCopy.tag}
              </div>
              <h2
                id="gameover-heading"
                className="font-display-horror mt-2 text-3xl tracking-[0.3em] text-[#ffeae6]"
              >
                {deathCopy.title}
              </h2>
              <p className="mt-3 text-xs leading-relaxed tracking-wider text-[#c9a39d]">
                {deathCopy.desc}
              </p>

              <div className="font-mono-meter mt-5 grid grid-cols-2 gap-2 border-y border-[#7d241f]/45 py-4 text-left text-xs tabular-nums">
                <div className="text-[#a88d88]">
                  巡楼时长：
                  <span className="text-[#f3ddd8]">
                    {arrestSummary?.elapsedSec ?? corridorDwellSecRef.current}s
                  </span>
                </div>
                <div className="text-[#a88d88]">
                  峰值心率：
                  <span className="font-semibold text-[#ff5a4f]">
                    {arrestSummary?.peakBpm ?? peakBpmRef.current} BPM
                  </span>
                </div>
                <div className="text-[#a88d88]">
                  电表进度：
                  <span className="text-[#f3ddd8]">
                    {arrestSummary?.metersChecked ?? checkedMeterIds.length}/
                    {arrestSummary?.totalMeters ?? totalMetersOnFloor} 处
                  </span>
                </div>
                <div className="text-[#a88d88]">
                  怨灵/异象：
                  <span className="text-[#f3ddd8]">
                    {arrestSummary?.encounters ?? encounterCount} 次
                  </span>
                </div>
              </div>

              <div className="mt-6 flex flex-col gap-2.5">
                {!isPrologue && (onRequestDeathRetryTapeDesk || (activeCheckpoint && onRetryCheckpoint)) && (
                  <button
                    type="button"
                    data-testid="retry-checkpoint-btn"
                    onClick={() => {
                      if (onRequestDeathRetryTapeDesk) {
                        const retryDeathLabel =
                          deathCause === 'ghost_caught'
                            ? '被林素秋在廊道认出'
                            : deathCause === 'wardrobe_breach'
                              ? '百叶柜门被强行拽开'
                              : deathCause === 'rule_violation'
                                ? deathDetail
                                  ? `误签「${deathDetail}」认账`
                                  : '误签异常电表认账'
                                : '心率持续过载 · 心源性猝死';
                        onRequestDeathRetryTapeDesk(floorNumber, retryDeathLabel);
                      } else {
                        onRetryCheckpoint?.();
                      }
                    }}
                    className="flex w-full cursor-pointer items-center justify-center gap-2 border-2 border-[#6ca879] bg-[#163320] py-3 text-sm font-semibold tracking-[0.2em] text-[#eef8ef] transition-colors hover:border-[#8be09d] hover:bg-[#20482e]"
                  >
                    <Play className="h-4 w-4 text-[#8be09d]" />
                    <span>退回暗室 · 拔带重包重试</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="restart-patrol-btn"
                  onClick={onRestartPatrol}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 border border-[#ef4a3f] bg-[#a31d17] py-3 text-sm font-semibold tracking-[0.28em] text-[#fff4f0] transition-colors hover:bg-[#c2261f]"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>{!isPrologue && activeCheckpoint ? '从 1F 重新巡楼' : '重新巡楼'}</span>
                </button>
                <button
                  type="button"
                  onClick={onReturnTitle}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 border border-[#6e3a36]/60 bg-[#1a0a0a] py-3 text-sm tracking-[0.25em] text-[#dfb8b2] transition-colors hover:border-[#e2b857] hover:text-[#f8e7c2]"
                >
                  <span>返回封面</span>
                </button>
              </div>
            </div>
          </div>
          );
        })()}

        {/* Rooftop Completion — Three Endings: Normal («侥幸下班») / True («404 结案») / Hidden («顶替») */}
        {runComplete && (() => {
          const copy = ENDING_COPY[endingKind];
          const tone = ENDING_TONE_CLASS[copy.tone];
          const paragraphs = copy.paragraphs(finalNoteCount);
          const hasColonLead = paragraphs.some((p) => p.endsWith('：'));

          return (
            <div
              className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[#05080a]/94 p-4 sm:p-6"
              role="dialog"
              aria-modal="true"
              aria-labelledby="complete-heading"
              data-testid="run-complete-modal"
            >
              <div
                className={`horror-scroll max-h-[90vh] w-full max-w-[540px] overflow-y-auto border p-7 text-center shadow-[0_28px_80px_rgba(0,0,0,0.96)] sm:p-8 ${tone.shell}`}
              >
                <div
                  className={`font-mono-meter flex items-center justify-center gap-2 text-[11px] tracking-[0.28em] ${tone.badge}`}
                >
                  {endingKind === 'true' ? (
                    <Sparkles className="h-3.5 w-3.5" />
                  ) : endingKind === 'hidden' ? (
                    <ShieldAlert className="h-3.5 w-3.5" />
                  ) : (
                    <FileText className="h-3.5 w-3.5" />
                  )}
                  <span>{copy.badge}</span>
                </div>
                <h2
                  id="complete-heading"
                  className={`font-display-horror mt-2 text-3xl tracking-[0.3em] ${tone.title}`}
                >
                  {copy.title}
                </h2>
                <div
                  className={`mt-4 space-y-2.5 text-left text-[13px] leading-relaxed tracking-wider ${tone.body}`}
                >
                  {paragraphs.map((para, idx) => (
                    <React.Fragment key={idx}>
                      <p>{para}</p>
                      {copy.emphasis && para.endsWith('：') && (
                        <p
                          className="font-serif-cn my-2 border border-[#5c4e32]/50 bg-[#dfd3ae] px-3 py-1.5 text-center text-[13px] font-semibold italic tracking-[0.16em] text-[#a8271f]"
                          data-testid="ending-emphasis"
                        >
                          {copy.emphasis}
                        </p>
                      )}
                    </React.Fragment>
                  ))}
                  {copy.emphasis && !hasColonLead && (
                    <p
                      className="font-serif-cn my-2 border border-[#5c4e32]/50 bg-[#dfd3ae] px-3 py-1.5 text-center text-[13px] font-semibold italic tracking-[0.16em] text-[#a8271f]"
                      data-testid="ending-emphasis"
                    >
                      {copy.emphasis}
                    </p>
                  )}
                </div>

                {endingKind === 'normal' && finalNoteCount < STORY_NOTES.length && (
                  <p className="mt-3.5 border border-[#3d5566]/45 bg-[#0c161f] px-3 py-2 text-left text-[11px] leading-relaxed tracking-wider text-[#9dc0d8]">
                    {NORMAL_ENDING_HINT}
                  </p>
                )}

                <div
                  className={`font-mono-meter mt-5 grid grid-cols-2 gap-2 border-y py-4 text-left text-xs tabular-nums ${tone.stats}`}
                >
                  <div>
                    巡楼时长：
                    <span className="text-[#f4f0e4]">{corridorDwellSecRef.current}s</span>
                  </div>
                  <div>
                    峰值心率：
                    <span className="font-semibold text-[#ff8a7d]">{peakBpmRef.current} BPM</span>
                  </div>
                  <div>
                    老周笔记：
                    <span className="text-[#e2b857]">
                      {finalNoteCount}/{STORY_NOTES.length}
                    </span>
                  </div>
                  <div>
                    异常档案：
                    <span className="text-[#84c490]">
                      {archiveState.unlockedAnomalyIds.length}/12 项
                    </span>
                  </div>
                </div>

                <div className="mt-6 flex flex-col gap-2.5">
                  <button
                    type="button"
                    data-testid="complete-restart-btn"
                    onClick={onRestartPatrol}
                    className={`flex w-full cursor-pointer items-center justify-center gap-2 border py-3 text-sm font-semibold tracking-[0.28em] transition-colors ${tone.primary}`}
                  >
                    <RotateCcw className="h-4 w-4" />
                    <span>再巡一夜</span>
                  </button>
                  <button
                    type="button"
                    onClick={onReturnTitle}
                    className="flex w-full cursor-pointer items-center justify-center gap-2 border border-[#588060]/45 bg-[#0b1210] py-3 text-sm tracking-[0.25em] text-[#c7d3be] transition-colors hover:border-[#e2b857] hover:text-[#f8e7c2]"
                  >
                    <span>返回封面</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Interactive 1999 Iron Meter Box Close-Up Modal */}
        <MeterInspectModal
          manifest={inspectingManifest}
          alreadyResolved={Boolean(
            inspectingManifest && checkedMeterIds.includes(inspectingManifest.meterId)
          )}
          resolvedAsAnomaly={Boolean(
            inspectingManifest && flaggedAnomalyMeterIds.includes(inspectingManifest.meterId)
          )}
          confirmSignLabel={
            inspectingManifest?.isMasterMeter
              ? '这是四〇四的销户签字。落笔就收不回了。'
              : null
          }
          onDecision={handleMeterDecision}
          onClose={() => setInspectingMeterId(null)}
        />
        {isPrologue && inspectingManifest && prologueModalError && (
          <div
            role="alert"
            data-testid="prologue-meter-guard-toast"
            className="pointer-events-none fixed left-1/2 top-5 z-50 w-[min(620px,92vw)] -translate-x-1/2 border-2 border-[#ff4a3c] bg-[#2a0806]/96 px-5 py-3 text-center text-xs font-semibold leading-relaxed tracking-wider text-[#ffe2db] shadow-[0_14px_40px_rgba(0,0,0,0.95)]"
          >
            【老周】{prologueModalError}
          </div>
        )}

        {/* Lao Zhou Handwritten Investigation Note Overlay */}
        <StoryNoteModal
          note={activeStoryNote}
          collectedCount={archiveState.collectedNoteIds.length}
          totalNotes={STORY_NOTES.length}
          onClose={() => {
            const title = activeStoryNote?.title;
            setActiveStoryNote(null);
            if (title) {
              setToast(`已收录「${title}」（老周笔记 ${archiveStateRef.current.collectedNoteIds.length}/${STORY_NOTES.length}）。`);
            }
          }}
        />

        {/* Stairwell Ascent Floor-Stamp Curtain — lifts only when the 3D engine finishes the new floor */}
        {curtainSnapshot && (
          <FloorTransitionOverlay
            visible={floorTransition !== null}
            targetFloor={curtainSnapshot.targetFloor}
            maxFloor={MAX_FLOOR}
            clockString={curtainSnapshot.clockString}
            theme={curtainSnapshot.theme}
            progressPercent={curtainSnapshot.progress.percent}
            progressLabel={curtainSnapshot.progress.label}
          />
        )}
        {/* Lao Zhou 6F Prologue 3-Beat Climax Overlay (Forged Signature -> Red Ink -> Live 3D Jump Scare -> Aftermath Cut) */}
        <PrologueClimaxOverlay
          open={isPrologueClimaxOpen}
          jumpScarePlaying={prologueJumpScarePlaying}
          showAftermathCaption={prologueShowAftermath}
          onWriteRedNote={() => ambientAudio.playRedPenScratch()}
          onTrigger3DJumpScare={handleTrigger3DJumpScare}
          onComplete={() => onCompletePrologue?.()}
        />
      </div>
    </>
  );
};

/**
 * 外层壳：为每个巡楼会话创建独立的 store，并用 Provider 下发。
 * App.tsx 的 `key={sessionKey}` 会让「重新巡楼」得到全新状态，无需手动 reset。
 */
export const CorridorPreview: React.FC<CorridorPreviewProps> = (props) => {
  // 惰性构造：compileFloorLayout 只跑一次，后续 props 变化不重建 store
  const initialStateRef = useRef<ReturnType<typeof buildInitialGameState> | null>(null);
  if (initialStateRef.current === null) {
    initialStateRef.current = buildInitialGameState(
      props.flashlightOn,
      props.mode,
      props.initialCheckpoint,
      props.initialFloor
    );
  }
  const store = useCreateGameStore(initialStateRef.current);
  return (
    <GameStoreProvider store={store}>
      <CorridorPreviewBody {...props} gameStore={store} />
    </GameStoreProvider>
  );
};

/**
 * 与旧实现逐字对齐的初始状态：
 * ?stress / ?battery / ?floor URL 覆盖，以及出生点的初始心率。
 */
function buildInitialGameState(
  flashlightOn: boolean,
  mode: 'patrol' | 'prologue' = 'patrol',
  checkpoint: RunCheckpoint | null = null,
  initialFloor?: number
) {
  const isPrologue = mode === 'prologue';
  const initialStress = isPrologue ? 0 : parseInitialStressFromUrl();
  const floorNumber = isPrologue
    ? 6
    : checkpoint
      ? checkpoint.floorNumber
      : initialFloor !== undefined
        ? Math.max(1, Math.min(MAX_FLOOR, Math.round(initialFloor)))
        : parseInitialFloorFromUrl();
  const compiled = compileFloorLayout(floorNumber);
  return createInitialGameState({
    batteryPercent: !isPrologue && checkpoint ? checkpoint.batteryPercent : parseInitialBatteryFromUrl(),
    acuteStress: initialStress,
    ghostGazeIntensity: initialStress > 0.8 ? 0.95 : 0,
    ghostDistance: initialStress > 0.8 ? 3.5 : Infinity,
    cardiacOverloadSec: 0,
    corridorDwellSec: initialStress > 0.8 ? 40 : 0,
    floorNumber,
    locationLabel: compiled.topologyTitle,
    activeTaboo: parseInitialTabooFromUrl(),
    heartbeat: computeHeartbeatState({
      corridorElapsedSec: initialStress > 0.8 ? 40 : 0,
      triggerTimestampsMs: initialStress > 0.8 ? [Date.now() - 1000] : [],
      nowMs: Date.now(),
      flashlightOff: !flashlightOn,
      acuteStress: initialStress,
      ghostGazeIntensity: initialStress > 0.8 ? 0.95 : 0,
    }),
  });
}
