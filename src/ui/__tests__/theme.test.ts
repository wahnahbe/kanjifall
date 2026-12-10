// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getSettings, resetSettingsCache, STORAGE_KEY, updateSettings } from '../../data/settings';
import { DEFAULT_THEME, THEME_IDS } from '../../design/themes';
import { applyTheme, installTheme } from '../theme';

const root = document.documentElement;

beforeEach(() => {
  localStorage.clear();
  resetSettingsCache();
  delete root.dataset.theme;
});
afterEach(() => {
  delete root.dataset.theme;
});

describe('applyTheme', () => {
  it.each(THEME_IDS)('selects the %s block of tokens.css with data-theme on the root', (id) => {
    applyTheme(root, id);
    expect(root.getAttribute('data-theme')).toBe(id);
  });
});

describe('installTheme: the theme on load and on change', () => {
  it('on load, puts the stored theme on the root', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ sound: true, volume: 0.6, effects: 'full', crt: false, theme: 'paper' }));
    const stop = installTheme(root);
    expect(root.dataset.theme).toBe('paper');
    stop();
  });

  it('on load with nothing stored, or settings from before themes, it is the default theme', () => {
    let stop = installTheme(root);
    expect(root.dataset.theme).toBe(DEFAULT_THEME);
    stop();
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ sound: false, volume: 0.3, voice: false, effects: 'off', crt: true, startPace: 'fast' }));
    resetSettingsCache();
    delete root.dataset.theme;
    stop = installTheme(root);
    expect(root.dataset.theme).toBe(DEFAULT_THEME);
    stop();
  });

  it('follows the Settings choice the moment it is made, and stops when told to', () => {
    const stop = installTheme(root);
    updateSettings({ theme: 'sumi' });
    expect(root.dataset.theme).toBe('sumi');
    updateSettings({ theme: 'paper' });
    expect(root.dataset.theme).toBe('paper');
    stop();
    updateSettings({ theme: 'night' });
    expect(root.dataset.theme).toBe('paper');
  });

  it('leaves the attribute alone when a setting other than the theme changes', () => {
    const stop = installTheme(root);
    const writes = vi.fn();
    const observer = new MutationObserver(writes);
    observer.observe(root, { attributes: true });
    updateSettings({ volume: 0.2 });
    updateSettings({ crt: true });
    expect(observer.takeRecords()).toHaveLength(0);
    observer.disconnect();
    stop();
  });

  it('corrects a theme index.html put there that the settings reject', () => {
    // index.html copies whatever string is stored; the schema then throws the
    // whole stored object out, and the root must agree with what is in force.
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ sound: true, volume: 0.6, effects: 'full', crt: false, theme: 'sepia' }));
    root.dataset.theme = 'sepia';
    const stop = installTheme(root);
    expect(getSettings().theme).toBe(DEFAULT_THEME);
    expect(root.dataset.theme).toBe(DEFAULT_THEME);
    stop();
  });
});

// The first paint. main.tsx is a module: by the time it runs the browser may
// have painted the body in the default ground. index.html sets the attribute
// from an inline script in <head>, ahead of the stylesheet, and that script
// can import nothing, so it is held to the store by this test instead.
describe('index.html applies the stored theme before first paint', () => {
  const html = readFileSync(join(process.cwd(), 'index.html'), 'utf8');
  const head = html.slice(0, html.indexOf('</head>'));
  const inline = [...head.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);

  /** Runs the inline script against a storage holding `stored`. */
  function boot(stored: string | null, storage: 'ok' | 'throws' = 'ok'): string | undefined {
    const doc = { documentElement: { dataset: {} as Record<string, string> } };
    const store = {
      getItem: (key: string): string | null => {
        if (storage === 'throws') throw new Error('storage denied');
        return key === STORAGE_KEY ? stored : null;
      },
    };
    new Function('localStorage', 'document', inline[0])(store, doc);
    return doc.documentElement.dataset.theme;
  }

  it('has one inline script, in the head, before the module that loads the stylesheet', () => {
    expect(inline).toHaveLength(1);
    expect(html.indexOf('<script>')).toBeLessThan(html.indexOf('<script type="module"'));
  });

  it('reads the settings store\'s own key', () => {
    expect(inline[0]).toContain(`localStorage.getItem('${STORAGE_KEY}')`);
  });

  it.each(THEME_IDS)('sets data-theme to a stored %s', (id) => {
    expect(boot(JSON.stringify({ sound: true, theme: id }))).toBe(id);
  });

  it('writes what the app itself stores', () => {
    updateSettings({ theme: 'paper' });
    expect(boot(localStorage.getItem(STORAGE_KEY))).toBe('paper');
  });

  it('sets nothing, and does not throw, with no settings, settings from before themes, corrupt settings or no storage', () => {
    expect(boot(null)).toBeUndefined();
    expect(boot(JSON.stringify({ sound: true, volume: 0.6, effects: 'full', crt: false }))).toBeUndefined();
    expect(boot('{not json')).toBeUndefined();
    expect(boot(JSON.stringify({ theme: 7 }))).toBeUndefined();
    expect(boot(null, 'throws')).toBeUndefined();
  });

  it('with no attribute the page is the default theme: its tokens are the bare :root block', () => {
    const css = readFileSync(join(process.cwd(), 'src/ui/tokens.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).toMatch(/^\s*:root \{/);
    expect(css).not.toContain(`[data-theme='${DEFAULT_THEME}']`);
    for (const id of THEME_IDS) if (id !== DEFAULT_THEME) expect(css).toContain(`:root[data-theme='${id}'] {`);
  });
});
