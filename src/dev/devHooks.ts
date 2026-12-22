/**
 * Dev-only test hooks, exposed as `window.__thienha` in `npm run dev`. main.ts loads this module with a
 * dynamic import inside `if (import.meta.env.DEV)`, so production bundles contain none of it.
 *
 * The hooks reach into App internals on purpose (visual checks, screenshots, og:image generation).
 */
import type * as THREE from 'three';
import { PALETTE } from '../core/config';
import { store, type GameMode } from '../core/state';
import { ZODIACS, type CompanionId } from '../data/zodiacs';
import type { App } from '../main';
import { resolve } from '../core/worldLayout';
import type { ParadeContext, ParadeController } from '../scene/paradeController';
import { BODY, DISPLAY, roundRect } from '../ui/shareCard';

/** The App members the hooks use (private in TypeScript, reachable at runtime). */
interface AppInternals {
  parade: ParadeController;
  renderer: THREE.WebGLRenderer;
  perf: { fps: number };
  renderFrame(): void;
  share: { heroShot(w: number, h: number, opts?: { shiftX?: number; hfov?: number; distScale?: number }): HTMLCanvasElement };
  ensureParade(): boolean;
  setMode(m: GameMode): void;
  startParadeFinale(): void;
}

export interface DevHooks {
  storeRef: typeof store;
  recruitAll(): void;
  resetParade(): void;
  paradeFinale(): void;
  setModeDev(m: GameMode): void;
  teleport(x: number, z: number): void;
  walkTo(x: number, z: number): void;
  meet(id: CompanionId): void;
  /** Draw calls for one full frame (composer passes and lake reflection included). */
  drawCalls(): number;
  /** 1200×630 social preview PNG (data URL) from the hero shot — see scripts/make-og-image.py. */
  ogImage(): string;
  readonly fps: number;
}

export function installDevHooks(app: App): void {
  const a = app as unknown as AppInternals;
  const pc = () => a.parade as unknown as { ctx: ParadeContext; path: unknown[] };
  const recruitAll = () => {
    const { ctx } = pc();
    for (const d of ZODIACS) if (store.recruit(d.id)) ctx.zodiacs.recruit(d.id);
    ctx.goat.setCrest(true);
    a.parade.refreshProgress(true);
  };
  const hooks: Omit<DevHooks, 'fps'> = {
    storeRef: store,
    recruitAll: () => {
      if (a.ensureParade()) recruitAll();
    },
    resetParade: () => {
      const { ctx } = pc();
      a.parade.cancelEncounter();
      store.resetRecruited();
      for (const d of ZODIACS) ctx.zodiacs.unrecruit(d.id);
      ctx.goat.setCrest(false);
      a.parade.refreshProgress(false);
    },
    paradeFinale: () => {
      if (!a.ensureParade()) return;
      recruitAll();
      a.startParadeFinale();
    },
    setModeDev: (m) => a.setMode(m),
    teleport: (x, z) => {
      const s = resolve(x, z);
      const p = pc();
      p.ctx.goat.pos.x = s.clampedX;
      p.ctx.goat.pos.z = s.clampedZ;
      p.path.length = 0;
    },
    walkTo: (x, z) => {
      if (a.ensureParade()) a.parade.goTo(x, z);
    },
    meet: (id) => {
      if (!a.ensureParade()) return;
      const def = ZODIACS.find((d) => d.id === id);
      if (def) a.parade.startEncounter(def, store.recruited.includes(id));
    },
    drawCalls: () => {
      const info = a.renderer.info;
      info.autoReset = false;
      info.reset();
      a.renderFrame();
      const calls = info.render.calls;
      info.autoReset = true;
      return calls;
    },
    ogImage: () => renderOgImage(a.share.heroShot(1200, 630, { shiftX: -3.1, distScale: 1.22 })).toDataURL('image/png'),
  };
  Object.assign(app, hooks);
  Object.defineProperty(app, 'fps', { get: () => a.perf.fps, configurable: true });
  (window as unknown as { __thienha?: App }).__thienha = app;
}

/**
 * og:image / twitter:card picture from a 1200×630 hero shot: a soft lacquer vignette on the left so
 * the title (and the white "2027" over bright cloud bridges) always reads, gold frame. The PNG is the
 * only static image in the repo and is never loaded into WebGL.
 */
export function renderOgImage(shot: HTMLCanvasElement): HTMLCanvasElement {
  const W = 1200;
  const H = 630;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D không khả dụng');
  ctx.drawImage(shot, 0, 0, W, H);
  // left-hand lacquer fade, eased in several stops so there is no visible edge
  const fade = ctx.createLinearGradient(0, 0, W * 0.7, 0);
  fade.addColorStop(0, 'rgba(10, 8, 14, 0.94)');
  fade.addColorStop(0.35, 'rgba(10, 8, 14, 0.86)');
  fade.addColorStop(0.62, 'rgba(10, 8, 14, 0.5)');
  fade.addColorStop(0.85, 'rgba(10, 8, 14, 0.16)');
  fade.addColorStop(1, 'rgba(10, 8, 14, 0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, W, H);
  // a soft pool of darkness right behind the title block
  const pool = ctx.createRadialGradient(330, 330, 40, 330, 330, 420);
  pool.addColorStop(0, 'rgba(10, 8, 14, 0.55)');
  pool.addColorStop(1, 'rgba(10, 8, 14, 0)');
  ctx.fillStyle = pool;
  ctx.fillRect(0, 0, W, H);
  // top / bottom vignette
  const vg = ctx.createLinearGradient(0, 0, 0, H);
  vg.addColorStop(0, 'rgba(10, 8, 14, 0.35)');
  vg.addColorStop(0.2, 'rgba(10, 8, 14, 0)');
  vg.addColorStop(0.8, 'rgba(10, 8, 14, 0)');
  vg.addColorStop(1, 'rgba(10, 8, 14, 0.45)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = PALETTE.gold;
  ctx.lineWidth = 5;
  roundRect(ctx, 18, 18, W - 36, H - 36, 22);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = 18;
  ctx.fillStyle = 'rgba(183, 240, 255, 0.95)';
  ctx.font = `600 24px ${BODY}`;
  ctx.fillText('THIÊN HÀ MÙI  ·  QUẦN ĐẢO RƯỚC XUÂN', 70, 200);
  const gold = ctx.createLinearGradient(0, 230, 0, 430);
  gold.addColorStop(0, '#fff8e2');
  gold.addColorStop(0.45, '#f6c85f');
  gold.addColorStop(1, '#c48a2c');
  ctx.fillStyle = gold;
  ctx.font = `800 112px ${DISPLAY}`;
  ctx.fillText('Đinh Mùi', 64, 320);
  ctx.font = `italic 600 96px ${DISPLAY}`;
  ctx.fillText('2027', 70, 420);
  ctx.fillStyle = '#F3EBDD';
  ctx.font = `500 26px ${BODY}`;
  ctx.fillText('Dẫn Dê Ngọc rước đủ 12 con giáp · gửi lì xì 3D', 70, 490);
  return c;
}
