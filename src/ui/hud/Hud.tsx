import { visualParams } from '../../design/visualParams';
import type { Card, EngineSnapshot } from '../../engine/types';
import { useSettings } from '../useSettings';
import { pipStates } from './pips';

export function Hud({ snapshot, waveLabelHidden = false, lastWon = null }: { snapshot: EngineSnapshot; waveLabelHidden?: boolean; lastWon?: Card | null }) {
  // Spec §7: "Lives, score, combo, buffer" glow on their accents at `full`
  // only — flat at `reduced` and `off`. useSettings() (not a one-off
  // getSettings() read) so a live settings change repaints immediately,
  // matching every other effects-driven surface in the HUD/playfield.
  const { effects } = useSettings();
  const glowFull = effects === 'full';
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
  return (
    <div className={glowFull ? 'hud hud-glow' : 'hud'}>
      <div className="hud-stripe" />
      <div className="hud-top">
        <div className="hud-block">
          <span className="hud-tab">SCORE</span>
          <span className="hud-value hud-value-word" data-testid="score">{snapshot.score}</span>
        </div>
        <div className={waveClass}>
          <span className="hud-wave-jp">第{snapshot.wave}波</span>
          <span className="hud-wave-lat" data-testid="wave">wave {snapshot.wave}{snapshot.maxWaves > 0 ? ` / ${snapshot.maxWaves}` : ''}</span>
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
          <div className="hud-pips" data-testid="lives">
            {pipStates(snapshot.lives).map((state, i) => (
              <span key={i} className={`hud-pip hud-pip-${state}`} />
            ))}
          </div>
        </div>
      </div>
      <div className="hud-band">
        <span key={`r${snapshot.kills}`} className={flankClass('reading')} data-testid="flank-reading" lang="ja">{lastWon?.kana[0] ?? ''}</span>
        <div className="hud-buffer" data-testid="kana-buffer">
          <span className="hud-buffer-tick">IN</span>
          <span className="hud-buffer-kana">{snapshot.bufferKana || ' '}</span>
          <span className="hud-buffer-caret" aria-hidden="true" />
        </div>
        <span key={`g${snapshot.kills}`} className={flankClass('gloss')} data-testid="flank-gloss">{lastWon?.gloss ?? ''}</span>
      </div>
    </div>
  );
}
