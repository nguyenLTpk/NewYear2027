import * as THREE from 'three';
import { lathe } from './geom';

/** Lacquer tray everything happens on. */
export const TRAY = { x: 0, y: 0, z: 0.3, r: 2.5 } as const;

const BACKDROP_FRAG = /* glsl */ `
uniform float uAspect, uTime, uWipe, uRays;
uniform vec2 uCenter, uDisc;
uniform float uDiscR;
uniform vec3 uN0, uN1, uN2, uNDisc, uNC0, uNC1, uNLine;
uniform vec3 uD0, uD1, uD2, uDDisc, uDC0, uDC1, uDLine;
varying vec2 vUv;

float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }

/* one bank of round Dong Ho clouds: x = fill mask, y = contour mask */
vec2 bank(vec2 p, float y0, float r, float off) {
  float cell = floor((p.x + off) / (r * 1.7));
  float x = mod(p.x + off, r * 1.7) - r * 0.85;
  float rr = r * (0.88 + 0.12 * hash(vec2(cell, y0))); // never below half a cell, or a gap shows
  float base = y0 + 0.05 * sin(cell * 2.4);
  float d = length(vec2(x, max(p.y - base, 0.0))) - rr;
  float aa = fwidth(p.y) * 1.3;
  float fill = 1.0 - smoothstep(-aa, aa, d);
  float l = 0.0;
  for (int i = 0; i < 3; i++) {
    float k = abs(d + rr * (0.05 + 0.26 * float(i)));
    l = max(l, 1.0 - smoothstep(rr * 0.02, rr * 0.02 + aa, k));
  }
  return vec2(fill, l * fill * smoothstep(base, base + rr * 0.12, p.y));
}

vec3 paint(vec2 p, vec3 c0, vec3 c1, vec3 c2, vec3 disc, vec3 k0, vec3 k1, vec3 line, float rays, float stars) {
  float h = clamp(p.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 col = mix(c2, c1, smoothstep(0.18, 0.56, h));
  col = mix(col, c0, smoothstep(0.5, 1.0, h));
  vec2 q = p - uDisc;
  float a = atan(q.y, q.x);
  float ray = smoothstep(-0.06, 0.06, sin(a * 11.0 + uTime * 0.09));
  col = mix(col, mix(col, vec3(1.0, 0.97, 0.82), 0.42), ray * rays * smoothstep(2.6, 0.2, length(q)));
  if (stars > 0.0) {
    vec2 g = p * 13.0;
    vec2 id = floor(g);
    float s = hash(id);
    float tw = 0.65 + 0.35 * sin(uTime * 2.0 + s * 40.0);
    float d = length(fract(g) - 0.5 - 0.3 * (vec2(hash(id + 3.1), hash(id + 7.7)) - 0.5));
    col += vec3(1.0, 0.92, 0.75) * step(0.8, s) * smoothstep(0.085, 0.02, d) * tw * smoothstep(0.42, 0.75, h);
  }
  float aa = fwidth(p.y) * 1.3;
  float dd = length(q) - uDiscR;
  col = mix(col, mix(col, disc, 0.35), 1.0 - smoothstep(0.0, uDiscR * 0.55, dd));
  col = mix(col, disc, 1.0 - smoothstep(-aa, aa, dd));
  vec2 b = bank(p, -0.36, 0.2, uTime * 0.006);
  col = mix(col, mix(k0, line, b.y * 0.55), b.x);
  b = bank(p, -0.62, 0.27, 0.13 - uTime * 0.01);
  col = mix(col, mix(mix(k0, k1, 0.55), line, b.y * 0.6), b.x);
  b = bank(p, -0.98, 0.36, 0.3 + uTime * 0.014);
  col = mix(col, mix(k1, line, b.y * 0.32), b.x);
  return col;
}

void main() {
  vec2 p = vec2((vUv.x * 2.0 - 1.0) * uAspect, vUv.y * 2.0 - 1.0);
  vec2 c = p - uCenter;
  float ang = atan(c.y, c.x);
  float edge = length(c) - uWipe * (1.0 + 0.05 * sin(ang * 9.0) + 0.03 * sin(ang * 23.0));
  float inside = uWipe <= 0.0 ? 0.0 : 1.0 - smoothstep(-0.012, 0.012, edge);
  vec3 col = inside < 1.0 ? paint(p, uN0, uN1, uN2, uNDisc, uNC0, uNC1, uNLine, 0.0, 1.0) : vec3(0.0);
  if (inside > 0.0) col = mix(col, paint(p, uD0, uD1, uD2, uDDisc, uDC0, uDC1, uDLine, uRays, 0.0), inside);
  if (uWipe > 0.0) col = mix(col, vec3(1.0, 0.98, 0.88), (1.0 - smoothstep(0.0, 0.11, abs(edge))) * 0.9);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

/**
 * Reflections for glaze and gold: a 64 × 32 hand-made light map (warm key box, cool rim box, red tray bounce).
 * Three's RoomEnvironment looked the same here but cost about 0.4 s more on a slow phone.
 */
export function makeEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const w = 64;
  const h = 32;
  const data = new Uint16Array(w * h * 4);
  const box = (u: number, v: number, cu: number, cv: number, ru: number, rv: number) => {
    const du = Math.abs(((u - cu + 1.5) % 1) - 0.5) / ru;
    const dv = Math.abs(v - cv) / rv;
    return Math.max(0, 1 - Math.max(du, dv) ** 4);
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const v = (y + 0.5) / h; // 0 = straight down
      const sky = Math.max(0, (v - 0.45) / 0.55);
      const key = box(u, v, 0.62, 0.74, 0.09, 0.15) * 11;
      const fill = box(u, v, 0.86, 0.66, 0.07, 0.2) * 4;
      const rim = box(u, v, 0.2, 0.7, 0.08, 0.14) * 6;
      const low = v < 0.45 ? 1 : 0;
      const i = (y * w + x) * 4;
      data[i] = THREE.DataUtils.toHalfFloat(0.42 + sky * 0.75 + key + fill + rim * 0.7 + low * 0.35);
      data[i + 1] = THREE.DataUtils.toHalfFloat(0.36 + sky * 0.72 + key * 0.94 + fill * 0.9 + rim * 0.8 - low * 0.12);
      data[i + 2] = THREE.DataUtils.toHalfFloat(0.4 + sky * 0.78 + key * 0.82 + fill * 0.8 + rim - low * 0.12);
      data[i + 3] = THREE.DataUtils.toHalfFloat(1);
    }
  }
  const src = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.HalfFloatType, THREE.EquirectangularReflectionMapping);
  src.minFilter = src.magFilter = THREE.LinearFilter;
  src.needsUpdate = true;
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromEquirectangular(src).texture;
  pm.dispose();
  src.dispose();
  return env;
}

const lin = (hex: string) => ({ value: new THREE.Color(hex) });

/** `old`: last night of the old year. `word`: jade festival night, when people come to ask for a word. */
export type Scenery = 'old' | 'word';
const NIGHTS: Record<Scenery, { sky: readonly string[]; hemi: string; ground: string; rim: string }> = {
  old: { sky: ['#171447', '#3c2f7d', '#a2568f', '#f3d9b0', '#4a3a86', '#231d57', '#b08ad0'], hemi: '#8f9bff', ground: '#6b2a55', rim: '#7fa0ff' },
  word: { sky: ['#04312f', '#0b5a52', '#4f9a78', '#ffd98a', '#0f6a5c', '#063b38', '#7fd0ae'], hemi: '#a9f0dc', ground: '#6b2a35', rim: '#ffd98a' },
};

/** Poster-like backdrop, lacquer tray, lights. `setDawn` moves the whole stage from the last night to the first morning. */
export class Stage {
  readonly group = new THREE.Group();
  readonly backdrop: THREE.Mesh;
  private u;
  private hemi = new THREE.HemisphereLight('#8f9bff', '#6b2a55', 1.7);
  private key = new THREE.DirectionalLight('#ffe2b8', 2.6);
  private rim = new THREE.DirectionalLight('#7fa0ff', 1.6);
  private band: THREE.Mesh;
  private bandMat: THREE.MeshBasicMaterial;
  private disposables: Array<{ dispose(): void }> = [];

  constructor(scene: THREE.Scene) {
    this.u = {
      uAspect: { value: 1 }, uTime: { value: 0 }, uWipe: { value: 0 }, uRays: { value: 1 },
      uCenter: { value: new THREE.Vector2() }, uDisc: { value: new THREE.Vector2(0, 0.1) }, uDiscR: { value: 0.4 },
      uN0: lin('#171447'), uN1: lin('#3c2f7d'), uN2: lin('#a2568f'), uNDisc: lin('#f3d9b0'), uNC0: lin('#4a3a86'), uNC1: lin('#231d57'), uNLine: lin('#b08ad0'),
      uD0: lin('#fff0c4'), uD1: lin('#ffd884'), uD2: lin('#ff9a5a'), uDDisc: lin('#ec3b2c'), uDC0: lin('#ffb27a'), uDC1: lin('#fff3dc'), uDLine: lin('#e2603f'),
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }',
      fragmentShader: BACKDROP_FRAG,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const quad = new THREE.PlaneGeometry(2, 2);
    this.backdrop = new THREE.Mesh(quad, mat);
    this.backdrop.frustumCulled = false;
    this.backdrop.renderOrder = -10;
    scene.add(this.backdrop, this.group);
    this.disposables.push(mat, quad);

    // tray: vermilion lacquer, gold lip, black foot
    const lac = new THREE.MeshStandardMaterial({ color: '#c9241f', roughness: 0.34 });
    const dark = new THREE.MeshStandardMaterial({ color: '#2a1020', roughness: 0.4 });
    const gold = new THREE.MeshStandardMaterial({ color: '#f5b83d', metalness: 0.7, roughness: 0.3 });
    this.disposables.push(lac, dark, gold);
    const add = (g: THREE.BufferGeometry, m: THREE.Material, y = 0) => {
      const o = new THREE.Mesh(g, m);
      o.position.set(TRAY.x, y, TRAY.z);
      this.group.add(o);
      this.disposables.push(g);
      return o;
    };
    const R = TRAY.r;
    add(new THREE.CircleGeometry(R, 96).rotateX(-Math.PI / 2), lac).receiveShadow = true;
    add(lathe([[R, 0], [R + 0.05, 0.05], [R + 0.12, 0.04], [R + 0.14, -0.05], [R - 0.1, -0.34], [R - 0.7, -0.42]], 96), dark);
    add(new THREE.TorusGeometry(R + 0.09, 0.035, 8, 120).rotateX(Math.PI / 2), gold, 0.045);
    for (const [r, w] of [[R * 0.9, 0.018], [R * 0.86, 0.008]]) {
      const ring = add(new THREE.RingGeometry(r - w, r + w, 96).rotateX(-Math.PI / 2), gold, 0.004);
      ring.receiveShadow = true;
    }

    // the golden line Mùi has to back up to
    this.bandMat = new THREE.MeshBasicMaterial({ color: '#ffd75a', transparent: true, opacity: 0.9, toneMapped: false, depthWrite: false });
    const bg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.band = new THREE.Mesh(bg, this.bandMat);
    this.band.position.y = 0.012;
    this.band.renderOrder = 2;
    this.group.add(this.band);
    this.disposables.push(this.bandMat, bg);

    this.key.position.set(-3.2, 6.5, 5.5);
    this.key.target.position.set(0, 0.6, 0.3);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(1024, 1024);
    const c = this.key.shadow.camera;
    c.left = -4;
    c.right = 4;
    c.top = 4.4;
    c.bottom = -3.4;
    c.near = 1;
    c.far = 16;
    this.key.shadow.bias = -0.0006;
    this.key.shadow.normalBias = 0.025;
    this.key.shadow.radius = 3;
    this.rim.position.set(4, 3.5, -5);
    scene.add(this.hemi, this.key, this.key.target, this.rim);
  }

  /** Places the golden line: centre, direction of travel, thickness along it. */
  setBand(x: number, z: number, dir: THREE.Vector3, thickness: number, width: number): void {
    this.band.position.set(x, 0.012, z);
    this.band.rotation.y = Math.atan2(dir.x, dir.z);
    this.band.scale.set(width, 1, thickness);
  }

  bandGlow(k: number, visible: boolean): void {
    this.band.visible = visible;
    this.bandMat.color.setRGB(1 + k * 0.6, 0.66 + k * 0.5, 0.1 + k * 0.7);
    this.bandMat.opacity = 0.82 + 0.18 * k;
  }

  layout(aspect: number, discX: number, discY: number, discR: number): void {
    this.u.uAspect.value = aspect;
    this.u.uDisc.value.set(discX, discY);
    this.u.uDiscR.value = discR;
  }

  setWipe(cx: number, cy: number, radius: number): void {
    this.u.uCenter.value.set(cx, cy);
    this.u.uWipe.value = radius;
  }

  private scenery: Scenery = 'old';

  /** Swaps the night palette; call it while the day still covers the screen. */
  setScenery(s: Scenery): void {
    this.scenery = s;
    const u = this.u;
    [u.uN0, u.uN1, u.uN2, u.uNDisc, u.uNC0, u.uNC1, u.uNLine].forEach((x, i) => x.value.set(NIGHTS[s].sky[i]));
  }

  /** 0 = last night of the old year, 1 = first morning. */
  setDawn(k: number): void {
    const n = NIGHTS[this.scenery];
    this.hemi.color.set(n.hemi).lerp(tmpC.set('#fff6e0'), k);
    this.hemi.groundColor.set(n.ground).lerp(tmpC.set('#ffb27a'), k);
    this.hemi.intensity = 1.7 + k * 0.4;
    this.key.color.set('#ffe2b8').lerp(tmpC.set('#fff2d8'), k);
    this.key.intensity = 2.5 + k * 0.5;
    this.rim.color.set(n.rim).lerp(tmpC.set('#ffc46b'), k);
  }

  update(time: number): void {
    this.u.uTime.value = time;
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.key.shadow.map?.dispose();
  }
}
const tmpC = new THREE.Color();
