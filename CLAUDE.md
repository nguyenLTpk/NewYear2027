# Mùi Húc Bay (Đinh Mùi 2027)

One-screen 3D game + greeting card. The sender's link carries something to leave behind and a wish; the recipient makes
Mùi, a chibi Bát Tràng goat, headbutt a giant block calendar with that text. It fractures for real, dusk is wiped into
the first morning and the wish appears. Vite + TypeScript (strict) + Three.js, plain DOM overlay, static build, no backend.
The previous product (zodiac archipelago) is preserved on branch `quan-dao-ruoc-xuan`; do not merge it back.

## Commands
- `npm run dev`, `npm run typecheck`, `npm run build` (must be clean), `npm run preview`
- `python scripts/qa.py http://localhost:5173/ [group …]`: acceptance checks, each group under a minute. Run at most two
  groups at once (each drives a GPU browser). `QA_BUILD=http://localhost:4173/ … load` tests the production bundle.
- `python scripts/make-og-image.py`: regenerates `public/og-image.jpg`. `SITE_URL=https://… npm run build` for real links.

## Product rules
- **One hit is enough**: every outcome (weak, good, perfect, over) breaks the calendar and shows the whole wish.
- **After the first hit there is always a next step**: "Húc xin chữ". The hit writes the word, so each outcome gives its own
  hand (bay bổng, vững vàng, run run, lem móng dê). Never turn it into a picture generator that ignores the hit.
- Nothing about words, streaks or challenges appears before the first wish. Three buttons on a result, never more.
- A challenge (`dare`) is opt-in and never offered for elders, parents or teachers (`CIRCLES[].play`).
- A named received gift turns the main button into "Chúc lại {from}". A reply answers the gift from the link (`received`), never
  `current`; it carries no `dare`, and the received word only goes back to the person who sent it.
- The spring scene (`src/spring.ts`) lives only beside a finished wish: no buttons, no timer, no penalty, one short hint at a time
  (bubble + pointing hand + halo on the same thing: Mùi, blossoms to 5/5, bell, next bud; one tour of the unknown when idle, then rest),
  never in word rounds or behind the composer. Nothing in it may cover the wish, the buttons or Mùi.
- No currency, shop, collection screen or mode switch.
- No intro, no start button, one instruction at a time, no HUD, currency or menus before the first hit.
- Mùi is on the recipient's side. Presets avoid money, marriage, getting hired or fired, weight and looks.
- The wish is crisp HTML text, never particles or bloom.
- No timing bar: the player judges Mùi's hind hooves against the golden line on the tray (horn glow, bell and haptics help).
- Acceptance criteria are in `docs/ACCEPTANCE.md`; Codex tests and approves (see `AGENTS.md`).

## Hard rules
- Zero external assets: no models, images, HDRIs, audio files. Only Google Fonts (Be Vietnam Pro) with system fallback;
  `public/og-image.jpg` is only for link previews. `base: './'` stays.
- Vietnamese strings are NFC, UTF-8. Link data goes through `encodeGift` / `decodeGift`; user text only through
  `textContent`, `value` or canvas, never `innerHTML`.
- Old links must keep opening: extend the `?m=` array at the end, keep `?gift=` decoding.

## Architecture
- `src/main.ts`: rounds (`old` = calendar and wish, `word` = red paper and word), current gift, streak and best streak, input (one finger / mouse / Space; second fingers ignored; blur cancels), sound
  preference, keepsake photo. `window.__mui` exists only in dev; `?now=<ISO>` previews another date in dev.
- `src/game.ts`: `Game`: phases `ready → charge → run → after → done → drop → ready`. Outcome from the charge and `zoneFor(streak)`.
  Choreography uses `at(simSeconds, fn)`; `slow`, `stop`, `rush` scale simulated time. Camera poses are `Shot`s (focus,
  NDC position, world size to fit) applied with `setViewOffset`. `step(ms)`, `force(outcome)`, `boxes()` are test hooks.
  `poke(x, y)`: taps on Mùi in `done` (bell, wiggle, sneeze in turn).
  `act(kind)`: Mùi joining in with the spring scene; `seat()`: its resting box on screen.
- `src/spring.ts`: blossoms, branch rounds, bell, lantern, fireworks, wind and swallow on one 2D canvas between the 3D canvas and
  the DOM, with its own clock. Layout is the free space left and right of `seat()`; `protect()` clips out wish, buttons and Mùi. Input
  comes from `main.ts` (`down`, `move`, `up`, `key`) before `poke`. `step(ms)` and `probe()` are test hooks. Hints fit three lines at 75 px.
  `primaryGuide()` picks the next step, `steer()` the current hint (`guide`), `aim()` where the hand points, `obey()` does it (Space, or a tap
  on the hand). `View.tip` takes the first `TipSpot` that fits: above Mùi's head, else at its feet. Key M = `Spring.pet()`.
  `src/core/rhythm.ts`: rules of the bell game, no drawing or sound. `src/scene/spring-art.ts`: the drawings and `huesFor(round)`.
- `src/flat.ts`: `Play` interface + `FlatPlay`, the page used when WebGL is missing.
- `src/scene/mui.ts`: the goat. Everything it does is a damped pose target (`headPitch`, `gait`, `splay`, `face`…).
- `src/scene/calendar.ts`: the block. Page canvas (text auto-fit over all line breaks), face moods, Voronoi fracture into
  a `BatchedMesh`, shard physics, `sweep()` clears debris around Mùi. Broken edges use a flat strip at the texture bottom.
- `src/scene/stage.ts`: full-screen poster shader (two nights via `setScenery`, one day, circular wipe, Đông Hồ clouds), lacquer tray,
  golden line, three lights with one 1024 shadow map. `src/scene/confetti.ts`: one instanced draw, GPU animated; dust.
- `src/ui/view.ts` + `src/style.css`: DOM. The composer reports its height through `onSheet` so the camera makes room.
- `src/share/gift.ts`: link array `[2, from, to, leave, wish, word?, dare?, pair?]` (`''` and `0` hold empty places), copy, native share.
  `src/share/card.ts`: 1080 × 1350 PNGs (impact photo, word, reply with two words). `src/data/topics.ts`: 31 pairs grouped by recipient. `src/data/words.ts`: 12 words, 4 hands, offers
  (words never asked for come first).
- `src/share/brush.ts`: calligraphy without a font. `GLYPHS` are hand-plotted strokes, `SPELL` spells each word, `HANDS` changes
  how the same strokes are written, `RHYTHM` how fast (seal last, ≤ 1.8 s, same final picture as `draw(1)`). A new word needs its letters in `GLYPHS` and a line in `SPELL`.
-
  `src/core/season.ts` (wording by Vietnam time), `src/core/audio.ts` (Web Audio synth; music and sfx buses).

## Measured decisions, do not undo without measuring
- No composer, no bloom: direct render with MSAA.
- The keepsake photo renders on the main canvas and is painted over in the same task. Resizing the canvas cost +350 MB of
  GPU memory; an off-screen target needs a second set of programs (0.8 s stall at 4× CPU throttle).
- `warmUp()` compiles shards and confetti before the first frame; keep new materials visible there.
- Pixel ratio is capped at 2 and drops automatically on slow frames; slow devices also refresh shadows every other frame.
- `Mui.mergeParts()` joins static parts per joint and material. Parts that move on their own go into its `moving` set.
- Vietnamese comes first in `brush.ts`: tone marks never shake, no drips and no fat drops near letters (they read as marks).
- Speed depends heavily on power mode. Compare against another commit in the same minute before calling it a regression.
