// What a database does and who may touch it, from an agent to the page and back (docs/specs/database-behaviour.md,
// step BE1), in the real app:
// - a database of the size of a real one drawn by one call, read back as it was given, its views on the board;
// - what is no block, a role, changed in the page: saved, undone with the blocks it changed by one Ctrl+Z, what an
//   agent wrote meanwhile kept; the agent's own undo followed by the page.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { readPageDef, type PageDef } from '@applied/contracts/database';
import { E2E } from '../servers.js';
import { call, reset } from '../support/agents.js';
import { expect, test } from '../support/test.js';

test.setTimeout(60_000);
test.beforeEach(reset);
test.afterEach(reset);

// The part of `window.__database` the tests use (apps/web/src/database/)
interface Hooks {
  __database?: () =>
    | {
        model: {
          tables: Map<string, unknown>;
          views: Map<string, unknown>;
          page: PageDef;
        };
        edit: (
          make: (draft: { page: PageDef; setPage: (page: PageDef) => void }) => boolean,
        ) => Promise<boolean>;
      }
    | undefined;
}

type Change = Record<string, unknown> & { op: string; name?: string; schema?: string };

// packages/contracts/scripts/database-behaviour-fixture.mjs
const LIBRARIES = JSON.parse(
  readFileSync(
    new URL('../../../packages/contracts/fixtures/database-behaviour.json', import.meta.url),
    'utf8',
  ),
) as Change[];

async function drawn(page: Page, changes: object[]): Promise<number> {
  await fetch(`${E2E.apiUrl}/v1/agents`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'write' }),
  });
  const made = await call('create_page', { title: 'Libraries', kind: 'database' });
  const id = Number(made.value['page']);
  await edited(id, changes);
  await page.goto(`/?stats&page=${String(id)}`);
  await expect(page.getByRole('button', { name: 'Arrange', exact: true })).toBeVisible();
  await page.locator('canvas').focus();
  await page.keyboard.press('Shift+Digit1');
  return id;
}

async function edited(id: number, changes: object[]): Promise<void> {
  const done = await call('edit_database', { page: id, changes });
  expect(done.error, JSON.stringify(done.value)).toBe(false);
}

// What the server holds of the page itself, and the role of the first table's first right
async function stored(id: number): Promise<{ roles: string[]; right: string | undefined }> {
  const read = (await (await fetch(`${E2E.apiUrl}/v1/pages/${String(id)}/database`)).json()) as {
    page: string;
    tables: { definition: string }[];
  };
  const table = JSON.parse(read.tables[0]?.definition ?? '{}') as { rights?: { role: string }[] };

  return {
    roles: (readPageDef(read.page)?.roles ?? []).map(({ name }) => name),
    right: table.rights?.[0]?.role,
  };
}

// The names of the roles as the page has them
const shown = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    ((window as unknown as Hooks).__database?.()?.model.page.roles ?? []).map(({ name }) => name),
  );

// An edit of what is no block, as the page's panel will make it
const editPage = (page: Page, roles: PageDef['roles']): Promise<boolean | undefined> =>
  page.evaluate(
    (roles) =>
      (window as unknown as Hooks).__database?.()?.edit((draft) => {
        draft.setPage({ ...draft.page, roles });
        return true;
      }),
    roles,
  );

test('holds a real database drawn by an agent, and gives it back', async ({ page }) => {
  const id = await drawn(page, LIBRARIES);
  const read = (await call('read_database', { page: id })).value as Record<string, Change[]>;

  for (const [op, list] of [
    ['add_table', 'tables'],
    ['add_view', 'views'],
    ['add_function', 'functions'],
    ['add_role', 'roles'],
  ] as const) {
    const given = LIBRARIES.filter((change) => change.op === op);
    expect(read[list]).toHaveLength(given.length);

    for (const change of given) {
      const { columns, ...rest } = change;
      const said = Object.fromEntries(Object.entries(rest).filter(([field]) => field !== 'op'));
      const now = read[list]?.find(
        (one) =>
          one.name === change.name &&
          one.schema === change.schema &&
          one['takes'] === change['takes'],
      );
      expect(now).toMatchObject(said);
      expect(now?.['columns'] ?? []).toHaveLength((columns as unknown[] | undefined)?.length ?? 0);
    }
  }

  const seen = await page.evaluate(() => {
    const model = (window as unknown as Hooks).__database?.()?.model;
    return [model?.tables.size, model?.views.size, model?.page.functions.length];
  });
  expect(seen).toEqual([25, 18, 41]);

  // A view is selected, named and moved as any block
  const layers = page.getByRole('tree', { name: 'Layers of the page' });
  await layers.getByRole('treeitem', { name: 'lending.loan_open' }).click();
  await expect(
    page
      .getByRole('complementary', { name: 'Inspector' })
      .getByText('View', { exact: true })
      .first(),
  ).toBeVisible();
});

test('undoes a change of the page itself with its blocks, an agent beside', async ({ page }) => {
  const id = await drawn(page, [
    { op: 'add_role', name: 'desk' },
    {
      op: 'add_table',
      name: 'loan',
      columns: [{ name: 'id', type: 'uuid', key: true }],
      rights: [{ role: 'desk', can: ['select'] }],
    },
  ]);
  await expect.poll(() => shown(page)).toEqual(['desk']);
  const role = { id: 1, name: 'counter', purpose: '', state: 'inPlace' } as const;
  expect(await editPage(page, [role])).toBe(true);
  await expect.poll(() => stored(id)).toEqual({ roles: ['counter'], right: 'counter' });

  // What an agent writes comes to the page, and is not taken away by the undo of the person's step
  await edited(id, [{ op: 'add_role', name: 'report' }]);
  await expect.poll(() => shown(page)).toEqual(['counter', 'report']);
  await page.locator('canvas').focus();
  await page.keyboard.press('Control+z');
  await expect.poll(() => stored(id)).toEqual({ roles: ['desk', 'report'], right: 'desk' });
  expect(await shown(page)).toEqual(['desk', 'report']);
  await page.keyboard.press('Control+y');
  await expect.poll(() => stored(id)).toEqual({ roles: ['counter', 'report'], right: 'counter' });

  // The agent's step undone from its menu: followed too
  await edited(id, [{ op: 'delete_role', role: 'report' }]);
  await expect.poll(() => shown(page)).toEqual(['counter']);
  await fetch(`${E2E.apiUrl}/v1/agents/undo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  await expect.poll(() => shown(page)).toEqual(['counter', 'report']);
});
