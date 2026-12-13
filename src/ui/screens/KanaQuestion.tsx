import { useEffect } from 'react';
import type { KanaAnswer } from '../../kanaQuestion';

interface KanaQuestionProps {
  onAnswer: (answer: KanaAnswer) => void;
}

const KEYS: Record<string, KanaAnswer> = { n: 'no', l: 'little', y: 'yes', escape: 'yes' };

/**
 * "Can you read hiragana?", asked once of a new player over the title (kana
 * PRD R16, kana phase 1 design §7.2). Keyboard only, like the ceremony: N,
 * L or Y, and Esc counts as Yes. The buttons are there for a pointer too.
 */
export function KanaQuestion({ onAnswer }: KanaQuestionProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      const answer = KEYS[e.key.toLowerCase()];
      if (answer === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      onAnswer(answer);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onAnswer]);

  return (
    <div className="overlay kana-question" data-testid="kana-question" role="dialog" aria-labelledby="kana-question-title">
      <p className="kana-question-title" id="kana-question-title">Can you read hiragana?</p>
      <p className="kana-question-kana" lang="ja" aria-hidden="true">ひらがな</p>
      <div className="picker-row kana-question-answers">
        <button data-testid="kana-answer-no" onClick={() => onAnswer('no')}><kbd>N</kbd> No</button>
        <button data-testid="kana-answer-little" onClick={() => onAnswer('little')}><kbd>L</kbd> A little</button>
        <button data-testid="kana-answer-yes" onClick={() => onAnswer('yes')}><kbd>Y</kbd> Yes</button>
      </div>
      <p className="hint">Esc: skip</p>
    </div>
  );
}
