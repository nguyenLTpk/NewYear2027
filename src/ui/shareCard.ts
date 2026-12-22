import QRCode from 'qrcode';
import { PALETTE } from '../core/config';
import type { GiftPayload, Theme } from '../core/state';
import { drawCalligraphy, getChu } from './calligraphy';
import { RELATION_INFO, ZODIAC_BY_ID, ZODIAC_ORDER, isCompanion } from '../data/zodiacs';
import { drawEmblem } from '../scene/zodiacArt';

export const LIMITS = { name: 24, wish: 140, title: 60 } as const;

/* ────────────────────────────── UTF-8 safe Base64URL codec ────────────────────────────── */

export function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlToBytes(input: string): Uint8Array {
  const b64 = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Normalises, strips control/bidi characters and clamps by code points (never splits emoji). */
export function sanitizeText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  const cleaned = value
    .normalize('NFC')
    .replace(/[\u0000-\u001F\u007F-\u009F​-‏‪-‮⁦-⁩﻿]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(cleaned).slice(0, max).join('');
}

const MAX_SCORE = 9_999_999;

function clampScore(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(MAX_SCORE, Math.max(0, Math.floor(n))) : 0;
}

export function encodeGift(p: GiftPayload): string {
  const compact = {
    v: 1,
    f: sanitizeText(p.from, LIMITS.name),
    t: sanitizeText(p.to, LIMITS.name),
    w: sanitizeText(p.wish, LIMITS.wish),
    h: sanitizeText(p.title, LIMITS.title),
    m: p.theme,
    ...(p.score > 0 ? { s: clampScore(p.score) } : {}),
    ...(getChu(p.chu) ? { c: p.chu } : {}),
  };
  return bytesToBase64Url(new TextEncoder().encode(JSON.stringify(compact)));
}

/** Safe parser: any malformed input returns null instead of throwing. */
export function decodeGift(code: string | null | undefined): GiftPayload | null {
  try {
    if (!code || code.length > 2400 || !/^[A-Za-z0-9_-]+$/.test(code)) return null;
    const json = new TextDecoder('utf-8', { fatal: true }).decode(base64UrlToBytes(code));
    const parsed: unknown = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const r = parsed as Record<string, unknown>;
    const wish = sanitizeText(r.w, LIMITS.wish);
    const from = sanitizeText(r.f, LIMITS.name);
    const to = sanitizeText(r.t, LIMITS.name);
    if (!wish) return null;
    const theme: Theme = r.m === 'dao' ? 'dao' : 'mai';
    const chu = typeof r.c === 'string' && getChu(r.c) ? r.c : '';
    return { from, to, wish, title: sanitizeText(r.h, LIMITS.title), theme, score: clampScore(r.s), chu };
  } catch {
    return null;
  }
}

export function readGiftFromUrl(): GiftPayload | null {
  try {
    return decodeGift(new URLSearchParams(window.location.search).get('gift'));
  } catch {
    return null;
  }
}

export function buildShareUrl(p: GiftPayload): string {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('gift', encodeGift(p));
  return url.toString();
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to legacy path */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/**
 * Web Share (Zalo / Messenger sheet on phones). Returns 'shared' | 'cancelled' | 'unsupported'.
 * With a file (the PNG card) the link also goes into the text: several Android targets drop `url`
 * when files are attached. Browsers that cannot share files get the plain link share.
 */
export async function shareNative(opts: { title: string; text: string; url: string; file?: File }): Promise<'shared' | 'cancelled' | 'unsupported'> {
  if (typeof navigator.share !== 'function') return 'unsupported';
  let data: ShareData = { title: opts.title, text: opts.text, url: opts.url };
  let withFile = false;
  try {
    withFile = !!opts.file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [opts.file] });
  } catch {
    withFile = false;
  }
  if (withFile && opts.file) data = { title: opts.title, text: `${opts.text}\n${opts.url}`, files: [opts.file] };
  try {
    await navigator.share(data);
    return 'shared';
  } catch (err) {
    return err instanceof DOMException && err.name === 'AbortError' ? 'cancelled' : 'unsupported';
  }
}

export function canShareNative(): boolean {
  return typeof navigator.share === 'function';
}

/* ────────────────────────────── 1080×1350 PNG card ────────────────────────────── */

export const DISPLAY = '"Playfair Display", "Times New Roman", serif';
export const BODY = '"Be Vietnam Pro", system-ui, -apple-system, "Segoe UI", sans-serif';

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = `${kept[maxLines - 1].replace(/[\s,.;:!?]+$/, '')}…`;
    return kept;
  }
  return lines;
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawBlossom(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, a: string, b: string, rot: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  for (let i = 0; i < 5; i++) {
    ctx.rotate((Math.PI * 2) / 5);
    const g = ctx.createRadialGradient(0, -r * 0.55, 0, 0, -r * 0.55, r * 0.6);
    g.addColorStop(0, b);
    g.addColorStop(1, a);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.55, r * 0.36, r * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#c2571f';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = PALETTE.gold;
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(Math.cos(ang) * r * 0.3, Math.sin(ang) * r * 0.3, r * 0.05, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawBranch(ctx: CanvasRenderingContext2D, x: number, y: number, dir: 1 | -1, theme: Theme, scale: number): void {
  const a = theme === 'mai' ? PALETTE.maiA : PALETTE.daoB;
  const b = theme === 'mai' ? '#fff1b8' : '#ffd6e3';
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(dir * scale, scale);
  ctx.strokeStyle = '#4a2f25';
  ctx.lineCap = 'round';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(60, 20, 120, 60, 200, 70);
  ctx.stroke();
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(90, 35);
  ctx.bezierCurveTo(110, 80, 130, 110, 170, 130);
  ctx.moveTo(150, 62);
  ctx.bezierCurveTo(170, 40, 200, 30, 240, 30);
  ctx.stroke();
  const spots: Array<[number, number, number]> = [[200, 70, 22], [170, 130, 18], [240, 30, 20], [120, 52, 16], [60, 18, 14], [135, 105, 12], [215, 45, 10]];
  spots.forEach(([sx, sy, r], i) => drawBlossom(ctx, sx, sy, r, a, b, i * 0.7));
  ctx.restore();
}

/** Size of the 3D scene window on the 1080×1350 card (hero shots are rendered straight at this size). */
export const CARD_SHOT = { w: 940, h: 620 } as const;

export interface CardOptions {
  payload: GiftPayload;
  url: string;
  /** Pre-rendered scene image (e.g. the hero shot, CARD_SHOT-sized); takes precedence over `snapshot`. */
  shot?: HTMLCanvasElement;
  /** Renders one frame synchronously and returns the WebGL canvas (call drawImage immediately). */
  snapshot?: () => HTMLCanvasElement;
  /** "Thiệp 12 Con Giáp": the parade arc snapshot gets a 12/12 seal and a strip of all twelve emblems. */
  stamp12?: boolean;
}

export async function renderCard(opts: CardOptions): Promise<HTMLCanvasElement> {
  const W = 1080;
  const H = 1350;
  const IMG = { x: 70, y: 128, w: CARD_SHOT.w, h: CARD_SHOT.h };

  // 1) Synchronous WebGL snapshot — must happen before any await (no preserveDrawingBuffer).
  const shot = document.createElement('canvas');
  shot.width = IMG.w;
  shot.height = IMG.h;
  const sctx = shot.getContext('2d');
  if (sctx && opts.shot) {
    sctx.drawImage(opts.shot, 0, 0, IMG.w, IMG.h);
  } else if (sctx && opts.snapshot) {
    const src = opts.snapshot();
    const sw = src.width;
    const sh = src.height;
    const target = IMG.w / IMG.h;
    let cw = sw;
    let ch = sw / target;
    if (ch > sh) {
      ch = sh;
      cw = sh * target;
    }
    const cx = (sw - cw) / 2;
    const cy = Math.max(0, (sh - ch) * 0.35);
    sctx.drawImage(src, cx, cy, cw, ch, 0, 0, IMG.w, IMG.h);
  }

  // 2) Offline QR code
  const qr = document.createElement('canvas');
  await QRCode.toCanvas(qr, opts.url, {
    width: 210,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: { dark: '#161215', light: '#FBF3DF' },
  });

  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D không khả dụng');
  const p = opts.payload;

  // lacquer background
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#1d1418');
  bg.addColorStop(0.55, PALETTE.obsidian);
  bg.addColorStop(1, '#2b0d10');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(246, 200, 95, 0.06)';
  ctx.lineWidth = 2;
  for (let y = 0; y < H; y += 54) {
    for (let x = (y / 54) % 2 ? 27 : 0; x < W; x += 54) {
      ctx.beginPath();
      ctx.arc(x, y, 22, Math.PI, Math.PI * 2);
      ctx.stroke();
    }
  }

  // gold frame
  ctx.strokeStyle = PALETTE.gold;
  ctx.lineWidth = 6;
  roundRect(ctx, 26, 26, W - 52, H - 52, 26);
  ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(246, 200, 95, 0.6)';
  roundRect(ctx, 42, 42, W - 84, H - 84, 18);
  ctx.stroke();
  ctx.fillStyle = PALETTE.gold;
  for (const [x, y] of [[42, 42], [W - 42, 42], [42, H - 42], [W - 42, H - 42]]) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-9, -9, 18, 18);
    ctx.restore();
  }

  // header
  ctx.fillStyle = PALETTE.gold;
  ctx.font = `600 24px ${BODY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(opts.stamp12 ? 'THIÊN HÀ MÙI  ·  QUẦN ĐẢO RƯỚC XUÂN' : 'THIÊN HÀ MÙI  ·  DÊ NGỌC HÁI LỘC', W / 2, 88);

  // scene snapshot with vignette
  ctx.save();
  roundRect(ctx, IMG.x, IMG.y, IMG.w, IMG.h, 24);
  ctx.clip();
  ctx.fillStyle = PALETTE.skyTop;
  ctx.fillRect(IMG.x, IMG.y, IMG.w, IMG.h);
  ctx.drawImage(shot, IMG.x, IMG.y);
  const vg = ctx.createLinearGradient(0, IMG.y + IMG.h * 0.55, 0, IMG.y + IMG.h);
  vg.addColorStop(0, 'rgba(22,18,21,0)');
  vg.addColorStop(1, 'rgba(22,18,21,0.85)');
  ctx.fillStyle = vg;
  ctx.fillRect(IMG.x, IMG.y, IMG.w, IMG.h);
  ctx.restore();
  ctx.strokeStyle = PALETTE.gold;
  ctx.lineWidth = 3;
  roundRect(ctx, IMG.x, IMG.y, IMG.w, IMG.h, 24);
  ctx.stroke();

  // "Xin Chữ" scroll pinned over the top-right of the snapshot
  const chu = getChu(p.chu);
  if (chu) {
    const sc = document.createElement('canvas');
    sc.width = 210;
    sc.height = 280;
    drawCalligraphy(sc, chu, { progress: 1 });
    const sx = IMG.x + IMG.w - sc.width - 28;
    const sy = IMG.y + 26;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    ctx.drawImage(sc, sx, sy);
    ctx.restore();
  }

  if (opts.stamp12) {
    // strip of the twelve emblems along the bottom of the snapshot
    const size = 66;
    const gap = (IMG.w - 40 - size * 12) / 11;
    ZODIAC_ORDER.forEach((id, i) => {
      const rim = isCompanion(id) ? RELATION_INFO[ZODIAC_BY_ID[id].relationTag].rim : PALETTE.gold;
      drawEmblem(ctx, id, IMG.x + 20 + i * (size + gap), IMG.y + IMG.h - size - 16, size, { rim });
    });
    // round vermilion seal
    const sx = IMG.x + IMG.w - 112; // top-right: the blossom branch owns the top-left corner
    const sy = IMG.y + 108;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(-0.12);
    ctx.fillStyle = 'rgba(200, 40, 43, 0.92)';
    ctx.beginPath();
    ctx.arc(0, 0, 78, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 70, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#fff3d0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 17px ${BODY}`;
    ctx.fillText('ĐOÀN RƯỚC', 0, -26);
    ctx.font = `800 44px ${DISPLAY}`;
    ctx.fillText('12/12', 0, 8);
    ctx.font = `600 15px ${BODY}`;
    ctx.fillText('CON GIÁP', 0, 40);
    ctx.restore();
  }

  // blossom branches over the frame corners
  drawBranch(ctx, 40, 110, 1, p.theme, 1.0);
  drawBranch(ctx, W - 40, IMG.y + IMG.h - 40, -1, p.theme, 0.9);

  // greeting
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FBF3DF';
  ctx.font = `700 56px ${DISPLAY}`;
  ctx.fillText('Chúc Mừng Năm Mới', W / 2, IMG.y + IMG.h + 62);
  const goldText = ctx.createLinearGradient(W / 2 - 260, 0, W / 2 + 260, 0);
  goldText.addColorStop(0, '#d79a2b');
  goldText.addColorStop(0.5, '#ffe7a3');
  goldText.addColorStop(1, '#d79a2b');
  ctx.fillStyle = goldText;
  ctx.font = `800 76px ${DISPLAY}`;
  ctx.fillText('Đinh Mùi 2027', W / 2, IMG.y + IMG.h + 138);

  // receiver + wish (left column), QR (right)
  const textX = 90;
  const colW = 650;
  let y = IMG.y + IMG.h + 212;
  ctx.textAlign = 'left';
  if (p.to) {
    ctx.fillStyle = PALETTE.celestial;
    ctx.font = `600 32px ${BODY}`;
    ctx.fillText(`Gửi ${p.to}`, textX, y);
    y += 50;
  }
  if (p.title) {
    ctx.fillStyle = PALETTE.gold;
    ctx.font = `700 30px ${DISPLAY}`;
    ctx.fillText(p.title, textX, y);
    y += 46;
  }
  ctx.fillStyle = '#F3EBDD';
  ctx.font = `italic 500 30px ${DISPLAY}`;
  const lines = wrapLines(ctx, `“${p.wish}”`, colW, p.title ? 4 : 5);
  for (const line of lines) {
    ctx.fillText(line, textX, y);
    y += 42;
  }
  if (p.from) {
    ctx.fillStyle = PALETTE.gold;
    ctx.font = `600 30px ${BODY}`;
    y = Math.min(y + 18, H - 120);
    ctx.fillText(`— ${p.from}`, textX, y);
  }
  if (p.score > 0) {
    ctx.fillStyle = PALETTE.celestial;
    ctx.font = `500 22px ${BODY}`;
    ctx.fillText(`Đã hái ${p.score.toLocaleString('vi-VN')} Lộc — quét mã để thử vượt qua!`, textX, Math.min(y + 46, H - 78));
  }

  const qx = W - 90 - qr.width;
  const qy = H - 96 - qr.height;
  ctx.fillStyle = '#FBF3DF';
  roundRect(ctx, qx - 12, qy - 12, qr.width + 24, qr.height + 24, 14);
  ctx.fill();
  ctx.drawImage(qr, qx, qy);
  ctx.fillStyle = 'rgba(246, 200, 95, 0.9)';
  ctx.font = `500 20px ${BODY}`;
  ctx.textAlign = 'center';
  ctx.fillText('Quét để mở lời chúc 3D', qx + qr.width / 2, qy + qr.height + 40);
  return c;
}

export async function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Không tạo được ảnh');
  return blob;
}

export async function renderCardBlob(opts: CardOptions): Promise<Blob> {
  return canvasToPng(await renderCard(opts));
}

export function cardFileName(stamp12 = false): string {
  return stamp12 ? 'thiep-12-con-giap-dinh-mui-2027.png' : 'thiep-dinh-mui-2027.png';
}

export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function downloadCard(opts: CardOptions): Promise<void> {
  downloadBlob(await renderCardBlob(opts), cardFileName(opts.stamp12));
}
