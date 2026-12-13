import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { DataLoadError, isListPool, loadPool, poolFitsMode, type PlayablePool, type PoolId } from './data/loader';
import { bestKey as bestKeyFor, fetchBestScore } from './data/bestClient';
import { fetchDaily } from './data/dailyClient';
import { askDatabaseId } from './data/databaseId';
import { drainOutbox } from './data/outbox';
import { fetchOwed } from './data/owedClient';
import { fetchRunPlan, toEnginePlan } from './data/planClient';
import { RunRecorder } from './data/recorder';
import {
  DAILY_CONFIG, DAILY_DATA_MISMATCH, DAILY_NOTICE, DAILY_OFFLINE, dailyCards, dailyLine, dailyPlan, type DailyResult,
} from './daily';
import { REVENGE_CONFIG, START_PACE_WAVE_OFFSET } from './engine/constants';
import { getSettings } from './data/settings';
import type { Card, EnginePlan, GameMode } from './engine/types';
import { listeningBlock, voicedCards } from './listeningMode';
import { KANJI_NO_SERVER_NOTICE, kanjiAvailability } from './kanjiMode';
import { noticeFor } from './planNotice';
import { owedInMode, restoreRevengePool, unlockForRevenge, updateRevengePool, type RevengePoolEntry } from './revengePool';
import { EMPTY_SLOW_CLEAR_LOG, updateSlowestClears, type SlowClearLog } from './slowestClears';
import type { TierProgress } from './shared/api';
import { dailyDateOf, dailySeed } from './shared/daily';
import { tierAdvanceLine } from './tierAdvance';
import { Atmosphere, type AtmosphereScene } from './ui/Atmosphere';
import { ScreenTransition } from './ui/ScreenTransition';
import { GameScreen } from './ui/screens/GameScreen';
import { ImportScreen } from './ui/screens/ImportScreen';
import { SettingsScreen } from './ui/screens/SettingsScreen';
import { SetupScreen } from './ui/screens/SetupScreen';
import { StatsScreen } from './ui/screens/StatsScreen';
import { TitleScreen } from './ui/screens/TitleScreen';
import { useEngine } from './ui/useEngine';
import { refreshKanaSolid } from './romajiHelp';
import {
  PLACEMENT_NOTICE, placementCards, placementConfig, placementLine, placementPlan, placementPool, placementScriptOf,
  placesKana,
} from './placement';
import { KANA_LIST_VERSION, type KanaScript } from './shared/kana';

type Screen = 'title' | 'setup' | 'game' | 'stats' | 'import' | 'settings';

const VALID_MODES: GameMode[] = ['reading', 'recall', 'listening', 'kanji', 'kana'];
const VALID_POOLS: PoolId[] = ['n5', 'n4', 'n3', 'n2', 'mixed', 'hiragana', 'katakana', 'kana-mix'];

/** 'revenge' isn't a plannable pool (it bypasses planning entirely, spec
 *  §5.5); JLPT pools, the kana pools and list pools all are. */
function isPlannablePool(pool: string): pool is PlayablePool {
  return (VALID_POOLS as readonly string[]).includes(pool) || isListPool(pool);
}

/**
 * Replays never introduce anything, so this always replaces whatever notice
 * the original run was showing (item 4: planNotice must never go stale
 * across a replay by silently inheriting the previous run's message).
 */
const REPLAY_NOTICE = 'Replay — review only, no new words this run.';

function runFromUrl(): { mode: GameMode; pool: PlayablePool } | { placement: KanaScript } | null {
  const params = new URLSearchParams(window.location.search);
  const mode = params.get('mode') as GameMode | null;
  const pool = params.get('pool');
  if (mode === null || pool === null || !VALID_MODES.includes(mode)) return null;
  // ?mode=kana&pool=placement:hiragana starts a placement wave (kana phase 3).
  const placement = placementScriptOf(pool);
  if (placement !== null) return mode === 'kana' ? { placement } : null;
  if ((VALID_POOLS as readonly string[]).includes(pool) || isListPool(pool)) {
    return { mode, pool: pool as PlayablePool };
  }
  return null;
}

/**
 * A zero-budget plan preserving the ORIGINAL run's newCardIds AND weighted
 * seenCards, unioned with whatever this run itself introduced. Spawner keys
 * both its pools off the plan (src/engine/Spawner.ts): newCardIds parks
 * genuinely-unmet cards out of reach (the CRITICAL replay bug M4-A fixed),
 * and seenCards is now the ONLY source of the review pool — cards in neither
 * list are locked (tiered-vocab spec §5.3), so a replay must restate the
 * original seen list or nothing could spawn at all.
 *
 * The union with introducedThisRun matters even beyond that: the run-START
 * snapshot (lastPlanRef) predates every ceremony this run actually ran. A
 * first-ever run starts with an empty seenCards, and once it introduces a
 * few cards, replaying with just that stale snapshot would leave the seen
 * pool empty - the starved fallback would then draw uniformly from ALL of
 * newCardIds, including cards this run never reached, dropping them as
 * ceremony-less falls. The planner heals that now - attempts without an
 * introductions row no longer confer seen status (§4.2 as amended
 * 2026-08-09) - so the cost is a squandered replay wave and a delayed
 * ceremony rather than a permanent burn. Still worth preventing at the
 * source.
 *
 * A null original means the original run itself had no plan (server down):
 * every pool card was review-eligible at uniform weight, and the replay
 * keeps exactly that - introducedThisRun is moot there, since nothing was
 * ever locked to begin with.
 *
 * A replay is a new run, so the lapse is decided by what the player had
 * cleared BEFORE it starts: every seen card is owned (starts lit) if the
 * plan already said so OR the run just played ended with it lit or dark
 * (ownedIds, from the engine's gameOver event - plan-owned cards plus
 * everything it killed). Without that, a word killed three minutes ago would
 * fall plain in the replay and dropping it would not be a lapse. This holds
 * for the null-original and introduced-this-run entries too: a card killed
 * in a run with no plan, or introduced and killed in the same run, replays
 * lit. No round-trip: the engine already knows, the server need not.
 */
function replayPlan(
  original: EnginePlan | null,
  pool: readonly Card[],
  introducedThisRun: ReadonlySet<string>,
  ownedIds: ReadonlySet<string>,
): EnginePlan {
  if (original === null) {
    return {
      newCardIds: [],
      seenCards: pool.map((c) => ({ id: c.id, weight: 1, owned: ownedIds.has(c.id) })),
      runBudget: 0,
      perWaveNewCap: 0,
    };
  }
  // Cards introduced DURING the run are genuinely met — the run-start
  // snapshot predates them, and without this union a first-ever run's
  // replay has an empty seen pool and the starved fallback drops the
  // cards it never reached as ceremony-less falls. Weight 1: a fresh plan
  // reweights them properly server-side; here they just need to be
  // ordinarily drawable.
  const alreadySeen = new Set(original.seenCards.map((s) => s.id));
  const introduced = [...introducedThisRun]
    .filter((id) => !alreadySeen.has(id))
    .map((id) => ({ id, weight: 1, owned: ownedIds.has(id) }));
  return {
    newCardIds: original.newCardIds,
    seenCards: [
      ...original.seenCards.map((s) => ({ ...s, owned: (s.owned ?? false) || ownedIds.has(s.id) })),
      ...introduced,
    ],
    runBudget: 0,
    perWaveNewCap: 0,
  };
}

/** What a kanji-mode run needs beyond its cards (see useEngine's RunOptions). */
interface KanjiRun {
  answers: Card[];
  only?: string[];
}

function uniqueCards(cards: readonly Card[]): Card[] {
  return [...new Map(cards.map((c) => [c.id, c])).values()];
}

export default function App() {
  const [screen, setScreen] = useState<Screen>('title');
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  // The list the import screen most recently saved, so Setup can preselect
  // it on return (spec §5.3). A ref, not state: it only ever needs to be
  // read once, at SetupScreen's next mount, and never itself drives a
  // re-render of App.
  const importedListRef = useRef<{ id: number; name: string } | null>(null);
  // The mode the chooser opens on when a run asked for by URL was refused
  // (beginFromPool). Read at SetupScreen's mount, like the ref above.
  const setupModeRef = useRef<GameMode | undefined>(undefined);
  // `kanji` is kanji mode's own: the cards whose readings are accepted (the
  // whole pool the run was started over, which a revenge round's few `cards`
  // are not) and, for a revenge round, the kanji it replays.
  const lastRunRef =
    useRef<{ mode: GameMode; cards: Card[]; listVersion: string; pool: string; kanji: KanjiRun } | null>(null);
  // The plan the CURRENT run was actually started with (fresh fetch only -
  // replays never overwrite this), so a replay can still name the original
  // run's genuinely-unmet cards even though it hands the engine zero budget.
  const lastPlanRef = useRef<EnginePlan | null>(null);
  // The tier snapshot to compare against for tierAdvance: seeded fresh in
  // beginFromPool (same lifecycle as introducedIdsRef below - replays never
  // overwrite it THERE), but then REBASED by the gameOver effect itself
  // after every comparison, replay or not (see that effect). So each
  // results screen reports only what changed since the LAST results screen
  // (or run start, for the first one) - never re-showing a prior screen's
  // already-reported advance. Compared against a fresh re-fetch on gameOver
  // to compute tierAdvance (tiered spec §5.4).
  const lastTiersRef = useRef<readonly TierProgress[] | null>(null);
  // Cards introduced (ceremony completed OR skipped - both count, spec §3.1)
  // during the CURRENT fresh run. Reset only when a fresh run actually
  // begins (beginFromPool) - replays never touch it, so replaying a replay
  // still remembers everything introduced across the whole chain. Folded
  // into replayPlan's seen list so a replay never starves cards this run
  // itself introduced (see replayPlan's doc comment).
  const introducedIdsRef = useRef<Set<string>>(new Set());
  // Every card that was lit or dark when the run just played ended: the
  // gameOver event's ownedIds (the plan's owned cards plus everything the run
  // killed). Same lifecycle as introducedIdsRef: filled by the run's own
  // gameOver, reset only when a fresh run begins (beginFromPool), so a replay
  // of a replay still remembers the whole chain. Folded into replayPlan's seen
  // list so a replay starts with what the last run cleared already lit.
  const ownedIdsRef = useRef<Set<string>>(new Set());
  const recorderRef = useRef<RunRecorder | null>(null);
  // The best score known for each mode, pool and starting pace: what the server said when a
  // fresh run began, raised by every run that ends here. The server's answer
  // alone is not enough: a run's score reaches it a moment after the run
  // ends, and "Play again" asks nothing at all.
  const knownBestRef = useRef(new Map<string, number>());
  // The score this run has to beat, fixed when it starts; null = none to show.
  const [bestBefore, setBestBefore] = useState<number | null>(null);
  // Finished tries of each day's daily challenge, by pool key: what the server
  // said when the challenge was fetched, raised by every try that ends here
  // (the same reasoning as knownBestRef: the server hears of a try a moment
  // after it ends).
  const dailyTriesRef = useRef(new Map<string, number>());
  // Set while the run on screen is a daily challenge: the results screen is a
  // different screen for one (src/daily.ts). Null for every other run.
  const [dailyResult, setDailyResult] = useState<DailyResult | null>(null);
  // The title's Daily entry: a challenge being fetched, and why the last one
  // asked for could not start.
  const [dailyLoading, setDailyLoading] = useState(false);
  const [dailyError, setDailyError] = useState<string | null>(null);
  // True while a challenge is being fetched. A ref beside the state: "Try
  // again" on the results screen has no disabled state to stop a second
  // press, and two fetches would start two runs.
  const dailyBusyRef = useRef(false);
  const [planNotice, setPlanNotice] = useState<string | null>(null);
  // The plain results-screen line for this run, or null (tiered spec §5.4).
  // Reset alongside planNotice so a replay never shows a stale prior run's
  // achievement before its own gameOver has had a chance to recompute it.
  const [tierAdvance, setTierAdvance] = useState<string | null>(null);
  // A placement wave's results line (kana phase 3 design §2.5), or null.
  const [placementResult, setPlacementResult] = useState<string | null>(null);
  // Every word dropped this sitting and not cleared since, newest first, each
  // entry in the mode it was dropped in (src/revengePool.ts). Fed by every
  // run's events below; never reset — a word dropped two runs ago is still
  // owed until some run in the same mode clears it. A page reload empties it,
  // and the next fresh run refills its mode's entries from what the server
  // still holds as owed in that mode (beginFromPool).
  const [revengePool, setRevengePool] = useState<readonly RevengePoolEntry[]>([]);
  // The mode of the run on screen (lastRunRef's mode, as state so a render
  // can read it): the results screen is handed this mode's entries only.
  const [runMode, setRunMode] = useState<GameMode>('reading');
  // Its pool likewise: the atmosphere picks the field's backdrop by it.
  const [runPool, setRunPool] = useState<string | null>(null);
  // Kana placed by the placement wave on screen (kana phase 3 design §2.5),
  // counted as the server will count them.
  const placedCountRef = useRef(0);
  // This run's slowest clear per card, by the time spent on the word
  // (src/slowestClears.ts), for the results screen. Unlike the pool above it
  // is one run's own: emptied in beginRun.
  const [slowClearLog, setSlowClearLog] = useState<SlowClearLog>(EMPTY_SLOW_CLEAR_LOG);
  // Every card this page has seen cleared, per mode. The server's owed list
  // can be a moment behind (a run's kills reach it at the wave's end, or wait
  // in the outbox), and a word cleared here must not be restored as still
  // owed in the mode it was cleared in. A kill in the other mode says nothing.
  const clearedIdsRef = useRef<Record<GameMode, Set<string>>>({
    reading: new Set(), recall: new Set(), listening: new Set(), kanji: new Set(), kana: new Set(),
  });
  const {
    snapshot, hostRef, start, resume, unpause, endRun, introCards, lastWon, perfectWave, heartBackWave, lastGain,
  } = useEngine();

  // The sole place planNotice is set, for fresh starts and both replay paths
  // alike - so it's always recomputed for what's actually happening now and
  // can never keep showing a previous run's stale notice (item 4).
  const beginRun = useCallback(
    (
      mode: GameMode,
      cards: Card[],
      listVersion: string,
      pool: string,
      plan: EnginePlan | null,
      notice: string | null,
      // The pace a fresh run already asked the server's best for
      // (beginFromPool); a replay leaves it out and reads the setting here.
      pace?: number,
      // Kanji mode only, and only when it differs from "answers are `cards`".
      kanji: KanjiRun = { answers: cards },
    ) => {
      lastRunRef.current = { mode, cards, listVersion, pool, kanji };
      setRunMode(mode);
      setRunPool(pool);
      setPlanNotice(notice);
      setTierAdvance(null);
      setPlacementResult(null);
      // A daily challenge is the same run for the whole day (src/daily.ts):
      // its seed comes from its date, and its pace is always the normal one.
      const dailyDate = dailyDateOf(pool);
      // The starting pace is read once per run - revenge rounds included
      // (same player, same hands). Left out entirely at the normal pace.
      const paceWaveOffset = dailyDate !== null ? 0 : pace ?? START_PACE_WAVE_OFFSET[getSettings().startPace];
      const dailyTry = dailyDate === null ? null : { tryNumber: (dailyTriesRef.current.get(pool) ?? 0) + 1 };
      setDailyResult(dailyTry);
      // A revenge round is its own short game and has no best; nor has a
      // placement wave, which is a test (kana phase 3 design §2.5).
      const placementScript = placementScriptOf(pool);
      placedCountRef.current = 0;
      const bestKey = pool === 'revenge' || placementScript !== null ? null : bestKeyFor(mode, pool, paceWaveOffset);
      setBestBefore(bestKey === null ? null : knownBestRef.current.get(bestKey) ?? null);
      setSlowClearLog(EMPTY_SLOW_CLEAR_LOG);
      const baseConfig = dailyDate !== null ? DAILY_CONFIG
        : pool === 'revenge' ? REVENGE_CONFIG
          : placementScript !== null ? placementConfig(cards.length)
            : undefined;
      const recorder = new RunRecorder({
        runId: crypto.randomUUID(), mode, pool, cards, listVersion, paceWaveOffset,
      });
      recorderRef.current = recorder;
      start({
        mode,
        cards,
        plan: plan ?? undefined,
        seed: dailyDate === null ? undefined : dailySeed(dailyDate),
        ...(mode === 'kanji' ? { answerCards: kanji.answers, kanjiOnly: kanji.only } : {}),
        // Revenge and its replays are capped; other runs stay endless (revenge cap, plan 2026-10-31).
        config: paceWaveOffset === 0 ? baseConfig : { ...baseConfig, paceWaveOffset },
        onEvent: (event, view) => {
          if (event.type === 'gameOver') {
            ownedIdsRef.current = new Set(event.ownedIds);
            // A daily that reached its end is a try, cleared or not.
            if (dailyTry !== null) dailyTriesRef.current.set(pool, dailyTry.tryNumber);
            if (bestKey !== null) {
              const known = knownBestRef.current.get(bestKey);
              if (known === undefined || event.score > known) knownBestRef.current.set(bestKey, event.score);
            }
          }
          if (event.type === 'wordKilled') clearedIdsRef.current[mode].add(event.word.card.id);
          if (placementScript !== null) {
            // A kana that lands in placement was never taught: it is not owed.
            if (placesKana(event)) placedCountRef.current += 1;
          } else {
            setRevengePool((current) => updateRevengePool(current, event, mode));
          }
          const eventAtMs = view.snapshot.timeMs; // the engine clock, read now and not when React runs the updater
          setSlowClearLog((current) => updateSlowestClears(current, event, eventAtMs));
          recorder.onEvent(event, view);
        },
      });
      setScreen('game');
    },
    [start],
  );

  const beginFromPool = useCallback(async (mode: GameMode, pool: PlayablePool) => {
    // A listening run nobody could hear is not started. The chooser already
    // says so and holds its Begin button; this is for a run asked for by URL,
    // which is sent to the chooser, on that mode, to read why.
    if (mode === 'listening' && listeningBlock(getSettings()) !== null) {
      setupModeRef.current = mode;
      setScreen('setup');
      return;
    }
    // Kana mode plays only the kana pools, and they only kana mode (kana phase 1
    // design §2.3). The chooser never offers another pair; one named by URL is
    // sent to the chooser on its mode, which picks a pool that fits.
    if (!poolFitsMode(pool, mode)) {
      setupModeRef.current = mode;
      setScreen('setup');
      return;
    }
    setupModeRef.current = undefined; // a run that starts leaves the chooser on its usual mode
    setLoading(true);
    setLoadError(null);
    // A genuinely fresh run: nothing has been introduced yet, and anything
    // recorded by a PRIOR run/replay chain must not leak into this one.
    introducedIdsRef.current = new Set();
    ownedIdsRef.current = new Set();
    // Read once, before anything is awaited: the best asked for below and the
    // run beginRun starts must be the same pace even if the setting changes
    // while the pool loads.
    const pace = START_PACE_WAVE_OFFSET[getSettings().startPace];
    try {
      const [{ cards: loaded, listVersion }, fetched, best, owed] = await Promise.all(
        [loadPool(pool), fetchRunPlan(pool, mode), fetchBestScore(pool, mode, pace), fetchOwed(mode)],
      );
      // Listening plays only the words that have a clip to say. The plan may
      // still name the others; a card that is not in the engine's pool is
      // never drawn (Spawner), so they simply do not fall.
      const cards = mode === 'listening' ? voicedCards(loaded) : loaded;
      if (loaded.length > 0 && cards.length === 0) {
        setLoadError('None of this list\'s words has a voice yet — Listening mode unavailable.');
        return;
      }
      const bestKey = bestKeyFor(mode, pool, pace);
      const known = knownBestRef.current.get(bestKey);
      if (best !== null && (known === undefined || best > known)) knownBestRef.current.set(bestKey, best);
      // A zero-card pool would loop wave-cleared forever in the engine, same
      // failure mode as the all-kana reading case just below it — reachable
      // via a custom list whose only members are jlpt ids the loader
      // couldn't resolve (custom-list-import spec §5.4, final-review fix 2).
      // Checked before the reading-only guard below because it can happen in
      // EITHER mode, not just reading.
      if (cards.length === 0) {
        setLoadError('This list has no playable words.');
        return;
      }
      if (mode === 'reading' && cards.every((c) => c.kanji === null)) {
        // An empty reading pool would loop wave-cleared forever in the
        // engine — reachable only via all-kana custom lists, so block it
        // here with a plain message (custom-list-import spec §5.4).
        setLoadError('This list has no kanji words — Reading mode unavailable.');
        return;
      }
      const plan = fetched === null ? null : toEnginePlan(fetched);
      if (mode === 'kanji') {
        // Too few kanji would be the same handful every wave, and none at all
        // would loop wave-cleared forever. The chooser already says so and
        // holds Begin; this is the same rule for a run started from the URL,
        // which is sent to the chooser to read why.
        const availability = kanjiAvailability(cards, plan);
        if (!availability.available) {
          setLoadError(availability.line);
          setScreen('setup');
          return;
        }
      }
      lastPlanRef.current = plan;
      lastTiersRef.current = fetched?.tiers ?? null;
      // Kanji mode introduces nothing, so the plan's news about new words is
      // not its news; all it has to say is when the met words are not known.
      const notice = mode === 'kanji' ? (fetched === null ? KANJI_NO_SERVER_NOTICE : null) : noticeFor(fetched);
      // What the server still holds as owed in this mode joins the pool, so a
      // reload does not forgive a dropped word. No answer, nothing changes.
      // A word the plan parks as new is left out: a revenge round keeps it
      // parked for its ceremony (unlockForRevenge), so it could never fall.
      if (owed !== null) {
        const skip = new Set([...clearedIdsRef.current[mode], ...(plan?.newCardIds ?? [])]);
        setRevengePool((current) => restoreRevengePool(current, owed, cards, skip, mode));
      }
      beginRun(mode, cards, listVersion, pool, plan, notice, pace);
    } catch (error: unknown) {
      // The suffix belongs here, not in the renderer: it's asset-serving
      // guidance specific to a DataLoadError, and SetupScreen's load-error
      // paragraph must otherwise render exactly what it's given (the
      // reading-mode guard above hands it a complete, self-contained
      // message that this hint would only muddy — custom-list-import spec
      // §5.4).
      setLoadError(
        error instanceof DataLoadError
          ? `${error.message} — is the app serving /data/? Try again.`
          : 'unexpected load failure',
      );
    } finally {
      setLoading(false);
    }
  }, [beginRun]);

  // The daily challenge: today's fixed run, from the server (which words are
  // today's is its to say). Asked for afresh on every start, "Try again"
  // included, so a try begun after midnight is the new day's and the best and
  // the try count are the server's latest.
  const beginDaily = useCallback(async () => {
    if (dailyBusyRef.current) return;
    dailyBusyRef.current = true;
    setDailyLoading(true);
    setDailyError(null);
    // Why the challenge could not start: said on the title, where the entry is.
    const refuse = (message: string): void => {
      setDailyError(message);
      setScreen('title');
    };
    try {
      const daily = await fetchDaily();
      if (daily === null) {
        // "Try again" with the server gone: the page still holds the run it
        // just played, and replaying that is the same challenge (the recorder
        // queues it like any run). With nothing held there is nothing to play.
        const last = lastRunRef.current;
        if (last !== null && dailyDateOf(last.pool) !== null && lastPlanRef.current !== null) {
          beginRun(last.mode, last.cards, last.listVersion, last.pool, lastPlanRef.current, DAILY_NOTICE);
        } else {
          refuse(DAILY_OFFLINE);
        }
        return;
      }
      if (!daily.available) {
        refuse(dailyLine(daily));
        return;
      }
      // Every level file: the day's words are whatever the player has met.
      const { cards: loaded, listVersion } = await loadPool('mixed');
      const cards = dailyCards(daily, loaded);
      if (cards === null) {
        refuse(DAILY_DATA_MISMATCH);
        return;
      }
      const bestKey = bestKeyFor(daily.mode, daily.pool, 0);
      const known = knownBestRef.current.get(bestKey);
      if (daily.best !== null && (known === undefined || daily.best > known)) knownBestRef.current.set(bestKey, daily.best);
      dailyTriesRef.current.set(daily.pool, Math.max(daily.tries, dailyTriesRef.current.get(daily.pool) ?? 0));
      // A fresh run, as in beginFromPool: nothing of an earlier chain leaks in.
      introducedIdsRef.current = new Set();
      ownedIdsRef.current = new Set();
      const plan = dailyPlan(daily);
      lastPlanRef.current = plan;
      lastTiersRef.current = null;
      beginRun(daily.mode, cards, listVersion, daily.pool, plan, DAILY_NOTICE);
    } catch (error: unknown) {
      refuse(error instanceof DataLoadError ? `${error.message}. Is the app serving /data/? Try again.` : 'unexpected load failure');
    } finally {
      dailyBusyRef.current = false;
      setDailyLoading(false);
    }
  }, [beginRun]);

  // The placement wave (kana phase 3 design §2): every kana of the script,
  // each once, no hearts, nothing taught. Built here, like a daily: no plan
  // to fetch, no words to load. A fresh run, as in beginFromPool.
  const beginPlacement = useCallback((script: KanaScript) => {
    setupModeRef.current = undefined;
    setLoadError(null);
    introducedIdsRef.current = new Set();
    ownedIdsRef.current = new Set();
    const cards = placementCards(script);
    const plan = placementPlan(cards);
    lastPlanRef.current = plan;
    lastTiersRef.current = null;
    beginRun('kana', cards, KANA_LIST_VERSION, placementPool(script), plan, PLACEMENT_NOTICE);
  }, [beginRun]);

  // The reason a daily could not start is about that one press: it is gone
  // once the player has moved on from the title.
  useEffect(() => {
    if (screen !== 'title') setDailyError(null);
  }, [screen]);

  // Once a run ends, compare the tier snapshot it started with (lastTiersRef)
  // against a fresh re-fetch to see whether THIS run pushed a level's active
  // tier forward (tiered spec §5.4 — plain results-screen line only; the
  // celebration itself is sub-project C's scope). An effect, not something
  // computed inline at gameOver time, because the "after" side needs a fresh
  // network round-trip that doesn't exist until the run has actually ended.
  // A run may have made kana solid or taken them out: romaji help on Auto
  // reads the fresh list (kana phase 1 design §6.3). Any run, revenge too.
  useEffect(() => {
    if (snapshot.status === 'gameOver') void refreshKanaSolid();
  }, [snapshot.status]);
  // A placement wave's results say what it placed and where the rows now
  // stand (kana phase 3 design §2.5), asked of the server once the run's
  // attempts have been sent, so the answer includes them.
  useEffect(() => {
    if (snapshot.status !== 'gameOver') return;
    const run = lastRunRef.current;
    const script = run === null ? null : placementScriptOf(run.pool);
    if (run === null || script === null) return;
    const placed = placedCountRef.current;
    let cancelled = false;
    void (recorderRef.current?.settled() ?? Promise.resolve())
      .then(() => fetchRunPlan(script, 'kana'))
      .then((fetched) => {
        if (!cancelled) setPlacementResult(placementLine(script, placed, run.cards.length, fetched?.tiers ?? null));
      });
    return () => {
      cancelled = true;
    };
  }, [snapshot.status]);
  useEffect(() => {
    if (snapshot.status !== 'gameOver') return;
    const run = lastRunRef.current;
    if (run === null || !isPlannablePool(run.pool)) return; // 'revenge' and placement skip the round-trip entirely
    let cancelled = false;
    void fetchRunPlan(run.pool, run.mode).then((fetched) => {
      if (cancelled) return;
      setTierAdvance(tierAdvanceLine(lastTiersRef.current, fetched?.tiers ?? null));
      // Rebase to what was JUST observed, not just seeded at run start: an
      // immediate replay that advances nothing further must compare against
      // what its own results screen already reported, not repeat the prior
      // screen's news. Keep the old baseline on a failed re-fetch (null)
      // rather than erasing it - a transient server blip shouldn't make the
      // NEXT results screen think everything since run-start just happened.
      lastTiersRef.current = fetched?.tiers ?? lastTiersRef.current;
    });
    return () => {
      cancelled = true;
    };
  }, [snapshot.status]);

  // Dev/e2e determinism: ?mode=&pool= auto-starts a run, skipping title/setup.
  const autoRun = useRef(runFromUrl());
  useEffect(() => {
    if (autoRun.current !== null) {
      const run = autoRun.current;
      autoRun.current = null;
      if ('placement' in run) beginPlacement(run.placement);
      else void beginFromPool(run.mode, run.pool);
    }
  }, [beginFromPool, beginPlacement]);

  // Replays any offline-queued run/event/finalize payloads from a prior
  // session, once at boot. Never blocks: fire-and-forget. The queue is shared
  // by every server on this origin, so the page first asks which database is
  // answering and replays only that database's entries; entries queued for
  // another database are held, untouched, until it answers. Transient
  // failures stay queued; entries the server permanently rejects are dropped,
  // and drainOutbox warns about each of those itself. If the server does not
  // answer, nothing is sent and the whole queue waits for the next load.
  useEffect(() => {
    askDatabaseId()
      .then(drainOutbox)
      .then(({ remaining, held }) => {
        if (remaining > 0) console.warn(`kotoba outbox: ${remaining} entries still pending`);
        if (held > 0) console.info(`kotoba outbox: ${held} entries held for another database`);
      })
      .catch((error: unknown) => console.warn('kotoba outbox drain failed', error));
  }, []);

  const scene: AtmosphereScene =
    screen === 'title' ? 'title' : screen === 'setup' ? 'chooser' : screen === 'game' ? 'game' : 'calm';

  let content: ReactElement;
  if (screen === 'game') {
    content = (
      <GameScreen
        snapshot={snapshot}
        hostRef={hostRef}
        introCards={introCards}
        lastWon={lastWon}
        perfectWave={perfectWave}
        heartBackWave={heartBackWave}
        lastGain={lastGain}
        bestBefore={bestBefore}
        slowestClears={slowClearLog.clears}
        planNotice={planNotice}
        tierAdvance={tierAdvance}
        placementLine={placementResult}
        revengePool={owedInMode(revengePool, runMode)}
        daily={dailyResult}
        metIds={new Set([...(lastPlanRef.current?.seenCards.map((s) => s.id) ?? []), ...introducedIdsRef.current])}
        onIntroduced={(cardId) => {
          introducedIdsRef.current.add(cardId);
          recorderRef.current?.recordIntroduction(cardId);
        }}
        onIntroComplete={resume}
        onUnpause={unpause}
        onEndRun={endRun}
        // Kanji mode lists kanji, and two owed kanji can share a word: `missed`
        // is the listed cards once each (a default, to leave the call as it was).
        onRevenge={(listed, missed = uniqueCards(listed)) => lastRunRef.current
          && beginRun(
            lastRunRef.current.mode,
            missed,
            lastRunRef.current.listVersion,
            'revenge',
            // Not a no-op: a missed card is attempted but not necessarily
            // seen - a starved-fallback fall is missed without ever being
            // introduced, and the planner keeps such cards new (§4.2 as
            // amended 2026-08-09). replayPlan parks them in newCardIds out
            // of revenge's reach, preserving their ceremony for a later
            // planned run; both replay paths stay identical (see
            // replayPlan's doc comment for the failure this guards against).
            // `missed` is what the results screen listed: the words owed in
            // the last run's mode, which is the mode this round is played in.
            // The pool spans runs, so it can name cards the last run's plan
            // never listed; unlockForRevenge makes those drawable (and keeps
            // the parked ones parked — see src/revengePool.ts).
            unlockForRevenge(
              replayPlan(lastPlanRef.current, missed, introducedIdsRef.current, ownedIdsRef.current),
              missed,
              ownedIdsRef.current,
            ),
            REPLAY_NOTICE,
            undefined,
            // A kanji revenge round drops the owed kanji again, each out of
            // the word it was dropped from, and takes any word of the pool
            // just played for it (and the words themselves: the pool spans
            // runs, so one may come from an earlier run's pool).
            lastRunRef.current.mode === 'kanji'
              ? {
                  answers: uniqueCards([...lastRunRef.current.kanji.answers, ...missed]),
                  only: owedInMode(revengePool, 'kanji').flatMap((e) => (e.kanji === undefined ? [] : [e.kanji])),
                }
              : undefined,
          )}
        onPlayAgain={() => lastRunRef.current
          && (dailyDateOf(lastRunRef.current.pool) !== null ? void beginDaily() : beginRun(
            lastRunRef.current.mode,
            lastRunRef.current.cards,
            lastRunRef.current.listVersion,
            lastRunRef.current.pool,
            // lastRunRef.current.cards is the ENTIRE loaded pool (hundreds
            // of cards), most never attempted server-side. See replayPlan's
            // doc comment: this is the fix for the CRITICAL "Play again"
            // bug, where a null plan let un-introduced cards spawn and burn
            // their acquisition moment forever.
            replayPlan(
              lastPlanRef.current,
              lastRunRef.current.cards,
              introducedIdsRef.current,
              ownedIdsRef.current,
            ),
            REPLAY_NOTICE,
            undefined,
            lastRunRef.current.kanji,
          ))}
        onTitle={() => setScreen('title')}
      />
    );
  } else if (screen === 'import') {
    content = (
      <ImportScreen
        onSaved={(list) => {
          importedListRef.current = list;
          setScreen('setup');
        }}
        onBack={() => setScreen('setup')}
      />
    );
  } else if (screen === 'setup') {
    content = (
      <SetupScreen
        loading={loading}
        error={loadError}
        onBegin={(mode, pool) => void beginFromPool(mode, pool)}
        onPlacement={(script) => beginPlacement(script)}
        onBack={() => setScreen('title')}
        onImport={() => setScreen('import')}
        initialListSelection={importedListRef.current}
        initialMode={setupModeRef.current}
      />
    );
  } else if (screen === 'stats') {
    content = <StatsScreen onBack={() => setScreen('title')} />;
  } else if (screen === 'settings') {
    content = <SettingsScreen onBack={() => setScreen('title')} />;
  } else {
    content = (
      <TitleScreen
        onStart={() => setScreen('setup')}
        onStats={() => setScreen('stats')}
        onSettings={() => setScreen('settings')}
        onDaily={() => void beginDaily()}
        dailyLoading={dailyLoading}
        dailyError={dailyError}
        onKanaStart={() => void beginFromPool('kana', 'hiragana')}
        onKanaPlacement={() => beginPlacement('hiragana')}
      />
    );
  }

  return (
    <>
      <Atmosphere scene={scene} pool={runPool} />
      <div className="app-screen">
        <ScreenTransition screenKey={screen}>{content}</ScreenTransition>
      </div>
    </>
  );
}
