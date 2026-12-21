// The line from an object to where its press leads (docs/specs/variables-and-prefabs.md, step 5),
// as the path of the board's SVG overlay: a curve leaving the object's right side level and
// reaching its target level, cut to what the board shows. A target far off the screen, as a
// screen on another page always is (each page is a region of the board millions of units away),
// put the curve's end hundreds of millions of pixels away: the browser then drew its dashes along
// the whole of it, a second for each tile of the screen, during which the page could neither be
// drawn nor left. Pure, so the cut is tested without a DOM.

/**
 * LinkPoint
 *
 * Usage:  a point on the screen, in CSS pixels from the board's top-left corner.
 */
export interface LinkPoint {
  x: number;
  y: number;
}

// A cubic Bézier curve: its start, its two control points, its end
type Cubic = readonly [LinkPoint, LinkPoint, LinkPoint, LinkPoint];

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** How far past the board's edges the line is kept, in CSS pixels: its stroke and the curve's
 * turn there stay whole. */
export const LINK_MARGIN_PX = 64;

// The curve's horizontal pull at each end: half the horizontal distance, 40 px at least
const MIN_BEND_PX = 40;

// How many times a piece of the curve is halved at most, looking for where it crosses the box's
// edge: past that, a piece shorter than a pixel at any reach the screen gives
const MAX_DEPTH = 80;

// A piece of curve this small is kept whole, crossing the edge or not
const SMALL_PX = 1;

/**
 * linkPath
 *
 * Args:
 *   - start:    where the line leaves the object, on the screen
 *   - end:      where it reaches its target, on the screen, however far
 *   - viewport: the board's size on the screen, in CSS pixels
 *
 * Returns: the SVG path of the line, cut to the board and LINK_MARGIN_PX around it: one piece for
 * each stretch of the curve that crosses it, "" when none does
 * Purpose: a line as cheap to draw toward a target on another page as toward one beside it
 */
export function linkPath(
  start: LinkPoint,
  end: LinkPoint,
  viewport: { width: number; height: number },
): string {
  const bend = Math.max(MIN_BEND_PX, Math.abs(end.x - start.x) / 2);
  const curve: Cubic = [
    start,
    { x: start.x + bend, y: start.y },
    { x: end.x - bend, y: end.y },
    end,
  ];
  const box: Box = {
    minX: -LINK_MARGIN_PX,
    minY: -LINK_MARGIN_PX,
    maxX: viewport.width + LINK_MARGIN_PX,
    maxY: viewport.height + LINK_MARGIN_PX,
  };
  const spans: [number, number][] = [];
  collectSpans(curve, 0, 1, box, 0, spans);

  return spans
    .map(([from, to]) => {
      const [a, b, c, d] = from === 0 && to === 1 ? curve : between(curve, from, to);
      return `M${String(a.x)} ${String(a.y)} C${String(b.x)} ${String(b.y)} ${String(c.x)} ${String(c.y)} ${String(d.x)} ${String(d.y)}`;
    })
    .join(' ');
}

// The stretches of the curve, from t = `from` to `to`, that cross the box, in order, each joined
// to the one before when they meet. A piece lies within its control points' bounds, so a piece
// whose bounds miss the box is dropped whole, one whose bounds are inside is kept whole, and only
// the pieces across the box's edge are halved: a few dozen halvings in all, however long the curve
function collectSpans(
  piece: Cubic,
  from: number,
  to: number,
  box: Box,
  depth: number,
  spans: [number, number][],
): void {
  const xs = piece.map((point) => point.x);
  const ys = piece.map((point) => point.y);
  const bounds = {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };

  if (
    bounds.maxX < box.minX ||
    bounds.minX > box.maxX ||
    bounds.maxY < box.minY ||
    bounds.minY > box.maxY
  ) {
    return;
  }

  const inside =
    bounds.minX >= box.minX &&
    bounds.maxX <= box.maxX &&
    bounds.minY >= box.minY &&
    bounds.maxY <= box.maxY;
  const small = bounds.maxX - bounds.minX <= SMALL_PX && bounds.maxY - bounds.minY <= SMALL_PX;

  if (inside || small || depth >= MAX_DEPTH) {
    const last = spans[spans.length - 1];

    if (last?.[1] === from) {
      last[1] = to;
    } else {
      spans.push([from, to]);
    }

    return;
  }

  const [first, second] = splitAt(piece, 0.5);
  const middle = (from + to) / 2;
  collectSpans(first, from, middle, box, depth + 1, spans);
  collectSpans(second, middle, to, box, depth + 1, spans);
}

// A curve split at t into the curves before and after it (de Casteljau)
function splitAt([a, b, c, d]: Cubic, t: number): [Cubic, Cubic] {
  const mix = (p: LinkPoint, q: LinkPoint): LinkPoint => ({
    x: p.x + (q.x - p.x) * t,
    y: p.y + (q.y - p.y) * t,
  });
  const ab = mix(a, b);
  const bc = mix(b, c);
  const cd = mix(c, d);
  const abc = mix(ab, bc);
  const bcd = mix(bc, cd);
  const at = mix(abc, bcd);

  return [
    [a, ab, abc, at],
    [at, bcd, cd, d],
  ];
}

// The stretch of a curve from t = from to t = to, itself a cubic curve
function between(curve: Cubic, from: number, to: number): Cubic {
  const [before] = splitAt(curve, to);

  return from === 0 ? before : splitAt(before, from / to)[1];
}
