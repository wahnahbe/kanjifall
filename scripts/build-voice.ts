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
 *
 * The same build makes one clip per kana sound, public/voice/kana-<sound>.opus,
 * shared by hiragana and katakana and by kana that sound alike (kana phase 0
 * design §4). Each is asked for as its katakana. The kana alone:
 *      npm run build:voice -- --kana
 *      npm run build:voice -- --only kana-a,kana-n --out /tmp/kana-sample
 * Fails hard (exit 1) if any card cannot be read the way the card reads it.
 *
 * The same, for the words of the player's imported lists that no clip says
 * yet (`lists` below). Those clips are the player's: they go beside the
 * database, in data/voice, and never into public/voice or a commit.
 *      npm run build:voice -- --lists            make what is missing
 *      npm run build:voice -- --list 3           the same, for one list
 *      npm run build:voice -- --lists --dry-run  say what would be made
 *      npm run build:voice -- --lists --prune    and delete clips no list needs
 *      ... --db <file> --out <folder>            another database, another folder
 *
 * The clips may be used with the credit "VOICEVOX:玄野武宏" (README, "Data
 * licenses"). Anyone given them is held to the same credit.
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { jlptClipIndex, listedCustomWords, userClips, userVoiceDir } from '../server/userVoice.ts';
import { levelFileSchema } from '../src/data/schema.ts';
import { KANA_CARDS, kanaClipName, kanaSound, kanaSounds } from '../src/shared/kana.ts';
import { accentOf, decodeWav, encodeWav, saidAs, shapeClip, spokenSpan, type AudioQuery, type ClipShape } from '../src/data/voiceClip.ts';
import type { Card } from '../src/engine/types.ts';
import { planListVoice, type SpokenWord } from '../src/shared/listVoice.ts';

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

async function render(card: SpokenWord, style: number, outDir: string, scratch: string): Promise<Rendered> {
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

/** Renders every card into `outDir`. A card that fails is reported and the
 *  rest go on. */
async function renderAll(
  cards: readonly SpokenWord[], style: number, outDir: string,
): Promise<{ rendered: Map<string, Rendered>; failures: string[] }> {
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
  return { rendered, failures };
}

/** How every clip of a build is made. Two builds that differ here do not
 *  make the same clip from the same word. */
function settings(): Record<string, unknown> {
  return {
    voice: `${SPEAKER} (${STYLE})`, credit: CREDIT, engine: `VOICEVOX Engine ${ENGINE_VERSION} (CPU)`,
    leadS: LEAD_S, trailS: TRAIL_S, bitrateKbps: BITRATE_KBPS, shape: SHAPE,
  };
}

/** The manifest's word section `cards`, and `kana` beside it when there
 *  are kana clips; `clips` and `bytes` count both. */
function writeManifest(file: string, entries: [string, Rendered][], kana: [string, Rendered][] = []): void {
  const bytes = [...entries, ...kana].reduce((sum, [, r]) => sum + r.bytes, 0);
  // One card to a line, so a change to one word is one line of a diff.
  const head = JSON.stringify({ ...settings(), clips: entries.length + kana.length, bytes }, null, 1).slice(0, -2);
  const section = (name: string, rows: [string, Rendered][]) =>
    ` ${JSON.stringify(name)}: {\n${rows.map(([id, r]) => `  ${JSON.stringify(id)}: ${JSON.stringify(r)}`).join(',\n')}\n }`;
  const sections = [section('cards', entries), ...(kana.length > 0 ? [section('kana', kana)] : [])];
  writeFileSync(file, `${head},\n${sections.join(',\n')}\n}\n`);
}

/** One spoken word per kana sound, named by its clip and asked for as its
 *  katakana: the first katakana card with that sound (オ before ヲ, ジ
 *  before ヂ). */
function kanaWords(): SpokenWord[] {
  return kanaSounds().map((sound) => {
    const card = KANA_CARDS.katakana.find((c) => kanaSound(c) === sound);
    if (card === undefined) throw new Error(`no katakana says ${sound}`);
    return { id: kanaClipName(sound), kanji: null, kana: card.kana };
  });
}

/** A section of the committed manifest, to keep when a build makes only the
 *  other one. */
function keptSection(name: 'cards' | 'kana'): [string, Rendered][] {
  if (!existsSync(MANIFEST)) return [];
  const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')) as Record<string, unknown>;
  return Object.entries((manifest[name] ?? {}) as Record<string, Rendered>);
}

/**
 * The player's own words. An imported line the bundled data knows is a JLPT
 * card and has its clip already; a custom card that is a JLPT word written
 * another way borrows that word's clip (src/shared/listVoice.ts). The rest
 * are rendered here exactly as the JLPT clips are, into the player's folder,
 * with a manifest of their own beside them.
 *
 * The database is opened read-only and only read. The engine is asked for
 * nothing unless a clip is missing. A word the engine cannot say the way
 * its card reads it is reported and stays silent; the others are kept.
 */
async function lists(): Promise<void> {
  const dbPath = argument('--db') ?? process.env.KOTOBA_DB ?? 'data/kotoba.db';
  const outDir = argument('--out') ?? userVoiceDir(dbPath);
  const one = argument('--list');
  if (one !== undefined && !/^\d+$/.test(one)) throw new Error('--list takes the number of a list; --lists is every list');
  if (!existsSync(dbPath)) throw new Error(`no database at ${dbPath}. Start the game once, or name the file with --db.`);

  const sqlite = new Database(dbPath, { readonly: true, fileMustExist: true });
  let listed: ReturnType<typeof listedCustomWords>;
  let index: ReturnType<typeof jlptClipIndex>;
  let names: Map<number, string>;
  try {
    listed = listedCustomWords(sqlite);
    index = jlptClipIndex(sqlite);
    names = new Map((sqlite.prepare('SELECT id, name FROM lists').all() as { id: number; name: string }[]).map((l) => [l.id, l.name]));
  } finally {
    sqlite.close();
  }
  if (one !== undefined && !names.has(Number(one))) {
    throw new Error(`no list ${one}. The lists are: ${[...names].map(([id, name]) => `${id} (${name})`).join(', ') || 'none'}`);
  }

  const manifestFile = join(outDir, 'manifest.json');
  let old: { cards?: Record<string, Rendered> } & Record<string, unknown> = {};
  try {
    old = JSON.parse(readFileSync(manifestFile, 'utf8')) as typeof old;
  } catch {
    // No manifest, or one that cannot be read: nothing is known of the clips.
  }
  const { cards: oldCards = {}, clips: _clips, bytes: _bytes, ...madeWith } = old;
  const clips = userClips(outDir);
  // Clips made with another voice, engine or shaping are made again, so the
  // player's words sound like the game's.
  const remake = clips.size > 0 && JSON.stringify(madeWith) !== JSON.stringify(settings());
  const plan = planListVoice(listed, index, clips, remake);
  const wanted = one === undefined
    ? plan.missing
    : plan.missing.filter((word) => listed.some((l) => l.id === word.id && l.listId === Number(one)));

  console.log(`${names.size} list(s) in ${dbPath}; clips in ${outDir}`);
  console.log(`  ${plan.borrowed.length} custom word(s) are said by the clip of a JLPT card`);
  console.log(`  ${plan.have.length} have a clip of their own`);
  console.log(`  ${plan.missing.length} have none${remake ? ' (the clips there were made with other settings and are made again)' : ''}${one === undefined ? '' : `, ${wanted.length} of them in list ${one}`}`);

  const dry = process.argv.includes('--dry-run');
  if (dry) for (const word of wanted) console.log(`    ${word.id}  ${word.kanji ?? word.kana[0]} (${word.kana[0]})`);

  const made = new Map<string, Rendered>();
  if (wanted.length > 0 && !dry) {
    const style = await findStyle();
    if (KEEP_DIR !== undefined) mkdirSync(KEEP_DIR, { recursive: true });
    mkdirSync(outDir, { recursive: true });
    const { rendered, failures } = await renderAll(wanted, style, outDir);
    for (const [id, r] of rendered) made.set(id, r);
    console.log(`made ${rendered.size} clip(s)`);
    if (failures.length > 0) {
      console.error(`${failures.length} word(s) could not be said the way their card reads them, and stay silent:\n  ${failures.join('\n  ')}`);
    }
  }

  const prune = process.argv.includes('--prune');
  if (plan.orphans.length > 0) {
    if (prune && !dry) {
      for (const id of plan.orphans) rmSync(join(outDir, `${id}.opus`), { force: true });
      console.log(`deleted ${plan.orphans.length} clip(s) no list needs`);
    } else {
      console.log(`${plan.orphans.length} clip(s) are for words no list has any more${prune ? '' : ' (--prune deletes them)'}`);
    }
  }

  if (dry || (made.size === 0 && !(prune && plan.orphans.length > 0))) return;
  const entries = [...userClips(outDir)].sort().flatMap((id): [string, Rendered][] => {
    const entry = made.get(id) ?? (remake ? undefined : oldCards[id]);
    return entry === undefined ? [] : [[id, entry]];
  });
  writeManifest(manifestFile, entries);
  console.log(`wrote ${manifestFile}`);
  console.log(`These clips are in the VOICEVOX voice ${SPEAKER}: wherever they are used or passed on, the credit "${CREDIT}" goes with them.`);
}

async function main(): Promise<void> {
  if (process.argv.includes('--lists') || process.argv.includes('--list')) return lists();
  const style = await findStyle();
  if (KEEP_DIR !== undefined) mkdirSync(KEEP_DIR, { recursive: true });
  const all: Card[] = LEVELS.flatMap((level) => levelFileSchema.parse(JSON.parse(readFileSync(join(DATA_DIR, `jlpt-n${level}.json`), 'utf8'))).cards);
  const strange = all.filter((card) => !/^[A-Za-z0-9-]+$/.test(card.id));
  if (strange.length > 0) throw new Error(`card ids that cannot be file names: ${strange.slice(0, 5).map((c) => c.id).join(', ')}`);
  if (new Set(all.map((c) => c.id)).size !== all.length) throw new Error('card ids are not unique across levels');

  const kana = kanaWords();
  const kanaOnly = process.argv.includes('--kana');
  const only = argument('--only')?.split(',');
  const outDir = argument('--out') ?? OUT_DIR;
  const whole = only === undefined && outDir === OUT_DIR;
  const everything: SpokenWord[] = [...all, ...kana];
  const cards: SpokenWord[] = only === undefined ? (kanaOnly ? kana : everything) : only.map((id) => {
    const card = everything.find((c) => c.id === id);
    if (card === undefined) throw new Error(`no card or kana clip ${id}`);
    return card;
  });
  mkdirSync(outDir, { recursive: true });

  const { rendered, failures } = await renderAll(cards, style, outDir);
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
    // A clip whose card or kana sound is gone goes too. A kana-only build
    // leaves the word clips alone, and a word build keeps every kana clip:
    // without that, building the words would delete the kana.
    const knownWords = new Set(all.map((c) => `${c.id}.opus`));
    const knownKana = new Set(kana.map((k) => `${k.id}.opus`));
    for (const file of readdirSync(OUT_DIR)) {
      if (!file.endsWith('.opus')) continue;
      const gone = file.startsWith('kana-') ? !knownKana.has(file) : !kanaOnly && !knownWords.has(file);
      if (gone) rmSync(join(OUT_DIR, file));
    }
    const isKana = ([id]: [string, Rendered]) => id.startsWith('kana-');
    mkdirSync('scripts/voice', { recursive: true });
    writeManifest(MANIFEST, kanaOnly ? keptSection('cards') : entries.filter((e) => !isKana(e)), entries.filter(isKana));
    console.log(`wrote ${MANIFEST}`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
