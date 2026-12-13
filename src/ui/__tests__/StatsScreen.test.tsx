// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Profile, StatsOverview, StatsPatterns } from '../../shared/api';
import { StatsScreen } from '../screens/StatsScreen';

const ok = (body: unknown): Response =>
  ({ ok: true, status: 200, json: () => Promise.resolve(body) }) as Response;
const dbErrorResponse = (detail: { path: string; message: string; recovery: string }): Response =>
  ({ ok: false, status: 503, json: () => Promise.resolve({ dbError: detail }) }) as Response;
const failResponse = (status: number, body: unknown = {}): Response =>
  ({ ok: false, status, json: () => Promise.resolve(body) }) as Response;
const isPut = (call: unknown[]): boolean =>
  (call[1] as { method?: string } | undefined)?.method === 'PUT';

afterEach(() => vi.unstubAllGlobals());

// Fixed, arbitrary anchor date (unrelated to the real system clock) so the trend/streak fixture
// is deterministic regardless of when the test suite actually runs.
function isoDate(daysAgo: number): string {
  const anchor = Date.UTC(2026, 6, 22);
  return new Date(anchor - daysAgo * 86_400_000).toISOString().slice(0, 10);
}

function buildTrend(): StatsOverview['trend'] {
  return Array.from({ length: 30 }, (_, i) => {
    const daysAgo = 29 - i;
    return { date: isoDate(daysAgo), words: daysAgo === 0 ? 4 : 1, accuracy: 0.5 };
  });
}

const baseOverview: StatsOverview = {
  learned: { reading: 42, recall: 17, listening: 5 },
  levels: [
    { level: 5, total: 600, encountered: 480, learned: 360, coverage: 0.8, mastery: 0.75 },
    { level: 4, total: 600, encountered: 120, learned: 60, coverage: 0.2, mastery: 0.5 },
    { level: 3, total: 600, encountered: 30, learned: 6, coverage: 0.05, mastery: 0.2 },
    { level: 2, total: 600, encountered: 0, learned: 0, coverage: 0, mastery: 0 },
  ],
  estimatedLevel: 5,
  pace: { learnRatePerDay: 3, requiredRatePerDay: 2, remainingTargetWords: 150, daysToExam: 125, onPace: true },
  trend: buildTrend(),
  streakDates: [isoDate(0), isoDate(1), isoDate(2)],
  leeches: [
    { cardId: 'c1', kanji: '猫', kana: 'ねこ', gloss: 'cat', strength: 12, encounters: 5 },
    { cardId: 'c2', kanji: null, kana: 'いぬ', gloss: 'dog', strength: 34, encounters: 4 },
  ],
  lapses: {
    forgot: 5,
    words: 3,
    comebacks: { relit: 3, droppedAgain: 1 },
    forgotten: [
      { cardId: 'c3', kanji: '鳥', kana: 'とり', gloss: 'bird', forgot: 2, clearedSince: 0, lastForgotAt: 1_785_000_000_000 },
      { cardId: 'c1', kanji: '猫', kana: 'ねこ', gloss: 'cat', forgot: 2, clearedSince: 4, lastForgotAt: 1_784_000_000_000 },
    ],
  },
};

const baseProfile: Profile = { targetLevel: 2, examDate: '2026-12-06', dailyWordGoal: 20 };

const basePatterns: StatsPatterns = {
  windowDays: 90,
  minSample: 5,
  attempts: 30,
  kanji: { ranked: 1, rows: [{ kanji: '日', words: 2, attempts: 8, misses: 3, examples: ['毎日'] }] },
  retention: [10 * 60_000, 3_600_000, 86_400_000, 259_200_000, 604_800_000, null].map((maxGapMs) => ({ attempts: 5, kills: 4, maxGapMs })),
  wrong: { total: 2, typo: 1, confusion: 0, other: 1, confusions: [] },
  minutes: [0, 5, 10, 15, 20, 25, 30].map((fromMinute) => ({ attempts: 0, kills: 0, fromMinute, toMinute: fromMinute < 30 ? fromMinute + 5 : null })),
  hours: [0, 3, 6, 9, 12, 15, 18, 21].map((fromHour) => ({ attempts: 0, kills: 0, fromHour, toHour: fromHour + 3 })),
};

describe('StatsScreen', () => {
  it('renders all five analytics sections from the fetched overview and profile', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(ok(baseOverview)).mockResolvedValueOnce(ok(baseProfile)));

    render(<StatsScreen onBack={() => {}} />);
    await screen.findByTestId('stats-screen');

    // (1) learned counters
    expect(screen.getByTestId('learned-reading')).toHaveTextContent('42');
    expect(screen.getByTestId('learned-recall')).toHaveTextContent('17');
    expect(screen.getByTestId('learned-listening')).toHaveTextContent('5');

    // (2) level bars + estimated level (honesty-rule caption)
    expect(screen.getByTestId('level-bar-5')).toHaveTextContent('80%');
    expect(screen.getByTestId('level-bar-5')).toHaveTextContent('75%');
    expect(screen.getByTestId('level-bar-4')).toBeInTheDocument();
    expect(screen.getByTestId('level-bar-3')).toBeInTheDocument();
    expect(screen.getByTestId('level-bar-2')).toBeInTheDocument();
    expect(screen.getByTestId('estimated-level')).toHaveTextContent('N5');
    expect(screen.getByText(/vocab-only estimate/i)).toBeInTheDocument();

    // (3) pace panel — on pace; rates + days-to-exam still render unconditionally (Important #1)
    const pacePanel = screen.getByTestId('pace-panel');
    expect(pacePanel).toHaveTextContent('On pace ✓');
    expect(pacePanel).toHaveTextContent('3.0');
    expect(pacePanel).toHaveTextContent('2.0');
    expect(pacePanel).toHaveTextContent('125');

    // (4) trend chart + streak grid (presence only — recharts renders empty SVG in jsdom)
    expect(screen.getByTestId('trend-chart')).toBeInTheDocument();
    expect(screen.getByTestId('streak-grid')).toBeInTheDocument();

    // (5) leech table
    const leechTable = screen.getByTestId('leech-table');
    expect(leechTable).toHaveTextContent('猫');
    expect(leechTable).toHaveTextContent('ねこ');
    expect(leechTable).toHaveTextContent('cat');
    expect(leechTable).toHaveTextContent('12');
    expect(leechTable).toHaveTextContent('いぬ');
    expect(leechTable).toHaveTextContent('dog');
    expect(leechTable).toHaveTextContent('34');

    // (6) forgotten words: lapses, what became of their comebacks, and which words (PRD R18)
    expect(screen.getByTestId('lapse-words')).toHaveTextContent('3');
    expect(screen.getByTestId('lapse-forgot')).toHaveTextContent('5');
    expect(screen.getByTestId('comebacks')).toHaveTextContent('3 relit · 1 dropped again');
    const [, owed, cleared] = within(screen.getByTestId('forgotten-table')).getAllByRole('row');
    expect(owed).toHaveTextContent('鳥');
    expect(owed).toHaveTextContent('×2');
    expect(owed).toHaveTextContent('not yet');
    expect(cleared).toHaveTextContent('猫');
    expect(cleared).toHaveTextContent('×4');
    expect(cleared).not.toHaveTextContent('not yet');
    // Three words were forgotten and two are listed: the third is accounted for in words.
    expect(screen.getByTestId('lapse-more')).toHaveTextContent('and 1 more');

    // profile mini-editor, seeded from the fetched profile
    expect(screen.getByTestId('profile-form')).toBeInTheDocument();
    expect(screen.getByLabelText('Exam date')).toHaveValue('2026-12-06');
    expect(screen.getByLabelText('Daily goal')).toHaveValue(20);
  });

  it('shows "Behind pace" with both rates and days to exam when off pace', async () => {
    const behindOverview: StatsOverview = {
      ...baseOverview,
      pace: { learnRatePerDay: 1.5, requiredRatePerDay: 4.2, remainingTargetWords: 500, daysToExam: 120, onPace: false },
    };
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(ok(behindOverview)).mockResolvedValueOnce(ok(baseProfile)),
    );

    render(<StatsScreen onBack={() => {}} />);
    const pacePanel = await screen.findByTestId('pace-panel');
    expect(pacePanel).toHaveTextContent('Behind pace ✗'); // Minor #4: the ✗ mark
    expect(pacePanel).toHaveTextContent('1.5');
    expect(pacePanel).toHaveTextContent('4.2');
    expect(pacePanel).toHaveTextContent('120');
  });

  it('says so when nothing has been forgotten, with no table and no bar', async () => {
    const none: StatsOverview = {
      ...baseOverview,
      lapses: { forgot: 0, words: 0, comebacks: { relit: 0, droppedAgain: 0 }, forgotten: [] },
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(ok(none)).mockResolvedValueOnce(ok(baseProfile)));

    render(<StatsScreen onBack={() => {}} />);
    expect(await screen.findByTestId('lapse-empty')).toHaveTextContent('Nothing forgotten yet');
    expect(screen.queryByTestId('forgotten-table')).not.toBeInTheDocument();
    expect(screen.queryByTestId('comebacks')).not.toBeInTheDocument();
  });

  it('a lapse whose comeback has not come shows both comeback counts at zero and no bar', async () => {
    const pending: StatsOverview = {
      ...baseOverview,
      lapses: {
        forgot: 1, words: 1, comebacks: { relit: 0, droppedAgain: 0 },
        forgotten: [{ cardId: 'c3', kanji: null, kana: 'とり', gloss: 'bird', forgot: 1, clearedSince: 0, lastForgotAt: 1 }],
      },
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(ok(pending)).mockResolvedValueOnce(ok(baseProfile)));

    render(<StatsScreen onBack={() => {}} />);
    const comebacks = await screen.findByTestId('comebacks');
    expect(comebacks).toHaveTextContent('0 relit · 0 dropped again');
    expect(comebacks.querySelector('.comeback-bar')).toBeNull();
    expect(screen.getByTestId('lapse-summary')).toHaveTextContent('1 word you had, dropped 1 time');
    expect(screen.queryByTestId('lapse-more')).not.toBeInTheDocument();
  });

  it('shows a loading state before the initial fetch resolves', () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => new Promise(() => {})));

    render(<StatsScreen onBack={() => {}} />);
    expect(screen.getByTestId('stats-loading')).toBeInTheDocument();
    expect(screen.queryByTestId('stats-screen')).not.toBeInTheDocument();
  });

  it('renders the DB error variant with path and recovery verbatim on a 503 dbError response', async () => {
    const detail = {
      path: '/data/kotoba.db',
      message: 'unable to open database file',
      recovery: 'Restore the backup or move the corrupt file aside and restart.',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(dbErrorResponse(detail)).mockResolvedValueOnce(dbErrorResponse(detail)),
    );

    render(<StatsScreen onBack={() => {}} />);
    const errorEl = await screen.findByTestId('db-error');
    expect(errorEl).toHaveTextContent(detail.path);
    expect(errorEl).toHaveTextContent(detail.recovery);
  });

  it('renders the server-down variant with the start command hint on any other failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));

    render(<StatsScreen onBack={() => {}} />);
    const errorEl = await screen.findByTestId('server-down');
    expect(errorEl).toHaveTextContent('npm run dev');
    expect(errorEl).toHaveTextContent('npm start');
  });

  it('Retry re-fetches after a failure and shows the stats once it succeeds', async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockRejectedValueOnce(new TypeError('fetch failed'));
    vi.stubGlobal('fetch', fetchMock);

    render(<StatsScreen onBack={() => {}} />);
    await screen.findByTestId('server-down');

    fetchMock.mockResolvedValueOnce(ok(baseOverview)).mockResolvedValueOnce(ok(baseProfile));
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByTestId('stats-screen');
  });

  it('Back on the error screen calls onBack', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    const onBack = vi.fn();

    render(<StatsScreen onBack={onBack} />);
    await screen.findByTestId('server-down');
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('profile save PUTs the edited draft and refetches overview (GET, GET, PUT, GET)', async () => {
    const updatedProfile: Profile = { targetLevel: 3, examDate: '2027-03-01', dailyWordGoal: 30 };
    const updatedOverview: StatsOverview = { ...baseOverview, pace: { ...baseOverview.pace, onPace: false } };

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(ok(baseOverview))
      .mockResolvedValueOnce(ok(baseProfile))
      .mockResolvedValueOnce(ok(updatedProfile))
      .mockResolvedValueOnce(ok(updatedOverview));
    vi.stubGlobal('fetch', fetchMock);

    render(<StatsScreen onBack={() => {}} />);
    await screen.findByTestId('stats-screen');

    await userEvent.selectOptions(screen.getByLabelText('Target level'), '3');
    fireEvent.change(screen.getByLabelText('Exam date'), { target: { value: '2027-03-01' } });
    fireEvent.change(screen.getByLabelText('Daily goal'), { target: { value: '30' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));

    expect(fetchMock.mock.calls[0]).toEqual(['/api/stats/overview']);
    expect(fetchMock.mock.calls[1]).toEqual(['/api/profile']);
    expect(fetchMock.mock.calls[2]).toEqual(['/api/profile', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(updatedProfile),
    }]);
    expect(fetchMock.mock.calls[3]).toEqual(['/api/stats/overview']);

    // the post-save refetch is reflected (pace flipped to "behind" in updatedOverview)
    await waitFor(() => expect(screen.getByTestId('pace-panel')).toHaveTextContent('Behind pace'));
  });

  it('guards the profile save against double-submission — only one PUT fires on a rapid double-click (Important #2)', async () => {
    let resolvePut: (value: Response) => void = () => {};
    const pendingPut = new Promise<Response>((resolve) => {
      resolvePut = resolve;
    });

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(ok(baseOverview))
      .mockResolvedValueOnce(ok(baseProfile))
      .mockImplementationOnce(() => pendingPut)
      .mockResolvedValueOnce(ok(baseOverview));
    vi.stubGlobal('fetch', fetchMock);

    render(<StatsScreen onBack={() => {}} />);
    await screen.findByTestId('stats-screen');

    await userEvent.dblClick(screen.getByRole('button', { name: 'Save' }));

    // Both clicks of the double-click have been dispatched; the PUT is still in flight (we haven't
    // resolved it yet), so this is the definitive count — a regression would show 2 here.
    expect(fetchMock.mock.calls.filter(isPut)).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();

    resolvePut(ok(baseProfile));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));

    expect(fetchMock.mock.calls.filter(isPut)).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Save' })).not.toBeDisabled();
  });

  it('a 400 profile-save failure keeps the stats view, shows the check-values inline error, and preserves the draft (Important #3a)', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(ok(baseOverview))
      .mockResolvedValueOnce(ok(baseProfile))
      .mockResolvedValueOnce(failResponse(400, { error: 'invalid examDate' }));
    vi.stubGlobal('fetch', fetchMock);

    render(<StatsScreen onBack={() => {}} />);
    await screen.findByTestId('stats-screen');

    fireEvent.change(screen.getByLabelText('Exam date'), { target: { value: '2027-05-01' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    const errorEl = await screen.findByTestId('profile-error');
    expect(errorEl).toHaveTextContent('Could not save — check the values and try again.');

    // the screen was not swapped for ServerErrorScreen — the loaded overview is still visible
    expect(screen.getByTestId('stats-screen')).toBeInTheDocument();
    expect(screen.getByTestId('learned-reading')).toHaveTextContent('42');
    expect(screen.getByTestId('learned-recall')).toHaveTextContent('17');
    expect(screen.getByTestId('learned-listening')).toHaveTextContent('5');

    // the draft edit that triggered the 400 is preserved, not reset to the last-saved profile
    expect(screen.getByLabelText('Exam date')).toHaveValue('2027-05-01');
  });

  it('a network-rejected profile save shows the server inline error and leaves the screen intact (Important #3b)', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(ok(baseOverview))
      .mockResolvedValueOnce(ok(baseProfile))
      .mockRejectedValueOnce(new TypeError('fetch failed'));
    vi.stubGlobal('fetch', fetchMock);

    render(<StatsScreen onBack={() => {}} />);
    await screen.findByTestId('stats-screen');

    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    const errorEl = await screen.findByTestId('profile-error');
    expect(errorEl).toHaveTextContent('Could not save — is the server running?');
    expect(screen.getByTestId('stats-screen')).toBeInTheDocument();
    expect(screen.queryByTestId('server-down')).not.toBeInTheDocument();
  });

  it('a successful save clears a previously-shown profile-save error (Important #3c)', async () => {
    const updatedProfile: Profile = { targetLevel: 3, examDate: '2027-03-01', dailyWordGoal: 30 };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(ok(baseOverview))
      .mockResolvedValueOnce(ok(baseProfile))
      .mockResolvedValueOnce(failResponse(400))
      .mockResolvedValueOnce(ok(updatedProfile))
      .mockResolvedValueOnce(ok(baseOverview));
    vi.stubGlobal('fetch', fetchMock);

    render(<StatsScreen onBack={() => {}} />);
    await screen.findByTestId('stats-screen');

    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByTestId('profile-error');

    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.queryByTestId('profile-error')).not.toBeInTheDocument());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5));
  });

  describe('the two tabs (PRD R19)', () => {
    const urls = (fetchMock: ReturnType<typeof vi.fn>): string[] => fetchMock.mock.calls.map((call) => String(call[0]));

    it('opens on Progress and does not fetch the patterns until their tab is opened', async () => {
      const fetchMock = vi.fn().mockResolvedValueOnce(ok(baseOverview)).mockResolvedValueOnce(ok(baseProfile));
      vi.stubGlobal('fetch', fetchMock);

      render(<StatsScreen onBack={() => {}} />);
      await screen.findByTestId('stats-screen');

      expect(screen.getByRole('tab', { name: 'Progress' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('tab', { name: 'Patterns' })).toHaveAttribute('aria-selected', 'false');
      expect(screen.getByTestId('stats-panel-progress')).toBeVisible();
      expect(screen.queryByTestId('stats-panel-patterns')).not.toBeInTheDocument();
      expect(urls(fetchMock)).toEqual(['/api/stats/overview', '/api/profile']);
    });

    it('the Patterns tab fetches once, shows the five views, and hides the progress panel', async () => {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(ok(baseOverview)).mockResolvedValueOnce(ok(baseProfile))
        .mockResolvedValueOnce(ok(basePatterns));
      vi.stubGlobal('fetch', fetchMock);

      render(<StatsScreen onBack={() => {}} />);
      await screen.findByTestId('stats-screen');
      await userEvent.click(screen.getByRole('tab', { name: 'Patterns' }));

      expect(await screen.findByTestId('pattern-kanji')).toHaveTextContent('Weakest kanji');
      for (const id of ['pattern-retention', 'pattern-wrong', 'pattern-minutes', 'pattern-hours']) {
        expect(screen.getByTestId(id)).toBeInTheDocument();
      }
      expect(screen.getByRole('tab', { name: 'Patterns' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByTestId('stats-panel-progress')).not.toBeVisible();

      // Back and forth: the data is kept, not fetched again.
      await userEvent.click(screen.getByRole('tab', { name: 'Progress' }));
      expect(screen.getByTestId('stats-panel-progress')).toBeVisible();
      expect(screen.queryByTestId('stats-panel-patterns')).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('tab', { name: 'Patterns' }));
      expect(screen.getByTestId('pattern-kanji')).toBeInTheDocument();
      expect(urls(fetchMock)).toEqual(['/api/stats/overview', '/api/profile', '/api/stats/patterns']);
    });

    it('an unsaved profile edit survives a look at the patterns', async () => {
      vi.stubGlobal('fetch', vi.fn()
        .mockResolvedValueOnce(ok(baseOverview)).mockResolvedValueOnce(ok(baseProfile))
        .mockResolvedValueOnce(ok(basePatterns)));

      render(<StatsScreen onBack={() => {}} />);
      await screen.findByTestId('stats-screen');
      fireEvent.change(screen.getByLabelText('Daily goal'), { target: { value: '35' } });
      await userEvent.click(screen.getByRole('tab', { name: 'Patterns' }));
      await screen.findByTestId('pattern-kanji');
      await userEvent.click(screen.getByRole('tab', { name: 'Progress' }));
      expect(screen.getByLabelText('Daily goal')).toHaveValue(35);
    });

    it('a failed patterns fetch stays inside the tab, and Retry fetches again', async () => {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(ok(baseOverview)).mockResolvedValueOnce(ok(baseProfile))
        .mockResolvedValueOnce(failResponse(500))
        .mockResolvedValueOnce(ok(basePatterns));
      vi.stubGlobal('fetch', fetchMock);

      render(<StatsScreen onBack={() => {}} />);
      await screen.findByTestId('stats-screen');
      await userEvent.click(screen.getByRole('tab', { name: 'Patterns' }));

      expect(await screen.findByTestId('patterns-error')).toHaveTextContent('Could not load the patterns');
      // The screen is still the stats screen, and Progress still works.
      expect(screen.getByTestId('stats-screen')).toBeInTheDocument();
      expect(screen.queryByTestId('db-error')).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(await screen.findByTestId('pattern-kanji')).toBeInTheDocument();
      // Retry is gone with the error; focus is on the tab, not lost to the page.
      expect(screen.getByRole('tab', { name: 'Patterns' })).toHaveFocus();
      expect(urls(fetchMock).filter((u) => u === '/api/stats/patterns')).toHaveLength(2);
    });

    it('a body that is not the patterns shape is an error, not a crash', async () => {
      vi.stubGlobal('fetch', vi.fn()
        .mockResolvedValueOnce(ok(baseOverview)).mockResolvedValueOnce(ok(baseProfile))
        .mockResolvedValueOnce(ok({ nope: true })));

      render(<StatsScreen onBack={() => {}} />);
      await screen.findByTestId('stats-screen');
      await userEvent.click(screen.getByRole('tab', { name: 'Patterns' }));
      expect(await screen.findByTestId('patterns-error')).toBeInTheDocument();
    });

    it('arrow keys move between the tabs', async () => {
      vi.stubGlobal('fetch', vi.fn()
        .mockResolvedValueOnce(ok(baseOverview)).mockResolvedValueOnce(ok(baseProfile))
        .mockResolvedValueOnce(ok(basePatterns)));

      render(<StatsScreen onBack={() => {}} />);
      await screen.findByTestId('stats-screen');
      screen.getByRole('tab', { name: 'Progress' }).focus();
      await userEvent.keyboard('{ArrowRight}');
      expect(screen.getByRole('tab', { name: 'Patterns' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('tab', { name: 'Patterns' })).toHaveFocus();
      await screen.findByTestId('pattern-kanji');
      await userEvent.keyboard('{ArrowLeft}');
      expect(screen.getByRole('tab', { name: 'Progress' })).toHaveAttribute('aria-selected', 'true');
    });
  });

  /** Kana phase 4 design §2.1: the kana chart's tab, always there. */
  describe('the Kana tab', () => {
    const urls = (fetchMock: ReturnType<typeof vi.fn>): string[] => fetchMock.mock.calls.map((call) => String(call[0]));
    const chart = {
      hiragana: [{ id: 'kana-h-a', glyph: 'あ', sound: 'a', state: 'solid', medianMs: 800, clears: 5 }],
      katakana: [],
      speedBarMs: 1_500,
      medianClears: 10,
    };

    it('is there, fetches the chart the first time it is opened, and keeps it', async () => {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(ok(baseOverview)).mockResolvedValueOnce(ok(baseProfile))
        .mockResolvedValueOnce(ok(chart));
      vi.stubGlobal('fetch', fetchMock);

      render(<StatsScreen onBack={() => {}} />);
      await screen.findByTestId('stats-screen');
      expect(urls(fetchMock)).toEqual(['/api/stats/overview', '/api/profile']);
      await userEvent.click(screen.getByRole('tab', { name: 'Kana' }));
      expect(await screen.findByTestId('kana-cell-kana-h-a')).toHaveTextContent('0.8 s');
      expect(screen.getByTestId('stats-panel-progress')).not.toBeVisible();

      await userEvent.click(screen.getByRole('tab', { name: 'Progress' }));
      await userEvent.click(screen.getByRole('tab', { name: 'Kana' }));
      expect(screen.getByTestId('kana-cell-kana-h-a')).toBeInTheDocument();
      expect(urls(fetchMock)).toEqual(['/api/stats/overview', '/api/profile', '/api/stats/kana']);
    });

    it('a failed fetch stays inside the tab, and Retry fetches again', async () => {
      vi.stubGlobal('fetch', vi.fn()
        .mockResolvedValueOnce(ok(baseOverview)).mockResolvedValueOnce(ok(baseProfile))
        .mockResolvedValueOnce(failResponse(500))
        .mockResolvedValueOnce(ok(chart)));

      render(<StatsScreen onBack={() => {}} />);
      await screen.findByTestId('stats-screen');
      await userEvent.click(screen.getByRole('tab', { name: 'Kana' }));
      expect(await screen.findByTestId('kana-error')).toHaveTextContent('Could not load the kana chart');
      await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(await screen.findByTestId('kana-cell-kana-h-a')).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Kana' })).toHaveFocus();
    });

    it('the arrow keys wrap from Kana to Progress', async () => {
      vi.stubGlobal('fetch', vi.fn()
        .mockResolvedValueOnce(ok(baseOverview)).mockResolvedValueOnce(ok(baseProfile))
        .mockResolvedValueOnce(ok(chart)));

      render(<StatsScreen onBack={() => {}} />);
      await screen.findByTestId('stats-screen');
      screen.getByRole('tab', { name: 'Progress' }).focus();
      await userEvent.keyboard('{ArrowLeft}');
      expect(screen.getByRole('tab', { name: 'Kana' })).toHaveAttribute('aria-selected', 'true');
      await screen.findByTestId('kana-cell-kana-h-a');
      await userEvent.keyboard('{ArrowRight}');
      expect(screen.getByRole('tab', { name: 'Progress' })).toHaveAttribute('aria-selected', 'true');
    });
  });
});
