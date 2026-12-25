// A database drawn by the hand (docs/specs/database-diagram.md, step DB3), with the real keyboard and mouse:
// - use case 1: three tables, their columns and two relations, from an empty page, one drag a relation;
// - a text is written where it is read, at another zoom too, and Escape leaves it as it was;
// - the keys of the column selected, a row dragged, the "+", each one step of the history;
// - a key of two columns joined whole; a relation drawn from a table's edge makes its column;
// - the inspector's panels, and a table renamed in the layers;
// - what the hand finds on the way: the keyboard back to the board, the whole page seen, a table's panel.
import type { Page } from '@playwright/test';
import type { RelationDef, TableDef } from '@applied/contracts/database';
import { E2E } from '../servers.js';
import { call, reset } from '../support/agents.js';
import { ask } from '../support/inspector.js';
import { boardFrame, zoomTo } from '../support/board-view.js';
import { hideStats, readStats, type BoardStats } from '../support/stats.js';
import { expect, test } from '../support/test.js';
import { tree } from '../support/tree.js';

test.setTimeout(60_000);
test.beforeEach(reset);
test.afterEach(reset);

interface Stored {
  tables: { x: number; y: number; width: number; height: number; definition: string }[];
  relations: { definition: string }[];
}

async function stored(id: number): Promise<Stored> {
  const response = await fetch(`${E2E.apiUrl}/v1/pages/${String(id)}/database`);
  return (await response.json()) as Stored;
}

// Definitions as stored leave out what is as in a new one
const defOf = (one: { definition: string }): Partial<TableDef> & Pick<TableDef, 'name'> =>
  JSON.parse(one.definition) as TableDef;

// A table as stored in a few words: "orders: id bigint, placed_on date"
async function said(id: number, name: string): Promise<string> {
  const table = (await stored(id)).tables.map(defOf).find((one) => one.name === name);

  return (table?.columns ?? [])
    .map((column) => {
      const size = (column.size as string | undefined) ?? '';
      return `${column.name} ${(column.type as string | undefined) ?? ''}${size === '' ? '' : `(${size})`}`;
    })
    .join(', ');
}

const relations = async (id: number): Promise<RelationDef[]> =>
  (await stored(id)).relations.map(({ definition }) => JSON.parse(definition) as RelationDef);

// A database page made from the tree, empty, the board with the keyboard
async function newDatabase(page: Page): Promise<number> {
  await page.goto('/?stats');
  await tree(page).getByRole('button', { name: 'New page', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Database' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Table (T)' })).toBeVisible();
  await expect.poll(() => page.url()).toMatch(/page=\d+/u);
  await page.locator('canvas').focus();

  return Number(/page=(\d+)/u.exec(page.url())?.[1]);
}

// A table written from the keyboard alone: its name, then a column a line
async function writeTable(page: Page, name: string, columns: [string, string][]): Promise<void> {
  await page.keyboard.press('t');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toBeFocused();
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');

  for (const [column, type] of columns) {
    await page.keyboard.type(column);
    await page.keyboard.press('Tab');
    await page.keyboard.type(type);
    await page.keyboard.press('Enter');
  }

  // An empty name ends the writing
  await page.keyboard.press('Enter');
  await expect(page.locator('.db-field')).toHaveCount(0);
}

// The view once it no longer moves: the figures are read again a few times a second
async function stillView(page: Page): Promise<BoardStats> {
  let last: BoardStats | undefined;
  await expect
    .poll(
      async () => {
        const now = await readStats(page);
        const still = (['centerX', 'centerY', 'scale'] as const).every(
          (figure) => now[figure] === last?.[figure],
        );
        last = now;
        return still;
      },
      { intervals: [500, 500] },
    )
    .toBe(true);

  return last ?? (await readStats(page));
}

// Where a table is in the window, and a row of it, 0 the first
async function placeOf(
  page: Page,
  id: number,
  name: string,
): Promise<{
  x: number;
  y: number;
  scale: number;
  row: (at: number, dx: number) => [number, number];
}> {
  const table = (await stored(id)).tables.find((one) => defOf(one).name === name);

  if (!table) {
    throw new Error(`No table ${name}`);
  }

  const { centerX, centerY, scale } = await stillView(page);
  const frame = await boardFrame(page);
  const x = frame.x + frame.width / 2 + (table.x - centerX) * scale;
  const y = frame.y + frame.height / 2 + (table.y - centerY) * scale;
  const rows = (defOf(table).columns ?? []).length;
  // Under its last row, the card's edge
  const first = table.height - 5 - rows * 26;

  return {
    x,
    y,
    scale,
    // From the left side, or from the right one when negative
    row: (at, dx) => [
      x + (dx < 0 ? table.width + dx : dx) * scale,
      y + (first + at * 26 + 13) * scale,
    ],
  };
}

async function drag(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  await page.mouse.move(from[0] + 30, from[1]);
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 4 });
  await page.mouse.move(...to, { steps: 4 });
  await page.mouse.up();
}

test('three tables and two relations, by the keyboard and a drag each', async ({ page }) => {
  const id = await newDatabase(page);
  await writeTable(page, 'customers', [
    ['name', 'te'],
    ['email', 'varchar(80)'],
  ]);
  await writeTable(page, 'orders', [
    ['placed_on', 'date'],
    ['customer_id', 'bigi'],
  ]);
  await writeTable(page, 'payments', [['amount', 'numeric(12,2)']]);
  await expect.poll(() => said(id, 'payments')).toBe('id bigint, amount numeric(12,2)');
  expect(await said(id, 'customers')).toBe('id bigint, name text, email varchar(80)');
  expect(await said(id, 'orders')).toBe('id bigint, placed_on date, customer_id bigint');

  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+Digit1');
  await zoomTo(page, 100);

  // From a column to another, by the handle at its side
  const customers = await placeOf(page, id, 'customers');
  const orders = await placeOf(page, id, 'orders');
  await drag(page, orders.row(2, -1), customers.row(0, 100));
  await expect.poll(async () => (await relations(id)).length).toBe(1);
  expect((await relations(id))[0]).toMatchObject({ pairs: [[3, 1]] });

  // From a key onto a table: the column that points is made there
  const payments = await placeOf(page, id, 'payments');
  await drag(page, orders.row(0, 1), [payments.x + 100, payments.y + 15]);
  await expect.poll(async () => (await relations(id)).length).toBe(2);
  expect(await said(id, 'payments')).toBe('id bigint, amount numeric(12,2), order_id bigint');

  // One step: the relation and its column
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await relations(id)).length).toBe(1);
  expect(await said(id, 'payments')).toBe('id bigint, amount numeric(12,2)');
});

test('writes a text where it is read, at every zoom', async ({ page }) => {
  const id = await newDatabase(page);
  await writeTable(page, 'customers', [['name', 'text']]);
  await expect.poll(() => said(id, 'customers')).toBe('id bigint, name text');

  for (const percent of [50, 100, 200]) {
    await zoomTo(page, percent);
    const table = await placeOf(page, id, 'customers');
    await page.mouse.dblclick(...table.row(1, 45));
    const field = page.getByRole('textbox', { name: 'Column name' });
    await expect(field).toBeFocused();
    const box = await field.boundingBox();
    // The text starts where the row's does, its middle on the row's
    expect(Math.abs((box?.x ?? 0) + 5 * table.scale - table.row(1, 33)[0])).toBeLessThan(1.5);
    expect(Math.abs((box?.y ?? 0) + (box?.height ?? 0) / 2 - table.row(1, 33)[1])).toBeLessThan(
      1.5,
    );
    await page.keyboard.type(`at_${String(percent)}`);
    await page.keyboard.press('Escape');
    await expect(field).toHaveCount(0);
  }

  expect(await said(id, 'customers')).toBe('id bigint, name text');
  const table = await placeOf(page, id, 'customers');
  await page.mouse.dblclick(...table.row(1, -20));
  await page.getByRole('option', { name: 'timestamptz' }).click();
  await expect.poll(() => said(id, 'customers')).toBe('id bigint, name timestamptz');
});

test('changes, moves, adds and deletes columns, a step each', async ({ page }) => {
  const id = await newDatabase(page);
  await writeTable(page, 'customers', [
    ['name', 'text'],
    ['email', 'text'],
  ]);
  const whole = 'id bigint, name text, email text';
  await expect.poll(() => said(id, 'customers')).toBe(whole);
  const email = async (): Promise<string> => {
    const [table] = (await stored(id)).tables;
    const column = (table ? (defOf(table).columns ?? []) : []).find((one) => one.name === 'email');
    return (['key', 'empty', 'unique'] as const).filter((flag) => column?.[flag]).join(' ');
  };

  // Written last, it is the one selected
  await expect(page.getByRole('heading', { name: 'email' })).toBeVisible();
  await page.keyboard.press('u');
  await expect.poll(email).toBe('unique');
  await page.keyboard.press('n');
  await expect.poll(email).toBe('empty unique');
  // A key is never empty
  await page.keyboard.press('k');
  await expect.poll(email).toBe('key unique');
  await page.keyboard.press('k');
  await page.keyboard.press('Alt+ArrowUp');
  await expect.poll(() => said(id, 'customers')).toBe('id bigint, email text, name text');
  await page.keyboard.press('Delete');
  await expect.poll(() => said(id, 'customers')).toBe('id bigint, name text');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect.poll(() => said(id, 'customers')).toBe(whole);

  // The row selected is the one a drag moves
  let table = await placeOf(page, id, 'customers');
  await page.mouse.click(...table.row(2, 50));
  await expect(page.getByRole('heading', { name: 'email' })).toBeVisible();
  await page.mouse.move(...table.row(2, 50));
  await page.mouse.down();
  await page.mouse.move(table.row(0, 50)[0], table.row(0, 50)[1] - 10, { steps: 6 });
  await expect(page.locator('.db-landing')).toBeVisible();
  await page.mouse.up();
  await expect.poll(() => said(id, 'customers')).toBe('email text, id bigint, name text');

  // The "+" at its foot
  table = await placeOf(page, id, 'customers');
  await page.mouse.click(table.x + 116, table.row(2, 0)[1] + 18);
  await expect(page.getByRole('textbox', { name: 'Column name' })).toBeFocused();
  await page.keyboard.type('phone');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect.poll(() => said(id, 'customers')).toBe('email text, id bigint, name text, phone ');
});

test('the inspector and the layers say the rest of it', async ({ page }) => {
  const id = await newDatabase(page);
  await fetch(`${E2E.apiUrl}/v1/agents`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'write' }),
  });
  const drawn = await call('edit_database', {
    page: id,
    changes: [
      {
        op: 'add_table',
        name: 'seats',
        columns: [
          { name: 'hall', type: 'text', key: true },
          { name: 'number', type: 'integer', key: true },
        ],
      },
      { op: 'add_table', name: 'tickets', columns: [{ name: 'id', type: 'uuid', key: true }] },
    ],
  });
  expect(drawn.error, JSON.stringify(drawn.value)).toBe(false);
  await expect.poll(async () => (await readStats(page)).drawn).toBe(2);
  await page.keyboard.press('Shift+Digit1');
  await zoomTo(page, 100);

  // A relation drawn with its tool from a table to another joins the two columns of the key
  const seats = await placeOf(page, id, 'seats');
  const tickets = await placeOf(page, id, 'tickets');
  await page.locator('canvas').focus();
  await page.keyboard.press('r');
  // Its settings stand above the dock, for what is drawn next
  await expect(page.getByRole('button', { name: 'Many to one' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'One to one' }).click();
  await drag(page, [tickets.x + 100, tickets.y + 15], [seats.x + 100, seats.y + 15]);
  await expect.poll(async () => (await relations(id))[0]?.pairs.length).toBe(2);
  expect((await relations(id))[0]).toMatchObject({ fromEnd: 'one', toEnd: 'one' });
  await expect(page.getByRole('button', { name: 'Not enforced' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'tickets to seats' })).toBeVisible();
  await page.getByRole('button', { name: /^On delete/u }).click();
  await page.getByRole('menuitemradio', { name: 'Deletes these rows too' }).click();
  await expect.poll(async () => (await relations(id))[0]?.onDelete).toBe('cascade');
  await ask(page, 'Enforced');
  await page.getByRole('switch', { name: 'Enforced' }).click();
  await expect.poll(async () => (await relations(id))[0]?.unenforced).toBe(true);

  // A table: what the whiteboard says of a shape is not there
  await page.mouse.click(tickets.x + 100, tickets.y + 15);
  await expect(page.getByRole('heading', { name: 'tickets' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Fill' })).toHaveCount(0);
  const purpose = page.getByRole('textbox', { name: 'Description', exact: true });
  await purpose.fill('One seat, one evening');
  await purpose.press('Enter');
  await ask(page, 'Index');
  await page.getByRole('button', { name: 'Add an index' }).click();
  const rows = page.getByRole('textbox', { name: 'Rows' });
  await rows.fill('cancelled_at is null');
  await rows.press('Enter');
  await expect
    .poll(async () => (await stored(id)).tables.map(defOf).find(({ name }) => name === 'tickets'))
    .toMatchObject({
      purpose: 'One seat, one evening',
      indexes: [{ condition: 'cancelled_at is null' }],
    });

  // Its name in the layers is its definition's
  await hideStats(page);
  await page
    .getByRole('tree', { name: 'Layers of the page' })
    .getByRole('treeitem', { name: 'tickets', exact: true })
    .getByText('tickets')
    .dblclick();
  await page.keyboard.type('bookings');
  await page.keyboard.press('Enter');
  await expect.poll(() => said(id, 'bookings')).toContain('id uuid');
});

for (const [kind, tool, left] of [
  ['Database', 'Table (T)', 'Escape'],
  ['Database', 'Table (T)', 'Enter'],
  ['Whiteboard', 'Text (T)', 'Escape'],
] as const) {
  test(`gives the keyboard to a new ${kind} once its name is left by ${left}`, async ({ page }) => {
    await page.goto('/?stats');
    await tree(page).getByRole('button', { name: 'New page', exact: true }).click();
    await page.getByRole('menuitem', { name: kind }).click();
    await expect(tree(page).getByRole('textbox')).toBeFocused();

    if (left === 'Enter') {
      // Written, it is on its way to the server for a while: the board does not wait for it
      await page.route('**/v1/pages/*', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 1_500));
        await route.continue();
      });
      await page.keyboard.type('Orders');
    }

    await page.keyboard.press(left);
    await page.keyboard.press('t');
    await expect(page.getByRole('button', { name: tool })).toHaveAttribute('aria-pressed', 'true', {
      timeout: 1_000,
    });
    await page.unrouteAll({ behavior: 'wait' });
  });
}

test('sees the whole page, a table made a moment ago with it', async ({ page }) => {
  await newDatabase(page);
  const frame = await boardFrame(page);
  // The page is far from the first one, whose centre the stats say until its first frame
  await expect
    .poll(async () => {
      const at = await readStats(page);
      return Math.hypot(at.centerX, at.centerY);
    })
    .toBeGreaterThan(1e6);
  const { centerX, centerY } = await stillView(page);
  await page.keyboard.press('t');
  await page.mouse.click(frame.x + 200, frame.y + frame.height - 200);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+Digit1');
  // At once, before the server says what the page holds: it goes to the table, down on the left
  const seen = await stillView(page);
  expect(centerX - seen.centerX).toBeGreaterThan(200);
  expect(seen.centerY - centerY).toBeGreaterThan(100);
});

test('shows the panel of a table dragged after its relation is redone', async ({ page }) => {
  const id = await newDatabase(page);
  await writeTable(page, 'customers', []);
  await writeTable(page, 'orders', []);
  await expect.poll(() => said(id, 'orders')).toBe('id bigint');
  const customers = await placeOf(page, id, 'customers');
  const orders = await placeOf(page, id, 'orders');
  await drag(page, customers.row(0, 1), [orders.x + 100, orders.y + 15]);
  await expect.poll(async () => (await relations(id)).length).toBe(1);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await relations(id)).length).toBe(0);
  await page.keyboard.press('Control+y');
  await expect.poll(async () => (await relations(id)).length).toBe(1);
  await drag(page, [orders.x + 100, orders.y + 15], [orders.x + 160, orders.y + 95]);
  await expect(page.getByRole('heading', { name: 'orders', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Columns' })).toBeVisible();
});
