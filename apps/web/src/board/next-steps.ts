// What a result offers next (docs/specs/plots-and-algebra.md, item 37): the formulas that go on from it, chosen by its
// kind, and the block one of them makes beside it, joined by an arrow. Only what the engine calculates is offered.
import type { Variable } from '../api/variables.js';
import { linkOf } from './block-pointing.js';
import type { BlockDesk } from './blocks.js';
import { draws } from './plot-code.js';

/** A step offered: what its button says, what it does, and its formula from what stands for the first block. */
export interface NextStep {
  label: string;
  note: string;
  formula: (read: string) => string;
  /** What the block itself is given instead of another one made beside it. */
  own?: string;
}

// The least sides the server gives a block that becomes a plot (blocks.rs, PLOT_SIDES): its box is made of them at once,
// so that its place and the view are chosen for what will be seen
const PLOT_SIDES = { width: 320, height: 220 };

// Whether a formula says something of its two sides, and not only in brackets: product(k; k = 1..5) is no equation
function compares(formula: string): boolean {
  const left = formula.replace(/\([^()]*\)/gu, '');
  return left === formula ? /[=<>≤≥]/u.test(left) : compares(left);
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
const SORT = call('sort', 'Sort', 'Its values from the smallest to the largest');
// The least values a spread is drawn of (the engine's own limit)
const LEAST_DRAWN = 5;
const DRAWN: readonly NextStep[] = [
  call('histogram', 'Histogram', 'How many values are in each range'),
  call('boxplot', 'Box plot', 'Its middle half, its median and its extremes'),
];
const PLOT = call('plot', 'Plot', 'Its curve');
const SURFACE = call('plot3d', 'Surface', 'Its heights over a floor, turned by hand');
const DERIVE: NextStep = {
  label: 'Derive',
  note: 'Its derivative, a function too',
  formula: (read) => `= ${read}'`,
};
const INTEGRATE = call('integrate', 'Integrate', 'The function it is the derivative of');
const ROOTS: NextStep = {
  label: 'Roots',
  note: 'Where it is zero',
  formula: (read) => `= solve(${read} = 0)`,
};
const SERIES = call('series', 'Series', 'As powers of its letter, near 0');
const REWRITTEN: readonly NextStep[] = [
  call('simplify', 'Simplify', 'The same, shorter'),
  call('expand', 'Expand', 'The same without brackets'),
  call('factor', 'Factor', 'The same as a product'),
];
const TABLE: NextStep = {
  label: 'Table of values',
  note: 'Its values from 0 to 5: change the ends in the formula',
  formula: (read) => `= ${read}([0..5])`,
};

// The parts of what is between the brackets of a call, the calls inside whole; undefined when it is no single call
function partsOf(called: string): { parts: string[]; sign: string } | undefined {
  const parts = [''];
  let depth = 0;
  // A comma separates where no semicolon does
  const sign = called.includes(';') ? ';' : ',';

  for (const letter of called) {
    depth += '([{'.includes(letter) ? 1 : ')]}'.includes(letter) ? -1 : 0;

    if (depth < 0) {
      return undefined;
    }

    if (letter === sign && depth === 0) {
      parts.push('');
    } else {
      parts[parts.length - 1] = `${parts[parts.length - 1] ?? ''}${letter}`;
    }
  }

  return { parts: parts.map((part) => part.trim()), sign };
}

/**
 * drawnAgain
 *
 * Args:    formula: a line's
 * Returns: the same with its next seed, the last value of sample(law; 100; 2), so that others are drawn; undefined
 *          for a formula that is not a sample alone, or whose seed is calculated
 */
export function drawnAgain(formula: string | undefined): string | undefined {
  const inside = /^\s*=?\s*sample\((.*)\)\s*$/su.exec(formula ?? '')?.[1];
  const read = inside === undefined ? undefined : partsOf(inside);
  const [law, count, seed = '0'] = read?.parts ?? [];

  if (!read || count === undefined || read.parts.length > 3 || !/^\d{1,9}$/u.test(seed)) {
    return undefined;
  }

  return `= sample(${[law, count, String(Number(seed) + 1)].join(`${read.sign} `)})`;
}

/**
 * nextSteps
 *
 * Args:    line: the one a block shows
 * Returns: the steps its result offers, none for a number, a test, a fault or what is only written
 */
export function nextSteps(
  line: Pick<Variable, 'result' | 'formula'> | undefined,
): readonly NextStep[] {
  const { list, function: made, error, answer, written } = line?.result ?? {};

  if (error !== undefined) {
    return [];
  }

  if (list && !list.tests && list.count > 0) {
    const again = drawnAgain(line?.formula);
    // One value has no spread, nor an order
    return [
      ...(again === undefined
        ? []
        : [
            {
              label: 'Draw again',
              note: 'Other values by chance',
              formula: () => again,
              own: again,
            },
          ]),
      ...OF_LIST,
      ...(list.count > 1 ? [SPREAD, SORT] : []),
      ...(list.count >= LEAST_DRAWN ? DRAWN : []),
    ];
  }

  // An equation whose letters nobody has made is only written: it may be solved, in its own block
  const equation = written === true ? line?.formula?.replace(/^\s*=\s*/u, '').trim() : undefined;

  if (
    equation !== undefined &&
    /^[^=<>≤≥≠]+(?:[=<>≤≥]|[<>]=)[^=<>≤≥≠]+$/u.test(equation) &&
    compares(equation)
  ) {
    const own = `= solve(${equation})`;
    return [{ label: 'Solve', note: 'What its letter is worth', formula: () => own, own }];
  }

  if (made?.letters.length === 1) {
    // An answer of the algebra has no name to put a prime on, and is no derivative counted
    const derive = answer ? call('derive', 'Derive', DERIVE.note) : DERIVE;
    return [
      PLOT,
      ...(made.order < MOST_DERIVED ? [derive] : []),
      INTEGRATE,
      ROOTS,
      ...(answer ? REWRITTEN : [SERIES, TABLE]),
    ];
  }

  // One of two letters has a surface, whatever it comes from
  return [...(made?.letters.length === 2 ? [SURFACE] : []), ...(made && answer ? REWRITTEN : [])];
}

/**
 * takeStep
 *
 * Args:    desk: the blocks' desk; key: the block's whose result goes on; step: the one pressed; names: those a formula
 *          may read on this page (namesOn)
 * Purpose: a block at its right that calculates it, joined by an arrow, selected and seen whole, or the block's own formula
 *          changed: one step of the history
 */
export function takeStep(
  desk: BlockDesk,
  key: string,
  step: NextStep,
  names: ReadonlyMap<string, Variable>,
): void {
  if (step.own !== undefined) {
    // An equation somebody made only written, or with a sign that has no value, is to be calculated from now on: it
    // answers, or says why not
    void desk.set([{ key, change: { input: step.own, written: false } }]);
    // The button pressed goes with the step: the keys are the board's again
    desk.host.close();
    return;
  }

  const read = linkOf(desk, key, names);

  if (read === undefined) {
    return;
  }

  const input = step.formula(read);
  const made = desk.host.beside(key, draws(input) ? PLOT_SIDES : undefined);

  if (made !== undefined) {
    void desk.set([{ key: made, change: { input, was: { text: '', rich: false } } }]).then(() => {
      // Its result may have made it larger
      desk.host.reveal(made);
    });
  }
}
