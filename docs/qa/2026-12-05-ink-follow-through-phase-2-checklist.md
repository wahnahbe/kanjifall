# Ink follow-through, phase 2 — QA checklist

Phase 2 of `docs/superpowers/specs/2026-12-05-ink-follow-through-prd.md`
(R11, R12, R21). Verifies `docs/superpowers/specs/2026-12-05-ink-miss-design.md`
against the running app: floor ink that tells a lapse from a lesson, a wrong
answer that can be seen, and a wave header no word is drawn under.

Browser: `kanjifall-e2e` (port 5183, `data/e2e.db`) only, never the dev
config, which writes to the real study database.

**How this was walked (2026-12-05).** Every measurement ran against
`kanjifall-e2e`, started from the URL with `?seed=42&mode=reading&pool=n5`.

- **Frozen captures** ran on system Brave, headless, at 1280×800 (canvas
  1280×688, device pixel ratio 1, 52 px words), through a temporary
  Playwright script. For the stage, the script stopped the ticker, fixed
  `Math.random`, played misses directly on the stage, stepped the effects by
  hand to a chosen time, rendered one frame and took a screenshot. For the
  wrong answer, which is DOM and CSS, it replaced `requestAnimationFrame`
  with a queue it pumped by hand and held the frame's CSS animation at a
  chosen age. So each picture is one exact moment of one known event.
- **The header in play** ran in real time, at `full` in the Claude browser
  pane and at all three levels on the same headless Brave: an in-page
  autoplayer typed the readings, and an observer, running after the game's
  own loop in every frame, compared each word's box with the header's and
  read the header's computed opacity.
- **Frame timing** ran in the Claude browser pane, a real GPU-composited
  Chromium, with the viewport emulated at 1280×800 (canvas 1280×688, device
  pixel ratio 1). The display refreshes at about 164 Hz, so an unloaded
  frame is 6.1 ms.

Numbers come from the live objects, not from reading the code. Page-side
wrappers around `PixiStage` prototype methods (imported from
`/src/render/PixiStage.ts`, the same module instance the app uses) recorded
what each miss added to the stage. Nothing was added to the repository for
this; the probes lived only in the page.

The captures are in `.cache/proof/phase-2/` (gitignored): one PNG per scene
and moment, a `report-*.json` per scene, and `phase-2-proof.png`, the sheet
that puts them side by side.

## 1. What a miss plays (R11)

Expected values are the ink-miss spec's §3.1 and §6. Three misses were
played on one frame: a plain word, a lit word and a dark word.

| Miss | Level | Expected | Observed | Result |
|---|---|---|---|---|
| Lesson (plain) | full | Unchanged: the splash in danger with its fringe, droplets, the glow | The full reveal line, `ink-floor` in `#ff2a3c` at 0.90, its additive fringe in `#00e5ff` at 0.54 one cell ahead, the impact glow, 7 droplets. | PASS |
| Lapse (lit) | full | The snuff in dead ink, no fringe, no droplets | The lapse reveal (reading, kanji, `YOU HAD THIS`), the dying glyph, `ink-snuff` in `#737d97` at 0.85, the impact glow. No additive sprite, 0 droplets. | PASS |
| Second drop (dark) | full | The same ink as the lapse | The full reveal line in dead ink, `ink-snuff` in `#737d97` at 0.85, the impact glow. No additive sprite, 0 droplets. | PASS |
| All three | full | Glow, deadline flicker and jolt shared | The shake and the deadline flicker were both running after the three misses; each miss added its own glow. | PASS |
| Lesson | reduced | Calm splash, half the droplets | `ink-floor-calm` at 0.45, no fringe, 4 droplets, the impact glow (`impactAlpha` 0.5). | PASS |
| Lapse, second drop | reduced | Calm snuff | `ink-snuff-calm` in `#737d97` at 0.42 (0.425), no fringe, 0 droplets. | PASS |
| All three | reduced | No shake, no flicker | Neither was running. | PASS |
| All three | off | The reveal and nothing else | Each miss added its reveal only: no ink, no glow, no droplets, no shake. | PASS |
| `crt` on and off | each level | The same things per miss | The three misses added identical lists with `crt` on and off at every level. Only the stage filter differs: bloom / bloom and CRT at `full`, none / CRT at `reduced` and `off`. | PASS |
| Told apart | full, reduced | By shape, not only colour | Captured at 90, 220 and 400 ms (`miss-*.png`): the splash is wide and low with red droplets, the snuff is one narrow thread about three and a half word-heights tall. | PASS (owner's eye still to judge) |
| Q4 comparison | full | The same lapse in dead ink and in danger red | `q4-220.png`: the built snuff beside the same sprite forced to `#ff2a3c`. **Amended 2026-12-06 (Q4).** Captured again more fully for the decision, with a lesson beside both, at four moments at `full` and two at `reduced` (`.cache/proof/q4/q4-compare.png`). The tint was the only thing forced: `ink-snuff-00` at `#ff2a3c`, alpha 0.85 as built (0.425 at `reduced`), no fringe, no droplets. | Captured; the owner's call. **Amended 2026-12-06 (Q4).** The owner kept dead ink |

## 2. A wrong answer (R12)

`ん` was submitted with no such word in the air. Ages are since the
rejection.

| Check | Level | Expected | Observed | Result |
|---|---|---|---|---|
| The frame, state | full, reduced, off | Danger for 220 ms, stepped | The frame span's opacity was 1 at 40 ms and at 110 ms and 0 at 240 ms at all three levels, in `rgb(255, 42, 60)`. Sampled at those three ages only; the rule is `steps(1, end)`, which a unit test also asserts. | PASS |
| The strike | full | Glitch clip, 0.75 | `data-ink-style="glitch"`, opacity 0.75, 156 × 39 px. 2,492 inked pixels at 40 ms, 1,669 at 110 ms (torn), 0 at 240 ms. | PASS |
| The strike | reduced | Calm clip, half alpha | `data-ink-style="calm"`, opacity 0.375. 2,220 inked pixels at 40 ms, 2,197 at 110 ms (whole, fading by alpha), 0 at 240 ms. | PASS |
| The strike | off | Absent | No strike canvas in the DOM. | PASS |
| Nothing moves | all | The buffer's box unchanged by the cue | The buffer's rect was (590.11, 716.28, 99.77 × 55.44) before the rejection and at 40 and 110 ms into it, at every level. | PASS |
| Nothing waits | all | A key typed during the cue appears at once | `ね` typed at 110 ms was in the buffer on the same pump, with the frame still red; the buffer grew to fit it as it always does. | PASS |
| The engine | all | Unchanged | `wrongSubmits` went 0 to 1 and the combo to 0, as before this phase. | PASS |
| Reduced-motion first run | no stored settings, `prefers-reduced-motion: reduce` | The `reduced` behaviour | The calm strike at 0.375 and the stepped frame, the same numbers as the `reduced` row. | PASS |
| Quieter than a miss | full | No glow, jolt, droplets or reveal | The cue is the frame and the strike, inside 156 × 55 px at the buffer. Nothing was added to the stage. | PASS (owner's eye still to judge) |

Not re-checked with `crt` on: the cue is DOM over the machine band, outside
the stage's filter.

## 3. The wave header (R21)

A word's box is `PixiStage.wordBoxes()`; "over" below means that box
strictly overlaps the header's, with no pad. "Shown" means the header's
computed opacity is above 0.

| Check | Level | Expected | Observed | Result |
|---|---|---|---|---|
| A centre-lane spawn, frozen | full | The header is not drawn while the word is on it | `header-full-ducked.png`: 人 square on the header's slot in wave 2, the header gone. `header-full-before.png` is the same frame with the attribute taken off, the old behaviour: the word over `第2波`. `header-full-back.png`: the word below, the header back. | PASS |
| Never drawn together, in play | full | No frame with a word over a shown header | Browser pane, real GPU, canvas 1280×688, waves 1 to 6: 18,502 frames, 36 spawns, 6 of them in the centre lane. 1,668 frames with a word over the header's box; the header was shown in none of them (highest opacity on such a frame: 0). | PASS |
| Same | reduced | Same | Headless, 683 frames, 13 spawns, 3 in the centre lane: 95 overlap frames, shown in 0. | PASS |
| Same | off | Same | Headless, 4,492 frames, 24 spawns, 5 in the centre lane: 529 overlap frames, shown in 0. | PASS |
| It ducks once per word | all | One duck for each centre-lane spawn, none for other lanes | 6 ducks for 6 centre spawns in the pane run; 3 for 3 at `reduced`; 5 for 5 at `off`. At 1280 wide no other lane reaches the header. | PASS |
| Out at once | all | Opacity 0 on the first overlapping frame | Follows from the row above: no overlap frame had any opacity. | PASS |
| Back by the header's rule | full, reduced | Bled in over `--duration-bleed` (260 ms) | Opacity was 0 on the frame the attribute came off, and reached 1 after 249 to 255 ms in the pane (six returns). Headless, at 8 to 15 frames a second, the same return read 317 to 467 ms, which is the frame length, not the transition. | PASS |
| Back at once | off | No transition | Opacity was 1 on the frame the attribute came off, all five times. | PASS |
| The headless run at `full` | | | 603 frames, 4 centre spawns, 61 overlap frames, shown in 0. Software rendering with bloom runs at about 8 frames a second there, which is why the pane run is the `full` evidence. | PASS |

The play runs lost no lives. No page errors in the headless runs; the pane's console was not read.

## 4. Frame time (R3's gate, re-measured)

The PRD's gate: 95% of frames at or under 16.7 ms. Effects `full`, canvas
1280×688 for the whole run (the stage's size was recorded on every frame).
The autoplayer also submitted a wrong answer before every sixth word, so
the cue played throughout: 19 wrong answers in natural play.

| Check | Expected | Observed | Result |
|---|---|---|---|
| Wave 10+, natural play | 95% of frames ≤ 16.7 ms | Waves 10 to 14: 12,568 frames over 76.8 s. p50 6.1 ms, p95 6.2 ms, p99 6.2 ms, slowest 36.4 ms. 0.167% of frames over 16.7 ms, two over 33.4 ms. Frames with four or more effects alive: 545, p95 6.2 ms, slowest 24.2 ms. | PASS |
| Whole run, waves 1 to 14 | Same | 45,581 frames over 278.9 s. p95 6.2 ms, 0.171% over 16.7 ms, three over 33.4 ms, slowest 36.4 ms. All three lives kept, 116 kills. | PASS |
| Forced worst case, wave 14 | Same | Every 400 ms, on one frame and on top of live play: six kills, each a cross-cut (combo 20) and one of them relit; three misses, a lesson, a lapse and a second drop; and a wrong answer. 21 bursts, up to 104 effects alive at once. 1,268 frames over 8.0 s. p50 6.1 ms, p95 6.2 ms, p99 12.2 ms, slowest 48.6 ms. 0.631% over 16.7 ms, two frames over 33.4 ms. | PASS |

The forced case is heavier than phase 1's (100 effects alive, two misses,
no wrong answers) and its slowest frame is longer, 48.6 ms against 36.4.
Natural play never held more than six effects at once.

A first attempt at this run is not reported: the pane dropped its emulated
size part of the way through, so its canvas was 546×725. Its percentiles
were the same (6.1, 6.2 and 6.2 ms), and it is not evidence for 1280×688.

No fallback was needed.

## 5. Asset weight

| Check | Expected | Observed | Result |
|---|---|---|---|
| `public/fx/ink/` total | ≤ 4 MB | 2.93 MB (2,934,796 bytes) across eighteen sheets and their JSON. Phase 2 added 156 KB: `ink-snuff` 78 KB, `ink-strike` 27 KB, and their calm sheets 20 and 8 KB. | PASS |
| The earlier sheets unchanged | No other file in the folder modified | `git status` shows only the eight new files under `public/fx/ink/`. | PASS |
| Sheet and code agree | The JSON beside each sheet matches `INK_SHEETS` | `inkFlipbook.test.ts` checks all eighteen. | PASS |

## 6. `npm run check` / e2e

At the final tree:

```
$ npm run check
tsc -b && oxlint && vitest run --passWithNoTests
 Test Files  88 passed (88)
      Tests  854 passed (854)

$ npx playwright test -c playwright.brave.tmp.config.ts   # repo config + launchOptions.executablePath '/usr/bin/brave-browser'; temporary, deleted
  3 passed (43.5s)
```

As in phases 0 and 1, `npm run e2e` as written needs Playwright's Chromium,
which is not installed on this machine, so the suite ran against system
Brave through a temporary config.

## 7. Not covered

- **The owner's eye.** Whether the snuff reads as a light going out, whether
  a wrong answer is noticed with sound off, and Q4 (dead ink or danger red)
  are judgements, and they are still open. **Amended 2026-12-06 (Q4).** Q4 is decided: dead
  ink, as built. The other two are still the owner's.
- **The thread crosses the lapse reveal.** The snuff rises from the point
  the word landed, which is where the reveal is centred, so for its 600 ms
  the thread stands behind the reading. The reveal is drawn over it and
  outlasts it by a second. Nothing was moved.
- **A lapse or a second drop in natural play.** The autoplayer does not
  miss. The snuff was seen in the frozen captures and in the forced bursts
  only.
- **The strike sits left of the buffer's centre.** The stroke is heavy
  where the brush lands and dry at its far end, so its weight is over the
  `IN` label and it thins toward the caret. That is the clip as drawn.
- **The ceremony's ensō after the player moved.** `InkEnso` now calls the
  shared `playInkCanvas`. That function was run in the browser with the
  ensō's own sheets and options and drew, fringed at `glitch` and unfringed
  at `calm`, and was empty by the end of its life; the component's unit
  tests and the import flow's ceremony in the e2e suite pass. A ceremony was
  not watched on screen.
- **Score and combo.** The outer lanes run under those HUD blocks. Not part
  of F7 and not measured.
- **A window narrower or shorter than 1280×800,** and recall mode, for the
  header. The duck works from boxes, so both should follow; neither was
  walked.
- **A photosensitivity analysis tool.** None was run.
- **Texture memory on a real device.** Arithmetic only (ink-miss spec §7).
