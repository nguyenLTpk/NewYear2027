# Thiên Hà Mùi 2027 – Dê Ngọc Hái Lộc

Interactive procedural 3D Lunar New Year (Year of the Goat, Đinh Mùi 2027) experience.
Vite + TypeScript (strict) + Three.js, plain HTML/CSS overlay. Static build, no backend.

## Commands
- `npm run dev` – local dev server (http://localhost:5173)
- `npm run typecheck` – `tsc --noEmit` (must be clean)
- `npm run build` – typecheck + production build to `dist/` (must be clean)
- `npm run preview` – serve `dist/` locally

## Hard rules
- Dependencies: only `three`, `qrcode` (+ `@types/three`, `@types/qrcode`, `vite`, `typescript`). Ask before adding any other package.
- Zero external assets: no .glb/.gltf, image textures, HDRIs, audio files or QR APIs. Everything is procedural
  (geometry, CanvasTextures, GLSL, Web Audio, offline QR). The only network request allowed is Google Fonts
  (Be Vietnam Pro, Playfair Display), always with `system-ui, serif` fallbacks.
- `vite.config.ts` keeps `base: './'` so `dist/` works from any static sub-path.
- All Vietnamese strings are NFC; read/write files as UTF-8.
- Never use raw `btoa(JSON.stringify())` for share links: use `encodeGift` / `decodeGift` in `src/ui/shareCard.ts`.

## Architecture
- `src/main.ts` – bootstrap, renderer + composer (bloom + OutputPass, HalfFloat when supported, direct-render fallback),
  camera framing (portrait aware), input, FSM-driven update loop with clamped `dt`, hitstop, resize, context loss, disposal.
- `src/core/state.ts` – 5-state FSM (`INTRO_REFLECTION → REVEAL_RISE → PLAYING ⇄ CLIMAX_FINALE`, `SHARE_MODAL` overlay)
  + typed event store. Only `store.transition()` changes state.
- `src/core/config.ts` – world constants (island height, lake height, palette, physics tuning).
- `src/core/math.ts` – easing, damping, seeded RNG, value noise.
- `src/core/textures.ts` – procedural CanvasTextures + PMREM environment.
- `src/core/audio.ts` – Web Audio synth (pentatonic C5 D5 F5 G5 A5 C6); original finale tune (đàn tranh + trống + chũm chọe), gong, countdown tick, brush.
- `src/core/countdown.ts` – real-time Giao Thừa clock (00:00 6 Feb 2027, UTC+7); `?giaothua=SECONDS` shifts it for demos.
- `src/scene/buildWorld.ts` – sky dome, mirror lake (8-bit sRGB Reflector), terraced island, cobbles + stone lamps,
  Tam Quan gate (lattice doors, glow capped ≤ 0.55), progressive blossom tree, translucent jade waterfall, astrolabe.
- `src/scene/atmosphere.ts` – 3 moods (`night` / `dawn` / `newyear`) interpolated over 1 s; crescent moon,
  Đông Hồ cloud banks (masked into clusters), shooting stars, distant-firework trigger, `setFocus()` dims moon/clouds
  for the finale. Mood is automatic (no toggle): night → `newyear` at ≥ 4 drops / finale / Giao Thừa → `dawn` after the first finale.
- `src/scene/koi.ts` – 3 vertex-shader koi on helical orbits; `leap()` on combo ≥ 2 (Cá Chép Vượt Vũ Môn).
- `src/scene/skyLanterns.ts` – Hội Hoa Đăng instanced flock (tier 5–6) with one additive glow Points draw, rising from the
  horizon line; `setSurge()` for the finale; persisted user wish lanterns + the golden gift lantern, with ray picking.
- `src/scene/hotspots.ts` – tree / gate / goat hotspots, lì xì envelopes, golden butterflies, discovery cues.
- `src/scene/buildGoat.ts` – goat rig + `HornTrail` ribbon + `SlashPool` impact arcs; `lanterns.ts`, `particles.ts`.
- `src/ui/*` – DOM HUD (envelope, Xin Chữ, share with relation chips + challenge), share card/codec, `calligraphy.ts`
  (procedural Quốc ngữ calligraphy on giấy điều, brush reveal, seal).
- `src/data/fortunes.ts` – 30 wishes, 6 per category (elders / family / love / friends / work), 2 celestial each, plus
  `RELATIONS` mapping "Gửi cho" choices to categories.

## Three.js conventions (see `.claude/skills/threejs-procedural-craft/SKILL.md`)
- Color CanvasTextures: `colorSpace = SRGBColorSpace`; data/alpha/bump textures stay linear.
- Custom `ShaderMaterial` fragment shaders end with `#include <tonemapping_fragment>` + `#include <colorspace_fragment>`
  so the direct-render fallback matches the composer path.
- Pass palette colors to shaders as `THREE.Color` uniforms (converted to linear automatically).
- Every module that allocates GPU resources exposes `dispose()`; `main.ts` also traverses the scene on teardown.
- Reuse scratch `Vector3`s in hot loops; no allocations per frame.
- Use `InstancedMesh` for repeated foliage/rocks/petals; keep total draw calls ≈ < 150 (the lake reflector doubles them).

## World evolution & controls
- Drops 0→8 drive `App.evolution` (smoothed): 1–2 blossoms open + fireflies, 3–4 astrolabe, 5–6 sky-lantern
  festival, 7 resonance (waterfall widens, gate pulses, chime swell), 8 finale.
- Finale timeline: goat `superLeap` + camera follows it, pull-back from 1.3 s, caption locks in at 4.9 s (gold flash),
  chrome hidden (`hud.setCinematic`) until the buttons at `CLIMAX_BUTTON_DELAY` (6.4 s). Caption = recipient's name on
  gift links (`particles.setClimaxText`), "ĐINH MÙI 2027" (two lines on portrait) otherwise.
- Economy: wishes come only from lanterns. Lì xì = lucky amount (68…268, rare 888), tree cooldown 5 s.
- Gift links carry optional `s` (sender score → recipient challenge) and `c` (calligraphy word id); old links still decode.
- Input: hold ≥ 180 ms (`TAP_MS`) charges the jump; a shorter tap raycasts wish lanterns → lì xì → goat/gate/tree first.
- Dock: `Ngắm 360°` (drag / wheel / pinch orbit), `Thả Đèn` (≤ 48 chars, max 12 persisted), `Xin Chữ`, `Tủ Lộc`, Mai/Đào toggle.
- Top bar: score + combo (+ challenge target), drops + tier label, Giao Thừa countdown (desktop), audio, share.
  On ≤ 720 px it is a fixed two-row grid. Quality is automatic; `?q=cao` / `?q=muot` pins it.

## Performance notes (measured on Intel Iris Xe, 1440×900)
- Composer target is **8-bit sRGB** (`UnsignedByteType` + `SRGBColorSpace`): hardware sRGB encode keeps dark
  gradients band-free. At DPR 1.5 it measured 33.8 FPS vs 19.7 FPS for HalfFloat.
- No MSAA: a multisampled sRGB target measured 28 vs 50 FPS; FXAA cost 3–5 ms and warns under ANGLE.
- Bloom (0.24 / 0.35 / 0.88) runs at half drawing-buffer size (`sizeBloom`).
- Quality: `Cao` = native resolution + half-res reflection; `Mượt` = 80 % resolution + 1/3 reflection.
  Auto mode (`trackPerformance`) below ~48 FPS switches to `Mượt`, then lowers pixel ratio (floor 0.75). No UI button.
- Sky shader: star cells early-out on one hash; Milky Way noise only evaluated inside the band.
- First load on a cold GPU shader cache can take seconds: `warmUp()` runs `renderer.compileAsync` against the
  composer target (hidden objects made visible temporarily) behind the static `#splash` in index.html.
  `renderer.debug.checkShaderErrors` is enabled only in dev (it forces blocking compiles).

## Dev-only test hook
In `npm run dev`, `window.__thienha` is the App instance (e.g. `__thienha.startClimax()` for screenshots).
Add `?giaothua=15` to watch the real-time Giao Thừa countdown and celebration 15 s after load.
It is stripped from production builds via `import.meta.env.DEV`.

## Verification checklist
1. `npm run typecheck` and `npm run build` pass with zero errors.
2. Load `?gift=garbage` – no crash, no banner. Load a real share link – banner shows with diacritics intact.
3. Check 375×812 portrait and 1440×900 desktop: island, lantern arc and climax horns all visible.
4. Browser console: no 404s, no shader compile warnings.
