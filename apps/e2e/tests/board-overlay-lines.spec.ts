// The work lines drawn sharp (criteria 1 to 4 of docs/specs/overlay-lines.md, 1 and 2 of
// selection-frame.md), read on the screen's own pixels, at device pixel ratios 1 and 1.5 and
// zoom 63, 100 and 137 %:
// - a brick selected alone: each side of its frame 2 device pixels of the selection's colour on
//   the pixel grid (the board on either side, nothing half coloured); its corners square; a
//   round white handle on each corner, its border the line's width, none on the sides;
// - a guide shown while a brick is dragged: one full line of the guides' colour, as wide as
//   the thin line (1 device pixel at a ratio of 1, 2 at 1.5).
// Each test works left of the board, where it is empty, and deletes the bricks it made.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { E2E, E2E_SQUARES } from '../servers.js';
import { distance, dragView, isBoard, rgb, TOLERANCE } from '../support/board-view.js';
import {
  brick,
  create,
  emptyCorner,
  onScreen,
  remove,
  type Screen,
} from '../support/test-bricks.js';
import { readStats } from '../support/stats.js';

// The selection's colour, the guides' (apps/web/src/board/selection-overlay.ts, snap.ts)
const SELECTED = rgb(0x2563eb);
const WHITE = rgb(0xffffff);
const GUIDE = rgb(0xe5484d);

// The frame's line and the thin line, in device pixels, at each ratio (overlay-geometry.ts)
const FRAME_LINE = { 1: 2, 1.5: 2 } as const;
const THIN_LINE = { 1: 1, 1.5: 2 } as const;

// The frame's distance from the brick
const GAP_PX = 4;

type Ratio = 1 | 1.5;

// A page at the ratio, its stand's board
async function pageAt(browser: Browser, ratio: Ratio): Promise<Page> {
  const context = await browser.newContext({
    baseURL: E2E.baseUrl,
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: ratio,
  });
  return context.newPage();
}

// The device pixels of a CSS rectangle, read as [red, green, blue] at (x, y) device pixels from
// its top-left corner, decoded by the browser itself
async function devicePixels(
  page: Page,
  clip: { x: number; y: number; width: number; height: number },
  ratio: number,
): Promise<(x: number, y: number) => number[]> {
  const png = await page.screenshot({ clip, scale: 'device' });
  const width = Math.round(clip.width * ratio);
  const height = Math.round(clip.height * ratio);
  const data = await page.evaluate(
    async ({ base64, w, h }) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(w, h);
      const context = canvas.getContext('2d');

      if (!context) {
        throw new Error('No 2D context');
      }

      context.drawImage(bitmap, 0, 0, w, h);
      return Array.from(context.getImageData(0, 0, w, h).data);
    },
    { base64: png.toString('base64'), w: width, h: height },
  );

  return (x, y) => {
    const at = (y * width + x) * 4;
    return data.slice(at, at + 3);
  };
}

// The runs of pixels close to a colour along a line of pixels: [start, length] each
function runsOf(line: number[][], colour: number[]): [number, number][] {
  const runs: [number, number][] = [];
  let start = -1;

  line.forEach((pixel, i) => {
    const on = distance(pixel, colour) <= TOLERANCE;

    if (on && start < 0) {
      start = i;
    } else if (!on && start >= 0) {
      runs.push([start, i - start]);
      start = -1;
    }
  });

  if (start >= 0) {
    runs.push([start, line.length - start]);
  }

  return runs;
}

// The zoom set through the zoom menu's field, the view read back from the stats
async function zoomTo(page: Page, percent: number): Promise<Screen> {
  await page.getByRole('button', { name: /^Zoom \d+ %, menu$/ }).click();
  const field = page.getByRole('textbox', { name: 'Zoom en pourcentage' });
  await field.fill(String(percent));
  await field.press('Enter');
  await page.keyboard.press('Escape');
  await expect.poll(async () => Math.round((await readStats(page)).scale * 100)).toBe(percent);
  // The stats refresh every 250 ms: the view read once settled
  await page.waitForTimeout(300);
  const size = page.viewportSize() ?? { width: 0, height: 0 };
  return { view: await readStats(page), size };
}

// The page opened on a board point at zoom 100 %, through the zoom menu and a drag of the view
// (a wheel turned with Ctrl does not zoom the page at every device pixel ratio)
async function centreOn(page: Page, x: number, y: number): Promise<Screen> {
  await page.goto('/?stats');
  await expect
    .poll(async () => {
      const stats = await readStats(page);
      return stats.chunks > 0 && stats.loadedChunks === stats.chunks && stats.drawn >= E2E_SQUARES;
    })
    .toBe(true);
  const { view, size } = await zoomTo(page, 100);
  const middle = { x: size.width / 2, y: size.height / 2 };
  await dragView(page, middle, {
    x: middle.x + (view.centerX - x) * view.scale,
    y: middle.y + (view.centerY - y) * view.scale,
  });
  await page.waitForTimeout(300);
  return { view: await readStats(page), size };
}

for (const ratio of [1, 1.5] as const) {
  test(`draws a selected brick's frame and handles sharp at ratio ${String(ratio)}`, async ({
    browser,
  }) => {
    const corner = await emptyCorner();
    const shown = brick(corner.x, corner.y, 176, 72, `Trait net ${String(ratio)}`);
    const page = await pageAt(browser, ratio);
    const ids = await create(page, [shown]);
    const id = ids.get(shown.text) ?? 0;

    try {
      await centreOn(page, corner.x + 88, corner.y + 36);

      for (const percent of [63, 100, 137]) {
        const screen = await zoomTo(page, percent);
        const middle = onScreen(screen, shown.x + 88, shown.y + 36);
        await page.mouse.click(middle.x, middle.y);
        // The pointer away, so no halo is drawn
        const away = onScreen(screen, shown.x - 150, shown.y - 150);
        await page.mouse.move(away.x, away.y);
        await page.waitForTimeout(200);

        const left = onScreen(screen, shown.x, shown.y);
        const right = onScreen(screen, shown.x + shown.width, shown.y + shown.height);
        const label = `ratio ${String(ratio)}, ${String(percent)} %`;

        // Across the top side, a quarter along (away from the handles): the board, then exactly
        // the frame's line, then the board again up to the brick
        const x = left.x + (right.x - left.x) / 4;
        const topClip = { x: Math.floor(x), y: Math.floor(left.y - 14), width: 1, height: 13 };
        const top = await devicePixels(page, topClip, ratio);
        const column = Array.from({ length: Math.round(13 * ratio) }, (_, i) => top(0, i));
        const blue = runsOf(column, SELECTED);
        expect(blue, label).toHaveLength(1);
        const [start = 0, length = 0] = blue[0] ?? [];
        expect(length, label).toBe(FRAME_LINE[ratio]);
        // On the grid: the pixels on either side are the board's, not a blend
        expect(isBoard(column[start - 1] ?? []), label).toBe(true);
        expect(isBoard(column[start + length] ?? []), label).toBe(true);

        // Across the left side, a quarter down: the same
        const y = left.y + (right.y - left.y) / 4;
        const sideClip = { x: Math.floor(left.x - 14), y: Math.floor(y), width: 13, height: 1 };
        const side = await devicePixels(page, sideClip, ratio);
        const row = Array.from({ length: Math.round(13 * ratio) }, (_, i) => side(i, 0));
        const sideBlue = runsOf(row, SELECTED);
        expect(sideBlue, label).toHaveLength(1);
        expect(sideBlue[0]?.[1], label).toBe(FRAME_LINE[ratio]);

        // Square corners (selection-frame.md): just past the corner's handle, the top side's line
        // is on the same device rows as a quarter along (a rounded corner would bend it down)
        const nearCorner = await devicePixels(
          page,
          { ...topClip, x: Math.floor(left.x + 1) },
          ratio,
        );
        const cornerColumn = Array.from({ length: Math.round(13 * ratio) }, (_, i) =>
          nearCorner(0, i),
        );
        expect(runsOf(cornerColumn, SELECTED), `${label}: the square corner`).toEqual(blue);

        // No handle at the top side's middle: the line alone there, as a quarter along
        const middleTop = await devicePixels(
          page,
          { ...topClip, x: Math.floor((left.x + right.x) / 2) },
          ratio,
        );
        const middleColumn = Array.from({ length: Math.round(13 * ratio) }, (_, i) =>
          middleTop(0, i),
        );
        expect(runsOf(middleColumn, SELECTED), `${label}: no side handle`).toEqual(blue);

        // The north-west handle, a white disc centred on the frame's corner: white at its centre,
        // its border the selection's colour, as wide on its left as the frame's line
        const handle = { x: left.x - GAP_PX - 0.75, y: left.y - GAP_PX - 0.75 };
        const centrePixels = await devicePixels(
          page,
          { x: Math.floor(handle.x) - 1, y: Math.floor(handle.y) - 1, width: 2, height: 2 },
          ratio,
        );
        const side2 = Math.round(2 * ratio);
        const whitest = Math.min(
          ...Array.from({ length: side2 * side2 }, (_, i) =>
            distance(centrePixels(i % side2, Math.floor(i / side2)), WHITE),
          ),
        );
        expect(whitest, `${label}: the handle's centre`).toBeLessThanOrEqual(TOLERANCE);
        const handleClip = {
          x: Math.floor(handle.x - 8),
          y: Math.floor(handle.y),
          width: 8,
          height: 1,
        };
        const across = await devicePixels(page, handleClip, ratio);
        const handleRow = Array.from({ length: Math.round(8 * ratio) }, (_, i) => across(i, 0));
        const borders = runsOf(handleRow, SELECTED);
        expect(borders, `${label}: the handle's left border`).toHaveLength(1);
        expect(Math.abs((borders[0]?.[1] ?? 0) - FRAME_LINE[ratio]), label).toBeLessThanOrEqual(1);

        await page.keyboard.press('Escape');
      }
    } finally {
      await remove(page, [id]);
      await page.context().close();
    }
  });

  test(`draws a guide as one full thin line at ratio ${String(ratio)}`, async ({ browser }) => {
    const corner = await emptyCorner();
    const still = brick(corner.x, corner.y, 200, 100, `Guide fixe ${String(ratio)}`);
    const moved = brick(corner.x + 300, corner.y + 200, 120, 60, `Guide glissé ${String(ratio)}`);
    const page = await pageAt(browser, ratio);
    const ids = await create(page, [still, moved]);

    try {
      const screen = await centreOn(page, corner.x + 200, corner.y + 120);

      // Dragged 296 left, its left edge 4 units right of the still brick's: snapped onto it, a
      // vertical guide at the still brick's left edge
      const from = onScreen(screen, moved.x + 60, moved.y + 30);
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x - 296, from.y, { steps: 10 });
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));

      // A row crossing the guide between the two bricks, away from both (the dragged one's top
      // is 100 units below the still one's bottom)
      const at = onScreen(screen, still.x, still.y + still.height + 50);
      const clip = { x: Math.floor(at.x - 6), y: Math.floor(at.y), width: 12, height: 1 };
      const pixels = await devicePixels(page, clip, ratio);
      const row = Array.from({ length: Math.round(12 * ratio) }, (_, i) => pixels(i, 0));
      const red = runsOf(row, GUIDE);

      expect(red).toHaveLength(1);
      expect(red[0]?.[1]).toBe(THIN_LINE[ratio]);
      const [start = 0, length = 0] = red[0] ?? [];
      expect(isBoard(row[start - 1] ?? [])).toBe(true);
      expect(isBoard(row[start + length] ?? [])).toBe(true);

      // Put back: Escape cancels the drag
      await page.keyboard.press('Escape');
      await page.mouse.up();
    } finally {
      await remove(page, [...ids.values()]);
      await page.context().close();
    }
  });
}
