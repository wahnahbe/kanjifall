import { Hono } from 'hono';
import type { DbHandle } from '../db/connect';
import { computeKanaSolid } from '../kanaSolid';

export function kanaRoutes(handle: DbHandle): Hono {
  const app = new Hono();
  app.get('/solid', (c) => c.json(computeKanaSolid(handle, Date.now())));
  return app;
}
