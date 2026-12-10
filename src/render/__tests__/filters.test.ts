import { describe, expect, it } from 'vitest';
import type { Settings } from '../../data/settings';
import { filterKinds } from '../filters';

const base: Settings = {
  sound: true, volume: 0.6, voice: true, effects: 'full', crt: false, startPace: 'normal', theme: 'night',
};

describe('filterKinds (juice-pass spec §5.2)', () => {
  it('full → bloom; full+crt → both; reduced+crt → crt only; off → none', () => {
    expect(filterKinds(base)).toEqual(['bloom']);
    expect(filterKinds({ ...base, crt: true })).toEqual(['bloom', 'crt']);
    expect(filterKinds({ ...base, effects: 'reduced', crt: true })).toEqual(['crt']);
    expect(filterKinds({ ...base, effects: 'off' })).toEqual([]);
  });

  // Bloom adds light to what is bright. On a light ground the brightest thing
  // is the ground, which is not on the canvas: there is nothing to bloom.
  it('a light theme never blooms; a dark one does; crt is the player\'s choice in both', () => {
    expect(filterKinds({ ...base, theme: 'sumi' })).toEqual(['bloom']);
    expect(filterKinds({ ...base, theme: 'paper' })).toEqual([]);
    expect(filterKinds({ ...base, theme: 'paper', crt: true })).toEqual(['crt']);
  });
});
