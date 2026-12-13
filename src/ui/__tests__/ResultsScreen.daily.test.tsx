// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSettingsCache, updateSettings } from '../../data/settings';
import type { Card, EngineSnapshot } from '../../engine/types';

vi.mock('../../audio/sfx', () => ({ sfx: { tierFanfare: vi.fn(), ceremonyChime: vi.fn() } }));
import { ResultsScreen } from '../screens/ResultsScreen';

const card = (id: string): Card => ({
  id, kanji: '字', kana: ['かな'], gloss: `gloss ${id}`, pos: 'n', jlpt: 5, source: 'jlpt',
});
const snap = (over: Partial<EngineSnapshot> = {}): EngineSnapshot => ({
  status: 'gameOver', mode: 'reading', score: 1300, lives: 0, wave: 3, combo: 0, maxCombo: 0,
  kills: 20, wrongSubmits: 0, bufferKana: '', bufferRomaji: '', lockedIds: [], missed: [], timeMs: 0,
  maxWaves: 5, cleared: false, ...over,
});
const noop = () => {};
const owed = [{ card: card('m1'), drops: 1, forgot: false }];

beforeEach(() => {
  localStorage.clear();
  resetSettingsCache();
});

describe('ResultsScreen for a daily challenge', () => {
  it('says the challenge was completed when every wave was cleared, and that it is over when not', () => {
    const { rerender } = render(
      <ResultsScreen snapshot={snap({ cleared: true, wave: 5, lives: 2 })} revengePool={[]} tierAdvance={null}
        daily={{ tryNumber: 1 }} onRevenge={noop} onPlayAgain={noop} onTitle={noop} />,
    );
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Daily challenge complete');
    expect(screen.getByText(/Wave 5 \/ 5/)).toBeInTheDocument();
    rerender(
      <ResultsScreen snapshot={snap()} revengePool={[]} tierAdvance={null}
        daily={{ tryNumber: 1 }} onRevenge={noop} onPlayAgain={noop} onTitle={noop} />,
    );
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Daily challenge over');
  });

  it('a capped run that is not a daily is still a revenge round', () => {
    render(
      <ResultsScreen snapshot={snap({ cleared: true, wave: 5 })} revengePool={[]} tierAdvance={null}
        onRevenge={noop} onPlayAgain={noop} onTitle={noop} />,
    );
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Revenge complete');
    expect(screen.queryByTestId('daily-result')).toBeNull();
  });

  it("the first try says so; a later one shows today's best, and says when it was beaten", () => {
    const { rerender } = render(
      <ResultsScreen snapshot={snap()} revengePool={[]} tierAdvance={null} bestBefore={null}
        daily={{ tryNumber: 1 }} onRevenge={noop} onPlayAgain={noop} onTitle={noop} />,
    );
    expect(screen.getByTestId('daily-result')).toHaveTextContent('First try today');
    rerender(
      <ResultsScreen snapshot={snap({ score: 900 })} revengePool={[]} tierAdvance={null} bestBefore={1240}
        daily={{ tryNumber: 2 }} onRevenge={noop} onPlayAgain={noop} onTitle={noop} />,
    );
    expect(screen.getByTestId('daily-result')).toHaveTextContent("Try 2 today · today's best 1240");
    expect(screen.getByTestId('daily-result')).not.toHaveClass('best-score-new');
    rerender(
      <ResultsScreen snapshot={snap({ score: 1300 })} revengePool={[]} tierAdvance={null} bestBefore={1240}
        daily={{ tryNumber: 3 }} onRevenge={noop} onPlayAgain={noop} onTitle={noop} />,
    );
    expect(screen.getByTestId('daily-result')).toHaveTextContent('Try 3 today · new best today, was 1240');
    expect(screen.getByTestId('daily-result')).toHaveClass('best-score-new');
    // One line about the best, not the normal run's as well.
    expect(screen.queryByTestId('best-score')).toBeNull();
  });

  it('the same line is there with effects off', () => {
    updateSettings({ effects: 'off' });
    render(
      <ResultsScreen snapshot={snap()} revengePool={[]} tierAdvance={null} bestBefore={1240}
        daily={{ tryNumber: 2 }} onRevenge={noop} onPlayAgain={noop} onTitle={noop} />,
    );
    expect(screen.getByTestId('daily-result')).toHaveTextContent('Try 2 today · new best today, was 1240');
  });

  it('offers Try again and Title, and no Revenge round; Try again has the focus', async () => {
    const onPlayAgain = vi.fn();
    const onRevenge = vi.fn();
    render(
      <ResultsScreen snapshot={snap()} revengePool={owed} tierAdvance={null}
        daily={{ tryNumber: 1 }} onRevenge={onRevenge} onPlayAgain={onPlayAgain} onTitle={noop} />,
    );
    expect(screen.queryByTestId('revenge-button')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Play again' })).toBeNull();
    const again = screen.getByRole('button', { name: 'Try again' });
    expect(again).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Title' })).toBeInTheDocument();
    await userEvent.keyboard('{Enter}');
    expect(onPlayAgain).toHaveBeenCalledTimes(1);
    expect(onRevenge).not.toHaveBeenCalled();
  });

  it('still lists the words dropped, and says they stay owed', () => {
    const { rerender } = render(
      <ResultsScreen snapshot={snap()} revengePool={owed} tierAdvance={null}
        daily={{ tryNumber: 1 }} onRevenge={noop} onPlayAgain={noop} onTitle={noop} />,
    );
    expect(screen.getByText('gloss m1')).toBeInTheDocument();
    expect(screen.getByTestId('daily-owed'))
      .toHaveTextContent('These words stay owed. A Revenge round is offered after a normal run in this mode.');
    // Nothing owed, nothing to say about it.
    rerender(
      <ResultsScreen snapshot={snap()} revengePool={[]} tierAdvance={null}
        daily={{ tryNumber: 1 }} onRevenge={noop} onPlayAgain={noop} onTitle={noop} />,
    );
    expect(screen.queryByTestId('daily-owed')).toBeNull();
  });

  it('a normal run keeps its Revenge round, its Play again and its own best line', () => {
    render(
      <ResultsScreen snapshot={snap({ maxWaves: 0 })} revengePool={owed} tierAdvance={null} bestBefore={500}
        onRevenge={noop} onPlayAgain={noop} onTitle={noop} />,
    );
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Run over');
    expect(screen.getByTestId('revenge-button')).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Play again' })).toHaveFocus();
    expect(screen.getByTestId('best-score')).toHaveTextContent('New best · was 500');
    expect(screen.queryByTestId('daily-owed')).toBeNull();
  });
});
