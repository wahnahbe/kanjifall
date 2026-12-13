// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSettingsCache, updateSettings } from '../../data/settings';
import type { Card, EngineSnapshot } from '../../engine/types';
import { HEART_BACK_ALPHA, INK_SHEETS, PERFECT_ENSO_ALPHA, STRIKE_ALPHA } from '../../render/inkFlipbook';
import { refreshKanaSolid, resetKanaSolid } from '../../romajiHelp';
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
      .toEqual(['flank-reading-cell', 'kana-buffer', 'flank-gloss']);
    expect(screen.getByTestId('flank-reading-cell').firstElementChild).toBe(screen.getByTestId('flank-reading'));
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

  it('shows no pips in a run with no hearts (kana phase 3 design §2.5)', () => {
    const { unmount } = render(<Hud snapshot={{ ...snapshot, lives: 0, noLives: true }} lastWon={null} />);
    expect(screen.queryByTestId('lives')).toBeNull();
    unmount();
    render(<Hud snapshot={snapshot} lastWon={null} />);
    expect(screen.getByTestId('lives')).toBeInTheDocument();
  });

  it('shows how many of the wave are left where the pips would be, in a run with no hearts', () => {
    const { unmount } = render(<Hud snapshot={{ ...snapshot, lives: 0, noLives: true, waveLeft: { left: 62, size: 104 } }} />);
    expect(screen.getByTestId('wave-left')).toHaveTextContent(/^62 of 104 left$/);
    unmount();
    render(<Hud snapshot={snapshot} />);
    expect(screen.queryByTestId('wave-left')).toBeNull();
  });

  it('shows a loanword in katakana, as written, in Recall and Listening (kana PRD R10)', () => {
    const camera = { ...aoi, id: 'n5-camera', kanji: null, kana: ['カメラ'], gloss: 'camera' };
    for (const mode of ['recall', 'listening'] as const) {
      const { unmount } = render(<Hud snapshot={{ ...snapshot, mode }} lastWon={camera} />);
      expect(screen.getByTestId('flank-reading')).toHaveTextContent(/^カメラ$/);
      unmount();
    }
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
  // Ink-miss spec §4: a wrong answer is shown on the buffer. The frame is
  // state; the strike is decoration.
  describe('a wrong answer (ink-miss spec §4)', () => {
    beforeEach(() => {
      localStorage.clear();
      resetSettingsCache();
    });
    afterEach(() => {
      localStorage.clear();
      resetSettingsCache();
    });

    it('shows nothing until an answer is rejected', () => {
      render(<Hud snapshot={snapshot} />);
      expect(screen.queryByTestId('buffer-reject')).toBeNull();
      expect(screen.queryByTestId('buffer-strike')).toBeNull();
    });

    it.each([['full', 'glitch'], ['reduced', 'calm'], ['off', null]] as const)(
      'effects=%s: the frame always marks the rejection; the strike is %s',
      (effects, strike) => {
        updateSettings({ effects });
        const { rerender } = render(<Hud snapshot={snapshot} />);
        rerender(<Hud snapshot={{ ...snapshot, wrongSubmits: 1, combo: 0, bufferKana: '' }} />);
        const frame = screen.getByTestId('buffer-reject');
        expect(frame.closest('[data-testid="kana-buffer"]')).not.toBeNull();
        expect(frame.getAttribute('aria-hidden')).toBe('true');
        const canvas = screen.queryByTestId<HTMLCanvasElement>('buffer-strike');
        if (strike === null) {
          expect(canvas).toBeNull();
        } else {
          expect(canvas?.dataset.inkStyle).toBe(strike);
          expect(canvas?.width).toBe(INK_SHEETS.strike.cellW);
          expect(canvas?.height).toBe(INK_SHEETS.strike.cellH);
        }
      },
    );

    it.each([['full', STRIKE_ALPHA], ['reduced', STRIKE_ALPHA / 2]] as const)(
      'effects=%s: the strike shows at alpha %s',
      (effects, alpha) => {
        updateSettings({ effects });
        const { rerender } = render(<Hud snapshot={snapshot} />);
        rerender(<Hud snapshot={{ ...snapshot, wrongSubmits: 1 }} />);
        expect(screen.getByTestId('buffer-strike').style.getPropertyValue('--ink-alpha')).toBe(String(alpha));
      },
    );

    it('plays again for every rejection: a second wrong answer is a new mark, not the old one', () => {
      const { rerender } = render(<Hud snapshot={snapshot} />);
      rerender(<Hud snapshot={{ ...snapshot, wrongSubmits: 1 }} />);
      const first = screen.getByTestId('buffer-reject');
      rerender(<Hud snapshot={{ ...snapshot, wrongSubmits: 1, bufferKana: 'ね' }} />);
      expect(screen.getByTestId('buffer-reject')).toBe(first);
      rerender(<Hud snapshot={{ ...snapshot, wrongSubmits: 2 }} />);
      expect(screen.getByTestId('buffer-reject')).not.toBe(first);
    });

    it('never moves or replaces the buffer: the kana element is the same one before and after', () => {
      const { rerender } = render(<Hud snapshot={snapshot} />);
      const buffer = screen.getByTestId('kana-buffer');
      const kana = buffer.querySelector('.hud-buffer-kana');
      rerender(<Hud snapshot={{ ...snapshot, wrongSubmits: 1, bufferKana: '' }} />);
      expect(screen.getByTestId('kana-buffer')).toBe(buffer);
      expect(buffer.querySelector('.hud-buffer-kana')).toBe(kana);
      // What is typed next goes into the same element, with the mark still up.
      rerender(<Hud snapshot={{ ...snapshot, wrongSubmits: 1, bufferKana: 'ねこ' }} />);
      expect(buffer).toHaveTextContent('ねこ');
      expect(screen.getByTestId('buffer-reject')).toBeInTheDocument();
    });

    it('is not replayed by a HUD that mounts into a run with wrong answers already in it', () => {
      render(<Hud snapshot={{ ...snapshot, wrongSubmits: 3 }} />);
      expect(screen.queryByTestId('buffer-reject')).toBeNull();
    });

    it('a new run, its count back at zero, is not a rejection; its first wrong answer is', () => {
      const { rerender } = render(<Hud snapshot={{ ...snapshot, wrongSubmits: 3 }} />);
      rerender(<Hud snapshot={{ ...snapshot, wrongSubmits: 0 }} />);
      expect(screen.queryByTestId('buffer-reject')).toBeNull();
      rerender(<Hud snapshot={{ ...snapshot, wrongSubmits: 1 }} />);
      expect(screen.getByTestId('buffer-reject')).toBeInTheDocument();
    });

    it('index.css holds the frame for one step and never fades it, and keeps the strike under the kana', () => {
      const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      const rule = (selector: string): string => css.match(new RegExp(`${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
      expect(rule('.hud-buffer-reject')).toMatch(/animation:\s*buffer-reject var\(--duration-base\) steps\(1, end\)/);
      expect(rule('.hud-buffer-reject')).toMatch(/background-color:\s*var\(--color-danger\)/);
      expect(rule('.hud-buffer-reject')).toMatch(/position:\s*absolute/);
      expect(rule('.hud-buffer-strike')).toMatch(/z-index:\s*-1/);
      expect(rule('.hud-buffer-strike')).toMatch(/position:\s*absolute/);
    });
  });
});

describe('Hud: a perfect wave (PRD R17, ink-moments spec §6)', () => {
  beforeEach(() => { localStorage.clear(); resetSettingsCache(); });
  afterEach(() => { localStorage.clear(); resetSettingsCache(); });

  it('nothing marks a wave that was not perfect', () => {
    render(<Hud snapshot={snapshot} />);
    expect(screen.queryByTestId('wave-perfect')).toBeNull();
    expect(screen.queryByTestId('wave-enso')).toBeNull();
  });

  it.each([['full', 'glitch', PERFECT_ENSO_ALPHA], ['reduced', 'calm', PERFECT_ENSO_ALPHA / 2]] as const)(
    'effects=%s: the label, and the enso beside the header in the %s style',
    (effects, style, alpha) => {
      updateSettings({ effects });
      render(<Hud snapshot={snapshot} perfectWave={3} />);
      expect(screen.getByTestId('wave-perfect')).toHaveTextContent('perfect');
      const enso = screen.getByTestId<HTMLCanvasElement>('wave-enso');
      expect(enso.dataset.inkStyle).toBe(style);
      expect(enso.width).toBe(INK_SHEETS.enso.cellW);
      expect(enso.height).toBe(INK_SHEETS.enso.cellH);
      expect(enso.getAttribute('aria-hidden')).toBe('true');
      expect(enso.style.getPropertyValue('--ink-alpha')).toBe(String(alpha));
      // The wave label itself is untouched.
      expect(screen.getByTestId('wave')).toHaveTextContent(/^wave 3$/);
    },
  );

  it('effects=off: the label alone says it; the enso is decoration', () => {
    updateSettings({ effects: 'off' });
    render(<Hud snapshot={snapshot} perfectWave={3} />);
    expect(screen.getByTestId('wave-perfect')).toHaveTextContent('perfect');
    expect(screen.queryByTestId('wave-enso')).toBeNull();
  });

  it('the mark belongs to the wave it was earned on, and goes with the header when the header is hidden', () => {
    const { rerender } = render(<Hud snapshot={snapshot} perfectWave={3} />);
    expect(screen.getByTestId('wave-perfect')).toBeInTheDocument();
    // The next wave's intro hides the header, and the mark with it.
    rerender(<Hud snapshot={{ ...snapshot, wave: 4, status: 'waveIntro' }} waveLabelHidden perfectWave={null} />);
    expect(screen.queryByTestId('wave-perfect')).toBeNull();
    expect(screen.queryByTestId('wave-enso')).toBeNull();
    // A stale mark never shows on a later wave.
    rerender(<Hud snapshot={{ ...snapshot, wave: 4 }} perfectWave={3} />);
    expect(screen.queryByTestId('wave-perfect')).toBeNull();
    // Nor while the header is hidden, even for the right wave.
    rerender(<Hud snapshot={snapshot} waveLabelHidden perfectWave={3} />);
    expect(screen.queryByTestId('wave-perfect')).toBeNull();
  });

  it('each perfect wave draws its own circle', () => {
    updateSettings({ effects: 'full' });
    const { rerender } = render(<Hud snapshot={snapshot} perfectWave={3} />);
    const first = screen.getByTestId('wave-enso');
    rerender(<Hud snapshot={{ ...snapshot, wave: 4 }} perfectWave={4} />);
    expect(screen.getByTestId('wave-enso')).not.toBe(first);
  });
});

describe('Hud: a perfect wave that gave a heart back', () => {
  beforeEach(() => { localStorage.clear(); resetSettingsCache(); });
  afterEach(() => { localStorage.clear(); resetSettingsCache(); });

  it('says so in the label and pops the pip that came back', () => {
    const { container } = render(<Hud snapshot={{ ...snapshot, lives: 2 }} perfectWave={snapshot.wave} heartBack />);
    expect(screen.getByTestId('wave-perfect')).toHaveTextContent('perfect · heart back');
    const pips = [...container.querySelectorAll('.hud-pip')];
    expect(pips.map((p) => p.classList.contains('hud-pip-back'))).toEqual([false, true, false]);
  });

  it('a perfect wave with nothing to give back is just perfect', () => {
    const { container } = render(<Hud snapshot={snapshot} perfectWave={snapshot.wave} />);
    expect(screen.getByTestId('wave-perfect')).toHaveTextContent(/^perfect$/);
    expect(container.querySelector('.hud-pip-back')).toBeNull();
    expect(screen.queryByTestId('pip-tick')).toBeNull();
  });

  // The flick of ink through the pip is decoration: the pip and the label
  // above are the state, and are there at every level.
  it.each([['full', 'glitch', HEART_BACK_ALPHA], ['reduced', 'calm', HEART_BACK_ALPHA / 2]] as const)(
    'at effects=%s a %s flick is drawn under the pip that came back',
    (effects, style, alpha) => {
      updateSettings({ effects });
      render(<Hud snapshot={{ ...snapshot, lives: 2 }} perfectWave={snapshot.wave} heartBack />);
      const tick = screen.getByTestId<HTMLCanvasElement>('pip-tick');
      expect(tick.dataset.inkStyle).toBe(style);
      expect(tick.width).toBe(INK_SHEETS.tick.cellW);
      expect(tick.height).toBe(INK_SHEETS.tick.cellH);
      expect(tick.getAttribute('aria-hidden')).toBe('true');
      expect(tick.style.getPropertyValue('--ink-alpha')).toBe(String(alpha));
      // Two lives: the second pip from the left is the one that came back.
      expect(tick.style.getPropertyValue('--pip-index')).toBe('1');
      expect(tick.parentElement).toBe(screen.getByTestId('lives'));
    },
  );

  it('at effects=off there is no flick: the label and the pip still say it', () => {
    updateSettings({ effects: 'off' });
    render(<Hud snapshot={{ ...snapshot, lives: 2 }} perfectWave={snapshot.wave} heartBack />);
    expect(screen.queryByTestId('pip-tick')).toBeNull();
    expect(screen.getByTestId('wave-perfect')).toHaveTextContent('perfect · heart back');
    expect(screen.getByTestId('lives').querySelectorAll('.hud-pip-live')).toHaveLength(2);
  });

  it('the flick goes when the mark does, and each heart back draws its own', () => {
    updateSettings({ effects: 'full' });
    const { rerender } = render(<Hud snapshot={{ ...snapshot, lives: 2 }} perfectWave={3} heartBack />);
    const first = screen.getByTestId('pip-tick');
    rerender(<Hud snapshot={{ ...snapshot, lives: 3, wave: 4 }} perfectWave={4} heartBack />);
    expect(screen.getByTestId('pip-tick')).not.toBe(first);
    rerender(<Hud snapshot={{ ...snapshot, lives: 3, wave: 5 }} perfectWave={null} />);
    expect(screen.queryByTestId('pip-tick')).toBeNull();
  });
});

describe('Hud: what the last kill scored', () => {
  it('shows nothing before a kill', () => {
    render(<Hud snapshot={snapshot} />);
    expect(screen.queryByTestId('score-gain')).toBeNull();
  });

  it('shows the points, and the speed part only when there was one', () => {
    const { rerender } = render(<Hud snapshot={snapshot} lastGain={{ points: 340, speedBonus: 85 }} />);
    expect(screen.getByTestId('score-gain')).toHaveTextContent('+340 speed +85');
    rerender(<Hud snapshot={snapshot} lastGain={{ points: 255, speedBonus: 0 }} />);
    expect(screen.getByTestId('score-gain')).toHaveTextContent(/^\+255$/);
    expect(screen.queryByTestId('score-gain-speed')).toBeNull();
  });
});

describe('Hud romaji help (kana phase 1 design §6.2)', () => {
  const aoi: Card = { id: 'aoi', kanji: '青い', kana: ['あおい'], gloss: 'blue', pos: 'adj', jlpt: 5, source: 'jlpt' };
  beforeEach(() => { localStorage.clear(); resetSettingsCache(); resetKanaSolid(); });
  afterEach(() => { localStorage.clear(); resetSettingsCache(); resetKanaSolid(); });

  it('puts the romaji under the reading flank on Always, leaving the reading as it was', () => {
    updateSettings({ romajiHelp: 'always' });
    render(<Hud snapshot={snapshot} lastWon={aoi} />);
    expect(screen.getByTestId('flank-reading')).toHaveTextContent(/^あおい$/);
    expect(screen.getByTestId('flank-romaji')).toHaveTextContent(/^aoi$/);
  });

  it('shows none on Off', () => {
    updateSettings({ romajiHelp: 'off' });
    render(<Hud snapshot={snapshot} lastWon={aoi} />);
    expect(screen.queryByTestId('flank-romaji')).toBeNull();
  });

  it('on Auto, shows it until every kana is solid', async () => {
    updateSettings({ romajiHelp: 'auto' });
    render(<Hud snapshot={snapshot} lastWon={aoi} />);
    expect(screen.getByTestId('flank-romaji')).toHaveTextContent('aoi'); // solid kana unknown yet
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ solid: ['あ', 'お', 'い'] })));
    await act(async () => { await refreshKanaSolid(); });
    expect(screen.queryByTestId('flank-romaji')).toBeNull();
    vi.restoreAllMocks();
  });

  it('shows none in kana mode, whose gloss flank is the romaji', () => {
    updateSettings({ romajiHelp: 'always' });
    const ka: Card = { id: 'kana-h-ka', kanji: null, kana: ['か'], gloss: 'ka', pos: 'kana', jlpt: null, source: 'kana' };
    render(<Hud snapshot={{ ...snapshot, mode: 'kana' }} lastWon={ka} />);
    expect(screen.getByTestId('flank-reading')).toHaveTextContent(/^か$/);
    expect(screen.getByTestId('flank-gloss')).toHaveTextContent(/^ka$/);
    expect(screen.queryByTestId('flank-romaji')).toBeNull();
  });

  it('shows none with nothing won', () => {
    updateSettings({ romajiHelp: 'always' });
    render(<Hud snapshot={snapshot} />);
    expect(screen.queryByTestId('flank-romaji')).toBeNull();
  });
});
