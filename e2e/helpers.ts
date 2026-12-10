import { toRomaji } from 'wanakana';
import type { Page } from '@playwright/test';

/**
 * Shared by first-wave.spec.ts, focus-loss.spec.ts and synonyms.spec.ts.
 * game.spec.ts and import.spec.ts keep their own older copies of the same
 * ideas; these differ in two ways that the newer specs need.
 */

/**
 * The keys that type `reading` into the game's romaji buffer. wanakana writes
 * ん before a や-row or vowel kana as "n'" (きんようび -> kin'youbi), and the
 * buffer takes letters and "-" only (InputBuffer.ts), so the apostrophe would
 * be dropped and the word could never be typed. "nn" is the same ん on an IME,
 * and is what the buffer expects.
 */
export function keysFor(reading: string): string {
  return toRomaji(reading).replace(/n'/g, 'nn');
}

export function engineSnapshot(page: Page) {
  return page.evaluate(() => window.__kotoba!.snapshot());
}

/**
 * From a run's start to 'playing', typing through whatever ceremony shows.
 * It does not assume there is one: the daily budget of new words is shared by
 * every spec in the run (server/plan.ts, computeBudget), and with none left a
 * wave starts with no ceremony and passes through 'waveIntro' too briefly to
 * be seen. Returns the readings it was shown, in order.
 */
export async function clearCeremony(page: Page): Promise<string[]> {
  const shown: string[] = [];
  await page.waitForFunction(() =>
    window.__kotoba?.snapshot().status === 'playing'
    || document.querySelector('[data-testid="ceremony"]') !== null);
  while ((await engineSnapshot(page)).status !== 'playing') {
    const reading = await page.getByTestId('ceremony-reading').textContent({ timeout: 2000 }).catch(() => null);
    if (reading === null) continue; // between the last card and 'playing'
    shown.push(reading);
    await page.keyboard.type(keysFor(reading), { delay: 20 });
    await page.keyboard.press('Enter');
    // The next card, or no ceremony at all, before reading it again.
    await page.waitForFunction((previous) => {
      const el = document.querySelector('[data-testid="ceremony-reading"]');
      return el === null || el.textContent !== previous
        || window.__kotoba?.snapshot().status === 'playing';
    }, reading, { timeout: 2000 }).catch(() => undefined); // two cards may share a reading
  }
  return shown;
}

/** Waits for a word to be in the air and returns its reading, or null once
 *  the run has moved past `wave` (or ended) with nothing left to type. */
export async function nextAirborneReading(page: Page, wave: number): Promise<string | null> {
  await page.waitForFunction((startWave) => {
    const snap = window.__kotoba?.snapshot();
    return !!snap && (snap.wave > startWave || snap.status === 'gameOver' || !!snap.firstAirborneReading);
  }, wave);
  const snap = await engineSnapshot(page);
  if (snap.wave > wave || snap.status === 'gameOver') return null;
  return snap.firstAirborneReading ?? null;
}

export async function typeAndSubmit(page: Page, reading: string): Promise<void> {
  await page.keyboard.type(keysFor(reading), { delay: 30 });
  await page.keyboard.press('Enter');
}
