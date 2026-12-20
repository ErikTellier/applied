// The bricks an end-to-end test makes for itself (docs/specs/selection.md and text-editing.md):
// created left of the board, where it is empty, through the page's editing API, deleted at the
// test's end; their state as a page holds them, their screen places and the colours drawn there.
import { BRICK_FILLS, ORDER_TOP } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { expect, type Page } from '@playwright/test';
import {
  distance,
  isBoard,
  pixelsOf,
  query,
  rgb,
  savedChanges,
  TOLERANCE,
  type BoardFrame,
} from './board-view.js';
import { readStats, type BoardStats } from './stats.js';

/** The fill of the bricks the tests create, its index in BRICK_FILLS. */
export const FILL = 4;

export interface Screen {
  view: BoardStats;
  size: BoardFrame;
}

export interface Place {
  x: number;
  y: number;
}

// The part of the page's hooks the tests use (apps/web/src/board/board-editor.ts, selection.ts)
export interface Hooks {
  __board?: {
    apply: (changes: unknown[]) => void;
    fieldsOf: (key: string) => BrickFields | undefined;
  };
  __selection?: { selected: Set<string>; editing: string | undefined };
}

// A brick to create: its corner and size, a text naming it, its shape (a rectangle by default)
export const brick = (
  x: number,
  y: number,
  width: number,
  height: number,
  text: string,
  shape = 0,
): BrickFields => ({
  x,
  y,
  width,
  height,
  fill: FILL,
  border: 2,
  dashed: false,
  text,
  textSize: 1,
  align: 0,
  shape,
  handSized: false,
  color: 0,
  points: '',
  // On top, as a brick drawn is (docs/specs/stacking-order.md)
  order: ORDER_TOP,
  groups: [],
  angle: 0,
  locked: false,
  image: '',
});

// A corner left of the board, as far from it as the board is wide at most, where nothing lies
export async function emptyCorner(): Promise<Place> {
  const [bounds] = await query<{ x: number; y: number }>(
    'SELECT min(x) AS x, min(y) AS y FROM brick',
    [],
  );

  return { x: Math.round((bounds?.x ?? 0) - 3_000), y: Math.round(bounds?.y ?? 0) };
}

// The bricks created and saved through the page's editing API; their ids, by text
export async function create(page: Page, bricks: BrickFields[]): Promise<Map<string, number>> {
  await page.goto('/?stats');
  await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);
  await page.evaluate((made) => {
    (window as unknown as Hooks).__board?.apply(
      made.map((fields, i) => ({ op: 'create', ref: `test-${String(i)}`, brick: fields })),
    );
  }, bricks);
  await savedChanges(page);
  const rows = await query<{ id: number; text: string }>(
    'SELECT id, text FROM brick WHERE text IN (SELECT value FROM json_each(?1))',
    [bricks.map((made) => made.text)],
  );

  return new Map(rows.map((row) => [row.text, row.id]));
}

// The bricks of these ids deleted, if any is left
export async function remove(page: Page, ids: number[]): Promise<void> {
  const left = await query<{ id: number }>(
    'SELECT id FROM brick WHERE id IN (SELECT value FROM json_each(?1))',
    [ids],
  );

  if (left.length === 0) {
    return;
  }

  await page.goto('/?stats');
  await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);
  // Its chunk loaded, for the page to know the bricks
  await expect
    .poll(async () => {
      const stats = await readStats(page);
      return stats.chunks > 0 && stats.loadedChunks === stats.chunks;
    })
    .toBe(true);
  // Unlocked first: the server refuses to delete a locked brick (docs/specs/lock.md)
  await page.evaluate(
    (gone) => {
      (window as unknown as Hooks).__board?.apply([
        ...gone.map((id) => ({ op: 'update', id, fields: { locked: false } })),
        ...gone.map((id) => ({ op: 'delete', id })),
      ]);
    },
    left.map((row) => row.id),
  );
  await savedChanges(page);
}

// A brick's state as a page holds it, undefined once deleted
export function fieldsOn(page: Page, id: number): Promise<BrickFields | undefined> {
  return page.evaluate(
    (key) => (window as unknown as Hooks).__board?.fieldsOf(key),
    `#${String(id)}`,
  );
}

// The screen point of a board point
export function onScreen(screen: Screen, x: number, y: number): Place {
  return {
    x: screen.size.x + screen.size.width / 2 + (x - screen.view.centerX) * screen.view.scale,
    y: screen.size.y + screen.size.height / 2 + (y - screen.view.centerY) * screen.view.scale,
  };
}

// The colour at the screen point
export async function colourAt(page: Page, point: Place): Promise<number[]> {
  const pixel = await pixelsOf(page, {
    x: Math.floor(point.x),
    y: Math.floor(point.y),
    width: 1,
    height: 1,
  });
  return pixel(0, 0);
}

// The colours along a horizontal line of the screen, from x to x + width
export async function rowAt(page: Page, x: number, y: number, width: number): Promise<number[][]> {
  const pixel = await pixelsOf(page, {
    x: Math.floor(x),
    y: Math.floor(y),
    width,
    height: 1,
  });
  return Array.from({ length: width }, (_, i) => pixel(i, 0));
}

// The brick's fill above its text (its centre may fall on a letter), or the board's
export async function filled(page: Page, screen: Screen, fields: BrickFields): Promise<boolean> {
  const above = onScreen(
    screen,
    fields.x + fields.width / 2,
    fields.y + Math.min(12, fields.height / 4),
  );
  return distance(await colourAt(page, above), rgb(BRICK_FILLS[FILL])) <= TOLERANCE;
}

export async function empty(page: Page, screen: Screen, fields: BrickFields): Promise<boolean> {
  const centre = onScreen(screen, fields.x + fields.width / 2, fields.y + fields.height / 2);
  return isBoard(await colourAt(page, centre));
}

/**
 * topEdgeOf
 *
 * Args:    page; screen: the view; box: a brick's box on the board (or the box being dragged out)
 * Returns: what its top edge shows, a strip of 10 px just inside it: `corner`, whether the board
 *          shows 16 units in from its left corner (true for an ellipse or a diamond, false for a
 *          rectangle, whose border runs there); `middle`, whether its border shows at its middle
 *          (true for all three)
 * Purpose: tell a shape from a rectangle on the screen, while a drag draws it and once it is made
 */
export async function topEdgeOf(
  page: Page,
  screen: Screen,
  box: { x: number; y: number; width: number },
): Promise<{ corner: boolean; middle: boolean }> {
  const strip = async (x: number): Promise<number[][]> => {
    const at = onScreen(screen, x, box.y);
    const pixel = await pixelsOf(page, {
      x: Math.floor(at.x),
      y: Math.floor(at.y) + 1,
      width: 1,
      height: 10,
    });
    return Array.from({ length: 10 }, (_, i) => pixel(0, i));
  };

  return {
    corner: (await strip(box.x + 16)).every(isBoard),
    middle: (await strip(box.x + box.width / 2)).some((colour) => !isBoard(colour)),
  };
}
