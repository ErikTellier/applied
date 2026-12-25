// What a database page does as a whole (docs/specs/database-diagram.md, step DB4), with the real mouse:
// - a group moved with its tables, a table dropped in it joins it and dragged out leaves it, its own panel;
// - a group drawn round an enum holds it, and each group drawn has a tint of its own;
// - Arrange: the tables placed by their relations in a block a screen holds, in one step undone at once;
// - the marks listed, one gone to and gone once put right; what is planned shown alone;
// - the search: two schemas told apart, a column gone to; the layers saying the schema too;
// - the level of detail shown in well under a second.
import type { Page } from '@playwright/test';
import type { TableDef } from '@applied/contracts/database';
import { E2E } from '../servers.js';
import { call, reset } from '../support/agents.js';
import { ask } from '../support/inspector.js';
import { boardFrame, zoomTo } from '../support/board-view.js';
import { hideStats, readStats } from '../support/stats.js';
import { expect, test } from '../support/test.js';
import { toCheck, tree } from '../support/tree.js';

test.setTimeout(60_000);
test.beforeEach(reset);
test.afterEach(reset);

interface Placed {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  color: number;
  parent: number | null;
  /** A group's. */
  name: string;
  definition: string;
}

const stored = async (id: number): Promise<Record<'tables' | 'types' | 'groups', Placed[]>> =>
  (await (await fetch(`${E2E.apiUrl}/v1/pages/${String(id)}/database`)).json()) as Record<
    'tables' | 'types' | 'groups',
    Placed[]
  >;

async function tableOf(id: number, name: string): Promise<Placed> {
  const { tables } = await stored(id);
  const found = tables.find((one) => (JSON.parse(one.definition) as TableDef).name === name);

  if (!found) {
    throw new Error(`No table ${name}`);
  }

  return found;
}

const ID = { name: 'id', type: 'uuid', key: true };

// A database page drawn by an agent, opened, all of it in view
async function drawn(page: Page, changes: object[]): Promise<number> {
  await fetch(`${E2E.apiUrl}/v1/agents`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'write' }),
  });
  const made = await call('create_page', { title: 'Shop', kind: 'database' });
  const id = Number(made.value['page']);
  const done = await call('edit_database', { page: id, changes });
  expect(done.error, JSON.stringify(done.value)).toBe(false);
  await page.goto(`/?stats&page=${String(id)}`);
  await expect(page.getByRole('button', { name: 'Arrange', exact: true })).toBeVisible();
  await page.locator('canvas').focus();
  await page.keyboard.press('Shift+Digit1');
  await rest(page);
  return id;
}

async function rest(page: Page): Promise<void> {
  let last = '';
  await expect
    .poll(
      async () => {
        const { centerX, centerY, scale } = await readStats(page);
        const now = JSON.stringify([centerX, centerY, scale]);
        const still = now === last;
        last = now;
        return still;
      },
      { intervals: [400] },
    )
    .toBe(true);
}

async function screen(page: Page, x: number, y: number): Promise<[number, number]> {
  const frame = await boardFrame(page);
  const { centerX, centerY, scale } = await readStats(page);
  return [
    frame.x + frame.width / 2 + (x - centerX) * scale,
    frame.y + frame.height / 2 + (y - centerY) * scale,
  ];
}

async function drag(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 4 });
  await page.mouse.move(...to, { steps: 4 });
  await page.mouse.up();
}

test('a group moves its tables, takes one dropped in it and lets go one dragged out', async ({
  page,
}) => {
  const id = await drawn(page, [
    { op: 'add_table', name: 'customers', columns: [ID] },
    { op: 'add_table', name: 'orders', columns: [ID, { name: 'at', references: 'customers' }] },
    { op: 'add_table', name: 'logs', columns: [ID] },
    { op: 'add_group', name: 'Sales', tables: ['customers', 'orders'] },
  ]);
  const group = async (): Promise<Placed> => {
    const [one] = (await stored(id)).groups;

    if (!one) {
      throw new Error('No group');
    }

    return one;
  };
  const sales = await group();
  const logs = await tableOf(id, 'logs');
  // By its header, its middle to the group's
  const from = await screen(page, logs.x + 200, logs.y + 12);
  const middle = await screen(
    page,
    sales.x + sales.width / 2 - logs.width / 2 + 200,
    sales.y + sales.height / 2 - logs.height / 2 + 12,
  );
  await drag(page, from, middle);
  await expect.poll(async () => (await tableOf(id, 'logs')).parent).toBe(sales.id);
  await drag(page, middle, from);
  await expect.poll(async () => (await tableOf(id, 'logs')).parent ?? null).toBeNull();

  // A click on its ground selects it, a drag then moves it with what it holds
  // The drags near the board's side moved the view
  await page.keyboard.press('Shift+Digit1');
  await rest(page);
  const ground = await screen(page, sales.x + 12, sales.y + sales.height - 12);
  const before = await tableOf(id, 'orders');
  await page.mouse.click(...ground);
  await expect(page.getByRole('heading', { name: 'Sales' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Fill' })).toHaveCount(0);
  await drag(page, ground, [ground[0] + 60, ground[1] - 40]);
  await expect.poll(async () => (await tableOf(id, 'orders')).x - before.x).toBeGreaterThan(10);

  const name = page.getByRole('textbox', { name: 'Name' });
  await name.fill('Shop');
  await name.press('Enter');
  await ask(page, 'State');
  await page.getByRole('button', { name: 'Planned', exact: true }).click();
  await expect
    .poll(async () => {
      const { name: said, definition } = await group();
      return [said, (JSON.parse(definition) as { state?: string }).state];
    })
    .toEqual(['Shop', 'planned']);
});

test('a group drawn round an enum holds it, each group with a tint of its own', async ({
  page,
}) => {
  const id = await drawn(page, [
    { op: 'add_table', name: 'orders', columns: [ID] },
    { op: 'add_enum', name: 'states', values: ['new', 'sent'] },
  ]);
  const { tables, types } = await stored(id);
  await zoomTo(page, 100);
  await page.locator('canvas').focus();
  await rest(page);

  for (const { x, y, width, height } of [...types, ...tables]) {
    await page.keyboard.press('g');
    await drag(
      page,
      await screen(page, x - 12, y - 12),
      await screen(page, x + width + 12, y + height + 12),
    );
    // A new frame has its name open
    await page.keyboard.press('Escape');
    await rest(page);
  }

  await expect.poll(async () => (await stored(id)).groups.length).toBe(2);
  const { groups, types: held } = await stored(id);
  expect(groups.map(({ color }) => color)).toEqual([7, 2]);
  await expect.poll(async () => (await stored(id)).types[0]?.parent).toBe(groups[0]?.id);
  expect(held[0]?.color).toBe(types[0]?.color);
});

test('arranges the tables by their relations in one step, undone in one', async ({ page }) => {
  const names = Array.from({ length: 12 }, (_, i) => `t${String(i)}`);
  const id = await drawn(
    page,
    names.map((name, i) => ({
      op: 'add_table',
      name,
      x: 0,
      y: i * 400,
      columns: [ID, ...(i === 0 ? [] : [{ name: 'of', references: `t${String((i - 1) >> 1)}` }])],
    })),
  );
  const boxes = async (): Promise<[number, number, number, number][]> =>
    (await stored(id)).tables.map(({ x, y, width, height }) => [x, y, width, height]);
  const before = await boxes();
  const proportion = (all: [number, number, number, number][]): number => {
    const side = (at: 0 | 1): number =>
      Math.max(...all.map((box) => box[at] + box[at === 0 ? 2 : 3])) -
      Math.min(...all.map((box) => box[at]));
    return side(0) / side(1);
  };
  expect(proportion(before)).toBeLessThan(0.2);
  await page.getByRole('button', { name: 'Arrange', exact: true }).click();
  await expect.poll(async () => proportion(await boxes())).toBeGreaterThan(0.9);
  await rest(page);
  // Seen whole, larger than the column was. The figure counts the bricks of the chunks, which those just
  // moved join a moment later
  await expect.poll(async () => (await readStats(page)).drawn).toBe(12);
  const after = await boxes();
  const over = after.some(([x, y, w, h], i) =>
    after.some(
      ([x2, y2, w2, h2], j) => i !== j && x < x2 + w2 && x2 < x + w && y < y2 + h2 && y2 < y + h,
    ),
  );
  expect(over).toBe(false);

  await page.locator('canvas').focus();
  await page.keyboard.press('Control+z');
  await expect.poll(boxes).toEqual(before);
});

test('lists what may be a slip, goes there, and shows one state alone', async ({ page }) => {
  await drawn(page, [
    { op: 'add_table', name: 'users', purpose: 'Who signs in', columns: [ID] },
    {
      op: 'add_table',
      name: 'keys',
      state: 'planned',
      columns: [ID, { name: 'label' }, { name: 'user_id', references: 'users' }],
    },
  ]);
  const found = await toCheck(page);
  await expect(
    found
      .getByRole('group', { name: 'Not described' })
      .getByRole('option', { name: /^keys.*not described/u }),
  ).toBeVisible();
  const slip = found.getByRole('option', { name: /^keys\.label.*no type/u });
  await slip.click();
  await expect(page.getByRole('heading', { name: 'label', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Type/u }).click();
  await page.keyboard.type('text');
  await page.keyboard.press('Enter');
  await page.locator('canvas').focus();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  // Put right, it is listed no more
  await toCheck(page);
  await expect(found.getByRole('group', { name: 'Not described' })).toBeVisible();
  await expect(slip).toHaveCount(0);
  // Always light: no Dark to choose, but the background is
  await expect(page.getByRole('region', { name: 'Background' })).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Dark' })).toHaveCount(0);

  const planned = page.getByRole('button', { name: 'What is planned' });
  await planned.click();
  await expect(planned).toHaveAttribute('aria-pressed', 'true');
  const lit = () =>
    page.evaluate(
      () =>
        (
          window as unknown as {
            __database?: () => { view: { lit?: { blocks: Set<string> } } } | undefined;
          }
        ).__database?.()?.view.lit?.blocks.size,
    );
  await expect.poll(lit).toBe(1);
  await page.getByRole('button', { name: 'All of them' }).click();
  await expect.poll(lit).toBeUndefined();
});

test('finds a column by the search, two schemas told apart', async ({ page }) => {
  await drawn(page, [
    {
      op: 'add_table',
      name: 'session',
      schema: 'auth',
      columns: [ID, { name: 'seen_at', type: 'timestamp' }],
    },
    { op: 'add_table', name: 'session', schema: 'admin', columns: [ID] },
  ]);
  await hideStats(page);
  const layers = page.getByRole('tree', { name: 'Layers of the page' });
  await expect(layers.getByRole('treeitem', { name: 'auth.session' })).toBeVisible();
  await expect(layers.getByRole('treeitem', { name: 'admin.session' })).toBeVisible();

  await tree(page)
    .getByRole('button', { name: /^Search/u })
    .click();
  await page.getByRole('combobox', { name: 'Search the pages' }).fill('session');
  await expect(page.getByRole('option', { name: 'auth.session' })).toBeVisible();
  await expect(page.getByRole('option', { name: 'admin.session' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Search the pages' }).fill('seen');
  await page.getByRole('option', { name: /seen_at.*auth\.session/u }).click();
  await expect(page.getByRole('heading', { name: 'seen_at', exact: true })).toBeVisible();
});

test('shows another level of detail in well under a second', async ({ page }) => {
  await drawn(
    page,
    Array.from({ length: 40 }, (_, i) => ({
      op: 'add_table',
      name: `t${String(i)}`,
      columns: [ID, { name: 'a', type: 'text' }, { name: 'b', type: 'text' }],
    })),
  );
  const took = await page.evaluate(async () => {
    const heights = (): number[] =>
      [
        ...((
          window as unknown as {
            __database?: () => { model: { tables: Map<string, { height: number }> } } | undefined;
          }
        )
          .__database?.()
          ?.model.tables.values() ?? []),
      ].map(({ height }) => height);
    const [was] = heights();
    const start = performance.now();
    document.querySelector<HTMLElement>('[aria-label="Names alone"]')?.click();

    while (heights().some((height) => height === was) && performance.now() - start < 10_000) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    return performance.now() - start;
  });
  // Around 0.15 s on a computer that does nothing else, 2 s when it waited for the board's next poll
  expect(took).toBeLessThan(1_000);
});
