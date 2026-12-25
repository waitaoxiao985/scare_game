/**
 * @module tapeDeskEngine
 * Pure TypeScript state machine for the Buckshot-Roulette-style darkroom VHS desk hub.
 *
 * Zero DOM / Zero React / Zero Three.js dependencies so `npm test -- src/utils/tapeDeskEngine.test.ts`
 * executes deterministically in milliseconds under `tsx --test`.
 *
 * Supports three tactile cassette rituals:
 * 1. `start`         — walk into darkroom -> sit down -> click desk lamp on (`entering_room`)
 *                      -> pick target floor tape -> insert into VCR -> CRT PLAY -> zoom into TV
 * 2. `death_retry`   — directly seated at lit desk -> eject jammed tape from red-blinking VCR
 *                      -> rewind & rewrap into its kraft sleeve -> re-pick & insert -> zoom into TV
 * 3. `floor_advance` — directly seated at lit desk -> eject cleared tape from VCR
 *                      -> place onto "已通关" sealed tray -> pick next floor tape & insert -> zoom into TV
 */

export const TAPE_PROLOGUE_FLOOR = 0;
export const TAPE_FLOOR_MIN = 1;
export const TAPE_FLOOR_MAX = 7;

export type TapeDeskMode = 'start' | 'death_retry' | 'floor_advance';

export type TapeDeskStep =
  | 'entering_room'
  | 'eject_old'
  | 'store_old'
  | 'rewrap_failed'
  | 'pick_target'
  | 'animating_eject'
  | 'animating_store'
  | 'animating_rewrap'
  | 'animating_insert'
  | 'zoom_into_tv'
  | 'done';

export type TapeSlotStatus =
  | 'in_vcr_fault'
  | 'in_vcr_played'
  | 'in_vcr_playing'
  | 'ejected_in_hand'
  | 'rewrapping'
  | 'inserting'
  | 'stored_cleared'
  | 'ready_target'
  | 'shelved_upcoming';

export type TapeDeskClickTarget =
  | { kind: 'vcr_slot' }
  | { kind: 'cleared_tray' }
  | { kind: 'kraft_sleeve'; floor: number }
  | { kind: 'tape'; floor: number };

export type VcrLedMode = 'standby' | 'fault_blink' | 'ejecting' | 'rewinding' | 'playing';

export type CrtDisplayMode =
  | 'static_standby'
  | 'fault_jam'
  | 'eject'
  | 'rewind'
  | 'play'
  | 'zoom_enter';

export type TapeDeskSfxCue =
  | 'vcr_eject'
  | 'vcr_wrap_case'
  | 'vcr_rewind_and_wrap'
  | 'vcr_insert'
  | null;

export interface TapeMetadata {
  floor: number;
  code: string;
  labelTitle: string;
  archiveStamp: string;
  accentHex: string;
}

export interface TapeSlotSnapshot {
  floor: number;
  meta: TapeMetadata;
  status: TapeSlotStatus;
  /** True if the tape cassette is currently absent from its desk kraft sleeve. */
  sleeveEmpty: boolean;
  /** True if this slot's cassette or kraft sleeve is the currently active primary click target. */
  highlighted: boolean;
  /** True if this slot is directly clickable right now (primary OR alternate e.g. `01 · 1F` tutorial skip). */
  selectable: boolean;
  /** True if this floor is archived on the cleared tray with a red "已阅封存" stamp. */
  sealed: boolean;
}

export interface CreateTapeDeskStateOptions {
  mode: TapeDeskMode;
  /** Floor the player is about to enter (0 for Prologue Tape-00, or 1..7 for main patrol). */
  activeFloor: number;
  /** Floors already cleared prior to this ritual (in floor_advance, may include the just-cleared floor). */
  clearedFloors?: readonly number[];
  /** Optional override for the tape initially seated in the VCR during `floor_advance`. */
  previousFloor?: number;
  /** Optional short label describing the cause of death in `death_retry` mode. */
  deathLabel?: string;
  /** Optional flag to bypass the `entering_room` walk-in animation in `start` mode. */
  skipRoomIntro?: boolean;
}

export interface TapeDeskState {
  mode: TapeDeskMode;
  step: TapeDeskStep;
  targetFloor: number;
  oldFloor: number | null;
  vcrFloor: number | null;
  inHandFloor: number | null;
  /** Floors already archived on the cleared tray (excludes `oldFloor` until `store_old` finishes). */
  archivedClearedFloors: readonly number[];
  deathLabel: string | null;
  slots: readonly TapeSlotSnapshot[];
  /** True once the vintage desk lamp has clicked on (false during `entering_room` dark walk-in). */
  lampOn: boolean;
  vcrLed: VcrLedMode;
  crtMode: CrtDisplayMode;
  crtTapeFloor: number | null;
  expectedTarget: TapeDeskClickTarget | null;
  /**
   * Optional secondary click targets accepted in the current step alongside `expectedTarget`.
   * When `targetFloor === 0` (`00 · 序章`) is recommended in `start` + `pick_target`,
   * `{ kind: 'tape', floor: 1 }` is also clickable so players can skip the tutorial straight into 1F.
   */
  alternateTargets: readonly TapeDeskClickTarget[];
  promptText: string;
  stepIndex: number;
  totalSteps: number;
  isAnimating: boolean;
  lastSfxCue: TapeDeskSfxCue;
  feedbackHint: string | null;
}

export interface TapeDeskTransitionResult {
  accepted: boolean;
  state: TapeDeskState;
  sfxCue: TapeDeskSfxCue;
  readyFloor: number | null;
}

export const TAPE_DESK_ANIMATION_MS: Readonly<
  Record<
    | 'entering_room'
    | 'animating_eject'
    | 'animating_store'
    | 'animating_rewrap'
    | 'animating_insert'
    | 'zoom_into_tv',
    number
  >
> = {
  entering_room: 2400,
  animating_eject: 840,
  animating_store: 900,
  animating_rewrap: 1180,
  animating_insert: 1040,
  zoom_into_tv: 1140,
};

/** Normalized progress within `entering_room` when the desk lamp clicks ON (2.1s / 2.4s = 0.875). */
export const ENTERING_ROOM_LAMP_ON_RATIO = 0.875;

export const TAPE_CATALOG: readonly TapeMetadata[] = [
  {
    floor: 0,
    code: '00 · 序章',
    labelTitle: '老周 11.24 失联实录',
    archiveStamp: '1999-11-24 00:05',
    accentHex: '#c84b42',
  },
  {
    floor: 1,
    code: '01 · 1F',
    labelTitle: '一字筒子主长廊',
    archiveStamp: '1999-11-27 00:05',
    accentHex: '#c9a66b',
  },
  {
    floor: 2,
    code: '02 · 2F',
    labelTitle: '错落多环老筒子',
    archiveStamp: '1999-11-27 00:48',
    accentHex: '#b49464',
  },
  {
    floor: 3,
    code: '03 · 3F',
    labelTitle: '四合天井围廊',
    archiveStamp: '1999-11-27 01:32',
    accentHex: '#7d988d',
  },
  {
    floor: 4,
    code: '04 · 4F',
    labelTitle: '双环套S形迷宫',
    archiveStamp: '1999-11-27 02:19',
    accentHex: '#b77f59',
  },
  {
    floor: 5,
    code: '05 · 5F',
    labelTitle: '中轴灵堂双翼廊',
    archiveStamp: '1999-11-27 03:11',
    accentHex: '#b85c52',
  },
  {
    floor: 6,
    code: '06 · 6F',
    labelTitle: '8字双环·404室',
    archiveStamp: '1999-11-27 04:04',
    accentHex: '#9d3e37',
  },
  {
    floor: 7,
    code: '07 · 7F',
    labelTitle: '露天屋面与总表',
    archiveStamp: '1999-11-27 05:12',
    accentHex: '#6c8599',
  },
];

export function clampTapeFloor(floor: number): number {
  if (!Number.isFinite(floor)) return TAPE_FLOOR_MIN;
  const rounded = Math.round(floor);
  if (rounded < TAPE_PROLOGUE_FLOOR) return TAPE_PROLOGUE_FLOOR;
  if (rounded > TAPE_FLOOR_MAX) return TAPE_FLOOR_MAX;
  return rounded;
}

export function getTapeMeta(floor: number): TapeMetadata {
  const f = clampTapeFloor(floor);
  return TAPE_CATALOG[f] ?? TAPE_CATALOG[TAPE_FLOOR_MIN];
}

export function formatTapeCode(floor: number): string {
  const f = clampTapeFloor(floor);
  return `TAPE-0${f}`;
}

export function isAnimatingStep(step: TapeDeskStep): boolean {
  return (
    step === 'entering_room' ||
    step === 'animating_eject' ||
    step === 'animating_store' ||
    step === 'animating_rewrap' ||
    step === 'animating_insert' ||
    step === 'zoom_into_tv'
  );
}

function normalizeFloorList(floors: readonly number[] | undefined): number[] {
  if (!floors || floors.length === 0) return [];
  const unique = new Set<number>();
  for (const raw of floors) {
    if (Number.isFinite(raw)) {
      const clamped = clampTapeFloor(raw);
      unique.add(clamped);
    }
  }
  return Array.from(unique).sort((a, b) => a - b);
}

function computeExpectedTarget(
  step: TapeDeskStep,
  targetFloor: number,
  oldFloor: number | null
): TapeDeskClickTarget | null {
  switch (step) {
    case 'eject_old':
      return { kind: 'vcr_slot' };
    case 'store_old':
      return { kind: 'cleared_tray' };
    case 'rewrap_failed':
      return oldFloor !== null ? { kind: 'kraft_sleeve', floor: oldFloor } : null;
    case 'pick_target':
      return { kind: 'tape', floor: targetFloor };
    default:
      return null;
  }
}

function computeAlternateTargets(
  mode: TapeDeskMode,
  step: TapeDeskStep,
  targetFloor: number,
  archivedClearedFloors: readonly number[]
): readonly TapeDeskClickTarget[] {
  if (
    mode === 'start' &&
    step === 'pick_target' &&
    targetFloor === TAPE_PROLOGUE_FLOOR &&
    !archivedClearedFloors.includes(TAPE_FLOOR_MIN)
  ) {
    return [{ kind: 'tape', floor: TAPE_FLOOR_MIN }];
  }
  return [];
}

function computeVcrLed(mode: TapeDeskMode, step: TapeDeskStep): VcrLedMode {
  switch (step) {
    case 'entering_room':
      return 'standby';
    case 'eject_old':
      return mode === 'death_retry' ? 'fault_blink' : 'playing';
    case 'animating_eject':
      return 'ejecting';
    case 'rewrap_failed':
      return 'fault_blink';
    case 'animating_rewrap':
      return 'rewinding';
    case 'store_old':
    case 'animating_store':
    case 'pick_target':
      return 'standby';
    case 'animating_insert':
    case 'zoom_into_tv':
    case 'done':
      return 'playing';
  }
}

function computeCrtMode(mode: TapeDeskMode, step: TapeDeskStep): CrtDisplayMode {
  switch (step) {
    case 'entering_room':
      return 'static_standby';
    case 'eject_old':
      return mode === 'death_retry' ? 'fault_jam' : 'play';
    case 'animating_eject':
      return 'eject';
    case 'rewrap_failed':
    case 'animating_rewrap':
      return 'rewind';
    case 'store_old':
    case 'animating_store':
    case 'pick_target':
      return 'static_standby';
    case 'animating_insert':
      return 'play';
    case 'zoom_into_tv':
    case 'done':
      return 'zoom_enter';
  }
}

function computeStepProgress(mode: TapeDeskMode, step: TapeDeskStep): { stepIndex: number; totalSteps: number } {
  if (mode === 'start') {
    return { stepIndex: 1, totalSteps: 1 };
  }
  switch (step) {
    case 'entering_room':
    case 'eject_old':
    case 'animating_eject':
      return { stepIndex: 1, totalSteps: 3 };
    case 'store_old':
    case 'animating_store':
    case 'rewrap_failed':
    case 'animating_rewrap':
      return { stepIndex: 2, totalSteps: 3 };
    case 'pick_target':
    case 'animating_insert':
    case 'zoom_into_tv':
    case 'done':
      return { stepIndex: 3, totalSteps: 3 };
  }
}

function formatFloorPromptTag(floor: number): string {
  return floor === TAPE_PROLOGUE_FLOOR ? '00 · 序章' : `${floor}F`;
}

function computePromptText(
  mode: TapeDeskMode,
  step: TapeDeskStep,
  targetFloor: number,
  oldFloor: number | null
): string {
  const oldTag = formatFloorPromptTag(oldFloor !== null ? oldFloor : targetFloor);
  const targetTag = formatFloorPromptTag(targetFloor);

  switch (step) {
    case 'entering_room':
      return '步入暗室，落座桌前并点亮台灯……';
    case 'eject_old':
      return mode === 'death_retry'
        ? `点击录像机仓口，拔出卡住的 ${oldTag} 录像带`
        : `点击录像机仓口，拔出 ${oldTag} 录像带`;
    case 'animating_eject':
      return `正在弹出 ${oldTag} 录像带……`;
    case 'rewrap_failed':
      return `点击桌面 ${oldTag} 牛皮纸盒，将磁带倒带并包好放回原处`;
    case 'animating_rewrap':
      return `正在倒带并重新装回 ${oldTag} 牛皮纸盒……`;
    case 'store_old':
      return `点击桌面「已通关」托盘，封存放下 ${oldTag} 录像带`;
    case 'animating_store':
      return `正在封存归档 ${oldTag} 录像带……`;
    case 'pick_target':
      if (targetFloor === TAPE_PROLOGUE_FLOOR) {
        return mode === 'death_retry'
          ? '再次拿起「00 · 老周 11.24 失联实录（新手教程）」重新插入录像机'
          : '拿起「00 · 老周 11.24 失联实录（新手教程）」插入录像机';
      }
      return mode === 'death_retry'
        ? `再次拿起 ${targetTag} 录像带，重新插入录像机`
        : `拿起 ${targetTag} 录像带，插入录像机`;
    case 'animating_insert':
      return `正在将 ${targetTag} 录像带推入录像机……`;
    case 'zoom_into_tv':
      return targetFloor === TAPE_PROLOGUE_FLOOR
        ? `PLAY ▶ ${formatTapeCode(targetFloor)} · 正在切入老周 11.24 失联实录`
        : `PLAY ▶ ${formatTapeCode(targetFloor)} · 正在切入 ${targetTag} 档案画面`;
    case 'done':
      return `正在进入 ${targetTag}……`;
  }
}

function computeWrongTargetHint(
  step: TapeDeskStep,
  targetFloor: number,
  oldFloor: number | null
): string {
  const oldTag = formatFloorPromptTag(oldFloor !== null ? oldFloor : targetFloor);
  switch (step) {
    case 'entering_room':
      return '正在落座并开启台灯……';
    case 'eject_old':
      return `请先点击录像机仓口，拔出 ${oldTag} 录像带`;
    case 'rewrap_failed':
      return `请先点击桌面空的 ${oldTag} 牛皮纸盒，将磁带倒带包好`;
    case 'store_old':
      return `请先点击桌面「已通关」托盘，将 ${oldTag} 录像带封存`;
    case 'pick_target':
      if (targetFloor === TAPE_PROLOGUE_FLOOR) {
        return '请选择亮起的 00 · 序章 录像带（或直接点击 01 · 1F 跳过教程）';
      }
      return `请选择亮起的 ${targetFloor}F 录像带插入录像机`;
    default:
      return '请稍候，录像机正在运行……';
  }
}

function buildSlots(params: {
  mode: TapeDeskMode;
  step: TapeDeskStep;
  targetFloor: number;
  oldFloor: number | null;
  vcrFloor: number | null;
  inHandFloor: number | null;
  archivedClearedFloors: readonly number[];
  expectedTarget: TapeDeskClickTarget | null;
  alternateTargets: readonly TapeDeskClickTarget[];
}): TapeSlotSnapshot[] {
  const archivedSet = new Set(params.archivedClearedFloors);

  return TAPE_CATALOG.map((meta) => {
    const floor = meta.floor;
    let status: TapeSlotStatus;

    if (params.vcrFloor === floor) {
      if (params.step === 'eject_old' && params.mode === 'death_retry') {
        status = 'in_vcr_fault';
      } else if (params.step === 'eject_old' && params.mode === 'floor_advance') {
        status = 'in_vcr_played';
      } else {
        status = 'in_vcr_playing';
      }
    } else if (params.inHandFloor === floor) {
      if (params.step === 'animating_rewrap') {
        status = 'rewrapping';
      } else if (params.step === 'animating_insert') {
        status = 'inserting';
      } else {
        status = 'ejected_in_hand';
      }
    } else if (archivedSet.has(floor)) {
      status = 'stored_cleared';
    } else if (floor === params.targetFloor) {
      status = 'ready_target';
    } else {
      status = 'shelved_upcoming';
    }

    const sleeveEmpty =
      status === 'in_vcr_fault' ||
      status === 'in_vcr_played' ||
      status === 'in_vcr_playing' ||
      status === 'ejected_in_hand' ||
      status === 'rewrapping' ||
      status === 'inserting' ||
      status === 'stored_cleared';

    const highlighted =
      (params.expectedTarget?.kind === 'tape' && params.expectedTarget.floor === floor) ||
      (params.expectedTarget?.kind === 'kraft_sleeve' && params.expectedTarget.floor === floor);

    const isAlternate = params.alternateTargets.some(
      (alt) =>
        (alt.kind === 'tape' && alt.floor === floor) ||
        (alt.kind === 'kraft_sleeve' && alt.floor === floor)
    );

    const sealed = status === 'stored_cleared';

    return {
      floor,
      meta,
      status,
      sleeveEmpty,
      highlighted,
      selectable: highlighted || isAlternate,
      sealed,
    };
  });
}

function materializeState(raw: {
  mode: TapeDeskMode;
  step: TapeDeskStep;
  targetFloor: number;
  oldFloor: number | null;
  vcrFloor: number | null;
  inHandFloor: number | null;
  archivedClearedFloors: readonly number[];
  deathLabel: string | null;
  lastSfxCue: TapeDeskSfxCue;
  feedbackHint: string | null;
}): TapeDeskState {
  const expectedTarget = computeExpectedTarget(raw.step, raw.targetFloor, raw.oldFloor);
  const alternateTargets = computeAlternateTargets(
    raw.mode,
    raw.step,
    raw.targetFloor,
    raw.archivedClearedFloors
  );
  const { stepIndex, totalSteps } = computeStepProgress(raw.mode, raw.step);
  const crtTapeFloor =
    raw.step === 'animating_insert' || raw.step === 'zoom_into_tv' || raw.step === 'done'
      ? raw.targetFloor
      : raw.vcrFloor ?? raw.inHandFloor;

  return {
    mode: raw.mode,
    step: raw.step,
    targetFloor: raw.targetFloor,
    oldFloor: raw.oldFloor,
    vcrFloor: raw.vcrFloor,
    inHandFloor: raw.inHandFloor,
    archivedClearedFloors: raw.archivedClearedFloors,
    deathLabel: raw.deathLabel,
    slots: buildSlots({
      mode: raw.mode,
      step: raw.step,
      targetFloor: raw.targetFloor,
      oldFloor: raw.oldFloor,
      vcrFloor: raw.vcrFloor,
      inHandFloor: raw.inHandFloor,
      archivedClearedFloors: raw.archivedClearedFloors,
      expectedTarget,
      alternateTargets,
    }),
    lampOn: raw.step !== 'entering_room',
    vcrLed: computeVcrLed(raw.mode, raw.step),
    crtMode: computeCrtMode(raw.mode, raw.step),
    crtTapeFloor,
    expectedTarget,
    alternateTargets,
    promptText: computePromptText(raw.mode, raw.step, raw.targetFloor, raw.oldFloor),
    stepIndex,
    totalSteps,
    isAnimating: isAnimatingStep(raw.step),
    lastSfxCue: raw.lastSfxCue,
    feedbackHint: raw.feedbackHint,
  };
}

export function createTapeDeskState(options: CreateTapeDeskStateOptions): TapeDeskState {
  const targetFloor = clampTapeFloor(options.activeFloor);
  const normalizedCleared = normalizeFloorList(options.clearedFloors);
  const deathLabel = options.deathLabel?.trim() ? options.deathLabel.trim() : null;

  if (options.mode === 'start') {
    const archivedClearedFloors = normalizedCleared.filter((f) => f !== targetFloor);
    return materializeState({
      mode: 'start',
      step: options.skipRoomIntro ? 'pick_target' : 'entering_room',
      targetFloor,
      oldFloor: null,
      vcrFloor: null,
      inHandFloor: null,
      archivedClearedFloors,
      deathLabel: null,
      lastSfxCue: null,
      feedbackHint: null,
    });
  }

  if (options.mode === 'death_retry') {
    const archivedClearedFloors = normalizedCleared.filter((f) => f !== targetFloor);
    return materializeState({
      mode: 'death_retry',
      step: 'eject_old',
      targetFloor,
      oldFloor: targetFloor,
      vcrFloor: targetFloor,
      inHandFloor: null,
      archivedClearedFloors,
      deathLabel,
      lastSfxCue: null,
      feedbackHint: null,
    });
  }

  // floor_advance: previous tape sits inside VCR waiting to be ejected & stored on cleared tray
  const fallbackOld =
    targetFloor > TAPE_PROLOGUE_FLOOR ? targetFloor - 1 : TAPE_PROLOGUE_FLOOR;
  const oldFloor =
    options.previousFloor !== undefined ? clampTapeFloor(options.previousFloor) : fallbackOld;
  // Exclude `oldFloor` from already-archived tray until the player places it there in step 2.
  const archivedClearedFloors = normalizedCleared.filter((f) => f !== oldFloor && f !== targetFloor);

  return materializeState({
    mode: 'floor_advance',
    step: 'eject_old',
    targetFloor,
    oldFloor,
    vcrFloor: oldFloor,
    inHandFloor: null,
    archivedClearedFloors,
    deathLabel: null,
    lastSfxCue: null,
    feedbackHint: null,
  });
}

export function isTapeDeskTargetMatch(
  expected: TapeDeskClickTarget | null,
  actual: TapeDeskClickTarget
): boolean {
  if (!expected) return false;
  if (expected.kind !== actual.kind) return false;
  if (expected.kind === 'vcr_slot' || expected.kind === 'cleared_tray') return true;
  if (
    (expected.kind === 'tape' && actual.kind === 'tape') ||
    (expected.kind === 'kraft_sleeve' && actual.kind === 'kraft_sleeve')
  ) {
    return clampTapeFloor(expected.floor) === clampTapeFloor(actual.floor);
  }
  return false;
}

export function isTapeDeskTargetAccepted(
  state: Pick<TapeDeskState, 'expectedTarget' | 'alternateTargets'>,
  actual: TapeDeskClickTarget
): boolean {
  if (isTapeDeskTargetMatch(state.expectedTarget, actual)) return true;
  for (let i = 0; i < state.alternateTargets.length; i++) {
    if (isTapeDeskTargetMatch(state.alternateTargets[i], actual)) return true;
  }
  return false;
}

export function handleTapeDeskClick(
  state: TapeDeskState,
  target: TapeDeskClickTarget
): TapeDeskTransitionResult {
  if (state.isAnimating || state.step === 'done') {
    return {
      accepted: false,
      state,
      sfxCue: null,
      readyFloor: null,
    };
  }

  if (!isTapeDeskTargetAccepted(state, target)) {
    const hint = computeWrongTargetHint(state.step, state.targetFloor, state.oldFloor);
    return {
      accepted: false,
      state: {
        ...state,
        feedbackHint: hint,
      },
      sfxCue: null,
      readyFloor: null,
    };
  }

  switch (state.step) {
    case 'eject_old': {
      const next = materializeState({
        mode: state.mode,
        step: 'animating_eject',
        targetFloor: state.targetFloor,
        oldFloor: state.oldFloor,
        vcrFloor: null,
        inHandFloor: state.oldFloor,
        archivedClearedFloors: state.archivedClearedFloors,
        deathLabel: state.deathLabel,
        lastSfxCue: 'vcr_eject',
        feedbackHint: null,
      });
      return { accepted: true, state: next, sfxCue: 'vcr_eject', readyFloor: null };
    }

    case 'rewrap_failed': {
      const next = materializeState({
        mode: state.mode,
        step: 'animating_rewrap',
        targetFloor: state.targetFloor,
        oldFloor: state.oldFloor,
        vcrFloor: null,
        inHandFloor: state.oldFloor,
        archivedClearedFloors: state.archivedClearedFloors,
        deathLabel: state.deathLabel,
        lastSfxCue: 'vcr_rewind_and_wrap',
        feedbackHint: null,
      });
      return { accepted: true, state: next, sfxCue: 'vcr_rewind_and_wrap', readyFloor: null };
    }

    case 'store_old': {
      const next = materializeState({
        mode: state.mode,
        step: 'animating_store',
        targetFloor: state.targetFloor,
        oldFloor: state.oldFloor,
        vcrFloor: null,
        inHandFloor: state.oldFloor,
        archivedClearedFloors: state.archivedClearedFloors,
        deathLabel: state.deathLabel,
        lastSfxCue: 'vcr_wrap_case',
        feedbackHint: null,
      });
      return { accepted: true, state: next, sfxCue: 'vcr_wrap_case', readyFloor: null };
    }

    case 'pick_target': {
      const chosenFloor = target.kind === 'tape' ? clampTapeFloor(target.floor) : state.targetFloor;
      const next = materializeState({
        mode: state.mode,
        step: 'animating_insert',
        targetFloor: chosenFloor,
        oldFloor: state.oldFloor,
        vcrFloor: null,
        inHandFloor: chosenFloor,
        archivedClearedFloors: state.archivedClearedFloors,
        deathLabel: state.deathLabel,
        lastSfxCue: 'vcr_insert',
        feedbackHint: null,
      });
      return { accepted: true, state: next, sfxCue: 'vcr_insert', readyFloor: null };
    }

    default:
      return { accepted: false, state, sfxCue: null, readyFloor: null };
  }
}

export function advanceTapeDeskAnimation(state: TapeDeskState): TapeDeskTransitionResult {
  switch (state.step) {
    case 'entering_room': {
      const next = materializeState({
        mode: state.mode,
        step: 'pick_target',
        targetFloor: state.targetFloor,
        oldFloor: state.oldFloor,
        vcrFloor: null,
        inHandFloor: null,
        archivedClearedFloors: state.archivedClearedFloors,
        deathLabel: state.deathLabel,
        lastSfxCue: null,
        feedbackHint: null,
      });
      return { accepted: true, state: next, sfxCue: null, readyFloor: null };
    }

    case 'animating_eject': {
      const nextStep: TapeDeskStep =
        state.mode === 'death_retry' ? 'rewrap_failed' : 'store_old';
      const next = materializeState({
        mode: state.mode,
        step: nextStep,
        targetFloor: state.targetFloor,
        oldFloor: state.oldFloor,
        vcrFloor: null,
        inHandFloor: state.oldFloor,
        archivedClearedFloors: state.archivedClearedFloors,
        deathLabel: state.deathLabel,
        lastSfxCue: null,
        feedbackHint: null,
      });
      return { accepted: true, state: next, sfxCue: null, readyFloor: null };
    }

    case 'animating_rewrap': {
      const next = materializeState({
        mode: state.mode,
        step: 'pick_target',
        targetFloor: state.targetFloor,
        oldFloor: state.oldFloor,
        vcrFloor: null,
        inHandFloor: null,
        archivedClearedFloors: state.archivedClearedFloors,
        deathLabel: state.deathLabel,
        lastSfxCue: null,
        feedbackHint: null,
      });
      return { accepted: true, state: next, sfxCue: null, readyFloor: null };
    }

    case 'animating_store': {
      const archived = normalizeFloorList(
        state.oldFloor !== null
          ? [...state.archivedClearedFloors, state.oldFloor]
          : state.archivedClearedFloors
      );
      const next = materializeState({
        mode: state.mode,
        step: 'pick_target',
        targetFloor: state.targetFloor,
        oldFloor: state.oldFloor,
        vcrFloor: null,
        inHandFloor: null,
        archivedClearedFloors: archived,
        deathLabel: state.deathLabel,
        lastSfxCue: null,
        feedbackHint: null,
      });
      return { accepted: true, state: next, sfxCue: null, readyFloor: null };
    }

    case 'animating_insert': {
      const next = materializeState({
        mode: state.mode,
        step: 'zoom_into_tv',
        targetFloor: state.targetFloor,
        oldFloor: state.oldFloor,
        vcrFloor: state.targetFloor,
        inHandFloor: null,
        archivedClearedFloors: state.archivedClearedFloors,
        deathLabel: state.deathLabel,
        lastSfxCue: null,
        feedbackHint: null,
      });
      return { accepted: true, state: next, sfxCue: null, readyFloor: null };
    }

    case 'zoom_into_tv': {
      const next = materializeState({
        mode: state.mode,
        step: 'done',
        targetFloor: state.targetFloor,
        oldFloor: state.oldFloor,
        vcrFloor: state.targetFloor,
        inHandFloor: null,
        archivedClearedFloors: state.archivedClearedFloors,
        deathLabel: state.deathLabel,
        lastSfxCue: null,
        feedbackHint: null,
      });
      return { accepted: true, state: next, sfxCue: null, readyFloor: state.targetFloor };
    }

    default:
      return { accepted: false, state, sfxCue: null, readyFloor: null };
  }
}

/**
 * Convenience helper for keyboard (`Enter` / `Space`) accessibility & automation:
 * clicks whichever interactive target is currently highlighted.
 */
export function triggerPrimaryTapeDeskAction(state: TapeDeskState): TapeDeskTransitionResult {
  if (!state.expectedTarget) {
    return { accepted: false, state, sfxCue: null, readyFloor: null };
  }
  return handleTapeDeskClick(state, state.expectedTarget);
}
