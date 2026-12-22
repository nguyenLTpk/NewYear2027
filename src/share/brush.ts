import { FONT } from '../core/font';
import { clamp, lerp, mulberry32 } from '../core/math';
import type { WrittenWord } from '../data/words';
import type { Outcome } from '../game';

/**
 * Thư pháp written by a goat. Every letter is a set of hand-plotted brush paths (no font): x-height = 1, baseline = 0,
 * capitals ≈ 1.75, y up. The four outcomes change how the same paths are written, not just how they are tinted.
 */
type P = readonly [number, number];
interface Glyph {
  w: number;
  s: readonly (readonly P[])[];
  /** Horizontal centre for tone marks. */
  c?: number;
}

const BOWL: readonly P[] = [[0.7, 0.82], [0.5, 1.02], [0.22, 0.9], [0.06, 0.45], [0.18, 0.05], [0.42, 0.03], [0.64, 0.36], [0.76, 0.98]];
const ARCH: readonly P[] = [[0.2, 0.42], [0.36, 0.84], [0.58, 1.02], [0.75, 0.84], [0.74, 0.28], [0.84, 0.02], [1.06, 0.2]];
const GLYPHS: Record<string, Glyph> = {
  a: { w: 1.02, c: 0.42, s: [BOWL, [[0.77, 1.02], [0.74, 0.5], [0.76, 0.14], [0.88, 0.02], [1.06, 0.2]]] },
  c: { w: 0.84, c: 0.45, s: [[[0.72, 0.8], [0.56, 1.02], [0.26, 0.9], [0.07, 0.45], [0.2, 0.06], [0.5, 0], [0.86, 0.26]]] },
  e: { w: 0.84, c: 0.42, s: [[[0.06, 0.4], [0.42, 0.52], [0.68, 0.8], [0.5, 1.03], [0.22, 0.84], [0.09, 0.4], [0.24, 0.04], [0.52, 0.01], [0.86, 0.26]]] },
  g: { w: 1.0, c: 0.42, s: [BOWL, [[0.77, 1.02], [0.76, 0.2], [0.7, -0.5], [0.45, -0.86], [0.16, -0.7], [0.3, -0.36], [0.72, -0.1], [1.04, 0.2]]] },
  h: { w: 1.02, c: 0.5, s: [[[0.36, 1.86], [0.24, 1.5], [0.2, 0.8], [0.19, 0]], ARCH] },
  i: { w: 0.5, c: 0.2, s: [[[0.02, 0.7], [0.18, 1.0], [0.19, 0.5], [0.2, 0.14], [0.31, 0.02], [0.52, 0.2]]] },
  n: { w: 1.02, c: 0.5, s: [[[0.02, 0.76], [0.18, 1.02], [0.21, 0.6], [0.19, 0]], ARCH] },
  o: { w: 0.94, c: 0.44, s: [[[0.54, 1.0], [0.24, 0.92], [0.06, 0.46], [0.2, 0.05], [0.5, 0.02], [0.8, 0.42], [0.72, 0.86], [0.5, 1.0], [0.62, 0.84], [0.98, 0.86]]] },
  u: { w: 1.06, c: 0.44, s: [[[0.02, 0.74], [0.16, 1.02], [0.17, 0.4], [0.3, 0.03], [0.52, 0.08], [0.72, 0.5], [0.77, 1.0]], [[0.78, 1.02], [0.76, 0.5], [0.78, 0.14], [0.9, 0.02], [1.08, 0.2]]] },
  A: { w: 1.5, s: [[[-0.1, 0.22], [0.08, 0.0], [0.42, 0.5], [0.8, 1.3], [1.0, 1.8]], [[1.0, 1.82], [1.03, 1.2], [1.1, 0.4], [1.24, 0.02], [1.52, 0.2]], [[0.24, 0.62], [0.66, 0.74], [1.2, 0.62]]] },
  B: { w: 1.36, s: [[[0.46, 1.66], [0.44, 1.0], [0.36, 0.3], [0.2, 0.0]], [[-0.02, 1.36], [0.3, 1.76], [0.82, 1.78], [1.1, 1.44], [0.88, 1.06], [0.5, 0.96]], [[0.5, 0.96], [1.02, 0.94], [1.26, 0.5], [1.0, 0.06], [0.5, 0.0], [0.08, 0.2]]] },
  D: { w: 1.62, s: [[[0.46, 1.62], [0.44, 1.0], [0.36, 0.3], [0.2, 0.02]], [[-0.04, 1.36], [0.34, 1.78], [0.98, 1.72], [1.46, 1.2], [1.42, 0.56], [1.0, 0.08], [0.5, 0.0], [0.06, 0.2]]] },
  H: { w: 1.66, s: [[[0.04, 1.42], [0.3, 1.76], [0.42, 1.4], [0.36, 0.6], [0.16, 0.0]], [[1.34, 1.86], [1.18, 1.4], [1.12, 0.5], [1.24, 0.02], [1.54, 0.2]], [[0.1, 0.84], [0.64, 1.0], [1.3, 0.92]]] },
  K: { w: 1.42, s: [[[0.4, 1.8], [0.36, 1.2], [0.3, 0.5], [0.16, 0.0]], [[1.32, 1.8], [1.02, 1.46], [0.68, 1.1], [0.36, 0.92]], [[0.5, 0.98], [0.78, 0.9], [0.92, 0.42], [1.12, 0.02], [1.44, 0.2]]] },
  N: { w: 1.7, s: [[[-0.08, 0.2], [0.1, 0.0], [0.26, 0.5], [0.38, 1.3], [0.46, 1.76]], [[0.46, 1.78], [0.68, 1.1], [0.92, 0.4], [1.12, 0.0]], [[1.12, 0.0], [1.2, 0.7], [1.34, 1.4], [1.58, 1.84], [1.82, 1.66]]] },
  P: { w: 1.2, s: [[[0.46, 1.64], [0.44, 0.9], [0.36, 0.2], [0.18, -0.06]], [[-0.04, 1.32], [0.3, 1.76], [0.86, 1.78], [1.2, 1.4], [1.02, 0.94], [0.46, 0.84]]] },
  S: { w: 1.24, s: [[[1.16, 1.42], [0.94, 1.78], [0.5, 1.74], [0.28, 1.4], [0.5, 1.04], [0.9, 0.78], [1.04, 0.4], [0.76, 0.04], [0.3, 0.0], [-0.04, 0.3]]] },
  T: { w: 1.26, s: [[[-0.04, 1.36], [0.16, 1.72], [0.6, 1.76], [1.0, 1.66], [1.34, 1.86]], [[0.82, 1.7], [0.78, 1.0], [0.68, 0.34], [0.44, 0.0], [0.12, 0.06], [0.06, 0.3]]] },
  V: { w: 1.36, s: [[[-0.06, 1.4], [0.18, 1.78], [0.34, 1.5], [0.48, 0.8], [0.68, 0.0]], [[0.68, 0.0], [0.94, 0.8], [1.14, 1.42], [1.42, 1.84], [1.68, 1.64]]] },
};

/** Marks are relative to the vowel centre; `up` lifts tone marks that sit on a circumflex. */
const MARKS: Record<string, readonly P[]> = {
  acute: [[0.24, 1.78], [0.08, 1.52], [-0.06, 1.3]],
  grave: [[-0.26, 1.78], [-0.08, 1.54], [0.08, 1.3]],
  hook: [[-0.12, 1.66], [0.06, 1.8], [0.17, 1.62], [0.02, 1.46], [0.02, 1.32]],
  tilde: [[-0.38, 1.36], [-0.2, 1.64], [0.04, 1.48], [0.24, 1.4], [0.42, 1.7]],
  hat: [[-0.3, 1.2], [-0.02, 1.52], [0.06, 1.5], [0.32, 1.2]],
  horn: [[0.3, 0.92], [0.52, 1.02], [0.62, 1.22], [0.54, 1.38]],
  dot: [[-0.015, -0.38], [0.015, -0.42]],
  tittle: [[-0.015, 1.46], [0.015, 1.42]],
};

/** Letter by letter spelling of the twelve words: [glyph, …marks]. */
const SPELL: Record<string, readonly (readonly string[])[]> = {
  an: [['A'], ['n']],
  vui: [['V'], ['u'], ['i', 'tittle']],
  phuc: [['P'], ['h'], ['u', 'acute'], ['c']],
  khoe: [['K'], ['h'], ['o', 'hook'], ['e']],
  thuong: [['T'], ['h'], ['u', 'horn'], ['o', 'horn'], ['n'], ['g']],
  dung: [['D'], ['u', 'tilde'], ['n'], ['g']],
  tho: [['T'], ['h'], ['o', 'dot']],
  tinh: [['T'], ['i', '^tilde'], ['n'], ['h']],
  hoa: [['H'], ['o', 'grave'], ['a']],
  nhan: [['N'], ['h'], ['a', 'hat', '^tilde'], ['n']],
  ben: [['B'], ['e', 'hat', '^grave'], ['n']],
  sang: [['S'], ['a', 'acute'], ['n'], ['g']],
};

/** Distance between dabs, in x-heights. */
const STEP = 0.03;

interface Dab {
  x: number;
  y: number;
  /** Half width of the brush. */
  r: number;
  /** 0 = soaked, 1 = nearly dry. */
  dry: number;
  nx: number;
  ny: number;
  start: boolean;
}

interface Hand {
  size: number;
  thin: number;
  thick: number;
  slant: number;
  tilt: number;
  shake: number;
  dry: number;
  flourish: boolean;
}

const HANDS: Record<Outcome, Hand> = {
  perfect: { size: 1, thin: 0.042, thick: 0.2, slant: 0.24, tilt: -0.07, shake: 0, dry: 0.85, flourish: true },
  good: { size: 1, thin: 0.072, thick: 0.142, slant: 0.05, tilt: 0, shake: 0, dry: 0.1, flourish: false },
  weak: { size: 0.92, thin: 0.034, thick: 0.082, slant: -0.05, tilt: 0.035, shake: 0.05, dry: 0.3, flourish: false },
  over: { size: 0.95, thin: 0.075, thick: 0.19, slant: 0.1, tilt: 0.13, shake: 0.012, dry: 0.3, flourish: false },
};

function spline(pts: readonly P[], step: number): P[] {
  const out: P[] = [];
  const at = (i: number) => pts[clamp(i, 0, pts.length - 1)];
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const n = Math.max(2, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (j: 0 | 1) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t2 + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t3);
      out.push([f(0), f(1)]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Turns a word into brush dabs in paper pixels, in writing order. */
function write(w: WrittenWord, W: number, H: number): Dab[] {
  const hand = HANDS[w.style];
  const rnd = mulberry32(w.word.id.length * 977 + w.word.id.charCodeAt(0) * 31 + w.word.id.charCodeAt(1));
  const strokes: P[][] = [];
  const tones = new Set<P[]>();
  let x = 0;
  const spell = SPELL[w.word.id];
  spell.forEach(([g, ...marks]) => {
    const gl = GLYPHS[g];
    const drop = w.style === 'weak' ? (rnd() - 0.5) * 0.2 : w.style === 'over' ? (rnd() - 0.5) * 0.12 : 0;
    for (const s of gl.s) strokes.push(s.map(([px, py]) => [px + x, py + drop] as P));
    const c = x + (gl.c ?? gl.w / 2);
    for (const m of marks) {
      const up = m[0] === '^';
      const name = up ? m.slice(1) : m;
      const onHat = up && marks.includes('hat');
      const dx = !up ? 0 : !onHat ? 0.2 : name === 'grave' ? 0.42 : 0.02;
      const dy = !up ? 0 : !onHat ? -0.08 : name === 'grave' ? 0.1 : 0.4;
      const mark = MARKS[name].map(([px, py]) => [px + c + dx, py + drop + dy] as P);
      if (name !== 'horn') tones.add(mark);
      strokes.push(mark);
    }
    x += gl.w;
  });
  // a perfect hit still has ink and speed left: one flying sweep under the word
  if (hand.flourish) {
    const low = spell.some(([g, ...m]) => g === 'g' || m.includes('dot')) ? -0.42 : 0; // stay clear of g and dấu nặng
    strokes.push([[x + 0.16, low - 0.5], [x * 0.8, low - 0.74], [x * 0.45, low - 0.9], [x * 0.1, low - 0.84], [-0.5, low - 0.5]]);
  }
  // fit the written shape, flourish included, on the paper
  let [x0, x1, y0, y1] = [1e9, -1e9, 1e9, -1e9];
  for (const s of strokes) {
    for (const [px, py] of s) {
      const sx = px + py * hand.slant;
      x0 = Math.min(x0, sx);
      x1 = Math.max(x1, sx);
      y0 = Math.min(y0, py);
      y1 = Math.max(y1, py);
    }
  }
  const pad = hand.thick;
  const k = Math.min((W * 0.8) / (x1 - x0 + pad * 2), (H * 0.6) / (y1 - y0 + pad * 2)) * hand.size;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const [cs, sn] = [Math.cos(hand.tilt), Math.sin(hand.tilt)];
  const dabs: Dab[] = [];
  const last = strokes.length - 1;
  strokes.forEach((s, si) => {
    const pts = spline(s, STEP);
    const n = pts.length;
    const phase = rnd() * 9;
    let r = hand.thin;
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(n - 1, i + 1)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const tx = (b[0] - a[0]) / l;
      const ty = (b[1] - a[1]) / l;
      const t = i / (n - 1);
      // heavy on the way down, light on the way up; pressed in at the start, lifted at the end
      const down = Math.max(0, -ty) + 0.32 * Math.max(0, tx) * (1 - Math.abs(ty));
      let goal = lerp(hand.thin, hand.thick, Math.pow(clamp(down, 0, 1), 0.8));
      const len = n * STEP;
      if (len < 0.75) goal = lerp(hand.thin, hand.thick, 0.72) * (1 - t * 0.45); // tone marks
      if (hand.flourish && si === last) goal = hand.thick * lerp(0.95, 0.3, t);
      r = lerp(r, goal, 0.22);
      if (len < 0.25) r = Math.max(hand.thick * 0.8, 0.082); // dots, round in every hand
      const lift = len < 0.25 ? 1 : clamp((1 - t) * len * (hand.dry > 0.6 ? 1.6 : 3.2), 0, 1);
      const press = len < 0.25 ? 1 : clamp(0.62 + t * len * 4, 0, 1);
      let w2 = r * press * lerp(0.16, 1, Math.sqrt(lift));
      let [px, py] = pts[i];
      // Vietnamese lives on its tone marks: the hand may tremble, the marks stay legible
      const shake = tones.has(s) ? 0 : hand.shake;
      if (shake) {
        const q = (si * 37 + i) * 0.105 + phase;
        px += (Math.sin(q * 2.1) + Math.sin(q * 5.3 + 1) * 0.6) * shake * 0.62;
        py += (Math.sin(q * 2.7 + 2) + Math.sin(q * 6.1) * 0.5) * shake * 0.62;
        w2 *= 1 + Math.sin(q * 3.3) * shake * 5;
      }
      const ux = px + py * hand.slant - cx;
      const uy = -(py - cy);
      const X = (ux * cs - uy * sn) * k;
      const Y = (ux * sn + uy * cs) * k;
      // only the closing sweep of a perfect word runs dry, so the letters stay bold
      const tail = hand.flourish ? si === last : len > 1.1;
      const dry = tail ? clamp((t - (1 - hand.dry * 0.62)) / 0.5, 0, 1) : 0;
      dabs.push({ x: W / 2 + X, y: H * CENTER + Y, r: Math.max(0.6, w2 * k), dry, nx: ty * k, ny: tx * k, start: i === 0 });
    }
  });
  return dabs;
}
// (drips were tried for the shaky hand and removed: under a letter they read as dấu nặng)

function drawPaper(g: CanvasRenderingContext2D, W: number, H: number, seed: number): void {
  const rnd = mulberry32(seed);
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#d92a22');
  bg.addColorStop(1, '#bd1b18');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  // long paper fibres and gold flecks
  g.lineWidth = W * 0.0018;
  for (let i = 0; i < 90; i++) {
    g.strokeStyle = i % 2 ? 'rgba(255,170,120,.13)' : 'rgba(90,0,0,.13)';
    const x = rnd() * W;
    const y = rnd() * H;
    const a = rnd() * Math.PI;
    const l = W * (0.03 + rnd() * 0.08);
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + rnd() * 8, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  for (let i = 0; i < 70; i++) {
    g.fillStyle = `rgba(255,208,96,${0.35 + rnd() * 0.5})`;
    const s = W * (0.003 + rnd() * rnd() * 0.013);
    g.save();
    g.translate(rnd() * W, rnd() * H);
    g.rotate(rnd() * 3);
    g.fillRect(-s / 2, -s / 2, s, s * (0.5 + rnd() * 0.6));
    g.restore();
  }
  g.strokeStyle = '#ffd566';
  g.lineWidth = W * 0.008;
  g.strokeRect(W * 0.04, W * 0.04, W * 0.92, H - W * 0.08);
  g.lineWidth = W * 0.003;
  g.strokeRect(W * 0.06, W * 0.06, W * 0.88, H - W * 0.12);
}

/** One cloven hoof print. */
function hoof(g: CanvasRenderingContext2D, x: number, y: number, s: number, a: number): void {
  g.save();
  g.translate(x, y);
  g.rotate(a);
  for (const m of [-1, 1]) {
    g.beginPath();
    g.moveTo(m * s * 0.1, s * 0.42);
    g.bezierCurveTo(m * s * 0.34, s * 0.62, m * s * 0.62, s * 0.3, m * s * 0.5, -s * 0.08);
    g.quadraticCurveTo(m * s * 0.4, -s * 0.5, m * s * 0.2, -s * 0.74);
    g.quadraticCurveTo(m * s * 0.06, -s * 0.2, m * s * 0.1, s * 0.42);
    g.fill();
  }
  g.restore();
}

const INK = '#160b12';
/** Vertical centre of the writing. */
const CENTER = 0.45;

const HOOVES = 4;

/**
 * A sheet of red paper that Mùi writes on. `draw(1)` gives the finished sheet at once; `writeSlowly` goes through the same
 * steps (ink, splash, hooves, seal) one after the other, so both end with the same picture.
 */
export class Sheet {
  private dabs: Dab[];
  private done = 0;
  private g: CanvasRenderingContext2D;
  private rnd: () => number;
  private splashed = false;
  private steps = 0;
  private sealed = false;
  /** The paper under the seal while the seal is still in the air. */
  private under: HTMLCanvasElement | null = null;

  constructor(readonly canvas: HTMLCanvasElement, readonly w: WrittenWord) {
    this.g = canvas.getContext('2d') as CanvasRenderingContext2D;
    const { width: W, height: H } = canvas;
    this.rnd = mulberry32(w.word.id.charCodeAt(0) * 131 + w.style.length);
    drawPaper(this.g, W, H, w.word.id.charCodeAt(1) * 17 + w.word.id.length);
    this.dabs = write(w, W, H);
  }

  draw(p: number): void {
    this.ink(p);
    if (p < 1) return;
    this.splash();
    this.hooves(HOOVES);
    this.seal(1);
  }

  /** Writes up to `p` of the strokes; never takes ink back. */
  ink(p: number): void {
    const to = Math.max(this.done, Math.floor(this.dabs.length * clamp(p, 0, 1)));
    const g = this.g;
    g.fillStyle = g.strokeStyle = INK;
    g.lineCap = 'round';
    for (let i = this.done; i < to; i++) {
      const d = this.dabs[i];
      const q = d.start ? d : this.dabs[i - 1];
      if (d.dry < 0.12) {
        g.globalAlpha = 1;
        g.lineWidth = d.r * 2;
        g.beginPath();
        g.moveTo(q.x, q.y);
        g.lineTo(d.x + 0.01, d.y);
        g.stroke();
        continue;
      }
      // running dry: separate bristles that skip over the paper
      const hairs = 11;
      const l = Math.hypot(d.nx, d.ny) || 1;
      for (let b = 0; b < hairs; b++) {
        const o = (b / (hairs - 1)) * 2 - 1;
        const keep = Math.sin(b * 12.9 + Math.floor(i / 7) * 0.31 + b * b) * 0.5 + 0.5;
        if (keep < d.dry * 0.86) continue;
        g.globalAlpha = 1 - d.dry * 0.35;
        g.lineWidth = Math.max(0.8, (d.r * 2.5) / hairs);
        g.beginPath();
        g.moveTo(q.x + (d.nx / l) * o * q.r, q.y + (d.ny / l) * o * q.r);
        g.lineTo(d.x + (d.nx / l) * o * d.r, d.y + (d.ny / l) * o * d.r);
        g.stroke();
      }
    }
    g.globalAlpha = 1;
    this.done = to;
  }

  /** What flies off the brush when the word is finished, and the date. */
  splash(): void {
    if (this.splashed) return;
    this.splashed = true;
    const g = this.g;
    const { width: W, height: H } = this.canvas;
    const r = this.rnd;
    g.fillStyle = INK;
    if (this.w.style === 'over') {
      // fine spray only: a fat drop above or below a letter would read as a tone mark
      for (let i = 0; i < 64; i++) {
        const d = this.dabs[Math.floor(r() * this.dabs.length)];
        const a = r() * Math.PI * 2;
        const far = W * (0.02 + r() * r() * 0.2);
        const s = W * (0.0025 + r() * r() * 0.0065);
        g.beginPath();
        g.ellipse(d.x + Math.cos(a) * far, d.y + Math.sin(a) * far, s * (1 + r()), s, a, 0, Math.PI * 2);
        g.fill();
      }
    } else if (this.w.style === 'perfect') {
      for (let i = 0; i < 9; i++) {
        const d = this.dabs[this.dabs.length - 1 - Math.floor(r() * this.dabs.length * 0.12)];
        g.beginPath();
        g.arc(d.x + (r() - 0.5) * W * 0.09, d.y + (r() - 0.5) * W * 0.06, W * (0.002 + r() * 0.005), 0, Math.PI * 2);
        g.fill();
      }
    }
    g.fillStyle = '#ffdf8e';
    g.font = `700 ${W * 0.036}px ${FONT}`;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText('Đinh Mùi 2027', W * 0.1, H - W * 0.13);
  }

  /** Only the smudged hand: Mùi walks across the sheet, `n` prints so far. */
  hooves(n: number): void {
    if (this.w.style !== 'over') return;
    const { width: W, height: H } = this.canvas;
    this.g.fillStyle = INK;
    for (; this.steps < Math.min(n, HOOVES); this.steps++) {
      const i = this.steps;
      hoof(this.g, W * (0.42 + i * 0.115), H - W * (0.145 + i * 0.018) + (i % 2 ? -1 : 1) * W * 0.042, W * 0.075, 1.35 + (this.rnd() - 0.5) * 0.35);
    }
  }

  /** Two horns on gold. `k` = 0 in the air, 1 pressed on the paper. */
  seal(k: number): void {
    if (this.sealed) return;
    const g = this.g;
    const { width: W, height: H } = this.canvas;
    const s = W * 0.1;
    const half = Math.ceil(s * 1.15);
    const x0 = Math.floor(W * 0.84) - half;
    const y0 = Math.floor(H - W * 0.17) - half;
    if (this.under) g.drawImage(this.under, x0, y0);
    else if (k < 1) {
      this.under = document.createElement('canvas');
      this.under.width = this.under.height = half * 2;
      this.under.getContext('2d')?.drawImage(this.canvas, -x0, -y0);
    }
    if (k >= 1) {
      this.sealed = true;
      this.under = null;
    }
    g.save();
    g.globalAlpha = clamp(k * 2, 0, 1);
    g.translate(W * 0.84, H - W * 0.17);
    g.rotate(-0.05);
    const z = lerp(1.9, 1, clamp(k, 0, 1));
    g.scale(z, z);
    g.fillStyle = '#ffd566';
    g.fillRect(-s / 2, -s / 2, s, s);
    g.strokeStyle = '#b81a17';
    g.lineWidth = s * 0.1;
    for (const m of [-1, 1]) {
      g.beginPath();
      g.moveTo(m * s * 0.05, s * 0.3);
      g.bezierCurveTo(m * s * 0.02, -s * 0.5, m * s * 0.46, -s * 0.42, m * s * 0.36, -s * 0.02);
      g.quadraticCurveTo(m * s * 0.28, s * 0.14, m * s * 0.2, 0);
      g.stroke();
    }
    g.restore();
  }
}

/** How each hit moves the brush: only the pace differs, the strokes and tone marks are the same as on a still sheet. */
const RHYTHM: Record<Outcome, { ink: number; pace: (t: number) => number }> = {
  // one breath: gathers speed, then glides out through the closing sweep
  perfect: { ink: 0.95, pace: (t) => t * t * (3 - 2 * t) },
  good: { ink: 1.25, pace: (t) => t },
  // stops and starts, never backwards
  weak: { ink: 1.4, pace: (t) => t + (0.94 * Math.sin(t * Math.PI * 10)) / (Math.PI * 10) },
  // skids in and runs out of grip
  over: { ink: 0.9, pace: (t) => 1 - (1 - t) * (1 - t) },
};
const HOOF_TIME = 0.11;
const SEAL_TIME = 0.24;

/** Seconds the brush itself is moving. */
export const inkTime = (o: Outcome): number => RHYTHM[o].ink;
/** Seconds until the seal is down; stays under 1.8 for every hand. */
export const writingTime = (o: Outcome): number => RHYTHM[o].ink + (o === 'over' ? HOOVES * HOOF_TIME : 0) + SEAL_TIME;

export interface Writing {
  /** Gives up where it is (the sheet is leaving the screen). */
  stop(): void;
  /** Jumps to the finished sheet. */
  finish(): void;
}

/** Writes the sheet in the rhythm of its hit; `done` runs once, when the seal lands. */
export function writeSlowly(sheet: Sheet, done?: () => void): Writing {
  const { ink, pace } = RHYTHM[sheet.w.style];
  const total = writingTime(sheet.w.style);
  const t0 = performance.now();
  let raf = 0;
  let over = false;
  const stop = () => {
    over = true;
    cancelAnimationFrame(raf);
  };
  const finish = () => {
    if (over) return;
    stop();
    sheet.draw(1);
    done?.();
  };
  const tick = (now: number) => {
    const t = Math.max(0, now - t0) / 1000;
    if (t >= total) return finish();
    sheet.ink(t < ink ? pace(t / ink) : 1);
    if (t >= ink) {
      sheet.splash();
      sheet.hooves(Math.floor((t - ink) / HOOF_TIME) + 1);
    }
    const k = (t - total + SEAL_TIME) / SEAL_TIME;
    if (k > 0) sheet.seal(k * k);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return { stop, finish };
}
