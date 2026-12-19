/**
 * Real-time Giao Thừa clock for Tết Đinh Mùi: 00:00 on 6 Feb 2027, Vietnam time (UTC+7).
 * `?giaothua=SECONDS` shifts the clock so the moment arrives SECONDS after load (demo / QA).
 */

export const GIAO_THUA_MS = Date.UTC(2027, 1, 5, 17, 0, 0);
const DAY = 86_400_000;

let offset = 0;
try {
  const raw = new URLSearchParams(window.location.search).get('giaothua');
  const s = raw === null ? NaN : Number(raw);
  if (Number.isFinite(s) && s >= 0 && s < 86_400 * 400) offset = GIAO_THUA_MS - (Date.now() + s * 1000);
} catch {
  /* no URL access */
}

export function nowMs(): number {
  return Date.now() + offset;
}

export type TetPhase = 'before' | 'tet' | 'spring';

export interface TetClock {
  phase: TetPhase;
  /** Milliseconds until Giao Thừa (negative once it has passed). */
  remaining: number;
  /** 1..3 during the first three days of Tết, else 0. */
  mung: number;
}

export function tetClock(now = nowMs()): TetClock {
  const remaining = GIAO_THUA_MS - now;
  if (remaining > 0) return { phase: 'before', remaining, mung: 0 };
  const day = Math.floor(-remaining / DAY) + 1;
  if (day <= 3) return { phase: 'tet', remaining, mung: day };
  return { phase: 'spring', remaining, mung: 0 };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "48 ngày 10:22:31" or "10:22:31" in the last day. */
export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(total / 86_400);
  const h = Math.floor((total % 86_400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const clock = `${pad(h)}:${pad(m)}:${pad(s)}`;
  return d > 0 ? `${d} ngày ${clock}` : clock;
}

/** Compact form for the top-bar chip: "48 ngày 10:22" / "10:22:31". */
export function formatCompact(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(total / 86_400);
  const h = Math.floor((total % 86_400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return d > 0 ? `${d} ngày ${pad(h)}:${pad(m)}` : `${pad(h)}:${pad(m)}:${pad(s)}`;
}

/** One line for the intro screen. */
export function tetLine(c: TetClock): string {
  if (c.phase === 'before') return `Còn ${formatRemaining(c.remaining)} đến Giao Thừa Đinh Mùi`;
  if (c.phase === 'tet') return `Mùng ${c.mung} Tết Đinh Mùi — Chúc Mừng Năm Mới!`;
  return 'Xuân Đinh Mùi 2027 — vạn sự hanh thông';
}
