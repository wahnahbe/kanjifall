export interface Card {
  id: string;
  kanji: string | null; // null = kana-only word (excluded from reading mode)
  kana: string[]; // accepted readings; kana[0] is canonical
  gloss: string;
  pos: string;
  jlpt: 5 | 4 | 3 | 2 | null; // null for custom cards (M2+)
  /** Frequency tier within the card's own JLPT level, 1-based (spec §3.1 of
   *  the tiered-vocabulary spec). Stamped by the build pipeline; absent for
   *  custom cards. The engine itself never reads it. */
  tier?: number;
  /** `kana`: one hiragana or katakana (src/shared/kana.ts). */
  source: 'jlpt' | 'custom' | 'kana';
  /** Custom cards only: the id of the clip that says the word, when there
   *  is one (src/shared/listVoice.ts). The engine never reads it. */
  voice?: string;
  sentence?: { ja: string; en: string };
  kanjiParts?: { char: string; meaning: string }[];
}

/** `listening`: the word is heard, not read. A marker falls, the word's clip
 *  is said, and the answer is the word's kana, as in reading mode. `kana`:
 *  one kana falls and the answer is how it sounds (kana phase 1 design §2). */
export type GameMode = 'reading' | 'recall' | 'listening' | 'kanji' | 'kana';

/** One kanji of a word, with the data's short meaning for it (null when the
 *  card carries none, as imported cards do). */
export interface KanjiPart {
  char: string;
  meaning: string | null;
}

/** Kanji mode: a card whose reading clears a falling kanji, with its readings
 *  already in the matcher's comparison forms (matcher.kanjiAnswer), so a key
 *  press does not convert every word of a common kanji again. */
export interface KanjiAnswer {
  card: Card;
  /** The canonical form of each reading. */
  exact: readonly string[];
  /** Every accepted form of each reading, naive-typing variants included. */
  forms: readonly string[];
}

/** A reviewable card and its draw weight, computed by the server (§3.4).
 *  Weights are relative odds; the engine never interprets their scale. */
export interface SeenCardRef {
  id: string;
  weight: number;
  /** The card is a conquered one; absent means false. The server computes it,
   *  the engine only reads it (the lapse). */
  owned?: boolean;
}

/** What this run may introduce and review. Injected — the engine never derives it. */
export interface EnginePlan {
  newCardIds: readonly string[];
  /** The complete reviewable set. Pool cards in NEITHER list are locked and
   *  must never spawn (§5.3): with a tier gate, "not new" no longer implies
   *  "met". */
  seenCards: readonly SeenCardRef[];
  runBudget: number;
  perWaveNewCap: number;
}

/** A word's lit state while it falls: 'lit' words are owned cards, 'dark' ones
 *  are lapsed comebacks, everything else is 'plain'. */
export type LightState = 'plain' | 'lit' | 'dark';

export interface AirborneWord {
  instanceId: number;
  card: Card;
  lane: number; // index into LANES
  x: number; // 0..1 horizontal center
  y: number; // 0 = top, 1 = floor
  speed: number; // y-units per second
  spawnedAt: number; // engine clock ms
  firstKeyAt: number | null; // engine clock ms of first lock-on keystroke
  backspaceCount: number;
  hintShown: boolean; // recall-mode grace hint (always false in M1)
  wasTargeted: boolean;
  light: LightState;
  comeback: boolean;
  /** Recall mode only: the readings of the pool's other cards that share this
   *  card's gloss ("blue" is both 青 and 青い). The gloss is all the player
   *  sees, so any of them is a right answer; the card's own readings still
   *  win when both are airborne (matcher.findExactMatches). */
  altKana?: readonly string[];
  /** Kanji mode only: the one kanji this word shows as it falls. `card` is
   *  then the seen card it was drawn from, which is not shown unless the
   *  kanji lands. */
  kanji?: KanjiPart;
  /** Kanji mode only: every card whose reading clears this kanji, `card`
   *  first, then the other cards the player has met, then the rest. */
  answers?: readonly KanjiAnswer[];
}

export type GameEvent =
  | { type: 'wordSpawned'; word: AirborneWord }
  /** `points` is everything the kill scored; `speedBonus` is the part of it
   *  earned by clearing the word high on the field (scoring.scoreKill).
   *  `msToKill` runs from the spawn; `msOnWord` is the time the player spent
   *  on this word alone (engine/timeOnWord.ts). */
  | {
    type: 'wordKilled'; word: AirborneWord; msToKill: number; msOnWord: number; points: number; speedBonus: number; combo: number; relit: boolean;
    /** Kanji mode only: the card whose reading was typed. It contains the
     *  kanji that fell and need not be `word.card`. */
    answer?: Card;
  }
  | { type: 'wordMissed'; word: AirborneWord; lapse: boolean; light: LightState }
  | { type: 'wrongSubmit'; submittedKana: string }
  | { type: 'bufferChanged'; kana: string; romaji: string; lockedIds: number[] }
  | { type: 'waveStarting'; wave: number; cards: Card[]; newCards: Card[] }
  | { type: 'resumed'; wave: number }
  | { type: 'waveCleared'; wave: number }
  | { type: 'heartRestored'; wave: number; lives: number }
  | { type: 'paused' }
  | { type: 'unpaused' }
  | { type: 'gameOver'; score: number; wave: number; ownedIds: string[] };

export type GameStatus = 'idle' | 'waveIntro' | 'playing' | 'paused' | 'gameOver';

export interface EngineSnapshot {
  status: GameStatus;
  mode: GameMode;
  score: number;
  lives: number;
  /** True in a run with no hearts (config `lives: 0`, a placement wave, kana
   *  phase 3 design §2.5): nothing is lost when a word lands, and the HUD
   *  shows no pips. Absent for every other run. */
  noLives?: true;
  /** In a run with no hearts, once a wave has begun: how many of the wave's
   *  words are still to fall or still in the air, of how many in all. With no
   *  pips to watch, it is what tells a placement wave's player how far along
   *  they are. Absent for every other run. */
  waveLeft?: { left: number; size: number };
  wave: number;
  combo: number;
  maxCombo: number;
  kills: number;
  wrongSubmits: number;
  bufferKana: string;
  bufferRomaji: string;
  lockedIds: number[];
  missed: Card[];
  timeMs: number;
  maxWaves: number; // mirrors EngineConfig.maxWaves; 0 = endless
  cleared: boolean; // the run ended by clearing wave `maxWaves`, not by losing every life
}

export interface EngineConfig {
  /** Hearts at the start. 0 = none: a landed word costs nothing and never
   *  ends the run (kana phase 3 design §2.5). */
  lives: number;
  baseWaveSize: number; // words in wave 1
  waveSizeGrowth: number; // +words per wave
  maxWaveSize: number;
  maxAirborne: number;
  baseFallSpeed: number; // y-units/sec at wave 1
  fallSpeedGrowth: number; // multiplier increment per wave
  maxFallSpeed: number;
  baseSpawnIntervalMs: number;
  spawnIntervalDecay: number; // multiplier per wave
  minSpawnIntervalMs: number;
  interWaveDelayMs: number;
  hintAtY: number; // recall mode: kanji grace hint appears when word.y crosses this
  pauseOnWaveStart: boolean; // emit waveStarting and hold in 'waveIntro' until resume()
  maxWaves: number; // waves before the run ends cleared; 0 = endless
  /** A wave from this one on, cleared with no miss and no wrong answer, gives
   *  back one lost heart (never above `lives`). 0 = never. */
  perfectWaveHeartFrom: number;
  /** Most times one card may fall in a single wave; a wave over a pool too
   *  small to fill it is cut short instead of repeating. 0 = no limit. */
  maxRepeatsPerWave: number;
  /** Extra introductions allowed before a wave when nothing at all is
   *  reviewable yet (a first run's wave 1), so it is not the same two words. */
  emptyPoolExtraIntros: number;
  /** Starting pace: fall speed, spawn interval and the score's wave bonus are
   *  worked out as if the wave were `wave + paceWaveOffset`. Wave size, the
   *  wave number shown and introductions are untouched. 0 = the normal ramp. */
  paceWaveOffset: number;
}
