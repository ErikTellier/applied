// What a result offers next (docs/specs/plots-and-algebra.md, item 37): the formulas that go on from it, chosen by its
// kind, and the block one of them makes beside it, joined by an arrow. Only what the engine calculates is offered:
// the integrals and the equations' steps come with the engine that does them.
import type { Variable } from '../api/variables.js';
import { linkOf } from './block-pointing.js';
import type { BlockDesk } from './blocks.js';

/** A step offered: what its button says, what it does, and its formula from what stands for the first block. */
export interface NextStep {
  label: string;
  note: string;
  formula: (read: string) => string;
}

// A function is derived this many times at most (the engine's own limit)
const MOST_DERIVED = 4;

const call = (name: string, label: string, note: string): NextStep => ({
  label,
  note,
  formula: (read) => `= ${name}(${read})`,
});

const OF_LIST: readonly NextStep[] = [
  call('mean', 'Mean', 'The mean of its values'),
  call('sum', 'Sum', 'Its values added'),
  call('median', 'Median', 'The value in the middle'),
];
const SPREAD = call('stdev', 'Standard deviation', 'How far its values are from their mean');
const PLOT = call('plot', 'Plot', 'Its curve');
const DERIVE: NextStep = {
  label: 'Derive',
  note: 'Its derivative, a function too',
  formula: (read) => `= ${read}'`,
};
const TABLE: NextStep = {
  label: 'Table of values',
  note: 'Its values from 0 to 5: change the ends in the formula',
  formula: (read) => `= ${read}([0..5])`,
};

/**
 * nextSteps
 *
 * Args:    line: the one a block shows
 * Returns: the steps its result offers, none for a number, a test, a fault or what is only written
 */
export function nextSteps(line: Pick<Variable, 'result'> | undefined): readonly NextStep[] {
  const { list, function: made, error } = line?.result ?? {};

  if (error !== undefined) {
    return [];
  }

  if (list && !list.tests && list.count > 0) {
    // One value has no spread
    return list.count > 1 ? [...OF_LIST, SPREAD] : OF_LIST;
  }

  if (made?.letters.length === 1) {
    return made.order < MOST_DERIVED ? [PLOT, DERIVE, TABLE] : [PLOT, TABLE];
  }

  return [];
}

/**
 * takeStep
 *
 * Args:    desk: the blocks' desk; key: the block's whose result goes on; step: the one pressed; names: those a formula
 *          may read on this page (namesOn)
 * Purpose: a block at its right that calculates it, joined by an arrow and selected: one step of the history
 */
export function takeStep(
  desk: BlockDesk,
  key: string,
  step: NextStep,
  names: ReadonlyMap<string, Variable>,
): void {
  const read = linkOf(desk, key, names);
  const made = read === undefined ? undefined : desk.host.beside(key);

  if (read !== undefined && made !== undefined) {
    void desk.set([
      { key: made, change: { input: step.formula(read), was: { text: '', rich: false } } },
    ]);
  }
}
