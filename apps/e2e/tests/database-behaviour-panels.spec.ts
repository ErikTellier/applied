// What a database does and who may touch it, by the hand in the inspector (docs/specs/database-behaviour.md, step
// BE3), in the real app:
// - a trigger, a right, a rule on the rows, a role, a function and a view's settings added and edited, each one
//   Ctrl+Z, and there again once the page is loaded again;
// - a function opened lights the tables it serves, leads to a trigger, and the trigger leads back to it;
// - a role found by the search opens its line, whatever was selected.
import type { Locator, Page } from '@playwright/test';
import {
  readDefinition,
  readPageDef,
  type PageDef,
  type TableDef,
  type ViewDef,
} from '@applied/contracts/database';
import { E2E } from '../servers.js';
import { call, reset } from '../support/agents.js';
import { ask } from '../support/inspector.js';
import { expect, test } from '../support/test.js';
import { tree } from '../support/tree.js';

test.setTimeout(60_000);
test.beforeEach(reset);
test.afterEach(reset);

interface Hooks {
  __database?: () =>
    | {
        model: {
          tables: Map<string, { def: { name: string } }>;
          views: Map<string, { def: { name: string } }>;
        };
        view: { lit: { blocks: Set<string> } | undefined };
      }
    | undefined;
  __selection?: { selectOnly: (keys: string[]) => void };
}

interface Stored {
  page: PageDef | null;
  loan: TableDef;
  view: ViewDef;
}

// What the server holds, read as the page reads it
async function stored(id: number): Promise<Stored> {
  const read = (await (await fetch(`${E2E.apiUrl}/v1/pages/${String(id)}/database`)).json()) as {
    page: string;
    tables: { definition: string }[];
    views: { definition: string }[];
  };
  const defs = [...read.tables, ...read.views].map(({ definition }) => readDefinition(definition));

  const loan = defs.find((def) => def?.kind === 'table' && def.name === 'loan');
  const view = defs.find((def) => def?.kind === 'view');

  if (loan?.kind !== 'table' || view?.kind !== 'view') {
    throw new Error('The page has lost its table or its view');
  }

  return { page: readPageDef(read.page), loan, view };
}

const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const press = (page: Page, name: string | RegExp): Promise<void> =>
  inspector(page)
    .getByRole('button', { name, ...(typeof name === 'string' ? { exact: true } : {}) })
    .click();
const choose = (page: Page, name: string): Promise<void> =>
  page.getByRole('menuitemradio', { name, exact: true }).click();

async function write(page: Page, name: string, text: string): Promise<void> {
  const field = inspector(page).getByRole('textbox', { name, exact: true });
  await field.fill(text);
  await field.press('Enter');
}

// A block selected on the board, by its name; none for the page itself
const select = (page: Page, name?: string): Promise<void> =>
  page.evaluate((name) => {
    const hooks = window as unknown as Hooks;
    const model = hooks.__database?.()?.model;
    const all = [...(model?.tables ?? []), ...(model?.views ?? [])];
    hooks.__selection?.selectOnly(
      all.filter(([, { def }]) => def.name === name).map(([key]) => key),
    );
  }, name);

const litNames = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const database = (window as unknown as Hooks).__database?.();
    return [...(database?.view.lit?.blocks ?? [])]
      .map((key) => database?.model.tables.get(key)?.def.name ?? '')
      .sort();
  });

async function undo(page: Page): Promise<void> {
  await page.locator('canvas').focus();
  await page.keyboard.press('Control+z');
}

async function openLoans(page: Page): Promise<number> {
  await fetch(`${E2E.apiUrl}/v1/agents`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'write' }),
  });
  const made = await call('create_page', { title: 'Loans', kind: 'database' });
  const id = Number(made.value['page']);
  const key = { name: 'id', type: 'uuid', key: true };
  const drawn = await call('edit_database', {
    page: id,
    changes: [
      { op: 'add_role', name: 'desk' },
      { op: 'add_function', name: 'refuse' },
      { op: 'add_table', name: 'loan', columns: [key, { name: 'back_at', type: 'timestamptz' }] },
      {
        op: 'add_table',
        name: 'fine',
        columns: [key],
        triggers: [{ name: 'no_delete', when: 'before', on: ['delete'], function: 'refuse' }],
      },
      { op: 'add_view', name: 'loan_open', reads: ['loan'] },
    ],
  });
  expect(drawn.error, JSON.stringify(drawn.value)).toBe(false);
  await page.goto(`/?stats&page=${String(id)}`);
  await expect(inspector(page).getByRole('button', { name: 'role desk' })).toBeVisible();
  return id;
}

test("edits a table's triggers, access and rows, each one undo, and keeps them", async ({
  page,
}) => {
  const id = await openLoans(page);
  const loan = async (): Promise<TableDef> => (await stored(id)).loan;
  await select(page, 'loan');

  await ask(page, 'Trigger');
  await press(page, 'Add a trigger');
  await write(page, 'New trigger', 'kept');
  await press(page, 'Deleted');
  await press(page, 'Function: None yet');
  await choose(page, 'refuse');
  await expect
    .poll(async () => (await loan()).triggers)
    .toMatchObject([{ name: 'kept', events: ['insert', 'delete'], function: 'refuse' }]);
  await undo(page);
  await undo(page);
  await expect
    .poll(async () => (await loan()).triggers)
    .toMatchObject([{ name: 'kept', events: ['insert'], function: '' }]);

  await ask(page, 'Who may touch it');
  await press(page, 'Add a role');
  await choose(page, 'desk');
  await press(page, 'desk: Change');
  await press(page, 'rights of desk');
  await press(page, 'Change, which columns');
  await inspector(page)
    .getByRole('group', { name: 'Columns desk changes' })
    .getByRole('button', { name: 'id', exact: true })
    .click();
  await expect
    .poll(async () => (await loan()).rights)
    .toMatchObject([
      { role: 'desk', given: ['select'], partly: [{ action: 'update', columns: [2] }] },
    ]);
  await undo(page);
  await expect
    .poll(async () => (await loan()).rights)
    .toMatchObject([{ role: 'desk', given: ['select', 'update'], partly: [] }]);

  await ask(page, 'Rows each role sees');
  await inspector(page).getByRole('switch', { name: 'Filtered by role' }).click();
  await press(page, 'Add a rule on the rows');
  await write(page, 'New rule on the rows', 'own');
  await write(page, 'Only when of row rule own', 'branch = mine()');
  await write(page, 'Description of row rule own', 'Each branch sees its own');
  await expect
    .poll(async () => (await loan()).policies)
    .toMatchObject([
      { name: 'own', using: 'branch = mine()', purpose: 'Each branch sees its own' },
    ]);
  await undo(page);
  await expect.poll(async () => (await loan()).policies[0]?.purpose).toBe('');

  // The page loaded again says the same
  await page.reload();
  await expect(inspector(page).getByRole('button', { name: 'role desk' })).toBeVisible();
  await select(page, 'loan');
  await expect(inspector(page).getByRole('button', { name: 'trigger kept' })).toBeVisible();
  await expect(inspector(page).getByRole('button', { name: 'desk: Change' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await press(page, 'row rule own');
  await expect(
    inspector(page).getByRole('textbox', { name: 'Only when of row rule own' }),
  ).toHaveValue('branch = mine()');
});

test('edits a role, a function and a view, each one undo, and keeps them', async ({ page }) => {
  const id = await openLoans(page);
  await press(page, 'Add a role');
  await write(page, 'New role', 'report');
  await press(page, 'role report');
  await write(page, 'Description of role report', 'Reads the figures');
  await write(page, 'Name of role report', 'figures');
  const roles = async (): Promise<unknown> => (await stored(id)).page?.roles;
  await expect
    .poll(roles)
    .toMatchObject([{ name: 'desk' }, { name: 'figures', purpose: 'Reads the figures' }]);
  await undo(page);
  await expect.poll(roles).toMatchObject([{ name: 'desk' }, { name: 'report' }]);
  // A name another role has: the old one again
  await write(page, 'Name of role report', 'desk');
  await expect(
    inspector(page).getByRole('textbox', { name: 'Name of role report', exact: true }),
  ).toHaveValue('report');

  await press(page, 'Add a function');
  await write(page, 'New function', 'late');
  await press(page, 'function late()');
  await write(page, 'Takes', 'loan uuid');
  await write(page, 'Gives', 'bigint');
  await inspector(page).getByRole('switch', { name: "Its owner's rights" }).click();
  const functions = async (): Promise<unknown> => (await stored(id)).page?.functions;
  await expect
    .poll(functions)
    .toMatchObject([
      { name: 'refuse' },
      { name: 'late', takes: 'loan uuid', gives: 'bigint', definer: true },
    ]);
  await undo(page);
  await expect
    .poll(functions)
    .toMatchObject([{ name: 'refuse' }, { name: 'late', definer: false }]);

  await select(page, 'loan_open');
  await ask(page, 'Only when');
  await write(page, 'Only when', 'back_at is null');
  await ask(page, 'Rights of who asks');
  await inspector(page).getByRole('switch', { name: 'Rights of who asks' }).click();
  await press(page, 'Columns: All those of loan');
  await choose(page, 'Its own');
  await write(page, 'New column', 'days');
  const view = async (): Promise<ViewDef> => (await stored(id)).view;
  await expect
    .poll(view)
    .toMatchObject({ condition: 'back_at is null', caller: true, columns: [{ name: 'days' }] });
  await undo(page);
  await expect.poll(async () => (await view()).columns).toEqual([]);

  await page.reload();
  await expect(inspector(page).getByRole('button', { name: 'role report' })).toBeVisible();
  await expect(
    inspector(page).getByRole('button', { name: 'function late(loan uuid)' }),
  ).toBeVisible();
  await select(page, 'loan_open');
  await expect(inspector(page).getByRole('textbox', { name: 'Only when' })).toHaveValue(
    'back_at is null',
  );
});

test('goes from a function to its trigger and back, and to a role found', async ({ page }) => {
  await openLoans(page);
  await press(page, 'function refuse()');
  await expect.poll(() => litNames(page)).toEqual(['fine']);
  await press(page, 'Go to no_delete of fine');
  await expect(inspector(page).getByRole('heading', { name: 'fine' })).toBeVisible();
  await expect(
    inspector(page).getByRole('textbox', { name: 'Name of trigger no_delete' }),
  ).toHaveValue('no_delete');
  await press(page, 'Go to the function refuse');
  await expect(
    inspector(page).getByRole('textbox', { name: 'Name of function refuse' }),
  ).toBeVisible();
  await expect.poll(() => litNames(page)).toEqual(['fine']);

  // Found while a table is selected and the inspector is hidden: its line is what is shown
  await select(page, 'loan');
  await expect(inspector(page).getByRole('heading', { name: 'loan' })).toBeVisible();
  await page.keyboard.press('Control+i');
  await expect(inspector(page)).toHaveCount(0);
  await tree(page)
    .getByRole('button', { name: /^Search/ })
    .click();
  await page.getByRole('combobox', { name: 'Search the pages and their objects' }).fill('desk');
  await page.getByRole('option', { name: /^desk/ }).click();
  await expect(inspector(page).getByRole('textbox', { name: 'Name of role desk' })).toHaveValue(
    'desk',
  );
});
