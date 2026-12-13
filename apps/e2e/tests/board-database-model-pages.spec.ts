// One database model on several pages as a person meets it (docs/specs/database-model-pages.md,
// use cases 1, 3, 4, 5, 6 and 7), with the real mouse and keyboard on a model an agent made:
// - New view in the tree's menu of the page: a view under its main page, marked, the picker open;
//   two tables ticked and added, their relation drawn; one undo takes them off;
// - an edit on a view is on the main page; a hint points at a table elsewhere and adds it;
// - Delete on a view removes from the page only; Shift+Delete asks, then deletes from every
//   page; undo gives the copies back everywhere;
// - a table made on a view is on the main page too; its undo takes it off both;
// - a main page deleted with its views, asked first; one undo gives them all back.
// Each test puts the notebook back as it found it: one section, one page.
import { expect, test, type Page } from '@playwright/test';
import { E2E } from '../servers.js';
import { boardFrame, query } from '../support/board-view.js';
import { expectDatabaseShown } from '../support/database-page.js';
import { emptyRegions } from '../support/pages.js';
import { readStats } from '../support/stats.js';

test.setTimeout(90_000);

const ROLE_TABLE = 1;

interface Listed {
  pages: {
    id: number;
    parent: number;
    region: number;
    title: string;
    settings?: Record<string, unknown>;
  }[];
}

async function notebook(): Promise<Listed> {
  const response = await fetch(`${E2E.apiUrl}/v1/board`);
  return ((await response.json()) as { notebook: Listed }).notebook;
}

// Agents off and the pages made deleted, views with their main pages
async function reset(): Promise<void> {
  await fetch(`${E2E.apiUrl}/v1/agents`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'off' }),
  });
  const { pages } = await notebook();

  // Their bricks deleted first: a page deleted keeps them (support/pages.ts)
  await emptyRegions(pages.map((entry) => entry.region));

  for (const entry of pages.filter((candidate) => candidate.region !== 0)) {
    await fetch(`${E2E.apiUrl}/v1/pages/${String(entry.id)}?with_views=true`, {
      method: 'DELETE',
    });
  }
}

// One MCP tool called as an agent would
async function call(name: string, args: Record<string, unknown>): Promise<unknown> {
  const state = (await (await fetch(`${E2E.apiUrl}/v1/agents`)).json()) as {
    setup: { config: string };
  };
  const authorization = (
    JSON.parse(state.setup.config) as {
      mcpServers: { applied: { headers: { Authorization: string } } };
    }
  ).mcpServers.applied.headers.Authorization;
  const response = await fetch(`${E2E.apiUrl}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: authorization },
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
    throw new Error(`${name}: ${text}`);
  }

  return JSON.parse(text) as unknown;
}

// Shop, a Database page with customers, orders and payments, made by an agent; with `view`, a
// view Billing holding `placed`. The ids of the pages
async function shop(placed?: string[]): Promise<{ main: number; view: number | undefined }> {
  await fetch(`${E2E.apiUrl}/v1/agents`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'write' }),
  });
  const made = await fetch(`${E2E.apiUrl}/v1/pages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ section: 1, title: 'Shop', kind: 'diagram', diagram: 'database' }),
  });
  const main = ((await made.json()) as { id: number }).id;
  await call('edit_database', {
    page: main,
    operations: [
      { op: 'add_table', name: 'customers', columns: [{ name: 'id', type: 'uuid', pk: true }] },
      {
        op: 'add_table',
        name: 'orders',
        columns: [
          { name: 'id', type: 'uuid', pk: true },
          { name: 'customer_id', type: 'uuid', not_null: true },
        ],
      },
      {
        op: 'add_table',
        name: 'payments',
        columns: [
          { name: 'id', type: 'uuid', pk: true },
          { name: 'order_id', type: 'uuid', not_null: true },
        ],
      },
      { op: 'relate', from: 'orders.customer_id', to: 'customers.id' },
      { op: 'relate', from: 'payments.order_id', to: 'orders.id' },
    ],
  });

  if (!placed) {
    return { main, view: undefined };
  }

  const view = await fetch(`${E2E.apiUrl}/v1/pages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ view_of: main, title: 'Billing' }),
  });
  const id = ((await view.json()) as { id: number }).id;

  if (placed.length > 0) {
    await call('edit_database', { page: id, operations: [{ op: 'place', tables: placed }] });
  }

  return { main, view: id };
}

interface Saved {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
}

// The page's model as the API answers it: objects and relations, each with its copies by page
interface Model {
  objects: { role: number; name: string; copies: { page: number; id: number }[] }[];
  relations: { copies: { page: number; id: number }[] }[];
}

async function modelOf(page: number): Promise<Model> {
  const response = await fetch(`${E2E.apiUrl}/v1/models/${String(page)}`);
  return (await response.json()) as Model;
}

// The tables' names on a page, sorted
async function tablesOn(page: number): Promise<string[]> {
  const model = await modelOf(page);
  return model.objects
    .filter((object) => object.role === ROLE_TABLE)
    .filter((object) => object.copies.some((copy) => copy.page === page))
    .map((object) => object.name)
    .sort();
}

// The relation arrows on a page
async function relationsOn(page: number): Promise<number> {
  const model = await modelOf(page);
  return model.relations.filter((relation) => relation.copies.some((copy) => copy.page === page))
    .length;
}

// A table of a page, as saved
async function tableOn(page: number, name: string): Promise<Saved> {
  const model = await modelOf(page);
  const id = model.objects
    .find((object) => object.name === name)
    ?.copies.find((copy) => copy.page === page)?.id;
  const rows = await query<Saved>('SELECT id, x, y, width, height, text FROM brick WHERE id = ?1', [
    id ?? 0,
  ]);
  const found = rows[0];

  if (!found) {
    throw new Error(`No ${name} on page ${String(page)}`);
  }

  return found;
}

// A page opened, its board drawn
async function open(page: Page, id: number): Promise<void> {
  await page.goto(`/?page=${String(id)}&stats`);
  await expectDatabaseShown(page);
  // The view settled on the page's contents, its bricks drawn
  let last = '';
  await expect
    .poll(async () => {
      const stats = await readStats(page);
      const now = `${String(stats.centerX)},${String(stats.centerY)},${String(stats.scale)}`;
      const settled = now === last && stats.drawn > 0;
      last = now;
      return settled;
    })
    .toBe(true);
}

// A table's header clicked: the table selected
async function clickTable(page: Page, table: Saved): Promise<void> {
  // The view's centre is the canvas's, narrower than the board's area beside the side panel
  const frame = await page.getByTestId('board-host').locator('canvas').first().boundingBox();

  if (!frame) {
    throw new Error('The board is not shown');
  }

  const stats = await readStats(page);
  const x = frame.x + frame.width / 2 + (table.x + 40 - stats.centerX) * stats.scale;
  const y = frame.y + frame.height / 2 + (table.y + 18 - stats.centerY) * stats.scale;
  await page.mouse.click(x, y);
}

// The tree's menu of a page opened: its row hovered shows its "⋯"
async function pageMenu(page: Page, title: string): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Notebook' })
    .getByRole('button', { name: title, exact: true })
    .hover();
  await page.getByRole('button', { name: `More for page ${title}` }).click();
}

test.beforeEach(reset);
test.afterAll(reset);

test('a view made from the page list, two tables added with the picker, undone', async ({
  page,
}) => {
  const { main } = await shop();
  await open(page, main);

  await pageMenu(page, 'Shop');
  await page.getByRole('menuitem', { name: 'New view' }).click();

  // The view, under its main page, marked; the picker open on the model's tables
  await expect
    .poll(async () => (await notebook()).pages.find((entry) => entry.parent === main)?.title)
    .toBe('Shop – view');
  const view = (await notebook()).pages.find((entry) => entry.parent === main)?.id ?? 0;
  expect((await notebook()).pages.find((entry) => entry.id === view)?.settings).toEqual({
    model: main,
  });
  await expect(page.getByTestId('view-mark')).toHaveAttribute('title', 'View of Shop');
  const picker = page.getByTestId('model-picker');
  await expect(picker).toBeVisible();
  await expect(picker.getByRole('checkbox')).toHaveCount(3);

  // Typed, ticked with Space, the next one by ↓, added with Enter
  await page.keyboard.type('o');
  await expect(picker.getByRole('checkbox')).toHaveCount(2);
  await page.keyboard.press(' ');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press(' ');
  await page.keyboard.press('Enter');
  await expect(picker).toBeHidden();
  await expect.poll(() => tablesOn(view)).toEqual(['customers', 'orders']);
  await expect.poll(() => relationsOn(view)).toBe(1);
  // The main page is as it was
  expect(await tablesOn(main)).toEqual(['customers', 'orders', 'payments']);

  // One undo takes them off the view
  await page.keyboard.press('Control+z');
  await expect.poll(() => tablesOn(view)).toEqual([]);
  await expect.poll(() => relationsOn(view)).toBe(0);
});

test('an edit on a view is on the main page; a hint adds the table elsewhere', async ({ page }) => {
  const { main, view = 0 } = await shop(['orders']);
  await open(page, view);

  // The hint of orders' relation to customers, which is not on the view
  const hint = page.getByTestId('model-hint').filter({ hasText: '→ customers' });
  await expect(hint).toBeVisible();

  // The table renamed in the side panel: the main page's copy too
  await clickTable(page, await tableOn(view, 'orders'));
  const panel = page.getByRole('complementary', { name: 'Database panel' });
  const name = panel.getByRole('textbox', { name: 'Name' }).first();
  await name.fill('purchases');
  await name.press('Enter');
  await expect.poll(() => tablesOn(main)).toEqual(['customers', 'payments', 'purchases']);
  // The panel lists the pages it is on
  await expect(panel.getByLabel('Pages')).toContainText('Shop');
  await expect(panel.getByLabel('Pages')).toContainText('Billing');

  // The hint's menu adds customers to this page, the relation drawn
  await hint.click();
  await page.getByRole('menuitem', { name: 'Add customers to this page' }).click();
  await expect.poll(() => tablesOn(view)).toEqual(['customers', 'purchases']);
  await expect.poll(() => relationsOn(view)).toBe(1);
  // The board kept its keys: one undo takes it off this page only
  await page.keyboard.press('Control+z');
  await expect.poll(() => tablesOn(view)).toEqual(['purchases']);
  expect(await tablesOn(main)).toEqual(['customers', 'payments', 'purchases']);
});

test('Delete on a view removes from the page; Shift+Delete deletes from the model', async ({
  page,
}) => {
  const { main, view = 0 } = await shop(['orders', 'payments']);
  await open(page, view);

  // Delete: off the view, still in the model
  await clickTable(page, await tableOn(view, 'payments'));
  await page.keyboard.press('Delete');
  await expect.poll(() => tablesOn(view)).toEqual(['orders']);
  expect(await tablesOn(main)).toEqual(['customers', 'orders', 'payments']);
  await page.keyboard.press('Control+z');
  await expect.poll(() => tablesOn(view)).toEqual(['orders', 'payments']);
  await expect.poll(() => relationsOn(view)).toBe(1);

  // Shift+Delete: asked, then off every page
  await clickTable(page, await tableOn(view, 'payments'));
  await page.keyboard.press('Shift+Delete');
  const ask = page.getByRole('alertdialog', { name: 'Delete from model' });
  await expect(ask).toContainText('Delete payments from the model? It is on Shop and Billing.');
  await ask.getByRole('button', { name: 'Delete' }).click();
  await expect.poll(() => tablesOn(view)).toEqual(['orders']);
  await expect.poll(() => tablesOn(main)).toEqual(['customers', 'orders']);
  await expect.poll(() => relationsOn(main)).toBe(1);

  // One undo gives it back on both pages, with its relation
  await page.keyboard.press('Control+z');
  await expect.poll(() => tablesOn(view)).toEqual(['orders', 'payments']);
  await expect.poll(() => tablesOn(main)).toEqual(['customers', 'orders', 'payments']);
  await expect.poll(() => relationsOn(main)).toBe(2);
  await expect.poll(() => relationsOn(view)).toBe(1);
});

test('a table made on a view is on the main page too; its undo takes it off both', async ({
  page,
}) => {
  const { main, view = 0 } = await shop(['orders']);
  await open(page, view);

  const frame = await boardFrame(page);
  await page.keyboard.press('t');
  await page.mouse.click(frame.x + frame.width / 2 + 200, frame.y + frame.height / 2 + 200);
  const field = page.getByTestId('database-name');
  await expect(field).toBeVisible();
  await page.keyboard.press('Control+a');
  // A name the model holds elsewhere is refused
  await page.keyboard.type('customers');
  await expect(page.getByRole('alert')).toContainText('customers');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('refunds');
  await page.keyboard.press('Enter');
  await expect(field).toBeHidden();

  await expect.poll(() => tablesOn(view)).toContain('refunds');
  await expect.poll(() => tablesOn(main)).toContain('refunds');

  // Back to before the table (its name and first column are steps of their own): off both pages
  await page.keyboard.press('Escape');
  for (let i = 0; i < 4 && (await tablesOn(view)).length > 1; i += 1) {
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(500);
  }
  await expect.poll(() => tablesOn(view)).toEqual(['orders']);
  await expect.poll(() => tablesOn(main)).toEqual(['customers', 'orders', 'payments']);
});

test('a main page deleted with its views, asked first; one undo gives them back', async ({
  page,
}) => {
  const { main, view = 0 } = await shop(['orders']);
  await open(page, main);

  await pageMenu(page, 'Shop');
  await page.getByRole('menuitem', { name: 'Delete page…' }).click();
  await expect(page.getByText('Delete “Shop” and its 1 view?')).toBeVisible();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect
    .poll(async () => (await notebook()).pages.filter((entry) => entry.region !== 0).length)
    .toBe(0);

  await page.keyboard.press('Control+z');
  await expect
    .poll(async () =>
      (await notebook()).pages
        .filter((entry) => entry.region !== 0)
        .map((entry) => entry.id)
        .sort(),
    )
    .toEqual([main, view].sort());
  expect(await tablesOn(view)).toEqual(['orders']);
  expect(await tablesOn(main)).toEqual(['customers', 'orders', 'payments']);
});
