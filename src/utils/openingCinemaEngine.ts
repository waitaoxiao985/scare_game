/**
 * @module openingCinemaEngine
 * Pure TypeScript state, first-launch routing, and 4-act subtitle timeline engine
 * for the 1999 1080p photorealistic opening cinema (`public/video/opening_cinema_1999.webm`).
 *
 * Synced 1:1 with `art-source/opening_cinema/storyboard.json` (102.0s / 2448 frames @ 24fps).
 * Zero DOM / Zero React / Zero Three.js dependencies so
 * `npm test -- src/utils/openingCinemaEngine.test.ts` runs deterministically under `tsx --test`.
 */

export const OPENING_CINEMA_SEEN_KEY = 'xingfuli404.openingSeen.v1';

/** Relative paths work identically under Vite dev/preview (`./`) and Electron (`file://`). */
export const OPENING_CINEMA_VIDEO_URL = './video/opening_cinema_1999.webm';
export const OPENING_CINEMA_ENDFRAME_URL = './video/opening_cinema_endframe.webp';

/** Minimum playback time (seconds) before skip (`Esc` / button) unlocks. */
export const OPENING_CINEMA_SKIP_UNLOCK_SEC = 1.0;

/** Brief 540p pixel-dither handoff duration from cinema endframe into seated TapeDeskOverlay. */
export const OPENING_CINEMA_TRANSITION_MS = 450;

/** Slightly brisker fade duration when skipping early before Act 4's lit desk frame. */
export const OPENING_CINEMA_SKIP_TRANSITION_MS = 320;

/** Authored total film duration (seconds) matching `storyboard.json` (`2448 frames @ 24fps`). */
export const OPENING_CINEMA_DEFAULT_DURATION_SEC = 102.0;

/** Exact timestamp (seconds) in Act 4 when Chen Mo clicks the vintage desk lamp ON (frame 2309). */
export const OPENING_CINEMA_LAMP_CLICK_SEC = 96.2;

export interface OpeningCinemaAct {
  readonly index: number;
  readonly id: string;
  readonly startSec: number;
  readonly endSec: number;
  readonly dateCode: string;
  readonly title: string;
  readonly accentTone: 'amber' | 'crimson' | 'phosphor';
}

export interface OpeningCinemaSubtitleCue {
  readonly id: string;
  readonly actIndex: number;
  readonly startSec: number;
  readonly endSec: number;
  readonly speaker?: string;
  readonly text: string;
  readonly tone?: 'narration' | 'dialogue' | 'urgent';
}

export interface OpeningCinemaTimeline {
  readonly durationSec: number;
  readonly acts: readonly OpeningCinemaAct[];
  readonly subtitles: readonly OpeningCinemaSubtitleCue[];
}

export interface OpeningAutoPlayDecisionInput {
  /** `window.location.search` (with or without leading `?`). */
  search: string;
  /** True once `xingfuli404.openingSeen.v1` has been persisted. */
  openingSeenBefore: boolean;
  /** True on public GitHub Pages download-only landing page. */
  webDownloadOnly: boolean;
}

export interface OpeningCinemaPlaybackSnapshot {
  readonly currentSec: number;
  readonly durationSec: number;
  /** Clamped 0..1 progress across the full film. */
  readonly progress: number;
  readonly act: OpeningCinemaAct;
  /** 0-based act index (0..3). */
  readonly actIndex: number;
  /** 1-based act number (1..4), mirrored to `document.body.dataset.introAct / introStep`. */
  readonly actStep: number;
  readonly totalActs: number;
  readonly subtitle: OpeningCinemaSubtitleCue | null;
  readonly canSkip: boolean;
  readonly finished: boolean;
}

/**
 * 4-Act 1999 cinema chapter markers locked 1:1 to `art-source/opening_cinema/storyboard.json`:
 * Act 1 封楼 (0–28s) → Act 2 失联 (28–52s) → Act 3 顶班 (52–76s) → Act 4 暗室落座 (76–102s).
 */
export const OPENING_CINEMA_ACTS: readonly OpeningCinemaAct[] = [
  {
    index: 0,
    id: 'act-sealed',
    startSec: 0.0,
    endSec: 28.0,
    dateCode: '一九九九年 · 中元节夜',
    title: '封楼',
    accentTone: 'amber',
  },
  {
    index: 1,
    id: 'act-missing',
    startSec: 28.0,
    endSec: 52.0,
    dateCode: '三日前 · 1999-11-24 00:05',
    title: '失联',
    accentTone: 'crimson',
  },
  {
    index: 2,
    id: 'act-tonight',
    startSec: 52.0,
    endSec: 76.0,
    dateCode: '1999-11-27 · 00:05',
    title: '顶班',
    accentTone: 'crimson',
  },
  {
    index: 3,
    id: 'act-darkroom',
    startSec: 76.0,
    endSec: OPENING_CINEMA_DEFAULT_DURATION_SEC,
    dateCode: '供南字第 044 号 · 铁律',
    title: '暗室落座',
    accentTone: 'phosphor',
  },
];

/**
 * Restrained 1999 35mm cinema subtitle cues synchronized 1:1 to `art-source/opening_cinema/storyboard.json`
 * (`shot_01`..`shot_22`, intentionally silent during `shot_20`–`shot_21` sit-down & 96.20s lamp click).
 */
export const OPENING_CINEMA_SUBTITLES: readonly OpeningCinemaSubtitleCue[] = [
  // Act 1 · 封楼 (0.0 - 28.0s, shots 01-06)
  {
    id: 'shot_01',
    actIndex: 0,
    startSec: 0.6,
    endSec: 4.7,
    text: '一九九九年，中元节夜。暴雨倾盆，幸福里四号楼起火。',
    tone: 'narration',
  },
  {
    id: 'shot_02',
    actIndex: 0,
    startSec: 5.4,
    endSec: 9.6,
    text: '四〇四室独居的林素秋，退休前在市京剧团唱青衣。',
    tone: 'narration',
  },
  {
    id: 'shot_03',
    actIndex: 0,
    startSec: 10.4,
    endSec: 13.8,
    text: '竖井里的私接铜线暗烧了两个月，那一晚终于炸穿了楼道。',
    tone: 'urgent',
  },
  {
    id: 'shot_04',
    actIndex: 0,
    startSec: 14.4,
    endSec: 19.2,
    text: '她赤脚逃出四〇四，拍响走廊里每一扇门。猫眼亮了，却没有一扇打开。',
    tone: 'urgent',
  },
  {
    id: 'shot_05',
    actIndex: 0,
    startSec: 20.0,
    endSec: 23.2,
    text: '火调报告盖上了四个红字：线路老化。',
    tone: 'narration',
  },
  {
    id: 'shot_06',
    actIndex: 0,
    startSec: 23.9,
    endSec: 27.6,
    text: '楼封了，人搬空了。可每到午夜，四〇四门前的电表，还在自己走字。',
    tone: 'narration',
  },

  // Act 2 · 失联 (28.0 - 52.0s, shots 07-11)
  {
    id: 'shot_07_intro',
    actIndex: 1,
    startSec: 28.2,
    endSec: 29.35,
    text: '三日前，十一月二十四日零点零五分。老周盯着台账上的红勾，彻夜难眠。',
    tone: 'narration',
  },
  {
    id: 'shot_07_voice',
    actIndex: 1,
    startSec: 29.4,
    endSec: 33.2,
    speaker: '老周',
    text: '“……六月三十号那个勾，早该划掉了。”',
    tone: 'dialogue',
  },
  {
    id: 'shot_08',
    actIndex: 1,
    startSec: 33.9,
    endSec: 37.6,
    text: '他独自提着手电与木夹板，推开了封存已久的四号楼。',
    tone: 'narration',
  },
  {
    id: 'shot_09',
    actIndex: 1,
    startSec: 38.4,
    endSec: 42.1,
    text: '手电光扫过褪色的白事挽联，门上那张「福」字正往下渗水。',
    tone: 'narration',
  },
  {
    id: 'shot_10',
    actIndex: 1,
    startSec: 42.9,
    endSec: 47.1,
    text: '老周僵在原地。颤抖的光圈里，是一双鞋尖朝他的红绣花鞋。',
    tone: 'urgent',
  },
  {
    id: 'shot_11',
    actIndex: 1,
    startSec: 47.9,
    endSec: 51.7,
    text: '第三天清晨，老周的木夹板出现在供电所台阶上。撕掉的六页，一页也没回来。',
    tone: 'narration',
  },

  // Act 3 · 顶班 (52.0 - 76.0s, shots 12-16, 100% 1st-person Chen Mo POV)
  {
    id: 'shot_12',
    actIndex: 2,
    startSec: 52.4,
    endSec: 55.7,
    text: '一九九九年十一月二十七日，零点零五分。城南供电所夜班办公室。',
    tone: 'narration',
  },
  {
    id: 'shot_13',
    actIndex: 2,
    startSec: 56.7,
    endSec: 61.1,
    speaker: '何所长',
    text: '“老周没回来。单子上的名字，所里已经替你填好了。”',
    tone: 'dialogue',
  },
  {
    id: 'shot_14',
    actIndex: 2,
    startSec: 61.9,
    endSec: 66.1,
    text: '销户单上，「抄表员：陈默」四个字，早已用钢笔填妥。',
    tone: 'urgent',
  },
  {
    id: 'shot_15',
    actIndex: 2,
    startSec: 67.2,
    endSec: 70.9,
    speaker: '何所长',
    text: '“照着夹板上写的做，别自己拿主意。”',
    tone: 'dialogue',
  },
  {
    id: 'shot_16',
    actIndex: 2,
    startSec: 72.1,
    endSec: 75.7,
    text: '身后的单元铁栅门重重合拢，铜锁咔哒一声扣死。',
    tone: 'urgent',
  },

  // Act 4 · 暗室落座 (76.0 - 102.0s, shots 17-22, 100% 1st-person POV -> TapeDeskOverlay handoff)
  {
    id: 'shot_17',
    actIndex: 3,
    startSec: 76.5,
    endSec: 81.0,
    text: '穿过潮湿的地下长廊，尽头便是封存夜间影像的暗室。',
    tone: 'narration',
  },
  {
    id: 'shot_18',
    actIndex: 3,
    startSec: 82.0,
    endSec: 85.6,
    text: '推开封存暗室的门，黑暗里只剩旧电视机一点红灯。',
    tone: 'narration',
  },
  {
    id: 'shot_19',
    actIndex: 3,
    startSec: 86.8,
    endSec: 89.8,
    text: '放下档案箱，拉开桌前木椅。',
    tone: 'narration',
  },
  // Shots 20 & 21 (90.5 - 98.0s): pure Foley silence while sitting down & clicking desk lamp ON at 96.20s!
  {
    id: 'shot_22',
    actIndex: 3,
    startSec: 98.3,
    endSec: 101.6,
    text: '天亮之前，只签正常的表，只认看见的账。',
    tone: 'narration',
  },
];

export const DEFAULT_OPENING_CINEMA_TIMELINE: OpeningCinemaTimeline = {
  durationSec: OPENING_CINEMA_DEFAULT_DURATION_SEC,
  acts: OPENING_CINEMA_ACTS,
  subtitles: OPENING_CINEMA_SUBTITLES,
};

export function loadOpeningCinemaSeen(storage?: Pick<Storage, 'getItem'>): boolean {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) return false;
    const raw = store.getItem(OPENING_CINEMA_SEEN_KEY);
    return raw === '1' || raw === 'seen' || raw === 'done';
  } catch {
    return false;
  }
}

export function saveOpeningCinemaSeen(storage?: Pick<Storage, 'setItem'>): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    store?.setItem(OPENING_CINEMA_SEEN_KEY, '1');
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

export function clearOpeningCinemaSeen(storage?: Pick<Storage, 'removeItem'>): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    store?.removeItem(OPENING_CINEMA_SEEN_KEY);
  } catch {
    // Ignore storage restrictions
  }
}

/**
 * Determines whether launch should immediately enter `'intro'` (1999 Opening Cinema)
 * right after `TitleBootLoader` finishes, bypassing `MinimalTitleScreen`.
 *
 * Rules:
 * - Public GitHub Pages download-only mode NEVER auto-plays opening cinema.
 * - `?intro=1` explicitly forces opening cinema playback (debug / verification).
 * - `?autostart=1`, `?desk=1`, `?prologue=1`, or `?title=1` explicitly suppress auto-play.
 * - Otherwise auto-plays strictly on first launch (`!openingSeenBefore`).
 */
export function shouldAutoPlayOpeningCinema(input: OpeningAutoPlayDecisionInput): boolean {
  if (input.webDownloadOnly) {
    return false;
  }
  const normalized = input.search.startsWith('?') ? input.search.slice(1) : input.search;
  const params = new URLSearchParams(normalized);

  if (params.get('intro') === '1') {
    return true;
  }
  if (
    params.get('autostart') === '1' ||
    params.get('desk') === '1' ||
    params.get('prologue') === '1' ||
    params.get('title') === '1'
  ) {
    return false;
  }
  return !input.openingSeenBefore;
}

/** Maps `gameSettings.masterVolume` and mute state cleanly into HTMLMediaElement `[0, 1]` volume. */
export function computeCinemaVideoVolume(masterVolume: number, muted: boolean): number {
  if (muted) return 0;
  if (!Number.isFinite(masterVolume) || masterVolume <= 0) return 0;
  if (masterVolume >= 1) return 1;
  return Number(masterVolume.toFixed(4));
}

/**
 * Evaluates current 4-act chapter marker, synced subtitle cue, skip lock, and progress
 * for a given `video.currentTime` (seconds).
 */
export function evaluateOpeningCinemaPlayback(
  currentSec: number,
  durationSec: number = OPENING_CINEMA_DEFAULT_DURATION_SEC,
  timeline: OpeningCinemaTimeline = DEFAULT_OPENING_CINEMA_TIMELINE
): OpeningCinemaPlaybackSnapshot {
  const safeDuration =
    Number.isFinite(durationSec) && durationSec > 1
      ? durationSec
      : Math.max(1, timeline.durationSec);
  const safeCurrent = Number.isFinite(currentSec) ? Math.max(0, currentSec) : 0;
  const clampedSec = Math.min(safeCurrent, safeDuration);
  const progress = Math.max(0, Math.min(1, clampedSec / safeDuration));
  const finished = safeCurrent >= safeDuration - 0.04;

  // Map playback time proportionally if actual encoded video duration differs slightly from nominal timeline
  const timelineDuration = Math.max(1, timeline.durationSec);
  const timelineSec =
    Math.abs(safeDuration - timelineDuration) > 0.5
      ? (clampedSec / safeDuration) * timelineDuration
      : clampedSec;

  const acts = timeline.acts.length > 0 ? timeline.acts : OPENING_CINEMA_ACTS;
  let activeAct = acts[acts.length - 1];
  for (let i = 0; i < acts.length; i++) {
    if (timelineSec < acts[i].endSec || i === acts.length - 1) {
      activeAct = acts[i];
      break;
    }
  }

  let activeSubtitle: OpeningCinemaSubtitleCue | null = null;
  for (let i = 0; i < timeline.subtitles.length; i++) {
    const cue = timeline.subtitles[i];
    if (timelineSec >= cue.startSec && timelineSec <= cue.endSec) {
      activeSubtitle = cue;
      break;
    }
  }

  return {
    currentSec: clampedSec,
    durationSec: safeDuration,
    progress,
    act: activeAct,
    actIndex: activeAct.index,
    actStep: activeAct.index + 1,
    totalActs: acts.length,
    subtitle: activeSubtitle,
    canSkip: safeCurrent >= OPENING_CINEMA_SKIP_UNLOCK_SEC,
    finished,
  };
}

interface RawStoryboardVoiceLine {
  speaker?: unknown;
  startSec?: unknown;
  endSec?: unknown;
  text?: unknown;
}

interface RawStoryboardShot {
  shotId?: unknown;
  actIndex?: unknown;
  startSec?: unknown;
  endSec?: unknown;
  subtitle?: unknown;
  subtitleStartSec?: unknown;
  subtitleEndSec?: unknown;
  voiceLine?: unknown;
}

interface RawStoryboardAct {
  actIndex?: unknown;
  id?: unknown;
  chapterTitle?: unknown;
  dateCode?: unknown;
  accentTone?: unknown;
  startSec?: unknown;
  endSec?: unknown;
}

/**
 * Pure parser for `art-source/opening_cinema/storyboard.json` so subtitle cues & act windows
 * can be validated or synchronized directly from the director's master storyboard.
 */
export function parseStoryboardTimeline(raw: unknown): OpeningCinemaTimeline | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const shots = Array.isArray(record.shots) ? (record.shots as RawStoryboardShot[]) : null;
  if (!shots || shots.length === 0) return null;

  const subtitles: OpeningCinemaSubtitleCue[] = [];
  const actBounds: Array<{ start: number; end: number }> = [
    { start: Number.POSITIVE_INFINITY, end: 0 },
    { start: Number.POSITIVE_INFINITY, end: 0 },
    { start: Number.POSITIVE_INFINITY, end: 0 },
    { start: Number.POSITIVE_INFINITY, end: 0 },
  ];
  let maxEndSec = 0;

  for (let i = 0; i < shots.length; i++) {
    const shot = shots[i];
    const startSec =
      typeof shot.startSec === 'number' && Number.isFinite(shot.startSec) ? shot.startSec : null;
    const endSec =
      typeof shot.endSec === 'number' && Number.isFinite(shot.endSec) ? shot.endSec : null;
    if (startSec === null || endSec === null || endSec <= startSec) continue;

    const rawAct =
      typeof shot.actIndex === 'number' && Number.isFinite(shot.actIndex)
        ? Math.max(0, Math.min(3, Math.round(shot.actIndex)))
        : 0;
    actBounds[rawAct].start = Math.min(actBounds[rawAct].start, startSec);
    actBounds[rawAct].end = Math.max(actBounds[rawAct].end, endSec);
    maxEndSec = Math.max(maxEndSec, endSec);

    const subStart =
      typeof shot.subtitleStartSec === 'number' && Number.isFinite(shot.subtitleStartSec)
        ? shot.subtitleStartSec
        : startSec;
    const subEnd =
      typeof shot.subtitleEndSec === 'number' && Number.isFinite(shot.subtitleEndSec)
        ? shot.subtitleEndSec
        : endSec;
    const text = typeof shot.subtitle === 'string' ? shot.subtitle.trim() : '';

    const voiceObj =
      shot.voiceLine && typeof shot.voiceLine === 'object'
        ? (shot.voiceLine as RawStoryboardVoiceLine)
        : null;
    const voiceSpeaker =
      voiceObj && typeof voiceObj.speaker === 'string' && voiceObj.speaker.trim()
        ? voiceObj.speaker.trim()
        : undefined;
    const isDialogue = Boolean(shot.voiceLine);

    if (text.length > 0 && subEnd > subStart) {
      const id =
        typeof shot.shotId === 'string' && shot.shotId.trim()
          ? shot.shotId.trim()
          : `shot_${String(i + 1).padStart(2, '0')}`;
      subtitles.push({
        id,
        actIndex: rawAct,
        startSec: subStart,
        endSec: subEnd,
        speaker: voiceSpeaker,
        text,
        tone: isDialogue ? 'dialogue' : 'narration',
      });
    }
  }

  if (maxEndSec <= 0 || subtitles.length === 0) return null;

  const rawActs = Array.isArray(record.acts) ? (record.acts as RawStoryboardAct[]) : null;
  const acts: OpeningCinemaAct[] = OPENING_CINEMA_ACTS.map((base, idx) => {
    const rawAct = rawActs?.find((a) => a.actIndex === idx);
    const bound = actBounds[idx];
    const hasBound = Number.isFinite(bound.start) && bound.end > bound.start;
    const accent =
      rawAct?.accentTone === 'amber' ||
      rawAct?.accentTone === 'crimson' ||
      rawAct?.accentTone === 'phosphor'
        ? rawAct.accentTone
        : base.accentTone;
    return {
      index: idx,
      id: typeof rawAct?.id === 'string' && rawAct.id.trim() ? rawAct.id.trim() : base.id,
      title:
        typeof rawAct?.chapterTitle === 'string' && rawAct.chapterTitle.trim()
          ? rawAct.chapterTitle.trim()
          : base.title,
      dateCode:
        typeof rawAct?.dateCode === 'string' && rawAct.dateCode.trim()
          ? rawAct.dateCode.trim()
          : base.dateCode,
      accentTone: accent,
      startSec:
        typeof rawAct?.startSec === 'number' && Number.isFinite(rawAct.startSec)
          ? rawAct.startSec
          : hasBound
            ? bound.start
            : base.startSec,
      endSec:
        typeof rawAct?.endSec === 'number' && Number.isFinite(rawAct.endSec)
          ? rawAct.endSec
          : hasBound
            ? bound.end
            : base.endSec,
    };
  });

  const videoSpec =
    record.videoSpec && typeof record.videoSpec === 'object'
      ? (record.videoSpec as Record<string, unknown>)
      : null;
  const specDuration =
    typeof videoSpec?.totalDurationSec === 'number' &&
    Number.isFinite(videoSpec.totalDurationSec) &&
    videoSpec.totalDurationSec > 0
      ? videoSpec.totalDurationSec
      : null;
  const rootDuration =
    typeof record.totalDurationSec === 'number' &&
    Number.isFinite(record.totalDurationSec) &&
    record.totalDurationSec > 0
      ? record.totalDurationSec
      : null;

  return {
    durationSec: specDuration ?? rootDuration ?? maxEndSec,
    acts,
    subtitles,
  };
}
