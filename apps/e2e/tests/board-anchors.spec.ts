// Free anchors as a person uses them (docs/specs/free-anchors.md, Acceptance criteria), with the
// real mouse and keyboard, at zoom 100 %, left of the board where it is empty:
// - an arrow drawn with A from a brick to another arrow's line ends on it, saved so; it follows
//   that arrow moved, after a reload too; that arrow deleted, its end is free where it was;
// - a line drawn with L from a brick out onto the empty board hangs from it: its end carried,
//   it moves with the brick dragged.
// Each test makes its own bricks and arrows, and deletes them at its end.
import { expect, test, type Page } from '../support/test.js';
import { centreOn, query, savedChanges } from '../support/board-view.js';
import { dockTool } from '../support/commands.js';
import {
  brick,
  create,
  emptyCorner,
  onScreen,
  remove,
  type Place,
  type Screen,
} from '../support/test-bricks.js';

interface Hooks {
  __board?: {
    apply: (changes: unknown[]) => void;
    fieldsOf: (key: string) => unknown;
    arrowRoute: (key: string) => { route: Float64Array; count: number } | undefined;
  };
}

interface ArrowRow {
  id: number;
  start_brick: number | null;
  end_brick: number | null;
  // 0 when the end is on no arrow (the column is NOT NULL)
  end_arrow: number;
  end_carried: number;
  end_x: number;
  end_y: number;
}

// The arrows saved, in their order
const arrows = (): Promise<ArrowRow[]> =>
  query<ArrowRow>(
    `SELECT id, start_brick, end_brick, end_arrow, end_carried, end_x, end_y
     FROM arrow ORDER BY id`,
    [],
  );

// The page's first frame with its arrows routed drawn
const arrowsLoaded = (page: Page): Promise<unknown> =>
  page.waitForFunction(() => performance.getEntriesByName('board:arrows').length > 0);

// An arrow's last point as the page draws it, in board units
const lastPoint = (page: Page, id: number): Promise<number[] | undefined> =>
  page.evaluate(
    (key) => {
      const drawn = (window as unknown as Hooks).__board?.arrowRoute(key);

      if (!drawn || drawn.count < 2) {
        return undefined;
      }

      const last = (drawn.count - 1) * 2;
      return [Math.round(drawn.route[last] ?? 0), Math.round(drawn.route[last + 1] ?? 0)];
    },
    `a#${String(id)}`,
  );

// Every arrow deleted through the page, then the bricks
async function cleanUp(page: Page, ids: number[]): Promise<void> {
  const left = await arrows();

  if (left.length > 0) {
    await page.goto('/?stats');
    await arrowsLoaded(page);
    // Guests first: the page frees them anyway, but nothing is left to free
    await page.evaluate(
      (gone) => {
        (window as unknown as Hooks).__board?.apply(
          gone.map((id) => ({ op: 'delete', kind: 'arrow', id })),
        );
      },
      left.map((row) => row.id).reverse(),
    );
    await savedChanges(page);
  }

  await remove(page, ids);
}

// A brick made at an empty corner, the page centred right of it at 100 %
async function oneBrick(
  page: Page,
  name: string,
): Promise<{ corner: Place; id: number; screen: Screen }> {
  const corner = await emptyCorner();
  const ids = await create(page, [brick(corner.x, corner.y, 160, 80, name)]);
  const screen = await centreOn(page, corner.x + 200, corner.y + 100);
  await arrowsLoaded(page);
  const id = ids.get(name) ?? 0;
  await page.waitForFunction(
    (key) => (window as unknown as Hooks).__board?.fieldsOf(key) !== undefined,
    `#${String(id)}`,
  );

  return { corner, id, screen };
}

test('ends an arrow on another arrow, which it follows, and frees it once that one goes', async ({
  page,
}) => {
  const { corner, id, screen } = await oneBrick(page, 'Anchors host');
  const at = (x: number, y: number) => onScreen(screen, corner.x + x, corner.y + y);

  try {
    // A vertical line right of the brick, its ends free, made through the page
    await page.evaluate(
      ({ x, y }) => {
        (window as unknown as Hooks).__board?.apply([
          {
            op: 'create',
            kind: 'arrow',
            ref: 'a:life',
            arrow: {
              start: { brick: null, side: 0, at: 0, x, y },
              end: { brick: null, side: 0, at: 0, x, y: y + 300 },
              width: 1,
              dashed: true,
              startHead: 0,
              endHead: 0,
              route: 1,
              bends: [],
            },
          },
        ]);
      },
      { x: corner.x + 400, y: corner.y - 60 },
    );
    await savedChanges(page);
    const [life] = await arrows();
    const lifeId = life?.id ?? 0;

    // A: from the brick's right side to a point 6 px beside the line
    await dockTool(page, 'Arrow (A)').click();
    const from = at(156, 40);
    const to = at(406, 40);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 12 });
    await page.mouse.up();

    // Saved on the line, at its place along it
    await expect
      .poll(async () => (await arrows()).at(1))
      .toMatchObject({ start_brick: id, end_brick: null, end_arrow: lifeId });
    const message = (await arrows()).at(1)?.id ?? 0;
    expect(await lastPoint(page, message)).toEqual([corner.x + 400, corner.y + 40]);

    // The line moved 100 right: the arrow's end goes with it, and stays after a reload
    await page.evaluate(
      ({ key, x, y }) => {
        (window as unknown as Hooks).__board?.apply([
          {
            op: 'update',
            kind: 'arrow',
            id: key,
            fields: {
              start: { brick: null, side: 0, at: 0, x, y },
              end: { brick: null, side: 0, at: 0, x, y: y + 300 },
            },
          },
        ]);
      },
      { key: lifeId, x: corner.x + 500, y: corner.y - 60 },
    );
    await savedChanges(page);
    await expect.poll(() => lastPoint(page, message)).toEqual([corner.x + 500, corner.y + 40]);
    await page.reload();
    await arrowsLoaded(page);
    await expect.poll(() => lastPoint(page, message)).toEqual([corner.x + 500, corner.y + 40]);

    // The line deleted: the arrow's end free where it was
    await page.evaluate((key) => {
      (window as unknown as Hooks).__board?.apply([{ op: 'delete', kind: 'arrow', id: key }]);
    }, lifeId);
    await savedChanges(page);
    await expect
      .poll(async () => (await arrows()).find((row) => row.id === message))
      .toMatchObject({ end_arrow: 0, end_x: corner.x + 500, end_y: corner.y + 40 });
  } finally {
    await cleanUp(page, [id]);
  }
});

test('hangs a line drawn from a brick onto the board from it, and moves it with the brick', async ({
  page,
}) => {
  const { corner, id, screen } = await oneBrick(page, 'Anchors carried');
  const at = (x: number, y: number) => onScreen(screen, corner.x + x, corner.y + y);

  try {
    // L (its button gone from the shell, its key kept): from the brick's bottom side to the empty
    // board below it
    await page.keyboard.press('l');
    const from = at(80, 76);
    const to = at(80, 240);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 12 });
    await page.mouse.up();

    // Saved carried, its end at its offset from the start
    await expect
      .poll(async () => (await arrows()).at(0))
      .toMatchObject({ start_brick: id, end_brick: null, end_arrow: 0, end_carried: 1 });
    const line = (await arrows()).at(0)?.id ?? 0;
    const before = await lastPoint(page, line);

    // The brick dragged 100 right and 50 down with the Select tool: the line's end follows
    await page.keyboard.press('Escape');
    await dockTool(page, 'Select (V)').click();
    const grab = at(40, 40);
    const drop = at(140, 90);
    await page.mouse.move(grab.x, grab.y);
    await page.mouse.down();
    await page.mouse.move(drop.x, drop.y, { steps: 12 });
    await page.mouse.up();
    await savedChanges(page);

    await expect
      .poll(() => lastPoint(page, line))
      .toEqual([(before?.[0] ?? 0) + 100, (before?.[1] ?? 0) + 50]);
  } finally {
    await cleanUp(page, [id]);
  }
});
