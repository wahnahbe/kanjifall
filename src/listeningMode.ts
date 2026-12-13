import { voiceUrl } from './audio/speech';
import { defaultSettings, type Settings } from './data/settings';
import type { Card } from './engine/types';

/**
 * Listening mode is played by ear, so a run that could not be heard is not
 * started: the run chooser says why and how to put it right, and App refuses
 * the same run when it is asked for by URL. One rule for both.
 */
export interface ListeningBlock {
  /** Why the mode cannot be played, and what turns it on. */
  reason: string;
  /** The settings change that makes it playable. */
  fix: Partial<Settings>;
}

/** Why listening mode cannot be played with these settings, or null when it
 *  can. The voice is governed by Sound and by Speak words (speech.ts); a
 *  volume of nothing is silence by another name. */
export function listeningBlock(settings: Pick<Settings, 'sound' | 'volume' | 'voice'>): ListeningBlock | null {
  if (!settings.sound) {
    return {
      reason: 'Listening is played by ear, and Sound is off. Turn on Sound and Speak words in Settings.',
      fix: { sound: true, voice: true, ...(settings.volume > 0 ? {} : { volume: defaultSettings().volume }) },
    };
  }
  if (!settings.voice) {
    return {
      reason: 'Listening is played by ear, and Speak words is off. Turn it on in Settings.',
      fix: { voice: true },
    };
  }
  if (settings.volume <= 0) {
    return {
      reason: 'Listening is played by ear, and the volume is at zero. Raise it in Settings.',
      fix: { volume: defaultSettings().volume },
    };
  }
  return null;
}

/** The cards of a pool that listening mode can play: the ones with a clip to
 *  say. Which cards those are is speech.ts's rule (voiceUrl), asked here and
 *  not restated. */
export function voicedCards(cards: readonly Card[]): Card[] {
  return cards.filter((card) => voiceUrl(card) !== null);
}
