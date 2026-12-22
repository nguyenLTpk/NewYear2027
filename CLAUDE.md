# Thiên Hà Mùi 2027 – Quần Đảo Rước Xuân

Interactive procedural 3D Lunar New Year (Year of the Goat, Đinh Mùi 2027) experience.
Vite + TypeScript (strict) + Three.js, plain HTML/CSS overlay. Static build, no backend.
Dê Ngọc (the porcelain goat) is always the hero. Two game modes share one world:
- **Rước Xuân** (default, `store.mode = 'parade'`): third-person adventure over the Sky Archipelago — trot across four
  cloud bridges, meet and recruit the 11 other zodiac animals into a trailing parade, then hold the 12/12 grand finale.
- **Húc Đèn** (`'classic'`): the original slingshot lantern headbutt with 0/8 Giọt Thiên Hà; the outer islets sink away.
- **Ngắm 360°** is an orbit camera available in both.
Git is initialised (`main`); the first commit is the pre-archipelago baseline.

## Commands
- `npm run dev` – local dev server (http://localhost:5173)
- `npm run typecheck` – `tsc --noEmit` (must be clean)
- `npm run build` – typecheck + production build to `dist/` (must be clean)
- `npm run preview` – serve `dist/` locally

## Dependencies (flexible)
Core stack: `three`, `qrcode` (+ `@types/three`, `@types/qrcode`, `vite`, `typescript`). Adding packages is allowed
whenever it clearly saves effort or improves quality — no prior approval needed — as long as:
- it runs fully offline in the browser (no runtime API calls, no CDN loading) and keeps `dist/` static;
- it is maintained, permissively licensed (MIT / BSD / Apache / ISC) and typed (bundled types or `@types/*`);
- runtime additions stay lean: check the `npm run build` size delta and prefer tree-shakeable / `three/addons` options
  before new libraries (e.g. no physics engine for the analytic nav surface);
- dev-only tooling (test runners, Playwright, linters, formatters) goes in `devDependencies`;
- every addition is listed below with one line on why, and `npm run typecheck` + `npm run build` stay clean.

Added packages (why): _none yet_.

## Hard rules
- Zero external assets: no .glb/.gltf, image textures, HDRIs, audio files or QR APIs. Everything is procedural
  (geometry, CanvasTextures, GLSL, Web Audio, offline QR). The only network request allowed is Google Fonts
  (Be Vietnam Pro, Playfair Display), always with `system-ui, serif` fallbacks. Single static-image exception:
  `public/og-image.png` (1200×630, og:image / twitter:image only, never loaded into WebGL) — regenerate it with
  `python scripts/make-og-image.py` while `npm run dev` runs. `SITE_URL=https://… npm run build` makes those meta URLs absolute.
- `vite.config.ts` keeps `base: './'` so `dist/` works from any static sub-path.
- All Vietnamese strings are NFC; read/write files as UTF-8.
- Never use raw `btoa(JSON.stringify())` for share links: use `encodeGift` / `decodeGift` in `src/ui/shareCard.ts`.

## Architecture
- `src/main.ts` – bootstrap, renderer + composer (bloom + OutputPass, HalfFloat when supported, direct-render fallback),
  camera framing (portrait aware), input, FSM-driven update loop with clamped `dt`, hitstop, resize, context loss, disposal.
- `src/app/shareFlow.ts` – `ShareFlow`: hero shot (renderer temporarily resized to the output so cards are sharp on
  phones; cues hidden; goat posed on the plaza), live card preview + cached PNG `File` for Web Share, export, copy link,
  Thiệp 12 Con Giáp. main keeps the FSM side (open / close the modal).
- `src/app/finaleTimeline.ts` – `ParadeFinaleTimeline`: Đại Hội leap / beams / apex burst / waterfall cascade / bow.
- `src/core/state.ts` – 5-state FSM (`INTRO_REFLECTION → REVEAL_RISE → PLAYING ⇄ CLIMAX_FINALE`, `SHARE_MODAL` overlay)
  + typed event store. Only `store.transition()` changes state. Persists `mode`, `recruited` (companion ids),
  `badge12`, `radarMini`, `giftsReceived` (Tủ Lộc "Đèn Ước"), `wallet` (Ví Lộc — every Lộc earned is banked, batched
  save), `owned` / `equipped` (Tủ Phụ Kiện) and `music` / `sfx` (legacy `muted: true` → both off) alongside theme /
  wishes / lanterns; every new field defaults when missing so older saves load. Both finales use `CLIMAX_FINALE` (`App.climaxKind` tells them apart).
- `src/core/worldLayout.ts` – **single source of truth for the walkable world** (analytic, no physics/raycast floor):
  sanctuary disc (walk r 2.95 — the visual cap is 3.3, kept identical to Húc Đèn), 4 islets at 8.2 (r 2.45, walk 2.0),
  4 straight arched bridges (half-width 0.78, walk ±0.5, cosine arch 0.6; W/N mouths swing around the basin, gate and
  astrolabe), prop obstacles (`CENTER_OBSTACLES`, `ISLET_PROPS`), `sample()` → `{valid, y, zone, clampedX, clampedZ}`,
  `resolve()` (clamp + slide around props, 2 passes) and `route()` (current → own bridge → hub if blocked → target bridge → dest).
- `src/core/config.ts` – world constants (island height, lake height, palette, physics tuning).
- `src/core/math.ts` – easing, damping, seeded RNG, value noise.
- `src/core/textures.ts` – procedural CanvasTextures + PMREM environment.
- `src/core/audio.ts` – Web Audio synth on two buses (music / sfx, separate toggles; reverb sends follow their bus):
  16-step pentatonic sequencer (hò xự xang xê cống, 88 BPM — đàn tranh motifs, breathy sáo trúc, drone, distant
  drums; `setMood()` night / newyear / dawn; `duck()` under the finale), original finale tune, formant `bleat()`,
  `chimeNote()`, gong, countdown tick, brush. Anything new must route through `out()`.
- `src/core/countdown.ts` – real-time Giao Thừa clock (00:00 6 Feb 2027, UTC+7); `?giaothua=SECONDS` shifts it for demos.
- `src/scene/buildWorld.ts` – sky dome, mirror lake (8-bit sRGB Reflector), terraced island, cobbles + stone lamps,
  Tam Quan gate (lattice doors, glow capped ≤ 0.55), progressive blossom tree, translucent jade waterfall, astrolabe.
- `src/scene/atmosphere.ts` – 3 moods (`night` / `dawn` / `newyear`) interpolated over 1 s; crescent moon,
  Đông Hồ cloud banks (masked into clusters), shooting stars, distant-firework trigger, `setFocus()` dims moon/clouds
  for the finale. Mood is automatic (no toggle): night → `newyear` at ≥ 4 drops / finale / Giao Thừa → `dawn` after the first finale.
- `src/scene/koi.ts` – 3 vertex-shader koi on helical orbits; `leap()` on combo ≥ 2 (Cá Chép Vượt Vũ Môn).
- `src/scene/skyLanterns.ts` – Hội Hoa Đăng instanced flock (tier 5–6) with one additive glow Points draw, rising from the
  horizon line; `setSurge()` for the finale; persisted user wish lanterns + the golden gift lantern, with ray picking.
  `setLayout(mode)`: Húc Đèn keeps wishes in the sky behind the play zone, Rước Xuân spreads them 360° over the lake
  between the islets (12 stable slots, 3 rings), gliding over 3.5 s when the mode changes.
- `src/scene/hotspots.ts` – tree / gate / goat hotspots, lì xì envelopes, golden butterflies, discovery cues.
- `src/scene/buildGoat.ts` – goat rig + `HornTrail` ribbon + `SlashPool` impact arcs; `lanterns.ts`, `particles.ts`.
  Rước Xuân adds `roam` (controller owns `pos.x/z`), `heading`, `moveSpeed`, a trot gait with `steps` counter (hoof puffs
  + ticks) and `setCrest()` — the Ngọn Lửa Xuân 2027 flame crest earned from Ngọ. `uRimBase` keeps the goat readable.
- `src/scene/archipelago.ts` – islets (instanced rock + moss), merged arched decks, golden cloud puffs, lantern bollards
  that light up as the goat passes, themed props (peach garden / horn-duel arena + drums / lantern market + jade basin /
  flame brazier), gate beacon, finale dais, lotus destination marker and guide chevron. `setVisible()` sinks it below the lake.
- `src/scene/zodiacArt.ts` – Đông Hồ emblems: Path2D/Bézier silhouettes with automatic gold contour + gold details on an
  ivory face, lacquer frame, relationship rim, red name ribbon; `drawEmblem()` — HUD 12 Con Giáp cards, encounters
  and the PNG cards (`stamp12`). Keep it: the 3D companions no longer use it.
- `src/scene/zodiacModels.ts` – Linh Vật Gốm: 11 chibi Bát Tràng sculpts in 3 archetypes (tứ túc Ngọ/Sửu/Dần/Tuất/Hợi,
  small upright Tý/Mão/Thân/Dậu, serpentine Thìn/Tỵ), each ONE merged indexed geometry + ONE `MeshStandardMaterial`
  (shared program `zodiac-ceramic-v1`): colour in vertex colours, `aMat` = metal/rough/glow/porcelain-pattern weight,
  `aRig` = pivot + rig code animated in the vertex shader (LEG_A/B diagonal trot, TAIL, HEAD nod, EAR, ARM, SERPENT
  x+y wave, SLITHER sideways, per-vertex weight in pivot.x), relationship-coloured rim term. Models face +z, feet at 0.
- `src/scene/zodiacs.ts` – `ZodiacParade` (API unchanged): 11 meshes + 4 instanced draws (contact shadows, gold lotus
  pedestals, waiting beacons, finale beams) ≈ 15 draws, all on `NO_REFLECT_LAYER`. Idle (Thìn circles above its spot),
  chase AI (decelerates after 5 s), staged encounters (stand on the ground; stage y is ignored), zig-zag parade from the
  breadcrumb trail (Ngọ at the goat's right flank, the rest in staggered pairs `1.5 + row·1.05 (+0.52)`, ±0.46 lateral,
  clamped with `sample()`, Thìn flies a figure-eight above), `cheer(id)` joy hop (tap a parade companion → own
  pentatonic note), Đại Hội horseshoe (low at the goat's sides, rising into a halo behind it, Thìn on top, all land in
  ≤ 1.4 s) and `fireBeams()` — 11 additive streaks into `beamTarget` (main keeps it on the horns) at the super leap.
- `src/scene/paradeController.ts` – Rước Xuân gameplay: WASD/arrows + thumbstick (camera-relative control yaw snapped
  at input start, then eased towards the camera at 1.6/s so held turns curve naturally), tap-to-move via `route()` with
  `pickGround()` iterating the ray plane to `sample().y` (arched bridges), Rượt Lộc pursuit (tapping a fleeing companion
  or "Đuổi theo [Tên]" re-routes after it every 0.3 s — no instant catch), encounters, recruitment + buffs (`combinedBuffs`), guide arrow, radar,
  follow-cam pose (opens on the front hero view, swings behind once moving, rises with parade length) and Khai Hội.
- `src/ui/*` – DOM HUD (envelope, Xin Chữ, share with relation chips + challenge + live PNG card preview, mode switch,
  parade chip + buff chips (short badges on ≤ 720 px), collapsible La Bàn,
  "Gặp [Tên]" / "Khai Hội" prompt, thumbstick, Tủ Lộc tabs incl. "12 Con Giáp" and "Đèn Ước"), share card/codec (`stamp12` for the
  Thiệp 12 Con Giáp; codec untouched), `calligraphy.ts` (procedural Quốc ngữ calligraphy), `encounter.ts`
  (slim bottom bar for the 3D mini-games: Gõ Nhịp 4–5 note phrase per companion, auto-beat only after 6 s; Đấu Sừng
  drum every 0.5 s, on-beat hits fill faster — no fail state — and the La Bàn 12 Cung radar). Tủ Lộc tabs: Lời chúc,
  12 Con Giáp, Đèn Ước, Phụ Kiện (wallet + unlock / equip). Buffs: ≤ 3 chips + "+N" on desktop, one "N phúc" on mobile.
- `src/scene/encounterFx.ts` – `ChimeRing` (ground timing ring), `CoinTrail` (Rượt Lộc coins, +5 Lộc), `BridgeLanterns`
  (3 per bridge, headbutted on the trot: 30 Lộc × combo, respawn 18 s) — one draw each, `NO_REFLECT_LAYER`.
- `src/data/accessories.ts` – Khăn Đỏ 400 · Mũ Mão 600 · Vòng Ngọc 800 · Sừng Vàng 1200 (`Goat.setAccessories`).
- `src/data/fortunes.ts` – 30 wishes, 6 per category (elders / family / love / friends / work), 2 celestial each, plus
  `RELATIONS` mapping "Gửi cho" choices to categories.
- `src/data/zodiacs.ts` – 11 companions: relation to Mùi (Lục Hợp Ngọ, Tam Hợp Mão/Hợi, Đối Xung Sửu, Bạn Xuân others,
  colour-coded in `RELATION_INFO`), islet + spot, encounter type (HANDOVER Ngọ, CHIME Mão/Hợi/Tỵ/Dậu, DUEL Sửu/Dần,
  CHASE Tý/Thân/Thìn/Tuất), buffs (Mão ×1.2 speed + trail, Hợi ×2 Lộc), wish, reward.

## Three.js conventions (see `.claude/skills/threejs-procedural-craft/SKILL.md`)
- Color CanvasTextures: `colorSpace = SRGBColorSpace`; data/alpha/bump textures stay linear.
- Custom `ShaderMaterial` fragment shaders end with `#include <tonemapping_fragment>` + `#include <colorspace_fragment>`
  so the direct-render fallback matches the composer path.
- Pass palette colors to shaders as `THREE.Color` uniforms (converted to linear automatically).
- Every module that allocates GPU resources exposes `dispose()`; `main.ts` also traverses the scene on teardown.
- Reuse scratch `Vector3`s in hot loops; no allocations per frame.
- Use `InstancedMesh` for repeated foliage/rocks/petals. The lake reflector doubles draw calls, so small props go on
  `NO_REFLECT_LAYER` (layer 1; `world.hideLayerFromReflection`, main camera enables it). Raycasts stay on layer 0.
- No extra lights: everything new is emissive / additive (bollards, beacon, rims, flames) on the existing rig.

## World evolution & controls
- `App.progress()` drives `App.evolution` (smoothed, 0→8): drops in Húc Đèn, `recruited × 8 / 11` in Rước Xuân.
  1–2 blossoms open + fireflies, 3–4 astrolabe, 5–6 sky-lantern festival, 7 resonance, 8 finale.
- Rước Xuân flow: Ngọ greets automatically within 2.1 (Truyền Lửa, crest, +300, leads the parade); others show
  "Gặp [Tên]" within 2.1 (Space/Enter or the button). 11/11 → gate beacon + "Khai Hội"; reaching the dais (or the button
  inside the sanctuary) starts Đại Hội: goat glides to `DAIS`, companions form the arc, waterfall bursts, ĐINH MÙI 2027
  morph, `badge12`. Auto-start at the dais happens once per session; "Tiếp tục du xuân" returns to the parade.
- Reveal: the eight lộc lanterns light up in both modes; entering Rước Xuân `release()`s them (they float up one by one).
- Share: opening the modal takes a hero shot (`App.heroShot(w, h)` — composed pose with an aspect-fitted FOV, goat
  posed on the plaza if the parade is far away, live frame re-rendered after) used by the preview, PNG export and the
  Web Share file (the preview pipeline caches the PNG `File` so `navigator.share` runs without an await).
- Finale timeline: goat `superLeap` + camera follows it (Đại Hội: glide 1.2 s, leap at 1.25 s, waterfall bursts climb with
  it, twin burst at the apex, the arc bows on touchdown), pull-back from 1.3 s, caption locks in at 4.9 s (gold flash),
  chrome hidden (`hud.setCinematic`) until the buttons at `CLIMAX_BUTTON_DELAY` (6.4 s). Caption = recipient's name on
  gift links (`particles.setClimaxText`), "ĐINH MÙI 2027" (two lines on portrait) otherwise.
- Economy: wishes come only from lanterns. Lì xì = lucky amount (68…268, rare 888), tree cooldown 5 s. Rước Xuân Lộc:
  recruit rewards, bridge lanterns (combo window 2.6 s), coins; all banked into the wallet for accessories.
- Buffs (`combinedBuffs`): Ngọ dash ×1.1 + fire sparks, Mão speed ×1.2 + trail, Hợi Lộc ×2, Tý +20/lantern, Sửu headbutt
  ×1.5, Dần jackpot ×2, Thìn pickup radius ×1.7, Tỵ combo window ×1.5, Thân respawn ×0.5, Dậu bollard radius ×1.8,
  Tuất radar shows bridge lanterns.
- Encounters in 3D: Đấu Sừng uses a side-on camera, both rivals lunge (`Goat.lunge`, `zodiacs.nudge`) and clash →
  `ctx.impact()` (hitstop, shake, slash arcs, sparks); Gõ Nhịp draws the ring around the companion; Rượt Lộc hops over
  props (`HOP_PROPS`) and scatters coins. When the goat stands still the parade gathers for a "group photo" facing the
  camera; the follow-cam lifts over the mai canopy when it would block the view.
- Gift links carry optional `s` (sender score → recipient challenge) and `c` (calligraphy word id); old links still decode.
- Input (Húc Đèn): hold ≥ 180 ms (`TAP_MS`) charges the jump; a shorter tap raycasts wish lanterns → lì xì → goat/gate/tree first.
- Input (Rước Xuân): taps < 450 ms try the same hotspots, then companions, then tap-to-move; a drag > 12 px becomes the
  thumbstick; keys WASD/arrows + Space/Enter. The mode switch is its own pill above the dock.
- Dock: `Ngắm 360°` (drag / wheel / pinch orbit), `Thả Đèn` (≤ 48 chars, max 12 persisted), `Tủ Lộc`, Mai/Đào toggle.
  Xin Chữ lives inside the share modal ("Xin chữ thư pháp kèm thiệp").
- Top bar: score + combo (+ challenge target), drops + tier label, Giao Thừa countdown (desktop), Nhạc nền, SFX, share.
  On ≤ 720 px it is a fixed two-row grid. Quality is automatic; `?q=cao` / `?q=muot` pins it.

## CSS
`src/style.css` has exactly one `@media (max-width: 720px)` block, at the end — add mobile rules there. When
restructuring CSS, compare computed styles before/after (states × 375/1440) rather than eyeballing: equal-specificity
selectors (e.g. `.wish, .wish.celestial` vs `.wish.celestial`) depend on source order.

## Performance notes (measured on Intel Iris Xe, 1440×900)
- Dec 2026 (Chromium + ANGLE D3D11 on the real Iris Xe, auto quality): Rước Xuân spawn 207 draw calls, full 11-zodiac
  parade 220, parade finale 184, Húc Đèn 172 — all at the 60 FPS vsync cap (p95 frame ≈ 16.8 ms once shaders are warm).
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
In `npm run dev`, `window.__thienha` is the App instance (e.g. `__thienha.startClimax()` for screenshots), extended by
`src/dev/devHooks.ts` (dynamic `import()` inside `if (import.meta.env.DEV)` — never in `dist/`): `storeRef`,
`recruitAll()`, `resetParade()`, `paradeFinale()`, `setModeDev('classic'|'parade')`, `teleport(x, z)`, `walkTo(x, z)`
(routed), `meet('suu')`, `drawCalls()`, `fps`, `ogImage()` (1200×630 data URL, used by `scripts/make-og-image.py`).
New dev-only helpers belong in devHooks.ts, not in App / ParadeController. Check with
`grep -c "ogImage\|__thienha" dist/assets/*.js` → 0.
Add `?giaothua=15` to watch the real-time Giao Thừa countdown and celebration 15 s after load.

## Verification checklist
1. `npm run typecheck` and `npm run build` pass with zero errors.
2. Load `?gift=garbage` – no crash, no banner. Load a real share link – banner shows with diacritics intact.
3. Check 375×812 portrait and 1440×900 desktop: island, lantern arc and climax horns all visible; in Rước Xuân the
   spawn view, a bridge crossing, each encounter type, a 5+ parade on a bridge, the 12/12 arc and Húc Đèn / Ngắm 360°.
4. Browser console: no 404s, no shader compile warnings.
