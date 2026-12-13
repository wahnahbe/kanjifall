import type { Settings } from './data/settings';
import type { Today } from './shared/api';

export type KanaAnswer = NonNullable<Settings['kanaAnswer']>;

/**
 * Is "Can you read hiragana?" asked (kana PRD R16, kana phase 1 design §7.1)?
 * Only when this device has never answered it and the server says the
 * database holds no runs at all. With no answer from the server (down, or
 * too old to count runs) nobody can tell whether the database is empty, so
 * it is not asked.
 */
export function shouldAskKana(settings: Pick<Settings, 'kanaAnswer'>, today: Today | null): boolean {
  return settings.kanaAnswer === undefined && today?.runs === 0;
}

/** What an answer stores (design §7.2). Esc is Yes. */
export function settingsForKanaAnswer(answer: KanaAnswer): Pick<Settings, 'kanaAnswer' | 'romajiHelp'> {
  return { kanaAnswer: answer, romajiHelp: answer === 'yes' ? 'off' : 'auto' };
}

/** No and A little start a Hiragana run in kana mode; A little does the same
 *  as No until placement exists (kana phase 3). */
export function kanaAnswerStartsRun(answer: KanaAnswer): boolean {
  return answer !== 'yes';
}
