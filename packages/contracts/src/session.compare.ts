// Two versions of the app compared (docs/specs/session-recorder.md, item 8): the plays of a journey made
// before, those made after, and for each figure whether it changed or only wavered. A wrong "better" would
// make the improvement loop keep a change that does nothing, so a figure has to prove itself:
//
// - its noise is how far the plays of one version are from one another, on a scale of ratios (a time that
//   wavers by 5 % does so at 10 ms as at 100). Three plays say little of it, so each figure's own noise is
//   mixed with what is expected of it: the luck of the few times it was measured in a play, and the usual
//   wavering of all the figures of its kind from one play to another (the "moderated" t-test, used where
//   thousands of things are measured a few times each);
// - the difference must be one that chance gives less than once in twenty comparisons, all the figures
//   taken together (Holm's method): without this, forty figures compared would always show a gain or two;
// - the plays must agree: the worst of one side is better than the best of the other;
// - and it must matter: 5 % at least, and more than a few milliseconds over a play.
//
// With one play on each side nothing says the noise: a usual one is assumed, and only large differences
// are told.
import { felt, median, operations, sessionFigures } from './session.figures.js';
import { worstPoints } from './session.points.js';
import { SPAN_KINDS, type Recording, type Span } from './session.recording.js';

// How often a comparison of the same thing with itself may be wrong, all its figures together
const WRONG_ONCE_IN = 20;
// The least change worth a word
const LEAST_RATIO = 1.05;
// What an operation costs in a play, under which nobody cares whether it changed, ms
const LEAST_TOTAL_MS = 5;
const LEAST_LOST_MS = 50;

// How much the expected noise weighs beside a figure's own, in plays: too little and a real fifth is missed,
// too much and a figure that wavers more than the others is believed (session.compare.spec.ts draws both)
const EXPECTED_WEIGHT = 8;
// The median of the variances of few plays is under their mean (a chi-squared's, 4 degrees of freedom)
const VARIANCE_MEDIAN = 0.839;
// The noise assumed with one play on each side, and the least ever believed, as shares
const ASSUMED_NOISE = 0.1;
const LEAST_NOISE = 0.01;

// Added before a ratio is taken, so that 0.01 ms against 0.02, or 1 late frame against 3, is no doubling
const SOFTENED = { time: 0.2, count: 5, lost: 50, size: 2 ** 20 } as const;

/** What a compared figure is: a time (ms), how many times, the time lost in a play (ms), a size (bytes). */
export type ChangeKind = keyof typeof SOFTENED;

/**
 * Change
 *
 * Usage:  one figure on both sides.
 * Fields: key; name (in words); kind; before, after (the middle play's; undefined where it does not exist);
 *         ratio (after over before, less 1: 0.2 is a fifth more); noise (the least change that would have
 *         been told, as a share); verdict (`same` when it is within the noise)
 */
export interface Change {
  key: string;
  name: string;
  kind: ChangeKind;
  before: number | undefined;
  after: number | undefined;
  ratio: number;
  noise: number;
  verdict: 'better' | 'worse' | 'same' | 'new' | 'gone';
}

/**
 * Comparison
 *
 * Usage:  two versions compared.
 * Fields: changes (every figure compared, the changed ones first, the largest first); changed (whether any
 *         did for the better or the worse); guessed (whether the noise is assumed, for want of a second play
 *         on either side); steps (what the person did in a play, on each side: apart, it is not the same
 *         journey, and how many there are of each thing says nothing); machine (what of the machine is not the
 *         same on both sides: none for a fair comparison)
 */
export interface Comparison {
  changes: Change[];
  changed: boolean;
  guessed: boolean;
  steps: { before: number; after: number };
  machine: string[];
}

// What of a machine changes the figures on its own
const MACHINE = ['cores', 'gpu', 'rate', 'width', 'height', 'pixel_ratio'];
// Rounded: a screen's rate is measured, and never twice the same to the decimal
const machineOf = ([play]: Recording[], part: string): string => {
  const said = play?.info.machine[part];
  return typeof said === 'number' ? said.toFixed(0) : String(said);
};

const stepsOf = (plays: Recording[]): number => median(plays.map((play) => felt(play).length));

const MEMORIES: Partial<Record<string, string>> = {
  'applied.page.memory': "the page's memory, at its highest",
  'applied.server.memory': "the server's memory, at its highest",
};

interface Figure {
  name: string;
  kind: ChangeKind;
  // Whether it is large enough to be worth comparing
  matters: boolean;
  value: number;
  // The variance the luck of a few measures gives it, on the scale of ratios
  unsure: number;
}

// A step of a request, named with it: a write of one route is no measure of another's
const placed = (span: Span, answered: Map<string, string>): Span => {
  const route = span.parent === undefined ? undefined : answered.get(span.parent);
  return route === undefined ? span : { ...span, name: `${span.name} of ${route}` };
};

// The figures of one play that are compared
function figuresOf(recording: Recording): Map<string, Figure> {
  const figures = new Map<string, Figure>();
  const session = sessionFigures(recording);
  const answered = new Map(
    recording.spans
      .filter((span) => span.kind === SPAN_KINDS.server)
      .map((span) => [span.id, span.name]),
  );
  const add = (
    key: string,
    name: string,
    kind: ChangeKind,
    value: number,
    matters = true,
    unsure = 0,
  ): void => {
    figures.set(key, { name, kind, value, matters, unsure });
  };

  add('frames late', 'late frames', 'count', session.late);
  add('frames p95', "a frame's interval, 95th percentile", 'time', session.p95);

  for (const { name, values } of recording.series) {
    const said = MEMORIES[name];

    if (said !== undefined && values.length > 0) {
      // A page's memory grows and is emptied at the browser's will: its highest is what the PC must have
      add(
        `size ${name}`,
        said,
        'size',
        values.reduce((most, value) => Math.max(most, value), 0),
      );
    }
  }

  const spans = recording.spans.map((span) => placed(span, answered));

  for (const { name, service, count, usual, total, unsure } of operations({
    ...recording,
    spans,
  })) {
    const said = service === 'applied-server' ? `${name}, in the server` : name;
    const matters = total >= LEAST_TOTAL_MS;
    add(`time ${service} ${name}`, said, 'time', usual, matters, unsure);

    // How often the person did a thing is the journey's doing, not the app's
    if (!/^(action|open) /u.test(name)) {
      add(`count ${service} ${name}`, `how many "${said}"`, 'count', count, matters);
    }
  }

  for (const { key, kind, name, lost } of worstPoints([recording])) {
    // A request is a point past a limit and none just under it: its time, above, tells it better
    if (kind === 'frames' || kind === 'wait') {
      add(`lost ${key}`, `time lost: ${name}`, 'lost', lost, lost >= LEAST_LOST_MS);
    }
  }

  return figures;
}

// Which figures one play may lack without being cut short: it lost nothing there
type Measure = Pick<Figure, 'value' | 'unsure'>;
const NOTHING: Measure = { value: 0, unsure: 0 };
const missingIsNone = (kind: ChangeKind): boolean => kind === 'count' || kind === 'lost';

interface Compared {
  key: string;
  name: string;
  kind: ChangeKind;
  before: number[];
  after: number[];
  // On the scale of ratios: the difference, and the variance inside the two sides
  difference: number;
  variance: number;
  unsure: number;
}

const mean = (values: number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

// How far the values are from their own side's mean, squared and added up
const scatter = (values: number[]): number => {
  const middle = mean(values);
  return values.reduce((sum, value) => sum + (value - middle) ** 2, 0);
};

/**
 * chanceOf
 *
 * Args:    t: a difference, in its own standard errors; freedom: the degrees of freedom, an even number
 * Returns: how often chance alone gives one as large, either way (Student's distribution)
 */
export function chanceOf(t: number, freedom: number): number {
  const angle = Math.atan(Math.abs(t) / Math.sqrt(freedom));
  const cosine = Math.cos(angle) ** 2;
  let term = 1;
  let sum = 1;

  for (let i = 2; i < freedom; i += 2) {
    term *= (cosine * (i - 1)) / i;
    sum += term;
  }

  return Math.max(0, 1 - Math.sin(angle) * sum);
}

// The difference, in standard errors, that chance gives less often than this
function errorsFor(chance: number, freedom: number): number {
  let low = 0;
  let high = 1000;

  for (let i = 0; i < 50; i++) {
    const middle = (low + high) / 2;

    if (chanceOf(middle, freedom) > chance) {
      low = middle;
    } else {
      high = middle;
    }
  }

  return high;
}

/**
 * compareRecordings
 *
 * Args:    before, after: the plays of each version, at least one each
 * Returns: every figure on both sides, with whether it changed
 */
export function compareRecordings(before: Recording[], after: Recording[]): Comparison {
  const sides = [before.map(figuresOf), after.map(figuresOf)] as const;
  const keys = new Map(sides.flat().flatMap((figures) => [...figures]));
  const compared: Compared[] = [];
  const changes: Change[] = [];

  for (const [key, { name, kind }] of keys) {
    const [old, young] = sides.map((plays) =>
      plays.flatMap((figures) => figures.get(key) ?? (missingIsNone(kind) ? NOTHING : [])),
    ) as [Measure[], Measure[]];
    const was = old.map(({ value }) => value);
    const is = young.map(({ value }) => value);

    if (!sides.flat().some((figures) => figures.get(key)?.matters)) {
      continue;
    }

    if (was.length === 0 || is.length === 0) {
      // A new operation, or one gone, when every play agrees: told, but neither better nor worse
      if (was.length === before.length || is.length === after.length) {
        changes.push({
          key,
          name,
          kind,
          before: was.length > 0 ? median(was) : undefined,
          after: is.length > 0 ? median(is) : undefined,
          ratio: 0,
          noise: 0,
          verdict: was.length > 0 ? 'gone' : 'new',
        });
      }
      continue;
    }

    const scale = (value: number): number => Math.log(value + SOFTENED[kind]);
    const [a, b] = [was.map(scale), is.map(scale)];
    compared.push({
      key,
      name,
      kind,
      before: was,
      after: is,
      difference: mean(b) - mean(a),
      variance: (scatter(a) + scatter(b)) / Math.max(1, a.length + b.length - 2),
      unsure: mean([...old, ...young].map((one) => one.unsure)),
    });
  }

  const freedom = before.length + after.length - 2;
  // An even number, and rather too few than too many
  const judged = 2 * Math.floor((freedom + EXPECTED_WEIGHT) / 2);
  const measured = compared.map((one) => {
    const alike = compared.filter(({ kind }) => kind === one.kind);
    // From a play to another, luck apart
    const wavering =
      freedom === 0
        ? ASSUMED_NOISE ** 2
        : Math.max(
            0,
            median(alike.map(({ variance }) => variance)) / VARIANCE_MEDIAN -
              median(alike.map(({ unsure }) => unsure)),
          );
    const variance = Math.max(
      LEAST_NOISE ** 2,
      (EXPECTED_WEIGHT * (wavering + one.unsure) + freedom * one.variance) /
        (EXPECTED_WEIGHT + freedom),
    );
    const error = Math.sqrt(variance * (1 / one.before.length + 1 / one.after.length));
    return { ...one, error, chance: chanceOf(one.difference / error, judged) };
  });
  // The least likely is held to all the figures there are, the next to those left, until one fails (Holm)
  const chances = measured.map((one) => one.chance).sort((a, b) => a - b);
  const allowed = (rank: number): number => 1 / WRONG_ONCE_IN / Math.max(1, chances.length - rank);
  const failed = chances.findIndex((chance, i) => chance > allowed(i));
  const errors = errorsFor(allowed(failed < 0 ? chances.length : failed), judged);

  for (const one of measured) {
    const told = Math.max(Math.log(LEAST_RATIO), errors * one.error);
    const [was, is] = [median(one.before), median(one.after)];
    const apart =
      Math.max(...one.before) < Math.min(...one.after) ||
      Math.max(...one.after) < Math.min(...one.before);
    const moved = apart && Math.abs(one.difference) > told;

    changes.push({
      key: one.key,
      name: one.name,
      kind: one.kind,
      before: was,
      after: is,
      ratio: was > 0 ? is / was - 1 : is > 0 ? Infinity : 0,
      noise: Math.exp(told) - 1,
      verdict: moved ? (one.difference < 0 ? 'better' : 'worse') : 'same',
    });
  }

  const rank = ({ verdict }: Change): number =>
    ['worse', 'better', 'new', 'gone', 'same'].indexOf(verdict);
  // The size of a change on the scale it was judged on, a fall as large as the rise that undoes it
  const size = ({ before: was = 0, after: is = 0, kind }: Change): number =>
    Math.abs(Math.log((is + SOFTENED[kind]) / (was + SOFTENED[kind])));

  return {
    changes: changes.sort((a, b) => rank(a) - rank(b) || size(b) - size(a)),
    changed: changes.some(({ verdict }) => verdict === 'better' || verdict === 'worse'),
    guessed: freedom === 0,
    machine: MACHINE.filter((part) => machineOf(before, part) !== machineOf(after, part)),
    steps: { before: stepsOf(before), after: stepsOf(after) },
  };
}
