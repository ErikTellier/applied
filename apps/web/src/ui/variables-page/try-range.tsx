// "Try a range" in a line's inspector (docs/specs/variables-pages.md, item 8): the curve of a
// formula's result against one of the values given it depends on, chosen in a list, with the point
// where it stands now and, dashed, the other side of the test that reads it. The slider changes the
// value for true: while it is dragged the page calculates a trial, at most once a frame, and its
// release is one step of the history. The curve is asked of the server, whose engine calculates the
// page, so the two cannot disagree.
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';

import { fetchCurve, type Curve } from '../../api/lines.js';
import type { Variable } from '../../api/variables.js';
import {
  defaultRange,
  givenBehind,
  plotCurve,
  pointAt,
  shown,
  sliderStep,
  type LinesById,
  type Range,
} from './line-deps.js';

// The curve's picture, as the design draws it
const WIDTH = 248;
const HEIGHT = 140;

/**
 * TryRangeProps
 *
 * Usage:  line: a number calculated by a formula; lines: every line by id; onSet: as the
 * inspector's (a value given changed, `final` on release).
 */
export interface TryRangeProps {
  line: Variable;
  lines: LinesById;
  onSet: (id: number, input: string, final: boolean) => void;
}

/**
 * TryRange
 *
 * Args:    props: TryRangeProps
 * Returns: the section, or nothing when the line depends on no value given
 */
export function TryRange({ line, lines, onSet }: TryRangeProps): ReactElement | null {
  const candidates = useMemo(() => givenBehind(line, lines), [line, lines]);
  const [chosen, setChosen] = useState<number | undefined>(undefined);
  const ofId = chosen !== undefined && candidates.includes(chosen) ? chosen : candidates[0];
  const of = ofId === undefined ? undefined : lines.get(ofId);

  if (!of) {
    return null;
  }

  return (
    <section className="line-inspector-section" aria-labelledby={`try-${String(line.id)}`}>
      <h3 id={`try-${String(line.id)}`}>Try a range</h3>
      {candidates.length > 1 && (
        <label className="try-range-of">
          <span>Against</span>
          <select
            value={of.id}
            onChange={(event) => {
              setChosen(Number(event.target.value));
            }}
          >
            {candidates.map((id) => (
              <option key={id} value={id}>
                {lines.get(id)?.line ?? lines.get(id)?.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {/* Keyed by the value drawn against, so that its range starts afresh */}
      <RangeOf key={of.id} line={line} of={of} lines={lines} onSet={onSet} />
    </section>
  );
}

// The curve and slider of one value given
function RangeOf({ line, of, lines, onSet }: TryRangeProps & { of: Variable }): ReactElement {
  const unit = of.unit ?? '';
  const now = of.number ?? 0;
  const [range, setRange] = useState<Range>(() => defaultRange(now));
  const [curve, setCurve] = useState<Curve | undefined>(undefined);
  const [failed, setFailed] = useState<string | undefined>(undefined);
  const [dragged, setDragged] = useState<number | undefined>(undefined);
  const frame = useRef(0);
  const pending = useRef<number | undefined>(undefined);
  const value = dragged ?? now;

  // What the curve depends on besides the value drawn against: asked again when one changes
  const others = givenBehind(line, lines)
    .filter((id) => id !== of.id)
    .map((id) => `${String(id)}:${String(lines.get(id)?.number)}`)
    .join(',');

  useEffect(() => {
    let current = true;

    if (!(range.to > range.from)) {
      return undefined;
    }

    fetchCurve(line.id, of.id, range.from, range.to).then(
      (answer) => {
        if (current) {
          setCurve(answer);
          setFailed(undefined);
        }
      },
      (error: unknown) => {
        if (current) {
          setFailed(error instanceof Error ? error.message : String(error));
        }
      },
    );

    return () => {
      current = false;
    };
  }, [line.id, line.formula, of.id, range.from, range.to, others]);

  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
    },
    [],
  );

  const plot = useMemo(() => (curve ? plotCurve(curve.points, WIDTH, HEIGHT) : undefined), [curve]);
  const point = plot && curve ? pointAt(plot, curve.points, value) : undefined;
  const ofName = of.line ?? of.name;
  const lineName = line.line ?? line.name;
  const input = (number: number): string => (unit ? `${String(number)} ${unit}` : String(number));

  // A trial at most once a frame while the slider moves
  const drag = (number: number): void => {
    setDragged(number);
    pending.current = number;

    if (frame.current === 0) {
      frame.current = requestAnimationFrame(() => {
        frame.current = 0;

        if (pending.current !== undefined) {
          onSet(of.id, input(pending.current), false);
        }
      });
    }
  };

  const release = (): void => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;

    if (pending.current !== undefined) {
      onSet(of.id, input(pending.current), true);
      pending.current = undefined;
    }

    setDragged(undefined);
  };

  return (
    <>
      <svg
        className="try-range-curve"
        role="img"
        aria-label={`${lineName} as ${ofName} goes from ${shown(range.from, unit)} to ${shown(range.to, unit)}`}
        viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`}
        width={WIDTH}
        height={HEIGHT}
      >
        {plot?.limit && <polyline className="try-range-limit" points={plot.limit} />}
        {plot?.line && <polyline className="try-range-line" points={plot.line} />}
        {point && <circle className="try-range-point" cx={point.x} cy={point.y} r={4} />}
      </svg>
      {failed && <p className="line-inspector-error">{failed}</p>}
      {plot && curve && (
        <p className="try-range-bounds">
          <span>
            {shown(plot.low, curve.unit)} to {shown(plot.high, curve.unit)}
          </span>
          {curve.limit && <span>Dashed: the limit</span>}
        </p>
      )}
      <div className="try-range-ends">
        <label>
          <span className="visually-hidden">{ofName} from</span>
          <input
            type="number"
            value={range.from}
            onChange={(event) => {
              const from = Number(event.target.value);

              if (Number.isFinite(from)) {
                setRange({ from, to: range.to });
              }
            }}
          />
        </label>
        <span>{unit}</span>
        <label>
          <span className="visually-hidden">{ofName} to</span>
          <input
            type="number"
            value={range.to}
            onChange={(event) => {
              const to = Number(event.target.value);

              if (Number.isFinite(to)) {
                setRange({ from: range.from, to });
              }
            }}
          />
        </label>
      </div>
      <label className="try-range-slider">
        <span className="try-range-value">
          <span>{ofName}</span>
          <strong>{shown(value, unit)}</strong>
        </span>
        <input
          type="range"
          min={range.from}
          max={range.to}
          step={sliderStep(range)}
          value={Math.min(Math.max(value, range.from), range.to)}
          onChange={(event) => {
            drag(Number(event.target.value));
          }}
          onPointerUp={release}
          onKeyUp={release}
          onBlur={release}
        />
      </label>
    </>
  );
}
