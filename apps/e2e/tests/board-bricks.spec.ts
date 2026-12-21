// A brick as drawn (criterion 7 of docs/specs/brick.md): on the board of E2E_SQUARES bricks, at
// zoom 100 % on a brick the database holds, its fill, its border, its rounded corners and its
// text are where expected, the pixels around it checked. The brick is one with a thick solid
// border, a coloured fill and a text, standing alone, so no other brick covers what is checked.
// And a brick drawn over another's text hides it: no glyph of the text beneath shows on it (both
// made by the test, left of the board).
import { BRICK_BORDER_COLOR, BRICK_FILLS, BRICK_TEXT_COLOR } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { expect, test, type Page } from '../support/test.js';
import {
  distance,
  isBoard,
  pixelsOf,
  query,
  rgb,
  TOLERANCE,
  viewAt,
} from '../support/board-view.js';
import { brick as made, create, emptyCorner, remove } from '../support/test-bricks.js';

// The space kept free around the brick, in units, and the margin of the picture around it
const CLEARANCE = 40;
const MARGIN_PX = 12;

// The band along a brick's top edge, within its padding: below its border, above its own text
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

// The first brick with a thick solid border, a coloured fill, its lines in Ink and a text of size
// M to XL, centred, CLEARANCE units clear of every other
async function aloneBrick(): Promise<Brick> {
  const [brick] = await query<Brick>(
    `SELECT b.x, b.y, b.width,
            b.height, b.fill, b.text
       FROM brick b
      WHERE b.border = 2 AND NOT b.dashed AND b.fill >= 2 AND b.text_size BETWEEN 1 AND 3
        AND b.shape = 0 AND b.color = 0 AND b.align = 0
        AND b.width >= 160 AND b.text <> ''
        AND NOT EXISTS (
          SELECT 1 FROM brick o
           WHERE o.id <> b.id
             AND o.x < b.x + b.width + ?1 AND o.x + o.width > b.x - ?1
             AND o.y < b.y + b.height + ?1 AND o.y + o.height > b.y - ?1)
      ORDER BY b.id
      LIMIT 1`,
    [CLEARANCE],
  );

  if (!brick) {
    throw new Error('No brick stands alone on the board');
  }

  return brick;
}

test('draws a brick at zoom 100 %: its fill, border, rounded corners and text', async ({
  page,
}) => {
  const brick = await aloneBrick();
  const { view, size } = await viewAt(page, brick.x + brick.width / 2, brick.y + brick.height / 2);

  // The picture: the brick and MARGIN_PX around it, its edges at (left, top) and (right, bottom)
  const width = brick.width * view.scale;
  const height = brick.height * view.scale;
  // Its edges where they fall on the screen, between pixels when the brick lies at a fraction
  const screenLeft = size.x + size.width / 2 + (brick.x - view.centerX) * view.scale;
  const screenTop = size.y + size.height / 2 + (brick.y - view.centerY) * view.scale;
  const clip = {
    x: Math.round(screenLeft) - MARGIN_PX,
    y: Math.round(screenTop) - MARGIN_PX,
    width: Math.round(width) + 2 * MARGIN_PX,
    height: Math.round(height) + 2 * MARGIN_PX,
  };
  const pixel = await pixelsOf(page, clip);
  const [left, top] = [screenLeft - clip.x, screenTop - clip.y];
  const [right, bottom] = [MARGIN_PX + width, MARGIN_PX + height];
  const middleY = (top + bottom) / 2;
  const middleX = (left + right) / 2;

  // Around it, the board
  expect(isBoard(pixel(left - 6, middleY))).toBe(true);
  expect(isBoard(pixel(right + 6, middleY))).toBe(true);
  // Its corners rounded: the very corner is the board's
  expect(isBoard(pixel(left + 1, top + 1))).toBe(true);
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
  // A brick with a large text, and a rectangle made after it (drawn over it) whose top band
  // runs across the line of that text
  const corner = await emptyCorner();
  const under = { ...made(corner.x, corner.y, 300, 100, 'Texte recouvert'), textSize: 2 };
  const brick = { ...made(corner.x + 50, corner.y + 43, 200, 120, 'Brique dessus'), fill: 2 };
  const ids = await create(page, [under]);
  const over = await create(page, [brick]);

  try {
    await coverBand(page, brick);
  } finally {
    await remove(page, [...ids.values(), ...over.values()]);
  }
});

// The band within the brick's padding, along its top edge, the corners left out: only its fill,
// though the text of the brick beneath runs under it
async function coverBand(page: Page, brick: BrickFields): Promise<void> {
  const { view, size } = await viewAt(page, brick.x + brick.width / 2, brick.y);

  const clip = {
    x: Math.round(size.x + size.width / 2 + (brick.x + 16 - view.centerX) * view.scale),
    y: Math.round(size.y + size.height / 2 + (brick.y + BAND_TOP - view.centerY) * view.scale),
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
}
