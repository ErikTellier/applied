// The route of an arrow (docs/specs/arrows.md, Key functionality 6): an orthogonal polyline from
// one end to the other. An anchored end is left perpendicular to its side for STUB units at
// least. Computed from the ends alone, the route takes the fewest bends (with the length, a bend
// costing BEND_COST) among a handful of candidates (an L, or a Z through a middle or around the
// bricks), never crossing its own two bricks nor turning back into them. Shaped by hand
// (docs/specs/arrow-shaping.md), it goes through the bends stored, joined to the ends' stubs at
// right angles; its segments are dragged across their axis here (dragSegment), split at an end,
// merged at the drop (tidyRoute), and turned back into bends (bendsOf). Pure and allocation free
// but for the drag's: the ends are read from kept objects, the route written into a kept array,
// so a drag reroutes every frame. Also here: an anchor's place on a brick, and the anchor nearest
// a point. On an ellipse (docs/specs/ellipse.md) an anchor lies on its outline, inside its box: the
// route goes from there straight out to the box's edge and on as from a rectangle, so the routing
// still avoids the boxes.
import { MAX_BENDS, SIDE_E, SIDE_N, SIDE_S, SIDE_W } from '@applied/contracts/arrow';
import { SHAPE_DIAMOND, SHAPE_ELLIPSE } from '@applied/contracts/brick';

/** How far an anchored end's route goes straight out of its side, in board units. */
export const STUB = 16;

/** What a bend costs against the length, in board units: a route one bend shorter wins unless it
 * is longer by more than this. */
export const BEND_COST = 40;

/** The most points a route computed from the ends has: the ends, their stubs, and three bends
 * between. */
export const MAX_ROUTE_POINTS = 8;

/** The most points a route shaped by hand has: the ends, their stubs, the bends, and a corner
 * before each bend and before the end's stub at worst. */
export const MAX_SHAPED_POINTS = MAX_BENDS * 2 + 6;

/** A segment of an arrow selected shows its pill when at least this long on the screen, in CSS
 * pixels: twice the pill (docs/specs/arrow-shaping.md, Key functionality 1). */
export const PILL_MIN_SEGMENT_PX = 28;

/** At the drop of a segment, a segment shorter than this is merged away, in board units. */
export const MERGE_LENGTH = 4;

/** A free end's side. */
export const FREE = -1;

/**
 * RouteEnd
 *
 * Usage:  one end of a route, kept by the caller and written in place: its place (x, y), its
 * side (SIDE_N to SIDE_W, or FREE), and for an anchored end its brick's rectangle (left, top,
 * width, height) and how far inside it the end lies from its side (`inset`: 0 on a rectangle, the
 * way from the outline to the box's edge on an ellipse).
 */
export interface RouteEnd {
  x: number;
  y: number;
  side: number;
  left: number;
  top: number;
  width: number;
  height: number;
  inset: number;
}

/**
 * routeEnd
 *
 * Returns: a free end at the origin, to keep and write in place
 */
export function routeEnd(): RouteEnd {
  return { x: 0, y: 0, side: FREE, left: 0, top: 0, width: 0, height: 0, inset: 0 };
}

/**
 * anchorEnd
 *
 * Args:
 *   - end:                  the end written
 *   - left, top, width, height: its brick
 *   - side, at:             the anchor: its side, and its place along it from 0 to 1
 *   - shape:                its brick's (a rectangle when left out)
 *
 * Returns: `end`, at the anchor's place on the brick's edge: on a rectangle's side; on an
 * ellipse's outline, the point found from the side (for SIDE_N, the one at left + at × width on its
 * upper half), the middles its top, right, bottom and left points
 */
export function anchorEnd(
  end: RouteEnd,
  left: number,
  top: number,
  width: number,
  height: number,
  side: number,
  at: number,
  shape = 0,
): RouteEnd {
  end.side = side;
  end.left = left;
  end.top = top;
  end.width = width;
  end.height = height;
  end.x = side === SIDE_E ? left + width : side === SIDE_W ? left : left + at * width;
  end.y = side === SIDE_S ? top + height : side === SIDE_N ? top : top + at * height;
  end.inset = 0;

  if (shape === SHAPE_ELLIPSE || shape === SHAPE_DIAMOND) {
    // Across the side, from its middle (-1 to 1): the outline lies that far in from the box's
    // edge, by the ellipse's equation, or along the diamond's straight side
    const across = Math.min(Math.max(at, 0), 1) * 2 - 1;
    const vertical = side === SIDE_N || side === SIDE_S;
    const half = (vertical ? height : width) / 2;
    end.inset =
      shape === SHAPE_DIAMOND
        ? half * Math.abs(across)
        : half * (1 - Math.sqrt(Math.max(1 - across * across, 0)));
    end.x -= dx(side) * end.inset;
    end.y -= dy(side) * end.inset;
  }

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
  end.inset = 0;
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
 *   - shape:                    the brick's (a rectangle when left out)
 *
 * Returns: `out`: the point of the brick's edge nearest (x, y), on its side, snapped to the
 * side's middle within `snap` (docs/specs/arrows.md, Key functionality 3). On an ellipse or a
 * diamond (whose sides' middles are its corners), the side
 * of the quarter the point lies in, seen from the centre (its box squashed to a square), and the
 * place along it under the point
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
  shape = 0,
): Anchor {
  if ((shape === SHAPE_ELLIPSE || shape === SHAPE_DIAMOND) && width > 0 && height > 0) {
    const u = (x - left - width / 2) / width;
    const v = (y - top - height / 2) / height;

    if (Math.abs(v) >= Math.abs(u)) {
      out.side = v < 0 ? SIDE_N : SIDE_S;
      out.at = Math.min(Math.max((x - left) / width, 0), 1);
      out.at = Math.abs(x - (left + width / 2)) <= snap ? 0.5 : out.at;
    } else {
      out.side = u < 0 ? SIDE_W : SIDE_E;
      out.at = Math.min(Math.max((y - top) / height, 0), 1);
      out.at = Math.abs(y - (top + height / 2)) <= snap ? 0.5 : out.at;
    }

    return out;
  }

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
 * Args:
 *   - out:        the route written, x0, y0, x1, y1… (MAX_ROUTE_POINTS × 2 values at least, or
 *                 MAX_SHAPED_POINTS × 2 with bends)
 *   - start, end: the ends
 *   - bends:      the bends of a route shaped by hand, x then y (none: computed from the ends)
 *   - bendCount:  their number
 *
 * Returns: the route's number of points, two at least; collinear points merged
 */
export function routeArrow(
  out: Float64Array | Float32Array,
  start: RouteEnd,
  end: RouteEnd,
  bends?: ArrayLike<number>,
  bendCount = 0,
): number {
  if (bends && bendCount > 0) {
    return routeThrough(out, start, end, bends, Math.min(bendCount, MAX_BENDS));
  }

  // The stubs' ends: where a route leaves an anchored end's side, or the free end itself
  const ax = outerX(start);
  const ay = outerY(start);
  const bx = outerX(end);
  const by = outerY(end);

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

// The candidate's points copied into `points`, merged (merge); the count left
function simplify(points: Float64Array | Float32Array, count: number): number {
  if (points !== candidate) {
    for (let i = 0; i < count * 2; i += 1) {
      points[i] = candidate[i] ?? 0;
    }
  }

  return merge(points, count);
}

// The points merged in place: repeated points dropped, a point between two collinear segments
// going on the same way dropped; with `fold`, one where the route turns back along itself too
// (a candidate keeps those, for costOf to refuse); the count left (two at least)
function merge(points: Float64Array | Float32Array, count: number, fold = false): number {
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

      if (fold && (sameX || sameY)) {
        // Back along the piece before: the turn dropped, and the point itself when it falls back
        // onto the one before
        points[(n - 1) * 2] = x;
        points[(n - 1) * 2 + 1] = y;

        if (Math.abs(x - qx) < 1e-6 && Math.abs(y - qy) < 1e-6) {
          n -= 1;
        }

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

    // An end's own segment leaves its brick straight out of its side (from inside, on an
    // ellipse): only the other segments are kept out of it
    if (
      (i > 1 && crosses(start, x0, y0, x1, y1)) ||
      (i < count - 1 && crosses(end, x0, y0, x1, y1))
    ) {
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

// The joins of a route shaped by hand: a route computed from an end to its nearest bend, and a
// bend as a free end
const join = new Float64Array(MAX_ROUTE_POINTS * 2);
const bendEnd = routeEnd();

// The point an end leaves or enters by: the end of its stub when anchored (STUB beyond its box's
// edge), the end itself when free
function outerX(end: RouteEnd): number {
  return end.side === FREE ? end.x : end.x + dx(end.side) * (STUB + end.inset);
}

function outerY(end: RouteEnd): number {
  return end.side === FREE ? end.y : end.y + dy(end.side) * (STUB + end.inset);
}

// Whether the route from the point (px, py) to the bend `a`, then on to the bend `b`, turns back
// along the axis from `a` to `b`: the point lies past `a` on the way to `b`, so the bend `a` would
// only draw a loop out and back
function passed(bends: ArrayLike<number>, a: number, b: number, px: number, py: number): boolean {
  const ax = bends[a * 2] ?? 0;
  const ay = bends[a * 2 + 1] ?? 0;
  const bx = bends[b * 2] ?? 0;
  const by = bends[b * 2 + 1] ?? 0;

  return Math.abs(bx - ax) > Math.abs(by - ay)
    ? (bx - ax) * (px - ax) > 1e-6
    : (by - ay) * (py - ay) > 1e-6;
}

// A route through the bends of a route shaped by hand: from the start to the first bend, and from
// the last bend to the end, routed as from the ends alone (out of its side, around its brick, the
// bend a free end); between the bends, a corner wherever two are not in line. A piece that turns
// back on the one before is folded away, so a brick moved past a bend never gets a route through
// it nor along itself twice (docs/specs/arrow-shaping.md, Key functionality 5)
function routeThrough(
  out: Float64Array | Float32Array,
  start: RouteEnd,
  end: RouteEnd,
  bends: ArrayLike<number>,
  bendCount: number,
): number {
  // The bends an end has gone past, skipped from that end on (kept in the arrow: back where it
  // was, the end finds them again)
  let lo = 0;
  let hi = bendCount - 1;

  while (hi - lo >= 1 && passed(bends, lo, lo + 1, outerX(start), outerY(start))) {
    lo += 1;
  }

  while (hi - lo >= 1 && passed(bends, hi, hi - 1, outerX(end), outerY(end))) {
    hi -= 1;
  }

  let n = 0;
  const putOut = (x: number, y: number): void => {
    if (n < MAX_SHAPED_POINTS) {
      out[n * 2] = x;
      out[n * 2 + 1] = y;
      n += 1;
    }
  };

  // From the start to the first bend
  const first = routeArrow(
    join,
    start,
    freeEnd(bendEnd, bends[lo * 2] ?? 0, bends[lo * 2 + 1] ?? 0),
  );

  for (let i = 0; i < first; i += 1) {
    putOut(join[i * 2] ?? 0, join[i * 2 + 1] ?? 0);
  }

  let lx = bends[lo * 2] ?? 0;
  let ly = bends[lo * 2 + 1] ?? 0;
  // The axis the route leaves the first bend along: across the way it came
  const py = join[(first - 2) * 2 + 1] ?? ly;
  let horizontal = Math.abs(py - ly) > 1e-6;

  for (let k = lo + 1; k <= hi; k += 1) {
    const bx = bends[k * 2] ?? 0;
    const by = bends[k * 2 + 1] ?? 0;
    // The axis the route reaches the bend along
    let arrival: boolean;

    if (Math.abs(bx - lx) > 1e-6 && Math.abs(by - ly) > 1e-6) {
      // A corner first: along the axis it leaves by, then across to the bend
      if (horizontal) {
        putOut(bx, ly);
      } else {
        putOut(lx, by);
      }

      arrival = !horizontal;
    } else {
      arrival = Math.abs(by - ly) <= 1e-6;
    }

    putOut(bx, by);
    horizontal = !arrival;
    lx = bx;
    ly = by;
  }

  // From the last bend to the end
  const last = routeArrow(join, freeEnd(bendEnd, lx, ly), end);

  for (let i = 1; i < last; i += 1) {
    putOut(join[i * 2] ?? 0, join[i * 2 + 1] ?? 0);
  }

  // Folded twice: a fold may leave two pieces in line
  return merge(out, merge(out, n, true), true);
}

/**
 * SegmentGrip
 *
 * Usage:  a segment of a route, as its pill is drawn and dragged: its middle, its length, and
 * whether it is vertical (dragged across x) or horizontal (across y).
 */
export interface SegmentGrip {
  x: number;
  y: number;
  length: number;
  vertical: boolean;
}

/**
 * segmentGrip
 *
 * Args:
 *   - out:          the grip written
 *   - route, count: a route's points, x then y
 *   - i:            a segment, 0 to count - 2: from point i to point i + 1
 *
 * Returns: whether the route has that segment (`out` written then)
 */
export function segmentGrip(
  out: SegmentGrip,
  route: ArrayLike<number>,
  count: number,
  i: number,
): boolean {
  if (i < 0 || i > count - 2) {
    return false;
  }

  const x0 = route[i * 2] ?? 0;
  const y0 = route[i * 2 + 1] ?? 0;
  const x1 = route[i * 2 + 2] ?? 0;
  const y1 = route[i * 2 + 3] ?? 0;
  out.x = (x0 + x1) / 2;
  out.y = (y0 + y1) / 2;
  out.length = Math.abs(x1 - x0) + Math.abs(y1 - y0);
  out.vertical = Math.abs(x1 - x0) < 1e-6;

  return true;
}

/** How far a pill keeps from a label's box, along its segment, in CSS pixels: half the pill and
 * a little more (docs/specs/arrow-text.md). */
export const PILL_LABEL_CLEAR_PX = 10;

/**
 * gripClearOf
 *
 * Args:
 *   - grip:    a segment's grip (segmentGrip), moved
 *   - route:   the route; i: the segment
 *   - box:     a label's box, its gap included (minX, minY, maxX, maxY), board units
 *   - margin:  how far the grip keeps from it, in board units
 *
 * Returns: whether the segment keeps a grip: at its middle when it is clear of the box, otherwise
 * slid along the segment just past the box, on the side nearer the middle that has room
 */
export function gripClearOf(
  grip: SegmentGrip,
  route: ArrayLike<number>,
  i: number,
  box: { minX: number; minY: number; maxX: number; maxY: number },
  margin: number,
): boolean {
  const inside =
    grip.x >= box.minX - margin &&
    grip.x <= box.maxX + margin &&
    grip.y >= box.minY - margin &&
    grip.y <= box.maxY + margin;

  if (!inside) {
    return true;
  }

  const along = grip.vertical ? 1 : 0;
  const from = Math.min(route[i * 2 + along] ?? 0, route[i * 2 + 2 + along] ?? 0);
  const to = Math.max(route[i * 2 + along] ?? 0, route[i * 2 + 2 + along] ?? 0);
  const middle = grip.vertical ? grip.y : grip.x;
  const before = (grip.vertical ? box.minY : box.minX) - margin;
  const after = (grip.vertical ? box.maxY : box.maxX) + margin;
  const places = [before, after]
    .filter((place) => place >= from + margin && place <= to - margin)
    .sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
  const [place] = places;

  if (place === undefined) {
    return false;
  }

  if (grip.vertical) {
    grip.y = place;
  } else {
    grip.x = place;
  }

  return true;
}

/**
 * dragSegment
 *
 * Args:
 *   - out:          the route written (MAX_SHAPED_POINTS × 2 values)
 *   - route, count: the route at the press
 *   - i:            the segment dragged, 0 to count - 2
 *   - across:       where it is dragged to: an x for a vertical segment, a y for a horizontal one
 *
 * Returns: the new route's number of points
 * Purpose: a middle segment moved across its axis, its neighbours stretched; a segment holding an
 * end split, so the end stays: a stub of STUB units (half the segment, when shorter) kept along
 * it from the end, then a bend, the rest moved (docs/specs/arrow-shaping.md, Key functionality
 * 2 and 3)
 */
export function dragSegment(
  out: Float64Array | Float32Array,
  route: ArrayLike<number>,
  count: number,
  i: number,
  across: number,
): number {
  const x = (k: number): number => route[k * 2] ?? 0;
  const y = (k: number): number => route[k * 2 + 1] ?? 0;
  const vertical = Math.abs(x(i + 1) - x(i)) < 1e-6;
  const length = Math.abs(x(i + 1) - x(i)) + Math.abs(y(i + 1) - y(i));
  const stub = length > STUB * 2 ? STUB : length / 2;
  let n = 0;
  const putOut = (px: number, py: number): void => {
    if (n < MAX_SHAPED_POINTS) {
      out[n * 2] = px;
      out[n * 2 + 1] = py;
      n += 1;
    }
  };
  // A point moved across the segment's axis
  const moved = (px: number, py: number): void => {
    putOut(vertical ? across : px, vertical ? py : across);
  };
  // A unit step from point a towards point b
  const towards = (a: number, b: number): [number, number] => [
    Math.sign(x(b) - x(a)),
    Math.sign(y(b) - y(a)),
  ];

  for (let k = 0; k < i; k += 1) {
    putOut(x(k), y(k));
  }

  if (i === 0) {
    const [ux, uy] = towards(0, 1);
    putOut(x(0), y(0));
    putOut(x(0) + ux * stub, y(0) + uy * stub);
    moved(x(0) + ux * stub, y(0) + uy * stub);
  } else {
    moved(x(i), y(i));
  }

  const last = count - 1;

  if (i + 1 === last) {
    const [ux, uy] = towards(last, last - 1);
    moved(x(last) + ux * stub, y(last) + uy * stub);
    putOut(x(last) + ux * stub, y(last) + uy * stub);
    putOut(x(last), y(last));
  } else {
    moved(x(i + 1), y(i + 1));

    for (let k = i + 2; k < count; k += 1) {
      putOut(x(k), y(k));
    }
  }

  return merge(out, n);
}

/**
 * tidyRoute
 *
 * Args:
 *   - route, count: a route, written in place
 *   - startSide, endSide: its ends' sides (FREE for a free end)
 *
 * Returns: its number of points once tidied
 * Purpose: at the drop of a segment, each segment shorter than MERGE_LENGTH between two inner
 * corners merged away (the segment after it, or else the one before, moved onto it), then the
 * points in line merged: no useless bend is kept (docs/specs/arrow-shaping.md, Key
 * functionality 4). The ends and their stubs never move.
 */
export function tidyRoute(
  route: Float64Array | Float32Array,
  count: number,
  startSide: number,
  endSide: number,
): number {
  let n = merge(route, count);

  for (let pass = 0; pass < MAX_SHAPED_POINTS; pass += 1) {
    let changed = false;

    for (let i = 1; i < n - 2 && !changed; i += 1) {
      const vertical = Math.abs((route[i * 2 + 2] ?? 0) - (route[i * 2] ?? 0)) < 1e-6;
      const length =
        Math.abs((route[i * 2 + 2] ?? 0) - (route[i * 2] ?? 0)) +
        Math.abs((route[i * 2 + 3] ?? 0) - (route[i * 2 + 1] ?? 0));

      if (length >= MERGE_LENGTH) {
        continue;
      }

      // Across this short segment: its neighbours run along the other axis, at either end of it
      const axis = vertical ? 1 : 0;
      const fixed = (k: number): boolean =>
        k <= 0 ||
        k >= n - 1 ||
        (k === 1 && startSide !== FREE) ||
        (k === n - 2 && endSide !== FREE);

      if (!fixed(i + 1) && !fixed(i + 2)) {
        // The segment after moved onto this one's start
        const to = route[i * 2 + axis] ?? 0;
        route[(i + 1) * 2 + axis] = to;
        route[(i + 2) * 2 + axis] = to;
        changed = true;
      } else if (!fixed(i) && !fixed(i - 1)) {
        const to = route[(i + 1) * 2 + axis] ?? 0;
        route[i * 2 + axis] = to;
        route[(i - 1) * 2 + axis] = to;
        changed = true;
      }
    }

    if (!changed) {
      break;
    }

    n = merge(route, n);
  }

  return n;
}

/**
 * routeBends
 *
 * Args:
 *   - out:          the bends written, x then y (MAX_BENDS × 2 values)
 *   - route, count: a route
 *   - startSide, endSide: its ends' sides (FREE for a free end)
 *   - startInset, endInset: how far inside their bricks its ends lie (RouteEnd's inset)
 *
 * Returns: the route's bends (its inner points, but an anchored end's stub, which follows its
 * brick), their number; -1 when there are more than MAX_BENDS
 * Purpose: what a route shaped by hand stores, routed again by routeArrow into the same route
 * while its ends stay where they are
 */
export function routeBends(
  out: Float64Array | Float32Array | number[],
  route: ArrayLike<number>,
  count: number,
  startSide: number,
  endSide: number,
  startInset = 0,
  endInset = 0,
): number {
  const stubAt = (k: number, end: number, side: number): boolean => {
    const reach = STUB + (end === 0 ? startInset : endInset);

    return (
      side !== FREE &&
      Math.abs((route[k * 2] ?? 0) - ((route[end * 2] ?? 0) + dx(side) * reach)) < 1e-3 &&
      Math.abs((route[k * 2 + 1] ?? 0) - ((route[end * 2 + 1] ?? 0) + dy(side) * reach)) < 1e-3
    );
  };
  let bends = 0;

  for (let k = 1; k < count - 1; k += 1) {
    if (
      (k === 1 && stubAt(k, 0, startSide)) ||
      (k === count - 2 && stubAt(k, count - 1, endSide))
    ) {
      continue;
    }

    if (bends >= MAX_BENDS) {
      return -1;
    }

    out[bends * 2] = route[k * 2] ?? 0;
    out[bends * 2 + 1] = route[k * 2 + 1] ?? 0;
    bends += 1;
  }

  return bends;
}
