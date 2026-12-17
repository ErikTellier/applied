// The layers as a person meets them (docs/specs/layers-and-modes.md, items 20 to 30), with the real mouse
// and keyboard: a brick pressed on the board shows its row, what holds it unfolded; a row pressed
// selects on the board; an object hidden by its eye is drawn no more, after a reload either, and the
// inspector shows it again; a name kept, a frame's being its title; a row dragged between two others
// changes the order, in a layout the slot, on a frame its parent, each undone in one step. Works
// left of the board, where it is empty, and deletes what it made.
import { SHAPE_FRAME } from '@applied/contracts/brick';
import { DEFAULT_LAYOUT, packLayout } from '@applied/contracts/layout';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { query, savedChanges, viewAt } from '../support/board-view.js';
import { inspector } from '../support/inspector.js';
import {
  brick,
  create,
  empty,
  emptyCorner,
  filled,
  onScreen,
  remove,
} from '../support/test-bricks.js';

const layers = (page: Page): Locator => page.getByRole('tree', { name: 'Layers of the page' });
const rowOf = (page: Page, name: string): Locator =>
  layers(page).getByRole('treeitem', { name, exact: true });

// The stats overlay lies over the layers: out of the mouse's way, its figures still read
async function clearLayers(page: Page): Promise<void> {
  await page.addStyleTag({ content: '.stats { pointer-events: none; opacity: 0; }' });
  await expect(layers(page)).toBeVisible();
}

// Some bricks' parent, order, place and name as saved, by their text
async function saved(
  ids: Map<string, number>,
): Promise<Record<string, { parent: number | null; ord: number; y: number; name: string }>> {
  const rows = await query<{
    text: string;
    parent: number | null;
    ord: number;
    y: number;
    name: string;
  }>('SELECT text, parent, ord, y, name FROM brick WHERE id IN (SELECT value FROM json_each(?1))', [
    [...ids.values()],
  ]);
  return Object.fromEntries(rows.map((row) => [row.text, row]));
}

test('hides a brick by its eye, after a reload too, and shows it from the inspector', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, 200, 120, 'Hide me');
  const ids = await create(page, [made]);

  try {
    let screen = await viewAt(page, corner.x + 100, corner.y + 60);
    await clearLayers(page);
    expect(await filled(page, screen, made)).toBe(true);

    // The last created is the first row: hidden, its row kept
    const row = rowOf(page, 'Hide me');
    await row.hover();
    await row.getByRole('button', { name: 'Hide Hide me' }).click();
    await savedChanges(page);
    await expect.poll(() => empty(page, screen, made)).toBe(true);
    await expect(row.getByRole('button', { name: 'Show Hide me' })).toBeVisible();

    screen = await viewAt(page, corner.x + 100, corner.y + 60, { texts: false });
    await clearLayers(page);
    await expect.poll(() => empty(page, screen, made)).toBe(true);

    // Nothing under the pointer there: the inspector stays the page's, and shows it again
    const centre = onScreen(screen, corner.x + 100, corner.y + 60);
    await page.mouse.click(centre.x, centre.y);
    await expect(inspector(page).getByText('1 hidden object')).toBeVisible();
    await inspector(page).getByRole('button', { name: 'Show', exact: true }).click();
    await savedChanges(page);
    await page.mouse.move(0, 0);
    await expect.poll(() => filled(page, screen, made)).toBe(true);
    await expect(inspector(page).getByText('1 hidden object')).toHaveCount(0);

    // Ctrl+Shift+H from its row, and Ctrl+Z
    await row.click();
    await page.keyboard.press('Control+Shift+H');
    await expect.poll(() => empty(page, screen, made)).toBe(true);
    await page.keyboard.press('Control+z');
    await expect(rowOf(page, 'Hide me').getByRole('button', { name: /^Hide/u })).toHaveCount(1);
    await savedChanges(page);
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('follows the selection both ways, and names a row', async ({ page }) => {
  const corner = await emptyCorner();
  const ids = await create(page, [
    brick(corner.x, corner.y, 400, 300, 'Screen', SHAPE_FRAME),
    brick(corner.x + 20, corner.y + 40, 120, 60, 'Inner'),
    brick(corner.x + 500, corner.y + 40, 120, 60, 'Outer'),
  ]);

  try {
    const screen = await viewAt(page, corner.x + 300, corner.y + 150);
    await clearLayers(page);
    await expect(rowOf(page, 'Outer')).toBeVisible();
    await expect(rowOf(page, 'Inner')).toHaveCount(0);

    // Pressed on the board: its frame unfolded, its row selected
    const inner = onScreen(screen, corner.x + 30, corner.y + 50);
    await page.mouse.click(inner.x, inner.y);
    await expect(rowOf(page, 'Inner')).toHaveAttribute('aria-selected', 'true');
    await expect(rowOf(page, 'Screen')).toHaveAttribute('aria-expanded', 'true');

    // Pressed in the layers, then one more with Ctrl
    await rowOf(page, 'Outer').click();
    await expect(inspector(page).getByRole('heading', { name: 'Outer' })).toBeVisible();
    await rowOf(page, 'Inner').click({ modifiers: ['Control'] });
    await expect(inspector(page).getByRole('heading', { name: '2 objects' })).toBeVisible();

    // Named by a double press, the text unchanged; a frame's name is its title
    await rowOf(page, 'Inner').getByText('Inner').dblclick();
    await page.keyboard.type('Button');
    await page.keyboard.press('Enter');
    await expect(rowOf(page, 'Button')).toBeVisible();
    await rowOf(page, 'Screen').click();
    await page.keyboard.press('F2');
    await page.keyboard.type('Home');
    await page.keyboard.press('Enter');
    await expect(rowOf(page, 'Home')).toBeVisible();
    await savedChanges(page);
    const now = await saved(ids);
    expect(now['Inner']?.name).toBe('Button');
    expect(now['Home']?.name).toBe('');

    // The keyboard: Left folds it, Right unfolds it, Up and Enter select the one before
    await page.keyboard.press('ArrowLeft');
    await expect(rowOf(page, 'Button')).toHaveCount(0);
    await page.keyboard.press('ArrowRight');
    await expect(rowOf(page, 'Button')).toBeVisible();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await expect(rowOf(page, 'Outer')).toHaveAttribute('aria-selected', 'true');
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('drags rows: the order, a slot of a layout, into a frame, each undone', async ({ page }) => {
  const corner = await emptyCorner();
  const ids = await create(page, [
    {
      ...brick(corner.x, corner.y, 240, 400, 'List', SHAPE_FRAME),
      layout: packLayout(DEFAULT_LAYOUT),
    },
    brick(corner.x + 20, corner.y + 20, 200, 60, 'Row one'),
    brick(corner.x + 20, corner.y + 100, 200, 60, 'Row two'),
    brick(corner.x + 20, corner.y + 180, 200, 60, 'Row three'),
    brick(corner.x + 500, corner.y, 120, 60, 'Under'),
    brick(corner.x + 560, corner.y + 30, 120, 60, 'Over'),
  ]);
  const list = ids.get('List') ?? 0;

  // Dropped at a part of a row's height: near its top edge, its middle, its bottom
  const drag = async (from: string, to: string, part: number): Promise<void> => {
    await rowOf(page, from).dragTo(rowOf(page, to), { targetPosition: { x: 80, y: 28 * part } });
    await savedChanges(page);
  };
  const undo = async (): Promise<void> => {
    await page.locator('canvas').focus();
    await page.keyboard.press('Control+z');
    await savedChanges(page);
  };

  try {
    await viewAt(page, corner.x + 300, corner.y + 200);
    await clearLayers(page);
    const before = await saved(ids);

    // Over the one that was over it
    await drag('Under', 'Over', 0.1);
    await expect
      .poll(async () => {
        const now = await saved(ids);
        return (now['Under']?.ord ?? 0) > (now['Over']?.ord ?? 0);
      })
      .toBe(true);
    await undo();
    await expect.poll(async () => (await saved(ids))['Under']?.ord).toBe(before['Under']?.ord);

    // The third row before the first: that slot
    await rowOf(page, 'List').getByRole('button', { name: 'Unfold List' }).click();
    await expect(rowOf(page, 'Row three')).toBeVisible();
    await drag('Row three', 'Row one', 0.1);
    await expect
      .poll(async () => {
        const now = await saved(ids);
        return Object.entries(now)
          .filter(([name]) => name.startsWith('Row'))
          .sort(([, a], [, b]) => a.y - b.y)
          .map(([name]) => name);
      })
      .toEqual(['Row three', 'Row one', 'Row two']);
    await undo();
    await expect.poll(async () => (await saved(ids))['Row three']?.y).toBe(before['Row three']?.y);

    // On the frame: its last child
    await drag('Over', 'List', 0.5);
    await expect.poll(async () => (await saved(ids))['Over']?.parent).toBe(list);
    const after = await saved(ids);
    expect(after['Over']?.y).toBeGreaterThan(after['Row three']?.y ?? 0);
    await undo();
    await expect.poll(async () => (await saved(ids))['Over']).toEqual(before['Over']);
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('locks a frame with what it holds, then drags it whole from inside it', async ({ page }) => {
  const corner = await emptyCorner();
  const ids = await create(page, [
    brick(corner.x, corner.y, 500, 300, 'Stack', SHAPE_FRAME),
    brick(corner.x + 40, corner.y + 60, 160, 80, 'Top card'),
    brick(corner.x + 280, corner.y + 160, 160, 80, 'Low card'),
  ]);
  const padlock = (name: string, word: string): Locator =>
    rowOf(page, name).getByRole('button', { name: `${word} ${name}` });

  try {
    const screen = await viewAt(page, corner.x + 250, corner.y + 250);
    await clearLayers(page);
    const before = await saved(ids);
    const drag = async (): Promise<void> => {
      const from = onScreen(screen, corner.x + 120, corner.y + 100);
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x, from.y + 150, { steps: 8 });
      await page.mouse.up();
      await savedChanges(page);
    };

    // Locked by its row: its cards show it, and a drag from one moves nothing
    await rowOf(page, 'Stack').getByRole('button', { name: 'Unfold Stack' }).click();
    await rowOf(page, 'Stack').hover();
    await padlock('Stack', 'Lock').click();
    await savedChanges(page);
    await page.mouse.move(0, 0);
    await expect(padlock('Top card', 'Lock')).toBeVisible();
    await drag();
    expect(await saved(ids)).toEqual(before);

    // Unlocked and selected by its row: a drag from a card takes the whole
    await padlock('Stack', 'Unlock').click();
    await savedChanges(page);
    await rowOf(page, 'Stack').click();
    await drag();
    const after = await saved(ids);
    for (const name of ids.keys()) {
      expect(after[name]?.y).toBe((before[name]?.y ?? 0) + 150);
    }
  } finally {
    await remove(page, [...ids.values()]);
  }
});
