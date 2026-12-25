/**
 * 联机模式外部状态中心（Multiplayer Client Store）
 * ------------------------------------------------------------------
 * 100% 零 React / 零 Three.js / 零 node:* 依赖，参照 src/utils/gameStore.ts
 * 的量化订阅 + 按键变更同步 document.body.dataset 模式。
 *
 * 严格只写入联机专属只读探针键：
 *   mpState / mpRole / mpPlayers / mpCameraMode / mpThreatTier / mpActiveRule
 * 绝不修改或删除任何既有单机 dataset 键名。
 */

import type {
  MpActiveRule,
  MpAiGhostSnapshot,
  MpChatMessage,
  MpEventMessage,
  MpLlmDirective,
  MpMatchResult,
  MpPhase,
  MpPhenomenonEvent,
  MpPlayerSnapshot,
  MpRole,
  MpSealNodeSnapshot,
  MpSnapshotMessage,
  MpSoundRipple,
  MpThreatSummary,
  MpWelcomeMessage,
  MpWorldObjectSnapshot,
  S2CMessage,
  VoiceClipMeta,
} from './protocol.ts';

export type MpConnectionState =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'closed'
  | 'error';

export type MpCameraMode = 'fp_intro' | 'fp_active' | 'ascending' | 'topdown';

export type MpEqualityFn<T> = (a: T, b: T) => boolean;

export type MpDatasetTarget = Record<string, string | undefined>;

export interface MpClientState {
  // ===== 连接与房间 =====
  connectionState: MpConnectionState;
  wsUrl: string;
  roomCode: string;
  isHost: boolean;
  lanIps: string[];
  llmModel: string | null;
  latencyMs: number | null;
  reconnectAttempt: number;
  lastError: string | null;

  // ===== 阶段与相机 =====
  phase: MpPhase;
  phaseRemainingSec: number;
  cameraMode: MpCameraMode;
  tick: number;
  serverTime: number;

  // ===== 地图与怨气缩放 =====
  mapSize: number;
  mapHalfSize: number;
  ringCount: number;
  threat: MpThreatSummary | null;

  // ===== 自身状态 =====
  selfId: string | null;
  selfName: string;
  selfState: MpPlayerSnapshot | null;
  flashlightOn: boolean;
  pointerLocked: boolean;
  nearbyInteractLabel: string | null;

  // ===== AOI 实体快照 =====
  players: MpPlayerSnapshot[];
  aiGhosts: MpAiGhostSnapshot[];
  sealNodes: MpSealNodeSnapshot[];
  worldObjects: MpWorldObjectSnapshot[];
  phenomena: MpPhenomenonEvent[];
  ripples: MpSoundRipple[];

  // ===== 全局人数与进度 =====
  totalPlayers: number;
  humanAliveCount: number;
  ghostCount: number;
  sealedCount: number;
  sealTargetCount: number;

  // ===== 动态怪谈规则 / 鬼脑指令 / 盗声库 =====
  activeRule: MpActiveRule | null;
  llmDirective: MpLlmDirective | null;
  voiceClips: VoiceClipMeta[];
  chatMessages: MpChatMessage[];

  // ===== 转生 / 局终 =====
  reincarnationOpen: boolean;
  matchResult: MpMatchResult | null;

  // ===== 局内短时飘字提示 =====
  toastNotice: {
    id: number;
    text: string;
    tone: 'info' | 'skill' | 'warn';
    expiresAt: number;
  } | null;

  // ===== 麦克风 =====
  micActive: boolean;
  isSpeaking: boolean;
  /** 按 0.02 步长量化，消除高频微抖 */
  micLevel: number;
}

export const MP_MAX_CHAT_MESSAGES = 120;
export const MP_MAX_VOICE_CLIPS = 48;

export function quantizeMicLevel(value: number): number {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  return Number((Math.round(clamped * 50) / 50).toFixed(2));
}

export function quantizeTenths(value: number): number {
  const safe = Number.isFinite(value) ? value : 0;
  return Math.round(safe * 10) / 10;
}

export function createInitialMpClientState(
  overrides: Partial<MpClientState> = {},
): MpClientState {
  return {
    connectionState: 'idle',
    wsUrl: 'ws://localhost:4040',
    roomCode: '',
    isHost: false,
    lanIps: [],
    llmModel: null,
    latencyMs: null,
    reconnectAttempt: 0,
    lastError: null,

    phase: 'lobby',
    phaseRemainingSec: 0,
    cameraMode: 'fp_intro',
    tick: 0,
    serverTime: 0,

    mapSize: 80,
    mapHalfSize: 40,
    ringCount: 1,
    threat: null,

    selfId: null,
    selfName: '',
    selfState: null,
    flashlightOn: true,
    pointerLocked: false,
    nearbyInteractLabel: null,

    players: [],
    aiGhosts: [],
    sealNodes: [],
    worldObjects: [],
    phenomena: [],
    ripples: [],

    totalPlayers: 0,
    humanAliveCount: 0,
    ghostCount: 0,
    sealedCount: 0,
    sealTargetCount: 4,

    activeRule: null,
    llmDirective: null,
    voiceClips: [],
    chatMessages: [],

    reincarnationOpen: false,
    matchResult: null,
    toastNotice: null,

    micActive: false,
    isSpeaking: false,
    micLevel: 0,

    ...overrides,
  };
}

export type MpClientStatePatch =
  | Partial<MpClientState>
  | ((state: MpClientState) => Partial<MpClientState>);

export interface MpClientStore {
  getState(): MpClientState;
  getSnapshot(): MpClientState;
  setState(patch: MpClientStatePatch): void;
  subscribe(listener: () => void): () => void;
  subscribeSelector<T>(
    selector: (state: MpClientState) => T,
    listener: () => void,
    isEqual?: MpEqualityFn<T>,
  ): () => void;
  applyWelcome(msg: MpWelcomeMessage): void;
  applySnapshot(msg: MpSnapshotMessage): void;
  applyEvent(msg: MpEventMessage): void;
  applyActiveRule(rule: MpActiveRule | null): void;
  applyLlmDirective(directive: MpLlmDirective): void;
  upsertVoiceClip(clip: VoiceClipMeta): void;
  appendChat(msg: MpChatMessage): void;
  applyMatchResult(result: MpMatchResult): void;
  applyServerMessage(msg: S2CMessage): void;
  setReincarnationOpen(open: boolean): void;
  showToast(text: string, tone?: 'info' | 'skill' | 'warn', durationMs?: number): void;
  clearToast(id?: number): void;
  resetMatchState(): void;
  resetAll(): void;
}

function isEmptyPatch(patch: Partial<MpClientState>): boolean {
  for (const _k in patch) return false;
  return true;
}

function patchChangesState(
  prev: MpClientState,
  patch: Partial<MpClientState>,
): boolean {
  for (const key in patch) {
    const k = key as keyof MpClientState;
    if (!Object.is(prev[k], patch[k])) return true;
  }
  return false;
}

function mergeVoiceClips(
  existing: VoiceClipMeta[],
  incoming: VoiceClipMeta[],
): VoiceClipMeta[] {
  const byId = new Map<string, VoiceClipMeta>();
  for (const clip of existing) byId.set(clip.id, clip);
  for (const clip of incoming) byId.set(clip.id, clip);
  const merged = Array.from(byId.values());
  merged.sort((a, b) => b.createdAt - a.createdAt);
  if (merged.length > MP_MAX_VOICE_CLIPS) {
    return merged.slice(0, MP_MAX_VOICE_CLIPS);
  }
  return merged;
}

function mapEventToChatMessage(msg: MpEventMessage): MpChatMessage {
  const isSpoof = Boolean(msg.spoofed || msg.channel === 'spoof');
  return {
    id: `evt-${msg.ts}-${msg.eventKind}-${msg.actorId ?? 'sys'}-${Math.random().toString(36).slice(2, 6)}`,
    senderId: msg.actorId ?? 'system',
    senderName:
      msg.senderName ??
      (isSpoof ? '未知来电' : msg.eventKind === 'chat' ? '巡楼人' : '系统'),
    text: msg.text,
    channel: isSpoof ? 'spoof' : (msg.channel ?? 'system'),
    spoofed: isSpoof,
    targetPlayerId: msg.targetId,
    createdAt: msg.ts,
  };
}

export function createMpClientStore(
  initial: Partial<MpClientState> = {},
): MpClientStore {
  let state = createInitialMpClientState(initial);
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const listener of Array.from(listeners)) listener();
  };

  const setState = (patch: MpClientStatePatch) => {
    const raw = typeof patch === 'function' ? patch(state) : patch;
    if (isEmptyPatch(raw)) return;
    const resolved: Partial<MpClientState> =
      raw.micLevel !== undefined
        ? { ...raw, micLevel: quantizeMicLevel(raw.micLevel) }
        : raw;
    if (!patchChangesState(state, resolved)) return;
    state = { ...state, ...resolved };
    notify();
  };

  const appendChat = (msg: MpChatMessage) => {
    const next = [...state.chatMessages, msg];
    const trimmed =
      next.length > MP_MAX_CHAT_MESSAGES
        ? next.slice(next.length - MP_MAX_CHAT_MESSAGES)
        : next;
    setState({ chatMessages: trimmed });
  };

  const upsertVoiceClip = (clip: VoiceClipMeta) => {
    setState({ voiceClips: mergeVoiceClips(state.voiceClips, [clip]) });
  };

  const applyWelcome = (msg: MpWelcomeMessage) => {
    const selfPlayer =
      msg.players.find((p) => p.id === msg.playerId) ?? null;
    const nextPhase = msg.phase;
    const cameraMode: MpCameraMode =
      nextPhase === 'intro_ascend'
        ? 'fp_intro'
        : nextPhase === 'playing'
          ? 'fp_active'
          : 'fp_intro';
    setState({
      connectionState: 'connected',
      lastError: null,
      reconnectAttempt: 0,
      selfId: msg.playerId,
      selfName: selfPlayer?.name ?? state.selfName,
      selfState: selfPlayer,
      roomCode: msg.roomCode,
      isHost: msg.isHost,
      phase: nextPhase,
      phaseRemainingSec: msg.phaseRemainingSec,
      cameraMode,
      mapSize: msg.mapSize,
      mapHalfSize: msg.mapHalfSize,
      ringCount: msg.ringCount,
      lanIps: msg.lanIps ? [...msg.lanIps] : state.lanIps,
      serverTime: msg.serverTime,
      players: msg.players,
      threat: msg.threat,
      totalPlayers: msg.threat.playerCount,
      humanAliveCount: msg.threat.humanAliveCount,
      ghostCount: msg.threat.ghostCount,
      sealedCount: msg.threat.sealCompletedCount,
      sealTargetCount: msg.threat.sealTargetCount,
      voiceClips: msg.clips ? mergeVoiceClips([], msg.clips) : state.voiceClips,
      llmModel: msg.llmModel ?? state.llmModel,
      activeRule: msg.activeRule !== undefined ? msg.activeRule : state.activeRule,
      reincarnationOpen: Boolean(selfPlayer?.awaitingReincarnation),
      matchResult: nextPhase === 'ended' ? state.matchResult : null,
    });
  };

  const applySnapshot = (msg: MpSnapshotMessage) => {
    const selfPlayer =
      msg.selfState ??
      (state.selfId ? msg.players.find((p) => p.id === state.selfId) ?? null : null);
    const awaiting = Boolean(selfPlayer?.awaitingReincarnation);
    const prevAwaiting = Boolean(state.selfState?.awaitingReincarnation);
    let nextReincarnationOpen = state.reincarnationOpen;
    if (awaiting && !prevAwaiting) {
      nextReincarnationOpen = true;
    } else if (!awaiting) {
      nextReincarnationOpen = false;
    }

    const nextCameraMode: MpCameraMode =
      msg.phase === 'intro_ascend'
        ? 'fp_intro'
        : msg.phase === 'playing'
          ? state.cameraMode === 'fp_active' ||
            state.cameraMode === 'topdown' ||
            state.cameraMode === 'ascending'
            ? state.cameraMode
            : 'fp_active'
          : state.cameraMode;

    setState({
      tick: msg.tick,
      serverTime: msg.serverTime,
      phase: msg.phase,
      phaseRemainingSec: msg.phaseRemainingSec,
      cameraMode: msg.phase === 'playing' ? 'fp_active' : nextCameraMode,
      mapSize: msg.mapSize,
      mapHalfSize: msg.mapHalfSize,
      ringCount: msg.ringCount,
      threat: msg.threat,
      selfState: selfPlayer,
      flashlightOn: selfPlayer ? selfPlayer.flashlightOn : state.flashlightOn,
      players: msg.players,
      aiGhosts: msg.aiGhosts,
      sealNodes: msg.sealNodes,
      worldObjects: msg.worldObjects,
      phenomena: msg.phenomena,
      ripples: msg.ripples,
      activeRule: msg.activeRule,
      llmDirective: msg.llmDirective,
      voiceClips: msg.voiceClips
        ? mergeVoiceClips(state.voiceClips, msg.voiceClips)
        : state.voiceClips,
      totalPlayers: msg.totalPlayers,
      humanAliveCount: msg.humanAliveCount,
      ghostCount: msg.ghostCount,
      sealedCount: msg.sealedCount,
      sealTargetCount: msg.sealTargetCount,
      reincarnationOpen: nextReincarnationOpen,
    });
  };

  const applyEvent = (msg: MpEventMessage) => {
    appendChat(mapEventToChatMessage(msg));
    if (
      msg.eventKind === 'skill' ||
      msg.eventKind === 'seal_complete' ||
      msg.eventKind === 'phone_clue' ||
      msg.eventKind === 'whisper_deception' ||
      msg.eventKind === 'infected'
    ) {
      const tone =
        msg.eventKind === 'whisper_deception' || msg.eventKind === 'infected'
          ? 'warn'
          : 'skill';
      showToast(msg.text, tone, 2500);
    }
  };

  const applyActiveRule = (rule: MpActiveRule | null) => {
    setState({ activeRule: rule });
  };

  const applyLlmDirective = (directive: MpLlmDirective) => {
    setState({ llmDirective: directive });
  };

  const applyMatchResult = (result: MpMatchResult) => {
    setState({
      phase: 'ended',
      matchResult: result,
      reincarnationOpen: false,
      sealedCount: result.sealsCompleted,
      sealTargetCount: result.sealTarget,
    });
  };

  const applyServerMessage = (msg: S2CMessage) => {
    switch (msg.type) {
      case 'welcome':
        applyWelcome(msg);
        break;
      case 'snapshot':
        applySnapshot(msg);
        break;
      case 'event':
        applyEvent(msg);
        break;
      case 'active_rule':
        applyActiveRule(msg.rule);
        break;
      case 'llm_directive':
        applyLlmDirective(msg.directive);
        break;
      case 'voice_clip_ready':
        upsertVoiceClip(msg.clip);
        break;
      case 'match_result':
        applyMatchResult(msg.result);
        break;
      case 'error':
        setState({ lastError: msg.message });
        appendChat({
          id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          senderId: 'system',
          senderName: '异常',
          text: msg.message,
          channel: 'system',
          createdAt: Date.now(),
        });
        break;
      case 'pong': {
        const latency = Math.max(0, Math.round(Date.now() - msg.ts));
        setState({ latencyMs: latency, serverTime: msg.serverTime });
        break;
      }
      case 'voice_relay':
      case 'voice_mimic_play':
        // 由 mpWsClient 分发给 SpatialVoiceClient 播放真实 3D 音频
        break;
    }
  };

  const setReincarnationOpen = (open: boolean) => {
    setState({ reincarnationOpen: open });
  };

  let toastSeq = 0;
  const showToast = (
    text: string,
    tone: 'info' | 'skill' | 'warn' = 'info',
    durationMs = 2500,
  ) => {
    toastSeq += 1;
    setState({
      toastNotice: {
        id: toastSeq,
        text,
        tone,
        expiresAt: Date.now() + durationMs,
      },
    });
  };

  const clearToast = (id?: number) => {
    if (!state.toastNotice) return;
    if (id !== undefined && state.toastNotice.id !== id) return;
    setState({ toastNotice: null });
  };

  const resetMatchState = () => {
    setState({
      phase: 'lobby',
      phaseRemainingSec: 0,
      cameraMode: 'fp_intro',
      tick: 0,
      aiGhosts: [],
      sealNodes: [],
      worldObjects: [],
      phenomena: [],
      ripples: [],
      activeRule: null,
      llmDirective: null,
      reincarnationOpen: false,
      matchResult: null,
      toastNotice: null,
      pointerLocked: false,
      nearbyInteractLabel: null,
      sealedCount: 0,
    });
  };

  const resetAll = () => {
    state = createInitialMpClientState({ wsUrl: state.wsUrl });
    notify();
  };

  return {
    getState: () => state,
    getSnapshot: () => state,
    setState,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    subscribeSelector(selector, listener, isEqual = Object.is) {
      let current = selector(state);
      return this.subscribe(() => {
        const next = selector(state);
        if (isEqual(current, next)) return;
        current = next;
        listener();
      });
    },
    applyWelcome,
    applySnapshot,
    applyEvent,
    applyActiveRule,
    applyLlmDirective,
    upsertVoiceClip,
    appendChat,
    applyMatchResult,
    applyServerMessage,
    setReincarnationOpen,
    showToast,
    clearToast,
    resetMatchState,
    resetAll,
  };
}

// =====================================================================
// 常用比较器与量化 Selectors
// =====================================================================

export function mpShallowEqual<T extends object>(
  a: T,
  b: T,
): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b) return false;
  const aRec = a as Record<string, unknown>;
  const bRec = b as Record<string, unknown>;
  const aKeys = Object.keys(aRec);
  if (aKeys.length !== Object.keys(bRec).length) return false;
  for (const key of aKeys) {
    if (!Object.is(aRec[key], bRec[key])) return false;
  }
  return true;
}

export function mpTupleEqual<T extends readonly unknown[]>(a: T, b: T): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!Object.is(a[i], b[i])) return false;
  }
  return true;
}

export const selectMpPhase = (s: MpClientState): MpPhase => s.phase;
export const selectMpConnectionState = (s: MpClientState): MpConnectionState =>
  s.connectionState;
export const selectMpRole = (s: MpClientState): MpRole | null =>
  s.selfState?.role ?? null;
export const selectMpCameraMode = (s: MpClientState): MpCameraMode =>
  s.cameraMode;
export const selectMpActiveRule = (s: MpClientState): MpActiveRule | null =>
  s.activeRule;
export const selectMpLlmDirective = (s: MpClientState): MpLlmDirective | null =>
  s.llmDirective;
export const selectMpVoiceClips = (s: MpClientState): VoiceClipMeta[] =>
  s.voiceClips;
export const selectMpChatMessages = (s: MpClientState): MpChatMessage[] =>
  s.chatMessages;
export const selectMpMicQuantized = (s: MpClientState): {
  micActive: boolean;
  isSpeaking: boolean;
  micLevel: number;
} => ({
  micActive: s.micActive,
  isSpeaking: s.isSpeaking,
  micLevel: quantizeMicLevel(s.micLevel),
});

export interface MpTopBarSlice {
  humanAliveCount: number;
  ghostCount: number;
  aiGhostCount: number;
  sealedCount: number;
  sealTargetCount: number;
  threatTier: number;
  mapSize: number;
  totalPlayers: number;
  latencyMs: number | null;
}

export const selectMpTopBar = (s: MpClientState): MpTopBarSlice => ({
  humanAliveCount: s.humanAliveCount,
  ghostCount: s.ghostCount,
  aiGhostCount: s.threat?.aiGhostCount ?? 1,
  sealedCount: s.sealedCount,
  sealTargetCount: s.sealTargetCount,
  threatTier: s.threat?.threatTier ?? 1,
  mapSize: s.mapSize,
  totalPlayers: s.totalPlayers || s.players.length,
  latencyMs: s.latencyMs,
});

export interface MpSkillBarSlice {
  role: MpRole | null;
  classId: string | null;
  skillCooldownTenths: number;
  skillMaxCooldownSec: number;
  skillActiveTenths: number;
  flashlightOn: boolean;
  nearbyInteractLabel: string | null;
  awaitingReincarnation: boolean;
  reincarnationOpen: boolean;
  alive: boolean;
}

export const selectMpSkillBar = (s: MpClientState): MpSkillBarSlice => ({
  role: s.selfState?.role ?? null,
  classId: s.selfState?.classId ?? null,
  skillCooldownTenths: quantizeTenths(s.selfState?.skillCooldownSec ?? 0),
  skillMaxCooldownSec: s.selfState?.skillMaxCooldownSec ?? 0,
  skillActiveTenths: quantizeTenths(s.selfState?.skillActiveSec ?? 0),
  flashlightOn: s.selfState?.flashlightOn ?? s.flashlightOn,
  nearbyInteractLabel: s.nearbyInteractLabel,
  awaitingReincarnation: Boolean(s.selfState?.awaitingReincarnation),
  reincarnationOpen: s.reincarnationOpen,
  alive: s.selfState?.alive ?? true,
});

// =====================================================================
// document.body.dataset 只读探针镜像（严格仅 6 个 mp* 键）
// =====================================================================

export const MP_DATASET_KEYS = [
  'mpState',
  'mpRole',
  'mpPlayers',
  'mpCameraMode',
  'mpThreatTier',
  'mpActiveRule',
] as const;

export function collectMpDataset(state: MpClientState): Record<string, string> {
  const mpState =
    state.connectionState === 'connecting' ||
    state.connectionState === 'reconnecting'
      ? state.connectionState
      : state.connectionState === 'idle' || state.connectionState === 'closed'
        ? 'idle'
        : state.phase;

  return {
    mpState,
    mpRole: state.selfState?.role ?? 'none',
    mpPlayers: String(state.totalPlayers || state.players.length),
    mpCameraMode: state.cameraMode,
    mpThreatTier: String(state.threat?.threatTier ?? 1),
    mpActiveRule: state.activeRule ? state.activeRule.ruleText : 'none',
  };
}

export function createMpDatasetMirror(
  getState: () => MpClientState,
  target: MpDatasetTarget,
): { sync: () => void; dispose: () => void } {
  let last: Record<string, string> = {};
  let disposed = false;

  return {
    sync() {
      if (disposed) return;
      const next = collectMpDataset(getState());
      for (const key of MP_DATASET_KEYS) {
        const val = next[key];
        if (last[key] === val) continue;
        if (target[key] !== val) target[key] = val;
      }
      last = next;
    },
    dispose() {
      disposed = true;
      last = {};
    },
  };
}

/** 挂载到浏览器 document.body.dataset（安全忽略 SSR / Node 环境）。 */
export function attachMpDatasetMirror(
  store: MpClientStore,
  target?: MpDatasetTarget,
): () => void {
  const resolved: MpDatasetTarget | undefined =
    target ?? (typeof document !== 'undefined' ? (document.body.dataset as MpDatasetTarget) : undefined);
  if (!resolved) return () => {};
  const mirror = createMpDatasetMirror(() => store.getState(), resolved);
  mirror.sync();
  const unsub = store.subscribe(mirror.sync);
  return () => {
    unsub();
    mirror.dispose();
  };
}

/** 全局联机状态单例（供大厅、3D 沙盘与 HUD 共享）。 */
export const mpClientStore: MpClientStore = createMpClientStore();

// =====================================================================
// Wave 2 大白话辅助纯函数（零 React / 零 Three.js）
// =====================================================================

const RULE_KIND_LABELS: Record<string, string> = {
  NO_FLASHLIGHT: '禁开手电',
  FLASHLIGHT: '禁开手电',
  LIGHT: '禁开手电',
  PHONE_TRAP: '电话陷阱',
  PHONE: '电话陷阱',
  NO_STILL: '禁止久停',
  STILL: '禁止久停',
  MOVE: '禁止久停',
  NO_SPEAK: '禁声禁忌',
  SILENCE: '禁声禁忌',
  GAZE: '忌讳回头',
  LOOK_BACK: '忌讳回头',
  ZONE: '封锁街区',
  CURFEW: '宵禁封区',
  SPLIT: '忌讳独行',
};

/** 将英文 ruleKind 映射为一眼看懂的中文民俗标签。 */
export function formatRuleKindLabel(ruleKind: string | undefined | null): string {
  if (!ruleKind) return '夜签禁忌';
  const upper = ruleKind.trim().toUpperCase();
  if (RULE_KIND_LABELS[upper]) return RULE_KIND_LABELS[upper];
  for (const key of Object.keys(RULE_KIND_LABELS)) {
    if (upper.includes(key)) return RULE_KIND_LABELS[key];
  }
  return '夜签禁忌';
}

/** 过滤 169.254.x.x 链路本地 IP，优先将真实局域网地址排在首位。 */
export function filterShareableLanUrls(urls: readonly string[]): string[] {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of urls) {
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    if (/\/\/169\.254\./.test(trimmed)) continue;
    seen.add(trimmed);
    unique.push(trimmed);
  }
  unique.sort((a, b) => {
    const aLoop = /\/\/(127\.0\.0\.1|localhost)(:|\/|$)/i.test(a) ? 1 : 0;
    const bLoop = /\/\/(127\.0\.0\.1|localhost)(:|\/|$)/i.test(b) ? 1 : 0;
    return aLoop - bLoop;
  });
  return unique;
}

/** 将世界坐标差（+x 东，+z 南）转为 8 方位中文方向。 */
export function computeCompassDirection(dx: number, dz: number): string {
  if (Math.hypot(dx, dz) < 0.8) return '脚下';
  // 东=(1,0), 南=(0,1), 西=(-1,0), 北=(0,-1)
  const angleDeg = (Math.atan2(dx, -dz) * 180) / Math.PI; // 0=北, 90=东, -90=西, ±180=南
  const norm = ((angleDeg % 360) + 360) % 360;
  const dirs = ['正北', '东北', '正东', '东南', '正南', '西南', '正西', '西北'];
  const idx = Math.round(norm / 45) % 8;
  return dirs[idx];
}

export interface NearestSealTarget {
  node: MpSealNodeSnapshot;
  distM: number;
  direction: string;
}

export function findNearestUnsealedNode(
  selfX: number,
  selfZ: number,
  sealNodes: readonly MpSealNodeSnapshot[],
): NearestSealTarget | null {
  let best: MpSealNodeSnapshot | null = null;
  let bestDist = Infinity;
  for (const node of sealNodes) {
    if (node.sealed) continue;
    const d = Math.hypot(node.x - selfX, node.z - selfZ);
    if (d < bestDist) {
      bestDist = d;
      best = node;
    }
  }
  if (!best) return null;
  return {
    node: best,
    distM: Math.round(bestDist),
    direction: computeCompassDirection(best.x - selfX, best.z - selfZ),
  };
}
