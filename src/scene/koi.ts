import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CLIMAX_CENTER_Y, CLIMAX_CENTER_Z, ISLAND_TOP } from '../core/config';
import { clamp, damp, smoothstep } from '../core/math';
import { makeKoiTexture } from '../core/textures';
import { lathe } from './geom';

/**
 * Three celestial koi orbiting the island on helical loops (in front of and behind it).
 * Body + fin undulation is entirely in the vertex shader; the CPU only moves each fish along its path.
 * A combo can send one leaping up the reverse waterfall (Cá Chép Vượt Vũ Môn).
 */

interface KoiDef {
  base: string;
  blotch: string;
  accent: string;
  fin: string;
  emissive: string;
  radius: number;
  height: number;
  speed: number;
  seed: number;
}

const DEFS: KoiDef[] = [
  { base: '#f7a83c', blotch: '#c8282b', accent: '#ffd36b', fin: '#ffb15a', emissive: '#5a2a08', radius: 4.7, height: 0.6, speed: 0.24, seed: 11 },
  { base: '#f4efe4', blotch: '#c8282b', accent: '#ffffff', fin: '#fff3e6', emissive: '#2a2622', radius: 5.3, height: 1.1, speed: -0.2, seed: 23 },
  { base: '#9fe8f7', blotch: '#ffffff', accent: '#2d8fb8', fin: '#b7f0ff', emissive: '#0d4a5e', radius: 5.9, height: 0.2, speed: 0.17, seed: 37 },
];

interface Fish {
  group: THREE.Group;
  uniforms: { uTime: { value: number }; uPhase: { value: number }; uSwim: { value: number } };
  def: KoiDef;
  angle: number;
  leap: number; // -1 idle, else 0..1 progress
  splashedTop: boolean;
  prev: THREE.Vector3;
}

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();

function undulate(mat: THREE.Material, uniforms: Fish['uniforms'], key: string): void {
  mat.customProgramCacheKey = () => `koi-${key}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uPhase = uniforms.uPhase;
    shader.uniforms.uSwim = uniforms.uSwim;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uPhase; uniform float uSwim;')
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        // travelling wave from head (+z) to tail (-z), amplitude growing toward the tail
        float k = clamp((0.42 - transformed.z) / 1.35, 0.0, 1.0);
        float wave = sin(transformed.z * 5.5 - uTime * 6.0 * uSwim + uPhase);
        transformed.x += wave * (0.015 + 0.2 * k * k);
        transformed.y += sin(transformed.z * 3.0 - uTime * 3.0 * uSwim + uPhase) * 0.02 * k;`,
      );
  };
}

function bodyGeometry(): THREE.BufferGeometry {
  const g = lathe(
    [[0.0, -0.58], [0.05, -0.5], [0.09, -0.34], [0.135, -0.12], [0.16, 0.06], [0.155, 0.2], [0.13, 0.33], [0.09, 0.44], [0.04, 0.51], [0.0, 0.53]],
    20,
  ).rotateX(Math.PI / 2);
  g.scale(0.72, 1, 1);
  return g;
}

function finGeometry(): THREE.BufferGeometry {
  // forked tail in the vertical plane
  const tail = new THREE.Shape();
  tail.moveTo(0, 0);
  tail.bezierCurveTo(-0.12, 0.08, -0.3, 0.3, -0.5, 0.28);
  tail.quadraticCurveTo(-0.38, 0.1, -0.42, 0);
  tail.quadraticCurveTo(-0.38, -0.1, -0.5, -0.28);
  tail.bezierCurveTo(-0.3, -0.3, -0.12, -0.08, 0, 0);
  const tailGeo = new THREE.ShapeGeometry(tail, 10).rotateY(-Math.PI / 2).translate(0, 0, -0.52);
  // dorsal fin along the back
  const dorsal = new THREE.Shape();
  dorsal.moveTo(0.22, 0);
  dorsal.quadraticCurveTo(0.05, 0.2, -0.2, 0.12);
  dorsal.lineTo(-0.3, 0);
  dorsal.lineTo(0.22, 0);
  const dorsalGeo = new THREE.ShapeGeometry(dorsal, 8).rotateY(-Math.PI / 2).translate(0, 0.13, 0);
  // flowing pectoral fins
  const pect = new THREE.Shape();
  pect.moveTo(0, 0);
  pect.bezierCurveTo(0.12, 0.02, 0.3, -0.05, 0.34, -0.18);
  pect.bezierCurveTo(0.2, -0.16, 0.08, -0.08, 0, 0);
  const geos = [tailGeo, dorsalGeo];
  for (const sx of [-1, 1]) {
    const g = new THREE.ShapeGeometry(pect, 8);
    g.rotateX(-Math.PI / 2);
    g.rotateZ(sx * -0.5);
    if (sx < 0) g.scale(-1, 1, 1);
    g.rotateY(sx * 0.6);
    g.translate(sx * 0.09, -0.07, 0.2);
    geos.push(g);
  }
  const merged = mergeGeometries(geos.map((g) => g.toNonIndexed()));
  geos.forEach((g) => g.dispose());
  return merged;
}

export class KoiSchool {
  readonly group = new THREE.Group();
  private fish: Fish[] = [];
  private disposables: Array<{ dispose(): void }> = [];
  private climaxK = 0;
  private cooldown = 0;
  private formScale = 1;
  /** Called at leap start (basin) and at the leap apex. */
  onSplash: ((pos: THREE.Vector3, big: boolean) => void) | null = null;

  constructor(private waterfallCurve: THREE.Curve<THREE.Vector3>, private islandOffset: () => number) {
    const bodyGeo = bodyGeometry();
    const finGeo = finGeometry();
    this.disposables.push(bodyGeo, finGeo);
    DEFS.forEach((def, i) => {
      const uniforms = { uTime: { value: 0 }, uPhase: { value: i * 2.1 }, uSwim: { value: 1 } };
      const tex = makeKoiTexture(def.base, def.blotch, def.accent, def.seed);
      const bodyMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.32, metalness: 0.15, emissive: new THREE.Color(def.emissive), emissiveIntensity: 1 });
      const finMat = new THREE.MeshStandardMaterial({
        color: def.fin,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
        emissive: new THREE.Color(def.fin),
        emissiveIntensity: 0.25,
        roughness: 0.3,
      });
      undulate(bodyMat, uniforms, `body${i}`);
      undulate(finMat, uniforms, `fin${i}`);
      this.disposables.push(tex, bodyMat, finMat);
      const group = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      const fins = new THREE.Mesh(finGeo, finMat);
      fins.renderOrder = 2;
      group.add(body, fins);
      group.scale.setScalar(1.25);
      this.group.add(group);
      this.fish.push({ group, uniforms, def, angle: (i / DEFS.length) * Math.PI * 2, leap: -1, splashedTop: false, prev: new THREE.Vector3() });
    });
  }

  setFormScale(s: number): void {
    this.formScale = s;
  }

  /** Sends the nearest idle koi up the reverse waterfall; returns false while on cooldown. */
  leap(): boolean {
    if (this.cooldown > 0) return false;
    const idle = this.fish.filter((f) => f.leap < 0);
    if (idle.length === 0) return false;
    const f = idle[Math.floor(Math.random() * idle.length)];
    f.leap = 0;
    f.splashedTop = false;
    this.cooldown = 3;
    return true;
  }

  private orbitPos(f: Fish, angle: number, out: THREE.Vector3): THREE.Vector3 {
    const d = f.def;
    const iy = this.islandOffset();
    const yIsland = ISLAND_TOP - 1.3 + iy + d.height + Math.sin(angle * 2 + d.seed) * 1.1;
    out.set(Math.cos(angle) * d.radius, yIsland, Math.sin(angle) * d.radius * 0.8);
    if (this.climaxK > 0.001) {
      // finale: circle beneath "ĐINH MÙI 2027"
      const r = (3.4 + DEFS.indexOf(d) * 0.55) * this.formScale;
      tmpC.set(Math.cos(angle) * r, CLIMAX_CENTER_Y - 2.3 * this.formScale + Math.sin(angle * 2 + d.seed) * 0.35, CLIMAX_CENTER_Z + Math.sin(angle) * r * 0.45);
      out.lerp(tmpC, this.climaxK);
    }
    return out;
  }

  update(dt: number, time: number, climax: boolean): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.climaxK = damp(this.climaxK, climax ? 1 : 0, 0.9, dt);
    const iy = this.islandOffset();
    for (const f of this.fish) {
      f.uniforms.uTime.value = time;
      f.angle += f.def.speed * dt * (1 + this.climaxK * 0.6);
      const orbit = this.orbitPos(f, f.angle, tmpA);
      let swim = 1 + this.climaxK * 0.4;
      if (f.leap >= 0) {
        f.leap += dt / 2.6;
        const u = f.leap;
        const s = 0.5 - 0.5 * Math.cos(Math.min(u, 1) * Math.PI);
        this.waterfallCurve.getPointAt(clamp(s * 0.46, 0, 1), tmpB);
        tmpB.y += iy;
        const inK = smoothstep(0, 0.2, u);
        const outK = smoothstep(0.78, 1, u);
        tmpC.copy(orbit).lerp(tmpB, inK * (1 - outK));
        orbit.copy(tmpC);
        swim = 2.6;
        if (u > 0.08 && u < 0.12 && this.onSplash) {
          this.waterfallCurve.getPointAt(0, tmpB);
          tmpB.y += iy;
          this.onSplash(tmpB, false);
          f.leap = 0.12;
        }
        if (!f.splashedTop && u > 0.5) {
          f.splashedTop = true;
          this.onSplash?.(orbit, true);
        }
        if (u >= 1) f.leap = -1;
      }
      f.uniforms.uSwim.value = swim;
      // face along the travel direction
      if (f.prev.lengthSq() > 0 && f.prev.distanceToSquared(orbit) > 1e-8) {
        tmpB.copy(orbit).multiplyScalar(2).sub(f.prev);
        f.group.position.copy(orbit);
        f.group.lookAt(tmpB);
      } else {
        f.group.position.copy(orbit);
      }
      f.prev.copy(orbit);
    }
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.group.removeFromParent();
  }
}
