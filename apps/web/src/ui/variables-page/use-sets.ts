// What a variables page asks the server to set formulas as on paper (docs/specs/formulas-for-people.md, items 30 and
// 32): those of its lines, asked for again once they change, and the one being typed in the field that adds a
// line.
import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchSets } from '../../api/line-lookups.js';
import type { LineResult } from '../../api/lines.js';
import type { Variable } from '../../api/variables.js';
import { formulaOf } from '../../board/line-cells.js';

const NONE: ReadonlyMap<number, string> = new Map();

/**
 * useSets
 *
 * Args:    page: the page's id; lines: the project's
 * Returns: its formulas set, by their lines: one changed since is left out until it is there again
 */
export function useSets(page: number, lines: readonly Variable[]): ReadonlyMap<number, string> {
  const [{ sets, of }, setFound] = useState({ sets: NONE, of: NONE });
  const formulas = useFormulas(page, lines);

  useEffect(() => {
    if (formulas.size === 0) {
      return undefined;
    }

    let gone = false;
    fetchSets(page).then(
      (found) => {
        if (!gone) {
          setFound({ sets: found, of: formulas });
        }
      },
      // Not there: the formulas are read as they were typed
      () => undefined,
    );
    return () => {
      gone = true;
    };
  }, [formulas, page]);

  return useMemo(
    () =>
      sets.size === 0
        ? NONE
        : new Map([...sets].filter(([id]) => formulas.has(id) && of.get(id) === formulas.get(id))),
    [formulas, of, sets],
  );
}

// The page's formulas as typed, by their lines: the same map until one of them changes. A value changed, as a
// slider let go does, asks for no drawing again.
function useFormulas(page: number, lines: readonly Variable[]): ReadonlyMap<number, string> {
  const now = useMemo(
    () =>
      new Map(
        lines.flatMap((line) =>
          line.home === page && line.formula !== undefined
            ? [[line.id, formulaOf(line)] as const]
            : [],
        ),
      ),
    [lines, page],
  );
  const [kept, setKept] = useState<ReadonlyMap<number, string>>(now);

  if (
    kept !== now &&
    (kept.size !== now.size || [...now].some(([id, formula]) => kept.get(id) !== formula))
  ) {
    setKept(now);
    return now;
  }

  return kept;
}

/** The id the line being added is tried under, which is no line's. */
const ADDED = -1;

/**
 * useDrawn
 *
 * Args:    text: what is typed in the field that adds a line; trial: the page's trials (LineActions); page: its
 *          id
 * Returns: the last answer for a formula: how it is set, and what it gives; undefined for none
 */
export function useDrawn(
  text: string,
  trial: (
    lines: { id: number; input: string; home: number }[],
  ) => Promise<ReadonlyMap<number, LineResult>>,
  page: number,
): LineResult | undefined {
  const [drawn, setDrawn] = useState<LineResult | undefined>(undefined);
  const asked = useRef(0);
  const formula = text.includes('=');

  useEffect(() => {
    const now = ++asked.current;

    if (formula) {
      trial([{ id: ADDED, input: text, home: page }]).then(
        (results) => {
          if (now === asked.current) {
            setDrawn(results.get(ADDED));
          }
        },
        () => undefined,
      );
    }
  }, [formula, page, text, trial]);

  return formula ? drawn : undefined;
}
