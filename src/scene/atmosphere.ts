import * as THREE from 'three';
import { LAKE_Y } from '../core/config';
import { easeInOutCubic } from '../core/math';
import type { Atmosphere } from '../core/state';
import type { World } from './buildWorld';

/** Everything that changes between moods; interpolated over ~1 s. */
interface Mood {
  skyTop: THREE.Color;
  skyHorizon: THREE.Color;
  haze: THREE.Color;
  stars: number;
  milky: number;
  sun: number;
  moon: number;
  moonColor: THREE.Color;
  cloudBase: THREE.Color;
  cloudRim: THREE.Color;
  cloudAlpha: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiInt: number;
  keyColor: THREE.Color;
  keyInt: number;
  fillInt: number;
  lakeDeep: THREE.Color;
  lakeFar: THREE.Color;
  exposure: number;
  shooting: number;
  fireworks: number;
  fireflies: number;
}

const C = (h: string) => new THREE.Color(h);

const MOODS: Record<Atmosphere, Mood> = {
  // Đêm Thiên Hà
  night: {
    skyTop: C('#091326'), skyHorizon: C('#0F3A4A'), haze: C('#0F3A4A'),
    stars: 1, milky: 1, sun: 0, moon: 1, moonColor: C('#f6d27a'),
    cloudBase: C('#0f2238'), cloudRim: C('#e8b85a'), cloudAlpha: 0.46,
    hemiSky: C('#5f8fb0'), hemiGround: C('#24121a'), hemiInt: 0.9,
    keyColor: C('#ffe2bd'), keyInt: 2.0, fillInt: 0.55,
    lakeDeep: C('#040a14'), lakeFar: C('#0F3A4A'),
    exposure: 1.05, shooting: 1, fireworks: 0, fireflies: 1,
  },
  // Bình Minh Phố Cổ
  dawn: {
    skyTop: C('#5566a2'), skyHorizon: C('#e8957c'), haze: C('#f3b28f'),
    stars: 0.04, milky: 0, sun: 1, moon: 0.18, moonColor: C('#fff4e0'),
    cloudBase: C('#f0bfae'), cloudRim: C('#fff0c4'), cloudAlpha: 0.5,
    hemiSky: C('#ffe0c8'), hemiGround: C('#6a4a50'), hemiInt: 1.35,
    keyColor: C('#ffd2a0'), keyInt: 2.9, fillInt: 0.4,
    lakeDeep: C('#2d3555'), lakeFar: C('#e7a088'),
    exposure: 0.88, shooting: 0, fireworks: 0, fireflies: 0.2,
  },
  // Giao Thừa
  newyear: {
    skyTop: C('#14061c'), skyHorizon: C('#4a0f24'), haze: C('#6e1630'),
    stars: 0.75, milky: 0.35, sun: 0, moon: 0.55, moonColor: C('#ffcf8a'),
    cloudBase: C('#250a22'), cloudRim: C('#f0b850'), cloudAlpha: 0.48,
    hemiSky: C('#a0506a'), hemiGround: C('#200810'), hemiInt: 0.85,
    keyColor: C('#ffc8a0'), keyInt: 1.8, fillInt: 0.45,
    lakeDeep: C('#0b030c'), lakeFar: C('#4a0f24'),
    exposure: 1.05, shooting: 0.5, fireworks: 1, fireflies: 0.8,
  },
};

function cloneMood(m: Mood): Mood {
  const out = {} as Record<string, unknown>;
  for (const [k, v] of Object.entries(m)) out[k] = v instanceof THREE.Color ? v.clone() : v;
  return out as unknown as Mood;
}

function lerpMood(out: Mood, a: Mood, b: Mood, t: number): void {
  const o = out as unknown as Record<string, THREE.Color | number>;
  const ra = a as unknown as Record<string, THREE.Color | number>;
  const rb = b as unknown as Record<string, THREE.Color | number>;
  for (const k of Object.keys(ra)) {
    const va = ra[k];
    const vb = rb[k];
    if (va instanceof THREE.Color && vb instanceof THREE.Color) (o[k] as THREE.Color).copy(va).lerp(vb, t);
    else o[k] = (va as number) + ((vb as number) - (va as number)) * t;
  }
}

/* ────────────────────────────── crescent moon ────────────────────────────── */

function buildMoon(): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uColor: { value: new THREE.Color('#f6d27a') }, uIntensity: { value: 1 }, uTime: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uIntensity; uniform float uTime; varying vec2 vUv;
      void main() {
        vec2 p = vUv - 0.5;
        float d = length(p);
        float disk = smoothstep(0.205, 0.195, d);
        float cut = smoothstep(0.185, 0.195, length(p - vec2(0.085, 0.05)));
        float crescent = disk * cut;
        // engraved lacquer-gold rim + soft halo
        float rim = smoothstep(0.012, 0.0, abs(d - 0.2)) * cut * 0.6;
        float halo = exp(-d * 9.0) * 0.32 * (1.0 - disk * (1.0 - cut));
        vec3 col = uColor * (crescent * (0.9 + 0.1 * sin(uTime * 0.5)) + rim) + uColor * halo * 0.6;
        float a = clamp(crescent + rim + halo, 0.0, 1.0) * uIntensity;
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(22, 22), mat);
  m.position.set(21, 25, -125);
  m.lookAt(0, 6, 18);
  m.renderOrder = -9;
  m.frustumCulled = false;
  return m;
}

/* ────────────────────────────── Đông Hồ cloud ribbons ────────────────────────────── */

function buildCloud(y: number, z: number, width: number, height: number, seed: number, speed: number): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const repeat = Math.round(width / 6);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uBase: { value: new THREE.Color('#132a44') },
      uRim: { value: new THREE.Color('#f6c85f') },
      uAlpha: { value: 0.75 },
      uSeed: { value: seed },
      uSpeed: { value: speed },
      uRepeat: { value: repeat },
      uSize: { value: new THREE.Vector2(width, height) },
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uBase; uniform vec3 uRim; uniform float uAlpha; uniform float uSeed; uniform float uSpeed;
      uniform float uRepeat; uniform vec2 uSize;
      varying vec2 vUv;
      // one row of round cloud puffs; returns signed distance (world units) to the puff outline
      float puffs(vec2 w, float cell, float base, float rScale, float offset, out float inner) {
        float x = w.x / cell + offset;
        float id = floor(x);
        float h = fract(sin(id * 91.7 + uSeed) * 4375.85);
        float r = cell * (0.42 + 0.16 * h) * rScale;
        vec2 c = vec2((id + 0.5 - offset) * cell, base + r * 0.15);
        float d = length(w - c) - r;
        inner = length(w - c) / r;
        return d;
      }
      void main() {
        vec2 w = vec2(vUv.x * uSize.x + uTime * uSpeed * 6.0, vUv.y * uSize.y);
        float cell = uSize.x / uRepeat;
        float base = uSize.y * 0.34;
        float i1; float i2;
        float d1 = puffs(w, cell, base, 1.0, 0.0, i1);
        float d2 = puffs(w, cell * 1.7, base - cell * 0.25, 1.1, 0.37, i2);
        float d = min(min(d1, d2), w.y - base);          // flat underside below the puffs
        float inside = smoothstep(0.08, -0.08, d);
        float rim = smoothstep(0.16, 0.0, abs(d)) * step(base - 0.2, w.y);
        // Đông Hồ curl lines inside each puff
        float curl = (smoothstep(0.05, 0.0, abs(i1 - 0.62)) * step(d1, 0.0) + smoothstep(0.05, 0.0, abs(i2 - 0.55)) * step(d2, 0.0)) * step(base, w.y);
        float ends = smoothstep(0.0, 0.1, vUv.x) * smoothstep(1.0, 0.9, vUv.x) * smoothstep(0.0, 0.25, vUv.y);
        // break the ribbon into separate cloud banks so it never reads as a continuous fence
        float bank = sin(w.x * 0.045 + uSeed * 3.1) * 0.6 + sin(w.x * 0.117 + uSeed * 1.7) * 0.4;
        float cluster = smoothstep(0.1, 0.5, bank);
        vec3 col = mix(uBase * 0.75, uBase * 1.2, clamp(w.y / (uSize.y * 0.9), 0.0, 1.0)) + uRim * (rim * 0.45 + curl * 0.2);
        float a = (inside * 0.5 + rim * 0.42 + curl * inside * 0.2) * uAlpha * ends * cluster;
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
  m.position.set(0, y, z);
  m.renderOrder = -8;
  m.frustumCulled = false;
  return m;
}

/* ────────────────────────────── shooting stars ────────────────────────────── */

function buildShootingStar(): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uAlpha: { value: 0 }, uColor: { value: new THREE.Color('#e8fbff') } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uAlpha; uniform vec3 uColor; varying vec2 vUv;
      void main() {
        float tail = pow(vUv.x, 2.2);
        float w = smoothstep(0.5, 0.0, abs(vUv.y - 0.5)) ;
        float core = smoothstep(0.18, 0.0, abs(vUv.y - 0.5));
        float head = smoothstep(0.9, 1.0, vUv.x) * core;
        float a = (tail * w * 0.7 + head) * uAlpha;
        gl_FragColor = vec4(uColor * (0.8 + head), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  m.visible = false;
  m.frustumCulled = false;
  m.renderOrder = -7;
  return m;
}

/* ────────────────────────────── controller ────────────────────────────── */

const tmpV = new THREE.Vector3();

export class AtmosphereSystem {
  readonly group = new THREE.Group();
  readonly current: Mood;
  private from: Mood;
  private to: Mood;
  private t = 1;
  private moon = buildMoon();
  private clouds: Array<THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>>;
  private star = buildShootingStar();
  private starTimer = 4;
  private starAge = -1;
  private starStart = new THREE.Vector3();
  private starDir = new THREE.Vector3();
  private fireworkTimer = 1.5;
  /** 0..1 finale focus: dims the moon and clouds so the sky formation reads cleanly. */
  private focus = 0;
  private focusTarget = 0;
  /** Called when a distant firework should burst (world position, colour index). */
  onFirework: ((pos: THREE.Vector3, hue: number) => void) | null = null;

  constructor(private world: World, mood: Atmosphere) {
    this.current = cloneMood(MOODS[mood]);
    this.from = cloneMood(MOODS[mood]);
    this.to = MOODS[mood];
    // three layered ribbons hugging the horizon behind (and reflected below) the island
    this.clouds = [
      buildCloud(LAKE_Y + 1.6, -72, 200, 9, 1.7, 0.05),
      buildCloud(LAKE_Y + 3.6, -98, 260, 12, 4.2, -0.035),
      buildCloud(LAKE_Y + 6.2, -128, 330, 16, 7.9, 0.025),
    ];
    this.group.add(this.moon, this.star, ...this.clouds);
    this.apply();
  }

  setMood(m: Atmosphere): void {
    this.from = cloneMood(this.current);
    this.to = MOODS[m];
    this.t = 0;
  }

  setFocus(k: number): void {
    this.focusTarget = k;
  }

  get exposure(): number {
    return this.current.exposure;
  }

  get fireflies(): number {
    return this.current.fireflies;
  }

  private apply(): void {
    const m = this.current;
    const sky = this.world.env.sky;
    (sky.uTop.value as THREE.Color).copy(m.skyTop);
    (sky.uHorizon.value as THREE.Color).copy(m.skyHorizon);
    (sky.uHaze.value as THREE.Color).copy(m.haze);
    sky.uStars.value = m.stars;
    sky.uMilky.value = m.milky;
    sky.uSun.value = m.sun;
    const lake = this.world.env.lake;
    (lake.uDeep.value as THREE.Color).copy(m.lakeDeep);
    (lake.uTeal.value as THREE.Color).copy(m.lakeFar);
    const { hemi, key, fill } = this.world.env;
    hemi.color.copy(m.hemiSky);
    hemi.groundColor.copy(m.hemiGround);
    hemi.intensity = m.hemiInt;
    key.color.copy(m.keyColor);
    key.intensity = m.keyInt;
    fill.intensity = m.fillInt;
    const keep = 1 - 0.9 * this.focus;
    this.moon.material.uniforms.uIntensity.value = m.moon * keep;
    (this.moon.material.uniforms.uColor.value as THREE.Color).copy(m.moonColor);
    for (const c of this.clouds) {
      (c.material.uniforms.uBase.value as THREE.Color).copy(m.cloudBase);
      (c.material.uniforms.uRim.value as THREE.Color).copy(m.cloudRim);
      c.material.uniforms.uAlpha.value = m.cloudAlpha * (1 - 0.75 * this.focus);
    }
  }

  update(dt: number, time: number, camera: THREE.Camera): void {
    let dirty = false;
    if (this.t < 1) {
      this.t = Math.min(1, this.t + dt / 1.0);
      lerpMood(this.current, this.from, this.to, easeInOutCubic(this.t));
      dirty = true;
    }
    if (Math.abs(this.focus - this.focusTarget) > 1e-3) {
      this.focus += (this.focusTarget - this.focus) * Math.min(1, dt * 2);
      dirty = true;
    }
    if (dirty) this.apply();
    this.moon.material.uniforms.uTime.value = time;
    for (const c of this.clouds) c.material.uniforms.uTime.value = time;

    // shooting star every ~6–9 s
    const m = this.current;
    if (this.starAge < 0) {
      this.starTimer -= dt;
      if (this.starTimer <= 0 && m.shooting > 0.2) {
        this.starAge = 0;
        this.starTimer = 6 + Math.random() * 3;
        const side = Math.random() < 0.5 ? -1 : 1;
        this.starStart.set(-side * (10 + Math.random() * 40), 34 + Math.random() * 22, -95 - Math.random() * 20);
        this.starDir.set(side, -0.55 - Math.random() * 0.25, 0).normalize();
      }
      this.star.visible = false;
    } else {
      this.starAge += dt;
      const life = 1.1;
      const k = this.starAge / life;
      if (k >= 1) {
        this.starAge = -1;
        this.star.visible = false;
      } else {
        const len = 16;
        this.star.visible = true;
        tmpV.copy(this.starStart).addScaledVector(this.starDir, this.starAge * 60);
        this.star.position.copy(tmpV);
        this.star.lookAt(camera.position);
        // align the quad's x axis with the travel direction projected on screen
        this.star.rotateZ(Math.atan2(this.starDir.y, this.starDir.x));
        this.star.scale.set(len, 0.45, 1);
        this.star.material.uniforms.uAlpha.value = Math.sin(k * Math.PI) * m.shooting;
      }
    }

    // distant horizon fireworks (Giao Thừa)
    if (m.fireworks > 0.5 && this.onFirework) {
      this.fireworkTimer -= dt;
      if (this.fireworkTimer <= 0) {
        this.fireworkTimer = 1.2 + Math.random() * 1.4;
        tmpV.set((Math.random() * 2 - 1) * 55, 12 + Math.random() * 16, -72 - Math.random() * 22);
        this.onFirework(tmpV, Math.floor(Math.random() * 4));
      }
    }
  }

  dispose(): void {
    for (const m of [this.moon, this.star, ...this.clouds]) {
      m.geometry.dispose();
      m.material.dispose();
    }
    this.group.removeFromParent();
  }
}
