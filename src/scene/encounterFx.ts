import * as THREE from 'three';
import { ISLAND_TOP, PALETTE } from '../core/config';
import { BRIDGES, archHeight } from '../core/worldLayout';
import { NO_REFLECT_LAYER } from './archipelago';
import { lathe } from './geom';

/**
 * Rước Xuân gameplay props, one draw call each, all on NO_REFLECT_LAYER:
 * - ChimeRing: the Gõ Nhịp Đàn Tranh timing ring drawn on the ground around the companion
 *   (a golden target ring + a shrinking cyan ring that turns gold inside the perfect window);
 * - CoinTrail: lucky coins a fleeing Rượt Lộc companion scatters behind it (Dê Ngọc collects them);
 * - BridgeLanterns: little lộc lanterns floating over the cloud bridges, headbutted on the trot.
 */

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpP = new THREE.Vector3();
const tmpS = new THREE.Vector3();
const tmpE = new THREE.Euler();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/* ── Gõ Nhịp Đàn Tranh ring ── */

export class ChimeRing {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private flash = 0;

  constructor() {
    const geo = new THREE.PlaneGeometry(5, 5).rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uR: { value: 2 },
        uReady: { value: 0 },
        uFlash: { value: 0 },
        uGold: { value: new THREE.Color(PALETTE.gold) },
        uCyan: { value: new THREE.Color(PALETTE.celestial) },
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uR; uniform float uReady; uniform float uFlash; uniform vec3 uGold; uniform vec3 uCyan; varying vec2 vUv;
        float band(float d, float r, float w) { return smoothstep(w, 0.0, abs(d - r)); }
        void main() {
          float d = length(vUv * 2.0 - 1.0) * 2.5; // world units from the centre
          float target = band(d, 0.95, 0.07) * (0.75 + uReady * 0.5) + band(d, 0.95, 0.22) * 0.25;
          float moving = band(d, 0.95 * uR, 0.06);
          float bloom = smoothstep(1.6, 0.0, d) * uFlash * 0.6 + band(d, 0.95 + uFlash * 0.9, 0.12) * uFlash;
          vec3 col = uGold * (target + bloom) + mix(uCyan, uGold, uReady) * moving * 1.3;
          float a = clamp(target + moving + bloom, 0.0, 1.0);
          if (a < 0.01) discard;
          gl_FragColor = vec4(col, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.visible = false;
    this.mesh.layers.set(NO_REFLECT_LAYER);
    this.mesh.renderOrder = 2;
  }

  /** Shows the ring at `center` (ground point) with the moving ring at `scale` × target; null hides it. */
  set(center: THREE.Vector3 | null, scale: number, ready: boolean, dt: number): void {
    this.flash = Math.max(0, this.flash - dt * 2.4);
    if (!center) {
      this.mesh.visible = this.flash > 0;
      this.mesh.material.uniforms.uR.value = 0;
      this.mesh.material.uniforms.uFlash.value = this.flash;
      return;
    }
    this.mesh.visible = true;
    this.mesh.position.set(center.x, center.y + 0.06, center.z);
    const u = this.mesh.material.uniforms;
    u.uR.value = scale;
    u.uReady.value = ready ? 1 : 0;
    u.uFlash.value = this.flash;
  }

  pulse(): void {
    this.flash = 1;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.removeFromParent();
  }
}

/* ── Rượt Lộc coin trail ── */

const COINS = 40;

export class CoinTrail {
  readonly mesh: THREE.InstancedMesh;
  private data: Array<{ x: number; y: number; z: number; age: number; alive: boolean; spin: number }> = [];
  private head = 0;

  constructor() {
    const geo = new THREE.CylinderGeometry(0.11, 0.11, 0.024, 18).rotateX(Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ color: PALETTE.gold, metalness: 1, roughness: 0.22, emissive: new THREE.Color('#8a5a0a'), emissiveIntensity: 0.9 });
    this.mesh = new THREE.InstancedMesh(geo, mat, COINS);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(NO_REFLECT_LAYER);
    for (let i = 0; i < COINS; i++) {
      this.data.push({ x: 0, y: 0, z: 0, age: 0, alive: false, spin: i * 0.7 });
      this.mesh.setMatrixAt(i, ZERO);
    }
  }

  drop(x: number, y: number, z: number): void {
    const c = this.data[this.head];
    this.head = (this.head + 1) % COINS;
    c.x = x;
    c.y = y;
    c.z = z;
    c.age = 0;
    c.alive = true;
  }

  clear(): void {
    for (const c of this.data) c.alive = false;
  }

  /** Animates the coins; calls `onCollect` for each one within `radius` of the goat. */
  update(dt: number, time: number, goat: THREE.Vector3 | null, radius: number, onCollect: (p: THREE.Vector3) => void): void {
    let any = false;
    this.data.forEach((c, i) => {
      if (!c.alive) {
        this.mesh.setMatrixAt(i, ZERO);
        return;
      }
      c.age += dt;
      if (goat && Math.hypot(goat.x - c.x, goat.z - c.z) < radius) {
        c.alive = false;
        onCollect(tmpP.set(c.x, c.y + 0.35, c.z));
        this.mesh.setMatrixAt(i, ZERO);
        return;
      }
      if (c.age > 7) {
        c.alive = false;
        this.mesh.setMatrixAt(i, ZERO);
        return;
      }
      any = true;
      const pop = Math.min(1, c.age * 5);
      const fade = Math.min(1, (7 - c.age) * 1.5);
      const s = pop * fade;
      tmpQ.setFromEuler(tmpE.set(0, time * 3 + c.spin, 0));
      this.mesh.setMatrixAt(i, tmpM.compose(tmpP.set(c.x, c.y + 0.32 + Math.sin(time * 3 + c.spin) * 0.05 + (1 - pop) * 0.4, c.z), tmpQ, tmpS.setScalar(Math.max(s, 1e-4))));
    });
    this.mesh.visible = any;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.removeFromParent();
  }
}

/* ── lộc lanterns over the cloud bridges ── */

interface Slot {
  x: number;
  z: number;
  y: number;
  active: boolean;
  respawnAt: number;
  pop: number;
  phase: number;
}

export class BridgeLanterns {
  readonly mesh: THREE.InstancedMesh;
  private slots: Slot[] = [];
  private time = 0;
  private vis = 0;
  private visTarget = 0;

  constructor() {
    // body (glowing red paper) + gold caps + tassel, vertex-coloured, unlit so it blooms softly
    const parts: THREE.BufferGeometry[] = [];
    const paint = (g: THREE.BufferGeometry, c: THREE.Color) => {
      const n = g.attributes.position.count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.deleteAttribute('uv');
      parts.push(g.index ? g.toNonIndexed() : g);
    };
    paint(lathe([[0.02, -0.17], [0.12, -0.14], [0.18, -0.05], [0.19, 0.03], [0.16, 0.12], [0.08, 0.17], [0.02, 0.18]], 16), new THREE.Color('#ff3a24').multiplyScalar(1.35));
    paint(new THREE.CylinderGeometry(0.075, 0.075, 0.035, 12).translate(0, 0.19, 0), new THREE.Color(PALETTE.gold).multiplyScalar(1.1));
    paint(new THREE.CylinderGeometry(0.075, 0.075, 0.035, 12).translate(0, -0.18, 0), new THREE.Color(PALETTE.gold).multiplyScalar(1.1));
    paint(new THREE.ConeGeometry(0.035, 0.16, 6).rotateX(Math.PI).translate(0, -0.27, 0), new THREE.Color('#ffd24a').multiplyScalar(1.2));
    const merged = new THREE.BufferGeometry();
    const total = parts.reduce((s, g) => s + g.attributes.position.count, 0);
    const pos = new Float32Array(total * 3);
    const col = new Float32Array(total * 3);
    let o = 0;
    for (const g of parts) {
      pos.set(g.attributes.position.array as Float32Array, o * 3);
      col.set(g.attributes.color.array as Float32Array, o * 3);
      o += g.attributes.position.count;
      g.dispose();
    }
    merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true });
    let n = 0;
    for (const b of BRIDGES) {
      for (const t of [0.3, 0.55, 0.8]) {
        const d = t * b.len;
        this.slots.push({ x: b.ax + b.ux * d, z: b.az + b.uz * d, y: ISLAND_TOP + archHeight(b, d) + 1.55, active: true, respawnAt: 0, pop: 0, phase: n * 1.37 });
        n++;
      }
    }
    this.mesh = new THREE.InstancedMesh(merged, mat, this.slots.length);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(NO_REFLECT_LAYER);
    this.mesh.visible = false;
  }

  setVisible(v: boolean): void {
    this.visTarget = v ? 1 : 0;
  }

  /** Index of an active lantern whose xz is within `radius` of (x, z), or -1. */
  near(x: number, z: number, radius: number): number {
    if (this.vis < 0.9) return -1;
    let best = -1;
    let bestD = radius;
    this.slots.forEach((s, i) => {
      if (!s.active) return;
      const d = Math.hypot(s.x - x, s.z - z);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  }

  position(i: number, out: THREE.Vector3, bobY: number): THREE.Vector3 {
    const s = this.slots[i];
    return out.set(s.x, s.y + bobY, s.z);
  }

  pop(i: number, respawnSeconds: number): void {
    const s = this.slots[i];
    s.active = false;
    s.pop = 0.25;
    s.respawnAt = this.time + respawnSeconds;
  }

  /** Active lantern xz positions (La Bàn "Đánh Hơi"). */
  forEachActive(fn: (x: number, z: number) => void): void {
    for (const s of this.slots) if (s.active) fn(s.x, s.z);
  }

  update(dt: number, time: number, bobY: number): void {
    this.time = time;
    this.vis += (this.visTarget - this.vis) * Math.min(1, dt * 2.5);
    this.mesh.visible = this.vis > 0.01;
    if (!this.mesh.visible) return;
    this.slots.forEach((s, i) => {
      if (!s.active && s.pop <= 0 && time >= s.respawnAt) {
        s.active = true;
        s.pop = -0.4; // negative = growing back in
      }
      let scale = this.vis;
      if (s.pop > 0) {
        s.pop -= dt;
        scale *= 1 + (0.25 - Math.max(s.pop, 0)) * 3;
        if (s.pop <= 0) scale = 0;
      } else if (s.pop < 0) {
        s.pop = Math.min(0, s.pop + dt);
        scale *= 1 + s.pop * 2.5;
      } else if (!s.active) scale = 0;
      tmpQ.setFromEuler(tmpE.set(0, time * 0.6 + s.phase, Math.sin(time * 1.3 + s.phase) * 0.12));
      tmpP.set(s.x, s.y + bobY + Math.sin(time * 1.6 + s.phase) * 0.08, s.z);
      this.mesh.setMatrixAt(i, scale > 0.001 ? tmpM.compose(tmpP, tmpQ, tmpS.setScalar(scale)) : ZERO);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.removeFromParent();
  }
}
