import { describe, expect, it } from 'vitest';
import { updateSlowestClears, type SlowClearLog } from '../../slowestClears';
import { GameEngine } from '../GameEngine';
import { STEP_MS } from '../constants';
import { timeOnWord } from '../timeOnWord';
import type { Card, GameEvent } from '../types';

const cards: Card[] = [
  { id: 'neko', kanji: '猫', kana: ['ねこ'], gloss: 'cat', pos: 'noun', jlpt: 5, source: 'jlpt' },
  { id: 'inu', kanji: '犬', kana: ['いぬ'], gloss: 'dog', pos: 'noun', jlpt: 5, source: 'jlpt' },
  { id: 'hon', kanji: '本', kana: ['ほん'], gloss: 'book', pos: 'noun', jlpt: 5, source: 'jlpt' },
  { id: 'kami', kanji: '紙', kana: ['かみ'], gloss: 'paper', pos: 'noun', jlpt: 5, source: 'jlpt' },
];
const romaji: Record<string, string> = { neko: 'neko', inu: 'inu', hon: 'honn', kami: 'kami' };

/** Two words a wave, a second apart, falling slowly enough to wait on. */
const config = {
  baseWaveSize: 2, waveSizeGrowth: 0, maxWaveSize: 2, maxAirborne: 6,
  baseFallSpeed: 0.1, baseSpawnIntervalMs: 1000, minSpawnIntervalMs: 100, interWaveDelayMs: 500,
};

/** Each event with the engine clock read as it is emitted, as App reads it. */
function makeEngine(fallSpeed = config.baseFallSpeed) {
  const engine = new GameEngine({ cards, mode: 'reading', seed: 1, config: { ...config, baseFallSpeed: fallSpeed } });
  const timed: [GameEvent, number][] = [];
  engine.subscribe((e) => timed.push([e, engine.getSnapshot().timeMs]));
  engine.start();
  let now = 0;
  const advance = (ms: number) => {
    const end = now + ms;
    while (now < end) {
      now = Math.min(now + 16, end);
      engine.tick(now);
    }
  };
  const type = (text: string) => {
    for (const ch of text) engine.handleKey(ch);
    engine.handleKey('Enter');
  };
  /** Clear the lowest word on the field. */
  const clearLowest = () => {
    const lowest = [...engine.getWords()].sort((a, b) => b.y - a.y)[0];
    type(romaji[lowest.card.id]);
  };
  const kills = () => timed.flatMap(([e]) => (e.type === 'wordKilled' ? [e] : []));
  return { engine, timed, advance, type, clearLowest, kills };
}

describe('timeOnWord', () => {
  it('runs from the spawn when the player was free before it', () => {
    expect(timeOnWord(1000, 1900, 0)).toBe(900);
    expect(timeOnWord(1000, 1900, 400)).toBe(900);
  });
  it('runs from the last kill or landing when that came after the spawn', () => {
    expect(timeOnWord(200, 3100, 1500)).toBe(1600);
  });
  it('is never negative', () => {
    expect(timeOnWord(500, 400, 450)).toBe(0);
  });
});

describe('msOnWord on the wordKilled event (kana phase 0 design §5.2)', () => {
  it('times the first clear from its spawn, and the next from the kill before it', () => {
    const run = makeEngine();
    run.advance(3000); // both words are up, and nobody has typed
    run.clearLowest();
    run.advance(800);
    run.clearLowest();
    const [first, second] = run.kills();
    expect(first.msOnWord).toBeCloseTo(first.msToKill, 6); // free since the run began
    expect(second.msOnWord).toBeCloseTo(800, -2); // timed from the first kill, not its spawn
    expect(second.msToKill).toBeGreaterThan(second.msOnWord + 1000);
  });

  it('a word landing restarts the clock', () => {
    const run = makeEngine(0.5);
    for (let i = 0; i < 200 && !run.timed.some(([e]) => e.type === 'wordMissed'); i += 1) run.advance(50);
    expect(run.engine.getWords().length).toBeGreaterThan(0); // the second word is still up
    const landedAt = run.timed.find(([e]) => e.type === 'wordMissed')![1];
    run.advance(300);
    run.clearLowest();
    const [kill] = run.kills();
    const killedAt = run.timed.find(([e]) => e.type === 'wordKilled')![1];
    expect(kill.msOnWord).toBeCloseTo(killedAt - landedAt, 6);
    expect(kill.msOnWord).toBeLessThan(kill.msToKill);
  });

  it('a wrong answer does not restart the clock', () => {
    const run = makeEngine();
    run.advance(1500);
    run.type('zzz');
    expect(run.timed.some(([e]) => e.type === 'wrongSubmit')).toBe(true);
    run.advance(500);
    run.clearLowest();
    const [kill] = run.kills();
    expect(kill.msOnWord).toBeCloseTo(kill.msToKill, 6);
  });

  it('is a whole number of steps of the engine clock, like msToKill', () => {
    const run = makeEngine();
    run.advance(1234);
    run.clearLowest();
    const [kill] = run.kills();
    expect(kill.msOnWord / STEP_MS).toBeCloseTo(Math.round(kill.msOnWord / STEP_MS), 6);
  });
});

describe('the engine and the slowest-clears reducer keep the same clock', () => {
  it('agree on every clear of a long run with kills, landings and wrong answers', () => {
    const run = makeEngine(0.2);
    for (let i = 0; i < 40; i += 1) {
      run.advance(400 + ((i * 337) % 1700));
      if (run.engine.getSnapshot().status === 'gameOver') break;
      if (i % 5 === 3) run.type('zzz');
      else if (i % 7 !== 6 && run.engine.getWords().length > 0) run.clearLowest();
    }
    const kinds = new Set(run.timed.map(([e]) => e.type));
    expect(kinds).toContain('wordMissed');
    expect(kinds).toContain('wrongSubmit');
    expect(run.kills().length).toBeGreaterThan(10);

    // Feed the same events through the reducer. Before each kill its clears
    // are emptied, so the entry it adds is that kill's time alone.
    let log: SlowClearLog = { clears: [], freeAtMs: 0 };
    for (const [event, atMs] of run.timed) {
      if (event.type === 'wordKilled') {
        const after = updateSlowestClears({ clears: [], freeAtMs: log.freeAtMs }, event, atMs);
        expect(after.clears[0].ms, event.word.card.id).toBeCloseTo(event.msOnWord, 6);
        log = { clears: log.clears, freeAtMs: after.freeAtMs };
      } else {
        log = updateSlowestClears(log, event, atMs);
      }
    }
  });
});
