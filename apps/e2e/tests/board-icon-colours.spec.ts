// The icon sets drawn in their own colours (docs/specs/icon-sets.md, acceptance criterion 2): a
// logo (PostgreSQL) and a cloud icon (AWS Lambda) placed in Ink through the page's editing API are
// drawn in their brand colours, a Lucide icon beside them in Ink; the logo in Green is drawn in
// Green alone. The pixels are read in each icon's box, at zoom 100 % left of the board. The test
// deletes what it made.
import { BRICK_COLORS, SHAPE_ICON } from '@applied/contracts/brick';
import { expect, test, type Page } from '../support/test.js';
import { distance, pixelsOf, query, rgb, viewAt } from '../support/board-view.js';
import {
  brick,
  create,
  emptyCorner,
  onScreen,
  remove,
  type Screen,
} from '../support/test-bricks.js';

// PostgreSQL's brand colour (Simple Icons) and the background of AWS's compute icons
const POSTGRES = 0x4169e1;
const AWS_COMPUTE = 0xed7100;
const SIDE = 96;

// The share of an icon's box drawn within 40 of a colour
async function shareOf(
  page: Page,
  screen: Screen,
  corner: { x: number; y: number },
  colour: number,
): Promise<number> {
  const at = onScreen(screen, corner.x, corner.y);
  const pixel = await pixelsOf(page, {
    x: Math.floor(at.x),
    y: Math.floor(at.y),
    width: SIDE,
    height: SIDE,
  });
  let near = 0;

  for (let y = 0; y < SIDE; y += 2) {
    for (let x = 0; x < SIDE; x += 2) {
      if (distance(pixel(x, y), rgb(colour)) < 40) {
        near += 1;
      }
    }
  }

  return near / (SIDE / 2) ** 2;
}

test('draws a logo and a cloud icon in their own colours in Ink, a logo in Green in Green', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const icon = (dx: number, name: string, color: number) => ({
    ...brick(corner.x + dx, corner.y, SIDE, SIDE, name, SHAPE_ICON),
    fill: 0,
    border: 0,
    color,
  });
  const places = { logo: 0, lambda: 150, lucide: 300, green: 450 };
  await create(page, [
    icon(places.logo, 'logo-postgresql', 0),
    icon(places.lambda, 'aws-lambda', 0),
    icon(places.lucide, 'database', 0),
    icon(places.green, 'logo-postgresql', 3),
  ]);
  // The icons made, on their row left of the board
  const made = (
    await query<{ id: number }>(
      'SELECT id FROM brick WHERE shape = 8 AND y = ?1 AND x >= ?2 AND x < ?3',
      [corner.y, corner.x, corner.x + 600],
    )
  ).map((row) => row.id);
  expect(made).toHaveLength(4);

  try {
    const screen = await viewAt(page, corner.x + 270, corner.y + SIDE / 2, { texts: false });
    const box = (dx: number) => ({ x: corner.x + dx, y: corner.y });

    // The logo in its brand colour, the Lambda on AWS's orange, Lucide's database in Ink
    await expect
      .poll(async () => shareOf(page, screen, box(places.logo), POSTGRES))
      .toBeGreaterThan(0.1);
    await expect
      .poll(async () => shareOf(page, screen, box(places.lambda), AWS_COMPUTE))
      .toBeGreaterThan(0.3);
    await expect
      .poll(async () => shareOf(page, screen, box(places.lucide), BRICK_COLORS[0]))
      .toBeGreaterThan(0.03);

    // The logo in Green: Green, none of its brand colour
    await expect
      .poll(async () => shareOf(page, screen, box(places.green), BRICK_COLORS[3]))
      .toBeGreaterThan(0.1);
    expect(await shareOf(page, screen, box(places.green), POSTGRES)).toBeLessThan(0.01);
  } finally {
    await remove(page, made);
  }
});
