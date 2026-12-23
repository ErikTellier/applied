// The database page as a person and an agent meet it (docs/specs/database-diagram.md, step DB1), with
// the real keyboard and an MCP client played by the test:
// - New page offers Database, and the page made has its icon in the tree;
// - the tables an agent makes show on the open page, and one undo takes the call back;
// - copied and pasted they are named apart, their relations with them, in one step;
// - a table deleted takes its relations, and an undo gives them back;
// - a level of detail changes the tables' size.
import type { Page } from '@playwright/test';
import { E2E } from '../servers.js';
import { call, reset } from '../support/agents.js';
import { readStats } from '../support/stats.js';
import { expect, test } from '../support/test.js';
import { tree } from '../support/tree.js';

test.setTimeout(60_000);
test.beforeEach(reset);
test.afterEach(reset);

interface Read {
  level: string;
  tables: { height: number; definition: string }[];
  relations: unknown[];
}

async function readDatabase(page: number): Promise<Read> {
  const response = await fetch(`${E2E.apiUrl}/v1/pages/${String(page)}/database`);
  return (await response.json()) as Read;
}

// What the page holds as stored: its tables' names and how many relations tie them
async function stored(page: number): Promise<string> {
  const { tables, relations } = await readDatabase(page);
  const names = tables.map(({ definition }) => (JSON.parse(definition) as { name: string }).name);

  return `${names.sort().join(' ')} / ${String(relations.length)}`;
}

// A database page with two tables tied together, made by an agent and opened
async function openShop(page: Page): Promise<number> {
  await fetch(`${E2E.apiUrl}/v1/agents`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'write' }),
  });
  const made = await call('create_page', { title: 'Shop', kind: 'database' });
  expect(made.error, JSON.stringify(made.value)).toBe(false);
  const id = Number(made.value['page']);
  await page.goto(`/?stats&page=${String(id)}`);
  await expect(tree(page).getByRole('button', { name: 'Shop', exact: true })).toBeVisible();
  const drawn = await call('edit_database', {
    page: id,
    changes: [
      { op: 'add_table', name: 'customers', columns: [{ name: 'id', type: 'uuid', key: true }] },
      {
        op: 'add_table',
        name: 'orders',
        columns: [
          { name: 'id', type: 'uuid', key: true },
          { name: 'placed_on', type: 'date' },
          { name: 'customer_id', references: 'customers' },
        ],
      },
    ],
  });
  expect(drawn.error, JSON.stringify(drawn.value)).toBe(false);
  await expect.poll(async () => (await readStats(page)).drawn).toBe(2);

  return id;
}

test('New page makes a database page, its icon in the tree', async ({ page }) => {
  await page.goto('/?stats');
  await tree(page).getByRole('button', { name: 'New page', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Database' }).click();
  await expect(tree(page).locator('[data-kind="database"]')).toHaveCount(1);
});

test('copies, pastes, deletes and undoes tables with their relations', async ({ page }) => {
  const id = await openShop(page);
  const both = 'customers orders / 1';
  expect(await stored(id)).toBe(both);
  // The board takes the keys, and the pointer over it says where to paste
  await page.mouse.click(500, 140);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await expect.poll(() => stored(id)).toBe('customers customers_2 orders orders_2 / 2');
  await page.keyboard.press('Control+z');
  await expect.poll(() => stored(id)).toBe(both);

  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await expect.poll(() => stored(id)).toBe(' / 0');
  await page.keyboard.press('Control+z');
  await expect.poll(() => stored(id)).toBe(both);
});

test('shows less of the tables at another level of detail', async ({ page }) => {
  const id = await openShop(page);
  const heights = async (): Promise<number[]> =>
    (await readDatabase(id)).tables.map(({ height }) => height);
  const whole = await heights();
  const response = await fetch(`${E2E.apiUrl}/v1/pages/${String(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ level: 'names' }),
  });
  expect(response.ok).toBe(true);
  expect(await heights()).toEqual([34, 34]);
  expect(Math.max(...whole)).toBeGreaterThan(100);
});
