// Copy, cut and paste as a person uses them (criteria 4 to 7 of docs/specs/copy-paste.md), with
// the real mouse and keyboard, on the board of E2E_SQUARES bricks at zoom 100 %:
// - three bricks selected, Ctrl+C, Ctrl+V under the pointer: the copies there, laid out and
//   filled as the originals, selected, saved, seen by a second page within 3 s; Ctrl+V again
//   elsewhere: three more; one Ctrl+Z takes the last three away;
// - Ctrl+X: the bricks gone; Ctrl+V elsewhere: back there; two Ctrl+Z: back where they were;
// - copied in one page, pasted in a second;
// - a text in the clipboard pasted as a brick holding it; with a text open, pasted in the field.
// Each test works left of the board, where it is empty, and deletes the bricks it made.
import type { BrickFields } from '@applied/contracts/change';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { E2E } from '../servers.js';
import { query, savedChanges, viewAt } from '../support/board-view.js';
import {
  brick,
  create,
  emptyCorner,
  onScreen,
  remove,
  type Hooks,
  type Place,
  type Screen,
} from '../support/test-bricks.js';

// How soon a second page shows a change, in ms
const OTHER_PAGE_MS = 3_000;

interface Row {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  fill: number;
  text: string;
}

// The bricks saved holding these texts, in the order of the texts then of their place
async function savedOf(texts: readonly string[]): Promise<Row[]> {
  const rows = await query<Row>(
    `SELECT id::integer AS id, x::float8 AS x, y::float8 AS y, width::float8 AS width,
            height::float8 AS height, fill, text
       FROM public.brick WHERE text = ANY($1) ORDER BY x, y`,
    [texts],
  );
  return rows.sort((a, b) => texts.indexOf(a.text) - texts.indexOf(b.text) || a.x - b.x);
}

// The bricks the page holds selected
async function selectedOn(page: Page): Promise<BrickFields[]> {
  return page.evaluate(() => {
    const hooks = window as unknown as Hooks;
    return [...(hooks.__selection?.selected ?? [])].flatMap((key) => {
      const fields = hooks.__board?.fieldsOf(key);
      return fields ? [fields] : [];
    });
  });
}

// The bricks a page holds within a board rectangle, by a count of their texts
async function heldWithin(page: Page, texts: readonly string[]): Promise<number> {
  const rows = await savedOf(texts);
  const held = await page.evaluate(
    (ids) => ids.filter((id) => (window as unknown as Hooks).__board?.fieldsOf(`#${String(id)}`)),
    rows.map((row) => row.id),
  );
  return held.length;
}

// A marquee drawn from one board corner to another, selecting what it meets
async function marquee(page: Page, screen: Screen, from: Place, to: Place): Promise<void> {
  const start = onScreen(screen, from.x, from.y);
  const end = onScreen(screen, to.x, to.y);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 5 });
  await page.mouse.up();
}

// The pointer moved over a board point
async function pointAt(page: Page, screen: Screen, x: number, y: number): Promise<void> {
  const point = onScreen(screen, x, y);
  await page.mouse.move(point.x, point.y);
}

// Whether two rows lie at the same place within a hundredth of a unit, shifted by (dx, dy)
const shifted = (row: Row | undefined, from: Row | undefined, dx: number, dy: number): boolean =>
  row !== undefined &&
  from !== undefined &&
  Math.abs(row.x - (from.x + dx)) < 0.01 &&
  Math.abs(row.y - (from.y + dy)) < 0.01 &&
  row.width === from.width &&
  row.height === from.height &&
  row.fill === from.fill &&
  row.text === from.text;

async function secondPage(browser: Browser, page: Page, x: number, y: number) {
  const context = await browser.newContext({ baseURL: E2E.baseUrl, viewport: page.viewportSize() });
  const other = await context.newPage();
  const screen = await viewAt(other, x, y, { texts: false });
  return { other, screen, close: () => context.close() };
}

// Three bricks, their group from (0, 0) to (280, 160) from the corner, its centre (140, 80)
function three(corner: Place, name: string): BrickFields[] {
  return [
    brick(corner.x, corner.y, 120, 60, `${name} A`),
    brick(corner.x + 160, corner.y, 120, 60, `${name} B`),
    brick(corner.x, corner.y + 100, 120, 60, `${name} C`),
  ];
}

test('copies three bricks and pastes them under the pointer, twice, then undoes one', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const corner = await emptyCorner();
  const made = three(corner, 'Copiée');
  const texts = made.map((fields) => fields.text);
  await create(page, made);
  const { other, close } = await secondPage(browser, page, corner.x + 300, corner.y + 80);

  try {
    const screen = await viewAt(page, corner.x + 300, corner.y + 80, { texts: false });
    const originals = await savedOf(texts);
    expect(originals).toHaveLength(3);

    await marquee(
      page,
      screen,
      { x: corner.x - 20, y: corner.y - 20 },
      {
        x: corner.x + 300,
        y: corner.y + 180,
      },
    );
    expect(await selectedOn(page)).toHaveLength(3);
    await page.keyboard.press('Control+c');

    // Pasted with the group's centre at (600, 80) from the corner: moved (460, 0)
    await pointAt(page, screen, corner.x + 600, corner.y + 80);
    await page.keyboard.press('Control+v');
    const selected = await selectedOn(page);
    expect(selected.map((fields) => [fields.x - corner.x, fields.y - corner.y]).sort()).toEqual(
      [
        [460, 0],
        [620, 0],
        [460, 100],
      ].sort(),
    );
    await savedChanges(page);
    const once = await savedOf(texts);
    expect(once).toHaveLength(6);

    for (const original of originals) {
      expect(once.some((row) => row.id !== original.id && shifted(row, original, 460, 0))).toBe(
        true,
      );
    }

    // Seen by the second page
    await expect.poll(() => heldWithin(other, texts), { timeout: OTHER_PAGE_MS }).toBe(6);

    // Pasted again, the centre at (600, 300): moved (460, 220)
    await pointAt(page, screen, corner.x + 600, corner.y + 300);
    await page.keyboard.press('Control+v');
    await savedChanges(page);
    const twice = await savedOf(texts);
    expect(twice).toHaveLength(9);

    for (const original of originals) {
      expect(twice.some((row) => shifted(row, original, 460, 220))).toBe(true);
    }

    // One Ctrl+Z takes the second paste away
    await page.keyboard.press('Control+z');
    await savedChanges(page);
    const undone = await savedOf(texts);
    expect(undone).toHaveLength(6);
    expect(undone.map((row) => row.id).sort()).toEqual(once.map((row) => row.id).sort());
    await expect.poll(() => heldWithin(other, texts), { timeout: OTHER_PAGE_MS }).toBe(6);
  } finally {
    await close();
    await remove(
      page,
      (await savedOf(texts)).map((row) => row.id),
    );
  }
});

test('cuts three bricks, pastes them elsewhere, and puts them back in two Ctrl+Z', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const made = three(corner, 'Coupée');
  const texts = made.map((fields) => fields.text);
  await create(page, made);

  try {
    const screen = await viewAt(page, corner.x + 300, corner.y + 80, { texts: false });
    const originals = await savedOf(texts);

    await marquee(
      page,
      screen,
      { x: corner.x - 20, y: corner.y - 20 },
      {
        x: corner.x + 300,
        y: corner.y + 180,
      },
    );
    await page.keyboard.press('Control+x');
    await savedChanges(page);
    expect(await savedOf(texts)).toEqual([]);

    // Pasted with the group's centre at (600, 280) from the corner: moved (460, 200)
    await pointAt(page, screen, corner.x + 600, corner.y + 280);
    await page.keyboard.press('Control+v');
    await savedChanges(page);
    const pasted = await savedOf(texts);
    expect(pasted).toHaveLength(3);

    for (const original of originals) {
      expect(pasted.some((row) => row.id !== original.id && shifted(row, original, 460, 200))).toBe(
        true,
      );
    }

    // Two Ctrl+Z: the paste taken away, then the cut
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await savedChanges(page);
    const back = await savedOf(texts);
    expect(back).toHaveLength(3);

    for (const original of originals) {
      expect(back.some((row) => shifted(row, original, 0, 0))).toBe(true);
    }
  } finally {
    await remove(
      page,
      (await savedOf(texts)).map((row) => row.id),
    );
  }
});

test('copies in one page and pastes in a second', async ({ page, browser }) => {
  const corner = await emptyCorner();
  const made = three(corner, 'Partagée');
  const texts = made.map((fields) => fields.text);
  await create(page, made);
  // The second page in the same browser, sharing its clipboard
  const {
    other,
    screen: otherScreen,
    close,
  } = await secondPage(browser, page, corner.x + 300, corner.y + 80);

  try {
    const screen = await viewAt(page, corner.x + 300, corner.y + 80, { texts: false });
    const originals = await savedOf(texts);

    await marquee(
      page,
      screen,
      { x: corner.x - 20, y: corner.y - 20 },
      {
        x: corner.x + 300,
        y: corner.y + 180,
      },
    );
    await page.keyboard.press('Control+c');

    // Pasted in the second page, the centre at (600, 80): moved (460, 0)
    await other.bringToFront();
    await pointAt(other, otherScreen, corner.x + 600, corner.y + 80);
    await other.mouse.click(
      onScreen(otherScreen, corner.x + 600, corner.y + 80).x,
      onScreen(otherScreen, corner.x + 600, corner.y + 80).y,
    );
    await other.keyboard.press('Control+v');
    await savedChanges(other);
    const rows = await savedOf(texts);
    expect(rows).toHaveLength(6);

    for (const original of originals) {
      expect(rows.some((row) => shifted(row, original, 460, 0))).toBe(true);
    }

    expect(await selectedOn(other)).toHaveLength(3);
  } finally {
    await close();
    await remove(
      page,
      (await savedOf(texts)).map((row) => row.id),
    );
  }
});

test('pastes a text from elsewhere as a brick, and into an open text as the field’s', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, 176, 72, 'Ouverte');
  const pastedText = 'Collé depuis ailleurs';
  const texts = [made.text, pastedText, `${made.text}${pastedText}`];
  await create(page, [made]);

  try {
    const screen = await viewAt(page, corner.x + 300, corner.y + 80, { texts: false });
    await page.evaluate((text) => navigator.clipboard.writeText(text), pastedText);

    // Over the board, at (500, 200) from the corner: one brick of 176 × 72 centred there
    const empty = onScreen(screen, corner.x + 500, corner.y + 200);
    await page.mouse.click(empty.x, empty.y);
    await page.keyboard.press('Control+v');
    await savedChanges(page);
    const rows = await query<Row>(
      `SELECT id::integer AS id, x::float8 AS x, y::float8 AS y, width::float8 AS width,
              height::float8 AS height, fill, text FROM public.brick WHERE text = $1`,
      [pastedText],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      x: corner.x + 500 - 88,
      y: corner.y + 200 - 36,
      width: 176,
      height: 72,
    });
    expect((await selectedOn(page)).map((fields) => fields.text)).toEqual([pastedText]);

    // With a text open: pasted in the field, no brick made
    const centre = onScreen(screen, made.x + 20, made.y + 20);
    await page.mouse.dblclick(centre.x, centre.y);
    const field = page.locator('textarea.brick-text-field');
    await expect(field).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.press('Control+v');
    await expect(field).toHaveValue(`${made.text}${pastedText}`);
    await page.keyboard.press('Escape');
    await savedChanges(page);
    expect(await savedOf(texts)).toHaveLength(2);
  } finally {
    await remove(
      page,
      (await savedOf(texts)).map((row) => row.id),
    );
  }
});
