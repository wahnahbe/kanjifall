import { z } from 'zod';
import { DEFAULT_THEME, THEME_IDS } from '../design/themes';

/** Device-local preferences (juice-pass spec §3.1). NOT study data — the
 *  profile row stays server-side. One key, whole-object writes, corrupt
 *  data falls back to defaults silently. */
export const settingsSchema = z.object({
  sound: z.boolean(),
  volume: z.number().min(0).max(1),
  /** Words are spoken (PRD R20). Under `sound`: off when sound is off.
   *  Defaulted, so settings stored before it existed still load. */
  voice: z.boolean().default(true),
  effects: z.union([z.literal('full'), z.literal('reduced'), z.literal('off')]),
  crt: z.boolean(),
  /** How fast a run starts (engine/constants.ts START_PACE_WAVE_OFFSET).
   *  Read when a run starts. Defaulted, like `voice`, for older stored settings. */
  startPace: z.enum(['normal', 'fast', 'faster']).default('normal'),
  /** The colour theme (src/design/themes.ts). Applied the moment it changes.
   *  Defaulted, like `voice`, for older stored settings. index.html reads
   *  this key before first paint, so the page never opens in another theme. */
  theme: z.enum(THEME_IDS).default(DEFAULT_THEME),
  /** Romaji under a reading (kana PRD R6, kana phase 1 design §6). Unset
   *  until decided: by the first-run question, or once from the database
   *  (Off from 50 Reading runs, Auto below). Unset reads as Always. */
  romajiHelp: z.enum(['auto', 'always', 'off']).optional(),
  /** The answer to "Can you read hiragana?" (kana PRD R16, design §7). Once
   *  set, the question is never asked on this device again. */
  kanaAnswer: z.enum(['no', 'little', 'yes']).optional(),
  /** The answer to "And katakana?", asked after a Yes (kana PRD Q9, kana
   *  phase 2 design §6). 'no' makes romaji help on Auto count every hiragana
   *  as read. Unset for a device that answered before it was asked. */
  katakanaAnswer: z.enum(['no', 'yes']).optional(),
});
export type Settings = z.infer<typeof settingsSchema>;

/** Exported for index.html's parity test: the inline script there reads the
 *  same key before any module has loaded. */
export const STORAGE_KEY = 'kotoba-settings-v1';

function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function defaultSettings(): Settings {
  return {
    sound: true,
    volume: 0.6,
    voice: true,
    effects: prefersReducedMotion() ? 'reduced' : 'full',
    crt: false,
    startPace: 'normal',
    theme: DEFAULT_THEME,
  };
}

let current: Settings | null = null;
const listeners = new Set<() => void>();

function load(): Settings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return defaultSettings();
    return settingsSchema.parse(JSON.parse(raw));
  } catch {
    return defaultSettings();
  }
}

export function getSettings(): Settings {
  if (current === null) current = load();
  return current;
}

export function updateSettings(partial: Partial<Settings>): Settings {
  const candidate = { ...getSettings(), ...partial };
  const parsed = settingsSchema.safeParse(candidate);
  if (!parsed.success) {
    console.warn('[settings] rejected invalid update', partial);
    return getSettings();
  }
  const next = parsed.data;
  current = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage unavailable (private mode, quota) — settings stay session-local.
  }
  for (const cb of listeners) {
    try {
      cb();
    } catch (error) {
      console.warn('[settings] subscriber threw', error);
    }
  }
  return next;
}

export function subscribeSettings(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** Tests only: drop the cache so the next read reloads storage. */
export function resetSettingsCache(): void {
  current = null;
}
