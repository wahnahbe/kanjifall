import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { activeTheme, cssHex, PALETTE, tokenColor } from '../../design/palette';
import type { StatsOverview } from '../../shared/api';

type LevelStat = StatsOverview['levels'][number];
type TrendPoint = StatsOverview['trend'][number];
type LeechRow = StatsOverview['leeches'][number];
type LapseStats = StatsOverview['lapses'];

/** Display order N5 -> N2 (spec §5.1: JLPT N-numbers decrease as proficiency increases, but the
 *  learner reads the board beginner-to-advanced left-to-right / top-to-bottom). */
const LEVELS_DESC = [5, 4, 3, 2] as const;

/** Plain divs, not a Recharts BarChart — deliberately test-friendlier (see task brief) and there's
 *  no real charting need for four static bars. */
export function LevelBars({ levels }: { levels: LevelStat[] }) {
  const byLevel = new Map(levels.map((row) => [row.level, row]));
  return (
    <div className="level-bars">
      {LEVELS_DESC.map((level) => {
        const row = byLevel.get(level);
        const coveragePct = Math.round((row?.coverage ?? 0) * 100);
        const masteryPct = Math.round((row?.mastery ?? 0) * 100);
        return (
          <div key={level} className="level-bar" data-testid={`level-bar-${level}`}>
            <div className="level-bar-row">
              <span className="level-bar-label">N{level}</span>
              <div className="level-bar-track">
                <div className="level-bar-fill coverage" style={{ width: `${coveragePct}%` }} />
              </div>
              <div className="level-bar-track">
                <div className="level-bar-fill mastery" style={{ width: `${masteryPct}%` }} />
              </div>
            </div>
            <span className="hint">{coveragePct}% coverage · {masteryPct}% mastery</span>
          </div>
        );
      })}
    </div>
  );
}

/** Recharts renders an effectively-empty SVG under jsdom (no layout engine, no text measurement) —
 *  tests assert the `trend-chart` wrapper's presence only, never chart internals (see task brief). */
export function TrendChart({ trend }: { trend: TrendPoint[] }) {
  const axisColor = tokenColor('--color-ink-faint', cssHex(PALETTE.inkFaint));
  const ground = tokenColor('--color-ground-lift', cssHex(PALETTE.groundLift));
  const line = tokenColor('--color-line', activeTheme().surfaces.line);
  const ink = tokenColor('--color-ink', cssHex(PALETTE.ink));
  const radiusSm = tokenColor('--radius-sm', '2px');
  return (
    <div className="trend-chart" data-testid="trend-chart">
      <ResponsiveContainer width="100%" height={180}>
        <LineChart data={trend}>
          <XAxis dataKey="date" tick={false} axisLine={false} stroke={axisColor} />
          <YAxis yAxisId="words" hide domain={[0, 'auto']} stroke={axisColor} />
          <YAxis yAxisId="accuracy" orientation="right" hide domain={[0, 1]} stroke={axisColor} />
          <Tooltip
            contentStyle={{ background: ground, border: `1px solid ${line}`, borderRadius: radiusSm }}
            labelStyle={{ color: axisColor }}
            itemStyle={{ color: ink }}
          />
          {/* Spec §9.4: two series must not be told apart by hue alone — words is a solid line,
              accuracy is dashed, so the difference survives grayscale/colour-blind viewing too. */}
          <Line
            yAxisId="words" type="monotone" dataKey="words"
            stroke={tokenColor('--color-system', cssHex(PALETTE.system))} dot={false} strokeWidth={2}
          />
          <Line
            yAxisId="accuracy" type="monotone" dataKey="accuracy"
            stroke={ink} dot={false} strokeWidth={2} strokeDasharray="6 4"
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** One cell per `trend` day (the server always sends exactly `STATS.trendDays` (30) entries, one per
 *  calendar day ending today — see statsHelpers.ts), lit up when that date appears in `streakDates`.
 *  Reusing `trend`'s own dates (rather than recomputing "today" client-side) keeps this in lockstep
 *  with the server's UTC day-bucketing instead of risking a client-clock/timezone mismatch. */
export function StreakGrid({ trend, streakDates }: { trend: TrendPoint[]; streakDates: string[] }) {
  const active = new Set(streakDates);
  return (
    <div className="streak-grid" data-testid="streak-grid">
      {trend.map(({ date }) => (
        <div key={date} className={active.has(date) ? 'streak-cell active' : 'streak-cell'} title={date} />
      ))}
    </div>
  );
}

export function LeechTable({ leeches }: { leeches: LeechRow[] }) {
  return (
    <table className="leech-table" data-testid="leech-table">
      <tbody>
        {leeches.map((leech) => (
          <tr key={leech.cardId}>
            <td>{leech.kanji ?? '—'}</td>
            <td>{leech.kana}</td>
            <td>{leech.gloss}</td>
            <td>{leech.strength}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** What was forgotten, as opposed to never known (PRD R18, ink-learning spec
 *  §6). Three things, each said in words and numbers: how often a word the
 *  player had was dropped, what became of the comebacks those lapses were
 *  owed (relit, or dropped again), and which words they were.
 *
 *  The bar repeats the two comeback numbers beside it and adds nothing of
 *  its own, so it is hidden from assistive technology. Its colours follow
 *  the stats order the PRD sets for R19: mastery in ink, deficit in
 *  vermillion, and vermillion only as a bar, never as text.
 *
 *  The list is the server's order: words not cleared since they were
 *  forgotten come first, and a line down their left edge says so along with
 *  the words "not yet". */
export function LapsePanel({ lapses }: { lapses: LapseStats }) {
  const { relit, droppedAgain } = lapses.comebacks;
  const comebacks = relit + droppedAgain;
  if (lapses.forgot === 0) {
    return (
      <div className="lapse-panel" data-testid="lapse-panel">
        <h3>Forgotten</h3>
        <p className="hint" data-testid="lapse-empty">
          Nothing forgotten yet. A word you had and then dropped is listed here.
        </p>
      </div>
    );
  }
  const hidden = lapses.words - lapses.forgotten.length;
  return (
    <div className="lapse-panel" data-testid="lapse-panel">
      <h3>Forgotten</h3>
      <p data-testid="lapse-summary">
        <strong data-testid="lapse-words">{lapses.words}</strong>{' '}
        {lapses.words === 1 ? 'word' : 'words'} you had, dropped{' '}
        <strong data-testid="lapse-forgot">{lapses.forgot}</strong>{' '}
        {lapses.forgot === 1 ? 'time' : 'times'}
      </p>
      <div className="comebacks" data-testid="comebacks">
        <span className="stat-label">Comebacks</span>
        {comebacks > 0 && (
          <div className="comeback-bar" aria-hidden="true">
            <div className="comeback-fill relit" style={{ flexGrow: relit }} />
            <div className="comeback-fill dropped" style={{ flexGrow: droppedAgain }} />
          </div>
        )}
        <p>
          <strong data-testid="comebacks-relit">{relit}</strong> relit
          {' · '}
          <strong data-testid="comebacks-dropped">{droppedAgain}</strong> dropped again
        </p>
      </div>
      <table className="forgotten-table" data-testid="forgotten-table">
        <thead>
          <tr>
            <th scope="col">Word</th>
            <th scope="col">Reading</th>
            <th scope="col">Meaning</th>
            <th scope="col">Forgot</th>
            <th scope="col">Cleared since</th>
          </tr>
        </thead>
        <tbody>
          {lapses.forgotten.map((row) => (
            <tr key={row.cardId} className={row.clearedSince === 0 ? 'owed' : undefined}>
              <td>{row.kanji ?? '—'}</td>
              <td>{row.kana}</td>
              <td>{row.gloss}</td>
              <td>×{row.forgot}</td>
              <td>{row.clearedSince === 0 ? 'not yet' : `×${row.clearedSince}`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {hidden > 0 && (
        <p className="hint" data-testid="lapse-more">
          and {hidden} more, each cleared since or forgotten less often
        </p>
      )}
    </div>
  );
}
