// The board as a person meets it (criterion 10 of docs/specs/whiteboard-engine.md), on a board of
// 1 000 squares (criterion 9 of engine-optimisation.md): all of them shown once streamed in, the view following a drag exactly, zooming toward
// the pointer, keeping its centre when the window is resized.
import { expect, test, type Page } from '../support/test.js';
import { E2E_SQUARES, seedBoard } from '../servers.js';
import { boardFrame, dragView, zoomWheel, type BoardFrame } from '../support/board-view.js';
import { readStats, type BoardStats } from '../support/stats.js';

// The board point drawn at a screen point, from the overlay's view and the board's place
function boardPoint(
  stats: BoardStats,
  size: BoardFrame,
  x: number,
  y: number,
): { x: number; y: number } {
  return {
    x: stats.centerX + (x - (size.x + size.width / 2)) / stats.scale,
    y: stats.centerY + (y - (size.y + size.height / 2)) / stats.scale,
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

// Its thousand squares alone: a page another file deleted leaves its bricks on the worker's board
test.beforeAll(() => {
  seedBoard(E2E_SQUARES);
});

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

test('moves the view by exactly the drag of the middle button', async ({ page }) => {
  const before = await readStats(page);

  const frame = await boardFrame(page);
  const y = frame.y + 150;
  await dragView(page, { x: frame.x + 100, y }, { x: frame.x + 300, y });
  const after = await statsChangedFrom(page, before);

  expect(after.centerX).toBeCloseTo(before.centerX - 200 / before.scale, 6);
  expect(after.centerY).toBeCloseTo(before.centerY, 6);
  expect(after.scale).toBe(before.scale);
});

test('zooms toward the pointer with Ctrl, the point under it staying under it', async ({
  page,
}) => {
  const before = await readStats(page);
  const frame = await boardFrame(page);
  const pointer = { x: frame.x + 150, y: frame.y + 100 };
  const anchor = boardPoint(before, frame, pointer.x, pointer.y);

  await page.mouse.move(pointer.x, pointer.y);
  await zoomWheel(page, -300);
  const after = await statsChangedFrom(page, before);
  const moved = boardPoint(after, frame, pointer.x, pointer.y);

  expect(after.scale).toBeGreaterThan(before.scale);
  expect(moved.x).toBeCloseTo(anchor.x, 6);
  expect(moved.y).toBeCloseTo(anchor.y, 6);
});

test('keeps the centre of the view when the window is resized', async ({ page }) => {
  // Moved first: a page still as it opened is shown whole again instead (board-opening.spec.ts)
  const opened = await readStats(page);
  const frame = await boardFrame(page);
  const y = frame.y + 150;
  await dragView(page, { x: frame.x + 100, y }, { x: frame.x + 300, y });
  const before = await statsChangedFrom(page, opened);
  const canvas = page.locator('canvas');
  const style = await canvas.getAttribute('style');

  await page.setViewportSize({ width: 900, height: 600 });
  await expect(canvas).not.toHaveAttribute('style', style ?? '');
  const after = await readStats(page);

  expect(after.centerX).toBe(before.centerX);
  expect(after.centerY).toBe(before.centerY);
});
