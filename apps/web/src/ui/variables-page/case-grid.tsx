// A test over a range in a line's inspector (docs/specs/variables-pages.md, item 9): a grid, one
// square a case, the false ones marked by their colour and by a cross, so that the state is not
// told by colour alone. A press on a square says its case. Past MAX_SQUARES cases the grid shows the
// first ones and says how many more there are.
import { useState, type ReactElement } from 'react';

import type { LineResult } from '../../api/lines.js';

/** The most squares drawn. */
export const MAX_SQUARES = 400;

/**
 * CaseGridProps
 *
 * Usage:  result: the test's, with its cases and the letter the range goes through ("n").
 */
export interface CaseGridProps {
  result: LineResult;
}

/**
 * CaseGrid
 *
 * Args:    props: CaseGridProps
 * Returns: the grid, or nothing for a test that is not over a range
 */
export function CaseGrid({ result }: CaseGridProps): ReactElement | null {
  const [said, setSaid] = useState<number | undefined>(undefined);
  const letter = result.letter ?? 'n';

  if (result.cases === undefined) {
    return null;
  }

  const from = result.from ?? 0;
  const fails = new Set(result.fails ?? []);
  const count = Math.min(result.cases, MAX_SQUARES);
  const squares = Array.from({ length: count }, (_, at) => from + at);
  const failing = result.fails?.length ?? 0;

  return (
    <section className="line-inspector-section" aria-label="Cases">
      <h3>Cases</h3>
      <p className="case-grid-summary">
        {failing === 0
          ? `All ${String(result.cases)} hold`
          : `${String(failing)} of ${String(result.cases)} false, the first at ${letter} = ${String(result.first ?? [...fails][0])}`}
      </p>
      <div className="case-grid" role="group" aria-label={`The cases of ${letter}`}>
        {squares.map((k) => {
          const holds = !fails.has(k);

          return (
            <button
              key={k}
              type="button"
              className="case-grid-square"
              data-holds={holds}
              aria-label={`${letter} = ${String(k)}: ${holds ? 'true' : 'false'}`}
              aria-pressed={said === k}
              onClick={() => {
                setSaid(k);
              }}
            >
              {holds ? null : (
                <svg aria-hidden="true" viewBox="0 0 10 10" width="8" height="8">
                  <path d="M2 2l6 6M8 2l-6 6" />
                </svg>
              )}
            </button>
          );
        })}
      </div>
      {result.cases > count && (
        <p className="case-grid-summary">
          The first {String(count)} of {String(result.cases)} cases are shown.
        </p>
      )}
      {said !== undefined && (
        <p className="case-grid-said" role="status">
          {letter} = {said}: {fails.has(said) ? 'false' : 'true'}
        </p>
      )}
    </section>
  );
}
