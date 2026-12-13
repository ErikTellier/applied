// Database detail levels as a person meets them (docs/specs/database-detail-levels.md, use cases
// 1 to 6), with the real keyboard on a schema an agent drew:
// - Alt+2 shows every table at Keys in one undo, its key and the column a relation joins kept;
//   Alt+3 leaves the names only, the relation's ends on the headers; Ctrl+Z puts them back;
// - Ctrl+F (the palette) finds a column by its name (never by a JSON key), and the pick opens it
//   in the panel;
// - F focuses on the table's neighbours, F again goes one relation further, Escape ends it;
// - two tables selected, F shows the path between them in the panel.
// Each test puts the notebook back as it found it: one section, one page.
import { expect, test, type Page } from '@playwright/test';
import { E2E } from '../servers.js';
import { boardFrame, pressBoardCorner, query } from '../support/board-view.js';
import { expectDatabaseShown } from '../support/database-page.js';
import { emptyRegions } from '../support/pages.js';

test.setTimeout(60_000);

interface Listed {
  pages: { id: number; region: number }[];
}

// Agents off, and the pages made by a test deleted: the first page alone left
async function reset(): Promise<void> {
  await agents('off');
  const response = await fetch(`${E2E.apiUrl}/v1/board`);
  const { pages } = ((await response.json()) as { notebook: Listed }).notebook;

  // Their bricks deleted first: a page deleted keeps them (support/pages.ts)

  await emptyRegions(pages.map((entry) => entry.region));

  for (const entry of pages.filter((candidate) => candidate.region !== 0)) {
    await fetch(`${E2E.apiUrl}/v1/pages/${String(entry.id)}`, { method: 'DELETE' });
  }
}

// The agents' mode, as File › Agents sets it
async function agents(mode: 'off' | 'write'): Promise<void> {
  await fetch(`${E2E.apiUrl}/v1/agents`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode }),
  });
}

// One MCP tool called as a client would, with the token the agents' setup gives
async function call(name: string, args: Record<string, unknown>): Promise<unknown> {
  const state = (await (await fetch(`${E2E.apiUrl}/v1/agents`)).json()) as {
    setup: { config: string };
  };
  const { Authorization } = (
    JSON.parse(state.setup.config) as {
      mcpServers: { applied: { headers: { Authorization: string } } };
    }
  ).mcpServers.applied.headers;
  const response = await fetch(`${E2E.apiUrl}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  const body = (await response.json()) as {
    result: { isError?: boolean; content: { text: string }[] };
  };
  const text = body.result.content[0]?.text ?? '';

  if (body.result.isError === true) {
    throw new Error(text);
  }

  return JSON.parse(text);
}

// A Database page drawn by an agent with these operations, opened; agents off again
async function openSchema(page: Page, operations: unknown[]): Promise<void> {
  await agents('write');
  const made = (await call('create_page', {
    title: 'Shop',
    kind: 'diagram',
    type: 'database',
  })) as { page: number };
  await call('edit_database', { page: made.page, operations });
  await agents('off');
  await page.goto(`/?page=${String(made.page)}`);
  await expectDatabaseShown(page);
  await pressBoardCorner(page);
}

interface Saved {
  id: number;
  height: number;
  text: string;
}

// A table as saved, by name
async function table(name: string): Promise<Saved> {
  const rows = await query<Saved>(
    "SELECT id, height, text FROM brick WHERE role = 1 AND json_extract(text, '$.name') = ?1",
    [name],
  );
  const found = rows.at(-1);

  if (!found) {
    throw new Error(`No table ${name}`);
  }

  return found;
}

// The relation's end on orders, as a fraction of its height
async function relationStart(): Promise<number> {
  const rows = await query<{ start_at: number }>(
    'SELECT start_at FROM arrow WHERE role = 4 ORDER BY id DESC LIMIT 1',
    [],
  );
  return rows[0]?.start_at ?? Number.NaN;
}

const panel = (page: Page) => page.getByRole('complementary', { name: 'Database panel' });

const SHOP = [
  {
    op: 'add_table',
    name: 'customers',
    columns: [
      { name: 'id', type: 'int', pk: true },
      { name: 'name', type: 'text' },
      { name: 'email', type: 'text' },
    ],
  },
  {
    op: 'add_table',
    name: 'orders',
    columns: [
      { name: 'id', type: 'int', pk: true },
      { name: 'customer_id', type: 'int' },
      { name: 'total', type: 'int' },
      { name: 'note', type: 'text' },
    ],
  },
  {
    op: 'add_table',
    name: 'products',
    columns: [
      { name: 'id', type: 'int', pk: true },
      { name: 'title', type: 'text' },
    ],
  },
  { op: 'relate', from: 'orders.customer_id', to: 'customers.id' },
];

test.beforeEach(reset);
test.afterEach(reset);

test('compacts the page in one undo, finds a column by name and focuses on it', async ({
  page,
}) => {
  await openSchema(page, SHOP);
  const full = await table('orders');

  // Alt+2: every table at Keys, orders keeping id and customer_id; one undo puts all back
  await page.keyboard.press('Alt+2');
  await expect.poll(async () => (await table('orders')).text).toContain('"detail":"keys"');
  const keys = await table('orders');
  expect(keys.text).toContain('"linked":[2]');
  expect(keys.height).toBeLessThan(full.height);
  expect((await table('customers')).text).toContain('"detail":"keys"');
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await table('orders')).height).toBe(full.height);
  expect((await table('customers')).text).not.toContain('detail');

  // Alt+3: the names only, the relation's end on orders' header
  await page.keyboard.press('Alt+3');
  await expect.poll(async () => (await table('orders')).text).toContain('"detail":"header"');
  const header = await table('orders');
  await expect.poll(relationStart).toBeCloseTo((1 + 22) / header.height, 4);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await table('orders')).height).toBe(full.height);

  // Ctrl+F, Ctrl+K's palette: "customer_id" finds the column, by name, its type in grey; a JSON
  // key finds nothing
  await page.keyboard.press('Control+f');
  const search = page.getByRole('combobox', { name: 'Search pages, texts and commands' });
  await search.fill('"type"');
  await expect(page.getByText('Nothing found')).toBeVisible();
  await search.fill('customer_id');
  const result = page.getByRole('option').filter({ hasText: 'orders.customer_id' });
  await expect(result).toContainText('column · int');
  await result.click();
  await expect(panel(page).getByRole('textbox', { name: 'Name' }).last()).toHaveValue(
    'customer_id',
  );

  // F: orders and its neighbour lit, the focus in the panel; F again one relation further;
  // Escape ends it
  await pressBoardCorner(page);
  await page.keyboard.press('Control+f');
  await search.fill('orders');
  await page
    .getByRole('option')
    .filter({ hasText: /^orders/ })
    .first()
    .click();
  // Selected once the view has flown to it
  await expect(panel(page).getByRole('textbox', { name: 'Name' }).first()).toHaveValue('orders');
  await page.keyboard.press('f');
  const focus = panel(page).getByLabel('Focus', { exact: true });
  await expect(focus).toBeVisible();
  await expect(focus.getByRole('button', { name: '1', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('f');
  await expect(focus.getByRole('button', { name: '2', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('Escape');
  await expect(focus).toBeHidden();
});

test('shows the path between two tables selected', async ({ page }) => {
  await openSchema(page, [...SHOP.slice(0, 2), ...SHOP.slice(3)]);
  // A marquee around both tables, from the board's empty side, under the page's title
  const frame = await boardFrame(page);
  await page.mouse.move(frame.x + 30, frame.y + 200);
  await page.mouse.down();
  await page.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2, { steps: 5 });
  await page.mouse.move(frame.x + frame.width - 30, frame.y + frame.height - 70, { steps: 5 });
  await page.mouse.up();
  // The two tables and their relation: F takes the tables, and shows the path between them
  await expect(panel(page).getByText('3 selected')).toBeVisible();
  await page.keyboard.press('f');
  const path = panel(page).getByLabel('Path', { exact: true }).first();
  await expect(path).toContainText('Path: 1 relation');
  await expect(path).toContainText('orders.customer_id');
  await page.keyboard.press('Escape');
  await expect(path).toBeHidden();
});
