import { toRomaji } from 'wanakana';
import { expect, type Page } from '@playwright/test';

/** Shared by every spec: how a test gets through a ceremony and types words. */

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
 * It does not assume there is one: a wave with nothing new to teach (a pool
 * already met, a replay, or the day's budget of new words spent - see
 * budget.setup.ts) starts with no ceremony and passes through 'waveIntro' too
 * briefly to be seen. Returns the readings it was shown, in order.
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

/**
 * Kills every remaining word of the wave in progress, one at a time as each
 * appears, until that wave ends. A single kill never fires the engine's
 * 'waveCleared', and that event (or 'gameOver') is what makes RunRecorder
 * send its buffered attempts and introductions (src/data/recorder.ts), so a
 * test that wants to see its words in the database plays the wave out.
 *
 * It watches the wave number, not the status: a wave with no ceremony passes
 * through 'waveIntro' too briefly to be seen, and a loop waiting for it can
 * play on through wave after wave until the test times out.
 */
export async function clearRestOfWave(page: Page): Promise<void> {
  const wave = (await engineSnapshot(page)).wave;
  for (;;) {
    const reading = await nextAirborneReading(page, wave);
    if (reading === null) return;
    await typeAndSubmit(page, reading);
  }
}

/** Pauses a run in play with Escape and waits for the pause screen. One press
 *  is not always enough: for a moment after a wave starts, an Escape with
 *  nothing typed is ignored on purpose (RESUME_ESCAPE_GRACE_MS in
 *  src/ui/useEngine.ts), so a press that lands there is made again. The
 *  status is read first, because a second Escape once paused would resume. */
export async function pauseWithEscape(page: Page): Promise<void> {
  await expect(async () => {
    if ((await engineSnapshot(page)).status !== 'paused') await page.keyboard.press('Escape');
    await expect(page.getByTestId('pause')).toBeVisible({ timeout: 300 });
  }).toPass({ timeout: 10_000 });
}
