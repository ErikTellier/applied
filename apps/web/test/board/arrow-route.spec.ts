// The route of an arrow (docs/specs/arrows.md, Key functionality 3 and 6): straight when the ends
// face each other, a Z when they are offset; whatever the sides and the bricks' places, an
// orthogonal route from end to end, leaving and entering its anchored ends perpendicular to
// their sides, never crossing its own two bricks, with four bends at most. The anchor nearest
// the pointer, snapped to a side's middle.
import { SIDE_E, SIDE_N, SIDE_S, SIDE_W } from '@applied/contracts/arrow';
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
