// A test over a range in a line's inspector (docs/specs/variables-pages.md, item 9): a grid, one
// square a case, the false ones marked by their colour and by a cross, so that the state is not
// told by colour alone. A press on a square says its case. Past MAX_SQUARES cases the grid shows the
// first ones and says how many more there are. The same squares show a test tried over a range of
// one of its values in "Try a range" (CaseSquares), each square a value tried.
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
  const letter = result.letter ?? 'n';

  if (result.cases === undefined) {
    return null;
  }

  const from = result.from ?? 0;
  const fails = new Set(result.fails ?? []);
  const count = Math.min(result.cases, MAX_SQUARES);
  const cases = Array.from({ length: count }, (_, at) => ({
    label: String(from + at),
    holds: !fails.has(from + at),
  }));
  const failing = result.fails?.length ?? 0;

  return (
    <section className="line-inspector-section" aria-label="Cases">
      <h3>Cases</h3>
      <p className="case-grid-summary">
        {failing === 0
          ? `All ${String(result.cases)} hold`
          : `${String(failing)} of ${String(result.cases)} false, the first at ${letter} = ${String(result.first ?? [...fails][0])}`}
      </p>
      <CaseSquares cases={cases} letter={letter} />
      {result.cases > count && (
        <p className="case-grid-summary">
          The first {String(count)} of {String(result.cases)} cases are shown.
        </p>
      )}
    </section>
  );
}

/**
 * CaseSquaresProps
 *
 * Usage:  cases: each case's words ("40", "12 nF") and whether the test holds there, null where it
 * cannot be calculated; letter: what the cases go through ("n", "C"); current: the case where the
 * value stands now, outlined.
 */
export interface CaseSquaresProps {
  cases: readonly { label: string; holds: boolean | null }[];
  letter: string;
  current?: number | undefined;
}

/**
 * CaseSquares
 *
 * Args:    props: CaseSquaresProps
 * Returns: the squares, and the case pressed said in words
 */
export function CaseSquares({ cases, letter, current }: CaseSquaresProps): ReactElement {
  const [said, setSaid] = useState<number | undefined>(undefined);
  const words = (holds: boolean | null): string =>
    holds === null ? 'not calculated' : holds ? 'true' : 'false';
  const saidCase = said === undefined ? undefined : cases[said];

  return (
    <>
      <div className="case-grid" role="group" aria-label={`The cases of ${letter}`}>
        {cases.slice(0, MAX_SQUARES).map(({ label, holds }, at) => (
          <button
            key={at}
            type="button"
            className="case-grid-square"
            data-holds={holds === true}
            data-current={at === current ? true : undefined}
            aria-label={`${letter} = ${label}: ${words(holds)}`}
            aria-pressed={said === at}
            onClick={() => {
              setSaid(at);
            }}
          >
            {holds === true ? null : (
              <svg aria-hidden="true" viewBox="0 0 10 10" width="8" height="8">
                <path d="M2 2l6 6M8 2l-6 6" />
              </svg>
            )}
          </button>
        ))}
      </div>
      {saidCase && (
        <p className="case-grid-said" role="status">
          {letter} = {saidCase.label}: {words(saidCase.holds)}
        </p>
      )}
    </>
  );
}
