// A page's settings as a person sets them (docs/specs/page-settings.md, its use cases and criterion
// 3), in the page's panel of the inspector, with the real mouse and keyboard, on a page of the
// test's own:
// - a dark background and no grid: the page drawn on that colour, and its card on the board; undone
//   with Ctrl+Z, done again, the same after a reload; the board's own page dark down to its preview
//   tiles, seen through;
// - a lines grid of 8 with the snap: a box drawn, then moved, lands on it, and Ctrl frees a move
//   (Alt copies it, docs/specs/variables-and-prefabs.md, item 5);
// - a setting just chosen kept when a poll's answer read before it arrives after;
// - the page's colours first in a colour's picker, under the page's name, and one picked stored on
//   the brick; its H1 picked in a text's style menu, setting its font, size and line height at once;
// - the page's colour picked in the bar of every tool, taken by what each then draws.
// Each test deletes the page it made with its bricks, and gives the board's page its settings back.
import { fontOf, INSIDE_ORIGIN, insideOrigin, textOfSize } from '@applied/contracts/brick';
import { expect, test, type Page } from '../support/test.js';
import { E2E, E2E_SQUARES, seedBoard } from '../servers.js';
import {
  boardFrame,
  distance,
  isBoard,
  pixelsOf,
  query,
  rgb,
  savedChanges,
  TOLERANCE,
  zoomTo,
} from '../support/board-view.js';
import { inspector, pickColour, section, typeInto } from '../support/inspector.js';
import { readStats } from '../support/stats.js';
import type { Hooks } from '../support/test-bricks.js';

test.setTimeout(60_000);

const DARK = 0x0f172a;
const TILED = 20_000;
const NONE = { background: 0, grid: 0, gridStep: 0, snap: false, colours: [], textStyles: [] };

// The API's answer to a request of the test's
async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${E2E.apiUrl}${path}`, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  expect(response.ok, `${method} ${path}`).toBe(true);
  return (await response.json()) as T;
}

interface Listed {
  version: number;
  notebook: { pages: { id: number; region: number; background: number }[] };
}

const TITLE = 'Réglages';

// A page of the test's own, opened, its inspector on it
async function openOwn(page: Page): Promise<{ id: number; region: number }> {
  const made = await api<{ id: number; region: number }>('POST', '/v1/pages', {
    section: 1,
    title: TITLE,
  });
  await open(page, made.id);
  return made;
}

async function open(page: Page, id: number): Promise<void> {
  await page.goto(`/?page=${String(id)}&stats`);
  await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);
  await section(page, 'Background');
}

async function reset(): Promise<void> {
  const { version, notebook } = await api<Listed>('GET', '/v1/board');

  for (const entry of notebook.pages) {
    if (entry.region === 0) {
      await api('PATCH', `/v1/pages/${String(entry.id)}`, NONE);
    } else {
      await api('DELETE', `/v1/pages/${String(entry.id)}`);
    }
  }

  const drawn = await query<{ id: number }>('SELECT id FROM brick WHERE x >= ?1 OR text = ?2', [
    INSIDE_ORIGIN,
    TITLE,
  ]);

  if (drawn.length > 0) {
    await api('POST', `/v1/board/${String(version)}/changes`, {
      changes: drawn.map(({ id }) => ({ op: 'delete', id })),
    });
  }

  // A page's colours and text styles are variables, kept once it is deleted (an undo gives them
  // back): the next test's names would meet them
  const { variables } = await api<{ variables: { id: number }[] }>('GET', '/v1/variables');

  if (variables.length > 0) {
    await api('POST', '/v1/variables', { delete: variables.map((variable) => variable.id) });
  }
}

test.beforeEach(reset);
test.afterEach(reset);

test.afterAll(() => {
  seedBoard(E2E_SQUARES);
});

// The background set by its picker's hex, as a person types it
async function setBackground(page: Page, hex: string): Promise<void> {
  const panel = await section(page, 'Background');
  await panel.getByRole('button', { name: /^Background: / }).click();
  const field = inspector(page).getByRole('textbox', { name: 'Hex' });
  await field.fill(hex);
  await field.press('Enter');
  await page.keyboard.press('Escape');
}

// The colours of a square of 30 px at a point of the canvas, as shares of its width and height
async function patch(page: Page, across: number, down: number): Promise<number[][]> {
  const frame = await boardFrame(page);
  const pixel = await pixelsOf(page, {
    x: Math.round(frame.x + frame.width * across),
    y: Math.round(frame.y + frame.height * down),
    width: 30,
    height: 30,
  });
  return Array.from({ length: 900 }, (_, i) => pixel(i % 30, Math.floor(i / 30)));
}
const isDarkPage = (colours: number[][]): boolean =>
  colours.every((colour) => distance(colour, rgb(DARK)) <= TOLERANCE);

test('gives a page a dark background without grid, undone, redone, kept, and on its card', async ({
  page,
}) => {
  const { id } = await openOwn(page);
  // As every page before: dots on the board's own background
  expect((await patch(page, 0.3, 0.3)).every(isBoard)).toBe(true);

  await setBackground(page, '#0F172A');
  await (await section(page, 'Grid')).getByRole('button', { name: 'No grid' }).click();
  await expect.poll(async () => isDarkPage(await patch(page, 0.3, 0.3))).toBe(true);

  // The keyboard to the board: two steps back, then forward
  await page.locator('canvas').focus();
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await patch(page, 0.3, 0.3)).every(isBoard)).toBe(true);
  await page.keyboard.press('Control+Shift+z');
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(async () => isDarkPage(await patch(page, 0.3, 0.3))).toBe(true);

  await expect
    .poll(async () => {
      const { notebook } = await api<Listed>('GET', '/v1/board');
      return notebook.pages.find((entry) => entry.id === id);
    })
    .toMatchObject({ background: 0x0f172aff, grid: 1 });
  await open(page, id);
  await expect.poll(async () => isDarkPage(await patch(page, 0.3, 0.3))).toBe(true);
});

test('shows the board’s dark page under its preview tiles, and on a page’s card', async ({
  page,
}) => {
  // Enough bricks for the board to be drawn from its tiles when all of it is seen
  seedBoard(TILED);
  const made = await api<{ id: number; region: number }>('POST', '/v1/pages', {
    section: 1,
    title: TITLE,
  });
  await api('PATCH', `/v1/pages/${String(made.id)}`, { background: 0x0f172aff });
  await page.goto('/?stats');
  await section(page, 'Background');
  await setBackground(page, '#0F172A');

  // Far out, the board is drawn from its tiles: between its bricks and around it, the page's colour
  await zoomTo(page, 1);
  await expect.poll(async () => (await readStats(page)).mode).toBe('tiles');
  const frame = await boardFrame(page);
  const pixel = await pixelsOf(page, frame);
  const light = { count: 0, dark: 0 };

  for (let y = 0; y < frame.height; y += 3) {
    for (let x = 0; x < frame.width; x += 3) {
      const colour = pixel(x, y);
      light.count += distance(colour, rgb(0xf8f9fa)) <= 2 ? 1 : 0;
      light.dark += distance(colour, rgb(DARK)) <= 2 ? 1 : 0;
    }
  }

  // No tile's opaque ground left: the colour of before covers next to nothing of the screen
  expect(light.dark).toBeGreaterThan(1_000);
  expect(light.count).toBeLessThan(light.dark / 20);

  // The other page's card, dragged from the list where the board is left dark: told apart from the
  // board by giving that one its own background back
  await zoomTo(page, 100);
  await page
    .getByRole('navigation', { name: 'Notebook' })
    .getByRole('button', { name: TITLE, exact: true })
    .dragTo(page.locator('canvas').first(), { targetPosition: { x: 400, y: 300 } });
  // The card let go, so that the panel is the page's again
  await page.locator('canvas').focus();
  await page.keyboard.press('Escape');
  await setBackground(page, '#F8F9FA');
  // The middle of the card, free of its icon and of its title
  await expect
    .poll(async () => isDarkPage(await patch(page, 400 / frame.width, 285 / frame.height)))
    .toBe(true);
});

test('lands what is drawn and moved on a grid of 8, Ctrl freeing a move', async ({ page }) => {
  const { region } = await openOwn(page);
  const grid = await section(page, 'Grid');
  await grid.getByRole('button', { name: 'Lines' }).click();
  await typeInto(page, 'Grid size', '8');
  await grid.getByRole('switch', { name: 'Snap to the grid' }).click();
  const frame = await boardFrame(page);
  const origin = insideOrigin(region);
  const box = async (): Promise<{ x: number; y: number; width: number; height: number }> => {
    await savedChanges(page);
    const [row] = await query<{ x: number; y: number; width: number; height: number }>(
      'SELECT x, y, width, height FROM brick WHERE x >= ?1',
      [INSIDE_ORIGIN],
    );
    expect(row).toBeDefined();
    return {
      x: (row?.x ?? 0) - origin.x,
      y: (row?.y ?? 0) - origin.y,
      width: row?.width ?? 0,
      height: row?.height ?? 0,
    };
  };
  const drag = async (
    from: [number, number],
    to: [number, number],
    free = false,
  ): Promise<void> => {
    await page.mouse.move(frame.x + from[0], frame.y + from[1]);
    await page.mouse.down();

    if (free) {
      await page.keyboard.down('Control');
    }

    await page.mouse.move(frame.x + to[0], frame.y + to[1], { steps: 6 });
    await page.mouse.up();

    if (free) {
      await page.keyboard.up('Control');
    }
  };
  const offGrid = (value: number): number => Math.abs(value - Math.round(value / 8) * 8);

  await page.locator('canvas').focus();
  await page.keyboard.press('r');
  const baked = page.waitForResponse(/\/chunks\//, { timeout: 30_000 });
  await drag([203, 205], [306, 277]);
  await page.keyboard.press('Escape');
  const drawn = await box();

  for (const value of Object.values(drawn)) {
    expect(offGrid(value)).toBeLessThan(1e-6);
  }

  // Once baked: a brick made by this page takes another key when its chunk arrives, some seconds
  // after, and a drag pressed before that and moved only after it is lost, on any page
  await baked;
  await page.waitForTimeout(500);
  await drag([250, 240], [313, 301]);
  const moved = await box();
  expect(moved.x).toBeGreaterThan(drawn.x);

  for (const value of Object.values(moved)) {
    expect(offGrid(value)).toBeLessThan(1e-6);
  }

  await drag([313, 301], [316, 310], true);
  const freed = await box();
  expect(freed.x - moved.x).toBeCloseTo(3, 5);
  expect(freed.y - moved.y).toBeCloseTo(9, 5);
});

test('keeps a setting just chosen when a description read before it arrives after', async ({
  page,
}) => {
  await openOwn(page);
  const grid = await section(page, 'Grid');
  // The next poll's answer held back, and every one after it
  let release = (): void => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let read = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    read = resolve;
  });
  let polls = 0;
  await page.route('**/v1/board', async (route) => {
    polls += 1;

    if (polls > 1) {
      return;
    }

    const response = await route.fetch();
    read();
    await released;
    await route.fulfill({ response });
  });
  await held;
  const lines = grid.getByRole('button', { name: 'Lines' });
  const taken = page.waitForResponse((response) => response.request().method() === 'PATCH');
  await lines.click();
  await taken;
  const arrived = page.waitForResponse('**/v1/board');
  release();
  await arrived;
  await page.waitForTimeout(500);
  await expect(lines).toHaveAttribute('aria-pressed', 'true');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('offers the page’s colours first, and sets a text style’s four values at once', async ({
  page,
}) => {
  const { id, region } = await openOwn(page);

  // Added in the panel: a colour, then a text style, named as a person does
  await (await section(page, 'Colours')).getByRole('button', { name: 'Add a colour' }).click();
  await typeInto(page, 'Variable name', 'Brand');
  const hex = inspector(page).getByRole('textbox', { name: 'Hex' });
  await hex.fill('#123456');
  await hex.press('Enter');
  await page.keyboard.press('Escape');
  await (
    await section(page, 'Text styles')
  )
    .getByRole('button', { name: 'Add a text style' })
    .click();
  await typeInto(page, 'Style name', 'H1');
  await inspector(page).getByRole('button', { name: 'Weight: Regular' }).click();
  await inspector(page).getByRole('menuitemradio', { name: 'Semibold' }).click();
  await typeInto(page, 'Style size', '32');
  await typeInto(page, 'Style line height', '120');
  await page.keyboard.press('Escape');
  await expect
    .poll(async () => {
      const { notebook } = await api<Listed>('GET', '/v1/board');
      return notebook.pages.find((entry) => entry.id === id);
    })
    .toMatchObject({
      colours: [{ name: 'Brand', rgba: 0x123456ff }],
      textStyles: [{ name: 'H1', font: fontOf(0, 2), size: 32, lineHeight: 120 }],
    });

  // A box drawn, filled with the page's colour from the first group of the picker
  const frame = await boardFrame(page);
  await page.locator('canvas').focus();
  await page.keyboard.press('r');
  await page.mouse.move(frame.x + 200, frame.y + 200);
  await page.mouse.down();
  await page.mouse.move(frame.x + 400, frame.y + 300, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.type('Total');
  await page.keyboard.press('Escape');
  await pickColour(page, 'Fill', 'Fill Brand');
  await expect(inspector(page).getByRole('group', { name: `Colours of ${TITLE}` })).toBeVisible();
  await page.keyboard.press('Escape');
  await inspector(page).getByRole('button', { name: 'Text style: None' }).click();
  await inspector(page).getByRole('menuitemradio', { name: 'H1' }).click();
  await expect(inspector(page).getByRole('button', { name: 'Text style: H1' })).toBeVisible();
  await savedChanges(page);
  const { x } = insideOrigin(region);
  const stored = (): Promise<Record<string, unknown>[]> =>
    query(
      `SELECT font, text_size, text_px, line_height, colour.rgba AS rgba
         FROM brick LEFT JOIN colour ON colour.id = brick.fill WHERE x >= ?1`,
      [x],
    );
  expect(await stored()).toEqual([
    // 32 is the H1 step, stored as its step and not in pixels (docs/specs/free-values.md)
    {
      font: fontOf(0, 2),
      text_size: textOfSize(32).textSize,
      text_px: 0,
      line_height: 120,
      rgba: 0x123456ff,
    },
  ]);

  // One step of the history for the four values
  await page.locator('canvas').focus();
  await page.keyboard.press('Control+z');
  await savedChanges(page);
  expect((await stored())[0]).toMatchObject({ font: 0, line_height: 0, rgba: 0x123456ff });
});

test('draws with the page’s colour picked in the bar of every tool', async ({ page }) => {
  const { id, region } = await openOwn(page);
  await api('PATCH', `/v1/pages/${String(id)}`, { colours: [{ name: 'Brand', rgba: 0x123456ff }] });
  await open(page, id);
  const frame = await boardFrame(page);
  const { x } = insideOrigin(region);
  const canvas = page.locator('canvas');

  // Each tool by its key, its bar's colour, then a drag in a place of its own
  const draw = async (key: string, colour: string, at: number): Promise<void> => {
    await canvas.focus();
    await page.keyboard.press(key);
    await page.getByRole('toolbar').getByRole('button', { name: colour, exact: true }).click();
    await page.mouse.move(frame.x + 60 + at * 130, frame.y + 160);
    await page.mouse.down();
    await page.mouse.move(frame.x + 150 + at * 130, frame.y + 240, { steps: 6 });
    await page.mouse.up();
  };
  const close = async (): Promise<void> => {
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await savedChanges(page);
  };
  await draw('r', 'Brand fill', 0);
  await close();
  await draw('n', 'Brand note', 1);
  await close();
  await draw('f', 'Brand background', 2);
  await close();
  await draw('t', 'Brand colour', 3);
  await page.keyboard.type('Total');
  await close();
  await draw('p', 'Brand pen', 4);
  await close();
  await draw('p', 'Brand highlighter', 5);
  await close();
  await draw('a', 'Brand colour', 6);
  await close();

  // Numbered once in the board's colours, whatever the tools that took it: the row of the page's
  // Brand, a variable (docs/specs/variables-and-prefabs.md)
  const [brand] = await query<{ id: number }>(
    'SELECT colour AS id FROM variable WHERE kind = 0 AND name LIKE ?1',
    ['%/Brand'],
  );
  expect(brand).toBeDefined();
  const bricks = await query<{ fill: number; color: number }>(
    'SELECT fill, color FROM brick WHERE x >= ?1 ORDER BY x',
    [x],
  );
  expect(bricks.map(({ fill, color }) => [fill, color].includes(brand?.id ?? -1))).toEqual(
    Array.from({ length: 6 }, () => true),
  );
  expect(await query('SELECT color FROM arrow WHERE start_x >= ?1', [x])).toEqual([
    { color: brand?.id },
  ]);
});
