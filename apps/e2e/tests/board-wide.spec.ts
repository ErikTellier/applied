// A board wider than 8 chunks seen whole (docs/specs/wide-preview.md): two groups of twelve boxes
// about 350 000 units apart, the second made once the first is in the preview, both shown at
// Shift+1 on the page that made them, then once the board is opened again. Seen so far out, the
// page draws the server's preview alone. The test seeds its board and puts the usual one back.
import { expect, test, type Page } from '../support/test.js';
import { E2E_SQUARES, seedBoard } from '../servers.js';
import { boardFrame, isBoard, query, savedChanges } from '../support/board-view.js';
import { readStats } from '../support/stats.js';
import { brick, colourAt, onScreen, type Hooks, type Place } from '../support/test-bricks.js';

// Boxes of 8 000 × 6 000 units, 4 × 3 a group: about 25 × 18 px each once all is seen
const SIZE = { width: 8_000, height: 6_000 };
const GROUPS = { left: -200_000, right: 150_000 } as const;

// Two bakes of the preview at most, 10 s apart (crates/applied-server, baker.rs), and some room
const BAKED = { timeout: 40_000 };

const boxesFrom = (x: number): Place[] =>
  Array.from({ length: 12 }, (_, i) => ({
    x: x + (i % 4) * 10_000,
    y: Math.floor(i / 4) * 8_000,
  }));

// A group of boxes created and saved through the page's editing API
async function make(page: Page, group: keyof typeof GROUPS): Promise<void> {
  await page.evaluate(
    (made) => {
      (window as unknown as Hooks).__board?.apply(
        made.map((fields, i) => ({
          op: 'create',
          ref: `${fields.text}-${String(i)}`,
          brick: fields,
        })),
      );
    },
    boxesFrom(GROUPS[group]).map(({ x, y }) => brick(x, y, SIZE.width, SIZE.height, group)),
  );
  await savedChanges(page);
}

// The preview's bake caught up with the changes saved
const previewCurrent = async (): Promise<boolean> => {
  const [row] = await query<{ current: number }>(
    `SELECT (SELECT count(*) FROM brick_change) = 0
        AND (SELECT count(*) FROM board_preview_dirty) = 0
        AND (SELECT rev FROM board_preview) = baked AS current FROM board`,
    [],
  );

  return row?.current === 1;
};

// How many of a group's boxes show, the whole board seen
async function shown(page: Page, group: keyof typeof GROUPS): Promise<number> {
  const screen = { view: await readStats(page), size: await boardFrame(page) };
  let count = 0;

  for (const { x, y } of boxesFrom(GROUPS[group])) {
    const centre = onScreen(screen, x + SIZE.width / 2, y + SIZE.height / 2);
    count += isBoard(await colourAt(page, centre)) ? 0 : 1;
  }

  return count;
}

// Shift+1 once the board is loaded and the panel at its right is open (the board's own width is
// then the one it keeps), the view settled on the preview alone
async function seeWhole(page: Page): Promise<void> {
  await expect(page.getByText('Select something to see its properties here.')).toBeVisible();
  await expect
    .poll(async () => {
      const stats = await readStats(page);
      return stats.chunks > 0 && stats.loadedChunks === stats.chunks;
    })
    .toBe(true);
  await page.locator('canvas').first().focus();
  await page.keyboard.press('Shift+Digit1');
  await expect.poll(async () => (await readStats(page)).scale).toBeLessThan(1 / 128);
  await expect.poll(async () => (await readStats(page)).mode).toBe('tiles');
  // The zoom's animation and the overlay's refresh (250 ms)
  await page.waitForTimeout(600);
}

test.afterAll(() => {
  seedBoard(E2E_SQUARES);
});

test('shows two groups 350 000 units apart at Shift+1, and once opened again', async ({ page }) => {
  test.setTimeout(150_000);
  seedBoard(E2E_SQUARES);
  await page.goto('/?stats');
  await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);

  await make(page, 'left');
  await expect.poll(previewCurrent, BAKED).toBe(true);
  await make(page, 'right');
  await expect.poll(previewCurrent, BAKED).toBe(true);

  await seeWhole(page);
  await expect.poll(() => shown(page, 'right'), { timeout: 15_000 }).toBe(12);
  expect(await shown(page, 'left')).toBe(12);

  await page.goto('/?stats');
  await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);
  await seeWhole(page);
  await expect.poll(() => shown(page, 'right'), { timeout: 15_000 }).toBe(12);
  expect(await shown(page, 'left')).toBe(12);
});
