import { describe, expect, it } from 'vitest';
import { isGameKey, isReplayKey, REPLAY_KEY } from '../useEngine';

/** Listening mode's replay key (says the lowest word again). */
describe('the replay key', () => {
  const ev = (key: string, over: Partial<Parameters<typeof isReplayKey>[0]> = {}) => ({
    key, ctrlKey: false, metaKey: false, altKey: false, isComposing: false, ...over,
  });

  it('is Space, which the game takes for nothing else', () => {
    expect(REPLAY_KEY).toBe(' ');
    expect(isReplayKey(ev(' '))).toBe(true);
    expect(isGameKey(ev(' '))).toBe(false);
    for (const key of ['a', '-', 'Enter', 'Backspace', 'Escape', 'Tab']) expect(isReplayKey(ev(key)), key).toBe(false);
  });

  it('is not a held key, a chord, or a key pressed inside an IME composition', () => {
    expect(isReplayKey(ev(' ', { repeat: true }))).toBe(false);
    expect(isReplayKey(ev(' ', { ctrlKey: true }))).toBe(false);
    expect(isReplayKey(ev(' ', { metaKey: true }))).toBe(false);
    expect(isReplayKey(ev(' ', { altKey: true }))).toBe(false);
    expect(isReplayKey(ev(' ', { isComposing: true }))).toBe(false);
  });
});
