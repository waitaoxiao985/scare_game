/**
 * @fileoverview Zero-asset procedural Web Audio API sound engine for
 * "幸福里 404：夜间抄表守则" (1999 Chinese residential hallway horror).
 *
 * All soundscapes, concrete stairwell convolution reverb, lighting hums,
 * mechanical/foley one-shots, and the Peking opera radio anomaly are
 * synthesized in pure code with a master safety limiter.
 */

const LIGHT_MODES = new Set(['yellow', 'off', 'red', 'blackout']);

// Chinese pentatonic frequencies (D5, E5, G5, A5, B5, D6) with subtle
// haunting microtonal detune offsets applied dynamically during playback.
const OPERA_SCALE_HZ = [587.33, 659.25, 783.99, 880.0, 987.77, 1174.66];

/**
 * Procedural Web Audio synthesizer for 1999 Chinese stairwell horror.
 */
export class SynthAudio {
  /**
   * Create a SynthAudio instance.
   * AudioContext creation is deferred until `init()` / `resume()` so
   * instantiation is safe prior to any user gesture.
   */
  constructor() {
    /** @type {AudioContext | null} */
    this.ctx = null;
    /** @type {GainNode | null} */
    this.dryBus = null;
    /** @type {GainNode | null} */
    this.wetBus = null;
    /** @type {ConvolverNode | null} */
    this.convolver = null;
    /** @type {GainNode | null} */
    this.wetReturn = null;
    /** @type {DynamicsCompressorNode | null} */
    this.limiter = null;
    /** @type {GainNode | null} */
    this.masterGain = null;
    /** @type {AudioBuffer | null} */
    this.noiseBuffer = null;

    this._muted = false;
    this._masterVolume = 0.8;
    this._lightMode = 'yellow';
    this._disposed = false;

    this._ambienceRunning = false;
    this._ambienceNodes = null;
    this._redDroneNodes = null;
    this._redCrackleTimer = null;

    this._operaRunning = false;
    this._operaNodes = null;
    this._operaTimer = null;

    /** @type {Set<number>} */
    this._activeTimers = new Set();
    /** @type {Set<AudioScheduledSourceNode>} */
    this._activeSources = new Set();
  }

  /**
   * Initialize the Web Audio graph, master safety limiter, shared noise buffer,
   * and procedural concrete stairwell ConvolverNode impulse response (~1.4s).
   * Safe to call multiple times (idempotent).
   *
   * @returns {AudioContext | null} The initialized AudioContext, or null if unsupported/disposed.
   */
  init() {
    if (this._disposed) {
      return null;
    }
    if (this.ctx) {
      return this.ctx;
    }

    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) {
      return null;
    }

    try {
      this.ctx = new AudioCtx();
    } catch {
      this.ctx = null;
      return null;
    }

    const ctx = this.ctx;

    // Master safety limiter prevents jumpscares and stacked bursts from clipping painfully.
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -8;
    this.limiter.knee.value = 6;
    this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.002;
    this.limiter.release.value = 0.16;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this._muted ? 0 : this._masterVolume;

    this.dryBus = ctx.createGain();
    this.dryBus.gain.value = 1.0;

    this.wetBus = ctx.createGain();
    this.wetBus.gain.value = 1.0;

    this.convolver = ctx.createConvolver();
    this.convolver.buffer = this._buildHallwayImpulse(ctx, 1.4);

    // Slight dark concrete damping on reverb return
    this.wetReturn = ctx.createGain();
    this.wetReturn.gain.value = 0.65;

    this.dryBus.connect(this.limiter);
    this.wetBus.connect(this.convolver);
    this.convolver.connect(this.wetReturn);
    this.wetReturn.connect(this.limiter);

    this.limiter.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);

    this.noiseBuffer = this._buildNoiseBuffer(ctx, 2.5);

    return this.ctx;
  }

  /**
   * Idempotently initialize and resume the AudioContext in response to a user gesture.
   * Never throws if autoplay policy blocks resumption.
   *
   * @returns {Promise<boolean>} True if the AudioContext is running.
   */
  async resume() {
    if (this._disposed) {
      return false;
    }
    const ctx = this.init();
    if (!ctx) {
      return false;
    }
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return false;
      }
    }
    return ctx.state === 'running';
  }

  /**
   * Mute or unmute all audio output smoothly without popping.
   *
   * @param {boolean} muted - Whether audio output should be muted.
   * @returns {void}
   */
  setMuted(muted) {
    this._muted = Boolean(muted);
    this._applyMasterGain();
  }

  /**
   * Set the master output volume (clamped to [0, 1]).
   *
   * @param {number} volume - Normalized volume level between 0 and 1.
   * @returns {void}
   */
  setMasterVolume(volume) {
    const num = Number(volume);
    if (!Number.isFinite(num)) {
      return;
    }
    this._masterVolume = Math.max(0, Math.min(1, num));
    this._applyMasterGain();
  }

  /**
   * Start continuous 1999 hallway background ambience:
   * 50Hz mains sine + quiet 100Hz sawtooth ballast hum + subtle dark room air noise.
   * Respects the active light mode set via `setLightMode()`.
   *
   * @returns {void}
   */
  startAmbience() {
    if (!this._ensureReady() || this._ambienceRunning) {
      return;
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;

    const humGain = ctx.createGain();
    humGain.gain.setValueAtTime(0.0001, now);
    humGain.connect(this.dryBus);

    // 50Hz Chinese AC mains fundamental
    const osc50 = ctx.createOscillator();
    osc50.type = 'sine';
    osc50.frequency.setValueAtTime(50, now);
    const g50 = ctx.createGain();
    g50.gain.value = 0.65;
    osc50.connect(g50);
    g50.connect(humGain);

    // Quiet 100Hz sawtooth magnetic ballast harmonic buzz, heavily rolled off
    const osc100 = ctx.createOscillator();
    osc100.type = 'sawtooth';
    osc100.frequency.setValueAtTime(100, now);
    const lp100 = ctx.createBiquadFilter();
    lp100.type = 'lowpass';
    lp100.frequency.setValueAtTime(340, now);
    lp100.Q.value = 1.1;
    const g100 = ctx.createGain();
    g100.gain.value = 0.16;
    osc100.connect(lp100);
    lp100.connect(g100);
    g100.connect(humGain);

    // Subtle dark concrete stairwell air noise
    const airSource = ctx.createBufferSource();
    airSource.buffer = this.noiseBuffer;
    airSource.loop = true;

    const airFilter = ctx.createBiquadFilter();
    airFilter.type = 'bandpass';
    airFilter.frequency.setValueAtTime(240, now);
    airFilter.Q.value = 0.7;

    const airGain = ctx.createGain();
    airGain.gain.setValueAtTime(0.0001, now);
    airGain.gain.linearRampToValueAtTime(0.014, now + 0.4);

    airSource.connect(airFilter);
    airFilter.connect(airGain);
    airGain.connect(this.dryBus);
    airGain.connect(this.wetBus);

    osc50.start(now);
    osc100.start(now);
    airSource.start(now);

    this._ambienceRunning = true;
    this._ambienceNodes = {
      humGain,
      airGain,
      osc50,
      osc100,
      airSource,
      nodesToDisconnect: [humGain, g50, lp100, g100, airFilter, airGain],
    };

    // Sync ambience to current lighting state
    this.setLightMode(this._lightMode);
  }

  /**
   * Stop the continuous hallway ambience and clean up its oscillators and noise nodes.
   *
   * @returns {void}
   */
  stopAmbience() {
    this._stopRedLayer();

    if (!this._ambienceRunning || !this._ambienceNodes) {
      this._ambienceRunning = false;
      this._ambienceNodes = null;
      return;
    }

    const { humGain, airGain, osc50, osc100, airSource, nodesToDisconnect } = this._ambienceNodes;
    this._ambienceRunning = false;
    this._ambienceNodes = null;

    if (!this.ctx) {
      return;
    }

    const now = this.ctx.currentTime;
    try {
      humGain.gain.cancelScheduledValues(now);
      humGain.gain.setValueAtTime(Math.max(0.0001, humGain.gain.value), now);
      humGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);

      airGain.gain.cancelScheduledValues(now);
      airGain.gain.setValueAtTime(Math.max(0.0001, airGain.gain.value), now);
      airGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);

      const stopAt = now + 0.1;
      osc50.stop(stopAt);
      osc100.stop(stopAt);
      airSource.stop(stopAt);
    } catch {
      // Ignore already-stopped nodes
    }

    this._scheduleTimer(() => {
      for (const node of nodesToDisconnect) {
        try {
          node.disconnect();
        } catch {
          // Ignore disconnect errors
        }
      }
    }, 150);
  }

  /**
   * Adjust hallway acoustic atmosphere according to the sound-activated ceiling light mode.
   *
   * - `'yellow'`: warm quiet fluorescent/incandescent ballast hum
   * - `'off'` / `'blackout'`: eerie hum cut-off (silence tension)
   * - `'red'`: tense 38Hz sub-bass drone + subtle unstable electrical crackle
   *
   * @param {'yellow' | 'off' | 'red' | 'blackout'} mode - Current lighting state.
   * @returns {void}
   */
  setLightMode(mode) {
    const normalized = LIGHT_MODES.has(mode) ? mode : 'yellow';
    this._lightMode = normalized;

    if (!this._ensureReady()) {
      return;
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;

    if (this._ambienceRunning && this._ambienceNodes) {
      const { humGain, airGain } = this._ambienceNodes;
      humGain.gain.cancelScheduledValues(now);
      airGain.gain.cancelScheduledValues(now);

      if (normalized === 'yellow') {
        humGain.gain.setTargetAtTime(0.055, now, 0.05);
        airGain.gain.setTargetAtTime(0.014, now, 0.08);
      } else if (normalized === 'off' || normalized === 'blackout') {
        // Sudden eerie hum cut-off creates claustrophobic silence tension
        humGain.gain.setTargetAtTime(0.0, now, 0.02);
        airGain.gain.setTargetAtTime(normalized === 'blackout' ? 0.005 : 0.009, now, 0.05);
      } else if (normalized === 'red') {
        // Drop warm bulb hum and replace with oppressive red-light sub-bass
        humGain.gain.setTargetAtTime(0.018, now, 0.04);
        airGain.gain.setTargetAtTime(0.018, now, 0.06);
      }
    }

    if (normalized === 'red') {
      this._startRedLayer();
    } else {
      this._stopRedLayer();
    }
  }

  /**
   * Play a crisp terrazzo shoe footstep with subtle randomized pitch and filter variation.
   *
   * @returns {void}
   */
  playFootstep() {
    if (!this._ensureReady()) {
      return;
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const pitchScale = 0.92 + Math.random() * 0.16;

    // Heel tap transient
    const tap = ctx.createBufferSource();
    tap.buffer = this.noiseBuffer;
    const tapFilter = ctx.createBiquadFilter();
    tapFilter.type = 'bandpass';
    tapFilter.frequency.setValueAtTime(1450 * pitchScale, now);
    tapFilter.Q.value = 2.0;

    const tapGain = ctx.createGain();
    tapGain.gain.setValueAtTime(0.0001, now);
    tapGain.gain.linearRampToValueAtTime(0.16, now + 0.004);
    tapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.042);

    tap.connect(tapFilter);
    tapFilter.connect(tapGain);
    this._routeDryWet(tapGain, 0.8, 0.32);

    // Subtle shoe-sole terrazzo thud
    const thud = ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(135 * pitchScale, now);
    thud.frequency.exponentialRampToValueAtTime(52, now + 0.05);

    const thudGain = ctx.createGain();
    thudGain.gain.setValueAtTime(0.14, now);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

    thud.connect(thudGain);
    this._routeDryWet(thudGain, 0.75, 0.25);

    tap.start(now, Math.random() * 0.5, 0.055);
    thud.start(now);
    this._trackSource(tap, now + 0.06);
    this._trackSource(thud, now + 0.07);
  }

  /**
   * Play a heavy heel stomp (`Space`) with a booming concrete stairwell echo tail
   * designed to trigger sound-activated corridor lights.
   *
   * @returns {void}
   */
  playStomp() {
    if (!this._ensureReady()) {
      return;
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Heavy low concrete impact
    const boom = ctx.createOscillator();
    boom.type = 'triangle';
    boom.frequency.setValueAtTime(175, now);
    boom.frequency.exponentialRampToValueAtTime(36, now + 0.14);

    const boomGain = ctx.createGain();
    boomGain.gain.setValueAtTime(0.48, now);
    boomGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

    boom.connect(boomGain);
    this._routeDryWet(boomGain, 0.85, 0.85);

    // Broad terrazzo slap sent generously into stairwell reverb
    const slap = ctx.createBufferSource();
    slap.buffer = this.noiseBuffer;

    const slapFilter = ctx.createBiquadFilter();
    slapFilter.type = 'bandpass';
    slapFilter.frequency.setValueAtTime(680, now);
    slapFilter.Q.value = 0.85;

    const slapGain = ctx.createGain();
    slapGain.gain.setValueAtTime(0.0001, now);
    slapGain.gain.linearRampToValueAtTime(0.36, now + 0.004);
    slapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

    slap.connect(slapFilter);
    slapFilter.connect(slapGain);
    this._routeDryWet(slapGain, 0.75, 0.9);

    boom.start(now);
    slap.start(now, Math.random() * 0.4, 0.1);
    this._trackSource(boom, now + 0.2);
    this._trackSource(slap, now + 0.11);
  }

  /**
   * Play a sharp plastic/metal flashlight switch click (`F`).
   *
   * @returns {void}
   */
  playFlashlightClick() {
    if (!this._ensureReady()) {
      return;
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Dual-impulse mechanical switch (spring release + housing snap)
    const offsets = [0, 0.013];
    for (let i = 0; i < offsets.length; i++) {
      const t = now + offsets[i];
      const clickNoise = ctx.createBufferSource();
      clickNoise.buffer = this.noiseBuffer;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(i === 0 ? 2600 : 3200, t);

      const g = ctx.createGain();
      g.gain.setValueAtTime(i === 0 ? 0.24 : 0.18, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.014);

      clickNoise.connect(hp);
      hp.connect(g);
      this._routeDryWet(g, 0.95, 0.12);

      clickNoise.start(t, Math.random() * 0.5, 0.018);
      this._trackSource(clickNoise, t + 0.02);

      const ping = ctx.createOscillator();
      ping.type = 'triangle';
      ping.frequency.setValueAtTime(i === 0 ? 1950 : 2550, t);
      ping.frequency.exponentialRampToValueAtTime(900, t + 0.012);

      const pingGain = ctx.createGain();
      pingGain.gain.setValueAtTime(0.11, t);
      pingGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.013);

      ping.connect(pingGain);
      this._routeDryWet(pingGain, 0.9, 0.1);

      ping.start(t);
      this._trackSource(ping, t + 0.018);
    }
  }

  /**
   * Play metallic latch click and rusty iron hinge groan for the corridor meter box (`E`).
   *
   * @param {boolean} [open=true] - True when opening the meter box, false when closing.
   * @returns {void}
   */
  playMeterBoxToggle(open = true) {
    if (!this._ensureReady()) {
      return;
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;

    // 1. Metallic latch / sheet-metal clack
    const latchTime = open ? now : now + 0.22;
    const latchNoise = ctx.createBufferSource();
    latchNoise.buffer = this.noiseBuffer;

    const latchBp = ctx.createBiquadFilter();
    latchBp.type = 'bandpass';
    latchBp.frequency.setValueAtTime(open ? 2300 : 1800, latchTime);
    latchBp.Q.value = 2.4;

    const latchGain = ctx.createGain();
    latchGain.gain.setValueAtTime(open ? 0.26 : 0.34, latchTime);
    latchGain.gain.exponentialRampToValueAtTime(0.0001, latchTime + 0.055);

    latchNoise.connect(latchBp);
    latchBp.connect(latchGain);
    this._routeDryWet(latchGain, 0.85, 0.38);
    latchNoise.start(latchTime, Math.random() * 0.5, 0.06);
    this._trackSource(latchNoise, latchTime + 0.065);

    // Metallic sheet resonance ping
    const metalRing = ctx.createOscillator();
    metalRing.type = 'square';
    metalRing.frequency.setValueAtTime(open ? 740 : 520, latchTime);
    metalRing.frequency.exponentialRampToValueAtTime(open ? 420 : 290, latchTime + 0.08);

    const ringBp = ctx.createBiquadFilter();
    ringBp.type = 'bandpass';
    ringBp.frequency.setValueAtTime(980, latchTime);
    ringBp.Q.value = 4.0;

    const ringGain = ctx.createGain();
    ringGain.gain.setValueAtTime(0.08, latchTime);
    ringGain.gain.exponentialRampToValueAtTime(0.0001, latchTime + 0.09);

    metalRing.connect(ringBp);
    ringBp.connect(ringGain);
    this._routeDryWet(ringGain, 0.8, 0.4);
    metalRing.start(latchTime);
    this._trackSource(metalRing, latchTime + 0.1);

    // 2. Rusty hinge groan (rising pitch when opening, falling pitch when closing)
    const groanStart = open ? now + 0.035 : now;
    const groanDur = 0.24;
    const groanOsc = ctx.createOscillator();
    groanOsc.type = 'sawtooth';
    if (open) {
      groanOsc.frequency.setValueAtTime(185, groanStart);
      groanOsc.frequency.linearRampToValueAtTime(265, groanStart + 0.13);
      groanOsc.frequency.linearRampToValueAtTime(225, groanStart + groanDur);
    } else {
      groanOsc.frequency.setValueAtTime(245, groanStart);
      groanOsc.frequency.linearRampToValueAtTime(165, groanStart + 0.14);
      groanOsc.frequency.linearRampToValueAtTime(140, groanStart + groanDur);
    }

    // Stick-slip rusty rasp modulation
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(open ? 28 : 22, groanStart);
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 18;
    lfo.connect(lfoGain);
    lfoGain.connect(groanOsc.frequency);

    const groanFilter = ctx.createBiquadFilter();
    groanFilter.type = 'bandpass';
    groanFilter.frequency.setValueAtTime(open ? 780 : 620, groanStart);
    groanFilter.Q.value = 4.5;

    const groanGain = ctx.createGain();
    groanGain.gain.setValueAtTime(0.0001, groanStart);
    groanGain.gain.linearRampToValueAtTime(0.095, groanStart + 0.04);
    groanGain.gain.linearRampToValueAtTime(0.06, groanStart + groanDur - 0.05);
    groanGain.gain.exponentialRampToValueAtTime(0.0001, groanStart + groanDur);

    groanOsc.connect(groanFilter);
    groanFilter.connect(groanGain);
    this._routeDryWet(groanGain, 0.8, 0.45);

    groanOsc.start(groanStart);
    lfo.start(groanStart);
    this._trackSource(groanOsc, groanStart + groanDur + 0.02);
    this._trackSource(lfo, groanStart + groanDur + 0.02);
  }

  /**
   * Play 3 polite knuckle knocks on a hollow wooden security door (~0.26s spacing).
   *
   * @returns {void}
   */
  playKnockDoor() {
    if (!this._ensureReady()) {
      return;
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const knocks = [
      { delay: 0.0, amp: 1.0, pitch: 1.0 },
      { delay: 0.26, amp: 0.88, pitch: 1.03 },
      { delay: 0.52, amp: 0.94, pitch: 0.97 },
    ];

    for (const k of knocks) {
      const t = now + k.delay;

      // Hollow wood chamber resonance
      const woodBody = ctx.createOscillator();
      woodBody.type = 'triangle';
      woodBody.frequency.setValueAtTime(240 * k.pitch, t);
      woodBody.frequency.exponentialRampToValueAtTime(108 * k.pitch, t + 0.055);

      const woodGain = ctx.createGain();
      woodGain.gain.setValueAtTime(0.28 * k.amp, t);
      woodGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);

      woodBody.connect(woodGain);
      this._routeDryWet(woodGain, 0.85, 0.55);

      // Dry knuckle tap attack
      const tap = ctx.createBufferSource();
      tap.buffer = this.noiseBuffer;

      const tapBp = ctx.createBiquadFilter();
      tapBp.type = 'bandpass';
      tapBp.frequency.setValueAtTime(920 * k.pitch, t);
      tapBp.Q.value = 3.2;

      const tapGain = ctx.createGain();
      tapGain.gain.setValueAtTime(0.22 * k.amp, t);
      tapGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.025);

      tap.connect(tapBp);
      tapBp.connect(tapGain);
      this._routeDryWet(tapGain, 0.85, 0.5);

      woodBody.start(t);
      tap.start(t, Math.random() * 0.5, 0.03);
      this._trackSource(woodBody, t + 0.09);
      this._trackSource(tap, t + 0.035);
    }
  }

  /**
   * Play a muffled, eerie elderly raspy cough low-pass filtered as if heard
   * from behind a closed apartment door.
   *
   * @returns {void}
   */
  playCoughBehindDoor() {
    if (!this._ensureReady()) {
      return;
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Closed-door acoustic barrier filter
    const doorMuffle = ctx.createBiquadFilter();
    doorMuffle.type = 'lowpass';
    doorMuffle.frequency.setValueAtTime(420, now);
    doorMuffle.Q.value = 1.1;
    this._routeDryWet(doorMuffle, 0.7, 0.55);

    const bursts = [
      { offset: 0.0, dur: 0.14, pitch: 128, amp: 0.24 },
      { offset: 0.22, dur: 0.16, pitch: 118, amp: 0.28 },
      { offset: 0.48, dur: 0.19, pitch: 106, amp: 0.19 },
    ];

    for (const b of bursts) {
      const t = now + b.offset;

      // Raspy breath noise
      const breath = ctx.createBufferSource();
      breath.buffer = this.noiseBuffer;

      const throatBp = ctx.createBiquadFilter();
      throatBp.type = 'bandpass';
      throatBp.frequency.setValueAtTime(540, t);
      throatBp.Q.value = 1.8;

      const breathGain = ctx.createGain();
      breathGain.gain.setValueAtTime(0.0001, t);
      breathGain.gain.linearRampToValueAtTime(b.amp, t + 0.018);
      breathGain.gain.exponentialRampToValueAtTime(0.0001, t + b.dur);

      breath.connect(throatBp);
      throatBp.connect(breathGain);
      breathGain.connect(doorMuffle);

      // Gravelly elderly vocal cord rasp
      const rasp = ctx.createOscillator();
      rasp.type = 'sawtooth';
      rasp.frequency.setValueAtTime(b.pitch, t);
      rasp.frequency.exponentialRampToValueAtTime(b.pitch * 0.78, t + b.dur);

      const raspGain = ctx.createGain();
      raspGain.gain.setValueAtTime(0.0001, t);
      raspGain.gain.linearRampToValueAtTime(b.amp * 0.45, t + 0.015);
      raspGain.gain.exponentialRampToValueAtTime(0.0001, t + b.dur * 0.9);

      rasp.connect(raspGain);
      raspGain.connect(doorMuffle);

      breath.start(t, Math.random() * 0.5, b.dur + 0.01);
      rasp.start(t);
      this._trackSource(breath, t + b.dur + 0.02);
      this._trackSource(rasp, t + b.dur + 0.02);
    }

    this._scheduleTimer(() => {
      try {
        doorMuffle.disconnect();
      } catch {
        // Ignore
      }
    }, 900);
  }

  /**
   * Play a crackling high-voltage electrical short-circuit zap burst.
   *
   * @returns {void}
   */
  playElectricArc() {
    if (!this._ensureReady()) {
      return;
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const duration = 0.42;

    // 100Hz/120Hz jagged arc buzz
    const buzz = ctx.createOscillator();
    buzz.type = 'sawtooth';
    buzz.frequency.setValueAtTime(112, now);

    const buzzMod = ctx.createOscillator();
    buzzMod.type = 'square';
    buzzMod.frequency.setValueAtTime(37, now);
    const modGain = ctx.createGain();
    modGain.gain.value = 65;
    buzzMod.connect(modGain);
    modGain.connect(buzz.frequency);

    const buzzBp = ctx.createBiquadFilter();
    buzzBp.type = 'bandpass';
    buzzBp.frequency.setValueAtTime(1400, now);
    buzzBp.Q.value = 1.4;

    const buzzGain = ctx.createGain();
    buzzGain.gain.setValueAtTime(0.0001, now);
    buzzGain.gain.linearRampToValueAtTime(0.24, now + 0.01);
    buzzGain.gain.setValueAtTime(0.18, now + 0.11);
    buzzGain.gain.setValueAtTime(0.28, now + 0.16);
    buzzGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    buzz.connect(buzzBp);
    buzzBp.connect(buzzGain);
    this._routeDryWet(buzzGain, 0.85, 0.45);

    buzz.start(now);
    buzzMod.start(now);
    this._trackSource(buzz, now + duration + 0.02);
    this._trackSource(buzzMod, now + duration + 0.02);

    // High-voltage snap crackles
    const snapCount = 6;
    for (let i = 0; i < snapCount; i++) {
      const t = now + i * 0.055 + Math.random() * 0.03;
      const snap = ctx.createBufferSource();
      snap.buffer = this.noiseBuffer;

      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(2800 + Math.random() * 2600, t);
      hp.Q.value = 1.8;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.28 * (1 - i * 0.1), t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.032);

      snap.connect(hp);
      hp.connect(g);
      this._routeDryWet(g, 0.9, 0.35);

      snap.start(t, Math.random() * 0.5, 0.035);
      this._trackSource(snap, t + 0.04);
    }
  }

  /**
   * Play a short crisp pencil scratch sound for signing the meter clipboard (`E`).
   *
   * @returns {void}
   */
  playSignCheck() {
    if (!this._ensureReady()) {
      return;
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Two-stroke checkmark: quick downward tick + longer upward stroke
    const strokes = [
      { offset: 0.0, dur: 0.045, fStart: 2800, fEnd: 3600, amp: 0.15 },
      { offset: 0.06, dur: 0.085, fStart: 3200, fEnd: 4600, amp: 0.18 },
    ];

    for (const s of strokes) {
      const t = now + s.offset;
      const scratch = ctx.createBufferSource();
      scratch.buffer = this.noiseBuffer;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(s.fStart, t);
      bp.frequency.linearRampToValueAtTime(s.fEnd, t + s.dur);
      bp.Q.value = 3.5;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(s.amp, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + s.dur);

      scratch.connect(bp);
      bp.connect(g);
      this._routeDryWet(g, 0.95, 0.12);

      scratch.start(t, Math.random() * 0.5, s.dur + 0.01);
      this._trackSource(scratch, t + s.dur + 0.015);
    }
  }

  /**
   * Play a controlled jumpscare shock:
   * low-frequency sub-drop + dissonant metallic screech + fading high-pitched tinnitus tone.
   * Safely routed through the master DynamicsCompressorNode limiter.
   *
   * @returns {void}
   */
  playJumpscare() {
    if (!this._ensureReady()) {
      return;
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;

    // 1. Sub-bass drop
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(115, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.65);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.65, now);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.78);

    sub.connect(subGain);
    this._routeDryWet(subGain, 0.9, 0.4);
    sub.start(now);
    this._trackSource(sub, now + 0.82);

    // 2. Dissonant metallic screech cluster
    const screechFreqs = [587.33, 622.25, 830.61, 1174.66];
    for (let i = 0; i < screechFreqs.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'sawtooth' : 'square';
      const base = screechFreqs[i];
      osc.frequency.setValueAtTime(base, now);
      osc.frequency.exponentialRampToValueAtTime(base * (i % 2 === 0 ? 1.18 : 0.88), now + 0.55);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1450, now);
      bp.Q.value = 1.2;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.14, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.62);

      osc.connect(bp);
      bp.connect(g);
      this._routeDryWet(g, 0.7, 0.65);
      osc.start(now);
      this._trackSource(osc, now + 0.65);
    }

    // Burst of harsh noise impact
    const burst = ctx.createBufferSource();
    burst.buffer = this.noiseBuffer;
    const burstHp = ctx.createBiquadFilter();
    burstHp.type = 'highpass';
    burstHp.frequency.setValueAtTime(900, now);
    const burstGain = ctx.createGain();
    burstGain.gain.setValueAtTime(0.32, now);
    burstGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);

    burst.connect(burstHp);
    burstHp.connect(burstGain);
    this._routeDryWet(burstGain, 0.75, 0.55);
    burst.start(now, Math.random() * 0.4, 0.36);
    this._trackSource(burst, now + 0.38);

    // 3. Fading high-pitched tinnitus tone
    const tinnitus = ctx.createOscillator();
    tinnitus.type = 'sine';
    tinnitus.frequency.setValueAtTime(3450, now + 0.08);

    const tinGain = ctx.createGain();
    tinGain.gain.setValueAtTime(0.0001, now);
    tinGain.gain.linearRampToValueAtTime(0.055, now + 0.28);
    tinGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.1);

    tinnitus.connect(tinGain);
    this._routeDryWet(tinGain, 0.9, 0.15);
    tinnitus.start(now + 0.08);
    this._trackSource(tinnitus, now + 2.15);
  }

  /**
   * Start the eerie out-of-tune Chinese pentatonic Peking opera radio loop:
   * portamento vocal oscillator + vibrato + radio bandpass (600-2200Hz) + vinyl static crackle.
   * Safe to call if already running (idempotent).
   *
   * @returns {void}
   */
  startOperaRadio() {
    if (!this._ensureReady() || this._operaRunning) {
      return;
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Radio speaker bandpass chain (600Hz - 2200Hz)
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(600, now);
    hp.Q.value = 0.8;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2200, now);
    lp.Q.value = 1.4;

    const radioPeak = ctx.createBiquadFilter();
    radioPeak.type = 'peaking';
    radioPeak.frequency.setValueAtTime(1250, now);
    radioPeak.Q.value = 2.0;
    radioPeak.gain.value = 4.5;

    const radioOut = ctx.createGain();
    radioOut.gain.setValueAtTime(0.0001, now);
    radioOut.gain.linearRampToValueAtTime(0.24, now + 0.35);

    hp.connect(lp);
    lp.connect(radioPeak);
    radioPeak.connect(radioOut);
    this._routeDryWet(radioOut, 0.65, 0.65);

    // Peking opera falsetto voice (two slightly detuned oscillators for nasal warble)
    const voiceA = ctx.createOscillator();
    voiceA.type = 'triangle';
    voiceA.frequency.setValueAtTime(OPERA_SCALE_HZ[2], now);

    const voiceB = ctx.createOscillator();
    voiceB.type = 'sine';
    voiceB.frequency.setValueAtTime(OPERA_SCALE_HZ[2] * 1.007, now);

    // Expressive opera vibrato LFO
    const vibrato = ctx.createOscillator();
    vibrato.type = 'sine';
    vibrato.frequency.setValueAtTime(5.8, now);

    const vibratoDepthA = ctx.createGain();
    vibratoDepthA.gain.value = 16;
    const vibratoDepthB = ctx.createGain();
    vibratoDepthB.gain.value = 20;

    vibrato.connect(vibratoDepthA);
    vibrato.connect(vibratoDepthB);
    vibratoDepthA.connect(voiceA.frequency);
    vibratoDepthB.connect(voiceB.frequency);

    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(0.0001, now);

    voiceA.connect(voiceGain);
    voiceB.connect(voiceGain);
    voiceGain.connect(hp);

    // Continuous radio static & vinyl crackle bed
    const staticSource = ctx.createBufferSource();
    staticSource.buffer = this.noiseBuffer;
    staticSource.loop = true;

    const staticGain = ctx.createGain();
    staticGain.gain.setValueAtTime(0.11, now);

    staticSource.connect(staticGain);
    staticGain.connect(hp);

    voiceA.start(now);
    voiceB.start(now);
    vibrato.start(now);
    staticSource.start(now);

    this._operaRunning = true;
    this._operaNodes = {
      hp,
      lp,
      radioPeak,
      radioOut,
      voiceA,
      voiceB,
      vibrato,
      vibratoDepthA,
      vibratoDepthB,
      voiceGain,
      staticSource,
      staticGain,
    };

    // Schedule eerie pentatonic portamento phrases & vinyl pops
    let noteIdx = 2;
    let firstStep = true;
    const stepPhrase = () => {
      if (!this._operaRunning || !this._operaNodes || !this.ctx) {
        return;
      }

      const t = this.ctx.currentTime;
      const jump = Math.floor(Math.random() * 3) - 1;
      noteIdx = Math.max(0, Math.min(OPERA_SCALE_HZ.length - 1, noteIdx + (jump === 0 ? 1 : jump)));

      // Out-of-tune tape warble detune (-25 to +30 cents)
      const detuneFactor = 0.985 + Math.random() * 0.032;
      const targetHz = OPERA_SCALE_HZ[noteIdx] * detuneFactor;
      const glideTime = 0.14 + Math.random() * 0.18;

      voiceA.frequency.setTargetAtTime(targetHz, t, glideTime);
      voiceB.frequency.setTargetAtTime(targetHz * 1.007, t, glideTime);

      // Breath pause or haunting rising cry (sing immediately on start)
      const isPause = !firstStep && Math.random() < 0.22;
      firstStep = false;
      const holdMs = isPause ? 360 + Math.random() * 320 : 420 + Math.random() * 480;
      voiceGain.gain.setTargetAtTime(isPause ? 0.01 : 0.22 + Math.random() * 0.12, t, 0.06);

      // Occasional vinyl crackle pop
      if (Math.random() < 0.7) {
        this._spawnVinylPop(hp, t + Math.random() * 0.25);
      }

      this._operaTimer = this._scheduleTimer(stepPhrase, holdMs);
    };

    stepPhrase();
  }

  /**
   * Stop the Peking opera radio anomaly loop and release its oscillators and timers.
   *
   * @returns {void}
   */
  stopOperaRadio() {
    if (this._operaTimer !== null) {
      clearTimeout(this._operaTimer);
      this._activeTimers.delete(this._operaTimer);
      this._operaTimer = null;
    }

    if (!this._operaRunning || !this._operaNodes) {
      this._operaRunning = false;
      this._operaNodes = null;
      return;
    }

    const nodes = this._operaNodes;
    this._operaRunning = false;
    this._operaNodes = null;

    if (!this.ctx) {
      return;
    }

    const now = this.ctx.currentTime;
    try {
      nodes.radioOut.gain.cancelScheduledValues(now);
      nodes.radioOut.gain.setValueAtTime(Math.max(0.0001, nodes.radioOut.gain.value), now);
      nodes.radioOut.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);

      const stopAt = now + 0.1;
      nodes.voiceA.stop(stopAt);
      nodes.voiceB.stop(stopAt);
      nodes.vibrato.stop(stopAt);
      nodes.staticSource.stop(stopAt);
    } catch {
      // Ignore already stopped nodes
    }

    this._scheduleTimer(() => {
      for (const node of [
        nodes.hp,
        nodes.lp,
        nodes.radioPeak,
        nodes.radioOut,
        nodes.vibratoDepthA,
        nodes.vibratoDepthB,
        nodes.voiceGain,
        nodes.staticGain,
      ]) {
        try {
          node.disconnect();
        } catch {
          // Ignore
        }
      }
    }, 150);
  }

  /**
   * Cleanly stop all loops/oscillators, clear pending timers, disconnect nodes,
   * and close the AudioContext.
   *
   * @returns {void}
   */
  dispose() {
    if (this._disposed) {
      return;
    }

    this.stopOperaRadio();
    this.stopAmbience();
    this._stopRedLayer();

    for (const timerId of this._activeTimers) {
      clearTimeout(timerId);
    }
    this._activeTimers.clear();

    for (const source of this._activeSources) {
      try {
        source.stop();
        source.disconnect();
      } catch {
        // Ignore
      }
    }
    this._activeSources.clear();

    this._disposed = true;

    const nodes = [
      this.dryBus,
      this.wetBus,
      this.convolver,
      this.wetReturn,
      this.limiter,
      this.masterGain,
    ];
    for (const node of nodes) {
      if (node) {
        try {
          node.disconnect();
        } catch {
          // Ignore
        }
      }
    }

    if (this.ctx) {
      try {
        this.ctx.close().catch(() => {});
      } catch {
        // Ignore
      }
    }

    this.ctx = null;
    this.dryBus = null;
    this.wetBus = null;
    this.convolver = null;
    this.wetReturn = null;
    this.limiter = null;
    this.masterGain = null;
    this.noiseBuffer = null;
  }

  // ---------------------------------------------------------------------------
  // Internal helpers
  // ---------------------------------------------------------------------------

  /**
   * Ensure AudioContext is initialized and attempt non-blocking resume if suspended.
   * @returns {boolean} True when ready to schedule Web Audio nodes.
   */
  _ensureReady() {
    if (this._disposed) {
      return false;
    }
    const ctx = this.init();
    if (!ctx) {
      return false;
    }
    if (ctx.state === 'suspended') {
      try {
        ctx.resume().catch(() => {});
      } catch {
        // Ignore autoplay rejection before user gesture
      }
    }
    return true;
  }

  /**
   * Apply current mute and volume values smoothly to masterGain.
   */
  _applyMasterGain() {
    if (!this.ctx || !this.masterGain) {
      return;
    }
    const target = this._muted ? 0 : this._masterVolume;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(target, now, 0.015);
  }

  /**
   * Connect an audio node into both dry and stairwell reverb wet buses.
   * @param {AudioNode} node
   * @param {number} dryLevel
   * @param {number} wetLevel
   */
  _routeDryWet(node, dryLevel, wetLevel) {
    if (!this.ctx || !this.dryBus || !this.wetBus) {
      return;
    }
    if (dryLevel > 0) {
      const dg = this.ctx.createGain();
      dg.gain.value = dryLevel;
      node.connect(dg);
      dg.connect(this.dryBus);
    }
    if (wetLevel > 0) {
      const wg = this.ctx.createGain();
      wg.gain.value = wetLevel;
      node.connect(wg);
      wg.connect(this.wetBus);
    }
  }

  /**
   * Start the 38Hz sub-bass drone and unstable electrical crackle for `'red'` light mode.
   */
  _startRedLayer() {
    if (!this.ctx || this._redDroneNodes) {
      return;
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;

    const droneGain = ctx.createGain();
    droneGain.gain.setValueAtTime(0.0001, now);
    droneGain.gain.linearRampToValueAtTime(0.2, now + 0.25);
    droneGain.connect(this.dryBus);

    // 38Hz oppressive sub-bass drone
    const sub38 = ctx.createOscillator();
    sub38.type = 'sine';
    sub38.frequency.setValueAtTime(38, now);

    // Subtle 76Hz harmonic for audibility on laptop speakers
    const sub76 = ctx.createOscillator();
    sub76.type = 'triangle';
    sub76.frequency.setValueAtTime(76, now);
    const g76 = ctx.createGain();
    g76.gain.value = 0.22;

    sub38.connect(droneGain);
    sub76.connect(g76);
    g76.connect(droneGain);

    sub38.start(now);
    sub76.start(now);

    this._redDroneNodes = {
      droneGain,
      sub38,
      sub76,
      g76,
    };

    const scheduleCrackle = () => {
      if (!this._redDroneNodes || !this.ctx || this._disposed) {
        return;
      }
      this._spawnRedCrackle();
      this._redCrackleTimer = this._scheduleTimer(scheduleCrackle, 180 + Math.random() * 680);
    };
    this._redCrackleTimer = this._scheduleTimer(scheduleCrackle, 140);
  }

  /**
   * Stop the `'red'` light mode sub-bass drone and crackle timer.
   */
  _stopRedLayer() {
    if (this._redCrackleTimer !== null) {
      clearTimeout(this._redCrackleTimer);
      this._activeTimers.delete(this._redCrackleTimer);
      this._redCrackleTimer = null;
    }

    if (!this._redDroneNodes) {
      return;
    }

    const { droneGain, sub38, sub76, g76 } = this._redDroneNodes;
    this._redDroneNodes = null;

    if (!this.ctx) {
      return;
    }

    const now = this.ctx.currentTime;
    try {
      droneGain.gain.cancelScheduledValues(now);
      droneGain.gain.setValueAtTime(Math.max(0.0001, droneGain.gain.value), now);
      droneGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
      sub38.stop(now + 0.1);
      sub76.stop(now + 0.1);
    } catch {
      // Ignore
    }

    this._scheduleTimer(() => {
      for (const n of [droneGain, g76]) {
        try {
          n.disconnect();
        } catch {
          // Ignore
        }
      }
    }, 150);
  }

  /**
   * Trigger a subtle unstable electrical filament crackle during `'red'` mode.
   */
  _spawnRedCrackle() {
    if (!this.ctx || !this.noiseBuffer || this._disposed) {
      return;
    }
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1900 + Math.random() * 2400, now);
    bp.Q.value = 3.0;

    const g = ctx.createGain();
    const amp = 0.025 + Math.random() * 0.045;
    g.gain.setValueAtTime(amp, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);

    src.connect(bp);
    bp.connect(g);
    this._routeDryWet(g, 0.75, 0.35);

    src.start(now, Math.random() * 0.6, 0.03);
    this._trackSource(src, now + 0.035);
  }

  /**
   * Trigger a brief vinyl static pop routed through the radio bandpass filter.
   * @param {AudioNode} targetFilter
   * @param {number} when
   */
  _spawnVinylPop(targetFilter, when) {
    if (!this.ctx || !this.noiseBuffer || this._disposed) {
      return;
    }
    const pop = this.ctx.createBufferSource();
    pop.buffer = this.noiseBuffer;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18 + Math.random() * 0.14, when);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.012);

    pop.connect(g);
    g.connect(targetFilter);
    pop.start(when, Math.random() * 0.7, 0.014);
    this._trackSource(pop, when + 0.018);
  }

  /**
   * Build a procedural stereo concrete stairwell impulse response (~1.4s tail)
   * with early corridor slapback reflections and low-pass damped exponential decay.
   *
   * @param {AudioContext} ctx
   * @param {number} durationSeconds
   * @returns {AudioBuffer}
   */
  _buildHallwayImpulse(ctx, durationSeconds) {
    const sampleRate = ctx.sampleRate;
    const length = Math.max(1, Math.floor(sampleRate * durationSeconds));
    const impulse = ctx.createBuffer(2, length, sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lpState = 0;

      for (let i = 0; i < length; i++) {
        const norm = i / length;
        const decay = Math.exp(-4.1 * norm);

        // One-pole lowpass darkening over time to mimic concrete & plaster absorption
        const white = Math.random() * 2 - 1;
        const cutoffAlpha = 0.35 * (1 - norm * 0.75) + 0.05;
        lpState += cutoffAlpha * (white - lpState);

        let sample = lpState * decay * 0.45;

        // Early concrete corridor slapback reflections
        const tap1 = Math.floor(sampleRate * (ch === 0 ? 0.018 : 0.023));
        const tap2 = Math.floor(sampleRate * (ch === 0 ? 0.044 : 0.039));
        const tap3 = Math.floor(sampleRate * 0.075);
        if (i === tap1) sample += 0.32;
        if (i === tap2) sample -= 0.2;
        if (i === tap3) sample += 0.12;

        data[i] = sample;
      }
    }

    return impulse;
  }

  /**
   * Create a reusable white-noise AudioBuffer.
   * @param {AudioContext} ctx
   * @param {number} durationSeconds
   * @returns {AudioBuffer}
   */
  _buildNoiseBuffer(ctx, durationSeconds) {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSeconds));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  /**
   * Schedule a timer and track it so `dispose()` cancels all pending callbacks.
   * @param {() => void} fn
   * @param {number} delayMs
   * @returns {number}
   */
  _scheduleTimer(fn, delayMs) {
    const id = setTimeout(() => {
      this._activeTimers.delete(id);
      if (!this._disposed) {
        fn();
      }
    }, delayMs);
    this._activeTimers.add(id);
    return id;
  }

  /**
   * Track a scheduled one-shot source node and stop/cleanup automatically.
   * @param {AudioScheduledSourceNode} source
   * @param {number} stopAtTime
   */
  _trackSource(source, stopAtTime) {
    this._activeSources.add(source);
    source.onended = () => {
      this._activeSources.delete(source);
      try {
        source.disconnect();
      } catch {
        // Ignore
      }
    };
    try {
      source.stop(stopAtTime);
    } catch {
      // Ignore if buffer source used duration argument or already stopped
    }
  }
}
