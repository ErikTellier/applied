// Tidy up (docs/specs/one-simple-app.md, item 30): several objects put in rows and columns at one gap,
// each moved as little as it can. Beside align.ts, whose objects and moves it takes: a group or a frame
// is one object, a locked one is left where it is. A pure function of the objects' boxes, loaded on
// its first use; the engine makes its moves one step of the history.
import type { AlignUnit, Shift } from './align.js';

/** The gap used when the objects leave none between them. */
const USUAL_GAP = 24;

// How much of the smaller of two objects must lie beside the other for them to share a row or a column
const SHARED = 0.5;

// An object along one axis: its place in the list, its start and its size
interface Span {
  index: number;
  start: number;
  size: number;
}

// A row or a column: its objects, whether they are lined up on their middles rather than on their
// starts, where it starts and its size
interface Line {
  spans: Span[];
  middle: boolean;
  start: number;
  size: number;
}

/**
 * tidyShifts
 *
 * Args:    units: the selection's objects
 * Returns: each object's move, in the units' order: rows found by what lies side by side, read from
 *          the top and from the left; their columns kept when each has its own place in one, the rows
 *          only spaced out otherwise. The gap is the usual one between the objects as they are, the same
 *          across and down. None for a fixed object, and none at all with fewer than two that move
 */
export function tidyShifts(units: readonly AlignUnit[]): Shift[] {
  const shifts = units.map(() => ({ dx: 0, dy: 0 }));
  const movable = units.flatMap(({ box, fixed }, index) => (fixed ? [] : [{ index, box }]));

  if (movable.length < 2) {
    return shifts;
  }

  const across = movable.map(({ index, box }): Span => ({
    index,
    start: box.minX,
    size: box.maxX - box.minX,
  }));
  const down = movable.map(({ index, box }): Span => ({
    index,
    start: box.minY,
    size: box.maxY - box.minY,
  }));
  const rows = linesOf(down);
  const columns = linesOf(across);
  const rowOf = placeOf(rows);
  const columnOf = placeOf(columns);
  const cells = new Set(
    movable.map(({ index }) => `${String(rowOf.get(index))} ${String(columnOf.get(index))}`),
  );
  const grid = cells.size === movable.length;
  // The rows' objects from the left, for rows that share no columns
  const flows = rows.map((_, row) =>
    across.filter(({ index }) => rowOf.get(index) === row).toSorted((a, b) => a.start - b.start),
  );
  const gaps = [
    ...between(rows),
    ...(grid ? between(columns) : flows.flatMap((flow) => between(flow))),
  ].filter((gap) => gap > 0);
  const gap = gaps.length > 0 ? Math.max(1, Math.round(median(gaps))) : USUAL_GAP;

  const downTo = placed(rows, gap);
  const acrossTo = grid ? placed(columns, gap) : flowed(flows, gap);

  for (const [spans, to, axis] of [
    [across, acrossTo, 'dx'],
    [down, downTo, 'dy'],
  ] as const) {
    // The whole put back where most of it was, so what was tidy already does not move
    const back = median(spans.map(({ index, start }) => start - (to.get(index) ?? 0)));

    for (const { index, start } of spans) {
      const shift = shifts[index];

      if (shift) {
        shift[axis] = (to.get(index) ?? 0) + back - start;
      }
    }
  }

  return shifts;
}

// The objects that share a line, in their order along the axis: each joins the first line whose first
// object it lies beside for half of the smaller one at least
function linesOf(spans: readonly Span[]): Line[] {
  const lines: Span[][] = [];

  for (const span of spans.toSorted((a, b) => a.start - b.start || a.index - b.index)) {
    const line = lines.find(([first]) => first !== undefined && beside(first, span));

    if (line) {
      line.push(span);
    } else {
      lines.push([span]);
    }
  }

  return lines.map(lineOf).toSorted((a, b) => a.start - b.start);
}

// Whether two objects lie side by side
function beside(a: Span, b: Span): boolean {
  const shared = Math.min(a.start + a.size, b.start + b.size) - Math.max(a.start, b.start);
  return shared > 0 && shared >= SHARED * Math.min(a.size, b.size);
}

// A line of these objects, lined up on their starts or on their middles, whichever moves them less
function lineOf(spans: Span[]): Line {
  const size = Math.max(...spans.map((span) => span.size));
  const starts = spans.map((span) => span.start);
  const middles = spans.map((span) => span.start + span.size / 2);
  const start = median(starts);
  const middle = median(middles);
  const byMiddle = away(middles, middle) < away(starts, start);
  return { spans, middle: byMiddle, start: byMiddle ? middle - size / 2 : start, size };
}

// How far places are from one, in all
function away(places: readonly number[], from: number): number {
  return places.reduce((sum, place) => sum + Math.abs(place - from), 0);
}

// The gaps between one and the next
function between(ones: readonly { start: number; size: number }[]): number[] {
  return ones.slice(1).map((one, i) => one.start - (ones[i]?.start ?? 0) - (ones[i]?.size ?? 0));
}

// Which line each object is in
function placeOf(lines: readonly Line[]): Map<number, number> {
  return new Map(lines.flatMap((line, i) => line.spans.map(({ index }) => [index, i] as const)));
}

// Where each object goes, the lines one after the other from zero
function placed(lines: readonly Line[], gap: number): Map<number, number> {
  const to = new Map<number, number>();
  let at = 0;

  for (const line of lines) {
    for (const { index, size } of line.spans) {
      to.set(index, line.middle ? at + (line.size - size) / 2 : at);
    }

    at += line.size + gap;
  }

  return to;
}

// Where each object goes in rows that share no columns: one after the other, each row from zero
function flowed(flows: readonly (readonly Span[])[], gap: number): Map<number, number> {
  const to = new Map<number, number>();

  for (const flow of flows) {
    let at = 0;

    for (const { index, size } of flow) {
      to.set(index, at);
      at += size + gap;
    }
  }

  return to;
}

// The middle one of several numbers, the lower of the two middle ones for an even count
function median(numbers: readonly number[]): number {
  return numbers.toSorted((a, b) => a - b)[Math.floor((numbers.length - 1) / 2)] ?? 0;
}
