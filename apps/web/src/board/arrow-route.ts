// The route of an arrow (docs/specs/arrows.md, Key functionality 6): an orthogonal polyline from
// one end to the other, computed from the ends alone, never stored. An anchored end is left
// perpendicular to its side for STUB units at least; the route takes the fewest bends (with the
// length, a bend costing BEND_COST) among a handful of candidates (an L, or a Z through a middle
// or around the bricks), never crossing its own two bricks nor turning back into them. Pure and
// allocation free: the ends are read from kept objects, the route written into a kept array, so
// a drag reroutes every frame. Also here: an anchor's place on a brick, and the anchor nearest a
// point.
import { SIDE_E, SIDE_N, SIDE_S, SIDE_W } from '@applied/contracts/arrow';

/** How far an anchored end's route goes straight out of its side, in board units. */
export const STUB = 16;

/** What a bend costs against the length, in board units: a route one bend shorter wins unless it
 * is longer by more than this. */
export const BEND_COST = 40;

/** The most points a route has: the ends, their stubs, and three bends between. */
export const MAX_ROUTE_POINTS = 8;

/** A free end's side. */
export const FREE = -1;

/**
 * RouteEnd
 *
 * Usage:  one end of a route, kept by the caller and written in place: its place (x, y), its
 * side (SIDE_N to SIDE_W, or FREE), and for an anchored end its brick's rectangle (left, top,
 * width, height).
 */
export interface RouteEnd {
  x: number;
  y: number;
  side: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * routeEnd
 *
 * Returns: a free end at the origin, to keep and write in place
 */
export function routeEnd(): RouteEnd {
  return { x: 0, y: 0, side: FREE, left: 0, top: 0, width: 0, height: 0 };
}

/**
 * anchorEnd
 *
 * Args:
 *   - end:                  the end written
 *   - left, top, width, height: its brick
 *   - side, at:             the anchor: its side, and its place along it from 0 to 1
 *
 * Returns: `end`, at the anchor's place on the brick's edge
 */
export function anchorEnd(
  end: RouteEnd,
  left: number,
  top: number,
  width: number,
  height: number,
  side: number,
  at: number,
): RouteEnd {
  end.side = side;
  end.left = left;
  end.top = top;
  end.width = width;
  end.height = height;
  end.x = side === SIDE_E ? left + width : side === SIDE_W ? left : left + at * width;
  end.y = side === SIDE_S ? top + height : side === SIDE_N ? top : top + at * height;

  return end;
}

/**
 * freeEnd
 *
 * Args:    end: the end written; x, y: its place
 * Returns: `end`, free at (x, y)
 */
export function freeEnd(end: RouteEnd, x: number, y: number): RouteEnd {
  end.side = FREE;
  end.x = x;
  end.y = y;

  return end;
}

/**
 * Anchor
 *
 * Usage:  an anchor on a brick, kept by the caller and written in place: a side, and the place
 * along it from 0 (its top or left end) to 1.
 */
export interface Anchor {
  side: number;
  at: number;
}

/**
 * nearestAnchor
 *
 * Args:
 *   - out:                      the anchor written
 *   - left, top, width, height: the brick
 *   - x, y:                     a point (the pointer), in board units
 *   - snap:                     how near a side's middle snaps to it, in board units
 *
 * Returns: `out`: the point of the brick's edge nearest (x, y), on its side, snapped to the
 * side's middle within `snap` (docs/specs/arrows.md, Key functionality 3)
 */
export function nearestAnchor(
  out: Anchor,
  left: number,
  top: number,
  width: number,
  height: number,
  x: number,
  y: number,
  snap: number,
): Anchor {
  const right = left + width;
  const bottom = top + height;
  const cx = Math.min(Math.max(x, left), right);
  const cy = Math.min(Math.max(y, top), bottom);
  // The distance to each side's line, from the point clamped into the brick, or out of it
  const toN = Math.abs(y - top) + Math.abs(x - cx);
  const toS = Math.abs(y - bottom) + Math.abs(x - cx);
  const toW = Math.abs(x - left) + Math.abs(y - cy);
  const toE = Math.abs(x - right) + Math.abs(y - cy);
  const nearest = Math.min(toN, toS, toW, toE);

  if (nearest === toN || nearest === toS) {
    out.side = nearest === toN ? SIDE_N : SIDE_S;
    out.at = width > 0 ? (cx - left) / width : 0.5;
    out.at = Math.abs(cx - (left + width / 2)) <= snap ? 0.5 : out.at;
  } else {
    out.side = nearest === toW ? SIDE_W : SIDE_E;
    out.at = height > 0 ? (cy - top) / height : 0.5;
    out.at = Math.abs(cy - (top + height / 2)) <= snap ? 0.5 : out.at;
  }

  return out;
}

// The candidates' scratch: a route of MAX_ROUTE_POINTS points, x then y
const candidate = new Float64Array(MAX_ROUTE_POINTS * 2);
// The best candidate so far, while a route is computed: its cost and its number of points
let best = Infinity;
let bestCount = 0;
// The middles tried, across and along
const middles = new Float64Array(4);

/**
 * routeArrow
 *
 * Args:    out: the route written, x0, y0, x1, y1… (MAX_ROUTE_POINTS × 2 values at least);
 *          start, end: the ends
 * Returns: the route's number of points, two at least; collinear points merged
 */
export function routeArrow(
  out: Float64Array | Float32Array,
  start: RouteEnd,
  end: RouteEnd,
): number {
  // The stubs' ends: where a route leaves an anchored end's side, or the free end itself
  const ax = start.x + dx(start.side) * STUB;
  const ay = start.y + dy(start.side) * STUB;
  const bx = end.x + dx(end.side) * STUB;
  const by = end.y + dy(end.side) * STUB;

  best = Infinity;
  bestCount = 0;

  // A Z through each middle tried (first, so a tie keeps the middle, not the stubs' corner): vertical middles x, then horizontal middles y
  const xs = middlesOf(ax, bx, start, end, true);

  for (let i = 0; i < xs; i += 1) {
    const mx = middles[i] ?? 0;
    consider(out, build4(start, end, ax, ay, mx, ay, mx, by, bx, by), start, end);
  }

  const ys = middlesOf(ay, by, start, end, false);

  for (let i = 0; i < ys; i += 1) {
    const my = middles[i] ?? 0;
    consider(out, build4(start, end, ax, ay, ax, my, bx, my, bx, by), start, end);
  }

  // An L: across then along, and along then across
  consider(out, build(start, end, ax, ay, bx, ay, bx, by), start, end);
  consider(out, build(start, end, ax, ay, ax, by, bx, by), start, end);

  if (bestCount === 0) {
    // None fits (the bricks overlap): the Z through the middle, whatever it crosses
    const mx = (ax + bx) / 2;
    bestCount = simplify(out, build4Raw(start, end, ax, ay, mx, ay, mx, by, bx, by));
    return bestCount;
  }

  return bestCount;
}

// The candidate in the scratch kept in `out` when it costs less than the best so far
function consider(
  out: Float64Array | Float32Array,
  count: number,
  start: RouteEnd,
  end: RouteEnd,
): void {
  const cost = costOf(count, start, end);

  if (cost < best) {
    best = cost;
    bestCount = count;

    for (let i = 0; i < count * 2; i += 1) {
      out[i] = candidate[i] ?? 0;
    }
  }
}

/**
 * routeLength
 *
 * Args:    route: a route's points; count: their number
 * Returns: its length, in board units
 */
export function routeLength(route: ArrayLike<number>, count: number): number {
  let length = 0;

  for (let i = 1; i < count; i += 1) {
    length +=
      Math.abs((route[i * 2] ?? 0) - (route[i * 2 - 2] ?? 0)) +
      Math.abs((route[i * 2 + 1] ?? 0) - (route[i * 2 - 1] ?? 0));
  }

  return length;
}

// The middles to try across one axis (x for vertical middle segments): halfway between the
// stubs, halfway along the gap between the bricks, and around both bricks on either side; their
// number, written into `middles`
function middlesOf(
  a: number,
  b: number,
  start: RouteEnd,
  end: RouteEnd,
  horizontal: boolean,
): number {
  let count = 0;
  middles[count++] = (a + b) / 2;
  const anchored = start.side !== FREE && end.side !== FREE;
  let low = Math.min(a, b);
  let high = Math.max(a, b);

  if (start.side !== FREE) {
    low = Math.min(low, (horizontal ? start.left : start.top) - STUB);
    high = Math.max(
      high,
      (horizontal ? start.left + start.width : start.top + start.height) + STUB,
    );
  }

  if (end.side !== FREE) {
    low = Math.min(low, (horizontal ? end.left : end.top) - STUB);
    high = Math.max(high, (horizontal ? end.left + end.width : end.top + end.height) + STUB);
  }

  middles[count++] = low;
  middles[count++] = high;

  if (anchored) {
    const s0 = horizontal ? start.left : start.top;
    const s1 = s0 + (horizontal ? start.width : start.height);
    const e0 = horizontal ? end.left : end.top;
    const e1 = e0 + (horizontal ? end.width : end.height);

    if (s1 < e0) {
      middles[count++] = (s1 + e0) / 2;
    } else if (e1 < s0) {
      middles[count++] = (e1 + s0) / 2;
    }
  }

  return count;
}

// A route through the stubs and one corner (bx, ay) or (ax, by): its points written into the
// scratch, merged; its count
function build(
  start: RouteEnd,
  end: RouteEnd,
  ax: number,
  ay: number,
  cx: number,
  cy: number,
  bx: number,
  by: number,
): number {
  let n = 0;
  n = put(n, start.x, start.y);
  n = put(n, ax, ay);
  n = put(n, cx, cy);
  n = put(n, bx, by);
  n = put(n, end.x, end.y);

  return simplify(candidate, n);
}

// A route through the stubs and two corners
function build4(
  start: RouteEnd,
  end: RouteEnd,
  ax: number,
  ay: number,
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
  bx: number,
  by: number,
): number {
  return simplify(candidate, build4Raw(start, end, ax, ay, c1x, c1y, c2x, c2y, bx, by));
}

function build4Raw(
  start: RouteEnd,
  end: RouteEnd,
  ax: number,
  ay: number,
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
  bx: number,
  by: number,
): number {
  let n = 0;
  n = put(n, start.x, start.y);
  n = put(n, ax, ay);
  n = put(n, c1x, c1y);
  n = put(n, c2x, c2y);
  n = put(n, bx, by);
  n = put(n, end.x, end.y);

  return n;
}

function put(n: number, x: number, y: number): number {
  candidate[n * 2] = x;
  candidate[n * 2 + 1] = y;

  return n + 1;
}

// The points merged in place: repeated points dropped, a point between two collinear segments
// dropped; the count left (two at least)
function simplify(points: Float64Array | Float32Array, count: number): number {
  if (points !== candidate) {
    for (let i = 0; i < count * 2; i += 1) {
      points[i] = candidate[i] ?? 0;
    }
  }

  let n = 1;

  for (let i = 1; i < count; i += 1) {
    const x = points[i * 2] ?? 0;
    const y = points[i * 2 + 1] ?? 0;
    const px = points[(n - 1) * 2] ?? 0;
    const py = points[(n - 1) * 2 + 1] ?? 0;

    if (Math.abs(x - px) < 1e-6 && Math.abs(y - py) < 1e-6) {
      continue;
    }

    if (n >= 2) {
      const qx = points[(n - 2) * 2] ?? 0;
      const qy = points[(n - 2) * 2 + 1] ?? 0;

      // Collinear with the segment before, going on the same way: the middle point goes
      const sameX = Math.abs(qx - px) < 1e-6 && Math.abs(px - x) < 1e-6;
      const sameY = Math.abs(qy - py) < 1e-6 && Math.abs(py - y) < 1e-6;

      if ((sameX && (py - qy) * (y - py) > 0) || (sameY && (px - qx) * (x - px) > 0)) {
        points[(n - 1) * 2] = x;
        points[(n - 1) * 2 + 1] = y;
        continue;
      }
    }

    points[n * 2] = x;
    points[n * 2 + 1] = y;
    n += 1;
  }

  if (n < 2) {
    points[2] = points[0] ?? 0;
    points[3] = points[1] ?? 0;
    n = 2;
  }

  return n;
}

// A candidate's cost: Infinity when it is not orthogonal, turns back into an anchored end's
// brick, goes back on itself or crosses one of its two bricks; else its length and bends
function costOf(count: number, start: RouteEnd, end: RouteEnd): number {
  const route = candidate;
  let bends = 0;

  for (let i = 1; i < count; i += 1) {
    const x0 = route[i * 2 - 2] ?? 0;
    const y0 = route[i * 2 - 1] ?? 0;
    const x1 = route[i * 2] ?? 0;
    const y1 = route[i * 2 + 1] ?? 0;

    if (Math.abs(x0 - x1) > 1e-6 && Math.abs(y0 - y1) > 1e-6) {
      return Infinity;
    }

    // The first segment leaves an anchored start outward, the last enters an anchored end
    if (i === 1 && start.side !== FREE && !outward(start.side, x1 - x0, y1 - y0)) {
      return Infinity;
    }

    if (i === count - 1 && end.side !== FREE && !outward(end.side, x0 - x1, y0 - y1)) {
      return Infinity;
    }

    if (i >= 2) {
      const qx = route[i * 2 - 4] ?? 0;
      const qy = route[i * 2 - 3] ?? 0;

      // Going back on itself
      if ((x1 - x0) * (x0 - qx) < 0 || (y1 - y0) * (y0 - qy) < 0) {
        return Infinity;
      }

      bends += 1;
    }

    if (crosses(start, x0, y0, x1, y1) || crosses(end, x0, y0, x1, y1)) {
      return Infinity;
    }
  }

  return routeLength(route, count) + bends * BEND_COST;
}

// Whether a move (mx, my) goes out of a side
function outward(side: number, mx: number, my: number): boolean {
  return (
    mx * dx(side) + my * dy(side) > 1e-6 && Math.abs(mx * dy(side)) + Math.abs(my * dx(side)) < 1e-6
  );
}

// Whether an axis-aligned segment goes through an anchored end's brick (its inside, not its edge)
function crosses(e: RouteEnd, x0: number, y0: number, x1: number, y1: number): boolean {
  if (e.side === FREE) {
    return false;
  }

  const inset = 0.5;
  const left = e.left + inset;
  const right = e.left + e.width - inset;
  const top = e.top + inset;
  const bottom = e.top + e.height - inset;

  return (
    Math.max(x0, x1) > left &&
    Math.min(x0, x1) < right &&
    Math.max(y0, y1) > top &&
    Math.min(y0, y1) < bottom
  );
}

function dx(side: number): number {
  return side === SIDE_E ? 1 : side === SIDE_W ? -1 : 0;
}

function dy(side: number): number {
  return side === SIDE_S ? 1 : side === SIDE_N ? -1 : 0;
}

/**
 * SegmentGrip
 *
 * Usage:  a middle segment of a route, as its pill is drawn and dragged: its middle, and whether
 * it is vertical (dragged across x) or horizontal (across y).
 */
export interface SegmentGrip {
  x: number;
  y: number;
  vertical: boolean;
}

/**
 * middleSegment
 *
 * Args:
 *   - out:          the grip written
 *   - route, count: a route's points, x then y
 *   - k:            a middle segment, 0 to MIDDLE_SEGMENTS - 1: the route's segment k + 1 (its
 *                   first and last segments, which hold its ends, are never moved)
 *
 * Returns: whether the route has that segment (`out` written then)
 */
export function middleSegment(
  out: SegmentGrip,
  route: ArrayLike<number>,
  count: number,
  k: number,
): boolean {
  const i = k + 1;

  if (k < 0 || k >= MIDDLE_SEGMENTS || i > count - 3) {
    return false;
  }

  const x0 = route[i * 2] ?? 0;
  const y0 = route[i * 2 + 1] ?? 0;
  const x1 = route[i * 2 + 2] ?? 0;
  const y1 = route[i * 2 + 3] ?? 0;
  out.x = (x0 + x1) / 2;
  out.y = (y0 + y1) / 2;
  out.vertical = Math.abs(x1 - x0) < 1e-6;

  return true;
}

/** The middle segments a route may have, each with its offset (docs/specs/arrows.md). */
export const MIDDLE_SEGMENTS = 3;

/**
 * applyOffsets
 *
 * Args:
 *   - route, count: a route's points, written in place
 *   - offsetOf:     the offset set by hand of each middle segment, NaN for none
 *
 * Purpose: each middle segment with an offset moved across its axis to it (a vertical one to
 * that x, a horizontal one to that y), its neighbours stretched: the route stays orthogonal and
 * its ends stay where they are (docs/specs/arrows.md, Key functionality 7). An offset applies
 * as long as the route has that segment.
 */
export function applyOffsets(
  route: Float64Array | Float32Array,
  count: number,
  offsetOf: (k: number) => number,
): void {
  for (let k = 0; k < MIDDLE_SEGMENTS; k += 1) {
    const offset = offsetOf(k);
    const i = k + 1;

    if (Number.isNaN(offset) || i > count - 3) {
      continue;
    }

    const vertical = Math.abs((route[i * 2 + 2] ?? 0) - (route[i * 2] ?? 0)) < 1e-6;
    const axis = vertical ? 0 : 1;
    route[i * 2 + axis] = offset;
    route[i * 2 + 2 + axis] = offset;
  }
}
