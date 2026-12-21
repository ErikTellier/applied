// Prefabs as a person uses them (docs/specs/variables-and-prefabs.md, use cases 3 to 6 and
// acceptance criterion 3), with the real mouse and keyboard, each read again after a reload:
// - a card made a prefab (Ctrl+Alt+K) is in Insert's Prefabs tab with its picture, and placed by a
//   click on it then six clicks on the board;
// - each copy keeps its own text when its original changes, and follows the rest;
// - a copy given a border of its own says "1 change", gives it back, then gives it to its original;
// - a prefab with two properties: a copy switched by its lists in the inspector;
// - an original deleted then undone is its prefab's original again, its copies following it.
// Each test works left of the board, where it is empty, and deletes the bricks it made.
import { SHAPE_FRAME } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { expect, test, type Page } from '../support/test.js';
import { query, savedChanges, viewAt } from '../support/board-view.js';
import {
  brick,
  emptyCorner,
  onScreen,
  remove,
  type Hooks,
  type Place,
  type Screen,
} from '../support/test-bricks.js';

// How far apart the copies placed are, in units: close enough that a third column still falls on
// the board, left of the Insert panel open while placing (the copies may overlap: a click places
// whatever lies under it)
const COPY_STEP = 150;

// The page's hooks the tests use beyond the others' (board-editor.ts, selection.ts)
type PrefabHooks = Hooks & {
  __selection?: { selectOnly: (keys: string[]) => void };
};

// A card: a frame and its label, the frame's corner at the place given
async function drawCard(
  page: Page,
  corner: Place,
  name: string,
): Promise<{ frame: number; label: number }> {
  await page.goto('/?stats');
  await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);
  const frame: BrickFields = {
    ...brick(corner.x, corner.y, 240, 120, name, SHAPE_FRAME),
    fill: 0,
  };
  const label: BrickFields = {
    ...brick(corner.x + 20, corner.y + 30, 200, 60, `${name} label`),
    name: 'Label',
    parent: 'card-frame',
  };
  await page.evaluate(
    ([frame, label]) => {
      (window as unknown as Hooks).__board?.apply([
        { op: 'create', ref: 'card-frame', brick: frame },
        { op: 'create', ref: 'card-label', brick: label },
      ]);
    },
    [frame, label],
  );
  await savedChanges(page);
  const rows = await query<{ id: number; text: string }>(
    'SELECT id, text FROM brick WHERE text IN (?1, ?2)',
    [name, `${name} label`],
  );

  return {
    frame: rows.find((row) => row.text === name)?.id ?? 0,
    label: rows.find((row) => row.text === `${name} label`)?.id ?? 0,
  };
}

// The bricks selected, by id, as a press on them or their row would
async function select(page: Page, ids: number[]): Promise<void> {
  await page.evaluate((ids) => {
    (window as unknown as PrefabHooks).__selection?.selectOnly(ids.map((id) => `#${String(id)}`));
  }, ids);
}

// The frame made a prefab by its key, Ctrl+Alt+K; the prefab's id once saved
async function makePrefab(page: Page, frame: number): Promise<number> {
  await select(page, [frame]);
  await page.locator('canvas').focus();
  await page.keyboard.press('Control+Alt+KeyK');
  let prefab = 0;

  await expect
    .poll(async () => {
      const [row] = await query<{ id: number }>('SELECT id FROM prefab WHERE original = ?1', [
        frame,
      ]);
      prefab = row?.id ?? 0;
      return prefab;
    })
    .toBeGreaterThan(0);

  return prefab;
}

// Copies placed from Insert's Prefabs tab: its card pressed, then a click at each board point
async function placeCopies(
  page: Page,
  screen: Screen,
  name: string,
  points: readonly Place[],
): Promise<void> {
  await page.locator('canvas').focus();
  await page.keyboard.press('KeyI');
  await page.getByRole('tab', { name: 'Prefabs' }).click();
  const card = page.getByRole('listitem').filter({ hasText: name });
  await expect(card).toBeVisible();
  await card.click();

  for (const point of points) {
    const at = onScreen(screen, point.x, point.y);
    await page.mouse.click(at.x, at.y);
  }

  // The first Escape ends the placing, the second closes Insert: the inspector is back
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await savedChanges(page);
}

interface Part {
  brick: number;
  root: number;
  source: number;
  text: string;
  fill: number;
  color: number;
  strokeColor: number | null;
}

// The copies' bricks following an original's bricks, with what the tests compare
function partsOf(sources: readonly number[]): Promise<Part[]> {
  return query<Part>(
    `SELECT part.brick, part.root, part.source, brick.text, brick.fill, brick.color,
            brick.stroke_color AS strokeColor
       FROM prefab_part part JOIN brick ON brick.id = part.brick
      WHERE part.source IN (SELECT value FROM json_each(?1))
      ORDER BY part.brick`,
    [sources],
  );
}

// The copies' frames of an original
async function copiesOf(original: number): Promise<number[]> {
  const rows = await query<{ brick: number }>(
    'SELECT brick FROM prefab_part WHERE root = brick AND source = ?1 ORDER BY brick',
    [original],
  );
  return rows.map((row) => row.brick);
}

// Every brick made: the originals and the copies
async function cleanUp(page: Page, originals: readonly number[]): Promise<void> {
  const rows = await query<{ brick: number }>(
    `SELECT brick FROM prefab_part WHERE root IN (
       SELECT brick FROM prefab_part WHERE source IN (SELECT value FROM json_each(?1)))`,
    [originals],
  );
  const children = await query<{ id: number }>(
    'SELECT id FROM brick WHERE parent IN (SELECT value FROM json_each(?1))',
    [originals],
  );
  // The frame that holds the variants side by side, when there are several
  const sets = await query<{ id: number }>(
    `SELECT DISTINCT parent AS id FROM brick
      WHERE id IN (SELECT value FROM json_each(?1)) AND parent IS NOT NULL`,
    [originals],
  );
  await remove(page, [
    ...rows.map((row) => row.brick),
    ...children.map((row) => row.id),
    ...originals,
    ...sets.map((row) => row.id),
  ]);
}

test('a card made a prefab is in Insert with its picture and placed six times', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const corner = await emptyCorner();
  const card = await drawCard(page, corner, 'Kit card');
  const screen = await viewAt(page, corner.x + 400, corner.y + 200);
  const prefab = await makePrefab(page, card.frame);

  // In Insert, its picture drawn
  await page.locator('canvas').focus();
  await page.keyboard.press('KeyI');
  await page.getByRole('tab', { name: 'Prefabs' }).click();
  const picture = page.getByRole('listitem').filter({ hasText: 'Kit card' }).locator('img');
  await expect(picture).toHaveAttribute(
    'src',
    new RegExp(`/v1/prefabs/${String(prefab)}/picture/`),
  );
  await expect
    .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  await page.keyboard.press('Escape');

  const points = [0, 1, 2].flatMap((column) =>
    [0, 1].map((row) => ({ x: corner.x + 420 + column * COPY_STEP, y: corner.y + 80 + row * 180 })),
  );
  await placeCopies(page, screen, 'Kit card', points);
  await expect.poll(async () => (await copiesOf(card.frame)).length).toBe(6);
  expect((await partsOf([card.label])).every((part) => part.text === 'Kit card label')).toBe(true);

  // Read again after a reload: six copies, the page knows them, Insert still lists it
  await viewAt(page, corner.x + 400, corner.y + 200);
  const copies = await copiesOf(card.frame);
  expect(copies).toHaveLength(6);
  await expect
    .poll(() =>
      page.evaluate(
        (ids) =>
          ids.filter((id) => (window as unknown as Hooks).__board?.fieldsOf(`#${String(id)}`))
            .length,
        copies,
      ),
    )
    .toBe(6);
  await page.locator('canvas').focus();
  await page.keyboard.press('KeyI');
  await page.getByRole('tab', { name: 'Prefabs' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Kit card' })).toBeVisible();
  await page.keyboard.press('Escape');

  await cleanUp(page, [card.frame]);
});

test('each copy keeps its own text when its original changes, and follows the rest', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const corner = await emptyCorner();
  const card = await drawCard(page, corner, 'Own card');
  const screen = await viewAt(page, corner.x + 400, corner.y + 200);
  await makePrefab(page, card.frame);
  const points = [0, 1, 2].map((column) => ({
    x: corner.x + 420 + column * COPY_STEP,
    y: corner.y + 80,
  }));
  await placeCopies(page, screen, 'Own card', points);
  await expect.poll(async () => (await partsOf([card.label])).length).toBe(3);

  // Each copy's label says its own thing
  const labels = await partsOf([card.label]);
  await page.evaluate(
    (ids) => {
      (window as unknown as Hooks).__board?.apply(
        ids.map((id, i) => ({ op: 'update', id, fields: { text: `Own text ${String(i)}` } })),
      );
    },
    labels.map((part) => part.brick),
  );
  await savedChanges(page);

  // The original's label and frame change
  await page.evaluate(
    ([label, frame]) => {
      (window as unknown as Hooks).__board?.apply([
        { op: 'update', id: label, fields: { color: 6, text: 'Changed in the original' } },
        { op: 'update', id: frame, fields: { fill: 3 } },
      ]);
    },
    [card.label, card.frame],
  );
  await savedChanges(page);

  const followedAll = async (): Promise<boolean> => {
    const parts = await partsOf([card.label]);
    const frames = await partsOf([card.frame]);
    return (
      parts.length === 3 &&
      parts.every((part, i) => part.color === 6 && part.text === `Own text ${String(i)}`) &&
      frames.every((frame) => frame.fill === 3)
    );
  };
  await expect.poll(followedAll).toBe(true);

  // Read again after a reload, on the server and in the page
  await viewAt(page, corner.x + 400, corner.y + 200);
  expect(await followedAll()).toBe(true);
  const first = (await partsOf([card.label]))[0];
  await expect
    .poll(() =>
      page.evaluate(
        (id) => (window as unknown as Hooks).__board?.fieldsOf(`#${String(id)}`)?.text,
        first?.brick ?? 0,
      ),
    )
    .toBe('Own text 0');

  await cleanUp(page, [card.frame]);
});

test('a copy out of step gives its border back, then gives it to its original', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const corner = await emptyCorner();
  const card = await drawCard(page, corner, 'Step card');
  const screen = await viewAt(page, corner.x + 400, corner.y + 200);
  await makePrefab(page, card.frame);
  const points = [0, 1].map((column) => ({
    x: corner.x + 420 + column * COPY_STEP,
    y: corner.y + 80,
  }));
  await placeCopies(page, screen, 'Step card', points);
  await expect.poll(async () => (await partsOf([card.label])).length).toBe(2);
  const [mine, other] = await partsOf([card.label]);
  // Red, by its index in the board's colours
  const red = 6;
  const giveRed = async (): Promise<void> => {
    await page.evaluate(
      ([id, colour]) => {
        (window as unknown as Hooks).__board?.apply([
          { op: 'update', id, fields: { strokeColor: colour } },
        ]);
      },
      [mine?.brick ?? 0, red],
    );
    await savedChanges(page);
  };

  // A red border of its own: "1 change", given back
  await giveRed();
  await select(page, [mine?.root ?? 0]);
  const section = page.locator('section[aria-label="Prefab"]');
  await expect(section.getByLabel('Changes')).toHaveText('1 change');
  await section.getByRole('button', { name: 'Give back', exact: true }).click();
  await expect
    .poll(
      async () =>
        (await partsOf([card.label])).find((part) => part.brick === mine?.brick)?.strokeColor ??
        null,
    )
    .toBeNull();

  // Again, then given to the original: the original and the other copy take it
  await giveRed();
  await select(page, [mine?.root ?? 0]);
  await expect(section.getByLabel('Changes')).toHaveText('1 change');
  await section.getByRole('button', { name: 'Give my changes to the original' }).click();
  const original = async (): Promise<number | null> => {
    const [row] = await query<{ strokeColor: number | null }>(
      'SELECT stroke_color AS strokeColor FROM brick WHERE id = ?1',
      [card.label],
    );
    return row?.strokeColor ?? null;
  };
  await expect.poll(original).not.toBeNull();
  await expect
    .poll(
      async () =>
        (await partsOf([card.label])).find((part) => part.brick === other?.brick)?.strokeColor ??
        null,
    )
    .toBe(await original());

  // Read again after a reload: the copy is in step with its original
  await viewAt(page, corner.x + 400, corner.y + 200);
  await select(page, [mine?.root ?? 0]);
  await expect(section.getByLabel('Changes')).toHaveText('No change');

  await cleanUp(page, [card.frame]);
});

test('a copy of a button with two properties is switched by its lists', async ({ page }) => {
  test.setTimeout(90_000);
  const corner = await emptyCorner();
  const card = await drawCard(page, corner, 'State button');
  const screen = await viewAt(page, corner.x + 400, corner.y + 200);
  const prefab = await makePrefab(page, card.frame);

  // A second variant beside it, from the original's Prefab section
  await select(page, [card.frame]);
  await page
    .locator('section[aria-label="Prefab"]')
    .getByRole('button', { name: 'Add a variant' })
    .click();
  let originals: number[] = [];
  await expect
    .poll(async () => {
      const rows = await query<{ brick: number }>(
        'SELECT brick FROM prefab_original WHERE prefab = ?1 ORDER BY brick',
        [prefab],
      );
      originals = rows.map((row) => row.brick);
      return originals.length;
    })
    .toBe(2);
  const [primary, quiet] = originals;
  const named = await page.request.patch(`/v1/prefabs/${String(prefab)}`, {
    data: {
      properties: ['Kind', 'State'],
      values: { [String(primary)]: ['Primary', 'Rest'], [String(quiet)]: ['Quiet', 'Off'] },
    },
  });
  expect(named.ok()).toBe(true);

  // A copy placed, then switched by its Kind list
  await viewAt(page, corner.x + 400, corner.y + 200);
  await placeCopies(page, screen, 'State button', [{ x: corner.x + 300, y: corner.y + 500 }]);
  await expect.poll(async () => (await copiesOf(primary ?? 0)).length).toBe(1);
  const [copy] = await copiesOf(primary ?? 0);
  await select(page, [copy ?? 0]);
  const section = page.locator('section[aria-label="Prefab"]');
  await expect(section.getByLabel('Kind')).toHaveValue('Primary');
  await section.getByLabel('Kind').selectOption('Quiet');
  await expect.poll(async () => (await copiesOf(quiet ?? 0)).length).toBe(1);
  await expect(section.getByLabel('State')).toHaveValue('Off');

  // Read again after a reload: still the Quiet one
  await viewAt(page, corner.x + 400, corner.y + 200);
  await select(page, [copy ?? 0]);
  await expect(section.getByLabel('Kind')).toHaveValue('Quiet');

  await cleanUp(page, originals);
});

test('an original deleted then undone is the original again, its copies following it', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const corner = await emptyCorner();
  const card = await drawCard(page, corner, 'Back card');
  const screen = await viewAt(page, corner.x + 400, corner.y + 200);
  const prefab = await makePrefab(page, card.frame);
  const points = [0, 1].map((column) => ({
    x: corner.x + 420 + column * COPY_STEP,
    y: corner.y + 80,
  }));
  await placeCopies(page, screen, 'Back card', points);
  await expect.poll(async () => (await copiesOf(card.frame)).length).toBe(2);
  const copies = await copiesOf(card.frame);
  const original = async (): Promise<number> => {
    const [row] = await query<{ original: number }>('SELECT original FROM prefab WHERE id = ?1', [
      prefab,
    ]);
    return row?.original ?? 0;
  };

  // Deleted with its label, as a person deletes a frame: its copies left as plain objects
  await select(page, [card.frame]);
  await page.locator('canvas').focus();
  await page.keyboard.press('Delete');
  await savedChanges(page);
  await expect.poll(original).toBe(0);
  expect(await copiesOf(card.frame)).toEqual([]);

  // Undone: made again under a new id, the prefab's original again, the same copies following it
  await page.keyboard.press('Control+z');
  await savedChanges(page);
  await expect.poll(original).toBeGreaterThan(0);
  const frame = await original();
  expect(frame).not.toBe(card.frame);
  expect(await copiesOf(frame)).toEqual(copies);
  const [label] = await query<{ id: number }>('SELECT id FROM brick WHERE parent = ?1', [frame]);
  const labelId = label?.id ?? 0;

  // Its next change is its copies'
  await page.evaluate((id) => {
    (window as unknown as Hooks).__board?.apply([{ op: 'update', id, fields: { color: 6 } }]);
  }, labelId);
  await savedChanges(page);
  await expect
    .poll(async () => (await partsOf([labelId])).map((part) => part.color))
    .toEqual([6, 6]);

  await cleanUp(page, [frame]);
});
