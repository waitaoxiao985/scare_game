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
import { FLOOR_THEMES, getFloorTheme, type FloorTheme } from '../scene/floorTheme';
import { SCENE_WARMUP_STAGES } from '../utils/sceneWarmupEngine';
import { DEFAULT_GAME_SETTINGS, type GameSettings } from '../utils/gameSettings';
import {
  loadArchiveState,
  recordDeathInArchive,
  recordRunCompletionInArchive,
  saveArchiveState,
  unlockAnomalyInArchive,
  unlockNoteInArchive,
  type EndingKind,
  type PersistentArchiveState,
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
  getTutorialHint,
  loadTutorialCompleted,
  saveTutorialCompleted,
} from '../utils/tutorialEngine';
import { compileFloorLayout, type CompiledFloorData } from '../utils/buildingLayouts';
import { PLAYER_SPAWN, VOID_FOG_CONFIG } from '../utils/floorLayout';
import type { FootstepVariant } from '../utils/footstepEngine';
import {
  advanceDarknessExposure,
  canTriggerHallucination,
  computeNextHallucinationDelay,
  HALLUCINATION_CONFIG,
  pickNextHallucinationEffect,
  type HallucinationEffect,
  type HallucinationEffectId,
} from '../utils/hallucinationEngine';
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
  OPERA_LOOK_DOWN_PITCH_RAD,
  stepRuleTaboo,
  type ActiveRuleTaboo,
  type MeterDecision,
} from '../utils/ruleEngine';
import {
  Corridor3DScene,
  type ActiveHorrorTriggerState,
  type GhostTelemetryPayload,
  type LocationTelemetryPayload,
  type PlayerTelemetryPayload,
} from './Corridor3DScene';

const HALLUCINATION_NOISE_DATA_URI =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.82' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='120' height='120' filter='url(%23n)' opacity='0.9'/%3E%3C/svg%3E\")";

/** Highest reachable floor; 7F is the rooftop finale floor (single source: floorTheme). */
const MAX_FLOOR = FLOOR_THEMES.length;

function parseInitialBatteryFromUrl(): number {
  if (typeof window === 'undefined') return BATTERY_CONFIG.maxPercent;
  const raw = new URLSearchParams(window.location.search).get('battery');
  if (!raw) return BATTERY_CONFIG.maxPercent;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return BATTERY_CONFIG.maxPercent;
  return Number(Math.max(0, Math.min(BATTERY_CONFIG.maxPercent, parsed)).toFixed(2));
}

function parseInitialStressFromUrl(): number {
  if (typeof window === 'undefined') return 0;
  const raw = new URLSearchParams(window.location.search).get('stress');
  if (!raw) return 0;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.min(1, parsed));
}

/** ?floor=7 — jump straight to a floor's theme (debug / screenshot friendly). */
function parseInitialFloorFromUrl(): number {
  if (typeof window === 'undefined') return 1;
  const raw = new URLSearchParams(window.location.search).get('floor');
  if (!raw) return 1;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return 1;
  return Math.max(1, Math.min(FLOOR_THEMES.length, Math.round(parsed)));
}

/** ?taboo=red | ?taboo=opera — start directly inside an active Rule 3/4 taboo (test/demo helper). */
function parseInitialTabooFromUrl(): ActiveRuleTaboo | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('taboo');
  if (raw === 'red') return createRuleTaboo('red_light_freeze');
  if (raw === 'opera') return createRuleTaboo('opera_look_down');
  return null;
}

function formatClockForFloor(floor: number): string {
  const totalMin = 5 + Math.round(((floor - 1) / (MAX_FLOOR - 1)) * 350);
  const hh = Math.floor(totalMin / 60) % 24;
  const mm = totalMin % 60;
  return `1999-11-27 ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export interface CardiacArrestSummary {
  elapsedSec: number;
  metersChecked: number;
  totalMeters: number;
  peakBpm: number;
  encounters: number;
  zoneName: string;
}

interface CorridorPreviewProps {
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
  onToggleAudio: () => void;
  onStomp: () => void;
  onOpenClipboard: () => void;
  onOpenSettings?: () => void;
  onQuitDesktop?: () => void;
  onPause: () => void;
  onResume: () => void;
  onCardiacArrest: () => void;
  onRestartPatrol: () => void;
  onReturnTitle: () => void;
}

/**
 * Interactive expanded 1F 3D residential floor gameplay phase.
 * Coordinates elongated multi-corner exploration, 4 meter checkpoints, 10 batteries,
 * pale-shroud 3D female ghost encounters, transparent bottom hint bar, and >=180 BPM
 * 5-second sudden cardiac death (Game Over) with standstill & battery self-rescue.
 */
export const CorridorPreview: React.FC<CorridorPreviewProps> = ({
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
  onToggleAudio,
  onStomp,
  onOpenClipboard,
  onOpenSettings,
  onQuitDesktop,
  onPause,
  onResume,
  onCardiacArrest,
  onRestartPatrol,
  onReturnTitle,
}) => {
  const [initialStress] = useState<number>(() => parseInitialStressFromUrl());
  const [floorNumber, setFloorNumber] = useState<number>(() => parseInitialFloorFromUrl());
  const activeFloor = useMemo(() => compileFloorLayout(floorNumber), [floorNumber]);
  const [openMeterIds, setOpenMeterIds] = useState<string[]>([]);
  const [checkedMeterIds, setCheckedMeterIds] = useState<string[]>([]);
  const [nearbyMeterId, setNearbyMeterId] = useState<string | null>(null);
  const [openDoorIds, setOpenDoorIds] = useState<string[]>([]);
  const [unlockedDoorIds, setUnlockedDoorIds] = useState<string[]>([]);
  const [collectedKeyIds, setCollectedKeyIds] = useState<string[]>([]);
  const [powerRestored, setPowerRestored] = useState<boolean>(false);
  const [hidingWardrobeId, setHidingWardrobeId] = useState<string | null>(null);
  const [nearbyInteractiveDoorId, setNearbyInteractiveDoorId] = useState<string | null>(null);
  const [nearbyKeyId, setNearbyKeyId] = useState<string | null>(null);
  const [nearbyBreaker, setNearbyBreaker] = useState<boolean>(false);
  const [nearbyWardrobeId, setNearbyWardrobeId] = useState<string | null>(null);
  const [locationInfo, setLocationInfo] = useState<LocationTelemetryPayload>(() => {
    const initialFloor = compileFloorLayout(parseInitialFloorFromUrl());
    return {
      label: initialFloor.topologyTitle,
      roomKey: null,
      isAtStairwell: false,
    };
  });
  const [muted, setMuted] = useState(() => ambientAudio.isMuted());
  const [toast, setToast] = useState<string>(() => {
    const f = parseInitialFloorFromUrl();
    const compiled = compileFloorLayout(f);
    const theme = getFloorTheme(f);
    return f === 1
      ? `已进入幸福里 4 号楼 1F「${compiled.topologyTitle}」。无地图硬核巡楼——留意墙面门牌与导向牌，进屋查表、寻钥匙、必要时躲进木柜！`
      : `已进入 ${f}F「${compiled.topologyTitle}」。${theme.tagline}`;
  });
  const [activeTrigger, setActiveTrigger] = useState<ActiveHorrorTriggerState | null>(null);
  const [encounterCount, setEncounterCount] = useState(0);
  const [heartbeatState, setHeartbeatState] = useState<HeartbeatState>(() =>
    computeHeartbeatState({
      corridorElapsedSec: initialStress > 0.8 ? 40 : 0,
      triggerTimestampsMs: initialStress > 0.8 ? [Date.now() - 1000] : [],
      nowMs: Date.now(),
      flashlightOff: !flashlightOn,
      acuteStress: initialStress,
      ghostGazeIntensity: initialStress > 0.8 ? 0.95 : 0,
    })
  );
  const [cardiacOverloadSec, setCardiacOverloadSec] = useState(0);
  const [isCalmingBreath, setIsCalmingBreath] = useState(false);
  const [ghostGazeLevel, setGhostGazeLevel] = useState(0);
  const [forceGhostTick, setForceGhostTick] = useState(0);
  const [arrestSummary, setArrestSummary] = useState<CardiacArrestSummary | null>(null);
  const [lastHeartbeatAt, setLastHeartbeatAt] = useState(0);
  const [beatFlashActive, setBeatFlashActive] = useState(false);
  const [darknessSec, setDarknessSec] = useState(0);
  const [activeHallucination, setActiveHallucination] = useState<HallucinationEffect | null>(null);
  const [batteryPercent, setBatteryPercent] = useState<number>(() => parseInitialBatteryFromUrl());
  const [lowBatFlickerPulse, setLowBatFlickerPulse] = useState(false);
  const [collectedPickupIds, setCollectedPickupIds] = useState<string[]>([]);
  const [nearbyPickupId, setNearbyPickupId] = useState<string | null>(null);
  const [hoveredPickupId, setHoveredPickupId] = useState<string | null>(null);
  // Dynamically respawned emergency batteries (low-battery anti-softlock); merged over the static floor layout
  const [respawnedPickups, setRespawnedPickups] = useState<BatteryPickupSpec[]>([]);
  const [respawnedCollectedIds, setRespawnedCollectedIds] = useState<string[]>([]);
  const batteryRespawnCooldownRef = useRef(0);
  // First-patrol step-by-step tutorial ( veterans never see it again — persisted via localStorage)
  const [tutorialStep, setTutorialStep] = useState<'move' | 'inspect' | 'ascend' | 'done'>(() =>
    loadTutorialCompleted() ? 'done' : 'move'
  );
  // Stomp full-screen warm flash overlay intensity (0..1, decays in an effect)
  const [stompFlash, setStompFlash] = useState(0);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [runComplete, setRunComplete] = useState(false);
  const [endingKind, setEndingKind] = useState<EndingKind>('normal');

  // Interactive Rule-Horror Gameplay State (Meter Inspection, Story Notes, Door Knocking, Rule 3/4 Taboos, Sprint, Archive)
  const [archiveState, setArchiveState] = useState<PersistentArchiveState>(() => loadArchiveState());
  const [inspectingMeterId, setInspectingMeterId] = useState<string | null>(null);
  const [flaggedAnomalyMeterIds, setFlaggedAnomalyMeterIds] = useState<string[]>([]);
  const [blackoutVerified, setBlackoutVerified] = useState(false);
  const [nearbyNoteId, setNearbyNoteId] = useState<string | null>(null);
  const [activeStoryNote, setActiveStoryNote] = useState<StoryNoteSpec | null>(null);
  const [collectedNoteIds, setCollectedNoteIds] = useState<string[]>([]);
  const [nearbyDoorSuffix, setNearbyDoorSuffix] = useState<ResidentDoorAnchor['unitSuffix'] | null>(null);
  const [activeTaboo, setActiveTaboo] = useState<ActiveRuleTaboo | null>(() => parseInitialTabooFromUrl());
  const [sprintStamina, setSprintStamina] = useState(100);
  const [isSprinting, setIsSprinting] = useState(false);
  const [floorTransition, setFloorTransition] = useState<{
    targetFloor: number;
    theme: FloorTheme;
    clockString: string;
  } | null>(null);
  const [sceneReady, setSceneReady] = useState(false);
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
  const corridorDwellSecRef = useRef(initialStress > 0.8 ? 40 : 0);
  const darknessSecRef = useRef(0);
  // Tracks continuous lit time since the last dark period, so brief flashlight
  // flickers don't reset the hallucination cadence back to its fast initial delay.
  const litRecoverySecRef = useRef(0);
  const batteryPercentRef = useRef<number>(batteryPercent);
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
  const heartbeatStateRef = useRef<HeartbeatState>(heartbeatState);
  const acuteStressRef = useRef<number>(initialStress);
  const ghostGazeRef = useRef<number>(initialStress > 0.8 ? 0.95 : 0);
  const ghostDistanceRef = useRef<number>(initialStress > 0.8 ? 3.5 : Infinity);
  const isStationaryRef = useRef<boolean>(true);
  const isSprintingRef = useRef<boolean>(false);
  const cameraPitchRef = useRef<number>(PLAYER_SPAWN.pitch);
  const justStompedRef = useRef<boolean>(false);
  const cardiacOverloadSecRef = useRef<number>(0);
  const peakBpmRef = useRef<number>(heartbeatState.bpm);
  const encounterCountRef = useRef<number>(0);
  const checkedMetersCountRef = useRef<number>(0);
  const gameOverFiredRef = useRef<boolean>(false);
  const beatFlashTimerRef = useRef<number | null>(null);
  const footstepCountRef = useRef(0);
  const locationLabelRef = useRef<string>(activeFloor.topologyTitle);
  const hidingWardrobeIdRef = useRef<string | null>(null);
  // Live player world position (pushed via player telemetry at ~10Hz; feeds battery replenish)
  const playerPosRef = useRef<{ x: number; z: number }>({
    x: PLAYER_SPAWN.x,
    z: PLAYER_SPAWN.z,
  });

  const isModalOverlayOpen =
    inspectingMeterId !== null ||
    activeStoryNote !== null ||
    floorTransition !== null ||
    settingsOpen;
  const isSceneFrozen = paused || !sceneReady || gameOver || runComplete || isModalOverlayOpen;

  // Release pointer lock whenever any modal opens so the player immediately regains cursor control.
  useEffect(() => {
    if (isSceneFrozen && typeof document !== 'undefined' && document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  }, [isSceneFrozen]);

  useEffect(() => {
    activeTabooRef.current = activeTaboo;
  }, [activeTaboo]);

  useEffect(() => {
    archiveStateRef.current = archiveState;
  }, [archiveState]);

  useEffect(() => {
    if (floorNumber > archiveStateRef.current.maxFloorReached) {
      const nextArch = { ...archiveStateRef.current, maxFloorReached: floorNumber };
      archiveStateRef.current = nextArch;
      saveArchiveState(nextArch);
      setArchiveState(nextArch);
    }
  }, [floorNumber]);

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

  // ===== Tutorial progression: derive next step from live floor state =====
  useEffect(() => {
    setTutorialStep((prev) => {
      if (prev === 'done') return prev;
      const next = advanceTutorial({ step: prev }, {
        floorNumber,
        checkedMeters: checkedMeterIds.length,
        totalMeters: activeFloor.meters.length,
      });
      if (next.step === 'done') {
        saveTutorialCompleted();
      }
      return next.step;
    });
  }, [floorNumber, checkedMeterIds.length, activeFloor.meters.length]);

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

  const handleFootstep = useCallback((variant: FootstepVariant) => {
    footstepCountRef.current += 1;
    document.body.dataset.lastFootstep = variant;
    document.body.dataset.footstepCount = String(footstepCountRef.current);
  }, []);

  useEffect(() => {
    hidingWardrobeIdRef.current = hidingWardrobeId;
  }, [hidingWardrobeId]);

  const handleLocationChange = useCallback((loc: LocationTelemetryPayload) => {
    locationLabelRef.current = loc.label;
    setLocationInfo(loc);
  }, []);

  const totalMetersOnFloor = activeFloor.meters.length;
  const allMetersChecked = checkedMeterIds.length >= totalMetersOnFloor;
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

  // ===== First-patrol tutorial hint =====
  const tutorialHint = useMemo(
    () => getTutorialHint({ step: tutorialStep }),
    [tutorialStep]
  );

  const activePickupId = hoveredPickupId ?? nearbyPickupId;
  const activePickup = activePickupId
    ? allFloorBatteries.find((p) => p.id === activePickupId) ?? null
    : null;
  const nearbyMeter = nearbyMeterId
    ? activeFloor.meters.find((m) => m.id === nearbyMeterId) ?? null
    : null;
  const nearbyNoteSpec = nearbyNoteId
    ? STORY_NOTES.find((n) => n.id === nearbyNoteId) ?? null
    : null;
  const nearbyInteractiveDoor = nearbyInteractiveDoorId
    ? activeFloor.doors.find((d) => d.id === nearbyInteractiveDoorId) ?? null
    : null;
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
  const inDarkness = isPlayerInDarkness(flashlightOn, batteryPercent);
  const lowBatteryWarning = computeLowBatteryWarningState(batteryPercent, flashlightOn, 0);
  const lowBatteryWarningActive =
    !isSceneFrozen && !clipboardOpen && !archiveOpen && lowBatteryWarning.isWarningActive;
  const remainingPickupsCount = Math.max(
    0,
    allFloorBatteries.length - collectedBatteryIdSet.size
  );
  const remainingFlashlightSec = estimateBatteryRemainingSec(batteryPercent);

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
    // Avoid a full React re-render whenever the computed state is byte-identical
    setHeartbeatState((prev) =>
      prev.bpm === next.bpm &&
      prev.tension === next.tension &&
      prev.level === next.level &&
      prev.volume === next.volume &&
      prev.intervalMs === next.intervalMs
        ? prev
        : next
    );
    setIsCalmingBreath(calmingNow);
    return next;
  }, []);

  const handleGhostTelemetry = useCallback(
    (payload: GhostTelemetryPayload) => {
      if (gameOverFiredRef.current) return;
      // Preserve ?stress=1 test override if ghost hasn't manifested yet
      if (!(initialStress > 0.8 && payload.mode === 'hidden')) {
        ghostGazeRef.current = payload.gazeIntensity;
        ghostDistanceRef.current = payload.distance;
      }
      isStationaryRef.current = payload.isStationary;
      // Only lift gaze level into React state on a meaningful change (2-decimal quantization)
      const quantizedGaze = Math.round(ghostGazeRef.current * 100) / 100;
      setGhostGazeLevel((prev) => (prev === quantizedGaze ? prev : quantizedGaze));

      if (payload.justManifested) {
        encounterCountRef.current += 1;
        setEncounterCount(encounterCountRef.current);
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
    [initialStress]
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
      setBatteryPercent(restored);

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
    if (!nearbyBreaker || !activeFloor.breaker || powerRestored || gameOverFiredRef.current) {
      return false;
    }
    setPowerRestored(true);
    ambientAudio.playBreakerThrow();
    setToast(
      `「${activeFloor.breaker.label}」已拉合！走廊应急绿灯亮起，安全出口铁门电磁锁已解除。`
    );
    return true;
  }, [nearbyBreaker, activeFloor.breaker, powerRestored]);

  const interactNearbyMeter = useCallback(() => {
    if (!nearbyMeterId || gameOverFiredRef.current) return false;
    const spec = activeFloor.meters.find((m) => m.id === nearbyMeterId);
    if (!spec) return false;

    ambientAudio.playPaperFlip();
    setOpenMeterIds((prev) => (prev.includes(spec.id) ? prev : [...prev, spec.id]));
    setInspectingMeterId(spec.id);
    return true;
  }, [nearbyMeterId, activeFloor.meters]);

  const interactNearbyDoor = useCallback(() => {
    if (!nearbyInteractiveDoorId || gameOverFiredRef.current) return false;
    const door = activeFloor.doors.find((d) => d.id === nearbyInteractiveDoorId);
    if (!door) return false;

    const isOpen = openDoorIds.includes(door.id);
    const isUnlocked = unlockedDoorIds.includes(door.id);
    const hasKey = door.lockedByKeyId ? collectedKeyIds.includes(door.lockedByKeyId) : true;
    const evalRes = evaluateDoorInteract(door, isOpen, isUnlocked, hasKey);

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
  ]);

  const toggleHideInWardrobe = useCallback(() => {
    if (gameOverFiredRef.current) return false;
    if (hidingWardrobeId) {
      setHidingWardrobeId(null);
      ambientAudio.playWardrobeToggle(false);
      setToast('你轻手轻脚推开百叶柜门走了出来。');
      return true;
    }
    if (!nearbyWardrobeId) return false;
    const wb = activeFloor.wardrobes.find((w) => w.id === nearbyWardrobeId);
    if (!wb) return false;
    setHidingWardrobeId(wb.id);
    ambientAudio.playWardrobeToggle(true);
    setToast(
      flashlightOnRef.current
        ? `已藏身「${wb.label}」内！快按 [F] 关掉手电，屏息透过百叶缝隙观察外头动静。`
        : `已藏身「${wb.label}」内，屏息躲避怨灵——再按 [E] 推门离开。`
    );
    return true;
  }, [hidingWardrobeId, nearbyWardrobeId, activeFloor.wardrobes]);

  const handleMeterDecision = useCallback(
    (decision: MeterDecision) => {
      if (!inspectingMeterId || gameOverFiredRef.current) return;
      const manifest = floorScenario.meters[inspectingMeterId];
      if (!manifest) return;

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
        if (nextChecked.length >= totalMetersOnFloor) {
          const needBreakerHint =
            activeFloor.breaker && !powerRestored
              ? `请再拉合「${activeFloor.breaker.label}」解除楼梯间断电闭锁！`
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
      activeFloor.stairExit.label,
      powerRestored,
      floorNumber,
      recalcHeartbeat,
      unlockAnomaly,
    ]
  );

  const handleKnockDoor = useCallback(() => {
    if (!nearbyDoorSuffix || gameOverFiredRef.current || isSceneFrozen) return false;
    const res = evaluateDoorKnock(
      nearbyDoorSuffix,
      floorNumber,
      floorScenario.blackoutTargetUnit,
      blackoutVerified
    );

    ambientAudio.playKnockDoor();
    if (res.kind === 'cough_verified') {
      window.setTimeout(() => {
        ambientAudio.playCoughBehindDoor();
      }, 360);
      setBlackoutVerified(true);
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
    isSceneFrozen,
    floorNumber,
    floorScenario.blackoutTargetUnit,
    blackoutVerified,
    unlockAnomaly,
    recalcHeartbeat,
  ]);

  // Ascend to the next floor with brief stairwell transition curtain, or finish on 7F with Dual Ending.
  const ascendGuardRef = useRef(0);
  const ascendFloor = useCallback(() => {
    const now = Date.now();
    if (now - ascendGuardRef.current < 1600) return;
    ascendGuardRef.current = now;

    if (floorNumber >= MAX_FLOOR) {
      const totalAnomalies = archiveStateRef.current.unlockedAnomalyIds.length;
      const totalNotes = Math.max(
        collectedNoteIds.length,
        archiveStateRef.current.collectedNoteIds.length
      );
      const computedEnding = evaluateEnding(totalAnomalies, totalNotes);
      const updatedArchive = recordRunCompletionInArchive(
        archiveStateRef.current,
        computedEnding,
        MAX_FLOOR
      );
      archiveStateRef.current = updatedArchive;
      saveArchiveState(updatedArchive);
      setArchiveState(updatedArchive);
      setEndingKind(computedEnding);
      setRunComplete(true);
      ambientAudio.playSignCheck();
      setToast(
        computedEnding === 'true'
          ? '顶层总表核对完毕。你带着老周的台账与异常证据走出了四号楼——404 终于结案。'
          : '顶层总表核对完毕。天快亮了——你活着走出了幸福里 4 号楼。'
      );
      return;
    }

    const nextFloor = floorNumber + 1;
    const nextTheme = getFloorTheme(nextFloor);
    ambientAudio.playStairAscend();
    setFloorTransition({
      targetFloor: nextFloor,
      theme: nextTheme,
      clockString: formatClockForFloor(nextFloor),
    });

    const tSwap = window.setTimeout(() => {
      const nextCompiled = compileFloorLayout(nextFloor);
      setFloorNumber(nextFloor);
      setOpenMeterIds([]);
      setCheckedMeterIds([]);
      setFlaggedAnomalyMeterIds([]);
      setOpenDoorIds([]);
      setUnlockedDoorIds([]);
      setCollectedKeyIds([]);
      setPowerRestored(false);
      setHidingWardrobeId(null);
      setNearbyInteractiveDoorId(null);
      setNearbyKeyId(null);
      setNearbyBreaker(false);
      setNearbyWardrobeId(null);
      setBlackoutVerified(false);
      setInspectingMeterId(null);
      setNearbyMeterId(null);
      setNearbyNoteId(null);
      setNearbyDoorSuffix(null);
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

    const tHide = window.setTimeout(() => {
      const nextCompiled = compileFloorLayout(nextFloor);
      setFloorTransition(null);
      setToast(
        nextFloor >= MAX_FLOOR
          ? `已登上 ${nextFloor}F 顶层天台「${nextCompiled.topologyTitle}」。进机房查表并拉闸，结束这一夜的巡楼。`
          : `已登上 ${nextFloor}F「${nextCompiled.topologyTitle}」。${nextTheme.tagline}`
      );
    }, 1450);

    floorTransitionTimersRef.current.push(tSwap, tHide);
  }, [floorNumber, collectedNoteIds.length]);

  const handlePrimaryInteract = useCallback(() => {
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
    if (toggleHideInWardrobe()) return;
    if (locationInfo.isAtStairwell) {
      if (ascendGate.allowed) {
        ascendFloor();
      } else {
        ambientAudio.playLockedDoorRattle();
        setToast(ascendGate.reason ?? '安全出口尚未解锁。');
      }
      return;
    }
    const remaining = Math.max(0, totalMetersOnFloor - checkedMeterIds.length);
    if (remaining > 0) {
      setToast(
        `附近暂无可交互物件。本层尚余 ${remaining} 处电表，请沿走廊推开各房间门牌搜寻钥匙、电表与配电闸。`
      );
    } else if (activeFloor.breaker && !powerRestored) {
      setToast(
        `本层电表已全数核验，请前往配电间拉合「${activeFloor.breaker.label}」解除楼梯间断电锁！`
      );
    } else {
      setToast(
        `${floorNumber}F 巡检条件已齐备，请循绿色安全出口指示牌前往「${activeFloor.stairExit.label}」上楼。`
      );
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
    locationInfo.isAtStairwell,
    ascendGate.allowed,
    ascendGate.reason,
    ascendFloor,
    totalMetersOnFloor,
    checkedMeterIds.length,
    activeFloor.breaker,
    activeFloor.stairExit.label,
    powerRestored,
    floorNumber,
  ]);

  const fireHorrorTrigger = useCallback(() => {
    if (gameOverFiredRef.current || isModalOverlayOpen || hidingWardrobeIdRef.current) return;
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

  useEffect(() => {
    document.body.dataset.heartbeatBpm = String(heartbeatState.bpm);
    document.body.dataset.heartbeatVolume = heartbeatState.volume.toFixed(2);
    document.body.dataset.heartbeatLevel = heartbeatState.level;
    document.body.dataset.cardiacOverloadSec = cardiacOverloadSec.toFixed(2);
    return () => {
      delete document.body.dataset.heartbeatBpm;
      delete document.body.dataset.heartbeatVolume;
      delete document.body.dataset.heartbeatLevel;
      delete document.body.dataset.cardiacOverloadSec;
    };
  }, [heartbeatState, cardiacOverloadSec]);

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
    document.body.dataset.darknessSec = String(Math.floor(darknessSec));
    document.body.dataset.hallucination = activeHallucination ? activeHallucination.id : 'none';
    document.body.dataset.battery = String(Math.round(batteryPercent));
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
      delete document.body.dataset.darknessSec;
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
    darknessSec,
    activeHallucination,
    batteryPercent,
    lowBatteryWarningActive,
    collectedPickupIds.length,
    nearbyPickupId,
    hoveredPickupId,
  ]);

  // 200ms Acute Ghost-Gaze Stress + Active Rule 3/4 Taboo + >=180 BPM Cardiac Arrest Countdown Loop
  useEffect(() => {
    const phase = gameOver || runComplete ? 'gameover' : paused ? 'paused' : 'playing';
    if (!canPlayHeartbeat(phase, clipboardOpen, archiveOpen) || isModalOverlayOpen) {
      return;
    }

    const stressIntervalId = window.setInterval(() => {
      if (gameOverFiredRef.current) return;
      const dtSec = 0.2;
      let nextStress = advanceAcuteStress(acuteStressRef.current, {
        ghostGazeIntensity: ghostGazeRef.current,
        ghostDistance: ghostDistanceRef.current,
        activeTrigger: activeTriggerRef.current !== null,
        isStationary: isStationaryRef.current,
        inDarkness: isPlayerInDarkness(flashlightOnRef.current, batteryPercentRef.current),
        dtSec,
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
          setActiveTaboo(null);
          ambientAudio.playSignCheck();
        } else {
          activeTabooRef.current = tabooRes.taboo;
          setActiveTaboo(tabooRes.taboo);
        }
      } else {
        justStompedRef.current = false;
      }

      acuteStressRef.current = nextStress;
      const liveHb = recalcHeartbeat();

      const overloadStep = advanceCardiacOverload(cardiacOverloadSecRef.current, liveHb.bpm, dtSec);
      cardiacOverloadSecRef.current = overloadStep.overloadSec;
      setCardiacOverloadSec((prev) => (prev === overloadStep.overloadSec ? prev : overloadStep.overloadSec));

      if (overloadStep.isCardiacArrest) {
        gameOverFiredRef.current = true;
        const updatedArchive = recordDeathInArchive(archiveStateRef.current, floorNumber);
        archiveStateRef.current = updatedArchive;
        saveArchiveState(updatedArchive);
        setArchiveState(updatedArchive);

        ambientAudio.playCardiacFlatline();
        setArrestSummary({
          elapsedSec: corridorDwellSecRef.current,
          metersChecked: checkedMetersCountRef.current,
          totalMeters: totalMetersOnFloor,
          peakBpm: Math.max(peakBpmRef.current, liveHb.bpm),
          encounters: encounterCountRef.current,
          zoneName: locationLabelRef.current,
        });
        onCardiacArrest();
      }
    }, 200);

    return () => {
      window.clearInterval(stressIntervalId);
    };
  }, [
    paused,
    gameOver,
    runComplete,
    clipboardOpen,
    archiveOpen,
    isModalOverlayOpen,
    floorNumber,
    totalMetersOnFloor,
    recalcHeartbeat,
    onCardiacArrest,
    unlockAnomaly,
  ]);

  // Corridor dwell timer + battery drainage + darkness exposure + dynamic heartbeat audio loop
  useEffect(() => {
    const phase = gameOver || runComplete ? 'gameover' : paused ? 'paused' : 'playing';
    if (!canPlayHeartbeat(phase, clipboardOpen, archiveOpen)) {
      return;
    }

    let cancelled = false;
    let beatTimerId = 0;

    const dwellIntervalId = window.setInterval(() => {
      if (cancelled || gameOverFiredRef.current) return;
      corridorDwellSecRef.current += 1;

      const prevBat = batteryPercentRef.current;
      const nextBat = drainBattery(prevBat, flashlightOnRef.current, 1);
      batteryPercentRef.current = nextBat;
      setBatteryPercent((prev) => (prev === nextBat ? prev : nextBat));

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

      const nextDark = advanceDarknessExposure(
        darknessSecRef.current,
        isPlayerInDarkness(flashlightOnRef.current, nextBat),
        1
      );
      darknessSecRef.current = nextDark;
      setDarknessSec((prev) => (prev === nextDark ? prev : nextDark));
      // Track continuous lit time so a brief flashlight flicker cannot reset the
      // hallucination cadence back to its fast initial delay. Only after the
      // flashlight stays ON for lightRecoverySec do we reset the "already
      // hallucinated" sentinel (which restores the calibrated long initial delay).
      litRecoverySecRef.current = isPlayerInDarkness(flashlightOnRef.current, nextBat)
        ? 0
        : litRecoverySecRef.current + 1;
      if (
        litRecoverySecRef.current >= HALLUCINATION_CONFIG.lightRecoverySec &&
        hasHallucinatedInDarkRef.current
      ) {
        hasHallucinatedInDarkRef.current = false;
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
    }, 1000);

    const scheduleBeat = (initialDelayMs?: number) => {
      if (cancelled || gameOverFiredRef.current) return;
      const delay = initialDelayMs ?? heartbeatStateRef.current.intervalMs;
      beatTimerId = window.setTimeout(() => {
        if (cancelled || gameOverFiredRef.current) return;
        const live = recalcHeartbeat();
        ambientAudio.playHeartbeatPulse(live.volume, live.tension, live.lubDubGapMs);
        setLastHeartbeatAt(Date.now());
        setBeatFlashActive(true);
        if (beatFlashTimerRef.current !== null) {
          window.clearTimeout(beatFlashTimerRef.current);
        }
        beatFlashTimerRef.current = window.setTimeout(() => {
          setBeatFlashActive(false);
          beatFlashTimerRef.current = null;
        }, Math.min(260, live.lubDubGapMs + 85));
        scheduleBeat(live.intervalMs);
      }, delay);
    };

    scheduleBeat(600);

    return () => {
      cancelled = true;
      window.clearInterval(dwellIntervalId);
      window.clearTimeout(beatTimerId);
    };
  }, [paused, gameOver, runComplete, clipboardOpen, archiveOpen, recalcHeartbeat, allFloorBatteries, collectedBatteryIdSet, activeFloor.slabs]);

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
  const hallucinationEligible = canTriggerHallucination(
    gameOver || runComplete ? 'gameover' : paused ? 'paused' : 'playing',
    clipboardOpen,
    archiveOpen,
    inDarkness,
    darknessSec
  );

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
    if (!canScheduleHorrorTrigger(phase, clipboardOpen, archiveOpen)) {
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
  }, [paused, gameOver, runComplete, clipboardOpen, archiveOpen, fireHorrorTrigger]);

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
      if (gameOver) {
        if (e.key === 'Enter' || e.key.toLowerCase() === 'r') {
          e.preventDefault();
          onRestartPatrol();
        }
        return;
      }
      if (paused) {
        if (e.key === 'Escape' || e.key.toLowerCase() === 'p') {
          e.preventDefault();
          onResume();
        }
        return;
      }
      if (clipboardOpen || archiveOpen || isModalOverlayOpen) return;

      const lower = e.key.toLowerCase();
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
      } else if (lower === ' ') {
        // Normal player action: stomp to wake the sound-activated light (or purge Rule 3 await_stomp!).
        e.preventDefault();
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
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    paused,
    gameOver,
    clipboardOpen,
    archiveOpen,
    isModalOverlayOpen,
    nearbyDoorSuffix,
    onPause,
    onResume,
    onRestartPatrol,
    onStomp,
    toggleMute,
    fireHorrorTrigger,
    handlePrimaryInteract,
    handleKnockDoor,
    recalcHeartbeat,
    unlockAnomaly,
    setDockCollapsed,
  ]);

  const overloadRemainingSec = Math.max(
    0,
    HEARTBEAT_CONFIG.lethalHoldSeconds - cardiacOverloadSec
  );
  const overloadRatio = Math.min(1, cardiacOverloadSec / HEARTBEAT_CONFIG.lethalHoldSeconds);
  const showCriticalOverloadBar =
    !isSceneFrozen && (cardiacOverloadSec > 0.05 || heartbeatState.isCriticalOverload);
  const showRuleTabooBanner =
    !isSceneFrozen && !showCriticalOverloadBar && activeTaboo !== null;
  const isLookingDownNow = cameraPitchRef.current <= OPERA_LOOK_DOWN_PITCH_RAD;

  const nearbyDoorActionLabel = useMemo(() => {
    if (!nearbyInteractiveDoor) return null;
    const isOpen = openDoorIds.includes(nearbyInteractiveDoor.id);
    if (isOpen) return `[E] 掩上门 · ${nearbyInteractiveDoor.label}`;
    const isUnlocked = unlockedDoorIds.includes(nearbyInteractiveDoor.id);
    if (nearbyInteractiveDoor.lockedByKeyId && !isUnlocked) {
      const hasKey = collectedKeyIds.includes(nearbyInteractiveDoor.lockedByKeyId);
      if (hasKey) {
        return `[E] 开锁推门 · ${nearbyInteractiveDoor.label} (${nearbyInteractiveDoor.requiredKeyLabel ?? '钥匙'})`;
      }
      return `[E] 已上锁 · ${nearbyInteractiveDoor.label}（需${nearbyInteractiveDoor.requiredKeyLabel ?? '钥匙'}）`;
    }
    return `[E] 推开门 · ${nearbyInteractiveDoor.label}`;
  }, [nearbyInteractiveDoor, openDoorIds, unlockedDoorIds, collectedKeyIds]);

  const primaryPromptText = useMemo(() => {
    if (hidingWardrobe) return `[E] 推开柜门离开 · ${hidingWardrobe.label}`;
    if (nearbyNoteSpec) return `[E] 拾取老周笔记 · ${nearbyNoteSpec.shortLabel}`;
    if (nearbyKey) return `[E] 拾取钥匙 · ${nearbyKey.label}`;
    if (activePickup)
      return `[点击 / E] 拾取 ${activePickup.label} (+${BATTERY_CONFIG.pickupRestorePercent}% · 降心率)`;
    if (nearbyBreaker && activeFloor.breaker && !powerRestored)
      return `[E] 拉合配电总闸 · ${activeFloor.breaker.label}`;
    if (nearbyMeter) return `[E] 打开并查验 ${nearbyMeter.label}`;
    if (nearbyDoorActionLabel) return nearbyDoorActionLabel;
    if (nearbyWardrobe) return `[E] 藏入木柜避险 · ${nearbyWardrobe.label}`;
    if (locationInfo.isAtStairwell) {
      if (ascendGate.allowed) {
        return floorNumber >= MAX_FLOOR
          ? '[E] 核对顶层总表 · 结束巡楼'
          : `[E] 登上 ${floorNumber + 1}F`;
      }
      return `[E] ${activeFloor.stairExit.label}（尚有未完成项）`;
    }
    return null;
  }, [
    hidingWardrobe,
    nearbyNoteSpec,
    nearbyKey,
    activePickup,
    nearbyBreaker,
    activeFloor.breaker,
    activeFloor.stairExit.label,
    powerRestored,
    nearbyMeter,
    nearbyDoorActionLabel,
    nearbyWardrobe,
    locationInfo.isAtStairwell,
    ascendGate.allowed,
    floorNumber,
  ]);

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
                : nearbyWardrobe
                  ? 'hide-wardrobe-prompt'
                  : 'ascend-stair-prompt';

  return (
    <>
      {/* Live Full-Viewport Multi-Room Modular 3D 1999 Residential Floor Scene */}
      <Corridor3DScene
        paused={isSceneFrozen}
        suspendLoop={introCovering}
        floorNumber={floorNumber}
        flashlightOn={flashlightOn}
        openMeterIds={openMeterIds}
        checkedMeterIds={checkedMeterIds}
        openDoorIds={openDoorIds}
        unlockedDoorIds={unlockedDoorIds}
        collectedKeyIds={collectedKeyIds}
        powerRestored={powerRestored}
        hidingWardrobeId={hidingWardrobeId}
        collectedNoteIds={collectedNoteIds}
        activeTaboo={activeTaboo ? { type: activeTaboo.type, phase: activeTaboo.phase } : null}
        stompTimestamp={stompTimestamp}
        activeTrigger={activeTrigger}
        heartbeatTension={heartbeatState.tension}
        cardiacOverloadRatio={overloadRatio}
        lastHeartbeatAt={lastHeartbeatAt}
        hallucinationCssFilter={!isSceneFrozen && activeHallucination ? activeHallucination.cssFilter : null}
        batteryPercent={batteryPercent}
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
        onLoadProgress={handleSceneLoadProgress}
        onSceneReady={handleSceneReady}
        onFpsSample={handleFpsSample}
        gameSettings={gameSettings}
      />

      {/* Real 3D WebGL Engine & Ghost Shader Pre-Warm Curtain (lifts only after live frame 1 is painted) */}
      <SceneWarmupOverlay
        visible={!sceneReady}
        percent={warmupProgress.percent}
        label={warmupProgress.label}
      />

      {/* Pure-CSS Slatted 1999 Wooden Wardrobe Peek Overlay (zero backdrop-filter over WebGL) */}
      {!isSceneFrozen && hidingWardrobe && (
        <div
          className="pointer-events-none fixed inset-0 z-[16] flex flex-col justify-between"
          data-testid="wardrobe-peek-overlay"
          aria-live="polite"
        >
          {/* Top solid wardrobe lintel */}
          <div className="h-[15vh] w-full border-b-4 border-[#1c120a] bg-[#090604]/97 shadow-[0_8px_24px_rgba(0,0,0,0.92)]" />

          {/* Louvered wooden slats with thin peek gaps revealing the live 3D room outside */}
          <div className="relative flex flex-1 flex-col justify-between">
            {/* Left & right vertical cabinet stiles + center door seam */}
            <div className="pointer-events-none absolute inset-y-0 left-0 w-[9vw] border-r-2 border-[#1f140b] bg-[#080503]/97" />
            <div className="pointer-events-none absolute inset-y-0 right-0 w-[9vw] border-l-2 border-[#1f140b] bg-[#080503]/97" />
            <div className="pointer-events-none absolute inset-y-0 left-1/2 w-[10px] -translate-x-1/2 border-x border-[#1f140b] bg-[#070403]/98" />

            {[0, 1, 2, 3].map((slatIdx) => (
              <div key={slatIdx} className="flex flex-1 flex-col justify-center">
                <div className="h-[52%] w-full border-y border-[#23170d]/85 bg-gradient-to-b from-[#0c0704]/96 via-[#140d07]/95 to-[#060402]/97 shadow-[0_6px_14px_rgba(0,0,0,0.85)]" />
              </div>
            ))}
          </div>

          {/* Bottom solid wardrobe kickplate with stealth status positioned cleanly above bottom [E] prompt */}
          <div className="flex h-[186px] w-full flex-col items-center justify-start border-t-4 border-[#1c120a] bg-[#090604]/97 pt-3 text-center shadow-[0_-8px_24px_rgba(0,0,0,0.92)]">
            <div className="font-mono-meter text-xs tracking-[0.22em] text-[#b4ccb0]">
              藏身于「{hidingWardrobe.label}」 · 移动鼠标从百叶缝隙窥视外头
            </div>
            {flashlightOn && batteryPercent > 0 ? (
              <div className="font-mono-meter mt-1 text-[11px] tracking-wider text-[#ff7369]">
                警告：手电筒仍亮着，请按 [F] 关灯以免光束透出柜缝！
              </div>
            ) : (
              <div className="font-mono-meter mt-1 text-[11px] tracking-wider text-[#8fa08a]">
                已隐蔽屏息 · 怨灵无法察觉 · 按 [E] 推门离开
              </div>
            )}
          </div>
        </div>
      )}

      {/* Stomp Light-Surge: full-screen warm flash that pops bright then decays slowly */}
      {!isSceneFrozen && stompFlash > 0.004 && (
        <div
          className="pointer-events-none fixed inset-0 z-[13] transition-none"
          data-testid="stomp-light-surge-overlay"
          aria-hidden="true"
          style={{
            opacity: stompFlash,
            background:
              'radial-gradient(ellipse at center, rgba(255, 236, 178, 0.34) 0%, rgba(240, 196, 110, 0.22) 34%, rgba(120, 88, 36, 0.10) 68%, transparent 100%)',
            mixBlendMode: 'screen',
          }}
        />
      )}

      {/* Temporary Visual Noise & Color Wash Overlay during Darkness Hallucinations */}
      {!isSceneFrozen && activeHallucination && (
        <div
          className="pointer-events-none fixed inset-0 z-[13] overflow-hidden"
          data-testid="hallucination-noise-overlay"
          aria-hidden="true"
        >
          <div
            className="absolute inset-0"
            style={{ backgroundColor: activeHallucination.tintColor }}
          />
          <div
            className="absolute inset-0 bg-repeat"
            style={{
              backgroundImage: HALLUCINATION_NOISE_DATA_URI,
              backgroundSize: '120px 120px',
              opacity: activeHallucination.noiseOpacity,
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
      )}

      {/* Peripheral Heartbeat & >=180 BPM Cardiac Overload Crimson Vignette */}
      {!isSceneFrozen && (heartbeatState.tension >= 0.25 || cardiacOverloadSec > 0) && (
        <div
          className="pointer-events-none fixed inset-0 z-[14] transition-opacity duration-150"
          data-testid="heartbeat-vignette"
          aria-hidden="true"
          style={{
            opacity: Math.min(
              0.94,
              (heartbeatState.tension - 0.2) * (beatFlashActive ? 0.95 : 0.45) +
                overloadRatio * 0.48
            ),
            background:
              heartbeatState.isCriticalOverload || cardiacOverloadSec > 0
                ? 'radial-gradient(ellipse at center, transparent 48%, rgba(128, 8, 8, 0.52) 84%, rgba(20, 1, 1, 0.92) 100%)'
                : 'radial-gradient(ellipse at center, transparent 50%, rgba(92, 10, 10, 0.48) 86%, rgba(18, 2, 2, 0.88) 100%)',
          }}
        />
      )}

      {/* Low-Battery (<15%) Dying-Filament Visual Flicker & Peripheral Blackout Dip */}
      {lowBatteryWarningActive && (
        <div
          className="pointer-events-none fixed inset-0 z-[14] transition-opacity duration-75"
          data-testid="low-battery-flicker-overlay"
          aria-hidden="true"
          style={{
            opacity: lowBatFlickerPulse
              ? Math.min(0.92, 0.56 + lowBatteryWarning.severity * 0.36)
              : 0.22 + lowBatteryWarning.severity * 0.18,
            background: lowBatFlickerPulse
              ? 'radial-gradient(ellipse at center, rgba(16, 8, 2, 0.28) 18%, rgba(68, 18, 6, 0.54) 72%, rgba(4, 2, 1, 0.94) 100%)'
              : 'radial-gradient(ellipse at center, transparent 46%, rgba(74, 22, 8, 0.34) 84%, rgba(8, 3, 1, 0.78) 100%)',
          }}
        />
      )}

      {/* Active Rule 3 (Red-Light Freeze) / Rule 4 (Opera Look-Down) Peripheral Atmosphere Wash */}
      {!isSceneFrozen && activeTaboo && activeTaboo.phase !== 'await_stomp' && (
        <div
          className="pointer-events-none fixed inset-0 z-[14] transition-opacity duration-200"
          data-testid="rule-taboo-atmosphere-overlay"
          aria-hidden="true"
          style={{
            background:
              activeTaboo.type === 'red_light_freeze'
                ? activeTaboo.isViolating
                  ? 'radial-gradient(ellipse at center, rgba(140, 12, 10, 0.22) 22%, rgba(168, 16, 12, 0.56) 76%, rgba(40, 2, 2, 0.88) 100%)'
                  : 'radial-gradient(ellipse at center, rgba(120, 14, 12, 0.14) 28%, rgba(135, 16, 14, 0.42) 78%, rgba(28, 3, 3, 0.78) 100%)'
                : activeTaboo.isViolating
                  ? 'radial-gradient(ellipse at center, transparent 32%, rgba(108, 28, 56, 0.45) 80%, rgba(18, 4, 12, 0.86) 100%)'
                  : 'radial-gradient(ellipse at center, transparent 48%, rgba(42, 68, 56, 0.25) 84%, rgba(6, 12, 10, 0.65) 100%)',
          }}
        />
      )}

      {/* Sudden Horror Visual Flash & Glitch Tear Overlay */}
      {activeTrigger && !isSceneFrozen && (
        <div
          className="pointer-events-none fixed inset-0 z-[15] overflow-hidden"
          data-testid="horror-trigger-overlay"
          aria-hidden="true"
        >
          <div
            className="absolute inset-0 transition-opacity duration-150"
            style={{
              background: `radial-gradient(ellipse at center, rgba(6, 2, 2, 0.14) 15%, ${activeTrigger.event.flashColor} 78%, rgba(4, 1, 1, 0.72) 100%)`,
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
      )}

      {/* World-Matched Playing HUD (zero backdrop-filter over WebGL) */}
      <div className="pointer-events-none fixed inset-0 z-20" data-testid="playing-hud">
        {/* Top-Left World-Matched Zone, Meter, Heartbeat & Battery Cluster */}
        <div className="pointer-events-auto absolute left-5 top-5 min-w-[216px] border border-[#588060]/35 bg-[#050906]/78 px-4 py-3 shadow-[0_10px_28px_rgba(0,0,0,0.75)]">
          <div className="flex items-baseline justify-between gap-3">
            <div
              className="font-mono-meter text-lg font-semibold tracking-[0.2em] text-[#efe8d0]"
              data-testid="hud-floor-value"
            >
              {floorNumber}F / {MAX_FLOOR}F
            </div>
            <div className="font-mono-meter text-[11px] tracking-[0.12em] text-[#e2b857]/90">
              {clockString}
            </div>
          </div>

          <div
            className="mt-1 flex items-center gap-1.5 text-xs font-medium tracking-wider text-[#d9e5d0]"
            data-testid="hud-zone-label"
          >
            <span
              className="inline-block h-1.5 w-1.5 shrink-0"
              style={{ backgroundColor: `#${floorTheme.lampColor.toString(16).padStart(6, '0')}` }}
              aria-hidden="true"
            />
            <span>{locationInfo.label}</span>
            <span className="text-[10px] font-normal text-[#8fa08a]">
              · {activeFloor.topologyTitle}
            </span>
          </div>

          <div className="mt-1.5 flex items-center justify-between gap-2 text-xs tabular-nums text-[#9aa894]">
            <span>
              本层查表：
              <strong
                className={
                  allMetersChecked ? 'font-semibold text-[#84c490]' : 'font-semibold text-[#e2b857]'
                }
              >
                {checkedMeterIds.length}/{totalMetersOnFloor}
                {allMetersChecked ? ' · 完结' : ' 处'}
              </strong>
            </span>
            <span className="font-mono-meter text-[10px] text-[#b4c4ac]">
              线索 {archiveState.collectedNoteIds.length}/{STORY_NOTES.length} · 档案{' '}
              {archiveState.unlockedAnomalyIds.length}/12
            </span>
          </div>

          {(activeFloor.breaker || heldKeyLabels.length > 0) && (
            <div className="font-mono-meter mt-1.5 space-y-0.5 border-t border-[#588060]/25 pt-1.5 text-[10px] tracking-wider">
              {activeFloor.breaker && (
                <div className={powerRestored ? 'text-[#84c490]' : 'text-[#e2b857]'}>
                  配电总闸：{powerRestored ? '已拉合（出口解锁）' : '断电闭锁 · 待拉闸'}
                </div>
              )}
              {heldKeyLabels.length > 0 && (
                <div className="text-[#f0d98c]">持有钥匙：{heldKeyLabels.join('、')}</div>
              )}
            </div>
          )}

          {/* Dynamic Heartbeat Readout (58..196 BPM with 180 BPM lethal threshold marker) */}
          <div className="mt-2 border-t border-[#588060]/30 pt-1.5">
            <div className="font-mono-meter flex items-center justify-between gap-3 text-[11px] tabular-nums">
              <span className="text-[#9aa894]">
                心率{' '}
                <strong
                  data-testid="hud-bpm-value"
                  className={
                    heartbeatState.level === 'critical'
                      ? 'font-bold text-[#ff4d42]'
                      : heartbeatState.level === 'panic'
                        ? 'font-semibold text-[#ef5a4f]'
                        : heartbeatState.level === 'tense'
                          ? 'font-semibold text-[#e29b4b]'
                          : heartbeatState.level === 'uneasy'
                            ? 'font-semibold text-[#e2b857]'
                            : 'font-semibold text-[#b9c9b2]'
                  }
                >
                  {heartbeatState.bpm} BPM
                </strong>
              </span>
              <span
                className={
                  heartbeatState.level === 'critical'
                    ? 'font-semibold text-[#ff5a4f]'
                    : heartbeatState.level === 'panic'
                      ? 'text-[#ef5a4f]'
                      : heartbeatState.level === 'tense'
                        ? 'text-[#e29b4b]'
                        : 'text-[#899a84]'
                }
              >
                {heartbeatState.label}
              </span>
            </div>
            <div className="relative mt-1 h-[4px] w-full overflow-hidden bg-[#162019]">
              <div
                className="h-full transition-[width,background-color] duration-150"
                style={{
                  width: `${Math.max(8, Math.round(heartbeatState.tension * 100))}%`,
                  backgroundColor:
                    heartbeatState.level === 'critical'
                      ? '#ff2e22'
                      : heartbeatState.level === 'panic'
                        ? '#d9382e'
                        : heartbeatState.level === 'tense'
                          ? '#d98836'
                          : heartbeatState.level === 'uneasy'
                            ? '#c8a64b'
                            : '#5c8a68',
                }}
              />
              {/* 180 BPM lethal redline tick (~88.4% of 58..196 range) */}
              <span
                className="absolute top-0 bottom-0 w-[1.5px] bg-[#ff685c]/80"
                style={{ left: '88.4%' }}
                aria-hidden="true"
              />
            </div>

            {ghostGazeLevel > 0.24 && (
              <div className="font-mono-meter mt-1 text-[10px] tracking-wider text-[#ff7369]">
                正与怨灵对视 · 移开视线降心率
              </div>
            )}
            {isCalmingBreath && !showCriticalOverloadBar && (
              <div className="font-mono-meter mt-1 text-[10px] tracking-wider text-[#84c490]">
                停步缓气中 · 心率平复
              </div>
            )}
          </div>

          {/* Vintage 5-Cell Flashlight Battery Gauge */}
          <div
            className={`mt-2 border-t pt-1.5 transition-colors duration-150 ${
              lowBatteryWarningActive && lowBatFlickerPulse
                ? 'border-[#ef5a4f]'
                : lowBatteryWarningActive
                  ? 'border-[#d94136]/65'
                  : 'border-[#588060]/30'
            }`}
          >
            <div className="font-mono-meter flex items-center justify-between gap-3 text-[11px] tabular-nums">
              <span className="text-[#9aa894]">
                手电电量{' '}
                <strong
                  className={
                    batteryPercent < BATTERY_CONFIG.criticalThreshold
                      ? 'font-semibold text-[#ef5a4f]'
                      : batteryPercent <= BATTERY_CONFIG.lowThreshold
                        ? 'font-semibold text-[#e29b4b]'
                        : 'font-semibold text-[#d7e6c8]'
                  }
                >
                  {Math.round(batteryPercent)}%
                </strong>
              </span>
              <span className={lowBatteryWarningActive ? 'font-medium text-[#ef6b5c]' : 'text-[#899a84]'}>
                {lowBatteryWarningActive
                  ? `电量告急 · 约 ${remainingFlashlightSec}s`
                  : flashlightOn && batteryPercent > 0
                    ? `约 ${remainingFlashlightSec}s · 余 ${remainingPickupsCount}/${allFloorBatteries.length}`
                    : `已关灯 · 余 ${remainingPickupsCount}/${allFloorBatteries.length}`}
              </span>
            </div>
            <div className="mt-1 grid grid-cols-5 gap-1" aria-hidden="true">
              {[0, 1, 2, 3, 4].map((cellIdx) => {
                const cellFill = Math.max(0, Math.min(1, (batteryPercent - cellIdx * 20) / 20));
                const barColor =
                  batteryPercent < BATTERY_CONFIG.criticalThreshold
                    ? lowBatFlickerPulse
                      ? '#ff7a6b'
                      : '#d9382e'
                    : batteryPercent <= BATTERY_CONFIG.lowThreshold
                      ? '#d98836'
                      : '#7bb57e';
                return (
                  <div key={cellIdx} className="h-[4px] overflow-hidden bg-[#1a261e]">
                    <div
                      className="h-full transition-[width,background-color] duration-150"
                      style={{
                        width: `${Math.round(cellFill * 100)}%`,
                        backgroundColor: barColor,
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {(isSprinting || sprintStamina < 98) && (
            <div className="mt-2 border-t border-[#588060]/30 pt-1.5">
              <div className="font-mono-meter flex items-center justify-between text-[10px] tabular-nums text-[#9aa894]">
                <span>疾走体力 (Shift)</span>
                <span className={sprintStamina < 25 ? 'text-[#e29b4b]' : 'text-[#b9c9b2]'}>
                  {sprintStamina}%
                </span>
              </div>
              <div className="mt-1 h-[3px] w-full overflow-hidden bg-[#162019]">
                <div
                  className="h-full transition-[width] duration-100"
                  style={{
                    width: `${sprintStamina}%`,
                    backgroundColor: sprintStamina < 25 ? '#d98836' : '#8bc296',
                  }}
                />
              </div>
            </div>
          )}

          {(inDarkness || activeHallucination) && (
            <div
              className={`font-mono-meter mt-1.5 text-[11px] tabular-nums ${
                activeHallucination ? 'text-[#c98bf5]' : 'text-[#c9aa5c]'
              }`}
            >
              {activeHallucination
                ? `视幻扰动：${activeHallucination.label}`
                : darknessSec >= HALLUCINATION_CONFIG.darknessThresholdSec
                  ? `暗处滞留：${Math.floor(darknessSec)}s · 易发视幻`
                  : `暗处滞留：${Math.floor(darknessSec)}s / ${HALLUCINATION_CONFIG.darknessThresholdSec}s`}
            </div>
          )}
          {encounterCount > 0 && (
            <div className="font-mono-meter mt-1.5 text-[11px] text-[#de6a60]">
              异象与女鬼遭遇：{encounterCount} 次
            </div>
          )}
        </div>

        {/* Top-Right Compact Utility Controls */}
        <div className="pointer-events-auto absolute right-5 top-5 flex items-center gap-2">
          {gameSettings.showFps && fpsSample && (
            <div
              data-testid="fps-hud-badge"
              className="font-mono-meter flex items-center gap-2 border border-[#588060]/35 bg-[#050906]/78 px-2.5 py-1 text-[11px] tabular-nums tracking-[0.1em] text-[#b9c9b2]"
              title="实时帧率与单帧耗时"
            >
              <span
                className={
                  fpsSample.fps >= 55
                    ? 'font-semibold text-[#84c490]'
                    : fpsSample.fps >= 40
                      ? 'font-semibold text-[#e2b857]'
                      : 'font-semibold text-[#ef5a4f]'
                }
              >
                {fpsSample.fps} FPS
              </span>
              <span className="text-[#7f8f7a]">{fpsSample.frameMs.toFixed(1)}ms</span>
            </div>
          )}          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleFlashlight();
            }}
            aria-label={flashlightOn ? '关闭铁壳手电 (F)' : '开启铁壳手电 (F)'}
            className={`flex h-10 w-10 cursor-pointer items-center justify-center border transition-colors ${
              flashlightOn
                ? 'border-[#e2b857]/55 bg-[#122017]/75 text-[#f3e4b4]'
                : 'border-[#588060]/30 bg-[#070c09]/70 text-[#7f8f7a]'
            }`}
          >
            <Flashlight className="h-4 w-4" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleAudio();
            }}
            aria-label={audioOn ? '关闭楼道环境音' : '开启楼道环境音'}
            title={audioOn ? '关闭楼道环境音' : '开启楼道环境音'}
            className={`flex h-10 w-10 cursor-pointer items-center justify-center border transition-colors ${
              audioOn
                ? 'border-[#e2b857]/50 bg-[#101c15]/75 text-[#f3e4b4]'
                : 'border-[#588060]/30 bg-[#070c09]/70 text-[#7f8f7a]'
            }`}
          >
            <Waves className="h-4 w-4" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              toggleMute();
            }}
            aria-label={muted ? '开启恐怖音效 (M)' : '静音 (M)'}
            className={`flex h-10 w-10 cursor-pointer items-center justify-center border transition-colors ${
              !muted
                ? 'border-[#e2b857]/50 bg-[#101c15]/75 text-[#f3e4b4]'
                : 'border-[#588060]/30 bg-[#070c09]/70 text-[#7f8f7a]'
            }`}
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            aria-label="暂停巡楼 (Esc)"
            className="flex h-10 w-10 cursor-pointer items-center justify-center border border-[#588060]/35 bg-[#070c09]/70 text-[#dce2cf] transition-colors hover:border-[#e2b857] hover:text-[#e2b857]"
          >
            <Pause className="h-4 w-4" />
          </button>
        </div>

        {/* Center Reticle */}
        {!isSceneFrozen && (
          <div
            className="pointer-events-none fixed left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2"
            aria-hidden="true"
          >
            <span className="absolute left-[3px] top-0 h-2 w-[2px] bg-[#ebe6cf]/75 shadow-[0_0_2px_#000]" />
            <span className="absolute left-0 top-[3px] h-[2px] w-2 bg-[#ebe6cf]/75 shadow-[0_0_2px_#000]" />
          </div>
        )}

        {/* Top-Center >=180 BPM Cardiac Overload 5-Second Countdown Alert */}
        {showCriticalOverloadBar && (
          <div
            role="alert"
            data-testid="cardiac-overload-alert"
            className="danger-toast-pulse fixed left-1/2 top-5 w-[min(560px,88vw)] -translate-x-1/2 border-2 border-[#ff4236] bg-[#240505]/94 px-6 py-3.5 text-center shadow-[0_14px_44px_rgba(0,0,0,0.95)]"
          >
            <div className="font-mono-meter flex items-center justify-center gap-2 text-sm font-bold tracking-[0.14em] text-[#ffd4ce] tabular-nums">
              <HeartPulse className="h-5 w-5 text-[#ff4b3e]" />
              <span>
                心率过载 {heartbeatState.bpm} BPM · 猝死倒计时 {overloadRemainingSec.toFixed(1)}s
              </span>
            </div>
            <div className="mt-2 h-[6px] w-full overflow-hidden bg-[#3a0d0b]">
              <div
                className="h-full bg-[#ff3428] transition-[width] duration-150"
                style={{ width: `${Math.round(overloadRatio * 100)}%` }}
              />
            </div>
            <div className="mt-1.5 text-xs font-medium tracking-wider text-[#ffb3a8]">
              移开视线并停步缓气，或立即拾取电池平复心率！
            </div>
          </div>
        )}

        {/* Top-Center Active Rule 3 / Rule 4 Taboo Survival Banner */}
        {showRuleTabooBanner && activeTaboo && (
          <div
            role="alert"
            data-testid="active-rule-taboo-banner"
            className={`danger-toast-pulse fixed left-1/2 top-5 w-[min(640px,90vw)] -translate-x-1/2 border-2 px-6 py-4 text-center shadow-[0_16px_48px_rgba(0,0,0,0.95)] ${
              activeTaboo.isViolating
                ? 'border-[#ff3b30] bg-[#2c0606]/95 text-[#ffdad4]'
                : activeTaboo.phase === 'await_stomp'
                  ? 'border-[#e2b857] bg-[#1a1406]/95 text-[#fcf0c5]'
                  : 'border-[#e04a3a] bg-[#180808]/93 text-[#f7ddd4]'
            }`}
          >
            <div className="font-mono-meter flex items-center justify-center gap-2 text-sm font-bold tracking-[0.16em]">
              <ShieldAlert className="h-5 w-5 text-[#ff584d]" />
              <span>
                {activeTaboo.type === 'red_light_freeze'
                  ? activeTaboo.phase === 'await_stomp'
                    ? '第三条【红灯屏息】· 红灯已灭，立即按 [Space] 跺脚！'
                    : '第三条【红灯屏息】· 关手电 [F] 并站定不动！'
                  : '第四条【非礼勿视】· 压低视角盯死脚下地砖！'}
              </span>
            </div>

            {activeTaboo.phase !== 'await_stomp' ? (
              <>
                <div className="mt-2 h-[5px] w-full overflow-hidden bg-[#2b1010]">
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
                <div className="font-mono-meter mt-1.5 flex items-center justify-center gap-4 text-[11px]">
                  {activeTaboo.type === 'red_light_freeze' ? (
                    <>
                      <span className={!flashlightOn ? 'text-[#84d195]' : 'font-semibold text-[#ff6b61]'}>
                        手电：{!flashlightOn ? '已关闭 ✓' : '仍亮着 · 按 F 关灯'}
                      </span>
                      <span className={isStationaryRef.current ? 'text-[#84d195]' : 'font-semibold text-[#ff6b61]'}>
                        脚步：{isStationaryRef.current ? '已站定 ✓' : '移动中 · 立即停步'}
                      </span>
                    </>
                  ) : (
                    <span className={isLookingDownNow ? 'text-[#84d195]' : 'font-semibold text-[#ff6b61]'}>
                      视角：{isLookingDownNow ? '已低头避视 ✓' : '请向下拖动鼠标盯住脚下地砖'}
                    </span>
                  )}
                </div>
              </>
            ) : (
              <div className="mt-1.5 text-[11px] tracking-wider text-[#f3dfb0]">
                血红灯光已退去——立刻按空格键 [Space] 跺脚震亮昏黄声控灯！
              </div>
            )}
          </div>
        )}

        {/* ===== First-Patrol Step-by-Step Tutorial Guidance Card (top-center, below alerts) ===== */}
        {!isSceneFrozen && tutorialHint && !showCriticalOverloadBar && !showRuleTabooBanner && (
          <div
            role="status"
            data-testid="tutorial-guidance-card"
            className="pointer-events-none fixed left-1/2 top-[76px] w-[min(560px,88vw)] -translate-x-1/2 border border-[#e2b857]/70 bg-[#12160c]/92 px-5 py-3 text-center shadow-[0_14px_40px_rgba(0,0,0,0.9),0_0_22px_rgba(226,184,87,0.22)]"
          >
            <div className="font-mono-meter flex items-center justify-center gap-2 text-[13px] font-semibold tracking-[0.18em] text-[#fce9b8]">
              <FileText className="h-4 w-4 shrink-0 text-[#e2b857]" />
              <span>{tutorialHint.title}</span>
              <span className="font-mono-meter border border-[#e2b857]/50 px-1.5 py-0.5 text-[10px] tracking-[0.1em] text-[#d8c98f]">
                {tutorialHint.stepIndex}/{tutorialHint.totalSteps}
              </span>
            </div>
            <div className="mt-1.5 text-xs leading-relaxed tracking-wider text-[#f0e8cd]">
              {tutorialHint.body}
            </div>
            <div className="mx-auto mt-2 h-[3px] w-3/5 overflow-hidden bg-[#242a18]">
              <div
                className="h-full bg-[#e2b857] transition-[width] duration-500"
                style={{ width: `${Math.round((tutorialHint.stepIndex / tutorialHint.totalSteps) * 100)}%` }}
              />
            </div>
          </div>
        )}

        {/* ===== Top-Center Event Toast — tiered prominence: normal (amber) vs danger (crimson pulse) ===== */}
        {toast && !isSceneFrozen && !showCriticalOverloadBar && !showRuleTabooBanner && (
          <div
            role="status"
            data-testid={activeTrigger ? 'event-toast-danger' : 'event-toast-normal'}
            className={`fixed left-1/2 top-5 max-w-[min(640px,88vw)] -translate-x-1/2 border px-5 py-2.5 text-center tracking-wider shadow-[0_10px_30px_rgba(0,0,0,0.9)] [text-shadow:0_1px_4px_rgba(0,0,0,0.95)] ${
              activeTrigger
                ? 'danger-toast-pulse border-[#ff4a3c] border-2 bg-[#2a0806]/94 px-6 py-3 text-sm font-semibold text-[#ffddd5]'
                : 'border-[#e2b857]/70 border bg-[#0c120b]/90 px-5 py-2.5 text-[13px] text-[#f8eecb]'
            }`}
          >
            {toast}
          </div>
        )}

        {/* Bottom-Left: Hardcore Zero-Minimap Floor Objectives Strip */}
        {!isSceneFrozen && !hidingWardrobe && (
          <div
            className="pointer-events-none absolute bottom-[84px] left-5 hidden max-w-[278px] border border-[#588060]/28 bg-[#050906]/72 px-3.5 py-2.5 shadow-[0_10px_24px_rgba(0,0,0,0.75)] lg:block"
            data-testid="floor-objectives-strip"
          >
            <div className="font-mono-meter text-[10px] tracking-[0.18em] text-[#8fa08a]">
              {floorNumber}F 巡楼要点 · 凭门牌与路牌寻路
            </div>
            <ul className="mt-1.5 space-y-1 text-[11px] text-[#c7d3be]">
              <li className={allMetersChecked ? 'text-[#84c490]' : 'text-[#e8dfc4]'}>
                {allMetersChecked ? '✓' : '·'} 查验并甄别电表：{checkedMeterIds.length}/{totalMetersOnFloor}
                {flaggedAnomalyMeterIds.length > 0 && `（识破异常 ${flaggedAnomalyMeterIds.length}）`}
              </li>
              {activeFloor.keys.length > 0 && (
                <li
                  className={
                    collectedKeyIds.length >= activeFloor.keys.length
                      ? 'text-[#84c490]'
                      : 'text-[#e2b857]'
                  }
                >
                  {collectedKeyIds.length >= activeFloor.keys.length ? '✓' : '·'} 搜寻本层钥匙：
                  {collectedKeyIds.length}/{activeFloor.keys.length}
                </li>
              )}
              {activeFloor.breaker && (
                <li className={powerRestored ? 'text-[#84c490]' : 'text-[#f0a570]'}>
                  {powerRestored ? '✓' : '·'} {activeFloor.breaker.label}：
                  {powerRestored ? '已合闸通电' : '断电闭锁 · 进房拉闸'}
                </li>
              )}
              {floorNote && (
                <li
                  className={
                    collectedNoteIds.includes(floorNote.id) ? 'text-[#84c490]' : 'text-[#e2b857]'
                  }
                >
                  {collectedNoteIds.includes(floorNote.id) ? '✓' : '·'} 老周笔记：
                  {collectedNoteIds.includes(floorNote.id)
                    ? '已收录'
                    : `未拾取（${activeFloor.storyNotePos?.roomLabel ?? '本层某房间内'}）`}
                </li>
              )}
              {floorScenario.blackoutTargetUnit && (
                <li className={blackoutVerified ? 'text-[#84c490]' : 'text-[#f0a570]'}>
                  {blackoutVerified ? '✓' : '·'} 第五条核验：
                  {blackoutVerified
                    ? `${formatDoorLabel(floorScenario.blackoutTargetUnit, floorNumber)} 已应声`
                    : '查表寻红灯户，敲门 [R]'}
                </li>
              )}
              {ascendGate.allowed && (
                <li className="font-medium text-[#84d195]">
                  → 循绿牌前往「{activeFloor.stairExit.label}」
                  {floorNumber >= MAX_FLOOR ? '完成巡楼' : `登 ${floorNumber + 1}F`}
                </li>
              )}
              {floorScenario.hasForgedNotice && (
                <li className="flex items-start gap-1 text-[#ef7b70]">
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                  <span>本层疑有黑章伪造通知，切勿轻信！</span>
                </li>
              )}
            </ul>
          </div>
        )}

        {/* Ultra-Transparent Bottom Stack: Contextual Prompt + Sheer Collapsible Hint Dock (zero backdrop-filter over WebGL) */}
        <div
          className="pointer-events-none fixed bottom-3 left-1/2 flex w-[min(940px,94vw)] -translate-x-1/2 flex-col items-center"
          data-testid="bottom-hint-dock"
        >
          {!isSceneFrozen && (primaryPromptText || nearbyDoorSuffix) && (
            <div className="mb-2 flex flex-wrap items-center justify-center gap-2">
              {primaryPromptText && (
                <button
                  type="button"
                  tabIndex={-1}
                  data-testid={primaryPromptTestId}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    handlePrimaryInteract();
                  }}
                  className="pointer-events-auto cursor-pointer whitespace-nowrap border border-[#e2b857]/75 bg-[#0d1c13]/72 px-4 py-1.5 text-xs font-medium tracking-[0.16em] text-[#fcf0cb] [text-shadow:0_1px_4px_rgba(0,0,0,0.95)] transition-colors hover:bg-[#193322]/85"
                >
                  {primaryPromptText}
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
                  className="pointer-events-auto cursor-pointer whitespace-nowrap border border-[#9cb4a1]/60 bg-[#0b1410]/68 px-3.5 py-1.5 text-xs font-medium tracking-[0.14em] text-[#e5eee0] [text-shadow:0_1px_4px_rgba(0,0,0,0.95)] transition-colors hover:border-[#e2b857] hover:text-[#fcf0cb]"
                >
                  [R] 轻叩三下 · {formatDoorLabel(nearbyDoorSuffix, floorNumber)}
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              setDockCollapsed((prev) => !prev);
            }}
            aria-label={dockCollapsed ? '展开底部提示栏 (H)' : '收起底部提示栏 (H)'}
            className="pointer-events-auto mb-1 flex cursor-pointer items-center gap-1 border border-[#7ea386]/18 bg-[#040705]/20 px-2.5 py-0.5 text-[11px] tracking-widest text-[#cbd8c2]/72 [text-shadow:0_1px_3px_rgba(0,0,0,0.95)] transition-colors hover:border-[#e2b857]/55 hover:bg-[#08100b]/50 hover:text-[#f3e4b4]"
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="h-3 w-3" />
                <span>展开提示</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-3 w-3" />
                <span>收起</span>
              </>
            )}
          </button>

          {!dockCollapsed && (
            <div
              data-testid="bottom-hint-bar"
              className="pointer-events-auto flex w-full flex-wrap items-center justify-between gap-2 border border-[#7ea386]/18 bg-[#040705]/24 px-3.5 py-1.5 transition-colors hover:border-[#7ea386]/35 hover:bg-[#060b08]/45"
            >
              <div className="font-mono-meter text-[11px] tracking-wider text-[#e2ebd9]/80 [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
                WASD 移动 · Shift 疾走 · E 推门/拿钥匙/拉闸/藏柜/查表 · R 敲门 · F 手电 · Space 跺脚
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    handlePrimaryInteract();
                  }}
                  className={`cursor-pointer whitespace-nowrap border px-2.5 py-1 text-[11px] tracking-widest [text-shadow:0_1px_3px_rgba(0,0,0,0.95)] transition-colors ${
                    primaryPromptText
                      ? 'border-[#e2b857]/75 bg-[#203824]/45 text-[#fff4cf] hover:bg-[#2c4f31]/70'
                      : 'border-[#7ea386]/26 bg-[#0a130e]/28 text-[#e2e7d6]/85 hover:border-[#e2b857]/60 hover:bg-[#122219]/50'
                  }`}
                >
                  {hidingWardrobe
                    ? '[E] 离开木柜'
                    : nearbyNoteSpec
                      ? '[E] 拾取笔记'
                      : nearbyKey
                        ? '[E] 拾取钥匙'
                        : activePickup
                          ? `[E] 拾取电池 (+${BATTERY_CONFIG.pickupRestorePercent}%)`
                          : nearbyBreaker && activeFloor.breaker && !powerRestored
                            ? '[E] 拉合配电闸'
                            : nearbyMeter
                              ? '[E] 查验电表'
                              : nearbyInteractiveDoor
                                ? '[E] 开关房门'
                                : nearbyWardrobe
                                  ? '[E] 躲入木柜'
                                  : `[E] 交互 (${checkedMeterIds.length}/${totalMetersOnFloor})`}
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onOpenClipboard();
                  }}
                  className="cursor-pointer whitespace-nowrap border border-[#e2b857]/35 bg-[#193023]/32 px-2.5 py-1 text-[11px] tracking-widest text-[#f3e8c6]/88 [text-shadow:0_1px_3px_rgba(0,0,0,0.95)] transition-colors hover:border-[#e2b857]/70 hover:bg-[#244532]/58"
                >
                  [Tab] 抄表守则
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Focused Pause Modal */}
        {paused && !gameOver && (
          <div
            className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[#020403]/86 p-6"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pause-heading"
          >
            <div className="w-full max-w-[400px] border border-[#588060]/45 bg-[#090f0b] p-7 text-center shadow-[0_24px_70px_rgba(0,0,0,0.92)]">
              <h2
                id="pause-heading"
                className="font-display-horror text-2xl tracking-[0.28em] text-[#f0e8d0]"
              >
                巡楼暂停
              </h2>
              <p className="font-mono-meter mt-2 text-xs text-[#8d9d88]">
                当前位置：{locationInfo.label} · {floorNumber}F · 查表 {checkedMeterIds.length}/{totalMetersOnFloor} · 心率{' '}
                {heartbeatState.bpm} BPM · 遭遇 {encounterCount} 次
              </p>
              <div className="mt-6 flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={onResume}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 border border-[#d94136] bg-[#9c241e]/85 py-3 text-sm tracking-[0.25em] text-[#fff4ea] transition-colors hover:bg-[#b52a24]"
                >
                  <Play className="h-4 w-4" />
                  <span>继续巡楼</span>
                </button>
                {onOpenSettings && (
                  <button
                    type="button"
                    data-testid="pause-settings-btn"
                    onClick={onOpenSettings}
                    className="flex w-full cursor-pointer items-center justify-center gap-2 border border-[#588060]/50 bg-[#121e16] py-3 text-sm tracking-[0.25em] text-[#dfe5d2] transition-colors hover:border-[#e2b857] hover:text-[#f5eac8]"
                  >
                    <Settings className="h-4 w-4" />
                    <span>系统设置</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onReturnTitle}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 border border-[#588060]/50 bg-[#121e16] py-3 text-sm tracking-[0.25em] text-[#dfe5d2] transition-colors hover:border-[#e2b857] hover:text-[#f5eac8]"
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
            </div>
          </div>
        )}

        {/* Sudden Cardiac Death Game Over Modal (>= 180 BPM sustained for 6.5 seconds) */}
        {gameOver && (
          <div
            className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[#060101]/92 p-6"
            role="dialog"
            aria-modal="true"
            aria-labelledby="gameover-heading"
            data-testid="gameover-modal"
          >
            <div className="w-full max-w-[440px] border border-[#d9382e]/75 bg-[#0d0404] p-8 text-center shadow-[0_28px_80px_rgba(0,0,0,0.96)]">
              <div className="font-mono-meter text-[11px] tracking-[0.3em] text-[#ef5a4f]">
                GAME OVER · CARDIAC ARREST
              </div>
              <h2
                id="gameover-heading"
                className="font-display-horror mt-2 text-3xl tracking-[0.3em] text-[#ffeae6]"
              >
                心源性猝死
              </h2>
              <p className="mt-3 text-xs leading-relaxed tracking-wider text-[#c9a39d]">
                心率持续达到 180 BPM 以上超过 6.5 秒，你在「{arrestSummary?.zoneName ?? locationInfo.label}
                」的浓黑长廊中骤然倒下。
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
                <button
                  type="button"
                  data-testid="restart-patrol-btn"
                  onClick={onRestartPatrol}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 border border-[#ef4a3f] bg-[#a31d17] py-3 text-sm font-semibold tracking-[0.28em] text-[#fff4f0] transition-colors hover:bg-[#c2261f]"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>重新巡楼</span>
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
        )}

        {/* Rooftop Completion — Dual Endings: Normal («侥幸下班») vs True («404 结案») */}
        {runComplete && (
          <div
            className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[#05080a]/94 p-6"
            role="dialog"
            aria-modal="true"
            aria-labelledby="complete-heading"
            data-testid="run-complete-modal"
          >
            <div
              className={`w-full max-w-[490px] border p-8 text-center shadow-[0_28px_80px_rgba(0,0,0,0.96)] ${
                endingKind === 'true'
                  ? 'border-[#e2b857]/80 bg-[#100d07]'
                  : 'border-[#8fb4d2]/70 bg-[#080d12]'
              }`}
            >
              <div
                className={`font-mono-meter flex items-center justify-center gap-2 text-[11px] tracking-[0.28em] ${
                  endingKind === 'true' ? 'text-[#e2b857]' : 'text-[#8fb4d2]'
                }`}
              >
                {endingKind === 'true' ? (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>TRUE ENDING · CASE 404 CLOSED</span>
                  </>
                ) : (
                  <>
                    <FileText className="h-3.5 w-3.5" />
                    <span>NORMAL ENDING · 06:00</span>
                  </>
                )}
              </div>
              <h2
                id="complete-heading"
                className={`font-display-horror mt-2 text-3xl tracking-[0.3em] ${
                  endingKind === 'true' ? 'text-[#fbf1d4]' : 'text-[#eaf2f8]'
                }`}
              >
                {endingKind === 'true' ? '404 结案' : '侥幸下班'}
              </h2>
              <p
                className={`mt-3 text-xs leading-relaxed tracking-wider ${
                  endingKind === 'true' ? 'text-[#d9cbb0]' : 'text-[#a9bcc9]'
                }`}
              >
                {endingKind === 'true'
                  ? '破晓微光照亮天台积水。你把老周留下的调查台账与今晚的异常电表记录一并交到城南供电所与派出所——中元节私拉偷电起火与见死不救的旧案终被重启，四〇四门口那双红绣花鞋再也没有出现过。'
                  : '七层楼的电表全部核对完毕。天台的风裹着冷雨，你在天亮前走下了那栋楼——身后的楼道重新沉进黑暗，但那场中元节火灾的真相仍压在四〇四铁门背后。'}
              </p>

              {endingKind === 'normal' && (
                <p className="mt-2.5 border border-[#3d5566]/45 bg-[#0c161f] px-3 py-1.5 text-[11px] tracking-wider text-[#9dc0d8]">
                  线索提示：收集 ≥3 份老周笔记或记录 ≥4 项民俗异常，即可解锁真结局《404 结案》。
                </p>
              )}

              <div
                className={`font-mono-meter mt-5 grid grid-cols-2 gap-2 border-y py-4 text-left text-xs tabular-nums ${
                  endingKind === 'true'
                    ? 'border-[#6e5a31]/50 text-[#b8a784]'
                    : 'border-[#3d5566]/50 text-[#8fa3b0]'
                }`}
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
                    {archiveState.collectedNoteIds.length}/{STORY_NOTES.length} 份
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
                  className={`flex w-full cursor-pointer items-center justify-center gap-2 border py-3 text-sm font-semibold tracking-[0.28em] transition-colors ${
                    endingKind === 'true'
                      ? 'border-[#e2b857] bg-[#4a3714] text-[#fff6dc] hover:bg-[#664c1c]'
                      : 'border-[#8fb4d2] bg-[#1d3345] text-[#eaf4fb] hover:bg-[#28475e]'
                  }`}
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
        )}

        {/* Interactive 1999 Iron Meter Box Close-Up Modal */}
        <MeterInspectModal
          manifest={inspectingManifest}
          alreadyResolved={Boolean(
            inspectingManifest && checkedMeterIds.includes(inspectingManifest.meterId)
          )}
          resolvedAsAnomaly={Boolean(
            inspectingManifest && flaggedAnomalyMeterIds.includes(inspectingManifest.meterId)
          )}
          onDecision={handleMeterDecision}
          onClose={() => setInspectingMeterId(null)}
        />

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

        {/* Brief Stairwell Ascent Floor-Stamp Curtain */}
        {floorTransition && (
          <FloorTransitionOverlay
            visible={true}
            targetFloor={floorTransition.targetFloor}
            maxFloor={MAX_FLOOR}
            clockString={floorTransition.clockString}
            theme={floorTransition.theme}
          />
        )}
      </div>
    </>
  );
};
