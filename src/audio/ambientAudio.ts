import type { FloorZoneId } from '../utils/floorLayout';
import {
  computeFootstepPitchScale,
  pickRandomFootstep,
  type FootstepVariant,
} from '../utils/footstepEngine';
import type { HorrorTriggerType } from '../utils/horrorTriggers';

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
  private humOsc: OscillatorNode | null = null;
  private buzzOsc: OscillatorNode | null = null;
  private running = false;
  private muted = false;
  private masterVolume = 0.75;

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
