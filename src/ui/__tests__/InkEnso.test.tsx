// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSettingsCache, updateSettings } from '../../data/settings';
import type { Card } from '../../engine/types';
import { ENSO_ALPHA, INK_SHEETS } from '../../render/inkFlipbook';

vi.mock('../../audio/sfx', () => ({
  sfx: { tierFanfare: vi.fn(), ceremonyChime: vi.fn() },
}));
vi.mock('../../audio/speech', () => ({
  SPEECH_WAIT_MS: 4000,
  speech: { speak: vi.fn(), warm: vi.fn(), forget: vi.fn() },
}));
import { InkEnso } from '../InkEnso';
import { AcquisitionCeremony } from '../screens/AcquisitionCeremony';

const neko: Card = { id: 'neko', kanji: '猫', kana: ['ねこ'], gloss: 'cat', pos: 'n', jlpt: 5, source: 'jlpt' };
const inu: Card = { id: 'inu', kanji: '犬', kana: ['いぬ'], gloss: 'dog', pos: 'n', jlpt: 5, source: 'jlpt' };

describe('InkEnso', () => {
  beforeEach(() => { localStorage.clear(); resetSettingsCache(); });
  afterEach(() => { localStorage.clear(); resetSettingsCache(); });

  it('is one flipbook cell, hidden from assistive tech', () => {
    updateSettings({ effects: 'full' });
    render(<InkEnso />);
    const canvas = screen.getByTestId<HTMLCanvasElement>('ceremony-enso');
    expect(canvas.width).toBe(INK_SHEETS.enso.cellW);
    expect(canvas.height).toBe(INK_SHEETS.enso.cellH);
    expect(canvas.getAttribute('aria-hidden')).toBe('true');
  });

  it.each([['full', ENSO_ALPHA], ['reduced', ENSO_ALPHA / 2]] as const)(
    'at effects=%s it shows at alpha %s',
    (effects, alpha) => {
      updateSettings({ effects });
      render(<InkEnso />);
      expect(screen.getByTestId('ceremony-enso').style.getPropertyValue('--ink-alpha')).toBe(String(alpha));
    },
  );

  it.each([['full', 'glitch'], ['reduced', 'calm']] as const)(
    'at effects=%s it plays the %s style',
    (effects, style) => {
      updateSettings({ effects });
      render(<InkEnso />);
      const canvas = screen.getByTestId<HTMLCanvasElement>('ceremony-enso');
      expect(canvas.dataset.inkStyle).toBe(style);
      // Both styles share one cell, so the canvas and its CSS box never change.
      expect(canvas.width).toBe(INK_SHEETS.enso.cellW);
      expect(canvas.height).toBe(INK_SHEETS.enso.cellH);
    },
  );

  it('is decoration: absent at effects=off', () => {
    updateSettings({ effects: 'off' });
    render(<InkEnso />);
    expect(screen.queryByTestId('ceremony-enso')).toBeNull();
  });
});

describe('the ceremony enso', () => {
  beforeEach(() => { localStorage.clear(); resetSettingsCache(); });
  afterEach(() => { localStorage.clear(); resetSettingsCache(); });

  it('each new word gets its own circle', async () => {
    updateSettings({ effects: 'full' });
    render(<AcquisitionCeremony cards={[neko, inu]} onIntroduced={vi.fn()} onComplete={vi.fn()} />);
    const first = screen.getByTestId('ceremony-enso');
    await userEvent.keyboard('neko{Enter}');
    expect(screen.getByTestId('ceremony')).toHaveTextContent('犬');
    const second = screen.getByTestId('ceremony-enso');
    // A fresh element, so the canvas and its fade-in both start over.
    expect(second).not.toBe(first);
  });

  it('the ceremony is whole without it at effects=off', () => {
    updateSettings({ effects: 'off' });
    render(<AcquisitionCeremony cards={[neko]} onIntroduced={vi.fn()} onComplete={vi.fn()} />);
    expect(screen.getByTestId('ceremony')).toHaveTextContent('猫');
    expect(screen.queryByTestId('ceremony-enso')).toBeNull();
  });
});
