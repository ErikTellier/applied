// The gallery in the app (docs/specs/gallery.md): each of its pages opened without an error, its
// presentation and both its control apps played with clicks alone from the first screen to the last,
// and its sliders moved: the wind's, which its results, its arrow and its test follow, and that of the
// test flights, which the whole dashboard follows, plots and sentence included. The worker's board
// is the gallery for these tests, and given back as it was after them.
import { expect, test, type Page } from '../support/test.js';
import { boardFrame, query } from '../support/board-view.js';
import { readStats } from '../support/stats.js';
import { type Hooks, onScreen } from '../support/test-bricks.js';
import { E2E, E2E_SQUARES, seedBoard, seedGallery } from '../servers.js';

// Every page is opened in turn, or every screen played
const LONG_MS = 180_000;
// The longest transition of the presentation, its clicks taken again after it
const TRANSITION_MS = 1_100;
const SLIDES = 7;

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Link {
  brick: number;
  page: number;
  action: string;
  target?: number;
}

interface Played {
  page: Page;
  // The links of its page, each with the box to press
  links: (Link & { box: Box })[];
  start: number;
}

const get = async <T>(path: string): Promise<T> =>
  (await (await fetch(`${E2E.apiUrl}${path}`)).json()) as T;

interface Listed {
  id: number;
  title: string;
  kind: string;
  bounds: { minX: number; minY: number } | null;
}

const pagesOf = async (): Promise<Listed[]> =>
  (await get<{ notebook: { pages: Listed[] } }>('/v1/board')).notebook.pages;

const boxOf = async (page: Page, brick: number): Promise<Box> => {
  const box = await page.evaluate(
    (key) => (window as unknown as Hooks).__board?.fieldsOf(key) as Box | undefined,
    `#${String(brick)}`,
  );
  if (box === undefined) throw new Error(`no brick ${String(brick)}`);
  return { x: box.x, y: box.y, width: box.width, height: box.height };
};

test.beforeAll(() => {
  seedGallery();
});

test.afterAll(() => {
  seedBoard(E2E_SQUARES);
});

async function play(page: Page, title: string): Promise<Played> {
  const id = (await pagesOf()).find((one) => one.title === title)?.id ?? 0;
  const read = await get<{ starts: Record<string, number>; links: Link[] }>('/v1/play');
  await page.goto(`/?page=${String(id)}&stats`);
  await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);
  await page.locator('canvas').first().waitFor();
  await page.keyboard.press('Control+Alt+P');
  await expect(page.locator('canvas.play-layer')).toBeVisible();

  const links: Played['links'] = [];
  for (const link of read.links.filter((one) => one.page === id)) {
    links.push({ ...link, box: await boxOf(page, link.brick) });
  }

  const start = read.starts[String(id)] ?? 0;
  await shows(page, start);
  return { page, links, start };
}

// Waits for the view held on a screen, and for its transition's end
async function shows(page: Page, screen: number): Promise<void> {
  const box = await boxOf(page, screen);
  await expect
    .poll(
      async () => {
        const view = await readStats(page);
        return Math.hypot(
          view.centerX - (box.x + box.width / 2),
          view.centerY - (box.y + box.height / 2),
        );
      },
      { message: `the screen ${String(screen)}` },
    )
    .toBeLessThan(2);
  await page.waitForTimeout(TRANSITION_MS);
}

async function press({ page }: Played, box: Box): Promise<void> {
  const view = { view: await readStats(page), size: await boardFrame(page) };
  const at = onScreen(view, box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.click(at.x, at.y);
}

const within = (box: Box, screen: Box): boolean =>
  box.x >= screen.x &&
  box.y >= screen.y &&
  box.x + box.width <= screen.x + screen.width &&
  box.y + box.height <= screen.y + screen.height;

test('opens every page without an error', async ({ page }) => {
  test.setTimeout(LONG_MS);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  for (const { id, title, kind } of await pagesOf()) {
    await page.goto(`/?page=${String(id)}`);
    if (kind === 'variables') {
      await expect(page.getByRole('heading', { name: title, exact: true }).first()).toBeVisible();
    } else {
      await page.locator('canvas').first().waitFor();
    }
    await page.waitForTimeout(400);
    expect(errors, title).toEqual([]);
  }
});

test('plays the presentation to its end with clicks alone', async ({ page }) => {
  test.setTimeout(LONG_MS);
  const played = await play(page, 'The presentation');
  let slide = played.start;

  for (let next = 1; next < SLIDES; next++) {
    const link = played.links.find((one) => one.brick === slide);
    expect(link?.action, `slide ${String(next)}`).toBe('screen');
    await press(played, await boxOf(page, slide));
    slide = link?.target ?? 0;
    await shows(page, slide);
  }

  // The last slide opens a page of the file
  const last = await boxOf(page, slide);
  const card = played.links.find((one) => one.action === 'page' && within(one.box, last));
  await press(played, card?.box ?? last);
  await expect(page).toHaveURL(new RegExp(`page=${String(card?.target)}(&|$)`));
});

for (const title of ['The control app', 'The control app, at night']) {
  test(`plays "${title}" from the park to the report and around`, async ({ page }) => {
    test.setTimeout(LONG_MS);
    const played = await play(page, title);
    const seen = [played.start];

    // On each screen, the first link to one not seen yet
    for (;;) {
      const screen = await boxOf(page, seen.at(-1) ?? 0);
      const next = played.links.find(
        (one) =>
          one.action === 'screen' && within(one.box, screen) && !seen.includes(one.target ?? 0),
      );
      if (next === undefined) break;
      await press(played, next.box);
      await shows(page, next.target ?? 0);
      seen.push(next.target ?? 0);
    }

    expect(seen.length, 'the park, a turbine, the checks, the flight, the report').toBe(5);
    const report = await boxOf(page, seen.at(-1) ?? 0);
    const around = played.links.find(
      (one) => one.target === played.start && within(one.box, report),
    );
    await press(played, around?.box ?? report);
    await shows(page, played.start);
  });
}

test('follows the wind to its results, its arrow and its test', async ({ page }) => {
  interface Line {
    id: number;
    name: string;
    result?: { text: string };
  }
  interface Lines {
    variables: Line[];
    arrows: { result: { text: string } }[];
  }
  const { id = 0, bounds } =
    (await pagesOf()).find((one) => one.title === 'How long does it fly?') ?? {};
  const read = async (): Promise<Lines> => await get<Lines>('/v1/variables');
  const gives = (lines: Lines, name: string): string | undefined =>
    lines.variables.find((line) => line.name === name)?.result?.text;
  const before = await read();
  expect(gives(before, 'A whole turbine')).toBe('True');

  await page.goto(`/?page=${String(id)}&stats`);
  await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);
  await page.locator('canvas').first().waitFor();
  await page.keyboard.press('Shift+Digit1');
  await page.waitForTimeout(TRANSITION_MS);

  // The box Wind, from the page's corner (gallery/flight-time.json: its title is 150 over its origin)
  const view = { view: await readStats(page), size: await boardFrame(page) };
  const at = onScreen(view, (bounds?.minX ?? 0) + 130, (bounds?.minY ?? 0) + 150 + 92);
  await page.mouse.click(at.x, at.y);
  const slider = page.getByRole('group', { name: 'Slider' }).getByRole('slider');
  await slider.focus();
  await slider.press('End');

  await expect.poll(async () => gives(await read(), 'A whole turbine')).toBe('False');
  const after = await read();
  expect(gives(after, 'Flight time')).not.toBe(gives(before, 'Flight time'));
  const carried = (lines: Lines): string[] => lines.arrows.map((arrow) => arrow.result.text);
  expect(carried(after)).not.toEqual(carried(before));
});

test('follows the calmer flights in every figure and plot of the dashboard', async ({ page }) => {
  interface Line {
    id: number;
    name: string;
    home: number;
    result?: { text: string };
  }
  const { id = 0 } = (await pagesOf()).find((one) => one.title === 'Test flights') ?? {};
  const read = async (): Promise<Map<string, string>> =>
    new Map(
      (await get<{ variables: Line[] }>('/v1/variables')).variables
        .filter((line) => line.home === id)
        // A plot's result holds what it draws
        .map((line) => [line.name, JSON.stringify(line.result)]),
    );
  const before = await read();
  expect(before.get('Is it the propeller?')).toContain('The means differ');

  const [slid] = await query<{ brick: number }>(
    `SELECT f.brick FROM brick_formula f JOIN variable v ON v.id = f.line
     WHERE v.name = 'Which flights/Wind up to'`,
    [],
  );
  await page.goto(`/?page=${String(id)}&stats`);
  await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);
  await page.locator('canvas').first().waitFor();
  await page.waitForTimeout(TRANSITION_MS);

  const box = await boxOf(page, slid?.brick ?? 0);
  const view = { view: await readStats(page), size: await boardFrame(page) };
  const at = onScreen(view, box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.click(at.x, at.y);
  const slider = page.getByRole('group', { name: 'Slider' }).getByRole('slider');
  await slider.focus();
  await slider.press('End');

  await expect
    .poll(async () => (await read()).get('Is it the propeller?'))
    .toContain('No difference shown');
  const after = await read();
  for (const name of [
    'Flights kept',
    'Narrow, on average',
    'Wide, on average',
    'Minutes in the air',
    'The wind shortens them',
    'How often',
  ]) {
    expect(after.get(name), name).not.toBe(before.get(name));
  }
});
