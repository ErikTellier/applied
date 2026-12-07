// The selection as a person uses it (criteria 7 to 9 of docs/specs/selection.md), with the real
// mouse and keyboard, on the board of E2E_SQUARES bricks at zoom 100 %: a brick hovered then
// clicked shows its halo, then its frame, handles and size label, at the design's places and
// colours; a brick dragged, another resized by a corner, two selected with a rectangle and
// deleted are drawn so at once, still so after a reload, and on a second page within 3 s; the
// wheel scrolls and, with Ctrl, zooms. Each test works on bricks of its own, created left of the
// board where it is empty, and deletes those left at its end.
import { BOARD_BACKGROUND } from '@applied/contracts/chunk';
import { BRICK_FILLS } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { expect, test, type Page } from '@playwright/test';
import { E2E } from '../servers.js';
import {
  distance,
  pixelsOf,
  query,
  rgb,
  savedChanges,
  TOLERANCE,
  viewAt,
  zoomWheel,
} from '../support/board-view.js';
import { readStats, type BoardStats } from '../support/stats.js';

// The design's colours (apps/web/src/board/selection-overlay.ts)
const SELECTED = 0x2563eb;
const HALO = 0xbfd3fb;
const WHITE = 0xffffff;

// Where the overlay draws, in screen pixels: the halo's middle out of the brick, the frame's
// line, the handles' centres, the label under the brick
const HALO_MIDDLE_PX = 1.5;
const FRAME_FROM_PX = 4;
const FRAME_TO_PX = 5.5;
const HANDLE_PX = 4.75;
const LABEL_GAP_PX = 20;
const LABEL_HEIGHT_PX = 20;
const LABEL_WIDTH_PX = 72;

// The fill of the bricks the tests create, its index in BRICK_FILLS
const FILL = 4;

// How soon a second page shows a change, in ms
const OTHER_PAGE_MS = 3_000;

// The wheel's pixels for a scroll
const SCROLL_PX = 120;

interface Screen {
  view: BoardStats;
  size: { width: number; height: number };
}

interface Place {
  x: number;
  y: number;
}

// The part of the page's hooks the tests use (apps/web/src/board/board-editor.ts, selection.ts)
interface Hooks {
  __board?: {
    apply: (changes: unknown[]) => void;
    fieldsOf: (key: string) => BrickFields | undefined;
  };
  __selection?: { selected: Set<string> };
}

// A brick to create: its corner and size, a text naming it
const brick = (x: number, y: number, width: number, height: number, text: string): BrickFields => ({
  x,
  y,
  width,
  height,
  fill: FILL,
  border: 2,
  dashed: false,
  text,
  textSize: 1,
});

// A corner left of the board, as far from it as the board is wide at most, where nothing lies
async function emptyCorner(): Promise<Place> {
  const [bounds] = await query<{ x: number; y: number }>(
    'SELECT min(x)::float8 AS x, min(y)::float8 AS y FROM public.brick',
    [],
  );

  return { x: Math.round((bounds?.x ?? 0) - 3_000), y: Math.round(bounds?.y ?? 0) };
}

// The bricks created and saved through the page's editing API; their ids, by text
async function create(page: Page, bricks: BrickFields[]): Promise<Map<string, number>> {
  await page.goto('/?stats');
  await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);
  await page.evaluate((made) => {
    (window as unknown as Hooks).__board?.apply(
      made.map((fields, i) => ({ op: 'create', ref: `test-${String(i)}`, brick: fields })),
    );
  }, bricks);
  await savedChanges(page);
  const rows = await query<{ id: number; text: string }>(
    'SELECT id::integer AS id, text FROM public.brick WHERE text = ANY($1)',
    [bricks.map((made) => made.text)],
  );

  return new Map(rows.map((row) => [row.text, row.id]));
}

// The bricks of these ids deleted, if any is left
async function remove(page: Page, ids: number[]): Promise<void> {
  const left = await query<{ id: number }>(
    'SELECT id::integer AS id FROM public.brick WHERE id = ANY($1)',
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
  await page.evaluate(
    (gone) => {
      (window as unknown as Hooks).__board?.apply(gone.map((id) => ({ op: 'delete', id })));
    },
    left.map((row) => row.id),
  );
  await savedChanges(page);
}

// A brick's state as a page holds it, undefined once deleted
function fieldsOn(page: Page, id: number): Promise<BrickFields | undefined> {
  return page.evaluate(
    (key) => (window as unknown as Hooks).__board?.fieldsOf(key),
    `#${String(id)}`,
  );
}

// The screen point of a board point
function onScreen(screen: Screen, x: number, y: number): Place {
  return {
    x: screen.size.width / 2 + (x - screen.view.centerX) * screen.view.scale,
    y: screen.size.height / 2 + (y - screen.view.centerY) * screen.view.scale,
  };
}

// The colour at the screen point
async function colourAt(page: Page, point: Place): Promise<number[]> {
  const pixel = await pixelsOf(page, {
    x: Math.floor(point.x),
    y: Math.floor(point.y),
    width: 1,
    height: 1,
  });
  return pixel(0, 0);
}

// The colours along a horizontal line of the screen, from x to x + width
async function rowAt(page: Page, x: number, y: number, width: number): Promise<number[][]> {
  const pixel = await pixelsOf(page, {
    x: Math.floor(x),
    y: Math.floor(y),
    width,
    height: 1,
  });
  return Array.from({ length: width }, (_, i) => pixel(i, 0));
}

// The brick's fill at its centre, or the board's
async function filled(page: Page, screen: Screen, fields: BrickFields): Promise<boolean> {
  const centre = onScreen(screen, fields.x + fields.width / 2, fields.y + fields.height / 2);
  return distance(await colourAt(page, centre), rgb(BRICK_FILLS[FILL])) <= TOLERANCE;
}

async function empty(page: Page, screen: Screen, fields: BrickFields): Promise<boolean> {
  const centre = onScreen(screen, fields.x + fields.width / 2, fields.y + fields.height / 2);
  return distance(await colourAt(page, centre), rgb(BOARD_BACKGROUND)) <= TOLERANCE;
}

test('draws the halo of a brick hovered, then the frame, handles and size of it clicked', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, 160, 80, 'Survolée');
  const ids = await create(page, [made]);
  const id = ids.get(made.text) ?? 0;

  try {
    const screen = await viewAt(page, made.x + made.width / 2, made.y + made.height / 2);
    const topLeft = onScreen(screen, made.x, made.y);
    const bottomRight = onScreen(screen, made.x + made.width, made.y + made.height);
    const middleY = (topLeft.y + bottomRight.y) / 2;
    const middleX = (topLeft.x + bottomRight.x) / 2;

    // Hovered: the halo, 3 px around it
    await page.mouse.move(middleX, middleY);
    await expect
      .poll(async () =>
        distance(await colourAt(page, { x: topLeft.x - HALO_MIDDLE_PX, y: middleY }), rgb(HALO)),
      )
      .toBeLessThanOrEqual(TOLERANCE);
    expect(
      distance(await colourAt(page, { x: middleX, y: bottomRight.y + HALO_MIDDLE_PX }), rgb(HALO)),
    ).toBeLessThanOrEqual(TOLERANCE);

    // Clicked: no halo; the frame 4 px out, 1.5 px of the selection's colour, its pixel most
    // covered nearest to it; read a quarter down its left side, clear of the handles
    const sideY = topLeft.y + (bottomRight.y - topLeft.y) / 4;
    await page.mouse.down();
    await page.mouse.up();
    await expect
      .poll(async () =>
        distance(
          await colourAt(page, { x: topLeft.x - HALO_MIDDLE_PX, y: sideY }),
          rgb(BOARD_BACKGROUND),
        ),
      )
      .toBeLessThanOrEqual(TOLERANCE);
    const row = await rowAt(page, topLeft.x - FRAME_TO_PX - 2, sideY, 6);
    const nearest = Math.min(...row.map((colour) => distance(colour, rgb(SELECTED))));
    test.info().annotations.push({ type: 'frame row', description: JSON.stringify(row) });
    expect(nearest).toBeLessThanOrEqual(2 * TOLERANCE);
    // Nothing of the frame inside its 4 px
    expect(
      distance(
        await colourAt(page, { x: topLeft.x - FRAME_FROM_PX + 2, y: sideY }),
        rgb(BOARD_BACKGROUND),
      ),
    ).toBeLessThanOrEqual(TOLERANCE);

    // The eight handles: white, their centres on the frame's corners and the middles of its sides
    for (const hx of [topLeft.x - HANDLE_PX, middleX, bottomRight.x + HANDLE_PX]) {
      for (const hy of [topLeft.y - HANDLE_PX, middleY, bottomRight.y + HANDLE_PX]) {
        if (hx === middleX && hy === middleY) {
          continue;
        }

        expect(distance(await colourAt(page, { x: hx, y: hy }), rgb(WHITE))).toBeLessThanOrEqual(
          TOLERANCE,
        );
      }
    }

    // The size label: 20 px under the brick, centred, in the selection's colour, its text white
    const labelTop = bottomRight.y + LABEL_GAP_PX;
    const label = await rowAt(
      page,
      middleX - LABEL_WIDTH_PX / 2 + 2,
      labelTop + LABEL_HEIGHT_PX / 2,
      LABEL_WIDTH_PX - 4,
    );
    expect(distance(label[0] ?? [], rgb(SELECTED))).toBeLessThanOrEqual(TOLERANCE);
    expect(distance(label.at(-1) ?? [], rgb(SELECTED))).toBeLessThanOrEqual(TOLERANCE);
    expect(label.some((colour) => distance(colour, rgb(WHITE)) <= 2 * TOLERANCE)).toBe(true);
    expect(
      distance(await colourAt(page, { x: middleX, y: labelTop - 3 }), rgb(BOARD_BACKGROUND)),
    ).toBeLessThanOrEqual(TOLERANCE);
  } finally {
    await remove(page, [id]);
  }
});

test('moves, resizes and deletes bricks at once, kept after a reload, seen by a second page', async ({
  page,
  browser,
}) => {
  const corner = await emptyCorner();
  const moved = brick(corner.x, corner.y, 160, 80, 'Déplacée');
  const resized = brick(corner.x, corner.y + 200, 160, 80, 'Agrandie');
  const first = brick(corner.x + 500, corner.y, 100, 60, 'Supprimée 1');
  const second = brick(corner.x + 500, corner.y + 120, 100, 60, 'Supprimée 2');
  const ids = await create(page, [moved, resized, first, second]);
  const idOf = (made: BrickFields): number => ids.get(made.text) ?? 0;
  const centre = { x: corner.x + 300, y: corner.y + 140 };

  // A second page, in its own context, showing the same place
  const context = await browser.newContext({
    baseURL: E2E.baseUrl,
    viewport: page.viewportSize(),
  });
  const other = await context.newPage();

  try {
    await viewAt(other, centre.x, centre.y);
    const screen = await viewAt(page, centre.x, centre.y);
    const scale = screen.view.scale;

    // Dragged by 300 px to the right
    const from = onScreen(screen, moved.x + moved.width / 2, moved.y + moved.height / 2);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 300, from.y, { steps: 10 });
    await page.mouse.up();
    const movedTo = { ...moved, x: moved.x + 300 / scale };
    expect(await filled(page, screen, movedTo)).toBe(true);
    expect(await empty(page, screen, moved)).toBe(true);

    // Selected, then resized by its bottom-right handle by (80, 40) px
    const inside = onScreen(screen, resized.x + 20, resized.y + 20);
    await page.mouse.click(inside.x, inside.y);
    const handle = onScreen(screen, resized.x + resized.width, resized.y + resized.height);
    await page.mouse.move(handle.x + HANDLE_PX, handle.y + HANDLE_PX);
    await page.mouse.down();
    await page.mouse.move(handle.x + HANDLE_PX + 80, handle.y + HANDLE_PX + 40, { steps: 8 });
    await page.mouse.up();
    const grown = {
      ...resized,
      width: resized.width + 80 / scale,
      height: resized.height + 40 / scale,
    };
    const farCorner = onScreen(screen, grown.x + grown.width - 10, grown.y + grown.height - 10);
    expect(distance(await colourAt(page, farCorner), rgb(BRICK_FILLS[FILL]))).toBeLessThanOrEqual(
      TOLERANCE,
    );

    // Two selected with a rectangle from the empty board, then deleted
    const rectFrom = onScreen(screen, first.x - 40, first.y - 40);
    const rectTo = onScreen(screen, second.x + second.width + 40, second.y + second.height + 40);
    await page.mouse.move(rectFrom.x, rectFrom.y);
    await page.mouse.down();
    await page.mouse.move(rectTo.x, rectTo.y, { steps: 8 });
    await page.mouse.up();
    expect(
      await page.evaluate(() => [...((window as unknown as Hooks).__selection?.selected ?? [])]),
    ).toEqual([`#${String(idOf(first))}`, `#${String(idOf(second))}`]);
    await page.keyboard.press('Delete');
    const changedAt = Date.now();
    expect(await empty(page, screen, first)).toBe(true);
    expect(await empty(page, screen, second)).toBe(true);

    // The second page: every change within 3 s
    const seen = async (): Promise<boolean> => {
      const [a, b, c, d] = await Promise.all([
        fieldsOn(other, idOf(moved)),
        fieldsOn(other, idOf(resized)),
        fieldsOn(other, idOf(first)),
        fieldsOn(other, idOf(second)),
      ]);
      return (
        Math.abs((a?.x ?? 0) - movedTo.x) < 1 &&
        Math.abs((b?.width ?? 0) - grown.width) < 1 &&
        c === undefined &&
        d === undefined
      );
    };
    await expect.poll(seen, { intervals: [50], timeout: 2 * OTHER_PAGE_MS }).toBe(true);
    expect(Date.now() - changedAt).toBeLessThanOrEqual(OTHER_PAGE_MS);

    // Saved: so after a reload
    await savedChanges(page);
    const reloaded = await viewAt(page, centre.x, centre.y);
    expect((await fieldsOn(page, idOf(moved)))?.x).toBeCloseTo(movedTo.x, 1);
    expect((await fieldsOn(page, idOf(resized)))?.width).toBeCloseTo(grown.width, 1);
    expect((await fieldsOn(page, idOf(resized)))?.height).toBeCloseTo(grown.height, 1);
    expect(await fieldsOn(page, idOf(first))).toBeUndefined();
    expect(await filled(page, reloaded, movedTo)).toBe(true);
    expect(await empty(page, reloaded, first)).toBe(true);
  } finally {
    await context.close();
    await remove(page, [...ids.values()]);
  }
});

test('scrolls with the wheel, zooms toward the pointer with Ctrl, selecting nothing', async ({
  page,
}) => {
  // Among the board's bricks, where texts are drawn
  const [first] = await query<{ x: number; y: number }>(
    'SELECT min(x)::float8 AS x, min(y)::float8 AS y FROM public.brick',
    [],
  );
  const screen = await viewAt(page, (first?.x ?? 0) + 600, (first?.y ?? 0) + 400);
  const before = screen.view;

  await page.mouse.move(400, 300);
  await page.mouse.wheel(0, SCROLL_PX);
  await expect.poll(async () => (await readStats(page)).centerY).not.toBe(before.centerY);
  const scrolled = await readStats(page);
  expect(scrolled.centerY).toBeCloseTo(before.centerY + SCROLL_PX / before.scale, 1);
  expect(scrolled.centerX).toBe(before.centerX);
  expect(scrolled.scale).toBe(before.scale);

  const anchor = {
    x: scrolled.centerX + (400 - screen.size.width / 2) / scrolled.scale,
    y: scrolled.centerY + (300 - screen.size.height / 2) / scrolled.scale,
  };
  await zoomWheel(page, -300);
  await expect.poll(async () => (await readStats(page)).scale).toBeGreaterThan(scrolled.scale);
  const zoomed = await readStats(page);
  expect(zoomed.centerX + (400 - screen.size.width / 2) / zoomed.scale).toBeCloseTo(anchor.x, 1);
  expect(zoomed.centerY + (300 - screen.size.height / 2) / zoomed.scale).toBeCloseTo(anchor.y, 1);

  expect(await page.evaluate(() => (window as unknown as Hooks).__selection?.selected.size)).toBe(
    0,
  );
});
