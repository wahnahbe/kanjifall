// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  defaultSettings, getSettings, resetSettingsCache, subscribeSettings, updateSettings,
} from '../settings';

beforeEach(() => {
  localStorage.clear();
  resetSettingsCache();
});
afterEach(() => vi.unstubAllGlobals());

describe('settings store', () => {
  it('defaults: sound on, volume 0.6, voice on, effects full (no reduced-motion), crt off', () => {
    expect(getSettings()).toEqual({
      sound: true, volume: 0.6, voice: true, effects: 'full', crt: false, startPace: 'normal', theme: 'night',
    });
  });

  it('settings stored before the voice setting existed load whole, with the voice on (PRD R20)', () => {
    localStorage.setItem('kotoba-settings-v1', JSON.stringify({ sound: false, volume: 0.3, effects: 'off', crt: true }));
    resetSettingsCache();
    expect(getSettings()).toEqual({
      sound: false, volume: 0.3, voice: true, effects: 'off', crt: true, startPace: 'normal', theme: 'night',
    });
  });

  it('the voice setting persists', () => {
    updateSettings({ voice: false });
    resetSettingsCache();
    expect(getSettings().voice).toBe(false);
  });

  it('settings stored before the starting pace existed load whole, at the normal pace', () => {
    localStorage.setItem('kotoba-settings-v1', JSON.stringify({
      sound: false, volume: 0.3, voice: false, effects: 'off', crt: true,
    }));
    resetSettingsCache();
    expect(getSettings()).toEqual({
      sound: false, volume: 0.3, voice: false, effects: 'off', crt: true, startPace: 'normal', theme: 'night',
    });
  });

  it('the starting pace persists', () => {
    updateSettings({ startPace: 'faster' });
    resetSettingsCache();
    expect(getSettings().startPace).toBe('faster');
  });

  it('an unknown starting pace is rejected, in an update and in storage', () => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    updateSettings({ startPace: 'fast' });
    // @ts-expect-error not a pace
    expect(updateSettings({ startPace: 'ludicrous' }).startPace).toBe('fast');
    expect(spy).toHaveBeenCalledWith('[settings] rejected invalid update', { startPace: 'ludicrous' });
    spy.mockRestore();
    localStorage.setItem('kotoba-settings-v1', JSON.stringify({ ...defaultSettings(), startPace: 'ludicrous' }));
    resetSettingsCache();
    expect(getSettings()).toEqual(defaultSettings());
  });

  it('the theme defaults to the one the game shipped with', () => {
    expect(defaultSettings().theme).toBe('night');
    expect(getSettings().theme).toBe('night');
  });

  it('settings stored before themes existed load whole, in the default theme', () => {
    localStorage.setItem('kotoba-settings-v1', JSON.stringify({
      sound: false, volume: 0.3, voice: false, effects: 'off', crt: true, startPace: 'faster',
    }));
    resetSettingsCache();
    expect(getSettings()).toEqual({
      sound: false, volume: 0.3, voice: false, effects: 'off', crt: true, startPace: 'faster', theme: 'night',
    });
  });

  it('the theme persists, each of them', () => {
    for (const theme of ['paper', 'sumi', 'night'] as const) {
      updateSettings({ theme });
      expect(JSON.parse(localStorage.getItem('kotoba-settings-v1')!)).toMatchObject({ theme });
      resetSettingsCache();
      expect(getSettings().theme).toBe(theme);
    }
  });

  it('a theme change notifies subscribers, which is how a running stage and the root element hear of it', () => {
    const seen = vi.fn(() => getSettings().theme);
    const unsubscribe = subscribeSettings(seen);
    updateSettings({ theme: 'paper' });
    expect(seen).toHaveBeenCalledTimes(1);
    expect(seen).toHaveReturnedWith('paper');
    unsubscribe();
  });

  it('an unknown theme is rejected, in an update and in storage', () => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    updateSettings({ theme: 'paper' });
    // @ts-expect-error not a theme
    expect(updateSettings({ theme: 'sepia' }).theme).toBe('paper');
    expect(spy).toHaveBeenCalledWith('[settings] rejected invalid update', { theme: 'sepia' });
    spy.mockRestore();
    localStorage.setItem('kotoba-settings-v1', JSON.stringify({ ...defaultSettings(), theme: 'sepia' }));
    resetSettingsCache();
    expect(getSettings()).toEqual(defaultSettings());
  });

  it('prefers-reduced-motion defaults effects to reduced', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
    resetSettingsCache();
    expect(defaultSettings().effects).toBe('reduced');
    expect(getSettings().effects).toBe('reduced');
  });

  it('corrupt storage falls back to defaults without throwing', () => {
    localStorage.setItem('kotoba-settings-v1', '{not json');
    resetSettingsCache();
    expect(getSettings()).toEqual(defaultSettings());
    localStorage.setItem('kotoba-settings-v1', JSON.stringify({ volume: 9 }));
    resetSettingsCache();
    expect(getSettings()).toEqual(defaultSettings());
  });

  it('updateSettings writes through, persists, and notifies subscribers', () => {
    const seen = vi.fn();
    const unsubscribe = subscribeSettings(seen);
    updateSettings({ sound: false, volume: 0.2 });
    expect(getSettings().sound).toBe(false);
    expect(JSON.parse(localStorage.getItem('kotoba-settings-v1')!)).toMatchObject({
      sound: false, volume: 0.2,
    });
    expect(seen).toHaveBeenCalledTimes(1);
    unsubscribe();
    updateSettings({ crt: true });
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('a persisted value survives a cache reset (reload simulation)', () => {
    updateSettings({ effects: 'off' });
    resetSettingsCache();
    expect(getSettings().effects).toBe('off');
  });

  it('invalid partial rejected: out-of-range volume', () => {
    const spy = vi.spyOn(console, 'warn');
    updateSettings({ volume: 0.5 });
    const before = getSettings();
    const result = updateSettings({ volume: 5 });
    expect(result).toEqual(before);
    expect(JSON.parse(localStorage.getItem('kotoba-settings-v1')!)).toEqual(before);
    expect(spy).toHaveBeenCalledWith('[settings] rejected invalid update', { volume: 5 });
    spy.mockRestore();
  });

  it('storage write failure swallowed: updateSettings still updates and notifies', () => {
    const seen = vi.fn();
    subscribeSettings(seen);
    const originalSetItem = localStorage.setItem;
    localStorage.setItem = vi.fn(() => {
      throw new Error('quota exceeded');
    });
    const result = updateSettings({ crt: true });
    expect(result.crt).toBe(true);
    expect(getSettings().crt).toBe(true);
    expect(seen).toHaveBeenCalledTimes(1);
    localStorage.setItem = originalSetItem;
  });

  it('throwing subscriber does not starve the next: two subscribers, first throws', () => {
    const first = vi.fn(() => {
      throw new Error('first subscriber failed');
    });
    const second = vi.fn();
    const spyWarn = vi.spyOn(console, 'warn');
    subscribeSettings(first);
    subscribeSettings(second);
    updateSettings({ sound: false });
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(spyWarn).toHaveBeenCalledWith(
      '[settings] subscriber threw',
      expect.any(Error),
    );
    spyWarn.mockRestore();
  });
});
