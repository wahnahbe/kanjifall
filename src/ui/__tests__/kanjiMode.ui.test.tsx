// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDataCache } from '../../data/loader';
import { KANJI_MODE_MIN_KANJI } from '../../engine/kanji';
import type { Card, EngineSnapshot } from '../../engine/types';
import { KANJI_NO_SERVER_NOTICE } from '../../kanjiMode';
import { Hud } from '../hud/Hud';
import { ResultsScreen } from '../screens/ResultsScreen';
import { SetupScreen } from '../screens/SetupScreen';

const noop = () => {};

const word = (id: string, kanji: string | null, kana: string, gloss: string): Card => ({
  id, kanji, kana: [kana], gloss, pos: 'n', jlpt: 5, source: 'jlpt', tier: 1,
});
const gakkou = word('gakkou', '学校', 'がっこう', 'school');
const gakusei = word('gakusei', '学生', 'がくせい', 'student');

const snapshot: EngineSnapshot = {
  status: 'playing', mode: 'kanji', score: 0, lives: 3, wave: 1, combo: 0, maxCombo: 0,
  kills: 1, wrongSubmits: 0, bufferKana: '', bufferRomaji: '', lockedIds: [], missed: [], timeMs: 0,
  maxWaves: 0, cleared: false,
};

afterEach(() => vi.unstubAllGlobals());

describe('Hud in kanji mode', () => {
  it('shows the word that cleared the kanji whole: written form and reading, and its gloss', () => {
    render(<Hud snapshot={snapshot} lastWon={gakusei} />);
    expect(screen.getByTestId('flank-reading')).toHaveTextContent(/^学生 がくせい$/);
    expect(screen.getByTestId('flank-gloss')).toHaveTextContent(/^student$/);
  });

  it('the other modes still show the reading alone', () => {
    render(<Hud snapshot={{ ...snapshot, mode: 'reading' }} lastWon={gakusei} />);
    expect(screen.getByTestId('flank-reading')).toHaveTextContent(/^がくせい$/);
  });
});

describe('ResultsScreen in kanji mode', () => {
  const over: EngineSnapshot = { ...snapshot, status: 'gameOver', missed: [gakkou] };

  it('a missed row leads with the kanji and then shows a word that clears it', () => {
    render(
      <ResultsScreen
        snapshot={over}
        revengePool={[{ card: gakkou, drops: 2, forgot: false, kanji: '校' }, { card: gakkou, drops: 1, forgot: false, kanji: '学' }]}
        tierAdvance={null} onRevenge={noop} onPlayAgain={noop} onTitle={noop}
      />,
    );
    const rows = within(screen.getByTestId('results-lists')).getAllByRole('row');
    expect(rows).toHaveLength(2); // one card, two kanji: two rows
    expect(within(rows[0]).getAllByRole('cell').slice(0, 4).map((c) => c.textContent)).toEqual(['校', '学校', 'がっこう', 'school']);
    expect(within(rows[0]).getByTestId('drops')).toHaveTextContent('×2');
    expect(within(rows[1]).getByTestId('missed-kanji')).toHaveTextContent('学');
    expect(screen.queryByTestId('forgot')).toBeNull();
  });

  it('a slowest-clears row leads with the kanji and shows the word typed; an owed kanji is left out', () => {
    render(
      <ResultsScreen
        snapshot={over}
        revengePool={[{ card: gakkou, drops: 1, forgot: false, kanji: '校' }]}
        slowestClears={[{ card: gakusei, ms: 6200, kanji: '学' }, { card: gakkou, ms: 9000, kanji: '校' }]}
        tierAdvance={null} onRevenge={noop} onPlayAgain={noop} onTitle={noop}
      />,
    );
    const rows = screen.getAllByTestId('slowest-clear');
    expect(rows).toHaveLength(1);
    expect(within(rows[0]).getAllByRole('cell').map((c) => c.textContent)).toEqual(['学', '学生', 'がくせい', 'student', '6.2s']);
  });

  it('the revenge button hands over the cards of the listed rows', async () => {
    const onRevenge = vi.fn();
    render(
      <ResultsScreen
        snapshot={over} revengePool={[{ card: gakkou, drops: 1, forgot: false, kanji: '校' }]}
        tierAdvance={null} onRevenge={onRevenge} onPlayAgain={noop} onTitle={noop}
      />,
    );
    await userEvent.click(screen.getByTestId('revenge-button'));
    expect(onRevenge).toHaveBeenCalledWith([gakkou]);
  });

  it('another mode’s tables have no kanji column', () => {
    render(
      <ResultsScreen
        snapshot={{ ...over, mode: 'reading' }} revengePool={[{ card: gakkou, drops: 1, forgot: false }]}
        slowestClears={[{ card: gakusei, ms: 6200 }]}
        tierAdvance={null} onRevenge={noop} onPlayAgain={noop} onTitle={noop}
      />,
    );
    expect(screen.queryByTestId('missed-kanji')).toBeNull();
    expect(screen.queryByTestId('slowest-kanji')).toBeNull();
  });
});

describe('SetupScreen: kanji mode on the run chooser', () => {
  /** Ten words of one kanji each. */
  const pool = Array.from({ length: 10 }, (_, i) => word(`w${i}`, String.fromCodePoint(0x4e00 + i), 'かな', `w${i}`));

  /** `seenIds` null: the plan endpoint is down. `cards` null: the word data is. */
  function stub(seenIds: string[] | null, cards: Card[] | null = pool) {
    const fetchMock = vi.fn((url: string) => {
      const u = String(url);
      const json = (body: unknown) =>
        Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) } as Response);
      if (u === '/api/lists') return json([]);
      if (u.includes('/data/jlpt-') && cards !== null) return json({ listVersion: 'v1', level: 5, cards });
      if (u.includes('/api/plan') && seenIds !== null) {
        return json({ newCardIds: [], seenCards: seenIds.map((id) => ({ id, weight: 1 })), runBudget: 0, tiers: [] });
      }
      return Promise.reject(new Error(`down: ${u}`));
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  const renderSetup = (onBegin = vi.fn()) => {
    render(<SetupScreen loading={false} error={null} onBegin={onBegin} onBack={noop} onImport={noop} initialListSelection={null} />);
    return onBegin;
  };

  beforeEach(() => clearDataCache());

  it('offers Kanji after the word modes, with Kana after it (kana phase 1 design §2.3)', () => {
    stub([]);
    renderSetup();
    const modes = screen.getAllByTestId(/^mode-/).map((el) => el.getAttribute('data-testid'));
    expect(modes).toEqual(['mode-reading', 'mode-recall', 'mode-listening', 'mode-kanji', 'mode-kana']);
    expect(screen.getByTestId('mode-kanji')).toHaveTextContent('One kanji falls — type a word that uses it');
    expect(screen.queryByTestId('kanji-availability')).toBeNull(); // Reading is selected
  });

  it('with too few met words: says why in a plain sentence and holds Begin', async () => {
    stub(['w0', 'w1']);
    const onBegin = renderSetup();
    await userEvent.click(screen.getByTestId('mode-kanji'));
    await waitFor(() => expect(screen.getByTestId('kanji-availability')).toHaveTextContent('you have 2 so far — play Reading first'));
    expect(screen.getByTestId('begin-button')).toBeDisabled();
    await userEvent.click(screen.getByTestId('begin-button'));
    expect(onBegin).not.toHaveBeenCalled();
    // Reading itself is never held.
    await userEvent.click(screen.getByTestId('mode-reading'));
    expect(screen.getByTestId('begin-button')).toBeEnabled();
    expect(screen.queryByTestId('kanji-availability')).toBeNull();
  });

  it('with enough met words: says what it draws from and begins in kanji mode', async () => {
    const fetchMock = stub(pool.slice(0, KANJI_MODE_MIN_KANJI).map((c) => c.id));
    const onBegin = renderSetup();
    await userEvent.click(screen.getByTestId('mode-kanji'));
    await waitFor(() => expect(screen.getByTestId('kanji-availability'))
      .toHaveTextContent(`${KANJI_MODE_MIN_KANJI} kanji from the words you have met in this pool.`));
    expect(fetchMock).toHaveBeenCalledWith('/api/plan?pool=n5&mode=kanji');
    await userEvent.click(screen.getByTestId('begin-button'));
    expect(onBegin).toHaveBeenCalledWith('kanji', 'n5');
  });

  it('holds Begin while it is still finding out', async () => {
    let release: (r: Response) => void = noop;
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      const u = String(url);
      if (u.includes('/data/jlpt-')) return new Promise<Response>((resolve) => { release = resolve; });
      return Promise.reject(new Error(`down: ${u}`));
    }));
    renderSetup();
    await userEvent.click(screen.getByTestId('mode-kanji'));
    expect(screen.getByTestId('kanji-availability')).toHaveTextContent('Checking which words you have met…');
    expect(screen.getByTestId('begin-button')).toBeDisabled();
    release({ ok: true, status: 200, json: () => Promise.resolve({ listVersion: 'v1', level: 5, cards: pool }) } as Response);
    await waitFor(() => expect(screen.getByTestId('begin-button')).toBeEnabled());
  });

  it('without the server: available over the whole pool, and says the met words are not known', async () => {
    stub(null);
    renderSetup();
    await userEvent.click(screen.getByTestId('mode-kanji'));
    await waitFor(() => expect(screen.getByTestId('kanji-availability')).toHaveTextContent(KANJI_NO_SERVER_NOTICE));
    expect(screen.getByTestId('begin-button')).toBeEnabled();
  });

  it('a pool with too few kanji at all (kana-only words) is unavailable even with everything met', async () => {
    const kana = [word('k1', null, 'それ', 'that'), word('k2', null, 'これ', 'this'), pool[0]];
    stub(kana.map((c) => c.id), kana);
    renderSetup();
    await userEvent.click(screen.getByTestId('mode-kanji'));
    await waitFor(() => expect(screen.getByTestId('kanji-availability')).toHaveTextContent('the words of this pool have 1'));
    expect(screen.getByTestId('begin-button')).toBeDisabled();
  });

  it('if the words cannot be loaded it says nothing and leaves Begin to report it', async () => {
    stub(['w0'], null);
    renderSetup();
    await userEvent.click(screen.getByTestId('mode-kanji'));
    await waitFor(() => expect(screen.queryByTestId('kanji-availability')).toBeNull());
    expect(screen.getByTestId('begin-button')).toBeEnabled();
  });

  it('asks again when the pool changes', async () => {
    const fetchMock = stub(['w0', 'w1']);
    renderSetup();
    await userEvent.click(screen.getByTestId('mode-kanji'));
    await waitFor(() => expect(screen.getByTestId('begin-button')).toBeDisabled());
    await userEvent.click(screen.getByTestId('pool-n4'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/plan?pool=n4&mode=kanji'));
  });
});
