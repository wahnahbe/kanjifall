// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MOTION } from '../../design/motion';
import { resetSettingsCache, updateSettings } from '../../data/settings';
import { DEFAULT_CONFIG, REVENGE_CONFIG, START_PACE_WAVE_OFFSET } from '../../engine/constants';
import { mulberry32 } from '../../engine/rng';
import { Spawner } from '../../engine/Spawner';
import type { AirborneWord, Card, EnginePlan, EngineSnapshot } from '../../engine/types';
import type { RunOptions } from '../useEngine';

const start = vi.fn();
const resume = vi.fn();
let mockSnapshot: EngineSnapshot;
// Settable like App.introFlow.test.tsx, so the fresh-run-introduction test
// below can drive the real AcquisitionCeremony; unused (stays []) for the
// two never-introduced-card tests, which never reach 'waveIntro'.
let mockIntroCards: Card[] = [];

vi.mock('../useEngine', () => ({
  useEngine: () => (
    { snapshot: mockSnapshot, hostRef: { current: null }, start, resume, introCards: mockIntroCards }
  ),
  isGameKey: () => false,
}));

// The game-over beat (ink-moments spec §5) holds the results back for a beat
// and has its own tests (GameScreen.runEnd.test.tsx). These are about what
// the results screen is wired to, so here the results arrive at once.
vi.mock('../runEndBeat', () => ({ useRunEndBeat: () => false }));

import App from '../../App';

const card = (id: string): Card => ({
  id, kanji: '字', kana: ['かな'], gloss: 'g', pos: 'n', jlpt: 5, source: 'jlpt', tier: 1,
});

const snap = (over: Partial<EngineSnapshot>): EngineSnapshot => ({
  status: 'playing', mode: 'reading', score: 0, lives: 3, wave: 1, combo: 0,
  kills: 0, wrongSubmits: 0, maxCombo: 0, bufferKana: '', bufferRomaji: '',
  lockedIds: [], missed: [], timeMs: 0, maxWaves: 0, cleared: false, ...over,
});

function stubFetch(
  pool: Card[],
  plan: {
    newCardIds: string[];
    seenCards: { id: string; weight: number; owned?: boolean }[];
    tiers: {
      level: number;
      index: number | null;
      totalTiers: number;
      size: number;
      solid: number;
      amnestied: number;
      unreachable: number;
    }[];
    runBudget: number;
  },
  // planFails: the plan endpoint rejects, so fetchRunPlan returns null and the
  // run starts with no plan at all (spec §7: the server being down never
  // blocks play).
  options: { planFails?: boolean } = {},
) {
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    const u = String(url);
    if (u.includes('/api/plan')) {
      if (options.planFails) return Promise.reject(new Error('plan endpoint down'));
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(plan) } as Response);
    }
    if (u.includes('/data/jlpt-')) {
      return Promise.resolve({
        ok: true, status: 200,
        json: () => Promise.resolve({ listVersion: 'v1', level: 5, cards: pool }),
      } as Response);
    }
    // createRun/events/finalize aren't under test here; RunRecorder catches
    // any failure and queues to the outbox, so rejecting is safe.
    return Promise.reject(new Error(`unhandled fetch in test: ${u}`));
  }));
}

/**
 * What the real engine does when a run ends: it hands the `onEvent` App gave
 * `start()` a gameOver carrying every card that is lit or dark at that point.
 * The mocked useEngine emits nothing on its own, so the tests fire it.
 */
function endRun(startCall: number, ownedIds: string[]): void {
  const options = start.mock.calls[startCall]?.[0] as RunOptions;
  options.onEvent?.(
    { type: 'gameOver', score: 0, wave: 1, ownedIds },
    { words: [], snapshot: mockSnapshot },
  );
}

const airborne = (c: Card): AirborneWord => ({
  instanceId: 1, card: c, lane: 0, x: 0.5, y: 1, speed: 0.1, spawnedAt: 0, firstKeyAt: null,
  backspaceCount: 0, hintShown: false, wasTargeted: false, light: 'plain', comeback: false,
});

/** The engine's wordMissed / wordKilled for a card, fired through the same
 *  `onEvent` — these are what feed App's session-wide revenge pool. */
function dropWord(startCall: number, c: Card): void {
  const options = start.mock.calls[startCall]?.[0] as RunOptions;
  options.onEvent?.(
    { type: 'wordMissed', word: airborne(c), lapse: false, light: 'plain' },
    { words: [], snapshot: mockSnapshot },
  );
}
function clearWord(startCall: number, c: Card): void {
  const options = start.mock.calls[startCall]?.[0] as RunOptions;
  options.onEvent?.(
    { type: 'wordKilled', word: airborne(c), msToKill: 500, msOnWord: 500, points: 100, speedBonus: 0, combo: 1, relit: false },
    { words: [], snapshot: mockSnapshot },
  );
}

beforeEach(() => {
  start.mockClear();
  resume.mockClear();
  mockIntroCards = [];
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * A card that spawns outside its acquisition ceremony falls as a
 * ceremony-less attempt. The planner no longer lets that burn the card in
 * (attempts without an introductions row don't confer seen status - spec
 * §4.2 as amended 2026-08-09), but a replay that leaks un-introduced cards
 * still squanders its waves on un-taught words and delays their ceremony,
 * so the wiring must keep them parked.
 *
 * "Play again" replays the *entire loaded pool* (hundreds of cards in real
 * play) - most of which were never part of this run's plan. Spawner's seen
 * pool comes solely from `plan.seenCards` (src/engine/Spawner.ts,
 * tiered-vocab spec §5.3): a card in NEITHER `newCardIds` nor `seenCards` is
 * locked and can never spawn. So a replay's plan must restate the original
 * run's seenCards (App.tsx's replayPlan) - and union it with whatever this
 * run itself introduced (App.tsx's introducedIdsRef), or a first-ever run's
 * mid-run ceremonies are lost to a stale, pre-ceremony snapshot and every
 * card outside that union - including ones this run legitimately met -
 * is unreachable.
 *
 * These tests drive the real App wiring (mocking only useEngine, exactly
 * like App.introFlow.test.tsx) plus the real Spawner - not a
 * reimplementation of either - so a failure here reflects the actual bug,
 * not a stand-in for it.
 */
describe('App replay wiring never lets an un-introduced card spawn', () => {
  it('onPlayAgain: replaying the whole pool keeps a never-introduced card out of every wave', async () => {
    const seenA = card('seen-a');
    const seenB = card('seen-b');
    const neverC = card('never-c'); // named in the plan's newCardIds; never drawn this run
    const pool = [seenA, seenB, neverC];

    window.history.pushState({}, '', '/?mode=reading&pool=n5');
    stubFetch(pool, {
      newCardIds: ['never-c'],
      seenCards: [{ id: 'seen-a', weight: 1 }, { id: 'seen-b', weight: 1 }],
      tiers: [{ level: 5, index: 1, totalTiers: 1, size: 1, solid: 0, amnestied: 0, unreachable: 0 }],
      runBudget: 1,
    });
    mockSnapshot = snap({ status: 'playing' });

    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));

    // Jump straight to the results screen and press Play again - onPlayAgain
    // only needs lastRunRef/lastPlanRef, both already populated by the
    // start() call above; no need to actually simulate a wave.
    mockSnapshot = snap({ status: 'gameOver', missed: [] });
    rerender(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /play again/i }));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(2));

    // Feed exactly what App handed the engine into a real Spawner - the
    // same class GameEngine itself uses - so this proves actual spawn
    // behavior, not just the shape of the plan object App produced.
    const replayPlan = start.mock.calls[1]?.[0]?.plan as EnginePlan | undefined;
    const spawner = new Spawner(
      pool,
      mulberry32(1),
      DEFAULT_CONFIG,
      replayPlan ?? { newCardIds: [], seenCards: [], runBudget: 0, perWaveNewCap: 0 },
    );
    expect(spawner.planWave(1).cards.map((c) => c.id)).not.toContain('never-c');
  });

  it('onRevenge: the same wiring holds even for a contrived missed-list containing a never-introduced card', async () => {
    const seenX = card('seen-x');
    const neverC = card('never-c');
    const pool = [seenX, neverC];

    window.history.pushState({}, '', '/?mode=reading&pool=n5');
    stubFetch(pool, {
      newCardIds: ['never-c'],
      seenCards: [{ id: 'seen-x', weight: 1 }],
      tiers: [{ level: 5, index: 1, totalTiers: 1, size: 1, solid: 0, amnestied: 0, unreachable: 0 }],
      runBudget: 1,
    });
    mockSnapshot = snap({ status: 'playing' });

    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));

    // Since the 2026-08-09 fix this input CAN arise in real play: a
    // starved-fallback fall is missed without ever being introduced, so a
    // missed card may legitimately sit in newCardIds rather than the seen
    // set. The wiring itself must enforce the invariant rather than rely
    // on Revenge's callers to always behave.
    dropWord(0, seenX);
    dropWord(0, neverC);
    mockSnapshot = snap({ status: 'gameOver', missed: [seenX, neverC] });
    rerender(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /revenge round/i }));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(2));

    const replayPlan = start.mock.calls[1]?.[0]?.plan as EnginePlan | undefined;
    const spawner = new Spawner(
      pool,
      mulberry32(1),
      DEFAULT_CONFIG,
      replayPlan ?? { newCardIds: [], seenCards: [], runBudget: 0, perWaveNewCap: 0 },
    );
    expect(spawner.planWave(1).cards.map((c) => c.id)).not.toContain('never-c');
  });

  /**
   * The M4-A fix above guards a run-start snapshot that predates the run.
   * But a genuinely first-ever run for a pool starts with `seenCards: []` -
   * if this run's OWN ceremonies (which happen after that snapshot was
   * taken) aren't folded in too, "Play again" replays with an empty seen
   * pool, the starved fallback draws uniformly from every newCardIds entry
   * (including cards this run never reached), and their ceremony is burned
   * the instant they fall and get an attempt (spec §4.2). This drives the
   * real AcquisitionCeremony (via a settable `introCards`, same technique as
   * App.introFlow.test.tsx) so the introduction reaches App's actual
   * `onIntroduced` handler, not a stand-in for it.
   */
  it('onPlayAgain: a card this run itself introduced is folded into the replay\'s seen pool, not just the run-start snapshot', async () => {
    const newA = card('new-a'); // this run's wave 1 introduces it via the ceremony
    const newB = card('new-b'); // named in the plan too, but this run never reaches it
    const pool = [newA, newB];

    window.history.pushState({}, '', '/?mode=reading&pool=n5');
    stubFetch(pool, {
      // A genuinely first-ever run for this pool: nothing met yet.
      newCardIds: ['new-a', 'new-b'],
      seenCards: [],
      tiers: [{ level: 5, index: 1, totalTiers: 1, size: 2, solid: 0, amnestied: 0, unreachable: 0 }],
      runBudget: 2,
    });
    // Simulate wave 1 pausing on its ceremony with new-a as the only card to
    // introduce - GameScreen mounts the real AcquisitionCeremony off this,
    // exactly like production wiring.
    mockSnapshot = snap({ status: 'waveIntro' });
    mockIntroCards = [newA];

    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));

    // Escape still counts as introduced (spec §3.1) - it drives the real
    // ceremony's real onIntroduced callback, which is what populates
    // App.tsx's introducedIdsRef.
    await screen.findByTestId('ceremony', {}, { timeout: 3000 });
    await userEvent.keyboard('{Escape}');
    // Once its one card is done the ceremony hands the pause to the wave-start
    // beat (second-pass spec §4.5, real timers here), which calls resume one
    // --duration-beat later - proof the introduction went through App's real
    // handler, not just AcquisitionCeremony's own internal state.
    await waitFor(() => expect(resume).toHaveBeenCalled(), { timeout: MOTION.beatMs + 2000 });

    // Jump to results and press Play again, exactly like the test above.
    mockSnapshot = snap({ status: 'gameOver', missed: [] });
    rerender(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /play again/i }));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(2));

    const replayPlan = start.mock.calls[1]?.[0]?.plan as EnginePlan | undefined;
    // The run-start snapshot's seenCards was empty; only this run's actual
    // introduction should appear, at weight 1. It was introduced but never
    // killed (no gameOver event carried it), so it replays plain.
    expect(replayPlan?.seenCards).toEqual([{ id: 'new-a', weight: 1, owned: false }]);

    // Feed exactly what App handed the engine into a real Spawner, across
    // several waves: the introduced card must be drawable (not starved) and
    // new-b - never reached this run - must stay locked.
    const spawner = new Spawner(
      pool,
      mulberry32(1),
      DEFAULT_CONFIG,
      replayPlan ?? { newCardIds: [], seenCards: [], runBudget: 0, perWaveNewCap: 0 },
    );
    for (let w = 1; w <= 10; w++) {
      const wave = spawner.planWave(w);
      expect(wave.cards.length).toBeGreaterThan(0);
      for (const c of wave.cards) expect(c.id).toBe('new-a');
    }
  });
});

/**
 * A replay is a new run, and the lapse is decided by what the player has
 * cleared BEFORE it starts: a word killed three minutes ago must fall lit in
 * the replay, or dropping it would not be a lapse. The engine hands App
 * every card lit or dark at the end of the run (gameOver.ownedIds); App
 * carries it into the replay plan's seenCards. These tests drive the real App
 * wiring and read the plan it hands the (mocked) engine's second start().
 */
describe('App replay wiring carries the run\'s owned cards forward', () => {
  const tiers = [{ level: 5, index: 1, totalTiers: 1, size: 2, solid: 0, amnestied: 0, unreachable: 0 }];
  const ownedOf = (plan: EnginePlan, id: string) => plan.seenCards.find((s) => s.id === id)?.owned;

  it('onPlayAgain: a card killed in the run just played starts the replay owned', async () => {
    const seenA = card('seen-a');
    const seenB = card('seen-b');
    window.history.pushState({}, '', '/?mode=reading&pool=n5');
    stubFetch([seenA, seenB], {
      newCardIds: [],
      seenCards: [{ id: 'seen-a', weight: 1, owned: false }, { id: 'seen-b', weight: 1, owned: false }],
      tiers,
      runBudget: 0,
    });
    mockSnapshot = snap({ status: 'playing' });

    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));

    // The run ends having killed seen-a only.
    endRun(0, ['seen-a']);
    mockSnapshot = snap({ status: 'gameOver', missed: [] });
    rerender(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /play again/i }));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(2));

    const plan = start.mock.calls[1]?.[0]?.plan as EnginePlan;
    expect(ownedOf(plan, 'seen-a')).toBe(true);
    expect(ownedOf(plan, 'seen-b')).toBe(false);
  });

  it('onRevenge: the same wiring lights the missed card the run had killed before', async () => {
    const seenA = card('seen-a');
    const seenB = card('seen-b');
    window.history.pushState({}, '', '/?mode=reading&pool=n5');
    stubFetch([seenA, seenB], {
      newCardIds: [],
      seenCards: [{ id: 'seen-a', weight: 1, owned: false }, { id: 'seen-b', weight: 1, owned: false }],
      tiers,
      runBudget: 0,
    });
    mockSnapshot = snap({ status: 'playing' });

    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));

    // seen-a was killed and then dropped later in the run (a lapse leaves it
    // dark, which still counts as owned); it is what Revenge replays.
    dropWord(0, seenA);
    endRun(0, ['seen-a']);
    mockSnapshot = snap({ status: 'gameOver', missed: [seenA] });
    rerender(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /revenge round/i }));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(2));

    const plan = start.mock.calls[1]?.[0]?.plan as EnginePlan;
    expect(ownedOf(plan, 'seen-a')).toBe(true);
    expect(ownedOf(plan, 'seen-b')).toBe(false);
  });

  it('a card the plan already owned stays owned even when the gameOver event omits it', async () => {
    const seenA = card('seen-a');
    const seenB = card('seen-b');
    window.history.pushState({}, '', '/?mode=reading&pool=n5');
    stubFetch([seenA, seenB], {
      newCardIds: [],
      seenCards: [{ id: 'seen-a', weight: 1, owned: true }, { id: 'seen-b', weight: 1, owned: false }],
      tiers,
      runBudget: 0,
    });
    mockSnapshot = snap({ status: 'playing' });

    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));

    endRun(0, []);
    mockSnapshot = snap({ status: 'gameOver', missed: [] });
    rerender(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /play again/i }));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(2));

    const plan = start.mock.calls[1]?.[0]?.plan as EnginePlan;
    expect(ownedOf(plan, 'seen-a')).toBe(true);
    expect(ownedOf(plan, 'seen-b')).toBe(false);
  });

  it('a no-plan run (fetch of /api/plan fails) still lights the cards it killed on replay', async () => {
    const seenA = card('seen-a');
    const seenB = card('seen-b');
    window.history.pushState({}, '', '/?mode=reading&pool=n5');
    stubFetch(
      [seenA, seenB],
      { newCardIds: [], seenCards: [], tiers, runBudget: 0 },
      { planFails: true },
    );
    mockSnapshot = snap({ status: 'playing' });

    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    // fetchRunPlan returned null: the run really started without a plan.
    expect(start.mock.calls[0]?.[0]?.plan).toBeUndefined();

    endRun(0, ['seen-a']);
    mockSnapshot = snap({ status: 'gameOver', missed: [] });
    rerender(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /play again/i }));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(2));

    const plan = start.mock.calls[1]?.[0]?.plan as EnginePlan;
    expect(ownedOf(plan, 'seen-a')).toBe(true);
    expect(ownedOf(plan, 'seen-b')).toBe(false);
  });

  it('a card this run introduced and then killed replays owned, not plain', async () => {
    const newA = card('new-a'); // wave 1 introduces it via the ceremony; the run then kills it
    const newB = card('new-b'); // named in the plan too, but this run never reaches it
    window.history.pushState({}, '', '/?mode=reading&pool=n5');
    stubFetch([newA, newB], {
      newCardIds: ['new-a', 'new-b'],
      seenCards: [],
      tiers,
      runBudget: 2,
    });
    mockSnapshot = snap({ status: 'waveIntro' });
    mockIntroCards = [newA];

    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));

    // Same ceremony drive as the introduced-card test above: Escape still
    // counts as introduced, which puts new-a in App.tsx's introducedIdsRef.
    await screen.findByTestId('ceremony', {}, { timeout: 3000 });
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(resume).toHaveBeenCalled(), { timeout: MOTION.beatMs + 2000 });

    // The run kills new-a, so the engine's gameOver carries it as owned.
    endRun(0, ['new-a']);
    mockSnapshot = snap({ status: 'gameOver', missed: [] });
    rerender(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /play again/i }));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(2));

    // It is not in the run-start snapshot, so it comes from the introduced-this-run
    // entries, which must read ownedIds too.
    const plan = start.mock.calls[1]?.[0]?.plan as EnginePlan;
    expect(plan.seenCards).toEqual([{ id: 'new-a', weight: 1, owned: true }]);
  });

  it('a fresh run from Setup clears the previous run\'s ownedIds', async () => {
    const seenA = card('seen-a');
    const seenB = card('seen-b');
    window.history.pushState({}, '', '/?mode=reading&pool=n5');
    stubFetch([seenA, seenB], {
      newCardIds: [],
      seenCards: [{ id: 'seen-a', weight: 1, owned: false }, { id: 'seen-b', weight: 1, owned: false }],
      tiers,
      runBudget: 0,
    });
    mockSnapshot = snap({ status: 'playing' });

    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));

    // Run 1 kills seen-a; its replay (start #2) starts with seen-a lit, which
    // proves ownedIdsRef was filled.
    endRun(0, ['seen-a']);
    mockSnapshot = snap({ status: 'gameOver', missed: [] });
    rerender(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /play again/i }));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(2));
    expect(ownedOf(start.mock.calls[1]?.[0]?.plan as EnginePlan, 'seen-a')).toBe(true);

    // Back out to the title and begin a genuinely fresh run from Setup
    // (start #3). Its plan comes from the server, where seen-a is not owned.
    await userEvent.click(await screen.findByRole('button', { name: /^title$/i }));
    await userEvent.click(await screen.findByTestId('start-button'));
    await userEvent.click(await screen.findByTestId('begin-button'));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(3));

    // Run 3 ends WITHOUT a gameOver event (the mock engine emits nothing on
    // its own, and none is fired here), so whatever Play again sees can only
    // be what beginFromPool left in ownedIdsRef. Firing one with [] would
    // overwrite the ref and hide a missing reset.
    expect(mockSnapshot.status).toBe('gameOver');
    await userEvent.click(await screen.findByRole('button', { name: /play again/i }));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(4));

    const plan = start.mock.calls[3]?.[0]?.plan as EnginePlan;
    expect(ownedOf(plan, 'seen-a')).toBe(false);
    expect(ownedOf(plan, 'seen-b')).toBe(false);
  });
});

/**
 * A revenge run is capped at five waves (revenge cap, plan 2026-10-31); a
 * normal run stays endless. The cap travels as the `config` App hands
 * `start()`, so these tests drive the same real App wiring as the blocks
 * above and read that option off each start() call: undefined for a fresh
 * run and its play again, REVENGE_CONFIG for a revenge run and for play again
 * from a revenge results screen.
 */
describe('App passes REVENGE_CONFIG to revenge runs only', () => {
  it('fresh run: no config; revenge: REVENGE_CONFIG; play again after revenge: REVENGE_CONFIG', async () => {
    const pool = [card('a'), card('b'), card('c')];
    window.history.pushState({}, '', '/?mode=reading&pool=n5');
    stubFetch(pool, { newCardIds: [], seenCards: pool.map((c) => ({ id: c.id, weight: 1 })), tiers: [], runBudget: 0 });
    mockSnapshot = snap({ status: 'playing' });
    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    expect((start.mock.calls[0][0] as RunOptions).config).toBeUndefined();

    dropWord(0, pool[0]);
    dropWord(0, pool[1]);
    mockSnapshot = snap({ status: 'gameOver', missed: [pool[0], pool[1]] });
    rerender(<App />);
    await userEvent.click(await screen.findByTestId('revenge-button'));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(2));
    const revenge = start.mock.calls[1][0] as RunOptions;
    expect(revenge.config).toEqual(REVENGE_CONFIG);
    // The pool is newest-drop first.
    expect(revenge.cards.map((c) => c.id)).toEqual(['b', 'a']);

    mockSnapshot = snap({ status: 'gameOver', cleared: true, maxWaves: 5, missed: [] });
    rerender(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /play again/i }));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(3));
    expect((start.mock.calls[2][0] as RunOptions).config).toEqual(REVENGE_CONFIG);
  });

  it('play again from a normal run stays endless: no config (Review Focus 4)', async () => {
    const pool = [card('a'), card('b')];
    window.history.pushState({}, '', '/?mode=reading&pool=n5');
    stubFetch(pool, { newCardIds: [], seenCards: pool.map((c) => ({ id: c.id, weight: 1 })), tiers: [], runBudget: 0 });
    mockSnapshot = snap({ status: 'playing' });
    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    mockSnapshot = snap({ status: 'gameOver', missed: [] });
    rerender(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /play again/i }));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(2));
    expect((start.mock.calls[1][0] as RunOptions).config).toBeUndefined();
  });
});

/**
 * The starting-pace setting reaches the engine as `paceWaveOffset` in the
 * same `config`, read when each run starts: ordinary runs and revenge rounds
 * alike. (At the normal pace nothing is added - the block above.)
 */
describe('App hands the starting pace to the engine when a run starts', () => {
  const setPace = (startPace: 'normal' | 'fast' | 'faster') => {
    updateSettings({ startPace });
  };
  beforeEach(() => {
    localStorage.clear();
    resetSettingsCache();
  });
  afterEach(() => {
    localStorage.clear();
    resetSettingsCache();
  });

  it('fast: offset 4 on a fresh run; revenge keeps its own config and takes the pace too; a change applies from the next run', async () => {
    setPace('fast');
    const pool = [card('a'), card('b'), card('c')];
    window.history.pushState({}, '', '/?mode=reading&pool=n5');
    stubFetch(pool, { newCardIds: [], seenCards: pool.map((c) => ({ id: c.id, weight: 1 })), tiers: [], runBudget: 0 });
    mockSnapshot = snap({ status: 'playing' });
    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    expect((start.mock.calls[0][0] as RunOptions).config).toEqual({ paceWaveOffset: START_PACE_WAVE_OFFSET.fast });
    expect(START_PACE_WAVE_OFFSET.fast).toBe(4);

    dropWord(0, pool[0]);
    mockSnapshot = snap({ status: 'gameOver', missed: [pool[0]] });
    rerender(<App />);
    await userEvent.click(await screen.findByTestId('revenge-button'));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(2));
    expect((start.mock.calls[1][0] as RunOptions).config).toEqual({ ...REVENGE_CONFIG, paceWaveOffset: 4 });

    // Changed between runs: the next run starts at the new pace.
    setPace('faster');
    mockSnapshot = snap({ status: 'gameOver', cleared: true, maxWaves: 5, missed: [] });
    rerender(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /play again/i }));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(3));
    expect((start.mock.calls[2][0] as RunOptions).config).toEqual({ ...REVENGE_CONFIG, paceWaveOffset: 8 });
  });
});
/**
 * The revenge pool spans the sitting, not the run (revenge pool, 2026-10-31):
 * a word dropped in an earlier run and not cleared since is still owed on the
 * next results screen; a kill in any run settles it; this run's drops lead.
 */
describe('App keeps a session-wide revenge pool', () => {
  it('a drop from the previous run is still owed, a word cleared since is not, newest first', async () => {
    const a = card('a');
    const b = card('b');
    const c = card('c');
    const pool = [a, b, c];
    window.history.pushState({}, '', '/?mode=reading&pool=n5');
    stubFetch(pool, { newCardIds: [], seenCards: pool.map((x) => ({ id: x.id, weight: 1 })), tiers: [], runBudget: 0 });
    mockSnapshot = snap({ status: 'playing' });
    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));

    // Run 1: a and b fall; b is cleared later in the same run (a comeback relight).
    dropWord(0, a);
    dropWord(0, b);
    clearWord(0, b);
    endRun(0, ['b']);
    mockSnapshot = snap({ status: 'gameOver', missed: [a, b] });
    rerender(<App />);
    expect(screen.getByTestId('revenge-button')).toHaveTextContent('Revenge round (1)');

    // Run 2 (play again): only c falls. a is still owed from run 1.
    await userEvent.click(screen.getByRole('button', { name: /play again/i }));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(2));
    dropWord(1, c);
    endRun(1, ['b']);
    mockSnapshot = snap({ status: 'gameOver', missed: [c] });
    rerender(<App />);
    expect(screen.getByTestId('revenge-button')).toHaveTextContent('Revenge round (2)');

    await userEvent.click(screen.getByTestId('revenge-button'));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(3));
    const revenge = start.mock.calls[2][0] as RunOptions;
    expect(revenge.cards.map((x) => x.id)).toEqual(['c', 'a']);
    expect(revenge.plan?.seenCards.map((s) => s.id)).toEqual(expect.arrayContaining(['a', 'c']));
  });
});

