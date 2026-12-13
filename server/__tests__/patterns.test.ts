import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app';
import type { DbHandle } from '../db/connect';
import { attempts, cards, runs, wrongSubmits } from '../db/schema';
import {
  computeHours, computeKanaMixups, computeKanjiWeakness, computePatterns, computeRetention, computeSessionMinutes,
  computeWrongAnswers, editDistance, foldKana,
} from '../patterns';
import { STATS } from '../statsConfig';
import { makeTestDb } from '../testDb';
import { statsPatternsSchema } from '../../src/shared/api';

type AttemptRow = typeof attempts.$inferSelect;
type CardRow = typeof cards.$inferSelect;
type WrongSubmitRow = typeof wrongSubmits.$inferSelect;

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
// Local noon, so hour-of-day assertions do not depend on the machine's timezone.
const NOW = new Date(2026, 7, 1, 12, 0, 0).getTime();

let nextId = 1;
function attempt(cardId: string, createdAt: number, overrides: Partial<AttemptRow> = {}): AttemptRow {
  return {
    id: nextId++, runId: 'run-x', cardId, mode: 'reading', outcome: 'kill', msToFirstKey: 100, msToKill: 900, msOnWord: null,
    backspaceCount: 0, hintShown: false, wasTargeted: true, comeback: false, lapse: false, airborneCount: 1,
    speedLevel: 1, createdAt, ...overrides,
  };
}
const kill = (cardId: string, at: number, overrides: Partial<AttemptRow> = {}): AttemptRow =>
  attempt(cardId, at, overrides);
const miss = (cardId: string, at: number, overrides: Partial<AttemptRow> = {}): AttemptRow =>
  attempt(cardId, at, { outcome: 'miss', msToKill: null, ...overrides });

function card(id: string, kanji: string | null, kana: string[], gloss = id): CardRow {
  return { id, kanji, kana, gloss, pos: 'n', jlpt: 5, tier: 1, source: 'jlpt', listVersion: 'v1' };
}
const deck = (...rows: CardRow[]): Map<string, CardRow> => new Map(rows.map((c) => [c.id, c]));

describe('computeKanjiWeakness', () => {
  const cards5 = deck(
    card('nichiyou', '日曜日', ['にちようび']),
    card('mainichi', '毎日', ['まいにち']),
    card('hito', '人', ['ひと']),
    card('kana-only', null, ['すごい']),
    card('okurigana', '食べる', ['たべる']),
  );
  const times = (n: number, make: (i: number) => AttemptRow): AttemptRow[] => Array.from({ length: n }, (_, i) => make(i));

  it('counts a kanji across every word it is in, once per attempt, and names the words it was missed in', () => {
    const result = computeKanjiWeakness(
      [
        ...times(3, (i) => kill('nichiyou', i)), miss('nichiyou', 10), miss('nichiyou', 11),
        ...times(2, (i) => kill('mainichi', 20 + i)), miss('mainichi', 30),
      ],
      cards5,
    );
    // 日 is in both words: 8 attempts, 3 misses. It is twice in 日曜日 and still counts once per attempt.
    expect(result.rows.find((r) => r.kanji === '日')).toEqual({ kanji: '日', words: 2, attempts: 8, misses: 3, examples: ['日曜日', '毎日'] });
    // 曜 has 5 attempts and 2 misses (0.4), 日 has 3 of 8 (0.375), 毎 has only 3 attempts and is not ranked.
    expect(result.rows.map((r) => r.kanji)).toEqual(['曜', '日']);
    expect(result.ranked).toBe(2);
  });

  it('ranks by miss rate, and leaves out a kanji never missed or seen too little', () => {
    const result = computeKanjiWeakness(
      [
        ...times(STATS.patternsMinSample, (i) => kill('hito', i)), // never missed
        ...times(STATS.patternsMinSample - 1, (i) => miss('okurigana', 100 + i)), // one attempt short
      ],
      cards5,
    );
    expect(result).toEqual({ ranked: 0, rows: [] });
  });

  it('ignores recall attempts, kana-only words and kana inside a word', () => {
    const result = computeKanjiWeakness(
      [
        ...times(6, (i) => miss('hito', i, { mode: 'recall' })),
        ...times(6, (i) => miss('kana-only', 10 + i)),
        ...times(6, (i) => miss('okurigana', 20 + i)),
      ],
      cards5,
    );
    expect(result.rows).toEqual([{ kanji: '食', words: 1, attempts: 6, misses: 6, examples: ['食べる'] }]);
  });

  it('lists at most STATS.kanjiLimit kanji and says how many were ranked', () => {
    const many = Array.from({ length: STATS.kanjiLimit + 2 }, (_, i) => card(`c${i}`, String.fromCodePoint(0x4e00 + i), ['よみ']));
    const result = computeKanjiWeakness(
      many.flatMap((c, i) => times(STATS.patternsMinSample, (j) => miss(c.id, i * 10 + j))),
      deck(...many),
    );
    expect(result.rows).toHaveLength(STATS.kanjiLimit);
    expect(result.ranked).toBe(STATS.kanjiLimit + 2);
  });
});

describe('computeRetention', () => {
  it('buckets each attempt by the time since the word was last attempted, in either direction', () => {
    const t0 = NOW - 20 * DAY;
    const result = computeRetention(
      [
        kill('a', t0), // first ever: no gap, no bucket
        kill('a', t0 + 5 * MIN), // under 10 min
        miss('a', t0 + 5 * MIN + 30 * MIN), // 10 min to 1 h
        kill('a', t0 + 35 * MIN + 5 * HOUR, { mode: 'recall' }), // 1 h to 1 day
        miss('a', t0 + 35 * MIN + 5 * HOUR + 2 * DAY), // 1 to 3 days
        kill('a', t0 + 35 * MIN + 5 * HOUR + 2 * DAY + 5 * DAY), // 3 to 7 days
        miss('a', NOW - DAY), // over 7 days
        kill('b', NOW - HOUR), // b's first: no bucket
      ],
      NOW - 90 * DAY,
    );
    expect(result).toEqual([
      { attempts: 1, kills: 1, maxGapMs: 10 * MIN },
      { attempts: 1, kills: 0, maxGapMs: HOUR },
      { attempts: 1, kills: 1, maxGapMs: DAY },
      { attempts: 1, kills: 0, maxGapMs: 3 * DAY },
      { attempts: 1, kills: 1, maxGapMs: 7 * DAY },
      { attempts: 1, kills: 0, maxGapMs: null },
    ]);
  });

  it('a gap exactly on an edge belongs to the longer bucket', () => {
    const result = computeRetention([kill('a', NOW - DAY), kill('a', NOW - DAY + 10 * MIN)], NOW - 90 * DAY);
    expect(result.map((b) => b.attempts)).toEqual([0, 1, 0, 0, 0, 0]);
  });

  it('counts only attempts inside the window, but measures their gap from before it', () => {
    const since = NOW - 90 * DAY;
    const result = computeRetention(
      [kill('a', since - 10 * DAY), kill('a', since - 9 * DAY), miss('a', since + DAY)],
      since,
    );
    // The two old attempts are not counted. The third is, with a gap of 10 days.
    expect(result.map((b) => b.attempts)).toEqual([0, 0, 0, 0, 0, 1]);
    expect(result[5].kills).toBe(0);
  });
});

describe('computeSessionMinutes', () => {
  const minutesOf = (rows: AttemptRow[], since = NOW - 90 * DAY) => computeSessionMinutes(rows, since);

  it('has one bucket per five minutes and an open last one', () => {
    expect(minutesOf([]).map((b) => [b.fromMinute, b.toMinute])).toEqual([
      [0, 5], [5, 10], [10, 15], [15, 20], [20, 25], [25, 30], [30, null],
    ]);
  });

  it('measures from the first attempt of the session, across runs', () => {
    const t0 = NOW - 2 * DAY;
    const result = minutesOf([
      kill('a', t0), // minute 0
      miss('b', t0 + 4 * MIN + 59_000), // still minute 4
      kill('c', t0 + 5 * MIN, { runId: 'run-y' }), // minute 5, a new run, the same session
      kill('a', t0 + 13 * MIN), // 8 min after the last: same session, minute 13
      miss('b', t0 + 22 * MIN),
      kill('c', t0 + 31 * MIN),
      miss('a', t0 + 40 * MIN), // the open bucket takes everything from 30 on
    ]);
    expect(result.map((b) => [b.attempts, b.kills])).toEqual([[2, 1], [1, 1], [1, 1], [0, 0], [1, 0], [0, 0], [2, 1]]);
  });

  it('a pause longer than the session gap starts a new session at minute 0', () => {
    const t0 = NOW - 2 * DAY;
    const result = minutesOf([
      kill('a', t0), kill('a', t0 + 12 * MIN - 1), // 12 min later minus 1 ms: over the 10 min gap, a new session
      kill('a', t0 + 12 * MIN + STATS.sessionGapMs - 1), // exactly at the gap: still that session, minute 10
    ]);
    expect(result.map((b) => b.attempts)).toEqual([2, 0, 1, 0, 0, 0, 0]);
  });

  it('a session that began before the window keeps its real start', () => {
    const since = NOW - 90 * DAY;
    const result = minutesOf([kill('a', since - 7 * MIN), kill('a', since + MIN)], since);
    // Only the second attempt is counted, and it is 8 minutes into its session.
    expect(result.map((b) => b.attempts)).toEqual([0, 1, 0, 0, 0, 0, 0]);
  });
});

describe('computeHours', () => {
  it('buckets by local hour in three-hour blocks', () => {
    const at = (h: number, m = 0) => new Date(2026, 6, 20, h, m).getTime();
    const result = computeHours([kill('a', at(0)), miss('a', at(2, 59)), kill('a', at(3)), kill('a', at(21)), miss('a', at(23, 59))]);
    expect(result.map((b) => [b.fromHour, b.toHour])).toEqual([[0, 3], [3, 6], [6, 9], [9, 12], [12, 15], [15, 18], [18, 21], [21, 24]]);
    expect(result.map((b) => [b.attempts, b.kills])).toEqual([[2, 1], [1, 1], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [2, 1]]);
  });
});

describe('foldKana and editDistance', () => {
  it('folds katakana to hiragana and trims, and leaves the rest alone', () => {
    expect(foldKana(' ネコ ')).toBe('ねこ');
    expect(foldKana('コーヒー')).toBe('こーひー');
    expect(foldKana('ひとk')).toBe('ひとk');
  });

  it('counts single-character edits, and gives up past the limit', () => {
    expect(editDistance('ひと', 'ひと', 1)).toBe(0);
    expect(editDistance('ひろ', 'ひと', 1)).toBe(1); // one wrong
    expect(editDistance('ひ', 'ひと', 1)).toBe(1); // one short
    expect(editDistance('ひとと', 'ひと', 1)).toBe(1); // one extra
    expect(editDistance('いぬ', 'ひと', 1)).toBe(2);
    expect(editDistance('あ', 'あいうえお', 1)).toBe(2); // length alone rules it out: reported as over the limit
  });
});

describe('computeWrongAnswers', () => {
  const pool = deck(card('hito', '人', ['ひと']), card('inu', '犬', ['いぬ']), card('neko', '猫', ['ねこ', 'ネコ']), card('ima', '今', ['いま']));
  let id = 1;
  const wrong = (submittedKana: string, airborneCardIds: string[], matchedOtherCardId: string | null = null): WrongSubmitRow =>
    ({ id: id++, runId: 'run-x', submittedKana, airborneCardIds, matchedOtherCardId, createdAt: NOW - HOUR });

  it('sorts each wrong answer into exactly one of typo, confusion and other', () => {
    const result = computeWrongAnswers(
      [
        wrong('ひろ', ['hito', 'inu']), // one character off a falling word: typo
        wrong('ネk', ['neko']), // katakana folded, one off: typo
        wrong('いま', ['hito'], 'ima'), // another word's reading, typed whole: confusion
        wrong('いま', ['inu'], 'ima'),
        wrong('ねこ', ['inu'], 'neko'),
        wrong('さかな', ['hito', 'inu']), // nothing like anything falling: other
      ],
      pool,
    );
    expect(result).toMatchObject({ total: 6, typo: 2, confusion: 3, other: 1 });
    expect(result.confusions).toEqual([
      { cardId: 'ima', kanji: '今', kana: 'いま', gloss: 'ima', count: 2 },
      { cardId: 'neko', kanji: '猫', kana: 'ねこ', gloss: 'neko', count: 1 },
    ]);
  });

  it('a confusion is a confusion even when it is also one character from a falling word', () => {
    // いぬ typed while いま falls: one character apart, but it is a real word from the pool.
    const result = computeWrongAnswers([wrong('いぬ', ['ima'], 'inu')], pool);
    expect(result).toMatchObject({ typo: 0, confusion: 1, other: 0 });
  });

  it('a typo is judged against words that were falling, not the whole pool', () => {
    const result = computeWrongAnswers([wrong('ひろ', ['inu'])], pool);
    expect(result).toMatchObject({ typo: 0, confusion: 0, other: 1 });
  });

  it('counts a confusion with a card that no longer exists, and cannot name it', () => {
    const result = computeWrongAnswers([wrong('かぜ', ['hito'], 'gone')], pool);
    expect(result).toMatchObject({ total: 1, confusion: 1 });
    expect(result.confusions).toEqual([]);
  });

  it('is all zeros with no wrong answers', () => {
    expect(computeWrongAnswers([], pool)).toEqual({ total: 0, typo: 0, confusion: 0, other: 0, confusions: [] });
  });
});

describe('computePatterns and GET /api/stats/patterns', () => {
  let cleanup: (() => void) | null = null;
  afterEach(() => {
    cleanup?.();
    cleanup = null;
  });

  function seed(handle: DbHandle, now: number): { reading: CardRow; other: CardRow } {
    const [reading, other] = handle.sqlite
      .prepare(`SELECT id FROM cards WHERE source = 'jlpt' AND jlpt = 5 AND kanji IS NOT NULL AND length(kanji) = 1 ORDER BY id LIMIT 2`)
      .all()
      .map((r) => handle.db.select().from(cards).all().find((c) => c.id === (r as { id: string }).id)!);
    handle.db.insert(runs).values({ id: 'run-1', startedAt: now - DAY, mode: 'reading', pool: 'n5', appVersion: 't', listVersion: 't' }).run();
    const put = (cardId: string, outcome: 'kill' | 'miss', createdAt: number): void => {
      handle.db.insert(attempts).values({
        runId: 'run-1', cardId, mode: 'reading', outcome, msToFirstKey: 100, msToKill: outcome === 'kill' ? 900 : null,
        backspaceCount: 0, hintShown: false, wasTargeted: true, airborneCount: 1, speedLevel: 1, createdAt,
      }).run();
    };
    for (let i = 0; i < 4; i++) put(reading.id, 'kill', now - DAY + i * MIN);
    put(reading.id, 'miss', now - DAY + 4 * MIN);
    put(reading.id, 'miss', now - DAY + 6 * MIN);
    put(reading.id, 'kill', now - 100 * DAY); // before the window
    put('ghost-card', 'miss', now - HOUR); // no such card
    put(reading.id, 'kill', now + HOUR); // dated after now
    handle.db.insert(wrongSubmits).values([
      { runId: 'run-1', submittedKana: other.kana[0], airborneCardIds: [reading.id], matchedOtherCardId: other.id, createdAt: now - DAY },
      { runId: 'run-1', submittedKana: 'んんんんん', airborneCardIds: [reading.id], matchedOtherCardId: null, createdAt: now - DAY },
      { runId: 'run-1', submittedKana: 'んんんんん', airborneCardIds: [reading.id], matchedOtherCardId: null, createdAt: now - 100 * DAY },
    ]).run();
    return { reading, other };
  }

  it('counts the window only, skips unknown cards and anything dated after now', () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const { reading, other } = seed(t.handle, NOW);
    const patterns = computePatterns(t.handle, NOW);

    expect(patterns.windowDays).toBe(90);
    expect(patterns.minSample).toBe(STATS.patternsMinSample);
    expect(patterns.attempts).toBe(6);
    expect(patterns.kanji).toEqual({
      ranked: 1,
      rows: [{ kanji: reading.kanji, words: 1, attempts: 6, misses: 2, examples: [reading.kanji] }],
    });
    // The first attempt in the window is 99 days after the one before the window: the longest bucket.
    expect(patterns.retention.map((b) => b.attempts)).toEqual([5, 0, 0, 0, 0, 1]);
    expect(patterns.retention[0].kills).toBe(3);
    expect(patterns.minutes.map((b) => b.attempts)).toEqual([5, 1, 0, 0, 0, 0, 0]);
    expect(patterns.hours.reduce((sum, b) => sum + b.attempts, 0)).toBe(6);
    expect(patterns.wrong).toEqual({
      total: 2, typo: 0, confusion: 1, other: 1,
      confusions: [{ cardId: other.id, kanji: other.kanji, kana: other.kana[0], gloss: other.gloss, count: 1 }],
    });
  });

  it('is empty, in full shape, on a database with no attempts', () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const patterns = computePatterns(t.handle, NOW);
    expect(patterns.attempts).toBe(0);
    expect(patterns.kanji).toEqual({ ranked: 0, rows: [] });
    expect(patterns.retention).toHaveLength(6);
    expect(patterns.minutes).toHaveLength(7);
    expect(patterns.hours).toHaveLength(8);
    expect(patterns.wrong.total).toBe(0);
  });

  it('the route answers 200 with a body the shared schema accepts, empty and seeded', async () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const app = buildApp(t.handle);
    const empty = await app.request('/api/stats/patterns');
    expect(empty.status).toBe(200);
    const emptyBody: unknown = await empty.json();
    expect(() => statsPatternsSchema.parse(emptyBody)).not.toThrow();

    seed(t.handle, Date.now());
    const seeded = await app.request('/api/stats/patterns');
    const body = statsPatternsSchema.parse(await seeded.json());
    expect(body.attempts).toBe(6);
  });

  it('does not change the overview', async () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    seed(t.handle, Date.now());
    const app = buildApp(t.handle);
    const before = await (await app.request('/api/stats/overview')).json() as { learned: unknown; lapses: unknown };
    await app.request('/api/stats/patterns');
    const after = await (await app.request('/api/stats/overview')).json() as { learned: unknown; lapses: unknown };
    expect(after.learned).toEqual(before.learned);
    expect(after.lapses).toEqual(before.lapses);
  });
});

/** Kana phase 4 design §3: kana read as another kana. */
describe('computeKanaMixups', () => {
  let id = 1;
  const wrong = (airborneCardIds: string[], matchedOtherCardId: string | null): WrongSubmitRow =>
    ({ id: id++, runId: 'run-k', submittedKana: '', airborneCardIds, matchedOtherCardId, createdAt: NOW - HOUR });

  it('takes a falling look-alike of the typed kana first, then the oldest falling kana', () => {
    const result = computeKanaMixups([
      wrong(['kana-k-a', 'kana-k-shi'], 'kana-k-tsu'), // シ is ツ's look-alike, though ア is older
      wrong(['kana-h-ka', 'kana-h-ki'], 'kana-h-ta'), // no look-alike falling: the oldest, か
    ], 7);
    expect(result.total).toBe(2);
    expect(result.kanaAttempts).toBe(7);
    expect(result.pairs).toEqual([
      { seen: { id: 'kana-h-ka', glyph: 'か', sound: 'ka' }, typed: { id: 'kana-h-ta', glyph: 'た', sound: 'ta' }, count: 1 },
      { seen: { id: 'kana-k-shi', glyph: 'シ', sound: 'shi' }, typed: { id: 'kana-k-tsu', glyph: 'ツ', sound: 'tsu' }, count: 1 },
    ]);
  });

  it('leaves out an answer matched to a word, matched to nothing, or with no kana falling', () => {
    const result = computeKanaMixups([
      wrong(['kana-h-a'], 'n5-0001'),
      wrong(['kana-h-a'], null),
      wrong(['n5-0002'], 'kana-h-i'),
    ], 3);
    expect(result).toEqual({ kanaAttempts: 3, total: 0, pairs: [] });
  });

  it('keeps pairs directed, most first, at most five', () => {
    const rows = [
      ...Array.from({ length: 3 }, () => wrong(['kana-k-shi'], 'kana-k-tsu')),
      wrong(['kana-k-tsu'], 'kana-k-shi'),
      ...['kana-h-i', 'kana-h-u', 'kana-h-e', 'kana-h-o', 'kana-h-ka'].map((typed) => wrong(['kana-h-a'], typed)),
    ];
    const { pairs, total } = computeKanaMixups(rows, 9);
    expect(total).toBe(9);
    expect(pairs).toHaveLength(STATS.confusionLimit);
    expect(pairs[0]).toMatchObject({ seen: { glyph: 'シ' }, typed: { glyph: 'ツ' }, count: 3 });
    expect(pairs.some((p) => p.seen.glyph === 'ツ' && p.typed.glyph === 'シ')).toBe(false); // cut: fifth place goes by table order
  });
});

describe('computePatterns with kana runs', () => {
  let done: (() => void) | null = null;
  afterEach(() => {
    done?.();
    done = null;
  });

  it("counts a kana run's wrong answers as kana mix-ups, never as word wrong answers", () => {
    const t = makeTestDb();
    done = t.cleanup;
    const { handle } = t;
    handle.db.insert(runs).values({ id: 'run-k', startedAt: NOW - DAY, mode: 'kana', pool: 'katakana', appVersion: 't', listVersion: 't' }).run();
    handle.db.insert(attempts).values({
      runId: 'run-k', cardId: 'kana-k-shi', mode: 'kana', outcome: 'kill', msToFirstKey: 100, msToKill: 900,
      backspaceCount: 0, hintShown: false, wasTargeted: true, airborneCount: 1, speedLevel: 1, createdAt: NOW - DAY,
    }).run();
    handle.db.insert(wrongSubmits).values([
      { runId: 'run-k', submittedKana: 'つ', airborneCardIds: ['kana-k-shi'], matchedOtherCardId: 'kana-k-tsu', createdAt: NOW - DAY },
      { runId: 'run-k', submittedKana: 'ぬぬ', airborneCardIds: ['kana-k-shi'], matchedOtherCardId: null, createdAt: NOW - DAY },
    ]).run();
    const patterns = statsPatternsSchema.parse(computePatterns(handle, NOW));
    expect(patterns.wrong.total).toBe(0);
    expect(patterns.kanaMixups).toMatchObject({ kanaAttempts: 1, total: 1 });
    expect(patterns.kanaMixups?.pairs[0]).toMatchObject({ seen: { glyph: 'シ' }, typed: { glyph: 'ツ' }, count: 1 });
  });
});
