import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Flashlight, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { ambientAudio } from '../audio/ambientAudio';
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
  canPlayHeartbeat,
  computeHeartbeatState,
  type HeartbeatState,
} from '../utils/heartbeatEngine';
import {
  canScheduleHorrorTrigger,
  computeNextTriggerDelay,
  DEFAULT_TRIGGER_INTERVAL,
  pickNextHorrorEvent,
  type HorrorTriggerEvent,
} from '../utils/horrorTriggers';
import { Corridor3DScene, type ActiveHorrorTriggerState } from './Corridor3DScene';

// Static lightweight SVG turbulence tile for temporary visual noise during hallucinations (zero external URLs)
const HALLUCINATION_NOISE_DATA_URI =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.82' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='120' height='120' filter='url(%23n)' opacity='0.9'/%3E%3C/svg%3E\")";

function parseInitialBatteryFromUrl(): number {
  if (typeof window === 'undefined') return BATTERY_CONFIG.maxPercent;
  const raw = new URLSearchParams(window.location.search).get('battery');
  if (!raw) return BATTERY_CONFIG.maxPercent;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return BATTERY_CONFIG.maxPercent;
  return Number(Math.max(0, Math.min(BATTERY_CONFIG.maxPercent, parsed)).toFixed(2));
}

interface CorridorPreviewProps {
  paused: boolean;
  clipboardOpen: boolean;
  archiveOpen: boolean;
  flashlightOn: boolean;
  stompTimestamp: number;
  onToggleFlashlight: () => void;
  onStomp: () => void;
  onOpenClipboard: () => void;
  onPause: () => void;
  onResume: () => void;
  onReturnTitle: () => void;
}

/**
 * Interactive expanded 1F 3D residential floor gameplay phase triggered by "开始巡楼"
 * or ?autostart=1. Coordinates free-look exploration across foyer, main corridor, west wing,
 * and east stairwell with 3 meter checkpoints, 8 battery pickups, and zone-aware horror systems.
 */
export const CorridorPreview: React.FC<CorridorPreviewProps> = ({
  paused,
  clipboardOpen,
  archiveOpen,
  flashlightOn,
  stompTimestamp,
  onToggleFlashlight,
  onStomp,
  onOpenClipboard,
  onPause,
  onResume,
  onReturnTitle,
}) => {
  const [openMeterIds, setOpenMeterIds] = useState<string[]>([]);
  const [checkedMeterIds, setCheckedMeterIds] = useState<string[]>([]);
  const [nearbyMeterId, setNearbyMeterId] = useState<string | null>(null);
  const [currentZone, setCurrentZone] = useState<FloorZoneId>('foyer');
  const [muted, setMuted] = useState(() => ambientAudio.isMuted());
  const [toast, setToast] = useState<string>(
    '已进入幸福里 4 号楼 1F 门厅。WASD 走动，拖拽鼠标或 ←/→ 转向，需查验本层 3 处电表。'
  );
  const [activeTrigger, setActiveTrigger] = useState<ActiveHorrorTriggerState | null>(null);
  const [encounterCount, setEncounterCount] = useState(0);
  const [heartbeatState, setHeartbeatState] = useState<HeartbeatState>(() =>
    computeHeartbeatState({
      corridorElapsedSec: 0,
      triggerTimestampsMs: [],
      nowMs: Date.now(),
      flashlightOff: !flashlightOn,
    })
  );
  const [lastHeartbeatAt, setLastHeartbeatAt] = useState(0);
  const [beatFlashActive, setBeatFlashActive] = useState(false);
  const [darknessSec, setDarknessSec] = useState(0);
  const [activeHallucination, setActiveHallucination] = useState<HallucinationEffect | null>(null);
  const [batteryPercent, setBatteryPercent] = useState<number>(() => parseInitialBatteryFromUrl());
  const [lowBatFlickerPulse, setLowBatFlickerPulse] = useState(false);
  const [collectedPickupIds, setCollectedPickupIds] = useState<string[]>([]);
  const [nearbyPickupId, setNearbyPickupId] = useState<string | null>(null);
  const [hoveredPickupId, setHoveredPickupId] = useState<string | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);

  const lastTriggerIdRef = useRef<HorrorTriggerEvent['id'] | null>(null);
  const hasTriggeredOnceRef = useRef(false);
  const clearTriggerTimerRef = useRef<number | null>(null);
  const corridorDwellSecRef = useRef(0);
  const darknessSecRef = useRef(0);
  const batteryPercentRef = useRef<number>(batteryPercent);
  const collectedPickupIdsRef = useRef<Set<string>>(new Set());
  const lowBatAudioCountRef = useRef(0);
  const lowBatFlickerTimerRef = useRef<number | null>(null);
  const lastHallucinationIdRef = useRef<HallucinationEffectId | null>(null);
  const hasHallucinatedInDarkRef = useRef(false);
  const clearHallucinationTimerRef = useRef<number | null>(null);
  const triggerTimestampsRef = useRef<number[]>([]);
  const activeTriggerRef = useRef<ActiveHorrorTriggerState | null>(null);
  const flashlightOnRef = useRef(flashlightOn);
  const heartbeatStateRef = useRef<HeartbeatState>(heartbeatState);
  const beatFlashTimerRef = useRef<number | null>(null);
  const footstepCountRef = useRef(0);
  const currentZoneRef = useRef<FloorZoneId>('foyer');

  const handleFootstep = useCallback((variant: FootstepVariant) => {
    footstepCountRef.current += 1;
    document.body.dataset.lastFootstep = variant;
    document.body.dataset.footstepCount = String(footstepCountRef.current);
  }, []);

  const handleZoneChange = useCallback((zone: FloorZoneId) => {
    currentZoneRef.current = zone;
    setCurrentZone(zone);
  }, []);

  const activePickupId = hoveredPickupId ?? nearbyPickupId;
  const activePickup = activePickupId
    ? INITIAL_BATTERY_PICKUPS.find((p) => p.id === activePickupId) ?? null
    : null;
  const nearbyMeter = nearbyMeterId
    ? FLOOR_METER_BOXES.find((m) => m.id === nearbyMeterId) ?? null
    : null;
  const allMetersChecked = checkedMeterIds.length >= FLOOR_METER_BOXES.length;
  const inDarkness = isPlayerInDarkness(flashlightOn, batteryPercent);
  const lowBatteryWarning = computeLowBatteryWarningState(batteryPercent, flashlightOn, 0);
  const lowBatteryWarningActive =
    !paused && !clipboardOpen && !archiveOpen && lowBatteryWarning.isWarningActive;
  const remainingPickupsCount = INITIAL_BATTERY_PICKUPS.length - collectedPickupIds.length;
  const remainingFlashlightSec = estimateBatteryRemainingSec(batteryPercent);
  const zoneMeta = FLOOR_ZONE_META[currentZone];

  useEffect(() => {
    activeTriggerRef.current = activeTrigger;
  }, [activeTrigger]);

  const recalcHeartbeat = useCallback(() => {
    const next = computeHeartbeatState({
      corridorElapsedSec: corridorDwellSecRef.current,
      triggerTimestampsMs: triggerTimestampsRef.current,
      nowMs: Date.now(),
      activeTriggerBoost: activeTriggerRef.current ? 1 : 0,
      flashlightOff: isPlayerInDarkness(flashlightOnRef.current, batteryPercentRef.current),
    });
    heartbeatStateRef.current = next;
    setHeartbeatState(next);
    return next;
  }, []);

  useEffect(() => {
    flashlightOnRef.current = flashlightOn;
    recalcHeartbeat();
    if (!isPlayerInDarkness(flashlightOn, batteryPercentRef.current)) {
      hasHallucinatedInDarkRef.current = false;
      if (clearHallucinationTimerRef.current !== null) {
        window.clearTimeout(clearHallucinationTimerRef.current);
        clearHallucinationTimerRef.current = null;
      }
      setActiveHallucination(null);
    }
  }, [flashlightOn, recalcHeartbeat]);

  const collectBatteryById = useCallback(
    (pickupId: string) => {
      const spec = INITIAL_BATTERY_PICKUPS.find((p) => p.id === pickupId);
      if (!spec || collectedPickupIdsRef.current.has(spec.id)) return false;

      collectedPickupIdsRef.current.add(spec.id);
      setCollectedPickupIds((prev) => (prev.includes(spec.id) ? prev : [...prev, spec.id]));

      const restored = applyBatteryPickup(batteryPercentRef.current);
      batteryPercentRef.current = restored;
      setBatteryPercent(restored);
      setNearbyPickupId((prev) => (prev === spec.id ? null : prev));
      setHoveredPickupId((prev) => (prev === spec.id ? null : prev));
      ambientAudio.playBatteryPickup();
      setToast(`已拾取「${spec.label}」，铁壳手电电量恢复至 ${Math.round(restored)}%。`);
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
    if (!nearbyMeterId) return false;
    const spec = FLOOR_METER_BOXES.find((m) => m.id === nearbyMeterId);
    if (!spec) return false;

    ambientAudio.playPaperFlip();
    setOpenMeterIds((prev) => {
      const isOpen = prev.includes(spec.id);
      if (isOpen) {
        setToast(`已合上「${spec.label}」铁门。`);
        return prev.filter((id) => id !== spec.id);
      }

      setCheckedMeterIds((checkedPrev) => {
        const nextChecked = checkedPrev.includes(spec.id) ? checkedPrev : [...checkedPrev, spec.id];
        if (nextChecked.length >= FLOOR_METER_BOXES.length && !checkedPrev.includes(spec.id)) {
          setToast(
            `已核对「${spec.label}」（${spec.readingText}）——1F 全部 3 处电表抄录完成，记录单已签字！`
          );
        } else {
          setToast(
            `已拉开「${spec.label}」（${spec.readingText}），当前进度 ${nextChecked.length}/${FLOOR_METER_BOXES.length}。`
          );
        }
        return nextChecked;
      });
      return [...prev, spec.id];
    });
    return true;
  }, [nearbyMeterId]);

  const handlePrimaryInteract = useCallback(() => {
    if (collectActiveBattery()) return;
    if (interactNearbyMeter()) return;
    const remaining = FLOOR_METER_BOXES.length - checkedMeterIds.length;
    setToast(
      remaining > 0
        ? `附近暂无电表或电池。请前往主廊、西翼或东翼楼梯口查验剩余 ${remaining} 处电表。`
        : '1F 全部 3 处电表已签字完成，请留意手电电量与走廊异象。'
    );
  }, [collectActiveBattery, interactNearbyMeter, checkedMeterIds.length]);

  const fireHorrorTrigger = useCallback(() => {
    const evt = pickNextHorrorEvent(lastTriggerIdRef.current, Math.random, currentZoneRef.current);
    lastTriggerIdRef.current = evt.id;
    hasTriggeredOnceRef.current = true;
    const now = Date.now();
    triggerTimestampsRef.current = [...triggerTimestampsRef.current, now];

    const nextActive: ActiveHorrorTriggerState = { event: evt, startedAt: now };
    activeTriggerRef.current = nextActive;
    setActiveTrigger(nextActive);
    setEncounterCount((c) => c + 1);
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
    return () => {
      delete document.body.dataset.heartbeatBpm;
      delete document.body.dataset.heartbeatVolume;
      delete document.body.dataset.heartbeatLevel;
    };
  }, [heartbeatState]);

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

  // Corridor dwell timer + battery drainage + darkness exposure tracker + dynamic heartbeat loop
  useEffect(() => {
    const phase = paused ? 'paused' : 'playing';
    if (!canPlayHeartbeat(phase, clipboardOpen, archiveOpen)) {
      return;
    }

    let cancelled = false;
    let beatTimerId = 0;

    const dwellIntervalId = window.setInterval(() => {
      if (cancelled) return;
      corridorDwellSecRef.current += 1;

      const prevBat = batteryPercentRef.current;
      const nextBat = drainBattery(prevBat, flashlightOnRef.current, 1);
      batteryPercentRef.current = nextBat;
      setBatteryPercent(nextBat);

      if (prevBat > 0 && nextBat === 0 && flashlightOnRef.current) {
        ambientAudio.playBatteryDepleted();
        setToast('铁壳手电电池耗尽！楼层陷入黑暗，快沿各翼墙角寻找散落的一号电池。');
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
        setToast('手电电量不足，灯光开始发暗闪烁——留意门厅、两翼与楼梯口的备用电池。');
      }

      const nextDark = advanceDarknessExposure(
        darknessSecRef.current,
        isPlayerInDarkness(flashlightOnRef.current, nextBat),
        1
      );
      darknessSecRef.current = nextDark;
      setDarknessSec(nextDark);
      recalcHeartbeat();
    }, 1000);

    const scheduleBeat = (initialDelayMs?: number) => {
      if (cancelled) return;
      const delay = initialDelayMs ?? heartbeatStateRef.current.intervalMs;
      beatTimerId = window.setTimeout(() => {
        if (cancelled) return;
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

    scheduleBeat(650);

    return () => {
      cancelled = true;
      window.clearInterval(dwellIntervalId);
      window.clearTimeout(beatTimerId);
    };
  }, [paused, clipboardOpen, archiveOpen, recalcHeartbeat]);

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

  // Hallucination scheduler: randomly toggles CSS filters & visual noise after lingering in darkness
  const hallucinationEligible = canTriggerHallucination(
    paused ? 'paused' : 'playing',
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

  // Zone-aware random-interval horror trigger scheduler active ONLY during unobstructed 'playing' phase
  useEffect(() => {
    const phase = paused ? 'paused' : 'playing';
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
  }, [paused, clipboardOpen, archiveOpen, fireHorrorTrigger]);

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
      } else if (lower === 'h') {
        e.preventDefault();
        setDockCollapsed((prev) => !prev);
      } else if (lower === 'g') {
        e.preventDefault();
        fireHorrorTrigger();
      } else if (e.key === ' ') {
        e.preventDefault();
        onStomp();
        ambientAudio.playStomp();
        setToast('你用力跺了一脚，各翼头顶声控灯滋滋亮了起来。');
      } else if (lower === 'e') {
        e.preventDefault();
        handlePrimaryInteract();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    paused,
    clipboardOpen,
    archiveOpen,
    onPause,
    onResume,
    onStomp,
    toggleMute,
    fireHorrorTrigger,
    handlePrimaryInteract,
  ]);

  const isNearbyMeterOpen = nearbyMeter ? openMeterIds.includes(nearbyMeter.id) : false;

  return (
    <>
      {/* Live Full-Viewport Expanded Three.js 3D 1999 1F Floor Scene */}
      <Corridor3DScene
        paused={paused}
        flashlightOn={flashlightOn}
        openMeterIds={openMeterIds}
        checkedMeterIds={checkedMeterIds}
        stompTimestamp={stompTimestamp}
        activeTrigger={activeTrigger}
        heartbeatTension={heartbeatState.tension}
        lastHeartbeatAt={lastHeartbeatAt}
        hallucinationCssFilter={!paused && activeHallucination ? activeHallucination.cssFilter : null}
        batteryPercent={batteryPercent}
        collectedPickupIds={collectedPickupIds}
        onNearbyPickupChange={setNearbyPickupId}
        onHoveredPickupChange={setHoveredPickupId}
        onCollectPickup={collectBatteryById}
        onNearbyMeterChange={setNearbyMeterId}
        onZoneChange={handleZoneChange}
        onFootstep={handleFootstep}
      />

      {/* Temporary Visual Noise & Color Wash Overlay during Darkness Hallucinations */}
      {!paused && activeHallucination && (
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

      {/* Peripheral Heartbeat Pressure Vignette */}
      {!paused && heartbeatState.tension >= 0.25 && (
        <div
          className="pointer-events-none fixed inset-0 z-[14] transition-opacity duration-200"
          data-testid="heartbeat-vignette"
          aria-hidden="true"
          style={{
            opacity: Math.min(
              0.82,
              (heartbeatState.tension - 0.22) * (beatFlashActive ? 0.95 : 0.45)
            ),
            background:
              'radial-gradient(ellipse at center, transparent 42%, rgba(92, 10, 10, 0.55) 86%, rgba(18, 2, 2, 0.92) 100%)',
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
      {activeTrigger && !paused && (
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

      {/* World-Matched Playing HUD (solid/rgba surfaces, zero backdrop-filter over WebGL) */}
      <div className="pointer-events-none fixed inset-0 z-20" data-testid="playing-hud">
        {/* Top-Left World-Matched Zone, Meter, Heartbeat & Battery Cluster */}
        <div className="pointer-events-auto absolute left-5 top-5 min-w-[208px] border border-[#588060]/45 bg-[#070c09]/92 px-4 py-3 shadow-[0_10px_28px_rgba(0,0,0,0.75)]">
          <div className="flex items-baseline justify-between gap-3">
            <div className="font-mono-meter text-lg font-semibold tracking-[0.2em] text-[#efe8d0]">
              1F / 7F
            </div>
            <div className="font-mono-meter text-[11px] tracking-[0.12em] text-[#e2b857]/90">
              1999-11-27 00:05
            </div>
          </div>

          <div
            className="mt-1 text-xs font-medium tracking-wider text-[#d9e5d0]"
            data-testid="hud-zone-label"
          >
            {zoneMeta.name}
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

          {/* Dynamic Heartbeat Readout */}
          <div className="mt-2 border-t border-[#588060]/30 pt-1.5">
            <div className="font-mono-meter flex items-center justify-between gap-3 text-[11px] tabular-nums">
              <span className="text-[#9aa894]">
                心率{' '}
                <strong
                  className={
                    heartbeatState.level === 'panic'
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
                  heartbeatState.level === 'panic'
                    ? 'text-[#ef5a4f]'
                    : heartbeatState.level === 'tense'
                      ? 'text-[#e29b4b]'
                      : 'text-[#899a84]'
                }
              >
                {heartbeatState.label}
              </span>
            </div>
            <div className="mt-1 h-[3px] w-full overflow-hidden bg-[#1a261e]">
              <div
                className="h-full transition-[width,background-color] duration-300"
                style={{
                  width: `${Math.max(8, Math.round(heartbeatState.tension * 100))}%`,
                  backgroundColor:
                    heartbeatState.level === 'panic'
                      ? '#d9382e'
                      : heartbeatState.level === 'tense'
                        ? '#d98836'
                        : heartbeatState.level === 'uneasy'
                          ? '#c8a64b'
                          : '#5c8a68',
                }}
              />
            </div>
          </div>

          {/* Vintage 5-Cell Flashlight Battery Gauge + Live Runtime Estimate */}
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
              异常惊扰：{encounterCount} 次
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
                ? 'border-[#e2b857]/60 bg-[#1a2e21]/92 text-[#f3e4b4]'
                : 'border-[#588060]/35 bg-[#090f0b]/90 text-[#7f8f7a]'
            }`}
          >
            <Flashlight className="h-4 w-4" />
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
                ? 'border-[#e2b857]/55 bg-[#15241b]/92 text-[#f3e4b4]'
                : 'border-[#588060]/35 bg-[#090f0b]/90 text-[#7f8f7a]'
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
            className="flex h-10 w-10 cursor-pointer items-center justify-center border border-[#588060]/40 bg-[#090f0b]/90 text-[#dce2cf] transition-colors hover:border-[#e2b857] hover:text-[#e2b857]"
          >
            <Pause className="h-4 w-4" />
          </button>
        </div>

        {/* Center Reticle */}
        {!paused && (
          <div
            className="pointer-events-none fixed left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2"
            aria-hidden="true"
          >
            <span className="absolute left-[3px] top-0 h-2 w-[2px] bg-[#ebe6cf]/80 shadow-[0_0_2px_#000]" />
            <span className="absolute left-0 top-[3px] h-[2px] w-2 bg-[#ebe6cf]/80 shadow-[0_0_2px_#000]" />
          </div>
        )}

        {/* Top-Center Event Toast */}
        {toast && !paused && (
          <div
            role="status"
            className={`fixed left-1/2 top-5 max-w-[min(540px,82vw)] -translate-x-1/2 border px-4 py-2 text-center text-xs tracking-wider shadow-[0_8px_24px_rgba(0,0,0,0.85)] ${
              activeTrigger
                ? 'border-[#d94136] bg-[#210707]/95 text-[#ffd0c8]'
                : 'border-[#e2b857]/55 bg-[#0a100c]/94 text-[#f3e8c6]'
            }`}
          >
            {toast}
          </div>
        )}

        {/* Bottom Stack: Contextual Nearby/Hovered Prompt + Collapsible Control Dock (zero backdrop-filter over WebGL) */}
        <div className="pointer-events-none fixed bottom-4 left-1/2 flex w-[min(940px,94vw)] -translate-x-1/2 flex-col items-center">
          {!paused && (activePickup || nearbyMeter) && (
            <button
              type="button"
              tabIndex={-1}
              data-testid={activePickup ? 'pickup-battery-prompt' : 'inspect-meter-prompt'}
              onClick={(e) => {
                e.currentTarget.blur();
                handlePrimaryInteract();
              }}
              className="pointer-events-auto mb-2.5 cursor-pointer whitespace-nowrap border border-[#e2b857] bg-[#16281c]/95 px-4 py-2 text-xs font-medium tracking-[0.16em] text-[#f8ecc8] shadow-[0_8px_24px_rgba(0,0,0,0.85)] transition-colors hover:bg-[#233d2b]"
            >
              {activePickup
                ? `[点击 / E] 拾取 ${activePickup.label} (+${BATTERY_CONFIG.pickupRestorePercent}%)`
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
            aria-label={dockCollapsed ? '展开底部操作栏 (H)' : '收起底部操作栏 (H)'}
            className="pointer-events-auto mb-1 flex cursor-pointer items-center gap-1 border border-[#588060]/40 bg-[#070c09]/92 px-2.5 py-0.5 text-[11px] tracking-widest text-[#9aa894] transition-colors hover:border-[#e2b857] hover:text-[#f3e4b4]"
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="h-3 w-3" />
                <span>展开操作栏</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-3 w-3" />
                <span>收起</span>
              </>
            )}
          </button>

          {!dockCollapsed && (
            <div className="pointer-events-auto flex w-full flex-wrap items-center justify-between gap-2.5 border border-[#588060]/40 bg-[#070c09]/92 px-3.5 py-2 shadow-[0_10px_28px_rgba(0,0,0,0.78)]">
              <div className="font-mono-meter text-xs tracking-wider text-[#dfe5d3]">
                WASD 移动 · 拖拽/←→ 转向 · 点击/E 拾取电池与查表 · F 手电 · Space 跺脚
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    handlePrimaryInteract();
                  }}
                  className={`cursor-pointer whitespace-nowrap border px-3 py-1.5 text-xs tracking-widest transition-colors ${
                    activePickup || nearbyMeter
                      ? 'border-[#e2b857] bg-[#2a452e]/95 text-[#fff4cf] hover:bg-[#345939]'
                      : 'border-[#588060]/50 bg-[#101c15]/94 text-[#e7e2cc] hover:border-[#e2b857]'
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
                  className="cursor-pointer whitespace-nowrap border border-[#e2b857]/55 bg-[#244532]/90 px-3 py-1.5 text-xs tracking-widest text-[#f5eac8] transition-colors hover:bg-[#2f5a41]"
                >
                  [Tab] 抄表守则
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Focused Pause Modal */}
        {paused && (
          <div
            className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[#030504]/86 p-6"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pause-heading"
          >
            <div className="w-full max-w-[400px] border border-[#588060]/45 bg-[#0a100c] p-7 text-center shadow-[0_24px_70px_rgba(0,0,0,0.92)]">
              <h2
                id="pause-heading"
                className="font-display-horror text-2xl tracking-[0.28em] text-[#f0e8d0]"
              >
                巡楼暂停
              </h2>
              <p className="font-mono-meter mt-2 text-xs text-[#8d9d88]">
                当前区域：{zoneMeta.name} · 查表 {checkedMeterIds.length}/{FLOOR_METER_BOXES.length} · 心率{' '}
                {heartbeatState.bpm} BPM · 异常惊扰 {encounterCount} 次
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
      </div>
    </>
  );
};
