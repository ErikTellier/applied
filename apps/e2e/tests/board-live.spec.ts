// The live layer as drawn (criteria 8 and 9 of docs/specs/live-layer.md): on the board of
// E2E_SQUARES bricks, at zoom 100 %, a brick moved, restyled and retexted through
// `window.__board` is drawn at the next frame at its new place, its old place showing the board;
// it is still there after a reload, and a second page shows it within 3 s. A brick moved under
// another drawn later has its text hidden by it, as a baked brick's. Each test puts its brick
// back as it was, for the tests after it.
import { BRICK_BORDER_COLOR, BRICK_FILLS, BRICK_TEXT_COLOR } from '@applied/contracts/brick';
import { expect, test, type Page } from '../support/test.js';
import { E2E } from '../servers.js';
import {
  applyChanges,
  distance,
  isBoard,
  pixelsOf,
  query,
  rgb,
  savedChanges,
  TOLERANCE,
  viewAt,
  type BoardFrame,
} from '../support/board-view.js';
import type { BoardStats } from '../support/stats.js';

// The space kept free around the brick, in units, and the margin of the picture around it
const CLEARANCE = 40;
const MARGIN_PX = 12;

// The most the two places of the moved brick may span together, in units, to show at once
const SPAN_WIDTH = 1_100;
const SPAN_HEIGHT = 560;

// The band along a brick's top edge, within its padding: below its border, above its own text
const TOP_BAND = 12;
const BAND_TOP = 5;
const BAND_BOTTOM = 11;

// How soon a second page shows a change, in ms
const OTHER_PAGE_MS = 3_000;

// The text the moved brick takes
const NEW_TEXT = 'Déplacée';

// The selection's frame (apps/web/src/board/selection-overlay.ts)
const SELECTED_COLOR = 0x2563eb;

interface Brick {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  fill: number;
  text: string;
}

interface Place {
  x: number;
  y: number;
}

interface Screen {
  view: BoardStats;
  size: BoardFrame;
}

// The first brick with a thick solid border in Ink, a fill and a centred text of size M to XL,
// CLEARANCE units clear of every other, and the nearest place where it is clear of every other and of
// itself, both within one screen at zoom 100 %
async function brickToMove(): Promise<{ brick: Brick; to: Place }> {
  const [found] = await query<Brick & { to_x: number; to_y: number }>(
    `WITH RECURSIVE b AS (SELECT id, x, y,
                       width, height, fill, text,
                       border, dashed, text_size, align, shape, color FROM brick),
          dxs(dx) AS (SELECT -1000 UNION ALL SELECT dx + 40 FROM dxs WHERE dx < 1000),
          dys(dy) AS (SELECT -480 UNION ALL SELECT dy + 40 FROM dys WHERE dy < 480),
          alone AS (
            SELECT b.* FROM b
             WHERE b.border = 2 AND NOT b.dashed AND b.text_size BETWEEN 1 AND 3
               AND b.width >= 160 AND b.shape = 0 AND b.color = 0 AND b.align = 0
               AND b.text <> ''
               AND NOT EXISTS (
                 SELECT 1 FROM b o
                  WHERE o.id <> b.id
                    AND o.x < b.x + b.width + ?1 AND o.x + o.width > b.x - ?1
                    AND o.y < b.y + b.height + ?1 AND o.y + o.height > b.y - ?1)
             -- The first few alone: a place is looked for around them only, a search that
             -- took seconds for every brick alone, more than the test had under a full run
             ORDER BY b.id LIMIT 8),
          place AS (
            SELECT a.*, a.x + dx AS to_x, a.y + dy AS to_y, abs(dx) + abs(dy) AS far
              FROM alone a, dxs, dys
             WHERE max(a.x + dx, a.x) + a.width - min(a.x + dx, a.x) <= ?2
               AND max(a.y + dy, a.y) + a.height - min(a.y + dy, a.y) <= ?3)
     SELECT p.id, p.x, p.y, p.width, p.height, p.fill, p.text, p.to_x, p.to_y FROM place p
      WHERE NOT (p.to_x < p.x + p.width + ?1 AND p.to_x + p.width > p.x - ?1
                 AND p.to_y < p.y + p.height + ?1 AND p.to_y + p.height > p.y - ?1)
        AND NOT EXISTS (
          SELECT 1 FROM b o
           WHERE o.id <> p.id
             AND o.x < p.to_x + p.width + ?1 AND o.x + o.width > p.to_x - ?1
             AND o.y < p.to_y + p.height + ?1 AND o.y + o.height > p.to_y - ?1)
      ORDER BY p.id, p.far
      LIMIT 1`,
    [CLEARANCE, SPAN_WIDTH, SPAN_HEIGHT],
  );

  if (!found) {
    throw new Error('No brick stands alone with a free place near it');
  }

  const { to_x: x, to_y: y, ...brick } = found;
  return { brick, to: { x, y } };
}

// The first brick drawn over the line of another's text near its top edge once that other is
// moved under it: a large text, an earlier id (its rank is lower: the board fits in one chunk),
// no brick drawn later than the covering one over its band
async function brickToHide(): Promise<{ hidden: Brick; over: Brick }> {
  const [found] = await query<{ hidden: string; over: string }>(
    `WITH b AS (SELECT id, x, y,
                       width, height, fill, text,
                       text_size, align, shape FROM brick)
     SELECT json_object('id', a.id, 'x', a.x, 'y', a.y, 'width', a.width,
              'height', a.height, 'fill', a.fill, 'text', a.text) AS hidden,
            json_object('id', o.id, 'x', o.x, 'y', o.y, 'width', o.width,
              'height', o.height, 'fill', o.fill, 'text', o.text) AS over
       FROM b a JOIN b o ON o.id > a.id
      WHERE a.text <> '' AND a.text_size BETWEEN 2 AND 3 AND a.shape < 4 AND a.align = 0
        AND o.width >= 120 AND o.shape = 0
        AND NOT EXISTS (
          SELECT 1 FROM b t
           WHERE t.id > o.id
             AND t.x < o.x + o.width AND t.x + t.width > o.x
             AND t.y < o.y + ?1 AND t.y + t.height > o.y)
      ORDER BY o.id, a.id
      LIMIT 1`,
    [TOP_BAND],
  );

  if (!found) {
    throw new Error('No brick may be moved under another');
  }

  return { hidden: JSON.parse(found.hidden) as Brick, over: JSON.parse(found.over) as Brick };
}

// The screen point of a board point
function onScreen(screen: Screen, x: number, y: number): Place {
  return {
    x: screen.size.x + screen.size.width / 2 + (x - screen.view.centerX) * screen.view.scale,
    y: screen.size.y + screen.size.height / 2 + (y - screen.view.centerY) * screen.view.scale,
  };
}

// What the screen shows where a brick of this size lies at this place: whether it shows a brick
// of this fill, with the thick border and an inked text, or only the board
async function lookAt(
  page: Page,
  screen: Screen,
  place: Place,
  brick: Brick,
  fill: number,
): Promise<{ brick: boolean; board: boolean }> {
  const corner = onScreen(screen, place.x, place.y);
  const width = brick.width * screen.view.scale;
  const height = brick.height * screen.view.scale;
  const clip = {
    x: Math.round(corner.x) - MARGIN_PX,
    y: Math.round(corner.y) - MARGIN_PX,
    width: Math.round(width) + 2 * MARGIN_PX,
    height: Math.round(height) + 2 * MARGIN_PX,
  };
  const pixel = await pixelsOf(page, clip);
  // Its edges where they fall on the screen, between pixels when the brick lies at a fraction
  const [left, top] = [corner.x - clip.x, corner.y - clip.y];
  const [right, bottom] = [left + width, top + height];
  const [middleX, middleY] = [(left + right) / 2, (top + bottom) / 2];
  const near = (x: number, y: number, color: number): boolean =>
    distance(pixel(x, y), rgb(color)) <= TOLERANCE;

  let inked = 0;
  let board = true;

  for (let y = top + 2; y < bottom - 2; y++) {
    for (let x = left + 2; x < right - 2; x++) {
      inked += distance(pixel(x, y), rgb(BRICK_TEXT_COLOR)) <= 2 * TOLERANCE ? 1 : 0;
      board &&= isBoard(pixel(x, y));
    }
  }

  return {
    brick:
      near(left + 1.5, middleY, BRICK_BORDER_COLOR) &&
      near(middleX, top + 1.5, BRICK_BORDER_COLOR) &&
      near(left + 8, middleY, BRICK_FILLS[fill] ?? 0) &&
      near(middleX, top + 6, BRICK_FILLS[fill] ?? 0) &&
      inked > 20,
    board,
  };
}

// From now, notes when a change reaches the page: at the first frame a brick is in its live
// layer, or when a chunk baked again arrives (the bake may come before the page reads the change;
// the chunks are fetched by the page's worker, which its context sees). Returns when it did, in
// ms since the epoch (Infinity while it has not)
async function watchArrival(page: Page): Promise<() => Promise<number>> {
  let chunkAt = Infinity;
  page.context().on('requestfinished', (request) => {
    if (/\/chunks\/-?\d+\/-?\d+\/[1-9]\d*$/.test(request.url())) {
      chunkAt = Math.min(chunkAt, Date.now());
    }
  });
  await page.evaluate(() => {
    const watched = window as unknown as { __board?: { live: number }; __liveAt?: number };
    const frame = (): void => {
      if ((watched.__board?.live ?? 0) > 0 && watched.__liveAt === undefined) {
        watched.__liveAt = Date.now();
      }

      requestAnimationFrame(frame);
    };
    frame();
  });

  return async () => {
    const liveAt = await page.evaluate(
      () => (window as unknown as { __liveAt?: number }).__liveAt ?? Infinity,
    );
    return Math.min(liveAt, chunkAt);
  };
}

test('draws a brick moved, restyled and retexted at the next frame, on every page', async ({
  page,
  browser,
}) => {
  const { brick, to } = await brickToMove();
  // A fill far from the board's and from the brick's own
  const fill = brick.fill === 4 ? 2 : 4;
  const middle = {
    x: (Math.min(brick.x, to.x) + Math.max(brick.x, to.x) + brick.width) / 2,
    y: (Math.min(brick.y, to.y) + Math.max(brick.y, to.y) + brick.height) / 2,
  };
  test.info().annotations.push({ type: 'brick', description: JSON.stringify({ brick, to }) });

  // A second page on the board, in its own context, showing the same place
  const context = await browser.newContext({
    baseURL: E2E.baseUrl,
    viewport: page.viewportSize(),
  });
  const other = await context.newPage();
  const otherScreen = await viewAt(other, middle.x, middle.y);
  const screen = await viewAt(page, middle.x, middle.y);
  expect(await lookAt(page, screen, brick, brick, brick.fill)).toEqual({
    brick: true,
    board: false,
  });

  try {
    // Its pointer on the brick: the halo must not stay where the brick was
    const over = onScreen(otherScreen, brick.x + brick.width / 2, brick.y + brick.height / 2);
    await other.mouse.move(over.x, over.y);
    const arrivedAt = await watchArrival(other);
    const changedAt = Date.now();
    const live = await applyChanges(page, [
      { op: 'update', id: brick.id, fields: { x: to.x, y: to.y, fill, text: NEW_TEXT } },
    ]);

    // The next frame: the brick drawn live at its new place, its old place the board's
    expect(live).toBe(1);
    expect(await lookAt(page, screen, to, brick, fill)).toEqual({ brick: true, board: false });
    expect(await lookAt(page, screen, brick, brick, fill)).toEqual({ brick: false, board: true });

    // The second page: drawn there, within 3 s of the change
    await expect
      .poll(async () => {
        const [at, from] = [
          await lookAt(other, otherScreen, to, brick, fill),
          await lookAt(other, otherScreen, brick, brick, fill),
        ];
        return at.brick && from.board;
      })
      .toBe(true);
    expect((await arrivedAt()) - changedAt).toBeLessThanOrEqual(OTHER_PAGE_MS);

    // Saved: still there after a reload
    await savedChanges(page);
    const reloaded = await viewAt(page, middle.x, middle.y);
    expect(await lookAt(page, reloaded, to, brick, fill)).toEqual({ brick: true, board: false });
    expect(await lookAt(page, reloaded, brick, brick, fill)).toEqual({
      brick: false,
      board: true,
    });
  } finally {
    await applyChanges(page, [
      {
        op: 'update',
        id: brick.id,
        fields: { x: brick.x, y: brick.y, fill: brick.fill, text: brick.text },
      },
    ]);
    await savedChanges(page);
    await context.close();
  }
});

test('keeps the frame of a brick selected on it when another page moves it', async ({
  page,
  browser,
}) => {
  const { brick, to } = await brickToMove();
  const middle = {
    x: (Math.min(brick.x, to.x) + Math.max(brick.x, to.x) + brick.width) / 2,
    y: (Math.min(brick.y, to.y) + Math.max(brick.y, to.y) + brick.height) / 2,
  };
  const context = await browser.newContext({
    baseURL: E2E.baseUrl,
    viewport: page.viewportSize(),
  });
  const other = await context.newPage();
  const screen = await viewAt(other, middle.x, middle.y);
  await viewAt(page, middle.x, middle.y);

  // Whether the selection's blue is drawn along the left side of a brick at this place
  const framed = async (place: Place): Promise<boolean> => {
    const corner = onScreen(screen, place.x, place.y);
    const height = Math.round(brick.height * screen.view.scale);
    const clip = {
      x: Math.round(corner.x) - MARGIN_PX,
      y: Math.round(corner.y),
      width: 12,
      height,
    };
    const pixel = await pixelsOf(other, clip);
    let rows = 0;

    for (let y = 20; y < height - 20; y++) {
      rows += Array.from({ length: 12 }, (_, x) => x).some(
        (x) => distance(pixel(x, y), rgb(SELECTED_COLOR)) <= 2 * TOLERANCE,
      )
        ? 1
        : 0;
    }

    return rows > (height - 40) / 2;
  };

  try {
    const at = onScreen(screen, brick.x + brick.width / 2, brick.y + brick.height / 2);
    await other.mouse.click(at.x, at.y);
    await expect.poll(() => framed(brick)).toBe(true);
    await other.mouse.move(screen.size.x + 5, screen.size.y + 5);
    await applyChanges(page, [{ op: 'update', id: brick.id, fields: { x: to.x, y: to.y } }]);
    await expect.poll(() => framed(to)).toBe(true);
    expect(await framed(brick)).toBe(false);
  } finally {
    await applyChanges(page, [{ op: 'update', id: brick.id, fields: { x: brick.x, y: brick.y } }]);
    await savedChanges(page);
    await context.close();
  }
});

test('hides the text of a live brick under a brick drawn over it', async ({ page }) => {
  const { hidden, over } = await brickToHide();
  // The hidden brick's text centred on the band along the covering brick's top edge
  const to = {
    x: over.x + over.width / 2 - hidden.width / 2,
    y: over.y + (BAND_TOP + BAND_BOTTOM) / 2 - hidden.height / 2,
  };
  test.info().annotations.push({ type: 'bricks', description: JSON.stringify({ hidden, over }) });
  const screen = await viewAt(page, over.x + over.width / 2, over.y);

  try {
    const live = await applyChanges(page, [
      { op: 'update', id: hidden.id, fields: { x: to.x, y: to.y } },
    ]);
    expect(live).toBe(1);

    // The band within the covering brick's padding, along its top edge, the corners left out:
    // only its fill, though the live brick's text runs under it
    const corner = onScreen(screen, over.x + 16, over.y + BAND_TOP);
    const clip = {
      x: Math.round(corner.x),
      y: Math.round(corner.y),
      width: Math.round((over.width - 32) * screen.view.scale),
      height: Math.round((BAND_BOTTOM - BAND_TOP) * screen.view.scale),
    };
    const pixel = await pixelsOf(page, clip);
    const fill = rgb(BRICK_FILLS[over.fill] ?? 0);
    let foreign = 0;

    for (let y = 0; y < clip.height; y++) {
      for (let x = 0; x < clip.width; x++) {
        foreign += distance(pixel(x, y), fill) > TOLERANCE ? 1 : 0;
      }
    }

    expect(foreign).toBe(0);
  } finally {
    await applyChanges(page, [
      { op: 'update', id: hidden.id, fields: { x: hidden.x, y: hidden.y } },
    ]);
    await savedChanges(page);
  }
});
