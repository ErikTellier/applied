// The field where formulas are typed, with real keys and presses (docs/specs/formulas-for-people.md, step 1):
// - its list is wholly seen wherever the field is, checked by what is at its corners on the screen;
// - Tab takes a name, Enter ends the formula unless the arrows chose a row; a function says its values;
// - no error while typing, then the wrong name's likely one is proposed;
// - nothing typed is lost: a press elsewhere, a reload, Escape then Ctrl+Z;
// - "=" and F2 on the object selected, Enter to the line below;
// - Manning, Darcy and Bernoulli typed in one go, on a page and in a block.
// Each test deletes the page it made, and its lines with it.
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

let made: number | undefined;

async function newPage(title: string, lines: readonly string[], kind?: string): Promise<number> {
  const page = await api<{ id: number }>('POST', '/v1/pages', { section: 1, title, kind });
  made = page.id;

  if (lines.length > 0) {
    await api('POST', '/v1/variables', {
      variables: lines.map((text) => ({ home: page.id, text })),
    });
  }

  return page.id;
}

test.afterEach(async () => {
  if (made !== undefined) {
    await api('DELETE', `/v1/pages/${String(made)}`);
    made = undefined;
  }
});

interface Line {
  name: string;
  line?: string;
  home?: number;
  formula?: string;
  input?: string;
  result?: { text?: string; error?: string; unfinished?: boolean };
}

const lineOf = (id: number, name: string) => async (): Promise<Line | undefined> =>
  (await api<{ variables: Line[] }>('GET', '/v1/variables')).variables.find(
    (line) => line.home === id && (line.line ?? line.name) === name,
  );

const gives = (id: number, name: string) => async (): Promise<string | undefined> => {
  const result = (await lineOf(id, name)())?.result;
  return result?.error ?? result?.text;
};

async function openLines(page: Page, id: number): Promise<void> {
  await page.goto(`/?page=${String(id)}&stats`);
  await expect(page.getByTestId('variables-page')).toBeVisible();
}

async function openBoard(page: Page, id: number): Promise<void> {
  await page.goto(`/?page=${String(id)}&stats`);
  await expect(page.locator('canvas').first()).toBeVisible();
  await page.waitForFunction(() => '__board' in window);
  await expect(page.getByRole('complementary', { name: 'Inspector' })).toBeVisible();
}

const cell = (page: Page, line: string, column: string): Locator =>
  page.locator(
    `tr[data-line="${line}"] [data-${column === 'result' ? 'part' : 'column'}="${column}"]`,
  );
const list = (page: Page): Locator => page.locator('.vp-proposals');
const rows = (page: Page): Locator => list(page).getByRole('option');

// The list is in the window, and it is what is at each of its corners: nothing cuts or covers it
async function seenWhole(page: Page): Promise<void> {
  await expect(list(page)).toBeVisible();
  await expect
    .poll(() =>
      list(page).evaluate((box) => {
        const { left, top, right, bottom } = box.getBoundingClientRect();
        return (
          left >= 0 &&
          top >= 0 &&
          right <= innerWidth &&
          bottom <= innerHeight &&
          [
            [left + 8, top + 8],
            [right - 8, top + 8],
            [left + 8, bottom - 8],
            [right - 8, bottom - 8],
          ].every(([x = 0, y = 0]) => box.contains(document.elementFromPoint(x, y)))
        );
      }),
    )
    .toBe(true);
}

// A point of the board, from its top left corner
async function at(page: Page, dx: number, dy: number): Promise<{ x: number; y: number }> {
  const box = await page.locator('canvas').first().boundingBox();
  return { x: (box?.x ?? 0) + dx, y: (box?.y ?? 0) + dy };
}

// A free text started there, "=" typed in it
async function startBlock(page: Page, x: number, y: number): Promise<void> {
  await page.keyboard.press('t');
  await page.mouse.click(x, y);
  await expect(page.locator('textarea.brick-text-field')).toBeFocused();
  await page.keyboard.type('=');
  await expect(page.locator('.block-editor')).toBeVisible();
}

const editor = (page: Page): Locator => page.getByRole('combobox', { name: 'Value or formula' });

const TWENTY = Array.from({ length: 20 }, (_, n) => `length${String(n + 1)} = ${String(n + 1)} m`);

test('on a page, the list is never cut, down to a small window', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  const id = await newPage('List', TWENTY, 'variables');
  await openLines(page, id);

  for (const name of ['length1', 'length20']) {
    await cell(page, name, 'value').click();
    await page.keyboard.type('= len');
    await expect(rows(page).first()).toHaveText(/length/u);
    await seenWhole(page);
    await page.keyboard.press('Escape');
    await expect(list(page)).toBeHidden();
    await page.keyboard.press('Escape');
  }

  await page.getByTestId('add-line').first().click();
  await page.keyboard.type('total = len');
  await seenWhole(page);
  // Eight rows, the others scrolled to
  const box = await list(page).boundingBox();
  expect(box?.height).toBeLessThan(8 * 28 + 20);

  // It closes with the field
  await page.getByRole('button', { name: 'Check this page' }).focus();
  await expect(list(page)).toBeHidden();
  await expect(page.getByTestId('add-line').first()).toHaveValue('total = len');
});

test('in a block, the list is seen whole at each corner of the window', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  const id = await newPage('Corners', TWENTY);
  await openBoard(page, id);
  const box = await page.locator('canvas').first().boundingBox();
  const { width = 0, height = 0 } = box ?? {};

  for (const [dx, dy] of [
    [20, 40],
    [width - 60, 40],
    [20, height - 170],
    [width - 60, height - 170],
  ] as const) {
    const { x, y } = await at(page, dx, dy);
    await startBlock(page, x, y);
    await page.keyboard.type(' len');
    await seenWhole(page);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.locator('.block-editor')).toBeHidden();
  }
});

test('Tab takes a name and a function, Enter ends the formula and goes below', async ({ page }) => {
  const id = await newPage(
    'Keys',
    ['Width = 12', 'Height = 3', 'Area = 0', 'Last = 1'],
    'variables',
  );
  await openLines(page, id);
  await cell(page, 'Area', 'value').click();

  // At "=", the page's own names; a function comes with its brackets, and says its values
  await page.keyboard.type('=');
  await expect(rows(page)).toHaveCount(3);
  await page.keyboard.type('rou');
  await page.keyboard.press('Tab');
  const field = cell(page, 'Area', 'value').getByRole('combobox');
  await expect(field).toHaveValue('=round()');
  await expect(page.getByTestId('signature')).toHaveText('round(value; digits)');
  await expect(page.getByTestId('signature').locator('b')).toHaveText('value');
  await page.keyboard.type('wid');
  await page.keyboard.press('Tab');
  await page.keyboard.type(' * hei');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(field).toHaveValue('=round(Width * Height)');
  await page.keyboard.type('; ');
  await expect(page.getByTestId('signature').locator('b')).toHaveText('digits');
  await page.keyboard.type('0');
  await expect(cell(page, 'Area', 'result')).toHaveText('36');

  // The bracket forgotten is added, and the cell below is next
  await page.keyboard.press('Delete');
  await expect(field).toHaveValue('=round(Width * Height; 0');
  await page.keyboard.press('Enter');
  await expect.poll(gives(id, 'Area')).toBe('36');
  await expect(cell(page, 'Last', 'value')).toHaveAttribute('data-cursor', 'true');

  // Enter with the list open and nothing chosen keeps what is typed
  await page.keyboard.type('= Wid');
  await expect(list(page)).toBeVisible();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await lineOf(id, 'Last')())?.formula).toBe('Wid');
});

test('an error waits for a pause, and the name meant is one press away', async ({ page }) => {
  const id = await newPage('Faults', ['Cables = 12', 'Half = 0'], 'variables');
  await openLines(page, id);
  await cell(page, 'Half', 'value').click();
  await page.keyboard.type('= Cabels / 2');
  const result = cell(page, 'Half', 'result');
  await page.waitForTimeout(400);
  await expect(result).toHaveCount(0);
  await expect(result).toContainText('Cabels');
  await expect(rows(page)).toHaveText(/Cables.*instead of Cabels/u);
  await rows(page).first().click();
  await expect(cell(page, 'Half', 'value').getByRole('combobox')).toHaveValue('= Cables / 2');
  await expect(result).toHaveText('6');
  await page.keyboard.press('Enter');
  await expect.poll(gives(id, 'Half')).toBe('6');

  // Half typed, it is left blank, then kept, in grey
  await cell(page, 'Half', 'value').click();
  await page.keyboard.type('= Cables *');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('= Cables * ');
  await page.keyboard.press('Enter');
  await expect(result).toHaveText('To finish');
  await expect(result.locator('.vp-error')).toHaveCount(0);
});

test('what is typed in a page is never lost', async ({ page }) => {
  const id = await newPage('Kept', ['A = 12', 'B = 1', 'C = 2'], 'variables');
  await openLines(page, id);

  // A press on another cell keeps it
  await cell(page, 'B', 'value').click();
  await page.keyboard.type('= A * 3');
  await cell(page, 'C', 'note').click();
  await expect.poll(gives(id, 'B')).toBe('36');
  await expect(cell(page, 'C', 'note')).toHaveAttribute('data-cursor', 'true');

  // Escape gives it up, Ctrl+Z right after gives it back
  await cell(page, 'C', 'value').click();
  await page.keyboard.type('= A + 5');
  await page.keyboard.press('Escape');
  await expect(cell(page, 'C', 'value')).toHaveText('2');
  await page.keyboard.press('Control+z');
  await expect(cell(page, 'C', 'value').getByRole('combobox')).toHaveValue('= A + 5');
  await page.keyboard.press('Enter');
  await expect.poll(gives(id, 'C')).toBe('17');

  // A reload keeps the cell typed in, and what the field that adds a line holds
  await page.getByTestId('add-line').first().click();
  await page.keyboard.type('D = A + 1');
  await cell(page, 'C', 'value').dblclick();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('= A * 2');
  await page.reload();
  await expect(page.getByTestId('variables-page')).toBeVisible();
  await expect.poll(gives(id, 'C')).toBe('24');
  await expect(page.getByTestId('add-line').first()).toHaveValue('D = A + 1');
});

test('what is typed in a block is never lost', async ({ page }) => {
  const id = await newPage('Kept blocks', []);
  await openBoard(page, id);
  const first = await at(page, 400, 200);
  await startBlock(page, first.x, first.y);
  await page.keyboard.type(' Area = 12*3');
  await expect(page.locator('.block-result')).toHaveText('36');
  const aside = await at(page, 400, 480);
  await page.mouse.click(aside.x, aside.y);
  await expect.poll(gives(id, 'Area')).toBe('36');

  // Given up by Escape, it comes back with Ctrl+Z, though its free text went with it
  const second = await at(page, 400, 330);
  await startBlock(page, second.x, second.y);
  await page.keyboard.type(' Area / 4');
  await page.keyboard.press('Escape');
  await expect(page.locator('.block-editor')).toBeHidden();
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith('/changes') &&
      (response.request().postData() ?? '').includes('"op":"create"'),
  );
  await page.keyboard.press('Control+z');
  await expect(editor(page)).toHaveValue('= Area / 4');
  await expect(editor(page)).toBeFocused();

  // The page reloaded in the middle: kept, even unfinished
  await saved;
  await page.keyboard.type(' +');
  await page.reload();
  await expect.poll(async () => (await lineOf(id, 'Block 1')())?.result?.unfinished).toBe(true);
});

test('"=" and F2 on the object selected start its formula and change it', async ({ page }) => {
  const id = await newPage('Keys on the board', []);
  await openBoard(page, id);
  const { x, y } = await at(page, 400, 200);
  await page.keyboard.press('r');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 200, y + 100, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await page.keyboard.press('=');
  await expect(editor(page)).toBeFocused();
  await expect(editor(page)).toHaveValue('=');
  await page.keyboard.type('6*7');
  await page.keyboard.press('Enter');
  await expect.poll(gives(id, 'Block 1')).toBe('42');

  // As it was typed while the page waits for the answer the server just gave (the next test), else as it is written
  await page.keyboard.press('F2');
  await expect(editor(page)).toHaveValue(/^= ?6 ?\* ?7$/);
  await page.keyboard.press('End');
  await page.keyboard.type('+1');
  await page.keyboard.press('Enter');
  await expect.poll(gives(id, 'Block 1')).toBe('43');
});

test('F2 right after Enter opens the formula, before the server has answered', async ({ page }) => {
  const id = await newPage('Keys in a hurry', []);
  await openBoard(page, id);
  await page.route('**/v1/blocks', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  const { x, y } = await at(page, 400, 200);
  await page.keyboard.press('r');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 200, y + 100, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await page.keyboard.press('=');
  await page.keyboard.type('6*7');
  await page.keyboard.press('Enter');
  await page.keyboard.press('F2');
  await expect(editor(page)).toHaveValue(/^= ?6 ?\* ?7$/u);
  await page.keyboard.press('End');
  await page.keyboard.type('+1');
  await page.keyboard.press('Enter');
  await expect.poll(gives(id, 'Block 1')).toBe('43');
});

test('the formulas of a course are typed in one go', async ({ page }) => {
  const id = await newPage(
    'Course',
    ['n = 0.03', 'A = 12', 'R_h = 1.4', 'S = 0.002', 'V = 2', 'g = 9.81', 'z = 3'],
    'variables',
  );
  await openLines(page, id);
  const field = page.getByTestId('add-line').first();
  await field.click();

  for (const line of [
    'Q = 1/n A R_h^(2/3) S^(1/2)',
    'H = z + V^2/2g',
    'mean = MOYENNE(A; z)',
    'most = max(2; 3',
  ]) {
    await page.keyboard.type(line);
    await page.keyboard.press('Enter');
    await expect(field).toHaveValue('');
  }

  await expect(cell(page, 'Q', 'result')).toHaveText('22.39');
  await expect(cell(page, 'H', 'result')).toHaveText('3.204');
  await expect(cell(page, 'mean', 'result')).toHaveText('7.5');
  await expect(cell(page, 'most', 'result')).toHaveText('3');
});

test.describe('on a French PC', () => {
  test.use({ locale: 'fr-FR' });

  test('a comma is a decimal sign everywhere', async ({ page }) => {
    const id = await newPage('Virgule', ['x = 1'], 'variables');
    await openLines(page, id);
    await cell(page, 'x', 'value').click();
    await page.keyboard.type('= max(2,5; 1) * 4');
    await page.keyboard.press('Enter');
    await expect.poll(gives(id, 'x')).toBe('10');
  });
});
