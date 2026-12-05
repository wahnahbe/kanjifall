// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSettingsCache, updateSettings } from '../../data/settings';
import type { Card } from '../../engine/types';
import { BLOOM_ALPHA, INK_SHEETS } from '../../render/inkFlipbook';

vi.mock('../../audio/sfx', () => ({
  sfx: { tierFanfare: vi.fn(), ceremonyChime: vi.fn() },
}));
import { InkBloom } from '../InkBloom';
import { AcquisitionCeremony } from '../screens/AcquisitionCeremony';

const neko: Card = { id: 'neko', kanji: '猫', kana: ['ねこ'], gloss: 'cat', pos: 'n', jlpt: 5, source: 'jlpt' };
const inu: Card = { id: 'inu', kanji: '犬', kana: ['いぬ'], gloss: 'dog', pos: 'n', jlpt: 5, source: 'jlpt' };

describe('InkBloom', () => {
  beforeEach(() => { localStorage.clear(); resetSettingsCache(); });
  afterEach(() => { localStorage.clear(); resetSettingsCache(); });

  it('is one flipbook cell, hidden from assistive tech', () => {
    updateSettings({ effects: 'full' });
    render(<InkBloom />);
    const canvas = screen.getByTestId<HTMLCanvasElement>('ceremony-bloom');
    expect(canvas.width).toBe(INK_SHEETS.bloom.cellW);
    expect(canvas.height).toBe(INK_SHEETS.bloom.cellH);
    expect(canvas.getAttribute('aria-hidden')).toBe('true');
  });

  it.each([['full', BLOOM_ALPHA], ['reduced', BLOOM_ALPHA / 2]] as const)(
    'at effects=%s it shows at alpha %s',
    (effects, alpha) => {
      updateSettings({ effects });
      render(<InkBloom />);
      expect(screen.getByTestId('ceremony-bloom').style.getPropertyValue('--ink-alpha')).toBe(String(alpha));
    },
  );

  it('is decoration: absent at effects=off', () => {
    updateSettings({ effects: 'off' });
    render(<InkBloom />);
    expect(screen.queryByTestId('ceremony-bloom')).toBeNull();
  });
});

describe('the ceremony bloom', () => {
  beforeEach(() => { localStorage.clear(); resetSettingsCache(); });
  afterEach(() => { localStorage.clear(); resetSettingsCache(); });

  it('each new word gets its own drop of ink', async () => {
    updateSettings({ effects: 'full' });
    render(<AcquisitionCeremony cards={[neko, inu]} onIntroduced={vi.fn()} onComplete={vi.fn()} />);
    const first = screen.getByTestId('ceremony-bloom');
    await userEvent.keyboard('neko{Enter}');
    expect(screen.getByTestId('ceremony')).toHaveTextContent('犬');
    const second = screen.getByTestId('ceremony-bloom');
    // A fresh element, so the canvas and its fade-in both start over.
    expect(second).not.toBe(first);
  });

  it('the ceremony is whole without it at effects=off', () => {
    updateSettings({ effects: 'off' });
    render(<AcquisitionCeremony cards={[neko]} onIntroduced={vi.fn()} onComplete={vi.fn()} />);
    expect(screen.getByTestId('ceremony')).toHaveTextContent('猫');
    expect(screen.queryByTestId('ceremony-bloom')).toBeNull();
  });
});
