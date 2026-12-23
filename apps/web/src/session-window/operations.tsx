// The operations (docs/specs/session-recorder.md, item 12): one line a kind of thing, with how many there were, how
// long they took and in all, sorted by any column. A worst far over the 95 % is in bold: an accident, not an
// everyday slowness.
import { useMemo, useState, type ReactElement } from 'react';
import type { Recording } from '@applied/contracts/session-recording';
import type { Report } from '@applied/contracts/session-report';
import { median, quantile } from '@applied/contracts/session-figures';
import { placeOf, type Place } from './evidence.js';
import { Dot, PLACE_COLOURS } from './findings.js';
import { Glyph } from './icons.js';
import { count, duration } from './words.js';

interface Line {
  name: string;
  place: Place;
  count: number;
  median: number;
  p95: number;
  worst: number;
  total: number;
}

const HEADS = [
  ['name', 'Operation'],
  ['place', 'Where'],
  ['count', 'Count'],
  ['median', 'Median'],
  ['p95', '95 %'],
  ['worst', 'Worst'],
  ['total', 'Total'],
] as const;
type Column = (typeof HEADS)[number][0];

// A worst over this many times the 95 % is an accident
const ACCIDENT = 8;

/**
 * operationLines
 *
 * Args:    recording; report
 * Returns: the report's operations, and the frames drawn, which are no span and are in frames.bin
 */
function operationLines(recording: Recording, report: Report): Line[] {
  const drawn = recording.frames.work.filter((work) => work > 0).sort();
  const lines = report.operations.map((one) => ({ ...one, place: placeOf(one) }));

  return drawn.length === 0
    ? lines
    : [
        ...lines,
        {
          name: 'frame drawn',
          place: 'Page',
          count: drawn.length,
          median: median(drawn),
          p95: quantile(drawn, 0.95),
          worst: quantile(drawn, 1),
          total: drawn.reduce((sum, work) => sum + work, 0),
        },
      ];
}

/** The table of operations. */
export function Operations({
  recording,
  report,
}: {
  recording: Recording;
  report: Report;
}): ReactElement {
  const [sorted, setSorted] = useState<{ by: Column; down: boolean }>({ by: 'total', down: true });
  const all = useMemo(() => operationLines(recording, report), [recording, report]);
  const lines = useMemo(() => {
    const way = sorted.down ? -1 : 1;
    return [...all].sort((a, b) => {
      const [one, other] = [a[sorted.by], b[sorted.by]];
      return typeof one === 'string'
        ? way * one.localeCompare(String(other))
        : way * (one - Number(other));
    });
  }, [all, sorted]);
  const most = all.reduce((longest, line) => Math.max(longest, line.total), 0.1);

  return (
    <div className="table-scroll">
      <table className="table">
        <colgroup>
          {['26%', '10%', '8%', '10%', '10%', '10%', '10%', '16%'].map((width, i) => (
            <col key={i} style={{ width }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {HEADS.map(([column, name], i) => {
              const on = sorted.by === column;

              return (
                <th
                  key={column}
                  scope="col"
                  className={i > 1 ? 'right' : ''}
                  aria-sort={on ? (sorted.down ? 'descending' : 'ascending') : 'none'}
                >
                  <button
                    type="button"
                    onClick={() => {
                      // Figures from the largest, names from A
                      setSorted({ by: column, down: on ? !sorted.down : i > 1 });
                    }}
                  >
                    {name}
                    {on && <Glyph name={sorted.down ? 'down' : 'up'} px={12} />}
                  </button>
                </th>
              );
            })}
            <th aria-hidden="true" />
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={`${line.place} ${line.name}`}>
              <td>
                <span className="operation">
                  <Dot colour={PLACE_COLOURS[line.place]} />
                  <span className="cut" title={line.name}>
                    {line.name}
                  </span>
                </span>
              </td>
              <td className="muted">{line.place}</td>
              <td className="right">{count(line.count)}</td>
              <td className="right">{duration(line.median)}</td>
              <td className="right">{duration(line.p95)}</td>
              <td className={line.worst > line.p95 * ACCIDENT ? 'right strong' : 'right'}>
                {duration(line.worst)}
              </td>
              <td className="right strong">{duration(line.total)}</td>
              <td aria-hidden="true">
                <div
                  className="total-bar"
                  style={{ width: `${String(Math.max(0.6, (line.total / most) * 100))}%` }}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {lines.length === 0 && <p className="muted table-empty">No operation was recorded.</p>}
    </div>
  );
}
