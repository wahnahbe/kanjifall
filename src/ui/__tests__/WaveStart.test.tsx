// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSettingsCache, updateSettings } from '../../data/settings';
import { MOTION } from '../../design/motion';

vi.mock('../../audio/sfx', () => ({ sfx: { waveBeat: vi.fn() } }));
import { sfx } from '../../audio/sfx';
import { WaveStart } from '../WaveStart';

describe('WaveStart (second-pass spec §4.5)', () => {
  beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); resetSettingsCache(); vi.mocked(sfx.waveBeat).mockClear(); });
  afterEach(() => { vi.useRealTimers(); localStorage.clear(); resetSettingsCache(); });

  it('shows the wave number at centre and calls onDone exactly once after --duration-beat', () => {
    const onDone = vi.fn();
    render(<WaveStart wave={3} onDone={onDone} />);
    expect(screen.getByTestId('wave-start')).toHaveTextContent('第3波');
    expect(screen.getByTestId('wave-start').dataset.beat).toBe('centre');
    act(() => vi.advanceTimersByTime(MOTION.beatMs - 1));
    expect(onDone).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onDone).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(MOTION.beatMs));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('at reduced it fades at centre with no light sweep', () => {
    updateSettings({ effects: 'reduced' });
    render(<WaveStart wave={2} onDone={() => {}} />);
    expect(screen.getByTestId('wave-start').dataset.beat).toBe('fade');
  });

  it('at off the number is state only: nothing renders and onDone fires at once', () => {
    updateSettings({ effects: 'off' });
    const onDone = vi.fn();
    render(<WaveStart wave={2} onDone={onDone} />);
    expect(screen.queryByTestId('wave-start')).toBeNull();
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  describe('its voice (ink-sound spec §3.4)', () => {
    it('plays once as the beat begins, and not again while it runs', () => {
      const { rerender } = render(<WaveStart wave={3} onDone={() => {}} />);
      expect(sfx.waveBeat).toHaveBeenCalledTimes(1);
      rerender(<WaveStart wave={3} onDone={() => {}} />); // a new onDone restarts the timer, not the voice
      act(() => vi.advanceTimersByTime(MOTION.beatMs));
      expect(sfx.waveBeat).toHaveBeenCalledTimes(1);
    });

    it('plays at reduced, where the header still fades in at centre', () => {
      updateSettings({ effects: 'reduced' });
      render(<WaveStart wave={2} onDone={() => {}} />);
      expect(sfx.waveBeat).toHaveBeenCalledTimes(1);
    });

    it('does not play at off: there is no beat there to voice', () => {
      updateSettings({ effects: 'off' });
      render(<WaveStart wave={2} onDone={() => {}} />);
      expect(sfx.waveBeat).not.toHaveBeenCalled();
    });

    it('each beat has its own', () => {
      const first = render(<WaveStart wave={1} onDone={() => {}} />);
      first.unmount();
      render(<WaveStart wave={2} onDone={() => {}} />);
      expect(sfx.waveBeat).toHaveBeenCalledTimes(2);
    });
  });

  it('does not fire after unmount', () => {
    const onDone = vi.fn();
    const { unmount } = render(<WaveStart wave={1} onDone={onDone} />);
    unmount();
    act(() => vi.advanceTimersByTime(MOTION.beatMs * 2));
    expect(onDone).not.toHaveBeenCalled();
  });
});
