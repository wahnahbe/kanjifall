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

export type KatakanaAnswer = NonNullable<Settings['katakanaAnswer']>;

/** What an answer stores (phase 1 design §7.2, phase 2 §6). Esc is Yes. A
 *  Yes is followed by "And katakana?": Yes, Yes turns romaji help Off; Yes,
 *  No sets Auto, which then counts every hiragana as read (scriptsRead). */
export function settingsForKanaAnswer(
  answer: KanaAnswer,
  katakana?: KatakanaAnswer,
): Pick<Settings, 'kanaAnswer' | 'katakanaAnswer' | 'romajiHelp'> {
  if (answer !== 'yes') return { kanaAnswer: answer, romajiHelp: 'auto' };
  return { kanaAnswer: answer, katakanaAnswer: katakana ?? 'yes', romajiHelp: katakana === 'no' ? 'auto' : 'off' };
}

/** What an answer starts (kana phase 1 design §7.2, phase 3 §3): No a
 *  Hiragana run in kana mode, A little a Hiragana placement wave, Yes
 *  nothing (the title as it is). */
export function kanaAnswerStarts(answer: KanaAnswer): 'kana' | 'placement' | null {
  if (answer === 'no') return 'kana';
  if (answer === 'little') return 'placement';
  return null;
}
