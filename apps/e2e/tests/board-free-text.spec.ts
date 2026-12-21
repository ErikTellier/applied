// Free text, sizes and alignment as a person meets them (docs/specs/free-text.md, Tests), with the
// real mouse and keyboard, on the board of E2E_SQUARES bricks at zoom 100 %:
// - T and a click write a free text, its first line where the click was, no fill nor border, as
//   wide as its text; it is saved as one, shown by a second page, kept after a reload, and undone;
// - a click and Escape leave nothing;
// - a side handle sets its width, and it wraps in it, taller;
// - H1 in the inspector makes it 64 units high, its box following;
// - a box's text aligned left starts against its padding, read back in its pixels.
// Each test works left of the board, where it is empty, and deletes what it made.
import { ALIGN_LEFT, BRICK_FILLS, SHAPE_TEXT } from '@applied/contracts/brick';
import { expect, test, type Page } from '../support/test.js';
import { E2E } from '../servers.js';
import {
  distance,
  isBoard,
  pressBoardCorner,
  query,
  rgb,
  savedChanges,
  viewAt,
} from '../support/board-view.js';
import {
  brick,
  create,
  emptyCorner,
  FILL,
  fieldsOn,
  onScreen,
  remove,
  rowAt,
  type Place,
} from '../support/test-bricks.js';
import { dockTool } from '../support/commands.js';

// The inspector panel, shown beside every whiteboard page (whiteboard-shell.md)
const inspector = (page: Page) => page.getByRole('complementary', { name: 'Inspector' });

// How soon a second page shows a change, in ms
const OTHER_PAGE_MS = 3_000;

// A free text's padding, and the height of one line of M with it (20 + 2 × 4), in board units
const PADDING = 4;
const ONE_LINE = 28;

// A box's padding, in board units
const BOX_PADDING = 12;

interface Row {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  fill: number;
  border: number;
  text_size: number;
  align: number;
  shape: number;
  hand_sized: number;
  text: string;
}

// The bricks saved holding these texts
const savedOf = (texts: readonly string[]): Promise<Row[]> =>
  query<Row>(
    `SELECT id, x, y, width, height, fill, border, text_size, align, shape, hand_sized, text
       FROM brick WHERE text IN (SELECT value FROM json_each(?1)) ORDER BY id`,
    [texts],
  );

const count = async (): Promise<number> =>
  (await query<{ count: number }>('SELECT count(*) AS count FROM brick', []))[0]?.count ?? 0;

// T, a click at the board point, the text typed, its editor closed: the free text saved
async function write(page: Page, at: Place, text: string): Promise<void> {
  await page.keyboard.press('t');
  await expect(dockTool(page, 'Text (T)')).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.click(at.x, at.y);
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await savedChanges(page);
}

test('writes a free text with T where it is clicked, with no box, kept, shown and undone', async ({
  page,
  browser,
}) => {
  const corner = await emptyCorner();
  const text = 'Une note libre';
  const screen = await viewAt(page, corner.x, corner.y, { texts: false });
  const at = (x: number, y: number) => onScreen(screen, x, y);
  const context = await browser.newContext({ baseURL: E2E.baseUrl, viewport: page.viewportSize() });
  const other = await context.newPage();
  await viewAt(other, corner.x, corner.y, { texts: false });

  try {
    await write(page, at(corner.x, corner.y), text);
    await expect(dockTool(page, 'Select (V)')).toHaveAttribute('aria-pressed', 'true');

    // Its text's corner at the click, one line high, as wide as its text: wider than its first
    // word, narrower than a box would be
    const [free] = await savedOf([text]);
    expect(free).toMatchObject({
      x: corner.x - PADDING,
      y: corner.y - PADDING,
      height: ONE_LINE,
      fill: 0,
      border: 0,
      text_size: 1,
      align: ALIGN_LEFT,
      shape: SHAPE_TEXT,
      hand_sized: 0,
    });
    expect(free?.width).toBeGreaterThan(60);
    expect(free?.width).toBeLessThan(140);

    // No box: the board within its padding, at its corners, the text drawn within
    await pressBoardCorner(page);
    const left = free?.x ?? 0;
    const right = left + (free?.width ?? 0);
    const top = free?.y ?? 0;
    for (const point of [
      at(left + 1, top + 1),
      at(right - 1, top + 1),
      at(right - 1, top + ONE_LINE - 1),
    ]) {
      expect(isBoard(await colourAt(page, point))).toBe(true);
    }
    const line = at(left, top + ONE_LINE / 2);
    const row = await rowAt(page, line.x, line.y, Math.round(free?.width ?? 0));
    expect(row.some((colour) => !isBoard(colour))).toBe(true);

    // A second page shows it as a free text within 3 s
    await expect
      .poll(async () => (await fieldsOn(other, free?.id ?? 0))?.shape, { timeout: OTHER_PAGE_MS })
      .toBe(SHAPE_TEXT);

    // Kept after a reload, then undone on the page that made it
    await viewAt(other, corner.x, corner.y);
    expect(await fieldsOn(other, free?.id ?? 0)).toMatchObject({
      shape: SHAPE_TEXT,
      align: ALIGN_LEFT,
      text,
    });
    await page.keyboard.press('Control+z');
    await savedChanges(page);
    expect(await savedOf([text])).toEqual([]);
  } finally {
    await context.close();
    await remove(
      page,
      (await savedOf([text])).map((row) => row.id),
    );
  }
});

test('leaves nothing for a click and Escape', async ({ page }) => {
  const corner = await emptyCorner();
  const screen = await viewAt(page, corner.x, corner.y, { texts: false });
  const before = await count();

  await write(page, onScreen(screen, corner.x, corner.y), '');

  expect(await count()).toBe(before);
});

test('keeps the width a side handle sets, wrapping its text in it, taller', async ({ page }) => {
  const corner = await emptyCorner();
  const text = 'Une note libre assez longue pour passer à la ligne';
  const screen = await viewAt(page, corner.x, corner.y, { texts: false });
  const at = (x: number, y: number) => onScreen(screen, x, y);

  try {
    await write(page, at(corner.x, corner.y), text);
    const [wide] = await savedOf([text]);
    expect(wide?.height).toBe(ONE_LINE);

    // Its east side, the free text still selected, dragged to 150 units wide
    const east = at((wide?.x ?? 0) + (wide?.width ?? 0), (wide?.y ?? 0) + ONE_LINE / 2);
    const to = at((wide?.x ?? 0) + 150, (wide?.y ?? 0) + ONE_LINE / 2);
    await page.mouse.move(east.x, east.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
    await savedChanges(page);

    const [narrow] = await savedOf([text]);
    expect(narrow).toMatchObject({ x: wide?.x, y: wide?.y, width: 150, hand_sized: 1 });
    expect(narrow?.height).toBeGreaterThan(2 * ONE_LINE);
  } finally {
    await remove(
      page,
      (await savedOf([text])).map((row) => row.id),
    );
  }
});

test('grows a free text set to H1 to its text, 64 units high', async ({ page }) => {
  const corner = await emptyCorner();
  const text = 'Un titre';
  const screen = await viewAt(page, corner.x, corner.y, { texts: false });

  try {
    await write(page, onScreen(screen, corner.x, corner.y), text);
    const [small] = await savedOf([text]);

    // Only its size, alignment and colour are offered
    await expect(inspector(page).getByRole('region', { name: 'Fill' })).toHaveCount(0);
    await expect(inspector(page).getByRole('region', { name: 'Shape' })).toHaveCount(0);
    await inspector(page).getByRole('button', { name: 'Text style: Body' }).click();
    await inspector(page).getByRole('menuitemradio', { name: 'Heading H1' }).click();
    await savedChanges(page);

    const [title] = await savedOf([text]);
    // A line of H1 is 64 × 20 / 14 units high, with the padding
    expect(title).toMatchObject({ text_size: 6, height: Math.ceil((64 * 20) / 14 + 2 * PADDING) });
    expect(title?.width).toBeGreaterThan(3 * (small?.width ?? 0));
  } finally {
    await remove(
      page,
      (await savedOf([text])).map((row) => row.id),
    );
  }
});

test('starts a box’s text aligned left against its padding', async ({ page }) => {
  const corner = await emptyCorner();
  const centred = { ...brick(corner.x, corner.y, 400, 60, 'Centre'), fill: FILL };
  const left = {
    ...brick(corner.x, corner.y + 100, 400, 60, 'Gauche'),
    fill: FILL,
    align: ALIGN_LEFT,
  };
  const made = await create(page, [centred, left]);

  try {
    const screen = await viewAt(page, corner.x, corner.y + 50);
    const fill = rgb(BRICK_FILLS[FILL]);
    // The first pixel of the text along its line, from the box's left edge
    const firstInk = async (y: number): Promise<number> => {
      const from = onScreen(screen, corner.x + 4, y + 30);
      const row = await rowAt(page, from.x, from.y, 392);
      return row.findIndex((colour) => distance(colour, fill) > 120) + 4;
    };

    await expect.poll(() => firstInk(corner.y + 100)).toBeGreaterThanOrEqual(BOX_PADDING - 1);
    expect(await firstInk(corner.y + 100)).toBeLessThanOrEqual(BOX_PADDING + 3);
    // The centred one starts far from its left edge
    expect(await firstInk(corner.y)).toBeGreaterThan(150);
    expect((await savedOf(['Gauche']))[0]?.align).toBe(ALIGN_LEFT);
  } finally {
    await remove(page, [...made.values()]);
  }
});

// The colour at the screen point
async function colourAt(page: Page, point: Place): Promise<number[]> {
  const [colour] = await rowAt(page, point.x, point.y, 1);
  return colour ?? [];
}
