import { Hono } from 'hono';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isCustomCardId } from '../../src/shared/listVoice';

/**
 * GET /api/voice/<custom card id>.opus: a clip the player rendered for one
 * of their own words (`npm run build:voice -- --lists`). The server reads
 * the folder and nothing else: it never asks a speech engine for anything.
 *
 * The name must be a custom card's id and `.opus`, exactly, before the file
 * system is asked: no other name can be a clip, so no name can reach
 * outside the folder. A clip that is not there is a 404, which the game
 * hears as silence.
 */
export function voiceRoutes(voiceDir: string | undefined): Hono {
  const app = new Hono();

  app.get('/:file', async (c) => {
    const file = c.req.param('file');
    const id = file.endsWith('.opus') ? file.slice(0, -'.opus'.length) : '';
    if (!isCustomCardId(id)) return c.json({ error: 'malformed clip name' }, 400);
    if (voiceDir === undefined) return c.json({ error: `no clip ${id}` }, 404);
    let bytes: Buffer;
    try {
      bytes = await readFile(join(voiceDir, `${id}.opus`));
    } catch {
      return c.json({ error: `no clip ${id}` }, 404);
    }
    // Asked for again each visit: a clip can be rendered, or rendered again,
    // between two of them.
    return c.body(new Uint8Array(bytes), 200, { 'Content-Type': 'audio/ogg', 'Cache-Control': 'no-cache' });
  });

  return app;
}
