// How a database page looks and answers to the pointer (docs/specs/database-diagram.md, step DB2), with the
// real mouse:
// - the row under the pointer, its handles and its grip; what it is tied to lit, the rest dimmed, and all lit
//   again once the pointer has left;
// - what a column is for said whole beside it;
// - nothing lit nor said over a text being written, and the button that adds a column;
// - a table selected keeps its ties lit, and has no handle to size or turn it;
// - a table dragged takes its relation, and one undo puts it back;
// - the page's panel shows less of the tables, the relations staying on them, and one table more.
import type { Page } from '@playwright/test';
import { E2E } from '../servers.js';
import { call, reset } from '../support/agents.js';
import { ask } from '../support/inspector.js';
import { boardFrame } from '../support/board-view.js';
import { readStats } from '../support/stats.js';
import { expect, test } from '../support/test.js';

test.setTimeout(60_000);
test.beforeEach(reset);
test.afterEach(reset);

const PURPOSE =
  'The customer who placed it, and pays for it: never the one it is sent to, who may be anyone and is on the parcel';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

// The part of `window.__database` the tests use (apps/web/src/database/)
interface Hooks {
  __database?: () =>
    | {
        model: {
          tables: Map<string, { key: string; def: { name: string } }>;
          relations: Map<string, unknown>;
        };
        view: {
          pointed: { kind: string; part?: { part: string; column?: number } } | undefined;
          lit: { blocks: Set<string>; relations: Set<string> } | undefined;
          placed: (key: string) =>
            | {
                block: Box;
                layout: { width: number; height: number; rows: { column: number; box: Box }[] };
              }
            | undefined;
        };
      }
    | undefined;
  __board?: {
    arrows: { get: (key: string) => { route: ArrayLike<number>; count: number } | undefined };
  };
  __selection?: { selected: Set<string>; turnHandle: (scale: number) => unknown };
}

// Three tables made by an agent, two of them tied, opened
async function openShop(page: Page): Promise<void> {
  await fetch(`${E2E.apiUrl}/v1/agents`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'write' }),
  });
  const id = { name: 'id', type: 'uuid', key: true };
  const made = await call('create_page', { title: 'Shop', kind: 'database' });
  const drawn = await call('edit_database', {
    page: Number(made.value['page']),
    changes: [
      { op: 'add_table', name: 'customers', columns: [id, { name: 'name', type: 'text' }] },
      { op: 'add_table', name: 'countries', columns: [id] },
      {
        op: 'add_table',
        name: 'orders',
        columns: [
          id,
          { name: 'placed_on', type: 'date' },
          { name: 'customer_id', references: 'customers', purpose: PURPOSE },
        ],
      },
    ],
  });
  expect(drawn.error, JSON.stringify(drawn.value)).toBe(false);
  await page.goto(`/?stats&page=${String(made.value['page'])}`);
  // Shown, and the view on them come to rest
  let last = '';
  await expect
    .poll(
      async () => {
        const now = JSON.stringify(await place(page, 'orders'));
        const rests = now === last;
        last = now;
        return rests && now;
      },
      { intervals: [400] },
    )
    .toBeTruthy();
}

// Where a table, or its row at a place, is on the screen: its corner and its size
async function place(page: Page, name: string, row?: number): Promise<Box | undefined> {
  const found = await page.evaluate(
    ([wanted, at]) => {
      const database = (window as unknown as Hooks).__database?.();
      const table = [...(database?.model.tables.values() ?? [])].find(
        ({ def }) => def.name === wanted,
      );
      const placed = table && database?.view.placed(table.key);

      if (!placed) {
        return undefined;
      }

      const { block, layout } = placed;
      const box = at === undefined ? { x: 0, y: 0, ...layout } : layout.rows[at]?.box;

      return (
        box && { x: block.x + box.x, y: block.y + box.y, width: box.width, height: box.height }
      );
    },
    [name, row] as const,
  );

  if (!found) {
    return undefined;
  }

  const frame = await boardFrame(page);
  const { centerX, centerY, scale } = await readStats(page);

  return {
    x: frame.x + frame.width / 2 + (found.x - centerX) * scale,
    y: frame.y + frame.height / 2 + (found.y - centerY) * scale,
    width: found.width * scale,
    height: found.height * scale,
  };
}

async function middle(page: Page, name: string, row?: number): Promise<{ x: number; y: number }> {
  const box = await place(page, name, row);

  if (!box) {
    throw new Error(`${name} is not in view`);
  }

  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

// The names of the tables lit, undefined when nothing is dimmed
const lit = (page: Page): Promise<string[] | undefined> =>
  page.evaluate(() => {
    const database = (window as unknown as Hooks).__database?.();
    const blocks = database?.view.lit?.blocks;

    return (
      blocks && [...blocks].map((key) => database.model.tables.get(key)?.def.name ?? key).sort()
    );
  });

const part = (page: Page): Promise<string | undefined> =>
  page.evaluate(
    () => (window as unknown as Hooks).__database?.()?.view.pointed?.part?.part ?? undefined,
  );

// Where the relation's line starts and ends, in board units
const line = (page: Page): Promise<number[]> =>
  page.evaluate(() => {
    const hooks = window as unknown as Hooks;
    const [key = ''] = hooks.__database?.()?.model.relations.keys() ?? [];
    const entry = hooks.__board?.arrows.get(key);
    const route = [...Array.from(entry?.route ?? [])].slice(0, (entry?.count ?? 0) * 2);
    return [...route.slice(0, 2), ...route.slice(-2)].map(Math.round);
  });

test('lights the row under the pointer and what it is tied to', async ({ page }) => {
  await openShop(page);
  const row = await middle(page, 'orders', 2);
  await page.mouse.move(row.x, row.y, { steps: 3 });
  await expect.poll(() => lit(page)).toEqual(['customers', 'orders']);
  await expect(page.getByTestId('purpose-card')).toContainText(PURPOSE);

  // Its handle at the side, its grip past it, then nothing over the board
  const box = await place(page, 'orders', 2);
  await page.mouse.move(box?.x ?? 0, row.y);
  await expect.poll(() => part(page)).toBe('handle');
  await page.mouse.move((box?.x ?? 0) - 15 * ((box?.height ?? 26) / 26), row.y);
  await expect.poll(() => part(page)).toBe('grip');
  await page.mouse.move((box?.x ?? 0) - 60, row.y);
  await expect.poll(() => part(page)).toBeUndefined();
  await expect.poll(() => lit(page)).toBeUndefined();
  await expect(page.getByTestId('purpose-card')).toBeHidden();
});

test('leaves the board as it is while a text is written, and adds a column from the button', async ({
  page,
}) => {
  await openShop(page);
  const row = await middle(page, 'orders', 2);
  await page.mouse.move(row.x, row.y, { steps: 3 });
  await expect.poll(() => lit(page)).toEqual(['customers', 'orders']);
  await expect(page.getByTestId('purpose-card')).toBeVisible();
  const box = await place(page, 'orders', 2);
  await page.mouse.dblclick((box?.x ?? 0) + 45 * ((box?.height ?? 26) / 26), row.y);
  await expect(page.getByRole('textbox', { name: 'Column name' })).toHaveValue('customer_id');
  await expect.poll(() => lit(page)).toBeUndefined();
  await expect(page.getByTestId('purpose-card')).toBeHidden();
  await page.keyboard.press('Escape');
  // The column selected has its ties lit again
  await expect.poll(() => lit(page)).toEqual(['customers', 'orders']);

  const table = await place(page, 'orders');
  const foot = (table?.y ?? 0) + (table?.height ?? 0);
  await page.mouse.move(row.x, foot - 12);
  await page.mouse.move((table?.x ?? 0) + (table?.width ?? 0) / 2, foot, { steps: 3 });
  await expect.poll(() => part(page)).toBe('add');
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.getByRole('textbox', { name: 'Column name' })).toHaveValue('');
});

test('keeps the ties of a selected table lit, without a handle to size or turn it', async ({
  page,
}) => {
  await openShop(page);
  const header = await place(page, 'customers');
  await page.mouse.click((header?.x ?? 0) + (header?.width ?? 0) / 2, (header?.y ?? 0) + 8);
  await page.mouse.move((header?.x ?? 0) + 5, (header?.y ?? 0) - 80);
  await expect.poll(() => lit(page)).toEqual(['customers', 'orders']);
  expect(
    await page.evaluate(() => {
      const selection = (window as unknown as Hooks).__selection;
      return [selection?.selected.size, selection?.turnHandle(1)];
    }),
  ).toEqual([1, undefined]);

  // Its corner pulled moves it or selects around it: its size stays
  const corner = {
    x: (header?.x ?? 0) + (header?.width ?? 0),
    y: (header?.y ?? 0) + (header?.height ?? 0),
  };
  await page.mouse.move(corner.x + 5, corner.y + 5);
  await page.mouse.down();
  await page.mouse.move(corner.x + 80, corner.y + 60, { steps: 4 });
  await page.mouse.up();
  const after = await place(page, 'customers');
  expect(after?.width).toBeCloseTo(header?.width ?? 0, 1);
  expect(after?.height).toBeCloseTo(header?.height ?? 0, 1);
});

test('drags a table with its relation, undone in one step', async ({ page }) => {
  await openShop(page);
  await expect.poll(async () => (await line(page)).length).toBe(4);
  const before = await line(page);
  const from = await place(page, 'orders');
  const [x, y] = [(from?.x ?? 0) + (from?.width ?? 0) / 2, (from?.y ?? 0) + 8];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 30, y + 40, { steps: 5 });
  await page.mouse.up();
  await expect
    .poll(async () => ((await place(page, 'orders'))?.y ?? 0) - (from?.y ?? 0))
    .toBeGreaterThan(30);
  expect(await line(page)).not.toEqual(before);
  await page.keyboard.press('Control+z');
  await expect.poll(() => line(page)).toEqual(before);
});

test('switches how much is shown, of the page then of one table', async ({ page }) => {
  await openShop(page);
  await expect.poll(async () => (await line(page)).length).toBe(4);
  const heights = (): Promise<(number | undefined)[]> =>
    page.evaluate(() => {
      const database = (window as unknown as Hooks).__database?.();
      return [...(database?.model.tables.values() ?? [])].map(
        ({ key }) => database?.view.placed(key)?.layout.height,
      );
    });
  await page.getByRole('button', { name: 'Names alone' }).click();
  await expect.poll(heights).toEqual([30, 30, 30]);
  // At once on the tables' names, before the server has baked them, and after
  const at = async (): Promise<boolean> => {
    const [, y0 = 0, , y1 = 0] = await line(page);
    const tops = await page.evaluate(() => {
      const database = (window as unknown as Hooks).__database?.();
      return [...(database?.model.tables.values() ?? [])].map(
        ({ key }) => database?.view.placed(key)?.block.y ?? 0,
      );
    });
    return [y0, y1].every((end) => tops.some((top) => Math.abs(end - (top + 15)) <= 1));
  };
  await expect.poll(at, { timeout: 900 }).toBe(true);
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const database = (window as unknown as Hooks).__database?.();
          return [...(database?.model.tables.values() ?? [])].map(
            ({ key }) => database?.view.placed(key)?.block.height,
          );
        }),
      { timeout: 20_000 },
    )
    .toEqual([30, 30, 30]);
  expect(await at()).toBe(true);

  const header = await middle(page, 'orders');
  await page.mouse.click(header.x, header.y);
  await ask(page, 'How much is shown');
  await page.getByRole('button', { name: 'Every column' }).click();
  await expect.poll(async () => (await heights()).filter((one) => one === 30).length).toBe(2);
  await page.getByRole('button', { name: 'Shown as the page' }).click();
  await expect.poll(heights).toEqual([30, 30, 30]);
});
