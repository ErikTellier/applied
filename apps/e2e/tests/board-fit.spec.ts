// A brick's box fitting its text until it is sized by hand (criteria 3 to 7 and 9 of
// docs/specs/note.md), with the real mouse and keyboard, on the board of E2E_SQUARES bricks at
// zoom 100 %:
// - a new rectangle widens to a line typed, its top-left corner in place, then past 400 units
//   wraps and grows downward;
// - once resized by a handle it keeps its size as text is typed, the text cut with "…" at rest;
//   Ctrl+Z takes the resize back, and the brick follows its text again;
// - an ellipse widens to fit a long word in the rectangle inscribed in it;
// - a larger text size in the inspector fits the box of a brick that follows its text.
// Each test works left of the board, where it is empty, and deletes what it made.
import { SHAPE_ELLIPSE } from '@applied/contracts/brick';
import { expect, test, type Page } from '@playwright/test';
import { query, savedChanges, viewAt } from '../support/board-view.js';
import { onScreen, remove } from '../support/test-bricks.js';
import { emptyCorner } from '../support/test-bricks.js';
import { section } from '../support/ribbon.js';

// The widest a brick grows to fit its text (text-layout.ts, FIT_MAX_WIDTH)
const FIT_MAX_WIDTH = 400;

// The selection frame's distance from the brick, in CSS pixels, and its line's half width
const GAP_PX = 4;
const HALF_LINE_PX = 0.75;

interface Row {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  shape: number;
  hand_sized: number;
  text: string;
}

// The bricks saved whose text starts so
const savedStarting = (start: string): Promise<Row[]> =>
  query<Row>(
    `SELECT id, x, y, width, height, shape, hand_sized, text
       FROM brick WHERE substr(text, 1, length(?1)) = ?1 ORDER BY id`,
    [start],
  );

// A brick drawn with a tool's key and a click at a screen point, a text typed in it, closed
async function drawWith(page: Page, key: string, at: { x: number; y: number }, text: string) {
  await page.keyboard.press(key);
  await page.mouse.click(at.x, at.y);
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await savedChanges(page);
}

test('widens a new rectangle to its line, then wraps past 400 and grows downward', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const start = 'Payment gateway';
  const screen = await viewAt(page, corner.x, corner.y, { texts: false });

  try {
    // 176 × 72 centred on the click: its line, wider, widens it, its corner and height kept
    await drawWith(page, 'r', onScreen(screen, corner.x, corner.y), `${start} for the EU shops`);
    const [wide] = await savedStarting(start);
    expect(wide).toMatchObject({ x: corner.x - 88, y: corner.y - 36, height: 72, hand_sized: 0 });
    expect(wide?.width).toBeGreaterThan(176);
    expect(wide?.width).toBeLessThan(FIT_MAX_WIDTH);

    // More text: 400 wide, taller, its corner kept
    await page.keyboard.press('Enter');
    await page.keyboard.press('End');
    await page.keyboard.type(
      ', with cards, transfers and the refunds the support team asks for every morning, ' +
        'and the reports the accountants read at the end of each month',
    );
    await page.keyboard.press('Escape');
    await savedChanges(page);
    const [grown] = await savedStarting(start);
    expect(grown).toMatchObject({ x: corner.x - 88, y: corner.y - 36, width: FIT_MAX_WIDTH });
    expect(grown?.height).toBeGreaterThan(72);
  } finally {
    await remove(
      page,
      (await savedStarting(start)).map((row) => row.id),
    );
  }
});

test('keeps the size of a brick resized by hand, its text cut, until the resize is undone', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const start = 'Sized by hand';
  const screen = await viewAt(page, corner.x, corner.y, { texts: false });

  try {
    await drawWith(page, 'r', onScreen(screen, corner.x, corner.y), start);
    const [drawn] = await savedStarting(start);
    expect(drawn).toMatchObject({ width: 176, height: 72, hand_sized: 0 });

    // Its south-east handle dragged 40 px left and 10 down: sized by hand
    const right = onScreen(screen, corner.x + 88, corner.y + 36);
    const handle = { x: right.x + GAP_PX + HALF_LINE_PX, y: right.y + GAP_PX + HALF_LINE_PX };
    await page.mouse.move(handle.x, handle.y);
    await page.mouse.down();
    await page.mouse.move(handle.x - 40, handle.y + 10, { steps: 6 });
    await page.mouse.up();
    await savedChanges(page);
    const [resized] = await savedStarting(start);
    expect(resized).toMatchObject({ x: corner.x - 88, y: corner.y - 36, hand_sized: 1 });
    expect(resized?.width).toBeCloseTo(136, 0);
    expect(resized?.height).toBeCloseTo(82, 0);

    // A long text typed: the size kept, the text at rest ending in "…"
    await page.keyboard.press('Enter');
    await page.keyboard.press('End');
    await page.keyboard.type(' with a text far too long for the box it was given by hand');
    await page.keyboard.press('Escape');
    await savedChanges(page);
    const [written] = await savedStarting(start);
    expect(written).toMatchObject({ width: resized?.width, height: resized?.height });
    await expect(page.locator('.brick-text', { hasText: start })).toContainText('…');

    // Ctrl+Z twice: the text, then the resize, taken back; the brick follows its text again
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await savedChanges(page);
    const [undone] = await savedStarting(start);
    expect(undone).toMatchObject({ width: 176, height: 72, hand_sized: 0, text: start });
    await page.keyboard.press('Enter');
    await page.keyboard.press('End');
    await page.keyboard.type(' and now a line wider than the brick');
    await page.keyboard.press('Escape');
    await savedChanges(page);
    const [refitted] = await savedStarting(start);
    expect(refitted?.width).toBeGreaterThan(176);
  } finally {
    await remove(
      page,
      (await savedStarting(start)).map((row) => row.id),
    );
  }
});

test('widens an ellipse to fit a long word inside it', async ({ page }) => {
  const corner = await emptyCorner();
  const word = 'Anticonstitutionnellement';
  const screen = await viewAt(page, corner.x, corner.y, { texts: false });

  try {
    await drawWith(page, 'o', onScreen(screen, corner.x, corner.y), word);
    const [ellipse] = await savedStarting(word);
    expect(ellipse).toMatchObject({ shape: SHAPE_ELLIPSE, x: corner.x - 80, y: corner.y - 50 });
    expect(ellipse?.width).toBeGreaterThan(160);
    // The word whole, no "…"
    await expect(page.locator('.brick-text', { hasText: word })).not.toContainText('…');
  } finally {
    await remove(
      page,
      (await savedStarting(word)).map((row) => row.id),
    );
  }
});

test('fits a brick that follows its text to a larger text size set in the inspector', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const text = 'Contract renewal';
  const screen = await viewAt(page, corner.x, corner.y, { texts: false });

  try {
    await drawWith(page, 'r', onScreen(screen, corner.x, corner.y), text);
    const [drawn] = await savedStarting(text);
    expect(drawn?.width).toBe(176);

    // Selected, its text set to XL: wider than the line at that size
    await (
      await section(page, 'Text')
    )
      .getByRole('group', { name: /Text size/u })
      .getByRole('button', { name: 'XL' })
      .click();
    await savedChanges(page);
    const [larger] = await savedStarting(text);
    expect(larger?.width).toBeGreaterThan(176);
    expect(larger?.x).toBe(drawn?.x);
  } finally {
    await remove(
      page,
      (await savedStarting(text)).map((row) => row.id),
    );
  }
});
