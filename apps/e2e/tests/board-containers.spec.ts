// A frame and what it holds (docs/specs/layouts-without-limits.md, step 2), with the real mouse and
// keyboard at zoom 100 %: a bar taken out of its layout by the inspector's Absolute position stays
// where it is while the rows close up; dragged past the frame's edge it is still the frame's, and
// follows it; a box dropped in a frame is in it, dragged out it is not, each undone in one step; a
// frame brought forward covers the box over it, its own child staying over it; an arrow sent
// backward goes under the box it crosses and stays there after a reload. The test works left of
// the board, where it is empty, and deletes what it made.
import { ROUTE_STRAIGHT } from '@applied/contracts/arrow';
import { BRICK_FILLS, SHAPE_FRAME } from '@applied/contracts/brick';
import { DEFAULT_LAYOUT, packLayout } from '@applied/contracts/layout';
import { expect, test, type Page } from '../support/test.js';
import { distance, query, rgb, savedChanges, TOLERANCE, viewAt } from '../support/board-view.js';
import { ask, inspector, shown } from '../support/inspector.js';
import {
  brick,
  colourAt,
  create,
  emptyCorner,
  FILL,
  type Hooks,
  onScreen,
  type Place,
  remove,
  type Screen,
} from '../support/test-bricks.js';

interface Saved {
  text: string;
  x: number;
  y: number;
  height: number;
  parent: number | null;
  absolute: number;
}

// The bricks saved with these ids, by their text
async function saved(ids: Map<string, number>): Promise<Record<string, Saved>> {
  const rows = await query<Saved>(
    `SELECT text, x, y, height, parent, absolute FROM brick
      WHERE id IN (SELECT value FROM json_each(?1))`,
    [[...ids.values()]],
  );
  return Object.fromEntries(rows.map((row) => [row.text, row]));
}

async function drag(page: Page, screen: Screen, from: Place, to: Place): Promise<void> {
  const start = onScreen(screen, from.x, from.y);
  const end = onScreen(screen, to.x, to.y);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 10 });
  await page.mouse.up();
  await savedChanges(page);
}

// Whether a fill is drawn at a board point
async function shows(page: Page, screen: Screen, at: Place, fill: number): Promise<boolean> {
  const colour = await colourAt(page, onScreen(screen, at.x, at.y));
  return distance(colour, rgb(BRICK_FILLS[fill] ?? 0)) <= TOLERANCE;
}

test('takes a bar out of its layout, and keeps it in its frame past its edge', async ({ page }) => {
  const corner = await emptyCorner();
  const layout = packLayout(DEFAULT_LAYOUT);
  const ids = await create(page, [
    { ...brick(corner.x, corner.y, 300, 400, 'Screen', SHAPE_FRAME), layout },
    brick(corner.x + 20, corner.y + 20, 200, 60, 'Row one'),
    brick(corner.x + 20, corner.y + 100, 200, 60, 'Bar'),
    brick(corner.x + 20, corner.y + 180, 200, 60, 'Row two'),
  ]);
  const frame = ids.get('Screen') ?? 0;

  try {
    const screen = await viewAt(page, corner.x + 200, corner.y + 150);
    const before = await saved(ids);
    expect(before['Row one']?.parent).toBe(frame);
    const bar = before['Bar'] ?? { x: 0, y: 0 };

    const at = onScreen(screen, bar.x + 20, bar.y + 12);
    await page.mouse.click(at.x, at.y);
    const button = inspector(page).getByRole('button', { name: 'Absolute position' });
    await expect(await shown(page, button, 'Absolute position')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await savedChanges(page);

    // Where it was, its frame's X and Y shown; the second row took its place
    const out = await saved(ids);
    expect(out['Bar']).toMatchObject({ x: bar.x, y: bar.y, parent: frame, absolute: 1 });
    expect(out['Row two']?.y).toBe(bar.y);
    expect(out['Screen']?.height).toBeLessThan(before['Screen']?.height ?? 0);
    await ask(page, 'Position');
    await expect(inspector(page).getByRole('textbox', { name: 'X', exact: true })).toHaveValue(
      String(bar.x - corner.x),
    );

    // Past the frame's right edge: still its own, and it follows it
    await drag(page, screen, { x: bar.x + 20, y: bar.y + 12 }, { x: bar.x + 160, y: bar.y + 42 });
    const past = await saved(ids);
    expect(past['Bar']).toMatchObject({ parent: frame, absolute: 1 });
    expect(past['Row two']?.y).toBe(out['Row two']?.y);
    await page.keyboard.press('Escape');
    await drag(
      page,
      screen,
      { x: corner.x + 12, y: corner.y - 12 },
      { x: corner.x + 52, y: corner.y - 12 },
    );
    const moved = await saved(ids);
    const dx = (moved['Screen']?.x ?? 0) - corner.x;
    expect(dx).toBeGreaterThan(20);
    expect((moved['Bar']?.x ?? 0) - (past['Bar']?.x ?? 0)).toBe(dx);
    expect((moved['Row one']?.x ?? 0) - (past['Row one']?.x ?? 0)).toBe(dx);
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('puts a box in the frame it is dropped in, out of it, and brings the frame over another', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const ids = await create(page, [
    { ...brick(corner.x, corner.y, 300, 260, 'Plain', SHAPE_FRAME), fill: 3 },
    brick(corner.x + 360, corner.y + 40, 120, 80, 'Loose'),
    { ...brick(corner.x + 250, corner.y + 160, 160, 80, 'Over'), fill: 2 },
  ]);
  const frame = ids.get('Plain') ?? 0;

  try {
    const screen = await viewAt(page, corner.x + 200, corner.y + 130);
    const loose = async () => (await saved(ids))['Loose'];
    const inside = { x: corner.x + 60, y: corner.y + 52 };
    expect((await loose())?.parent).toBeNull();

    await drag(page, screen, { x: corner.x + 372, y: corner.y + 52 }, inside);
    expect((await loose())?.parent).toBe(frame);
    await page.keyboard.press('Control+z');
    await savedChanges(page);
    expect(await loose()).toMatchObject({ parent: null, x: corner.x + 360 });
    await page.keyboard.press('Control+y');
    await savedChanges(page);
    expect((await loose())?.parent).toBe(frame);

    // The frame, its child in it, over the box that was over its corner
    const overlap = { x: corner.x + 262, y: corner.y + 172 };
    expect(await shows(page, screen, overlap, 2)).toBe(true);
    await page.keyboard.press('Escape');
    const title = onScreen(screen, corner.x + 12, corner.y - 12);
    await page.mouse.click(title.x, title.y);
    await page.keyboard.press('Control+]');
    await savedChanges(page);
    await expect.poll(() => shows(page, screen, overlap, 3)).toBe(true);
    const child = (await loose()) ?? { x: 0, y: 0 };
    expect(await shows(page, screen, { x: child.x + 12, y: child.y + 12 }, FILL)).toBe(true);

    // Dragged out of it, it is in none
    await page.keyboard.press('Escape');
    await drag(
      page,
      screen,
      { x: child.x + 12, y: child.y + 12 },
      { x: corner.x + 372, y: corner.y + 22 },
    );
    expect((await loose())?.parent).toBeNull();
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('sends an arrow under the box it crosses, and keeps it there', async ({ page }) => {
  const corner = await emptyCorner();
  const ids = await create(page, [brick(corner.x + 100, corner.y, 160, 120, 'Crossed')]);
  const y = corner.y + 20;
  const key = await page.evaluate(
    ([x0, x1, y, route]) => {
      const end = (x: number) => ({ brick: null, side: 0, at: 0, x, y });
      (window as unknown as Hooks).__board?.apply([
        {
          op: 'create',
          kind: 'arrow',
          ref: 'a:crossing',
          arrow: {
            start: end(x0),
            end: end(x1),
            width: 2,
            dashed: false,
            startHead: 0,
            endHead: 1,
            route,
            bends: [],
            text: '',
            textSize: 1,
            labelAt: 0.5,
            color: 0,
            groups: [],
            locked: false,
          },
        },
      ]);
      return 'a:crossing';
    },
    [corner.x, corner.x + 360, y, ROUTE_STRAIGHT] as const,
  );
  expect(key).toBe('a:crossing');
  await savedChanges(page);
  const [arrow] = await query<{ id: number }>('SELECT max(id) AS id FROM arrow', []);
  const order = async () =>
    (await query<{ ord: number | null }>('SELECT ord FROM arrow WHERE id = ?1', [arrow?.id]))[0]
      ?.ord;

  try {
    let screen = await viewAt(page, corner.x + 180, corner.y + 60);
    const crossing = { x: corner.x + 140, y };
    expect(await shows(page, screen, crossing, FILL)).toBe(false);
    expect(await order()).toBeNull();

    const free = onScreen(screen, corner.x + 40, y);
    await page.mouse.click(free.x, free.y);
    await page.keyboard.press('Control+[');
    await savedChanges(page);
    await expect.poll(() => shows(page, screen, crossing, FILL)).toBe(true);
    expect(await order()).not.toBeNull();

    // After a reload, then back over it
    screen = await viewAt(page, corner.x + 180, corner.y + 60);
    await expect.poll(() => shows(page, screen, crossing, FILL)).toBe(true);
    await page.mouse.click(free.x, free.y);
    await page.keyboard.press('Control+]');
    await savedChanges(page);
    await expect.poll(() => shows(page, screen, crossing, FILL)).toBe(false);
    expect(await order()).toBeNull();
  } finally {
    await page.evaluate(
      (id) => {
        (window as unknown as Hooks).__board?.apply([{ op: 'delete', kind: 'arrow', id }]);
      },
      `a#${String(arrow?.id)}`,
    );
    await savedChanges(page);
    await remove(page, [...ids.values()]);
  }
});
