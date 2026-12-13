import type { GameEvent } from '../engine/types';
import type { Speech } from './speech';

/** How many of a falling kanji's answers are fetched ahead: the word it was
 *  drawn from and the next few the player has met. */
const KANJI_ANSWERS_WARMED = 4;

/** Passive event consumer, beside attachSfx (PRD R20, ink-voice spec §5):
 *  a word is said when it is cleared and when it lands, never while it
 *  falls, which in reading mode would give its answer away. A wave's words
 *  are fetched as the wave starts, so each is ready by the time it is
 *  needed. Mute, the voice setting and custom cards are the player's to
 *  enforce, at play time.
 *
 *  Kanji mode says the word shown at that moment: the word that was typed
 *  when a kanji is cleared, the word it was drawn from when it lands. The
 *  typed word is the player's choice and not one of the wave's cards, so the
 *  likeliest answers of each kanji are fetched as it appears. */
export function attachSpeech(player: Pick<Speech, 'speak' | 'warm'>): (event: GameEvent) => void {
  return (event) => {
    switch (event.type) {
      case 'waveStarting':
        for (const card of event.cards) player.warm(card);
        break;
      case 'wordSpawned':
        for (const answer of (event.word.answers ?? []).slice(0, KANJI_ANSWERS_WARMED)) player.warm(answer.card);
        break;
      case 'wordKilled':
        player.speak(event.answer ?? event.word.card);
        break;
      case 'wordMissed':
        player.speak(event.word.card);
        break;
      default:
        break;
    }
  };
}
