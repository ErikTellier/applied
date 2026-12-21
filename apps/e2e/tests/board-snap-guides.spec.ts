// Alignment guides as a person uses them (criteria 5 and 6 of docs/specs/snap-guides.md), with
// the real mouse and keyboard, on the board of E2E_SQUARES bricks at zoom 100 %:
// - a brick dragged with its top 4 px below a neighbour's: a guide drawn while the button is
//   down, the brick saved at the same top, seen by a second page within 3 s; with Ctrl held (Alt
//   copies, docs/specs/variables-and-prefabs.md, item 5),
//   saved where the pointer put it;
// - a brick resized by its east handle near a neighbour's right edge: saved at that width.
// Each test works left of the board, where it is empty, and deletes the bricks it made.
import { expect, test, type Page } from '../support/test.js';
import { E2E } from '../servers.js';
import { distance, rgb, savedChanges, TOLERANCE, viewAt } from '../support/board-view.js';
import {
  brick,
  colourAt,
  create,
  emptyCorner,
  fieldsOn,
  onScreen,
  remove,
  type Screen,
} from '../support/test-bricks.js';

// How soon a second page shows a change, in ms
const OTHER_PAGE_MS = 3_000;

// The guides' colour (apps/web/src/board/snap.ts)
const GUIDE_COLOR = 0xe5484d;

// The guides the page shows
function guidesOn(page: Page): Promise<{ axis: string; at: number }[]> {
  return page.evaluate(() =>
    [
      ...((window as unknown as { __selection?: { guides: { axis: string; at: number }[] } })
        .__selection?.guides ?? []),
    ].map(({ axis, at }) => ({ axis, at })),
  );
}

// Whether a horizontal guide is drawn at board y, at board x: on one of the two rows of pixels
// around that line, which falls between them when the view lies at a fraction
async function guideAt(page: Page, screen: Screen, x: number, y: number): Promise<boolean> {
  const point = onScreen(screen, x, y);

  for (const row of [Math.floor(point.y), Math.ceil(point.y)]) {
    const colour = await colourAt(page, { x: point.x, y: row });

    if (distance(colour, rgb(GUIDE_COLOR)) <= TOLERANCE) {
      return true;
    }
  }

  return false;
}

test('snaps a brick dragged near a neighbour’s top, showing a guide; free with Ctrl', async ({
  page,
  browser,
}) => {
  const corner = await emptyCorner();
  const above = brick(corner.x, corner.y, 200, 100, 'Repère haut');
  const moved = brick(corner.x, corner.y + 300, 120, 60, 'Repère glissé');
  const ids = await create(page, [above, moved]);
  const aboveId = ids.get(above.text) ?? 0;
  const movedId = ids.get(moved.text) ?? 0;
  const context = await browser.newContext({ baseURL: E2E.baseUrl, viewport: page.viewportSize() });
  const other = await context.newPage();

  try {
    await viewAt(other, corner.x + 300, corner.y + 150, { texts: false });
    const screen = await viewAt(page, corner.x + 300, corner.y + 150, { texts: false });
    const scale = screen.view.scale;

    // Dragged by its middle 400 right and 296 up: its top 4 below the neighbour's
    const from = onScreen(screen, moved.x + 60, moved.y + 30);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 400 * scale, from.y - 296 * scale, { steps: 10 });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));

    expect(await guidesOn(page)).toContainEqual({ axis: 'y', at: above.y });
    // Drawn between the two bricks, along their tops
    expect(await guideAt(page, screen, corner.x + 300, above.y)).toBe(true);

    await page.mouse.up();
    expect(await guidesOn(page)).toEqual([]);
    expect((await fieldsOn(page, movedId))?.y).toBe(above.y);
    await savedChanges(page);
    await expect
      .poll(async () => (await fieldsOn(other, movedId))?.y, { timeout: OTHER_PAGE_MS })
      .toBe(above.y);

    // Back down 50, then up 54 with Ctrl held: 4 below, not snapped
    const again = onScreen(screen, moved.x + 400 + 60, above.y + 30);
    await page.mouse.move(again.x, again.y);
    await page.mouse.down();
    await page.mouse.move(again.x, again.y + 50 * scale, { steps: 5 });
    await page.keyboard.down('Control');
    await page.mouse.move(again.x, again.y + 4 * scale, { steps: 5 });
    expect(await guidesOn(page)).toEqual([]);
    await page.mouse.up();
    await page.keyboard.up('Control');
    const free = (await fieldsOn(page, movedId))?.y ?? 0;
    expect(Math.abs(free - (above.y + 4))).toBeLessThan(1.5);
    await savedChanges(page);
  } finally {
    await context.close();
    await remove(page, [aboveId, movedId]);
  }
});

test('snaps the east side of a brick resized to a neighbour’s right edge', async ({ page }) => {
  const corner = await emptyCorner();
  const wide = brick(corner.x, corner.y, 200, 100, 'Repère large');
  const narrow = brick(corner.x, corner.y + 200, 120, 60, 'Repère étroit');
  const ids = await create(page, [wide, narrow]);
  const wideId = ids.get(wide.text) ?? 0;
  const narrowId = ids.get(narrow.text) ?? 0;

  try {
    const screen = await viewAt(page, corner.x + 150, corner.y + 150, { texts: false });
    const scale = screen.view.scale;

    // Selected alone, its east handle 4 px right of its right edge, dragged 77 units right:
    // the right edge 3 short of the neighbour's
    const middle = onScreen(screen, narrow.x + 60, narrow.y + 30);
    await page.mouse.click(middle.x, middle.y);
    const handle = onScreen(screen, narrow.x + narrow.width, narrow.y + 30);
    await page.mouse.move(handle.x + 4, handle.y);
    await page.mouse.down();
    await page.mouse.move(handle.x + 4 + 77 * scale, handle.y, { steps: 5 });
    expect(await guidesOn(page)).toContainEqual({ axis: 'x', at: wide.x + wide.width });
    await page.mouse.up();

    expect(await fieldsOn(page, narrowId)).toMatchObject({ x: narrow.x, width: wide.width });
    await savedChanges(page);
  } finally {
    await remove(page, [wideId, narrowId]);
  }
});
