/** Everything the spring scene is drawn with: plain canvas paths, Đông Hồ style (flat colour, dark outline). */
export type Pen = CanvasRenderingContext2D;

export interface Hue {
  petal: string;
  light: string;
  line: string;
  core: string;
}

const MAI: Hue = { petal: '#ffbe1a', light: '#ffe88a', line: '#8a4308', core: '#b5461a' };
const DAO: Hue = { petal: '#ff7f9f', light: '#ffd9e2', line: '#9c2450', core: '#c2255c' };
const MULTI: readonly Hue[] = [
  MAI,
  DAO,
  { petal: '#b18cf0', light: '#e9dcff', line: '#4f2c94', core: '#ffc933' },
  { petal: '#fffaf0', light: '#ffffff', line: '#7a5a3a', core: '#e0902a' },
  { petal: '#f2543d', light: '#ffb39a', line: '#7e150f', core: '#ffd566' },
];

/** Round 1 is mai, round 2 is đào, later rounds mix all five colours in a new order each time. */
export function huesFor(round: number): readonly Hue[] {
  if (round === 0) return [MAI];
  if (round === 1) return [DAO];
  const k = (round - 2) % MULTI.length;
  return [...MULTI.slice(k), ...MULTI.slice(0, k)];
}

/** The five buds, the bud of the next round, the hiding place and the perch, as fractions of the branch box. */
export const BUDS = [[0.17, 0.68], [0.67, 0.62], [0.18, 0.4], [0.77, 0.34], [0.44, 0.11]] as const;
export const NEXT_BUD = [0.85, 0.08] as const;
export const NEST = [0.1, 0.88] as const;
export const PERCH = [0.57, 0.285] as const;

/** A tapered brush stroke along a cubic curve. */
function limb(g: Pen, p: readonly number[], w0: number, w1: number): void {
  const left: number[] = [];
  const right: number[] = [];
  const n = 18;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const s = 1 - t;
    const at = (k: number) => s * s * s * p[k] + 3 * s * s * t * p[k + 2] + 3 * s * t * t * p[k + 4] + t * t * t * p[k + 6];
    const slope = (k: number) => 3 * s * s * (p[k + 2] - p[k]) + 6 * s * t * (p[k + 4] - p[k + 2]) + 3 * t * t * (p[k + 6] - p[k + 4]);
    const dx = slope(0);
    const dy = slope(1);
    const len = Math.hypot(dx, dy) || 1;
    // knots: old wood is never perfectly smooth
    const w = (w0 + (w1 - w0) * t) * (1 + 0.16 * Math.sin(t * 17 + p[0] * 9));
    left.push(at(0) - (dy / len) * w, at(1) + (dx / len) * w);
    right.unshift(at(0) + (dy / len) * w, at(1) - (dx / len) * w);
  }
  g.beginPath();
  g.moveTo(left[0], left[1]);
  for (let i = 2; i < left.length; i += 2) g.lineTo(left[i], left[i + 1]);
  for (let i = 0; i < right.length; i += 2) g.lineTo(right[i], right[i + 1]);
  g.closePath();
  g.fill();
}

const LIMBS: ReadonlyArray<readonly [readonly number[], number, number]> = [
  [[-0.06, 1.0, 0.2, 0.92, 0.47, 0.74, 0.42, 0.47], 0.052, 0.027],
  [[0.42, 0.49, 0.38, 0.32, 0.51, 0.24, 0.44, 0.13], 0.027, 0.01],
  [[0.2, 0.87, 0.46, 0.9, 0.56, 0.76, 0.67, 0.64], 0.025, 0.01],
  [[0.29, 0.8, 0.23, 0.79, 0.2, 0.75, 0.17, 0.7], 0.019, 0.009],
  [[0.42, 0.55, 0.35, 0.47, 0.25, 0.47, 0.18, 0.42], 0.02, 0.009],
  [[0.41, 0.4, 0.53, 0.33, 0.65, 0.37, 0.77, 0.35], 0.02, 0.009],
  [[0.62, 0.355, 0.7, 0.29, 0.79, 0.2, 0.85, 0.1], 0.013, 0.006],
];

export function drawBranch(g: Pen, w: number, h: number): void {
  // widths follow the box width; heights are squeezed into the same unit first
  g.save();
  g.scale(w, w);
  const k = h / w;
  const fit = (p: readonly number[]) => p.map((v, i) => (i % 2 ? v * k : v));
  g.lineJoin = 'round';
  for (const [p, a, b] of LIMBS) {
    g.fillStyle = '#3b2018';
    limb(g, fit(p), a + 0.009, b + 0.006);
  }
  for (const [p, a, b] of LIMBS) {
    g.fillStyle = '#7a4a34';
    limb(g, fit(p), a, b);
  }
  g.translate(-0.008, -0.01);
  for (const [p, a, b] of LIMBS) {
    g.fillStyle = '#b07a55';
    limb(g, fit(p), a * 0.3, b * 0.25);
  }
  g.restore();
  // a few young leaves
  for (const [x, y, a] of [[0.33, 0.62, -0.5], [0.55, 0.79, 0.9], [0.47, 0.3, 1.2], [0.3, 0.45, -0.9]] as const) {
    g.save();
    g.translate(x * w, y * h);
    g.rotate(a);
    g.scale(w * 0.075, w * 0.075);
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(-0.55, -0.7, 0, -1.5);
    g.quadraticCurveTo(0.55, -0.7, 0, 0);
    g.fillStyle = '#6fa03a';
    g.fill();
    g.strokeStyle = '#33561a';
    g.lineWidth = 0.13;
    g.stroke();
    g.restore();
  }
}

/** An open five-petalled blossom around the origin. */
export function drawFlower(g: Pen, r: number, hue: Hue): void {
  g.save();
  g.scale(r, r);
  g.lineJoin = 'round';
  g.lineWidth = 0.075;
  g.strokeStyle = hue.line;
  const shade = g.createRadialGradient(0, 0, 0.1, 0, 0, 1);
  shade.addColorStop(0, hue.light);
  shade.addColorStop(0.75, hue.petal);
  g.fillStyle = shade;
  for (let i = 0; i < 5; i++) {
    g.save();
    g.rotate((i / 5) * Math.PI * 2);
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(-0.72, -0.32, -0.6, -1.02, -0.1, -0.97);
    g.quadraticCurveTo(0, -0.86, 0.1, -0.97);
    g.bezierCurveTo(0.6, -1.02, 0.72, -0.32, 0, 0);
    g.fill();
    g.stroke();
    g.restore();
  }
  g.strokeStyle = g.fillStyle = hue.core;
  g.lineWidth = 0.05;
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.2;
    const l = i % 2 ? 0.42 : 0.32;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(Math.cos(a) * l, Math.sin(a) * l);
    g.stroke();
    g.beginPath();
    g.arc(Math.cos(a) * l, Math.sin(a) * l, 0.065, 0, Math.PI * 2);
    g.fill();
  }
  g.beginPath();
  g.arc(0, 0, 0.13, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

/** A closed bud; several colours make it the many-coloured one. */
export function drawBud(g: Pen, r: number, hues: readonly Hue[]): void {
  g.save();
  g.scale(r, r);
  g.lineWidth = 0.1;
  g.strokeStyle = hues[0].line;
  const shape = () => {
    g.beginPath();
    g.moveTo(0, 0.45);
    g.bezierCurveTo(-0.7, 0.3, -0.55, -0.5, 0, -0.8);
    g.bezierCurveTo(0.55, -0.5, 0.7, 0.3, 0, 0.45);
  };
  g.save();
  shape();
  g.clip();
  hues.forEach((h, i) => {
    g.fillStyle = h.petal;
    g.fillRect(-0.7 + (i / hues.length) * 1.4, -1, 1.4 / hues.length + 0.02, 2);
  });
  g.fillStyle = '#ffffff66';
  g.beginPath();
  g.ellipse(-0.17, -0.2, 0.09, 0.26, 0.2, 0, Math.PI * 2);
  g.fill();
  g.restore();
  shape();
  g.stroke();
  g.beginPath();
  g.moveTo(-0.42, 0.12);
  g.quadraticCurveTo(-0.2, 0.3, 0, 0.08);
  g.quadraticCurveTo(0.2, 0.3, 0.42, 0.12);
  g.quadraticCurveTo(0.3, 0.6, 0, 0.6);
  g.quadraticCurveTo(-0.3, 0.6, -0.42, 0.12);
  g.fillStyle = '#6f8f36';
  g.fill();
  g.strokeStyle = '#33561a';
  g.lineWidth = 0.08;
  g.stroke();
  g.restore();
}

export function drawPetal(g: Pen, r: number, hue: Hue): void {
  g.save();
  g.scale(r, r);
  g.beginPath();
  g.moveTo(0, 0.8);
  g.bezierCurveTo(-0.9, 0.1, -0.5, -0.9, 0, -0.65);
  g.bezierCurveTo(0.5, -0.9, 0.9, 0.1, 0, 0.8);
  g.fillStyle = hue.petal;
  g.fill();
  g.strokeStyle = hue.line;
  g.lineWidth = 0.13;
  g.stroke();
  g.restore();
}

/** Silk lantern of radius `r`; `lit` runs from 0 to 1. */
export function drawLantern(g: Pen, r: number, lit: number): void {
  g.save();
  g.scale(r, r);
  if (lit > 0) {
    const halo = g.createRadialGradient(0, 0, 0.5, 0, 0, 2.1);
    halo.addColorStop(0, `rgba(255,252,220,${0.95 * lit})`);
    halo.addColorStop(0.5, `rgba(255,244,170,${0.6 * lit})`);
    halo.addColorStop(1, 'rgba(255,244,170,0)');
    g.fillStyle = halo;
    g.fillRect(-2.1, -2.1, 4.2, 4.2);
  }
  g.lineWidth = 0.08;
  g.strokeStyle = '#5a0f0c';
  g.beginPath();
  g.ellipse(0, 0, 1, 0.82, 0, 0, Math.PI * 2);
  g.fillStyle = '#a5322b';
  g.fill();
  if (lit > 0) {
    const glow = g.createRadialGradient(0, 0.1, 0.05, 0, 0, 1);
    glow.addColorStop(0, '#fffbd0');
    glow.addColorStop(0.45, '#ffb03a');
    glow.addColorStop(1, '#ec3b2c');
    g.globalAlpha *= lit;
    g.fillStyle = glow;
    g.fill();
    g.globalAlpha /= lit;
  }
  g.stroke();
  g.lineWidth = 0.05;
  for (const k of [0.34, 0.72]) {
    g.beginPath();
    g.ellipse(0, 0, k, 0.82, 0, 0, Math.PI * 2);
    g.stroke();
  }
  g.fillStyle = '#f5b83d';
  for (const y of [-0.94, 0.72]) {
    g.beginPath();
    g.rect(-0.42, y, 0.84, 0.22);
    g.fill();
    g.stroke();
  }
  // tassel
  g.strokeStyle = '#d42d25';
  g.lineWidth = 0.09;
  for (const x of [-0.16, 0, 0.16]) {
    g.beginPath();
    g.moveTo(x * 0.4, 0.95);
    g.lineTo(x, 1.65);
    g.stroke();
  }
  g.restore();
}

/** A little brother of the bell around Mùi's neck. */
export function drawBell(g: Pen, r: number): void {
  g.save();
  g.scale(r, r);
  g.lineWidth = 0.1;
  g.strokeStyle = '#7a4308';
  const gold = g.createRadialGradient(-0.3, -0.35, 0.1, 0, 0, 1.05);
  gold.addColorStop(0, '#fff3b0');
  gold.addColorStop(0.45, '#ffc93a');
  gold.addColorStop(1, '#d98a16');
  g.fillStyle = gold;
  g.beginPath();
  g.arc(0, 0, 0.95, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.fillStyle = '#d42d25';
  g.beginPath();
  g.rect(-0.95, -0.16, 1.9, 0.24);
  g.fill();
  g.fillStyle = '#5a2c06';
  g.beginPath();
  g.arc(0, 0.38, 0.15, 0, Math.PI * 2);
  g.fill();
  g.fillRect(-0.05, 0.4, 0.1, 0.5);
  // bow
  g.strokeStyle = '#7e150f';
  g.fillStyle = '#ec3b2c';
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(0, -0.95);
    g.quadraticCurveTo(s * 0.5, -1.6, s * 0.75, -1.15);
    g.quadraticCurveTo(s * 0.6, -0.8, 0, -0.95);
    g.fill();
    g.stroke();
  }
  g.restore();
}

/** Swallow facing right. `flap` from -1 to 1 moves the wings; perched birds fold them (`flap` = null). */
export function drawSwallow(g: Pen, s: number, flap: number | null): void {
  g.save();
  g.scale(s, s);
  g.lineJoin = 'round';
  g.lineWidth = 0.07;
  g.strokeStyle = '#111a3a';
  g.fillStyle = '#28408a';
  // forked tail
  g.beginPath();
  g.moveTo(-0.5, 0.05);
  g.lineTo(-1.5, -0.12);
  g.lineTo(-0.95, 0.14);
  g.lineTo(-1.45, 0.4);
  g.lineTo(-0.45, 0.25);
  g.fill();
  g.stroke();
  g.beginPath();
  g.ellipse(0, 0.08, 0.68, 0.36, -0.12, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.fillStyle = '#fff3dc';
  g.beginPath();
  g.ellipse(0.06, 0.22, 0.46, 0.19, -0.1, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#28408a';
  g.beginPath();
  g.arc(0.6, -0.12, 0.31, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.fillStyle = '#ec5a3c';
  g.beginPath();
  g.arc(0.7, 0.0, 0.16, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#f5b83d';
  g.beginPath();
  g.moveTo(0.88, -0.16);
  g.lineTo(1.16, -0.06);
  g.lineTo(0.88, 0);
  g.fill();
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.arc(0.66, -0.2, 0.09, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#111a3a';
  g.beginPath();
  g.arc(0.68, -0.2, 0.05, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#1d3070';
  g.beginPath();
  if (flap === null) {
    g.moveTo(0.3, -0.1);
    g.quadraticCurveTo(-0.3, -0.3, -1.05, 0.12);
    g.quadraticCurveTo(-0.2, 0.32, 0.3, -0.1);
  } else {
    g.moveTo(0.3, -0.08);
    g.quadraticCurveTo(0.1, -0.9 * flap, -0.7, -1.35 * flap);
    g.quadraticCurveTo(-0.35, -0.4 * flap, -0.25, 0.05);
    g.closePath();
  }
  g.fill();
  g.stroke();
  g.restore();
}

/** What gives the hidden swallow away: two tail feathers behind the foot of the branch. */
export function drawTail(g: Pen, s: number): void {
  g.save();
  g.scale(s, s);
  g.lineWidth = 0.08;
  g.strokeStyle = '#111a3a';
  g.fillStyle = '#28408a';
  g.beginPath();
  g.moveTo(-0.2, 0.3);
  g.lineTo(0.0, -1.0);
  g.lineTo(0.18, -0.35);
  g.lineTo(0.62, -0.85);
  g.lineTo(0.3, 0.3);
  g.closePath();
  g.fill();
  g.stroke();
  g.restore();
}

/** A tapping hand, fingertip at the origin and wrist below it (about 1.5 × `s` long). Turn the pen to point elsewhere. */
export function drawHand(g: Pen, s: number): void {
  g.save();
  g.scale(s, s);
  g.lineJoin = g.lineCap = 'round';
  g.beginPath();
  g.moveTo(-0.16, 0.16);
  g.arc(0, 0.16, 0.16, Math.PI, 0);
  g.lineTo(0.16, 0.62);
  g.bezierCurveTo(0.2, 0.48, 0.42, 0.5, 0.43, 0.68);
  g.bezierCurveTo(0.48, 0.55, 0.67, 0.58, 0.68, 0.76);
  g.bezierCurveTo(0.74, 0.65, 0.9, 0.7, 0.9, 0.86);
  g.lineTo(0.88, 1.1);
  g.bezierCurveTo(0.86, 1.36, 0.7, 1.52, 0.46, 1.52);
  g.lineTo(0.16, 1.52);
  g.bezierCurveTo(-0.08, 1.52, -0.2, 1.38, -0.32, 1.2);
  g.lineTo(-0.56, 0.88);
  g.bezierCurveTo(-0.64, 0.74, -0.48, 0.62, -0.36, 0.72);
  g.lineTo(-0.16, 0.92);
  g.closePath();
  // cream, ink, white: readable on the sky, on wood and on gold alike
  g.strokeStyle = '#fffbe6';
  g.lineWidth = 0.34;
  g.stroke();
  g.strokeStyle = '#241a3d';
  g.lineWidth = 0.17;
  g.stroke();
  g.fillStyle = '#ffffff';
  g.fill();
  g.lineWidth = 0.08;
  for (const [x, y] of [[0.43, 0.72], [0.68, 0.8]] as const) {
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x, y + 0.2);
    g.stroke();
  }
  g.restore();
}

export function drawNote(g: Pen, s: number, color: string): void {
  g.save();
  g.scale(s, s);
  g.fillStyle = g.strokeStyle = color;
  g.lineWidth = 0.18;
  g.beginPath();
  g.ellipse(-0.2, 0.6, 0.38, 0.28, -0.4, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.moveTo(0.12, 0.5);
  g.lineTo(0.12, -0.8);
  g.quadraticCurveTo(0.6, -0.5, 0.55, 0);
  g.stroke();
  g.restore();
}
