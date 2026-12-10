import type { EngineConfig } from './types';

/** Fixed simulation step (ms). */
export const STEP_MS = 1000 / 60;

/**
 * The first wave a perfect clear counts on: wave 1 is the handful of words
 * the ceremony has just taught, so clearing it clean is not yet an
 * achievement. The HUD's "perfect" mark (ui/perfectWave.ts) and the heart a
 * perfect wave gives back both start here.
 */
export const PERFECT_FIRST_WAVE = 2;

/** Horizontal spawn lanes (normalized x centers). */
export const LANES = [0.15, 0.32, 0.5, 0.68, 0.85];

/**
 * THE tuning surface for the Milestone-1 fun-check gate.
 * Change values here; nothing else should hardcode pacing.
 */
export const DEFAULT_CONFIG: EngineConfig = {
  lives: 3,
  baseWaveSize: 5,
  waveSizeGrowth: 1,
  maxWaveSize: 10,
  maxAirborne: 6,
  baseFallSpeed: 0.07, // ~14s top-to-floor in wave 1
  fallSpeedGrowth: 0.12, // +12% per wave
  maxFallSpeed: 0.28,
  baseSpawnIntervalMs: 3200,
  spawnIntervalDecay: 0.94,
  minSpawnIntervalMs: 1200,
  interWaveDelayMs: 1500,
  hintAtY: 0.6,
  pauseOnWaveStart: false, // engine default keeps M1 behavior; the UI opts in
  maxWaves: 0, // 0 = endless; a positive value ends the run cleared after that wave
  perfectWaveHeartFrom: PERFECT_FIRST_WAVE,
  maxRepeatsPerWave: 2,
  emptyPoolExtraIntros: 1,
  paceWaveOffset: 0,
};

/**
 * The "starting pace" setting (data/settings.ts `startPace`) as a
 * `paceWaveOffset`: a run starts at the speed of wave 1 + offset. With the
 * numbers above, wave 1 is then
 *   normal  ~14.3 s top-to-floor, a word every 3.2 s
 *   fast    ~9.7 s, every 2.5 s   (wave 5's pace)
 *   faster  ~7.3 s, every 1.95 s  (wave 9's pace)
 * and the caps (maxFallSpeed, minSpawnIntervalMs) are simply reached sooner.
 */
export const START_PACE_WAVE_OFFSET = { normal: 0, fast: 4, faster: 8 } as const;

/**
 * Overrides for a revenge round (a replay of the 1-3 words just missed).
 * Those pools are tiny (1-3 words), so without the cap the only end would be
 * losing three hearts; maxWaves gives the round a finish line. Wave sizes
 * come out 10, 11, 12, 14, 15 after the spawner rounds the fractional growth.
 */
export const REVENGE_CONFIG: Partial<EngineConfig> = {
  maxWaves: 5,
  baseWaveSize: 10,
  waveSizeGrowth: 1.2,
  maxWaveSize: 15,
  // A revenge round is the same few words over and over, on purpose.
  maxRepeatsPerWave: 0,
};
