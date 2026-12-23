import type { FloorZoneId } from '../utils/floorLayout';
import {
  computeFootstepPitchScale,
  pickRandomFootstep,
  type FootstepVariant,
} from '../utils/footstepEngine';
import type { HorrorTriggerType } from '../utils/horrorTriggers';

const TITLE_BGM_URL = new URL('../assets/audio/title_bgm_404.mp3', import.meta.url).href;
const TITLE_BGM_TARGET_GAIN = 0.34;

/**
 * Procedural Web Audio soundscape & sudden horror sting synthesizer:
 * - 50Hz AC transformer hum (corridor electric meter box)
 * - Subtle high-frequency tungsten bulb buzz
 * - Mechanical iron-shell flashlight switch click
 * - Heavy corridor footstep stomp (wakes sound-activated light)
 * - Wooden clipboard paper rustle
 * - Sudden horror stings (sub-bass impact, metallic door slam, distorted opera screech, electric arc)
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
  private humOsc: OscillatorNode | null = null;
  private buzzOsc: OscillatorNode | null = null;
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
      this.ambientGain.gain.value = 0.0001;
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
    this.ensureContext();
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

    const now = ctx.currentTime;
    this.ambientGain.gain.cancelScheduledValues(now);
    this.ambientGain.gain.setTargetAtTime(0.24, now, 0.35);

    const hum = ctx.createOscillator();
    const humGain = ctx.createGain();
    hum.type = 'sawtooth';
    hum.frequency.value = 50;
    const humFilter = ctx.createBiquadFilter();
    humFilter.type = 'lowpass';
    humFilter.frequency.value = 130;
    humGain.gain.value = 0.24;
    hum.connect(humFilter);
    humFilter.connect(humGain);
    humGain.connect(this.ambientGain);
    hum.start();
    this.humOsc = hum;

    const buzz = ctx.createOscillator();
    const buzzGain = ctx.createGain();
    buzz.type = 'triangle';
    buzz.frequency.value = 100.4;
    buzzGain.gain.value = 0.06;
    buzz.connect(buzzGain);
    buzzGain.connect(this.ambientGain);
    buzz.start();
    this.buzzOsc = buzz;
  }

  public stop(): void {
    for (const listener of this.stopListeners) listener();
    if (!this.running || !this.ctx || !this.ambientGain) return;
    this.running = false;
    const now = this.ctx.currentTime;
    this.ambientGain.gain.cancelScheduledValues(now);
    this.ambientGain.gain.setTargetAtTime(0.0001, now, 0.12);
    const hum = this.humOsc;
    const buzz = this.buzzOsc;
    this.humOsc = null;
    this.buzzOsc = null;
    setTimeout(() => {
      try {
        hum?.stop();
        buzz?.stop();
      } catch {
        // Ignore already stopped oscillators
      }
    }, 260);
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

  private fadeOutTitleInstance(
    inst: { source: AudioBufferSourceNode; gain: GainNode },
    fadeOutSec: number
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const fade = Math.max(0.05, fadeOutSec);
    inst.gain.gain.cancelScheduledValues(now);
    inst.gain.gain.setValueAtTime(Math.max(0.0001, inst.gain.gain.value), now);
    inst.gain.gain.linearRampToValueAtTime(0.0001, now + fade);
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

  /** Smoothly fades in the looping 404 horror menu track under masterGain. */
  public startTitleBgm(fadeInSec = 1.4): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.titleBgmGain) return;
    if (this.titleBgmWanted) return;

    this.titleBgmWanted = true;
    const gen = ++this.titleBgmGeneration;

    void this.loadTitleBgmBuffer(ctx).then((buffer) => {
      if (
        !buffer ||
        !this.titleBgmWanted ||
        gen !== this.titleBgmGeneration ||
        !this.ctx ||
        !this.titleBgmGain
      ) {
        return;
      }

      if (this.titleBgmActive) {
        this.fadeOutTitleInstance(this.titleBgmActive, 0.2);
        this.titleBgmActive = null;
      }

      const activeCtx = this.ctx;
      const now = activeCtx.currentTime;
      const instanceGain = activeCtx.createGain();
      instanceGain.gain.setValueAtTime(0.0001, now);
      instanceGain.gain.linearRampToValueAtTime(1.0, now + Math.max(0.08, fadeInSec));
      instanceGain.connect(this.titleBgmGain);

      const source = activeCtx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(instanceGain);
      source.start(now);

      this.titleBgmActive = { source, gain: instanceGain };
    });
  }

  /** Smoothly fades out the title menu track (used when entering gameplay or toggling off). */
  public stopTitleBgm(fadeOutSec = 1.2): void {
    this.titleBgmWanted = false;
    this.titleBgmGeneration += 1;
    if (!this.titleBgmActive) return;
    const inst = this.titleBgmActive;
    this.titleBgmActive = null;
    this.fadeOutTitleInstance(inst, fadeOutSec);
  }

  public playFlashlightClick(on: boolean): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(on ? 880 : 620, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.035);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  public playStomp(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.22);
    gain.gain.setValueAtTime(0.45, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  public playPaperFlip(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const bufferSize = Math.floor(ctx.sampleRate * 0.09);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1400;
    const gain = ctx.createGain();
    gain.gain.value = 0.16;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    src.start();
  }

  /**
   * Sudden procedural horror audio sting tailored to each folklore anomaly type.
   */
  public playHorrorTrigger(type: HorrorTriggerType): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;

    // 1. Sub-bass horror thud (shared visceral foundation across all scares)
    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(108, now);
    subOsc.frequency.exponentialRampToValueAtTime(26, now + 0.55);
    subGain.gain.setValueAtTime(0.65, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
    subOsc.connect(subGain);
    subGain.connect(this.sfxGain);
    subOsc.start(now);
    subOsc.stop(now + 0.76);

    // 2. Event-specific eerie signature layer
    if (type === 'red_light_surge') {
      // Dissonant minor-second brass/wire screech + sharp glass-bulb snap
      [277.18, 293.66, 554.37].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = i === 2 ? 'sawtooth' : 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.92, now + 1.15);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.16, now + 0.03);
        g.gain.exponentialRampToValueAtTime(0.001, now + 1.25);
        const lp = ctx.createBiquadFilter();
        lp.type = 'bandpass';
        lp.frequency.value = 920;
        lp.Q.value = 2.4;
        osc.connect(lp);
        lp.connect(g);
        g.connect(this.sfxGain!);
        osc.start(now);
        osc.stop(now + 1.3);
      });
    } else if (type === 'door_404_hands') {
      // Heavy metallic door slam + 3 rapid muffled knocks on steel frame
      this.spawnNoiseBurst(ctx, now, 0.24, 340, 0.52);
      [0.24, 0.42, 0.59].forEach((offset) => {
        const knockOsc = ctx.createOscillator();
        const kGain = ctx.createGain();
        knockOsc.type = 'triangle';
        knockOsc.frequency.setValueAtTime(185, now + offset);
        knockOsc.frequency.exponentialRampToValueAtTime(62, now + offset + 0.08);
        kGain.gain.setValueAtTime(0.38, now + offset);
        kGain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.11);
        knockOsc.connect(kGain);
        kGain.connect(this.sfxGain!);
        knockOsc.start(now + offset);
        knockOsc.stop(now + offset + 0.12);
      });
    } else if (type === 'opera_whisper_flicker') {
      // Distorted vintage radio Peking-opera tremolo cry + tape static burst
      this.spawnNoiseBurst(ctx, now, 0.45, 2200, 0.24);
      const voice = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const vGain = ctx.createGain();
      const bp = ctx.createBiquadFilter();
      voice.type = 'sawtooth';
      voice.frequency.setValueAtTime(640, now + 0.05);
      voice.frequency.linearRampToValueAtTime(790, now + 0.35);
      voice.frequency.linearRampToValueAtTime(590, now + 1.2);
      lfo.frequency.value = 8.5;
      lfoGain.gain.value = 22;
      lfo.connect(lfoGain);
      lfoGain.connect(voice.frequency);
      bp.type = 'bandpass';
      bp.frequency.value = 1350;
      bp.Q.value = 4.2;
      vGain.gain.setValueAtTime(0.001, now + 0.04);
      vGain.gain.linearRampToValueAtTime(0.22, now + 0.12);
      vGain.gain.exponentialRampToValueAtTime(0.001, now + 1.45);
      voice.connect(bp);
      bp.connect(vGain);
      vGain.connect(this.sfxGain);
      voice.start(now + 0.04);
      lfo.start(now + 0.04);
      voice.stop(now + 1.5);
      lfo.stop(now + 1.5);
    } else if (type === 'meter_arc_jolt') {
      // High-voltage electrical arc crackle + harsh 150Hz buzz surge
      this.spawnNoiseBurst(ctx, now, 0.16, 3600, 0.48);
      this.spawnNoiseBurst(ctx, now + 0.22, 0.12, 4200, 0.36);
      const arc = ctx.createOscillator();
      const aGain = ctx.createGain();
      arc.type = 'sawtooth';
      arc.frequency.setValueAtTime(150, now);
      arc.frequency.setValueAtTime(210, now + 0.14);
      arc.frequency.exponentialRampToValueAtTime(50, now + 0.65);
      aGain.gain.setValueAtTime(0.28, now);
      aGain.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
      arc.connect(aGain);
      aGain.connect(this.sfxGain);
      arc.start(now);
      arc.stop(now + 0.76);
    }
  }

  /**
   * Procedural double-beat ("lub-dub") heartbeat synthesizer.
   * Dynamically scales volume, chest-thump punch, and vascular ear-pressure whoosh with tension.
   */
  public playHeartbeatPulse(volume: number, tension: number, lubDubGapMs: number): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const clampedVol = Math.max(0.05, Math.min(1, volume));
    const t = Math.max(0, Math.min(1, tension));
    const gapSec = Math.max(0.11, Math.min(0.28, lubDubGapMs / 1000));

    // Shared warm lowpass filter for realistic muffled chest acoustics
    const bodyFilter = ctx.createBiquadFilter();
    bodyFilter.type = 'lowpass';
    bodyFilter.frequency.setValueAtTime(145 + t * 105, now);
    bodyFilter.Q.value = 1.6;
    bodyFilter.connect(this.sfxGain);

    // S1 ("Lub"): deeper, heavier ventricular thump
    const s1Osc = ctx.createOscillator();
    const s1Gain = ctx.createGain();
    s1Osc.type = 'sine';
    s1Osc.frequency.setValueAtTime(66 + t * 16, now);
    s1Osc.frequency.exponentialRampToValueAtTime(30, now + 0.145);
    s1Gain.gain.setValueAtTime(0.0001, now);
    s1Gain.gain.linearRampToValueAtTime(clampedVol * 0.78, now + 0.015);
    s1Gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.175);
    s1Osc.connect(s1Gain);
    s1Gain.connect(bodyFilter);
    s1Osc.start(now);
    s1Osc.stop(now + 0.19);

    // Subtle harmonic body knock layered onto S1 at higher tension
    if (t > 0.25) {
      const thumpOsc = ctx.createOscillator();
      const thumpGain = ctx.createGain();
      thumpOsc.type = 'triangle';
      thumpOsc.frequency.setValueAtTime(98 + t * 24, now);
      thumpOsc.frequency.exponentialRampToValueAtTime(42, now + 0.09);
      thumpGain.gain.setValueAtTime(0.0001, now);
      thumpGain.gain.linearRampToValueAtTime(clampedVol * t * 0.28, now + 0.01);
      thumpGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.11);
      thumpOsc.connect(thumpGain);
      thumpGain.connect(bodyFilter);
      thumpOsc.start(now);
      thumpOsc.stop(now + 0.12);
    }

    // S2 ("Dub"): tighter, slightly higher valve closure beat
    const s2Start = now + gapSec;
    const s2Osc = ctx.createOscillator();
    const s2Gain = ctx.createGain();
    s2Osc.type = 'sine';
    s2Osc.frequency.setValueAtTime(84 + t * 18, s2Start);
    s2Osc.frequency.exponentialRampToValueAtTime(38, s2Start + 0.105);
    s2Gain.gain.setValueAtTime(0.0001, s2Start);
    s2Gain.gain.linearRampToValueAtTime(clampedVol * 0.56, s2Start + 0.012);
    s2Gain.gain.exponentialRampToValueAtTime(0.0008, s2Start + 0.135);
    s2Osc.connect(s2Gain);
    s2Gain.connect(bodyFilter);
    s2Osc.start(s2Start);
    s2Osc.stop(s2Start + 0.15);

    // High-tension suffocating blood-rush whoosh in ears when dread rises above 0.52
    if (t > 0.52) {
      const rushGain = (t - 0.52) * clampedVol * 0.24;
      this.spawnNoiseBurst(ctx, now + 0.01, 0.2, 170 + t * 80, rushGain);
    }
  }

  /**
   * Subtle disorienting static & detuned tinnitus shimmer when darkness hallucinations distort vision.
   */
  public playHallucinationDistortion(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    this.spawnNoiseBurst(ctx, now, 0.36, 2600, 0.14);

    [418, 431].forEach((freq) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.88, now + 0.65);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.055, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.72);
      osc.connect(gain);
      gain.connect(this.sfxGain!);
      osc.start(now);
      osc.stop(now + 0.76);
    });
  }

  /**
   * Tactile metallic battery-compartment snap + brief warm brass confirm tone when picking up a battery.
   */
  public playBatteryPickup(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    // Spring-clip click
    const clickOsc = ctx.createOscillator();
    const clickGain = ctx.createGain();
    clickOsc.type = 'square';
    clickOsc.frequency.setValueAtTime(540, now);
    clickOsc.frequency.exponentialRampToValueAtTime(190, now + 0.04);
    clickGain.gain.setValueAtTime(0.16, now);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    clickOsc.connect(clickGain);
    clickGain.connect(this.sfxGain);
    clickOsc.start(now);
    clickOsc.stop(now + 0.06);

    // Subtle rising brass confirmation chime
    [440, 659.25].forEach((freq, idx) => {
      const start = now + 0.045 + idx * 0.075;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(0.14, start + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.22);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(start);
      osc.stop(start + 0.24);
    });
  }

  /**
   * Dying-filament electrical sputter + brittle contact crackle + subtle hollow low-voltage chirp
   * played at accelerating intervals when flashlight charge drops below 15%.
   */
  public playLowBatteryWarning(severity: number = 0.5): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const s = Math.max(0, Math.min(1, severity));

    // 1. Short brittle tungsten contact crackle burst
    this.spawnNoiseBurst(ctx, now, 0.055 + s * 0.03, 2900 + s * 800, 0.13 + s * 0.09);
    if (s > 0.35) {
      this.spawnNoiseBurst(ctx, now + 0.085, 0.04, 3400, 0.1 + s * 0.06);
    }

    // 2. Subtle tense low-voltage double chirp / dying relay tick
    const baseFreq = 860 + s * 220;
    [0, 0.11].forEach((offset, idx) => {
      const start = now + offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const bp = ctx.createBiquadFilter();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(idx === 0 ? baseFreq : baseFreq * 0.78, start);
      osc.frequency.exponentialRampToValueAtTime(
        idx === 0 ? baseFreq * 0.84 : baseFreq * 0.62,
        start + 0.075
      );
      bp.type = 'bandpass';
      bp.frequency.value = baseFreq;
      bp.Q.value = 3.2;

      const peak = (idx === 0 ? 0.095 : 0.075) * (0.7 + s * 0.65);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(peak, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0008, start + 0.09);

      osc.connect(bp);
      bp.connect(gain);
      gain.connect(this.sfxGain!);
      osc.start(start);
      osc.stop(start + 0.1);
    });
  }

  /**
   * Hollow tungsten filament sputter & dead-switch click when flashlight battery hits 0%.
   */
  public playBatteryDepleted(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(310, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.26);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  /**
   * Randomizes and plays a procedural corridor footstep between 'concrete floor',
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

  /**
   * Synthesizes a specific corridor footstep surface sound effect with organic pitch variation.
   */
  public playFootstepVariant(variant: FootstepVariant, pitchScale = 1): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const p = Math.max(0.85, Math.min(1.15, pitchScale));

    if (variant === 'concrete floor') {
      // Crisp hard heel tap on 1999 terrazzo concrete + brief gritty scuff
      const tapOsc = ctx.createOscillator();
      const tapGain = ctx.createGain();
      tapOsc.type = 'triangle';
      tapOsc.frequency.setValueAtTime(148 * p, now);
      tapOsc.frequency.exponentialRampToValueAtTime(46 * p, now + 0.072);
      tapGain.gain.setValueAtTime(0.0001, now);
      tapGain.gain.linearRampToValueAtTime(0.24, now + 0.008);
      tapGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.088);
      tapOsc.connect(tapGain);
      tapGain.connect(this.sfxGain);
      tapOsc.start(now);
      tapOsc.stop(now + 0.095);

      this.spawnNoiseBurst(ctx, now + 0.004, 0.068, 2150 * p, 0.14);
    } else if (variant === 'damp floor') {
      // Muted wet-sole thud + squelchy mid-high condensation slap
      const thudOsc = ctx.createOscillator();
      const thudGain = ctx.createGain();
      thudOsc.type = 'sine';
      thudOsc.frequency.setValueAtTime(112 * p, now);
      thudOsc.frequency.exponentialRampToValueAtTime(40 * p, now + 0.095);
      thudGain.gain.setValueAtTime(0.0001, now);
      thudGain.gain.linearRampToValueAtTime(0.22, now + 0.01);
      thudGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.11);
      thudOsc.connect(thudGain);
      thudGain.connect(this.sfxGain);
      thudOsc.start(now);
      thudOsc.stop(now + 0.12);

      // Sweeping resonant wet surface slap
      const len = Math.max(1, Math.floor(ctx.sampleRate * 0.115));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.3);
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(820 * p, now);
      bp.frequency.exponentialRampToValueAtTime(1920 * p, now + 0.095);
      bp.Q.value = 3.2;
      const wetGain = ctx.createGain();
      wetGain.gain.setValueAtTime(0.001, now);
      wetGain.gain.linearRampToValueAtTime(0.22, now + 0.018);
      wetGain.gain.exponentialRampToValueAtTime(0.001, now + 0.115);
      src.connect(bp);
      bp.connect(wetGain);
      wetGain.connect(this.sfxGain);
      src.start(now);
    } else if (variant === 'distant creak') {
      // Soft floor step followed by an eerie delayed distant wooden/iron corridor creak
      const stepOsc = ctx.createOscillator();
      const stepGain = ctx.createGain();
      stepOsc.type = 'sine';
      stepOsc.frequency.setValueAtTime(118 * p, now);
      stepOsc.frequency.exponentialRampToValueAtTime(44 * p, now + 0.07);
      stepGain.gain.setValueAtTime(0.16, now);
      stepGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.085);
      stepOsc.connect(stepGain);
      stepGain.connect(this.sfxGain);
      stepOsc.start(now);
      stepOsc.stop(now + 0.09);

      const creakStart = now + 0.075;
      const creakOsc = ctx.createOscillator();
      const creakLfo = ctx.createOscillator();
      const creakLfoGain = ctx.createGain();
      const creakFilter = ctx.createBiquadFilter();
      const creakGain = ctx.createGain();

      creakOsc.type = 'sawtooth';
      creakOsc.frequency.setValueAtTime(285 * p, creakStart);
      creakOsc.frequency.linearRampToValueAtTime(445 * p, creakStart + 0.14);
      creakOsc.frequency.exponentialRampToValueAtTime(235 * p, creakStart + 0.34);

      creakLfo.frequency.value = 26;
      creakLfoGain.gain.value = 18;
      creakLfo.connect(creakLfoGain);
      creakLfoGain.connect(creakOsc.frequency);

      creakFilter.type = 'bandpass';
      creakFilter.frequency.value = 680 * p;
      creakFilter.Q.value = 5.4;

      creakGain.gain.setValueAtTime(0.0001, creakStart);
      creakGain.gain.linearRampToValueAtTime(0.11, creakStart + 0.06);
      creakGain.gain.exponentialRampToValueAtTime(0.0008, creakStart + 0.36);

      creakOsc.connect(creakFilter);
      creakFilter.connect(creakGain);
      creakGain.connect(this.sfxGain);
      creakOsc.start(creakStart);
      creakLfo.start(creakStart);
      creakOsc.stop(creakStart + 0.38);
      creakLfo.stop(creakStart + 0.38);
    }
  }

  /**
   * Cold, damp ragged throat rattle & distant female ghost breath whisper when spotted.
   */
  public playGhostWhisper(intensity = 0.7): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const lvl = Math.max(0.25, Math.min(1, intensity));

    // 1. Breathy wet air hiss sweeping through narrow resonant formant filter
    const dur = 1.05;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const rattle = 0.55 + 0.45 * Math.sin(i * 0.018);
      data[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * t) * rattle;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;

    const formant = ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.frequency.setValueAtTime(1180, now);
    formant.frequency.exponentialRampToValueAtTime(680, now + dur);
    formant.Q.value = 5.6;

    const hissGain = ctx.createGain();
    hissGain.gain.setValueAtTime(0.001, now);
    hissGain.gain.linearRampToValueAtTime(0.28 * lvl, now + 0.14);
    hissGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(formant);
    formant.connect(hissGain);
    hissGain.connect(this.sfxGain);
    src.start(now);

    // 2. Eerie dry croaking vocal-cord undertone (classic East Asian Onryo rattle)
    const croak = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const cFilter = ctx.createBiquadFilter();
    const cGain = ctx.createGain();

    croak.type = 'sawtooth';
    croak.frequency.setValueAtTime(132, now);
    croak.frequency.exponentialRampToValueAtTime(84, now + 0.85);
    lfo.frequency.value = 24;
    lfoGain.gain.value = 34;
    lfo.connect(lfoGain);
    lfoGain.connect(croak.frequency);

    cFilter.type = 'bandpass';
    cFilter.frequency.value = 520;
    cFilter.Q.value = 3.8;

    cGain.gain.setValueAtTime(0.0001, now);
    cGain.gain.linearRampToValueAtTime(0.14 * lvl, now + 0.08);
    cGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.92);

    croak.connect(cFilter);
    cFilter.connect(cGain);
    cGain.connect(this.sfxGain);
    croak.start(now);
    lfo.start(now);
    croak.stop(now + 0.96);
    lfo.stop(now + 0.96);
  }

  /**
   * Sudden cardiac arrest flatline ECG monitor tone + heavy final chest collapse thud.
   */
  public playCardiacFlatline(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;

    // Final heavy sub-bass chest collapse thud
    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(86, now);
    thud.frequency.exponentialRampToValueAtTime(24, now + 0.42);
    thudGain.gain.setValueAtTime(0.72, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
    thud.connect(thudGain);
    thudGain.connect(this.sfxGain);
    thud.start(now);
    thud.stop(now + 0.56);

    // Clinical ECG monitor flatline continuous pure beep (~988 Hz) fading cleanly
    const flat = ctx.createOscillator();
    const flatGain = ctx.createGain();
    flat.type = 'sine';
    flat.frequency.setValueAtTime(988, now + 0.06);
    flatGain.gain.setValueAtTime(0.0001, now + 0.06);
    flatGain.gain.linearRampToValueAtTime(0.22, now + 0.12);
    flatGain.gain.setValueAtTime(0.2, now + 1.85);
    flatGain.gain.exponentialRampToValueAtTime(0.0008, now + 2.8);
    flat.connect(flatGain);
    flatGain.connect(this.sfxGain);
    flat.start(now + 0.06);
    flat.stop(now + 2.85);
  }

  /**
   * Short, chilling bone/neck-snap crack + cold breath hiss triggered when the player's
   * flashlight beam suddenly sweeps across the pale Onryo and she snaps her head to stare.
   */
  public playGhostBeamSnap(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    // Two rapid dry cervical-crack transients (0ms and +48ms)
    [0, 0.048].forEach((offset, idx) => {
      const start = now + offset;
      this.spawnNoiseBurst(ctx, start, 0.036, idx === 0 ? 1850 : 2450, idx === 0 ? 0.34 : 0.24);
      const pop = ctx.createOscillator();
      const popGain = ctx.createGain();
      pop.type = 'triangle';
      pop.frequency.setValueAtTime(idx === 0 ? 340 : 480, start);
      pop.frequency.exponentialRampToValueAtTime(75, start + 0.04);
      popGain.gain.setValueAtTime(idx === 0 ? 0.28 : 0.2, start);
      popGain.gain.exponentialRampToValueAtTime(0.001, start + 0.045);
      pop.connect(popGain);
      popGain.connect(this.sfxGain!);
      pop.start(start);
      pop.stop(start + 0.05);
    });

    // Sudden hollow cold-air intake hiss
    this.spawnNoiseBurst(ctx, now + 0.055, 0.32, 1180, 0.2);
  }

  /**
   * Brief (~110ms) high-voltage current cut + delicate high-frequency white-noise click cutoff
   * when the ghost instantaneously blink-vanishes, evoking an old bulb flickering out as she evaporates.
   */
  public playGhostBlinkVanish(): void {
    if (this.muted || this.masterVolume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;

    // 1. Short high-voltage ballast arc & sudden voltage sag cut (~95ms)
    const arcOsc = ctx.createOscillator();
    const arcFilter = ctx.createBiquadFilter();
    const arcGain = ctx.createGain();
    arcOsc.type = 'sawtooth';
    arcOsc.frequency.setValueAtTime(1480, now);
    arcOsc.frequency.exponentialRampToValueAtTime(165, now + 0.09);
    arcFilter.type = 'bandpass';
    arcFilter.frequency.setValueAtTime(2100, now);
    arcFilter.frequency.exponentialRampToValueAtTime(680, now + 0.09);
    arcFilter.Q.value = 1.8;
    arcGain.gain.setValueAtTime(0.001, now);
    arcGain.gain.linearRampToValueAtTime(0.16, now + 0.012);
    arcGain.gain.setValueAtTime(0.13, now + 0.072);
    arcGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.098);
    arcOsc.connect(arcFilter);
    arcFilter.connect(arcGain);
    arcGain.connect(this.sfxGain);
    arcOsc.start(now);
    arcOsc.stop(now + 0.102);

    // Subtle low-end mains-drop thump before instant silence
    const sagOsc = ctx.createOscillator();
    const sagGain = ctx.createGain();
    sagOsc.type = 'triangle';
    sagOsc.frequency.setValueAtTime(112, now);
    sagOsc.frequency.exponentialRampToValueAtTime(42, now + 0.085);
    sagGain.gain.setValueAtTime(0.12, now);
    sagGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.092);
    sagOsc.connect(sagGain);
    sagGain.connect(this.sfxGain);
    sagOsc.start(now);
    sagOsc.stop(now + 0.096);

    // 2. Delicate high-frequency white-noise filament crackle (0..32ms) + dry cutoff click (88..110ms)
    const spawnHighCutClick = (start: number, duration: number, cutoffHz: number, peak: number): void => {
      const len = Math.max(1, Math.floor(ctx.sampleRate * duration));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = cutoffHz;
      hp.Q.value = 0.9;
      const g = ctx.createGain();
      g.gain.setValueAtTime(peak, start);
      g.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      src.connect(hp);
      hp.connect(g);
      g.connect(this.sfxGain!);
      src.start(start);
    };

    spawnHighCutClick(now, 0.032, 3800, 0.12);
    spawnHighCutClick(now + 0.088, 0.022, 4600, 0.15);
  }

  /** Three resonant knocks on a hollow 1999 iron security gate & wooden inner door. */
  public playKnockDoor(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    [0, 0.22, 0.44].forEach((offset, idx) => {
      const t = now + offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(195 - idx * 8, t);
      osc.frequency.exponentialRampToValueAtTime(68, t + 0.085);
      gain.gain.setValueAtTime(0.36, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      osc.connect(gain);
      gain.connect(this.sfxGain!);
      osc.start(t);
      osc.stop(t + 0.12);
      this.spawnNoiseBurst(ctx, t, 0.045, 760, 0.18);
    });
  }

  /** Muffled elderly dry double-cough heard through a locked security door (Rule 5 verification). */
  public playCoughBehindDoor(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    [0.52, 0.86].forEach((offset, idx) => {
      const t = now + offset;
      this.spawnNoiseBurst(ctx, t, 0.16, idx === 0 ? 540 : 480, 0.24);
      const rasp = ctx.createOscillator();
      const filt = ctx.createBiquadFilter();
      const g = ctx.createGain();
      rasp.type = 'sawtooth';
      rasp.frequency.setValueAtTime(idx === 0 ? 158 : 142, t);
      rasp.frequency.exponentialRampToValueAtTime(88, t + 0.14);
      filt.type = 'bandpass';
      filt.frequency.value = 520;
      filt.Q.value = 3.2;
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.14, t + 0.025);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      rasp.connect(filt);
      filt.connect(g);
      g.connect(this.sfxGain!);
      rasp.start(t);
      rasp.stop(t + 0.16);
    });
  }

  /** Dull wooden door-handle rattle when pressing [E] on a locked fake wooden residential door. */
  public playWoodDoorLockedRattle(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    // Brass latch click + heavy hollow wood frame stop
    [0, 0.11].forEach((offset, idx) => {
      const t = now + offset;
      this.spawnNoiseBurst(ctx, t, 0.04, 1450 - idx * 240, 0.18);
      const wood = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      wood.type = 'triangle';
      wood.frequency.setValueAtTime(145 - idx * 22, t);
      wood.frequency.exponentialRampToValueAtTime(52, t + 0.09);
      lp.type = 'lowpass';
      lp.frequency.value = 420;
      g.gain.setValueAtTime(0.28, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      wood.connect(lp);
      lp.connect(g);
      g.connect(this.sfxGain!);
      wood.start(t);
      wood.stop(t + 0.11);
    });
  }

  /** Three slower, deeper muffled knocks answering back from the inside of a wooden door. */
  public playKnockBackBehindDoor(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    [0, 0.42, 0.86].forEach((offset, idx) => {
      const t = now + offset;
      const osc = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(132 - idx * 7, t);
      osc.frequency.exponentialRampToValueAtTime(44, t + 0.13);
      lp.type = 'lowpass';
      lp.frequency.value = 340;
      gain.gain.setValueAtTime(0.42, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(lp);
      lp.connect(gain);
      gain.connect(this.sfxGain!);
      osc.start(t);
      osc.stop(t + 0.17);
      this.spawnNoiseBurst(ctx, t, 0.06, 380, 0.22);
    });
  }

  /** Muffled low breath followed by a sudden heavy slam/thud against the inside of the wooden door. */
  public playDoorThudBehindDoor(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    // Brief muffled breath right behind the peephole
    this.spawnNoiseBurst(ctx, now, 0.24, 460, 0.14);
    // Heavy hollow wooden door body impact 240ms later
    const t = now + 0.24;
    const thud = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(118, t);
    thud.frequency.exponentialRampToValueAtTime(34, t + 0.26);
    lp.type = 'lowpass';
    lp.frequency.value = 280;
    g.gain.setValueAtTime(0.58, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    thud.connect(lp);
    lp.connect(g);
    g.connect(this.sfxGain!);
    thud.start(t);
    thud.stop(t + 0.32);
    // Secondary wood frame rattle
    this.spawnNoiseBurst(ctx, t, 0.12, 420, 0.34);
    this.spawnNoiseBurst(ctx, t + 0.08, 0.09, 680, 0.16);
  }

  /** Hurried muffled slippers/footsteps retreating away from the inside of the door. */
  public playFootstepsRetreatBehindDoor(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    const steps = [0, 0.19, 0.39, 0.62, 0.88];
    steps.forEach((offset, idx) => {
      const t = now + offset;
      const decay = Math.max(0.22, 1 - idx * 0.18);
      // Muffled sole shuffle + floor thump
      this.spawnNoiseBurst(ctx, t, 0.085, 520 - idx * 35, 0.18 * decay);
      const step = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      step.type = 'sine';
      step.frequency.setValueAtTime(98 - idx * 5, t);
      step.frequency.exponentialRampToValueAtTime(42, t + 0.075);
      lp.type = 'lowpass';
      lp.frequency.value = 260;
      g.gain.setValueAtTime(0.22 * decay, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      step.connect(lp);
      lp.connect(g);
      g.connect(this.sfxGain!);
      step.start(t);
      step.stop(t + 0.1);
    });
  }

  /** Faint muffled 1990s AM radio static/opera hum abruptly killed by a sharp switch click. */
  public playRadioCutoffBehindDoor(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    // 0.48s of faint tinny AM static + thin high-pitched opera harmonic, abruptly gated off
    this.spawnNoiseBurst(ctx, now, 0.46, 1380, 0.12);
    const tone = ctx.createOscillator();
    const bp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    tone.type = 'sawtooth';
    tone.frequency.setValueAtTime(590, now);
    tone.frequency.linearRampToValueAtTime(645, now + 0.24);
    tone.frequency.linearRampToValueAtTime(610, now + 0.45);
    bp.type = 'bandpass';
    bp.frequency.value = 1150;
    bp.Q.value = 4.5;
    g.gain.setValueAtTime(0.055, now);
    g.gain.setValueAtTime(0.055, now + 0.44);
    g.gain.linearRampToValueAtTime(0.0001, now + 0.465);
    tone.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain!);
    tone.start(now);
    tone.stop(now + 0.48);
    // Sharp rotary/toggle radio switch click cutting the sound dead
    this.spawnNoiseBurst(ctx, now + 0.47, 0.025, 2400, 0.24);
  }

  /** Dry fingernails slowly scraping down the painted wooden door leaf from inside. */
  public playScratchBehindDoor(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    [0, 0.44, 0.88].forEach((offset, idx) => {
      const t = now + offset;
      this.spawnNoiseBurst(ctx, t, 0.28, 1650 + idx * 180, 0.14);
      const rasp = ctx.createOscillator();
      const bp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      rasp.type = 'sawtooth';
      rasp.frequency.setValueAtTime(420 + idx * 35, t);
      rasp.frequency.linearRampToValueAtTime(280, t + 0.26);
      bp.type = 'bandpass';
      bp.frequency.value = 1480;
      bp.Q.value = 5.5;
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.075, t + 0.05);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      rasp.connect(bp);
      bp.connect(g);
      g.connect(this.sfxGain!);
      rasp.start(t);
      rasp.stop(t + 0.3);
    });
  }

  /** Cold metallic deadbolt/latch sliding shut from behind the door after a beat of silence. */
  public playDeadboltClickBehindDoor(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    // Slide + solid bolt engagement clack
    this.spawnNoiseBurst(ctx, now, 0.045, 2100, 0.16);
    const clack = ctx.createOscillator();
    const g = ctx.createGain();
    clack.type = 'square';
    clack.frequency.setValueAtTime(340, now + 0.06);
    clack.frequency.exponentialRampToValueAtTime(125, now + 0.11);
    g.gain.setValueAtTime(0.16, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.125);
    clack.connect(g);
    g.connect(this.sfxGain!);
    clack.start(now + 0.06);
    clack.stop(now + 0.13);
    this.spawnNoiseBurst(ctx, now + 0.06, 0.04, 1750, 0.22);
  }

  /** Crisp pencil/pen checkmark scratch on wooden clipboard when signing a verified meter. */
  public playSignCheck(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    this.spawnNoiseBurst(ctx, now, 0.06, 2200, 0.15);
    this.spawnNoiseBurst(ctx, now + 0.065, 0.11, 2650, 0.18);
    const chime = ctx.createOscillator();
    const g = ctx.createGain();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(520, now + 0.08);
    chime.frequency.exponentialRampToValueAtTime(660, now + 0.19);
    g.gain.setValueAtTime(0.08, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    chime.connect(g);
    g.connect(this.sfxGain);
    chime.start(now + 0.08);
    chime.stop(now + 0.26);
  }

  /** Harsh electrical violation buzz + sub-bass jolt when breaking a clipboard rule. */
  public playRuleViolationBuzz(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    const buzz = ctx.createOscillator();
    const g = ctx.createGain();
    buzz.type = 'sawtooth';
    buzz.frequency.setValueAtTime(112, now);
    buzz.frequency.exponentialRampToValueAtTime(64, now + 0.42);
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 540;
    buzz.connect(lp);
    lp.connect(g);
    g.connect(this.sfxGain);
    buzz.start(now);
    buzz.stop(now + 0.46);
    this.spawnNoiseBurst(ctx, now, 0.22, 1300, 0.24);
  }

  /** Rhythmic ascending stairwell concrete footsteps played during floor ascent. */
  public playStairAscend(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    [0, 0.26, 0.52, 0.78].forEach((offset, i) => {
      const t = now + offset;
      const thud = ctx.createOscillator();
      const g = ctx.createGain();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(125 + i * 7, t);
      thud.frequency.exponentialRampToValueAtTime(42, t + 0.09);
      g.gain.setValueAtTime(0.26 * (1 - i * 0.12), t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      thud.connect(g);
      g.connect(this.sfxGain!);
      thud.start(t);
      thud.stop(t + 0.12);
      this.spawnNoiseBurst(ctx, t, 0.05, 920, 0.12);
    });
  }

  /** Old wooden/iron room door hinge creak on opening or latching shut. */
  public playDoorCreak(opening: boolean): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoG = ctx.createGain();
    const filt = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(opening ? 260 : 390, now);
    osc.frequency.linearRampToValueAtTime(opening ? 480 : 210, now + 0.28);
    lfo.frequency.value = 32;
    lfoG.gain.value = 16;
    lfo.connect(lfoG);
    lfoG.connect(osc.frequency);
    filt.type = 'bandpass';
    filt.frequency.value = 720;
    filt.Q.value = 4.5;
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.14, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    osc.connect(filt);
    filt.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    lfo.start(now);
    osc.stop(now + 0.36);
    lfo.stop(now + 0.36);

    if (!opening) {
      // Heavy wooden latch thud
      const thud = ctx.createOscillator();
      const tg = ctx.createGain();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(110, now + 0.24);
      thud.frequency.exponentialRampToValueAtTime(38, now + 0.34);
      tg.gain.setValueAtTime(0.28, now + 0.24);
      tg.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      thud.connect(tg);
      tg.connect(this.sfxGain);
      thud.start(now + 0.24);
      thud.stop(now + 0.38);
    }
  }

  /**
   * 楼层过渡「推开防火门」底层氛围：低频呼吸 / 细耳鸣 / 钢筋楼体低鸣。
   * 与 ambient 常驻底噪区分，只在 1.5~2.5s 的推门演出期间存在。
   */
  public playDoorTransitionBed(durationSec: number): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const sfx = this.sfxGain;
    const now = ctx.currentTime;
    const dur = Math.max(0.4, durationSec);

    // 1) 呼吸底噪：循环白噪 → 低通 → 缓慢起伏的音量 LFO
    const noiseLen = Math.max(1, Math.floor(ctx.sampleRate * 1.4));
    const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const noiseData = noiseBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i += 1) {
      noiseData[i] = Math.random() * 2 - 1;
    }
    const breathSrc = ctx.createBufferSource();
    breathSrc.buffer = noiseBuf;
    breathSrc.loop = true;
    const breathLp = ctx.createBiquadFilter();
    breathLp.type = 'lowpass';
    breathLp.frequency.value = 150;
    breathLp.Q.value = 0.6;
    const breathGain = ctx.createGain();
    const breathLfo = ctx.createOscillator();
    const breathLfoGain = ctx.createGain();
    breathLfo.type = 'sine';
    breathLfo.frequency.value = 0.55;
    breathLfoGain.gain.value = 0.045;
    breathGain.gain.setValueAtTime(0.0001, now);
    breathGain.gain.linearRampToValueAtTime(0.075, now + 0.3);
    breathGain.gain.setValueAtTime(0.075, now + Math.max(0.31, dur - 0.35));
    breathGain.gain.exponentialRampToValueAtTime(0.0004, now + dur);
    breathLfo.connect(breathLfoGain);
    breathLfoGain.connect(breathGain.gain);
    breathSrc.connect(breathLp);
    breathLp.connect(breathGain);
    breathGain.connect(sfx);
    breathSrc.start(now);
    breathLfo.start(now);
    breathSrc.stop(now + dur + 0.05);
    breathLfo.stop(now + dur + 0.05);

    // 2) 极轻的细耳鸣，像耳膜在安静楼道里绷紧
    [2731, 2746].forEach((freq, i) => {
      const ring = ctx.createOscillator();
      const rg = ctx.createGain();
      ring.type = 'sine';
      ring.frequency.setValueAtTime(freq, now);
      rg.gain.setValueAtTime(0.0001, now);
      rg.gain.linearRampToValueAtTime(i === 0 ? 0.015 : 0.009, now + 0.18);
      rg.gain.setValueAtTime(i === 0 ? 0.015 : 0.009, now + Math.max(0.19, dur - 0.4));
      rg.gain.exponentialRampToValueAtTime(0.0004, now + dur - 0.05);
      ring.connect(rg);
      rg.connect(sfx);
      ring.start(now);
      ring.stop(now + dur);
    });

    // 3) 钢筋楼体的低鸣（两根不协和低频正弦，轻微颤抖）
    [47, 71.5].forEach((freq, i) => {
      const hum = ctx.createOscillator();
      const hg = ctx.createGain();
      hum.type = 'sine';
      hum.frequency.setValueAtTime(freq, now);
      hum.frequency.linearRampToValueAtTime(freq * 0.985, now + dur);
      hg.gain.setValueAtTime(0.0001, now);
      hg.gain.linearRampToValueAtTime(i === 0 ? 0.05 : 0.022, now + 0.4);
      hg.gain.exponentialRampToValueAtTime(0.0004, now + dur);
      hum.connect(hg);
      hg.connect(sfx);
      hum.start(now);
      hum.stop(now + dur);
    });
  }

  /** 「推开防火门」的门轴吱呀：低速扭转的金属呻吟，带不均匀的顿挫。 */
  public playFireDoorHinge(durationSec = 0.85): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const sfx = this.sfxGain;
    const now = ctx.currentTime;
    const dur = Math.max(0.3, durationSec);

    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const filt = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(96, now);
    osc.frequency.linearRampToValueAtTime(150, now + dur * 0.35);
    osc.frequency.setValueAtTime(132, now + dur * 0.42);
    osc.frequency.linearRampToValueAtTime(214, now + dur * 0.8);
    osc.frequency.linearRampToValueAtTime(186, now + dur);
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(21, now);
    lfo.frequency.linearRampToValueAtTime(13, now + dur);
    lfoGain.gain.value = 22;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(420, now);
    filt.frequency.linearRampToValueAtTime(760, now + dur);
    filt.Q.value = 5.2;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.085, now + 0.09);
    gain.gain.setValueAtTime(0.062, now + dur * 0.38);
    gain.gain.linearRampToValueAtTime(0.1, now + dur * 0.52);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + dur);
    osc.connect(filt);
    filt.connect(gain);
    gain.connect(sfx);
    osc.start(now);
    lfo.start(now);
    osc.stop(now + dur + 0.02);
    lfo.stop(now + dur + 0.02);

    // 门扇钢材被推动时的低频挤压声
    this.spawnNoiseBurst(ctx, now + 0.05, dur * 0.75, 260, 0.05);
  }

  /** 过渡中的一步落地：闷响 + 鞋底与水泥的摩擦。 */
  public playDoorTransitionStep(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const sfx = this.sfxGain;
    const now = ctx.currentTime;

    const thud = ctx.createOscillator();
    const gain = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(108, now);
    thud.frequency.exponentialRampToValueAtTime(38, now + 0.1);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    thud.connect(gain);
    gain.connect(sfx);
    thud.start(now);
    thud.stop(now + 0.14);

    this.spawnNoiseBurst(ctx, now + 0.01, 0.075, 780, 0.085);
  }

  /** 门扇缓缓合拢：锁舌入扣的咔哒 + 门框闷响。走 sfx 增益，受静音与主音量控制。 */
  public playDoorLatchClunk(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const sfx = this.sfxGain;
    const now = ctx.currentTime;

    // 金属锁舌咔哒
    const tick = ctx.createOscillator();
    const tickGain = ctx.createGain();
    tick.type = 'square';
    tick.frequency.setValueAtTime(1380, now);
    tick.frequency.exponentialRampToValueAtTime(260, now + 0.045);
    tickGain.gain.setValueAtTime(0.11, now);
    tickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    tick.connect(tickGain);
    tickGain.connect(sfx);
    tick.start(now);
    tick.stop(now + 0.06);

    // 关上时门框的低频闷响
    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(92, now + 0.03);
    thud.frequency.exponentialRampToValueAtTime(34, now + 0.2);
    thudGain.gain.setValueAtTime(0.24, now + 0.03);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    thud.connect(thudGain);
    thudGain.connect(sfx);
    thud.start(now + 0.03);
    thud.stop(now + 0.26);

    this.spawnNoiseBurst(ctx, now + 0.02, 0.09, 540, 0.1);
  }

  /** Metallic padlock chain rattle when trying a locked iron/404 door without its key. */
  public playLockedDoorRattle(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    [0, 0.09, 0.19].forEach((offset, i) => {
      const t = now + offset;
      this.spawnNoiseBurst(ctx, t, 0.055, 1950 + i * 320, 0.22);
      const clank = ctx.createOscillator();
      const g = ctx.createGain();
      clank.type = 'square';
      clank.frequency.setValueAtTime(240 + i * 35, t);
      clank.frequency.exponentialRampToValueAtTime(110, t + 0.05);
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
      clank.connect(g);
      g.connect(this.sfxGain!);
      clank.start(t);
      clank.stop(t + 0.065);
    });
  }

  /** Crisp vintage brass key jingle when picking up a room/electrical key. */
  public playKeyPickup(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    [1380, 1740, 2210].forEach((freq, i) => {
      const t = now + i * 0.055;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.06, t + 0.14);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.14, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  /** Heavy padlock bolt turn & metallic shackle snap when unlocking a chained door. */
  public playUnlockPadlock(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    this.spawnNoiseBurst(ctx, now, 0.07, 2400, 0.22);
    const snap = ctx.createOscillator();
    const g = ctx.createGain();
    snap.type = 'square';
    snap.frequency.setValueAtTime(620, now + 0.08);
    snap.frequency.exponentialRampToValueAtTime(170, now + 0.16);
    g.gain.setValueAtTime(0.22, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    snap.connect(g);
    g.connect(this.sfxGain);
    snap.start(now + 0.08);
    snap.stop(now + 0.2);
    this.playDoorCreak(true);
  }

  /** Heavy industrial knife-switch circuit breaker clunk + electrical power-up hum surge. */
  public playBreakerThrow(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    // Heavy steel lever clunk
    const clunk = ctx.createOscillator();
    const cg = ctx.createGain();
    clunk.type = 'triangle';
    clunk.frequency.setValueAtTime(220, now);
    clunk.frequency.exponentialRampToValueAtTime(48, now + 0.16);
    cg.gain.setValueAtTime(0.42, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    clunk.connect(cg);
    cg.connect(this.sfxGain);
    clunk.start(now);
    clunk.stop(now + 0.22);
    this.spawnNoiseBurst(ctx, now + 0.02, 0.12, 3200, 0.28);

    // Rising transformer power-restoration hum
    const hum = ctx.createOscillator();
    const hg = ctx.createGain();
    hum.type = 'sawtooth';
    hum.frequency.setValueAtTime(55, now + 0.1);
    hum.frequency.exponentialRampToValueAtTime(100, now + 0.68);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 320;
    hg.gain.setValueAtTime(0.001, now + 0.1);
    hg.gain.linearRampToValueAtTime(0.2, now + 0.26);
    hg.gain.exponentialRampToValueAtTime(0.001, now + 0.82);
    hum.connect(lp);
    lp.connect(hg);
    hg.connect(this.sfxGain);
    hum.start(now + 0.1);
    hum.stop(now + 0.85);
  }

  /** Wooden wardrobe shutter creak & muffled breath rush when slipping inside or exiting. */
  public playWardrobeToggle(entering: boolean): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    this.spawnNoiseBurst(ctx, now, 0.18, entering ? 480 : 680, 0.2);
    const wood = ctx.createOscillator();
    const g = ctx.createGain();
    wood.type = 'triangle';
    wood.frequency.setValueAtTime(entering ? 165 : 130, now + 0.06);
    wood.frequency.exponentialRampToValueAtTime(entering ? 72 : 185, now + 0.22);
    g.gain.setValueAtTime(0.24, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    wood.connect(g);
    g.connect(this.sfxGain);
    wood.start(now + 0.06);
    wood.stop(now + 0.26);
  }

  /**
   * 女鬼进入实质追捕时的急促戏腔滑音与碎步声（严格受主音量与静音约束）。
   */
  public playGhostPursuitStinger(): void {
    if (this.muted || this.masterVolume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;

    // 1. 瞬发低频惊悸重音
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(118, now);
    sub.frequency.exponentialRampToValueAtTime(30, now + 0.44);
    subGain.gain.setValueAtTime(0.56, now);
    subGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.5);
    sub.connect(subGain);
    subGain.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 0.52);

    // 2. 急促戏腔滑音（鼻腔共振窄带滤波 + 高频颤音 LFO + 磁带底噪）
    this.spawnNoiseBurst(ctx, now, 0.28, 2450, 0.14);

    const formant = ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.frequency.setValueAtTime(1460, now + 0.02);
    formant.frequency.exponentialRampToValueAtTime(1960, now + 0.26);
    formant.frequency.exponentialRampToValueAtTime(1320, now + 0.9);
    formant.Q.value = 5.2;
    formant.connect(this.sfxGain);

    const vibLfo = ctx.createOscillator();
    const vibGain = ctx.createGain();
    vibLfo.type = 'sine';
    vibLfo.frequency.value = 11.5;
    vibGain.gain.value = 34;
    vibLfo.connect(vibGain);

    [
      { type: 'sawtooth' as OscillatorType, ratio: 1, peak: 0.21 },
      { type: 'triangle' as OscillatorType, ratio: 1.5, peak: 0.09 },
    ].forEach(({ type, ratio, peak }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(610 * ratio, now + 0.02);
      osc.frequency.exponentialRampToValueAtTime(950 * ratio, now + 0.23);
      osc.frequency.linearRampToValueAtTime(705 * ratio, now + 0.56);
      osc.frequency.exponentialRampToValueAtTime(865 * ratio, now + 0.86);
      vibGain.connect(osc.frequency);

      gain.gain.setValueAtTime(0.0001, now + 0.02);
      gain.gain.linearRampToValueAtTime(peak, now + 0.08);
      gain.gain.setValueAtTime(peak * 0.85, now + 0.42);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.94);

      osc.connect(gain);
      gain.connect(formant);
      osc.start(now + 0.02);
      osc.stop(now + 0.98);
    });
    vibLfo.start(now + 0.02);
    vibLfo.stop(now + 0.98);

    // 3. 急促逼近碎步声（6 步加速渐强）
    const stepOffsets = [0.15, 0.28, 0.4, 0.51, 0.61, 0.7];
    stepOffsets.forEach((offset, idx) => {
      const t = now + offset;
      const intensity = 0.55 + idx * 0.09;
      const tap = ctx.createOscillator();
      const tapGain = ctx.createGain();
      tap.type = 'triangle';
      tap.frequency.setValueAtTime(220 + (idx % 2) * 38, t);
      tap.frequency.exponentialRampToValueAtTime(68, t + 0.045);
      tapGain.gain.setValueAtTime(0.22 * intensity, t);
      tapGain.gain.exponentialRampToValueAtTime(0.0008, t + 0.055);
      tap.connect(tapGain);
      tapGain.connect(this.sfxGain!);
      tap.start(t);
      tap.stop(t + 0.06);

      this.spawnNoiseBurst(ctx, t, 0.042, 1850 + idx * 95, 0.14 * intensity);
    });
  }

  /**
   * 女鬼驻足柜门外时的指甲刮擦百叶木条与贴缝阴冷呼吸声（严格受主音量与静音约束）。
   */
  public playWardrobeSniff(): void {
    if (this.muted || this.masterVolume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;

    // 1. 指甲逐片刮擦百叶木条（5 道木条干涩刮击 + 持续细刮擦底噪）
    const slatOffsets = [0.04, 0.17, 0.31, 0.47, 0.65];
    slatOffsets.forEach((offset, idx) => {
      const t = now + offset;
      // 指甲划过木纹的高频干擦
      this.spawnNoiseBurst(ctx, t, 0.08, 2700 + idx * 240, 0.16);
      // 百叶木片受刮回弹的空心木响
      const slatOsc = ctx.createOscillator();
      const slatFilter = ctx.createBiquadFilter();
      const slatGain = ctx.createGain();
      slatOsc.type = 'triangle';
      slatOsc.frequency.setValueAtTime(360 + (idx % 2) * 55, t);
      slatOsc.frequency.exponentialRampToValueAtTime(165, t + 0.048);
      slatFilter.type = 'bandpass';
      slatFilter.frequency.value = 760;
      slatFilter.Q.value = 3.6;
      slatGain.gain.setValueAtTime(0.0001, t);
      slatGain.gain.linearRampToValueAtTime(0.15, t + 0.008);
      slatGain.gain.exponentialRampToValueAtTime(0.0008, t + 0.055);
      slatOsc.connect(slatFilter);
      slatFilter.connect(slatGain);
      slatGain.connect(this.sfxGain!);
      slatOsc.start(t);
      slatOsc.stop(t + 0.062);
    });

    // 连续指甲拖曳划木纹声
    const dragDur = 0.76;
    const dragLen = Math.max(1, Math.floor(ctx.sampleRate * dragDur));
    const dragBuf = ctx.createBuffer(1, dragLen, ctx.sampleRate);
    const dragData = dragBuf.getChannelData(0);
    for (let i = 0; i < dragLen; i++) {
      const p = i / dragLen;
      const chatter = 0.5 + 0.5 * Math.sin(p * Math.PI * 10);
      dragData[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * p) * chatter;
    }
    const dragSrc = ctx.createBufferSource();
    dragSrc.buffer = dragBuf;
    const dragBp = ctx.createBiquadFilter();
    dragBp.type = 'bandpass';
    dragBp.frequency.setValueAtTime(3200, now + 0.02);
    dragBp.frequency.exponentialRampToValueAtTime(2150, now + 0.02 + dragDur);
    dragBp.Q.value = 6.2;
    const dragGain = ctx.createGain();
    dragGain.gain.setValueAtTime(0.0001, now + 0.02);
    dragGain.gain.linearRampToValueAtTime(0.13, now + 0.14);
    dragGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.02 + dragDur);
    dragSrc.connect(dragBp);
    dragBp.connect(dragGain);
    dragGain.connect(this.sfxGain);
    dragSrc.start(now + 0.02);

    // 2. 贴近门缝的阴冷嗅探吸气 + 湿冷缓呼
    const inhaleStart = now + 0.54;
    const inhaleDur = 0.58;
    const inLen = Math.max(1, Math.floor(ctx.sampleRate * inhaleDur));
    const inBuf = ctx.createBuffer(1, inLen, ctx.sampleRate);
    const inData = inBuf.getChannelData(0);
    for (let i = 0; i < inLen; i++) {
      const p = i / inLen;
      const rattle = 0.62 + 0.38 * Math.sin(i * 0.015);
      inData[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * p) * rattle;
    }
    const inSrc = ctx.createBufferSource();
    inSrc.buffer = inBuf;
    const inFormant = ctx.createBiquadFilter();
    inFormant.type = 'bandpass';
    inFormant.frequency.setValueAtTime(740, inhaleStart);
    inFormant.frequency.exponentialRampToValueAtTime(1440, inhaleStart + inhaleDur);
    inFormant.Q.value = 5.8;
    const inGain = ctx.createGain();
    inGain.gain.setValueAtTime(0.0001, inhaleStart);
    inGain.gain.linearRampToValueAtTime(0.24, inhaleStart + 0.22);
    inGain.gain.exponentialRampToValueAtTime(0.0008, inhaleStart + inhaleDur);
    inSrc.connect(inFormant);
    inFormant.connect(inGain);
    inGain.connect(this.sfxGain);
    inSrc.start(inhaleStart);

    const exhaleStart = now + 1.16;
    const exhaleDur = 0.82;
    const exLen = Math.max(1, Math.floor(ctx.sampleRate * exhaleDur));
    const exBuf = ctx.createBuffer(1, exLen, ctx.sampleRate);
    const exData = exBuf.getChannelData(0);
    for (let i = 0; i < exLen; i++) {
      const p = i / exLen;
      exData[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * p);
    }
    const exSrc = ctx.createBufferSource();
    exSrc.buffer = exBuf;
    const exFormant = ctx.createBiquadFilter();
    exFormant.type = 'bandpass';
    exFormant.frequency.setValueAtTime(1120, exhaleStart);
    exFormant.frequency.exponentialRampToValueAtTime(510, exhaleStart + exhaleDur);
    exFormant.Q.value = 4.6;
    const exGain = ctx.createGain();
    exGain.gain.setValueAtTime(0.0001, exhaleStart);
    exGain.gain.linearRampToValueAtTime(0.21, exhaleStart + 0.16);
    exGain.gain.exponentialRampToValueAtTime(0.0008, exhaleStart + exhaleDur);
    exSrc.connect(exFormant);
    exFormant.connect(exGain);
    exGain.connect(this.sfxGain);
    exSrc.start(exhaleStart);

    // 极轻喉间阴冷嘶鸣底音
    const throat = ctx.createOscillator();
    const throatLfo = ctx.createOscillator();
    const throatLfoGain = ctx.createGain();
    const throatBp = ctx.createBiquadFilter();
    const throatGain = ctx.createGain();
    throat.type = 'sawtooth';
    throat.frequency.setValueAtTime(124, exhaleStart);
    throat.frequency.exponentialRampToValueAtTime(86, exhaleStart + 0.72);
    throatLfo.frequency.value = 19;
    throatLfoGain.gain.value = 22;
    throatLfo.connect(throatLfoGain);
    throatLfoGain.connect(throat.frequency);
    throatBp.type = 'bandpass';
    throatBp.frequency.value = 490;
    throatBp.Q.value = 4.2;
    throatGain.gain.setValueAtTime(0.0001, exhaleStart);
    throatGain.gain.linearRampToValueAtTime(0.075, exhaleStart + 0.12);
    throatGain.gain.exponentialRampToValueAtTime(0.0008, exhaleStart + 0.76);
    throat.connect(throatBp);
    throatBp.connect(throatGain);
    throatGain.connect(this.sfxGain);
    throat.start(exhaleStart);
    throatLfo.start(exhaleStart);
    throat.stop(exhaleStart + 0.8);
    throatLfo.stop(exhaleStart + 0.8);
  }

  /**
   * 破柜拽门猛击与高尖耳鸣重音（严格受主音量与静音约束）。
   */
  public playWardrobeBreach(): void {
    if (this.muted || this.masterVolume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;

    // 1. 门闩崩裂与合页撕扯脆响
    this.spawnNoiseBurst(ctx, now, 0.12, 1750, 0.54);
    const ripOsc = ctx.createOscillator();
    const ripGain = ctx.createGain();
    ripOsc.type = 'square';
    ripOsc.frequency.setValueAtTime(460, now);
    ripOsc.frequency.exponentialRampToValueAtTime(92, now + 0.07);
    ripGain.gain.setValueAtTime(0.32, now);
    ripGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.085);
    ripOsc.connect(ripGain);
    ripGain.connect(this.sfxGain);
    ripOsc.start(now);
    ripOsc.stop(now + 0.09);

    // 2. 破柜重击低频冲击波 + 木板猛撞爆裂
    const slamAt = now + 0.05;
    const impact = ctx.createOscillator();
    const impactGain = ctx.createGain();
    impact.type = 'sine';
    impact.frequency.setValueAtTime(138, slamAt);
    impact.frequency.exponentialRampToValueAtTime(24, slamAt + 0.62);
    impactGain.gain.setValueAtTime(0.82, slamAt);
    impactGain.gain.exponentialRampToValueAtTime(0.0008, slamAt + 0.72);
    impact.connect(impactGain);
    impactGain.connect(this.sfxGain);
    impact.start(slamAt);
    impact.stop(slamAt + 0.75);

    this.spawnNoiseBurst(ctx, slamAt, 0.28, 360, 0.62);

    // 二次门板反弹猛撞
    const rebound = ctx.createOscillator();
    const reboundGain = ctx.createGain();
    rebound.type = 'triangle';
    rebound.frequency.setValueAtTime(178, now + 0.16);
    rebound.frequency.exponentialRampToValueAtTime(48, now + 0.32);
    reboundGain.gain.setValueAtTime(0.38, now + 0.16);
    reboundGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.35);
    rebound.connect(reboundGain);
    reboundGain.connect(this.sfxGain);
    rebound.start(now + 0.16);
    rebound.stop(now + 0.37);

    // 3. 不协和尖刺惊恐重音（小二度畸变和弦）
    [311.13, 329.63, 622.25].forEach((freq, idx) => {
      const stab = ctx.createOscillator();
      const stabBp = ctx.createBiquadFilter();
      const stabGain = ctx.createGain();
      stab.type = idx === 2 ? 'sawtooth' : 'triangle';
      stab.frequency.setValueAtTime(freq, slamAt);
      stab.frequency.exponentialRampToValueAtTime(freq * 0.89, slamAt + 0.85);
      stabBp.type = 'bandpass';
      stabBp.frequency.value = 1180;
      stabBp.Q.value = 2.6;
      stabGain.gain.setValueAtTime(0.0001, slamAt);
      stabGain.gain.linearRampToValueAtTime(0.18, slamAt + 0.025);
      stabGain.gain.exponentialRampToValueAtTime(0.0008, slamAt + 0.9);
      stab.connect(stabBp);
      stabBp.connect(stabGain);
      stabGain.connect(this.sfxGain!);
      stab.start(slamAt);
      stab.stop(slamAt + 0.94);
    });

    // 4. 震荡高尖耳鸣持续音（双频微失谐产生刺耳拍频）
    const ringStart = now + 0.08;
    [2940, 2962].forEach((freq) => {
      const ring = ctx.createOscillator();
      const ringGain = ctx.createGain();
      ring.type = 'sine';
      ring.frequency.setValueAtTime(freq, ringStart);
      ring.frequency.exponentialRampToValueAtTime(freq * 0.96, ringStart + 2.25);
      ringGain.gain.setValueAtTime(0.0001, ringStart);
      ringGain.gain.linearRampToValueAtTime(0.13, ringStart + 0.14);
      ringGain.gain.setValueAtTime(0.11, ringStart + 0.85);
      ringGain.gain.exponentialRampToValueAtTime(0.0005, ringStart + 2.3);
      ring.connect(ringGain);
      ringGain.connect(this.sfxGain!);
      ring.start(ringStart);
      ring.stop(ringStart + 2.35);
    });
  }

  /** 对讲机静噪：开台是一声短促的电流「嗒」，收台更轻。 */
  public playWalkieSquelch(open: boolean): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    // 窄带白噪：一小段电流声
    this.spawnNoiseBurst(ctx, now, open ? 0.22 : 0.12, 2600, open ? 0.11 : 0.06);
    // 继电器的「嗒」
    const click = ctx.createOscillator();
    const g = ctx.createGain();
    click.type = 'square';
    click.frequency.setValueAtTime(open ? 1800 : 1400, now);
    g.gain.setValueAtTime(0.045, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
    click.connect(g);
    g.connect(this.sfxGain);
    click.start(now);
    click.stop(now + 0.035);
  }

  /** 红圆珠笔在木夹板纸面上干脆疾书的沙沙声（约 0.45s，受主音量与静音约束）。 */
  public playRedPenScratch(): void {
    if (this.muted || this.masterVolume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    [
      { offset: 0, dur: 0.1, freq: 2350, gain: 0.17 },
      { offset: 0.11, dur: 0.095, freq: 2780, gain: 0.19 },
      { offset: 0.215, dur: 0.11, freq: 2520, gain: 0.18 },
      { offset: 0.335, dur: 0.115, freq: 3050, gain: 0.16 },
    ].forEach(({ offset, dur, freq, gain }) => {
      const t = now + offset;
      this.spawnNoiseBurst(ctx, t, dur, freq, gain);
      const board = ctx.createOscillator();
      const bg = ctx.createGain();
      board.type = 'triangle';
      board.frequency.setValueAtTime(260, t);
      board.frequency.exponentialRampToValueAtTime(135, t + 0.055);
      bg.gain.setValueAtTime(0.045, t);
      bg.gain.exponentialRampToValueAtTime(0.0008, t + 0.06);
      board.connect(bg);
      bg.connect(this.sfxGain!);
      board.start(t);
      board.stop(t + 0.065);
    });
  }

  /**
   * 序章真 3D 女鬼破门扑倒 1.85s 运镜专属三段合成音效（严格受主音量与静音约束）：
   * 0.00s 门轴阴风骤响 → 0.26s 凄厉青衣高频滑音尖啸与急促扑脸步声 → 0.76s 扑倒砸地重击 + 心脏耳鸣长尾音。
   */
  public playPrologue3DJumpScare(): void {
    if (this.muted || this.masterVolume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;

    // 1. 0.00s 门轴阴风骤响（锈蚀合页拉扯吱呀 + 阴冷穿堂风扫频）
    this.spawnNoiseBurst(ctx, now, 0.36, 460, 0.28);
    const hinge = ctx.createOscillator();
    const hingeLfo = ctx.createOscillator();
    const hingeLfoGain = ctx.createGain();
    const hingeBp = ctx.createBiquadFilter();
    const hingeGain = ctx.createGain();
    hinge.type = 'sawtooth';
    hinge.frequency.setValueAtTime(240, now);
    hinge.frequency.linearRampToValueAtTime(490, now + 0.24);
    hingeLfo.frequency.value = 34;
    hingeLfoGain.gain.value = 22;
    hingeLfo.connect(hingeLfoGain);
    hingeLfoGain.connect(hinge.frequency);
    hingeBp.type = 'bandpass';
    hingeBp.frequency.value = 740;
    hingeBp.Q.value = 4.5;
    hingeGain.gain.setValueAtTime(0.0001, now);
    hingeGain.gain.linearRampToValueAtTime(0.18, now + 0.04);
    hingeGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.28);
    hinge.connect(hingeBp);
    hingeBp.connect(hingeGain);
    hingeGain.connect(this.sfxGain);
    hinge.start(now);
    hingeLfo.start(now);
    hinge.stop(now + 0.3);
    hingeLfo.stop(now + 0.3);

    // 2. 0.26s 凄厉青衣高频滑音尖啸 + 急促扑脸步声
    const shriekStart = now + 0.26;
    const shriekBp = ctx.createBiquadFilter();
    shriekBp.type = 'bandpass';
    shriekBp.frequency.setValueAtTime(1650, shriekStart);
    shriekBp.frequency.exponentialRampToValueAtTime(2550, shriekStart + 0.22);
    shriekBp.frequency.exponentialRampToValueAtTime(1420, shriekStart + 0.62);
    shriekBp.Q.value = 5.4;
    shriekBp.connect(this.sfxGain);

    const vib = ctx.createOscillator();
    const vibGain = ctx.createGain();
    vib.type = 'sine';
    vib.frequency.value = 14;
    vibGain.gain.value = 46;
    vib.connect(vibGain);

    [
      { type: 'sawtooth' as OscillatorType, ratio: 1, peak: 0.24 },
      { type: 'triangle' as OscillatorType, ratio: 1.5, peak: 0.11 },
    ].forEach(({ type, ratio, peak }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(760 * ratio, shriekStart);
      osc.frequency.exponentialRampToValueAtTime(1380 * ratio, shriekStart + 0.22);
      osc.frequency.exponentialRampToValueAtTime(880 * ratio, shriekStart + 0.58);
      vibGain.connect(osc.frequency);
      gain.gain.setValueAtTime(0.0001, shriekStart);
      gain.gain.linearRampToValueAtTime(peak, shriekStart + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0008, shriekStart + 0.64);
      osc.connect(gain);
      gain.connect(shriekBp);
      osc.start(shriekStart);
      osc.stop(shriekStart + 0.68);
    });
    vib.start(shriekStart);
    vib.stop(shriekStart + 0.68);

    [0.26, 0.37, 0.47, 0.57, 0.66].forEach((offset, idx) => {
      const t = now + offset;
      const lvl = 0.65 + idx * 0.1;
      const step = ctx.createOscillator();
      const sg = ctx.createGain();
      step.type = 'triangle';
      step.frequency.setValueAtTime(240 + (idx % 2) * 42, t);
      step.frequency.exponentialRampToValueAtTime(72, t + 0.045);
      sg.gain.setValueAtTime(0.22 * lvl, t);
      sg.gain.exponentialRampToValueAtTime(0.0008, t + 0.055);
      step.connect(sg);
      sg.connect(this.sfxGain!);
      step.start(t);
      step.stop(t + 0.06);
      this.spawnNoiseBurst(ctx, t, 0.045, 1950 + idx * 140, 0.15 * lvl);
    });

    // 3. 0.76s 被扑倒砸地的沉闷重击 + 心脏耳鸣长尾音
    const slamAt = now + 0.76;
    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(128, slamAt);
    thud.frequency.exponentialRampToValueAtTime(22, slamAt + 0.68);
    thudGain.gain.setValueAtTime(0.84, slamAt);
    thudGain.gain.exponentialRampToValueAtTime(0.0008, slamAt + 0.78);
    thud.connect(thudGain);
    thudGain.connect(this.sfxGain);
    thud.start(slamAt);
    thud.stop(slamAt + 0.8);

    this.spawnNoiseBurst(ctx, slamAt, 0.32, 320, 0.58);

    // 震后余悸双拍心搏
    [0.92, 1.09].forEach((offset, i) => {
      const bt = now + offset;
      const hb = ctx.createOscillator();
      const hg = ctx.createGain();
      hb.type = 'sine';
      hb.frequency.setValueAtTime(i === 0 ? 74 : 90, bt);
      hb.frequency.exponentialRampToValueAtTime(30, bt + 0.14);
      hg.gain.setValueAtTime(i === 0 ? 0.42 : 0.3, bt);
      hg.gain.exponentialRampToValueAtTime(0.0008, bt + 0.16);
      hb.connect(hg);
      hg.connect(this.sfxGain!);
      hb.start(bt);
      hb.stop(bt + 0.18);
    });

    // 持续刺耳耳鸣长尾音（至 ~2.1s）
    [2860, 2882].forEach((freq) => {
      const ring = ctx.createOscillator();
      const rg = ctx.createGain();
      ring.type = 'sine';
      ring.frequency.setValueAtTime(freq, slamAt + 0.03);
      ring.frequency.exponentialRampToValueAtTime(freq * 0.96, slamAt + 1.35);
      rg.gain.setValueAtTime(0.0001, slamAt + 0.03);
      rg.gain.linearRampToValueAtTime(0.11, slamAt + 0.16);
      rg.gain.setValueAtTime(0.095, slamAt + 0.55);
      rg.gain.exponentialRampToValueAtTime(0.0005, slamAt + 1.38);
      ring.connect(rg);
      rg.connect(this.sfxGain!);
      ring.start(slamAt + 0.03);
      ring.stop(slamAt + 1.42);
    });
  }

  private spawnNoiseBurst(
    ctx: AudioContext,
    startTime: number,
    durationSec: number,
    centerFreq: number,
    peakGain: number
  ): void {
    if (!this.sfxGain) return;
    const len = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.5);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = centerFreq;
    filter.Q.value = 1.4;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(peakGain, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + durationSec);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    src.start(startTime);
  }
}

export const ambientAudio = new CorridorAmbientAudio();
