// Database pages as a person meets them (docs/specs/database-editor.md, use cases 1, 2 and 7),
// with the real mouse and keyboard:
// - Add page's ▾ makes a Database page through the Data family, and the window of every type
//   makes one too; Home holds the Database tools, not a whiteboard's shapes;
// - a table is made with the keyboard: T and a click place ONE brick, its definition as its text,
//   its name written in place; Enter keeps it and adds the first column, N and U set its switches,
//   Enter adds the next, Tab makes the next table to the right, a taken name is refused;
// - a table is dragged whole by any point of it, rows included: one brick moves;
// - three tables grouped (G): the group around them, its name written; the group dragged takes
//   its tables; a table dragged out leaves it, the group fitting the others.
// - relations made with R from row to row (docs/specs/database-relations-plus.md): crow's feet
//   stored, the referenced end made mandatory from the side panel (its foreign key not null) and
//   undone, a colour, and a self relation from a table to itself.
// Each test puts the notebook back as it found it: one section, one page.
import { expect, test, type Page } from '@playwright/test';
import { E2E } from '../servers.js';
import { pressBoardCorner, query } from '../support/board-view.js';
import { expectDatabaseShown, LATER } from '../support/database-page.js';
import { emptyRegions } from '../support/pages.js';

test.setTimeout(60_000);

interface Listed {
  pages: {
    id: number;
    region: number;
    kind: string;
    diagram?: string | null;
    title: string;
  }[];
}

// The notebook as the API holds it
async function notebook(): Promise<Listed> {
  const response = await fetch(`${E2E.apiUrl}/v1/board`);
  const body = (await response.json()) as { notebook: Listed };
  return body.notebook;
}

// The pages made by a test, deleted: the first page alone left
async function resetNotebook(): Promise<void> {
  const { pages } = await notebook();
  // Their tables deleted first: a page deleted keeps them (support/pages.ts)
  await emptyRegions(pages.map((entry) => entry.region));

  for (const entry of pages.filter((candidate) => candidate.region !== 0)) {
    await fetch(`${E2E.apiUrl}/v1/pages/${String(entry.id)}`, { method: 'DELETE' });
  }
}

// A Database page made through the API, opened; its id
async function openDatabase(page: Page): Promise<number> {
  const response = await fetch(`${E2E.apiUrl}/v1/pages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ section: 1, title: 'Shop', kind: 'diagram', diagram: 'database' }),
  });
  const { id } = (await response.json()) as { id: number };
  await page.goto(`/?page=${String(id)}`);
  await expectDatabaseShown(page);
  return id;
}

interface Saved {
  id: number;
  role: number;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
}

// The newest brick id: what a test makes comes after it (the file keeps other tests' bricks)
async function lastId(): Promise<number> {
  const rows = await query<{ id: number | null }>('SELECT max(id) AS id FROM brick', []);
  return rows[0]?.id ?? 0;
}

// The bricks of a role saved since a test began, oldest first
function saved(role: number, since: number): Promise<Saved[]> {
  return query<Saved>(
    'SELECT id, role, x, y, width, height, text FROM brick WHERE role = ?1 AND id > ?2 ORDER BY id',
    [role, since],
  );
}

// A table's definition, as saved
interface Definition {
  name: string;
  columns: { id: number; name: string; pk: boolean; notNull: boolean; unique: boolean }[];
}
const definition = (brick: Saved | undefined): Definition | undefined =>
  brick ? (JSON.parse(brick.text) as Definition) : undefined;

// The name field over a table's header (apps/web/src/board/database-name-field.ts)
const nameField = (page: Page) => page.getByTestId('database-name');

// A screen point of the board, from its centre
async function boardPoint(page: Page, dx: number, dy: number): Promise<{ x: number; y: number }> {
  const host = await page.getByTestId('board-host').boundingBox();

  if (!host) {
    throw new Error('The board is not shown');
  }

  return { x: host.x + host.width / 2 + dx, y: host.y + host.height / 2 + dy };
}

// A table placed with T and a click there, its name written and kept
async function placeTable(page: Page, at: { x: number; y: number }, name: string): Promise<void> {
  await page.keyboard.press('t');
  await page.mouse.click(at.x, at.y);
  await expect(nameField(page)).toBeVisible();
  await page.keyboard.press('Control+a');
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await expect(nameField(page)).toBeHidden();
  await foldColumn(page);
}

// The column a new table's Enter added, open in the side panel with its name selected
// (docs/specs/database-editor.md, item 13): Escape folds it, the focus back on the board
async function foldColumn(page: Page): Promise<void> {
  const name = page
    .getByRole('complementary', { name: 'Database panel' })
    .getByRole('textbox', { name: 'Name' })
    .last();
  await expect(name).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(name).not.toBeFocused();
}

// A drag with the mouse, in steps
async function drag(
  page: Page,
  from: { x: number; y: number },
  by: { x: number; y: number },
): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + by.x / 2, from.y + by.y / 2, { steps: 5 });
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 5 });
  await page.mouse.up();
}

const ROLE_TABLE = 1;
const ROLE_GROUP = 5;

test.beforeEach(resetNotebook);
test.afterEach(resetNotebook);

test('makes a Database page from the menu and from the window, its tools in Home', async ({
  page,
}) => {
  // The tree's New page offers the whiteboard only, Database greyed "Later"
  test.skip(true, LATER);
  await page.goto('/');

  // The menu: the Data family's submenu
  await page.getByRole('button', { name: 'Add a page of a kind' }).click();
  await page.getByRole('menuitem', { name: 'Data' }).click();
  await page.getByRole('menuitem', { name: 'Database' }).click();
  await expect(page).toHaveURL(/[?&]page=\d+/);
  await expectDatabaseShown(page);
  await expect(page.getByRole('button', { name: 'Relation (R)' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Text (X)' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rectangle (R)' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'No problems' })).toBeVisible();
  await expect(page.getByText('Choose Table (T) to place a first table.')).toBeVisible();

  // The window: every type, with pictures
  await page.getByRole('button', { name: 'Add a page of a kind' }).click();
  await page.getByRole('menuitem', { name: 'Every type, with pictures…' }).click();
  const window = page.getByRole('dialog', { name: 'New page' });
  await window.getByRole('option', { name: /^Database/ }).click();
  await window.getByRole('button', { name: 'Create page' }).click();
  await expect(window).toHaveCount(0);

  const databases = (await notebook()).pages.filter((entry) => entry.diagram === 'database');
  expect(databases.map((entry) => [entry.kind, entry.title])).toEqual([
    ['diagram', 'Untitled database'],
    ['diagram', 'Untitled database'],
  ]);
});

test('makes a table with the keyboard: one brick, its name, its columns', async ({ page }) => {
  await openDatabase(page);
  const since = await lastId();
  await pressBoardCorner(page);

  // T and a click: one brick, its name `table_1` written in place
  await page.keyboard.press('t');
  const at = await boardPoint(page, -300, -150);
  await page.mouse.click(at.x, at.y);
  await expect(nameField(page)).toHaveValue('table_1');
  await page.keyboard.type('customers');

  // Enter: the name kept and, the table having only `id`, its first column added and selected
  await page.keyboard.press('Enter');
  await expect(nameField(page)).toBeHidden();
  const table = async () => definition((await saved(ROLE_TABLE, since))[0]);
  await expect
    .poll(async () => (await table())?.columns.map((column) => column.name))
    .toEqual(['id', 'column_1']);
  expect((await table())?.name).toBe('customers');

  // The column open in the side panel, its name selected; Escape folds it, the column still
  // selected. N and U on it; Enter adds the next after it
  await foldColumn(page);
  await page.keyboard.press('n');
  await page.keyboard.press('u');
  await page.keyboard.press('Enter');
  await foldColumn(page);
  await expect
    .poll(async () =>
      (await table())?.columns.map((column) => [column.name, column.notNull, column.unique]),
    )
    .toEqual([
      ['id', true, false],
      ['column_1', true, true],
      ['column_2', false, false],
    ]);

  // One brick, no row bricks; its height follows its three columns: border, header, rows
  const [brick] = await saved(ROLE_TABLE, since);
  expect(await query('SELECT id FROM brick WHERE role IN (2, 3, 7) AND id > ?1', [since])).toEqual(
    [],
  );
  expect(brick?.height).toBe(2 + 44 + 10 + 3 * 34 + 2 * 2 + 10);
  expect((brick?.width ?? 0) % 8).toBe(0);

  // Escape: the table back; Tab: the next table to its right, its name written; a name taken
  // is refused with its reason
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  await expect(nameField(page)).toHaveValue('table_1');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('customers');
  await expect(page.getByRole('alert')).toHaveText('A table named customers exists');
  await page.keyboard.press('Enter');
  await expect(nameField(page)).toBeVisible();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('orders');
  await page.keyboard.press('Enter');

  await expect
    .poll(async () => (await saved(ROLE_TABLE, since)).map((saved_) => definition(saved_)?.name))
    .toEqual(['customers', 'orders']);
  const [first, second] = await saved(ROLE_TABLE, since);
  expect(second?.x).toBe((first?.x ?? 0) + (first?.width ?? 0) + 80);
  expect(second?.y).toBe(first?.y);
});

test('drags a table whole by any point of it, a row included', async ({ page }) => {
  await openDatabase(page);
  const since = await lastId();
  await pressBoardCorner(page);
  const at = await boardPoint(page, -300, -150);
  await placeTable(page, at, 'orders');
  // A second table 400 pixels right: the view's scale, from where they are saved
  await placeTable(page, { x: at.x + 400, y: at.y }, 'customers');
  await expect.poll(async () => (await saved(ROLE_TABLE, since)).length).toBe(2);
  const [orders, customers] = await saved(ROLE_TABLE, since);
  const scale = 400 / ((customers?.x ?? 0) - (orders?.x ?? 0));
  await pressBoardCorner(page);

  // From its `id` row, not selected: the whole table moves
  const row = { x: at.x + 60 * scale, y: at.y + (1 + 44 + 10 + 17) * scale };
  await drag(page, row, { x: 120, y: 90 });
  const moved = async () => (await saved(ROLE_TABLE, since))[0];
  await expect.poll(async () => (await moved())?.x).toBeCloseTo((orders?.x ?? 0) + 120 / scale, 0);
  expect((await moved())?.y).toBeCloseTo((orders?.y ?? 0) + 90 / scale, 0);
  // Still one brick, its definition whole (its name kept added the first column after `id`)
  expect(definition(await moved())?.columns.map((column) => column.name)).toEqual([
    'id',
    'column_1',
  ]);
  expect(await saved(ROLE_TABLE, since)).toHaveLength(2);

  // Selected, by its header this time: it moves again
  const header = { x: at.x + 120 + 60 * scale, y: at.y + 90 + 20 * scale };
  await drag(page, header, { x: -120, y: -90 });
  await expect.poll(async () => (await moved())?.x).toBeCloseTo(orders?.x ?? 0, 0);
});

test('groups tables: the group moves them, a table dragged out leaves it', async ({ page }) => {
  await openDatabase(page);
  const since = await lastId();
  await pressBoardCorner(page);
  const at = await boardPoint(page, -350, -150);
  await placeTable(page, at, 'invoices');
  await placeTable(page, { x: at.x + 350, y: at.y }, 'payments');
  await placeTable(page, { x: at.x + 700, y: at.y }, 'refunds');
  await expect.poll(async () => (await saved(ROLE_TABLE, since)).length).toBe(3);
  const before = await saved(ROLE_TABLE, since);
  const scale = 350 / ((before[1]?.x ?? 0) - (before[0]?.x ?? 0));
  const screen = (x: number, y: number) => ({
    x: at.x + (x - (before[0]?.x ?? 0)) * scale,
    y: at.y + (y - (before[0]?.y ?? 0)) * scale,
  });

  // The three selected by their headers, Shift adding; G: the group around them
  await pressBoardCorner(page);
  await page.mouse.click(at.x + 30, at.y + 15);
  await page.keyboard.down('Shift');
  await page.mouse.click(at.x + 350 + 30, at.y + 15);
  await page.mouse.click(at.x + 700 + 30, at.y + 15);
  await page.keyboard.up('Shift');
  await page.keyboard.press('g');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Billing');
  await pressBoardCorner(page);

  const group = async () => (await saved(ROLE_GROUP, since))[0];
  await expect.poll(async () => (await group())?.text).toBe('Billing');
  const made = await group();
  const right = before[2];
  expect(made?.x).toBe((before[0]?.x ?? 0) - 24);
  expect(made?.width).toBe((right?.x ?? 0) + (right?.width ?? 0) + 24 - (made?.x ?? 0));

  // The group dragged by its left edge: its tables with it
  const edge = screen((made?.x ?? 0) + 1, (made?.y ?? 0) + (made?.height ?? 0) / 2);
  await drag(page, edge, { x: 0, y: 100 });
  await expect.poll(async () => (await group())?.y).toBeCloseTo((made?.y ?? 0) + 100 / scale, 0);
  await expect
    .poll(async () => (await saved(ROLE_TABLE, since)).map((table) => Math.round(table.y)))
    .toEqual(before.map((table) => Math.round(table.y + 100 / scale)));

  // refunds dragged far below: it leaves, the group fits the other two
  const refunds = (await saved(ROLE_TABLE, since))[2];
  const header = screen((refunds?.x ?? 0) + 40, (refunds?.y ?? 0) + 20);
  await drag(page, header, { x: 0, y: 400 });
  const kept = (await saved(ROLE_TABLE, since)).slice(0, 2);
  await expect
    .poll(async () => (await group())?.width)
    .toBe((kept[1]?.x ?? 0) + (kept[1]?.width ?? 0) + 24 - ((kept[0]?.x ?? 0) - 24));
});

// A relation as saved
interface SavedRelation {
  id: number;
  start_brick: number;
  end_brick: number;
  start_head: number;
  end_head: number;
  color: number;
}

// The relations saved since a test began, oldest first
function relations(since: number): Promise<SavedRelation[]> {
  return query<SavedRelation>(
    'SELECT id, start_brick, end_brick, start_head, end_head, color FROM arrow WHERE role = 4 AND id > ?1 ORDER BY id',
    [since],
  );
}

// The crow's-foot heads (packages/contracts/src/arrow.ts)
const HEAD_ONE = 10;
const HEAD_ZERO_OR_ONE = 11;
const HEAD_ZERO_OR_MANY = 13;

test('relates rows with R: crows feet, the end made mandatory and undone, a colour, a self relation', async ({
  page,
}) => {
  await openDatabase(page);
  const since = await lastId();
  const arrowsSince =
    (await query<{ id: number | null }>('SELECT max(id) AS id FROM arrow', []))[0]?.id ?? 0;
  await pressBoardCorner(page);
  const at = await boardPoint(page, -350, -150);
  await placeTable(page, at, 'orders');
  await placeTable(page, { x: at.x + 400, y: at.y }, 'customers');
  await expect.poll(async () => (await saved(ROLE_TABLE, since)).length).toBe(2);
  const [orders, customers] = await saved(ROLE_TABLE, since);
  const scale = 400 / ((customers?.x ?? 0) - (orders?.x ?? 0));
  // A row's middle on the screen: border, header, padding, then 36 a row
  const row = (left: number, index: number) => ({
    x: left + 120 * scale,
    y: at.y + (1 + 44 + 10 + 17 + 36 * index) * scale,
  });
  const ordersTable = async () => definition((await saved(ROLE_TABLE, since))[0]);

  // R, orders.column_1 then customers.id: many to one, the foreign key optional (0..N), the
  // referenced end optional too as column_1 may be null (0..1), in Ink
  await pressBoardCorner(page);
  await page.keyboard.press('r');
  const fk = row(at.x, 1);
  await page.mouse.click(fk.x, fk.y);
  const key = row(at.x + 400, 0);
  await page.mouse.click(key.x, key.y);
  await expect.poll(async () => (await relations(arrowsSince)).length).toBe(1);
  const made = (await relations(arrowsSince))[0];
  expect([made?.start_head, made?.end_head, made?.color]).toEqual([
    HEAD_ZERO_OR_MANY,
    HEAD_ZERO_OR_ONE,
    0,
  ]);

  const panel = page.getByRole('complementary', { name: 'Database panel' });
  // The relation selected, in the side panel: a colour from its swatches
  await panel
    .getByRole('group', { name: 'Colour' })
    .getByRole('button', { name: 'Red', exact: true })
    .click();
  await expect.poll(async () => (await relations(arrowsSince))[0]?.color).toBe(6);

  // Its ends in the panel: the referenced end made 1 sets column_1 not null and turns the end's
  // head; one undo takes both back
  await panel
    .getByRole('group', { name: 'End at customers' })
    .getByRole('button', { name: '1', exact: true })
    .click();
  await expect.poll(async () => (await ordersTable())?.columns[1]?.notNull).toBe(true);
  await expect.poll(async () => (await relations(arrowsSince))[0]?.end_head).toBe(HEAD_ONE);
  // The focus in the panel, the shortcut stays the canvas': undone from the top bar
  await page.getByRole('button', { name: 'Undo (Ctrl+Z)' }).click();
  await expect.poll(async () => (await ordersTable())?.columns[1]?.notNull).toBe(false);
  await expect.poll(async () => (await relations(arrowsSince))[0]?.end_head).toBe(HEAD_ZERO_OR_ONE);
  // The colour, an earlier step, stays
  expect((await relations(arrowsSince))[0]?.color).toBe(6);

  // R from orders.column_1 to orders.id: a self relation, both ends on the one table
  await page.keyboard.press('Escape');
  await pressBoardCorner(page);
  await page.keyboard.press('r');
  await page.mouse.click(fk.x, fk.y);
  const own = row(at.x, 0);
  await page.mouse.click(own.x, own.y);
  await expect.poll(async () => (await relations(arrowsSince)).length).toBe(2);
  const loop = (await relations(arrowsSince))[1];
  expect(loop?.start_brick).toBe(orders?.id);
  expect(loop?.end_brick).toBe(orders?.id);
});
