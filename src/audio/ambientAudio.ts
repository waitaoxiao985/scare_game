import type { FloorZoneId } from '../utils/floorLayout';
import {
  computeFootstepPitchScale,
  pickRandomFootstep,
  type FootstepVariant,
} from '../utils/footstepEngine';
import type { HorrorTriggerType } from '../utils/horrorTriggers';
import { CORE_PRELOAD_SFX_IDS, SFX_ASSET_PATHS, type SfxAssetId } from '../utils/sfxManifest';

const TITLE_BGM_URL = new URL('../assets/audio/title_bgm_404.mp3', import.meta.url).href;
const TITLE_BGM_TARGET_GAIN = 0.34;

const MIN_PLAYBACK_RATE = 0.35;
const MAX_PLAYBACK_RATE = 2.2;
const SILENT_GAIN = 0.0001;

/** 单次样本播放的可选参数（全部基于真实 Flow Music 样本，无任何合成）。 */
interface SamplePlayOptions {
  gain?: number;
  playbackRate?: number;
  delaySec?: number;
  offsetSec?: number;
  durationSec?: number;
  filterType?: BiquadFilterType;
  filterFreq?: number;
  filterQ?: number;
  fadeInSec?: number;
  fadeOutSec?: number;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

/**
 * 真实录音 + Flow Music 混合样本播放引擎（100% 采样、零振荡器 / 零手写缓冲）：
 * - 物理拟音与脚步 / 门锁 / 纸笔 / 开关 / VCR 机械：CC0 1.0 真实麦克风录音
 * - 走廊底噪、过门铺底、中式民俗戏腔尖啸、耳畔低语、柜外嗅探与低频冲击：Flow Music 样本
 *
 * 唯一声源是 `public/audio/sfx/*.ogg`，经 `fetch` → `decodeAudioData` 懒加载并缓存；
 * 已缓存样本同步起播（零延迟），未缓存样本解码完成后补播。
 */
class CorridorAmbientAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private titleBgmGain: GainNode | null = null;
  private titleBgmActive: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  private titleBgmBuffer: AudioBuffer | null = null;
  private titleBgmLoading: Promise<AudioBuffer | null> | null = null;
  private titleBgmWanted = false;
  private titleBgmGeneration = 0;
  private ambientLoopActive: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  private ambientLoopGeneration = 0;
  private sfxBuffers = new Map<SfxAssetId, AudioBuffer>();
  private sfxLoading = new Map<SfxAssetId, Promise<AudioBuffer | null>>();
  private running = false;
  private muted = false;
  private masterVolume = 0.75;
  private stopListeners = new Set<() => void>();
  private spatialBus: { ctx: AudioContext; destination: GainNode } | null = null;

  private getEffectiveMasterGain(): number {
    if (this.muted || this.masterVolume <= 0.001) return 0.0001;
    return Math.min(1, Math.max(0.0001, this.masterVolume * 0.96));
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.getEffectiveMasterGain();
      this.masterGain.connect(this.ctx.destination);

      this.ambientGain = this.ctx.createGain();
      this.ambientGain.gain.value = SILENT_GAIN;
      this.ambientGain.connect(this.masterGain);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.85;
      this.sfxGain.connect(this.masterGain);

      this.titleBgmGain = this.ctx.createGain();
      this.titleBgmGain.gain.value = TITLE_BGM_TARGET_GAIN;
      this.titleBgmGain.connect(this.masterGain);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  /** Unlocks audio context on user gesture (e.g. clicking Start Patrol) so horror stings play reliably */
  public unlock(): void {
    const ctx = this.ensureContext();
    if (ctx) this.preloadCoreSfx(ctx);
  }

  public isUnlocked(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  /** Returns the cached shared AudioContext & masterGain bus for external Flow Music spatial playback (zero allocation, zero synthesis). */
  public getSpatialOutputBus(): { ctx: AudioContext; destination: GainNode } | null {
    if (!this.ctx || !this.masterGain) return null;
    if (!this.spatialBus || this.spatialBus.ctx !== this.ctx || this.spatialBus.destination !== this.masterGain) {
      this.spatialBus = { ctx: this.ctx, destination: this.masterGain };
    }
    return this.spatialBus;
  }

  public registerStopListener(listener: () => void): () => void {
    this.stopListeners.add(listener);
    return () => {
      this.stopListeners.delete(listener);
    };
  }

  public setMasterVolume(percent: number): void {
    const clamped = Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 75));
    this.masterVolume = clamped / 100;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(this.getEffectiveMasterGain(), now, 0.05);
    }
  }

  public getMasterVolume(): number {
    return Math.round(this.masterVolume * 100);
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(this.getEffectiveMasterGain(), now, 0.06);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public start(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.ambientGain || this.running) return;
    this.running = true;
    this.setMuted(false);
    this.preloadCoreSfx(ctx);

    const now = ctx.currentTime;
    this.ambientGain.gain.cancelScheduledValues(now);
    this.ambientGain.gain.setTargetAtTime(0.26, now, 0.35);

    // 走廊底噪：真实 Flow Music 循环样本（替换旧版 50Hz / 100Hz 振荡器）
    const gen = ++this.ambientLoopGeneration;
    void this.loadSfxBuffer(ctx, 'corridor_hum_loop').then((buffer) => {
      if (!buffer || !this.running || gen !== this.ambientLoopGeneration) return;
      if (this.ctx !== ctx || !this.ambientGain) return;
      const startAt = ctx.currentTime;
      const instanceGain = ctx.createGain();
      instanceGain.gain.setValueAtTime(SILENT_GAIN, startAt);
      instanceGain.gain.linearRampToValueAtTime(1, startAt + 0.35);
      instanceGain.connect(this.ambientGain);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(instanceGain);
      source.start(startAt);
      this.ambientLoopActive = { source, gain: instanceGain };
    });
  }

  public stop(): void {
    for (const listener of this.stopListeners) listener();
    this.ambientLoopGeneration += 1;
    const loop = this.ambientLoopActive;
    this.ambientLoopActive = null;
    if (loop) this.fadeOutBufferInstance(loop, 0.18);

    if (!this.running || !this.ctx || !this.ambientGain) return;
    this.running = false;
    const now = this.ctx.currentTime;
    this.ambientGain.gain.cancelScheduledValues(now);
    this.ambientGain.gain.setTargetAtTime(SILENT_GAIN, now, 0.12);
  }

  public isRunning(): boolean {
    return this.running;
  }

  public isTitleBgmActive(): boolean {
    return this.titleBgmWanted;
  }

  private loadTitleBgmBuffer(ctx: AudioContext): Promise<AudioBuffer | null> {
    if (this.titleBgmBuffer) {
      return Promise.resolve(this.titleBgmBuffer);
    }
    if (this.titleBgmLoading) {
      return this.titleBgmLoading;
    }
    if (typeof fetch !== 'function') {
      return Promise.resolve(null);
    }
    this.titleBgmLoading = fetch(TITLE_BGM_URL)
      .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((raw) => ctx.decodeAudioData(raw))
      .then((decoded) => {
        this.titleBgmBuffer = decoded;
        return decoded;
      })
      .catch(() => null)
      .finally(() => {
        this.titleBgmLoading = null;
      });
    return this.titleBgmLoading;
  }

  /** 淡出并安全定时清理一个 { source, gain } 播放实例（标题 BGM 与走廊底噪共用）。 */
  private fadeOutBufferInstance(
    inst: { source: AudioBufferSourceNode; gain: GainNode },
    fadeOutSec: number
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const fade = Math.max(0.05, fadeOutSec);
    inst.gain.gain.cancelScheduledValues(now);
    inst.gain.gain.setValueAtTime(Math.max(SILENT_GAIN, inst.gain.gain.value), now);
    inst.gain.gain.linearRampToValueAtTime(SILENT_GAIN, now + fade);
    setTimeout(() => {
      try {
        inst.source.stop();
      } catch {
        // Ignore already stopped source
      }
      try {
        inst.source.disconnect();
        inst.gain.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    }, Math.round((fade + 0.14) * 1000));
  }

  public startTitleBgm(fadeInSec = 1.4): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.titleBgmGain) return;
    if (this.titleBgmWanted) return;
    this.titleBgmWanted = true;
    const gen = ++this.titleBgmGeneration;

    void this.loadTitleBgmBuffer(ctx).then((buffer) => {
      if (!buffer || !this.titleBgmWanted || gen !== this.titleBgmGeneration) return;
      if (this.ctx !== ctx || !this.titleBgmGain) return;

      const previous = this.titleBgmActive;
      this.titleBgmActive = null;
      if (previous) this.fadeOutBufferInstance(previous, 0.2);

      const startAt = ctx.currentTime;
      const fade = Math.max(0.08, fadeInSec);
      const instanceGain = ctx.createGain();
      instanceGain.gain.setValueAtTime(SILENT_GAIN, startAt);
      instanceGain.gain.linearRampToValueAtTime(1, startAt + fade);
      instanceGain.connect(this.titleBgmGain);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(instanceGain);
      source.start(startAt);
      this.titleBgmActive = { source, gain: instanceGain };
    });
  }

  public stopTitleBgm(fadeOutSec = 1.2): void {
    this.titleBgmWanted = false;
    this.titleBgmGeneration += 1;
    const inst = this.titleBgmActive;
    this.titleBgmActive = null;
    if (inst) this.fadeOutBufferInstance(inst, fadeOutSec);
  }

  // ---------------------------------------------------------------------------
  // Flow Music 样本加载 / 缓存 / 播放基础设施
  // ---------------------------------------------------------------------------

  private loadSfxBuffer(ctx: AudioContext, id: SfxAssetId): Promise<AudioBuffer | null> {
    const cached = this.sfxBuffers.get(id);
    if (cached) return Promise.resolve(cached);
    const inflight = this.sfxLoading.get(id);
    if (inflight) return inflight;
    if (typeof fetch !== 'function') return Promise.resolve(null);

    const promise = fetch(SFX_ASSET_PATHS[id])
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((raw) => ctx.decodeAudioData(raw))
      .then((decoded) => {
        this.sfxBuffers.set(id, decoded);
        return decoded;
      })
      .catch(() => null)
      .finally(() => {
        this.sfxLoading.delete(id);
      });
    this.sfxLoading.set(id, promise);
    return promise;
  }

  private preloadCoreSfx(ctx: AudioContext): void {
    for (const id of CORE_PRELOAD_SFX_IDS) {
      void this.loadSfxBuffer(ctx, id);
    }
  }

  private playSample(id: SfxAssetId, opts: SamplePlayOptions = {}): void {
    if (this.muted || this.masterVolume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    const cached = this.sfxBuffers.get(id);
    if (cached) {
      // 已缓存样本：同步起播，零延迟
      this.scheduleBuffer(ctx, cached, opts);
      return;
    }
    void this.loadSfxBuffer(ctx, id).then((buffer) => {
      if (!buffer || this.muted || this.ctx !== ctx || !this.sfxGain) return;
      this.scheduleBuffer(ctx, buffer, opts);
    });
  }

  private scheduleBuffer(ctx: AudioContext, buffer: AudioBuffer, opts: SamplePlayOptions): void {
    const sfx = this.sfxGain;
    if (!sfx) return;

    const startAt = ctx.currentTime + Math.max(0, opts.delaySec ?? 0);
    const rate = clamp(opts.playbackRate ?? 1, MIN_PLAYBACK_RATE, MAX_PLAYBACK_RATE);
    const offset = clamp(opts.offsetSec ?? 0, 0, Math.max(0, buffer.duration - 0.02));
    const available = Math.max(0.02, (buffer.duration - offset) / rate);
    const playDur = opts.durationSec !== undefined ? Math.min(available, Math.max(0.02, opts.durationSec)) : available;
    const endAt = startAt + playDur;

    const targetGain = Math.max(SILENT_GAIN, opts.gain ?? 1);
    const trimmedEarly = opts.durationSec !== undefined && playDur + 0.01 < available;
    const rawFadeOut = opts.fadeOutSec ?? (trimmedEarly ? 0.022 : 0);
    const fadeIn = clamp(opts.fadeInSec ?? 0, 0, playDur * 0.5);
    const fadeOut = clamp(rawFadeOut, 0, Math.max(0, playDur - fadeIn));

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;

    const gain = ctx.createGain();
    if (fadeIn > 0) {
      gain.gain.setValueAtTime(SILENT_GAIN, startAt);
      gain.gain.linearRampToValueAtTime(targetGain, startAt + fadeIn);
    } else {
      gain.gain.setValueAtTime(targetGain, startAt);
    }
    if (fadeOut > 0) {
      gain.gain.setValueAtTime(targetGain, Math.max(startAt + fadeIn, endAt - fadeOut));
      gain.gain.linearRampToValueAtTime(SILENT_GAIN, endAt);
    }

    let filter: BiquadFilterNode | null = null;
    if (opts.filterType) {
      filter = ctx.createBiquadFilter();
      filter.type = opts.filterType;
      filter.frequency.value = clamp(opts.filterFreq ?? 1000, 20, 20000);
      filter.Q.value = opts.filterQ ?? 1;
      source.connect(filter);
      filter.connect(gain);
    } else {
      source.connect(gain);
    }
    gain.connect(sfx);

    source.onended = () => {
      try {
        source.disconnect();
        filter?.disconnect();
        gain.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    };

    source.start(startAt, offset);
    source.stop(endAt + 0.02);
  }

  // ---------------------------------------------------------------------------
  // 47 个公开 SFX 方法（全部基于真实样本）
  // ---------------------------------------------------------------------------

  /** 铁壳手电筒机械开关：开灯更脆亮，关灯更低沉。 */
  public playFlashlightClick(on: boolean): void {
    this.playSample('flashlight_click', { playbackRate: on ? 1.06 : 0.88, gain: 0.68 });
  }

  /** 声控灯跺脚：扎实厚重靴底踩水泥闷响。 */
  public playStomp(): void {
    this.playSample('stomp_heavy', { gain: 0.92 });
  }

  /** 木夹板上的抄表纸翻页。 */
  public playPaperFlip(): void {
    this.playSample('paper_flip', { gain: 0.68 });
  }

  /** 恐怖突发：低频冲击打底 + 各类型专属叠加。 */
  public playHorrorTrigger(type: HorrorTriggerType): void {
    this.playSample('horror_sub_impact', { gain: 0.92 });

    if (type === 'red_light_surge') {
      this.playSample('opera_shriek_stinger', { playbackRate: 0.88, gain: 0.58, delaySec: 0.03 });
      this.playSample('meter_arc_jolt', { gain: 0.45 });
      return;
    }

    if (type === 'door_404_hands') {
      this.playSample('door_thud_behind', { gain: 0.85 });
      [0.24, 0.42, 0.59].forEach((delaySec) => {
        this.playSample('knock_wood', { delaySec, playbackRate: 0.82, gain: 0.78 });
      });
      return;
    }

    if (type === 'opera_whisper_flicker') {
      this.playSample('opera_shriek_stinger', { gain: 0.78, delaySec: 0.04 });
      this.playSample('radio_cutoff', { gain: 0.52 });
      return;
    }

    // 'meter_arc_jolt'
    this.playSample('meter_arc_jolt', { gain: 0.88 });
    this.playSample('meter_arc_jolt', {
      delaySec: 0.22,
      playbackRate: 1.18,
      gain: 0.62,
      durationSec: 0.35,
    });
  }

  /** 心跳双拍（lub-dub）：紧张度越高越亮越紧，濒死时叠加耳畔低语。 */
  public playHeartbeatPulse(volume: number, tension: number, lubDubGapMs: number): void {
    const vol = clamp(volume, 0.05, 1);
    const t = clamp(tension, 0, 1);
    const gapSec = clamp(lubDubGapMs / 1000, 0.11, 0.28);

    this.playSample('heartbeat_lub', {
      delaySec: 0,
      gain: vol * 0.95,
      playbackRate: 0.96 + t * 0.14,
      filterType: 'lowpass',
      filterFreq: 190 + t * 140,
      filterQ: 1.4,
    });
    this.playSample('heartbeat_dub', {
      delaySec: gapSec,
      gain: vol * 0.76,
      playbackRate: 0.98 + t * 0.16,
      filterType: 'lowpass',
      filterFreq: 220 + t * 150,
      filterQ: 1.4,
    });
    if (t > 0.52) {
      this.playSample('ghost_whisper', {
        delaySec: 0.02,
        durationSec: 0.24,
        gain: (t - 0.52) * vol * 0.35,
        filterType: 'lowpass',
        filterFreq: 260,
        fadeOutSec: 0.08,
      });
    }
  }

  /** 幻觉失真：带通戏腔尖啸 + 电弧嘶鸣。 */
  public playHallucinationDistortion(): void {
    this.playSample('opera_shriek_stinger', {
      playbackRate: 0.74,
      gain: 0.36,
      durationSec: 0.78,
      filterType: 'bandpass',
      filterFreq: 960,
      filterQ: 2.2,
      fadeInSec: 0.08,
      fadeOutSec: 0.25,
    });
    this.playSample('meter_arc_jolt', {
      gain: 0.22,
      durationSec: 0.36,
      filterType: 'bandpass',
      filterFreq: 2200,
    });
  }

  /** 拾取备用电池。 */
  public playBatteryPickup(): void {
    this.playSample('battery_pickup', { gain: 0.72 });
  }

  /** 电量低告警：严重度越高越响，极低电量时补发一次间隔清晰的双告警。 */
  public playLowBatteryWarning(severity: number = 0.5): void {
    const s = clamp(severity, 0, 1);
    this.playSample('low_battery_warn', {
      gain: 0.48 + s * 0.28,
      playbackRate: 0.96 + s * 0.12,
      fadeOutSec: 0.025,
    });
    if (s > 0.65) {
      this.playSample('low_battery_warn', {
        delaySec: 0.44,
        gain: 0.36 + s * 0.22,
        playbackRate: 1.06,
        fadeOutSec: 0.025,
      });
    }
  }

  /** 电池耗尽。 */
  public playBatteryDepleted(): void {
    this.playSample('battery_depleted', { gain: 0.74 });
  }

  /**
   * Randomizes and plays a corridor footstep between 'concrete floor',
   * 'damp floor', and 'distant creak', returning the chosen variant.
   */
  public playRandomizedFootstep(
    lastVariant: FootstepVariant | null = null,
    zone?: FloorZoneId
  ): FootstepVariant {
    const variant = pickRandomFootstep(lastVariant, Math.random, zone);
    const pitchScale = computeFootstepPitchScale();
    this.playFootstepVariant(variant, pitchScale);
    return variant;
  }

  /** 播放指定地面材质的走廊脚步，带有机音高浮动（绝不叠加尖锐门轴声）。 */
  public playFootstepVariant(variant: FootstepVariant, pitchScale = 1): void {
    const p = clamp(pitchScale, 0.85, 1.15);

    if (variant === 'concrete floor') {
      this.playSample('footstep_concrete', { playbackRate: p, gain: 0.62 });
      return;
    }
    if (variant === 'damp floor') {
      this.playSample('footstep_damp', { playbackRate: p, gain: 0.64 });
      return;
    }
    // 'distant creak' — 仅播放克制自然的木地板轻嘎吱脚步声
    this.playSample('footstep_creak', { playbackRate: p, gain: 0.64 });
  }

  /** 耳畔女声低语。 */
  public playGhostWhisper(intensity = 0.7): void {
    this.playSample('ghost_whisper', { gain: 0.85 * clamp(intensity, 0.25, 1) });
  }

  /** 心电图长鸣（判死）。 */
  public playCardiacFlatline(): void {
    this.playSample('cardiac_flatline', { gain: 0.92 });
  }

  /** 鬼影手电光束被掐灭：双连金属咔哒 + 贴耳低语。 */
  public playGhostBeamSnap(): void {
    this.playSample('deadbolt_click', { playbackRate: 1.28, gain: 0.7 });
    this.playSample('deadbolt_click', { delaySec: 0.055, playbackRate: 1.48, gain: 0.54 });
    this.playSample('ghost_whisper', {
      delaySec: 0.06,
      durationSec: 0.38,
      gain: 0.5,
      fadeOutSec: 0.14,
    });
  }

  /** 鬼影 0.14s 瞬灭闪退：电弧短闪 + 变调开关声。 */
  public playGhostBlinkVanish(): void {
    this.playSample('meter_arc_jolt', {
      durationSec: 0.11,
      playbackRate: 1.35,
      gain: 0.58,
      fadeOutSec: 0.03,
    });
    this.playSample('flashlight_click', { delaySec: 0.085, playbackRate: 1.45, gain: 0.42 });
  }

  /** 敲门核验：3 声渐低的木头敲门声。 */
  public playKnockDoor(): void {
    [0, 0.22, 0.44].forEach((delaySec, idx) => {
      this.playSample('knock_wood', {
        delaySec,
        playbackRate: 1.0 - idx * 0.04,
        gain: 0.86,
      });
    });
  }

  /** 门后咳嗽（红灯户核验异响）。 */
  public playCoughBehindDoor(): void {
    this.playSample('cough_behind_door', { delaySec: 0.35, gain: 0.82 });
  }

  /** 木门被从里面拽住晃动。 */
  public playWoodDoorLockedRattle(): void {
    this.playSample('locked_wood_rattle', { gain: 0.78 });
  }

  /** 门后回敲：3 声低通闷响。 */
  public playKnockBackBehindDoor(): void {
    [0, 0.42, 0.86].forEach((delaySec, idx) => {
      this.playSample('knock_wood', {
        delaySec,
        playbackRate: 0.74 - idx * 0.03,
        gain: 0.88,
        filterType: 'lowpass',
        filterFreq: 420,
      });
    });
  }

  /** 门后重物撞门。 */
  public playDoorThudBehindDoor(): void {
    this.playSample('door_thud_behind', { gain: 0.9 });
  }

  /** 门后脚步远去：5 声逐级衰减的低通闷步。 */
  public playFootstepsRetreatBehindDoor(): void {
    [0, 0.21, 0.43, 0.66, 0.92].forEach((delaySec, idx) => {
      this.playSample('footstep_concrete', {
        delaySec,
        gain: 0.64 * Math.max(0.22, 1 - idx * 0.18),
        playbackRate: 0.92 - idx * 0.03,
        filterType: 'lowpass',
        filterFreq: 520 - idx * 45,
      });
    });
  }

  /** 门后收音机被掐断。 */
  public playRadioCutoffBehindDoor(): void {
    this.playSample('radio_cutoff', { gain: 0.72 });
  }

  /** 门后抓挠：3 声渐高的指甲刮门。 */
  public playScratchBehindDoor(): void {
    [0, 0.44, 0.88].forEach((delaySec, idx) => {
      this.playSample('scratch_behind_door', {
        delaySec,
        playbackRate: 0.95 + idx * 0.07,
        gain: 0.7,
      });
    });
  }

  /** 门后反锁舌弹回。 */
  public playDeadboltClickBehindDoor(): void {
    this.playSample('deadbolt_click', { gain: 0.8 });
  }

  /** 查表签字确认。 */
  public playSignCheck(): void {
    this.playSample('sign_check', { gain: 0.72 });
  }

  /** 违反守则：违规蜂鸣。 */
  public playRuleViolationBuzz(): void {
    this.playSample('rule_violation_buzz', { gain: 0.74 });
  }

  /** 楼梯上行脚步串。 */
  public playStairAscend(): void {
    this.playSample('stair_ascend', { gain: 0.76 });
  }

  /** 推门 / 关门吱呀声；关门尾段叠加锁舌落位。 */
  public playDoorCreak(opening: boolean): void {
    this.playSample('door_creak', {
      playbackRate: opening ? 1.02 : 0.88,
      gain: 0.62,
      durationSec: opening ? 0.58 : 0.46,
      fadeOutSec: 0.13,
    });
    if (!opening) {
      this.playSample('door_latch_clunk', { delaySec: 0.34, gain: 0.72 });
    }
  }

  /** 过门转场铺底音。 */
  public playDoorTransitionBed(durationSec: number): void {
    this.playSample('door_transition_bed', {
      durationSec: Math.max(0.4, durationSec),
      gain: 0.78,
      fadeInSec: 0.22,
      fadeOutSec: 0.38,
    });
  }

  /** 常闭防火门重型门轴：按时长自适应变调。 */
  public playFireDoorHinge(durationSec = 0.85): void {
    this.playSample('fire_door_hinge', {
      durationSec: Math.max(0.3, durationSec),
      playbackRate: Math.max(0.75, Math.min(1.25, 1.15 / Math.max(0.5, durationSec))),
      gain: 0.78,
      fadeOutSec: 0.18,
    });
  }

  /** 跨过门洞那一步：低通沉闷脚步。 */
  public playDoorTransitionStep(): void {
    this.playSample('footstep_concrete', {
      playbackRate: 0.9,
      gain: 0.66,
      filterType: 'lowpass',
      filterFreq: 950,
    });
  }

  /** 锁舌落位。 */
  public playDoorLatchClunk(): void {
    this.playSample('door_latch_clunk', { gain: 0.8 });
  }

  /** 铁门被锁住：拽门晃动。 */
  public playLockedDoorRattle(): void {
    this.playSample('locked_iron_rattle', { gain: 0.8 });
  }

  /** 拾取铜钥匙。 */
  public playKeyPickup(): void {
    this.playSample('key_pickup', { gain: 0.74 });
  }

  /** 开挂锁并随后轻推门轴（错开时序避免金属与木轴糊成一团）。 */
  public playUnlockPadlock(): void {
    this.playSample('unlock_padlock', { gain: 0.82 });
    this.playSample('door_creak', {
      delaySec: 0.34,
      playbackRate: 1.0,
      gain: 0.52,
      durationSec: 0.48,
      fadeOutSec: 0.14,
    });
  }

  /** 拉闸。 */
  public playBreakerThrow(): void {
    this.playSample('breaker_throw', { gain: 0.86 });
  }

  /** 躲入 / 离开衣柜。 */
  public playWardrobeToggle(entering: boolean): void {
    this.playSample('wardrobe_toggle', { playbackRate: entering ? 0.94 : 1.06, gain: 0.76 });
  }

  /** 女鬼推门追捕：低频冲击 + 尖啸 + 6 声逼近碎步。 */
  public playGhostPursuitStinger(): void {
    this.playSample('horror_sub_impact', { gain: 0.88 });
    this.playSample('opera_shriek_stinger', { delaySec: 0.02, gain: 0.86, playbackRate: 1.06 });
    [0.15, 0.28, 0.4, 0.51, 0.61, 0.7].forEach((delaySec, idx) => {
      this.playSample('footstep_concrete', {
        delaySec,
        gain: 0.48 + idx * 0.08,
        playbackRate: 1.18 + (idx % 2) * 0.08,
      });
    });
  }

  /** 衣柜外贴门嗅探：3 声短抓挠 + 鼻息。 */
  public playWardrobeSniff(): void {
    [0.04, 0.28, 0.52].forEach((delaySec) => {
      this.playSample('scratch_behind_door', {
        delaySec,
        durationSec: 0.26,
        gain: 0.54,
        fadeOutSec: 0.04,
      });
    });
    this.playSample('wardrobe_sniff', { delaySec: 0.42, gain: 0.92 });
  }

  /** 衣柜被抓破：铁件崩裂 + 冲击 + 撞门 + 尖啸 + 高频耳鸣长尾。 */
  public playWardrobeBreach(): void {
    this.playSample('locked_iron_rattle', { gain: 0.8 });
    this.playSample('horror_sub_impact', { delaySec: 0.05, gain: 1.0 });
    this.playSample('door_thud_behind', { delaySec: 0.14, gain: 0.78 });
    this.playSample('opera_shriek_stinger', { delaySec: 0.06, playbackRate: 1.14, gain: 0.72 });
    this.playSample('cardiac_flatline', {
      delaySec: 0.14,
      offsetSec: 0.18,
      durationSec: 2.1,
      playbackRate: 1.48,
      gain: 0.34,
      fadeInSec: 0.12,
      fadeOutSec: 0.75,
    });
  }

  /** 对讲机开 / 关静噪。 */
  public playWalkieSquelch(open: boolean): void {
    this.playSample('walkie_squelch', {
      durationSec: open ? 0.24 : 0.14,
      playbackRate: open ? 1.04 : 0.88,
      gain: open ? 0.64 : 0.46,
      fadeOutSec: 0.03,
    });
  }

  /** 红笔批注划写。 */
  public playRedPenScratch(): void {
    this.playSample('red_pen_scratch', { gain: 0.72 });
  }

  /** 序章 3D 贴脸跳吓：三段式编排（吱呀+低语 → 尖啸+急步 → 冲击+惊悸双拍+耳鸣长尾）。 */
  public playPrologue3DJumpScare(): void {
    // 0.00s：门轴吱呀 + 贴耳低语
    this.playSample('door_creak', { durationSec: 0.36, gain: 0.7, playbackRate: 1.12, fadeOutSec: 0.08 });
    this.playSample('ghost_whisper', { durationSec: 0.36, gain: 0.52 });

    // 0.26s：戏腔尖啸 + 5 声急促逼近脚步
    this.playSample('opera_shriek_stinger', {
      delaySec: 0.26,
      durationSec: 0.72,
      playbackRate: 1.18,
      gain: 0.92,
    });
    [0.26, 0.37, 0.47, 0.57, 0.66].forEach((delaySec, idx) => {
      this.playSample('footstep_concrete', {
        delaySec,
        gain: 0.56 + idx * 0.08,
        playbackRate: 1.24,
      });
    });

    // 0.76s：低频冲击 + 惊悸双拍 + 高频耳鸣长尾
    this.playSample('horror_sub_impact', { delaySec: 0.76, gain: 1.0 });
    this.playSample('heartbeat_lub', { delaySec: 0.92, gain: 0.78 });
    this.playSample('heartbeat_dub', { delaySec: 1.09, gain: 0.64 });
    this.playSample('cardiac_flatline', {
      delaySec: 0.79,
      offsetSec: 0.18,
      durationSec: 1.35,
      playbackRate: 1.45,
      gain: 0.32,
      fadeInSec: 0.12,
      fadeOutSec: 0.55,
    });
  }

  /** 录像带推入 VCR 仓口机械咬合声（CC0 真实录音）。 */
  public playVcrInsert(): void {
    this.playSample('vcr_insert', { gain: 0.88 });
  }

  /** 按下 VCR 弹仓按钮退带声（CC0 真实录音）。 */
  public playVcrEject(): void {
    this.playSample('vcr_eject', { gain: 0.88 });
  }

  /** 录像带滑入牛皮纸套盒 / 轻放木桌声（CC0 真实录音）。 */
  public playVcrWrapCase(): void {
    this.playSample('vcr_wrap_case', { gain: 0.84 });
  }

  /** 短促录像带机械倒带声（CC0 真实录音）。 */
  public playVcrRewind(): void {
    this.playSample('vcr_rewind', { gain: 0.86 });
  }
}

export const ambientAudio = new CorridorAmbientAudio();
