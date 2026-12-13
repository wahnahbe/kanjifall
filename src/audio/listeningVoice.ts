import { DEFAULT_CONFIG } from '../engine/constants';
import type { AirborneWord, GameEvent } from '../engine/types';
import { SPEECH_WAIT_MS, type Speech } from './speech';

/**
 * The voice of listening mode. There a word is said while it falls, because
 * hearing it is the question: when it appears, once more on its own as it
 * nears the floor, and whenever the player asks for the lowest word again.
 *
 * Words are said one after another, never over each other. Elsewhere a
 * newer word fades the older one out (speech.ts), which is right for a word
 * that has already been answered and wrong here: a word cut off before it
 * is understood cannot be typed. So this keeps a queue, lets each word
 * finish, and leaves a breath between two so they are not heard as one.
 * Spawns alone would rarely collide (the fastest pace is a word every 1.2 s
 * and the longest clip is 1.1 s); the second saying and the replay are what
 * make the queue necessary.
 *
 * A voice during play therefore always means "a word in the air". A word
 * that is cleared or lands is shown (the HUD's flanks, the floor's reveal)
 * and not said: said then, it could not be told from a new word to type.
 */

/** The silence left between two words. */
export const LISTEN_GAP_MS = 180;
/** Where a falling word is said a second time, unasked: the line recall's
 *  hint appears at, which is also where the speed bonus has run out. */
export const LISTEN_RESAY_Y = DEFAULT_CONFIG.hintAtY;
/** A word whose end is never reported (a clip that will not start, a source
 *  that never ends) gives up its turn after this long, so one bad clip
 *  cannot silence the rest of the run. */
export const LISTEN_STUCK_MS = SPEECH_WAIT_MS + 2000;

export interface ListeningVoice {
  onEvent(event: GameEvent): void;
  /** Once a frame, with the words in the air: says a word nearing the floor
   *  again and starts the next word in the queue when its turn has come. */
  update(words: readonly AirborneWord[]): void;
  /** The player asks to hear the lowest word again. It goes to the front of
   *  the queue; the word being said is allowed to finish first. */
  replay(words: readonly AirborneWord[]): void;
  /** The word whose turn it is, for the stage to mark; null between words. */
  speakingId(): number | null;
}

export function createListeningVoice(
  player: Pick<Speech, 'speak' | 'warm' | 'forget'>,
  now: () => number = () => performance.now(),
): ListeningVoice {
  let queue: AirborneWord[] = [];
  let current: { word: AirborneWord; since: number; turn: number } | null = null;
  let turns = 0;
  let freeAt = 0;
  let held = false;
  const resaid = new Set<number>();

  const pump = (): void => {
    if (held || current !== null || queue.length === 0 || now() < freeAt) return;
    const word = queue.shift()!;
    turns += 1;
    const turn = turns;
    // Set before speak(): a muted or missing clip reports its end at once.
    current = { word, since: now(), turn };
    // The word is still falling, so its clip may take as long as the
    // ceremony's: the first clip of a visit is the slow one.
    player.speak(word.card, SPEECH_WAIT_MS, () => {
      if (current?.turn !== turn) return;
      current = null;
      freeAt = now() + LISTEN_GAP_MS;
    });
  };

  const toFront = (word: AirborneWord): void => {
    if (current?.word.instanceId === word.instanceId) return;
    queue = [word, ...queue.filter((w) => w.instanceId !== word.instanceId)];
  };

  return {
    onEvent(event) {
      switch (event.type) {
        case 'waveStarting':
          for (const card of event.cards) player.warm(card);
          break;
        case 'wordSpawned':
          queue.push(event.word);
          pump();
          break;
        case 'wordKilled':
        case 'wordMissed':
          // Gone from the field: it is not said again, and if its clip is
          // still on its way the turn is given up. A word already being said
          // finishes.
          queue = queue.filter((w) => w.instanceId !== event.word.instanceId);
          resaid.delete(event.word.instanceId);
          if (current?.word.instanceId === event.word.instanceId) player.forget();
          break;
        case 'paused':
          held = true;
          break;
        case 'unpaused':
          held = false;
          break;
        case 'gameOver':
          queue = [];
          resaid.clear();
          player.forget();
          break;
        default:
          break;
      }
    },

    update(words) {
      if (held) return;
      for (const word of words) {
        if (word.y < LISTEN_RESAY_Y || resaid.has(word.instanceId)) continue;
        resaid.add(word.instanceId);
        toFront(word);
      }
      if (current !== null && now() - current.since > LISTEN_STUCK_MS) current = null;
      pump();
    },

    replay(words) {
      if (words.length === 0) return;
      // The lowest word, as the matcher picks among homophones: first in
      // spawn order when two are level.
      toFront(words.reduce((lowest, w) => (w.y > lowest.y ? w : lowest)));
      pump();
    },

    speakingId() {
      return current?.word.instanceId ?? null;
    },
  };
}
