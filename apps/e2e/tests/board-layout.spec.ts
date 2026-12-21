// Container layout as a person uses it (docs/specs/container-layout.md, Tests), with the real mouse
// and keyboard at zoom 100 %: three boxes selected and wrapped by Shift+A in a column frame, saved
// with its layout and its rows placed; Ctrl+Down adds a row after the first, its text typed; a row
// dragged above the others lands first; Ctrl+Z puts the order back; a row dragged into a second
// column joins it (a kanban's card), and one dragged out onto the board is free again, each column
// fitted. The test works left of the board, where it is empty, and deletes what it made.
import { expect, test } from '../support/test.js';
import { query, savedChanges, viewAt } from '../support/board-view.js';
import { brick, create, emptyCorner, onScreen, remove } from '../support/test-bricks.js';

interface Row {
  id: number;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

// The boxes saved holding these texts, top to bottom
async function rows(texts: readonly string[]): Promise<Row[]> {
  return query<Row>(
    `SELECT id, text, x, y, width, height FROM brick
      WHERE text IN (SELECT value FROM json_each(?1)) ORDER BY y`,
    [texts],
  );
}

// The frame with a layout saved around a point
async function frameAt(x: number, y: number): Promise<(Row & { layout: number }) | undefined> {
  const [frame] = await query<Row & { layout: number }>(
    `SELECT id, text, x, y, width, height, layout FROM brick
      WHERE shape = 5 AND layout <> 0 AND x <= ?1 AND y <= ?2 AND x + width >= ?1 AND y + height >= ?2`,
    [x, y],
  );
  return frame;
}

const TEXTS = ['Alpha', 'Beta', 'Gamma', 'Delta'];

// A row by its text
async function row(text: string): Promise<Row | undefined> {
  return (await rows([text]))[0];
}

test('wraps boxes in a column, adds a row, reorders one by a drag, and undoes it', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const ids = await create(page, [
    brick(corner.x, corner.y, 200, 60, 'Alpha'),
    brick(corner.x + 10, corner.y + 90, 160, 60, 'Beta'),
    brick(corner.x + 20, corner.y + 180, 180, 60, 'Gamma'),
    brick(corner.x + 300, corner.y, 200, 60, 'Epsilon'),
  ]);
  const made = [...ids.values()];

  try {
    const screen = await viewAt(page, corner.x + 100, corner.y + 150);
    const at = (x: number, y: number) => onScreen(screen, x, y);

    // The three selected by Shift+clicks, wrapped: a column, gap 8, padding 16, the rows as wide
    // as the widest, one under the other in their reading order
    const alpha = at(corner.x + 100, corner.y + 30);
    await page.mouse.click(alpha.x, alpha.y);
    await page.keyboard.down('Shift');
    await page.mouse.click(
      at(corner.x + 90, corner.y + 120).x,
      at(corner.x + 90, corner.y + 120).y,
    );
    await page.mouse.click(
      at(corner.x + 110, corner.y + 210).x,
      at(corner.x + 110, corner.y + 210).y,
    );
    await page.keyboard.up('Shift');
    await page.keyboard.press('Shift+A');
    await savedChanges(page);

    const frame = await frameAt(corner.x, corner.y);
    expect(frame).toBeDefined();
    made.push(frame?.id ?? 0);
    expect(frame).toMatchObject({ x: corner.x - 16, y: corner.y - 16, width: 232, height: 228 });
    expect(await rows(TEXTS)).toMatchObject([
      { text: 'Alpha', x: corner.x, y: corner.y, width: 200 },
      { text: 'Beta', x: corner.x, y: corner.y + 68, width: 200 },
      { text: 'Gamma', x: corner.x, y: corner.y + 136, width: 200 },
    ]);

    // Ctrl+Down on Alpha: a row after it, its text typed; the others move down, the frame grows
    await page.mouse.click(alpha.x, alpha.y);
    await page.keyboard.press('Control+ArrowDown');
    await page.keyboard.type('Delta');
    await page.keyboard.press('Escape');
    await savedChanges(page);
    const added = await rows(TEXTS);
    expect(added.map((row) => row.text)).toEqual(['Alpha', 'Delta', 'Beta', 'Gamma']);
    expect(added.map((row) => row.y)).toEqual([0, 68, 136, 204].map((y) => corner.y + y));
    made.push(added[1]?.id ?? 0);
    expect((await frameAt(corner.x, corner.y))?.height).toBe(296);

    // Gamma dragged above Alpha: it lands first, the others close up under it
    const gamma = at(corner.x + 100, corner.y + 234);
    await page.mouse.move(gamma.x, gamma.y);
    await page.mouse.down();
    await page.mouse.move(gamma.x, at(0, corner.y + 10).y, { steps: 12 });
    await page.mouse.up();
    await savedChanges(page);
    const dragged = await rows(TEXTS);
    expect(dragged.map((row) => row.text)).toEqual(['Gamma', 'Alpha', 'Delta', 'Beta']);
    expect(dragged.map((row) => [row.x, row.y])).toEqual(
      [0, 68, 136, 204].map((y) => [corner.x, corner.y + y]),
    );

    // Ctrl+Z: the drag undone as one step
    await page.keyboard.press('Control+z');
    await savedChanges(page);
    expect((await rows(TEXTS)).map((row) => row.text)).toEqual(['Alpha', 'Delta', 'Beta', 'Gamma']);

    // A second column from Epsilon alone, its title left empty. Epsilon is near enough for the
    // inspector, open on the right, to leave it uncovered
    const epsilon = at(corner.x + 400, corner.y + 30);
    await page.mouse.click(epsilon.x, epsilon.y);
    await page.keyboard.press('Shift+A');
    await page.keyboard.press('Escape');
    await savedChanges(page);
    const second = await frameAt(corner.x + 300, corner.y);
    made.push(second?.id ?? 0);
    expect(second).toMatchObject({ x: corner.x + 284, y: corner.y - 16, height: 92 });

    // Beta dragged into it, the pointer under Epsilon: it lands after Epsilon, as wide as the
    // column; the first column closes up
    const beta = at(corner.x + 100, corner.y + 166);
    const into = at(corner.x + 400, corner.y + 70);
    await page.mouse.move(beta.x, beta.y);
    await page.mouse.down();
    await page.mouse.move(into.x, into.y, { steps: 12 });
    await page.mouse.up();
    await savedChanges(page);
    expect(await row('Beta')).toMatchObject({ x: corner.x + 300, y: corner.y + 68, width: 200 });
    expect((await frameAt(corner.x + 300, corner.y))?.height).toBe(160);
    expect((await frameAt(corner.x, corner.y))?.height).toBe(228);
    expect((await row('Gamma'))?.y).toBe(corner.y + 136);

    // Gamma dragged out, below the column: a free brick where it was dropped, the column fitted
    const gamma2 = at(corner.x + 100, corner.y + 166);
    const out = at(corner.x + 100, corner.y + 460);
    await page.mouse.move(gamma2.x, gamma2.y);
    await page.mouse.down();
    await page.mouse.move(out.x, out.y, { steps: 12 });
    await page.mouse.up();
    await savedChanges(page);
    expect((await row('Gamma'))?.y).toBeGreaterThan(corner.y + 300);
    expect((await frameAt(corner.x, corner.y))?.height).toBe(160);
  } finally {
    await remove(page, made);
  }
});
