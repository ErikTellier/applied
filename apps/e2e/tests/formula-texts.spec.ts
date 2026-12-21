// The formulas among the words of a text (docs/specs/formulas-for-people.md, step 5, use case 5), with the real keyboard and
// mouse:
// - Alt+= puts one where the caret is and the sentence goes on after it; it calculates, follows what it
//   reads, and is the same after a reload;
// - it is one piece: Backspace deletes it whole, the text's own Ctrl+Z gives it back, the board's takes back the whole text
//   and the line with it;
// - pressed, or Alt+= beside it, it is written again, the same line; Escape leaves it as it was;
// - copied, it is what was typed for another app, and the same formula for a text of this one;
// - the inspector shows its formula, its result or both, or leaves it only written;
// - a letter nobody has made leaves it only written, with no box to fill; a press on a value writes it;
// - a text closed by a press elsewhere while a formula is typed keeps it.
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

async function openOwn(page: Page): Promise<number> {
  const { id } = await api<{ id: number }>('POST', '/v1/pages', { section: 1, title: 'Words' });
  made = id;
  await page.goto(`/?page=${String(id)}&stats`);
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
  written?: boolean;
  result?: { text?: string; error?: string };
  texts?: { brick: number; run: number; shown: number }[];
}

// The lines of the page, each "name: what it gives"
const told = (id: number) => async (): Promise<string[]> => {
  const { variables } = await api<{ variables: Line[] }>('GET', '/v1/variables');
  return variables
    .filter((line) => line.home === id)
    .map(
      ({ title, line, result, written }) =>
        `${title ?? line ?? ''}: ${written ? 'written' : (result?.error ?? result?.text ?? '')}`,
    );
};

interface Point {
  x: number;
  y: number;
}

// A point of the board, from its middle
async function at(page: Page, dx: number, dy: number): Promise<Point> {
  const box = await page.locator('canvas').first().boundingBox();
  return { x: (box?.x ?? 0) + (box?.width ?? 0) / 2 + dx, y: (box?.y ?? 0) + 200 + dy };
}

const field = (page: Page) => page.locator('.brick-text-field');
const editor = (page: Page) => page.locator('.block-editor');
const formula = (page: Page) => page.getByRole('combobox', { name: 'Value or formula' });
const runs = (page: Page) => field(page).locator('.text-run');
// The formulas as the board draws them, its text closed, by what a reader is told
const drawn = (page: Page, words: RegExp | string) =>
  page.locator('.brick-text').getByRole('img', { name: words });

// A rectangle drawn around a point, its text open
async function box(page: Page, middle: Point, wide = 180): Promise<void> {
  await page.keyboard.press('r');
  await page.mouse.move(middle.x - wide, middle.y - 50);
  await page.mouse.down();
  await page.mouse.move(middle.x + wide, middle.y + 50, { steps: 4 });
  await page.mouse.up();
  await page.mouse.dblclick(middle.x, middle.y);
  await expect(field(page)).toBeFocused();
}

// A formula typed where the caret is, ended
async function insert(page: Page, typed: string): Promise<void> {
  const before = await runs(page).count();
  await page.keyboard.press('Alt+=');
  await expect(formula(page)).toBeFocused();
  await page.keyboard.type(typed);
  await page.keyboard.press('Enter');
  await expect(editor(page)).toBeHidden();
  await expect(field(page)).toBeFocused();
  await expect(runs(page)).toHaveCount(before + 1);
}

async function close(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(field(page)).toBeHidden();
}

// The text of the object selected, its formulas as they were typed
const words = (page: Page) => (): Promise<string> =>
  page.evaluate(() => {
    const { __board: board, __selection: selection } = window as unknown as {
      __board: { fieldsOf: (key: string) => { text: string } | undefined };
      __selection: { selected: Iterable<string> };
    };
    const [key = ''] = selection.selected;
    return (board.fieldsOf(key)?.text ?? '').replace(
      /\u{E006}[^\u{E005}]*\u{E005}([^\u{E007}]*)\u{E007}/gu,
      '[$1]',
    );
  });

test('a formula typed in a sentence calculates there, and follows what it reads', async ({
  page,
}) => {
  const id = await openOwn(page);
  const value = await at(page, -200, 220);
  await box(page, value, 50);
  await page.keyboard.type('V = 3 m/s');
  await close(page);
  await box(page, await at(page, 0, 40));
  await page.keyboard.type('With ');
  await insert(page, 'S = 2 m^2');
  await page.keyboard.type(', it gives ');
  await page.keyboard.press('Alt+=');
  // Typed at once, before the editor's code may be there
  await page.keyboard.type('Q = S * ');
  await expect(formula(page)).toHaveValue('= Q = S * ');
  // The value of a box is read by a press on it, as in a box
  await page.mouse.click(value.x, value.y);
  await expect(formula(page)).toHaveValue(/S \* \W*V\W*$/);
  await expect(editor(page).locator('.block-result')).toHaveText('6');
  await page.keyboard.press('Enter');
  await expect(runs(page)).toHaveCount(2);
  await page.keyboard.type('.');
  await expect.poll(words(page)).toBe('With [S = 2 m²], it gives [Q = S * V = 6 m³/s].');
  await close(page);
  await expect(drawn(page, /^Q equals S times V equals 6/)).toBeVisible();
  await expect.poll(told(id)).toEqual(expect.arrayContaining(['S: 2 m²', 'Q: 6 m³/s']));

  await page.mouse.click(value.x, value.y);
  await page.keyboard.press('Enter');
  await expect(field(page)).toBeFocused();
  // Its title stays, its value alone is selected
  await page.keyboard.type('5 m/s');
  await close(page);
  await expect(drawn(page, /^Q equals S times V equals 10/)).toBeVisible();

  await page.reload();
  await expect(drawn(page, /^Q equals S times V equals 10/)).toBeVisible();
});

test('it is deleted whole, given back, and goes with its text', async ({ page }) => {
  const id = await openOwn(page);
  await box(page, await at(page, 0, 0));
  await page.keyboard.type('Here ');
  await insert(page, 'S = 2 m');
  await expect.poll(told(id)).toEqual(['S: 2 m']);
  await page.keyboard.press('Backspace');
  await expect(runs(page)).toHaveCount(0);
  await expect.poll(words(page)).toBe('Here ');
  await expect.poll(told(id)).toEqual([]);
  await page.keyboard.press('Control+z');
  await expect(runs(page)).toHaveCount(1);
  await expect.poll(told(id)).toEqual(['S: 2 m']);
  // The caret goes over it as over a letter, and a line may start after it
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('a');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await page.keyboard.type('next');
  await expect.poll(words(page)).toBe('Here a[S = 2 m]\nnext');
  await close(page);
  await page.keyboard.press('Delete');
  await expect.poll(told(id)).toEqual([]);
  await page.keyboard.press('Control+z');
  await expect.poll(told(id)).toEqual(['S: 2 m']);
  await expect(drawn(page, 'S equals 2 m')).toBeVisible();
});

test('pressed it is written again, the same line, and Escape leaves it', async ({ page }) => {
  const id = await openOwn(page);
  await box(page, await at(page, 0, 0));
  await insert(page, 'S = 2 m');
  await page.keyboard.type(' wide');
  await close(page);
  await page.keyboard.press('Enter');
  await runs(page).click();
  await expect(formula(page)).toHaveValue('= S = 2 m');
  await page.keyboard.press('End');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Escape');
  await expect(editor(page)).toBeHidden();
  await expect(field(page)).toBeFocused();
  await expect.poll(words(page)).toBe('[S = 2 m] wide');

  // The caret is after it
  await page.keyboard.press('Alt+=');
  await expect(formula(page)).toHaveValue('= S = 2 m');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('= S = 7 m');
  await page.keyboard.press('Enter');
  await expect.poll(words(page)).toBe('[S = 7 m] wide');
  await expect.poll(told(id)).toEqual(['S: 7 m']);
});

test('copied it is what was typed, and the same formula in another text', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const id = await openOwn(page);
  await box(page, await at(page, 0, 0));
  await page.keyboard.type('So ');
  await insert(page, 'S = 2 m');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('So S = 2 m');
  await close(page);
  await box(page, await at(page, 0, 200));
  await page.keyboard.type('Again: ');
  await page.keyboard.press('Control+v');
  await expect(runs(page)).toHaveCount(1);
  await expect.poll(words(page)).toBe('Again: So [S = 2 m]');
  await expect.poll(told(id)).toEqual(['S: 2 m']);
});

test('the inspector shows the formula, its result or both, or leaves it written', async ({
  page,
}) => {
  const id = await openOwn(page);
  await box(page, await at(page, 0, 0));
  await page.keyboard.type('It is ');
  await insert(page, '2 m * 3');
  await close(page);
  await expect.poll(words(page)).toBe('It is [2 m * 3 = 6 m]');
  const section = page.getByRole('region', { name: 'Formula in the text' });
  await section.getByRole('switch', { name: 'Formula' }).click();
  await expect.poll(words(page)).toBe('It is [6 m]');
  await expect(section.getByRole('switch', { name: 'Formula' })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  await page.keyboard.press('Control+z');
  await expect.poll(words(page)).toBe('It is [2 m * 3 = 6 m]');
  await section.getByRole('switch', { name: 'Only written' }).click();
  await expect.poll(words(page)).toBe('It is [2 m * 3]');
  await expect.poll(told(id)).toEqual([': written']);
});

test('letters nobody has made leave it written, with no box to fill', async ({ page }) => {
  const id = await openOwn(page);
  await box(page, await at(page, 0, 0));
  await page.keyboard.type('Remember ');
  await page.keyboard.press('Alt+=');
  await page.keyboard.type('E = m c^2');
  await expect(editor(page).getByRole('img')).toHaveAttribute('aria-label', /^E equals m c/);
  // Nothing is wrong, and nothing is said so
  await page.waitForTimeout(1_200);
  await expect(editor(page).locator('[data-error]')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect.poll(words(page)).toBe('Remember [E = m c^2]');
  await expect.poll(told(id)).toEqual(['E: written']);
});

test('a press elsewhere keeps the formula being typed', async ({ page }) => {
  const id = await openOwn(page);
  const middle = await at(page, 0, 0);
  await box(page, middle);
  await page.keyboard.type('So ');
  await page.keyboard.press('Alt+=');
  await page.keyboard.type('S = 2 m');
  await expect(formula(page)).toHaveValue('= S = 2 m');
  await page.mouse.click(middle.x + 100, middle.y + 400);
  await expect(editor(page)).toBeHidden();
  await expect(field(page)).toBeHidden();
  await expect(drawn(page, 'S equals 2 m')).toBeVisible();
  await expect.poll(told(id)).toEqual(['S: 2 m']);
});
