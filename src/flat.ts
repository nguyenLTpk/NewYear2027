import { CHARGE_TIME, outcomeFor, zoneFor, type GameHooks, type Outcome, type Phase, type Zone } from './game';
import type { Scenery } from './scene/stage';

/** What the page needs from either the 3D game or the flat stand-in. */
export interface Play {
  readonly phase: Phase;
  readonly outcome: Outcome;
  reduced: boolean;
  sheet: number;
  setText(text: string, header: string, kind: Scenery): void;
  setStreak(n: number): void;
  press(): void;
  release(): void;
  cancel(): void;
  skip(): void;
  again(): void;
  resize(): void;
}

/**
 * No WebGL: a paper page. The calendar is torn off with one tap; the red paper is held and released, with the same
 * timing as the 3D game, so here too the player's hand decides how the word is written.
 */
export class FlatPlay implements Play {
  phase: Phase = 'ready';
  outcome: Outcome = 'good';
  reduced = false;
  sheet = 0;
  private el = document.createElement('div');
  private h = document.createElement('b');
  private t = document.createElement('span');
  private kind: Scenery = 'old';
  private zone: Zone = zoneFor(0);
  private raf = 0;
  private charge = 0;
  private inside = false;

  constructor(private hooks: GameHooks) {
    this.el.className = 'flat';
    this.el.append(this.h, this.t);
    document.body.prepend(this.el);
    document.body.classList.add('no3d');
  }

  setText(text: string, header: string, kind: Scenery): void {
    this.kind = kind;
    this.el.classList.toggle('word', kind === 'word');
    this.h.textContent = header;
    this.t.textContent = text || '…';
  }

  setStreak(n: number): void {
    this.zone = zoneFor(n);
  }

  private set(p: Phase): void {
    this.phase = p;
    this.hooks.onPhase(p);
  }

  press(): void {
    if (this.phase !== 'ready') return;
    if (this.kind === 'old') return this.tear('good');
    this.set('charge');
    this.charge = 0;
    let last = performance.now();
    const tick = (now: number) => {
      this.charge = Math.min(1, this.charge + (now - last) / 1000 / CHARGE_TIME);
      last = now;
      this.el.style.setProperty('--pull', String(this.charge));
      const inside = this.charge >= this.zone.from && this.charge <= this.zone.to;
      if (inside !== this.inside) this.light(inside);
      if (this.charge >= 1) return this.release();
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private light(on: boolean): void {
    this.inside = on;
    this.el.classList.toggle('now', on);
    this.hooks.onZone(on);
  }

  private let(): void {
    cancelAnimationFrame(this.raf);
    this.el.classList.remove('now');
    this.inside = false;
    this.el.style.setProperty('--pull', '0');
  }

  release(): void {
    if (this.phase !== 'charge') return;
    this.let();
    this.tear(outcomeFor(this.charge, this.zone));
  }

  cancel(): void {
    if (this.phase !== 'charge') return;
    this.let();
    this.set('ready');
  }

  private tear(o: Outcome): void {
    this.outcome = o;
    this.set('after');
    this.el.classList.add('torn');
    this.hooks.onBreak(o);
    window.setTimeout(() => {
      document.body.classList.add('dawn');
      this.hooks.onDawn(o);
      this.set('done');
    }, 650);
  }

  skip(): void {}
  resize(): void {}

  again(): void {
    if (this.phase !== 'done') return;
    this.el.classList.remove('torn');
    document.body.classList.remove('dawn');
    this.set('ready');
  }
}
