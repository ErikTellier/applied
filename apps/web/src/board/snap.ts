// Alignment guides (docs/specs/snap-guides.md): the edges and centres of the bricks around a
// gesture, read once into sorted lines; a moved box, or the sides a handle moves, snapped onto
// the nearest line of each axis within the reach; the guides showing each alignment, from the
// box to every brick on the line. On a page that snaps to its grid (docs/specs/page-settings.md),
// a side no neighbour's line is nearer to lands on the grid, whatever the reach. Pure functions, in
// board units: the selection applies them,
// the overlay draws the guides.
import { MAX_BRICK_SIDE, MIN_HAND_SIDE } from '@applied/contracts/brick';
import { BOARD_EXTENT } from '@applied/contracts/change';
import type { SnapGrid } from './page-look.js';
import type { Rect } from './rect.js';

/** How near a line, in screen pixels, a box snaps to it. */
export const SNAP_PX = 6;

/** The most neighbours a gesture snaps to: with more on the screen, none. */
export const MAX_SNAP_NEIGHBOURS = 5_000;

/** The guides' colour. */
export const GUIDE_COLOR = 0xe5484d;

// Two lines closer than this, in board units, are the same
const SAME = 1e-6;

/**
 * SnapAxis
 *
 * Usage:  the lines of one axis (x: left edges, centres, right edges; y: tops, middles,
 *         bottoms), sorted, each with the ends of the bricks on it along the other axis.
 * Fields:
 *   - at:   the lines, sorted, each once
 *   - ends: for each line, the ends of its bricks: [from, to, from, to, …]
 */
export interface SnapAxis {
  at: Float64Array;
  ends: number[][];
}

export interface SnapLines {
  x: SnapAxis;
  y: SnapAxis;
}

/**
 * Guide
 *
 * Usage:  a line showing an alignment, in board units.
 * Fields:
 *   - axis:  'x' for a vertical line (an x shared), 'y' for a horizontal one
 *   - at:    where it lies on that axis
 *   - from, to: its ends along the other axis
 *   - marks: the ends of every brick on it, the box's included, along the other axis
 */
export interface Guide {
  axis: 'x' | 'y';
  at: number;
  from: number;
  to: number;
  marks: number[];
}

/**
 * snapLines
 *
 * Args:    bricks: the neighbours' rectangles
 * Returns: their lines in x and in y, sorted, a line shared by several bricks holding the ends
 * of each
 */
export function snapLines(bricks: readonly Rect[]): SnapLines {
  return {
    x: axisOf(
      bricks,
      (r) => [r.minX, (r.minX + r.maxX) / 2, r.maxX],
      (r) => [r.minY, r.maxY],
    ),
    y: axisOf(
      bricks,
      (r) => [r.minY, (r.minY + r.maxY) / 2, r.maxY],
      (r) => [r.minX, r.maxX],
    ),
  };
}

/** No neighbour: nothing to snap to. */
export const NO_LINES: SnapLines = {
  x: { at: new Float64Array(0), ends: [] },
  y: { at: new Float64Array(0), ends: [] },
};

/**
 * withGuides
 *
 * Args:    lines: the neighbours'; guides: the page's guides on the board's plane, down (x) and
 *          across (y), none when the rulers are off (docs/specs/variables-and-prefabs.md, item 8)
 * Returns: the lines with each guide among them, as a line of no brick: a box snaps to it as to a
 *          neighbour's edge, its alignment shown along the box alone
 */
export function withGuides(
  lines: SnapLines,
  guides: { readonly x: readonly number[]; readonly y: readonly number[] } | undefined,
): SnapLines {
  if (!guides || (guides.x.length === 0 && guides.y.length === 0)) {
    return lines;
  }

  return { x: axisWith(lines.x, guides.x), y: axisWith(lines.y, guides.y) };
}

// An axis with places added, kept sorted, a place already there kept once
function axisWith(axis: SnapAxis, places: readonly number[]): SnapAxis {
  if (places.length === 0) {
    return axis;
  }

  const all = [
    ...Array.from(axis.at, (at, i) => ({ at, ends: axis.ends[i] ?? [] })),
    ...places.map((at) => ({ at, ends: [] as number[] })),
  ].sort((a, b) => a.at - b.at);
  const at: number[] = [];
  const ends: number[][] = [];

  for (const line of all) {
    const last = at.length - 1;

    if (last >= 0 && Math.abs(line.at - (at[last] ?? 0)) < SAME) {
      ends[last]?.push(...line.ends);
    } else {
      at.push(line.at);
      ends.push([...line.ends]);
    }
  }

  return { at: Float64Array.from(at), ends };
}

/**
 * snapMove
 *
 * Args:    box: the moved box (a brick, or the common frame of several) where the pointer puts
 *          it; lines: the neighbours'; reach: how near a line it snaps, in board units; grid: the
 *          page's, when it snaps to it
 * Returns: the offset snapping it, the nearest line of each axis apart (any of its three lines
 * to any of a neighbour's three), or its left or top side onto the grid when that is nearer, and
 * the guides of every line of the box then on a line
 */
export function snapMove(
  box: Rect,
  lines: SnapLines,
  reach: number,
  grid?: SnapGrid,
): { dx: number; dy: number; guides: Guide[] } {
  let dx = nearest(lines.x, xLines(box), reach);
  let dy = nearest(lines.y, yLines(box), reach);

  if (grid) {
    dx = nearer(dx, onGrid(box.minX, grid.x, grid.step) - box.minX);
    dy = nearer(dy, onGrid(box.minY, grid.y, grid.step) - box.minY);
  }

  const moved = shifted(box, dx, dy);
  const guides = [
    ...(dx === undefined ? [] : guidesOf(lines.x, 'x', xLines(moved), [moved.minY, moved.maxY])),
    ...(dy === undefined ? [] : guidesOf(lines.y, 'y', yLines(moved), [moved.minX, moved.maxX])),
  ];

  return { dx: dx ?? 0, dy: dy ?? 0, guides };
}

/**
 * snapResize
 *
 * Args:    rect: the brick where a handle puts it; handle: the sides it moves (n, s, e, w);
 *          lines: the neighbours'; reach: in board units; grid: the page's, when it snaps to it;
 *          least: the smallest side a snap may give
 * Returns: the rectangle, each side moved snapped onto the nearest line within the reach, or onto
 * the grid when that is nearer (a step further when the brick would be too small), the
 * opposite sides in place, a side kept where it was when the snap would take the brick past
 * its limits; the guides of the sides snapped
 */
export function snapResize(
  rect: Rect,
  handle: string,
  lines: SnapLines,
  reach: number,
  grid?: SnapGrid,
  least = MIN_HAND_SIDE,
): { rect: Rect; guides: Guide[] } {
  const next = { ...rect };
  const guides: Guide[] = [];
  const sides: ['x' | 'y', 'minX' | 'maxX' | 'minY' | 'maxY'][] = [];

  if (handle.includes('w')) sides.push(['x', 'minX']);
  if (handle.includes('e')) sides.push(['x', 'maxX']);
  if (handle.includes('n')) sides.push(['y', 'minY']);
  if (handle.includes('s')) sides.push(['y', 'maxY']);

  for (const [axis, side] of sides) {
    const byLine = nearest(lines[axis], [rect[side]], reach);
    let byGrid: number | undefined;

    if (grid) {
      const opposite =
        side === 'minX'
          ? next.maxX
          : side === 'maxX'
            ? next.minX
            : side === 'minY'
              ? next.maxY
              : next.minY;
      byGrid = gridSide(rect[side], opposite, axis === 'x' ? grid.x : grid.y, grid.step, least);
      byGrid -= rect[side];
    }

    const delta = byGrid === undefined ? byLine : nearer(byLine, byGrid);

    if (delta === undefined) {
      continue;
    }

    const tried = { ...next, [side]: rect[side] + delta };
    const size = axis === 'x' ? tried.maxX - tried.minX : tried.maxY - tried.minY;
    const corner = axis === 'x' ? tried.minX : tried.minY;

    if (size < least || size > MAX_BRICK_SIDE || corner < -BOARD_EXTENT) {
      continue;
    }

    next[side] = tried[side];
    const across: [number, number] = axis === 'x' ? [next.minY, next.maxY] : [next.minX, next.maxX];
    guides.push(...guidesOf(lines[axis], axis, [next[side]], across));
  }

  return { rect: next, guides };
}

/**
 * onGrid
 *
 * Args:    at: a place on an axis; origin, step: the grid's on it
 * Returns: the grid's line nearest it
 */
export function onGrid(at: number, origin: number, step: number): number {
  return Math.round((at - origin) / step) * step + origin;
}

/**
 * gridSide
 *
 * Args:    at: where a side is put; opposite: the side facing it, in place; origin, step: the
 *          grid's on that axis; least: the smallest size
 * Returns: the grid's line nearest it that leaves a size from `least` to MAX_BRICK_SIDE, on the
 *          side of `opposite` it is on
 */
export function gridSide(
  at: number,
  opposite: number,
  origin: number,
  step: number,
  least: number,
): number {
  const after = at >= opposite;
  const line = onGrid(at, origin, step);
  const size = after ? line - opposite : opposite - line;

  if (size < least) {
    return after
      ? Math.ceil((opposite + least - origin) / step) * step + origin
      : Math.floor((opposite - least - origin) / step) * step + origin;
  }

  if (size > MAX_BRICK_SIDE) {
    return after
      ? Math.floor((opposite + MAX_BRICK_SIDE - origin) / step) * step + origin
      : Math.ceil((opposite - MAX_BRICK_SIDE - origin) / step) * step + origin;
  }

  return line;
}

// The offset to a neighbour's line, unless the grid's is nearer
function nearer(byLine: number | undefined, byGrid: number): number {
  return byLine !== undefined && Math.abs(byLine) <= Math.abs(byGrid) ? byLine : byGrid;
}

// The lines of an axis: every brick's three, sorted, those of several bricks merged
function axisOf(
  bricks: readonly Rect[],
  linesOf: (rect: Rect) => number[],
  endsOf: (rect: Rect) => number[],
): SnapAxis {
  const all = bricks.flatMap((rect) => {
    const ends = endsOf(rect);
    return linesOf(rect).map((at) => ({ at, ends }));
  });
  all.sort((a, b) => a.at - b.at);
  const at: number[] = [];
  const ends: number[][] = [];

  for (const line of all) {
    const last = at.length - 1;

    if (last >= 0 && Math.abs(line.at - (at[last] ?? 0)) < SAME) {
      ends[last]?.push(...line.ends);
    } else {
      at.push(line.at);
      ends.push([...line.ends]);
    }
  }

  return { at: Float64Array.from(at), ends };
}

// The offset bringing the nearest of a box's lines onto a line within the reach, if any
function nearest(axis: SnapAxis, own: readonly number[], reach: number): number | undefined {
  let best: number | undefined;

  for (const value of own) {
    const index = closest(axis.at, value);

    if (index < 0) {
      continue;
    }

    const delta = (axis.at[index] ?? 0) - value;

    if (Math.abs(delta) <= reach && (best === undefined || Math.abs(delta) < Math.abs(best))) {
      best = delta;
    }
  }

  return best;
}

// The index of the line nearest a value, by binary search; -1 when there is none
function closest(at: Float64Array, value: number): number {
  if (at.length === 0) {
    return -1;
  }

  let low = 0;
  let high = at.length - 1;

  while (low < high) {
    const middle = (low + high) >> 1;

    if ((at[middle] ?? 0) < value) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  // low: the first line at or past the value; the one before may be nearer
  const before = low - 1;
  return before >= 0 && value - (at[before] ?? 0) <= (at[low] ?? 0) - value ? before : low;
}

// The guides of a box's lines lying on a line: from the box to every brick on it
function guidesOf(
  axis: SnapAxis,
  name: 'x' | 'y',
  own: readonly number[],
  across: readonly [number, number] | number[],
): Guide[] {
  const guides: Guide[] = [];

  for (const value of own) {
    const index = closest(axis.at, value);
    const at = axis.at[index];

    if (at === undefined || Math.abs(at - value) >= SAME || guides.some((g) => g.at === at)) {
      continue;
    }

    const marks = [...across, ...(axis.ends[index] ?? [])];
    guides.push({ axis: name, at, from: Math.min(...marks), to: Math.max(...marks), marks });
  }

  return guides;
}

const xLines = (box: Rect): number[] => [box.minX, (box.minX + box.maxX) / 2, box.maxX];
const yLines = (box: Rect): number[] => [box.minY, (box.minY + box.maxY) / 2, box.maxY];

const shifted = (box: Rect, dx = 0, dy = 0): Rect => ({
  minX: box.minX + dx,
  minY: box.minY + dy,
  maxX: box.maxX + dx,
  maxY: box.maxY + dy,
});
