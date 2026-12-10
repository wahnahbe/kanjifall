import type { Today } from './shared/api';

/**
 * The title screen's one line about today, or null when there is nothing to
 * say (a database with no play in it and nothing met today).
 *
 * Two facts, each only when it is one: the new words met today against the
 * daily goal, and the streak. A streak that today's play has not yet extended
 * says so: it is the reason to start a run.
 */
export function todayLine(today: Today): string | null {
  const parts: string[] = [];
  if (today.dailyWordGoal > 0 && (today.newWords > 0 || today.streakDays > 0)) {
    parts.push(
      today.newWords >= today.dailyWordGoal
        ? `Today's ${today.dailyWordGoal} new words are done`
        : `${today.newWords} of ${today.dailyWordGoal} new words today`,
    );
  }
  if (today.streakDays > 0) {
    const days = `${today.streakDays}-day streak`;
    parts.push(today.playedToday ? days : `${days}: play today to keep it`);
  }
  return parts.length === 0 ? null : parts.join(' · ');
}
