import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { GameEngine } from '../engine/GameEngine';
import type {
  AirborneWord, Card, EngineConfig, EnginePlan, EngineSnapshot, GameEvent, GameMode,
} from '../engine/types';
import { PixiStage } from '../render/PixiStage';
import { attachSfx } from '../audio/attachSfx';
import { attachSpeech } from '../audio/attachSpeech';
import { createListeningVoice } from '../audio/listeningVoice';
import { sfx } from '../audio/sfx';
import { speech } from '../audio/speech';
import { createHeaderDuck } from './hud/headerDuck';
import { createPerfectWaveTracker } from './perfectWave';

const playSfx = attachSfx(sfx);
const saySpeech = attachSpeech(speech);

const IDLE_SNAPSHOT: EngineSnapshot = {
  status: 'idle', mode: 'reading', score: 0, lives: 0, wave: 0, combo: 0, maxCombo: 0,
  kills: 0, wrongSubmits: 0,
  bufferKana: '', bufferRomaji: '', lockedIds: [], missed: [], timeMs: 0,
  maxWaves: 0, cleared: false,
};

export interface GameKeyEvent {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  isComposing: boolean;
}

/** True when the game should consume this keydown (never modifier chords or IME composition). */
export function isGameKey(e: GameKeyEvent): boolean {
  if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return false;
  return e.key === 'Enter' || e.key === 'Escape' || e.key === 'Backspace' || /^[a-zA-Z-]$/.test(e.key);
}

/** Listening mode's replay key: says the lowest word again. Space, because
 *  romaji never needs it and it is the easiest key to find without looking.
 *  It is not a game key (the engine never sees it); Tab would move the
 *  browser's focus, and Enter, Backspace and Escape are taken. */
export const REPLAY_KEY = ' ';

/** True when this keydown asks for the lowest word again. A held key does
 *  not repeat it. */
export function isReplayKey(e: GameKeyEvent & { repeat?: boolean }): boolean {
  return e.key === REPLAY_KEY && !e.repeat && !e.isComposing && !e.ctrlKey && !e.metaKey && !e.altKey;
}

/** How long after a wave resumes an Escape with nothing typed is swallowed
 *  instead of pausing. Escape skips a word in the acquisition ceremony, and a
 *  player hammering it presses once more than there are words; that stray
 *  press lands just after the pause ends (at effects off the wave resumes in
 *  the same frame as the last skip; otherwise the player keeps pressing
 *  through the wave-start beat until they see play begin). 400ms covers one
 *  more press of a fast repeat (100-250ms apart) plus the reaction time to
 *  stop, and is still short enough that nothing has fallen far: a player who
 *  does mean to pause this early only has to press again. */
export const RESUME_ESCAPE_GRACE_MS = 400;

function seedFromUrl(): number | null {
  const raw = new URLSearchParams(window.location.search).get('seed');
  const parsed = raw === null ? NaN : Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

export interface RunOptions {
  mode: GameMode;
  cards: Card[];
  seed?: number;
  introduceWords?: boolean; // default true: pause each wave behind the intro overlay
  config?: Partial<EngineConfig>;
  plan?: EnginePlan;
  /** Kanji mode: see EngineOptions. */
  answerCards?: Card[];
  kanjiOnly?: readonly string[];
  onEvent?: (event: GameEvent, view: { words: readonly AirborneWord[]; snapshot: EngineSnapshot }) => void;
}

export function useEngine() {
  // The .pixi-host element, as state so the run effect below follows it: the
  // hook lives in App, which never unmounts, so the host leaving the DOM
  // (GameScreen unmounting) is the only sign that the game screen is gone.
  // The cleanup only clears its own element, so a host unmounting late (a
  // screen still draining in ScreenTransition) cannot clear a newer one.
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const hostRef = useCallback((element: HTMLDivElement | null) => {
    setHost(element);
    return () => setHost((current) => (current === element ? null : current));
  }, []);
  const engineRef = useRef<GameEngine | null>(null);
  const onRunEventRef = useRef<RunOptions['onEvent']>(undefined);
  const [runId, setRunId] = useState(0);
  const [introCards, setIntroCards] = useState<Card[]>([]);
  const [lastWon, setLastWon] = useState<Card | null>(null);
  const [perfectWave, setPerfectWave] = useState<number | null>(null);
  // The wave whose perfect clear just gave a heart back, until the next starts.
  const [heartBackWave, setHeartBackWave] = useState<number | null>(null);
  // What the last kill scored, until the next wave starts.
  const [lastGain, setLastGain] = useState<{ points: number; speedBonus: number } | null>(null);

  // Snapshot store: replaced on engine events only (words render via Pixi, not React).
  const snapshotRef = useRef<EngineSnapshot>(IDLE_SNAPSHOT);
  const listenersRef = useRef(new Set<() => void>());

  const subscribe = useCallback((cb: () => void) => {
    listenersRef.current.add(cb);
    return () => listenersRef.current.delete(cb);
  }, []);
  const getSnapshot = useCallback(() => snapshotRef.current, []);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot);

  const start = useCallback((opts: RunOptions) => {
    engineRef.current = new GameEngine({
      cards: opts.cards,
      mode: opts.mode,
      seed: opts.seed ?? seedFromUrl() ?? Date.now(),
      config: { pauseOnWaveStart: opts.introduceWords ?? true, ...opts.config },
      plan: opts.plan,
      answerCards: opts.answerCards,
      kanjiOnly: opts.kanjiOnly,
    });
    onRunEventRef.current = opts.onEvent;
    setIntroCards([]);
    setLastWon(null);
    setPerfectWave(null);
    setHeartBackWave(null);
    setLastGain(null);
    setRunId((n) => n + 1);
  }, []);

  const resume = useCallback(() => {
    engineRef.current?.resume();
  }, []);
  const unpause = useCallback(() => {
    engineRef.current?.unpause();
  }, []);
  const endRun = useCallback(() => {
    engineRef.current?.end();
  }, []);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !host) return;

    let stage: PixiStage | null = null;
    let rafId = 0;
    let disposed = false;
    // When the wave last left its intro pause (performance.now), for the
    // Escape grace window. -Infinity: no wave has resumed yet.
    let resumedAt = -Infinity;
    const headerDuck = createHeaderDuck(host);
    // Listening mode has a voice of its own: words are said while they fall,
    // in turn (audio/listeningVoice.ts). The other modes say a word once it
    // has been answered.
    const listening = engine.getSnapshot().mode === 'listening' ? createListeningVoice(speech) : null;
    const trackPerfectWave = createPerfectWaveTracker();

    const publish = () => {
      snapshotRef.current = engine.getSnapshot(); // new object → useSyncExternalStore re-renders
      for (const cb of listenersRef.current) cb();
    };

    const onEvent = (event: GameEvent) => {
      if (event.type === 'resumed') resumedAt = performance.now();
      if (event.type === 'wordKilled') stage?.playKill(event.word, event.combo, event.answer);
      if (event.type === 'wordMissed') stage?.playMiss(event.word);
      if (event.type === 'waveCleared') stage?.playWaveClear();
      // The run's last beat (ink-moments spec §5). A lost run's gameOver
      // follows its last miss in the same step, so both play on one frame.
      if (event.type === 'gameOver') stage?.playRunEnd(engine.getSnapshot().cleared);
      const perfect = trackPerfectWave(event);
      if (perfect !== undefined) setPerfectWave(perfect);
      if (event.type === 'heartRestored') setHeartBackWave(event.wave);
      if (event.type === 'waveStarting' || event.type === 'gameOver') setHeartBackWave(null);
      if (event.type === 'waveStarting') setIntroCards(event.newCards);
      if (event.type === 'wordKilled') setLastWon(event.answer ?? event.word.card);
      if (event.type === 'wordKilled') setLastGain({ points: event.points, speedBonus: event.speedBonus });
      if (event.type === 'waveStarting' || event.type === 'gameOver') setLastGain(null);
      if (event.type === 'waveStarting' || event.type === 'gameOver') setLastWon(null);
      try {
        playSfx(event, engine.getSnapshot());
        if (listening !== null) listening.onEvent(event);
        else saySpeech(event);
      } catch (error) {
        console.warn('[sfx] voice failed', error);
      }
      publish();
      onRunEventRef.current?.(event, { words: engine.getWords(), snapshot: engine.getSnapshot() });
    };

    const onKey = (e: KeyboardEvent) => {
      // waveIntro is deliberately excluded: AcquisitionCeremony owns its own
      // window keydown listener while a ceremony is showing, and the two
      // listeners are siblings on the same target — preventDefault() cannot
      // stop the other from firing. Forwarding Enter to the engine here used
      // to race the ceremony's own Enter handling and resume the engine out
      // from under it (a wrong-reading Enter, or an Enter meant for an
      // earlier card, would end the pause before every new card had its
      // ceremony). The ceremony calls resume() itself via onComplete once
      // it's actually done, so the engine only needs keys while 'playing'.
      if (snapshotRef.current.status === 'paused') {
        // Escape pauses and Escape resumes. Enter is left to the overlay's
        // focused button, so it cannot also reach the run as a submit.
        if (e.key === 'Escape' && !e.repeat) {
          e.preventDefault();
          engine.unpause();
        }
        return;
      }
      if (snapshotRef.current.status !== 'playing') return;
      if (listening !== null && e.key === REPLAY_KEY) {
        e.preventDefault(); // Space would also scroll the page, held or not
        if (isReplayKey(e)) listening.replay(engine.getWords());
        return;
      }
      if (!isGameKey(e)) return;
      // A held Escape must not pause and resume in a loop.
      if (e.key === 'Escape' && e.repeat) return;
      // An Escape left over from skipping the ceremony must not pause the
      // wave it just started (RESUME_ESCAPE_GRACE_MS). Only the pause is held
      // back: with something typed, Escape still clears it. Asked of the
      // engine, not the store, so the buffer is the one this key would act on.
      if (
        e.key === 'Escape'
        && performance.now() - resumedAt < RESUME_ESCAPE_GRACE_MS
        && engine.getSnapshot().bufferRomaji === ''
      ) {
        e.preventDefault();
        return;
      }
      e.preventDefault();
      engine.handleKey(e.key);
    };

    // Looking away pauses the run: rAF stops in a hidden tab, but a window
    // that merely lost focus keeps falling with no keys reaching it.
    const onAway = () => engine.pause();
    const onVisibility = () => {
      if (document.hidden) engine.pause();
    };
    const loop = (now: number) => {
      engine.tick(now);
      // Only while the run is being played: a run that has ended leaves its
      // words on the field, and they are not to be said.
      if (snapshotRef.current.status === 'playing') listening?.update(engine.getWords());
      if (stage !== null) {
        stage.sync(engine.getWords(), snapshotRef.current.lockedIds, snapshotRef.current.mode, listening?.speakingId() ?? null);
        // After sync, so the header is judged against where this frame draws the words.
        headerDuck.update(stage.wordBoxes());
      }
      rafId = requestAnimationFrame(loop);
    };

    const unsubscribe = engine.subscribe(onEvent);
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', onAway);
    document.addEventListener('visibilitychange', onVisibility);
    if (import.meta.env.DEV) {
      window.__kotoba = {
        snapshot: () => ({
          ...engine.getSnapshot(),
          firstAirborneReading: engine.getWords()[0]?.card.kana[0] ?? null,
          airborneReadings: engine.getWords().map((w) => w.card.kana[0]),
          firstAirborneKanji: engine.getWords()[0]?.kanji?.char ?? null,
        }),
      };
    }

    PixiStage.create(host).then((created) => {
      if (disposed) return created.destroy();
      stage = created;
      // Only a capped run can end cleared, and only that ending needs the enso.
      if (engine.getSnapshot().maxWaves > 0) stage.warmRunCleared();
      engine.start();
      publish();
      rafId = requestAnimationFrame(loop);
    });

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      unsubscribe();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', onAway);
      document.removeEventListener('visibilitychange', onVisibility);
      headerDuck.release();
      stage?.destroy();
    };
    // Keyed on the host as well as the run: a new run on the same host (play
    // again, revenge) replaces the stage, and the host going away (leaving the
    // game screen) tears the run down without waiting for the next one. The
    // snapshot store is left as it is, so the last snapshot stays readable.
  }, [runId, host]);

  return { snapshot, hostRef, start, resume, unpause, endRun, introCards, lastWon, perfectWave, heartBackWave, lastGain };
}
