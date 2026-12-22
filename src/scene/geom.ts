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
