// A screen of another page whose scroll starts part of the way down (docs/specs/variables-and-prefabs.md,
// item 37): reached while the board still loads, Play shows it before its chunk is there, and its
// scroll still starts where it was set, then stays where the person left it when Play comes back.
import { BRICK_FILLS, insideOrigin, SHAPE_FRAME } from '@applied/contracts/brick';
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import { expect, test, type Page } from '../support/test.js';
import { boardFrame, distance, rgb, TOLERANCE } from '../support/board-view.js';
import { readStats } from '../support/stats.js';
import {
  brick,
  colourAt,
  create,
  emptyCorner,
  type Hooks,
  onScreen,
  remove,
} from '../support/test-bricks.js';
import { E2E } from '../servers.js';

const PHONE = { width: 390, height: 800 };
const TOP_FILL = 2;
const MIDDLE_FILL = 5;
const END_FILL = 6;

async function filledWith(page: Page, x: number, y: number, fill: number): Promise<boolean> {
  const view = { view: await readStats(page), size: await boardFrame(page) };
  const colour = await colourAt(page, onScreen(view, x, y));
  return distance(colour, rgb(BRICK_FILLS[fill] ?? 0)) <= TOLERANCE;
}

test('a screen of a page not loaded yet starts where its scroll was set', async ({ page }) => {
  test.setTimeout(60_000);
  const made = await fetch(`${E2E.apiUrl}/v1/pages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ section: 1, title: 'Scroll elsewhere' }),
  });
  const other = (await made.json()) as { id: number; region: number };
  const origin = insideOrigin(other.region);
  const home = await emptyCorner();
  const far = { x: origin.x + 400, y: origin.y + 300 };
  const screen = (x: number, y: number, text: string, layoutMore = '') => ({
    ...brick(x, y, PHONE.width, PHONE.height, text, SHAPE_FRAME),
    fill: 0,
    clip: true,
    layoutMore,
    parent: null,
  });
  // Three bands, 800 high each: 800 down, the second fills the screen
  const band = (n: number, fill: number) => ({
    ...brick(far.x, far.y + n * 800, 390, 800, `Scroll band ${String(n)}`),
    fill,
    parent: 'test-2',
  });
  const ids = await create(page, [
    screen(home.x, home.y, 'Scroll home'),
    { ...brick(home.x + 95, home.y + 400, 200, 56, 'Scroll go'), parent: 'test-0' },
    screen(far.x, far.y, 'Scroll far', 'scroll:y sy:800'),
    band(0, TOP_FILL),
    band(1, MIDDLE_FILL),
    band(2, END_FILL),
  ]);
  // Waits for the view held on a screen
  const held = async (x: number): Promise<void> => {
    await expect
      .poll(async () => Math.abs((await readStats(page)).centerX - (x + PHONE.width / 2)))
      .toBeLessThan(2);
  };
  const go = async (): Promise<void> => {
    await held(home.x);
    const view = { view: await readStats(page), size: await boardFrame(page) };
    const point = onScreen(view, home.x + 195, home.y + 428);
    await page.mouse.click(point.x, point.y);
  };
  const showing = (fill: number) => (): Promise<boolean> =>
    filledWith(page, far.x + 20, far.y + 400, fill);

  let release = (): void => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });

  try {
    const linked = await fetch(`${E2E.apiUrl}/v1/bricks/${String(ids.get('Scroll go'))}/links`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ press: { action: 'screen', target: ids.get('Scroll far') } }),
    });
    expect(linked.status).toBe(200);
    // Baked: the far screen comes with its chunk, rather than at once as a brick just changed does
    await expect
      .poll(
        async () =>
          ((await (await fetch(`${E2E.apiUrl}/v1/board`)).json()) as { live: unknown[] }).live
            .length,
        { timeout: 20_000 },
      )
      .toBe(0);

    // Its chunks held back, as the last of a large board are, until Play has shown the screen
    const column = Math.floor(far.x / CHUNK_SIZE);
    await page.route(new RegExp(`/chunks/${String(column)}/`), async (route) => {
      await released;
      await route.continue();
    });

    await page.goto('/?stats');
    const homeKey = `#${String(ids.get('Scroll home'))}`;
    await expect
      .poll(() =>
        page.evaluate(
          (key) => (window as unknown as Hooks).__board?.fieldsOf(key) !== undefined,
          homeKey,
        ),
      )
      .toBe(true);
    expect(
      await page.evaluate(
        (key) => (window as unknown as Hooks).__board?.fieldsOf(key) === undefined,
        `#${String(ids.get('Scroll far'))}`,
      ),
      'the far screen is not loaded',
    ).toBe(true);
    await page.evaluate((key) => {
      (
        window as unknown as { __selection: { selectOnly: (keys: string[]) => void } }
      ).__selection.selectOnly([key]);
    }, homeKey);
    await page.keyboard.press('Control+Alt+P');
    await expect(page.locator('canvas.play-layer')).toBeVisible();
    await go();
    await held(far.x);
    release();
    await expect.poll(showing(MIDDLE_FILL)).toBe(true);

    // Scrolled to its end, left, and shown again: where the person left it
    await page.mouse.wheel(0, 2_000);
    await expect.poll(showing(END_FILL)).toBe(true);
    await page.keyboard.press('Backspace');
    await go();
    await held(far.x);
    await expect.poll(showing(END_FILL)).toBe(true);
    await page.keyboard.press('Escape');
  } finally {
    release();
    await remove(page, [...ids.values()]);
    await fetch(`${E2E.apiUrl}/v1/pages/${String(other.id)}`, { method: 'DELETE' });
  }
});
