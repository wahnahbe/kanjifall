// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSettingsCache, updateSettings } from '../../data/settings';
import { BACKDROP_ALPHA, BACKDROPS } from '../../render/inkBackdrop';
import { Atmosphere } from '../Atmosphere';

/** jsdom never loads an image. This stands in for `Image` and lets a test
 *  say how each fetch ends. */
class FakeImage {
  static made: FakeImage[] = [];
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  src = '';
  constructor() { FakeImage.made.push(this); }
}
const settle = async (how: 'load' | 'error'): Promise<void> => {
  await act(async () => {
    for (const image of FakeImage.made) (how === 'load' ? image.onload : image.onerror)?.();
    await Promise.resolve();
  });
};
const requested = (): string[] => FakeImage.made.map((image) => image.src);

describe('the ink-wash backdrop behind the field', () => {
  beforeEach(() => {
    localStorage.clear();
    resetSettingsCache();
    FakeImage.made = [];
    vi.stubGlobal('Image', FakeImage);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
    resetSettingsCache();
  });

  it('shows the level\'s picture once it has loaded, as a mask over a token, inside the atmosphere', async () => {
    render(<Atmosphere scene="game" pool="n4" />);
    expect(screen.queryByTestId('ink-backdrop')).toBeNull(); // nothing until the image is there
    expect(requested()).toEqual([BACKDROPS.n4.image]);
    await settle('load');
    const backdrop = screen.getByTestId('ink-backdrop');
    expect(backdrop.dataset.backdrop).toBe('n4');
    expect(backdrop.style.getPropertyValue('--backdrop-image')).toBe(`url("${BACKDROPS.n4.image}")`);
    expect(backdrop.style.getPropertyValue('--backdrop-alpha')).toBe(String(BACKDROP_ALPHA));
    // No colour of its own: index.css paints the token under the mask.
    expect(backdrop.style.color).toBe('');
    expect(backdrop.style.backgroundColor).toBe('');
    expect(backdrop.closest('.atmosphere-depth')).not.toBeNull();
    expect(screen.getByTestId('atmosphere').getAttribute('aria-hidden')).toBe('true');
  });

  it('fetches only the pool being played, and the open water for a run with no level', async () => {
    const { rerender } = render(<Atmosphere scene="game" pool="n2" />);
    await settle('load');
    expect(requested()).toEqual([BACKDROPS.n2.image]);
    rerender(<Atmosphere scene="game" pool="revenge" />);
    // The old picture is not shown for the new pool while the new one loads.
    expect(screen.queryByTestId('ink-backdrop')).toBeNull();
    await settle('load');
    expect(requested()).toEqual([BACKDROPS.n2.image, BACKDROPS.open.image]);
    expect(screen.getByTestId('ink-backdrop').dataset.backdrop).toBe('open');
  });

  it.each(['title', 'chooser', 'calm'] as const)('is not there, and not fetched, in the %s scene', (scene) => {
    render(<Atmosphere scene={scene} pool="n3" />);
    expect(requested()).toEqual([]);
    expect(screen.queryByTestId('ink-backdrop')).toBeNull();
  });

  it('is not fetched with no run on screen', () => {
    render(<Atmosphere scene="game" />);
    expect(requested()).toEqual([]);
  });

  it('at effects=reduced it is the same picture, dimmed by the atmosphere it sits in', async () => {
    updateSettings({ effects: 'reduced' });
    render(<Atmosphere scene="game" pool="n3" />);
    await settle('load');
    expect(screen.getByTestId('ink-backdrop').style.getPropertyValue('--backdrop-alpha')).toBe(String(BACKDROP_ALPHA));
    expect(screen.getByTestId('atmosphere').style.getPropertyValue('--atmosphere-alpha')).toBe('0.5');
  });

  it('at effects=off there is none, and nothing is fetched for it', async () => {
    updateSettings({ effects: 'off' });
    render(<Atmosphere scene="game" pool="n3" />);
    await settle('load');
    expect(requested()).toEqual([]);
    expect(screen.queryByTestId('ink-backdrop')).toBeNull();
  });

  it('a picture that fails to load costs the picture and nothing else, and is not asked for again', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // n5 is this test's alone: the record of what has been fetched is the session's.
    const { unmount } = render(<Atmosphere scene="game" pool="n5" />);
    expect(requested()).toEqual([BACKDROPS.n5.image]);
    await settle('error');
    expect(screen.queryByTestId('ink-backdrop')).toBeNull();
    expect(screen.getByTestId('atmosphere')).toBeInTheDocument();
    expect(warn).toHaveBeenCalledTimes(1);
    unmount();
    // The next run on the same pool: no second fetch, no second warning.
    render(<Atmosphere scene="game" pool="n5" />);
    await act(async () => { await Promise.resolve(); });
    expect(requested()).toHaveLength(1);
    expect(screen.queryByTestId('ink-backdrop')).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
