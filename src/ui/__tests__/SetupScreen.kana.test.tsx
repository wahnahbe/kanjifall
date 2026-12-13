// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSettingsCache } from '../../data/settings';

vi.mock('../../data/listsClient', () => ({
  fetchLists: vi.fn().mockResolvedValue([{ id: 7, name: 'Mine', cardCount: 3, silent: 0 }]),
}));
vi.mock('../../data/planClient', () => ({
  fetchRunPlan: vi.fn().mockResolvedValue({
    newCardIds: [], seenCards: [], runBudget: 0,
    tiers: [{ level: 'hiragana', index: 3, totalTiers: 21, size: 5, solid: 2, amnestied: 0, unreachable: 0 }],
  }),
}));
vi.mock('../screens/titleFloor', () => ({ titleFloorUrl: () => 'title-floor-sentinel.svg' }));

import { fetchRunPlan } from '../../data/planClient';
import type { GameMode } from '../../engine/types';
import { SetupScreen } from '../screens/SetupScreen';

/** Kana phase 1 design §2.3: kana mode and the kana pools go together. */
function renderSetup(onBegin: (mode: GameMode, pool: string) => void = () => {}, initialMode?: GameMode) {
  return render(
    <SetupScreen
      loading={false} error={null} onBegin={onBegin} onBack={() => {}} onImport={() => {}}
      initialListSelection={null} initialMode={initialMode}
    />,
  );
}

describe('the run chooser in kana mode', () => {
  beforeEach(() => { localStorage.clear(); resetSettingsCache(); });
  afterEach(() => { localStorage.clear(); resetSettingsCache(); vi.mocked(fetchRunPlan).mockClear(); });

  it('offers Kana as a mode', () => {
    renderSetup();
    expect(screen.getByTestId('mode-kana')).toHaveTextContent('Kana');
  });

  it('swaps the pools for Hiragana alone, hides the lists, and begins a Hiragana kana run', async () => {
    const onBegin = vi.fn();
    renderSetup(onBegin);
    await screen.findByTestId('pool-list-7');
    fireEvent.click(screen.getByTestId('mode-kana'));
    expect(screen.getByTestId('pool-hiragana')).toHaveClass('selected');
    expect(screen.queryByTestId('pool-n5')).toBeNull();
    expect(screen.getByTestId('pool-katakana')).not.toHaveClass('selected');
    const kanaPools = screen.getAllByTestId(/^pool-(hiragana|katakana)$/).map((el) => el.getAttribute('data-testid'));
    expect(kanaPools).toEqual(['pool-hiragana', 'pool-katakana']); // Hiragana first (phase 2 design §2)
    expect(screen.queryByTestId('list-row')).toBeNull();
    expect(screen.queryByTestId('import-button')).toBeNull();
    fireEvent.click(screen.getByTestId('begin-button'));
    expect(onBegin).toHaveBeenCalledWith('kana', 'hiragana');
  });

  it('asks for the Hiragana plan in kana mode and prints its row', async () => {
    renderSetup();
    fireEvent.click(screen.getByTestId('mode-kana'));
    await waitFor(() => expect(fetchRunPlan).toHaveBeenLastCalledWith('hiragana', 'kana'));
    expect(await screen.findByTestId('tier-progress')).toHaveTextContent('Hiragana · Row 3 of 21 — 2/5 solid');
  });

  it('begins a Katakana kana run when Katakana is chosen', () => {
    const onBegin = vi.fn();
    renderSetup(onBegin);
    fireEvent.click(screen.getByTestId('mode-kana'));
    fireEvent.click(screen.getByTestId('pool-katakana'));
    fireEvent.click(screen.getByTestId('begin-button'));
    expect(onBegin).toHaveBeenCalledWith('kana', 'katakana');
  });

  it('goes back to N5 when another mode is chosen', () => {
    renderSetup();
    fireEvent.click(screen.getByTestId('mode-kana'));
    fireEvent.click(screen.getByTestId('mode-reading'));
    expect(screen.getByTestId('pool-n5')).toHaveClass('selected');
    expect(screen.queryByTestId('pool-hiragana')).toBeNull();
  });

  it('opens on Hiragana when sent back on kana mode', () => {
    const onBegin = vi.fn();
    renderSetup(onBegin, 'kana');
    expect(screen.getByTestId('pool-hiragana')).toHaveClass('selected');
    fireEvent.click(screen.getByTestId('begin-button'));
    expect(onBegin).toHaveBeenCalledWith('kana', 'hiragana');
  });
});

/** Kana phase 3 design §3. */
describe('the Placement button', () => {
  const renderWithPlacement = (onPlacement: (script: string) => void) =>
    render(
      <SetupScreen
        loading={false} error={null} onBegin={() => {}} onBack={() => {}} onImport={() => {}}
        initialListSelection={null} initialMode="kana" onPlacement={onPlacement}
      />,
    );

  it("offers the selected kana pool's placement wave, any time", () => {
    const onPlacement = vi.fn();
    renderWithPlacement(onPlacement);
    expect(screen.getByTestId('placement-button')).toHaveTextContent('Already read Hiragana? Prove it in one wave');
    fireEvent.click(screen.getByTestId('placement-button'));
    expect(onPlacement).toHaveBeenLastCalledWith('hiragana');
    fireEvent.click(screen.getByTestId('pool-katakana'));
    expect(screen.getByTestId('placement-button')).toHaveTextContent('Already read Katakana?');
    fireEvent.click(screen.getByTestId('placement-button'));
    expect(onPlacement).toHaveBeenLastCalledWith('katakana');
  });

  it('is not offered outside kana mode', () => {
    renderWithPlacement(vi.fn());
    fireEvent.click(screen.getByTestId('mode-reading'));
    expect(screen.queryByTestId('placement-button')).toBeNull();
  });
});

