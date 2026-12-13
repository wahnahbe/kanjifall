import { useEffect, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { playScale } from '../../design/scale';
import type { DailyResult } from '../../daily';
import type { Card, EngineSnapshot } from '../../engine/types';
import type { RevengePoolEntry } from '../../revengePool';
import type { SlowestClear } from '../../slowestClears';
import { Hud } from '../hud/Hud';
import { ImeWarning } from '../hud/ImeWarning';
import { useRunEndBeat } from '../runEndBeat';
import { WaveStart } from '../WaveStart';
import { AcquisitionCeremony } from './AcquisitionCeremony';
import { ResultsScreen } from './ResultsScreen';

interface GameScreenProps {
  snapshot: EngineSnapshot;
  hostRef: Ref<HTMLDivElement>;
  introCards: Card[]; // this wave's newly introduced cards (waveStarting.newCards)
  planNotice: string | null;
  /** Forwarded straight to ResultsScreen (tiered spec §5.4). */
  tierAdvance: string | null;
  /** Forwarded straight to ResultsScreen: a placement wave's line. */
  placementLine?: string | null;
  /** Forwarded straight to ResultsScreen: the session-wide revenge pool. */
  revengePool: readonly RevengePoolEntry[];
  /** Forwarded straight to Hud: the last word won, shown in the buffer flanks. */
  lastWon?: Card | null;
  /** Forwarded straight to Hud: the wave just cleared perfectly, if any. */
  perfectWave?: number | null;
  /** Forwarded straight to Hud: the wave whose perfect clear gave a heart back. */
  heartBackWave?: number | null;
  /** Forwarded straight to Hud: what the last kill scored. */
  lastGain?: { points: number; speedBonus: number } | null;
  /** Forwarded straight to ResultsScreen: the best score before this run. */
  bestBefore?: number | null;
  /** Forwarded straight to ResultsScreen: this run's slowest clear per card. */
  slowestClears?: readonly SlowestClear[];
  /** Forwarded straight to ResultsScreen: set when the run is a daily challenge. */
  daily?: DailyResult | null;
  onIntroduced: (cardId: string) => void;
  /** Cards met before this run's ceremonies (kana phase 1 design §5.1). */
  metIds?: ReadonlySet<string>;
  onIntroComplete: () => void;
  /** Leave the pause (Escape does the same). */
  onUnpause?: () => void;
  /** End the run from the pause: it goes to the results like any other. */
  onEndRun?: () => void;
  onRevenge: (pool: Card[]) => void;
  onPlayAgain: () => void;
  onTitle: () => void;
}

export function GameScreen({
  snapshot, hostRef, introCards, planNotice, tierAdvance, placementLine = null, revengePool, lastWon, perfectWave, heartBackWave = null, lastGain = null, bestBefore = null, slowestClears, daily = null, onIntroduced, metIds, onIntroComplete,
  onUnpause, onEndRun, onRevenge, onPlayAgain, onTitle,
}: GameScreenProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  // Second-pass spec §3.3: the buffer kana and the HUD ramp scale with the
  // Pixi word size from the one pure function, keyed on the playfield's
  // height (the screen minus the machine band). Re-run on resize so the
  // CSS side never lags Pixi's. jsdom reports 0 → playScale clamps to 44.
  // `||` (not `??`): a mounted host never reports 0 in a browser, but in
  // jsdom the host's 0 must fall through to the root's height.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (root === null) return;
    const apply = (): void => {
      const host = root.querySelector<HTMLElement>('.pixi-host');
      const { wordPx, hudScale } = playScale(host?.clientHeight || root.clientHeight);
      root.style.setProperty('--size-word-play', `${wordPx}px`);
      root.style.setProperty('--hud-scale', String(hudScale));
    };
    apply();
    window.addEventListener('resize', apply);
    return () => window.removeEventListener('resize', apply);
  }, []);

  // Second-pass spec §4.5 (ordering amendment, plan Task 11): the ceremony
  // owns the pause first; when it completes, the beat owns the rest and is
  // what finally calls onIntroComplete (= engine.resume). Reset for every
  // new pause so wave N+1 starts at its own ceremony.
  const [introPhase, setIntroPhase] = useState<'ceremony' | 'beat'>('ceremony');
  useEffect(() => {
    if (snapshot.status !== 'waveIntro') setIntroPhase('ceremony');
  }, [snapshot.status, snapshot.wave]);

  // Ink-moments spec §5 (PRD R16): the playfield keeps the screen for one
  // ink beat when a run ends, and the results arrive after it. The stage
  // plays the ink (useEngine, on the gameOver event); this only holds the
  // results back, and not at all at effects off.
  const runEndBeat = useRunEndBeat(snapshot.status === 'gameOver');
  // The results are up. The spec says what the field shows during the beat
  // (a lost run's words, frozen where they were) and nothing about after it,
  // and under an 88% overlay those words read as smudges behind the score
  // and the tables. So once the results are shown the canvas goes out of
  // sight (index.css), as it does for a pause. Never during the beat: the
  // ink plays on that canvas.
  const resultsShown = snapshot.status === 'gameOver' && !runEndBeat;

  return (
    <div className="game-screen" ref={rootRef} data-testid="game-screen" data-run-end-beat={runEndBeat ? '' : undefined} data-results={resultsShown ? '' : undefined} data-paused={snapshot.status === 'paused' ? '' : undefined}>
      <div className="pixi-host" ref={hostRef} />
      <Hud snapshot={snapshot} waveLabelHidden={snapshot.status === 'waveIntro'} lastWon={lastWon} perfectWave={perfectWave} heartBack={heartBackWave !== null && heartBackWave === snapshot.wave} lastGain={lastGain} />
      <ImeWarning />
      {snapshot.status === 'playing' && planNotice !== null && (
        <p className="plan-notice" data-testid="plan-notice">{planNotice}</p>
      )}
      {/* The one key the mode adds. It is how to play, so it is on screen for
          the whole run and not only in a first-run tip. */}
      {snapshot.status === 'playing' && snapshot.mode === 'listening' && (
        <p className="plan-notice listen-hint" data-testid="listen-hint">Space · hear the lowest word again</p>
      )}
      {snapshot.status === 'waveIntro' && introPhase === 'ceremony' && (
        <AcquisitionCeremony
          cards={introCards}
          onIntroduced={onIntroduced}
          metIds={metIds}
          onComplete={() => setIntroPhase('beat')}
        />
      )}
      {snapshot.status === 'waveIntro' && introPhase === 'beat' && (
        <WaveStart wave={snapshot.wave} onDone={onIntroComplete} />
      )}
      {snapshot.status === 'paused' && (
        <div className="overlay pause" data-testid="pause" role="dialog" aria-label="Paused">
          <h2>Paused</h2>
          <p className="hint">Wave {snapshot.wave} · {snapshot.score} pts · the words wait where they were</p>
          <div className="results-buttons">
            <button className="primary" autoFocus data-testid="resume-button" onClick={onUnpause}>Resume</button>
            <button data-testid="end-run-button" onClick={onEndRun}>End run</button>
          </div>
          <p className="hint">Esc or Enter to resume</p>
        </div>
      )}
      {resultsShown && (
        <ResultsScreen
          snapshot={snapshot}
          revengePool={revengePool}
          tierAdvance={tierAdvance}
          placementLine={placementLine}
          bestBefore={bestBefore}
          slowestClears={slowestClears}
          daily={daily}
          onRevenge={onRevenge}
          onPlayAgain={onPlayAgain}
          onTitle={onTitle}
        />
      )}
    </div>
  );
}
