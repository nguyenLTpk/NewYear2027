import { PENTATONIC } from './config';

type Ctx = AudioContext;

/** Procedural Web Audio synth: đàn tranh-style plucks, droplets, chimes, hum and fireworks. */
export class AudioEngine {
  private ctx: Ctx | null = null;
  private master: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private hum: { osc: OscillatorNode; osc2: OscillatorNode; filter: BiquadFilterNode; gain: GainNode } | null = null;
  private pad: { nodes: AudioScheduledSourceNode[]; gain: GainNode } | null = null;
  private muted = false;

  get ready(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  /** Must be called from a user gesture. */
  unlock(): void {
    if (!this.ctx) {
      const AC: typeof AudioContext | undefined =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.ratio.value = 3.5;
      comp.attack.value = 0.005;
      comp.release.value = 0.25;
      comp.connect(ctx.destination);
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      this.master.connect(comp);
      // procedural convolution reverb
      const convolver = ctx.createConvolver();
      convolver.buffer = this.makeImpulse(ctx, 2.4, 2.8);
      this.reverbSend = ctx.createGain();
      this.reverbSend.gain.value = 0.32;
      this.reverbSend.connect(convolver);
      convolver.connect(this.master);
      this.noiseBuffer = this.makeNoise(ctx);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  suspend(): void {
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
  }

  resume(): void {
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx && this.master) {
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(m ? 0 : 0.8, t, 0.05);
    }
  }

  private makeImpulse(ctx: Ctx, seconds: number, decay: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  private makeNoise(ctx: Ctx): AudioBuffer {
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  private out(node: AudioNode, wet = 0.5): void {
    if (!this.master || !this.reverbSend || !this.ctx) return;
    node.connect(this.master);
    if (wet > 0) {
      const g = this.ctx.createGain();
      g.gain.value = wet;
      node.connect(g);
      g.connect(this.reverbSend);
    }
  }

  /** Plucked zither voice with the characteristic upward bend into pitch and late vibrato. */
  pluck(freq: number, when = 0, gain = 0.22, decay = 1.6, wet = 0.55): void {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime + when;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(gain, t + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(freq * 7, t);
    lp.frequency.exponentialRampToValueAtTime(freq * 1.8, t + decay * 0.6);
    const o1 = ctx.createOscillator();
    o1.type = 'triangle';
    o1.frequency.setValueAtTime(freq * 0.985, t);
    o1.frequency.exponentialRampToValueAtTime(freq, t + 0.06);
    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(freq * 2.003, t);
    const g2 = ctx.createGain();
    g2.gain.value = 0.35;
    const vib = ctx.createOscillator();
    vib.frequency.value = 5.5;
    const vibGain = ctx.createGain();
    vibGain.gain.setValueAtTime(0, t);
    vibGain.gain.linearRampToValueAtTime(freq * 0.006, t + 0.45);
    vib.connect(vibGain);
    vibGain.connect(o1.frequency);
    o1.connect(lp);
    o2.connect(g2);
    g2.connect(lp);
    lp.connect(env);
    this.out(env, wet);
    for (const o of [o1, o2, vib]) {
      o.start(t);
      o.stop(t + decay + 0.05);
    }
  }

  /** Inharmonic bell partial layered over chimes. */
  bell(freq: number, when = 0, gain = 0.08): void {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime + when;
    for (const [ratio, g, d] of [[1, 1, 1.8], [2.76, 0.45, 1.1], [5.4, 0.2, 0.6]] as const) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq * ratio;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.exponentialRampToValueAtTime(gain * g, t + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(env);
      this.out(env, 0.6);
      o.start(t);
      o.stop(t + d + 0.05);
    }
  }

  droplet(when = 0, gain = 0.3): void {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(1900, t);
    o.frequency.exponentialRampToValueAtTime(520, t + 0.14);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(gain, t + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    o.connect(env);
    this.out(env, 0.8);
    o.start(t);
    o.stop(t + 0.4);
  }

  /** Staggered pentatonic chord for the island reveal. */
  revealChord(when = 0): void {
    this.pluck(261.63, when, 0.2, 2.6);
    PENTATONIC.forEach((f, i) => this.pluck(f, when + 0.09 * (i + 1), 0.16, 2.4));
    this.bell(1046.5, when + 0.7, 0.05);
  }

  /** Ascending pluck for consecutive lantern hits + bell overtone. */
  lanternChime(combo: number, celestial: boolean): void {
    const idx = combo % PENTATONIC.length;
    const octave = combo >= PENTATONIC.length ? 2 : 1;
    const f = PENTATONIC[idx] * octave * (Math.random() < 0.3 ? 0.5 : 1);
    this.pluck(f, 0, 0.24, 1.4);
    this.bell(f * 2, 0.02, celestial ? 0.09 : 0.05);
    if (celestial) {
      this.pluck(f * 1.5, 0.08, 0.14, 1.6);
      this.pluck(f * 2, 0.16, 0.12, 1.8);
    }
  }

  startHum(): void {
    const ctx = this.ctx;
    if (!ctx || this.muted || this.hum) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(130.81, t);
    osc.frequency.linearRampToValueAtTime(196, t + 1.1);
    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(261.63, t);
    osc2.frequency.linearRampToValueAtTime(392, t + 1.1);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 6;
    filter.frequency.setValueAtTime(220, t);
    filter.frequency.exponentialRampToValueAtTime(1400, t + 1.1);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.07, t + 0.15);
    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    this.out(gain, 0.3);
    osc.start(t);
    osc2.start(t);
    this.hum = { osc, osc2, filter, gain };
  }

  stopHum(): void {
    const ctx = this.ctx;
    const h = this.hum;
    if (!ctx || !h) return;
    const t = ctx.currentTime;
    h.gain.gain.cancelScheduledValues(t);
    h.gain.gain.setTargetAtTime(0.0001, t, 0.03);
    h.osc.stop(t + 0.2);
    h.osc2.stop(t + 0.2);
    this.hum = null;
  }

  whoosh(strength: number): void {
    const ctx = this.ctx;
    if (!ctx || this.muted || !this.noiseBuffer) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(400, t);
    bp.frequency.exponentialRampToValueAtTime(2400, t + 0.35);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.12 * strength + 0.02, t + 0.05);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    src.connect(bp);
    bp.connect(env);
    this.out(env, 0.2);
    src.start(t);
    src.stop(t + 0.5);
  }

  land(impact: number): void {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(70, t + 0.15);
    const env = ctx.createGain();
    const g = Math.min(0.25, 0.04 + impact * 0.012);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(g, t + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    o.connect(env);
    this.out(env, 0.15);
    o.start(t);
    o.stop(t + 0.25);
    this.bell(1568, 0.01, 0.025 + Math.min(impact, 15) * 0.002);
  }

  /** Soft filtered-noise thump with a little crackle tail. */
  fireworkThump(when = 0): void {
    const ctx = this.ctx;
    if (!ctx || this.muted || !this.noiseBuffer) return;
    const t = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(320, t);
    lp.frequency.exponentialRampToValueAtTime(90, t + 0.4);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.45, t + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    src.connect(lp);
    lp.connect(env);
    this.out(env, 0.5);
    src.start(t, Math.random());
    src.stop(t + 0.65);
    const crackle = ctx.createBufferSource();
    crackle.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 4000;
    const cenv = ctx.createGain();
    cenv.gain.setValueAtTime(0.0001, t + 0.1);
    cenv.gain.exponentialRampToValueAtTime(0.05, t + 0.15);
    cenv.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    crackle.connect(hp);
    hp.connect(cenv);
    this.out(cenv, 0.6);
    crackle.start(t + 0.1, Math.random());
    crackle.stop(t + 0.95);
  }

  /** Low "trống" hit: pitched sine thump with a skin-noise attack. */
  drum(when = 0, gain = 0.32, pitch = 92): void {
    const ctx = this.ctx;
    if (!ctx || this.muted || !this.noiseBuffer) return;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(pitch * 1.9, t);
    o.frequency.exponentialRampToValueAtTime(pitch, t + 0.09);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    o.connect(env);
    this.out(env, 0.25);
    o.start(t);
    o.stop(t + 0.45);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900;
    const ne = ctx.createGain();
    ne.gain.setValueAtTime(0.0001, t);
    ne.gain.exponentialRampToValueAtTime(gain * 0.25, t + 0.003);
    ne.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    src.connect(bp);
    bp.connect(ne);
    this.out(ne, 0.1);
    src.start(t, Math.random());
    src.stop(t + 0.08);
  }

  /** Bright "chũm chọe" cymbal splash. */
  cymbal(when = 0, gain = 0.07): void {
    const ctx = this.ctx;
    if (!ctx || this.muted || !this.noiseBuffer) return;
    const t = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 5200;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(gain, t + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
    src.connect(hp);
    hp.connect(env);
    this.out(env, 0.5);
    src.start(t, Math.random());
    src.stop(t + 1.15);
  }

  /** Temple gong: inharmonic partials with a slow swell. */
  gong(when = 0, gain = 0.16): void {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime + when;
    for (const [ratio, g, d] of [[1, 1, 4.2], [1.48, 0.5, 3.2], [2.1, 0.35, 2.4], [2.76, 0.2, 1.6]] as const) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(98 * ratio * 1.02, t);
      o.frequency.exponentialRampToValueAtTime(98 * ratio, t + 0.4);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.exponentialRampToValueAtTime(gain * g, t + 0.05);
      env.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(env);
      this.out(env, 0.7);
      o.start(t);
      o.stop(t + d + 0.05);
    }
  }

  /** Countdown tick (last ten seconds before Giao Thừa). */
  tick(final = false): void {
    if (!this.ctx || this.muted) return;
    this.drum(0, final ? 0.4 : 0.22, final ? 70 : 110);
    this.bell(final ? 1568 : 1046.5, 0.01, final ? 0.08 : 0.05);
  }

  /** Brush swish for "Xin Chữ". */
  brush(duration = 1.4): void {
    const ctx = this.ctx;
    if (!ctx || this.muted || !this.noiseBuffer) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.7;
    bp.frequency.setValueAtTime(1400, t);
    bp.frequency.linearRampToValueAtTime(2600, t + duration);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.05, t + 0.08);
    env.gain.setValueAtTime(0.05, t + duration * 0.7);
    env.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    src.connect(bp);
    bp.connect(env);
    this.out(env, 0.2);
    src.start(t, Math.random());
    src.stop(t + duration + 0.05);
    this.pluck(PENTATONIC[0], duration * 0.95, 0.1, 1.8);
    this.bell(2093, duration, 0.035);
  }

  /**
   * Finale score (original): firework thumps, then a short festive pentatonic tune on zither
   * over trống and chũm chọe, closing on a sustained chord and bells. ~8 s.
   */
  climax(burstDelays: readonly number[], rise: number): void {
    if (!this.ctx || this.muted) return;
    burstDelays.forEach((d) => this.fireworkThump(d + rise));
    this.gong(0.05, 0.14);
    // C4 D4 F4 G4 A4 C5 D5 F5 G5 A5 C6
    const S = [261.63, 293.66, 349.23, 392, 440, 523.25, 587.33, 698.46, 783.99, 880, 1046.5];
    const beat = 0.27;
    const start = 2.1;
    // [beat position, scale index, length in beats]
    const tune: Array<[number, number, number]> = [
      [0, 5, 0.5], [0.5, 6, 0.5], [1, 7, 0.5], [1.5, 8, 0.5], [2, 9, 1], [3, 8, 0.5], [3.5, 7, 0.5],
      [4, 6, 0.5], [4.5, 7, 0.5], [5, 8, 1], [6, 10, 1.5], [7.5, 9, 0.5],
      [8, 10, 0.5], [8.5, 9, 0.5], [9, 8, 0.5], [9.5, 7, 0.5], [10, 8, 0.5], [10.5, 6, 0.5], [11, 5, 1],
      [12, 6, 0.5], [12.5, 7, 0.5], [13, 8, 0.5], [13.5, 9, 0.5], [14, 10, 2.5],
    ];
    for (const [b, idx, len] of tune) this.pluck(S[idx], start + b * beat, 0.15, Math.max(0.9, len * beat * 3), 0.55);
    // harmony an octave below on the strong beats
    for (let b = 0; b < 16; b += 2) {
      const root = b % 8 < 4 ? S[0] : S[3];
      this.pluck(root, start + b * beat, 0.11, 1.6, 0.4);
      this.drum(start + b * beat, b % 8 === 0 ? 0.34 : 0.22);
      this.drum(start + (b + 1.5) * beat, 0.12, 120);
    }
    this.cymbal(start, 0.06);
    this.cymbal(start + 8 * beat, 0.06);
    // sustained close: chord + bells as the caption locks in
    const end = start + 14 * beat;
    [130.81, 196, 261.63, 392, 523.25].forEach((f, i) => this.pluck(f, end + i * 0.06, 0.13, 3.8, 0.75));
    [1046.5, 1318.5, 1568].forEach((f, i) => this.bell(f, end + 0.3 + i * 0.22, 0.05));
    this.cymbal(end, 0.08);
    this.drum(end, 0.4, 80);
  }

  /** Cá Chép Vượt Vũ Môn: splash + rising pentatonic glissando. */
  koiLeap(): void {
    if (!this.ctx || this.muted) return;
    this.droplet(0, 0.22);
    PENTATONIC.forEach((f, i) => this.pluck(f * 1.5, 0.05 + i * 0.06, 0.08, 1.0, 0.7));
    this.bell(2093, 0.45, 0.04);
  }

  /** Soft rustle of leaves + plucked chord (tree hotspot). */
  rustle(): void {
    const ctx = this.ctx;
    if (!ctx || this.muted || !this.noiseBuffer) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3200;
    bp.Q.value = 0.8;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.09, t + 0.05);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    src.connect(bp);
    bp.connect(env);
    this.out(env, 0.3);
    src.start(t, Math.random());
    src.stop(t + 0.75);
    [PENTATONIC[0], PENTATONIC[2], PENTATONIC[4]].forEach((f, i) => this.pluck(f, 0.04 + i * 0.07, 0.1, 1.3));
  }

  /** Warm gate chime + fluttering sparkle for the golden butterflies. */
  gateChime(): void {
    if (!this.ctx || this.muted) return;
    [523.25, 659.25, 783.99].forEach((f, i) => this.bell(f, i * 0.05, 0.06));
    for (let i = 0; i < 8; i++) this.pluck(PENTATONIC[(i * 2) % PENTATONIC.length] * 2, 0.25 + i * 0.05, 0.035, 0.4, 0.8);
  }

  /** Playful synthesized goat bleat ("mehh") with a tiny bell. */
  bleat(): void {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(380, t);
    o.frequency.linearRampToValueAtTime(440, t + 0.08);
    o.frequency.linearRampToValueAtTime(360, t + 0.42);
    const vib = ctx.createOscillator();
    vib.frequency.value = 11;
    const vg = ctx.createGain();
    vg.gain.value = 22;
    vib.connect(vg);
    vg.connect(o.frequency);
    const formant = ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.frequency.value = 1150;
    formant.Q.value = 3;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.12, t + 0.04);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.48);
    o.connect(formant);
    formant.connect(env);
    this.out(env, 0.25);
    o.start(t);
    vib.start(t);
    o.stop(t + 0.5);
    vib.stop(t + 0.5);
    this.bell(1568, 0.05, 0.05);
  }

  /** Coin-like chime for a collected lì xì. */
  coin(): void {
    if (!this.ctx || this.muted) return;
    this.bell(1975.5, 0, 0.06);
    this.bell(2637, 0.08, 0.05);
    this.pluck(1046.5, 0.12, 0.1, 0.8);
  }

  /** Soft whoosh + upward plucks as a wish lantern is released. */
  releaseLantern(): void {
    if (!this.ctx || this.muted) return;
    this.whoosh(0.4);
    [0, 2, 4, 5].forEach((k, i) => this.pluck(PENTATONIC[k], 0.15 + i * 0.12, 0.1, 1.8));
  }

  /** Quiet far-away firework (Giao Thừa mood). */
  distantFirework(): void {
    const ctx = this.ctx;
    if (!ctx || this.muted || !this.noiseBuffer) return;
    const t = ctx.currentTime + 0.35;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 160;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.12, t + 0.02);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
    src.connect(lp);
    lp.connect(env);
    this.out(env, 0.7);
    src.start(t, Math.random());
    src.stop(t + 0.85);
  }

  /** Shimmer when the world evolves to a new tier. */
  tierUp(tier: number): void {
    if (!this.ctx || this.muted) return;
    const base = PENTATONIC[tier % PENTATONIC.length];
    [1, 1.5, 2].forEach((m, i) => this.pluck(base * m, i * 0.09, 0.1, 2.2, 0.7));
    this.bell(base * 4, 0.3, 0.04);
  }

  /** Pre-climax harmonic swell (7/8). */
  resonance(): void {
    if (!this.ctx || this.muted) return;
    [261.63, 392, 523.25, 783.99, 1046.5].forEach((f, i) => this.pluck(f, i * 0.35, 0.07 + i * 0.012, 3.2, 0.8));
    [1318.5, 1568].forEach((f, i) => this.bell(f, 1.6 + i * 0.4, 0.04));
  }

  /** Very quiet open-fifth pad for atmosphere. */
  startPad(): void {
    const ctx = this.ctx;
    if (!ctx || this.pad) return;
    const t = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.028, t + 4);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 700;
    lp.connect(gain);
    this.out(gain, 0.8);
    const nodes: AudioScheduledSourceNode[] = [];
    for (const [f, detune] of [[130.81, -4], [196, 3], [261.63, 5]] as const) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      o.detune.value = detune;
      o.connect(lp);
      o.start(t);
      nodes.push(o);
    }
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.08;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 250;
    lfo.connect(lfoGain);
    lfoGain.connect(lp.frequency);
    lfo.start(t);
    nodes.push(lfo);
    this.pad = { nodes, gain };
  }

  dispose(): void {
    this.stopHum();
    if (this.pad) {
      this.pad.nodes.forEach((n) => {
        try {
          n.stop();
        } catch {
          /* already stopped */
        }
      });
      this.pad = null;
    }
    if (this.ctx) void this.ctx.close();
    this.ctx = null;
  }
}
