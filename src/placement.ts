import { DEFAULT_CONFIG } from './engine/constants';
import type { Card, EngineConfig, EnginePlan, GameEvent } from './engine/types';
import type { TierProgress } from './shared/api';
import { KANA_CARDS, KANA_SPEED_BAR_MS, type KanaScript } from './shared/kana';

/**
 * The placement wave (kana PRD R7, kana phase 3 design §2): one wave over
 * every kana of a script, each falling once, with no hearts. A kana cleared
 * under the speed bar is placed; the server derives that from the run's
 * attempts, by its pool key (server/placement.ts).
 */

const PREFIX = 'placement:';

/** The pool key a placement run records under, as a daily records under its own. */
export function placementPool(script: KanaScript): string {
  return `${PREFIX}${script}`;
}

/** The script of a placement pool key, or null for any other pool. */
export function placementScriptOf(pool: string): KanaScript | null {
  if (pool === `${PREFIX}hiragana`) return 'hiragana';
  if (pool === `${PREFIX}katakana`) return 'katakana';
  return null;
}

/** The script's kana, the cards a placement run falls from. */
export function placementCards(script: KanaScript): Card[] {
  return [...KANA_CARDS[script]];
}

/**
 * The engine overrides (§2.1): one wave the size of the script, each kana
 * once, no hearts. A kana every 0.9 s, at most five in the air, falling at a
 * normal run's wave-1 speed (about 14 s top to floor): a fluent reader is done
 * in about 100 s. The fall does not make placing easier: the speed bar is
 * what places a kana, and it counts time on the kana, not how far it fell.
 */
export function placementConfig(size: number): Partial<EngineConfig> {
  return {
    lives: 0,
    maxWaves: 1,
    baseWaveSize: size,
    waveSizeGrowth: 0,
    maxWaveSize: size,
    maxRepeatsPerWave: 1,
    maxAirborne: 5,
    baseFallSpeed: DEFAULT_CONFIG.baseFallSpeed,
    fallSpeedGrowth: 0,
    maxFallSpeed: DEFAULT_CONFIG.baseFallSpeed,
    baseSpawnIntervalMs: 900,
    spawnIntervalDecay: 1,
    minSpawnIntervalMs: 900,
    perfectWaveHeartFrom: 0,
  };
}

/** Every kana as a seen card at weight 1: nothing new, nothing taught. */
export function placementPlan(cards: readonly Card[]): EnginePlan {
  return {
    newCardIds: [],
    seenCards: cards.map((card) => ({ id: card.id, weight: 1, owned: false })),
    runBudget: 0,
    perWaveNewCap: 0,
  };
}

/** Said under the playfield while placement runs, where a run says why it
 *  has no new words. */
export const PLACEMENT_NOTICE = 'Placement: clear each kana you can read, fast. Nothing is lost when one lands.';

/** True when `event` places a kana: a clear under the speed bar, rounded as
 *  the recorder rounds it, so the count here is the server's (§2.2). */
export function placesKana(event: GameEvent): boolean {
  return event.type === 'wordKilled' && Math.round(event.msOnWord) < KANA_SPEED_BAR_MS;
}

const FIRST_KANA: Record<KanaScript, string> = { hiragana: 'あ', katakana: 'ア' };

/**
 * The results line (§2.5): how many this run placed, and where the rows now
 * stand, from the kana pool's plan asked for after the run's attempts were
 * sent. `tiers` null (no server answer) leaves the rows out.
 */
export function placementLine(script: KanaScript, placed: number, total: number, tiers: readonly TierProgress[] | null): string {
  const head = placed === 0 ? 'Nothing placed this time' : `Placed ${placed} of ${total} ${script}`;
  const progress = tiers?.find((t) => t.level === script);
  if (progress === undefined) return `${head}.`;
  if (progress.index === null) return `${head} — every row is solid.`;
  if (progress.index === 1) return `${head} — the rows start from ${FIRST_KANA[script]}.`;
  if (progress.index === 2) return `${head} — row 1 is solid.`;
  return `${head} — rows 1 to ${progress.index - 1} are solid.`;
}
