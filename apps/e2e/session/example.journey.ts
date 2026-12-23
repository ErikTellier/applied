// The journey (docs/specs/session-recorder.md, item 6): the same minute of work on the example, recorded, that
// the improvement loop plays again after each change. Every page is opened, whatever pages the example has:
// they are read from the board. Then, on two pages of the journey's own, a pan and a zoom, a thousand objects
// selected, moved, undone and redone, a text, a formula and a slider, and a surface turned.
//
// The hand is a machine's: a pointer moves on a clock, an image of the screen at a time, and each step begins
// a fixed time after the one before, so that two plays ask the same of the app at the same pace. Nothing here
// measures: the recorder does. A step that fails stops the play, as a journey half done is no measure.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { quietPage } from '../bench/window.js';
import { JOURNEY_STANDS } from '../servers.js';
import { pageRows, tree } from '../support/tree.js';

const test = base.extend({
  page: async ({ browser, context }, use) => {
    await use(await quietPage(browser, context));
  },
});

// The journey's own pages, made by scripts/journey-boards.mjs
const THOUSAND_PAGE = 'Journey: a thousand objects';
const EMPTY_PAGE = 'Journey: an empty page';

// The pointer's clock, the time a page is looked at, and the rest between two steps, ms
const TICK_MS = 16;
const LOOK_MS = 700;
const REST_MS = 500;
// Once the last step is done: its save sent, its bake begun (a second after it) and recorded
const SETTLE_MS = 2_500;

const WARMING_TIMEOUT_MS = 120_000;

// Which run this is, given by scripts/session.mjs, and where it reads what was recorded
const RUN = process.env['SESSION_RUN'] ?? 'by-hand';
const RESULTS = fileURLToPath(new URL('../test-results/session-recordings/', import.meta.url));

interface Recorder {
  __recorder?: { id: string; stop: () => Promise<{ id: string; folder: string }> };
}

interface Point {
  x: number;
  y: number;
}

// The first play would pay alone for the browser's start, its shaders and its code not yet compiled (an opening of
// 2 s against 0.5 s, twice the late frames), and three plays that far apart hide a real change. So each board is
// opened once before, and every page of the first, without a recording
test.beforeAll(async ({ browser }) => {
  test.setTimeout(WARMING_TIMEOUT_MS);
  const context = await browser.newContext();
  const page = await quietPage(browser, context);

  for (const [i, { baseUrl, apiUrl }] of JOURNEY_STANDS.entries()) {
    await page.goto(baseUrl);
    await expect(page.locator('canvas').first()).toBeVisible();
    await expect(pageRows(page).first()).toBeVisible();
    await page.waitForTimeout(LOOK_MS);

    for (const title of i === 0 ? await titlesOf(apiUrl) : []) {
      await open(page, title);
    }
  }

  await context.close();
});

for (const [i, stand] of JOURNEY_STANDS.entries()) {
  const play = i + 1;

  test(`play ${String(play)}`, async ({ page }) => {
    const pages = await titlesOf(stand.apiUrl);

    await page.goto(`${stand.baseUrl}/?record&journey=example&play=${String(play)}&run=${RUN}`);
    await page.waitForFunction(() => (window as unknown as Recorder).__recorder !== undefined);
    await expect(page.locator('canvas').first()).toBeVisible();
    await expect(pageRows(page)).toHaveCount(pages.length);
    await page.waitForTimeout(LOOK_MS);

    for (const title of pages.filter((one) => one !== THOUSAND_PAGE && one !== EMPTY_PAGE)) {
      await open(page, title);
    }

    await aThousand(page);
    await writing(page);
    await page.waitForTimeout(SETTLE_MS);

    const kept = await page.evaluate(() => (window as unknown as Recorder).__recorder?.stop());
    expect(kept?.folder, 'the recording').toBeTruthy();
    mkdirSync(RESULTS, { recursive: true });
    writeFileSync(`${RESULTS}${RUN}-${String(play)}.json`, JSON.stringify(kept));
  });
}

async function titlesOf(apiUrl: string): Promise<string[]> {
  const answer = await fetch(`${apiUrl}/v1/board`);
  const { notebook } = (await answer.json()) as { notebook: { pages: { title: string }[] } };
  return notebook.pages.map(({ title }) => title);
}

async function open(page: Page, title: string): Promise<void> {
  const row = tree(page).getByRole('button', { name: title, exact: true });
  await row.click();
  await expect(tree(page).locator('li[aria-current="page"]')).toContainText(title);
  await page.waitForTimeout(LOOK_MS);
}

// A thousand objects: seen from afar and near, all selected, moved, undone, redone; then one alone
async function aThousand(page: Page): Promise<void> {
  await open(page, THOUSAND_PAGE);
  const middle = await middleOf(page);
  // The board has the keyboard, not the tree
  await page.locator('canvas').first().focus();
  await page.keyboard.press('Shift+Digit1');
  await page.waitForTimeout(REST_MS);

  await page.mouse.move(middle.x, middle.y);
  await page.keyboard.down('Control');
  await turn(page, -60, 24);
  await turn(page, 60, 24);
  await page.keyboard.up('Control');
  await page.waitForTimeout(REST_MS);

  await drag(page, middle, { x: middle.x + 260, y: middle.y + 140 }, 1_500, 'middle');
  await drag(page, middle, { x: middle.x - 260, y: middle.y - 140 }, 1_500, 'middle');
  await page.waitForTimeout(REST_MS);

  await page.keyboard.press('Control+a');
  await page.waitForTimeout(REST_MS);
  // At the middle of the board, fitted on its 40 by 25 objects, one of them lies
  await drag(page, middle, { x: middle.x + 120, y: middle.y + 60 }, 1_500);
  await page.waitForTimeout(REST_MS * 2);

  for (const keys of ['Control+z', 'Control+y', 'Control+z']) {
    await page.keyboard.press(keys);
    await page.waitForTimeout(REST_MS);
  }

  await page.keyboard.press('Escape');
  await drag(page, middle, { x: middle.x + 90, y: middle.y - 70 }, 1_000);
  await page.waitForTimeout(REST_MS * 2);
}

// An empty page written on: a text, a number, a formula that follows it by its slider, a surface turned
async function writing(page: Page): Promise<void> {
  await open(page, EMPTY_PAGE);
  await page.locator('canvas').first().focus();
  await page.keyboard.press('Control+Digit0');
  const { x, y } = await middleOf(page);
  const field = page.locator('textarea.brick-text-field');
  const formula = page.getByRole('combobox', { name: 'Value or formula' });
  const number = { x: x - 220, y: y - 180 };
  const product = { x: x - 60, y: y - 180 };
  const text = { x: x - 140, y: y - 80 };

  await box(page, text, 240, 60);
  await page.mouse.dblclick(text.x, text.y);
  await expect(field).toBeFocused();
  await page.keyboard.type('The wind turns the blades all night', { delay: 60 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(REST_MS);

  await box(page, number, 80, 50);
  await page.mouse.dblclick(number.x, number.y);
  await expect(field).toBeFocused();
  await page.keyboard.type('12', { delay: 60 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(REST_MS);

  await box(page, product, 80, 50);
  await page.keyboard.press('=');
  await expect(formula).toBeFocused();
  await page.mouse.click(number.x, number.y);
  await page.keyboard.type('*3 + 4', { delay: 60 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(REST_MS);

  await page.mouse.click(number.x, number.y);
  const slider = page.getByRole('group', { name: 'Slider' }).getByRole('slider');
  await expect(slider).toBeVisible();
  const [from, to] = await ends(slider);
  await drag(page, from, to, 1_500);
  await page.waitForTimeout(REST_MS);
  await page.mouse.click(x + 300, y - 240);
  await page.waitForTimeout(REST_MS);

  const surface = { x: x - 60, y: y + 130 };
  await box(page, surface, 340, 260);
  await page.keyboard.press('=');
  await expect(formula).toBeFocused();
  await page.keyboard.type(' plot3d(sin(x) cos(y), x = -3..3, y = -3..3)', { delay: 30 });
  await expect(page.getByRole('img', { name: 'Its surface' })).toBeVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  // Until its save is answered, a double click opens the formula again and not the surface
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.waitForTimeout(REST_MS * 2);
  await page.mouse.dblclick(surface.x, surface.y + 20);
  await expect(page.getByRole('application', { name: /^Surface:/u })).toBeFocused();
  await drag(page, surface, { x: surface.x + 120, y: surface.y - 30 }, 1_500);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(REST_MS);
}

async function middleOf(page: Page): Promise<Point> {
  const frame = await page.getByTestId('board-host').boundingBox();
  expect(frame).not.toBeNull();
  return {
    x: Math.round((frame?.x ?? 0) + (frame?.width ?? 0) / 2),
    y: Math.round((frame?.y ?? 0) + (frame?.height ?? 0) / 2),
  };
}

// The two ends of what a slider's pointer is dragged along, a little inside
async function ends(slider: Locator): Promise<[Point, Point]> {
  const track = await slider.boundingBox();
  const at = (share: number): Point => ({
    x: (track?.x ?? 0) + (track?.width ?? 0) * share,
    y: (track?.y ?? 0) + (track?.height ?? 0) / 2,
  });
  return [at(0.5), at(0.9)];
}

// A rectangle drawn around a point, left selected
async function box(page: Page, middle: Point, width: number, height: number): Promise<void> {
  const corner = { x: middle.x - width / 2, y: middle.y - height / 2 };
  await page.keyboard.press('r');
  await drag(page, corner, { x: corner.x + width, y: corner.y + height }, 200);
}

// Something done every tick of the clock, and never a tick made up for: a late one is not followed by two
async function everyTick(ticks: number, act: (tick: number) => Promise<void>): Promise<void> {
  let next = performance.now();

  for (let tick = 1; tick <= ticks; tick++) {
    await act(tick);
    next = Math.max(next + TICK_MS, performance.now());
    await new Promise((resolve) => {
      setTimeout(resolve, Math.max(0, next - performance.now()));
    });
  }
}

async function drag(
  page: Page,
  from: Point,
  to: Point,
  lasts: number,
  button: 'left' | 'middle' = 'left',
): Promise<void> {
  const ticks = Math.round(lasts / TICK_MS);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down({ button });
  await everyTick(ticks, async (tick) => {
    const share = tick / ticks;
    await page.mouse.move(from.x + (to.x - from.x) * share, from.y + (to.y - from.y) * share);
  });
  await page.mouse.up({ button });
}

// The wheel turned a little every tick
const turn = (page: Page, pixels: number, ticks: number): Promise<void> =>
  everyTick(ticks, () => page.mouse.wheel(0, pixels));
