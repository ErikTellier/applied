// Lists and functions on a page (docs/specs/plots-and-algebra.md, step 1), with the real keyboard and mouse:
// - a list typed as a line of a variables page shows its first values, its count and a spark line; a double
//   click opens it as a column, which a column of numbers pasted from a spreadsheet fills, and the lines that
//   read it follow;
// - on a whiteboard, mean( with a press on each box, Ctrl for the next, gives their mean, which follows them.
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
    title: 'Lists',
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

// A paste of text, as the system's clipboard gives it, on the element focused
async function paste(page: Page, text: string): Promise<void> {
  await page.evaluate((pasted) => {
    const data = new DataTransfer();
    data.setData('text/plain', pasted);
    document.activeElement?.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, text);
}

test('a list kept on a variables page is edited as a column and summed up', async ({ page }) => {
  const id = await openOwn(page, 'variables');
  const add = page.getByRole('combobox', { name: 'Add a line' }).last();

  for (const line of ['Times = [12.1, 11.8, 12.6, 13, 12.2] s', 'Mean = mean(Times)']) {
    await add.fill(line);
    await add.press('Enter');
  }

  await expect.poll(given(id)).toEqual(['[12.1, 11.8, 12.6, … 5 values] s', '12.34 s']);
  const row = page.locator('tr[data-line="Times"]');
  await expect(row.locator('.vp-list')).toContainText('5 values');
  await expect(row.locator('.vp-list')).toContainText('[12.1, 11.8, 12.6, …]');
  await expect(row.locator('svg.vp-spark')).toBeVisible();
  await page.keyboard.press('Escape');

  // A double click opens it as a column, one value a row
  await row.locator('td').first().dblclick();
  const column = page.locator('textarea.vp-list-column');
  await expect(column).toBeFocused();
  await expect(column).toHaveValue('12.1\n11.8\n12.6\n13\n12.2');
  await column.fill('1\n2\n3');
  await page.keyboard.press('Control+Enter');
  await expect(column).toBeHidden();
  await expect.poll(given(id)).toEqual(['[1, 2, 3] s', '2 s']);

  // A column copied from a spreadsheet, its decimals with a comma, takes the place of the rows chosen
  await row.locator('td').first().dblclick();
  await expect(column).toBeFocused();
  await column.press('Control+a');
  await paste(page, '4\r\n5,5\r\n6\r\n8,5\r\n');
  await expect(column).toHaveValue('4\n5.5\n6\n8.5');
  await page.keyboard.press('Control+Enter');
  await expect.poll(given(id)).toEqual(['[4, 5.5, 6, 8.5] s', '6 s']);

  // A wrong list says why in words
  await add.fill('Wrong = Times + [1, 2]');
  await add.press('Enter');
  await expect
    .poll(given(id))
    .toEqual(['[4, 5.5, 6, 8.5] s', '6 s', 'Times has 4 values and the other list 2']);
});

test('mean( with a press on each box gives their mean, which follows them', async ({ page }) => {
  const id = await openOwn(page);
  const [twelve, three3] = await three(page);
  await start(page);
  await page.keyboard.type('mean(');
  await page.mouse.click(twelve.x, twelve.y);
  await page.keyboard.down('Control');
  await page.mouse.click(three3.x, three3.y);
  await page.keyboard.up('Control');
  await page.keyboard.type(')');
  await expect(result(page)).toHaveText('7.5');
  await page.keyboard.press('Enter');
  await expect(editor(page)).toBeHidden();
  await expect.poll(given(id)).toEqual(['7.5']);

  // Changed where it is, as any text
  await page.mouse.dblclick(twelve.x, twelve.y);
  await expect(page.locator('textarea.brick-text-field')).toBeFocused();
  await page.keyboard.type('5');
  await page.keyboard.press('Escape');
  await expect.poll(given(id)).toEqual(['4']);
});
