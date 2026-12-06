/**
 * Build public/voice/<card id>.opus, one spoken clip per JLPT card, and
 * scripts/voice/manifest.json, the record of how each was made (PRD R20,
 * ink-voice spec §3).
 *
 * The voice is Open JTalk's, run here and nowhere else: the game only plays
 * the files. Needs four Ubuntu packages (no network once they are there):
 *   sudo apt install open-jtalk open-jtalk-mecab-naist-jdic hts-voice-nitech-jp-atr503-m001 opus-tools
 *
 * Run: npm run build:voice
 *      npm run build:voice -- --only jm-1579110,jm-1206900 --out /tmp/sample
 * Fails hard (exit 1) if any card cannot be read the way the card reads it.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join } from 'node:path';
import { levelFileSchema } from '../src/data/schema.ts';
import { decodeWav, encodeWav, parseAnalysis, parseSpoken, readAs, shapeClip, type AnalysedWord, type ClipShape, type Span } from '../src/data/voiceClip.ts';
import type { Card } from '../src/engine/types.ts';

const DICTIONARY = process.env.OPEN_JTALK_DIC ?? '/var/lib/mecab/dic/open-jtalk/naist-jdic';
const VOICE = process.env.OPEN_JTALK_VOICE ?? '/usr/share/hts-voice/nitech-jp-atr503-m001/nitech_jp_atr503_m001.htsvoice';
const VOICE_NAME = 'nitech-jp-atr503-m001 (HTS voice, Nagoya Institute of Technology, CC BY 3.0)';
const DATA_DIR = 'public/data';
const OUT_DIR = 'public/voice';
const MANIFEST = 'scripts/voice/manifest.json';
const LEVELS = [5, 4, 3, 2] as const;

/** The engine leaves a third to half a second of silence each side of a
 *  word. A clip keeps 20 ms of it and fades over 8. Its loudest fifth of a
 *  second is levelled to an RMS of 0.16 (-16 dB), unless that would take a
 *  sample past 0.85; about one clip in twenty-five is held back by that. The word
 *  itself is whatever is louder than 2% of its peak, and whatever the engine
 *  says is the word (measured over every card on 2026-12-06: loudness alone
 *  started up to 0.1 s late on a soft h or f and stopped up to 0.1 s early
 *  on a fading vowel; the engine's timing alone cut sound as loud as 15% of
 *  the peak). */
const SHAPE: ClipShape = { silenceRatio: 0.02, padMs: 20, fadeMs: 8, loudness: 0.16, loudnessMs: 200, peak: 0.85 };
/** Opus, tuned for speech. 24 kbit/s is the lowest setting at which the
 *  encoder keeps the full band for a mono voice. */
const BITRATE_KBPS = 24;

interface Rendered {
  /** What the engine was given: the kanji form, or the kana when it reads
   *  the kanji some other way. */
  text: string;
  from: 'kanji' | 'kana';
  /** How many words the engine took the text to be. More than one for a
   *  kana text means it guessed at the words, and the accent with them. */
  words: number;
  accent: string;
  ms: number;
  bytes: number;
}

function run(command: string, args: string[], stdin?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = execFile(command, args, (error, _stdout, stderr) => {
      if (error) reject(new Error(`${command}: ${stderr.trim() || error.message}`));
      else resolve();
    });
    if (stdin !== undefined) child.stdin?.end(stdin);
  });
}

async function synthesize(text: string, scratch: string): Promise<{ wav: Uint8Array; words: AnalysedWord[]; spoken: Span }> {
  const wav = join(scratch, 'word.wav');
  const trace = join(scratch, 'word.trace');
  await run('open_jtalk', ['-x', DICTIONARY, '-m', VOICE, '-ow', wav, '-ot', trace], text);
  const report = readFileSync(trace, 'utf8');
  return { wav: readFileSync(wav), words: parseAnalysis(report), spoken: parseSpoken(report) };
}

async function render(card: Card, outDir: string, scratch: string): Promise<Rendered> {
  const reading = card.kana[0];
  // The kanji form first: the dictionary knows the word, and its accent. If
  // the engine reads those kanji some other way, the card's own kana.
  let from: Rendered['from'] = 'kana';
  let text = reading;
  let spoken = card.kanji === null ? null : await synthesize(card.kanji, scratch);
  if (spoken !== null && readAs(spoken.words, reading)) {
    from = 'kanji';
    text = card.kanji!;
  } else {
    spoken = await synthesize(reading, scratch);
    if (!readAs(spoken.words, reading)) {
      throw new Error(`${card.id} ${card.kanji ?? ''} ${reading}: read as ${spoken.words.map((w) => w.reading).join('')}`);
    }
  }
  const clip = shapeClip(decodeWav(spoken.wav), SHAPE, spoken.spoken);
  if (clip.samples.length === 0) throw new Error(`${card.id} ${text}: the engine wrote silence`);
  const shaped = join(scratch, 'shaped.wav');
  const out = join(outDir, `${card.id}.opus`);
  writeFileSync(shaped, encodeWav(clip));
  // A fixed serial number and no comments: the same input is the same bytes.
  await run('opusenc', [
    '--quiet', '--speech', '--bitrate', String(BITRATE_KBPS), '--serial', '1',
    '--discard-comments', '--discard-pictures', shaped, out,
  ]);
  return {
    text, from,
    words: spoken.words.length,
    accent: spoken.words.map((w) => w.accent).join(' '),
    ms: Math.round((clip.samples.length / clip.sampleRate) * 1000),
    bytes: statSync(out).size,
  };
}

function argument(name: string): string | undefined {
  const at = process.argv.indexOf(name);
  return at === -1 ? undefined : process.argv[at + 1];
}

async function main(): Promise<void> {
  for (const path of [DICTIONARY, VOICE]) {
    if (!existsSync(path)) throw new Error(`${path} is missing. See the top of scripts/build-voice.ts for the packages.`);
  }
  const all: Card[] = LEVELS.flatMap((level) => levelFileSchema.parse(JSON.parse(readFileSync(join(DATA_DIR, `jlpt-n${level}.json`), 'utf8'))).cards);
  const strange = all.filter((card) => !/^[A-Za-z0-9-]+$/.test(card.id));
  if (strange.length > 0) throw new Error(`card ids that cannot be file names: ${strange.slice(0, 5).map((c) => c.id).join(', ')}`);
  if (new Set(all.map((c) => c.id)).size !== all.length) throw new Error('card ids are not unique across levels');

  const only = argument('--only')?.split(',');
  const outDir = argument('--out') ?? OUT_DIR;
  const whole = only === undefined && outDir === OUT_DIR;
  const cards = only === undefined ? all : only.map((id) => {
    const card = all.find((c) => c.id === id);
    if (card === undefined) throw new Error(`no card ${id}`);
    return card;
  });
  mkdirSync(outDir, { recursive: true });

  const scratchRoot = mkdtempSync(join(tmpdir(), 'kanjifall-voice-'));
  const rendered = new Map<string, Rendered>();
  const failures: string[] = [];
  let next = 0;
  const workers = Math.max(1, cpus().length - 2);
  await Promise.all(Array.from({ length: workers }, async (_, worker) => {
    const scratch = join(scratchRoot, String(worker));
    mkdirSync(scratch);
    while (next < cards.length) {
      const card = cards[next];
      next += 1;
      try {
        rendered.set(card.id, await render(card, outDir, scratch));
      } catch (error) {
        failures.push(error instanceof Error ? error.message : String(error));
      }
      if (rendered.size % 500 === 0 && rendered.size > 0) console.log(`  ${rendered.size} of ${cards.length}`);
    }
  }));
  rmSync(scratchRoot, { recursive: true, force: true });
  if (failures.length > 0) {
    console.error(`${failures.length} card(s) failed:\n  ${failures.slice(0, 20).join('\n  ')}`);
    process.exit(1);
  }

  const entries = [...rendered].sort(([a], [b]) => a.localeCompare(b));
  const bytes = entries.reduce((sum, [, r]) => sum + r.bytes, 0);
  const fromKana = entries.filter(([, r]) => r.from === 'kana');
  console.log(`${entries.length} clips, ${(bytes / 1e6).toFixed(2)} MB, ${Math.round(bytes / entries.length)} bytes each on average`);
  console.log(`from the kanji form: ${entries.length - fromKana.length}; from the kana: ${fromKana.length} (${fromKana.filter(([, r]) => r.words > 1).length} of them taken as several words)`);

  if (only !== undefined) {
    for (const card of cards) {
      const r = rendered.get(card.id)!;
      console.log(`  ${card.id}  ${card.kanji ?? card.kana[0]} (${card.kana[0]})  from the ${r.from} "${r.text}", ${r.words} word(s), accent ${r.accent}, ${r.ms} ms, ${r.bytes} bytes`);
    }
  }
  if (whole) {
    // A clip whose card is gone goes too.
    const known = new Set(all.map((c) => `${c.id}.opus`));
    for (const file of readdirSync(OUT_DIR)) if (file.endsWith('.opus') && !known.has(file)) rmSync(join(OUT_DIR, file));
    mkdirSync('scripts/voice', { recursive: true });
    // One card to a line, so a change to one word is one line of a diff.
    const head = JSON.stringify({
      voice: VOICE_NAME, engine: 'Open JTalk 1.11, NAIST Japanese Dictionary', bitrateKbps: BITRATE_KBPS, shape: SHAPE,
      clips: entries.length, bytes,
    }, null, 1).slice(0, -2);
    const lines = entries.map(([id, r]) => `  ${JSON.stringify(id)}: ${JSON.stringify(r)}`);
    writeFileSync(MANIFEST, `${head},\n "cards": {\n${lines.join(',\n')}\n }\n}\n`);
    console.log(`wrote ${MANIFEST}`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
