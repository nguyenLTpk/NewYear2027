import * as THREE from 'three';

const VERT = /* glsl */ `
attribute vec3 aVel;
attribute vec4 aSeed;
attribute vec3 aCol;
uniform float uT, uFall;
uniform vec3 uOrigin;
varying vec3 vCol;
varying vec2 vP;
varying float vKind, vLit;
mat3 rot(vec3 a, float t) {
  float c = cos(t), s = sin(t), k = 1.0 - c;
  return mat3(c + a.x * a.x * k, a.x * a.y * k + a.z * s, a.x * a.z * k - a.y * s,
              a.x * a.y * k - a.z * s, c + a.y * a.y * k, a.y * a.z * k + a.x * s,
              a.x * a.z * k + a.y * s, a.y * a.z * k - a.x * s, c + a.z * a.z * k);
}
void main() {
  float t = max(uT - aSeed.x * 0.12, 0.0);
  float drag = 2.1 + aSeed.y;
  vec3 p = uOrigin + aVel * (1.0 - exp(-drag * t)) / drag;
  p.y -= uFall * (0.55 + aSeed.z * 0.6) * max(t - 0.45, 0.0);
  float sway = min(t, 1.5);
  p.x += sin(t * (1.6 + aSeed.y * 2.0) + aSeed.w * 6.28) * 0.22 * sway;
  p.z += cos(t * (1.3 + aSeed.z * 2.0) + aSeed.w * 9.0) * 0.16 * sway;
  mat3 m = rot(normalize(vec3(aSeed.y - 0.5, aSeed.z - 0.5, aSeed.w - 0.5) + 0.001), t * (3.0 + aSeed.y * 5.0) + aSeed.w * 6.28);
  vKind = aSeed.x < 0.34 ? 0.0 : (aSeed.x < 0.82 ? 1.0 : 2.0);
  vec2 size = vKind < 0.5 ? vec2(0.17, 0.22) : (vKind < 1.5 ? vec2(0.13, 0.15) : vec2(0.07, 0.07));
  vec3 q = m * vec3(position.xy * size * (0.8 + aSeed.z * 0.5), 0.0) * step(0.001, uT);
  vec3 n = m * vec3(0.0, 0.0, 1.0);
  vLit = 0.76 + 0.24 * abs(n.y * 0.7 + n.z * 0.6);
  vCol = aCol;
  vP = position.xy * 2.0;
  gl_Position = projectionMatrix * viewMatrix * vec4(p + q, 1.0);
}`;

const FRAG = /* glsl */ `
varying vec3 vCol;
varying vec2 vP;
varying float vKind, vLit;
uniform float uWord;
void main() {
  vec3 col = vCol;
  if (vKind < 0.5) {
    col = vP.y > 0.5 ? vec3(0.66, 0.03, 0.02) : vec3(0.95, 0.82, 0.56);
    if (abs(abs(vP.x) - 0.27) < 0.13 && vP.y < 0.2 && vP.y > -0.6) col = vec3(0.03, 0.015, 0.06);
    // word rounds throw red paper and drops of ink instead of calendar pages
    if (uWord > 0.5) col = fract(vCol.r * 7.3 + vCol.g * 3.1) > 0.5 ? vec3(0.62, 0.02, 0.012) : vec3(0.012, 0.004, 0.008);
  } else if (vKind < 1.5) {
    float r = length(vec2(vP.x * (1.25 + 0.45 * vP.y), vP.y));
    if (r > 0.96) discard;
    col = mix(vCol, vCol * 1.25, smoothstep(0.9, 0.0, r));
  }
  gl_FragColor = vec4(col * vLit, 1.0);
  #include <colorspace_fragment>
}`;

/** Calendar pages, mai / đào petals and gold leaf in one instanced draw, fully animated on the GPU. */
export class Confetti {
  readonly mesh: THREE.InstancedMesh;
  private u = { uT: { value: 0 }, uFall: { value: 0.62 }, uWord: { value: 0 }, uOrigin: { value: new THREE.Vector3() } };
  private vel: THREE.InstancedBufferAttribute;
  private t = -1;

  constructor(readonly count: number) {
    const g = new THREE.PlaneGeometry(1, 1);
    this.vel = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    const seed = new Float32Array(count * 4);
    const col = new Float32Array(count * 3);
    const pal = ['#ff7f9f', '#ffc0cf', '#ffc933', '#ffe07a', '#ff5a4d'].map((h) => new THREE.Color(h));
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < 4; k++) seed[i * 4 + k] = Math.random();
      const c = pal[Math.floor(Math.random() * pal.length)];
      col.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('aVel', this.vel);
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
    g.setAttribute('aCol', new THREE.InstancedBufferAttribute(col, 3));
    const m = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, toneMapped: false });
    this.mesh = new THREE.InstancedMesh(g, m, count);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  burst(origin: THREE.Vector3, dir: THREE.Vector3, power: number, amount: number): void {
    const v = this.vel.array as Float32Array;
    for (let i = 0; i < this.count; i++) {
      const a = Math.random() * Math.PI * 2;
      const up = Math.random();
      const r = (2 + Math.random() * 6) * power;
      v[i * 3] = Math.cos(a) * r * 0.8 + dir.x * 3 * power;
      v[i * 3 + 1] = (1.5 + up * 11) * power;
      v[i * 3 + 2] = Math.sin(a) * r * 0.8 + dir.z * 2 * power;
    }
    this.vel.needsUpdate = true;
    this.u.uOrigin.value.copy(origin);
    this.mesh.count = Math.max(1, Math.floor(this.count * amount));
    this.t = 0;
    this.mesh.visible = true;
  }

  setWord(on: boolean): void {
    this.u.uWord.value = on ? 1 : 0;
  }

  clear(): void {
    this.t = -1;
    this.mesh.visible = false;
  }

  update(dt: number): void {
    if (this.t < 0) return;
    this.t += dt;
    this.u.uT.value = this.t;
    if (this.t > 16) this.clear();
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

/** Small round dust puffs under the hooves. */
export class Dust {
  readonly points: THREE.Points;
  private n = 40;
  private i = 0;
  private p = new Float32Array(this.n * 3);
  private s = new Float32Array(this.n * 2);
  private v: THREE.Vector3[] = Array.from({ length: this.n }, () => new THREE.Vector3());
  private mat: THREE.ShaderMaterial;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3));
    g.setAttribute('aS', new THREE.BufferAttribute(this.s, 2));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uPx: { value: 100 } },
      vertexShader: 'attribute vec2 aS; uniform float uPx; varying float vA; void main() { vA = aS.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = aS.x * uPx; }',
      fragmentShader: 'varying float vA; void main() { float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(1.0, 0.86, 0.68, smoothstep(0.5, 0.36, d) * vA);\n#include <colorspace_fragment>\n}',
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
  }

  /** Pixels per world unit at the action. */
  setScale(px: number): void {
    this.mat.uniforms.uPx.value = px;
  }

  puff(x: number, y: number, z: number, vx: number, vz: number, size = 0.3): void {
    const i = this.i++ % this.n;
    this.p.set([x + (Math.random() - 0.5) * 0.2, y + 0.06, z + (Math.random() - 0.5) * 0.2], i * 3);
    this.v[i].set(vx + (Math.random() - 0.5) * 0.8, 0.5 + Math.random() * 0.8, vz + (Math.random() - 0.5) * 0.8);
    this.s.set([size * (0.6 + Math.random() * 0.6), 0.75], i * 2);
  }

  update(dt: number): void {
    for (let i = 0; i < this.n; i++) {
      if (this.s[i * 2 + 1] <= 0) continue;
      this.s[i * 2 + 1] = Math.max(0, this.s[i * 2 + 1] - dt * 1.7);
      this.s[i * 2] += dt * 0.35;
      this.p[i * 3] += this.v[i].x * dt;
      this.p[i * 3 + 1] += this.v[i].y * dt;
      this.p[i * 3 + 2] += this.v[i].z * dt;
      this.v[i].multiplyScalar(1 - 2.4 * dt);
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.aS.needsUpdate = true;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.mat.dispose();
  }
}
