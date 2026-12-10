import { expect, test } from '@playwright/test';
import { clearCeremony, engineSnapshot, nextAirborneReading, typeAndSubmit } from './helpers';

const LIST_NAME = 'e2e-synonyms';
/** Two made-up kana words with one gloss between them. Neither is in the
 *  bundled data or in import.spec.ts's list, so both import as new custom
 *  cards, and the importer has no rule against two cards sharing a gloss
 *  (server/listImport.ts tells cards apart by word and reading only). */
const TWINS = ['ぺけまる', 'ぽこもこ'] as const;
const GLOSS = 'e2e twin';

/**
 * Recall mode shows the gloss, and any card of the pool with that gloss is a
 * right answer (GameEngine's synonymKana, matcher.ts's third tier). A list of
 * exactly two same-gloss cards makes that certain whatever the seed: whichever
 * twin falls, the other one's reading is the synonym.
 */
test('recall mode: the reading of another card with the same gloss clears the word', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('start-button').click();
  await page.getByTestId('import-button').click();
  await page.getByTestId('import-name').fill(LIST_NAME);
  await page.getByTestId('import-text').fill(TWINS.map((kana) => `${kana},${kana},${GLOSS}`).join('\n'));
  await page.getByTestId('preview-button').click();
  await expect(page.getByTestId('save-button')).toHaveText(/Save 2 words/);
  await page.getByTestId('save-button').click();
  await expect(page.getByTestId('setup')).toBeVisible();

  // By name: import.spec.ts saves a list of its own in the same database.
  const lists = (await (await page.request.get('/api/lists')).json()) as { id: number; name: string }[];
  const listId = lists.find((list) => list.name === LIST_NAME)!.id;

  await page.goto(`/?seed=42&mode=recall&pool=list:${listId}`);
  // Two cards to introduce, or none if the day's shared budget is spent; the
  // synonyms come from the pool, taught or not, so either way will do.
  await clearCeremony(page);

  const falling = await nextAirborneReading(page, 1);
  expect(TWINS).toContain(falling);
  const other = TWINS.find((kana) => kana !== falling)!;

  await typeAndSubmit(page, other);

  const snap = await engineSnapshot(page);
  expect(snap.kills).toBe(1);
  expect(snap.wrongSubmits).toBe(0);
  expect(snap.score).toBeGreaterThan(0);
  await expect(page.getByTestId('score')).not.toHaveText('0');
  // It was the falling word that died, not a word spelled the way we typed:
  // it is the word now shown as won, and nothing else was in the air.
  await expect(page.getByTestId('flank-reading')).toHaveText(falling!);
  await expect(page.getByTestId('flank-gloss')).toHaveText(GLOSS);
  expect(snap.firstAirborneReading).toBeNull();
});
