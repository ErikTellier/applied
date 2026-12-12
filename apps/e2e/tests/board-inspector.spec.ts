// The inspector as a person uses it (criteria 5 to 9 and 13 of docs/specs/inspector.md), with
// the real mouse and keyboard, on the board of E2E_SQUARES bricks at zoom 100 %:
// - the inspector hidden with nothing selected, shown as the ribbon's selection tab (Shape, in
//   violet; docs/specs/notebook.md) with the brick's name, then "2 bricks";
// - a fill, a thick dashed border and the size XL set on one brick, then a fill on two, drawn at
//   the next frame, kept after a reload, seen by a second page within 3 s;
// - a brick of three lines grown by XL;
// - Ctrl+D and Dupliquer copying two bricks, the copies selected and saved;
// - Supprimer deleting two bricks;
// - the stats overlay at the bottom left, over the lists, clear of the board and the ribbon, its
//   sections closing.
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
import { inspector, section } from '../support/ribbon.js';

// How soon a second page shows a change, in ms
const OTHER_PAGE_MS = 3_000;

// The selection's tab's colour (tokens.css, --color-context)
const VIOLET_TAB = 'rgb(124, 58, 237)';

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

test('shows the inspector only with a selection, as the ribbon’s selection tab, naming the bricks', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const first = brick(corner.x, corner.y, 160, 80, 'Passerelle\nen HTTPS');
  const second = brick(corner.x + 240, corner.y, 160, 80, 'Base');
  const ids = await create(page, [first, second]);

  try {
    const screen = await viewAt(page, corner.x + 200, corner.y + 40);
    await expect(inspector(page)).toHaveCount(0);

    await pick(page, screen, first);
    const card = inspector(page);
    await expect(card).toBeVisible();
    // On the ribbon's line, under its own tab, violet, shown in place of Home
    const tab = page.getByRole('tab', { name: 'Shape' });
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    expect(await tab.evaluate((element) => getComputedStyle(element).color)).toBe(VIOLET_TAB);
    await expect(page.getByRole('tabpanel', { name: 'Shape' }).locator('aside')).toHaveCount(1);
    // The fixed bar beside it, the same as on every tab (ribbon-unified.md)
    await expect(
      page
        .getByRole('toolbar', { name: 'Always there' })
        .getByRole('button', { name: 'Undo (Ctrl+Z)' }),
    ).toBeVisible();
    // Its fill open on the line, pressed without opening anything (selection-tab.md)
    await expect(card.getByRole('group', { name: 'Fill colors' })).toBeVisible();
    // Arrange pinned at the line's right: in sight at 1280 and 1024 px, never behind "…"
    const size = page.viewportSize();
    const arrange = page.getByRole('group', { name: 'Arrange' });
    for (const width of [1280, 1024]) {
      await page.setViewportSize({ width, height: size?.height ?? 800 });
      const remove = await arrange.getByRole('button', { name: 'Delete (Del)' }).boundingBox();
      expect((remove?.x ?? width) + (remove?.width ?? 0)).toBeLessThanOrEqual(width);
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
    await expect(card.getByRole('group', { name: 'Fill colors' })).toBeVisible();

    // Nothing selected: the card goes
    await page.keyboard.press('Escape');
    await expect(inspector(page)).toHaveCount(0);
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

test('duplicates two bricks with Ctrl+D then Dupliquer, the copies selected and saved', async ({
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
    await expect(inspector(page)).toBeVisible();

    await page.getByRole('button', { name: 'Duplicate (Ctrl+D)' }).click();
    expect(await selected(page)).toHaveLength(2);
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

test('deletes two bricks with Supprimer, gone after a reload and on a second page', async ({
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
    await page
      .getByRole('group', { name: 'Arrange' })
      .getByRole('button', { name: 'Delete (Del)' })
      .click();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));

    for (const made of [first, second]) {
      const centre = onScreen(screen, made.x + made.width / 2, made.y + made.height / 2);
      expect(isBoard(await colourAt(page, centre))).toBe(true);
    }

    await expect(inspector(page)).toHaveCount(0);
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

test('puts the stats at the bottom left, over the lists, clear of the board, its sections closing', async ({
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

    // Clear of the board, the title bar and the ribbon
    for (const other of [
      page.getByTestId('board-host'),
      page.locator('.title-bar'),
      page.locator('.ribbon'),
    ]) {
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

    // The lists under the overlay's figures, its buttons the overlay's
    const under = await page.evaluate(() => {
      const figure = document.querySelector('[data-stat="fps"]')?.getBoundingClientRect();
      const button = document.querySelector('.stats-head button')?.getBoundingClientRect();
      const at = (rect: DOMRect | undefined) =>
        rect ? document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) : null;
      return [
        at(figure)?.closest('.notebook-lists') !== null,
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
