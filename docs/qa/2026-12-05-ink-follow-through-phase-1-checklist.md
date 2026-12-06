# Ink follow-through, phase 1 — QA checklist

Phase 1 of `docs/superpowers/specs/2026-12-05-ink-follow-through-prd.md`
(R7 to R10, and R22). Verifies `docs/superpowers/specs/2026-12-05-ink-kill-design.md`
against the running app: four slashes that never repeat, the cross-cut on a
combo step, the relit kill's own stroke, the old hairline slash gone, and the
effects contract held through `visualParams`.

Browser: `kanjifall-e2e` (port 5183, `data/e2e.db`) only, never the dev
config, which writes to the real study database.

**How this was walked (2026-12-05).** Every measurement ran against
`kanjifall-e2e`, started from the URL with `?seed=42&mode=reading&pool=n5`.

- **Frozen captures** ran on system Brave, headless, at 1280×800 (canvas
  1280×688, device pixel ratio 1), through a temporary Playwright script. The
  script stopped the stage's ticker, fixed `Math.random` so each kill drew a
  known slash, played kills directly on the stage, stepped the effects by
  hand to a chosen time, rendered one frame and took a screenshot. So each
  picture is one exact moment of one known kill, not a lucky frame.
- **Frame timing and the no-repeat count** ran in the Claude browser pane, a
  real GPU-composited Chromium (Chrome 156), with the viewport emulated at
  1280×800: the canvas was 1280×688 at a device pixel ratio of 1, the
  reference window phase 0 could not reach. The pane shows an emulated
  viewport scaled down to fit; the canvas is still drawn at its full size.
  The display refreshes at about 164 Hz, so an unloaded frame is 6.1 ms.

Numbers come from the live objects, not from reading the code. A page-side
wrapper around `PixiStage` prototype methods (imported from
`/src/render/PixiStage.ts`, the same module instance the app uses) recorded
which effects each kill added, every ink sprite's texture and blend mode, the
order of the slashes, and the length of every frame. An in-page autoplayer
typed the readings. Nothing was added to the repository for this; the probes
lived only in the page.

The captures are in `.cache/proof/phase-1/` (gitignored): one PNG per scene
and moment, `report.json` with what each kill added, and `phase-1-proof.png`,
the sheet that puts them side by side.

## 1. What a kill plays (R7, R8, R10)

Expected values are the ink-kill spec's "what a kill plays" table. "Fringe"
is the additive copy in the system colour, one cell ahead.

| Kill | Level | Expected | Observed | Result |
|---|---|---|---|---|
| Ordinary | full | Flare, one slash with its fringe | Three effects: the flare, `ink-slash-N` and its additive fringe one cell ahead. Seen with each of the four sheets (`ink-slash`, `-2`, `-3`, `-4`). | PASS |
| Combo step (×5) | full | The same, plus a second slash, mirrored, with its own fringe, and the `×N!` flash | Six effects: flare, slash and fringe, a second slash and fringe with `scale.x` negated, and `×5!`. The two slashes were different sheets (`ink-slash` and `ink-slash-3`). Both start on the kill's frame, so the cross reads as one mark while the strokes are whole (capture at 50 ms) and again when they snap back (190 ms). | PASS |
| Combo 4, then 5 | full | Only the fifth is a cross-cut | The kill at combo 4 added three effects, the kill at combo 5 six. | PASS |
| Relit (word had gone dark) | full | Flare, the relit stroke with its fringe instead of a slash, the glyph relighting, the `relit` label | Five effects: flare, `ink-relit` and its fringe, the glyph, `relit`. No slash sheet on that kill. The stroke rises steeply through the word where every slash runs shallow. | PASS |
| Ordinary | reduced | One calm sprite, no fringe | Flare and `ink-slash-2-calm`. No additive sprite, no cell from a glitch sheet. `inkAlpha` 0.5. | PASS |
| Combo step | reduced | Two calm sprites, the second mirrored | Flare, `ink-slash-calm`, `ink-slash-3-calm` mirrored, `×5!`. | PASS |
| Relit | reduced | The calm relit stroke | Flare, `ink-relit-calm`, the glyph, `relit`. | PASS |
| Combo step and relit | off | Nothing | Neither kill added any effect: no flare, no ink, no label (`killFlash` 0, `particleScale` 0, `inkAlpha` 0). The word is simply gone, and the score and combo in the HUD carry the state. | PASS |

## 2. The four slashes (R7)

| Check | Expected | Observed | Result |
|---|---|---|---|
| Four different strokes | Told apart at a glance, same family | Four kills side by side, one per sheet, at 50, 130 and 190 ms: a long low thin stroke, a short steep heavy one, a swayed dry one, and the original. They differ in angle, length, bow, hook and dryness, not only in the noise seed. | PASS (owner's eye still to judge) |
| No immediate repeat, by rule | Never the sheet played last | `nextSlashClip` leaves the last sheet out of the draw; its unit tests cover every last sheet, a 2,000-roll run, and bad rolls. | PASS (unit test) |
| No immediate repeat, in play | Same | Autoplayed run to wave 13: 133 strokes over 111 kills (22 of them the second stroke of a cross-cut). No stroke used the same sheet as the one before it. | PASS |
| All four are used | Roughly even | 31 / 33 / 37 / 32 over those 133 strokes. | PASS |
| Four kills in one moment | Reads as four cuts, not one stamp | Burst of four kills on one frame at combo 6 to 9: four different sheets (`-2`, `-3`, the original, `-4`). Captured at 120 and 190 ms. | PASS |
| Cross-cuts in play | One every fifth combo step | 22 cross-cuts over a combo that ran to 111 unbroken: one each at 5, 10, … 110. | PASS |

## 3. The hairline slash is gone (R9)

| Check | Expected | Observed | Result |
|---|---|---|---|
| No procedural slash under the ink | A kill adds no stroke but the sheet's | At `full` an ordinary kill adds exactly three effects (flare, ink, fringe). In phase 0 the same kill carried the hairline as well. | PASS |
| Nothing left in the code | The slash constants, `slashFrame`, `slashHeightPx`, `MOTION.slashMs` and `--duration-slash` removed | `grep -rn "slashMs\|duration-slash\|slashFrame\|slashHeightPx\|SLASH_STROKE" src` returns nothing. The token parity test passes without the token. | PASS |

## 4. No renderer path branches on `effects` directly (R22)

| Check | Expected | Observed | Result |
|---|---|---|---|
| The kill's labels | Gated by a `visualParams` field | `killFlash` (1 / 1 / 0). | PASS |
| Particle counts | Same | `particleScale` (1 / 0.5 / 0), read through `burstCount(scale, base)`. | PASS |
| Bloom | Same | `bloom` (1 / 0 / 0) in `filters.ts`. | PASS |
| Nothing else | No `effects ===` comparison left under `src/render` | `grep -rn "effects ===\|effects !==" src/render` returns nothing. | PASS |

## 5. Frame time with the new kill (R3's gate, re-measured)

The PRD's gate: 95% of frames at or under 16.7 ms. Effects `full`, canvas
1280×688.

| Check | Expected | Observed | Result |
|---|---|---|---|
| Wave 10+, natural play | 95% of frames ≤ 16.7 ms | Waves 10 to 13: 10,967 frames over 66.8 s. p50 6.1 ms, p95 6.1 ms, p99 6.2 ms, slowest 30.4 ms. 0.109% of frames over 16.7 ms, none over 33.4 ms. Frames with four or more effects alive: 552, p95 6.2 ms, slowest 12.2 ms. | PASS |
| Whole run, waves 1 to 13 | Same | 43,352 frames over 264.3 s. p95 6.2 ms, 0.125% over 16.7 ms, none over 33.4 ms, slowest 30.4 ms. All three lives kept, 111 kills. | PASS |
| Forced worst case, waves 13 to 14 | Same | Every 400 ms, six kills and two misses were played on the stage in one frame, on top of live play. Every kill was a cross-cut (combo 20) and one of the six was a relit kill, which by the kill's rules is 28 ink sprites started in one frame. 17 bursts, up to 100 effects alive at once. 1,106 frames over 6.8 s. p50 6.1 ms, p95 6.2 ms, p99 6.2 ms, slowest 36.4 ms. 0.362% over 16.7 ms, one frame over 33.4 ms. | PASS |

The forced case is heavier than phase 0's (86 effects alive, no cross-cuts)
and it cost one long frame of 36 ms in 6.8 s. Natural play at wave 10 and
later never held more than six effects at once.

No fallback (drop the fringe on the second cut, cap the sprites) was needed.

## 6. Asset weight

| Check | Expected | Observed | Result |
|---|---|---|---|
| `public/fx/ink/` total | ≤ 4 MB | 2.78 MB (2,779,259 bytes) across fourteen sheets and their JSON. Phase 1 added 1.30 MB: `ink-slash-2` 223 KB, `-3` 352 KB, `-4` 260 KB, `ink-relit` 220 KB, and their calm sheets 45, 65, 52 and 34 KB. | PASS |
| The original slash unchanged | Re-rendering with the variant code in place gives the same files | `ink-slash` and `ink-slash-calm` re-rendered byte for byte; `git status` shows them unmodified. | PASS |
| Sheet and code agree | The JSON beside each sheet matches `INK_SHEETS` | `inkFlipbook.test.ts` checks all fourteen. | PASS |

Texture memory is not a file-size matter and was not measured: by arithmetic
the five kill sheets decode to about 64 MB at `full` (ink-kill spec §7).

## 7. `npm run check` / e2e

At the final tree:

```
$ npm run check
tsc -b && oxlint && vitest run --passWithNoTests
 Test Files  87 passed (87)
      Tests  793 passed (793)

$ npx playwright test -c playwright.brave.tmp.config.ts   # repo config + launchOptions.executablePath '/usr/bin/brave-browser'; temporary, deleted
  3 passed (42.0s)
```

As in phase 0, `npm run e2e` as written needs Playwright's Chromium, which
is not installed on this machine, so the suite ran against system Brave
through a temporary config.

## 8. Not covered

- **The owner's eye.** Whether the four slashes read as one family, whether
  the cross-cut is the right amount of emphasis, and whether the relit stroke
  is different enough are judgements, and they are still open.
- **The `relit` label sits on the stroke.** At `full` the label is drawn over
  the top of the rising stroke. It is legible in the captures; nothing was
  moved.
- **A relit kill in natural play.** The autoplayer never missed, so no word
  went dark. The relit stroke was seen in the frozen captures and in the
  forced burst only.
- **A relit kill on a combo step, as a capture.** The rule (relit stroke plus
  a mirrored slash) ran 17 times in the forced burst, but there is no frozen
  picture of it.
- **A photosensitivity analysis tool.** None was run. The cross-cut puts more
  ink on one frame than a single slash, at a lower alpha for the second cut
  (0.8 of the first); that is argued in the spec, not measured.
- **`crt` on and off, a live level change, and the prefers-reduced-motion
  first run.** Walked in phase 0 for the single slash and not walked again.
  The new clips go through the same `pushInkStroke` path and the same
  settings subscription.
- **Texture memory on a real device.** Arithmetic only.
- **The effects matrix outside the kill.** The floor impact and the ensō did
  not change in phase 1.
