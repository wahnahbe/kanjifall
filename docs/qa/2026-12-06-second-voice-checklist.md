# The second voice — QA checklist

Verifies `docs/superpowers/specs/2026-12-05-ink-voice-design.md` §11
against the clips and the running app. The owner played the build and said
the voice "sounds way to robotic and cuts out way to fast". The engine, the
voice and the shaping were replaced: VOICEVOX, the voice 玄野武宏, 120 ms
kept after each word.

Browser: `kanjifall-e2e` (port 5183, `data/e2e.db`) only, never the dev
config, which writes to the real study database.

**How this was walked (2026-12-06).**

- **The owner listened to the samples.** Twelve words in seven voices on a
  page of their own, and chose: "i liked d3 the most". A second page, 29 of
  the finished clips beside the old ones
  (`.cache/proof/voice-final/listen.html`), including the words the limiter
  acts on most, was handed over with this note. Their verdict on it is not
  in here.
- **Everything else is measured.** The engine's own account of each word
  against the card; every finished clip decoded in a browser; every clip
  added to each mix of effect voices, sample by sample.
- **Nobody listened to the game at speed.**

## 1. The terms

| Check | Expected | Observed | Result |
|---|---|---|---|
| Read before anything is committed | The engine's terms, the voice's terms | The engine's terms and the voice's summary as the engine itself serves them; voicevox.hiroshiba.jp/term; the VirVox Project terms. VirVox's main site answered 503 all day, so its terms were read from the project's own mirror (virvoxproject.wixsite.com). | PASS, from the mirror |
| The clips may be shipped | Allowed, with what conditions | Commercial and non-commercial use with the credit "VOICEVOX:玄野武宏"; whoever is given the audio is held to the same; no training of speech models on it; no use without saying it is VOICEVOX. Nothing forbids audio files in a free game. Neither set of terms mentions games or open source by name. | PASS |
| The credit, where a reader will find it | README | *Data licenses*: the credit in bold, both sets of terms linked, the conditions, and that the clips are not under MIT. | PASS |
| The credit, where a player will find it | In the game | Settings, under *Speak words*: `VOICEVOX:玄野武宏`, 12 px, faint ink. Seen in the running app; a component test holds it. | PASS |

## 2. The clips

| Check | Expected | Observed | Result |
|---|---|---|---|
| One per card | 4,652 files, named by card id | 4,652 in `public/voice/`; every card has one and no file is without a card (unit test). | PASS |
| Said as the card reads it | The engine's morae equal the card's first reading, as it is said | 3,953 from the kanji form. 699 from the kana: 556 cards have no kanji, and the engine says the other 143 another way (N5 24, N4 9, N3 52, N2 58). None failed; the build stops if one does. | PASS |
| The particle は | Said わ, and taken for the reading | Seven cards end in it (では, それでは, または, あるいは, こんにちは, こんばんは, じつは). Before the rule, all seven failed the check, correctly said. | PASS, after a fix |
| Kana the engine split | Counted | 10 of the 699 (`"phrases"` over 1 in the manifest). | PASS |
| Size | Under 13 MB | 12,400,404 bytes; 1,605 to 4,111 a file, 2,668 at the median. The first voice was 11,296,497 and the budget 12 MB; the budget was raised. | PASS, budget raised |
| Length | Longer by the tail | 246 to 1,040 ms, 581 at the median (was 150 to 1,120, 529). | PASS |
| The same build twice | The same bytes | Six words built twice from the engine: identical. After the full build, 203 words (one in 23) synthesized again: all the same bytes as the first time. The whole set was not built twice. | PASS, by sample |
| Format | Ogg Opus, mono | Unit test (`OggS`, `OpusHead`). All 4,652 decoded in the browser at 44.1, 48 and 96 kHz. | PASS |

## 3. The ending, and the level

| Check | Expected | Observed | Result |
|---|---|---|---|
| The word is not cut off | 120 ms kept after the word, faded over the last 60 | `shape` in the manifest; unit tests on `shapeClip` (the tail is the engine's own sound, not silence). | PASS |
| An interrupted word | Fades over 120 ms | `SPEECH_FADE_S` 0.12 (was 0.03); the unit test holds the ramp to it. | PASS |
| Every word as loud as another | A narrow spread | Loudest 200 ms of each decoded clip: 5th to 95th percentile −17.2 to −16.1 dB, median −16.3. 559 clips are more than 0.5 dB under the median, 11 by more than 2 dB, 1 by more than 3 (胃, a quarter-second clip whose tail is inside the 200 ms). | PASS, after a fix |
| As first built | The same | **No.** With the peak held by turning the whole clip down, as for the first voice: 5th percentile −19.7 dB, lowest −23.2; 1,642 clips more than 0.5 dB under, 688 by more than 2, 329 by more than 3. The peaks are a few samples at the burst of a *k* or *t*. A limiter now brings down only those. | Fixed |
| What the limiter does | Counted | Acts on 3,016 clips; changes 1.5% of a clip's samples at the median, 5.3% at most; lowers the highest sample by 1.9 dB at the median, more than 6 dB in 42 clips, 7.9 dB at most (過失). | Noted; not judged by ear |
| No sample clips | Decoded peak under 1 | Highest decoded sample of any clip 0.882 (limited to 0.75; the encoder moves peaks). With the limit at 0.85, as first tried, one decoded at 0.997. | PASS, after a fix |

## 4. Against the effects (spec §11.6)

| Check | Expected | Observed | Result |
|---|---|---|---|
| A word over the effects of its own moment | Under full scale at any volume | At the level now set, 0.7: yes for twelve of thirteen mixes. The nearest are a kill, a miss and a lapse on one frame (the worst word reaches full scale at 0.741) and a kill and a miss (0.895). | PASS for twelve |
| Two misses on one frame | The same | **No.** The two effect voices alone are at 0.939; the worst word reaches full scale over them at 0.628. Two words must land on one frame with the volume near full. Left as it is: see the spec. | Known limit |
| At the old level, 0.8 | — | Two more mixes would have failed with the limit at 0.85 (a lapse, 0.782; a kill, a miss and a lapse, 0.679). | Fixed by the limit and the level |
| The measurement is the old one | The effects-alone figures match the first table | Ten of thirteen within 0.03. Three do not (the last kill and the wave clear 0.344 against 0.496; a kill and a miss 0.581 against 0.553; a kill, a miss and a lapse 0.671 against 0.584): the first script was not kept and the mixes were written again from their descriptions. | Noted |

## 5. In the running app

| Check | Expected | Observed | Result |
|---|---|---|---|
| The clips are fetched | 200, from the game's own server | A reading run's first wave: `/voice/jm-1344930.opus`, `jm-1311110.opus`, `jm-1288850.opus`, each 200, sizes as the manifest. No request to anywhere else. | PASS |
| The game's player plays them | A buffer of the clip's length is started | `speech.speak` called in the page for 女 and 学校: two buffer sources started, 483 and 649 ms at 48 kHz (the manifest says 482 and 649). | PASS |
| In a real run | A word said at the ceremony, on a kill, on a landing | **Amended 2026-12-06 (the walk).** First left unwalked: the preview tab was in the background and did not take typed keys. Walked since in a browser driven by a script (system Brave, test database, sound and voice on), with `speak`, the clip requests and every started buffer logged. Kills: 12 typed across three waves, six words (一, 今, 人, 私, 何, 女); each asked for its word and a buffer of that clip's length started 3 to 6 ms later. Landings: three words left to fall (女, 何, 女), each said. Ceremony: 人, 私, 何 and 女 each said as their card was shown. Six clips fetched, each 200, none failed to decode. Started is not heard: nobody listened. | PASS |
| With the game's server stopped | Silence, and no broken moment | The owner played a tab whose server had been stopped and heard only いち and いま. Reproduced: every request cut off after wave 1 began. The run carried on through two more waves with nothing on screen to say the server was gone. The three words loaded before the cut (女, 何, 人) were said every time; the three first needed after it (私, 一, 今 in that run) failed to fetch and were silent for the rest of the visit, as §4 of the spec says a failed clip is. Not a fault in the voice. | As designed |
| The credit | Shown in Settings | Screenshot: under *Speak words*, above the effects picker. | PASS |

## 6. Regression

| Check | Observed | Result |
|---|---|---|
| `npm run check` | 100 files, 1,152 tests, typecheck and lint clean. | PASS |
| `npm run e2e` (system Brave, temporary config) | 3 of 3. | PASS |

## 7. Not checked

- **By ear, in play.** Whether the voice sits right against the effects at
  0.7, and whether an interrupted word now sounds right.
- **The limiter, by ear.** The second page is how the owner can.
- **The other 4,623 clips, by ear.**
- **A rebuild on another machine.** The build was run on one computer, with
  the engine's CPU image.
