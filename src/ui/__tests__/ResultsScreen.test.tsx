// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AirborneWord, Card, EngineSnapshot, GameEvent } from '../../engine/types';
import { EMPTY_SLOW_CLEAR_LOG, updateSlowestClears } from '../../slowestClears';
import { resetSettingsCache, updateSettings } from '../../data/settings';

vi.mock('../../audio/sfx', () => ({
  sfx: { tierFanfare: vi.fn(), ceremonyChime: vi.fn() },
}));
import { sfx } from '../../audio/sfx';
import { INK_SHEETS, NEW_BEST_ALPHA, SEAL_ALPHA } from '../../render/inkFlipbook';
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
  beforeEach(() => { localStorage.clear(); resetSettingsCache(); });
  afterEach(() => { localStorage.clear(); resetSettingsCache(); });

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

  // The stroke under a new best is decoration; the line is the state.
  it.each([['full', 'glitch', NEW_BEST_ALPHA], ['reduced', 'calm', NEW_BEST_ALPHA / 2]] as const)(
    'at effects=%s a new best is underlined with a %s stroke',
    (effects, style, alpha) => {
      updateSettings({ effects });
      results(501, 500);
      const stroke = screen.getByTestId<HTMLCanvasElement>('best-underline');
      expect(stroke.dataset.inkStyle).toBe(style);
      expect(stroke.width).toBe(INK_SHEETS.underline.cellW);
      expect(stroke.height).toBe(INK_SHEETS.underline.cellH);
      expect(stroke.getAttribute('aria-hidden')).toBe('true');
      expect(stroke.style.getPropertyValue('--ink-alpha')).toBe(String(alpha));
      expect(screen.getByTestId('best-score')).toHaveTextContent(/^New best · was 500$/);
    },
  );

  it('at effects=off the line stands alone', () => {
    updateSettings({ effects: 'off' });
    results(501, 500);
    expect(screen.queryByTestId('best-underline')).toBeNull();
    expect(screen.getByTestId('best-score')).toHaveTextContent('New best · was 500');
  });

  it('a best that was not beaten is not underlined', () => {
    updateSettings({ effects: 'full' });
    results(500, 500);
    expect(screen.queryByTestId('best-underline')).toBeNull();
  });
});

describe('ResultsScreen: slowest clears', () => {
  const named = (id: string, over: Partial<Card> = {}): Card => ({ ...card(id), ...over });
  const results = (
    slowestClears?: { card: Card; ms: number }[],
    revengePool: { card: Card; drops: number; forgot: boolean }[] = [],
  ) =>
    render(<ResultsScreen snapshot={snap({ missed: [] })} revengePool={revengePool} tierAdvance={null}
      slowestClears={slowestClears} onRevenge={noop} onPlayAgain={noop} onTitle={noop} />);
  const rows = () => screen.queryAllByTestId('slowest-clear');
  const shownTimes = () => rows().map((r) => within(r).getByTestId('slowest-time').textContent);

  it('shows nothing when the prop is absent, empty, or every clear was under the floor', () => {
    results();
    expect(screen.queryByTestId('slowest-clears')).toBeNull();
    cleanup();
    results([]);
    expect(screen.queryByTestId('slowest-clears')).toBeNull();
    cleanup();
    results([{ card: card('a'), ms: 900 }, { card: card('b'), ms: 3999 }]);
    expect(screen.queryByTestId('slowest-clears')).toBeNull();
    expect(screen.queryByText('Slowest clears')).toBeNull();
  });

  it('shows a loanword in katakana, as written (kana PRD R10)', () => {
    results([{ card: named('camera', { kanji: null, kana: ['カメラ'], gloss: 'camera' }), ms: 5000 }]);
    expect(rows()[0]).toHaveTextContent('カメラ');
    expect(rows()[0]).not.toHaveTextContent('かめら');
  });

  it('lists at most three, slowest first, under a plain heading', () => {
    results([
      { card: named('a', { gloss: 'four-one' }), ms: 4100 },
      { card: named('b', { gloss: 'nine' }), ms: 9000 },
      { card: named('c', { gloss: 'six-two' }), ms: 6200 },
      { card: named('d', { gloss: 'five' }), ms: 5000 },
      { card: named('e', { gloss: 'quick' }), ms: 800 },
    ]);
    expect(within(screen.getByTestId('slowest-clears')).getByText('Slowest clears')).toBeInTheDocument();
    expect(shownTimes()).toEqual(['9.0s', '6.2s', '5.0s']);
    expect(rows()[0]).toHaveTextContent('nine');
    expect(rows()[2]).toHaveTextContent('five');
    expect(screen.queryByText('four-one')).toBeNull();
    expect(screen.queryByText('quick')).toBeNull();
  });

  it('a row is the word, its reading, its gloss and the time in seconds to one decimal', () => {
    results([{ card: named('a', { kanji: '猫', kana: ['ねこ', 'ネコ'], gloss: 'cat' }), ms: 6249 }]);
    const cells = within(rows()[0]).getAllByRole('cell').map((c) => c.textContent);
    expect(cells).toEqual(['猫', 'ねこ', 'cat', '6.2s']);
    expect(within(rows()[0]).getByTestId('slowest-time')).toHaveClass('time');
  });

  it('a word with no kanji shows its kana as the word', () => {
    results([{ card: named('a', { kanji: null, kana: ['りんご'], gloss: 'apple' }), ms: 4000 }]);
    const cells = within(rows()[0]).getAllByRole('cell').map((c) => c.textContent);
    expect(cells).toEqual(['りんご', 'りんご', 'apple', '4.0s']);
  });

  it('leaves out a word the missed table already shows, and fills from the next slowest', () => {
    results(
      [
        { card: named('a', { gloss: 'owed' }), ms: 9000 },
        { card: named('b', { gloss: 'eight' }), ms: 8000 },
        { card: named('c', { gloss: 'seven' }), ms: 7000 },
        { card: named('d', { gloss: 'six' }), ms: 6000 },
      ],
      [{ card: named('a', { gloss: 'owed' }), drops: 1, forgot: false }],
    );
    expect(shownTimes()).toEqual(['8.0s', '7.0s', '6.0s']);
    expect(within(screen.getByTestId('slowest-clears')).queryByText('owed')).toBeNull();
    // The missed table still has it.
    expect(screen.getByText('owed')).toBeInTheDocument();
  });

  it('shows nothing when the only slow clears are words still owed', () => {
    results(
      [{ card: card('a'), ms: 9000 }],
      [{ card: card('a'), drops: 2, forgot: true }],
    );
    expect(screen.queryByTestId('slowest-clears')).toBeNull();
  });
});

describe('ResultsScreen: slowest clears are timed on the word, not in the air', () => {
  const named = (id: string, gloss: string): Card => ({ ...card(id), gloss });
  const kill = (c: Card, spawnedAt: number, killedAt: number): [GameEvent, number] => {
    const word: AirborneWord = {
      instanceId: 1, card: c, lane: 0, x: 0.5, y: 1, speed: 0.1, spawnedAt, firstKeyAt: null,
      backspaceCount: 0, hintShown: false, wasTargeted: false, light: 'plain', comeback: false,
    };
    return [{ type: 'wordKilled', word, msToKill: killedAt - spawnedAt, msOnWord: killedAt - spawnedAt, points: 1, speedBonus: 0, combo: 1, relit: false }, killedAt];
  };

  it('a word that only waited its turn is not listed; one stared at for six seconds is, as 6.0s', () => {
    // Four words in the air together. The first three are typed one after
    // the other, 1.5s each: "queued" was in the air 4.5s and known at once.
    // "stared" then takes six seconds of its own.
    const log = [
      kill(named('a', 'first'), 0, 1500),
      kill(named('b', 'second'), 100, 3000),
      kill(named('c', 'queued'), 200, 4500),
      kill(named('d', 'stared'), 300, 10500),
    ].reduce((l, [event, at]) => updateSlowestClears(l, event, at), EMPTY_SLOW_CLEAR_LOG);
    render(<ResultsScreen snapshot={snap({ missed: [] })} revengePool={[]} tierAdvance={null}
      slowestClears={log.clears} onRevenge={noop} onPlayAgain={noop} onTitle={noop} />);
    const rows = screen.getAllByTestId('slowest-clear');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('stared');
    expect(within(rows[0]).getByTestId('slowest-time')).toHaveTextContent('6.0s');
    expect(screen.queryByText('queued')).toBeNull();
  });
});

describe('ResultsScreen: a long list scrolls, and the buttons stay put', () => {
  const pool = Array.from({ length: 20 }, (_, i) => ({
    card: { ...card(`p${i}`), gloss: `owed ${i}` }, drops: 1, forgot: false,
  }));
  const slow = [5000, 6000, 7000].map((ms, i) => ({ card: { ...card(`s${i}`), gloss: `slow ${i}` }, ms }));

  it('both tables are inside the one scrolling region; the heading, the score and the buttons are outside it', () => {
    render(<ResultsScreen snapshot={snap()} revengePool={pool} tierAdvance={null} bestBefore={10}
      slowestClears={slow} onRevenge={noop} onPlayAgain={noop} onTitle={noop} />);
    const lists = screen.getByTestId('results-lists');
    expect(lists).toHaveClass('results-lists');
    // Every owed word is there to read: nothing is cut at "+N more".
    expect(within(lists).getAllByText(/^owed \d+$/)).toHaveLength(20);
    expect(within(lists).getByTestId('slowest-clears')).toBeInTheDocument();
    const overlay = screen.getByTestId('results');
    expect(overlay).toHaveClass('overlay', 'results');
    expect(lists.parentElement).toBe(overlay);
    for (const outside of [
      screen.getByRole('heading', { level: 2 }), screen.getByTestId('final-score'), screen.getByTestId('best-score'),
      screen.getByTestId('revenge-button'), screen.getByRole('button', { name: 'Play again' }),
      screen.getByRole('button', { name: 'Title' }),
    ]) {
      expect(lists).not.toContainElement(outside);
    }
    // The buttons come after the lists, straight under the overlay.
    const buttons = screen.getByRole('button', { name: 'Play again' }).parentElement!;
    expect(buttons.parentElement).toBe(overlay);
    expect(lists.compareDocumentPosition(buttons) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('Play again still has the first focus, the region can be reached and named, and Revenge takes all twenty', async () => {
    const onRevenge = vi.fn();
    const onPlayAgain = vi.fn();
    render(<ResultsScreen snapshot={snap()} revengePool={pool} tierAdvance={null}
      onRevenge={onRevenge} onPlayAgain={onPlayAgain} onTitle={noop} />);
    expect(screen.getByRole('button', { name: 'Play again' })).toHaveFocus();
    const user = userEvent.setup();
    await user.keyboard('{Enter}');
    expect(onPlayAgain).toHaveBeenCalledTimes(1);
    // Back from the primary button: Revenge, then the list itself, so the
    // arrow keys can scroll it without a mouse.
    await user.tab({ shift: true });
    expect(screen.getByTestId('revenge-button')).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole('group', { name: 'Words to review' })).toHaveFocus();
    await user.click(screen.getByTestId('revenge-button'));
    expect(onRevenge.mock.calls[0][0]).toHaveLength(20);
  });

  it('there is no region when there is nothing to list', () => {
    render(<ResultsScreen snapshot={snap({ missed: [] })} revengePool={[]} tierAdvance={null}
      onRevenge={noop} onPlayAgain={noop} onTitle={noop} />);
    expect(screen.queryByTestId('results-lists')).toBeNull();
    expect(screen.getByRole('button', { name: 'Play again' })).toHaveFocus();
  });

  it('index.css lets only the lists give way: they scroll, everything else keeps its height', () => {
    const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).toMatch(/\.overlay\.results > \* \{\s*flex:\s*none;\s*\}/);
    const lists = /\.overlay\.results > \.results-lists \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(lists).toMatch(/flex:\s*0 1 auto/);
    expect(lists).toMatch(/min-height:\s*0/);
    expect(lists).toMatch(/overflow-y:\s*auto/);
  });
});

describe('ResultsScreen: a placement wave (kana phase 3 design §2.5)', () => {
  it('prints its line plainly, with no seal', () => {
    render(<ResultsScreen snapshot={snap({ missed: [] })} revengePool={[]} tierAdvance={null}
      placementLine="Nothing placed this time — the rows start from あ." onRevenge={noop} onPlayAgain={noop} onTitle={noop} />);
    expect(screen.getByTestId('placement-line')).toHaveTextContent('Nothing placed this time — the rows start from あ.');
    expect(screen.queryByTestId('tier-celebration')).toBeNull();
    expect(sfx.tierFanfare).not.toHaveBeenCalled();
  });
});

