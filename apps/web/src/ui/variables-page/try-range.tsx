// "Try a range" in a line's inspector (docs/specs/variables-pages.md, items 8 and 9): the curve of a
// formula's result against one of the values given it depends on, chosen in a list, with the point
// where it stands now and, dashed, the other side of the test that reads it. On a value given, the
// range is tried on that value and what follows it shows, chosen in a list; on a test, the test is
// tried over the range and shown as the grid of cases a test over a range has, a cross on each
// value where it is false. The slider changes the value for true: while it is dragged the page
// calculates a trial, at most once a frame, and its release is one step of the history. The curve
// is asked of the server, whose engine calculates the page, so the two cannot disagree.
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';

import { fetchCurve, type Curve } from '../../api/line-lookups.js';
import type { Variable } from '../../api/variables.js';
import { CaseSquares } from './case-grid.js';
import {
  defaultRange,
  followersOf,
  givenBehind,
  plotCurve,
  pointAt,
  shown,
  sliderStep,
  triedCases,
  wholeCases,
  type LinesById,
  type Range,
} from './line-deps.js';
import { nameOf } from '../../board/lines.js';

const nameOfId = (lines: ReadonlyMap<number, Variable>, id: number): string => {
  const line = lines.get(id);
  return line ? nameOf(line) : '';
};

// The curve's picture, as the design draws it
const WIDTH = 248;
const HEIGHT = 140;

// The points of a curve, and the values a test is tried at (a grid of 5 rows of 10)
const CURVE_POINTS = 200;
const TEST_CASES = 50;

/**
 * TryRangeProps
 *
 * Usage:  line: a number, given or calculated, or a test; lines: every line by id; all: every line
 * of the project, to find what follows a value given; onSet: as the inspector's (a value given
 * changed, `final` on release).
 */
export interface TryRangeProps {
  line: Variable;
  lines: LinesById;
  all: readonly Variable[];
  onSet: (id: number, input: string, final: boolean) => void;
}

/**
 * TryRange
 *
 * Args:    props: TryRangeProps
 * Returns: the section, or nothing for a formula or a test that depends on no value given
 */
export function TryRange({ line, lines, all, onSet }: TryRangeProps): ReactElement | null {
  const given = line.kind === 'number' && line.formula === undefined;
  // On a value given: what follows it, to be shown; on a formula or a test: the values it is drawn
  // against
  const candidates = useMemo(
    () => (given ? followersOf(line.id, all) : givenBehind(line, lines)),
    [given, line, lines, all],
  );
  const [chosen, setChosen] = useState<number | undefined>(undefined);
  const pickedId = chosen !== undefined && candidates.includes(chosen) ? chosen : candidates[0];
  const picked = pickedId === undefined ? undefined : lines.get(pickedId);
  const of = given ? line : picked;
  const drawn = given ? picked : line;

  if (!of) {
    return null;
  }

  return (
    <section className="line-inspector-section" aria-labelledby={`try-${String(line.id)}`}>
      <h3 id={`try-${String(line.id)}`}>Try a range</h3>
      {candidates.length > 1 && (
        <label className="try-range-of">
          <span>{given ? 'Show' : 'Against'}</span>
          <select
            value={pickedId}
            onChange={(event) => {
              setChosen(Number(event.target.value));
            }}
          >
            {candidates.map((id) => (
              <option key={id} value={id}>
                {nameOfId(lines, id)}
              </option>
            ))}
          </select>
        </label>
      )}
      {given && !drawn && (
        <p className="line-inspector-none">Nothing follows it yet: the slider changes it.</p>
      )}
      {/* Keyed by the pair, so that its range starts afresh */}
      <RangeOf
        key={`${String(of.id)}-${String(drawn?.id)}`}
        drawn={drawn}
        of={of}
        lines={lines}
        onSet={onSet}
      />
    </section>
  );
}

// The curve (or a test's cases) of one line drawn against one value given, and that value's slider;
// without a line drawn, the slider alone
function RangeOf({
  drawn,
  of,
  lines,
  onSet,
}: {
  drawn: Variable | undefined;
  of: Variable;
  lines: LinesById;
  onSet: TryRangeProps['onSet'];
}): ReactElement {
  const unit = of.unit ?? '';
  const now = of.number ?? 0;
  const [range, setRange] = useState<Range>(() => defaultRange(now));
  const [curve, setCurve] = useState<Curve | undefined>(undefined);
  const [failed, setFailed] = useState<string | undefined>(undefined);
  const [dragged, setDragged] = useState<number | undefined>(undefined);
  const frame = useRef(0);
  const pending = useRef<number | undefined>(undefined);
  const value = dragged ?? now;

  const test = drawn?.kind === 'test';
  const whole = unit === '' && Number.isInteger(now);
  const drawnId = drawn?.id;
  // What the curve depends on besides the value drawn against: asked again when one changes
  const others = (drawn ? givenBehind(drawn, lines) : [])
    .filter((id) => id !== of.id)
    .map((id) => `${String(id)}:${String(lines.get(id)?.number)}`)
    .join(',');

  useEffect(() => {
    let current = true;

    if (drawnId === undefined || !(range.to > range.from)) {
      return undefined;
    }

    // A test tried over a whole number with no unit (a count, as N in n = 0..N) at whole numbers alone
    const asked =
      test && whole
        ? wholeCases({ from: range.from, to: range.to }, TEST_CASES)
        : { range: { from: range.from, to: range.to }, count: test ? TEST_CASES : CURVE_POINTS };

    fetchCurve(drawnId, of.id, asked.range.from, asked.range.to, asked.count).then(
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
    // Asked again when the line drawn is shown in another unit ("Shown in")
  }, [drawnId, drawn?.formula, drawn?.unit, test, whole, of.id, range.from, range.to, others]);

  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
    },
    [],
  );

  const plot = useMemo(
    () => (curve && !curve.holds ? plotCurve(curve.points, WIDTH, HEIGHT) : undefined),
    [curve],
  );
  const cases = useMemo(
    () => (curve?.holds ? triedCases(curve.points, curve.holds) : undefined),
    [curve],
  );
  const point = plot && curve ? pointAt(plot, curve.points, value) : undefined;
  const ofName = nameOf(of);
  const lineName = drawn ? nameOf(drawn) : '';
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
      {cases && (
        <>
          <p className="case-grid-summary">
            {cases.failing === 0
              ? cases.unknown === 0
                ? `${lineName} holds for all ${String(cases.cases.length)} values tried`
                : `${lineName} holds wherever it can be calculated`
              : `${lineName}: ${String(cases.failing)} of ${String(cases.cases.length)} false, the first at ${ofName} = ${shown(cases.first ?? 0, unit)}`}
            {cases.unknown > 0 && `; ${String(cases.unknown)} cannot be calculated`}
          </p>
          <CaseSquares
            cases={cases.cases.map(({ at, holds }) => ({ label: shown(at, unit), holds }))}
            letter={ofName}
            current={nearest(cases.cases, value)}
          />
        </>
      )}
      {drawn && !test && (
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
      )}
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

// The index of the case nearest a value, undefined out of their range
function nearest(cases: readonly { at: number }[], value: number): number | undefined {
  const first = cases[0]?.at;
  const last = cases[cases.length - 1]?.at;

  if (
    first === undefined ||
    last === undefined ||
    value < Math.min(first, last) ||
    value > Math.max(first, last)
  ) {
    return undefined;
  }

  let best = 0;

  cases.forEach(({ at }, index) => {
    if (Math.abs(at - value) < Math.abs((cases[best]?.at ?? at) - value)) {
      best = index;
    }
  });

  return best;
}
