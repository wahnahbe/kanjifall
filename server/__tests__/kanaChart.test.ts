import { afterEach, describe, expect, it } from 'vitest';
import { kanaChartSchema } from '../../src/shared/api';
import { KANA_CARDS } from '../../src/shared/kana';
import { buildApp } from '../app';
import { computeKanaChart, median } from '../kanaChart';
import { makeTestDb } from '../testDb';

/** Kana phase 4 design §2.2: the kana chart's data. */

const NOW = new Date(2026, 11, 12, 12, 0, 0).getTime();
const HOUR = 3_600_000;

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
});

function setup() {
  const t = makeTestDb();
  cleanup = t.cleanup;
  let clock = NOW - 10 * HOUR;
  let n = 0;
  const run = (pool: string, mode = 'kana'): string => {
    n += 1;
    t.handle.sqlite
      .prepare(`INSERT INTO runs (id, started_at, mode, pool, app_version, list_version) VALUES (?, ?, ?, ?, 'test', 'kana-v1')`)
      .run(`run-${n}`, clock, mode, pool);
    return `run-${n}`;
  };
  const attempt = (runId: string, cardId: string, outcome: 'kill' | 'miss', msOnWord: number | null = null, mode = 'kana') => {
    clock += 60_000;
    t.handle.sqlite
      .prepare(
        `INSERT INTO attempts (run_id, card_id, mode, outcome, ms_to_first_key, ms_to_kill, ms_on_word,
           backspace_count, hint_shown, was_targeted, airborne_count, speed_level, created_at)
         VALUES (?, ?, ?, ?, 100, ?, ?, 0, 0, 1, 1, 1, ?)`,
      )
      .run(runId, cardId, mode, outcome, outcome === 'kill' ? 1_000 : null, outcome === 'kill' ? msOnWord : null, clock);
  };
  const introduce = (cardId: string) =>
    t.handle.sqlite.prepare(`INSERT INTO introductions (card_id, run_id, introduced_at) VALUES (?, 'run-1', ?)`).run(cardId, clock);
  const cell = (id: string) => {
    const chart = computeKanaChart(t.handle, NOW);
    return [...chart.hiragana, ...chart.katakana].find((c) => c.id === id)!;
  };
  return { t, run, attempt, introduce, cell };
}

describe('the kana chart', () => {
  it('lists every kana of each script in table order, new on an empty database', () => {
    const { t } = setup();
    const chart = kanaChartSchema.parse(computeKanaChart(t.handle, NOW));
    expect(chart.hiragana.map((c) => c.id)).toEqual(KANA_CARDS.hiragana.map((c) => c.id));
    expect(chart.katakana).toHaveLength(116);
    expect(chart.hiragana[0]).toEqual({ id: 'kana-h-a', glyph: 'あ', sound: 'a', state: 'new', medianMs: null, clears: 0 });
    expect(chart.speedBarMs).toBe(1_500);
    expect(chart.medianClears).toBe(10);
  });

  it('marks a met kana learning, and solid by the row gate’s rule', () => {
    const { run, attempt, introduce, cell } = setup();
    const r = run('hiragana');
    introduce('kana-h-a');
    expect(cell('kana-h-a').state).toBe('learning');
    attempt(r, 'kana-h-a', 'kill', 900);
    attempt(r, 'kana-h-a', 'kill', 900);
    expect(cell('kana-h-a').state).toBe('learning');
    attempt(r, 'kana-h-a', 'kill', 900);
    expect(cell('kana-h-a').state).toBe('solid');
  });

  it('counts a placed kana solid', () => {
    const { run, attempt, cell } = setup();
    attempt(run('placement:katakana'), 'kana-k-shi', 'kill', 800);
    expect(cell('kana-k-shi').state).toBe('solid');
    expect(cell('kana-k-shi').medianMs).toBe(800); // a placement clear is a real clear
  });

  it('takes the median of the last ten kana-mode clears', () => {
    const { run, attempt, cell, introduce } = setup();
    introduce('kana-h-ka');
    const r = run('hiragana');
    attempt(r, 'kana-h-ka', 'kill', 9_000); // the eleventh from last: left out
    for (const ms of [500, 600, 700, 800, 900, 1_000, 1_100, 1_200, 1_300, 1_400]) attempt(r, 'kana-h-ka', 'kill', ms);
    attempt(r, 'kana-h-ka', 'miss'); // not a clear
    expect(cell('kana-h-ka')).toMatchObject({ medianMs: 950, clears: 10 });
  });

  it('gives ティ its sound, ti', () => {
    const { cell } = setup();
    expect(cell('kana-k-thi')).toMatchObject({ glyph: 'ティ', sound: 'ti' });
  });

  it('is served at /api/stats/kana', async () => {
    const { t } = setup();
    const res = await buildApp(t.handle).request('/api/stats/kana');
    expect(res.status).toBe(200);
    expect(kanaChartSchema.parse(await res.json()).hiragana).toHaveLength(104);
  });
});

describe('median', () => {
  it('is the middle value, or the mean of the middle two', () => {
    expect(median([])).toBeNull();
    expect(median([3])).toBe(3);
    expect(median([1, 9, 5])).toBe(5);
    expect(median([1, 2, 3, 4])).toBe(3); // 2.5 rounded
  });
});
