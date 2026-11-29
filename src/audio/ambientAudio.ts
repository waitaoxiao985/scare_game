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

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0.0001 : 0.72;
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

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0.0001 : 0.72, now, 0.06);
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
