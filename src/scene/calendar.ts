import * as THREE from 'three';
import { clamp, damp, mulberry32 } from '../core/math';
import { FONT } from '../core/font';
import { graphemes } from '../share/gift';

export const CAL_W = 1.95;
export const CAL_H = 2.6;
export const CAL_D = 0.5;
const FEET = 0.16;

const TEX_W = 1024;
const TEX_PAGE = Math.round((TEX_W * CAL_H) / CAL_W);
const STRIP = 32;
const TEX_H = TEX_PAGE + STRIP;
/** UV of the flat clay colour used by every broken edge. */
const CLAY_U = 0.25;
const PAPER_U = 0.75;
const STRIP_V = STRIP / 2 / TEX_H;

import type { Scenery } from './stage';

export type Mood = 'grumpy' | 'smug' | 'worried' | 'panic';

interface Shard {
  id: number;
  p: THREE.Vector3;
  v: THREE.Vector3;
  q: THREE.Quaternion;
  w: THREE.Vector3;
  r: number;
  rest: boolean;
}

export interface Floor {
  y: number;
  x: number;
  z: number;
  r: number;
}

const tmpM = new THREE.Matrix4();
const tmpV = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const ONE = new THREE.Vector3(1, 1, 1);

interface Fit {
  lines: string[];
  size: number;
}

/** Below this size (texture px) a page is hard to read on a phone, so overlong words may be broken. */
const READABLE = 130;

/** Largest readable setting of the text: normal line breaks first, broken words only when needed. */
function fitText(g: CanvasRenderingContext2D, text: string, w: number, h: number): Fit {
  const words = text.split(' ').filter(Boolean);
  let best = fitWords(g, words, text, w, h);
  for (const k of [10, 8, 6, 5]) {
    if (best.size >= READABLE) break;
    const cut = words.flatMap((x) => {
      const c = graphemes(x);
      const out: string[] = [];
      for (let i = 0; i < c.length; i += k) out.push(c.slice(i, i + k).join(''));
      return out;
    });
    const f = fitWords(g, cut, text, w, h);
    if (f.size > best.size) best = f;
  }
  return best;
}

function fitWords(g: CanvasRenderingContext2D, words: string[], text: string, w: number, h: number): Fit {
  let best = { lines: [text], size: 0 };
  const n = Math.min(words.length, 7);
  const LINE = 1.18;
  g.font = `900 100px ${FONT}`;
  const width = (s: string) => g.measureText(s).width / 100;
  for (let mask = 0; mask < 1 << Math.max(0, n - 1); mask++) {
    const lines: string[] = [];
    let cur = words[0] ?? '';
    for (let i = 1; i < words.length; i++) {
      if (i <= n - 1 && (mask >> (i - 1)) & 1) {
        lines.push(cur);
        cur = words[i];
      } else cur += ` ${words[i]}`;
    }
    lines.push(cur);
    const widest = Math.max(...lines.map(width), 0.01);
    const size = Math.min(w / widest, h / (lines.length * LINE), 330);
    if (size > best.size) best = { lines, size };
  }
  return best;
}

function clipHalfPlane(poly: number[][], nx: number, ny: number, d: number): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = a[0] * nx + a[1] * ny - d;
    const db = b[0] * nx + b[1] * ny - d;
    if (da <= 0) out.push(a);
    if (da < 0 !== db < 0 && da !== db) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

/** The old year: a giant block calendar with a face. It wobbles, sweats, and breaks for real. */
export class CalendarBlock {
  readonly root = new THREE.Group();
  /** Leans / hops around the bottom centre. */
  readonly pose = new THREE.Group();
  private solid: THREE.Mesh;
  private canvas = document.createElement('canvas');
  private tex: THREE.CanvasTexture;
  private mat: THREE.MeshStandardMaterial;
  private parts: THREE.Object3D[] = [];
  private eyes: Array<{ g: THREE.Group; pupil: THREE.Object3D; brow: THREE.Object3D }> = [];
  private feet: THREE.Object3D[] = [];
  private batch: THREE.BatchedMesh | null = null;
  private shards: Shard[] = [];
  private loose: Array<{ o: THREE.Object3D; v: THREE.Vector3; w: THREE.Vector3; r: number }> = [];
  private disposables: Array<{ dispose(): void }> = [];
  private wob = new THREE.Vector2();
  private wobV = new THREE.Vector2();
  private seed = 1;
  private text = '';
  private header = '';
  private kind: Scenery = 'old';
  mood: Mood = 'grumpy';
  broken = false;
  /** Where the eyes look, in block-local x/y (-1..1). */
  look = new THREE.Vector2(-0.7, -0.6);

  constructor(private world: THREE.Object3D) {
    this.canvas.width = TEX_W;
    this.canvas.height = TEX_H;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 8;
    this.mat = new THREE.MeshStandardMaterial({ map: this.tex, roughness: 0.62 });
    this.disposables.push(this.tex, this.mat);
    this.root.add(this.pose);

    this.solid = new THREE.Mesh(this.solidGeometry(), this.mat);
    this.solid.position.y = FEET + CAL_H / 2;
    this.solid.castShadow = true;
    this.solid.receiveShadow = true;
    this.pose.add(this.solid);

    const mk = (p: THREE.MeshStandardMaterialParameters) => {
      const m = new THREE.MeshStandardMaterial(p);
      this.disposables.push(m);
      return m;
    };
    const white = mk({ color: '#ffffff', roughness: 0.2 });
    const ink = mk({ color: '#17131f', roughness: 0.2 });
    const gold = mk({ color: '#f5b83d', metalness: 0.75, roughness: 0.28 });
    const red = mk({ color: '#b3241f', roughness: 0.45 });
    const geo = <T extends THREE.BufferGeometry>(g: T): T => {
      this.disposables.push(g);
      return g;
    };
    const mesh = (parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z);
      o.castShadow = true;
      parent.add(o);
      return o;
    };
    // binding bar
    const top = FEET + CAL_H;
    const bar = mesh(this.pose, geo(new THREE.CapsuleGeometry(0.075, CAL_W * 0.9, 6, 14).rotateZ(Math.PI / 2)), gold, 0, top + 0.02, 0);
    this.parts.push(bar);
    // eyes perched on the binding
    const ball = geo(new THREE.SphereGeometry(0.25, 26, 20));
    const pup = geo(new THREE.SphereGeometry(0.105, 18, 14).scale(1, 1, 0.45));
    const browG = geo(new THREE.CapsuleGeometry(0.05, 0.34, 4, 10).rotateZ(Math.PI / 2));
    for (const s of [-1, 1]) {
      const g = new THREE.Group();
      g.position.set(s * 0.29, top + 0.2, 0.06);
      this.pose.add(g);
      mesh(g, ball, white, 0, 0, 0);
      const pupil = new THREE.Group();
      g.add(pupil);
      mesh(pupil, pup, ink, 0, 0, 0.222).castShadow = false;
      const brow = mesh(g, browG, red, 0, 0.21, 0.17);
      this.eyes.push({ g, pupil, brow });
    }
    const footG = geo(new THREE.SphereGeometry(0.2, 18, 12).scale(1.15, 0.8, 1.35));
    for (const s of [-1, 1]) this.feet.push(mesh(this.pose, footG, red, s * 0.5, 0.13, 0.1));
  }

  private solidGeometry(): THREE.BufferGeometry {
    const b = 0.035;
    const w = CAL_W / 2 - b;
    const h = CAL_H / 2 - b;
    const r = 0.06;
    const s = new THREE.Shape();
    s.moveTo(-w + r, -h);
    s.lineTo(w - r, -h);
    s.quadraticCurveTo(w, -h, w, -h + r);
    s.lineTo(w, h - r);
    s.quadraticCurveTo(w, h, w - r, h);
    s.lineTo(-w + r, h);
    s.quadraticCurveTo(-w, h, -w, h - r);
    s.lineTo(-w, -h + r);
    s.quadraticCurveTo(-w, -h, -w + r, -h);
    const g = new THREE.ExtrudeGeometry(s, { depth: CAL_D - b * 2, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 3, curveSegments: 6 });
    g.translate(0, 0, -(CAL_D - b * 2) / 2);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const nor = g.attributes.normal as THREE.BufferAttribute;
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      if (nor.getZ(i) > 0.35) this.pageUv(uv, i, pos.getX(i), pos.getY(i));
      else uv.setXY(i, nor.getZ(i) < -0.35 ? CLAY_U : PAPER_U, STRIP_V);
    }
    this.disposables.push(g);
    return g;
  }

  private pageUv(uv: THREE.BufferAttribute, i: number, x: number, y: number): void {
    uv.setXY(i, x / CAL_W + 0.5, (STRIP + (y / CAL_H + 0.5) * TEX_PAGE) / TEX_H);
  }

  /** Repaints the page. Cheap enough to run on every keystroke. */
  setText(text: string, header: string, kind: Scenery = 'old'): void {
    if (text === this.text && header === this.header && kind === this.kind) return;
    this.kind = kind;
    this.text = text;
    this.header = header;
    this.repaint();
  }

  repaint(): void {
    const g = this.canvas.getContext('2d') as CanvasRenderingContext2D;
    const W = TEX_W;
    const H = TEX_PAGE;
    if (this.kind === 'word') {
      this.paintPaper(g, W, H);
      this.tex.needsUpdate = true;
      return;
    }
    g.fillStyle = '#f8e7bf';
    g.fillRect(0, 0, W, H);
    // faint paper grid
    g.strokeStyle = 'rgba(160, 96, 40, 0.13)';
    g.lineWidth = 3;
    for (let y = 340; y < H - 150; y += 74) {
      g.beginPath();
      g.moveTo(60, y);
      g.lineTo(W - 60, y);
      g.stroke();
    }
    // header
    g.fillStyle = '#d42d25';
    g.fillRect(0, 0, W, 250);
    g.fillStyle = '#a81c18';
    g.fillRect(0, 250, W, 14);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffe9b0';
    g.font = `900 132px ${FONT}`;
    g.fillText(this.header, W / 2, 148, W - 120);
    // the thing to leave behind
    const text = (this.text || '…').toLocaleUpperCase('vi');
    const area = { x: W / 2, y: 292, w: W - 170, h: H - 292 - 110 };
    const { lines, size } = fitText(g, text, area.w, area.h);
    g.font = `900 ${size}px ${FONT}`;
    g.fillStyle = '#241a3d';
    const lh = size * 1.18;
    const y0 = area.y + area.h / 2 - ((lines.length - 1) * lh) / 2 + size * 0.04;
    lines.forEach((l, i) => g.fillText(l, area.x, y0 + i * lh, area.w));
    // footer
    g.fillStyle = '#d42d25';
    g.fillRect(60, H - 84, W - 120, 8);
    g.fillRect(60, H - 64, W - 120, 3);
    // flat strips for the broken edges and the page block
    g.fillStyle = '#b9432b';
    g.fillRect(0, H, W / 2, STRIP);
    g.fillStyle = '#efd49b';
    g.fillRect(W / 2, H, W / 2, STRIP);
    this.tex.needsUpdate = true;
  }

  /** Giấy điều waiting for a word: its outline in gold, the ink comes from the hit. */
  private paintPaper(g: CanvasRenderingContext2D, W: number, H: number): void {
    g.fillStyle = '#d3231d';
    g.fillRect(0, 0, W, H);
    const rnd = mulberry32(27);
    g.fillStyle = '#ffc94f';
    for (let i = 0; i < 90; i++) {
      const s = 3 + rnd() * rnd() * 17;
      g.globalAlpha = 0.35 + rnd() * 0.5;
      g.fillRect(rnd() * W, rnd() * H, s, s * (0.5 + rnd() * 0.6));
    }
    g.globalAlpha = 1;
    g.strokeStyle = '#ffd566';
    g.lineWidth = 12;
    g.strokeRect(44, 44, W - 88, H - 88);
    g.lineWidth = 4;
    g.strokeRect(66, 66, W - 132, H - 132);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffe9b0';
    g.font = `900 104px ${FONT}`;
    g.fillText(this.header, W / 2, 176, W - 200);
    const area = W - 210;
    g.font = `900 100px ${FONT}`;
    const size = Math.min(470, (area / g.measureText(this.text).width) * 100);
    g.font = `900 ${size}px ${FONT}`;
    g.lineJoin = 'round';
    g.lineWidth = 15;
    g.setLineDash([34, 24]);
    g.strokeText(this.text, W / 2, H * 0.56);
    g.setLineDash([]);
    g.fillStyle = '#ffdf9a';
    g.fillRect(0, H, W / 2, STRIP);
    g.fillStyle = '#9c1512';
    g.fillRect(W / 2, H, W / 2, STRIP);
  }

  /** Fractures the page around a block-local point. Call before the hit so the frame of impact stays smooth. */
  prepare(count: number, hitX: number, hitY: number): void {
    this.clearShards();
    const rnd = mulberry32(this.seed++ * 7919);
    const hw = CAL_W / 2;
    const hh = CAL_H / 2;
    const sites: number[][] = [];
    for (let i = 0; i < count; i++) {
      if (i < count * 0.55) {
        const a = rnd() * Math.PI * 2;
        const r = Math.pow(rnd(), 0.75) * 0.95;
        sites.push([clamp(hitX + Math.cos(a) * r, -hw * 0.97, hw * 0.97), clamp(hitY + Math.sin(a) * r, -hh * 0.97, hh * 0.97)]);
      } else sites.push([(rnd() * 2 - 1) * hw * 0.96, (rnd() * 2 - 1) * hh * 0.96]);
    }
    const geos: Array<{ g: THREE.BufferGeometry; c: THREE.Vector3; r: number }> = [];
    for (let i = 0; i < sites.length; i++) {
      let poly = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
      const [sx, sy] = sites[i];
      for (let j = 0; j < sites.length && poly.length > 2; j++) {
        if (j === i) continue;
        const nx = sites[j][0] - sx;
        const ny = sites[j][1] - sy;
        if (nx * nx + ny * ny < 1e-7) continue;
        poly = clipHalfPlane(poly, nx, ny, (sites[j][0] ** 2 + sites[j][1] ** 2 - sx * sx - sy * sy) / 2);
      }
      if (poly.length < 3) continue;
      const s = this.shardGeometry(poly);
      if (s) geos.push(s);
    }
    let verts = 0;
    for (const s of geos) verts += (s.g.attributes.position as THREE.BufferAttribute).count;
    const batch = new THREE.BatchedMesh(geos.length, verts, 0, this.mat);
    batch.castShadow = true;
    batch.receiveShadow = true;
    batch.frustumCulled = false;
    batch.perObjectFrustumCulled = false;
    batch.sortObjects = false;
    for (const s of geos) {
      const id = batch.addInstance(batch.addGeometry(s.g));
      s.g.dispose();
      this.shards.push({ id, p: s.c.clone(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), r: s.r, rest: false });
    }
    batch.visible = false;
    this.world.add(batch);
    this.batch = batch;
  }

  private shardGeometry(poly: number[][]): { g: THREE.BufferGeometry; c: THREE.Vector3; r: number } | null {
    let cx = 0;
    let cy = 0;
    let area = 0;
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      const [x0, y0] = poly[i];
      const [x1, y1] = poly[(i + 1) % n];
      const k = x0 * y1 - x1 * y0;
      area += k;
      cx += (x0 + x1) * k;
      cy += (y0 + y1) * k;
    }
    if (Math.abs(area) < 2e-4) return null;
    cx /= 3 * area;
    cy /= 3 * area;
    const z = CAL_D / 2;
    const count = (n - 2) * 6 + n * 6;
    const pos = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    const nor = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    const uv = new THREE.BufferAttribute(new Float32Array(count * 2), 2);
    let k = 0;
    const put = (x: number, y: number, zz: number, nx: number, ny: number, nz: number, page: boolean) => {
      pos.setXYZ(k, x - cx, y - cy, zz);
      nor.setXYZ(k, nx, ny, nz);
      if (page) this.pageUv(uv, k, x, y);
      else uv.setXY(k, CLAY_U, STRIP_V);
      k++;
    };
    for (let i = 1; i < n - 1; i++) {
      for (const p of [poly[0], poly[i], poly[i + 1]]) put(p[0], p[1], z, 0, 0, 1, true);
      for (const p of [poly[0], poly[i + 1], poly[i]]) put(p[0], p[1], -z, 0, 0, -1, false);
    }
    let r = 0;
    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = (b[1] - a[1]) / l;
      const ny = -(b[0] - a[0]) / l;
      put(a[0], a[1], z, nx, ny, 0, false);
      put(a[0], a[1], -z, nx, ny, 0, false);
      put(b[0], b[1], -z, nx, ny, 0, false);
      put(a[0], a[1], z, nx, ny, 0, false);
      put(b[0], b[1], -z, nx, ny, 0, false);
      put(b[0], b[1], z, nx, ny, 0, false);
      r += Math.hypot(a[0] - cx, a[1] - cy) / n;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', pos);
    g.setAttribute('normal', nor);
    g.setAttribute('uv', uv);
    return { g, c: new THREE.Vector3(cx, cy, 0), r };
  }

  /**
   * Swaps the solid block for its shards, wherever the block currently is (standing, tipped over or in the air).
   * `hit` and `dir` are world space; `power` scales the blast, `toViewer` throws some pieces at the camera.
   */
  shatter(hit: THREE.Vector3, dir: THREE.Vector3, power: number, toViewer: number): void {
    if (this.broken || !this.batch) return;
    this.broken = true;
    this.root.updateWorldMatrix(true, true);
    this.solid.matrixWorld.decompose(tmpV, tmpQ, new THREE.Vector3());
    const m = this.solid.matrixWorld;
    const rnd = Math.random;
    for (const s of this.shards) {
      s.p.applyMatrix4(m);
      s.q.copy(tmpQ);
      const away = tmpV.copy(s.p).sub(hit);
      const d = Math.max(away.length(), 0.12);
      away.divideScalar(d);
      const k = power / (0.42 + d * 0.62);
      s.v.copy(away).multiplyScalar(k * (0.75 + rnd() * 0.6));
      s.v.addScaledVector(dir, power * (0.3 + rnd() * 0.75));
      s.v.y += power * (0.22 + rnd() * 0.5);
      if (rnd() < toViewer) {
        s.v.z += 3.4 + rnd() * 5.5;
        s.v.y += 1.5;
      }
      s.w.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(6 + power * 3.2);
      s.rest = false;
    }
    this.solid.visible = false;
    this.batch.visible = true;
    this.syncShards();
    // eyes, brows, feet and binding fly off on their own
    for (const o of [...this.eyes.map((e) => e.g), ...this.feet, ...this.parts]) {
      this.world.attach(o);
      const away = o.position.clone().sub(hit).normalize();
      const v = away.multiplyScalar(power * 0.7).addScaledVector(dir, power * 0.4);
      v.y = 3.2 + rnd() * 2.4 + power * 0.4;
      v.x += (rnd() - 0.5) * 2;
      this.loose.push({ o, v, w: new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(14), r: 0.22 });
    }
  }

  private syncShards(): void {
    if (!this.batch) return;
    for (const s of this.shards) this.batch.setMatrixAt(s.id, tmpM.compose(s.p, s.q, ONE));
  }

  /** Nudges the wobble spring (x = lean sideways, y = lean back). */
  shove(x: number, y: number): void {
    this.wobV.x += x;
    this.wobV.y += y;
  }

  update(dt: number, time: number, floor: Floor): void {
    if (!this.broken) {
      this.wobV.x += (-95 * this.wob.x - 5.5 * this.wobV.x) * dt;
      this.wobV.y += (-95 * this.wob.y - 5.5 * this.wobV.y) * dt;
      this.wob.addScaledVector(this.wobV, dt);
      const jit = this.mood === 'panic' ? 0.022 : this.mood === 'worried' ? 0.008 : 0;
      this.solid.rotation.set(-this.wob.y, 0, this.wob.x + Math.sin(time * 47) * jit);
      const breathe = 1 + Math.sin(time * 2.1) * 0.006;
      this.solid.scale.set(1 / breathe, breathe, 1);
      this.eyes.forEach((e, i) => {
        const s = i ? 1 : -1;
        e.g.rotation.z = this.wob.x;
        const big = this.mood === 'panic' ? 1.2 : 1;
        e.g.scale.setScalar(damp(e.g.scale.x, big, 12, dt));
        const px = this.mood === 'panic' ? Math.sin(time * 31 + i) * 0.25 : this.look.x;
        e.pupil.rotation.set(-this.look.y * 0.55, px * 0.75, 0);
        e.pupil.scale.setScalar(damp(e.pupil.scale.x, this.mood === 'panic' ? 0.55 : 1, 12, dt));
        const tilt = this.mood === 'grumpy' ? 0.42 : this.mood === 'smug' ? (i ? -0.25 : 0.3) : -0.38;
        const up = this.mood === 'grumpy' ? 0.15 : this.mood === 'smug' ? (i ? 0.29 : 0.15) : 0.3;
        e.brow.rotation.z = damp(e.brow.rotation.z, s * tilt, 12, dt);
        e.brow.position.y = damp(e.brow.position.y, up, 12, dt);
      });
      return;
    }
    const G = 15;
    const inside = (p: THREE.Vector3) => (p.x - floor.x) ** 2 + (p.z - floor.z) ** 2 < floor.r * floor.r;
    for (const s of this.shards) {
      if (s.rest) continue;
      s.v.y -= G * dt;
      s.p.addScaledVector(s.v, dt);
      const w = s.w.length();
      if (w > 0.01) s.q.premultiply(tmpQ.setFromAxisAngle(tmpV.copy(s.w).divideScalar(w), w * dt));
      const lim = floor.y + Math.min(CAL_D * 0.42, 0.06 + s.r * 0.5);
      if (s.p.y < lim && s.v.y < 0 && s.p.y > floor.y - 0.45 && inside(s.p)) {
        s.p.y = lim;
        s.v.y *= -0.34;
        s.v.x *= 0.62;
        s.v.z *= 0.62;
        s.w.multiplyScalar(0.45);
        if (Math.abs(s.v.y) < 0.55 && s.v.x * s.v.x + s.v.z * s.v.z < 0.3) s.rest = true;
      } else if (s.p.y < -14) s.rest = true;
    }
    this.syncShards();
    for (const l of this.loose) {
      l.v.y -= G * dt;
      l.o.position.addScaledVector(l.v, dt);
      l.o.rotation.x += l.w.x * dt;
      l.o.rotation.y += l.w.y * dt;
      l.o.rotation.z += l.w.z * dt;
      if (l.o.position.y < floor.y + l.r && l.v.y < 0 && l.o.position.y > floor.y - 0.4 && inside(l.o.position)) {
        l.o.position.y = floor.y + l.r;
        l.v.y *= -0.6;
        l.v.x *= 0.8;
        l.v.z *= 0.8;
        l.w.multiplyScalar(0.7);
      }
    }
  }

  /** Mùi lands: everything lying around is thrown clear so nothing hides the hero. */
  sweep(at: THREE.Vector3, radius: number): void {
    const kick = (p: THREE.Vector3, v: THREE.Vector3, w: THREE.Vector3): boolean => {
      const dx = p.x - at.x;
      const dz = p.z - at.z;
      const d = Math.hypot(dx, dz) || 0.01;
      if (d > radius || p.y > 1.6) return false;
      const k = 4.6 * (1.25 - d / radius);
      v.set((dx / d) * k + Math.sign(dx || 1) * 1.6, 3.2 + Math.random() * 1.4, (dz / d) * k);
      w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(16);
      return true;
    };
    for (const s of this.shards) if (kick(s.p, s.v, s.w)) s.rest = false;
    for (const l of this.loose) kick(l.o.position, l.v, l.w);
  }

  get shardCount(): number {
    return this.shards.length;
  }

  get shardMesh(): THREE.Object3D | null {
    return this.batch;
  }

  private clearShards(): void {
    if (this.batch) {
      this.world.remove(this.batch);
      this.batch.dispose();
      this.batch = null;
    }
    this.shards = [];
  }

  /** Puts a fresh calendar back together. */
  reset(): void {
    this.clearShards();
    const top = FEET + CAL_H;
    this.loose = [];
    this.eyes.forEach((e, i) => {
      this.pose.add(e.g);
      e.g.position.set(i ? 0.29 : -0.29, top + 0.2, 0.06);
      e.g.rotation.set(0, 0, 0);
      e.g.scale.setScalar(1);
    });
    this.feet.forEach((f, i) => {
      this.pose.add(f);
      f.position.set(i ? 0.5 : -0.5, 0.13, 0.1);
      f.rotation.set(0, 0, 0);
      f.scale.setScalar(1);
    });
    this.parts.forEach((b) => {
      this.pose.add(b);
      b.position.set(0, top + 0.02, 0);
      b.rotation.set(0, 0, 0);
      b.scale.setScalar(1);
    });
    this.pose.position.set(0, 0, 0);
    this.pose.rotation.set(0, 0, 0);
    this.wob.set(0, 0);
    this.wobV.set(0, 0);
    this.solid.visible = true;
    this.broken = false;
    this.mood = 'grumpy';
  }

  dispose(): void {
    this.clearShards();
    this.disposables.forEach((d) => d.dispose());
  }
}
