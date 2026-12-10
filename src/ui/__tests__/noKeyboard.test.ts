import { afterEach, describe, expect, it, vi } from 'vitest';
import { probablyNoKeyboard } from '../noKeyboard';

function stubMedia(matching: readonly string[]) {
  const matchMedia = vi.fn((query: string) => ({ matches: matching.includes(query) }));
  vi.stubGlobal('matchMedia', matchMedia);
  return matchMedia;
}

describe('probablyNoKeyboard', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is false where there is no matchMedia to ask', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(probablyNoKeyboard()).toBe(false);
  });

  it('is true for a coarse pointer that cannot hover: a phone or a tablet', () => {
    const matchMedia = stubMedia(['(pointer: coarse)', '(hover: none)']);
    expect(probablyNoKeyboard()).toBe(true);
    expect(matchMedia).toHaveBeenCalledWith('(pointer: coarse)');
    expect(matchMedia).toHaveBeenCalledWith('(hover: none)');
  });

  it('needs both: neither a coarse pointer alone nor no hover alone is enough', () => {
    stubMedia(['(pointer: coarse)']);
    expect(probablyNoKeyboard()).toBe(false);
    stubMedia(['(hover: none)']);
    expect(probablyNoKeyboard()).toBe(false);
  });

  it('is false for a mouse', () => {
    stubMedia([]);
    expect(probablyNoKeyboard()).toBe(false);
  });
});
