# Ink follow-through, phase 0 — QA checklist

Phase 0 of `docs/superpowers/specs/2026-12-05-ink-follow-through-prd.md`
(R1 to R4). Verifies `docs/superpowers/specs/2026-12-05-ink-flipbooks-design.md`
§4 (the two ink styles and the effects contract rows) against the running app,
and re-measures the frame-rate gate with the ink in the build.

Browser: `kanjifall-e2e` (port 5183, `data/e2e.db`) only, never the dev
config, which writes to the real study database.

**How this was walked (2026-12-05).** Every measurement ran against
`kanjifall-e2e`, started from the URL with `?seed=42&mode=reading&pool=n5`.
The effects walk and the frame timing ran in the Claude browser pane, a real
GPU-composited Chromium, at the pane's own size of 550×843 and a device pixel
ratio of 1. That is not the 1280×800 window the second-pass checklist used:
the canvas here has about 45% of that window's pixels. The display refreshes
at about 164 Hz, so an unloaded frame is 6.1 ms. The reduced-motion first run
ran on system Brave, headless, at 1280×800, through a temporary Playwright
script.

Numbers come from the live objects, not from reading the code. A page-side
wrapper around `PixiStage` prototype methods (imported from
`/src/render/PixiStage.ts`, the same module instance the app uses) recorded
every ink sprite's texture, alpha, tint and blend mode on each frame, and the
length of every frame. An in-page autoplayer typed the readings. For the ensō,
a wrapper on the canvas's 2D context recorded each draw. Nothing was added to
the repository for this; the probes lived only in the page.

Levels were set two ways. The first walk set `kotoba-settings-v1` in
`localStorage` before load. The second switched levels live through
`updateSettings`, with the stage running, which also covers a player changing
the setting mid-session.

## 1. Ink at each effects level (R1)

Expected values are the ink spec's §4.4 rows. Alphas are the clip's own alpha
times `inkAlpha` (1 / 0.5 / 0).

| Element | Level | Expected | Observed | Result |
|---|---|---|---|---|
| Kill slash ink | full | Glitch clip with its neon fringe | Two sprites per kill. Ink: cells `ink-slash-00` to `-23`, alpha 0.85. Fringe: additive, tint `00e5ff`, alpha 0.51 (60% of the ink), one cell ahead (`-01` to `-23`). | PASS |
| Kill slash ink | reduced | Calm clip: drawn, then faded; no fringe | One sprite per kill. Cells `ink-slash-calm-00` to `-04` in about 77 ms, then the last cell holds. Alpha starts at 0.425 and only falls, reaching 0 at the end of the same life the glitch clip has. No additive sprite, no cell from the glitch sheet. | PASS |
| Kill slash ink | off | Absent | No ink sprite. The kill adds one effect (the `×N` combo text) against seven at full. | PASS |
| Floor impact ink | full | Glitch clip in the danger colour, with fringe | Two sprites per miss. Ink: `ink-floor-00` to `-23`, tint `ff2a3c`, alpha 0.9. Fringe: additive, alpha 0.54, one cell ahead. | PASS |
| Floor impact ink | reduced | Calm clip, no fringe | One sprite per miss. Cells `ink-floor-calm-00` to `-05` in about 125 ms, tint `ff2a3c`, alpha 0.45 falling to 0. No additive sprite. | PASS |
| Floor impact ink | off | Absent | No ink sprite. | PASS |
| Ceremony ensō | full | Glitch clip with fringe; ends empty | Canvas `data-ink-style="glitch"`, opacity 0.3. 40 cells. Each frame draws the fringe at x 5 with alpha 0.6, then the ink at x 0 with alpha 1. The last cell is empty. | PASS |
| Ceremony ensō | reduced | Calm clip: circle drawn, then faded | Canvas `data-ink-style="calm"`, opacity 0.15. Cells 0 to 8 by 435 ms, then the last cell holds. Every draw is at x 0 (no fringe copy). Draw alpha only falls, reaching 0 at 2194 ms, after which the canvas holds no ink pixels. | PASS |
| Ceremony ensō | off | Absent | Not rendered (covered by `InkEnso.test.tsx`; the canvas is not in the DOM). | PASS (unit test, not walked in the browser) |
| All of the above | each × crt on/off | The ink does not depend on the CRT filter | After the run ended, with the stage still live, each level was set with `crt` on and off and one kill and one miss were played directly on the stage. The ink sprites, alphas and blend modes were identical with `crt` on and off at every level. Stage filters: full `[AdvancedBloom]` and `[AdvancedBloom, CRT]`; reduced and off `[]` and `[CRT]`. | PASS |
| Live level change | full → reduced → off, stage running | The next kill uses the new level's ink; no missing first stroke | Switched through `updateSettings` with 700 ms between the change and the kill. Each level played its own sheet on the first kill after the change, so the calm sheets were decoded in time by the settings subscription. A kill inside the decode window was not tested; by design it plays without ink rather than late. | PASS |

The calm clip plays its cells at the glitch clip's pace and lasts as long, so
a kill at `reduced` takes the same time as a kill at `full`.

## 2. prefers-reduced-motion first run

| Check | Expected | Observed | Result |
|---|---|---|---|
| First run with the media query on | effects defaults to `reduced`, so the ink is calm | Brave with `reducedMotion: 'reduce'` and empty storage: `matchMedia` true, `kotoba-settings-v1` absent, `getSettings().effects` is `reduced`, and the first ceremony's ensō canvas is `data-ink-style="calm"`. Control run with the media query off: `full` and `glitch`. | PASS |

The stage's ink was not typed through in this run. It reads the same
`visualParams(effects)` the ensō does, and §1 covers it at `reduced`.

## 3. Frame time with the ink in the build (R3)

The PRD's gate: 95% of frames at or under 16.7 ms.

| Check | Expected | Observed | Result |
|---|---|---|---|
| Wave 10+, effects full, natural play | 95% of frames ≤ 16.7 ms | The autoplayer reached wave 12 with 99 kills at the real constants. Waves 10 to 12: 8,991 frames over 54.8 s. p50 6.1 ms, p95 6.2 ms, p99 6.2 ms, slowest 30.3 ms. 0.089% of frames over 16.7 ms, none over 33.4 ms. Frames with six or more effects alive: 621, p95 6.1 ms, slowest 24.2 ms. | PASS |
| Whole run, waves 1 to 12 | Same | 43,702 frames over 266.6 s. p95 6.2 ms, 0.092% over 16.7 ms, 13 frames over 33.4 ms, slowest 54.6 ms. At most 19 effects alive and 5 words airborne. | PASS |
| Forced worst case, wave 13 | Same | Every 400 ms for 8 s, six kills and two misses were played on the stage in one frame, on top of live play: 20 bursts, up to 86 effects alive at once. 1,313 frames. p50 6.1 ms, p95 6.1 ms, p99 6.2 ms, slowest 24.3 ms. 0.076% over 16.7 ms, none over 33.4 ms. | PASS |

**Six words airborne was not reached in play.** The PRD first asked for six
airborne at wave 10 or later. At those waves a word falls faster than six
spawn intervals, so at most three were airborne (five earlier in the run).
The forced burst stands in for it: it puts sixteen ink sprites on the stage
in one frame, more than six natural kills could. PRD R3 now says this.

No fallback from R3 (drop the fringe, cap the sprites) was needed.

## 4. Asset weight

| Check | Expected | Observed | Result |
|---|---|---|---|
| `public/fx/ink/` total | ≤ 4 MB | 1.41 MB (1,475,775 bytes) across six sheets and their JSON. The three calm sheets add 213 KB: slash 59 KB + 3 KB, floor 52 KB + 3 KB, ensō 92 KB + 4 KB. | PASS |
| Glitch sheets unchanged | Re-rendering with the calm code in place gives the same files | sha256 of all three glitch sheets and their JSON matched the committed files after the change to `ink_brush.py`; `git status` shows them unmodified. | PASS |

## 5. `npm run check` / e2e (R2)

At the final tree:

```
$ npm run check
tsc -b && oxlint && vitest run --passWithNoTests
 Test Files  87 passed (87)
      Tests  735 passed (735)

$ npx playwright test -c playwright.brave.tmp.config.ts   # repo config + launchOptions.executablePath '/usr/bin/brave-browser'; temporary, deleted
  3 passed (40.6s)
```

`npm run e2e` as written needs Playwright's Chromium, which is not installed
on this machine (`npx playwright install chromium` is a download, and waits
for the owner's go-ahead). The same suite was run against system Brave
through a temporary config that spreads `playwright.config.ts` and sets the
executable path. The dev server and the e2e server share API port 8790, so
`kanjifall-dev` was stopped first.

## 6. Not covered

- **1280×800.** The pane was 550×843. Frame times at the reference window
  were not measured in this pass; the second-pass checklist's own run at that
  size predates the ink.
- **A photosensitivity analysis tool.** None was run. The ink spec §4.3
  argues the glitch is a moving form, not a brightness flash, and says so
  without a measurement.
- **The old hairline slash.** It still plays under the ink at `full` and
  `reduced`. Retiring it is R9, in phase 1.
- **The ensō at `off` in the browser.** Unit test only.
- **A kill inside the calm sheets' decode window** after a live level change.
- **The effects matrix outside the ink.** Nothing else changed in phase 0, so
  the second-pass checklist's §1 rows were not walked again.
