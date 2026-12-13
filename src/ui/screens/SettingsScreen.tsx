import { VOICE_CREDIT } from '../../audio/speech';
import { updateSettings, type Settings } from '../../data/settings';
import { THEME_IDS, THEMES } from '../../design/themes';
import { useSettings } from '../useSettings';

// What the pickers show. The stored values (and the test ids built from
// them) stay lowercase; these are only their names on screen.
const EFFECTS_LABELS: Record<Settings['effects'], string> = { full: 'Full', reduced: 'Reduced', off: 'Off' };
const PACE_LABELS: Record<Settings['startPace'], string> = { normal: 'Normal', fast: 'Fast', faster: 'Faster' };
const ROMAJI_LABELS: Record<NonNullable<Settings['romajiHelp']>, string> = { auto: 'Auto', always: 'Always', off: 'Off' };

interface SettingsScreenProps {
  onBack: () => void;
}

/** Live-applied device settings (juice-pass spec §3.2): no save button —
 *  every control writes through the store, and the running stage/audio
 *  subscribe to the same store. */
export function SettingsScreen({ onBack }: SettingsScreenProps) {
  const settings = useSettings();
  return (
    <div className="screen-center settings-screen" data-testid="settings">
      <h2>Settings</h2>
      <label htmlFor="sound-toggle">
        <input
          id="sound-toggle"
          data-testid="sound-toggle"
          type="checkbox"
          checked={settings.sound}
          onChange={(e) => updateSettings({ sound: e.target.checked })}
        />{' '}
        Sound
      </label>
      <label htmlFor="volume-slider">
        Volume{' '}
        <input
          id="volume-slider"
          data-testid="volume-slider"
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={settings.volume}
          disabled={!settings.sound}
          onChange={(e) => updateSettings({ volume: Number(e.target.value) })}
        />
      </label>
      <label htmlFor="voice-toggle">
        <input
          id="voice-toggle"
          data-testid="voice-toggle"
          type="checkbox"
          checked={settings.voice}
          disabled={!settings.sound}
          onChange={(e) => updateSettings({ voice: e.target.checked })}
        />{' '}
        Speak words
      </label>
      {/* The voice's licence asks for this credit wherever its clips are used. */}
      <p className="hint" data-testid="voice-credit" lang="ja">{VOICE_CREDIT}</p>
      {/* Label, hint, then the choices: the label names the radiogroup and
          the hint describes it, for a screen reader as for the eye. The hint
          follows visualParams.ts: reduced halves the decoration and turns
          flicker, shake and drift off; off zeroes it and keeps game state. */}
      <div className="setting-group">
        <p id="effects-label">Effects</p>
        <p className="hint" id="effects-hint" data-testid="effects-hint">
          Glow, ink and screen motion. Reduced dims them and drops flicker, shake and drift. Off leaves only what the game needs.
        </p>
        <div className="picker-row setting-choices" role="radiogroup" aria-labelledby="effects-label" aria-describedby="effects-hint">
          {(['full', 'reduced', 'off'] as const).map((level) => (
            <button
              key={level}
              data-testid={`effects-${level}`}
              className={settings.effects === level ? 'picker selected' : 'picker'}
              role="radio"
              aria-checked={settings.effects === level}
              onClick={() => updateSettings({ effects: level })}
            >
              {EFFECTS_LABELS[level]}
            </button>
          ))}
        </div>
      </div>
      <label htmlFor="crt-toggle">
        <input
          id="crt-toggle"
          data-testid="crt-toggle"
          type="checkbox"
          checked={settings.crt}
          onChange={(e) => updateSettings({ crt: e.target.checked })}
        />{' '}
        CRT
      </label>
      <div className="setting-group">
        <p id="theme-label">Theme</p>
        <p className="hint" id="theme-hint" data-testid="theme-hint">
          The colours of the whole game. Night is ink lit as neon. Paper is dark ink on warm paper. Sumi is a warmer dark with jade light.
        </p>
        <div className="picker-row setting-choices" role="radiogroup" aria-labelledby="theme-label" aria-describedby="theme-hint">
          {THEME_IDS.map((theme) => (
            <button
              key={theme}
              data-testid={`theme-${theme}`}
              className={settings.theme === theme ? 'picker selected' : 'picker'}
              role="radio"
              aria-checked={settings.theme === theme}
              onClick={() => updateSettings({ theme })}
            >
              {THEMES[theme].label}
            </button>
          ))}
        </div>
      </div>
      <div className="setting-group">
        <p id="pace-label">Starting pace</p>
        <p className="hint" id="pace-hint" data-testid="pace-hint">
          How fast words fall from wave 1. Faster starts score more. Applies from your next run.
        </p>
        <div className="picker-row setting-choices" role="radiogroup" aria-labelledby="pace-label" aria-describedby="pace-hint">
          {(['normal', 'fast', 'faster'] as const).map((pace) => (
            <button
              key={pace}
              data-testid={`pace-${pace}`}
              className={settings.startPace === pace ? 'picker selected' : 'picker'}
              role="radio"
              aria-checked={settings.startPace === pace}
              onClick={() => updateSettings({ startPace: pace })}
            >
              {PACE_LABELS[pace]}
            </button>
          ))}
        </div>
      </div>
      {/* Kana phase 1 design §6.1. Unset (never chosen, server not yet asked)
          reads as Always, so Always is what is marked. */}
      <div className="setting-group">
        <p id="romaji-label">Romaji help</p>
        <p className="hint" id="romaji-hint" data-testid="romaji-hint">
          Romaji under a word&rsquo;s reading. Auto shows it until you&rsquo;ve learned its kana in Kana mode.
        </p>
        <div className="picker-row setting-choices" role="radiogroup" aria-labelledby="romaji-label" aria-describedby="romaji-hint">
          {(['auto', 'always', 'off'] as const).map((help) => (
            <button
              key={help}
              data-testid={`romaji-${help}`}
              className={(settings.romajiHelp ?? 'always') === help ? 'picker selected' : 'picker'}
              role="radio"
              aria-checked={(settings.romajiHelp ?? 'always') === help}
              onClick={() => updateSettings({ romajiHelp: help })}
            >
              {ROMAJI_LABELS[help]}
            </button>
          ))}
        </div>
      </div>
      <div className="picker-row">
        <button onClick={onBack}>Back</button>
      </div>
    </div>
  );
}
