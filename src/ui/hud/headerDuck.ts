/** Ink-miss spec §5 (second-pass QA finding F7): a word is never drawn under
 *  the wave header. The header is chrome laid over the top of the canvas,
 *  and the centre lane runs straight through it, so a word spawning there
 *  used to fall through 第N波 for its first second or so. The header ducks:
 *  while any word's box touches its own, it is not drawn, and it comes back
 *  when the word is clear. Presentation only; the engine spawns as it did.
 *
 *  It works from boxes, not lanes: in a narrow window, or in recall mode
 *  where a word is a line of English, a neighbouring lane reaches the header
 *  too. */
export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** How far short of touching a word already counts, in px: the header leaves
 *  before the word's halo reaches it and returns once that has gone by. */
export const HEADER_DUCK_PAD_PX = 12;
/** The attribute the header carries while it is ducked; index.css hides it. */
export const HEADER_DUCKED_ATTR = 'data-ducked';

export function boxesTouch(a: Box, b: Box, padPx: number): boolean {
  return a.left - padPx < b.right && a.right + padPx > b.left && a.top - padPx < b.bottom && a.bottom + padPx > b.top;
}

/** True while any of `words` touches `header`. Both in the same space. */
export function headerCovered(words: readonly Box[], header: Box): boolean {
  return words.some((word) => boxesTouch(word, header, HEADER_DUCK_PAD_PX));
}

export interface HeaderDuck {
  /** Call once a frame with the words' boxes in canvas px. */
  update(words: readonly Box[]): void;
  /** Puts the header back, for when the stage goes away. */
  release(): void;
}

/** Ducks the wave header (`.hud-wave`, beside `host` in the game screen)
 *  under the words on `host`'s canvas. It writes one attribute, straight to
 *  the element and in the same frame the canvas is drawn, so the header and
 *  the word are never both on screen while React catches up. React does not
 *  own that attribute and never removes it.
 *
 *  The header's box is measured only while a word is high enough to reach
 *  it (most frames nothing is), and measured then, not cached: its text
 *  changes width with the wave number and the window can be resized. */
export function createHeaderDuck(host: HTMLElement): HeaderDuck {
  let ducked = false;
  let header: HTMLElement | null = null;
  // The lowest the header's bottom edge has been seen, in canvas px: words
  // wholly below it (plus the pad) cannot touch the header, so they cost no
  // measurement. Starts unbounded so the first frame with a word measures.
  let reachPx = Number.POSITIVE_INFINITY;

  const find = (): HTMLElement | null => {
    if (header === null || !header.isConnected) {
      header = host.parentElement?.querySelector<HTMLElement>('.hud-wave') ?? null;
    }
    return header;
  };
  const set = (next: boolean): void => {
    if (next === ducked) return;
    ducked = next;
    find()?.toggleAttribute(HEADER_DUCKED_ATTR, next);
  };

  return {
    update(words) {
      if (!words.some((word) => word.top - HEADER_DUCK_PAD_PX < reachPx)) {
        set(false);
        return;
      }
      const el = find();
      if (el === null) return;
      const origin = host.getBoundingClientRect();
      const rect = el.getBoundingClientRect();
      const box: Box = {
        left: rect.left - origin.left, right: rect.right - origin.left,
        top: rect.top - origin.top, bottom: rect.bottom - origin.top,
      };
      reachPx = box.bottom;
      set(headerCovered(words, box));
    },
    release() {
      set(false);
    },
  };
}
