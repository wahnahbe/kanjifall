/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { VOICE_DIR, voiceUrl } from '../../audio/speech';
import { levelFileSchema } from '../schema';
import { ALL_KANA_CARDS, KANA_CARDS, kanaClipName, kanaSound, kanaSounds } from '../../shared/kana';

/** The rendered voice clips (PRD R20, ink-voice spec §3): what
 *  `npm run build:voice` wrote is what the cards need, and no more. Since
 *  kana phase 0 (design §4) that includes one clip per kana sound, recorded
 *  in the manifest's `kana` section. */

const LEVELS = [5, 4, 3, 2] as const;
/** The spec's budget for the clips, in bytes. */
const VOICE_BUDGET = 13_000_000;

interface Entry { text: string; from: 'kanji' | 'kana'; phrases: number; accent: string; ms: number; bytes: number }
interface Manifest { clips: number; bytes: number; cards: Record<string, Entry>; kana: Record<string, Entry> }

const cards = LEVELS.flatMap((level) => levelFileSchema.parse(JSON.parse(readFileSync(`public/data/jlpt-n${level}.json`, 'utf8'))).cards);
const files = readdirSync(`public${VOICE_DIR}`);
const manifest = JSON.parse(readFileSync('scripts/voice/manifest.json', 'utf8')) as Manifest;
const kanaClips = kanaSounds().map(kanaClipName);

describe('rendered voice clips', () => {
  it('every JLPT card has its clip, where the game asks for it', () => {
    const have = new Set(files);
    const missing = cards.filter((card) => !have.has(voiceUrl(card)!.slice(VOICE_DIR.length + 1)));
    expect(missing.map((card) => card.id)).toEqual([]);
  });

  it('every kana card has the clip of its sound, where the game asks for it', () => {
    const have = new Set(files);
    const missing = ALL_KANA_CARDS.filter((card) => !have.has(voiceUrl(card)!.slice(VOICE_DIR.length + 1)));
    expect(missing.map((card) => card.id)).toEqual([]);
  });

  it('there is no clip without a card or a kana sound', () => {
    const wanted = new Set([...cards.map((card) => `${card.id}.opus`), ...kanaClips.map((name) => `${name}.opus`)]);
    expect(files.filter((file) => !wanted.has(file))).toEqual([]);
  });

  it('every clip is an Ogg Opus file of the size the manifest records', () => {
    let total = 0;
    for (const card of cards) {
      const bytes = readFileSync(`public${VOICE_DIR}/${card.id}.opus`);
      expect(bytes.subarray(0, 4).toString('latin1'), card.id).toBe('OggS');
      expect(bytes.subarray(28, 36).toString('latin1'), card.id).toBe('OpusHead');
      expect(bytes.length, card.id).toBe(manifest.cards[card.id]?.bytes);
      total += bytes.length;
    }
    for (const name of kanaClips) {
      const bytes = readFileSync(`public${VOICE_DIR}/${name}.opus`);
      expect(bytes.subarray(0, 4).toString('latin1'), name).toBe('OggS');
      expect(bytes.subarray(28, 36).toString('latin1'), name).toBe('OpusHead');
      expect(bytes.length, name).toBe(manifest.kana[name]?.bytes);
      total += bytes.length;
    }
    expect(total).toBe(manifest.bytes);
    expect(manifest.clips).toBe(cards.length + kanaClips.length);
    expect(Object.keys(manifest.cards).length).toBe(cards.length);
    expect(Object.keys(manifest.kana).sort()).toEqual([...kanaClips].sort());
  });

  it('stays inside its budget', () => {
    expect(manifest.bytes).toBeLessThanOrEqual(VOICE_BUDGET);
  });

  it('each clip was made from the card as it is now: its kanji, or its first reading', () => {
    for (const card of cards) {
      const entry = manifest.cards[card.id];
      expect(entry.text, card.id).toBe(entry.from === 'kanji' ? card.kanji : card.kana[0]);
      expect(entry.ms, card.id).toBeGreaterThan(100);
      expect(entry.ms, card.id).toBeLessThan(2000);
    }
  });

  it('each kana clip was made from the katakana of its sound', () => {
    for (const sound of kanaSounds()) {
      const entry = manifest.kana[kanaClipName(sound)];
      const katakana = KANA_CARDS.katakana.find((card) => kanaSound(card) === sound)!.kana[0];
      expect(entry.text, sound).toBe(katakana);
      expect(entry.from, sound).toBe('kana');
      expect(entry.ms, sound).toBeGreaterThan(100);
      expect(entry.ms, sound).toBeLessThan(1000);
    }
  });
});
