/** The ink-wash backdrops in public/fx/backdrop/, drawn in Blender by
 *  scripts/blender/ink_backdrops.py: one still per word pool, a few strokes
 *  of far landscape standing on the kill line, brushed with the bristles the
 *  ink flipbooks are.
 *
 *  Each image is an alpha mask, white with the ink in its alpha. The game
 *  lays it over a palette token as a CSS mask (ui/InkBackdrop.tsx), so its
 *  colour is always the token's, whatever the theme has made it.
 *
 *  It is decoration, and the quietest there is: it sits in the atmosphere,
 *  under the stage, and scales with visualParams.atmosphereAlpha, so it is
 *  half as strong at 'reduced' and absent at 'off'.
 *
 *  Pure numbers only; the component is ui/InkBackdrop.tsx. */
export type BackdropId = 'n5' | 'n4' | 'n3' | 'n2' | 'open';

export interface Backdrop {
  image: string;
  /** What the picture is, for whoever reads the markup. */
  motif: string;
}

/** Image size in px, every backdrop alike. index.css sizes the layer by this
 *  shape (8:3), and inkBackdrop.test.ts reads it back from each file. */
export const BACKDROP_WIDTH = 1600;
export const BACKDROP_HEIGHT = 600;

function backdrop(id: BackdropId, motif: string): Backdrop {
  return { image: `/fx/backdrop/backdrop-${id}.webp`, motif };
}
export const BACKDROPS: Readonly<Record<BackdropId, Backdrop>> = Object.freeze({
  n5: backdrop('n5', 'far hills'),
  n4: backdrop('n4', 'reeds'),
  n3: backdrop('n3', 'a pine'),
  n2: backdrop('n2', 'a torii'),
  open: backdrop('open', 'a far shore'),
});

/** Which backdrop a run is played on. A JLPT level has its own place; a run
 *  that belongs to no one level (mixed, an imported list, a revenge round)
 *  is played over open water. */
export function backdropFor(pool: string): BackdropId {
  return pool === 'n5' || pool === 'n4' || pool === 'n3' || pool === 'n2' ? pool : 'open';
}

/** The backdrop's opacity where its ink is heaviest, at effects 'full', as a
 *  share of `--color-ink-faint`. This is the whole contrast budget. Words
 *  fall in front of the picture and are read all the way down, so:
 *
 *  - a falling word, lit or dark, loses almost nothing to it;
 *  - the dimmest text the field sets, the miss reveal's faint ink on the
 *    floor (tuned to 4.5:1 on the bare ground), still clears 4.5:1 where it
 *    crosses the heaviest stroke;
 *  - the lift is a small part of what the atmosphere is allowed
 *    (second-pass spec §3.1).
 *
 *  inkBackdrop.test.ts computes all three. */
export const BACKDROP_ALPHA = 0.08;
