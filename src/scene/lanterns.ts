import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GOAT_Z, LANTERN_RADIUS, PALETTE } from '../core/config';
import { clamp, easeOutBack } from '../core/math';
import { makeGlowTexture, makeLanternBump, makeLanternTexture } from '../core/textures';
import { lathe, taperedTube } from './geom';

export type LanternKind = 'festive' | 'celestial';

export interface LanternZone {
  halfW: number;
  yMin: number;
  yMax: number;
}

export interface Lantern {
  kind: LanternKind;
  group: THREE.Group;
  tassel: THREE.Group;
  ring: THREE.Group | null;
  active: boolean;
  popping: number; // >0 while the hit animation plays
  respawnAt: number;
  appear: number; // 0..1 spawn scale-in
  pos: THREE.Vector3;
  anchor: THREE.Vector3;
  vx: number;
  phase: number;
  index: number;
}

const FESTIVE_COUNT = 6;
const CELESTIAL_COUNT = 2;

/** Lantern pool: festive (score + wish) and celestial (Giọt Thiên Hà) lanterns. */
export class LanternField {
  readonly group = new THREE.Group();
  readonly lanterns: Lantern[] = [];
  /** Hit radius multiplier is applied in checkHit (generous by design). */
  readonly radius = LANTERN_RADIUS;
  private time = 0;
  private ignite = 0;
  private suspended = false;
  private suspendT = 0;
  /** Leave timing: the finale clears in 0.8 s; the Rước Xuân hand-off floats them up one by one. */
  private leaveDur = 0.8;
  private leaveStagger = 0;
  private riseK = 4;
  private disposables: Array<{ dispose(): void }> = [];
  private rand = Math.random;

  constructor() {
    const festiveTex = makeLanternTexture('festive');
    const celestialTex = makeLanternTexture('celestial');
    const glowTex = makeGlowTexture();
    const bumpTex = makeLanternBump();

    // ribbed silk body: lathe with angular ridge modulation
    const bodyProfile: Array<[number, number]> = [];
    for (let i = 0; i <= 22; i++) {
      const t = i / 22;
      const y = -0.36 + 0.72 * t;
      const r = 0.15 + 0.27 * Math.pow(Math.sin(Math.PI * t), 0.75);
      bodyProfile.push([r, y]);
    }
    const bodyGeo = lathe(bodyProfile, 64);
    const bp = bodyGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < bp.count; i++) {
      const x = bp.getX(i);
      const z = bp.getZ(i);
      const a = Math.atan2(z, x);
      const k = 1 - 0.07 * Math.pow(1 - Math.abs(Math.cos(a * 8)), 0.7);
      bp.setX(i, x * k);
      bp.setZ(i, z * k);
    }
    bodyGeo.computeVertexNormals();

    const capTop = lathe([[0.17, 0.33], [0.19, 0.36], [0.185, 0.4], [0.13, 0.43], [0.05, 0.45], [0.0, 0.46]], 24);
    const capBottom = lathe([[0.0, -0.46], [0.05, -0.45], [0.13, -0.43], [0.185, -0.4], [0.19, -0.36], [0.17, -0.33]], 24);
    const knob = new THREE.SphereGeometry(0.035, 10, 8).translate(0, 0.49, 0);
    const capGeo = mergeGeometries([capTop, capBottom, knob]);
    [capTop, capBottom, knob].forEach((g) => g.dispose());

    const cord = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.1, 0.01), new THREE.Vector3(0, -0.16, 0)]);
    const cordGeo = taperedTube(cord, 6, 5, 0.012, 0.012);
    const fringeGeo = lathe([[0.0, -0.16], [0.025, -0.17], [0.03, -0.22], [0.05, -0.38], [0.058, -0.42], [0.0, -0.42]], 14);
    const ringGeo = new THREE.TorusGeometry(0.66, 0.022, 8, 72);

    // Inner warm glow is clamped so ribs, bands and the "Lộc" motif stay legible under bloom.
    const festiveMat = new THREE.MeshStandardMaterial({
      map: festiveTex,
      emissiveMap: festiveTex,
      emissive: new THREE.Color('#ffd9b0'),
      emissiveIntensity: 0.58,
      bumpMap: bumpTex,
      bumpScale: 2.2,
      roughness: 0.62,
    });
    const celestialMat = new THREE.MeshStandardMaterial({
      map: celestialTex,
      emissiveMap: celestialTex,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0.62,
      bumpMap: bumpTex,
      bumpScale: 1.8,
      roughness: 0.4,
    });
    const goldMat = new THREE.MeshStandardMaterial({ color: PALETTE.gold, metalness: 1, roughness: 0.3 });
    const tasselMat = new THREE.MeshStandardMaterial({ color: '#d8343a', roughness: 0.7, emissive: new THREE.Color('#5a0a0a') });
    const tasselCelestialMat = new THREE.MeshStandardMaterial({ color: '#e8fbff', roughness: 0.5, emissive: new THREE.Color('#2a6a80') });
    const ringMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(PALETTE.celestial) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform vec3 uColor; varying vec2 vUv;
        void main() {
          float flow = fract(vUv.x * 6.0 - uTime * 0.8);
          float dash = smoothstep(0.0, 0.25, flow) * smoothstep(1.0, 0.55, flow);
          float a = 0.35 + 0.65 * dash;
          gl_FragColor = vec4(uColor * (1.2 + dash * 1.4), a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    // tiny soft spark under each lantern (the flame) instead of a big blurry halo
    const festiveGlow = new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color('#ffb060').multiplyScalar(0.9), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    const celestialGlow = new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(PALETTE.celestial).multiplyScalar(0.45), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });

    this.disposables.push(
      festiveTex, celestialTex, glowTex, bumpTex, bodyGeo, capGeo, cordGeo, fringeGeo, ringGeo,
      festiveMat, celestialMat, goldMat, tasselMat, tasselCelestialMat, ringMat, festiveGlow, celestialGlow,
    );
    this.ringMat = ringMat;

    const total = FESTIVE_COUNT + CELESTIAL_COUNT;
    for (let i = 0; i < total; i++) {
      const kind: LanternKind = i < FESTIVE_COUNT ? 'festive' : 'celestial';
      const group = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, kind === 'festive' ? festiveMat : celestialMat);
      const caps = new THREE.Mesh(capGeo, goldMat);
      const tassel = new THREE.Group();
      tassel.position.y = -0.46;
      tassel.add(new THREE.Mesh(cordGeo, goldMat), new THREE.Mesh(fringeGeo, kind === 'festive' ? tasselMat : tasselCelestialMat));
      const glow = new THREE.Sprite(kind === 'festive' ? festiveGlow : celestialGlow);
      if (kind === 'festive') {
        glow.scale.setScalar(0.32);
        glow.position.y = -0.4; // flame spark at the lantern mouth
      } else {
        glow.scale.setScalar(1.35);
      }
      group.add(body, caps, tassel, glow);
      let ring: THREE.Group | null = null;
      if (kind === 'celestial') {
        ring = new THREE.Group();
        const r1 = new THREE.Mesh(ringGeo, ringMat);
        const r2 = new THREE.Mesh(ringGeo, ringMat);
        r2.scale.setScalar(0.82);
        r2.rotation.x = Math.PI / 2.4;
        r1.rotation.x = Math.PI / 2;
        ring.add(r1, r2);
        group.add(ring);
      }
      group.visible = false;
      this.group.add(group);
      this.lanterns.push({
        kind,
        group,
        tassel,
        ring,
        active: false,
        popping: 0,
        respawnAt: kind === 'celestial' && i > FESTIVE_COUNT ? 6 : 0,
        appear: 0,
        pos: new THREE.Vector3(),
        anchor: new THREE.Vector3(),
        vx: 0,
        phase: Math.random() * Math.PI * 2,
        index: i,
      });
    }
  }

  private ringMat: THREE.ShaderMaterial;

  /** Place every lantern for the reveal (they ignite sequentially via setIgnite). */
  layout(zone: LanternZone): void {
    this.lanterns.forEach((l, i) => {
      if (l.kind === 'celestial' && i > FESTIVE_COUNT) {
        l.active = false;
        l.group.visible = false;
        l.respawnAt = this.time + 8;
        return;
      }
      this.spawn(l, zone, i / this.lanterns.length);
      l.appear = 0;
    });
  }

  private spawn(l: Lantern, zone: LanternZone, spread?: number): void {
    const r = this.rand;
    l.active = true;
    l.popping = 0;
    l.appear = 0;
    l.group.visible = true;
    l.group.scale.setScalar(0.001);
    if (l.kind === 'celestial') {
      const x = (r() * 2 - 1) * zone.halfW * 0.7;
      const y = zone.yMin + 0.8 + r() * (zone.yMax - zone.yMin - 2.0);
      l.anchor.set(x, y, GOAT_Z + (r() - 0.5) * 0.3);
      l.vx = 0;
    } else {
      const t = spread !== undefined ? spread : r();
      const x = (t * 2 - 1) * zone.halfW;
      const y = zone.yMin + r() * (zone.yMax - zone.yMin);
      l.anchor.set(x, y, GOAT_Z + (r() - 0.5) * 0.6);
      l.vx = (r() < 0.5 ? -1 : 1) * (0.35 + r() * 0.55);
    }
    l.pos.copy(l.anchor);
  }

  setIgnite(p: number): void {
    this.ignite = p;
  }

  /** Lanterns drift away during the climax; resume brings them back. */
  setSuspended(s: boolean): void {
    this.suspended = s;
    this.suspendT = 0;
    this.leaveDur = 0.8;
    this.leaveStagger = 0;
    this.riseK = 4;
  }

  /**
   * Gentle hand-off (reveal → Rước Xuân): the freshly lit lanterns drift up into the night one after
   * another instead of vanishing. Same suspended state, so `setSuspended(false)` brings them back.
   */
  release(): void {
    this.suspended = true;
    this.suspendT = 0;
    this.leaveDur = 1.6;
    this.leaveStagger = 0.12;
    this.riseK = 1.1;
  }

  /** True while any lantern is still visible (used to keep updating them during a release). */
  get anyVisible(): boolean {
    return this.lanterns.some((l) => l.active);
  }

  get suspendedState(): boolean {
    return this.suspended;
  }

  /** Generous sphere test: goatRadius + lanternRadius * 1.45. */
  checkHit(center: THREE.Vector3, goatRadius: number): Lantern | null {
    if (this.suspended) return null;
    const reach = goatRadius + this.radius * 1.45;
    let best: Lantern | null = null;
    let bestD = reach * reach;
    for (const l of this.lanterns) {
      if (!l.active || l.popping > 0 || l.appear < 0.5) continue;
      const d = l.pos.distanceToSquared(center);
      if (d < bestD) {
        bestD = d;
        best = l;
      }
    }
    return best;
  }

  pop(l: Lantern): void {
    l.popping = 0.16;
    l.respawnAt = this.time + (l.kind === 'celestial' ? 1.1 + this.rand() * 0.9 : 1.2 + this.rand() * 1.6);
  }

  activeCelestialCount(): number {
    return this.lanterns.filter((l) => l.kind === 'celestial' && l.active && l.popping <= 0).length;
  }

  update(dt: number, time: number, zone: LanternZone): void {
    this.time = time;
    this.ringMat.uniforms.uTime.value = time;
    if (this.suspended) this.suspendT += dt;
    const celestialSlots = this.lanterns.filter((l) => l.kind === 'celestial');
    const anyCelestial = celestialSlots.some((l) => l.active);

    for (const l of this.lanterns) {
      // ignite order during reveal
      const igniteGate = clamp((this.ignite * this.lanterns.length - l.index) * 1.5, 0, 1);

      if (!l.active) {
        if (this.suspended || this.ignite < 1) continue;
        let due = time >= l.respawnAt;
        // guarantee a celestial lantern within ~2–3 s
        if (l.kind === 'celestial') {
          if (!anyCelestial && l === celestialSlots[0]) due = due || time >= l.respawnAt - 0.5;
          else if (l !== celestialSlots[0]) due = due && this.rand() < 0.006;
        }
        if (due) this.spawn(l, zone);
        continue;
      }

      if (l.popping > 0) {
        l.popping -= dt;
        const p = 1 - l.popping / 0.16;
        l.group.scale.setScalar(1 + p * 0.45);
        if (l.popping <= 0) {
          l.active = false;
          l.group.visible = false;
        }
        continue;
      }

      l.appear = Math.min(1, l.appear + dt * 1.6);
      const s = easeOutBack(l.appear) * igniteGate;
      const lt = Math.max(0, this.suspendT - l.index * this.leaveStagger);
      const leave = this.suspended ? clamp(1 - lt / this.leaveDur, 0, 1) : 1;
      l.group.scale.setScalar(Math.max(0.001, s * leave));
      if (this.suspended && leave <= 0) {
        l.active = false;
        l.group.visible = false;
        l.respawnAt = 0;
        continue;
      }

      if (l.kind === 'festive') {
        l.anchor.x += l.vx * dt;
        if (Math.abs(l.anchor.x) > zone.halfW + 0.6) {
          // wrap to the other side with a fresh height
          l.anchor.x = -Math.sign(l.anchor.x) * (zone.halfW + 0.4);
          l.anchor.y = zone.yMin + this.rand() * (zone.yMax - zone.yMin);
          l.appear = 0;
        }
        l.pos.set(l.anchor.x, l.anchor.y + Math.sin(time * 0.9 + l.phase) * 0.35, l.anchor.z);
      } else {
        // stay reachable even if the viewport narrowed after spawning (rotation / resize)
        const sway = Math.min(0.9, zone.halfW * 0.2);
        l.anchor.x = clamp(l.anchor.x, -zone.halfW * 0.75, zone.halfW * 0.75);
        l.pos.set(
          l.anchor.x + Math.sin(time * 0.45 + l.phase) * sway,
          l.anchor.y + Math.sin(time * 0.8 + l.phase * 2) * 0.45,
          l.anchor.z,
        );
        if (l.ring) {
          l.ring.rotation.y = time * 1.4;
          l.ring.rotation.z = Math.sin(time * 0.7 + l.phase) * 0.3;
        }
      }
      // keep inside current zone (resize / portrait)
      l.pos.x = clamp(l.pos.x, -zone.halfW - 0.8, zone.halfW + 0.8);
      if (this.suspended) {
        const lt2 = Math.max(0, this.suspendT - l.index * this.leaveStagger);
        l.pos.y += lt2 * lt2 * this.riseK + lt2 * (this.leaveStagger > 0 ? 1.2 : 0);
      }
      l.group.position.copy(l.pos);
      l.group.rotation.z = Math.sin(time * 1.1 + l.phase) * 0.08;
      l.group.rotation.y = time * 0.3 + l.phase;
      l.tassel.rotation.z = Math.sin(time * 2.3 + l.phase) * 0.25;
      l.tassel.rotation.x = Math.cos(time * 1.9 + l.phase) * 0.15;
    }
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.group.removeFromParent();
  }
}
