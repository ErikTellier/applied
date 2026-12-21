// Frames and their children sized per axis as a person does it (docs/specs/frame-sizing.md, use
// case 2 and criterion 3), with the real mouse and keyboard at zoom 100 %: a row of two buttons, its
// gap and padding typed freely, its width typed (Fixed), "Cancel" hugging its text and "Pay"
// filling what is left; a typed width makes it Fixed again. Each is one step of Ctrl+Z, read in the
// database, and shows the same once the page is loaded again. The test works left of the board,
// where it is empty, and deletes what it made.
import { expect, test, type Page } from '../support/test.js';
import { query, savedChanges, viewAt } from '../support/board-view.js';
import { inspector, typeInto } from '../support/inspector.js';
import { brick, create, emptyCorner, onScreen, remove } from '../support/test-bricks.js';

interface Sized {
  x: number;
  y: number;
  width: number;
  height: number;
  layout: number;
  sizing: number;
}

// The bricks saved, by the ids given, in their order
async function saved(page: Page, ids: readonly number[]): Promise<Sized[]> {
  await savedChanges(page);
  const rows = await query<Sized & { id: number }>(
    `SELECT id, x, y, width, height, layout, sizing FROM brick
      WHERE id IN (SELECT value FROM json_each(?1))`,
    [ids],
  );
  return ids.flatMap((id) => rows.filter((row) => row.id === id));
}

// A side's menu opened by its chevron, one sizing chosen
async function choose(page: Page, side: 'Width' | 'Height', name: string): Promise<void> {
  const card = inspector(page);
  await card.getByRole('button', { name: `${side} sizing`, exact: true }).click();
  await card.getByRole('menuitemradio', { name: `${side} ${name}`, exact: true }).click();
}

test('builds a button row: free gap and padding, Fixed, Hug and Fill, each undone in one step', async ({
  page,
}) => {
  // Many steps, each read once saved, and a second load
  test.setTimeout(90_000);
  const corner = await emptyCorner();
  // A row, gap 8 and padding 8, its children at the middle: the two buttons as it places them
  const ids = await create(page, [
    {
      ...brick(corner.x, corner.y, 184, 56, 'Sized row', 5),
      fill: 0,
      border: 0,
      layout: 2 | (1 << 2) | (1 << 5) | (2 << 11),
    },
    brick(corner.x + 8, corner.y + 8, 80, 40, 'Cancel'),
    brick(corner.x + 96, corner.y + 8, 80, 40, 'Pay'),
  ]);
  const made = [ids.get('Sized row') ?? 0, ids.get('Cancel') ?? 0, ids.get('Pay') ?? 0];
  const boxes = () => saved(page, made);

  try {
    const screen = await viewAt(page, corner.x + 150, corner.y + 60);
    // The frame selected by its title, then its bricks by their middles
    const press = async (x: number, y: number): Promise<void> => {
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      const at = onScreen(screen, corner.x + x, corner.y + y);
      await page.mouse.click(at.x, at.y);
    };
    const start = await boxes();

    await press(2, 2);
    const card = inspector(page);
    await expect(card.getByRole('textbox', { name: 'Gap', exact: true })).toHaveValue('8');
    await typeInto(page, 'Gap', '13');
    await typeInto(page, 'Padding', '11');
    const spaced = await boxes();
    expect(spaced.map(({ x, width }) => [x - corner.x, width])).toEqual([
      [0, 80 + 13 + 80 + 22],
      [11, 80],
      [104, 80],
    ]);
    expect(spaced[0]?.layout).toBeGreaterThan(2 ** 31);

    // Two steps back, two steps forth
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    expect(await boxes()).toEqual(start);
    await page.keyboard.press('Control+y');
    await page.keyboard.press('Control+y');
    expect(await boxes()).toEqual(spaced);

    // The row 320 wide, its width Fixed from then on; selected again, as a redo selects all it changed
    await press(2, 2);
    await typeInto(page, 'Width', '320');
    const wide = await boxes();
    expect(wide.map(({ width }) => width)).toEqual([320, 80, 80]);

    // Cancel hugs its text, Pay follows it
    await press(50, 30);
    await choose(page, 'Width', 'Hug contents');
    const hugged = await boxes();
    const cancel = hugged[1]?.width ?? 0;
    expect(cancel).toBeGreaterThan(40);
    expect(cancel).toBeLessThan(80);
    expect((hugged[2]?.x ?? 0) - corner.x).toBeCloseTo(11 + cancel + 13, 1);

    // Pay fills what is left, then Ctrl+Z takes it back in one step
    await press(11 + cancel + 13 + 40, 30);
    await choose(page, 'Width', 'Fill container');
    const filled = await boxes();
    expect(filled[2]?.width).toBeCloseTo(320 - 22 - 13 - cancel, 1);
    expect(filled[0]?.width).toBe(320);
    await expect(
      card.getByRole('region', { name: 'Layout', exact: true }).getByText('Fill', { exact: true }),
    ).toBeVisible();
    await page.keyboard.press('Control+z');
    expect(await boxes()).toEqual(hugged);
    await page.keyboard.press('Control+y');
    expect(await boxes()).toEqual(filled);

    // Loaded again: the same, the sizing read from the chunk or the live bricks
    await page.reload();
    const again = await viewAt(page, corner.x + 150, corner.y + 60);
    const pay = onScreen(again, corner.x + 250, corner.y + 30);
    await page.mouse.click(pay.x, pay.y);
    await expect(card.getByRole('button', { name: 'Width sizing', exact: true })).toBeVisible();
    await card.getByRole('button', { name: 'Width sizing', exact: true }).click();
    await expect(
      card.getByRole('menuitemradio', { name: 'Width Fill container', exact: true }),
    ).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');

    // A width typed wins over Fill (item 4)
    await typeInto(page, 'Width', '100');
    expect((await boxes()).map(({ width }) => width)).toEqual([320, cancel, 100]);
  } finally {
    await remove(page, made);
  }
});
