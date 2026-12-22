import { BRIDGES, CENTER_WALK_R, ISLETS } from '../core/worldLayout';
import { RELATION_INFO, type CompanionId, type ZodiacDef } from '../data/zodiacs';

/**
 * Encounter chrome for the 3D mini-games — a slim bar at the bottom of the screen, never a dialog
 * over the scene (the action happens in 3D: see paradeController / encounterFx):
 * - Gõ Nhịp Đàn Tranh: a 4–5 note Vietnamese pentatonic phrase (hò xự xang xê cống) per companion;
 *   tap when the ground ring closes on the gold circle. A beat plays itself only after 6 s of silence.
 * - Đấu Sừng: festival drum beats every 0.5 s; each "Húc!" sends both rivals charging into each other,
 *   hits on the beat fill the gauge faster. No fail state, idle players are carried through.
 */

export interface EncounterCallbacks {
  onChimeBeat(i: number, perfect: boolean, freq: number): void;
  onDuelTap(level: number, onBeat: boolean): void;
  onDuelBeat(i: number): void;
  onEncourage(): void;
}

// C5 D5 F5 G5 A5 C6 D6 — the hơi Bắc pentatonic (hò xự xang xê cống)
const N = { C5: 523.25, D5: 587.33, F5: 698.46, G5: 783.99, A5: 880.0, C6: 1046.5, D6: 1174.66 } as const;
/** Each Gõ Nhịp companion sings its own little phrase. */
const PHRASES: Partial<Record<CompanionId, readonly number[]>> = {
  mao: [N.A5, N.G5, N.A5, N.C6, N.A5],
  hoi: [N.F5, N.G5, N.A5, N.G5, N.F5],
  ti: [N.D5, N.F5, N.G5, N.F5, N.D5],
  dau: [N.G5, N.A5, N.C6, N.D6, N.C6],
};
const DEFAULT_PHRASE = [N.C5, N.D5, N.F5, N.G5];

const RING_CYCLE = 1.25;
const PERFECT_LO = 0.84;
const PERFECT_HI = 1.18;
const AUTO_BEAT = 6;
const DUEL_BEAT = 0.5;
const DUEL_TIME = 6;

type Mode = 'none' | 'chime' | 'duel';

export class EncounterUI {
  readonly el: HTMLElement;
  private mode: Mode = 'none';
  private raf = 0;
  private t0 = 0;
  // chime
  private phrase: readonly number[] = DEFAULT_PHRASE;
  private beat = 0;
  private perfect = 0;
  private cycleStart = 0;
  private lastHit = 0;
  private locked = false;
  private chimeDone: ((perfect: number) => void) | null = null;
  // duel
  private gauge = 0;
  private taps = 0;
  private lastTap = 0;
  private lastEncourage = 0;
  private duelBeat = -1;
  private duelDone: ((taps: number) => void) | null = null;
  private finishing = false;
  private lastTick = 0;

  constructor(parent: HTMLElement, private cb: EncounterCallbacks) {
    this.el = document.createElement('div');
    this.el.className = 'enc';
    this.el.hidden = true;
    this.el.innerHTML = /* html */ `
      <div class="enc-bar" role="group" aria-live="polite">
        <p class="enc-head"><span class="enc-kicker" data-enc-kicker></span><b class="enc-title" data-enc-title></b></p>
        <div class="enc-row">
          <div class="enc-beats" data-enc-beats></div>
          <div class="duel-bar" data-duel><i data-duel-fill></i><span class="duel-pulse" data-duel-pulse></span></div>
          <button type="button" class="cta small enc-go" data-enc-go><span data-enc-go-label>Gõ!</span></button>
        </div>
        <p class="enc-feedback" data-enc-feedback></p>
      </div>`;
    parent.appendChild(this.el);
    this.q('[data-enc-go]').addEventListener('click', () => this.press());
    // keep taps on the bar from reaching the 3D canvas
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  private q<T extends HTMLElement = HTMLElement>(sel: string): T {
    return this.el.querySelector(sel) as T;
  }

  get active(): boolean {
    return this.mode !== 'none';
  }

  /** Chime ring: moving-ring scale relative to the target (1 = on it), or null when no chime runs. */
  get chimeScale(): number | null {
    return this.mode === 'chime' && !this.locked ? this.ringScale(performance.now()) : null;
  }

  get chimeReady(): boolean {
    const s = this.chimeScale;
    return s !== null && s > PERFECT_LO && s < PERFECT_HI;
  }

  private open(def: ZodiacDef, title: string, hint: string, go: string, mode: Mode): void {
    const rel = RELATION_INFO[def.relationTag];
    this.q('[data-enc-kicker]').textContent = rel.label;
    this.q('[data-enc-kicker]').style.color = rel.rim;
    this.q('[data-enc-title]').textContent = title;
    this.q('[data-enc-feedback]').textContent = hint;
    this.q('[data-enc-go-label]').textContent = go;
    this.q('[data-enc-beats]').hidden = mode !== 'chime';
    this.q('[data-duel]').hidden = mode !== 'duel';
    this.el.dataset.mode = mode;
    this.el.hidden = false;
    this.el.classList.remove('leaving');
    this.mode = mode;
    this.t0 = performance.now();
    cancelAnimationFrame(this.raf);
    const tick = (now: number) => {
      if (this.mode === 'none') return;
      this.tick(now);
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private close(after: () => void): void {
    this.el.classList.add('leaving');
    window.setTimeout(() => {
      this.mode = 'none';
      cancelAnimationFrame(this.raf);
      this.el.hidden = true;
      after();
    }, 450);
  }

  /* ── Gõ Nhịp Đàn Tranh ── */

  startChime(def: ZodiacDef, done: (perfect: number) => void): void {
    this.phrase = PHRASES[def.id] ?? DEFAULT_PHRASE;
    this.beat = 0;
    this.perfect = 0;
    this.locked = false;
    this.chimeDone = done;
    const dots = this.q('[data-enc-beats]');
    dots.replaceChildren(...this.phrase.map(() => document.createElement('i')));
    this.open(def, `Gõ Nhịp Đàn Tranh · ${def.vietName}`, 'Gõ khi vòng sáng khép vào vòng vàng quanh bạn ấy', 'Gõ!', 'chime');
    this.cycleStart = this.lastHit = performance.now();
  }

  /* ── Đấu Sừng ── */

  startDuel(def: ZodiacDef, done: (taps: number) => void): void {
    this.gauge = 0;
    this.taps = 0;
    this.finishing = false;
    this.duelBeat = -1;
    this.duelDone = done;
    this.open(def, `Đấu Sừng · ${def.vietName}`, 'Bấm Húc! theo nhịp trống hội', 'Húc!', 'duel');
    this.lastTap = this.lastEncourage = this.lastTick = performance.now();
  }

  /** Space / click / tap. Returns true when the bar consumed the press. */
  press(): boolean {
    const now = performance.now();
    if (this.mode === 'chime') {
      if (this.locked) return true;
      const s = this.ringScale(now);
      this.hitBeat(s > PERFECT_LO && s < PERFECT_HI);
      return true;
    }
    if (this.mode === 'duel') {
      if (this.finishing) return true;
      const t = (now - this.t0) / 1000;
      const off = Math.abs(t / DUEL_BEAT - Math.round(t / DUEL_BEAT)) * DUEL_BEAT;
      const onBeat = off < 0.12;
      this.taps++;
      this.gauge = Math.min(1, this.gauge + (onBeat ? 0.13 : 0.075));
      this.lastTap = now;
      this.cb.onDuelTap(this.gauge, onBeat);
      this.q('[data-enc-feedback]').textContent = onBeat ? 'Đúng nhịp!' : 'Húc!';
      if (this.gauge >= 1) this.finishDuel('Thắng vui! Hai bên thành bạn thân');
      return true;
    }
    return false;
  }

  private ringScale(now: number): number {
    const p = ((now - this.cycleStart) / 1000) % RING_CYCLE;
    return 2.3 - (p / RING_CYCLE) * 1.75;
  }

  private hitBeat(perfect: boolean): void {
    const dots = this.q('[data-enc-beats]').querySelectorAll('i');
    dots[this.beat]?.classList.add('on');
    if (perfect) dots[this.beat]?.classList.add('perfect');
    if (perfect) this.perfect++;
    this.cb.onChimeBeat(this.beat, perfect, this.phrase[this.beat] ?? N.C5);
    this.q('[data-enc-feedback]').textContent = perfect ? 'Tuyệt — đúng nhịp!' : 'Được rồi, gõ tiếp nào';
    this.beat++;
    this.cycleStart = this.lastHit = performance.now();
    if (this.beat >= this.phrase.length) {
      this.locked = true;
      this.q('[data-enc-feedback]').textContent = this.perfect >= this.phrase.length - 1 ? 'Tuyệt vời — đàn tranh ngân vang!' : 'Hay lắm — nhịp xuân rộn ràng!';
      const done = this.chimeDone;
      window.setTimeout(() => this.close(() => done?.(this.perfect)), 700);
    }
  }

  private finishDuel(msg: string): void {
    this.finishing = true;
    this.gauge = 1;
    (this.q('[data-duel-fill]') as HTMLElement).style.width = '100%';
    this.q('[data-enc-feedback]').textContent = msg;
    const done = this.duelDone;
    window.setTimeout(() => this.close(() => done?.(this.taps)), 900);
  }

  private tick(now: number): void {
    if (this.mode === 'chime' && !this.locked) {
      // forgiving, but never plays itself too early: only after AUTO_BEAT seconds of silence
      if (now - this.lastHit > AUTO_BEAT * 1000) this.hitBeat(false);
    } else if (this.mode === 'duel' && !this.finishing) {
      const t = (now - this.t0) / 1000;
      const dt = Math.min(0.1, (now - this.lastTick) / 1000);
      this.lastTick = now;
      const beat = Math.floor(t / DUEL_BEAT);
      if (beat !== this.duelBeat) {
        this.duelBeat = beat;
        this.cb.onDuelBeat(beat);
        const pulse = this.q('[data-duel-pulse]');
        pulse.classList.remove('go');
        void pulse.offsetWidth;
        pulse.classList.add('go');
      }
      this.gauge = Math.min(1, this.gauge + 0.05 * dt); // gentle auto-fill so nobody is stuck
      (this.q('[data-duel-fill]') as HTMLElement).style.width = `${(this.gauge * 100).toFixed(1)}%`;
      if (now - this.lastTap > 1800 && now - this.lastEncourage > 1800) {
        this.lastEncourage = now;
        this.cb.onEncourage();
        this.q('[data-enc-feedback]').textContent = 'Cố lên! Húc nhẹ thôi cũng được';
      }
      if (t >= DUEL_TIME) this.finishDuel(this.gauge > 0.7 ? 'Thắng vui! Hai bên thành bạn thân' : 'Hòa vui vẻ — cùng nhau rước xuân!');
    }
  }

  cancel(): void {
    this.mode = 'none';
    cancelAnimationFrame(this.raf);
    this.el.hidden = true;
  }

  dispose(): void {
    this.cancel();
    this.el.remove();
  }
}

/* ────────────────────────────── La Bàn 12 Cung ────────────────────────────── */

export interface RadarPip {
  x: number;
  z: number;
  color: string;
}

/** Compact radar: islets, bridges, the goat and glowing unmet pips; camera-forward is up. */
export class CompassRadar {
  private ctx: CanvasRenderingContext2D | null;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d');
  }

  draw(goatX: number, goatZ: number, goatHeading: number, camYaw: number, pips: readonly RadarPip[], gateGoal: boolean, time: number): void {
    const c = this.ctx;
    if (!c) return;
    const W = this.canvas.width;
    const R = W / 2;
    const scale = (R * 0.8) / 11.2;
    const fx = Math.sin(camYaw);
    const fz = Math.cos(camYaw);
    const map = (x: number, z: number): [number, number] => [R + (-x * fz + z * fx) * scale, R - (x * fx + z * fz) * scale];
    c.clearRect(0, 0, W, W);
    // glass disc + 12 palace ticks
    const g = c.createRadialGradient(R, R, R * 0.1, R, R, R);
    g.addColorStop(0, 'rgba(22, 30, 48, 0.82)');
    g.addColorStop(1, 'rgba(12, 14, 24, 0.86)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(R, R, R - 1, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = 'rgba(246, 200, 95, 0.55)';
    c.lineWidth = W * 0.012;
    c.stroke();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      c.beginPath();
      c.moveTo(R + Math.cos(a) * R * 0.88, R + Math.sin(a) * R * 0.88);
      c.lineTo(R + Math.cos(a) * R * 0.97, R + Math.sin(a) * R * 0.97);
      c.stroke();
    }
    // bridges + islands
    c.strokeStyle = 'rgba(246, 200, 95, 0.75)';
    c.lineWidth = W * 0.035;
    c.lineCap = 'round';
    for (const b of BRIDGES) {
      const [ax, ay] = map(b.ax, b.az);
      const [bx, by] = map(b.bx, b.bz);
      c.beginPath();
      c.moveTo(ax, ay);
      c.lineTo(bx, by);
      c.stroke();
    }
    c.fillStyle = 'rgba(70, 140, 100, 0.9)';
    const disc = (x: number, z: number, r: number) => {
      const [px, py] = map(x, z);
      c.beginPath();
      c.arc(px, py, r * scale, 0, Math.PI * 2);
      c.fill();
    };
    disc(0, 0, CENTER_WALK_R + 0.3);
    for (const i of ISLETS) disc(i.cx, i.cz, i.r);
    // gate goal
    if (gateGoal) {
      const [px, py] = map(0, -1.3);
      const pulse = 0.6 + 0.4 * Math.sin(time * 5);
      c.fillStyle = `rgba(255, 214, 120, ${pulse})`;
      c.beginPath();
      c.arc(px, py, W * 0.07, 0, Math.PI * 2);
      c.fill();
    }
    // unmet pips
    for (const p of pips) {
      const [px, py] = map(p.x, p.z);
      c.fillStyle = p.color;
      c.shadowColor = p.color;
      c.shadowBlur = W * 0.08;
      c.beginPath();
      c.arc(px, py, W * 0.036, 0, Math.PI * 2);
      c.fill();
    }
    c.shadowBlur = 0;
    // the goat: gold dot + heading wedge
    const [gx, gy] = map(goatX, goatZ);
    const hx = Math.sin(goatHeading);
    const hz = Math.cos(goatHeading);
    const dirX = -hx * fz + hz * fx;
    const dirY = -(hx * fx + hz * fz);
    c.fillStyle = '#fff3d0';
    c.beginPath();
    c.moveTo(gx + dirX * W * 0.09, gy + dirY * W * 0.09);
    c.lineTo(gx - dirY * W * 0.045 - dirX * W * 0.02, gy + dirX * W * 0.045 - dirY * W * 0.02);
    c.lineTo(gx + dirY * W * 0.045 - dirX * W * 0.02, gy - dirX * W * 0.045 - dirY * W * 0.02);
    c.closePath();
    c.fill();
    c.fillStyle = '#f6c85f';
    c.beginPath();
    c.arc(gx, gy, W * 0.04, 0, Math.PI * 2);
    c.fill();
  }
}
