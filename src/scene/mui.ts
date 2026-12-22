import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, damp, lerp } from '../core/math';
import { lathe, taperedTube } from './geom';

export type Face = 'normal' | 'focus' | 'happy' | 'dizzy' | 'shock';

const COBALT = '#1f4fa8';
const GOLD = '#f5b83d';
const HIP_Y = 0.46;
const CENTER_Y = 0.66;

/** Hand-painted Bát Tràng glaze: ivory ground, cobalt chrysanthemums and scrolls. */
function porcelainTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 768;
  c.height = 384;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.scale(0.75, 0.75);
  g.fillStyle = '#fbf8f0';
  g.fillRect(0, 0, 1024, 512);
  g.strokeStyle = COBALT;
  g.fillStyle = COBALT;
  g.lineCap = 'round';
  const flower = (x: number, y: number, r: number) => {
    for (let ring = 0; ring < 2; ring++) {
      const n = ring ? 8 : 12;
      const rr = ring ? r * 0.62 : r;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + ring * 0.2;
        g.save();
        g.translate(x, y);
        g.rotate(a);
        g.beginPath();
        g.ellipse(rr * 0.62, 0, rr * 0.36, rr * 0.15, 0, 0, Math.PI * 2);
        g.globalAlpha = ring ? 0.95 : 0.62;
        g.fill();
        g.restore();
      }
    }
    g.fillStyle = '#fbf8f0';
    g.beginPath();
    g.arc(x, y, r * 0.17, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = COBALT;
  };
  const scroll = (x: number, y: number, r: number, dir: number) => {
    g.lineWidth = r * 0.17;
    g.globalAlpha = 0.85;
    g.beginPath();
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      const a = t * Math.PI * 3.1 * dir;
      const rr = r * (1 - t * 0.86);
      const px = x + Math.cos(a) * rr;
      const py = y + Math.sin(a) * rr;
      if (i) g.lineTo(px, py);
      else g.moveTo(px, py);
    }
    g.stroke();
  };
  // both flanks (u = 0 / 0.5) carry a large bloom, scrolls fill the space between
  for (const u of [0, 512, 1024]) {
    flower(u, 235, 82);
    scroll(u + 128, 200, 34, 1);
    scroll(u - 128, 200, 34, -1);
    scroll(u + 104, 296, 24, -1);
    scroll(u - 104, 296, 24, 1);
  }
  g.globalAlpha = 0.8;
  g.lineWidth = 6;
  for (const y of [366, 382]) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(1024, y);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** "Mùi": a chibi porcelain goat. Faces local +z, feet at y = 0. Everything it does is a pose target. */
export class Mui {
  readonly root = new THREE.Group();
  /** Whole-body rotation around the belly (rolls, tumbles, topples). */
  readonly spin = new THREE.Group();
  private squashG = new THREE.Group();
  private body = new THREE.Group();
  readonly head = new THREE.Group();
  private legs: THREE.Group[] = [];
  private ears: THREE.Group[] = [];
  private brows: THREE.Mesh[] = [];
  private eyes: Record<'open' | 'happy' | 'dizzy', THREE.Group[]> = { open: [], happy: [], dizzy: [] };
  private pupils: THREE.Object3D[] = [];
  private tongue: THREE.Object3D;
  private bell = new THREE.Group();
  private tail = new THREE.Group();
  private stars = new THREE.Group();
  private scarfEnd = new THREE.Group();
  private hornMat: THREE.MeshStandardMaterial;
  private disposables: Array<{ dispose(): void }> = [];

  face: Face = 'normal';
  /** Pose targets, all damped. */
  headPitch = 0;
  headYaw = 0;
  headRoll = 0;
  bodyPitch = 0;
  gait = 0;
  gaitSpeed = 9;
  scrape = 0;
  splay = 0;
  glow = 0;
  /** 0 to 1: the bell swells to say "tap me". */
  cue = 0;
  private cur = { hp: 0, hy: 0, hr: 0, bp: 0, gait: 0, scrape: 0, splay: 0, glow: 0 };
  private phase = 0;
  private squash = 0;
  private squashV = 0;
  private blink = 2;
  private earV = 0;
  private earA = 0;
  private jingle = 0;

  constructor() {
    const tex = porcelainTexture();
    const mk = (p: THREE.MeshStandardMaterialParameters) => {
      const m = new THREE.MeshStandardMaterial(p);
      this.disposables.push(m);
      return m;
    };
    this.disposables.push(tex);
    const glaze = mk({ map: tex, roughness: 0.22 });
    const plain = mk({ color: '#fbf8f0', roughness: 0.24 });
    const muzzle = mk({ color: '#ffe9d6', roughness: 0.4 });
    const cobalt = mk({ color: COBALT, roughness: 0.3 });
    const gold = mk({ color: GOLD, metalness: 0.75, roughness: 0.25 });
    const red = mk({ color: '#e0342b', roughness: 0.55 });
    const ink = mk({ color: '#14121f', roughness: 0.12 });
    const white = mk({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 0.5 });
    const pink = mk({ color: '#ff9d9a', roughness: 0.7 });
    this.hornMat = mk({ color: '#ffffff', vertexColors: true, metalness: 0.35, roughness: 0.3, emissive: '#ff9a1f', emissiveIntensity: 0 });

    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, shadow = false) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = shadow;
      parent.add(m);
      this.disposables.push(geo);
      return m;
    };
    const ball = (rx: number, ry: number, rz: number, w = 24, h = 18) => new THREE.SphereGeometry(1, w, h).scale(rx, ry, rz);

    this.root.add(this.spin);
    this.spin.position.y = CENTER_Y;
    this.spin.add(this.squashG);
    this.squashG.position.y = -CENTER_Y;
    this.squashG.add(this.body);

    // torso
    add(this.body, ball(0.4, 0.4, 0.53, 40, 28), glaze, 0, 0.68, -0.05, true);
    add(this.body, ball(0.3, 0.33, 0.3), plain, 0, 0.8, 0.27, true);
    this.tail.position.set(0, 0.86, -0.53);
    this.body.add(this.tail);
    add(this.tail, ball(0.1, 0.13, 0.1, 14, 10), plain, 0, 0.06, -0.03, true);
    add(this.tail, ball(0.07, 0.09, 0.07, 12, 8), cobalt, 0, 0.17, -0.05);

    // legs
    const legGeo = lathe([[0, -0.42], [0.095, -0.42], [0.1, -0.3], [0.125, -0.06], [0.12, 0.06], [0, 0.1]], 18);
    const hoofGeo = lathe([[0, -0.46], [0.108, -0.46], [0.115, -0.4], [0.1, -0.33], [0, -0.33]], 18);
    this.disposables.push(legGeo, hoofGeo);
    for (const [x, z] of [[-0.2, 0.24], [0.2, 0.24], [-0.2, -0.32], [0.2, -0.32]]) {
      const leg = new THREE.Group();
      leg.position.set(x, HIP_Y, z);
      this.body.add(leg);
      const l = new THREE.Mesh(legGeo, plain);
      l.castShadow = true;
      leg.add(l, new THREE.Mesh(hoofGeo, gold));
      this.legs.push(leg);
    }

    // scarf + bell
    const scarf = add(this.body, new THREE.TorusGeometry(0.265, 0.075, 12, 32), red, 0, 0.95, 0.27);
    scarf.rotation.x = Math.PI / 2 - 0.45;
    this.scarfEnd.position.set(-0.24, 0.94, 0.2);
    this.body.add(this.scarfEnd);
    add(this.scarfEnd, ball(0.05, 0.19, 0.09, 12, 10), red, -0.05, -0.14, -0.03, true);
    this.bell.position.set(0, 0.82, 0.53);
    this.body.add(this.bell);
    add(this.bell, ball(0.085, 0.085, 0.085, 18, 14), gold, 0, -0.06, 0.02);
    add(this.bell, new THREE.TorusGeometry(0.086, 0.012, 6, 20).rotateX(Math.PI / 2), red, 0, -0.065, 0.02);

    // head
    this.head.position.set(0, 1.13, 0.4);
    this.body.add(this.head);
    add(this.head, ball(0.4, 0.37, 0.38, 36, 26), plain, 0, 0.08, 0, true);
    add(this.head, ball(0.235, 0.175, 0.2), muzzle, 0, -0.06, 0.32, true);
    for (const s of [-1, 1]) {
      add(this.head, ball(0.024, 0.018, 0.014, 10, 8), ink, s * 0.075, 0.0, 0.505);
      add(this.head, ball(0.072, 0.046, 0.03, 14, 10), pink, s * 0.295, -0.04, 0.235).rotation.y = s * 0.75;
    }
    // smile
    const smile = new THREE.CatmullRomCurve3([new THREE.Vector3(-0.09, -0.085, 0.49), new THREE.Vector3(-0.045, -0.12, 0.505), new THREE.Vector3(0, -0.095, 0.52), new THREE.Vector3(0.045, -0.12, 0.505), new THREE.Vector3(0.09, -0.085, 0.49)]);
    add(this.head, new THREE.TubeGeometry(smile, 20, 0.011, 6), ink);
    this.tongue = add(this.head, ball(0.045, 0.07, 0.02, 12, 10), pink, 0.04, -0.165, 0.485);
    this.tongue.visible = false;
    // beard
    const beard = new THREE.CatmullRomCurve3([new THREE.Vector3(0, -0.17, 0.31), new THREE.Vector3(0, -0.32, 0.34), new THREE.Vector3(0, -0.44, 0.27)]);
    add(this.head, taperedTube(beard, 10, 10, 0.085, 0.006), cobalt);
    // painted forehead blossom
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + Math.PI / 2;
      add(this.head, ball(0.03, 0.03, 0.012, 10, 8), cobalt, Math.cos(a) * 0.042, 0.285 + Math.sin(a) * 0.04, 0.318 - Math.sin(a) * 0.026).rotation.x = -0.55;
    }

    // eyes: open / happy arcs / dizzy spirals share the same anchors
    for (const s of [-1, 1]) {
      const anchor = new THREE.Group();
      anchor.position.set(s * 0.185, 0.1, 0.318);
      anchor.rotation.y = s * 0.5;
      this.head.add(anchor);
      const open = new THREE.Group();
      anchor.add(open);
      add(open, ball(0.082, 0.112, 0.045, 20, 16), ink);
      const shine = new THREE.Group();
      open.add(shine);
      add(shine, ball(0.03, 0.036, 0.012, 10, 8), white, -0.022, 0.042, 0.042);
      add(shine, ball(0.014, 0.016, 0.008, 8, 6), white, 0.026, -0.036, 0.043);
      this.pupils.push(shine);
      this.eyes.open.push(open);
      const happy = new THREE.Group();
      anchor.add(happy);
      add(happy, new THREE.TorusGeometry(0.075, 0.021, 8, 20, Math.PI), ink, 0, -0.025, 0.025);
      this.eyes.happy.push(happy);
      const dizzy = new THREE.Group();
      anchor.add(dizzy);
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 36; i++) {
        const t = i / 36;
        pts.push(new THREE.Vector3(Math.cos(t * 13) * 0.088 * t, Math.sin(t * 13) * 0.088 * t, 0));
      }
      add(dizzy, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.012, 5), ink, 0, 0, 0.04);
      this.eyes.dizzy.push(dizzy);
      const brow = add(this.head, new THREE.CapsuleGeometry(0.02, 0.11, 4, 8).rotateZ(Math.PI / 2), cobalt, s * 0.175, 0.258, 0.325);
      brow.rotation.y = s * 0.45;
      this.brows.push(brow);
      // ears
      const ear = new THREE.Group();
      ear.position.set(s * 0.36, 0.12, -0.04);
      this.head.add(ear);
      add(ear, ball(0.19, 0.055, 0.1, 18, 12), plain, s * 0.15, 0, 0, true);
      add(ear, ball(0.135, 0.03, 0.065, 14, 10), pink, s * 0.155, -0.012, 0.03);
      this.ears.push(ear);
      // horns: one generous golden curl each
      const hp: THREE.Vector3[] = [];
      for (let i = 0; i <= 26; i++) {
        const t = i / 26;
        const a = t * Math.PI * 1.7;
        const R = 0.29 * (1 - 0.5 * t);
        hp.push(new THREE.Vector3(s * (0.3 * Math.pow(t, 0.8) + 0.1 * Math.sin(a * 0.5)), R * Math.sin(a), -R + R * Math.cos(a)));
      }
      const horn = taperedTube(new THREE.CatmullRomCurve3(hp), 64, 14, 0.115, 0.022, { ribs: 9, ribAmp: 0.035, power: 1.05 });
      const uv = horn.attributes.uv as THREE.BufferAttribute;
      const col = new Float32Array(uv.count * 3);
      const a = new THREE.Color('#c97a1e');
      const b = new THREE.Color('#ffd566');
      const tmp = new THREE.Color();
      for (let i = 0; i < uv.count; i++) {
        tmp.copy(a).lerp(b, clamp(uv.getX(i) * 1.5, 0, 1));
        col.set([tmp.r, tmp.g, tmp.b], i * 3);
      }
      horn.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const h = add(this.head, horn, this.hornMat, s * 0.13, 0.36, 0.06, true);
      h.rotation.set(-0.1, 0, s * -0.1);
    }

    // dizzy stars
    const star = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 0.035 : 0.085;
      const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
      if (i) star.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      else star.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    const starGeo = new THREE.ExtrudeGeometry(star, { depth: 0.03, bevelEnabled: false });
    this.disposables.push(starGeo);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const m = new THREE.Mesh(starGeo, gold);
      m.position.set(Math.cos(a) * 0.52, Math.sin(a * 2) * 0.05, Math.sin(a) * 0.52);
      this.stars.add(m);
    }
    this.stars.position.set(0, 0.68, 0);
    this.stars.visible = false;
    this.head.add(this.stars);
    this.mergeParts();
  }

  /** Parts of one joint that share a material become one mesh: half the draw calls, same shape. */
  private mergeParts(): void {
    const moving = new Set<THREE.Object3D>([...this.brows, this.tongue]);
    const joints: THREE.Object3D[] = [];
    this.root.traverse((o) => void joints.push(o));
    for (const j of joints) {
      const sets = new Map<string, THREE.Mesh[]>();
      for (const c of j.children) {
        if (!(c instanceof THREE.Mesh) || c.children.length || moving.has(c)) continue;
        const g = c.geometry as THREE.BufferGeometry;
        const key = [(c.material as THREE.Material).uuid, c.castShadow, !!g.index, Object.keys(g.attributes).sort()].join();
        sets.set(key, [...(sets.get(key) ?? []), c]);
      }
      for (const set of sets.values()) {
        if (set.length < 2) continue;
        const baked = set.map((m) => {
          m.updateMatrix();
          return (m.geometry as THREE.BufferGeometry).clone().applyMatrix4(m.matrix);
        });
        const geo = mergeGeometries(baked);
        baked.forEach((g) => g.dispose());
        if (!geo) continue;
        const one = new THREE.Mesh(geo, set[0].material);
        one.castShadow = set[0].castShadow;
        this.disposables.push(geo);
        j.remove(...set);
        j.add(one);
      }
    }
  }

  /** Kick the squash-and-stretch spring (+ = flatten). */
  punch(v: number): void {
    this.squashV += v;
    this.earV += v * 1.6;
  }

  /** Swings the bell and flaps the ears (1 = lively). */
  ring(k: number): void {
    this.jingle = k;
    this.earV += k * 9;
  }

  /** Point the highlights towards the viewer / the calendar. */
  update(dt: number, time: number): void {
    const c = this.cur;
    c.hp = damp(c.hp, this.headPitch, 14, dt);
    c.hy = damp(c.hy, this.headYaw, 9, dt);
    c.hr = damp(c.hr, this.headRoll, 9, dt);
    c.bp = damp(c.bp, this.bodyPitch, 12, dt);
    c.gait = damp(c.gait, this.gait, 14, dt);
    c.scrape = damp(c.scrape, this.scrape, 10, dt);
    c.splay = damp(c.splay, this.splay, 10, dt);
    c.glow = damp(c.glow, this.glow, 16, dt);

    // squash spring
    this.squashV += (-170 * this.squash - 13 * this.squashV) * dt;
    this.squash = clamp(this.squash + this.squashV * dt, -0.35, 0.42);
    const breathe = Math.sin(time * 2.6) * 0.012;
    const sy = 1 - this.squash + breathe;
    const sx = 1 + this.squash * 0.55 - breathe * 0.5;
    this.squashG.scale.set(sx, sy, sx);

    this.phase += dt * this.gaitSpeed * (0.2 + c.gait);
    const p = this.phase;
    const bob = Math.abs(Math.sin(p)) * 0.09 * c.gait;
    this.body.position.y = bob;
    this.body.rotation.x = c.bp + Math.sin(p * 2) * 0.05 * c.gait;
    // pivot the pitch around the hind hooves so a crouch looks planted
    this.body.position.z = -Math.sin(c.bp) * 0.35;

    const scr = Math.max(0, Math.sin(time * 13)) * c.scrape;
    for (let i = 0; i < 4; i++) {
      const front = i < 2;
      const side = i % 2 ? 1 : -1;
      const diag = (i === 0 || i === 3 ? 0 : Math.PI) + p;
      let rx = Math.sin(diag) * 0.95 * c.gait - c.bp * 0.8;
      if (i === 1) rx += (0.75 * scr - 0.2 * c.scrape) * 1;
      rx += (front ? -1.25 : 1.15) * c.splay;
      this.legs[i].rotation.x = rx;
      this.legs[i].rotation.z = side * 0.35 * c.splay;
    }

    const wob = this.face === 'dizzy' ? Math.sin(time * 5.2) * 0.16 : 0;
    this.head.rotation.set(c.hp + Math.sin(time * 2.6 + 0.6) * 0.018, c.hy, c.hr + wob, 'YXZ');

    this.earV += (-60 * this.earA - 7 * this.earV) * dt;
    this.earA += this.earV * dt;
    const flap = clamp(this.earA, -0.9, 0.9) + Math.sin(p) * 0.3 * c.gait;
    this.ears.forEach((e, i) => {
      const s = i ? 1 : -1;
      e.rotation.z = s * (-0.42 + flap + (this.face === 'shock' ? 0.7 : 0) + Math.sin(time * 1.7 + i) * 0.03);
      e.rotation.y = s * 0.25;
    });
    this.tail.rotation.z = Math.sin(time * (this.face === 'happy' ? 18 : 3.2)) * (this.face === 'happy' ? 0.5 : 0.16);
    this.bell.rotation.x = Math.sin(time * 4.4) * 0.08 + Math.sin(p) * 0.45 * c.gait;
    this.jingle = Math.max(0, this.jingle - dt * 1.3);
    this.bell.rotation.z = Math.sin(time * 24) * 0.7 * this.jingle;
    this.bell.scale.setScalar(damp(this.bell.scale.x, 1 + this.cue * 0.6, 12, dt));
    this.scarfEnd.rotation.x =-0.9 * c.gait + Math.sin(time * 2.2) * 0.08;

    // face
    this.blink -= dt;
    if (this.blink < -0.12) this.blink = lerp(1.8, 4.2, Math.random());
    const f = this.face;
    const open = f === 'normal' || f === 'focus' || f === 'shock';
    this.eyes.open.forEach((e) => {
      e.visible = open;
      const b = this.blink < 0 && f === 'normal' ? 0.12 : f === 'focus' ? 0.74 : f === 'shock' ? 1.22 : 1;
      e.scale.y = damp(e.scale.y, b, 34, dt);
      e.scale.x = f === 'shock' ? 1.12 : 1;
    });
    this.eyes.happy.forEach((e) => (e.visible = f === 'happy'));
    this.eyes.dizzy.forEach((e, i) => {
      e.visible = f === 'dizzy';
      e.rotation.z = time * (i ? -7 : 7);
    });
    this.tongue.visible = f === 'dizzy';
    this.stars.visible = f === 'dizzy';
    this.stars.rotation.y = time * 4.2;
    this.brows.forEach((b, i) => {
      const s = i ? 1 : -1;
      const angry = f === 'focus' ? 1 : 0;
      const up = f === 'shock' ? 0.07 : f === 'happy' ? 0.035 : 0;
      b.rotation.z = damp(b.rotation.z, s * (angry ? 0.5 : f === 'shock' ? -0.4 : -0.12), 18, dt);
      b.position.y = damp(b.position.y, 0.262 - angry * 0.05 + up, 18, dt);
    });
    this.hornMat.emissiveIntensity = c.glow * (1.1 + 0.25 * Math.sin(time * 26) * c.glow);
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
  }
}
