// The grips of an arrow selected (docs/specs/arrows.md, Key functionality 7 and 9; arrow-shaping.md):
// a pill on every segment; a segment dragged across its axis, split when it holds an end; the
// route tidied at the drop and turned into bends; routed again through them as its bricks move;
// the free ends and the bends moved with the selection.
import { HEAD_ARROW, MAX_BENDS, SIDE_E, SIDE_N, SIDE_W } from '@applied/contracts/arrow';
import { SHAPE_ELLIPSE } from '@applied/contracts/brick';
import {
  anchorEnd,
  dragSegment,
  FREE,
  freeEnd,
  MAX_SHAPED_POINTS,
  routeArrow,
  routeBends,
  routeEnd,
  segmentGrip,
  STUB,
  tidyRoute,
  type SegmentGrip,
} from '../../src/board/arrow-route.js';
import type { PageArrow } from '../../src/board/arrows.js';
import { movedArrow } from '../../src/board/selection.js';

// Brick A at (0, 0) 100 × 50, its right side's middle; brick B at (300, 150) 100 × 50, its left
// side's middle (B moved down by `down`)
const ends = (down = 0) => ({
  start: anchorEnd(routeEnd(), 0, 0, 100, 50, SIDE_E, 0.5),
  end: anchorEnd(routeEnd(), 300, 150 + down, 100, 50, SIDE_W, 0.5),
});
const points = (route: Float64Array, count: number): number[][] =>
  Array.from({ length: count }, (_, i) => [route[i * 2] ?? 0, route[i * 2 + 1] ?? 0]);

// The route computed from the ends: a Z through x 200
const Z = [
  [100, 25],
  [200, 25],
  [200, 175],
  [300, 175],
];

// The bends of a route, as stored
function bendsOf(route: Float64Array, count: number): number[] {
  const out = new Float64Array(MAX_BENDS * 2);
  const n = routeBends(out, route, count, SIDE_E, SIDE_W);
  return n < 0 ? [] : Array.from(out.subarray(0, n * 2));
}

describe('routing through bends', () => {
  it('routes the bends of a computed route into the same route', () => {
    const { start, end } = ends();
    const route = new Float64Array(MAX_SHAPED_POINTS * 2);
    const count = routeArrow(route, start, end);
    expect(points(route, count)).toEqual(Z);

    const bends = bendsOf(route, count);
    expect(bends).toEqual([200, 25, 200, 175]);
    const again = new Float64Array(MAX_SHAPED_POINTS * 2);
    expect(points(again, routeArrow(again, start, end, bends, 2))).toEqual(Z);
  });

  it('keeps the bends where they are as a brick moves, joining its stub at right angles', () => {
    const { start, end } = ends(100);
    const route = new Float64Array(MAX_SHAPED_POINTS * 2);
    const count = routeArrow(route, start, end, [116, -40, 200, -40, 200, 175], 3);

    expect(points(route, count)).toEqual([
      [100, 25],
      [116, 25],
      [116, -40],
      [200, -40],
      [200, 275],
      [300, 275],
    ]);
  });
});

// Whether a route goes through a brick's inside, or turns back along itself
function through(
  route: Float64Array,
  count: number,
  left: number,
  top: number,
  w: number,
  h: number,
): boolean {
  for (let i = 1; i < count; i += 1) {
    const [x0, y0, x1, y1] = [
      route[i * 2 - 2] ?? 0,
      route[i * 2 - 1] ?? 0,
      route[i * 2] ?? 0,
      route[i * 2 + 1] ?? 0,
    ];

    if (
      Math.max(x0, x1) > left + 0.5 &&
      Math.min(x0, x1) < left + w - 0.5 &&
      Math.max(y0, y1) > top + 0.5 &&
      Math.min(y0, y1) < top + h - 0.5
    ) {
      return true;
    }
  }

  return false;
}

function foldsBack(route: Float64Array, count: number): boolean {
  for (let i = 2; i < count; i += 1) {
    const dx0 = (route[i * 2 - 2] ?? 0) - (route[i * 2 - 4] ?? 0);
    const dy0 = (route[i * 2 - 1] ?? 0) - (route[i * 2 - 3] ?? 0);
    const dx1 = (route[i * 2] ?? 0) - (route[i * 2 - 2] ?? 0);
    const dy1 = (route[i * 2 + 1] ?? 0) - (route[i * 2 - 1] ?? 0);

    if (dx0 * dx1 < 0 || dy0 * dy1 < 0) {
      return true;
    }
  }

  return false;
}

describe('a shaped route as its bricks move past its bends', () => {
  // The Z's start segment split up to y -40 (dragSegment above)
  const shaped = [116, -40, 200, -40, 200, 175];

  it('goes around the end brick moved left of the last bend', () => {
    const start = anchorEnd(routeEnd(), 0, 0, 100, 50, SIDE_E, 0.5);
    const end = anchorEnd(routeEnd(), 50, 150, 100, 50, SIDE_W, 0.5);
    const route = new Float64Array(MAX_SHAPED_POINTS * 2);
    const count = routeArrow(route, start, end, shaped, 3);

    expect(through(route, count, 50, 150, 100, 50)).toBe(false);
    expect(foldsBack(route, count)).toBe(false);
    expect(points(route, count).at(-1)).toEqual([50, 175]);
    // The bends kept where they are
    expect(points(route, count)).toContainEqual([200, -40]);
  });

  it('skips the bends its end brick has gone past, and finds them again when it is back', () => {
    const start = anchorEnd(routeEnd(), 0, 0, 100, 50, SIDE_E, 0.5);
    const route = new Float64Array(MAX_SHAPED_POINTS * 2);
    // Up above the Z's last bends, left of its middle: no loop out to them and back
    const above = anchorEnd(routeEnd(), 40, -100, 100, 50, SIDE_W, 0.5);
    let count = routeArrow(route, start, above, shaped, 3);

    expect(points(route, count)).not.toContainEqual([200, 175]);
    expect(points(route, count)).not.toContainEqual([200, -40]);
    expect(foldsBack(route, count)).toBe(false);
    expect(points(route, count).at(-1)).toEqual([40, -75]);

    // Back where it was: the shape as it was made
    const back = anchorEnd(routeEnd(), 300, 150, 100, 50, SIDE_W, 0.5);
    count = routeArrow(route, start, back, shaped, 3);

    expect(points(route, count)).toEqual([
      [100, 25],
      [116, 25],
      [116, -40],
      [200, -40],
      [200, 175],
      [300, 175],
    ]);
  });

  it('goes around the start brick moved past the first bend', () => {
    const start = anchorEnd(routeEnd(), 300, 250, 100, 50, SIDE_E, 0.5);
    const end = anchorEnd(routeEnd(), 300, 150, 100, 50, SIDE_W, 0.5);
    const route = new Float64Array(MAX_SHAPED_POINTS * 2);
    const count = routeArrow(route, start, end, shaped, 3);

    expect(points(route, count)[0]).toEqual([400, 275]);
    expect(through(route, count, 300, 250, 100, 50)).toBe(false);
    expect(foldsBack(route, count)).toBe(false);
  });
});

describe('dragSegment', () => {
  const grip: SegmentGrip = { x: 0, y: 0, length: 0, vertical: false };

  it('gives every segment a grip, ends included', () => {
    const route = new Float64Array(Z.flat());

    expect(segmentGrip(grip, route, 4, 0)).toBe(true);
    expect(grip).toEqual({ x: 150, y: 25, length: 100, vertical: false });
    expect(segmentGrip(grip, route, 4, 1)).toBe(true);
    expect(grip).toEqual({ x: 200, y: 100, length: 150, vertical: true });
    expect(segmentGrip(grip, route, 4, 2)).toBe(true);
    expect(segmentGrip(grip, route, 4, 3)).toBe(false);
  });

  it('moves a middle segment across its axis, its neighbours stretched', () => {
    const out = new Float64Array(MAX_SHAPED_POINTS * 2);
    const count = dragSegment(out, new Float64Array(Z.flat()), 4, 1, 250);

    expect(points(out, count)).toEqual([
      [100, 25],
      [250, 25],
      [250, 175],
      [300, 175],
    ]);
  });

  it('splits a segment holding an end: a stub kept from the end, two bends added', () => {
    const out = new Float64Array(MAX_SHAPED_POINTS * 2);
    const count = dragSegment(out, new Float64Array(Z.flat()), 4, 0, -40);

    expect(points(out, count)).toEqual([
      [100, 25],
      [116, 25],
      [116, -40],
      [200, -40],
      [200, 175],
      [300, 175],
    ]);
    // Its bends route again into it: the start's stub is not stored, it follows the brick
    const bends = bendsOf(out, count);
    expect(bends).toEqual([116, -40, 200, -40, 200, 175]);
    const { start, end } = ends();
    const again = new Float64Array(MAX_SHAPED_POINTS * 2);
    expect(points(again, routeArrow(again, start, end, bends, 3))).toEqual(points(out, count));
  });

  it('splits a straight line at both ends', () => {
    const out = new Float64Array(MAX_SHAPED_POINTS * 2);
    const count = dragSegment(out, new Float64Array([0, 0, 200, 0]), 2, 0, 50);

    expect(points(out, count)).toEqual([
      [0, 0],
      [16, 0],
      [16, 50],
      [184, 50],
      [184, 0],
      [200, 0],
    ]);
  });
});

describe('tidyRoute', () => {
  it('merges a segment shorter than 4 units away, and the points left in line', () => {
    const route = new Float64Array(MAX_SHAPED_POINTS * 2);
    route.set([100, 25, 116, 25, 116, -40, 200, -40, 200, -38, 260, -38, 260, 175, 300, 175]);
    const count = tidyRoute(route, 8, SIDE_E, SIDE_W);

    expect(points(route, count)).toEqual([
      [100, 25],
      [116, 25],
      [116, -40],
      [260, -40],
      [260, 175],
      [300, 175],
    ]);
  });

  it('never moves an end nor its stub', () => {
    const route = new Float64Array(MAX_SHAPED_POINTS * 2);
    route.set([100, 25, 116, 25, 116, 27, 300, 27]);
    const count = tidyRoute(route, 4, SIDE_E, FREE);

    expect(points(route, count).slice(0, 2)).toEqual([
      [100, 25],
      [116, 25],
    ]);
    expect(points(route, count).at(-1)).toEqual([300, 27]);
  });
});

describe('routeBends', () => {
  it('refuses a route of more than MAX_BENDS bends', () => {
    // A staircase of 19 inner points between two free ends
    const route = new Float64Array(21 * 2);

    for (let i = 0; i < 21; i += 1) {
      route[i * 2] = Math.ceil(i / 2) * 10;
      route[i * 2 + 1] = Math.floor(i / 2) * 10;
    }

    expect(routeBends(new Float64Array(MAX_BENDS * 2), route, 21, FREE, FREE)).toBe(-1);
  });

  it('keeps every inner point of a route between free ends', () => {
    const { start, end } = { start: freeEnd(routeEnd(), 0, 0), end: freeEnd(routeEnd(), 100, 60) };
    const route = new Float64Array(MAX_SHAPED_POINTS * 2);
    const count = routeArrow(route, start, end, [50, 0, 50, 60], 2);

    expect(points(route, count)).toEqual([
      [0, 0],
      [50, 0],
      [50, 60],
      [100, 60],
    ]);
    const out = new Float64Array(MAX_BENDS * 2);
    expect(routeBends(out, route, count, FREE, FREE)).toBe(2);
  });

  it('leaves out the stub of an end inside an ellipse, STUB past its box', () => {
    // Out of the ellipse's east side, then down and back west to a brick below
    const start = anchorEnd(routeEnd(), 0, 0, 200, 100, SIDE_E, 0.25, SHAPE_ELLIPSE);
    const end = anchorEnd(routeEnd(), 0, 300, 100, 50, SIDE_N, 0.5);
    const route = new Float64Array(MAX_SHAPED_POINTS * 2);
    const count = routeArrow(route, start, end);
    const out = new Float64Array(MAX_BENDS * 2);

    // Its first turn is the stub, STUB past the box's edge: it follows the brick, not a bend
    expect(route[2]).toBeCloseTo(200 + STUB, 9);
    expect(routeBends(out, route, count, SIDE_E, SIDE_N, start.inset, end.inset)).toBe(count - 4);
    expect(routeBends(out, route, count, SIDE_E, SIDE_N)).toBe(count - 3);
  });
});

describe('movedArrow', () => {
  const free = (x: number, y: number): PageArrow['start'] => ({
    brick: null,
    side: 0,
    at: 0.5,
    x,
    y,
  });
  const on = (brick: string, side: number): PageArrow['start'] => ({
    brick,
    side,
    at: 0.5,
    x: 0,
    y: 0,
  });
  const arrow = (start: PageArrow['start'], end: PageArrow['start']): PageArrow => ({
    locked: false,
    role: 0,
    start,
    end,
    width: 0,
    dashed: false,
    startHead: 0,
    endHead: HEAD_ARROW,
    route: 0,
    bends: [140, 0, 140, 30],
    text: '',
    textSize: 1,
    labelAt: 0.5,
    color: 0,
    groups: [],
  });

  it('moves the free ends, and the bends when both ends move', () => {
    const moved = movedArrow(
      { fields: arrow(free(0, 0), on('#1', SIDE_W)) },
      10,
      5,
      (b) => b === '#1',
    );

    expect(moved?.start).toEqual(free(10, 5));
    expect(moved?.end).toEqual(on('#1', SIDE_W));
    expect(moved?.bends).toEqual([150, 5, 150, 35]);
  });

  it('keeps the bends when an end stays on a brick not moved', () => {
    const moved = movedArrow({ fields: arrow(free(0, 0), on('#2', SIDE_E)) }, 10, 5, () => false);

    expect(moved?.start).toEqual(free(10, 5));
    expect(moved?.bends).toEqual([140, 0, 140, 30]);
  });

  it('changes nothing of an arrow between two bricks not moved', () => {
    expect(
      movedArrow({ fields: arrow(on('#1', SIDE_E), on('#2', SIDE_W)) }, 10, 5, () => false),
    ).toBeUndefined();
  });
});
