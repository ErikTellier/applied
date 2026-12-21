// Ellipses as a person meets them (criteria 1 to 6 of docs/specs/ellipse.md), with the real mouse
// and keyboard, on the board of E2E_SQUARES bricks at zoom 100 %:
// - O draws an ellipse by a click (160 × 100) and by a drag, its text typed at once, the tool
//   back to Select; it is saved as an ellipse, kept after a reload and shown by a second page;
// - drawn inside its outline: its fill at its centre, the board in its box's corner; a click in
//   that corner goes through to the brick under it; its text field lies in the rectangle
//   inscribed in it;
// - an arrow drawn with A from its top point starts on its outline, and follows it as it moves;
// - copied and pasted, the copy is an ellipse; Ctrl+Z takes it away;
// - dragged out, it is drawn as an ellipse all the drag, not as a rectangle, and stays so.
// Each test works left of the board, where it is empty, and deletes what it made.
import { BRICK_FILLS, SHAPE_ELLIPSE } from '@applied/contracts/brick';
import { SIDE_N } from '@applied/contracts/arrow';
import { expect, test, type Page } from '../support/test.js';
import { E2E } from '../servers.js';
import {
  distance,
  isBoard,
  query,
  rgb,
  savedChanges,
  TOLERANCE,
  viewAt,
} from '../support/board-view.js';
import {
  brick,
  colourAt,
  create,
  emptyCorner,
  FILL,
  fieldsOn,
  onScreen,
  remove,
  topEdgeOf,
  type Hooks,
} from '../support/test-bricks.js';
import { dockTool } from '../support/commands.js';

// How soon a second page shows a change, in ms
const OTHER_PAGE_MS = 3_000;

// The space between a brick's edge and its text, in units (text-layout.ts)
const TEXT_PADDING = 12;

interface Row {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  shape: number;
  text: string;
}

// The bricks saved holding these texts
const savedOf = (texts: readonly string[]): Promise<Row[]> =>
  query<Row>(
    `SELECT id, x, y, width, height, shape, text
       FROM brick WHERE text IN (SELECT value FROM json_each(?1)) ORDER BY id`,
    [texts],
  );

// The arrows saved whose start lies on one of these bricks
const arrowsFrom = (ids: number[]): Promise<{ id: number; start_side: number }[]> =>
  query('SELECT id, start_side FROM arrow WHERE start_brick IN (SELECT value FROM json_each(?1))', [
    ids,
  ]);

// The first point of the route a page draws for its only arrow from a brick
async function routeStart(page: Page, brickKey: string): Promise<[number, number] | undefined> {
  return page.evaluate((key) => {
    const board = (
      window as unknown as {
        __board?: {
          arrows: {
            all: Iterable<{
              fields: { start: { brick: string | null } } | null;
              route: Float64Array;
              count: number;
            }>;
          };
        };
      }
    ).__board;
    const entry = [...(board?.arrows.all ?? [])].find(
      (arrow) => arrow.fields?.start.brick === key && arrow.count > 1,
    );
    return entry ? [entry.route[0] ?? 0, entry.route[1] ?? 0] : undefined;
  }, brickKey);
}

// Every arrow from these bricks deleted through the page, then the bricks
async function cleanUp(page: Page, ids: number[]): Promise<void> {
  const left = await arrowsFrom(ids);

  if (left.length > 0) {
    await page.goto('/?stats');
    await page.waitForFunction(() => performance.getEntriesByName('board:arrows').length > 0);
    await page.evaluate(
      (gone) => {
        (window as unknown as Hooks).__board?.apply(
          gone.map((id) => ({ op: 'delete', kind: 'arrow', id })),
        );
      },
      left.map((row) => row.id),
    );
    await savedChanges(page);
  }

  await remove(page, ids);
}

test('draws an ellipse with O by a click and by a drag, kept after a reload and on a second page', async ({
  page,
  browser,
}) => {
  const corner = await emptyCorner();
  // The clicked one's text short enough to fit it, so it keeps the click's size (note.md)
  const texts = ['Cliquée', 'Ellipse glissée'];
  const screen = await viewAt(page, corner.x, corner.y, { texts: false });
  const at = (x: number, y: number) => onScreen(screen, x, y);
  const context = await browser.newContext({ baseURL: E2E.baseUrl, viewport: page.viewportSize() });
  const other = await context.newPage();
  await viewAt(other, corner.x, corner.y, { texts: false });

  try {
    // A click: an ellipse of 160 × 100 centred on it, its text open at once, Select back
    await page.keyboard.press('o');
    await expect(dockTool(page, 'Ellipse (O)')).toHaveAttribute('aria-pressed', 'true');
    const click = at(corner.x - 200, corner.y);
    await page.mouse.click(click.x, click.y);
    await page.keyboard.type(texts[0] ?? '');
    await expect(dockTool(page, 'Select (V)')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');

    // A drag: the ellipse in the box dragged
    const from = at(corner.x + 60, corner.y - 40);
    const to = at(corner.x + 300, corner.y + 120);
    await page.keyboard.press('o');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.type(texts[1] ?? '');
    await page.keyboard.press('Escape');
    await savedChanges(page);

    const [clicked, dragged] = await savedOf(texts);
    expect(clicked).toMatchObject({
      x: corner.x - 280,
      y: corner.y - 50,
      width: 160,
      height: 100,
      shape: SHAPE_ELLIPSE,
      text: texts[0],
    });
    expect(dragged?.shape).toBe(SHAPE_ELLIPSE);
    expect(dragged?.width).toBeCloseTo(240, -1);
    expect(dragged?.height).toBeCloseTo(160, -1);

    // The second page shows them as ellipses within 3 s
    await expect
      .poll(
        async () =>
          (await fieldsOn(other, clicked?.id ?? 0))?.shape === SHAPE_ELLIPSE &&
          (await fieldsOn(other, dragged?.id ?? 0))?.shape === SHAPE_ELLIPSE,
        { timeout: OTHER_PAGE_MS },
      )
      .toBe(true);

    // Kept after a reload
    await viewAt(page, corner.x, corner.y);
    expect(await fieldsOn(page, clicked?.id ?? 0)).toMatchObject({
      shape: SHAPE_ELLIPSE,
      text: texts[0],
    });
  } finally {
    await context.close();
    await remove(
      page,
      (await savedOf(texts)).map((row) => row.id),
    );
  }
});

test('draws within its outline: its corner shows the board, a click there goes through', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const ellipse = brick(corner.x, corner.y, 300, 160, 'Ellipse au coin', SHAPE_ELLIPSE);
  const under = brick(corner.x - 100, corner.y - 100, 140, 120, 'Sous le coin');
  const alone = brick(corner.x + 500, corner.y, 300, 160, 'Ellipse seule', SHAPE_ELLIPSE);
  const ids = await create(page, [under, ellipse, alone]);

  try {
    const screen = await viewAt(page, corner.x + 300, corner.y + 80);

    // Its fill below its text, inside the outline; the board in its box's corner
    const fill = await colourAt(page, onScreen(screen, alone.x + 150, alone.y + 130));
    expect(distance(fill, rgb(BRICK_FILLS[FILL]))).toBeLessThanOrEqual(TOLERANCE);
    expect(isBoard(await colourAt(page, onScreen(screen, alone.x + 6, alone.y + 6)))).toBe(true);

    // A click in the ellipse's box corner, over the brick under it: that brick selected
    const through = onScreen(screen, corner.x + 8, corner.y + 8);
    await page.mouse.click(through.x, through.y);
    const selected = () =>
      page.evaluate(() => [...((window as unknown as Hooks).__selection?.selected ?? [])]);
    expect(await selected()).toEqual([`#${String(ids.get(under.text))}`]);

    // Its centre selects it; a double click opens its text in the rectangle inscribed in it
    const centre = onScreen(screen, corner.x + 150, corner.y + 80);
    await page.mouse.click(centre.x, centre.y);
    expect(await selected()).toEqual([`#${String(ids.get(ellipse.text))}`]);
    await page.mouse.dblclick(centre.x, centre.y);
    const field = await page.locator('textarea.brick-text-field').boundingBox();
    const inscribed = 300 * Math.SQRT1_2 - 2 * TEXT_PADDING;
    expect(field?.width).toBeCloseTo(inscribed * screen.view.scale, -1);
    expect((field?.x ?? 0) + (field?.width ?? 0) / 2).toBeCloseTo(centre.x, -1);
    await page.keyboard.press('Escape');
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('anchors an arrow drawn with A to its top point, which follows it as it moves', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const ellipse = brick(corner.x, corner.y, 240, 120, 'Ellipse ancrée', SHAPE_ELLIPSE);
  const target = brick(corner.x + 400, corner.y - 200, 120, 60, 'Cible');
  const ids = await create(page, [ellipse, target]);
  const key = `#${String(ids.get(ellipse.text))}`;

  try {
    const screen = await viewAt(page, corner.x + 200, corner.y);
    await page.waitForFunction(() => performance.getEntriesByName('board:arrows').length > 0);

    // From just above its top point to the target's left side
    const from = onScreen(screen, corner.x + 120, corner.y + 2);
    const to = onScreen(screen, target.x + 4, target.y + 30);
    await page.keyboard.press('a');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 10 });
    await page.mouse.up();
    await savedChanges(page);

    expect(await arrowsFrom([ids.get(ellipse.text) ?? 0])).toMatchObject([{ start_side: SIDE_N }]);
    expect(await routeStart(page, key)).toEqual([corner.x + 120, corner.y]);

    // Moved: the arrow still leaves its top point
    await page.evaluate(
      ({ brickKey, x }) => {
        (window as unknown as Hooks).__board?.apply([
          { op: 'update', id: Number(brickKey.slice(1)), fields: { x } },
        ]);
      },
      { brickKey: key, x: corner.x - 100 },
    );
    await expect.poll(() => routeStart(page, key)).toEqual([corner.x + 20, corner.y]);
    await savedChanges(page);
  } finally {
    await cleanUp(page, [...ids.values()]);
  }
});

test('copies an ellipse as an ellipse, and Ctrl+Z takes the copy away', async ({ page }) => {
  const corner = await emptyCorner();
  const text = 'Ellipse copiée';
  await create(page, [brick(corner.x, corner.y, 200, 120, text, SHAPE_ELLIPSE)]);

  try {
    const screen = await viewAt(page, corner.x + 300, corner.y + 60);
    const centre = onScreen(screen, corner.x + 100, corner.y + 60);
    await page.mouse.click(centre.x, centre.y);
    await page.keyboard.press('Control+c');
    const there = onScreen(screen, corner.x + 450, corner.y + 60);
    await page.mouse.move(there.x, there.y);
    await page.keyboard.press('Control+v');
    await savedChanges(page);

    const copies = await savedOf([text]);
    expect(copies).toHaveLength(2);
    expect(copies.map((row) => row.shape)).toEqual([SHAPE_ELLIPSE, SHAPE_ELLIPSE]);

    await page.keyboard.press('Control+z');
    await savedChanges(page);
    expect(await savedOf([text])).toHaveLength(1);
  } finally {
    await remove(
      page,
      (await savedOf([text])).map((row) => row.id),
    );
  }
});

test('shows an ellipse, not a rectangle, all the drag that draws it, and the same once made', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const text = 'Glissée';
  const screen = await viewAt(page, corner.x, corner.y, { texts: false });
  const box = { x: corner.x - 300, y: corner.y - 80, width: 240, height: 160 };
  const from = onScreen(screen, box.x, box.y);
  const to = onScreen(screen, box.x + box.width, box.y + box.height);

  try {
    await page.keyboard.press('o');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });

    // The button still held: the box's corner shows the board, its top point the border
    await expect.poll(() => topEdgeOf(page, screen, box)).toEqual({ corner: true, middle: true });

    // Released, written and left: the ellipse made is the one shown, nothing swapped
    await page.mouse.up();
    await expect(page.locator('textarea.brick-text-field')).toBeFocused();
    await page.keyboard.type(text);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect.poll(() => topEdgeOf(page, screen, box)).toEqual({ corner: true, middle: true });
    await savedChanges(page);
    expect(await savedOf([text])).toMatchObject([{ shape: SHAPE_ELLIPSE }]);
  } finally {
    await remove(
      page,
      (await savedOf([text])).map((row) => row.id),
    );
  }
});
