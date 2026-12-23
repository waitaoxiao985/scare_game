/**
 * @module spatialSoundscape
 * 1F–7F 全楼 Web Audio 空间声场播放器（Dept 4 — UI / HUD 与音频体验）。
 *
 * 严格零合成：本模块绝不创建 `OscillatorNode`、也绝不手写噪声 `AudioBuffer`，
 * 唯一声源是 `public/audio/*.ogg` 里的 Flow Music 资产，经
 * `fetch(SPATIAL_AUDIO_ASSET_PATHS[assetId])` → `ctx.decodeAudioData(...)` 懒加载并缓存。
 * 所有混音数学（距离滚降 / 隔门遮挡 / 声像）来自纯函数 `spatialAudioEngine`。
 *
 * 60Hz 热路径零堆分配：混音与提示音求值结果写入预分配的 scratch 结构，
 * 循环节点保存在固定数组里按索引更新。
 */
import {
  SPATIAL_AUDIO_ASSET_PATHS,
  createEmptySpatialCueEvalOutput,
  createEmptySpatialEmitterMixOutput,
  evaluateSilentMutationCue,
  evaluateSpatialLoopEmitter,
  getFloorSpatialLoopEmitters,
  type SpatialAudioAssetId,
  type SpatialListenerInput,
  type SpatialLoopEmitterSpec,
} from '../utils/spatialAudioEngine';
import type { ReactivePropCategory } from '../utils/propProgressionEngine';
import { ambientAudio } from './ambientAudio';

export interface SpatialSoundscapeSummary {
  floorNumber: number;
  emitterCount: number;
  audibleCount: number;
  occludedCount: number;
  cuePlayCount: number;
}

interface LoopNodeChain {
  spec: SpatialLoopEmitterSpec;
  source: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  panner: StereoPannerNode | null;
  gain: GainNode;
  ready: boolean;
}

const SILENT_GAIN = 0.0001;
const MIN_LOWPASS_HZ = 120;
const MAX_LOWPASS_HZ = 12000;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

class FloorSpatialSoundscape {
  private readonly buffers = new Map<SpatialAudioAssetId, AudioBuffer>();
  private readonly pending = new Map<SpatialAudioAssetId, Promise<AudioBuffer | null>>();
  private readonly loopNodes: (LoopNodeChain | null)[] = [];
  private readonly mixScratch = createEmptySpatialEmitterMixOutput();
  private readonly cueScratch = createEmptySpatialCueEvalOutput();
  private readonly summary: SpatialSoundscapeSummary = {
    floorNumber: 0,
    emitterCount: 0,
    audibleCount: 0,
    occludedCount: 0,
    cuePlayCount: 0,
  };

  private currentFloor = -1;
  private currentEmitters: readonly SpatialLoopEmitterSpec[] = getFloorSpatialLoopEmitters(0);
  private floorGeneration = 0;
  private loopsStarted = false;
  private loopsStarting = false;
  private silenced = false;
  private lastCueAtSec = -100;
  private cuePlayCount = 0;

  constructor() {
    ambientAudio.registerStopListener(() => this.stopAll(0.18));
  }

  private loadBuffer(ctx: AudioContext, assetId: SpatialAudioAssetId): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(assetId);
    if (cached) return Promise.resolve(cached);
    const inflight = this.pending.get(assetId);
    if (inflight) return inflight;

    const request = (async (): Promise<AudioBuffer | null> => {
      try {
        const url = SPATIAL_AUDIO_ASSET_PATHS[assetId];
        const res = await fetch(url);
        if (!res.ok) return null;
        const encoded = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(encoded);
        this.buffers.set(assetId, decoded);
        return decoded;
      } catch {
        // 解码失败静默降级：无声，不抛异常。
        return null;
      } finally {
        this.pending.delete(assetId);
      }
    })();

    this.pending.set(assetId, request);
    return request;
  }

  public setFloor(floorNumber: number): void {
    const sameFloor = floorNumber === this.currentFloor;
    if (sameFloor && this.loopsStarted && this.loopNodes.length > 0) return;

    this.stopAll(0.16);
    this.currentFloor = floorNumber;
    this.currentEmitters = getFloorSpatialLoopEmitters(floorNumber);
    this.lastCueAtSec = -100;
    this.loopsStarted = false;
    this.silenced = false;

    if (this.currentEmitters.length > 0 && ambientAudio.getSpatialOutputBus()) {
      void this.startLoops();
    }
  }

  private async startLoops(): Promise<void> {
    if (this.loopsStarted || this.loopsStarting) return;
    if (this.currentEmitters.length === 0) return;
    const bus = ambientAudio.getSpatialOutputBus();
    if (!bus) return;

    this.loopsStarting = true;
    const generation = this.floorGeneration;
    const emitters = this.currentEmitters;
    try {
      this.loopNodes.length = emitters.length;
      for (let i = 0; i < emitters.length; i++) {
        this.loopNodes[i] = null;
      }
      for (let i = 0; i < emitters.length; i++) {
        const spec = emitters[i];
        const buffer = await this.loadBuffer(bus.ctx, spec.assetId);
        // 竞态防护：解码返回时楼层可能已被切走 / 停止。
        if (generation !== this.floorGeneration || emitters !== this.currentEmitters) return;
        if (!buffer) continue;
        this.mountLoopChain(i, bus.ctx, bus.destination, spec, buffer);
      }
      if (generation === this.floorGeneration) {
        this.loopsStarted = true;
        this.silenced = false;
      }
    } finally {
      if (generation === this.floorGeneration) {
        this.loopsStarting = false;
      }
    }
  }

  private mountLoopChain(
    index: number,
    ctx: AudioContext,
    destination: GainNode,
    spec: SpatialLoopEmitterSpec,
    buffer: AudioBuffer
  ): void {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = spec.openLowpassHz;

    const gain = ctx.createGain();
    gain.gain.value = SILENT_GAIN;

    source.connect(filter);
    let panner: StereoPannerNode | null = null;
    if (typeof ctx.createStereoPanner === 'function') {
      panner = ctx.createStereoPanner();
      panner.pan.value = 0;
      filter.connect(panner);
      panner.connect(gain);
    } else {
      filter.connect(gain);
    }
    gain.connect(destination);
    source.start();

    this.loopNodes[index] = { spec, source, filter, panner, gain, ready: true };
  }

  public update(
    listener: SpatialListenerInput,
    openDoorIds: ReadonlySet<string>,
    active: boolean,
    _nowSec: number
  ): SpatialSoundscapeSummary {
    const summary = this.summary;
    summary.floorNumber = this.currentFloor;
    summary.emitterCount = this.currentEmitters.length;
    summary.audibleCount = 0;
    summary.occludedCount = 0;
    summary.cuePlayCount = this.cuePlayCount;

    if (!active || this.currentEmitters.length === 0) {
      this.silence(0.12);
      return summary;
    }

    if (!this.loopsStarted && !this.loopsStarting && ambientAudio.getSpatialOutputBus()) {
      void this.startLoops();
    }

    const bus = ambientAudio.getSpatialOutputBus();
    const ctxRunning = bus !== null && bus.ctx.state === 'running';
    const emitters = this.currentEmitters;
    let audibleCount = 0;
    let occludedCount = 0;

    for (let i = 0; i < emitters.length; i++) {
      const spec = emitters[i];
      const mix = evaluateSpatialLoopEmitter(spec, listener, openDoorIds, this.mixScratch);
      if (mix.audible) audibleCount++;
      if (mix.occluded) occludedCount++;

      const chain = this.loopNodes[i];
      if (!chain || !chain.ready || !ctxRunning || !bus) continue;
      const now = bus.ctx.currentTime;
      chain.gain.gain.setTargetAtTime(Math.max(SILENT_GAIN, mix.gain), now, 0.08);
      chain.filter.frequency.setTargetAtTime(
        clamp(mix.lowpassHz, MIN_LOWPASS_HZ, MAX_LOWPASS_HZ),
        now,
        0.08
      );
      if (chain.panner) {
        chain.panner.pan.setTargetAtTime(clamp(mix.pan, -1, 1), now, 0.08);
      }
    }

    this.silenced = false;
    summary.audibleCount = audibleCount;
    summary.occludedCount = occludedCount;
    return summary;
  }

  public playMutationCue(
    propX: number,
    propZ: number,
    category: ReactivePropCategory,
    listener: SpatialListenerInput,
    nowSec: number
  ): boolean {
    const cue = evaluateSilentMutationCue(
      category,
      propX,
      propZ,
      listener,
      nowSec,
      this.lastCueAtSec,
      this.cueScratch
    );
    if (!this.cueScratch.shouldPlay) return false;

    this.lastCueAtSec = nowSec;
    this.cuePlayCount += 1;

    const bus = ambientAudio.getSpatialOutputBus();
    if (bus && bus.ctx.state === 'running') {
      const gain = cue.gain;
      const pan = cue.pan;
      const lowpassHz = cue.lowpassHz;
      void this.playCueBuffer(bus.ctx, bus.destination, gain, pan, lowpassHz);
    }
    return true;
  }

  private async playCueBuffer(
    ctx: AudioContext,
    destination: GainNode,
    gainValue: number,
    panValue: number,
    lowpassHz: number
  ): Promise<void> {
    const buffer = await this.loadBuffer(ctx, 'f5_costume_rack_cue');
    if (!buffer) return;
    try {
      const source = ctx.createBufferSource();
      source.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = clamp(lowpassHz, MIN_LOWPASS_HZ, MAX_LOWPASS_HZ);

      const gain = ctx.createGain();
      gain.gain.value = Math.max(SILENT_GAIN, gainValue);

      source.connect(filter);
      let panner: StereoPannerNode | null = null;
      if (typeof ctx.createStereoPanner === 'function') {
        panner = ctx.createStereoPanner();
        panner.pan.value = clamp(panValue, -1, 1);
        filter.connect(panner);
        panner.connect(gain);
      } else {
        filter.connect(gain);
      }
      gain.connect(destination);

      source.onended = () => {
        try {
          source.disconnect();
          filter.disconnect();
          panner?.disconnect();
          gain.disconnect();
        } catch {
          // Ignore already disconnected nodes.
        }
      };
      source.start();
    } catch {
      // 播放失败静默降级。
    }
  }

  public silence(fadeSec = 0.14): void {
    if (this.silenced) return;
    const bus = ambientAudio.getSpatialOutputBus();
    if (!bus) return;
    const now = bus.ctx.currentTime;
    const timeConstant = Math.max(0.02, fadeSec * 0.45);
    for (let i = 0; i < this.loopNodes.length; i++) {
      const chain = this.loopNodes[i];
      if (chain) chain.gain.gain.setTargetAtTime(SILENT_GAIN, now, timeConstant);
    }
    this.silenced = true;
  }

  public stopAll(fadeOutSec = 0.18): void {
    this.floorGeneration += 1;
    this.loopsStarted = false;
    this.loopsStarting = false;
    const chains = this.loopNodes.slice();
    this.loopNodes.length = 0;
    if (chains.length === 0) return;

    const bus = ambientAudio.getSpatialOutputBus();
    if (bus) {
      const now = bus.ctx.currentTime;
      const timeConstant = Math.max(0.02, fadeOutSec * 0.45);
      for (let i = 0; i < chains.length; i++) {
        const chain = chains[i];
        if (chain) chain.gain.gain.setTargetAtTime(SILENT_GAIN, now, timeConstant);
      }
    }

    setTimeout(() => {
      for (let i = 0; i < chains.length; i++) {
        const chain = chains[i];
        if (!chain) continue;
        try {
          chain.source.stop();
        } catch {
          // Ignore already stopped sources.
        }
        try {
          chain.source.disconnect();
          chain.filter.disconnect();
          chain.panner?.disconnect();
          chain.gain.disconnect();
        } catch {
          // Ignore already disconnected nodes.
        }
      }
    }, (fadeOutSec + 0.08) * 1000);
  }
}

export const spatialSoundscape = new FloorSpatialSoundscape();
