import * as THREE from 'three';
import type { AudioEngine } from '../core/audio';
import { GRAVITY, PALETTE } from '../core/config';
import { ZODIACS } from '../data/zodiacs';
import { SUPER_LEAP_VY, type Goat } from '../scene/buildGoat';
import type { World } from '../scene/buildWorld';
import type { Particles } from '../scene/particles';
import type { ZodiacParade } from '../scene/zodiacs';

/** The dais glide lasts 1.2 s; the super leap follows right after. */
const LEAP_DELAY = 1.25;

export interface FinaleDeps {
  goat: Goat;
  zodiacs: ZodiacParade;
  particles: Particles;
  world: World;
  audio: AudioEngine;
  /** Raises main's camera shake to at least `v`. */
  shake(v: number): void;
}

const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();

/**
 * Đại Hội Đinh Mùi 2027 timeline (Rước Xuân finale), driven by main's simulation clock:
 * 0.35 s anticipation burst at the basin → 1.25 s Dê Ngọc super-leaps off the dais while the eleven
 * companions fire their beams into its horns and the reverse waterfall erupts upward in step →
 * twin burst at the apex → on touchdown a golden shock ring and the whole horseshoe bows.
 */
export class ParadeFinaleTimeline {
  private leapAt = -1;
  private apexAt = -1;
  private landBow = true;
  private queue: Array<{ at: number; pos: THREE.Vector3; hue: number }> = [];

  constructor(private d: FinaleDeps) {}

  begin(time: number): void {
    this.leapAt = time + LEAP_DELAY;
    this.apexAt = this.leapAt + SUPER_LEAP_VY / GRAVITY;
    this.landBow = false;
    const w = this.d.world;
    const curve = w.waterfallCurve;
    for (let i = 0; i < 9; i++) {
      const pos = w.island.localToWorld(curve.getPointAt(0.25 + i * 0.09, new THREE.Vector3()));
      // one anticipation burst at the basin, then the cascade climbs with the goat
      const at = i === 0 ? time + 0.35 : this.leapAt + (i - 1) * ((this.apexAt - this.leapAt) / 8);
      this.queue.push({ at, pos, hue: i % 2 === 0 ? 0 : 1 });
    }
  }

  reset(): void {
    this.leapAt = this.apexAt = -1;
    this.landBow = true;
    this.queue.length = 0;
  }

  /** `live` = the parade finale is the current state (beams track the horns, leap and apex fire). */
  update(time: number, live: boolean): void {
    const { goat, zodiacs, particles, world, audio } = this.d;
    if (live) goat.hornsWorld(zodiacs.beamTarget);
    if (this.leapAt > 0 && time >= this.leapAt) {
      this.leapAt = -1;
      if (live && goat.superLeap()) {
        // the eleven companions pour their light into Dê Ngọc's horns as it takes off
        zodiacs.fireBeams();
        audio.whoosh(1);
        particles.landingPuff(goat.pos, 12);
        world.spawnRing(tmpV.set(goat.pos.x, goat.pos.y + 0.04, goat.pos.z), 2.4, '#b7f0ff');
        this.d.shake(0.12);
      } else this.apexAt = -1;
    }
    if (this.apexAt > 0 && time >= this.apexAt) {
      this.apexAt = -1;
      if (live) {
        const h = goat.hornsWorld(tmpV);
        particles.skyBurst(tmpV2.set(h.x - 1.6, h.y + 1.4, h.z - 0.6), 0);
        particles.skyBurst(tmpV2.set(h.x + 1.6, h.y + 1.4, h.z - 0.6), 1);
        particles.sparkle(h, 48);
        audio.fireworkThump();
        this.d.shake(0.1);
      }
    }
    while (this.queue.length && this.queue[0].at <= time) {
      const fx = this.queue.shift() as { at: number; pos: THREE.Vector3; hue: number };
      particles.skyBurst(fx.pos, fx.hue);
      particles.splash(fx.pos, 18);
    }
  }

  /** Goat touched down during the parade finale: shock ring + the horseshoe bows in unison (once). */
  onLand(pos: THREE.Vector3): void {
    if (this.landBow) return;
    this.landBow = true;
    this.d.world.spawnRing(tmpV2.set(pos.x, pos.y + 0.04, pos.z), 4.2, PALETTE.gold);
    this.d.audio.gong(0, 0.1);
    this.d.shake(0.12);
    for (const z of ZODIACS) this.d.zodiacs.bow(z.id);
  }
}
