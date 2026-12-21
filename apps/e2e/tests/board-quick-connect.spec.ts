// Quick connect as a person uses it (docs/specs/quick-connect.md, criteria 1 to 7), with the real
// mouse and keyboard, at zoom 100 %, left of the board where it is empty:
// - a brick hovered shows four handles, a white disc ringed in the selection's blue;
// - a click on the right handle creates a copy 80 units to the right, linked from side to side, its
//   text open; two more clicks stack the copies below and above, none overlapping;
// - one Ctrl+Z removes the last copy, its arrow and its text; Ctrl+Y brings them back;
// - a drag from a handle to the empty board creates the copy with its facing side at the drop; to
//   a brick, only the arrow;
// - Ctrl+→ creates the copy of the brick selected alone; a free text's copy left empty goes with
//   its arrow.
// Each test makes its own bricks, and deletes what it made at its end.
import { SHAPE_TEXT } from '@applied/contracts/brick';
import { expect, test, type Page } from '../support/test.js';
import { centreOn, distance, query, rgb, savedChanges, TOLERANCE } from '../support/board-view.js';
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

// The selection's colour
const SELECTED = rgb(0x2563eb);

// The brick of a test, at its corner, and where its copies go
const A = { width: 160, height: 80 };
const GAP = 80;
const STACK_GAP = 40;

interface BrickRow {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  shape: number;
}

interface ArrowRow {
  id: number;
  start_brick: number | null;
  start_side: number;
  end_brick: number | null;
  end_side: number;
}

// The bricks saved around a corner, in their order
const bricksNear = (corner: Place): Promise<BrickRow[]> =>
  query<BrickRow>(
    `SELECT id, x, y, width, height, text, shape FROM brick
     WHERE x BETWEEN ?1 - 1000 AND ?1 + 2000 AND y BETWEEN ?2 - 1000 AND ?2 + 1000 ORDER BY id`,
    [corner.x, corner.y],
  );

// The arrows saved with an end on one of these bricks
const arrowsOf = (ids: number[]): Promise<ArrowRow[]> =>
  query<ArrowRow>(
    `SELECT id, start_brick, start_side, end_brick, end_side FROM arrow
     WHERE start_brick IN (SELECT value FROM json_each(?1))
        OR end_brick IN (SELECT value FROM json_each(?1)) ORDER BY id`,
    [ids],
  );

// The test's brick made at an empty corner, the page centred on it at 100 %
async function oneBrick(
  page: Page,
  name: string,
  shape = 0,
): Promise<{ corner: Place; a: number; screen: Screen }> {
  const corner = await emptyCorner();
  const made =
    shape === SHAPE_TEXT
      ? { ...brick(corner.x, corner.y, A.width, 28, name, SHAPE_TEXT), fill: 0, border: 0 }
      : brick(corner.x, corner.y, A.width, A.height, name);
  const ids = await create(page, [made]);
  const screen = await centreOn(page, corner.x + 200, corner.y + 40);
  await page.waitForFunction(() => performance.getEntriesByName('board:arrows').length > 0);
  const a = ids.get(name) ?? 0;
  await page.waitForFunction(
    (key) =>
      (window as unknown as { __board?: { fieldsOf: (key: string) => unknown } }).__board?.fieldsOf(
        key,
      ) !== undefined,
    `#${String(a)}`,
  );

  return { corner, a, screen };
}

// The arrows and bricks made near the corner deleted through the page
async function cleanUp(page: Page, corner: Place): Promise<void> {
  const ids = (await bricksNear(corner)).map((row) => row.id);
  const arrows = await arrowsOf(ids);

  if (arrows.length > 0) {
    await page.goto('/?stats');
    await page.waitForFunction(() => performance.getEntriesByName('board:arrows').length > 0);
    await page.evaluate(
      (gone) => {
        (window as unknown as { __board?: { apply: (changes: unknown[]) => void } }).__board?.apply(
          gone.map((id) => ({ op: 'delete', kind: 'arrow', id })),
        );
      },
      arrows.map((row) => row.id),
    );
    await savedChanges(page);
  }

  await remove(page, ids);
}

// A click on a handle: the pointer on the brick first (its handles shown), then on the handle
async function clickHandle(page: Page, over: Place, handle: Place): Promise<void> {
  await page.mouse.move(over.x, over.y);
  await page.mouse.move(handle.x, handle.y, { steps: 6 });
  await page.mouse.down();
  await page.mouse.up();
}

// Whether the page's text editor is open
const editing = (page: Page): Promise<boolean> =>
  page.evaluate(
    () =>
      (window as unknown as { __selection?: { editing: string | undefined } }).__selection
        ?.editing !== undefined,
  );

test('a click on a handle makes a linked copy, its text open; more clicks stack them; one undo', async ({
  page,
}) => {
  const { corner, a, screen } = await oneBrick(page, 'Order placed');
  const at = (x: number, y: number) => onScreen(screen, corner.x + x, corner.y + y);
  const middle = at(A.width / 2, A.height / 2);
  const right = at(A.width + 24, A.height / 2);

  try {
    // Hovered: the right handle drawn, white inside beside its chevron, its ring in the
    // selection's blue
    await page.mouse.move(middle.x, middle.y);
    await page.waitForTimeout(200);
    expect(
      distance(await colourAt(page, { x: right.x - 5, y: right.y }), rgb(0xffffff)),
    ).toBeLessThanOrEqual(TOLERANCE);
    expect(
      distance(await colourAt(page, { x: right.x + 7, y: right.y }), SELECTED),
    ).toBeLessThanOrEqual(2 * TOLERANCE);

    // A click: the copy 80 units right, linked, its text open, typed
    await clickHandle(page, middle, right);
    await expect.poll(() => editing(page)).toBe(true);
    await page.keyboard.type('Payment');
    await page.keyboard.press('Escape');
    await savedChanges(page);
    const first = (await bricksNear(corner)).filter((row) => row.id !== a);
    expect(first).toMatchObject([
      {
        x: corner.x + A.width + GAP,
        y: corner.y,
        width: A.width,
        height: A.height,
        text: 'Payment',
      },
    ]);
    expect(await arrowsOf([a])).toMatchObject([
      { start_brick: a, start_side: 1, end_brick: first[0]?.id, end_side: 3 },
    ]);

    // Two more clicks on the brick's right handle: below, then above
    for (const text of ['Below', 'Above']) {
      await clickHandle(page, middle, right);
      await expect.poll(() => editing(page)).toBe(true);
      await page.keyboard.type(text);
      await page.keyboard.press('Escape');
    }

    await savedChanges(page);
    const step = A.height + STACK_GAP;
    const copies = (await bricksNear(corner)).filter((row) => row.id !== a);
    expect(copies.map((row) => [row.text, row.x - corner.x, row.y - corner.y])).toEqual([
      ['Payment', A.width + GAP, 0],
      ['Below', A.width + GAP, step],
      ['Above', A.width + GAP, -step],
    ]);
    expect(await arrowsOf([a])).toHaveLength(3);

    // One undo: the last copy, its arrow and its text gone; a redo brings them back
    await page.keyboard.press('Control+z');
    await savedChanges(page);
    expect((await bricksNear(corner)).map((row) => row.text)).not.toContain('Above');
    expect(await arrowsOf([a])).toHaveLength(2);
    await page.keyboard.press('Control+y');
    await savedChanges(page);
    expect((await bricksNear(corner)).map((row) => row.text)).toContain('Above');
    expect(await arrowsOf([a])).toHaveLength(3);
  } finally {
    await cleanUp(page, corner);
  }
});

test('a drag from a handle drops a copy on the empty board, or an arrow on a brick', async ({
  page,
}) => {
  const { corner, a, screen } = await oneBrick(page, 'Refund');
  const at = (x: number, y: number) => onScreen(screen, corner.x + x, corner.y + y);
  const middle = at(A.width / 2, A.height / 2);
  const right = at(A.width + 24, A.height / 2);

  try {
    // To the empty board: the copy's left side centred where it was dropped
    const drop = at(A.width + 300, 200);
    await page.mouse.move(middle.x, middle.y);
    await page.mouse.move(right.x, right.y, { steps: 6 });
    await page.mouse.down();
    await page.mouse.move(drop.x, drop.y, { steps: 12 });
    await page.mouse.up();
    await expect.poll(() => editing(page)).toBe(true);
    await page.keyboard.type('Dropped');
    await page.keyboard.press('Escape');
    await savedChanges(page);
    const [copy] = (await bricksNear(corner)).filter((row) => row.id !== a);
    expect(copy).toMatchObject({
      x: corner.x + A.width + 300,
      y: corner.y + 200 - A.height / 2,
      text: 'Dropped',
    });
    expect(await arrowsOf([a])).toMatchObject([
      { start_brick: a, start_side: 1, end_brick: copy?.id, end_side: 3 },
    ]);

    // From the bottom handle to the copy: only an arrow, selected
    const bottom = at(A.width / 2, A.height + 24);
    const onto = at(A.width + 300 + 20, 200);
    await page.mouse.move(middle.x, middle.y);
    await page.mouse.move(bottom.x, bottom.y, { steps: 6 });
    await page.mouse.down();
    await page.mouse.move(onto.x, onto.y, { steps: 12 });
    await page.mouse.up();
    await savedChanges(page);
    expect(await bricksNear(corner)).toHaveLength(2);
    expect(await arrowsOf([a])).toMatchObject([
      { end_brick: copy?.id },
      { start_brick: a, start_side: 2, end_brick: copy?.id },
    ]);
  } finally {
    await cleanUp(page, corner);
  }
});

test('Ctrl+Arrow quick-connects the brick selected alone; a free text’s empty copy goes', async ({
  page,
}) => {
  const { corner, a, screen } = await oneBrick(page, 'Start');
  const at = (x: number, y: number) => onScreen(screen, corner.x + x, corner.y + y);

  try {
    const middle = at(A.width / 2, A.height / 2);
    await page.mouse.click(middle.x, middle.y);
    await page.keyboard.press('Control+ArrowDown');
    await expect.poll(() => editing(page)).toBe(true);
    await page.keyboard.type('Next');
    await page.keyboard.press('Escape');
    await savedChanges(page);
    expect((await bricksNear(corner)).filter((row) => row.id !== a)).toMatchObject([
      { x: corner.x, y: corner.y + A.height + GAP, text: 'Next' },
    ]);
  } finally {
    await cleanUp(page, corner);
  }

  const text = await oneBrick(page, 'Topic', SHAPE_TEXT);
  const tat = (x: number, y: number) => onScreen(text.screen, text.corner.x + x, text.corner.y + y);

  try {
    const middle = tat(A.width / 2, 14);
    await page.mouse.click(middle.x, middle.y);
    await page.keyboard.press('Control+ArrowRight');
    await expect.poll(() => editing(page)).toBe(true);
    await page.keyboard.press('Escape');
    await savedChanges(page);
    expect((await bricksNear(text.corner)).map((row) => row.id)).toEqual([text.a]);
    expect(await arrowsOf([text.a])).toEqual([]);
  } finally {
    await cleanUp(page, text.corner);
  }
});
