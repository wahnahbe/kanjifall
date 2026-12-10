// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { EngineSnapshot } from '../../engine/types';
import { GameScreen } from '../screens/GameScreen';

const base: EngineSnapshot = {
  status: 'playing', mode: 'reading', score: 0, lives: 3, wave: 2, combo: 0, maxCombo: 0,
  kills: 0, wrongSubmits: 0, bufferKana: '', bufferRomaji: '',
  lockedIds: [], missed: [], timeMs: 0, maxWaves: 0, cleared: false,
};

const noop = () => {};

function renderWith(status: EngineSnapshot['status'], onUnpause = noop, onEndRun = noop) {
  return render(
    <GameScreen
      snapshot={{ ...base, status }}
      hostRef={{ current: null }}
      introCards={[]}
      planNotice={null}
      revengePool={[]} tierAdvance={null}
      onIntroduced={noop}
      onIntroComplete={noop}
      onUnpause={onUnpause}
      onEndRun={onEndRun}
      onRevenge={noop}
      onPlayAgain={noop}
      onTitle={noop}
    />,
  );
}

describe('GameScreen pause overlay', () => {
  it('is absent while playing', () => {
    renderWith('playing');
    expect(screen.queryByTestId('pause')).toBeNull();
    expect(screen.getByTestId('game-screen')).not.toHaveAttribute('data-paused');
  });

  it('shows while paused, marks the screen so the words are hidden, and focuses Resume', () => {
    renderWith('paused');
    expect(screen.getByTestId('pause')).toBeInTheDocument();
    expect(screen.getByTestId('game-screen')).toHaveAttribute('data-paused');
    expect(screen.getByTestId('resume-button')).toHaveFocus();
  });

  it('Resume and End run call their handlers', async () => {
    const onUnpause = vi.fn();
    const onEndRun = vi.fn();
    renderWith('paused', onUnpause, onEndRun);
    await userEvent.click(screen.getByTestId('resume-button'));
    await userEvent.click(screen.getByTestId('end-run-button'));
    expect(onUnpause).toHaveBeenCalledTimes(1);
    expect(onEndRun).toHaveBeenCalledTimes(1);
  });
});
