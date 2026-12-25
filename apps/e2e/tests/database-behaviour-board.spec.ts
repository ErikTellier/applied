// What a database page draws of what the database does and of who may touch it (docs/specs/database-behaviour.md,
// step BE2), with the real mouse:
// - a view's lines to what it reads, only while it is pointed at or selected, following it as it is dragged;
// - the bolt and the shield of a table, named by the card beside them;
// - a role lit: exactly the tables it has a right on, what it may do written in blue by their names; a function
//   lit: the tables of its triggers; both ended by a selection;
// - a table left without the filter most others have: listed, not underlined;
// - a view made by the Table tool, and undone.
import type { Page } from '@playwright/test';
import { E2E } from '../servers.js';
import { call, reset } from '../support/agents.js';
import { boardFrame, pixelsOf } from '../support/board-view.js';
import { readStats } from '../support/stats.js';
import { expect, test } from '../support/test.js';
import { toCheck } from '../support/tree.js';

test.setTimeout(60_000);
test.beforeEach(reset);
test.afterEach(reset);

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Block {
  key: string;
  def: { name: string };
}

type Lighting = { kind: 'role'; role: string } | { kind: 'function'; id: number };

// The part of `window.__database` the tests use (apps/web/src/database/)
interface Hooks {
  __database?: () =>
    | {
        model: {
          tables: Map<string, Block>;
          views: Map<string, Block>;
          page: { functions: { id: number; name: string }[] };
        };
        view: {
          lighting: Lighting | undefined;
          lit: { blocks: Set<string> } | undefined;
          placed: (
            key: string,
          ) =>
            | { block: Box; layout: { triggers?: Box | null; filtered?: Box | null } & Box }
            | undefined;
        };
        slips: () => Map<string, Set<string>>;
        light: (lighting: Lighting | undefined) => void;
      }
    | undefined;
}

const id = { name: 'id', type: 'uuid', key: true };
const park = { name: 'park_id', type: 'uuid' };
const own = [{ name: 'own_park', using: 'park_id = current_park()', purpose: 'Each park its own' }];
const kept = {
  name: 'closed_for_good',
  when: 'before',
  on: ['update', 'delete'],
  function: 'refuse_rewrite',
  purpose: 'Once landed, never changed',
};

async function openFlights(page: Page): Promise<void> {
  await fetch(`${E2E.apiUrl}/v1/agents`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'write' }),
  });
  const made = await call('create_page', { title: 'Inspections', kind: 'database' });
  const drawn = await call('edit_database', {
    page: Number(made.value['page']),
    changes: [
      { op: 'add_role', name: 'reporting' },
      { op: 'add_function', name: 'refuse_rewrite' },
      { op: 'add_function', name: 'add_cycle' },
      {
        op: 'add_table',
        name: 'flights',
        columns: [id, park, { name: 'state', type: 'text' }],
        triggers: [kept],
        filtered: true,
        policies: own,
        rights: [{ role: 'reporting', can: ['select'] }],
      },
      {
        op: 'add_table',
        name: 'photos',
        columns: [id, park],
        triggers: [kept],
        filtered: true,
        policies: own,
        rights: [{ role: 'reporting', revoked: ['delete'] }],
      },
      { op: 'add_table', name: 'faults', columns: [id, park], filtered: true, policies: own },
      { op: 'add_table', name: 'reviews', columns: [id, park] },
      {
        op: 'add_view',
        name: 'live_flights',
        reads: ['flights'],
        condition: "state = 'flying'",
        rights: [{ role: 'reporting', can: ['select'] }],
      },
    ],
  });
  expect(drawn.error, JSON.stringify(drawn.value)).toBe(false);
  await page.goto(`/?stats&page=${String(made.value['page'])}`);
  let last = '';
  await expect
    .poll(
      async () => {
        const now = JSON.stringify(await place(page, 'live_flights'));
        const rests = now === last;
        last = now;
        return rests && now;
      },
      { intervals: [400] },
    )
    .toBeTruthy();
}

// Where a block is on the screen, or one of the signs of a table
async function place(
  page: Page,
  name: string,
  sign?: 'triggers' | 'filtered',
): Promise<Box | undefined> {
  const found = await page.evaluate(
    ([wanted, sign]) => {
      const database = (window as unknown as Hooks).__database?.();
      const { tables, views } = database?.model ?? {};
      const one = [...(tables?.values() ?? []), ...(views?.values() ?? [])].find(
        ({ def }) => def.name === wanted,
      );
      const placed = one && database?.view.placed(one.key);
      const box = placed && (sign ? placed.layout[sign] : { ...placed.layout, x: 0, y: 0 });

      return (
        box && {
          x: placed.block.x + box.x,
          y: placed.block.y + box.y,
          width: box.width,
          height: box.height,
        }
      );
    },
    [name, sign] as const,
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

async function placed(...given: Parameters<typeof place>): Promise<Box> {
  const box = await place(...given);

  if (!box) {
    throw new Error(`${given[1]} is not in view`);
  }

  return box;
}

async function pointAt(...given: Parameters<typeof place>): Promise<void> {
  const box = await placed(...given);
  await given[0].mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 3 });
}

// Over the board, where nothing is
async function pointAway(page: Page): Promise<void> {
  const frame = await boardFrame(page);
  await page.mouse.move(frame.x + 12, frame.y + frame.height - 160, { steps: 3 });
}

const lit = (page: Page): Promise<string[] | undefined> =>
  page.evaluate(() => {
    const database = (window as unknown as Hooks).__database?.();
    const { tables, views } = database?.model ?? {};
    const blocks = database?.view.lit?.blocks;

    return (
      blocks &&
      [...blocks].map((key) => (tables?.get(key) ?? views?.get(key))?.def.name ?? key).sort()
    );
  });

const light = (page: Page, lighting: Lighting): Promise<void> =>
  page.evaluate((lighting) => {
    (window as unknown as Hooks).__database?.()?.light(lighting);
  }, lighting);

// Whether something is written in the interface's blue at the right of a block's name
async function saysRights(page: Page, name: string): Promise<boolean> {
  const { x, y, width } = await placed(page, name);
  const { scale } = await readStats(page);
  const clip = {
    x: Math.round(x + width - 20 * scale),
    y: Math.round(y),
    width: Math.round(20 * scale),
    height: Math.round(18 * scale),
  };
  const at = await pixelsOf(page, clip);

  for (let i = 0; i < clip.width; i += 1) {
    for (let j = 0; j < clip.height; j += 1) {
      const [red = 0, , blue = 0] = at(i, j);

      if (blue - red > 120) {
        return true;
      }
    }
  }

  return false;
}

test('shows the lines of a view only while it is pointed at or selected', async ({ page }) => {
  await openFlights(page);
  const lines = page.getByTestId('view-lines');
  await expect(lines).toBeHidden();
  await pointAt(page, 'live_flights');
  await expect(lines.locator('path')).toHaveCount(1);
  await expect(lines).toBeVisible();
  await expect.poll(() => lit(page)).toEqual(['flights', 'live_flights']);

  // Its dot is on a side of the table read
  const table = await placed(page, 'flights');
  const dot = await lines.locator('circle').boundingBox();
  const middle = (dot?.x ?? 0) + (dot?.width ?? 0) / 2;
  expect(
    Math.min(Math.abs(middle - table.x), Math.abs(middle - table.x - table.width)),
  ).toBeLessThan(2);
  await pointAway(page);
  await expect(lines).toBeHidden();

  // Selected, they stay, and follow it
  const view = await placed(page, 'live_flights');
  await page.mouse.click(view.x + view.width / 2, view.y + 10);
  await pointAway(page);
  await expect(lines).toBeVisible();
  const path = lines.locator('path');
  const before = await path.getAttribute('d');
  await page.mouse.move(view.x + view.width / 2, view.y + 10);
  await page.mouse.down();
  await page.mouse.move(view.x + view.width / 2 + 40, view.y + 70, { steps: 5 });
  await expect(path).not.toHaveAttribute('d', before ?? '');
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await pointAway(page);
  await expect(lines).toBeHidden();
});

test('names the triggers and the rules of a table beside its signs', async ({ page }) => {
  await openFlights(page);
  const card = page.getByTestId('purpose-card');
  await pointAt(page, 'flights', 'triggers');
  await expect(card).toContainText('closed_for_good: Once landed, never changed');
  await pointAt(page, 'flights', 'filtered');
  await expect(card).toContainText('own_park: Each park its own');
  expect(await place(page, 'reviews', 'filtered')).toBeUndefined();

  // The one left without the filter is listed by the search, never underlined
  const list = (await toCheck(page)).getByRole('group', { name: 'To check' });
  await expect(list.getByRole('option', { name: /reviews/u }).first()).toBeVisible();
  const slips = await page.evaluate(() => {
    const database = (window as unknown as Hooks).__database?.();
    return [...(database?.slips().values() ?? [])].length;
  });
  expect(slips).toBe(0);
});

test('lights what a role may touch, and the tables a function serves', async ({ page }) => {
  await openFlights(page);
  await pointAway(page);
  expect(await saysRights(page, 'flights')).toBe(false);
  await light(page, { kind: 'role', role: 'reporting' });
  await expect.poll(() => lit(page)).toEqual(['flights', 'live_flights']);
  await expect.poll(() => saysRights(page, 'flights')).toBe(true);
  await expect.poll(() => saysRights(page, 'live_flights')).toBe(true);
  // What was only taken back from it is no right
  expect(await saysRights(page, 'photos')).toBe(false);

  // The pointer lights nothing else meanwhile, and says what the role may do
  await pointAt(page, 'flights', 'filtered');
  await expect(page.getByTestId('purpose-card')).toContainText('reporting may read');
  expect(await lit(page)).toEqual(['flights', 'live_flights']);

  const refuse = await page.evaluate(
    () =>
      (window as unknown as Hooks)
        .__database?.()
        ?.model.page.functions.find(({ name }) => name === 'refuse_rewrite')?.id ?? 0,
  );
  await light(page, { kind: 'function', id: refuse });
  await expect.poll(() => lit(page)).toEqual(['flights', 'photos']);
  await pointAway(page);
  await expect.poll(() => saysRights(page, 'flights')).toBe(false);

  // A table selected: its own ties instead
  const table = await placed(page, 'reviews');
  await page.mouse.click(table.x + 40, table.y + 10);
  await expect.poll(() => lit(page)).toEqual(['reviews']);
  expect(
    await page.evaluate(() => (window as unknown as Hooks).__database?.()?.view.lighting),
  ).toBeUndefined();
});

test('makes a view with the Table tool, in one step', async ({ page }) => {
  await openFlights(page);
  await page.locator('canvas').focus();
  await page.keyboard.press('t');
  const bar = page.getByRole('toolbar', { name: 'Makes' });
  await expect(bar.getByRole('button', { name: 'Table' })).toHaveAttribute('aria-pressed', 'true');
  await bar.getByRole('button', { name: 'View' }).click();
  const frame = await boardFrame(page);
  const at = { x: frame.x + 160, y: frame.y + frame.height - 150 };
  await page.mouse.move(at.x, at.y, { steps: 3 });
  await expect(page.getByTestId('coming-view')).toBeVisible();
  await page.mouse.click(at.x, at.y);
  await expect(page.getByTestId('coming-view')).toBeHidden();
  await expect(bar).toBeHidden();
  await page.getByRole('textbox', { name: 'Name' }).fill('late_reviews');
  await page.keyboard.press('Enter');
  await expect.poll(() => place(page, 'late_reviews')).toBeTruthy();
  await page.keyboard.press('Control+z');
  await expect.poll(() => place(page, 'late_reviews')).toBeUndefined();
});

test('follows the panel: a role or a function open there, and what a view reads', async ({
  page,
}) => {
  await openFlights(page);
  const panel = page.getByRole('complementary', { name: 'Inspector' });
  const role = panel.getByRole('button', { name: 'role reporting', exact: true });
  await role.click();
  await expect.poll(() => lit(page)).toEqual(['flights', 'live_flights']);
  await expect.poll(() => saysRights(page, 'flights')).toBe(true);
  // One line at a time: the function's light takes the place of the role's
  const refuse = panel.getByRole('button', { name: 'function refuse_rewrite()', exact: true });
  await refuse.click();
  await expect.poll(() => lit(page)).toEqual(['flights', 'photos']);
  // One that no trigger calls leaves the page as it is
  await panel.getByRole('button', { name: 'function add_cycle()', exact: true }).click();
  await expect.poll(() => lit(page)).toBeUndefined();

  // A table added to what the view reads, in its panel: its line is on the board at once
  const view = await placed(page, 'live_flights');
  await page.mouse.click(view.x + view.width / 2, view.y + 10);
  await expect(panel.getByRole('button', { name: /^Reads 1/u })).toContainText('flights');
  await pointAway(page);
  const lines = page.getByTestId('view-lines').locator('path');
  await expect(lines).toHaveCount(1);
  await panel.getByRole('button', { name: 'Add what it reads' }).click();
  await page.getByRole('menuitemradio', { name: 'photos', exact: true }).click();
  await expect(panel.getByRole('button', { name: /^Reads 2/u })).toContainText('photos');
  await expect(lines).toHaveCount(2);
  await expect.poll(() => lit(page)).toEqual(['flights', 'live_flights', 'photos']);
});
