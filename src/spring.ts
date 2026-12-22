import type { AudioEngine } from './core/audio';
import { clamp, damp, easeInOutCubic, easeOutBack, lerp, saturate } from './core/math';
import { LEAD, Rhythm, type RhythmEvent } from './core/rhythm';
import type { Act } from './game';
import {
  BUDS, NEST, NEXT_BUD, PERCH, drawBell, drawBranch, drawBud, drawFlower, drawHand, drawLantern, drawNote, drawPetal, drawSwallow, drawTail, huesFor,
  type Hue, type Pen,
} from './scene/spring-art';

export interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** A place for the speech bubble. Its tail leaves downwards at `at`, or to the right, always towards Mùi. */
export interface TipSpot extends Box {
  tail: 'down' | 'right';
  at: number;
}

/** What the scene needs from the 3D game. */
export interface SpringStage {
  readonly reduced: boolean;
  act(kind: Act, dir?: number): void;
  /** Mùi reacts as if it had been tapped. */
  pet(): boolean;
  celebrate(): void;
  /** Where Mùi sits, in CSS pixels. */
  seat(): Box;
}

export interface SpringHooks {
  /** The wish and the buttons, in CSS pixels: nothing is ever drawn over them. */
  rects(): { words: Box; acts: Box };
  /** Shown in the first spot the text fits in. */
  tip(text: string, spots: readonly TipSpot[]): void;
}

interface Blossom {
  right: boolean;
  /** Place inside its lane, 0 to 1. */
  u: number;
  v: number;
  push: number;
  phase: number;
  hue: Hue;
  age: number;
}
interface Flight {
  x: number;
  y: number;
  slot: number;
  hue: Hue;
  t: number;
}
interface Spark {
  x: number;
  y: number;
  t: number;
  r: number;
  color: string;
}
interface Gust {
  x: number;
  y: number;
  vx: number;
  vy: number;
  spin: number;
  t: number;
  life: number;
  hue: Hue;
}
type Spot = 'blossom' | 'next' | 'bell' | 'lantern' | 'bird';
interface Target {
  kind: Spot;
  x: number;
  y: number;
  r: number;
  b?: Blossom;
}
type Find = 'catch' | 'pet' | 'bell' | 'lantern' | 'sky' | 'wind' | 'bird';
/** What the pointing hand can show: one thing at a time. */
type Step = Find | 'next';
/** Where the hand points: fingertip, radius of the halo (0 = none), and how far the hand is turned. */
interface Aim {
  x: number;
  y: number;
  r: number;
  turn: number;
}

/** The first wording is for fingers and the mouse, the second for the keyboard. */
const LINES: Record<Exclude<Step, 'catch' | 'next'>, readonly [string, string]> = {
  pet: ['Chạm vào Mùi nhé!', 'Nhấn Space chạm Mùi!'],
  bell: ['Chạm chuông, nhại nhịp', 'Nhấn Space nhại nhịp'],
  lantern: ['Chạm đèn lồng xem', 'Nhấn Space thắp đèn'],
  sky: ['Chạm trời bắn pháo hoa', 'Nhấn Space bắn pháo hoa'],
  wind: ['Vuốt ngang gọi gió', 'Nhấn Space gọi gió'],
  bird: ['Ai nấp dưới gốc cành?', 'Nhấn Space tìm bạn nhỏ'],
};
/** Shown in turn to somebody who has stopped, minus what they have already found. */
const EXPLORE: readonly Find[] = ['catch', 'bell', 'lantern', 'sky', 'wind', 'bird', 'pet'];
/** Seconds the next step stays before the tour of the other things starts, and seconds for each of those. */
const HOLD = 12;
const SLOT = 7;
const SPARKS = ['#e0342b', '#1f4fa8', '#c2255c', '#0b7a63', '#8a3fd1'];
const TUNE = [523.25, 587.33, 698.46, 783.99, 880, 1046.5, 1174.66];
/** Height of the bubble beside Mùi, three lines. */
const TIP = 60;
const WAIT = 0.45;
const RAD = Math.PI / 180;
const ROCKET = 0.38;

const mid = (b: Box): number => (b.x0 + b.x1) / 2;
const within = (b: Box, x: number, y: number, m = 0): boolean => x > b.x0 - m && x < b.x1 + m && y > b.y0 - m && y < b.y1 + m;

/**
 * The spring scene around Mùi once the whole wish is on screen. No mode and no buttons: blossoms, a branch, a bell, a
 * lantern and the sky share the free space left and right of Mùi, on one transparent canvas between the 3D scene and the
 * text. The wish, the buttons and Mùi are clipped out, so nothing can cover them.
 */
export class Spring {
  readonly el = document.createElement('canvas');
  private g: Pen;
  private raf = 0;
  private lastT = 0;
  private W = 0;
  private H = 0;
  private dpr = 1;

  on = false;
  /** Seconds since it was shown; the first ones wait for the camera and the wish to settle. */
  private age = 0;
  private time = 0;
  private roomy = false;
  private goat: Box = { x0: 0, x1: 0, y0: 0, y1: 0 };
  private words: Box = this.goat;
  private acts: Box = this.goat;
  private rectsAt = -1;
  private left: Box = this.goat;
  private right: Box = this.goat;
  /** Room for the bubble above Mùi's head, high enough for its little hops. */
  private over: TipSpot = { ...this.goat, tail: 'down', at: 0 };
  private branch = { x: 0, y: 0, w: 1, h: 1 };
  private lantern = { x: 0, y: 0, r: 1 };
  private bell = { x: 0, y: 0, r: 1 };
  private wood: HTMLCanvasElement | null = null;
  private sprites = new Map<Hue, HTMLCanvasElement>();

  /* kept between two results, so leaving for a word or a wish loses nothing */
  round = 0;
  private open: Array<{ hue: Hue; t: number } | null> = [null, null, null, null, null];
  next = false;
  lit = false;
  private litK = 0;
  bird: 'hidden' | 'fly' | 'perch' = 'hidden';
  private birdT = 0;
  private found = new Set<Find>();
  /** The first branch is full: from then on the branch explains itself. */
  private bloomed = false;
  private tours = 0;

  /** The last input was a key, so hints name the key. */
  keys = false;
  private guide: Step | null = null;
  private guideT = 0;
  /** The tour is over and nobody moved: the hand stays, but no longer taps. */
  private calm = false;
  private queue: Step[] | null = null;
  /** The blossom the hand follows. */
  private aimed: Blossom | undefined;

  private blossoms: Blossom[] = [];
  private flights: Flight[] = [];
  private sparks: Spark[] = [];
  private gusts: Gust[] = [];
  private notes: Array<{ x: number; y: number; t: number }> = [];
  private spawned = 0;
  private spawnIn = 0;
  private later: Array<{ t: number; f: () => void }> = [];
  readonly rhythm = new Rhythm();
  /** 1 = the rhythm has the right side for itself. */
  private track = 0;
  private struck = 0;
  private idle = 0;
  private invites = 0;
  private said: { text: string; left: number } | null = null;
  private shown = '';
  private gesture: { x: number; y: number; free: boolean; blown: boolean } | null = null;

  constructor(private stage: SpringStage, private audio: AudioEngine, private hooks: SpringHooks) {
    this.el.id = 'spring';
    this.el.hidden = true;
    this.el.setAttribute('aria-hidden', 'true');
    this.g = this.el.getContext('2d') as Pen;
  }

  private get hues(): readonly Hue[] {
    return huesFor(this.round);
  }

  /** Opened buds plus blossoms on their way to one. */
  get caught(): number {
    return this.open.filter(Boolean).length + this.flights.length;
  }

  /* ── life ── */

  show(): void {
    if (this.on) return;
    this.on = true;
    this.age = 0;
    this.touch();
    this.rectsAt = -1;
    this.el.hidden = false;
    this.run();
  }

  hide(): void {
    if (!this.on) return;
    this.on = false;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    // blossoms in the air land at once; a finished branch goes straight to its next bud
    for (const f of this.flights) this.open[f.slot] = { hue: f.hue, t: 9 };
    if (this.open.every(Boolean)) this.next = this.bloomed = true;
    this.guide = null;
    this.aimed = undefined;
    this.flights = [];
    this.blossoms = [];
    this.sparks = [];
    this.gusts = [];
    this.notes = [];
    this.later = [];
    this.said = null;
    this.gesture = null;
    if (this.bird === 'fly') this.bird = 'perch';
    this.endRhythm();
    this.el.classList.remove('on');
    this.el.hidden = true;
    this.tellTip();
  }

  private run(): void {
    this.lastT = performance.now();
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      const dt = clamp((now - this.lastT) / 1000, 0, 0.05);
      this.lastT = now;
      this.update(dt);
      this.draw();
    };
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(loop);
  }

  /** Test hook: fixed steps, independent of the frame rate. `run` resumes the clock. */
  step(ms: number, resume = false): void {
    if (!this.on) return;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    for (let t = 0; t < ms; t += 1000 / 60) this.update(1 / 60);
    this.draw();
    if (resume) this.run();
  }

  /** Test hook: everything a check needs, in CSS pixels. */
  probe() {
    const at = (p: readonly number[]) => this.onBranch(p);
    const aim = this.aim();
    return {
      guide: this.guide, calm: this.calm, found: [...this.found], hand: aim && { ...aim, body: this.palm(aim) },
      on: this.on, ready: this.live, round: this.round, caught: this.caught, open: this.open.filter(Boolean).length, next: this.next,
      colors: new Set(this.open.map((o) => o?.hue.petal).filter(Boolean)).size, color: this.open[0]?.hue.petal ?? '',
      lit: this.lit, bird: this.bird, turn: this.rhythm.phase, level: this.rhythm.level, sparks: this.sparks.length, gusts: this.gusts.length,
      invites: this.invites, tip: this.shown,
      spots: {
        blossoms: this.blossoms.map((b) => this.place(b)), bell: [this.bell.x, this.bell.y], lantern: [this.lantern.x, this.lantern.y],
        bird: at(this.bird === 'hidden' ? NEST : PERCH), next: at(NEXT_BUD), sky: [this.W - 10, this.right.y0 - 40],
      },
      boxes: { goat: this.goat, words: this.words, acts: this.acts, left: this.left, right: this.right },
    };
  }

  private get live(): boolean {
    return this.on && this.roomy && this.age > WAIT;
  }

  private after(t: number, f: () => void): void {
    this.later.push({ t: this.time + t, f });
  }

  /* ── layout ── */

  private layout(): void {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (W !== this.W || H !== this.H || dpr !== this.dpr) {
      this.W = W;
      this.H = H;
      this.dpr = dpr;
      this.el.width = Math.round(W * dpr);
      this.el.height = Math.round(H * dpr);
      this.wood = null;
      this.sprites.clear();
      this.rectsAt = -1;
    }
    if (this.rectsAt < 0 || this.time - this.rectsAt > 0.4) {
      this.rectsAt = this.time;
      const r = this.hooks.rects();
      this.words = r.words;
      this.acts = r.acts;
    }
    const g = (this.goat = this.stage.seat());
    const w = this.words;
    const a = this.acts;
    // wide screens keep the wish beside Mùi, phones keep it above
    const wide = w.x1 < g.x0 + 10;
    const y0 = Math.max(wide ? 66 : w.y1 + 8, g.y0 - 70);
    const y1 = Math.min(g.y1 + 10, wide ? H - 10 : a.y0 - 8);
    const L = (this.left = { x0: Math.max(wide ? Math.max(w.x1, a.x1) + 12 : 8, g.x0 - 224), x1: g.x0 - 4, y0, y1 });
    const R = (this.right = { x0: g.x1 + 4, x1: Math.min(W - 8, g.x1 + 224), y0, y1 });
    const lw = L.x1 - L.x0;
    const rw = R.x1 - R.x0;
    const h = y1 - y0;
    this.roomy = lw > 58 && rw > 58 && h > 118;
    const bw = Math.min(lw + 6, (h - TIP) * 0.72, 190);
    this.branch = { x: L.x0 - (wide ? 0 : 8), y: y1 - TIP - bw / 0.72, w: bw, h: bw / 0.72 };
    const lr = clamp(Math.min(rw * 0.24, h * 0.12), 15, 34);
    this.lantern = { x: R.x1 - lr - 3, y: y0 + lr * 1.75, r: lr };
    const br = clamp(Math.min(rw * 0.2, h * 0.1), 14, 27);
    this.bell = { x: R.x1 - br - 8, y: y1 - br - 10, r: br };
    // the bubble stays clear of the wish, the sound button, the lantern and Mùi in mid-hop
    const m = mid(g);
    const half = Math.min(130, m - g.x0 + 24, m - (wide ? Math.max(w.x1, a.x1) + 12 : 8), this.lantern.x - lr - 6 - m);
    this.over = { x0: m - half, x1: m + half, y0: wide ? 64 : w.y1 + 10, y1: g.y0 - Math.max(18, (g.y1 - g.y0) * 0.16), tail: 'down', at: m };
  }

  private onBranch(p: readonly number[]): [number, number] {
    const b = this.branch;
    return [b.x + p[0] * b.w, b.y + p[1] * b.h];
  }

  private get petalR(): number {
    return clamp((this.right.x1 - this.right.x0) * 0.15, 13, 21);
  }

  private place(b: Blossom): [number, number] {
    const lane = b.right ? this.right : this.left;
    const r = this.petalR;
    const sway = this.stage.reduced ? 0 : Math.sin(this.time * 1.4 + b.phase) * 7;
    const bottom = b.right ? lane.y1 - r : lane.y1 - TIP;
    return [clamp(lerp(lane.x0 + r, lane.x1 - r, b.u) + sway + b.push, lane.x0 + r, lane.x1 - r), lerp(lane.y0 + r, bottom, b.v)];
  }

  /* ── input ── */

  /** What can be tapped now, never smaller than a 48 px target. */
  private reach(): Target[] {
    const out: Target[] = [];
    for (const b of this.blossoms) {
      const [x, y] = this.place(b);
      out.push({ kind: 'blossom', x, y, r: Math.max(28, this.petalR * 1.6), b });
    }
    const add = (kind: Spot, x: number, y: number, r: number) => out.push({ kind, x, y, r: Math.max(24, r) });
    add('bell', this.bell.x, this.bell.y, this.bell.r * 1.4);
    if (this.track < 0.5) add('lantern', this.lantern.x, this.lantern.y, this.lantern.r * 1.4);
    if (this.next) add('next', ...this.onBranch(NEXT_BUD), this.branch.w * 0.2);
    if (this.bird !== 'fly') add('bird', ...this.onBranch(this.bird === 'hidden' ? NEST : PERCH), this.branch.w * 0.15);
    return out;
  }

  /** A finger has landed on the scene. True when something here took it. */
  down(x: number, y: number): boolean {
    this.gesture = null;
    if (!this.live) return false;
    this.touch();
    if (this.rhythm.busy) {
      this.beat();
      return true;
    }
    const far = (s: Target) => Math.hypot(s.x - x, s.y - y) / s.r;
    const best = this.reach().sort((p, q) => far(p) - far(q))[0];
    if (far(best) > 1) {
      // plenty of people tap the pointing hand itself; sky and wind take the gesture as it is
      const aim = this.guide !== 'sky' && this.guide !== 'wind' ? this.aim() : null;
      if (aim) {
        const [px, py] = this.palm(aim);
        if (Math.hypot(px - x, py - y) < 28 && this.obey()) return true;
      }
      this.gesture = { x, y, free: true, blown: false };
      return false;
    }
    this.use(best.kind, best.b);
    return true;
  }

  /** The tap was on Mùi: it is neither a firework nor the start of a gust. */
  petted(): void {
    this.gesture = null;
    if (this.discover('pet')) this.say('Mùi thích lắm!', 1.3);
  }

  /** Pets Mùi without a finger. */
  pet(): void {
    if (!this.live || this.rhythm.busy) return;
    this.keys = true;
    this.touch();
    if (this.stage.pet()) this.petted();
  }

  /** Somebody is there: the tour of hints starts over, later. */
  private touch(): void {
    this.idle = 0;
    this.queue = null;
  }

  move(x: number, y: number): void {
    const s = this.gesture;
    if (!s?.free || s.blown || !this.live) return;
    const dx = x - s.x;
    if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(y - s.y) * 1.2) return;
    s.blown = true;
    this.wind(dx > 0 ? 1 : -1);
  }

  up(x: number, y: number): void {
    const s = this.gesture;
    this.gesture = null;
    if (!s?.free || s.blown || !this.live || Math.hypot(x - s.x, y - s.y) > 14) return;
    if (s.y < this.goat.y1) this.firework(s.x, s.y);
  }

  cancel(): void {
    this.gesture = null;
  }

  /** Keyboard: Space does what the hand points at, or plays with the blossoms and the beat; Enter rings the bell. */
  key(enter: boolean): void {
    if (!this.live) return;
    this.touch();
    if (this.rhythm.busy) return this.beat();
    if (enter) return this.use('bell');
    if (this.obey()) return;
    const b = [...this.blossoms].sort((p, q) => q.v - p.v)[0];
    if (b) this.use('blossom', b);
    else if (this.next) this.use('next');
  }

  private use(kind: Spot, b?: Blossom): void {
    if (kind === 'blossom' && b) this.catch(b);
    else if (kind === 'next') this.nextRound();
    else if (kind === 'bell') this.startRhythm();
    else if (kind === 'lantern') this.toggleLantern();
    else if (kind === 'bird') this.release();
  }

  /** Does what the hand is pointing at. False when there is nothing to do right now. */
  private obey(): boolean {
    const s = this.guide;
    if (!s) return false;
    if (s === 'pet') {
      if (this.stage.pet()) this.petted();
    } else if (s === 'catch') {
      if (!this.aimed) return false;
      this.catch(this.aimed);
    } else if (s === 'sky') {
      const a = this.aim();
      if (a) this.firework(a.x, a.y);
    } else if (s === 'wind') this.wind(1);
    else this.use(s);
    return true;
  }

  private discover(f: Find): boolean {
    if (this.found.has(f)) return false;
    this.found.add(f);
    // the hint has done its job
    if (!this.rhythm.busy) this.said = null;
    return true;
  }

  /* ── blossoms and branch ── */

  private catch(b: Blossom): void {
    const taken = new Set(this.flights.map((f) => f.slot));
    const free = (i: number) => !this.open[i] && !taken.has(i);
    // on a many-coloured branch every blossom has its own bud
    const own = this.hues.length > 1 ? this.hues.indexOf(b.hue) : -1;
    const slot = own >= 0 && free(own) ? own : this.open.findIndex((_, i) => free(i));
    if (slot < 0) return;
    this.discover('catch');
    const [x, y] = this.place(b);
    this.blossoms = this.blossoms.filter((o) => o !== b);
    this.flights.push({ x, y, slot, hue: b.hue, t: 0 });
    this.spawnIn = Math.max(this.spawnIn, 0.5);
    navigator.vibrate?.(10);
    this.audio.pluck(TUNE[slot], 0, 0.14, 1.1);
  }

  private land(f: Flight): void {
    this.open[f.slot] = { hue: f.hue, t: 0 };
    this.audio.pluck(TUNE[f.slot + 2], 0, 0.12, 1.5);
    if (!this.open.every(Boolean)) return;
    this.blossoms = [];
    this.bloomed = true;
    this.say('Nở rộ rồi, đẹp quá!', 2.6);
    this.stage.act('cheer');
    this.stage.celebrate();
    TUNE.forEach((n, i) => this.audio.pluck(n, 0.12 + i * 0.08, 0.13, 1.8));
    this.audio.drum(0.1, 0.25, 90);
    navigator.vibrate?.([20, 40, 40]);
    this.after(2.2, () => (this.next = true));
  }

  private nextRound(): void {
    // the old flowers let go of their petals
    this.open.forEach((o, i) => {
      if (!o || this.stage.reduced) return;
      const [x, y] = this.onBranch(BUDS[i]);
      for (const k of [-1, 1]) this.gusts.push({ x, y, vx: k * 14, vy: 42 + i * 5, spin: k * 2, t: 0, life: 1.5, hue: o.hue });
    });
    this.open = [null, null, null, null, null];
    this.next = false;
    this.round++;
    this.spawnIn = 0.3;
    this.audio.pluck(392, 0, 0.16, 1.6);
    this.audio.pluck(783.99, 0.1, 0.14, 1.8);
    this.say(this.round === 1 ? 'Cành đào, chạm hoa nhé' : 'Cành ngũ sắc nở nào!', 4);
  }

  private spawn(dt: number): void {
    if (this.next || this.caught >= BUDS.length || this.rhythm.phase !== 'off') return;
    this.spawnIn -= dt;
    const max = Math.min(3, BUDS.length - this.caught);
    if (this.spawnIn > 0 || this.blossoms.length >= max) return;
    const still = this.stage.reduced;
    this.spawnIn = still ? 0.4 : 1.1;
    const n = this.spawned++;
    const right = n % 3 !== 1;
    const rows = [0.3, 0.55, 0.8];
    const v = still ? (rows.find((r) => !this.blossoms.some((b) => b.v === r)) ?? 0.5) : 0;
    const used = new Set<Hue | undefined>([...this.open, ...this.flights, ...this.blossoms].map((o) => o?.hue));
    const hue = this.hues.find((h) => !used.has(h)) ?? this.hues[n % this.hues.length];
    this.blossoms.push({ right, u: right ? (n % 2) * 0.35 : 0.85, v, push: 0, phase: n * 2.1, hue, age: 0 });
  }

  /* ── lantern, sky, wind, bird ── */

  private toggleLantern(): void {
    this.lit = !this.lit;
    this.audio.bell(this.lit ? 1046.5 : 698.46, 0, 0.05);
    if (this.discover('lantern')) this.say('Đèn sáng, xuân ấm!', 2.6);
  }

  private firework(x: number, y: number): void {
    if (this.sparks.length >= 4) return;
    this.discover('sky');
    const w = this.words;
    const g = this.goat;
    // a tap on the wish or on Mùi's outline still gets its firework, in the nearest piece of open sky
    if (within(w, x, y, 8)) {
      if (w.x1 < g.x0 + 10) x = w.x1 + 60;
      else y = w.y1 + 26;
    }
    if (within(g, x, y, 4)) x = x < mid(g) ? mid(this.left) : mid(this.right);
    const still = this.stage.reduced;
    this.sparks.push({ x, y, t: still ? ROCKET : 0, r: this.W > 800 ? 88 : 54, color: SPARKS[this.spawned++ % SPARKS.length] });
    this.audio.fireworkThump(still ? 0 : ROCKET);
    this.stage.act('look', x < mid(g) ? -1 : 1);
  }

  private wind(dir: number): void {
    this.discover('wind');
    const still = this.stage.reduced;
    const area = { y0: Math.max(20, this.left.y0 - 60), y1: this.left.y1 };
    const n = still ? 8 : 30;
    const hues = this.hues;
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? this.right : this.left;
      this.gusts.push({
        x: still ? lerp(side.x0 + 8, side.x1 - 8, Math.random()) : dir > 0 ? -20 - Math.random() * this.W * 0.5 : this.W + 20 + Math.random() * this.W * 0.5,
        y: lerp(area.y0, area.y1, Math.random()),
        vx: still ? 0 : dir * this.W * (0.8 + Math.random() * 0.5),
        vy: still ? 0 : 8 + Math.random() * 26,
        spin: still ? 0 : dir * (3 + Math.random() * 5),
        t: 0,
        life: still ? 1.2 : 2,
        hue: hues[i % hues.length],
      });
    }
    if (this.gusts.length > 90) this.gusts.splice(0, this.gusts.length - 90);
    for (const b of this.blossoms) b.push = still ? 0 : dir * 34;
    this.audio.whoosh(0.8);
    this.stage.act('breeze', dir);
  }

  /** The surprise: a swallow, the messenger of spring, was hiding at the foot of the branch. */
  private release(): void {
    this.birdT = 0;
    this.bird = this.stage.reduced ? 'perch' : 'fly';
    [2093, 2637, 2349].forEach((f, i) => this.audio.bell(f, i * 0.09, 0.035));
    if (this.discover('bird')) this.say('Chim én báo xuân!', 3.2);
    this.stage.act('look', 1);
  }

  /* ── the bell ── */

  private startRhythm(): void {
    this.discover('bell');
    this.blossoms = [];
    this.audio.duck(true);
    this.rhythm.start();
    this.say('Nghe nhịp Mùi rung…', Infinity);
  }

  private endRhythm(): void {
    if (this.rhythm.phase === 'off' && this.track === 0) return;
    this.rhythm.stop();
    this.track = 0;
    this.audio.duck(false);
  }

  private beat(): void {
    this.follow(this.rhythm.tap(), true);
  }

  private follow(e: RhythmEvent, mine: boolean): void {
    if (!e) return;
    const r = this.rhythm;
    if (e === 'ring' || e === 'win') {
      this.struck = 1;
      this.audio.bell(mine ? 1568 : 1318.5, 0, 0.13);
      if (mine) navigator.vibrate?.(14);
      this.stage.act('nod', r.next % 2 ? 1 : -1);
    }
    if (e === 'turn') this.say(this.keys ? 'Tới bạn: gõ Space!' : 'Tới bạn: chạm theo!', Infinity);
    else if (e === 'miss') {
      this.audio.boing();
      this.stage.act('miss');
      navigator.vibrate?.([40, 30, 40]);
      this.audio.duck(false);
      this.say(`${r.early ? 'Hơi sớm!' : 'Hơi trễ!'} Thử lại nhé`, 8);
    } else if (e === 'win') {
      this.stage.act('dance');
      TUNE.slice(0, 6).forEach((n, i) => this.audio.pluck(n, 0.15 + i * 0.12, 0.15, 1.4));
      for (let i = 0; i < 4; i++) this.audio.drum(0.15 + i * 0.4, 0.2, i % 2 ? 120 : 84);
      if (!this.stage.reduced) for (let i = 0; i < 6; i++) this.after(i * 0.4, () => this.note());
      this.audio.duck(false);
      this.say(`Đúng nhịp! Nhịp ${r.level + 1} nhé?`, 8);
    }
  }

  private note(): void {
    const n = this.notes.length;
    this.notes.push({ x: n % 2 ? this.left.x1 - 14 : this.right.x0 + 14, y: this.goat.y0 + (this.goat.y1 - this.goat.y0) * 0.45, t: 0 });
  }

  /* ── hints ── */

  private say(text: string, seconds: number): void {
    this.said = { text, left: seconds };
  }

  private tellTip(): void {
    const text = !this.live ? '' : this.said ? this.said.text : this.guide ? this.line(this.guide) : '';
    this.shown = text;
    const l = this.left;
    const foot: TipSpot = { x0: l.x0, x1: l.x1 - 3, y0: l.y1 - TIP, y1: l.y1, tail: 'right', at: 0 };
    // invitations are spoken above Mùi's head; answers stay low, out of the way of jumps and birds
    this.hooks.tip(text, !text ? [] : this.said ? [foot] : [this.over, foot]);
  }

  private line(s: Step): string {
    if (s === 'catch') return `${this.keys ? 'Nhấn Space hứng hoa' : this.stage.reduced ? 'Chạm bông hoa' : 'Chạm hoa đang rơi'} ${this.caught}/${BUDS.length}`;
    if (s !== 'next') return LINES[s][this.keys ? 1 : 0];
    if (this.keys) return 'Nhấn Space sang cành mới';
    return this.round === 0 ? 'Chạm nụ hồng: sang cành đào' : 'Chạm nụ ngũ sắc thử nhé';
  }

  /** The one thing worth showing next. Whoever started with the blossoms is not sent back to Mùi first. */
  private primaryGuide(): Step | null {
    const met = this.found.has('pet');
    if (!this.bloomed && (met || this.caught > 0)) return 'catch';
    if (this.bloomed && !this.found.has('bell')) return 'bell';
    if (!met) return 'pet';
    return this.next ? 'next' : null;
  }

  /** Chooses what the hand points at: the next step, then one quiet tour of what is still unknown, then it rests. */
  private steer(dt: number): void {
    let want: Step | null = null;
    this.calm = false;
    if (this.rhythm.phase === 'off' && !this.said) {
      const main = (want = this.primaryGuide());
      const n = Math.floor((this.idle - HOLD) / SLOT);
      if (n >= 0) {
        if (!this.queue) {
          const todo = EXPLORE.filter((f) => f !== main && !this.found.has(f));
          const k = todo.length ? this.tours++ % todo.length : 0;
          this.queue = [...todo.slice(k), ...todo.slice(0, k)];
        }
        this.calm = n >= this.queue.length;
        want = this.queue[n] ?? main;
      }
    }
    // the hand keeps to one blossom until it is caught or nearly gone
    const near = this.blossoms.filter((b) => b.v < 0.88);
    if (!this.aimed || !near.includes(this.aimed)) this.aimed = near.sort((p, q) => Number(q.right) - Number(p.right) || q.v - p.v)[0];
    const was = this.guideT;
    this.guideT += dt;
    if (want !== this.guide) {
      this.guide = want;
      this.guideT = 0;
      if (want && !this.calm) this.invite();
    } else if (want === 'pet' && !this.calm && was < 5 && this.guideT >= 5) this.invite();
  }

  /** Mùi asks for a hand on its head (tilt, ears, bell), or looks towards what the hand is showing. */
  private invite(): void {
    const n = this.invites++;
    if (this.guide !== 'pet') {
      const a = this.aim();
      return this.stage.act('look', a && a.x < mid(this.goat) ? -1 : 1);
    }
    this.stage.act('invite');
    if (n === 0) this.audio.bell(1568, 0.2, 0.035);
    if (!this.stage.reduced) [0.1, 0.5].forEach((t) => this.after(t, () => this.note()));
  }

  private get handSize(): number {
    return clamp((this.right.x1 - this.right.x0) * 0.32, 22, 36);
  }

  /** Middle of the hand, for people who tap that. */
  private palm(a: Aim): [number, number] {
    const d = this.handSize * 0.85;
    return [a.x - Math.sin(a.turn) * d, a.y + Math.cos(a.turn) * d];
  }

  /** Fingertip on the thing itself; the hand comes from wherever there is room. */
  private aim(): Aim | null {
    const R = this.right;
    const b = this.branch;
    switch (this.guide) {
      case 'pet':
        return { x: R.x0 - 2, y: (this.goat.y0 + this.goat.y1) / 2, r: 0, turn: -68 * RAD };
      case 'catch': {
        if (!this.aimed) return null;
        const [x, y] = this.place(this.aimed);
        const r = this.petalR;
        return { x, y: y + r * 0.5, r: r * 1.5, turn: (this.aimed.right ? -24 : 24) * RAD };
      }
      case 'bell':
        return { x: this.bell.x - this.bell.r * 0.7, y: this.bell.y, r: this.bell.r * 1.5, turn: 100 * RAD };
      case 'lantern':
        return { x: this.lantern.x, y: this.lantern.y + this.lantern.r * 0.5, r: this.lantern.r * 1.35, turn: 18 * RAD };
      case 'sky':
        return { x: R.x0 + 12, y: lerp(R.y0, R.y1, 0.22), r: 15, turn: -24 * RAD };
      case 'wind': {
        const u = this.stage.reduced || this.calm ? 0.5 : easeInOutCubic(saturate(((this.guideT * 0.65) % 1) * 1.3));
        return { x: lerp(R.x0 + 12, R.x1 - 12, u), y: lerp(R.y0, R.y1, 0.45), r: 0, turn: 12 * RAD };
      }
      case 'bird': {
        const [x, y] = this.onBranch(NEST);
        return { x: x + b.w * 0.08, y, r: b.w * 0.17, turn: -112 * RAD };
      }
      case 'next': {
        const [x, y] = this.onBranch(NEXT_BUD);
        return { x, y: y + b.w * 0.07, r: b.w * 0.22, turn: 20 * RAD };
      }
      default:
        return null;
    }
  }

  private drawGuide(): void {
    const a = this.aim();
    if (!a) return;
    const g = this.g;
    const still = this.stage.reduced || this.calm;
    // one tap every 1.1 s: down at the middle of the beat, then a ripple
    const beat = still ? 0.5 : (this.guideT * 0.9) % 1;
    const s = this.handSize;
    g.save();
    g.globalAlpha = this.stage.reduced ? 1 : saturate(this.guideT * 5);
    const grow = still ? 0 : Math.sin(beat * Math.PI) * 3;
    if (this.guide === 'pet') {
      const m = this.goat;
      for (const [color, width] of [['#fffbe6', 7], ['#d42d25', 3]] as const) {
        g.strokeStyle = color;
        g.lineWidth = width;
        g.beginPath();
        g.ellipse(mid(m), (m.y0 + m.y1) / 2, (m.x1 - m.x0) / 2 + 5 + grow, (m.y1 - m.y0) / 2 + 5 + grow, 0, 0, Math.PI * 2);
        g.stroke();
      }
    } else if (a.r) {
      const [x, y] = this.haloAt(a);
      this.ring(x, y, a.r + grow, '#fffbe6', 7);
      this.ring(x, y, a.r + grow, '#d42d25', 3);
    } else {
      // wind: the way to swipe
      const R = this.right;
      const y = a.y - 8;
      for (const [color, width] of [['#fffbe6', 8], ['#d42d25', 3.5]] as const) {
        g.strokeStyle = color;
        g.lineWidth = width;
        g.lineCap = g.lineJoin = 'round';
        g.beginPath();
        g.moveTo(R.x0 + 8, y);
        g.lineTo(R.x1 - 8, y);
        g.moveTo(R.x1 - 17, y - 8);
        g.lineTo(R.x1 - 8, y);
        g.lineTo(R.x1 - 17, y + 8);
        g.stroke();
      }
    }
    let back = 0;
    if (!still && this.guide !== 'wind') {
      back = 9 * (0.5 + 0.5 * Math.cos(beat * Math.PI * 2));
      const k = (beat - 0.5) * 2;
      if (k > 0) this.ring(a.x, a.y, 5 + k * 17, '#241a3d', 2.5, 1 - k);
    }
    this.at(a.x - Math.sin(a.turn) * back, a.y + Math.cos(a.turn) * back, (c) => drawHand(c, s), a.turn);
    g.restore();
  }

  /** The halo sits on the thing, not on the fingertip. */
  private haloAt(a: Aim): [number, number] {
    if (this.guide === 'catch' && this.aimed) return this.place(this.aimed);
    if (this.guide === 'bell') return [this.bell.x, this.bell.y];
    if (this.guide === 'lantern') return [this.lantern.x, this.lantern.y];
    if (this.guide === 'bird') return this.onBranch(NEST);
    if (this.guide === 'next') return this.onBranch(NEXT_BUD);
    return [a.x, a.y];
  }

  /* ── frame ── */

  private update(dt: number): void {
    this.time += dt;
    this.age += dt;
    this.layout();
    this.el.classList.toggle('on', this.live);
    if (!this.live) {
      if (!this.roomy && this.rhythm.busy) this.endRhythm();
      return this.tellTip();
    }
    const due = this.later.filter((e) => e.t <= this.time);
    this.later = this.later.filter((e) => e.t > this.time);
    due.forEach((e) => e.f());

    const e = this.rhythm.update(dt);
    if (e === 'rest') this.said = null;
    else this.follow(e, false);
    const playing = this.rhythm.phase !== 'off';
    this.track = damp(this.track, playing ? 1 : 0, 9, dt);
    if (!playing && this.track < 0.01) this.track = 0;
    this.struck = Math.max(0, this.struck - dt * 4);

    this.spawn(dt);
    const lane = this.right.y1 - this.right.y0;
    for (const b of this.blossoms) {
      b.age += dt;
      b.push = damp(b.push, 0, 1.6, dt);
      // the one being pointed at takes its time
      if (!this.stage.reduced) b.v += (dt * (this.guide === 'catch' && b === this.aimed ? 14 : 27)) / lane;
    }
    this.blossoms = this.blossoms.filter((b) => b.v < 1);
    const landed: Flight[] = [];
    for (const f of this.flights) {
      f.t += dt / (this.stage.reduced ? 0.05 : 0.6);
      if (f.t >= 1) landed.push(f);
    }
    if (landed.length) this.flights = this.flights.filter((f) => f.t < 1);
    landed.forEach((f) => this.land(f));
    for (const o of this.open) if (o) o.t += dt;
    for (const s of this.sparks) s.t += dt;
    this.sparks = this.sparks.filter((s) => s.t < ROCKET + 1.25);
    for (const p of this.gusts) {
      p.t += dt;
      p.x += p.vx * dt;
      p.y += (p.vy + Math.sin(p.t * 5 + p.spin) * 14) * dt * (p.vx || p.vy ? 1 : 0);
    }
    this.gusts = this.gusts.filter((p) => p.t < p.life);
    for (const n of this.notes) n.t += dt;
    this.notes = this.notes.filter((n) => n.t < 1.5);
    this.litK = damp(this.litK, this.lit ? 1 : 0, 7, dt);
    this.birdT += dt;
    if (this.bird === 'fly' && this.birdT > 3) {
      this.bird = 'perch';
      this.birdT = 0;
    }

    if (this.said && (this.said.left -= dt) <= 0) this.said = null;
    if (playing) this.touch();
    else this.idle += dt;
    this.steer(dt);
    this.tellTip();
  }

  /** Mùi, the wish and the buttons are cut out of everything drawn afterwards. */
  private protect(g: Pen): void {
    const hole = (f: () => void) => {
      g.beginPath();
      g.rect(0, 0, this.W, this.H);
      f();
      g.clip('evenodd');
    };
    const m = this.goat;
    const cy = (m.y0 + m.y1) / 2;
    hole(() => {
      g.moveTo(m.x1, cy);
      g.ellipse(mid(m), cy, (m.x1 - m.x0) / 2, (m.y1 - m.y0) / 2, 0, 0, Math.PI * 2);
    });
    for (const b of [this.words, this.acts]) hole(() => g.rect(b.x0 - 2, b.y0 - 2, b.x1 - b.x0 + 4, b.y1 - b.y0 + 4));
  }

  private sprite(hue: Hue): HTMLCanvasElement {
    let c = this.sprites.get(hue);
    if (!c) {
      c = document.createElement('canvas');
      c.width = c.height = Math.ceil(68 * this.dpr);
      const g = c.getContext('2d') as Pen;
      g.translate(c.width / 2, c.height / 2);
      drawFlower(g, 30 * this.dpr, hue);
      this.sprites.set(hue, c);
    }
    return c;
  }

  private flower(x: number, y: number, r: number, turn: number, hue: Hue): void {
    const g = this.g;
    const s = (r * 68) / 30;
    g.save();
    g.translate(x, y);
    g.rotate(turn);
    g.drawImage(this.sprite(hue), -s / 2, -s / 2, s, s);
    g.restore();
  }

  private at(x: number, y: number, f: (g: Pen) => void, turn = 0): void {
    const g = this.g;
    g.save();
    g.translate(x, y);
    if (turn) g.rotate(turn);
    f(g);
    g.restore();
  }

  private ring(x: number, y: number, r: number, color: string, width: number, alpha = 1): void {
    const g = this.g;
    g.save();
    g.globalAlpha *= saturate(alpha);
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    g.arc(x, y, Math.max(0.5, r), 0, Math.PI * 2);
    g.stroke();
    g.restore();
  }

  private draw(): void {
    const g = this.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.el.width, this.el.height);
    if (!this.live) return;
    g.save();
    g.scale(this.dpr, this.dpr);
    this.protect(g);
    this.drawSparks();
    this.drawBranch();
    this.drawRight();
    this.drawBird();
    for (const p of this.gusts) {
      g.globalAlpha = saturate(p.t * 6) * saturate((p.life - p.t) * 3);
      this.at(p.x, p.y, (c) => drawPetal(c, 6.5, p.hue), p.t * p.spin);
    }
    for (const b of this.blossoms) {
      const [x, y] = this.place(b);
      const r = this.petalR;
      g.globalAlpha = saturate(b.age * 3) * saturate((1 - b.v) * 9);
      g.fillStyle = '#fffbe6aa';
      g.beginPath();
      g.arc(x, y, r * 1.28, 0, Math.PI * 2);
      g.fill();
      this.flower(x, y, r, this.stage.reduced ? 0 : Math.sin(this.time + b.phase) * 0.7, b.hue);
    }
    g.globalAlpha = 1;
    for (const f of this.flights) {
      const [x, y] = this.onBranch(BUDS[f.slot]);
      const k = easeInOutCubic(saturate(f.t));
      this.flower(lerp(f.x, x, k), lerp(f.y, y, k) - Math.sin(k * Math.PI) * 26, lerp(this.petalR, this.branch.w * 0.15, k), k * 4, f.hue);
    }
    for (const n of this.notes) {
      g.globalAlpha = saturate(n.t * 6) * saturate((1.5 - n.t) * 2);
      this.at(n.x + Math.sin(n.t * 5) * 4, n.y - n.t * 34, (c) => drawNote(c, 9, '#7e2a10'));
    }
    g.globalAlpha = 1;
    this.drawGuide();
    g.restore();
  }

  private drawBranch(): void {
    const g = this.g;
    const b = this.branch;
    if (!this.wood || Math.abs(this.wood.width - Math.ceil((b.w + 12) * this.dpr)) > 1) {
      const c = document.createElement('canvas');
      c.width = Math.ceil((b.w + 12) * this.dpr);
      c.height = Math.ceil((b.h + 12) * this.dpr);
      const p = c.getContext('2d') as Pen;
      p.scale(this.dpr, this.dpr);
      p.translate(6, 6);
      drawBranch(p, b.w, b.h);
      this.wood = c;
    }
    if (this.bird === 'hidden') {
      // peeks out every few seconds; with reduced motion the feathers simply show
      const [x, y] = this.onBranch(NEST);
      const peek = this.stage.reduced ? 0.7 : 0.35 + 0.65 * Math.max(0, Math.sin(this.time * 1.3)) ** 3;
      this.at(x, y + b.w * 0.04, (c) => drawTail(c, b.w * 0.13 * peek), this.stage.reduced ? 0 : Math.sin(this.time * 9) * 0.12 * peek);
    }
    g.drawImage(this.wood, b.x - 6, b.y - 6, this.wood.width / this.dpr, this.wood.height / this.dpr);
    const hues = this.hues;
    BUDS.forEach((p, i) => {
      const [x, y] = this.onBranch(p);
      const o = this.open[i];
      if (!o) return this.at(x, y, (c) => drawBud(c, b.w * 0.08, [hues[i % hues.length]]), i % 2 ? 0.5 : -0.4);
      const k = this.stage.reduced ? 1 : easeOutBack(saturate(o.t / 0.5), 2.4);
      const breath = this.stage.reduced ? 0 : Math.sin(this.time * 1.1 + i) * 0.05;
      this.flower(x, y, Math.max(0.1, b.w * 0.155 * k), i * 0.7 + breath, o.hue);
    });
    if (!this.next) return;
    const [x, y] = this.onBranch(NEXT_BUD);
    // it only calls when nothing else is being shown
    const quiet = this.stage.reduced || (this.guide !== null && this.guide !== 'next');
    const beat = quiet ? 0.5 : 0.5 + 0.5 * Math.sin(this.time * 3.4);
    const r = b.w * 0.13;
    g.fillStyle = '#fffbe6dd';
    g.beginPath();
    g.arc(x, y, r * 1.35, 0, Math.PI * 2);
    g.fill();
    this.ring(x, y, r * (1.4 + beat * 0.35), '#d42d25', 2.5, 0.9 - beat * 0.5);
    this.at(x, y, (c) => drawBud(c, r * (1 + beat * 0.08), huesFor(this.round + 1)), 0.2);
  }

  private drawRight(): void {
    const g = this.g;
    const calm = this.stage.reduced;
    const l = this.lantern;
    if (this.track < 1) {
      g.save();
      g.globalAlpha = 1 - this.track;
      const swing = calm ? 0 : Math.sin(this.time * 1.2) * 0.07;
      const top = this.right.y0 - 6;
      g.translate(l.x, top);
      g.rotate(swing);
      g.strokeStyle = '#7e150f';
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(0, l.y - top - l.r * 0.9);
      g.stroke();
      g.translate(0, l.y - top);
      drawLantern(g, l.r, this.litK * (calm ? 1 : 0.92 + 0.08 * Math.sin(this.time * 6)));
      g.restore();
    }
    if (this.track > 0.02) this.drawTrack();
    const b = this.bell;
    const r = this.rhythm;
    // the ring closes on the bell exactly on the beat; thick and gold = now
    if (r.busy && r.next < r.beats.length) {
      const d = r.beats[r.next] - r.t;
      if (d < 0.6) this.ring(b.x, b.y, b.r * (1.15 + Math.max(0, d) * 1.7), '#d42d25', 2.5, 1.2 - Math.max(0, d) * 1.6);
      if (r.phase === 'turn' && Math.abs(d) <= r.window) this.ring(b.x, b.y, b.r * 1.22, '#ffd23f', 5);
    } else if (r.phase === 'off' || r.phase === 'miss' || r.phase === 'win') {
      const pulse = calm || this.guide ? 0.4 : (this.time * 0.6) % 1;
      this.ring(b.x, b.y, b.r * (1.1 + pulse * 0.4), '#8a4308', 1.8, (1 - pulse) * 0.7);
    }
    const shake = calm ? 0 : Math.sin(this.time * 34) * 0.35 * this.struck;
    this.at(b.x, b.y, (c) => drawBell(c, b.r * (1 + this.struck * 0.14)), shake);
  }

  /** The pattern as beads on a string: distance is time, the red marker is now. */
  private drawTrack(): void {
    const g = this.g;
    const r = this.rhythm;
    const b = this.bell;
    const top = this.right.y0 + 10;
    const low = b.y - b.r * 1.9;
    const y = (t: number) => lerp(top, low, saturate((t + LEAD) / (r.last + LEAD)));
    g.save();
    g.globalAlpha = this.track;
    g.lineCap = 'round';
    for (const [color, width] of [['#fffaf0e0', 30], ['#8a4308', 2]] as const) {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath();
      g.moveTo(b.x, top + 6);
      g.lineTo(b.x, low);
      g.stroke();
    }
    r.beats.forEach((t, i) => {
      const done = r.phase === 'win' || (r.phase !== 'off' && i < r.next);
      const wrong = r.phase === 'miss' && i === r.next;
      const hot = done && i === r.next - 1 ? this.struck * 2.5 : 0;
      g.beginPath();
      g.arc(b.x, y(t), (low - top < 90 ? 4.5 : 6) + hot, 0, Math.PI * 2);
      g.fillStyle = wrong ? '#d42d25' : done ? '#ffbe1a' : '#ffffff';
      g.fill();
      g.strokeStyle = '#5a2c06';
      g.stroke();
    });
    if (r.busy) {
      const m = y(r.t);
      g.fillStyle = '#d42d25';
      for (const s of [-1, 1]) {
        g.beginPath();
        g.moveTo(b.x + s * 8, m);
        g.lineTo(b.x + s * 16, m - 5);
        g.lineTo(b.x + s * 16, m + 5);
        g.fill();
      }
      g.fillRect(b.x - 9, m - 1, 18, 2);
    }
    g.restore();
  }

  private drawBird(): void {
    if (this.bird === 'hidden') return;
    const s = this.branch.w * 0.12;
    const [px, py] = this.onBranch(PERCH);
    if (this.bird === 'perch') {
      const hop = this.stage.reduced ? 0 : Math.abs(Math.sin(this.time * 2.2)) ** 8 * 3;
      return this.at(px, py - hop, (g) => drawSwallow(g, s, null));
    }
    const [nx, ny] = this.onBranch(NEST);
    const at = (u: number): [number, number] => {
      const k = easeInOutCubic(saturate(u));
      const v = 1 - k;
      const mix = (a: number, b: number, c: number, d: number) => v * v * v * a + 3 * v * v * k * b + 3 * v * k * k * c + k * k * k * d;
      return [mix(nx, this.W * 1.25, this.right.x1 + 30, px), mix(ny, this.goat.y1 - 40, this.right.y0 - 120, py)];
    };
    const u = this.birdT / 3;
    const [x, y] = at(u);
    const back = at(u + 0.02)[0] < x;
    this.at(x, y, (g) => {
      if (back) g.scale(-1, 1);
      drawSwallow(g, s * 1.35, Math.sin(this.time * 24));
    });
  }

  private drawSparks(): void {
    const g = this.g;
    for (const s of this.sparks) {
      const t = s.t - ROCKET;
      g.save();
      g.lineCap = 'round';
      if (t < 0) {
        const k = 1 + t / ROCKET;
        const y = lerp(Math.min(this.H, s.y + 150), s.y, 1 - (1 - k) * (1 - k));
        g.strokeStyle = '#d42d25';
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(s.x, y + 13);
        g.lineTo(s.x, y);
        g.stroke();
        g.restore();
        continue;
      }
      const still = this.stage.reduced;
      const k = still ? 0.75 : 1 - Math.pow(1 - saturate(t / 1.1), 3);
      g.globalAlpha = saturate((1.2 - t) * 1.8);
      for (let i = 0; i < 24; i++) {
        const outer = i % 2 === 0;
        const a = (i / 24) * Math.PI * 2;
        const r = s.r * (outer ? 1 : 0.58) * k;
        const drop = still ? 0 : t * t * 22;
        const x = s.x + Math.cos(a) * r;
        const y = s.y + Math.sin(a) * r + drop;
        const tail = still ? 5 : 11 * (1 - saturate(t)) + 1;
        g.strokeStyle = outer ? s.color : '#fff6c8';
        g.lineWidth = outer ? 3.4 : 2.6;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x - Math.cos(a) * tail, y - Math.sin(a) * tail);
        g.stroke();
      }
      g.restore();
    }
  }
}
