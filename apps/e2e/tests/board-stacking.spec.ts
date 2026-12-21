// The stacking order as a person meets it (docs/specs/stacking-order.md, Validation), with the
// real mouse and keyboard, on the board of E2E_SQUARES bricks at zoom 100 %: three overlapping
// boxes A, B and C, drawn in that order; A selected and brought forward by Ctrl+], past B then past
// C, each press seen in the pixels where they overlap; the Order menu greys what would change
// nothing and sends A to the back; the order is kept after a reload; A deleted and brought back
// by Ctrl+Z comes back at its place in the stack, not on top. The test works left of the board,
// where it is empty, and deletes what it made.
import { BRICK_FILLS } from '@applied/contracts/brick';
import { expect, test, type Page } from '../support/test.js';
import { distance, query, rgb, savedChanges, TOLERANCE, viewAt } from '../support/board-view.js';
import {
  brick,
  colourAt,
  create,
  emptyCorner,
  onScreen,
  remove,
  type Place,
  type Screen,
} from '../support/test-bricks.js';
import { inspector } from '../support/inspector.js';

// The three boxes' fills, as indices in BRICK_FILLS: yellow, green and blue
const FILLS = { A: 4, B: 3, C: 2 } as const;

// Which box's fill is drawn at a board point
async function topAt(page: Page, screen: Screen, at: Place): Promise<string | undefined> {
  const colour = await colourAt(page, onScreen(screen, at.x, at.y));

  return Object.entries(FILLS).find(
    ([, fill]) => distance(colour, rgb(BRICK_FILLS[fill])) <= TOLERANCE,
  )?.[0];
}

// The boxes' orders as saved, by name
async function savedOrders(ids: Map<string, number>): Promise<Record<string, number>> {
  const rows = await query<{ text: string; ord: number }>(
    'SELECT text, ord FROM brick WHERE id IN (SELECT value FROM json_each(?1))',
    [[...ids.values()]],
  );

  return Object.fromEntries(rows.map((row) => [row.text, row.ord]));
}

test('brings a box forward past the boxes it overlaps, sends it back, and keeps it so', async ({
  page,
}) => {
  const corner = await emptyCorner();
  // A from (0, 0), B 70 right and 50 down, C 140 right and 100 down: each 200 × 130
  const made = (name: keyof typeof FILLS, step: number) => ({
    ...brick(corner.x + step * 70, corner.y + step * 50, 200, 130, name),
    fill: FILLS[name],
  });
  const ids = await create(page, [made('A', 0), made('B', 1), made('C', 2)]);
  // Where A and B alone overlap, where the three do, and A alone
  const ab = { x: corner.x + 100, y: corner.y + 75 };
  const abc = { x: corner.x + 175, y: corner.y + 120 };
  const aAlone = { x: corner.x + 30, y: corner.y + 30 };

  try {
    let screen = await viewAt(page, corner.x + 170, corner.y + 115);
    expect([await topAt(page, screen, ab), await topAt(page, screen, abc)]).toEqual(['B', 'C']);

    // A selected, then forward: over B, still under C; forward again: over C
    const a = onScreen(screen, aAlone.x, aAlone.y);
    await page.mouse.click(a.x, a.y);
    await page.keyboard.press('Control+]');
    await expect.poll(() => topAt(page, screen, ab)).toBe('A');
    expect(await topAt(page, screen, abc)).toBe('C');
    await page.keyboard.press('Control+]');
    await expect.poll(() => topAt(page, screen, abc)).toBe('A');

    // On top: the menu greys what would change nothing; Send to back puts it under both
    await inspector(page).getByRole('button', { name: 'Order', exact: true }).click();
    const menu = page.getByRole('menu', { name: 'Order' });
    await expect(menu.getByRole('menuitem', { name: /Bring forward/u })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await expect(menu.getByRole('menuitem', { name: /Bring to front/u })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await menu.getByRole('menuitem', { name: /Send to back/u }).click();
    await expect.poll(() => topAt(page, screen, ab)).toBe('B');
    expect(await topAt(page, screen, abc)).toBe('C');
    await savedChanges(page);
    const orders = await savedOrders(ids);
    expect(orders['A']).toBeLessThan(orders['B'] ?? 0);

    // Kept after a reload, drawn from the chunk baked or the live bricks alike
    screen = await viewAt(page, corner.x + 170, corner.y + 115);
    expect([await topAt(page, screen, ab), await topAt(page, screen, abc)]).toEqual(['B', 'C']);

    // Deleted, then brought back by Ctrl+Z: under B again, at the order it had
    const again = onScreen(screen, aAlone.x, aAlone.y);
    await page.mouse.click(again.x, again.y);
    await page.keyboard.press('Delete');
    await expect.poll(() => topAt(page, screen, aAlone)).toBeUndefined();
    await page.keyboard.press('Control+z');
    await expect.poll(() => topAt(page, screen, aAlone)).toBe('A');
    expect(await topAt(page, screen, ab)).toBe('B');
    await savedChanges(page);
    const back = await query<{ ord: number }>(
      "SELECT ord FROM brick WHERE text = 'A' AND x = ?1 AND y = ?2",
      [corner.x, corner.y],
    );
    expect(back.map((row) => row.ord)).toEqual([orders['A']]);
  } finally {
    const left = await query<{ id: number }>(
      "SELECT id FROM brick WHERE text IN ('A', 'B', 'C') AND x BETWEEN ?1 AND ?1 + 200",
      [corner.x],
    );
    await remove(
      page,
      left.map((row) => row.id),
    );
  }
});
