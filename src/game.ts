import * as THREE from 'three';
import type { AudioEngine } from './core/audio';
import { clamp, damp, easeInOutCubic, easeOutCubic, lerp, saturate, smoothstep } from './core/math';
import { CAL_D, CAL_H, CalendarBlock } from './scene/calendar';
import type { Play } from './flat';
import { Confetti, Dust } from './scene/confetti';
import { Mui } from './scene/mui';
import { Stage, TRAY, makeEnvironment, type Scenery } from './scene/stage';

export type Outcome = 'weak' | 'good' | 'perfect' | 'over';
export type Phase = 'ready' | 'charge' | 'run' | 'after' | 'done' | 'drop';

export interface GameHooks {
  onPhase(p: Phase): void;
  /** The calendar has just broken. */
  onBreak(o: Outcome): void;
  /** Dawn has reached the text area: the wish may appear. */
  onDawn(o: Outcome): void;
  onPhoto(c: HTMLCanvasElement): void;
  onZone(inside: boolean): void;
}

/* ── choreography constants ── */
const DIR = new THREE.Vector3(0.92, 0, -0.392).normalize();
const HEADING = Math.atan2(DIR.x, DIR.z);
const CAL_POS = new THREE.Vector3(0.86, 0, -0.16);
const CAL_YAW = -0.44;
const NORMAL = new THREE.Vector3(Math.sin(CAL_YAW), 0, Math.cos(CAL_YAW));
/** Root position when the forehead touches the page. */
const CONTACT = CAL_POS.clone().addScaledVector(NORMAL, CAL_D / 2 + 0.12).addScaledVector(DIR, -0.98);
const START = CONTACT.clone().addScaledVector(DIR, -0.86);
const BACK = 1.15;
export const CHARGE_TIME = 1.45;
const HIT_LOCAL = { x: -0.42, y: -0.32 };
export const WEAK_BELOW = 0.42;
/** Impact photo, matches the window of the 1080 × 1350 keepsake card. */
export const PHOTO_W = 864;
export const PHOTO_H = 1080;
const HOME = new THREE.Vector3(0.05, 0, 0.95);
const HOME_YAW = 0.24;

/** Taps on Mùi after a round go through these in turn; seconds each one lasts. */
const REACTIONS = { bell: 0.8, wiggle: 0.9, sneeze: 1.05 } as const;
type Reaction = keyof typeof REACTIONS;
const TURNS = Object.keys(REACTIONS) as Reaction[];

/** How Mùi joins in with the spring scene; seconds each one lasts. The big ones are not cut short by the small ones. */
const ACTS = { invite: 1.7, look: 1.1, breeze: 1, nod: 0.3, cheer: 1.7, dance: 3, miss: 1.7 } as const;
export type Act = keyof typeof ACTS;
const BIG: readonly Act[] = ['cheer', 'dance', 'miss'];

interface Shot {
  /** World focus, where it sits on screen (NDC), and how much world must fit around it. */
  f: THREE.Vector3;
  nx: number;
  ny: number;
  w: number;
  h: number;
  el: number;
  az: number;
}

export interface Zone {
  from: number;
  to: number;
}

/** The sweet spot narrows with the streak and never drops below 6 % of the charge (≈ 87 ms). */
export function zoneFor(streak: number): Zone {
  const width = Math.max(0.06, 0.19 * Math.pow(0.86, Math.max(0, streak)));
  const mid = 0.79 + Math.min(streak, 8) * 0.008;
  return { from: mid - width / 2, to: mid + width / 2 };
}

export function outcomeFor(c: number, z: Zone): Outcome {
  if (c >= 1) return 'over';
  if (c >= z.from && c <= z.to) return 'perfect';
  return c < WEAK_BELOW ? 'weak' : 'good';
}

const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();

export class Game implements Play {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(27, 1, 1, 60);
  readonly mui = new Mui();
  readonly cal: CalendarBlock;
  private stage: Stage;
  private confetti: Confetti;
  /** Its own small handful, so a sneeze does not restart the petals still falling from the hit. */
  private sneeze = new Confetti(40);
  private dust = new Dust();
  private env: THREE.Texture;

  phase: Phase = 'ready';
  outcome: Outcome = 'good';
  charge = 0;
  zone: Zone = zoneFor(0);
  reduced = false;
  /** Fraction of the screen height covered by a bottom sheet (composer). */
  sheet = 0;
  private time = 0;
  private sim = 0;
  private slow = 1;
  private slowHold = 0;
  private stop = 0;
  private shake = 0;
  private wipeT = -1;
  private wipeDir = 1;
  /** 0 = all night, 1 = all day (also after a resize). */
  private wipe = 0;
  private rush = false;
  private wipeAt = new THREE.Vector2();
  private dawnSent = false;
  private inZone = false;
  private teeter = 0;
  private from = new THREE.Vector3();
  private runT = 0;
  private runD = 0.3;
  private events: Array<{ t: number; f: () => void }> = [];
  private photo = 0;
  private hop: { t: number; d: number; a: THREE.Vector3; b: THREE.Vector3; h: number; end?: () => void } | null = null;
  private yaw = 1.15;
  private yawTo = 1.15;
  private calMove: ((dt: number) => void) | null = null;
  private idleT = 0;
  /** What Mùi is doing about the last tap. */
  private react: { kind: Reaction; t: number; fired: boolean } | null = null;
  private pokes = 0;
  private playing: { kind: Act; t: number; dir: number } | null = null;
  private stepPhase = 0;
  private cur: Shot = { f: new THREE.Vector3(0.2, 1.2, 0.2), nx: 0, ny: -0.1, w: 4.4, h: 5, el: 0.27, az: 0 };
  private disc = new THREE.Vector3(0, 0.1, 0.5);
  private width = 1;
  private height = 1;
  private ratio = 1;
  private slowFrames = 0;
  private frames = 0;
  private odd = false;
  private raf = 0;
  private last = 0;
  private floor = { y: TRAY.y, x: TRAY.x, z: TRAY.z, r: TRAY.r };
  /** Screen-space boxes (CSS px) of Mùi and of the calendar page, for layout checks. */
  boxes(): Record<'mui' | 'page', { x0: number; x1: number; y0: number; y1: number }> {
    const box = (o: THREE.Object3D) => {
      const b = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 };
      o.updateWorldMatrix(true, true);
      o.traverse((m) => {
        if (!(m instanceof THREE.Mesh) || !m.visible || !m.castShadow) return;
        const pos = m.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i += 3) {
          v1.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).project(this.camera);
          const x = (v1.x * 0.5 + 0.5) * this.width;
          const y = (0.5 - v1.y * 0.5) * this.height;
          b.x0 = Math.min(b.x0, x);
          b.x1 = Math.max(b.x1, x);
          b.y0 = Math.min(b.y0, y);
          b.y1 = Math.max(b.y1, y);
        }
      });
      return b;
    };
    return { mui: box(this.mui.root), page: box(this.cal.root) };
  }

  /** Rolling FPS for diagnostics. */
  fps = 60;

  constructor(canvas: HTMLCanvasElement, private audio: AudioEngine, private hooks: GameHooks) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
    this.env = makeEnvironment(this.renderer);
    this.scene.environment = this.env;
    this.scene.environmentIntensity = 0.24;

    // phones drop the graphics context of background tabs: Three re-uploads everything except rendered light maps
    canvas.addEventListener('webglcontextrestored', () => {
      this.env.dispose();
      this.env = this.scene.environment = makeEnvironment(this.renderer);
    });

    this.stage = new Stage(this.scene);
    this.cal = new CalendarBlock(this.scene);
    this.cal.root.position.copy(CAL_POS);
    this.cal.root.rotation.y = CAL_YAW;
    this.scene.add(this.cal.root, this.mui.root, this.dust.points);
    this.confetti = new Confetti(260);
    this.scene.add(this.confetti.mesh, this.sneeze.mesh);
    this.mui.root.position.copy(START);
    this.mui.root.scale.setScalar(1.08);
    this.ratio = Math.min(window.devicePixelRatio || 1, 2);
    this.stage.setDawn(0);
    this.setStreak(0);
    this.resize();
  }

  /** Compiles every program (shards and confetti included) before the first frame is shown. */
  async warmUp(): Promise<void> {
    this.cal.prepare(12, 0, 0);
    const shard = this.cal.shardMesh;
    if (shard) shard.visible = true;
    this.confetti.mesh.visible = this.sneeze.mesh.visible = true;
    try {
      await Promise.race([this.renderer.compileAsync(this.scene, this.camera), new Promise((r) => window.setTimeout(r, 2500))]);
    } catch {
      /* compile lazily */
    }
    if (shard) shard.visible = false;
    this.confetti.mesh.visible = this.sneeze.mesh.visible = false;
  }

  start(): void {
    this.last = performance.now();
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      const raw = (now - this.last) / 1000;
      this.last = now;
      if (raw > 0) this.track(raw);
      this.update(Math.min(raw, 0.05));
      this.render();
    };
    this.raf = requestAnimationFrame(loop);
  }

  pause(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  get running(): boolean {
    return this.raf !== 0;
  }

  setText(text: string, header: string, kind: Scenery): void {
    this.cal.setText(text, header, kind);
    this.confetti.setWord(kind === 'word');
    this.sneeze.setWord(kind === 'word');
    this.stage.setScenery(kind);
    if (this.wipe === 0) this.stage.setDawn(0);
  }

  setStreak(streak: number): void {
    this.zone = zoneFor(streak);
    const mid = (this.zone.from + this.zone.to) / 2;
    v1.copy(START).addScaledVector(DIR, -BACK * mid - 0.3);
    this.stage.setBand(v1.x, v1.z, DIR, Math.max(0.1, BACK * (this.zone.to - this.zone.from)), 0.95);
  }

  /* ── input ── */

  press(): void {
    if (this.phase !== 'ready') return;
    this.set('charge');
    this.charge = 0;
    this.teeter = 0;
    this.inZone = false;
    this.mui.face = 'focus';
    this.mui.punch(1.4);
    this.audio.startHum();
  }

  release(): void {
    if (this.phase === 'charge' && this.teeter <= 0) this.launch(outcomeFor(this.charge, this.zone));
  }

  /** Interrupted press (call, tab switch): walk back without hitting anything. */
  cancel(): void {
    if (this.phase !== 'charge') return;
    this.audio.stopHum();
    this.relax();
    this.set('ready');
    this.hopTo(START, 0.3, 0.1);
  }

  /** Jumps to the wish while the result animation is still playing. */
  skip(): void {
    if (this.phase !== 'after' && this.phase !== 'run') return;
    if (!this.cal.broken) {
      // still building up to the break: hurry there, then come back here from break()
      this.rush = true;
      return;
    }
    this.rush = false;
    this.stop = 0;
    this.slow = 1;
    this.slowHold = 0;
    if (this.wipeT < 0) this.beginWipe(1);
    this.wipeT = Math.max(this.wipeT, 0.7);
  }

  /** A tap at CSS pixel (x, y) once the round is over. True when it landed on Mùi. */
  poke(x: number, y: number): boolean {
    if (this.phase !== 'done') return false;
    ray.setFromCamera(tmp2.set((x / this.width) * 2 - 1, 1 - (y / this.height) * 2), this.camera);
    ball.center.copy(this.mui.root.position).setY(this.mui.root.position.y + 1.02);
    return ray.ray.intersectsSphere(ball) && this.pet();
  }

  /** Mùi reacts to a tap, wherever it came from (finger, pointing hand, keyboard). */
  pet(): boolean {
    if (this.phase !== 'done') return false;
    if (this.react) return true; // one thing at a time
    this.endAct();
    const kind = TURNS[this.pokes++ % TURNS.length];
    this.react = { kind, t: 0, fired: false };
    const m = this.mui;
    if (kind === 'bell') {
      m.ring(this.reduced ? 0.25 : 1);
      [1568, 2093, 1760].forEach((f, i) => this.audio.bell(f, i * 0.11, 0.09));
    } else if (kind === 'wiggle') {
      if (!this.reduced) m.punch(1.6);
      this.audio.bleat();
    }
    return true;
  }

  private updateReact(dt: number): void {
    const r = this.react;
    if (!r) return;
    const m = this.mui;
    r.t += dt;
    const left = 1 - r.t / REACTIONS[r.kind];
    if (left <= 0) {
      this.react = null;
      this.idleT = 0;
      m.headPitch = 0;
      m.face = 'happy';
      this.yawTo = HOME_YAW;
      return;
    }
    // reduced motion: a small tilt or nod says the same thing
    if (r.kind === 'bell') m.headRoll = this.reduced ? 0.1 : Math.sin(r.t * 17) * 0.26 * left;
    else if (r.kind === 'wiggle') {
      m.headRoll = this.reduced ? -0.12 : Math.sin(r.t * 15 + 1) * 0.24 * left;
      if (!this.reduced) this.yawTo = HOME_YAW + Math.sin(r.t * 15) * 0.55 * left;
    } else {
      const k = this.reduced ? 0.25 : 1;
      m.headRoll = 0;
      m.headPitch = (r.t < 0.5 ? -0.48 : r.t < 0.72 ? 0.5 : 0) * k;
      m.face = r.t < 0.5 ? 'focus' : 'happy';
      if (r.t >= 0.5 && !r.fired) {
        r.fired = true;
        this.audio.sneeze();
        if (this.reduced) return;
        m.punch(3);
        v2.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
        v1.copy(m.root.position).addScaledVector(v2, 0.8);
        v1.y += 1.15;
        this.sneeze.burst(v1, v2, 0.3, 1);
      }
    }
  }

  /* ── spring scene ── */

  /** Mùi at rest in CSS pixels, measured at its place on the tray so hops and head tilts do not move the layout. */
  seat(): { x0: number; x1: number; y0: number; y1: number } {
    const at = (y: number) => {
      v1.copy(HOME).setY(y).project(this.camera);
      return { x: (v1.x * 0.5 + 0.5) * this.width, y: (0.5 - v1.y * 0.5) * this.height };
    };
    const low = at(0);
    const top = at(1.98);
    const half = ((low.y - top.y) / 1.98) * 0.78;
    return { x0: low.x - half, x1: low.x + half, y0: top.y, y1: low.y };
  }

  /** Something happened around Mùi. Only once the round is over; a tap on Mùi itself always goes first. */
  act(kind: Act, dir = 1): void {
    if (this.phase !== 'done') return;
    const big = BIG.includes(kind);
    if (!big && (this.react || (this.playing && BIG.includes(this.playing.kind)))) return;
    this.react = null;
    this.endAct();
    this.playing = { kind, t: 0, dir };
    const m = this.mui;
    const k = this.reduced ? 0.25 : 1;
    if (kind === 'invite' || kind === 'cheer' || kind === 'dance') m.ring(k);
    else if (kind === 'nod') m.ring(0.6 * k);
    else if (kind === 'breeze' && !this.reduced) m.punch(1.2);
    else if (kind === 'miss') {
      m.face = 'dizzy';
      m.punch(this.reduced ? 0.6 : 4);
    }
  }

  /** Petals over the whole scene when a branch is in full bloom. */
  celebrate(): void {
    if (this.phase !== 'done' || this.reduced) return;
    this.confetti.burst(v1.copy(HOME).setY(1.5), v2.set(0, 1, 0), 0.6, 0.55);
  }

  private endAct(): void {
    if (!this.playing) return;
    this.playing = null;
    const m = this.mui;
    m.headPitch = m.splay = m.cue = 0;
    m.face = 'happy';
    this.yawTo = HOME_YAW;
    this.idleT = 0;
  }

  private updateAct(dt: number): void {
    const a = this.playing;
    if (!a) return;
    const was = a.t;
    a.t += dt;
    if (a.t >= ACTS[a.kind]) return this.endAct();
    const m = this.mui;
    const soft = this.reduced;
    const u = Math.sin((a.t / ACTS[a.kind]) * Math.PI);
    const passed = (t: number) => was < t && a.t >= t;
    if (a.kind === 'invite') {
      m.headRoll = (soft ? 0.14 : 0.34) * u;
      m.headPitch = -0.1 * u;
      m.cue = soft ? 0.5 : 0.5 - 0.5 * Math.cos(a.t * 11);
      if (passed(0.75)) m.ring(soft ? 0.2 : 0.9);
    } else if (a.kind === 'look') {
      m.headPitch = (soft ? -0.12 : -0.32) * u;
      m.headRoll = 0.1 * a.dir * u;
    } else if (a.kind === 'breeze') m.headRoll = -a.dir * (soft ? 0.08 : 0.26) * u;
    else if (a.kind === 'nod') {
      m.headRoll = a.dir * (soft ? 0.06 : 0.16);
      m.cue = soft ? 0.3 : 1;
    } else if (a.kind === 'miss') {
      m.splay = (soft ? 0.1 : 0.5) * u;
      m.headPitch = 0.12 * u;
      m.headRoll = soft ? 0.1 : Math.sin(a.t * 9) * 0.2;
    } else {
      // cheer and dance: hop on the beat, swing from side to side
      const beat = 0.4;
      m.headRoll = Math.sin((a.t / beat) * Math.PI) * (soft ? 0.09 : 0.26);
      if (soft) return;
      this.yawTo = HOME_YAW + Math.sin((a.t / beat) * Math.PI) * (a.kind === 'dance' ? 0.6 : 0.3);
      if (!this.hop) this.hopTo(HOME, beat * 0.92, a.kind === 'dance' ? 0.13 : 0.2, () => m.punch(1.5));
      if (passed(beat * 2) || passed(beat * 4)) m.ring(1);
    }
  }

  private set(p: Phase): void {
    this.phase = p;
    this.hooks.onPhase(p);
  }

  private at(t: number, f: () => void): void {
    this.events.push({ t: this.sim + t, f });
  }

  private relax(): void {
    const m = this.mui;
    m.headPitch = m.headYaw = m.headRoll = m.bodyPitch = m.gait = m.scrape = m.splay = m.glow = 0;
    m.gaitSpeed = 9;
    m.face = 'normal';
    this.react = this.playing = null;
    m.cue = 0;
    this.charge = 0;
    this.teeter = 0;
    this.cal.mood = 'grumpy';
    if (this.inZone) this.hooks.onZone(false);
    this.inZone = false;
  }

  private launch(o: Outcome): void {
    this.outcome = o;
    this.audio.stopHum();
    if (this.inZone) this.hooks.onZone(false);
    this.inZone = false;
    this.cal.prepare(o === 'perfect' ? 84 : o === 'good' ? 48 : 30, HIT_LOCAL.x, HIT_LOCAL.y);
    this.from.copy(this.mui.root.position);
    this.runT = 0;
    this.runD = o === 'over' ? 0.62 : lerp(0.46, 0.27, this.charge);
    const m = this.mui;
    m.scrape = 0;
    if (o === 'over') {
      this.audio.slip();
      m.face = 'shock';
      m.gait = 0;
      m.splay = 0.5;
    } else {
      this.audio.whoosh(0.5 + this.charge);
      m.gait = 1;
      m.gaitSpeed = 26;
      m.bodyPitch = 0.16;
      m.headPitch = 0.72;
      m.headYaw = 0;
      m.glow = o === 'perfect' ? 1 : 0.25;
    }
    this.set('run');
  }

  /* ── impact choreography ── */

  private hitPoint(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(CONTACT).addScaledVector(DIR, 0.95).setY(CAL_H / 2 + 0.16 + HIT_LOCAL.y);
  }

  private impact(): void {
    const m = this.mui;
    const o = this.outcome;
    this.set('after');
    m.gait = 0;
    navigator.vibrate?.(o === 'perfect' ? [30, 40, 60] : 35);
    if (o === 'perfect' || o === 'good') {
      const p = o === 'perfect';
      this.break(this.hitPoint(v1), DIR, p ? 5.4 : 3.1, p ? 0.2 : 0.07);
      m.punch(p ? -3 : -1.6);
      this.shake = p ? 1 : 0.55;
      this.at(0.05, () => {
        this.stop = p ? 0.13 : 0.06;
        this.photo = 1;
        this.slow = p ? 0.17 : 0.42;
        this.slowHold = p ? 0.62 : 0.28;
      });
      m.bodyPitch = 0.1;
      this.hopTo(v2.copy(CONTACT).addScaledVector(DIR, p ? 0.45 : 0.22), 0.36, p ? 0.32 : 0.14);
      this.at(0.42, () => {
        m.headPitch = -0.25;
        m.bodyPitch = 0;
        m.glow = p ? 0.5 : 0;
        m.face = 'happy';
      });
      this.at(p ? 0.6 : 0.62, () => this.goHome());
      return;
    }
    if (o === 'weak') {
      // the head loses, the calendar gloats, then finds out
      m.face = 'shock';
      m.punch(6);
      m.headPitch = -0.5;
      m.splay = 0.35;
      this.audio.boing();
      this.audio.drum(0, 0.3, 120);
      this.shake = 0.3;
      this.cal.shove(0, 1.9);
      this.cal.mood = 'smug';
      this.hopTo(v2.copy(CONTACT).addScaledVector(DIR, -0.72), 0.42, 0.42, () => {
        m.punch(4);
        m.face = 'dizzy';
        m.splay = 0.75;
        m.headPitch = 0.1;
        this.puffAt(m.root.position, 5);
      });
      this.at(0.72, () => {
        this.cal.mood = 'worried';
        this.cal.shove(0.8, 1.2);
        this.audio.drum(0, 0.18, 210);
      });
      this.at(0.98, () => this.topple());
      return;
    }
    // over: bowled over from below
    m.punch(5);
    m.face = 'dizzy';
    this.audio.boing();
    this.audio.drum(0, 0.4, 90);
    this.shake = 0.6;
    this.cal.mood = 'panic';
    if (this.reduced) this.topple();
    else this.tossCalendar();
    this.hopTo(v2.copy(CONTACT).addScaledVector(DIR, -0.42), 0.34, 0.2, () => {
      m.punch(3);
      this.puffAt(m.root.position, 6);
    });
    m.splay = 1;
  }

  private break(hit: THREE.Vector3, dir: THREE.Vector3, power: number, toViewer: number): void {
    this.cal.shatter(hit, dir, power, this.reduced ? 0 : toViewer);
    const k = saturate(power / 5.4);
    this.audio.crash(k);
    this.confetti.burst(hit, dir, 0.62 + 0.45 * k, this.reduced ? 0.4 : 0.55 + 0.45 * k);
    this.project(hit, this.wipeAt);
    this.hooks.onBreak(this.outcome);
    this.at(this.outcome === 'perfect' ? 0.12 : 0.1, () => this.wipeT < 0 && this.wipe === 0 && this.beginWipe(1));
    if (this.rush) this.skip();
  }

  /** Tips over backwards around its rear edge and shatters on the tray. */
  private topple(): void {
    let a = 0;
    let va = 0.5;
    this.cal.mood = 'panic';
    this.calMove = (dt) => {
      va += (1.5 + 15 * Math.sin(a)) * dt;
      a += va * dt;
      const k = Math.min(a, Math.PI / 2);
      const p = this.cal.pose;
      p.rotation.x = -k;
      p.position.set(0, Math.sin(-k) * (-CAL_D / 2) * 1, -CAL_D / 2 + (CAL_D / 2) * Math.cos(k));
      p.position.y = Math.max(0, p.position.y);
      if (a >= Math.PI / 2) {
        this.calMove = null;
        v1.copy(CAL_POS).addScaledVector(NORMAL, -1.2).setY(0.1);
        this.shake = 0.7;
        this.break(v1, v2.set(0, 1, 0), 2.7, 0.08);
        this.at(0.05, () => (this.photo = 1));
        this.at(0.75, () => this.recover());
      }
    };
  }

  /** Kicked into the air, turns over once and lands flat. */
  private tossCalendar(): void {
    let t = 0;
    const T = 0.86;
    this.calMove = (dt) => {
      t += dt;
      const u = Math.min(t / T, 1);
      const p = this.cal.pose;
      const y = 4 * 1.25 * u * (1 - u);
      const rot = u * (Math.PI * 1.5);
      // spin around the middle of the page
      const c = CAL_H / 2 + 0.16;
      p.rotation.x = rot;
      p.position.set(0, y + c - Math.cos(rot) * c - u * (c - CAL_D / 2 - 0.1), -Math.sin(rot) * c - u * 0.25);
      if (u >= 1) {
        this.calMove = null;
        v1.copy(CAL_POS).setY(0.05);
        this.shake = 0.8;
        this.break(v1, v2.set(-0.1, 1, 0.1), 2.9, 0.1);
        this.at(0.05, () => (this.photo = 1));
        this.at(0.7, () => this.recover());
      }
    };
  }

  /** Shakes the dizziness off, then walks to the front. */
  private recover(): void {
    const m = this.mui;
    m.splay = 0;
    m.headPitch = 0;
    m.punch(-2);
    this.at(0.28, () => {
      m.face = 'happy';
      this.goHome();
    });
  }

  private goHome(): void {
    const m = this.mui;
    m.headPitch = 0;
    m.bodyPitch = 0;
    m.splay = 0;
    this.yawTo = HOME_YAW;
    this.hopTo(HOME, 0.52, 0.55, () => {
      m.punch(2.6);
      m.glow = 0;
      this.puffAt(HOME, 8);
      this.cal.sweep(HOME, 1.55);
      this.shake = Math.max(this.shake, 0.3);
      this.audio.land(7);
      this.audio.bleat();
      m.headRoll = 0.14;
      this.idleT = 0;
      if (this.phase === 'after') this.set('done');
    });
  }

  private hopTo(to: THREE.Vector3, d: number, h: number, end?: () => void): void {
    this.hop = { t: 0, d, h, a: this.mui.root.position.clone().setY(0), b: to.clone().setY(0), end };
  }

  private puffAt(p: THREE.Vector3, n: number): void {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      this.dust.puff(p.x + Math.cos(a) * 0.3, 0, p.z + Math.sin(a) * 0.3, Math.cos(a) * 1.8, Math.sin(a) * 1.8);
    }
  }

  private beginWipe(dir: 1 | -1): void {
    this.wipeDir = dir;
    this.wipeT = 0;
    this.dawnSent = false;
    if (dir > 0) this.audio.dawn(this.outcome === 'perfect');
  }

  /* ── next round ── */

  /** Night returns and a new calendar drops in. Interactive again in under a second. */
  again(): void {
    // the wish (and its buttons) can appear a moment before Mùi has walked home
    if (this.phase !== 'done' && !(this.phase === 'after' && this.cal.broken)) return;
    this.events = [];
    this.rush = false;
    this.slow = 1;
    this.slowHold = this.stop = this.photo = 0;
    this.calMove = null;
    this.confetti.clear();
    this.sneeze.clear();
    this.cal.reset();
    this.relax();
    this.set('drop');
    this.wipeAt.set(0, 0.1);
    this.beginWipe(-1);
    this.yawTo = 1.15;
    this.hopTo(START, 0.42, 0.5);
    let t = 0;
    const p = this.cal.pose;
    p.position.y = 6;
    this.calMove = (dt) => {
      t += dt;
      const u = Math.min(t / 0.5, 1);
      p.position.y = 6 * (1 - u * u);
      if (u >= 1) {
        this.calMove = null;
        this.shake = 0.45;
        this.audio.drum(0, 0.42, 70);
        this.cal.shove(0.7, 0.9);
        this.puffAt(CAL_POS, 7);
        this.mui.punch(-1.8);
        this.set('ready');
      }
    };
  }

  /** Test hook: advances the game by `ms` in fixed steps, independent of the real frame rate. */
  step(ms: number): void {
    this.pause();
    for (let t = 0; t < ms; t += 1000 / 60) {
      this.update(1 / 60);
      if (this.photo) this.render();
    }
    this.render();
  }

  /** Test hook: plays one outcome without timing. */
  force(o: Outcome): void {
    if (this.phase === 'done') this.again();
    const go = () => {
      if (this.phase !== 'ready') return void window.setTimeout(go, 30);
      this.press();
      const z = this.zone;
      this.charge = o === 'weak' ? 0.2 : o === 'good' ? 0.55 : o === 'perfect' ? (z.from + z.to) / 2 : 1;
      this.placeCharge();
      if (o !== 'over') this.release();
    };
    go();
  }

  /* ── frame ── */

  private placeCharge(): void {
    this.mui.root.position.copy(START).addScaledVector(DIR, -BACK * this.charge);
  }

  private update(dt: number): void {
    this.time += dt;
    let s = dt;
    if (this.stop > 0) {
      this.stop -= dt;
      s = 0;
    } else if (this.slowHold > 0) {
      this.slowHold -= dt;
      s = dt * (this.reduced ? Math.max(this.slow, 0.6) : this.slow);
    } else {
      this.slow = damp(this.slow, 1, 6, dt);
      s = dt * this.slow;
    }
    if (this.rush) s = dt * 5;
    this.sim += s;
    if (this.events.length) {
      const due = this.events.filter((e) => e.t <= this.sim);
      if (due.length) {
        this.events = this.events.filter((e) => e.t > this.sim);
        due.forEach((e) => e.f());
      }
    }

    const m = this.mui;
    const root = m.root;
    if (this.phase === 'ready') {
      // small talk: glance between the player and the calendar
      this.idleT += dt;
      const look = Math.sin(this.idleT * 0.75);
      this.yawTo = 1.02;
      m.headYaw = look > 0.35 ? 0.62 : -0.62;
      m.headPitch = look > 0.35 ? -0.14 : 0.02;
      m.headRoll = look > 0.35 ? 0 : 0.08;
      this.cal.look.set(damp(this.cal.look.x, -0.75, 5, dt), damp(this.cal.look.y, -0.7, 5, dt));
    } else if (this.phase === 'charge') this.updateCharge(dt);
    else if (this.phase === 'run') this.updateRun(s);
    else if (this.react) this.updateReact(dt);
    else if (this.playing) this.updateAct(dt);
    else if (this.phase === 'done') {
      this.idleT += dt;
      m.headRoll = Math.sin(this.idleT * 1.6) * 0.13;
      if (this.idleT > 2.6 && !this.hop) {
        this.idleT = 0;
        if (!this.reduced) this.hopTo(HOME, 0.4, 0.26, () => m.punch(1.8));
      }
    }

    if (this.hop) {
      const h = this.hop;
      h.t += s;
      const u = Math.min(h.t / h.d, 1);
      root.position.lerpVectors(h.a, h.b, u);
      root.position.y = 4 * h.h * u * (1 - u);
      if (u >= 1) {
        root.position.y = 0;
        this.hop = null;
        h.end?.();
      }
    }
    this.yaw = damp(this.yaw, this.yawTo, 11, s || dt * 0.05);
    root.rotation.y = this.yaw;
    if (this.phase !== 'run') m.spin.rotation.x = damp(m.spin.rotation.x, 0, 12, s);

    this.calMove?.(s);
    m.update(s, this.sim);
    this.cal.update(s, this.sim, this.floor);
    this.confetti.update(s);
    this.sneeze.update(s);
    this.dust.update(s);
    this.stage.update(this.time);
    this.updateWipe(dt);
    this.shake = Math.max(0, this.shake - dt * 2.4);
    this.updateCamera(dt);
  }

  private updateCharge(dt: number): void {
    const m = this.mui;
    this.yawTo = HEADING;
    if (this.teeter > 0) {
      // hooves over the rim: scramble, then lose
      this.teeter += dt;
      const t = this.teeter;
      m.bodyPitch = -0.28 + (this.reduced ? 0 : Math.sin(t * 21) * 0.13);
      m.gait = this.reduced ? 0.2 : 1;
      m.gaitSpeed = 34;
      m.headPitch = -0.35;
      m.root.position.copy(START).addScaledVector(DIR, -BACK * (1 + 0.06 * Math.sin(t * 15)));
      if (t > 0.5) this.launch('over');
      return;
    }
    this.charge = Math.min(1, this.charge + dt / CHARGE_TIME);
    const c = this.charge;
    this.placeCharge();
    m.gait = 0.32;
    m.gaitSpeed = 13;
    m.scrape = 0.6;
    m.bodyPitch = 0.05 + c * 0.1;
    m.headPitch = 0.12 + c * 0.42;
    m.headYaw = -0.5;
    const inside = c >= this.zone.from && c <= this.zone.to;
    m.glow = inside ? 1 : smoothstep(0.1, this.zone.from, c) * 0.34 * (c > this.zone.to ? 0 : 1);
    this.stepPhase += dt * 7;
    if (this.stepPhase > 1) {
      this.stepPhase = 0;
      this.dust.puff(m.root.position.x + DIR.x * 0.2, 0, m.root.position.z + DIR.z * 0.2, DIR.x * 1.6, DIR.z * 1.6, 0.2);
      this.audio.drum(0, 0.05 + c * 0.07, 150 + c * 60);
    }
    this.cal.mood = inside ? 'panic' : c > 0.35 ? 'worried' : 'grumpy';
    if (inside !== this.inZone) {
      this.inZone = inside;
      this.hooks.onZone(inside);
      if (inside) {
        this.audio.bell(1318, 0, 0.12);
        navigator.vibrate?.(12);
      }
    }
    if (c >= 1) {
      this.teeter = 0.001;
      m.face = 'shock';
      m.glow = 0;
      m.scrape = 0;
      this.audio.stopHum();
      this.cal.mood = 'smug';
    }
  }

  private updateRun(s: number): void {
    const m = this.mui;
    this.runT += s;
    const u = Math.min(this.runT / this.runD, 1);
    m.root.position.lerpVectors(this.from, CONTACT, this.outcome === 'over' ? u : u * u * (0.55 + 0.45 * u));
    if (this.outcome === 'over') {
      // reduced motion: slides in on the belly instead of tumbling
      m.spin.rotation.x = this.reduced ? 0 : u * Math.PI * 4;
      m.root.position.y = this.reduced ? 0 : Math.abs(Math.sin(u * Math.PI * 2)) * 0.22;
    }
    if (Math.random() < 0.6) this.dust.puff(m.root.position.x - DIR.x * 0.3, 0, m.root.position.z - DIR.z * 0.3, -DIR.x * 2, -DIR.z * 2, 0.26);
    if (u >= 1) {
      m.spin.rotation.x = 0;
      m.root.position.y = 0;
      this.impact();
    }
  }

  private updateWipe(dt: number): void {
    if (this.wipeT < 0) return;
    const D = this.wipeDir > 0 ? 0.95 : 0.5;
    this.wipeT = Math.min(1, this.wipeT + dt / D);
    const reach = Math.hypot(this.width / this.height + Math.abs(this.wipeAt.x), 1 + Math.abs(this.wipeAt.y)) * 1.12;
    const k = this.wipeDir > 0 ? easeOutCubic(this.wipeT) * 0.55 + easeInOutCubic(this.wipeT) * 0.45 : 1 - easeInOutCubic(this.wipeT);
    this.wipe = k <= 0.001 ? 0 : k;
    this.stage.setWipe(this.wipeAt.x, this.wipeAt.y, this.wipe >= 0.999 ? 1e3 : this.wipe * reach);
    this.stage.setDawn(saturate(k * 1.3));
    if (this.wipeDir > 0 && !this.dawnSent && this.wipeT > 0.55) {
      this.dawnSent = true;
      this.hooks.onDawn(this.outcome);
    }
    if (this.wipeT >= 1) this.wipeT = -1;
  }

  private project(p: THREE.Vector3, out: THREE.Vector2): THREE.Vector2 {
    v2.copy(p).project(this.camera);
    return out.set((v2.x * this.width) / this.height, v2.y);
  }

  private targetShot(out: Shot): void {
    const a = this.width / this.height;
    const portrait = a < 0.9;
    const p = this.phase;
    out.az = 0;
    if (p === 'done' || (p === 'after' && this.cal.broken && this.wipeT > 0.2)) {
      out.f.copy(HOME).setY(0.86);
      out.w = portrait ? 3.1 : 5;
      out.h = portrait ? 6.6 : 4.4;
      out.nx = portrait ? 0 : 0.4;
      out.ny = portrait ? (this.height < 700 ? -0.28 : -0.36) : -0.2;
      out.el = 0.2;
      return;
    }
    const c = p === 'charge' || p === 'run' ? this.charge : 0;
    out.f.set(-0.1 - c * 0.36, 1.32, 0.2);
    out.w = 4.2 + c * 0.75;
    out.h = portrait ? 5.6 : 5.1 + c * 0.2;
    out.nx = 0;
    out.ny = portrait ? -0.1 : -0.06;
    out.el = 0.3;
    if (p === 'run' || p === 'after') out.w -= 0.3;
    if (this.sheet > 0) {
      out.h = 5.2 / Math.max(0.25, 1 - this.sheet);
      out.ny = this.sheet;
      if (!portrait) {
        out.h = 5.1;
        out.ny = 0;
        out.nx = this.height <= 500 ? -0.42 : -0.36;
      }
    }
  }

  private applyShot(c: Shot, aspect: number, w: number, h: number): void {
    const t = Math.tan((this.camera.fov * Math.PI) / 360) * 2;
    const dist = Math.max(c.w / (t * aspect), c.h / t);
    v1.set(Math.sin(c.az) * Math.cos(c.el), Math.sin(c.el), Math.cos(c.az) * Math.cos(c.el)).multiplyScalar(dist).add(c.f);
    this.camera.position.copy(v1);
    this.camera.lookAt(c.f);
    this.camera.aspect = aspect;
    this.camera.far = dist + 30;
    this.camera.setViewOffset(w, h, (-c.nx * w) / 2, (c.ny * h) / 2, w, h);
    this.dust.setScale((h * (this.renderer.getPixelRatio() || 1)) / (dist * t));
  }

  private goal: Shot = { f: new THREE.Vector3(), nx: 0, ny: 0, w: 4, h: 5, el: 0.27, az: 0 };

  private updateCamera(dt: number, snap = false): void {
    const g = this.goal;
    this.targetShot(g);
    const c = this.cur;
    const k = this.phase === 'charge' ? 7 : this.phase === 'run' ? 9 : 4.2;
    const f = (a: number, b: number) => (snap ? b : damp(a, b, k, dt));
    c.f.set(f(c.f.x, g.f.x), f(c.f.y, g.f.y), f(c.f.z, g.f.z));
    c.nx = f(c.nx, g.nx);
    c.ny = f(c.ny, g.ny);
    c.w = f(c.w, g.w);
    c.h = f(c.h, g.h);
    c.el = f(c.el, g.el);
    c.az = f(c.az, g.az);
    const aspect = this.width / this.height;
    this.applyShot(c, aspect, this.width, this.height);
    if (this.shake > 0 && !this.reduced) {
      const a = this.shake * this.shake * 0.16;
      this.camera.position.x += Math.sin(this.time * 71) * a;
      this.camera.position.y += Math.sin(this.time * 83 + 1) * a;
    }
    this.camera.updateMatrixWorld();
    // the moon hangs behind the calendar, the first sun rises behind Mùi
    const done = this.phase === 'done' || (this.phase === 'after' && this.cal.broken);
    if (done) v1.copy(HOME).setY(1.15);
    else v1.set(0.5, 2.55, -0.6);
    const p = this.project(v1, tmp2);
    const r = done ? clamp(aspect * 0.78, 0.3, 0.56) : clamp(aspect * 0.72, 0.28, 0.5);
    this.disc.set(f(this.disc.x, p.x), f(this.disc.y, p.y), f(this.disc.z, r));
    this.stage.layout(aspect, this.disc.x, this.disc.y, this.disc.z);
    const c01 = this.charge;
    this.stage.bandGlow(this.inZone ? 1 : 0.25 + 0.2 * Math.sin(this.time * 5) + c01 * 0.2, this.phase === 'ready' || this.phase === 'charge');
  }

  private render(): void {
    if (this.photo === 1) {
      this.photo = 0;
      this.takePhoto();
    }
    if (!this.renderer.shadowMap.autoUpdate) this.renderer.shadowMap.needsUpdate = this.odd = !this.odd;
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * Keepsake photo of the frozen impact: the main canvas briefly renders a 4:5 composition, which is copied out and
   * painted over in the same task, so the player never sees it. No resize and no second set of shader programs
   * (both were measured: +350 MB of GPU memory, or a 0.8 s stall on a slow CPU).
   */
  private takePhoto(): void {
    const cv = this.renderer.domElement;
    const a = this.width / this.height;
    const A = PHOTO_W / PHOTO_H;
    // the 4:5 window is the full width on portrait screens, the full height on wide ones
    const sw = a < A ? cv.width : cv.height * A;
    const sh = sw / A;
    const shot: Shot = { f: new THREE.Vector3(0.1, 1.45, 0.2), nx: 0, ny: 0.04 * (sh / cv.height), w: a < A ? 4.5 : 0, h: a < A ? 0 : 5.6, el: 0.26, az: 0 };
    this.applyShot(shot, a, this.width, this.height);
    this.camera.updateMatrixWorld();
    const p = v1.set(0.5, 2.2, -0.6).project(this.camera);
    this.stage.layout(a, p.x * a, p.y, 0.6 * (sh / cv.height));
    this.renderer.render(this.scene, this.camera);
    const c = document.createElement('canvas');
    c.width = PHOTO_W;
    c.height = PHOTO_H;
    const g = c.getContext('2d');
    if (g) {
      g.imageSmoothingQuality = 'high';
      g.drawImage(cv, (cv.width - sw) / 2, (cv.height - sh) / 2, sw, sh, 0, 0, PHOTO_W, PHOTO_H);
      this.hooks.onPhoto(c);
    }
    this.updateCamera(0);
  }

  resize(): void {
    this.width = Math.max(1, window.innerWidth);
    this.height = Math.max(1, window.innerHeight);
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(this.width, this.height, false);
    this.updateCamera(0, true);
  }

  /** Lowers the resolution when the phone cannot hold ~45 FPS. */
  private track(raw: number): void {
    this.fps = lerp(this.fps, 1 / raw, 0.06);
    if (raw > 0.25 || document.hidden) return;
    this.frames++;
    if (raw > 1 / 42) this.slowFrames++;
    if (this.frames < 50) return;
    // drawing the shadows is a third of the work on a slow CPU: refresh them every other frame there
    if (this.slowFrames > 22) this.renderer.shadowMap.autoUpdate = false;
    if (this.slowFrames > 22 && this.ratio > 1) {
      this.ratio = Math.max(1, this.ratio - 0.35);
      this.renderer.setPixelRatio(this.ratio);
      this.renderer.setSize(this.width, this.height, false);
    }
    this.frames = this.slowFrames = 0;
  }

  dispose(): void {
    this.pause();
    this.mui.dispose();
    this.cal.dispose();
    this.stage.dispose();
    this.confetti.dispose();
    this.sneeze.dispose();
    this.dust.dispose();
    this.env.dispose();
    this.renderer.dispose();
  }
}
const tmp2 = new THREE.Vector2();
const ray = new THREE.Raycaster();
/** Mùi as a tap target: horns, ears and belly, a little generous for thumbs. */
const ball = new THREE.Sphere(new THREE.Vector3(), 0.9);
