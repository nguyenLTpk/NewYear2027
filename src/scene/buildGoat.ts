import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  CHARGE_TIME,
  GOAT_LAND_HALF_X,
  GOAT_SCALE,
  GOAT_Z,
  GRAVITY,
  ISLAND_TOP,
  LAUNCH_SPEED_MAX,
  LAUNCH_SPEED_MIN,
  PALETTE,
} from '../core/config';
import { clamp, damp, easeOutQuad, lerp } from '../core/math';
import { makeGlowTexture, makePorcelainTexture, makeShadowTexture } from '../core/textures';
import type { AccessoryId } from '../data/accessories';
import { NO_REFLECT_LAYER, makeFlameTexture } from './archipelago';
import { lathe, taperedTube } from './geom';

const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const tmpLaunch = new THREE.Vector3();

export type ReleaseResult = 'hop' | 'launch' | 'none';

function mergeBeads(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts);
  parts.forEach((g) => g.dispose());
  return merged ?? new THREE.BufferGeometry();
}

/** Finale leap take-off speed (main.ts times the Đại Hội apex burst from it). */
export const SUPER_LEAP_VY = 12.5;

/** Sculpted ceramic goat ("Dê Ngọc") with a spring-driven bell and a slingshot controller. */
export class Goat {
  readonly root = new THREE.Group();
  readonly squashPivot = new THREE.Group();
  readonly bodyPivot = new THREE.Group();
  readonly headPivot = new THREE.Group();
  readonly hornLeft = new THREE.Group();
  readonly hornRight = new THREE.Group();
  readonly bellPivot = new THREE.Group();
  readonly legPivots: THREE.Group[] = [];
  readonly eyeLeft = new THREE.Group();
  readonly eyeRight = new THREE.Group();
  readonly shadow: THREE.Mesh;

  /** Feet position in world space. */
  readonly pos = new THREE.Vector3(0, ISLAND_TOP, GOAT_Z);
  readonly vel = new THREE.Vector3();
  airborne = false;
  charging = false;
  charge = 0;
  groundY = ISLAND_TOP;
  halfWidth = 5;
  /** World x the player is steering toward while airborne (null = no input). */
  steerX: number | null = null;
  onLand: ((pos: THREE.Vector3, impact: number) => void) | null = null;
  /**
   * Rước Xuân free roam: the controller moves `pos.x/z` itself; the goat trots at `moveSpeed`,
   * turns towards `heading` (radians, 0 = +z) and never snaps back to the classic gameplay plane.
   */
  roam = false;
  moveSpeed = 0;
  heading = 0;
  /** Increments on every hoof strike while trotting (for petal puffs and step sounds). */
  steps = 0;
  private crest: THREE.Group;
  private crestOn = 0;
  private crestTarget = 0;

  readonly uniforms = {
    uCharge: { value: 0 },
    /** Always-on cyan rim so the ivory goat separates from the gate behind it (boosted in the finale). */
    uRimBase: { value: 0.42 },
    uHornGlow: { value: 0.6 },
    uRimColor: { value: new THREE.Color(PALETTE.celestial) },
    uTipColor: { value: new THREE.Color(PALETTE.gold).lerp(new THREE.Color(PALETTE.celestial), 0.35) },
  };

  private torso!: THREE.Mesh;
  private squash = 1;
  private squashVel = 0;
  private bellX = 0;
  private bellZ = 0;
  private bellVX = 0;
  private bellVZ = 0;
  private prevVel = new THREE.Vector3();
  private blinkTimer = 3;
  private blinkT = -1;
  private yaw = 0;
  private headYaw = 0;
  private headPitch = 0;
  private walkPhase = 0;
  private disposables: Array<{ dispose(): void }> = [];
  /** Tủ Phụ Kiện: lazily built accessory groups + the horn materials for "Sừng Vàng Ròng". */
  private accessories = new Map<AccessoryId, THREE.Object3D>();
  private collarFrame: THREE.Group | null = null;
  private collarNeckR = 0.17;
  private hornMeshes: THREE.Mesh[] = [];
  private hornMatBase: THREE.Material | null = null;
  private hornMatGold: THREE.MeshStandardMaterial | null = null;
  /** Visual-only offset (Đấu Sừng lunges) added to the root position. */
  readonly lunge = new THREE.Vector3();
  /** Extra head pitch for headbutts (radians, decays in update). */
  buttPitch = 0;

  constructor() {
    const porcelainTex = makePorcelainTexture();
    const shadowTex = makeShadowTexture();
    this.disposables.push(porcelainTex, shadowTex);

    const porcelain = new THREE.MeshPhysicalMaterial({
      map: porcelainTex,
      roughness: 0.24,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
      envMapIntensity: 0.9,
    });
    this.applyRim(porcelain, 'porcelain');
    const porcelainPlain = new THREE.MeshPhysicalMaterial({ color: PALETTE.ivory, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08 });
    this.applyRim(porcelainPlain, 'porcelainPlain');
    const cobalt = new THREE.MeshPhysicalMaterial({ color: PALETTE.cobalt, roughness: 0.25, clearcoat: 1 });
    const gold = new THREE.MeshStandardMaterial({ color: PALETTE.gold, metalness: 1, roughness: 0.22 });
    const eyeMat = new THREE.MeshPhysicalMaterial({ color: '#07070c', roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02 });
    const catchMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffffff').multiplyScalar(2.2) });
    // vermilion lacquer with a faint self-glow so the band never reads as a dark gap on the neck
    const collarMat = new THREE.MeshPhysicalMaterial({ color: '#d42a2a', roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.12, emissive: new THREE.Color('#5a0a08'), emissiveIntensity: 0.55 });
    const noseMat = new THREE.MeshStandardMaterial({ color: '#2a2230', roughness: 0.5 });
    const hornMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.1 });
    this.applyHornGlow(hornMat);
    this.disposables.push(porcelain, porcelainPlain, cobalt, gold, eyeMat, catchMat, collarMat, noseMat, hornMat);

    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      parent.add(m);
      this.disposables.push(geo);
      return m;
    };

    this.root.add(this.squashPivot);
    this.squashPivot.add(this.bodyPivot);
    this.bodyPivot.position.y = 0.62;
    this.root.scale.setScalar(GOAT_SCALE);

    // ── torso: pear-shaped lathe along +z
    const torsoGeo = lathe(
      [[0, -0.56], [0.16, -0.53], [0.27, -0.45], [0.33, -0.32], [0.35, -0.15], [0.355, 0.02], [0.35, 0.18], [0.32, 0.32], [0.25, 0.44], [0.12, 0.52], [0, 0.54]],
      40,
    ).rotateX(Math.PI / 2);
    torsoGeo.scale(0.9, 1, 1);
    this.torso = add(this.bodyPivot, torsoGeo, porcelain);

    // ── tail (puffy cluster)
    const tail = new THREE.Group();
    tail.position.set(0, 0.16, -0.54);
    tail.rotation.x = -0.6;
    this.bodyPivot.add(tail);
    add(tail, new THREE.SphereGeometry(0.085, 16, 12), porcelainPlain).position.set(0, 0.02, 0);
    add(tail, new THREE.SphereGeometry(0.07, 16, 12), porcelainPlain).position.set(0.04, 0.08, -0.02);
    add(tail, new THREE.SphereGeometry(0.06, 16, 12), porcelainPlain).position.set(-0.035, 0.1, -0.03);

    // ── neck
    const neckCurve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.08, 0.3), new THREE.Vector3(0, 0.3, 0.45), new THREE.Vector3(0, 0.5, 0.56)]);
    add(this.bodyPivot, taperedTube(neckCurve, 16, 16, 0.2, 0.12), porcelainPlain);

    // ── collar + bell: a band hugging the neck, oriented along the neck's own tangent (the old torus
    // crossed the neck at ~100° and left a dark slit), with fine gold piping on both edges
    const COLLAR_T = 0.42;
    const neckR = 0.2 + (0.12 - 0.2) * COLLAR_T;
    const collarFrame = new THREE.Group();
    collarFrame.position.copy(neckCurve.getPointAt(COLLAR_T));
    collarFrame.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), neckCurve.getTangentAt(COLLAR_T));
    this.bodyPivot.add(collarFrame);
    this.collarFrame = collarFrame;
    this.collarNeckR = neckR;
    add(collarFrame, new THREE.TorusGeometry(neckR + 0.006, 0.026, 12, 40), collarMat).scale.z = 1.25;
    for (const side of [-1, 1]) add(collarFrame, new THREE.TorusGeometry(neckR + 0.012, 0.0055, 6, 40), gold).position.z = side * 0.03;
    this.bellPivot.position.set(0, 0.17, 0.58);
    this.bodyPivot.add(this.bellPivot);
    add(this.bellPivot, new THREE.TorusGeometry(0.018, 0.006, 6, 12), gold).position.y = -0.01;
    const bellGeo = lathe([[0.0, -0.105], [0.05, -0.115], [0.068, -0.128], [0.064, -0.112], [0.05, -0.075], [0.04, -0.035], [0.028, -0.02], [0.0, -0.016]], 24);
    add(this.bellPivot, bellGeo, gold);
    add(this.bellPivot, new THREE.SphereGeometry(0.016, 10, 8), gold).position.y = -0.125;

    // ── head
    this.headPivot.position.set(0, 0.52, 0.58);
    this.bodyPivot.add(this.headPivot);
    const headGeo = lathe(
      [[0, -0.2], [0.12, -0.185], [0.19, -0.09], [0.2, 0.03], [0.175, 0.14], [0.135, 0.24], [0.11, 0.31], [0.075, 0.365], [0, 0.385]],
      36,
    ).rotateX(Math.PI / 2);
    headGeo.scale(0.92, 1, 1);
    const head = add(this.headPivot, headGeo, porcelain);
    head.rotation.x = 0.38;
    head.position.set(0, 0, 0.02);
    // nostrils
    for (const sx of [-1, 1]) add(this.headPivot, new THREE.SphereGeometry(0.018, 8, 6), noseMat).position.set(sx * 0.035, -0.12, 0.35);
    // ears (soft drooping ellipsoids with cobalt inner glaze)
    for (const sx of [-1, 1]) {
      const ear = new THREE.Group();
      ear.position.set(sx * 0.17, 0.08, -0.06);
      ear.rotation.set(0.2, sx * 0.35, sx * -0.75);
      this.headPivot.add(ear);
      const outer = add(ear, new THREE.SphereGeometry(1, 18, 12), porcelainPlain);
      outer.scale.set(0.17, 0.045, 0.075);
      outer.position.x = sx * 0.12;
      const inner = add(ear, new THREE.SphereGeometry(1, 14, 10), cobalt);
      inner.scale.set(0.12, 0.02, 0.05);
      inner.position.set(sx * 0.12, 0.022, 0.005);
    }
    // eyes with catchlights
    for (const [sx, eye] of [[-1, this.eyeLeft], [1, this.eyeRight]] as Array<[number, THREE.Group]>) {
      eye.position.set(sx * 0.14, 0.06, 0.1);
      eye.rotation.y = sx * 0.55;
      this.headPivot.add(eye);
      add(eye, new THREE.SphereGeometry(0.048, 18, 14), eyeMat);
      add(eye, new THREE.SphereGeometry(0.013, 8, 6), catchMat).position.set(sx * -0.008, 0.02, 0.04);
      add(eye, new THREE.SphereGeometry(0.006, 6, 4), catchMat).position.set(sx * 0.014, -0.012, 0.044);
    }
    // goatee tuft
    const beard = new THREE.CatmullRomCurve3([new THREE.Vector3(0, -0.13, 0.22), new THREE.Vector3(0, -0.22, 0.25), new THREE.Vector3(0, -0.32, 0.23)]);
    add(this.headPivot, taperedTube(beard, 10, 8, 0.04, 0.004), porcelainPlain);

    // ── signature spiral horns
    for (const [sx, pivot] of [[-1, this.hornLeft], [1, this.hornRight]] as Array<[number, THREE.Group]>) {
      pivot.position.set(sx * 0.085, 0.16, -0.03);
      pivot.rotation.set(-0.25, 0, sx * -0.12);
      this.headPivot.add(pivot);
      const pts: THREE.Vector3[] = [];
      const R0 = 0.26;
      for (let i = 0; i <= 24; i++) {
        const t = i / 24;
        const th = t * Math.PI * 1.4;
        const R = R0 * (1 - 0.5 * t);
        pts.push(new THREE.Vector3(sx * (0.02 + 0.2 * t), R * Math.sin(th), -R + R * Math.cos(th)));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const hornGeo = taperedTube(curve, 72, 14, 0.082, 0.012, { ribs: 12, ribAmp: 0.08, power: 0.9 });
      const pos = hornGeo.attributes.position as THREE.BufferAttribute;
      const uv = hornGeo.attributes.uv as THREE.BufferAttribute;
      const colors = new Float32Array(pos.count * 3);
      const cBase = new THREE.Color(PALETTE.cobalt);
      const cMid = new THREE.Color(PALETTE.gold);
      const cTip = new THREE.Color(PALETTE.celestial);
      const c = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        const t = uv.getX(i);
        if (t < 0.55) c.copy(cBase).lerp(cMid, t / 0.55);
        else c.copy(cMid).lerp(cTip, (t - 0.55) / 0.45);
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
      }
      hornGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      this.hornMeshes.push(add(pivot, hornGeo, hornMat));
      this.hornMatBase = hornMat;
    }

    // ── legs with gold hooves
    const legSpots: Array<[number, number]> = [[-0.17, 0.3], [0.17, 0.3], [-0.17, -0.32], [0.17, -0.32]];
    const legCurve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.04, 0), new THREE.Vector3(0, -0.22, 0.025), new THREE.Vector3(0, -0.46, 0)]);
    const legGeo = taperedTube(legCurve, 14, 12, 0.08, 0.046);
    const hoofGeo = lathe([[0.0, 0.0], [0.056, 0.0], [0.06, 0.035], [0.05, 0.075], [0.0, 0.078]], 18);
    this.disposables.push(legGeo, hoofGeo);
    for (const [x, z] of legSpots) {
      const pivot = new THREE.Group();
      pivot.position.set(x, -0.1, z);
      this.bodyPivot.add(pivot);
      pivot.add(new THREE.Mesh(legGeo, porcelainPlain));
      const hoof = new THREE.Mesh(hoofGeo, gold);
      hoof.position.y = -0.52;
      pivot.add(hoof);
      this.legPivots.push(pivot);
    }

    // ── contact shadow blob
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, color: '#000000', opacity: 0.85 }),
    );
    this.shadow.renderOrder = 1;
    this.disposables.push(this.shadow.geometry, this.shadow.material as THREE.Material);

    this.root.position.copy(this.pos);

    // Ngọn Lửa Xuân 2027: a small floating flame crest above the horns (shown after meeting Ngọ)
    this.crest = new THREE.Group();
    this.crest.position.set(0, 0.62, -0.08);
    const flameTex = makeFlameTexture();
    const haloTex = makeGlowTexture();
    const flameMat = new THREE.SpriteMaterial({ map: flameTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    const haloMat = new THREE.SpriteMaterial({ map: haloTex, color: new THREE.Color('#ff9a40').multiplyScalar(0.8), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    const flame = new THREE.Sprite(flameMat);
    flame.scale.set(0.3, 0.44, 1);
    flame.position.y = 0.06;
    const halo = new THREE.Sprite(haloMat);
    halo.scale.setScalar(0.62);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.012, 6, 32), gold);
    ring.rotation.x = Math.PI / 2;
    this.crest.add(halo, flame, ring);
    this.crest.scale.setScalar(0.001);
    this.crest.visible = false;
    this.headPivot.add(this.crest);
    this.disposables.push(flameTex, haloTex, flameMat, haloMat, ring.geometry);
  }

  /** Equip / remove the Spring Flame Crest. */
  setCrest(on: boolean): void {
    this.crestTarget = on ? 1 : 0;
  }

  get hasCrest(): boolean {
    return this.crestTarget > 0;
  }

  /* ── shader patches ── */

  private applyRim(mat: THREE.MeshPhysicalMaterial, key: string): void {
    mat.customProgramCacheKey = () => `goat-rim-${key}`;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uCharge = this.uniforms.uCharge;
      shader.uniforms.uRimBase = this.uniforms.uRimBase;
      shader.uniforms.uRimColor = this.uniforms.uRimColor;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uCharge;\nuniform float uRimBase;\nuniform vec3 uRimColor;')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          float rimF = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
          totalEmissiveRadiance += uRimColor * rimF * (uRimBase + uCharge * 1.9);`,
        );
    };
  }

  private applyHornGlow(mat: THREE.MeshPhysicalMaterial): void {
    mat.customProgramCacheKey = () => 'goat-horn';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uCharge = this.uniforms.uCharge;
      shader.uniforms.uHornGlow = this.uniforms.uHornGlow;
      shader.uniforms.uTipColor = this.uniforms.uTipColor;
      shader.uniforms.uRimColor = this.uniforms.uRimColor;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vHornT;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHornT = uv.x;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vHornT;\nuniform float uCharge;\nuniform float uHornGlow;\nuniform vec3 uTipColor;\nuniform vec3 uRimColor;')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          float tipF = smoothstep(0.5, 1.0, vHornT);
          totalEmissiveRadiance += uTipColor * tipF * tipF * uHornGlow;
          float hornRim = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.5);
          totalEmissiveRadiance += uRimColor * hornRim * uCharge * 1.6;`,
        );
    };
  }

  /* ── controller ── */

  startCharge(): void {
    if (this.airborne) return;
    this.charging = true;
    this.charge = 0;
  }

  cancelCharge(): void {
    this.charging = false;
    this.charge = 0;
  }

  /** Launch velocity toward an aim point (world), auto-clamped to reachable sky angles. */
  computeLaunch(aim: THREE.Vector3, charge: number, out: THREE.Vector3): THREE.Vector3 {
    const dx = aim.x - this.pos.x;
    const dy = Math.max(aim.y - (this.pos.y + 0.8), 0.6);
    const ang = clamp(Math.atan2(dx, dy), -0.78, 0.78);
    const speed = lerp(LAUNCH_SPEED_MIN, LAUNCH_SPEED_MAX, easeOutQuad(clamp(charge, 0, 1)));
    return out.set(Math.sin(ang) * speed * 0.62, Math.cos(ang) * speed, 0);
  }

  /** Fills `out` with xyz samples of the predicted arc; returns the number of points written. */
  previewTrajectory(aim: THREE.Vector3, charge: number, out: Float32Array, maxPoints: number): number {
    const v = this.computeLaunch(aim, charge, tmpLaunch);
    const apexT = v.y / GRAVITY;
    const total = apexT * 1.3;
    const step = total / maxPoints;
    let n = 0;
    for (let i = 1; i <= maxPoints; i++) {
      const t = i * step;
      const x = clamp(this.pos.x + v.x * t, -this.halfWidth, this.halfWidth);
      const y = this.pos.y + 0.8 * GOAT_SCALE + v.y * t - 0.5 * GRAVITY * t * t;
      out[n * 3] = x;
      out[n * 3 + 1] = y;
      out[n * 3 + 2] = this.pos.z;
      n++;
    }
    return n;
  }

  release(aim: THREE.Vector3): ReleaseResult {
    if (!this.charging) return 'none';
    const c = this.charge;
    this.charging = false;
    this.charge = 0;
    if (c < 0.12) {
      this.vel.set(0, 5.2, 0);
      this.airborne = true;
      this.squashVel += 3;
      return 'hop';
    }
    this.computeLaunch(aim, c, this.vel);
    this.airborne = true;
    this.squash = 1.05;
    this.squashVel += 7;
    return 'launch';
  }

  /** Playful hop when the goat itself is tapped (hotspot). */
  tapHop(): boolean {
    if (this.airborne || this.charging) return false;
    this.vel.set(0, 6.2, 0);
    this.airborne = true;
    this.squashVel += 6;
    this.bellVX += 9;
    this.bellVZ += (Math.random() - 0.5) * 8;
    return true;
  }

  /** Finale: a tall celebratory leap straight up (lands back on the island). */
  superLeap(): boolean {
    if (this.airborne) return false;
    this.charging = false;
    this.charge = 0;
    this.vel.set(0, SUPER_LEAP_VY, 0);
    this.airborne = true;
    this.squashVel += 10;
    this.bellVX += 14;
    return true;
  }

  /** Small upward kick after headbutting a lantern so chains feel juicy. */
  bump(): void {
    if (!this.airborne) return;
    this.vel.y = Math.max(this.vel.y, 5.5);
    this.squashVel += 4;
    this.bellVX += 6;
  }

  centerWorld(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.pos).add(tmpV.set(0, 0.85 * GOAT_SCALE, 0.1));
  }

  hornsWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.headPivot.localToWorld(out.set(0, 0.28, -0.12));
  }

  update(dt: number, time: number, lookTarget: THREE.Vector3 | null): void {
    // ── physics
    if (this.charging) this.charge = Math.min(1, this.charge + dt / CHARGE_TIME);
    this.prevVel.copy(this.vel);
    if (this.airborne) {
      this.vel.y -= GRAVITY * dt;
      if (this.steerX !== null) this.vel.x += clamp((this.steerX - this.pos.x) * 1.5, -1, 1) * 7 * dt;
      if (this.vel.y < 0 && !this.roam) {
        const targetX = clamp(this.pos.x, -GOAT_LAND_HALF_X, GOAT_LAND_HALF_X);
        const k = 1 - Math.exp(-3 * dt);
        this.vel.x += ((targetX - this.pos.x) * 2.6 - this.vel.x) * k;
      }
      this.pos.addScaledVector(this.vel, dt);
      if (!this.roam && Math.abs(this.pos.x) > this.halfWidth) {
        this.pos.x = Math.sign(this.pos.x) * this.halfWidth;
        this.vel.x *= -0.4;
      }
      if (this.pos.y <= this.groundY && this.vel.y < 0) {
        const impact = -this.vel.y;
        this.pos.y = this.groundY;
        if (!this.roam) this.pos.x = clamp(this.pos.x, -GOAT_LAND_HALF_X, GOAT_LAND_HALF_X);
        if (impact > 7) {
          this.vel.y = impact * 0.2;
          this.vel.x *= 0.4;
        } else {
          this.airborne = false;
          this.vel.set(0, 0, 0);
        }
        this.squashVel -= Math.min(impact, 20) * 0.55;
        this.bellVX += impact * 0.35;
        this.bellVZ += (Math.random() - 0.5) * impact * 0.3;
        if (impact > 2 && this.onLand) this.onLand(this.pos, impact);
      }
    } else {
      this.pos.y = this.groundY;
      if (this.roam) {
        // trotting gait: cadence follows speed, each half cycle is a hoof strike
        if (this.moveSpeed > 0.15) {
          const before = Math.floor(this.walkPhase / Math.PI);
          this.walkPhase += dt * (6 + this.moveSpeed * 2.6);
          if (Math.floor(this.walkPhase / Math.PI) !== before) this.steps++;
        } else this.walkPhase = 0;
      } else if (!this.charging && Math.abs(this.pos.x) > 0.04) {
        // trot back home when idle
        const step = Math.sign(-this.pos.x) * Math.min(Math.abs(this.pos.x), 0.9 * dt);
        this.pos.x += step;
        this.walkPhase += dt * 11;
      } else {
        this.walkPhase = 0;
      }
    }
    this.root.position.copy(this.pos).add(this.lunge);

    // ── squash & stretch spring
    let target = 1;
    if (this.charging) target = 1 - 0.26 * this.charge;
    else if (this.airborne && this.vel.y > 0) target = 1 + Math.min(this.vel.y * 0.008, 0.12);
    this.squashVel += ((target - this.squash) * 190 - this.squashVel * 13) * dt;
    this.squash = clamp(this.squash + this.squashVel * dt, 0.62, 1.4);
    const side = 1 / Math.sqrt(this.squash);
    this.squashPivot.scale.set(side, this.squash, side);

    // ── body orientation
    const walking = this.walkPhase > 0;
    let yawTarget = Math.sin(time * 0.3) * 0.12;
    if (this.airborne) yawTarget = clamp(this.vel.x * 0.12, -0.7, 0.7);
    else if (walking && !this.roam) yawTarget = -Math.sign(this.pos.x) * 0.9;
    if (this.roam) {
      // shortest-angle turn towards the travel heading
      let d = this.heading - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * (1 - Math.exp(-10 * dt));
    } else this.yaw = damp(this.yaw, yawTarget, 6, dt);
    this.root.rotation.y = this.yaw;
    const pitchTarget = this.airborne ? -clamp(this.vel.y * 0.035, -0.45, 0.45) : this.charging ? 0.12 * this.charge : 0;
    this.bodyPivot.rotation.x = damp(this.bodyPivot.rotation.x, pitchTarget, 8, dt);
    const breath = Math.sin(time * 2.2);
    this.torso.scale.set(1 + breath * 0.015, 1 + breath * 0.02, 1);
    const bob = walking ? Math.abs(Math.sin(this.walkPhase)) * (this.roam ? 0.05 : 0.03) : 0;
    this.bodyPivot.position.y = 0.62 + breath * 0.006 + bob;

    // ── legs
    this.legPivots.forEach((leg, i) => {
      const front = i < 2;
      let rx = 0;
      if (this.airborne) rx = front ? -0.75 : 0.65;
      else if (walking) rx = Math.sin(this.walkPhase + (i === 0 || i === 3 ? 0 : Math.PI)) * (this.roam ? 0.32 + Math.min(this.moveSpeed, 5) * 0.06 : 0.45);
      else if (this.charging) rx = (front ? -0.15 : 0.2) * this.charge;
      leg.rotation.x = damp(leg.rotation.x, rx, 14, dt);
    });

    // ── head tracking
    let yawH = Math.sin(time * 0.7) * 0.1;
    let pitchH = Math.sin(time * 0.9) * 0.05;
    if (lookTarget) {
      tmpV2.copy(lookTarget);
      this.root.worldToLocal(tmpV2);
      tmpV2.sub(tmpV.set(0, 1.15, 0.6));
      yawH = clamp(Math.atan2(tmpV2.x, Math.max(tmpV2.z, 0.2)), -0.85, 0.85);
      pitchH = clamp(Math.atan2(tmpV2.y, Math.hypot(tmpV2.x, tmpV2.z)), -0.45, 0.6);
    }
    if (this.charging) pitchH = Math.max(pitchH, 0.1);
    this.headYaw = damp(this.headYaw, yawH, 7, dt);
    this.headPitch = damp(this.headPitch, pitchH, 7, dt);
    this.buttPitch *= Math.exp(-dt * 7);
    this.headPivot.rotation.set(-this.headPitch + this.buttPitch, this.headYaw, -this.headYaw * 0.15);

    // ── blink
    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0 && this.blinkT < 0) {
      this.blinkT = 0;
      this.blinkTimer = 3 + Math.random() * 2;
    }
    let eyeScale = 1;
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      const p = this.blinkT / 0.15;
      eyeScale = 1 - Math.sin(Math.min(p, 1) * Math.PI) * 0.9;
      if (p >= 1) this.blinkT = -1;
    }
    this.eyeLeft.scale.y = this.eyeRight.scale.y = eyeScale;

    // ── bell spring-damper
    const safeDt = Math.max(dt, 1e-4);
    const ax = clamp((this.vel.x - this.prevVel.x) / safeDt, -60, 60);
    const ay = this.airborne ? clamp((this.vel.y - this.prevVel.y) / safeDt + GRAVITY, -60, 60) : 0;
    this.bellVZ += (-85 * this.bellZ - 4.5 * this.bellVZ + ax * 0.06) * dt;
    this.bellVX += (-85 * this.bellX - 4.5 * this.bellVX + ay * 0.03 - this.headYaw * 0.5) * dt;
    this.bellZ = clamp(this.bellZ + this.bellVZ * dt, -1.1, 1.1);
    this.bellX = clamp(this.bellX + this.bellVX * dt, -1.1, 1.1);
    this.bellPivot.rotation.set(this.bellX + Math.sin(time * 1.7) * 0.03, 0, this.bellZ);

    // ── Spring Flame Crest
    this.crestOn = damp(this.crestOn, this.crestTarget, 4, dt);
    this.crest.visible = this.crestOn > 0.01;
    if (this.crest.visible) {
      const f = 1 + Math.sin(time * 9) * 0.06;
      this.crest.scale.setScalar(this.crestOn);
      this.crest.position.y = 0.62 + Math.sin(time * 2.2) * 0.03;
      const flame = this.crest.children[1] as THREE.Sprite;
      flame.scale.set(0.3 * f, 0.44 / f, 1);
      this.crest.children[2].rotation.z = time * 1.5;
    }

    // ── glow uniforms
    this.uniforms.uCharge.value = this.charging ? this.charge : damp(this.uniforms.uCharge.value, 0, 5, dt);
    this.uniforms.uHornGlow.value = 0.7 + this.uniforms.uCharge.value * 2.8 + Math.sin(time * 3) * 0.15;

    // ── contact shadow
    const h = Math.max(0, this.pos.y - this.groundY);
    const fall = clamp(1 - h / 7, 0.15, 1);
    this.shadow.position.set(this.pos.x, this.groundY + 0.035, this.pos.z);
    this.shadow.scale.setScalar(1.5 * GOAT_SCALE * (0.55 + 0.45 * fall) * (1 + (1 - this.squash) * 0.6));
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.8 * fall;
  }

  /** Equips exactly the given accessories (built on first use). */
  setAccessories(ids: readonly AccessoryId[]): void {
    for (const id of ['khan', 'mao', 'vong'] as const) {
      const on = ids.includes(id);
      let obj = this.accessories.get(id);
      if (on && !obj) {
        obj = this.buildAccessory(id);
        this.accessories.set(id, obj);
      }
      if (obj) obj.visible = on;
    }
    const gold = ids.includes('sung');
    if (gold && !this.hornMatGold) {
      this.hornMatGold = new THREE.MeshStandardMaterial({ color: '#ffd24a', metalness: 1, roughness: 0.18, emissive: new THREE.Color('#7a4a08'), emissiveIntensity: 0.6 });
      this.disposables.push(this.hornMatGold);
    }
    const mat = gold ? this.hornMatGold : this.hornMatBase;
    if (mat) this.hornMeshes.forEach((m) => (m.material = mat));
  }

  private buildAccessory(id: 'khan' | 'mao' | 'vong'): THREE.Object3D {
    const group = new THREE.Group();
    const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D = group) => {
      const m = new THREE.Mesh(geo, mat);
      parent.add(m);
      this.disposables.push(geo);
      return m;
    };
    const goldMat = new THREE.MeshStandardMaterial({ color: PALETTE.gold, metalness: 1, roughness: 0.22, emissive: new THREE.Color('#5a3a0a'), emissiveIntensity: 0.4 });
    this.disposables.push(goldMat);
    const r = this.collarNeckR;
    if (id === 'khan') {
      // knitted red scarf over the collar, gold stitch line, two tails swinging at the chest
      const red = new THREE.MeshStandardMaterial({ color: '#d0262a', roughness: 0.7, emissive: new THREE.Color('#4a0606'), emissiveIntensity: 0.5 });
      this.disposables.push(red);
      mesh(new THREE.TorusGeometry(r + 0.035, 0.05, 12, 36), red).scale.z = 1.5;
      mesh(new THREE.TorusGeometry(r + 0.083, 0.008, 6, 36), goldMat);
      for (const sx of [-1, 1]) {
        const tail = new THREE.CatmullRomCurve3([new THREE.Vector3(sx * 0.06, -(r + 0.05), 0), new THREE.Vector3(sx * 0.1, -(r + 0.16), 0.06), new THREE.Vector3(sx * 0.13 + 0.02, -(r + 0.3), 0.02)]);
        mesh(taperedTube(tail, 10, 8, 0.045, 0.035), red);
        mesh(new THREE.TorusGeometry(0.04, 0.007, 5, 14).rotateX(Math.PI / 2).translate(sx * 0.15, -(r + 0.3), 0.02), goldMat);
      }
      this.collarFrame?.add(group);
    } else if (id === 'vong') {
      // jade bead necklace just below the collar + gold pendant
      const jade = new THREE.MeshStandardMaterial({ color: '#3fbf8f', roughness: 0.15, metalness: 0.1, emissive: new THREE.Color('#0b3a28'), emissiveIntensity: 0.6 });
      this.disposables.push(jade);
      const beads: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2;
        beads.push(new THREE.SphereGeometry(0.024, 10, 8).translate(Math.cos(a) * (r + 0.045), Math.sin(a) * (r + 0.045), 0));
      }
      const merged = mergeBeads(beads);
      mesh(merged, jade);
      mesh(new THREE.SphereGeometry(0.035, 12, 10).translate(0, -(r + 0.09), 0.01), goldMat);
      group.position.z = -0.06;
      this.collarFrame?.add(group);
    } else {
      // Mũ Mão Vàng: lacquer cap with a gold band and the two little "cánh chuồn" wings
      const lacq = new THREE.MeshStandardMaterial({ color: '#7a1216', roughness: 0.35, emissive: new THREE.Color('#2a0405'), emissiveIntensity: 0.5 });
      this.disposables.push(lacq);
      mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.07, 20), lacq).position.y = 0;
      mesh(new THREE.SphereGeometry(0.085, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), lacq).position.y = 0.035;
      mesh(new THREE.TorusGeometry(0.093, 0.012, 6, 24).rotateX(Math.PI / 2), goldMat).position.y = -0.018;
      mesh(new THREE.SphereGeometry(0.022, 10, 8), goldMat).position.set(0, 0.125, 0);
      for (const sx of [-1, 1]) {
        const wing = mesh(new THREE.SphereGeometry(1, 16, 8), goldMat);
        wing.scale.set(0.075, 0.034, 0.006);
        wing.position.set(sx * 0.15, 0.06, -0.03);
        wing.rotation.z = sx * 0.25;
      }
      group.position.set(0, 0.27, 0.07);
      group.rotation.x = 0.15;
      group.scale.setScalar(1.15);
      this.headPivot.add(group);
    }
    group.traverse((o) => o.layers.set(NO_REFLECT_LAYER));
    return group;
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.root.removeFromParent();
    this.shadow.removeFromParent();
  }
}

/* ────────────────────────────── combo FX ────────────────────────────── */

const TRAIL_N = 40;
const tv0 = new THREE.Vector3();
const tv1 = new THREE.Vector3();
const tv2 = new THREE.Vector3();

/**
 * Glowing ribbon flowing behind the horns while airborne: a camera-facing strip whose vertices are
 * rewritten each frame from a short position history. Cyan, warming to gold at combo ≥ 3.
 */
export class HornTrail {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private history: THREE.Vector3[] = [];
  private positions: Float32Array;
  private strength = 0;

  constructor() {
    const g = new THREE.BufferGeometry();
    this.positions = new Float32Array(TRAIL_N * 2 * 3);
    const t = new Float32Array(TRAIL_N * 2);
    const idx: number[] = [];
    for (let i = 0; i < TRAIL_N; i++) {
      t[i * 2] = t[i * 2 + 1] = i / (TRAIL_N - 1);
      if (i < TRAIL_N - 1) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    g.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aT', new THREE.BufferAttribute(t, 1));
    g.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColorA: { value: new THREE.Color(PALETTE.celestial) },
        uColorB: { value: new THREE.Color(PALETTE.gold) },
        uWarm: { value: 0 },
        uAlpha: { value: 0 },
      },
      vertexShader: 'attribute float aT; varying float vT; void main(){ vT = aT; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: /* glsl */ `
        uniform vec3 uColorA; uniform vec3 uColorB; uniform float uWarm; uniform float uAlpha; varying float vT;
        void main() {
          vec3 col = mix(uColorA, uColorB, uWarm) * (0.95 - vT * 0.4);
          gl_FragColor = vec4(col, pow(1.0 - vT, 1.6) * uAlpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  update(dt: number, head: THREE.Vector3, active: boolean, combo: number, camera: THREE.Camera): void {
    this.strength += ((active ? 1 : 0) - this.strength) * Math.min(1, dt * (active ? 8 : 3));
    const u = this.mesh.material.uniforms;
    u.uAlpha.value = this.strength * 0.6;
    u.uWarm.value += ((combo >= 3 ? 1 : 0) - u.uWarm.value) * Math.min(1, dt * 4);
    if (active) {
      const v = this.history.length >= TRAIL_N ? (this.history.pop() as THREE.Vector3) : new THREE.Vector3();
      this.history.unshift(v.copy(head));
    } else if (this.history.length > 1) {
      this.history.pop();
    }
    this.mesh.visible = this.strength > 0.01 && this.history.length > 1;
    if (!this.mesh.visible) return;
    const n = this.history.length;
    for (let i = 0; i < TRAIL_N; i++) {
      const p = this.history[Math.min(i, n - 1)];
      const q = this.history[Math.min(i + 1, n - 1)];
      tv0.subVectors(p, q);
      if (tv0.lengthSq() < 1e-8) tv0.set(0, 1, 0);
      tv1.subVectors(camera.position, p);
      tv2.crossVectors(tv0, tv1).normalize();
      const w = 0.13 * (1 - i / (TRAIL_N - 1));
      this.positions.set([p.x + tv2.x * w, p.y + tv2.y * w, p.z + tv2.z * w, p.x - tv2.x * w, p.y - tv2.y * w, p.z - tv2.z * w], i * 6);
    }
    (this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.removeFromParent();
  }
}

interface Slash {
  mesh: THREE.Mesh<THREE.RingGeometry, THREE.ShaderMaterial>;
  age: number;
}

/** Crisp crescent arc flashed at the moment of lantern impact. */
export class SlashPool {
  readonly group = new THREE.Group();
  private slashes: Slash[] = [];
  private geo = new THREE.RingGeometry(0.78, 1.0, 48, 1, Math.PI * 0.15, Math.PI * 0.8);

  constructor() {
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: { uProgress: { value: 1 }, uColor: { value: new THREE.Color(PALETTE.gold) } },
        vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: /* glsl */ `
          uniform float uProgress; uniform vec3 uColor; varying vec2 vP;
          void main() {
            float ang = (atan(vP.y, vP.x) - 0.471) / 2.513;   // 0..1 along the arc
            float r = length(vP);
            float edge = smoothstep(0.78, 0.86, r) * smoothstep(1.0, 0.93, r);
            float taper = sin(clamp(ang, 0.0, 1.0) * 3.14159);
            float sweep = smoothstep(uProgress * 1.4 - 0.4, uProgress * 1.4, ang);
            float a = edge * taper * (1.0 - uProgress) * (0.4 + 0.6 * sweep);
            gl_FragColor = vec4(uColor * 1.6, a);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      });
      const mesh = new THREE.Mesh(this.geo, mat);
      mesh.visible = false;
      mesh.renderOrder = 6;
      this.group.add(mesh);
      this.slashes.push({ mesh, age: 1 });
    }
  }

  spawn(pos: THREE.Vector3, camera: THREE.Camera, color: THREE.ColorRepresentation): void {
    const s = this.slashes.reduce((a, b) => (a.age > b.age ? a : b));
    s.age = 0;
    s.mesh.visible = true;
    s.mesh.position.copy(pos);
    s.mesh.quaternion.copy(camera.quaternion);
    s.mesh.rotateZ(Math.random() * Math.PI * 2);
    (s.mesh.material.uniforms.uColor.value as THREE.Color).set(color);
  }

  update(dt: number): void {
    for (const s of this.slashes) {
      if (!s.mesh.visible) continue;
      s.age += dt / 0.36;
      if (s.age >= 1) {
        s.mesh.visible = false;
        continue;
      }
      s.mesh.material.uniforms.uProgress.value = s.age;
      s.mesh.scale.setScalar(0.9 + s.age * 0.9);
    }
  }

  dispose(): void {
    this.geo.dispose();
    this.slashes.forEach((s) => s.mesh.material.dispose());
    this.group.removeFromParent();
  }
}
