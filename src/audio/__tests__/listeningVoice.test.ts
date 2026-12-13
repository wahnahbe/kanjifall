import { describe, expect, it, vi } from 'vitest';
import type { AirborneWord, Card, GameEvent } from '../../engine/types';
import {
  createListeningVoice, LISTEN_GAP_MS, LISTEN_RESAY_Y, LISTEN_STUCK_MS,
} from '../listeningVoice';
import { SPEECH_WAIT_MS } from '../speech';

const card = (id: string): Card => ({ id, kanji: '猫', kana: ['ねこ'], gloss: 'cat', pos: 'n', jlpt: 5, source: 'jlpt' });
const word = (instanceId: number, y = 0): AirborneWord => ({ instanceId, y, card: card(`c${instanceId}`) }) as AirborneWord;
const spawned = (w: AirborneWord): GameEvent => ({ type: 'wordSpawned', word: w });
const killed = (w: AirborneWord): GameEvent => ({ type: 'wordKilled', word: w, msToKill: 1, msOnWord: 1, points: 1, speedBonus: 0, combo: 1, relit: false });
const missed = (w: AirborneWord): GameEvent => ({ type: 'wordMissed', word: w, lapse: false, light: 'plain' });

/** A player that says nothing and remembers what it was asked. `finish()`
 *  ends the word being said, as the clip's end would. */
function setup() {
  let clock = 1000;
  const done: (() => void)[] = [];
  const player = {
    warm: vi.fn(),
    forget: vi.fn(),
    speak: vi.fn((_card: Card, _lateMs?: number, onDone?: () => void) => {
      if (onDone) done.push(onDone);
    }),
  };
  const voice = createListeningVoice(player, () => clock);
  return {
    voice, player,
    said: () => player.speak.mock.calls.map(([c]) => c.id),
    finish: () => done.shift()?.(),
    wait: (ms: number) => { clock += ms; },
  };
}

describe('the listening voice', () => {
  it('says a word when it appears, and waits for it as long as the ceremony would', () => {
    const { voice, player, said } = setup();
    voice.onEvent(spawned(word(1)));
    expect(said()).toEqual(['c1']);
    expect(player.speak.mock.calls[0][1]).toBe(SPEECH_WAIT_MS);
    expect(voice.speakingId()).toBe(1);
  });

  it('fetches a wave\'s words as the wave starts, and says none of them', () => {
    const { voice, player } = setup();
    voice.onEvent({ type: 'waveStarting', wave: 1, cards: [card('a'), card('b')], newCards: [] });
    expect(player.warm.mock.calls.map(([c]) => c.id)).toEqual(['a', 'b']);
    expect(player.speak).not.toHaveBeenCalled();
  });

  it('never talks over a word: the next waits for the end, and a breath more', () => {
    const { voice, said, finish, wait } = setup();
    const a = word(1);
    const b = word(2);
    voice.onEvent(spawned(a));
    voice.onEvent(spawned(b));
    voice.update([a, b]);
    expect(said()).toEqual(['c1']);
    finish();
    expect(voice.speakingId()).toBeNull();
    voice.update([a, b]);
    expect(said()).toEqual(['c1']); // the breath
    wait(LISTEN_GAP_MS);
    voice.update([a, b]);
    expect(said()).toEqual(['c1', 'c2']);
    expect(voice.speakingId()).toBe(2);
  });

  it('does not say a word again when it is cleared or when it lands', () => {
    const { voice, said, finish, wait } = setup();
    const a = word(1);
    const b = word(2, 1);
    voice.onEvent(spawned(a));
    finish();
    wait(LISTEN_GAP_MS);
    voice.onEvent(killed(a));
    voice.onEvent(missed(b));
    voice.update([]);
    expect(said()).toEqual(['c1']);
  });

  it('a word that left the field before its turn is never said', () => {
    const { voice, said, finish, wait } = setup();
    const a = word(1);
    const b = word(2);
    const c = word(3);
    for (const w of [a, b, c]) voice.onEvent(spawned(w));
    voice.onEvent(killed(b));
    finish();
    wait(LISTEN_GAP_MS);
    voice.update([a, c]);
    expect(said()).toEqual(['c1', 'c3']);
  });

  it('gives up a clip still on its way when its word leaves the field', () => {
    const { voice, player } = setup();
    const a = word(1);
    voice.onEvent(spawned(a));
    expect(player.forget).not.toHaveBeenCalled();
    voice.onEvent(killed(a));
    expect(player.forget).toHaveBeenCalledTimes(1);
  });

  it('the replay key says the lowest word again, ahead of the queue', () => {
    const { voice, said, finish, wait } = setup();
    const high = word(1, 0.2);
    const low = word(2, 0.5);
    const newest = word(3, 0);
    voice.onEvent(spawned(low));
    finish();
    wait(LISTEN_GAP_MS);
    voice.onEvent(spawned(high));
    voice.onEvent(spawned(newest)); // waits behind `high`
    voice.replay([high, low, newest]);
    expect(said()).toEqual(['c2', 'c1']); // `high` is allowed to finish
    finish();
    wait(LISTEN_GAP_MS);
    voice.update([high, low, newest]);
    expect(said()).toEqual(['c2', 'c1', 'c2']);
    finish();
    wait(LISTEN_GAP_MS);
    voice.update([high, low, newest]);
    expect(said()).toEqual(['c2', 'c1', 'c2', 'c3']);
  });

  it('the replay key does nothing with no word in the air, or for the word being said', () => {
    const { voice, said, finish, wait } = setup();
    voice.replay([]);
    expect(said()).toEqual([]);
    const a = word(1, 0.3);
    voice.onEvent(spawned(a));
    voice.replay([a]);
    voice.replay([a]);
    finish();
    wait(LISTEN_GAP_MS);
    voice.update([a]);
    expect(said()).toEqual(['c1']); // pressed while it was being said: not queued behind itself
    voice.replay([a]);
    expect(said()).toEqual(['c1', 'c1']);
  });

  it('says a word once more, unasked, as it nears the floor', () => {
    const { voice, said, finish, wait } = setup();
    const a = word(1);
    voice.onEvent(spawned(a));
    finish();
    wait(LISTEN_GAP_MS);
    a.y = LISTEN_RESAY_Y - 0.01;
    voice.update([a]);
    expect(said()).toEqual(['c1']);
    a.y = LISTEN_RESAY_Y;
    voice.update([a]);
    expect(said()).toEqual(['c1', 'c1']);
    finish();
    wait(LISTEN_GAP_MS);
    a.y = 0.9;
    voice.update([a]);
    expect(said()).toEqual(['c1', 'c1']); // once
  });

  it('the word nearing the floor goes ahead of one that has only just appeared', () => {
    const { voice, said, finish, wait } = setup();
    const low = word(1);
    const mid = word(2);
    const fresh = word(3);
    voice.onEvent(spawned(low));
    finish();
    wait(LISTEN_GAP_MS);
    voice.onEvent(spawned(mid)); // being said
    voice.onEvent(spawned(fresh)); // queued
    low.y = LISTEN_RESAY_Y;
    voice.update([low, mid, fresh]);
    finish();
    wait(LISTEN_GAP_MS);
    voice.update([low, mid, fresh]);
    expect(said()).toEqual(['c1', 'c2', 'c1']);
  });

  it('holds its tongue while the run is paused', () => {
    const { voice, said, finish, wait } = setup();
    const a = word(1);
    const b = word(2);
    voice.onEvent(spawned(a));
    voice.onEvent(spawned(b));
    voice.onEvent({ type: 'paused' });
    finish();
    wait(5000);
    voice.update([a, b]);
    expect(said()).toEqual(['c1']);
    voice.onEvent({ type: 'unpaused' });
    voice.update([a, b]);
    expect(said()).toEqual(['c1', 'c2']);
  });

  it('says nothing more once the run is over', () => {
    const { voice, player, said, finish, wait } = setup();
    const a = word(1);
    const b = word(2);
    voice.onEvent(spawned(a));
    voice.onEvent(spawned(b));
    voice.onEvent({ type: 'gameOver', score: 0, wave: 1, ownedIds: [] });
    expect(player.forget).toHaveBeenCalled();
    finish();
    wait(LISTEN_GAP_MS);
    voice.update([]);
    expect(said()).toEqual(['c1']);
  });

  it('a word whose end is never reported does not silence the rest', () => {
    const { voice, said, wait } = setup();
    const a = word(1);
    const b = word(2);
    voice.onEvent(spawned(a));
    voice.onEvent(spawned(b));
    wait(LISTEN_STUCK_MS);
    voice.update([a, b]);
    expect(said()).toEqual(['c1']);
    wait(1);
    voice.update([a, b]);
    expect(said()).toEqual(['c1', 'c2']);
  });

  it('a muted player, which ends every word at once, is asked for each word in turn and no more', () => {
    let clock = 0;
    const speak = vi.fn((_card: Card, _lateMs?: number, onDone?: () => void) => onDone?.());
    const voice = createListeningVoice({ speak, warm: vi.fn(), forget: vi.fn() }, () => clock);
    const a = word(1);
    const b = word(2);
    voice.onEvent(spawned(a));
    voice.onEvent(spawned(b));
    clock += LISTEN_GAP_MS;
    voice.update([a, b]);
    expect(speak.mock.calls.map(([c]) => c.id)).toEqual(['c1', 'c2']);
    expect(voice.speakingId()).toBeNull();
  });
});
