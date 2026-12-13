import { useEffect, useState, type CSSProperties } from 'react';
import { BACKDROP_ALPHA, BACKDROPS, backdropFor, type BackdropId } from '../render/inkBackdrop';

// One fetch per image for the whole session, shared by every mount. Created
// on first use, never at module scope: importing this file must not touch
// `Image`. A failed image stays failed, so it is not refetched per run.
const images = new Map<string, Promise<boolean>>();
function loadImage(src: string): Promise<boolean> {
  let pending = images.get(src);
  if (pending === undefined) {
    pending = new Promise<boolean>((resolve) => {
      const image = new Image();
      image.onload = () => resolve(true);
      image.onerror = () => {
        console.warn(`[InkBackdrop] ${src} failed to load — the field runs without its backdrop`);
        resolve(false);
      };
      image.src = src;
    });
    images.set(src, pending);
  }
  return pending;
}

/** The place a run is played in: a still, brushed landscape low behind the
 *  field, one per word pool (render/inkBackdrop.ts). Rendered inside the
 *  atmosphere, whose alpha dims it at 'reduced'; the atmosphere does not
 *  mount it at all at 'off', or outside a run.
 *
 *  The image is an alpha mask over `--color-ink-faint`, so the colour is the
 *  token's at draw time and follows a theme without a redraw.
 *
 *  It is fetched when a run on its pool begins and shown once it has
 *  loaded. Until then, and for good if it fails, there is nothing here: a
 *  mask that has not loaded would otherwise paint the whole layer in the
 *  flat token. */
export function InkBackdrop({ pool }: { pool: string }) {
  const id: BackdropId = backdropFor(pool);
  const [ready, setReady] = useState<BackdropId | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadImage(BACKDROPS[id].image).then((ok) => {
      if (ok && !cancelled) setReady(id);
    });
    return () => { cancelled = true; };
  }, [id]);

  if (ready !== id) return null;
  const cssVars = {
    '--backdrop-image': `url("${BACKDROPS[id].image}")`,
    '--backdrop-alpha': String(BACKDROP_ALPHA),
  } as CSSProperties;
  return <div className="atmosphere-backdrop" data-testid="ink-backdrop" data-backdrop={id} style={cssVars} />;
}
