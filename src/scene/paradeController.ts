import * as THREE from 'three';
import type { AudioEngine } from '../core/audio';
import { ISLAND_TOP, PENTATONIC } from '../core/config';
import { clamp, damp, lerp } from '../core/math';
import { store } from '../core/state';
import { CENTER_WALK_R, DAIS, PARADE_SPAWN, isletOf, resolve, route, sample, type XZ } from '../core/worldLayout';
import { RELATION_INFO, ZODIAC_BY_ID, ZODIACS, combinedBuffs, type CombinedBuffs, type CompanionId, type ZodiacDef } from '../data/zodiacs';
import type { Hud } from '../ui/hud';
import type { Archipelago } from './archipelago';
import type { Goat } from './buildGoat';
import type { World } from './buildWorld';
import { BridgeLanterns, ChimeRing, CoinTrail } from './encounterFx';
import type { Particles } from './particles';
import type { ZodiacParade } from './zodiacs';

/**
 * Rước Xuân gameplay: free roam across the archipelago (keys, thumbstick, tap-to-move routed over
 * the bridges), the four encounter archetypes, recruitment + buffs, guide arrow, La Bàn 12 Cung,
 * follow camera and the Khai Hội trigger. main.ts owns rendering, modes and the finale itself.
 */

export interface ParadeContext {
  camera: THREE.PerspectiveCamera;
  goat: Goat;
  zodiacs: ZodiacParade;
  arch: Archipelago;
  world: World;
  particles: Particles;
  audio: AudioEngine;
  hud: Hud;
  toScreen(v: THREE.Vector3): { x: number; y: number } | null;
  /** Ask main to start the grand finale (goat is near the dais or the player pressed Khai Hội there). */
  startFinale(): void;
  /** A horn clash / headbutt landed: main adds hitstop, camera shake, slash arcs and the drum. */
  impact(pos: THREE.Vector3, power: number): void;
}

export interface CameraPose {
  pos: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
}

type EncounterKind = 'handover' | 'chime' | 'duel' | 'chase';

interface ActiveEncounter {
  def: ZodiacDef;
  kind: EncounterKind;
  t: number;
  replay: boolean;
  done: boolean;
}

const WALK_SPEED = 4.2;
/** Bridge lantern headbutts: base Lộc, respawn seconds, combo window seconds. */
const LANTERN_LOC = 30;
const LANTERN_RESPAWN = 18;
const COMBO_WINDOW = 2.6;
const DUEL_DIST = 2.3;
const MEET_RADIUS = 2.1;
const CATCH_RADIUS = 1.35;
const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const tmpDir = new THREE.Vector3();
const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const seg = new THREE.Line3();
const canopyC = new THREE.Vector3();
const canopyQ = new THREE.Vector3();
const raycaster = new THREE.Raycaster();

export class ParadeController {
  private keys = new Set<string>();
  /**
   * Camera-relative control yaw: snapped to the camera when input starts, then eased towards it while
   * held, so long presses curve naturally with the follow-cam instead of locking (or flipping 180°).
   */
  private basisYaw: number | null = null;
  /** Companion the goat is actively pursuing (tap on a fleeing Rượt Lộc companion). */
  private pursue: CompanionId | null = null;
  private pursueT = 0;
  private stick = { active: false, dx: 0, dy: 0 };
  private path: XZ[] = [];
  private pathStuck = 0;
  private arriveFinale = false;
  private vel = new THREE.Vector3();
  private camYaw = 0;
  private establish = 1;
  private moved = false;
  private encounter: ActiveEncounter | null = null;
  private lastSteps = 0;
  private radarT = 0;
  /** The control hint fades after a few seconds so the portrait view stays clear. */
  private hintT = 0;
  private finaleReady = false;
  /** Arriving at the dais starts the festival automatically only until the first finale. */
  private autoFinale = true;
  private finaleGlide: { t: number; from: XZ } | null = null;
  private pose: CameraPose = { pos: new THREE.Vector3(), target: new THREE.Vector3(), fov: 50 };
  private coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  private buffs: CombinedBuffs = combinedBuffs([]);
  /** Gameplay props (bridge lanterns, Rượt Lộc coins, Gõ Nhịp ring) — main adds this group to the scene. */
  readonly fxGroup = new THREE.Group();
  private lanterns = new BridgeLanterns();
  private coins = new CoinTrail();
  private ring = new ChimeRing();
  private comboT = 0;
  private coinSoundT = 0;
  /** Đấu Sừng: the current charge (both rivals rush in, clash at the middle, spring back). */
  private lungeAnim: { t: number; power: number; hit: boolean } | null = null;
  private duelSide = 1;

  constructor(private ctx: ParadeContext) {
    this.fxGroup.add(this.lanterns.mesh, this.coins.mesh, this.ring.mesh);
  }

  dispose(): void {
    this.lanterns.dispose();
    this.coins.dispose();
    this.ring.dispose();
    this.fxGroup.removeFromParent();
  }

  /** A fleeing companion scatters a lucky coin (zodiacs.onFootprint). */
  dropCoin(pos: THREE.Vector3): void {
    this.coins.drop(pos.x, pos.y, pos.z);
  }

  /* ── lifecycle ── */

  /** Enter Rước Xuân: goat at the plaza facing the south bridge, recruited companions already trailing. */
  enter(): void {
    const g = this.ctx.goat;
    g.roam = true;
    g.charging = false;
    g.pos.set(PARADE_SPAWN.x, this.ground(PARADE_SPAWN.x, PARADE_SPAWN.z), PARADE_SPAWN.z);
    g.heading = 0;
    g.moveSpeed = 0;
    this.vel.set(0, 0, 0);
    // open on the hero framing (camera in front, gate behind the goat) — the reveal ends there too;
    // the camera swings behind Dê Ngọc as soon as the player starts moving
    this.camYaw = Math.PI;
    this.establish = 1;
    this.moved = false;
    this.path = [];
    this.ctx.zodiacs.resetTrail(g.pos.x, g.pos.y, g.pos.z, 0);
    for (const id of store.recruited) this.ctx.zodiacs.recruit(id, true);
    g.setCrest(store.recruited.includes('ngo'));
    this.refreshProgress(false);
    this.lanterns.setVisible(true);
    this.hintT = 7;
    this.ctx.hud.setHint(true, this.coarse ? 'Chạm để đi · kéo để lái' : 'WASD / click để đi · Space: gặp', false);
  }

  exit(): void {
    this.cancelEncounter();
    this.keys.clear();
    this.stickEnd();
    this.path = [];
    this.ctx.arch.setMarker(null);
    this.ctx.arch.setArrow(false);
    this.ctx.hud.setMeetPrompt(null);
    this.lanterns.setVisible(false);
    this.coins.clear();
    this.ring.set(null, 0, false, 1);
    store.setCombo(0);
    const g = this.ctx.goat;
    g.lunge.set(0, 0, 0);
    g.roam = false;
    g.moveSpeed = 0;
    g.heading = 0;
  }

  /** Absolute ground height for the goat's feet at (x, z). */
  ground(x: number, z: number): number {
    return this.ctx.world.islandTopY() + 0.1 + sample(x, z).y;
  }

  get busy(): boolean {
    return !!this.encounter && this.encounter.kind !== 'chase';
  }

  get allRecruited(): boolean {
    return store.recruited.length >= ZODIACS.length;
  }

  /* ── input ── */

  handleKey(code: string, down: boolean): boolean {
    const move = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
    if (move.includes(code)) {
      if (down) this.keys.add(code);
      else this.keys.delete(code);
      return true;
    }
    if ((code === 'Space' || code === 'Enter') && down) {
      if (this.ctx.hud.encounter.press()) return true;
      this.meet();
      return true;
    }
    return false;
  }

  stickUpdate(dx: number, dy: number): void {
    this.stick.active = true;
    this.stick.dx = dx;
    this.stick.dy = dy;
  }

  stickEnd(): void {
    this.stick.active = false;
    this.stick.dx = this.stick.dy = 0;
  }

  /** Tap on the 3D scene (after hotspots declined it): companions first, then tap-to-move. */
  tap(ndc: THREE.Vector2): void {
    if (this.busy) return;
    raycaster.setFromCamera(ndc, this.ctx.camera);
    const id = this.ctx.zodiacs.pick(raycaster.ray, (_, st) => st === 'idle' || st === 'chase' || st === 'parade');
    if (id && this.ctx.zodiacs.status(id) === 'parade') {
      // a parade companion hops for joy and sings its own pentatonic note
      if (this.ctx.zodiacs.cheer(id)) {
        const def = ZODIAC_BY_ID[id];
        this.ctx.audio.pluck(PENTATONIC[def.order % PENTATONIC.length] * (def.order >= 6 ? 1 : 2), 0, 0.2, 1.2);
        this.ctx.particles.sparkle(this.ctx.zodiacs.position(id) ?? this.ctx.goat.pos, 14);
      }
      return;
    }
    if (id) {
      if (this.encounter?.kind === 'chase' && this.encounter.def.id === id) {
        // no instant catch: Dê Ngọc gives chase along the companion's sparkling footprints
        this.pursue = id;
        this.pursueT = 0;
        return;
      }
      const p = this.ctx.zodiacs.position(id);
      if (p && Math.hypot(p.x - this.ctx.goat.pos.x, p.z - this.ctx.goat.pos.z) < MEET_RADIUS + 0.4) this.startEncounter(ZODIAC_BY_ID[id]);
      else this.goToZodiac(id);
      return;
    }
    const hit = this.pickGround(raycaster.ray, tmpV);
    if (!hit) return;
    this.goTo(hit.x, hit.z);
  }

  /**
   * Ray → walkable ground. The bridges arch up to 0.6 above the plaza, so a flat plane misses the
   * spot under the finger; iterate the plane height towards `sample(x, z).y` (converges in 2–3 steps).
   */
  private pickGround(ray: THREE.Ray, out: THREE.Vector3): THREE.Vector3 | null {
    let y = this.ctx.world.islandTopY() + 0.1;
    let ok = false;
    for (let i = 0; i < 4; i++) {
      plane.constant = -y;
      if (!ray.intersectPlane(plane, out)) break;
      ok = true;
      const s = sample(out.x, out.z);
      const ny = this.ground(s.clampedX, s.clampedZ);
      if (Math.abs(ny - y) < 0.01) break;
      y = ny;
    }
    return ok ? out : null;
  }

  goTo(x: number, z: number, toFinale = false, keepPursuit = false): void {
    if (!keepPursuit) this.pursue = null;
    const g = this.ctx.goat.pos;
    this.path = route(g.x, g.z, x, z);
    this.pathStuck = 0;
    this.arriveFinale = toFinale;
    const dest = this.path[this.path.length - 1];
    this.ctx.arch.setMarker(dest.x, dest.z, this.ground(dest.x, dest.z));
  }

  /** Auto-trot to a companion, stopping just in front of it. */
  goToZodiac(id: CompanionId): void {
    const h = this.ctx.zodiacs.position(id) ?? tmpV2.set(this.ctx.zodiacs.home(id).x, 0, this.ctx.zodiacs.home(id).z);
    const g = this.ctx.goat.pos;
    const dx = g.x - h.x;
    const dz = g.z - h.z;
    const d = Math.hypot(dx, dz) || 1;
    this.goTo(h.x + (dx / d) * 1.4, h.z + (dz / d) * 1.4);
  }

  /** Space / Enter / "Gặp" button: meet the nearby companion, or open the festival at the gate. */
  meet(): void {
    if (this.busy) return;
    if (this.encounter?.kind === 'chase' && !this.encounter.done) {
      this.pursue = this.encounter.def.id;
      this.pursueT = 0;
      return;
    }
    if (this.allRecruited) {
      const g = this.ctx.goat.pos;
      if (Math.hypot(g.x, g.z) < CENTER_WALK_R) this.ctx.startFinale();
      else this.goTo(DAIS.x, DAIS.z + 0.4, true);
      return;
    }
    const near = this.ctx.zodiacs.nearestUnmet(this.ctx.goat.pos.x, this.ctx.goat.pos.z);
    if (near && near.dist < MEET_RADIUS + 0.2) this.startEncounter(ZODIAC_BY_ID[near.id]);
    else if (near) this.goToZodiac(near.id);
  }

  /* ── encounters ── */

  startEncounter(def: ZodiacDef, replay = false): void {
    if (this.encounter && !this.encounter.done) return;
    const kind: EncounterKind = def.encounterType === 'HANDOVER' ? 'handover' : def.encounterType === 'CHIME_RHYTHM' ? 'chime' : def.encounterType === 'HORN_DUEL' ? 'duel' : 'chase';
    this.encounter = { def, kind, t: 0, replay, done: false };
    this.path = [];
    this.ctx.arch.setMarker(null);
    this.ctx.hud.setMeetPrompt(null);
    this.ctx.hud.setHint(false);
    const g = this.ctx.goat;
    const z = this.ctx.zodiacs;
    const zp = z.position(def.id) ?? g.pos;
    if (kind !== 'chase') {
      this.vel.set(0, 0, 0);
      // stage the companion in front of the goat, facing it
      let dx = zp.x - g.pos.x;
      let dz = zp.z - g.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.3) {
        dx = Math.sin(g.heading);
        dz = Math.cos(g.heading);
      } else {
        dx /= d;
        dz /= d;
      }
      g.heading = Math.atan2(dx, dz);
      const dist = kind === 'duel' ? DUEL_DIST : 1.9;
      z.setStage(def.id, tmpV.set(g.pos.x + dx * dist, this.ground(g.pos.x, g.pos.z), g.pos.z + dz * dist));
      if (kind === 'duel') {
        // side-on camera: pick the side the follow-cam is already closest to
        const nx = dz;
        const nz = -dx;
        this.duelSide = Math.sin(this.camYaw) * -nx + Math.cos(this.camYaw) * -nz > 0 ? 1 : -1;
      }
    }
    if (kind === 'handover') {
      this.ctx.audio.handover();
      z.bow(def.id);
    } else if (kind === 'chime') {
      this.ctx.hud.encounter.startChime(def, (perfect) => this.finishEncounter(perfect * 40));
    } else if (kind === 'duel') {
      this.ctx.hud.encounter.startDuel(def, (taps) => this.finishEncounter(Math.min(200, taps * 10)));
    } else {
      // replays chase on the island the goat is standing on; first meetings use the companion's islet
      let bounds: { cx: number; cz: number; r: number } | undefined;
      if (replay) {
        const zone = sample(g.pos.x, g.pos.z).zone;
        if (zone.startsWith('islet-')) {
          const isl = isletOf(zone.slice(6) as 'E' | 'N' | 'W' | 'S');
          bounds = { cx: isl.cx, cz: isl.cz, r: isl.walkR };
        } else bounds = { cx: 0, cz: 0.6, r: 2.2 };
        z.setStage(def.id, null);
      }
      z.startChase(def.id, bounds);
      this.ctx.hud.toast(`${def.vietName} chạy mất rồi — chạm vào ${def.vietName} để đuổi theo dấu chân lấp lánh!`, 2800);
    }
  }

  /** Gõ Nhịp: a beat was played (the note itself is sounded by main). */
  chimeHit(_i: number, perfect: boolean): void {
    const e = this.encounter;
    if (!e || e.kind !== 'chime') return;
    this.ring.pulse();
    this.ctx.zodiacs.cheer(e.def.id, true);
    const zp = this.ctx.zodiacs.position(e.def.id);
    if (zp) {
      this.ctx.particles.sparkle(zp, perfect ? 30 : 10);
      if (perfect) this.ctx.particles.petalShower(tmpV.copy(zp).setY(zp.y + 0.6), 8);
    }
  }

  /** Đấu Sừng: "Húc!" — both rivals charge; the clash lands ~0.12 s later. */
  duelHit(_level: number, onBeat: boolean): void {
    const e = this.encounter;
    if (!e || e.kind !== 'duel') return;
    this.lungeAnim = { t: 0, power: onBeat ? 1 : 0.6, hit: false };
    this.ctx.goat.buttPitch = 0.55;
  }

  cancelEncounter(): void {
    this.pursue = null;
    this.lungeAnim = null;
    this.ctx.goat.lunge.set(0, 0, 0);
    if (!this.encounter) return;
    const e = this.encounter;
    this.ctx.hud.encounter.cancel();
    this.ctx.zodiacs.setStage(e.def.id, null);
    if (e.kind === 'chase') {
      if (store.recruited.includes(e.def.id)) this.ctx.zodiacs.recruit(e.def.id);
      else this.ctx.zodiacs.unrecruit(e.def.id);
    }
    this.encounter = null;
  }

  /** Replay a recruited companion's mini-interaction (from the 12 Con Giáp tab). */
  replay(id: CompanionId): void {
    if (this.encounter) this.cancelEncounter();
    const def = ZODIAC_BY_ID[id];
    if (!store.recruited.includes(id)) {
      this.goToZodiac(id);
      return;
    }
    this.startEncounter(def, true);
  }

  private finishEncounter(bonus: number): void {
    const e = this.encounter;
    if (!e || e.done) return;
    e.done = true;
    const { def } = e;
    const z = this.ctx.zodiacs;
    const p = (z.position(def.id) ?? this.ctx.goat.pos).clone();
    z.setStage(def.id, null);
    this.ctx.particles.burst(p, def.relationTag === 'banxuan' ? 'celestial' : 'festive');
    this.ctx.particles.sparkle(p, 40);
    this.ctx.audio.recruitChime();
    if (e.replay) {
      z.recruit(def.id);
      this.addScore(50);
      this.ctx.hud.toast(`Chơi lại cùng ${def.vietName} vui quá! +${50 * this.scoreMult} Lộc`);
    } else {
      store.recruit(def.id);
      z.recruit(def.id);
      if (def.id === 'ngo') this.ctx.goat.setCrest(true);
      this.addScore(def.reward + bonus);
      const n = store.recruited.length + 1;
      this.ctx.hud.showCustomWish('Linh Ấn', RELATION_INFO[def.relationTag].label, `${def.vietName} · ${def.wishTitle}`, def.wishText, RELATION_INFO[def.relationTag].rim);
      const s = this.ctx.toScreen(p);
      if (s) this.ctx.hud.showCallout(`+${(def.reward + bonus) * this.scoreMult} Lộc`, s.x, s.y - 30, 'hot');
      this.ctx.hud.toast(def.buff.chip ? `${def.vietName} gia nhập đoàn rước (${n}/12) — ${def.buff.chip}!` : `${def.vietName} gia nhập đoàn rước! (${n}/12)`, 3000);
      this.refreshProgress(true);
    }
    this.encounter = null;
  }

  private get scoreMult(): number {
    return combinedBuffs(store.recruited).scoreMult;
  }

  private addScore(n: number): void {
    store.addScore(Math.round(n * this.scoreMult));
  }

  /** Recomputes buffs / beacon / HUD after recruitment changes. */
  refreshProgress(announce: boolean): void {
    const buffs = combinedBuffs(store.recruited);
    this.buffs = buffs;
    this.ctx.arch.setLightRadius(1.05 * buffs.bollard);
    this.ctx.hud.setBuffChips(buffs.chips);
    this.ctx.hud.setRecruited(store.recruited, store.badge12);
    const ready = this.allRecruited;
    if (ready && !this.finaleReady && announce) {
      this.ctx.hud.toast('Đủ 12 Con Giáp! Về Cổng Tam Quan Khai Hội', 4200);
      this.ctx.audio.resonance();
    }
    this.finaleReady = ready;
    this.ctx.arch.setBeacon(ready && this.autoFinale && store.state === 'PLAYING');
  }

  /* ── finale glide ── */

  beginFinale(): void {
    this.cancelEncounter();
    this.path = [];
    this.keys.clear();
    this.stickEnd();
    this.ctx.arch.setMarker(null);
    this.ctx.arch.setArrow(false);
    this.ctx.hud.setMeetPrompt(null);
    this.ctx.arch.setBeacon(false);
    this.finaleGlide = { t: 0, from: { x: this.ctx.goat.pos.x, z: this.ctx.goat.pos.z } };
  }

  endFinale(): void {
    this.finaleGlide = null;
    this.autoFinale = false;
    this.ctx.zodiacs.resetTrail(this.ctx.goat.pos.x, this.ctx.goat.pos.y, this.ctx.goat.pos.z, this.ctx.goat.heading);
    this.refreshProgress(false);
  }

  /* ── per frame ── */

  update(dt: number, time: number, playing: boolean): void {
    const g = this.ctx.goat;
    const z = this.ctx.zodiacs;

    if (this.finaleGlide) {
      // glide onto the luminous dais, turning to face the camera
      const f = this.finaleGlide;
      f.t += dt;
      const k = clamp(f.t / 1.2, 0, 1);
      const e = k * k * (3 - 2 * k);
      const nx = lerp(f.from.x, DAIS.x, e);
      const nz = lerp(f.from.z, DAIS.z, e);
      g.moveSpeed = k < 1 ? Math.hypot(nx - g.pos.x, nz - g.pos.z) / Math.max(dt, 1e-3) : 0;
      g.pos.x = nx;
      g.pos.z = nz;
      g.heading = k < 0.6 ? Math.atan2(DAIS.x - f.from.x, DAIS.z - f.from.z + 1e-3) : 0;
      g.groundY = this.ground(g.pos.x, g.pos.z);
      return;
    }

    // desired direction: keys → stick → route
    const cam = this.ctx.camera;
    const inputHeld = this.keys.size > 0 || this.stick.active;
    if (!inputHeld) this.basisYaw = null;
    else {
      cam.getWorldDirection(tmpDir);
      const camYaw = Math.atan2(tmpDir.x, tmpDir.z);
      if (this.basisYaw === null) this.basisYaw = camYaw;
      else {
        // ease towards the camera (shortest way round); slow enough that the swing never feeds back abruptly
        const d = Math.atan2(Math.sin(camYaw - this.basisYaw), Math.cos(camYaw - this.basisYaw));
        this.basisYaw += d * (1 - Math.exp(-1.6 * dt));
      }
    }
    let fx = 0;
    let fz = 1;
    if (this.basisYaw !== null) {
      fx = Math.sin(this.basisYaw);
      fz = Math.cos(this.basisYaw);
    }
    const rx = -fz;
    const rz = fx;
    let ix = 0;
    let iz = 0;
    if (playing && !this.busy) {
      const k = this.keys;
      const fwd = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
      const side = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
      ix = fx * fwd + rx * side;
      iz = fz * fwd + rz * side;
      if (this.stick.active) {
        ix += rx * this.stick.dx - fx * this.stick.dy;
        iz += rz * this.stick.dx - fz * this.stick.dy;
      }
    }
    let manual = Math.hypot(ix, iz);
    if (manual > 0.08) {
      if (manual > 1) {
        ix /= manual;
        iz /= manual;
        manual = 1;
      }
      if (this.path.length) {
        this.path = [];
        this.ctx.arch.setMarker(null);
      }
      this.pursue = null;
    } else if (this.path.length && playing && !this.busy) {
      const wp = this.path[0];
      const dx = wp.x - g.pos.x;
      const dz = wp.z - g.pos.z;
      const d = Math.hypot(dx, dz);
      const last = this.path.length === 1;
      if (d < (last ? 0.12 : 0.35)) {
        this.path.shift();
        this.pathStuck = 0;
        if (!this.path.length) {
          this.ctx.arch.setMarker(null);
          if (this.arriveFinale) {
            this.arriveFinale = false;
            this.ctx.startFinale();
          }
        }
      } else {
        const slow = last ? clamp(d / 0.9, 0.35, 1) : 1;
        ix = (dx / d) * slow;
        iz = (dz / d) * slow;
      }
    }

    const buffs = this.buffs;
    const speed = WALK_SPEED * buffs.speed;
    this.vel.x = damp(this.vel.x, ix * speed, 10, dt);
    this.vel.z = damp(this.vel.z, iz * speed, 10, dt);
    if (!playing || this.busy) this.vel.multiplyScalar(Math.exp(-12 * dt));
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (sp > 0.02) {
      const before = { x: g.pos.x, z: g.pos.z };
      const s = resolve(g.pos.x + this.vel.x * dt, g.pos.z + this.vel.z * dt);
      g.pos.x = s.clampedX;
      g.pos.z = s.clampedZ;
      const progressed = Math.hypot(g.pos.x - before.x, g.pos.z - before.z);
      if (this.path.length && progressed < sp * dt * 0.25) {
        this.pathStuck += dt;
        if (this.pathStuck > 0.6) {
          this.path.shift();
          this.pathStuck = 0;
          if (!this.path.length) this.ctx.arch.setMarker(null);
        }
      }
      if (sp > 0.25) g.heading = Math.atan2(this.vel.x, this.vel.z);
      if (!this.moved && sp > 0.6) this.moved = true;
    }
    g.moveSpeed = sp;
    g.groundY = this.ground(g.pos.x, g.pos.z);
    z.record(g.pos.x, g.groundY, g.pos.z);
    if (this.moved) this.establish = damp(this.establish, 0, 1.2, dt);

    // hoof strikes: tiny petal / spark puffs + soft wooden ticks
    if (g.steps !== this.lastSteps) {
      this.lastSteps = g.steps;
      const hoof = tmpV.set(g.pos.x - Math.sin(g.heading) * 0.3, g.groundY + 0.05, g.pos.z - Math.cos(g.heading) * 0.3);
      this.ctx.particles.sparkle(hoof, buffs.trail ? 5 : buffs.flame ? 4 : 2);
      if (buffs.flame && g.moveSpeed > 1.5) this.ctx.particles.landingPuff(hoof, 3);
      if (buffs.trail || g.steps % 2 === 0) this.ctx.particles.petalShower(tmpV2.copy(hoof).setY(hoof.y + 0.25), buffs.trail ? 4 : 2);
      this.ctx.audio.step(g.steps % 2 === 0);
    }

    if (this.hintT > 0 && playing) {
      this.hintT -= dt;
      if (this.hintT <= 0) this.ctx.hud.setHint(false);
    }
    this.updatePickups(dt, time, playing);
    if (this.finaleGlide) return; // startFinale() may have fired during this update
    this.updateEncounter(dt, playing);
    this.updateGuides(dt, time, playing);
  }

  private updateEncounter(dt: number, playing: boolean): void {
    const e = this.encounter;
    if (!e || e.done) return;
    e.t += dt;
    const z = this.ctx.zodiacs;
    const g = this.ctx.goat;
    if (e.kind === 'handover') {
      // Ngọ bows, the Spring Flame drifts from Ngọ to Dê Ngọc's horns, then Ngọ joins first
      const zp = z.position(e.def.id);
      if (zp && e.t > 0.6 && e.t < 1.6) {
        const k = (e.t - 0.6) / 1.0;
        g.hornsWorld(tmpV2);
        tmpV.copy(zp).lerp(tmpV2, k);
        tmpV.y += Math.sin(k * Math.PI) * 0.8;
        this.ctx.particles.sparkle(tmpV, 3);
      }
      if (e.t > 1.55 && !g.hasCrest) {
        g.setCrest(true);
        this.ctx.hud.flash('gold');
      }
      if (e.t > 2.3) this.finishEncounter(0);
    } else if (e.kind === 'chase') {
      const zp = z.position(e.def.id);
      if (zp && playing && Math.hypot(zp.x - g.pos.x, zp.z - g.pos.z) < CATCH_RADIUS) {
        this.pursue = null;
        this.finishEncounter(80);
      } else if (zp && playing && this.pursue === e.def.id) {
        // re-route towards the fleeing companion a few times a second
        this.pursueT -= dt;
        if (this.pursueT <= 0) {
          this.pursueT = 0.3;
          this.goTo(zp.x, zp.z, false, true);
        }
      }
    } else if (e.kind === 'duel') {
      // both rivals rush into each other, clash at the middle (sparks, shake, hitstop) and spring back
      const zp = z.position(e.def.id);
      const L = this.lungeAnim;
      if (zp && L) {
        L.t += dt;
        let ax = zp.x - g.pos.x;
        let az = zp.z - g.pos.z;
        const d = Math.hypot(ax, az) || 1;
        ax /= d;
        az /= d;
        const k = Math.sin(Math.PI * Math.min(L.t / 0.28, 1));
        const reach = (d - 1.55) * 0.5 * (0.75 + 0.25 * L.power);
        g.lunge.set(ax * reach * k, 0, az * reach * k);
        z.nudge(e.def.id, -ax * reach * k, -az * reach * k);
        if (!L.hit && L.t >= 0.13) {
          L.hit = true;
          const mid = tmpV.copy(g.pos).lerp(zp, 0.5);
          mid.y = g.pos.y + 1.0;
          this.ctx.impact(mid, L.power);
          z.cheer(e.def.id, true);
        }
        if (L.t >= 0.28) {
          this.lungeAnim = null;
          g.lunge.set(0, 0, 0);
          z.nudge(e.def.id, 0, 0);
        }
      }
    }
  }

  /** Bridge lantern headbutts, combo timer, Rượt Lộc coins and the Gõ Nhịp ground ring. */
  private updatePickups(dt: number, time: number, playing: boolean): void {
    const g = this.ctx.goat;
    const b = this.buffs;
    const bob = this.ctx.world.islandTopY() - ISLAND_TOP;
    this.lanterns.update(dt, time, bob);
    this.coinSoundT -= dt;
    if (this.comboT > 0) {
      this.comboT -= dt;
      if (this.comboT <= 0) store.setCombo(0);
    }
    if (playing && !this.busy) {
      const i = this.lanterns.near(g.pos.x, g.pos.z, 0.62 * b.magnet);
      if (i >= 0) {
        const pos = this.lanterns.position(i, tmpV, bob);
        this.lanterns.pop(i, LANTERN_RESPAWN * b.respawn);
        if (!g.airborne) g.tapHop();
        g.buttPitch = 0.5;
        const combo = this.comboT > 0 ? store.combo + 1 : 1;
        store.setCombo(combo);
        this.comboT = COMBO_WINDOW * b.comboWindow;
        const gain = Math.round((LANTERN_LOC + b.lanternBonus) * b.buttMult * (1 + 0.2 * (combo - 1)));
        this.addScore(gain);
        this.ctx.particles.burst(pos, 'festive');
        this.ctx.audio.lanternChime(combo, false);
        this.ctx.impact(pos, 0.35);
        const s = this.ctx.toScreen(pos);
        if (s) {
          this.ctx.hud.showCallout(`+${Math.round(gain * this.scoreMult)}`, s.x, s.y - 10, 'lixi');
          if (combo >= 2) this.ctx.hud.showComboCallout(combo, s.x, s.y - 44);
        }
      }
    }
    this.coins.update(dt, time, playing ? g.pos : null, 0.6 * b.magnet, (p) => {
      this.addScore(5);
      this.ctx.particles.sparkle(p, 8);
      if (this.coinSoundT <= 0) {
        this.coinSoundT = 0.12;
        this.ctx.audio.coin();
      }
    });
    const e = this.encounter;
    if (e && e.kind === 'chime' && !e.done) {
      const zp = this.ctx.zodiacs.position(e.def.id);
      const scale = this.ctx.hud.encounter.chimeScale;
      this.ring.set(zp && scale !== null ? tmpV2.set(zp.x, this.ground(zp.x, zp.z) - 0.08, zp.z) : null, scale ?? 0, this.ctx.hud.encounter.chimeReady, dt);
    } else this.ring.set(null, 0, false, dt);
  }

  private updateGuides(dt: number, time: number, playing: boolean): void {
    const g = this.ctx.goat;
    const z = this.ctx.zodiacs;
    const hud = this.ctx.hud;
    const near = z.nearestUnmet(g.pos.x, g.pos.z);
    let target: XZ | null = null;
    if (this.allRecruited) target = DAIS;
    else if (near) target = { x: near.pos.x, z: near.pos.z };

    // proximity: Ngọ greets on its own; others get a "Gặp [Tên]" prompt
    let prompt: string | null = null;
    let festive = false;
    if (playing && !this.encounter) {
      if (this.allRecruited) {
        prompt = 'Khai Hội';
        festive = true;
        if (this.autoFinale && Math.hypot(g.pos.x - DAIS.x, g.pos.z - DAIS.z) < 1.6) this.ctx.startFinale();
      } else if (near && near.dist < MEET_RADIUS) {
        if (near.id === 'ngo') this.startEncounter(ZODIAC_BY_ID.ngo);
        else prompt = `Gặp ${ZODIAC_BY_ID[near.id].vietName}`;
      }
    } else if (playing && this.encounter?.kind === 'chase' && !this.encounter.done && this.pursue !== this.encounter.def.id) {
      prompt = `Đuổi theo ${this.encounter.def.vietName}`;
    }
    hud.setMeetPrompt(prompt, festive);

    const showArrow = playing && !!target && !this.busy && Math.hypot(target.x - g.pos.x, target.z - g.pos.z) > 2.3;
    if (showArrow && target) this.ctx.arch.setArrow(true, g.pos.x, g.pos.z, g.groundY, target.x - g.pos.x, target.z - g.pos.z);
    else this.ctx.arch.setArrow(false);

    // La Bàn 12 Cung at ~12 Hz
    this.radarT -= dt;
    if (this.radarT <= 0) {
      this.radarT = 0.08;
      const pips = ZODIACS.filter((d) => !store.recruited.includes(d.id)).map((d) => {
        const p = z.position(d.id);
        return { x: p ? p.x : 0, z: p ? p.z : 0, color: RELATION_INFO[d.relationTag].rim };
      });
      // Tuất "Đánh Hơi": the compass also shows the lantern lộc on the bridges
      if (this.buffs.sniff) this.lanterns.forEachActive((x, zz) => pips.push({ x, z: zz, color: '#ffd24a' }));
      const cam = this.ctx.camera;
      cam.getWorldDirection(tmpDir);
      hud.radar.draw(g.pos.x, g.pos.z, g.heading, Math.atan2(tmpDir.x, tmpDir.z), pips, this.allRecruited, time);
    }
  }

  /* ── camera ── */

  /** Damped follow-cam: slightly elevated behind Dê Ngọc, dollying closer during face-to-face encounters. */
  cameraPose(dt: number, aspect: number): CameraPose {
    const g = this.ctx.goat;
    const sp = g.moveSpeed;
    let d = g.heading - this.camYaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    // follow the heading while moving, but never swing round when the goat walks towards the camera
    if (sp > 0.5 && (Math.abs(d) < 2.0 || this.establish > 0.25)) this.camYaw += d * (1 - Math.exp(-(this.path.length ? 1.6 : 1.9) * dt));
    const portrait = clamp((1 - aspect) / 0.55, 0, 1);
    let D = lerp(7.2, 9.4, portrait);
    let H = lerp(4.6, 5.8, portrait);
    const fov = lerp(50, 62, portrait);
    // the longer the parade, the higher and further the camera, so the whole ribbon stays in view
    const n = store.recruited.length;
    D *= (1 + 0.75 * this.establish) * (1 + n * 0.028);
    H *= (1 + 0.65 * this.establish) * (1 + n * 0.055);
    const e = this.encounter;
    const p = this.pose;
    p.target.set(g.pos.x, g.pos.y + 1.2, g.pos.z);
    if (e && e.kind === 'duel' && !e.done) {
      // Đấu Sừng: a side-on shot across the two rivals
      const zp = this.ctx.zodiacs.position(e.def.id);
      if (zp) {
        const mx = (g.pos.x + zp.x) / 2;
        const mz = (g.pos.z + zp.z) / 2;
        let ax = zp.x - g.pos.x;
        let az = zp.z - g.pos.z;
        const l = Math.hypot(ax, az) || 1;
        ax /= l;
        az /= l;
        const nx = az * this.duelSide;
        const nz = -ax * this.duelSide;
        const back = lerp(6.0, 7.6, portrait);
        p.target.set(mx, g.pos.y + 1.0, mz);
        p.pos.set(mx + nx * back, g.pos.y + lerp(2.4, 3.0, portrait), mz + nz * back);
        p.fov = lerp(42, 56, portrait);
        return p;
      }
    }
    if (e && e.kind !== 'chase') {
      const dolly = e.kind === 'handover' ? 0.62 : 0.82;
      D *= dolly;
      H *= dolly + 0.08;
      const zp = this.ctx.zodiacs.position(e.def.id);
      if (zp) p.target.lerp(tmpV.copy(zp).setY(g.pos.y + 1.1), 0.5);
    } else {
      p.target.x += Math.sin(this.camYaw) * 1.4;
      p.target.z += Math.cos(this.camYaw) * 1.4;
    }
    p.pos.set(g.pos.x - Math.sin(this.camYaw) * D, g.pos.y + H, g.pos.z - Math.cos(this.camYaw) * D);
    // stay above the gate roof and astrolabe whenever the camera hovers over the sanctuary
    if (Math.hypot(p.pos.x, p.pos.z) < 4.3) p.pos.y = Math.max(p.pos.y, ISLAND_TOP + 5.6);
    this.clearCanopy(p);
    p.fov = fov;
    return p;
  }

  /**
   * The mai/đào canopy sits right beside the east bridge mouth: if the line of sight to Dê Ngọc passes
   * through it, lift the camera (in 0.45 steps, up to +4) until the view is clear. main damps the pose.
   */
  private clearCanopy(p: CameraPose): void {
    const c = this.ctx.world.treeGroup.localToWorld(canopyC.set(0.05, 2.25, 0));
    const r = 1.55 * this.ctx.world.treeGroup.scale.x;
    for (let i = 0; i < 9; i++) {
      seg.set(p.pos, p.target);
      seg.closestPointToPoint(c, true, canopyQ);
      if (canopyQ.distanceTo(c) > r) return;
      p.pos.y += 0.45;
    }
  }
}
