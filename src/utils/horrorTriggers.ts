import type { FloorZoneId } from './floorLayout';

export type HorrorTriggerType =
  | 'red_light_surge'
  | 'door_404_hands'
  | 'opera_whisper_flicker'
  | 'meter_arc_jolt';

export interface HorrorTriggerEvent {
  id: HorrorTriggerType;
  label: string;
  caption: string;
  durationMs: number;
  flashColor: string;
  peakTrauma: number;
  fovKick: number;
}

export const HORROR_TRIGGER_EVENTS: readonly HorrorTriggerEvent[] = [
  {
    id: 'red_light_surge',
    label: '血红声控灯',
    caption: '头顶白炽灯「啪」地爆成暗红血光——屏息，别动。',
    durationMs: 2200,
    flashColor: 'rgba(188, 22, 18, 0.42)',
    peakTrauma: 0.85,
    fovKick: 7.5,
  },
  {
    id: 'door_404_hands',
    label: '404 门缝鬼手',
    caption: '四〇四铁门骤然震响，苍白手指死死扣住了门框。',
    durationMs: 2400,
    flashColor: 'rgba(145, 18, 16, 0.36)',
    peakTrauma: 0.95,
    fovKick: 9.0,
  },
  {
    id: 'opera_whisper_flicker',
    label: '夜半旦角戏腔',
    caption: '走廊尽头掠过一截暗红戏服裙摆——低头，别回头。',
    durationMs: 2600,
    flashColor: 'rgba(120, 12, 16, 0.34)',
    peakTrauma: 0.78,
    fovKick: 6.5,
  },
  {
    id: 'meter_arc_jolt',
    label: '电表箱爆弧',
    caption: '集中电表箱迸溅蓝白电弧，〇三户铝盘疯转至 0404.4。',
    durationMs: 1900,
    flashColor: 'rgba(140, 210, 255, 0.38)',
    peakTrauma: 0.88,
    fovKick: 6.0,
  },
];

export const DEFAULT_TRIGGER_INTERVAL = {
  initialMinMs: 5500,
  initialMaxMs: 9500,
  minMs: 8500,
  maxMs: 16500,
} as const;

/**
 * Pure random delay calculator clamped strictly within [minMs, maxMs].
 */
export function computeNextTriggerDelay(
  minMs: number,
  maxMs: number,
  rng: () => number = Math.random
): number {
  const safeMin = Math.max(500, Math.min(minMs, maxMs));
  const safeMax = Math.max(safeMin, maxMs);
  const r = Math.max(0, Math.min(0.999999, rng()));
  return Math.round(safeMin + r * (safeMax - safeMin));
}

const ZONE_HORROR_WEIGHTS: Record<FloorZoneId, Record<HorrorTriggerType, number>> = {
  foyer: {
    red_light_surge: 0.42,
    opera_whisper_flicker: 0.34,
    meter_arc_jolt: 0.14,
    door_404_hands: 0.1,
  },
  main_corridor: {
    door_404_hands: 0.45,
    red_light_surge: 0.32,
    opera_whisper_flicker: 0.13,
    meter_arc_jolt: 0.1,
  },
  west_wing: {
    meter_arc_jolt: 0.46,
    red_light_surge: 0.24,
    opera_whisper_flicker: 0.2,
    door_404_hands: 0.1,
  },
  east_stairwell: {
    opera_whisper_flicker: 0.48,
    red_light_surge: 0.24,
    meter_arc_jolt: 0.18,
    door_404_hands: 0.1,
  },
  nw_laundry_wing: {
    opera_whisper_flicker: 0.44,
    red_light_surge: 0.28,
    meter_arc_jolt: 0.18,
    door_404_hands: 0.1,
  },
  ne_meter_wing: {
    meter_arc_jolt: 0.48,
    red_light_surge: 0.22,
    opera_whisper_flicker: 0.2,
    door_404_hands: 0.1,
  },
};

/**
 * Picks a random horror trigger event while avoiding repeating the immediate previous event.
 * When a floor zone is supplied, weights anomalies authentic to that zone.
 */
export function pickNextHorrorEvent(
  lastEventId: HorrorTriggerType | null,
  rng: () => number = Math.random,
  zone?: FloorZoneId
): HorrorTriggerEvent {
  const pool =
    lastEventId && HORROR_TRIGGER_EVENTS.length > 1
      ? HORROR_TRIGGER_EVENTS.filter((e) => e.id !== lastEventId)
      : HORROR_TRIGGER_EVENTS;
  const r = Math.max(0, Math.min(0.999999, rng()));

  if (!zone) {
    const idx = Math.floor(r * pool.length);
    return pool[idx] ?? HORROR_TRIGGER_EVENTS[0];
  }

  const weights = ZONE_HORROR_WEIGHTS[zone];
  const totalWeight = pool.reduce((sum, evt) => sum + (weights[evt.id] ?? 0.25), 0);
  let cursor = 0;
  const scaled = r * totalWeight;
  for (let i = 0; i < pool.length; i++) {
    cursor += weights[pool[i].id] ?? 0.25;
    if (scaled < cursor) {
      return pool[i];
    }
  }
  return pool[pool.length - 1] ?? HORROR_TRIGGER_EVENTS[0];
}

/**
 * Returns whether the random horror trigger timer is allowed to run.
 */
export function canScheduleHorrorTrigger(
  phase: 'title' | 'playing' | 'paused' | 'gameover',
  clipboardOpen: boolean,
  archiveOpen: boolean
): boolean {
  return phase === 'playing' && !clipboardOpen && !archiveOpen;
}

/**
 * Evaluates normalized horror intensity [0, 1] and camera shake trauma [0, 1]
 * across an active trigger's normalized progress t in [0, 1].
 * Fast sharp attack (first 8%) followed by flickering eerie decay.
 */
export function evaluateHorrorEnvelope(
  progress: number,
  peakTrauma: number
): { intensity: number; trauma: number; strobe: number } {
  if (progress <= 0 || progress >= 1) {
    return { intensity: 0, trauma: 0, strobe: 0 };
  }

  const attack = progress < 0.08 ? progress / 0.08 : 1;
  const decay = progress < 0.08 ? 1 : Math.pow(1 - (progress - 0.08) / 0.92, 1.45);
  const intensity = Number(Math.max(0, Math.min(1, attack * decay)).toFixed(4));
  const trauma = Number(Math.max(0, Math.min(1, intensity * peakTrauma)).toFixed(4));

  // Rapid CRT/bulb horror strobe bursts during the first 60% of the scare
  const rawStrobe =
    progress < 0.65 ? Math.max(0, Math.sin(progress * Math.PI * 19) * decay) : 0;
  const strobe = Number(rawStrobe.toFixed(4));

  return { intensity, trauma, strobe };
}
