// The inspector as a person uses it (criteria 5 to 9 and 13 of docs/specs/inspector.md, on the
// whiteboard shell of docs/specs/whiteboard-shell.md, item 5), with the real mouse and keyboard,
// on the board of E2E_SQUARES bricks at zoom 100 %:
// - the inspector panel always on the right, the page's facts in it with nothing selected, the
//   brick's name with one, "2 objects" with two, Arrange at its foot;
// - a fill, a thick dashed border and the size XL set on one brick, then a fill on two, drawn at
//   the next frame, kept after a reload, seen by a second page within 3 s;
// - a brick of three lines grown by XL;
// - Ctrl+D and the context menu's Duplicate copying two bricks, the copies selected and saved;
// - Delete deleting two bricks;
// - the inspector's Align left edges putting the left edges of three bricks together, no bar over
//   the board, one undo taking it back;
// - in a window 600 px high, the panel scrolling with no scroll bar, nothing wider than it and
//   no label cut (docs/specs/inspector-per-element.md, item 5);
// - the stats overlay at the bottom left, over the page tree, clear of the board and the top bar,
//   its sections closing.
// Each test works on bricks of its own, created left of the board where it is empty, and
// deletes those left at its end.
import { BORDER_THICK, BRICK_FILLS } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { E2E } from '../servers.js';
import {
  boardFrame,
  distance,
  isBoard,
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
  fieldsOn,
  onScreen,
  remove,
  type Hooks,
  type Screen,
} from '../support/test-bricks.js';
import { inspector, section } from '../support/inspector.js';

// How soon a second page shows a change, in ms
const OTHER_PAGE_MS = 3_000;

// The fills pressed, their indexes in BRICK_FILLS
const VIOLET = 7;
const PINK = 6;

// The stats overlay's place, from the window's bottom left
const STATS_LEFT = 16;
const STATS_BOTTOM = 16;

const selected = (page: Page): Promise<string[]> =>
  page.evaluate(() => [...((window as unknown as Hooks).__selection?.selected ?? [])]);

// A brick clicked at its centre, with Shift to add it
async function pick(page: Page, screen: Screen, made: BrickFields, shift = false): Promise<void> {
  const centre = onScreen(screen, made.x + made.width / 2, made.y + made.height / 2);

  if (shift) {
    await page.keyboard.down('Shift');
  }

  await page.mouse.click(centre.x, centre.y);

  if (shift) {
    await page.keyboard.up('Shift');
  }
}

// Whether a brick is drawn with a fill, read inside its bottom-right corner, clear of its text
// and its border
async function drawnWith(page: Page, screen: Screen, made: BrickFields, fill: number) {
  const centre = onScreen(screen, made.x + made.width - 12, made.y + made.height - 12);
  return distance(await colourAt(page, centre), rgb(BRICK_FILLS[fill] ?? 0)) <= TOLERANCE;
}

// A second page, in its own context, showing the same place
async function secondPage(browser: Browser, page: Page, x: number, y: number) {
  const context = await browser.newContext({ baseURL: E2E.baseUrl, viewport: page.viewportSize() });
  const other = await context.newPage();
  await viewAt(other, x, y, { texts: false });
  return { other, close: () => context.close() };
}

// The saved fields of bricks, by id
async function saved(ids: number[]) {
  return query<{
    id: number;
    fill: number;
    border: number;
    dashed: boolean;
    text_size: number;
    height: number;
  }>(
    `SELECT id, fill, border, dashed, text_size, height
       FROM brick WHERE id IN (SELECT value FROM json_each(?1)) ORDER BY id`,
    [ids],
  );
}

test('shows the page with nothing selected, then the bricks selected, naming them', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const first = brick(corner.x, corner.y, 160, 80, 'Passerelle\nen HTTPS');
  const second = brick(corner.x + 240, corner.y, 160, 80, 'Base');
  const ids = await create(page, [first, second]);

  try {
    const screen = await viewAt(page, corner.x + 200, corner.y + 40);
    const card = inspector(page);
    // Always there on a whiteboard page: the page's facts with nothing selected
    await expect(card).toBeVisible();
    await expect(card.getByRole('region', { name: 'Page' })).toBeVisible();
    await expect(card.getByText('Select something to see its properties here.')).toBeVisible();

    await pick(page, screen, first);
    // The brick named by its first line, its kind beside
    await expect(card.getByRole('heading', { name: 'Passerelle' })).toBeVisible();
    await expect(card.getByRole('region', { name: 'Page' })).toHaveCount(0);
    // Its fill, every colour open, pressed without opening anything (selection-tab.md)
    await expect(card.getByRole('group', { name: 'Fill colors' })).toBeVisible();
    // Arrange inside the panel, in sight at 1280 and 1024 px
    const size = page.viewportSize();
    const arrange = card.getByRole('group', { name: 'Arrange' });
    for (const width of [1280, 1024]) {
      await page.setViewportSize({ width, height: size?.height ?? 800 });
      const remove = arrange.getByRole('button', { name: 'Delete (Del)' });
      await remove.scrollIntoViewIfNeeded();
      const box = await remove.boundingBox();
      expect((box?.x ?? width) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
      await expect(
        arrange.getByRole('button', { name: 'Move to new page (Ctrl+Alt+F)' }),
      ).toBeVisible();
    }
    if (size) {
      await page.setViewportSize(size);
    }
    await expect(
      (await section(page, 'Fill')).getByRole('button', { name: 'Fill yellow' }),
    ).toHaveAttribute('aria-pressed', 'true');

    await pick(page, screen, second, true);
    await expect(card.getByRole('heading', { name: '2 objects' })).toBeVisible();
    await expect(card.getByRole('group', { name: 'Fill colors' })).toBeVisible();

    // Nothing selected: the page again
    await page.keyboard.press('Escape');
    await expect(card.getByRole('region', { name: 'Page' })).toBeVisible();
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('sets a fill, a thick dashed border and XL, on one then two, kept and seen by others', async ({
  page,
  browser,
}) => {
  const corner = await emptyCorner();
  const first = brick(corner.x, corner.y, 160, 80, 'Style 1');
  const second = brick(corner.x + 240, corner.y, 160, 80, 'Style 2');
  const ids = await create(page, [first, second]);
  const [a, b] = [ids.get(first.text) ?? 0, ids.get(second.text) ?? 0];
  const { other, close } = await secondPage(browser, page, corner.x + 200, corner.y + 40);

  try {
    const screen = await viewAt(page, corner.x + 200, corner.y + 40);
    await pick(page, screen, first);

    await (await section(page, 'All fills')).getByRole('button', { name: 'Fill purple' }).click();
    // Drawn at the next frame
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    expect(await drawnWith(page, screen, first, VIOLET)).toBe(true);
    await (await section(page, 'Border')).getByRole('button', { name: 'Thick' }).click();
    await (await section(page, 'Border style')).getByRole('button', { name: 'Dashed' }).click();
    await (await section(page, 'Text')).getByRole('button', { name: 'XL' }).click();
    const changedAt = Date.now();

    expect(await fieldsOn(page, a)).toMatchObject({
      fill: VIOLET,
      border: BORDER_THICK,
      dashed: true,
      textSize: 3,
    });
    // The keyboard back on the board
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('CANVAS');

    // The second page within 3 s
    await expect
      .poll(async () => (await fieldsOn(other, a))?.textSize, { timeout: OTHER_PAGE_MS })
      .toBe(3);
    expect(Date.now() - changedAt).toBeLessThanOrEqual(OTHER_PAGE_MS + 500);
    expect(await fieldsOn(other, a)).toMatchObject({ fill: VIOLET, dashed: true });

    // Two: one fill for both
    await pick(page, screen, second, true);
    await (await section(page, 'All fills')).getByRole('button', { name: 'Fill pink' }).click();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    expect(await drawnWith(page, screen, first, PINK)).toBe(true);
    expect(await drawnWith(page, screen, second, PINK)).toBe(true);
    await savedChanges(page);

    // Saved, and so after a reload
    expect(
      (await saved([a, b])).map((row) => [row.fill, row.border, row.dashed, row.text_size]),
    ).toEqual([
      [PINK, BORDER_THICK, true, 3],
      [PINK, 2, false, 1],
    ]);
    const reloaded = await viewAt(page, corner.x + 200, corner.y + 40, { texts: false });
    expect(await drawnWith(page, reloaded, second, PINK)).toBe(true);
    await expect
      .poll(async () => (await fieldsOn(other, b))?.fill, { timeout: OTHER_PAGE_MS })
      .toBe(PINK);
  } finally {
    await close();
    await remove(page, [a, b]);
  }
});

test('grows a brick of three lines to its text at XL, saved', async ({ page }) => {
  const corner = await emptyCorner();
  const made = { ...brick(corner.x, corner.y, 160, 60, 'un\ndeux\ntrois'), textSize: 0 };
  const ids = await create(page, [made]);
  const id = ids.get(made.text) ?? 0;

  try {
    const screen = await viewAt(page, made.x + 80, made.y + 30);
    await pick(page, screen, made);
    await (await section(page, 'Text')).getByRole('button', { name: 'XL' }).click();

    // Three lines of 24 units need more than 60
    const height = (await fieldsOn(page, id))?.height ?? 0;
    expect(height).toBeGreaterThan(3 * 24);
    await savedChanges(page);
    expect((await saved([id]))[0]).toMatchObject({ text_size: 3, height });
  } finally {
    await remove(page, [id]);
  }
});

test('duplicates two bricks with Ctrl+D then the context menu, the copies selected and saved', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const first = brick(corner.x, corner.y, 160, 80, 'Copiée 1');
  const second = brick(corner.x + 240, corner.y, 160, 80, 'Copiée 2');
  const texts = [first.text, second.text];
  await create(page, [first, second]);
  const all = async () =>
    query<{ id: number; text: string; x: number; y: number }>(
      `SELECT id, text, x, y
         FROM brick WHERE text IN (SELECT value FROM json_each(?1)) ORDER BY id`,
      [texts],
    );

  try {
    const screen = await viewAt(page, corner.x + 200, corner.y + 40);
    await pick(page, screen, first);
    await pick(page, screen, second, true);
    const originals = await selected(page);

    await page.keyboard.press('Control+d');
    const copies = await selected(page);
    expect(copies).toHaveLength(2);
    expect(copies).not.toEqual(originals);
    const fields = await page.evaluate(
      (keys) => keys.map((key) => (window as unknown as Hooks).__board?.fieldsOf(key)),
      copies,
    );
    expect(fields.map((made) => [made?.x, made?.y, made?.text])).toEqual([
      [first.x + 20, first.y + 20, first.text],
      [second.x + 20, second.y + 20, second.text],
    ]);
    await expect(inspector(page).getByRole('heading', { name: '2 objects' })).toBeVisible();

    // A right-click on a copy keeps both selected; its menu's Duplicate copies them again
    const copy = onScreen(screen, second.x + 20 + 80, second.y + 20 + 60);
    await page.mouse.click(copy.x, copy.y, { button: 'right' });
    const menu = page.getByRole('menu', { name: 'Selection' });
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitem', { name: 'Duplicate' }).click();
    await expect(menu).toBeHidden();
    const again = await selected(page);
    expect(again).toHaveLength(2);
    expect(again).not.toEqual(copies);
    await savedChanges(page);

    const rows = await all();
    expect(rows.map((row) => [row.text, row.x - corner.x, row.y - corner.y]).sort()).toEqual(
      [
        [first.text, 0, 0],
        [first.text, 20, 20],
        [first.text, 40, 40],
        [second.text, 240, 0],
        [second.text, 260, 20],
        [second.text, 280, 40],
      ].sort(),
    );

    // Kept after a reload: the furthest copy drawn
    const reloaded = await viewAt(page, corner.x + 200, corner.y + 40, { texts: false });
    expect(
      await drawnWith(page, reloaded, { ...second, x: second.x + 40, y: second.y + 40 }, 4),
    ).toBe(true);
  } finally {
    await remove(
      page,
      (await all()).map((row) => row.id),
    );
  }
});

test('deletes two bricks with Delete, gone after a reload and on a second page', async ({
  page,
  browser,
}) => {
  const corner = await emptyCorner();
  const first = brick(corner.x, corner.y, 160, 80, 'Effacée 1');
  const second = brick(corner.x + 240, corner.y, 160, 80, 'Effacée 2');
  const ids = await create(page, [first, second]);
  const [a, b] = [ids.get(first.text) ?? 0, ids.get(second.text) ?? 0];
  const { other, close } = await secondPage(browser, page, corner.x + 200, corner.y + 40);

  try {
    const screen = await viewAt(page, corner.x + 200, corner.y + 40);
    await pick(page, screen, first);
    await pick(page, screen, second, true);
    await inspector(page)
      .getByRole('group', { name: 'Arrange' })
      .getByRole('button', { name: 'Delete (Del)' })
      .click();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));

    for (const made of [first, second]) {
      const centre = onScreen(screen, made.x + made.width / 2, made.y + made.height / 2);
      expect(isBoard(await colourAt(page, centre))).toBe(true);
    }

    await expect(inspector(page).getByRole('region', { name: 'Page' })).toBeVisible();
    await expect
      .poll(async () => (await fieldsOn(other, a)) ?? (await fieldsOn(other, b)), {
        timeout: OTHER_PAGE_MS,
      })
      .toBeUndefined();
    await savedChanges(page);
    expect(await saved([a, b])).toEqual([]);
  } finally {
    await close();
    await remove(page, [a, b]);
  }
});

test('aligns three bricks left from the inspector, no bar over the board, one undo taking it back', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const one = brick(corner.x, corner.y, 160, 80, 'Aligne 1');
  const two = brick(corner.x + 120, corner.y + 140, 160, 80, 'Aligne 2');
  const three = brick(corner.x + 260, corner.y + 280, 160, 80, 'Aligne 3');
  const ids = await create(page, [one, two, three]);
  const keys = [one, two, three].map((made) => ids.get(made.text) ?? 0);
  // Their left edges as saved, from the corner, in the order they were made
  const lefts = async () =>
    (
      await query<{ x: number }>(
        'SELECT x FROM brick WHERE id IN (SELECT value FROM json_each(?1)) ORDER BY id',
        [keys],
      )
    ).map((row) => row.x - corner.x);

  try {
    const screen = await viewAt(page, corner.x + 210, corner.y + 180);
    await pick(page, screen, one);
    await pick(page, screen, two, true);
    await pick(page, screen, three, true);
    expect(await selected(page)).toHaveLength(3);

    // No bar over the board (docs/specs/inspector-per-element.md, item 1): Align left edges is
    // in the inspector's Arrange
    await expect(inspector(page).getByRole('heading', { name: '3 objects' })).toBeVisible();
    await expect(page.getByRole('toolbar', { name: 'Selection' })).toHaveCount(0);
    await inspector(page).getByRole('button', { name: 'Align left edges', exact: true }).click();
    await savedChanges(page);
    expect(await lefts()).toEqual([0, 0, 0]);

    // One undo puts the three back
    await page.keyboard.press('Control+z');
    await savedChanges(page);
    expect(await lefts()).toEqual([0, 120, 260]);
  } finally {
    await remove(page, keys);
  }
});

test('puts the stats at the bottom left, over the page tree, clear of the board, its sections closing', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, 160, 80, 'Stats');
  const ids = await create(page, [made]);

  try {
    const screen = await viewAt(page, made.x + 80, made.y + 40, { texts: false });
    await pick(page, screen, made);
    const stats = page.getByTestId('stats');
    const box = await stats.boundingBox();

    const window = page.viewportSize() ?? { width: 0, height: 0 };
    expect(box?.x).toBe(STATS_LEFT);
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeCloseTo(window.height - STATS_BOTTOM, 0);
    expect(screen.size).toEqual(await boardFrame(page));

    // Clear of the board and the top bar
    for (const other of [page.getByTestId('board-host'), page.locator('.top-bar')]) {
      const card = await other.boundingBox();
      const apart =
        !box ||
        !card ||
        box.x + box.width <= card.x ||
        card.x + card.width <= box.x ||
        box.y + box.height <= card.y ||
        card.y + card.height <= box.y;
      expect(apart).toBe(true);
    }

    // A section closed by its title
    const rendu = stats.getByRole('button', { name: 'Rendering' });
    await rendu.click();
    await expect(rendu).toHaveAttribute('aria-expanded', 'false');
    await expect(stats.locator('[data-stat="drawn"]')).toBeHidden();

    // The page tree under the overlay's figures, its buttons the overlay's
    const under = await page.evaluate(() => {
      const figure = document.querySelector('[data-stat="fps"]')?.getBoundingClientRect();
      const button = document.querySelector('.stats-head button')?.getBoundingClientRect();
      const at = (rect: DOMRect | undefined) =>
        rect ? document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) : null;
      return [
        at(figure)?.closest('.page-tree') !== null,
        at(button)?.closest('.stats-overlay') !== null,
      ];
    });
    expect(under).toEqual([true, true]);

    // Still closed at the next visit
    await page.reload();
    await expect(
      page.getByTestId('stats').getByRole('button', { name: 'Rendering' }),
    ).toHaveAttribute('aria-expanded', 'false');
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('scrolls the panel without a bar in a short window, nothing wider than it, no label cut', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, 176, 72, 'Short window');
  const ids = await create(page, [made]);

  try {
    await page.setViewportSize({ width: 1280, height: 600 });
    const screen = await viewAt(page, made.x + 88, made.y + 36);
    await pick(page, screen, made);
    await expect(inspector(page).getByRole('group', { name: 'Shape' })).toBeVisible();

    const panel = await page.evaluate(() => {
      const aside = document.querySelector<HTMLElement>('.shell-inspector');

      if (!aside) {
        return undefined;
      }

      const edge = aside.getBoundingClientRect().right;
      const before = aside.scrollTop;
      aside.scrollTop = aside.scrollHeight;

      return {
        bar: getComputedStyle(aside).scrollbarWidth,
        scrolls: aside.scrollHeight > aside.clientHeight && aside.scrollTop > before,
        wide: aside.scrollWidth > aside.clientWidth,
        past: [...aside.querySelectorAll('*')].filter(
          (element) => element.getBoundingClientRect().right > edge + 0.5,
        ).length,
        cut: [...aside.querySelectorAll<HTMLElement>('button, label, span')].filter(
          (element) =>
            !element.closest('.shell-insp-name') &&
            element.offsetWidth > 0 &&
            element.scrollWidth > element.clientWidth + 1 &&
            element.textContent.trim() !== '',
        ).length,
      };
    });

    expect(panel).toEqual({ bar: 'none', scrolls: true, wide: false, past: 0, cut: 0 });
  } finally {
    await remove(page, [...ids.values()]);
  }
});
