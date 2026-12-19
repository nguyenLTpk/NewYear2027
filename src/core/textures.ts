import * as THREE from 'three';
import { PALETTE } from './config';
import { mulberry32 } from './math';

const DISPLAY_FONT = '"Playfair Display", "Times New Roman", serif';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return [c, ctx];
}

function colorTexture(c: HTMLCanvasElement, repeat = false): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
  }
  t.needsUpdate = true;
  return t;
}

/** Hand-painted cobalt "mây" cloud swirl, drawn as a cluster of tapering spirals. */
function drawCloud(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, rand: () => number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((rand() - 0.5) * 0.5);
  const lobes = [
    [-0.55, 0.1, 0.42],
    [0, -0.18, 0.55],
    [0.58, 0.08, 0.4],
  ];
  // soft glaze wash under the lines
  ctx.fillStyle = 'rgba(31, 78, 140, 0.16)';
  ctx.beginPath();
  for (const [lx, ly, lr] of lobes) {
    ctx.moveTo(lx * s + lr * s, ly * s);
    ctx.arc(lx * s, ly * s, lr * s, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.strokeStyle = PALETTE.cobalt;
  ctx.lineCap = 'round';
  ctx.shadowColor = 'rgba(31, 78, 140, 0.55)';
  ctx.shadowBlur = s * 0.08;
  for (const [lx, ly, lr] of lobes) {
    const turns = 1.6;
    const steps = 48;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const a = -Math.PI / 2 + t * turns * Math.PI * 2;
      const r = lr * s * (1 - t * 0.82);
      const px = lx * s + Math.cos(a) * r;
      const py = ly * s + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.lineWidth = s * 0.07;
    ctx.stroke();
  }
  // tail wisps
  ctx.lineWidth = s * 0.05;
  ctx.beginPath();
  ctx.moveTo(-1.0 * s, 0.42 * s);
  ctx.bezierCurveTo(-0.4 * s, 0.62 * s, 0.4 * s, 0.6 * s, 1.1 * s, 0.4 * s);
  ctx.stroke();
  ctx.restore();
}

/** Ivory Bát Tràng glaze with cobalt cloud motifs. Wraps horizontally (lathe u). */
export function makePorcelainTexture(): THREE.CanvasTexture {
  const W = 1024;
  const H = 512;
  const [c, ctx] = makeCanvas(W, H);
  const rand = mulberry32(2027);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#f4f0e6');
  g.addColorStop(0.5, PALETTE.ivory);
  g.addColorStop(1, '#e2dccd');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // faint glaze pooling
  for (let i = 0; i < 40; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const r = 20 + rand() * 80;
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, 'rgba(255,255,250,0.25)');
    rg.addColorStop(1, 'rgba(255,255,250,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // cobalt bands near both ends of the lathe
  ctx.strokeStyle = PALETTE.cobalt;
  ctx.lineWidth = 5;
  for (const y of [26, 40, H - 40, H - 26]) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  // cloud motifs, drawn wrapped across the horizontal seam
  const clouds = 11;
  for (let i = 0; i < clouds; i++) {
    const x = (i / clouds) * W + rand() * 40;
    const y = 110 + rand() * (H - 220);
    const s = 34 + rand() * 26;
    for (const off of [-W, 0, W]) drawCloud(ctx, x + off, y, s, mulberry32(i * 97 + 13));
  }
  // tiny dot accents
  ctx.fillStyle = 'rgba(31,78,140,0.6)';
  for (let i = 0; i < 70; i++) {
    ctx.beginPath();
    ctx.arc(rand() * W, 70 + rand() * (H - 140), 1.5 + rand() * 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  // crackle glaze
  ctx.strokeStyle = 'rgba(120, 105, 80, 0.10)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 120; i++) {
    let x = rand() * W;
    let y = rand() * H;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 4; k++) {
      x += (rand() - 0.5) * 40;
      y += (rand() - 0.5) * 40;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return colorTexture(c, true);
}

/** Soft radial glow sprite. White by default so materials can tint it. */
export function makeGlowTexture(): THREE.CanvasTexture {
  const S = 128;
  const [c, ctx] = makeCanvas(S, S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,255,255,0.75)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.22)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return colorTexture(c);
}

/** Dark radial blob used as a cheap contact shadow (alpha only). */
export function makeShadowTexture(): THREE.CanvasTexture {
  const S = 128;
  const [c, ctx] = makeCanvas(S, S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.75)');
  g.addColorStop(0.5, 'rgba(0,0,0,0.35)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  t.needsUpdate = true;
  return t;
}

/** Ribbed silk lantern skin. u wraps around, v runs bottom → top. */
export function makeLanternTexture(kind: 'festive' | 'celestial'): THREE.CanvasTexture {
  const W = 512;
  const H = 256;
  const [c, ctx] = makeCanvas(W, H);
  const festive = kind === 'festive';
  const g = ctx.createLinearGradient(0, 0, 0, H);
  if (festive) {
    g.addColorStop(0, '#6e0f14');
    g.addColorStop(0.22, PALETTE.vermilion);
    g.addColorStop(0.5, '#ff5a3a');
    g.addColorStop(0.78, PALETTE.vermilion);
    g.addColorStop(1, '#6e0f14');
  } else {
    g.addColorStop(0, '#0d4a5e');
    g.addColorStop(0.25, '#5fc9e6');
    g.addColorStop(0.5, '#e8fbff');
    g.addColorStop(0.75, '#5fc9e6');
    g.addColorStop(1, '#0d4a5e');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // vertical ribs
  const ribs = 16;
  for (let i = 0; i < ribs; i++) {
    const x = (i / ribs) * W;
    const rg = ctx.createLinearGradient(x - 8, 0, x + 8, 0);
    rg.addColorStop(0, 'rgba(0,0,0,0)');
    rg.addColorStop(0.5, festive ? 'rgba(60,0,0,0.45)' : 'rgba(0,40,60,0.35)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(x - 8, 0, 16, H);
  }
  // crisp bamboo rib lines
  ctx.strokeStyle = festive ? 'rgba(70, 8, 8, 0.75)' : 'rgba(10, 60, 80, 0.55)';
  ctx.lineWidth = 2;
  for (let i = 0; i < ribs; i++) {
    const x = Math.round((i / ribs) * W) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  // gold bands
  ctx.fillStyle = festive ? PALETTE.gold : '#fff6d8';
  ctx.fillRect(0, 18, W, 7);
  ctx.fillRect(0, H - 25, W, 7);
  ctx.globalAlpha = 0.85;
  for (let x = 0; x < W; x += 16) {
    ctx.beginPath();
    ctx.arc(x + 8, 36, 3, 0, Math.PI * 2);
    ctx.arc(x + 8, H - 36, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // central motif on two faces
  for (const cx of [W * 0.25, W * 0.75]) {
    const cy = H / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 44, 0, Math.PI * 2);
    ctx.fillStyle = festive ? 'rgba(255, 220, 140, 0.30)' : 'rgba(255,255,255,0.35)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = festive ? PALETTE.gold : '#ffffff';
    ctx.stroke();
    if (festive) {
      ctx.fillStyle = '#ffe9a8';
      ctx.font = `700 46px ${DISPLAY_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Lộc', cx, cy + 3);
    } else {
      // stylised water drop + waves
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 30);
      ctx.bezierCurveTo(cx + 22, cy - 2, cx + 20, cy + 26, cx, cy + 26);
      ctx.bezierCurveTo(cx - 20, cy + 26, cx - 22, cy - 2, cx, cy - 30);
      ctx.fill();
    }
  }
  if (!festive) {
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 2.5;
    for (const y of [62, H - 62]) {
      ctx.beginPath();
      for (let x = 0; x <= W; x += 4) {
        const yy = y + Math.sin((x / W) * Math.PI * 16) * 5;
        if (x === 0) ctx.moveTo(x, yy);
        else ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }
  }
  return colorTexture(c, true);
}

/** Curved clay roof tiles for the Tam Quan gate. */
export function makeRoofTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 256;
  const [c, ctx] = makeCanvas(W, H);
  ctx.fillStyle = '#5b1a1a';
  ctx.fillRect(0, 0, W, H);
  const cols = 16;
  for (let i = 0; i < cols; i++) {
    const x = (i / cols) * W;
    const g = ctx.createLinearGradient(x, 0, x + W / cols, 0);
    g.addColorStop(0, '#3a0d0f');
    g.addColorStop(0.5, '#8a2b22');
    g.addColorStop(1, '#3a0d0f');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, W / cols, H);
  }
  ctx.strokeStyle = 'rgba(20,0,0,0.55)';
  ctx.lineWidth = 2;
  for (let y = 0; y < H; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  const t = colorTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/**
 * Procedural studio environment for reflections on porcelain and gold:
 * an indigo/teal gradient dome with a few warm lantern and cyan water light panels.
 */
export function makeEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const envScene = new THREE.Scene();
  const domeGeo = new THREE.SphereGeometry(10, 32, 16);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      top: { value: new THREE.Color(PALETTE.skyTop).multiplyScalar(1.6) },
      mid: { value: new THREE.Color(PALETTE.skyHorizon).multiplyScalar(2.2) },
      bottom: { value: new THREE.Color('#2a1418') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 top; uniform vec3 mid; uniform vec3 bottom;
      varying vec3 vDir;
      void main() {
        float y = vDir.y;
        vec3 c = y > 0.0 ? mix(mid, top, pow(y, 0.6)) : mix(mid, bottom, pow(-y, 0.5));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));
  const panelGeo = new THREE.PlaneGeometry(1, 1);
  const panels: Array<[string, number, [number, number, number], [number, number]]> = [
    ['#ffd9a0', 6, [4, 5, 5], [4, 3]], // warm key
    ['#ff7a4a', 3, [-6, 1, 3], [2.5, 2.5]], // lantern red-orange
    ['#9fe8ff', 4, [-4, 3, -5], [3, 4]], // celestial water
    ['#ffffff', 2.5, [0, 9, 0], [6, 6]], // soft top
  ];
  const mats: THREE.Material[] = [];
  for (const [hex, intensity, pos, size] of panels) {
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(intensity), side: THREE.DoubleSide });
    mats.push(m);
    const mesh = new THREE.Mesh(panelGeo, m);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.scale.set(size[0], size[1], 1);
    mesh.lookAt(0, 0, 0);
    envScene.add(mesh);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(envScene, 0.035);
  pmrem.dispose();
  domeGeo.dispose();
  domeMat.dispose();
  panelGeo.dispose();
  mats.forEach((m) => m.dispose());
  return rt.texture;
}

/* ────────────────────────────── living-world upgrade ────────────────────────────── */

/** Grayscale bump for lantern silk: raised bamboo ribs + hoops (linear data texture). */
export function makeLanternBump(): THREE.CanvasTexture {
  const W = 512;
  const H = 256;
  const [c, ctx] = makeCanvas(W, H);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, W, H);
  const ribs = 16;
  for (let i = 0; i < ribs; i++) {
    const x = (i / ribs) * W;
    const g = ctx.createLinearGradient(x - 6, 0, x + 6, 0);
    g.addColorStop(0, '#808080');
    g.addColorStop(0.5, '#ffffff');
    g.addColorStop(1, '#808080');
    ctx.fillStyle = g;
    ctx.fillRect(x - 6, 0, 12, H);
  }
  ctx.fillStyle = '#d8d8d8';
  for (const y of [20, H - 24, H * 0.35, H * 0.65]) ctx.fillRect(0, y, W, 4);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

/** Warm golden lattice glimpsed through the Tam Quan arches (depth gradient, no blowout). */
export function makeLatticeTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 384;
  const [c, ctx] = makeCanvas(W, H);
  const g = ctx.createRadialGradient(W / 2, H * 0.62, 10, W / 2, H * 0.62, H * 0.7);
  g.addColorStop(0, '#f3c46a');
  g.addColorStop(0.45, '#b26a24');
  g.addColorStop(1, '#3a160c');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(70, 30, 10, 0.85)';
  ctx.lineWidth = 5;
  const step = 32;
  for (let k = -H; k < W + H; k += step) {
    ctx.beginPath();
    ctx.moveTo(k, 0);
    ctx.lineTo(k + H, H);
    ctx.moveTo(k + H, 0);
    ctx.lineTo(k, H);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255, 214, 120, 0.55)';
  ctx.lineWidth = 2;
  for (let k = -H; k < W + H; k += step) {
    ctx.beginPath();
    ctx.moveTo(k + 3, 0);
    ctx.lineTo(k + H + 3, H);
    ctx.stroke();
  }
  // vertical door seam + frame
  ctx.fillStyle = 'rgba(40, 14, 6, 0.9)';
  ctx.fillRect(W / 2 - 4, 0, 8, H);
  ctx.strokeStyle = '#5a2410';
  ctx.lineWidth = 14;
  ctx.strokeRect(0, 0, W, H);
  return colorTexture(c);
}

/** Koi skin: base colour with organic blotches (u wraps around the body, v runs tail → head). */
export function makeKoiTexture(base: string, blotch: string, accent: string, seed: number): THREE.CanvasTexture {
  const W = 256;
  const H = 256;
  const [c, ctx] = makeCanvas(W, H);
  const rand = mulberry32(seed);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, base);
  g.addColorStop(1, accent);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = blotch;
  for (let i = 0; i < 9; i++) {
    const x = rand() * W;
    const y = 40 + rand() * (H - 60);
    const rx = 18 + rand() * 40;
    const ry = 14 + rand() * 30;
    for (const off of [-W, 0, W]) {
      ctx.beginPath();
      ctx.ellipse(x + off, y, rx, ry, rand() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // scale shimmer rows
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1.2;
  for (let y = 10; y < H; y += 9) {
    for (let x = (y / 9) % 2 ? 0 : 6; x < W; x += 12) {
      ctx.beginPath();
      ctx.arc(x, y, 6, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
    }
  }
  return colorTexture(c, true);
}

/** Red lì xì envelope face with a gold seal. */
export function makeLiXiTexture(): THREE.CanvasTexture {
  const W = 128;
  const H = 192;
  const [c, ctx] = makeCanvas(W, H);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#e0393a');
  g.addColorStop(1, '#9e141b');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = PALETTE.gold;
  ctx.lineWidth = 5;
  ctx.strokeRect(8, 8, W - 16, H - 16);
  ctx.beginPath();
  ctx.arc(W / 2, H * 0.42, 30, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.gold;
  ctx.fill();
  ctx.fillStyle = '#9e141b';
  ctx.font = `700 30px ${DISPLAY_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Lộc', W / 2, H * 0.43);
  return colorTexture(c);
}

/** Rice-paper sky lantern skin (warm gradient + faint bamboo frame). */
export function makePaperLanternTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 128;
  const [c, ctx] = makeCanvas(W, H);
  const g = ctx.createLinearGradient(0, H, 0, 0);
  g.addColorStop(0, '#fff1c2');
  g.addColorStop(0.5, '#ffc46b');
  g.addColorStop(1, '#d9572f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(120, 50, 20, 0.35)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    const x = (i / 8) * W;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  return colorTexture(c, true);
}
