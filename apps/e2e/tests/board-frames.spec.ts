// Frames as a person meets them (docs/specs/frames.md, Tests), with the real mouse and keyboard, on
// the board of E2E_SQUARES bricks at zoom 100 %:
// - F and a drag around two boxes make a frame, its title typed above it, saved as shape 5 and
//   drawn behind the boxes made before it;
// - dragging the frame by its title moves the boxes wholly inside it, kept after a reload;
// - a marquee started inside the frame selects the boxes, not the frame;
// - copying the frame and pasting it duplicates its contents;
// - deleting the frame deletes its contents, and undo brings all of them back.
// Each test works left of the board, where it is empty, and deletes what it made.
import { BRICK_FILLS, SHAPE_FRAME } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { expect, test, type Page } from '../support/test.js';
import {
  distance,
  pressBoardCorner,
  query,
  rgb,
  savedChanges,
  TOLERANCE,
  viewAt,
} from '../support/board-view.js';
import {
  brick,
  colourAt,
  create,
  emptyCorner,
  FILL,
  onScreen,
  remove,
  type Hooks,
  type Place,
  type Screen,
} from '../support/test-bricks.js';
import { dockTool } from '../support/commands.js';

// A frame title's gap above the frame and its line at M, in board units: its centre lies
// GAP + LINE / 2 above the frame's top
const TITLE_ABOVE = 6 + 20 / 2;

interface Row {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  shape: number;
  text: string;
}

// The bricks saved holding these texts, by id
const savedOf = (texts: readonly string[]): Promise<Row[]> =>
  query<Row>(
    `SELECT id, x, y, width, height, shape, text
       FROM brick WHERE text IN (SELECT value FROM json_each(?1)) ORDER BY id`,
    [texts],
  );

// The bricks the page holds selected
function selectedOn(page: Page): Promise<BrickFields[]> {
  return page.evaluate(() => {
    const hooks = window as unknown as Hooks;
    return [...(hooks.__selection?.selected ?? [])].flatMap((key) => {
      const fields = hooks.__board?.fieldsOf(key);
      return fields ? [fields] : [];
    });
  });
}

// A press at one board point, a drag to another and a release
async function drag(page: Page, screen: Screen, from: Place, to: Place): Promise<void> {
  const start = onScreen(screen, from.x, from.y);
  const end = onScreen(screen, to.x, to.y);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await page.mouse.up();
}

// A click on a board point
async function clickAt(page: Page, screen: Screen, at: Place): Promise<void> {
  const point = onScreen(screen, at.x, at.y);
  await page.mouse.click(point.x, point.y);
}

// Two boxes, and a frame of 500 by 300 holding them wholly, its top-left corner at the corner
function framed(corner: Place, name: string): { frame: BrickFields; boxes: BrickFields[] } {
  return {
    frame: { ...brick(corner.x, corner.y, 500, 300, `${name} cadre`, SHAPE_FRAME), color: 1 },
    boxes: [
      brick(corner.x + 40, corner.y + 60, 160, 80, `${name} A`),
      brick(corner.x + 280, corner.y + 160, 160, 80, `${name} B`),
    ],
  };
}

// The point on a frame's title, near its start
const titleOf = (frame: BrickFields): Place => ({ x: frame.x + 12, y: frame.y - TITLE_ABOVE });

test('makes a frame with F and a drag, its title above it, behind the boxes it surrounds', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const boxes = [
    brick(corner.x + 40, corner.y + 60, 160, 80, 'Entourée A'),
    brick(corner.x + 280, corner.y + 160, 160, 80, 'Entourée B'),
  ];
  const title = 'Cadre tracé';
  const texts = [...boxes.map((box) => box.text), title];
  await create(page, boxes);

  try {
    const screen = await viewAt(page, corner.x + 250, corner.y + 150);
    await page.keyboard.press('f');
    await expect(dockTool(page, 'Frame (F)')).toHaveAttribute('aria-pressed', 'true');
    await drag(page, screen, corner, { x: corner.x + 500, y: corner.y + 300 });
    await page.keyboard.type(title);
    await page.keyboard.press('Enter');
    await savedChanges(page);

    const [frame] = (await savedOf(texts)).filter((row) => row.shape === SHAPE_FRAME);
    expect(frame).toMatchObject({ x: corner.x, y: corner.y, width: 500, height: 300, text: title });

    // Made after them, yet drawn behind them: their fill shows near their corners, away from
    // their texts, and not between them
    await pressBoardCorner(page);
    const fillAt = async (x: number, y: number): Promise<boolean> =>
      distance(await colourAt(page, onScreen(screen, x, y)), rgb(BRICK_FILLS[FILL])) <= TOLERANCE;
    for (const box of boxes) {
      await expect.poll(() => fillAt(box.x + 12, box.y + 12)).toBe(true);
    }
    expect(await fillAt(corner.x + 240, corner.y + 30)).toBe(false);
  } finally {
    await remove(
      page,
      (await savedOf(texts)).map((row) => row.id),
    );
  }
});

test('moves the boxes wholly inside a frame dragged by its title, kept after a reload', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const { frame, boxes } = framed(corner, 'Portée');
  // A box half out of the frame stays where it is
  const outside = brick(corner.x + 440, corner.y + 20, 160, 80, 'Portée dehors');
  const texts = [frame.text, ...boxes.map((box) => box.text), outside.text];
  await create(page, [frame, ...boxes, outside]);

  try {
    const before = await savedOf(texts);
    const screen = await viewAt(page, corner.x + 400, corner.y + 150);
    await drag(page, screen, titleOf(frame), { x: titleOf(frame).x + 300, y: titleOf(frame).y });
    await savedChanges(page);

    const after = await savedOf(texts);
    for (const row of before) {
      const moved = after.find((made) => made.id === row.id);
      const dx = row.text === outside.text ? 0 : 300;
      expect(moved).toMatchObject({ x: row.x + dx, y: row.y });
    }

    // A second load reads them where they were dropped
    await viewAt(page, corner.x + 400, corner.y + 150);
    const reloaded = await page.evaluate(
      (ids) => ids.map((id) => (window as unknown as Hooks).__board?.fieldsOf(`#${String(id)}`)?.x),
      after.map((row) => row.id),
    );
    expect(reloaded).toEqual(after.map((row) => row.x));
  } finally {
    await remove(
      page,
      (await savedOf(texts)).map((row) => row.id),
    );
  }
});

test('selects the boxes, not the frame, with a marquee started inside it', async ({ page }) => {
  const corner = await emptyCorner();
  const { frame, boxes } = framed(corner, 'Encadrée');
  const texts = [frame.text, ...boxes.map((box) => box.text)];
  const made = await create(page, [frame, ...boxes]);

  try {
    const screen = await viewAt(page, corner.x + 250, corner.y + 150);
    await drag(
      page,
      screen,
      { x: corner.x + 20, y: corner.y + 30 },
      { x: corner.x + 480, y: corner.y + 280 },
    );

    const selected = await selectedOn(page);
    expect(selected.map((fields) => fields.text).sort()).toEqual(
      boxes.map((box) => box.text).sort(),
    );
    expect(made.size).toBe(3);
  } finally {
    await remove(
      page,
      (await savedOf(texts)).map((row) => row.id),
    );
  }
});

test('copies a frame with its contents, and pastes them all', async ({ page }) => {
  const corner = await emptyCorner();
  const { frame, boxes } = framed(corner, 'Dupliquée');
  const texts = [frame.text, ...boxes.map((box) => box.text)];
  await create(page, [frame, ...boxes]);

  try {
    const screen = await viewAt(page, corner.x + 500, corner.y + 150);
    await clickAt(page, screen, titleOf(frame));
    expect((await selectedOn(page)).map((fields) => fields.text)).toEqual([frame.text]);
    await page.keyboard.press('Control+c');

    // Pasted with its group's centre 600 units right of the original's
    const target = onScreen(screen, corner.x + 850, corner.y + 150 - TITLE_ABOVE / 2);
    await page.mouse.move(target.x, target.y);
    await page.keyboard.press('Control+v');
    await savedChanges(page);

    // Every copy shifted as the frame's, about 600 units right (the paste snaps to the grid)
    const rows = await savedOf(texts);
    expect(rows).toHaveLength(6);
    const shiftOf = (text: string): number[] => {
      const [original, copy] = rows.filter((row) => row.text === text);
      return [(copy?.x ?? 0) - (original?.x ?? 0), (copy?.y ?? 0) - (original?.y ?? 0)];
    };
    const [dx = 0, dy = 0] = shiftOf(frame.text);
    expect(Math.abs(dx - 600)).toBeLessThanOrEqual(20);
    expect(Math.abs(dy)).toBeLessThanOrEqual(20);
    for (const text of texts) {
      expect(shiftOf(text)).toEqual([dx, dy]);
    }
  } finally {
    await remove(
      page,
      (await savedOf(texts)).map((row) => row.id),
    );
  }
});

test('deletes a frame with its contents, and brings them all back on undo', async ({ page }) => {
  const corner = await emptyCorner();
  const { frame, boxes } = framed(corner, 'Effacée');
  const texts = [frame.text, ...boxes.map((box) => box.text)];
  await create(page, [frame, ...boxes]);

  try {
    const screen = await viewAt(page, corner.x + 250, corner.y + 150);
    // Grabbed by its border, in the band a few pixels wide along its left side
    await clickAt(page, screen, { x: corner.x + 2, y: corner.y + 150 });
    expect((await selectedOn(page)).map((fields) => fields.text)).toEqual([frame.text]);

    await page.keyboard.press('Delete');
    await savedChanges(page);
    expect(await savedOf(texts)).toEqual([]);

    await page.keyboard.press('Control+z');
    await savedChanges(page);
    expect((await savedOf(texts)).map((row) => row.text).sort()).toEqual([...texts].sort());
  } finally {
    await remove(
      page,
      (await savedOf(texts)).map((row) => row.id),
    );
  }
});
