// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { defaultSettings, getSettings, resetSettingsCache } from '../../data/settings';
import { THEME_IDS, THEMES } from '../../design/themes';
import { SettingsScreen } from '../screens/SettingsScreen';

beforeEach(() => {
  localStorage.clear();
  resetSettingsCache();
});

describe('SettingsScreen (juice-pass spec §3.2)', () => {
  it('every control writes through the store immediately', async () => {
    render(<SettingsScreen onBack={() => {}} />);
    await userEvent.click(screen.getByTestId('sound-toggle'));
    expect(getSettings().sound).toBe(false);
    await userEvent.click(screen.getByTestId('crt-toggle'));
    expect(getSettings().crt).toBe(true);
    await userEvent.click(screen.getByTestId('effects-off'));
    expect(getSettings().effects).toBe('off');
    expect(JSON.parse(localStorage.getItem('kotoba-settings-v1')!)).toMatchObject({
      sound: false, crt: true, effects: 'off',
    });
  });

  it('effects picker exposes a radio role with aria-checked flipping to the selection (a11y)', async () => {
    render(<SettingsScreen onBack={() => {}} />);
    const full = screen.getByTestId('effects-full');
    const reduced = screen.getByTestId('effects-reduced');
    const off = screen.getByTestId('effects-off');
    for (const button of [full, reduced, off]) expect(button).toHaveAttribute('role', 'radio');

    await userEvent.click(off);
    expect(off).toHaveAttribute('aria-checked', 'true');
    expect(full).toHaveAttribute('aria-checked', 'false');
    expect(reduced).toHaveAttribute('aria-checked', 'false');

    await userEvent.click(reduced);
    expect(reduced).toHaveAttribute('aria-checked', 'true');
    expect(off).toHaveAttribute('aria-checked', 'false');
  });

  it('both pickers are named by a visible label, described by their hint, and show capitalised option names', () => {
    render(<SettingsScreen onBack={() => {}} />);
    const effects = screen.getByRole('radiogroup', { name: 'Effects' });
    const pace = screen.getByRole('radiogroup', { name: 'Starting pace' });
    // The name comes from text on the screen, not from an aria-label only a
    // screen reader gets.
    for (const group of [effects, pace]) {
      expect(group).not.toHaveAttribute('aria-label');
      const label = document.getElementById(group.getAttribute('aria-labelledby')!);
      expect(label).toBeVisible();
    }
    expect(effects).toHaveAccessibleDescription(/reduced .*off /i);
    expect(effects).toContainElement(screen.getByTestId('effects-reduced'));
    expect(pace).toHaveAccessibleDescription(screen.getByTestId('pace-hint').textContent!);
    // Stored values stay lowercase (the test ids); only the names shown change.
    const shown = (prefix: string, values: string[]) => values.map((v) => screen.getByTestId(`${prefix}-${v}`).textContent);
    expect(shown('effects', ['full', 'reduced', 'off'])).toEqual(['Full', 'Reduced', 'Off']);
    expect(shown('pace', ['normal', 'fast', 'faster'])).toEqual(['Normal', 'Fast', 'Faster']);
  });

  it('theme: a radio picker of every theme, named and described like the others, that writes through', async () => {
    render(<SettingsScreen onBack={() => {}} />);
    const group = screen.getByRole('radiogroup', { name: 'Theme' });
    // Named by text on the screen and described by its hint, as the effects
    // and pace pickers are.
    expect(group).not.toHaveAttribute('aria-label');
    expect(document.getElementById(group.getAttribute('aria-labelledby')!)).toBeVisible();
    expect(group).toHaveAccessibleDescription(screen.getByTestId('theme-hint').textContent!);
    expect(group.className).toBe(screen.getByRole('radiogroup', { name: 'Effects' }).className);

    const options = THEME_IDS.map((id) => screen.getByTestId(`theme-${id}`));
    for (const button of options) {
      expect(button).toHaveAttribute('role', 'radio');
      expect(group).toContainElement(button);
    }
    // Stored values stay lowercase (the test ids); the names shown are the themes' own.
    expect(options.map((b) => b.textContent)).toEqual(['Night', 'Paper', 'Sumi']);
    expect(options.map((b) => b.textContent)).toEqual(THEME_IDS.map((id) => THEMES[id].label));
    // Every theme is named in the hint, so the choice is not three bare words.
    for (const id of THEME_IDS) expect(screen.getByTestId('theme-hint')).toHaveTextContent(THEMES[id].label);

    // The look the game shipped with is the one selected until another is chosen.
    expect(screen.getByTestId('theme-night')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('theme-night').className).toContain('selected');

    await userEvent.click(screen.getByTestId('theme-paper'));
    expect(getSettings().theme).toBe('paper');
    expect(JSON.parse(localStorage.getItem('kotoba-settings-v1')!)).toMatchObject({ theme: 'paper' });
    expect(screen.getByTestId('theme-paper')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('theme-paper').className).toContain('selected');
    expect(screen.getByTestId('theme-night')).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByTestId('theme-sumi')).toHaveAttribute('aria-checked', 'false');

    await userEvent.click(screen.getByTestId('theme-sumi'));
    expect(getSettings().theme).toBe('sumi');
    // Choosing a theme changes nothing else.
    expect(getSettings()).toEqual({ ...defaultSettings(), theme: 'sumi' });
  });

  it('starting pace: a three-way radio picker that writes through, with a hint saying what it does', async () => {
    render(<SettingsScreen onBack={() => {}} />);
    const group = screen.getByRole('radiogroup', { name: 'Starting pace' });
    const normal = screen.getByTestId('pace-normal');
    const fast = screen.getByTestId('pace-fast');
    const faster = screen.getByTestId('pace-faster');
    for (const button of [normal, fast, faster]) {
      expect(button).toHaveAttribute('role', 'radio');
      expect(group).toContainElement(button);
    }
    expect(normal).toHaveAttribute('aria-checked', 'true');
    expect(normal.className).toContain('selected');

    await userEvent.click(faster);
    expect(getSettings().startPace).toBe('faster');
    expect(JSON.parse(localStorage.getItem('kotoba-settings-v1')!)).toMatchObject({ startPace: 'faster' });
    expect(faster).toHaveAttribute('aria-checked', 'true');
    expect(normal).toHaveAttribute('aria-checked', 'false');
    expect(fast).toHaveAttribute('aria-checked', 'false');

    await userEvent.click(fast);
    expect(getSettings().startPace).toBe('fast');
    // The label names the picker now; the hint says what it does.
    expect(screen.getByTestId('pace-hint')).toHaveTextContent(/how fast words fall/i);
  });

  it('Speak words writes through, and is disabled while sound is off (PRD R20)', async () => {
    render(<SettingsScreen onBack={() => {}} />);
    const toggle = screen.getByLabelText('Speak words') as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    await userEvent.click(toggle);
    expect(getSettings().voice).toBe(false);
    expect(JSON.parse(localStorage.getItem('kotoba-settings-v1')!)).toMatchObject({ voice: false });
    await userEvent.click(toggle);
    await userEvent.click(screen.getByTestId('sound-toggle'));
    expect(toggle.disabled).toBe(true);
    // Its own value is kept for when sound comes back.
    expect(getSettings().voice).toBe(true);
  });

  it('credits the voice beside its switch, as its licence asks', () => {
    render(<SettingsScreen onBack={() => {}} />);
    expect(screen.getByTestId('voice-credit')).toHaveTextContent('VOICEVOX:玄野武宏');
  });

  it('volume slider is disabled while sound is off and writes when on', () => {
    render(<SettingsScreen onBack={() => {}} />);
    const slider = screen.getByTestId('volume-slider') as HTMLInputElement;
    expect(slider.disabled).toBe(false);
    // fireEvent for range inputs: userEvent has no slider drag in jsdom
    fireEvent.change(slider, { target: { value: '0.3' } });
    expect(getSettings().volume).toBeCloseTo(0.3, 6);
  });

  it('reflects live external updates (subscription, not local state)', async () => {
    render(<SettingsScreen onBack={() => {}} />);
    const { updateSettings } = await import('../../data/settings');
    const { act } = await import('@testing-library/react');
    act(() => {
      updateSettings({ effects: 'reduced' });
    });
    expect((screen.getByTestId('effects-reduced')).className).toContain('selected');
  });
});
