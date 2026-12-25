// Picking, counting and measuring (docs/specs/variables-and-prefabs.md, step 1, items 7 and 8), as a
// person uses them, with the real mouse and keyboard, on bricks of the test's own left of the board:
// - a look copied by Ctrl+Alt+C from one brick and put by Ctrl+Alt+V on two, saved, one undo taking
//   it back from both; the menu's Copy look and Paste look with their keys;
// - the inspector's fields counting: "*2", "+50", "50%" and "24*3+8" typed with two bricks of
//   different sizes selected, each from its own value, one undo a step;
// - the pipette of the colour picker: the colour under the pointer is shown before it is taken, Escape
//   gives up the pipette alone, and a click on a brick of the board gives its colour to the brick
//   selected, a click on a letter the letter's;
// - the rulers shown by Ctrl+Alt+R, a guide pulled out of the top ruler, kept with the page and read
//   again after a reload, a brick moved snapping to it, the guide taken away on its ruler.
// Each test deletes the bricks it made, and the board's page is left without guides.
import { BORDER_THIN } from '@applied/contracts/brick';
import { expect, test, type Page } from '../support/test.js';
import { E2E } from '../servers.js';
import { query, savedChanges, viewAt } from '../support/board-view.js';
import {
  brick,
  create,
  emptyCorner,
  onScreen,
  remove,
  type Screen,
} from '../support/test-bricks.js';
import { ask, inspector, typeInto } from '../support/inspector.js';

test.setTimeout(60_000);

// The fills used, their indexes in BRICK_FILLS
const VIOLET = 7;

// The board's page, its guides taken away
async function noGuides(): Promise<void> {
  const board = (await (await fetch(`${E2E.apiUrl}/v1/board`)).json()) as {
    notebook: { pages: { id: number; region: number }[] };
  };

  for (const entry of board.notebook.pages.filter((one) => one.region === 0)) {
    await fetch(`${E2E.apiUrl}/v1/pages/${String(entry.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ guides: [] }),
    });
  }
}

test.beforeEach(noGuides);
test.afterEach(noGuides);

// A brick clicked at its centre, with Shift to add it
async function pick(
  page: Page,
  screen: Screen,
  made: { x: number; y: number; width: number; height: number },
  shift = false,
): Promise<void> {
  const centre = onScreen(screen, made.x + made.width / 2, made.y + made.height / 2);
  if (shift) {
    await page.keyboard.down('Shift');
  }

  await page.mouse.click(centre.x, centre.y);

  if (shift) {
    await page.keyboard.up('Shift');
  }
}

// The saved fields of bricks, by id
const saved = (ids: number[]) =>
  query<{ id: number; x: number; width: number; fill: number; border: number; dashed: boolean }>(
    `SELECT id, x, width, fill, border, dashed FROM brick
      WHERE id IN (SELECT value FROM json_each(?1)) ORDER BY id`,
    [ids],
  );

test('copies a look from one brick and pastes it on two, one step', async ({ page }) => {
  const corner = await emptyCorner();
  const source = {
    ...brick(corner.x, corner.y, 160, 80, 'Source'),
    fill: VIOLET,
    border: BORDER_THIN,
    dashed: true,
  };
  const first = brick(corner.x + 240, corner.y, 160, 80, 'First');
  const second = brick(corner.x + 480, corner.y, 160, 80, 'Second');
  const ids = await create(page, [source, first, second]);
  const targets = [ids.get('First') ?? 0, ids.get('Second') ?? 0];

  try {
    const screen = await viewAt(page, corner.x + 320, corner.y + 40);
    await pick(page, screen, source);
    await page.keyboard.press('Control+Alt+KeyC');
    await pick(page, screen, first);
    await pick(page, screen, second, true);
    await page.keyboard.press('Control+Alt+KeyV');
    await savedChanges(page);

    for (const row of await saved(targets)) {
      expect(row).toMatchObject({ fill: VIOLET, border: BORDER_THIN, dashed: true });
    }

    // One step of the history for both
    await page.keyboard.press('Control+KeyZ');
    await savedChanges(page);

    for (const row of await saved(targets)) {
      expect(row).toMatchObject({ fill: first.fill, border: first.border, dashed: false });
    }

    // In the menu, with their keys
    const centre = onScreen(screen, first.x + 80, first.y + 40);
    await page.mouse.click(centre.x, centre.y, { button: 'right' });
    const menu = page.getByRole('menu', { name: 'Selection' });
    await expect(menu.getByRole('menuitem', { name: 'Copy look' })).toHaveAttribute(
      'aria-keyshortcuts',
      'Ctrl+Alt+C',
    );
    const paste = menu.getByRole('menuitem', { name: 'Paste look' });
    await expect(paste).toHaveAttribute('aria-keyshortcuts', 'Ctrl+Alt+V');
    await paste.click();
    await savedChanges(page);
    expect((await saved([targets[0] ?? 0]))[0]).toMatchObject({ fill: VIOLET, dashed: true });
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('counts in a field from each brick’s own value', async ({ page }) => {
  const corner = await emptyCorner();
  const small = brick(corner.x, corner.y, 100, 80, 'Small');
  const large = brick(corner.x + 240, corner.y, 160, 80, 'Large');
  const ids = await create(page, [small, large]);
  const both = [ids.get('Small') ?? 0, ids.get('Large') ?? 0];
  const widths = async () => (await saved(both)).map((row) => row.width);
  const xs = async () => (await saved(both)).map((row) => row.x);

  try {
    const screen = await viewAt(page, corner.x + 200, corner.y + 40);
    await pick(page, screen, small);
    await pick(page, screen, large, true);
    await expect(inspector(page).getByRole('textbox', { name: 'Width (mixed)' })).toBeVisible();

    await typeInto(page, 'Width', '*2');
    await savedChanges(page);
    expect(await widths()).toEqual([200, 320]);

    await typeInto(page, 'Width', '50%');
    await savedChanges(page);
    expect(await widths()).toEqual([100, 160]);

    await typeInto(page, 'X', '+50');
    await savedChanges(page);
    expect(await xs()).toEqual([corner.x + 50, corner.x + 290]);

    // One step for both
    await page.keyboard.press('Control+KeyZ');
    await savedChanges(page);
    expect(await xs()).toEqual([corner.x, corner.x + 240]);

    // An expression is a value of its own, the same for each
    await typeInto(page, 'Width', '24*3+8');
    await savedChanges(page);
    expect(await widths()).toEqual([80, 80]);
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('takes a colour seen on the board with the pipette', async ({ page }) => {
  const corner = await emptyCorner();
  const painted = { ...brick(corner.x, corner.y, 200, 120, 'Painted'), fill: VIOLET };
  const plain = brick(corner.x + 280, corner.y, 160, 80, 'Plain');
  const ids = await create(page, [painted, plain]);

  try {
    const screen = await viewAt(page, corner.x + 400, corner.y + 60);
    await pick(page, screen, plain);
    const card = inspector(page);
    await ask(page, 'Fill colour code');
    await card.getByRole('button', { name: /^Fill: [0-9A-F]{6}, choose a colour$/u }).click();
    await card.getByRole('button', { name: 'Any fill' }).click();
    await card.getByRole('button', { name: 'Pick a colour in the window' }).click();
    const layer = page.getByTestId('pipette-layer');
    await expect(layer).toBeVisible();
    // Inside the painted brick, clear of its text and border
    const inside = onScreen(screen, painted.x + 20, painted.y + painted.height - 20);
    await page.mouse.move(inside.x, inside.y);
    const chip = page.getByTestId('pipette-preview').locator('.pipette-chip');
    await expect(chip).toHaveCSS('background-color', 'rgb(236, 227, 255)');

    // Escape gives up the pipette, the picker stays
    await page.keyboard.press('Escape');
    await expect(layer).toHaveCount(0);
    const again = card.getByRole('button', { name: 'Pick a colour in the window' });
    await expect(again).toBeVisible();
    await again.click();

    // A letter, which the browser draws over the canvas: darker than the fill somewhere along it
    const middle = onScreen(screen, painted.x + painted.width / 2, painted.y + painted.height / 2);
    const lightness: number[] = [];

    for (let dx = -24; dx <= 24; dx += 2) {
      await page.mouse.move(middle.x + dx, middle.y);
      await page.evaluate(
        () =>
          new Promise((done) => {
            requestAnimationFrame(() => requestAnimationFrame(done));
          }),
      );
      const colour = await chip.evaluate((element) => getComputedStyle(element).backgroundColor);
      lightness.push(Number(/\d+/u.exec(colour)?.[0]));
    }

    expect(Math.min(...lightness)).toBeLessThan(120);
    expect(Math.max(...lightness)).toBe(236);
    await page.mouse.click(inside.x, inside.y);
    await expect(page.getByTestId('pipette-layer')).toHaveCount(0);
    await savedChanges(page);

    const [row] = await saved([ids.get('Plain') ?? 0]);
    expect(row?.fill).toBe(VIOLET);
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('pulls a guide out of a ruler, keeps it with the page and snaps a move to it', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const moved = brick(corner.x, corner.y, 160, 80, 'Moved');
  const ids = await create(page, [moved]);
  const guided = corner.y + 200;
  const guides = () => query<{ axis: number; at: number }>('SELECT axis, at FROM page_guide', []);

  try {
    let screen = await viewAt(page, corner.x + 80, corner.y + 120);
    // Off at first, shown by Ctrl+Alt+R
    await expect(page.getByTestId('rulers')).toHaveCount(0);
    await pick(page, screen, moved);
    await page.keyboard.press('Control+Alt+KeyR');
    const top = page.getByTestId('ruler-top');
    await expect(top).toBeVisible();

    // A guide across, pulled down out of the top ruler
    const box = await top.boundingBox();
    const line = onScreen(screen, corner.x + 80, guided);
    await page.mouse.move(line.x, (box?.y ?? 0) + 10);
    await page.mouse.down();
    await page.mouse.move(line.x, line.y - 40, { steps: 4 });
    await page.mouse.move(line.x, line.y, { steps: 4 });
    await page.mouse.up();
    await expect.poll(guides).toEqual([{ axis: 1, at: guided }]);

    // Read again after a reload, once the rulers are shown
    await page.reload();
    screen = await viewAt(page, corner.x + 80, corner.y + 120);
    await expect(page.getByTestId('rulers')).toHaveCount(0);
    await pick(page, screen, moved);
    await page.keyboard.press('Control+Alt+KeyR');
    const guide = page.getByTestId('guide');
    await expect(guide).toHaveCount(1);
    await expect(guide).toHaveAttribute('data-at', String(guided));

    // A drag that leaves the brick's top 4 units short of the guide lands on it
    const from = onScreen(screen, moved.x + 80, moved.y + 40);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x, from.y + 100, { steps: 5 });
    await page.mouse.move(from.x, from.y + 196, { steps: 5 });
    await page.mouse.up();
    await savedChanges(page);
    const [row] = await query<{ y: number }>('SELECT y FROM brick WHERE id = ?1', [
      ids.get('Moved') ?? 0,
    ]);
    expect(row?.y).toBe(guided);

    // Dragged back onto its ruler, it is gone
    const at = await guide.boundingBox();
    const middle = { x: (at?.x ?? 0) + 300, y: (at?.y ?? 0) + (at?.height ?? 0) / 2 };
    await page.mouse.move(middle.x, middle.y);
    await page.mouse.down();
    await page.mouse.move(middle.x, (box?.y ?? 0) + 30, { steps: 4 });
    await page.mouse.move(middle.x, (box?.y ?? 0) + 8, { steps: 4 });
    await page.mouse.up();
    await expect.poll(guides).toEqual([]);
    await expect(guide).toHaveCount(0);
  } finally {
    await remove(page, [...ids.values()]);
  }
});
