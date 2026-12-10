import { todaySchema, type Today } from '../shared/api';

/**
 * Today's new words, goal and streak, or null when they cannot be had. Never
 * throws: the title screen simply says nothing (the same posture as
 * fetchRunPlan).
 */
export async function fetchToday(): Promise<Today | null> {
  try {
    const response = await fetch('/api/stats/today');
    if (!response.ok) return null;
    return todaySchema.parse(await response.json());
  } catch {
    return null;
  }
}
