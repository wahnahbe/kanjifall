import { useEffect, useState } from 'react';
import { fetchToday } from '../../data/todayClient';
import { cssHex, PALETTE } from '../../design/palette';
import { visualParams } from '../../design/visualParams';
import { brushStrokeDataUri } from '../../render/brushStroke';
import { todayLine } from '../../todayLine';
import { probablyNoKeyboard } from '../noKeyboard';
import { useSettings } from '../useSettings';
import { TitleGhosts } from './TitleGhosts';
import { titleFloorUrl } from './titleFloor';

// The sign's stroke: seed 7 as before (TitleScreen's own seed), now at the
// sign's full width. The floor horizon is shared with the run chooser
// (titleFloor.ts). brushStrokeDataUri is a pure, synchronous string
// generator (no texture decode). Applied as a
// quoted url() value — the generator only percent-encodes < > # ", so the
// SVG's own attribute spaces stay literal and would end an unquoted CSS
// url() token.
const SIGN_RULE_SEED = 7;
// One string per system colour, like titleFloorUrl(): the colour is inside
// the SVG, and the system colour is the active theme's.
const signRuleUrls = new Map<string, string>();
function signRuleUrl(): string {
  const colour = cssHex(PALETTE.system);
  let url = signRuleUrls.get(colour);
  if (url === undefined) {
    url = brushStrokeDataUri(colour, SIGN_RULE_SEED, { width: 480, height: 14, displacementScale: 5 });
    signRuleUrls.set(colour, url);
  }
  return url;
}

interface TitleScreenProps {
  onStart: () => void;
  onStats: () => void;
  onSettings: () => void;
}

/** Second-pass spec §5.1: the title is an arcade screen — hazard stripe,
 *  ghost words falling in the outer lanes, a neon sign that flickers on,
 *  the floor raised to a horizon, the controls in the machine band. */
export function TitleScreen({ onStart, onStats, onSettings }: TitleScreenProps) {
  const { effects } = useSettings();
  const { flicker, bleed } = visualParams(effects);
  // Today's new words and the streak, asked for each time the title is shown
  // (so it is fresh after a run). Null until it is known, and for good when
  // the server does not answer.
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void fetchToday().then((fetched) => {
      if (!cancelled && fetched !== null) setToday(todayLine(fetched));
    });
    return () => {
      cancelled = true;
    };
  }, []);
  // Asked once, on the first render, so the line is there from the start or
  // never: nothing on the title moves for it afterwards.
  const [noKeyboard] = useState(probablyNoKeyboard);
  return (
    <div className="title-screen" data-testid="title" data-motion={bleed} data-flicker={flicker}>
      <div className="hud-stripe" />
      <TitleGhosts />
      <div className="title-stage">
        <div className="title-sign" data-testid="title-sign" data-flicker={flicker}>
          <span className="title-corner title-corner-tl" aria-hidden="true" />
          <span className="title-corner title-corner-tr" aria-hidden="true" />
          <span className="title-corner title-corner-bl" aria-hidden="true" />
          <span className="title-corner title-corner-br" aria-hidden="true" />
          <h1 className="title-word">KanjiFall</h1>
          <div className="title-rule" style={{ backgroundImage: `url("${signRuleUrl()}")` }} />
          <p className="title-jp" lang="ja">漢字落</p>
        </div>
        <p className="title-tagline">Type the reading. Press Enter. Don&apos;t let words hit the floor.</p>
        {/* Says it and nothing more: a tablet with a keyboard attached plays
            fine, so Start is never taken away. Absent on a desktop, where it
            takes no room. */}
        {noKeyboard && (
          <p className="title-notice" data-testid="title-no-keyboard" role="note">
            KanjiFall is played on a keyboard. On this device, connect one to play.
          </p>
        )}
        {/* Always rendered, so the stage does not move when the line arrives. */}
        <p className="title-today" data-testid="title-today" aria-live="polite">{today ?? '\u00a0'}</p>
        <p className="hint">Keyboard: a–z romaji · Enter submit · Backspace edit · Esc clear, then pause</p>
      </div>
      <div className="title-floor" style={{ backgroundImage: `url("${titleFloorUrl()}")` }} aria-hidden="true" />
      <div className="machine-band title-band">
        <button className="primary" data-testid="start-button" onClick={onStart}>Start</button>
        <button data-testid="stats-button" onClick={onStats}>Stats</button>
        <button data-testid="settings-button" onClick={onSettings}>Settings</button>
      </div>
    </div>
  );
}
