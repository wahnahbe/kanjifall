// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Card } from '../../engine/types';

vi.mock('../../audio/sfx', () => ({ sfx: { tierFanfare: vi.fn(), ceremonyChime: vi.fn() } }));
vi.mock('../../audio/speech', () => ({
  SPEECH_WAIT_MS: 4000,
  speech: { speak: vi.fn(), warm: vi.fn(), forget: vi.fn() },
}));
const words: Card[] = [
  { id: 'w-kasa', kanji: '傘', kana: ['かさ'], gloss: 'umbrella', pos: 'n', jlpt: 5, source: 'jlpt' },
  { id: 'w-ai', kanji: '愛', kana: ['あい'], gloss: 'love', pos: 'n', jlpt: 5, source: 'jlpt' },
  { id: 'w-camera', kanji: null, kana: ['カメラ'], gloss: 'camera', pos: 'n', jlpt: 5, source: 'jlpt' },
];
vi.mock('../../data/loader', () => ({ loadPool: vi.fn(async () => ({ cards: words, listVersion: 'v' })) }));

import { speech } from '../../audio/speech';
import { ALL_KANA_CARDS, KANA_CARDS } from '../../shared/kana';
import { kanaHook } from '../../shared/kanaHooks';
import { KANA_STROKE_COUNTS } from '../../shared/kanaStrokes';
import { AcquisitionCeremony, STROKES_DIR } from '../screens/AcquisitionCeremony';

const byId = (id: string) => KANA_CARDS.hiragana.find((c) => c.id === id)!;

/** Kana phase 1 design §5. */
describe('the kana ceremony', () => {
  it('shows the kana, its romaji where the reading goes, no meaning line, and an example', async () => {
    render(<AcquisitionCeremony cards={[byId('kana-h-ka')]} onIntroduced={vi.fn()} onComplete={vi.fn()} />);
    const view = screen.getByTestId('ceremony');
    expect(view.querySelector('.ceremony-label')).toHaveTextContent('New kana');
    expect(view.querySelector('.ceremony-word')).toHaveTextContent('か');
    expect(screen.getByTestId('ceremony-reading')).toHaveTextContent('ka');
    expect(view.querySelector('.ceremony-gloss')).toBeNull();
    const example = await screen.findByTestId('ceremony-example');
    expect(example).toHaveTextContent('かさ');
    expect(example).toHaveTextContent('kasa');
    expect(example).toHaveTextContent('umbrella');
    expect(speech.speak).toHaveBeenCalledWith(byId('kana-h-ka'), 4000);
  });

  it('chooses the example against what is met, this ceremony included', async () => {
    render(
      <AcquisitionCeremony cards={[byId('kana-h-a'), byId('kana-h-i')]} onIntroduced={vi.fn()} onComplete={vi.fn()} />,
    );
    // あい: い is in this ceremony, so nothing in it is unmet.
    expect(await screen.findByTestId('ceremony-example')).toHaveTextContent('あい');
  });

  it('is typed once: the romaji clears it', async () => {
    const onIntroduced = vi.fn();
    render(<AcquisitionCeremony cards={[byId('kana-h-ka')]} onIntroduced={onIntroduced} onComplete={vi.fn()} />);
    await userEvent.keyboard('ka{Enter}');
    expect(onIntroduced).toHaveBeenCalledWith('kana-h-ka');
  });

  it('takes ぢ on its gloss, ji', async () => {
    const onIntroduced = vi.fn();
    render(<AcquisitionCeremony cards={[byId('kana-h-di')]} onIntroduced={onIntroduced} onComplete={vi.fn()} />);
    expect(screen.getByTestId('ceremony-reading')).toHaveTextContent('ji');
    await userEvent.keyboard('ji{Enter}');
    expect(onIntroduced).toHaveBeenCalledWith('kana-h-di');
  });

  it('leaves a word ceremony as it was: no example', () => {
    render(<AcquisitionCeremony cards={[words[0]]} onIntroduced={vi.fn()} onComplete={vi.fn()} />);
    expect(screen.getByTestId('ceremony-reading')).toHaveTextContent('かさ');
    expect(screen.getByTestId('ceremony').querySelector('.ceremony-label')).toHaveTextContent('New word');
    expect(screen.queryByTestId('ceremony-example')).toBeNull();
  });
});

describe('romaji help in a word ceremony (kana phase 1 design §6.2)', () => {
  it('is under the reading on Always, and not in a kana ceremony', async () => {
    const { updateSettings, resetSettingsCache } = await import('../../data/settings');
    localStorage.clear();
    resetSettingsCache();
    updateSettings({ romajiHelp: 'always' });
    const { unmount } = render(<AcquisitionCeremony cards={[words[0]]} onIntroduced={vi.fn()} onComplete={vi.fn()} />);
    expect(screen.getByTestId('ceremony-reading')).toHaveTextContent(/^かさ$/);
    expect(screen.getByTestId('ceremony-romaji')).toHaveTextContent(/^kasa$/);
    unmount();
    render(<AcquisitionCeremony cards={[byId('kana-h-ka')]} onIntroduced={vi.fn()} onComplete={vi.fn()} />);
    expect(screen.queryByTestId('ceremony-romaji')).toBeNull();
    updateSettings({ romajiHelp: 'off' });
    localStorage.clear();
    resetSettingsCache();
  });

  it('is absent on Off', async () => {
    const { updateSettings, resetSettingsCache } = await import('../../data/settings');
    resetSettingsCache();
    updateSettings({ romajiHelp: 'off' });
    render(<AcquisitionCeremony cards={[words[0]]} onIntroduced={vi.fn()} onComplete={vi.fn()} />);
    expect(screen.queryByTestId('ceremony-romaji')).toBeNull();
    localStorage.clear();
    resetSettingsCache();
  });
});

/** Kana phase 2 design §2, §3.1, §5. */
describe('katakana and kana words in the ceremony', () => {
  const kata = (id: string) => KANA_CARDS.katakana.find((c) => c.id === id)!;

  it("gives a katakana a loanword for its example, in katakana", async () => {
    render(<AcquisitionCeremony cards={[kata('kana-k-ka')]} onIntroduced={vi.fn()} onComplete={vi.fn()} />);
    const example = await screen.findByTestId('ceremony-example');
    expect(example).toHaveTextContent('カメラ');
    expect(example).toHaveTextContent('kamera');
  });

  it('introduces a kana word by the word ceremony, written as it is, typed in romaji', async () => {
    const onIntroduced = vi.fn();
    render(<AcquisitionCeremony cards={[words[2]]} onIntroduced={onIntroduced} onComplete={vi.fn()} />);
    const view = screen.getByTestId('ceremony');
    expect(view.querySelector('.ceremony-label')).toHaveTextContent('New word');
    expect(view).toHaveTextContent('カメラ');
    expect(view).not.toHaveTextContent('かめら');
    expect(screen.queryByTestId('ceremony-example')).toBeNull();
    await userEvent.keyboard('kamera{Enter}');
    expect(onIntroduced).toHaveBeenCalledWith('w-camera');
  });
});


/** Kana phase 5 design §4.2, §5.2. */
describe('the hook and the stroke picture in the ceremony', () => {
  /** A stand-in for the browser's Image: each picture loads, or fails, when
   *  the test says so. */
  class FakeImage {
    static made: FakeImage[] = [];
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    src = '';
    constructor() {
      FakeImage.made.push(this);
    }
  }
  const realImage = globalThis.Image;
  beforeEach(() => {
    FakeImage.made = [];
    globalThis.Image = FakeImage as unknown as typeof Image;
  });
  afterEach(() => {
    globalThis.Image = realImage;
  });

  it("shows a kana's hook under its romaji", () => {
    render(<AcquisitionCeremony cards={[byId('kana-h-ka')]} onIntroduced={vi.fn()} onComplete={vi.fn()} />);
    expect(screen.getByTestId('ceremony-hook')).toHaveTextContent(kanaHook('kana-h-ka')!);
    const reading = screen.getByTestId('ceremony-reading');
    expect(reading.nextElementSibling).toBe(screen.getByTestId('ceremony-hook'));
  });

  it('shows no hook or picture for a word', () => {
    render(<AcquisitionCeremony cards={[words[0]]} onIntroduced={vi.fn()} onComplete={vi.fn()} />);
    expect(screen.queryByTestId('ceremony-hook')).toBeNull();
    expect(screen.queryByTestId('ceremony-strokes')).toBeNull();
    expect(FakeImage.made).toHaveLength(0);
  });

  it('shows the stroke picture beside the glyph once it loads, named for the kana and its strokes', () => {
    render(<AcquisitionCeremony cards={[byId('kana-h-ka')]} onIntroduced={vi.fn()} onComplete={vi.fn()} />);
    expect(screen.queryByTestId('ceremony-strokes')).toBeNull();
    const image = FakeImage.made.at(-1)!;
    expect(image.src).toBe(`${STROKES_DIR}/kana-h-ka.png`);
    act(() => image.onload?.());
    const picture = screen.getByRole('img', { name: 'Stroke order for か: 3 strokes' });
    expect(picture.style.getPropertyValue('--strokes')).toBe(`url("${STROKES_DIR}/kana-h-ka.png")`);
    expect(picture.parentElement?.querySelector('.ceremony-word')).toHaveTextContent('か');
  });

  it('says "1 stroke" for a one-stroke kana', () => {
    render(<AcquisitionCeremony cards={[byId('kana-h-ku')]} onIntroduced={vi.fn()} onComplete={vi.fn()} />);
    act(() => FakeImage.made.at(-1)!.onload?.());
    expect(screen.getByRole('img', { name: 'Stroke order for く: 1 stroke' })).toBeInTheDocument();
  });

  it('leaves the picture out when it fails to load', () => {
    render(<AcquisitionCeremony cards={[byId('kana-h-ka')]} onIntroduced={vi.fn()} onComplete={vi.fn()} />);
    act(() => FakeImage.made.at(-1)!.onerror?.());
    expect(screen.queryByTestId('ceremony-strokes')).toBeNull();
    expect(screen.getByTestId('ceremony-hook')).toBeInTheDocument();
  });
});

/** Kana phase 5 design §5: the pictures the build wrote. */
describe('the stroke pictures', () => {
  it('cover every kana card, each with 1 to 9 strokes (ぎゃ has 9)', () => {
    for (const card of ALL_KANA_CARDS) {
      expect(KANA_STROKE_COUNTS[card.id], card.id).toBeGreaterThanOrEqual(1);
      expect(KANA_STROKE_COUNTS[card.id], card.id).toBeLessThanOrEqual(9);
    }
    expect(Object.keys(KANA_STROKE_COUNTS)).toHaveLength(ALL_KANA_CARDS.length);
  });

  it('exist as files in public/strokes', () => {
    // Vitest runs from the project's root.
    for (const card of ALL_KANA_CARDS) expect(existsSync(resolve('public/strokes', `${card.id}.png`)), card.id).toBe(true);
  });

  it('give the base kana their standard stroke counts', () => {
    expect(KANA_STROKE_COUNTS['kana-h-a']).toBe(3);
    expect(KANA_STROKE_COUNTS['kana-h-ki']).toBe(4);
    expect(KANA_STROKE_COUNTS['kana-k-ne']).toBe(4);
    expect(KANA_STROKE_COUNTS['kana-k-ro']).toBe(3);
    expect(KANA_STROKE_COUNTS['kana-h-ga']).toBe(5);
    expect(KANA_STROKE_COUNTS['kana-h-pa']).toBe(4);
  });
});
