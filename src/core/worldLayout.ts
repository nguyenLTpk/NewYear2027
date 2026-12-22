/**
 * Quần Đảo Rước Xuân — the walkable world, defined analytically (no physics, no floor raycasts).
 * Single source of truth for the central sanctuary, four arched cloud bridges, four themed islets,
 * prop obstacles, the nav clamp and the waypoint router. Heights are offsets above the island
 * ground (add `world.islandTopY() + 0.1` for the goat's feet).
 */

export type Dir = 'E' | 'N' | 'W' | 'S';
export type ZoneId = 'center' | `bridge-${Dir}` | `islet-${Dir}`;

export interface NavSample {
  valid: boolean;
  /** Ground offset above the island top (bridge arch height; 0 on islands). */
  y: number;
  zone: ZoneId;
  clampedX: number;
  clampedZ: number;
}

export interface XZ {
  x: number;
  z: number;
}

export interface Islet {
  dir: Dir;
  name: string;
  cx: number;
  cz: number;
  /** Visual radius of the moss cap. */
  r: number;
  /** Walkable radius for the goat's centre. */
  walkR: number;
}

export interface Bridge {
  dir: Dir;
  /** Centre-island end (on the sanctuary rim). */
  ax: number;
  az: number;
  /** Islet end (on the islet rim). */
  bx: number;
  bz: number;
  /** Unit direction a → b and length. */
  ux: number;
  uz: number;
  len: number;
}

export interface Obstacle {
  x: number;
  z: number;
  r: number;
  /** Optional segment obstacle: second end point (capsule). */
  x2?: number;
  z2?: number;
}

/** Goat body radius used for clamping against edges and props. */
export const GOAT_NAV_RADIUS = 0.32;
export const CENTER_WALK_R = 2.95;
export const ISLET_DIST = 8.2;
export const ISLET_R = 2.45;
export const ISLET_WALK_R = 2.0;
export const BRIDGE_HALF_W = 0.78;
/** Walkable half-width on the deck (the rest is bollards and cloud trim). */
export const BRIDGE_WALK_HALF = 0.5;
export const BRIDGE_ARCH = 0.6;
/** Deck corridors reach this far into the islands so the transition is seamless. */
const BRIDGE_OVERLAP = 0.55;

/** Spawn point and the finale dais in front of Cổng Tam Quan. */
export const PARADE_SPAWN: XZ = { x: 0, z: 1.7 };
export const DAIS: XZ = { x: 0, z: -0.55 };
/** Plaza hub in front of the gate: routes between bridges pass through here when a straight line is blocked. */
const HUB: XZ = { x: 0, z: 1.25 };

export const ISLETS: readonly Islet[] = [
  { dir: 'E', name: 'Vườn Đào Tam Hợp', cx: ISLET_DIST, cz: 0, r: ISLET_R, walkR: ISLET_WALK_R },
  { dir: 'N', name: 'Lôi Đài Đấu Sừng', cx: 0, cz: -ISLET_DIST, r: ISLET_R, walkR: ISLET_WALK_R },
  { dir: 'W', name: 'Chợ Đèn Đầu Xuân', cx: -ISLET_DIST, cz: 0, r: ISLET_R, walkR: ISLET_WALK_R },
  { dir: 'S', name: 'Trạm Truyền Xuân', cx: 0, cz: ISLET_DIST, r: ISLET_R, walkR: ISLET_WALK_R },
];

/**
 * Bridge mouths on the sanctuary rim avoid the existing props: the west mouth swings south of the jade
 * basin and the north mouth leaves through the gap behind the gate (west of it), clear of the astrolabe.
 */
const MOUTHS: Record<Dir, XZ> = {
  E: { x: 3.02, z: 0.45 },
  N: { x: -2.3, z: -2.05 },
  W: { x: -2.72, z: 1.5 },
  S: { x: 0, z: 3.08 },
};

function makeBridge(dir: Dir): Bridge {
  const m = MOUTHS[dir];
  const islet = ISLETS.find((i) => i.dir === dir) as Islet;
  let dx = m.x - islet.cx;
  let dz = m.z - islet.cz;
  const d = Math.hypot(dx, dz);
  dx /= d;
  dz /= d;
  const bx = islet.cx + dx * islet.r * 0.94;
  const bz = islet.cz + dz * islet.r * 0.94;
  const len = Math.hypot(bx - m.x, bz - m.z);
  return { dir, ax: m.x, az: m.z, bx, bz, ux: (bx - m.x) / len, uz: (bz - m.z) / len, len };
}

export const BRIDGES: readonly Bridge[] = (['E', 'N', 'W', 'S'] as Dir[]).map(makeBridge);

export function isletOf(dir: Dir): Islet {
  return ISLETS.find((i) => i.dir === dir) as Islet;
}

export function bridgeOf(dir: Dir): Bridge {
  return BRIDGES.find((b) => b.dir === dir) as Bridge;
}

/* ── obstacles (prop footprints) ── */

/** Central sanctuary props: gate (capsule), blossom tree, jade basin, stone lamps. */
export const CENTER_OBSTACLES: readonly Obstacle[] = [
  { x: -1.5, z: -1.6, x2: 1.5, z2: -1.6, r: 0.36 },
  { x: 2.15, z: -0.95, r: 0.42 },
  { x: -2.05, z: 0.1, r: 0.66 },
  { x: -0.82, z: -0.72, r: 0.16 },
  { x: 0.82, z: -0.72, r: 0.16 },
  { x: -1.05, z: 0.42, r: 0.16 },
  { x: 1.05, z: 0.42, r: 0.16 },
];

/**
 * Islet prop footprints, islet-local (archipelago.ts places the decorations on exactly these spots).
 * Props sit on the outer ring, away from the bridge landing.
 */
export const ISLET_PROPS: Record<Dir, ReadonlyArray<{ x: number; z: number; r: number; kind: string }>> = {
  E: [
    { x: 1.25, z: -1.05, r: 0.34, kind: 'tree' },
    { x: 1.3, z: 1.0, r: 0.34, kind: 'tree' },
    { x: 1.75, z: 0.0, r: 0.3, kind: 'tree' },
  ],
  N: [
    { x: -1.45, z: -0.9, r: 0.3, kind: 'drum' },
    { x: 1.45, z: -0.9, r: 0.3, kind: 'drum' },
    { x: -1.0, z: -1.55, r: 0.28, kind: 'drum' },
    { x: 1.0, z: -1.55, r: 0.28, kind: 'drum' },
  ],
  W: [
    { x: -1.5, z: -0.95, r: 0.42, kind: 'stall' },
    { x: -1.75, z: 0.55, r: 0.42, kind: 'stall' },
    { x: -0.55, z: -1.7, r: 0.42, kind: 'stall' },
    { x: -0.3, z: 0.25, r: 0.4, kind: 'basin' },
  ],
  S: [
    { x: 0.0, z: 1.45, r: 0.36, kind: 'brazier' },
    { x: -1.2, z: 0.85, r: 0.22, kind: 'post' },
    { x: 1.2, z: 0.85, r: 0.22, kind: 'post' },
  ],
};

function isletObstacles(i: Islet): Obstacle[] {
  return ISLET_PROPS[i.dir].map((p) => ({ x: i.cx + p.x, z: i.cz + p.z, r: p.r }));
}

const ALL_ISLET_OBSTACLES: Record<Dir, Obstacle[]> = {
  E: isletObstacles(isletOf('E')),
  N: isletObstacles(isletOf('N')),
  W: isletObstacles(isletOf('W')),
  S: isletObstacles(isletOf('S')),
};

/* ── sampling ── */

function bridgeLocal(b: Bridge, x: number, z: number): { t: number; lat: number } {
  const px = x - b.ax;
  const pz = z - b.az;
  return { t: px * b.ux + pz * b.uz, lat: -px * b.uz + pz * b.ux };
}

/** Arch height at distance `t` along a bridge (0 at both mouths). */
export function archHeight(b: Bridge, t: number): number {
  const k = Math.min(Math.max(t / b.len, 0), 1);
  return BRIDGE_ARCH * Math.sin(Math.PI * k);
}

function zoneAt(x: number, z: number): { zone: ZoneId; y: number } | null {
  if (Math.hypot(x, z) <= CENTER_WALK_R) return { zone: 'center', y: 0 };
  for (const i of ISLETS) if (Math.hypot(x - i.cx, z - i.cz) <= i.walkR) return { zone: `islet-${i.dir}`, y: 0 };
  for (const b of BRIDGES) {
    const { t, lat } = bridgeLocal(b, x, z);
    if (t >= -BRIDGE_OVERLAP && t <= b.len + BRIDGE_OVERLAP && Math.abs(lat) <= BRIDGE_WALK_HALF) return { zone: `bridge-${b.dir}`, y: archHeight(b, t) };
  }
  return null;
}

/** Closest walkable point to (x, z) among every disc and deck corridor. */
function nearestValid(x: number, z: number): XZ & { zone: ZoneId } {
  let best: XZ & { zone: ZoneId } = { x: 0, z: 0, zone: 'center' };
  let bestD = Infinity;
  const consider = (px: number, pz: number, zone: ZoneId) => {
    const d = (px - x) ** 2 + (pz - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = { x: px, z: pz, zone };
    }
  };
  const discs: Array<[number, number, number, ZoneId]> = [[0, 0, CENTER_WALK_R, 'center'], ...ISLETS.map((i) => [i.cx, i.cz, i.walkR, `islet-${i.dir}`] as [number, number, number, ZoneId])];
  for (const [cx, cz, r, zone] of discs) {
    const dx = x - cx;
    const dz = z - cz;
    const d = Math.hypot(dx, dz) || 1;
    const k = Math.min(1, (r - 1e-3) / d);
    consider(cx + dx * k, cz + dz * k, zone);
  }
  for (const b of BRIDGES) {
    const { t, lat } = bridgeLocal(b, x, z);
    const tc = Math.min(Math.max(t, -BRIDGE_OVERLAP), b.len + BRIDGE_OVERLAP);
    const lc = Math.min(Math.max(lat, -BRIDGE_WALK_HALF + 1e-3), BRIDGE_WALK_HALF - 1e-3);
    consider(b.ax + b.ux * tc - b.uz * lc, b.az + b.uz * tc + b.ux * lc, `bridge-${b.dir}`);
  }
  return best;
}

export function sample(x: number, z: number): NavSample {
  const hit = zoneAt(x, z);
  if (hit) return { valid: true, y: hit.y, zone: hit.zone, clampedX: x, clampedZ: z };
  const n = nearestValid(x, z);
  const at = zoneAt(n.x, n.z);
  return { valid: false, y: at ? at.y : 0, zone: n.zone, clampedX: n.x, clampedZ: n.z };
}

function obstaclesFor(zone: ZoneId): readonly Obstacle[] {
  if (zone === 'center') return CENTER_OBSTACLES;
  if (zone.startsWith('islet-')) return ALL_ISLET_OBSTACLES[zone.slice(6) as Dir];
  return [];
}

/** Closest point on an obstacle's core (centre or capsule segment). */
function obstacleCore(o: Obstacle, x: number, z: number): XZ {
  if (o.x2 === undefined || o.z2 === undefined) return { x: o.x, z: o.z };
  const sx = o.x2 - o.x;
  const sz = o.z2 - o.z;
  const t = Math.min(Math.max(((x - o.x) * sx + (z - o.z) * sz) / (sx * sx + sz * sz), 0), 1);
  return { x: o.x + sx * t, z: o.z + sz * t };
}

function pushOut(x: number, z: number, zone: ZoneId): XZ {
  let px = x;
  let pz = z;
  for (const o of obstaclesFor(zone)) {
    const c = obstacleCore(o, px, pz);
    const dx = px - c.x;
    const dz = pz - c.z;
    const d = Math.hypot(dx, dz);
    const min = o.r + GOAT_NAV_RADIUS;
    if (d < min) {
      const nx = d > 1e-4 ? dx / d : 0;
      const nz = d > 1e-4 ? dz / d : 1;
      px = c.x + nx * min;
      pz = c.z + nz * min;
    }
  }
  return { x: px, z: pz };
}

/**
 * Resolves a desired position into a walkable one: clamps to the nav surface, slides around props,
 * and re-clamps (two passes keep corners from trapping the goat).
 */
export function resolve(x: number, z: number): NavSample {
  let s = sample(x, z);
  for (let pass = 0; pass < 2; pass++) {
    const p = pushOut(s.clampedX, s.clampedZ, s.zone);
    const s2 = sample(p.x, p.z);
    s = { ...s2, valid: s.valid && s2.valid };
  }
  return s;
}

/* ── routing ── */

export function dirOfZone(zone: ZoneId): Dir | null {
  return zone === 'center' ? null : (zone.slice(zone.indexOf('-') + 1) as Dir);
}

/** Point on a bridge at distance t from its centre mouth (negative = inside the sanctuary). */
export function bridgePoint(dir: Dir, t: number): XZ {
  const b = bridgeOf(dir);
  return { x: b.ax + b.ux * t, z: b.az + b.uz * t };
}

function segmentBlocked(a: XZ, b: XZ, zone: ZoneId): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz || 1;
  for (const o of obstaclesFor(zone)) {
    // sample the obstacle core against the segment (capsules use their two ends + midpoint)
    const cores: XZ[] = o.x2 === undefined || o.z2 === undefined ? [{ x: o.x, z: o.z }] : [{ x: o.x, z: o.z }, { x: (o.x + o.x2) / 2, z: (o.z + (o.z2 ?? o.z)) / 2 }, { x: o.x2, z: o.z2 }];
    for (const c of cores) {
      const t = Math.min(Math.max(((c.x - a.x) * dx + (c.z - a.z) * dz) / len2, 0), 1);
      if (Math.hypot(a.x + dx * t - c.x, a.z + dz * t - c.z) < o.r + GOAT_NAV_RADIUS + 0.12) return true;
    }
  }
  return false;
}

/**
 * Waypoints from (fx, fz) to (tx, tz): current → own bridge → (hub) → target bridge → destination.
 * The final point is clamped onto the nav surface; every segment stays on a deck or inside a disc.
 */
export function route(fx: number, fz: number, tx: number, tz: number): XZ[] {
  const fromZone = sample(fx, fz).zone;
  const dest = resolve(tx, tz);
  const to: XZ = { x: dest.clampedX, z: dest.clampedZ };
  const fromDir = dirOfZone(fromZone);
  const toDir = dirOfZone(dest.zone);
  if (fromDir === toDir && (fromDir !== null || !segmentBlocked({ x: fx, z: fz }, to, 'center'))) return [to];
  const pts: XZ[] = [];
  let cursor: XZ = { x: fx, z: fz };
  if (fromDir !== null && fromDir !== toDir) {
    if (fromZone.startsWith('islet-')) pts.push(bridgePoint(fromDir, bridgeOf(fromDir).len + 0.2));
    cursor = bridgePoint(fromDir, -0.25);
    pts.push(cursor);
  }
  const entry: XZ | null = toDir !== null ? bridgePoint(toDir, -0.25) : null;
  const next = entry ?? to;
  if (segmentBlocked(cursor, next, 'center')) pts.push({ ...HUB });
  if (entry && toDir !== fromDir) {
    pts.push(entry);
    if (dest.zone.startsWith('islet-')) pts.push(bridgePoint(toDir as Dir, bridgeOf(toDir as Dir).len + 0.2));
  }
  pts.push(to);
  return pts;
}
