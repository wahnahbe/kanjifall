import { getSettings, subscribeSettings } from '../data/settings';
import type { ThemeId } from '../design/themes';

/** Selects a theme's block of tokens.css: `data-theme` on the root element
 *  is the whole mechanism on the DOM side. Written only when it changes;
 *  settings notify on every write, and most are not a theme change. */
export function applyTheme(root: HTMLElement, theme: ThemeId): void {
  if (root.dataset.theme !== theme) root.dataset.theme = theme;
}

/** Keeps the root element on the theme in the settings: now, and at every
 *  change after. Called once at boot, before the first render.
 *
 *  It is not what makes the first paint right. index.html has an inline
 *  script that reads the stored settings and sets the same attribute before
 *  the stylesheet has loaded; this module runs later, with the app. What it
 *  adds at boot is the settings' own verdict: a stored theme the schema
 *  rejects falls back to the default here, as every other setting does.
 *
 *  Pixi needs nothing from this: `PALETTE` (src/design/palette.ts) reads the
 *  theme from the settings each time it is read, and a running stage
 *  recolours itself from its own settings subscription. Returns the
 *  unsubscribe. */
export function installTheme(root: HTMLElement): () => void {
  applyTheme(root, getSettings().theme);
  return subscribeSettings(() => applyTheme(root, getSettings().theme));
}
