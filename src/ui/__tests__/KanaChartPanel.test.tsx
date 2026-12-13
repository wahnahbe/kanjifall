// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { KanaChart, KanaChartCell } from '../../shared/api';
import { KANA_CARDS, kanaSound, type KanaScript } from '../../shared/kana';
import { cellName, formatSeconds, KanaChartPanel, kanaChartLayout, scriptSummary } from '../hud/kanaChart';

/** Kana phase 4 design §2.3: the kana chart's layout and panel. */

afterEach(cleanup);

const cellsFor = (script: KanaScript, over: Record<string, Partial<KanaChartCell>> = {}): KanaChartCell[] =>
  KANA_CARDS[script].map((card) => ({
    id: card.id, glyph: card.kana[0], sound: kanaSound(card)!, state: 'new', medianMs: null, clears: 0, ...over[card.id],
  }));

const chartOf = (over: Record<string, Partial<KanaChartCell>> = {}): KanaChart => ({
  hiragana: cellsFor('hiragana', over), katakana: cellsFor('katakana', over), speedBarMs: 1_500, medianClears: 10,
});

const placed = (sections: ReturnType<typeof kanaChartLayout>) =>
  sections.flatMap((s) => s.rows.flatMap((row, r) => row.flatMap((cell, c) => (cell ? [{ section: s.name, r, c, cell }] : []))));

describe('kanaChartLayout', () => {
  it.each(['hiragana', 'katakana'] as const)('gives every %s card exactly one cell', (script) => {
    const cells = placed(kanaChartLayout(script, cellsFor(script)));
    expect(cells.map((p) => p.cell.id).sort()).toEqual(KANA_CARDS[script].map((c) => c.id).sort());
  });

  it('holds the sections’ counts, loanword kana for katakana only', () => {
    const count = (script: KanaScript) => {
      const by = new Map<string, number>();
      for (const p of placed(kanaChartLayout(script, cellsFor(script)))) by.set(p.section, (by.get(p.section) ?? 0) + 1);
      return Object.fromEntries(by);
    };
    expect(count('hiragana')).toEqual({ Basic: 46, Dakuten: 25, Yōon: 33 });
    expect(count('katakana')).toEqual({ Basic: 46, Dakuten: 25, Yōon: 33, 'Loanword kana': 12 });
  });

  it('puts a kana in the column of the last vowel typed for it', () => {
    const at = (script: KanaScript, glyph: string) => {
      const sections = kanaChartLayout(script, cellsFor(script));
      const p = placed(sections).find((x) => x.cell.glyph === glyph)!;
      return { section: p.section, column: sections.find((s) => s.name === p.section)!.columns[p.c] };
    };
    expect(at('hiragana', 'か')).toEqual({ section: 'Basic', column: 'a' });
    expect(at('hiragana', 'ゆ')).toEqual({ section: 'Basic', column: 'u' });
    expect(at('hiragana', 'しょ')).toEqual({ section: 'Yōon', column: 'yo' });
    expect(at('katakana', 'ティ')).toEqual({ section: 'Loanword kana', column: 'i' });
  });

  it('leaves や’s gaps blank and gives ん a row of its own', () => {
    const basic = kanaChartLayout('hiragana', cellsFor('hiragana'))[0];
    expect(basic.rows[7].map((c) => c?.glyph ?? null)).toEqual(['や', null, 'ゆ', null, 'よ']);
    expect(basic.rows.find((row) => row.some((c) => c?.glyph === 'ん'))!.filter(Boolean)).toHaveLength(1);
  });
});

describe('the words a cell says', () => {
  it('names a cell in full', () => {
    expect(cellName({ id: 'kana-h-ka', glyph: 'か', sound: 'ka', state: 'solid', medianMs: 900, clears: 4 }))
      .toBe('か, ka, solid, median 0.9 seconds');
    expect(cellName({ id: 'kana-h-ki', glyph: 'き', sound: 'ki', state: 'new', medianMs: null, clears: 0 }))
      .toBe('き, ki, not met yet, no clears yet');
    expect(formatSeconds(1_250)).toBe('1.3 s');
  });

  it('sums a script up', () => {
    const cells = cellsFor('hiragana', { 'kana-h-a': { state: 'solid' }, 'kana-h-i': { state: 'learning' } });
    expect(scriptSummary('hiragana', cells)).toBe('Hiragana: 1 of 104 solid · 1 learning · 102 new');
  });
});

describe('KanaChartPanel', () => {
  it('shows the legend, both summaries and the hiragana chart, with a mark and a time per cell', () => {
    render(<KanaChartPanel chart={chartOf({
      'kana-h-ka': { state: 'solid', medianMs: 900, clears: 3 },
      'kana-h-ki': { state: 'learning', medianMs: 2_100, clears: 2 },
    })} />);
    expect(screen.getByTestId('kana-legend')).toHaveTextContent('● solid · ◐ learning · ○ not met yet');
    expect(screen.getByTestId('kana-summary-hiragana')).toHaveTextContent('Hiragana: 1 of 104 solid · 1 learning · 102 new');
    expect(screen.getByTestId('kana-summary-katakana')).toHaveTextContent('Katakana: 0 of 116 solid');
    expect(screen.queryByTestId('kana-nothing-met')).not.toBeInTheDocument();

    const ka = screen.getByTestId('kana-cell-kana-h-ka');
    expect(ka).toHaveTextContent('●');
    expect(ka).toHaveTextContent('0.9 s');
    expect(within(ka).getByText('か, ka, solid, median 0.9 seconds')).toHaveClass('sr-only');
    const ki = screen.getByTestId('kana-cell-kana-h-ki');
    expect(ki).toHaveTextContent('◐');
    expect(within(ki).getByText('2.1 s')).toHaveClass('slow');
    expect(ki).toHaveTextContent('slower than the speed bar');
    expect(screen.getByTestId('kana-cell-kana-h-ku')).toHaveTextContent('○');
    expect(screen.queryByTestId('kana-cell-kana-k-ka')).not.toBeInTheDocument();
  });

  it('switches to the katakana chart', async () => {
    render(<KanaChartPanel chart={chartOf()} />);
    expect(screen.getByTestId('kana-script-hiragana')).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByTestId('kana-script-katakana'));
    expect(screen.getByTestId('kana-script-katakana')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('kana-cell-kana-k-thi')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Loanword kana' })).toBeInTheDocument();
  });

  it('points at kana mode when no kana has been met', () => {
    render(<KanaChartPanel chart={chartOf()} />);
    expect(screen.getByTestId('kana-nothing-met')).toHaveTextContent('No kana met yet — Kana mode teaches them');
  });
});
