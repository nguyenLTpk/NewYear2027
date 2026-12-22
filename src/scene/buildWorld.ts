import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ISLAND_RADIUS, ISLAND_TOP, LAKE_Y, PALETTE } from '../core/config';
import { fbm3, mulberry32 } from '../core/math';
import type { Theme } from '../core/state';
import { makeGlowTexture, makeLatticeTexture, makeRoofTexture } from '../core/textures';
import { archWall, lathe, roofGeometry, taperedTube } from './geom';

/* ────────────────────────────── shared GLSL ────────────────────────────── */

const GLSL_HASH = /* glsl */ `
  float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
  float hash13(vec3 p3) { p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
  float vnoise(vec3 p) {
    vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) { float s = 0.0; float a = 0.5; for (int i = 0; i < 4; i++) { s += vnoise(p) * a; p = p * 2.03 + 1.7; a *= 0.5; } return s; }
`;

const MAX_RIPPLES = 8;

/* ────────────────────────────── public API ────────────────────────────── */

export interface World {
  root: THREE.Group;
  island: THREE.Group;
  /** Island-local curve of the reverse waterfall (for droplet particles). */
  waterfallCurve: THREE.CatmullRomCurve3;
  update(dt: number, time: number): void;
  /** 0 = submerged, 1 = fully risen (already eased by caller). */
  setRiseOffset(offsetY: number): void;
  setWaterfallReveal(p: number): void;
  /** 0 = full waterfall, 1 = upper section faded out (finale). */
  setWaterfallTopFade(p: number): void;
  setGateGlow(p: number): void;
  setTheme(theme: Theme): void;
  spawnRipple(x: number, z: number, strength?: number): void;
  spawnRing(pos: THREE.Vector3, scale?: number, color?: THREE.ColorRepresentation): void;
  setDrop(visible: boolean, y?: number): void;
  islandTopY(): number;
  /** Uniforms / lights the atmosphere system drives. */
  env: {
    sky: Record<string, THREE.IUniform>;
    lake: Record<string, THREE.IUniform>;
    hemi: THREE.HemisphereLight;
    key: THREE.DirectionalLight;
    fill: THREE.DirectionalLight;
  };
  treeGroup: THREE.Group;
  gateGroup: THREE.Group;
  /** Smoothed world evolution 0..8 (drop count) → blossoms, astrolabe, waterfall resonance. */
  setEvolution(e: number): void;
  setGatePulse(p: number): void;
  setAstrolabeGlow(p: number): void;
  flareGate(): void;
  shakeTree(strength: number): void;
  setReflectionScale(s: number): void;
  /** Objects on this layer are drawn by the main camera only, never in the lake reflection (draw-call budget). */
  hideLayerFromReflection(layer: number): void;
  resize(width: number, height: number, pixelRatio: number): void;
  dispose(): void;
}

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpS = new THREE.Vector3();
const tmpP = new THREE.Vector3();
const tmpE = new THREE.Euler();
const Z_AXIS = new THREE.Vector3(0, 0, 1);

/** Gentle wind sway for foliage (works for both instanced and regular meshes). */
function addCacheKey(mat: THREE.Material, key: string): void {
  const k = `${(mat.userData.cacheKey as string | undefined) ?? ''}|${key}`;
  mat.userData.cacheKey = k;
  mat.customProgramCacheKey = () => k;
}

function addSway(mat: THREE.Material, timeUniform: { value: number }, strength = 0.035, base = ISLAND_TOP + 1.0): void {
  addCacheKey(mat, `sway${strength}_${base}`);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSwayTime = timeUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uSwayTime;')
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        vec4 mvPosition = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
        #endif
        vec4 swayW = modelMatrix * mvPosition;
        float swayH = max(swayW.y - ${base.toFixed(2)}, 0.0);
        mvPosition.x += sin(uSwayTime * 1.3 + swayW.y * 1.7 + swayW.z) * ${strength.toFixed(3)} * swayH;
        mvPosition.z += cos(uSwayTime * 1.05 + swayW.x * 2.1) * ${(strength * 0.7).toFixed(3)} * swayH;
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`,
      );
  };
}

/** Adds self-illumination proportional to the albedo so blossoms glow softly at night. */
function addAlbedoGlow(mat: THREE.Material, amount: number): void {
  addCacheKey(mat, `glow${amount}`);
  const prev = mat.onBeforeCompile.bind(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * ${amount.toFixed(3)};`,
    );
  };
}

/* ────────────────────────────── sky dome ────────────────────────────── */

function buildSky(timeU: { value: number }): THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  const geo = new THREE.SphereGeometry(170, 48, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTime: timeU,
      uTop: { value: new THREE.Color(PALETTE.skyTop) },
      uHorizon: { value: new THREE.Color(PALETTE.skyHorizon) },
      uCelestial: { value: new THREE.Color(PALETTE.celestial) },
      uGold: { value: new THREE.Color(PALETTE.gold) },
      uHaze: { value: new THREE.Color(PALETTE.skyHorizon) },
      uStars: { value: 1 },
      uMilky: { value: 1 },
      uSun: { value: 0 },
      uSunColor: { value: new THREE.Color('#ffc58a') },
      uSunDir: { value: new THREE.Vector3(-0.45, 0.12, -0.88).normalize() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uCelestial; uniform vec3 uGold;
      uniform vec3 uHaze; uniform float uStars; uniform float uMilky; uniform float uSun; uniform vec3 uSunColor; uniform vec3 uSunDir;
      varying vec3 vWorld;
      ${GLSL_HASH}
      // One hash per cell; empty cells exit early (most of the sky).
      float starLayer(vec3 d, float scale, float threshold, float size) {
        vec3 p = d * scale; vec3 id = floor(p);
        float h = hash13(id);
        if (h < threshold) return 0.0;
        vec3 o = fract(vec3(h * 17.13, h * 31.71, h * 47.37)) * 0.6 + 0.2;
        float s = smoothstep(size, 0.0, length(fract(p) - o));
        float tw = 0.55 + 0.45 * sin(uTime * (0.8 + h * 3.0) + h * 61.0);
        return s * tw * (0.5 + 2.2 * (h - threshold) / (1.0 - threshold));
      }
      float fbm3(vec3 p) { return vnoise(p) * 0.57 + vnoise(p * 2.03 + 1.7) * 0.29 + vnoise(p * 4.1 + 3.4) * 0.14; }
      void main() {
        vec3 dir = normalize(vWorld - cameraPosition);
        float y = dir.y;
        vec3 col = mix(uHorizon, uTop, smoothstep(-0.02, 0.55, y));
        col += uHaze * exp(-abs(y) * 9.0) * 0.55;
        float sunD = max(dot(dir, uSunDir), 0.0);
        col += uSunColor * (pow(sunD, 6.0) * 0.32 + pow(sunD, 120.0) * 0.9) * uSun;
        float a = uTime * 0.0015;
        vec3 sd = vec3(dir.x * cos(a) - dir.z * sin(a), dir.y, dir.x * sin(a) + dir.z * cos(a));
        float horizonFade = smoothstep(-0.01, 0.15, y);
        float st = starLayer(sd, 90.0, 0.935, 0.17) + starLayer(sd, 170.0, 0.9, 0.2) * 0.75;
        // curving Milky Way ribbon (noise only evaluated inside the band)
        vec3 N = normalize(vec3(0.75, 0.6, 0.15));
        float az = atan(sd.z, sd.x);
        float band = dot(sd, N) + 0.10 * sin(az * 2.0 + 0.6) + 0.045 * sin(az * 5.0 + 1.3);
        float core = exp(-pow(band / 0.17, 2.0));
        st *= uStars;
        if (core > 0.02 && y > -0.05 && uMilky > 0.01) {
          float dust = fbm3(sd * 3.4 + vec3(0.0, uTime * 0.004, 0.0));
          float lanes = smoothstep(0.48, 0.74, fbm3(sd * 7.5 + 4.0));
          float mw = core * (0.3 + 0.95 * dust) * (1.0 - 0.7 * lanes * core);
          vec3 mwCol = mix(uCelestial * 0.5, vec3(0.50, 0.42, 0.85) * 0.45, dust) + uGold * 0.18 * pow(core, 4.0);
          col += mwCol * mw * 0.32 * uMilky * smoothstep(-0.05, 0.25, y);
          st += starLayer(sd, 300.0, 0.82, 0.22) * core * 1.1 * uStars;
        }
        col += vec3(0.85, 0.95, 1.0) * st * 1.5 * horizonFade;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

/* ────────────────────────────── mirror lake ────────────────────────────── */

interface LakeHandle {
  mesh: Reflector;
  uniforms: Record<string, THREE.IUniform>;
}

function buildLake(timeU: { value: number }, width: number, height: number): LakeHandle {
  const ripples: THREE.Vector4[] = [];
  for (let i = 0; i < MAX_RIPPLES; i++) ripples.push(new THREE.Vector4(0, 0, -100, 0));
  const shader = {
    name: 'MirrorLakeShader',
    uniforms: {
      color: { value: null },
      tDiffuse: { value: null },
      textureMatrix: { value: null },
      uTime: { value: 0 },
      uRipples: { value: ripples },
      uGold: { value: new THREE.Color(PALETTE.gold) },
      uDeep: { value: new THREE.Color('#040a14') },
      uTeal: { value: new THREE.Color(PALETTE.skyHorizon) },
    },
    vertexShader: /* glsl */ `
      uniform mat4 textureMatrix;
      varying vec4 vUv;
      varying vec3 vWorld;
      void main() {
        vUv = textureMatrix * vec4(position, 1.0);
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float uTime;
      uniform vec4 uRipples[${MAX_RIPPLES}];
      uniform vec3 uGold; uniform vec3 uDeep; uniform vec3 uTeal;
      varying vec4 vUv;
      varying vec3 vWorld;
      ${GLSL_HASH}
      void main() {
        vec2 p = vWorld.xz;
        float ringSum = 0.0;
        vec2 disp = vec2(0.0);
        for (int i = 0; i < ${MAX_RIPPLES}; i++) {
          vec4 r = uRipples[i];
          float age = uTime - r.z;
          if (age < 0.0 || age > 4.5 || r.w <= 0.0) continue;
          vec2 d = p - r.xy;
          float dist = length(d);
          float radius = age * 2.4;
          float fade = (1.0 - age / 4.5) * r.w;
          float band = exp(-pow((dist - radius) * 2.4, 2.0));
          float rings = band + 0.6 * exp(-pow((dist - radius * 0.72) * 3.0, 2.0)) + 0.35 * exp(-pow((dist - radius * 0.46) * 3.6, 2.0));
          ringSum += rings * fade;
          disp += (d / max(dist, 1e-3)) * sin((dist - radius) * 9.0) * band * fade * 0.012;
        }
        disp += vec2(sin(p.x * 0.7 + uTime * 0.6) + sin(p.y * 1.3 - uTime * 0.45), cos(p.y * 0.9 + uTime * 0.5) + sin(p.x * 1.1 + uTime * 0.3)) * 0.0018;
        vec4 uv = vUv;
        uv.xy += disp * uv.w;
        vec3 refl = texture2DProj(tDiffuse, uv).rgb;
        vec3 V = normalize(cameraPosition - vWorld);
        float fres = 0.45 + 0.55 * pow(1.0 - max(V.y, 0.0), 2.5);
        float dist0 = length(p);
        vec3 base = mix(uDeep, uTeal * 0.45, smoothstep(15.0, 110.0, dist0));
        vec3 col = base + refl * fres * 0.82;
        vec2 g = p * 2.2; vec2 id = floor(g); vec2 f = fract(g) - 0.5;
        float h = hash12(id);
        vec2 o = (vec2(hash12(id + 3.1), hash12(id + 7.7)) - 0.5) * 0.6;
        float tw = 0.5 + 0.5 * sin(uTime * (1.5 + h * 4.0) + h * 40.0);
        float glint = step(0.972, h) * smoothstep(0.09, 0.0, length(f - o)) * tw;
        col += vec3(0.75, 0.93, 1.0) * glint * 1.3 * smoothstep(45.0, 6.0, dist0);
        col += uGold * ringSum * 0.7;
        col = mix(col, uTeal * 1.35, smoothstep(70.0, 165.0, dist0));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  };
  const geo = new THREE.PlaneGeometry(340, 340);
  const mesh = new Reflector(geo, {
    textureWidth: width,
    textureHeight: height,
    clipBias: 0.003,
    multisample: 0,
    shader,
  });
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = LAKE_Y;
  // 8-bit sRGB reflection target: perceptually even precision at a fraction of HalfFloat bandwidth.
  const rtTex = mesh.getRenderTarget().texture;
  rtTex.type = THREE.UnsignedByteType;
  rtTex.colorSpace = THREE.SRGBColorSpace;
  const uniforms = (mesh.material as THREE.ShaderMaterial).uniforms;
  uniforms.uTime = timeU;
  return { mesh, uniforms };
}

/* ────────────────────────────── island ────────────────────────────── */

function buildIslandBase(): THREE.Group {
  const g = new THREE.Group();
  const profile: Array<[number, number]> = [
    [0.0, -3.75], [0.2, -3.6], [0.48, -3.28], [0.78, -2.95], [1.22, -2.66], [1.36, -2.32],
    [1.96, -2.02], [2.12, -1.62], [2.62, -1.4], [2.74, -1.02], [3.06, -0.86], [3.17, -0.52],
    [3.38, -0.34], [3.42, -0.14], [3.3, 0.0],
  ];
  const stone = lathe(profile.map(([r, y]) => [r, y + ISLAND_TOP] as [number, number]), 72);
  const pos = stone.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r < 0.02) continue;
    const a = Math.atan2(z, x);
    const n = fbm3(Math.cos(a) * 1.6 + 5, y * 1.25, Math.sin(a) * 1.6, 4);
    const k = 1 + (n - 0.5) * 0.26;
    const yTop = y > ISLAND_TOP - 0.05 ? 0 : (fbm3(Math.cos(a) * 3, y * 2, Math.sin(a) * 3) - 0.5) * 0.14;
    pos.setXYZ(i, x * k, y + yTop, z * k);
  }
  stone.computeVertexNormals();
  const nrm = stone.attributes.normal as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const dark = new THREE.Color('#1d2430');
  const light = new THREE.Color('#3c475a');
  const warm = new THREE.Color('#4a3d36');
  const moss = new THREE.Color('#2c6a46');
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) - ISLAND_TOP;
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const n = fbm3(x * 0.9, y * 3.0, z * 0.9);
    const band = 0.5 + 0.5 * Math.sin(y * 6.5 + n * 5.0);
    c.copy(dark).lerp(light, band * 0.85);
    if (n > 0.62) c.lerp(warm, 0.55);
    const ny = nrm.getY(i);
    if (ny > 0.42 && y < -0.2) c.lerp(moss, Math.min((ny - 0.42) * 2.2, 0.85));
    c.multiplyScalar(0.55 + 0.45 * Math.min(1, (y + 3.8) / 3.0));
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  stone.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const stoneMesh = new THREE.Mesh(stone, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0 }));
  g.add(stoneMesh);

  // layered terrace lips wrapping the underside
  const lips: THREE.BufferGeometry[] = [];
  for (const [r, y] of [[3.27, -0.52], [2.84, -1.04], [2.22, -1.64], [1.47, -2.33], [0.86, -2.96]] as Array<[number, number]>) {
    const yy = y + ISLAND_TOP;
    const lip = lathe([[r - 0.16, yy - 0.07], [r + 0.04, yy - 0.05], [r + 0.09, yy], [r + 0.05, yy + 0.045], [r - 0.16, yy + 0.06]], 64);
    const lp = lip.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < lp.count; i++) {
      const x = lp.getX(i);
      const z = lp.getZ(i);
      const a = Math.atan2(z, x);
      const k = 1 + (fbm3(Math.cos(a) * 1.6 + 5, y * 1.25 + ISLAND_TOP, Math.sin(a) * 1.6, 4) - 0.5) * 0.26;
      lp.setX(i, x * k);
      lp.setZ(i, z * k);
    }
    lip.computeVertexNormals();
    lips.push(lip);
  }
  g.add(new THREE.Mesh(mergeGeometries(lips), new THREE.MeshStandardMaterial({ color: '#323a45', roughness: 0.95 })));
  lips.forEach((l) => l.dispose());

  // emerald moss cap (rim → centre so normals face up)
  const cap = lathe(
    [
      [3.28, ISLAND_TOP - 0.17], [3.38, ISLAND_TOP - 0.09], [3.32, ISLAND_TOP - 0.01], [3.0, ISLAND_TOP + 0.03],
      [2.4, ISLAND_TOP + 0.06], [1.6, ISLAND_TOP + 0.09], [0.8, ISLAND_TOP + 0.11], [0.0, ISLAND_TOP + 0.12],
    ],
    72,
  );
  const cpos = cap.attributes.position as THREE.BufferAttribute;
  const ccol = new Float32Array(cpos.count * 3);
  const mossA = new THREE.Color('#1c5137');
  const mossB = new THREE.Color('#3d8a55');
  for (let i = 0; i < cpos.count; i++) {
    const x = cpos.getX(i);
    const z = cpos.getZ(i);
    const n = fbm3(x * 1.3, 0, z * 1.3);
    cpos.setY(i, cpos.getY(i) + (n - 0.5) * 0.06);
    c.copy(mossA).lerp(mossB, n);
    ccol[i * 3] = c.r;
    ccol[i * 3 + 1] = c.g;
    ccol[i * 3 + 2] = c.b;
  }
  cap.setAttribute('color', new THREE.BufferAttribute(ccol, 3));
  cap.computeVertexNormals();
  g.add(new THREE.Mesh(cap, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })));
  return g;
}

/** Instanced rocks around the rim, stepping stones and tufts of grass. */
function buildIslandDetails(rand: () => number): { group: THREE.Group; orbit: THREE.InstancedMesh; orbitData: Float32Array } {
  const g = new THREE.Group();
  const rockGeo = new THREE.IcosahedronGeometry(1, 2);
  const rp = rockGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < rp.count; i++) {
    tmpP.fromBufferAttribute(rp, i);
    const n = fbm3(tmpP.x * 1.7 + 3, tmpP.y * 1.7, tmpP.z * 1.7);
    tmpP.multiplyScalar(0.75 + n * 0.5);
    rp.setXYZ(i, tmpP.x, tmpP.y, tmpP.z);
  }
  rockGeo.computeVertexNormals();
  const rockMat = new THREE.MeshStandardMaterial({ color: '#4a5566', roughness: 0.9, flatShading: true });
  const rimCount = 30;
  const stepCount = 13;
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rimCount + stepCount);
  const col = new THREE.Color();
  let k = 0;
  for (let i = 0; i < rimCount; i++) {
    const a = (i / rimCount) * Math.PI * 2 + rand() * 0.15;
    const r = 3.05 + rand() * 0.25;
    const s = 0.1 + rand() * 0.2;
    tmpP.set(Math.cos(a) * r, ISLAND_TOP + 0.02, Math.sin(a) * r);
    tmpQ.setFromEuler(tmpE.set(rand() * 3, rand() * 3, rand() * 3));
    tmpS.set(s * (1 + rand() * 0.6), s * 0.7, s);
    rocks.setMatrixAt(k, tmpM.compose(tmpP, tmpQ, tmpS));
    rocks.setColorAt(k++, col.setHSL(0.6, 0.12, 0.25 + rand() * 0.15));
  }
  // cobblestone path from the gate towards the goat (two staggered rows)
  for (let i = 0; i < stepCount; i++) {
    const row = i % 2 === 0 ? -1 : 1;
    const zz = -1.05 + i * 0.16;
    tmpP.set(row * (0.14 + rand() * 0.05) + Math.sin(zz * 2.2) * 0.08, ISLAND_TOP + 0.085, zz);
    tmpQ.setFromEuler(tmpE.set(0, rand() * 3, 0));
    const s = 0.11 + rand() * 0.05;
    tmpS.set(s * 1.3, 0.035, s);
    rocks.setMatrixAt(k, tmpM.compose(tmpP, tmpQ, tmpS));
    rocks.setColorAt(k++, col.setHSL(0.1, 0.08, 0.42 + rand() * 0.14));
  }
  g.add(rocks);

  // floating shards orbiting under the island
  const orbitCount = 14;
  const orbit = new THREE.InstancedMesh(rockGeo, rockMat, orbitCount);
  const orbitData = new Float32Array(orbitCount * 4);
  for (let i = 0; i < orbitCount; i++) {
    orbitData[i * 4] = rand() * Math.PI * 2; // angle
    orbitData[i * 4 + 1] = 2.6 + rand() * 2.0; // radius
    orbitData[i * 4 + 2] = ISLAND_TOP - 1.0 - rand() * 2.6; // height
    orbitData[i * 4 + 3] = 0.08 + rand() * 0.16; // size
    orbit.setColorAt(i, col.setHSL(0.58, 0.15, 0.22 + rand() * 0.12));
  }
  g.add(orbit);

  // grass tufts (three bent blades merged)
  const blades: THREE.BufferGeometry[] = [];
  for (let b = 0; b < 3; b++) {
    const a = (b / 3) * Math.PI * 2;
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(Math.cos(a) * 0.05, 0.12, Math.sin(a) * 0.05),
      new THREE.Vector3(Math.cos(a) * 0.14, 0.2, Math.sin(a) * 0.14),
    );
    blades.push(taperedTube(curve, 5, 3, 0.022, 0.002));
  }
  const tuftGeo = mergeGeometries(blades);
  blades.forEach((b) => b.dispose());
  const tuftMat = new THREE.MeshStandardMaterial({ color: '#4f9a5a', roughness: 0.8 });
  const tuftCount = 110;
  const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, tuftCount);
  const avoid: Array<[number, number, number]> = [
    [0, -1.55, 1.6], // gate
    [2.1, -0.9, 0.5], // tree
    [-2.05, 0.1, 0.65], // basin
    [0, 0.9, 0.75], // goat
    [0, -0.3, 0.32], // path
    ...LAMP_SPOTS.map(([x, z]) => [x, z, 0.28] as [number, number, number]),
  ];
  let placed = 0;
  let guard = 0;
  while (placed < tuftCount && guard++ < 4000) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * 3.15;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (avoid.some(([ax, az, ar]) => Math.hypot(x - ax, z - az) < ar)) continue;
    tmpP.set(x, ISLAND_TOP + 0.1 - (r / 3.3) * 0.08, z);
    tmpQ.setFromEuler(tmpE.set(0, rand() * 6.28, 0));
    const s = 0.6 + rand() * 0.9;
    tmpS.set(s, s * (0.8 + rand() * 0.6), s);
    tufts.setMatrixAt(placed, tmpM.compose(tmpP, tmpQ, tmpS));
    tufts.setColorAt(placed, col.setHSL(0.3 + rand() * 0.06, 0.45, 0.3 + rand() * 0.15));
    placed++;
  }
  tufts.count = placed;
  g.add(tufts);
  g.add(buildStoneLamps());
  return { group: g, orbit, orbitData };
}

/** Miniature stone courtyard lamps (đèn đá) flanking the path, with warm (non-blooming) cores. */
const LAMP_SPOTS: Array<[number, number]> = [[-0.82, -0.72], [0.82, -0.72], [-1.05, 0.42], [1.05, 0.42]];

function buildStoneLamps(): THREE.Group {
  const g = new THREE.Group();
  const parts = [
    lathe([[0, 0], [0.1, 0], [0.1, 0.04], [0.07, 0.06], [0.0, 0.06]], 6), // footing
    lathe([[0.0, 0.06], [0.04, 0.06], [0.035, 0.24], [0.0, 0.24]], 8).translate(0, 0, 0), // shaft
    lathe([[0, 0.24], [0.085, 0.24], [0.085, 0.26], [0.0, 0.26]], 4), // shelf
    lathe([[0.0, 0.37], [0.12, 0.37], [0.13, 0.39], [0.05, 0.45], [0.02, 0.5], [0.0, 0.5]], 4), // roof
  ];
  const stoneGeo = mergeGeometries(parts);
  parts.forEach((pp) => pp.dispose());
  const coreGeo = lathe([[0.0, 0.26], [0.06, 0.26], [0.06, 0.37], [0.0, 0.37]], 4);
  const stone = new THREE.InstancedMesh(stoneGeo, new THREE.MeshStandardMaterial({ color: '#8a857a', roughness: 0.92, flatShading: true }), LAMP_SPOTS.length);
  const core = new THREE.InstancedMesh(coreGeo, new THREE.MeshStandardMaterial({ color: '#ffcf86', emissive: new THREE.Color('#ff9f45'), emissiveIntensity: 0.85, roughness: 0.6 }), LAMP_SPOTS.length);
  LAMP_SPOTS.forEach(([x, z], i) => {
    tmpP.set(x, ISLAND_TOP + 0.06, z);
    tmpQ.setFromEuler(tmpE.set(0, Math.PI / 4 + i * 0.2, 0));
    tmpS.setScalar(1.15);
    tmpM.compose(tmpP, tmpQ, tmpS);
    stone.setMatrixAt(i, tmpM);
    core.setMatrixAt(i, tmpM);
  });
  g.add(stone, core);
  return g;
}

/* ────────────────────────────── Cổng Tam Quan ────────────────────────────── */

interface GateHandle {
  group: THREE.Group;
  eaveLanterns: THREE.Object3D[];
  lanternMat: THREE.MeshStandardMaterial;
  latticeMat: THREE.MeshStandardMaterial;
  light: THREE.PointLight;
}

function makePlaqueTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = PALETTE.obsidian;
    ctx.fillRect(0, 0, 256, 96);
    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, 244, 84);
    ctx.fillStyle = PALETTE.gold;
    ctx.font = '700 44px "Playfair Display", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Phúc Lộc', 128, 50);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildGate(lanternGeo: THREE.BufferGeometry): GateHandle {
  const group = new THREE.Group();
  const lacquer = new THREE.MeshPhysicalMaterial({ color: PALETTE.vermilion, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.15 });
  // warm ochre (vàng đất) plaster: traditional, and dark enough for the ivory goat to read against it
  const plaster = new THREE.MeshStandardMaterial({ color: '#b98a52', roughness: 0.85 });
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#7d786e', roughness: 0.9 });
  const gold = new THREE.MeshStandardMaterial({ color: PALETTE.gold, metalness: 1, roughness: 0.3 });
  const obsidian = new THREE.MeshPhysicalMaterial({ color: PALETTE.obsidian, roughness: 0.35, clearcoat: 1 });
  const roofTex = makeRoofTexture();
  roofTex.repeat.set(1, 1);
  const roofMat = new THREE.MeshStandardMaterial({ map: roofTex, roughness: 0.55, side: THREE.DoubleSide });

  // plinth (rounded slab)
  const slab = new THREE.Shape();
  const sw = 1.75;
  const sd = 0.42;
  slab.moveTo(-sw, -sd);
  slab.lineTo(sw, -sd);
  slab.quadraticCurveTo(sw + 0.08, -sd, sw + 0.08, -sd + 0.08);
  slab.lineTo(sw + 0.08, sd - 0.08);
  slab.quadraticCurveTo(sw + 0.08, sd, sw, sd);
  slab.lineTo(-sw, sd);
  slab.quadraticCurveTo(-sw - 0.08, sd, -sw - 0.08, sd - 0.08);
  slab.lineTo(-sw - 0.08, -sd + 0.08);
  slab.quadraticCurveTo(-sw - 0.08, -sd, -sw, -sd);
  const plinthGeo = new THREE.ExtrudeGeometry(slab, { depth: 0.14, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 });
  plinthGeo.rotateX(-Math.PI / 2);
  group.add(new THREE.Mesh(plinthGeo, stoneMat));

  // walls with arched openings
  const walls = mergeGeometries([
    archWall(1.25, 1.75, 0.66, 1.2, 0.34).translate(0, 0.14, 0),
    archWall(0.8, 1.3, 0.4, 0.82, 0.3).translate(-1.07, 0.14, 0),
    archWall(0.8, 1.3, 0.4, 0.82, 0.3).translate(1.07, 0.14, 0),
  ]);
  group.add(new THREE.Mesh(walls, plaster));

  // warm golden lattice doors set inside each arch: depth + detail instead of a white void
  const latticeTex = makeLatticeTexture();
  const latticeMat = new THREE.MeshStandardMaterial({
    map: latticeTex,
    emissiveMap: latticeTex,
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 0,
    roughness: 0.7,
  });
  for (const [x, w, h] of [[0, 0.7, 1.22], [-1.07, 0.44, 0.84], [1.07, 0.44, 0.84]] as Array<[number, number, number]>) {
    const door = new THREE.Mesh(new THREE.PlaneGeometry(w, h), latticeMat);
    door.position.set(x, 0.14 + h / 2, -0.04);
    group.add(door);
  }

  // lacquered pillars with slight entasis
  const pillarGeos: THREE.BufferGeometry[] = [];
  const goldGeos: THREE.BufferGeometry[] = [];
  const pillarSpots: Array<[number, number]> = [
    [-0.67, 1.92], [0.67, 1.92], [-1.49, 1.44], [1.49, 1.44],
  ];
  for (const [x, h] of pillarSpots) {
    for (const z of [0.22, -0.22]) {
      pillarGeos.push(lathe([[0.085, 0], [0.08, 0.05], [0.068, 0.12], [0.064, h - 0.1], [0.075, h - 0.04], [0.082, h]], 16).translate(x, 0.14, z));
      goldGeos.push(new THREE.TorusGeometry(0.075, 0.016, 8, 20).rotateX(Math.PI / 2).translate(x, 0.14 + h - 0.12, z));
    }
  }
  // lintel beams
  for (const [y, w] of [[1.86, 1.5], [1.38, 0.92]] as Array<[number, number]>) {
    const xs = w > 1 ? [0] : [-1.07, 1.07];
    for (const x of xs) {
      const beam = new THREE.CylinderGeometry(0.05, 0.05, w, 10).rotateZ(Math.PI / 2);
      for (const z of [0.22, -0.22]) pillarGeos.push(beam.clone().translate(x, y + 0.14, z));
      beam.dispose();
    }
  }
  group.add(new THREE.Mesh(mergeGeometries(pillarGeos), lacquer));
  pillarGeos.forEach((p) => p.dispose());

  // roofs
  const roofGeos: THREE.BufferGeometry[] = [];
  const ridgeGeos: THREE.BufferGeometry[] = [];
  const roofs: Array<{ x: number; y: number; w: number; d: number; h: number; curl: number }> = [
    { x: 0, y: 1.98, w: 1.8, d: 1.02, h: 0.34, curl: 0.24 },
    { x: 0, y: 2.42, w: 1.22, d: 0.78, h: 0.3, curl: 0.2 },
    { x: -1.07, y: 1.5, w: 1.08, d: 0.78, h: 0.26, curl: 0.17 },
    { x: 1.07, y: 1.5, w: 1.08, d: 0.78, h: 0.26, curl: 0.17 },
  ];
  const cornerPositions: THREE.Vector3[] = [];
  for (const r of roofs) {
    roofGeos.push(roofGeometry(r.w, r.d, r.h, r.curl).translate(r.x, r.y, 0));
    const half = r.w / 2 + 0.06;
    const ridge = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-half - 0.05, r.h + r.curl * 0.85, 0),
      new THREE.Vector3(-half * 0.7, r.h + 0.04, 0),
      new THREE.Vector3(0, r.h + 0.03, 0),
      new THREE.Vector3(half * 0.7, r.h + 0.04, 0),
      new THREE.Vector3(half + 0.05, r.h + r.curl * 0.85, 0),
    ]);
    ridgeGeos.push(taperedTube(ridge, 40, 8, 0.035, 0.035).translate(r.x, r.y, 0));
    // upturned corner curls (đầu đao)
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const cx = sx * (r.w / 2) * 1.1;
        const cy = r.curl * 1.25;
        const cz = (sz * r.d) / 2;
        const curl = new THREE.CatmullRomCurve3([
          new THREE.Vector3(cx * 0.92, cy * 0.8, cz * 0.95),
          new THREE.Vector3(cx, cy, cz),
          new THREE.Vector3(cx + sx * 0.08, cy + 0.12, cz + sz * 0.03),
          new THREE.Vector3(cx + sx * 0.03, cy + 0.2, cz),
        ]);
        goldGeos.push(taperedTube(curl, 12, 6, 0.028, 0.008).translate(r.x, r.y, 0));
        if (r.y > 1.9 && r.y < 2.2) cornerPositions.push(new THREE.Vector3(r.x + cx, r.y + cy - 0.02, cz));
      }
    }
  }
  group.add(new THREE.Mesh(mergeGeometries(roofGeos), roofMat));
  group.add(new THREE.Mesh(mergeGeometries(ridgeGeos), obsidian));
  roofGeos.forEach((g) => g.dispose());
  ridgeGeos.forEach((g) => g.dispose());

  // finial: gourd (hồ lô) + pearl on top ridge
  goldGeos.push(lathe([[0, 0], [0.06, 0.03], [0.07, 0.08], [0.04, 0.13], [0.03, 0.15], [0.05, 0.19], [0.045, 0.24], [0, 0.27]], 16).translate(0, 2.42 + 0.33, 0));
  for (const x of [-1.07, 1.07]) goldGeos.push(new THREE.SphereGeometry(0.05, 12, 8).translate(x, 1.5 + 0.32, 0));
  group.add(new THREE.Mesh(mergeGeometries(goldGeos), gold));
  goldGeos.forEach((g) => g.dispose());

  // frieze band + plaque between roof tiers
  const frieze = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.32, 4, 1).rotateY(Math.PI / 4).scale(1.25, 1, 0.55), lacquer);
  frieze.position.set(0, 2.28, 0);
  group.add(frieze);
  const plaqueTex = makePlaqueTexture();
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.22), new THREE.MeshStandardMaterial({ map: plaqueTex, roughness: 0.4, emissive: new THREE.Color('#3a2a10'), emissiveMap: plaqueTex }));
  plaque.position.set(0, 2.28, 0.2);
  group.add(plaque);

  // eave lanterns
  const lanternMat = new THREE.MeshStandardMaterial({ color: PALETTE.vermilion, emissive: new THREE.Color('#ff5a2a'), emissiveIntensity: 0, roughness: 0.6 });
  const eaveLanterns: THREE.Object3D[] = [];
  for (const p of cornerPositions) {
    const pivot = new THREE.Group();
    pivot.position.copy(p);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.16, 4).translate(0, -0.08, 0), obsidian);
    const body = new THREE.Mesh(lanternGeo, lanternMat);
    body.scale.setScalar(0.24);
    body.position.y = -0.24;
    pivot.add(cord, body);
    group.add(pivot);
    eaveLanterns.push(pivot);
  }
  const light = new THREE.PointLight('#ffb070', 0, 5, 1.8);
  light.position.set(0, 1.2, 1.1);
  group.add(light);
  return { group, eaveLanterns, lanternMat, latticeMat, light };
}

/* ────────────────────────────── blossom tree ────────────────────────────── */

function flowerGeometry(): THREE.BufferGeometry {
  const seg = 60;
  const positions: number[] = [0, 0, 0];
  const colors: number[] = [1.0, 0.62, 0.25];
  const indices: number[] = [];
  const rings: Array<[number, [number, number, number]]> = [
    [0.32, [1.0, 0.85, 0.55]],
    [1.0, [1.0, 1.0, 1.0]],
  ];
  for (const [rs, col] of rings) {
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const lobe = 0.38 + 0.62 * Math.pow(Math.abs(Math.cos(a * 2.5)), 0.55);
      const r = rs * lobe * 0.5;
      positions.push(Math.cos(a) * r, Math.sin(a) * r, r * r * 0.9);
      colors.push(col[0], col[1], col[2]);
    }
  }
  for (let i = 0; i < seg; i++) {
    const a = 1 + i;
    const b = 1 + ((i + 1) % seg);
    indices.push(0, a, b);
    const c = a + seg;
    const d = b + seg;
    indices.push(a, c, d, a, d, b);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

interface TreeHandle {
  group: THREE.Group;
  flowers: THREE.InstancedMesh;
  flowerSpots: THREE.Vector3[]; // island-local
  /** Rest pose per flower + the evolution value at which it blooms. */
  basePos: THREE.Vector3[];
  baseQuat: THREE.Quaternion[];
  baseScale: Float32Array;
  bloomAt: Float32Array;
}

const BASE_FLOWERS = 300;

function buildTree(rand: () => number, timeU: { value: number }): TreeHandle {
  const group = new THREE.Group();
  group.position.set(2.15, ISLAND_TOP + 0.05, -0.95);
  group.scale.setScalar(1.18);
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const trunk = new THREE.CatmullRomCurve3([V(0, -0.05, 0), V(-0.12, 0.45, 0.05), V(0.1, 0.9, -0.05), V(-0.06, 1.35, 0.08), V(0.08, 1.7, 0)]);
  const gnarl = (t: number, a: number) => 1 + 0.12 * Math.sin(a * 3 + t * 9) * (1 - t * 0.5);
  const geos: THREE.BufferGeometry[] = [taperedTube(trunk, 40, 12, 0.24, 0.1, { wobble: gnarl })];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const root = new THREE.CatmullRomCurve3([V(0, 0.25, 0), V(Math.cos(a) * 0.22, 0.05, Math.sin(a) * 0.22), V(Math.cos(a) * 0.42, -0.04, Math.sin(a) * 0.42)]);
    geos.push(taperedTube(root, 10, 6, 0.1, 0.02));
  }
  const limbs: THREE.CatmullRomCurve3[] = [
    new THREE.CatmullRomCurve3([trunk.getPointAt(0.55), V(-0.6, 1.5, 0.2), V(-1.05, 1.9, 0.35), V(-1.3, 2.25, 0.3)]),
    new THREE.CatmullRomCurve3([trunk.getPointAt(1), V(0.5, 2.1, 0.1), V(0.95, 2.35, 0.25), V(1.2, 2.7, 0.12)]),
    new THREE.CatmullRomCurve3([trunk.getPointAt(1), V(-0.1, 2.2, -0.3), V(-0.3, 2.7, -0.5), V(-0.18, 3.05, -0.6)]),
    new THREE.CatmullRomCurve3([trunk.getPointAt(0.75), V(0.45, 1.6, -0.35), V(0.85, 1.85, -0.6), V(1.0, 2.15, -0.85)]),
    new THREE.CatmullRomCurve3([trunk.getPointAt(1), V(0.1, 2.3, 0.35), V(0.25, 2.8, 0.55), V(0.5, 3.0, 0.62)]),
  ];
  const branchCurves: Array<{ curve: THREE.CatmullRomCurve3; weight: number }> = [];
  for (const limb of limbs) {
    geos.push(taperedTube(limb, 28, 8, 0.095, 0.022, { power: 0.8 }));
    branchCurves.push({ curve: limb, weight: 1 });
    for (const t of [0.45, 0.75]) {
      const p = limb.getPointAt(t);
      const dir = limb.getTangentAt(t);
      const side = new THREE.Vector3(rand() - 0.5, 0.6 + rand() * 0.4, rand() - 0.5).normalize();
      const end = p.clone().add(dir.multiplyScalar(0.25)).add(side.multiplyScalar(0.45));
      const mid = p.clone().lerp(end, 0.5).add(V(0, 0.08, 0));
      const twig = new THREE.CatmullRomCurve3([p, mid, end]);
      geos.push(taperedTube(twig, 10, 5, 0.04, 0.008));
      branchCurves.push({ curve: twig, weight: 0.6 });
    }
  }
  const barkGeo = mergeGeometries(geos);
  geos.forEach((g) => g.dispose());
  const barkMat = new THREE.MeshStandardMaterial({ color: '#3d2a22', roughness: 0.85 });
  addSway(barkMat, timeU, 0.03, ISLAND_TOP + 1.2);
  group.add(new THREE.Mesh(barkGeo, barkMat));

  // blossoms: the first BASE_FLOWERS start as buds, the rest burst open with the first drops
  const count = 460;
  const fGeo = flowerGeometry();
  const fMat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.5 });
  addSway(fMat, timeU, 0.03, ISLAND_TOP + 1.2);
  addAlbedoGlow(fMat, 0.32);
  const flowers = new THREE.InstancedMesh(fGeo, fMat, count);
  const totalW = branchCurves.reduce((s, b) => s + b.weight, 0);
  const flowerSpots: THREE.Vector3[] = [];
  const basePos: THREE.Vector3[] = [];
  const baseQuat: THREE.Quaternion[] = [];
  const baseScale = new Float32Array(count);
  const bloomAt = new Float32Array(count);
  flowers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const dir = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    let pick = rand() * totalW;
    let chosen = branchCurves[0].curve;
    for (const b of branchCurves) {
      pick -= b.weight;
      if (pick <= 0) {
        chosen = b.curve;
        break;
      }
    }
    const t = 0.3 + 0.7 * Math.pow(rand(), 0.6);
    chosen.getPointAt(t, tmpP);
    const spread = (0.1 + t * 0.2) * (i >= BASE_FLOWERS ? 1.35 : 1);
    tmpP.x += (rand() - 0.5) * spread * 2;
    tmpP.y += (rand() - 0.3) * spread * 1.6;
    tmpP.z += (rand() - 0.5) * spread * 2;
    dir.set(tmpP.x * 0.6, 0.7, tmpP.z * 0.4 + 0.9).normalize().add(tmpS.set(rand() - 0.5, rand() - 0.3, rand() - 0.5).multiplyScalar(0.8)).normalize();
    tmpQ.setFromUnitVectors(Z_AXIS, dir);
    const s = 0.12 + rand() * 0.09;
    basePos.push(tmpP.clone());
    baseQuat.push(tmpQ.clone());
    baseScale[i] = s;
    bloomAt[i] = i < BASE_FLOWERS ? 0 : 0.35 + rand() * 1.9;
    flowerSpots.push(tmpP.clone().multiplyScalar(group.scale.x).add(group.position));
  }
  group.add(flowers);
  return { group, flowers, flowerSpots, basePos, baseQuat, baseScale, bloomAt };
}

/* ────────────────────────────── reverse waterfall ────────────────────────────── */

const BASIN_POS = new THREE.Vector3(-2.05, ISLAND_TOP, 0.15);

interface WaterfallHandle {
  group: THREE.Group;
  curve: THREE.CatmullRomCurve3;
  reveal: { value: number };
  topFade: { value: number };
  widen: { value: number };
  light: THREE.PointLight;
}

/**
 * Thiên Hà Thủy: a slender, translucent jade-cyan ribbon (normal-blended body with Fresnel edges)
 * plus a faint additive caustic core, rising from a misty spring basin.
 */
function buildWaterfall(timeU: { value: number }): WaterfallHandle {
  const group = new THREE.Group();
  const reveal = { value: 0 };
  const topFade = { value: 0 };
  const widen = { value: 0 };
  const b = BASIN_POS;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(b.x, b.y + 0.08, b.z),
    new THREE.Vector3(b.x - 0.06, b.y + 1.2, b.z - 0.15),
    new THREE.Vector3(b.x - 0.5, b.y + 3.0, b.z - 0.9),
    new THREE.Vector3(b.x - 1.3, b.y + 5.2, b.z - 2.3),
    new THREE.Vector3(b.x - 1.75, b.y + 7.8, b.z - 4.6),
    new THREE.Vector3(b.x - 3.2, b.y + 10.2, b.z - 7.2),
    new THREE.Vector3(b.x - 6.2, b.y + 12.8, b.z - 10.2),
    new THREE.Vector3(b.x - 10.5, b.y + 15.4, b.z - 13.5),
  ]);
  const vert = /* glsl */ `
    uniform float uWiden;
    varying vec2 vUv; varying vec3 vNormalW; varying vec3 vWorld;
    void main() {
      vUv = uv;
      vec3 p = position + normal * uWiden * (0.05 + 0.16 * uv.x);
      vec4 wp = modelMatrix * vec4(p, 1.0);
      vWorld = wp.xyz;
      vNormalW = normalize(mat3(modelMatrix) * normal);
      gl_Position = projectionMatrix * viewMatrix * wp;
    }`;
  const common = /* glsl */ `
    uniform float uTime; uniform float uReveal; uniform float uTopFade; uniform float uIntensity;
    uniform vec3 uJade; uniform vec3 uEdge; uniform vec3 uGold;
    varying vec2 vUv; varying vec3 vNormalW; varying vec3 vWorld;
    float waterMask(out float caust, out float rim) {
      float along = vUv.x;
      float a = vUv.y * 6.28318;
      float flow = along * 30.0 - uTime * 1.9;
      float n1 = sin(a * 3.0 + flow * 1.3 + sin(flow * 0.7 + a) * 1.6);
      float n2 = sin(a * 5.0 - flow * 1.9 + cos(flow * 0.5 - a * 2.0) * 2.0);
      caust = smoothstep(0.35, 1.0, pow(abs(n1 * n2), 0.6));
      vec3 V = normalize(cameraPosition - vWorld);
      float facing = abs(dot(normalize(vNormalW), V));
      rim = pow(1.0 - facing, 2.2);
      float grow = smoothstep(uReveal + 0.001, uReveal - 0.06, along);
      float fade = smoothstep(0.0, 0.03, along) * (1.0 - smoothstep(0.6, 1.0, along)) * grow;
      fade *= 1.0 - uTopFade * smoothstep(0.22, 0.42, along); // finale: the sky belongs to the horns
      return fade;
    }`;
  const uniforms = (intensity: number) => ({
    uTime: timeU,
    uReveal: reveal,
    uTopFade: topFade,
    uWiden: widen,
    uIntensity: { value: intensity },
    uJade: { value: new THREE.Color('#36B5D8') },
    uEdge: { value: new THREE.Color(PALETTE.celestial) },
    uGold: { value: new THREE.Color(PALETTE.gold) },
  });
  // translucent body (normal blending: never sums to white)
  const bodyMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: uniforms(1),
    vertexShader: vert,
    fragmentShader: /* glsl */ `
      ${common}
      void main() {
        float caust; float rim;
        float fade = waterMask(caust, rim);
        vec3 col = mix(uJade * 0.85, uEdge, rim * 0.9 + caust * 0.25);
        float alpha = (0.1 + 0.5 * rim + 0.22 * caust) * fade * uIntensity;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.85));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  // faint additive caustic sparkle core
  const coreMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: uniforms(0.55),
    vertexShader: vert,
    fragmentShader: /* glsl */ `
      ${common}
      void main() {
        float caust; float rim;
        float fade = waterMask(caust, rim);
        float sparkle = pow(caust, 3.0);
        vec3 col = uEdge * (0.25 + caust * 0.6) + uGold * sparkle * 0.45;
        gl_FragColor = vec4(col, clamp((0.15 + caust * 0.6) * fade * uIntensity * (1.0 - rim), 0.0, 1.0));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const body = new THREE.Mesh(taperedTube(curve, 180, 16, 0.08, 0.55, { power: 1.3 }), bodyMat);
  const core = new THREE.Mesh(taperedTube(curve, 160, 8, 0.03, 0.18, { power: 1.3 }), coreMat);
  body.frustumCulled = core.frustumCulled = false;
  body.renderOrder = 3;
  core.renderOrder = 4;
  group.add(body, core);

  // jade spring basin
  const basin = new THREE.Mesh(
    lathe([[0, -0.22], [0.28, -0.2], [0.48, -0.08], [0.56, 0.06], [0.52, 0.11], [0.45, 0.06], [0.3, -0.08], [0, -0.1]], 32),
    new THREE.MeshPhysicalMaterial({ color: '#3f9c80', roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.1 }),
  );
  basin.position.copy(b).add(tmpP.set(0, 0.14, 0));
  group.add(basin);
  // translucent water surface + soft mist rings spilling past the rim (no clipped white disk)
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(0.47, 40).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: timeU, uJade: { value: new THREE.Color('#36B5D8') }, uEdge: { value: new THREE.Color(PALETTE.celestial) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform vec3 uJade; uniform vec3 uEdge; varying vec2 vUv;
        void main() {
          float d = length(vUv - 0.5) * 2.0;
          float rings = smoothstep(0.75, 1.0, 0.5 + 0.5 * sin(d * 16.0 - uTime * 3.0));
          vec3 col = mix(uJade * 0.7, uEdge, rings * 0.6 + smoothstep(0.7, 1.0, d) * 0.3);
          gl_FragColor = vec4(col, 0.55 + rings * 0.2);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  water.position.copy(b).add(tmpP.set(0, 0.2, 0));
  group.add(water);
  const mist = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 2.6).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: timeU, uEdge: { value: new THREE.Color(PALETTE.celestial) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform vec3 uEdge; varying vec2 vUv;
        void main() {
          float d = length(vUv - 0.5) * 2.0;
          float a = 0.0;
          for (int i = 0; i < 3; i++) {
            float ph = fract(uTime * 0.35 + float(i) / 3.0);
            float r = 0.32 + ph * 0.68;
            a += exp(-pow((d - r) * 18.0, 2.0)) * (1.0 - ph) * 0.5;
          }
          a *= smoothstep(1.0, 0.85, d) * smoothstep(0.28, 0.36, d);
          gl_FragColor = vec4(uEdge * 0.8, a * 0.45);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  mist.position.copy(b).add(tmpP.set(0, 0.13, 0));
  group.add(mist);
  const light = new THREE.PointLight('#5fd0ee', 2.0, 4.5, 1.6);
  light.position.copy(b).add(tmpP.set(0, 0.8, 0.2));
  group.add(light);
  return { group, curve, reveal, topFade, widen, light };
}

/* ────────────────────────────── celestial astrolabe ────────────────────────────── */

interface AstrolabeHandle {
  group: THREE.Group;
  update(dt: number, visibility: number, glow: number): void;
}

/** Concentric lacquer-and-gold music-box rings with engraved ticks, rising behind the gate (tier 3–4). */
function buildAstrolabe(): AstrolabeHandle {
  const group = new THREE.Group();
  group.position.set(0, ISLAND_TOP + 2.35, -2.75);
  const gold = new THREE.MeshStandardMaterial({ color: PALETTE.gold, metalness: 1, roughness: 0.28, transparent: true, emissive: new THREE.Color(PALETTE.gold), emissiveIntensity: 0.05 });
  const lacquer = new THREE.MeshPhysicalMaterial({ color: PALETTE.vermilion, roughness: 0.35, clearcoat: 1, transparent: true });
  const dialMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uOpacity: { value: 0 }, uGlow: { value: 0 }, uGold: { value: new THREE.Color(PALETTE.gold) }, uBase: { value: new THREE.Color('#1a0f16') } },
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uOpacity; uniform float uGlow; uniform vec3 uGold; uniform vec3 uBase; varying vec2 vP;
      void main() {
        float r = length(vP);
        float ang = atan(vP.y, vP.x) / 6.28318 + 0.5;
        float fine = smoothstep(0.82, 0.92, abs(fract(ang * 96.0) - 0.5) * 2.0) * smoothstep(1.86, 1.9, r);
        float major = smoothstep(0.9, 0.97, abs(fract(ang * 12.0) - 0.5) * 2.0) * smoothstep(1.74, 1.8, r);
        float band = smoothstep(0.012, 0.0, abs(r - 1.73)) + smoothstep(0.012, 0.0, abs(r - 1.97));
        float lines = max(max(fine, major), band);
        vec3 col = mix(uBase, uGold * (0.85 + uGlow * 0.6), lines);
        gl_FragColor = vec4(col, uOpacity * (0.55 + lines * 0.45));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const dial = new THREE.Mesh(new THREE.RingGeometry(1.7, 2.0, 128, 1), dialMat);
  const ringA = new THREE.Mesh(new THREE.TorusGeometry(2.08, 0.035, 8, 128), gold);
  const ringB = new THREE.Group();
  const ringBMesh = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.03, 8, 112), gold);
  const orbA = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), gold);
  orbA.position.x = 1.55;
  const orbB = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 10), lacquer);
  orbB.position.x = -1.55;
  ringB.add(ringBMesh, orbA, orbB);
  const ringC = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.045, 8, 96), lacquer);
  const hub = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 14), gold);
  group.add(dial, ringA, ringB, ringC, hub);
  group.visible = false;
  let spin = 0;
  return {
    group,
    update(dt, vis, glow) {
      group.visible = vis > 0.01;
      if (!group.visible) return;
      spin += dt;
      const s = 0.7 + 0.3 * vis;
      group.scale.setScalar(s);
      gold.opacity = lacquer.opacity = vis;
      gold.emissiveIntensity = 0.05 + glow * 0.35;
      dialMat.uniforms.uOpacity.value = vis;
      dialMat.uniforms.uGlow.value = glow;
      dial.rotation.z = spin * 0.08;
      // the rings sway around a tilt instead of spinning all the way round: a torus seen edge-on
      // collapses into a thin vertical stroke that read as a glitch right behind the finale dais
      ringA.rotation.set(Math.sin(spin * 0.2) * 0.15, Math.sin(spin * 0.12) * 0.85, 0);
      ringB.rotation.set(0.5 + Math.sin(spin * 0.35) * 0.5, 0.6, spin * 0.2);
      ringC.rotation.set(0.9, Math.sin(spin * 0.45) * 0.7, 0);
    },
  };
}

/* ────────────────────────────── ripple rings (3D) ────────────────────────────── */

interface Ring {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  age: number;
  life: number;
}

function buildRingPool(count: number): Ring[] {
  const geo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const rings: Ring[] = [];
  for (let i = 0; i < count; i++) {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uProgress: { value: 0 }, uColor: { value: new THREE.Color(PALETTE.gold) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uProgress; uniform vec3 uColor; varying vec2 vUv;
        void main() {
          float d = length(vUv * 2.0 - 1.0);
          float p = uProgress;
          float r = exp(-pow((d - p) * 14.0, 2.0)) + 0.6 * exp(-pow((d - p * 0.7) * 18.0, 2.0)) + 0.35 * exp(-pow((d - p * 0.45) * 22.0, 2.0));
          float a = r * (1.0 - p) * step(d, 1.0);
          gl_FragColor = vec4(uColor * 1.8, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.renderOrder = 2;
    rings.push({ mesh, mat, age: 0, life: 1.3 });
  }
  return rings;
}

/* ────────────────────────────── drifting petals ────────────────────────────── */

interface PetalSim {
  mesh: THREE.InstancedMesh;
  data: Float32Array; // x y z vx vy vz rotX rotY rotZ spin
  spots: THREE.Vector3[];
}

function buildPetals(spots: THREE.Vector3[], rand: () => number): PetalSim {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.5);
  shape.bezierCurveTo(0.45, -0.3, 0.42, 0.35, 0.08, 0.5);
  shape.lineTo(0, 0.42);
  shape.lineTo(-0.08, 0.5);
  shape.bezierCurveTo(-0.42, 0.35, -0.45, -0.3, 0, -0.5);
  const geo = new THREE.ShapeGeometry(shape, 6);
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', side: THREE.DoubleSide, roughness: 0.6 });
  addAlbedoGlow(mat, 0.3);
  const count = 110;
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  const data = new Float32Array(count * 10);
  for (let i = 0; i < count; i++) respawnPetal(data, i, spots, rand, true);
  return { mesh, data, spots };
}

function respawnPetal(data: Float32Array, i: number, spots: THREE.Vector3[], rand: () => number, scatter = false): void {
  const s = spots[Math.floor(rand() * spots.length)];
  const o = i * 10;
  data[o] = s.x;
  data[o + 1] = s.y - (scatter ? rand() * 5 : 0);
  data[o + 2] = s.z;
  data[o + 3] = 0.15 + rand() * 0.35;
  data[o + 4] = -(0.25 + rand() * 0.3);
  data[o + 5] = (rand() - 0.3) * 0.3;
  data[o + 6] = rand() * 6;
  data[o + 7] = rand() * 6;
  data[o + 8] = rand() * 6;
  data[o + 9] = 1 + rand() * 2.5;
}

/* ────────────────────────────── builder ────────────────────────────── */

export function buildWorld(scene: THREE.Scene, lakeTexW: number, lakeTexH: number): World {
  const rand = mulberry32(8);
  const timeU = { value: 0 };
  const root = new THREE.Group();
  root.name = 'world';
  scene.add(root);

  // lighting: key + hemisphere (+ two small local accents on the island)
  const hemi = new THREE.HemisphereLight('#5f8fb0', '#24121a', 0.9);
  const key = new THREE.DirectionalLight('#ffe2bd', 2.0);
  key.position.set(5, 10, 8);
  const fill = new THREE.DirectionalLight('#7fd8ff', 0.55);
  fill.position.set(-8, 4, -6);
  root.add(hemi, key, fill);

  const sky = buildSky(timeU);
  root.add(sky);
  const lake = buildLake(timeU, lakeTexW, lakeTexH);
  root.add(lake.mesh);

  const island = new THREE.Group();
  island.name = 'island';
  root.add(island);
  island.add(buildIslandBase());
  const details = buildIslandDetails(rand);
  island.add(details.group);

  // shared lantern lathe for eaves (lanterns.ts builds its own detailed version)
  const smallLanternGeo = lathe([[0.15, -0.35], [0.32, -0.25], [0.4, 0], [0.32, 0.25], [0.15, 0.35]], 16);
  const gate = buildGate(smallLanternGeo);
  gate.group.position.set(0, ISLAND_TOP + 0.06, -1.6);
  island.add(gate.group);

  const tree = buildTree(rand, timeU);
  island.add(tree.group);
  const astrolabe = buildAstrolabe();
  island.add(astrolabe.group);
  const petals = buildPetals(tree.flowerSpots, rand);
  island.add(petals.mesh);

  const waterfall = buildWaterfall(timeU);
  island.add(waterfall.group);

  const rings = buildRingPool(8);
  rings.forEach((r) => root.add(r.mesh));

  // reveal droplet
  const glowTex = makeGlowTexture();
  const drop = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(PALETTE.celestial).multiplyScalar(2.2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  drop.scale.setScalar(1.6);
  drop.visible = false;
  root.add(drop);
  const dropCore = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color('#ffffff').multiplyScalar(3), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  dropCore.scale.setScalar(0.5);
  drop.add(dropCore);

  let rippleIndex = 0;
  let riseOffset = 0;
  let evolution = -1;
  let gateBase = 0;
  let gateFlare = 0;
  let gatePulse = 0;
  let astroGlow = 0;
  let reflectionScale = 0.5;
  const treeShake = { x: 0, z: 0, vx: 0, vz: 0 };
  const smooth01 = (e0: number, e1: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  function applyBlossoms(e: number): void {
    const bud = 0.6 + 0.4 * smooth01(0, 2, e) + 0.08 * smooth01(4, 8, e);
    for (let i = 0; i < tree.basePos.length; i++) {
      const open = tree.bloomAt[i] === 0 ? 1 : smooth01(tree.bloomAt[i], tree.bloomAt[i] + 0.5, e);
      const k = Math.max(1e-4, tree.baseScale[i] * bud * open);
      tmpS.setScalar(k);
      tree.flowers.setMatrixAt(i, tmpM.compose(tree.basePos[i], tree.baseQuat[i], tmpS));
    }
    tree.flowers.instanceMatrix.needsUpdate = true;
  }

  function updateGateGlow(time: number): void {
    const pulse = gatePulse * (0.5 + 0.5 * Math.sin(time * 4));
    const extra = Math.max(gateFlare, pulse);
    gate.lanternMat.emissiveIntensity = Math.min(0.55, gateBase * 0.32 + extra * 0.23);
    gate.latticeMat.emissiveIntensity = Math.min(0.55, gateBase * 0.28 + extra * 0.24);
    gate.light.intensity = gateBase * 1.4 + extra * 1.1;
  }
  const ripples = lake.uniforms.uRipples.value as THREE.Vector4[];
  const flowerColor = new THREE.Color();
  const petalColor = new THREE.Color();

  function setTheme(theme: Theme): void {
    const a = new THREE.Color(theme === 'mai' ? PALETTE.maiA : PALETTE.daoA);
    const b = new THREE.Color(theme === 'mai' ? PALETTE.maiB : PALETTE.daoB);
    const r = mulberry32(99);
    for (let i = 0; i < tree.flowers.count; i++) {
      flowerColor.copy(a).lerp(b, r());
      if (r() < 0.15) flowerColor.lerp(new THREE.Color('#ffffff'), 0.35);
      tree.flowers.setColorAt(i, flowerColor);
    }
    if (tree.flowers.instanceColor) tree.flowers.instanceColor.needsUpdate = true;
    for (let i = 0; i < petals.mesh.count; i++) {
      petalColor.copy(a).lerp(b, r());
      petals.mesh.setColorAt(i, petalColor);
    }
    if (petals.mesh.instanceColor) petals.mesh.instanceColor.needsUpdate = true;
  }

  function spawnRipple(x: number, z: number, strength = 1): void {
    ripples[rippleIndex].set(x, z, timeU.value, strength);
    rippleIndex = (rippleIndex + 1) % MAX_RIPPLES;
  }

  function spawnRing(pos: THREE.Vector3, scale = 1.4, color: THREE.ColorRepresentation = PALETTE.gold): void {
    let ring = rings.find((r) => !r.mesh.visible);
    if (!ring) ring = rings.reduce((a, b) => (a.age > b.age ? a : b));
    ring.mesh.visible = true;
    ring.mesh.position.copy(pos);
    ring.mesh.scale.setScalar(scale);
    ring.age = 0;
    (ring.mat.uniforms.uColor.value as THREE.Color).set(color);
  }

  function update(dt: number, time: number): void {
    timeU.value = time;
    island.position.y = riseOffset + Math.sin(time * 0.6) * 0.06;
    island.rotation.y = Math.sin(time * 0.15) * 0.03;

    // orbiting shards
    const od = details.orbitData;
    for (let i = 0; i < details.orbit.count; i++) {
      const a = od[i * 4] + time * 0.12 * (i % 2 === 0 ? 1 : -0.8);
      const r = od[i * 4 + 1];
      tmpP.set(Math.cos(a) * r, od[i * 4 + 2] + Math.sin(time * 0.8 + i) * 0.12, Math.sin(a) * r);
      tmpQ.setFromEuler(tmpE.set(time * 0.3 + i, time * 0.2 + i * 2, 0));
      const s = od[i * 4 + 3];
      tmpS.set(s, s * 0.8, s);
      details.orbit.setMatrixAt(i, tmpM.compose(tmpP, tmpQ, tmpS));
    }
    details.orbit.instanceMatrix.needsUpdate = true;

    // eave lanterns sway
    gate.eaveLanterns.forEach((l, i) => {
      l.rotation.z = Math.sin(time * 1.6 + i * 1.3) * 0.12;
      l.rotation.x = Math.cos(time * 1.2 + i) * 0.08;
    });

    // drifting petals
    const d = petals.data;
    for (let i = 0; i < petals.mesh.count; i++) {
      const o = i * 10;
      const wind = Math.sin(time * 0.7 + i) * 0.25;
      d[o] += (d[o + 3] + wind) * dt;
      d[o + 1] += (d[o + 4] + Math.sin(time * 2 + i * 0.7) * 0.12) * dt;
      d[o + 2] += d[o + 5] * dt;
      d[o + 6] += d[o + 9] * dt;
      d[o + 7] += d[o + 9] * 0.7 * dt;
      const x = d[o];
      const y = d[o + 1];
      const z = d[o + 2];
      const onIsland = Math.hypot(x, z) < ISLAND_RADIUS - 0.1 && y < ISLAND_TOP + 0.1;
      if (onIsland || y < LAKE_Y - riseOffset + 0.05 || x > 12) {
        respawnPetal(d, i, petals.spots, rand);
        continue;
      }
      tmpP.set(x, y, z);
      tmpQ.setFromEuler(tmpE.set(d[o + 6], d[o + 7], d[o + 8]));
      tmpS.setScalar(0.06);
      petals.mesh.setMatrixAt(i, tmpM.compose(tmpP, tmpQ, tmpS));
    }
    petals.mesh.instanceMatrix.needsUpdate = true;

    // ripple rings
    for (const r of rings) {
      if (!r.mesh.visible) continue;
      r.age += dt;
      const p = r.age / r.life;
      if (p >= 1) {
        r.mesh.visible = false;
        continue;
      }
      r.mat.uniforms.uProgress.value = 1 - Math.pow(1 - p, 2);
    }

    // drop pulse
    if (drop.visible) drop.scale.setScalar(1.4 + Math.sin(time * 20) * 0.15);

    // tree elastic shake (spring-damper around the trunk base)
    treeShake.vx += (-60 * treeShake.x - 5 * treeShake.vx) * dt;
    treeShake.vz += (-60 * treeShake.z - 5 * treeShake.vz) * dt;
    treeShake.x += treeShake.vx * dt;
    treeShake.z += treeShake.vz * dt;
    tree.group.rotation.set(treeShake.x, 0, treeShake.z);

    gateFlare = Math.max(0, gateFlare - dt * 0.8);
    updateGateGlow(time);
    astrolabe.update(dt, smooth01(2.4, 3.4, Math.max(evolution, 0)), astroGlow);
  }

  setTheme('mai');
  applyBlossoms(0);
  evolution = 0;

  return {
    root,
    island,
    waterfallCurve: waterfall.curve,
    update,
    setRiseOffset(offsetY: number) {
      riseOffset = offsetY;
    },
    setWaterfallReveal(p: number) {
      waterfall.reveal.value = p * 1.08;
      waterfall.light.intensity = 2.0 * p;
    },
    setWaterfallTopFade(p: number) {
      waterfall.topFade.value = p;
    },
    setGateGlow(p: number) {
      gateBase = p;
      updateGateGlow(timeU.value);
    },
    env: {
      sky: sky.material.uniforms,
      lake: lake.uniforms,
      hemi,
      key,
      fill,
    },
    treeGroup: tree.group,
    gateGroup: gate.group,
    setEvolution(e: number) {
      if (Math.abs(e - evolution) < 0.002) return;
      evolution = e;
      applyBlossoms(e);
      waterfall.widen.value = smooth01(6.3, 7.0, e);
    },
    setGatePulse(p: number) {
      gatePulse = p;
    },
    setAstrolabeGlow(p: number) {
      astroGlow = p;
    },
    flareGate() {
      gateFlare = 1;
    },
    shakeTree(strength: number) {
      treeShake.vx += (Math.random() - 0.5) * strength * 2;
      treeShake.vz += (Math.random() < 0.5 ? -1 : 1) * strength * 1.6;
    },
    setReflectionScale(sc: number) {
      reflectionScale = sc;
    },
    hideLayerFromReflection(layer: number) {
      // Reflector clones the viewing camera once (layers included); strip the layer from every clone it hands out.
      const r = lake.mesh as unknown as { getReflectionCamera(c: THREE.Camera): THREE.Camera };
      const original = r.getReflectionCamera.bind(r);
      r.getReflectionCamera = (c: THREE.Camera) => {
        const rc = original(c);
        rc.layers.disable(layer);
        return rc;
      };
    },
    setTheme,
    spawnRipple,
    spawnRing,
    setDrop(visible: boolean, y = 0) {
      drop.visible = visible;
      drop.position.set(0, y, 0.6);
    },
    islandTopY() {
      return ISLAND_TOP + island.position.y;
    },
    resize(width: number, height: number, pixelRatio: number) {
      const w = Math.max(256, Math.floor(width * pixelRatio * reflectionScale));
      const h = Math.max(256, Math.floor(height * pixelRatio * reflectionScale));
      lake.mesh.getRenderTarget().setSize(w, h);
    },
    dispose() {
      lake.mesh.dispose();
      smallLanternGeo.dispose();
      glowTex.dispose();
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
        const mats = Array.isArray(mat) ? mat : mat ? [mat] : [];
        for (const m of mats) {
          for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
          m.dispose();
        }
      });
      scene.remove(root);
    },
  };
}

