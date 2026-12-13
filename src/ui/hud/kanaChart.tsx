import { useState } from 'react';
import type { KanaChart, KanaChartCell } from '../../shared/api';
import { KANA_CARDS, type KanaScript } from '../../shared/kana';

/** The kana chart (kana PRD R11, kana phase 4 design §2.3): each script drawn
 *  as the table it is taught from, in sections. A cell's state is told by a
 *  mark as well as by its shade, never by colour alone, and its accessible
 *  name says the whole cell in words. */

const VOWELS = ['a', 'i', 'u', 'e', 'o'] as const;

const SECTIONS = [
  { name: 'Basic', from: 1, to: 10, columns: VOWELS.map((v) => v as string) },
  { name: 'Dakuten', from: 11, to: 15, columns: VOWELS.map((v) => v as string) },
  { name: 'Yōon', from: 16, to: 21, columns: ['ya', 'yu', 'yo'] },
  { name: 'Loanword kana', from: 22, to: 24, columns: VOWELS.map((v) => v as string) },
] as const;

const MARK: Record<KanaChartCell['state'], string> = { solid: '●', learning: '◐', new: '○' };
const STATE_WORD: Record<KanaChartCell['state'], string> = { solid: 'solid', learning: 'learning', new: 'not met yet' };
const SCRIPT_NAME: Record<KanaScript, string> = { hiragana: 'Hiragana', katakana: 'Katakana' };

export interface ChartSection {
  name: string;
  columns: string[];
  /** Each row has one slot per column: a cell, or null for a gap. */
  rows: (KanaChartCell | null)[][];
}

const trailingVowel = (typed: string): number => VOWELS.indexOf(typed.at(-1) as (typeof VOWELS)[number]);

/** Where each kana sits (§2.3). The column is the last vowel of what is typed
 *  for it (ティ, typed thi, goes under i), so kana that share a sound (じ and
 *  ぢ) never share a cell. The basic and dakuten rows are the teaching rows,
 *  with ん in a row of its own. Yōon and loanword kana take a row per
 *  consonant, since their teaching rows hold more than one. */
export function kanaChartLayout(script: KanaScript, cells: readonly KanaChartCell[]): ChartSection[] {
  const cardById = new Map(KANA_CARDS[script].map((card) => [card.id, card]));
  return SECTIONS.flatMap((section) => {
    const rows = new Map<string, (KanaChartCell | null)[]>();
    for (const cell of cells) {
      const tier = cardById.get(cell.id)?.tier;
      if (tier === undefined || tier < section.from || tier > section.to) continue;
      const typed = cell.id.slice('kana-h-'.length);
      const vowel = trailingVowel(typed);
      const key = typed === 'n' ? 'n'
        : tier <= 15 ? `tier-${tier}`
        : `${tier}-${typed.slice(0, -1)}`;
      // ん has no vowel and goes first. Yōon columns are ya, yu, yo: a, u, o.
      const column = vowel < 0 ? 0 : section.columns.length === 3 ? [0, -1, 1, -1, 2][vowel] : vowel;
      const row = rows.get(key) ?? section.columns.map(() => null);
      row[column] = cell;
      rows.set(key, row);
    }
    return rows.size === 0 ? [] : [{ name: section.name, columns: [...section.columns], rows: [...rows.values()] }];
  });
}

/** "0.9 s", one decimal. */
export function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

/** What a cell says to assistive technology: "か, ka, solid, median 0.9 seconds". */
export function cellName(cell: KanaChartCell): string {
  const time = cell.medianMs === null ? 'no clears yet' : `median ${(cell.medianMs / 1000).toFixed(1)} seconds`;
  return `${cell.glyph}, ${cell.sound}, ${STATE_WORD[cell.state]}, ${time}`;
}

export function scriptSummary(script: KanaScript, cells: readonly KanaChartCell[]): string {
  const count = (state: KanaChartCell['state']) => cells.filter((c) => c.state === state).length;
  return `${SCRIPT_NAME[script]}: ${count('solid')} of ${cells.length} solid · ${count('learning')} learning · ${count('new')} new`;
}

function Cell({ cell, speedBarMs }: { cell: KanaChartCell; speedBarMs: number }) {
  const slow = cell.medianMs !== null && cell.medianMs > speedBarMs;
  return (
    <td className={`kana-cell kana-${cell.state}`} data-testid={`kana-cell-${cell.id}`} data-state={cell.state}>
      <span className="sr-only">{cellName(cell)}{slow ? ', slower than the speed bar' : ''}</span>
      <span aria-hidden="true" className="kana-cell-glyph">{cell.glyph}</span>
      <span aria-hidden="true" className="kana-cell-sound">{cell.sound}</span>
      <span aria-hidden="true" className="kana-cell-foot">
        <span className="kana-cell-mark">{MARK[cell.state]}</span>
        {cell.medianMs !== null && (
          <span className={slow ? 'kana-cell-time slow' : 'kana-cell-time'}>{formatSeconds(cell.medianMs)}</span>
        )}
      </span>
    </td>
  );
}

export function KanaChartPanel({ chart }: { chart: KanaChart }) {
  const [script, setScript] = useState<KanaScript>('hiragana');
  const scripts: KanaScript[] = ['hiragana', 'katakana'];
  const nothingMet = scripts.every((s) => chart[s].every((c) => c.state === 'new'));
  return (
    <>
      <section>
        <p className="hint" data-testid="kana-legend">
          ● solid · ◐ learning · ○ not met yet. Times are the median of the last {chart.medianClears} clears;
          solid needs each of the last 3 under {formatSeconds(chart.speedBarMs)}.
        </p>
        {nothingMet && (
          <p data-testid="kana-nothing-met">
            No kana met yet — Kana mode teaches them, and placement checks the ones you already know.
          </p>
        )}
        {scripts.map((s) => (
          <p key={s} data-testid={`kana-summary-${s}`}>{scriptSummary(s, chart[s])}</p>
        ))}
        <div className="kana-script-switch" role="group" aria-label="Script">
          {scripts.map((s) => (
            <button
              key={s} type="button" aria-pressed={script === s} data-testid={`kana-script-${s}`}
              onClick={() => setScript(s)}
            >
              {SCRIPT_NAME[s]}
            </button>
          ))}
        </div>
      </section>
      <section data-testid={`kana-chart-${script}`}>
        {kanaChartLayout(script, chart[script]).map((section) => (
          <table key={section.name} className="kana-chart">
            <caption>{section.name}</caption>
            <thead>
              <tr>{section.columns.map((c) => <th key={c} scope="col">{c}</th>)}</tr>
            </thead>
            <tbody>
              {section.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => (cell
                    ? <Cell key={cell.id} cell={cell} speedBarMs={chart.speedBarMs} />
                    : <td key={`gap-${c}`} className="kana-gap" />))}
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </section>
    </>
  );
}
