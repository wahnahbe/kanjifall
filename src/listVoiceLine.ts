/** The command that renders the clips a list is missing, as the README gives it. */
export const LIST_VOICE_COMMAND = 'npm run build:voice -- --lists';

/**
 * One line about whether a list's words are said, or null for no words.
 *
 * It states the fact either way, and only when some word is silent does it
 * say what would change that: once, where the list is chosen or previewed,
 * and nowhere during play. `whose` is "its" for a saved list and "these"
 * for lines not yet saved. A count nobody made (`silent` undefined) is not
 * reported as a spoken list: nothing is said.
 */
export function listVoiceLine(words: number, silent: number | undefined, whose: 'its' | 'these' = 'its'): string | null {
  if (words <= 0 || silent === undefined) return null;
  const theOne = whose === 'its' ? 'Its one word' : 'This word';
  if (silent <= 0) return words === 1 ? `${theOne} has a voice.` : `All ${words} of ${whose} words have a voice.`;
  let fact: string;
  if (words === 1) fact = `${theOne} has no voice yet.`;
  else if (silent >= words) fact = `None of ${whose} ${words} words has a voice yet.`;
  else fact = `${silent} of ${whose} ${words} words ${silent === 1 ? 'has' : 'have'} no voice yet.`;
  return `${fact} To make ${silent === 1 ? 'it' : 'them'} one on this computer: ${LIST_VOICE_COMMAND} (README, “A voice for your own lists”).`;
}
