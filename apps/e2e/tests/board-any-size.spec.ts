// Bricks past the old limits, as a person meets them (docs/specs/layouts-without-limits.md, step
// 1), left of the board, where it is empty:
// - a box of 24 000 × 9 000: drawn and met by a click near its far corner, eleven screens from
//   the one it starts at; its height typed past 2 047, its new bottom drawn, one Ctrl+Z back; the
//   same once read again after a reload;
// - a circle of 24 shows "MR" whole; a box dragged smaller stops at 8 units, typed at 1 it is.
// Each test deletes what it made.
import { SHAPE_ELLIPSE } from '@applied/contracts/brick';
import { expect, test } from '../support/test.js';
import { isBoard, query, savedChanges, viewAt, zoomTo } from '../support/board-view.js';
import { typeInto } from '../support/inspector.js';
import { brick, colourAt, create, emptyCorner, onScreen, remove } from '../support/test-bricks.js';

const sizeOf = async (id: number): Promise<{ width: number; height: number } | undefined> =>
  (
    await query<{ width: number; height: number }>(
      'SELECT width, height FROM brick WHERE id = ?1',
      [id],
    )
  )[0];

test('draws, meets and resizes a box of 24 000 units far from its corner', async ({ page }) => {
  const corner = await emptyCorner();
  const box = brick(corner.x - 26_000, corner.y, 24_000, 9_000, 'Any size');
  const ids: number[] = [];

  try {
    ids.push((await create(page, [box])).get('Any size') ?? 0);
    const [id = 0] = ids;
    const far = { x: box.x + box.width, y: box.y + box.height };

    // Its far corner, read from the server: the box inside it, the board outside
    const screen = await viewAt(page, far.x, far.y, { texts: false });
    const inside = onScreen(screen, far.x - 100, far.y - 100);
    const below = onScreen(screen, far.x - 100, far.y + 100);
    await expect.poll(async () => isBoard(await colourAt(page, inside))).toBe(false);
    expect(isBoard(await colourAt(page, below))).toBe(true);

    // Pressed there, its height typed
    await page.mouse.click(inside.x, inside.y);
    await typeInto(page, 'Height', '9200');
    await savedChanges(page);
    expect(await sizeOf(id)).toEqual({ width: 24_000, height: 9_200 });
    await expect.poll(async () => isBoard(await colourAt(page, below))).toBe(false);

    const again = await viewAt(page, far.x, far.y, { texts: false });
    const belowAgain = onScreen(again, far.x - 100, far.y + 100);
    await expect.poll(async () => isBoard(await colourAt(page, belowAgain))).toBe(false);

    // Past the largest side: held to it
    await page.mouse.click(belowAgain.x, belowAgain.y);
    await typeInto(page, 'Width', '99000');
    await savedChanges(page);
    expect((await sizeOf(id))?.width).toBe(32_000);
    await page.locator('canvas').focus();
    await page.keyboard.press('Control+z');
    await savedChanges(page);
    expect((await sizeOf(id))?.width).toBe(24_000);
  } finally {
    await remove(page, ids);
  }
});

test('shows a short text whole in a circle of 24, and stops a resize by hand at 8', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const avatar = { ...brick(corner.x, corner.y, 24, 24, 'MR', SHAPE_ELLIPSE), textPx: 10 };
  const box = brick(corner.x + 60, corner.y, 40, 40, 'Any small');
  const ids: number[] = [];

  try {
    const made = await create(page, [avatar, box]);
    ids.push(...made.values());
    await viewAt(page, corner.x + 50, corner.y + 20, { texts: false });
    const screen = await zoomTo(page, 400);
    await expect(page.getByText('MR', { exact: true }).first()).toBeVisible();

    const inside = onScreen(screen, box.x + 8, box.y + 8);
    await page.mouse.click(inside.x, inside.y);
    const handle = onScreen(screen, box.x + box.width, box.y + box.height);
    await page.mouse.move(handle.x + 3, handle.y + 3);
    await page.waitForTimeout(100);
    await page.mouse.down();
    await page.mouse.move(handle.x - 400, handle.y - 400, { steps: 6 });
    await page.mouse.up();
    await savedChanges(page);
    expect(await sizeOf(made.get('Any small') ?? 0)).toEqual({ width: 8, height: 8 });

    await typeInto(page, 'Height', '1');
    await savedChanges(page);
    expect(await sizeOf(made.get('Any small') ?? 0)).toEqual({ width: 8, height: 1 });
  } finally {
    await remove(page, ids);
  }
});
