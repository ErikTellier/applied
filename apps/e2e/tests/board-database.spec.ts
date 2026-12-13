// Database pages as a person meets them (docs/specs/diagram-pages.md, use cases 1 to 3 and the
// acceptance criteria 1 to 5), with the real mouse and keyboard:
// - Add page's ▾ makes a Database page through the Data family, and the window of every type
//   makes one too; Home holds the Database tools, not a whiteboard's shapes;
// - Table (T) and a click place a table, its name typed, Enter adding a column after another;
// - a table without a key is a problem: the count at the board's foot, the panel's line, a click
//   on it selecting the table; a column selected shows the Column tab, and K makes it the key,
//   which clears the problem, its name then drawn bold as the DBML tools draw a key.
// Each test puts the notebook back as it found it: one section, one page.
import { expect, test, type Page } from '@playwright/test';
import { E2E } from '../servers.js';
import { pressBoardCorner } from '../support/board-view.js';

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
  await expect(page.getByRole('button', { name: 'Table (T)' })).toBeVisible();
  return id;
}

// A row's text on the board, as the browser draws it near
const rowText = (page: Page, text: string) =>
  page.locator('.brick-text').filter({ hasText: new RegExp(`^${text}`) });

// A click on a row where the board draws it: the texts let the pointer through to the canvas
async function clickRow(page: Page, text: string): Promise<void> {
  const box = await rowText(page, text).boundingBox();

  if (!box) {
    throw new Error(`No row ${text} on the board`);
  }

  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

test.beforeEach(resetNotebook);
test.afterEach(resetNotebook);

test('makes a Database page from the menu and from the window, its tools in Home', async ({
  page,
}) => {
  await page.goto('/');

  // The menu: the Data family's submenu
  await page.getByRole('button', { name: 'Add a page of a kind' }).click();
  await page.getByRole('menuitem', { name: 'Data' }).click();
  await page.getByRole('menuitem', { name: 'Database' }).click();
  await expect(page).toHaveURL(/[?&]page=\d+/);
  await expect(page.getByRole('button', { name: 'Table (T)' })).toBeVisible();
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

test('types a table, marks it without a key, and K makes its key', async ({ page }) => {
  await openDatabase(page);
  await pressBoardCorner(page);

  // Table, a click: its name open; Enter adds a column after the one written
  await page.keyboard.press('t');
  const host = await page.getByTestId('board-host').boundingBox();

  if (!host) {
    throw new Error('The board is not shown');
  }

  await page.mouse.click(host.x + host.width / 2 - 120, host.y + host.height / 2 - 80);
  await page.keyboard.type('customers');
  await page.keyboard.press('Enter');
  await page.keyboard.type('email text unique');
  await page.keyboard.press('Escape');

  // Its first column, `id uuid pk`, deleted: the table has no key
  await clickRow(page, 'id');
  await expect(page.getByRole('tab', { name: 'Column' })).toBeVisible();
  await page.keyboard.press('Delete');

  const count = page.getByRole('button', { name: '1 problem' });
  await expect(count).toBeVisible();
  await count.click();
  const panel = page.getByRole('complementary', { name: 'Problems' });
  await expect(panel).toContainText('customers has no primary key');

  // A click on the problem selects the table
  await panel.getByRole('button', { name: /customers has no primary key/ }).click();
  await expect(page.getByRole('tab', { name: 'Table' })).toBeVisible();
  await panel.getByRole('button', { name: 'Close the problems' }).click();

  // The email column selected, K: the key, drawn bold; no problem left
  await clickRow(page, 'email');
  await expect(page.getByRole('button', { name: 'Primary key (K)' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await page.keyboard.press('k');
  await expect(page.getByRole('button', { name: 'Primary key (K)' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: 'No problems' })).toBeVisible();
  await expect(rowText(page, 'email').locator('span').first()).toHaveCSS('font-weight', '700');
});
