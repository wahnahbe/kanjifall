/**
 * Build public/voice/<card id>.opus, one spoken clip per JLPT card, and
 * scripts/voice/manifest.json, the record of how each was made (PRD R20,
 * ink-voice spec §3).
 *
 * The voice is VOICEVOX's 玄野武宏, run here and nowhere else: the game only
 * plays the files. The engine runs on this computer, in Docker, and answers
 * on 127.0.0.1 only; nothing is sent anywhere else. Start it, and leave it
 * running in another terminal:
 *   docker run --rm -p 127.0.0.1:50021:50021 voicevox/voicevox_engine:cpu-0.26.2
 * The clips are encoded by opusenc:
 *   sudo apt install opus-tools
 *
 * Run: npm run build:voice
 *      npm run build:voice -- --only jm-1579110,jm-1206900 --out /tmp/sample
 * Fails hard (exit 1) if any card cannot be read the way the card reads it.
 *
 * The clips may be used with the credit "VOICEVOX:玄野武宏" (README, "Data
 * licenses"). Anyone given them is held to the same credit.
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { levelFileSchema } from '../src/data/schema.ts';
import { accentOf, decodeWav, encodeWav, saidAs, shapeClip, spokenSpan, type AudioQuery, type ClipShape } from '../src/data/voiceClip.ts';
import type { Card } from '../src/engine/types.ts';

const ENGINE_URL = process.env.VOICEVOX_URL ?? 'http://127.0.0.1:50021';
/** The engine the committed clips were made with. Another version may say a
 *  word another way, so the build refuses one until this is changed. */
const ENGINE_VERSION = '0.26.2';
const SPEAKER = '玄野武宏';
const STYLE = 'ノーマル';
const CREDIT = `VOICEVOX:${SPEAKER}`;
const DATA_DIR = 'public/data';
const OUT_DIR = 'public/voice';
const MANIFEST = 'scripts/voice/manifest.json';
const LEVELS = [5, 4, 3, 2] as const;
/** Requests in flight at once. The engine synthesizes one word at a time
 *  whatever it is sent (measured: 120 words took 34 s at two, four and
 *  eight at once), so this only keeps the encoder out of its way. */
const WORKERS = Number(process.env.VOICE_WORKERS ?? 2);
/** Optional: a folder that keeps what the engine answered for each text, so
 *  a build that only changes the shaping takes a minute and not twenty.
 *  Nothing checks it against the engine: empty it when the engine changes. */
const KEEP_DIR = process.env.VOICE_KEEP;

/** The engine is asked for 0.1 s of silence before the word and 0.35 s
 *  after, and says how long the word between them is. Its silence is not
 *  silent, so the word is found by that timing and not by loudness. A clip
 *  keeps 20 ms before the word, faded in over 8, and 120 ms after it, faded
 *  out over the last 60: the first voice was cut 20 ms after the word and
 *  was heard as cut off. The word's loudest fifth of a second is levelled to
 *  an RMS of 0.16 (-16 dB), and the samples that would then pass 0.75, the
 *  burst of a k or a t above all, are limited to it (ink-voice spec §11.5:
 *  0.75 is what keeps a word under full scale over the effects). */
const LEAD_S = 0.1;
const TRAIL_S = 0.35;
const SHAPE: ClipShape = { headMs: 20, headFadeMs: 8, tailMs: 120, tailFadeMs: 60, loudness: 0.16, loudnessMs: 200, peak: 0.75, limitMs: 1 };
/** Opus, tuned for speech. 24 kbit/s is the lowest setting at which the
 *  encoder keeps the full band for a mono voice. */
const BITRATE_KBPS = 24;

interface Rendered {
  /** What the engine was given: the kanji form, or the kana when it reads
   *  the kanji some other way. */
  text: string;
  from: 'kanji' | 'kana';
  /** How many accent phrases the engine took the text to be. More than one
   *  for a kana text means it guessed at the words, and the accent with
   *  them. */
  phrases: number;
  accent: string;
  ms: number;
  bytes: number;
}

function run(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(command, args, (error, _stdout, stderr) => {
      if (error) reject(new Error(`${command}: ${stderr.trim() || error.message}`));
      else resolve();
    });
  });
}

async function engine(path: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${ENGINE_URL}${path}`, init);
  } catch {
    throw new Error(`no VOICEVOX engine at ${ENGINE_URL}. See the top of scripts/build-voice.ts for how to start it.`);
  }
  if (!response.ok) throw new Error(`the engine answered ${response.status} to ${path.split('?')[0]}`);
  return response;
}

/** The id the engine knows the voice by, after checking it is the engine
 *  and the voice the clips are made with. */
async function findStyle(): Promise<number> {
  const version = (await (await engine('/version')).json()) as string;
  if (version !== ENGINE_VERSION) {
    throw new Error(`the engine is version ${version}; the clips are made with ${ENGINE_VERSION} (ENGINE_VERSION in scripts/build-voice.ts)`);
  }
  const speakers = (await (await engine('/speakers')).json()) as { name: string; styles: { name: string; id: number }[] }[];
  const style = speakers.find((s) => s.name === SPEAKER)?.styles.find((s) => s.name === STYLE);
  if (style === undefined) throw new Error(`the engine has no voice ${SPEAKER} (${STYLE})`);
  return style.id;
}

function kept(text: string, kind: 'json' | 'wav'): string | null {
  return KEEP_DIR === undefined ? null : join(KEEP_DIR, `${createHash('sha256').update(text).digest('hex').slice(0, 24)}.${kind}`);
}

async function ask(text: string, style: number): Promise<AudioQuery> {
  const file = kept(text, 'json');
  if (file !== null && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as AudioQuery;
  const answer = (await (await engine(`/audio_query?speaker=${style}&text=${encodeURIComponent(text)}`, { method: 'POST' })).json()) as AudioQuery;
  const query = { ...answer, prePhonemeLength: LEAD_S, postPhonemeLength: TRAIL_S, outputStereo: false };
  if (file !== null) writeFileSync(file, JSON.stringify(query));
  return query;
}

async function synthesize(text: string, query: AudioQuery, style: number): Promise<Uint8Array> {
  const file = kept(text, 'wav');
  if (file !== null && existsSync(file)) return readFileSync(file);
  const response = await engine(`/synthesis?speaker=${style}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(query),
  });
  const wav = new Uint8Array(await response.arrayBuffer());
  if (file !== null) writeFileSync(file, wav);
  return wav;
}

async function render(card: Card, style: number, outDir: string, scratch: string): Promise<Rendered> {
  const reading = card.kana[0];
  // The kanji form first: the dictionary knows the word, and its accent. If
  // the engine reads those kanji some other way, the card's own kana.
  let from: Rendered['from'] = 'kana';
  let text = reading;
  let query = card.kanji === null ? null : await ask(card.kanji, style);
  if (query !== null && saidAs(query, reading)) {
    from = 'kanji';
    text = card.kanji!;
  } else {
    query = await ask(reading, style);
    if (!saidAs(query, reading)) {
      throw new Error(`${card.id} ${card.kanji ?? ''} ${reading}: read as ${query.accent_phrases.flatMap((p) => p.moras.map((m) => m.text)).join('')}`);
    }
  }
  const clip = shapeClip(decodeWav(await synthesize(text, query, style)), spokenSpan(query), SHAPE);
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
    phrases: query.accent_phrases.length,
    accent: accentOf(query),
    ms: Math.round((clip.samples.length / clip.sampleRate) * 1000),
    bytes: statSync(out).size,
  };
}

function argument(name: string): string | undefined {
  const at = process.argv.indexOf(name);
  return at === -1 ? undefined : process.argv[at + 1];
}

async function main(): Promise<void> {
  const style = await findStyle();
  if (KEEP_DIR !== undefined) mkdirSync(KEEP_DIR, { recursive: true });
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
  await Promise.all(Array.from({ length: Math.max(1, WORKERS) }, async (_, worker) => {
    const scratch = join(scratchRoot, String(worker));
    mkdirSync(scratch);
    while (next < cards.length) {
      const card = cards[next];
      next += 1;
      try {
        rendered.set(card.id, await render(card, style, outDir, scratch));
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
  console.log(`from the kanji form: ${entries.length - fromKana.length}; from the kana: ${fromKana.length} (${fromKana.filter(([, r]) => r.phrases > 1).length} of them taken as several phrases)`);

  if (only !== undefined) {
    for (const card of cards) {
      const r = rendered.get(card.id)!;
      console.log(`  ${card.id}  ${card.kanji ?? card.kana[0]} (${card.kana[0]})  from the ${r.from} "${r.text}", ${r.phrases} phrase(s), accent ${r.accent}, ${r.ms} ms, ${r.bytes} bytes`);
    }
  }
  if (whole) {
    // A clip whose card is gone goes too.
    const known = new Set(all.map((c) => `${c.id}.opus`));
    for (const file of readdirSync(OUT_DIR)) if (file.endsWith('.opus') && !known.has(file)) rmSync(join(OUT_DIR, file));
    mkdirSync('scripts/voice', { recursive: true });
    // One card to a line, so a change to one word is one line of a diff.
    const head = JSON.stringify({
      voice: `${SPEAKER} (${STYLE})`, credit: CREDIT, engine: `VOICEVOX Engine ${ENGINE_VERSION} (CPU)`,
      leadS: LEAD_S, trailS: TRAIL_S, bitrateKbps: BITRATE_KBPS, shape: SHAPE,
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
