---
name: threejs-procedural-craft
description: Conventions and recipes for building or modifying procedural Three.js scenes in this repo (no external assets) — color management, custom shaders, post-processing, instancing, tapered tubes, disposal and performance budgets. Use when touching anything in src/scene, src/core/textures.ts or the renderer setup in src/main.ts.
---

# Procedural Three.js craft (this project)

## Color pipeline
- Renderer: `toneMapping = ACESFilmicToneMapping`, `outputColorSpace = SRGBColorSpace`.
- Composer: `RenderPass → UnrealBloomPass(threshold 0.78, strength 0.36, radius 0.45) → OutputPass`.
  OutputPass applies tone mapping + sRGB; without it the image looks dark/washed out.
- Render targets: `HalfFloatType` only if `EXT_color_buffer_half_float` or `EXT_color_buffer_float` exists,
  otherwise render directly with `renderer.render()`.
- Albedo CanvasTextures → `SRGBColorSpace`. Masks, bump, noise → leave `NoColorSpace`.
- In `ShaderMaterial`, end the fragment shader with:
  ```glsl
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  ```
  Three disables both automatically when rendering into a render target, so the same shader is correct in both paths.
- Values > 1.0 in linear space are what the bloom pass picks up. Use them deliberately (lantern cores, horn tips, stars).

## Geometry recipes (no blocky primitives)
- Organic bodies: `LatheGeometry` profiles (torso, head, bell, lantern, island) → rotate to the desired axis.
- Limbs, horns, branches: `taperedTube(curve, …)` from `src/scene/geom.ts` (TubeGeometry with per-ring radius scale,
  optional ribs). TubeGeometry vertex layout: ring `i` (0..tubular) × `radial+1` vertices; `uv.x = i / tubular`.
- Merge static parts sharing one material with `mergeGeometries` (`three/addons/utils/BufferGeometryUtils.js`).
- Repeated items (flowers, petals, rocks, tufts) → `InstancedMesh` + `setColorAt` for variation.

## Extending built-in materials
Use `onBeforeCompile` and replace a chunk include, e.g. Fresnel rim:
```ts
shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  float rim = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
  totalEmissiveRadiance += uRimColor * rim * uRimStrength;`);
```
Declare uniforms by prepending `uniform …;` to the shader and assigning `shader.uniforms.x = sharedUniform`.

## Mirror lake
`Reflector` (three/addons/objects/Reflector.js) with a custom shader (`multisample: 0`, half-resolution target).
Resize its target on window resize via `reflector.getRenderTarget().setSize()`.
Sky dome direction must be `normalize(vWorld - cameraPosition)` so the reflection camera sees the mirrored sky.

## Performance budget
- Pixel ratio ≤ 1.75, `dt = Math.min(rawDt, 0.05)`.
- No `preserveDrawingBuffer`. For snapshots: render one frame and `drawImage(renderer.domElement)` in the same task.
- No shadow maps: use a radial-gradient contact-shadow plane.
- Scratch vectors at module scope; never `new Vector3()` inside per-frame loops.

## Disposal
Every builder returns `{ …, dispose() }`. Dispose geometries, materials, textures, render targets and remove
listeners. `main.ts` also traverses the scene as a safety net.

## Verify
`npm run typecheck && npm run build`, then load the dev server and check the console for shader errors.
