/**
 * 联机模式 WebSocket 客户端（零 React / 零 Three.js / 零 node:* 依赖）
 * ------------------------------------------------------------------
 * 使用浏览器标准 WebSocket 连接权威房主服或无头专服，
 * 支持自动心跳 ping/pong、断线重连提示、消息分发写入 mpClientStore，
 * 以及将 voice_relay / voice_mimic_play 转发给外部 3D 空间语音播放器。
 */

import type {
  C2SMessage,
  HumanClassId,
  LlmApiConfig,
  LlmVerifyResult,
  MpClassId,
  S2CMessage,
} from './protocol.ts';
import {
  mpClientStore,
  type MpClientStore,
} from './mpClientStore.ts';

export type VoiceRelayPacket = Extract<S2CMessage, { type: 'voice_relay' }>;
export type VoiceMimicPacket = Extract<S2CMessage, { type: 'voice_mimic_play' }>;

export interface WsLike {
  readonly readyState: number;
  onopen: ((ev: Event) => void) | null;
  onclose: ((ev: CloseEvent) => void) | null;
  onerror: ((ev: Event) => void) | null;
  onmessage: ((ev: MessageEvent) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export interface MpWsClientOptions {
  heartbeatIntervalMs?: number;
  maxReconnectAttempts?: number;
  reconnectBaseDelayMs?: number;
  createSocket?: (url: string) => WsLike;
}

const WS_CONNECTING = 0;
const WS_OPEN = 1;

export interface MpConnectOptions {
  wsUrl: string;
  name: string;
  password?: string;
  preferredClass?: HumanClassId;
}

export function normalizeWsUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'ws://localhost:4040';
  if (/^wss?:\/\//i.test(trimmed)) return trimmed;
  if (/^https:\/\//i.test(trimmed)) return trimmed.replace(/^https:\/\//i, 'wss://');
  if (/^http:\/\//i.test(trimmed)) return trimmed.replace(/^http:\/\//i, 'ws://');
  return `ws://${trimmed}`;
}

export function wsUrlToHttpOrigin(wsUrl: string): string {
  const normalized = normalizeWsUrl(wsUrl);
  if (normalized.startsWith('wss://')) {
    return normalized.replace(/^wss:\/\//i, 'https://').replace(/\/+$/, '');
  }
  return normalized.replace(/^ws:\/\//i, 'http://').replace(/\/+$/, '');
}

/** 浏览器环境下通过 HTTP POST /verify-llm 校验云端鬼脑连通性。 */
export async function verifyLlmViaHttp(
  wsOrHttpUrl: string,
  config: LlmApiConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<LlmVerifyResult> {
  const origin = wsUrlToHttpOrigin(wsOrHttpUrl);
  try {
    const res = await fetchImpl(`${origin}/verify-llm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    });
    const data = (await res.json()) as Partial<LlmVerifyResult>;
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : 0,
        model: data.model ?? config.model,
        error: data.error ?? `HTTP ${res.status}`,
      };
    }
    return {
      ok: true,
      latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : 0,
      model: data.model ?? config.model,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: 0,
      model: config.model,
      error:
        err instanceof Error
          ? `无法连接本地校验服务（${origin}）：${err.message}`
          : '无法连接本地校验服务',
    };
  }
}

export class MpWsClient {
  private readonly store: MpClientStore;
  private readonly heartbeatIntervalMs: number;
  private readonly maxReconnectAttempts: number;
  private readonly reconnectBaseDelayMs: number;
  private readonly createSocket: (url: string) => WsLike;

  private socket: WsLike | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private manualClose = false;
  private connectOpts: MpConnectOptions | null = null;
  private reconnectAttempts = 0;

  private voiceRelayListeners = new Set<(pkt: VoiceRelayPacket) => void>();
  private voiceMimicListeners = new Set<(pkt: VoiceMimicPacket) => void>();

  constructor(store: MpClientStore = mpClientStore, options: MpWsClientOptions = {}) {
    this.store = store;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? 5000;
    this.maxReconnectAttempts = options.maxReconnectAttempts ?? 5;
    this.reconnectBaseDelayMs = options.reconnectBaseDelayMs ?? 1200;
    this.createSocket = options.createSocket ?? ((url) => new WebSocket(url));
  }

  get isOpen(): boolean {
    return this.socket !== null && this.socket.readyState === WS_OPEN;
  }

  onVoiceRelay(listener: (pkt: VoiceRelayPacket) => void): () => void {
    this.voiceRelayListeners.add(listener);
    return () => {
      this.voiceRelayListeners.delete(listener);
    };
  }

  onVoiceMimicPlay(listener: (pkt: VoiceMimicPacket) => void): () => void {
    this.voiceMimicListeners.add(listener);
    return () => {
      this.voiceMimicListeners.delete(listener);
    };
  }

  connect(opts: MpConnectOptions): void {
    this.manualClose = false;
    this.reconnectAttempts = 0;
    this.clearReconnectTimer();
    this.closeSocketOnly();

    const wsUrl = normalizeWsUrl(opts.wsUrl);
    this.connectOpts = { ...opts, wsUrl };
    this.store.setState({
      wsUrl,
      selfName: opts.name,
      connectionState: 'connecting',
      lastError: null,
      reconnectAttempt: 0,
    });
    this.openSocket(wsUrl);
  }

  disconnect(): void {
    this.manualClose = true;
    this.connectOpts = null;
    this.reconnectAttempts = 0;
    this.clearHeartbeat();
    this.clearReconnectTimer();
    this.closeSocketOnly();
    this.store.setState({
      connectionState: 'closed',
      reconnectAttempt: 0,
    });
  }

  private openSocket(wsUrl: string): void {
    let ws: WsLike;
    try {
      ws = this.createSocket(wsUrl);
    } catch (err) {
      this.store.setState({
        connectionState: 'error',
        lastError: err instanceof Error ? err.message : 'WebSocket 创建失败',
      });
      return;
    }

    this.socket = ws;

    ws.onopen = () => {
      if (this.socket !== ws) return;
      this.reconnectAttempts = 0;
      this.store.setState({
        connectionState: 'connected',
        lastError: null,
        reconnectAttempt: 0,
      });
      this.startHeartbeat();
      if (this.connectOpts) {
        this.join(
          this.connectOpts.name,
          this.connectOpts.password,
          this.connectOpts.preferredClass,
        );
      }
    };

    ws.onmessage = (ev) => {
      if (this.socket !== ws) return;
      if (typeof ev.data !== 'string') return;
      let parsed: S2CMessage;
      try {
        parsed = JSON.parse(ev.data) as S2CMessage;
      } catch {
        return;
      }
      if (!parsed || typeof parsed.type !== 'string') return;
      if (parsed.type === 'voice_relay') {
        for (const fn of Array.from(this.voiceRelayListeners)) fn(parsed);
        return;
      }
      if (parsed.type === 'voice_mimic_play') {
        for (const fn of Array.from(this.voiceMimicListeners)) fn(parsed);
        this.store.appendChat({
          id: `mimic-${Date.now()}-${parsed.clipId}`,
          senderId: parsed.sourceActorId,
          senderName: parsed.ownerName,
          text: parsed.transcript ? `「${parsed.transcript}」` : '（远处传来熟悉的声音）',
          channel: 'spoof',
          spoofed: true,
          createdAt: Date.now(),
        });
        return;
      }
      this.store.applyServerMessage(parsed);
    };

    ws.onerror = () => {
      if (this.socket !== ws) return;
      this.store.setState({
        lastError: '连接异常，正在检查房间状态…',
      });
    };

    ws.onclose = (ev) => {
      if (this.socket !== ws) return;
      this.clearHeartbeat();
      this.socket = null;
      if (this.manualClose || !this.connectOpts) {
        this.store.setState({ connectionState: 'closed' });
        return;
      }
      const reasonText = ev.reason ? `（${ev.reason}）` : '';
      if (this.reconnectAttempts >= this.maxReconnectAttempts) {
        this.store.setState({
          connectionState: 'error',
          lastError: `与房间断开连接且重试失败${reasonText}`,
        });
        return;
      }
      this.reconnectAttempts += 1;
      const attempt = this.reconnectAttempts;
      const delay = Math.min(8000, this.reconnectBaseDelayMs * Math.pow(1.5, attempt - 1));
      this.store.setState({
        connectionState: 'reconnecting',
        reconnectAttempt: attempt,
        lastError: `连接已断开${reasonText}，正在第 ${attempt}/${this.maxReconnectAttempts} 次重连…`,
      });
      this.clearReconnectTimer();
      this.reconnectTimer = setTimeout(() => {
        if (this.manualClose || !this.connectOpts) return;
        this.openSocket(this.connectOpts.wsUrl);
      }, delay);
    };
  }

  private closeSocketOnly(): void {
    const ws = this.socket;
    this.socket = null;
    if (!ws) return;
    ws.onopen = null;
    ws.onclose = null;
    ws.onerror = null;
    ws.onmessage = null;
    if (ws.readyState === WS_CONNECTING || ws.readyState === WS_OPEN) {
      try {
        ws.close(1000, 'client_disconnect');
      } catch {
        // ignore close errors
      }
    }
  }

  private startHeartbeat(): void {
    this.clearHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (!this.isOpen) return;
      this.sendPing();
    }, this.heartbeatIntervalMs);
  }

  private clearHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  send(msg: C2SMessage): boolean {
    if (!this.socket || this.socket.readyState !== WS_OPEN) return false;
    try {
      this.socket.send(JSON.stringify(msg));
      return true;
    } catch {
      return false;
    }
  }

  join(name: string, password?: string, preferredClass?: HumanClassId): boolean {
    return this.send({
      type: 'join',
      name: name.trim() || '无名值班员',
      ...(password ? { password } : {}),
      ...(preferredClass ? { preferredClass } : {}),
    });
  }

  selectClass(classId: MpClassId): boolean {
    return this.send({ type: 'select_class', classId });
  }

  sendInput(input: {
    seq?: number;
    moveX: number;
    moveZ: number;
    aimYaw: number;
    pitch?: number;
    flashlightOn: boolean;
    interacting?: boolean;
    sprint?: boolean;
  }): boolean {
    return this.send({
      type: 'input',
      ...input,
    });
  }

  useSkill(target?: { targetX?: number; targetZ?: number; targetPlayerId?: string }): boolean {
    return this.send({
      type: 'use_skill',
      ...target,
    });
  }

  interact(targetId?: string): boolean {
    return this.send({
      type: 'interact',
      ...(targetId ? { targetId } : {}),
    });
  }

  sendChat(text: string, channel: 'all' | 'ghost' = 'all'): boolean {
    const clean = text.trim();
    if (!clean) return false;
    return this.send({ type: 'chat', text: clean, channel });
  }

  sendVoiceFrame(frame: {
    audioBase64: string;
    mimeType: string;
    level: number;
    speaking: boolean;
  }): boolean {
    return this.send({ type: 'voice_frame', ...frame });
  }

  uploadVoiceClip(clip: {
    audioBase64: string;
    mimeType: string;
    durationMs: number;
    level?: number;
  }): boolean {
    return this.send({ type: 'voice_clip_upload', ...clip });
  }

  ghostPlayClip(
    clipId: string,
    targetPlayerId?: string,
    phoneBoothId?: string,
  ): boolean {
    return this.send({
      type: 'ghost_play_clip',
      clipId,
      ...(targetPlayerId ? { targetPlayerId } : {}),
      ...(phoneBoothId ? { phoneBoothId } : {}),
    });
  }

  startMatch(): boolean {
    return this.send({ type: 'start_match' });
  }

  sendPing(): boolean {
    return this.send({ type: 'ping', ts: Date.now() });
  }
}

export function createMpWsClient(
  store: MpClientStore = mpClientStore,
  options: MpWsClientOptions = {},
): MpWsClient {
  return new MpWsClient(store, options);
}

/** 全局联机 WebSocket 客户端单例。 */
export const mpWsClient: MpWsClient = createMpWsClient(mpClientStore);
