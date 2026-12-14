// Page cards as a person meets them (docs/specs/notebook.md, items 4 to 6, criteria 5 and 6), with
// the real mouse and keyboard, on the board of E2E_SQUARES bricks at zoom 100 %:
// - Move to new page (Ctrl+Alt+F) on three boxes: a new page under the board's, the boxes moved to
//   it, a card in their place whose title typed names the page; its thumbnail shows the boxes;
// - a double click on the card opens the page (`?page=`); Back and Forward go between the two, a
//   reload stays on it;
// - Ctrl+Alt+F on a plain frame makes it the card, and one undo takes the page away again;
// - the inspector's Move to new page (the panel's Arrange, docs/specs/whiteboard-shell.md,
//   item 5), Ctrl+wheel into the card opens its page and out of it goes Back; its page dragged
//   from the tree draws a second card, a rename names both, deleting the page from its row's menu
//   leaves frames titled "Deleted page" and its undo gives them back.
// Each test works left of the board, where it is empty, and deletes what it made, pages included.
import { BRICK_FILLS, INSIDE_ORIGIN, SHAPE_FRAME } from '@applied/contracts/brick';
import { DELETED_PAGE_TITLE } from '@applied/contracts/title';
import { expect, test, type Page } from '@playwright/test';
import { E2E } from '../servers.js';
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
import { rowMenu, tree, treeName } from '../support/tree.js';

// A card's test waits for its thumbnail's bake and goes through several pages: more than the
// default 30 s under a full run, its cleanup included
test.setTimeout(90_000);

// The share of a card's smaller side kept around its thumbnail (apps/web insides.ts)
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

// A page's thumbnail once baked, by its region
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

// The bricks of these ids deleted, wherever they lie (a page's chunks are never all loaded)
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

// The page shown by a card: its id, title and region, undefined when there is none
async function pageOf(region: number): Promise<{ id: number; title: string } | undefined> {
  const [found] = await query<{ id: number; title: string }>(
    'SELECT id, title FROM page WHERE region = ?1',
    [region],
  );
  return found;
}

// The pages showing these regions deleted through the API, after the bricks
async function removePages(regions: number[]): Promise<void> {
  for (const region of regions) {
    const found = region > 0 ? await pageOf(region) : undefined;

    if (found) {
      await fetch(`${E2E.apiUrl}/v1/pages/${String(found.id)}`, { method: 'DELETE' });
    }
  }
}

// The view on a page's region, from its centre: false on the board's page
const inRegion = async (page: Page): Promise<boolean> =>
  (await readStats(page)).centerX >= INSIDE_ORIGIN;

test('moves three boxes to a new page, opens it by its card, and goes Back, Forward and reloads', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const boxes = [
    brick(corner.x + 40, corner.y + 60, 160, 80, 'Carte A'),
    brick(corner.x + 280, corner.y + 60, 160, 80, 'Carte B'),
    brick(corner.x + 160, corner.y + 200, 160, 80, 'Carte C'),
  ];
  const title = 'Carte e2e';
  const texts = [...boxes.map((box) => box.text), title];
  const regions: number[] = [];
  await create(page, boxes);

  try {
    const screen = await viewAt(page, corner.x + 240, corner.y + 170);
    // A marquee around the three, then the card drawn around them, its title typed
    await drag(
      page,
      screen,
      { x: corner.x + 10, y: corner.y + 20 },
      { x: corner.x + 480, y: corner.y + 320 },
    );
    await page.keyboard.press('Control+Alt+KeyF');
    await expect.poll(async () => (await savedOf(['Untitled page'])).length).toBe(1);
    await page.keyboard.press('Control+a');
    await page.keyboard.type(title);
    await page.keyboard.press('Enter');
    await savedChanges(page);

    const rows = await savedOf(texts);
    const card = rows.find((row) => row.shape === SHAPE_FRAME);
    expect(card?.inside).toBeGreaterThan(0);
    // Drawn 40 units around the boxes
    expect(card).toMatchObject({ x: corner.x, y: corner.y + 20, text: title });
    for (const row of rows.filter((made) => made.shape !== SHAPE_FRAME)) {
      expect(row.x).toBeGreaterThanOrEqual(INSIDE_ORIGIN);
    }

    if (!card) {
      throw new Error('no card');
    }

    regions.push(card.inside);
    // The card's title names its page, a subpage of the board's
    await expect.poll(async () => (await pageOf(card.inside))?.title).toBe(title);
    const shown = await pageOf(card.inside);

    // Its thumbnail baked, then shown in its box: box A's middle drawn in its fill
    const thumb = await thumbOf(card.inside);
    await page.reload();
    await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);
    const fresh = await viewAt(page, corner.x + 240, corner.y + 170);
    const margin = Math.min(card.width, card.height) * THUMB_MARGIN;
    const roomX = card.width - 2 * margin;
    const roomY = card.height - 2 * margin;
    const k = Math.min(roomX / (thumb.max_x - thumb.min_x), roomY / (thumb.max_y - thumb.min_y));
    const left = card.x + margin + (roomX - (thumb.max_x - thumb.min_x) * k) / 2;
    const top = card.y + margin + (roomY - (thumb.max_y - thumb.min_y) * k) / 2;
    const a = rows.find((row) => row.text === 'Carte A');

    if (!a || !shown) {
      throw new Error('no box A, or no page');
    }

    const middle = onScreen(
      fresh,
      left + (a.x + a.width / 2 - thumb.min_x) * k,
      top + (a.y + a.height / 4 - thumb.min_y) * k,
    );
    await expect
      .poll(async () => distance(await colourAt(page, middle), rgb(BRICK_FILLS[FILL])))
      .toBeLessThanOrEqual(TOLERANCE);

    // A double click opens its page
    const inside = onScreen(fresh, card.x + card.width / 2, card.y + card.height - 4);
    await page.mouse.dblclick(inside.x, inside.y);
    await expect(page).toHaveURL(new RegExp(`[?&]page=${String(shown.id)}`));
    await expect.poll(() => inRegion(page)).toBe(true);
    await expect(tree(page).locator('li[aria-current="page"] .page-tree-name')).toHaveText(title);

    // Back and Forward go between the two pages
    await page.goBack();
    await expect.poll(() => inRegion(page)).toBe(false);
    await page.goForward();
    await expect.poll(() => inRegion(page)).toBe(true);

    // A reload stays on it
    await page.reload();
    await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);
    await expect.poll(() => inRegion(page)).toBe(true);
    await expect(tree(page).locator('li[aria-current="page"] .page-tree-name')).toHaveText(title);
  } finally {
    await removeAll(
      page,
      (await savedOf(texts)).map((row) => row.id),
    );
    await removePages(regions);
  }
});

test('makes a plain frame the card of a new page with Ctrl+Alt+F, one undo taking it back', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const frame = { ...brick(corner.x, corner.y, 500, 300, 'Cadre devenu carte', SHAPE_FRAME) };
  const boxes = [
    brick(corner.x + 40, corner.y + 60, 160, 80, 'Tenue A'),
    brick(corner.x + 280, corner.y + 160, 160, 80, 'Tenue B'),
  ];
  const texts = [frame.text, ...boxes.map((box) => box.text)];
  const regions: number[] = [];
  await create(page, [frame, ...boxes]);

  try {
    const screen = await viewAt(page, corner.x + 250, corner.y + 150);
    // The frame selected by its title, above it
    const title = onScreen(screen, corner.x + 12, corner.y - 16);
    await page.mouse.click(title.x, title.y);
    await page.keyboard.press('Control+Alt+KeyF');
    await expect
      .poll(async () => (await savedOf(texts)).find((row) => row.shape === SHAPE_FRAME)?.inside)
      .toBeGreaterThan(0);
    await savedChanges(page);

    const rows = await savedOf(texts);
    const made = rows.find((row) => row.shape === SHAPE_FRAME);
    expect(made).toMatchObject({ x: corner.x, y: corner.y, width: 500, height: 300 });
    for (const row of rows.filter((held) => held.shape !== SHAPE_FRAME)) {
      expect(row.x).toBeGreaterThanOrEqual(INSIDE_ORIGIN);
    }

    if (!made) {
      throw new Error('no card');
    }

    regions.push(made.inside);
    // The page is named after the frame
    await expect.poll(async () => (await pageOf(made.inside))?.title).toBe(frame.text);

    // One undo brings them back out, and the page is gone
    await page.keyboard.press('Control+z');
    await savedChanges(page);
    await expect.poll(async () => pageOf(made.inside)).toBeUndefined();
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
    await removePages(regions);
  }
});

test('opens a page by zooming into its card and goes Back by zooming out; two cards follow its title and its deletion', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const frame = { ...brick(corner.x, corner.y, 500, 300, 'Cadre zoome', SHAPE_FRAME) };
  const boxes = [
    brick(corner.x + 40, corner.y + 60, 160, 80, 'Zoom A'),
    brick(corner.x + 280, corner.y + 160, 160, 80, 'Zoom B'),
  ];
  const renamed = 'Cadre renomme';
  const texts = [frame.text, renamed, DELETED_PAGE_TITLE, ...boxes.map((box) => box.text)];
  const regions: number[] = [];
  await create(page, [frame, ...boxes]);

  try {
    const screen = await viewAt(page, corner.x + 250, corner.y + 150);
    const title = onScreen(screen, corner.x + 12, corner.y - 16);
    await page.mouse.click(title.x, title.y);
    // Arrange's Move to new page, in the inspector (whiteboard-shell.md, item 5)
    await page
      .getByRole('complementary', { name: 'Inspector' })
      .getByRole('group', { name: 'Arrange' })
      .getByRole('button', { name: /Move to new page/ })
      .click();
    await expect
      .poll(async () => (await savedOf(texts)).find((row) => row.shape === SHAPE_FRAME)?.inside)
      .toBeGreaterThan(0);
    await savedChanges(page);
    const made = (await savedOf(texts)).find((row) => row.shape === SHAPE_FRAME);

    if (!made) {
      throw new Error('no card');
    }

    regions.push(made.inside);
    await expect.poll(async () => (await pageOf(made.inside))?.title).toBe(frame.text);
    const shown = await pageOf(made.inside);

    // Ctrl+wheel toward its middle until its page is shown: no click
    const middle = onScreen(screen, corner.x + 250, corner.y + 150);
    await pressBoardCorner(page);
    await page.mouse.move(middle.x, middle.y);
    await page.keyboard.down('Control');
    for (let step = 0; step < 30 && !(await inRegion(page)); step += 1) {
      await page.mouse.wheel(0, -100);
      await page.waitForTimeout(30);
    }
    await expect.poll(() => inRegion(page)).toBe(true);
    await expect(page).toHaveURL(new RegExp(`[?&]page=${String(shown?.id)}`));

    // And out until the board's page is shown again, by Back
    for (let step = 0; step < 60 && (await inRegion(page)); step += 1) {
      await page.mouse.wheel(0, 100);
      await page.waitForTimeout(30);
    }
    await page.keyboard.up('Control');
    await expect.poll(() => inRegion(page)).toBe(false);
    await expect(page).not.toHaveURL(new RegExp(`[?&]page=${String(shown?.id)}`));

    // A second card of it, its page dragged from the tree onto the board (ribbon-unified.md,
    // item 12), selected where it landed: the selection's bar shown
    const canvas = page.locator('canvas').first();
    const box = await canvas.boundingBox();
    await treeName(page, frame.text).dragTo(canvas, {
      targetPosition: { x: (box?.width ?? 800) / 2, y: (box?.height ?? 600) / 2 },
    });
    await expect(page.getByRole('toolbar', { name: 'Selection' })).toBeVisible();
    await savedChanges(page);
    await expect
      .poll(
        async () =>
          (await savedOf([frame.text])).filter((row) => row.inside === made.inside).length,
      )
      .toBe(2);

    // The page renamed: both cards take its title
    const response = await fetch(`${E2E.apiUrl}/v1/pages/${String(shown?.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: renamed }),
    });
    expect(response.status).toBe(200);
    expect((await savedOf([renamed])).length).toBe(2);

    // The page deleted from its row's menu: both cards become plain frames, given back by Ctrl+Z
    await rowMenu(page, 'page', renamed);
    await page.getByRole('menuitem', { name: 'Delete page' }).click();
    await expect.poll(async () => (await savedOf([DELETED_PAGE_TITLE])).length).toBe(2);
    expect((await savedOf([DELETED_PAGE_TITLE])).every((row) => row.inside === 0)).toBe(true);
    await pressBoardCorner(page);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await savedOf([renamed])).length).toBe(2);
    expect((await savedOf([renamed])).every((row) => row.inside === made.inside)).toBe(true);
  } finally {
    await removeAll(
      page,
      (await savedOf(texts)).map((row) => row.id),
    );
    await removePages(regions);
  }
});
