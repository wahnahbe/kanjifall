# The Ink Sound — Design Spec

**Date:** 2026-12-05
**Status:** Implemented on `ink-phase-3-sound`. Phase 3 of `2026-12-05-ink-follow-through-prd.md`: R13 (the slash, the splash and the wave beat have sounds). Q6, whether a synthesized swish is good enough, was the owner's to answer by ear (§7): the voices were accepted as built on 2026-12-05. Every level in §5 was set by measurement before anyone had listened.
**Scope:** What the game sounds like at a kill, a miss, a wrong answer and the start of a wave. Presentation only. No engine, data or server changes, no new settings, no audio files.
**Builds on:** `2026-08-08-juice-pass-design.md` (§4, the SFX player and its seven voices) and `2026-10-24-the-lapse-design.md` (§7, the lapse and relit voices), both amended in place (§8); `2026-12-05-ink-kill-design.md` and `2026-12-05-ink-miss-design.md` (the pictures these voices belong to).

## 1. Purpose

The ink pass changed what every moment of a run looks like and left what it sounds like alone.

- **A kill was a blip.** The picture became a brush stroke that tears; the sound stayed one triangle note.
- **A miss was a thunk.** The picture became a splash thrown along the floor; the sound was a saw sliding down, with nothing landing.
- **The wave beat was silent.** A band of light rises from the floor behind `第N波`, and nothing was heard until the first kill.
- **The player could only make tones.** Ink is not a tone. A brush across paper, a splash and a tear are all noise, shaped.

After this pass the player has a noise source, and four voices use it. A kill is a swish with a short tear under its blip. A miss has a weight under its thunk. A wrong answer has the strike's scratch. The wave beat is one rising gesture. Every tone that carried information before carries it still, and is still the loudest thing in its voice.

### Non-goals

- **Recorded audio.** Ruled out by the juice pass and by PRD §3. Everything is synthesized. **Amended 2026-12-06 (phase 5).** Every voice in this spec still is. R20 added spoken words, which are files (`2026-12-05-ink-voice-design.md`).
- **The lapse.** Its Power-down voice is unchanged (R13). So are wave clear, game over, the ceremony's chime and the tier fanfare.
- **New settings.** Sound and volume govern all of it, as before.
- **Music, ambience, pronunciation.** R20 is its own project. **Amended 2026-12-06 (phase 5).** R20 is built: `2026-12-05-ink-voice-design.md`.
- **A voice for the ceremony's ensō.** The chime is its sound and it has one.

## 2. Decisions log

| Decision | Chosen | Rejected | Why |
|---|---|---|---|
| Where a voice is defined | As data: a `Voice` is a list of notes and a list of noise layers, in `src/audio/voices.ts`. One function turns a voice into audio nodes | Each voice a function that builds its own nodes | The same recipe is then what is unit-tested, what the listening page draws and plays, and what the game plays. A voice can be rendered offline and measured, which is how every level in §5 was set |
| The noise | One second of white noise per audio context, from a fixed seed, looped, built the first time a voice with noise in it plays | `Math.random` noise; a fresh buffer per voice; pink or brown noise buffers | A fixed seed makes a render repeatable, so a measurement means something. One buffer is 192 kB once, not per kill. Colour comes from the filter each layer already has |
| How noise is shaped | Each layer is the buffer through one biquad filter (band-pass, low-pass or high-pass, optionally swept) and one gain envelope | A convolver; a waveshaper; several filters in series | A swept band is a brush stroke; a closing low-pass is something landing; that is all four voices need. Three nodes a layer |
| The digital tear | A layer whose gain is switched hard on and off in uneven slices, with no envelope at all | A bit-crusher; ring modulation; a second oscillator | The glitch on screen is the stroke cut into bands that jump. Cut noise is the same thing heard, and it costs nothing a layer does not already have |
| What carries the combo | The blip, alone, unchanged. Noise is the same on every kill | Pitching the swish with the combo | The semitone ramp is feedback (R13). Noise that climbed with it would blur the one pitched thing the player is listening for |
| The cross-cut (R8) | The same kill voice with a second swish, falling where the first rises, 55 ms behind it and at 0.8 of its level | A voice of its own; nothing | The picture is the same stroke with a second laid across it at 0.8 of its ink. R13 asks for existing voices to be extended. Two strokes 55 ms apart are heard as two; closer, they are one louder stroke |
| The relit kill (R10) | Its four notes, unchanged, with a band of noise climbing under the two rising tones and the tear as the kill lands | The kill's swish under it | The relit stroke climbs where every slash runs shallow, and takes longer. Its noise starts lower, climbs further and lasts 200 ms |
| The miss | The saw thunk it had, with a sine falling through the bottom octave, noise closing under a low-pass, and a quieter band falling more slowly | Replacing the thunk; noise alone | "A low impact under the existing thunk" (R13). The sine is the weight, the low-pass noise is the ink driven into the floor, the band is it running out along it. On speakers with no bass the sine is not heard, and the noise still is |
| The lapse and the second drop | Untouched, and no noise | The snuff's own sound | R13 says so. It also fits: the snuff is the one clip with no droplets and no fringe, because nothing is thrown when a light goes out |
| The wrong answer (R12) | The double blip it had, with 70 ms of dry high noise under the first of the two | A new voice | The strike is a scratch across the buffer. Quiet on purpose: a wrong answer costs a combo, not a life |
| The wave beat | One gesture that never steps: a sine gliding up an octave from A3, its octave faint above it, and a band of noise opening as it climbs. 660 ms | An arpeggio; a single note; a riser to a hit | Wave clear is three separate notes, and the two are heard a second and a half apart. A glide and three steps cannot be mistaken. A3 to A4 keeps it under the ceremony's chime (A5 and E6), which can sound over it |
| Who plays the wave beat | `WaveStart`, the component that draws it, once as the beat begins | An engine event | There is no event for it; the beat is presentation and React owns it, as it owns the ceremony's chime. The engine is untouched |
| The wave beat at effects `off` | Silent | Playing it anyway | At `off` there is no beat: the wave number simply appears. A sound for a picture that is not drawn is the "reverse" R13 rules out. Sound is otherwise never governed by the effects level (§6) |
| Loudness | No limiter, no compressor. Levels are set so that what play puts on one frame stays under full scale | A `DynamicsCompressorNode` on the master | A kill, a miss and a lapse on one frame peak at 0.78 of full scale at worst, and two misses at 0.94 (§5.3). A compressor would change every level to guard a case that needs three words on the floor in one frame |
| A gain node before its first event | Closed: every layer's gain is set to 0 when it is made | Left at the node's default of 1 | Found by measuring (§5.4): a layer could let one sample through at full level before its envelope began |

## 3. The voices

A note is an oscillator: a wave shape, a frequency (optionally gliding to another), a start, a length, a peak gain and an attack. A noise layer is the noise through a filter: its kind, its frequency (optionally sweeping to another), its Q, a start, a length, a peak gain, and either an attack or a gate. Every envelope rises in a straight line and falls exponentially to nothing by the layer's end. Times are milliseconds from the start of the voice.

### 3.1 The kill

`killVoice(combo)`. 130 ms; 185 ms on a fifth combo step.

| Layer | Recipe | It is |
|---|---|---|
| The blip | triangle, `comboPitch(combo)`, 0 to 90, peak 0.25 | The kill, and the combo. Unchanged from the juice pass |
| The swish | band-pass noise, 1400 → 5200 Hz, Q 1.1, 0 to 130, peak 0.2, attack 18 | The brush drawn fast: the band climbs as the stroke speeds up, for about as long as the slash takes to be drawn |
| The tear | high-pass noise at 3800 Hz, 70 to 114, peak 0.04, gated on 8, off 6, on 5, off 9, on 16 | The stroke breaking: three uneven slices of hiss where the glitch first cuts the ink |
| The second stroke, on a fifth step only | band-pass noise, 4800 → 1300 Hz, Q 1.1, 55 to 185, peak 0.16, attack 18 | The cross-cut's mirrored slash: the same band falling, behind the first |

`isCrossCut(combo)` is every fifth step above zero. It restates the renderer's `isComboStep` instead of importing it, because audio does not depend on the renderer; a test holds the two to the same answer for every combo from −2 to 200.

### 3.2 The relit kill

`relitVoice(combo)`. 290 ms; 330 ms on a fifth step. The four notes are the lapse spec's (§7), unchanged: a tick, two sines rising, then the kill's blip at 200.

| Layer | Recipe | It is |
|---|---|---|
| The rise | band-pass noise, 500 → 3600 Hz, Q 1.4, 20 to 220, peak 0.2, attack 40 | The relit stroke climbing, under the two rising tones |
| The tear | the kill's, at 230 | The stroke breaking as the kill lands |
| The crossing stroke, on a fifth step only | the kill's second stroke, 200 to 330 | The mirrored slash that crosses a relit stroke on a combo step (ink-kill spec §4.2) |

### 3.3 The miss

`missVoice()`. 320 ms. Played for a lesson on the floor. A lapse and a second drop play `lapseVoice()`, which is the lapse spec's Power-down voice and has not changed.

| Layer | Recipe | It is |
|---|---|---|
| The thunk | sawtooth, 160 → 70 Hz, 0 to 320, peak 0.3 | The miss. Unchanged from the juice pass |
| The weight | sine, 85 → 40 Hz, 0 to 180, peak 0.16 | Something heavy landing |
| The impact | low-pass noise, 500 → 110 Hz, Q 0.7, 0 to 260, peak 0.3, attack 5 | The ink driven into the floor |
| The run-out | band-pass noise, 1100 → 380 Hz, Q 0.9, 10 to 310, peak 0.12, attack 25 | It spreading along the floor |

Everything in it falls. The miss has the highest peak of any voice in a run after this pass (§5.2), and that is deliberate: it is the event that costs a life.

### 3.4 The wave beat

`waveBeatVoice()`. 660 ms, inside the 700 ms light sweep it goes with, which is the first part of the 1200 ms beat.

| Layer | Recipe | It is |
|---|---|---|
| The light | sine, 220 → 440 Hz, 0 to 620, peak 0.1, attack 180 | The band rising from the floor |
| Its octave | sine, 440 → 880 Hz, 120 to 620, peak 0.04, attack 160 | The glow above it |
| The air | band-pass noise, 260 → 2600 Hz, Q 2.2, 0 to 660, peak 0.18, attack 260 | The band opening as it climbs |

It is quiet (it peaks at 0.11, under half of a kill) and slow to arrive: its attacks are 160 to 260 ms where every other voice's are 4 to 40. `WaveStart` plays it once per beat, in an effect that runs when the beat mounts: not again if the effects level changes under it, nor on the second pass of a strict-mode mount. At `waveBeat: 'slot'` (effects `off`) there is no beat and no voice. At `reduced` the band of light is not drawn and the header fades in at the centre; that is still the beat, and it has its voice.

The engine holds 1500 ms between a wave clearing and the next wave's intro, so the wave-clear arpeggio (380 ms) has ended before the beat begins. A ceremony comes before the beat in the intro, and its chime (360 ms) is played as the reading is entered, so its tail can sound over the start of the beat. While they overlap the beat is still at the bottom of its glide, an octave and more under the chime.

### 3.5 The wrong answer

`wrongSubmitVoice()`. 150 ms. The two square blips are the juice pass's.

| Layer | Recipe | It is |
|---|---|---|
| The double blip | square 220 Hz 0 to 60, square 196 Hz 90 to 150, peak 0.12 each | Unchanged |
| The scratch | high-pass noise at 2600 Hz, 0 to 70, peak 0.045, attack 4 | The strike across the buffer |

### 3.6 Every moment, its picture and its voice

No moment has one without the other, at the levels where it has a picture. Sound is not scaled by the effects level (§6); the one row that changes with it is the wave beat.

| Moment | Picture | Voice | Changed here |
|---|---|---|---|
| Kill | A slash, torn | `kill`: blip, swish, tear | Noise added |
| Kill on a fifth combo step | Two slashes crossed, `×N!` | `kill`: the same and a second swish | Noise added |
| Relit kill | The rising stroke, the relit flash | `relit`: four notes, rise, tear | Noise added |
| Relit kill on a fifth step | The rising stroke crossed | `relit`: the same and the crossing swish | Noise added |
| Miss, a lesson | The splash, the reveal | `miss`: thunk, weight, impact, run-out | Three layers added |
| Lapse, second drop | The snuff, the reveal | `lapse`: Power-down | No |
| Wrong answer | The buffer's frame in danger, the strike | `wrongSubmit`: double blip, scratch | Noise added |
| Wave beat | `第N波`, the band of light | `waveBeat` | New |
| Wave beat at effects `off` | None: the number appears | None | By design |
| Wave clear | The stage's wave-clear effect | `waveClear` | No |
| Ceremony, reading typed | The ensō, the word | `ceremonyChime` | No |
| Game over | The results screen | `gameOver`, or silence for a cleared run | No |
| Tier advance | The banner | `tierFanfare` | No |

## 4. The player

`src/audio/sfx.ts` keeps the guarantees of the juice pass (§4.1), and the noise has each of them:

- **Lazy.** The context is made on the first play. The noise buffer is made the first time a voice with noise in it plays on that context, and kept, in a `WeakMap` keyed by context.
- **A silent no-op without audio.** No `AudioContext`, or one that fails to construct, and every call returns having done nothing. A context that cannot build a node (a buffer, a filter) costs that sound, never the moment: scheduling is inside a `try`.
- **Mute short-circuits first.** `sound: false` returns before the context is touched, so no context, no buffer and no node exists.

`scheduleVoice(audio, out, voice, t0)` is exported. It takes any `BaseAudioContext`, so the listening page and the measurements run the game's own code on an `OfflineAudioContext`. The game goes through `sfx`, which now has `waveBeat()` beside the methods it had. `attachSfx` is unchanged: a kill's combo is all the kill voice needs to hear a cross-cut.

Each noise layer of a voice starts reading the buffer 137 ms further in than the one before, so two layers sounding together are never the same samples added twice.

## 5. Levels

A layer's peak is the gain of its envelope, not its level: noise leaves a band-pass at about a quarter of full scale, and a low-pass lower still. So levels were set from renders, not from the recipes. Each voice was rendered through `scheduleVoice` on an `OfflineAudioContext` and measured. Figures are at 48 kHz unless a range is given, and at a master volume of 1; the game's default is 0.6.

### 5.1 Inside a voice

RMS of each noise layer over its own length, against the loudest tone in the voice.

| Voice | Layer | Against the loudest tone |
|---|---|---|
| Kill | Swish | −11.9 dB |
| | Tear | −8.6 dB, for 44 ms |
| | Second stroke | −11.1 dB |
| Relit | Rise | −15.8 dB |
| Miss | Impact | −13.2 dB |
| | Run-out | −17.6 dB |
| Wrong answer | Scratch | −11.9 dB |
| Wave beat | Air | −13.9 dB |

A first set of recipes put the swish, the rise, the miss's noise and the wave beat's at about −17 to −24 dB, and the tear at −3.5 dB, louder than the swish it was meant to break. Those were raised and the tear lowered to the figures above; the scratch was left where it was. Under about −20 dB a layer is in the picture and probably not in the ear; that is a rule of thumb, not a measurement of anyone's hearing.

**The combo ramp.** For combos 0 to 13, the loudest frequency in a kill 30 ms in is the blip's pitch, to within half an analysis bin (23 Hz), and it stands 18.4 to 20.1 dB over the loudest noise in the same frame.

### 5.2 Voice against voice

| Voice | Peak before | Peak now | Length now |
|---|---|---|---|
| Kill | 0.245 | 0.252 | 130 ms |
| Kill, fifth step | 0.245 | 0.265 | 185 ms |
| Relit | 0.246 | 0.246 | 290 ms |
| Relit, fifth step | 0.246 | 0.299 | 330 ms |
| Miss | 0.275 | 0.393 | 320 ms |
| Lapse | 0.328 | 0.328 | 700 ms |
| Wrong answer | 0.109 | 0.145 | 150 ms |
| Wave beat | none | 0.114 | 660 ms |

The miss's peak is 1.4 times what it was, because the sine lands in step with the saw. Its RMS over the same second of render rose from 0.026 to 0.031. The sine was first set at 0.24, 1.7 dB over the thunk in RMS, which put the peak at 0.47; it was lowered to 0.16, 1.6 dB under the thunk, for §5.3. Whether that is the right weight is for the ear (§10).

**Peaks move with the sample rate.** The noise is the same numbers at every rate, so a faster rate plays them faster and a different sample meets the tones' crest; oscillators also render a little differently. The miss peaks at 0.47, 0.39 and 0.43 at 44.1, 48 and 96 kHz, and the lapse, which has no noise, at 0.29, 0.33 and 0.28.

### 5.3 Voices together

Peaks of voices started on the same frame. "Now" is the highest of the three sample rates.

| Mix | Before | Now, at 48 kHz | Now, at worst |
|---|---|---|---|
| A kill and a miss | 0.465 | 0.582 | 0.643 |
| Two kills, a miss and a wrong answer | 0.336 | 0.507 | 0.555 |
| A miss and a lapse | 0.412 | 0.495 | 0.584 |
| A kill, a miss and a lapse | 0.611 | 0.722 | 0.776 |
| Two misses | 0.549 | 0.786 | 0.939 |
| Three misses | 0.824 | 1.178 | 1.409 |

Two voices that are the same add exactly, tones and noise alike, which is why two misses are the hard case. Up to two, nothing reaches full scale at any volume, and there is no limiter. **Three lessons landing on one frame would clip** at a volume above 0.7 (0.85 at 48 kHz), where before this pass they did not. That is the end of the run, with the game-over voice over it; it is noted, not guarded (§10).

Every recipe's layers also sum to under 1 if all of them peaked at once (a unit test); the miss is the closest, at 0.88.

**Amended 2026-12-06 (phase 5).** A spoken word can now sound on the same frame as any of these (R20). It has a gain of its own, 0.8, set so that the worst of the 4,652 words over the effects of its own moment, or over a kill, a miss and a lapse together, stays under full scale at any volume; the lowest limit measured was 0.829. Three misses on one frame still clip, with or without a word. The table is `2026-12-05-ink-voice-design.md` §6.

### 5.4 The click that was found

A `GainNode` is open, at 1, until its first scheduled value. A source's start and a gain's first event are each rounded to a sample, and not always to the same one. With a layer starting 70 ms into a voice, one sample of noise passed at full level before the envelope began: a tear with a nominal peak of 0.07 rendered with a peak of 0.369. The same layer starting at 230 ms did not. Every layer's gain, tones included, is now set to 0 when it is made. The tear renders the same at both times.

## 6. Effects and settings

Sound has its own switch and its own volume, and the effects level does not scale it: a player who turned the glitch down did not ask for a quieter game. The picture a voice belongs to is still drawn at `reduced` (calm) for every row of §3.6.

The exception is the wave beat, which at `off` has no picture and so no voice (§2). At `off` no ink is drawn at all, and a kill, a miss and a wrong answer keep their voices whole: there the swish is simply the sound of a kill, as the blip always was.

Reduced motion is not a reason to mute: none of this moves.

## 7. The listening page

`scripts/audio/sfx-preview.html`, served by `npm run dev` at `/scripts/audio/sfx-preview.html`. A card for each voice: its trace, drawn from an offline render of the recipe, so what is drawn is what plays; a button to play it; and, where this pass changed it, a button for how it was before. A combo slider sets the pitch of the kill and the relit kill, and one button plays a run of kills from combo 1 to 10, the fifth and tenth with the second stroke. It imports `scheduleVoice` and `voices.ts`, and nothing of its own decides how a voice sounds.

This is the mockup Q6 asks for.

## 8. Amendments to earlier specs

Made in place, each marked with its date:

1. **Juice pass §4.1:** the player makes noise as well as tones; the kill, the miss and the wrong answer have noise under them; `waveBeat()` joins the voices; recipes live in `voices.ts`.
2. **Juice pass §4.2:** the wave beat is a third React-owned voice.
3. **Lapse §7:** the relit voice has the rise and the tear under its four notes. The lapse voice is as written.
4. **Second pass §11:** the deferred sound is done here.
5. **PRD:** status and branch lines; R13's wave-beat line (no voice at `off`); Q6 decided: accepted as built.

## 9. Testing

- **Unit, the recipes** (`voices.test.ts`). The arithmetic of length and summed peaks. Every in-run voice at most 700 ms. Every voice's layers sum to under 1. The kill: the blip unchanged and at the combo's pitch, a rising swish, a gated tear inside the swish, a third layer on fifth steps only, falling and at 0.8 of the first. The relit kill: its four notes as the lapse spec has them, the rise, the tear, the crossing stroke. The miss: the thunk unchanged, everything falling. The lapse: exactly as it was, no noise. The wrong answer and the wave beat. `isCrossCut` against the renderer's `isComboStep`.
- **Unit, the player** (`sfx.test.ts`), on a fake context: a kill builds its nodes; the buffer is made once and not at all for a voice without noise; mute builds nothing; the noise is the same samples each time and is white; a gated layer is switched and a shaped one ramped; layers read from different offsets; a context that cannot make a buffer does not throw; with no `AudioContext` every method is a no-op.
- **Unit, the wiring** (`attachSfx.test.ts`, `WaveStart.test.tsx`): each event to its voice, a fifth-step kill through the same method, the wave beat never from an event; the beat's voice once per beat, at `reduced` too, never at `off`.
- **End to end.** The three keystone flows are unchanged and must stay green.
- **Manual.** `docs/qa/2026-12-05-ink-follow-through-phase-3-checklist.md`: every voice rendered and measured, the wiring watched in a running game, mute, and the frame timing with sound on.

## 10. What this leaves

- **Q6 is answered.** The owner accepted the voices as built on 2026-12-05. What follows was written before that and still holds for any later tuning: the levels in §5 make each layer measurably present and keep each tone on top; they do not make a swish sound like a brush. The owner listens on the page (§7) and to the two recordings made for the checklist, and the recipes are data, so a change is a number.
- **The miss's weight** (§5.2), in particular.
- **Three misses on one frame** can clip above volume 0.7 (§5.3). If it is ever heard, the cure is to not start a voice that was started on the same frame, not a limiter.
- **Small speakers.** The miss's sine is below what a laptop reproduces. The noise layers are what such a player hears of the new miss.
- **The cost of a voice.** A kill is now eight audio nodes where it was two, a fifth-step kill eleven. In ordinary play this does not show in the frame times; when nine voices are started on one frame, repeatedly, it does, inside the gate (checklist §5). If it ever matters, the swish and the tear could share one source.
- Tracked in the PRD: the bigger moments (R14 to R17), each of which will want a voice of its own or a reason not to have one.
