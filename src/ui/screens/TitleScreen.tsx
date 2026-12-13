import { useCallback, useEffect, useState } from 'react';
import { DAILY_OFFLINE, dailyIsWaiting, dailyLine } from '../../daily';
import { fetchDaily } from '../../data/dailyClient';
import { getSettings, updateSettings } from '../../data/settings';
import { fetchToday } from '../../data/todayClient';
import { kanaAnswerStarts, settingsForKanaAnswer, shouldAskKana, type KanaAnswer, type KatakanaAnswer } from '../../kanaQuestion';
import { refreshKanaSolid, romajiDefault } from '../../romajiHelp';
import { KanaQuestion } from './KanaQuestion';
import { cssHex, PALETTE } from '../../design/palette';
import { visualParams } from '../../design/visualParams';
import { brushStrokeDataUri } from '../../render/brushStroke';
import type { Daily } from '../../shared/daily';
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
  /** Start today's daily challenge. App fetches it again when asked, so what
   *  starts is the server's answer then, not this screen's earlier one. */
  onDaily?: () => void;
  /** A challenge is being fetched for a press already made. */
  dailyLoading?: boolean;
  /** Why the last press could not start a challenge, or null. */
  dailyError?: string | null;
  /** Start a Hiragana run in kana mode: the first-run question's No (kana
   *  phase 1 design §7.2). */
  onKanaStart?: () => void;
  /** A little to the kana question: a Hiragana placement wave (kana phase 3 design §3). */
  onKanaPlacement?: () => void;
}

/** Second-pass spec §5.1: the title is an arcade screen — hazard stripe,
 *  ghost words falling in the outer lanes, a neon sign that flickers on,
 *  the floor raised to a horizon, the controls in the machine band. */
export function TitleScreen({
  onStart, onStats, onSettings, onDaily, dailyLoading = false, dailyError = null, onKanaStart, onKanaPlacement,
}: TitleScreenProps) {
  const { effects } = useSettings();
  const { flicker, bleed } = visualParams(effects);
  // Today's new words and the streak, asked for each time the title is shown
  // (so it is fresh after a run). Null until it is known, and for good when
  // the server does not answer.
  const [today, setToday] = useState<string | null>(null);
  // The same answer decides the first-run question and, for a device that has
  // never chosen, romaji help's default (kana phase 1 design §6.1, §7.1). The
  // solid kana are asked for too, for romaji help on Auto (§6.3).
  const [askKana, setAskKana] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void refreshKanaSolid();
    void fetchToday().then((fetched) => {
      if (cancelled) return;
      if (fetched !== null) setToday(todayLine(fetched));
      const settings = getSettings();
      if (shouldAskKana(settings, fetched)) {
        setAskKana(true);
        return;
      }
      if (settings.romajiHelp === undefined) {
        const help = romajiDefault(fetched);
        if (help !== null) updateSettings({ romajiHelp: help });
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const answerKana = useCallback(
    (answer: KanaAnswer, katakana?: KatakanaAnswer) => {
      updateSettings(settingsForKanaAnswer(answer, katakana));
      setAskKana(false);
      const starts = kanaAnswerStarts(answer);
      if (starts === 'kana') onKanaStart?.();
      else if (starts === 'placement') onKanaPlacement?.();
    },
    [onKanaStart, onKanaPlacement],
  );
  // Today's daily challenge: 'unknown' until the server has answered, null
  // when it does not. Asked for when the title is shown and again whenever
  // the window is looked at, so a title left open overnight does not go on
  // showing yesterday's tries as today's.
  const [daily, setDaily] = useState<Daily | null | 'unknown'>('unknown');
  useEffect(() => {
    let cancelled = false;
    const ask = (): void => {
      void fetchDaily().then((fetched) => {
        if (!cancelled) setDaily(fetched);
      });
    };
    ask();
    window.addEventListener('focus', ask);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', ask);
    };
  }, []);
  // One line: why a press just failed, else what the server says of today.
  const dailyText = dailyError
    ?? (daily === 'unknown' ? '\u00a0' : daily === null ? DAILY_OFFLINE : dailyLine(daily));
  const dailyReady = daily !== 'unknown' && daily !== null && daily.available;
  const dailyWaiting = dailyReady && dailyIsWaiting(daily);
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
        {/* The daily challenge's state, in words at every effects level: the
            entry's accent below only repeats "today's is waiting". Always
            rendered, like the line above. */}
        <p className="title-daily" data-testid="title-daily" data-waiting={dailyWaiting ? '' : undefined} aria-live="polite">{dailyText}</p>
        <p className="hint">Keyboard: a–z romaji · Enter submit · Backspace edit · Esc clear, then pause</p>
      </div>
      <div className="title-floor" style={{ backgroundImage: `url("${titleFloorUrl()}")` }} aria-hidden="true" />
      <div className="machine-band title-band">
        <button className="primary" data-testid="start-button" onClick={onStart}>Start</button>
        {/* Off until the server has said there is a challenge today: its
            words come from the player's history, so without the server there
            is none to start. The line above says why. */}
        <button data-testid="daily-button" data-waiting={dailyWaiting ? '' : undefined} disabled={!dailyReady || dailyLoading} onClick={onDaily}>
          {dailyLoading ? 'Loading…' : 'Daily'}
        </button>
        <button data-testid="stats-button" onClick={onStats}>Stats</button>
        <button data-testid="settings-button" onClick={onSettings}>Settings</button>
      </div>
      {askKana && <KanaQuestion onAnswer={answerKana} />}
    </div>
  );
}
