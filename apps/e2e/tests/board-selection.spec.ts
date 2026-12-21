// The selection as a person uses it (criteria 7 to 9 of docs/specs/selection.md), with the real
// mouse and keyboard, on the board of E2E_SQUARES bricks at zoom 100 %: a brick hovered then
// clicked shows its halo, then its frame, handles and size label, at the design's places and
// colours; a brick dragged, another resized by a corner, one by a side grabbed along it, two selected with a rectangle and
// deleted are drawn so at once, still so after a reload, and on a second page within 3 s; the
// wheel scrolls and, with Ctrl, zooms. Each test works on bricks of its own, created left of the
// board where it is empty, and deletes those left at its end.
import { BRICK_FILLS } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { expect, test } from '../support/test.js';
import { E2E } from '../servers.js';
import {
  distance,
  isBoard,
  query,
  rgb,
  savedChanges,
  TOLERANCE,
  viewAt,
  zoomWheel,
} from '../support/board-view.js';
import { readStats } from '../support/stats.js';
import {
  brick,
  colourAt,
  create,
  empty,
  emptyCorner,
  fieldsOn,
  filled,
  FILL,
  onScreen,
  remove,
  rowAt,
  type Hooks,
} from '../support/test-bricks.js';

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
// 44 px under the brick, clear of its quick-connect handle (docs/specs/quick-connect.md)
const LABEL_GAP_PX = 44;
const LABEL_HEIGHT_PX = 20;
const LABEL_WIDTH_PX = 72;

// How soon a second page shows a change, in ms
const OTHER_PAGE_MS = 3_000;

// The wheel's pixels for a scroll
const SCROLL_PX = 120;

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
      .poll(async () => isBoard(await colourAt(page, { x: topLeft.x - HALO_MIDDLE_PX, y: sideY })))
      .toBe(true);
    const row = await rowAt(page, topLeft.x - FRAME_TO_PX - 2, sideY, 6);
    const nearest = Math.min(...row.map((colour) => distance(colour, rgb(SELECTED))));
    test.info().annotations.push({ type: 'frame row', description: JSON.stringify(row) });
    expect(nearest).toBeLessThanOrEqual(2 * TOLERANCE);
    // Nothing of the frame inside its 4 px
    expect(isBoard(await colourAt(page, { x: topLeft.x - FRAME_FROM_PX + 2, y: sideY }))).toBe(
      true,
    );

    // The four handles: white, their centres on the frame's corners (selection-frame.md); none at
    // the middles of its sides, where the frame's line is alone
    for (const hx of [topLeft.x - HANDLE_PX, middleX, bottomRight.x + HANDLE_PX]) {
      for (const hy of [topLeft.y - HANDLE_PX, middleY, bottomRight.y + HANDLE_PX]) {
        if (hx === middleX && hy === middleY) {
          continue;
        }

        const white = distance(await colourAt(page, { x: hx, y: hy }), rgb(WHITE));

        if (hx !== middleX && hy !== middleY) {
          expect(white).toBeLessThanOrEqual(TOLERANCE);
        } else {
          expect(white).toBeGreaterThan(TOLERANCE);
        }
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
    expect(isBoard(await colourAt(page, { x: middleX, y: labelTop - 3 }))).toBe(true);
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

test('resizes a brick by a side grabbed a quarter along it, along that side’s axis only', async ({
  page,
}) => {
  // selection-frame.md, criterion 3
  const corner = await emptyCorner();
  const widened = brick(corner.x, corner.y, 160, 80, 'Élargie par le côté');
  const ids = await create(page, [widened]);
  const id = ids.get(widened.text) ?? 0;

  try {
    const screen = await viewAt(page, corner.x + 80, corner.y + 40);
    const scale = screen.view.scale;
    const inside = onScreen(screen, widened.x + 20, widened.y + 20);
    await page.mouse.click(inside.x, inside.y);

    // The right side's line, a quarter down, dragged 60 px right and 30 down
    const side = onScreen(screen, widened.x + widened.width, widened.y + widened.height / 4);
    await page.mouse.move(side.x + HANDLE_PX, side.y);
    await page.mouse.down();
    await page.mouse.move(side.x + HANDLE_PX + 60, side.y + 30, { steps: 8 });
    await page.mouse.up();

    const after = await fieldsOn(page, id);
    expect(after?.x).toBeCloseTo(widened.x, 1);
    expect(after?.y).toBeCloseTo(widened.y, 1);
    expect(after?.width).toBeCloseTo(widened.width + 60 / scale, 1);
    expect(after?.height).toBeCloseTo(widened.height, 1);
  } finally {
    await remove(page, [id]);
  }
});

test('scrolls with the wheel, zooms toward the pointer with Ctrl, selecting nothing', async ({
  page,
}) => {
  // Among the board's bricks, where texts are drawn
  const [first] = await query<{ x: number; y: number }>(
    'SELECT min(x) AS x, min(y) AS y FROM brick',
    [],
  );
  const screen = await viewAt(page, (first?.x ?? 0) + 600, (first?.y ?? 0) + 400);
  const before = screen.view;

  // A point of the board, a little in from its top left
  const pointer = { x: screen.size.x + 300, y: screen.size.y + 200 };
  await page.mouse.move(pointer.x, pointer.y);
  await page.mouse.wheel(0, SCROLL_PX);
  await expect.poll(async () => (await readStats(page)).centerY).not.toBe(before.centerY);
  const scrolled = await readStats(page);
  expect(scrolled.centerY).toBeCloseTo(before.centerY + SCROLL_PX / before.scale, 1);
  expect(scrolled.centerX).toBe(before.centerX);
  expect(scrolled.scale).toBe(before.scale);

  const anchor = {
    x: scrolled.centerX + (pointer.x - (screen.size.x + screen.size.width / 2)) / scrolled.scale,
    y: scrolled.centerY + (pointer.y - (screen.size.y + screen.size.height / 2)) / scrolled.scale,
  };
  await zoomWheel(page, -300);
  await expect.poll(async () => (await readStats(page)).scale).toBeGreaterThan(scrolled.scale);
  const zoomed = await readStats(page);
  expect(
    zoomed.centerX + (pointer.x - (screen.size.x + screen.size.width / 2)) / zoomed.scale,
  ).toBeCloseTo(anchor.x, 1);
  expect(
    zoomed.centerY + (pointer.y - (screen.size.y + screen.size.height / 2)) / zoomed.scale,
  ).toBeCloseTo(anchor.y, 1);

  expect(await page.evaluate(() => (window as unknown as Hooks).__selection?.selected.size)).toBe(
    0,
  );
});
