// A brick's text written on the board (criteria 5 to 7 of docs/specs/text-editing.md), with the
// real mouse and keyboard, on the board of E2E_SQUARES bricks at zoom 100 %: a brick double
// clicked shows its text in a field, all of it selected, its border blue, no frame nor handles;
// a text of several lines typed grows the brick, drawn so once closed, after a reload, and on a
// second page within 3 s; the board's keys edit the text while it is open. Each test works on a
// brick of its own, created left of the board, deleted at its end.
import { BOARD_BACKGROUND } from '@applied/contracts/chunk';
import { BRICK_FILLS } from '@applied/contracts/brick';
import { expect, test, type Page } from '@playwright/test';
import { E2E } from '../servers.js';
import { distance, rgb, savedChanges, TOLERANCE, viewAt } from '../support/board-view.js';
import {
  brick,
  colourAt,
  create,
  emptyCorner,
  fieldsOn,
  FILL,
  onScreen,
  remove,
  rowAt,
  type Hooks,
} from '../support/test-bricks.js';

// The design's colours (apps/web/src/board/selection-overlay.ts, styles.css)
const SELECTED = 0x2563eb;
const TEXT_SELECTED = 0xcfddfb;

// Where the frame and the handles of a brick selected would be, out of it, in screen pixels
const FRAME_MIDDLE_PX = 4.75;

// Size M: 14 units, lines 20 high, 12 of padding (apps/web/src/board/text-layout.ts)
const LINE = 20;
const PADDING = 12;

// How soon a second page shows a change, in ms
const OTHER_PAGE_MS = 3_000;

// The field over the brick, while its text is open
const field = (page: Page) => page.locator('textarea.brick-text-field');

test('shows the text of a brick double clicked in a field, all selected, its border blue', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, 240, 80, 'Texte avant');
  const ids = await create(page, [made]);
  const id = ids.get(made.text) ?? 0;

  try {
    const screen = await viewAt(page, made.x + made.width / 2, made.y + made.height / 2);
    const topLeft = onScreen(screen, made.x, made.y);
    const bottomRight = onScreen(screen, made.x + made.width, made.y + made.height);
    const middle = { x: (topLeft.x + bottomRight.x) / 2, y: (topLeft.y + bottomRight.y) / 2 };
    const sideY = topLeft.y + (bottomRight.y - topLeft.y) / 4;

    await page.mouse.dblclick(middle.x, middle.y);

    await expect(field(page)).toBeVisible();
    await expect(field(page)).toBeFocused();
    expect(await field(page).inputValue()).toBe(made.text);
    expect(
      await field(page).evaluate((element: HTMLTextAreaElement) => [
        element.selectionStart,
        element.selectionEnd,
      ]),
    ).toEqual([0, made.text.length]);
    expect(await page.evaluate(() => (window as unknown as Hooks).__selection?.editing)).toBe(
      `#${String(id)}`,
    );

    // The field over the brick's text box, centred
    const box = await field(page).boundingBox();
    expect(box?.x).toBeCloseTo(topLeft.x + PADDING * screen.view.scale, 0);
    expect((box?.y ?? 0) + (box?.height ?? 0) / 2).toBeCloseTo(middle.y, 0);

    // Its border in the selection's colour; no frame nor handle out of it
    expect(
      distance(await colourAt(page, { x: topLeft.x + 1, y: sideY }), rgb(SELECTED)),
    ).toBeLessThanOrEqual(TOLERANCE);
    for (const point of [
      { x: topLeft.x - FRAME_MIDDLE_PX, y: sideY },
      { x: topLeft.x - FRAME_MIDDLE_PX, y: topLeft.y - FRAME_MIDDLE_PX },
      { x: middle.x, y: bottomRight.y + FRAME_MIDDLE_PX },
    ]) {
      expect(distance(await colourAt(page, point), rgb(BOARD_BACKGROUND))).toBeLessThanOrEqual(
        TOLERANCE,
      );
    }

    // The text selected, on the selection's colour
    const row = await rowAt(page, (box?.x ?? 0) + 1, middle.y, Math.round((box?.width ?? 0) - 2));
    expect(row.some((colour) => distance(colour, rgb(TEXT_SELECTED)) <= TOLERANCE)).toBe(true);
  } finally {
    await remove(page, [id]);
  }
});

test('grows a brick to a text of several lines, kept after a reload, seen by a second page', async ({
  page,
  browser,
}) => {
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, 240, 80, 'Court');
  const ids = await create(page, [made]);
  const id = ids.get(made.text) ?? 0;
  const lines = ['Service paiement', '', 'Ligne trois', 'Ligne quatre', 'Ligne cinq', 'Six'];
  const typed = lines.join('\n');
  const grown = lines.length * LINE + 2 * PADDING;
  const context = await browser.newContext({ baseURL: E2E.baseUrl, viewport: page.viewportSize() });
  const other = await context.newPage();

  try {
    const centre = { x: made.x + made.width / 2, y: made.y + grown / 2 };
    await viewAt(other, centre.x, centre.y);
    const screen = await viewAt(page, centre.x, centre.y);
    const middle = onScreen(screen, made.x + made.width / 2, made.y + made.height / 2);

    await page.mouse.dblclick(middle.x, middle.y);
    await expect(field(page)).toBeFocused();
    for (const [i, line] of lines.entries()) {
      if (i > 0) {
        await page.keyboard.press('Enter');
      }

      await page.keyboard.type(line);
    }

    // Grown as typed, its bottom drawn in its fill
    expect(await fieldsOn(page, id)).toMatchObject({ text: typed, height: grown });
    const bottom = onScreen(screen, made.x + 20, made.y + grown - 6);
    expect(distance(await colourAt(page, bottom), rgb(BRICK_FILLS[FILL]))).toBeLessThanOrEqual(
      TOLERANCE,
    );

    // Closed with Escape: the brick selected alone, the field gone, the canvas focused
    await page.keyboard.press('Escape');
    const changedAt = Date.now();
    await expect(field(page)).toHaveCount(0);
    await expect(page.locator('canvas')).toBeFocused();
    expect(
      await page.evaluate(() => [...((window as unknown as Hooks).__selection?.selected ?? [])]),
    ).toEqual([`#${String(id)}`]);

    // The second page, within 3 s
    await expect
      .poll(async () => (await fieldsOn(other, id))?.text, { intervals: [50], timeout: 6_000 })
      .toBe(typed);
    expect(Date.now() - changedAt).toBeLessThanOrEqual(OTHER_PAGE_MS);

    // Saved: so after a reload
    await savedChanges(page);
    const reloaded = await viewAt(page, centre.x, centre.y);
    expect(await fieldsOn(page, id)).toMatchObject({ text: typed, height: grown });
    const again = onScreen(reloaded, made.x + 20, made.y + grown - 6);
    expect(distance(await colourAt(page, again), rgb(BRICK_FILLS[FILL]))).toBeLessThanOrEqual(
      TOLERANCE,
    );
  } finally {
    await context.close();
    await remove(page, [id]);
  }
});

test('gives the board’s keys to the text while it is open', async ({ page }) => {
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, 240, 80, 'abc');
  const ids = await create(page, [made]);
  const id = ids.get(made.text) ?? 0;

  try {
    const screen = await viewAt(page, made.x + made.width / 2, made.y + made.height / 2);
    const middle = onScreen(screen, made.x + made.width / 2, made.y + made.height / 2);

    // Enter on the brick selected alone opens its text
    await page.mouse.click(middle.x, middle.y);
    await page.keyboard.press('Enter');
    await expect(field(page)).toBeFocused();

    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Delete');
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowUp');

    expect(await field(page).inputValue()).toBe('a ');
    expect(await fieldsOn(page, id)).toMatchObject({ x: made.x, y: made.y, text: 'a ' });
    expect(await page.locator('canvas').evaluate((canvas) => canvas.style.cursor)).not.toBe('grab');

    // Ctrl+Enter closes it
    await page.keyboard.press('Control+Enter');
    await expect(field(page)).toHaveCount(0);
    expect(await fieldsOn(page, id)).toMatchObject({ text: 'a ' });
  } finally {
    await savedChanges(page);
    await remove(page, [id]);
  }
});
