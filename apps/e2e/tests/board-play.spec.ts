// Playing the screens (docs/specs/variables-and-prefabs.md, step 5) with the real mouse and keyboard:
// use case 10, an order placed (Book slides the dates in, then the summary; the list scrolls under
// its fixed header; a sheet opens over the summary and closes; Back goes back; Escape closes Play and
// nothing was changed), and use case 11, a drone's remote of five screens tried button by button.
// The links are written through the API, then read again by a page loaded afresh. The tests work
// left of the board, where it is empty, and delete what they made.
import { BRICK_FILLS, SHAPE_FRAME } from '@applied/contracts/brick';
import { expect, test, type Page } from '@playwright/test';
import { boardFrame, distance, rgb, TOLERANCE } from '../support/board-view.js';
import { readStats } from '../support/stats.js';
import {
  brick,
  colourAt,
  create,
  emptyCorner,
  type Hooks,
  onScreen,
  type Place,
  remove,
} from '../support/test-bricks.js';
import { E2E } from '../servers.js';

const PHONE = { width: 390, height: 800 };
const HEADER_FILL = 5;
const LIST_FILL = 2;
const END_FILL = 6;
const SHEET_FILL = 3;
// Each test plays several screens, each awaited by its pixels
const PLAYED_MS = 120_000;

interface Link {
  action: string;
  target?: number | undefined;
  transition?: string;
  duration?: number;
}

// An object's link on a press, written as the inspector writes it
async function link(id: number | undefined, press: Link): Promise<void> {
  const answer = await fetch(`${E2E.apiUrl}/v1/bricks/${String(id)}/links`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ press }),
  });
  expect(answer.status, await answer.clone().text()).toBe(200);
}

async function version(): Promise<unknown> {
  const answer = await fetch(`${E2E.apiUrl}/v1/board`);
  return ((await answer.json()) as { version: unknown }).version;
}

// A frame for a phone's screen, white, that clips
const phone = (x: number, y: number, text: string, layoutMore = ''): ReturnType<typeof brick> => ({
  ...brick(x, y, PHONE.width, PHONE.height, text, SHAPE_FRAME),
  fill: 0,
  clip: true,
  layoutMore,
  parent: null,
});

// A button in a screen, at a place from its corner
const button = (
  frame: Place,
  x: number,
  y: number,
  text: string,
  parent: string,
): ReturnType<typeof brick> => ({
  ...brick(frame.x + x, frame.y + y, 200, 56, text),
  parent,
});

// The page opened afresh, the frame selected, and Play started on it by its shortcut
async function play(page: Page, frame: number | undefined): Promise<void> {
  await page.goto('/?stats');
  await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);
  await expect
    .poll(() =>
      page.evaluate(
        (key) => (window as unknown as Hooks).__board?.fieldsOf(key) !== undefined,
        `#${String(frame)}`,
      ),
    )
    .toBe(true);
  await page.evaluate(
    (key) => {
      (
        window as unknown as { __selection: { selectOnly: (keys: string[]) => void } }
      ).__selection.selectOnly([key]);
    },
    `#${String(frame)}`,
  );
  await page.keyboard.press('Control+Alt+P');
  await expect(page.locator('canvas.play-layer')).toBeVisible();
}

// The screen point of a board point, as Play shows the board now
async function at(page: Page, x: number, y: number): Promise<Place> {
  return onScreen({ view: await readStats(page), size: await boardFrame(page) }, x, y);
}

// Whether the view is held on this frame, its middle in the middle of the window
async function showing(
  page: Page,
  frame: Place & { width: number; height: number },
): Promise<boolean> {
  const view = await readStats(page);
  return (
    Math.abs(view.centerX - (frame.x + frame.width / 2)) < 2 &&
    Math.abs(view.centerY - (frame.y + frame.height / 2)) < 2
  );
}

async function press(page: Page, x: number, y: number): Promise<void> {
  const point = await at(page, x, y);
  await page.mouse.click(point.x, point.y);
}

async function filledWith(page: Page, x: number, y: number, fill: number): Promise<boolean> {
  const colour = await colourAt(page, await at(page, x, y));
  return distance(colour, rgb(BRICK_FILLS[fill] ?? 0)) <= TOLERANCE;
}

test('use case 10: an order placed, scrolled, a sheet opened, back, and nothing changed', async ({
  page,
}) => {
  test.setTimeout(PLAYED_MS);
  const corner = await emptyCorner();
  const home = { x: corner.x, y: corner.y, ...PHONE };
  const dates = { x: corner.x + 600, y: corner.y, ...PHONE };
  const summary = { x: corner.x + 1200, y: corner.y, ...PHONE };
  const sheet = { x: corner.x + 1800, y: corner.y, width: PHONE.width, height: 300 };
  const ids = await create(page, [
    phone(home.x, home.y, 'Play home', 'scroll:y'),
    { ...brick(home.x, home.y + 80, 390, 2000, 'Play list'), fill: LIST_FILL, parent: 'test-0' },
    { ...brick(home.x, home.y + 2080, 390, 200, 'Play end'), fill: END_FILL, parent: 'test-0' },
    {
      ...brick(home.x, home.y, 390, 80, 'Play header'),
      fill: HEADER_FILL,
      layoutMore: 'stay:fixed',
      parent: 'test-0',
    },
    { ...button(home, 95, 700, 'Play book', 'test-0'), layoutMore: 'stay:fixed' },
    phone(dates.x, dates.y, 'Play dates'),
    button(dates, 95, 400, 'Play next', 'test-5'),
    phone(summary.x, summary.y, 'Play summary'),
    button(summary, 95, 300, 'Play open sheet', 'test-7'),
    {
      ...brick(sheet.x, sheet.y, sheet.width, sheet.height, 'Play sheet', SHAPE_FRAME),
      fill: SHEET_FILL,
      parent: null,
    },
    button(sheet, 95, 100, 'Play close', 'test-9'),
  ]);
  const id = (text: string): number | undefined => ids.get(text);

  try {
    await link(id('Play book'), { action: 'screen', target: id('Play dates'), transition: 'left' });
    await link(id('Play next'), {
      action: 'screen',
      target: id('Play summary'),
      transition: 'fade',
    });
    await link(id('Play open sheet'), {
      action: 'overlay',
      target: id('Play sheet'),
      transition: 'down',
    });
    await link(id('Play close'), { action: 'close' });
    const before = await version();

    // Read again by a page loaded afresh, played from the first screen
    await play(page, id('Play home'));
    await expect.poll(() => showing(page, home)).toBe(true);
    expect(await filledWith(page, home.x + 20, home.y + 40, HEADER_FILL)).toBe(true);
    expect(await filledWith(page, home.x + 20, home.y + 600, LIST_FILL)).toBe(true);

    // The list scrolls to its end under the header, which stays
    const middle = await at(page, home.x + 195, home.y + 400);
    await page.mouse.move(middle.x, middle.y);
    await page.mouse.wheel(0, 3_000);
    await expect.poll(() => filledWith(page, home.x + 20, home.y + 690, END_FILL)).toBe(true);
    expect(await filledWith(page, home.x + 20, home.y + 40, HEADER_FILL)).toBe(true);

    // Book, then Next: the dates slide in, then the summary
    await press(page, home.x + 195, home.y + 728);
    await expect.poll(() => showing(page, dates)).toBe(true);
    await press(page, dates.x + 195, dates.y + 428);
    await expect.poll(() => showing(page, summary)).toBe(true);

    // A sheet opens over the summary, at its bottom, and closes
    await press(page, summary.x + 195, summary.y + 328);
    // Its frame drawn where Play places it, at the screen's bottom: not in the view's middle
    await expect.poll(() => filledWith(page, sheet.x + 20, sheet.y + 250, SHEET_FILL)).toBe(true);
    await press(page, sheet.x + 195, sheet.y + 128);
    await expect.poll(() => showing(page, summary)).toBe(true);

    // Back, twice: the dates, then the first screen, still scrolled to its end
    await page.keyboard.press('Backspace');
    await expect.poll(() => showing(page, dates)).toBe(true);
    await page.keyboard.press('Backspace');
    await expect.poll(() => showing(page, home)).toBe(true);
    await expect.poll(() => filledWith(page, home.x + 20, home.y + 690, END_FILL)).toBe(true);

    // Escape closes Play: the board is as it was, and nothing was saved
    await page.keyboard.press('Escape');
    await expect(page.locator('canvas.play-layer')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Play/ })).toBeVisible();
    expect(await version()).toEqual(before);
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('use case 11: a drone remote of five screens, tried button by button', async ({ page }) => {
  test.setTimeout(PLAYED_MS);
  const corner = await emptyCorner();
  const names = ['Fly', 'Camera', 'Battery', 'Settings'];
  const home = { x: corner.x, y: corner.y, ...PHONE };
  const screens = names.map((_, i) => ({ x: corner.x + 600 * (i + 1), y: corner.y, ...PHONE }));
  const ids = await create(page, [
    phone(home.x, home.y, 'Remote'),
    ...names.map((name, i) => button(home, 95, 100 + i * 100, `Remote ${name}`, 'test-0')),
    ...screens.flatMap((screen, i) => [
      phone(screen.x, screen.y, `Remote ${String(names[i])} screen`),
      button(screen, 95, 700, `Remote ${String(names[i])} back`, `test-${String(5 + i * 2)}`),
    ]),
  ]);
  const id = (text: string): number | undefined => ids.get(text);

  try {
    for (const name of names) {
      await link(id(`Remote ${name}`), {
        action: 'screen',
        target: id(`Remote ${name} screen`),
        transition: 'right',
        duration: 100,
      });
      await link(id(`Remote ${name} back`), { action: 'back' });
    }

    await play(page, id('Remote'));
    await expect.poll(() => showing(page, home)).toBe(true);

    for (const [i, screen] of screens.entries()) {
      await press(page, home.x + 195, home.y + 128 + i * 100);
      await expect.poll(() => showing(page, screen)).toBe(true);
      await press(page, screen.x + 195, screen.y + 728);
      await expect.poll(() => showing(page, home)).toBe(true);
    }

    // A press on no link leaves the screen as it is
    await press(page, home.x + 30, home.y + 760);
    await page.waitForTimeout(300);
    expect(await showing(page, home)).toBe(true);

    // The bar's Close ends Play
    await page.mouse.move(512, 10);
    await page.getByRole('button', { name: /^Close/ }).click();
    await expect(page.locator('canvas.play-layer')).toHaveCount(0);
  } finally {
    await remove(page, [...ids.values()]);
  }
});
