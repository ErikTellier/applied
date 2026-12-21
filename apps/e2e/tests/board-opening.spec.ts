// A page opens whole (docs/specs/zoom-menu.md, A page opens whole), the board seeded wider than
// the window at 100 %:
// - loaded, all it holds is in view between the panels, and still is once the inspector is closed
//   then opened; a view zoomed by hand keeps its zoom through the same;
// - left zoomed in, then opened again from the tree, it is whole again; Back shows it where it was.
import { expect, test, type Page } from '../support/test.js';
import { E2E } from '../servers.js';
import { boardFrame, query, zoomWheel } from '../support/board-view.js';
import { readStats } from '../support/stats.js';
import { tree } from '../support/tree.js';

const TITLE = 'Opened from the tree';

// The first page's bricks alone: those of the pages other files made lie millions of units away, and
// stay there, unseen, once their page is deleted
const FIRST_PAGE_REACH = 1_000_000;

// The share of the board's free width or height, the larger, that the bricks take, and whether all
// of them are in view
async function shown(page: Page): Promise<{ whole: boolean; filled: number; scale: number }> {
  const [bounds] = await query<{ x: number; y: number; x2: number; y2: number }>(
    `SELECT min(x) AS x, min(y) AS y, max(x + width) AS x2, max(y + height) AS y2 FROM brick
      WHERE abs(x) < ?1 AND abs(y) < ?1`,
    [FIRST_PAGE_REACH],
  );
  const { centerX, centerY, scale } = await readStats(page);
  const { width, height } = await boardFrame(page);
  const { x = 0, y = 0, x2 = 0, y2 = 0 } = bounds ?? {};
  const left = (x - centerX) * scale + width / 2;
  const right = (x2 - centerX) * scale + width / 2;
  const top = (y - centerY) * scale + height / 2;
  const bottom = (y2 - centerY) * scale + height / 2;

  return {
    whole: left >= 0 && top >= 0 && right <= width && bottom <= height,
    // The room a page opened leaves at the sides (board-engine.ts, PAGE_INSETS)
    filled: Math.max((right - left) / (width - 80), (bottom - top) / (height - 120)),
    scale,
  };
}

// All in view, as large as the window lets it
async function expectWhole(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      const { whole, filled } = await shown(page);
      return whole && Math.abs(filled - 1) < 0.01;
    })
    .toBe(true);
}

async function open(page: Page): Promise<void> {
  await page.goto('/?stats');
  await expect(page.getByText('Select something to see its properties here.')).toBeVisible();
}

// The inspector closed or opened, the board resized
async function toggleInspector(page: Page): Promise<void> {
  const { width } = await boardFrame(page);
  await page.getByRole('button', { name: 'Inspector (Ctrl+I)' }).click();
  await expect.poll(async () => (await boardFrame(page)).width).not.toBe(width);
  // The overlay's refresh (250 ms)
  await page.waitForTimeout(400);
}

async function zoomIn(page: Page): Promise<number> {
  const frame = await boardFrame(page);
  const { scale } = await readStats(page);
  await page.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2);
  await zoomWheel(page, -600);
  await expect.poll(async () => (await readStats(page)).scale).toBeGreaterThan(scale * 2);
  await page.waitForTimeout(400);
  return (await readStats(page)).scale;
}

test('opens whole between the panels, and stays so until the view is moved', async ({ page }) => {
  await open(page);
  await expectWhole(page);
  await toggleInspector(page);
  await expectWhole(page);
  await toggleInspector(page);
  await expectWhole(page);

  const zoomed = await zoomIn(page);
  await toggleInspector(page);
  expect((await shown(page)).scale).toBeCloseTo(zoomed, 6);
});

test('opens whole from the tree, and where it was left by Back', async ({ page }) => {
  const made = (await (
    await fetch(`${E2E.apiUrl}/v1/pages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ section: 1, title: TITLE }),
    })
  ).json()) as { id: number };

  try {
    await open(page);
    await expectWhole(page);
    const row = (name: string) => tree(page).getByRole('button', { name, exact: true });
    const first = await tree(page).locator('li[aria-current="page"] button').first().innerText();
    const zoomed = await zoomIn(page);

    await row(TITLE).click();
    await expect.poll(async () => (await readStats(page)).scale).toBe(1);
    await page.keyboard.press('Alt+ArrowLeft');
    await expect.poll(async () => (await readStats(page)).scale).toBeCloseTo(zoomed, 6);

    await row(TITLE).click();
    await expect.poll(async () => (await readStats(page)).scale).toBe(1);
    await row(first).click();
    await expectWhole(page);
  } finally {
    await fetch(`${E2E.apiUrl}/v1/pages/${String(made.id)}`, { method: 'DELETE' });
  }
});
