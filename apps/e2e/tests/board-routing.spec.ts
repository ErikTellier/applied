// Elbow arrows routed around the bricks in their way (criteria 1 and 3 of
// docs/specs/routing-around-bricks.md), at zoom 100 %, left of the board where it is empty:
// - an arrow between two bricks with a third between them goes around the third, 16 units clear,
//   and its line is not drawn over the third's middle;
// - the third moved away, the arrow goes straight; moved back, around again; after a reload, the
//   same route.
// The test makes its own bricks and arrow, and deletes them at its end.
import { HEAD_ARROW } from '@applied/contracts/arrow';
import { expect, test, type Page } from '../support/test.js';
import { centreOn, distance, query, rgb, savedChanges } from '../support/board-view.js';
import { brick, colourAt, create, emptyCorner, onScreen, remove } from '../support/test-bricks.js';

// The arrows' ink (BRICK_BORDER_COLOR)
const INK = rgb(0x3b4250);
const CLEARANCE = 16;

// The bricks, from the test's corner: A and B facing each other, M between them
const A = { dx: 0, dy: 0, width: 160, height: 80 };
const M = { dx: 280, dy: -20, width: 120, height: 120 };
const B = { dx: 520, dy: 0, width: 160, height: 80 };

interface Board {
  apply: (changes: unknown[]) => void;
  fieldsOf: (key: string) => unknown;
  arrows: { get: (key: string) => { route: Float64Array; count: number } | undefined };
}

// The test's arrow's route, as [x, y] points
const routeOf = (page: Page, key = 'a:test'): Promise<[number, number][]> =>
  page.evaluate((key) => {
    const board = (window as unknown as { __board?: Board }).__board;
    const entry = board?.arrows.get(key);

    return entry
      ? Array.from({ length: entry.count }, (_, i): [number, number] => [
          entry.route[i * 2] ?? 0,
          entry.route[i * 2 + 1] ?? 0,
        ])
      : [];
  }, key);

// Whether a route's segments keep out of a box grown by the clearance (its edge allowed)
function clearOf(points: [number, number][], x: number, y: number, w: number, h: number): boolean {
  return points.slice(1).every(([x1, y1], i) => {
    const [x0, y0] = points[i] ?? [0, 0];

    return (
      Math.max(x0, x1) <= x - CLEARANCE + 1e-3 ||
      Math.min(x0, x1) >= x + w + CLEARANCE - 1e-3 ||
      Math.max(y0, y1) <= y - CLEARANCE + 1e-3 ||
      Math.min(y0, y1) >= y + h + CLEARANCE - 1e-3
    );
  });
}

test('routes an elbow arrow around a brick in its way, and straight once it moves away', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const ids = await create(page, [
    brick(corner.x + A.dx, corner.y + A.dy, A.width, A.height, 'Around A'),
    brick(corner.x + M.dx, corner.y + M.dy, M.width, M.height, 'Around M'),
    brick(corner.x + B.dx, corner.y + B.dy, B.width, B.height, 'Around B'),
  ]);
  const a = ids.get('Around A') ?? 0;
  const m = ids.get('Around M') ?? 0;
  const b = ids.get('Around B') ?? 0;
  const made = [a, m, b];
  const screen = await centreOn(page, corner.x + 340, corner.y + 40);
  await page.waitForFunction(() => performance.getEntriesByName('board:arrows').length > 0);
  await page.waitForFunction(
    (keys) =>
      keys.every(
        (key) => (window as unknown as { __board?: Board }).__board?.fieldsOf(key) !== undefined,
      ),
    made.map((id) => `#${String(id)}`),
  );
  const mx = corner.x + M.dx;
  const my = corner.y + M.dy;

  try {
    await page.evaluate(
      ({ from, to, endHead }) => {
        (window as unknown as { __board?: Board }).__board?.apply([
          {
            op: 'create',
            kind: 'arrow',
            ref: 'a:test',
            arrow: {
              start: { brick: `#${String(from)}`, side: 1, at: 0.5, x: 0, y: 0 },
              end: { brick: `#${String(to)}`, side: 3, at: 0.5, x: 0, y: 0 },
              width: 1,
              dashed: false,
              startHead: 0,
              endHead,
              route: 0,
              bends: [],
            },
          },
        ]);
      },
      { from: a, to: b, endHead: HEAD_ARROW },
    );
    await savedChanges(page);

    // Around M, 16 units clear, from A's right side to B's left side
    await expect.poll(async () => (await routeOf(page)).length).toBeGreaterThan(2);
    const around = await routeOf(page);
    expect(clearOf(around, mx, my, M.width, M.height)).toBe(true);
    expect(around[0]).toEqual([corner.x + A.width, corner.y + A.height / 2]);
    expect(around.at(-1)).toEqual([corner.x + B.dx, corner.y + B.dy + B.height / 2]);
    // Drawn on its way out of A, and not over M, where the straight line would cross it (left of
    // its text)
    const leaving = onScreen(
      screen,
      ((around[0]?.[0] ?? 0) + (around[1]?.[0] ?? 0)) / 2,
      corner.y + A.height / 2,
    );
    await expect
      .poll(async () => distance(await colourAt(page, leaving), INK))
      .toBeLessThanOrEqual(100);
    const middle = onScreen(screen, mx + 12, corner.y + A.height / 2);
    expect(distance(await colourAt(page, middle), INK)).toBeGreaterThan(100);

    // M moved away: straight; back: around again
    const moveM = (y: number) =>
      page.evaluate(
        ({ id, x, y }) => {
          (window as unknown as { __board?: Board }).__board?.apply([
            { op: 'update', id, fields: { x, y } },
          ]);
        },
        { id: m, x: mx, y },
      );
    await moveM(my + 400);
    await expect.poll(async () => (await routeOf(page)).length).toBe(2);
    await moveM(my);
    await expect.poll(async () => routeOf(page)).toEqual(around);
    await savedChanges(page);

    // After a reload, the same route
    const [saved] = await query<{ id: number }>('SELECT id FROM arrow ORDER BY id DESC', []);
    await page.reload();
    await page.waitForFunction(() => performance.getEntriesByName('board:arrows').length > 0);
    await expect.poll(async () => routeOf(page, `a#${String(saved?.id)}`)).toEqual(around);
  } finally {
    const left = await query<{ id: number }>('SELECT id FROM arrow', []);

    if (left.length > 0) {
      await page.evaluate(
        (gone) => {
          (window as unknown as { __board?: Board }).__board?.apply(
            gone.map((id) => ({ op: 'delete', kind: 'arrow', id })),
          );
        },
        left.map((row) => row.id),
      );
      await savedChanges(page);
    }

    await remove(page, made);
  }
});
