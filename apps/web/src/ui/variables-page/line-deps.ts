// What a variables page's inspector reads off the lines (docs/specs/variables-pages.md, items 7, 8
// and 11), kept apart from its components so it is tested without a document: the lines a line
// depends on, given or calculated, and the values reached through those; the lines that read it;
// a formula cut into its text and its names, each name the line it is; the range "Try a range"
// starts with; and a curve's points scaled to its picture.
import type { Variable } from '../../api/variables.js';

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
export const isFormula = (line: Variable): boolean => line.formula !== undefined;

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
const NAME =
  /'[^']+'(?:\.'[^']+'|\.[\p{L}_][\p{L}\p{N}_]*)*|[\p{L}_][\p{L}\p{N}_]*(?:\.(?:[\p{L}_][\p{L}\p{N}_]*|'[^']+'))*/gu;

// A part of a dotted name without its quotes
const bare = (part: string): string =>
  part.startsWith("'") && part.endsWith("'") ? part.slice(1, -1) : part;

// The parts of a dotted name, a quoted part kept whole
function partsOf(name: string): string[] {
  return name.match(/'[^']+'|[^.]+/gu)?.map(bare) ?? [name];
}

/**
 * formulaParts
 *
 * Args:    line: a line with a formula; lines: every line by id
 * Returns: its formula cut into text and names, each name matched to one of the lines it reads:
 *          by its last part, and when several have that name, by the section or page it gives
 */
export function formulaParts(line: Variable, lines: LinesById): FormulaPart[] {
  const text = line.formula ?? '';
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
    const matching = reads.filter((read) => (read.line ?? read.name) === own);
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
export const xOf = (plot: Plot, x: number): number =>
  ((x - plot.first) / (plot.last - plot.first || 1)) * plot.width;

/** A result's place down a plot. */
export const yOf = (plot: Plot, y: number): number =>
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
  const number = Number.isFinite(value) ? String(Number(value.toPrecision(4))) : '?';
  return unit ? `${number} ${unit}` : number;
}
