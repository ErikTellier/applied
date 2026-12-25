// The looks past the columns as a person sets them (docs/specs/inspector-looks.md, step 1), in
// Advanced, at zoom 100 % left of the board, where it is empty:
// - a fill made a gradient in its popover, its first stop moved by the arrows; drawn from blue to
//   clear, kept after a reload, one step to undo;
// - a stroke's side taken off, then the others but one;
// - the corners one by one on a frame that clips, which cut what it holds;
// - a frame faded, what it holds with it, met again after a reload;
// - a picture cropped on the board, Enter keeping it and Escape not;
// - a copy that carries them all.
// Each test deletes what it made.
import { BRICK_COLORS, BRICK_FILLS, SHAPE_FRAME } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { expect, test, type Locator, type Page } from '../support/test.js';
import {
  distance,
  isBoard,
  pressBoardCorner,
  query,
  rgb,
  savedChanges,
  TOLERANCE,
  viewAt,
} from '../support/board-view.js';
import { ask, inspector, section, typeInto } from '../support/inspector.js';
import {
  brick,
  colourAt,
  create,
  emptyCorner,
  FILL,
  onScreen,
  remove,
  type Place,
  type Screen,
} from '../support/test-bricks.js';

const styleOf = async (id: number): Promise<string> =>
  (await query<{ style_more: string }>('SELECT style_more FROM brick WHERE id = ?1', [id]))[0]
    ?.style_more ?? '';

const button = (page: Page, name: string): Locator =>
  inspector(page).getByRole('button', { name, exact: true });

// How far the colour drawn at a board point is from one
async function off(page: Page, screen: Screen, at: Place, colour: number[]): Promise<number> {
  return distance(await colourAt(page, onScreen(screen, at.x, at.y)), colour);
}

async function clickAt(page: Page, screen: Screen, at: Place): Promise<void> {
  const point = onScreen(screen, at.x, at.y);
  await page.mouse.click(point.x, point.y);
}

// Two colours mixed, `share` of the first
const mixed = (over: number[], under: number[], share: number): number[] =>
  over.map((channel, i) => channel * share + (under[i] ?? 0) * (1 - share));

const WHITE = [255, 255, 255];
const YELLOW = rgb(BRICK_FILLS[FILL]);

test('makes a fill a gradient, its stops moved by the keyboard, reloaded and undone', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const made = { ...brick(corner.x, corner.y, 200, 100, 'Gradient'), text: '' };
  const [id = 0] = (await create(page, [made])).values();
  const at = (x: number, y: number): Place => ({ x: corner.x + x, y: corner.y + y });

  try {
    let screen = await viewAt(page, corner.x + 100, corner.y + 50, { texts: false });
    await clickAt(page, screen, at(100, 50));
    await ask(page, 'Fill colour code');
    await inspector(page)
      .getByRole('button', { name: /^Fill: [0-9A-F]{6}, choose a colour$/u })
      .click();
    await page.getByRole('button', { name: 'Linear gradient', exact: true }).click();
    const stops = page.getByRole('group', { name: 'Gradient stops' });
    await expect(stops).toBeVisible();

    // Down from the fill's colour, whole, to nothing of it
    await savedChanges(page);
    expect(await styleOf(id)).toBe(`fills:l,180,0,${String(FILL)},100,100,${String(FILL)},0`);

    // Its first stop a tenth further by the arrows, the brick staying where it is
    await stops.getByRole('slider', { name: 'Stop 1', exact: true }).focus();
    await page.keyboard.press('Shift+ArrowRight');
    await savedChanges(page);
    expect(await styleOf(id)).toBe(`fills:l,180,10,${String(FILL)},100,100,${String(FILL)},0`);
    await page.keyboard.press('Escape');
    await pressBoardCorner(page);

    const drawn = async (): Promise<void> => {
      await expect.poll(() => off(page, screen, at(60, 6), YELLOW)).toBeLessThan(TOLERANCE);
      expect(await off(page, screen, at(60, 92), YELLOW)).toBeGreaterThan(TOLERANCE);
    };
    await drawn();
    screen = await viewAt(page, corner.x + 100, corner.y + 50, { texts: false });
    await drawn();
  } finally {
    await remove(page, [id]);
  }
});

test('undoes a gradient in one step', async ({ page }) => {
  const corner = await emptyCorner();
  const made = { ...brick(corner.x, corner.y, 200, 100, 'Undone'), text: '' };
  const [id = 0] = (await create(page, [made])).values();

  try {
    const screen = await viewAt(page, corner.x + 100, corner.y + 50, { texts: false });
    const low = { x: corner.x + 60, y: corner.y + 92 };
    await clickAt(page, screen, { x: corner.x + 100, y: corner.y + 50 });
    await ask(page, 'Fill colour code');
    await inspector(page)
      .getByRole('button', { name: /^Fill: [0-9A-F]{6}, choose a colour$/u })
      .click();
    await page.getByRole('button', { name: 'Radial gradient', exact: true }).click();
    await savedChanges(page);
    expect(await styleOf(id)).toMatch(/^fills:r,/);
    await page.keyboard.press('Escape');
    await pressBoardCorner(page);
    await expect.poll(() => off(page, screen, low, YELLOW)).toBeGreaterThan(TOLERANCE);
    await page.keyboard.press('Control+z');
    await expect.poll(() => off(page, screen, low, YELLOW)).toBeLessThan(TOLERANCE);
    await savedChanges(page);
    expect(await styleOf(id)).toBe('');
  } finally {
    await remove(page, [id]);
  }
});

test('takes the sides of a stroke off, and the stroke with the last', async ({ page }) => {
  const corner = await emptyCorner();
  const made: BrickFields = {
    ...brick(corner.x, corner.y, 200, 100, 'Sides'),
    text: '',
    border: 2,
  };
  const [id = 0] = (await create(page, [made])).values();

  try {
    let screen = await viewAt(page, corner.x + 100, corner.y + 50, { texts: false });
    const ink = rgb(BRICK_COLORS[0]);
    const top = { x: corner.x + 60, y: corner.y + 1.5 };
    const bottom = { x: corner.x + 60, y: corner.y + 98.5 };
    const left = { x: corner.x + 1.5, y: corner.y + 60 };
    await clickAt(page, screen, { x: corner.x + 100, y: corner.y + 50 });
    const sides = await section(page, 'Stroke sides');

    await sides.getByRole('button', { name: 'Top side', exact: true }).click();
    await pressBoardCorner(page);
    await expect.poll(() => off(page, screen, top, ink)).toBeGreaterThan(100);
    expect(await off(page, screen, bottom, ink)).toBeLessThan(60);
    expect(await off(page, screen, left, ink)).toBeLessThan(60);

    await clickAt(page, screen, { x: corner.x + 100, y: corner.y + 50 });
    await sides.getByRole('button', { name: 'Right side', exact: true }).click();
    await sides.getByRole('button', { name: 'Left side', exact: true }).click();
    await savedChanges(page);
    expect(await styleOf(id)).toBe('sides:b');
    screen = await viewAt(page, corner.x + 100, corner.y + 50, { texts: false });
    await expect.poll(() => off(page, screen, left, ink)).toBeGreaterThan(100);
    expect(await off(page, screen, bottom, ink)).toBeLessThan(60);

    await clickAt(page, screen, { x: corner.x + 100, y: corner.y + 50 });
    await sides.getByRole('button', { name: 'Bottom side', exact: true }).click();
    // No stroke, no section of it; asked for, it is back
    const stroke = inspector(page).getByRole('region', { name: 'Stroke', exact: true });
    await expect(stroke).toHaveCount(0);
    await ask(page, 'Stroke');
    await expect(stroke).toBeVisible();
  } finally {
    await remove(page, [id]);
  }
});

test('rounds the corners of a frame one by one, which cut what it holds', async ({ page }) => {
  const corner = await emptyCorner();
  const at = (x: number, y: number): Place => ({ x: corner.x + x, y: corner.y + y });
  const ids = await create(page, [
    {
      ...brick(corner.x, corner.y, 300, 200, 'Rounded', SHAPE_FRAME),
      fill: 0,
      parent: null,
      clip: true,
    },
    { ...brick(corner.x, corner.y, 300, 100, 'Held'), text: '', border: 0, parent: 'test-0' },
  ]);

  try {
    let screen = await viewAt(page, corner.x + 150, corner.y + 100, { texts: false });
    const cut = at(10, 10);
    const whole = at(292, 8);
    await expect.poll(() => off(page, screen, cut, YELLOW)).toBeLessThan(TOLERANCE);

    await clickAt(page, screen, at(150, 199.5));
    await ask(page, 'Corner radius');
    await button(page, 'Corners one by one').click();
    await typeInto(page, 'Top left corner', '60');
    await savedChanges(page);
    expect(await styleOf(ids.get('Rounded') ?? 0)).toMatch(/^corners:60,/);
    await pressBoardCorner(page);

    const isCut = async (): Promise<boolean> =>
      isBoard(await colourAt(page, onScreen(screen, cut.x, cut.y)));
    await expect.poll(isCut).toBe(true);
    expect(await off(page, screen, whole, YELLOW)).toBeLessThan(TOLERANCE);
    screen = await viewAt(page, corner.x + 150, corner.y + 100, { texts: false });
    await expect.poll(isCut).toBe(true);
    expect(await off(page, screen, whole, YELLOW)).toBeLessThan(TOLERANCE);
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('fades a frame with what it holds, and a copy of it too', async ({ page }) => {
  const corner = await emptyCorner();
  const at = (x: number, y: number): Place => ({ x: corner.x + x, y: corner.y + y });
  const ids = await create(page, [
    { ...brick(corner.x, corner.y, 300, 200, 'Faded', SHAPE_FRAME), fill: 0, parent: null },
    { ...brick(corner.x + 60, corner.y + 40, 120, 80, 'Child'), text: '', parent: 'test-0' },
  ]);
  const frame = ids.get('Faded') ?? 0;
  const made = [...ids.values()];

  try {
    let screen = await viewAt(page, corner.x + 150, corner.y + 100, { texts: false });
    const child = at(100, 70);
    await clickAt(page, screen, at(150, 199.5));
    await typeInto(page, 'Opacity', '40');
    await savedChanges(page);
    expect(await styleOf(frame)).toBe('opacity:40');
    await pressBoardCorner(page);

    // The child at 40 % over the frame, itself at 40 % over the board, close to white
    const faded = mixed(YELLOW, WHITE, 0.4);
    await expect.poll(() => off(page, screen, child, faded)).toBeLessThan(TOLERANCE);
    expect(await off(page, screen, child, YELLOW)).toBeGreaterThan(TOLERANCE);
    screen = await viewAt(page, corner.x + 150, corner.y + 100, { texts: false });
    await expect.poll(() => off(page, screen, child, faded)).toBeLessThan(TOLERANCE);

    // Duplicated, the copy says it too
    await clickAt(page, screen, at(150, 199.5));
    await page.keyboard.press('Control+d');
    await savedChanges(page);
    const copies = await query<{ id: number }>(
      "SELECT id FROM brick WHERE text = 'Faded' AND id <> ?1 AND style_more = 'opacity:40'",
      [frame],
    );
    expect(copies).toHaveLength(1);
    const held = await query<{ id: number }>('SELECT id FROM brick WHERE parent = ?1', [
      copies[0]?.id,
    ]);
    made.push(...[...copies, ...held].map((row) => row.id));
  } finally {
    await remove(page, made);
  }
});

test('crops a picture on the board, Enter keeping it and Escape not', async ({ page }) => {
  const corner = await emptyCorner();
  const made = { ...brick(corner.x, corner.y, 200, 100, 'Cropped'), text: '', fill: 0 };
  const [id = 0] = (await create(page, [made])).values();
  const at = (x: number, y: number): Place => ({ x: corner.x + x, y: corner.y + y });
  const [red, blue] = [
    [220, 40, 40],
    [40, 80, 220],
  ];

  try {
    let screen = await viewAt(page, corner.x + 100, corner.y + 50, { texts: false });
    await clickAt(page, screen, at(100, 50));
    // 400 × 200, its left half red and its right half blue
    const url = await page.evaluate(
      (colours) => {
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = [400, 200];
        const g = canvas.getContext('2d');
        colours.forEach((colour, i) => {
          if (g) {
            g.fillStyle = `rgb(${colour.join(',')})`;
            g.fillRect(i * 200, 0, 200, 200);
          }
        });
        return canvas.toDataURL('image/png');
      },
      [red, blue],
    );
    await ask(page, 'Picture as a fill');
    await page.getByLabel('Fill picture file').setInputFiles({
      name: 'halves.png',
      mimeType: 'image/png',
      buffer: Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'),
    });
    const right = at(150, 80);
    await expect.poll(() => off(page, screen, right, blue)).toBeLessThan(40);

    // Dragged by the whole picture's width, its start is as far as it goes: red everywhere
    const crop = async (): Promise<void> => {
      const from = onScreen(screen, corner.x + 100, corner.y + 50);
      await page.mouse.dblclick(from.x, from.y);
      await expect(page.locator('.crop')).toBeVisible();
      await page.mouse.wheel(0, -700);
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x + 300, from.y, { steps: 4 });
      await page.mouse.up();
    };
    await crop();
    await page.keyboard.press('Escape');
    await expect(page.locator('.crop')).toHaveCount(0);
    expect(await styleOf(id)).toBe('');

    await crop();
    await page.keyboard.press('Enter');
    await expect(page.locator('.crop')).toHaveCount(0);
    await savedChanges(page);
    expect(await styleOf(id)).toMatch(/^crop:0,\d+,\d+$/);
    await pressBoardCorner(page);
    await expect.poll(() => off(page, screen, right, red)).toBeLessThan(40);
    screen = await viewAt(page, corner.x + 100, corner.y + 50, { texts: false });
    await expect.poll(() => off(page, screen, right, red)).toBeLessThan(40);
  } finally {
    await remove(page, [id]);
  }
});
