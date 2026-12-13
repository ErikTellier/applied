// Groups as a person uses them (docs/specs/groups.md, Tests and benchmark), with the real mouse and
// keyboard, on the board of E2E_SQUARES bricks at zoom 100 %: boxes A and B selected and made a
// group by Ctrl+G, C left out; a click on A selects both, the inspector shows the group; a drag
// moves both, saved and kept after a reload; a double click goes inside and a second one opens
// B's text; Escape goes back out; Ctrl+Shift+G undoes the group and Ctrl+Z brings it back; a copy
// pasted makes a group of its own. The test works left of the board, where it is empty, and
// deletes what it made.
import { expect, test, type Page } from '@playwright/test';
import { query, savedChanges, viewAt } from '../support/board-view.js';
import {
  brick,
  create,
  emptyCorner,
  onScreen,
  remove,
  type Hooks,
} from '../support/test-bricks.js';
import { inspector } from '../support/inspector.js';

interface Row {
  id: number;
  x: number;
  y: number;
  text: string;
  groups: string;
}

// The boxes saved holding these texts, their groups as hexadecimal (u32 ids, little-endian)
async function saved(texts: readonly string[]): Promise<Row[]> {
  return query<Row>(
    `SELECT id, x, y, text, hex(groups) AS groups FROM brick
      WHERE text IN (SELECT value FROM json_each(?1)) ORDER BY x, y`,
    [texts],
  );
}

// The keys the page holds selected
async function selectedOn(page: Page): Promise<string[]> {
  return page.evaluate(() => [...((window as unknown as Hooks).__selection?.selected ?? [])]);
}

const TEXTS = ['A', 'B', 'Bx', 'C'];

test('groups two boxes, moves them as one, edits inside, ungroups and pastes a copy', async ({
  page,
}) => {
  const corner = await emptyCorner();
  // A at the corner, B 300 right, C 600 right: each 200 × 100
  const ids = await create(page, [
    brick(corner.x, corner.y, 200, 100, 'A'),
    brick(corner.x + 300, corner.y, 200, 100, 'B'),
    brick(corner.x + 600, corner.y, 200, 100, 'C'),
  ]);

  try {
    let screen = await viewAt(page, corner.x + 400, corner.y + 50);
    const at = (x: number, y: number) => onScreen(screen, corner.x + x, corner.y + y);

    // A, then B with Shift: Ctrl+G makes them one group, C left out
    await page.mouse.click(at(100, 50).x, at(100, 50).y);
    await page.keyboard.down('Shift');
    await page.mouse.click(at(400, 50).x, at(400, 50).y);
    await page.keyboard.up('Shift');
    await expect(
      page.getByRole('toolbar', { name: 'Selection' }).getByRole('button', { name: /^Group/u }),
    ).toBeVisible();
    await page.keyboard.press('Control+g');
    await savedChanges(page);
    const [a, b, c] = await saved(['A', 'B', 'C']);
    expect(a?.groups).toHaveLength(8);
    expect(b?.groups).toBe(a?.groups);
    expect(c?.groups).toBe('');

    // A click on A alone selects the group: the inspector names it and offers to undo it
    await page.mouse.click(at(700, 50).x, at(700, 50).y);
    await page.mouse.click(at(100, 50).x, at(100, 50).y);
    expect((await selectedOn(page)).sort()).toEqual(
      [`#${String(ids.get('A'))}`, `#${String(ids.get('B'))}`].sort(),
    );
    await expect(inspector(page).locator('.shell-insp-kind')).toHaveText('Group');
    const ungroup = inspector(page)
      .getByRole('group', { name: 'Arrange' })
      .getByRole('button', {
        name: /^Ungroup/u,
      });
    await expect(ungroup).toHaveAttribute('title', /2 boxes/u);

    // A drag on A moves both, saved; kept after a reload
    await page.mouse.move(at(100, 50).x, at(100, 50).y);
    await page.mouse.down();
    await page.mouse.move(at(150, 150).x, at(150, 150).y, { steps: 5 });
    await page.mouse.up();
    await savedChanges(page);
    const moved = await saved(['A', 'B', 'C']);
    expect(moved.map((row) => [row.text, row.x - corner.x, row.y - corner.y])).toEqual([
      ['A', 50, 100],
      ['B', 350, 100],
      ['C', 600, 0],
    ]);
    screen = await viewAt(page, corner.x + 400, corner.y + 50);
    await page.mouse.click(at(400, 150).x, at(400, 150).y);
    expect(await selectedOn(page)).toHaveLength(2);

    // A double click goes inside, B alone; a second one opens its text
    await page.mouse.dblclick(at(400, 150).x, at(400, 150).y);
    expect(await selectedOn(page)).toEqual([`#${String(ids.get('B'))}`]);
    await page.mouse.dblclick(at(400, 150).x, at(400, 150).y);
    await page.keyboard.type('Bx');
    await page.keyboard.press('Escape');
    await savedChanges(page);
    expect((await saved(['Bx'])).map((row) => row.id)).toEqual([ids.get('B')]);

    // Escape goes back out, the group selected; Ctrl+Shift+G undoes it, Ctrl+Z brings it back
    await page.keyboard.press('Escape');
    expect(await selectedOn(page)).toHaveLength(2);
    await page.keyboard.press('Control+Shift+G');
    await savedChanges(page);
    expect((await saved(['A', 'Bx'])).map((row) => row.groups)).toEqual(['', '']);
    await page.keyboard.press('Control+z');
    await savedChanges(page);
    const regrouped = await saved(['A', 'Bx']);
    expect(regrouped[0]?.groups).toBe(a?.groups);
    expect(regrouped[1]?.groups).toBe(a?.groups);

    // A copy pasted below: a group of its own, both copies in it
    await page.mouse.click(at(100, 150).x, at(100, 150).y);
    await page.keyboard.press('Control+c');
    await page.mouse.move(at(400, 400).x, at(400, 400).y);
    await page.keyboard.press('Control+v');
    await savedChanges(page);
    const all = await saved(['A', 'Bx']);
    const copies = all.filter((row) => row.groups !== a?.groups);
    expect(copies).toHaveLength(2);
    expect(copies[0]?.groups).toHaveLength(8);
    expect(copies[1]?.groups).toBe(copies[0]?.groups);
  } finally {
    const left = await query<{ id: number }>(
      'SELECT id FROM brick WHERE text IN (SELECT value FROM json_each(?1)) AND x BETWEEN ?2 AND ?2 + 1000',
      [TEXTS, corner.x],
    );
    await remove(
      page,
      left.map((row) => row.id),
    );
  }
});
