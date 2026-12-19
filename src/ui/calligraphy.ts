import { mulberry32 } from '../core/math';

/**
 * "Xin Chữ đầu năm": procedural Quốc ngữ calligraphy on red giấy điều.
 * Paper fibres, gold flecks, ink bleed, dry-brush bristle gaps, a left-to-right brush
 * reveal and a seal are all drawn on a 2D canvas (no fonts beyond the two allowed families).
 */

export interface ChuWord {
  id: string;
  word: string;
  meaning: string;
}

export const CHU: readonly ChuWord[] = [
  { id: 'phuc', word: 'Phúc', meaning: 'Phúc lành đầy nhà, may mắn theo suốt năm.' },
  { id: 'loc', word: 'Lộc', meaning: 'Tài lộc dồi dào, làm ăn phát đạt.' },
  { id: 'tho', word: 'Thọ', meaning: 'Sống lâu, mạnh khỏe, an vui bên con cháu.' },
  { id: 'an', word: 'An', meaning: 'Bình an trong lòng, êm ấm trong nhà.' },
  { id: 'tam', word: 'Tâm', meaning: 'Giữ tâm sáng, lòng thiện lành.' },
  { id: 'nhan', word: 'Nhẫn', meaning: 'Kiên nhẫn để vượt qua mọi thử thách.' },
  { id: 'hieu', word: 'Hiếu', meaning: 'Hiếu thảo với ông bà, cha mẹ.' },
  { id: 'dat', word: 'Đạt', meaning: 'Học đâu đạt đó, làm gì cũng thành.' },
];

export function getChu(id: string | null | undefined): ChuWord | undefined {
  return id ? CHU.find((c) => c.id === id) : undefined;
}

const INK = '#140d0d';
const BRUSH_FONT = '"Playfair Display", "Times New Roman", serif';
const BODY_FONT = '"Be Vietnam Pro", system-ui, sans-serif';

function seedOf(id: string): number {
  let h = 2027;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

function drawPaper(ctx: CanvasRenderingContext2D, w: number, h: number, rand: () => number): void {
  const g = ctx.createLinearGradient(0, 0, w * 0.3, h);
  g.addColorStop(0, '#d0282d');
  g.addColorStop(0.6, '#b81d23');
  g.addColorStop(1, '#9c1419');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // paper fibres
  const fibres = Math.round((w * h) / 900);
  ctx.lineWidth = Math.max(0.6, w / 900);
  for (let i = 0; i < fibres; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const len = (4 + rand() * 18) * (w / 600);
    const a = rand() * Math.PI;
    ctx.strokeStyle = rand() < 0.5 ? `rgba(255, 210, 190, ${0.04 + rand() * 0.06})` : `rgba(80, 0, 6, ${0.05 + rand() * 0.07})`;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  // gold flecks
  const flecks = Math.round((w * h) / 3800);
  for (let i = 0; i < flecks; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = (0.6 + rand() * 2.2) * (w / 600);
    ctx.fillStyle = `rgba(246, 200, 95, ${0.35 + rand() * 0.55})`;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.4 + rand() * 0.6), rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  // vignette + gold border
  const v = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(40,0,4,0.35)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(246, 200, 95, 0.75)';
  ctx.lineWidth = Math.max(1.5, w / 260);
  const m = w * 0.045;
  ctx.strokeRect(m, m, w - m * 2, h - m * 2);
}

/** Renders the inked word (bleed + bristle texture) into its own canvas. */
function inkLayer(word: string, w: number, h: number, rand: () => number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  const text = word.normalize('NFC');
  let size = h * 0.5;
  ctx.font = `italic 800 ${size}px ${BRUSH_FONT}`;
  const mw = ctx.measureText(text).width;
  if (mw > w * 0.74) size = (size * w * 0.74) / mw;
  ctx.font = `italic 800 ${size}px ${BRUSH_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const cx = w / 2;
  const cy = h * 0.46;
  // ink bleed into the paper
  ctx.fillStyle = INK;
  ctx.shadowColor = 'rgba(20, 13, 13, 0.6)';
  ctx.shadowBlur = size * 0.035;
  ctx.fillText(text, cx, cy);
  ctx.shadowBlur = 0;
  // heavier second pass, slightly offset: uneven brush pressure
  ctx.globalAlpha = 0.9;
  ctx.fillText(text, cx + size * 0.008, cy - size * 0.006);
  ctx.globalAlpha = 1;
  // dry-brush bristle gaps along the stroke direction
  ctx.globalCompositeOperation = 'destination-out';
  const streaks = Math.round(size * 0.9);
  for (let i = 0; i < streaks; i++) {
    const y = cy - size * 0.55 + rand() * size * 1.1;
    const x = cx - w * 0.4 + rand() * w * 0.8;
    const len = size * (0.12 + rand() * 0.35);
    ctx.strokeStyle = `rgba(0,0,0,${0.12 + rand() * 0.3})`;
    ctx.lineWidth = 0.6 + rand() * size * 0.006;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len, y - len * 0.32);
    ctx.stroke();
  }
  // lighter ink sheen
  ctx.globalCompositeOperation = 'source-atop';
  const sheen = ctx.createLinearGradient(0, cy - size * 0.5, 0, cy + size * 0.5);
  sheen.addColorStop(0, 'rgba(70, 45, 40, 0.35)');
  sheen.addColorStop(0.5, 'rgba(0,0,0,0)');
  sheen.addColorStop(1, 'rgba(50, 30, 28, 0.25)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';
  // a few ink droplets flicked by the brush
  for (let i = 0; i < 5; i++) {
    const a = rand() * Math.PI * 2;
    const d = size * (0.55 + rand() * 0.3);
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * d * 1.2, cy + Math.sin(a) * d * 0.6, size * (0.006 + rand() * 0.01), 0, Math.PI * 2);
    ctx.fill();
  }
  return c;
}

function drawSeal(ctx: CanvasRenderingContext2D, w: number, h: number, alpha: number): void {
  if (alpha <= 0) return;
  const s = w * 0.15;
  const x = w * 0.8 - s / 2;
  const y = h * 0.8 - s / 2;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x + s / 2, y + s / 2);
  ctx.rotate(-0.05);
  ctx.fillStyle = '#6e0a10';
  ctx.fillRect(-s / 2, -s / 2, s, s);
  ctx.strokeStyle = '#f3e6cf';
  ctx.lineWidth = s * 0.05;
  ctx.strokeRect(-s / 2 + s * 0.08, -s / 2 + s * 0.08, s * 0.84, s * 0.84);
  ctx.fillStyle = '#f3e6cf';
  ctx.font = `700 ${s * 0.27}px ${BODY_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Đinh', 0, -s * 0.15);
  ctx.fillText('Mùi', 0, s * 0.17);
  ctx.restore();
}

function drawSideLine(ctx: CanvasRenderingContext2D, w: number, h: number, alpha: number): void {
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha * 0.85;
  ctx.fillStyle = INK;
  ctx.font = `italic 600 ${w * 0.05}px ${BRUSH_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ['Xuân', 'Đinh', 'Mùi'].forEach((t, i) => ctx.fillText(t, w * 0.15, h * 0.16 + i * w * 0.075));
  ctx.restore();
}

export interface CalligraphyOptions {
  progress: number;
  /** Print the meaning under the word (downloads). */
  caption?: boolean;
}

const inkCache = new Map<string, HTMLCanvasElement>();

/** Draws the full scroll at the given brush progress (0..1). */
export function drawCalligraphy(canvas: HTMLCanvasElement, word: ChuWord, opts: CalligraphyOptions): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const seed = seedOf(word.id);
  drawPaper(ctx, w, h, mulberry32(seed));
  const key = `${word.id}:${w}x${h}`;
  let ink = inkCache.get(key);
  if (!ink) {
    ink = inkLayer(word.word, w, h, mulberry32(seed + 1));
    inkCache.set(key, ink);
  }
  const p = Math.min(Math.max(opts.progress, 0), 1);
  if (p >= 1) {
    ctx.drawImage(ink, 0, 0);
  } else if (p > 0) {
    // brush reveal: a slanted, wobbling edge sweeping left → right
    const rand = mulberry32(seed + 2);
    const wob = Array.from({ length: 9 }, () => rand() - 0.5);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    const front = -0.25 * w + p * w * 1.5;
    for (let i = 0; i <= 24; i++) {
      const y = (i / 24) * h;
      const k = (i / 24) * 8;
      const n = wob[Math.floor(k)] * (1 - (k % 1)) + wob[Math.min(8, Math.floor(k) + 1)] * (k % 1);
      ctx.lineTo(front - (y / h) * w * 0.25 + n * w * 0.06, y);
    }
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(ink, 0, 0);
    ctx.restore();
  }
  drawSideLine(ctx, w, h, Math.min(1, Math.max(0, (p - 0.75) / 0.2)));
  drawSeal(ctx, w, h, Math.min(1, Math.max(0, (p - 0.9) / 0.1)));
  if (opts.caption && p >= 1) {
    ctx.fillStyle = 'rgba(255, 240, 210, 0.92)';
    ctx.font = `italic 500 ${w * 0.038}px ${BRUSH_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(word.meaning, w / 2, h * 0.9);
  }
}

/** Animates the brush stroke on `canvas`; returns a cancel function. */
export function animateCalligraphy(canvas: HTMLCanvasElement, word: ChuWord, duration = 1.6, onDone?: () => void): () => void {
  let raf = 0;
  const t0 = performance.now();
  const tick = (now: number) => {
    const p = (now - t0) / (duration * 1000);
    // ease-out: the brush slows as it lifts off
    drawCalligraphy(canvas, word, { progress: 1 - Math.pow(1 - Math.min(p, 1), 2.2) });
    if (p < 1) raf = requestAnimationFrame(tick);
    else onDone?.();
  };
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
}

export async function downloadCalligraphy(word: ChuWord): Promise<void> {
  const c = document.createElement('canvas');
  c.width = 900;
  c.height = 1200;
  drawCalligraphy(c, word, { progress: 1, caption: true });
  const blob = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Không tạo được ảnh');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `chu-${word.id}-dinh-mui-2027.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}
