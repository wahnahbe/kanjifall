import { Hono } from 'hono';
import { gameModeSchema } from '../../src/shared/api';
import type { DbHandle } from '../db/connect';
import { computeKanaChart } from '../kanaChart';
import { computeOwed } from '../owed';
import { computePatterns } from '../patterns';
import { computeOverview, computeWordStats } from '../stats';
import { computeToday } from '../today';

const DEFAULT_WORDS_LIMIT = 50;

export function statsRoutes(handle: DbHandle): Hono {
  const app = new Hono();

  app.get('/overview', (c) => c.json(computeOverview(handle, Date.now())));

  app.get('/today', (c) => c.json(computeToday(handle, Date.now())));

  // The mode is required: a word is owed in the direction it was dropped in,
  // and the two directions pooled would answer a question no run asks.
  // Kanji mode is refused on purpose: what is owed there is a kanji, and
  // attempts are kept by card (the clear of a kanji is recorded against the
  // word typed, not the word it was dropped from), so this query would list
  // words that were never the debt. The page keeps that debt for the sitting.
  app.get('/owed', (c) => {
    const mode = gameModeSchema.safeParse(c.req.query('mode'));
    if (!mode.success || mode.data === 'kanji') {
      return c.json({ error: 'mode query parameter must be a game mode that owes words' }, 400);
    }
    return c.json(computeOwed(handle, mode.data, Date.now()));
  });

  app.get('/patterns', (c) => c.json(computePatterns(handle, Date.now())));

  // The kana chart (kana phase 4 design §2.2).
  app.get('/kana', (c) => c.json(computeKanaChart(handle, Date.now())));

  app.get('/words', (c) => {
    const sort = c.req.query('sort');
    const parsedLimit = Number.parseInt(c.req.query('limit') ?? '', 10);
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : DEFAULT_WORDS_LIMIT;

    const words = computeWordStats(handle, Date.now());
    // 'strength' is the only documented sort key (ascending: weakest words first); any other/absent
    // value is returned in the function's natural order (thin route, no additional stats logic).
    const sorted = sort === 'strength' ? [...words].sort((a, b) => a.strength - b.strength) : words;
    return c.json(sorted.slice(0, limit));
  });

  return app;
}
