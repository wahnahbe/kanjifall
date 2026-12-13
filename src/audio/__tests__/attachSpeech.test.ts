import { describe, expect, it, vi } from 'vitest';
import type { AirborneWord, Card, GameEvent } from '../../engine/types';
import { attachSpeech } from '../attachSpeech';
import type { Speech } from '../speech';

const card = (id: string): Card => ({ id, kanji: '猫', kana: ['ねこ'], gloss: 'cat', pos: 'n', jlpt: 5, source: 'jlpt' });
const word = (id: string) => ({ card: card(id) }) as AirborneWord;
const fakePlayer = () => ({ speak: vi.fn(), warm: vi.fn() }) satisfies Pick<Speech, 'speak' | 'warm'>;

describe('attachSpeech (PRD R20)', () => {
  it('says a word when it is cleared and when it lands', () => {
    const player = fakePlayer();
    const listen = attachSpeech(player);
    listen({ type: 'wordKilled', word: word('a'), msToKill: 400, msOnWord: 400, points: 10, speedBonus: 0, combo: 2, relit: false });
    listen({ type: 'wordMissed', word: word('b'), lapse: true, light: 'lit' });
    listen({ type: 'wordMissed', word: word('c'), lapse: false, light: 'dark' });
    expect(player.speak.mock.calls.map(([c]) => c.id)).toEqual(['a', 'b', 'c']);
  });

  it('fetches a wave\'s words as the wave starts, and says none of them', () => {
    const player = fakePlayer();
    attachSpeech(player)({ type: 'waveStarting', wave: 2, cards: [card('a'), card('b')], newCards: [card('b')] });
    expect(player.warm.mock.calls.map(([c]) => c.id)).toEqual(['a', 'b']);
    expect(player.speak).not.toHaveBeenCalled();
  });

  it('says nothing for any other event: a word still falling is never spoken', () => {
    const player = fakePlayer();
    const listen = attachSpeech(player);
    const others: GameEvent[] = [
      { type: 'wrongSubmit', submittedKana: 'x' },
      { type: 'bufferChanged', kana: 'ね', romaji: 'ne', lockedIds: [1] },
      { type: 'resumed', wave: 1 },
      { type: 'waveCleared', wave: 1 },
      { type: 'gameOver', score: 1, wave: 1, ownedIds: [] },
    ];
    for (const event of others) listen(event);
    expect(player.speak).not.toHaveBeenCalled();
    expect(player.warm).not.toHaveBeenCalled();
  });
});
