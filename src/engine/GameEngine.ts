import { DEFAULT_CONFIG, LANES, STEP_MS } from './constants';
import { lookalikePartners } from '../shared/kanaLookalikes';
import { InputBuffer } from './InputBuffer';
import { hasKanji, kanjiOf } from './kanji';
import {
  findExactMatches, findKanjiKill, findKanjiPrefixMatches, findPrefixMatches, kanjiAnswer, selectTarget,
} from './matcher';
import { mulberry32 } from './rng';
import { scoreKill } from './scoring';
import { Spawner, type WavePlan } from './Spawner';
import { timeOnWord } from './timeOnWord';
import type {
  AirborneWord, Card, EngineConfig, EnginePlan, EngineSnapshot, GameEvent, GameMode, GameStatus, KanjiAnswer, KanjiPart,
} from './types';

export interface EngineOptions {
  cards: Card[];
  mode: GameMode;
  seed: number;
  config?: Partial<EngineConfig>;
  plan?: EnginePlan;
  /** Kanji mode: every card whose reading may clear a kanji. Defaults to
   *  `cards`; a revenge round, whose `cards` are only the few a kanji was
   *  dropped from, passes the pool those came from. */
  answerCards?: Card[];
  /** Kanji mode: the only kanji that may fall (a revenge round's owed ones).
   *  Absent means any kanji of the cards drawn. */
  kanjiOnly?: readonly string[];
}

/** The kanji picks get their own stream, so asking for one never shifts the
 *  Spawner's draws: a seed plans the same waves whatever the mode. */
const KANJI_PICK_SALT = 0x6b616e6a;

export class GameEngine {
  private readonly config: EngineConfig;
  private readonly spawner: Spawner;
  private readonly buffer = new InputBuffer();
  private readonly listeners = new Set<(e: GameEvent) => void>();

  private status: GameStatus = 'idle';
  private words: AirborneWord[] = [];
  private missed: Card[] = [];
  private lockedIds: number[] = [];
  private score = 0;
  private lives: number;
  private wave = 0;
  private combo = 0;
  private maxCombo = 0;
  private timeMs = 0;
  /** Engine clock of the last kill or landing: where the next kill's time on
   *  the word starts (engine/timeOnWord.ts). */
  private freeAtMs = 0;
  private readonly mode: GameMode;
  /** Listening and kana mode match by sound, so を clears on `o` and ぢ on
   *  `ji` (kana phase 0 design §3.2); the exact spelling still wins first. */
  private readonly byEar: boolean;
  private kills = 0;
  private wrongSubmits = 0;
  private cleared = false;
  /** No word has landed and no wrong answer been given in the current wave. */
  private waveClean = true;

  private wavePlan: WavePlan | null = null;
  private waveQueue: Card[] = [];
  private nextSpawnAt = 0;
  private nextWaveAt = 0;
  private nextInstanceId = 1;

  // The light (lapse spec §5.1). The map is the run's truth about each card
  // ('lit' = owned, 'dark' = lapsed and not yet cleared; absent = plain). A
  // word freezes its own light at spawn, and every event keys on that, never
  // on the live map.
  private readonly lightById = new Map<string, 'lit' | 'dark'>();
  private comebackQueue: Card[] = [];
  private readonly comebackDone = new Set<string>();
  /** How many of the current wave's leading spawns are still comebacks. */
  private comebacksPending = 0;

  /** Recall mode: card id -> the readings of the pool's other cards with the
   *  same gloss. Empty in reading mode, where the kanji is unambiguous. */
  private readonly synonymKana = new Map<string, string[]>();

  // Kanji mode. The answers of a kanji are worked out the first time it
  // falls and kept: a common kanji is in a hundred words of the mixed pool.
  private readonly answerCards: readonly Card[];
  private readonly kanjiOnly: ReadonlySet<string> | null;
  private readonly seenIds: ReadonlySet<string>;
  private readonly kanjiRng: () => number;
  private readonly answersByKanji = new Map<string, KanjiAnswer[]>();

  private lastNow: number | null = null;
  private accumulator = 0;
  private stepCount = 0;

  constructor(opts: EngineOptions) {
    this.config = { ...DEFAULT_CONFIG, ...opts.config };
    this.lives = this.config.lives;
    this.mode = opts.mode;
    this.byEar = this.mode === 'listening' || this.mode === 'kana';
    const pool = this.mode === 'reading'
      ? opts.cards.filter((c) => c.kanji !== null)
      : opts.cards;
    // No plan (server unavailable) means nothing counts as new AND nothing is
    // locked: every card is review-eligible at uniform weight — no ceremonies,
    // no budget, no gate, ordinary play. Gameplay never depends on the API (§7).
    // Attempts recorded during such a run don't cost un-taught cards their
    // ceremony: the planner keys seen status on introductions alone, so they
    // stay new until properly introduced (word-intro §3.2, 2026-08-09 fix).
    const plan: EnginePlan = opts.plan ?? {
      newCardIds: [],
      seenCards: pool.map((c) => ({ id: c.id, weight: 1 })),
      runBudget: 0,
      perWaveNewCap: 0,
    };
    this.answerCards = opts.answerCards ?? opts.cards;
    this.kanjiOnly = opts.kanjiOnly === undefined ? null : new Set(opts.kanjiOnly);
    this.seenIds = new Set(plan.seenCards.map((s) => s.id));
    this.kanjiRng = mulberry32(opts.seed ^ KANJI_PICK_SALT);
    // Kanji mode draws its kanji from words the player has met, so it spawns
    // only cards that have one to drop and introduces nothing: no new cards,
    // no budget, and so no ceremony and no starved fallback onto unmet words.
    const kanjiMode = this.mode === 'kanji';
    const spawnPool = kanjiMode ? pool.filter((c) => this.fallingKanji(c).length > 0) : pool;
    const spawnPlan: EnginePlan = kanjiMode ? { ...plan, newCardIds: [], runBudget: 0, perWaveNewCap: 0 } : plan;
    // Kana mode drills look-alike kana in the same wave (kana phase 3 design §4).
    const lookalikes = this.mode === 'kana' ? lookalikePartners(spawnPool) : undefined;
    this.spawner = new Spawner(spawnPool, mulberry32(opts.seed), this.config, spawnPlan, lookalikes);
    // Recall shows only the gloss, and many glosses belong to several cards
    // (122 of N5's 630). Every card of the pool counts, introduced or not: a
    // right answer is right whether or not the game has taught it yet.
    if (this.mode === 'recall') {
      const byGloss = new Map<string, Card[]>();
      for (const card of pool) {
        const group = byGloss.get(card.gloss);
        if (group === undefined) byGloss.set(card.gloss, [card]);
        else group.push(card);
      }
      for (const group of byGloss.values()) {
        if (group.length < 2) continue;
        for (const card of group) {
          this.synonymKana.set(card.id, group.filter((c) => c.id !== card.id).flatMap((c) => c.kana));
        }
      }
    }
    // Owned cards fall lit from the first wave (lapse spec §5.1). Without a
    // plan nothing is owned, but kills still promote (§5.2): the light needs
    // no flag, only the map.
    // Kanji mode has no light: what falls is a kanji, the card behind it is
    // never on screen, and dropping the kanji is not forgetting that word.
    for (const s of plan.seenCards) {
      if (s.owned === true && !kanjiMode) this.lightById.set(s.id, 'lit');
    }
  }

  subscribe(listener: (e: GameEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  start(): void {
    if (this.status !== 'idle') return;
    this.status = 'playing';
    this.beginWave(1);
  }

  /** Leave the waveIntro pause and begin (or continue) the wave. */
  resume(): void {
    if (this.status !== 'waveIntro') return;
    this.status = 'playing';
    this.nextSpawnAt = this.timeMs;
    this.lastNow = null; // clean fixed-timestep bootstrap after the pause: discard clock AND backlog
    this.accumulator = 0;
    this.emit({ type: 'resumed', wave: this.wave });
  }

  /** Hold the run: nothing falls and no key is taken until unpause(). */
  pause(): void {
    if (this.status !== 'playing') return;
    this.status = 'paused';
    this.emit({ type: 'paused' });
  }

  unpause(): void {
    if (this.status !== 'paused') return;
    this.status = 'playing';
    this.lastNow = null; // as in resume(): the time spent paused is not played
    this.accumulator = 0;
    this.emit({ type: 'unpaused' });
  }

  /** The player ends the run early. It is a run like any other: it is not
   *  cleared, and words still airborne are not misses. */
  end(): void {
    if (this.status !== 'playing' && this.status !== 'paused') return;
    this.status = 'gameOver';
    this.emit({
      type: 'gameOver', score: this.score, wave: this.wave, ownedIds: [...this.lightById.keys()],
    });
  }

  /** rAF driver entry point. Fixed-timestep with tab-restore clamp. */
  tick(nowMs: number): void {
    if (this.status !== 'playing') return;
    // Bootstrap as if one step already elapsed, so the first real tick always
    // advances the sim by exactly one step instead of a silently-discarded 0.
    if (this.lastNow === null) this.lastNow = nowMs - STEP_MS;
    const dt = Math.min(nowMs - this.lastNow, 100);
    this.lastNow = nowMs;
    this.accumulator += dt;
    while (this.accumulator >= STEP_MS) {
      this.step();
      this.accumulator -= STEP_MS;
      if (this.status !== 'playing') return;
    }
  }

  handleKey(key: string): void {
    // Legitimate engine-level API, pinned by GameEngine.test.ts — but the UI
    // no longer routes keydown here during waveIntro (src/ui/useEngine.ts
    // only forwards keys once status is 'playing'). AcquisitionCeremony owns
    // the paused state and calls resume() directly once every new card has
    // had its ceremony; this branch stays reachable for any non-UI caller.
    if (this.status === 'waveIntro') {
      if (key === 'Enter') this.resume();
      return;
    }
    if (this.status !== 'playing') return;
    if (key === 'Enter') return this.submit();
    if (key === 'Escape') {
      // Escape with something typed clears it; with nothing typed it pauses.
      if (this.buffer.isEmpty) return this.pause();
      this.buffer.clear();
      return this.refreshLocks();
    }
    if (key === 'Backspace') {
      if (this.buffer.backspace()) {
        for (const w of this.words) {
          if (this.lockedIds.includes(w.instanceId)) w.backspaceCount += 1;
        }
        this.refreshLocks();
      }
      return;
    }
    if (this.buffer.pushKey(key)) this.refreshLocks();
  }

  getWords(): readonly AirborneWord[] {
    return this.words; // render-only; consumers must not mutate
  }

  getSnapshot(): EngineSnapshot {
    return {
      status: this.status,
      mode: this.mode,
      score: this.score,
      lives: this.lives,
      ...(this.config.lives === 0 ? { noLives: true as const } : {}),
      ...(this.config.lives === 0 && this.wavePlan !== null
        ? { waveLeft: { left: this.waveQueue.length + this.words.length, size: this.wavePlan.cards.length } }
        : {}),
      wave: this.wave,
      combo: this.combo,
      maxCombo: this.maxCombo,
      kills: this.kills,
      wrongSubmits: this.wrongSubmits,
      bufferKana: this.buffer.kana,
      bufferRomaji: this.buffer.romaji,
      lockedIds: [...this.lockedIds],
      missed: [...this.missed],
      timeMs: this.timeMs,
      maxWaves: this.config.maxWaves,
      cleared: this.cleared,
    };
  }

  // ---- internals ----

  private emit(event: GameEvent): void {
    for (const l of this.listeners) l(event);
  }

  private beginWave(wave: number): void {
    this.wave = wave;
    this.waveClean = true;
    // Lapsed cards owed their one comeback lead this wave (lapse spec §5.4).
    this.wavePlan = this.spawner.planWave(wave, this.comebackQueue);
    this.comebackQueue = [];
    this.comebacksPending = this.wavePlan.comebacks.length;
    this.waveQueue = [...this.wavePlan.cards];
    if (this.config.pauseOnWaveStart) {
      this.status = 'waveIntro';
    } else {
      this.nextSpawnAt = this.timeMs; // first word spawns on the next step
    }
    // Emit AFTER the transition: subscribers snapshotting during this event
    // must observe the post-transition state (waveIntro pause included).
    this.emit({ type: 'waveStarting', wave, cards: [...this.wavePlan.cards], newCards: [...this.wavePlan.newCards] });
  }

  private step(): void {
    // Derive from a step counter rather than `timeMs += STEP_MS`: STEP_MS
    // (1000/60) isn't exactly representable, so repeated addition drifts
    // low relative to the single-multiplication values (e.g. nextSpawnAt)
    // it's compared against, occasionally missing an exact-boundary tick.
    this.stepCount += 1;
    this.timeMs = this.stepCount * STEP_MS;
    this.trySpawn();
    this.moveWords();
    this.markHints();
    this.tryAdvanceWave();
  }

  private trySpawn(): void {
    const plan = this.wavePlan;
    if (!plan || this.waveQueue.length === 0) return;
    if (this.timeMs < this.nextSpawnAt) return;
    if (this.words.length >= this.config.maxAirborne) return;
    const card = this.waveQueue.shift()!;
    const lane = this.spawner.pickLane(this.words.filter((w) => w.y < 0.25).map((w) => w.lane));
    const word: AirborneWord = {
      instanceId: this.nextInstanceId++,
      card,
      lane,
      x: LANES[lane],
      y: 0,
      speed: plan.fallSpeed,
      spawnedAt: this.timeMs,
      firstKeyAt: null,
      backspaceCount: 0,
      hintShown: false,
      wasTargeted: false,
      light: this.lightById.get(card.id) ?? 'plain',
      // Only the wave's leading spawns are comebacks; a comeback card drawn
      // again later in the run is an ordinary word.
      comeback: this.comebacksPending > 0,
    };
    const altKana = this.synonymKana.get(card.id);
    if (altKana !== undefined) word.altKana = altKana;
    if (this.mode === 'kanji') {
      word.kanji = this.pickKanji(card);
      word.answers = this.answersFor(word.kanji.char, card);
    }
    if (this.comebacksPending > 0) this.comebacksPending -= 1;
    this.words.push(word);
    this.nextSpawnAt = this.timeMs + plan.spawnIntervalMs;
    this.emit({ type: 'wordSpawned', word });
  }

  private moveWords(): void {
    const landed: AirborneWord[] = [];
    for (const w of this.words) {
      w.y += (w.speed * STEP_MS) / 1000;
      if (w.y >= 1) landed.push(w);
    }
    for (const w of landed) {
      if (this.status !== 'playing') break; // a prior miss may have ended the game
      this.missWord(w);
    }
  }

  private markHints(): void {
    if (this.mode !== 'recall') return;
    for (const w of this.words) {
      if (!w.hintShown && w.y >= this.config.hintAtY) w.hintShown = true;
    }
  }

  private missWord(word: AirborneWord): void {
    this.words = this.words.filter((w) => w.instanceId !== word.instanceId);
    this.missed.push(word.card);
    const hearts = this.config.lives > 0; // 0: no hearts, nothing to lose
    if (hearts) this.lives -= 1;
    this.waveClean = false;
    this.combo = 0;
    this.freeAtMs = this.timeMs;
    this.refreshLocks();
    // A lapse is a miss of a word that fell lit (lapse spec §5.3). A dark
    // instance (second drop) and a plain one (a lesson, even if its twin was
    // killed meanwhile and the map says lit) leave the map alone.
    const lapse = word.light === 'lit';
    if (lapse) {
      this.lightById.set(word.card.id, 'dark');
      if (!this.comebackDone.has(word.card.id)) {
        this.comebackDone.add(word.card.id);
        this.comebackQueue.push(word.card);
      }
    }
    this.emit({ type: 'wordMissed', word, lapse, light: word.light });
    if (hearts && this.lives <= 0) {
      this.status = 'gameOver';
      this.emit({
        type: 'gameOver', score: this.score, wave: this.wave, ownedIds: [...this.lightById.keys()],
      });
    }
  }

  private tryAdvanceWave(): void {
    // A last-heart miss in moveWords this same step ended the run: it is a
    // death, so no waveCleared and no cap end may follow it (revenge cap,
    // plan 2026-10-31).
    if (this.status !== 'playing') return;
    if (!this.wavePlan) return;
    if (this.waveQueue.length > 0 || this.words.length > 0) return;
    if (this.nextWaveAt === 0) {
      this.nextWaveAt = this.timeMs + this.config.interWaveDelayMs;
      this.emit({ type: 'waveCleared', wave: this.wave });
      // A perfect wave gives back one lost heart, so a long run can recover
      // from an early slip. Same test as the HUD's "perfect" mark.
      const from = this.config.perfectWaveHeartFrom;
      if (this.waveClean && from > 0 && this.wave >= from && this.lives < this.config.lives) {
        this.lives += 1;
        this.emit({ type: 'heartRestored', wave: this.wave, lives: this.lives });
      }
      return;
    }
    if (this.timeMs >= this.nextWaveAt) {
      this.nextWaveAt = 0;
      // A capped run ends where wave maxWaves + 1 would begin, so the last
      // wave's clear beat still plays first (revenge cap, plan 2026-10-31).
      // Any comeback queued by a drop in that wave is deliberately abandoned:
      // the run is over, and the results screen lists the drop.
      if (this.config.maxWaves > 0 && this.wave >= this.config.maxWaves) {
        this.cleared = true;
        this.status = 'gameOver';
        this.emit({
          type: 'gameOver', score: this.score, wave: this.wave, ownedIds: [...this.lightById.keys()],
        });
        return;
      }
      this.beginWave(this.wave + 1);
    }
  }

  private submit(): void {
    const kana = this.buffer.commitKana();
    if (kana.length === 0) return;
    const kanjiKill = this.mode === 'kanji' ? findKanjiKill(kana, this.words) : null;
    const target = this.mode === 'kanji'
      ? kanjiKill?.word ?? null
      : selectTarget(findExactMatches(kana, this.words, this.byEar));
    if (target === null) {
      this.combo = 0;
      this.waveClean = false;
      this.wrongSubmits += 1;
      this.buffer.clear();
      this.refreshLocks();
      this.emit({ type: 'wrongSubmit', submittedKana: kana });
      return;
    }
    this.killWord(target, kanjiKill?.answer);
  }

  /** The kanji a card may drop: its own, less any a revenge round is not owed. */
  private fallingKanji(card: Card): KanjiPart[] {
    const parts = kanjiOf(card);
    return this.kanjiOnly === null ? parts : parts.filter((p) => this.kanjiOnly!.has(p.char));
  }

  /** One of the card's kanji, by the seeded stream. A kanji already in the
   *  air is passed over while the card has another: two of the same would be
   *  one question asked twice. */
  private pickKanji(card: Card): KanjiPart {
    const parts = this.fallingKanji(card);
    const airborne = new Set(this.words.map((w) => w.kanji?.char));
    const fresh = parts.filter((p) => !airborne.has(p.char));
    const from = fresh.length > 0 ? fresh : parts;
    return from[Math.floor(this.kanjiRng() * from.length)];
  }

  /**
   * Every card whose reading clears this kanji: all the pool's cards that
   * contain it, met or not. A word the game has not taught yet is still a
   * right answer when the player knows it (the same stance as recall's
   * synonyms), and refusing it would cost a combo for being right. Met cards
   * come first, and `source` (the card the kanji was drawn from) first of
   * all, which is the order findKanjiKill breaks a shared reading by.
   */
  private answersFor(char: string, source: Card): KanjiAnswer[] {
    let answers = this.answersByKanji.get(char);
    if (answers === undefined) {
      const cards = this.answerCards.filter((c) => hasKanji(c, char));
      answers = [...cards.filter((c) => this.seenIds.has(c.id)), ...cards.filter((c) => !this.seenIds.has(c.id))]
        .map(kanjiAnswer);
      this.answersByKanji.set(char, answers);
    }
    const own = answers.find((a) => a.card.id === source.id) ?? kanjiAnswer(source);
    return [own, ...answers.filter((a) => a !== own)];
  }

  /** `answer` is kanji mode's typed card; elsewhere the word's own card. */
  private killWord(word: AirborneWord, answer?: Card): void {
    this.words = this.words.filter((w) => w.instanceId !== word.instanceId);
    const msToKill = this.timeMs - word.spawnedAt;
    const msOnWord = timeOnWord(word.spawnedAt, this.timeMs, this.freeAtMs);
    this.freeAtMs = this.timeMs;
    // The wave bonus goes by the pace the word actually fell at, so a faster
    // start (paceWaveOffset) is paid for.
    const { points, speedBonus } = scoreKill(
      answer ?? word.card, this.wave + this.config.paceWaveOffset, this.combo, word.y,
    );
    this.combo += 1;
    if (this.combo > this.maxCombo) this.maxCombo = this.combo;
    this.kills += 1;
    this.score += points;
    this.buffer.clear();
    this.refreshLocks();
    // Clearing a dark word is a relit kill; any kill leaves the card lit
    // (lapse spec §5.2).
    const relit = word.light === 'dark';
    if (this.mode !== 'kanji') this.lightById.set(word.card.id, 'lit');
    this.emit({
      type: 'wordKilled', word, msToKill, msOnWord, points, speedBonus, combo: this.combo, relit,
      ...(answer === undefined ? {} : { answer }),
    });
  }

  private refreshLocks(): void {
    const locks = this.mode === 'kanji'
      ? findKanjiPrefixMatches(this.buffer.kana, this.words)
      : findPrefixMatches(this.buffer.kana, this.words, this.byEar);
    this.lockedIds = locks.map((w) => w.instanceId);
    for (const w of locks) {
      if (w.firstKeyAt === null) {
        w.firstKeyAt = this.timeMs;
        w.wasTargeted = true;
      }
    }
    this.emit({
      type: 'bufferChanged',
      kana: this.buffer.kana,
      romaji: this.buffer.romaji,
      lockedIds: [...this.lockedIds],
    });
  }
}
