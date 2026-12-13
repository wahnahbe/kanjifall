import { useEffect, useState } from 'react';
import { visualParams } from '../../design/visualParams';
import { romajiFor, scriptsRead, useKanaSolid } from '../../romajiHelp';
import type { Card, EngineSnapshot } from '../../engine/types';
import { useSettings } from '../useSettings';
import { warmInkCanvas } from '../inkCanvas';
import { BufferReject } from './BufferReject';
import { HeartBackTick } from './HeartBackTick';
import { PerfectEnso } from './PerfectEnso';
import { PERFECT_FIRST_WAVE } from '../perfectWave';
import { pipStates } from './pips';

interface HudProps {
  snapshot: EngineSnapshot;
  waveLabelHidden?: boolean;
  lastWon?: Card | null;
  /** The wave just cleared with no miss and no wrong answer, until the next
   *  one starts (PRD R17); null otherwise. */
  perfectWave?: number | null;
  /** That perfect wave also gave back a lost heart. */
  heartBack?: boolean;
  /** What the last kill scored, and how much of it was for speed. */
  lastGain?: { points: number; speedBonus: number } | null;
}

export function Hud({ snapshot, waveLabelHidden = false, lastWon = null, perfectWave = null, heartBack = false, lastGain = null }: HudProps) {
  // Spec §7: "Lives, score, combo, buffer" glow on their accents at `full`
  // only — flat at `reduced` and `off`. useSettings() (not a one-off
  // getSettings() read) so a live settings change repaints immediately,
  // matching every other effects-driven surface in the HUD/playfield.
  const settings = useSettings();
  const { effects, romajiHelp } = settings;
  const solidKana = useKanaSolid();
  const glowFull = effects === 'full';
  // Ink-miss spec §4: a wrong answer is shown on the buffer. Counted here,
  // not read off the snapshot's total, so only a rejection that happens
  // while this HUD is on screen plays: a HUD mounted into a run that already
  // has wrong answers shows nothing, and a new run (the total back at 0) is
  // not a rejection. Adjusted during render, so the cue is in the same
  // commit as the cleared buffer.
  const [seenWrong, setSeenWrong] = useState(snapshot.wrongSubmits);
  const [rejections, setRejections] = useState(0);
  if (snapshot.wrongSubmits !== seenWrong) {
    setSeenWrong(snapshot.wrongSubmits);
    if (snapshot.wrongSubmits > seenWrong) setRejections(rejections + 1);
  }
  // The strike's sheet is decoded ahead of the first wrong answer, so that
  // one is not the only one without its ink.
  const { inkAlpha, inkGlitch } = visualParams(effects);
  useEffect(() => {
    if (inkAlpha > 0) warmInkCanvas('strike', inkGlitch === 1 ? 'glitch' : 'calm');
  }, [inkAlpha, inkGlitch]);
  // The perfect wave's enso is warmed once a perfect clear can happen (from
  // wave 2 on), so the first one is not the only one drawn late.
  const ensoWanted = inkAlpha > 0 && snapshot.wave >= PERFECT_FIRST_WAVE;
  useEffect(() => {
    if (ensoWanted) warmInkCanvas('enso', inkGlitch === 1 ? 'glitch' : 'calm');
  }, [ensoWanted, inkGlitch]);
  // Ink-moments spec §6: a perfect wave is marked at its header until the
  // next wave starts. The label is the state and renders at every effects
  // level; the enso beside the header is decoration. Neither shows while
  // the header itself is hidden for the wave intro.
  const perfect = perfectWave !== null && perfectWave === snapshot.wave && !waveLabelHidden;
  // Second-pass spec §4.5 / §6: the wave label bleeds in when the beat hands
  // over to it, except at effects off, where it simply appears in its slot.
  const waveClass = ['hud-wave', waveLabelHidden ? 'hud-wave-hidden' : '', visualParams(effects).bleed === 1 ? 'hud-wave-bleed' : '']
    .filter(Boolean)
    .join(' ');
  // Answer-flanks spec: the last word won sits either side of the buffer. The
  // flanks are game state, so they render at every effects level; only the
  // bleed-in is gated, by the same rule as the wave label.
  const flankClass = (side: 'reading' | 'gloss') =>
    ['hud-flank', `hud-flank-${side}`, lastWon ? 'hud-flank-fresh' : '', lastWon && visualParams(effects).bleed === 1 ? 'hud-flank-bleed' : '']
      .filter(Boolean)
      .join(' ');
  // In listening mode the word itself was never on screen, and in kanji mode
  // what fell was one kanji, so the flank shows how the word is written as
  // well as how it is read. The other modes have shown one of the two already.
  const showsWritten = snapshot.mode === 'listening' || snapshot.mode === 'kanji';
  const wonReading = lastWon === null
    ? ''
    : showsWritten && lastWon.kanji !== null ? `${lastWon.kanji} ${lastWon.kana[0]}` : lastWon.kana[0];
  // Romaji help (kana phase 1 design §6.2): under the reading of the word just
  // won, never on a falling word. Kana mode's gloss flank is already the
  // romaji, so it has none.
  const wonRomaji = lastWon === null || snapshot.mode === 'kana' ? null : romajiFor(lastWon.kana[0], romajiHelp, solidKana, scriptsRead(settings));
  return (
    <div className={glowFull ? 'hud hud-glow' : 'hud'}>
      <div className="hud-stripe" />
      <div className="hud-top">
        <div className="hud-block">
          <span className="hud-tab">SCORE</span>
          <span className="hud-value hud-value-word" data-testid="score">{snapshot.score}</span>
          {/* What the last kill was worth. It is state, so it renders at every
              effects level; keyed by kill so each one fades in afresh. */}
          {lastGain !== null && (
            <span key={snapshot.kills} className="hud-gain" data-testid="score-gain">
              +{lastGain.points}
              {lastGain.speedBonus > 0 && (
                <span className="hud-gain-speed" data-testid="score-gain-speed"> speed +{lastGain.speedBonus}</span>
              )}
            </span>
          )}
        </div>
        <div className={waveClass}>
          <span className="hud-wave-jp">第{snapshot.wave}波</span>
          <span className="hud-wave-lat" data-testid="wave">wave {snapshot.wave}{snapshot.maxWaves > 0 ? ` / ${snapshot.maxWaves}` : ''}</span>
          {perfect && (
            <span className="hud-wave-mark">
              <PerfectEnso key={perfectWave} />
              <span className="hud-wave-perfect" data-testid="wave-perfect">{heartBack ? 'perfect · heart back' : 'perfect'}</span>
            </span>
          )}
        </div>
        <div className="hud-right">
          <div className={`hud-block${snapshot.combo > 0 ? '' : ' hud-block-empty'}`}>
            <span className="hud-tab">COMBO</span>
            <span
              className={`hud-value hud-value-accent${snapshot.combo > 0 ? ' combo-pop' : ''}`}
              key={snapshot.combo}
              data-testid="combo"
            >
              {snapshot.combo > 0 ? `×${snapshot.combo}` : ''}
            </span>
          </div>
          {!snapshot.noLives && <div className="hud-pips" data-testid="lives">
            {pipStates(snapshot.lives).map((state, i) => (
              <span
                key={i}
                className={`hud-pip hud-pip-${state}${perfect && heartBack && i === snapshot.lives - 1 ? ' hud-pip-back' : ''}`}
              />
            ))}
            {/* Ink for the pip that came back: decoration, under the pip. */}
            {perfect && heartBack && <HeartBackTick key={perfectWave} pip={snapshot.lives - 1} />}
          </div>}
          {/* With no hearts there are no pips: their place says how many of
              the wave are still to come, so a placement wave shows how far
              along it is. State, so it renders at every effects level. */}
          {snapshot.noLives && snapshot.waveLeft !== undefined && (
            <div className="hud-left" data-testid="wave-left">
              <span className="hud-left-count">{snapshot.waveLeft.left}</span> of {snapshot.waveLeft.size} left
            </div>
          )}
        </div>
      </div>
      <div className="hud-band">
        <div className="hud-flank-cell" data-testid="flank-reading-cell">
          <span key={`r${snapshot.kills}`} className={flankClass('reading')} data-testid="flank-reading" lang="ja">{wonReading}</span>
          {wonRomaji !== null && (
            <span key={`m${snapshot.kills}`} className="hud-flank-romaji" data-testid="flank-romaji">{wonRomaji}</span>
          )}
        </div>
        <div className="hud-buffer" data-testid="kana-buffer">
          <span className="hud-buffer-tick">IN</span>
          <span className="hud-buffer-kana">{snapshot.bufferKana || ' '}</span>
          <span className="hud-buffer-caret" aria-hidden="true" />
          {rejections > 0 && <BufferReject key={rejections} />}
        </div>
        <span key={`g${snapshot.kills}`} className={flankClass('gloss')} data-testid="flank-gloss">{lastWon?.gloss ?? ''}</span>
      </div>
    </div>
  );
}
