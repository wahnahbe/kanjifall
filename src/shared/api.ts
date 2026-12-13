import { z } from 'zod';
import { cardSchema } from '../data/schema';

/**
 * Every /api answer from a server that has a database open carries that
 * database's id in this header (server/app.ts). The browser reads it to know
 * which database it is talking to (src/data/databaseId.ts).
 */
export const DATABASE_ID_HEADER = 'X-Kotoba-Db';

export const gameModeSchema = z.union([
  z.literal('reading'), z.literal('recall'), z.literal('listening'), z.literal('kanji'), z.literal('kana'),
]);
export type GameMode = z.infer<typeof gameModeSchema>;

/** A starting pace as its wave offset: 0 is the normal pace. */
export const paceWaveOffsetSchema = z.number().int().nonnegative();

export const createRunSchema = z.object({
  id: z.uuid(),
  startedAt: z.number().int().positive(),
  mode: gameModeSchema,
  pool: z.string().min(1), // n5|n4|n3|n2|mixed|revenge|list:<id>
  appVersion: z.string().min(1),
  listVersion: z.string().min(1),
  /** The run's starting pace as a wave offset (START_PACE_WAVE_OFFSET).
   *  Defaulted: a createRun queued in the outbox by a build from before the
   *  field existed has none, and it was a normal-pace run. */
  paceWaveOffset: paceWaveOffsetSchema.default(0),
});

export const attemptSchema = z.object({
  cardId: z.string().min(1),
  mode: gameModeSchema,
  outcome: z.union([z.literal('kill'), z.literal('miss')]),
  msToFirstKey: z.number().int().nonnegative().nullable(),
  msToKill: z.number().int().nonnegative().nullable(),
  /** Time on the word (engine/timeOnWord.ts); null for a miss. Optional as
   *  well as nullable: the outbox may replay attempts queued by a build that
   *  did not record it (kana phase 0 design §5.3). */
  msOnWord: z.number().int().nonnegative().nullable().optional(),
  backspaceCount: z.number().int().nonnegative(),
  hintShown: z.boolean(),
  wasTargeted: z.boolean(),
  airborneCount: z.number().int().nonnegative(),
  speedLevel: z.number().int().positive(),
  comeback: z.boolean().default(false),
  /** The miss of a word that fell lit (lapse spec §5.3). Defaulted, like
   *  `comeback`: an outbox batch queued by a build from before the column
   *  existed has no such field, and its misses count as lessons. */
  lapse: z.boolean().default(false),
  createdAt: z.number().int().positive(),
});

export const wrongSubmitSchema = z.object({
  submittedKana: z.string().min(1),
  airborneCardIds: z.array(z.string()),
  matchedOtherCardId: z.string().nullable(),
  createdAt: z.number().int().positive(),
});

export const introductionSchema = z.object({
  cardId: z.string().min(1),
  introducedAt: z.number().int().positive(),
});

export const eventsBatchSchema = z.object({
  batchId: z.uuid(),
  attempts: z.array(attemptSchema),
  wrongSubmits: z.array(wrongSubmitSchema),
  introductions: z.array(introductionSchema).optional().default([]),
});

export const finalizeRunSchema = z.object({
  endedAt: z.number().int().positive(),
  score: z.number().int().nonnegative(),
  wavesCleared: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative(),
  pausedMs: z.number().int().nonnegative(),
  maxCombo: z.number().int().nonnegative(),
  accuracy: z.number().min(0).max(1),
});

/** GET /api/runs/best: the highest finished score for one mode, pool and
 *  starting pace, or null when no such run has been finished. */
export const bestScoreSchema = z.object({ best: z.number().int().nonnegative().nullable() });

export const profileSchema = z.object({
  targetLevel: z.union([z.literal(5), z.literal(4), z.literal(3), z.literal(2)]),
  examDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dailyWordGoal: z.number().int().positive().max(500),
});

/** What a client sends (z.input): paceWaveOffset may be left out, and the
 *  server then stores 0. */
export type CreateRun = z.input<typeof createRunSchema>;
export type AttemptEvent = z.infer<typeof attemptSchema>;
export type WrongSubmitEvent = z.infer<typeof wrongSubmitSchema>;
export type IntroductionEvent = z.infer<typeof introductionSchema>;
export type EventsBatch = z.infer<typeof eventsBatchSchema>;
export type FinalizeRun = z.infer<typeof finalizeRunSchema>;
export type Profile = z.infer<typeof profileSchema>;

export const levelStatSchema = z.object({
  level: z.union([z.literal(5), z.literal(4), z.literal(3), z.literal(2)]),
  total: z.number().int(),
  encountered: z.number().int(),
  learned: z.number().int(),
  coverage: z.number(),
  mastery: z.number(),
});

export const statsOverviewSchema = z.object({
  learned: z.object({
    reading: z.number().int(),
    recall: z.number().int(),
    listening: z.number().int(),
  }),
  levels: z.array(levelStatSchema),
  estimatedLevel: z.union([z.literal(5), z.literal(4), z.literal(3), z.literal(2), z.null()]),
  pace: z.object({
    learnRatePerDay: z.number(),
    requiredRatePerDay: z.number(),
    remainingTargetWords: z.number().int(),
    daysToExam: z.number().int(),
    onPace: z.boolean(),
  }),
  trend: z.array(z.object({ date: z.string(), words: z.number().int(), accuracy: z.number() })),
  streakDates: z.array(z.string()),
  leeches: z.array(z.object({
    cardId: z.string(), kanji: z.string().nullable(), kana: z.string(), gloss: z.string(),
    strength: z.number().int(), encounters: z.number().int(),
  })),
  /** What was forgotten, as opposed to never known (PRD R18). */
  lapses: z.object({
    forgot: z.number().int(),
    words: z.number().int(),
    comebacks: z.object({ relit: z.number().int(), droppedAgain: z.number().int() }),
    forgotten: z.array(z.object({
      cardId: z.string(), kanji: z.string().nullable(), kana: z.string(), gloss: z.string(),
      forgot: z.number().int(), clearedSince: z.number().int(), lastForgotAt: z.number().int(),
    })),
  }),
});
export type StatsOverview = z.infer<typeof statsOverviewSchema>;

/** GET /api/stats/today: what the title screen says about today. */
export const todaySchema = z.object({
  /** Words introduced since local midnight: what the daily goal counts. */
  newWords: z.number().int().nonnegative(),
  dailyWordGoal: z.number().int().nonnegative(),
  /** Consecutive local days with play, ending today, or yesterday when
   *  today has none yet. */
  streakDays: z.number().int().nonnegative(),
  playedToday: z.boolean(),
  /** Every run the database holds, finished or not, and those in Reading:
   *  the first-run question asks only on none, and romaji help defaults to
   *  Off from 50 Reading runs (kana phase 1 design §6.1, §7.1). Optional so
   *  an older server's answer still parses: unknown, the question is not
   *  asked and the default is not decided. */
  runs: z.number().int().nonnegative().optional(),
  readingRuns: z.number().int().nonnegative().optional(),
});
export type Today = z.infer<typeof todaySchema>;

/** GET /api/kana/solid: the glyph of every solid kana, both scripts (kana PRD
 *  R17, kana phase 1 design §6.3). What romaji help on Auto reads. */
export const kanaSolidSchema = z.object({ solid: z.array(z.string()) });
export type KanaSolid = z.infer<typeof kanaSolidSchema>;

/** One kana of the kana chart (kana PRD R11, kana phase 4 design §2.2). */
export const kanaChartCellSchema = z.object({
  id: z.string(),
  glyph: z.string(),
  /** What it sounds like (`ka`, `ji`, `ti`): its column in the chart. */
  sound: z.string(),
  /** new: not met; learning: met, not solid; solid: the row gate's own rule. */
  state: z.enum(['new', 'learning', 'solid']),
  /** Median time on the kana over its last clears in kana mode, or null. */
  medianMs: z.number().int().nullable(),
  /** How many clears the median is drawn from. */
  clears: z.number().int().nonnegative(),
});
export type KanaChartCell = z.infer<typeof kanaChartCellSchema>;

/** GET /api/stats/kana: the kana chart, every kana of each script in table
 *  order (kana phase 4 design §2.2). */
export const kanaChartSchema = z.object({
  hiragana: z.array(kanaChartCellSchema),
  katakana: z.array(kanaChartCellSchema),
  /** R17's speed bar, so the client can mark a median over it. */
  speedBarMs: z.number().int(),
  /** How many clears a median is over at most. */
  medianClears: z.number().int(),
});
export type KanaChart = z.infer<typeof kanaChartSchema>;

/** GET /api/stats/owed?mode=: the words still owed in one mode, newest drop
 *  first. A word is owed when its most recent attempt in the mode is a miss. */
export const owedWordSchema = z.object({
  cardId: z.string(),
  /** Misses since the card's last kill in the mode. */
  drops: z.number().int().positive(),
  /** One of those misses was a lapse: the word fell lit. */
  forgot: z.boolean(),
  lastDroppedAt: z.number().int(),
});
export const owedSchema = z.array(owedWordSchema);
export type OwedWord = z.infer<typeof owedWordSchema>;

/** A group of attempts and how many of them were kills. The client works
 *  out the rate, and decides what is too few to show one for. */
const tallySchema = z.object({ attempts: z.number().int(), kills: z.number().int() });

/** The five views the first spec captured data for and never drew (PRD R19).
 *  Every count is of the last `windowDays` days. */
export const statsPatternsSchema = z.object({
  windowDays: z.number().int(),
  /** Fewest attempts a bucket needs before a rate is shown for it. */
  minSample: z.number().int(),
  /** Attempts counted, both directions. 0 means there is nothing to draw. */
  attempts: z.number().int(),
  /** Kanji missed most often when read, weakest first. Reading mode only. */
  kanji: z.object({
    ranked: z.number().int(),
    rows: z.array(z.object({
      kanji: z.string(), words: z.number().int(), attempts: z.number().int(), misses: z.number().int(),
      /** Words it was missed in, most missed first. */
      examples: z.array(z.string()),
    })),
  }),
  /** By time since the word was last attempted, shortest gap first. */
  retention: z.array(tallySchema.extend({ maxGapMs: z.number().int().nullable() })),
  wrong: z.object({
    total: z.number().int(), typo: z.number().int(), confusion: z.number().int(), other: z.number().int(),
    /** Words whose reading was typed while they were not falling. */
    confusions: z.array(z.object({
      cardId: z.string(), kanji: z.string().nullable(), kana: z.string(), gloss: z.string(),
      count: z.number().int(),
    })),
  }),
  /** By minutes into a session. `toMinute` is null for the open last bucket. */
  minutes: z.array(tallySchema.extend({ fromMinute: z.number().int(), toMinute: z.number().int().nullable() })),
  /** By local hour of day, in blocks. */
  hours: z.array(tallySchema.extend({ fromHour: z.number().int(), toHour: z.number().int() })),
  /** Kana read as another kana in kana mode (kana PRD R12, kana phase 4
   *  design §3). Optional: a server older than phase 4 sends none. */
  kanaMixups: z.object({
    /** Kana-mode attempts in the window: 0 hides the view. */
    kanaAttempts: z.number().int(),
    total: z.number().int(),
    /** Directed: the kana falling, read as the kana typed. Most first. */
    pairs: z.array(z.object({
      seen: z.object({ id: z.string(), glyph: z.string(), sound: z.string() }),
      typed: z.object({ id: z.string(), glyph: z.string(), sound: z.string() }),
      count: z.number().int(),
    })),
  }).optional(),
});
export type StatsPatterns = z.infer<typeof statsPatternsSchema>;

export const tierProgressSchema = z.object({
  /** A JLPT level, or a kana pool's script, whose tiers are rows (kana
   *  phase 1 design §3.3). Print it with tierPoolLabel and tierUnit. */
  level: z.union([
    z.literal(5), z.literal(4), z.literal(3), z.literal(2), z.literal('hiragana'), z.literal('katakana'),
  ]),
  /** Active tier for the level, or null when every tier passes. */
  index: z.number().int().positive().nullable(),
  totalTiers: z.number().int().nonnegative(),
  /** size/solid/amnestied/unreachable describe the ACTIVE tier; all 0 when
   *  index is null. */
  size: z.number().int().nonnegative(),
  solid: z.number().int().nonnegative(),
  amnestied: z.number().int().nonnegative(),
  /** Cards this run's mode can never introduce (currently: kana-only cards
   *  under mode 'reading'). They leave the gate's denominator, same as
   *  amnesty — 0 whenever mode is absent or 'recall' (tiered-vocab spec,
   *  final-review Fix 1). */
  unreachable: z.number().int().nonnegative(),
});
export type TierProgress = z.infer<typeof tierProgressSchema>;
export type TierLevel = TierProgress['level'];

/** What a tier's pool is called: `N5`, or `Hiragana`. */
export function tierPoolLabel(level: TierLevel): string {
  if (level === 'hiragana') return 'Hiragana';
  if (level === 'katakana') return 'Katakana';
  return `N${level}`;
}

/** What one of its tiers is called: a JLPT level has tiers, a kana pool rows. */
export function tierUnit(level: TierLevel): 'tier' | 'row' {
  return typeof level === 'number' ? 'tier' : 'row';
}

/** The order tiers are listed in: N5 before N2 (the order they are learned
 *  in), and a kana pool before any level. For Array.sort. */
export function compareTierLevels(a: TierLevel, b: TierLevel): number {
  const rank = (level: TierLevel) => (typeof level === 'number' ? 10 - level : 0);
  return rank(a) - rank(b);
}

/** `Tier`, or `Row`, to start a sentence. */
export function capitaliseTierUnit(unit: 'tier' | 'row'): 'Tier' | 'Row' {
  return unit === 'tier' ? 'Tier' : 'Row';
}

export const runPlanSchema = z.object({
  newCardIds: z.array(z.string()),
  seenCards: z.array(z.object({ id: z.string(), weight: z.number().positive(), owned: z.boolean().default(false) })),
  runBudget: z.number().int().nonnegative(),
  tiers: z.array(tierProgressSchema),
});
export type RunPlan = z.infer<typeof runPlanSchema>;

export const previewRequestSchema = z.object({
  text: z.string().min(1).max(250_000), // 1,000 lines × 200 chars + slack; caps proper still produce the friendly per-dimension messages
});
export const listSaveRequestSchema = z.object({
  name: z.string().trim().min(1).max(60),
  text: z.string().min(1).max(250_000), // 1,000 lines × 200 chars + slack; caps proper still produce the friendly per-dimension messages
});

export const parsedLineSchema = z.object({
  /** 1-based line number in the original paste (blanks/comments counted, not returned). */
  line: z.number().int().positive(),
  raw: z.string(),
  status: z.union([
    z.literal('jlpt'), z.literal('custom-existing'), z.literal('custom-new'), z.literal('error'),
  ]),
  cardId: z.string().optional(),
  display: z.object({
    kanji: z.string().nullable(), kana: z.string(), gloss: z.string(),
  }).optional(),
  error: z.string().optional(),
});

export const previewResponseSchema = z.object({
  lines: z.array(parsedLineSchema),
  summary: z.object({
    total: z.number().int().nonnegative(),
    resolved: z.number().int().nonnegative(),
    customNew: z.number().int().nonnegative(),
    errors: z.number().int().nonnegative(),
    /** Of the lines that would be saved, how many would have no voice.
     *  Absent means not counted, which is not the same as none. */
    silent: z.number().int().nonnegative().optional(),
  }),
});

export const listSummarySchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  cardCount: z.number().int().nonnegative(),
  updatedAt: z.number().int().positive(),
  /** How many of its cards have no clip to say them. Absent means not
   *  counted, which is not the same as none. */
  silent: z.number().int().nonnegative().optional(),
});

/** Custom cards ship whole from the DB — same shape as a level-file card
 *  minus the tier the pipeline stamps (custom cards have none). */
export const customCardSchema = cardSchema
  .omit({ tier: true })
  .extend({
    jlpt: z.null(),
    source: z.literal('custom'),
    /** The id of the clip that says the card: a JLPT card's, or its own
     *  when the player rendered one. Absent when it is silent. */
    voice: z.string().regex(/^[A-Za-z0-9-]+$/).optional(),
  });

export const listCardsResponseSchema = z.object({
  list: z.object({
    id: z.number().int().positive(),
    name: z.string(),
    updatedAt: z.number().int().positive(),
  }),
  customCards: z.array(customCardSchema),
  jlptCardIds: z.array(z.string()),
});

export const listSaveResponseSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  cardCount: z.number().int().nonnegative(),
  replaced: z.boolean(),
});

export type PreviewResponse = z.infer<typeof previewResponseSchema>;
export type ListSummary = z.infer<typeof listSummarySchema>;
export type ListCardsResponse = z.infer<typeof listCardsResponseSchema>;
export type ListSaveResponse = z.infer<typeof listSaveResponseSchema>;
