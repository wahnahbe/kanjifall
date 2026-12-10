// @vitest-environment jsdom
import { act, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Card, EnginePlan } from '../../engine/types';

const stages: Array<{ host: HTMLElement; sync: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn> }> = [];

vi.mock('../../render/PixiStage', () => ({
  PixiStage: {
    create: vi.fn((host: HTMLElement) => {
      const stage = {
        host,
        sync: vi.fn(), playKill: vi.fn(), playMiss: vi.fn(), playWaveClear: vi.fn(), playRunEnd: vi.fn(), warmRunCleared: vi.fn(), wordBoxes: vi.fn(() => []), destroy: vi.fn(),
      };
      stages.push(stage);
      return Promise.resolve(stage);
    }),
  },
}));

import { useEngine } from '../useEngine';

const cards: Card[] = [
  { id: 'neko', kanji: '猫', kana: ['ねこ'], gloss: 'cat', pos: 'n', jlpt: 5, source: 'jlpt' },
];
const SEEN: EnginePlan = { newCardIds: [], seenCards: [{ id: 'neko', weight: 1 }], runBudget: 0, perWaveNewCap: 0 };
const RUN = { mode: 'reading' as const, cards, seed: 1, plan: SEEN, introduceWords: false };

let api: ReturnType<typeof useEngine>;

/** The hook lives where App's does (it never unmounts); the host comes and
 *  goes with `onGame`, as GameScreen's .pixi-host does with the screen. */
function Harness({ onGame }: { onGame: boolean }) {
  api = useEngine();
  return onGame ? <div data-testid="host" ref={api.hostRef} /> : null;
}

/** Let a few real animation frames pass. */
const frames = () => new Promise((resolve) => setTimeout(resolve, 80));

describe('useEngine: leaving the game screen tears the run down', () => {
  beforeEach(() => {
    vi.useRealTimers();
    stages.length = 0;
  });
  afterEach(() => vi.restoreAllMocks());

  it('destroys the stage, stops the frame loop and drops its listeners once the host is gone', async () => {
    const removeWindow = vi.spyOn(window, 'removeEventListener');
    const removeDocument = vi.spyOn(document, 'removeEventListener');
    const view = render(<Harness onGame />);
    act(() => api.start(RUN));
    await waitFor(() => expect(api.snapshot.status).toBe('playing'), { timeout: 3000 });
    const [stage] = stages;
    await waitFor(() => expect(stage.sync).toHaveBeenCalled());

    act(() => api.endRun());
    expect(api.snapshot.status).toBe('gameOver');
    // Still on the game screen (the results): the stage is still up.
    expect(stage.destroy).not.toHaveBeenCalled();

    view.rerender(<Harness onGame={false} />);

    expect(stage.destroy).toHaveBeenCalledTimes(1);
    const removedFromWindow = removeWindow.mock.calls.map(([type]) => type);
    expect(removedFromWindow).toContain('keydown');
    expect(removedFromWindow).toContain('blur');
    expect(removeDocument.mock.calls.map(([type]) => type)).toContain('visibilitychange');
    const synced = stage.sync.mock.calls.length;
    await frames();
    expect(stage.sync.mock.calls.length).toBe(synced);
    // The store keeps the last snapshot: nothing resets it behind the title.
    expect(api.snapshot.status).toBe('gameOver');
  });

  it('tears down a run that is left while still playing', async () => {
    const view = render(<Harness onGame />);
    act(() => api.start(RUN));
    await waitFor(() => expect(api.snapshot.status).toBe('playing'), { timeout: 3000 });
    const [stage] = stages;

    view.rerender(<Harness onGame={false} />);

    expect(stage.destroy).toHaveBeenCalledTimes(1);
    const synced = stage.sync.mock.calls.length;
    await frames();
    expect(stage.sync.mock.calls.length).toBe(synced);
  });

  it('a new run from the results replaces the stage on the same host', async () => {
    const view = render(<Harness onGame />);
    act(() => api.start(RUN));
    await waitFor(() => expect(api.snapshot.status).toBe('playing'), { timeout: 3000 });
    act(() => api.endRun());

    act(() => api.start(RUN));
    await waitFor(() => expect(api.snapshot.status).toBe('playing'), { timeout: 3000 });

    expect(stages).toHaveLength(2);
    expect(stages[0].destroy).toHaveBeenCalledTimes(1);
    expect(stages[1].destroy).not.toHaveBeenCalled();
    expect(stages[1].host).toBe(view.getByTestId('host'));
  });

  it('a run started after coming back mounts on the new host, with one stage alive', async () => {
    const view = render(<Harness onGame />);
    act(() => api.start(RUN));
    await waitFor(() => expect(api.snapshot.status).toBe('playing'), { timeout: 3000 });
    const firstHost = view.getByTestId('host');
    act(() => api.endRun());
    view.rerender(<Harness onGame={false} />);

    // As App does: start() and the switch to the game screen in one batch.
    act(() => {
      api.start(RUN);
      view.rerender(<Harness onGame />);
    });
    await waitFor(() => expect(api.snapshot.status).toBe('playing'), { timeout: 3000 });

    const newHost = view.getByTestId('host');
    expect(newHost).not.toBe(firstHost);
    expect(stages).toHaveLength(2);
    expect(stages[0].destroy).toHaveBeenCalledTimes(1);
    expect(stages[1].host).toBe(newHost);
    expect(stages[1].destroy).not.toHaveBeenCalled();
    await waitFor(() => expect(stages[1].sync).toHaveBeenCalled());
  });
});
