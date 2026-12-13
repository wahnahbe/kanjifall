import type { ReactNode } from 'react';
import type { StatsPatterns } from '../../shared/api';

/** The patterns tab (PRD R19, ink-patterns spec §5): five views of data the
 *  game has recorded since the first build and never drew.
 *
 *  Every view is rows of plain bars, like the level bars on the progress tab,
 *  and every number a bar shows is also written beside it, so the bars are
 *  hidden from assistive technology. Colour follows the stats order: how much
 *  was seen in cyan, how much of it was cleared in ink, what went wrong in
 *  vermillion. Vermillion is only ever a bar. Each bar's column is named in
 *  words above it, so no view needs a legend. */

type Tally = { attempts: number; kills: number };

const rate = (t: Tally): number => Math.round((t.kills / t.attempts) * 100);
const plural = (n: number, one: string, many = `${one}s`): string => (n === 1 ? one : many);

function formatGap(ms: number): string {
  const minutes = ms / 60_000;
  if (minutes < 60) return `${minutes} min`;
  const hours = minutes / 60;
  if (hours < 24) return `${hours} h`;
  const days = hours / 24;
  return `${days} ${plural(days, 'day')}`;
}

/** "under 10 min", "10 min to 1 h", ..., "over 7 days", from the buckets' own edges. */
function gapLabels(retention: StatsPatterns['retention']): string[] {
  return retention.map((bucket, i) => {
    const from = i === 0 ? null : retention[i - 1].maxGapMs;
    if (from === null) return `under ${formatGap(bucket.maxGapMs ?? 0)}`;
    if (bucket.maxGapMs === null) return `over ${formatGap(from)}`;
    return `${formatGap(from)} to ${formatGap(bucket.maxGapMs)}`;
  });
}

const pad = (hour: number): string => String(hour).padStart(2, '0');

interface TallyRow extends Tally {
  label: string;
}

/** Rows of two bars: attempts (cyan, against the busiest row) and how many of
 *  them were cleared (ink). A row with fewer attempts than `minSample` shows
 *  its count and no rate: an empty outline where the ink bar would be. */
function TallyRows({ rows, minSample, testId }: { rows: TallyRow[]; minSample: number; testId: string }) {
  const busiest = Math.max(1, ...rows.map((r) => r.attempts));
  return (
    <div className="tally-rows" data-testid={testId}>
      <div className="tally-row tally-head" aria-hidden="true">
        <span />
        <span className="stat-label">attempts</span>
        <span className="stat-label">cleared</span>
        <span />
      </div>
      {rows.map((row) => {
        const enough = row.attempts >= minSample;
        return (
          <div key={row.label} className="tally-row" data-testid={`${testId}-row`}>
            <span className="tally-label">{row.label}</span>
            <div className="level-bar-track" aria-hidden="true">
              <div className="level-bar-fill coverage" style={{ width: `${(row.attempts / busiest) * 100}%` }} />
            </div>
            <div className={enough ? 'level-bar-track' : 'level-bar-track too-few'} aria-hidden="true">
              {enough && <div className="level-bar-fill mastery" style={{ width: `${rate(row)}%` }} />}
            </div>
            <span className="tally-value">
              {row.attempts === 0 && 'none'}
              {row.attempts > 0 && !enough && <>{row.attempts} · too few</>}
              {enough && <><strong>{rate(row)}%</strong> of {row.attempts}</>}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function View({ title, about, children, testId }: { title: string; about: string; children: ReactNode; testId: string }) {
  return (
    <section data-testid={testId}>
      <h3>{title}</h3>
      <p className="hint">{about}</p>
      {children}
    </section>
  );
}

function KanjiView({ kanji, minSample }: { kanji: StatsPatterns['kanji']; minSample: number }) {
  const hidden = kanji.ranked - kanji.rows.length;
  return (
    <View
      testId="pattern-kanji" title="Weakest kanji"
      about={`Kanji you miss most often when reading, across every word they are in. A kanji needs ${minSample} attempts to be ranked.`}
    >
      {kanji.rows.length === 0 ? (
        <p data-testid="pattern-kanji-empty">No kanji has been missed often enough to rank yet.</p>
      ) : (
        <div className="kanji-rows">
          <div className="kanji-row tally-head" aria-hidden="true">
            <span />
            <span className="stat-label">missed</span>
            <span />
          </div>
          {kanji.rows.map((row) => (
            <div key={row.kanji} className="kanji-row" data-testid="pattern-kanji-row">
              <span className="kanji-glyph">{row.kanji}</span>
              <div className="level-bar-track" aria-hidden="true">
                <div className="level-bar-fill deficit" style={{ width: `${(row.misses / row.attempts) * 100}%` }} />
              </div>
              <span className="tally-value">
                <strong>{row.misses}</strong> of {row.attempts} · {row.words} {plural(row.words, 'word')}
                {row.examples.length > 0 && <span className="kanji-examples"> · {row.examples.join(' ')}</span>}
              </span>
            </div>
          ))}
        </div>
      )}
      {hidden > 0 && <p className="hint" data-testid="pattern-kanji-more">and {hidden} more, each missed less often</p>}
    </View>
  );
}

const WRONG_KINDS = [
  { key: 'typo', label: 'Typo', about: 'one character off a falling word' },
  { key: 'confusion', label: 'Another word', about: 'the reading of a word not falling' },
  { key: 'other', label: 'Other', about: 'anything else' },
] as const;

function WrongView({ wrong }: { wrong: StatsPatterns['wrong'] }) {
  return (
    <View testId="pattern-wrong" title="Wrong answers" about="What you typed when it matched nothing that was falling.">
      {wrong.total === 0 ? (
        <p data-testid="pattern-wrong-empty">No wrong answers.</p>
      ) : (
        <>
          <p><strong data-testid="pattern-wrong-total">{wrong.total}</strong> wrong {plural(wrong.total, 'answer')}</p>
          <div className="wrong-rows">
            {WRONG_KINDS.map(({ key, label, about }) => (
              <div key={key} className="wrong-row" data-testid={`pattern-wrong-${key}`}>
                <span className="tally-label">{label}</span>
                <div className="level-bar-track" aria-hidden="true">
                  <div className="level-bar-fill deficit" style={{ width: `${(wrong[key] / wrong.total) * 100}%` }} />
                </div>
                <span className="tally-value">
                  <strong>{wrong[key]}</strong> · {Math.round((wrong[key] / wrong.total) * 100)}% · {about}
                </span>
              </div>
            ))}
          </div>
          {wrong.confusions.length > 0 && (
            <>
              <span className="stat-label">Typed while it was not falling</span>
              <table className="leech-table" data-testid="pattern-confusions">
                <tbody>
                  {wrong.confusions.map((c) => (
                    <tr key={c.cardId}>
                      <td>{c.kanji ?? '—'}</td>
                      <td>{c.kana}</td>
                      <td>{c.gloss}</td>
                      <td>×{c.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </>
      )}
    </View>
  );
}

/** Kana read as another kana (kana PRD R12, kana phase 4 design §3.3).
 *  Hidden for a player with no kana-mode play in the window. */
function KanaMixupsView({ mixups }: { mixups: NonNullable<StatsPatterns['kanaMixups']> }) {
  return (
    <View
      testId="pattern-kana-mixups" title="Kana mixed up"
      about="In Kana mode, the kana you typed when another was falling. When a look-alike of what you typed was falling, it is taken as the one you read."
    >
      {mixups.pairs.length === 0 ? (
        <p data-testid="pattern-kana-mixups-empty">No kana mixed up.</p>
      ) : (
        <table className="leech-table" data-testid="pattern-kana-mixups-rows">
          <tbody>
            {mixups.pairs.map((p) => (
              <tr key={`${p.seen.id} ${p.typed.id}`}>
                <td>{p.seen.glyph}</td>
                <td>{p.seen.sound}</td>
                <td>→ read as</td>
                <td className="kana-mixup-typed">{p.typed.glyph}</td>
                <td>{p.typed.sound}</td>
                <td>×{p.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </View>
  );
}

export function PatternsPanel({ patterns }: { patterns: StatsPatterns }) {
  const { minSample } = patterns;
  if (patterns.attempts === 0 && patterns.wrong.total === 0) {
    return (
      <section data-testid="patterns-empty">
        <p>Nothing in the last {patterns.windowDays} days yet. Play a run and it shows up here.</p>
      </section>
    );
  }
  const gaps = gapLabels(patterns.retention);
  return (
    <>
      <section>
        <p className="hint" data-testid="patterns-window">
          Last {patterns.windowDays} days · {patterns.attempts} {plural(patterns.attempts, 'attempt')}. A row
          with fewer than {minSample} attempts shows its count and no rate.
        </p>
      </section>
      <KanjiView kanji={patterns.kanji} minSample={minSample} />
      <View
        testId="pattern-retention" title="Retention by gap"
        about="How often you cleared a word, by how long it had been since you last met it."
      >
        <TallyRows
          testId="retention-rows" minSample={minSample}
          rows={patterns.retention.map((b, i) => ({ ...b, label: gaps[i] }))}
        />
      </View>
      <WrongView wrong={patterns.wrong} />
      {patterns.kanaMixups && patterns.kanaMixups.kanaAttempts > 0 && <KanaMixupsView mixups={patterns.kanaMixups} />}
      <View
        testId="pattern-minutes" title="Through a session"
        about="By minutes since you started playing. A break of more than ten minutes starts a new session."
      >
        <TallyRows
          testId="minutes-rows" minSample={minSample}
          rows={patterns.minutes.map((b) => ({
            ...b, label: b.toMinute === null ? `${b.fromMinute} min on` : `${b.fromMinute} to ${b.toMinute} min`,
          }))}
        />
      </View>
      <View testId="pattern-hours" title="Time of day" about="By the hour on your clock when the word fell.">
        <TallyRows
          testId="hours-rows" minSample={minSample}
          rows={patterns.hours.map((b) => ({ ...b, label: `${pad(b.fromHour)}:00 to ${pad(b.toHour)}:00` }))}
        />
      </View>
    </>
  );
}
