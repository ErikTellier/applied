// The Pencil as a person meets it (docs/specs/pencil.md, Validation), with the real mouse and
// keyboard, on the board of E2E_SQUARES bricks at zoom 100 %:
// - P and a drag draw a line, saved as a brick of shape 6 with its points, drawn in its colour
//   and drawn again after a reload; the Pencil stays on until Escape;
// - the stroke is met on its line, not elsewhere in its box; the inspector turns it Thick and
//   Highlighter in its points' header; dragging it moves it; undo takes the move back; its corner
//   resizes it;
// - E and a drag delete the strokes it passes over, whole, as one step of undo
//   (docs/specs/ribbon-unified.md, item 17).
// Each test works left of the board, where it is empty, and deletes what it made.
import { BRICK_COLORS, COLOR_INK, SHAPE_STROKE } from '@applied/contracts/brick';
import { expect, test, type Page } from '@playwright/test';
import { distance, query, rgb, savedChanges, TOLERANCE, viewAt } from '../support/board-view.js';
import {
  colourAt,
  emptyCorner,
  onScreen,
  remove,
  type Place,
  type Screen,
} from '../support/test-bricks.js';
import { expectTool, section } from '../support/ribbon.js';

interface Row {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  color: number;
  header: string;
  bytes: number;
}

// The strokes saved within 1 000 units right and down of the corner
const strokesAt = (corner: Place): Promise<Row[]> =>
  query<Row>(
    `SELECT id, x, y, width, height, color, hex(substr(points, 1, 4)) AS header,
            length(points) AS bytes
       FROM brick
      WHERE shape = ?1 AND x BETWEEN ?2 AND ?2 + 1000 AND y BETWEEN ?3 AND ?3 + 1000
      ORDER BY id`,
    [SHAPE_STROKE, corner.x, corner.y],
  );

// A line drawn by the mouse through board points, the button held all along
async function drawThrough(page: Page, screen: Screen, points: readonly Place[]): Promise<void> {
  const [first, ...rest] = points.map((point) => onScreen(screen, point.x, point.y));

  if (!first) {
    return;
  }

  await page.mouse.move(first.x, first.y);
  await page.mouse.down();

  for (const point of rest) {
    await page.mouse.move(point.x, point.y, { steps: 6 });
  }

  await page.mouse.up();
}

// Whether the ink is drawn at a board point
async function inked(page: Page, screen: Screen, at: Place, color = COLOR_INK): Promise<boolean> {
  const colour = await colourAt(page, onScreen(screen, at.x, at.y));
  return distance(colour, rgb(BRICK_COLORS[color] ?? 0)) <= TOLERANCE;
}

test('draws a line with P, saved with its points, drawn again after a reload', async ({ page }) => {
  const corner = await emptyCorner();
  const centre = { x: corner.x + 300, y: corner.y + 200 };

  try {
    const screen = await viewAt(page, centre.x, centre.y, { texts: false });
    await page.keyboard.press('p');
    await expectTool(page, 'Pencil (P)');
    // Its pens at Home's end, no tab of its own (ribbon-unified.md, item 7)
    await expect(page.getByRole('tab', { name: 'Home' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('button', { name: 'Black pen' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // A level line, then a bend down
    await drawThrough(page, screen, [
      { x: corner.x + 100, y: corner.y + 200 },
      { x: corner.x + 300, y: corner.y + 200 },
      { x: corner.x + 400, y: corner.y + 300 },
    ]);
    await savedChanges(page);

    const [stroke, ...others] = await strokesAt(corner);
    expect(others).toEqual([]);
    expect(stroke).toMatchObject({ color: COLOR_INK, header: '01010000' });
    expect(stroke?.bytes).toBeGreaterThan(4 + 5 * 2);
    expect(stroke?.x).toBeCloseTo(corner.x + 100, -1);
    expect(stroke?.width).toBeCloseTo(300, -1);

    // Still the Pencil: a second line, then Escape back to Select
    await drawThrough(page, screen, [
      { x: corner.x + 100, y: corner.y + 400 },
      { x: corner.x + 300, y: corner.y + 420 },
    ]);
    await savedChanges(page);
    expect(await strokesAt(corner)).toHaveLength(2);
    await page.keyboard.press('Escape');
    await expectTool(page, 'Select (V)');

    // Drawn on its line after a reload, the board around it left
    const again = await viewAt(page, centre.x, centre.y, { texts: false });
    await expect
      .poll(() => inked(page, again, { x: corner.x + 200, y: corner.y + 200 }))
      .toBe(true);
    expect(await inked(page, again, { x: corner.x + 200, y: corner.y + 260 })).toBe(false);
  } finally {
    await remove(
      page,
      (await strokesAt(corner)).map((row) => row.id),
    );
  }
});

test('selects a stroke on its line, turns it Thick and Highlighter, moves it, undoes, resizes it', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const centre = { x: corner.x + 300, y: corner.y + 200 };

  try {
    const screen = await viewAt(page, centre.x, centre.y, { texts: false });
    await page.keyboard.press('p');
    // A diagonal
    await drawThrough(page, screen, [
      { x: corner.x + 100, y: corner.y + 100 },
      { x: corner.x + 300, y: corner.y + 300 },
    ]);
    await savedChanges(page);
    await page.keyboard.press('Escape');
    const [drawn] = await strokesAt(corner);

    // Its box's empty corner meets nothing; its line selects it
    const emptyPoint = onScreen(screen, corner.x + 280, corner.y + 120);
    await page.mouse.click(emptyPoint.x, emptyPoint.y);
    await expect(page.getByRole('complementary', { name: 'Inspector' })).toBeHidden();
    const onLine = onScreen(screen, corner.x + 200, corner.y + 200);
    await page.mouse.click(onLine.x, onLine.y);
    await expect(page.getByRole('tab', { name: 'Stroke' })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    await (await section(page, 'Stroke')).getByRole('button', { name: 'Thick' }).click();
    await (await section(page, 'Stroke kind')).getByRole('button', { name: 'Highlighter' }).click();
    await savedChanges(page);
    expect((await strokesAt(corner))[0]?.header).toBe('01020100');

    // Dragged by its line, 100 right; undo takes it back
    await page.mouse.move(onLine.x, onLine.y);
    await page.mouse.down();
    await page.mouse.move(onLine.x + 100 * screen.view.scale, onLine.y, { steps: 8 });
    await page.mouse.up();
    await savedChanges(page);
    expect((await strokesAt(corner))[0]?.x).toBeCloseTo((drawn?.x ?? 0) + 100, 0);
    await page.keyboard.press('Control+z');
    await savedChanges(page);
    expect((await strokesAt(corner))[0]?.x).toBeCloseTo(drawn?.x ?? 0, 0);

    // Resized by its bottom-right corner, 100 right and down: its points follow its box
    const handle = onScreen(
      screen,
      (drawn?.x ?? 0) + (drawn?.width ?? 0),
      (drawn?.y ?? 0) + (drawn?.height ?? 0),
    );
    await page.mouse.move(handle.x, handle.y);
    await page.mouse.down();
    await page.mouse.move(handle.x + 100 * screen.view.scale, handle.y + 100 * screen.view.scale, {
      steps: 8,
    });
    await page.mouse.up();
    await savedChanges(page);
    const resized = (await strokesAt(corner))[0];
    expect(resized?.width).toBeCloseTo((drawn?.width ?? 0) + 100, -1);
    expect(resized?.header).toBe('01020100');
  } finally {
    await remove(
      page,
      (await strokesAt(corner)).map((row) => row.id),
    );
  }
});

test('erases with E the strokes a drag passes over, whole, as one step', async ({ page }) => {
  const corner = await emptyCorner();
  const centre = { x: corner.x + 300, y: corner.y + 200 };

  try {
    const screen = await viewAt(page, centre.x, centre.y, { texts: false });
    await page.keyboard.press('p');
    // Three level lines, one under the other
    for (const y of [100, 200, 300]) {
      await drawThrough(page, screen, [
        { x: corner.x + 100, y: corner.y + y },
        { x: corner.x + 400, y: corner.y + y },
      ]);
    }
    await savedChanges(page);
    expect(await strokesAt(corner)).toHaveLength(3);

    // E, and a drag down across the first two: both deleted, the third left
    await page.keyboard.press('e');
    await expectTool(page, 'Eraser (E)');
    await drawThrough(page, screen, [
      { x: corner.x + 250, y: corner.y + 60 },
      { x: corner.x + 250, y: corner.y + 240 },
    ]);
    await savedChanges(page);
    const left = await strokesAt(corner);
    expect(left).toHaveLength(1);
    expect(left[0]?.y).toBeGreaterThan(corner.y + 250);

    // One undo gives both back
    await page.keyboard.press('Control+z');
    await savedChanges(page);
    expect(await strokesAt(corner)).toHaveLength(3);
  } finally {
    await remove(
      page,
      (await strokesAt(corner)).map((row) => row.id),
    );
  }
});
