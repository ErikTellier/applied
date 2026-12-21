// Arrows and lines as a person draws them (criteria 1, 2, 3, 5 and 7 of docs/specs/arrows.md),
// with the real mouse and keyboard, at zoom 100 %, left of the board where it is empty:
// - with A, a press on a brick's side dragged to another brick makes an elbow arrow between
//   their anchors, a head at its end, drawn in the ink, saved, seen by a second page; with L, a
//   line without a head, its end free;
// - an arrow follows a brick dragged, at the frame of the drag, and after a reload;
// - a brick deleted frees the ends anchored to it where they were; an undo puts both back;
// - an arrow clicked on its line is selected, and Delete deletes it;
// - the pill of an arrow selected moves its middle segment; its end dragged off its brick is free;
// - two bricks and their arrow copied and pasted: the copy anchored to the copies.
// Each test makes its own bricks and arrows, and deletes them at its end.
import { HEAD_ARROW } from '@applied/contracts/arrow';
import { BOARD_BACKGROUND } from '@applied/contracts/chunk';
import { expect, test, type Page } from '../support/test.js';
import {
  boardFrame,
  centreOn,
  distance,
  pixelsOf,
  query,
  rgb,
  savedChanges,
  TOLERANCE,
} from '../support/board-view.js';
import {
  brick,
  colourAt,
  create,
  emptyCorner,
  onScreen,
  remove,
  rowAt,
  type Place,
  type Screen,
} from '../support/test-bricks.js';
import { dockTool } from '../support/commands.js';

// The inspector panel, shown beside every whiteboard page (whiteboard-shell.md)
const inspector = (page: Page) => page.getByRole('complementary', { name: 'Inspector' });

// The arrows' ink (BRICK_BORDER_COLOR), the selection's colour
const INK = rgb(0x3b4250);
const SELECTED = rgb(0x2563eb);

// How soon a second page shows a change, in ms
const OTHER_PAGE_MS = 3_000;

// The two bricks of a test, from its corner: A, and B right of it and below
const A = { dx: 0, dy: 0, width: 160, height: 80 };
const B = { dx: 400, dy: 200, width: 160, height: 80 };

interface ArrowRow {
  id: number;
  start_brick: number | null;
  start_side: number;
  end_brick: number | null;
  end_side: number;
  end_x: number;
  end_y: number;
  end_head: number;
}

// The arrows saved, in their order
const arrows = (): Promise<ArrowRow[]> =>
  query<ArrowRow>(
    `SELECT id, start_brick, start_side,
            end_brick, end_side, end_x, end_y, end_head
     FROM arrow ORDER BY id`,
    [],
  );

// The page's arrows, deleted ones left out
const arrowsOn = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const board = (
      window as unknown as { __board?: { arrows: { all: Iterable<{ fields: unknown }> } } }
    ).__board;
    return board ? [...board.arrows.all].filter((entry) => entry.fields !== null).length : -1;
  });

// Whether the arrows' line passes at a screen point, in the ink or another colour: the pixel
// nearest to it, across the line (a column for a horizontal piece, a row for a vertical one), mostly ink
async function inked(page: Page, at: Place, vertical: boolean, colour = INK): Promise<boolean> {
  const span = 7;
  const read = await pixelsOf(
    page,
    vertical
      ? { x: Math.floor(at.x) - 3, y: Math.floor(at.y), width: span, height: 1 }
      : { x: Math.floor(at.x), y: Math.floor(at.y) - 3, width: 1, height: span },
  );
  const around = await colourAt(page, {
    x: at.x + (vertical ? 20 : 0),
    y: at.y + (vertical ? 0 : 20),
  });
  const pixels = Array.from({ length: span }, (_, i) => (vertical ? read(i, 0) : read(0, i)));
  const nearest = Math.min(...pixels.map((pixel) => distance(pixel, colour)));

  return nearest <= 0.45 * distance(around, colour);
}

// The page's first frame with its arrows routed (ARROWS_MARK) drawn
const arrowsLoaded = (page: Page): Promise<unknown> =>
  page.waitForFunction(() => performance.getEntriesByName('board:arrows').length > 0);

// Every arrow deleted through the page, then the bricks
async function cleanUp(page: Page, ids: number[]): Promise<void> {
  const left = await arrows();

  if (left.length > 0) {
    await page.goto('/?stats');
    // The page's arrows loaded first: a delete of an arrow it does not hold yet would be dropped
    await arrowsLoaded(page);
    await page.evaluate(
      (gone) => {
        (window as unknown as { __board?: { apply: (changes: unknown[]) => void } }).__board?.apply(
          gone.map((id) => ({ op: 'delete', kind: 'arrow', id })),
        );
      },
      left.map((row) => row.id),
    );
    await savedChanges(page);
  }

  await remove(page, ids);
}

// The test's two bricks made at an empty corner, the page centred on them at 100 %
async function twoBricks(
  page: Page,
  name: string,
): Promise<{ corner: Place; a: number; b: number; screen: Screen }> {
  const corner = await emptyCorner();
  const made = [
    brick(corner.x + A.dx, corner.y + A.dy, A.width, A.height, `${name} A`),
    brick(corner.x + B.dx, corner.y + B.dy, B.width, B.height, `${name} B`),
  ];
  const ids = await create(page, made);
  const screen = await centreOn(page, corner.x + 280, corner.y + 140);
  await arrowsLoaded(page);
  const a = ids.get(`${name} A`) ?? 0;
  const b = ids.get(`${name} B`) ?? 0;
  // Both bricks held by the page (their chunk baked or their changes polled): an arrow's end on
  // a brick the page does not hold is made free
  await page.waitForFunction(
    (keys) =>
      keys.every(
        (key) =>
          (
            window as unknown as { __board?: { fieldsOf: (key: string) => unknown } }
          ).__board?.fieldsOf(key) !== undefined,
      ),
    [`#${String(a)}`, `#${String(b)}`],
  );

  return { corner, a, b, screen };
}

// How many keys the page's selection holds
const selectedCount = (page: Page): Promise<number | undefined> =>
  page.evaluate(
    () =>
      (window as unknown as { __selection?: { selected: Set<string> } }).__selection?.selected.size,
  );

// An arrow from A's right side to B's left side, made through the page and saved
async function linked(page: Page, a: number, b: number): Promise<void> {
  await page.evaluate(
    ({ from, to, endHead }) => {
      (window as unknown as { __board?: { apply: (changes: unknown[]) => void } }).__board?.apply([
        {
          op: 'create',
          kind: 'arrow',
          ref: 'a:test',
          arrow: {
            start: { brick: `#${String(from)}`, side: 1, at: 0.5, x: 0, y: 0 },
            end: { brick: `#${String(to)}`, side: 3, at: 0.5, x: 0, y: 0 },
            width: 1,
            dashed: false,
            startHead: 0,
            endHead,
            route: 0,
            bends: [],
          },
        },
      ]);
    },
    { from: a, to: b, endHead: HEAD_ARROW },
  );
  await savedChanges(page);
}

test('draws an elbow arrow between two bricks with A, and a line with L', async ({ page }) => {
  const { corner, a, b, screen } = await twoBricks(page, 'Arrow');
  const at = (x: number, y: number) => onScreen(screen, corner.x + x, corner.y + y);

  try {
    // A: pressed on A's right side, dragged near B's left side, released
    await dockTool(page, 'Arrow (A)').click();
    const from = at(A.width - 4, A.height / 2);
    const to = at(B.dx - 10, B.dy + B.height / 2 + 6);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 12 });
    await page.mouse.up();

    // Saved: from A's right side (1) to B's left side (3), a head at its end
    await expect
      .poll(async () =>
        (await arrows()).map(({ start_brick, start_side, end_brick, end_side, end_head }) => ({
          start_brick,
          start_side,
          end_brick,
          end_side,
          end_head,
        })),
      )
      .toEqual([
        { start_brick: a, start_side: 1, end_brick: b, end_side: 3, end_head: HEAD_ARROW },
      ]);

    // Drawn in the ink once unselected: along its first piece, its middle one, and its head
    const away = at(280, -120);
    await page.mouse.click(away.x, away.y);
    await page.waitForTimeout(200);
    expect(await inked(page, at(A.width + 30, A.height / 2), false)).toBe(true);
    expect(await inked(page, at(280, 140), true)).toBe(true);
    const head = at(B.dx - 6, B.dy + B.height / 2);
    expect(distance(await colourAt(page, head), INK)).toBeLessThanOrEqual(TOLERANCE);
    // No straight line from end to end: the board at the middle of the diagonal's left half
    expect(await inked(page, at(220, 90), false)).toBe(false);

    // A second page shows it within 3 s
    const other = await page.context().newPage();
    await other.goto('/?stats');
    await expect.poll(() => arrowsOn(other), { timeout: OTHER_PAGE_MS + 2_000 }).toBe(1);
    await other.close();

    // L (its button gone from the shell, its key kept): from B's bottom side to the empty board below: a line, its end free, no head
    await page.keyboard.press('l');
    const bottom = at(B.dx + B.width / 2, B.dy + B.height - 4);
    const free = at(B.dx + B.width + 120, B.dy + B.height + 100);
    await page.mouse.move(bottom.x, bottom.y);
    await page.mouse.down();
    await page.mouse.move(free.x, free.y, { steps: 12 });
    await page.mouse.up();

    await expect
      .poll(async () => (await arrows()).at(1))
      .toMatchObject({ start_brick: b, start_side: 2, end_brick: null, end_head: 0 });
    await page.mouse.click(away.x, away.y);
    await page.waitForTimeout(200);
    // Its last piece reaches the free end straight, nothing beyond it
    expect(await inked(page, at(B.dx + B.width + 100, B.dy + B.height + 100), false)).toBe(true);
    expect(await inked(page, at(B.dx + B.width + 140, B.dy + B.height + 100), false)).toBe(false);
  } finally {
    await cleanUp(page, [a, b]);
  }
});

test('routes an arrow again as its brick is dragged, and keeps it after a reload', async ({
  page,
}) => {
  const { corner, a, b, screen } = await twoBricks(page, 'Suivie');
  const at = (x: number, y: number) => onScreen(screen, corner.x + x, corner.y + y);

  try {
    await linked(page, a, b);
    const middle = at(B.dx + B.width / 2, B.dy + B.height / 2);
    await page.mouse.move(middle.x, middle.y);
    await page.mouse.down();

    // Halfway through the drag, the button still down: the head already at B's new place
    await page.mouse.move(middle.x, middle.y + 60, { steps: 6 });
    // Read on its last piece, clear of B's selection frame (4 px out, on whole device pixels)
    await expect.poll(() => inked(page, at(B.dx - 14, B.dy + B.height / 2 + 60), false)).toBe(true);

    await page.mouse.move(middle.x, middle.y + 120, { steps: 6 });
    await page.mouse.up();
    await savedChanges(page);
    const moved = at(B.dx - 6, B.dy + B.height / 2 + 120);
    await page.mouse.click(at(280, -120).x, at(280, -120).y);
    await expect
      .poll(async () => distance(await colourAt(page, moved), INK))
      .toBeLessThanOrEqual(TOLERANCE);

    // Reloaded: routed the same from the saved bricks
    const reloaded = await centreOn(page, corner.x + 280, corner.y + 140);
    const again = onScreen(reloaded, corner.x + B.dx - 6, corner.y + B.dy + B.height / 2 + 120);
    await expect
      .poll(async () => distance(await colourAt(page, again), INK))
      .toBeLessThanOrEqual(TOLERANCE);
    // The page marks the first frame with its arrows routed (the bench's opening)
    await expect
      .poll(() => page.evaluate(() => performance.getEntriesByName('board:arrows').length))
      .toBe(1);
  } finally {
    await cleanUp(page, [a, b]);
  }
});

test('keeps the board drawn once the page is idle, after the arrows shader is warmed', async ({
  page,
}) => {
  // Without the stats, which draw every frame: an idle page draws no frame, so a warm-up drawn
  // on the screen would leave it blank until the view moves. The page warms it when idle, within
  // 2 s of its opening
  await page.goto('/');
  await expect
    .poll(() => page.evaluate(() => performance.getEntriesByName('board:arrows').length))
    .toBe(1);
  await page.waitForTimeout(3_000);
  const size = await boardFrame(page);
  const row = await rowAt(page, size.x, Math.floor(size.y + size.height / 2), size.width);
  const board = rgb(BOARD_BACKGROUND);
  // The e2e board's bricks cross the middle of the screen at its opening's view
  expect(row.filter((colour) => distance(colour, board) > TOLERANCE).length).toBeGreaterThan(20);
});

test('frees the end of a brick deleted where it was, and an undo puts both back', async ({
  page,
}) => {
  const { corner, a, b, screen } = await twoBricks(page, 'Supprimée');
  const at = (x: number, y: number) => onScreen(screen, corner.x + x, corner.y + y);
  let again = 0;

  try {
    await linked(page, a, b);
    const middle = at(B.dx + B.width / 2, B.dy + B.height / 2);
    await page.mouse.click(middle.x, middle.y);
    await page.keyboard.press('Delete');
    await savedChanges(page);

    // The arrow kept, its end free at B's left side's middle
    await expect
      .poll(async () => (await arrows())[0])
      .toMatchObject({
        start_brick: a,
        end_brick: null,
        end_x: corner.x + B.dx,
        end_y: corner.y + B.dy + B.height / 2,
      });
    // Its head on that point, the free end reached straight down its last piece
    const head = at(B.dx, B.dy + B.height / 2 - 9);
    await expect
      .poll(async () => distance(await colourAt(page, head), INK))
      .toBeLessThanOrEqual(TOLERANCE);

    // Undone: the brick made again, the arrow anchored to it again
    await page.keyboard.press('Control+z');
    await savedChanges(page);
    await expect
      .poll(async () => {
        const [made] = await query<{ id: number }>('SELECT id FROM brick WHERE text = ?1', [
          'Supprimée B',
        ]);
        again = made?.id ?? 0;
        return again > 0 && (await arrows())[0]?.end_brick === again;
      })
      .toBe(true);
  } finally {
    await cleanUp(page, [a, b, again]);
  }
});

test('selects an arrow clicked on its line, and deletes it', async ({ page }) => {
  const { corner, a, b, screen } = await twoBricks(page, 'Sélectionnée');
  const at = (x: number, y: number) => onScreen(screen, corner.x + x, corner.y + y);

  try {
    await linked(page, a, b);
    // Its middle piece, 3 px aside
    const line = at(280, 140);
    await page.mouse.click(line.x + 3, line.y);
    await expect
      .poll(() =>
        page.evaluate(() => [
          ...((window as unknown as { __selection?: { selected: Set<string> } }).__selection
            ?.selected ?? []),
        ]),
      )
      .toEqual([expect.stringMatching(/^a[#:]/)]);
    // Drawn in the selection's colour
    expect(await inked(page, line, true, SELECTED)).toBe(true);

    await page.keyboard.press('Delete');
    await savedChanges(page);
    await expect.poll(async () => (await arrows()).length).toBe(0);
    // Gone at the next frames drawn, which a busy PC may give late
    await expect.poll(() => inked(page, line, true)).toBe(false);
  } finally {
    await cleanUp(page, [a, b]);
  }
});

test('moves the middle of an arrow selected by its pill, and frees its end dragged off its brick', async ({
  page,
}) => {
  const { corner, a, b, screen } = await twoBricks(page, 'Poignées');
  const at = (x: number, y: number) => onScreen(screen, corner.x + x, corner.y + y);

  try {
    await linked(page, a, b);
    const line = at(280, 140);
    await page.mouse.click(line.x + 3, line.y);
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (window as unknown as { __selection?: { selected: Set<string> } }).__selection?.selected
              .size,
        ),
      )
      .toBe(1);

    // The pill at the middle of the vertical piece, dragged 60 px right: the route's bends, the
    // vertical piece's ends, move with it (docs/specs/arrow-shaping.md)
    const moved = at(340, 140);
    await page.mouse.move(line.x, line.y);
    await page.mouse.down();
    await page.mouse.move(line.x + 30, line.y, { steps: 3 });
    await page.mouse.move(moved.x, moved.y, { steps: 3 });
    await page.mouse.up();
    await savedChanges(page);

    await expect
      .poll(async () => {
        const [row] = await query<{ bends: number[] }>('SELECT bends FROM arrow', []);
        return (row?.bends ?? []).map(Math.round);
      })
      .toEqual([corner.x + 340, corner.y + 40, corner.x + 340, corner.y + 240].map(Math.round));
    expect(await inked(page, moved, true, SELECTED)).toBe(true);

    // B's end, at the middle of its left side, dragged down onto the empty board
    const end = at(B.dx, B.dy + B.height / 2);
    const free = at(B.dx - 40, B.dy + 200);
    await page.mouse.move(end.x, end.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y + 30, { steps: 3 });
    await page.mouse.move(free.x, free.y, { steps: 3 });
    await page.mouse.up();
    await savedChanges(page);

    await expect
      .poll(async () => {
        const [row] = await arrows();
        return row ? [row.end_brick, Math.round(row.end_x), Math.round(row.end_y)] : [];
      })
      .toEqual([null, Math.round(corner.x + B.dx - 40), Math.round(corner.y + B.dy + 200)]);

    // Kept after a reload: an L to the free end (an end moved drops the bends set by hand)
    const reloaded = await centreOn(page, corner.x + 280, corner.y + 140);
    const piece = onScreen(reloaded, corner.x + B.dx - 40, corner.y + 200);
    await expect.poll(() => inked(page, piece, true)).toBe(true);
  } finally {
    await cleanUp(page, [a, b]);
  }
});

test('shapes an arrow by the pill of its end segment, kept as its brick moves, until Tracé automatique', async ({
  page,
}) => {
  const { corner, a, b, screen } = await twoBricks(page, 'Modelée');
  const at = (x: number, y: number) => onScreen(screen, corner.x + x, corner.y + y);
  const bends = async (): Promise<number[]> => {
    const [row] = await query<{ bends: number[] }>('SELECT bends FROM arrow', []);
    return (row?.bends ?? []).map(Math.round);
  };
  // A's stub, then the piece dragged up to -60, then down the Z's middle at 280
  const shaped = [
    corner.x + A.width + 16,
    corner.y - 60,
    corner.x + 280,
    corner.y - 60,
    corner.x + 280,
    corner.y + 240,
  ].map(Math.round);

  try {
    await linked(page, a, b);
    const line = at(280, 140);
    await page.mouse.click(line.x + 3, line.y);
    await expect.poll(() => selectedCount(page)).toBe(1);

    // The pill of the piece leaving A (its end segment), dragged up: A's end stays, a stub kept
    const pill = at((A.width + 280) / 2, A.height / 2);
    const up = at((A.width + 280) / 2, -60);
    await page.mouse.move(pill.x, pill.y);
    await page.mouse.down();
    await page.mouse.move(pill.x, pill.y - 30, { steps: 3 });
    await page.mouse.move(up.x, up.y, { steps: 3 });
    await page.mouse.up();
    await savedChanges(page);
    await expect.poll(bends).toEqual(shaped);
    await expect.poll(() => inked(page, at(230, -60), false, SELECTED)).toBe(true);

    // Kept after a reload, drawn in the ink once unselected
    const reloaded = await centreOn(page, corner.x + 280, corner.y + 140);
    const again = (x: number, y: number) => onScreen(reloaded, corner.x + x, corner.y + y);
    await expect.poll(() => inked(page, again(230, -60), false)).toBe(true);

    // B moved down: the bends stay, only the piece into B follows it
    const middle = again(B.dx + B.width / 2, B.dy + B.height / 2);
    await page.mouse.move(middle.x, middle.y);
    await page.mouse.down();
    await page.mouse.move(middle.x, middle.y + 40, { steps: 4 });
    await page.mouse.move(middle.x, middle.y + 80, { steps: 4 });
    await page.mouse.up();
    await savedChanges(page);
    expect(await bends()).toEqual(shaped);

    // Selected again by its shaped piece, then given back to the router
    const piece = again(230, -60);
    await page.mouse.click(piece.x, piece.y);
    await inspector(page).getByRole('button', { name: 'Auto route' }).click();
    await savedChanges(page);
    await expect.poll(bends).toEqual([]);
    await expect.poll(() => inked(page, again(230, -60), false, SELECTED)).toBe(false);
  } finally {
    await cleanUp(page, [a, b]);
  }
});

test('copies two bricks and their arrow, the copy anchored to the copies', async ({ page }) => {
  const { corner, a, b, screen } = await twoBricks(page, 'Copiée');
  const at = (x: number, y: number) => onScreen(screen, corner.x + x, corner.y + y);
  let copies: number[] = [];

  try {
    await linked(page, a, b);
    // A rectangle around both bricks and their arrow, from the empty board
    const from = at(-30, -30);
    const to = at(B.dx + B.width + 30, B.dy + B.height + 30);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 5 });
    await page.mouse.up();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (window as unknown as { __selection?: { selected: Set<string> } }).__selection?.selected
              .size,
        ),
      )
      .toBe(3);
    await page.keyboard.press('Control+c');

    // Pasted below, the group's centre 260 units down (on the screen)
    const below = at(280, 400);
    await page.mouse.move(below.x, below.y);
    await page.keyboard.press('Control+v');
    await savedChanges(page);

    await expect
      .poll(async () => {
        const made = await query<{ id: number }>(
          'SELECT id FROM brick WHERE text IN (SELECT value FROM json_each(?1)) AND id NOT IN (SELECT value FROM json_each(?2)) ORDER BY id',
          [
            ['Copiée A', 'Copiée B'],
            [a, b],
          ],
        );
        copies = made.map((row) => row.id);
        return copies.length;
      })
      .toBe(2);
    await expect
      .poll(async () => (await arrows()).map((row) => [row.start_brick, row.end_brick]).sort())
      .toEqual([[a, b], copies].sort());
    // Drawn between the copies, selected with them
    await expect.poll(() => inked(page, at(280, 400), true, SELECTED)).toBe(true);
  } finally {
    await cleanUp(page, [a, b, ...copies]);
  }
});
