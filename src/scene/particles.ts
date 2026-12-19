import * as THREE from 'three';
import { CLIMAX_CENTER_Y, CLIMAX_CENTER_Z, LAKE_Y, PALETTE } from '../core/config';
import { clamp, easeInOutCubic, mulberry32, smoothstep } from '../core/math';
import type { Theme } from '../core/state';
import type { LanternKind } from './lanterns';

/* ────────────────────────────── shared point shader ────────────────────────────── */

const POINT_VERT = /* glsl */ `
  uniform float uScale;
  attribute vec3 aColor; attribute float aSize; attribute float aAlpha; attribute float aRot; attribute float aKind;
  varying vec3 vColor; varying float vAlpha; varying float vRot; varying float vKind;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aAlpha <= 0.001 ? 0.0 : aSize * uScale / max(-mv.z, 0.1);
    vColor = aColor; vAlpha = aAlpha; vRot = aRot; vKind = aKind;
  }`;

const POINT_FRAG_SHAPES = /* glsl */ `
  float shapeAlpha(vec2 p, float kind) {
    if (kind < 0.5) {               // soft spark
      float d = length(p);
      return pow(max(1.0 - d, 0.0), 2.2) + smoothstep(0.28, 0.0, d) * 0.8;
    } else if (kind < 1.5) {        // blossom petal
      vec2 q = p * vec2(1.55, 1.0); q.y += 0.12;
      float d = length(q);
      float notch = smoothstep(0.14, 0.0, abs(p.x)) * step(0.62, p.y);
      return smoothstep(1.0, 0.78, d) * (1.0 - notch);
    }
    if (kind < 2.5) {               // rain streak
      vec2 q = p * vec2(4.2, 1.0);
      return pow(max(1.0 - length(q), 0.0), 1.4);
    }
    float d = length(p);            // solid glowing dot (trajectory preview)
    return smoothstep(1.0, 0.55, d) * 0.85 + smoothstep(0.45, 0.0, d) * 0.4;
  }`;

const POINT_FRAG = /* glsl */ `
  varying vec3 vColor; varying float vAlpha; varying float vRot; varying float vKind;
  ${POINT_FRAG_SHAPES}
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float c = cos(vRot); float s = sin(vRot);
    p = mat2(c, -s, s, c) * p;
    float a = shapeAlpha(p, vKind) * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

function pointMaterial(scale: { value: number }, blending: THREE.Blending): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uScale: scale },
    vertexShader: POINT_VERT,
    fragmentShader: POINT_FRAG,
    transparent: true,
    depthWrite: false,
    blending,
  });
}

/** CPU-side buffers shared by every point system. */
class PointBuffers {
  readonly geometry = new THREE.BufferGeometry();
  readonly pos: Float32Array;
  readonly col: Float32Array;
  readonly size: Float32Array;
  readonly alpha: Float32Array;
  readonly rot: Float32Array;
  readonly kind: Float32Array;

  constructor(readonly count: number) {
    this.pos = new Float32Array(count * 3);
    this.col = new Float32Array(count * 3);
    this.size = new Float32Array(count);
    this.alpha = new Float32Array(count);
    this.rot = new Float32Array(count);
    this.kind = new Float32Array(count);
    const g = this.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aRot', new THREE.BufferAttribute(this.rot, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aKind', new THREE.BufferAttribute(this.kind, 1).setUsage(THREE.DynamicDrawUsage));
  }

  flag(): void {
    for (const name of ['position', 'aColor', 'aSize', 'aAlpha', 'aRot', 'aKind']) {
      (this.geometry.getAttribute(name) as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  setColor(i: number, c: THREE.Color): void {
    this.col[i * 3] = c.r;
    this.col[i * 3 + 1] = c.g;
    this.col[i * 3 + 2] = c.b;
  }
}

/* ────────────────────────────── burst pool ────────────────────────────── */

interface EmitOptions {
  pos: THREE.Vector3;
  color: THREE.Color;
  kind: 0 | 1;
  speed: number;
  size: number;
  life: number;
  drag: number;
  gravity: number;
  up?: number;
}

class BurstPool {
  readonly buf: PointBuffers;
  readonly points: THREE.Points;
  private vel: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private drag: Float32Array;
  private grav: Float32Array;
  private spin: Float32Array;
  private baseSize: Float32Array;
  private cursor = 0;

  constructor(count: number, material: THREE.ShaderMaterial) {
    this.buf = new PointBuffers(count);
    this.vel = new Float32Array(count * 3);
    this.life = new Float32Array(count);
    this.maxLife = new Float32Array(count);
    this.drag = new Float32Array(count);
    this.grav = new Float32Array(count);
    this.spin = new Float32Array(count);
    this.baseSize = new Float32Array(count);
    this.points = new THREE.Points(this.buf.geometry, material);
    this.points.frustumCulled = false;
  }

  emit(o: EmitOptions): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.buf.count;
    const b = this.buf;
    // random direction on a sphere
    const u = Math.random() * 2 - 1;
    const th = Math.random() * Math.PI * 2;
    const r = Math.sqrt(1 - u * u);
    const sp = o.speed * (0.45 + Math.random() * 0.55);
    b.pos[i * 3] = o.pos.x;
    b.pos[i * 3 + 1] = o.pos.y;
    b.pos[i * 3 + 2] = o.pos.z;
    this.vel[i * 3] = r * Math.cos(th) * sp;
    this.vel[i * 3 + 1] = u * sp + (o.up ?? 1.5);
    this.vel[i * 3 + 2] = r * Math.sin(th) * sp * 0.6;
    b.setColor(i, o.color);
    b.kind[i] = o.kind;
    b.rot[i] = Math.random() * Math.PI * 2;
    this.spin[i] = (Math.random() - 0.5) * 8;
    this.baseSize[i] = o.size * (0.7 + Math.random() * 0.6);
    this.maxLife[i] = this.life[i] = o.life * (0.7 + Math.random() * 0.6);
    this.drag[i] = o.drag;
    this.grav[i] = o.gravity;
  }

  update(dt: number): void {
    const b = this.buf;
    for (let i = 0; i < b.count; i++) {
      if (this.life[i] <= 0) {
        b.alpha[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const k = Math.exp(-this.drag[i] * dt);
      this.vel[i * 3] *= k;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * k + this.grav[i] * dt;
      this.vel[i * 3 + 2] *= k;
      b.pos[i * 3] += this.vel[i * 3] * dt;
      b.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      b.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      b.rot[i] += this.spin[i] * dt;
      const t = this.life[i] / this.maxLife[i];
      b.alpha[i] = Math.max(0, Math.min(1, t * 1.6));
      b.size[i] = this.baseSize[i] * (0.6 + 0.4 * t);
    }
    b.flag();
  }
}

/* ────────────────────────────── climax morph ────────────────────────────── */

export const CLIMAX_BURST_DELAYS = [0.0, 0.25, 0.5, 0.72, 0.95, 1.15, 1.38, 1.6];
const CLIMAX_RISE = 0.5;
const MORPH_START = 2.3;
const MORPH_DURATION = 2.6;
const CLIMAX_TEXT_COUNT = 4400;
const CLIMAX_HORN_COUNT = 2400;
const CLIMAX_COUNT = CLIMAX_TEXT_COUNT + CLIMAX_HORN_COUNT;

/**
 * Samples filled pixels of one or more centred lines of text into world-space points.
 * Uses the heavy sans (Be Vietnam Pro 800): Playfair's hairlines and Vietnamese diacritics
 * vanish at particle density, the sans keeps "Đ", "Ù", "Â" legible.
 */
function sampleText(lines: readonly string[], count: number, worldWidth: number, worldHeight: number, rand: () => number): Float32Array {
  const W = 1600;
  const lineH = 300;
  const H = lineH * lines.length;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const out = new Float32Array(count * 3);
  if (!ctx) return out;
  const strs = lines.map((l) => l.normalize('NFC'));
  const family = '"Be Vietnam Pro", system-ui, -apple-system, "Segoe UI", sans-serif';
  let fontSize = 230;
  ctx.font = `800 ${fontSize}px ${family}`;
  const widest = Math.max(...strs.map((t) => ctx.measureText(t).width), 1);
  if (widest > W * 0.94) {
    fontSize = Math.floor((fontSize * W * 0.94) / widest);
    ctx.font = `800 ${fontSize}px ${family}`;
  }
  const textW = Math.max(...strs.map((t) => ctx.measureText(t).width), 1);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  strs.forEach((t, i) => ctx.fillText(t, W / 2, lineH * (i + 0.5) + fontSize * 0.04));
  const data = ctx.getImageData(0, 0, W, H).data;
  const pix: number[] = [];
  for (let y = 0; y < H; y += 2) {
    for (let x = 0; x < W; x += 2) {
      if (data[(y * W + x) * 4 + 3] > 128) pix.push(x, y);
    }
  }
  const blockH = lineH * (lines.length - 1) + fontSize * 1.2;
  const scale = Math.min(worldWidth / textW, worldHeight / blockH);
  const n = pix.length / 2;
  for (let i = 0; i < count; i++) {
    if (n === 0) {
      out[i * 3] = (rand() - 0.5) * worldWidth;
      out[i * 3 + 1] = (rand() - 0.5) * 0.8;
      continue;
    }
    const k = Math.floor(rand() * n);
    out[i * 3] = (pix[k * 2] - W / 2 + (rand() - 0.5) * 2) * scale;
    out[i * 3 + 1] = -(pix[k * 2 + 1] - H / 2 + (rand() - 0.5) * 2) * scale;
    out[i * 3 + 2] = (rand() - 0.5) * 0.1;
  }
  return out;
}

/** Default finale caption; on narrow screens it stacks so each line can be larger. */
export function defaultClimaxLines(portrait: boolean): string[] {
  return portrait ? ['ĐINH MÙI', '2027'] : ['ĐINH MÙI 2027'];
}

class ClimaxMorph {
  readonly points: THREE.Points;
  readonly uniforms = {
    uTime: { value: 0 },
    uMorph: { value: 0 },
    uFade: { value: 0 },
    uCenter: { value: new THREE.Vector3(0, CLIMAX_CENTER_Y, CLIMAX_CENTER_Z) },
    uFormScale: { value: 1 },
    uScale: { value: 500 },
  };
  active = false;
  private t = 0;
  private fadeTarget = 0;

  constructor(scale: { value: number }) {
    this.uniforms.uScale = scale;
    const rand = mulberry32(2027);
    const n = CLIMAX_COUNT;
    const textCount = CLIMAX_TEXT_COUNT;
    const hornCount = CLIMAX_HORN_COUNT;
    const target = new Float32Array(n * 3);
    const colorB = new Float32Array(n * 3);
    const isText = new Float32Array(n);
    isText.fill(1, 0, textCount);
    const textPts = sampleText(defaultClimaxLines(false), textCount, 6.6, 1.6, rand);
    const cText = new THREE.Color(PALETTE.celestial).multiplyScalar(1.5);
    const cTextGold = new THREE.Color(PALETTE.gold).multiplyScalar(1.6);
    const tmp = new THREE.Color();
    for (let i = 0; i < textCount; i++) {
      target[i * 3] = textPts[i * 3];
      target[i * 3 + 1] = textPts[i * 3 + 1] + 0.2;
      target[i * 3 + 2] = textPts[i * 3 + 2];
      tmp.copy(rand() < 0.14 ? cTextGold : cText);
      colorB.set([tmp.r, tmp.g, tmp.b], i * 3);
    }
    // twin spiral goat horns encircling the title
    const cBase = new THREE.Color(PALETTE.cobalt).lerp(new THREE.Color(PALETTE.gold), 0.45).multiplyScalar(1.6);
    const cMid = new THREE.Color(PALETTE.gold).multiplyScalar(1.8);
    const cTip = new THREE.Color(PALETTE.celestial).multiplyScalar(2.0);
    // Ram-style spirals: each horn grows from the title's upper corner, sweeps up and out,
    // rolls down the outside and curls back inward (≈400°), tapering with ridges.
    for (let j = 0; j < hornCount; j++) {
      const i = textCount + j;
      const s = j % 2 === 0 ? 1 : -1;
      const t = Math.pow(rand(), 1.45);
      const phi = (150 - t * 400) * (Math.PI / 180);
      const R = 2.6 - 2.05 * t;
      const cx = Math.cos(phi);
      const cy = Math.sin(phi);
      const ridge = 0.8 + 0.2 * Math.sin(t * 95);
      const thick = (0.58 * Math.pow(1 - t, 0.85) + 0.05) * ridge;
      const a = rand() * Math.PI * 2;
      const rr = Math.pow(rand(), 0.6) * thick;
      const x = 4.8 + R * cx + cx * Math.cos(a) * rr;
      const y = -0.05 + R * cy + cy * Math.cos(a) * rr;
      target[i * 3] = s * x;
      target[i * 3 + 1] = y + 0.2;
      target[i * 3 + 2] = Math.sin(a) * rr * 0.8;
      if (t < 0.5) tmp.copy(cBase).lerp(cMid, t / 0.5);
      else tmp.copy(cMid).lerp(cTip, smoothstep(0.55, 1.0, t));
      tmp.multiplyScalar(0.75 + 0.35 * ridge);
      colorB.set([tmp.r, tmp.g, tmp.b], i * 3);
    }

    // fireworks: each particle belongs to one of 8 bursts
    const fw = new Float32Array(n * 4);
    const dir = new Float32Array(n * 3);
    const colorA = new Float32Array(n * 3);
    const seed = new Float32Array(n);
    const burstCols = [PALETTE.celestial, PALETTE.gold, '#ff6b8a', '#e8fbff', PALETTE.gold, PALETTE.celestial, '#ffb347', '#9fe8ff'].map((h) =>
      new THREE.Color(h).multiplyScalar(2.2),
    );
    const centers: Array<[number, number, number]> = [];
    for (let k = 0; k < CLIMAX_BURST_DELAYS.length; k++) {
      const side = k % 2 === 0 ? -1 : 1;
      centers.push([side * (1.2 + rand() * 4.6), -1.6 + rand() * 4.0, (rand() - 0.5) * 2.0]);
    }
    for (let i = 0; i < n; i++) {
      const k = i % CLIMAX_BURST_DELAYS.length;
      fw.set([centers[k][0], centers[k][1], centers[k][2], CLIMAX_BURST_DELAYS[k]], i * 4);
      const u = rand() * 2 - 1;
      const th = rand() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      const shell = 0.7 + rand() * 0.3;
      dir.set([r * Math.cos(th) * shell, u * shell, r * Math.sin(th) * shell], i * 3);
      tmp.copy(burstCols[k]);
      colorA.set([tmp.r, tmp.g, tmp.b], i * 3);
      seed[i] = rand();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('aTarget', new THREE.BufferAttribute(target, 3));
    g.setAttribute('aFw', new THREE.BufferAttribute(fw, 4));
    g.setAttribute('aDir', new THREE.BufferAttribute(dir, 3));
    g.setAttribute('aColorA', new THREE.BufferAttribute(colorA, 3));
    g.setAttribute('aColorB', new THREE.BufferAttribute(colorB, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    g.setAttribute('aText', new THREE.BufferAttribute(isText, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uTime; uniform float uMorph; uniform float uFade; uniform vec3 uCenter; uniform float uFormScale; uniform float uScale;
        attribute vec3 aTarget; attribute vec4 aFw; attribute vec3 aDir; attribute vec3 aColorA; attribute vec3 aColorB; attribute float aSeed; attribute float aText;
        varying vec3 vColor; varying float vAlpha;
        void main() {
          float age = uTime - aFw.w;
          vec3 fwCenter = uCenter + aFw.xyz * uFormScale;
          vec3 start = vec3(fwCenter.x * 0.35, ${LAKE_Y.toFixed(2)}, fwCenter.z + 1.0);
          vec3 p;
          float rocket = 0.0;
          float a = age - ${CLIMAX_RISE.toFixed(2)};
          if (a < 0.0) {
            float k = clamp(age / ${CLIMAX_RISE.toFixed(2)}, 0.0, 1.0);
            p = mix(start, fwCenter, 1.0 - (1.0 - k) * (1.0 - k)) + aDir * 0.05;
            rocket = 1.0;
          } else {
            float e = 1.0 - exp(-a * 3.0);
            p = fwCenter + aDir * e * (2.2 + aSeed * 1.4) * uFormScale + vec3(0.0, -0.4 * a * a, 0.0);
          }
          vec3 target = uCenter + aTarget * uFormScale;
          float m = uMorph;
          vec3 swirl = vec3(sin(aSeed * 40.0 + uTime * 2.0), cos(aSeed * 31.0 + uTime * 1.7), sin(aSeed * 23.0 + uTime * 1.3)) * 0.9 * sin(m * 3.14159) * uFormScale;
          vec3 shimmer = vec3(sin(uTime * 1.6 + aSeed * 60.0), cos(uTime * 1.3 + aSeed * 50.0), sin(uTime + aSeed * 9.0)) * 0.035 * m;
          vec3 pos = mix(p, target, m) + swirl + shimmer;
          vec4 mv = modelViewMatrix * vec4(pos, 1.0);
          gl_Position = projectionMatrix * mv;
          float launched = step(0.0, age);
          float burstFade = mix(1.0 - 0.75 * smoothstep(1.0, 2.2, a), 1.0, m);
          float sparkle = 0.7 + 0.3 * sin(uTime * 7.0 + aSeed * 100.0);
          vAlpha = launched * uFade * burstFade * sparkle * (rocket > 0.5 ? 0.6 : 1.0);
          vColor = mix(aColorA, aColorB, m);
          // text points are smaller and denser so letters and diacritics stay crisp
          float formed = mix(0.13 * sqrt(uFormScale) + 0.03, 0.075 * sqrt(uFormScale) + 0.02, aText);
          float size = mix(rocket > 0.5 ? 0.1 : 0.2, formed, m);
          gl_PointSize = vAlpha <= 0.001 ? 0.0 : size * uScale / max(-mv.z, 0.1);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor; varying float vAlpha;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float d = length(p);
          float a = (pow(max(1.0 - d, 0.0), 1.6) + smoothstep(0.42, 0.0, d) * 0.8) * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.visible = false;
  }

  /** Re-samples the caption (e.g. the recipient's name); horns and fireworks are unchanged. */
  setText(lines: readonly string[], worldWidth: number, worldHeight: number): void {
    const pts = sampleText(lines, CLIMAX_TEXT_COUNT, worldWidth, worldHeight, mulberry32(2027 + lines.join('').length));
    const attr = this.points.geometry.getAttribute('aTarget') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    for (let i = 0; i < CLIMAX_TEXT_COUNT; i++) {
      arr[i * 3] = pts[i * 3];
      arr[i * 3 + 1] = pts[i * 3 + 1] + 0.2;
      arr[i * 3 + 2] = pts[i * 3 + 2];
    }
    attr.needsUpdate = true;
  }

  start(): void {
    this.active = true;
    this.t = 0;
    this.fadeTarget = 1;
    this.uniforms.uFade.value = 1;
    this.points.visible = true;
  }

  stop(): void {
    this.fadeTarget = 0;
  }

  get time(): number {
    return this.t;
  }

  update(dt: number): void {
    if (!this.points.visible) return;
    this.t += dt;
    this.uniforms.uTime.value = this.t;
    this.uniforms.uMorph.value = easeInOutCubic(clamp((this.t - MORPH_START) / MORPH_DURATION, 0, 1));
    const f = this.uniforms.uFade;
    f.value += (this.fadeTarget - f.value) * Math.min(1, dt * 1.5);
    if (this.fadeTarget === 0 && f.value < 0.01) {
      this.points.visible = false;
      this.active = false;
    }
  }
}

/* ────────────────────────────── facade ────────────────────────────── */

const tmpC = new THREE.Color();
const tmpV = new THREE.Vector3();

export class Particles {
  readonly pointScale = { value: 500 };
  private sparks: BurstPool;
  private petals: BurstPool;
  /** Slow twinkling micro-stars in the distance (rise upward into the finale fireworks). */
  private rain: PointBuffers;
  private rainPoints: THREE.Points;
  private rainVel: Float32Array;
  private rainDir = 0;
  private rainDirTarget = 0;
  /** Warm golden fireflies (đom đóm) drifting up around the island. */
  private flies: PointBuffers;
  private flyPoints: THREE.Points;
  private flyData: Float32Array; // angle, radius, speed, phase, yMin, range
  /** 0..1 how many fireflies are awake (driven by world evolution × mood). */
  fireflyLevel = 0.15;
  islandY = 0;
  private skyFx: BurstPool;
  private falls: PointBuffers;
  private fallPoints: THREE.Points;
  private fallData: Float32Array; // t0, speed, angle, radius
  private fallLut: THREE.Vector3[];
  private charge: PointBuffers;
  private chargePoints: THREE.Points;
  private trail: PointBuffers;
  private trailPoints: THREE.Points;
  private climax: ClimaxMorph;
  private themeA = new THREE.Color(PALETTE.maiA);
  private themeB = new THREE.Color(PALETTE.maiB);
  private materials: THREE.Material[] = [];

  constructor(private scene: THREE.Scene, private island: THREE.Object3D, waterfallCurve: THREE.Curve<THREE.Vector3>) {
    const add = pointMaterial(this.pointScale, THREE.AdditiveBlending);
    const normal = pointMaterial(this.pointScale, THREE.NormalBlending);
    this.materials.push(add, normal);

    this.sparks = new BurstPool(700, add);
    this.petals = new BurstPool(420, normal);
    scene.add(this.sparks.points, this.petals.points);

    // distant micro-stars (static, twinkling)
    const rainCount = 360;
    this.rain = new PointBuffers(rainCount);
    this.rainVel = new Float32Array(rainCount);
    const rr = mulberry32(5);
    const cRain = new THREE.Color('#e8f6ff');
    for (let i = 0; i < rainCount; i++) {
      this.rain.pos.set([(rr() - 0.5) * 140, LAKE_Y + 7 + rr() * 40, -34 - rr() * 45], i * 3);
      this.rainVel[i] = 1.6 + rr() * 2.6;
      this.rain.setColor(i, tmpC.copy(cRain).lerp(new THREE.Color(PALETTE.gold), rr() < 0.15 ? 0.6 : 0).multiplyScalar(0.8 + rr() * 0.6));
      this.rain.size[i] = 0.12 + rr() * 0.18;
      this.rain.kind[i] = 0;
      this.rain.alpha[i] = 0;
    }
    this.rainPoints = new THREE.Points(this.rain.geometry, add);
    this.rainPoints.frustumCulled = false;
    scene.add(this.rainPoints);

    // fireflies
    const flyCount = 80;
    this.flies = new PointBuffers(flyCount);
    this.flyData = new Float32Array(flyCount * 6);
    for (let i = 0; i < flyCount; i++) {
      this.flyData.set([rr() * Math.PI * 2, 2.2 + rr() * 3.6, 0.04 + rr() * 0.06, rr(), -1.2 + rr() * 1.5, 3.5 + rr() * 3], i * 6);
      this.flies.setColor(i, tmpC.set(rr() < 0.25 ? '#ffe9a8' : '#ffc45a').multiplyScalar(1.5));
      this.flies.size[i] = 0.11 + rr() * 0.08;
    }
    this.flyPoints = new THREE.Points(this.flies.geometry, add);
    this.flyPoints.frustumCulled = false;
    scene.add(this.flyPoints);

    this.skyFx = new BurstPool(900, add);
    scene.add(this.skyFx.points);

    // reverse-waterfall droplets (island-local, rising along the curve)
    const fallCount = 240;
    this.falls = new PointBuffers(fallCount);
    this.fallData = new Float32Array(fallCount * 4);
    this.fallLut = waterfallCurve.getSpacedPoints(160);
    for (let i = 0; i < fallCount; i++) {
      this.fallData.set([rr(), 0.05 + rr() * 0.07, rr() * Math.PI * 2, rr()], i * 4);
      this.falls.setColor(i, tmpC.set(rr() < 0.18 ? PALETTE.gold : PALETTE.celestial).multiplyScalar(1.6));
      this.falls.size[i] = 0.12 + rr() * 0.14;
      this.falls.kind[i] = 0;
    }
    this.fallPoints = new THREE.Points(this.falls.geometry, add);
    this.fallPoints.frustumCulled = false;
    island.add(this.fallPoints);

    // charge spiral into the horns
    this.charge = new PointBuffers(90);
    for (let i = 0; i < 90; i++) {
      this.charge.setColor(i, tmpC.set(i % 5 === 0 ? PALETTE.gold : PALETTE.celestial).multiplyScalar(1.8));
      this.charge.size[i] = 0.15 + (i % 3) * 0.04;
    }
    this.chargePoints = new THREE.Points(this.charge.geometry, add);
    this.chargePoints.frustumCulled = false;
    scene.add(this.chargePoints);

    // dotted trajectory preview
    this.trail = new PointBuffers(28);
    for (let i = 0; i < 28; i++) {
      this.trail.setColor(i, tmpC.set(PALETTE.gold).multiplyScalar(1.9));
      this.trail.kind[i] = 3;
    }
    this.trailPoints = new THREE.Points(this.trail.geometry, add);
    this.trailPoints.frustumCulled = false;
    scene.add(this.trailPoints);

    this.climax = new ClimaxMorph(this.pointScale);
    scene.add(this.climax.points);
  }

  setTheme(theme: Theme): void {
    this.themeA.set(theme === 'mai' ? PALETTE.maiA : PALETTE.daoA);
    this.themeB.set(theme === 'mai' ? PALETTE.maiB : PALETTE.daoB);
  }

  /** Lantern shatter: 40–60 petals and sparks. */
  burst(pos: THREE.Vector3, kind: LanternKind): void {
    const petalCount = kind === 'festive' ? 26 : 14;
    for (let i = 0; i < petalCount; i++) {
      tmpC.copy(this.themeA).lerp(this.themeB, Math.random());
      this.petals.emit({ pos, color: tmpC, kind: 1, speed: 4.4, size: 0.32, life: 1.8, drag: 1.6, gravity: -2.4, up: 1.2 });
    }
    const sparkCount = kind === 'festive' ? 26 : 40;
    for (let i = 0; i < sparkCount; i++) {
      if (kind === 'festive') tmpC.set(i % 4 === 0 ? PALETTE.vermilion : PALETTE.gold).multiplyScalar(2.2);
      else tmpC.set(i % 3 === 0 ? '#ffffff' : PALETTE.celestial).multiplyScalar(2.4);
      this.sparks.emit({ pos, color: tmpC, kind: 0, speed: kind === 'festive' ? 6.5 : 7.5, size: 0.26, life: 0.9, drag: 2.4, gravity: -4, up: 0.8 });
    }
  }

  /** Soft sparkle puff when the goat lands. */
  landingPuff(pos: THREE.Vector3, impact: number): void {
    const n = Math.min(18, 4 + Math.floor(impact));
    for (let i = 0; i < n; i++) {
      tmpC.set(i % 2 ? PALETTE.gold : PALETTE.celestial).multiplyScalar(1.8);
      tmpV.copy(pos);
      tmpV.y += 0.1;
      this.sparks.emit({ pos: tmpV, color: tmpC, kind: 0, speed: 3.2, size: 0.18, life: 0.6, drag: 3.5, gravity: -1.5, up: 1.2 });
    }
  }

  setCharge(center: THREE.Vector3 | null, charge: number, time: number): void {
    const b = this.charge;
    for (let i = 0; i < b.count; i++) {
      if (!center || charge <= 0.01) {
        b.alpha[i] = 0;
        continue;
      }
      const phase = (time * 0.9 + i / b.count) % 1;
      const r = (1 - phase) * 1.5 + 0.05;
      const ang = i * 2.39996 + time * 5 + phase * 6;
      b.pos[i * 3] = center.x + Math.cos(ang) * r;
      b.pos[i * 3 + 1] = center.y + (1 - phase) * Math.sin(i * 1.7) * 0.7;
      b.pos[i * 3 + 2] = center.z + Math.sin(ang) * r * 0.7;
      b.alpha[i] = charge * smoothstep(0, 0.2, phase) * (0.4 + 0.6 * phase);
    }
    b.flag();
  }

  setTrajectory(points: Float32Array | null, n: number, charge: number, time: number): void {
    const b = this.trail;
    for (let i = 0; i < b.count; i++) {
      if (!points || i >= n) {
        b.alpha[i] = 0;
        continue;
      }
      b.pos[i * 3] = points[i * 3];
      b.pos[i * 3 + 1] = points[i * 3 + 1];
      b.pos[i * 3 + 2] = points[i * 3 + 2];
      const t = i / Math.max(n - 1, 1);
      b.alpha[i] = (0.35 + 0.65 * charge) * (1 - t * 0.75) * (0.8 + 0.2 * Math.sin(time * 10 - i * 0.6));
      b.size[i] = 0.2 * (1 - t * 0.45);
    }
    b.flag();
  }

  /** Caption for the next finale: lines of text fitted into worldWidth × worldHeight (before form scale). */
  setClimaxText(lines: readonly string[], worldWidth = 6.6, worldHeight = 1.6): void {
    this.climax.setText(lines, worldWidth, worldHeight);
  }

  startClimax(): void {
    this.climax.start();
    this.rainDirTarget = -3.2;
  }

  endClimax(): void {
    this.climax.stop();
    this.rainDirTarget = 0;
  }

  /** Distant horizon firework (Giao Thừa mood). */
  skyBurst(pos: THREE.Vector3, hue: number): void {
    const cols = [PALETTE.gold, '#ff5a6e', PALETTE.celestial, '#ffb347'];
    for (let i = 0; i < 60; i++) {
      tmpC.set(i % 7 === 0 ? '#fff4d8' : cols[hue % cols.length]).multiplyScalar(1.2);
      this.skyFx.emit({ pos, color: tmpC, kind: 0, speed: 9, size: 0.55, life: 1.7, drag: 1.3, gravity: -2.2, up: 0 });
    }
  }

  /** Cyan droplets (koi leaps, splashes). */
  splash(pos: THREE.Vector3, n = 30): void {
    for (let i = 0; i < n; i++) {
      tmpC.set(i % 4 === 0 ? '#ffffff' : PALETTE.celestial).multiplyScalar(1.7);
      this.sparks.emit({ pos, color: tmpC, kind: 0, speed: 5.5, size: 0.2, life: 1.0, drag: 1.8, gravity: -6, up: 2.5 });
    }
  }

  /** Blossom petals shaken loose from the tree. */
  petalShower(pos: THREE.Vector3, n = 50): void {
    for (let i = 0; i < n; i++) {
      tmpC.copy(this.themeA).lerp(this.themeB, Math.random());
      tmpV.set(pos.x + (Math.random() - 0.5) * 2.2, pos.y + (Math.random() - 0.3) * 1.4, pos.z + (Math.random() - 0.5) * 1.6);
      this.petals.emit({ pos: tmpV, color: tmpC, kind: 1, speed: 1.6, size: 0.3, life: 2.6, drag: 1.4, gravity: -1.1, up: 0.4 });
    }
  }

  /** Golden sparkle (lì xì pickup, butterflies). */
  sparkle(pos: THREE.Vector3, n = 24): void {
    for (let i = 0; i < n; i++) {
      tmpC.set(i % 3 === 0 ? '#fff4d0' : PALETTE.gold).multiplyScalar(1.8);
      this.sparks.emit({ pos, color: tmpC, kind: 0, speed: 3.8, size: 0.2, life: 0.9, drag: 2.2, gravity: -1, up: 1.6 });
    }
  }

  get climaxTime(): number {
    return this.climax.time;
  }

  setFormScale(s: number): void {
    this.climax.uniforms.uFormScale.value = s;
  }

  setPointScale(drawingBufferHeight: number, fovDeg: number): void {
    this.pointScale.value = drawingBufferHeight / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2));
  }

  update(dt: number, time: number): void {
    this.sparks.update(dt);
    this.petals.update(dt);
    this.skyFx.update(dt);
    this.climax.update(dt);

    // micro-stars: still and twinkling; during the finale they rise upward into the fireworks
    this.rainDir += (this.rainDirTarget - this.rainDir) * Math.min(1, dt * 1.2);
    const top = LAKE_Y + 46;
    const r = this.rain;
    for (let i = 0; i < r.count; i++) {
      let y = r.pos[i * 3 + 1] - this.rainVel[i] * this.rainDir * dt;
      if (y > top) y = LAKE_Y + 4;
      r.pos[i * 3 + 1] = y;
      const tw = 0.5 + 0.5 * Math.sin(time * (0.6 + (i % 7) * 0.23) + i * 1.7);
      r.alpha[i] = (0.15 + 0.6 * tw * tw) * clamp((y - LAKE_Y - 3) / 4, 0, 1);
    }
    r.flag();

    // fireflies: slow upward drift + blink, number awake follows fireflyLevel
    const fl = this.flies;
    const fd = this.flyData;
    const awake = this.fireflyLevel * fl.count;
    for (let i = 0; i < fl.count; i++) {
      const o = i * 6;
      const a = fd[o] + time * 0.08 * (i % 2 ? 1 : -1);
      const rad = fd[o + 1] + Math.sin(time * 0.5 + i) * 0.3;
      const rise = (fd[o + 3] + time * fd[o + 2]) % 1;
      fl.pos[i * 3] = Math.cos(a) * rad + Math.sin(time * 1.3 + i * 2.1) * 0.25;
      fl.pos[i * 3 + 1] = this.islandY + fd[o + 4] + rise * fd[o + 5];
      fl.pos[i * 3 + 2] = Math.sin(a) * rad * 0.85 + Math.cos(time * 1.1 + i) * 0.25;
      const blink = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(time * (1.5 + (i % 5) * 0.4) + i * 3.1), 3);
      const on = clamp(awake - i, 0, 1);
      fl.alpha[i] = on * blink * Math.sin(rise * Math.PI);
    }
    fl.flag();

    // waterfall droplets
    const f = this.falls;
    const lut = this.fallLut;
    const last = lut.length - 1;
    for (let i = 0; i < f.count; i++) {
      const d = i * 4;
      const t = (this.fallData[d] + time * this.fallData[d + 1]) % 1;
      const fi = t * last;
      const i0 = Math.floor(fi);
      const i1 = Math.min(i0 + 1, last);
      const k = fi - i0;
      const p0 = lut[i0];
      const p1 = lut[i1];
      const spread = 0.12 + t * 1.1;
      const ang = this.fallData[d + 2] + time * 1.5;
      const rad = this.fallData[d + 3] * spread;
      f.pos[i * 3] = p0.x + (p1.x - p0.x) * k + Math.cos(ang) * rad;
      f.pos[i * 3 + 1] = p0.y + (p1.y - p0.y) * k;
      f.pos[i * 3 + 2] = p0.z + (p1.z - p0.z) * k + Math.sin(ang) * rad;
      f.alpha[i] = smoothstep(0, 0.04, t) * (1 - smoothstep(0.55, 0.9, t)) * (1 - this.fallTopFade * smoothstep(0.2, 0.4, t)) * this.fallReveal;
    }
    f.flag();
  }

  fallReveal = 0;
  /** Upper fraction of the droplet column hidden during the finale (0..1). */
  fallTopFade = 0;

  dispose(): void {
    for (const p of [this.sparks.points, this.petals.points, this.rainPoints, this.flyPoints, this.skyFx.points, this.chargePoints, this.trailPoints, this.climax.points]) {
      p.geometry.dispose();
      this.scene.remove(p);
    }
    this.fallPoints.geometry.dispose();
    this.island.remove(this.fallPoints);
    (this.climax.points.material as THREE.Material).dispose();
    this.materials.forEach((m) => m.dispose());
  }
}
