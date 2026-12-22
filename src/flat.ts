import type { GameHooks, Outcome, Phase } from './game';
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

/** No WebGL: a paper calendar page that is torn off with one tap. Same wishes, same sending. */
export class FlatPlay implements Play {
  phase: Phase = 'ready';
  outcome: Outcome = 'good';
  reduced = false;
  sheet = 0;
  private el = document.createElement('div');
  private h = document.createElement('b');
  private t = document.createElement('span');

  constructor(private hooks: GameHooks) {
    this.el.className = 'flat';
    this.el.append(this.h, this.t);
    document.body.prepend(this.el);
    document.body.classList.add('no3d');
  }

  setText(text: string, header: string, kind: Scenery): void {
    this.el.classList.toggle('word', kind === 'word');
    this.h.textContent = header;
    this.t.textContent = text || '…';
  }

  setStreak(): void {
    /* no timing without the 3D scene */
  }

  private set(p: Phase): void {
    this.phase = p;
    this.hooks.onPhase(p);
  }

  press(): void {
    if (this.phase !== 'ready') return;
    this.set('after');
    this.el.classList.add('torn');
    this.hooks.onBreak('good');
    window.setTimeout(() => {
      document.body.classList.add('dawn');
      this.hooks.onDawn('good');
      this.set('done');
    }, 650);
  }

  release(): void {}
  cancel(): void {}
  skip(): void {}
  resize(): void {}

  again(): void {
    if (this.phase !== 'done') return;
    this.el.classList.remove('torn');
    document.body.classList.remove('dawn');
    this.set('ready');
  }
}
