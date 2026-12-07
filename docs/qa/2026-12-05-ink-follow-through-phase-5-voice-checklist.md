# Ink follow-through, phase 5, the spoken word — QA checklist

Phase 5 of `docs/superpowers/specs/2026-12-05-ink-follow-through-prd.md`,
R20 only. Verifies `docs/superpowers/specs/2026-12-05-ink-voice-design.md`
against the clips and the running app: every JLPT word has a clip, and the
game says a word when the ceremony shows it, when it is cleared and when it
lands.

**Amended 2026-12-06 (the second voice).** The clips checked in §1 and the
levels in §6 are the first voice's, which was replaced the same day. Those
rows record what was true when they were walked. The second voice is checked
in `2026-12-06-second-voice-checklist.md`. When a word is said (§2 to §5)
is unchanged.

Browser: `kanjifall-e2e` (port 5183, `data/e2e.db`) only, never the dev
config, which writes to the real study database.

**How this was walked (2026-12-06).**

- **Nobody listened to the game.** The owner listened to twelve clips on a
  page of their own and accepted the voice. Everything else here is
  measured: what was asked for, what was decoded, which buffers started and
  when, and how loud they were. Two recordings of a run are kept beside the
  proof sheet for the owner to hear.
- **The clips** were measured twice: by the build as it made them, and
  again after decoding all 4,652 in a browser, which is what a player's
  browser does to them.
- **Real runs, in real time.** A temporary Playwright script on system
  Brave, headless, at 1280×800, opened `?seed=N&mode=…&pool=…` and a bot
  typed each falling word's reading and left a few to land. The audio clock
  cannot be stepped, so nothing was: a run took as long as it took.
  `data/e2e.db` was deleted first, the way the e2e suite's own global setup
  deletes it.
- **The page was instrumented before the game loaded.** Every fetch of a
  clip, every clip decoded, every audio buffer started, stopped and ended,
  the gain it played through, and two recorders: one on everything that
  reached the output, one on the spoken words alone.
- **What the game did was read separately,** from the stage (which words
  left it, with the kill and life counters either side) and from the
  ceremony's own text. A spoken word is matched to one of those, or it is
  unexplained. None of that comes from the sound code.
- **Ten scenarios:** a main run of 95 s; a ceremony typed through as fast
  as the bot can; sound off; *Speak words* off; the settings screen;
  `reduced` as a first run with nothing stored and `prefers-reduced-motion`
  emulated; `off` with `crt` on; recall mode; every clip answered with 404;
  an imported list.
- **Frame timing** ran in the Claude browser pane, a real GPU-composited
  window, with the viewport emulated at 1280×800 (canvas 1280×688, about
  164 Hz, so an unloaded frame is 6.1 ms). Effects `full`, sound and voice
  on at volume 0, after a real click. Volume 0 plays every buffer and makes
  no noise in the room.
- **The study database** was not opened. Its modification time is unchanged
  (5 December).

No page errors in any run. The 404 scenario logs the browser's own
"Failed to load resource" line for each clip, as it should.

## 1. The clips

| Check | Expected | Observed | Result |
|---|---|---|---|
| One per card | 4,652 files, named by card id | 4,652 in `public/voice/`. Every JLPT card has one where the game asks for it; no file is without a card (unit test). | PASS |
| Read as the card reads it | The engine's own reading equals the card's first reading, for every clip | 3,950 from the kanji form. 702 from the kana: 556 cards have no kanji, and for 146 the engine reads the kanji another way (N5 25, N4 10, N3 53, N2 58). None failed; the build stops if one does. | PASS |
| Kana the engine split | Counted, not hidden | 50 of the 702. The manifest names them (`"from":"kana"` with `"words"` over 1). | PASS |
| Size | Measured before anything is committed; under 12 MB | 11,296,497 bytes. 1,318 to 4,155 bytes a file, 2,424 at the median. On disk the directory takes 19 MB, because each small file takes a 4 kB block. | PASS |
| Format | Ogg Opus, mono | Every file begins `OggS` and carries `OpusHead` (unit test). Decoded in the browser: 48 kHz, one channel, 150 to 1,120 ms. | PASS |
| The same build twice | The same bytes | A second full build compared with the first, file by file: no difference. | PASS |
| The word is not cut | Soft starts and fading ends kept | Before the fix, against the engine's own timing, a clip began up to 112 ms late (worst on *h*, *f*, *hy*) and ended up to 99 ms early (おくる, まわる). Now a clip keeps whatever the engine calls the word as well as whatever is loud. | PASS, after a fix |
| Every word as loud as another | A narrow spread | Loudest 200 ms of each decoded clip: 5th to 95th percentile −16.3 to −15.9 dB. As first built, to one peak, −16.2 to −10.8 dB, and 12 dB from quietest to loudest. | PASS, after a fix |
| The ones that are not | Counted | 181 clips (3.9%) are more than 0.5 dB under the rest, 26 by more than 2 dB, 8 by more than 3 dB, the quietest at −20.2 dB: held by the peak limit. | Noted |
| No sample clips | Decoded peak under 1 | Highest decoded sample of any clip 0.906 (rendered to at most 0.85; the encoder moves peaks). Before the levelling changed, one clip decoded at 1.003. | PASS, after a fix |
| The licence | Stated where a reader will find it | README, *Data licenses*: the voice's name, its two copyright holders, CC BY 3.0, and that the clips are that voice cut, levelled and re-encoded. | PASS |

## 2. When a word is said

The main run: sound and voice on, effects `full`, 95 s, to wave 3. 15 words
cleared, 2 left to land, 6 words shown by two ceremonies.

| Check | Expected | Observed | Result |
|---|---|---|---|
| Once for each moment | 23 moments, 23 words | 23 buffers of spoken word started: 6 for the ceremony, 15 for clears, 2 for landings, each of the card in question. | PASS |
| Never otherwise | No word with no cause | 0 of the 23 are unmatched. Nothing was said while a word fell, on a wrong answer or between waves. | PASS |
| At the ceremony | As the word is shown | 0 to 599 ms after the word appeared. The 599 is the first clip of the visit. | PASS |
| When cleared | With the kill | The buffer starts 3 to 71 ms before the stage has dropped the word (the stage is a frame or more behind the event). | PASS |
| When it lands | With the landing | 4 ms after the stage drops it, both times. | PASS |
| Fetched ahead | As the wave is announced, once | 6 clips fetched for 6 different words, each once, each decoded before it was first said. All answered 200. | PASS |
| The first word of a visit | Said | **As first built it was not.** The first clip took 641 ms to be ready and anything later than 350 ms was dropped, so the first word a player was shown was the one word never said. The ceremony now waits up to 4 s for the word it is showing. In the final runs the first word was said 333 to 652 ms after it appeared (main 599, `reduced` 435, `off` 333, recall 652). | PASS, after a fix |
| The level | 0.8 of the master gain | Every spoken buffer played through a gain of 0.80 into the master at 0.60. | PASS |
| Recall mode | The same | 2 shown, 4 cleared, 6 said, none unmatched. | PASS |

## 3. One voice at a time

| Check | Expected | Observed | Result |
|---|---|---|---|
| A newer word cuts an older one | The older is faded and stopped | The ceremony typed through fast: き was shown and its clip started 222 ms later; きみ was shown 343 ms after き. き was told to stop 120 ms into its 275 ms, on the frame きみ started. Seen again in the `reduced` and recall runs. | PASS |
| A word the ceremony has left | Not said late | In the same run ぼく was shown and passed in under 400 ms, before its clip (the first of the visit) was ready. It was not said. The next word, こ, was. | PASS |
| Never two left playing | No overlap that is not a fade | In every run, every word that began while another was still sounding had stopped it. In the pane's forced case, at most two buffers were alive at once, for the 30 ms of the fade; the longest tail was 44 ms. | PASS |
| Several on one frame | One said | Pane, wave 15: six words asked for on one frame, 18 times in 7 s, over live play. 22 words said in that time: one for each burst and four for the bot's own kills. | PASS |

## 4. The setting

| Check | Expected | Observed | Result |
|---|---|---|---|
| *Speak words* | A checkbox under the volume, on by default | Nothing stored: ticked, enabled, labelled "Speak words". | PASS |
| It writes through | Stored at once | Unticked: storage holds `"voice":false`. | PASS |
| While sound is off | Disabled, value kept | Sound unticked: the box is disabled and still ticked; storage holds `"voice":true`. | PASS |
| Keyboard | Focusable, Space toggles | Focused and pressed Space: unticked, stored. | PASS |
| Sound off | Nothing fetched, no audio at all | 2 words shown and 4 cleared: no request to `/voice/`, no audio context created, no source of any kind started. | PASS |
| *Speak words* off, sound on | The effects, no words | 2 shown, 4 cleared: no request to `/voice/`, no word said. One audio context; 19 effect sources started. | PASS |

## 5. Offline, and when something is missing

| Check | Expected | Observed | Result |
|---|---|---|---|
| Nothing leaves the machine (R20) | Every request to the game's own server | Main run, 166 requests: every one to `localhost:5183`, except `blob:` addresses the test's own recorder made inside the page. The same in the `reduced` and `off` runs. | PASS |
| Nothing is synthesized in the browser | No speech API | `speechSynthesis` is not referred to anywhere in `src/`. | PASS |
| A missing clip | Silence, no error, play goes on | Every clip answered 404: 2 words shown, 4 cleared, nothing said, no page error, the run played on. Each of the 4 clips was asked for once and never again, though all four words came back to be cleared (おんな, なに, いま, いち). | PASS |
| An imported word the data knows | Said | List of 猫 and 電脳: 猫 resolves to its JLPT card. Said at the ceremony and at each of its 3 clears. | PASS |
| An imported word it does not know | Silent, nothing asked for | 電脳 is a custom card: shown by the ceremony and cleared 3 times, never said. The only clip requested in the run was 猫's. | PASS |

## 6. Levels (spec §6)

Every one of the 4,652 clips, decoded, added sample by sample to each effect
voice rendered offline through the game's own `scheduleVoice`, at volume 1,
at 44.1, 48 and 96 kHz.

| Check | Expected | Observed | Result |
|---|---|---|---|
| A word over the effects of its own moment | Under full scale at any volume | At the level set, 0.8: yes for all thirteen mixes. The nearest are a kill, a miss and a lapse on one frame (the worst word reaches full scale at 0.829) and two misses (0.886). | PASS |
| As first built | The same | **No.** At 0.9, on clips levelled to one peak, the worst word reached full scale over a relit fifth step at 0.801 and over a kill, a miss and a lapse at 0.814. At full volume it would have clipped. | Fixed |
| By ear | | Not judged. | Not run |

## 7. Effects levels

| Check | Expected | Observed | Result |
|---|---|---|---|
| `full` | Words said | §2. | PASS |
| `reduced`, first run, reduced motion | The same | Nothing stored: 3 shown, 4 cleared, 1 landed; 8 said, none unmatched. | PASS |
| `off`, `crt` on | The same | 4 shown, 4 cleared, 1 landed; 9 said, none unmatched. | PASS |

## 8. The gates (PRD §8)

| Gate | Observed | Result |
|---|---|---|
| `npm run check` | 99 files, 1,105 tests, lint and types clean. | PASS |
| End-to-end | 3 of 3 (system Brave through a temporary config, since removed). | PASS |
| Nothing that falls changed | No file under `src/engine/` or `server/` is touched. Under `src/render/` only a test's settings fixture gains the new field. | PASS |
| Ink assets | Unchanged, 3,589,506 bytes. | PASS |
| No hex literal outside the tokens | The token tests are part of `npm run check`. No CSS was added. | PASS |

Frame timing, GPU pane, 1280×800, `full`, voice on. The bot clears every
word, to wave 16.

| Check | Expected | Observed | Result |
|---|---|---|---|
| Wave 10+, natural play | 95% of frames ≤ 16.7 ms | Waves 10 to 14: 17,025 frames over 104 s. p50 6.1 ms, p95 6.2 ms, p99 6.2 ms, slowest 36.4 ms. 0.129% over 16.7 ms, three over 33.4 ms. Phase 4, with no voice: 0.251%. | PASS |
| Whole run, waves 1 to 14 | Same | 50,091 frames over 306 s. p95 6.2 ms, 0.154% over 16.7 ms (phase 4: 0.238%), five over 33.4 ms, all 36.3 or 36.4 ms. 134 words cleared, 135 said. | PASS |
| Forced worst case, wave 15 | Same | Every 400 ms on one frame, on top of live play: phase 3's burst and six words asked for. 18 bursts, up to 104 effects alive. 1,076 frames over 6.8 s. p50 6.1 ms, p95 6.2 ms, p99 12.2 ms, slowest 84.9 ms. 0.465% over 16.7 ms, two over 33.4 ms. | PASS |

The slow frames of natural play come in a pattern of their own: one of 30
to 36 ms about every ten seconds and one of 18 ms two seconds after it, most
of them with nothing on the stage. Phase 4 measured the same share of them
before there was a voice. This run did not time-stamp its frames, so none
was matched to a word being said or not; the shares are what is compared.

## 9. Not covered

- **How it sounds.** Nobody has listened to the game with the voice in it.
  The balance against the effects, whether a word cut off by the next is
  unpleasant, and whether the voice wears over a long sitting are for the
  owner's ear. The recordings beside the proof sheet are the first 96 s.
- **Pitch accent.** Not checked for any word. The manifest records what the
  engine chose.
- **Pronunciation.** The check is on the engine's account of the reading,
  not on the sound it made.
- **One spoken word in the pane run is not traced.** 135 were said for 134
  clears. The extra one was in wave 1. That run timed frames and did not
  read the ceremony, so which moment it belonged to was not recorded.
- **The first clip's delay on another machine.** 0.34 to 0.76 s here, in a
  headless browser and from a development server. The 4 s the ceremony
  waits is a guess at what is enough elsewhere.
- **A browser that cannot decode Opus.** Not tried. It would be the missing
  clip case: silence.
- **A real key press waking the audio.** The headless runs started with
  audio allowed. The pane run began after a real click. A word asked for
  before the first key press is covered by a unit test only.
- **Sample rates other than 48 kHz in play.** The levels were measured at
  three rates offline; the runs were at 48 kHz.
- **The built app.** Everything ran against the development server.
  `npm run build` copies `public/voice/` like any other file there; it was
  not run.
- **Late in a wave.** The 350 ms limit for a cleared word was never reached
  in a run: every clip had been fetched as its wave was announced. Unit
  test only.
