// The distances Alt shows from what is selected to the object under the pointer
// (docs/specs/variables-and-prefabs.md, item 6): the gap on each side where the two boxes do not
// overlap, or, when one holds the other, the inset on each of its four sides. Pure functions in
// board units: the selection reads them on hover, the overlay draws them as guides with their
// lengths.
import type { Rect } from './rect.js';

/**
 * Distance
 *
 * Usage:  one length to show, as a line along an axis between two places.
 * Fields:
 *   - axis:  'x' for a horizontal line (a gap across), 'y' for a vertical one
 *   - at:    where the line lies on the other axis (y for 'x', x for 'y')
 *   - from, to: its ends along its axis, from < to
 */
export interface Distance {
  axis: 'x' | 'y';
  at: number;
  from: number;
  to: number;
}

// Whether `outer` holds `inner` whole, edges shared included
const holds = (outer: Rect, inner: Rect): boolean =>
  inner.minX >= outer.minX &&
  inner.maxX <= outer.maxX &&
  inner.minY >= outer.minY &&
  inner.maxY <= outer.maxY;

// The middle of the range two spans share, or of the first span when they share none
const shared = (aMin: number, aMax: number, bMin: number, bMax: number): number => {
  const min = Math.max(aMin, bMin);
  const max = Math.min(aMax, bMax);
  return min <= max ? (min + max) / 2 : (aMin + aMax) / 2;
};

/**
 * distancesBetween
 *
 * Args:    a: the box of what is selected; b: the box of the object under the pointer
 * Returns: the lines to show: when one box holds the other, the four insets of the inner one, at
 *          its middle; otherwise the gap on each axis where they do not overlap, in the middle of
 *          what they share across (else of `a`). None of zero length.
 */
export function distancesBetween(a: Rect, b: Rect): Distance[] {
  const found: Distance[] = [];
  const add = (axis: 'x' | 'y', at: number, from: number, to: number): void => {
    if (to - from > 0) {
      found.push({ axis, at, from, to });
    }
  };

  const inner = holds(b, a) ? a : holds(a, b) ? b : undefined;
  const outer = inner === a ? b : a;

  if (inner) {
    const midX = (inner.minX + inner.maxX) / 2;
    const midY = (inner.minY + inner.maxY) / 2;
    add('x', midY, outer.minX, inner.minX);
    add('x', midY, inner.maxX, outer.maxX);
    add('y', midX, outer.minY, inner.minY);
    add('y', midX, inner.maxY, outer.maxY);
    return found;
  }

  const acrossY = shared(a.minY, a.maxY, b.minY, b.maxY);
  const acrossX = shared(a.minX, a.maxX, b.minX, b.maxX);

  if (b.minX >= a.maxX) {
    add('x', acrossY, a.maxX, b.minX);
  } else if (b.maxX <= a.minX) {
    add('x', acrossY, b.maxX, a.minX);
  }

  if (b.minY >= a.maxY) {
    add('y', acrossX, a.maxY, b.minY);
  } else if (b.maxY <= a.minY) {
    add('y', acrossX, b.maxY, a.minY);
  }

  return found;
}
