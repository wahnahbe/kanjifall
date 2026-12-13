import { useEffect, useRef } from 'react';
import { sfx } from '../../audio/sfx';
import { dailyResultLine, type DailyResult } from '../../daily';
import type { Card, EngineSnapshot } from '../../engine/types';
import type { OwedRow } from '../../revengePool';
import { formatClearTime, pickSlowestClears, slowClearKey, type SlowestClear } from '../../slowestClears';
import { NewBestUnderline } from '../NewBestUnderline';
import { TierSeal } from '../TierSeal';
import { useSettings } from '../useSettings';

/** What a lapse is called after the run (PRD R18, the owner's choice of
 *  2026-12-06). During the run the same fact is "you had this"
 *  (render/light.ts): there it is said to the player as the word lands, here
 *  it labels a row. */
export const FORGOT_LABEL = 'forgot';

interface ResultsScreenProps {
  snapshot: EngineSnapshot;
  /** Every word dropped this sitting IN THIS RUN'S MODE and not cleared in
   *  it since, newest first, each with how many times it has fallen — the
   *  run's mode's share of App's session-wide pool (src/revengePool.ts,
   *  owedInMode), NOT this run's `snapshot.missed`: a word dropped
   *  two runs ago and still owed belongs on this results screen too, and
   *  one cleared since (in any run of this mode) does not. A word owed only
   *  in the other mode is not here: this screen's Revenge round could not
   *  settle it. The table and the Revenge
   *  round both read it; a word that fell more than once is marked ×N so
   *  three drops of two words never read as three words. A word the player
   *  had and dropped says "forgot" (PRD R18): the word is the signal, at
   *  every effects level, and a row without it is a lesson. */
  revengePool: readonly OwedRow[];
  /** Plain line naming the tier this run advanced, or null (tiered spec
   *  §5.4). The line is state and renders at every effects level. The
   *  celebration round it is the fanfare (juice-pass spec §6) and an ink seal
   *  stamped beside the line (ink-moments spec §3), which replaced the juice
   *  pass's banner pop and confetti dots. */
  tierAdvance: string | null;
  /** A placement wave's line (kana phase 3 design §2.5): what it placed and
   *  where the rows stand. Plain, with no seal or fanfare: placing nothing is
   *  not a celebration. Absent for every other run. */
  placementLine?: string | null;
  /** The best score for this mode and pool before this run, or null when
   *  there is none to show: no earlier run, the server did not answer, or a
   *  revenge round (its own short game, with no best). */
  bestBefore?: number | null;
  /** This run's clears, one per card with its slowest time
   *  (src/slowestClears.ts): the time the player spent on the word, not
   *  the time it hung in the air behind others. The screen lists the few that were slow, which
   *  are the words the player half-knows, so a run with no misses still
   *  leaves something to look at. Unlike `revengePool` this is one run's
   *  own: a slow clear two runs ago is not this run's news. */
  slowestClears?: readonly SlowestClear[];
  /** Set when the run was a daily challenge (src/daily.ts); null or absent
   *  for every other run. A daily's results are about today: the heading
   *  says whether the challenge was completed, `bestBefore` is TODAY's best
   *  before this try, and "Play again" is "Try again" (the same day's run
   *  once more). No Revenge round is offered: it would leave the challenge
   *  for a different game with no way back but the title. The words dropped
   *  are still listed and still owed, and the next normal run in the same
   *  mode offers them. */
  daily?: DailyResult | null;
  onRevenge: (pool: Card[]) => void;
  onPlayAgain: () => void;
  onTitle: () => void;
}

const NO_CLEARS: readonly SlowestClear[] = [];

export function ResultsScreen({
  snapshot, revengePool, tierAdvance, placementLine = null, bestBefore = null, slowestClears = NO_CLEARS, daily = null, onRevenge, onPlayAgain, onTitle,
}: ResultsScreenProps) {
  const missed = revengePool;
  // A word still owed is in the table above already, and a miss says more
  // about it than a slow clear does.
  const slowest = pickSlowestClears(slowestClears, new Set(missed.map(slowClearKey)));
  // Kanji mode's rows are kanji: each leads with the kanji itself, and the
  // word after it is one that clears it (the word it was dropped from, or
  // the word that was typed). The other modes' tables are unchanged.
  const kanjiRows = snapshot.mode === 'kanji';
  // Accuracy stays this run's own numbers: the pool spans runs.
  const attempts = snapshot.kills + snapshot.missed.length + snapshot.wrongSubmits;
  const accuracy = attempts === 0 ? 0 : Math.round((snapshot.kills / attempts) * 100);

  const dailyLine = daily === null ? null : dailyResultLine(daily, snapshot.score, bestBefore);

  const settings = useSettings();
  const playedRef = useRef(false);
  useEffect(() => {
    // Deliberately NOT reset on effect re-run: StrictMode's double-invocation
    // must not double-play, and a fresh results screen is a fresh component
    // instance with a fresh ref (the OPPOSITE of ImportScreen's disposedRef
    // pattern — see the juice-pass plan's Global Constraints).
    if (tierAdvance === null || playedRef.current) return;
    playedRef.current = true;
    sfx.tierFanfare();
  }, [tierAdvance]);

  return (
    <div className="overlay results" data-testid="results">
      {/* Two runs are capped, so `cleared` alone does not say which was cleared: a daily says so through `daily`, and any other clear is a revenge round's. */}
      {daily !== null
        ? <h2 data-testid="daily-heading">{snapshot.cleared ? 'Daily challenge complete' : 'Daily challenge over'}</h2>
        : <h2>{snapshot.cleared ? 'Revenge complete' : 'Run over'}</h2>}
      <p>
        <span data-testid="final-score">{snapshot.score}</span> pts · Wave {snapshot.wave}{snapshot.maxWaves > 0 ? ` / ${snapshot.maxWaves}` : ''} ·{' '}
        <span data-testid="accuracy">{accuracy}%</span> accuracy
      </p>
      {dailyLine !== null && (
        <p className={dailyLine.isNewBest ? 'best-score best-score-new' : 'best-score'} data-testid="daily-result">{dailyLine.text}</p>
      )}
      {dailyLine === null && bestBefore !== null && (
        snapshot.score > bestBefore
          ? <p className="best-score best-score-new" data-testid="best-score">New best · was {bestBefore}<NewBestUnderline /></p>
          : <p className="best-score" data-testid="best-score">Best {bestBefore}</p>
      )}
      {placementLine !== null && <p className="tier-advance" data-testid="placement-line">{placementLine}</p>}
      {tierAdvance !== null && settings.effects !== 'off' && (
        <div className="tier-celebration" data-testid="tier-celebration">
          <TierSeal />
          <p className="tier-advance" data-testid="tier-advance">{tierAdvance}</p>
        </div>
      )}
      {tierAdvance !== null && settings.effects === 'off' && (
        <p className="tier-advance" data-testid="tier-advance">{tierAdvance}</p>
      )}
      {/* The lists are the only part of the results that can grow: the pool
          holds up to 20 words. They scroll inside this region (index.css
          .results-lists) so the heading, the score and above all the buttons
          below never leave the screen. Every owed word stays readable, which
          is what the table is for; cutting it at "+12 more" would hide the
          words the Revenge round is about to ask for. The region takes
          focus so the arrow keys can scroll it, but Play again keeps the
          first focus. */}
      {(missed.length > 0 || slowest.length > 0) && (
      <div className="results-lists" data-testid="results-lists" role="group" aria-label="Words to review" tabIndex={0}>
      {missed.length > 0 && (
        <table className="missed">
          <tbody>
            {missed.map(({ card, drops, forgot, kanji }) => (
              <tr key={slowClearKey({ card, kanji })}>
                {kanjiRows && <td className="row-kanji" data-testid="missed-kanji" lang="ja">{kanji}</td>}
                <td>{card.kanji ?? '—'}</td>
                <td>{card.kana[0]}</td>
                <td>{card.gloss}</td>
                <td className="forgot">
                  {forgot && <span data-testid="forgot">{FORGOT_LABEL}</span>}
                </td>
                <td className="drops">
                  {drops > 1 && <span data-testid="drops">×{drops}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {slowest.length > 0 && (
        <table className="slowest" data-testid="slowest-clears">
          <caption>Slowest clears</caption>
          <tbody>
            {slowest.map(({ card, ms, kanji }) => (
              <tr key={slowClearKey({ card, kanji })} data-testid="slowest-clear">
                {kanjiRows && <td className="row-kanji" data-testid="slowest-kanji" lang="ja">{kanji}</td>}
                <td>{card.kanji ?? card.kana[0]}</td>
                <td>{card.kana[0]}</td>
                <td>{card.gloss}</td>
                <td className="time" data-testid="slowest-time">{formatClearTime(ms)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      </div>
      )}
      {daily !== null && missed.length > 0 && (
        <p className="hint" data-testid="daily-owed">These words stay owed. A Revenge round is offered after a normal run in this mode.</p>
      )}
      <div className="results-buttons">
        {daily === null && (
        <button
          data-testid="revenge-button"
          disabled={missed.length === 0}
          onClick={() => onRevenge(missed.map((e) => e.card))}
        >
          Revenge round ({missed.length})
        </button>
        )}
        {/* .primary and the keyboard default must agree (fix wave M6) — a
            primary that moves depending on state (was: revenge round when
            words were missed, the common case) is worse than one that
            doesn't, so autoFocus now always targets the visually-primary
            action instead of tracking `missed.length`. */}
        <button className="primary" autoFocus data-testid="play-again-button" onClick={onPlayAgain}>{daily === null ? 'Play again' : 'Try again'}</button>
        <button onClick={onTitle}>Title</button>
      </div>
    </div>
  );
}
