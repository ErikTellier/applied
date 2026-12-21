// The switch between the levels of detail (criterion 10 of docs/specs/engine-optimisation.md): on
// a board of 100 000 squares, the pixels around the centre just below 1/64 px per unit (the
// preview tiles) and just above (the squares) are the same, within a small tolerance.
import { expect, test, type Page } from '../support/test.js';
import { E2E_SQUARES, seedBoard } from '../servers.js';
import { boardFrame, zoomWheel } from '../support/board-view.js';
import { readStats } from '../support/stats.js';

const SQUARES = 100_000;

// The scale the levels switch at, and how far each side of it the two pictures are taken: the
// wheel's factor is e^(0.002 × px), so 10 px is 2 % each way
const SWITCH_SCALE = 1 / 64;
const WHEEL_ZOOM_PER_PIXEL = 0.002;
const SIDE_PX = 10;

// The least wheel a mouse's notch gives; under it, a wheel with Ctrl is a pinch
// (apps/web/src/board/board-controls.ts)
const NOTCH_PX = 50;

// The region compared, around the centre, and the blocks its colours are averaged over: the two
// pictures are 4 % apart in zoom, so a square moves a few pixels at most between them
const REGION_PX = 256;
const BLOCK_PX = 32;

// The largest difference allowed between two blocks' mean, per channel, out of 255
const TOLERANCE = 4;

// How long a switch of level may take: the preview tiles are fetched and uploaded first, slower
// under a full e2e run's load than the 5 s a poll waits by default
const SWITCH_MS = 20_000;

// The mean colour of each block of the region around the page's centre, in a screenshot: decoded
// by the browser itself, so no image library is needed
async function blockMeans(page: Page): Promise<number[]> {
  const size = await boardFrame(page);
  const png = await page.screenshot({
    clip: {
      x: size.x + size.width / 2 - REGION_PX / 2,
      y: size.y + size.height / 2 - REGION_PX / 2,
      width: REGION_PX,
      height: REGION_PX,
    },
  });

  return page.evaluate(
    async ({ base64, region, block }) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(region, region);
      const context = canvas.getContext('2d');

      if (!context) {
        throw new Error('No 2D context');
      }

      context.drawImage(bitmap, 0, 0, region, region);
      const { data } = context.getImageData(0, 0, region, region);
      const means: number[] = [];

      for (let by = 0; by < region; by += block) {
        for (let bx = 0; bx < region; bx += block) {
          const sums = [0, 0, 0];

          for (let y = by; y < by + block; y++) {
            for (let x = bx; x < bx + block; x++) {
              const at = (y * region + x) * 4;
              sums[0] = (sums[0] ?? 0) + (data[at] ?? 0);
              sums[1] = (sums[1] ?? 0) + (data[at + 1] ?? 0);
              sums[2] = (sums[2] ?? 0) + (data[at + 2] ?? 0);
            }
          }

          means.push(...sums.map((sum) => sum / (block * block)));
        }
      }

      return means;
    },
    { base64: png.toString('base64'), region: REGION_PX, block: BLOCK_PX },
  );
}

// Zooms around the centre by `px` of wheel with Ctrl (positive zooms out), once the overlay shows
// the change; a move under a notch (50 px, less is a pinch) played as a notch and its way back
async function wheel(page: Page, px: number): Promise<void> {
  const before = await readStats(page);
  const size = await boardFrame(page);
  await page.mouse.move(size.x + size.width / 2, size.y + size.height / 2);

  if (Math.abs(px) < NOTCH_PX) {
    const sign = px < 0 ? -1 : 1;
    await zoomWheel(page, px + sign * NOTCH_PX);
    await zoomWheel(page, -sign * NOTCH_PX);
  } else {
    await zoomWheel(page, px);
  }

  await expect.poll(async () => (await readStats(page)).scale).not.toBe(before.scale);
}

// Zooms to a scale, to a wheel's pixel. The scale is read once the overlay has it (it refreshes every
// 250 ms) and corrected if it was still moving: the board fits its page again as the interface is hidden
async function zoomTo(page: Page, scale: number): Promise<void> {
  await expect
    .poll(async () => {
      await page.waitForTimeout(400);
      const now = (await readStats(page)).scale;
      const px = Math.round(Math.log(now / scale) / WHEEL_ZOOM_PER_PIXEL);

      if (px !== 0) {
        await wheel(page, px);
      }

      return Math.abs(px);
    })
    .toBe(0);
}

// A window small enough that the zoom may go out past 1/64 px per unit: it stops at half the zoom
// fitting the board, 1/80 px per unit at 450 px for this board's 19 000 units
test.use({ viewport: { width: 800, height: 450 } });

test.beforeAll(() => {
  seedBoard(SQUARES);
});

test.afterAll(() => {
  seedBoard(E2E_SQUARES);
});

test('shows the same picture on both sides of the switch to the squares', async ({ page }) => {
  await page.goto('/?stats');
  await expect.poll(async () => (await readStats(page)).total).toBe(SQUARES);
  // The interface hidden (Ctrl+\, docs/specs/whiteboard-shell.md, item 1): the tree, the
  // inspector, the page's title and the dock would cover the region compared in so small a window
  await page.locator('canvas').focus();
  await page.keyboard.press('Control+Backslash');
  await expect(page.getByRole('navigation', { name: 'Notebook' })).toBeHidden();
  await expect
    .poll(async () => {
      const stats = await readStats(page);
      return stats.loadedChunks === stats.chunks;
    })
    .toBe(true);

  // Just above the switch: the squares
  await zoomTo(page, SWITCH_SCALE * Math.exp(SIDE_PX * WHEEL_ZOOM_PER_PIXEL));
  // The overlay shows the view's scale at once, the mode at the frame drawn after it: polled
  await expect
    .poll(async () => (await readStats(page)).mode, { timeout: SWITCH_MS })
    .toBe('squares');
  const squares = await blockMeans(page);

  // Just below: the preview tiles
  await wheel(page, 2 * SIDE_PX);
  await expect.poll(async () => (await readStats(page)).mode, { timeout: SWITCH_MS }).toBe('tiles');
  const tiles = await blockMeans(page);

  const worst = Math.max(...squares.map((mean, i) => Math.abs(mean - (tiles[i] ?? 0))));
  test.info().annotations.push({ type: 'largest block difference', description: worst.toFixed(2) });
  expect(worst).toBeLessThanOrEqual(TOLERANCE);
});
