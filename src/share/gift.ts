import { decodeWord, encodeWord, type WrittenWord } from '../data/words';

/** What a link carries: something to leave behind, and the wish it turns into. */
export interface Gift {
  from: string;
  to: string;
  leave: string;
  wish: string;
  /** A calligraphy word Mùi wrote for the sender. */
  word?: WrittenWord | null;
  /** Friendly challenge: the sender's run of perfect hits. */
  dare?: number;
  /** Replies only: the word the recipient had sent first, shown next to `word`. */
  pair?: WrittenWord | null;
}

export const LIMITS = { name: 24, leave: 24, wish: 120 } as const;
/** Links sent from the previous version of the site allowed longer texts. */
const LEGACY = { name: 24, wish: 140 } as const;
const LEGACY_LEAVE = 'Nỗi buồn năm cũ';

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** Length as people count it: code points, so an accented letter or a simple emoji is one. */
export const countChars = (s: string): number => Array.from(s.normalize('NFC')).length;

/** What a reader sees as single characters (joined emoji stay whole). */
export function graphemes(s: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) return Array.from(new Intl.Segmenter('vi', { granularity: 'grapheme' }).segment(s), (x) => x.segment);
  return Array.from(s);
}

/** Cuts to `max` code points without splitting a joined emoji. */
export function limitChars(s: string, max: number): string {
  const n = s.normalize('NFC');
  if (countChars(n) <= max) return n;
  let out = '';
  let used = 0;
  for (const c of graphemes(n)) {
    const k = Array.from(c).length;
    if (used + k > max) break;
    out += c;
    used += k;
  }
  return out;
}

/** NFC, single spaces, no control / bidi-override characters (the emoji joiner U+200D stays). */
export function cleanText(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  const s = v
    .normalize('NFC')
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B\u200C\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return limitChars(s, max).trim();
}

export function encodeGift(g: Gift): string {
  const data: unknown[] = [2, cleanText(g.from, LIMITS.name), cleanText(g.to, LIMITS.name), cleanText(g.leave, LIMITS.leave), cleanText(g.wish, LIMITS.wish)];
  // newer fields go at the end, so links from any version stay readable
  // ('' and 0 hold the place of an empty word or challenge)
  const pair = g.word && g.pair;
  if (g.word || g.dare) data.push(g.word ? encodeWord(g.word) : '');
  if (g.dare || pair) data.push(g.dare ?? 0);
  if (pair) data.push(encodeWord(pair));
  return toBase64Url(new TextEncoder().encode(JSON.stringify(data)));
}

function parse(code: string | null): unknown {
  if (!code || code.length > 2400 || !/^[A-Za-z0-9_-]+$/.test(code)) return null;
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(fromBase64Url(code)));
  } catch {
    return null;
  }
}

export function decodeGift(code: string | null): Gift | null {
  const d = parse(code);
  if (!Array.isArray(d) || d[0] !== 2) return null;
  const g: Gift = { from: cleanText(d[1], LIMITS.name), to: cleanText(d[2], LIMITS.name), leave: cleanText(d[3], LIMITS.leave), wish: cleanText(d[4], LIMITS.wish) };
  g.word = decodeWord(d[5]);
  if (Number.isInteger(d[6]) && (d[6] as number) >= 2 && (d[6] as number) <= 99) g.dare = d[6] as number;
  if (g.word) g.pair = decodeWord(d[7]);
  return g.leave && g.wish ? g : null;
}

/** `?gift=` links from the archipelago version keep working: their wish waits behind a standard page. */
export function decodeLegacy(code: string | null): Gift | null {
  const d = parse(code);
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  const r = d as Record<string, unknown>;
  const wish = cleanText(r.w, LEGACY.wish);
  return wish ? { from: cleanText(r.f, LEGACY.name), to: cleanText(r.t, LEGACY.name), leave: LEGACY_LEAVE, wish } : null;
}

export function readGift(search: string): Gift | null {
  const q = new URLSearchParams(search);
  return decodeGift(q.get('m')) ?? decodeLegacy(q.get('gift'));
}

export function giftUrl(g: Gift): string {
  const u = new URL(window.location.href);
  u.search = '';
  u.hash = '';
  u.searchParams.set('m', encodeGift(g));
  return u.toString();
}

export function shareText(g: Gift): string {
  return `${g.from || 'Mình'} nhờ dê Mùi giúp ${g.to || 'bạn'} bỏ lại “${g.leave}” của năm cũ. Mở ra húc thử nhé!`;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* in-app browsers often refuse: fall through */
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.readOnly = true;
  ta.style.cssText = 'position:fixed;top:0;opacity:0;font-size:16px';
  document.body.appendChild(ta);
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

export type ShareResult = 'shared' | 'cancelled' | 'unsupported';

export async function shareNative(data: ShareData): Promise<ShareResult> {
  if (typeof navigator.share !== 'function') return 'unsupported';
  try {
    if (data.files && !navigator.canShare?.(data)) return 'unsupported';
    await navigator.share(data);
    return 'shared';
  } catch (e) {
    return e instanceof DOMException && e.name === 'AbortError' ? 'cancelled' : 'unsupported';
  }
}
