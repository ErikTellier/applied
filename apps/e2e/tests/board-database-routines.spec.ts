// A Database page's sequences, functions and a table's parts as a person meets them
// (docs/specs/database-routines.md, use cases 1, 3 and 4, items 3, 9 and 14), with the real mouse
// and keyboard:
// - U and a click place a function, its name written in place; a table's Add trigger (its tab)
//   adds a trigger whose function is picked in the side panel; the table's footer badge opens it;
//   the function renamed in the panel renames the trigger's call, and one Ctrl+Z undoes both;
// - S and a click place a sequence, owned by a column picked in the panel; deleting the table
//   takes the sequence along, and Ctrl+Z brings both back.
// Each test puts the notebook back as it found it: one section, one page.
import { expect, test, type Page } from '@playwright/test';
import { E2E } from '../servers.js';
import { boardFrame, pressBoardCorner, query } from '../support/board-view.js';
import { expectDatabaseShown } from '../support/database-page.js';
import { emptyRegions } from '../support/pages.js';

test.setTimeout(60_000);

const ROLE_TABLE = 1;
const ROLE_SEQUENCE = 10;
const ROLE_ROUTINE = 11;

// The pages made by a test, deleted: the first page alone left
async function resetNotebook(): Promise<void> {
  const response = await fetch(`${E2E.apiUrl}/v1/board`);
  const { notebook } = (await response.json()) as {
    notebook: { pages: { id: number; region: number }[] };
  };

  // Their bricks deleted first: a page deleted keeps them (support/pages.ts)

  await emptyRegions(notebook.pages.map((entry) => entry.region));

  for (const entry of notebook.pages.filter((candidate) => candidate.region !== 0)) {
    await fetch(`${E2E.apiUrl}/v1/pages/${String(entry.id)}`, { method: 'DELETE' });
  }
}

// A Database page made through the API, opened
async function openDatabase(page: Page): Promise<void> {
  const response = await fetch(`${E2E.apiUrl}/v1/pages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ section: 1, title: 'Shop', kind: 'diagram', diagram: 'database' }),
  });
  const { id } = (await response.json()) as { id: number };
  await page.goto(`/?page=${String(id)}`);
  await expectDatabaseShown(page);
}

interface Saved {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
}

// The newest brick id: what a test makes comes after it
async function lastId(): Promise<number> {
  const rows = await query<{ id: number | null }>('SELECT max(id) AS id FROM brick', []);
  return rows[0]?.id ?? 0;
}

// The bricks of a role saved since a test began, oldest first
function saved(role: number, since: number): Promise<Saved[]> {
  return query<Saved>(
    'SELECT id, x, y, width, height, text FROM brick WHERE role = ?1 AND id > ?2 ORDER BY id',
    [role, since],
  );
}

// The definitions of a role saved since a test began
async function definitions<T>(role: number, since: number): Promise<T[]> {
  return (await saved(role, since)).map((brick) => JSON.parse(brick.text) as T);
}

interface Table {
  name: string;
  triggers?: { name: string; function: string }[];
}

// A screen point of the board, from its centre
async function boardPoint(page: Page, dx: number, dy: number): Promise<{ x: number; y: number }> {
  const host = await boardFrame(page);
  return { x: host.x + host.width / 2 + dx, y: host.y + host.height / 2 + dy };
}

const panel = (page: Page) => page.getByRole('complementary', { name: 'Database panel' });
const nameField = (page: Page) => page.getByTestId('database-name');

// A block placed with its tool's key and a click there, its name written and kept
async function place(
  page: Page,
  key: string,
  at: { x: number; y: number },
  name: string,
): Promise<void> {
  await page.keyboard.press(key);
  await page.mouse.click(at.x, at.y);
  await expect(nameField(page)).toBeVisible();
  await page.keyboard.press('Control+a');
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await expect(nameField(page)).toBeHidden();
}

test.beforeEach(resetNotebook);
test.afterEach(resetNotebook);

test('a trigger runs a function placed with U; its badge opens it, a rename follows', async ({
  page,
}) => {
  await openDatabase(page);
  const since = await lastId();
  await pressBoardCorner(page);

  // A table, its first column folded; a function to its right
  const tableAt = await boardPoint(page, -320, -160);
  await place(page, 't', tableAt, 'orders');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  const functionAt = await boardPoint(page, 80, -160);
  await place(page, 'u', functionAt, 'touch');
  await expect
    .poll(async () => (await definitions<{ name: string }>(ROLE_ROUTINE, since)).map((f) => f.name))
    .toEqual(['touch']);

  // The table selected by its header; the panel's + Trigger; the function picked in the panel
  await page.mouse.click(tableAt.x + 40, tableAt.y + 14);
  await panel(page).getByRole('button', { name: '+ Trigger' }).click();
  await panel(page).getByRole('combobox', { name: 'Function' }).selectOption('touch');
  const triggers = async () =>
    (await definitions<Table>(ROLE_TABLE, since))[0]?.triggers?.map((t) => [t.name, t.function]);
  await expect.poll(triggers).toEqual([['orders_trigger_1', 'touch']]);

  // The footer's badge (its first, 12 in from the border, in the 28 under the rows) opens the
  // trigger in the panel, from a fresh selection elsewhere
  const [table] = await saved(ROLE_TABLE, since);
  const [fn] = await saved(ROLE_ROUTINE, since);

  if (!table || !fn) {
    throw new Error('The table and the function were not saved');
  }

  const scale = (functionAt.x - tableAt.x) / (fn.x - table.x);
  await pressBoardCorner(page);
  await page.mouse.click(
    tableAt.x + (1 + 12 + 8) * scale,
    tableAt.y + (table.height - 1 - 14) * scale,
  );
  await expect(panel(page).getByRole('textbox', { name: 'Name' }).last()).toHaveValue(
    'orders_trigger_1',
  );

  // The function renamed in its panel: the trigger calls the new name, in the same step
  await page.mouse.click(functionAt.x + 40, functionAt.y + 14);
  const name = panel(page).getByRole('textbox', { name: 'Name' });
  await name.fill('touch_row');
  await name.press('Enter');
  await expect.poll(triggers).toEqual([['orders_trigger_1', 'touch_row']]);

  // One Ctrl+Z puts both back
  await pressBoardCorner(page);
  await page.keyboard.press('Control+z');
  await expect.poll(triggers).toEqual([['orders_trigger_1', 'touch']]);
  expect((await definitions<{ name: string }>(ROLE_ROUTINE, since))[0]?.name).toBe('touch');
});

test('a sequence placed with S is owned by a column, and goes with its table', async ({ page }) => {
  await openDatabase(page);
  const since = await lastId();
  await pressBoardCorner(page);

  const tableAt = await boardPoint(page, -320, -160);
  await place(page, 't', tableAt, 'invoices');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await place(page, 's', await boardPoint(page, 80, -160), 'invoice_number');

  // Owned by the table's id, picked in the panel
  await panel(page).getByRole('combobox', { name: 'Owned by' }).selectOption('invoices.id');
  const sequences = async () =>
    (
      await definitions<{ name: string; owner: { table: string; column: string } | null }>(
        ROLE_SEQUENCE,
        since,
      )
    ).map((s) => [s.name, s.owner?.table, s.owner?.column]);
  await expect.poll(sequences).toEqual([['invoice_number', 'invoices', 'id']]);

  // The table deleted: its sequence with it; Ctrl+Z brings both back
  await page.mouse.click(tableAt.x + 40, tableAt.y + 14);
  await page.keyboard.press('Delete');
  await expect.poll(sequences).toEqual([]);
  expect(await saved(ROLE_TABLE, since)).toEqual([]);
  await page.keyboard.press('Control+z');
  await expect.poll(sequences).toEqual([['invoice_number', 'invoices', 'id']]);
});
