/** Every stats threshold/constant lives here — nowhere else in server/stats.ts or its helpers. */
export const STATS = {
  learnedMinEncounters: 3,
  learnedWindow: 5,
  learnedMinAccuracy: 0.8,
  hintedKillWeight: 0.5,
  coverageThreshold: 0.6,
  masteryThreshold: 0.7,
  paceWindowDays: 14,
  trendDays: 30,
  leechWindow: 8,
  leechRecencyDecay: 0.85,
  leechAccuracyWeight: 0.7,
  leechSpeedWeight: 0.3,
  leechSpeedCeilingMs: 15_000,
  leechMinEncounters: 3,
  leechLimit: 15,
  forgottenLimit: 15,
  // --- The patterns tab (PRD R19, ink-patterns spec §3) ---
  /** Every pattern view counts this many days back from now, and says so. */
  patternsWindowDays: 90,
  /** A bucket with fewer attempts than this is shown with its count and no
   *  rate: three attempts are not a pattern. Also the fewest attempts a
   *  kanji needs before it can be ranked. */
  patternsMinSample: 5,
  kanjiLimit: 12,
  kanjiExamples: 3,
  /** Upper edges of the retention buckets: time since the word was last
   *  attempted. The last bucket is everything longer. */
  retentionGapEdgesMs: [10 * 60_000, 3_600_000, 86_400_000, 3 * 86_400_000, 7 * 86_400_000],
  /** Play with no pause longer than this is one session. */
  sessionGapMs: 10 * 60_000,
  sessionBucketMinutes: 5,
  /** The last session bucket is this many minutes in, and later. */
  sessionLastBucketStartMinutes: 30,
  hourBlock: 3,
  /** A wrong answer this close to a falling word's reading is a typo. */
  typoMaxEdits: 1,
  confusionLimit: 5,
  /** The kana chart's time is the median of a kana's last this-many clears in
   *  kana mode (kana phase 4 design §2.2). */
  kanaMedianClears: 10,
  // --- The words still owed (GET /api/stats/owed) ---
  /** A word last dropped longer ago than this is no longer owed: the revenge
   *  pool is for recent sittings, and the planner brings back the rest. */
  owedWindowDays: 7,
  /** At most this many owed words are returned, the newest drops. */
  owedLimit: 20,
} as const;
