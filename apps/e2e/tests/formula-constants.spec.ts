// What is used everywhere on the variables page, what is tried on the whiteboard (docs/specs/
// formulas-for-people.md, step 3, use cases 3 and 4), with the real keyboard and mouse:
// - a page without any section offers Constants, Sizes and Colours; a line typed in one makes it;
// - the result is beside the formula, and a column's edge is dragged, kept, and fitted by a double press;
// - a box made a constant goes on a variables page, and is read from there; Ctrl+Z gives it back;
// - lines put on the whiteboard are shown by boxes where one presses, and stay on their page; those moved there leave
//   it, and what read them goes on reading them;
// - what is seldom used is under "More", and stays open once opened.
// Each test deletes the pages it made, and their lines with them.
import { expect, test, type Locator, type Page } from '../support/test.js';
import { E2E } from '../servers.js';

test.setTimeout(60_000);

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${E2E.apiUrl}${path}`, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  expect(response.ok, `${method} ${path}: ${await response.clone().text()}`).toBe(true);
  return (await response.json()) as T;
}

interface Line {
  line: string;
  home: number;
  blocks?: { brick: number; own: boolean }[];
  input?: string;
  result?: { text: string };
}

const made: number[] = [];

async function newPage(title: string, kind?: 'variables'): Promise<number> {
  const { id } = await api<{ id: number }>('POST', '/v1/pages', {
    section: 1,
    title,
    ...(kind ? { kind } : {}),
  });
  made.push(id);
  return id;
}

test.afterEach(async () => {
  for (const id of made.splice(0)) {
    await api('DELETE', `/v1/pages/${String(id)}`);
  }
});

const told = async (which: (line: Line) => boolean): Promise<string[]> =>
  (await api<{ variables: Line[] }>('GET', '/v1/variables')).variables
    .filter(which)
    .map(({ line, input, result }) => `${line}: ${result?.text ?? input ?? ''}`)
    .sort();

const lines = (home: number) => () => told((line) => line.home === home);

// Those of a page that a box of a whiteboard shows
const shown = (home: number) => () =>
  told((line) => line.home === home && (line.blocks ?? []).length > 0);

const row = (page: Page, name: string): Locator => page.locator(`tr[data-line="${name}"]`);
const result = (page: Page, name: string): Locator =>
  row(page, name).locator('[data-part="result"]');

async function openLines(page: Page, id: number): Promise<void> {
  await page.goto(`/?page=${String(id)}&stats`);
  await expect(page.getByTestId('variables-page')).toBeVisible({ timeout: 20_000 });
}

async function openBoard(page: Page, id: number): Promise<void> {
  await page.goto(`/?page=${String(id)}&stats`);
  await onBoard(page);
}

// The whiteboard shown, its inspector in its place: the board takes its width from it
async function onBoard(page: Page): Promise<void> {
  await expect(page.getByTestId('variables-page')).toHaveCount(0);
  await page.waitForFunction(() => '__board' in window);
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  await expect(inspector).toBeVisible();
  await expect
    .poll(async () => {
      const board = await page.locator('canvas').first().boundingBox();
      return (board?.x ?? 0) + (board?.width ?? 0) - ((await inspector.boundingBox())?.x ?? 0);
    })
    .toBeLessThanOrEqual(1);
}

async function at(page: Page, dx: number, dy: number): Promise<{ x: number; y: number }> {
  const board = await page.locator('canvas').first().boundingBox();
  expect(board).not.toBeNull();
  return {
    x: (board?.x ?? 0) + (board?.width ?? 0) / 2 + dx,
    y: (board?.y ?? 0) + (board?.height ?? 0) / 2 + dy,
  };
}

async function add(page: Page, section: string, ...typed: string[]): Promise<void> {
  const field = page.getByRole('combobox', { name: `Add a line to ${section}` });
  await field.click();

  for (const line of typed) {
    await page.keyboard.type(line);
    await page.keyboard.press('Enter');
    await expect(field).toHaveValue('');
  }
}

test('a new page offers its sections, and a line typed in one goes there', async ({ page }) => {
  const id = await newPage('Tokens', 'variables');
  await openLines(page, id);
  await expect(page.getByRole('grid').getByRole('heading', { level: 2 })).toHaveText([
    'Constants',
    'Sizes',
    'Colours',
  ]);
  await add(page, 'Sizes', 'unit = 4 mm', 'large = unit * 4');
  await expect(
    page.getByRole('region', { name: 'Sizes' }).locator('tr[data-line="large"]'),
  ).toBeVisible();
  // The result beside its formula, in the same cell
  await expect(
    row(page, 'large').locator('[data-column="value"]').getByRole('img', { name: 'unit times 4' }),
  ).toBeVisible();
  await expect(result(page, 'large')).toHaveText('16 mm');

  await add(page, 'Colours', 'Brand = #FF6B3D');
  await expect(row(page, 'Brand').locator('.vp-swatch').first()).toBeVisible();
});

test('a column is as wide as what it holds, dragged, kept, and fitted again', async ({ page }) => {
  const id = await newPage('Widths', 'variables');
  await openLines(page, id);
  await add(page, 'Constants', 'g = 9.81 m/s²');
  const name = row(page, 'g').locator('[data-column="name"]');
  const width = async (): Promise<number> => Math.round((await name.boundingBox())?.width ?? 0);
  const fitted = await width();
  await add(page, 'Constants', 'Density of the water in the pipe = 1000 kg/m³');
  await expect.poll(width).toBeGreaterThan(fitted + 40);
  const grown = await width();

  const edge = page.getByRole('region', { name: 'Constants' }).locator('.vp-edge').first();
  const box = await edge.boundingBox();
  expect(box).not.toBeNull();
  const [x, y] = [(box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + 12];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 60, y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(width).toBe(grown - 60);

  await openLines(page, id);
  await expect.poll(width).toBe(grown - 60);
  await edge.dblclick();
  await expect.poll(width).toBe(grown);
});

test('a box is made a constant, read from its page, and given back by Ctrl+Z', async ({ page }) => {
  const constants = await newPage('Physics', 'variables');
  const board = await newPage('Trial');
  // Opened last, it is the page constants go to
  await openLines(page, constants);
  await expect(page.getByRole('heading', { name: 'Constants' })).toBeVisible();
  await openBoard(page, board);
  const place = await at(page, -100, 0);
  await page.keyboard.press('r');
  await page.mouse.move(place.x - 50, place.y - 30);
  await page.mouse.down();
  await page.mouse.move(place.x + 50, place.y + 30, { steps: 4 });
  await page.mouse.up();
  await page.mouse.dblclick(place.x, place.y);
  await expect(page.locator('textarea.brick-text-field')).toBeFocused();
  await page.keyboard.type('g = 9.81 m/s²');
  await page.keyboard.press('Escape');
  await expect(page.locator('textarea.brick-text-field')).toBeHidden();

  await page.mouse.click(place.x, place.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Make it a constant' }).click();
  await expect(page.getByText('g is on the page Physics.')).toBeVisible();
  await expect.poll(lines(constants)).toEqual(['g: 9.81 m/s²']);
  await expect.poll(lines(board)).toEqual([]);

  await page.keyboard.press('Control+z');
  await expect.poll(lines(board)).toEqual(['g: 9.81 m/s²']);
  await expect.poll(lines(constants)).toEqual([]);
});

test('a section is put on the whiteboard, where one presses, and stays on its page', async ({
  page,
}) => {
  const board = await newPage('Beam trial');
  const home = await newPage('Beam', 'variables');
  await openBoard(page, board);
  await page.getByRole('button', { name: 'Beam', exact: true }).first().click();
  await expect(page.getByTestId('variables-page')).toBeVisible();
  await add(page, 'Constants', 'L = 2 m', 'B = 3 m', 'A = L * B');
  await add(page, 'Sizes', 'C = A * 2');
  await page.getByRole('button', { name: 'Menu of Constants' }).click();
  await page.getByRole('menuitem', { name: 'Put on the whiteboard' }).click();

  await expect(page.getByText('3 lines in hand')).toBeVisible();
  await onBoard(page);
  const place = await at(page, -100, -60);
  await page.mouse.click(place.x, place.y);
  // The boxes show the lines, which are where they were
  const all = ['A: 6 m²', 'B: 3 m', 'C: 12 m²', 'L: 2 m'];
  await expect.poll(shown(home)).toEqual(['A: 6 m²', 'B: 3 m', 'L: 2 m']);
  await expect.poll(lines(home)).toEqual(all);
  await expect.poll(lines(board)).toEqual([]);

  // The value changed in its box is changed on its page
  await page.mouse.dblclick(place.x, place.y);
  await page.keyboard.press('Control+a');
  await page.keyboard.type('4 m');
  await page.keyboard.press('Enter');
  await expect.poll(lines(home)).toEqual(['A: 12 m²', 'B: 3 m', 'C: 24 m²', 'L: 4 m']);
  await expect.poll(shown(home)).toEqual(['A: 12 m²', 'B: 3 m', 'L: 4 m']);
  await page.keyboard.press('Escape');

  // The boxes go with Ctrl+Z, the lines stay
  await page.keyboard.press('Control+z');
  await expect.poll(lines(home)).toEqual(all);
  await page.keyboard.press('Control+z');
  await expect.poll(shown(home)).toEqual([]);
  await expect.poll(lines(home)).toEqual(all);
});

test('a section is moved to the whiteboard, and given back', async ({ page }) => {
  const board = await newPage('Moved trial');
  const home = await newPage('Moved beam', 'variables');
  await openBoard(page, board);
  await page.getByRole('button', { name: 'Moved beam', exact: true }).first().click();
  await expect(page.getByTestId('variables-page')).toBeVisible();
  await add(page, 'Constants', 'L = 2 m', 'B = 3 m', 'A = L * B');
  await add(page, 'Sizes', 'C = A * 2');
  await page.getByRole('button', { name: 'Menu of Constants' }).click();
  await page.getByRole('menuitem', { name: 'Move to the whiteboard' }).click();

  await expect(page.getByText('3 lines in hand')).toBeVisible();
  await onBoard(page);
  const place = await at(page, -100, -60);
  await page.mouse.click(place.x, place.y);
  await expect.poll(lines(board)).toEqual(['A: 6 m²', 'B: 3 m', 'L: 2 m']);
  // What read them reads them still
  await expect.poll(lines(home)).toEqual(['C: 12 m²']);

  await page.keyboard.press('Control+z');
  await expect.poll(lines(board)).toEqual([]);
  await expect.poll(lines(home)).toEqual(['A: 6 m²', 'B: 3 m', 'C: 12 m²', 'L: 2 m']);
});

test('what is seldom used is under More, and stays open', async ({ page }) => {
  const id = await newPage('Led', 'variables');
  await openLines(page, id);
  await add(page, 'Constants', 'Vs = 5 V', 'R = Vs / 20 mA');
  await row(page, 'R').locator('[data-column="name"]').click();
  const inspector = page.getByRole('complementary', { name: 'Line' });
  await expect(inspector.getByRole('heading', { level: 2 })).toHaveText('R');
  const range = inspector.getByRole('region', { name: 'Try a range' });
  await expect(range).toHaveCount(0);
  await inspector.getByRole('button', { name: 'More' }).click();
  await expect(range).toBeVisible();

  await openLines(page, id);
  await row(page, 'R').locator('[data-column="name"]').click();
  await expect(range).toBeVisible();
});
