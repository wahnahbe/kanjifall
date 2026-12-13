import { useEffect, useState } from 'react';
import type { KanaAnswer, KatakanaAnswer } from '../../kanaQuestion';

interface KanaQuestionProps {
  /** No and A little answer at once; Yes answers after "And katakana?". */
  onAnswer: (answer: KanaAnswer, katakana?: KatakanaAnswer) => void;
}

const HIRAGANA_KEYS: Record<string, KanaAnswer> = { n: 'no', l: 'little', y: 'yes', escape: 'yes' };
const KATAKANA_KEYS: Record<string, KatakanaAnswer> = { n: 'no', y: 'yes', escape: 'yes' };

/**
 * "Can you read hiragana?", asked once of a new player over the title (kana
 * PRD R16, kana phase 1 design §7.2), and after a Yes, "And katakana?" on
 * the same overlay (PRD Q9, phase 2 design §6). Keyboard only, like the
 * ceremony: N, L or Y, then Y or N; Esc counts as Yes at either step. The
 * buttons are there for a pointer too.
 */
export function KanaQuestion({ onAnswer }: KanaQuestionProps) {
  const [step, setStep] = useState<'hiragana' | 'katakana'>('hiragana');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (step === 'hiragana') {
        const answer = HIRAGANA_KEYS[key];
        if (answer === undefined) return;
        e.preventDefault();
        e.stopPropagation();
        if (answer === 'yes') setStep('katakana');
        else onAnswer(answer);
      } else {
        const katakana = KATAKANA_KEYS[key];
        if (katakana === undefined) return;
        e.preventDefault();
        e.stopPropagation();
        onAnswer('yes', katakana);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onAnswer, step]);

  if (step === 'katakana') {
    return (
      <div className="overlay kana-question" data-testid="kana-question" role="dialog" aria-labelledby="kana-question-title">
        <p className="kana-question-title" id="kana-question-title">And katakana?</p>
        <p className="kana-question-kana" lang="ja" aria-hidden="true">カタカナ</p>
        <div className="picker-row kana-question-answers">
          <button data-testid="katakana-answer-no" onClick={() => onAnswer('yes', 'no')}><kbd>N</kbd> No</button>
          <button data-testid="katakana-answer-yes" onClick={() => onAnswer('yes', 'yes')}><kbd>Y</kbd> Yes</button>
        </div>
        <p className="hint">Esc: skip</p>
      </div>
    );
  }

  return (
    <div className="overlay kana-question" data-testid="kana-question" role="dialog" aria-labelledby="kana-question-title">
      <p className="kana-question-title" id="kana-question-title">Can you read hiragana?</p>
      <p className="kana-question-kana" lang="ja" aria-hidden="true">ひらがな</p>
      <div className="picker-row kana-question-answers">
        <button data-testid="kana-answer-no" onClick={() => onAnswer('no')}><kbd>N</kbd> No</button>
        <button data-testid="kana-answer-little" onClick={() => onAnswer('little')}><kbd>L</kbd> A little</button>
        <button data-testid="kana-answer-yes" onClick={() => setStep('katakana')}><kbd>Y</kbd> Yes</button>
      </div>
      <p className="hint">Esc: skip</p>
    </div>
  );
}
