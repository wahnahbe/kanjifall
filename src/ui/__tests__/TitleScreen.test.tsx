// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSettingsCache, updateSettings } from '../../data/settings';
import { REST_TOP_PCT, TITLE_GHOST_LANES_PCT, TITLE_GHOST_WORDS } from '../screens/TitleGhosts';
import { TitleScreen } from '../screens/TitleScreen';

function renderTitle() {
  return render(<TitleScreen onStart={() => {}} onStats={() => {}} onSettings={() => {}} />);
}

describe('TitleScreen (second-pass spec §5.1)', () => {
  beforeEach(() => { localStorage.clear(); resetSettingsCache(); });
  afterEach(() => { localStorage.clear(); resetSettingsCache(); });

  it('is a neon sign over the floor with the Japanese wordmark, and keeps its controls', () => {
    renderTitle();
    const sign = screen.getByTestId('title-sign');
    expect(sign).toHaveTextContent('KanjiFall');
    expect(sign).toHaveTextContent('漢字落');
    expect(screen.getByTestId('start-button')).toBeInTheDocument();
    expect(screen.getByTestId('stats-button')).toBeInTheDocument();
    expect(screen.getByTestId('settings-button')).toBeInTheDocument();
    expect(screen.getByTestId('title').querySelector('.title-floor')).not.toBeNull();
  });

  it('drops six fixed ghost words in the outer lanes only, never behind the sign', () => {
    renderTitle();
    const ghosts = [...screen.getByTestId('title-ghosts').querySelectorAll('.title-ghost')];
    expect(ghosts.map((g) => g.textContent)).toEqual([...TITLE_GHOST_WORDS]);
    expect(TITLE_GHOST_WORDS).toEqual(['雨', '勉強', '光', '図書館', '女', '犬']);
    for (const lane of TITLE_GHOST_LANES_PCT) expect(lane < 25 || lane > 75).toBe(true);
    ghosts.forEach((g, i) => expect((g as HTMLElement).style.left).toBe(`${TITLE_GHOST_LANES_PCT[i]}%`));
  });

  it('flickers the sign on at full and bleeds it at reduced', () => {
    renderTitle();
    expect(screen.getByTestId('title-sign').dataset.flicker).toBe('1');
    updateSettings({ effects: 'reduced' });
    renderTitle();
    expect(screen.getAllByTestId('title-sign')[1].dataset.flicker).toBe('0');
  });

  it('scopes the copy stagger to full: the root carries flicker, and reduced still bleeds (spec §6)', () => {
    renderTitle();
    expect(screen.getByTestId('title').dataset.flicker).toBe('1');
    expect(screen.getByTestId('title').dataset.motion).toBe('1');
    updateSettings({ effects: 'reduced' });
    renderTitle();
    const reduced = screen.getAllByTestId('title')[1];
    expect(reduced.dataset.flicker).toBe('0'); // CSS applies the stagger delays only under [data-flicker='1']
    expect(reduced.dataset.motion).toBe('1'); // bleed stays on at reduced, so the copy still bleeds in
    expect(screen.getAllByTestId('title-ghosts')[1].style.getPropertyValue('--ghost-alpha')).toBe('0.5');
  });

  it('holds the ghost words still at reduced, each at its rest height (spec §6, reduced motion)', () => {
    renderTitle();
    expect(screen.getByTestId('title-ghosts').dataset.drift).toBe('1');
    updateSettings({ effects: 'reduced' });
    renderTitle();
    const reduced = screen.getAllByTestId('title-ghosts')[1];
    expect(reduced.dataset.drift).toBe('0');
    const ghosts = [...reduced.querySelectorAll('.title-ghost')] as HTMLElement[];
    expect(ghosts).toHaveLength(REST_TOP_PCT.length);
    ghosts.forEach((g, i) => expect(g.style.getPropertyValue('--rest-top')).toBe(`${REST_TOP_PCT[i]}%`));
  });

  it('keeps the sign flicker to three brightness steps (spec §7.7)', () => {
    const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8');
    const block = /@keyframes sign-on\s*\{([\s\S]*?)\n\}/.exec(css);
    expect(block).not.toBeNull();
    // 0%, 25%, 50% and the 75%/100% rest are the three steps over 520ms (130ms each).
    // Each step's filter is a theme's token now (brightness at night, opacity
    // on paper), so the steps are counted as filter declarations: three that
    // are tokens, and the rest, which is no filter at all in any theme.
    expect(block![1].match(/filter:/g)).toHaveLength(4);
    expect(block![1].match(/filter: var\(--flicker-(off|over|dip)\)/g)).toHaveLength(3);
    expect(block![1]).toMatch(/75%, 100% \{ filter: brightness\(1\); \}/);
    // And every theme's steps are single events of one kind: a brightness or
    // an opacity, never both, so no theme adds a step.
    const tokens = readFileSync(join(process.cwd(), 'src/ui/tokens.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const steps = [...tokens.matchAll(/--flicker-[a-z]+:\s*([^;]+);/g)].map((m) => m[1].trim());
    expect(steps.length).toBeGreaterThanOrEqual(4);
    for (const step of steps) expect(step).toMatch(/^(brightness|opacity)\([\d.]+\)$/);
  });

  it('caps the sign word by the window width, so the sign fits a phone', () => {
    const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = /(?:^|\})\s*\.title-word\s*\{([^}]*)\}/m.exec(css);
    expect(rule).not.toBeNull();
    // A fixed size made the sign 488px wide: wider than a 412px phone, its
    // left edge cut off. The desktop size stays as the cap's other arm.
    expect(rule![1]).toMatch(/font-size:\s*min\(calc\(var\(--text-3xl\) \* 1\.3\),\s*[\d.]+vw\)/);
  });

  it('at effects off: no ghosts, no flicker, every control still present (Review Focus 5)', () => {
    updateSettings({ effects: 'off' });
    renderTitle();
    expect(screen.queryByTestId('title-ghosts')).toBeNull();
    expect(screen.getByTestId('title').dataset.motion).toBe('0');
    expect(screen.getByTestId('start-button')).toBeInTheDocument();
    expect(screen.getByTestId('title-sign')).toHaveTextContent('漢字落');
  });
});

describe('TitleScreen: today', () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (body: unknown, ok = true) =>
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok, status: ok ? 200 : 503, json: () => Promise.resolve(body) }));

  it('shows new words against the goal and the streak, from /api/stats/today', async () => {
    answer({ newWords: 3, dailyWordGoal: 6, streakDays: 4, playedToday: false });
    renderTitle();
    await waitFor(() => expect(screen.getByTestId('title-today'))
      .toHaveTextContent('3 of 6 new words today · 4-day streak: play today to keep it'));
    expect(fetch).toHaveBeenCalledWith('/api/stats/today');
  });

  it('keeps its place and says nothing when the server does not answer', async () => {
    answer(null, false);
    renderTitle();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.getByTestId('title-today').textContent).toBe('\u00a0');
  });
});

describe('TitleScreen: no keyboard', () => {
  afterEach(() => vi.unstubAllGlobals());
  const device = (matching: readonly string[]) =>
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: matching.includes(query) })));

  it('says the game needs a keyboard on a touch device, and takes nothing away', () => {
    device(['(pointer: coarse)', '(hover: none)']);
    renderTitle();
    const notice = screen.getByTestId('title-no-keyboard');
    expect(notice).toHaveTextContent('KanjiFall is played on a keyboard. On this device, connect one to play.');
    expect(notice).toHaveAttribute('role', 'note');
    expect(screen.getByTestId('start-button')).toBeEnabled();
  });

  it('says nothing to a mouse or to a touchscreen laptop', () => {
    device([]);
    renderTitle();
    device(['(pointer: coarse)']);
    renderTitle();
    expect(screen.getAllByTestId('title')).toHaveLength(2);
    expect(screen.queryByTestId('title-no-keyboard')).toBeNull();
  });

  it('says nothing where the device cannot be asked (jsdom has no matchMedia)', () => {
    expect(typeof globalThis.matchMedia).not.toBe('function');
    renderTitle();
    expect(screen.queryByTestId('title-no-keyboard')).toBeNull();
  });
});

