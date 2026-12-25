// Diamonds and colours as a person meets them (criteria 1 to 5 of
// docs/specs/diamond-and-colours.md), with the real mouse and keyboard, on the board of
// E2E_SQUARES bricks at zoom 100 %:
// - D draws a diamond of 200 × 120 by a click, saved as a diamond and kept after a reload;
// - drawn inside its outline: its fill at its centre, the board in its box's corner, a click there
//   going through to the brick under it;
// - an arrow drawn with A from its top corner starts on it;
// - the inspector's Colour section colours the diamond and the arrow selected with it, its Shape
//   row turns the diamond into a rectangle, Ctrl+Z gives the diamond back, a reload keeps all;
// - dragged out, it is drawn as a diamond all the drag, not as a rectangle, and stays so.
// Each test works left of the board, where it is empty, and deletes what it made.
import { SIDE_E, SIDE_N } from '@applied/contracts/arrow';
import { BRICK_FILLS, SHAPE_DIAMOND, SHAPE_RECTANGLE } from '@applied/contracts/brick';
import { expect, test, type Page } from '../support/test.js';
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
import { ask } from '../support/inspector.js';

// The inspector panel, shown beside every whiteboard page (whiteboard-shell.md)
const inspector = (page: Page) => page.getByRole('complementary', { name: 'Inspector' });

// The colour Red, its index in BRICK_COLORS
const RED = 6;

interface Row {
  id: number;
  width: number;
  height: number;
  shape: number;
  color: number;
}

// The bricks saved holding this text
const savedOf = (text: string): Promise<Row[]> =>
  query<Row>('SELECT id, width, height, shape, color FROM brick WHERE text = ?1 ORDER BY id', [
    text,
  ]);

// The arrows saved whose start lies on one of these bricks
const arrowsFrom = (ids: number[]): Promise<{ id: number; start_side: number; color: number }[]> =>
  query(
    'SELECT id, start_side, color FROM arrow WHERE start_brick IN (SELECT value FROM json_each(?1))',
    [ids],
  );

// The keys selected on the page
const selected = (page: Page): Promise<string[]> =>
  page.evaluate(() => [...((window as unknown as Hooks).__selection?.selected ?? [])]);

// An arrow drawn with A between two points of the screen
async function drawArrow(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.keyboard.press('a');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 10 });
  await page.mouse.up();
  await savedChanges(page);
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

test('draws a diamond of 200 × 120 with D by a click, kept after a reload', async ({ page }) => {
  const corner = await emptyCorner();
  const text = 'Losange';
  const screen = await viewAt(page, corner.x, corner.y, { texts: false });

  try {
    await page.keyboard.press('d');
    await expect(dockTool(page, 'Diamond (D)')).toHaveAttribute('aria-pressed', 'true');
    const click = onScreen(screen, corner.x, corner.y);
    await page.mouse.click(click.x, click.y);
    await page.keyboard.type(text);
    await page.keyboard.press('Escape');
    await savedChanges(page);

    const [saved] = await savedOf(text);
    expect(saved).toMatchObject({ width: 200, height: 120, shape: SHAPE_DIAMOND, color: 0 });

    await viewAt(page, corner.x, corner.y);
    expect(await fieldsOn(page, saved?.id ?? 0)).toMatchObject({ shape: SHAPE_DIAMOND, text });
  } finally {
    await remove(
      page,
      (await savedOf(text)).map((row) => row.id),
    );
  }
});

test('draws within its outline: its corner shows the board, a click there goes through', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const diamond = brick(corner.x, corner.y, 300, 160, 'Losange au coin', SHAPE_DIAMOND);
  const under = brick(corner.x - 100, corner.y - 100, 140, 120, 'Sous le losange');
  const alone = brick(corner.x + 500, corner.y, 300, 160, 'Losange seul', SHAPE_DIAMOND);
  const ids = await create(page, [under, diamond, alone]);

  try {
    const screen = await viewAt(page, corner.x + 300, corner.y + 80);

    // Its fill below its text, inside the outline; the board in its box's corner
    const fill = await colourAt(page, onScreen(screen, alone.x + 150, alone.y + 120));
    expect(distance(fill, rgb(BRICK_FILLS[FILL]))).toBeLessThanOrEqual(TOLERANCE);
    expect(isBoard(await colourAt(page, onScreen(screen, alone.x + 30, alone.y + 20)))).toBe(true);

    // A click in the diamond's box corner, over the brick under it: that brick selected
    const through = onScreen(screen, corner.x + 20, corner.y + 12);
    await page.mouse.click(through.x, through.y);
    expect(await selected(page)).toEqual([`#${String(ids.get(under.text))}`]);

    // Its centre selects it
    const centre = onScreen(screen, corner.x + 150, corner.y + 80);
    await page.mouse.click(centre.x, centre.y);
    expect(await selected(page)).toEqual([`#${String(ids.get(diamond.text))}`]);
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('anchors an arrow to its corner; the inspector colours both and changes its shape', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const diamond = brick(corner.x, corner.y, 240, 120, 'Losange coloré', SHAPE_DIAMOND);
  const target = brick(corner.x + 500, corner.y + 30, 120, 60, 'Cible du losange');
  const ids = await create(page, [diamond, target]);
  const id = ids.get(diamond.text) ?? 0;

  try {
    const screen = await viewAt(page, corner.x + 300, corner.y + 60);
    await page.waitForFunction(() => performance.getEntriesByName('board:arrows').length > 0);
    const at = (x: number, y: number) => onScreen(screen, corner.x + x, corner.y + y);

    // From its top corner, then from its right corner to the target's left side
    await drawArrow(page, at(120, 2), at(520, -100));
    await drawArrow(page, at(238, 60), at(504, 60));
    const sides = (await arrowsFrom([id])).map((row) => row.start_side).sort();
    expect(sides).toEqual([SIDE_N, SIDE_E].sort());
    await page.keyboard.press('Escape');

    // The diamond, then the straight arrow by its line: the Colour section shows Ink
    const centre = at(120, 60);
    await page.mouse.click(centre.x, centre.y);
    const line = at(380, 60);
    await page.keyboard.down('Shift');
    await page.mouse.click(line.x, line.y + 3);
    await page.keyboard.up('Shift');
    await expect.poll(async () => (await selected(page)).length).toBe(2);
    // The text colour's row, asked for, its picker opened by its swatch (inspector-figma.md)
    await ask(page, 'Text colour code');
    await inspector(page)
      .getByRole('button', { name: /^Text colour: [0-9A-F]{6}, choose a colour$/u })
      .click();
    const colours = inspector(page).getByRole('group', { name: 'Colours' });
    await expect(colours.getByRole('button', { name: 'Colour Ink' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Red: the diamond and the arrow selected with it, not the other arrow
    await colours.getByRole('button', { name: 'Colour Red' }).click();
    await savedChanges(page);
    expect((await savedOf(diamond.text))[0]?.color).toBe(RED);
    expect((await arrowsFrom([id])).map((row) => row.color).sort()).toEqual([0, RED]);

    // The diamond alone: the Shape row turns it into a rectangle, Ctrl+Z gives it back
    await page.mouse.click(centre.x, centre.y);
    await inspector(page).getByRole('button', { name: 'Shape: Diamond' }).click();
    await inspector(page).getByRole('menuitemradio', { name: 'Rectangle', exact: true }).click();
    await savedChanges(page);
    expect((await savedOf(diamond.text))[0]?.shape).toBe(SHAPE_RECTANGLE);
    await page.keyboard.press('Control+z');
    await savedChanges(page);
    expect((await savedOf(diamond.text))[0]?.shape).toBe(SHAPE_DIAMOND);

    // Kept after a reload
    await viewAt(page, corner.x, corner.y);
    expect(await fieldsOn(page, id)).toMatchObject({ shape: SHAPE_DIAMOND, color: RED });
  } finally {
    await cleanUp(page, [...ids.values()]);
  }
});

test('shows a diamond, not a rectangle, all the drag that draws it, and the same once made', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const text = 'Losange';
  const screen = await viewAt(page, corner.x, corner.y, { texts: false });
  const box = { x: corner.x - 300, y: corner.y - 80, width: 240, height: 160 };
  const from = onScreen(screen, box.x, box.y);
  const to = onScreen(screen, box.x + box.width, box.y + box.height);

  try {
    await page.keyboard.press('d');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });

    // The button still held: the box's corner shows the board, its top corner the border
    await expect.poll(() => topEdgeOf(page, screen, box)).toEqual({ corner: true, middle: true });

    // Released, written and left: the diamond made is the one shown, nothing swapped
    await page.mouse.up();
    await expect(page.locator('textarea.brick-text-field')).toBeFocused();
    await page.keyboard.type(text);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect.poll(() => topEdgeOf(page, screen, box)).toEqual({ corner: true, middle: true });
    await savedChanges(page);
    expect(await savedOf(text)).toMatchObject([{ shape: SHAPE_DIAMOND }]);
  } finally {
    await remove(
      page,
      (await savedOf(text)).map((row) => row.id),
    );
  }
});
