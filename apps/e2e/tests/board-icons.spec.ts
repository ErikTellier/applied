// Icons as a person adds them (docs/specs/icon-library.md, Tests and benchmark; icon-sets.md,
// Validation), at zoom 100 % left of the board, where it is empty: I opens Insert in the inspector,
// "data" typed, Enter places the database at the view's centre, 64 square, Ink, its strokes drawn
// and its inside left clear, Insert left open, Escape going back; Blue chosen in the inspector; a
// corner dragged sideways keeps it square; read again after a reload, still drawn; + › Icon opens
// Insert again, its tabs shown, another icon dragged from it lands where it is dropped; Replace
// icon… gives the first another name. The test deletes what it made.
import { BRICK_COLORS } from '@applied/contracts/brick';
import { expect, test, type Page } from '@playwright/test';
import { distance, isBoard, query, rgb, savedChanges, viewAt } from '../support/board-view.js';
import { colourAt, emptyCorner, onScreen, remove } from '../support/test-bricks.js';
import { inspector as panel, section } from '../support/inspector.js';

interface Row {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  color: number;
}

// The icons saved within the rectangle, by id
function savedIcons(area: { x: number; y: number; width: number; height: number }) {
  return query<Row>(
    `SELECT id, x, y, width, height, text, color FROM brick WHERE shape = 8
      AND x >= ?1 AND y >= ?2 AND x < ?3 AND y < ?4 ORDER BY id`,
    [area.x, area.y, area.x + area.width, area.y + area.height],
  );
}

// An icon of the library dragged onto the board's canvas at a screen point, as the browser sends
// a drag and its drop
async function dragIcon(page: Page, name: string, point: { x: number; y: number }): Promise<void> {
  await page.evaluate(
    ({ name, point }) => {
      const cell = document.querySelector(`.icon-cell[data-icon="${name}"]`);
      const board = document.querySelector('canvas');
      const data = new DataTransfer();
      cell?.dispatchEvent(new DragEvent('dragstart', { dataTransfer: data, bubbles: true }));
      const at = {
        clientX: point.x,
        clientY: point.y,
        dataTransfer: data,
        bubbles: true,
        cancelable: true,
      };
      board?.dispatchEvent(new DragEvent('dragover', at));
      board?.dispatchEvent(new DragEvent('drop', at));
      cell?.dispatchEvent(new DragEvent('dragend', { dataTransfer: data, bubbles: true }));
    },
    { name, point },
  );
}

test('places an icon from the library, colours it, resizes it square, keeps it, replaces it; drags another', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const area = { x: corner.x - 1_500, y: corner.y - 1_500, width: 3_000, height: 3_000 };
  const made: number[] = [];

  try {
    const screen = await viewAt(page, corner.x, corner.y, { texts: false });
    await page.locator('canvas').focus();

    // I, "data", Enter: the database at the view's centre, Insert left open in the inspector for
    // the next (icon-sets.md, use case 4); Escape goes back
    await page.keyboard.press('i');
    const library = panel(page).getByRole('region', { name: 'Insert' });
    await expect(library.getByRole('textbox', { name: 'Search icons' })).toBeFocused();
    await expect(library).toBeVisible();
    await library.getByRole('textbox', { name: 'Search icons' }).fill('data');
    await expect(library.getByRole('button', { name: 'database', exact: true })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await savedIcons(area)).length).toBe(1);
    await expect(library).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(library).toBeHidden();
    await expect.poll(async () => (await savedIcons(area)).length).toBe(1);
    const [placed] = await savedIcons(area);
    made.push(placed?.id ?? 0);
    expect(placed).toMatchObject({
      x: corner.x - 32,
      y: corner.y - 32,
      width: 64,
      height: 64,
      text: 'database',
      color: 0,
    });

    // Its left side (Lucide's x = 3 of 24) stroked in Ink; inside the cylinder, the board
    const unit = 64 / 24;
    const side = onScreen(screen, corner.x - 32 + 3 * unit, corner.y - 32 + 9 * unit);
    const inside = onScreen(screen, corner.x, corner.y - 32 + 10.5 * unit);
    await expect
      .poll(async () => distance(await colourAt(page, side), rgb(BRICK_COLORS[0])))
      .toBeLessThan(40);
    expect(isBoard(await colourAt(page, inside))).toBe(true);

    // Named in the inspector; Blue chosen
    const inspector = panel(page);
    await expect(inspector.locator('.shell-insp-kind')).toHaveText('Icon');
    await expect(inspector.getByRole('button', { name: 'Replace icon…' })).toBeVisible();
    await (await section(page, 'Colour')).getByRole('button', { name: 'Colour Blue' }).click();
    await savedChanges(page);
    await expect.poll(async () => (await savedIcons(area))[0]?.color).toBe(2);
    await expect
      .poll(async () => distance(await colourAt(page, side), rgb(BRICK_COLORS[2])))
      .toBeLessThan(40);

    // Its bottom-right corner dragged right only: square, larger
    const outer = onScreen(screen, corner.x + 32, corner.y + 32);
    const handle = { x: outer.x + 3, y: outer.y + 3 };
    await page.mouse.move(handle.x, handle.y);
    await page.waitForTimeout(100);
    await page.mouse.down();
    await page.mouse.move(handle.x + 36, handle.y, { steps: 6 });
    await page.mouse.up();
    await savedChanges(page);
    await expect.poll(async () => (await savedIcons(area))[0]?.width ?? 0).toBeGreaterThan(64);
    const [resized] = await savedIcons(area);
    expect(resized?.height).toBe(resized?.width);
    expect(resized).toMatchObject({ x: corner.x - 32, y: corner.y - 32 });

    // Read again after a reload: still drawn, in Blue
    const again = await viewAt(page, corner.x, corner.y, { texts: false });
    const big = (resized?.width ?? 64) / 24;
    const sideAgain = onScreen(again, corner.x - 32 + 3 * big, corner.y - 32 + 9 * big);
    await expect
      .poll(async () => distance(await colourAt(page, sideAgain), rgb(BRICK_COLORS[2])))
      .toBeLessThan(40);

    // + › Icon: Insert again, its tabs; Logos and Cloud not installed yet say so
    await page.getByRole('button', { name: 'Insert', exact: true }).click();
    await page.getByRole('menuitem', { name: /Icon/u }).click();
    await expect(library).toBeVisible();
    await library.getByRole('tab', { name: 'Logos' }).click();
    await expect(library.getByRole('tab', { name: 'Logos' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(library.getByRole('textbox', { name: 'Search logos' })).toBeVisible();
    await library.getByRole('tab', { name: 'Cloud' }).click();
    await expect(library.getByRole('group', { name: 'Providers' })).toBeVisible();
    await library.getByRole('tab', { name: 'Icons' }).click();

    // Another dragged from Insert: where it is dropped, Insert left open
    await library.getByRole('textbox', { name: 'Search icons' }).fill('user');
    await expect(library.getByRole('button', { name: 'user', exact: true })).toBeVisible();
    await dragIcon(page, 'user', onScreen(again, corner.x, corner.y + 300));
    await expect.poll(async () => (await savedIcons(area)).length).toBe(2);
    const dropped = (await savedIcons(area))[1];
    made.push(dropped?.id ?? 0);
    expect(dropped?.text).toBe('user');
    expect(dropped?.x ?? 0).toBeCloseTo(corner.x - 32, -0.5);
    expect(dropped?.y ?? 0).toBeCloseTo(corner.y + 268, -0.5);
    await expect(library).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(library).toBeHidden();

    // The first clicked, Replace icon…, "server", Enter: renamed, kept in its place
    const centre = onScreen(again, corner.x, corner.y);
    await page.mouse.click(centre.x, centre.y);
    await inspector.getByRole('button', { name: 'Replace icon…' }).click();
    const replacing = panel(page).getByRole('region', { name: 'Replace icon' });
    await replacing.getByRole('textbox', { name: 'Search icons' }).fill('server');
    await expect(replacing.getByRole('button', { name: 'server', exact: true })).toBeVisible();
    await page.keyboard.press('Enter');
    await savedChanges(page);
    await expect.poll(async () => (await savedIcons(area))[0]?.text).toBe('server');
    expect((await savedIcons(area))[0]).toMatchObject({ x: corner.x - 32, color: 2 });
  } finally {
    made.push(...(await savedIcons(area)).map((row) => row.id));
    await remove(
      page,
      [...new Set(made)].filter((id) => id > 0),
    );
  }
});
