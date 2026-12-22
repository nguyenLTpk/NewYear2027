import { FONT } from '../core/font';
import { STYLES, type WrittenWord } from '../data/words';
import { Sheet } from './brush';
import { graphemes, type Gift } from './gift';

const W = 1080;
const H = 1350;

function wrap(g: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  const words = text.split(' ').flatMap((w) => {
    // a word wider than the card is broken wherever it has to be
    if (g.measureText(w).width <= width) return [w];
    const parts: string[] = [];
    let part = '';
    for (const c of graphemes(w)) {
      if (part && g.measureText(part + c).width > width) {
        parts.push(part);
        part = c;
      } else part += c;
    }
    return [...parts, part];
  });
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (line && g.measureText(t).width > width) {
      lines.push(line);
      line = w;
    } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

/** Biggest type size whose wrapped text fits the box. */
function fit(g: CanvasRenderingContext2D, text: string, weight: number, w: number, h: number, max: number, min: number): { size: number; lines: string[] } {
  for (let size = max; ; size -= 2) {
    g.font = `${weight} ${size}px ${FONT}`;
    const lines = wrap(g, text, w);
    const widest = Math.max(...lines.map((l) => g.measureText(l).width));
    if ((lines.length * size * 1.28 <= h && widest <= w) || size <= min) return { size, lines };
  }
}

/** 1080 × 1350 keepsake: the frozen hit, what was left behind, and the wish. */
export function drawCard(photo: HTMLCanvasElement, gift: Gift): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.imageSmoothingQuality = 'high';
  g.drawImage(photo, 0, -40, W, H);

  const paper = '#fff3d6';
  const ink = '#241a3d';
  const red = '#d42d25';
  const top = 990;
  g.fillStyle = paper;
  g.beginPath();
  g.moveTo(0, H);
  g.lineTo(0, top);
  // torn calendar edge
  for (let x = 0; x <= W; x += 27) g.lineTo(x, top + (Math.round(x / 27) % 2 ? 11 : -5) + Math.sin(x * 0.7) * 5);
  g.lineTo(W, H);
  g.fill();

  g.textBaseline = 'alphabetic';
  g.fillStyle = red;
  const head = fit(g, `Đã húc bay: ${gift.leave}`, 900, W - 128, 66, 48, 26);
  g.font = `900 ${head.size}px ${FONT}`;
  g.fillText(head.lines.join(' '), 64, top + 78, W - 128);
  g.fillStyle = ink;
  const body = fit(g, gift.wish, 700, W - 128, 172, 46, 26);
  g.font = `700 ${body.size}px ${FONT}`;
  body.lines.forEach((l, i) => g.fillText(l, 64, top + 92 + body.size + i * body.size * 1.28));
  g.font = `600 26px ${FONT}`;
  const names = [gift.to && `Gửi ${gift.to}`, gift.from && `từ ${gift.from}`].filter(Boolean).join(' ');
  g.fillText(names || 'Mùi chúc bạn', 64, H - 38, 620);
  g.fillStyle = red;
  g.textAlign = 'right';
  g.fillText('Mùi Húc Bay 2027', W - 64, H - 38);
  return c;
}

/** 1080 × 1350 picture of a word, ready to print or send. */
export function drawWord(w: WrittenWord): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  new Sheet(c, w).draw(1);
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#ffedbd';
  const m = fit(g, w.word.meaning, 700, W * 0.78, 120, 44, 30);
  g.font = `700 ${m.size}px ${FONT}`;
  m.lines.forEach((l, i) => g.fillText(l, W / 2, H * 0.74 + i * m.size * 1.3));
  g.textAlign = 'left';
  g.font = `600 27px ${FONT}`;
  g.fillStyle = '#ffdf8e';
  g.fillText(`Mùi viết, ${STYLES[w.style].name}`, W * 0.1, H - W * 0.17);
  return c;
}

/** 1080 × 1350 picture of a reply: the new word and the one it answers, each with its giver. */
export function drawPair(gift: Gift, word: WrittenWord, pair: WrittenWord): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.fillStyle = '#fff3d6';
  g.fillRect(0, 0, W, H);
  g.textBaseline = 'alphabetic';
  const [pw, ph] = [610, 635];
  const put = (w: WrittenWord, who: string, x: number, y: number, tx: number) => {
    const p = document.createElement('canvas');
    p.width = pw;
    p.height = ph;
    new Sheet(p, w).draw(1);
    g.drawImage(p, x, y);
    g.fillStyle = '#d42d25';
    g.font = `900 52px ${FONT}`;
    g.fillText(`Chữ ${w.word.word}`, tx, y + ph / 2 - 10, 340);
    g.fillStyle = '#241a3d';
    const m = fit(g, `của ${who}`, 700, 340, 160, 36, 22);
    g.font = `700 ${m.size}px ${FONT}`;
    m.lines.forEach((l, i) => g.fillText(l, tx, y + ph / 2 + 44 + i * m.size * 1.28));
  };
  put(word, gift.from || 'người gửi', 40, 30, 690);
  put(pair, gift.to || 'người nhận', W - 40 - pw, H - 30 - ph, 50);
  return c;
}

export function toPng(c: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((res) => c.toBlob(res, 'image/png'));
}

export function download(blob: Blob, name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 20_000);
}
