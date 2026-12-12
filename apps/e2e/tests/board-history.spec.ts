// Undo and redo as a person uses them (criteria 6 to 8 of docs/specs/undo-redo.md), with the
// real mouse and keyboard, on the board of E2E_SQUARES bricks at zoom 100 %:
// - a brick drawn, written, moved, filled and deleted, then undone five times and redone five
//   times: each state drawn at once, its brick selected, saved, seen by a second page within
//   3 s, and kept after a reload;
// - a brick filled here, moved by a second page, then undone here: the fill back, the place the
//   second page's;
// - Ctrl+Z inside an open text is the field's; once closed, one Ctrl+Z puts the text back.
// Each test works left of the board, where it is empty, and deletes the bricks it made.
import { BRICK_FILLS } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { E2E } from '../servers.js';
import { distance, query, rgb, savedChanges, TOLERANCE, viewAt } from '../support/board-view.js';
import {
  brick,
  colourAt,
  create,
  emptyCorner,
  fieldsOn,
  onScreen,
  remove,
  type Hooks,
  type Screen,
} from '../support/test-bricks.js';
import { section } from '../support/ribbon.js';

// How soon a second page shows a change, in ms
const OTHER_PAGE_MS = 3_000;

// A brick drawn by a click, in units, centred on it
const CLICK_WIDTH = 176;
const CLICK_HEIGHT = 72;

const VIOLET = 7;

interface State {
  x: number;
  y: number;
  fill: number;
  text: string;
}

interface Row extends State {
  id: number;
}

// Whether a brick is in a state: its place within a hundredth of a unit (saved as float8)
const same = (brick: State | undefined, state: State): boolean =>
  brick !== undefined &&
  Math.abs(brick.x - state.x) < 0.01 &&
  Math.abs(brick.y - state.y) < 0.01 &&
  brick.fill === state.fill &&
  brick.text === state.text;

// The bricks saved within a rectangle of the board
async function savedWithin(x: number, y: number, width: number, height: number): Promise<Row[]> {
  return query<Row>(
    `SELECT id, x, y, fill, text FROM brick
      WHERE x >= ?1 AND x < ?2 AND y >= ?3 AND y < ?4 ORDER BY id`,
    [x, x + width, y, y + height],
  );
}

// The brick selected alone, as the page holds it
async function selectedFields(page: Page): Promise<BrickFields | undefined> {
  return page.evaluate(() => {
    const hooks = window as unknown as Hooks;
    const keys = [...(hooks.__selection?.selected ?? [])];
    return keys.length === 1 ? hooks.__board?.fieldsOf(keys[0] ?? '') : undefined;
  });
}

// Whether a brick is drawn violet, read inside its bottom-right corner, clear of its text
async function violetAt(page: Page, screen: Screen, x: number, y: number): Promise<boolean> {
  const point = onScreen(screen, x + CLICK_WIDTH - 12, y + CLICK_HEIGHT - 12);
  return distance(await colourAt(page, point), rgb(BRICK_FILLS[VIOLET])) <= TOLERANCE;
}

async function secondPage(browser: Browser, page: Page, x: number, y: number) {
  const context = await browser.newContext({ baseURL: E2E.baseUrl, viewport: page.viewportSize() });
  const other = await context.newPage();
  await viewAt(other, x, y, { texts: false });
  return { other, close: () => context.close() };
}

test('undoes then redoes a brick drawn, written, moved, filled and deleted, on every page', async ({
  page,
  browser,
}) => {
  // Ten states, each awaited in the database and on the second page
  test.setTimeout(120_000);
  const corner = await emptyCorner();
  const area = { x: corner.x - 400, y: corner.y - 200, width: 800, height: 400 };
  const { other, close } = await secondPage(browser, page, corner.x + 100, corner.y);
  const screen = await viewAt(page, corner.x + 100, corner.y, { texts: false });

  // The states, from none to the brick deleted, read on the page as they are made
  const states: (State | undefined)[] = [undefined];
  const read = async (): Promise<State | undefined> => {
    const held = await selectedFields(page);
    return held && { x: held.x, y: held.y, fill: held.fill, text: held.text };
  };
  let lastId = 0;

  // The page, the database and the second page in a state
  const expectState = async (state: State | undefined): Promise<void> => {
    const held = await read();

    if (state) {
      expect(same(held, state), JSON.stringify({ held, state })).toBe(true);

      if (state.fill === VIOLET) {
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
        expect(await violetAt(page, screen, state.x, state.y)).toBe(true);
      }
    } else {
      expect(held).toBeUndefined();
    }

    await savedChanges(page);
    const rows = await savedWithin(area.x, area.y, area.width, area.height);

    if (state) {
      expect(rows).toHaveLength(1);
      expect(same(rows[0], state), JSON.stringify({ rows, state })).toBe(true);
      lastId = rows[0]?.id ?? 0;
      await expect
        .poll(async () => same(await fieldsOn(other, lastId), state), { timeout: OTHER_PAGE_MS })
        .toBe(true);
    } else {
      expect(rows).toEqual([]);

      if (lastId > 0) {
        await expect
          .poll(async () => (await fieldsOn(other, lastId)) ?? null, { timeout: OTHER_PAGE_MS })
          .toBeNull();
      }
    }
  };

  try {
    // Drawn by a click (its text left empty)
    const click = onScreen(screen, corner.x, corner.y);
    await page.keyboard.press('r');
    await page.mouse.click(click.x, click.y);
    await page.keyboard.press('Escape');
    states.push(await read());
    // Written
    await page.keyboard.press('Enter');
    await page.keyboard.type('Annulable');
    await page.keyboard.press('Escape');
    states.push(await read());
    // Moved by a drag of 200 px
    const drawn = states[1] ?? { x: 0, y: 0, fill: 0, text: '' };
    const from = onScreen(screen, drawn.x + 20, drawn.y + 20);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 200, from.y, { steps: 10 });
    await page.mouse.up();
    states.push(await read());
    // Filled
    await (await section(page, 'All fills')).getByRole('button', { name: 'Fill purple' }).click();
    states.push(await read());
    expect(states.map((state) => state?.text)).toEqual([
      undefined,
      '',
      'Annulable',
      'Annulable',
      'Annulable',
    ]);
    expect(states[3]?.x).toBeGreaterThan(drawn.x + 150);
    expect(states[4]?.fill).toBe(VIOLET);
    await expectState(states[4]);
    // Deleted
    await page.keyboard.press('Delete');
    await expectState(undefined);

    // Undone, step by step, back to nothing
    for (let step = 4; step >= 0; step -= 1) {
      await page.keyboard.press('Control+z');
      await expectState(states[step]);
    }

    // Redone, step by step
    for (let step = 1; step <= 4; step += 1) {
      await page.keyboard.press('Control+Shift+z');
      await expectState(states[step]);
    }

    // Kept after a reload
    await viewAt(page, corner.x + 100, corner.y, { texts: false });
    const rows = await savedWithin(area.x, area.y, area.width, area.height);
    expect(rows).toHaveLength(1);
    expect(same(rows[0], states[4] ?? drawn)).toBe(true);
  } finally {
    await close();
    const left = await savedWithin(area.x, area.y, area.width, area.height);
    await remove(
      page,
      left.map((row) => row.id),
    );
  }
});

test('undoes a fill, keeping the place a second page moved the brick to', async ({
  page,
  browser,
}) => {
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, CLICK_WIDTH, CLICK_HEIGHT, 'Partagée');
  const ids = await create(page, [made]);
  const id = ids.get(made.text) ?? 0;
  const { other, close } = await secondPage(browser, page, corner.x + 100, corner.y);

  try {
    const screen = await viewAt(page, corner.x + 100, corner.y, { texts: false });
    const centre = onScreen(screen, made.x + 20, made.y + 20);
    await page.mouse.click(centre.x, centre.y);
    await (await section(page, 'All fills')).getByRole('button', { name: 'Fill purple' }).click();
    await savedChanges(page);

    // The second page moves it 300 units right
    await expect.poll(async () => (await fieldsOn(other, id))?.fill).toBe(VIOLET);
    await other.evaluate(
      ([key, x]) => {
        (window as unknown as Hooks).__board?.apply([{ op: 'update', id: key, fields: { x } }]);
      },
      [id, made.x + 300],
    );
    await savedChanges(other);
    await expect
      .poll(async () => (await fieldsOn(page, id))?.x, { timeout: OTHER_PAGE_MS })
      .toBe(made.x + 300);

    // Undone here: the fill back, the place the second page's
    await page.keyboard.press('Control+z');
    expect(await fieldsOn(page, id)).toMatchObject({ fill: made.fill, x: made.x + 300 });
    await expect
      .poll(async () => await fieldsOn(other, id), { timeout: OTHER_PAGE_MS })
      .toMatchObject({ fill: made.fill, x: made.x + 300 });
  } finally {
    await close();
    await remove(page, [id]);
  }
});

test('leaves Ctrl+Z to an open text, then undoes the whole text once closed', async ({ page }) => {
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, CLICK_WIDTH, CLICK_HEIGHT, 'Avant');
  const ids = await create(page, [made]);
  const id = ids.get(made.text) ?? 0;

  try {
    const screen = await viewAt(page, corner.x + 100, corner.y, { texts: false });
    const centre = onScreen(screen, made.x + 20, made.y + 20);
    await page.mouse.dblclick(centre.x, centre.y);
    const field = page.locator('textarea.brick-text-field');
    await expect(field).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.type(' après');
    await page.keyboard.press('Control+z');

    // The field's own undo: the typing taken back, the board's history untouched
    await expect(field).not.toHaveValue('Avant après');
    expect(
      await page.evaluate(() =>
        document.querySelector('[data-stat="history"]')?.getAttribute('data-undo'),
      ),
    ).toBe('0');

    await page.keyboard.type(' ensuite');
    const typed = await field.inputValue();
    await page.keyboard.press('Escape');
    expect((await fieldsOn(page, id))?.text).toBe(typed);

    // Closed: one Ctrl+Z puts the text back as it was before it was opened
    await page.keyboard.press('Control+z');
    expect((await fieldsOn(page, id))?.text).toBe('Avant');
    await savedChanges(page);
    expect(await query<{ text: string }>('SELECT text FROM brick WHERE id = ?1', [id])).toEqual([
      { text: 'Avant' },
    ]);
  } finally {
    await remove(page, [id]);
  }
});
