// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getSettings, resetSettingsCache, updateSettings } from '../../data/settings';
import type { Card, EngineSnapshot } from '../../engine/types';
import { Hud } from '../hud/Hud';
import { GameScreen } from '../screens/GameScreen';
import { SetupScreen } from '../screens/SetupScreen';

/** Listening mode on the screens: the run chooser's availability rule, and
 *  what play shows of a word that was never on screen. */

beforeEach(() => {
  localStorage.clear();
  resetSettingsCache();
  // The chooser asks for its lists and its tier preview; neither matters here.
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('no server'))));
});
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  resetSettingsCache();
});

const snapshot: EngineSnapshot = {
  status: 'playing', mode: 'listening', score: 0, lives: 3, wave: 1, combo: 0, maxCombo: 0,
  kills: 1, wrongSubmits: 0, bufferKana: '', bufferRomaji: '', lockedIds: [], missed: [], timeMs: 0,
  maxWaves: 0, cleared: false,
};
const neko: Card = { id: 'neko', kanji: '猫', kana: ['ねこ'], gloss: 'cat', pos: 'noun', jlpt: 5, source: 'jlpt' };

describe('the run chooser offers listening', () => {
  const onBegin = vi.fn();
  const renderSetup = (initialMode?: 'listening') => render(
    <SetupScreen loading={false} error={null} onBegin={onBegin} onBack={() => {}} onImport={() => {}}
      initialListSelection={null} initialMode={initialMode} />,
  );
  beforeEach(() => onBegin.mockClear());

  it('as the third mode, after reading and recall, and begins a listening run', async () => {
    renderSetup();
    const modes = [...document.querySelectorAll('[data-testid^="mode-"]')].map((el) => el.getAttribute('data-testid'));
    expect(modes.slice(0, 3)).toEqual(['mode-reading', 'mode-recall', 'mode-listening']);
    await userEvent.click(screen.getByTestId('mode-listening'));
    expect(screen.queryByTestId('listening-unavailable')).toBeNull();
    await userEvent.click(screen.getByTestId('begin-button'));
    expect(onBegin).toHaveBeenCalledWith('listening', 'n5');
  });

  it.each([
    ['sound is off', { sound: false }, /Sound is off/],
    ['the voice is off', { voice: false }, /Speak words is off/],
    ['the volume is at zero', { volume: 0 }, /volume is at zero/],
  ])('when %s: says why and where, and will not begin a silent run', async (_name, settings, why) => {
    updateSettings(settings);
    renderSetup();
    // The other modes are untouched by it.
    expect(screen.getByTestId('begin-button')).toBeEnabled();
    await userEvent.click(screen.getByTestId('mode-listening'));
    expect(screen.getByTestId('listening-unavailable')).toHaveTextContent(why);
    expect(screen.getByTestId('listening-unavailable')).toHaveTextContent(/Settings/);
    expect(screen.getByTestId('begin-button')).toBeDisabled();
    await userEvent.click(screen.getByTestId('begin-button'));
    expect(onBegin).not.toHaveBeenCalled();
    await userEvent.click(screen.getByTestId('mode-recall'));
    expect(screen.queryByTestId('listening-unavailable')).toBeNull();
    expect(screen.getByTestId('begin-button')).toBeEnabled();
  });

  it('turns it on from the chooser, and the run can then begin', async () => {
    updateSettings({ sound: false, voice: false });
    renderSetup('listening'); // opened on listening, as App does for a refused URL run
    expect(screen.getByTestId('begin-button')).toBeDisabled();
    await userEvent.click(screen.getByTestId('listening-enable'));
    expect(getSettings()).toMatchObject({ sound: true, voice: true });
    await waitFor(() => expect(screen.queryByTestId('listening-unavailable')).toBeNull());
    await userEvent.click(screen.getByTestId('begin-button'));
    expect(onBegin).toHaveBeenCalledWith('listening', 'n5');
  });
});

describe('what play shows in listening mode', () => {
  it('a kill puts the sound to its word: kanji and reading on one flank, the gloss on the other', () => {
    render(<Hud snapshot={snapshot} lastWon={neko} />);
    expect(screen.getByTestId('flank-reading')).toHaveTextContent(/^猫 ねこ$/);
    expect(screen.getByTestId('flank-gloss')).toHaveTextContent(/^cat$/);
  });

  it('a kana-only word shows its reading alone', () => {
    render(<Hud snapshot={snapshot} lastWon={{ ...neko, kanji: null }} />);
    expect(screen.getByTestId('flank-reading')).toHaveTextContent(/^ねこ$/);
  });

  it('the other modes\' flank is the reading alone, as before', () => {
    render(<Hud snapshot={{ ...snapshot, mode: 'reading' }} lastWon={neko} />);
    expect(screen.getByTestId('flank-reading')).toHaveTextContent(/^ねこ$/);
  });

  const game = (snap: EngineSnapshot) => (
    <GameScreen snapshot={snap} hostRef={{ current: null }} introCards={[]} planNotice={null} tierAdvance={null}
      revengePool={[]} onIntroduced={() => {}} onIntroComplete={() => {}} onRevenge={() => {}}
      onPlayAgain={() => {}} onTitle={() => {}} />
  );

  it('names the replay key while a listening run is being played, and in no other mode', () => {
    const { rerender } = render(game(snapshot));
    expect(screen.getByTestId('listen-hint')).toHaveTextContent(/Space/);
    rerender(game({ ...snapshot, status: 'paused' }));
    expect(screen.queryByTestId('listen-hint')).toBeNull();
    rerender(game({ ...snapshot, mode: 'reading' }));
    expect(screen.queryByTestId('listen-hint')).toBeNull();
  });
});
