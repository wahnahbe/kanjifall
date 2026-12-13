import { useSyncExternalStore } from 'react';
import { toRomaji } from 'wanakana';
import type { Settings } from './data/settings';
import { kanaSolidSchema, type Today } from './shared/api';
import { kanaUnits } from './shared/kana';

/** The Reading runs from which a database that has never chosen gets romaji
 *  help Off, so its owner sees no change (kana PRD R6). */
export const ROMAJI_OFF_FROM_READING_RUNS = 50;

export type RomajiHelp = NonNullable<Settings['romajiHelp']>;

/**
 * The romaji to show under a reading, or null for none (kana phase 1 design
 * §6.2). Always shows it, Off never; Auto shows it while any kana of the
 * reading is not solid. `solid` is null when the solid kana are not known
 * (the server is down, or has not answered yet): Auto then shows it, as
 * Always. Unset help reads as Always (§6.1). The romaji is of the whole
 * reading. Never call it for a falling word: it would give the answer away.
 */
export function romajiFor(
  reading: string,
  help: Settings['romajiHelp'],
  solid: ReadonlySet<string> | null,
): string | null {
  const mode = help ?? 'always';
  if (mode === 'off') return null;
  if (mode === 'auto' && solid !== null && kanaUnits(reading).every((unit) => solid.has(unit))) return null;
  return toRomaji(reading);
}

/**
 * Romaji help for a database that has never chosen (§6.1): Off from
 * ROMAJI_OFF_FROM_READING_RUNS Reading runs, Auto below, or null when the
 * server's answer does not say (down, or too old to count runs): left unset,
 * so a later start decides.
 */
export function romajiDefault(today: Today | null): RomajiHelp | null {
  if (today?.readingRuns === undefined) return null;
  return today.readingRuns >= ROMAJI_OFF_FROM_READING_RUNS ? 'off' : 'auto';
}

// The solid kana, as glyphs, or null while unknown (design §6.3). Fetched
// when the title opens and after each run; kept in memory.
let solidKana: ReadonlySet<string> | null = null;
const listeners = new Set<() => void>();

function setSolidKana(next: ReadonlySet<string> | null): void {
  solidKana = next;
  for (const listener of listeners) listener();
}

/** Ask the server for the solid kana. Never throws: unknown stays unknown. */
export async function refreshKanaSolid(): Promise<void> {
  try {
    const response = await fetch('/api/kana/solid');
    if (!response.ok) return;
    setSolidKana(new Set(kanaSolidSchema.parse(await response.json()).solid));
  } catch {
    // Server down: Auto keeps showing romaji, as Always.
  }
}

export function getKanaSolid(): ReadonlySet<string> | null {
  return solidKana;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The solid kana, live, for React surfaces. */
export function useKanaSolid(): ReadonlySet<string> | null {
  return useSyncExternalStore(subscribe, getKanaSolid);
}

/** Tests only: forget the solid kana. */
export function resetKanaSolid(): void {
  setSolidKana(null);
}
