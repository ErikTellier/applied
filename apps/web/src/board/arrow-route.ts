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
// still avoids the boxes. Beside the elbow, the other routes (docs/specs/arrow-heads-and-curves.md),
// in their own functions, apart from the elbow's: a straight line (routeStraight), and a curve
// (routeCurve) written as cubic Bézier pieces, through the points shaped by hand, with what reads
// it (curvePoint, curveTangent, flattenCurve). Given obstacles (docs/specs/routing-around-bricks.md),
// an elbow goes around the other bricks too, their boxes grown by the clearance: today's candidates
// kept when clear, Zs along the obstacles' edges, else a search over a sparse grid (searchRoute) in
// the window routeWindow() gives, else today's route; a shaped elbow keeps its bends, its joins
// routed around.
import {
  MAX_BENDS,
  ROUTE_CURVED,
  ROUTE_STRAIGHT,
  SIDE_E,
  SIDE_N,
  SIDE_S,
  SIDE_W,
} from '@applied/contracts/arrow';
import { SHAPE_DIAMOND, SHAPE_ELLIPSE, SHAPE_RECTANGLE } from '@applied/contracts/brick';
import { anchorOn, hasOutline } from '@applied/contracts/look';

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

/** The most cubic pieces a curve has: one more than its points shaped by hand. */
export const MAX_BENDS_PIECES = MAX_BENDS + 1;

/** The most points a curve has: its start, then three a cubic piece. */
export const MAX_CURVE_POINTS = 1 + 3 * MAX_BENDS_PIECES;

/** The most points a route of any kind has. */
export const MAX_ANY_ROUTE_POINTS = Math.max(MAX_SHAPED_POINTS, MAX_CURVE_POINTS);

/** The most points a curve flattened has: up to FLAT_STEPS a cubic piece, and its start. */
export const FLAT_STEPS = 24;
export const MAX_FLAT_POINTS = (MAX_BENDS + 1) * FLAT_STEPS + 1;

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
 *   - angle:                its brick's, in turns
 *   - look:                 its brick's (docs/specs/shape-settings.md), 0 for none
 *
 * Returns: `end`, at the anchor's place on the brick's edge: on a rectangle's side; on an
 * ellipse's outline, the point found from the side (for SIDE_N, the one at left + at × width on its
 * upper half), the middles its top, right, bottom and left points; on a rectangle whose look sets
 * an outline, the point where a line from the side, going straight in, meets it (anchorOn)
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
  angle = 0,
  look = 0,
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

  if (shape === SHAPE_RECTANGLE && hasOutline(look)) {
    // A pill's, a parallelogram's or a hexagon's outline lies in from the box: the end on it, as
    // on an ellipse, its inset the distance from the box's edge
    const on = anchorOn({ x: left, y: top, width, height }, look, side, at);
    end.inset = Math.abs(on.x - end.x) + Math.abs(on.y - end.y);
    end.x = on.x;
    end.y = on.y;
  }

  if (angle !== 0) {
    turnEnd(end, angle);
  }

  return end;
}

// An end on a turned brick (docs/specs/rotation.md): its place turned with the brick about its
// centre; it leaves along the axis nearest its side's turned outward direction, and lies as far
// inside the box that holds the brick turned as that box's edge is from it, as an end on an
// ellipse lies inside its box
function turnEnd(end: RouteEnd, angle: number): void {
  const cx = end.left + end.width / 2;
  const cy = end.top + end.height / 2;
  const cos = Math.cos(angle * 2 * Math.PI);
  const sin = Math.sin(angle * 2 * Math.PI);
  const px = end.x - cx;
  const py = end.y - cy;
  const ox = dx(end.side);
  const oy = dy(end.side);
  const outX = ox * cos - oy * sin;
  const outY = ox * sin + oy * cos;
  const halfWidth = (end.width * Math.abs(cos) + end.height * Math.abs(sin)) / 2;
  const halfHeight = (end.width * Math.abs(sin) + end.height * Math.abs(cos)) / 2;
  end.x = cx + px * cos - py * sin;
  end.y = cy + px * sin + py * cos;
  end.left = cx - halfWidth;
  end.top = cy - halfHeight;
  end.width = halfWidth * 2;
  end.height = halfHeight * 2;
  end.side =
    Math.abs(outX) >= Math.abs(outY) ? (outX > 0 ? SIDE_E : SIDE_W) : outY > 0 ? SIDE_S : SIDE_N;
  end.inset =
    end.side === SIDE_E
      ? end.left + end.width - end.x
      : end.side === SIDE_W
        ? end.x - end.left
        : end.side === SIDE_S
          ? end.top + end.height - end.y
          : end.y - end.top;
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

/** How far the search for a route around the bricks reaches beyond its ends' boxes and stubs,
 * in board units (docs/specs/routing-around-bricks.md, Key functionality 4). */
export const WINDOW_MARGIN = 480;

// Whether a search was needed and not run since takeDeferred() was last called
let deferred = false;

/**
 * takeDeferred
 *
 * Returns: whether a routeArrow() since the last call needed a search around the obstacles and
 * was not allowed one (search false), drawing today's route instead; the flag cleared
 */
export function takeDeferred(): boolean {
  const was = deferred;
  deferred = false;
  return was;
}

/**
 * routeArrow
 *
 * Args:
 *   - out:        the route written, x0, y0, x1, y1… (MAX_ROUTE_POINTS × 2 values at least, or
 *                 MAX_ANY_ROUTE_POINTS × 2 with bends or obstacles)
 *   - start, end: the ends
 *   - bends:      the bends of a route shaped by hand, x then y (none: computed from the ends);
 *                 a curve's points
 *   - bendCount:  their number
 *   - route:      the arrow's (ROUTE_ELBOW when left out)
 *   - obstacles:  the boxes an elbow goes around, already grown by the clearance (minX, minY,
 *                 maxX, maxY each; arrow-obstacles.ts), its own bricks not among them
 *   - obstacleCount: their number (none: today's route)
 *   - search:     whether a search may run when no simple route clears them (it costs more;
 *                 takeDeferred() says when one was needed)
 *
 * Returns: the route's number of points, two at least: an elbow's corners (collinear points
 * merged), a straight line's two ends, or a curve's control points (routeCurve)
 */
export function routeArrow(
  out: Float64Array | Float32Array,
  start: RouteEnd,
  end: RouteEnd,
  bends?: ArrayLike<number>,
  bendCount = 0,
  route = 0,
  obstacles?: ArrayLike<number>,
  obstacleCount = 0,
  search = true,
): number {
  if (route === ROUTE_STRAIGHT) {
    return routeStraight(out, start, end);
  }

  if (route === ROUTE_CURVED) {
    return routeCurve(out, start, end, bends, Math.min(bendCount, MAX_BENDS));
  }

  if (bends && bendCount > 0) {
    return routeThrough(
      out,
      start,
      end,
      bends,
      Math.min(bendCount, MAX_BENDS),
      obstacles,
      obstacleCount,
      search,
    );
  }

  if (obstacles && obstacleCount > 0) {
    takeObstacles(start, end, obstacles, obstacleCount);

    if (usable > 0) {
      const count = elbowAround(out, start, end, search);
      usable = 0;

      if (count > 0) {
        return count;
      }
    }
  }

  return elbow(out, start, end);
}

// Today's elbow (docs/specs/arrows.md, Key functionality 6), the obstacles `usable` refused: the
// cheapest candidate, or the Z through the middle when none fits (its bricks overlap)
function elbow(out: Float64Array | Float32Array, start: RouteEnd, end: RouteEnd): number {
  const count = candidates(out, start, end);

  if (count > 0) {
    return count;
  }

  const ax = outerX(start);
  const ay = outerY(start);
  const bx = outerX(end);
  const by = outerY(end);
  const mx = (ax + bx) / 2;

  return simplify(out, build4Raw(start, end, ax, ay, mx, ay, mx, by, bx, by));
}

// The cheapest of the candidates (Ls and Zs) that crosses neither its own bricks nor the usable
// obstacles, written into `out`; its number of points, 0 when none does
function candidates(out: Float64Array | Float32Array, start: RouteEnd, end: RouteEnd): number {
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

  // Around the obstacles: a Z along each of their edges, after today's (a tie keeps today's)
  for (let k = 0; k < usable; k += 1) {
    for (let e = 0; e < 2; e += 1) {
      const mx = obstacleBoxes[k * 4 + e * 2] ?? 0;
      const my = obstacleBoxes[k * 4 + e * 2 + 1] ?? 0;
      consider(out, build4(start, end, ax, ay, mx, ay, mx, by, bx, by), start, end);
      consider(out, build4(start, end, ax, ay, ax, my, bx, my, bx, by), start, end);
    }
  }

  return bestCount;
}

// An elbow clear of the usable obstacles: a candidate, else a search (when allowed); 0 when
// neither finds one
function elbowAround(
  out: Float64Array | Float32Array,
  start: RouteEnd,
  end: RouteEnd,
  search: boolean,
): number {
  const found = candidates(out, start, end);

  if (found > 0) {
    return found;
  }

  if (!search) {
    deferred = true;
    return 0;
  }

  return searchRoute(out, start, end);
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
      (i < count - 1 && crosses(end, x0, y0, x1, y1)) ||
      blocked(x0, y0, x1, y1)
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

// The obstacles a route is computed among now (docs/specs/routing-around-bricks.md): those given,
// but the ones meeting an anchored end's stub or holding a free end (a brick under its end is
// never in its way), copied here; their number
const MAX_USABLE = 64;
const obstacleBoxes = new Float64Array(MAX_USABLE * 4);
let usable = 0;

function takeObstacles(
  start: RouteEnd,
  end: RouteEnd,
  obstacles: ArrayLike<number>,
  count: number,
): void {
  usable = 0;

  for (let k = 0; k < count && usable < MAX_USABLE; k += 1) {
    const minX = obstacles[k * 4] ?? 0;
    const minY = obstacles[k * 4 + 1] ?? 0;
    const maxX = obstacles[k * 4 + 2] ?? 0;
    const maxY = obstacles[k * 4 + 3] ?? 0;

    if (meetsStub(start, minX, minY, maxX, maxY) || meetsStub(end, minX, minY, maxX, maxY)) {
      continue;
    }

    obstacleBoxes[usable * 4] = minX;
    obstacleBoxes[usable * 4 + 1] = minY;
    obstacleBoxes[usable * 4 + 2] = maxX;
    obstacleBoxes[usable * 4 + 3] = maxY;
    usable += 1;
  }
}

// Whether a box meets an end's stub (from the end to where the route leaves it), its edge
// included
function meetsStub(e: RouteEnd, minX: number, minY: number, maxX: number, maxY: number): boolean {
  const x1 = outerX(e);
  const y1 = outerY(e);

  return (
    Math.max(e.x, x1) >= minX &&
    Math.min(e.x, x1) <= maxX &&
    Math.max(e.y, y1) >= minY &&
    Math.min(e.y, y1) <= maxY
  );
}

// Whether an axis-aligned segment enters one of the usable obstacles (its inside: running along
// its edge, at the clearance exactly, is allowed)
function blocked(x0: number, y0: number, x1: number, y1: number): boolean {
  const lowX = Math.min(x0, x1) + 1e-6;
  const highX = Math.max(x0, x1) - 1e-6;
  const lowY = Math.min(y0, y1) + 1e-6;
  const highY = Math.max(y0, y1) - 1e-6;

  for (let k = 0; k < usable; k += 1) {
    if (
      highX > (obstacleBoxes[k * 4] ?? 0) &&
      lowX < (obstacleBoxes[k * 4 + 2] ?? 0) &&
      highY > (obstacleBoxes[k * 4 + 1] ?? 0) &&
      lowY < (obstacleBoxes[k * 4 + 3] ?? 0)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * routeWindow
 *
 * Args:
 *   - out:        the window written: minX, minY, maxX, maxY
 *   - start, end: the ends
 *   - bends:      a route's bends shaped by hand, x then y; bendCount: their number
 *
 * Returns: `out`: the rectangle a route around the bricks is searched in (and its obstacles
 * found): the ends' bricks, stubs and bends, grown by WINDOW_MARGIN
 */
export function routeWindow(
  out: Float64Array,
  start: RouteEnd,
  end: RouteEnd,
  bends?: ArrayLike<number>,
  bendCount = 0,
): Float64Array {
  out[0] = Infinity;
  out[1] = Infinity;
  out[2] = -Infinity;
  out[3] = -Infinity;
  takeEnd(out, start);
  takeEnd(out, end);

  for (let k = 0; k < bendCount; k += 1) {
    take(out, bends?.[k * 2] ?? 0, bends?.[k * 2 + 1] ?? 0);
  }

  out[0] -= WINDOW_MARGIN;
  out[1] -= WINDOW_MARGIN;
  out[2] += WINDOW_MARGIN;
  out[3] += WINDOW_MARGIN;

  return out;
}

// The search's grid: its coordinates across and along, at most two an obstacle and a few more
const MAX_COORDS = MAX_USABLE * 2 + 12;
const MAX_STATES = MAX_COORDS * MAX_COORDS * 4;
// The most states expanded before the search gives up
const MAX_EXPANSIONS = 12_000;
const gridX = new Float64Array(MAX_COORDS);
const gridY = new Float64Array(MAX_COORDS);
// The boxes the search keeps out of: the usable obstacles and the ends' own bricks grown by the
// stub (a route leaves them by its stubs only), minX, minY, maxX, maxY each
const walls = new Float64Array((MAX_USABLE + 2) * 4);
let wallCount = 0;
// Each state's (a point and the way it was reached) cost so far, the state it came from, and
// whether it is done; the heap of states to expand, by cost and estimate
const costs = new Float64Array(MAX_STATES);
const cameFrom = new Int32Array(MAX_STATES);
const closed = new Uint8Array(MAX_STATES);
const HEAP = MAX_STATES * 2;
const heapStates = new Int32Array(HEAP);
const heapKeys = new Float64Array(HEAP);
let heapSize = 0;
// The route found, before it is merged: points from the goal back to the start
const found = new Float64Array(MAX_COORDS * 4 * 2);
// The ways: +x, -x, +y, -y
const WAY_X = [1, -1, 0, 0] as const;
const WAY_Y = [0, 0, 1, -1] as const;

// The way out of a side
function wayOf(side: number): number {
  return side === SIDE_E ? 0 : side === SIDE_W ? 1 : side === SIDE_S ? 2 : 3;
}

// A coordinate kept in a grid's axis (sorted, unique), within the window; the axis's count
function addCoord(axis: Float64Array, count: number, v: number, low: number, high: number): number {
  if (v < low || v > high || count >= MAX_COORDS) {
    return count;
  }

  let i = count;

  while (i > 0 && (axis[i - 1] ?? 0) > v) {
    axis[i] = axis[i - 1] ?? 0;
    i -= 1;
  }

  if (i > 0 && Math.abs((axis[i - 1] ?? 0) - v) < 1e-6) {
    // Already there: the shifted values put back
    for (let k = i; k < count; k += 1) {
      axis[k] = axis[k + 1] ?? 0;
    }

    return count;
  }

  axis[i] = v;
  return count + 1;
}

function indexIn(axis: Float64Array, count: number, v: number): number {
  for (let i = 0; i < count; i += 1) {
    if (Math.abs((axis[i] ?? 0) - v) < 1e-6) {
      return i;
    }
  }

  return -1;
}

// Whether the piece between two neighbouring points of the grid lies inside a wall: its middle
// strictly inside one (the grid holds every wall's edges, so a piece is wholly in or out)
function walled(mx: number, my: number): boolean {
  for (let k = 0; k < wallCount; k += 1) {
    if (
      mx > (walls[k * 4] ?? 0) + 1e-6 &&
      mx < (walls[k * 4 + 2] ?? 0) - 1e-6 &&
      my > (walls[k * 4 + 1] ?? 0) + 1e-6 &&
      my < (walls[k * 4 + 3] ?? 0) - 1e-6
    ) {
      return true;
    }
  }

  return false;
}

function push(state: number, key: number): boolean {
  if (heapSize >= HEAP) {
    return false;
  }

  let i = heapSize;
  heapSize += 1;

  while (i > 0) {
    const parent = (i - 1) >> 1;

    if ((heapKeys[parent] ?? 0) <= key) {
      break;
    }

    heapStates[i] = heapStates[parent] ?? 0;
    heapKeys[i] = heapKeys[parent] ?? 0;
    i = parent;
  }

  heapStates[i] = state;
  heapKeys[i] = key;
  return true;
}

// The state of least key taken from the heap (its key left in popped)
let popped = 0;

function pop(): number {
  const top = heapStates[0] ?? 0;
  popped = heapKeys[0] ?? 0;
  heapSize -= 1;
  const lastState = heapStates[heapSize] ?? 0;
  const lastKey = heapKeys[heapSize] ?? 0;
  let i = 0;

  for (;;) {
    let child = i * 2 + 1;

    if (child >= heapSize) {
      break;
    }

    if (child + 1 < heapSize && (heapKeys[child + 1] ?? 0) < (heapKeys[child] ?? 0)) {
      child += 1;
    }

    if ((heapKeys[child] ?? 0) >= lastKey) {
      break;
    }

    heapStates[i] = heapStates[child] ?? 0;
    heapKeys[i] = heapKeys[child] ?? 0;
    i = child;
  }

  heapStates[i] = lastState;
  heapKeys[i] = lastKey;
  return top;
}

// A route around the usable obstacles found by an A* search over the sparse grid of their edges
// and the stubs' ends, in the window: the cost its length and BEND_COST a bend, leaving the start's
// stub outward and entering the end's stub inward; its points written into `out`, merged; 0 when
// none is found (or it has more points than a route holds)
function searchRoute(out: Float64Array | Float32Array, start: RouteEnd, end: RouteEnd): number {
  const ax = outerX(start);
  const ay = outerY(start);
  const bx = outerX(end);
  const by = outerY(end);
  routeWindow(windowScratch, start, end);
  const lowX = windowScratch[0] ?? 0;
  const lowY = windowScratch[1] ?? 0;
  const highX = windowScratch[2] ?? 0;
  const highY = windowScratch[3] ?? 0;

  wallCount = 0;

  for (let k = 0; k < usable; k += 1) {
    walls.set(obstacleBoxes.subarray(k * 4, k * 4 + 4), wallCount * 4);
    wallCount += 1;
  }

  wallOf(start);
  wallOf(end);

  let nx = 0;
  let ny = 0;
  nx = addCoord(gridX, nx, ax, lowX, highX);
  nx = addCoord(gridX, nx, bx, lowX, highX);
  ny = addCoord(gridY, ny, ay, lowY, highY);
  ny = addCoord(gridY, ny, by, lowY, highY);
  nx = addCoord(gridX, nx, lowX, lowX, highX);
  nx = addCoord(gridX, nx, highX, lowX, highX);
  ny = addCoord(gridY, ny, lowY, lowY, highY);
  ny = addCoord(gridY, ny, highY, lowY, highY);

  for (let k = 0; k < wallCount; k += 1) {
    nx = addCoord(gridX, nx, walls[k * 4] ?? 0, lowX, highX);
    nx = addCoord(gridX, nx, walls[k * 4 + 2] ?? 0, lowX, highX);
    ny = addCoord(gridY, ny, walls[k * 4 + 1] ?? 0, lowY, highY);
    ny = addCoord(gridY, ny, walls[k * 4 + 3] ?? 0, lowY, highY);
  }

  const sx = indexIn(gridX, nx, ax);
  const sy = indexIn(gridY, ny, ay);
  const gx = indexIn(gridX, nx, bx);
  const gy = indexIn(gridY, ny, by);

  if (sx < 0 || sy < 0 || gx < 0 || gy < 0) {
    return 0;
  }

  const states = nx * ny * 4;
  costs.fill(Infinity, 0, states);
  closed.fill(0, 0, states);
  heapSize = 0;
  const goal = gy * nx + gx;
  const estimate = (node: number): number =>
    Math.abs((gridX[node % nx] ?? 0) - bx) + Math.abs((gridY[Math.floor(node / nx)] ?? 0) - by);

  for (let way = 0; way < 4; way += 1) {
    if (start.side !== FREE && way !== wayOf(start.side)) {
      continue;
    }

    const state = (sy * nx + sx) * 4 + way;
    costs[state] = 0;
    cameFrom[state] = -1;
    push(state, estimate(sy * nx + sx));
  }

  // The way the end's stub is entered, and the one it may not be (from inside its brick)
  const inward = end.side === FREE ? -1 : wayOf(end.side) ^ 1;
  let bestTotal = Infinity;
  let bestState = -1;
  let expanded = 0;

  while (heapSize > 0) {
    const state = pop();

    if (popped >= bestTotal) {
      break;
    }

    if (closed[state] === 1) {
      continue;
    }

    closed[state] = 1;
    expanded += 1;

    if (expanded > MAX_EXPANSIONS) {
      return 0;
    }

    const node = state >> 2;
    const way = state & 3;
    const cost = costs[state] ?? 0;

    if (node === goal) {
      const total =
        inward < 0 || way === inward ? cost : way === (inward ^ 1) ? Infinity : cost + BEND_COST;

      if (total < bestTotal) {
        bestTotal = total;
        bestState = state;
      }

      continue;
    }

    const ix = node % nx;
    const iy = (node - ix) / nx;

    for (let next = 0; next < 4; next += 1) {
      if (next === (way ^ 1)) {
        continue;
      }

      const jx = ix + (WAY_X[next] ?? 0);
      const jy = iy + (WAY_Y[next] ?? 0);

      if (jx < 0 || jy < 0 || jx >= nx || jy >= ny) {
        continue;
      }

      const x0 = gridX[ix] ?? 0;
      const y0 = gridY[iy] ?? 0;
      const x1 = gridX[jx] ?? 0;
      const y1 = gridY[jy] ?? 0;

      if (walled((x0 + x1) / 2, (y0 + y1) / 2)) {
        continue;
      }

      const target = (jy * nx + jx) * 4 + next;
      const step = cost + Math.abs(x1 - x0) + Math.abs(y1 - y0) + (next === way ? 0 : BEND_COST);

      if (step < (costs[target] ?? Infinity)) {
        costs[target] = step;
        cameFrom[target] = state;

        if (!push(target, step + estimate(jy * nx + jx))) {
          return 0;
        }
      }
    }
  }

  if (bestState < 0) {
    return 0;
  }

  // Back from the goal: its points, the end first
  let n = 0;
  found[n * 2] = end.x;
  found[n * 2 + 1] = end.y;
  n += 1;

  for (
    let state = bestState;
    state >= 0 && n < found.length / 2 - 1;
    state = cameFrom[state] ?? -1
  ) {
    const node = state >> 2;
    found[n * 2] = gridX[node % nx] ?? 0;
    found[n * 2 + 1] = gridY[Math.floor(node / nx)] ?? 0;
    n += 1;
  }

  found[n * 2] = start.x;
  found[n * 2 + 1] = start.y;
  n += 1;

  // Turned to run from the start, then merged
  for (let i = 0; i < n >> 1; i += 1) {
    const j = n - 1 - i;
    const x = found[i * 2] ?? 0;
    const y = found[i * 2 + 1] ?? 0;
    found[i * 2] = found[j * 2] ?? 0;
    found[i * 2 + 1] = found[j * 2 + 1] ?? 0;
    found[j * 2] = x;
    found[j * 2 + 1] = y;
  }

  const count = merge(found, n);

  if (count > MAX_ANY_ROUTE_POINTS) {
    return 0;
  }

  for (let i = 0; i < count * 2; i += 1) {
    out[i] = found[i] ?? 0;
  }

  return count;
}

const windowScratch = new Float64Array(4);

// A rectangle (minX, minY, maxX, maxY) grown to hold a point
function take(out: Float64Array, x: number, y: number): void {
  out[0] = Math.min(out[0] ?? 0, x);
  out[1] = Math.min(out[1] ?? 0, y);
  out[2] = Math.max(out[2] ?? 0, x);
  out[3] = Math.max(out[3] ?? 0, y);
}

// Grown to hold an end, its stub and its brick
function takeEnd(out: Float64Array, e: RouteEnd): void {
  take(out, e.x, e.y);
  take(out, outerX(e), outerY(e));

  if (e.side !== FREE) {
    take(out, e.left, e.top);
    take(out, e.left + e.width, e.top + e.height);
  }
}

// The search kept out of an anchored end's brick, grown a hair less than the stub so the stub's
// end lies outside it
function wallOf(e: RouteEnd): void {
  if (e.side === FREE) {
    return;
  }

  const grow = STUB - 1e-3;
  walls[wallCount * 4] = e.left - grow;
  walls[wallCount * 4 + 1] = e.top - grow;
  walls[wallCount * 4 + 2] = e.left + e.width + grow;
  walls[wallCount * 4 + 3] = e.top + e.height + grow;
  wallCount += 1;
}

// The joins of a route shaped by hand: a route computed from an end to its nearest bend, and a
// bend as a free end
const join = new Float64Array(MAX_ANY_ROUTE_POINTS * 2);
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
  obstacles: ArrayLike<number> | undefined,
  obstacleCount: number,
  search: boolean,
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
    undefined,
    0,
    0,
    obstacles,
    obstacleCount,
    search,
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
  const last = routeArrow(
    join,
    freeEnd(bendEnd, lx, ly),
    end,
    undefined,
    0,
    0,
    obstacles,
    obstacleCount,
    search,
  );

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

/**
 * routeStraight
 *
 * Args:    out: the route written; start, end: the ends
 * Returns: 2: the straight line from the start's anchor (or free end) to the end's
 */
export function routeStraight(
  out: Float64Array | Float32Array,
  start: RouteEnd,
  end: RouteEnd,
): number {
  out[0] = start.x;
  out[1] = start.y;
  out[2] = end.x;
  out[3] = end.y;

  return 2;
}

// The shortest and longest a curve's handle is, in board units, and its share of the distance
// between the points it joins
const HANDLE_MIN = 24;
const HANDLE_MAX = 400;
const HANDLE_SHARE = 0.4;

// The way an end leaves the curve, from the end towards the point it goes to: out of its side,
// perpendicular to it, when anchored; towards (tx, ty) when free. Written into `leave`
const leave = new Float64Array(2);

function leaving(end: RouteEnd, tx: number, ty: number): void {
  if (end.side !== FREE) {
    leave[0] = dx(end.side);
    leave[1] = dy(end.side);
    return;
  }

  const length = Math.hypot(tx - end.x, ty - end.y);
  leave[0] = length > 0 ? (tx - end.x) / length : 1;
  leave[1] = length > 0 ? (ty - end.y) / length : 0;
}

// A handle's length on a piece whose ends are `chord` apart
function handleOf(chord: number): number {
  return Math.min(Math.max(chord * HANDLE_SHARE, HANDLE_MIN), HANDLE_MAX);
}

/**
 * routeCurve
 *
 * Args:
 *   - out:        the curve written: its start, then for each cubic piece its two handles' ends
 *                 and its end, x then y (MAX_CURVE_POINTS × 2 values at least)
 *   - start, end: the ends
 *   - points:     the points shaped by hand it passes through, x then y
 *   - count:      their number
 *
 * Returns: the curve's number of points, 1 + 3 × its pieces
 * Purpose: one smooth curve from the start to the end (docs/specs/arrow-heads-and-curves.md, Key
 * functionality 2): an anchored end leaves its side perpendicular to it, a free end towards the
 * next point; each end's handle 0.4 × the distance to the next point, between 24 and 400 units;
 * through the points with Catmull–Rom tangents. No allocation
 */
export function routeCurve(
  out: Float64Array | Float32Array,
  start: RouteEnd,
  end: RouteEnd,
  points: ArrayLike<number> | undefined,
  count: number,
): number {
  const n = points ? count : 0;
  // The points the curve passes through: the start, the points, the end
  const px = (i: number): number =>
    i === 0 ? start.x : i === n + 1 ? end.x : (points?.[(i - 1) * 2] ?? 0);
  const py = (i: number): number =>
    i === 0 ? start.y : i === n + 1 ? end.y : (points?.[(i - 1) * 2 + 1] ?? 0);

  out[0] = start.x;
  out[1] = start.y;

  for (let i = 0; i <= n; i += 1) {
    const x0 = px(i);
    const y0 = py(i);
    const x3 = px(i + 1);
    const y3 = py(i + 1);
    const chord = Math.hypot(x3 - x0, y3 - y0);
    let x1: number;
    let y1: number;
    let x2: number;
    let y2: number;

    if (i === 0) {
      leaving(start, x3, y3);
      const handle = handleOf(chord);
      x1 = x0 + (leave[0] ?? 0) * handle;
      y1 = y0 + (leave[1] ?? 0) * handle;
    } else {
      // Catmull–Rom: the tangent at a point along the line between its neighbours
      x1 = x0 + (x3 - px(i - 1)) / 6;
      y1 = y0 + (y3 - py(i - 1)) / 6;
    }

    if (i === n) {
      leaving(end, x0, y0);
      const handle = handleOf(chord);
      x2 = x3 + (leave[0] ?? 0) * handle;
      y2 = y3 + (leave[1] ?? 0) * handle;
    } else {
      x2 = x3 - (px(i + 2) - x0) / 6;
      y2 = y3 - (py(i + 2) - y0) / 6;
    }

    const at = 2 + i * 6;
    out[at] = x1;
    out[at + 1] = y1;
    out[at + 2] = x2;
    out[at + 3] = y2;
    out[at + 4] = x3;
    out[at + 5] = y3;
  }

  return 1 + 3 * (n + 1);
}

/**
 * curvePoint, curveTangent
 *
 * Args:
 *   - curve, base: a curve's points (routeCurve), from `base`
 *   - piece:       one of its cubic pieces, from 0
 *   - t:           a place along it, 0 to 1
 *   - out:         written
 *
 * Purpose: out set to the piece's point at t; to its direction there, of length 1 (the chord's
 * when the piece has none there)
 */
export function curvePoint(
  curve: ArrayLike<number>,
  base: number,
  piece: number,
  t: number,
  out: { x: number; y: number },
): void {
  const at = base + piece * 6;
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  out.x =
    a * (curve[at] ?? 0) +
    b * (curve[at + 2] ?? 0) +
    c * (curve[at + 4] ?? 0) +
    d * (curve[at + 6] ?? 0);
  out.y =
    a * (curve[at + 1] ?? 0) +
    b * (curve[at + 3] ?? 0) +
    c * (curve[at + 5] ?? 0) +
    d * (curve[at + 7] ?? 0);
}

export function curveTangent(
  curve: ArrayLike<number>,
  base: number,
  piece: number,
  t: number,
  out: { x: number; y: number },
): void {
  const at = base + piece * 6;
  const u = 1 - t;
  const a = 3 * u * u;
  const b = 6 * u * t;
  const c = 3 * t * t;
  const v = (k: number): number => curve[at + k] ?? 0;
  let x = a * (v(2) - v(0)) + b * (v(4) - v(2)) + c * (v(6) - v(4));
  let y = a * (v(3) - v(1)) + b * (v(5) - v(3)) + c * (v(7) - v(5));
  let length = Math.hypot(x, y);

  if (length === 0) {
    x = v(6) - v(0);
    y = v(7) - v(1);
    length = Math.hypot(x, y);
  }

  out.x = length > 0 ? x / length : 1;
  out.y = length > 0 ? y / length : 0;
}

/**
 * curveSteps
 *
 * Args:    curve, base: a curve's points; piece: one of its cubic pieces
 * Returns: the straight steps it is flattened into: more as its control polygon is longer, from 4
 * to FLAT_STEPS
 */
export function curveSteps(curve: ArrayLike<number>, base: number, piece: number): number {
  const at = base + piece * 6;
  let length = 0;

  for (let k = 0; k < 3; k += 1) {
    length += Math.hypot(
      (curve[at + k * 2 + 2] ?? 0) - (curve[at + k * 2] ?? 0),
      (curve[at + k * 2 + 3] ?? 0) - (curve[at + k * 2 + 1] ?? 0),
    );
  }

  return Math.min(Math.max(Math.ceil(length / 12), 4), FLAT_STEPS);
}

const flatPoint = { x: 0, y: 0 };

/**
 * flattenCurve
 *
 * Args:
 *   - out:         the polyline written, x then y (MAX_FLAT_POINTS × 2 values at least)
 *   - curve, base: a curve's points (routeCurve), from `base`
 *   - count:       their number
 *
 * Returns: the polyline's number of points: the curve in short straight steps (curveSteps), for
 * the hit test, the rectangle selection and the label's place by length
 */
export function flattenCurve(
  out: Float64Array,
  curve: ArrayLike<number>,
  base: number,
  count: number,
): number {
  const pieces = Math.max((count - 1) / 3, 0);
  out[0] = curve[base] ?? 0;
  out[1] = curve[base + 1] ?? 0;
  let n = 1;

  for (let piece = 0; piece < pieces; piece += 1) {
    const steps = curveSteps(curve, base, piece);

    for (let k = 1; k <= steps; k += 1) {
      curvePoint(curve, base, piece, k / steps, flatPoint);
      out[n * 2] = flatPoint.x;
      out[n * 2 + 1] = flatPoint.y;
      n += 1;
    }
  }

  return n;
}

/**
 * curveMiddle
 *
 * Args:    curve, base: a curve's points; piece: one of its cubic pieces; out: written
 * Purpose: out set to the piece's middle, where its pill is drawn (t = 0.5)
 */
export function curveMiddle(
  curve: ArrayLike<number>,
  base: number,
  piece: number,
  out: { x: number; y: number },
): void {
  curvePoint(curve, base, piece, 0.5, out);
}

/**
 * pointNearChord
 *
 * Args:    x0, y0, x, y, x1, y1: a point (x, y) and its neighbours; reach: in board units
 * Returns: whether the point lies within `reach` of the straight line between its neighbours (a
 * curve's point dropped there is removed)
 */
export function pointNearChord(
  x0: number,
  y0: number,
  x: number,
  y: number,
  x1: number,
  y1: number,
  reach: number,
): boolean {
  const length = Math.hypot(x1 - x0, y1 - y0);

  if (length === 0) {
    return Math.hypot(x - x0, y - y0) <= reach;
  }

  const t = Math.min(Math.max(((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / length ** 2, 0), 1);
  return Math.hypot(x - (x0 + (x1 - x0) * t), y - (y0 + (y1 - y0) * t)) <= reach;
}
