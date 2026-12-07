# The Spoken Word — Design Spec

**Date:** 2026-12-06
**Status:** Implemented on `ink-phase-5-voice`. Phase 5 of `2026-12-05-ink-follow-through-prd.md`, R20 only. R19 landed in wahnahbe/kanjifall#19. Q9, the source of the voice, was the owner's to decide and was decided before anything was built (§2). The owner listened to a twelve-word sample on 2026-12-06 and accepted the voice before the rest was rendered. Every level in §6 was set by measurement; nobody has yet judged the balance against the effects by ear (§10). **Amended 2026-12-06 (the second voice).** The owner played the build and found the voice "way to robotic" and said it "cuts out way to fast". The voice, the engine and the shaping were replaced on `voice-voicevox`; §11 is that change, and where a section above is superseded it says so.
**Scope:** The JLPT words can be heard. One short clip per card, made ahead of time by an offline speech engine and committed, and played at three moments. One new setting. 4,652 audio files (11.3 MB), a build script and its record. No engine, server or schema change, and nothing that falls changes.
**Builds on:** `2026-08-08-juice-pass-design.md` (§4, the SFX player, and its rule against audio assets) and `2026-12-05-ink-sound-design.md` (the player's guarantees and the way levels are set), `2026-07-24-word-introduction-v2-design.md` (the ceremony, where pronunciation was "considered, not chosen"), and `2026-07-22-kotoba-drop-design.md` (where a listening mode is a possible future mode). The first three are amended in place (§9).

## 1. Purpose

The game teaches the reading of a word and never lets the player hear it. A reading typed in romaji is spelling. Whether きょう is said like *kyō* or like *ki-yo-u*, and where its pitch falls, is not on the screen anywhere.

After this pass every JLPT word is said once, in Japanese, at the moments its reading is already known to the player:

- **when it is introduced,** as the ceremony shows it;
- **when it is cleared,** as the stroke cuts it;
- **when it lands,** as the floor takes it.

It is never said while it is falling. That would be the answer.

### Non-goals

- **A listening mode** (a word is heard, the player types it). It is still a possible future mode. The clips it would need now exist.
- **A human voice.** The voice is synthetic and sounds it (§2).
- **Example sentences, kanji parts and glosses read aloud.** The word only.
- **A voice for imported words the bundled data does not know.** They stay silent (§4).
- **The results list.** Offered to the owner as a fourth moment and not chosen.
- **A choice of voice, a speed setting, a volume of its own.** One switch (§7).
- **A promise about pitch accent.** The engine chooses it from its dictionary. Nothing here checks it (§10).

## 2. Decisions log

| Decision | Chosen | Rejected | Why |
|---|---|---|---|
| The source (Q9, the owner's, 2026-12-06) | Clips made ahead of time by a speech engine, committed with the game | The browser's own speech synthesis; recorded human audio | Checked on this machine: the browser reports no voices at all, and with the system's speech service switched on, only a robotic formant voice. What a player heard would depend on their browser and operating system, and some browsers send the text to a server to be spoken, which R20 forbids. Recorded audio for 4,652 words has no source with a licence that fits and would be several times the size |
| The engine and the voice | Open JTalk 1.11 with the NAIST dictionary and the HTS voice "NIT ATR503 M001" | Another engine; a neural voice | It is in Ubuntu's own packages, runs with no network, and its voice may be redistributed (CC BY 3.0). It is the only Japanese voice so packaged, and it is male. The owner accepted these when choosing: a synthetic voice, one `apt install`, the repo larger by what was then estimated at 10 to 20 MB **Amended 2026-12-06 (the second voice).** Replaced by VOICEVOX and the voice 玄野武宏, chosen by the owner by ear (§11.1). |
| When a word is said (the owner's, 2026-12-06) | At the ceremony, when cleared, when it lands | Also on a results-list row; while it falls | Three moments were recommended and all three taken. The fourth was offered and not taken. While it falls is the answer |
| One clip per | Card, named by its id | Reading; kanji form | A card is what falls, what is cleared and what the ceremony shows, and its id is unique across levels. A merged homograph card accepts several readings and has one clip, of its first reading, the one the ceremony shows |
| What the engine is given | The word as written, kanji and all, when it reads that the way the card does; otherwise the card's kana | Always the kana; always the kanji | From the kanji the engine finds the word in its dictionary, and the dictionary's pitch accent with it. But it reads 146 of the 4,096 kanji forms some other way (何時 as なんじ where the card says いつ; 辛い as つらい where the card says からい). Given the kana, all 146 come out right |
| How "the way the card does" is checked | The engine's own account of each word it read, in a trace file, joined and compared with the card's first reading, katakana and hiragana alike | Listening; trusting the engine | It is the one check that can be run over 4,652 words. It is on the reading, not on how the reading is pronounced: the engine says を as お and the particle は as わ, and is right to **Amended 2026-12-06 (the second voice).** The new engine reports sounds, not spelling, so the check is now on how the reading is pronounced (§11.3). |
| Kana the engine does not recognize | Kept, and counted | Katakana in its place | For 50 of the 702 kana texts the engine splits the kana into several words (ひとつき as ひと and つき). The sounds are right; the accent is its guess. Giving it katakana instead changed the reading itself in 21 words (はつか became はっか), so that was not an escape **Amended 2026-12-06 (the second voice).** The counts are different for the new engine (§11.4). |
| A word that still reads wrong | The build stops | A clip of the wrong reading; a silent gap | No card is in that state. If one ever is, a missing clip is found by a test and a wrong one is not found by anything |
| Where the word starts and ends | Where the sound is above 2% of the clip's peak, and where the engine says the word is, whichever is wider | Loudness alone; the engine's timing alone | Measured over every card (§3.3). Loudness alone began up to 0.11 s late on a soft *h* or *f* and stopped up to 0.10 s early on a vowel dying away. The engine's timing alone cut sound as loud as 16% of the peak **Amended 2026-12-06 (the second voice).** Now the engine's timing alone, with more kept after the word (§11.5). |
| How clips are levelled | By loudness: the RMS of the loudest fifth of a second is the same for every clip, unless a sample would pass 0.85 | To one peak | Built to one peak first and measured: the loudest fifth of a second ranged over 12 dB between words. A word is as loud as it sounds, not as high as its highest sample **Amended 2026-12-06 (the second voice).** Still by loudness. The peak is now held by a limiter on the few samples that pass it, not by turning the whole clip down (§11.5). |
| The format | Ogg Opus, mono, 24 kbit/s, speech mode | WAV; MP3; a higher or lower rate | 2.4 kB a word. The same clips as WAV are about 230 MB. Opus is built for speech at this rate and every current browser decodes it. 24 kbit/s is the lowest setting at which the encoder keeps the full band for one voice; a third of each file is the container, which no bitrate changes |
| One file per word | 4,652 files | One file with every word in it and an index | A wave needs 10 to 15 words. A single 11 MB file would be fetched and decoded whole to say the first of them |
| Where the clips live | `public/voice/`, committed, like the ink sheets | Made when the game is installed | Making them needs four system packages. A player should not need a speech engine to hear a word **Amended 2026-12-06 (the second voice).** Making them now needs Docker and one package. |
| A clip that is not ready | Not said at all, if it is later than 350 ms after a word left the field, or 4 s after the ceremony showed it | Said whenever it arrives | A word said late belongs to no moment. The ceremony's word is still on screen, so it can wait; and it has to, because the first clip of a visit is slow (§5) |
| Loading | Every card of a wave is fetched and decoded as the wave is announced; the ceremony does the same for its own words. The last 64 decoded clips are kept | Fetch when the word is needed; fetch everything at start | Fetched at need, the first word of every wave would be late and dropped. Everything at start is 11 MB before the title screen |
| Two words at once | One voice. The newer word fades the older out over 30 ms as it starts | Both; a queue | Two words on top of each other are neither. A queue would say a word seconds after it was cleared **Amended 2026-12-06 (the second voice).** Over 120 ms now: at 30 the older word was heard as cut off. |
| The setting | *Speak words*, a checkbox under the volume, on by default, disabled while sound is off | No setting; a second volume slider | A player may want the effects without a voice reading over them. A slider is a second thing to balance, and the balance is set in one place (§6) |
| Imported words | A word the bundled data knows is a JLPT card, and is said. A custom card is silent | Synthesizing in the browser for custom cards | Nothing was rendered for a word the builder never saw, and the browser cannot be relied on to say it (the first row) |
| The level against the effects | 0.8 of the master gain, set by measurement. No limiter | By ear; a compressor | The sound spec's rule (§5 there): levels are set so that what play puts on one frame stays under full scale. At 0.8 every mix measured does, at any volume (§6) |
| The effects setting | Does not govern the voice | Silent at `off` | The voice is not decoration. Sound and *Speak words* govern it and nothing else does |
| Who asks for a word | The engine's events, through `attachSpeech`, beside `attachSfx`. The ceremony asks for its own | An engine change | The engine is untouched: `wordKilled`, `wordMissed` and `waveStarting` already carry the card |
| Recall mode | The same three moments | Reading mode only | In recall the meaning falls and the word is typed. Hearing it once it is cleared, or once it has landed, is the same reward and gives nothing away |

## 3. The clips

### 3.1 How one is made

**Amended 2026-12-06 (the second voice).** This section describes the first voice. The steps are the same in outline; §11.3 says what each is now.

`npm run build:voice` (`scripts/build-voice.ts`), for each of the 4,652 cards in `public/data/jlpt-n{5,4,3,2}.json`:

1. **Synthesize** the card's kanji form with `open_jtalk`, which writes a WAV (48 kHz, 16-bit, mono) and a trace of what it did.
2. **Check the reading.** The trace's analysis lists each word the engine found, with its reading in katakana. Joined, that must be the card's first reading. `readAs` compares them with both in hiragana and long marks left as written.
3. **Fall back.** If the card has no kanji, or step 2 fails, synthesize the card's first reading instead and check that. If it fails too, the build stops with the card's id.
4. **Shape** the WAV (§3.3): cut to the word, level, fade.
5. **Encode** with `opusenc --speech --bitrate 24`, with a fixed stream serial number and no comments, to `public/voice/<card id>.opus`.

Then, for a whole build: any clip whose card is gone is deleted, and `scripts/voice/manifest.json` is written.

The parsing, the check and the shaping are pure functions in `src/data/voiceClip.ts`, with tests, like the homograph merge in `src/data/homographs.ts`. Nothing in the game imports them. The script runs one worker per processor less two; all 4,652 take about 70 seconds.

### 3.2 What was made

**Amended 2026-12-06 (the second voice).** These are the first voice's numbers. The second voice's are in §11.4.

| | Cards |
|---|---|
| From the kanji form | 3,950 |
| From the kana, because there is no kanji | 556 |
| From the kana, because the engine reads the kanji another way | 146 (N5 25, N4 10, N3 53, N2 58) |
| Of the 702 from kana, taken by the engine for more than one word | 50 |
| Could not be read as the card reads it | 0 |

132 of the kanji forms are also taken for more than one word (相変わらず is 相変わら and ず). That is the dictionary's ordinary segmentation and the reading is checked across the pieces.

A clip is 150 to 1,120 ms long, 529 ms at the median; the words together are 41 minutes. A file is 1,318 to 4,155 bytes, 2,424 at the median. In all, **11,296,497 bytes**. A test holds the directory to 12 MB.

The manifest has one line per card: the text given to the engine, whether that was the kanji or the kana, how many words the engine took it for, the accent it chose for each (as it writes it: the mora the pitch falls after, over the number of morae), the clip's length and its size. It is what a later reader has in place of ears: the 146 and the 50 can be listed from it.

The same cards, on the same versions of the four packages, give the same bytes: a second build was compared with the first, file by file.

### 3.3 Shaping

**Amended 2026-12-06 (the second voice).** `shapeClip` was rewritten for the second voice (§11.5). What follows is how the first was shaped and why.

`shapeClip(pcm, shape, spoken)`.

**The word's edges.** The engine leaves 0.31 to 0.40 s of silence before a word and about half a second after. Two ways of finding the word were measured against each other over all 4,652:

- *Loudness.* The first and last sample above 2% of the clip's own peak. Against the engine's own timing this began 23 ms late at the median and up to 112 ms late, worst on words beginning with *h*, *f* and *hy*, whose first sound is quieter than 2%. It ended 23 ms early at the median and up to 99 ms early, on a final vowel dying away (おくる, まわる).
- *The engine's timing.* The trace times every sound, and the silences around the word are sounds called `sil`. But sound runs past those marks: outside them the loudest sample was 3% of the peak or more in one clip in twenty, and 16% in the worst.

So a clip keeps both: from whichever start is earlier to whichever end is later, and 20 ms of what lies beyond at each end, faded over 8 ms. A word that begins with *k*, *t* or *p* therefore begins with the stop's closure, up to about 0.1 s in which there is almost no sound. That is the word as the engine says it.

**The level.** The gain is whatever makes the RMS of the clip's loudest 200 ms equal to 0.16 (−16 dB), or whatever brings its highest sample to 0.85, whichever is less. Measured after encoding and decoding, in a browser:

| | Lowest | 5th percentile | Median | 95th | Highest |
|---|---|---|---|---|---|
| Loudest 200 ms, dB | −20.2 | −16.3 | −16.0 | −15.9 | −15.8 |
| Highest sample | 0.366 | 0.469 | 0.622 | 0.830 | 0.906 |

181 clips (3.9%) are more than half a decibel under the rest because the peak limit held them; 26 by more than 2 dB and 8 by more than 3. Those are words with one sharp sound in them. Levelled to one peak, as first built, the same row read −20.2, −16.2, −13.4, −10.8, −8.5.

The encoder moves peaks: a sample rendered at 0.85 can decode as high as 0.906. Before the levelling changed, one decoded at 1.003. Levels in §6 are from decoded clips for that reason.

## 4. Playing a word

`src/audio/speech.ts`. It shares the effects' audio context and master gain (`audioOutput()` in `sfx.ts`), so the volume setting governs both and there is still one context.

- **`voiceUrl(card)`** is `/voice/<id>.opus` for a JLPT card and nothing for a custom one.
- **`speech.warm(card)`** fetches and decodes a card's clip and keeps it.
- **`speech.speak(card, lateMs)`** says it once: the decoded clip through a gain of its own at `SPEECH_LEVEL` into the master gain. `lateMs` is how long its clip may take to be ready, 350 ms unless the caller says otherwise.
- **`speech.forget()`** gives up on a word that is not being said yet. A word already being said finishes.

The rules, each with a unit test:

- **Mute builds nothing.** With sound off, or *Speak words* off, nothing is fetched and no audio context is made. This is checked before anything else, as it is for the effects.
- **One voice.** A newer word ramps the older one's gain to nothing over 30 ms and stops it, as it starts. **Amended 2026-12-06 (the second voice).** Over 120 ms (`SPEECH_FADE_S`).
- **Only the newest.** Of two words asked for before either is ready, the older is never said.
- **Late is silent.** A clip not ready within `lateMs` is not said. It is still kept, so the next time it is there.
- **A sleeping context is woken first.** A browser holds audio until the page has had a key press or a click. A word asked for before that waits for the context, and is said only if it is still in time.
- **Each clip is asked for once.** A clip that is missing or will not decode is remembered as missing; it is not fetched again and it costs nothing but the voice.
- **Sixty-four clips are kept,** the most recently used. Decoded, a clip is about 100 kB, so the cache is about 6 MB.
- **Nothing here can break a moment.** No audio context, a failed fetch, a failed decode and a context that will not start are all silence.

## 5. When a word is said

| Moment | What asks | Waits for the clip |
|---|---|---|
| The ceremony shows a word | `AcquisitionCeremony`, once when the word appears. Typing, a wrong answer and Backspace do not repeat it | Up to 4 s, and not past the word: when the ceremony moves on or closes, a clip still loading is forgotten |
| A word is cleared | `wordKilled`, through `attachSpeech` | 350 ms |
| A word lands | `wordMissed`, through `attachSpeech`. A lesson, a lapse and a comeback dropped again alike | 350 ms |
| A wave is announced | `waveStarting`: every card of the wave is warmed. Nothing is said | |

Nothing else says a word: not a word appearing or falling, not a wrong answer, not the results list, not the stats screen.

**The first clip of a visit is slow.** In the walk (QA checklist §2), the first clip took 0.34 to 0.76 s from being asked for to being ready, and later ones 0.1 s: the browser starts its decoder for the first. As first built, the ceremony's word had the same 350 ms as any other, and the very first word a player was shown was the one word never said. That is why the ceremony waits, and why it forgets: a player who types through the ceremony faster than the clip arrives hears the next word, not the last one late.

**A word can be cut off.** A word cleared while another is still being said takes over from it. In ordinary play a word is 0.5 s and kills are further apart than that; in a burst, the last word wins.

## 6. Levels

**Amended 2026-12-06 (the second voice).** Measured again for the second voice: §11.6. The table below is the first voice's.

Measured the way the sound spec measured (§5 there): each effect voice rendered through `scheduleVoice` on an `OfflineAudioContext`, at a master volume of 1. Each of the 4,652 clips was decoded in the same browser and added to it sample by sample, both starting on the same frame, as they do in play. For each mix, the figure is the speech level at which the worst of the 4,652 words would first reach full scale. Lowest of 44.1, 48 and 96 kHz.

| A word, with | Effects alone | Level at which the worst word reaches full scale |
|---|---|---|
| A kill | 0.262 | 1.096 |
| A kill on a fifth step | 0.265 | 1.072 |
| A relit kill | 0.242 | 1.024 |
| A relit kill on a fifth step | 0.299 | 0.920 |
| A miss | 0.470 | 1.055 |
| A lapse | 0.328 | 0.904 |
| The last kill of a wave, and the wave clear | 0.496 | 0.917 |
| The miss that ends a run, and game over | 0.557 | 0.973 |
| The ceremony's chime | 0.149 | 1.012 |
| A kill and a miss | 0.553 | 1.049 |
| Two kills | 0.283 | 1.029 |
| Two misses | 0.939 | 0.886 |
| A kill, a miss and a lapse | 0.584 | 0.829 |

`SPEECH_LEVEL` is **0.8**, under every row. So a word over the effects of its own moment, or over three effect voices on one frame, does not reach full scale at any volume. There is still no limiter. Three misses on one frame clip without any word (sound spec §5.3), and a word does not change that.

At 0.8 a word's loudest fifth of a second is at −17.9 dB before the master gain, an RMS of 0.13. A kill's blip is a triangle wave peaking at 0.25, an RMS of 0.14 at its top and falling from there for 90 ms. So a word is about as loud as the top of the blip it follows, and lasts five times as long. Whether that is the right balance is for the ear (§10).

It was first set at 0.9, on clips levelled to one peak. Measured, the worst word then reached full scale over a relit fifth step at 0.80 and over a kill, a miss and a lapse at 0.81: it would have clipped at full volume. Both the levelling and the level were changed.

## 7. Effects and settings

| | `full` | `reduced` | `off` |
|---|---|---|---|
| A word said | Yes | The same | The same |

The voice is not decoration and no effects level changes it. `crt` changes none of it. A first run under `prefers-reduced-motion` has the voice on, as it has sound on.

| Sound | Speak words | Effects are heard | Words are said | Clips are fetched |
|---|---|---|---|---|
| On | On (the default) | Yes | Yes | As each wave is announced |
| On | Off | Yes | No | Never |
| Off | Either (the box is disabled and keeps its value) | No | No | Never |

Settings stored before this build have no `voice` field and load whole, with the voice on.

**Offline.** The clips are served by the game's own server from `public/voice/`. Nothing is synthesized while the game runs and no request leaves the machine (QA checklist §5).

## 8. Testing

- **Unit, the clips.** `src/data/__tests__/voiceClip.test.ts`: WAV in and out; the trim, by loudness and by the engine's span, each where the other would cut; the level, by loudness, with the peak as its limit, on a clip shorter than the window; the fade; a silent clip; the trace's analysis (several words, a word the dictionary does not know, a trace with none); the reading check (another reading of the same kanji, katakana against hiragana, long marks); the engine's span (a pause inside the text, a trace with nothing spoken).
- **Unit, the files.** `src/data/__tests__/voiceData.test.ts`: every JLPT card has a clip where the game asks for it; no clip is without a card; every file is Ogg Opus and the size the manifest records; the total is under 12 MB; each clip was made from the card as it is now. **Amended 2026-12-06 (the second voice).** 13 MB. `voiceClip.test.ts` now covers the reading as it is said, the particle は, the engine's span, the tail, and the limiter.
- **Unit, playback.** `src/audio/__tests__/speech.test.ts` holds each rule of §4 against a stand-in audio context; `attachSpeech.test.ts` the three events and nothing else.
- **Component.** `AcquisitionCeremony.test.tsx`: each word once as shown, the rest warmed, nothing repeated by typing, a skipped word not said again, the wait and the forgetting. `SettingsScreen.test.tsx`: the box writes through and is disabled while sound is off. `settings.test.ts`: the default, old stored settings, persistence.
- **In the running game.** `docs/qa/2026-12-05-ink-follow-through-phase-5-voice-checklist.md`.

## 9. Amendments to earlier specs

Made in place, each marked **Amended 2026-12-06 (phase 5)**.

- **`2026-12-05-ink-follow-through-prd.md`**: status and branch list; the non-goal on recorded audio, which R20 has now reopened; R20's criteria where the build is more exact; Q9, decided; the owner's second decision, recorded with phase 5's others.
- **`2026-08-08-juice-pass-design.md`**: the non-goal "Audio assets". The effects are still synthesized; the spoken words are files.
- **`2026-12-05-ink-sound-design.md`**: the non-goals "Recorded audio" and "pronunciation", and §5.3, which now has a fourth thing that can sound on a frame.
- **`2026-07-24-word-introduction-v2-design.md`**: the non-goal "Audio pronunciation ... considered, not chosen", and "Sound for the ceremony".
- **`2026-07-22-kotoba-drop-design.md`**: the listening mode stays a possible future mode; a note that its clips exist.

## 10. What this leaves

- **Nobody has judged the balance by ear.** The owner heard twelve clips alone, at the earlier level. The level against the effects is measured, not listened to. `SPEECH_LEVEL` is the one number to change.
- **Pitch accent is the engine's.** It comes from its dictionary for 3,950 words and for most of the 702 made from kana. For the 50 the engine split, it is a guess. Nothing checks any of it. The manifest lists them.
- **The reading is checked; the pronunciation is not.** That the engine's own account of a reading matches the card says nothing about how the voice renders it.
- **One voice, male, synthetic.** A second voice is a second render and a setting. **Amended 2026-12-06 (the second voice).** Still one voice and still male; a neural one now.
- **Stops begin late.** A word beginning with *k*, *t* or *p* has up to 0.1 s of closure before its first sound. **Amended 2026-12-06 (the second voice).** Still so: the clip begins where the engine says the word does.
- **The first word of a visit can be late.** Up to 0.76 s after the ceremony shows it, in the walk. It is said, not dropped.
- **A word can be cut off by the next,** and of several cleared on one frame only one is said.
- **Imported words the data does not know are silent,** at the ceremony and in play.
- **Merged homographs say one reading.** 私 accepts わたし and わたくし and says わたし.
- **The clips are tied to the card ids.** If the card data is rebuilt and ids change, `npm run build:voice` must be run again; the test fails until it is.
- **The listening mode** is not built.

## 11. The second voice

**Added 2026-12-06.** Branch `voice-voicevox`.

The owner played the build and said of the voice: "it sounds way to robotic and cuts out way to fast". Two causes, measured before anything was changed: the engine (an HTS voice is a statistical model of a vocoder, and sounds like one), and the shaping (a clip ended 20 ms after the word with an 8 ms fade, and a word interrupted by the next was gone in 30 ms).

### 11.1 Choosing it

The owner chose to hear samples first. Twelve words (`.cache/voice-lab/cards.json`: short and long, 橋 against 箸, a devoiced vowel, a small っ, kana only) were rendered seven ways and put on one page, every clip levelled and encoded the same:

| | Voice | Reads the twelve as the cards do | Pitch accent | Terms |
|---|---|---|---|---|
| A | The first voice as shipped | Yes | From its dictionary | CC BY 3.0 |
| B | The first voice, 120 ms kept after the word, 60 ms fade | Yes | The same | The same |
| C1, C2 | Kokoro 0.9.4, `jf_alpha` and `jm_kumo` | お父さん from kana only | **None.** Its input has no accent in it: 橋 and 箸 are given the same phonemes | Apache 2.0; no credit asked |
| D1 | VOICEVOX 0.26.2, 四国めたん | Yes | The same accents as A | Credit; commercial and not |
| D2 | VOICEVOX, No.7 (アナウンス) | Yes | The same | Credit; a commercial game must ask first |
| D3 | VOICEVOX, 玄野武宏 (ノーマル) | Yes | The same | Credit; commercial and not |

**The owner chose D3:** "i liked d3 the most". B was on the page to show whether the ending alone was the complaint. It was not.

### 11.2 The terms

Read on 2026-12-06, before a clip was committed: the engine's own terms and the voice's summary as the engine carries them, the VOICEVOX terms (voicevox.hiroshiba.jp/term), and the voice's terms from VirVox Project (its main site was down that day; the same page was read from the project's mirror).

- The audio may be used commercially or not, with the credit **VOICEVOX:玄野武宏** "in any suitable place".
- Anyone the audio is passed to as audio must be held to the same credit.
- Not allowed: training or fine-tuning a speech model on the audio; use without saying it was made with VOICEVOX; selling audio made for others to broadcast; use that harms the voice actor, or for crime, politics, religion or defamation.
- Only the engine's software may not be redistributed without its terms. The game ships none of it.

So the clips are not under the game's MIT licence. The README says so, with the credit and the conditions, and the Settings screen shows the credit under *Speak words* at every effects level (`VOICE_CREDIT` in `src/audio/speech.ts`). The terms may change; they say a change does not reach back to what was already published, except in a serious case.

### 11.3 How a clip is made now

The engine runs in Docker on this computer (`voicevox/voicevox_engine:cpu-0.26.2`, published on 127.0.0.1 only) and is spoken to over HTTP. `scripts/build-voice.ts` refuses any other version of it: another version may say a word another way. For each card:

1. **Ask** how it would say the card's kanji form (`/audio_query`). The answer is the morae it will say, in katakana, the accent of each phrase, and how long each sound will be.
2. **Check the reading.** The engine reports sounds, not spelling: がっこう comes back as ガッコオ. `soundsOf` writes the card's reading the same way (a long vowel is the vowel again; を is オ; づ and ぢ are ズ and ジ) and `saidAs` compares the two. A reading that ends in は may be said ワ: では, それでは, または, あるいは, こんにちは, こんばんは and じつは end in the particle, and are the only seven cards the rule touches. The cost of comparing sounds is that おう and おお are not told apart; they sound the same.
3. **Fall back** to the card's first reading in kana, as before. If that is not said as the card reads it either, the build stops.
4. **Synthesize** (`/synthesis`): a WAV at 24 kHz, 16-bit, mono, with 0.1 s asked for before the word and 0.35 s after.
5. **Shape** (§11.5) and **encode** as before.

The engine says one word at a time whatever it is sent: 120 words took 34 s at two, four and eight requests at once. All 4,652 take about 22 minutes, where the first voice took 70 seconds. `VOICE_KEEP=<folder>` keeps what the engine answered, so a build that only changes the shaping takes about a minute.

The same cards and the same engine give the same bytes: six words were rendered twice and compared, and the whole set was not rendered twice, but one word in twenty-three (203 of them) was synthesized again after the build and every one was the same bytes.

### 11.4 What was made

| | Cards |
|---|---|
| From the kanji form | 3,953 |
| From the kana, because there is no kanji | 556 |
| From the kana, because the engine says the kanji another way | 143 (N5 24, N4 9, N3 52, N2 58) |
| Of the 699 from kana, taken by the engine for more than one phrase | 10 |
| Could not be said as the card reads it | 0 |

The engine's misreadings are not all the first engine's: it says 静か as シズカカ and 晴れる as ハレレル, and the check catches both. 26 kanji forms are taken for more than one phrase.

A clip is 246 to 1,040 ms long, 581 at the median; the words together are 45 minutes. A file is 1,605 to 4,111 bytes, 2,668 at the median. In all, **12,400,404 bytes**, where the first voice was 11,296,497: each clip keeps a tenth of a second more. The test's budget is 13 MB.

The manifest's `words` is now `phrases`, and its accent is written as this engine writes it: the mora the pitch falls after, over the number of morae, with a word that never falls given its last mora. So あそこ is 3/3 where the first engine wrote 0/3, and a flat word cannot be told from one that falls after its last mora. Said alone, the two sound the same.

### 11.5 Shaping

`shapeClip(pcm, spoken, shape)`.

**The word's edges are the engine's.** The first voice's silence was silent, and the word was found by loudness and by the engine's timing together (§3.3). A neural voice's silence is not: it breathes. So the word is where the engine says it is: after the 0.1 s it was asked to lead with, for as long as its sounds add up to (`spokenSpan`).

**More is kept after the word.** 20 ms before it, faded in over 8, as before. **120 ms after it, faded out over the last 60.** What is kept is what the engine put there, which is the voice dying away. This is the fix for "cuts out way to fast", with the 120 ms fade on interruption (§4).

**The level, and a limiter.** Every clip is still levelled so the RMS of the word's loudest 200 ms is 0.16. The first voice was held to a peak of 0.85 by turning a whole clip down, and one clip in twenty-five was a little quieter for it. Built that way first, this voice was measured: 1,642 clips (35%) were more than half a decibel under the rest, 688 by more than 2 dB and 329 by more than 3, the quietest 7 dB under. Its highest samples are a few at the burst of a *k* or a *t* (過失, 勝ち, 百, 気), up to twelve times the word's RMS. So only those samples are brought down: a limiter whose gain is already down 1 ms before a sample that would pass 0.85 and is back 1 ms after it, moving smoothly between. Measured after encoding and decoding, in a browser:

| | Lowest | 5th percentile | Median | 95th | Highest |
|---|---|---|---|---|---|
| Loudest 200 ms, dB | -20.3 | -17.2 | -16.3 | -16.1 | -15.8 |
| Highest sample | 0.430 | 0.549 | 0.739 | 0.808 | 0.882 |

559 clips (12%) are more than half a decibel under the median, 11 by more than 2 dB and 1 by more than 3. The measure flatters long words a little: it is the loudest 200 ms of the whole clip, and a word shorter than that (胃, 絵, 柄 are a quarter of a second with their tails) has its tail counted in. The quietest by it is 胃.

The limiter acts on 3,016 of the 4,652 clips. In those it changes 1.5% of the samples at the median and 5.3% at most. The highest sample comes down by 1.9 dB at the median; by more than 3 dB in 768 clips and more than 6 dB in 42; by 7.9 dB at most (過失). The limit was first set at 0.85, as the first voice's was: the limiter then acted on fewer clips, but the encoder moved one peak to 0.997 and the levels in §11.6 came out lower (a word reached full scale over a lapse at 0.78). At 0.75 the highest decoded sample is 0.882.

### 11.6 Levels, measured again

The same method as §6, written again (the first measurement's script was not kept): each mix of effect voices rendered through `scheduleVoice` on an `OfflineAudioContext` at a master volume of 1, each of the 4,652 new clips decoded in the same browser and added to it sample by sample from the same frame. For each mix, the speech level at which the worst word would first reach full scale; the lowest of 44.1, 48 and 96 kHz.

| A word, with | Effects alone (the highest of the three rates) | Level at which the worst word reaches full scale |
|---|---|---|
| A kill | 0.266 | 1.126 |
| A kill on a fifth step | 0.265 | 1.111 |
| A relit kill | 0.247 | 0.968 |
| A relit kill on a fifth step | 0.299 | 0.933 |
| A miss | 0.470 | 0.986 |
| A lapse | 0.328 | 0.928 |
| The last kill of a wave, and the wave clear | 0.344 | 0.955 |
| The miss that ends a run, and game over | 0.557 | 0.948 |
| The ceremony's chime | 0.149 | 1.036 |
| A kill and a miss | 0.581 | 0.895 |
| Two kills | 0.283 | 1.090 |
| Two misses | 0.939 | 0.628 |
| A kill, a miss and a lapse | 0.671 | 0.741 |

`SPEECH_LEVEL` is now **0.7**, where it was 0.8. It is under every row but one. A word over a kill, a miss and a lapse on one frame reaches full scale at 0.741; at 0.8 it would have clipped at full volume. The row it is not under is two misses on one frame: those two voices alone are at 0.939, and a word over them reaches full scale at 0.628. That needs two words to land on the same frame with the volume near full, and the sound spec already records that three misses on one frame clip with no word at all (§5.3 there). Bringing the level under that row too would put the voice 1.3 dB lower again for the sake of it.

The figures for the effects alone are close to §6's, not equal to them: the mixes were written again from their descriptions, and which combo step "a kill" was measured at is not recorded there. Three rows differ by more than 0.03 (the last kill and the wave clear; a kill and a miss; a kill, a miss and a lapse).

At 0.7 a word's loudest fifth of a second is at about −19 dB before the master gain, an RMS of 0.11: a little under the top of the kill's blip (0.14), where the first voice was level with it. The ear may want it back; the room for that is in the limiter's ceiling, not here.

### 11.7 What this leaves

- **Only the owner has listened,** to twelve words on a page. A second page, 29 of the finished clips against the old ones, was handed over with the build. Nobody has listened to all 4,652.
- **The balance against the effects is measured, not heard,** as before.
- **The limiter has not been judged by ear.** It acts on a few samples of a burst. On the words it acts on most it turns those samples down by up to 7.9 dB.
- **Rebuilding needs Docker** and an image that is 4.5 GB on disk, where the first voice needed four small packages. Playing needs neither.
- **The clips carry a licence of their own** (§11.2), which a fork of the game inherits.
- **The first voice is gone from the repository** except in its history. `open-jtalk` is no longer used by anything.

