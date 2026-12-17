// A prefab's copies taken and copied by hand (docs/specs/variables-and-prefabs.md, items 1, 3, 5, 23
// and 44), with the real mouse and keyboard, each read again after a reload:
// - a click on what a copy holds, or on its empty inside, takes the copy, and a drag moves it
//   whole; a double click goes in, Ctrl and a click take the deepest;
// - Alt and a drag of a copy that has remarks gives a copy of the same original, its remarks with it;
// - a brick created on the page is selected by its id on that page, without a reload;
// - a brick just created, pressed before its first bake and moved after it, follows the pointer.
// Each test works left of the board, where it is empty, and deletes what it made.
import { SHAPE_FRAME } from '@applied/contracts/brick';
import { expect, test, type Page } from '@playwright/test';
import { E2E } from '../servers.js';
import { query, savedChanges, viewAt } from '../support/board-view.js';
import {
  brick,
  emptyCorner,
  fieldsOn,
  onScreen,
  remove,
  type Hooks,
  type Place,
  type Screen,
} from '../support/test-bricks.js';

test.setTimeout(90_000);

// The selection's hooks the tests read (apps/web/src/board/selection.ts)
type SelectionHooks = Hooks & {
  __selection?: {
    selected: Set<string>;
    hovered: string | undefined;
    selectOnly: (keys: string[]) => void;
  };
};

// How far right of the original its first copy is dragged, and how far down the copies go
const ACROSS = 340;
const DOWN = 180;

interface Card {
  frame: number;
  label: number;
}

interface Part {
  brick: number;
  root: number;
  changed: number;
  x: number;
  y: number;
  color: number;
}

// What a click on a card may land on, from its corner: its label, and its empty inside
const ON_LABEL = { x: 100, y: 60 };
const ON_INSIDE = { x: 230, y: 108 };

// The board open and its hooks there
async function open(page: Page): Promise<void> {
  await page.goto('/?stats');
  await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);
}

// A prefab made of a card: a frame and its label, the frame's corner at the place given
async function drawPrefab(page: Page, corner: Place, name: string): Promise<Card> {
  await open(page);
  await page.evaluate(
    ([frame, label]) => {
      (window as unknown as Hooks).__board?.apply([
        { op: 'create', ref: 'card-frame', brick: frame },
        { op: 'create', ref: 'card-label', brick: label },
      ]);
    },
    [
      { ...brick(corner.x, corner.y, 240, 120, name, SHAPE_FRAME), fill: 0 },
      { ...brick(corner.x + 20, corner.y + 30, 200, 60, `${name} label`), parent: 'card-frame' },
    ],
  );
  await savedChanges(page);
  const rows = await query<{ id: number; text: string }>(
    'SELECT id, text FROM brick WHERE text IN (?1, ?2)',
    [name, `${name} label`],
  );
  const card = {
    frame: rows.find((row) => row.text === name)?.id ?? 0,
    label: rows.find((row) => row.text === `${name} label`)?.id ?? 0,
  };
  const made = await page.request.post('/v1/prefabs', { data: { bricks: [card.frame], name } });
  expect(made.ok()).toBe(true);
  return card;
}

// The copies' bricks that follow an original's brick, in the order they were made
function partsOf(source: number): Promise<Part[]> {
  return query<Part>(
    `SELECT part.brick, part.root, part.changed, brick.x, brick.y, brick.color
       FROM prefab_part part JOIN brick ON brick.id = part.brick
      WHERE part.source = ?1 ORDER BY part.brick`,
    [source],
  );
}

// A drag from a board point by (dx, dy) with the left button, with Alt held or not
async function drag(
  page: Page,
  screen: Screen,
  from: Place,
  by: Place,
  { alt = false } = {},
): Promise<void> {
  const at = onScreen(screen, from.x, from.y);
  await page.mouse.move(at.x, at.y);

  if (alt) {
    await page.keyboard.down('Alt');
  }

  await page.mouse.down();
  // Ctrl would free the snap: the steps end on an empty place, with nothing near to snap to
  await page.mouse.move(at.x + by.x, at.y + by.y, { steps: 8 });
  await page.mouse.up();

  if (alt) {
    await page.keyboard.up('Alt');
  }

  await savedChanges(page);
}

// The ids of the bricks selected, a brick made on the page by the id it was given
function selectedIds(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const hooks = window as unknown as {
      __board?: { idOf: (key: string) => number | undefined };
      __selection?: { selected: Set<string> };
    };
    return [...(hooks.__selection?.selected ?? [])].map((key) => hooks.__board?.idOf(key) ?? 0);
  });
}

// The id of the brick hovered
function hoveredId(page: Page): Promise<number | undefined> {
  return page.evaluate(() => {
    const hooks = window as unknown as {
      __board?: { idOf: (key: string) => number | undefined };
      __selection?: { hovered: string | undefined };
    };
    const key = hooks.__selection?.hovered;
    return key === undefined ? undefined : hooks.__board?.idOf(key);
  });
}

// The copies of a card, then the card itself
async function cleanUp(page: Page, card: Card | undefined): Promise<void> {
  if (card) {
    const parts = [...(await partsOf(card.frame)), ...(await partsOf(card.label))];
    await remove(page, [...parts.map((part) => part.brick), card.label, card.frame]);
  }
}

test('a copy is taken by a click on what it holds, and dragged whole', async ({ page }) => {
  const corner = await emptyCorner();
  let card: Card | undefined;

  try {
    card = await drawPrefab(page, corner, 'Whole card');
    const screen = await viewAt(page, corner.x + 400, corner.y + 200);

    // The original's label under the pointer: the original taken whole, and Alt gives a copy of it
    const label = { x: corner.x + ON_LABEL.x, y: corner.y + ON_LABEL.y };
    await drag(page, screen, label, { x: ACROSS, y: 0 }, { alt: true });
    const copied = card;
    await expect.poll(async () => (await partsOf(copied.frame)).length).toBe(1);
    await expect.poll(async () => (await partsOf(copied.label)).length).toBe(1);
    const root = (await partsOf(card.frame))[0]?.brick ?? 0;
    const part = (await partsOf(card.label))[0]?.brick ?? 0;

    // One click on the copy's label, then a drag from it: the copy moves, with nothing marked
    const onCopy = { x: label.x + ACROSS, y: label.y };
    const at = onScreen(screen, onCopy.x, onCopy.y);
    await page.mouse.click(screen.size.x + 5, screen.size.y + 5);
    await page.mouse.move(at.x, at.y);
    await expect.poll(() => hoveredId(page)).toBe(root);
    await page.mouse.click(at.x, at.y);
    await expect.poll(() => selectedIds(page)).toEqual([root]);
    await drag(page, screen, onCopy, { x: 0, y: DOWN });
    const moved = async (): Promise<(number | undefined)[]> => {
      const [frame] = await partsOf(copied.frame);
      const [inside] = await partsOf(copied.label);
      return [frame?.x, frame?.y, inside?.x, inside?.y, inside?.changed];
    };
    const wanted = [
      corner.x + ACROSS,
      corner.y + DOWN,
      corner.x + ACROSS + 20,
      corner.y + DOWN + 30,
      0,
    ];
    await expect.poll(moved).toEqual(wanted);

    // Read again after a reload: whole still, by its empty inside too
    const again = await viewAt(page, corner.x + 400, corner.y + 200);
    expect(await moved()).toEqual(wanted);
    const inside = onScreen(
      again,
      corner.x + ACROSS + ON_INSIDE.x - 4,
      corner.y + DOWN + ON_INSIDE.y - 4,
    );
    await page.mouse.click(inside.x, inside.y);
    await expect.poll(() => selectedIds(page)).toEqual([root]);

    // In by a double click; back out by the empty board, then the deepest by Ctrl
    const onLabel = onScreen(again, onCopy.x, onCopy.y + DOWN);
    await page.mouse.dblclick(onLabel.x, onLabel.y);
    await expect.poll(() => selectedIds(page)).toEqual([part]);
    await page.mouse.click(again.size.x + 5, again.size.y + 5);
    await page.mouse.click(onLabel.x, onLabel.y);
    await expect.poll(() => selectedIds(page)).toEqual([root]);
    await page.mouse.click(again.size.x + 5, again.size.y + 5);
    await page.keyboard.down('Control');
    await page.mouse.click(onLabel.x, onLabel.y);
    await page.keyboard.up('Control');
    await expect.poll(() => selectedIds(page)).toEqual([part]);
  } finally {
    await cleanUp(page, card);
  }
});

test('Alt and a drag of a copy gives a copy that follows the original, with its remarks', async ({
  page,
}) => {
  const corner = await emptyCorner();
  let card: Card | undefined;

  try {
    card = await drawPrefab(page, corner, 'Remark card');
    const copied = card;
    const screen = await viewAt(page, corner.x + 400, corner.y + 200);
    const label = { x: corner.x + ON_LABEL.x, y: corner.y + ON_LABEL.y };
    await drag(page, screen, label, { x: ACROSS, y: 0 }, { alt: true });
    await expect.poll(async () => (await partsOf(copied.label)).length).toBe(1);

    // A remark on the copy, one on what it holds, read by the page at its next poll
    const roots = await partsOf(card.frame);
    const labels = await partsOf(card.label);
    const remarked = [roots[0]?.brick ?? 0, labels[0]?.brick ?? 0];

    for (const id of remarked) {
      const response = await page.request.post(`${E2E.apiUrl}/v1/pages/1/remarks`, {
        data: { brick: id, text: 'Opens the basket' },
      });
      expect(response.ok()).toBe(true);
    }

    await expect(page.locator('.remark-mark')).toHaveCount(2);

    // Alt and a drag of that copy: another copy of the same original, its remarks with it
    const onCopy = { x: label.x + ACROSS, y: label.y };
    await drag(page, screen, onCopy, { x: 0, y: DOWN }, { alt: true });
    await expect.poll(async () => (await partsOf(copied.frame)).length).toBe(2);
    await expect.poll(async () => (await partsOf(copied.label)).length).toBe(2);
    const second = (await partsOf(card.frame))[1]?.brick ?? 0;
    const within = (await partsOf(card.label))[1];
    expect(within?.root).toBe(second);
    const remarks = (): Promise<{ brick: number; text: string }[]> =>
      query('SELECT brick, text FROM remark WHERE brick IN (?1, ?2) ORDER BY brick', [
        second,
        within?.brick ?? 0,
      ]);
    const wanted = [second, within?.brick ?? 0]
      .sort((a, b) => a - b)
      .map((id) => ({ brick: id, text: 'Opens the basket' }));
    await expect.poll(remarks).toEqual(wanted);

    // The original changed: both follow
    await page.evaluate((id) => {
      (window as unknown as Hooks).__board?.apply([{ op: 'update', id, fields: { color: 6 } }]);
    }, card.label);
    await savedChanges(page);
    const colours = async (): Promise<number[]> =>
      (await partsOf(copied.label)).map((part) => part.color);
    await expect.poll(colours).toEqual([6, 6]);

    // Read again after a reload
    await viewAt(page, corner.x + 400, corner.y + 200);
    expect(await colours()).toEqual([6, 6]);
    expect(await remarks()).toEqual(wanted);
    await expect(page.locator('.remark-mark')).toHaveCount(4);
    await expect.poll(async () => (await fieldsOn(page, within?.brick ?? 0))?.color).toBe(6);
  } finally {
    const rows = await query<{ id: number }>('SELECT id FROM remark WHERE answers IS NULL', []);

    for (const row of rows) {
      await page.request.delete(`${E2E.apiUrl}/v1/remarks/${String(row.id)}`);
    }

    await cleanUp(page, card);
  }
});

test('a brick made on the page is selected by its id there, before any reload', async ({
  page,
}) => {
  const corner = await emptyCorner();
  let id = 0;

  try {
    await open(page);
    await page.evaluate(
      (made) => {
        (window as unknown as Hooks).__board?.apply([{ op: 'create', ref: 'by-id', brick: made }]);
      },
      brick(corner.x, corner.y, 160, 60, 'By its id'),
    );
    await savedChanges(page);
    id =
      (await query<{ id: number }>("SELECT id FROM brick WHERE text = 'By its id'", []))[0]?.id ??
      0;
    const selected = await page.evaluate(
      (key) => {
        const hooks = window as unknown as SelectionHooks;
        hooks.__selection?.selectOnly([key]);
        return {
          selected: [...(hooks.__selection?.selected ?? [])].length,
          text: hooks.__board?.fieldsOf(key)?.text,
        };
      },
      `#${String(id)}`,
    );
    expect(selected).toEqual({ selected: 1, text: 'By its id' });
  } finally {
    await remove(page, [id]);
  }
});

test('a brick pressed before its first bake follows the pointer once baked', async ({ page }) => {
  const corner = await emptyCorner();
  let id = 0;

  try {
    const screen = await viewAt(page, corner.x + 400, corner.y + 200, { texts: false });
    const at = onScreen(screen, corner.x + 80, corner.y + 30);
    await page.mouse.move(at.x, at.y);
    await page.evaluate(
      (made) => {
        (window as unknown as Hooks).__board?.apply([
          { op: 'create', ref: 'pressed', brick: made },
        ]);
      },
      brick(corner.x, corner.y, 160, 60, 'Pressed early'),
    );
    await page.mouse.down();
    await savedChanges(page);
    id =
      (await query<{ id: number }>("SELECT id FROM brick WHERE text = 'Pressed early'", []))[0]
        ?.id ?? 0;

    // The bake done, its description and its chunk read by the page (asked every 2 s)
    await expect
      .poll(async () => {
        const response = await page.request.get('/v1/board');
        const board = (await response.json()) as { seq: number; baked: number };
        return board.baked >= board.seq;
      })
      .toBe(true);
    await page.waitForTimeout(5_000);
    await page.mouse.move(at.x + 120, at.y + 90, { steps: 8 });
    await page.mouse.up();
    await savedChanges(page);
    const place = (): Promise<{ x: number; y: number }[]> =>
      query('SELECT x, y FROM brick WHERE id = ?1', [id]);
    await expect.poll(place).toEqual([{ x: corner.x + 120, y: corner.y + 90 }]);

    // Back among the baked ones once let go, and read again after a reload
    await expect
      .poll(
        () =>
          page.evaluate(
            () => (window as unknown as { __board?: { live: number } }).__board?.live ?? -1,
          ),
        { timeout: 15_000 },
      )
      .toBe(0);
    await viewAt(page, corner.x + 400, corner.y + 200, { texts: false });
    await expect.poll(async () => (await fieldsOn(page, id))?.x).toBe(corner.x + 120);
  } finally {
    await remove(page, [id]);
  }
});
