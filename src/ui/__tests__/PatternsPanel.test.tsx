// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { StatsPatterns } from '../../shared/api';
import { PatternsPanel } from '../hud/patterns';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const base: StatsPatterns = {
  windowDays: 90,
  minSample: 5,
  attempts: 120,
  kanji: {
    ranked: 14,
    rows: [
      { kanji: '曜', words: 1, attempts: 5, misses: 2, examples: ['日曜日'] },
      { kanji: '日', words: 2, attempts: 8, misses: 3, examples: ['日曜日', '毎日'] },
    ],
  },
  retention: [
    { attempts: 40, kills: 38, maxGapMs: 10 * MIN },
    { attempts: 20, kills: 17, maxGapMs: HOUR },
    { attempts: 10, kills: 7, maxGapMs: DAY },
    { attempts: 3, kills: 1, maxGapMs: 3 * DAY },
    { attempts: 0, kills: 0, maxGapMs: 7 * DAY },
    { attempts: 8, kills: 4, maxGapMs: null },
  ],
  wrong: {
    total: 20, typo: 9, confusion: 6, other: 5,
    confusions: [{ cardId: 'c1', kanji: '今', kana: 'いま', gloss: 'now', count: 4 }],
  },
  minutes: [
    { attempts: 50, kills: 45, fromMinute: 0, toMinute: 5 },
    { attempts: 40, kills: 32, fromMinute: 5, toMinute: 10 },
    { attempts: 20, kills: 14, fromMinute: 10, toMinute: 15 },
    { attempts: 6, kills: 3, fromMinute: 15, toMinute: 20 },
    { attempts: 4, kills: 2, fromMinute: 20, toMinute: 25 },
    { attempts: 0, kills: 0, fromMinute: 25, toMinute: 30 },
    { attempts: 0, kills: 0, fromMinute: 30, toMinute: null },
  ],
  hours: Array.from({ length: 8 }, (_, i) => ({
    attempts: i === 7 ? 100 : i === 2 ? 20 : 0, kills: i === 7 ? 90 : i === 2 ? 11 : 0, fromHour: i * 3, toHour: (i + 1) * 3,
  })),
};

const rowTexts = (testId: string): string[] =>
  screen.getAllByTestId(`${testId}-row`).map((row) => row.textContent ?? '');

describe('PatternsPanel', () => {
  it('says what window and how many attempts every view counts', () => {
    render(<PatternsPanel patterns={base} />);
    expect(screen.getByTestId('patterns-window')).toHaveTextContent('Last 90 days · 120 attempts');
    expect(screen.getByTestId('patterns-window')).toHaveTextContent('fewer than 5 attempts');
  });

  it('weakest kanji: misses of attempts, word count, the words, and how many more were ranked', () => {
    render(<PatternsPanel patterns={base} />);
    const [first, second] = screen.getAllByTestId('pattern-kanji-row');
    expect(first).toHaveTextContent('曜');
    expect(first).toHaveTextContent('2 of 5 · 1 word');
    expect(second).toHaveTextContent('日');
    expect(second).toHaveTextContent('3 of 8 · 2 words · 日曜日 毎日');
    expect(screen.getByTestId('pattern-kanji-more')).toHaveTextContent('and 12 more');
    // The bar is the miss rate, in the deficit colour, and hidden: the text says the same.
    const fill = first.querySelector<HTMLElement>('.level-bar-fill.deficit')!;
    expect(fill.style.width).toBe('40%');
    expect(fill.parentElement).toHaveAttribute('aria-hidden', 'true');
  });

  it('retention: a labelled row per gap, a rate where there is enough, a count where there is not', () => {
    render(<PatternsPanel patterns={base} />);
    expect(rowTexts('retention-rows')).toEqual([
      'under 10 min95% of 40',
      '10 min to 1 h85% of 20',
      '1 h to 1 day70% of 10',
      '1 day to 3 days3 · too few',
      '3 days to 7 daysnone',
      'over 7 days50% of 8',
    ]);
  });

  it('a row with too few attempts has an empty outlined track, not a bar', () => {
    render(<PatternsPanel patterns={base} />);
    const rows = screen.getAllByTestId('retention-rows-row');
    const enough = rows[0].querySelectorAll('.level-bar-track');
    const tooFew = rows[3].querySelectorAll('.level-bar-track');
    // Cyan: attempts against the busiest row. Ink: the rate.
    expect(enough[0].querySelector<HTMLElement>('.coverage')!.style.width).toBe('100%');
    expect(enough[1].querySelector<HTMLElement>('.mastery')!.style.width).toBe('95%');
    expect(tooFew[0].querySelector<HTMLElement>('.coverage')!.style.width).toBe('7.5%');
    expect(tooFew[1]).toHaveClass('too-few');
    expect(tooFew[1].querySelector('.mastery')).toBeNull();
  });

  it('names the two bars in words above them', () => {
    render(<PatternsPanel patterns={base} />);
    const head = screen.getByTestId('retention-rows').querySelector('.tally-head')!;
    expect(head).toHaveTextContent('attempts');
    expect(head).toHaveTextContent('cleared');
  });

  it('wrong answers: three kinds that add up, each with its count, share and meaning', () => {
    render(<PatternsPanel patterns={base} />);
    expect(screen.getByTestId('pattern-wrong-total')).toHaveTextContent('20');
    expect(screen.getByTestId('pattern-wrong-typo')).toHaveTextContent('Typo9 · 45% · one character off a falling word');
    expect(screen.getByTestId('pattern-wrong-confusion')).toHaveTextContent('Another word6 · 30% · the reading of a word not falling');
    expect(screen.getByTestId('pattern-wrong-other')).toHaveTextContent('Other5 · 25% · anything else');
    const confusions = within(screen.getByTestId('pattern-confusions')).getAllByRole('row');
    expect(confusions).toHaveLength(1);
    expect(confusions[0]).toHaveTextContent('今いまnow×4');
  });

  it('through a session and time of day: labelled buckets', () => {
    render(<PatternsPanel patterns={base} />);
    expect(rowTexts('minutes-rows')).toEqual([
      '0 to 5 min90% of 50', '5 to 10 min80% of 40', '10 to 15 min70% of 20', '15 to 20 min50% of 6',
      '20 to 25 min4 · too few', '25 to 30 minnone', '30 min onnone',
    ]);
    const hours = rowTexts('hours-rows');
    expect(hours).toHaveLength(8);
    expect(hours[0]).toBe('00:00 to 03:00none');
    expect(hours[2]).toBe('06:00 to 09:0055% of 20');
    expect(hours[7]).toBe('21:00 to 24:0090% of 100');
  });

  it('empty states: no ranked kanji, no wrong answers', () => {
    render(
      <PatternsPanel
        patterns={{ ...base, kanji: { ranked: 0, rows: [] }, wrong: { total: 0, typo: 0, confusion: 0, other: 0, confusions: [] } }}
      />,
    );
    expect(screen.getByTestId('pattern-kanji-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('pattern-kanji-more')).toBeNull();
    expect(screen.getByTestId('pattern-wrong-empty')).toHaveTextContent('No wrong answers.');
    expect(screen.queryByTestId('pattern-confusions')).toBeNull();
  });

  it('nothing at all in the window: one line, no views', () => {
    render(
      <PatternsPanel
        patterns={{
          ...base, attempts: 0, kanji: { ranked: 0, rows: [] },
          wrong: { total: 0, typo: 0, confusion: 0, other: 0, confusions: [] },
        }}
      />,
    );
    expect(screen.getByTestId('patterns-empty')).toHaveTextContent('Nothing in the last 90 days yet');
    expect(screen.queryByTestId('pattern-retention')).toBeNull();
  });

  it('singular forms', () => {
    render(
      <PatternsPanel
        patterns={{ ...base, attempts: 1, wrong: { total: 1, typo: 1, confusion: 0, other: 0, confusions: [] } }}
      />,
    );
    expect(screen.getByTestId('patterns-window')).toHaveTextContent('1 attempt.');
    expect(screen.getByTestId('pattern-wrong')).toHaveTextContent('1 wrong answer');
    expect(screen.getByTestId('pattern-wrong')).not.toHaveTextContent('1 wrong answers');
  });
});

/** Kana phase 4 design §3.3: kana mixed up. */
describe('the Kana mixed up view', () => {
  const kana = (id: string, glyph: string, sound: string) => ({ id, glyph, sound });

  it('lists the pairs, the kana seen first, read as the kana typed', () => {
    render(<PatternsPanel patterns={{
      ...base,
      kanaMixups: {
        kanaAttempts: 40, total: 9,
        pairs: [
          { seen: kana('kana-k-shi', 'シ', 'shi'), typed: kana('kana-k-tsu', 'ツ', 'tsu'), count: 7 },
          { seen: kana('kana-h-ne', 'ね', 'ne'), typed: kana('kana-h-re', 'れ', 're'), count: 2 },
        ],
      },
    }} />);
    const view = screen.getByTestId('pattern-kana-mixups');
    expect(view).toHaveTextContent('Kana mixed up');
    const rows = within(screen.getByTestId('pattern-kana-mixups-rows')).getAllByRole('row');
    expect(rows.map((r) => r.textContent)).toEqual(['シshi→ read asツtsu×7', 'ねne→ read asれre×2']);
  });

  it('says so when kana-mode play mixed none up', () => {
    render(<PatternsPanel patterns={{ ...base, kanaMixups: { kanaAttempts: 12, total: 0, pairs: [] } }} />);
    expect(screen.getByTestId('pattern-kana-mixups-empty')).toHaveTextContent('No kana mixed up.');
  });

  it('is hidden with no kana-mode play, or from a server that sends none', () => {
    const { unmount } = render(<PatternsPanel patterns={{ ...base, kanaMixups: { kanaAttempts: 0, total: 0, pairs: [] } }} />);
    expect(screen.queryByTestId('pattern-kana-mixups')).not.toBeInTheDocument();
    unmount();
    render(<PatternsPanel patterns={base} />);
    expect(screen.queryByTestId('pattern-kana-mixups')).not.toBeInTheDocument();
  });
});
