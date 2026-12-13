/**
 * The time on the word: how long the player spent on a word, from the later
 * of its spawn and the moment they were last done with another word, to its
 * kill. Several words are in the air at once, and the time since the spawn
 * (`msToKill`) would blame a word known at once for the wait behind the two
 * cleared before it.
 *
 * "Done with another word" is a kill or a word landing, and nothing else. A
 * wrong answer does not restart the clock: it removes nothing from the field,
 * and it is most often an attempt at the very word cleared next.
 * `src/slowestClears.ts` explains each of these at length.
 *
 * Two clocks keep this rule: the engine's, which puts the time on every
 * `wordKilled` event (`msOnWord`) for the recorder (kana phase 0 design §5),
 * and the slowest-clears reducer's, which the results screen reads. Both call
 * this function, and a test runs a real engine through both and holds them
 * to the same number on every clear.
 */
export function timeOnWord(spawnedAt: number, killedAt: number, freeAtMs: number): number {
  return Math.max(0, killedAt - Math.max(spawnedAt, freeAtMs));
}
