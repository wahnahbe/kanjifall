import { describe, expect, it, vi } from 'vitest';
import type { GameEvent } from '../../engine/types';
import { attachSfx } from '../attachSfx';
import type { Sfx } from '../sfx';

function fakePlayer(): Sfx {
  return {
    kill: vi.fn(), miss: vi.fn(), wrongSubmit: vi.fn(), waveClear: vi.fn(),
    gameOver: vi.fn(), ceremonyChime: vi.fn(), tierFanfare: vi.fn(),
    lapse: vi.fn(), relit: vi.fn(), waveBeat: vi.fn(), heartBack: vi.fn(),
  } as unknown as Sfx;
}

const word = {} as never; // payloads the listener never reads

describe('attachSfx', () => {
  it('maps the five in-run events to their voices, combo included', () => {
    const player = fakePlayer();
    const listen = attachSfx(player);
    listen({ type: 'wordKilled', word, msToKill: 400, msOnWord: 400, points: 10, speedBonus: 0, combo: 7, relit: false } as GameEvent, { cleared: false });
    listen({ type: 'wordMissed', word, lapse: false, light: 'plain' } as GameEvent, { cleared: false });
    listen({ type: 'wrongSubmit', submittedKana: 'x' } as GameEvent, { cleared: false });
    listen({ type: 'waveCleared', wave: 1 } as GameEvent, { cleared: false });
    listen({ type: 'gameOver', score: 1, wave: 1, ownedIds: [] } as GameEvent, { cleared: false });
    expect(player.kill).toHaveBeenCalledWith(7);
    expect(player.miss).toHaveBeenCalledTimes(1);
    expect(player.wrongSubmit).toHaveBeenCalledTimes(1);
    expect(player.waveClear).toHaveBeenCalledTimes(1);
    expect(player.gameOver).toHaveBeenCalledTimes(1);
  });

  it('routes a lapse and a second drop to lapse(), a lesson to miss()', () => {
    const player = fakePlayer();
    const listen = attachSfx(player);
    listen({ type: 'wordMissed', word, lapse: true, light: 'lit' } as GameEvent, { cleared: false });
    listen({ type: 'wordMissed', word, lapse: false, light: 'dark' } as GameEvent, { cleared: false });
    listen({ type: 'wordMissed', word, lapse: false, light: 'plain' } as GameEvent, { cleared: false });
    expect(player.lapse).toHaveBeenCalledTimes(2);
    expect(player.miss).toHaveBeenCalledTimes(1);
  });

  it('a cross-cut is not a voice of its own: the fifth step goes to kill(combo), which hears it', () => {
    const player = fakePlayer();
    const listen = attachSfx(player);
    listen({ type: 'wordKilled', word, msToKill: 1, msOnWord: 1, points: 1, speedBonus: 0, combo: 5, relit: false } as GameEvent, { cleared: false });
    listen({ type: 'wordKilled', word, msToKill: 1, msOnWord: 1, points: 1, speedBonus: 0, combo: 10, relit: true } as GameEvent, { cleared: false });
    expect(player.kill).toHaveBeenCalledWith(5);
    expect(player.relit).toHaveBeenCalledWith(10);
  });

  it('routes a relit kill to relit(combo), a plain kill to kill(combo)', () => {
    const player = fakePlayer();
    const listen = attachSfx(player);
    listen({ type: 'wordKilled', word, msToKill: 1, msOnWord: 1, points: 1, speedBonus: 0, combo: 3, relit: true } as GameEvent, { cleared: false });
    listen({ type: 'wordKilled', word, msToKill: 1, msOnWord: 1, points: 1, speedBonus: 0, combo: 4, relit: false } as GameEvent, { cleared: false });
    expect(player.relit).toHaveBeenCalledWith(3);
    expect(player.kill).toHaveBeenCalledWith(4);
  });

  it('a cleared run is silent at gameOver: the wave-clear chime that just played is its sound', () => {
    const player = fakePlayer();
    const listen = attachSfx(player);
    listen({ type: 'gameOver', score: 1, wave: 5, ownedIds: [] } as GameEvent, { cleared: true });
    expect(player.gameOver).not.toHaveBeenCalled();
    listen({ type: 'gameOver', score: 1, wave: 1, ownedIds: [] } as GameEvent, { cleared: false });
    expect(player.gameOver).toHaveBeenCalledTimes(1);
  });

  it('routes a restored heart to heartBack(), beside the wave-clear voice it follows', () => {
    const player = fakePlayer();
    const listen = attachSfx(player);
    listen({ type: 'waveCleared', wave: 2 } as GameEvent, { cleared: false });
    listen({ type: 'heartRestored', wave: 2, lives: 3 } as GameEvent, { cleared: false });
    expect(player.waveClear).toHaveBeenCalledTimes(1);
    expect(player.heartBack).toHaveBeenCalledTimes(1);
    for (const [name, voice] of Object.entries(player)) {
      if (name !== 'waveClear' && name !== 'heartBack') expect(voice).not.toHaveBeenCalled();
    }
  });

  it('nothing but a restored heart plays heartBack()', () => {
    const player = fakePlayer();
    const listen = attachSfx(player);
    const others: GameEvent[] = [
      { type: 'wordKilled', word, msToKill: 1, msOnWord: 1, points: 1, speedBonus: 0, combo: 3, relit: false } as GameEvent,
      { type: 'wordKilled', word, msToKill: 1, msOnWord: 1, points: 1, speedBonus: 0, combo: 5, relit: true } as GameEvent,
      { type: 'wordMissed', word, lapse: false, light: 'plain' } as GameEvent,
      { type: 'wordMissed', word, lapse: true, light: 'lit' } as GameEvent,
      { type: 'wrongSubmit', submittedKana: 'x' } as GameEvent,
      { type: 'waveCleared', wave: 1 } as GameEvent,
      { type: 'waveStarting', wave: 2, cards: [], newCards: [] } as GameEvent,
      { type: 'bufferChanged', kana: '', romaji: '', lockedIds: [] } as GameEvent,
      { type: 'resumed', wave: 1 } as GameEvent,
      { type: 'gameOver', score: 1, wave: 1, ownedIds: [] } as GameEvent,
    ];
    for (const event of others) listen(event, { cleared: false });
    listen({ type: 'gameOver', score: 1, wave: 5, ownedIds: [] } as GameEvent, { cleared: true });
    expect(player.heartBack).not.toHaveBeenCalled();
  });

  it('ignores every other event and never touches the React-owned voices', () => {
    const player = fakePlayer();
    const listen = attachSfx(player);
    listen({ type: 'bufferChanged', kana: '', romaji: '', lockedIds: [] } as GameEvent, { cleared: false });
    listen({ type: 'waveStarting', wave: 1, cards: [], newCards: [] } as GameEvent, { cleared: false });
    listen({ type: 'resumed', wave: 1 } as GameEvent, { cleared: false });
    expect(player.kill).not.toHaveBeenCalled();
    expect(player.ceremonyChime).not.toHaveBeenCalled();
    expect(player.tierFanfare).not.toHaveBeenCalled();
    // The wave beat's voice is WaveStart's: waveStarting fires before any ceremony, the beat after it.
    expect(player.waveBeat).not.toHaveBeenCalled();
  });
});
