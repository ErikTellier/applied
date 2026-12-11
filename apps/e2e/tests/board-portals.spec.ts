// Portals as a person meets them (docs/specs/portals.md, Tests), with the real mouse and keyboard,
// on the board of E2E_SQUARES bricks at zoom 100 %:
// - Ctrl+Alt+F on three boxes draws a portal around them, their places moved into its inside, its
//   title typed; the server bakes its thumbnail, which shows the boxes in the portal's box;
// - a double click opens it: the view is in its inside, the crumbs show the path, the address
//   says `?in=`; Escape comes back, Back and Forward go through the levels, a reload stays in;
// - Ctrl+Alt+F on a plain frame makes it a portal, what it held moved into its inside;
// - the inspector's Make diagram makes one, Ctrl+wheel enters it and leaves it with no click, and
//   Unpack brings its contents back into the frame (docs/specs/portal-zoom.md).
// Each test works left of the board, where it is empty, and deletes what it made.
import { BRICK_FILLS, INSIDE_ORIGIN, SHAPE_FRAME } from '@applied/contracts/brick';
import { expect, test, type Page } from '@playwright/test';
import {
  distance,
  pressBoardCorner,
  query,
  rgb,
  savedChanges,
  TOLERANCE,
  viewAt,
} from '../support/board-view.js';
import { readStats } from '../support/stats.js';
import {
  brick,
  colourAt,
  create,
  emptyCorner,
  FILL,
  onScreen,
  type Hooks,
  type Place,
  type Screen,
} from '../support/test-bricks.js';

// A portal's test waits for its thumbnail's bake and goes through several pages: more than the
// default 30 s under a full run, its cleanup included
test.setTimeout(90_000);

// The share of a portal's smaller side kept around its thumbnail (apps/web insides.ts)
const THUMB_MARGIN = 0.08;

interface Row {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  shape: number;
  text: string;
  inside: number;
}

interface Thumb {
  rev: number;
  min_x: number;
  min_y: number;
  max_x: number;
  max_y: number;
}

// The bricks saved holding these texts
const savedOf = (texts: readonly string[]): Promise<Row[]> =>
  query<Row>(
    `SELECT id, x, y, width, height, shape, text, inside
       FROM brick WHERE text IN (SELECT value FROM json_each(?1)) ORDER BY id`,
    [texts],
  );

// A portal's thumbnail once baked
async function thumbOf(inside: number): Promise<Thumb> {
  let found: Thumb | undefined;
  await expect
    .poll(
      async () => {
        [found] = await query<Thumb>(
          'SELECT rev, min_x, min_y, max_x, max_y FROM inside_thumb WHERE inside = ?1 AND png IS NOT NULL',
          [inside],
        );
        return found !== undefined;
      },
      { timeout: 15_000 },
    )
    .toBe(true);

  if (!found) {
    throw new Error('no thumbnail');
  }

  return found;
}

// The bricks of these ids deleted, wherever they lie (a portal's chunks are never all loaded)
async function removeAll(page: Page, ids: number[]): Promise<void> {
  if (ids.length === 0) {
    return;
  }

  await page.goto('/?stats');
  await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);
  await page.evaluate((gone) => {
    (window as unknown as Hooks).__board?.apply(gone.map((id) => ({ op: 'delete', id })));
  }, ids);
  await savedChanges(page);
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

// The level the view is in, from its centre: 0 on the board, 1 in a region
const inRegion = async (page: Page): Promise<boolean> =>
  (await readStats(page)).centerX >= INSIDE_ORIGIN;

test('makes a portal of three boxes, opens it, and comes back through Escape, Back and a reload', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const boxes = [
    brick(corner.x + 40, corner.y + 60, 160, 80, 'Portail A'),
    brick(corner.x + 280, corner.y + 60, 160, 80, 'Portail B'),
    brick(corner.x + 160, corner.y + 200, 160, 80, 'Portail C'),
  ];
  const title = 'Portail e2e';
  const texts = [...boxes.map((box) => box.text), title];
  await create(page, boxes);

  try {
    const screen = await viewAt(page, corner.x + 240, corner.y + 170);
    // A marquee around the three, then the portal drawn around them, its title typed
    await drag(
      page,
      screen,
      { x: corner.x + 10, y: corner.y + 20 },
      { x: corner.x + 480, y: corner.y + 320 },
    );
    await page.keyboard.press('Control+Alt+KeyF');
    await page.keyboard.type(title);
    await page.keyboard.press('Enter');
    await savedChanges(page);

    const rows = await savedOf(texts);
    const portal = rows.find((row) => row.shape === SHAPE_FRAME);
    expect(portal?.inside).toBeGreaterThan(0);
    // Drawn 40 units around the boxes
    expect(portal).toMatchObject({ x: corner.x, y: corner.y + 20, text: title });
    for (const row of rows.filter((made) => made.shape !== SHAPE_FRAME)) {
      expect(row.x).toBeGreaterThanOrEqual(INSIDE_ORIGIN);
    }

    if (!portal) {
      throw new Error('no portal');
    }

    // Its thumbnail baked, then shown in its box: box A's middle drawn in its fill
    const thumb = await thumbOf(portal.inside);
    await page.reload();
    await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);
    const fresh = await viewAt(page, corner.x + 240, corner.y + 170);
    const margin = Math.min(portal.width, portal.height) * THUMB_MARGIN;
    const roomX = portal.width - 2 * margin;
    const roomY = portal.height - 2 * margin;
    const k = Math.min(roomX / (thumb.max_x - thumb.min_x), roomY / (thumb.max_y - thumb.min_y));
    const left = portal.x + margin + (roomX - (thumb.max_x - thumb.min_x) * k) / 2;
    const top = portal.y + margin + (roomY - (thumb.max_y - thumb.min_y) * k) / 2;
    const a = rows.find((row) => row.text === 'Portail A');

    if (!a) {
      throw new Error('no box A');
    }

    const middle = onScreen(
      fresh,
      left + (a.x + a.width / 2 - thumb.min_x) * k,
      top + (a.y + a.height / 4 - thumb.min_y) * k,
    );
    await expect
      .poll(async () => distance(await colourAt(page, middle), rgb(BRICK_FILLS[FILL])))
      .toBeLessThanOrEqual(TOLERANCE);

    // A double click opens it
    const inside = onScreen(fresh, portal.x + portal.width / 2, portal.y + portal.height - 4);
    await page.mouse.dblclick(inside.x, inside.y);
    await expect(page).toHaveURL(new RegExp(`[?&]in=${String(portal.inside)}`));
    await expect.poll(() => inRegion(page)).toBe(true);
    const crumbs = page.getByRole('navigation', { name: 'Levels' });
    await expect(crumbs.getByRole('button', { name: 'Board' })).toBeVisible();
    await expect(crumbs.getByText(title)).toBeVisible();

    // Escape comes back to the board, where the view was
    await pressBoardCorner(page);
    await page.keyboard.press('Escape');
    await expect(page).not.toHaveURL(/[?&]in=/);
    await expect.poll(() => inRegion(page)).toBe(false);
    await expect(crumbs).toBeHidden();

    // Back and Forward go through the levels
    await page.goBack();
    await expect.poll(() => inRegion(page)).toBe(true);
    await page.goBack();
    await expect.poll(() => inRegion(page)).toBe(false);
    await page.goForward();
    await expect.poll(() => inRegion(page)).toBe(true);

    // A reload stays in
    await page.reload();
    await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);
    await expect.poll(() => inRegion(page)).toBe(true);
    await expect(crumbs.getByText(title)).toBeVisible();
  } finally {
    await removeAll(
      page,
      (await savedOf(texts)).map((row) => row.id),
    );
  }
});

test('makes a plain frame a portal with Ctrl+Alt+F, what it held moved into its inside', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const frame = { ...brick(corner.x, corner.y, 500, 300, 'Cadre devenu portail', SHAPE_FRAME) };
  const boxes = [
    brick(corner.x + 40, corner.y + 60, 160, 80, 'Tenue A'),
    brick(corner.x + 280, corner.y + 160, 160, 80, 'Tenue B'),
  ];
  const texts = [frame.text, ...boxes.map((box) => box.text)];
  await create(page, [frame, ...boxes]);

  try {
    const screen = await viewAt(page, corner.x + 250, corner.y + 150);
    // The frame selected by its title, above it
    const title = onScreen(screen, corner.x + 12, corner.y - 16);
    await page.mouse.click(title.x, title.y);
    await page.keyboard.press('Control+Alt+KeyF');
    await savedChanges(page);

    const rows = await savedOf(texts);
    const made = rows.find((row) => row.shape === SHAPE_FRAME);
    expect(made?.inside).toBeGreaterThan(0);
    expect(made).toMatchObject({ x: corner.x, y: corner.y, width: 500, height: 300 });
    for (const row of rows.filter((held) => held.shape !== SHAPE_FRAME)) {
      expect(row.x).toBeGreaterThanOrEqual(INSIDE_ORIGIN);
    }

    // One undo brings them back out
    await page.keyboard.press('Control+z');
    await savedChanges(page);
    const undone = await savedOf(texts);
    expect(undone.find((row) => row.shape === SHAPE_FRAME)?.inside).toBe(0);
    for (const row of undone.filter((held) => held.shape !== SHAPE_FRAME)) {
      expect(row.x).toBeLessThan(INSIDE_ORIGIN);
    }
  } finally {
    await removeAll(
      page,
      (await savedOf(texts)).map((row) => row.id),
    );
  }
});

test('makes a diagram from the inspector, enters and leaves it by the zoom, then unpacks it (docs/specs/portal-zoom.md)', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const frame = { ...brick(corner.x, corner.y, 500, 300, 'Cadre zoome', SHAPE_FRAME) };
  const boxes = [
    brick(corner.x + 40, corner.y + 60, 160, 80, 'Zoom A'),
    brick(corner.x + 280, corner.y + 160, 160, 80, 'Zoom B'),
  ];
  const texts = [frame.text, ...boxes.map((box) => box.text)];
  await create(page, [frame, ...boxes]);

  try {
    const screen = await viewAt(page, corner.x + 250, corner.y + 150);
    const title = onScreen(screen, corner.x + 12, corner.y - 16);
    await page.mouse.click(title.x, title.y);
    await page.getByRole('button', { name: /Make diagram/ }).click();
    await savedChanges(page);
    const made = (await savedOf(texts)).find((row) => row.shape === SHAPE_FRAME);
    expect(made?.inside).toBeGreaterThan(0);

    if (!made) {
      throw new Error('no portal');
    }

    // Ctrl+wheel toward its middle until the view is in it: no click
    const middle = onScreen(screen, corner.x + 250, corner.y + 150);
    await pressBoardCorner(page);
    await page.mouse.move(middle.x, middle.y);
    await page.keyboard.down('Control');
    for (let step = 0; step < 30 && !(await inRegion(page)); step += 1) {
      await page.mouse.wheel(0, -100);
      await page.waitForTimeout(30);
    }
    await expect.poll(() => inRegion(page)).toBe(true);
    await expect(page).toHaveURL(new RegExp(`[?&]in=${String(made.inside)}`));

    // And out until it is the board again
    for (let step = 0; step < 60 && (await inRegion(page)); step += 1) {
      await page.mouse.wheel(0, 100);
      await page.waitForTimeout(30);
    }
    await page.keyboard.up('Control');
    await expect.poll(() => inRegion(page)).toBe(false);
    await expect(page).not.toHaveURL(/[?&]in=/);

    // Unpack: the boxes back in the frame, grown to hold them, a plain frame again
    const again = await viewAt(page, corner.x + 250, corner.y + 150);
    const handle = onScreen(again, corner.x + 12, corner.y - 16);
    await page.mouse.click(handle.x, handle.y);
    await page.getByRole('button', { name: /Unpack/ }).click();
    await savedChanges(page);
    await expect
      .poll(async () => (await savedOf(texts)).find((row) => row.shape === SHAPE_FRAME)?.inside)
      .toBe(0);
    const rows = await savedOf(texts);
    expect(rows.find((row) => row.shape === SHAPE_FRAME)).toMatchObject({
      x: corner.x,
      y: corner.y,
      width: 480,
      height: 260,
    });
    expect(rows.find((row) => row.text === 'Zoom A')).toMatchObject({
      x: corner.x + 40,
      y: corner.y + 40,
    });
    expect(rows.find((row) => row.text === 'Zoom B')).toMatchObject({
      x: corner.x + 280,
      y: corner.y + 140,
    });
  } finally {
    await removeAll(
      page,
      (await savedOf(texts)).map((row) => row.id),
    );
  }
});
