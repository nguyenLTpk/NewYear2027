---
name: threejs-procedural-craft
description: Conventions for building or modifying the procedural Three.js scene in this repo (no external assets) — color management, custom shaders, fracture, geometry recipes, disposal and performance budget. Use when touching src/game.ts or anything in src/scene.
---

# Procedural Three.js craft (this project)

## Color
- Direct render, `NeutralToneMapping`, `SRGBColorSpace`, MSAA. No composer or bloom.
- Poster elements (backdrop, confetti, dust, golden line) set `toneMapped: false` and end their fragment shader with
  `#include <colorspace_fragment>`. Pass palette colors as `THREE.Color` uniforms (already linear).
- Color CanvasTextures use `SRGBColorSpace`.

## Geometry
- Rounded forms only: spheres scaled per axis, `lathe()` profiles, `taperedTube()` (`src/scene/geom.ts`) for horns and beard.
- Many different pieces with one material → `BatchedMesh` (shards). Many equal pieces → instancing + vertex shader motion.

## Motion
- Set pose targets and let `damp()` ease them; use `punch()` for squash and stretch.
- Schedule with `Game.at()` in simulated time so slow motion, hit stop and `step()` keep everything in sync.
- Respect `Game.reduced`: no shake, no pieces thrown at the camera, no idle hops.

## Budget
- ≤ 100 draw calls including shadows; no allocations per frame in hot loops (module-level scratch vectors).
- Anything that allocates GPU resources has `dispose()`; a round must not grow `renderer.info.memory` (`qa.py soak`).

## Verify
`npm run typecheck && npm run build`, then `python scripts/qa.py <dev url> layout soak perf`.
