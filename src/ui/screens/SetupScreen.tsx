import { useEffect, useState } from 'react';
import type { KanaScript } from '../../shared/kana';
import {
  isKanaPool, isListPool, KANA_MIX_POOL, loadPool, POOL_LABELS, poolFitsMode, type PlayablePool, type PoolId,
} from '../../data/loader';
import { kanaReviewAvailability, needsKanaReviewCheck, type KanaReviewAvailability } from '../../kanaReview';
import { useKanaSolid } from '../../romajiHelp';
import { fetchLists } from '../../data/listsClient';
import { fetchRunPlan } from '../../data/planClient';
import { updateSettings } from '../../data/settings';
import { visualParams } from '../../design/visualParams';
import type { GameMode } from '../../engine/types';
import { listVoiceLine } from '../../listVoiceLine';
import { listeningBlock } from '../../listeningMode';
import { kanjiAvailability, type KanjiAvailability } from '../../kanjiMode';
import {
  capitaliseTierUnit, compareTierLevels, tierPoolLabel, tierUnit, type ListSummary, type TierProgress,
} from '../../shared/api';
import { useSettings } from '../useSettings';
import { TitleGhosts } from './TitleGhosts';
import { titleFloorUrl } from './titleFloor';

interface SetupScreenProps {
  loading: boolean;
  error: string | null;
  onBegin: (mode: GameMode, pool: PlayablePool) => void;
  onBack: () => void;
  onImport: () => void;
  /** A list just saved by the import screen: preselect it (spec §5.3). */
  initialListSelection: { id: number; name: string } | null;
  /** The mode to open on; reading when left out. */
  initialMode?: GameMode;
  /** Starts the selected kana pool's placement wave (kana phase 3 design §3). */
  onPlacement?: (script: KanaScript) => void;
}

const MODES: { id: GameMode; label: string; blurb: string }[] = [
  { id: 'reading', label: 'Reading', blurb: 'Kanji falls — type its reading' },
  { id: 'recall', label: 'Recall', blurb: 'English falls — type the Japanese' },
  { id: 'listening', label: 'Listening', blurb: 'A word is said — type what you hear' },
  { id: 'kanji', label: 'Kanji', blurb: 'One kanji falls — type a word that uses it' },
  { id: 'kana', label: 'Kana', blurb: 'A kana falls — type how it sounds' },
];
const POOLS: PoolId[] = ['n5', 'n4', 'n3', 'n2', 'mixed'];
/** Kana mode's pools, Hiragana first: both open from the start (kana phase 2
 *  design §2). Both scripts comes last, held until both base sets are solid
 *  (phase 5 §3.2). */
const KANA_POOLS: PoolId[] = ['hiragana', 'katakana', KANA_MIX_POOL];
/** Listening's pools: the words, then each script's kana by ear (kana phase 5
 *  design §2.1). */
const LISTENING_POOLS: PoolId[] = [...POOLS, 'hiragana', 'katakana'];

export function SetupScreen(
  { loading, error, onBegin, onBack, onImport, initialListSelection, initialMode = 'reading', onPlacement }: SetupScreenProps,
) {
  // The chooser carries the title's motion gate (second-pass spec §5.2, §6):
  // both numbers come from visualParams, never from effects === 'off'.
  const settings = useSettings();
  const { effects } = settings;
  const { flicker, bleed } = visualParams(effects);
  const [mode, setModeState] = useState<GameMode>(initialMode);
  const [pool, setPool] = useState<PlayablePool>(
    initialListSelection ? `list:${initialListSelection.id}` : initialMode === 'kana' ? 'hiragana' : 'n5',
  );
  // Each mode plays only the pools that fit it (poolFitsMode), so a change of
  // mode to one the pool does not fit changes the pool too.
  const setMode = (next: GameMode) => {
    setModeState(next);
    if (!poolFitsMode(pool, next)) setPool(next === 'kana' ? 'hiragana' : 'n5');
  };
  const pools = mode === 'kana' ? KANA_POOLS : mode === 'listening' ? LISTENING_POOLS : POOLS;
  const kanaMode = mode === 'kana';

  // Listening is played by ear: with the sound or the voice off it cannot
  // be, so the chooser says why and holds Begin until it can (listeningMode).
  const blocked = mode === 'listening' ? listeningBlock(settings) : null;

  // Display-only tier progress for the highlighted pool AND mode (spec
  // §5.4; final-review Fix 1: reading excludes kana-only cards from the
  // gate, so the preview must track mode too, not just pool). Begin
  // re-fetches the authoritative plan; server-down simply shows nothing.
  const [tiers, setTiers] = useState<readonly TierProgress[] | null>(null);
  // Kanji mode only: whether this pool can be played in it yet, and the
  // sentence that says so (src/kanjiMode.ts). 'checking' until the pool's
  // words and the plan have both answered; null when the mode is another, or
  // the words could not be loaded (Begin then reports that itself).
  const [kanji, setKanji] = useState<KanjiAvailability | 'checking' | null>(null);
  // A review of met kana (kana phase 5 design §2.2, §3.2): whether it can be
  // played yet, and the line that says so. 'checking' until the plan answers.
  const solidKana = useKanaSolid();
  const [reviewPlan, setReviewPlan] = useState<Awaited<ReturnType<typeof fetchRunPlan>> | 'checking'>('checking');
  useEffect(() => {
    let cancelled = false;
    setTiers(null);
    setKanji(mode === 'kanji' ? 'checking' : null);
    setReviewPlan('checking');
    const plan = fetchRunPlan(pool, mode);
    void plan.then((fetched) => {
      if (cancelled) return;
      setTiers(fetched?.tiers ?? null);
      setReviewPlan(fetched);
    });
    if (mode === 'kanji') {
      void Promise.all([loadPool(pool), plan]).then(
        ([{ cards }, fetched]) => {
          if (!cancelled) setKanji(kanjiAvailability(cards, fetched));
        },
        () => {
          if (!cancelled) setKanji(null);
        },
      );
    }
    return () => {
      cancelled = true;
    };
  }, [pool, mode]);

  // The player's lists, or null while unknown/unavailable. Server down →
  // row absent, same posture as tier progress (spec §5.3).
  const [listRow, setListRow] = useState<readonly ListSummary[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    void fetchLists().then((lists) => {
      if (!cancelled) setListRow(lists);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // A selected list that no longer exists (deleted elsewhere) falls back to N5.
  useEffect(() => {
    if (listRow === null || !isListPool(pool)) return;
    const id = Number(pool.slice('list:'.length));
    if (!listRow.some((l) => l.id === id)) setPool('n5');
  }, [listRow, pool]);

  const selectedList = isListPool(pool) ? listRow?.find((l) => `list:${l.id}` === pool) : undefined;
  const review: KanaReviewAvailability | 'checking' | null = !needsKanaReviewCheck(pool, mode)
    ? null
    : reviewPlan === 'checking' && pool !== KANA_MIX_POOL
      ? 'checking'
      : kanaReviewAvailability(pool, mode, reviewPlan === 'checking' ? null : reviewPlan, solidKana);

  return (
    <div className="title-screen setup-screen" data-testid="setup" data-motion={bleed} data-flicker={flicker}>
      <div className="hud-stripe" />
      <TitleGhosts dim />
      <div className="title-stage">
        <h2 className="setup-heading">Choose your run</h2>
      <div className="picker-row">
        {MODES.map((m) => (
          <button
            key={m.id}
            className={mode === m.id ? 'picker selected' : 'picker'}
            data-testid={`mode-${m.id}`}
            onClick={() => setMode(m.id)}
          >
            <strong>{m.label}</strong>
            <span className="hint">{m.blurb}</span>
          </button>
        ))}
      </div>
      <div className="picker-row">
        {pools.map((p) => (
          <button
            key={p}
            className={pool === p ? 'picker selected' : 'picker'}
            data-testid={`pool-${p}`}
            onClick={() => setPool(p)}
          >
            {POOL_LABELS[p]}
          </button>
        ))}
      </div>
      {/* Placement, for a player who reads the script already: any time, as
          often as they like (kana phase 3 design §3). */}
      {kanaMode && isKanaPool(pool) && onPlacement !== undefined && (
        <div className="picker-row">
          <button className="picker" data-testid="placement-button" disabled={loading} onClick={() => onPlacement(pool)}>
            Already read {POOL_LABELS[pool]}? Prove it in one wave
          </button>
        </div>
      )}
      {!kanaMode && listRow !== null && (
        <div className="picker-row" data-testid="list-row">
          {listRow.map((l) => (
            <button
              key={l.id}
              className={pool === `list:${l.id}` ? 'picker selected' : 'picker'}
              data-testid={`pool-list-${l.id}`}
              onClick={() => setPool(`list:${l.id}`)}
            >
              {l.name} <span className="hint">({l.cardCount})</span>
            </button>
          ))}
          <button data-testid="import-button" onClick={onImport}>Import…</button>
        </div>
      )}
      {!kanaMode && listRow === null && (
        <div className="picker-row">
          <button data-testid="import-button" onClick={onImport}>Import…</button>
        </div>
      )}
      {/* Whether the chosen list is said, and only for the chosen list:
          a player who is not about to play it is not told. */}
      {selectedList !== undefined && listVoiceLine(selectedList.cardCount, selectedList.silent) !== null && (
        <p className="hint" data-testid="list-voice">
          {listVoiceLine(selectedList.cardCount, selectedList.silent)}
        </p>
      )}
      {tiers !== null && tiers.length > 0 && (
        <div className="tier-progress" data-testid="tier-progress">
          {/* Sorted by level descending (N5 first) so the line order never
              depends on the server's array order — same defensive posture
              noticeFor takes (final-review Fix 3). */}
          {[...tiers].sort((a, b) => compareTierLevels(a.level, b.level)).map((t) => (
            <p key={t.level} className="hint">
              {t.index === null
                ? `${tierPoolLabel(t.level)} · All ${t.totalTiers} ${tierUnit(t.level)}s cleared`
                : `${tierPoolLabel(t.level)} · ${capitaliseTierUnit(tierUnit(t.level))} ${t.index} of ${t.totalTiers} — `
                  + `${t.solid}/${t.size - t.unreachable} solid`
                  + (t.unreachable > 0 ? ` · ${t.unreachable} kana-only` : '')}
            </p>
          ))}
        </div>
      )}
      {blocked !== null && (
        <p className="hint" data-testid="listening-unavailable">
          {blocked.reason}{' '}
          <button data-testid="listening-enable" onClick={() => updateSettings(blocked.fix)}>Turn it on</button>
        </p>
      )}
      {review !== null && (
        <p className="hint" data-testid="kana-review-availability">
          {review === 'checking' ? 'Checking which kana you have met…' : review.line}
        </p>
      )}
      {/* State, shown at every effects level: what kanji mode will draw
          from, or why it cannot be played here yet. */}
      {kanji !== null && (
        <p className="hint" data-testid="kanji-availability">
          {kanji === 'checking' ? 'Checking which words you have met…' : kanji.line}
        </p>
      )}
      {error !== null && (
        <p className="load-error" data-testid="load-error">{error}</p>
      )}
      </div>
      <div className="title-floor" style={{ backgroundImage: `url("${titleFloorUrl()}")` }} aria-hidden="true" />
      <div className="machine-band title-band">
        <button className="primary" data-testid="begin-button" disabled={
          loading || blocked !== null || kanji === 'checking' || kanji?.available === false
          || review === 'checking' || (review !== null && !review.available)
        } onClick={() => onBegin(mode, pool)}>
          {loading ? 'Loading words…' : 'Begin'}
        </button>
        <button onClick={onBack}>Back</button>
      </div>
    </div>
  );
}
