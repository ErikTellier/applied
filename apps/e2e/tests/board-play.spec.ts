// Playing the screens (docs/specs/variables-and-prefabs.md, step 5) with the real mouse and keyboard:
// use case 10, an order placed (Book slides the dates in, then the summary; the list scrolls under
// its fixed header; a sheet opens over the summary and closes; Back goes back; Escape closes Play and
// nothing was changed), use case 11, a drone's remote of five screens tried button by button, and
// the prefabs' share (items 33, 35 and 36): a button's copies lead to the original's screen or to
// their own, and a switch goes to On and back, the board as it was once Play closes. Last, a screen on
// another page: Play keeps the keyboard there, so its keys work and the board's do nothing.
// The links are written through the API, then read again by a page loaded afresh. The tests work
// left of the board, where it is empty, and delete what they made.
import { BRICK_FILLS, insideOrigin, SHAPE_FRAME } from '@applied/contracts/brick';
import { expect, test, type Page } from '../support/test.js';
import { ask } from '../support/inspector.js';
import {
  boardFrame,
  distance,
  query,
  rgb,
  savedChanges,
  TOLERANCE,
} from '../support/board-view.js';
import { readStats } from '../support/stats.js';
import {
  brick,
  colourAt,
  create,
  emptyCorner,
  type Hooks,
  onScreen,
  type Place,
  remove,
} from '../support/test-bricks.js';
import { E2E } from '../servers.js';

const PHONE = { width: 390, height: 800 };
const HEADER_FILL = 5;
const LIST_FILL = 2;
const END_FILL = 6;
const SHEET_FILL = 3;
// Each test plays several screens, each awaited by its pixels
const PLAYED_MS = 120_000;

interface Link {
  action: string;
  target?: number | undefined;
  transition?: string;
  duration?: number;
  variant?: Record<string, string>;
}

// An object's link on a press, written as the inspector writes it
async function link(id: number | undefined, press: Link): Promise<void> {
  const answer = await fetch(`${E2E.apiUrl}/v1/bricks/${String(id)}/links`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ press }),
  });
  expect(answer.status, await answer.clone().text()).toBe(200);
}

async function version(): Promise<unknown> {
  const answer = await fetch(`${E2E.apiUrl}/v1/board`);
  return ((await answer.json()) as { version: unknown }).version;
}

// What the API answers to a body sent, an object
async function sent(method: string, path: string, body: unknown): Promise<Record<string, unknown>> {
  const answer = await fetch(`${E2E.apiUrl}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  expect(answer.ok, await answer.clone().text()).toBe(true);
  return (await answer.json()) as Record<string, unknown>;
}

// A prefab's copy within a screen, at a board point, as the page places one; its frame's id
async function placeCopy(
  prefab: unknown,
  original: number | undefined,
  at: Place,
  parent: number | undefined,
): Promise<number> {
  const answer = await fetch(`${E2E.apiUrl}/v1/prefabs/${String(prefab)}/template`);
  const { bricks } = (await answer.json()) as {
    bricks: { source: number; fields: ReturnType<typeof brick> }[];
  };
  const root = bricks.find(({ source }) => source === original)?.fields;
  const changes = bricks.map(({ source, fields }) => ({
    op: 'create',
    ref: `copy-${String(source)}`,
    brick: {
      ...fields,
      x: fields.x - (root?.x ?? 0) + at.x,
      y: fields.y - (root?.y ?? 0) + at.y,
      parent: source === original ? parent : `copy-${String(fields.parent)}`,
    },
  }));
  const parts = Object.fromEntries(bricks.map(({ source }) => [`copy-${String(source)}`, source]));
  const saved = await sent('POST', `/v1/board/${String(await version())}/changes`, {
    changes,
    parts,
  });
  return (saved['ids'] as Record<string, number>)[`copy-${String(original)}`] ?? 0;
}

// A frame for a phone's screen, white, that clips
const phone = (x: number, y: number, text: string, layoutMore = ''): ReturnType<typeof brick> => ({
  ...brick(x, y, PHONE.width, PHONE.height, text, SHAPE_FRAME),
  fill: 0,
  clip: true,
  layoutMore,
  parent: null,
});

// A button in a screen, at a place from its corner
const button = (
  frame: Place,
  x: number,
  y: number,
  text: string,
  parent: string,
): ReturnType<typeof brick> => ({
  ...brick(frame.x + x, frame.y + y, 200, 56, text),
  parent,
});

// The page opened afresh, the frame selected, and Play started on it by its shortcut
async function play(page: Page, frame: number | undefined): Promise<void> {
  await page.goto('/?stats');
  await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);
  await expect
    .poll(() =>
      page.evaluate(
        (key) => (window as unknown as Hooks).__board?.fieldsOf(key) !== undefined,
        `#${String(frame)}`,
      ),
    )
    .toBe(true);
  await page.evaluate(
    (key) => {
      (
        window as unknown as { __selection: { selectOnly: (keys: string[]) => void } }
      ).__selection.selectOnly([key]);
    },
    `#${String(frame)}`,
  );
  await page.keyboard.press('Control+Alt+P');
  await expect(page.locator('canvas.play-layer')).toBeVisible();
}

// The screen point of a board point, as Play shows the board now
async function at(page: Page, x: number, y: number): Promise<Place> {
  return onScreen({ view: await readStats(page), size: await boardFrame(page) }, x, y);
}

// The stats are read again every 250 ms: longer than that apart, two readings alike are a view at rest
const AT_REST_MS = 300;

// Whether the view is held on this frame, its middle in the middle of the window, and at rest: as Play
// starts the panels go, and the frame is fitted again in the room they leave
async function showing(
  page: Page,
  frame: Place & { width: number; height: number },
): Promise<boolean> {
  const before = await readStats(page);
  await page.waitForTimeout(AT_REST_MS);
  const view = await readStats(page);
  return (
    view.scale === before.scale &&
    Math.abs(view.centerX - (frame.x + frame.width / 2)) < 2 &&
    Math.abs(view.centerY - (frame.y + frame.height / 2)) < 2
  );
}

async function press(page: Page, x: number, y: number): Promise<void> {
  const point = await at(page, x, y);
  await page.mouse.click(point.x, point.y);
}

async function filledWith(page: Page, x: number, y: number, fill: number): Promise<boolean> {
  const colour = await colourAt(page, await at(page, x, y));
  return distance(colour, rgb(BRICK_FILLS[fill] ?? 0)) <= TOLERANCE;
}

test('use case 10: an order placed, scrolled, a sheet opened, back, and nothing changed', async ({
  page,
}) => {
  test.setTimeout(PLAYED_MS);
  const corner = await emptyCorner();
  const home = { x: corner.x, y: corner.y, ...PHONE };
  const dates = { x: corner.x + 600, y: corner.y, ...PHONE };
  const summary = { x: corner.x + 1200, y: corner.y, ...PHONE };
  const sheet = { x: corner.x + 1800, y: corner.y, width: PHONE.width, height: 300 };
  const ids = await create(page, [
    phone(home.x, home.y, 'Play home', 'scroll:y'),
    { ...brick(home.x, home.y + 80, 390, 2000, 'Play list'), fill: LIST_FILL, parent: 'test-0' },
    { ...brick(home.x, home.y + 2080, 390, 200, 'Play end'), fill: END_FILL, parent: 'test-0' },
    {
      ...brick(home.x, home.y, 390, 80, 'Play header'),
      fill: HEADER_FILL,
      layoutMore: 'stay:fixed',
      parent: 'test-0',
    },
    { ...button(home, 95, 700, 'Play book', 'test-0'), layoutMore: 'stay:fixed' },
    phone(dates.x, dates.y, 'Play dates'),
    button(dates, 95, 400, 'Play next', 'test-5'),
    phone(summary.x, summary.y, 'Play summary'),
    button(summary, 95, 300, 'Play open sheet', 'test-7'),
    {
      ...brick(sheet.x, sheet.y, sheet.width, sheet.height, 'Play sheet', SHAPE_FRAME),
      fill: SHEET_FILL,
      parent: null,
    },
    button(sheet, 95, 100, 'Play close', 'test-9'),
  ]);
  const id = (text: string): number | undefined => ids.get(text);

  try {
    await link(id('Play book'), { action: 'screen', target: id('Play dates'), transition: 'left' });
    await link(id('Play next'), {
      action: 'screen',
      target: id('Play summary'),
      transition: 'fade',
    });
    await link(id('Play open sheet'), {
      action: 'overlay',
      target: id('Play sheet'),
      transition: 'down',
    });
    await link(id('Play close'), { action: 'close' });
    const before = await version();

    // Read again by a page loaded afresh, played from the first screen
    await play(page, id('Play home'));
    await expect.poll(() => showing(page, home)).toBe(true);
    expect(await filledWith(page, home.x + 20, home.y + 40, HEADER_FILL)).toBe(true);
    expect(await filledWith(page, home.x + 20, home.y + 600, LIST_FILL)).toBe(true);

    // The list scrolls to its end under the header, which stays
    const middle = await at(page, home.x + 195, home.y + 400);
    await page.mouse.move(middle.x, middle.y);
    await page.mouse.wheel(0, 3_000);
    await expect.poll(() => filledWith(page, home.x + 20, home.y + 690, END_FILL)).toBe(true);
    expect(await filledWith(page, home.x + 20, home.y + 40, HEADER_FILL)).toBe(true);

    // Book, then Next: the dates slide in, then the summary
    await press(page, home.x + 195, home.y + 728);
    await expect.poll(() => showing(page, dates)).toBe(true);
    await press(page, dates.x + 195, dates.y + 428);
    await expect.poll(() => showing(page, summary)).toBe(true);

    // A sheet opens over the summary, at its bottom, and closes
    await press(page, summary.x + 195, summary.y + 328);
    // Its frame drawn where Play places it, at the screen's bottom: not in the view's middle
    await expect.poll(() => filledWith(page, sheet.x + 20, sheet.y + 250, SHEET_FILL)).toBe(true);
    await press(page, sheet.x + 195, sheet.y + 128);
    await expect.poll(() => showing(page, summary)).toBe(true);

    // Back, twice: the dates, then the first screen, still scrolled to its end
    await page.keyboard.press('Backspace');
    await expect.poll(() => showing(page, dates)).toBe(true);
    await page.keyboard.press('Backspace');
    await expect.poll(() => showing(page, home)).toBe(true);
    await expect.poll(() => filledWith(page, home.x + 20, home.y + 690, END_FILL)).toBe(true);

    // Escape closes Play: the board is as it was, and nothing was saved
    await page.keyboard.press('Escape');
    await expect(page.locator('canvas.play-layer')).toHaveCount(0);
    await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
    expect(await version()).toEqual(before);
  } finally {
    await remove(page, [...ids.values()]);
  }
});

// The browser draws the texts: they are placed again on the frame that draws the scroll, though no
// brick was edited and the view did not move
test('a list scrolled: its texts move with their boxes, at each turn of the wheel', async ({
  page,
}) => {
  test.setTimeout(PLAYED_MS);
  const corner = await emptyCorner();
  const home = { x: corner.x, y: corner.y, ...PHONE };
  const ids = await create(page, [
    phone(home.x, home.y, 'Texts home', 'scroll:y'),
    ...Array.from({ length: 20 }, (_, i) => ({
      ...brick(home.x + 20, home.y + 20 + i * 100, 350, 80, `Texts row ${String(i)}`),
      parent: 'test-0',
    })),
  ]);
  const top = async (row: number): Promise<number> =>
    (
      await page
        .locator(`.brick-texts [data-key="#${String(ids.get(`Texts row ${String(row)}`))}"]`)
        .boundingBox()
    )?.y ?? NaN;

  try {
    await play(page, ids.get('Texts home'));
    await expect.poll(() => showing(page, home)).toBe(true);
    const middle = await at(page, home.x + 195, home.y + 400);
    await page.mouse.move(middle.x, middle.y);
    await expect.poll(() => top(5)).toBeGreaterThan(0);

    for (const turn of [60, 60, -60]) {
      const was = await top(5);
      await page.mouse.wheel(0, turn);
      // Soon: without it, they only caught up when something else changed the board
      await expect
        .poll(async () => Math.sign(was - (await top(5))), { timeout: 1_000 })
        .toBe(Math.sign(turn));
    }
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('use case 11: a drone remote of five screens, tried button by button', async ({ page }) => {
  test.setTimeout(PLAYED_MS);
  const corner = await emptyCorner();
  const names = ['Fly', 'Camera', 'Battery', 'Settings'];
  const home = { x: corner.x, y: corner.y, ...PHONE };
  const screens = names.map((_, i) => ({ x: corner.x + 600 * (i + 1), y: corner.y, ...PHONE }));
  const ids = await create(page, [
    phone(home.x, home.y, 'Remote'),
    ...names.map((name, i) => button(home, 95, 100 + i * 100, `Remote ${name}`, 'test-0')),
    ...screens.flatMap((screen, i) => [
      phone(screen.x, screen.y, `Remote ${String(names[i])} screen`),
      button(screen, 95, 700, `Remote ${String(names[i])} back`, `test-${String(5 + i * 2)}`),
    ]),
  ]);
  const id = (text: string): number | undefined => ids.get(text);

  try {
    for (const name of names) {
      await link(id(`Remote ${name}`), {
        action: 'screen',
        target: id(`Remote ${name} screen`),
        transition: 'right',
        duration: 100,
      });
      await link(id(`Remote ${name} back`), { action: 'back' });
    }

    await play(page, id('Remote'));
    await expect.poll(() => showing(page, home)).toBe(true);

    for (const [i, screen] of screens.entries()) {
      await press(page, home.x + 195, home.y + 128 + i * 100);
      await expect.poll(() => showing(page, screen)).toBe(true);
      await press(page, screen.x + 195, screen.y + 728);
      await expect.poll(() => showing(page, home)).toBe(true);
    }

    // A press on no link leaves the screen as it is
    await press(page, home.x + 30, home.y + 760);
    await page.waitForTimeout(300);
    expect(await showing(page, home)).toBe(true);

    // The bar's Close ends Play
    await page.mouse.move(512, 10);
    await page.getByRole('button', { name: /^Close/ }).click();
    await expect(page.locator('canvas.play-layer')).toHaveCount(0);
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('a prefab’s copies lead to their screens, and a switch goes to On in Play alone', async ({
  page,
}) => {
  test.setTimeout(PLAYED_MS);
  const OFF_FILL = 2;
  const ON_FILL = 6;
  const corner = await emptyCorner();
  const home = { x: corner.x, y: corner.y, ...PHONE };
  const dates = { x: corner.x + 600, y: corner.y, ...PHONE };
  const help = { x: corner.x + 1200, y: corner.y, ...PHONE };
  // The originals under the screens, each a frame holding its label
  const kit = (x: number, text: string, fill: number): ReturnType<typeof brick> => ({
    ...brick(corner.x + x, corner.y + 1_000, 200, 56, text, SHAPE_FRAME),
    fill,
    parent: null,
  });
  const ids = await create(page, [
    phone(home.x, home.y, 'Kit home'),
    phone(dates.x, dates.y, 'Kit dates'),
    phone(help.x, help.y, 'Kit help'),
    kit(0, 'Kit button', HEADER_FILL),
    kit(600, 'Kit switch', OFF_FILL),
  ]);
  const id = (text: string): number | undefined => ids.get(text);
  const made: number[] = [];

  try {
    // A button that goes to the dates, and a switch of two variants, each going to the other
    const button = await sent('POST', '/v1/prefabs', { bricks: [id('Kit button')] });
    const toggle = await sent('POST', '/v1/prefabs', { bricks: [id('Kit switch')] });
    const off = id('Kit switch');
    const added = await sent('POST', `/v1/prefabs/${String(toggle['prefab'])}/variants`, {
      from: off,
    });
    const on = added['original'] as number;
    made.push(on);
    await sent('PATCH', `/v1/prefabs/${String(toggle['prefab'])}`, {
      properties: ['State'],
      values: { [String(off)]: ['Off'], [String(on)]: ['On'] },
    });
    await sent('POST', `/v1/board/${String(await version())}/changes`, {
      changes: [{ op: 'update', id: on, fields: { fill: ON_FILL } }],
    });
    await link(id('Kit button'), { action: 'screen', target: id('Kit dates') });
    await link(on, { action: 'variant', variant: { State: 'Off' } });

    // Three copies in the first screen, the second button leading elsewhere
    const spots = [100, 300, 500].map((y) => ({ x: home.x + 95, y: home.y + y }));
    const [first, second, third] = spots as [Place, Place, Place];
    const screen = id('Kit home');
    const own = await placeCopy(button['prefab'], id('Kit button'), second, screen);
    const copy = await placeCopy(toggle['prefab'], off, third, screen);
    made.push(await placeCopy(button['prefab'], id('Kit button'), first, screen), own, copy);
    await link(own, { action: 'screen', target: id('Kit help') });

    // "Change a variant" chosen in the inspector on the Off's original: to On, the other one, which
    // its copy then does too
    await page.goto('/?stats');
    await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);
    await expect
      .poll(() =>
        page.evaluate(
          (key) => (window as unknown as Hooks).__board?.fieldsOf(key) !== undefined,
          `#${String(off)}`,
        ),
      )
      .toBe(true);
    await page.evaluate(
      (key) => {
        (
          window as unknown as { __selection: { selectOnly: (keys: string[]) => void } }
        ).__selection.selectOnly([key]);
      },
      `#${String(off)}`,
    );
    await ask(page, 'Link to a screen');
    const section = page.locator('section[aria-label="Link"]');
    await section
      .getByRole('button', { name: /: None$/ })
      .first()
      .click();
    await page.getByRole('menuitemradio', { name: 'Change a variant' }).click();
    await expect(section.getByRole('button', { name: 'State: On' })).toBeVisible();
    await expect
      .poll(async () => {
        const answer = await fetch(`${E2E.apiUrl}/v1/play`);
        const { links } = (await answer.json()) as {
          links: { brick: number; variant?: Record<string, string> }[];
        };
        return links.find((one) => one.brick === copy)?.variant;
      })
      .toEqual({ State: 'On' });
    const board = async (): Promise<unknown> => {
      const answer = await fetch(`${E2E.apiUrl}/v1/board`);
      return ((await answer.json()) as { seq: unknown }).seq;
    };
    const before = await board();

    // The original's screen, then the copy's own
    await play(page, screen);
    await expect.poll(() => showing(page, home)).toBe(true);
    await press(page, first.x + 180, first.y + 45);
    await expect.poll(() => showing(page, dates)).toBe(true);
    await page.keyboard.press('Backspace');
    await expect.poll(() => showing(page, home)).toBe(true);
    await press(page, second.x + 180, second.y + 45);
    await expect.poll(() => showing(page, help)).toBe(true);
    await page.keyboard.press('Backspace');
    await expect.poll(() => showing(page, home)).toBe(true);

    // The switch: On, Off, then On again, where the copy is
    const filled = (fill: number) => (): Promise<boolean> =>
      filledWith(page, third.x + 185, third.y + 45, fill);
    expect(await filled(OFF_FILL)()).toBe(true);

    for (const fill of [ON_FILL, OFF_FILL, ON_FILL]) {
      await press(page, third.x + 180, third.y + 45);
      await expect.poll(filled(fill)).toBe(true);
    }

    // Closed: Off again, on the page and on the board, and nothing was saved
    await page.keyboard.press('Escape');
    await expect(page.locator('canvas.play-layer')).toHaveCount(0);
    expect(
      await page.evaluate(
        (key) => (window as unknown as Hooks).__board?.fieldsOf(key)?.fill,
        `#${String(copy)}`,
      ),
    ).toBe(OFF_FILL);
    expect(await board()).toEqual(before);

    // Played again: from Off
    await play(page, screen);
    await expect.poll(() => showing(page, home)).toBe(true);
    await expect.poll(filled(OFF_FILL)).toBe(true);
    await page.keyboard.press('Escape');
  } finally {
    // The frame that holds the variants side by side goes with them
    const sets = await query<{ id: number }>(
      `SELECT DISTINCT parent AS id FROM brick
        WHERE id IN (SELECT value FROM json_each(?1)) AND parent IS NOT NULL`,
      [[id('Kit switch') ?? 0]],
    );
    await remove(page, [...made, ...ids.values(), ...sets.map((row) => row.id)]);
  }
});

test('a screen on another page leaves Play the keyboard: Back, Escape, and no undo under it', async ({
  page,
}) => {
  test.setTimeout(PLAYED_MS);
  const other = await sent('POST', '/v1/pages', { section: 1, title: 'Play elsewhere' });
  const origin = insideOrigin(other['region'] as number);
  const corner = await emptyCorner();
  const home = { x: corner.x, y: corner.y, ...PHONE };
  const far = { x: origin.x + 400, y: origin.y + 300, ...PHONE };
  const ids = await create(page, [
    phone(home.x, home.y, 'Pages home'),
    button(home, 95, 400, 'Pages go', 'test-0'),
    phone(far.x, far.y, 'Pages far'),
  ]);
  const id = (text: string): number | undefined => ids.get(text);
  const x = (): Promise<number | undefined> =>
    page.evaluate(
      (key) => (window as unknown as Hooks).__board?.fieldsOf(key)?.x,
      `#${String(id('Pages go'))}`,
    );

  try {
    await link(id('Pages go'), { action: 'screen', target: id('Pages far') });
    await play(page, id('Pages home'));
    await page.keyboard.press('Escape');
    await expect(page.locator('canvas.play-layer')).toHaveCount(0);

    // A change by the person, there to undo
    await page.evaluate(
      (key) => {
        (
          window as unknown as { __selection: { selectOnly: (keys: string[]) => void } }
        ).__selection.selectOnly([key]);
      },
      `#${String(id('Pages go'))}`,
    );
    await page.keyboard.press('ArrowRight');
    await expect.poll(x).not.toBe(home.x + 95);
    const moved = await x();
    await savedChanges(page);

    // Selected again before Play starts from it: under a full run's load the selection the move
    // was made with could be gone by now, and Play then has nothing to start from
    await page.evaluate(
      (key) => {
        (
          window as unknown as { __selection: { selectOnly: (keys: string[]) => void } }
        ).__selection.selectOnly([key]);
      },
      `#${String(id('Pages go'))}`,
    );
    await page.keyboard.press('Control+Alt+P');
    await expect(page.locator('canvas.play-layer')).toBeVisible();
    await expect.poll(() => showing(page, home)).toBe(true);
    await press(page, home.x + 195, home.y + 428);
    await expect.poll(() => showing(page, far)).toBe(true);

    // The board's keys do nothing under it; Alt+Left is Play's Back alone, as Backspace is
    for (const back of ['Backspace', 'Alt+ArrowLeft']) {
      await page.keyboard.press('Control+z');
      await page.keyboard.press(back);
      await expect.poll(() => showing(page, home)).toBe(true);
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(300);
      expect(await x()).toBe(moved);
      expect(await showing(page, home)).toBe(true);
      await press(page, home.x + 195, home.y + 428);
      await expect.poll(() => showing(page, far)).toBe(true);
    }

    await page.keyboard.press('Escape');
    await expect(page.locator('canvas.play-layer')).toHaveCount(0);
    expect(await x()).toBe(moved);

    // Closed, the board has its keys again, on the page Play was started from
    await page.keyboard.press('Control+z');
    await expect.poll(x).toBe(home.x + 95);
    await savedChanges(page);
  } finally {
    await remove(page, [...ids.values()]);
    await fetch(`${E2E.apiUrl}/v1/pages/${String(other['id'])}`, { method: 'DELETE' });
  }
});
