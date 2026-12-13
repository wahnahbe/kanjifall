// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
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
import { KANA_CARDS } from '../../shared/kana';
import { AcquisitionCeremony } from '../screens/AcquisitionCeremony';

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

