// Bundler-resolved archival key art keeps the intro working on GitHub Pages sub-paths.
const introCorridorCover = new URL(
  '../assets/images/cover_corridor_404_1795850100305.jpg',
  import.meta.url
).href;
const introMeterBoxCover = new URL(
  '../assets/images/cover_meter_box_1795850104481.jpg',
  import.meta.url
).href;
const introStairwellCover = new URL(
  '../assets/images/cover_poster_stairwell_1795850104296.jpg',
  import.meta.url
).href;

export interface BootMilestone {
  threshold: number;
  label: string;
}

export const CRT_BOOT_MILESTONES: readonly BootMilestone[] = [
  { threshold: 0, label: '城南供电所夜间终端启动中' },
  { threshold: 26, label: '正在校准幸福里四号楼影像底片' },
  { threshold: 58, label: '正在校验一九九九年十一月销户台账' },
  { threshold: 84, label: '铁壳手电与楼道声控照明自检通过' },
  { threshold: 100, label: '终端就绪 · 准许进入主界面' },
];

export const CRT_BOOT_MIN_DURATION_MS = 1450;

export interface BootProgressSnapshot {
  percent: number;
  label: string;
  complete: boolean;
}

/**
 * Combines real asset readiness [0..1] with a smooth minimum readable CRT self-check cadence
 * so the 1999 green-phosphor boot bar progresses cleanly from 0% to 100% without stalling.
 */
export function evaluateBootProgress(
  assetReadyRatio: number,
  elapsedMs: number,
  minDurationMs: number = CRT_BOOT_MIN_DURATION_MS
): BootProgressSnapshot {
  const safeAsset = Number.isFinite(assetReadyRatio)
    ? Math.max(0, Math.min(1, assetReadyRatio))
    : 0;
  const safeElapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const timeRatio = Math.min(1, safeElapsed / Math.max(1, minDurationMs));

  // Ease-out curve paced by whichever is slower: visual readability cadence or real asset readiness
  const easedTime = 1 - Math.pow(1 - timeRatio, 1.85);
  const combined = safeAsset >= 1 ? easedTime : Math.min(easedTime, 0.25 + safeAsset * 0.72);
  const percent = Math.max(0, Math.min(100, Math.round(combined * 100)));

  let label = CRT_BOOT_MILESTONES[0].label;
  for (let i = 0; i < CRT_BOOT_MILESTONES.length; i++) {
    if (percent >= CRT_BOOT_MILESTONES[i].threshold) {
      label = CRT_BOOT_MILESTONES[i].label;
    }
  }

  return {
    percent,
    label,
    complete: safeAsset >= 1 && timeRatio >= 1,
  };
}

export type IntroAudioCue = 'gate_lock' | 'paper_flip' | 'distant_hum' | 'flashlight_click';

export interface IntroStoryAct {
  id: string;
  index: number;
  startMs: number;
  endMs: number;
  dateCode: string;
  chapterTitle: string;
  lines: readonly string[];
  accentTone: 'amber' | 'crimson' | 'phosphor';
  imageUrl: string;
  cue: IntroAudioCue;
}

export const INTRO_TOTAL_DURATION_MS = 10500;

/**
 * 10.5-second 4-act 1999 narrative opening sequence.
 * 封楼（中元节的火与写歪的结论）→ 失联（老周进楼，夹板自己回来了）
 * → 顶班（何所长递来一张已经填好你名字的销户单）→ 午夜巡楼（铁律）。
 * 第二幕必须提到「老周」（单测断言），四幕总长不可变。
 */
export const INTRO_STORY_ACTS: readonly IntroStoryAct[] = [
  {
    id: 'act-sealed',
    index: 0,
    startMs: 0,
    endMs: 2650,
    dateCode: '一九九九年 · 中元节后',
    chapterTitle: '封楼',
    lines: [
      '中元节夜里，城南幸福里四号楼起了火。四〇四独居的林老太，没能出来。',
      '火调说是线路老化。楼封了。可每到午夜，四〇四门前的电表还在走字。',
    ],
    accentTone: 'amber',
    imageUrl: introCorridorCover,
    cue: 'distant_hum',
  },
  {
    id: 'act-missing',
    index: 1,
    startMs: 2650,
    endMs: 5500,
    dateCode: '三日前 · 11 月 24 日 00:05',
    chapterTitle: '失联',
    lines: [
      '带你入行的老周独自进楼核表，再没出来。第三天清晨，他的夹板出现在供电所台阶上。',
      '夹板回来了。他撕下来的那几页，一页都没回来。',
    ],
    accentTone: 'crimson',
    imageUrl: introMeterBoxCover,
    cue: 'paper_flip',
  },
  {
    id: 'act-tonight',
    index: 2,
    startMs: 5500,
    endMs: 8300,
    dateCode: '1999-11-27 · 00:05',
    chapterTitle: '顶班',
    lines: [
      '何所长塞给你夹板和一张销户单——抄表员一栏，已经用钢笔填好了你的名字。',
      '身后的单元铁栅门，咔哒一声反锁了。',
    ],
    accentTone: 'crimson',
    imageUrl: introStairwellCover,
    cue: 'gate_lock',
  },
  {
    id: 'act-rule',
    index: 3,
    startMs: 8300,
    endMs: INTRO_TOTAL_DURATION_MS,
    dateCode: '供南字第 044 号 · 铁律',
    chapterTitle: '午夜巡楼',
    lines: [
      '「照着木夹板上写的做，别自己拿主意。」',
      '点亮铁壳手电。天亮之前，只签正常的表，只认看见的账。',
    ],
    accentTone: 'phosphor',
    imageUrl: introCorridorCover,
    cue: 'flashlight_click',
  },
];

export interface IntroTimelineSnapshot {
  act: IntroStoryAct;
  actIndex: number;
  actProgress: number;
  actOpacity: number;
  totalProgress: number;
  finished: boolean;
}

/** One reader-paced page of the opening story (the overlay no longer auto-plays). */
export interface IntroStepSnapshot {
  /** 0-based page index. */
  index: number;
  total: number;
  act: IntroStoryAct;
  isLast: boolean;
  /** 0 on the first page → 1 on the last page (drives the footer hairline). */
  progress: number;
}

/**
 * Resolves the reader-paced page state for the opening story.
 * Every page is one act; the sequence only advances when the player asks for it.
 */
export function createIntroStep(
  index: number,
  acts: readonly IntroStoryAct[] = INTRO_STORY_ACTS
): IntroStepSnapshot {
  const total = Math.max(1, acts.length);
  const safeIndex = Math.max(
    0,
    Math.min(total - 1, Math.round(Number.isFinite(index) ? index : 0))
  );
  return {
    index: safeIndex,
    total,
    act: acts[safeIndex] ?? acts[0],
    isLast: safeIndex === total - 1,
    progress: total <= 1 ? 1 : safeIndex / (total - 1),
  };
}

/** Next page index, clamped to the final page (callers finish when `isLast`). */
export function advanceIntroStep(
  index: number,
  acts: readonly IntroStoryAct[] = INTRO_STORY_ACTS
): number {
  const total = Math.max(1, acts.length);
  // A missing / negative index means "no page is showing yet" — restart at the first page
  // rather than skipping it.
  if (!Number.isFinite(index) || index < 0) return 0;
  return Math.min(total - 1, Math.round(index) + 1);
}

/** One bold-typography briefing slide played before entering 6F Prologue (老周 · 失联之夜). */
export interface PrologueIntroAct {
  id: string;
  index: number;
  stamp: string;
  headline: string;
  subline: string;
  detail: string;
  accentTone: 'amber' | 'crimson';
  imageUrl: string;
  cue: IntroAudioCue;
}

/**
 * 2-act ultra-concise prologue background briefing:
 * Act 1（坐标与身份）→ Act 2（今晚目标与铁律）.
 */
export const PROLOGUE_INTRO_ACTS: readonly PrologueIntroAct[] = [
  {
    id: 'prologue-identity',
    index: 0,
    stamp: '序章 · 1999.11.24 深夜',
    headline: '幸福里 4 号楼 · 6F',
    subline: '你是城南供电所老抄表员——老周',
    detail: '即将拆迁的停电旧楼，今晚替班夜巡。',
    accentTone: 'amber',
    imageUrl: introCorridorCover,
    cue: 'paper_flip',
  },
  {
    id: 'prologue-objective',
    index: 1,
    stamp: '今晚任务 · 6F 抄表',
    headline: '查清六楼电表 · 摸进 404 室',
    subline: '正常表签字，异常表绝不落笔',
    detail: '若听见走廊有动静，立刻躲进衣柜。',
    accentTone: 'crimson',
    imageUrl: introMeterBoxCover,
    cue: 'flashlight_click',
  },
];

/** Reader-paced page snapshot for the 2-act prologue background briefing. */
export interface PrologueIntroStepSnapshot {
  index: number;
  total: number;
  act: PrologueIntroAct;
  isLast: boolean;
  progress: number;
}

/** Resolves the clamped page state for the 2-act prologue briefing. */
export function createPrologueIntroStep(
  index: number,
  acts: readonly PrologueIntroAct[] = PROLOGUE_INTRO_ACTS
): PrologueIntroStepSnapshot {
  const total = Math.max(1, acts.length);
  const safeIndex = Math.max(
    0,
    Math.min(total - 1, Math.round(Number.isFinite(index) ? index : 0))
  );
  return {
    index: safeIndex,
    total,
    act: acts[safeIndex] ?? acts[0],
    isLast: safeIndex === total - 1,
    progress: total <= 1 ? 1 : safeIndex / (total - 1),
  };
}

/** Advances the prologue briefing by one page, clamped to the final page. */
export function advancePrologueIntroStep(
  index: number,
  acts: readonly PrologueIntroAct[] = PROLOGUE_INTRO_ACTS
): number {
  const total = Math.max(1, acts.length);
  if (!Number.isFinite(index) || index < 0) return 0;
  return Math.min(total - 1, Math.round(index) + 1);
}

/**
 * Evaluates the current narrative act, cross-fade opacity, and overall progress [0..1]
 * for the original 10.5-second timed cut of the opening story.
 *
 * The playable overlay is now reader-paced (see {@link createIntroStep}); this helper is
 * kept because it documents the authored pacing and the act metadata (`startMs`/`endMs`)
 * that the story bible is written against.
 */
export function evaluateIntroTimeline(
  elapsedMs: number,
  acts: readonly IntroStoryAct[] = INTRO_STORY_ACTS,
  totalDurationMs: number = INTRO_TOTAL_DURATION_MS
): IntroTimelineSnapshot {
  const safeMs = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const clampedMs = Math.min(safeMs, totalDurationMs);
  const totalProgress = Math.min(1, clampedMs / Math.max(1, totalDurationMs));
  const finished = safeMs >= totalDurationMs;

  let activeAct = acts[acts.length - 1];
  for (let i = 0; i < acts.length; i++) {
    if (clampedMs < acts[i].endMs || i === acts.length - 1) {
      activeAct = acts[i];
      break;
    }
  }

  const actLen = Math.max(1, activeAct.endMs - activeAct.startMs);
  const actElapsed = Math.max(0, clampedMs - activeAct.startMs);
  const actProgress = Math.min(1, actElapsed / actLen);

  // Smooth fade-in (first 380ms) and fade-out (last 340ms) per act
  const fadeIn = Math.min(1, actElapsed / 380);
  const remaining = Math.max(0, activeAct.endMs - clampedMs);
  const fadeOut = Math.min(1, remaining / 340);
  const actOpacity = Math.max(0, Math.min(1, Math.min(fadeIn, fadeOut)));

  return {
    act: activeAct,
    actIndex: activeAct.index,
    actProgress,
    actOpacity,
    totalProgress,
    finished,
  };
}
