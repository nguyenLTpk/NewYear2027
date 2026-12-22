import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ISLAND_TOP, PALETTE } from '../core/config';
import { clamp, easeInOutCubic, fbm3, mulberry32 } from '../core/math';
import { BRIDGE_HALF_W, BRIDGES, DAIS, ISLETS, ISLET_PROPS, archHeight, isletOf, type Dir } from '../core/worldLayout';
import { lathe, taperedTube } from './geom';

/** Bollard heads before the goat passes: a soft amber glaze (they flare gold once lit). */
const LAMP_UNLIT = '#a86428';

/**
 * Layer for props drawn by the main camera only (skipped by the lake reflection). The islet rock,
 * moss caps, bridge decks and cloud puffs stay reflected — they carry the silhouette in the lake.
 */
export const NO_REFLECT_LAYER = 1;

const tmpM = new THREE.Matrix4();
const tmpP = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpS = new THREE.Vector3();
const tmpE = new THREE.Euler();
const tmpC = new THREE.Color();

function tint(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation): THREE.BufferGeometry {
  const c = new THREE.Color(color);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/** Merge geometries after normalising them to non-indexed position/normal/color (uv dropped). */
function mergeColored(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepared = parts.map((g) => {
    const ni = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(ni.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') ni.deleteAttribute(k);
    return ni;
  });
  const merged = mergeGeometries(prepared);
  parts.forEach((g) => g.dispose());
  prepared.forEach((g) => g.dispose());
  return merged;
}

function noLayer(obj: THREE.Object3D): THREE.Object3D {
  obj.layers.set(NO_REFLECT_LAYER);
  return obj;
}

/* ────────────────────────────── islet base ────────────────────────────── */

function isletRockGeometry(): THREE.BufferGeometry {
  const k = ISLETS[0].r / 3.3;
  const profile: Array<[number, number]> = [
    [0.0, -3.0], [0.25, -2.85], [0.6, -2.5], [1.05, -2.1], [1.5, -1.55], [1.95, -1.05], [2.3, -0.62], [2.6, -0.3], [2.75, -0.1], [2.68, 0.0],
  ].map(([r, y]) => [r * k * 1.22, y * 0.62 + ISLAND_TOP] as [number, number]);
  const g = lathe(profile, 48);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const dark = new THREE.Color('#1d2430');
  const light = new THREE.Color('#3c475a');
  const warm = new THREE.Color('#4a3d36');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r > 0.02) {
      const a = Math.atan2(z, x);
      const n = fbm3(Math.cos(a) * 1.4 + 9, y * 1.3, Math.sin(a) * 1.4, 4);
      const s = 1 + (n - 0.5) * 0.3;
      pos.setXYZ(i, x * s, y, z * s);
    }
    const yy = y - ISLAND_TOP;
    const band = 0.5 + 0.5 * Math.sin(yy * 7 + fbm3(x, yy * 3, z) * 5);
    tmpC.copy(dark).lerp(light, band * 0.85);
    if (fbm3(x * 0.9, yy * 3, z * 0.9) > 0.62) tmpC.lerp(warm, 0.5);
    tmpC.multiplyScalar(0.55 + 0.45 * clamp((yy + 2.2) / 2.0, 0, 1));
    colors.set([tmpC.r, tmpC.g, tmpC.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

function mossCapGeometry(r: number): THREE.BufferGeometry {
  const g = lathe(
    [
      [r * 0.99, ISLAND_TOP - 0.14], [r * 1.02, ISLAND_TOP - 0.07], [r, ISLAND_TOP], [r * 0.9, ISLAND_TOP + 0.03],
      [r * 0.65, ISLAND_TOP + 0.06], [r * 0.32, ISLAND_TOP + 0.08], [0, ISLAND_TOP + 0.09],
    ],
    56,
  );
  const pos = g.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const a = new THREE.Color('#1c5137');
  const b = new THREE.Color('#3d8a55');
  for (let i = 0; i < pos.count; i++) {
    const n = fbm3(pos.getX(i) * 1.4 + 3, 0, pos.getZ(i) * 1.4);
    tmpC.copy(a).lerp(b, n);
    col.set([tmpC.r, tmpC.g, tmpC.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/* ────────────────────────────── bridges ────────────────────────────── */

const DECK_EXTEND = 0.3;

/** Curved lacquer-gold deck slab following each bridge's cosine arch (all four merged). */
function deckGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const hw = BRIDGE_HALF_W * 0.94;
  const thick = 0.14;
  for (const b of BRIDGES) {
    const seg = 22;
    const pos: number[] = [];
    const idx: number[] = [];
    const nx = -b.uz;
    const nz = b.ux;
    for (let i = 0; i <= seg; i++) {
      const t = -DECK_EXTEND + (i / seg) * (b.len + DECK_EXTEND * 2);
      const cx = b.ax + b.ux * t;
      const cz = b.az + b.uz * t;
      const y = ISLAND_TOP + 0.06 + archHeight(b, t);
      // cross-section: top-left, top-right, bottom-right, bottom-left (slightly tapered underside)
      pos.push(cx + nx * hw, y, cz + nz * hw);
      pos.push(cx - nx * hw, y, cz - nz * hw);
      pos.push(cx - nx * hw * 0.86, y - thick, cz - nz * hw * 0.86);
      pos.push(cx + nx * hw * 0.86, y - thick, cz + nz * hw * 0.86);
    }
    for (let i = 0; i < seg; i++) {
      const a = i * 4;
      const c = a + 4;
      for (let k = 0; k < 4; k++) {
        const k2 = (k + 1) % 4;
        idx.push(a + k, c + k, a + k2, a + k2, c + k, c + k2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    parts.push(g);
  }
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

interface Bollard {
  x: number;
  z: number;
  y: number;
  lit: number;
  target: number;
}

/* ────────────────────────────── controller ────────────────────────────── */

export class Archipelago {
  /** Top-level group: `root` sinks/rises with visibility; `fx` holds absolute-space markers. */
  readonly group = new THREE.Group();
  private root = new THREE.Group();
  private fx = new THREE.Group();
  private vis = 0;
  private visTarget = 0;
  private bollards: Bollard[] = [];
  private lamps!: THREE.InstancedMesh;
  private lampsDirty = true;
  private petals!: THREE.InstancedMesh;
  private petalData: Float32Array;
  private flame!: THREE.Sprite;
  private beacon!: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>;
  private dais!: THREE.Mesh<THREE.CircleGeometry, THREE.ShaderMaterial>;
  private marker!: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private arrow!: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private beaconOn = 0;
  private beaconTarget = 0;
  private daisOn = 0;
  private daisTarget = 0;
  private markerAge = 0;
  private disposables: Array<{ dispose(): void }> = [];

  constructor() {
    this.group.add(this.root, this.fx);
    const rand = mulberry32(8127);
    this.petalData = new Float32Array(36 * 5);
    this.buildIslets(rand);
    this.buildBridges(rand);
    this.buildProps(rand);
    this.buildFx();
    this.root.visible = false;
  }

  private track<T extends { dispose(): void }>(x: T): T {
    this.disposables.push(x);
    return x;
  }

  private buildIslets(rand: () => number): void {
    const rockMat = this.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93 }));
    const mossMat = this.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
    const rock = new THREE.InstancedMesh(this.track(isletRockGeometry()), rockMat, ISLETS.length);
    const moss = new THREE.InstancedMesh(this.track(mossCapGeometry(ISLETS[0].r)), mossMat, ISLETS.length);
    ISLETS.forEach((i, k) => {
      tmpM.compose(tmpP.set(i.cx, 0, i.cz), tmpQ.setFromEuler(tmpE.set(0, k * 1.7, 0)), tmpS.set(1, 1, 1));
      rock.setMatrixAt(k, tmpM);
      moss.setMatrixAt(k, tmpM);
    });
    this.root.add(rock, moss);

    // rim pebbles (instanced, main camera only)
    const pebbleGeo = this.track(new THREE.IcosahedronGeometry(1, 1));
    const pebbles = new THREE.InstancedMesh(pebbleGeo, this.track(new THREE.MeshStandardMaterial({ color: '#4a5566', roughness: 0.9, flatShading: true })), ISLETS.length * 16);
    let n = 0;
    for (const i of ISLETS) {
      for (let j = 0; j < 16; j++) {
        const a = (j / 16) * Math.PI * 2 + rand() * 0.2;
        const r = i.r * (0.9 + rand() * 0.08);
        const s = 0.08 + rand() * 0.14;
        tmpM.compose(tmpP.set(i.cx + Math.cos(a) * r, ISLAND_TOP + 0.02, i.cz + Math.sin(a) * r), tmpQ.setFromEuler(tmpE.set(rand() * 3, rand() * 3, rand() * 3)), tmpS.set(s * 1.4, s * 0.7, s));
        pebbles.setMatrixAt(n++, tmpM);
      }
    }
    this.root.add(noLayer(pebbles));
  }

  private buildBridges(rand: () => number): void {
    const deckMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#ead08e', metalness: 0.35, roughness: 0.42, emissive: new THREE.Color('#6a4512'), emissiveIntensity: 0.35 }),
    );
    this.root.add(new THREE.Mesh(this.track(deckGeometry()), deckMat));

    // golden cloud puffs under and along the decks
    const puffGeo = this.track(new THREE.IcosahedronGeometry(1, 2));
    const puffMat = this.track(new THREE.MeshStandardMaterial({ color: '#fff4e0', roughness: 0.85, emissive: new THREE.Color('#b8893a'), emissiveIntensity: 0.32 }));
    const puffsPer = 9;
    const puffs = new THREE.InstancedMesh(puffGeo, puffMat, BRIDGES.length * puffsPer * 2);
    let n = 0;
    for (const b of BRIDGES) {
      for (let i = 0; i < puffsPer; i++) {
        const t = ((i + 0.5) / puffsPer) * b.len;
        for (const side of [-1, 1]) {
          const lat = side * (BRIDGE_HALF_W * 0.7 + rand() * 0.15);
          const y = ISLAND_TOP - 0.1 + archHeight(b, t) - rand() * 0.12;
          const s = 0.24 + rand() * 0.16;
          tmpM.compose(tmpP.set(b.ax + b.ux * t - b.uz * lat, y, b.az + b.uz * t + b.ux * lat), tmpQ.identity(), tmpS.set(s * 1.4, s * 0.75, s * 1.2));
          puffs.setMatrixAt(n++, tmpM);
        }
      }
    }
    this.root.add(puffs);

    // lantern bollards on both sides (main camera only); heads light up as the goat trots past
    const postGeo = this.track(lathe([[0, 0], [0.06, 0], [0.06, 0.03], [0.035, 0.05], [0.03, 0.34], [0.05, 0.36], [0, 0.37]], 8));
    const headGeo = this.track(lathe([[0, 0.36], [0.055, 0.38], [0.075, 0.43], [0.07, 0.49], [0.04, 0.52], [0, 0.53]], 10));
    for (const b of BRIDGES) {
      const count = Math.floor(b.len / 0.55);
      for (let i = 0; i <= count; i++) {
        const t = 0.15 + (i / count) * (b.len - 0.3);
        for (const side of [-1, 1]) {
          const lat = side * (BRIDGE_HALF_W - 0.1);
          this.bollards.push({ x: b.ax + b.ux * t - b.uz * lat, z: b.az + b.uz * t + b.ux * lat, y: ISLAND_TOP + 0.06 + archHeight(b, t), lit: 0, target: 0 });
        }
      }
    }
    const posts = new THREE.InstancedMesh(postGeo, this.track(new THREE.MeshStandardMaterial({ color: PALETTE.gold, metalness: 0.9, roughness: 0.3 })), this.bollards.length);
    this.lamps = new THREE.InstancedMesh(headGeo, this.track(new THREE.MeshBasicMaterial({ color: '#ffffff' })), this.bollards.length);
    this.bollards.forEach((bl, i) => {
      tmpM.compose(tmpP.set(bl.x, bl.y, bl.z), tmpQ.identity(), tmpS.set(1, 1, 1));
      posts.setMatrixAt(i, tmpM);
      this.lamps.setMatrixAt(i, tmpM);
      this.lamps.setColorAt(i, tmpC.set(LAMP_UNLIT));
    });
    this.root.add(noLayer(posts), noLayer(this.lamps));
  }

  private buildProps(rand: () => number): void {
    const place = (dir: Dir, kind: string, fn: (x: number, z: number, i: number) => void) => {
      const isl = isletOf(dir);
      ISLET_PROPS[dir].filter((p) => p.kind === kind).forEach((p, i) => fn(isl.cx + p.x, isl.cz + p.z, i));
    };

    /* E — Vườn Đào Tam Hợp: blossom trees + drifting petals */
    const trunks: THREE.BufferGeometry[] = [];
    const blossomSpots: Array<[number, number, number]> = [];
    place('E', 'tree', (x, z, i) => {
      const lean = (i - 1) * 0.25;
      const c = new THREE.CatmullRomCurve3([
        new THREE.Vector3(x, ISLAND_TOP, z),
        new THREE.Vector3(x + lean * 0.4, ISLAND_TOP + 0.6, z + 0.05),
        new THREE.Vector3(x + lean, ISLAND_TOP + 1.25, z - 0.1),
      ]);
      trunks.push(taperedTube(c, 10, 7, 0.11, 0.035));
      for (let k = 0; k < 16; k++) {
        const a = rand() * Math.PI * 2;
        const r = 0.2 + rand() * 0.45;
        blossomSpots.push([x + lean + Math.cos(a) * r, ISLAND_TOP + 1.15 + rand() * 0.5, z - 0.1 + Math.sin(a) * r]);
      }
    });
    this.root.add(noLayer(new THREE.Mesh(this.track(mergeGeometries(trunks)), this.track(new THREE.MeshStandardMaterial({ color: '#4a2f25', roughness: 0.85 })))));
    trunks.forEach((t) => t.dispose());
    const bloomGeo = this.track(new THREE.IcosahedronGeometry(1, 1));
    const bloomMat = this.track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6, emissive: new THREE.Color('#5a2030'), emissiveIntensity: 0.4 }));
    const blooms = new THREE.InstancedMesh(bloomGeo, bloomMat, blossomSpots.length);
    blossomSpots.forEach(([x, y, z], i) => {
      const s = 0.13 + rand() * 0.1;
      blooms.setMatrixAt(i, tmpM.compose(tmpP.set(x, y, z), tmpQ.identity(), tmpS.setScalar(s)));
      blooms.setColorAt(i, tmpC.set(rand() < 0.75 ? (rand() < 0.5 ? PALETTE.daoA : PALETTE.daoB) : PALETTE.gold));
    });
    this.root.add(noLayer(blooms));
    const petalGeo = this.track(new THREE.PlaneGeometry(0.09, 0.06));
    this.petals = new THREE.InstancedMesh(petalGeo, this.track(new THREE.MeshBasicMaterial({ color: '#ffb6cb', side: THREE.DoubleSide })), 36);
    this.petals.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < 36; i++) this.petalData.set([rand() * Math.PI * 2, 0.4 + rand() * 1.9, rand() * 2.2, 0.3 + rand() * 0.5, rand() * 6.28], i * 5);
    this.root.add(noLayer(this.petals));

    /* N — Lôi Đài Đấu Sừng: lacquer arena ring + four drums */
    const isN = isletOf('N');
    const ring = lathe([[1.15, ISLAND_TOP + 0.06], [1.6, ISLAND_TOP + 0.06], [1.62, ISLAND_TOP + 0.13], [1.13, ISLAND_TOP + 0.13]], 48);
    const ringMesh = new THREE.Mesh(this.track(ring), this.track(new THREE.MeshStandardMaterial({ color: '#9a1b22', roughness: 0.35, metalness: 0.2, emissive: new THREE.Color('#3a0508'), emissiveIntensity: 0.4 })));
    ringMesh.position.set(isN.cx, 0, isN.cz - 0.1);
    const ringGold = new THREE.Mesh(this.track(new THREE.TorusGeometry(1.38, 0.025, 6, 64).rotateX(Math.PI / 2)), this.track(new THREE.MeshStandardMaterial({ color: PALETTE.gold, metalness: 1, roughness: 0.25 })));
    ringGold.position.set(isN.cx, ISLAND_TOP + 0.14, isN.cz - 0.1);
    this.root.add(ringMesh, noLayer(ringGold));
    const drumParts = [
      tint(lathe([[0.0, 0.0], [0.2, 0.0], [0.24, 0.12], [0.25, 0.24], [0.24, 0.36], [0.2, 0.48], [0, 0.48]], 20), '#b5161d'),
      tint(new THREE.CylinderGeometry(0.205, 0.205, 0.02, 20).translate(0, 0.49, 0), '#f3e3c0'),
      tint(new THREE.TorusGeometry(0.245, 0.018, 5, 20).rotateX(Math.PI / 2).translate(0, 0.24, 0), PALETTE.gold),
      ...[0, 1, 2].map((k) => tint(new THREE.CylinderGeometry(0.02, 0.02, 0.32).rotateZ(0.25).rotateY((k / 3) * Math.PI * 2).translate(Math.cos((k / 3) * Math.PI * 2) * 0.17, -0.12, Math.sin((k / 3) * Math.PI * 2) * 0.17), '#4a2f25')),
    ];
    const drumGeo = this.track(mergeColored(drumParts).translate(0, 0.28, 0));
    const drumCount = ISLET_PROPS.N.length;
    const drums = new THREE.InstancedMesh(drumGeo, this.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 })), drumCount);
    place('N', 'drum', (x, z, i) => drums.setMatrixAt(i, tmpM.compose(tmpP.set(x, ISLAND_TOP + 0.02, z), tmpQ.setFromEuler(tmpE.set(0, i, 0)), tmpS.setScalar(i < 2 ? 1 : 0.8))));
    this.root.add(noLayer(drums));

    /* W — Chợ Đèn Đầu Xuân: lantern stalls + jade basin */
    const stallParts = [
      ...[[-0.32, -0.22], [0.32, -0.22], [-0.32, 0.22], [0.32, 0.22]].map(([x, z]) => tint(new THREE.CylinderGeometry(0.025, 0.03, 0.9, 6).translate(x, 0.45, z), '#6a1a1a')),
      tint(new THREE.BoxGeometry(0.72, 0.28, 0.42).translate(0, 0.14, 0), '#7a4a2a'),
      tint(new THREE.ConeGeometry(0.6, 0.32, 4).rotateY(Math.PI / 4).translate(0, 1.05, 0), '#c8282b'),
      tint(new THREE.TorusGeometry(0.43, 0.018, 4, 4).rotateX(Math.PI / 2).rotateY(Math.PI / 4).translate(0, 0.9, 0), PALETTE.gold),
    ];
    const stallGeo = this.track(mergeColored(stallParts));
    const stallSpots = ISLET_PROPS.W.filter((p) => p.kind === 'stall');
    const stalls = new THREE.InstancedMesh(stallGeo, this.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })), stallSpots.length);
    const hangGeo = this.track(lathe([[0, -0.09], [0.05, -0.07], [0.065, 0], [0.05, 0.07], [0, 0.09]], 10));
    const hang = new THREE.InstancedMesh(hangGeo, this.track(new THREE.MeshBasicMaterial({ color: '#ffffff' })), stallSpots.length * 3);
    const isW = isletOf('W');
    let h = 0;
    place('W', 'stall', (x, z, i) => {
      const yaw = Math.atan2(isW.cx - x, isW.cz - z);
      stalls.setMatrixAt(i, tmpM.compose(tmpP.set(x, ISLAND_TOP + 0.04, z), tmpQ.setFromEuler(tmpE.set(0, yaw, 0)), tmpS.setScalar(1)));
      for (let k = -1; k <= 1; k++) {
        const ox = Math.cos(yaw) * k * 0.26;
        const oz = -Math.sin(yaw) * k * 0.26;
        hang.setMatrixAt(h, tmpM.compose(tmpP.set(x + ox, ISLAND_TOP + 0.74, z + oz), tmpQ.identity(), tmpS.setScalar(1)));
        hang.setColorAt(h++, tmpC.set(k === 0 ? '#ffd27a' : '#ff6a4a').multiplyScalar(1.6));
      }
    });
    this.root.add(noLayer(stalls), noLayer(hang));
    place('W', 'basin', (x, z) => {
      const basin = new THREE.Mesh(
        this.track(lathe([[0, 0], [0.32, 0], [0.42, 0.12], [0.46, 0.26], [0.4, 0.27], [0.34, 0.16], [0, 0.16]], 28)),
        this.track(new THREE.MeshStandardMaterial({ color: '#3f9e7c', roughness: 0.22, metalness: 0.1, emissive: new THREE.Color('#0d3a2c'), emissiveIntensity: 0.5 })),
      );
      basin.position.set(x, ISLAND_TOP + 0.04, z);
      const water = new THREE.Mesh(this.track(new THREE.CircleGeometry(0.36, 28).rotateX(-Math.PI / 2)), this.track(new THREE.MeshBasicMaterial({ color: new THREE.Color(PALETTE.celestial).multiplyScalar(0.9) })));
      water.position.set(x, ISLAND_TOP + 0.26, z);
      this.root.add(noLayer(basin), noLayer(water));
    });

    /* S — Trạm Truyền Xuân: brazier with the spring flame + two banner posts */
    const isS = isletOf('S');
    place('S', 'brazier', (x, z) => {
      const brazier = new THREE.Mesh(
        this.track(lathe([[0, 0], [0.18, 0], [0.1, 0.1], [0.08, 0.42], [0.3, 0.52], [0.34, 0.6], [0.28, 0.62], [0, 0.6]], 24)),
        this.track(new THREE.MeshStandardMaterial({ color: PALETTE.gold, metalness: 1, roughness: 0.28 })),
      );
      brazier.position.set(x, ISLAND_TOP + 0.04, z);
      this.root.add(noLayer(brazier));
      this.flame = new THREE.Sprite(this.track(new THREE.SpriteMaterial({ map: this.track(makeFlameTexture()), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })));
      this.flame.position.set(x, ISLAND_TOP + 0.98, z);
      this.flame.scale.set(0.55, 0.85, 1);
      this.root.add(noLayer(this.flame));
    });
    const postParts: THREE.BufferGeometry[] = [];
    place('S', 'post', (x, z) => {
      const lx = x - isS.cx;
      const lz = z - isS.cz;
      postParts.push(tint(new THREE.CylinderGeometry(0.035, 0.045, 1.5, 8).translate(lx, 0.75, lz), '#6a1a1a'));
      postParts.push(tint(new THREE.BoxGeometry(0.34, 0.62, 0.02).translate(lx + (lx > 0 ? -0.19 : 0.19), 1.08, lz), '#c8282b'));
      postParts.push(tint(new THREE.SphereGeometry(0.06, 8, 6).translate(lx, 1.52, lz), PALETTE.gold));
    });
    const posts = new THREE.Mesh(this.track(mergeColored(postParts)), this.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide })));
    posts.position.set(isS.cx, ISLAND_TOP + 0.04, isS.cz);
    this.root.add(noLayer(posts));
  }

  private buildFx(): void {
    // gate beacon: soft additive light pillar at Cổng Tam Quan (lives in root: follows the island bob)
    const beaconMat = this.track(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: { uOn: { value: 0 }, uTime: { value: 0 }, uColor: { value: new THREE.Color(PALETTE.gold) } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: /* glsl */ `
          uniform float uOn; uniform float uTime; uniform vec3 uColor; varying vec2 vUv;
          void main() {
            float fade = pow(1.0 - vUv.y, 1.6) * smoothstep(0.0, 0.08, vUv.y + 0.02);
            float flow = 0.75 + 0.25 * sin(vUv.y * 18.0 - uTime * 3.0);
            float a = fade * flow * uOn * 0.55;
            gl_FragColor = vec4(uColor * 1.4, a);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.beacon = new THREE.Mesh(this.track(new THREE.CylinderGeometry(1.0, 1.4, 9, 32, 1, true).translate(0, 4.5, 0)), beaconMat);
    this.beacon.position.set(0, ISLAND_TOP + 0.05, -1.25);
    this.beacon.visible = false;
    this.beacon.frustumCulled = false;

    const daisMat = this.track(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uOn: { value: 0 }, uTime: { value: 0 }, uColor: { value: new THREE.Color(PALETTE.gold) } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: /* glsl */ `
          uniform float uOn; uniform float uTime; uniform vec3 uColor; varying vec2 vUv;
          void main() {
            float d = length(vUv - 0.5) * 2.0;
            float ring = smoothstep(0.08, 0.0, abs(d - 0.82)) + smoothstep(0.05, 0.0, abs(d - 0.55)) * 0.6;
            float disc = smoothstep(1.0, 0.0, d) * 0.35;
            float rays = 0.5 + 0.5 * sin(atan(vUv.y - 0.5, vUv.x - 0.5) * 12.0 + uTime * 1.5);
            float a = (ring + disc * rays) * uOn;
            gl_FragColor = vec4(uColor * 1.3, a);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.dais = new THREE.Mesh(this.track(new THREE.CircleGeometry(1.15, 48).rotateX(-Math.PI / 2)), daisMat);
    this.dais.position.set(DAIS.x, ISLAND_TOP + 0.16, DAIS.z);
    this.dais.visible = false;
    this.root.add(noLayer(this.beacon), noLayer(this.dais));

    // destination lotus ring (absolute space): ring + eight petals
    const parts: THREE.BufferGeometry[] = [new THREE.RingGeometry(0.42, 0.5, 40).rotateX(-Math.PI / 2)];
    for (let i = 0; i < 8; i++) {
      const s = new THREE.Shape();
      s.moveTo(0, 0.52);
      s.quadraticCurveTo(0.12, 0.7, 0, 0.86);
      s.quadraticCurveTo(-0.12, 0.7, 0, 0.52);
      parts.push(new THREE.ShapeGeometry(s, 6).rotateX(-Math.PI / 2).rotateY((i / 8) * Math.PI * 2));
    }
    const lotusGeo = this.track(mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p))));
    parts.forEach((p) => p.dispose());
    this.marker = new THREE.Mesh(lotusGeo, this.track(new THREE.MeshBasicMaterial({ color: new THREE.Color(PALETTE.gold).multiplyScalar(1.4), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })));
    this.marker.visible = false;

    // golden guide chevron circling the goat's feet
    const chev = new THREE.Shape();
    chev.moveTo(0, 0.34);
    chev.lineTo(0.24, 0.0);
    chev.lineTo(0.12, 0.0);
    chev.lineTo(0, 0.17);
    chev.lineTo(-0.12, 0.0);
    chev.lineTo(-0.24, 0.0);
    chev.closePath();
    this.arrow = new THREE.Mesh(this.track(new THREE.ShapeGeometry(chev).rotateX(-Math.PI / 2)), this.track(new THREE.MeshBasicMaterial({ color: new THREE.Color(PALETTE.gold).multiplyScalar(1.5), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })));
    this.arrow.visible = false;
    this.fx.add(noLayer(this.marker), noLayer(this.arrow));
  }

  setVisible(v: boolean): void {
    this.visTarget = v ? 1 : 0;
  }

  get visibility(): number {
    return this.vis;
  }

  /** Warm pillar of light at Cổng Tam Quan once all twelve are gathered. */
  setBeacon(on: boolean): void {
    this.beaconTarget = on ? 1 : 0;
  }

  setDais(on: boolean): void {
    this.daisTarget = on ? 1 : 0;
  }

  /** Pulsing lotus at the tap-to-move destination (null hides it). */
  setMarker(x: number, z: number, groundY: number): void;
  setMarker(off: null): void;
  setMarker(x: number | null, z?: number, groundY?: number): void {
    if (x === null || z === undefined || groundY === undefined) {
      this.marker.visible = false;
      return;
    }
    if (!this.marker.visible) this.markerAge = 0;
    this.marker.visible = true;
    this.marker.position.set(x, groundY + 0.05, z);
  }

  /** Chevron on a ring around the goat pointing at (dirX, dirZ); `on = false` hides it. */
  setArrow(on: boolean, gx = 0, gz = 0, groundY = 0, dirX = 0, dirZ = 1): void {
    this.arrow.visible = on;
    if (!on) return;
    const len = Math.hypot(dirX, dirZ) || 1;
    const ux = dirX / len;
    const uz = dirZ / len;
    this.arrow.position.set(gx + ux * 1.25, groundY + 0.08, gz + uz * 1.25);
    this.arrow.rotation.set(0, Math.atan2(ux, uz), 0);
  }

  /** Lights every bollard within reach of the goat (they stay lit). */
  private lightR = 1.05;

  /** Bollard wake-up radius around the goat (Dậu "Sáng Cầu" widens it). */
  setLightRadius(r: number): void {
    this.lightR = r;
  }

  private lightNear(x: number, z: number): void {
    const r = this.lightR;
    for (const b of this.bollards) {
      if (b.target < 1 && Math.abs(b.x - x) < r + 0.15 && Math.abs(b.z - z) < r + 0.15 && Math.hypot(b.x - x, b.z - z) < r) b.target = 1;
    }
  }

  get litCount(): number {
    return this.bollards.filter((b) => b.target > 0).length;
  }

  update(dt: number, time: number, bobY: number, goat: THREE.Vector3 | null): void {
    this.vis += (this.visTarget - this.vis) * Math.min(1, dt * 1.6);
    if (Math.abs(this.vis - this.visTarget) < 0.002) this.vis = this.visTarget;
    const k = easeInOutCubic(this.vis);
    this.root.visible = this.vis > 0.003;
    this.root.position.y = bobY - (1 - k) * 12;
    this.fx.visible = this.vis > 0.5;
    if (!this.root.visible) return;

    if (goat) this.lightNear(goat.x, goat.z);
    for (let i = 0; i < this.bollards.length; i++) {
      const b = this.bollards[i];
      if (b.lit === b.target && !this.lampsDirty) continue;
      b.lit = Math.min(b.target, b.lit + dt * 3);
      const flicker = b.lit > 0.99 ? 1 : b.lit;
      this.lamps.setColorAt(i, tmpC.set(LAMP_UNLIT).lerp(tmpC2.setRGB(1.7, 1.15, 0.55), flicker));
      this.lampsDirty = true;
    }
    if (this.lampsDirty && this.lamps.instanceColor) {
      this.lamps.instanceColor.needsUpdate = true;
      this.lampsDirty = this.bollards.some((b) => b.lit !== b.target);
    }

    // drifting peach petals around Vườn Đào
    const isE = isletOf('E');
    for (let i = 0; i < 36; i++) {
      const o = i * 5;
      const a = this.petalData[o] + time * this.petalData[o + 3] * 0.4;
      const r = this.petalData[o + 1];
      const y = ISLAND_TOP + 0.3 + ((this.petalData[o + 2] + time * 0.25) % 2.2);
      tmpP.set(isE.cx + Math.cos(a) * r, y, isE.cz + Math.sin(a) * r);
      tmpQ.setFromEuler(tmpE.set(time * 2 + this.petalData[o + 4], time + i, 0));
      this.petals.setMatrixAt(i, tmpM.compose(tmpP, tmpQ, tmpS.setScalar(1)));
    }
    this.petals.instanceMatrix.needsUpdate = true;

    if (this.flame) {
      const f = 1 + Math.sin(time * 9) * 0.06 + Math.sin(time * 13.7) * 0.04;
      this.flame.scale.set(0.55 * f, 0.85 / f, 1);
    }

    this.beaconOn += (this.beaconTarget - this.beaconOn) * Math.min(1, dt * 2);
    this.beacon.visible = this.beaconOn > 0.01;
    this.beacon.material.uniforms.uOn.value = this.beaconOn * (0.8 + 0.2 * Math.sin(time * 2.4));
    this.beacon.material.uniforms.uTime.value = time;
    this.daisOn += (this.daisTarget - this.daisOn) * Math.min(1, dt * 2);
    this.dais.visible = this.daisOn > 0.01;
    this.dais.material.uniforms.uOn.value = this.daisOn;
    this.dais.material.uniforms.uTime.value = time;

    if (this.marker.visible) {
      this.markerAge += dt;
      const p = 1 + Math.sin(this.markerAge * 6) * 0.08;
      this.marker.scale.setScalar(p * Math.min(1, this.markerAge * 5));
      this.marker.rotation.y = this.markerAge * 0.8;
      this.marker.material.opacity = 0.75 + Math.sin(this.markerAge * 6) * 0.2;
    }
    if (this.arrow.visible) (this.arrow.material as THREE.MeshBasicMaterial).opacity = 0.6 + Math.sin(time * 5) * 0.3;
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.group.removeFromParent();
  }
}

const tmpC2 = new THREE.Color();

/** Teardrop flame for the Trạm Truyền Xuân brazier (and the goat's Spring Flame Crest). */
export function makeFlameTexture(): THREE.CanvasTexture {
  const W = 64;
  const H = 96;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  if (ctx) {
    const draw = (scale: number, color0: string, color1: string) => {
      ctx.save();
      ctx.translate(W / 2, H * 0.78);
      ctx.scale(scale, scale);
      const g = ctx.createRadialGradient(0, -8, 2, 0, -14, 34);
      g.addColorStop(0, color0);
      g.addColorStop(1, color1);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, 14);
      ctx.bezierCurveTo(22, 12, 22, -14, 0, -58);
      ctx.bezierCurveTo(-22, -14, -22, 12, 0, 14);
      ctx.fill();
      ctx.restore();
    };
    draw(1, 'rgba(255,170,60,0.95)', 'rgba(255,60,20,0)');
    draw(0.62, 'rgba(255,240,180,1)', 'rgba(255,190,80,0)');
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

