// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetSettingsCache, updateSettings } from '../../data/settings';
import type { Card, EngineSnapshot } from '../../engine/types';
import { Hud } from '../hud/Hud';

const snapshot: EngineSnapshot = {
  status: 'playing', mode: 'reading', score: 1230, lives: 2, wave: 3, combo: 4, maxCombo: 0,
  kills: 0, wrongSubmits: 0,
  bufferKana: 'べんk', bufferRomaji: 'benk', lockedIds: [1], missed: [], timeMs: 0,
  maxWaves: 0, cleared: false,
};

describe('Hud', () => {
  it('renders score, lives, wave, combo, and the kana buffer', () => {
    render(<Hud snapshot={snapshot} />);
    expect(screen.getByTestId('score')).toHaveTextContent('1230');
    expect(screen.getByTestId('lives').querySelectorAll('.hud-pip-live')).toHaveLength(2);
    expect(screen.getByTestId('wave')).toHaveTextContent('3');
    expect(screen.getByTestId('combo')).toHaveTextContent('4');
    expect(screen.getByTestId('kana-buffer')).toHaveTextContent('べんk');
  });

  it('reads "wave N / max" in a capped run and plain "wave N" otherwise', () => {
    const { rerender } = render(<Hud snapshot={{ ...snapshot, wave: 2, maxWaves: 5 }} />);
    expect(screen.getByTestId('wave')).toHaveTextContent(/^wave 2 \/ 5$/);
    expect(screen.getByText('第2波')).toBeInTheDocument();
    rerender(<Hud snapshot={{ ...snapshot, wave: 2, maxWaves: 0 }} />);
    expect(screen.getByTestId('wave')).toHaveTextContent(/^wave 2$/);
  });

  it('pops the combo span (juice-pass spec §6) when combo > 0, and does not when combo is 0', () => {
    const { rerender } = render(<Hud snapshot={snapshot} />);
    expect(screen.getByTestId('combo').className).toContain('combo-pop');

    rerender(<Hud snapshot={{ ...snapshot, combo: 0 }} />);
    expect(screen.getByTestId('combo').className).not.toContain('combo-pop');
  });

  // Visual-identity spec §7's load-bearing invariant, fix wave M7: score,
  // wave, lives (pips), and the buffer convey game state and must render at
  // every effects level — only their glow (the `hud-glow` class, driven by
  // `effects === 'full'`) scales. This is distinct from the alpha values in
  // visualParams.test.ts, which test decoration *strength*; this tests
  // decoration-vs-presence, i.e. that turning effects off never also turns
  // off the element carrying game state. Would fail if `hud-glow` (or a
  // future gate) were ever used to conditionally omit `.hud-tab`/
  // `.hud-value`/`.hud-pip`/`.hud-buffer` themselves rather than just their
  // box-shadow.
  describe('presence survives every effects level (spec §7)', () => {
    beforeEach(() => {
      localStorage.clear();
      resetSettingsCache();
    });
    afterEach(() => {
      localStorage.clear();
      resetSettingsCache();
    });

    it.each(['full', 'reduced', 'off'] as const)('score, wave, lives, and buffer all render at effects=%s', (effects) => {
      updateSettings({ effects });
      render(<Hud snapshot={snapshot} />);
      expect(screen.getByTestId('score')).toHaveTextContent('1230');
      expect(screen.getByTestId('wave')).toHaveTextContent('3');
      expect(screen.getByTestId('lives').querySelectorAll('.hud-pip')).toHaveLength(3);
      expect(screen.getByTestId('kana-buffer')).toBeInTheDocument();
      // The ONLY thing allowed to change across levels is the glow class —
      // never the presence of the elements above.
      expect(screen.getByTestId('score').closest('.hud')?.className.includes('hud-glow')).toBe(effects === 'full');
    });
  });

  // Second-pass spec §4.5 / §6: the HUD wave label is the slot the beat hands
  // over to. It bleeds in (opacity transition) at full and reduced, but at
  // off the header simply appears in its slot — no transition class at all.
  describe('wave label bleed-in (second-pass spec §4.5)', () => {
    beforeEach(() => {
      localStorage.clear();
      resetSettingsCache();
    });
    afterEach(() => {
      localStorage.clear();
      resetSettingsCache();
    });

    it.each([['full', true], ['reduced', true], ['off', false]] as const)(
      'effects=%s: transition class present = %s, hidden flag honoured',
      (effects, bleeds) => {
        updateSettings({ effects });
        const { rerender } = render(<Hud snapshot={snapshot} waveLabelHidden />);
        const label = (): Element | null => screen.getByTestId('wave').closest('.hud-wave');
        expect(label()?.className.includes('hud-wave-bleed')).toBe(bleeds);
        expect(label()?.className).toContain('hud-wave-hidden');
        rerender(<Hud snapshot={snapshot} />);
        expect(label()?.className).not.toContain('hud-wave-hidden');
      },
    );
  });

  // Second-pass spec §3.4: the buffer lives in the machine band below the
  // kill line, never inside the playfield where a centre-lane word falls
  // straight through it.
  it('renders the kana buffer inside the machine band, the last child of the HUD', () => {
    render(<Hud snapshot={snapshot} />);
    const band = screen.getByTestId('kana-buffer').closest('.hud-band');
    expect(band).not.toBeNull();
    expect(band?.parentElement?.className).toContain('hud');
    expect(band?.parentElement?.lastElementChild).toBe(band);
  });
});

const aoi: Card = { id: 'aoi', kanji: '青い', kana: ['あおい'], gloss: 'blue', pos: 'adj-i', jlpt: 5, source: 'jlpt' };

describe('answer flanks (answer-flanks spec)', () => {
  beforeEach(() => { localStorage.clear(); resetSettingsCache(); });
  afterEach(() => { localStorage.clear(); resetSettingsCache(); });

  it('shows the reading left of the buffer and the gloss right of it', () => {
    render(<Hud snapshot={snapshot} lastWon={aoi} />);
    const band = screen.getByTestId('kana-buffer').closest('.hud-band')!;
    expect([...band.children].map((el) => el.getAttribute('data-testid')))
      .toEqual(['flank-reading', 'kana-buffer', 'flank-gloss']);
    expect(screen.getByTestId('flank-reading')).toHaveTextContent(/^あおい$/);
    expect(screen.getByTestId('flank-reading')).toHaveAttribute('lang', 'ja');
    expect(screen.getByTestId('flank-gloss')).toHaveTextContent(/^blue$/);
  });

  it('keeps both flanks in the band, empty, when nothing has been won', () => {
    render(<Hud snapshot={snapshot} />);
    expect(screen.getByTestId('flank-reading')).toBeEmptyDOMElement();
    expect(screen.getByTestId('flank-gloss')).toBeEmptyDOMElement();
    expect(screen.getByTestId('flank-reading').className).not.toContain('hud-flank-fresh');
  });

  it('shows the canonical reading of a card with alternates (Review Focus 2)', () => {
    render(<Hud snapshot={snapshot} lastWon={{ ...aoi, kanji: '暖かい', kana: ['あたたかい', 'あったかい'], gloss: 'warm' }} />);
    expect(screen.getByTestId('flank-reading')).toHaveTextContent(/^あたたかい$/);
  });

  it('shows a kana-only card in recall mode (Review Focus 3)', () => {
    render(<Hud snapshot={{ ...snapshot, mode: 'recall' }} lastWon={{ ...aoi, kanji: null, kana: ['ここ'], gloss: 'here' }} />);
    expect(screen.getByTestId('flank-reading')).toHaveTextContent(/^ここ$/);
    expect(screen.getByTestId('flank-gloss')).toHaveTextContent(/^here$/);
  });

  it('remounts the flanks on every kill so the same word won twice lingers twice (Review Focus 1)', () => {
    const { rerender } = render(<Hud snapshot={{ ...snapshot, kills: 1 }} lastWon={aoi} />);
    const before = screen.getByTestId('flank-reading');
    rerender(<Hud snapshot={{ ...snapshot, kills: 2 }} lastWon={aoi} />);
    expect(screen.getByTestId('flank-reading')).not.toBe(before);
    expect(screen.getByTestId('flank-reading').className).toContain('hud-flank-fresh');
  });

  it.each([['full', true], ['reduced', true], ['off', false]] as const)(
    'effects=%s: flanks present, bleed class = %s',
    (effects, bleeds) => {
      updateSettings({ effects });
      render(<Hud snapshot={snapshot} lastWon={aoi} />);
      for (const id of ['flank-reading', 'flank-gloss']) {
        const el = screen.getByTestId(id);
        expect(el).not.toBeEmptyDOMElement();
        expect(el.className.includes('hud-flank-bleed')).toBe(bleeds);
        expect(el.className).toContain('hud-flank-fresh');
      }
    },
  );
});
