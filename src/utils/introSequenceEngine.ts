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
  { threshold: 58, label: '正在校验一九九九年十一月抄表台账' },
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
 * 10.5-second 4-act 1999 narrative opening sequence explaining why Building 4 was sealed,
 * what happened to the missing senior meter reader Lao Zhou, and what is happening tonight.
 */
export const INTRO_STORY_ACTS: readonly IntroStoryAct[] = [
  {
    id: 'act-sealed',
    index: 0,
    startMs: 0,
    endMs: 2650,
    dateCode: '1999年8月 · 中元节后',
    chapterTitle: '封楼旧案',
    lines: [
      '城南幸福里四号楼突遭查封待拆，全楼住户连夜迁空。',
      '可每到午夜零点，无人居住的四〇四室门前，电表铝盘仍在独自走字。',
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
    dateCode: '三日前 · 00:05',
    chapterTitle: '前辈失联',
    lines: [
      '城南供电所老周提着铁壳手电独自进楼核表，此后便再也没有走出来。',
      '单元门厅的水磨石地上，只剩一块沾满灰尘的木夹板，与他临走前仓促涂改的红笔守则。',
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
    chapterTitle: '今夜顶班',
    lines: [
      '今夜轮到你替班核查一楼四处集中电表箱。身后的单元铁栅门悄然反锁。',
      '墨绿墙裙深处传来若有似无的戏曲沙沙声——整栋空楼里，有什么东西正贴着拐角等你。',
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
    chapterTitle: '午夜巡楼开始',
    lines: [
      '「照着木夹板上写的做，别自己拿主意。」',
      '点亮铁壳手电，查清一楼四处电表——记住，切勿直视拐角里的白影。',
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

/**
 * Evaluates the current narrative act, cross-fade opacity, and overall progress [0..1]
 * for the 10.5-second opening story sequence.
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
