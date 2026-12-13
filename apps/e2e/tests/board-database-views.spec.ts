// Schemas and views on a Database page as a person meets them
// (docs/specs/database-schemas-views.md, use cases 1, 4, 5, 6 and 7), with the real mouse and
// keyboard:
// - a table's schema set in the side panel, and `billing.payments` written as a new table's name
//   in its header: both in `billing`, the name without its schema;
// - a view placed with W and a click, named in place, its Query opened next; a read picked in the
//   panel draws one dashed link; "Add columns from…" brings the read's columns with their types;
// - a type changed on the table reaches the view's sourced column in the same change;
// - Materialized from the ribbon, undone;
// - the table read deleted: its link goes, the view's read is missing and the Problems say so;
//   undo brings both back.
// Each test puts the notebook back as it found it: one section, one page.
import { expect, test, type Page } from '@playwright/test';
import { E2E } from '../servers.js';
import { applyChanges, pressBoardCorner, query, savedChanges } from '../support/board-view.js';
import { expectDatabaseShown } from '../support/database-page.js';
import { emptyRegions } from '../support/pages.js';

test.setTimeout(60_000);

const ROLE_TABLE = 1;
const ROLE_VIEW = 8;
const ROLE_VIEW_READ = 9;

interface Listed {
  pages: { id: number; region: number }[];
}

// The pages made by a test, deleted: the first page alone left
async function resetNotebook(): Promise<void> {
  const response = await fetch(`${E2E.apiUrl}/v1/board`);
  const { notebook } = (await response.json()) as { notebook: Listed };

  // Their bricks deleted first: a page deleted keeps them (support/pages.ts)

  await emptyRegions(notebook.pages.map((entry) => entry.region));

  for (const entry of notebook.pages.filter((candidate) => candidate.region !== 0)) {
    await fetch(`${E2E.apiUrl}/v1/pages/${String(entry.id)}`, { method: 'DELETE' });
  }
}

// A Database page made through the API, opened (with the stats, for the editing API)
async function openDatabase(page: Page): Promise<void> {
  const response = await fetch(`${E2E.apiUrl}/v1/pages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ section: 1, title: 'Billing', kind: 'diagram', diagram: 'database' }),
  });
  const { id } = (await response.json()) as { id: number };
  await page.goto(`/?page=${String(id)}&stats`);
  await expectDatabaseShown(page);
}

interface Saved {
  id: number;
  text: string;
}

async function lastId(): Promise<number> {
  const rows = await query<{ id: number | null }>('SELECT max(id) AS id FROM brick', []);
  return rows[0]?.id ?? 0;
}

// The definitions each database role saves
interface Defs {
  [ROLE_TABLE]: TableDef;
  [ROLE_VIEW]: ViewDef;
}

// The bricks of a role saved since a test began, oldest first, their definitions read
async function saved<R extends keyof Defs>(
  role: R,
  since: number,
): Promise<(Saved & { def: Defs[R] })[]> {
  const rows = await query<Saved>(
    'SELECT id, text FROM brick WHERE role = ?1 AND id > ?2 ORDER BY id',
    [role, since],
  );
  return rows.map((row) => ({ ...row, def: JSON.parse(row.text) as Defs[R] }));
}

// The read links saved since a test began (the file keeps other tests' arrows)
let firstArrow = 0;

async function links(): Promise<number> {
  const rows = await query<{ n: number }>(
    'SELECT count(*) AS n FROM arrow WHERE role = ?1 AND id > ?2',
    [ROLE_VIEW_READ, firstArrow],
  );
  return rows[0]?.n ?? 0;
}

// The notebook reset first: SQLite gives a deleted arrow's id again, so the count starts after it
test.beforeEach(async () => {
  await resetNotebook();
  const rows = await query<{ id: number | null }>('SELECT max(id) AS id FROM arrow', []);
  firstArrow = rows[0]?.id ?? 0;
});

interface TableDef {
  name: string;
  schema?: string;
  columns: { id: number; name: string; type: string }[];
}

interface ViewDef {
  name: string;
  schema?: string;
  materialized: boolean;
  query: string;
  reads: { id: number; name: string }[];
  columns: {
    id: number;
    name: string;
    type: string;
    source: { read: number; column: number } | null;
  }[];
}

const nameField = (page: Page) => page.getByTestId('database-name');
const panel = (page: Page) => page.getByRole('complementary', { name: 'Database panel' });

async function boardPoint(page: Page, dx: number, dy: number): Promise<{ x: number; y: number }> {
  const host = await page.getByTestId('board-host').boundingBox();

  if (!host) {
    throw new Error('The board is not shown');
  }

  return { x: host.x + host.width / 2 + dx, y: host.y + host.height / 2 + dy };
}

// A table placed with T and a click, its name written and kept; its first column folded
async function placeTable(page: Page, at: { x: number; y: number }, name: string): Promise<void> {
  await page.keyboard.press('t');
  await page.mouse.click(at.x, at.y);
  await expect(nameField(page)).toBeVisible();
  await page.keyboard.press('Control+a');
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await expect(nameField(page)).toBeHidden();
  const column = panel(page).getByRole('textbox', { name: 'Name' }).last();
  await expect(column).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(column).not.toBeFocused();
}

test.afterEach(resetNotebook);

test('puts tables in a schema from the panel and from their name', async ({ page }) => {
  await openDatabase(page);
  const since = await lastId();
  await pressBoardCorner(page);

  // The schema set in the panel: the name stays, the schema is billing
  await placeTable(page, await boardPoint(page, -300, -150), 'invoices');
  const schema = panel(page).getByRole('combobox', { name: 'Schema' });
  await schema.fill('billing');
  await schema.press('Enter');
  await expect
    .poll(async () => (await saved(ROLE_TABLE, since)).map(({ def }) => def.schema))
    .toEqual(['billing']);

  // `billing.payments` written as a new table's name: in billing, named payments
  await pressBoardCorner(page);
  await placeTable(page, await boardPoint(page, 150, -150), 'billing.payments');
  await expect
    .poll(async () => (await saved(ROLE_TABLE, since)).map(({ def }) => [def.schema, def.name]))
    .toEqual([
      ['billing', 'invoices'],
      ['billing', 'payments'],
    ]);
  // No name problem: the two tables share billing, under two names
  await expect(page.getByText(/Two objects are named/)).toHaveCount(0);
});

test('makes a view that reads a table, its columns following it', async ({ page }) => {
  await openDatabase(page);
  const since = await lastId();
  await pressBoardCorner(page);
  await placeTable(page, await boardPoint(page, -350, -150), 'invoices');
  const [table] = await saved(ROLE_TABLE, since);

  // W and a click: a view named in place; Enter keeps its name and opens its Query
  await pressBoardCorner(page);
  await page.keyboard.press('w');
  const at = await boardPoint(page, 100, -150);
  await page.mouse.click(at.x, at.y);
  await expect(nameField(page)).toHaveValue('view_1');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('unpaid');
  await page.keyboard.press('Enter');
  const queryField = panel(page).getByRole('textbox', { name: 'Query' });
  await expect(queryField).toBeFocused();
  await page.keyboard.type('select id, column_1 from invoices');
  await page.keyboard.press('Control+Enter');
  const view = async () => (await saved(ROLE_VIEW, since))[0]?.def;
  await expect.poll(async () => (await view())?.query).toBe('select id, column_1 from invoices');
  expect((await view())?.name).toBe('unpaid');

  // A read picked: one link from the view to the table
  await panel(page).getByRole('combobox', { name: '+ Read…' }).selectOption({ label: 'invoices' });
  await expect.poll(links).toBe(1);
  expect((await view())?.reads.map((read) => read.name)).toEqual(['invoices']);

  // Add columns from… the read: its two columns, sourced, with their types
  await panel(page)
    .getByRole('combobox', { name: 'Add columns from…' })
    .selectOption({ label: 'invoices' });
  await panel(page).getByRole('button', { name: 'Add 2 columns' }).click();
  await expect
    .poll(async () =>
      (await view())?.columns.map((column) => [column.name, column.source !== null]),
    )
    .toEqual([
      ['id', true],
      ['column_1', true],
    ]);

  // The table's column typed: the view's column takes the type in the same change
  if (!table) {
    throw new Error('No table saved');
  }

  // The table as the page holds it now (what is saved may still be its first text)
  const live = await page.evaluate((id) => {
    const board = (
      window as unknown as {
        __board?: { keyOfId: (id: number) => string; fieldsOf: (key: string) => { text: string } };
      }
    ).__board;
    return board?.fieldsOf(board.keyOfId(id)).text ?? '';
  }, table.id);
  const now = JSON.parse(live) as TableDef;
  const typed: TableDef = {
    ...now,
    columns: now.columns.map((column) =>
      column.name === 'column_1' ? { ...column, type: 'numeric(12,2)' } : column,
    ),
  };
  const text = JSON.stringify(typed);
  // The text in the canonical form the front writes is not needed: the engine reads it leniently
  await applyChanges(page, [{ op: 'update', id: table.id, fields: { text } }]);
  await savedChanges(page);
  await expect
    .poll(async () => (await view())?.columns.find((column) => column.name === 'column_1')?.type)
    .toBe('numeric(12,2)');

  // Materialized from the side panel's switch, then undone
  await pressBoardCorner(page);
  const viewBrick = (await saved(ROLE_VIEW, since))[0];
  expect(viewBrick).toBeDefined();
  await page.keyboard.press('Escape');
  await page.mouse.click(at.x + 20, at.y + 10);
  await panel(page).getByRole('button', { name: 'Materialized' }).first().click();
  await expect.poll(async () => (await view())?.materialized).toBe(true);
  await pressBoardCorner(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await view())?.materialized).toBe(false);
});

test('a view whose table is deleted reads it missing, until undone', async ({ page }) => {
  await openDatabase(page);
  const since = await lastId();
  await pressBoardCorner(page);
  const tableAt = await boardPoint(page, -350, -150);
  await placeTable(page, tableAt, 'customers');

  await pressBoardCorner(page);
  await page.keyboard.press('w');
  const at = await boardPoint(page, 100, -150);
  await page.mouse.click(at.x, at.y);
  await page.keyboard.press('Control+a');
  await page.keyboard.type('active_customers');
  await page.keyboard.press('Enter');
  await page.keyboard.type('select id from customers');
  await page.keyboard.press('Control+Enter');
  await panel(page).getByRole('combobox', { name: '+ Read…' }).selectOption({ label: 'customers' });
  await expect.poll(links).toBe(1);

  // The table deleted: its link goes; the view keeps the read, missing, and the Problems say so
  await pressBoardCorner(page);
  await page.mouse.click(tableAt.x + 20, tableAt.y + 10);
  await page.keyboard.press('Escape');
  await page.mouse.click(tableAt.x + 20, tableAt.y + 10);
  await page.keyboard.press('Delete');
  await expect.poll(links).toBe(0);
  const view = async () => (await saved(ROLE_VIEW, since))[0]?.def;
  expect((await view())?.reads.map((read) => read.name)).toEqual(['customers']);
  await expect(page.getByRole('button', { name: /problem/ })).toBeVisible();
  await page
    .getByRole('button', { name: /problem/ })
    .first()
    .click();
  await expect(
    page.getByText('active_customers reads customers, which does not exist'),
  ).toBeVisible();

  // Undo: the table and its link back
  await pressBoardCorner(page);
  await page.keyboard.press('Control+z');
  await expect.poll(links).toBe(1);
  await expect
    .poll(async () => (await saved(ROLE_TABLE, since)).map(({ def }) => def.name))
    .toEqual(['customers']);
});
