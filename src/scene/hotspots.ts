import * as THREE from 'three';
import { PALETTE } from '../core/config';
import { clamp } from '../core/math';
import type { HotspotId } from '../core/state';
import { makeLiXiTexture } from '../core/textures';

export type PickResult = { kind: HotspotId; point: THREE.Vector3 } | { kind: 'lixi'; index: number; point: THREE.Vector3 } | null;

interface Envelope {
  group: THREE.Group;
  state: 'off' | 'fall' | 'rest' | 'pop';
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  age: number;
  groundY: number;
}

const BUTTERFLIES = 24;
const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpS = new THREE.Vector3();
const tmpP = new THREE.Vector3();
const tmpV = new THREE.Vector3();
const Z_AXIS = new THREE.Vector3(0, 0, 1);

function butterflyGeometry(): THREE.BufferGeometry {
  // two wing quads hinged on the body axis (z); aSide = -1 left, +1 right, 0 on the hinge
  const positions: number[] = [];
  const side: number[] = [];
  const wing = (sx: number) => {
    const pts: Array<[number, number, number]> = [[0, 0, 0.06], [sx * 0.16, 0, 0.1], [sx * 0.14, 0, -0.04], [0, 0, -0.06]];
    const tri = [0, 1, 2, 0, 2, 3];
    for (const i of tri) {
      positions.push(...pts[i]);
      side.push(pts[i][0] === 0 ? 0 : sx);
    }
  };
  wing(-1);
  wing(1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 1));
  return g;
}

/**
 * Raycast sandbox on the diorama: tree (shake, petals, lì xì), gate (flare + golden butterflies),
 * goat (playful hop), plus pulsing discovery cues for the first seconds of play.
 */
export class Hotspots {
  readonly group = new THREE.Group();
  private envelopes: Envelope[] = [];
  private butterflies: THREE.InstancedMesh;
  private bData: Float32Array; // x y z vx vy vz age life phase
  private bMat: THREE.ShaderMaterial;
  private cues: Record<HotspotId, THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>>;
  private raycaster = new THREE.Raycaster();
  private disposables: Array<{ dispose(): void }> = [];

  constructor(private targets: { tree: THREE.Object3D; gate: THREE.Object3D; goat: THREE.Object3D }) {
    // lì xì envelope: thin rounded slab with a lacquer-red face and gold seal
    const shape = new THREE.Shape();
    const w = 0.13;
    const h = 0.2;
    const r = 0.025;
    shape.moveTo(-w + r, -h);
    shape.lineTo(w - r, -h);
    shape.quadraticCurveTo(w, -h, w, -h + r);
    shape.lineTo(w, h - r);
    shape.quadraticCurveTo(w, h, w - r, h);
    shape.lineTo(-w + r, h);
    shape.quadraticCurveTo(-w, h, -w, h - r);
    shape.lineTo(-w, -h + r);
    shape.quadraticCurveTo(-w, -h, -w + r, -h);
    const slab = new THREE.ExtrudeGeometry(shape, { depth: 0.02, bevelEnabled: false });
    slab.translate(0, 0, -0.01);
    // planar UVs across the face
    const uv = slab.attributes.uv as THREE.BufferAttribute;
    const pos = slab.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) + w) / (2 * w), (pos.getY(i) + h) / (2 * h));
    const tex = makeLiXiTexture();
    const envMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4, metalness: 0.1, emissive: new THREE.Color('#5a0a0a'), emissiveIntensity: 0.6 });
    this.disposables.push(slab, tex, envMat);
    for (let i = 0; i < 4; i++) {
      const group = new THREE.Group();
      group.add(new THREE.Mesh(slab, envMat));
      group.visible = false;
      group.scale.setScalar(1.6);
      this.group.add(group);
      this.envelopes.push({ group, state: 'off', vel: new THREE.Vector3(), spin: new THREE.Vector3(), age: 0, groundY: 0 });
    }

    // golden butterflies (wing flap in the vertex shader)
    const bGeo = butterflyGeometry();
    this.bMat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(PALETTE.gold) } },
      vertexShader: /* glsl */ `
        attribute float aSide;
        uniform float uTime;
        varying float vEdge;
        void main() {
          vec3 p = position;
          float phase = instanceMatrix[3].x * 7.0 + instanceMatrix[3].z * 3.0;
          float flap = sin(uTime * 22.0 + phase) * 1.1;
          float ang = flap * aSide;
          // rotate wing vertex around the body (z) axis
          p = vec3(p.x * cos(ang), abs(p.x) * sin(abs(ang)) * sign(flap + 1e-3), p.z);
          vEdge = abs(aSide);
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; varying float vEdge;
        void main() {
          gl_FragColor = vec4(mix(uColor * 1.3, vec3(1.0, 0.92, 0.7), vEdge * 0.5), 0.9);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.butterflies = new THREE.InstancedMesh(bGeo, this.bMat, BUTTERFLIES);
    this.butterflies.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.butterflies.frustumCulled = false;
    this.bData = new Float32Array(BUTTERFLIES * 9);
    for (let i = 0; i < BUTTERFLIES; i++) this.butterflies.setMatrixAt(i, tmpM.makeScale(0, 0, 0));
    this.group.add(this.butterflies);
    this.disposables.push(bGeo, this.bMat);

    // discovery cues: soft pulsing golden sparkle rings
    const cueGeo = new THREE.PlaneGeometry(1, 1);
    const mkCue = () => {
      const m = new THREE.Mesh(
        cueGeo,
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          depthTest: false,
          blending: THREE.AdditiveBlending,
          uniforms: { uTime: { value: 0 }, uAlpha: { value: 0 }, uColor: { value: new THREE.Color(PALETTE.gold) } },
          vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
          fragmentShader: /* glsl */ `
            uniform float uTime; uniform float uAlpha; uniform vec3 uColor; varying vec2 vUv;
            void main() {
              vec2 p = vUv * 2.0 - 1.0;
              float d = length(p);
              float ph = fract(uTime * 0.6);
              float ring = exp(-pow((d - (0.45 + ph * 0.45)) * 16.0, 2.0)) * (1.0 - ph);
              float ang = atan(p.y, p.x);
              float sparkle = pow(0.5 + 0.5 * sin(ang * 8.0 + uTime * 3.0), 6.0) * exp(-pow((d - 0.62) * 10.0, 2.0));
              gl_FragColor = vec4(uColor * 1.2, (ring * 0.7 + sparkle * 0.5) * uAlpha);
              #include <tonemapping_fragment>
              #include <colorspace_fragment>
            }`,
        }),
      );
      m.renderOrder = 20;
      m.visible = false;
      this.group.add(m);
      this.disposables.push(m.material);
      return m;
    };
    this.cues = { tree: mkCue(), gate: mkCue(), goat: mkCue() };
    this.disposables.push(cueGeo);
  }

  /** Raycast hotspots + envelopes. Envelopes win (they are small and on top). */
  pick(ndc: THREE.Vector2, camera: THREE.Camera): PickResult {
    this.raycaster.setFromCamera(ndc, camera);
    const ray = this.raycaster.ray;
    let bestEnv = -1;
    let bestD = 0.35 * 0.35;
    this.envelopes.forEach((e, i) => {
      if (e.state !== 'rest' && e.state !== 'fall') return;
      const d = ray.distanceSqToPoint(e.group.position);
      if (d < bestD) {
        bestD = d;
        bestEnv = i;
      }
    });
    if (bestEnv >= 0) return { kind: 'lixi', index: bestEnv, point: this.envelopes[bestEnv].group.position.clone() };
    const order: HotspotId[] = ['goat', 'gate', 'tree'];
    let best: { kind: HotspotId; point: THREE.Vector3; dist: number } | null = null;
    for (const id of order) {
      const hits = this.raycaster.intersectObject(this.targets[id], true);
      if (hits.length && (!best || hits[0].distance < best.dist)) best = { kind: id, point: hits[0].point.clone(), dist: hits[0].distance };
    }
    return best ? { kind: best.kind, point: best.point } : null;
  }

  /** Drops a tumbling envelope from `from` onto the island top at a random free spot. */
  dropLiXi(from: THREE.Vector3, groundY: number): boolean {
    const e = this.envelopes.find((x) => x.state === 'off');
    if (!e) return false;
    e.state = 'fall';
    e.age = 0;
    e.groundY = groundY + 0.2;
    e.group.visible = true;
    e.group.position.copy(from);
    const tx = clamp(from.x - 1.2 - Math.random() * 1.4, -2.2, 2.2);
    const tz = clamp(0.4 + Math.random() * 1.0, -0.2, 1.6);
    e.vel.set((tx - from.x) * 0.9, 2.2, (tz - from.z) * 0.9);
    e.spin.set(3 + Math.random() * 4, 2 + Math.random() * 3, 1 + Math.random() * 2);
    return true;
  }

  /** Collect envelope by index; returns its position. */
  collect(index: number): THREE.Vector3 | null {
    const e = this.envelopes[index];
    if (!e || (e.state !== 'rest' && e.state !== 'fall')) return null;
    e.state = 'pop';
    e.age = 0;
    return e.group.position.clone();
  }

  /** Index of a resting envelope within `radius` (xz) of the goat feet, or -1. */
  nearGoat(feet: THREE.Vector3, radius = 1.0): number {
    return this.envelopes.findIndex((e) => e.state === 'rest' && Math.hypot(e.group.position.x - feet.x, e.group.position.z - feet.z) < radius);
  }

  /** Releases golden butterflies from the gate doors. */
  releaseButterflies(origin: THREE.Vector3, count = 14): void {
    let spawned = 0;
    for (let i = 0; i < BUTTERFLIES && spawned < count; i++) {
      const o = i * 9;
      if (this.bData[o + 6] < this.bData[o + 7]) continue; // alive
      this.bData.set(
        [origin.x + (Math.random() - 0.5) * 0.6, origin.y + Math.random() * 0.8, origin.z + 0.2, (Math.random() - 0.5) * 2.4, 0.8 + Math.random() * 1.2, 0.6 + Math.random() * 1.4, 0, 3.5 + Math.random() * 2, Math.random() * 6.28],
        o,
      );
      spawned++;
    }
  }

  update(dt: number, time: number, camera: THREE.Camera, cue: { active: boolean; discovered: readonly HotspotId[]; goat: THREE.Vector3; tree: THREE.Vector3; gate: THREE.Vector3 }): void {
    // envelopes
    for (const e of this.envelopes) {
      if (e.state === 'off') continue;
      e.age += dt;
      const g = e.group;
      if (e.state === 'fall') {
        e.vel.y -= 9 * dt;
        g.position.addScaledVector(e.vel, dt);
        g.rotation.x += e.spin.x * dt;
        g.rotation.y += e.spin.y * dt;
        g.rotation.z += e.spin.z * dt;
        if (g.position.y <= e.groundY) {
          g.position.y = e.groundY;
          e.state = 'rest';
          e.age = 0;
        }
      } else if (e.state === 'rest') {
        g.position.y = e.groundY + 0.05 + Math.sin(time * 2.4 + g.position.x) * 0.05;
        g.rotation.x += (0 - g.rotation.x) * Math.min(1, dt * 4);
        g.rotation.z += (0 - g.rotation.z) * Math.min(1, dt * 4);
        g.rotation.y += dt * 1.2;
        if (e.age > 30) e.state = 'pop';
      } else {
        const k = e.age / 0.35;
        g.scale.setScalar(1.6 * (1 + k * 0.8));
        g.position.y += dt * 2;
        if (k >= 1) {
          e.state = 'off';
          g.visible = false;
          g.scale.setScalar(1.6);
        }
      }
    }

    // butterflies
    this.bMat.uniforms.uTime.value = time;
    let any = false;
    for (let i = 0; i < BUTTERFLIES; i++) {
      const o = i * 9;
      const d = this.bData;
      if (d[o + 6] >= d[o + 7]) {
        this.butterflies.setMatrixAt(i, tmpM.makeScale(0, 0, 0));
        continue;
      }
      any = true;
      d[o + 6] += dt;
      const ph = d[o + 8];
      d[o + 3] += Math.sin(time * 1.7 + ph) * 2.2 * dt;
      d[o + 4] += (Math.cos(time * 2.3 + ph) * 1.4 + 0.15) * dt;
      d[o + 5] += Math.sin(time * 1.1 + ph * 2) * 1.2 * dt;
      d[o] += d[o + 3] * dt;
      d[o + 1] += d[o + 4] * dt;
      d[o + 2] += d[o + 5] * dt;
      tmpP.set(d[o], d[o + 1], d[o + 2]);
      tmpV.set(d[o + 3], d[o + 4], d[o + 5]).normalize();
      tmpQ.setFromUnitVectors(Z_AXIS, tmpV);
      const life = d[o + 6] / d[o + 7];
      const s = 1.3 * Math.min(1, life * 6) * Math.min(1, (1 - life) * 5);
      tmpS.setScalar(Math.max(s, 1e-4));
      this.butterflies.setMatrixAt(i, tmpM.compose(tmpP, tmpQ, tmpS));
    }
    this.butterflies.instanceMatrix.needsUpdate = true;
    this.butterflies.visible = any;

    // discovery cues
    const spots: Record<HotspotId, THREE.Vector3> = { goat: cue.goat, tree: cue.tree, gate: cue.gate };
    for (const id of ['tree', 'gate', 'goat'] as HotspotId[]) {
      const m = this.cues[id];
      const want = cue.active && !cue.discovered.includes(id) ? 1 : 0;
      const a = m.material.uniforms.uAlpha;
      a.value += (want - a.value) * Math.min(1, dt * 3);
      m.visible = a.value > 0.01;
      if (!m.visible) continue;
      m.material.uniforms.uTime.value = time + (id === 'gate' ? 0.33 : id === 'goat' ? 0.66 : 0);
      m.position.copy(spots[id]);
      m.quaternion.copy(camera.quaternion);
      m.scale.setScalar(id === 'goat' ? 1.6 : 2.2);
    }
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.group.removeFromParent();
  }
}

