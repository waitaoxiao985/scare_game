import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Flashlight,
  HeartPulse,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react';
import { ambientAudio } from '../audio/ambientAudio';
import { FloorMinimap } from './FloorMinimap';
import { FLOOR_THEMES, getFloorTheme } from '../scene/floorTheme';
import {
  applyBatteryPickup,
  BATTERY_CONFIG,
  computeLowBatteryWarningState,
  drainBattery,
  estimateBatteryRemainingSec,
  INITIAL_BATTERY_PICKUPS,
  isPlayerInDarkness,
} from '../utils/batteryEngine';
import {
  FLOOR_METER_BOXES,
  FLOOR_ZONE_META,
  PLAYER_SPAWN,
  VOID_FOG_CONFIG,
  type FloorZoneId,
} from '../utils/floorLayout';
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
import type { RadarTelemetryPayload } from '../utils/radarMapEngine';
import { CircularRadarMinimap } from './CircularRadarMinimap';
import {
  Corridor3DScene,
  type ActiveHorrorTriggerState,
  type GhostTelemetryPayload,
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
  flashlightOn: boolean;
  stompTimestamp: number;
  audioOn: boolean;
  onToggleFlashlight: () => void;
  onToggleAudio: () => void;
  onStomp: () => void;
  onOpenClipboard: () => void;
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
  flashlightOn,
  stompTimestamp,
  audioOn,
  onToggleFlashlight,
  onToggleAudio,
  onStomp,
  onOpenClipboard,
  onPause,
  onResume,
  onCardiacArrest,
  onRestartPatrol,
  onReturnTitle,
}) => {
  const [initialStress] = useState<number>(() => parseInitialStressFromUrl());
  const [floorNumber, setFloorNumber] = useState<number>(() => parseInitialFloorFromUrl());
  const [stairReady, setStairReady] = useState(false);
  const [openMeterIds, setOpenMeterIds] = useState<string[]>([]);
  const [checkedMeterIds, setCheckedMeterIds] = useState<string[]>([]);
  const [nearbyMeterId, setNearbyMeterId] = useState<string | null>(null);
  const [currentZone, setCurrentZone] = useState<FloorZoneId>('foyer');
  const [muted, setMuted] = useState(() => ambientAudio.isMuted());
  const [toast, setToast] = useState<string>(() => {
    const f = parseInitialFloorFromUrl();
    const theme = getFloorTheme(f);
    return f === 1
      ? '已进入幸福里 4 号楼 1F。楼层纵深极大且多拐角，需查验 4 处电表——切勿直视拐角女鬼。'
      : `已进入 ${f}F「${theme.name}」。${theme.tagline}`;
  });
  const [activeTrigger, setActiveTrigger] = useState<ActiveHorrorTriggerState | null>(null);
  const [encounterCount, setEncounterCount] = useState(0);
  const radarTelemetryRef = useRef<RadarTelemetryPayload>({
    playerX: PLAYER_SPAWN.x,
    playerZ: PLAYER_SPAWN.z,
    playerYaw: PLAYER_SPAWN.yaw,
    flashlightOn,
    batteryPercent: BATTERY_CONFIG.maxPercent,
    ghostVisible: false,
    ghostX: 0,
    ghostZ: -12,
    ghostOpacity: 0,
    ghostGaze: 0,
  });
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
  const [voidProximity, setVoidProximity] = useState(0);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [runComplete, setRunComplete] = useState(false);

  const lastTriggerIdRef = useRef<HorrorTriggerEvent['id'] | null>(null);
  const hasTriggeredOnceRef = useRef(false);
  const clearTriggerTimerRef = useRef<number | null>(null);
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
  const flashlightOnRef = useRef(flashlightOn);
  const heartbeatStateRef = useRef<HeartbeatState>(heartbeatState);
  const acuteStressRef = useRef<number>(initialStress);
  const ghostGazeRef = useRef<number>(initialStress > 0.8 ? 0.95 : 0);
  const ghostDistanceRef = useRef<number>(initialStress > 0.8 ? 3.5 : Infinity);
  const isStationaryRef = useRef<boolean>(true);
  const cardiacOverloadSecRef = useRef<number>(0);
  const peakBpmRef = useRef<number>(heartbeatState.bpm);
  const encounterCountRef = useRef<number>(0);
  const checkedMetersCountRef = useRef<number>(0);
  const gameOverFiredRef = useRef<boolean>(false);
  const beatFlashTimerRef = useRef<number | null>(null);
  const footstepCountRef = useRef(0);
  const currentZoneRef = useRef<FloorZoneId>('foyer');

  const isSceneFrozen = paused || gameOver || runComplete;

  useEffect(() => {
    checkedMetersCountRef.current = checkedMeterIds.length;
  }, [checkedMeterIds.length]);

  const handleFootstep = useCallback((variant: FootstepVariant) => {
    footstepCountRef.current += 1;
    document.body.dataset.lastFootstep = variant;
    document.body.dataset.footstepCount = String(footstepCountRef.current);
  }, []);

  const handleZoneChange = useCallback((zone: FloorZoneId) => {
    currentZoneRef.current = zone;
    setCurrentZone(zone);
  }, []);

  // Stair is usable once all meters are checked AND the player is in the east stairwell.
  // On the final floor the same interaction completes the run instead of climbing.
  const allMetersDone = checkedMeterIds.length >= FLOOR_METER_BOXES.length;
  useEffect(() => {
    const atStair = currentZone === 'east_stairwell';
    setStairReady(allMetersDone && atStair);
  }, [allMetersDone, currentZone]);

  const activePickupId = hoveredPickupId ?? nearbyPickupId;
  const activePickup = activePickupId
    ? INITIAL_BATTERY_PICKUPS.find((p) => p.id === activePickupId) ?? null
    : null;
  const nearbyMeter = nearbyMeterId
    ? FLOOR_METER_BOXES.find((m) => m.id === nearbyMeterId) ?? null
    : null;
  const allMetersChecked = checkedMeterIds.length >= FLOOR_METER_BOXES.length;
  const floorTheme = useMemo(() => getFloorTheme(floorNumber), [floorNumber]);
  // Clock advances toward the 06:00 deadline as the player climbs (00:05 at 1F → ~05:55 at 7F).
  const clockString = useMemo(() => {
    const totalMin = 5 + Math.round(((floorNumber - 1) / (MAX_FLOOR - 1)) * 350);
    const hh = Math.floor(totalMin / 60) % 24;
    const mm = totalMin % 60;
    return `1999-11-27 ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }, [floorNumber]);
  const inDarkness = isPlayerInDarkness(flashlightOn, batteryPercent);
  const lowBatteryWarning = computeLowBatteryWarningState(batteryPercent, flashlightOn, 0);
  const lowBatteryWarningActive =
    !isSceneFrozen && !clipboardOpen && !archiveOpen && lowBatteryWarning.isWarningActive;
  const remainingPickupsCount = INITIAL_BATTERY_PICKUPS.length - collectedPickupIds.length;
  const remainingFlashlightSec = estimateBatteryRemainingSec(batteryPercent);
  const zoneMeta = FLOOR_ZONE_META[currentZone];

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
    setHeartbeatState(next);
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
      setGhostGazeLevel(ghostGazeRef.current);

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
      const spec = INITIAL_BATTERY_PICKUPS.find((p) => p.id === pickupId);
      if (!spec || collectedPickupIdsRef.current.has(spec.id)) return false;

      collectedPickupIdsRef.current.add(spec.id);
      setCollectedPickupIds((prev) => (prev.includes(spec.id) ? prev : [...prev, spec.id]));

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
    [recalcHeartbeat]
  );

  const collectActiveBattery = useCallback(() => {
    const targetId = hoveredPickupId ?? nearbyPickupId;
    if (!targetId) return false;
    return collectBatteryById(targetId);
  }, [hoveredPickupId, nearbyPickupId, collectBatteryById]);

  const interactNearbyMeter = useCallback(() => {
    if (!nearbyMeterId || gameOverFiredRef.current) return false;
    const spec = FLOOR_METER_BOXES.find((m) => m.id === nearbyMeterId);
    if (!spec) return false;

    ambientAudio.playPaperFlip();
    const isOpen = openMeterIds.includes(spec.id);
    if (isOpen) {
      // Idempotent updater (pure) — toast side effect stays outside the updater.
      setOpenMeterIds((prev) => (prev.includes(spec.id) ? prev.filter((id) => id !== spec.id) : prev));
      setToast(`已合上「${spec.label}」铁门。`);
      return true;
    }

    setOpenMeterIds((prev) => (prev.includes(spec.id) ? prev : [...prev, spec.id]));
    if (!checkedMeterIds.includes(spec.id)) {
      const nextChecked = [...checkedMeterIds, spec.id];
      setCheckedMeterIds(nextChecked);
      if (nextChecked.length >= FLOOR_METER_BOXES.length) {
        setToast(
          `已核对「${spec.label}」（${spec.readingText}）——${floorNumber}F 全部 ${FLOOR_METER_BOXES.length} 处电表抄录完成！请前往东翼楼梯间上楼。`
        );
      } else {
        setToast(
          `已拉开「${spec.label}」（${spec.readingText}），当前进度 ${nextChecked.length}/${FLOOR_METER_BOXES.length}。`
        );
      }
    }
    return true;
  }, [nearbyMeterId, openMeterIds, checkedMeterIds, floorNumber]);

  // Ascend to the next floor: resets this floor's meters & batteries, keeps heartbeat
  // pressure and encounter history, and raises difficulty as the night deepens.
  const ascendGuardRef = useRef(0);
  const ascendFloor = useCallback(() => {
    // Guard against double-firing when the player mashes [E] during the transition.
    const now = Date.now();
    if (now - ascendGuardRef.current < 700) return;
    ascendGuardRef.current = now;

    if (floorNumber >= MAX_FLOOR) {
      // Final floor: completing the rooftop meter read ends the patrol.
      setRunComplete(true);
      ambientAudio.playPaperFlip();
      setToast('顶层总表核对完毕。天快亮了——你活着走出了幸福里 4 号楼。');
      return;
    }
    const nextFloor = floorNumber + 1;
    setFloorNumber(nextFloor);
    setOpenMeterIds([]);
    setCheckedMeterIds([]);
    setNearbyMeterId(null);
    setStairReady(false);
    // Replenish the corridor with fresh batteries for the new floor.
    collectedPickupIdsRef.current = new Set();
    setCollectedPickupIds([]);
    setNearbyPickupId(null);
    setHoveredPickupId(null);
    // Note: we intentionally do NOT touch the ghost here. forceGhostTick would force an
    // immediate manifestation (debug behaviour); the ghost already sits in a long cooldown.
    ambientAudio.playPaperFlip();
    setToast(
      nextFloor >= MAX_FLOOR
        ? `已登上 ${nextFloor}F 顶层天台。核对顶层总电表，结束这一夜的巡楼。`
        : `已登上 ${nextFloor}F。楼道更深更黑，需重新查验 4 处电表。`
    );
  }, [floorNumber]);

  const handlePrimaryInteract = useCallback(() => {
    if (collectActiveBattery()) return;
    if (interactNearbyMeter()) return;
    if (stairReady) {
      ascendFloor();
      return;
    }
    const remaining = FLOOR_METER_BOXES.length - checkedMeterIds.length;
    setToast(
      remaining > 0
        ? `附近暂无电表或电池。请深入主廊与四条支廊查验剩余 ${remaining} 处电表。`
        : `${floorNumber}F 全部 ${FLOOR_METER_BOXES.length} 处电表已签字，请前往东翼楼梯间上楼。`
    );
  }, [collectActiveBattery, interactNearbyMeter, checkedMeterIds.length, stairReady, ascendFloor, floorNumber]);

  const fireHorrorTrigger = useCallback(() => {
    if (gameOverFiredRef.current) return;
    const evt = pickNextHorrorEvent(lastTriggerIdRef.current, Math.random, currentZoneRef.current);
    lastTriggerIdRef.current = evt.id;
    hasTriggeredOnceRef.current = true;
    const now = Date.now();
    triggerTimestampsRef.current = [...triggerTimestampsRef.current, now];

    const nextActive: ActiveHorrorTriggerState = { event: evt, startedAt: now };
    activeTriggerRef.current = nextActive;
    setActiveTrigger(nextActive);
    encounterCountRef.current += 1;
    setEncounterCount(encounterCountRef.current);
    setToast(`【${FLOOR_ZONE_META[currentZoneRef.current].name}】${evt.caption}`);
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
  }, [recalcHeartbeat]);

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
    document.body.dataset.zone = currentZone;
    document.body.dataset.metersChecked = String(checkedMeterIds.length);
    document.body.dataset.nearbyMeter = nearbyMeterId ?? 'none';
    document.body.dataset.darknessSec = String(Math.floor(darknessSec));
    document.body.dataset.hallucination = activeHallucination ? activeHallucination.id : 'none';
    document.body.dataset.battery = String(Math.round(batteryPercent));
    document.body.dataset.lowBatteryWarning = lowBatteryWarningActive ? 'active' : 'idle';
    document.body.dataset.lowBatteryAudioCount = String(lowBatAudioCountRef.current);
    document.body.dataset.batteriesCollected = String(collectedPickupIds.length);
    document.body.dataset.nearbyPickup = nearbyPickupId ?? 'none';
    document.body.dataset.hoveredPickup = hoveredPickupId ?? 'none';
    return () => {
      delete document.body.dataset.zone;
      delete document.body.dataset.metersChecked;
      delete document.body.dataset.nearbyMeter;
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
    currentZone,
    checkedMeterIds.length,
    nearbyMeterId,
    darknessSec,
    activeHallucination,
    batteryPercent,
    lowBatteryWarningActive,
    collectedPickupIds.length,
    nearbyPickupId,
    hoveredPickupId,
  ]);

  // 200ms Acute Ghost-Gaze Stress + >=180 BPM 5-Second Cardiac Arrest Countdown Loop
  useEffect(() => {
    const phase = gameOver || runComplete ? 'gameover' : paused ? 'paused' : 'playing';
    if (!canPlayHeartbeat(phase, clipboardOpen, archiveOpen)) {
      return;
    }

    const stressIntervalId = window.setInterval(() => {
      if (gameOverFiredRef.current) return;
      const dtSec = 0.2;
      const nextStress = advanceAcuteStress(acuteStressRef.current, {
        ghostGazeIntensity: ghostGazeRef.current,
        ghostDistance: ghostDistanceRef.current,
        activeTrigger: activeTriggerRef.current !== null,
        isStationary: isStationaryRef.current,
        inDarkness: isPlayerInDarkness(flashlightOnRef.current, batteryPercentRef.current),
        dtSec,
      });
      acuteStressRef.current = nextStress;
      const liveHb = recalcHeartbeat();

      const overloadStep = advanceCardiacOverload(cardiacOverloadSecRef.current, liveHb.bpm, dtSec);
      cardiacOverloadSecRef.current = overloadStep.overloadSec;
      setCardiacOverloadSec(overloadStep.overloadSec);

      if (overloadStep.isCardiacArrest) {
        gameOverFiredRef.current = true;
        ambientAudio.playCardiacFlatline();
        setArrestSummary({
          elapsedSec: corridorDwellSecRef.current,
          metersChecked: checkedMetersCountRef.current,
          totalMeters: FLOOR_METER_BOXES.length,
          peakBpm: Math.max(peakBpmRef.current, liveHb.bpm),
          encounters: encounterCountRef.current,
          zoneName: FLOOR_ZONE_META[currentZoneRef.current].name,
        });
        onCardiacArrest();
      }
    }, 200);

    return () => {
      window.clearInterval(stressIntervalId);
    };
  }, [paused, gameOver, runComplete, clipboardOpen, archiveOpen, recalcHeartbeat, onCardiacArrest]);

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
      setBatteryPercent(nextBat);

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
      setDarknessSec(nextDark);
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
      if (clipboardOpen || archiveOpen) return;

      const lower = e.key.toLowerCase();
      if (e.key === 'Escape' || lower === 'p') {
        e.preventDefault();
        onPause();
      } else if (lower === 'm') {
        e.preventDefault();
        toggleMute();
      } else if (lower === ' ') {
        // Normal player action: stomp to wake the sound-activated light.
        e.preventDefault();
        onStomp();
        ambientAudio.playStomp();
        setToast('你用力跺了一脚，远处头顶微弱的声控灯滋滋亮了一下。');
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
    onPause,
    onResume,
    onRestartPatrol,
    onStomp,
    toggleMute,
    fireHorrorTrigger,
    handlePrimaryInteract,
    setDockCollapsed,
  ]);

  const isNearbyMeterOpen = nearbyMeter ? openMeterIds.includes(nearbyMeter.id) : false;
  const overloadRemainingSec = Math.max(
    0,
    HEARTBEAT_CONFIG.lethalHoldSeconds - cardiacOverloadSec
  );
  const overloadRatio = Math.min(1, cardiacOverloadSec / HEARTBEAT_CONFIG.lethalHoldSeconds);
  const showCriticalOverloadBar =
    !isSceneFrozen && (cardiacOverloadSec > 0.05 || heartbeatState.isCriticalOverload);

  return (
    <>
      {/* Live Full-Viewport Expanded Three.js 3D 1999 1F Floor Scene */}
      <Corridor3DScene
        paused={isSceneFrozen}
        floorNumber={floorNumber}
        flashlightOn={flashlightOn}
        openMeterIds={openMeterIds}
        checkedMeterIds={checkedMeterIds}
        stompTimestamp={stompTimestamp}
        activeTrigger={activeTrigger}
        heartbeatTension={heartbeatState.tension}
        cardiacOverloadRatio={overloadRatio}
        lastHeartbeatAt={lastHeartbeatAt}
        hallucinationCssFilter={!isSceneFrozen && activeHallucination ? activeHallucination.cssFilter : null}
        batteryPercent={batteryPercent}
        collectedPickupIds={collectedPickupIds}
        voidFogConfig={VOID_FOG_CONFIG}
        forceGhostTick={forceGhostTick}
        onNearbyPickupChange={setNearbyPickupId}
        onHoveredPickupChange={setHoveredPickupId}
        onCollectPickup={collectBatteryById}
        onNearbyMeterChange={setNearbyMeterId}
        onZoneChange={handleZoneChange}
        onVoidProximityChange={setVoidProximity}
        onFootstep={handleFootstep}
        onGhostTelemetry={handleGhostTelemetry}
        radarTelemetryRef={radarTelemetryRef}
      />

      {/* Smooth Peripheral Darkness-Void Fade when approaching open Fog boundaries */}
      {!isSceneFrozen && voidProximity > 0.04 && (
        <div
          className="pointer-events-none fixed inset-0 z-[12] transition-opacity duration-300"
          data-testid="void-edge-fog-overlay"
          aria-hidden="true"
          style={{
            opacity: Math.min(0.8, voidProximity * 0.76),
            background:
              'radial-gradient(ellipse at center, transparent 34%, rgba(1, 2, 1, 0.6) 76%, rgba(1, 2, 1, 0.98) 100%)',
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
            className="mt-1 text-xs font-medium tracking-wider text-[#d9e5d0]"
            data-testid="hud-zone-label"
          >
            {zoneMeta.name}
            <span className="ml-1.5 text-[10px] font-normal text-[#8fa08a]">
              · {floorTheme.name}
            </span>
          </div>

          <div className="font-mono-meter mt-0.5 flex items-center gap-1.5 text-[10px] tracking-[0.14em] text-[#8fa08a]">
            <span
              className="inline-block h-1.5 w-1.5 shrink-0"
              style={{ backgroundColor: `#${floorTheme.lampColor.toString(16).padStart(6, '0')}` }}
              aria-hidden="true"
            />
            <span>{floorTheme.name}</span>
          </div>

          <div className="mt-1 text-xs tabular-nums text-[#9aa894]">
            本层查表：
            <span
              className={
                allMetersChecked ? 'font-semibold text-[#84c490]' : 'font-semibold text-[#e2b857]'
              }
            >
              {checkedMeterIds.length}/{FLOOR_METER_BOXES.length}
              {allMetersChecked ? ' · 已签字' : ' 处'}
            </span>
          </div>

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
                    ? `约 ${remainingFlashlightSec}s · 余 ${remainingPickupsCount}/${INITIAL_BATTERY_PICKUPS.length}`
                    : `已关灯 · 余 ${remainingPickupsCount}/${INITIAL_BATTERY_PICKUPS.length}`}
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
          <button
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

        {/* Top-Right Circular 1999 CRT Fog-of-War Radar Minimap */}
        <CircularRadarMinimap
          key={floorNumber}
          telemetryRef={radarTelemetryRef}
          checkedMeterIds={checkedMeterIds}
          collectedPickupIds={collectedPickupIds}
          paused={isSceneFrozen}
        />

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
            className="fixed left-1/2 top-5 w-[min(440px,84vw)] -translate-x-1/2 border border-[#ff4236] bg-[#1c0404]/88 px-4 py-2.5 text-center shadow-[0_12px_32px_rgba(0,0,0,0.9)]"
          >
            <div className="font-mono-meter flex items-center justify-center gap-2 text-xs font-semibold tracking-[0.14em] text-[#ffd4ce] tabular-nums">
              <HeartPulse className="h-4 w-4 text-[#ff4b3e]" />
              <span>
                心率过载 {heartbeatState.bpm} BPM · 猝死倒计时 {overloadRemainingSec.toFixed(1)}s
              </span>
            </div>
            <div className="mt-1.5 h-[5px] w-full overflow-hidden bg-[#3a0d0b]">
              <div
                className="h-full bg-[#ff3428] transition-[width] duration-150"
                style={{ width: `${Math.round(overloadRatio * 100)}%` }}
              />
            </div>
            <div className="mt-1 text-[11px] tracking-wider text-[#f3b5ac]">
              移开视线并停步缓气，或立即拾取电池平复心率！
            </div>
          </div>
        )}

        {/* Top-Center Event Toast (yields when cardiac overload alert is showing) */}
        {toast && !isSceneFrozen && !showCriticalOverloadBar && (
          <div
            role="status"
            className={`fixed left-1/2 top-5 max-w-[min(560px,82vw)] -translate-x-1/2 border px-4 py-2 text-center text-xs tracking-wider shadow-[0_8px_24px_rgba(0,0,0,0.85)] ${
              activeTrigger
                ? 'border-[#d94136] bg-[#210707]/88 text-[#ffd0c8]'
                : 'border-[#e2b857]/45 bg-[#080d0a]/78 text-[#f3e8c6]'
            }`}
          >
            {toast}
          </div>
        )}

        {/* Bottom-Left 1999 Blueprint Minimap (drives off floorLayout, rAF-synced) */}
      {!isSceneFrozen && (
        <div className="pointer-events-none absolute bottom-[86px] left-5 hidden border border-[#588060]/28 bg-[#040906]/62 px-2.5 pb-1.5 pt-2 shadow-[0_10px_26px_rgba(0,0,0,0.8)] lg:block">
          <FloorMinimap
            zone={currentZone}
            checkedMeterIds={checkedMeterIds}
            collectedPickupIds={collectedPickupIds}
            floorNumber={floorNumber}
            maxFloor={MAX_FLOOR}
            accentHex={floorTheme.dressing === 'rooftop' ? '#8fb4d2' : '#e2b857'}
          />
        </div>
      )}

      {/* Ultra-Transparent Bottom Stack: Contextual Prompt + Sheer Collapsible Hint Dock (zero backdrop-filter over WebGL) */}
        <div
          className="pointer-events-none fixed bottom-3 left-1/2 flex w-[min(920px,94vw)] -translate-x-1/2 flex-col items-center"
          data-testid="bottom-hint-dock"
        >
          {!isSceneFrozen && (activePickup || nearbyMeter || stairReady) && (
            <button
              type="button"
              tabIndex={-1}
              data-testid={stairReady ? 'ascend-stair-prompt' : activePickup ? 'pickup-battery-prompt' : 'inspect-meter-prompt'}
              onClick={(e) => {
                e.currentTarget.blur();
                handlePrimaryInteract();
              }}
              className="pointer-events-auto mb-2 cursor-pointer whitespace-nowrap border border-[#e2b857]/75 bg-[#0d1c13]/48 px-4 py-1.5 text-xs font-medium tracking-[0.16em] text-[#fcf0cb] [text-shadow:0_1px_4px_rgba(0,0,0,0.95)] transition-colors hover:bg-[#193322]/72"
            >
              {stairReady
                ? floorNumber >= MAX_FLOOR
                  ? '[E] 核对顶层总表 · 结束巡楼'
                  : `[E] 登上 ${floorNumber + 1}F`
                : activePickup
                  ? `[点击 / E] 拾取 ${activePickup.label} (+${BATTERY_CONFIG.pickupRestorePercent}% · 降心率)`
                  : `[E] ${isNearbyMeterOpen ? '合上' : '查验'} ${nearbyMeter?.label}`}
            </button>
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
              className="pointer-events-auto flex w-full flex-wrap items-center justify-between gap-2 border border-[#7ea386]/18 bg-[#040705]/22 px-3.5 py-1.5 transition-colors hover:border-[#7ea386]/35 hover:bg-[#060b08]/45"
            >
              <div className="font-mono-meter text-[11px] tracking-wider text-[#e2ebd9]/78 [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
                WASD 移动 · 点击空白锁定视角/Esc 解锁 · 点击或 E 拾电池查表 · F 手电 · 停步避视降心率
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
                    activePickup || nearbyMeter
                      ? 'border-[#e2b857]/75 bg-[#203824]/45 text-[#fff4cf] hover:bg-[#2c4f31]/70'
                      : 'border-[#7ea386]/26 bg-[#0a130e]/28 text-[#e2e7d6]/85 hover:border-[#e2b857]/60 hover:bg-[#122219]/50'
                  }`}
                >
                  {activePickup
                    ? `[E] 拾取电池 (+${BATTERY_CONFIG.pickupRestorePercent}%)`
                    : nearbyMeter
                      ? `[E] ${isNearbyMeterOpen ? '合上电表箱' : '查验电表'}`
                      : `[E] 查表 (${checkedMeterIds.length}/${FLOOR_METER_BOXES.length})`}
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
                当前区域：{zoneMeta.name} · {floorNumber}F · 查表 {checkedMeterIds.length}/{FLOOR_METER_BOXES.length} · 心率{' '}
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
                <button
                  type="button"
                  onClick={onReturnTitle}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 border border-[#588060]/50 bg-[#121e16] py-3 text-sm tracking-[0.25em] text-[#dfe5d2] transition-colors hover:border-[#e2b857] hover:text-[#f5eac8]"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>返回游戏封面</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Sudden Cardiac Death Game Over Modal (>= 180 BPM sustained for 5.0 seconds) */}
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
                心率持续达到 180 BPM 以上超过 6.5 秒，你在「{arrestSummary?.zoneName ?? zoneMeta.name}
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
                    {arrestSummary?.totalMeters ?? FLOOR_METER_BOXES.length} 处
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

        {/* Rooftop Completion — clearing 7F's meters ends the patrol */}
        {runComplete && (
          <div
            className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[#05080a]/93 p-6"
            role="dialog"
            aria-modal="true"
            aria-labelledby="complete-heading"
            data-testid="run-complete-modal"
          >
            <div className="w-full max-w-[460px] border border-[#8fb4d2]/70 bg-[#080d12] p-8 text-center shadow-[0_28px_80px_rgba(0,0,0,0.96)]">
              <div className="font-mono-meter text-[11px] tracking-[0.3em] text-[#8fb4d2]">
                PATROL COMPLETE · 06:00
              </div>
              <h2
                id="complete-heading"
                className="font-display-horror mt-2 text-3xl tracking-[0.3em] text-[#eaf2f8]"
              >
                侥幸下班
              </h2>
              <p className="mt-3 text-xs leading-relaxed tracking-wider text-[#a9bcc9]">
                七层楼的电表全部核对完毕。天台的风裹着冷雨，你在天亮前走下了那栋楼——
                身后的楼道重新沉进黑暗，像什么都没发生过。
              </p>

              <div className="font-mono-meter mt-5 grid grid-cols-2 gap-2 border-y border-[#3d5566]/50 py-4 text-left text-xs tabular-nums">
                <div className="text-[#8fa3b0]">
                  巡楼时长：
                  <span className="text-[#e2eef6]">{corridorDwellSecRef.current}s</span>
                </div>
                <div className="text-[#8fa3b0]">
                  峰值心率：
                  <span className="font-semibold text-[#ff8a7d]">{peakBpmRef.current} BPM</span>
                </div>
                <div className="text-[#8fa3b0]">
                  抵达楼层：
                  <span className="text-[#e2eef6]">{floorNumber}F / {MAX_FLOOR}F</span>
                </div>
                <div className="text-[#8fa3b0]">
                  异象遭遇：
                  <span className="text-[#e2eef6]">{encounterCount} 次</span>
                </div>
              </div>

              <div className="mt-6 flex flex-col gap-2.5">
                <button
                  type="button"
                  data-testid="complete-restart-btn"
                  onClick={onRestartPatrol}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 border border-[#8fb4d2] bg-[#1d3345] py-3 text-sm font-semibold tracking-[0.28em] text-[#eaf4fb] transition-colors hover:bg-[#28475e]"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>再巡一夜</span>
                </button>
                <button
                  type="button"
                  onClick={onReturnTitle}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 border border-[#3d5566]/60 bg-[#0b1218] py-3 text-sm tracking-[0.25em] text-[#a9c2d2] transition-colors hover:border-[#8fb4d2] hover:text-[#e6f2fa]"
                >
                  <span>返回封面</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
};
