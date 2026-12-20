// The signs a formula may be written with, each drawn as it will look in the list that proposes them
// (docs/specs/formulas-for-people.md, item 33): laid out by the server, all at once, the first time one is
// proposed, then kept.
import { useEffect, useState, type ReactElement } from 'react';
import { tryLines } from '../../api/line-lookups.js';
import { SIGNS } from './proposals.js';
import { SetView } from './set-formula.js';

// The ids the samples are tried under, which are no line's
const FIRST = -1000;
const SAMPLE_PX = 15;

let asked: Promise<ReadonlyMap<string, string>> | undefined;

const drawings = (): Promise<ReadonlyMap<string, string>> => {
  asked ??= tryLines(
    SIGNS.map(({ sample }, at) => ({ id: FIRST - at, input: `= ${sample}` })),
  ).then(
    (results) =>
      new Map(
        SIGNS.flatMap(({ sample }, at) => {
          const set = results.get(FIRST - at)?.set;
          return set === undefined ? [] : [[sample, set] as const];
        }),
      ),
    () => {
      // Asked again with the next list: until then a sign has its name alone
      asked = undefined;
      return new Map<string, string>();
    },
  );

  return asked;
};

/**
 * SignDrawing
 *
 * Args:    sample: the formula drawn, one of SIGNS
 * Returns: its drawing, nothing until it is there
 */
export function SignDrawing({ sample }: { sample: string }): ReactElement {
  const [set, setSet] = useState<string | undefined>(undefined);

  useEffect(() => {
    let gone = false;
    void drawings().then((all) => {
      if (!gone) {
        setSet(all.get(sample));
      }
    });
    return () => {
      gone = true;
    };
  }, [sample]);

  return (
    <span className="vp-sign">
      {set !== undefined && <SetView set={set} typed={sample} size={SAMPLE_PX} />}
    </span>
  );
}
