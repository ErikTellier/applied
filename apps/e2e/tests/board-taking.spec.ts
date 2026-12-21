// Taking things by hand (docs/specs/variables-and-prefabs.md, step 1, items 1 to 5), with the real
// mouse and keyboard at zoom 100 %: a screen lying on the page holds a card holding a title. A click
// on the title takes the card, a double click goes in to the title, Shift+Enter goes back out, and
// Ctrl and a click take the title at once; the menu's "Select layer" lists the three, the front
// first; Alt and a drag copies a box, the original staying, one undo taking the copy back. The test
// works left of the board, where it is empty, and deletes what it made. An object held by a frame within
// the card is reached by one double click and dragged at once (docs/specs/page-cards-names.md, item 8).
import { SHAPE_FRAME } from '@applied/contracts/brick';
import { expect, test } from '../support/test.js';
import { query, savedChanges, viewAt } from '../support/board-view.js';
import { inspector } from '../support/inspector.js';
import { brick, create, emptyCorner, onScreen, remove } from '../support/test-bricks.js';

test('takes the outer object first, goes in and out, and copies by Alt and a drag', async ({
  page,
}) => {
  // Five gestures in one board's session, each saved: longer than one
  test.slow();
  const corner = await emptyCorner();
  const ids = await create(page, [
    brick(corner.x, corner.y, 600, 500, 'Screen', SHAPE_FRAME),
    brick(corner.x + 50, corner.y + 60, 400, 300, 'Card', SHAPE_FRAME),
    brick(corner.x + 100, corner.y + 120, 200, 60, 'Title'),
    brick(corner.x + 700, corner.y + 120, 120, 60, 'Loose'),
  ]);
  const made = [...ids.values()];

  try {
    const screen = await viewAt(page, corner.x + 400, corner.y + 250);
    const heading = (name: string) => inspector(page).getByRole('heading', { name, exact: true });
    const title = onScreen(screen, corner.x + 150, corner.y + 150);

    // The outer object first: the card, not the title
    await page.mouse.click(title.x, title.y);
    await expect(heading('Card')).toBeVisible();

    // One level in by a double click, out by Shift+Enter
    await page.mouse.dblclick(title.x, title.y);
    await expect(heading('Title')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    // The mouse's own click takes no modifiers: Ctrl held by the keyboard
    await page.keyboard.down('Control');
    await page.mouse.click(title.x, title.y);
    await page.keyboard.up('Control');
    await expect(heading('Title')).toBeVisible();
    await page.keyboard.press('Shift+Enter');
    await expect(heading('Card')).toBeVisible();

    // What lies under the pointer, the front first
    await page.mouse.click(title.x, title.y, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Select layer' }).click();
    const layers = page.getByRole('menuitem', { name: /^(Title|Card|Screen)$/ });
    await expect(layers).toHaveText(['Title', 'Card', 'Screen']);
    await page.getByRole('menuitem', { name: 'Title', exact: true }).click();
    await expect(heading('Title')).toBeVisible();

    // Alt and a drag: a copy moved, the original where it was
    const loose = onScreen(screen, corner.x + 760, corner.y + 150);
    await page.mouse.click(loose.x, loose.y);
    await page.mouse.move(loose.x, loose.y);
    await page.keyboard.down('Alt');
    await page.mouse.down();
    await page.mouse.move(loose.x, loose.y + 200, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
    await savedChanges(page);
    const copies = (): Promise<{ id: number; y: number }[]> =>
      query<{ id: number; y: number }>(
        "SELECT id, y FROM brick WHERE text = 'Loose' ORDER BY y",
        [],
      );
    await expect
      .poll(async () => (await copies()).map((row) => row.y))
      .toEqual([corner.y + 120, corner.y + 320]);
    made.push(...(await copies()).map((row) => row.id));

    // One undo: the copy gone, the original left
    await page.keyboard.press('Control+z');
    await savedChanges(page);
    await expect.poll(async () => (await copies()).length).toBe(1);
  } finally {
    await remove(page, made);
  }
});

test('reaches an object two frames deep by one double click, then drags it', async ({ page }) => {
  const corner = await emptyCorner();
  const ids = await create(page, [
    brick(corner.x, corner.y, 600, 500, 'Screen', SHAPE_FRAME),
    brick(corner.x + 50, corner.y + 60, 400, 300, 'Card', SHAPE_FRAME),
    brick(corner.x + 80, corner.y + 100, 340, 200, 'Row', SHAPE_FRAME),
    brick(corner.x + 100, corner.y + 120, 160, 60, 'Deep'),
  ]);
  const made = [...ids.values()];

  try {
    const screen = await viewAt(page, corner.x + 300, corner.y + 250);
    const deep = onScreen(screen, corner.x + 150, corner.y + 150);
    await page.mouse.dblclick(deep.x, deep.y);
    await expect(inspector(page).getByRole('heading', { name: 'Deep', exact: true })).toBeVisible();

    await page.mouse.down();
    await page.mouse.move(deep.x + 60, deep.y + 70, { steps: 8 });
    await page.mouse.up();
    await savedChanges(page);

    const placeOf = async (text: string): Promise<{ x: number; y: number } | undefined> =>
      (await query<{ x: number; y: number }>('SELECT x, y FROM brick WHERE text = ?1', [text]))[0];
    await expect
      .poll(async () => ((await placeOf('Deep'))?.x ?? 0) - corner.x)
      .toBeGreaterThan(140);
    expect(await placeOf('Row')).toEqual({ x: corner.x + 80, y: corner.y + 100 });
    expect(await placeOf('Card')).toEqual({ x: corner.x + 50, y: corner.y + 60 });
  } finally {
    await remove(page, made);
  }
});
