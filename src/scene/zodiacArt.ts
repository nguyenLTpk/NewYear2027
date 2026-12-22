import { ZODIAC_NAMES, type ZodiacId } from '../data/zodiacs';

/**
 * Đông Hồ-style zodiac emblems drawn with Path2D / Bézier curves: a cobalt silhouette with an
 * automatic gold contour and gold detail lines, on an ivory face inside a bevelled lacquer frame
 * with a relationship-coloured rim and a red name ribbon. Used by the HUD (12 Con Giáp cards,
 * encounters) and the PNG cards (Thiệp 12 Con Giáp); the 3D companions are sculpted in zodiacModels.ts.
 */

type Ctx = CanvasRenderingContext2D;

const INK = '#173f7a';
const GOLD = '#f6c85f';
const BODY_FONT = '"Be Vietnam Pro", system-ui, sans-serif';

/* ── tiny drawing vocabulary (100 × 100 design box, y down, animals face right) ── */

function ell(c: Ctx, x: number, y: number, rx: number, ry: number, rot = 0): void {
  c.beginPath();
  c.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  c.fill();
}

function poly(c: Ctx, pts: number[]): void {
  c.beginPath();
  c.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
  c.closePath();
  c.fill();
}

function line(c: Ctx, w: number, pts: number[]): void {
  c.lineWidth = w;
  c.beginPath();
  c.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
  c.stroke();
}

/** Cubic Bézier stroke: x0 y0, c1x c1y, c2x c2y, x1 y1 [, more triples…]. */
function curve(c: Ctx, w: number, pts: number[]): void {
  c.lineWidth = w;
  c.beginPath();
  c.moveTo(pts[0], pts[1]);
  for (let i = 2; i + 5 < pts.length; i += 6) c.bezierCurveTo(pts[i], pts[i + 1], pts[i + 2], pts[i + 3], pts[i + 4], pts[i + 5]);
  c.stroke();
}

const legs = (c: Ctx, w: number, ...xy: number[][]) => xy.forEach((p) => line(c, w, p));

/** Silhouettes (filled with the current fill/stroke colour). */
const SILHOUETTE: Record<ZodiacId, (c: Ctx) => void> = {
  ty: (c) => {
    ell(c, 48, 62, 24, 14, -0.08);
    ell(c, 74, 53, 12, 10, -0.35);
    poly(c, [82, 47, 97, 55, 82, 60]);
    ell(c, 69, 40, 8, 8);
    legs(c, 4.5, [38, 72, 36, 82], [58, 72, 60, 82]);
    curve(c, 3.2, [25, 64, 8, 72, 4, 46, 20, 38]);
  },
  suu: (c) => {
    ell(c, 45, 60, 29, 15);
    ell(c, 77, 54, 11, 12, 0.2);
    curve(c, 6, [72, 46, 60, 40, 52, 26, 62, 20]);
    curve(c, 6, [84, 45, 96, 40, 100, 26, 90, 19]);
    legs(c, 6.5, [26, 68, 25, 86], [37, 71, 37, 86], [54, 71, 55, 86], [64, 69, 66, 86]);
    line(c, 2.5, [16, 56, 11, 74]);
  },
  dan: (c) => {
    ell(c, 45, 58, 28, 12.5);
    ell(c, 77, 50, 13, 12);
    poly(c, [67, 42, 70, 32, 75, 40]);
    poly(c, [79, 39, 85, 31, 87, 41]);
    legs(c, 6, [26, 64, 24, 84], [36, 66, 37, 84], [56, 66, 57, 84], [66, 64, 69, 84]);
    curve(c, 4.5, [18, 54, 5, 50, 6, 30, 18, 27]);
  },
  mao: (c) => {
    ell(c, 48, 66, 17, 21);
    ell(c, 52, 37, 13, 12);
    poly(c, [40, 33, 41, 18, 50, 28]);
    poly(c, [55, 28, 63, 18, 64, 33]);
    curve(c, 4.5, [62, 82, 84, 86, 90, 66, 77, 58]);
    legs(c, 5, [42, 78, 42, 88], [54, 78, 54, 88]);
  },
  thin: (c) => {
    curve(c, 12, [8, 80, 20, 50, 42, 94, 58, 62, 66, 46, 74, 46, 80, 40]);
    ell(c, 84, 33, 12, 8.5, -0.35);
    ell(c, 94, 35, 5.5, 4.2, -0.15);
    line(c, 3.5, [80, 25, 72, 11]);
    line(c, 3.5, [88, 24, 90, 10]);
    // dorsal fins along the back of the S-curve
    poly(c, [14, 64, 17, 52, 23, 61]);
    poly(c, [44, 76, 50, 66, 53, 76]);
    poly(c, [57, 60, 63, 50, 66, 58]);
    poly(c, [67, 47, 73, 38, 75, 46]);
    legs(c, 4, [28, 66, 22, 76, 28, 80], [58, 70, 54, 80, 60, 83]);
  },
  ti: (c) => {
    curve(c, 10, [18, 78, 64, 92, 92, 64, 54, 60, 22, 56, 28, 34, 58, 34]);
    ell(c, 66, 33, 10, 7, -0.1);
  },
  ngo: (c) => {
    ell(c, 44, 60, 25, 12.5, -0.05);
    poly(c, [58, 54, 66, 30, 78, 31, 70, 58]);
    ell(c, 80, 32, 9, 6, 0.55);
    ell(c, 86, 38, 5, 4.5, 0.5);
    poly(c, [73, 25, 76, 15, 79, 25]);
    legs(c, 5, [62, 66, 70, 74, 65, 84], [56, 68, 56, 86], [28, 66, 25, 86], [37, 68, 39, 86]);
    curve(c, 6, [20, 54, 7, 58, 9, 76, 15, 82]);
  },
  mui: (c) => {
    ell(c, 45, 60, 24, 13);
    ell(c, 75, 47, 9, 10, 0.25);
    curve(c, 4.5, [72, 39, 68, 22, 54, 24, 60, 35]);
    poly(c, [78, 55, 81, 66, 74, 58]);
    legs(c, 5, [28, 68, 27, 86], [37, 70, 38, 86], [54, 70, 55, 86], [62, 68, 64, 86]);
    line(c, 3, [21, 55, 16, 50]);
  },
  than: (c) => {
    ell(c, 50, 64, 15, 18);
    ell(c, 52, 36, 12, 11);
    ell(c, 39, 36, 4.5, 5.5);
    ell(c, 65, 36, 4.5, 5.5);
    curve(c, 5, [41, 54, 30, 62, 32, 72, 41, 76]);
    curve(c, 5, [60, 54, 70, 58, 74, 64, 72, 70]);
    legs(c, 6, [43, 78, 38, 88], [57, 78, 62, 88]);
    curve(c, 3.5, [62, 76, 88, 80, 94, 54, 80, 46]);
  },
  dau: (c) => {
    ell(c, 52, 58, 20, 15);
    ell(c, 67, 40, 8, 9);
    ell(c, 64, 30, 4, 4);
    ell(c, 69, 29, 4, 4);
    ell(c, 73, 32, 3.5, 3.5);
    poly(c, [74, 39, 82, 42, 74, 45]);
    ell(c, 72, 49, 2.6, 4);
    curve(c, 6, [34, 54, 20, 40, 18, 20, 32, 16]);
    curve(c, 5, [35, 58, 15, 50, 11, 34, 17, 26]);
    curve(c, 4, [35, 62, 17, 62, 11, 52, 13, 44]);
    legs(c, 3, [47, 72, 47, 86, 42, 88], [56, 72, 58, 86, 63, 88]);
  },
  tuat: (c) => {
    ell(c, 45, 58, 24, 12);
    ell(c, 75, 46, 11, 10);
    ell(c, 86, 50, 7, 5);
    ell(c, 70, 46, 4.5, 9, 0.35);
    legs(c, 6, [27, 64, 26, 84], [36, 66, 37, 84], [54, 66, 55, 84], [62, 64, 64, 84]);
    curve(c, 5, [21, 52, 9, 40, 19, 28, 27, 38]);
  },
  hoi: (c) => {
    ell(c, 47, 60, 28, 19);
    ell(c, 72, 56, 13, 13);
    ell(c, 86, 58, 6, 7);
    poly(c, [66, 44, 70, 32, 77, 43]);
    legs(c, 7, [32, 74, 32, 85], [42, 76, 42, 85], [56, 76, 56, 85], [64, 74, 65, 85]);
    curve(c, 2.8, [19, 56, 12, 52, 12, 62, 18, 60]);
  },
};

/** Gold line details drawn on top of the silhouette (eyes, stripes, manes, Đông Hồ swirls). */
const DETAIL: Partial<Record<ZodiacId, (c: Ctx) => void>> = {
  ty: (c) => {
    ell(c, 79, 51, 1.8, 1.8);
    curve(c, 1.2, [64, 38, 66, 35, 71, 35, 73, 39]);
  },
  suu: (c) => {
    ell(c, 79, 51, 1.8, 1.8);
    c.beginPath();
    c.arc(83, 61, 3.2, 0, Math.PI * 2);
    c.stroke();
    curve(c, 1.2, [28, 54, 38, 48, 52, 48, 62, 54]);
  },
  dan: (c) => {
    ell(c, 81, 48, 1.8, 1.8);
    for (const x of [30, 38, 46, 54, 62]) line(c, 2.2, [x, 47, x + 3, 55]);
    line(c, 1.4, [72, 44, 75, 47]);
    line(c, 1.4, [72, 54, 78, 55]);
  },
  mao: (c) => {
    ell(c, 47, 36, 1.7, 2.2);
    ell(c, 57, 36, 1.7, 2.2);
    line(c, 1, [58, 41, 72, 38]);
    line(c, 1, [58, 43, 72, 44]);
    line(c, 1, [46, 41, 32, 38]);
    line(c, 1, [46, 43, 32, 44]);
    ell(c, 52, 51, 2.4, 2.4);
  },
  thin: (c) => {
    ell(c, 89, 31, 1.6, 1.6);
    curve(c, 1.2, [93, 36, 100, 40, 98, 46, 94, 46]);
    for (let i = 0; i < 6; i++) line(c, 1.5, [22 + i * 9, 56 + (i % 2) * 6, 25 + i * 9, 50 + (i % 2) * 6]);
    curve(c, 1.4, [12, 90, 24, 84, 34, 92, 46, 86]);
  },
  ti: (c) => {
    ell(c, 69, 31, 1.6, 1.6);
    line(c, 1.2, [76, 33, 82, 31, 86, 28]);
    line(c, 1.2, [82, 31, 86, 34]);
    for (let i = 0; i < 6; i++) ell(c, 30 + i * 9, 74 + Math.sin(i) * 4, 1.4, 1.4);
  },
  ngo: (c) => {
    ell(c, 81, 30, 1.5, 1.5);
    for (let i = 0; i < 5; i++) curve(c, 1.6, [64 + i * 2.2, 33 + i * 4.5, 60 + i * 2.2, 35 + i * 4.5, 58 + i * 2.2, 38 + i * 4.5, 56 + i * 2.2, 41 + i * 4.5]);
  },
  mui: (c) => {
    ell(c, 77, 45, 1.6, 1.6);
    curve(c, 1.2, [32, 56, 40, 52, 50, 52, 58, 56]);
  },
  than: (c) => {
    ell(c, 48, 36, 1.6, 1.6);
    ell(c, 56, 36, 1.6, 1.6);
    c.beginPath();
    c.ellipse(52, 39, 7, 6, 0, 0, Math.PI * 2);
    c.stroke();
    ell(c, 74, 68, 4, 4);
  },
  dau: (c) => {
    ell(c, 69, 38, 1.6, 1.6);
    curve(c, 1.5, [44, 54, 50, 62, 58, 64, 66, 58]);
  },
  tuat: (c) => {
    ell(c, 78, 43, 1.7, 1.7);
    ell(c, 92, 49, 1.6, 1.6);
    line(c, 2, [66, 54, 70, 60]);
  },
  hoi: (c) => {
    ell(c, 75, 52, 1.6, 1.6);
    ell(c, 85, 57, 1.1, 1.6);
    ell(c, 88, 57, 1.1, 1.6);
    // Đông Hồ lợn ỉn swirls on the flank
    for (const [x, y] of [[40, 58], [54, 64]]) {
      c.beginPath();
      for (let a = 0; a < Math.PI * 3.2; a += 0.2) {
        const r = 1 + a * 1.15;
        const px = x + Math.cos(a) * r;
        const py = y + Math.sin(a) * r;
        if (a === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      }
      c.stroke();
    }
  },
};

/** Draws the animal (silhouette + automatic gold contour + gold details) centred in a square box. */
export function drawAnimal(ctx: Ctx, id: ZodiacId, x: number, y: number, size: number, locked = false): void {
  const S = Math.max(8, Math.round(size));
  const sil = document.createElement('canvas');
  sil.width = sil.height = S;
  const sc = sil.getContext('2d');
  if (!sc) return;
  sc.scale(S / 100, S / 100);
  sc.fillStyle = sc.strokeStyle = locked ? '#2a2f3d' : INK;
  sc.lineCap = sc.lineJoin = 'round';
  SILHOUETTE[id](sc);
  if (!locked) {
    // gold contour: draw a gold-tinted copy at 8 offsets underneath the ink silhouette
    const gold = document.createElement('canvas');
    gold.width = gold.height = S;
    const gc = gold.getContext('2d');
    if (gc) {
      gc.drawImage(sil, 0, 0);
      gc.globalCompositeOperation = 'source-in';
      gc.fillStyle = GOLD;
      gc.fillRect(0, 0, S, S);
      const o = Math.max(1, S * 0.018);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ctx.drawImage(gold, x + Math.cos(a) * o, y + Math.sin(a) * o);
      }
    }
  }
  ctx.drawImage(sil, x, y);
  const detail = DETAIL[id];
  if (detail && !locked) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(S / 100, S / 100);
    ctx.fillStyle = ctx.strokeStyle = GOLD;
    ctx.lineCap = ctx.lineJoin = 'round';
    detail(ctx);
    ctx.restore();
  }
}

export interface EmblemStyle {
  rim: string;
  rim2?: string;
  locked?: boolean;
}

/** A full medallion face (frame, rim glow, ivory face, animal, name ribbon) in a size×size square. */
export function drawEmblem(ctx: Ctx, id: ZodiacId, ox: number, oy: number, size: number, style: EmblemStyle): void {
  const c = size / 2;
  const R = size * 0.47;
  const cx = ox + c;
  const cy = oy + c;
  ctx.save();
  // soft relationship glow behind the frame
  const glow = ctx.createRadialGradient(cx, cy, R * 0.8, cx, cy, R * 1.06);
  glow.addColorStop(0, `${style.rim}00`);
  glow.addColorStop(0.6, style.locked ? '#00000000' : `${style.rim}aa`);
  glow.addColorStop(1, `${style.rim}00`);
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 1.06, 0, Math.PI * 2);
  ctx.fill();
  // lacquer ring
  const lac = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.3, R * 0.2, cx, cy, R);
  lac.addColorStop(0, style.locked ? '#2b2b34' : '#a3161d');
  lac.addColorStop(1, style.locked ? '#15151c' : '#4a080c');
  ctx.fillStyle = lac;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fill();
  // gold bevel + relationship rim band
  ctx.lineWidth = R * 0.06;
  const bevel = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
  bevel.addColorStop(0, '#fff0b8');
  bevel.addColorStop(0.5, '#c9952f');
  bevel.addColorStop(1, '#ffe08a');
  ctx.strokeStyle = style.locked ? '#5a5a66' : bevel;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.965, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = R * 0.05;
  ctx.strokeStyle = style.locked ? '#3a3f4c' : style.rim;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.885, 0, Math.PI * 2);
  ctx.stroke();
  // tiny gold studs on the ring (Đông Hồ frame rhythm)
  ctx.fillStyle = style.locked ? '#4a4a55' : GOLD;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * R * 0.885, cy + Math.sin(a) * R * 0.885, R * 0.022, 0, Math.PI * 2);
    ctx.fill();
  }
  // ivory (or night-cobalt when locked) face
  const face = ctx.createRadialGradient(cx, cy - R * 0.25, R * 0.1, cx, cy, R * 0.82);
  face.addColorStop(0, style.locked ? '#232a3c' : '#fffaf0');
  face.addColorStop(1, style.locked ? '#141a29' : '#ecdcb6');
  ctx.fillStyle = face;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.81, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = R * 0.018;
  ctx.strokeStyle = style.locked ? '#384055' : 'rgba(201, 149, 47, 0.8)';
  ctx.stroke();
  // the animal
  const a = R * 1.28;
  drawAnimal(ctx, id, cx - a / 2, cy - a * 0.6, a, style.locked);
  // name ribbon
  const bw = R * 0.98;
  const bh = R * 0.3;
  const by = cy + R * 0.44;
  ctx.fillStyle = style.locked ? '#2a2e3a' : '#c8282b';
  ctx.beginPath();
  ctx.moveTo(cx - bw / 2 - bh * 0.3, by);
  ctx.lineTo(cx + bw / 2 + bh * 0.3, by);
  ctx.lineTo(cx + bw / 2, by + bh / 2);
  ctx.lineTo(cx + bw / 2 + bh * 0.3, by + bh);
  ctx.lineTo(cx - bw / 2 - bh * 0.3, by + bh);
  ctx.lineTo(cx - bw / 2, by + bh / 2);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = R * 0.02;
  ctx.strokeStyle = style.locked ? '#4a4a55' : GOLD;
  ctx.stroke();
  ctx.fillStyle = style.locked ? '#8a8fa0' : '#fff3d0';
  ctx.font = `800 ${Math.round(bh * 0.72)}px ${BODY_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(style.locked ? '？' : ZODIAC_NAMES[id], cx, by + bh * 0.54);
  ctx.restore();
}
