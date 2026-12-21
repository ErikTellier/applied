// The blocks that calculate, as a person makes and uses them (docs/specs/formulas.md, use cases 1 to 3),
// with the real keyboard and mouse, on a whiteboard of the test's own, each read again after a reload:
// - "=" typed first in a text makes a formula, without a title until one is given; what it gives shows while it is typed; a
//   press on another block writes its name; Ctrl+Z takes it back and Ctrl+Y gives it again;
// - a value given changed by a double click, the blocks that read it following, undone in one step;
// - a fault said in words on its block; a copy that reads the copies made with it;
// - a test that watches an object: outlined while false, with a mark that says why;
// - `'=` writes a text.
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
  const { id } = await api<{ id: number }>('POST', '/v1/pages', { section: 1, title: 'Sums' });
  made = id;
  await open(page, id);
  return id;
}

async function open(page: Page, id: number): Promise<void> {
  await page.goto(`/?page=${String(id)}&stats`);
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

test.afterEach(async () => {
  if (made !== undefined) {
    await api('DELETE', `/v1/pages/${String(made)}`);
    made = undefined;
  }
});

interface Line {
  id: number;
  name: string;
  line?: string;
  title?: string;
  home?: number;
  formula?: string;
  result?: { text?: string; error?: string; test?: boolean };
  blocks?: { brick: number; shown: number }[];
}

// What a person calls a line: its title, "" for a block without any
const called = (line: Line): string => line.title ?? line.line ?? line.name;

// The page's lines as the server has them
async function linesOf(id: number): Promise<Line[]> {
  const { variables } = await api<{ variables: Line[] }>('GET', '/v1/variables');
  return variables.filter((line) => line.home === id);
}

// What a line gives, by its name
const gives = (id: number, name: string) => async (): Promise<string | undefined> => {
  const result = (await linesOf(id)).find((line) => called(line) === name)?.result;
  return result?.error ?? result?.text;
};

// A point of the board, from its middle
async function at(page: Page, dx: number, dy: number): Promise<{ x: number; y: number }> {
  const box = await page.locator('canvas').first().boundingBox();
  return { x: (box?.x ?? 0) + (box?.width ?? 0) / 2 + dx, y: (box?.y ?? 0) + 260 + dy };
}

const editor = (page: Page) => page.locator('.block-card input[role]');
const nameField = (page: Page) => page.locator('.block-name');

// A free text where a formula or a value is typed, named and kept
async function block(
  page: Page,
  dx: number,
  dy: number,
  input: string,
  name?: string,
): Promise<void> {
  const point = await at(page, dx, dy);
  await page.keyboard.press('t');
  await page.mouse.click(point.x, point.y);
  await expect(page.locator('textarea.brick-text-field')).toBeFocused();
  await page.keyboard.type('=');
  await expect(page.locator('.block-editor')).toBeVisible();
  await page.keyboard.type(input);

  if (name !== undefined) {
    await nameField(page).fill(name);
  }

  await page.keyboard.press('Enter');
  await expect(page.locator('.block-editor')).toBeHidden();
}

// The text of a line's block, as the page draws it
async function drawn(page: Page, id: number, name: string): Promise<string | undefined> {
  const line = (await linesOf(id)).find((one) => called(one) === name);
  const brick = line?.blocks?.[0]?.brick;
  return brick === undefined
    ? undefined
    : await page.evaluate(
        (key) => {
          const board = (
            window as unknown as {
              __board: {
                keyNow: (key: string) => string;
                fieldsOf: (key: string) => { text: string } | undefined;
              };
            }
          ).__board;
          return board.fieldsOf(board.keyNow(key))?.text;
        },
        `#${String(brick)}`,
      );
}

test('"=" typed in a text makes a formula that reads the block pressed, undone and redone', async ({
  page,
}) => {
  const id = await openOwn(page);
  await block(page, -260, 0, ' 540 per min', 'Cables');
  await expect.poll(gives(id, 'Cables')).toBe('540 /min');

  // A second one, the first pressed while it is typed
  const second = await at(page, 60, 0);
  await page.keyboard.press('t');
  await page.mouse.click(second.x, second.y);
  await page.keyboard.type('=');
  await expect(nameField(page)).toHaveValue('');
  const first = await at(page, -245, 12);
  await page.mouse.click(first.x, first.y);
  await expect(editor(page)).toHaveValue('=Cables');
  await expect(editor(page)).toBeFocused();
  await expect(page.locator('.block-outline')).toHaveCount(1);
  await page.keyboard.type(' * 2');
  await expect(page.locator('.block-result')).toHaveText('1080');
  await expect(page.getByRole('textbox', { name: 'Unit' })).toHaveAttribute('placeholder', '/min');
  await page.keyboard.press('Enter');
  await expect.poll(gives(id, '')).toBe('1080 /min');
  await expect.poll(() => drawn(page, id, '')).toContain('1080');

  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await linesOf(id)).length).toBe(1);
  await page.keyboard.press('Control+y');
  await expect.poll(gives(id, '')).toBe('1080 /min');

  await open(page, id);
  await expect.poll(() => drawn(page, id, '')).toContain('1080');
});

test('a value given is changed on its block, what reads it follows, one step to undo', async ({
  page,
}) => {
  const id = await openOwn(page);
  await block(page, -260, 0, ' 540', 'Cables');
  await block(page, 60, 0, ' Cables / 2', 'Half');
  await expect.poll(gives(id, 'Half')).toBe('270');

  const first = await at(page, -245, 34);
  await page.mouse.dblclick(first.x, first.y);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('600');
  await page.keyboard.press('Enter');
  await expect.poll(gives(id, 'Half')).toBe('300');
  await expect.poll(() => drawn(page, id, 'Half')).toContain('300');
  await page.keyboard.press('Control+z');
  await expect.poll(gives(id, 'Half')).toBe('270');
  await expect.poll(() => drawn(page, id, 'Half')).toContain('270');
});

test('a fault is said in words, and copies made together read one another', async ({ page }) => {
  const id = await openOwn(page);
  await block(page, -260, 0, ' 540', 'Cables');
  await block(page, 60, 0, ' Cable / 2', 'Half');
  await expect.poll(gives(id, 'Half')).toContain('Cable is not a name here');
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await linesOf(id)).length).toBe(1);
  await block(page, 60, 0, ' Cables / 2', 'Half');
  await expect.poll(gives(id, 'Half')).toBe('270');

  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+d');
  await expect.poll(async () => (await linesOf(id)).length).toBe(4);
  const copy = (await linesOf(id)).find((line) => called(line) === 'Half 2');
  expect(copy?.formula).toBe('Cables 2 / 2');
});

test('a test watches an object: outlined while it is false, with a mark that says why', async ({
  page,
}) => {
  // What is seldom used, left open by its line "More"
  await page.addInitScript(() => {
    localStorage.setItem('applied.formula-more', 'open');
  });
  const id = await openOwn(page);
  await block(page, -260, 0, ' 3 mm', 'Sag');
  await block(page, 60, 0, ' Sag < 2 mm', 'Stiff enough');
  await expect.poll(gives(id, 'Stiff enough')).toBe('False');

  // The arm: a rectangle, watched from the inspector
  const from = await at(page, -200, 140);
  await page.keyboard.press('r');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 200, from.y + 60, { steps: 4 });
  await page.mouse.up();
  await page.getByLabel('Watched by a test').selectOption({ label: 'Stiff enough' });
  await expect(page.getByRole('img', { name: 'Stiff enough: False' })).toBeVisible();

  const sag = await at(page, -245, 34);
  await page.mouse.dblclick(sag.x, sag.y);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('1 mm');
  await page.keyboard.press('Enter');
  await expect.poll(gives(id, 'Stiff enough')).toBe('True');
  await expect(page.locator('.block-mark')).toHaveCount(0);
});

test("a text that starts with '= stays a text, and an empty formula leaves nothing", async ({
  page,
}) => {
  const id = await openOwn(page);
  const point = await at(page, -100, 0);
  await page.keyboard.press('t');
  await page.mouse.click(point.x, point.y);
  await page.keyboard.type("'= not counted");
  await expect(page.locator('textarea.brick-text-field')).toHaveValue('= not counted');
  await page.keyboard.press('Escape');

  const other = await at(page, 100, 100);
  await page.keyboard.press('t');
  await page.mouse.click(other.x, other.y);
  await page.keyboard.type('=');
  await expect(page.locator('.block-editor')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.block-editor')).toBeHidden();
  expect(await linesOf(id)).toHaveLength(0);
});
