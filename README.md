# KanjiFall

**A falling-words Japanese typing game that teaches you JLPT vocabulary while you play.**

JLPT-tagged words fall from the top of the screen. You type the reading in
romaji — converted live to kana — and press Enter to destroy each word before
it hits the floor. Every attempt is recorded to a local SQLite database that
powers a personal analytics profile: words learned, a vocab-only JLPT level
estimate, a 30-day trend, a leech list, and pace tracking against your exam
date.

[![Demo video: in wave 6 a word has just been cleared in a burst of ink, under the caption "Words you miss come back more often"](docs/screenshots/demo.jpg)](docs/media/kanjifall-demo.mp4)

**[Watch the demo](docs/media/kanjifall-demo.mp4)** (79 seconds, with sound):
two new words are introduced, a first wave is played, and in a later, faster
wave one word is left to land. The voice in it is VOICEVOX:玄野武宏.

![Gameplay: two brushed ink strokes cross a word just cleared, while the next reading is typed and other words fall](docs/screenshots/gameplay.png)

KanjiFall is a **reinforcement** tool, not a flashcard app: arcade pressure
cements half-known words. New vocabulary arrives through paced *acquisition
ceremonies* — each new word pauses the game to show its reading, meaning, and
an example sentence, and you type it once before it ever falls:

![Acquisition ceremony introducing a new word inside a brushed ink circle](docs/screenshots/ceremony.png)

## Features

- **Four modes** — *Reading* (a word in kanji falls, type its reading),
  *Recall* (English gloss falls, type the Japanese; where several words share
  a gloss, such as 青 and 青い for "blue", any of them is accepted),
  *Listening* (a marker falls and the word is said; type what you hear) and
  *Kanji* (one kanji falls; type any word that uses it).
- **Daily challenge** — one fixed run per calendar day, from the title
  screen: 15 words you met before today over five waves, the same words in
  the same order on every try, with the day's best and number of tries.
- **Themes** — *Night* (the default: ink lit as neon on a dark ground),
  *Paper* (dark ink on warm paper) or *Sumi* (a warmer dark with jade
  light), in Settings. A theme applies at once, even mid-run.
- **Teach-first progression** — words are introduced in frequency-ordered
  tiers of 10 per JLPT level; a tier must be ~80% solid before the next
  unlocks, and a daily word goal paces how many new words each run may
  introduce.
- **Weighted review** — words you're weak on or haven't seen recently fall
  more often, spaced-repetition style.
- **Revenge runs** — replay exactly the words you missed last run: five
  waves of 10–15 drops, then a "Revenge complete" screen.
- **Forgot, as opposed to never knew** — a word you had and then dropped is
  marked `forgot` on the results list, and the stats screen counts those
  lapses, shows whether each word's comeback was taken back or dropped
  again, and lists the words you have not cleared since.
- **Patterns** — a second tab on the stats screen, over the last 90 days:
  the kanji you miss most when reading, how well words survive a gap, what
  kind of wrong answers you type (typo, another word's reading, other), and
  how accuracy changes through a session and by time of day.
- **Spoken words** — every JLPT word is said aloud when it is introduced,
  when you clear it and when it lands, and never while it is still falling.
  The clips are made ahead of time and stored with the game, so nothing is
  synthesized or sent anywhere while you play. *Speak words* in Settings
  turns the voice off and leaves the sound effects on.
- **Words you still owe** — a word you dropped and have not cleared since
  stays on the results screen and in the Revenge round, across runs and,
  for the last seven days, across reloads. A debt belongs to the mode it
  was dropped in: clearing a word in Recall does not settle it in Reading.
- **Slowest clears** — after a run, the results list the words you spent
  longest on (four seconds or more, not counting time spent on other
  words first): the ones you half-know.
- **Custom lists** — paste a word list (e.g. exported from your SRS) and play
  it with the same ceremony + review treatment.
- **Today, on the title screen** — how many of today's new words you have
  met, and your streak of days played, with a nudge when today's play is
  what keeps it.
- **Local-first analytics** — everything lives in one SQLite file on your
  machine; nothing leaves it.
- **Brushed ink lit as neon** — a sumi atmosphere behind the playfield,
  brush-edged chrome, and a motion grammar where forms move like ink and
  light moves like neon. Everything decorative scales with the effects
  setting; everything that carries game state renders at every level.

## Run it locally

Requires [Node.js](https://nodejs.org) 20 or newer.

```bash
git clone https://github.com/wahnahbe/kanjifall.git
cd kanjifall
npm install
npm run start
```

`npm run start` builds the client, serves the game and API from a single
process at http://localhost:8790, and opens it in your default browser
(best-effort — if it doesn't open, that URL is where the game is).

For development with hot reload (client + API):

```bash
npm run dev
```

`npm run dev` plays at the port Vite prints (5173, or 5174+ if 5173 is
taken), proxying `/api` through to the API on port 8790.

The API port is fixed at 8790 (override it with `KOTOBA_PORT`, which both
the server and the Vite proxy honor), so only one instance runs at a time.
If the API logs `FAILED to listen on port 8790` / `EADDRINUSE`, another
KanjiFall instance is still up — an earlier `npm run dev` or `npm start`, an
e2e run, or a dev server launched from a Claude Code preview — and
`npm run dev` tears itself down. Stop it (Windows:
`netstat -ano | findstr :8790` then `taskkill /PID <pid> /T /F`; macOS/Linux:
`lsof -i :8790`), or run this instance on another port:
`npx cross-env KOTOBA_PORT=8791 npm run dev`.

### How to play

Type `a–z` romaji — it converts to kana as you type. **Enter** submits,
**Backspace** edits, **Esc** clears the buffer; with nothing typed, **Esc**
pauses (the run also pauses when the window loses focus, and the pause screen
can end the run; for a moment after a wave starts, **Esc** is ignored so a
stray press from skipping the ceremony does not pause it). Each word that reaches the
floor costs a heart; three gone ends the run. A word cleared high on the
screen scores up to half again, down to no bonus by the time it is 60% of the
way down. A perfect wave (from wave 2:
no word landed, no wrong answer) gives one lost heart back, and the results
screen shows your best score for that mode, word pool and starting pace
(counting runs since the speed bonus was added on 9 December 2026). During a ceremony, type the
displayed reading once (or **Esc** to skip — a skipped word still counts as
introduced).

**Listening** says each word as it appears and once more as it nears the
floor; **Space** says the lowest word again. Clearing or dropping a word
shows its kanji, reading and meaning. Spellings that sound the same are
accepted (とうり for とおり). It needs *Sound* and *Speak words* on with the
volume above zero (the run chooser says so and can turn them on), and plays
only words that have a voice clip: every JLPT word, and imported words once
they have one (see "A voice for your own lists"). Listening practice counts
toward review, the streak and tiers, but not toward the level estimate.

**Kanji** draws its kanji from words you have already met and teaches no new
ones, so it opens once the words you have met in a pool use six different
kanji (play Reading first). With several kanji in the air, one answer clears
one kanji, the lowest. The word you typed is shown at the kill; a kanji that
lands shows a word you could have typed. Its Revenge round replays the kanji
you dropped and lasts until the page is reloaded. Kanji play counts toward
your streak and daily activity, but not toward words learned, the tier gate
or the level estimate.

The **Daily challenge** alternates between Reading and Recall by the day and
always runs at the normal pace, whatever Settings says. Words met today count
from tomorrow. Tries count toward your statistics and streak but not toward
any pool's best, and no Revenge round follows one. It needs the local server.

*Starting pace* in Settings begins a run at the speed of a later wave
(*fast* is wave 5's, *faster* is wave 9's) and scores it accordingly. The
game needs a physical keyboard; on a phone or tablet the title screen says so.

First visit: pick your target JLPT level, exam date, and daily word goal on
the setup screen — the tier gate and pace stats are driven by them.

## Tests

```bash
npm run check        # typecheck + lint + unit/component tests
npm run e2e          # Playwright end-to-end specs (wipes data/e2e.db)
```

First e2e run only: `npx playwright install chromium`. The e2e client runs on
its own port 5183, but the API shares port 8790 with `npm run dev`/`npm run
start` — stop either one before running e2e.

## Your data

Attempts, runs, and your profile live in `data/kotoba.db` (SQLite,
gitignored; the filename predates the KanjiFall rename). The app never
deletes or silently recreates this file — if it can't be opened you get an
error screen with the path and recovery steps instead of a silent reset. To
back it up, stop the server and copy the file (plus its `-wal`/`-shm`
siblings, if present). To start over, stop the server and move those
files somewhere else, such as a `data/backup-<date>/` folder (gitignored):
the next start makes a new, empty database, and moving them back in its
place restores the old one. Schema changes are applied to it when the server
starts and only ever add to it; the forgotten-word counts are complete from
the first run after 6 December 2026, when lapses began to be recorded.

Nothing leaves your computer: the game makes no requests to anywhere else.
The server listens on `127.0.0.1` only, and answers only requests addressed
to `localhost` that come from a page served from your own computer, so a
website open in another tab cannot read or change your data.

## Rebuilding the card data (optional)

The JLPT card files in `public/data/` are committed and deterministic — you
only need this if you change the pipeline in `scripts/build-data.ts`. Place
the raw datasets in `data/raw/` (gitignored):

| File(s) | Source |
|---|---|
| `jmdict-eng-3.6.2.json`, `kanjidic2-en-3.6.2.json` | [jmdict-simplified releases](https://github.com/scriptin/jmdict-simplified/releases) |
| `tatoeba-jpn-eng.tsv` | [Tatoeba downloads](https://tatoeba.org/en/downloads) (English–Japanese sentence pairs) |
| `term_meta_bank_1..5.json` | [yomitan-jlpt-vocab releases](https://github.com/stephenmk/yomitan-jlpt-vocab/releases) (unzip the dictionary) |

Then:

```bash
npm run build:data   # if it OOMs: NODE_OPTIONS=--max-old-space-size=4096
```

Identical inputs produce byte-identical output. Same-kanji homographs within
a level (e.g. 私 わたし/わたくし) are merged into one card that accepts
every reading — reading mode shows only the kanji, so separate cards would
be indistinguishable yet reject each other's correct answers.

The favicon (`public/favicon.svg`, the kanji 落 in the display face) is
likewise generated and committed: `npm run build:favicon` regenerates it from
the bundled Yuji Syuku font and the colour tokens.

## Rebuilding the ink flipbooks (optional)

The ink is drawn in [Blender](https://www.blender.org) (5.3), bristle by
bristle in Grease Pencil, and committed as sprite sheets in
`public/fx/ink/`: the slashes that cut a word down (four of them, so two
kills in a row never look the same), the rising stroke for a word won back,
the burst where a missed word hits the floor, the thread of dead ink where
a word you knew goes out, the scratch across a wrong answer, the enso
brushed around a new word (and beside the wave number after a perfect wave,
and across the field when a revenge round is cleared), the wash that
comes down the whole field to close a wave (and rises from the floor in red
to end a run), and the seal pressed beside a cleared tier.
Each one glitches apart, except the seal, which stays. You only need this to
change how the ink looks:

```bash
blender -b --factory-startup --python scripts/blender/ink_flipbooks.py -- --clip slash --quality final
```

Run it once per clip (`slash`, `slash-2`, `slash-3`, `slash-4`, `relit`,
`floor`, `snuff`, `strike`, `enso`, `wash`, `seal`); each takes under a minute. Each clip also has a calm
version (`slash-calm`, `slash-2-calm`, ..., `seal-calm`): the same stroke
with nothing torn, which is what plays when effects are set to "reduced".
Render it too whenever you change a clip's strokes, so the two stay the same
stroke. Each clip carries its own seed, so a re-render gives the same ink.

The strokes and their glitch timelines are in `scripts/blender/ink_brush.py`. The sheets
are greyscale ink with alpha, so their colour in the game is always a palette
token. `npm run dev` serves a viewer at `/scripts/blender/ink-preview.html`.
If a clip's frame count or cell size changes, update `INK_SHEETS` or
`INK_CALM_SHEETS` in `src/render/inkFlipbook.ts` to match; a test fails until
you do.

## Listening to the sound effects (optional)

Every sound effect is synthesized when it plays: tones and filtered noise, no
audio files. (The spoken words are the one exception; see the next section.)
The recipes are plain data in `src/audio/voices.ts`. `npm run dev`
serves a listening page at `/scripts/audio/sfx-preview.html` with a card for
each voice: its waveform, a button to play it, and, for the ones the ink pass
changed, a button to hear how it was before. Change a number in a recipe and
the page plays the new sound.

## Rebuilding the voice clips (optional)

The spoken words are 4,652 short Opus files in `public/voice/`, one per JLPT
card and named by its id (12.4 MB in all, about 2.7 kB a word). They are
committed, so you only need this if the cards change or you want a different
voice. They are made by [VOICEVOX](https://voicevox.hiroshiba.jp/), a
Japanese speech engine, in the voice 玄野武宏. The engine runs entirely on
your machine, in [Docker](https://docs.docker.com/engine/install/), and
listens on `127.0.0.1` only. Start it and leave it running in a terminal of
its own (the first start downloads about 2 GB):

```bash
docker run --rm -p 127.0.0.1:50021:50021 voicevox/voicevox_engine:cpu-0.26.2
```

The clips are encoded with `opusenc`:

```bash
sudo apt install opus-tools
```

```bash
npm run build:voice
```

It takes about 22 minutes: the engine says one word at a time. For each card
the engine is given the word as it is written, and its own account of how it
will say it is checked against the card's reading. Where the two differ (the
engine reads 何時 as なんじ; the card says いつ), the clip is made from the kana
instead. If a word still cannot be said the way its card reads it, the build
stops. Each clip is then cut to the word, with a little kept after it so it
does not end abruptly, levelled so no word is louder than another, and
encoded at 24 kbit/s.

`scripts/voice/manifest.json` records how every clip was made: the text the
engine was given, whether that was the kanji or the kana, the pitch accent it
chose, the clip's length and its size. 699 clips are made from kana (556
cards have no kanji; the engine reads the other 143 another way). For 10 of
those the engine took the kana for more than one phrase: the sounds are
right, and the pitch is its guess. The same inputs and the same version of
the engine give the same bytes.

To hear a few words without touching the rest:

```bash
npm run build:voice -- --only jm-1358280,jm-1206730 --out /tmp/voice-sample
```

## A voice for your own lists (optional)

Imported words the bundled data knows are spoken already. The rest are
silent until you render them, and the game says how many under the list on
the run chooser. To give them a voice, start the same engine as above, have
`opus-tools` installed, and run:

```bash
npm run build:voice -- --lists            # every list; --list <n> for one
npm run build:voice -- --lists --dry-run  # only say what would be made
```

It reads `data/kotoba.db` read-only, calls the engine only for words that
have no clip yet, and takes about a third of a second a word. Nothing leaves
the machine, and the game never calls the engine. The clips go to
`data/voice/` with their own `manifest.json`: they are your data, not part
of the repository (the folder is git-ignored; `KOTOBA_VOICE` or `--out`
moves it), so back them up with the database. Deleting a list keeps its
clips; `npm run build:voice -- --lists --prune` deletes the ones no list
uses. A word the engine cannot say the way your card reads it is listed and
stays silent.

These clips are VOICEVOX 玄野武宏 output, under the same terms as the
shipped ones (see "Data licenses"), not the MIT licence.

*This path was built and tested against a stand-in engine only: no real
clip has been rendered with it yet.*

## Documentation

Design specs and implementation plans live in `docs/superpowers/` —
`specs/2026-07-22-kotoba-drop-design.md` is the main design document; each
sub-project (word introduction, tiered vocabulary, list import, the juice
pass) has its own dated spec and plan. (The docs predate the rename —
"kotoba-drop" is KanjiFall's original name.)

## Data licenses

- Dictionary entries and kanji data: [JMdict and KANJIDIC2](https://www.edrdg.org/)
  (EDRDG licence), via [jmdict-simplified](https://github.com/scriptin/jmdict-simplified).
- Example sentences: [Tatoeba](https://tatoeba.org) (CC-BY 2.0 FR).
- JLPT level lists: [Jonathan Waller's JLPT resources](https://www.tanos.co.uk/jlpt/)
  (CC-BY), via [yomitan-jlpt-vocab](https://github.com/stephenmk/yomitan-jlpt-vocab).
- Spoken words (`public/voice/`, and any clips you render into `data/voice/`): **VOICEVOX:玄野武宏**. Synthesized with
  the [VOICEVOX](https://voicevox.hiroshiba.jp/) engine in the voice 玄野武宏
  ([VirVox Project](https://www.virvoxproject.com/)), then cut, levelled and
  re-encoded. The clips are not under the MIT licence. They may be used,
  commercially or not, under the
  [VOICEVOX terms](https://voicevox.hiroshiba.jp/term/) and the
  [voice's terms](https://www.virvoxproject.com/voicevoxの利用規約): keep the
  credit "VOICEVOX:玄野武宏" wherever they are used, hold anyone you pass
  them to to the same, and do not train a speech model on them. The game
  shows the credit in Settings. The demo video
  (`docs/media/kanjifall-demo.mp4`) uses these clips, shows the credit on
  its last screen, and is under the same terms.

Code is [MIT licensed](LICENSE); the voice clips are the exception above.
