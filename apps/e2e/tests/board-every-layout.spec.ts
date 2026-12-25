// Every layout as a person sets it (docs/specs/layouts-without-limits.md, step 4), with the real mouse
// and keyboard at zoom 100 %: use case 7, chips in a row that wraps at 320, its lines' gap and its
// paddings by side typed, its children spread along it, one aligned apart and held by a bound; then
// the same frame as a grid, a column of its own width and a child over two. Each is one step of
// Ctrl+Z, read in the database, and the same once the page is loaded again. The test works left of
// the board, where it is empty, and deletes what it made.
import { expect, test, type Page } from '../support/test.js';
import { query, savedChanges, viewAt } from '../support/board-view.js';
import { ask, inspector, shown, typeInto } from '../support/inspector.js';
import { brick, create, emptyCorner, onScreen, remove } from '../support/test-bricks.js';

interface Laid {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  layout_more: string;
}

const CHIPS = 6;

test('wraps a row, spaces it by side, aligns one apart and turns it into a grid', async ({
  page,
}) => {
  // Many steps, each read once saved, and a second load
  test.setTimeout(90_000);
  const corner = await emptyCorner();
  const names = Array.from({ length: CHIPS }, (_, i) => `Chip ${String(i)}`);
  // A row, gap 8 and padding 16, its children at the start
  const ids = await create(page, [
    {
      ...brick(corner.x, corner.y, 32 + CHIPS * 98 - 8, 62, 'Chips', 5),
      fill: 0,
      border: 0,
      layout: 2 | (1 << 2) | (2 << 5) | (1 << 11),
    },
    ...names.map((name, i) => brick(corner.x + 16 + i * 98, corner.y + 16, 90, 30, name)),
  ]);
  const made = ['Chips', ...names].map((name) => ids.get(name) ?? 0);

  // The frame then its chips, as saved, from the frame's corner
  const laid = async (): Promise<Laid[]> => {
    await savedChanges(page);
    const rows = await query<Laid>(
      `SELECT id, x, y, width, height, layout_more FROM brick
        WHERE id IN (SELECT value FROM json_each(?1))`,
      [made],
    );
    return made.flatMap((id) =>
      rows
        .filter((row) => row.id === id)
        .map((row) => ({ ...row, x: row.x - corner.x, y: row.y - corner.y })),
    );
  };
  const places = async (): Promise<[number, number][]> =>
    (await laid()).slice(1).map(({ x, y }) => [x, y]);

  try {
    const screen = await viewAt(page, corner.x + 200, corner.y + 120);
    const card = inspector(page);
    const press = async (x: number, y: number): Promise<void> => {
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      const at = onScreen(screen, corner.x + x, corner.y + y);
      await page.mouse.click(at.x, at.y);
    };
    const button = (p: Page, name: string) =>
      inspector(p).getByRole('button', { name, exact: true });

    // Wrapped at 320: three a line
    await press(3, 3);
    await ask(page, 'Wrap');
    await button(page, 'Wrap').click();
    await typeInto(page, 'Width', '320');
    const wrapped = await laid();
    expect(wrapped[0]).toMatchObject({ width: 320, height: 100, layout_more: 'wrap:1' });
    const inLines = [16, 54].flatMap((y) => [16, 114, 212].map((x) => [x, y]));
    expect(await places()).toEqual(inLines);

    // The gap between the lines, then more room on the left: two a line
    await typeInto(page, 'Line gap', '20');
    expect((await places())[3]).toEqual([16, 66]);
    await (await shown(page, button(page, 'Padding by side'), 'Padding by side')).click();
    await typeInto(page, 'Padding left', '100');
    await expect(card.getByRole('textbox', { name: 'Padding (mixed)', exact: true })).toBeVisible();
    expect(await places()).toEqual([16, 66, 116].flatMap((y) => [100, 198].map((x) => [x, y])));

    // One step each, back and forth
    const spaced = await laid();
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    expect(await laid()).toEqual(wrapped);
    await page.keyboard.press('Control+y');
    await page.keyboard.press('Control+y');
    expect(await laid()).toEqual(spaced);

    // Spread along the lines: 204 of room, 90 + 90 in it
    await press(3, 3);
    await (await shown(page, button(page, 'Space between'), 'Distribute the children')).click();
    expect((await places()).slice(0, 2)).toEqual([
      [100, 16],
      [214, 16],
    ]);

    // Loaded again, the settings are read back from the board
    await page.reload();
    await viewAt(page, corner.x + 200, corner.y + 120);
    await press(3, 3);
    await expect(button(page, 'Wrap')).toHaveAttribute('aria-pressed', 'true');
    await expect(button(page, 'Space between')).toHaveAttribute('aria-pressed', 'true');
    await expect(card.getByRole('textbox', { name: 'Padding left', exact: true })).toHaveValue(
      '100',
    );

    // A grid: the first column of its own width, the paddings together again
    await button(page, 'Grid').click();
    await typeInto(page, 'Padding', '16');
    await (await shown(page, button(page, 'Columns, one by one'), 'Widths of the columns')).click();
    await button(page, 'Column 1 width menu').click();
    await card.getByRole('menuitemradio', { name: 'Fixed', exact: true }).click();
    await typeInto(page, 'Column 1 width', '120');
    await page.keyboard.press('Escape');
    expect((await places()).slice(0, 3)).toEqual([
      [16, 16],
      [144, 16],
      [16, 66],
    ]);

    // The first over both columns, at their end, no wider than 70
    await press(30, 30);
    await typeInto(page, 'Columns taken', '2');
    await ask(page, 'Alignment in its frame');
    await button(page, 'End').first().click();
    await button(page, 'Width sizing').click();
    await card.getByRole('menuitemradio', { name: /^Largest width/ }).click();
    await typeInto(page, 'Largest width', '70');
    const [grid, first, second] = await laid();
    expect(grid?.layout_more).toContain('tracks:120');
    expect(first).toMatchObject({ x: 234, y: 16, width: 70 });
    expect(second).toMatchObject({ x: 16, y: 66 });
  } finally {
    await remove(page, made);
  }
});
