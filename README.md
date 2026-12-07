# KanjiFall

**A falling-words Japanese typing game that teaches you JLPT vocabulary while you play.**

JLPT-tagged words fall from the top of the screen. You type the reading in
romaji — converted live to kana — and press Enter to destroy each word before
it hits the floor. Every attempt is recorded to a local SQLite database that
powers a personal analytics profile: words learned, a vocab-only JLPT level
estimate, a 30-day trend, a leech list, and pace tracking against your exam
date.

![Gameplay: two brushed ink strokes cross a word just cleared, while the next reading is typed and other words fall](docs/screenshots/gameplay.png)

KanjiFall is a **reinforcement** tool, not a flashcard app: arcade pressure
cements half-known words. New vocabulary arrives through paced *acquisition
ceremonies* — each new word pauses the game to show its reading, meaning, and
an example sentence, and you type it once before it ever falls:

![Acquisition ceremony introducing a new word inside a brushed ink circle](docs/screenshots/ceremony.png)

## Features

- **Two modes** — *Reading* (kanji falls, type its reading) and *Recall*
  (English gloss falls, type the Japanese).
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
- **Custom lists** — paste a word list (e.g. exported from your SRS) and play
  it with the same ceremony + review treatment.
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
**Backspace** edits, **Esc** clears the buffer. Each word that reaches the
floor costs a heart; three gone ends the run. During a ceremony, type the
displayed reading once (or **Esc** to skip — a skipped word still counts as
introduced).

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
card and named by its id (11.3 MB in all, about 2.4 kB a word). They are
committed, so you only need this if the cards change or you want a different
voice. They are made by [Open JTalk](https://open-jtalk.sourceforge.net/), a
Japanese speech engine that runs entirely on your machine:

```bash
sudo apt install open-jtalk open-jtalk-mecab-naist-jdic hts-voice-nitech-jp-atr503-m001 opus-tools
```

```bash
npm run build:voice
```

It takes about a minute. For each card the engine is given the word as it is
written, and its own account of how it read it is checked against the card's
reading. Where the two differ (the engine reads 何時 as なんじ; the card says
いつ), the clip is made from the kana instead. If a word still cannot be read
the way its card reads it, the build stops. Each clip is then cut to the
word, levelled so no word is louder than another, and encoded at 24 kbit/s.

`scripts/voice/manifest.json` records how every clip was made: the text the
engine was given, whether that was the kanji or the kana, the pitch accent it
chose, the clip's length and its size. 702 clips are made from kana (556
cards have no kanji; the engine reads the other 146 another way). For 50 of
those the engine took the kana for more than one word: the sounds are right,
and the pitch is its guess. The same inputs and the same versions of the
tools give the same bytes.

To hear a few words without touching the rest:

```bash
npm run build:voice -- --only jm-1358280,jm-1206730 --out /tmp/voice-sample
```

Words from an imported list that the bundled data does not know have no clip
and stay silent.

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
- Spoken words (`public/voice/`): synthesized with
  [Open JTalk](https://open-jtalk.sourceforge.net/) and the NAIST Japanese
  Dictionary (both BSD 3-clause) from the HTS voice "NIT ATR503 M001",
  © 2003–2012 Nagoya Institute of Technology, Department of Computer Science,
  and 2003–2008 Tokyo Institute of Technology, Interdisciplinary Graduate
  School of Science and Engineering
  ([CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)). The clips
  are that voice, cut, levelled and re-encoded.

Code is [MIT licensed](LICENSE).
