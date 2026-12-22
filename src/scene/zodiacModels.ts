import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE } from '../core/config';
import type { CompanionId } from '../data/zodiacs';
import { lathe, taperedTube } from './geom';

/**
 * Linh Vật Gốm: eleven chibi Bát Tràng porcelain companions, sculpted procedurally.
 *
 * Every companion is ONE merged, indexed geometry drawn with ONE material (a single draw call): the
 * glaze colour, metalness / roughness / glow and the cobalt porcelain pattern weight live in vertex
 * attributes, and the limbs move in the vertex shader. Each vertex carries a rig code + pivot:
 *   LEG_A / LEG_B swing around X in opposite phase (diagonal trot), TAIL wags around Y, HEAD nods,
 *   EAR flicks, ARM lifts, SERPENT (Thìn) undulates in x + y and SLITHER (Tỵ) only sideways, both
 *   weighted per vertex (pivot.x holds the weight).
 * Models face +z with their feet at y = 0 (Thìn and its pearl float around the origin).
 */

export const RIG = { STATIC: 0, LEG_A: 1, LEG_B: 2, TAIL: 3, HEAD: 4, EAR: 5, SERPENT: 6, SLITHER: 7, ARM: 8 } as const;
type RigCode = (typeof RIG)[keyof typeof RIG];

export type ModelKind = 'quad' | 'small' | 'flyer';

export interface ZodiacModel {
  geometry: THREE.BufferGeometry;
  kind: ModelKind;
  /** World-scale multiplier so every companion has a similar presence next to Dê Ngọc. */
  size: number;
  /** Height of the model's visual centre above its feet (model units). */
  centerY: number;
  /** Pick / proximity radius (model units). */
  pickR: number;
}

interface Surface {
  metal?: number;
  rough?: number;
  emit?: number;
  /** Cobalt porcelain pattern weight (0 = plain glaze). */
  pattern?: number;
}

type ColorFn = (p: THREE.Vector3, n: THREE.Vector3) => THREE.ColorRepresentation;
type ColorSpec = THREE.ColorRepresentation | ColorFn;

interface Rig {
  code?: RigCode;
  pivot?: THREE.Vector3;
  /** Per-vertex weight for SERPENT / SLITHER (stored in pivot.x). */
  weight?: (p: THREE.Vector3) => number;
}

/* ── palette & surfaces ── */

const IVORY = '#f3ecdc';
const COBALT = PALETTE.cobalt;
const GOLD = PALETTE.gold;
const INK = '#15121b';
const GLAZE: Surface = { rough: 0.3, pattern: 1 };
const SOFT: Surface = { rough: 0.32, pattern: 0.35 };
const PLAIN: Surface = { rough: 0.34 };
const GOLDEN: Surface = { metal: 1, rough: 0.24, emit: 0.14 };
const LACQUER: Surface = { rough: 0.36, emit: 0.12 };
const EYE: Surface = { rough: 0.08 };
const GLINT: Surface = { emit: 2.4 };
const FLAME: Surface = { rough: 0.5, emit: 0.75 };
const GEM: Surface = { rough: 0.15, emit: 1.1 };

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = new THREE.Vector3(0, 1, 0);
const tmpP = new THREE.Vector3();
const tmpN = new THREE.Vector3();
const tmpC = new THREE.Color();
const tmpQ = new THREE.Quaternion();

/** Collects parts, bakes colour / surface / rig attributes and merges them into one geometry. */
class Sculpt {
  private parts: THREE.BufferGeometry[] = [];

  add(geo: THREE.BufferGeometry, color: ColorSpec, surf: Surface = PLAIN, rig: Rig = {}): this {
    const g = geo;
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const nor = g.attributes.normal as THREE.BufferAttribute;
    const n = pos.count;
    const col = new Float32Array(n * 3);
    const mat = new Float32Array(n * 4);
    const rg = new Float32Array(n * 4);
    const code = rig.code ?? RIG.STATIC;
    const pv = rig.pivot ?? v3(0, 0, 0);
    const fixed = typeof color === 'function' ? null : tmpC.set(color).clone();
    for (let i = 0; i < n; i++) {
      tmpP.fromBufferAttribute(pos, i);
      tmpN.fromBufferAttribute(nor, i);
      const c = fixed ?? tmpC.set((color as ColorFn)(tmpP, tmpN));
      col.set([c.r, c.g, c.b], i * 3);
      mat.set([surf.metal ?? 0, surf.rough ?? 0.32, surf.emit ?? 0, surf.pattern ?? 0], i * 4);
      if (rig.weight) rg.set([rig.weight(tmpP), 0, 0, code], i * 4);
      else rg.set([pv.x, pv.y, pv.z, code], i * 4);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aMat', new THREE.BufferAttribute(mat, 4));
    g.setAttribute('aRig', new THREE.BufferAttribute(rg, 4));
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    this.parts.push(g);
    return this;
  }

  /** Ellipsoid centred at c with radii r, optional Euler rotation (applied before translation). */
  ell(c: THREE.Vector3, r: THREE.Vector3, color: ColorSpec, surf?: Surface, rig?: Rig, rot?: THREE.Euler, seg: [number, number] = [20, 14]): this {
    const g = new THREE.SphereGeometry(1, seg[0], seg[1]).scale(r.x, r.y, r.z);
    if (rot) g.applyQuaternion(tmpQ.setFromEuler(rot));
    return this.add(g.translate(c.x, c.y, c.z), color, surf, rig);
  }

  /** Capsule (limb) from a to b. */
  cap(a: THREE.Vector3, b: THREE.Vector3, r: number, color: ColorSpec, surf?: Surface, rig?: Rig): this {
    const d = tmpP.copy(b).sub(a);
    const len = Math.max(d.length(), 1e-4);
    const g = new THREE.CapsuleGeometry(r, len, 4, 10);
    g.applyQuaternion(tmpQ.setFromUnitVectors(UP, d.normalize()));
    const m = a.clone().add(b).multiplyScalar(0.5);
    return this.add(g.translate(m.x, m.y, m.z), color, surf, rig);
  }

  /** Cone from its base centre to its tip. */
  cone(base: THREE.Vector3, tip: THREE.Vector3, r: number, color: ColorSpec, surf?: Surface, rig?: Rig, radial = 10): this {
    const d = tmpP.copy(tip).sub(base);
    const len = Math.max(d.length(), 1e-4);
    const g = new THREE.ConeGeometry(r, len, radial).translate(0, len / 2, 0);
    g.applyQuaternion(tmpQ.setFromUnitVectors(UP, d.normalize()));
    return this.add(g.translate(base.x, base.y, base.z), color, surf, rig);
  }

  /** Cylinder centred at c, axis along `axis`. */
  cyl(c: THREE.Vector3, rTop: number, rBot: number, h: number, axis: THREE.Vector3, color: ColorSpec, surf?: Surface, rig?: Rig, radial = 18): this {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, radial);
    g.applyQuaternion(tmpQ.setFromUnitVectors(UP, axis.clone().normalize()));
    return this.add(g.translate(c.x, c.y, c.z), color, surf, rig);
  }

  /** Tapered tube through points. */
  tube(pts: THREE.Vector3[], r0: number, r1: number, color: ColorSpec, surf?: Surface, rig?: Rig, seg = 24, power = 1): this {
    return this.add(taperedTube(new THREE.CatmullRomCurve3(pts), seg, 9, r0, r1, { power }), color, surf, rig);
  }

  torus(c: THREE.Vector3, R: number, r: number, axis: THREE.Vector3, color: ColorSpec, surf?: Surface, rig?: Rig): this {
    const g = new THREE.TorusGeometry(R, r, 8, 28);
    g.applyQuaternion(tmpQ.setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis.clone().normalize()));
    return this.add(g.translate(c.x, c.y, c.z), color, surf, rig);
  }

  lathe(profile: Array<[number, number]>, y: number, color: ColorSpec, surf?: Surface, rig?: Rig, scale?: THREE.Vector3): this {
    const g = lathe(profile, 28);
    if (scale) g.scale(scale.x, scale.y, scale.z);
    return this.add(g.translate(0, y, 0), color, surf, rig);
  }

  /** Two glossy chibi eyes with a white glint, mirrored on x. */
  eyes(x: number, y: number, z: number, r: number, rig?: Rig, out = 0.35): this {
    for (const s of [-1, 1]) {
      this.ell(v3(s * x, y, z), v3(r * 0.85, r, r * 0.7), INK, EYE, rig, new THREE.Euler(0, s * out, 0), [14, 10]);
      this.ell(v3(s * x + s * r * 0.15, y + r * 0.35, z + r * 0.55), v3(r * 0.3, r * 0.3, r * 0.25), '#ffffff', GLINT, rig, undefined, [8, 6]);
    }
    return this;
  }

  build(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts, false);
    this.parts.forEach((p) => p.dispose());
    this.parts = [];
    if (!g) throw new Error('zodiac model merge failed');
    g.computeBoundingSphere();
    return g;
  }
}

/* ── shared builders ── */

interface QuadSpec {
  bodyY: number;
  body: THREE.Vector3;
  legX: number;
  legZ: number;
  legR: number;
  hipY: number;
  color: ColorSpec;
  surf?: Surface;
  hoof: ColorSpec;
  hoofSurf?: Surface;
  paw?: boolean;
}

/** Barrel body + four legs in a diagonal trot rig (front-left with back-right). */
function quadBase(s: Sculpt, q: QuadSpec): void {
  s.ell(v3(0, q.bodyY, 0), q.body, q.color, q.surf ?? GLAZE);
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
    const code = sx * sz > 0 ? RIG.LEG_A : RIG.LEG_B;
    const hip = v3(sx * q.legX, q.hipY, sz * q.legZ);
    const rig: Rig = { code, pivot: hip };
    s.cap(hip, v3(sx * q.legX, 0.1, sz * q.legZ), q.legR, q.color, q.surf ?? GLAZE, rig);
    if (q.paw) s.ell(v3(sx * q.legX, 0.055, sz * q.legZ + 0.02), v3(q.legR * 1.25, q.legR * 0.85, q.legR * 1.45), q.hoof, q.hoofSurf ?? PLAIN, rig);
    else s.cyl(v3(sx * q.legX, 0.05, sz * q.legZ), q.legR * 1.05, q.legR * 1.2, 0.1, UP, q.hoof, q.hoofSurf ?? GOLDEN, rig);
  }
}

/** Festive saddle cloth: lacquer red blanket with a gold hem. */
function saddle(s: Sculpt, y: number, rx: number, rz: number, color: string, z = -0.02): void {
  s.ell(v3(0, y - 0.016, z), v3(rx * 1.05, 0.022, rz * 1.07), GOLD, GOLDEN);
  s.ell(v3(0, y, z), v3(rx, 0.03, rz), color, LACQUER);
}

function stripes(base: string, dark: string, belly: string, bellyY: number): ColorFn {
  return (p, n) => {
    if (n.y < -0.55 && p.y > 0.22 && p.y < bellyY) return belly;
    const v = Math.sin(p.z * 22 + Math.sin(p.y * 9 + p.x * 5) * 1.3);
    return v > 0.42 ? dark : base;
  };
}

/* ── the eleven ── */

function buildNgo(accent: string): ZodiacModel {
  const s = new Sculpt();
  quadBase(s, { bodyY: 0.52, body: v3(0.21, 0.21, 0.34), legX: 0.12, legZ: 0.2, legR: 0.068, hipY: 0.48, color: IVORY, hoof: GOLD });
  saddle(s, 0.715, 0.2, 0.15, accent);
  const head: Rig = { code: RIG.HEAD, pivot: v3(0, 0.64, 0.25) };
  // arching neck + a big chibi head
  s.tube([v3(0, 0.58, 0.2), v3(0, 0.76, 0.32), v3(0, 0.92, 0.4), v3(0, 1.0, 0.44)], 0.13, 0.095, IVORY, GLAZE, head);
  s.ell(v3(0, 1.02, 0.56), v3(0.125, 0.135, 0.22), IVORY, GLAZE, head, new THREE.Euler(0.5, 0, 0));
  s.ell(v3(0, 0.92, 0.71), v3(0.1, 0.09, 0.095), '#d8cdb8', PLAIN, head);
  for (const sx of [-1, 1]) {
    s.ell(v3(sx * 0.042, 0.915, 0.8), v3(0.018, 0.022, 0.012), INK, EYE, head);
    s.cone(v3(sx * 0.065, 1.12, 0.48), v3(sx * 0.09, 1.27, 0.45), 0.04, IVORY, GLAZE, head);
  }
  s.eyes(0.1, 1.06, 0.6, 0.042, head);
  // flame mane along the neck + forelock, deep vermilion → gold
  const flame = (y0: number, len: number): ColorFn => (p) => tmpC.set('#e8320f').lerp(new THREE.Color('#ffb020'), THREE.MathUtils.clamp((p.y - y0) / len, 0, 1));
  for (let i = 0; i < 8; i++) {
    const t = i / 7;
    const base = v3(0, 0.7 + t * 0.36, 0.22 + t * 0.22);
    const len = 0.24 - Math.abs(t - 0.45) * 0.14;
    const tip = base.clone().add(v3(0, len * 0.8, -len * 0.7));
    s.cone(base, tip, 0.06, flame(base.y, len * 0.8), FLAME, head, 8);
  }
  s.cone(v3(0, 1.13, 0.52), v3(0, 1.25, 0.62), 0.055, flame(1.13, 0.12), FLAME, head, 8);
  // long flowing flame tail
  s.tube([v3(0, 0.6, -0.31), v3(0, 0.6, -0.48), v3(0, 0.46, -0.62), v3(0, 0.28, -0.64), v3(0, 0.17, -0.58)], 0.08, 0.022, (p) => tmpC.set('#ffb020').lerp(new THREE.Color('#e8320f'), THREE.MathUtils.clamp((0.62 - p.y) / 0.45, 0, 1)), FLAME, { code: RIG.TAIL, pivot: v3(0, 0.6, -0.31) });
  return { geometry: s.build(), kind: 'quad', size: 1.08, centerY: 0.62, pickR: 0.6 };
}

function buildSuu(accent: string): ZodiacModel {
  const s = new Sculpt();
  quadBase(s, { bodyY: 0.5, body: v3(0.28, 0.24, 0.36), legX: 0.16, legZ: 0.2, legR: 0.085, hipY: 0.45, color: IVORY, hoof: COBALT, hoofSurf: PLAIN });
  saddle(s, 0.72, 0.28, 0.2, accent);
  const head: Rig = { code: RIG.HEAD, pivot: v3(0, 0.55, 0.3) };
  s.ell(v3(0, 0.57, 0.42), v3(0.18, 0.16, 0.17), IVORY, GLAZE, head);
  s.ell(v3(0, 0.48, 0.56), v3(0.135, 0.1, 0.085), '#5b7fb5', PLAIN, head);
  for (const sx of [-1, 1]) s.ell(v3(sx * 0.05, 0.49, 0.635), v3(0.02, 0.025, 0.012), INK, EYE, head);
  s.torus(v3(0, 0.42, 0.63), 0.045, 0.012, v3(0, 0, 1), GOLD, GOLDEN, head);
  s.eyes(0.11, 0.62, 0.53, 0.036, head, 0.5);
  // big crescent horns (the silhouette) + flat ears
  for (const sx of [-1, 1]) {
    s.tube([v3(sx * 0.12, 0.67, 0.42), v3(sx * 0.27, 0.71, 0.4), v3(sx * 0.37, 0.8, 0.33), v3(sx * 0.36, 0.92, 0.25), v3(sx * 0.29, 0.98, 0.2)], 0.058, 0.014, GOLD, GOLDEN, head);
    s.ell(v3(sx * 0.21, 0.6, 0.36), v3(0.075, 0.03, 0.045), IVORY, SOFT, { code: RIG.EAR, pivot: v3(sx * 0.16, 0.6, 0.36) }, new THREE.Euler(0, 0, sx * -0.3));
  }
  s.tube([v3(0, 0.6, -0.34), v3(0, 0.5, -0.42), v3(0, 0.3, -0.44)], 0.03, 0.02, IVORY, PLAIN, { code: RIG.TAIL, pivot: v3(0, 0.6, -0.34) });
  s.ell(v3(0, 0.27, -0.44), v3(0.04, 0.06, 0.04), COBALT, PLAIN, { code: RIG.TAIL, pivot: v3(0, 0.6, -0.34) });
  return { geometry: s.build(), kind: 'quad', size: 1.15, centerY: 0.55, pickR: 0.6 };
}

function buildDan(): ZodiacModel {
  const s = new Sculpt();
  const fur = stripes('#f0951f', '#241c2a', IVORY, 0.46);
  quadBase(s, { bodyY: 0.48, body: v3(0.19, 0.18, 0.33), legX: 0.11, legZ: 0.2, legR: 0.068, hipY: 0.44, color: fur, surf: SOFT, hoof: IVORY, paw: true });
  const head: Rig = { code: RIG.HEAD, pivot: v3(0, 0.55, 0.26) };
  const face = (p: THREE.Vector3): THREE.ColorRepresentation => (p.z > 0.47 && p.y < 0.64 ? IVORY : Math.sin(p.y * 40) > 0.75 && p.z < 0.42 ? '#2a2230' : '#f2a33a');
  s.ell(v3(0, 0.63, 0.36), v3(0.17, 0.155, 0.15), face, SOFT, head);
  s.ell(v3(0, 0.57, 0.49), v3(0.09, 0.065, 0.065), IVORY, PLAIN, head);
  s.ell(v3(0, 0.6, 0.555), v3(0.03, 0.022, 0.02), '#e86a7a', PLAIN, head);
  s.eyes(0.075, 0.67, 0.47, 0.034, head);
  // forehead stripes
  for (const [x, y] of [[0, 0.77], [-0.05, 0.74], [0.05, 0.74]] as const) s.ell(v3(x, y, 0.47), v3(0.016, 0.04, 0.012), '#2a2230', PLAIN, head);
  for (const sx of [-1, 1]) {
    const ear: Rig = { code: RIG.EAR, pivot: v3(sx * 0.1, 0.74, 0.32) };
    s.ell(v3(sx * 0.12, 0.77, 0.32), v3(0.055, 0.055, 0.025), '#f2a33a', SOFT, ear);
    s.ell(v3(sx * 0.12, 0.765, 0.337), v3(0.033, 0.033, 0.012), '#f4a2b0', PLAIN, ear);
    for (const dy of [-0.012, 0.012]) s.cyl(v3(sx * 0.15, 0.58 + dy, 0.5), 0.004, 0.004, 0.14, v3(1, dy * 4, 0), IVORY, PLAIN, head, 4);
  }
  s.tube([v3(0, 0.55, -0.3), v3(0, 0.5, -0.48), v3(0, 0.6, -0.62), v3(0, 0.78, -0.62), v3(0, 0.86, -0.54)], 0.05, 0.032, (p) => (p.y > 0.8 ? '#2a2230' : Math.sin(p.z * 30 + p.y * 30) > 0.5 ? '#2a2230' : '#f2a33a'), SOFT, { code: RIG.TAIL, pivot: v3(0, 0.55, -0.3) });
  return { geometry: s.build(), kind: 'quad', size: 1.25, centerY: 0.5, pickR: 0.55 };
}

function buildTuat(accent: string): ZodiacModel {
  const s = new Sculpt();
  quadBase(s, { bodyY: 0.46, body: v3(0.17, 0.17, 0.27), legX: 0.1, legZ: 0.16, legR: 0.06, hipY: 0.42, color: IVORY, hoof: IVORY, paw: true });
  const head: Rig = { code: RIG.HEAD, pivot: v3(0, 0.55, 0.2) };
  s.ell(v3(0, 0.67, 0.3), v3(0.15, 0.14, 0.145), IVORY, GLAZE, head);
  s.ell(v3(0, 0.61, 0.44), v3(0.075, 0.065, 0.09), IVORY, PLAIN, head);
  s.ell(v3(0, 0.635, 0.53), v3(0.032, 0.026, 0.022), INK, EYE, head);
  s.eyes(0.07, 0.71, 0.42, 0.033, head);
  for (const sx of [-1, 1]) {
    s.ell(v3(sx * 0.15, 0.64, 0.28), v3(0.045, 0.115, 0.07), COBALT, SOFT, { code: RIG.EAR, pivot: v3(sx * 0.13, 0.75, 0.28) }, new THREE.Euler(0, 0, sx * 0.3));
  }
  // red collar + gold bell
  s.torus(v3(0, 0.56, 0.21), 0.115, 0.022, v3(0, 0.55, 1), accent, LACQUER, head);
  s.ell(v3(0, 0.49, 0.3), v3(0.04, 0.04, 0.04), GOLD, GOLDEN, head);
  // curly tail
  s.tube([v3(0, 0.55, -0.24), v3(0, 0.72, -0.32), v3(0, 0.83, -0.24), v3(0, 0.78, -0.15), v3(0, 0.7, -0.19)], 0.048, 0.03, IVORY, GLAZE, { code: RIG.TAIL, pivot: v3(0, 0.55, -0.24) });
  return { geometry: s.build(), kind: 'quad', size: 1.2, centerY: 0.5, pickR: 0.5 };
}

function buildHoi(): ZodiacModel {
  const s = new Sculpt();
  const pink = '#f6d4d0';
  quadBase(s, { bodyY: 0.42, body: v3(0.27, 0.25, 0.3), legX: 0.14, legZ: 0.15, legR: 0.07, hipY: 0.3, color: pink, hoof: '#c77d86', hoofSurf: PLAIN });
  const head: Rig = { code: RIG.HEAD, pivot: v3(0, 0.45, 0.2) };
  s.ell(v3(0, 0.48, 0.28), v3(0.2, 0.18, 0.15), pink, GLAZE, head);
  s.cyl(v3(0, 0.44, 0.44), 0.085, 0.09, 0.07, v3(0, 0, 1), '#ff9eb0', PLAIN, head);
  for (const sx of [-1, 1]) s.ell(v3(sx * 0.03, 0.445, 0.477), v3(0.016, 0.024, 0.01), '#8a3a48', PLAIN, head);
  s.eyes(0.09, 0.54, 0.39, 0.03, head);
  for (const sx of [-1, 1]) s.cone(v3(sx * 0.12, 0.6, 0.26), v3(sx * 0.17, 0.71, 0.36), 0.06, '#ff9eb0', PLAIN, { code: RIG.EAR, pivot: v3(sx * 0.12, 0.6, 0.26) }, 8);
  // "heo đất": gold coin slot on the back + a gold coin waiting to drop in
  s.cyl(v3(0, 0.665, -0.02), 0.07, 0.07, 0.012, UP, GOLD, GOLDEN);
  s.cyl(v3(0, 0.76, -0.02), 0.06, 0.06, 0.014, v3(0, 0, 1), GOLD, GOLDEN);
  // corkscrew tail
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 10; i++) {
    const a = i * 0.9;
    pts.push(v3(Math.cos(a) * 0.04 * (1 - i / 14), 0.48 + Math.sin(a) * 0.04, -0.3 - i * 0.012));
  }
  s.tube(pts, 0.018, 0.012, '#ff9eb0', PLAIN, { code: RIG.TAIL, pivot: v3(0, 0.48, -0.3) }, 30);
  return { geometry: s.build(), kind: 'quad', size: 1.3, centerY: 0.42, pickR: 0.55 };
}

function buildTy(): ZodiacModel {
  const s = new Sculpt();
  const fur = '#dfe2ea';
  s.lathe([[0, 0], [0.15, 0.02], [0.19, 0.12], [0.18, 0.25], [0.13, 0.36], [0.05, 0.42], [0, 0.43]], 0.03, fur, GLAZE);
  for (const sx of [-1, 1]) s.ell(v3(sx * 0.08, 0.03, 0.1), v3(0.05, 0.03, 0.07), '#f4a2b0', PLAIN, { code: sx > 0 ? RIG.LEG_A : RIG.LEG_B, pivot: v3(sx * 0.08, 0.1, 0.04) });
  const head: Rig = { code: RIG.HEAD, pivot: v3(0, 0.42, 0) };
  s.ell(v3(0, 0.55, 0.02), v3(0.145, 0.135, 0.14), fur, GLAZE, head);
  s.cone(v3(0, 0.52, 0.12), v3(0, 0.49, 0.26), 0.075, fur, SOFT, head);
  s.ell(v3(0, 0.49, 0.26), v3(0.022, 0.02, 0.02), '#f07a92', PLAIN, head);
  s.eyes(0.065, 0.58, 0.12, 0.03, head);
  for (const sx of [-1, 1]) {
    const ear: Rig = { code: RIG.EAR, pivot: v3(sx * 0.09, 0.63, 0) };
    s.ell(v3(sx * 0.14, 0.7, -0.01), v3(0.1, 0.1, 0.025), fur, SOFT, ear);
    s.ell(v3(sx * 0.14, 0.7, 0.012), v3(0.068, 0.068, 0.015), '#f4a2b0', PLAIN, ear);
    s.cap(v3(sx * 0.13, 0.36, 0.05), v3(sx * 0.07, 0.3, 0.17), 0.03, fur, PLAIN, { code: RIG.ARM, pivot: v3(sx * 0.13, 0.36, 0.05) });
  }
  // the gold coin it hugs (square hole)
  s.cyl(v3(0, 0.29, 0.2), 0.105, 0.105, 0.026, v3(0, 0, 1), GOLD, GOLDEN, { code: RIG.ARM, pivot: v3(0, 0.36, 0.05) });
  s.add(new THREE.BoxGeometry(0.04, 0.04, 0.03).translate(0, 0.29, 0.21), '#7a4a12', PLAIN, { code: RIG.ARM, pivot: v3(0, 0.36, 0.05) });
  s.tube([v3(0, 0.07, -0.15), v3(0.16, 0.04, -0.3), v3(0.06, 0.03, -0.46), v3(-0.12, 0.07, -0.44), v3(-0.16, 0.14, -0.34)], 0.024, 0.008, '#f4a2b0', PLAIN, { code: RIG.TAIL, pivot: v3(0, 0.07, -0.15) });
  return { geometry: s.build(), kind: 'small', size: 1.3, centerY: 0.42, pickR: 0.45 };
}

function buildMao(accent: string): ZodiacModel {
  const s = new Sculpt();
  s.lathe([[0, 0], [0.16, 0.02], [0.2, 0.12], [0.18, 0.26], [0.12, 0.4], [0.05, 0.46], [0, 0.47]], 0, IVORY, GLAZE);
  for (const sx of [-1, 1]) {
    s.ell(v3(sx * 0.11, 0.12, -0.03), v3(0.1, 0.1, 0.14), IVORY, GLAZE);
    s.ell(v3(sx * 0.065, 0.035, 0.14), v3(0.045, 0.035, 0.06), IVORY, PLAIN, { code: sx > 0 ? RIG.LEG_A : RIG.LEG_B, pivot: v3(sx * 0.065, 0.2, 0.1) });
  }
  const head: Rig = { code: RIG.HEAD, pivot: v3(0, 0.46, 0.02) };
  s.ell(v3(0, 0.6, 0.04), v3(0.16, 0.14, 0.14), IVORY, GLAZE, head);
  s.ell(v3(0, 0.555, 0.16), v3(0.06, 0.04, 0.035), '#ffffff', PLAIN, head);
  s.ell(v3(0, 0.58, 0.18), v3(0.018, 0.014, 0.012), '#f07a92', PLAIN, head);
  s.eyes(0.068, 0.62, 0.14, 0.033, head);
  for (const sx of [-1, 1]) {
    const ear: Rig = { code: RIG.EAR, pivot: v3(sx * 0.09, 0.7, 0.02) };
    s.cone(v3(sx * 0.09, 0.69, 0.02), v3(sx * 0.13, 0.9, 0), 0.058, IVORY, GLAZE, ear, 4);
    s.cone(v3(sx * 0.09, 0.7, 0.032), v3(sx * 0.122, 0.85, 0.016), 0.032, '#ff9ebb', PLAIN, ear, 4);
    for (const dy of [-0.012, 0.012]) s.cyl(v3(sx * 0.13, 0.56 + dy, 0.15), 0.003, 0.003, 0.13, v3(1, dy * 5, 0), COBALT, PLAIN, head, 4);
  }
  // pink ribbon collar + ruby gem
  s.torus(v3(0, 0.45, 0.05), 0.1, 0.018, UP, accent, LACQUER);
  s.ell(v3(0, 0.43, 0.15), v3(0.03, 0.035, 0.022), '#ff5c8a', GEM);
  // S-shaped tail, cobalt tip
  s.tube([v3(0, 0.08, -0.16), v3(0.13, 0.14, -0.28), v3(0.11, 0.36, -0.31), v3(-0.02, 0.52, -0.26), v3(-0.08, 0.6, -0.18)], 0.042, 0.026, (p) => (p.y > 0.5 ? COBALT : IVORY), GLAZE, { code: RIG.TAIL, pivot: v3(0, 0.08, -0.16) });
  return { geometry: s.build(), kind: 'small', size: 1.2, centerY: 0.45, pickR: 0.45 };
}

function buildThan(accent: string): ZodiacModel {
  const s = new Sculpt();
  const fur = '#e2b98c';
  const skin = '#f7e2c8';
  s.lathe([[0, 0], [0.14, 0.02], [0.18, 0.12], [0.17, 0.24], [0.12, 0.34], [0.05, 0.39], [0, 0.4]], 0.06, fur, SOFT);
  s.lathe([[0.15, 0.1], [0.185, 0.16], [0.18, 0.26], [0.13, 0.33], [0.1, 0.34]], 0.06, accent, LACQUER); // little red vest
  for (const sx of [-1, 1]) s.cap(v3(sx * 0.08, 0.12, 0.02), v3(sx * 0.1, 0.03, 0.1), 0.045, fur, SOFT, { code: sx > 0 ? RIG.LEG_A : RIG.LEG_B, pivot: v3(sx * 0.08, 0.14, 0.02) });
  const head: Rig = { code: RIG.HEAD, pivot: v3(0, 0.44, 0) };
  s.ell(v3(0, 0.58, 0.02), v3(0.15, 0.145, 0.14), fur, SOFT, head);
  s.ell(v3(0, 0.555, 0.105), v3(0.11, 0.1, 0.06), skin, PLAIN, head);
  s.ell(v3(0, 0.52, 0.16), v3(0.06, 0.04, 0.03), skin, PLAIN, head);
  s.eyes(0.05, 0.59, 0.15, 0.03, head, 0.2);
  for (const sx of [-1, 1]) {
    const ear: Rig = { code: RIG.EAR, pivot: v3(sx * 0.13, 0.6, 0) };
    s.ell(v3(sx * 0.165, 0.6, 0), v3(0.05, 0.06, 0.03), fur, SOFT, ear);
    s.ell(v3(sx * 0.17, 0.6, 0.012), v3(0.03, 0.04, 0.02), '#f4a2b0', PLAIN, ear);
    s.cap(v3(sx * 0.14, 0.38, 0.03), v3(sx * 0.08, 0.42, 0.17), 0.032, fur, SOFT, { code: RIG.ARM, pivot: v3(sx * 0.14, 0.38, 0.03) });
  }
  // the peach of longevity (đào tiên) it holds up
  const arm: Rig = { code: RIG.ARM, pivot: v3(0, 0.38, 0.03) };
  s.ell(v3(0, 0.44, 0.21), v3(0.09, 0.095, 0.09), (p) => tmpC.set('#ffd0a0').lerp(new THREE.Color('#ff6f8a'), THREE.MathUtils.clamp((p.y - 0.37) / 0.16, 0, 1)), GEM, arm);
  s.cone(v3(0.01, 0.53, 0.2), v3(0.08, 0.57, 0.24), 0.03, '#4fbf6a', PLAIN, arm, 6);
  s.tube([v3(0, 0.1, -0.14), v3(0, 0.12, -0.34), v3(0.02, 0.36, -0.42), v3(0, 0.55, -0.34), v3(-0.04, 0.55, -0.24)], 0.032, 0.024, fur, SOFT, { code: RIG.TAIL, pivot: v3(0, 0.1, -0.14) });
  return { geometry: s.build(), kind: 'small', size: 1.3, centerY: 0.4, pickR: 0.45 };
}

function buildDau(): ZodiacModel {
  const s = new Sculpt();
  s.ell(v3(0, 0.46, 0), v3(0.17, 0.2, 0.22), IVORY, GLAZE, undefined, new THREE.Euler(-0.3, 0, 0));
  for (const sx of [-1, 1]) {
    const leg: Rig = { code: sx > 0 ? RIG.LEG_A : RIG.LEG_B, pivot: v3(sx * 0.06, 0.3, 0) };
    s.cap(v3(sx * 0.06, 0.3, 0), v3(sx * 0.06, 0.04, 0.02), 0.022, GOLD, GOLDEN, leg);
    for (const a of [-0.5, 0, 0.5]) s.cone(v3(sx * 0.06, 0.02, 0.02), v3(sx * 0.06 + Math.sin(a) * 0.08, 0.02, 0.02 + Math.cos(a) * 0.08), 0.014, GOLD, GOLDEN, leg, 5);
    s.ell(v3(sx * 0.16, 0.47, -0.02), v3(0.05, 0.12, 0.17), (p) => (p.y < 0.42 ? COBALT : IVORY), GLAZE, { code: RIG.EAR, pivot: v3(sx * 0.14, 0.55, -0.02) }, new THREE.Euler(-0.25, 0, 0));
  }
  const head: Rig = { code: RIG.HEAD, pivot: v3(0, 0.6, 0.08) };
  s.ell(v3(0, 0.74, 0.12), v3(0.1, 0.105, 0.1), IVORY, GLAZE, head);
  // three-lobed red comb, wattle, gold beak
  const comb = '#e3262b';
  s.ell(v3(0, 0.855, 0.07), v3(0.022, 0.05, 0.04), comb, LACQUER, head);
  s.ell(v3(0, 0.88, 0.125), v3(0.025, 0.06, 0.045), comb, LACQUER, head);
  s.ell(v3(0, 0.85, 0.18), v3(0.02, 0.045, 0.035), comb, LACQUER, head);
  s.ell(v3(0, 0.655, 0.2), v3(0.028, 0.05, 0.028), comb, LACQUER, head);
  s.cone(v3(0, 0.73, 0.2), v3(0, 0.7, 0.3), 0.034, GOLD, GOLDEN, head, 8);
  s.eyes(0.066, 0.765, 0.17, 0.026, head, 0.6);
  // the fan tail — big, splayed sickle feathers
  const cols = [COBALT, '#2aa39b', GOLD, COBALT, '#2aa39b', GOLD, COBALT];
  const tail: Rig = { code: RIG.TAIL, pivot: v3(0, 0.5, -0.18) };
  for (let i = 0; i < 7; i++) {
    const a = (i - 3) * 0.24;
    const sx = Math.sin(a);
    const c = cols[i];
    s.tube([v3(0, 0.5, -0.17), v3(sx * 0.12, 0.66, -0.3), v3(sx * 0.24, 0.86, -0.36), v3(sx * 0.3, 0.98, -0.28), v3(sx * 0.3, 0.98, -0.16)], 0.042, 0.012, c, c === GOLD ? GOLDEN : PLAIN, tail);
  }
  return { geometry: s.build(), kind: 'small', size: 1.2, centerY: 0.5, pickR: 0.5 };
}

function buildThin(): ZodiacModel {
  const s = new Sculpt();
  const serp: Rig = { code: RIG.SERPENT, weight: () => 1 };
  const jade = (p: THREE.Vector3, n: THREE.Vector3): THREE.ColorRepresentation => (n.y < -0.35 ? '#f4e2b0' : p.y > 0.06 && Math.sin(p.z * 30) > 0.6 ? '#2f9fb0' : '#5fd3c8');
  const spine = [v3(0, 0.02, 0.78), v3(0, 0.08, 0.48), v3(0, -0.04, 0.16), v3(0, 0.06, -0.16), v3(0, -0.03, -0.46), v3(0, 0.04, -0.76), v3(0, 0.12, -1.0)];
  s.add(taperedTube(new THREE.CatmullRomCurve3(spine), 60, 12, 0.115, 0.02, { power: 0.9 }), jade, { rough: 0.26, pattern: 0.4 }, serp);
  const curve = new THREE.CatmullRomCurve3(spine);
  // golden dorsal fins along the back
  for (let i = 1; i < 11; i++) {
    const t = i / 12;
    const p = curve.getPointAt(t);
    const r = 0.115 + (0.02 - 0.115) * Math.pow(t, 0.9);
    s.cone(p.clone().add(v3(0, r * 0.8, 0)), p.clone().add(v3(0, r * 0.8 + 0.09 - t * 0.04, -0.05)), 0.03, GOLD, GOLDEN, serp, 6);
  }
  // little legs with golden claws
  for (const t of [0.22, 0.62]) {
    const p = curve.getPointAt(t);
    for (const sx of [-1, 1]) {
      s.cap(p.clone().add(v3(sx * 0.07, -0.05, 0)), p.clone().add(v3(sx * 0.15, -0.16, 0.04)), 0.025, '#5fd3c8', PLAIN, serp);
      s.ell(p.clone().add(v3(sx * 0.16, -0.18, 0.05)), v3(0.03, 0.02, 0.035), GOLD, GOLDEN, serp);
    }
  }
  // head: snout, branching golden horns, long whiskers, mane tufts
  s.ell(v3(0, 0.05, 0.9), v3(0.12, 0.1, 0.16), '#5fd3c8', { rough: 0.26, pattern: 0.3 }, serp);
  s.ell(v3(0, 0.01, 1.05), v3(0.085, 0.065, 0.085), '#bff3ea', PLAIN, serp);
  for (const sx of [-1, 1]) s.ell(v3(sx * 0.035, 0.03, 1.13), v3(0.014, 0.012, 0.01), INK, EYE, serp);
  s.eyes(0.085, 0.1, 0.98, 0.03, serp, 0.6);
  for (const sx of [-1, 1]) {
    s.tube([v3(sx * 0.05, 0.13, 0.86), v3(sx * 0.1, 0.26, 0.77), v3(sx * 0.12, 0.36, 0.7)], 0.022, 0.008, GOLD, GOLDEN, serp, 10);
    s.tube([v3(sx * 0.09, 0.23, 0.79), v3(sx * 0.17, 0.27, 0.8)], 0.012, 0.005, GOLD, GOLDEN, serp, 6);
    s.tube([v3(sx * 0.06, -0.01, 1.11), v3(sx * 0.24, 0.03, 1.02), v3(sx * 0.36, -0.04, 0.84), v3(sx * 0.4, -0.12, 0.66)], 0.011, 0.004, GOLD, GOLDEN, serp, 14);
    for (const dz of [0, -0.08]) s.cone(v3(sx * 0.07, 0.07, 0.8 + dz), v3(sx * 0.17, 0.12, 0.7 + dz), 0.035, '#2f9fb0', PLAIN, serp, 6);
  }
  // the glowing pearl it chases
  s.ell(v3(0, 0.02, 1.34), v3(0.075, 0.075, 0.075), '#ffe7a3', { emit: 2.6 }, serp, undefined, [16, 12]);
  return { geometry: s.build(), kind: 'flyer', size: 1.0, centerY: 0, pickR: 0.7 };
}

function buildTi(): ZodiacModel {
  const s = new Sculpt();
  const slither: Rig = { code: RIG.SLITHER, weight: (p) => THREE.MathUtils.clamp((0.2 - p.z) / 0.45, 0, 1) };
  const scales = (p: THREE.Vector3, n: THREE.Vector3): THREE.ColorRepresentation => (n.y < -0.4 ? '#f3ecc8' : Math.sin(p.z * 36 + p.x * 20) > 0.7 ? '#1f8f5c' : '#2fbf7a');
  const pts = [v3(-0.04, 0.035, -0.62), v3(0.17, 0.045, -0.42), v3(-0.06, 0.05, -0.18), v3(0.13, 0.055, 0.04), v3(0, 0.12, 0.22), v3(0, 0.3, 0.3), v3(0, 0.42, 0.36)];
  s.add(taperedTube(new THREE.CatmullRomCurve3(pts), 56, 12, 0.02, 0.085, { power: 0.55 }), scales, { rough: 0.22, pattern: 0.25 }, slither);
  // fine gold ridge along the back
  s.add(taperedTube(new THREE.CatmullRomCurve3(pts.map((p, i) => p.clone().add(v3(0, 0.02 + i * 0.011, 0)))), 56, 5, 0.006, 0.014), GOLD, GOLDEN, slither);
  const head: Rig = { code: RIG.HEAD, pivot: v3(0, 0.36, 0.33) };
  s.ell(v3(0, 0.45, 0.45), v3(0.095, 0.07, 0.125), '#2fbf7a', { rough: 0.22, pattern: 0.2 }, head);
  s.ell(v3(0, 0.425, 0.53), v3(0.07, 0.035, 0.06), '#f3ecc8', PLAIN, head);
  s.eyes(0.07, 0.48, 0.5, 0.027, head, 0.7);
  // gold hood rim + tiny crown with a pearl (viên châu)
  s.torus(v3(0, 0.44, 0.38), 0.1, 0.012, v3(0, 0.3, 1), GOLD, GOLDEN, head);
  for (const sx of [-1, 0, 1]) s.cone(v3(sx * 0.035, 0.505, 0.43), v3(sx * 0.05, 0.57, 0.42), 0.016, GOLD, GOLDEN, head, 5);
  s.ell(v3(0, 0.6, 0.42), v3(0.033, 0.033, 0.033), '#bdfcff', GEM, head, undefined, [12, 8]);
  return { geometry: s.build(), kind: 'small', size: 1.35, centerY: 0.28, pickR: 0.45 };
}

/** Builds the companion's model; `accent` is its relationship / festive colour. */
export function buildZodiacModel(id: CompanionId, accent: string): ZodiacModel {
  switch (id) {
    case 'ngo':
      return buildNgo(accent);
    case 'suu':
      return buildSuu(accent);
    case 'dan':
      return buildDan();
    case 'tuat':
      return buildTuat('#d0302f');
    case 'hoi':
      return buildHoi();
    case 'ty':
      return buildTy();
    case 'mao':
      return buildMao('#ff9ebb');
    case 'than':
      return buildThan('#c8282b');
    case 'dau':
      return buildDau();
    case 'thin':
      return buildThin();
    case 'ti':
      return buildTi();
  }
}

/* ── material: one shared ceramic program, per-companion uniforms ── */

export interface CeramicUniforms {
  uTime: { value: number };
  uPhase: { value: number };
  uGait: { value: number };
  uWag: { value: number };
  uNod: { value: number };
  uEar: { value: number };
  uSerp: { value: number };
  uArm: { value: number };
  uRim: { value: number };
  uRimColor: { value: THREE.Color };
  uPorcelain: { value: THREE.Texture };
}

/**
 * MeshStandardMaterial (lighter than Physical) whose metalness / roughness / glow / pattern come from
 * `aMat`, with a relationship-coloured rim so the silhouette reads from the follow-cam, and the
 * vertex-shader rig described at the top of this file. Same cache key → one compiled program.
 */
export function makeCeramicMaterial(porcelain: THREE.Texture, rim: THREE.ColorRepresentation): { material: THREE.MeshStandardMaterial; uniforms: CeramicUniforms } {
  const uniforms: CeramicUniforms = {
    uTime: { value: 0 },
    uPhase: { value: 0 },
    uGait: { value: 0 },
    uWag: { value: 0.2 },
    uNod: { value: 0 },
    uEar: { value: 0 },
    uSerp: { value: 1 },
    uArm: { value: 0 },
    uRim: { value: 0.5 },
    uRimColor: { value: new THREE.Color(rim) },
    uPorcelain: { value: porcelain },
  };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, envMapIntensity: 0.9 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        attribute vec4 aRig; attribute vec4 aMat;
        uniform float uTime; uniform float uPhase; uniform float uGait; uniform float uWag; uniform float uNod;
        uniform float uEar; uniform float uSerp; uniform float uArm;
        varying vec4 vMat; varying vec2 vPUv;
        mat3 rigX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
        mat3 rigY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
        mat3 rigZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
        mat3 rigRotation() {
          float code = aRig.w;
          if (code < 0.5) return mat3(1.0);
          if (code < 1.5) return rigX(uGait * 0.8 * sin(uPhase));
          if (code < 2.5) return rigX(uGait * 0.8 * sin(uPhase + 3.14159));
          if (code < 3.5) return rigY(uWag * sin(uTime * 7.0)) * rigX(0.18 * uGait * sin(uPhase * 2.0));
          if (code < 4.5) return rigX(uNod + 0.07 * uGait * sin(uPhase * 2.0));
          if (code < 5.5) return rigZ(uEar * sin(uTime * 13.0) * sign(aRig.x + 1e-4));
          if (code > 7.5) return rigX(-uArm - 0.25 * uGait * sin(uPhase));
          return mat3(1.0);
        }`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `mat3 rigM = rigRotation();
        vec3 objectNormal = rigM * vec3(normal);
        #ifdef USE_TANGENT
          vec3 objectTangent = vec3(tangent.xyz);
        #endif`,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `vec3 transformed = vec3(position);
        if (aRig.w > 5.5 && aRig.w < 7.5) {
          float ph = transformed.z * 4.2 - uTime * 3.2;
          transformed.x += uSerp * aRig.x * 0.11 * sin(ph);
          if (aRig.w < 6.5) transformed.y += uSerp * aRig.x * 0.08 * cos(ph * 0.8);
        } else {
          transformed = rigM * (transformed - aRig.xyz) + aRig.xyz;
        }
        vMat = aMat;
        vPUv = uv;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        varying vec4 vMat; varying vec2 vPUv;
        uniform sampler2D uPorcelain; uniform vec3 uRimColor; uniform float uRim;`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        vec3 porcelainTex = texture2D(uPorcelain, vPUv).rgb;
        diffuseColor.rgb *= mix(vec3(1.0), porcelainTex * 1.06, vMat.w);`,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vMat.y;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vMat.x;')
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * vMat.z;
        float rimF = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.6);
        totalEmissiveRadiance += (diffuseColor.rgb * 0.35 + uRimColor * 0.65) * rimF * uRim;`,
      );
  };
  material.customProgramCacheKey = () => 'zodiac-ceramic-v1';
  return { material, uniforms };
}
