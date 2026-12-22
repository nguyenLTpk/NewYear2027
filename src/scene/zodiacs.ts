import * as THREE from 'three';
import { PALETTE } from '../core/config';
import { clamp, damp, easeInOutCubic } from '../core/math';
import { makePorcelainTexture, makeShadowTexture } from '../core/textures';
import { CENTER_OBSTACLES, ISLETS, ISLET_PROPS, isletOf, sample } from '../core/worldLayout';
import { RELATION_INFO, ZODIACS, type CompanionId, type ZodiacDef, type ZodiacId } from '../data/zodiacs';
import { NO_REFLECT_LAYER } from './archipelago';
import { lathe } from './geom';
import { buildZodiacModel, makeCeramicMaterial, type CeramicUniforms, type ZodiacModel } from './zodiacModels';

/**
 * The eleven Linh Vật Gốm companions (see zodiacModels.ts): one draw call each plus four shared
 * instanced draws (contact shadows, lotus pedestals, waiting beacons, finale light beams), all on
 * NO_REFLECT_LAYER. Public API unchanged for paradeController / main.
 *
 * Behaviour: idle on their islet (Thìn circles above its spot), Rượt Lộc chase, staged encounters,
 * a playful zig-zag parade formation behind Dê Ngọc (Ngọ trots right beside the goat carrying the
 * flame, Thìn flies a figure-eight above), and the Đại Hội horseshoe around the dais that rises into a
 * halo behind the goat and fires eleven converging beams into its horns.
 */

const TRAIL_N = 260;
const TRAIL_STEP = 0.12;
const TRAIL_SPAN = 13.5;
const PARADE_SCALE = 0.88;
const FINALE_SCALE = 1.15;
/**
 * Idle "group photo": when Dê Ngọc stands still the parade gathers on both sides of it (radius, angle
 * from the goat's facing in degrees), every companion turning to the camera; it re-forms the zig-zag
 * as soon as the goat moves. Index 0 is Ngọ's place.
 */
const GATHER: ReadonlyArray<readonly [number, number]> = [
  [1.25, -78], [1.35, 72], [1.45, -118], [1.5, 112], [2.2, 52], [2.2, -52], [2.3, 88], [2.3, -92], [2.4, 128], [2.4, -132],
];
/** Seconds each companion takes to leap into the finale arc (all land before Dê Ngọc's super leap). */
const ARC_FLIGHT = 0.9;

export type ZodiacStatus = 'idle' | 'chase' | 'joining' | 'parade' | 'finale';

interface Companion {
  def: ZodiacDef;
  index: number;
  status: ZodiacStatus;
  /** Visual centre (picking, sparkles, camera) — feet + centerY · scale. */
  pos: THREE.Vector3;
  feet: THREE.Vector3;
  yaw: number;
  bow: number;
  bowT: number;
  homeX: number;
  homeZ: number;
  homeYaw: number;
  chaseT: number;
  chaseTx: number;
  chaseTz: number;
  footT: number;
  stage: THREE.Vector3 | null;
  arc: THREE.Vector3 | null;
  arcDelay: number;
  bounds: { cx: number; cz: number; r: number };
  mesh: THREE.Mesh;
  u: CeramicUniforms;
  model: ZodiacModel;
  scale: number;
  phase: number;
  gait: number;
  jumpT: number;
  earT: number;
  /** Visual offset (Đấu Sừng charge) added to the mesh, not to the gameplay position. */
  nudge: THREE.Vector3;
  hopLift: number;
}

const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpSide = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler(0, 0, 0, 'YXZ');
const tmpM = new THREE.Matrix4();
const tmpS = new THREE.Vector3();
const tmpC = new THREE.Color();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
/** Every prop footprint (world xz + radius): a fleeing Rượt Lộc companion hops over them. */
const HOP_PROPS: ReadonlyArray<{ x: number; z: number; r: number }> = [
  ...CENTER_OBSTACLES.filter((o) => o.x2 === undefined).map((o) => ({ x: o.x, z: o.z, r: o.r })),
  ...ISLETS.flatMap((isl) => ISLET_PROPS[isl.dir].map((p) => ({ x: isl.cx + p.x, z: isl.cz + p.z, r: p.r }))),
];

function angleTo(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

export class ZodiacParade {
  readonly group = new THREE.Group();
  /** Fired while a chasing companion leaves sparkling footprints. */
  onFootprint: ((pos: THREE.Vector3) => void) | null = null;
  /** Where the finale beams converge (main keeps it on Dê Ngọc's horns). */
  readonly beamTarget = new THREE.Vector3();
  private companions: Companion[] = [];
  private byId = new Map<CompanionId, Companion>();
  private shadows: THREE.InstancedMesh;
  private pedestals: THREE.InstancedMesh;
  private beacons: THREE.InstancedMesh;
  private beams: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private beamPos: Float32Array;
  private beamT = -1;
  private order: CompanionId[] = [];
  private slots = new Map<CompanionId, { dist: number; lat: number }>();
  private trail = new Float32Array(TRAIL_N * 3);
  private trailCount = 0;
  private trailHead = 0;
  private vis = 0;
  private visTarget = 0;
  private goatPrev = new THREE.Vector3(Infinity, 0, 0);
  private goatStill = 0;
  private gather = 0;
  private gatherSlot = new Map<CompanionId, number>();
  private disposables: Array<{ dispose(): void }> = [];

  constructor() {
    const n = ZODIACS.length;
    const porcelain = makePorcelainTexture();
    const shadowTex = makeShadowTexture();
    this.disposables.push(porcelain, shadowTex);

    // soft contact shadows
    const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.6, color: '#000000' });
    this.shadows = new THREE.InstancedMesh(shadowGeo, shadowMat, n);
    // thin golden lotus pedestals (waiting on the islets, and the finale halo)
    const lotus = lathe([[0, -0.05], [0.2, -0.05], [0.34, 0.0], [0.46, 0.07], [0.4, 0.09], [0.24, 0.03], [0, 0.02]], 24);
    const lp = lotus.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < lp.count; i++) {
      const a = Math.atan2(lp.getZ(i), lp.getX(i));
      const k = 1 + 0.16 * Math.max(0, Math.cos(a * 8));
      lp.setXYZ(i, lp.getX(i) * k, lp.getY(i) + 0.04 * Math.max(0, Math.cos(a * 8)), lp.getZ(i) * k);
    }
    lotus.computeVertexNormals();
    const lotusMat = new THREE.MeshStandardMaterial({ color: PALETTE.gold, metalness: 1, roughness: 0.28, emissive: new THREE.Color('#5a3a0a'), emissiveIntensity: 0.55 });
    this.pedestals = new THREE.InstancedMesh(lotus, lotusMat, n);
    // pulsing beacon ring under companions still waiting to be met
    const beaconGeo = new THREE.RingGeometry(0.55, 0.68, 40).rotateX(-Math.PI / 2);
    const beaconMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    this.beacons = new THREE.InstancedMesh(beaconGeo, beaconMat, n);
    ZODIACS.forEach((z, i) => this.beacons.setColorAt(i, tmpC.set(RELATION_INFO[z.relationTag].rim).multiplyScalar(1.3)));
    for (const m of [this.shadows, this.pedestals, this.beacons]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.layers.set(NO_REFLECT_LAYER);
    }
    this.shadows.renderOrder = 1;
    this.group.add(this.shadows, this.pedestals, this.beacons);
    this.disposables.push(shadowGeo, shadowMat, lotus, lotusMat, beaconGeo, beaconMat);

    // finale beams: n camera-facing additive quads, one draw
    this.beamPos = new Float32Array(n * 4 * 3);
    const uv = new Float32Array(n * 4 * 2);
    const col = new Float32Array(n * 4 * 3);
    const idx: number[] = [];
    ZODIACS.forEach((z, i) => {
      uv.set([0, 0, 0, 1, 1, 0, 1, 1], i * 8);
      tmpC.set(RELATION_INFO[z.relationTag].rim).lerp(new THREE.Color(PALETTE.gold), 0.35).multiplyScalar(1.6);
      for (let k = 0; k < 4; k++) col.set([tmpC.r, tmpC.g, tmpC.b], (i * 4 + k) * 3);
      const b = i * 4;
      idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    });
    const beamGeo = new THREE.BufferGeometry();
    beamGeo.setAttribute('position', new THREE.BufferAttribute(this.beamPos, 3).setUsage(THREE.DynamicDrawUsage));
    beamGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    beamGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    beamGeo.setIndex(idx);
    const beamMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexColors: true,
      uniforms: { uHead: { value: 0 }, uFade: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv; varying vec3 vCol;
        void main() { vUv = uv; vCol = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uHead; uniform float uFade; varying vec2 vUv; varying vec3 vCol;
        void main() {
          float across = 1.0 - abs(vUv.y * 2.0 - 1.0);
          float a = across * across * smoothstep(uHead, uHead - 0.18, vUv.x) * smoothstep(0.0, 0.12, vUv.x) * uFade;
          a += across * exp(-pow((vUv.x - uHead) * 9.0, 2.0)) * uFade * 0.8; // bright travelling head
          if (a < 0.004) discard;
          gl_FragColor = vec4(vCol, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.beams = new THREE.Mesh(beamGeo, beamMat);
    this.beams.frustumCulled = false;
    this.beams.visible = false;
    this.beams.layers.set(NO_REFLECT_LAYER);
    this.group.add(this.beams);
    this.disposables.push(beamGeo, beamMat);

    ZODIACS.forEach((def, i) => {
      const isl = isletOf(def.islet);
      const homeX = isl.cx + def.spot.x;
      const homeZ = isl.cz + def.spot.z;
      const model = buildZodiacModel(def.id, def.id === 'ngo' || def.id === 'suu' ? '#c8282b' : def.accentColor);
      const { material, uniforms } = makeCeramicMaterial(porcelain, RELATION_INFO[def.relationTag].rim);
      const mesh = new THREE.Mesh(model.geometry, material);
      mesh.layers.set(NO_REFLECT_LAYER);
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.disposables.push(model.geometry, material);
      const c: Companion = {
        def, index: i, status: 'idle', pos: new THREE.Vector3(homeX, 3, homeZ), feet: new THREE.Vector3(homeX, 2, homeZ),
        yaw: 0, bow: 0, bowT: -1, homeX, homeZ, homeYaw: Math.atan2(-homeX, -homeZ),
        chaseT: 0, chaseTx: homeX, chaseTz: homeZ, footT: 0, stage: null, arc: null, arcDelay: 0,
        bounds: { cx: isl.cx, cz: isl.cz, r: isl.walkR }, mesh, u: uniforms, model, scale: model.size,
        phase: i * 1.3, gait: 0, jumpT: -1, earT: 1 + i * 0.37, nudge: new THREE.Vector3(), hopLift: 0,
      };
      c.yaw = c.homeYaw;
      this.companions.push(c);
      this.byId.set(def.id, c);
    });
    this.group.visible = false;
  }

  setVisible(v: boolean): void {
    this.visTarget = v ? 1 : 0;
  }

  isRecruited(id: CompanionId): boolean {
    const c = this.byId.get(id);
    return !!c && (c.status === 'parade' || c.status === 'joining' || c.status === 'finale');
  }

  status(id: CompanionId): ZodiacStatus | null {
    return this.byId.get(id)?.status ?? null;
  }

  position(id: CompanionId): THREE.Vector3 | null {
    return this.byId.get(id)?.pos ?? null;
  }

  home(id: CompanionId): { x: number; z: number } {
    const c = this.byId.get(id) as Companion;
    return { x: c.homeX, z: c.homeZ };
  }

  /** Parade order: Ngọ always first, the rest in recruitment order; rebuilds the formation slots. */
  private reorder(): void {
    const ids = this.companions.filter((c) => c.status === 'parade' || c.status === 'joining' || c.status === 'finale').map((c) => c.def.id);
    const keep = this.order.filter((id) => ids.includes(id) && id !== 'ngo');
    for (const id of ids) if (!keep.includes(id) && id !== 'ngo') keep.push(id);
    this.order = ids.includes('ngo') ? ['ngo', ...keep] : keep;
    // zig-zag formation: Ngọ at the goat's right flank, Thìn airborne, the rest in staggered pairs
    this.slots.clear();
    this.gatherSlot.clear();
    let gi = 1;
    for (const id of this.order) if (id !== 'thin') this.gatherSlot.set(id, id === 'ngo' ? 0 : Math.min(gi++, GATHER.length - 1));
    let k = 0;
    for (const id of this.order) {
      if (id === 'ngo') this.slots.set(id, { dist: 0.55, lat: 0.9 });
      else if (id === 'thin') this.slots.set(id, { dist: 2.6, lat: 0 });
      else {
        const row = Math.floor(k / 2);
        const side = k % 2 === 0 ? -1 : 1;
        this.slots.set(id, { dist: 1.5 + row * 1.05 + (k % 2) * 0.52, lat: side * 0.46 });
        k++;
      }
    }
  }

  recruit(id: CompanionId, instant = false): void {
    const c = this.byId.get(id);
    if (!c) return;
    c.status = instant ? 'parade' : 'joining';
    c.stage = null;
    this.reorder();
  }

  /** Back to waiting on its islet (dev reset / replay staging). */
  unrecruit(id: CompanionId): void {
    const c = this.byId.get(id);
    if (!c) return;
    c.status = 'idle';
    c.feet.set(c.homeX, c.feet.y, c.homeZ);
    this.reorder();
  }

  startChase(id: CompanionId, bounds?: { cx: number; cz: number; r: number }): void {
    const c = this.byId.get(id);
    if (!c) return;
    const isl = isletOf(c.def.islet);
    c.bounds = bounds ?? { cx: isl.cx, cz: isl.cz, r: isl.walkR };
    c.status = 'chase';
    c.chaseT = 0;
    c.chaseTx = c.feet.x;
    c.chaseTz = c.feet.z;
  }

  /** Encounter staging: hold a companion at a point (its x/z; it stands on the ground). Null releases it. */
  setStage(id: CompanionId, p: THREE.Vector3 | null): void {
    const c = this.byId.get(id);
    if (c) c.stage = p ? (c.stage ?? new THREE.Vector3()).copy(p) : null;
  }

  bow(id: CompanionId): void {
    const c = this.byId.get(id);
    if (c) c.bowT = 0;
  }

  /** A companion hops for joy (tap in the parade; `force` also works mid-encounter). */
  cheer(id: CompanionId, force = false): boolean {
    const c = this.byId.get(id);
    if (!c || (!force && c.status !== 'parade' && c.status !== 'finale')) return false;
    if (c.jumpT < 0 || c.jumpT > 0.45) c.jumpT = 0;
    return true;
  }

  /** Visual-only offset for the Đấu Sừng charge. */
  nudge(id: CompanionId, dx: number, dz: number): void {
    this.byId.get(id)?.nudge.set(dx, 0, dz);
  }

  /** Đại Hội: eleven beams shoot from the companions into `beamTarget` (Dê Ngọc's horns). */
  fireBeams(): void {
    this.beamT = 0;
  }

  /**
   * Finale: the companions leap into a horseshoe around the dais — low on lotus pedestals at the
   * goat's sides, rising into a halo behind it, Thìn crowning the top — all facing Dê Ngọc.
   */
  formArc(cx: number, cz: number, groundY: number): void {
    const list = this.order.filter((id) => id !== 'thin').map((id) => this.byId.get(id) as Companion);
    const n = list.length;
    list.forEach((c, i) => {
      const a = n > 1 ? -1.65 + (3.3 * i) / (n - 1) : 0;
      const back = Math.max(0, Math.cos(a));
      c.arc = new THREE.Vector3(cx + Math.sin(a) * 2.3, groundY + 0.3 + 1.45 * Math.pow(back, 1.4), cz - Math.cos(a) * 0.55 + 0.15);
      c.arcDelay = 0.1 + i * 0.04;
      c.status = 'finale';
      c.bowT = -1;
    });
    const thin = this.byId.get('thin');
    if (thin && this.order.includes('thin')) {
      thin.arc = new THREE.Vector3(cx, groundY + 3.05, cz - 0.75);
      thin.arcDelay = 0.3;
      thin.status = 'finale';
      thin.bowT = -1;
    }
  }

  releaseArc(): void {
    for (const c of this.companions) {
      if (c.status !== 'finale') continue;
      c.status = 'parade';
      c.arc = null;
    }
    this.beamT = -1;
    this.beams.visible = false;
  }

  /* ── breadcrumb trail ── */

  /** Seeds the trail with a straight line behind (x, z) facing `heading` (radians, 0 = +z). */
  resetTrail(x: number, y: number, z: number, heading: number): void {
    this.trailCount = 0;
    this.trailHead = 0;
    const bx = -Math.sin(heading);
    const bz = -Math.cos(heading);
    const steps = Math.ceil(TRAIL_SPAN / TRAIL_STEP);
    for (let i = steps; i >= 1; i--) this.push(x + bx * i * TRAIL_STEP, y, z + bz * i * TRAIL_STEP);
    this.push(x, y, z);
  }

  private push(x: number, y: number, z: number): void {
    this.trailHead = (this.trailHead + 1) % TRAIL_N;
    this.trail.set([x, y, z], this.trailHead * 3);
    this.trailCount = Math.min(TRAIL_N, this.trailCount + 1);
  }

  /** Records the goat's path whenever it has travelled ≥ 0.12 units. */
  record(x: number, y: number, z: number): void {
    if (this.trailCount === 0) {
      this.push(x, y, z);
      return;
    }
    const o = this.trailHead * 3;
    if (Math.hypot(x - this.trail[o], z - this.trail[o + 2]) >= TRAIL_STEP) this.push(x, y, z);
  }

  /** Point `dist` arc-length units behind the goat along the recorded path; `tangent` gets the travel direction. */
  private sampleBack(gx: number, gz: number, dist: number, out: THREE.Vector3, tangent: THREE.Vector3): void {
    let px = gx;
    let pz = gz;
    let remaining = dist;
    for (let k = 0; k < this.trailCount; k++) {
      const idx = ((this.trailHead - k + TRAIL_N) % TRAIL_N) * 3;
      const qx = this.trail[idx];
      const qz = this.trail[idx + 2];
      const seg = Math.hypot(qx - px, qz - pz);
      if (seg >= remaining && seg > 1e-5) {
        const t = remaining / seg;
        out.set(px + (qx - px) * t, 0, pz + (qz - pz) * t);
        tangent.set(px - qx, 0, pz - qz).normalize();
        return;
      }
      remaining -= seg;
      px = qx;
      pz = qz;
    }
    out.set(px, 0, pz);
    tangent.set(0, 0, 1);
  }

  /** Closest companion whose body sphere the ray passes through. */
  pick(ray: THREE.Ray, filter?: (id: CompanionId, status: ZodiacStatus) => boolean): CompanionId | null {
    let best: CompanionId | null = null;
    let bestD = Infinity;
    for (const c of this.companions) {
      if (filter && !filter(c.def.id, c.status)) continue;
      const r = c.model.pickR * c.scale * 1.15;
      if (ray.distanceSqToPoint(c.pos) < r * r) {
        const d = ray.origin.distanceToSquared(c.pos);
        if (d < bestD) {
          bestD = d;
          best = c.def.id;
        }
      }
    }
    return best;
  }

  /** Unmet companions (idle or chasing), nearest first. */
  nearestUnmet(x: number, z: number): { id: CompanionId; dist: number; pos: THREE.Vector3 } | null {
    let best: Companion | null = null;
    let bestD = Infinity;
    for (const c of this.companions) {
      if (c.status !== 'idle' && c.status !== 'chase') continue;
      // gentle bias towards Ngọ so the story starts with the handover
      const d = Math.hypot(c.feet.x - x, c.feet.z - z) * (c.def.id === 'ngo' ? 0.7 : 1);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best ? { id: best.def.id, dist: Math.hypot(best.feet.x - x, best.feet.z - z), pos: best.pos } : null;
  }

  update(dt: number, time: number, camera: THREE.Camera, goat: THREE.Vector3, ground: (x: number, z: number) => number, finaleT: number): void {
    this.vis += (this.visTarget - this.vis) * Math.min(1, dt * 3);
    this.group.visible = this.vis > 0.01;
    if (!this.group.visible) return;
    const floor = (x: number, z: number) => ground(x, z) - 0.08;
    // how long has the goat been standing still? (drives the idle group-photo gathering)
    const goatSpeed = Number.isFinite(this.goatPrev.x) && dt > 1e-4 ? Math.hypot(goat.x - this.goatPrev.x, goat.z - this.goatPrev.z) / dt : 0;
    this.goatPrev.copy(goat);
    this.goatStill = goatSpeed < 0.2 ? this.goatStill + dt : 0;
    this.gather = damp(this.gather, this.goatStill > 0.9 ? 1 : 0, this.goatStill > 0.9 ? 2.2 : 6, dt);
    this.sampleBack(goat.x, goat.z, 0.3, tmpA, tmpB);
    const goatYaw = Math.atan2(tmpB.x, tmpB.z);
    for (const c of this.companions) {
      const flyer = c.model.kind === 'flyer';
      let tx = c.feet.x;
      let tz = c.feet.z;
      let ty: number;
      let follow = 6;
      let faceX = goat.x;
      let faceZ = goat.z;
      let faceYaw: number | null = null;
      let scaleK = 1;
      let pedestal = false;
      let lean = 0;
      if (c.stage) {
        tx = c.stage.x;
        tz = c.stage.z;
        ty = floor(tx, tz) + (flyer ? 0.9 : 0);
        follow = 7;
      } else if (c.status === 'idle') {
        if (flyer) {
          const a = time * 0.55 + c.index;
          tx = c.homeX + Math.cos(a) * 0.7;
          tz = c.homeZ + Math.sin(a) * 0.7;
          ty = floor(c.homeX, c.homeZ) + 1.45 + Math.sin(time * 1.3) * 0.15;
          faceYaw = Math.atan2(-Math.sin(a), Math.cos(a));
          follow = 4;
        } else {
          tx = c.homeX;
          tz = c.homeZ;
          ty = floor(tx, tz) + 0.06;
          follow = 3;
          pedestal = true;
          const near = Math.hypot(goat.x - tx, goat.z - tz) < 6.5;
          if (!near) faceYaw = c.homeYaw + Math.sin(time * 0.4 + c.index) * 0.55;
        }
      } else if (c.status === 'chase') {
        c.chaseT += dt;
        const isl = c.bounds;
        const speed = Math.max(0.55, 3.4 * (1 - c.chaseT / 5)); // decelerates so tap-to-move always wins
        if (Math.hypot(c.chaseTx - c.feet.x, c.chaseTz - c.feet.z) < 0.3) {
          // a fresh spot on the islet, preferring ones away from the goat
          let bx = c.feet.x;
          let bz = c.feet.z;
          let bd = -1;
          for (let k = 0; k < 6; k++) {
            const a = Math.random() * Math.PI * 2;
            const r = Math.sqrt(Math.random()) * isl.r * 0.82;
            const x = isl.cx + Math.cos(a) * r;
            const z = isl.cz + Math.sin(a) * r;
            const d = Math.hypot(x - goat.x, z - goat.z);
            if (d > bd) {
              bd = d;
              bx = x;
              bz = z;
            }
          }
          c.chaseTx = bx;
          c.chaseTz = bz;
        }
        tmpV.set(c.chaseTx - c.feet.x, 0, c.chaseTz - c.feet.z);
        const len = tmpV.length();
        if (len > 1e-4) tmpV.multiplyScalar(Math.min(len, speed * dt) / len);
        tx = c.feet.x + tmpV.x;
        tz = c.feet.z + tmpV.z;
        ty = floor(tx, tz) + (flyer ? 1.1 : 0);
        follow = 60;
        // hop over props on the way (lantern stalls, drums, basins…)
        let near = 0;
        for (const pr of HOP_PROPS) {
          const d = Math.hypot(pr.x - tx, pr.z - tz) - pr.r;
          if (d < 0.45) near = Math.max(near, 1 - Math.max(d, 0) / 0.45);
        }
        c.hopLift = damp(c.hopLift, near, 10, dt);
        c.footT -= dt;
        if (c.footT <= 0 && this.onFootprint) {
          c.footT = 0.3;
          this.onFootprint(tmpV2.set(c.feet.x, ground(c.feet.x, c.feet.z) + 0.05, c.feet.z));
        }
      } else if (c.status === 'finale' && c.arc) {
        const k = easeInOutCubic(clamp((finaleT - c.arcDelay) / ARC_FLIGHT, 0, 1));
        tx = c.arc.x;
        tz = c.arc.z;
        ty = c.arc.y + Math.sin(k * Math.PI) * 0.9 + (flyer ? Math.sin(time * 1.6) * 0.12 : 0);
        follow = k > 0 ? 3 + k * 9 : 0;
        scaleK = FINALE_SCALE;
        pedestal = !flyer && k > 0.5;
        faceX = this.beamTarget.x || goat.x;
        faceZ = this.beamTarget.z || goat.z;
        if (flyer) faceYaw = Math.PI + Math.sin(time * 0.8) * 0.5;
        if (k >= 1 && c.bowT < 0) c.bowT = 0;
      } else {
        // parade / joining: zig-zag formation along the goat's breadcrumb trail
        const slot = this.slots.get(c.def.id) ?? { dist: 1.5, lat: 0 };
        this.sampleBack(goat.x, goat.z, slot.dist, tmpV, tmpV2);
        scaleK = PARADE_SCALE;
        if (flyer) {
          const w = time * 0.9;
          tx = tmpV.x + tmpV2.z * Math.sin(w) * 1.25 + tmpV2.x * Math.sin(2 * w) * 0.45;
          tz = tmpV.z - tmpV2.x * Math.sin(w) * 1.25 + tmpV2.z * Math.sin(2 * w) * 0.45;
          ty = floor(tmpV.x, tmpV.z) + 1.95 + Math.sin(time * 1.8) * 0.22;
          follow = 4;
        } else {
          tx = tmpV.x + tmpV2.z * slot.lat;
          tz = tmpV.z - tmpV2.x * slot.lat;
          const gs = this.gatherSlot.get(c.def.id);
          if (this.gather > 0.01 && gs !== undefined && c.status === 'parade') {
            const [gr, ga] = GATHER[gs];
            const a = goatYaw + (ga * Math.PI) / 180;
            tx += (goat.x + Math.sin(a) * gr - tx) * this.gather;
            tz += (goat.z + Math.cos(a) * gr - tz) * this.gather;
            if (this.gather > 0.5) {
              faceX = camera.position.x;
              faceZ = camera.position.z;
            }
          }
          const s = sample(tx, tz);
          if (!s.valid) {
            tx = s.clampedX;
            tz = s.clampedZ;
          }
          ty = floor(tx, tz);
          follow = c.status === 'joining' ? 3.2 : 8;
        }
        if (c.status === 'joining' && Math.hypot(tx - c.feet.x, tz - c.feet.z) < 0.3) c.status = 'parade';
      }

      // move + gait
      const ox = c.feet.x;
      const oz = c.feet.z;
      const kf = 1 - Math.exp(-follow * dt);
      c.feet.x += (tx - c.feet.x) * kf;
      c.feet.z += (tz - c.feet.z) * kf;
      c.feet.y += (ty - c.feet.y) * Math.min(1, kf * 1.3 + (c.status === 'chase' ? 1 : 0));
      const mdx = c.feet.x - ox;
      const mdz = c.feet.z - oz;
      const speed = dt > 1e-4 ? Math.hypot(mdx, mdz) / dt : 0;
      c.gait = damp(c.gait, clamp(speed / 1.7, 0, 1), 8, dt);
      c.phase += dt * (5.2 + Math.min(speed, 5) * 2.6) * (c.model.kind === 'small' ? 1.2 : 1);

      // facing: travel direction while moving, else the goat / an idle look-around
      let want = faceYaw ?? Math.atan2(faceX - c.feet.x, faceZ - c.feet.z);
      if (speed > 0.35 && !(c.status === 'finale' && !flyer)) want = Math.atan2(mdx, mdz);
      const dYaw = angleTo(c.yaw, want);
      c.yaw += dYaw * (1 - Math.exp(-8 * dt));
      lean = clamp(dYaw, -1, 1) * 0.18 * c.gait;

      // bow: one deep nod, then a gentle held bow in the finale
      if (c.bowT >= 0) {
        c.bowT += dt;
        const p = c.bowT / 1.1;
        c.bow = p < 1 ? Math.sin(p * Math.PI) * 0.6 : c.status === 'finale' ? 0.14 : 0;
        if (p >= 1 && c.status !== 'finale') c.bowT = -1;
      } else c.bow = damp(c.bow, 0, 6, dt);

      // joy hop (tap / cheer)
      let jump = 0;
      let spin = 0;
      if (c.jumpT >= 0) {
        c.jumpT += dt;
        const p = c.jumpT / 0.62;
        if (p >= 1) c.jumpT = -1;
        else {
          jump = Math.sin(p * Math.PI) * 0.55;
          if (c.model.kind === 'small') spin = p * Math.PI * 2;
        }
      }
      const hop = c.model.kind === 'small' ? Math.abs(Math.sin(c.phase)) * 0.1 * c.gait : Math.abs(Math.sin(c.phase)) * 0.035 * c.gait;
      c.scale = damp(c.scale, c.model.size * scaleK, 5, dt);
      const s = c.scale * this.vis;
      const lift = (pedestal ? 0.07 * s : 0) + (c.status === 'chase' ? c.hopLift * 0.55 : 0);
      if (c.status !== 'chase') c.hopLift = 0;
      c.mesh.position.set(c.feet.x + c.nudge.x, c.feet.y + hop + jump + lift, c.feet.z + c.nudge.z);
      tmpE.set(c.bow * 0.22, c.yaw + spin, lean);
      c.mesh.quaternion.setFromEuler(tmpE);
      c.mesh.scale.setScalar(Math.max(s, 1e-4));
      c.pos.set(c.feet.x, c.feet.y + hop + jump + lift + c.model.centerY * s, c.feet.z);

      // rig uniforms
      const u = c.u;
      u.uTime.value = time + c.index * 1.7;
      u.uPhase.value = c.phase;
      u.uGait.value = c.gait;
      const happy = c.jumpT >= 0 ? 1 : 0;
      const nearGoat = Math.hypot(goat.x - c.feet.x, goat.z - c.feet.z) < 2.6 ? 1 : 0;
      u.uWag.value = 0.14 + 0.3 * c.gait + 0.45 * happy + (c.def.id === 'tuat' ? 0.3 * nearGoat : 0);
      const peck = c.def.id === 'dau' && c.gait < 0.2 ? Math.pow(Math.max(0, Math.sin(time * 1.4 + c.index)), 10) * 0.7 : 0;
      u.uNod.value = c.bow * 1.1 + peck - happy * 0.25;
      c.earT -= dt;
      if (c.earT <= 0) c.earT = 1.6 + ((c.index * 7919 + Math.floor(time)) % 13) * 0.25;
      u.uEar.value = c.earT < 0.28 ? 0.35 : 0.04 * c.gait;
      u.uArm.value = happy * 0.9 + (c.status === 'idle' ? 0.12 + Math.sin(time * 1.2 + c.index) * 0.08 : 0);
      u.uSerp.value = c.def.id === 'thin' ? 1 + c.gait * 0.6 : c.def.id === 'ti' ? 0.55 + c.gait * 1.3 : 0;
      const unmet = c.status === 'idle' && !c.stage;
      u.uRim.value = c.status === 'finale' ? 0.85 : unmet ? 0.6 + 0.2 * Math.sin(time * 3 + c.index) : 0.45;

      // shadow, pedestal, beacon
      const gy = ground(c.feet.x, c.feet.z) - 0.05;
      const airborne = c.mesh.position.y - gy;
      const shadowS = (c.model.kind === 'quad' ? 1.0 : 0.72) * s * clamp(1.1 - airborne * 0.25, 0.35, 1);
      if (c.status === 'finale' && airborne > 0.5) this.shadows.setMatrixAt(c.index, ZERO);
      else this.shadows.setMatrixAt(c.index, tmpM.compose(tmpV.set(c.feet.x, gy + 0.03, c.feet.z), tmpQ.identity(), tmpS.set(shadowS, 1, shadowS)));
      if (pedestal) this.pedestals.setMatrixAt(c.index, tmpM.compose(tmpV.set(c.feet.x, c.feet.y + lift * 0.4, c.feet.z), tmpQ.identity(), tmpS.setScalar(0.85 * s)));
      else this.pedestals.setMatrixAt(c.index, ZERO);
      if (unmet) {
        const pulse = 1 + 0.12 * Math.sin(time * 3 + c.index);
        this.beacons.setMatrixAt(c.index, tmpM.compose(tmpV.set(c.feet.x, gy + 0.07, c.feet.z), tmpQ.identity(), tmpS.setScalar(pulse * this.vis * (flyer ? 1.2 : 1))));
      } else this.beacons.setMatrixAt(c.index, ZERO);
    }
    this.shadows.instanceMatrix.needsUpdate = true;
    this.pedestals.instanceMatrix.needsUpdate = true;
    this.beacons.instanceMatrix.needsUpdate = true;
    this.updateBeams(dt, camera);
  }

  /** Eleven camera-facing streaks from the companions into the goat's horns (~1.6 s). */
  private updateBeams(dt: number, camera: THREE.Camera): void {
    if (this.beamT < 0) {
      this.beams.visible = false;
      return;
    }
    this.beamT += dt;
    const head = clamp(this.beamT / 0.4, 0, 1);
    const fade = 1 - clamp((this.beamT - 0.95) / 0.65, 0, 1);
    if (fade <= 0) {
      this.beamT = -1;
      this.beams.visible = false;
      return;
    }
    this.beams.visible = true;
    this.beams.material.uniforms.uHead.value = head * 1.05;
    this.beams.material.uniforms.uFade.value = fade;
    const p = this.beamPos;
    for (const c of this.companions) {
      const o = c.index * 12;
      // only companions that have landed on their place in the arc send a beam
      if (c.status !== 'finale' || !c.arc || Math.hypot(c.feet.x - c.arc.x, c.feet.z - c.arc.z) > 0.45) {
        p.fill(0, o, o + 12);
        continue;
      }
      tmpA.copy(c.pos);
      tmpB.copy(this.beamTarget);
      tmpV.subVectors(tmpB, tmpA);
      tmpV2.copy(camera.position).sub(tmpA);
      tmpSide.crossVectors(tmpV, tmpV2).normalize();
      const w0 = 0.11;
      const w1 = 0.045;
      p.set([tmpA.x - tmpSide.x * w0, tmpA.y - tmpSide.y * w0, tmpA.z - tmpSide.z * w0], o);
      p.set([tmpA.x + tmpSide.x * w0, tmpA.y + tmpSide.y * w0, tmpA.z + tmpSide.z * w0], o + 3);
      p.set([tmpB.x - tmpSide.x * w1, tmpB.y - tmpSide.y * w1, tmpB.z - tmpSide.z * w1], o + 6);
      p.set([tmpB.x + tmpSide.x * w1, tmpB.y + tmpSide.y * w1, tmpB.z + tmpSide.z * w1], o + 9);
    }
    this.beams.geometry.attributes.position.needsUpdate = true;
  }

  /** Ids in parade order (Ngọ first). */
  get paradeOrder(): readonly CompanionId[] {
    return this.order;
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.group.removeFromParent();
  }
}

export type { ZodiacId };
