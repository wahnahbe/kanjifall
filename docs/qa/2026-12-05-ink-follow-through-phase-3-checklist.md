# Ink follow-through, phase 3 — QA checklist

Phase 3 of `docs/superpowers/specs/2026-12-05-ink-follow-through-prd.md`
(R13). Verifies `docs/superpowers/specs/2026-12-05-ink-sound-design.md`
against the running app: a noise source with the oscillators' guarantees, a
swish and a tear under the kill's blip, an impact under the miss's thunk, a
scratch under the wrong answer, and a voice for the wave beat.

Browser: `kanjifall-e2e` (port 5183, `data/e2e.db`) only, never the dev
config, which writes to the real study database.

**Nobody had listened to any of this when it was walked.** Every row below
is a measurement of a rendered signal or an observation of what the game
called. None of them says a swish sounds like a brush. That was Q6, and the
owner answered it afterwards: the voices were accepted as built (PRD §9.1).

**How this was walked (2026-12-05).**

- **Rendered voices.** A temporary Playwright script on system Brave,
  headless, opened the listening page on `kanjifall-e2e`, imported the
  game's own `scheduleVoice` and recipes, rendered each voice on an
  `OfflineAudioContext` (48 kHz, mono, master gain 1) and measured the
  samples. "Before" is the same voice with the layers this phase added
  taken out. Five peaks were cross-checked in the Claude browser pane
  (Chromium 156) and agreed to within 0.001.
- **Wiring** ran in real time on the same headless Brave: an in-page
  autoplayer typed the readings from `?seed=42&mode=reading&pool=n5`, with
  every `sfx` method, the stage's `playKill` and `playMiss`, and the audio
  context's constructor and node factories wrapped to keep a log. Sound on
  at volume 0.
- **Frame timing** ran in the Claude browser pane, a real GPU-composited
  Chromium, with the viewport emulated at 1280×800 (canvas 1280×688, device
  pixel ratio 1, about 164 Hz, so an unloaded frame is 6.1 ms). Sound on at
  volume 0, after a real click so the audio context was running, not
  suspended: it reported `running` on every recorded frame.

The wiring and frame-timing runs were made before the miss's sine was
lowered from 0.24 to 0.16 (§3). That changed one gain, not which nodes a
voice builds, so they were not repeated; the renders, the unit suite and the
end-to-end suite were.

No page errors in the headless runs. The pane's console showed only errors
from page loads made while the server was stopped between runs.

## 1. The noise source (R13, first criterion)

| Check | Expected | Observed | Result |
|---|---|---|---|
| Lazy | No context until a voice plays; the noise buffer only when a voice with noise plays, once | In each run with sound on: one context. The buffer was made inside the first call that had noise in it (the first wave beat at `full` and `reduced`, the first kill at `off`) and by no later call: 1 buffer for 103 noise sources in the long run. | PASS |
| Mute builds nothing | `sound: false`: no context, no node | 45 s of play at `full` with sound off: 12 `sfx` calls (9 kills, one on a fifth step; 2 wave beats; a wave clear), 0 contexts, 0 oscillators, 0 noise sources, 0 filters, 0 buffers. | PASS |
| Silent without audio | No `AudioContext`, or one that throws: every call is a no-op | Unit tests only: jsdom has no `AudioContext`; a throwing constructor is tried once; a context whose `createBuffer` throws does not throw out of `sfx.kill`. Not reproduced in a browser. | PASS (unit) |
| Repeatable | The same voice renders the same | Pane, seven voices each rendered twice: the largest difference between two renders of one voice was 3×10⁻⁸ of full scale, and zero for two of them. In headless Brave two renders differed by more than that; see §7. | PASS |
| No stray sample | A layer is silent until its envelope starts | The tear rendered alone peaks at 0.068 whether it starts at 70 ms (the kill) or 230 ms (the relit kill). Before the fix in spec §5.4, and at the gain it had then (0.07, now 0.04), it peaked at 0.369 from 70 ms and 0.118 from 230 ms. | PASS |

## 2. The voices, rendered

Peak and length of each voice, before this phase and now. Length is the
recipe's; "sounding" is until the render last exceeds 0.001.

| Voice | Before | Now | Result |
|---|---|---|---|
| Kill | peak 0.245, 90 ms, 1 tone | peak 0.252, 130 ms (sounding 120), 1 tone and 2 noise layers | PASS |
| Kill, fifth combo step | as a kill | peak 0.265, 185 ms (sounding 168), 3 noise layers | PASS |
| Relit kill | peak 0.246, 290 ms, 4 tones | peak 0.246, 290 ms, 4 tones and 2 noise layers | PASS |
| Relit kill, fifth step | as a relit kill | peak 0.299, 330 ms (sounding 313), 3 noise layers | PASS |
| Miss | peak 0.275, 320 ms, 1 tone | peak 0.393, 320 ms (sounding 329), 2 tones and 2 noise layers | PASS, see §7 |
| Lapse | peak 0.328, 700 ms, 3 tones | Unchanged | PASS |
| Wrong answer | peak 0.109, 150 ms, 2 tones | peak 0.145, 150 ms, 2 tones and 1 noise layer | PASS |
| Wave beat | none | peak 0.114, 660 ms (sounding 640), 2 tones and 1 noise layer | PASS |
| Wave clear, game over, chime, fanfare | 380, 680, 360 and 840 ms | Unchanged | PASS |

| Check | Expected | Observed | Result |
|---|---|---|---|
| At most about 700 ms | Every in-run voice | The longest is the lapse, 700 ms, unchanged. The longest this phase made is the wave beat, 660 ms. The fanfare, on the results screen, is 840 ms and was before. | PASS |
| No audio files | None | `public/` gained nothing. The new files are one source file, one test file, the listening page, the spec and this checklist. | PASS |
| The combo ramp stays audible | The blip is the strongest thing in a kill at every combo | For combos 0 to 13 the loudest frequency 30 ms into the kill is the blip's pitch to within 10.6 Hz (the analysis bin is 23.4 Hz), and it is 18.4 to 20.1 dB over the loudest noise in that frame. Combos 12 and 13 give the same pitch: the ramp caps at an octave, as before. | PASS |
| The noise is there | Each added layer measurably present under its tone | RMS against the loudest tone of its voice: swish −11.9 dB, tear −8.6 dB, second stroke −11.1 dB, relit rise −15.8 dB, miss impact −13.2 dB, miss run-out −17.6 dB, scratch −11.9 dB, wave-beat air −13.9 dB. | PASS, see §7 |
| The kill and the cross-cut differ | A fifth step is heard as two strokes | The picture of the render shows it: one band of noise climbing from 1.4 to 5.2 kHz, and on a fifth step a second band falling from 4.8 to 1.3 kHz starting 55 ms later. | PASS (by eye) |
| The wave beat is not the wave clear | One is a glide, one is steps | The wave beat is two lines rising without a step, from 220 and 440 Hz, with a band of noise widening under them; wave clear is three flat notes at 523, 659 and 784 Hz and no noise. | PASS (by eye) |
| The lapse has no noise | Power-down as it was | Its recipe equals the lapse spec's, layer for layer (unit test), and in play it built 3 oscillators and no noise source. | PASS |

## 3. Voices together

Peak of voices started on the same frame, master gain 1, rendered in the
pane at 44.1, 48 and 96 kHz. "Before" is at 48 kHz; the three before-mixes
that were rendered at every rate (the last three rows) moved by under 0.01.

| Mix | Before | Now: 44.1 / 48 / 96 kHz | Result |
|---|---|---|---|
| A kill and a miss | 0.465 | 0.643 / 0.582 / 0.597 | PASS |
| Two kills, a miss and a wrong answer | 0.336 | 0.555 / 0.507 / 0.498 | PASS |
| A miss and a lapse | 0.412 | 0.584 / 0.495 / 0.537 | PASS |
| A kill, a miss and a lapse | 0.611 | 0.776 / 0.722 / 0.739 | PASS |
| Two misses | 0.549 | 0.939 / 0.786 / 0.850 | PASS |
| Three misses | 0.824 | 1.409 / 1.178 / 1.275 | Over 1: see §7 |

Up to two of anything on one frame, nothing reaches 1, so nothing clips at
any volume setting. No limiter was added. The miss as first built (its sine
at 0.24) put two misses at 1.09 at 44.1 kHz; the sine was lowered to 0.16
and everything in §2 and §3 was rendered again.

## 4. Wiring, in a running game

Sound on, volume 0. "Stage" is what the renderer was told to draw; "voice"
is what `sfx` was told to play, matched within 50 ms.

| Check | Expected | Observed | Result |
|---|---|---|---|
| Every kill has its voice | One `kill` or `relit` per stage kill, same combo | `full`, 170 s, waves 1 to 7: 43 stage kills, 43 matched (41 `kill`, 2 `relit`, both on dark words), combos 1 to 12. `reduced`: 11 of 11. `off`: 13 of 13. | PASS |
| A fifth step adds the second stroke | 3 noise sources, not 2 | `kill` off a fifth step: 1 oscillator and 2 noise sources, 35 times of 35. On a fifth step: 1 and 3, 6 times of 6. `relit`: 4 and 2 once, and 4 and 3 once, on a fifth step. Same at `reduced` (9 and 2) and `off` (11 and 2). | PASS |
| A lapse plays Power-down | `lapse`, not `miss` | Two words let fall, both lit: two stage misses, two `lapse` calls, 3 oscillators and no noise each. | PASS |
| A lesson plays the miss | `miss` | Not seen in play: both words that were let fall were lit. The routing is unit-tested. `sfx.miss()` was called directly in the forced bursts of §5, where the node totals are what its recipe predicts, but it was not counted on its own. | PASS (unit) |
| A wrong answer has its voice | One `wrongSubmit` per wrong answer | 3 typed, 3 calls at `full`; 1 and 1 at `off`. 2 oscillators and 1 noise source each. | PASS |
| The wave beat plays once per beat | One `waveBeat` per wave, during the intro | `full`: 7 calls for waves 1 to 7, each while the status was `waveIntro`. `reduced`: 3 for waves 1 to 3. 2 oscillators and 1 noise source each. | PASS |
| The wave beat is silent at `off` | No call | `off`, waves 1 to 3: 0 `waveBeat` calls; kills, wave clears and a wrong answer all played. | PASS |
| Wave clear has ended before the beat | More than 380 ms apart | From `waveClear` to the next `waveBeat`: 1,870 to 2,281 ms at `full`, 1,729 and 1,745 ms at `reduced`. | PASS |
| Nothing else changed | Wave clear as before | `waveClear`: 3 oscillators, no noise, every time. | PASS |

## 5. Frame time (R3's gate, with sound)

The PRD's gate: 95% of frames at or under 16.7 ms. Effects `full`, sound on
at volume 0, audio context running, canvas 1280×688 on every recorded frame.
The autoplayer submitted a wrong answer before every thirteenth word, so
combos reached fifth steps.

| Check | Expected | Observed | Result |
|---|---|---|---|
| Wave 10+, natural play | 95% of frames ≤ 16.7 ms | Waves 10 to 14: 14,719 frames over 90.5 s. p50 6.1 ms, p95 6.2 ms, p99 12.0 ms, slowest 36.3 ms. 0.204% over 16.7 ms, one over 33.4 ms. Frames with four or more effects alive: 548, p95 6.2 ms, slowest 12.2 ms. | PASS |
| Whole run, waves 1 to 14 | Same | 47,616 frames over 292.5 s. p95 6.2 ms, 0.225% over 16.7 ms, two over 33.4 ms, slowest 36.4 ms. | PASS |
| Forced worst case, wave 15 | Same | Every 400 ms, on one frame and on top of live play: phase 2's burst (six cross-cut kills, one of them relit; three misses; a wrong answer) and now its nine voices too: 19 oscillators and 21 noise sources, about a hundred audio nodes with their filters and gains, made on that frame. 20 bursts, up to 104 effects alive. 1,237 frames over 8.0 s. p50 6.1 ms, p95 6.2 ms, p99 18.2 ms, slowest 54.6 ms. 1.374% over 16.7 ms, one over 33.4 ms. | PASS |
| What the sound costs, same bursts with sound on and off | Inside the gate either way | One page, waves 1 to 4, eight 8-second stretches of the forced burst, sound switched on and off alternately. On: 47 of 4,610 frames over 16.7 ms (1.02%), p95 6.2 ms in all four. Off: 26 of 4,842 (0.54%), p95 6.2 ms in three and 12.1 ms in one. Slowest frame 145.6 ms, in the first stretch (sound on), which is also the first eight seconds of forced play; the next slowest with sound on was 42.4 ms, and with it off 30.3 ms. | PASS |

Phase 2 measured 0.167% over 16.7 ms for waves 10 to 14 and 0.631% for the
forced case, whose bursts were drawn on the stage directly and started no
kill or miss voices. Natural play here is within what two runs differ by. The forced case is not: with nine voices
started on one frame every 400 ms, about twice as many frames run long as
with the same pictures and no sound, one in a hundred instead of one in two
hundred. It is far inside the gate, and it is not a load play produces: six kills,
three misses and a wrong answer on one frame, again and again.

Over the long run the page made 638 oscillators and 779 noise sources for
398 voices, and the context was still `running` at the end.

No fallback was needed.

## 6. Automated checks

| Check | Observed | Result |
|---|---|---|
| `npm run check` | Typecheck and lint clean; 89 test files, 928 tests passed | PASS |
| End-to-end suite | 3 of 3 passed, on system Brave through a temporary config (removed afterwards) | PASS |
| The listening page | Loaded in the pane from `kanjifall-e2e`: ten cards, each with a drawn trace; no console error from that load. Its buttons were not pressed: they play sound. | PASS |

## 7. Not covered

- **The owner's ear,** in this walk. The owner has since accepted the
  voices as built. The walk itself did not judge whether the swish reads as a brush, whether the tear
  reads as the glitch, whether the miss is heavier or just louder, whether
  the wave beat is noticed and is not mistaken for anything else, and Q6
  itself. The listening page and two recordings (`sounds-before.wav`,
  `sounds-now.wav`: kills at combo 1 to 4, a fifth-step kill, a miss, a
  wrong answer, a lapse, a relit kill, a wave beat, a wave clear) were made
  for this.
- **The miss is louder.** Its peak is 1.4 times what it was (0.393 against
  0.275 at 48 kHz; 0.47 at 44.1 kHz), because the sine lands in step with
  the saw. Whether it is too much is the ear's.
- **Three lessons on the floor in one frame clip** above volume 0.7 (0.85
  on a 48 kHz device): 1.41 of full scale at worst, where the old thunk
  alone made 0.82. It ends the run. Not guarded.
- **The forced burst of §5 is over full scale, and was before.** Its ten
  voices on one frame sum to 1.69 to 1.79; the same burst with the old
  voices summed to 1.65, five identical blips being about 1.2 on their own.
  Play cannot start five kills on one frame. It ran at volume 0.
- **How far under the tones the noise should sit.** The layers were raised
  once, from about −17 to −24 dB to the figures in §2, on the reasoning
  that noise 20 dB under a tone is unlikely to be heard. That is a rule of
  thumb. The run-out of the miss, at −17.6 dB, is the layer nearest it.
- **Small speakers.** The miss's sine runs from 85 to 40 Hz. A laptop will
  not reproduce it; the noise is what is left of the new miss there.
- **Real output.** Everything was rendered offline or played at volume 0.
  No device, latency or Bluetooth delay was involved.
- **Headless Brave is not exact.** Two renders of one voice were not
  identical there, by an amount that was not measured. The likely cause is
  that browser's protection against audio fingerprinting, which alters
  samples read back from a render; that was not confirmed. Its peaks
  matched the pane's, where renders repeat to 3×10⁻⁸.
- **A lesson on the floor, and game over, in play.** Neither happened in
  the wiring runs (§4).
- **A ceremony's chime over the wave beat.** The two can overlap (spec
  §3.4). The autoplayer skips every ceremony, so it was not produced.
- **Firefox and Safari.** Not run. The code uses nothing newer than
  `BiquadFilterNode` and `AudioBufferSourceNode`.
- **A long session.** Five minutes and 1,417 sources, no growth looked
  for. Each source is stopped 20 ms after its layer ends.
