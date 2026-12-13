import { expect, test } from '@playwright/test';
import { clearCeremony, engineSnapshot, nextAirborneReading, typeAndSubmit } from './helpers';

/**
 * Listening mode, as far as a browser with no ears can tell: the run starts,
 * the replay key is taken without touching the answer, a word typed from its
 * reading is cleared and shown, and a run that could not be heard is refused.
 * What is said, and when, is unit-tested (src/audio/__tests__/listeningVoice.test.ts);
 * nothing here listens.
 */

test('listening mode: a marker falls, Space is the replay key, the reading clears it', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/?seed=42&mode=listening&pool=n5');
  await clearCeremony(page);

  const reading = await nextAirborneReading(page, 1);
  if (reading === null) throw new Error('wave 1 ended before a word could be typed');
  expect((await engineSnapshot(page)).mode).toBe('listening');
  await expect(page.getByTestId('listen-hint')).toContainText('Space');

  // The replay key is not an answer key: nothing is typed, nothing is
  // submitted, and the run goes on.
  await page.keyboard.press('Space');
  const afterReplay = await engineSnapshot(page);
  expect(afterReplay.bufferRomaji).toBe('');
  expect(afterReplay.wrongSubmits).toBe(0);
  expect(afterReplay.status).toBe('playing');

  await typeAndSubmit(page, reading);
  await expect(page.getByTestId('score')).not.toHaveText('0');
  // The kill is where the word is shown: its reading is on the flank.
  await expect(page.getByTestId('flank-reading')).toContainText(reading);
  await expect(page.getByTestId('flank-gloss')).not.toBeEmpty();
});

test('listening mode: with sound off the run is not started, and the chooser says why', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('kotoba-settings-v1', JSON.stringify({
      sound: false, volume: 0.6, voice: true, effects: 'off', crt: false, startPace: 'normal', kanaAnswer: 'yes',
    }));
  });
  await page.goto('/?seed=42&mode=listening&pool=n5');
  await expect(page.getByTestId('listening-unavailable')).toContainText('Sound is off');
  await expect(page.getByTestId('begin-button')).toBeDisabled();
  await expect(page.getByTestId('game-screen')).toHaveCount(0);

  await page.getByTestId('listening-enable').click();
  await expect(page.getByTestId('listening-unavailable')).toHaveCount(0);
  await expect(page.getByTestId('begin-button')).toBeEnabled();
});
