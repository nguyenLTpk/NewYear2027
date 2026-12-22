/** Seconds of run-up before the first beat, for Mùi's turn and for the player's. */
export const LEAD = 0.9;

/** Beat times in seconds. Each level adds a beat or a tighter pair. */
const PATTERNS: readonly (readonly number[])[] = [
  [0, 0.7, 1.4],
  [0, 0.6, 1.2, 1.55],
  [0, 0.5, 0.8, 1.3, 1.8],
  [0, 0.3, 0.6, 1.2, 1.5, 2.1],
  [0, 0.28, 0.56, 1.12, 1.4, 1.68, 2.24],
];
const WINDOWS = [0.22, 0.2, 0.18, 0.16, 0.15];

export type Turn = 'off' | 'listen' | 'turn' | 'miss' | 'win';
export type RhythmEvent = 'ring' | 'turn' | 'miss' | 'win' | 'rest' | null;

/** "Mùi rings, you repeat": the rules only. Drawing and sound follow the events, so it plays the same when muted. */
export class Rhythm {
  phase: Turn = 'off';
  level = 0;
  /** Seconds since the first beat of the current turn; starts at -LEAD. */
  t = 0;
  /** Beats already rung in this turn. */
  next = 0;
  /** The last miss came before the beat, not after it. */
  early = false;
  beats: readonly number[] = PATTERNS[0];
  window = WINDOWS[0];

  /** The player or Mùi is in the middle of a pattern. */
  get busy(): boolean {
    return this.phase === 'listen' || this.phase === 'turn';
  }

  get last(): number {
    return this.beats[this.beats.length - 1];
  }

  start(): void {
    const top = PATTERNS.length - 1;
    const over = Math.max(0, this.level - top);
    // past the last pattern the three hardest take turns, a little faster each time, down to a playable limit
    const speed = Math.max(0.74, Math.pow(0.93, over));
    this.beats = PATTERNS[over ? top - 2 + ((over - 1) % 3) : this.level].map((b) => b * speed);
    this.window = over ? 0.14 : WINDOWS[this.level];
    this.phase = 'listen';
    this.t = -LEAD;
    this.next = 0;
  }

  stop(): void {
    this.phase = 'off';
  }

  update(dt: number): RhythmEvent {
    if (this.phase === 'off') return null;
    this.t += dt;
    if (this.phase === 'listen') {
      if (this.next < this.beats.length && this.t >= this.beats[this.next]) {
        this.next++;
        return 'ring';
      }
      if (this.t < this.last + 0.45) return null;
      this.phase = 'turn';
      this.t = -LEAD;
      this.next = 0;
      return 'turn';
    }
    if (this.phase === 'turn') return this.t > this.beats[this.next] + this.window ? this.fail(false) : null;
    // nobody answers: the bell goes back to being a bell, the level is kept
    if (this.t < 9) return null;
    this.phase = 'off';
    return 'rest';
  }

  /** One tap. Taps while Mùi is ringing, or long before the first beat, are not held against anybody. */
  tap(): RhythmEvent {
    if (this.phase !== 'turn') return null;
    const d = this.t - this.beats[this.next];
    if (d < -this.window) return this.next === 0 && d < -this.window - 0.12 ? null : this.fail(true);
    this.next++;
    if (this.next < this.beats.length) return 'ring';
    this.phase = 'win';
    this.t = 0;
    this.level++;
    return 'win';
  }

  private fail(early: boolean): RhythmEvent {
    this.early = early;
    this.phase = 'miss';
    this.t = 0;
    return 'miss';
  }
}
