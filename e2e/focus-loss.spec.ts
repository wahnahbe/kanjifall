import { expect, test, type Page } from '@playwright/test';
import { clearCeremony, engineSnapshot, nextAirborneReading } from './helpers';

const timeMs = async (page: Page): Promise<number> => (await engineSnapshot(page)).timeMs;

/** The overlay is up, the words are out of sight, and the engine's clock is
 *  not moving. */
async function expectHeld(page: Page): Promise<void> {
  await expect(page.getByTestId('pause')).toBeVisible();
  await expect(page.locator('.pixi-host canvas')).toBeHidden();
  expect((await engineSnapshot(page)).status).toBe('paused');
  const heldAt = await timeMs(page);
  await page.waitForTimeout(600);
  expect(await timeMs(page)).toBe(heldAt);
}

async function expectRunning(page: Page): Promise<void> {
  await expect(page.getByTestId('pause')).toBeHidden();
  await expect(page.locator('.pixi-host canvas')).toBeVisible();
  const from = await timeMs(page);
  await expect.poll(() => timeMs(page)).toBeGreaterThan(from);
}

/**
 * Looking away pauses the run (src/ui/useEngine.ts: window `blur`, and
 * `visibilitychange` once the document is hidden). The events are dispatched
 * by hand: a headless page never really loses focus, which is also why its
 * clock keeps running for the "still running" halves of this test.
 *
 * Reading on N2: no other spec plays N2. The run is never finished, so
 * nothing it introduces is stored and it costs the shared budget nothing.
 */
test('losing focus pauses the run, and it resumes where it stopped', async ({ page }) => {
  await page.goto('/?seed=42&mode=reading&pool=n2');
  await clearCeremony(page);
  expect(await nextAirborneReading(page, 1)).not.toBeNull(); // a word is falling
  await expectRunning(page);

  // The window loses focus.
  await page.evaluate(() => { window.dispatchEvent(new Event('blur')); });
  await expectHeld(page);
  const lives = (await engineSnapshot(page)).lives;
  await page.keyboard.press('Escape');
  await expectRunning(page);

  // The tab is hidden. `document.hidden` is read-only, so it is shadowed on
  // the document itself for the length of the event.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
    delete (document as { hidden?: boolean }).hidden;
  });
  await expectHeld(page);

  // Coming back does not resume by itself: the player does.
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
  expect((await engineSnapshot(page)).status).toBe('paused');
  await page.getByTestId('resume-button').click();
  await expectRunning(page);

  // Neither pause cost anything.
  const after = await engineSnapshot(page);
  expect(after.status).toBe('playing');
  expect(after.lives).toBe(lives);
  expect(after.wrongSubmits).toBe(0);
});
