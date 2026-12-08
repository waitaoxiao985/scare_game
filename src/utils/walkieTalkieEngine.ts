/**
 * 所长对讲机引擎（Walkie-Talkie Engine）
 * ------------------------------------------------------------------
 * 把「幕后」那层剧情放进核心玩法循环里：何所长整夜在对讲机上催你签字，
 * 说到不该他知道的地方，就会说漏嘴。纯函数状态机，不依赖 React / DOM，
 * 方便在 node:test 下直接验证。
 *
 *  - queueWalkieBeat：把一段台词排进队列（同一段每夜只播一次）
 *  - stepWalkie：按固定步长推进，产出离散事件（开始说话 / 弹出选项 / 收线）
 *  - chooseWalkieReply：玩家按 1/2/3 回应；不应声则按「沉默」记
 *
 * 逐字显示交给 HUD 组件本地计时，这里只给出每句的打字与停留时长。
 */

export type WalkieStance = 'probe' | 'comply' | 'defy' | 'silent';

export type WalkieBeatId =
  | 'start'
  | 'first_meter'
  | 'first_flag'
  | 'blackout_ok'
  | 'master_flag'
  | 'note_1'
  | 'note_2'
  | 'note_3'
  | 'note_4'
  | 'note_5'
  | 'note_6'
  | 'floor_2'
  | 'floor_3'
  | 'floor_4'
  | 'floor_5'
  | 'floor_6'
  | 'floor_7';

export interface WalkieChoice {
  key: '1' | '2' | '3';
  /** 玩家说出口的那句话（显示在选项上） */
  label: string;
  /** 何所长对这句话的回应 */
  response: string;
  stance: Exclude<WalkieStance, 'silent'>;
}

export interface WalkieBeat {
  id: WalkieBeatId;
  /** 何所长的话，逐句播出 */
  lines: readonly string[];
  /** 可按键回应时出现；不填则只播不问 */
  choices?: readonly WalkieChoice[];
  /** 玩家一直不应声时何所长的回应；不填则直接收线 */
  silenceResponse?: string;
  /** 此前顶嘴多于顺从时，改用这组台词 */
  defiantLines?: readonly string[];
  /** 开口前先响一声门后的咳嗽（呼应守则第五条） */
  coughBefore?: boolean;
}

export const WALKIE_CONFIG = {
  /** 逐字显示速度（秒 / 字） */
  charTypeSec: 0.07,
  /** 单句打字时间上限，长句不会让人干等 */
  maxTypeSec: 2.2,
  /** 打完之后的停留：基础秒数 + 每字加成 */
  holdBaseSec: 2.0,
  holdPerCharSec: 0.05,
  /** 选项出现后留给玩家按键的时间 */
  replyWindowSec: 7,
  /** 两段通话之间的空拍 */
  gapSec: 1.6,
  /** 字幕单句上限（超出在窄屏会折三行） */
  maxLineChars: 48,
} as const;

const choice = (
  key: '1' | '2' | '3',
  label: string,
  response: string,
  stance: Exclude<WalkieStance, 'silent'>
): WalkieChoice => ({ key, label, response, stance });

/**
 * 何所长的台本。语气是供电所领导的口径：先热络，再压人，
 * 每一层都比上一层多说一句不该说的。老周最后一页会提前告诉玩家：
 * 「他怎么说你都别签。」
 */
export const WALKIE_SCRIPT: Readonly<Record<WalkieBeatId, WalkieBeat>> = {
  start: {
    id: 'start',
    lines: ['小陈？能听见吧。何所长。', '抄完七层，在销户单上签字，天亮前下来。别的，不用你管。'],
    choices: [
      choice('1', '老周到底怎么失踪的？', '老周的事所里在处理。你把表抄完就行。', 'probe'),
      choice('2', '收到。', '嗯。机灵点。', 'comply'),
    ],
    silenceResponse: '……小陈？信号不好？算了。',
  },
  first_meter: {
    id: 'first_meter',
    lines: ['一块了。表都慢转吧？慢转就签，别盯着铝盘看个没完。老周教你的那些，别全信。'],
  },
  first_flag: {
    id: 'first_flag',
    lines: ['你标记了什么？', '谁让你按 Q 的？划掉。'],
    choices: [
      choice('1', '铝盘疯转，读数 0404.4。', '那是表计自检。我在这行干了三十年。划掉。', 'probe'),
      choice('2', '知道了，我划掉。', '这就对了。', 'comply'),
    ],
    silenceResponse: '听见没有？划掉。',
  },
  blackout_ok: {
    id: 'blackout_ok',
    lines: ['走了就好。三楼的表记完就上。'],
  },
  master_flag: {
    id: 'master_flag',
    lines: [
      '你标记了？',
      '小陈，你听我说。把笔放下，把夹板放下，空手下来，咱们什么都好商量。',
    ],
  },
  note_1: {
    id: 'note_1',
    lines: ['你进值班室干什么？', '老周桌子上的东西，看可以，别往心里去。他那人，写东西夸张。'],
  },
  note_2: {
    id: 'note_2',
    lines: ['蓝字？……那孩子的事所里不清楚。你少打听。'],
  },
  note_3: {
    id: 'note_3',
    lines: ['方桌上的纸别碰。三〇三家的东西，看了要长记性。'],
  },
  note_4: {
    id: 'note_4',
    lines: ['你手里那页纸是老周瞎写的。火调结论局里盖了章的。你算老几。'],
    choices: [
      choice('1', '结论说火是她的收音机引起的。', '……结论是结论。你抄你的表。', 'defy'),
      choice('2', '好，我不看了。', '乖。', 'comply'),
    ],
    silenceResponse: '听见没有？',
  },
  note_5: {
    id: 'note_5',
    lines: ['老太婆的收音机吵了十几年，整栋楼都烦她。你少往她身上想。'],
  },
  note_6: {
    id: 'note_6',
    coughBefore: true,
    lines: ['……小陈？说话。'],
    choices: [
      choice('1', '老周在六楼。', '……你看见他了？', 'probe'),
      choice('2', '销户单上的名字，是你填的。', '我填的。你是所里的人，你的名字本来就该在所里的单子上。', 'defy'),
    ],
    silenceResponse: '小陈。你师傅当年，也是这么不听话。',
  },
  floor_2: {
    id: 'floor_2',
    lines: ['二楼。二〇三是豆腐坊的，表有点毛毛躁躁，正常的。该签签。'],
  },
  floor_3: {
    id: 'floor_3',
    lines: ['三楼断电是拆迁办拉的闸。找红灯那户，敲三下，听见咳嗽就走。', '别开门。'],
    choices: [
      choice('1', '门里咳的是谁？', '是风。老楼漏风。', 'probe'),
      choice('2', '收到。', '嗯。', 'comply'),
    ],
  },
  floor_4: {
    id: 'floor_4',
    lines: ['小陈……听见吗……四楼……签完就上……'],
  },
  floor_5: {
    id: 'floor_5',
    lines: ['五楼那些白布是搬迁办留下的，别碰。', '也别数纸钱。'],
  },
  floor_6: {
    id: 'floor_6',
    lines: ['……小陈……六楼了……签了……就下来……'],
  },
  floor_7: {
    id: 'floor_7',
    lines: [
      '七楼。总配电室。总表读数 0404.0，照着填上，签字，下来。',
      '你转正的报告我签好了，就压在我桌上。',
    ],
    choices: [
      choice('1', '那块表在倒转。', '倒转也是数。填。', 'probe'),
      choice('2', '好。', '好孩子。', 'comply'),
    ],
    silenceResponse: '别让我等。',
    defiantLines: [
      '七楼了。你这脾气，跟你师傅一个样。',
      '总表读数 0404.0，填上，签字，下来。别让我等。',
    ],
  },
};

export type WalkiePhase = 'idle' | 'speaking' | 'awaiting' | 'responding';

export interface WalkieQueueItem {
  beatId: WalkieBeatId;
  delaySec: number;
}

export interface WalkieState {
  phase: WalkiePhase;
  queue: WalkieQueueItem[];
  beat: WalkieBeat | null;
  /** 当前实际播出的台词（可能取自 defiantLines） */
  lines: readonly string[];
  lineIndex: number;
  lineElapsedSec: number;
  replyLeftSec: number;
  response: string | null;
  responseElapsedSec: number;
  gapLeftSec: number;
  playedBeatIds: WalkieBeatId[];
  stanceCounts: Record<WalkieStance, number>;
}

export function createInitialWalkieState(): WalkieState {
  return {
    phase: 'idle',
    queue: [],
    beat: null,
    lines: [],
    lineIndex: 0,
    lineElapsedSec: 0,
    replyLeftSec: 0,
    response: null,
    responseElapsedSec: 0,
    gapLeftSec: 0,
    playedBeatIds: [],
    stanceCounts: { probe: 0, comply: 0, defy: 0, silent: 0 },
  };
}

export function computeWalkieTextLength(text: string): number {
  return Array.from(text).length;
}

/** 打字阶段时长（秒） */
export function computeWalkieTypeSec(text: string): number {
  return Math.min(WALKIE_CONFIG.maxTypeSec, computeWalkieTextLength(text) * WALKIE_CONFIG.charTypeSec);
}

/** 整句在屏时长（秒）= 打字 + 停留 */
export function computeWalkieLineDurationSec(text: string): number {
  const len = computeWalkieTextLength(text);
  return computeWalkieTypeSec(text) + WALKIE_CONFIG.holdBaseSec + len * WALKIE_CONFIG.holdPerCharSec;
}

/** 顶嘴（追问 + 顶撞）是否多于顺从 */
export function isWalkieDefiant(state: WalkieState): boolean {
  const { probe, defy, comply } = state.stanceCounts;
  return probe + defy > comply;
}

/**
 * 排进队列。同一段每夜只播一次：已播过、正在播、或已在队列里都直接忽略。
 * delaySec 为入队后的等待（躲柜 / 禁忌期间不计）。
 */
export function queueWalkieBeat(state: WalkieState, beatId: WalkieBeatId, delaySec = 0): WalkieState {
  if (!(beatId in WALKIE_SCRIPT)) return state;
  if (state.playedBeatIds.includes(beatId)) return state;
  if (state.beat?.id === beatId) return state;
  if (state.queue.some((q) => q.beatId === beatId)) return state;
  return {
    ...state,
    queue: [...state.queue, { beatId, delaySec: Math.max(0, delaySec) }],
  };
}

export type WalkieEvent =
  | { type: 'line_start'; beatId: WalkieBeatId; lineIndex: number; text: string }
  | { type: 'response_start'; beatId: WalkieBeatId; text: string; stance: WalkieStance }
  | { type: 'choices_open'; beatId: WalkieBeatId }
  | { type: 'choices_close'; beatId: WalkieBeatId; stance: WalkieStance }
  | { type: 'beat_end'; beatId: WalkieBeatId };

export interface WalkieStepContext {
  /** false = 正在躲柜 / 犯禁忌 / 惊吓演出中：整段通话原地冻结 */
  canAir: boolean;
}

/** HUD 需要的全部显示信息；只在离散事件发生时才重新生成 */
export interface WalkieView {
  text: string;
  /** 是否正在逐字打出（回应与等待期直接整句显示） */
  animate: boolean;
  typeSec: number;
  /** 是否为对玩家回应的答复 */
  isResponse: boolean;
  choices: readonly { key: string; label: string }[] | null;
}

export interface WalkieStepResult {
  state: WalkieState;
  events: WalkieEvent[];
  /** 仅当 events 非空时给出新的显示状态；null 表示对讲机已收线 */
  view: WalkieView | null;
}

export function getActiveWalkieChoices(state: WalkieState): readonly WalkieChoice[] | null {
  const choices = state.beat?.choices;
  if (!choices || choices.length === 0) return null;
  const onLastLine = state.lineIndex >= state.lines.length - 1;
  if (state.phase === 'awaiting') return choices;
  if (state.phase === 'speaking' && onLastLine) return choices;
  return null;
}

export function getWalkieView(state: WalkieState): WalkieView | null {
  if (state.phase === 'idle' || !state.beat) return null;
  const choices = getActiveWalkieChoices(state);
  const choiceViews = choices ? choices.map((c) => ({ key: c.key, label: c.label })) : null;

  if (state.phase === 'responding') {
    const text = state.response ?? '';
    return {
      text,
      animate: true,
      typeSec: computeWalkieTypeSec(text),
      isResponse: true,
      choices: null,
    };
  }

  const text = state.lines[state.lineIndex] ?? '';
  return {
    text,
    animate: state.phase === 'speaking',
    typeSec: computeWalkieTypeSec(text),
    isResponse: false,
    choices: choiceViews,
  };
}

function beginBeat(state: WalkieState, beat: WalkieBeat): WalkieState {
  const lines =
    beat.defiantLines && beat.defiantLines.length > 0 && isWalkieDefiant(state)
      ? beat.defiantLines
      : beat.lines;
  return {
    ...state,
    phase: 'speaking',
    beat,
    lines,
    lineIndex: 0,
    lineElapsedSec: 0,
    playedBeatIds: [...state.playedBeatIds, beat.id],
  };
}

function endBeat(state: WalkieState): WalkieState {
  return {
    ...state,
    phase: 'idle',
    beat: null,
    lines: [],
    lineIndex: 0,
    lineElapsedSec: 0,
    replyLeftSec: 0,
    response: null,
    responseElapsedSec: 0,
    gapLeftSec: WALKIE_CONFIG.gapSec,
  };
}

export function stepWalkie(state: WalkieState, dtSec: number, ctx: WalkieStepContext): WalkieStepResult {
  const noop: WalkieStepResult = { state, events: [], view: null };
  if (!ctx.canAir) return noop;

  const dt = Math.max(0, Math.min(0.5, dtSec));
  const events: WalkieEvent[] = [];
  let s: WalkieState = state;

  // 队列里的延迟与两段之间的空拍同步倒计时
  if (s.queue.length > 0) {
    s = { ...s, queue: s.queue.map((q) => ({ ...q, delaySec: Math.max(0, q.delaySec - dt) })) };
  }

  if (s.phase === 'idle') {
    if (s.gapLeftSec > 0) {
      s = { ...s, gapLeftSec: Math.max(0, s.gapLeftSec - dt) };
      if (s.gapLeftSec > 0) return { state: s, events: [], view: null };
    }
    const next = s.queue.find((q) => q.delaySec <= 0);
    if (!next) return { state: s, events: [], view: null };

    const beat = WALKIE_SCRIPT[next.beatId];
    s = beginBeat({ ...s, queue: s.queue.filter((q) => q !== next) }, beat);
    events.push({ type: 'line_start', beatId: beat.id, lineIndex: 0, text: s.lines[0] });
    if (getActiveWalkieChoices(s)) events.push({ type: 'choices_open', beatId: beat.id });
    return { state: s, events, view: getWalkieView(s) };
  }

  if (s.phase === 'speaking') {
    const beat = s.beat as WalkieBeat;
    const text = s.lines[s.lineIndex] ?? '';
    const duration = computeWalkieLineDurationSec(text);
    const nextElapsed = s.lineElapsedSec + dt;
    if (nextElapsed < duration) {
      return { state: { ...s, lineElapsedSec: nextElapsed }, events: [], view: null };
    }

    if (s.lineIndex + 1 < s.lines.length) {
      s = { ...s, lineIndex: s.lineIndex + 1, lineElapsedSec: 0 };
      events.push({ type: 'line_start', beatId: beat.id, lineIndex: s.lineIndex, text: s.lines[s.lineIndex] });
      if (getActiveWalkieChoices(s)) events.push({ type: 'choices_open', beatId: beat.id });
      return { state: s, events, view: getWalkieView(s) };
    }

    // 最后一句说完：有选项就等玩家，没选项就收线
    if (beat.choices && beat.choices.length > 0) {
      s = { ...s, phase: 'awaiting', replyLeftSec: WALKIE_CONFIG.replyWindowSec };
      return { state: s, events, view: getWalkieView(s) };
    }
    s = endBeat(s);
    events.push({ type: 'beat_end', beatId: beat.id });
    return { state: s, events, view: null };
  }

  if (s.phase === 'awaiting') {
    const beat = s.beat as WalkieBeat;
    const left = s.replyLeftSec - dt;
    if (left > 0) {
      return { state: { ...s, replyLeftSec: left }, events: [], view: null };
    }

    // 玩家没应声
    events.push({ type: 'choices_close', beatId: beat.id, stance: 'silent' });
    const stanceCounts = { ...s.stanceCounts, silent: s.stanceCounts.silent + 1 };
    if (beat.silenceResponse) {
      s = {
        ...s,
        phase: 'responding',
        response: beat.silenceResponse,
        responseElapsedSec: 0,
        replyLeftSec: 0,
        stanceCounts,
      };
      events.push({ type: 'response_start', beatId: beat.id, text: beat.silenceResponse, stance: 'silent' });
      return { state: s, events, view: getWalkieView(s) };
    }
    s = endBeat({ ...s, stanceCounts });
    events.push({ type: 'beat_end', beatId: beat.id });
    return { state: s, events, view: null };
  }

  // responding：何所长对玩家回应的答复
  const beat = s.beat as WalkieBeat;
  const response = s.response ?? '';
  const duration = computeWalkieLineDurationSec(response);
  const nextElapsed = s.responseElapsedSec + dt;
  if (nextElapsed < duration) {
    return { state: { ...s, responseElapsedSec: nextElapsed }, events: [], view: null };
  }
  s = endBeat(s);
  events.push({ type: 'beat_end', beatId: beat.id });
  return { state: s, events, view: null };
}

/**
 * 将键盘事件解析为对讲机回复键 `'1' | '2' | '3'`。
 * 优先识别物理键码（`Digit1–3` / `Numpad1–3`），确保按住 Shift 奔跑（`e.key` 变为 `!/@/#`）
 * 或中文输入法状态下也能稳定按 1/2/3 回复对讲机。
 */
export function resolveWalkieReplyKey(event: {
  key: string;
  code?: string;
}): '1' | '2' | '3' | null {
  if (event.code === 'Digit1' || event.code === 'Numpad1') return '1';
  if (event.code === 'Digit2' || event.code === 'Numpad2') return '2';
  if (event.code === 'Digit3' || event.code === 'Numpad3') return '3';
  if (event.key === '1' || event.key === '2' || event.key === '3') return event.key;
  return null;
}

/** 玩家按 1/2/3 回应。选项未弹出或按键不匹配时什么都不做。 */
export function chooseWalkieReply(state: WalkieState, key: string): WalkieStepResult {
  const choices = getActiveWalkieChoices(state);
  if (!choices || !state.beat) return { state, events: [], view: null };
  const picked = choices.find((c) => c.key === key);
  if (!picked) return { state, events: [], view: null };

  const beat = state.beat;
  const events: WalkieEvent[] = [
    { type: 'choices_close', beatId: beat.id, stance: picked.stance },
    { type: 'response_start', beatId: beat.id, text: picked.response, stance: picked.stance },
  ];
  const s: WalkieState = {
    ...state,
    phase: 'responding',
    response: picked.response,
    responseElapsedSec: 0,
    replyLeftSec: 0,
    stanceCounts: { ...state.stanceCounts, [picked.stance]: state.stanceCounts[picked.stance] + 1 },
  };
  return { state: s, events, view: getWalkieView(s) };
}
