import { Assets, type Spritesheet, type Texture } from 'pixi.js';
import type { InkSheet } from './inkFlipbook';

// Keyed by the sheet's JSON path: a clip's glitch and calm styles are two sheets.
const loaded = new Map<string, readonly Texture[]>();
const pending = new Set<string>();

/** Starts loading a sheet's frames if nothing has yet. Non-fatal, like the
 *  floor stroke and the flare: a failed load logs once and the effect that
 *  wanted the ink simply plays without it. Must only be called from an
 *  instance method, never module scope (no DOM in node-environment tests). */
export function warmInkFrames(sheet: InkSheet): void {
  if (loaded.has(sheet.json) || pending.has(sheet.json)) return;
  pending.add(sheet.json);
  Assets.load<Spritesheet>(sheet.json)
    .then((data) => {
      const frames = data.animations[sheet.animation];
      if (frames === undefined || frames.length === 0) throw new Error(`no "${sheet.animation}" animation in the sheet`);
      loaded.set(sheet.json, frames);
    })
    .catch((error: unknown) => {
      // `pending` keeps the sheet, so a broken one is not refetched per kill.
      console.warn(`[inkTextures] ${sheet.animation} failed to load — running without it`, error);
    });
}

/** The sheet's frames if they have loaded, else null (and the load is kicked
 *  off). Synchronous on purpose: a kill never waits for a decode and then
 *  plays its ink late, it plays without it. The textures are shared and
 *  cached; a sprite showing one must never destroy it. */
export function tryInkFrames(sheet: InkSheet): readonly Texture[] | null {
  const frames = loaded.get(sheet.json);
  if (frames !== undefined) return frames;
  warmInkFrames(sheet);
  return null;
}
