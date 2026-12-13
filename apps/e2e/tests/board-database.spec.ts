// Database pages as a person meets them (docs/specs/diagram-pages.md, use cases 1 to 3 and the
// acceptance criteria 1 to 5), with the real mouse and keyboard:
// - Add page's ▾ makes a Database page through the Data family, and the window of every type
//   makes one too; Home holds the Database tools, not a whiteboard's shapes;
// - Table (T) and a click place a table, its name typed, Enter adding a column after another;
// - a table without a key is a problem: the count at the board's foot, the panel's line, a click
//   on it selecting the table; a column selected shows the Column tab, and K makes it the key,
//   which clears the problem, its name then drawn bold as the DBML tools draw a key; the table
//   is outlined in red while it has the problem;
// - a table is made at the table block's size (docs/specs/database-tables.md): 280 wide, padded
//   8, a header of 46 and rows of 36; Fit every table widens it to its widest row, its badge,
//   pills and type measured; the Table tab sets its icon, kept as its frame's text; a dialect
//   chosen in Home is pressed and kept in the page's settings.
// Each test puts the notebook back as it found it: one section, one page.
import { expect, test, type Page } from '@playwright/test';
import { E2E } from '../servers.js';
import { distance, pixelsOf, pressBoardCorner, query, rgb } from '../support/board-view.js';

test.setTimeout(60_000);

interface Listed {
  pages: {
    id: number;
    region: number;
    kind: string;
    diagram?: string | null;
    settings?: { dialect?: string } | null;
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

// The problems' red (apps/web/src/board/selection-overlay.ts, MARK_RED)
const MARK_RED = 0xe5484d;

// How many pixels of the problems' red a strip just above a row holds: a table's mark's outline
// runs there
async function redAbove(page: Page, text: string): Promise<number> {
  const box = await rowText(page, text).boundingBox();

  if (!box) {
    throw new Error(`No row ${text} on the board`);
  }

  const clip = {
    x: Math.round(box.x),
    y: Math.round(box.y - 14),
    width: Math.round(box.width),
    height: 12,
  };
  const pixel = await pixelsOf(page, clip);
  let red = 0;

  for (let y = 0; y < clip.height; y += 1) {
    for (let x = 0; x < clip.width; x += 1) {
      if (distance(pixel(x, y), rgb(MARK_RED)) < 48) {
        red += 1;
      }
    }
  }

  return red;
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

// The old Database tab (Keys first, Fit, the Column tab's flags) and the problems' panel over the
// board are replaced by the side panel and the selection's tabs, which edit through the engine's
// DatabaseEditing (docs/specs/database-editor.md, items 12 and 19). This test drives the old
// engine's rows: it is rewritten with the engine's editing when the parts are merged (the spec's
// Validation).
test.fixme('types a table, marks it without a key, and K makes its key', async ({ page }) => {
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

  // The table outlined in red, above its header
  await expect.poll(() => redAbove(page, 'customers')).toBeGreaterThan(20);

  // A click on the problem selects the table
  await panel.getByRole('button', { name: /customers has no primary key/ }).click();
  await expect(page.getByRole('tab', { name: 'Table' })).toBeVisible();
  await panel.getByRole('button', { name: 'Close the problems' }).click();

  // The email column selected, K: the key, marked by its badge (the name stays regular,
  // docs/specs/database-tables.md, item 4); no problem left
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
  // A key is never null
  await expect(page.getByRole('button', { name: 'Not null' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: 'No problems' })).toBeVisible();
  await expect(rowText(page, 'email').locator('span').first()).toHaveCSS('font-weight', '400');
  await pressBoardCorner(page);
  await expect.poll(() => redAbove(page, 'customers')).toBe(0);
});

// The old Database tab (Keys first, Fit, the Column tab's flags) and the problems' panel over the
// board are replaced by the side panel and the selection's tabs, which edit through the engine's
// DatabaseEditing (docs/specs/database-editor.md, items 12 and 19). This test drives the old
// engine's rows: it is rewritten with the engine's editing when the parts are merged (the spec's
// Validation).
test.fixme('makes a table at the block size, fits it, sets its icon and keeps the dialect', async ({
  page,
}) => {
  const id = await openDatabase(page);
  await pressBoardCorner(page);
  await page.keyboard.press('t');
  const host = await page.getByTestId('board-host').boundingBox();

  if (!host) {
    throw new Error('The board is not shown');
  }

  await page.mouse.click(host.x + host.width / 2 - 120, host.y + host.height / 2 - 80);
  await page.keyboard.type('tags');
  await page.keyboard.press('Enter');
  const long = 'a_long_column_name_to_be_fitted varchar(255) not null check (length(a) > 0)';
  await page.keyboard.type(long);
  await page.keyboard.press('Escape');
  await pressBoardCorner(page);

  // The frame under the header named `tags`, inside its padding of 8: the latest, as other tests'
  // bricks stay in the file
  const table = async (): Promise<{ width: number; height: number; text: string } | undefined> => {
    const rows = await query<{ width: number; height: number; text: string }>(
      `SELECT frame.width, frame.height, frame.text FROM brick frame JOIN brick header
         ON header.role = 2 AND header.text = 'tags'
        AND header.x = frame.x + 8 AND header.y = frame.y + 8
       WHERE frame.role = 1 ORDER BY frame.id DESC LIMIT 1`,
      [],
    );
    return rows[0];
  };
  const rowWidth = async (): Promise<number | undefined> => {
    const rows = await query<{ width: number }>(
      'SELECT width FROM brick WHERE role = 3 AND text = ?1 ORDER BY id DESC LIMIT 1',
      [long],
    );
    return rows[0]?.width;
  };

  // A new table: 280 wide, its two rows under its header, 8 + 46 + 2 × 36 + 8 high
  await expect.poll(async () => (await table())?.width).toBe(280);
  await expect.poll(async () => (await table())?.height).toBe(134);
  await expect.poll(rowWidth).toBe(264);

  // Fit: wider for the long column, its name, two pills and type measured, on the grid of 8;
  // its rows as wide as its inside
  await page.getByRole('button', { name: 'Fit every table to its columns' }).click();
  await expect.poll(async () => (await table())?.width).toBeGreaterThan(280);
  const fitted = (await table())?.width ?? 0;
  expect(fitted % 8).toBe(0);
  await expect.poll(rowWidth).toBe(fitted - 16);

  // The Table tab: an icon chosen, kept as the frame's text
  await clickRow(page, 'tags');
  await expect(page.getByRole('tab', { name: 'Table' })).toBeVisible();
  await page.getByRole('button', { name: 'Icon: Tag' }).click();
  await expect.poll(async () => (await table())?.text).toBe('tag');
  await pressBoardCorner(page);

  // The dialect: Generic until another is chosen, kept in the page's settings
  const dialect = (name: string) => page.getByRole('button', { name: `Dialect: ${name}` });
  await expect(dialect('Generic')).toHaveAttribute('aria-pressed', 'true');
  await dialect('PostgreSQL').click();
  await expect(dialect('PostgreSQL')).toHaveAttribute('aria-pressed', 'true');
  await expect(dialect('Generic')).toHaveAttribute('aria-pressed', 'false');
  await expect
    .poll(async () => (await notebook()).pages.find((entry) => entry.id === id)?.settings?.dialect)
    .toBe('postgresql');
});
