import { describe, expect, it } from 'vitest';
import { voiceUrl } from '../audio/speech';
import { settingsSchema } from '../data/settings';
import type { AirborneWord, Card, GameEvent } from '../engine/types';
import { listeningBlock, voicedCards } from '../listeningMode';
import { owedInMode, restoreRevengePool, updateRevengePool } from '../revengePool';

const heard = { sound: true, volume: 0.6, voice: true };

describe('listeningBlock: can a listening run be heard?', () => {
  it('is null when sound and the voice are on and the volume is up', () => {
    expect(listeningBlock(heard)).toBeNull();
  });

  it.each([
    ['sound off', { ...heard, sound: false }, /Sound is off/],
    ['the voice off', { ...heard, voice: false }, /Speak words is off/],
    ['the volume at zero', { ...heard, volume: 0 }, /volume is at zero/],
    ['everything off', { sound: false, voice: false, volume: 0 }, /Sound is off/],
  ])('with %s it says why, where to change it, and what would fix it', (_name, settings, why) => {
    const block = listeningBlock(settings);
    expect(block?.reason).toMatch(why);
    expect(block?.reason).toMatch(/Settings/);
    // Applying the fix leaves nothing in the way, and is a valid settings change.
    const fixed = { ...settings, ...block?.fix };
    expect(listeningBlock(fixed)).toBeNull();
    expect(settingsSchema.partial().safeParse(block?.fix).success).toBe(true);
  });

  it('the fix does not touch a volume the player has set', () => {
    expect(listeningBlock({ sound: false, voice: true, volume: 0.25 })?.fix).toEqual({ sound: true, voice: true });
  });
});

describe('voicedCards', () => {
  const card = (id: string, source: Card['source']): Card => ({
    id, kanji: '字', kana: ['じ'], gloss: 'x', pos: 'n', jlpt: source === 'jlpt' ? 5 : null, source,
  });

  it('keeps exactly the cards speech has a clip for, in their order', () => {
    const cards = [card('a', 'jlpt'), card('custom-1', 'custom'), card('b', 'jlpt')];
    // Asked of speech, not restated: when more cards are given a voice, this
    // follows without a change here.
    expect(voicedCards(cards)).toEqual(cards.filter((c) => voiceUrl(c) !== null));
    expect(voicedCards(cards).map((c) => c.id)).toContain('a');
    expect(voicedCards([])).toEqual([]);
  });
});

describe('the revenge pool keeps listening\'s debts apart', () => {
  const neko: Card = { id: 'neko', kanji: '猫', kana: ['ねこ'], gloss: 'cat', pos: 'noun', jlpt: 5, source: 'jlpt' };
  const word = { card: neko } as AirborneWord;
  const miss: GameEvent = { type: 'wordMissed', word, lapse: false, light: 'plain' };
  const kill: GameEvent = { type: 'wordKilled', word, msToKill: 1, msOnWord: 1, points: 1, speedBonus: 0, combo: 1, relit: false };

  it('a word dropped by ear is owed in listening, and only a listening kill settles it', () => {
    let pool = updateRevengePool([], miss, 'listening');
    expect(owedInMode(pool, 'listening').map((e) => e.card.id)).toEqual(['neko']);
    expect(owedInMode(pool, 'reading')).toEqual([]);
    pool = updateRevengePool(pool, kill, 'reading');
    pool = updateRevengePool(pool, kill, 'recall');
    expect(owedInMode(pool, 'listening')).toHaveLength(1);
    pool = updateRevengePool(pool, kill, 'listening');
    expect(pool).toEqual([]);
  });

  it('is restored from the server\'s listening list as listening entries', () => {
    const pool = restoreRevengePool([], [{ cardId: 'neko', drops: 2, forgot: false }], [neko], new Set(), 'listening');
    expect(pool).toEqual([{ card: neko, mode: 'listening', drops: 2, forgot: false }]);
  });
});
