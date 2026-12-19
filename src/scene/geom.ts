import * as THREE from 'three';

export interface TaperOptions {
  /** Exponent applied to t before interpolating radius (>1 keeps the base thick longer). */
  power?: number;
  /** Number of ring ridges along the length (0 = smooth). */
  ribs?: number;
  ribAmp?: number;
  /** Optional radius modifier per (t, angle) for gnarled shapes. */
  wobble?: (t: number, angle: number) => number;
}

/**
 * TubeGeometry whose radius varies along its length.
 * Vertex layout: ring i (0..tubular) × (radial + 1); uv.x = i / tubular.
 */
export function taperedTube(
  curve: THREE.Curve<THREE.Vector3>,
  tubular: number,
  radial: number,
  r0: number,
  r1: number,
  opts: TaperOptions = {},
): THREE.TubeGeometry {
  const geo = new THREE.TubeGeometry(curve, tubular, 1, radial, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const center = new THREE.Vector3();
  const v = new THREE.Vector3();
  const power = opts.power ?? 1;
  for (let i = 0; i <= tubular; i++) {
    const t = i / tubular;
    curve.getPointAt(t, center);
    let r = r0 + (r1 - r0) * Math.pow(t, power);
    if (opts.ribs) r *= 1 + (opts.ribAmp ?? 0.08) * Math.sin(t * opts.ribs * Math.PI * 2);
    for (let j = 0; j <= radial; j++) {
      const idx = i * (radial + 1) + j;
      v.fromBufferAttribute(pos, idx).sub(center);
      const w = opts.wobble ? opts.wobble(t, (j / radial) * Math.PI * 2) : 1;
      v.multiplyScalar(r * w).add(center);
      pos.setXYZ(idx, v.x, v.y, v.z);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Lathe from [radius, y] pairs. */
export function lathe(profile: Array<[number, number]>, segments = 32): THREE.LatheGeometry {
  return new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
  );
}

/** Vertex-colour gradient along a geometry's local Y axis. */
export function gradientY(geo: THREE.BufferGeometry, bottom: THREE.Color, top: THREE.Color): void {
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  if (!bb) return;
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const h = Math.max(bb.max.y - bb.min.y, 1e-5);
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - bb.min.y) / h;
    c.copy(bottom).lerp(top, t);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

/** Upturned Vietnamese roof surface (ridge along X, eaves curling up at the corners). */
export function roofGeometry(width: number, depth: number, height: number, curl: number, segX = 28, segZ = 12): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(1, 1, segX, segZ);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) * 2; // -1..1 along ridge
    const v = pos.getY(i) * 2; // -1..1 front/back
    const av = Math.abs(v);
    const au = Math.abs(u);
    const x = u * (width / 2) * (1 + 0.1 * av);
    const z = v * (depth / 2);
    // concave slope + upturned corners (đầu đao)
    const y = height * Math.pow(1 - av, 1.45) + curl * Math.pow(au, 5) * (0.35 + 0.65 * av) + curl * 0.25 * Math.pow(av, 3);
    pos.setXYZ(i, x, y, z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Arched wall segment: rectangle with a round-topped opening, extruded. */
export function archWall(width: number, height: number, openW: number, openH: number, depth: number): THREE.ExtrudeGeometry {
  // Single simple contour that walks around the opening (no hole touching the outline).
  const r = openW / 2;
  const straight = Math.max(openH - r, 0.01);
  const s = new THREE.Shape();
  s.moveTo(-width / 2, 0);
  s.lineTo(-r, 0);
  s.lineTo(-r, straight);
  s.absarc(0, straight, r, Math.PI, 0, true);
  s.lineTo(r, 0);
  s.lineTo(width / 2, 0);
  s.lineTo(width / 2, height);
  s.lineTo(-width / 2, height);
  s.lineTo(-width / 2, 0);
  const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2, curveSegments: 18 });
  geo.translate(0, 0, -depth / 2);
  return geo;
}
