// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Today } from '../../shared/api';

const today = vi.hoisted(() => ({ value: null as Today | null }));
vi.mock('../../data/todayClient', () => ({ fetchToday: vi.fn(async () => today.value) }));
vi.mock('../../data/dailyClient', () => ({ fetchDaily: vi.fn(async () => null) }));
vi.mock('../../romajiHelp', async (actual) => ({
  ...(await actual<typeof import('../../romajiHelp')>()),
  refreshKanaSolid: vi.fn(async () => {}),
}));
vi.mock('../screens/titleFloor', () => ({ titleFloorUrl: () => 'floor.svg' }));

import { getSettings, resetSettingsCache, updateSettings } from '../../data/settings';
import { refreshKanaSolid } from '../../romajiHelp';
import { TitleScreen } from '../screens/TitleScreen';

const todayWith = (runs: number | undefined, readingRuns = 0): Today =>
  ({ newWords: 0, dailyWordGoal: 20, streakDays: 0, playedToday: false, runs, readingRuns });

function renderTitle(onKanaStart = vi.fn()) {
  render(<TitleScreen onStart={vi.fn()} onStats={vi.fn()} onSettings={vi.fn()} onKanaStart={onKanaStart} />);
  return onKanaStart;
}

/** Kana PRD R16, kana phase 1 design §6.1 and §7. */
describe('the first-run question', () => {
  beforeEach(() => { localStorage.clear(); resetSettingsCache(); });
  afterEach(() => { localStorage.clear(); resetSettingsCache(); today.value = null; });

  it('is asked on a database with no runs and no answer stored', async () => {
    today.value = todayWith(0);
    renderTitle();
    expect(await screen.findByTestId('kana-question')).toHaveTextContent('Can you read hiragana?');
    expect(screen.getByTestId('kana-question')).toHaveTextContent('N No');
    expect(screen.getByTestId('kana-question')).toHaveTextContent('Esc: skip');
  });

  it('is not asked on a database with a run', async () => {
    today.value = todayWith(1);
    renderTitle();
    await waitFor(() => expect(getSettings().romajiHelp).toBe('auto'));
    expect(screen.queryByTestId('kana-question')).toBeNull();
  });

  it('is not asked once answered', async () => {
    today.value = todayWith(0);
    updateSettings({ kanaAnswer: 'yes' });
    renderTitle();
    await waitFor(() => expect(getSettings().romajiHelp).toBe('auto'));
    expect(screen.queryByTestId('kana-question')).toBeNull();
  });

  it('is not asked with the server down, and romaji help stays undecided', async () => {
    today.value = null;
    renderTitle();
    await waitFor(() => expect(refreshKanaSolid).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByTestId('kana-question')).toBeNull();
    expect(getSettings().romajiHelp).toBeUndefined();
  });

  it('N stores No, sets romaji help to Auto, and starts a Hiragana kana run', async () => {
    today.value = todayWith(0);
    const onKanaStart = renderTitle();
    await screen.findByTestId('kana-question');
    await userEvent.keyboard('n');
    expect(getSettings()).toMatchObject({ kanaAnswer: 'no', romajiHelp: 'auto' });
    expect(onKanaStart).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('kana-question')).toBeNull();
  });

  it('L starts a Hiragana placement wave, and is stored as A little (phase 3 design §3)', async () => {
    today.value = todayWith(0);
    const onKanaStart = vi.fn();
    const onKanaPlacement = vi.fn();
    render(<TitleScreen onStart={vi.fn()} onStats={vi.fn()} onSettings={vi.fn()} onKanaStart={onKanaStart} onKanaPlacement={onKanaPlacement} />);
    await screen.findByTestId('kana-question');
    await userEvent.keyboard('l');
    expect(getSettings()).toMatchObject({ kanaAnswer: 'little', romajiHelp: 'auto' });
    expect(onKanaPlacement).toHaveBeenCalledTimes(1);
    expect(onKanaStart).not.toHaveBeenCalled();
  });

  it('Y and Esc ask "And katakana?" next (phase 2 design §6)', async () => {
    for (const key of ['y', '{Escape}']) {
      localStorage.clear();
      resetSettingsCache();
      today.value = todayWith(0);
      renderTitle();
      await screen.findByTestId('kana-question');
      await userEvent.keyboard(key);
      expect(screen.getByTestId('kana-question')).toHaveTextContent('And katakana?');
      expect(getSettings().kanaAnswer).toBeUndefined(); // nothing stored until it is answered
      cleanup(); // unmount: the overlay left waiting must not hear the next key
    }
  });

  it('Yes then Y or Esc store both Yes, set romaji help to Off, and leave the title as it is', async () => {
    for (const key of ['y', '{Escape}']) {
      localStorage.clear();
      resetSettingsCache();
      today.value = todayWith(0);
      const onKanaStart = renderTitle();
      await screen.findByTestId('kana-question');
      await userEvent.keyboard('y');
      await userEvent.keyboard(key);
      expect(getSettings()).toMatchObject({ kanaAnswer: 'yes', katakanaAnswer: 'yes', romajiHelp: 'off' });
      expect(onKanaStart).not.toHaveBeenCalled();
      expect(screen.queryByTestId('kana-question')).toBeNull();
      document.body.innerHTML = '';
    }
  });

  it('Yes then N stores katakana No, sets romaji help to Auto, and starts no run', async () => {
    today.value = todayWith(0);
    const onKanaStart = renderTitle();
    await screen.findByTestId('kana-question');
    await userEvent.keyboard('y');
    await userEvent.keyboard('n');
    expect(getSettings()).toMatchObject({ kanaAnswer: 'yes', katakanaAnswer: 'no', romajiHelp: 'auto' });
    expect(onKanaStart).not.toHaveBeenCalled();
    expect(screen.queryByTestId('kana-question')).toBeNull();
  });

  it('asks "And katakana?" after a click on Yes, and takes its answer by click', async () => {
    today.value = todayWith(0);
    renderTitle();
    fireEvent.click(await screen.findByTestId('kana-answer-yes'));
    fireEvent.click(screen.getByTestId('katakana-answer-no'));
    expect(getSettings()).toMatchObject({ kanaAnswer: 'yes', katakanaAnswer: 'no' });
  });

  it('can be answered with a click', async () => {
    today.value = todayWith(0);
    const onKanaStart = renderTitle();
    fireEvent.click(await screen.findByTestId('kana-answer-no'));
    expect(onKanaStart).toHaveBeenCalledTimes(1);
  });
});

describe("romaji help's default", () => {
  beforeEach(() => { localStorage.clear(); resetSettingsCache(); });
  afterEach(() => { localStorage.clear(); resetSettingsCache(); today.value = null; });

  it('is Off for a database with 50 Reading runs, so the owner sees no change', async () => {
    today.value = todayWith(80, 50);
    renderTitle();
    await waitFor(() => expect(getSettings().romajiHelp).toBe('off'));
  });

  it('is decided once: a choice already made is kept', async () => {
    updateSettings({ romajiHelp: 'always' });
    today.value = todayWith(80, 50);
    renderTitle();
    await waitFor(() => expect(refreshKanaSolid).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(getSettings().romajiHelp).toBe('always');
  });
});
