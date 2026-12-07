/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { VOICE_DIR, voiceUrl } from '../../audio/speech';
import { levelFileSchema } from '../schema';

/** The rendered voice clips (PRD R20, ink-voice spec §3): what
 *  `npm run build:voice` wrote is what the cards need, and no more. */

const LEVELS = [5, 4, 3, 2] as const;
/** The spec's budget for the clips, in bytes. */
const VOICE_BUDGET = 13_000_000;

interface Entry { text: string; from: 'kanji' | 'kana'; phrases: number; accent: string; ms: number; bytes: number }
interface Manifest { clips: number; bytes: number; cards: Record<string, Entry> }

const cards = LEVELS.flatMap((level) => levelFileSchema.parse(JSON.parse(readFileSync(`public/data/jlpt-n${level}.json`, 'utf8'))).cards);
const files = readdirSync(`public${VOICE_DIR}`);
const manifest = JSON.parse(readFileSync('scripts/voice/manifest.json', 'utf8')) as Manifest;

describe('rendered voice clips', () => {
  it('every JLPT card has its clip, where the game asks for it', () => {
    const have = new Set(files);
    const missing = cards.filter((card) => !have.has(voiceUrl(card)!.slice(VOICE_DIR.length + 1)));
    expect(missing.map((card) => card.id)).toEqual([]);
  });

  it('there is no clip without a card', () => {
    const wanted = new Set(cards.map((card) => `${card.id}.opus`));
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
    expect(total).toBe(manifest.bytes);
    expect(manifest.clips).toBe(cards.length);
    expect(Object.keys(manifest.cards).length).toBe(cards.length);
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
});
