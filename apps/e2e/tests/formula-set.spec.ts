// Formulas set as on paper, those only written and the letters to fill (docs/specs/formulas-for-people.md, step 4,
// use cases 3 and 4), with the real keyboard and mouse:
// - Manning's formula typed in one go is set, four values wait on its left, and filled one after the
//   other they give 22.4; one Ctrl+Z takes back the formula and its letters;
// - typed as a text it is the same formula, while a sentence with "=" stays one;
// - a formula with vectors, or an equality of letters, is only written: no result, no error, no letter to fill;
//   the inspector's switch makes a formula so, and its letters nobody filled go with it;
// - the formula set over the line follows each key, a press on a part puts the caret there, Shift+Enter
//   goes to a new line, and the signs are proposed, drawn;
// - a double click on a value opens it, and on its title the title, wherever they stand in the box
//   (docs/specs/page-cards-names.md, item 9);
// - it is typed inside its drawing (docs/specs/plots-and-algebra.md, item 34): empty boxes, Tab, arrows, its text;
// - on a variables page the letters are lines over the formula.
// Each test deletes the page it made, and its lines with it.
import { expect, test, type Page } from '../support/test.js';
import { E2E } from '../servers.js';
import { boardFrame, query, savedChanges } from '../support/board-view.js';
import { readStats } from '../support/stats.js';
import { onScreen, type Hooks } from '../support/test-bricks.js';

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
    title: 'Set',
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
  written?: boolean;
  empty?: boolean;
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

const MANNING = 'Q = 1/n A R_h^(2/3) S^(1/2)';

// The formula as the board's HTML texts draw it, by what a reader is told
const drawn = (page: Page, words: RegExp | string) =>
  page.locator('.brick-texts, body').first().getByRole('img', { name: words });

const names = (id: number) => async (): Promise<string[]> =>
  (await linesOf(id)).map(({ title, line, empty }) => `${title ?? line ?? ''}${empty ? '?' : ''}`);

// The four values typed one after the other: Enter goes to the next
async function fill(page: Page): Promise<void> {
  for (const [name, value] of [
    ['n', '0.013'],
    ['A', '8'],
    ['R_h', '1'],
    ['S', '0.001325'],
  ] as const) {
    await expect(editor(page).getByRole('textbox', { name: 'Title' })).toHaveValue(name);
    await expect(formula(page)).toBeFocused();
    await page.keyboard.type(value);
    await page.keyboard.press('Enter');
  }

  await expect(editor(page)).toBeHidden();
}

test("Manning's formula is set, its letters wait, and filled it gives the flow", async ({
  page,
}) => {
  const id = await openOwn(page);
  await box(page, await at(page, 140, 60));
  await start(page);
  await page.keyboard.type(MANNING);
  const set = editor(page).getByTestId('set-formula');
  await expect(set.getByRole('img')).toHaveAttribute('aria-label', /^Q equals 1 over n/);
  await expect(result(page)).toHaveText('Waits for n, A, R_h and S');
  await page.keyboard.press('Enter');
  await fill(page);
  await expect.poll(given(id)).toEqual(['22.4']);
  await expect(drawn(page, /^Q equals 1 over n/)).toBeVisible();

  // Kept, and the same after a reload
  await page.reload();
  await expect(drawn(page, /^Q equals 1 over n/)).toBeVisible();
  await expect.poll(given(id)).toEqual(['22.4']);
});

test('one Ctrl+Z takes back the formula and the letters it made, one Ctrl+Y gives them back', async ({
  page,
}) => {
  const id = await openOwn(page);
  await box(page, await at(page, 140, 60), 'note');
  await start(page);
  await page.keyboard.type('a + b');
  await page.keyboard.press('Enter');
  await expect.poll(names(id)).toEqual(expect.arrayContaining(['a?', 'b?']));
  await expect(formula(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect.poll(names(id)).toEqual([]);
  await page.keyboard.press('Control+y');
  await expect.poll(names(id)).toEqual(expect.arrayContaining(['a?', 'b?']));
  await expect.poll(given(id)).toContain('Waits for a and b');
});

test('a formula typed as a text is one, a sentence stays a sentence', async ({ page }) => {
  const id = await openOwn(page);
  await box(page, await at(page, 140, 60), MANNING);
  await expect.poll(names(id)).toEqual(expect.arrayContaining(['Q', 'n?', 'A?', 'R_h?', 'S?']));
  await page.keyboard.press('Escape');
  await box(page, await at(page, 140, 220), 'Delivery = Monday - Tuesday');
  await expect(formula(page)).toHaveCount(0);
  expect(await names(id)()).toHaveLength(5);
});

test('a formula that has no value is only written, and the switch makes one so', async ({
  page,
}) => {
  const id = await openOwn(page);
  await box(page, await at(page, 140, -60));
  await start(page);
  await page.keyboard.type('vec(q) = -K grad(h)');
  await expect(editor(page).getByTestId('set-formula')).toBeVisible();
  await expect(result(page)).toHaveText(/^\s*$/);
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await linesOf(id)).map(({ written }) => written)).toEqual([true]);
  await expect(drawn(page, /gradient/)).toBeVisible();

  await box(page, await at(page, 140, 120));
  await start(page);
  await page.keyboard.type('m c^2');
  await page.keyboard.press('Enter');
  await expect.poll(names(id)).toEqual(expect.arrayContaining(['m?', 'c?']));
  await page.keyboard.type('3');
  await page.keyboard.press('Escape');
  const middle = await at(page, 140, 120);
  await page.mouse.click(middle.x, middle.y);
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  const more = inspector.getByRole('button', { name: 'More' });

  if ((await more.getAttribute('aria-expanded')) !== 'true') {
    await more.click();
  }

  await inspector.getByRole('switch', { name: 'Only written' }).click();
  await expect
    .poll(async () => (await linesOf(id)).map(({ written }) => written))
    .toEqual([true, true]);
  await page.keyboard.press('Control+z');
  await expect.poll(names(id)).toEqual(expect.arrayContaining(['m?', 'c?']));
});

test('a press on a part of the formula set puts the caret there, and Shift+Enter goes on under it', async ({
  page,
}) => {
  const id = await openOwn(page);
  await box(page, await at(page, 140, 60));
  await start(page);
  await page.keyboard.type('12 / 3 + 4');
  const set = editor(page).getByTestId('set-formula');
  // The line of the fraction, not the caret drawn with it
  await expect(set.locator('rect:not([class])')).toHaveCount(1);
  const four = await set.locator('text', { hasText: '4' }).boundingBox();
  await page.mouse.click((four?.x ?? 0) + 2, (four?.y ?? 0) + (four?.height ?? 0) / 2);
  await expect(formula(page)).toBeFocused();
  await page.keyboard.type('1');
  await expect(formula(page)).toHaveValue(/\+ 14$/);
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('+ 2');
  await expect(formula(page)).toHaveValue(/14⏎\+ 2$/);
  await expect(result(page)).toHaveText('20');
  await page.keyboard.press('Enter');
  await expect.poll(given(id)).toEqual(['20']);
});

test('a formula is typed inside its drawing: boxes, Tab, arrows, and its text by Ctrl+Shift+E', async ({
  page,
}) => {
  const id = await openOwn(page);
  await box(page, await at(page, 140, 60));
  await start(page);
  const set = editor(page).getByTestId('set-formula');
  await page.keyboard.type('1/');
  await expect(set.locator('.set-hole')).toHaveCount(1);
  await expect(set.locator('.set-caret')).toHaveCount(1);
  await expect(result(page)).toHaveText('Waiting for one box');
  await expect(formula(page)).toHaveAttribute('aria-description', 'Denominator, empty');

  // The bracket closes by itself, and Tab goes out of it
  await page.keyboard.type('(2 + 2');
  await expect(formula(page)).toHaveValue(/1\/\(2 \+ 2\)$/);
  await expect(result(page)).toHaveText(/^0[.,]25$/);
  await page.keyboard.press('Tab');
  await page.keyboard.type(' + sqrt(');
  await expect(formula(page)).toHaveAttribute('aria-description', 'Under the root, empty');
  await page.keyboard.type('9');
  await expect(result(page)).toHaveText(/^3[.,]25$/);

  // From the denominator to the numerator
  await page.keyboard.press('Home');
  const two = await set.locator('text', { hasText: '2' }).first().boundingBox();
  await page.mouse.click((two?.x ?? 0) + 1, (two?.y ?? 0) + (two?.height ?? 0) / 2);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.type('3');
  await expect(formula(page)).toHaveValue(/(?:13|31)\/\(2 \+ 2\) \+ sqrt\(9\)$/);

  // The line of text, and back
  await expect(editor(page).locator('[data-inside]')).toHaveCount(1);
  await page.keyboard.press('Control+Shift+E');
  await expect(editor(page).locator('[data-inside]')).toHaveCount(0);
  await expect(formula(page)).toBeFocused();
  await page.keyboard.press('Control+Shift+E');
  await expect(editor(page).locator('[data-inside]')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await given(id)()).length).toBe(1);
});

test('the signs are proposed, each drawn, and taken by Tab', async ({ page }) => {
  await openOwn(page);
  await box(page, await at(page, 140, 60));
  await start(page);
  await page.keyboard.type('vec');
  const vector = page.getByRole('option', { name: /^vec/ });
  await expect(vector.getByRole('img')).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.type('u) infin');
  await page.keyboard.press('Tab');
  await expect(formula(page)).toHaveValue(/vec\(u\) ∞$/);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
});

test('on a variables page, the letters are lines over the formula, filled in turn', async ({
  page,
}) => {
  const id = await openOwn(page, 'variables');
  const field = page.getByTestId('add-line').first();
  await field.click();
  await page.keyboard.type('F = k x');
  await expect(page.locator('.vp-add').first().getByTestId('set-formula')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('combobox', { name: 'Value or formula of k' })).toBeFocused();
  await page.keyboard.type('3');
  await page.keyboard.press('Enter');
  await page.keyboard.type('5');
  await page.keyboard.press('Enter');
  await expect.poll(given(id)).toEqual(['15']);
  expect((await linesOf(id)).map(({ line }) => line)).toEqual(['k', 'x', 'F']);
  await expect(page.locator('tr[data-line="F"]').getByRole('img')).toBeVisible();

  // Nothing cuts its letters, whose soft edges pass the drawing: what scrolls it leaves room around
  const room = await page
    .locator('tr[data-line="F"]')
    .getByTestId('set-formula')
    .evaluate((view) => {
      const outer = view.getBoundingClientRect();
      const inner = view.querySelector('svg')?.getBoundingClientRect() ?? outer;
      return [inner.top - outer.top, outer.bottom - inner.bottom, inner.left - outer.left];
    });
  expect(Math.min(...room)).toBeGreaterThanOrEqual(1.9);

  // The two values, then the formula with its letters
  for (let step = 0; step < 3; step += 1) {
    await page.keyboard.press('Control+z');
  }

  await expect.poll(() => linesOf(id)).toEqual([]);
});

test('a double click opens the value under the pointer, or its title, wherever they stand', async ({
  page,
}) => {
  await openOwn(page);
  await box(page, await at(page, 140, 60));
  await start(page);
  await page.keyboard.type(MANNING);
  await page.keyboard.press('Enter');
  await fill(page);
  await savedChanges(page);

  // The lowest of the four, with nothing under it
  const [brick] = await query<{ id: number; x: number; y: number; width: number; height: number }>(
    "SELECT id, x, y, width, height FROM brick WHERE text LIKE '%0.001325%'",
    [],
  );

  if (!brick) {
    throw new Error('no box');
  }

  const title = editor(page).getByRole('textbox', { name: 'Title' });

  for (const place of ['top', 'middle', 'bottom'] as const) {
    // Higher than its two lines, so that they stand somewhere in it
    await page.evaluate(
      ({ id, styleMore }) => {
        (window as unknown as Hooks).__board?.apply([
          { op: 'update', id, fields: { height: 160, styleMore } },
        ]);
      },
      { id: brick.id, styleMore: place === 'middle' ? '' : `valign:${place}` },
    );
    await savedChanges(page);
    const screen = { view: await readStats(page), size: await boardFrame(page) };
    const first = { top: 12, middle: 60, bottom: 108 }[place];
    const press = async (down: number): Promise<void> => {
      const point = onScreen(screen, brick.x + brick.width / 2, brick.y + down);
      await page.mouse.dblclick(point.x, point.y);
      await expect(editor(page)).toBeVisible();
    };

    await press(first + 8);
    await expect(title).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(editor(page)).toBeHidden();
    await press(first + 32);
    await expect(formula(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(editor(page)).toBeHidden();
  }
});
