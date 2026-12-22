// The boxes of a whiteboard read by formulas, and formulas written by pointing (docs/specs/
// formulas-for-people.md, step 2, use cases 1 and 2), with the real keyboard and mouse:
// - two boxes hold 12 and 3: "=" in a third, a press on each, Enter; changed there, the result follows;
// - with arrows, "=", Tab and Enter are the whole product;
// - the arrow keys go to the nearest box, and what was pointed at goes whole under Backspace;
// - a title given over a box is the name the formulas read, then the slider moves what they give;
// - "Area = 12 * 3" typed as a text makes a titled formula, and the unit of a result is typed beside it;
// - on a variables page, presses and drags write names, and a value's unit has its own place;
// - on a PC that writes 2,5, numbers are typed and shown with a comma.
// Each test deletes the page it made, and its lines with it.
import { expect, test, type Page } from '../support/test.js';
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

let made: number | undefined;

async function openOwn(page: Page, kind?: 'variables'): Promise<number> {
  const { id } = await api<{ id: number }>('POST', '/v1/pages', {
    section: 1,
    title: 'Boxes',
    ...(kind ? { kind } : {}),
  });
  made = id;
  await page.goto(`/?page=${String(id)}&stats`);

  if (!kind) {
    await expect(page.locator('canvas').first()).toBeVisible();
    await page.waitForFunction(() => '__board' in window);
    // The inspector takes its width from the board: the places below are counted once it is there
    const inspector = page.getByRole('complementary', { name: 'Inspector' });
    await expect(inspector).toBeVisible();
    await expect
      .poll(async () => {
        const board = await page.locator('canvas').first().boundingBox();
        return (board?.x ?? 0) + (board?.width ?? 0) - ((await inspector.boundingBox())?.x ?? 0);
      })
      .toBeLessThanOrEqual(1);
  }

  return id;
}

test.afterEach(async () => {
  if (made !== undefined) {
    await api('DELETE', `/v1/pages/${String(made)}`);
    made = undefined;
  }
});

interface Line {
  id: number;
  line?: string;
  title?: string;
  home?: number;
  input?: string;
  formula?: string;
  result?: { text?: string; error?: string };
}

async function linesOf(id: number): Promise<Line[]> {
  const { variables } = await api<{ variables: Line[] }>('GET', '/v1/variables');
  return variables.filter((line) => line.home === id);
}

// What the formulas of the page give, in their order
const given = (id: number) => async (): Promise<(string | undefined)[]> =>
  (await linesOf(id))
    .filter(({ formula }) => formula !== undefined)
    .map(({ result }) => result?.error ?? result?.text);

interface Point {
  x: number;
  y: number;
}

// A point of the board, from its middle
async function at(page: Page, dx: number, dy: number): Promise<Point> {
  const box = await page.locator('canvas').first().boundingBox();
  return { x: (box?.x ?? 0) + (box?.width ?? 0) / 2 + dx, y: (box?.y ?? 0) + 260 + dy };
}

// A rectangle drawn around a point, with a text when one is given, left selected alone
async function box(page: Page, middle: Point, text?: string): Promise<void> {
  await page.keyboard.press('r');
  await page.mouse.move(middle.x - 40, middle.y - 25);
  await page.mouse.down();
  await page.mouse.move(middle.x + 40, middle.y + 25, { steps: 4 });
  await page.mouse.up();

  if (text !== undefined) {
    await page.mouse.dblclick(middle.x, middle.y);
    await expect(page.locator('textarea.brick-text-field')).toBeFocused();
    await page.keyboard.type(text);
    await page.keyboard.press('Escape');
    await expect(page.locator('textarea.brick-text-field')).toBeHidden();
  }
}

const editor = (page: Page) => page.locator('.block-editor');
const formula = (page: Page) => page.getByRole('combobox', { name: 'Value or formula' });
const result = (page: Page) => page.locator('.block-result');

// "=" pressed on the box selected
async function start(page: Page): Promise<void> {
  await page.keyboard.press('=');
  await expect(editor(page)).toBeVisible();
  await expect(formula(page)).toBeFocused();
}

// The board pressed where nothing is
async function aside(page: Page): Promise<void> {
  const empty = await at(page, 0, 330);
  await page.mouse.click(empty.x, empty.y);
}

// Three boxes: 12 and 3 on the left, an empty one on the right, selected
async function three(page: Page): Promise<[Point, Point, Point]> {
  const places: [Point, Point, Point] = [
    await at(page, -200, -60),
    await at(page, -200, 60),
    await at(page, 40, 0),
  ];
  await box(page, places[0], '12');
  await box(page, places[1], '3');
  await box(page, places[2]);
  return places;
}

test('a press on two boxes writes their product, which follows them', async ({ page }) => {
  const id = await openOwn(page);
  const [twelve, three3] = await three(page);
  await start(page);
  await page.mouse.click(twelve.x, twelve.y);
  await page.keyboard.type('*');
  await page.mouse.click(three3.x, three3.y);
  await expect(result(page)).toHaveText('36');
  // No unit is asked for, nor any name
  await page.keyboard.press('Enter');
  await expect(editor(page)).toBeHidden();
  await expect.poll(given(id)).toEqual(['36']);

  // Changed where it is, as any text
  await page.mouse.dblclick(twelve.x, twelve.y);
  await expect(page.locator('textarea.brick-text-field')).toBeFocused();
  await page.keyboard.type('15');
  await page.keyboard.press('Escape');
  await expect.poll(given(id)).toEqual(['45']);

  await page.reload();
  await expect.poll(given(id)).toEqual(['45']);
});

test('with arrows, "=", Tab and Enter make the product', async ({ page }) => {
  const id = await openOwn(page);
  const [twelve, three3, into] = await three(page);

  await aside(page);

  for (const from of [twelve, three3]) {
    await page.keyboard.press('a');
    await page.mouse.move(from.x + 30, from.y);
    await page.mouse.down();
    await page.mouse.move(into.x - 60, into.y, { steps: 4 });
    await page.mouse.move(into.x - 20, into.y, { steps: 4 });
    await page.mouse.up();
  }

  await page.keyboard.press('Escape');
  await page.mouse.click(into.x + 25, into.y + 15);
  await start(page);
  const rows = page.getByRole('listbox').getByRole('option');
  await expect(rows.first()).toContainText('12 × 3');
  await expect(rows.first()).toContainText('36');
  await expect(rows.nth(1)).toContainText('15');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(editor(page)).toBeHidden();
  await expect.poll(given(id)).toEqual(['36']);
});

test('the arrow keys point at the nearest box, and Backspace takes it off whole', async ({
  page,
}) => {
  const id = await openOwn(page);
  await three(page);
  await start(page);
  await page.keyboard.press('ArrowLeft');
  const pointed = async (): Promise<string> =>
    (await formula(page).inputValue()).replace(/[\u2060-\u206F]/gu, '');
  await expect.poll(pointed).toMatch(/^= ?(12|3)$/u);
  const first = (await pointed()).replace(/\D/gu, '');
  await page.keyboard.press(first === '12' ? 'ArrowDown' : 'ArrowUp');
  await expect.poll(pointed).toMatch(first === '12' ? /^= ?3$/u : /^= ?12$/u);
  await page.keyboard.press('Backspace');
  await expect.poll(pointed).toMatch(/^= ?$/u);
  await page.keyboard.press('Escape');
  await expect(editor(page)).toBeHidden();
  expect((await linesOf(id)).filter((line) => line.formula !== undefined)).toHaveLength(0);
});

test('a title is the name formulas read, and the slider moves what they give', async ({ page }) => {
  const id = await openOwn(page);
  const [twelve, three3] = await three(page);
  await start(page);
  await page.mouse.click(twelve.x, twelve.y);
  await page.keyboard.type('*');
  await page.mouse.click(three3.x, three3.y);
  await page.keyboard.press('Enter');
  await expect.poll(given(id)).toEqual(['36']);

  await page.mouse.click(twelve.x, twelve.y);
  await page.getByRole('button', { name: '+ Title' }).click();
  await page.keyboard.type('Width');
  await page.keyboard.press('Enter');
  await expect
    .poll(async () => (await linesOf(id)).find((line) => line.formula !== undefined)?.formula)
    .toContain('Width');
  await expect(page.getByRole('button', { name: '+ Title' })).toBeHidden();

  const slider = page.getByRole('group', { name: 'Slider' });
  await expect(slider.getByRole('textbox', { name: 'To' })).toHaveValue('24');
  await slider.getByRole('slider').focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(given(id)).toEqual(['39']);
  await aside(page);
  await expect(slider).toBeHidden();
  await page.keyboard.press('Control+z');
  await expect.poll(given(id)).toEqual(['36']);
});

test('"Area = 12 * 3 m" typed as a text is a titled formula, whose unit is beside it', async ({
  page,
}) => {
  const id = await openOwn(page);
  const middle = await at(page, 0, 0);
  await box(page, middle, 'Area = 12 * 3 m');
  await expect.poll(given(id)).toEqual(['36 m']);
  expect((await linesOf(id))[0]?.line).toBe('Area');

  await aside(page);
  await page.mouse.dblclick(middle.x, middle.y + 10);
  await expect(editor(page)).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Title' }).first()).toHaveValue('Area');
  await formula(page).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('textbox', { name: 'Unit' })).toBeFocused();
  await page.keyboard.type('cm');
  await expect(result(page)).toHaveText('3600');
  await page.keyboard.press('Enter');
  await expect.poll(given(id)).toEqual(['3600 cm']);

  // A sentence with an "=" stays one
  await box(page, await at(page, 0, 120), 'Team = people who care');
  await aside(page);
  await page.waitForTimeout(500);
  expect(await linesOf(id)).toHaveLength(1);
});

test('on a variables page, presses and drags write names, and a unit has its place', async ({
  page,
}) => {
  const id = await openOwn(page, 'variables');
  const add = page.getByRole('combobox', { name: 'Add a line' }).last();

  for (const line of ['L = 2000 mm', 'D = 300 mm', 'd = 288 mm']) {
    await add.fill(line);
    await add.press('Enter');
  }

  await expect.poll(async () => (await linesOf(id)).length).toBe(3);
  const row = (name: string) => page.locator(`tr[data-line="${name}"]`);

  await add.click();
  await page.keyboard.type('S = ');
  await row('D').locator('th').click();
  await page.keyboard.type('*');
  await row('L').locator('th').click();
  await expect(add).toHaveValue(/^S = D ?\* ?L$/u);
  await expect(page.locator('.vp-cell[data-read]')).toHaveCount(2);
  await page.keyboard.press('Enter');
  await expect.poll(given(id)).toEqual(['600000 mm²']);

  await add.click();
  await page.keyboard.type('T = sum(');
  const from = await row('L').locator('th').boundingBox();
  const to = await row('d').locator('th').boundingBox();
  expect(from && to).toBeTruthy();

  if (from && to) {
    await page.mouse.move(from.x + 60, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + 60, to.y + to.height / 2, { steps: 8 });
    await page.mouse.up();
  }

  await expect(add).toHaveValue(/^T = sum\(L; ?D; ?d\)$/u);
  await page.keyboard.type(')');
  await page.keyboard.press('Enter');
  await expect.poll(given(id)).toEqual(['600000 mm²', '2588 mm']);
  await page.keyboard.press('Escape');

  await row('d').locator('td').first().dblclick();
  await page.keyboard.type('30');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('textbox', { name: 'Unit' })).toBeFocused();
  await page.keyboard.type('cm');
  await page.keyboard.press('Enter');
  await expect
    .poll(async () => (await linesOf(id)).find(({ line }) => line === 'd')?.input)
    .toBe('30 cm');
});

test.describe('on a PC that writes 2,5', () => {
  test.use({ locale: 'fr-FR' });

  test('numbers are typed and shown with a comma', async ({ page }) => {
    const id = await openOwn(page);
    const [first, second] = [await at(page, -200, 0), await at(page, 40, 0)];
    await box(page, first, '2,5');
    await box(page, second);
    await start(page);
    await page.mouse.click(first.x, first.y);
    await page.keyboard.type('* 1,5');
    await expect(result(page)).toHaveText('3,75');
    await page.keyboard.press('Enter');
    await expect.poll(given(id)).toEqual(['3.75']);
    // Written back with points for the other tests of this board
    await api('POST', '/v1/numbers', { comma: false });
  });
});
