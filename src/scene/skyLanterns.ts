import * as THREE from 'three';
import { ISLAND_TOP, LAKE_Y } from '../core/config';
import { clamp, easeOutCubic, mulberry32 } from '../core/math';
import type { WishLantern } from '../core/state';
import { makeGlowTexture, makePaperLanternTexture } from '../core/textures';
import { lathe } from './geom';

const FLOCK = 64;
/** Flock lanterns emerge just under the horizon line (camera eye height) so they never sit on the lake. */
const FLOCK_Y0 = LAKE_Y + 8;
const FLOCK_SPAN = 38;
const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpS = new THREE.Vector3();
const tmpP = new THREE.Vector3();
const tmpE = new THREE.Euler();

interface UserLantern {
  data: WishLantern;
  group: THREE.Group;
  from: THREE.Vector3;
  to: THREE.Vector3;
  age: number;
  /** Seconds the current flight (launch or re-layout glide) takes. */
  dur: number;
  gift: boolean;
  /** Stable 0..11 slot used by the 360° Rước Xuân layout. */
  slot: number;
}

export type LanternLayout = 'classic' | 'parade';

/** Sky-lantern silhouette: wider at the top, open mouth below (paper kongming style). */
function skyLanternGeometry(): THREE.LatheGeometry {
  return lathe([[0.16, -0.32], [0.24, -0.2], [0.3, 0.05], [0.32, 0.22], [0.26, 0.32], [0.0, 0.36]], 20);
}

/**
 * Hội Hoa Đăng: an instanced flock of distant paper lanterns rising from the horizon (tier 5–6),
 * each with a soft additive glow (one Points draw for the whole flock); plus the player's own
 * wish lanterns ("Thả Đèn") and the golden gift lantern that carries a sender's wish.
 */
export class SkyLanterns {
  readonly group = new THREE.Group();
  private flock: THREE.InstancedMesh;
  private flockData: Float32Array; // x, z, y0, speed, phase, scale
  private glow: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private glowPos: Float32Array;
  private glowAlpha: Float32Array;
  private level = 0;
  private surge = 0;
  private surgeTarget = 0;
  private climb = 0;
  private users: UserLantern[] = [];
  private userGeo: THREE.LatheGeometry;
  private userMat: THREE.MeshStandardMaterial;
  private giftMat: THREE.MeshStandardMaterial;
  private flameMat: THREE.SpriteMaterial;
  private giftHaloMat: THREE.SpriteMaterial;
  private disposables: Array<{ dispose(): void }> = [];
  private layout: LanternLayout = 'classic';

  constructor(pointScale: { value: number }) {
    const geo = skyLanternGeometry();
    const colors = new Float32Array(geo.attributes.position.count * 3);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const c = new THREE.Color();
    const bottom = new THREE.Color('#fff0c0');
    const top = new THREE.Color('#e0562c');
    for (let i = 0; i < pos.count; i++) {
      c.copy(bottom).lerp(top, clamp((pos.getY(i) + 0.32) / 0.68, 0, 1));
      colors.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const flockMat = new THREE.MeshBasicMaterial({ vertexColors: true }); // opaque: far away, no blending/sorting cost
    flockMat.color.setScalar(1.25);
    this.flock = new THREE.InstancedMesh(geo, flockMat, FLOCK);
    this.flock.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.flock.frustumCulled = false;
    this.flockData = new Float32Array(FLOCK * 6);
    const rand = mulberry32(55);
    for (let i = 0; i < FLOCK; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      // depth spread keeps a clear corridor behind the island
      this.flockData.set([side * (7 + rand() * 52), -30 - rand() * 60, rand() * FLOCK_SPAN, 0.32 + rand() * 0.4, rand() * 6.28, 0.7 + rand() * 1.0], i * 6);
    }

    // warm halo per flock lantern: a single additive Points draw
    this.glowPos = new Float32Array(FLOCK * 3);
    this.glowAlpha = new Float32Array(FLOCK);
    const glowSize = new Float32Array(FLOCK);
    for (let i = 0; i < FLOCK; i++) glowSize[i] = this.flockData[i * 6 + 5] * 2.4;
    const gGeo = new THREE.BufferGeometry();
    gGeo.setAttribute('position', new THREE.BufferAttribute(this.glowPos, 3).setUsage(THREE.DynamicDrawUsage));
    gGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.glowAlpha, 1).setUsage(THREE.DynamicDrawUsage));
    gGeo.setAttribute('aSize', new THREE.BufferAttribute(glowSize, 1));
    const gMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uScale: pointScale, uColor: { value: new THREE.Color('#ffae5c') } },
      vertexShader: /* glsl */ `
        uniform float uScale; attribute float aAlpha; attribute float aSize; varying float vA;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          vA = aAlpha;
          gl_PointSize = aAlpha <= 0.001 ? 0.0 : aSize * uScale / max(-mv.z, 0.1);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; varying float vA;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float a = exp(-dot(p, p) * 4.5) * vA * 0.55;
          if (a < 0.01) discard;
          gl_FragColor = vec4(uColor, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.glow = new THREE.Points(gGeo, gMat);
    this.glow.frustumCulled = false;
    this.group.add(this.flock, this.glow);

    this.userGeo = skyLanternGeometry();
    const paper = makePaperLanternTexture();
    this.userMat = new THREE.MeshStandardMaterial({ map: paper, emissiveMap: paper, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0.6, roughness: 0.8, side: THREE.DoubleSide });
    this.giftMat = new THREE.MeshStandardMaterial({ map: paper, emissiveMap: paper, emissive: new THREE.Color('#ffd27a'), emissiveIntensity: 1.1, roughness: 0.6, side: THREE.DoubleSide });
    const glowTex = makeGlowTexture();
    this.flameMat = new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color('#ffc070'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    this.giftHaloMat = new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color('#f6c85f').multiplyScalar(0.7), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    this.disposables.push(geo, flockMat, gGeo, gMat, this.userGeo, paper, this.userMat, this.giftMat, glowTex, this.flameMat, this.giftHaloMat);
  }

  /** 0..1 — how much of the festival flock is in the sky. */
  setLevel(level: number): void {
    this.level = level;
  }

  /** Finale: every lantern lifts at once and climbs faster (0..1). */
  setSurge(k: number): void {
    this.surgeTarget = k;
  }

  /**
   * Húc Đèn: the sky behind the play zone (the camera only looks towards -z).
   * Rước Xuân: a 360° ring over the open lake between the islets (diagonals, three radii), low enough
   * to sit inside the follow-cam's view whichever way it turns.
   */
  private restingPlace(seed: number, slot: number, out: THREE.Vector3): THREE.Vector3 {
    const r = mulberry32(seed);
    if (this.layout === 'classic') {
      const side = r() < 0.5 ? -1 : 1;
      return out.set(side * (2.2 + r() * 4.6), 7.2 + r() * 3.6, -5 - r() * 7);
    }
    const ring = Math.floor(slot / 4) % 3;
    const quadrant = slot % 4;
    const a = Math.PI / 4 + quadrant * (Math.PI / 2) + (ring - 1) * 0.36 + (r() - 0.5) * 0.3;
    const rad = [5.6, 8.4, 11.2][ring] + (r() - 0.5) * 0.8;
    const y = ISLAND_TOP + [3.4, 4.1, 4.9][ring] + r() * 0.6;
    return out.set(Math.cos(a) * rad, y, Math.sin(a) * rad);
  }

  private freeSlot(): number {
    for (let i = 0; i < 12; i++) if (!this.users.some((u) => !u.gift && u.slot === i)) return i;
    return 0;
  }

  /** Re-homes every wish lantern for the mode's camera (a smooth 3.5 s glide). */
  setLayout(layout: LanternLayout): void {
    if (layout === this.layout) return;
    this.layout = layout;
    for (const u of this.users) {
      if (u.gift) continue;
      u.from.copy(u.group.position);
      this.restingPlace(u.data.seed, u.slot, u.to);
      u.age = 0;
      u.dur = 3.5;
    }
  }

  /**
   * Adds a wish lantern; `from` = launch point (gate / lake) or null to place it directly in the sky.
   * `gift` lanterns are golden, larger and rest front and centre.
   */
  addUser(data: WishLantern, from: THREE.Vector3 | null, gift = false): void {
    if (this.users.some((u) => u.data.id === data.id)) return;
    while (this.users.filter((u) => !u.gift).length >= 12 && !gift) {
      const idx = this.users.findIndex((u) => !u.gift);
      const [old] = this.users.splice(idx, 1);
      old?.group.removeFromParent();
    }
    const group = new THREE.Group();
    const body = new THREE.Mesh(this.userGeo, gift ? this.giftMat : this.userMat);
    body.scale.setScalar(gift ? 2.1 : 1.4);
    const flame = new THREE.Sprite(this.flameMat);
    flame.scale.setScalar(gift ? 0.8 : 0.5);
    flame.position.y = gift ? -0.62 : -0.42;
    group.add(body, flame);
    if (gift) {
      const halo = new THREE.Sprite(this.giftHaloMat);
      halo.scale.setScalar(3.2);
      group.add(halo);
    }
    const slot = gift ? -1 : this.freeSlot();
    const to = gift ? new THREE.Vector3(1.8, 9.6, -3.5) : this.restingPlace(data.seed, slot, new THREE.Vector3());
    const start = from ? from.clone() : to.clone();
    group.position.copy(start);
    this.group.add(group);
    this.users.push({ data, group, from: start, to, age: from ? 0 : 99, dur: gift ? 6 : 9, gift, slot });
  }

  /** Closest user lantern within `radius` of the ray, for tooltips. */
  pick(ray: THREE.Ray, radius = 0.75): { data: WishLantern; position: THREE.Vector3 } | null {
    let best: UserLantern | null = null;
    let bestD = Infinity;
    for (const u of this.users) {
      const r = u.gift ? radius * 1.6 : radius; // the gift lantern is larger, so easier to hit
      const d = ray.distanceSqToPoint(u.group.position);
      if (d < r * r && d < bestD) {
        bestD = d;
        best = u;
      }
    }
    return best ? { data: best.data, position: best.group.position } : null;
  }

  update(dt: number, time: number): void {
    this.surge += (this.surgeTarget - this.surge) * Math.min(1, dt * 1.5);
    // climb accumulates so a surge speeds the flock up without teleporting it
    this.climb += dt * (1 + this.surge * 2.2);
    const level = Math.max(this.level, this.surge);
    const fd = this.flockData;
    const visible = level * FLOCK;
    for (let i = 0; i < FLOCK; i++) {
      const o = i * 6;
      const on = clamp(visible - i, 0, 1);
      const y = FLOCK_Y0 + ((fd[o + 2] + this.climb * fd[o + 3]) % FLOCK_SPAN);
      const fade = clamp((y - FLOCK_Y0) / 4, 0, 1) * clamp((FLOCK_Y0 + FLOCK_SPAN - y) / 6, 0, 1);
      const s = fd[o + 5] * on * fade;
      tmpP.set(fd[o] + Math.sin(time * 0.3 + fd[o + 4]) * 1.2, y, fd[o + 1]);
      tmpQ.setFromEuler(tmpE.set(0, time * 0.2 + fd[o + 4], Math.sin(time * 0.6 + fd[o + 4]) * 0.08));
      tmpS.setScalar(Math.max(s, 1e-4));
      this.flock.setMatrixAt(i, tmpM.compose(tmpP, tmpQ, tmpS));
      this.glowPos[i * 3] = tmpP.x;
      this.glowPos[i * 3 + 1] = tmpP.y - 0.1 * fd[o + 5];
      this.glowPos[i * 3 + 2] = tmpP.z;
      this.glowAlpha[i] = on * fade * (0.8 + 0.2 * Math.sin(time * 3 + fd[o + 4]));
    }
    this.flock.instanceMatrix.needsUpdate = true;
    this.glow.geometry.attributes.position.needsUpdate = true;
    this.glow.geometry.attributes.aAlpha.needsUpdate = true;
    this.flock.visible = this.glow.visible = level > 0.01;

    // user wish lanterns: lazy ascent, then a gentle hover
    for (const u of this.users) {
      u.age += dt;
      const k = easeOutCubic(clamp(u.age / u.dur, 0, 1));
      u.group.position.lerpVectors(u.from, u.to, k);
      u.group.position.x += Math.sin(time * 0.5 + u.data.seed) * 0.25 * k + Math.sin(u.age * 1.4) * 0.15 * (1 - k);
      u.group.position.y += Math.sin(time * 0.7 + u.data.seed * 0.1) * 0.18 + this.surge * 0.6;
      u.group.rotation.y = time * 0.25 + u.data.seed;
    }
    this.userMat.emissiveIntensity = 0.55 + Math.sin(time * 3) * 0.04;
    this.giftMat.emissiveIntensity = 1.0 + Math.sin(time * 2.2) * 0.12;
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.group.removeFromParent();
  }
}
