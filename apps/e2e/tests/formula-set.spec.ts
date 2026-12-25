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
// - the palette over the field (item 35) puts the shapes, by the mouse, and they are found by their name (item 36);
// - under a list or a function, buttons make the next block, joined by an arrow (item 37);
// - a formula that plots shows its curve in its block (item 6), one step of the history;
// - a plot is drawn at once on a page none of whose chunks has come;
// - a box moved while the server writes its formula keeps the size it was given;
// - the letters nobody has made are values with sliders under the plot, which follows them (item 13);
// - a double click enters a plot: the wheel zooms its axes, a drag pans them, a curve is read under the pointer, and
//   one undo gives its own range back (item 14); its curve is seen as it is typed;
// - on a variables page the letters are lines over the formula.
// Each test deletes the page it made, and its lines with it.
import { expect, test, type Page } from '../support/test.js';
import { E2E } from '../servers.js';
import { boardFrame, distance, pixelsOf, query, rgb, savedChanges } from '../support/board-view.js';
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
  view?: number[];
  blocks?: { brick: number }[];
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
  const more = inspector.getByRole('button', { name: 'More', exact: true });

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

test('the palette puts a shape at the caret, its boxes filled in turn, and remembers its tab', async ({
  page,
}) => {
  const id = await openOwn(page);
  await box(page, await at(page, 140, 160));
  await start(page);
  const palette = page.getByRole('toolbar', { name: 'Shapes of a formula' });
  const tile = (name: string) => palette.getByRole('button', { name, exact: true });
  // Folded at first: its tabs alone
  await expect(palette.getByRole('button')).toHaveCount(6);
  await tile('Calculus').click();
  await expect(tile('Sum, with its bounds').locator('svg')).toBeVisible();
  await tile('Sum, with its bounds').click();
  await expect(formula(page)).toBeFocused();

  // Tab at once after each letter, before the drawing of it is there
  await page.keyboard.type('k^2');
  await page.keyboard.press('Tab');
  await page.keyboard.type('1');
  await page.keyboard.press('Tab');
  await page.keyboard.type('4');
  await expect(formula(page)).toHaveValue(/sum\(k\^2; k = 1\.\.4\)$/);
  await expect(result(page)).toHaveText('30');

  // What is selected goes in the shape
  await tile('Basics').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Home');
  await page.keyboard.type('=6');
  await page.keyboard.press('Shift+ArrowLeft');
  await tile('Fraction').click();
  await page.keyboard.type('2');
  await expect(result(page)).toHaveText('3');
  await page.keyboard.press('Enter');
  await expect.poll(given(id)).toEqual(['3']);

  // Open where it was left, folded by a press on its tab
  await page.keyboard.press('=');
  await expect(tile('Fraction')).toBeVisible();
  await tile('Basics').click();
  await expect(palette.getByRole('button')).toHaveCount(6);
  await page.keyboard.press('Escape');
});

test('a shape is found by its name, in French or English, and typed whole with Tab', async ({
  page,
}) => {
  const id = await openOwn(page);
  await box(page, await at(page, 140, 60));
  await start(page);
  await page.keyboard.type('somme');
  const row = page.getByRole('option', { name: /^sum of/ });
  await expect(row).toContainText('somme: Sum, with its bounds');
  await expect(row.getByRole('img')).toBeVisible();
  // The first press chooses the row that stands out already, the function
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Tab');
  await page.keyboard.type('k');
  await page.keyboard.press('Tab');
  await page.keyboard.type('1');
  await page.keyboard.press('Tab');
  await page.keyboard.type('4');
  await expect(formula(page)).toHaveValue(/^= ?sum\(k; k = 1\.\.4\)$/);
  await expect(result(page)).toHaveText('10');

  // A function of step 1, by two words; Escape keeps the words
  await page.keyboard.press('Control+a');
  await page.keyboard.type('= standard dev');
  await expect(page.getByRole('option').first()).toHaveText(/^stdev/);
  await page.keyboard.press('Tab');
  await page.keyboard.type('[2, 4]');
  await expect(formula(page)).toHaveValue('= stdev([2, 4])');
  await expect(result(page)).toHaveText(/^1[.,]414/);
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await given(id)()).length).toBe(1);
});

test('a list and a function offer their next steps, each a block beside, joined and undone in one', async ({
  page,
}) => {
  const id = await openOwn(page);
  await box(page, await at(page, -160, -60));
  await start(page);
  await page.keyboard.type('[4; 1; 4]');
  await page.keyboard.press('Enter');
  const steps = page.getByRole('toolbar', { name: 'Next steps' });
  await steps.getByRole('button', { name: 'Mean' }).click();
  await expect.poll(given(id)).toEqual(['[4, 1, 4]', '3']);
  // The number it gives offers nothing, and its block is joined to the first
  await expect(steps).toBeHidden();
  await savedChanges(page);
  const [first, second] = (await linesOf(id)).map(({ blocks }) => blocks?.[0]?.brick);
  expect(
    await query('SELECT id FROM arrow WHERE start_brick = ? AND end_brick = ?', [first, second]),
  ).toHaveLength(1);
  await page.keyboard.press('Control+z');
  await expect.poll(given(id)).toEqual(['[4, 1, 4]']);
  await page.keyboard.press('Control+y');
  await expect.poll(given(id)).toEqual(['[4, 1, 4]', '3']);

  // A function with a title: its derivative, then the table of that one
  await page.keyboard.press('Escape');
  await box(page, await at(page, -160, 120));
  await start(page);
  await page.keyboard.type('f(x) = x^2');
  await page.keyboard.press('Enter');
  await steps.getByRole('button', { name: 'Derive' }).click();
  await expect.poll(async () => (await linesOf(id)).length).toBe(4);
  await expect(steps.getByRole('button', { name: 'Table of values' })).toBeVisible();
  await steps.getByRole('button', { name: 'Table of values' }).click();
  await expect.poll(async () => (await given(id)()).at(-1)).toBe('[0, 2, 4, … 6 values]');
});

test('a list is sorted by its next step, and a test of hypotheses says what it shows', async ({
  page,
}) => {
  const id = await openOwn(page);
  await box(page, await at(page, -160, -60));
  await start(page);
  await page.keyboard.type('[3; 1; 2]');
  await page.keyboard.press('Enter');
  const steps = page.getByRole('toolbar', { name: 'Next steps' });
  await steps.getByRole('button', { name: 'Sort' }).click();
  await expect.poll(given(id)).toEqual(['[3, 1, 2]', '[1, 2, 3]']);

  await page.keyboard.press('Escape');
  await box(page, await at(page, -160, 120));
  await start(page);
  await page.keyboard.type('ttest([1; 2; 3; 4]; [11; 12; 13; 15])');
  await page.keyboard.press('Enter');
  await expect
    .poll(async () => (await given(id)()).at(-1))
    .toBe('The means differ (p < 0.001), t = -9.576');
});

test('a rectangle that plots shows its curve, and is given back by one undo', async ({ page }) => {
  await openOwn(page);
  const middle = await at(page, -160, -60);
  await box(page, middle);
  await start(page);
  // A straight line, from the bottom left to the top right
  await page.keyboard.type('plot(x)');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await savedChanges(page);

  // The points of the curve's blue at the bottom left of the block, which grew to 320 by 220 from its corner
  const blue = async (): Promise<number> => {
    const clip = { x: middle.x + 10, y: middle.y + 90, width: 60, height: 80 };
    const read = await pixelsOf(page, clip);
    let count = 0;

    for (let x = 0; x < clip.width; x++) {
      for (let y = 0; y < clip.height; y++) {
        count += distance(read(x, y), rgb(0x3366d6)) < 40 ? 1 : 0;
      }
    }

    return count;
  };

  await expect.poll(blue).toBeGreaterThan(60);
  await page.keyboard.press('Control+z');
  await expect.poll(blue).toBe(0);
});

test('a plot is drawn as soon as it is kept, before any chunk of its page comes', async ({
  page,
}) => {
  // None ever does: what is drawn is the block as the page has it
  await page.route('**/v1/board/*/chunks/**', () => undefined);
  await openOwn(page);
  const middle = await at(page, -160, -60);
  await box(page, middle);
  await start(page);
  await page.keyboard.type('plot(x)');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await savedChanges(page);

  const blue = async (): Promise<number> => {
    const clip = { x: middle.x + 10, y: middle.y + 90, width: 60, height: 80 };
    const read = await pixelsOf(page, clip);
    let count = 0;

    for (let i = 0; i < clip.width * clip.height; i++) {
      const at = read(i % clip.width, Math.floor(i / clip.width));
      count += distance(at, rgb(0x3366d6)) < 40 ? 1 : 0;
    }

    return count;
  };

  await expect.poll(blue).toBeGreaterThan(60);
});

for (const { when, waits, before = 'undo' } of [
  { when: 'once kept', waits: true },
  { when: 'before the server answers', waits: false },
  { when: 'and redone before the server answers', waits: false, before: 'redo' },
]) {
  test(`a plot undone ${when} is given back at its size, the same after a reload`, async ({
    page,
  }) => {
    const id = await openOwn(page);
    await box(page, await at(page, -160, -60));
    await savedChanges(page);
    // The server has written it, the page is told once it was undone
    let written: () => void = () => undefined;
    let answer: () => void = () => undefined;
    const wrote = new Promise<void>((done) => (written = done));
    const answered = new Promise<void>((done) => (answer = done));

    if (!waits) {
      await page.route('**/v1/blocks', async (route) => {
        const response = await route.fetch();
        written();
        await answered;
        await route.fulfill({ response });
      });
    }

    await start(page);
    await page.keyboard.type('plot(x)');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    const size = async (): Promise<unknown> => {
      const brick = (await linesOf(id))[0]?.blocks?.[0]?.brick;
      return page.evaluate(
        (key) => {
          const { __board } = window as unknown as {
            __board?: {
              fieldsOf: (key: string) => { width: number; height: number } | undefined;
            };
          };
          const fields = __board?.fieldsOf(key);
          return fields && [fields.width, fields.height];
        },
        `#${String(brick)}`,
      );
    };

    if (waits) {
      await expect.poll(size).toEqual([320, 220]);
    } else {
      await wrote;
    }

    // Twice, back and forth
    for (let turn = 0; turn < 2; turn += 1) {
      await page.keyboard.press('Control+z');

      if (turn > 0 || before === 'undo') {
        answer();
        await expect.poll(async () => (await linesOf(id)).length).toBe(0);
      }

      await page.keyboard.press('Control+y');
      answer();
      await expect.poll(size).toEqual([320, 220]);
    }

    await savedChanges(page);
    await page.reload();
    await expect.poll(size).toEqual([320, 220]);
  });
}

test('a box moved while the server writes its formula keeps the size its result needs', async ({
  page,
}) => {
  const id = await openOwn(page);
  const middle = await at(page, -160, 0);
  await box(page, middle);
  await savedChanges(page);
  // The server has written the formula, the page does not know it yet
  let written: () => void = () => undefined;
  let answer: () => void = () => undefined;
  const wrote = new Promise<void>((done) => (written = done));
  const answered = new Promise<void>((done) => (answer = done));
  await page.route('**/v1/blocks', async (route) => {
    const response = await route.fetch();
    written();
    await answered;
    await route.fulfill({ response });
  });
  await start(page);
  await page.keyboard.type('f(x) = x^3 + 12*x^2 + 144*x + 1728');
  await page.keyboard.press('Enter');
  await wrote;
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.down();
  await page.mouse.move(middle.x + 20, middle.y + 90, { steps: 6 });
  await page.mouse.up();
  // Time for the box moved to be sent, if it did not wait for the answer
  await page.waitForTimeout(500);
  answer();
  await savedChanges(page);
  await expect.poll(given(id)).toEqual(['Function of x']);

  const brick = (await linesOf(id))[0]?.blocks?.[0]?.brick;
  const kept = () =>
    page.evaluate(
      (key) =>
        (
          window as unknown as {
            __board?: { fieldsOf: (key: string) => { width: number; y: number } | undefined };
          }
        ).__board?.fieldsOf(key),
      `#${String(brick)}`,
    );
  const before = await kept();
  expect(before?.width).toBeGreaterThan(200);
  await page.reload();
  await expect.poll(kept).toMatchObject({ width: before?.width, y: before?.y });
});

test('the letters of a plot are values at once, whose sliders move its curve', async ({ page }) => {
  const id = await openOwn(page);
  await box(page, await at(page, 60, -60));
  await start(page);
  await page.keyboard.type('plot(a sin(b x))');
  await page.keyboard.press('Enter');
  await expect.poll(names(id)).toEqual(expect.arrayContaining(['a', 'b']));

  const slider = page.getByRole('group', { name: 'Slider of a' }).getByRole('slider');
  await expect(slider).toBeVisible();
  await expect(page.getByRole('group', { name: 'Slider of b' })).toBeVisible();
  const held = await slider.elementHandle();
  const value = async () => (await linesOf(id)).find((line) => line.line === 'a')?.input;
  expect(await value()).toBe('1');

  // Keys pressed faster than they are saved each go on from the last
  const b = page.getByRole('group', { name: 'Slider of b' }).getByRole('slider');
  const from = Number(await b.inputValue());
  const step = Number(await b.getAttribute('step'));
  await b.focus();

  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('ArrowRight');
  }

  const saved = async () =>
    Number((await linesOf(id)).find((line) => line.line === 'b')?.input?.replace(',', '.'));
  await expect.poll(saved).toBeCloseTo(from + 6 * step, 6);

  // The curve follows the hand before anything is saved
  const place = await slider.boundingBox();
  const clip = { x: (place?.x ?? 0) - 90, y: (place?.y ?? 0) - 300, width: 320, height: 220 };
  const seen = async (): Promise<string> => (await page.screenshot({ clip })).toString('base64');
  const before = await seen();
  const y = (place?.y ?? 0) + (place?.height ?? 0) / 2;
  await page.mouse.move((place?.x ?? 0) + (place?.width ?? 0) / 2, y);
  await page.mouse.down();
  await page.mouse.move((place?.x ?? 0) + (place?.width ?? 0) * 0.2, y, { steps: 6 });
  await expect.poll(seen).not.toBe(before);
  expect(await value()).toBe('1');
  await page.mouse.up();
  await expect.poll(async () => Number(await value())).toBeLessThan(0.7);

  // The board read meanwhile may have named the plot by its number: its sliders are the same ones
  expect(await held.evaluate((element) => element.isConnected)).toBe(true);

  // One step back for the drag, then one for the formula and its letters
  await page.keyboard.press('Control+z');
  await expect.poll(value).toBe('1');
});

test('a plot is entered: the wheel zooms its axes, a drag pans them, its curve is read', async ({
  page,
}) => {
  const id = await openOwn(page);
  const corner = await at(page, -160, -100);
  await box(page, corner);
  await start(page);
  await page.keyboard.type('plot(2x, x = 0..10)');
  // Its curve is seen as it is typed
  await expect(page.getByRole('img', { name: 'Its curve' })).toBeVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await savedChanges(page);
  const kept = async () => (await linesOf(id)).find((line) => line.formula !== undefined)?.view;
  expect(await kept()).toBeUndefined();

  // The server's answer follows the save: a block is entered once its curve is on it
  const line = { x: corner.x + 100, y: corner.y + 40, width: 120, height: 120 };
  const blue = async () => {
    const read = await pixelsOf(page, line);
    let found = 0;

    for (let x = 0; x < line.width; x++) {
      for (let y = 0; y < line.height; y++) {
        const [red = 0, , most = 0] = read(x, y);
        found += most - red > 100 ? 1 : 0;
      }
    }

    return found;
  };
  await expect.poll(blue).toBeGreaterThan(100);

  await page.mouse.dblclick(corner.x + 60, corner.y + 60);
  const entered = page.getByRole('application', { name: /^Plot/u });
  await expect(entered).toBeVisible();
  const room = await entered.boundingBox();
  const middle = {
    x: (room?.x ?? 0) + (room?.width ?? 0) / 2,
    y: (room?.y ?? 0) + (room?.height ?? 0) / 2,
  };
  await page.mouse.move(middle.x, middle.y);
  // At the middle of 0 to 10, twice as much
  const read = async (): Promise<number[]> =>
    ((await entered.getByRole('status').textContent()) ?? '')
      .split(';')
      .map((one) => Number(one.trim().replace(',', '.').replace('\u2212', '-')));
  const [x = 0, y = 0] = await read();
  expect(x).toBeCloseTo(5, 0);
  expect(y).toBeCloseTo(2 * x, 1);

  // Nearer, the place under the pointer still, then drawn to the right: smaller values
  await page.mouse.wheel(0, -400);
  await expect(entered.getByRole('button', { name: 'Reset the view' })).toBeVisible();
  await page.mouse.down();
  await page.mouse.move(middle.x + 80, middle.y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await read())[0]).toBeCloseTo(x, 0);
  expect(await kept()).toBeUndefined();
  await page.keyboard.press('Escape');
  await expect(entered).toBeHidden();
  await expect.poll(async () => ((await kept()) ?? [0, 10])[1]).toBeLessThan(9);

  // Kept with the block, and one step of the history
  await page.keyboard.press('Control+z');
  await expect.poll(kept).toBeUndefined();
  await page.keyboard.press('Control+y');
  await expect.poll(kept).toBeDefined();

  // Its own range again
  await page.mouse.dblclick(middle.x, middle.y);
  await entered.getByRole('button', { name: 'Reset the view' }).click();
  await expect.poll(kept).toBeUndefined();
});

test('bars and a pie are drawn of a list, a bar read by its name, and a list offers its histogram', async ({
  page,
}) => {
  const id = await openOwn(page);
  const corner = await at(page, -160, -100);
  await box(page, corner);
  await start(page);
  await page.keyboard.type('bars([Red; Green]; [3; 5])');
  await expect(page.getByRole('img', { name: 'Its curve' })).toContainText('Green');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await savedChanges(page);

  // How many points around a place have a colour
  const count = async (color: number, clip: Point & { width: number; height: number }) => {
    const read = await pixelsOf(page, clip);
    let found = 0;

    for (let x = 0; x < clip.width; x++) {
      for (let y = 0; y < clip.height; y++) {
        found += distance(read(x, y), rgb(color)) < 12 ? 1 : 0;
      }
    }

    return found;
  };
  // The block grew to 320 by 220: the second bar is at its right, filled with a paler blue
  const bar = { x: corner.x + 215, y: corner.y + 90, width: 30, height: 60 };
  await expect.poll(() => count(0xbdccf2, bar)).toBeGreaterThan(1500);

  await page.mouse.dblclick(bar.x + 15, bar.y + 30);
  const entered = page.getByRole('application', { name: /^Plot/u });
  await expect(entered).toBeVisible();
  await page.mouse.move(bar.x + 16, bar.y + 32);
  await expect(entered.getByRole('status')).toHaveText('Green ; 5');
  await page.keyboard.press('Escape');
  await expect(entered).toBeHidden();
  await page.keyboard.press('Escape');

  // The same as a pie: full of its two colours, and nothing in it to zoom
  const beside = await at(page, 200, -100);
  await box(page, beside);
  await start(page);
  await page.keyboard.type('pie([Red; Green]; [3; 1])');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await savedChanges(page);
  // Within the disc, which leaves room for its names around
  const right = { x: beside.x + 140, y: beside.y + 80, width: 30, height: 40 };
  await expect.poll(() => count(0x3366d6, right)).toBeGreaterThan(1000);
  await page.mouse.dblclick(right.x + 10, right.y + 20);
  await expect(entered).toBeHidden();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  // Five values or more offer their histogram, a block beside
  await box(page, await at(page, -160, 170));
  await start(page);
  await page.keyboard.type('[1; 2; 2; 3; 9]');
  await page.keyboard.press('Enter');
  await page
    .getByRole('toolbar', { name: 'Next steps' })
    .getByRole('button', { name: 'Histogram' })
    .click();
  await expect
    .poll(async () => (await linesOf(id)).some((line) => line.formula?.startsWith('histogram(')))
    .toBe(true);
});

test('a sample keeps its values until it is drawn again, one step of the history', async ({
  page,
}) => {
  const id = await openOwn(page);
  await box(page, await at(page, -160, -60));
  await start(page);
  await page.keyboard.type('sample(normal(0; 1); 100)');
  await page.keyboard.press('Enter');
  const shown = async () => (await given(id)())[0];
  await expect.poll(shown).toMatch(/100 values/u);
  const first = await shown();
  await page
    .getByRole('toolbar', { name: 'Next steps' })
    .getByRole('button', { name: 'Draw again' })
    .click();
  await expect.poll(shown).not.toBe(first);
  await savedChanges(page);
  await page.keyboard.press('Control+z');
  await expect.poll(shown).toBe(first);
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

  // The lowest of the four, with nothing under it, once its value is kept: a line is saved apart from the board
  const lowest = () =>
    query<{ id: number; x: number; y: number; width: number; height: number }>(
      "SELECT id, x, y, width, height FROM brick WHERE text LIKE '%0.001325%'",
      [],
    );
  await expect.poll(async () => (await lowest()).length).toBe(1);
  const [brick] = await lowest();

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

test('an equation draws its circle, round and read on it, and a region is seen while it is typed', async ({
  page,
}) => {
  await openOwn(page);
  const corner = await at(page, -160, -100);
  await box(page, corner);
  await start(page);
  await page.keyboard.type('plot(y < x^2)');
  await expect(page.getByRole('img', { name: 'Its curve' })).toBeVisible();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('= plot(x^2 + y^2 = 4)');
  await expect(page.getByRole('img', { name: 'Its curve' })).toBeVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await savedChanges(page);

  // How many blue points a square has: the circle, about 180 wide, is in the middle of a block of 320 by 220
  const blue = async (x: number, y: number) => {
    const read = await pixelsOf(page, { x: corner.x + x, y: corner.y + y, width: 30, height: 30 });
    let found = 0;

    for (let i = 0; i < 900; i++) {
      const [red = 0, , most = 0] = read(i % 30, Math.floor(i / 30));
      found += most - red > 100 ? 1 : 0;
    }

    return found;
  };
  const entered = page.getByRole('application', { name: /^Plot/u });
  await expect.poll(async () => (await blue(20, 70)) + (await blue(30, 70))).toBeGreaterThan(20);
  await page.mouse.dblclick(corner.x + 120, corner.y + 85);
  await expect(entered).toBeVisible();
  const room = await entered.boundingBox();
  const place = (across: number, up: number): [number, number] => [
    (room?.x ?? 0) + (room?.width ?? 0) * across,
    (room?.y ?? 0) + (room?.height ?? 0) * up,
  ];
  // Anywhere beside it, its nearest point is read: two from the centre
  const far = async (): Promise<number> => {
    const text = (await entered.getByRole('status').textContent()) ?? '';
    return Math.hypot(
      ...text.split(' ; ').map((one) => Number(one.replace(',', '.').replace('−', '-'))),
    );
  };

  for (const [across, up] of [
    [0.9, 0.5],
    [0.6, 0.2],
    [0.3, 0.7],
  ] as const) {
    await page.mouse.move(...place(across, up));
    await expect.poll(far).toBeCloseTo(2, 1);
  }
});

test('an equation is solved exactly, and its answer goes on by its buttons', async ({ page }) => {
  await openOwn(page);
  await box(page, await at(page, -160, -100));
  await start(page);
  await page.keyboard.type('derive(x^3 - 3x; x)');
  await expect(page.locator('.block-result')).toHaveText('3x² - 3');
  await page.keyboard.press('Enter');
  await savedChanges(page);

  // Where it is zero, in a block of its own
  const steps = page.getByRole('toolbar', { name: 'Next steps' });
  await steps.getByRole('button', { name: 'Roots' }).click();
  await savedChanges(page);
  const answers = async (): Promise<string[]> => {
    const read = await page.request.get('/v1/variables');
    const { variables } = (await read.json()) as { variables: { result?: { text?: string } }[] };
    return variables.flatMap(({ result }) => result?.text ?? []);
  };
  await expect.poll(answers).toContain('x = -1 or x = 1');

  // A number known exactly is told both ways while it is typed
  await page.keyboard.press('Escape');
  await box(page, await at(page, -160, 60));
  await start(page);
  await page.keyboard.type('sqrt(8)');
  await expect(page.locator('.block-result')).toHaveText(/2√2 ≈ 2[.,]828/u);
});

test('complex numbers are kept: a root of -4, and the two solutions of an equation', async ({
  page,
}) => {
  const id = await openOwn(page);
  await box(page, await at(page, -160, -100));
  await start(page);
  await page.keyboard.type('sqrt(-4)');
  await expect(result(page)).toHaveText('2i');
  await page.keyboard.press('Enter');
  await savedChanges(page);
  await page.keyboard.press('Escape');
  await box(page, await at(page, -160, 60));
  await start(page);
  await page.keyboard.type('solve(x^2 = -1; x)');
  await expect(result(page)).toHaveText('x = -i or x = i');
  await page.keyboard.press('Enter');
  await savedChanges(page);

  const kept = ['2i', 'x = -i or x = i'];
  await expect.poll(given(id)).toEqual(kept);
  await page.reload();
  await expect(drawn(page, 'x equals minus i or x equals i')).toBeVisible();
  expect(await given(id)()).toEqual(kept);
});
