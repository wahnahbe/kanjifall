import type { GameEvent } from '../engine/types';
import type { Speech } from './speech';

/** Passive event consumer, beside attachSfx (PRD R20, ink-voice spec §5):
 *  a word is said when it is cleared and when it lands, never while it
 *  falls, which in reading mode would give its answer away. A wave's words
 *  are fetched as the wave starts, so each is ready by the time it is
 *  needed. Mute, the voice setting and custom cards are the player's to
 *  enforce, at play time. */
export function attachSpeech(player: Pick<Speech, 'speak' | 'warm'>): (event: GameEvent) => void {
  return (event) => {
    switch (event.type) {
      case 'waveStarting':
        for (const card of event.cards) player.warm(card);
        break;
      case 'wordKilled':
      case 'wordMissed':
        player.speak(event.word.card);
        break;
      default:
        break;
    }
  };
}
