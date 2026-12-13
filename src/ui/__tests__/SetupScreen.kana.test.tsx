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
import { BASE_KANA_GLYPHS } from '../../kanaReview';
import { refreshKanaSolid, resetKanaSolid } from '../../romajiHelp';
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


/** Kana phase 5 design §2 and §3: kana by ear, and Both scripts. */
describe('reviews of met kana in the chooser', () => {
  beforeEach(() => { localStorage.clear(); resetSettingsCache(); resetKanaSolid(); });
  afterEach(() => {
    localStorage.clear(); resetSettingsCache(); resetKanaSolid();
    vi.mocked(fetchRunPlan).mockClear(); vi.unstubAllGlobals();
  });
  const planWith = (seen: string[]) => ({
    newCardIds: [], seenCards: seen.map((id) => ({ id, weight: 1 })), runBudget: 0, perWaveNewCap: 0, tiers: [],
  });
  const setSolid = async (glyphs: readonly string[]) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({ solid: glyphs }) }));
    await refreshKanaSolid();
  };

  it('offers the word pools and then each script in Listening, and never Both scripts', () => {
    renderSetup();
    fireEvent.click(screen.getByTestId('mode-listening'));
    const pools = screen.getAllByTestId(/^pool-[a-z0-9-]+$/).map((el) => el.getAttribute('data-testid'));
    expect(pools).toEqual(['pool-n5', 'pool-n4', 'pool-n3', 'pool-n2', 'pool-mixed', 'pool-hiragana', 'pool-katakana']);
  });

  it('holds a listening run on a kana pool until a kana of the script is met', async () => {
    vi.mocked(fetchRunPlan).mockResolvedValueOnce(planWith([]));
    renderSetup();
    fireEvent.click(screen.getByTestId('mode-listening'));
    vi.mocked(fetchRunPlan).mockResolvedValueOnce(planWith([]));
    fireEvent.click(screen.getByTestId('pool-hiragana'));
    await waitFor(() => expect(fetchRunPlan).toHaveBeenLastCalledWith('hiragana', 'listening'));
    expect(await screen.findByTestId('kana-review-availability')).toHaveTextContent('Meet some hiragana in Kana mode first.');
    expect(screen.getByTestId('begin-button')).toBeDisabled();
  });

  it('begins a listening run on the met kana', async () => {
    const onBegin = vi.fn();
    renderSetup(onBegin);
    const met = planWith(['kana-k-a', 'kana-k-i', 'kana-k-u']);
    vi.mocked(fetchRunPlan).mockResolvedValueOnce(met).mockResolvedValueOnce(met).mockResolvedValueOnce(met);
    fireEvent.click(screen.getByTestId('mode-listening'));
    fireEvent.click(screen.getByTestId('pool-katakana'));
    expect(await screen.findByText('The 3 katakana you have met, said aloud. Nothing new is taught.')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('begin-button'));
    expect(onBegin).toHaveBeenCalledWith('listening', 'katakana');
  });

  it('keeps a kana pool when Kana mode is swapped for Listening', () => {
    renderSetup(() => {}, 'kana');
    fireEvent.click(screen.getByTestId('pool-katakana'));
    fireEvent.click(screen.getByTestId('mode-listening'));
    expect(screen.getByTestId('pool-katakana')).toHaveClass('selected');
  });

  it('holds Both scripts until both base sets are solid, saying how many are', async () => {
    await setSolid(BASE_KANA_GLYPHS.slice(0, 50));
    renderSetup(() => {}, 'kana');
    fireEvent.click(screen.getByTestId('pool-kana-mix'));
    expect(screen.getByTestId('pool-kana-mix')).toHaveTextContent('Both scripts');
    expect(await screen.findByTestId('kana-review-availability'))
      .toHaveTextContent("Opens when both scripts' first ten rows are solid: 50 of 92 are.");
    expect(screen.getByTestId('begin-button')).toBeDisabled();
    expect(screen.queryByTestId('placement-button')).toBeNull();
  });

  it('begins Both scripts once they are', async () => {
    await setSolid(BASE_KANA_GLYPHS);
    const onBegin = vi.fn();
    renderSetup(onBegin, 'kana');
    fireEvent.click(screen.getByTestId('pool-kana-mix'));
    expect(await screen.findByTestId('kana-review-availability')).toHaveTextContent('The 92 base kana of both scripts');
    fireEvent.click(screen.getByTestId('begin-button'));
    expect(onBegin).toHaveBeenCalledWith('kana', 'kana-mix');
  });

  it('goes to Hiragana when Listening is chosen on Both scripts', () => {
    renderSetup(() => {}, 'kana');
    fireEvent.click(screen.getByTestId('pool-kana-mix'));
    fireEvent.click(screen.getByTestId('mode-listening'));
    expect(screen.getByTestId('pool-n5')).toHaveClass('selected');
  });
});
