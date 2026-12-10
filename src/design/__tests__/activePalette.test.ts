import { afterEach, describe, expect, it } from 'vitest';
import { resetSettingsCache, updateSettings } from '../../data/settings';
import { approachTint } from '../../render/approach';
import { filterKinds } from '../../render/filters';
import { flareColours, flareTint } from '../../render/flareTexture';
import { lightStyle, missInk, revealLayout } from '../../render/light';
import { Particles } from '../../render/Particles';
import type { SimParticle } from '../../render/particleSim';
import type { Card } from '../../engine/types';
import { titleFloorUrl } from '../../ui/screens/titleFloor';
import { mixColor } from '../colorMix';
import { activeTheme, cssHex, lightBlend, NO_TINT, PALETTE, tintBase } from '../palette';
import { DEFAULT_THEME, THEME_IDS, THEMES } from '../themes';
import { visualParams } from '../visualParams';

// No DOM here on purpose: this is the path Pixi takes. It has no custom
// properties to read, only `PALETTE`, and `PALETTE` has only the settings.
afterEach(() => resetSettingsCache());

const card: Card = { id: 'hito', kanji: '人', kana: ['ひと'], gloss: 'person', pos: 'n', jlpt: 5, source: 'jlpt' };

describe('PALETTE is the active theme (renderer side of themes)', () => {
  it('is the default theme before anything is chosen', () => {
    expect(activeTheme()).toBe(THEMES[DEFAULT_THEME]);
    expect({ ...PALETTE }).toEqual(THEMES[DEFAULT_THEME].palette);
  });

  it.each(THEME_IDS)('every key reads the %s palette once the settings name it', (id) => {
    updateSettings({ theme: id });
    expect({ ...PALETTE }).toEqual(THEMES[id].palette);
    expect(Object.keys(PALETTE)).toEqual(Object.keys(THEMES[id].palette));
  });

  it('follows a change at once, with nothing to call in between', () => {
    updateSettings({ theme: 'paper' });
    expect(PALETTE.ink).toBe(THEMES.paper.palette.ink);
    updateSettings({ theme: 'sumi' });
    expect(PALETTE.ink).toBe(THEMES.sumi.palette.ink);
    updateSettings({ theme: 'night' });
    expect(PALETTE.ink).toBe(0xf6f1e6);
  });

  it('cannot be written: the themes are the only source', () => {
    expect(() => {
      (PALETTE as { ink: number }).ink = 0;
    }).toThrow(TypeError);
  });
});

describe.each(THEME_IDS)('what the stage draws in the %s theme', (id) => {
  const p = THEMES[id].palette;
  const FULL = visualParams('full');

  it('a word\'s light, the approach tint, the miss ink and the reveal are this theme\'s colours', () => {
    updateSettings({ theme: id });
    expect(lightStyle('plain', FULL).fill).toBe(p.ink);
    expect(lightStyle('dark', FULL).fill).toBe(p.inkDim);
    expect(approachTint(0)).toBe(p.system);
    expect(approachTint(1)).toBe(p.danger);
    expect(missInk('plain').tint).toBe(p.danger);
    expect(missInk('lit').tint).toBe(p.inkFaint);
    expect(revealLayout(card, 'plain', 52).fill).toBe(p.ink);
    expect(revealLayout(card, 'lit', 52).fill).toBe(p.inkFaint);
  });

  // These three were module-scope constants: read once, when the file loaded,
  // and so the default theme's for ever.
  it('kill droplets and the miss splash are mixed from this theme at each burst', () => {
    updateSettings({ theme: id, effects: 'full' });
    const particles = new Particles();
    const pool = (particles as unknown as { pool: SimParticle[] }).pool;
    particles.killBurst(0, 0, 1);
    expect(new Set(pool.map((d) => d.color))).toEqual(new Set([p.ink, mixColor(p.ink, p.system, 0.35)]));
    pool.length = 0;
    particles.splash(0, 0);
    expect(new Set(pool.map((d) => d.color))).toEqual(new Set([p.danger]));
  });

  it('the title\'s floor stroke carries this theme\'s system colour', () => {
    updateSettings({ theme: id });
    expect(titleFloorUrl()).toContain(`stop-color='${cssHex(p.system).replace('#', '%23')}'`);
    expect(titleFloorUrl()).toBe(titleFloorUrl());
  });
});

describe('how light behaves follows the theme\'s scheme', () => {
  it('on a dark ground light is added: additive fringe, bloom, a flare with its own colours, ink-filled split ghosts', () => {
    for (const id of ['night', 'sumi'] as const) {
      updateSettings({ theme: id, effects: 'full', crt: false });
      const p = THEMES[id].palette;
      expect(lightBlend()).toBe('add');
      expect(filterKinds(activeSettings(id))).toEqual(['bloom']);
      expect(flareColours()).toEqual({ core: p.ink, edge: p.system, key: `${p.ink}-${p.system}` });
      expect(flareTint()).toBe(NO_TINT);
      expect(tintBase()).toBe(p.ink);
    }
  });

  it('on paper it is laid down as ink: normal blend, no bloom, a colourless flare tinted system, colourless split ghosts', () => {
    updateSettings({ theme: 'paper', effects: 'full', crt: true });
    expect(lightBlend()).toBe('normal');
    // Bloom goes; CRT is the player's own choice and stays.
    expect(filterKinds(activeSettings('paper', true))).toEqual(['crt']);
    expect(flareColours()).toEqual({ core: NO_TINT, edge: NO_TINT, key: 'light' });
    expect(flareTint()).toBe(THEMES.paper.palette.system);
    // A tint multiplied into ink this dark would leave only ink.
    expect(tintBase()).toBe(NO_TINT);
  });

  it('the two dark themes do not share a flare texture', () => {
    updateSettings({ theme: 'night' });
    const night = flareColours().key;
    updateSettings({ theme: 'sumi' });
    expect(flareColours().key).not.toBe(night);
  });
});

function activeSettings(theme: (typeof THEME_IDS)[number], crt = false) {
  return { sound: true, volume: 0.6, voice: true, effects: 'full', crt, startPace: 'normal', theme } as const;
}
