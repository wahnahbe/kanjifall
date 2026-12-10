// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DAILY_OFFLINE } from '../../daily';
import { resetSettingsCache, updateSettings } from '../../data/settings';
import type { Daily } from '../../shared/daily';
import { TitleScreen } from '../screens/TitleScreen';

const daily = (over: Partial<Daily> = {}): Daily => ({
  date: '2026-12-09', pool: 'daily:2026-12-09', mode: 'reading', seed: 7, available: true,
  wordCount: 15, eligible: 40, cards: [{ id: 'a', owned: false }], tries: 0, best: null, completed: false, ...over,
});

/** /api/daily answers `body` (null: the server is not there); every other
 *  request fails, as with no server at all. */
let body: Daily | null;
function stubFetch() {
  const fetchMock = vi.fn((url: string) => (String(url) === '/api/daily' && body !== null
    ? Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) } as Response)
    : Promise.reject(new Error('offline'))));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
const dailyCalls = (fetchMock: ReturnType<typeof stubFetch>) =>
  fetchMock.mock.calls.filter(([u]) => String(u) === '/api/daily').length;

const noop = () => {};
function renderTitle(props: Partial<Parameters<typeof TitleScreen>[0]> = {}) {
  return render(<TitleScreen onStart={noop} onStats={noop} onSettings={noop} onDaily={noop} {...props} />);
}

beforeEach(() => {
  localStorage.clear();
  resetSettingsCache();
  body = daily();
});
afterEach(() => {
  vi.unstubAllGlobals();
  resetSettingsCache();
});

describe('TitleScreen: the daily challenge entry', () => {
  it("says today's is waiting, marks the entry, and starts it when pressed", async () => {
    stubFetch();
    const onDaily = vi.fn();
    renderTitle({ onDaily });
    const line = screen.getByTestId('title-daily');
    await waitFor(() => expect(line).toHaveTextContent("Daily challenge · Reading · today's is waiting"));
    const button = screen.getByTestId('daily-button');
    expect(button).toBeEnabled();
    expect(button).toHaveAttribute('data-waiting');
    expect(line).toHaveAttribute('data-waiting');
    await userEvent.click(button);
    expect(onDaily).toHaveBeenCalledTimes(1);
  });

  it("shows today's best and tries once it has been played, and the entry is no longer marked", async () => {
    body = daily({ tries: 3, best: 1240, completed: true, mode: 'recall' });
    stubFetch();
    renderTitle();
    const line = screen.getByTestId('title-daily');
    await waitFor(() => expect(line).toHaveTextContent('Daily challenge · Recall · best 1240 in 3 tries · completed'));
    expect(screen.getByTestId('daily-button')).toBeEnabled();
    expect(screen.getByTestId('daily-button')).not.toHaveAttribute('data-waiting');
    expect(line).not.toHaveAttribute('data-waiting');
  });

  it('is off, with the reason in a plain sentence, when too few words have been met', async () => {
    body = daily({ available: false, eligible: 7, cards: [] });
    stubFetch();
    renderTitle();
    await waitFor(() => expect(screen.getByTestId('title-daily'))
      .toHaveTextContent('Daily challenge: needs 15 kanji words you met before today. You have 7.'));
    expect(screen.getByTestId('daily-button')).toBeDisabled();
    expect(screen.getByTestId('daily-button')).not.toHaveAttribute('data-waiting');
  });

  it('is off and says the server is not answering when it is not; Start is untouched', async () => {
    body = null;
    const fetchMock = stubFetch();
    renderTitle();
    await waitFor(() => expect(screen.getByTestId('title-daily')).toHaveTextContent(DAILY_OFFLINE));
    expect(dailyCalls(fetchMock)).toBe(1);
    expect(screen.getByTestId('daily-button')).toBeDisabled();
    expect(screen.getByTestId('start-button')).toBeEnabled();
  });

  it('holds its place and is off until the server has answered', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})));
    renderTitle();
    expect(screen.getByTestId('title-daily').textContent).toBe(' ');
    expect(screen.getByTestId('daily-button')).toBeDisabled();
  });

  it('asks again when the window is looked at, so a new day replaces the old', async () => {
    body = daily({ tries: 2, best: 900 });
    const fetchMock = stubFetch();
    renderTitle();
    await waitFor(() => expect(screen.getByTestId('title-daily')).toHaveTextContent('best 900 in 2 tries'));
    body = daily({ date: '2026-12-10', pool: 'daily:2026-12-10', mode: 'recall' });
    fireEvent.focus(window);
    await waitFor(() => expect(screen.getByTestId('title-daily'))
      .toHaveTextContent("Daily challenge · Recall · today's is waiting"));
    expect(dailyCalls(fetchMock)).toBe(2);
    expect(screen.getByTestId('daily-button')).toHaveAttribute('data-waiting');
  });

  it('while a press is being answered the entry is off and says so; a reason it failed takes the line', async () => {
    stubFetch();
    const { rerender } = renderTitle({ dailyLoading: true });
    await waitFor(() => expect(screen.getByTestId('title-daily')).toHaveTextContent("today's is waiting"));
    expect(screen.getByTestId('daily-button')).toBeDisabled();
    expect(screen.getByTestId('daily-button')).toHaveTextContent('Loading…');
    rerender(<TitleScreen onStart={noop} onStats={noop} onSettings={noop} onDaily={noop} dailyError="It could not start." />);
    expect(screen.getByTestId('title-daily')).toHaveTextContent('It could not start.');
    expect(screen.getByTestId('daily-button')).toHaveTextContent('Daily');
  });

  it('says the same in words at every effects level', async () => {
    for (const effects of ['full', 'reduced', 'off'] as const) {
      updateSettings({ effects });
      stubFetch();
      const { unmount } = renderTitle();
      await waitFor(() => expect(screen.getByTestId('title-daily'))
        .toHaveTextContent("Daily challenge · Reading · today's is waiting"));
      expect(screen.getByTestId('daily-button')).toBeEnabled();
      unmount();
    }
  });

  it('the fourth band button has its place in the stagger, and the mark is colour from a token', () => {
    const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).toMatch(/\.title-band > button:nth-child\(4\) \{ animation-delay:/);
    expect(css).toMatch(/\.title-daily\[data-waiting\] \{ color: var\(--color-accent\); \}/);
    expect(css).toMatch(/\.title-band > button\[data-waiting\]:not\(:disabled\) \{ color: var\(--color-accent\); \}/);
  });
});
