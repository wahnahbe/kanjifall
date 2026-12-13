import { cssHex, PALETTE } from '../../design/palette';
import { brushStrokeDataUri } from '../../render/brushStroke';

/** Same seed and defaults as the playfield floor, so the title's and the
 *  run chooser's horizon is the stroke the game burns. */
const TITLE_FLOOR_SEED = 11;

const urls = new Map<string, string>();

/** The floor-horizon stroke shared by the title and the run chooser, in the
 *  active theme's system colour. The colour is inside the SVG, so there is
 *  one string per colour, made the first time it is asked for:
 *  brushStrokeDataUri is a pure, synchronous string generator. Call it when
 *  rendering, never at module scope. Apply as a quoted `url("…")` — the
 *  generator only percent-encodes < > # ", so the SVG's own attribute spaces
 *  stay literal and would end an unquoted CSS url() token. */
export function titleFloorUrl(): string {
  const colour = cssHex(PALETTE.system);
  let url = urls.get(colour);
  if (url === undefined) {
    url = brushStrokeDataUri(colour, TITLE_FLOOR_SEED);
    urls.set(colour, url);
  }
  return url;
}
