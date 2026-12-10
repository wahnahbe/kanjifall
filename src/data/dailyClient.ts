import { dailySchema, type Daily } from '../shared/daily';
import { noteDatabaseId } from './databaseId';

/**
 * Today's daily challenge, or null when it cannot be had. Never throws. Null
 * means there is no challenge to offer, not "play without it": which words
 * are today's is the server's to say (they come from the player's history),
 * and so is how today's tries have gone.
 */
export async function fetchDaily(): Promise<Daily | null> {
  try {
    const response = await fetch('/api/daily');
    // Like the plan (planClient.ts): this is the last answer a daily run
    // hears before its createRun, so it has to count as the database heard.
    noteDatabaseId(response);
    if (!response.ok) return null;
    return dailySchema.parse(await response.json());
  } catch {
    return null;
  }
}
