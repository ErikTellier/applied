// What the tests that look at the bricks share: the end-to-end board's file, the page brought
// to zoom 100 % on a board point, the pixels of a screen rectangle, colours compared, and the
// engine's editing API (`window.__board`, set while the stats overlay shows).
import { BOARD_BACKGROUND } from '@applied/contracts/chunk';
import type { BrickFields } from '@applied/contracts/change';
import { expect, type Page } from '@playwright/test';
import { DatabaseSync, type SQLInputValue, type SQLOutputValue } from 'node:sqlite';
import { E2E, E2E_SQUARES } from '../servers.js';
import { readStats, type BoardStats } from './stats.js';

/**
 * BoardFrame
 *
 * Usage:  the board's place in the window, in CSS pixels: its host's box. The shell is around it
 *         since docs/specs/notebook.md (title bar, ribbon, lists), so the board's centre is not
 *         the window's.
 */
export interface BoardFrame {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * boardFrame
 *
 * Args:    page: showing the board
 * Returns: the board's place in the window
 */
export async function boardFrame(page: Page): Promise<BoardFrame> {
  const box = await page.getByTestId('board-host').boundingBox();

  if (!box) {
    throw new Error('The board is not shown');
  }

  return box;
}

/**
 * pressBoardCorner
 *
 * Args:    page: showing the board
 * Purpose: a click on the board's top left corner, by the page's title, where the tests keep the
 *          board empty: what was selected or written ends, and the board has the keyboard
 */
export async function pressBoardCorner(page: Page): Promise<void> {
  const frame = await boardFrame(page);
  await page.mouse.click(frame.x + 5, frame.y + 5);

  // With nothing chosen before, a click there opens a line to write in: left, empty
  if ((await page.locator('.writing-line').count()) > 0) {
    await page.keyboard.press('Escape');
  }
}

// The zoom of a wheel with Ctrl: e^(0.002 × px), as board-controls.ts
export const WHEEL_ZOOM_PER_PIXEL = 0.002;

/**
 * zoomWheel
 *
 * Args:    page; px: wheel pixels, at least 50 either way (less is a pinch), negative zooms in
 * Purpose: the wheel turned with Ctrl held, where the pointer is: a zoom (docs/specs/selection.md,
 * Key functionality 8)
 */
export async function zoomWheel(page: Page, px: number): Promise<void> {
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, px);
  await page.keyboard.up('Control');
}

/**
 * dragView
 *
 * Args:    page; from, to: screen points; steps: the moves between them
 * Purpose: the board dragged with the middle button
 */
export async function dragView(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  steps = 10,
): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up({ button: 'middle' });
}

// The first byte of the bends stored as float64 pairs (crates/applied-contracts, arrow.rs)
const WIDE_BENDS = 8;

/** How far a colour may be from the one expected, per channel, out of 255. */
export const TOLERANCE = 24;

/**
 * query
 *
 * Args:    sql: a query in SQLite's dialect, its parameters ?1, ?2…; params: theirs (an array
 *          passed as JSON, for `IN (SELECT value FROM json_each(?n))`); database: the board's
 *          file, the end-to-end board's by default
 * Returns: its rows, `dashed` as a boolean and `bends` as numbers, as the page reads them
 */
export function query<T = Record<string, unknown>>(
  sql: string,
  params: unknown[],
  database: string = E2E.database,
): Promise<T[]> {
  // The server writes the file meanwhile (WAL): a read waits for no write, a write for at most a
  // minute
  const board = new DatabaseSync(database, { timeout: 60_000 });

  try {
    const values = params.map((value) =>
      Array.isArray(value) ? JSON.stringify(value) : (value as SQLInputValue),
    );
    const rows = board.prepare(sql).all(...values);

    return Promise.resolve(rows.map((row) => readRow(row) as T));
  } finally {
    board.close();
  }
}

// A row's columns as the tests compare them: a boolean for `dashed` (an integer in SQLite), the
// pairs of `bends` as numbers (a blob in SQLite: the byte 8 then float64 pairs since the insides,
// docs/specs/insides.md; float32 pairs before)
function readRow(row: Record<string, SQLOutputValue>): Record<string, unknown> {
  const read: Record<string, unknown> = { ...row };

  if (typeof row['dashed'] === 'number') {
    read['dashed'] = row['dashed'] !== 0;
  }

  const bends = row['bends'];

  if (bends instanceof Uint8Array) {
    const view = new DataView(bends.buffer, bends.byteOffset, bends.byteLength);
    const wide = bends.byteLength % 8 === 1 && bends[0] === WIDE_BENDS;
    read['bends'] = wide
      ? Array.from({ length: (bends.byteLength - 1) / 8 }, (_, i) =>
          view.getFloat64(1 + i * 8, true),
        )
      : Array.from({ length: bends.byteLength / 4 }, (_, i) => view.getFloat32(i * 4, true));
  }

  return read;
}

// The board has its place in the window: the inspector, whose code comes after the board, takes a part of it
// where it is remembered as shown, and the canvas has then its host's size
async function laidOut(page: Page): Promise<void> {
  if (await page.evaluate(() => localStorage.getItem('applied.panel') === 'shown')) {
    await expect(page.getByRole('complementary', { name: 'Inspector' })).toBeVisible();
  }

  await expect
    .poll(async () => {
      const [host, canvas] = [
        await boardFrame(page),
        await page.getByTestId('board-host').locator('canvas').first().boundingBox(),
      ];
      return Math.abs(host.width - (canvas?.width ?? 0)) < 1;
    })
    .toBe(true);
}

/**
 * viewAt
 *
 * Args:    page; x, y: a board point; texts: whether some text is drawn there, to wait for (an
 *          empty place has none)
 * Returns: the view and the window's size, once the page shows the board at zoom 100 %, that
 * point at its centre, its chunks loaded and, unless told otherwise, its texts drawn
 */
export async function viewAt(
  page: Page,
  x: number,
  y: number,
  { texts = true }: { texts?: boolean } = {},
): Promise<{ view: BoardStats; size: BoardFrame }> {
  await page.goto('/?stats');
  // Every chunk on the GPU (the board may hold a test's own bricks besides its E2E_SQUARES)
  await expect
    .poll(async () => {
      const stats = await readStats(page);
      return stats.chunks > 0 && stats.loadedChunks === stats.chunks && stats.drawn >= E2E_SQUARES;
    })
    .toBe(true);
  await laidOut(page);
  const size = await boardFrame(page);

  // To zoom 100 %, around the centre
  const fit = await readStats(page);
  await page.mouse.move(size.x + size.width / 2, size.y + size.height / 2);
  await zoomWheel(page, Math.round(Math.log(fit.scale) / WHEEL_ZOOM_PER_PIXEL));
  const wheeled = await settledStats(page, fit);
  // The wheel's steps land near 100 %, not on it: Ctrl+0 puts the view on it exactly, so the
  // tests' screen points fall where the board's units say, to the pixel
  let zoomed = wheeled;

  if (wheeled.scale !== 1) {
    // The board has the keyboard (a second page's canvas may not have it yet)
    await page.locator('canvas').focus();
    await page.keyboard.press('Control+Digit0');
    zoomed = await settledStats(page, wheeled);
  }

  // The point dragged to the screen's centre, when it is not there already
  const drag = {
    x: (zoomed.centerX - x) * zoomed.scale,
    y: (zoomed.centerY - y) * zoomed.scale,
  };
  let view = zoomed;

  if (Math.abs(drag.x) + Math.abs(drag.y) >= 0.5) {
    const middle = { x: size.x + size.width / 2, y: size.y + size.height / 2 };
    await dragView(page, middle, { x: middle.x + drag.x, y: middle.y + drag.y });
    view = await settledStats(page, zoomed);
  }

  expect(view.scale).toBe(1);

  if (texts) {
    // Drawn by the GPU, or by the browser (docs/specs/html-texts.md)
    await expect
      .poll(async () => {
        const stats = await readStats(page);
        return stats.texts + stats.htmlTexts;
      })
      .toBeGreaterThan(0);
  }

  return { view, size };
}

// The overlay's figures once a move has settled: the same on two reads past one refresh
export async function settledStats(page: Page, before: BoardStats): Promise<BoardStats> {
  let last = before;

  await expect
    .poll(
      async () => {
        const now = await readStats(page);
        const settled = JSON.stringify(now) === JSON.stringify(last);
        last = now;
        return settled && JSON.stringify(now) !== JSON.stringify(before);
      },
      { intervals: [300] },
    )
    .toBe(true);

  return last;
}

// The overlay's figures once they say the view wanted and no longer move: the same on two reads past
// one refresh. A fixed wait instead reads, on a busy machine, a view from before the move
async function statsOnceStill(
  page: Page,
  arrived: (stats: BoardStats) => boolean,
): Promise<BoardStats> {
  let last = await readStats(page);

  await expect
    .poll(
      async () => {
        const now = await readStats(page);
        const still = JSON.stringify(now) === JSON.stringify(last);
        last = now;
        return still && arrived(now);
      },
      { intervals: [300] },
    )
    .toBe(true);

  return last;
}

/**
 * pixelsOf
 *
 * Args:    page; clip: a screen rectangle
 * Returns: its pixels, read as [red, green, blue] at (x, y) from its top-left corner, decoded by
 * the browser itself
 */
export async function pixelsOf(
  page: Page,
  clip: { x: number; y: number; width: number; height: number },
): Promise<(x: number, y: number) => number[]> {
  const png = await page.screenshot({ clip });
  const data = await page.evaluate(
    async ({ base64, width, height }) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext('2d');

      if (!context) {
        throw new Error('No 2D context');
      }

      context.drawImage(bitmap, 0, 0, width, height);
      // Sent back as base64 rather than an array of numbers: a third of the bytes, and no number
      // to parse, which under a full run's load took seconds for a brick's pixels
      const pixels = context.getImageData(0, 0, width, height).data;
      let binary = '';

      for (let at = 0; at < pixels.length; at += 0x8000) {
        binary += String.fromCharCode(...pixels.subarray(at, at + 0x8000));
      }

      return btoa(binary);
    },
    { base64: png.toString('base64'), width: clip.width, height: clip.height },
  );
  const bytes = Buffer.from(data, 'base64');

  return (x, y) => {
    const at = (Math.round(y) * clip.width + Math.round(x)) * 4;
    return [bytes[at] ?? 0, bytes[at + 1] ?? 0, bytes[at + 2] ?? 0];
  };
}

/** A colour 0xRRGGBB as [red, green, blue]. */
export function rgb(color: number): number[] {
  return [(color >>> 16) & 0xff, (color >>> 8) & 0xff, color & 0xff];
}

/** The largest difference between two colours, per channel. */
export function distance(a: number[], b: number[]): number {
  return Math.max(...a.map((value, i) => Math.abs(value - (b[i] ?? 0))));
}

/** The board's dots (apps/web/src/board/board-grid.ts, GRID_DOT_COLOR). */
const DOT_COLOR = 0xd5d9df;

/**
 * isBoard
 *
 * Args:    colour: [red, green, blue]
 * Returns: whether it is the board's: its background, a dot of its grid, or a dot's smoothed
 * edge between the two (within TOLERANCE of the line from one colour to the other)
 */
export function isBoard(colour: number[]): boolean {
  const background = rgb(BOARD_BACKGROUND);
  const dot = rgb(DOT_COLOR);
  const step = dot.map((value, i) => value - (background[i] ?? 0));
  const along =
    step.reduce((sum, value, i) => sum + value * ((colour[i] ?? 0) - (background[i] ?? 0)), 0) /
    step.reduce((sum, value) => sum + value * value, 0);
  const t = Math.min(Math.max(along, 0), 1);

  return (
    distance(
      colour,
      background.map((value, i) => value + t * (step[i] ?? 0)),
    ) <= TOLERANCE
  );
}

/**
 * BrickUpdate
 *
 * Usage:  a change of the engine's editing API that the tests make: a brick's fields, by id.
 */
export interface BrickUpdate {
  op: 'update';
  id: number;
  fields: Partial<BrickFields>;
}

// The part of `window.__board` the tests use (apps/web/src/board/board-editor.ts)
interface Editor {
  apply(changes: BrickUpdate[]): void;
  live: number;
  pending: number;
}

/**
 * applyChanges
 *
 * Args:    page: a page opened with ?stats; changes: brick updates
 * Returns: once the frame after them is drawn: the bricks of the live layer then
 * Purpose: the changes made through the engine's editing API, as the editing steps make them
 */
export async function applyChanges(page: Page, changes: BrickUpdate[]): Promise<number> {
  return page.evaluate(async (made) => {
    const editor = (window as unknown as { __board?: Editor }).__board;

    if (!editor) {
      throw new Error('No window.__board: the page was not opened with ?stats');
    }

    editor.apply(made);
    // The frame drawn after the change, then one more for it to be on the screen
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

    return editor.live;
  }, changes);
}

/**
 * savedChanges
 *
 * Args:    page: a page opened with ?stats
 * Returns: once every change the page made is saved
 */
export async function savedChanges(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { __board?: Editor }).__board?.pending ?? -1),
    )
    .toBe(0);
}

/**
 * zoomTo
 *
 * Args:    page; percent: the zoom wanted
 * Returns: the view once set through the zoom menu's field, read back from the stats
 */
export async function zoomTo(
  page: Page,
  percent: number,
): Promise<{ view: BoardStats; size: BoardFrame }> {
  await page.getByRole('button', { name: /^Zoom \d+%, menu$/ }).click();
  const field = page.getByRole('textbox', { name: 'Zoom percentage' });
  await field.fill(String(percent));
  await field.press('Enter');
  await page.keyboard.press('Escape');
  const view = await statsOnceStill(page, ({ scale }) => Math.round(scale * 100) === percent);
  return { view, size: await boardFrame(page) };
}

/**
 * centreOn
 *
 * Args:    page; x, y: a board point
 * Returns: the view once the page is opened on that point at zoom 100 %, through the zoom menu
 * and a drag of the view (a wheel turned with Ctrl does not zoom the page at every device pixel
 * ratio)
 */
export async function centreOn(
  page: Page,
  x: number,
  y: number,
): Promise<{ view: BoardStats; size: BoardFrame }> {
  await page.goto('/?stats');
  await expect
    .poll(
      async () => {
        const stats = await readStats(page);
        return (
          stats.chunks > 0 && stats.loadedChunks === stats.chunks && stats.drawn >= E2E_SQUARES
        );
      },
      // The first opening of a run waits for every worker's browser to start beside it
      { timeout: 20_000 },
    )
    .toBe(true);
  const { view, size } = await zoomTo(page, 100);
  const middle = { x: size.x + size.width / 2, y: size.y + size.height / 2 };
  await dragView(page, middle, {
    x: middle.x + (view.centerX - x) * view.scale,
    y: middle.y + (view.centerY - y) * view.scale,
  });
  // To less than a pixel: where the mouse's moves put it
  const there = await statsOnceStill(
    page,
    ({ centerX, centerY, scale }) =>
      Math.abs(centerX - x) * scale < 1 && Math.abs(centerY - y) * scale < 1,
  );
  return { view: there, size };
}
