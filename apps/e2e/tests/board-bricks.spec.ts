// A brick as drawn (criterion 7 of docs/specs/brick.md): on the board of E2E_SQUARES bricks, at
// zoom 100 % on a brick the database holds, its fill, its border, its rounded corners and its
// text are where expected, the pixels around it checked. The brick is one with a thick solid
// border, a coloured fill and a text, standing alone, so no other brick covers what is checked.
// And a brick drawn over another's text hides it: no glyph of the text beneath shows on it.
import { BRICK_BORDER_COLOR, BRICK_FILLS, BRICK_TEXT_COLOR } from '@applied/contracts/brick';
import { BOARD_BACKGROUND } from '@applied/contracts/chunk';
import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { E2E, E2E_SQUARES } from '../servers.js';
import { readStats, type BoardStats } from '../support/stats.js';

// The wheel's zoom: e^(0.002 × px), as board-controls.ts
const WHEEL_ZOOM_PER_PIXEL = 0.002;

// How far a colour may be from the one expected, per channel, out of 255
const TOLERANCE = 24;

// The space kept free around the brick, in units, and the margin of the picture around it
const CLEARANCE = 40;
const MARGIN_PX = 12;

// The band along a brick's top edge, within its padding: below its border, above its own text
const TOP_BAND = 12;
const BAND_TOP = 5;
const BAND_BOTTOM = 11;

interface Brick {
  x: number;
  y: number;
  width: number;
  height: number;
  fill: number;
  text: string;
}

// The rows of a query on the end-to-end board's database
async function query<T extends pg.QueryResultRow>(sql: string, params: unknown[]): Promise<T[]> {
  const client = new pg.Client({
    host: process.env['POSTGRES_HOST'],
    port: Number(process.env['POSTGRES_PORT']),
    user: process.env['POSTGRES_USER'],
    password: process.env['POSTGRES_PASSWORD'],
    database: E2E.database,
  });
  await client.connect();

  try {
    return (await client.query<T>(sql, params)).rows;
  } finally {
    await client.end();
  }
}

// The first brick with a thick solid border, a coloured fill and a text of size M or more,
// CLEARANCE units clear of every other
async function aloneBrick(): Promise<Brick> {
  const [brick] = await query<Brick>(
    `SELECT b.x::float8 AS x, b.y::float8 AS y, b.width::float8 AS width,
            b.height::float8 AS height, b.fill, b.text
       FROM public.brick b
      WHERE b.border = 2 AND NOT b.dashed AND b.fill >= 2 AND b.text_size >= 1
        AND b.width >= 160 AND b.text <> ''
        AND NOT EXISTS (
          SELECT 1 FROM public.brick o
           WHERE o.id <> b.id
             AND o.x < b.x + b.width + $1 AND o.x + o.width > b.x - $1
             AND o.y < b.y + b.height + $1 AND o.y + o.height > b.y - $1)
      ORDER BY b.id
      LIMIT 1`,
    [CLEARANCE],
  );

  if (!brick) {
    throw new Error('No brick stands alone on the board');
  }

  return brick;
}

// The first brick drawn over the line of another's text near its top edge: the text's centre
// TOP_BAND units or so below that edge, a large text, no brick drawn later over the band. The
// board fits in one chunk: a later id is a later rank
async function coveringBrick(): Promise<Brick> {
  const [brick] = await query<Brick>(
    `WITH b AS (SELECT id, x::float8 AS x, y::float8 AS y, width::float8 AS width,
                       height::float8 AS height, fill, text, text_size FROM public.brick)
     SELECT o.x, o.y, o.width, o.height, o.fill, o.text
       FROM b a JOIN b o ON o.id > a.id
      WHERE a.text <> '' AND a.text_size >= 2 AND o.width >= 120
        AND a.x + a.width / 2 BETWEEN o.x + 40 AND o.x + o.width - 40
        AND a.y + a.height / 2 BETWEEN o.y + 4 AND o.y + 10
        AND NOT EXISTS (
          SELECT 1 FROM b t
           WHERE t.id > o.id
             AND t.x < o.x + o.width AND t.x + t.width > o.x
             AND t.y < o.y + $1 AND t.y + t.height > o.y)
      ORDER BY o.id
      LIMIT 1`,
    [TOP_BAND],
  );

  if (!brick) {
    throw new Error('No brick is drawn over a text on the board');
  }

  return brick;
}

// The page at zoom 100 %, the board point (x, y) at its centre, the chunks loaded and the texts
// drawn; returns the view and the window's size
async function viewAt(
  page: Page,
  x: number,
  y: number,
): Promise<{ view: BoardStats; size: { width: number; height: number } }> {
  await page.goto('/?stats');
  await expect.poll(async () => (await readStats(page)).drawn).toBe(E2E_SQUARES);
  const size = page.viewportSize() ?? { width: 0, height: 0 };

  // To zoom 100 %, around the centre
  const fit = await readStats(page);
  await page.mouse.move(size.width / 2, size.height / 2);
  await page.mouse.wheel(0, Math.round(Math.log(fit.scale) / WHEEL_ZOOM_PER_PIXEL));
  const zoomed = await settledStats(page, fit);

  // The point dragged to the screen's centre
  await page.mouse.down();
  await page.mouse.move(
    size.width / 2 + (zoomed.centerX - x) * zoomed.scale,
    size.height / 2 + (zoomed.centerY - y) * zoomed.scale,
    { steps: 10 },
  );
  await page.mouse.up();
  const view = await settledStats(page, zoomed);
  expect(view.scale).toBeCloseTo(1, 1);
  await expect.poll(async () => (await readStats(page)).texts).toBeGreaterThan(0);

  return { view, size };
}

// The overlay's figures once a move has settled: the same on two reads past one refresh
async function settledStats(page: Page, before: BoardStats): Promise<BoardStats> {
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

// The pixels of a screen rectangle, as RGBA rows, decoded by the browser itself
async function pixelsOf(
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

      return Array.from(context.getImageData(0, 0, width, height).data);
    },
    { base64: png.toString('base64'), width: clip.width, height: clip.height },
  );

  return (x, y) => {
    const at = (Math.round(y) * clip.width + Math.round(x)) * 4;
    return data.slice(at, at + 3);
  };
}

// A colour 0xRRGGBB as [red, green, blue]
function rgb(color: number): number[] {
  return [(color >>> 16) & 0xff, (color >>> 8) & 0xff, color & 0xff];
}

// The largest difference between two colours, per channel
function distance(a: number[], b: number[]): number {
  return Math.max(...a.map((value, i) => Math.abs(value - (b[i] ?? 0))));
}

test('draws a brick at zoom 100 %: its fill, border, rounded corners and text', async ({
  page,
}) => {
  const brick = await aloneBrick();
  const { view, size } = await viewAt(page, brick.x + brick.width / 2, brick.y + brick.height / 2);

  // The picture: the brick and MARGIN_PX around it, its edges at (left, top) and (right, bottom)
  const width = brick.width * view.scale;
  const height = brick.height * view.scale;
  const clip = {
    x: Math.round(size.width / 2 + (brick.x - view.centerX) * view.scale) - MARGIN_PX,
    y: Math.round(size.height / 2 + (brick.y - view.centerY) * view.scale) - MARGIN_PX,
    width: Math.round(width) + 2 * MARGIN_PX,
    height: Math.round(height) + 2 * MARGIN_PX,
  };
  const pixel = await pixelsOf(page, clip);
  const [left, top] = [MARGIN_PX, MARGIN_PX];
  const [right, bottom] = [MARGIN_PX + width, MARGIN_PX + height];
  const middleY = (top + bottom) / 2;
  const middleX = (left + right) / 2;
  const background = rgb(BOARD_BACKGROUND);

  // Around it, the board
  expect(distance(pixel(left - 6, middleY), background)).toBeLessThanOrEqual(TOLERANCE);
  expect(distance(pixel(right + 6, middleY), background)).toBeLessThanOrEqual(TOLERANCE);
  // Its corners rounded: the very corner is the board's
  expect(distance(pixel(left + 1, top + 1), background)).toBeLessThanOrEqual(TOLERANCE);
  // The thick border (3 units), on each side
  const border = rgb(BRICK_BORDER_COLOR);
  expect(distance(pixel(left + 1.5, middleY), border)).toBeLessThanOrEqual(TOLERANCE);
  expect(distance(pixel(right - 1.5, middleY), border)).toBeLessThanOrEqual(TOLERANCE);
  expect(distance(pixel(middleX, top + 1.5), border)).toBeLessThanOrEqual(TOLERANCE);
  expect(distance(pixel(middleX, bottom - 1.5), border)).toBeLessThanOrEqual(TOLERANCE);
  // The fill, inside the border and the text's padding
  const fill = rgb(BRICK_FILLS[brick.fill] ?? 0);
  expect(distance(pixel(left + 8, middleY), fill)).toBeLessThanOrEqual(TOLERANCE);
  expect(distance(pixel(middleX, top + 6), fill)).toBeLessThanOrEqual(TOLERANCE);

  // The text, centred: dark pixels in the brick's middle, none in its padding
  const ink = rgb(BRICK_TEXT_COLOR);
  let inked = 0;

  for (let y = top + 12; y < bottom - 12; y++) {
    for (let x = left + 12; x < right - 12; x++) {
      inked += distance(pixel(x, y), ink) <= 2 * TOLERANCE ? 1 : 0;
    }
  }

  test.info().annotations.push({ type: 'brick', description: JSON.stringify(brick) });
  expect(inked).toBeGreaterThan(20);
});

test('hides the text of a brick under a brick drawn over it', async ({ page }) => {
  const brick = await coveringBrick();
  const { view, size } = await viewAt(page, brick.x + brick.width / 2, brick.y);

  // The band within the brick's padding, along its top edge, the corners left out: only its
  // fill, though the text of the brick beneath runs under it
  const clip = {
    x: Math.round(size.width / 2 + (brick.x + 16 - view.centerX) * view.scale),
    y: Math.round(size.height / 2 + (brick.y + BAND_TOP - view.centerY) * view.scale),
    width: Math.round((brick.width - 32) * view.scale),
    height: Math.round((BAND_BOTTOM - BAND_TOP) * view.scale),
  };
  const pixel = await pixelsOf(page, clip);
  const fill = rgb(BRICK_FILLS[brick.fill] ?? 0);
  let foreign = 0;

  for (let y = 0; y < clip.height; y++) {
    for (let x = 0; x < clip.width; x++) {
      foreign += distance(pixel(x, y), fill) > TOLERANCE ? 1 : 0;
    }
  }

  test.info().annotations.push({ type: 'brick', description: JSON.stringify(brick) });
  expect(foreign).toBe(0);
});
