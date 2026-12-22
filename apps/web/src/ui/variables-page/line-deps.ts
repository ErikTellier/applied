// What a variables page's inspector reads off the lines (docs/specs/variables-pages.md, items 7, 8
// and 11), kept apart from its components so it is tested without a document: the lines a line
// depends on, given or calculated, and the values reached through those; the lines that read it;
// a formula cut into its text and its names, each name the line it is; the range "Try a range"
// starts with; the lines a value given is tried against; a curve's points scaled to its picture, or
// a test's cases read off it; and the page's tests checked ("Check this page").
import type { LineResult } from '../../api/lines.js';
import { withLocal } from '../../api/typed-numbers.js';
import type { Variable } from '../../api/variables.js';
import { piecesIn } from '../../board/formula-pieces.js';
import { nameOf } from '../../board/lines.js';

/** The lines of the project by id. */
export type LinesById = ReadonlyMap<number, Variable>;

/**
 * byId
 *
 * Args:    lines: every variable of the project
 * Returns: them by id
 */
export function byId(lines: readonly Variable[]): Map<number, Variable> {
  return new Map(lines.map((line) => [line.id, line]));
}

/** Whether a line is calculated by a formula, rather than given. */
const isFormula = (line: Variable): boolean => line.formula !== undefined;

/**
 * Depends
 *
 * Usage:  what a line depends on: each line its formula reads, given or a formula, then for each
 * formula read the values given it reaches, near or far ("Rf, C through fc").
 */
export interface Depends {
  direct: { id: number; given: boolean }[];
  through: { via: number; given: number[] }[];
}

/**
 * dependsOn
 *
 * Args:    line: the line inspected; lines: every line by id
 * Returns: what it depends on; a line deleted since is left out
 */
export function dependsOn(line: Variable, lines: LinesById): Depends {
  const direct: Depends['direct'] = [];
  const through: Depends['through'] = [];

  for (const id of line.reads ?? []) {
    const read = lines.get(id);

    if (!read) {
      continue;
    }

    const given = !isFormula(read);
    direct.push({ id, given });

    if (!given) {
      const behind = givenBehind(read, lines);

      if (behind.length > 0) {
        through.push({ via: id, given: behind });
      }
    }
  }

  return { direct, through };
}

/**
 * givenBehind
 *
 * Args:    line: a line; lines: every line by id
 * Returns: the values given (numbers, not formulas) it depends on, near or far, in the order met
 * Purpose: the values "Try a range" may draw a line against
 */
export function givenBehind(line: Variable, lines: LinesById): number[] {
  const seen = new Set<number>([line.id]);
  const given: number[] = [];
  const stack = [...(line.reads ?? [])].reverse();

  for (let id = stack.pop(); id !== undefined; id = stack.pop()) {
    if (seen.has(id)) {
      continue;
    }

    seen.add(id);
    const read = lines.get(id);

    if (!read) {
      continue;
    }

    if (isFormula(read)) {
      stack.push(...[...(read.reads ?? [])].reverse());
    } else if (read.kind === 'number') {
      given.push(id);
    }
  }

  return given;
}

/**
 * followersOf
 *
 * Args:    id: a value given; lines: every variable of the project
 * Returns: the numbers calculated by a formula and the tests that depend on it, near or far, the
 *          nearest first
 * Purpose: "Try a range" on a value given shows what follows it as the value goes through its range
 */
export function followersOf(id: number, lines: readonly Variable[]): number[] {
  const readers = new Map<number, number[]>();

  for (const line of lines) {
    for (const read of line.reads ?? []) {
      const list = readers.get(read) ?? [];
      list.push(line.id);
      readers.set(read, list);
    }
  }

  const known = byId(lines);
  const seen = new Set<number>([id]);
  const found: number[] = [];
  let wave = readers.get(id) ?? [];

  while (wave.length > 0) {
    const next: number[] = [];

    for (const reader of wave) {
      if (seen.has(reader)) {
        continue;
      }

      seen.add(reader);
      const line = known.get(reader);

      if (line && isFormula(line) && (line.kind === 'number' || line.kind === 'test')) {
        found.push(reader);
      }

      next.push(...(readers.get(reader) ?? []));
    }

    wave = next;
  }

  return found;
}

/**
 * readersOf
 *
 * Args:    id: a line; lines: every variable of the project
 * Returns: the lines whose formula reads it, by the page they are on (their home), pages in the
 *          order first met
 */
export function readersOf(
  id: number,
  lines: readonly Variable[],
): { home: number | undefined; lines: Variable[] }[] {
  const pages = new Map<number | undefined, Variable[]>();

  for (const line of lines) {
    if (line.reads?.includes(id)) {
      const list = pages.get(line.home) ?? [];
      list.push(line);
      pages.set(line.home, list);
    }
  }

  return [...pages].map(([home, readers]) => ({ home, lines: readers }));
}

/**
 * FormulaPart
 *
 * Usage:  a piece of a formula as shown: plain text, or a name and the line it is (undefined when
 * no line it reads has that name: a name not made yet, a function, a constant).
 */
export interface FormulaPart {
  text: string;
  name: boolean;
  id?: number;
}

// A name as formulas write it: letters, digits, "_", a dotted path, or quoted as 'gap-small'
// (a doubled quote is a quote of the name; a quote after a letter, a digit, "_" or another quote is a derivative's
// prime and opens none, as in quotes.ts)
const NAME =
  /(?<![\p{L}\p{N}_'])'(?:[^']|'')+'(?:\.'(?:[^']|'')+'|\.[\p{L}_][\p{L}\p{N}_]*)*|[\p{L}_][\p{L}\p{N}_]*(?:\.(?:[\p{L}_][\p{L}\p{N}_]*|'(?:[^']|'')+'))*/gu;

// A part of a dotted name without its quotes
const bare = (part: string): string =>
  part.startsWith("'") && part.endsWith("'") ? part.slice(1, -1).replaceAll("''", "'") : part;

// The parts of a dotted name, a quoted part kept whole
function partsOf(name: string): string[] {
  return name.match(/'(?:[^']|'')+'|[^.]+/gu)?.map(bare) ?? [name];
}

/**
 * formulaParts
 *
 * Args:    line: a line with a formula; lines: every line by id
 * Returns: its formula cut into text and names, each name matched to one of the lines it reads:
 *          by its last part, and when several have that name, by the section or page it gives
 */
export function formulaParts(line: Variable, lines: LinesById): FormulaPart[] {
  // As its field shows it, a value without a name by what it shows
  const typed = line.typed?.replace(/^=\s*/u, '') ?? line.formula ?? '';
  const parts: FormulaPart[] = [];
  let at = 0;

  for (const { start, end, id, shown } of piecesIn(typed)) {
    parts.push(...wordsOf(typed.slice(at, start), line, lines), { text: shown, name: true, id });
    at = end;

    // The primes of a function written as a piece open no name after it
    const primes = /^'+/u.exec(typed.slice(end))?.[0];

    if (primes !== undefined) {
      parts.push({ text: primes, name: false });
      at += primes.length;
    }
  }

  return [...parts, ...wordsOf(typed.slice(at), line, lines)];
}

// The text and the names of a formula's part without pieces
function wordsOf(text: string, line: Variable, lines: LinesById): FormulaPart[] {
  const reads = (line.reads ?? []).flatMap((id) => {
    const read = lines.get(id);
    return read ? [read] : [];
  });
  const parts: FormulaPart[] = [];
  let at = 0;

  for (const found of text.matchAll(NAME)) {
    const start = found.index;

    // A unit or an exponent's letter glued to a number ("2e3", "10 nF") stays text
    if (start > 0 && /[\p{N}]/u.test(text[start - 1] ?? '')) {
      continue;
    }

    if (start > at) {
      parts.push({ text: text.slice(at, start), name: false });
    }

    const name = found[0];
    const spelled = partsOf(name);
    const own = spelled[spelled.length - 1];
    const matching = reads.filter((read) => nameOf(read) === own);
    const place = spelled.slice(0, -1);
    const read =
      matching.length > 1 && place.length > 0
        ? (matching.find((candidate) =>
            place.every((part) => candidate.name.split('/').slice(0, -1).includes(part)),
          ) ?? matching[0])
        : matching[0];
    // A unit after a number ("10 nF") is no name
    const unit = !read && /[\p{N}]\s+$/u.test(text.slice(0, start));
    parts.push(read ? { text: name, name: true, id: read.id } : { text: name, name: !unit });
    at = start + name.length;
  }

  if (at < text.length) {
    parts.push({ text: text.slice(at), name: false });
  }

  return parts;
}

/**
 * Range
 *
 * Usage:  the values "Try a range" goes through, in the value's unit.
 */
export interface Range {
  from: number;
  to: number;
}

/**
 * defaultRange
 *
 * Args:    value: where the value stands now
 * Returns: a range around it: a tenth to ten times for a positive value (a resistor, a length),
 *          the same on the other side for a negative one, and -1 to 1 for zero
 */
export function defaultRange(value: number): Range {
  if (!Number.isFinite(value) || value === 0) {
    return { from: -1, to: 1 };
  }

  return value > 0 ? { from: value / 10, to: value * 10 } : { from: value * 10, to: value / 10 };
}

/**
 * wholeCases
 *
 * Args:    range: the values a test is tried over; count: how many cases at most
 * Returns: the range and the count that make every case a whole number: a step of whole numbers,
 *          as many cases as fit from the range's start without passing its end
 * Purpose: a count such as N in `n = 0..N` is a whole number; tried at N = 15.1, the test cannot
 *          be calculated, and a grid of such cases says nothing of where it fails.
 */
export function wholeCases(range: Range, count: number): { range: Range; count: number } {
  const from = Math.ceil(range.from);
  const to = Math.floor(range.to);

  if (!(to > from) || count < 2) {
    return { range: { from, to: Math.max(from, to) }, count: 1 };
  }

  const step = Math.max(1, Math.ceil((to - from) / (count - 1)));
  const cases = Math.floor((to - from) / step) + 1;

  return { range: { from, to: from + step * (cases - 1) }, count: cases };
}

/**
 * sliderStep
 *
 * Args:    range: the slider's
 * Returns: a step that gives about 200 positions, rounded to one significant figure
 */
export function sliderStep(range: Range): number {
  const raw = Math.abs(range.to - range.from) / 200;

  if (!(raw > 0)) {
    return 1;
  }

  const power = 10 ** Math.floor(Math.log10(raw));
  return Number((Math.round(raw / power) * power).toPrecision(1));
}

/** A curve's point: [value, result, limit], null where there is none. */
export type CurvePoint = readonly [number, number | null, number | null];

/**
 * Plot
 *
 * Usage:  a curve drawn in a width × height picture with a margin top and bottom: its polyline's
 * points, the limit's (empty without one), and the bounds of the values and results it shows.
 */
export interface Plot {
  line: string;
  limit: string;
  first: number;
  last: number;
  low: number;
  high: number;
  width: number;
  height: number;
  pad: number;
}

/**
 * plotCurve
 *
 * Args:    points: the curve's; width, height: the picture's; pad: its margin top and bottom
 * Returns: the plot, its y range taken from the results and the limit together, so that both show
 */
export function plotCurve(
  points: readonly CurvePoint[],
  width: number,
  height: number,
  pad = 6,
): Plot {
  let low = Infinity;
  let high = -Infinity;

  for (const [, y, limit] of points) {
    for (const value of [y, limit]) {
      if (value !== null && Number.isFinite(value)) {
        low = Math.min(low, value);
        high = Math.max(high, value);
      }
    }
  }

  const first = points[0]?.[0] ?? 0;
  const last = points[points.length - 1]?.[0] ?? 1;

  if (!Number.isFinite(low)) {
    return { line: '', limit: '', first, last, low: 0, high: 0, width, height, pad };
  }

  if (high === low) {
    high += 1;
    low -= 1;
  }

  const plot: Plot = { line: '', limit: '', first, last, low, high, width, height, pad };
  const join = (index: 1 | 2): string =>
    points
      .flatMap((point) => {
        const value = point[index];
        return value === null || !Number.isFinite(value)
          ? []
          : [`${xOf(plot, point[0]).toFixed(1)},${yOf(plot, value).toFixed(1)}`];
      })
      .join(' ');
  plot.line = join(1);
  plot.limit = join(2);

  return plot;
}

/** A value's place across a plot. */
const xOf = (plot: Plot, x: number): number =>
  ((x - plot.first) / (plot.last - plot.first || 1)) * plot.width;

/** A result's place down a plot. */
const yOf = (plot: Plot, y: number): number =>
  plot.pad + (1 - (y - plot.low) / (plot.high - plot.low || 1)) * (plot.height - 2 * plot.pad);

/**
 * pointAt
 *
 * Args:    plot: the curve's; points: its points; at: where the value stands
 * Returns: the point of the curve there, its result read off the nearest point; undefined out of
 *          the range or where there is no result
 * Purpose: called at each step of the slider: it makes one small object, nothing more
 */
export function pointAt(
  plot: Plot,
  points: readonly CurvePoint[],
  at: number | null,
): { x: number; y: number } | undefined {
  if (
    at === null ||
    points.length === 0 ||
    at < Math.min(plot.first, plot.last) ||
    at > Math.max(plot.first, plot.last)
  ) {
    return undefined;
  }

  let nearest: CurvePoint | undefined;

  for (const candidate of points) {
    if (!nearest || Math.abs(candidate[0] - at) < Math.abs(nearest[0] - at)) {
      nearest = candidate;
    }
  }

  const y = nearest?.[1] ?? null;
  return y === null ? undefined : { x: xOf(plot, at), y: yOf(plot, y) };
}

/**
 * shown
 *
 * Args:    value: a number; unit: its unit, "" for none
 * Returns: it written for a person, four significant figures at most: "4.7 kΩ"
 */
export function shown(value: number, unit: string): string {
  const number = Number.isFinite(value) ? withLocal(String(Number(value.toPrecision(4)))) : '?';
  return unit ? `${number} ${unit}` : number;
}

/**
 * TriedCases
 *
 * Usage:  a test tried over a range of one of its values: each value tried and whether the test
 * holds there (null where it cannot be calculated), how many are false, the first value where it is
 * false, and how many cannot be calculated.
 */
export interface TriedCases {
  cases: { at: number; holds: boolean | null }[];
  failing: number;
  first?: number;
  unknown: number;
}

/**
 * triedCases
 *
 * Args:    points: a test's curve, its values first; holds: whether it holds at each
 * Returns: its cases; a case that cannot be calculated is counted apart, never as false, so that
 *          "the first at" names a value where the test is false indeed
 */
export function triedCases(
  points: readonly (readonly [number, ...unknown[]])[],
  holds: readonly (boolean | null)[],
): TriedCases {
  const cases = points.map((point, at) => ({ at: point[0], holds: holds[at] ?? null }));
  const failed = cases.filter((tried) => tried.holds === false);
  const unknown = cases.filter((tried) => tried.holds === null).length;
  const first = failed[0];

  return first
    ? { cases, failing: failed.length, first: first.at, unknown }
    : { cases, failing: 0, unknown };
}

/**
 * Failing
 *
 * Usage:  a test of a page that does not hold, and why in words: "False", "False from n = 40",
 * "12 of 100 cases false", or the words of the fault that keeps it from being calculated.
 */
interface Failing {
  line: Variable;
  why: string;
}

/**
 * PageCheck
 *
 * Usage:  "Check this page": how many tests the page holds, and those that do not hold, in the
 * page's order.
 */
export interface PageCheck {
  tests: number;
  failing: Failing[];
}

/**
 * checkPage
 *
 * Args:    lines: the page's lines, in the page's order; results: results that stand in for some
 *          (a trial being dragged), by id
 * Returns: its tests counted, and those that are false or cannot be calculated
 * Purpose: every test of the page run at once, so that a design system or a set of theorems is
 *          checked in one press (the design's page); each line's result is the server's, which every
 *          change calculates again, so the check reads them rather than asks again
 */
export function checkPage(
  lines: readonly Variable[],
  results?: ReadonlyMap<number, LineResult>,
): PageCheck {
  const failing: Failing[] = [];
  let tests = 0;

  for (const line of lines) {
    if (line.kind !== 'test') {
      continue;
    }

    tests += 1;
    const why = failingWords(results?.get(line.id) ?? line.result);

    if (why !== undefined) {
      failing.push({ line, why });
    }
  }

  return { tests, failing };
}

// Why a test's result does not hold, undefined when it does
function failingWords(result: LineResult | undefined): string | undefined {
  if (!result) {
    return 'Not calculated yet';
  }

  if (result.error !== undefined) {
    return result.error;
  }

  if (result.test !== false) {
    return undefined;
  }

  if (result.cases !== undefined && result.fails !== undefined && result.fails.length > 0) {
    const letter = result.letter ?? 'n';
    const first = result.first ?? result.fails[0];
    return result.fails.length === 1
      ? `False at ${letter} = ${String(first)}`
      : `${String(result.fails.length)} of ${String(result.cases)} cases false, from ${letter} = ${String(first)}`;
  }

  return 'False';
}
