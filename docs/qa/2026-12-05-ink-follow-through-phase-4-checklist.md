# Ink follow-through, phase 4 — QA checklist

Phase 4 of `docs/superpowers/specs/2026-12-05-ink-follow-through-prd.md`
(R14 to R17). Verifies `docs/superpowers/specs/2026-12-05-ink-moments-design.md`
against the running app: a brushed stroke where the wave-clear confetti was,
a mark for a wave with no mistake in it, one beat of ink between the last
life and the results, and a seal beside a cleared tier.

**Amended 2026-12-06 (the wash).** The stroke checked below at wave clear
and at a lost run (the rows naming `sweep`) was replaced the same day by a wash
over the whole field, and `ink-sweep` is deleted. Those rows record what was
true when they were walked. The wash is checked in
`2026-12-06-ink-wash-checklist.md`.

Browser: `kanjifall-e2e` (port 5183, `data/e2e.db`) only, never the dev
config, which writes to the real study database.

**How this was walked (2026-12-06).**

- **Real runs on a stepped clock.** A temporary Playwright script on system
  Brave, headless, at 1280×800, opened `?seed=42&mode=reading&pool=n5` once
  per effects level, paused the page's clock and stepped it. A bot typed the
  readings: wave 1 clean, wave 2 clean, wave 3 with one wrong answer, wave 4
  left alone until the run was lost; then Revenge round from the results,
  played clean to its cap of five waves. `/api/plan` was intercepted so a
  later fetch reports the tier one higher and the real results screen shows
  the tier line. The stage's `playWaveClear` and `playRunEnd` were wrapped to
  log what they put on the stage. Frames were captured at fixed times after
  each moment. Because the clock is stepped, the times in §1 to §4 are the
  game's own, not the test machine's.
- **Key timing** ran in the Claude browser pane, a real GPU-composited
  Chromium 156, in real time, with synthetic `keydown` and `pointerdown`
  events dispatched on the window a set time after the stage's
  `playRunEnd`. It was also run in the headless Brave with trusted keys, on
  its software renderer; those numbers are in §7, because they are slower
  and say more about the renderer than the game.
- **Frame timing** ran in the pane with the viewport emulated at 1280×800
  (canvas 1280×688, device pixel ratio 1, about 164 Hz, so an unloaded frame
  is 6.1 ms). Effects `full`, sound on at volume 0, after a real click. It
  was run twice: once as first built, and again after the fix in spec §6.3.
- **The effects matrix** called the three stage moments directly on a live
  stage at each level, with `crt` off and on, and once with nothing stored
  and `prefers-reduced-motion` emulated.

No page errors in any headless run.

## 1. Wave clear (R15)

| Check | Expected | Observed | Result |
|---|---|---|---|
| A brushed mark across the top | `sweep`, in ink with the cyan fringe, at `full` | Two sprites added by `playWaveClear`: the fringe, `ink-sweep` in `#00e5ff`, additive, alpha 0.48; the ink, `ink-sweep` in `#f6f1e6`, alpha 0.80. Life 600 ms. | PASS |
| The confetti is gone | No dots | `confettiSweep` is deleted; the captures show the stroke and no particles from the top. The results screen has no `.confetti` node at any level (0 counted). | PASS |
| Clear of the HUD and the notice line | Under both | At 1280×800 the stroke spans about y 150 to 220. The HUD's top row ends at 70 px and the notice line ("Tier 3 isn't solid yet") is at 104 to 120 px, readable in every frame. As first built (0.2 of the field's height) the stroke crossed the notice line; it was moved to 0.27 and re-captured. | PASS, after a fix |
| Clear of the lanes before the next word | Gone before the next wave | Life 600 ms; the pause is 1500 ms. At 900 ms the field is empty in the capture. | PASS |
| The pause is not longer | 1500 ms | 1504 ms on the stepped clock from the last wave clear to the next event (the capped run's game over), at all three levels. | PASS |
| `reduced` | Calm, half alpha, no fringe | One sprite: `ink-sweep-calm`, `#f6f1e6`, alpha 0.40, life 600. | PASS |
| `off` | No ink | No sprite added. The wave number and the voice are untouched. | PASS |

## 2. A perfect wave (R17)

| Check | Expected | Observed | Result |
|---|---|---|---|
| Wave 1 does not count (Q10b) | No mark after a clean wave 1 | No `perfect` label and no ensō, at all three levels. | PASS |
| A clean wave 2 is marked | Label and ensō beside 第2波 | Label present; ensō canvas present with `data-ink-style` `glitch` at `full`, `calm` at `reduced`. At `off` the label is present and there is no canvas. | PASS |
| A wrong answer disqualifies (Q10a) | No mark after wave 3, cleared with one wrong answer and no life lost | No label, no ensō, at all three levels; lives still 3. | PASS |
| It comes down | Gone when the next wave starts | Label still up at the end of the pause, gone when wave 3 starts. | PASS |
| Beside the header, not clipped | Whole mark on screen | In the 2× close-up the ensō is to the right of 第2波 and wholly inside the screen, with `PERFECT` to its right. | PASS |
| Derived from events, no engine change | `src/engine/` untouched | `git status` shows no file under `src/engine/` or `server/`. | PASS |
| Over a long run | Every clean even wave, no odd one | Pane, 16 waves, a wrong answer thrown into the odd waves: 8 marks by the end of wave 16, the number of even waves. | PASS |

## 3. Game over (R16)

| Check | Expected | Observed | Result |
|---|---|---|---|
| The results are held | Not on screen at the game over | `full` and `reduced`: no results in the frame of the game over, none at 1160 ms, present by 1220 ms (lost) and 1210 ms (cleared), on the stepped clock. | PASS |
| One ink beat, lost | `sweep` mirrored, vermillion, through the middle | Fringe `#00e5ff` additive 0.54 and ink `#ff2a3c` 0.90, both mirrored, life 1200. Four words were still on the field and are drawn over the stroke, in their own colours. | PASS |
| A cleared run differs | Ensō, in ink, on an empty field | Fringe `#00e5ff` 0.48 and ink `#f6f1e6` 0.80, `ink-enso`, life 1200; no words on the field; heading "Revenge complete" against "Run over". | PASS |
| `reduced` | Calm, half alpha | Lost: `ink-sweep-calm` `#ff2a3c` 0.45, mirrored. Cleared: `ink-enso-calm` `#f6f1e6` 0.40. Beat held the same 1200 ms. | PASS |
| `off` | No beat | Results in the same frame as the game over, lost and cleared. No sprite added. | PASS |
| Play again is reachable at once | Focused when the results mount | `Play again` is the focused element in every run, at every level. | PASS |

Key timing, GPU pane, `full`, real time. Times are from the stage's
`playRunEnd`; the results are looked for once a frame (6.1 ms).

| Pressed | Results arrived | Run restarted? | Result |
|---|---|---|---|
| Nothing | 1203.7 ms | No | PASS |
| A letter at 60 ms | 261.0 ms | No | PASS |
| Enter at 60 ms | 265.0 ms | No. Still "Run over" 400 ms later, Play again focused | PASS |
| A letter at 31 ms, Enter at 120 ms | 261.5 ms | No | PASS |
| Space at 530 ms | On the next frame (528 to 534 ms) | No | PASS |
| A click at 530 ms | 531.7 ms | No | PASS |
| Shift at 100 ms, a held key repeating at 200 ms | 1205.7 ms: neither counts | No | PASS |

## 4. The tier seal (R14)

| Check | Expected | Observed | Result |
|---|---|---|---|
| A brushed mark in a DOM canvas | The seal beside the tier line | `full`: a canvas with `data-ink-style="glitch"` left of "N5 tier 2 cleared — tier 3 is next."; in the 2× close-up it tears in over the first 340 ms and at 600 ms is whole: a square frame with 上 inside, cream with a cyan edge. | PASS |
| It stays | Still there after its life | Whole and untorn at 600 ms, 120 ms after its 480 ms life, and in the later full-screen capture. | PASS |
| `reduced` | Calm, no confetti | `data-ink-style="calm"`; no tear in any frame; no confetti node. | PASS |
| `off` | The plain line | The line alone: no canvas, no `tier-celebration` wrapper. | PASS |
| The fanfare plays once | Unchanged | Unit test only (`ResultsScreen.test.tsx`, under StrictMode): one call. Not listened to. | PASS (unit) |
| Not vermillion | Ink colour | The seal's ink is `--color-ink`; nothing on the results screen but the missed words is red. | PASS |

## 5. Effects matrix

Stage ink added by each call, read off the live stage.

| Level | Wave clear | Run lost | Run cleared | Same with `crt` on |
|---|---|---|---|---|
| `full` | sweep, fringe 0.48 + ink 0.80 | sweep mirrored, fringe 0.54 + vermillion 0.90 | ensō, fringe 0.48 + ink 0.80 | Yes |
| `reduced` | calm sweep 0.40 | calm sweep mirrored, vermillion 0.45 | calm ensō 0.40 | Yes |
| `off` | nothing | nothing | nothing | Yes |
| First run, `prefers-reduced-motion`, nothing stored | calm sweep 0.40 | calm sweep mirrored 0.45 | calm ensō 0.40 | not run |

Stage filters: bloom at `full`, none at `reduced` and `off`, with the CRT
filter added when `crt` is on. The DOM marks (perfect ensō, seal) per level
are in §2 and §4. PASS.

## 6. Gates (PRD §8)

| Gate | Observed | Result |
|---|---|---|
| `npm run check` | `tsc -b`, `oxlint`, `vitest`: 93 files, 990 tests, all passing. | PASS |
| End-to-end | 3 of 3 on system Brave (temporary config, deleted after). | PASS |
| Ink assets ≤ 4 MB | 3,589,506 bytes under `public/fx/ink/`, from 2,934,796. New: `sweep` 364,052, `sweep-calm` 83,642, `seal` 169,768, `seal-calm` 16,220, and four JSON files. | PASS |
| No hex outside the tokens | `npm run check` includes the token parity test; the new code names `PALETTE.ink`, `PALETTE.danger`, `--color-ink`, `--color-accent` and the system colour only. | PASS |

Frame timing, GPU pane, 1280×800, `full`. The bot plays to wave 16 with a
wrong answer in every odd wave, so every even wave is perfect.

| Check | Expected | Observed | Result |
|---|---|---|---|
| Wave 10+, natural play | 95% of frames ≤ 16.7 ms | Waves 10 to 14: 14,747 frames over 90.5 s. p50 6.1 ms, p95 6.2 ms, p99 6.2 ms, slowest 30.3 ms. 0.251% over 16.7 ms, none over 33.4 ms. | PASS |
| Whole run, waves 1 to 14 | Same | 50,429 frames over 309.8 s. p95 6.2 ms, 0.238% over 16.7 ms, one over 33.4 ms (36.3 ms). | PASS |
| The moments themselves | Same | The 1300 ms after each of 14 wave clears, 7 of them perfect: 2,982 frames over 18.3 s. p95 6.2 ms, p99 12.0 ms, slowest 24.3 ms, 0.268% over 16.7 ms. | PASS, after a fix |
| Forced worst case, wave 15 | Same | Every 400 ms on one frame, on top of live play: phase 3's burst (six cross-cut kills, three misses, a wrong answer, their voices) and now a wave-clear sweep and a run-end beat, lost and cleared alternately. 20 bursts, up to 114 effects alive. 1,124 frames over 7.6 s. p50 6.1 ms, p95 12.1 ms, p99 18.2 ms, slowest 72.9 ms. 1.957% over 16.7 ms, three over 33.4 ms. | PASS |

**What the first run found.** As first built, the same run had a frame of
103 to 109 ms at the clear of six of its seven perfect waves. The gate still
passed (p95 6.2 ms) and it would not have been seen in the numbers above
without looking at the slowest frames. Cause and fix are in spec §6.3: the
ensō's sheet was being decoded again each time the mark went up. The table
above is the run after the fix.

In both runs a frame of about 30 ms comes every 10 s, in every wave, whatever
is on the stage. Phase 3's run has the same share of frames over 16.7 ms
(0.204%), so it is not this phase's; its cause was not looked for.

## 7. What was not verified, and what was found

- **Nobody has judged the look.** Every row above is a measurement or a
  reading of a capture by the builder. Whether the seal reads as a seal,
  whether a vermillion stroke is the right ending, and whether `perfect`
  wants to be there at all are the owner's, from the proof sheet.
- **The 260 ms floor is narrower than Q8's answer.** The owner chose "a key
  skips straight to the results"; the build holds the beat for at least
  260 ms whatever is pressed (spec §5.2). §3 shows it doing that. It is one
  constant if the literal reading is wanted.
- **At `off`, an Enter in flight still restarts the run.** Headless Brave,
  trusted keys, `off`: the results arrived 15 ms after the game over, an
  Enter pressed 31 ms after it landed on Play again, and a new run had
  started 56 ms after the game over. This is how the game behaved at every
  level before this phase; the beat removes it at `full` and `reduced` and
  not at `off` (spec §10).
- **Headless key timing is slow.** The same cases in headless Brave on its
  software renderer: no key, 1255 and 1263 ms; a letter at 66 ms and Enter
  at 206 ms, 414 ms, and the Enter did not restart the run, while a second
  Enter at 1289 ms did; Space at 530 ms, 662 ms; a click, 667 ms. The same
  build in the GPU pane gave the numbers in §3, so the extra 50 to 150 ms is
  the software renderer holding the main thread, not the hook. Only the GPU
  numbers are claimed.
- **The fanfare** was not listened to, and nothing here changed it.
- **A sheet that fails to load** costing the ink and not the moment is
  covered by the existing unit tests of the stage and the DOM player, not
  reproduced in a browser.
- **`crt` with `prefers-reduced-motion`** was not run; the other three
  levels were identical with `crt` on and off.
- **Narrow and short windows** (spec §10) were not captured. Everything was
  walked at 1280×800.
- **The close-ups were re-shot after the fix in spec §6.3;** the full-screen
  captures were not. That fix changes what a sheet is drawn from, not what
  is drawn.
