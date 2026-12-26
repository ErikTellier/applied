// The variables pages in the shell (docs/specs/variables-pages.md, items 1, 15, 16 and 18), as a
// person reaches them, each read again after a reload:
// - New page offers Variables: the page made shows the table's icon in the tree, undone by Ctrl+Z;
// - the inspector's "All variables…" opens the variables page last used, or offers to make one, at the top;
// - "Make it a variable" puts a colour in the page chosen, or in a new page "Variables", and says so;
// - deleting a variables page whose lines are in use asks first: its lines moved to another page,
//   or deleted all the same and given back with their links by Ctrl+Z.
// Each test deletes the pages, bricks and variables it made.
import { INSIDE_ORIGIN, insideOrigin } from '@applied/contracts/brick';
import { expect, test, type Page } from '../support/test.js';
import { E2E } from '../servers.js';
import { query } from '../support/board-view.js';
import { inspector, section, shown } from '../support/inspector.js';
import type { Hooks } from '../support/test-bricks.js';
import { pageRows, rowMenu, tree } from '../support/tree.js';

test.setTimeout(60_000);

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
  notebook: { pages: { id: number; region: number; title: string; kind?: string }[] };
  variables?: { id: number; name: string; colour?: number; home?: number }[];
}

const described = (): Promise<Listed> => api<Listed>('GET', '/v1/board');

// The variables pages, by title
async function variablesPages(): Promise<{ id: number; title: string }[]> {
  return (await described()).notebook.pages.filter((entry) => entry.kind === 'variables');
}

async function reset(): Promise<void> {
  const { version, notebook, variables = [] } = await described();

  for (const entry of notebook.pages.filter((candidate) => candidate.region !== 0)) {
    await api('DELETE', `/v1/pages/${String(entry.id)}`);
  }

  const drawn = await query<{ id: number }>('SELECT id FROM brick WHERE x >= ?1', [INSIDE_ORIGIN]);

  if (drawn.length > 0) {
    await api('POST', `/v1/board/${String(version)}/changes`, {
      changes: drawn.map(({ id }) => ({ op: 'delete', id })),
    });
  }

  const left = (await described()).variables ?? variables;

  if (left.length > 0) {
    await api('POST', '/v1/variables', { delete: left.map((variable) => variable.id) });
  }
}

test.beforeEach(reset);
test.afterEach(reset);

// A page made through the API: a whiteboard, or a variables page
async function made(title: string, kind?: 'variables'): Promise<{ id: number; region: number }> {
  return api('POST', '/v1/pages', { section: 1, title, ...(kind ? { kind } : {}) });
}

// Three boxes on a page, filled with a paint
async function boxes(region: number, fill: number | string): Promise<void> {
  const { version } = await described();
  const { x, y } = insideOrigin(region);
  const changes = [0, 1, 2].map((at) => ({
    op: 'create',
    ref: `v${String(at)}`,
    brick: {
      x: x + 400 + at * 320,
      y: y + 400,
      width: 300,
      height: 300,
      fill,
      border: 0,
      dashed: false,
      text: '',
      textSize: 1,
      shape: 0,
      handSized: false,
      color: 0,
      align: 0,
      points: '',
    },
  }));
  await api('POST', `/v1/board/${String(version)}/changes`, { changes });
}

async function open(page: Page, id?: number): Promise<void> {
  await page.goto(id === undefined ? '/?stats' : `/?page=${String(id)}&stats`);
  await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);
}

const currentRow = (page: Page) => tree(page).locator('li[aria-current="page"]');

// A variables page made from the tree's New page, titled
async function newVariablesPage(page: Page, title: string): Promise<void> {
  await tree(page).getByRole('button', { name: 'New page', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Variables' }).click();
  const field = tree(page).getByRole('textbox', { name: 'Page title' });
  await expect(field).toBeFocused();
  await field.fill(title);
  await page.keyboard.press('Enter');
  await expect(field).toHaveCount(0);
}

// The inspector's "All variables…", under the page's colours
async function variablesEntry(page: Page): Promise<void> {
  const colours = await section(page, 'Colours');
  const all = colours.getByRole('button', { name: 'All variables…' });
  await (await shown(page, all, 'Names of the colours')).click();
}

test('makes a variables page from New page, its icon in the tree, undone by Ctrl+Z', async ({
  page,
}) => {
  await open(page);
  const rows = await pageRows(page).count();

  // One made from New page, then undone: its title first, then the page itself
  await newVariablesPage(page, 'Tokens');
  await expect
    .poll(async () => (await variablesPages()).map((entry) => entry.title))
    .toEqual(['Tokens']);
  await page.locator('canvas').focus();
  await page.keyboard.press('Control+z');
  await expect
    .poll(async () => (await variablesPages()).map((entry) => entry.title))
    .toEqual(['Untitled page']);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await variablesPages()).length).toBe(0);
  await expect(pageRows(page)).toHaveCount(rows);

  // Another, kept: its row has the table's icon, and it is a variables page for the server
  await newVariablesPage(page, 'LED and filter');
  await expect(pageRows(page)).toHaveCount(rows + 1);
  const icon = (): ReturnType<typeof pageRows> =>
    pageRows(page)
      .filter({ has: page.getByRole('button', { name: 'LED and filter', exact: true }) })
      .locator('svg[data-kind="variables"]');
  await expect(icon()).toHaveCount(1);
  await expect
    .poll(async () => (await variablesPages()).map((entry) => entry.title))
    .toEqual(['LED and filter']);

  // The same after a reload; a whiteboard's row keeps its own icon
  await open(page);
  await expect(icon()).toHaveCount(1);
  await expect(pageRows(page).locator('svg[data-kind="variables"]')).toHaveCount(1);
});

test('undoes a variables page made from a variables page opened by a reload, then redoes it', async ({
  page,
}) => {
  // The page shown at the reload is a variables page with a page after it, so the one made from it
  // is put right after it: made, put there and titled, it is undone in two steps, then redone
  const brand = await made('Brand', 'variables');
  await made('Drawing');
  await open(page, brand.id);
  await newVariablesPage(page, 'Tokens');
  await expect
    .poll(async () => (await variablesPages()).map((entry) => entry.title))
    .toEqual(['Brand', 'Tokens']);
  await expect(currentRow(page)).toHaveText('Tokens');

  await page.keyboard.press('Control+z');
  await expect
    .poll(async () => (await variablesPages()).map((entry) => entry.title))
    .toEqual(['Brand', 'Untitled page']);
  await page.keyboard.press('Control+z');
  await expect
    .poll(async () => (await variablesPages()).map((entry) => entry.title))
    .toEqual(['Brand']);
  await expect(currentRow(page)).toHaveText('Brand');

  // Redone: the page, then its title
  await page.keyboard.press('Control+y');
  await expect
    .poll(async () => (await variablesPages()).map((entry) => entry.title))
    .toEqual(['Brand', 'Untitled page']);
  await page.keyboard.press('Control+y');
  await expect
    .poll(async () => (await variablesPages()).map((entry) => entry.title))
    .toEqual(['Brand', 'Tokens']);
});

test('opens the variables page last used, or offers to make one at the top', async ({ page }) => {
  const board = await made('Drawing');
  await open(page, board.id);

  // None yet: making one is offered, and made first in the tree, opened
  await variablesEntry(page);
  const offer = page.getByRole('alertdialog', { name: 'Variables' });
  await expect(offer).toContainText('This project has no variables page yet.');
  await offer.getByRole('button', { name: 'Make one' }).click();
  await expect(currentRow(page)).toHaveText('Variables');
  await expect(pageRows(page).first()).toHaveText('Variables');
  await expect
    .poll(async () => (await variablesPages()).map((entry) => entry.title))
    .toEqual(['Variables']);

  // A second one, used last: the entry opens it, after a reload too
  const tokens = await made('Tokens', 'variables');
  await open(page, tokens.id);
  await expect(currentRow(page)).toHaveText('Tokens');
  await open(page, board.id);
  await expect(currentRow(page)).toHaveText('Drawing');
  await variablesEntry(page);
  await expect(currentRow(page)).toHaveText('Tokens');
  await open(page, board.id);
  await variablesEntry(page);
  await expect(currentRow(page)).toHaveText('Tokens');
});

test('makes a colour a variable of the page chosen, or of a new page Variables, said so', async ({
  page,
}) => {
  const board = await made('Screens');
  await boxes(board.region, '#F97316');
  await open(page, board.id);

  // No variables page: the colour goes to a new one, "Variables", and the page says so
  let colours = await section(page, 'Colours');
  await colours.getByRole('button', { name: 'F97316, used 3 times' }).click();
  await expect(page.getByText('In a new page, “Variables”')).toBeVisible();
  await page.getByRole('button', { name: 'Make it a variable' }).click();
  await expect(page.getByText(/is in a new page, “Variables”/)).toBeVisible();
  await expect
    .poll(async () => (await variablesPages()).map((entry) => entry.title))
    .toEqual(['Variables']);
  const [first] = await variablesPages();
  await expect
    .poll(async () => (await described()).variables?.map((variable) => variable.home))
    .toEqual([first?.id]);

  // Another colour, into a second page chosen in the list
  const tokens = await made('Tokens', 'variables');
  await boxes(board.region, '#16A34A');
  await open(page, board.id);
  colours = await section(page, 'Colours');
  await colours.getByRole('button', { name: '16A34A, used 3 times' }).click();
  const home = page.getByRole('combobox', { name: 'Variables page' });
  await expect(home).toBeVisible();
  await home.selectOption({ label: 'Tokens' });
  await page.getByRole('button', { name: 'Make it a variable' }).click();
  await expect
    .poll(async () =>
      ((await described()).variables ?? []).filter((variable) => variable.home === tokens.id),
    )
    .toHaveLength(1);
  const variableRows = inspector(page).getByRole('button', {
    name: /^Colour( \d+)?, used 3 times$/,
  });
  await expect(variableRows).toHaveCount(2);

  // The same after a reload: both colours are variables, each of its page
  await open(page, board.id);
  await expect(
    inspector(page).getByRole('button', { name: /^Colour( \d+)?, used 3 times$/ }),
  ).toHaveCount(2);
});

test('undoes a variable made with no page chosen with the page made for it, redone with both', async ({
  page,
}) => {
  const board = await made('Screens');
  await boxes(board.region, '#F97316');
  await open(page, board.id);
  const fills = async (): Promise<number[]> =>
    (
      await query<{ fill: number }>('SELECT fill FROM brick WHERE x >= ?1', [
        insideOrigin(board.region).x,
      ])
    ).map((brick) => brick.fill);
  const before = await fills();

  // Made with no variables page: the server makes "Variables", and the boxes take its colour
  const colours = await section(page, 'Colours');
  await colours.getByRole('button', { name: 'F97316, used 3 times' }).click();
  await page.getByRole('button', { name: 'Make it a variable' }).click();
  await expect
    .poll(async () => (await variablesPages()).map((entry) => entry.title))
    .toEqual(['Variables']);
  await expect.poll(async () => (await described()).variables?.length ?? 0).toBe(1);
  const colour = (await described()).variables?.[0]?.colour;
  await expect.poll(fills).toEqual([colour, colour, colour]);

  // One Ctrl+Z takes the variable and its page away, the boxes painted as before
  await page.locator('canvas').focus();
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await variablesPages()).length).toBe(0);
  await expect.poll(async () => (await described()).variables?.length ?? 0).toBe(0);
  await expect.poll(fills).toEqual(before);
  await expect(pageRows(page).filter({ hasText: 'Variables' })).toHaveCount(0);

  // One Ctrl+Y gives both back, the boxes following the variable again
  await page.keyboard.press('Control+y');
  await expect
    .poll(async () => (await variablesPages()).map((entry) => entry.title))
    .toEqual(['Variables']);
  await expect
    .poll(async () => (await described()).variables?.map((variable) => variable.colour))
    .toEqual([colour]);
  await expect.poll(fills).toEqual([colour, colour, colour]);
  await expect(pageRows(page).filter({ hasText: 'Variables' })).toHaveCount(1);
});

test('asks before deleting a variables page in use: its lines moved, or given back by Ctrl+Z', async ({
  page,
}) => {
  const board = await made('Screens');
  const brand = await made('Brand', 'variables');
  const tokens = await made('Tokens', 'variables');
  const saved = await api<{ variables: { id: number; name: string; colour?: number }[] }>(
    'POST',
    '/v1/variables',
    { variables: [{ name: 'Main', kind: 'colour', value: '#7C3AED', home: brand.id }] },
  );
  const main = saved.variables.find((variable) => variable.name === 'Main');
  await boxes(board.region, main?.colour ?? 0);
  await open(page, board.id);

  // Asked first, the objects that use it said; its lines moved to Tokens, then the page deleted
  await rowMenu(page, 'page', 'Brand');
  await page.getByRole('menuitem', { name: 'Delete page' }).click();
  await expect(page.getByText(/3 objects use its lines\./)).toBeVisible();
  await page.getByRole('menuitem', { name: 'Move its lines to “Tokens”, then delete' }).click();
  await expect
    .poll(async () => (await variablesPages()).map((entry) => entry.title))
    .toEqual(['Tokens']);
  await expect
    .poll(async () => (await described()).variables?.find((one) => one.id === main?.id)?.home)
    .toBe(tokens.id);

  // Deleted all the same: the line goes, the boxes keep their colour; Ctrl+Z gives both back
  await open(page, board.id);
  await rowMenu(page, 'page', 'Tokens');
  await page.getByRole('menuitem', { name: 'Delete page' }).click();
  await expect(page.getByText(/3 objects use its lines\./)).toBeVisible();
  await page.getByRole('menuitem', { name: 'Delete all the same' }).click();
  await expect.poll(async () => (await variablesPages()).length).toBe(0);
  await expect.poll(async () => (await described()).variables?.length ?? 0).toBe(0);

  await page.locator('canvas').focus();
  await page.keyboard.press('Control+z');
  await expect
    .poll(async () => (await variablesPages()).map((entry) => entry.title))
    .toEqual(['Tokens']);
  await expect
    .poll(async () => (await described()).variables?.find((one) => one.id === main?.id)?.home)
    .toBe(tokens.id);
  // Its boxes follow it again: their paint is its colour
  const fills = await query<{ fill: number }>('SELECT fill FROM brick WHERE x >= ?1', [
    insideOrigin(board.region).x,
  ]);
  expect(fills.every((brick) => brick.fill === main?.colour)).toBe(true);
});
