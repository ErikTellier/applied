// The plots' code, out of a whiteboard's first script (docs/specs/plots-and-algebra.md, "As built", the plots' code):
// - a page without a plot fetches none of it, a formula typed there neither; the first plot typed is previewed, then
//   drawn, and the page opened again fetches it by itself;
// - one that fails to load leaves the board as it is, and the plot is drawn once it comes.
// Each test deletes the page it made, and its lines with it.
import type { Page } from '@playwright/test';
import { expect, test } from '../support/test.js';
import { E2E } from '../servers.js';
import { pixelsOf, savedChanges } from '../support/board-view.js';

// The files of the plots' code, as the build names them
const CODE = /\/assets\/plot(?:s|-view|-drawing|-entry|-preview)-/u;

let made: number | undefined;

test.beforeEach(async () => {
  const answer = await fetch(`${E2E.apiUrl}/v1/pages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ section: 1, title: 'Plots' }),
  });
  made = ((await answer.json()) as { id: number }).id;
});

test.afterEach(async () => {
  await fetch(`${E2E.apiUrl}/v1/pages/${String(made)}`, { method: 'DELETE' });
});

async function open(page: Page): Promise<void> {
  await page.goto(`/?page=${String(made)}&stats`);
  await expect(page.locator('canvas').first()).toBeVisible();
  await page.waitForFunction(() => '__board' in window);
}

// "=" pressed on a rectangle just drawn at the left of the board
async function start(page: Page): Promise<void> {
  const board = await page.locator('canvas').first().boundingBox();
  const [x, y] = [(board?.x ?? 0) + 160, (board?.y ?? 0) + 160];
  await page.keyboard.press('r');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 80, y + 50, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.press('=');
  await expect(page.getByRole('combobox', { name: 'Value or formula' })).toBeFocused();
}

// How many blue points the board has: a curve's
async function blue(page: Page): Promise<number> {
  const board = await page.locator('canvas').first().boundingBox();
  const [width, height] = [600, 400];
  const read = await pixelsOf(page, { x: board?.x ?? 0, y: (board?.y ?? 0) + 60, width, height });
  let found = 0;

  for (let i = 0; i < width * height; i++) {
    const [red = 0, , most = 0] = read(i % width, Math.floor(i / width));
    found += most - red > 100 ? 1 : 0;
  }

  return found;
}

const preview = (page: Page) => page.getByRole('img', { name: 'Its curve' });

test('a page fetches what draws a plot with its first one, and not before', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (request) => {
    if (CODE.test(request.url())) {
      asked.push(request.url());
    }
  });
  await open(page);
  await start(page);
  await page.keyboard.type('sqrt(8)');
  await expect(page.locator('.block-result')).toHaveText(/2√2/u);
  expect(asked).toEqual([]);

  await page.keyboard.press('Control+a');
  await page.keyboard.type('= plot(sin(x))');
  await expect(preview(page)).toBeVisible();
  expect(asked).not.toEqual([]);
  // Two lists zipped, drawn as points: pairs are a plot's too
  await page.keyboard.press('Control+a');
  await page.keyboard.type('= points(zip([1; 2; 3]; [1; 4; 9]))');
  await expect(preview(page)).toBeVisible();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('= sqrt(-4)');
  await expect(page.locator('.block-result')).toHaveText('2i');
  await expect(preview(page)).toBeHidden();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('= plot(sin(x))');
  await expect(preview(page)).toBeVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await savedChanges(page);

  await open(page);
  await expect(page.locator('.plot-number').first()).toBeVisible();
  await expect.poll(() => blue(page)).toBeGreaterThan(200);
});

test('what draws a plot is asked for again when it fails', async ({ page }) => {
  await open(page);
  await start(page);
  await page.keyboard.type('plot(sin(x))');
  await expect(preview(page)).toBeVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await savedChanges(page);

  let failing = true;
  let failed = 0;
  await page.route(CODE, (route) => {
    failed += failing ? 1 : 0;
    return failing ? route.abort() : route.continue();
  });
  await open(page);
  await expect.poll(() => failed).toBeGreaterThan(0);
  await expect(page.locator('.plot-number')).toHaveCount(0);
  failing = false;
  await expect(page.locator('.plot-number').first()).toBeVisible();
  await expect.poll(() => blue(page)).toBeGreaterThan(200);
});
