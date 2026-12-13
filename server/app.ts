import { Hono } from 'hono';
import { sql } from 'drizzle-orm';
import { DATABASE_ID_HEADER } from '../src/shared/api';
import { DbOpenError, type DbHandle } from './db/connect';
import { localOnly } from './localOnly';
import { dailyRoutes } from './routes/daily';
import { kanaRoutes } from './routes/kana';
import { listsRoutes } from './routes/lists';
import { planRoutes } from './routes/plan';
import { profileRoutes } from './routes/profile';
import { runsRoutes } from './routes/runs';
import { statsRoutes } from './routes/stats';
import { voiceRoutes } from './routes/voice';

export const RECOVERY =
  'The app never deletes your history. Back up the file, then either restore a copy or move it aside and restart to begin a fresh database.';

/** `voiceDir` is where the player's own rendered clips are (server/userVoice.ts).
 *  Left out, there are none: a test never reads the player's folder. */
export function buildApp(handle: DbHandle | DbOpenError, options: { voiceDir?: string } = {}): Hono {
  const app = new Hono();

  // First, and on every path: the static files `npm start` adds later sit
  // behind it too. A refused request gets no database id and no file path.
  app.use('*', localOnly);

  if (handle instanceof DbOpenError) {
    app.all('/api/*', (c) =>
      c.json({ dbError: { path: handle.dbPath, message: handle.message, recovery: RECOVERY } }, 503),
    );
    return app;
  }

  // Every answer says which database gave it, whatever its status: the
  // browser's outbox replays a queued write only into the database it was
  // queued for, and a 404 means "unknown run" only for the database that
  // said it. The could-not-open app above has no database and names none.
  app.use('/api/*', async (c, next) => {
    await next();
    c.header(DATABASE_ID_HEADER, handle.databaseId);
  });

  app.get('/api/health', (c) => {
    const row = handle.db.get<{ n: number }>(sql`SELECT COUNT(*) AS n FROM cards`);
    return c.json({ ok: true, cards: row?.n ?? 0, databaseId: handle.databaseId });
  });

  app.route('/api/runs', runsRoutes(handle));
  app.route('/api/profile', profileRoutes(handle));
  app.route('/api/stats', statsRoutes(handle));
  app.route('/api/plan', planRoutes(handle));
  app.route('/api/lists', listsRoutes(handle, options.voiceDir));
  app.route('/api/voice', voiceRoutes(options.voiceDir));
  app.route('/api/daily', dailyRoutes(handle));
  app.route('/api/kana', kanaRoutes(handle));

  return app;
}
