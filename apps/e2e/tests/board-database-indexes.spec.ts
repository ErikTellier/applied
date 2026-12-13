// A table's indexes, checks and generated columns as a person meets them
// (docs/specs/database-indexes.md, use cases 1 to 4), with the real mouse and keyboard:
// - I on a selected column makes an index on it, opened in the side panel; Desc there makes it
//   descending; Ctrl+Z puts each step back;
// - "+ Add check" opens a check, its expression written; Generated on a column disables Default;
// - two indexes alike are found in the Problems tab.
// Each test puts the notebook back as it found it: one section, one page.
import { expect, test, type Page } from '@playwright/test';
import { E2E } from '../servers.js';
import { pressBoardCorner, query } from '../support/board-view.js';
import { expectDatabaseShown } from '../support/database-page.js';
import { emptyRegions } from '../support/pages.js';

test.setTimeout(60_000);

const ROLE_TABLE = 1;

interface Definition {
  name: string;
  columns: { id: number; name: string; default?: string | null; generated?: unknown }[];
  indexes?: {
    id: number;
    unique?: boolean;
    parts: { column: number | null; expr: string | null; desc: boolean }[];
  }[];
  checks?: { id: number; expr: string }[];
}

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

// The newest brick id: what a test makes comes after it
async function lastId(): Promise<number> {
  const rows = await query<{ id: number | null }>('SELECT max(id) AS id FROM brick', []);
  return rows[0]?.id ?? 0;
}

// The first table saved since a test began
async function table(since: number): Promise<Definition | undefined> {
  const rows = await query<{ text: string }>(
    'SELECT text FROM brick WHERE role = ?1 AND id > ?2 ORDER BY id',
    [ROLE_TABLE, since],
  );
  return rows[0] ? (JSON.parse(rows[0].text) as Definition) : undefined;
}

const panel = (page: Page) => page.getByRole('complementary', { name: 'Database panel' });

// A table `orders` placed with T, its columns `id`, `column_1`, `column_2`; `column_2` selected
async function makeOrders(page: Page): Promise<void> {
  await pressBoardCorner(page);
  await page.keyboard.press('t');
  const host = await page.getByTestId('board-host').boundingBox();
  await page.mouse.click((host?.x ?? 0) + 300, (host?.y ?? 0) + 150);
  const name = page.getByTestId('database-name');
  await expect(name).toBeVisible();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('orders');
  await page.keyboard.press('Enter');
  const columnName = panel(page).getByRole('textbox', { name: 'Name' }).last();

  for (const last of [false, true]) {
    await expect(columnName).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(columnName).not.toBeFocused();

    if (!last) {
      await page.keyboard.press('Enter');
    }
  }
}

test.beforeEach(resetNotebook);
test.afterEach(resetNotebook);

test('makes an index with I, descending from the panel, each step undone', async ({ page }) => {
  await openDatabase(page);
  const since = await lastId();
  await makeOrders(page);

  // I: an index on the selected column, opened in the side panel, its name focused
  await page.keyboard.press('i');
  await expect
    .poll(async () => (await table(since))?.indexes?.map((index) => index.parts))
    .toEqual([[{ column: 3, expr: null, desc: false }]]);
  // Its name field, the automatic name as placeholder, focused
  await expect(panel(page).getByPlaceholder('orders_column_2_idx')).toBeFocused();

  // Desc: the part descending
  await panel(page).getByRole('button', { name: 'Desc', exact: true }).click();
  await expect
    .poll(async () => (await table(since))?.indexes?.[0]?.parts)
    .toEqual([{ column: 3, expr: null, desc: true }]);

  // Ctrl+Z twice: ascending, then no index
  await pressBoardCorner(page);
  await page.keyboard.press('Control+z');
  await expect
    .poll(async () => (await table(since))?.indexes?.[0]?.parts)
    .toEqual([{ column: 3, expr: null, desc: false }]);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await table(since))?.indexes).toBeUndefined();
});

test('adds a check and a generated column from the panel', async ({ page }) => {
  await openDatabase(page);
  const since = await lastId();
  await makeOrders(page);

  // The table selected alone: "+ Add check", its expression written
  await page.keyboard.press('Escape');
  await panel(page).getByRole('button', { name: '+ Add check' }).click();
  const expression = panel(page).getByRole('textbox', { name: 'Expression' });
  await expect(expression).toBeFocused();
  await page.keyboard.type('column_1 > 0');
  await page.keyboard.press('Enter');
  await expect
    .poll(async () => (await table(since))?.checks?.map((check) => check.expr))
    .toEqual(['column_1 > 0']);

  // column_2 open: Generated on disables Default, its expression written
  await panel(page).getByRole('list', { name: 'Columns' }).getByText('column_2').click();
  await panel(page).getByRole('button', { name: 'Generated', exact: true }).click();
  await expect(panel(page).getByRole('textbox', { name: 'Default' })).toBeDisabled();
  await expect(panel(page).getByRole('textbox', { name: 'Default' })).toHaveAttribute(
    'placeholder',
    'Generated column',
  );
  const generation = panel(page).getByRole('textbox', { name: 'Expression' });
  await generation.click();
  await page.keyboard.type('column_1 * 2');
  await page.keyboard.press('Enter');
  await expect
    .poll(async () => (await table(since))?.columns[2]?.generated)
    .toEqual({ expr: 'column_1 * 2', stored: true });
});

test('finds two indexes alike in the Problems tab', async ({ page }) => {
  await openDatabase(page);
  const since = await lastId();
  await makeOrders(page);

  // I on column_2; then column_2 picked again in the panel, and I again on the board
  await page.keyboard.press('i');
  await expect.poll(async () => (await table(since))?.indexes?.length).toBe(1);
  await page.keyboard.press('Escape');
  await panel(page).getByRole('list', { name: 'Columns' }).getByText('column_2').click();
  // Its name focused in the panel: Escape folds it, the board's keys back
  const columnName = panel(page).getByRole('textbox', { name: 'Name' }).last();
  await expect(columnName).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(columnName).not.toBeFocused();
  await page.keyboard.press('i');
  await expect.poll(async () => (await table(since))?.indexes?.length).toBe(2);

  await panel(page)
    .getByRole('tab', { name: /Problems/ })
    .click();
  await expect(page.locator('#problems-panel')).toContainText('orders has two indexes alike');
});
