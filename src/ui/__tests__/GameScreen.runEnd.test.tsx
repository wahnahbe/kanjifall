// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSettingsCache, updateSettings } from '../../data/settings';
import type { EngineSnapshot } from '../../engine/types';
import { RUN_END_BEAT_MS, RUN_END_MIN_MS } from '../../render/inkFlipbook';

vi.mock('../../audio/sfx', () => ({
  sfx: { tierFanfare: vi.fn(), ceremonyChime: vi.fn(), waveBeat: vi.fn() },
}));
import { GameScreen } from '../screens/GameScreen';

const playing: EngineSnapshot = {
  status: 'playing', mode: 'reading', score: 40, lives: 1, wave: 3, combo: 0, maxCombo: 2,
  kills: 4, wrongSubmits: 0, bufferKana: '', bufferRomaji: '', lockedIds: [], missed: [], timeMs: 0,
  maxWaves: 0, cleared: false,
};
const lost: EngineSnapshot = { ...playing, status: 'gameOver', lives: 0 };
const clearedRun: EngineSnapshot = { ...playing, status: 'gameOver', wave: 5, maxWaves: 5, cleared: true };

const onPlayAgain = vi.fn();
function gameScreen(snapshot: EngineSnapshot) {
  return (
    <GameScreen
      snapshot={snapshot} hostRef={{ current: null }} introCards={[]} planNotice={null} revengePool={[]} tierAdvance={null}
      onIntroduced={() => {}} onIntroComplete={() => {}} onRevenge={() => {}} onPlayAgain={onPlayAgain} onTitle={() => {}}
    />
  );
}
const results = () => screen.queryByTestId('results');
const beatHeld = () => screen.getByTestId('game-screen').hasAttribute('data-run-end-beat');
const fieldHidden = () => screen.getByTestId('game-screen').hasAttribute('data-results');
const press = (key: string, init: KeyboardEventInit = {}) =>
  act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, ...init })); });

describe('GameScreen: the game-over beat (PRD R16, ink-moments spec §5)', () => {
  beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); resetSettingsCache(); onPlayAgain.mockClear(); });
  afterEach(() => { vi.useRealTimers(); localStorage.clear(); resetSettingsCache(); });

  it.each(['full', 'reduced'] as const)('effects=%s: the results wait one beat, then arrive with Play again focused', (effects) => {
    updateSettings({ effects });
    const { rerender } = render(gameScreen(playing));
    rerender(gameScreen(lost));
    expect(results()).toBeNull();
    expect(beatHeld()).toBe(true);
    act(() => vi.advanceTimersByTime(RUN_END_BEAT_MS - 1));
    expect(results()).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(results()).toBeInTheDocument();
    expect(beatHeld()).toBe(false);
    expect(screen.getByRole('button', { name: 'Play again' })).toHaveFocus();
  });

  it('effects=off: no beat, the results are there in the same render as the game over', () => {
    updateSettings({ effects: 'off' });
    const { rerender } = render(gameScreen(playing));
    rerender(gameScreen(lost));
    expect(results()).toBeInTheDocument();
    expect(beatHeld()).toBe(false);
    expect(screen.getByRole('button', { name: 'Play again' })).toHaveFocus();
  });

  it('a cleared run gets the same beat before its results', () => {
    const { rerender } = render(gameScreen(playing));
    rerender(gameScreen(clearedRun));
    expect(results()).toBeNull();
    act(() => vi.advanceTimersByTime(RUN_END_BEAT_MS));
    expect(results()).toHaveTextContent('Revenge complete');
  });

  it('a key pressed during the beat ends it early', () => {
    const { rerender } = render(gameScreen(playing));
    rerender(gameScreen(lost));
    act(() => vi.advanceTimersByTime(RUN_END_MIN_MS + 100));
    expect(results()).toBeNull();
    press('Enter');
    act(() => vi.advanceTimersByTime(0));
    expect(results()).toBeInTheDocument();
    // The key ended the beat and nothing else: it was pressed before there
    // was a button to press.
    expect(onPlayAgain).not.toHaveBeenCalled();
  });

  it('a key already on its way when the last life goes is kept, and ends the beat once the stroke has been seen', () => {
    const { rerender } = render(gameScreen(playing));
    rerender(gameScreen(lost));
    act(() => vi.advanceTimersByTime(40));
    press('u'); // the rest of the word being typed
    press('Enter');
    act(() => vi.advanceTimersByTime(RUN_END_MIN_MS - 41));
    expect(results()).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(results()).toBeInTheDocument();
    expect(onPlayAgain).not.toHaveBeenCalled();
  });

  it('a click ends the beat the same way', () => {
    const { rerender } = render(gameScreen(playing));
    rerender(gameScreen(lost));
    act(() => vi.advanceTimersByTime(RUN_END_MIN_MS));
    act(() => { fireEvent.pointerDown(window); });
    act(() => vi.advanceTimersByTime(0));
    expect(results()).toBeInTheDocument();
  });

  it('a held key repeating and a modifier on its own are not presses', () => {
    const { rerender } = render(gameScreen(playing));
    rerender(gameScreen(lost));
    act(() => vi.advanceTimersByTime(RUN_END_MIN_MS));
    press('Backspace', { repeat: true });
    press('Shift');
    press('Control');
    act(() => vi.advanceTimersByTime(200));
    expect(results()).toBeNull();
    act(() => vi.advanceTimersByTime(RUN_END_BEAT_MS));
    expect(results()).toBeInTheDocument();
  });

  it('the field is hidden under the results, and not before: the beat has the canvas to itself', () => {
    const { rerender } = render(gameScreen(playing));
    expect(fieldHidden()).toBe(false);
    rerender(gameScreen(lost));
    // The ink is playing on the canvas, over the words still in the air.
    expect(beatHeld()).toBe(true);
    expect(fieldHidden()).toBe(false);
    act(() => vi.advanceTimersByTime(RUN_END_BEAT_MS));
    expect(results()).toBeInTheDocument();
    expect(fieldHidden()).toBe(true);
    rerender(gameScreen(playing)); // Play again: the field is back
    expect(fieldHidden()).toBe(false);
  });

  it('effects=off: the field is hidden in the same render as the results', () => {
    updateSettings({ effects: 'off' });
    const { rerender } = render(gameScreen(playing));
    rerender(gameScreen(lost));
    expect(results()).toBeInTheDocument();
    expect(fieldHidden()).toBe(true);
  });

  it('index.css takes the canvas out of sight for the results, as it does for a pause', () => {
    const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).toMatch(/\.game-screen\[data-results\] \.pixi-host canvas\s*\{\s*visibility:\s*hidden;\s*\}/);
    // Nothing hides it while the beat plays.
    expect(css).not.toMatch(/\[data-run-end-beat\][^{]*canvas/);
  });

  it('the next run gets its own beat', () => {
    const { rerender } = render(gameScreen(playing));
    rerender(gameScreen(lost));
    act(() => vi.advanceTimersByTime(RUN_END_BEAT_MS));
    expect(results()).toBeInTheDocument();
    rerender(gameScreen(playing)); // Play again
    expect(results()).toBeNull();
    rerender(gameScreen(lost));
    expect(results()).toBeNull();
    expect(beatHeld()).toBe(true);
    act(() => vi.advanceTimersByTime(RUN_END_BEAT_MS));
    expect(results()).toBeInTheDocument();
  });

  it('a screen mounted on a finished run still holds its beat, and leaves nothing behind when it goes', () => {
    const { unmount } = render(gameScreen(lost));
    expect(results()).toBeNull();
    unmount();
    expect(() => act(() => vi.advanceTimersByTime(RUN_END_BEAT_MS * 2))).not.toThrow();
  });
});
