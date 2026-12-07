// The board as a person meets it (criterion 10 of docs/specs/whiteboard-engine.md), on a board of
// 1 000 squares (criterion 9 of engine-optimisation.md): all of them shown once streamed in, the view following a drag exactly, zooming toward
// the pointer, keeping its centre when the window is resized.
import { expect, test, type Page } from '@playwright/test';
import { E2E_SQUARES } from '../servers.js';
import { readStats, type BoardStats } from '../support/stats.js';

// The board point drawn at a screen point, from the overlay's view and the window's size
function boardPoint(stats: BoardStats, page: Page, x: number, y: number): { x: number; y: number } {
  const size = page.viewportSize() ?? { width: 0, height: 0 };

  return {
    x: stats.centerX + (x - size.width / 2) / stats.scale,
    y: stats.centerY + (y - size.height / 2) / stats.scale,
  };
}

// The overlay's figures once they differ from `before` and have settled: the same on two reads
// past one refresh (it refreshes every 250 ms), so a move still under way is not taken for its end
async function statsChangedFrom(page: Page, before: BoardStats): Promise<BoardStats> {
  let last = before;

  await expect
    .poll(
      async () => {
        const now = await readStats(page);
        const settled = JSON.stringify(now) === JSON.stringify(last);
        last = now;
        return settled && JSON.stringify(now) !== JSON.stringify(before);
      },
      { intervals: [300] },
    )
    .toBe(true);

  return last;
}

// The page opened, its chunks all streamed in: the overlay changes only with the view after that
test.beforeEach(async ({ page }) => {
  await page.goto('/?stats');
  await expect(page.getByTestId('stats')).toBeVisible();
  await expect.poll(async () => (await readStats(page)).drawn).toBe(E2E_SQUARES);
});

test('shows every square of the board once its chunks are streamed in', async ({ page }) => {
  const stats = await readStats(page);

  expect(stats.total).toBe(E2E_SQUARES);
  expect(stats.mode).toBe('squares');
  expect(stats.loadedChunks).toBe(stats.chunks);
});

test('moves the view by exactly the drag', async ({ page }) => {
  const before = await readStats(page);

  await page.mouse.move(400, 300);
  await page.mouse.down();
  await page.mouse.move(500, 300, { steps: 5 });
  await page.mouse.move(600, 300, { steps: 5 });
  await page.mouse.up();
  const after = await statsChangedFrom(page, before);

  expect(after.centerX).toBeCloseTo(before.centerX - 200 / before.scale, 6);
  expect(after.centerY).toBeCloseTo(before.centerY, 6);
  expect(after.scale).toBe(before.scale);
});

test('zooms toward the pointer, the point under it staying under it', async ({ page }) => {
  const before = await readStats(page);
  const anchor = boardPoint(before, page, 300, 200);

  await page.mouse.move(300, 200);
  await page.mouse.wheel(0, -300);
  const after = await statsChangedFrom(page, before);
  const moved = boardPoint(after, page, 300, 200);

  expect(after.scale).toBeGreaterThan(before.scale);
  expect(moved.x).toBeCloseTo(anchor.x, 6);
  expect(moved.y).toBeCloseTo(anchor.y, 6);
});

test('keeps the centre of the view when the window is resized', async ({ page }) => {
  const before = await readStats(page);

  await page.setViewportSize({ width: 900, height: 600 });
  await expect(page.locator('canvas')).toHaveAttribute('style', /width: 900px/);
  const after = await readStats(page);

  expect(after.centerX).toBe(before.centerX);
  expect(after.centerY).toBe(before.centerY);
});
