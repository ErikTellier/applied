// Lock as a person uses it (docs/specs/lock.md, Tests and benchmark), with the real mouse and
// keyboard, at zoom 100 %: Ctrl+Shift+L locks a box, saved; a drag from it neither moves it (its
// place read again after a reload) nor selects it, it draws a marquee that takes the box beside it
// alone; Delete leaves it; a click shows it locked in the inspector, whose Unlock frees it; the
// inspector's padlock locks it again and Ctrl+Z undoes that. The test works left of the board,
// where it is empty, and deletes what it made.
import { expect, test, type Page } from '../support/test.js';
import { pressBoardCorner, query, savedChanges, viewAt } from '../support/board-view.js';
import { brick, create, emptyCorner, onScreen, remove } from '../support/test-bricks.js';

interface Row {
  text: string;
  x: number;
  y: number;
  locked: number;
}

// The boxes saved holding these texts
async function saved(texts: readonly string[]): Promise<Row[]> {
  return query<Row>(
    `SELECT text, x, y, locked FROM brick WHERE text IN (SELECT value FROM json_each(?1))
      ORDER BY text`,
    [texts],
  );
}

// The keys the page has selected
function selected(page: Page): Promise<string[]> {
  return page.evaluate(() => [
    ...((window as unknown as { __selection?: { selected: Set<string> } }).__selection?.selected ??
      []),
  ]);
}

const TEXTS = ['Locked', 'Free'];

test('locks a box: not moved, not taken by a marquee, not deleted, then unlocked', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const ids = await create(page, [
    brick(corner.x, corner.y, 200, 100, 'Locked'),
    brick(corner.x + 300, corner.y, 100, 100, 'Free'),
  ]);
  const locked = ids.get('Locked') ?? 0;
  const free = ids.get('Free') ?? 0;

  try {
    let screen = await viewAt(page, corner.x + 200, corner.y + 50);
    const centre = onScreen(screen, corner.x + 100, corner.y + 50);

    // Selected and locked by its keys
    await page.mouse.click(centre.x, centre.y);
    await page.keyboard.press('Control+Shift+L');
    await savedChanges(page);
    expect((await saved(['Locked']))[0]?.locked).toBe(1);

    // A drag from it, down and right past the other box: a marquee holding Free wholly, and Locked
    // left where it was
    const start = onScreen(screen, corner.x + 190, corner.y - 20);
    await pressBoardCorner(page);
    await page.mouse.move(centre.x, centre.y);
    await page.mouse.down();
    await page.mouse.move(centre.x + 200, centre.y + 150, { steps: 8 });
    await page.mouse.up();
    await savedChanges(page);
    expect((await saved(['Locked']))[0]).toMatchObject({ x: corner.x, y: corner.y });

    // A marquee over both takes Free alone
    const end = onScreen(screen, corner.x + 450, corner.y + 150);
    await page.mouse.move(start.x - 250, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 8 });
    await page.mouse.up();
    expect(await selected(page)).toEqual([`#${String(free)}`]);

    // Read again after a reload: still locked, still in place
    await page.reload();
    screen = await viewAt(page, corner.x + 200, corner.y + 50);
    expect(await saved(TEXTS)).toEqual([
      { text: 'Free', x: corner.x + 300, y: corner.y, locked: 0 },
      { text: 'Locked', x: corner.x, y: corner.y, locked: 1 },
    ]);

    // A click selects it alone, locked; Delete leaves it
    await page.mouse.click(centre.x, centre.y);
    expect(await selected(page)).toEqual([`#${String(locked)}`]);
    const inspector = page.getByRole('complementary', { name: 'Inspector' });
    await expect(inspector.getByText('Locked', { exact: true }).first()).toBeVisible();
    await page.keyboard.press('Delete');
    await page.waitForTimeout(300);
    expect(await saved(['Locked'])).toHaveLength(1);

    // Unlock in the inspector: free again
    await inspector.getByRole('button', { name: 'Unlock', exact: true }).click();
    await savedChanges(page);
    expect((await saved(['Locked']))[0]?.locked).toBe(0);

    // The inspector's padlock locks it; Ctrl+Z undoes that
    // Arrange's padlock, in the ribbon's pinned slot (selection-tab.md)
    await page
      .getByRole('group', { name: 'Arrange' })
      .getByRole('button', { name: 'Lock (Ctrl+Shift+L)' })
      .click();
    await savedChanges(page);
    expect((await saved(['Locked']))[0]?.locked).toBe(1);
    await page.keyboard.press('Control+z');
    await savedChanges(page);
    expect((await saved(['Locked']))[0]?.locked).toBe(0);
  } finally {
    await remove(page, [...ids.values()]);
  }
});
