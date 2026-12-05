import { Assets, type Spritesheet, type Texture } from 'pixi.js';
import { INK_SHEETS, type InkClip } from './inkFlipbook';

const loaded = new Map<InkClip, readonly Texture[]>();
const pending = new Set<InkClip>();

/** Starts loading a clip's frames if nothing has yet. Non-fatal, like the
 *  floor stroke and the flare: a failed load logs once and the effect that
 *  wanted the ink simply plays without it. Must only be called from an
 *  instance method, never module scope (no DOM in node-environment tests). */
export function warmInkFrames(clip: InkClip): void {
  if (loaded.has(clip) || pending.has(clip)) return;
  pending.add(clip);
  Assets.load<Spritesheet>(INK_SHEETS[clip].json)
    .then((sheet) => {
      const frames = sheet.animations[`ink-${clip}`];
      if (frames === undefined || frames.length === 0) throw new Error(`no "ink-${clip}" animation in the sheet`);
      loaded.set(clip, frames);
    })
    .catch((error: unknown) => {
      // `pending` keeps the clip, so a broken sheet is not refetched per kill.
      console.warn(`[inkTextures] ink-${clip} failed to load — running without it`, error);
    });
}

/** The clip's frames if they have loaded, else null (and the load is kicked
 *  off). Synchronous on purpose: a kill never waits for a decode and then
 *  plays its ink late, it plays without it. The textures are shared and
 *  cached; a sprite showing one must never destroy it. */
export function tryInkFrames(clip: InkClip): readonly Texture[] | null {
  const frames = loaded.get(clip);
  if (frames !== undefined) return frames;
  warmInkFrames(clip);
  return null;
}
