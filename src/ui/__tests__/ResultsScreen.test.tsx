// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Card, EngineSnapshot } from '../../engine/types';
import { resetSettingsCache, updateSettings } from '../../data/settings';

vi.mock('../../audio/sfx', () => ({
  sfx: { tierFanfare: vi.fn(), ceremonyChime: vi.fn() },
}));
import { sfx } from '../../audio/sfx';
import { INK_SHEETS, SEAL_ALPHA } from '../../render/inkFlipbook';
import { ResultsScreen } from '../screens/ResultsScreen';
import { ScreenTransition } from '../ScreenTransition';

const card = (id: string): Card => ({
  id, kanji: '字', kana: ['かな'], gloss: 'g', pos: 'n', jlpt: 5, source: 'jlpt',
});

const base: EngineSnapshot = {
  status: 'gameOver', mode: 'reading', score: 4200, lives: 0, wave: 5, combo: 0, maxCombo: 0,
  kills: 12, wrongSubmits: 2, bufferKana: '', bufferRomaji: '',
  lockedIds: [], missed: [card('m1'), card('m2'), card('m1')], timeMs: 0,
  maxWaves: 0, cleared: false,
};

const snap = (over: Partial<EngineSnapshot> = {}): EngineSnapshot => ({ ...base, ...over });
const noop = () => {};

describe('ResultsScreen', () => {
  it('shows score, wave, and accuracy = kills/(kills+misses+wrongSubmits)', () => {
    render(
      <ResultsScreen
        snapshot={base} revengePool={[]} tierAdvance={null}
        onRevenge={() => {}} onPlayAgain={() => {}} onTitle={() => {}}
      />,
    );
    expect(screen.getByTestId('final-score')).toHaveTextContent('4200');
    // 12 / (12 + 3 + 2) = 70.5… → 71%
    expect(screen.getByTestId('accuracy')).toHaveTextContent('71%');
  });

  it('header reads "Revenge complete" on a clear and "Run over" on a death; the wave line shows the cap', () => {
    const { rerender } = render(
      <ResultsScreen snapshot={snap({ cleared: true, maxWaves: 5, lives: 2, missed: [] })} revengePool={[]} tierAdvance={null} onRevenge={noop} onPlayAgain={noop} onTitle={noop} />,
    );
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Revenge complete');
    expect(screen.getByText(/Wave 5 \/ 5/)).toBeInTheDocument();
    expect(screen.getByTestId('revenge-button')).toBeDisabled();
    rerender(
      <ResultsScreen snapshot={snap({ cleared: false, maxWaves: 0 })} revengePool={[{ card: card('m1'), drops: 1, forgot: false }]} tierAdvance={null} onRevenge={noop} onPlayAgain={noop} onTitle={noop} />,
    );
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Run over');
    expect(screen.getByText(/Wave 5 ·/)).toBeInTheDocument();
    expect(screen.getByTestId('revenge-button')).toBeEnabled();
  });

  it('accuracy is 0% with no attempts', () => {
    render(
      <ResultsScreen
        snapshot={{ ...base, kills: 0, wrongSubmits: 0, missed: [] }}
        revengePool={[]} tierAdvance={null}
        onRevenge={() => {}} onPlayAgain={() => {}} onTitle={() => {}}
      />,
    );
    expect(screen.getByTestId('accuracy')).toHaveTextContent('0%');
  });

  it('the table and the Revenge count come from the session pool, not this run\'s missed list', () => {
    // The pool holds a word from an EARLIER run (p0) plus this run's drops;
    // snapshot.missed is this run only and must not drive the table.
    const pool = [{ card: card('m2'), drops: 1, forgot: false }, { card: card('m1'), drops: 1, forgot: false }, { card: card('p0'), drops: 1, forgot: false }];
    render(
      <ResultsScreen
        snapshot={base} revengePool={pool} tierAdvance={null}
        onRevenge={noop} onPlayAgain={noop} onTitle={noop}
      />,
    );
    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(screen.getByTestId('revenge-button')).toHaveTextContent('Revenge round (3)');
  });

  it('a word that fell more than once is marked ×N; a single drop is not marked', () => {
    const pool = [{ card: card('twice'), drops: 2, forgot: false }, { card: card('once'), drops: 1, forgot: false }];
    render(
      <ResultsScreen
        snapshot={base} revengePool={pool} tierAdvance={null}
        onRevenge={noop} onPlayAgain={noop} onTitle={noop}
      />,
    );
    const [twice, once] = within(screen.getByRole('table')).getAllByRole('row');
    expect(within(twice).getByTestId('drops')).toHaveTextContent('×2');
    expect(within(once).queryByTestId('drops')).toBeNull();
  });

  it('a word that was a lapse says "forgot" in words; a lesson says nothing (PRD R18)', () => {
    const pool = [{ card: card('had'), drops: 1, forgot: true }, { card: card('new'), drops: 1, forgot: false }];
    render(
      <ResultsScreen
        snapshot={base} revengePool={pool} tierAdvance={null}
        onRevenge={noop} onPlayAgain={noop} onTitle={noop}
      />,
    );
    const [had, lesson] = within(screen.getByRole('table')).getAllByRole('row');
    expect(within(had).getByTestId('forgot')).toHaveTextContent('forgot');
    expect(within(lesson).queryByTestId('forgot')).toBeNull();
    // Both rows keep the same cells, so the columns stay aligned.
    expect(within(had).getAllByRole('cell')).toHaveLength(within(lesson).getAllByRole('cell').length);
  });

  it('a lapse that fell twice carries both marks', () => {
    render(
      <ResultsScreen
        snapshot={base} revengePool={[{ card: card('had'), drops: 2, forgot: true }]} tierAdvance={null}
        onRevenge={noop} onPlayAgain={noop} onTitle={noop}
      />,
    );
    const row = within(screen.getByRole('table')).getByRole('row');
    expect(within(row).getByTestId('forgot')).toHaveTextContent('forgot');
    expect(within(row).getByTestId('drops')).toHaveTextContent('×2');
  });

  it('revenge hands over the pool in its own order and is disabled when nothing is owed', async () => {
    const onRevenge = vi.fn();
    const pool = [{ card: card('m2'), drops: 1, forgot: false }, { card: card('m1'), drops: 2, forgot: false }, { card: card('p0'), drops: 1, forgot: false }];
    const { rerender } = render(
      <ResultsScreen
        snapshot={base} revengePool={pool} tierAdvance={null}
        onRevenge={onRevenge} onPlayAgain={() => {}} onTitle={() => {}}
      />,
    );
    await userEvent.click(screen.getByTestId('revenge-button'));
    expect(onRevenge).toHaveBeenCalledTimes(1);
    expect(onRevenge.mock.calls[0][0].map((c: Card) => c.id)).toEqual(['m2', 'm1', 'p0']);

    // This run dropped words, but every one has since been cleared: nothing owed.
    rerender(
      <ResultsScreen
        snapshot={base}
        revengePool={[]} tierAdvance={null}
        onRevenge={onRevenge} onPlayAgain={() => {}} onTitle={() => {}}
      />,
    );
    expect(screen.getByTestId('revenge-button')).toBeDisabled();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('ResultsScreen tier-advance line (tiered spec §5.4, final-review Fix 2)', () => {
  it('renders the line when a tier advanced this run', () => {
    render(
      <ResultsScreen
        snapshot={base} revengePool={[]} tierAdvance="N5 tier 1 cleared — tier 2 is next."
        onRevenge={() => {}} onPlayAgain={() => {}} onTitle={() => {}}
      />,
    );
    expect(screen.getByTestId('tier-advance')).toHaveTextContent(
      'N5 tier 1 cleared — tier 2 is next.',
    );
  });

  it('is absent when nothing advanced', () => {
    render(
      <ResultsScreen
        snapshot={base} revengePool={[]} tierAdvance={null}
        onRevenge={() => {}} onPlayAgain={() => {}} onTitle={() => {}}
      />,
    );
    expect(screen.queryByTestId('tier-advance')).toBeNull();
  });
});

describe('tier celebration (juice-pass spec §6)', () => {
  beforeEach(() => {
    localStorage.clear();
    resetSettingsCache();
    vi.mocked(sfx.tierFanfare).mockClear();
  });

  it('full effects: the line, its seal stamped and torn, and the fanfare exactly once under StrictMode', () => {
    render(
      <StrictMode>
        <ResultsScreen snapshot={snap({ status: 'gameOver' })} revengePool={[]} tierAdvance="N5 tier 1 cleared — tier 2 is next."
          onRevenge={noop} onPlayAgain={noop} onTitle={noop} />
      </StrictMode>,
    );
    expect(screen.getByTestId('tier-celebration')).toBeInTheDocument();
    const seal = screen.getByTestId<HTMLCanvasElement>('tier-seal');
    expect(seal.dataset.inkStyle).toBe('glitch');
    expect(seal.width).toBe(INK_SHEETS.seal.cellW);
    expect(seal.height).toBe(INK_SHEETS.seal.cellH);
    expect(seal.getAttribute('aria-hidden')).toBe('true');
    expect(seal.style.getPropertyValue('--ink-alpha')).toBe(String(SEAL_ALPHA));
    expect(screen.getByTestId('tier-advance')).toHaveTextContent('tier 2 is next');
    expect(sfx.tierFanfare).toHaveBeenCalledTimes(1);
    // The juice pass's dots are gone (ink-moments spec §3).
    expect(screen.queryByTestId('confetti')).toBeNull();
    expect(document.querySelector('.confetti-dot, .tier-banner')).toBeNull();
  });

  it('reduced effects: the line, the seal whole with nothing torn, and the fanfare', () => {
    updateSettings({ effects: 'reduced' });
    render(<ResultsScreen snapshot={snap({ status: 'gameOver' })} revengePool={[]} tierAdvance="x"
      onRevenge={noop} onPlayAgain={noop} onTitle={noop} />);
    expect(screen.getByTestId('tier-celebration')).toBeInTheDocument();
    const seal = screen.getByTestId<HTMLCanvasElement>('tier-seal');
    expect(seal.dataset.inkStyle).toBe('calm');
    // Both styles share one cell, so the seal's box never changes.
    expect(seal.width).toBe(INK_SHEETS.seal.cellW);
    expect(seal.style.getPropertyValue('--ink-alpha')).toBe(String(SEAL_ALPHA / 2));
    expect(screen.getByTestId('tier-advance')).toHaveTextContent('x');
    expect(sfx.tierFanfare).toHaveBeenCalledTimes(1);
  });

  it('effects off: the plain line only, still with its testid, no fanfare suppression by effects (sound handles that)', () => {
    updateSettings({ effects: 'off' });
    render(<ResultsScreen snapshot={snap({ status: 'gameOver' })} revengePool={[]} tierAdvance="x"
      onRevenge={noop} onPlayAgain={noop} onTitle={noop} />);
    expect(screen.queryByTestId('tier-celebration')).toBeNull();
    expect(screen.queryByTestId('tier-seal')).toBeNull();
    expect(screen.getByTestId('tier-advance')).toBeInTheDocument();
    expect(sfx.tierFanfare).toHaveBeenCalledTimes(1);
  });

  it('no tier cleared: no line and no seal at any level', () => {
    render(<ResultsScreen snapshot={snap({ status: 'gameOver' })} revengePool={[]} tierAdvance={null}
      onRevenge={noop} onPlayAgain={noop} onTitle={noop} />);
    expect(screen.queryByTestId('tier-advance')).toBeNull();
    expect(screen.queryByTestId('tier-seal')).toBeNull();
    expect(sfx.tierFanfare).not.toHaveBeenCalled();
  });

  it('leaving the results screen does not replay the fanfare while it drains', () => {
    const { rerender } = render(
      <ScreenTransition screenKey="x">
        <ResultsScreen snapshot={snap({ status: 'gameOver' })} revengePool={[]} tierAdvance="N5 tier 2"
          onRevenge={noop} onPlayAgain={noop} onTitle={noop} />
      </ScreenTransition>,
    );
    expect(sfx.tierFanfare).toHaveBeenCalledTimes(1);
    rerender(<ScreenTransition screenKey="y"><p>Title</p></ScreenTransition>);
    // The results screen is still on stage, draining (the same instance, not a fresh mount)...
    expect(within(screen.getByTestId('screen-out')).getByTestId('results')).toBeInTheDocument();
    // ...but it must not have played the fanfare a second time.
    expect(sfx.tierFanfare).toHaveBeenCalledTimes(1);
  });

  it('no tierAdvance: nothing renders, nothing plays', () => {
    render(<ResultsScreen snapshot={snap({ status: 'gameOver' })} revengePool={[]} tierAdvance={null}
      onRevenge={noop} onPlayAgain={noop} onTitle={noop} />);
    expect(screen.queryByTestId('tier-advance')).toBeNull();
    expect(sfx.tierFanfare).not.toHaveBeenCalled();
  });
});

describe('ResultsScreen: the score to beat', () => {
  const results = (score: number, bestBefore?: number | null) =>
    render(<ResultsScreen snapshot={snap({ status: 'gameOver', score })} revengePool={[]} tierAdvance={null}
      bestBefore={bestBefore} onRevenge={noop} onPlayAgain={noop} onTitle={noop} />);

  it('shows nothing when there is no earlier best', () => {
    results(500, null);
    expect(screen.queryByTestId('best-score')).toBeNull();
    cleanup();
    results(500);
    expect(screen.queryByTestId('best-score')).toBeNull();
  });

  it('shows the best when the run did not beat it, a tie included', () => {
    results(500, 500);
    expect(screen.getByTestId('best-score')).toHaveTextContent('Best 500');
    expect(screen.getByTestId('best-score')).not.toHaveClass('best-score-new');
  });

  it('says so when the run beat it, and what it was', () => {
    results(501, 500);
    expect(screen.getByTestId('best-score')).toHaveTextContent('New best · was 500');
    expect(screen.getByTestId('best-score')).toHaveClass('best-score-new');
  });
});
