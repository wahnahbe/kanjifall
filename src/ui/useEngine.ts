import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { GameEngine } from '../engine/GameEngine';
import type {
  AirborneWord, Card, EngineConfig, EnginePlan, EngineSnapshot, GameEvent, GameMode,
} from '../engine/types';
import { PixiStage } from '../render/PixiStage';
import { attachSfx } from '../audio/attachSfx';
import { attachSpeech } from '../audio/attachSpeech';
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
  onEvent?: (event: GameEvent, view: { words: readonly AirborneWord[]; snapshot: EngineSnapshot }) => void;
}

export function useEngine() {
  const hostRef = useRef<HTMLDivElement | null>(null);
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
    const host = hostRef.current;
    if (!engine || !host) return;

    let stage: PixiStage | null = null;
    let rafId = 0;
    let disposed = false;
    const headerDuck = createHeaderDuck(host);
    const trackPerfectWave = createPerfectWaveTracker();

    const publish = () => {
      snapshotRef.current = engine.getSnapshot(); // new object → useSyncExternalStore re-renders
      for (const cb of listenersRef.current) cb();
    };

    const onEvent = (event: GameEvent) => {
      if (event.type === 'wordKilled') stage?.playKill(event.word, event.combo);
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
      if (event.type === 'wordKilled') setLastWon(event.word.card);
      if (event.type === 'wordKilled') setLastGain({ points: event.points, speedBonus: event.speedBonus });
      if (event.type === 'waveStarting' || event.type === 'gameOver') setLastGain(null);
      if (event.type === 'waveStarting' || event.type === 'gameOver') setLastWon(null);
      try {
        playSfx(event, engine.getSnapshot());
        saySpeech(event);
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
      if (!isGameKey(e)) return;
      // A held Escape must not pause and resume in a loop.
      if (e.key === 'Escape' && e.repeat) return;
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
      if (stage !== null) {
        stage.sync(engine.getWords(), snapshotRef.current.lockedIds, snapshotRef.current.mode);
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
  }, [runId]);

  return { snapshot, hostRef, start, resume, unpause, endRun, introCards, lastWon, perfectWave, heartBackWave, lastGain };
}
