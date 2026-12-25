// A border's colour apart from its text's, as a person meets it (docs/specs/stroke-colour.md, use
// cases 1 and 2, criteria 2 to 4), at zoom 100 % left of the board, where it is empty:
// - a button, its text set to red in the inspector: its border keeps the colour it had; its stroke
//   set to blue: its text stays red; one Ctrl+Z a change gives both back;
// - saved, read again after a reload, then after the server's bake, and drawn the same at 400 %;
// - a duplicate keeps both colours.
// Each test deletes what it made.
import { BRICK_COLORS, BRICK_TEXT_COLORS } from '@applied/contracts/brick';
import { expect, test, type Locator, type Page } from '../support/test.js';
import { shown } from '../support/inspector.js';
import {
  distance,
  pixelsOf,
  query,
  rgb,
  savedChanges,
  viewAt,
  zoomTo,
} from '../support/board-view.js';
import {
  brick,
  create,
  emptyCorner,
  onScreen,
  remove,
  type Screen,
} from '../support/test-bricks.js';

// Three of the theme's colours, their index in BRICK_COLORS
const GREY = 1;
const BLUE = 2;
const RED = 6;

// How far a pixel may be from a colour drawn over several of them: a line whole, a letter's strokes
// smoothed at their edges
const NEAR = 60;

interface Row {
  id: number;
  color: number;
  stroke_color: number | null;
}

const savedOf = (text: string): Promise<Row[]> =>
  query<Row>('SELECT id, color, stroke_color FROM brick WHERE text = ?1 ORDER BY id', [text]);

const inspectorOf = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });

// A colour chosen in a row of the inspector, its picker opened by its swatch; the board has the
// keyboard once it is chosen
async function choose(page: Page, row: 'Stroke colour' | 'Text colour', name: string) {
  const inspector = inspectorOf(page);
  await (
    await shown(
      page,
      inspector.getByRole('button', { name: new RegExp(`^${row}: .*choose a colour$`, 'u') }),
      `${row} code`,
    )
  ).click();
  await inspector
    .getByRole('group', { name: 'Colours' })
    .getByRole('button', { name: `Colour ${name}`, exact: true })
    .click();
  await savedChanges(page);
}

// How near a brick's left edge and its text come to a colour: the closest pixel of each
async function nearest(
  page: Page,
  screen: Screen,
  box: { x: number; y: number; width: number; height: number },
): Promise<{ line: (color: number) => number; text: (color: number) => number }> {
  const { scale } = screen.view;
  const closest = async (x: number, y: number, width: number, height: number) => {
    const at = onScreen(screen, x, y);
    const size = { width: Math.round(width * scale), height: Math.round(height * scale) };
    const pixel = await pixelsOf(page, { x: Math.floor(at.x), y: Math.floor(at.y), ...size });
    const all = Array.from({ length: size.width * size.height }, (_, i) =>
      pixel(i % size.width, Math.floor(i / size.width)),
    );
    return (color: number) => Math.min(...all.map((colour) => distance(colour, rgb(color))));
  };

  return {
    line: await closest(box.x - 1, box.y + box.height / 2, 6, 6),
    text: await closest(box.x + box.width / 2 - 40, box.y + box.height / 2 - 10, 80, 20),
  };
}

// The box drawn with that line and that text, and not the one in the other's colour
async function expectDrawn(
  page: Page,
  screen: Screen,
  box: { x: number; y: number; width: number; height: number },
  line: number,
  text: number,
): Promise<void> {
  await expect(async () => {
    const drawn = await nearest(page, screen, box);
    expect(drawn.line(BRICK_COLORS[line] ?? 0)).toBeLessThan(NEAR);
    expect(drawn.text(BRICK_TEXT_COLORS[text] ?? 0)).toBeLessThan(NEAR);

    if (line !== text) {
      expect(drawn.line(BRICK_COLORS[text] ?? 0)).toBeGreaterThanOrEqual(NEAR);
      expect(drawn.text(BRICK_COLORS[line] ?? 0)).toBeGreaterThanOrEqual(NEAR);
    }
  }).toPass({ timeout: 10_000 });
}

test('colours a box’s text and its border apart, kept by an undo, a reload, a bake and a zoom', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const corner = await emptyCorner();
  const button = {
    ...brick(corner.x, corner.y, 240, 80, 'WWWWWWWWWW'),
    fill: 0,
    color: BLUE,
  };
  const ids = await create(page, [button]);
  const id = ids.get(button.text) ?? 0;
  const middle = { x: corner.x + 120, y: corner.y + 40 };

  try {
    let screen = await viewAt(page, middle.x, middle.y);
    const centre = onScreen(screen, middle.x, middle.y);
    await page.mouse.click(centre.x, centre.y);

    // The text alone: the border stays blue, in its own colour from now on
    await choose(page, 'Text colour', 'Red');
    expect(await savedOf(button.text)).toEqual([{ id, color: RED, stroke_color: BLUE }]);
    await page.keyboard.press('Control+z');
    await savedChanges(page);
    expect(await savedOf(button.text)).toEqual([{ id, color: BLUE, stroke_color: null }]);
    await page.keyboard.press('Control+Shift+z');
    await savedChanges(page);
    expect(await savedOf(button.text)).toEqual([{ id, color: RED, stroke_color: BLUE }]);
    await page.keyboard.press('Escape');
    await expectDrawn(page, screen, button, BLUE, RED);

    // Read again, then once baked: no change left beside the chunks
    screen = await viewAt(page, middle.x, middle.y);
    await expectDrawn(page, screen, button, BLUE, RED);
    await expect
      .poll(async () => (await query('SELECT seq FROM brick_change', [])).length, {
        timeout: 40_000,
      })
      .toBe(0);
    screen = await viewAt(page, middle.x, middle.y);
    await expectDrawn(page, screen, button, BLUE, RED);

    // The border alone, from the baked box
    await page.mouse.click(centre.x, centre.y);
    await choose(page, 'Stroke colour', 'Grey');
    expect(await savedOf(button.text)).toEqual([{ id, color: RED, stroke_color: GREY }]);
    await page.keyboard.press('Escape');
    await expectDrawn(page, screen, button, GREY, RED);

    screen = await zoomTo(page, 400);
    await expectDrawn(page, screen, button, GREY, RED);
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('gives both colours to a duplicate', async ({ page }) => {
  const corner = await emptyCorner();
  const field = {
    ...brick(corner.x, corner.y, 240, 60, 'Champ à deux couleurs'),
    color: RED,
    strokeColor: GREY,
  };
  await create(page, [field]);

  try {
    const screen = await viewAt(page, corner.x + 120, corner.y + 30);
    const centre = onScreen(screen, corner.x + 120, corner.y + 30);
    await page.mouse.click(centre.x, centre.y);
    await page.keyboard.press('Control+d');
    await savedChanges(page);
    await expect.poll(async () => (await savedOf(field.text)).length).toBe(2);
    expect(
      (await savedOf(field.text)).map(({ color, stroke_color }) => [color, stroke_color]),
    ).toEqual([
      [RED, GREY],
      [RED, GREY],
    ]);
  } finally {
    await remove(
      page,
      (await savedOf(field.text)).map((row) => row.id),
    );
  }
});
