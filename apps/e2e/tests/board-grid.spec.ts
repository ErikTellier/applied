// The small table of a whiteboard (docs/specs/one-simple-app.md, items 21 and 22), with the real keyboard and mouse:
// - added from the dock's plus and from "/", 3 by 3, its first cell open; Tab, Shift+Tab, Enter and the arrows go
//   through its cells, Tab in the last adds a row; a cell is one step of the history;
// - a column widened by its edge, rows and columns added, moved and taken away by the menus;
// - the cells of a spreadsheet pasted on the board make a table, pasted in a cell they fill from there; copied, they
//   are the same cells; the table copied whole, and locked;
// - in a screen played, and in its picture downloaded, it is drawn as on the board;
// - its fills and alignments set in its bar, which leaves its cells and grips seen, and all of it kept on a reload;
// - in a frame and in a group, it moves and is copied with them; "@" and an address stay plain words in a cell;
// - as tall as its rows from the first frame on a board where nothing was drawn, the font not there yet;
// - tidied up with others, it moves whole and keeps its size;
// - a bubble of its bar, or of any object's, stays open while what was just made is saved and baked;
// - a remark pinned on it stands beside it, off the cells chosen, the grips and its bar.
import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { BRICK_FILLS, SHAPE_FRAME } from '@applied/contracts/brick';
import { GRID_MARK } from '@applied/contracts/grid';
import { E2E, E2E_SQUARES, seedBoard } from '../servers.js';
import { reset } from '../support/agents.js';
import {
  boardFrame,
  distance,
  query,
  rgb,
  savedChanges,
  TOLERANCE,
  viewAt,
} from '../support/board-view.js';
import { playShows } from '../support/play.js';
import { brick, colourAt, create, emptyCorner, onScreen, remove } from '../support/test-bricks.js';
import { expect, test } from '../support/test.js';

// The panel closed, as a person first finds it: what is chosen has its bar then
test.use({ storageState: { cookies: [], origins: [] } });
test.beforeEach(reset);
test.afterEach(reset);

const SHAPE_GRID = 12;

interface Row {
  id: number;
  text: string;
  shape: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

async function openPage(page: Page): Promise<{ x: number; y: number }> {
  const board = (await (await fetch(`${E2E.apiUrl}/v1/board`)).json()) as {
    notebook: { sections: { id: number }[] };
  };
  const response = await fetch(`${E2E.apiUrl}/v1/pages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ section: board.notebook.sections[0]?.id, title: 'Costs' }),
  });
  const { id } = (await response.json()) as { id: number };
  await page.goto(`/?stats&page=${String(id)}`);
  await expect(page.getByText(/^An empty/)).toBeVisible();
  await page.waitForLoadState('networkidle');
  const frame = await boardFrame(page);
  return { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 };
}

async function lastBrick(): Promise<number> {
  const [row] = await query<{ last: number }>('SELECT coalesce(max(id), 0) AS last FROM brick', []);
  return row?.last ?? 0;
}

// The tables made after a brick: their cells, a string a row, and their columns and fills as written
async function tables(
  page: Page,
  last: number,
): Promise<(Row & { cells: string[]; head: string })[]> {
  await savedChanges(page);
  const rows = await query<Row & Record<string, string | number>>(
    'SELECT id, text, shape, x, y, width, height FROM brick WHERE id > ?1 ORDER BY id',
    [last],
  );
  return rows.map((row) => {
    expect(row.shape).toBe(SHAPE_GRID);
    const [head = '', ...cells] = row.text.slice(1).split('\n');
    return { ...row, head, cells: cells.map((line) => line.replaceAll('\t', '|')) };
  });
}

const cell = (page: Page) => page.getByRole('textbox', { name: 'Cell', exact: true });

async function add(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Everything else (/)' }).click();
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(cell(page)).toBeFocused();
}

const paste = (page: Page, text: string): Promise<void> =>
  page.evaluate((held) => {
    const data = new DataTransfer();
    data.setData('text/plain', held);
    document.activeElement?.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, text);

const copied = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const data = new DataTransfer();
    document.activeElement?.dispatchEvent(
      new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }),
    );
    return data.getData('text/plain');
  });

test('a table is written with the keyboard, a cell a step', async ({ page }) => {
  await openPage(page);
  const last = await lastBrick();
  await add(page);

  for (const text of ['Part', 'Supplier', 'Price', '4 motors', 'Turnigy', '96 €']) {
    await page.keyboard.type(text);
    await page.keyboard.press('Tab');
  }

  for (const text of ['Camera', 'Sony', '410 €']) {
    await page.keyboard.type(text);
    await page.keyboard.press('Tab');
  }

  // The last cell's Tab made a row; back one, down is nowhere, the arrows go up
  const [made] = await tables(page, last);
  expect(made?.cells).toEqual([
    'Part|Supplier|Price',
    '4 motors|Turnigy|96 €',
    'Camera|Sony|410 €',
    '||',
  ]);
  expect(made?.height).toBe(140);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.type('98 €');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  await page.keyboard.type('400 €');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(cell(page)).toBeHidden();
  expect((await tables(page, last))[0]?.cells.slice(1, 3)).toEqual([
    '4 motors|Turnigy|98 €',
    'Camera|Sony|400 €',
  ]);

  // One step a cell
  await page.keyboard.press('Control+z');
  expect((await tables(page, last))[0]?.cells[2]).toBe('Camera|Sony|410 €');
  await page.keyboard.press('Control+z');
  expect((await tables(page, last))[0]?.cells[1]).toBe('4 motors|Turnigy|96 €');
  await page.keyboard.press('Control+z');
  expect((await tables(page, last))[0]?.cells).toHaveLength(3);
});

test('its columns and rows are changed by an edge and a menu, its cells by the inspector', async ({
  page,
}) => {
  await openPage(page);
  const last = await lastBrick();
  await add(page);
  await page.keyboard.type('Part');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Price');
  await page.keyboard.press('Enter');
  await page.keyboard.type('96');
  await page.keyboard.press('Escape');

  // The second column, and a row under the cell
  await page.getByRole('button', { name: 'Column', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Move the column left' }).click();
  await page.getByRole('button', { name: 'Row', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Insert a row above' }).click();
  expect((await tables(page, last))[0]?.cells).toEqual(['Price|Part|', '||', '96||', '||']);
  await page.getByRole('button', { name: 'Row', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Delete the row' }).click();
  expect((await tables(page, last))[0]?.cells).toEqual(['Price|Part|', '96||', '||']);

  // The first column's edge pulled by 60
  const [before] = await tables(page, last);
  const edge = await page.locator('.grid-edge').first().boundingBox();
  const from = { x: (edge?.x ?? 0) + (edge?.width ?? 0) / 2, y: (edge?.y ?? 0) + 60 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 30, from.y);
  await page.mouse.move(from.x + 60, from.y);
  await page.mouse.up();
  const [wider] = await tables(page, last);
  expect(wider?.head).not.toBe(before?.head);
  expect((wider?.width ?? 0) - (before?.width ?? 0)).toBeGreaterThan(20);

  // The cell chosen filled, its column centred, in the bar: apart from the table, hidden while a cell is written
  const bar = page.locator('.object-bar').first();
  await bar.getByRole('button', { name: 'Cells', exact: true }).click();
  await page.getByRole('button', { name: 'Cell fill yellow', exact: true }).click();
  await page.getByRole('button', { name: 'Align center' }).click();
  expect((await tables(page, last))[0]?.head).toMatch(/^\d+c 140 140;1\.0=\d+$/);

  // Kept, and opened by a double click where it was pressed
  const [kept] = await tables(page, last);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(page.locator('.board-page canvas, canvas').first()).toBeVisible();
  expect((await tables(page, last))[0]?.text).toBe(kept?.text);
});

// What the page asks held back until let go, and the keys of what is chosen
async function held(page: Page, asked: string): Promise<() => void> {
  let go = (): void => undefined;
  const gone = new Promise<void>((resolve) => {
    go = resolve;
  });
  await page.route(asked, async (route) => {
    await gone;
    await route.continue();
  });
  return go;
}
interface Chosen {
  __selection?: { selected: Set<string>; selectOnly: (keys: string[]) => void };
}
const chosen = (page: Page): Promise<string[]> =>
  page.evaluate(() => [...((window as unknown as Chosen).__selection?.selected ?? [])]);
const choose = (page: Page, keys: string[]): Promise<void> =>
  page.evaluate((only) => {
    (window as unknown as Chosen).__selection?.selectOnly(only);
  }, keys);
// All that is chosen known by the server's numbers: its chunk baked and read
const baked = (page: Page, count: number): Promise<void> =>
  expect
    .poll(async () => (await chosen(page)).filter((key) => /^#\d+$/.test(key)).length, {
      timeout: 20_000,
    })
    .toBe(count);

test('a bubble of the bar stays open when what was just made is baked, then changed', async ({
  page,
}) => {
  // The page reads its board again when the test says so: what it made takes the server's number then
  await openPage(page);
  const bake = await held(page, '**/v1/board');
  const last = await lastBrick();
  await add(page);
  await page.keyboard.type('96');
  await page.keyboard.press('Escape');
  await page.locator('.object-bar').getByRole('button', { name: 'Cells', exact: true }).click();
  const yellow = page.getByRole('button', { name: 'Cell fill yellow', exact: true });
  await expect(yellow).toBeVisible();
  expect((await chosen(page))[0]).not.toMatch(/^#/);
  bake();
  await baked(page, 1);

  await yellow.click();
  expect((await tables(page, last))[0]?.head).toMatch(/;0\.0=\d+$/);
  expect(await yellow.isVisible()).toBe(true);
  await page.getByRole('button', { name: 'Align center' }).click({ timeout: 2_000 });
  expect((await tables(page, last))[0]?.head).toMatch(/^\d+c /);

  // The person closes it: the bar stays
  await page.keyboard.press('Escape');
  await expect(yellow).toBeHidden();
  await expect(page.locator('.object-bar')).toBeVisible();
});

test('so does the bubble of several objects, opened before they are saved', async ({ page }) => {
  const { x, y } = await emptyCorner();
  const names = ['Kept one', 'Kept two', 'Kept three'];
  await viewAt(page, x + 300, y + 100, { texts: false });
  const bake = await held(page, '**/v1/board');
  const save = await held(page, '**/changes');
  await page.evaluate(
    (made) => {
      (window as unknown as { __board?: { apply: (changes: unknown[]) => void } }).__board?.apply(
        made.map((one, i) => ({ op: 'create', ref: `kept-${String(i)}`, brick: one })),
      );
    },
    names.map((name, i) => brick(x + i * 200, y, 160, 60, name)),
  );

  try {
    await choose(page, ['kept-0', 'kept-1', 'kept-2']);
    const fill = page.locator('.object-bar').getByRole('button', { name: 'Fill', exact: true });
    await fill.click();
    const green = page.getByRole('button', { name: 'Fill green', exact: true });
    await green.click();
    expect(await green.isVisible()).toBe(true);
    save();
    await savedChanges(page);
    await page.getByRole('button', { name: 'Fill yellow', exact: true }).click({ timeout: 2_000 });
    bake();
    await baked(page, 3);
    await green.click({ timeout: 2_000 });
    await savedChanges(page);
    expect(await green.isVisible()).toBe(true);

    // One of them alone is something else chosen
    await choose(page, (await chosen(page)).slice(0, 1));
    await expect(green).toBeHidden();
    await expect(fill).toBeVisible();
  } finally {
    const rows = await query<{ id: number }>(
      "SELECT id FROM brick WHERE text IN ('Kept one', 'Kept two', 'Kept three')",
      [],
    );
    await remove(
      page,
      rows.map(({ id }) => id),
    );
  }
});

test('cells go from a spreadsheet to the board and back', async ({ page }) => {
  const at = await openPage(page);
  const last = await lastBrick();
  await page.mouse.move(at.x, at.y);
  await page.locator('canvas').first().focus();
  await paste(page, 'Part\tPrice\r\nCamera\t410\r\n"two\nlines"\t3\r\n');
  const [made] = await tables(page, last);
  expect(made?.cells).toEqual(['Part|Price', 'Camera|410', 'two lines|3']);

  // In a cell, from there on, the table growing; what is copied is what was pasted
  await page.mouse.dblclick(at.x + 40, at.y + 50);
  await expect(cell(page)).toBeFocused();
  await expect(cell(page)).toHaveValue('3');
  await page.keyboard.press('Escape');
  await paste(page, '1\t2\n3\t4');
  expect((await tables(page, last))[0]?.cells).toEqual([
    'Part|Price|',
    'Camera|410|',
    'two lines|1|2',
    '|3|4',
  ]);
  expect(await copied(page)).toBe('1\t2\n3\t4');
  await page.keyboard.press('Control+z');
  expect((await tables(page, last))[0]?.cells).toHaveLength(3);

  // "/" offers a table too
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('/');
  const others = page.getByRole('dialog', { name: 'Everything else' });
  await expect(others.getByRole('button', { name: 'Table', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  // The whole table copied, as any object; locked, its cells stay shut
  await page.mouse.click(at.x + 40, at.y);
  await page.keyboard.press('Control+d');
  const both = await tables(page, last);
  expect(both).toHaveLength(2);
  expect(both[1]?.text).toBe(both[0]?.text);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+Shift+l');
  await savedChanges(page);
  await page.mouse.dblclick(at.x + 40, at.y);
  await page.keyboard.type('no');
  await expect(cell(page)).toBeHidden();
  expect(await tables(page, last)).toEqual(both);
});

test.describe('on a board where nothing was drawn yet', () => {
  // The font is asked for by the first text seen: on another board it is there before the table
  test.beforeEach(() => {
    seedBoard(0);
  });
  test.afterEach(() => {
    seedBoard(E2E_SQUARES);
  });

  async function openBoard(page: Page): Promise<void> {
    await page.goto('/?stats');
    await expect(page.getByText(/^An empty/)).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.locator('canvas').first().focus();
  }

  test('it is as tall as its rows, its first cell open', async ({ page }) => {
    await openBoard(page);
    await page.keyboard.press('/');
    await page.keyboard.type('table');
    await expect(page.getByRole('button', { name: 'Table', exact: true })).toBeVisible();
    await page.keyboard.press('Enter');
    // Three rows, each a line of 20 and its space of 15
    await expect.poll(async () => (await tables(page, 0))[0]?.height).toBe(105);
    await expect(cell(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    const box = await page.locator('.grid-desk').boundingBox();
    expect(Math.abs((box?.height ?? 0) - 105)).toBeLessThanOrEqual(1);
  });

  test('its height is put right once the font is there, no step of the history', async ({
    page,
  }) => {
    await openBoard(page);
    let go = (): void => undefined;
    const gone = new Promise<void>((resolve) => {
      go = resolve;
    });
    await page.route(/\.woff2/u, async (route) => {
      await gone;
      await route.continue();
    });
    // Narrow letters, which take less room than what is guessed of them
    await paste(page, `Part\tNote\nCamera\t${'ill '.repeat(8)}`);
    await expect.poll(async () => (await tables(page, 0))[0]?.height).toBeGreaterThan(70);
    go();
    await expect.poll(async () => (await tables(page, 0))[0]?.height).toBe(70);

    // One step takes it away, and one brings it back as tall as its rows
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await tables(page, 0)).length).toBe(0);
    await page.keyboard.press('Control+Shift+z');
    await expect.poll(async () => (await tables(page, 0))[0]?.height).toBe(70);
  });
});

test('it is drawn in a screen played and in its picture', async ({ page }) => {
  const GREEN = 3;
  const { x, y } = await emptyCorner();
  const text = `${GRID_MARK}150 150;1.1=${String(GREEN)}\nPart\tPrice\nCamera\t`;
  const ids = await create(page, [
    { ...brick(x, y, 390, 844, 'Grid home', SHAPE_FRAME), clip: true, parent: null },
    { ...brick(x + 45, y + 200, 300, 70, text, SHAPE_GRID), parent: 'test-0' },
  ]);
  const home = ids.get('Grid home');
  const filled = { x: 45 + 225, y: 200 + 52 };
  const isGreen = (colour: number[]): boolean =>
    distance(colour, rgb(BRICK_FILLS[GREEN])) <= TOLERANCE;

  try {
    const answer = await fetch(`${E2E.apiUrl}/v1/bricks/${String(ids.get(text))}/links`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ press: { action: 'screen', target: home } }),
    });
    expect(answer.status).toBe(200);
    const screen = await viewAt(page, x + 195, y + 300);
    const at = onScreen(screen, x + filled.x, y + filled.y);
    await expect.poll(async () => isGreen(await colourAt(page, at))).toBe(true);

    // Its picture, from the board's own renderer
    const bar = page.getByRole('toolbar', { name: 'Grid home', exact: true });
    await page.mouse.move(at.x, at.y + 200);
    await bar.getByRole('button', { name: 'Download' }).click();
    const coming = page.waitForEvent('download');
    await page.getByRole('menuitem', { name: 'Picture', exact: true }).click();
    const path = test.info().outputPath('grid.png');
    await (await coming).saveAs(path);
    const colour = await page.evaluate(
      async ({ data, px, py }) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = [image.width, image.height];
        const context = canvas.getContext('2d');
        context?.drawImage(image, 0, 0);
        return [...(context?.getImageData(px, py, 1, 1).data ?? [])].slice(0, 3);
      },
      { data: (await readFile(path)).toString('base64'), px: filled.x, py: filled.y },
    );
    expect(isGreen(colour)).toBe(true);

    // Played in its place
    await bar.getByRole('button', { name: /^Play here/ }).click();
    await expect.poll(() => playShows(page, home)).toBe(true);
    await expect.poll(async () => isGreen(await colourAt(page, at))).toBe(true);
    await page.screenshot({ path: test.info().outputPath('played.png') });
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('it goes with its frame and its group, moved and copied', async ({ page }) => {
  const { x, y } = await emptyCorner();
  const text = `${GRID_MARK}100 100;1.1=3\nPart\tPrice\nCamera\t410`;
  const ids = await create(page, [
    { ...brick(x, y, 300, 200, 'Holds a table', SHAPE_FRAME), clip: true, parent: null },
    { ...brick(x + 50, y + 60, 200, 70, text, SHAPE_GRID), parent: 'test-0' },
    brick(x + 50, y + 300, 200, 70, text.replace('Part', 'Grouped'), SHAPE_GRID),
    brick(x + 300, y + 300, 80, 70, 'Beside it'),
  ]);
  const last = await lastBrick();
  const id = (name: string): number => ids.get(name) ?? 0;
  const at = async (of: number): Promise<Row & { parent: number | null }> => {
    const [row] = await query<Row & { parent: number | null }>(
      'SELECT id, text, shape, x, y, width, height, parent FROM brick WHERE id = ?1',
      [of],
    );
    expect(row).toBeDefined();
    return row as Row & { parent: number | null };
  };

  try {
    const screen = await viewAt(page, x + 200, y + 200);
    const point = (px: number, py: number) => onScreen(screen, x + px, y + py);
    const drag = async (from: { x: number; y: number }): Promise<void> => {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x + 20, from.y + 30, { steps: 3 });
      await page.mouse.move(from.x + 40, from.y + 60, { steps: 3 });
      await page.mouse.up();
      await savedChanges(page);
    };

    // The frame by its title, the table in it
    const inside = id(text);
    const before = await at(inside);
    const frame = await at(id('Holds a table'));
    await drag(point(30, -8));
    const moved = { frame: await at(frame.id), table: await at(inside) };
    expect(moved.frame.x).not.toBe(frame.x);
    expect(moved.table.x - before.x).toBe(moved.frame.x - frame.x);
    expect(moved.table.y - before.y).toBe(moved.frame.y - frame.y);

    // Copied with it, in the copy
    await page.keyboard.press('Control+d');
    await savedChanges(page);
    const copies = await query<Row & { parent: number | null }>(
      'SELECT id, text, shape, parent FROM brick WHERE id > ?1 ORDER BY id',
      [last],
    );
    const copy = copies.find(({ shape }) => shape === SHAPE_GRID);
    expect(copies).toHaveLength(2);
    expect(copy?.text).toBe(before.text);
    expect(copy?.parent).toBe(copies.find(({ shape }) => shape === SHAPE_FRAME)?.id);
    await page.keyboard.press('Delete');
    await savedChanges(page);

    // Grouped with the box beside it: dragged by the box, it follows; copied, both are
    const grouped = id(text.replace('Part', 'Grouped'));
    const beside = point(340, 335);
    const first = point(150, 335);
    await page.mouse.click(first.x, first.y);
    await page.keyboard.down('Shift');
    await page.mouse.click(beside.x, beside.y);
    await page.keyboard.up('Shift');
    await page.keyboard.press('Control+g');
    await savedChanges(page);
    await page.keyboard.press('Escape');
    const was = await at(grouped);
    const box = await at(id('Beside it'));
    await drag(beside);
    const now = await at(grouped);
    expect(now.x).not.toBe(was.x);
    expect(now.x - was.x).toBe((await at(box.id)).x - box.x);
    await page.keyboard.press('Control+d');
    await savedChanges(page);
    const both = await query<Row>('SELECT id, text, shape FROM brick WHERE id > ?1', [last]);
    expect(both.map(({ text: held }) => held).sort()).toEqual(['Beside it', now.text].sort());
  } finally {
    const made = await query<{ id: number }>('SELECT id FROM brick WHERE id > ?1', [last]);
    await remove(page, [...ids.values(), ...made.map((one) => one.id)]);
  }
});

test('its bar leaves the cells seen, and what is a link in a text is plain in a cell', async ({
  page,
}) => {
  await openPage(page);
  const last = await lastBrick();
  await add(page);
  const bar = page.locator('.object-bar').first();
  await page.keyboard.type('@Welcome');
  await expect(bar).not.toBeInViewport();
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await page.keyboard.type('https://example.com/a');
  await page.keyboard.press('Enter');
  await page.keyboard.type('[] done');
  await page.keyboard.press('Escape');
  const [made] = await tables(page, last);
  expect(made?.cells).toEqual(['@Welcome||', 'https://example.com/a||', '[] done||']);

  // Back once the cell is, off the cells chosen and the grips
  await expect(bar).toBeInViewport();
  const over = await bar.boundingBox();

  for (const part of ['.grid-ring', '.grid-head-column', '.grid-head-row']) {
    const box = await page.locator(part).boundingBox();
    const apart =
      !over ||
      !box ||
      over.y >= box.y + box.height ||
      over.y + over.height <= box.y ||
      over.x >= box.x + box.width ||
      over.x + over.width <= box.x;
    expect(apart, part).toBe(true);
  }
});

test('tidied up, it moves whole and keeps its size', async ({ page }) => {
  const { x, y } = await emptyCorner();
  const text = (name: string): string => `${GRID_MARK}100 60\n${name}\tPrice\nCamera\t410`;
  const ids = await create(page, [
    brick(x, y, 160, 70, text('Tidy a'), SHAPE_GRID),
    brick(x + 190, y + 14, 160, 70, text('Tidy b'), SHAPE_GRID),
    brick(x + 12, y + 110, 160, 70, text('Tidy c'), SHAPE_GRID),
    brick(x + 205, y + 98, 160, 70, 'A box beside'),
  ]);
  const read = () =>
    query<Row>(
      'SELECT id, text, x, y, width, height FROM brick WHERE id IN (SELECT value FROM json_each(?1)) ORDER BY id',
      [[...ids.values()]],
    );

  try {
    const before = await read();
    const screen = await viewAt(page, x + 180, y + 90);
    const from = onScreen(screen, x - 30, y - 30);
    const to = onScreen(screen, x + 395, y + 210);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 5 });
    await page.mouse.up();
    const inside = onScreen(screen, x + 60, y + 50);
    await page.mouse.click(inside.x, inside.y, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Tidy up' }).click();
    await expect(page.locator('[data-stat="history"]')).toHaveText('1 / 0');
    await savedChanges(page);
    const after = await read();
    const kept = ({ id, text: held, width, height }: Row) => ({ id, held, width, height });
    expect(after.map(kept)).toEqual(before.map(kept));
    expect(after[0]?.y).toBe(after[1]?.y);
    expect(after[0]?.x).toBe(after[2]?.x);
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('a remark pinned on it leaves its grips free', async ({ page }) => {
  const { x, y } = await emptyCorner();
  // Its last column at its narrowest: the grip is right under the corner a pin stands on
  const text = `${GRID_MARK}140 24\nPinned\t1\nCamera\t2`;
  const ids = await create(page, [brick(x, y, 164, 70, text, SHAPE_GRID)]);

  try {
    const screen = await viewAt(page, x + 80, y + 35);
    const first = onScreen(screen, x + 60, y + 50);
    const last = onScreen(screen, x + 152, y + 17);
    await page.keyboard.press('c');
    await page.mouse.click(first.x, first.y);
    await expect(page.getByRole('textbox', { name: 'Remark' })).toBeFocused();
    await page.keyboard.type('Which camera?');
    await page.keyboard.press('Enter');
    const pin = page.getByRole('button', { name: /^Remark: / });
    await expect(pin).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Remark', exact: true })).toHaveCount(0);

    // Its last cell chosen, not written
    await page.mouse.dblclick(last.x, last.y);
    await expect(cell(page)).toBeFocused();
    await page.keyboard.press('Escape');
    const bar = page.locator('.object-bar').first();
    await expect(bar).toBeInViewport();
    const at = await pin.boundingBox();

    for (const other of [
      page.locator('.grid-head-column'),
      page.locator('.grid-head-row'),
      page.locator('.grid-ring'),
      bar,
    ]) {
      const box = await other.boundingBox();
      const apart =
        at !== null &&
        box !== null &&
        (at.x >= box.x + box.width ||
          at.x + at.width <= box.x ||
          at.y >= box.y + box.height ||
          at.y + at.height <= box.y);
      expect(apart, `${JSON.stringify(at)} on ${JSON.stringify(box)}`).toBe(true);
    }

    await page.screenshot({ path: test.info().outputPath('pinned.png') });
  } finally {
    for (const { id } of await query<{ id: number }>('SELECT id FROM remark_text', [])) {
      await fetch(`${E2E.apiUrl}/v1/remark-texts/${String(id)}`, { method: 'DELETE' });
    }

    await remove(page, [...ids.values()]);
  }
});
