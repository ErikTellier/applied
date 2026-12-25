// Formulas and the rest of the project (docs/specs/formulas.md, use case 3 and items 21 to 25;
// docs/specs/variables-pages.md, item 14), with the real keyboard and mouse:
// - a drawing to scale: a width linked to a length of a variables page follows it, and the page's scale; the
//   drawing changed changes the length, and a test of the page that reads it watches the object;
// - a value of another page shown in an object, changed there at its place, its slider one step to undo;
// - the project's prefabs shown in a section of a variables page, one placed from there on a whiteboard.
// Each test deletes the pages it made, and their lines with them.
import { expect, test, type Page } from '../support/test.js';
import { shown } from '../support/inspector.js';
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

let made: number[] = [];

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
  for (const id of made.reverse()) {
    await api('DELETE', `/v1/pages/${String(id)}`);
  }

  made = [];
});

interface Line {
  id: number;
  name: string;
  line?: string;
  home?: number;
  watches?: number[];
  result?: { text?: string; error?: string };
}

const lines = async (): Promise<Line[]> =>
  (await api<{ variables: Line[] }>('GET', '/v1/variables')).variables;

const gives = (name: string) => async (): Promise<string | undefined> => {
  const result = (await lines()).find((line) => line.name === name || line.line === name)?.result;
  return result?.error ?? result?.text;
};

async function openBoard(page: Page, id: number): Promise<void> {
  await page.goto(`/?page=${String(id)}&stats`);
  await expect(page.locator('canvas').first()).toBeVisible();
  await page.waitForFunction(() => '__board' in window);
  await expect(page.getByRole('complementary', { name: 'Inspector' })).toBeVisible();
}

async function unfolded(page: Page): Promise<void> {
  await page.addInitScript(() => {
    // What is seldom used, left open by its line "More"
    localStorage.setItem('applied.formula-more', 'open');
  });
}

async function at(page: Page, dx: number, dy: number): Promise<{ x: number; y: number }> {
  const box = await page.locator('canvas').first().boundingBox();
  return { x: (box?.x ?? 0) + (box?.width ?? 0) / 2 + dx, y: (box?.y ?? 0) + 260 + dy };
}

// What the page draws of the object selected
const selected = (page: Page) => (): Promise<{ width: number; text: string } | undefined> =>
  page.evaluate(() => {
    const { __board: board, __selection: selection } = window as unknown as {
      __board: {
        keyNow: (key: string) => string;
        fieldsOf: (key: string) => { width: number; text: string } | undefined;
      };
      __selection: { selected: Set<string> };
    };
    const [one] = selection.selected;
    const fields = one === undefined ? undefined : board.fieldsOf(board.keyNow(one));
    return fields && { width: fields.width, text: fields.text };
  });

// A rectangle drawn, selected
async function draw(page: Page, dx: number, dy: number, w: number, h: number): Promise<void> {
  const from = await at(page, dx, dy);
  await page.keyboard.press('r');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + w, from.y + h, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await selected(page)())?.width).toBeGreaterThan(0);
}

test('a drawing to scale follows a length of a variables page, and changes it', async ({
  page,
}) => {
  await unfolded(page);
  const sums = await newPage('Arm sums', 'variables');
  const board = await newPage('Arm drawn');
  await api('POST', '/v1/variables', {
    variables: [
      { home: sums, text: 'reach = 220 mm' },
      { home: sums, text: 'Short enough = reach < 300 mm' },
    ],
  });
  await openBoard(page, board);
  await draw(page, -200, 0, 120, 40);

  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  await inspector.getByRole('button', { name: 'Width variable', exact: true }).click();
  await page.getByRole('menuitemradio', { name: 'reach' }).click();
  await expect.poll(async () => (await selected(page)())?.width).toBe(220);

  // Watched by the test of the page
  await inspector
    .getByRole('combobox', { name: 'Watched by a test' })
    .selectOption({ label: 'Arm sums.Short enough' });
  await expect
    .poll(async () => (await lines()).some(({ watches }) => watches?.length === 1))
    .toBe(true);
  await expect(page.locator('.block-mark')).toHaveCount(0);

  // Two board units in 1 mm: the drawing is twice as large, the length the same
  const empty = await at(page, 0, 250);
  await page.mouse.click(empty.x, empty.y);
  const scale = inspector
    .getByRole('textbox', { name: 'Board units in 1 mm' })
    .or(inspector.getByRole('spinbutton', { name: 'Board units in 1 mm' }));
  await (await shown(page, scale, 'Scale')).fill('2');
  await scale.press('Enter');
  const middle = await at(page, -180, 20);
  await page.mouse.click(middle.x, middle.y);
  await expect.poll(async () => (await selected(page)())?.width).toBe(440);
  expect(await gives('reach')()).toBe('220 mm');

  // The drawing made longer by its edge: the length is what it draws, one step to undo
  const edge = await at(page, 240, 20);
  await page.mouse.move(edge.x, edge.y);
  await page.mouse.down();
  await page.mouse.move(edge.x + 60, edge.y, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await selected(page)())?.width).toBeGreaterThan(480);
  const longer = (await selected(page)())?.width ?? 0;
  await expect.poll(gives('reach')).toBe(`${String(longer / 2)} mm`);
  await page.keyboard.press('Control+z');
  await expect.poll(gives('reach')).toBe('220 mm');

  // The length changed on its page: the drawing follows, the test is false and marks it
  const reach = (await lines()).find(({ name }) => name === 'reach')?.id;
  await api('POST', '/v1/variables', { variables: [{ id: reach, input: '320 mm' }] });
  await expect.poll(async () => (await selected(page)())?.width).toBe(640);
  await expect(page.locator('.block-mark')).toHaveCount(1);
  await openBoard(page, board);
  await expect(page.locator('.block-mark')).toHaveCount(1);
});

test('a value of another page is shown in an object, its slider changes it there', async ({
  page,
}) => {
  await unfolded(page);
  const sums = await newPage('Flow sums', 'variables');
  const board = await newPage('Flow drawn');
  await api('POST', '/v1/variables', {
    variables: [
      { home: sums, text: 'asked = 10 /min' },
      { home: sums, text: 'twice = asked * 2' },
    ],
  });
  await openBoard(page, board);
  await draw(page, -200, 0, 200, 80);
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  await inspector
    .getByRole('combobox', { name: 'Show a value' })
    .selectOption({ label: 'Flow sums.asked' });
  await expect.poll(async () => (await selected(page)())?.text).toContain('10');

  const slider = inspector.getByRole('slider').first();
  await slider.focus();
  await slider.press('End');
  await expect.poll(gives('asked')).not.toBe('10 /min');
  const asked = Number.parseFloat((await gives('asked')()) ?? '');
  await expect.poll(gives('twice')).toBe(`${String(asked * 2)} /min`);
  expect((await lines()).find(({ name }) => name === 'asked')?.home).toBe(sums);

  const aside = await at(page, 0, 250);
  await page.mouse.click(aside.x, aside.y);
  await page.keyboard.press('Control+z');
  await expect.poll(gives('asked')).toBe('10 /min');
});

test('the prefabs are shown on a variables page, and one is placed from there', async ({
  page,
}) => {
  await unfolded(page);
  const design = await newPage('Design', 'variables');
  const board = await newPage('Screens');
  await openBoard(page, board);
  await draw(page, -300, 0, 160, 60);
  // The text of the box just drawn is open: left first
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Alt+KeyK');
  await expect
    .poll(async () => (await api<{ prefabs: unknown[] }>('GET', '/v1/prefabs')).prefabs.length)
    .toBeGreaterThan(0);

  await page.goto(`/?page=${String(design)}&stats`);
  await page
    .getByRole('combobox', { name: /Add a line/ })
    .first()
    .click();
  await page.keyboard.type('unit = 8');
  await page.keyboard.press('Enter');
  await expect.poll(gives('unit')).toBe('8');
  await page.getByRole('button', { name: 'Menu of Constants' }).click();
  await page.getByRole('menuitem', { name: 'Show the prefabs' }).click();
  const place = page.getByRole('button', { name: /^Place / }).first();
  await place.click();
  await expect(place).toHaveAttribute('aria-pressed', 'true');

  // The hand keeps it on the whiteboard opened next: one press
  await page.getByRole('button', { name: 'Screens', exact: true }).first().click();
  const count = async (): Promise<number> =>
    (await api<{ prefabs: { copies?: number }[] }>('GET', '/v1/prefabs')).prefabs.reduce(
      (sum, { copies }) => sum + (copies ?? 0),
      0,
    );
  const before = await count();
  const point = await at(page, 150, 60);
  await page.mouse.click(point.x, point.y);
  await expect.poll(count).toBe(before + 1);
  await page.keyboard.press('Control+z');
  await expect.poll(count).toBe(before);
});
