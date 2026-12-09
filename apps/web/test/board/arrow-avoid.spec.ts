// An elbow arrow's route around the bricks in its way (docs/specs/routing-around-bricks.md):
// today's route when nothing is in its way; around a box 16 units clear, the shorter way, when
// one is; through a gap of 32 or more, around a narrower one; a wall needing more bends found by
// the search; today's route when no way is found; a brick under an end never avoided; the bends
// of a route shaped by hand kept, its joins routed around; straight and curved routes unchanged.
import { ROUTE_CURVED, ROUTE_STRAIGHT, SIDE_E, SIDE_N, SIDE_W } from '@applied/contracts/arrow';
import { CLEARANCE } from '../../src/board/arrow-obstacles.js';
import {
  anchorEnd,
  freeEnd,
  MAX_ANY_ROUTE_POINTS,
  routeArrow,
  routeEnd,
  takeDeferred,
  routeWindow,
  STUB,
  type RouteEnd,
} from '../../src/board/arrow-route.js';

const out = new Float64Array(MAX_ANY_ROUTE_POINTS * 2);

// Boxes (x, y, width, height) as the obstacles' query writes them: grown by the clearance
function grown(...boxes: [number, number, number, number][]): Float64Array {
  return Float64Array.from(
    boxes.flatMap(([x, y, w, h]) => [
      x - CLEARANCE,
      y - CLEARANCE,
      x + w + CLEARANCE,
      y + h + CLEARANCE,
    ]),
  );
}

function route(
  start: RouteEnd,
  end: RouteEnd,
  obstacles?: Float64Array,
  options: { bends?: number[]; kind?: number; search?: boolean } = {},
): [number, number][] {
  takeDeferred();
  const count = routeArrow(
    out,
    start,
    end,
    options.bends,
    (options.bends?.length ?? 0) / 2,
    options.kind ?? 0,
    obstacles,
    (obstacles?.length ?? 0) / 4,
    options.search ?? true,
  );
  return Array.from({ length: count }, (_, i) => [out[i * 2] ?? 0, out[i * 2 + 1] ?? 0]);
}

// Whether a route's segments stay out of boxes grown by `clear` (their edges allowed)
function clearOf(
  points: [number, number][],
  boxes: [number, number, number, number][],
  clear: number,
): boolean {
  return points.slice(1).every(([x1, y1], i) => {
    const [x0, y0] = points[i] ?? [0, 0];

    return boxes.every(
      ([x, y, w, h]) =>
        Math.max(x0, x1) <= x - clear + 1e-6 ||
        Math.min(x0, x1) >= x + w + clear - 1e-6 ||
        Math.max(y0, y1) <= y - clear + 1e-6 ||
        Math.min(y0, y1) >= y + h + clear - 1e-6,
    );
  });
}

// Whether a route passes through a point (a corner, or on one of its segments)
function passesThrough(points: [number, number][], x: number, y: number): boolean {
  return points.slice(1).some(([x1, y1], i) => {
    const [x0, y0] = points[i] ?? [0, 0];

    return (
      x >= Math.min(x0, x1) &&
      x <= Math.max(x0, x1) &&
      y >= Math.min(y0, y1) &&
      y <= Math.max(y0, y1)
    );
  });
}

const bends = (points: [number, number][]): number => points.length - 2;

// A brick of 120 × 60 at (x, y), anchored at the middle of a side
const at = (x: number, y: number, side: number): RouteEnd =>
  anchorEnd(routeEnd(), x, y, 120, 60, side, 0.5);

describe('routeArrow around the bricks', () => {
  it("keeps today's route when nothing is in its way", () => {
    const plain = route(at(0, 0, SIDE_E), at(400, 100, SIDE_W));
    // A box far below the route
    const around = route(at(0, 0, SIDE_E), at(400, 100, SIDE_W), grown([200, 400, 100, 60]));

    expect(around).toEqual(plain);
  });

  it('goes around a box between two ends facing each other, 16 units clear', () => {
    const box: [number, number, number, number] = [200, -10, 100, 70];
    const points = route(at(0, 0, SIDE_E), at(420, 0, SIDE_W), grown(box));

    expect(points[0]).toEqual([120, 30]);
    expect(points.at(-1)).toEqual([420, 30]);
    expect(clearOf(points, [box], CLEARANCE)).toBe(true);
    // Under it, the shorter way (the box reaches further up than down from the line)
    expect(Math.max(...points.map(([, y]) => y))).toBe(60 + CLEARANCE);
    expect(bends(points)).toBeLessThanOrEqual(4);
  });

  it('passes a gap of 32 units or more, and goes around a narrower one', () => {
    // Two boxes above and below the line y = 30, the gap centred on it
    const gapOf = (gap: number): [number, number, number, number][] => [
      [200, -200, 100, 230 - gap / 2],
      [200, 30 + gap / 2, 100, 200],
    ];
    const wide = route(at(0, 0, SIDE_E), at(420, 0, SIDE_W), grown(...gapOf(40)));
    const narrow = route(at(0, 0, SIDE_E), at(420, 0, SIDE_W), grown(...gapOf(24)));

    expect(wide).toEqual([
      [120, 30],
      [420, 30],
    ]);
    expect(narrow.length).toBeGreaterThan(2);
    expect(clearOf(narrow, gapOf(24), CLEARANCE)).toBe(true);
  });

  // A tall wall between the ends, and boxes above and below the start's stub: no Z clears them
  const maze: [number, number, number, number][] = [
    [220, -300, 60, 700],
    [100, -150, 80, 40],
    [100, 150, 80, 40],
  ];

  it('finds a way around a wall that needs more than a Z', () => {
    const points = route(at(0, 0, SIDE_E), at(420, 0, SIDE_W), grown(...maze));

    expect(takeDeferred()).toBe(false);
    // Up between the box over the stub and the wall, over the wall, down to the end
    expect(points[1]).toEqual([204, 30]);
    expect(clearOf(points, maze, CLEARANCE)).toBe(true);
    expect(points[0]).toEqual([120, 30]);
    expect(points.at(-1)).toEqual([420, 30]);
    // Never through its own bricks
    expect(
      clearOf(
        points.slice(1, -1),
        [
          [0, 0, 120, 60],
          [420, 0, 120, 60],
        ],
        0,
      ),
    ).toBe(true);
  });

  it("takes today's route when no way is found within the window", () => {
    // The end ringed by four boxes 8 units from it
    const ring: [number, number, number, number][] = [
      [380, -48, 200, 40],
      [380, 68, 200, 40],
      [372, -48, 40, 156],
      [548, -48, 40, 156],
    ];
    const end = at(420, 0, SIDE_W);
    const plain = route(at(0, 0, SIDE_E), end);
    // Only the rings' boxes not meeting the end's stub count: the left one does, so it is dropped;
    // the others close the way, the left one too once moved out of the stub's reach
    const closed: [number, number, number, number][] = [
      [300, -120, 400, 40],
      [300, 140, 400, 40],
      [300, -120, 40, 300],
      [660, -120, 40, 300],
    ];
    const points = route(at(0, 0, SIDE_E), end, grown(...closed));

    expect(points).toEqual(plain);
    expect(route(at(0, 0, SIDE_E), end, grown(...ring))).toEqual(plain);
  });

  it('never avoids a brick under one of its ends', () => {
    // A large box holding both bricks (a panel drawn as a rectangle)
    const panel = grown([-100, -100, 800, 300]);

    expect(route(at(0, 0, SIDE_E), at(400, 0, SIDE_W), panel)).toEqual([
      [120, 30],
      [400, 30],
    ]);
  });

  it('defers the search when not allowed, drawing the plain route meanwhile', () => {
    const points = route(at(0, 0, SIDE_E), at(420, 0, SIDE_W), grown(...maze), { search: false });

    expect(takeDeferred()).toBe(true);
    expect(points).toEqual(route(at(0, 0, SIDE_E), at(420, 0, SIDE_W)));
  });

  it("keeps a shaped route's bends and routes its joins around", () => {
    // Bends above, the start's join blocked by a box right of the start
    const box: [number, number, number, number] = [160, -20, 60, 100];
    const shaped = [300, -200, 500, -100];
    const points = route(at(0, 0, SIDE_E), at(600, 0, SIDE_N), grown(box), { bends: shaped });

    expect(passesThrough(points, 300, -200)).toBe(true);
    expect(passesThrough(points, 500, -100)).toBe(true);
    expect(clearOf(points, [box], CLEARANCE)).toBe(true);
  });

  it('leaves straight and curved routes as they are', () => {
    const box = grown([200, -10, 100, 70]);

    for (const kind of [ROUTE_STRAIGHT, ROUTE_CURVED]) {
      expect(route(at(0, 0, SIDE_E), at(420, 0, SIDE_W), box, { kind })).toEqual(
        route(at(0, 0, SIDE_E), at(420, 0, SIDE_W), undefined, { kind }),
      );
    }
  });

  it('routes a free end around a box too', () => {
    const box: [number, number, number, number] = [200, -10, 100, 70];
    const points = route(at(0, 0, SIDE_E), freeEnd(routeEnd(), 420, 30), grown(box));

    expect(points.at(-1)).toEqual([420, 30]);
    expect(clearOf(points, [box], CLEARANCE)).toBe(true);
  });

  it('searches within the ends, their stubs and bends, grown by the margin', () => {
    const window = routeWindow(
      new Float64Array(4),
      at(0, 0, SIDE_E),
      at(400, 100, SIDE_W),
      [200, 500],
      1,
    );

    expect([...window]).toEqual([-480, -480, 520 + 480, 500 + 480]);
    expect(STUB).toBe(CLEARANCE);
  });

  it('routes 10 000 arrows around the bricks without growing the heap much', () => {
    const wall = grown([220, -300, 60, 700], [500, 300, 80, 80]);
    const start = at(0, 0, SIDE_E);
    const end = at(420, 0, SIDE_W);
    routeArrow(out, start, end, undefined, 0, 0, wall, 2);
    const before = process.memoryUsage().heapUsed;

    for (let i = 0; i < 10_000; i += 1) {
      anchorEnd(end, 420, i % 50, 120, 60, SIDE_W, 0.5);
      routeArrow(out, start, end, undefined, 0, 0, wall, 2);
    }

    // A few closures of the search a route at most (well under the 10 000 routes' size)
    expect(process.memoryUsage().heapUsed - before).toBeLessThan(4_000_000);
  });
});
