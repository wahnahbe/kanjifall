import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { buildApp } from '../app';
import { makeTestDb } from '../testDb';
import { attempts, runs } from '../db/schema';
import { RUNS } from '../runsConfig';
import type { AttemptEvent, CreateRun, WrongSubmitEvent } from '../../src/shared/api';

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
});

function jsonRequest(body: unknown, method = 'POST') {
  return {
    method,
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  };
}

function makeCreateRunBody(overrides: Partial<CreateRun> = {}): CreateRun {
  return {
    id: randomUUID(),
    startedAt: Date.now(),
    mode: 'reading',
    pool: 'n5',
    appVersion: '1.0.0',
    listVersion: 'v1',
    ...overrides,
  };
}

function makeAttempt(overrides: Partial<AttemptEvent> = {}): AttemptEvent {
  return {
    cardId: 'card-1',
    mode: 'reading',
    outcome: 'kill',
    msToFirstKey: 120,
    msToKill: 900,
    backspaceCount: 0,
    hintShown: false,
    wasTargeted: true,
    comeback: false,
    lapse: false,
    airborneCount: 1,
    speedLevel: 1,
    createdAt: Date.now(),
    ...overrides,
  };
}

function makeWrongSubmit(overrides: Partial<WrongSubmitEvent> = {}): WrongSubmitEvent {
  return {
    submittedKana: 'ねこ',
    airborneCardIds: ['card-1'],
    matchedOtherCardId: null,
    createdAt: Date.now(),
    ...overrides,
  };
}

function countRows(sqlite: import('better-sqlite3').Database, table: string): number {
  const row = sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number };
  return row.n;
}

describe('POST /api/runs', () => {
  it('returns 201 on first create and 200 on idempotent replay, inserting only one row', async () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const app = buildApp(t.handle);
    const body = makeCreateRunBody();

    const first = await app.request('/api/runs', jsonRequest(body));
    expect(first.status).toBe(201);
    expect(await first.json()).toEqual({ id: body.id });

    const replay = await app.request('/api/runs', jsonRequest(body));
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({ id: body.id });

    expect(countRows(t.handle.sqlite, 'runs')).toBe(1);
  });
});

describe('POST /api/runs/:id/events', () => {
  async function createRun(app: ReturnType<typeof buildApp>): Promise<string> {
    const body = makeCreateRunBody();
    const res = await app.request('/api/runs', jsonRequest(body));
    expect(res.status).toBe(201);
    return body.id;
  }

  it('inserts attempts and wrongSubmits in one batch and returns their counts', async () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const app = buildApp(t.handle);
    const runId = await createRun(app);

    const batch = {
      batchId: randomUUID(),
      attempts: [makeAttempt(), makeAttempt({ cardId: 'card-2', outcome: 'miss' })],
      wrongSubmits: [makeWrongSubmit()],
    };

    const res = await app.request(`/api/runs/${runId}/events`, jsonRequest(batch));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ inserted: { attempts: 2, wrongSubmits: 1, introductions: 0 } });

    expect(countRows(t.handle.sqlite, 'attempts')).toBe(2);
    expect(countRows(t.handle.sqlite, 'wrong_submits')).toBe(1);
  });

  it('replaying an already-ingested batchId returns {duplicate:true} and inserts nothing further', async () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const app = buildApp(t.handle);
    const runId = await createRun(app);

    const batch = {
      batchId: randomUUID(),
      attempts: [makeAttempt()],
      wrongSubmits: [makeWrongSubmit()],
    };

    const first = await app.request(`/api/runs/${runId}/events`, jsonRequest(batch));
    expect(first.status).toBe(201);

    const replay = await app.request(`/api/runs/${runId}/events`, jsonRequest(batch));
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({ duplicate: true });

    // Row counts must be unchanged by the replay (not doubled).
    expect(countRows(t.handle.sqlite, 'attempts')).toBe(1);
    expect(countRows(t.handle.sqlite, 'wrong_submits')).toBe(1);
  });

  it('returns 404 for an unknown run and inserts zero rows', async () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const app = buildApp(t.handle);

    const batch = {
      batchId: randomUUID(),
      attempts: [makeAttempt()],
      wrongSubmits: [makeWrongSubmit()],
    };

    const res = await app.request(`/api/runs/${randomUUID()}/events`, jsonRequest(batch));
    expect(res.status).toBe(404);

    expect(countRows(t.handle.sqlite, 'attempts')).toBe(0);
    expect(countRows(t.handle.sqlite, 'wrong_submits')).toBe(0);
    expect(countRows(t.handle.sqlite, 'ingested_batches')).toBe(0);
  });

  it('rejects a batch whose 2nd attempt violates the schema with 400 and inserts zero rows', async () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const app = buildApp(t.handle);
    const runId = await createRun(app);

    const batch = {
      batchId: randomUUID(),
      attempts: [makeAttempt(), { ...makeAttempt(), backspaceCount: -1 }],
      wrongSubmits: [],
    };

    const res = await app.request(`/api/runs/${runId}/events`, jsonRequest(batch));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(typeof body.error).toBe('string');

    expect(countRows(t.handle.sqlite, 'attempts')).toBe(0);
    expect(countRows(t.handle.sqlite, 'ingested_batches')).toBe(0);
  });

  it('stores comeback=true and defaults it when an old client omits the field', async () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const app = buildApp(t.handle);
    const runId = await createRun(app);

    const batch = {
      batchId: randomUUID(),
      attempts: [
        makeAttempt({ comeback: true }),
        // An old client: the attempt carries no comeback key at all.
        (({ comeback: _omit, ...rest }) => rest)(makeAttempt({ cardId: 'card-2' })),
      ],
      wrongSubmits: [],
    };

    const res = await app.request(`/api/runs/${runId}/events`, jsonRequest(batch));
    expect(res.status).toBe(201);

    const rows = t.handle.db
      .select({ comeback: attempts.comeback })
      .from(attempts)
      .orderBy(attempts.id)
      .all();
    expect(rows.map((r) => r.comeback)).toEqual([true, false]);
  });

  it('stores lapse=true and defaults it when an old client omits the field', async () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const app = buildApp(t.handle);
    const runId = await createRun(app);

    const batch = {
      batchId: randomUUID(),
      attempts: [
        makeAttempt({ outcome: 'miss', msToKill: null, lapse: true }),
        // A build from before the column: the attempt carries no lapse key.
        (({ lapse: _omit, ...rest }) => rest)(makeAttempt({ cardId: 'card-2', outcome: 'miss', msToKill: null })),
      ],
      wrongSubmits: [],
    };

    const res = await app.request(`/api/runs/${runId}/events`, jsonRequest(batch));
    expect(res.status).toBe(201);

    const rows = t.handle.db
      .select({ lapse: attempts.lapse })
      .from(attempts)
      .orderBy(attempts.id)
      .all();
    expect(rows.map((r) => r.lapse)).toEqual([true, false]);
  });

  it('stores the time on the word, and null when an old client omits it (kana phase 0 design §5.3)', async () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const app = buildApp(t.handle);
    const runId = await createRun(app);

    const batch = {
      batchId: randomUUID(),
      attempts: [
        makeAttempt({ msOnWord: 640 }),
        makeAttempt({ cardId: 'card-2', outcome: 'miss', msToKill: null, msOnWord: null }),
        // Queued in the outbox by a build from before the column: no key at all.
        makeAttempt({ cardId: 'card-3' }),
      ],
      wrongSubmits: [],
    };

    const res = await app.request(`/api/runs/${runId}/events`, jsonRequest(batch));
    expect(res.status).toBe(201);

    const rows = t.handle.db
      .select({ msOnWord: attempts.msOnWord })
      .from(attempts)
      .orderBy(attempts.id)
      .all();
    expect(rows.map((r) => r.msOnWord)).toEqual([640, null, null]);
  });

  describe('introduction ingest', () => {
    it('stores introductions in the same batch as attempts', async () => {
      const t = makeTestDb();
      cleanup = t.cleanup;
      const app = buildApp(t.handle);
      const run = makeCreateRunBody();
      await app.request('/api/runs', jsonRequest(run));

      const res = await app.request(
        `/api/runs/${run.id}/events`,
        jsonRequest({
          batchId: randomUUID(),
          attempts: [makeAttempt()],
          wrongSubmits: [],
          introductions: [{ cardId: 'jm-1000000', introducedAt: Date.now() }],
        }),
      );

      expect(res.status).toBe(201);
      expect(countRows(t.handle.sqlite, 'introductions')).toBe(1);
    });

    it('re-introducing a card is ignored rather than duplicated or erroring', async () => {
      const t = makeTestDb();
      cleanup = t.cleanup;
      const app = buildApp(t.handle);
      const run = makeCreateRunBody();
      await app.request('/api/runs', jsonRequest(run));

      const send = (batchId: string) =>
        app.request(
          `/api/runs/${run.id}/events`,
          jsonRequest({
            batchId,
            attempts: [],
            wrongSubmits: [],
            introductions: [{ cardId: 'jm-1000000', introducedAt: Date.now() }],
          }),
        );

      expect((await send(randomUUID())).status).toBe(201);
      // A DIFFERENT batch carrying the same card: the batch is new, the card is not.
      expect((await send(randomUUID())).status).toBe(201);
      expect(countRows(t.handle.sqlite, 'introductions')).toBe(1);
    });

    it('batch without introductions field is accepted and inserts zero introduction rows', async () => {
      const t = makeTestDb();
      cleanup = t.cleanup;
      const app = buildApp(t.handle);
      const run = makeCreateRunBody();
      await app.request('/api/runs', jsonRequest(run));

      const res = await app.request(
        `/api/runs/${run.id}/events`,
        jsonRequest({
          batchId: randomUUID(),
          attempts: [makeAttempt()],
          wrongSubmits: [],
          // intentionally omitting introductions
        }),
      );

      expect(res.status).toBe(201);
      expect(countRows(t.handle.sqlite, 'introductions')).toBe(0);
    });
  });
});

describe('PATCH /api/runs/:id', () => {
  it('returns 404 for an unknown run', async () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const app = buildApp(t.handle);

    const finalize = {
      endedAt: Date.now(),
      score: 100,
      wavesCleared: 1,
      durationMs: 1000,
      pausedMs: 0,
      maxCombo: 3,
      accuracy: 1,
    };

    const res = await app.request(`/api/runs/${randomUUID()}`, jsonRequest(finalize, 'PATCH'));
    expect(res.status).toBe(404);
  });

  it('persists every finalize field and is idempotent when replayed with identical values', async () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const app = buildApp(t.handle);
    const created = makeCreateRunBody();
    const createRes = await app.request('/api/runs', jsonRequest(created));
    expect(createRes.status).toBe(201);

    const finalize = {
      endedAt: created.startedAt + 60_000,
      score: 4200,
      wavesCleared: 5,
      durationMs: 60_000,
      pausedMs: 1500,
      maxCombo: 37,
      accuracy: 0.92,
    };

    const res = await app.request(`/api/runs/${created.id}`, jsonRequest(finalize, 'PATCH'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });

    const row = t.handle.db.select().from(runs).where(eq(runs.id, created.id)).get();
    expect(row?.endedAt).toBe(finalize.endedAt);
    expect(row?.score).toBe(finalize.score);
    expect(row?.wavesCleared).toBe(finalize.wavesCleared);
    expect(row?.durationMs).toBe(finalize.durationMs);
    expect(row?.pausedMs).toBe(finalize.pausedMs);
    expect(row?.maxCombo).toBe(finalize.maxCombo);
    expect(row?.accuracy).toBe(finalize.accuracy);

    const replayRes = await app.request(`/api/runs/${created.id}`, jsonRequest(finalize, 'PATCH'));
    expect(replayRes.status).toBe(200);

    const rowAfterReplay = t.handle.db.select().from(runs).where(eq(runs.id, created.id)).get();
    expect(rowAfterReplay).toEqual(row);
  });
});

describe('runs.pace_wave_offset', () => {
  it('a fresh database has the column, NOT NULL and defaulting to 0 (migration 0007)', () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const columns = t.handle.sqlite.prepare(`PRAGMA table_info(runs)`).all() as {
      name: string; type: string; notnull: number; dflt_value: string | null;
    }[];
    expect(columns.find((c) => c.name === 'pace_wave_offset')).toMatchObject({
      type: 'INTEGER', notnull: 1, dflt_value: '0',
    });
    // A row written the way a pre-0007 build wrote it reads back as normal pace.
    t.handle.sqlite
      .prepare(`INSERT INTO runs (id, started_at, mode, pool, app_version, list_version) VALUES ('old', 1, 'reading', 'n5', '1', 'v1')`)
      .run();
    expect(t.handle.db.select().from(runs).where(eq(runs.id, 'old')).get()?.paceWaveOffset).toBe(0);
  });

  it('POST /api/runs stores the pace it is given, and 0 for an older body without one', async () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const app = buildApp(t.handle);
    const old = makeCreateRunBody(); // what a createRun queued before the field existed looks like
    expect(old).not.toHaveProperty('paceWaveOffset');
    const fast = makeCreateRunBody({ paceWaveOffset: 4 });
    expect((await app.request('/api/runs', jsonRequest(old))).status).toBe(201);
    expect((await app.request('/api/runs', jsonRequest(fast))).status).toBe(201);
    const stored = (id: string) => t.handle.db.select().from(runs).where(eq(runs.id, id)).get()?.paceWaveOffset;
    expect(stored(old.id)).toBe(0);
    expect(stored(fast.id)).toBe(4);
  });

  it('POST /api/runs rejects a pace that is not a non-negative integer', async () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const app = buildApp(t.handle);
    for (const paceWaveOffset of [-4, 1.5, '4', null]) {
      const res = await app.request('/api/runs', jsonRequest({ ...makeCreateRunBody(), paceWaveOffset }));
      expect(res.status, `paceWaveOffset=${String(paceWaveOffset)}`).toBe(400);
    }
  });
});

describe('GET /api/runs/best', () => {
  const finalize = (score: number) => ({
    endedAt: Date.now(), score, wavesCleared: 1, durationMs: 1000, pausedMs: 0, maxCombo: 1, accuracy: 1,
  });
  async function finishedRun(app: ReturnType<typeof buildApp>, overrides: Partial<CreateRun>, score: number | null) {
    const body = makeCreateRunBody(overrides);
    await app.request('/api/runs', jsonRequest(body));
    if (score !== null) await app.request(`/api/runs/${body.id}`, jsonRequest(finalize(score), 'PATCH'));
  }

  it('is the highest finished score for that mode and pool only', async () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const app = buildApp(t.handle);
    await finishedRun(app, {}, 300);
    await finishedRun(app, {}, 900);
    await finishedRun(app, {}, null); // never finalized
    await finishedRun(app, { mode: 'recall' }, 5000);
    await finishedRun(app, { pool: 'n4' }, 7000);
    await finishedRun(app, { pool: 'list:3' }, 42);

    const best = async (query: string) => (await app.request(`/api/runs/best?${query}`)).json();
    expect(await best('mode=reading&pool=n5')).toEqual({ best: 900 });
    expect(await best('mode=recall&pool=n5')).toEqual({ best: 5000 });
    expect(await best(`mode=reading&pool=${encodeURIComponent('list:3')}`)).toEqual({ best: 42 });
    expect(await best('mode=recall&pool=n3')).toEqual({ best: null });
  });

  it('counts only runs started at or after the scoring cutoff, however high an older one is', async () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const app = buildApp(t.handle);
    const cutoff = RUNS.bestScoreSinceMs;
    const best = async () => (await app.request('/api/runs/best?mode=reading&pool=n5')).json();

    await finishedRun(app, { startedAt: cutoff - 1 }, 9000);
    await finishedRun(app, { startedAt: cutoff - 86_400_000 }, 8000);
    expect(await best()).toEqual({ best: null }); // nothing since the cutoff yet

    await finishedRun(app, { startedAt: cutoff }, 400); // the cutoff itself is in
    expect(await best()).toEqual({ best: 400 });
    await finishedRun(app, { startedAt: cutoff + 1 }, 650);
    expect(await best()).toEqual({ best: 650 });
  });

  it('the cutoff is the second the speed bonus landed, in milliseconds', () => {
    expect(RUNS.bestScoreSinceMs).toBe(1796866129 * 1000);
    expect(new Date(RUNS.bestScoreSinceMs).toISOString()).toBe('2026-12-10T01:28:49.000Z');
  });

  it('keeps a best per starting pace, and asks for the normal pace when none is named', async () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const app = buildApp(t.handle);
    await finishedRun(app, {}, 300); // no paceWaveOffset: normal
    await finishedRun(app, { paceWaveOffset: 0 }, 500);
    await finishedRun(app, { paceWaveOffset: 4 }, 2000);
    await finishedRun(app, { paceWaveOffset: 8 }, 9000);
    await finishedRun(app, { paceWaveOffset: 8 }, 7000);
    await finishedRun(app, { paceWaveOffset: 8, mode: 'recall' }, 12_000);

    const best = async (query: string) => (await app.request(`/api/runs/best?${query}`)).json();
    expect(await best('mode=reading&pool=n5')).toEqual({ best: 500 });
    expect(await best('mode=reading&pool=n5&pace=0')).toEqual({ best: 500 });
    expect(await best('mode=reading&pool=n5&pace=4')).toEqual({ best: 2000 });
    expect(await best('mode=reading&pool=n5&pace=8')).toEqual({ best: 9000 });
    expect(await best('mode=recall&pool=n5&pace=8')).toEqual({ best: 12_000 });
    expect(await best('mode=recall&pool=n5')).toEqual({ best: null });
    // A pace nobody has played is a valid question with no answer yet.
    expect(await best('mode=reading&pool=n5&pace=12')).toEqual({ best: null });
  });

  it('rejects a pace that is not a non-negative integer', async () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const app = buildApp(t.handle);
    for (const pace of ['-1', '1.5', 'fast', '', '%204', '1e1', '0x4', 'NaN']) {
      const res = await app.request(`/api/runs/best?mode=reading&pool=n5&pace=${pace}`);
      expect(res.status, `pace=${pace}`).toBe(400);
    }
  });

  it('rejects a missing or unknown mode, and a missing pool', async () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const app = buildApp(t.handle);
    expect((await app.request('/api/runs/best?pool=n5')).status).toBe(400);
    expect((await app.request('/api/runs/best?mode=sideways&pool=n5')).status).toBe(400);
    expect((await app.request('/api/runs/best?mode=reading')).status).toBe(400);
  });
});
