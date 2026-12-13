import { Hono } from 'hono';
import { computeDaily } from '../daily';
import type { DbHandle } from '../db/connect';

export function dailyRoutes(handle: DbHandle): Hono {
  const app = new Hono();

  // No parameters on purpose: the day is the server's own local date and the
  // mode is the day's. A client that could name either could ask for a
  // different challenge than the one today's tries are counted against.
  app.get('/', (c) => c.json(computeDaily(handle, Date.now())));

  return app;
}
