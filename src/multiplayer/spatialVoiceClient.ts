/**
 * 1999 幸福里 · 浏览器端 3D 空间语音与真实盗声切片采集客户端
 *
 * 硬性约束：
 * - 零 React / 零 Three.js / 零 node:* 依赖
 * - 严禁使用任何音频合成或噪声生成 API，仅处理真实麦克风输入、
 *   VoiceVault 真实音频切片与 Web Audio 空间路由节点。
 */

export const VAD_MIN_CLIP_MS = 1500;
export const VAD_MAX_CLIP_MS = 4500;
export const VAD_DEFAULT_THRESHOLD = 0.032;
export const VAD_DEFAULT_SILENCE_MS = 650;
export const SPATIAL_VOICE_MAX_DIST = 28;
export const SPATIAL_VOICE_REF_DIST = 3.5;

export const PREFERRED_AUDIO_MIME_TYPES: readonly string[] = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/ogg',
  'audio/mp4',
];

export interface VadOptions {
  /** RMS 能量触发门限（0..1） */
  threshold?: number;
  /** 尾音静音缓冲时长（ms） */
  trailingSilenceMs?: number;
  /** 最小有效切片时长（ms，默认 1500） */
  minClipMs?: number;
  /** 最大单段切片时长（ms，默认 4500） */
  maxClipMs?: number;
  /** 静音缓冲外允许的最小峰值，避免纯底噪触发 */
  minPeakLevel?: number;
}

export interface VadState {
  speaking: boolean;
  speechDurationMs: number;
  silenceMs: number;
  peakLevel: number;
}

export type VadAction = 'none' | 'start' | 'finalize' | 'discard';

export interface VadStepResult {
  next: VadState;
  action: VadAction;
  /** 仅当 action === 'finalize' 时有值，保证落在 [minClipMs, maxClipMs] */
  finalDurationMs: number;
  finalPeakLevel: number;
}

export interface SpatialFilterParams {
  type: 'lowpass' | 'bandpass' | 'allpass';
  frequency: number;
  q: number;
  echoDelaySec: number;
  echoFeedback: number;
  echoWet: number;
}

export interface VoiceFramePayload {
  base64Audio: string;
  mimeType: string;
  level: number;
  durationMs: number;
}

export interface VoiceClipPayload {
  base64Audio: string;
  mimeType: string;
  durationMs: number;
  peakLevel: number;
}

export interface SpatialVoiceClientOptions {
  /** 实时语音帧回调（发送 voice_frame） */
  onVoiceFrame?: (frame: VoiceFramePayload) => void;
  /** 完整 1.5s-4.5s 语音切片回调（上传 VoiceVault） */
  onVoiceClip?: (clip: VoiceClipPayload) => void;
  /** 麦克风实时电平回调（0..1） */
  onMicLevel?: (level: number, active: boolean) => void;
  /** 错误上报回调 */
  onError?: (err: Error) => void;
  /** 实时帧打包间隔（ms，默认 320） */
  frameIntervalMs?: number;
  /** VAD 参数 */
  vad?: VadOptions;
  /** 初始播放主音量（0..1，默认 0.9） */
  volume?: number;
  /** 是否默认处于自由麦（false 时仅在 setPushToTalk(true) 期间采集发射） */
  voiceActivation?: boolean;
  /** 目标采样率（默认 16000，用于实时帧与 WAV 降级） */
  targetSampleRate?: number;
}

export function createInitialVadState(): VadState {
  return {
    speaking: false,
    speechDurationMs: 0,
    silenceMs: 0,
    peakLevel: 0,
  };
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function clampClipDurationMs(
  durationMs: number,
  minMs = VAD_MIN_CLIP_MS,
  maxMs = VAD_MAX_CLIP_MS,
): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return 0;
  if (durationMs < minMs) return minMs;
  if (durationMs > maxMs) return maxMs;
  return Math.round(durationMs);
}

export function shouldAcceptVadClip(
  durationMs: number,
  peakLevel: number,
  minThreshold = VAD_DEFAULT_THRESHOLD,
  minClipMs = VAD_MIN_CLIP_MS,
  maxClipMs = VAD_MAX_CLIP_MS,
): boolean {
  if (!Number.isFinite(durationMs) || !Number.isFinite(peakLevel)) return false;
  if (durationMs < minClipMs) return false;
  if (durationMs > maxClipMs + 250) return false;
  return peakLevel >= minThreshold;
}

export function stepVadState(
  state: VadState,
  rms: number,
  dtMs: number,
  options: VadOptions = {},
): VadStepResult {
  const threshold = options.threshold ?? VAD_DEFAULT_THRESHOLD;
  const trailingSilenceMs = options.trailingSilenceMs ?? VAD_DEFAULT_SILENCE_MS;
  const minClipMs = options.minClipMs ?? VAD_MIN_CLIP_MS;
  const maxClipMs = options.maxClipMs ?? VAD_MAX_CLIP_MS;
  const minPeakLevel = options.minPeakLevel ?? threshold * 1.1;
  const safeDt = Number.isFinite(dtMs) && dtMs > 0 ? dtMs : 0;
  const safeRms = clamp01(rms);

  if (!state.speaking) {
    if (safeRms >= threshold) {
      return {
        next: {
          speaking: true,
          speechDurationMs: safeDt,
          silenceMs: 0,
          peakLevel: safeRms,
        },
        action: 'start',
        finalDurationMs: 0,
        finalPeakLevel: 0,
      };
    }
    return {
      next: state,
      action: 'none',
      finalDurationMs: 0,
      finalPeakLevel: 0,
    };
  }

  const nextDuration = state.speechDurationMs + safeDt;
  const nextPeak = Math.max(state.peakLevel, safeRms);
  const nextSilence = safeRms >= threshold ? 0 : state.silenceMs + safeDt;

  if (nextDuration >= maxClipMs) {
    const finalPeak = nextPeak;
    const valid = shouldAcceptVadClip(maxClipMs, finalPeak, minPeakLevel, minClipMs, maxClipMs);
    return {
      next: createInitialVadState(),
      action: valid ? 'finalize' : 'discard',
      finalDurationMs: valid ? clampClipDurationMs(nextDuration, minClipMs, maxClipMs) : 0,
      finalPeakLevel: valid ? finalPeak : 0,
    };
  }

  if (nextSilence >= trailingSilenceMs) {
    const effectiveSpeechMs = Math.max(0, nextDuration - Math.max(0, nextSilence - 120));
    const valid =
      effectiveSpeechMs >= minClipMs &&
      shouldAcceptVadClip(effectiveSpeechMs, nextPeak, minPeakLevel, minClipMs, maxClipMs);
    return {
      next: createInitialVadState(),
      action: valid ? 'finalize' : 'discard',
      finalDurationMs: valid ? clampClipDurationMs(effectiveSpeechMs, minClipMs, maxClipMs) : 0,
      finalPeakLevel: valid ? nextPeak : 0,
    };
  }

  return {
    next: {
      speaking: true,
      speechDurationMs: nextDuration,
      silenceMs: nextSilence,
      peakLevel: nextPeak,
    },
    action: 'none',
    finalDurationMs: 0,
    finalPeakLevel: 0,
  };
}

export function computeRmsLevel(samples: ArrayLike<number>): number {
  const len = samples.length;
  if (!len) return 0;
  let sumSq = 0;
  for (let i = 0; i < len; i += 1) {
    const s = samples[i];
    sumSq += s * s;
  }
  const rms = Math.sqrt(sumSq / len);
  return clamp01(rms);
}

/**
 * 计算立体声左右声像（-1 左，+1 右）。
 * 以俯视世界坐标为准：+X 向右，Z 用于防止贴脸时声像突变。
 */
export function computeSpatialPan(
  relX: number,
  relZ: number,
  refDist = SPATIAL_VOICE_REF_DIST,
): number {
  if (!Number.isFinite(relX) || !Number.isFinite(relZ)) return 0;
  const denom = Math.hypot(relX, relZ, Math.max(0.5, refDist));
  if (denom <= 1e-6) return 0;
  const pan = relX / denom;
  if (pan <= -1) return -1;
  if (pan >= 1) return 1;
  return Number(pan.toFixed(4));
}

/**
 * 计算 3D 空间语音距离衰减与隔墙遮挡增益。
 */
export function computeSpatialGain(
  relX: number,
  relZ: number,
  maxDist = SPATIAL_VOICE_MAX_DIST,
  occluded = false,
  baseVolume = 1,
): number {
  const vol = clamp01(baseVolume);
  if (vol <= 0 || !Number.isFinite(relX) || !Number.isFinite(relZ)) return 0;
  const safeMax = Math.max(1, maxDist);
  const dist = Math.hypot(relX, relZ);
  if (dist >= safeMax) return 0;
  const normalized = dist / safeMax;
  // 平滑二次衰减，近处清晰、远处渐隐并在 maxDist 归零
  const falloff = (1 - normalized) * (1 - normalized * 0.45);
  const occlusionFactor = occluded ? 0.46 : 1;
  return clamp01(falloff * occlusionFactor * vol);
}

/**
 * 计算滤波器与磁带盗声回声参数。
 * - 普通近距离：通透（allpass）
 * - 隔墙遮挡：低通 820Hz 模拟墙体闷音
 * - 盗声播放（isMimic）：1999 老式磁带/电话听筒带通 + 短延迟回声
 */
export function computeSpatialFilterParams(
  occluded: boolean,
  isMimic: boolean,
): SpatialFilterParams {
  if (isMimic) {
    return {
      type: 'bandpass',
      frequency: occluded ? 780 : 1120,
      q: 1.65,
      echoDelaySec: 0.17,
      echoFeedback: 0.3,
      echoWet: 0.34,
    };
  }
  if (occluded) {
    return {
      type: 'lowpass',
      frequency: 820,
      q: 0.9,
      echoDelaySec: 0,
      echoFeedback: 0,
      echoWet: 0,
    };
  }
  return {
    type: 'allpass',
    frequency: 4200,
    q: 0.7,
    echoDelaySec: 0,
    echoFeedback: 0,
    echoWet: 0,
  };
}

export function pickSupportedAudioMimeType(
  isTypeSupported?: (mime: string) => boolean,
): string {
  const checker =
    isTypeSupported ??
    (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
      ? (m: string) => MediaRecorder.isTypeSupported(m)
      : () => false);
  for (const mime of PREFERRED_AUDIO_MIME_TYPES) {
    try {
      if (checker(mime)) return mime;
    } catch {
      // 忽略个别浏览器对带 codecs 字符串抛错
    }
  }
  return 'audio/wav';
}

export function downsampleFloat32(
  samples: Float32Array,
  inputRate: number,
  targetRate: number,
): Float32Array {
  if (
    !samples.length ||
    !Number.isFinite(inputRate) ||
    !Number.isFinite(targetRate) ||
    targetRate <= 0 ||
    inputRate <= targetRate
  ) {
    return samples;
  }
  const ratio = inputRate / targetRate;
  const outLen = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(samples.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j += 1) {
      sum += samples[j];
      count += 1;
    }
    out[i] = count > 0 ? sum / count : samples[Math.min(start, samples.length - 1)];
  }
  return out;
}

/**
 * 将真实采集的麦克风 PCM 采样封装为标准 16-bit mono WAV 容器（仅封装真实输入）。
 */
export function encodePcmToWavBytes(samples: Float32Array, sampleRate: number): Uint8Array {
  const sr = Math.max(8000, Math.round(sampleRate || 16000));
  const dataSize = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sr, true);
  view.setUint32(28, sr * 2, true); // byteRate
  view.setUint16(32, 2, true); // blockAlign
  view.setUint16(34, 16, true); // bitsPerSample
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}

export function concatFloat32Chunks(chunks: readonly Float32Array[]): Float32Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const merged = new Float32Array(total);
  let pos = 0;
  for (const c of chunks) {
    merged.set(c, pos);
    pos += c.length;
  }
  return merged;
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (!bytes.length) return '';
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.includes(',') ? base64.slice(base64.indexOf(',') + 1) : base64;
  const trimmed = clean.trim();
  if (!trimmed) return new Uint8Array(0);
  const binary = atob(trimmed);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

interface SenderQueueTail {
  lastEndedAt: number;
}

/**
 * 浏览器端 Web Audio 3D 空间语音客户端。
 */
export class SpatialVoiceClient {
  private readonly options: SpatialVoiceClientOptions;
  private audioCtx: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private captureNode: ScriptProcessorNode | null = null;
  private muteSinkNode: GainNode | null = null;
  private timeDomainBuf: Float32Array<ArrayBuffer> | null = null;

  private micRunning = false;
  private pttActive = false;
  private voiceActivation: boolean;
  private volume: number;
  private micLevel = 0;

  private vadState: VadState = createInitialVadState();
  private lastVadTickMs = 0;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  private framePcmChunks: Float32Array[] = [];
  private frameAccumMs = 0;
  private clipPcmChunks: Float32Array[] = [];

  private activeRecorder: MediaRecorder | null = null;
  private activeRecorderChunks: Blob[] = [];
  private activeRecorderMime = '';
  private recorderPendingFinalize: { durationMs: number; peakLevel: number } | null = null;

  private readonly senderTails = new Map<string, SenderQueueTail>();
  private readonly activePlaybackNodes = new Set<AudioBufferSourceNode>();

  constructor(options: SpatialVoiceClientOptions = {}) {
    this.options = options;
    this.volume = clamp01(options.volume ?? 0.9);
    this.voiceActivation = options.voiceActivation ?? false;
  }

  private ensureAudioContext(): AudioContext {
    if (!this.audioCtx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) {
        throw new Error('当前环境不支持 Web Audio AudioContext');
      }
      this.audioCtx = new Ctor();
    }
    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {
        // 自动播放策略未解锁时静默等待下一次用户手势
      });
    }
    return this.audioCtx;
  }

  async startMic(): Promise<void> {
    if (this.micRunning) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('当前环境不支持麦克风采集 (getUserMedia)');
    }

    const ctx = this.ensureAudioContext();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    this.mediaStream = stream;
    this.sourceNode = ctx.createMediaStreamSource(stream);
    this.analyserNode = ctx.createAnalyser();
    this.analyserNode.fftSize = 512;
    this.timeDomainBuf = new Float32Array(new ArrayBuffer(this.analyserNode.fftSize * 4));
    this.sourceNode.connect(this.analyserNode);

    // 通过零增益汇点维持 ScriptProcessorNode 处理，避免自激回声
    this.captureNode = ctx.createScriptProcessor(2048, 1, 1);
    this.muteSinkNode = ctx.createGain();
    this.muteSinkNode.gain.value = 0;
    this.captureNode.onaudioprocess = (event: AudioProcessingEvent) => {
      this.handlePcmBuffer(event.inputBuffer.getChannelData(0), event.inputBuffer.sampleRate);
    };
    this.sourceNode.connect(this.captureNode);
    this.captureNode.connect(this.muteSinkNode);
    this.muteSinkNode.connect(ctx.destination);

    this.micRunning = true;
    this.vadState = createInitialVadState();
    this.lastVadTickMs = performance.now();
    this.framePcmChunks = [];
    this.frameAccumMs = 0;
    this.clipPcmChunks = [];

    this.pollTimer = setInterval(() => {
      this.sampleMicLevelAndVad();
    }, 50);
  }

  stopMic(): void {
    this.micRunning = false;
    this.pttActive = false;
    this.micLevel = 0;

    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }

    this.discardActiveRecorder();
    this.framePcmChunks = [];
    this.frameAccumMs = 0;
    this.clipPcmChunks = [];
    this.vadState = createInitialVadState();

    if (this.captureNode) {
      this.captureNode.onaudioprocess = null;
      this.captureNode.disconnect();
      this.captureNode = null;
    }
    if (this.muteSinkNode) {
      this.muteSinkNode.disconnect();
      this.muteSinkNode = null;
    }
    if (this.analyserNode) {
      this.analyserNode.disconnect();
      this.analyserNode = null;
    }
    if (this.sourceNode) {
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }
    if (this.mediaStream) {
      for (const track of this.mediaStream.getTracks()) {
        track.stop();
      }
      this.mediaStream = null;
    }
    this.options.onMicLevel?.(0, false);
  }

  setPushToTalk(active: boolean): void {
    const next = Boolean(active);
    if (this.pttActive === next) return;
    this.pttActive = next;
    if (!next && !this.voiceActivation) {
      // 松开按键说话时，立即刷出尾帧并结算切片
      this.flushLiveVoiceFrame();
      if (this.vadState.speaking) {
        const valid = shouldAcceptVadClip(
          this.vadState.speechDurationMs,
          this.vadState.peakLevel,
          this.options.vad?.minPeakLevel ?? (this.options.vad?.threshold ?? VAD_DEFAULT_THRESHOLD) * 1.1,
          this.options.vad?.minClipMs ?? VAD_MIN_CLIP_MS,
          this.options.vad?.maxClipMs ?? VAD_MAX_CLIP_MS,
        );
        if (valid) {
          this.finalizeUtteranceClip(
            clampClipDurationMs(
              this.vadState.speechDurationMs,
              this.options.vad?.minClipMs ?? VAD_MIN_CLIP_MS,
              this.options.vad?.maxClipMs ?? VAD_MAX_CLIP_MS,
            ),
            this.vadState.peakLevel,
          );
        } else {
          this.discardActiveRecorder();
          this.clipPcmChunks = [];
        }
        this.vadState = createInitialVadState();
      }
    }
  }

  setVoiceActivation(enabled: boolean): void {
    this.voiceActivation = Boolean(enabled);
  }

  setVolume(v: number): void {
    this.volume = clamp01(v);
  }

  getMicLevel(): number {
    return this.micLevel;
  }

  isMicRunning(): boolean {
    return this.micRunning;
  }

  private sampleMicLevelAndVad(): void {
    if (!this.micRunning || !this.analyserNode || !this.timeDomainBuf) return;
    this.analyserNode.getFloatTimeDomainData(this.timeDomainBuf);
    const rms = computeRmsLevel(this.timeDomainBuf);
    // 平滑表头，保留瞬态反应
    this.micLevel = rms > this.micLevel ? rms : this.micLevel * 0.72 + rms * 0.28;

    const transmitAllowed = this.voiceActivation || this.pttActive;
    this.options.onMicLevel?.(this.micLevel, transmitAllowed && (this.pttActive || this.vadState.speaking));

    const now = performance.now();
    const dtMs = Math.max(0, Math.min(250, now - this.lastVadTickMs));
    this.lastVadTickMs = now;

    if (!transmitAllowed) {
      if (this.vadState.speaking) {
        this.vadState = createInitialVadState();
        this.discardActiveRecorder();
        this.clipPcmChunks = [];
      }
      return;
    }

    const step = stepVadState(this.vadState, rms, dtMs, this.options.vad);
    this.vadState = step.next;

    if (step.action === 'start') {
      this.beginUtteranceCapture();
    } else if (step.action === 'finalize') {
      this.finalizeUtteranceClip(step.finalDurationMs, step.finalPeakLevel);
    } else if (step.action === 'discard') {
      this.discardActiveRecorder();
      this.clipPcmChunks = [];
    }
  }

  private handlePcmBuffer(channelData: Float32Array, sampleRate: number): void {
    if (!this.micRunning) return;
    const copy = new Float32Array(channelData.length);
    copy.set(channelData);

    const transmitAllowed = this.voiceActivation || this.pttActive;
    if (!transmitAllowed) return;

    const chunkMs = (copy.length / Math.max(8000, sampleRate)) * 1000;
    const targetRate = this.options.targetSampleRate ?? 16000;
    const downsampled = downsampleFloat32(copy, sampleRate, targetRate);

    if (this.vadState.speaking || this.pttActive) {
      this.clipPcmChunks.push(downsampled);
      // 防止异常长说导致内存无限增长，仅保留约 5 秒
      const maxSamples = Math.ceil((targetRate * (VAD_MAX_CLIP_MS + 600)) / 1000);
      let total = 0;
      for (const c of this.clipPcmChunks) total += c.length;
      while (total > maxSamples && this.clipPcmChunks.length > 1) {
        const dropped = this.clipPcmChunks.shift();
        if (dropped) total -= dropped.length;
      }

      if (this.options.onVoiceFrame && (this.pttActive || this.vadState.speaking)) {
        this.framePcmChunks.push(downsampled);
        this.frameAccumMs += chunkMs;
        const intervalMs = Math.max(180, this.options.frameIntervalMs ?? 320);
        if (this.frameAccumMs >= intervalMs) {
          this.flushLiveVoiceFrame();
        }
      }
    }
  }

  private flushLiveVoiceFrame(): void {
    if (!this.options.onVoiceFrame || this.framePcmChunks.length === 0) return;
    const merged = concatFloat32Chunks(this.framePcmChunks);
    const durationMs = Math.round(this.frameAccumMs);
    this.framePcmChunks = [];
    this.frameAccumMs = 0;
    if (merged.length === 0) return;

    const targetRate = this.options.targetSampleRate ?? 16000;
    const wavBytes = encodePcmToWavBytes(merged, targetRate);
    this.options.onVoiceFrame({
      base64Audio: bytesToBase64(wavBytes),
      mimeType: 'audio/wav',
      level: computeRmsLevel(merged),
      durationMs,
    });
  }

  private beginUtteranceCapture(): void {
    this.clipPcmChunks = [];
    this.discardActiveRecorder();

    if (
      !this.mediaStream ||
      !this.options.onVoiceClip ||
      typeof MediaRecorder === 'undefined'
    ) {
      return;
    }

    const mime = pickSupportedAudioMimeType();
    if (mime === 'audio/wav') {
      // 浏览器不支持容器编码时直接走 PCM->WAV 切片降级
      return;
    }

    try {
      const recorder = new MediaRecorder(this.mediaStream, { mimeType: mime });
      this.activeRecorder = recorder;
      this.activeRecorderMime = mime;
      this.activeRecorderChunks = [];
      this.recorderPendingFinalize = null;

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          this.activeRecorderChunks.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const pending = this.recorderPendingFinalize;
        const chunks = this.activeRecorderChunks;
        const mimeType = this.activeRecorderMime || mime;
        this.activeRecorder = null;
        this.activeRecorderChunks = [];
        this.recorderPendingFinalize = null;

        if (!pending) return;
        if (chunks.length === 0) {
          this.emitWavFallbackClip(pending.durationMs, pending.peakLevel);
          return;
        }
        const blob = new Blob(chunks, { type: mimeType });
        void blob
          .arrayBuffer()
          .then((buf) => {
            this.options.onVoiceClip?.({
              base64Audio: bytesToBase64(new Uint8Array(buf)),
              mimeType,
              durationMs: pending.durationMs,
              peakLevel: pending.peakLevel,
            });
          })
          .catch((err) => {
            this.options.onError?.(err instanceof Error ? err : new Error(String(err)));
          });
      };

      recorder.start();
    } catch {
      this.activeRecorder = null;
      this.activeRecorderChunks = [];
    }
  }

  private finalizeUtteranceClip(durationMs: number, peakLevel: number): void {
    if (!this.options.onVoiceClip) {
      this.discardActiveRecorder();
      this.clipPcmChunks = [];
      return;
    }

    if (this.activeRecorder && this.activeRecorder.state !== 'inactive') {
      this.recorderPendingFinalize = { durationMs, peakLevel };
      try {
        this.activeRecorder.stop();
      } catch {
        this.emitWavFallbackClip(durationMs, peakLevel);
      }
      this.clipPcmChunks = [];
      return;
    }

    this.emitWavFallbackClip(durationMs, peakLevel);
  }

  private emitWavFallbackClip(durationMs: number, peakLevel: number): void {
    const chunks = this.clipPcmChunks;
    this.clipPcmChunks = [];
    if (chunks.length === 0) return;
    const merged = concatFloat32Chunks(chunks);
    if (merged.length === 0) return;
    const targetRate = this.options.targetSampleRate ?? 16000;
    const wavBytes = encodePcmToWavBytes(merged, targetRate);
    this.options.onVoiceClip?.({
      base64Audio: bytesToBase64(wavBytes),
      mimeType: 'audio/wav',
      durationMs,
      peakLevel,
    });
  }

  private discardActiveRecorder(): void {
    if (!this.activeRecorder) return;
    const rec = this.activeRecorder;
    this.activeRecorder = null;
    this.recorderPendingFinalize = null;
    this.activeRecorderChunks = [];
    try {
      rec.ondataavailable = null;
      rec.onstop = null;
      if (rec.state !== 'inactive') rec.stop();
    } catch {
      // 忽略已停止状态
    }
  }

  /**
   * 播放远端真实语音或盗声切片。
   * 音频链路：decodeAudioData -> BiquadFilterNode -> StereoPannerNode -> GainNode -> destination
   * （盗声模式附加老式磁带带通短延迟回声支路）
   */
  async playSpatialVoiceFrame(
    senderId: string,
    base64Audio: string,
    _mimeType: string,
    relX: number,
    relZ: number,
    occluded: boolean,
    isMimic: boolean,
  ): Promise<void> {
    const gainValue = computeSpatialGain(relX, relZ, SPATIAL_VOICE_MAX_DIST, occluded, this.volume);
    if (gainValue <= 0.004) return;
    const bytes = base64ToBytes(base64Audio);
    if (bytes.byteLength < 32) return;

    try {
      const ctx = this.ensureAudioContext();
      const copyBuffer = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer;
      const audioBuffer = await ctx.decodeAudioData(copyBuffer);

      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;

      const filterParams = computeSpatialFilterParams(occluded, isMimic);
      const filterNode = ctx.createBiquadFilter();
      filterNode.type = filterParams.type;
      filterNode.frequency.value = filterParams.frequency;
      filterNode.Q.value = filterParams.q;

      const pannerNode = ctx.createStereoPanner();
      pannerNode.pan.value = computeSpatialPan(relX, relZ);

      const gainNode = ctx.createGain();
      gainNode.gain.value = gainValue;

      source.connect(filterNode);
      filterNode.connect(pannerNode);
      pannerNode.connect(gainNode);
      gainNode.connect(ctx.destination);

      let echoDelay: DelayNode | null = null;
      let echoFilter: BiquadFilterNode | null = null;
      let echoFeedback: GainNode | null = null;
      let echoWet: GainNode | null = null;

      if (isMimic && filterParams.echoDelaySec > 0) {
        echoDelay = ctx.createDelay(1.0);
        echoDelay.delayTime.value = filterParams.echoDelaySec;

        echoFilter = ctx.createBiquadFilter();
        echoFilter.type = 'bandpass';
        echoFilter.frequency.value = 920;
        echoFilter.Q.value = 1.9;

        echoFeedback = ctx.createGain();
        echoFeedback.gain.value = Math.min(0.42, filterParams.echoFeedback);

        echoWet = ctx.createGain();
        echoWet.gain.value = filterParams.echoWet;

        filterNode.connect(echoDelay);
        echoDelay.connect(echoFilter);
        echoFilter.connect(echoFeedback);
        echoFeedback.connect(echoDelay);
        echoFilter.connect(echoWet);
        echoWet.connect(pannerNode);
      }

      const now = ctx.currentTime;
      const tail = this.senderTails.get(senderId);
      const startAt = tail && tail.lastEndedAt > now && tail.lastEndedAt - now < 0.8 ? tail.lastEndedAt : now;
      this.senderTails.set(senderId, { lastEndedAt: startAt + audioBuffer.duration });

      this.activePlaybackNodes.add(source);
      source.onended = () => {
        this.activePlaybackNodes.delete(source);
        const cleanup = () => {
          try {
            source.disconnect();
            filterNode.disconnect();
            pannerNode.disconnect();
            gainNode.disconnect();
            echoDelay?.disconnect();
            echoFilter?.disconnect();
            echoFeedback?.disconnect();
            echoWet?.disconnect();
          } catch {
            // 忽略重复断开
          }
        };
        if (isMimic) {
          setTimeout(cleanup, 900);
        } else {
          cleanup();
        }
      };

      source.start(startAt);
    } catch (err) {
      this.options.onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  }

  dispose(): void {
    this.stopMic();
    for (const node of this.activePlaybackNodes) {
      try {
        node.stop();
        node.disconnect();
      } catch {
        // 忽略
      }
    }
    this.activePlaybackNodes.clear();
    this.senderTails.clear();
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }
}
