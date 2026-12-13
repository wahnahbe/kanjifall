import { expect, test } from '@playwright/test';
import { toRomaji } from 'wanakana';
import {
  clearCeremony, engineSnapshot, nextAirborneReading, pauseWithEscape, typeAndSubmit,
} from './helpers';

/**
 * Kana phase 1 (docs/superpowers/specs/2026-12-12-kana-phase-1-design.md):
 * the first-run question, kana mode, the kana ceremony, and romaji help.
 *
 * The question is asked only of a database with no runs, and the e2e
 * database gets runs from every other spec, in whatever order they run. So
 * the first test answers the title's request for today with `runs: 0`, the
 * one thing it changes; everything after the question is the real server.
 * No other spec plays the Hiragana pool, so its plan here is a new player's.
 */

const HIRAGANA_A_ROW = ['あ', 'い', 'う', 'え', 'お'];

test.describe('a new player', () => {
  // The other specs start with the question answered (playwright.config.ts).
  test.use({ storageState: { cookies: [], origins: [] } });

  test('who cannot read hiragana is asked, then taught it in kana mode', async ({ page }) => {
    await page.route('**/api/stats/today', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), runs: 0, readingRuns: 0 } });
    });
    await page.goto('/?seed=42');
    const question = page.getByTestId('kana-question');
    await expect(question).toContainText('Can you read hiragana?');
    await expect(question).toContainText('Esc: skip');

    // No: a Hiragana run in kana mode, from the あ row, with its ceremony.
    await page.keyboard.press('n');
    await expect(page.getByTestId('ceremony')).toBeVisible();
    await expect(page.locator('.ceremony-word')).toHaveText(new RegExp(`^[${HIRAGANA_A_ROW.join('')}]$`));
    await expect(page.getByTestId('ceremony-example')).toBeVisible();
    // Its memory hook, and its stroke picture beside it, served and loaded
    // (kana phase 5 design §4.2, §5.2).
    await expect(page.getByTestId('ceremony-hook')).not.toBeEmpty();
    await expect(page.getByRole('img', { name: /^Stroke order for [あいうえお]: [23] strokes$/ })).toBeVisible();
    const shown = await clearCeremony(page);
    expect(shown.length).toBeGreaterThan(0);
    for (const romaji of shown) expect(['a', 'i', 'u', 'e', 'o']).toContain(romaji);

    // A kana falls, and its romaji clears it.
    const snap = await engineSnapshot(page);
    expect(snap.mode).toBe('kana');
    const kana = await nextAirborneReading(page, snap.wave);
    expect(kana).not.toBeNull();
    expect(HIRAGANA_A_ROW).toContain(kana);
    await typeAndSubmit(page, kana!);
    await expect(page.getByTestId('flank-reading')).toHaveText(kana!);
    await expect(page.getByTestId('flank-gloss')).toHaveText(toRomaji(kana!));
    // Kana mode's gloss flank is the romaji: no second line under the reading.
    await expect(page.getByTestId('flank-romaji')).toHaveCount(0);

    // The answer is kept: back on the title, nothing is asked again.
    await pauseWithEscape(page);
    await page.getByTestId('end-run-button').click();
    await expect(page.getByTestId('results')).toBeVisible();
    const settings = await page.evaluate(() => JSON.parse(localStorage.getItem('kotoba-settings-v1') ?? '{}'));
    expect(settings).toMatchObject({ kanaAnswer: 'no', romajiHelp: 'auto' });
  });
});

test('romaji help on Always: under the reading in the ceremony and the flank, never before a kill', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('kotoba-settings-v1', JSON.stringify({
      sound: true, volume: 0.6, voice: true, effects: 'full', crt: false, startPace: 'normal',
      kanaAnswer: 'yes', romajiHelp: 'always',
    }));
  });
  // N2 Reading, abandoned mid-wave so nothing is stored (budget.setup.ts).
  await page.goto('/?seed=7&mode=reading&pool=n2');
  await page.waitForFunction(() =>
    window.__kotoba?.snapshot().status === 'playing'
    || document.querySelector('[data-testid="ceremony"]') !== null);
  if (await page.getByTestId('ceremony').isVisible()) {
    const reading = await page.getByTestId('ceremony-reading').textContent();
    await expect(page.getByTestId('ceremony-romaji')).toHaveText(toRomaji(reading!));
  }
  await clearCeremony(page);

  await expect(page.getByTestId('flank-romaji')).toHaveCount(0);
  const reading = await nextAirborneReading(page, (await engineSnapshot(page)).wave);
  expect(reading).not.toBeNull();
  await typeAndSubmit(page, reading!);
  await expect(page.getByTestId('flank-reading')).toHaveText(reading!);
  await expect(page.getByTestId('flank-romaji')).toHaveText(toRomaji(reading!));
});

/**
 * Kana phase 2 (docs/superpowers/specs/2026-12-12-kana-phase-2-design.md
 * §2): the Katakana pool is open from the start. No other spec plays it, so
 * this is a new player's plan: the ア row, then a falling katakana.
 */
test('a Katakana kana run teaches the ア row and clears a falling katakana', async ({ page }) => {
  const KATAKANA_A_ROW = ['ア', 'イ', 'ウ', 'エ', 'オ'];
  await page.goto('/?seed=11&mode=kana&pool=katakana');
  await expect(page.getByTestId('ceremony')).toBeVisible();
  await expect(page.locator('.ceremony-word')).toHaveText(new RegExp(`^[${KATAKANA_A_ROW.join('')}]$`));
  const shown = await clearCeremony(page);
  for (const romaji of shown) expect(['a', 'i', 'u', 'e', 'o']).toContain(romaji);

  const snap = await engineSnapshot(page);
  expect(snap.mode).toBe('kana');
  const kana = await nextAirborneReading(page, snap.wave);
  expect(KATAKANA_A_ROW).toContain(kana);
  await typeAndSubmit(page, kana!);
  await expect(page.getByTestId('flank-reading')).toHaveText(kana!);
  await expect(page.getByTestId('flank-gloss')).toHaveText(toRomaji(kana!));
});

/**
 * Kana phase 3 (docs/superpowers/specs/2026-12-12-kana-phase-3-design.md
 * §2): the placement wave. It clears a few kana fast and ends the run; the
 * server then holds them placed: solid for romaji help, and met in the plan.
 * It clears none of the あ row (nor ぢ, づ, を, whose romaji first clears
 * another kana), so the new player's test above still opens on the あ row
 * whichever runs first.
 */
test('a placement wave places the kana cleared fast, and the results say so', async ({ page, request }) => {
  const SKIP = new Set([...HIRAGANA_A_ROW, 'ぢ', 'づ', 'を']);
  await page.goto('/?seed=5&mode=kana&pool=placement:hiragana');
  await page.waitForFunction(() => window.__kotoba?.snapshot().status === 'playing');
  await expect(page.getByTestId('ceremony')).toHaveCount(0); // nothing is taught
  await expect(page.getByTestId('lives')).toHaveCount(0); // no hearts

  const placed: string[] = [];
  while (placed.length < 4) {
    const handle = await page.waitForFunction((skip) => {
      const readings = window.__kotoba?.snapshot().airborneReadings ?? [];
      return readings.find((r) => !skip.includes(r)) ?? false;
    }, [...SKIP], { timeout: 20_000 });
    const kana = (await handle.jsonValue()) as string;
    await typeAndSubmit(page, kana);
    placed.push(kana);
    SKIP.add(kana);
  }

  await pauseWithEscape(page);
  await page.getByTestId('end-run-button').click();
  await expect(page.getByTestId('results')).toBeVisible();
  await expect(page.getByTestId('placement-line')).toHaveText(/^Placed \d+ of 104 hiragana/);
  await expect(page.getByTestId('placement-line')).toContainText('the rows start from あ'); // no あ-row kana placed
  await expect(page.getByTestId('best-score')).toHaveCount(0);

  const solid = (await (await request.get('/api/kana/solid')).json()) as { solid: string[] };
  for (const kana of placed) expect(solid.solid).toContain(kana);

  // Kana phase 4 (docs/superpowers/specs/2026-12-12-kana-phase-4-design.md
  // §2): the kana chart shows each placed kana solid, with its time, and a
  // kana no spec plays as not met.
  await page.goto('/');
  await page.getByTestId('stats-button').click();
  await page.getByRole('tab', { name: 'Kana' }).click();
  for (const kana of placed) {
    const cell = page.locator('[data-testid^="kana-cell-kana-h-"]', {
      has: page.locator('.kana-cell-glyph', { hasText: new RegExp(`^${kana}$`) }),
    });
    await expect(cell).toHaveAttribute('data-state', 'solid');
    await expect(cell).toContainText('●');
    await expect(cell).toContainText(/\d\.\d s/);
  }
  await page.getByTestId('kana-script-katakana').click();
  await expect(page.getByTestId('kana-cell-kana-k-who')).toHaveAttribute('data-state', 'new');
  await expect(page.getByTestId('kana-cell-kana-k-who')).toContainText('○');
});
