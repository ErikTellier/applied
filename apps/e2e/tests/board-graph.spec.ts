// Automatic layout as a person uses it (docs/specs/auto-layout.md, Tests), with the real mouse and
// keyboard at zoom 100 %: six linked boxes selected and wrapped by Shift+T in a Tree frame, saved
// with each parent over its children; Ctrl+Down on a leaf adds a linked child under it, its text
// typed, and Ctrl+Z takes it away; the layout set to None in the inspector leaves the bricks where
// they are. The test works left of the board, where it is empty, and deletes what it made.
import { expect, test, type Page } from '@playwright/test';
import { query, savedChanges, viewAt } from '../support/board-view.js';
import { brick, create, emptyCorner, onScreen, remove } from '../support/test-bricks.js';
import { inspector } from '../support/ribbon.js';

interface Row {
  id: number;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Hooks {
  __board?: { apply: (changes: unknown[]) => void };
  __selection?: { selectOnly: (keys: string[]) => void };
}

const TEXTS = ['Chief', 'Product', 'Sales', 'Design', 'Build', 'Field', 'Hire'];

// The boxes saved holding the test's texts, by text
async function boxes(): Promise<Map<string, Row>> {
  const rows = await query<Row>(
    `SELECT id, text, x, y, width, height FROM brick
      WHERE text IN (SELECT value FROM json_each(?1))`,
    [TEXTS],
  );
  return new Map(rows.map((row) => [row.text, row]));
}

// The graph frame saved around a point
async function frameAt(x: number, y: number): Promise<(Row & { layout: number }) | undefined> {
  const [frame] = await query<Row & { layout: number }>(
    `SELECT id, text, x, y, width, height, layout FROM brick
      WHERE shape = 5 AND x <= ?1 AND y <= ?2 AND x + width >= ?1 AND y + height >= ?2
      ORDER BY id DESC`,
    [x, y],
  );
  return frame;
}

// The arrows saved between the test's boxes
async function links(ids: number[]): Promise<{ id: number; from: number; to: number }[]> {
  return query<{ id: number; from: number; to: number }>(
    `SELECT id, start_brick AS "from", end_brick AS "to" FROM arrow
      WHERE start_brick IN (SELECT value FROM json_each(?1)) ORDER BY id`,
    [ids],
  );
}

const middle = (row: Row | undefined): number => (row ? row.x + row.width / 2 : NaN);

// The arrows from a parent to each child, made through the page
async function link(page: Page, pairs: [number, number][]): Promise<void> {
  await page.evaluate((all) => {
    (window as unknown as Hooks).__board?.apply(
      all.map(([from, to], i) => ({
        op: 'create',
        kind: 'arrow',
        ref: `a:graph-${String(i)}`,
        arrow: {
          start: { brick: `#${String(from)}`, side: 1, at: 0.5, x: 0, y: 0 },
          end: { brick: `#${String(to)}`, side: 3, at: 0.5, x: 0, y: 0 },
          width: 1,
          dashed: false,
          startHead: 0,
          endHead: 1,
          route: 1,
          bends: [],
        },
      })),
    );
  }, pairs);
  await savedChanges(page);
}

test('arranges linked boxes as a tree, adds a child with Ctrl+Down, and leaves them on None', async ({
  page,
}) => {
  const corner = await emptyCorner();
  // Scattered: the tree's order is in the links, not in the places
  const ids = await create(page, [
    brick(corner.x + 200, corner.y + 300, 120, 50, 'Chief'),
    brick(corner.x, corner.y, 120, 50, 'Product'),
    brick(corner.x + 420, corner.y + 40, 120, 50, 'Sales'),
    brick(corner.x + 20, corner.y + 160, 120, 50, 'Design'),
    brick(corner.x + 260, corner.y + 120, 120, 50, 'Build'),
    brick(corner.x + 440, corner.y + 220, 120, 50, 'Field'),
  ]);
  const id = (text: string): number => ids.get(text) ?? 0;
  const made = [...ids.values()];

  try {
    await link(page, [
      [id('Chief'), id('Product')],
      [id('Chief'), id('Sales')],
      [id('Product'), id('Design')],
      [id('Product'), id('Build')],
      [id('Sales'), id('Field')],
    ]);
    const screen = await viewAt(page, corner.x + 280, corner.y + 200);
    const at = (x: number, y: number) => onScreen(screen, x, y);

    // All six selected by a rectangle from the empty board, then Shift+T
    const from = at(corner.x - 40, corner.y - 40);
    const to = at(corner.x + 600, corner.y + 400);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 10 });
    await page.mouse.up();
    await page.keyboard.press('Shift+T');
    await page.keyboard.press('Escape');
    await savedChanges(page);

    const frame = await frameAt(corner.x, corner.y);
    expect(frame).toBeDefined();
    made.push(frame?.id ?? 0);
    const tree = await boxes();
    const chief = tree.get('Chief');
    const product = tree.get('Product');
    const sales = tree.get('Sales');
    const design = tree.get('Design');
    const build = tree.get('Build');
    const field = tree.get('Field');
    // The root at the top, its children a level under it, theirs a level under them
    expect(product?.y).toBe(sales?.y);
    expect(design?.y).toBe(field?.y);
    expect(product?.y ?? 0).toBeGreaterThan(chief?.y ?? 0);
    expect(design?.y ?? 0).toBeGreaterThan(product?.y ?? 0);
    // Each parent over its children
    expect(middle(chief)).toBe((middle(product) + middle(sales)) / 2);
    expect(middle(product)).toBe((middle(design) + middle(build)) / 2);
    expect(middle(sales)).toBe(middle(field));

    // Ctrl+Down on Field, a leaf: a child under it, linked, its text typed
    const view = await viewAt(page, middle(field), (field?.y ?? 0) + 25);
    const leaf = onScreen(view, middle(field), (field?.y ?? 0) + 25);
    await page.mouse.click(leaf.x, leaf.y);
    await page.keyboard.press('Control+ArrowDown');
    await page.keyboard.type('Hire');
    await page.keyboard.press('Escape');
    await savedChanges(page);
    const grown = await boxes();
    const hire = grown.get('Hire');
    expect(hire).toBeDefined();
    made.push(hire?.id ?? 0);
    expect(hire?.y ?? 0).toBeGreaterThan(grown.get('Field')?.y ?? 0);
    expect(middle(hire)).toBe(middle(grown.get('Field')));
    expect((await links([id('Field')])).map((row) => row.to)).toEqual([hire?.id]);

    // Ctrl+Z: the child and its link taken away, as one step
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+z');
    await savedChanges(page);
    expect((await boxes()).has('Hire')).toBe(false);
    expect(await links([id('Field')])).toEqual([]);

    // The frame's layout set to None: the bricks stay where the tree put them
    const placed = await boxes();
    await page.evaluate(
      (key) => {
        (window as unknown as Hooks).__selection?.selectOnly([key]);
      },
      `#${String(frame?.id ?? 0)}`,
    );
    // The mode's drop-down, its pictures named (selection-tab.md, revision 3, item 6)
    await inspector(page)
      .getByRole('button', { name: /^Layout: / })
      .click();
    await inspector(page)
      .getByRole('group', { name: 'Layout mode' })
      .getByRole('button', { name: 'Free', exact: true })
      .click();
    await savedChanges(page);
    expect((await frameAt(corner.x, corner.y))?.layout).toBe(0);
    expect(await boxes()).toEqual(placed);
  } finally {
    // The arrows first, then the bricks
    const arrows = await links(made);
    await page.evaluate(
      (gone) => {
        (window as unknown as Hooks).__board?.apply(
          gone.map((one) => ({ op: 'delete', kind: 'arrow', id: one })),
        );
      },
      arrows.map((row) => row.id),
    );
    await savedChanges(page);
    await remove(page, made);
  }
});
