// The route of an arrow (docs/specs/arrows.md, Key functionality 3 and 6): straight when the ends
// face each other, a Z when they are offset; whatever the sides and the bricks' places, an
// orthogonal route from end to end, leaving and entering its anchored ends perpendicular to
// their sides, never crossing its own two bricks, with four bends at most. The anchor nearest
// the pointer, snapped to a side's middle.
import { SIDE_E, SIDE_N, SIDE_S, SIDE_W } from '@applied/contracts/arrow';
import { SHAPE_DIAMOND, SHAPE_ELLIPSE, SHAPE_RECTANGLE } from '@applied/contracts/brick';
import { DEFAULT_LOOK, packLook } from '@applied/contracts/look';
import {
  anchorEnd,
  freeEnd,
  MAX_ROUTE_POINTS,
  nearestAnchor,
  routeArrow,
  routeEnd,
  STUB,
  type RouteEnd,
} from '../../src/board/arrow-route.js';

const out = new Float64Array(MAX_ROUTE_POINTS * 2);

// The route's points as pairs
function route(start: RouteEnd, end: RouteEnd): [number, number][] {
  const count = routeArrow(out, start, end);
  return Array.from({ length: count }, (_, i) => [out[i * 2] ?? 0, out[i * 2 + 1] ?? 0]);
}

// A brick of 120 × 60 at (x, y), anchored at the middle of a side
const at = (x: number, y: number, side: number, along = 0.5): RouteEnd =>
  anchorEnd(routeEnd(), x, y, 120, 60, side, along);

describe('routeArrow', () => {
  it('goes straight between two sides facing each other', () => {
    expect(route(at(0, 0, SIDE_E), at(300, 0, SIDE_W))).toEqual([
      [120, 30],
      [300, 30],
    ]);
  });

  it('takes a Z through the middle when the facing sides are offset', () => {
    expect(route(at(0, 0, SIDE_E), at(300, 100, SIDE_W))).toEqual([
      [120, 30],
      [210, 30],
      [210, 130],
      [300, 130],
    ]);
  });

  it('takes an L between a side and a side across', () => {
    expect(route(at(0, 0, SIDE_E), at(300, 200, SIDE_N))).toEqual([
      [120, 30],
      [360, 30],
      [360, 200],
    ]);
  });

  it('goes around when the end faces away', () => {
    const points = route(at(0, 0, SIDE_E), at(-300, 0, SIDE_W));

    expect(points[0]).toEqual([120, 30]);
    expect(points.at(-1)).toEqual([-300, 30]);
    // Leaves rightward, enters the left side going right
    expect(points[1]).toEqual([120 + STUB, 30]);
    expect(points.at(-2)).toEqual([-300 - STUB, expect.any(Number)]);
  });

  it('joins free ends with an L', () => {
    const start = freeEnd(routeEnd(), 0, 0);
    const end = freeEnd(routeEnd(), 100, 50);

    expect(route(start, end)).toHaveLength(3);
  });

  it('keeps every rule for every pair of sides, wherever the bricks lie', () => {
    const sides = [SIDE_N, SIDE_E, SIDE_S, SIDE_W];
    let routes = 0;

    for (const s0 of sides) {
      for (const s1 of sides) {
        for (let gx = -2; gx <= 2; gx += 1) {
          for (let gy = -2; gy <= 2; gy += 1) {
            // The second brick around the first, never overlapping it
            if (Math.abs(gx) < 1 && Math.abs(gy) < 1) {
              continue;
            }

            const start = at(0, 0, s0, 0.3);
            const end = at(gx * 200, gy * 130, s1, 0.7);
            const points = route(start, end);
            const label = `${String(s0)}→${String(s1)} at ${String(gx)},${String(gy)}`;
            routes += 1;

            expect(points[0], label).toEqual([start.x, start.y]);
            expect(points.at(-1), label).toEqual([end.x, end.y]);
            expect(points.length - 2, `${label}: bends`).toBeLessThanOrEqual(4);

            for (let i = 1; i < points.length; i += 1) {
              const [x0, y0] = points[i - 1] ?? [0, 0];
              const [x1, y1] = points[i] ?? [0, 0];
              expect(x0 === x1 || y0 === y1, `${label}: orthogonal`).toBe(true);

              for (const brick of [start, end]) {
                const inside =
                  Math.max(x0, x1) > brick.left + 0.5 &&
                  Math.min(x0, x1) < brick.left + brick.width - 0.5 &&
                  Math.max(y0, y1) > brick.top + 0.5 &&
                  Math.min(y0, y1) < brick.top + brick.height - 0.5;
                expect(inside, `${label}: segment ${String(i)} crosses a brick`).toBe(false);
              }
            }

            // Out of the start's side, into the end's
            const [, second = [0, 0]] = points;
            const before = points.at(-2) ?? [0, 0];
            expect(outward(s0, second[0] - start.x, second[1] - start.y), `${label}: leaves`).toBe(
              true,
            );
            expect(outward(s1, before[0] - end.x, before[1] - end.y), `${label}: enters`).toBe(
              true,
            );
          }
        }
      }
    }

    expect(routes).toBe(16 * 24);
  });
});

describe('an outline’s anchors (docs/specs/shape-settings.md, item 7)', () => {
  it('puts a hexagon’s left middle on its point, a parallelogram’s on its slanted side', () => {
    const hexagon = packLook({ ...DEFAULT_LOOK, corners: 1, points: 2 });
    const left = anchorEnd(routeEnd(), 0, 0, 200, 100, SIDE_W, 0.5, SHAPE_RECTANGLE, 0, hexagon);
    expect(left.x).toBeCloseTo(0, 6);
    expect(left.y).toBeCloseTo(50, 6);
    // Its top's middle stays on the box's top
    const top = anchorEnd(routeEnd(), 0, 0, 200, 100, SIDE_N, 0.5, SHAPE_RECTANGLE, 0, hexagon);
    expect(top.y).toBeCloseTo(0, 6);

    // Leaning 15 % at its top (15 units), square-cornered: its left middle is 7.5 units in
    const slanted = packLook({ ...DEFAULT_LOOK, corners: 1, slant: 1 });
    const end = anchorEnd(routeEnd(), 0, 0, 200, 100, SIDE_W, 0.5, SHAPE_RECTANGLE, 0, slanted);
    expect(end.x).toBeCloseTo(7.5, 6);
    expect(end.y).toBeCloseTo(50, 6);
    expect(end.inset).toBeCloseTo(7.5, 6);
  });
});

describe('an ellipse’s anchors (docs/specs/ellipse.md)', () => {
  // An ellipse inscribed in a box of 200 × 100 at the origin
  const on = (side: number, along: number): RouteEnd =>
    anchorEnd(routeEnd(), 0, 0, 200, 100, side, along, SHAPE_ELLIPSE);

  it('puts the middles on its top, right, bottom and left points', () => {
    expect(on(SIDE_N, 0.5)).toMatchObject({ x: 100, y: 0, inset: 0 });
    expect(on(SIDE_E, 0.5)).toMatchObject({ x: 200, y: 50, inset: 0 });
    expect(on(SIDE_S, 0.5)).toMatchObject({ x: 100, y: 100, inset: 0 });
    expect(on(SIDE_W, 0.5)).toMatchObject({ x: 0, y: 50, inset: 0 });
  });

  it('puts a place along a side on the outline, under it', () => {
    // At a quarter of the top: x = 50, on the upper half of the ellipse
    const end = on(SIDE_N, 0.25);
    const y = 50 - 50 * Math.sqrt(1 - 0.25);

    expect(end.x).toBe(50);
    expect(end.y).toBeCloseTo(y, 9);
    expect(end.inset).toBeCloseTo(y, 9);
    expect(((end.x - 100) / 100) ** 2 + ((end.y - 50) / 50) ** 2).toBeCloseTo(1, 9);
  });

  it('leaves the outline straight out of its side, through the box’s edge, then as a rectangle', () => {
    const start = on(SIDE_E, 0.25);
    const end = anchorEnd(routeEnd(), 600, 0, 120, 60, SIDE_W, 0.5);
    const points = route(start, end);

    expect(points[0]).toEqual([start.x, start.y]);
    // Straight out of the east side to STUB beyond the box, never back into it
    expect(points[1]?.[1]).toBe(start.y);
    expect(points[1]?.[0]).toBeGreaterThanOrEqual(200 + STUB);
    expect(points.at(-1)).toEqual([600, 30]);
  });

  it('takes the side of the quarter the pointer is in, snapped to its middle', () => {
    const anchor = { side: 0, at: 0 };

    expect(nearestAnchor(anchor, 0, 0, 200, 100, 60, 2, 4, SHAPE_ELLIPSE)).toEqual({
      side: SIDE_N,
      at: 0.3,
    });
    expect(nearestAnchor(anchor, 0, 0, 200, 100, 198, 52, 4, SHAPE_ELLIPSE)).toEqual({
      side: SIDE_E,
      at: 0.5,
    });
    expect(nearestAnchor(anchor, 0, 0, 200, 100, 5, 30, 4, SHAPE_ELLIPSE)).toEqual({
      side: SIDE_W,
      at: 0.3,
    });
  });
});

describe('a diamond’s anchors (docs/specs/diamond-and-colours.md)', () => {
  // A diamond in a box of 200 × 100 at the origin
  const on = (side: number, along: number): RouteEnd =>
    anchorEnd(routeEnd(), 0, 0, 200, 100, side, along, SHAPE_DIAMOND);

  it('puts the middles on its four corners', () => {
    expect(on(SIDE_N, 0.5)).toMatchObject({ x: 100, y: 0, inset: 0 });
    expect(on(SIDE_E, 0.5)).toMatchObject({ x: 200, y: 50, inset: 0 });
    expect(on(SIDE_S, 0.5)).toMatchObject({ x: 100, y: 100, inset: 0 });
    expect(on(SIDE_W, 0.5)).toMatchObject({ x: 0, y: 50, inset: 0 });
  });

  it('puts a place along a side on the outline, under it', () => {
    // At a quarter of the top: halfway down the upper-left edge
    const end = on(SIDE_N, 0.25);

    expect(end.x).toBe(50);
    expect(end.y).toBeCloseTo(25, 9);
    expect(Math.abs(end.x - 100) / 100 + Math.abs(end.y - 50) / 50).toBeCloseTo(1, 9);
  });

  it('takes the side of the quarter the pointer is in, as an ellipse does', () => {
    expect(nearestAnchor({ side: 0, at: 0 }, 0, 0, 200, 100, 198, 52, 4, SHAPE_DIAMOND)).toEqual({
      side: SIDE_E,
      at: 0.5,
    });
  });
});

describe('nearestAnchor', () => {
  const anchor = { side: 0, at: 0 };

  it('takes the side nearest the point, the place along it', () => {
    expect(nearestAnchor(anchor, 0, 0, 200, 100, 150, -5, 4)).toEqual({ side: SIDE_N, at: 0.75 });
    expect(nearestAnchor(anchor, 0, 0, 200, 100, 205, 20, 4)).toEqual({ side: SIDE_E, at: 0.2 });
    expect(nearestAnchor(anchor, 0, 0, 200, 100, 50, 98, 4)).toEqual({ side: SIDE_S, at: 0.25 });
  });

  it('snaps to a side’s middle within the snap', () => {
    expect(nearestAnchor(anchor, 0, 0, 200, 100, 103, -5, 4)).toEqual({ side: SIDE_N, at: 0.5 });
    expect(nearestAnchor(anchor, 0, 0, 200, 100, 105, -5, 4)).toEqual({
      side: SIDE_N,
      at: 0.525,
    });
  });
});

// Whether a move goes straight out of a side
function outward(side: number, mx: number, my: number): boolean {
  switch (side) {
    case SIDE_N:
      return my < 0 && mx === 0;
    case SIDE_S:
      return my > 0 && mx === 0;
    case SIDE_E:
      return mx > 0 && my === 0;
    default:
      return mx < 0 && my === 0;
  }
}
