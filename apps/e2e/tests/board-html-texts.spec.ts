// The texts drawn by the browser (criteria 5 to 7 of docs/specs/html-texts.md), on the board of
// E2E_SQUARES bricks, left of it where it is empty:
// - at 100 %, a brick's text is an element on the brick within 1 px, its lines those of the
//   layout, no text drawn by the GPU; zoomed out past the threshold, none, the GPU drawing them;
// - a brick partly covered by a later brick: its text clipped to what the brick above leaves;
// - a brick dragged: its text on it after every move; its text opened: the element gone while the
//   field shows it, back once closed.
import { expect, test, type Page } from '../support/test.js';
import { viewAt, zoomWheel } from '../support/board-view.js';
import { readStats } from '../support/stats.js';
import {
  brick,
  create,
  emptyCorner,
  fieldsOn,
  onScreen,
  remove,
  type Screen,
} from '../support/test-bricks.js';

// The zoom of a wheel with Ctrl: e^(0.002 × px), as board-controls.ts
const WHEEL_ZOOM_PER_PIXEL = 0.002;

// An element's place on the screen
async function boxOf(page: Page, id: number) {
  return page.locator(`.brick-text[data-key="#${String(id)}"]`).boundingBox();
}

// Whether a brick's text element lies on the brick, within 1 px
async function onBrick(page: Page, screen: Screen, id: number): Promise<boolean> {
  const fields = await fieldsOn(page, id);
  const box = await boxOf(page, id);

  if (!fields || !box) {
    return false;
  }

  const corner = onScreen(screen, fields.x, fields.y);
  return (
    Math.abs(box.x - corner.x) <= 1 &&
    Math.abs(box.y - corner.y) <= 1 &&
    Math.abs(box.width - fields.width * screen.view.scale) <= 1 &&
    Math.abs(box.height - fields.height * screen.view.scale) <= 1
  );
}

test('draws the texts in HTML at 100 %, and by the GPU once zoomed out', async ({ page }) => {
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, 200, 100, 'Une phrase assez longue pour deux lignes');
  const ids = await create(page, [made]);
  const id = ids.get(made.text) ?? 0;

  try {
    const screen = await viewAt(page, made.x + 100, made.y + 50);
    const element = page.locator(`.brick-text[data-key="#${String(id)}"]`);

    await expect(element).toHaveCount(1);
    expect(await onBrick(page, screen, id)).toBe(true);
    // Its lines, wrapped as the layout wraps them, in the brick's size (M, 14 units)
    const rows = await element.locator('> div').allTextContents();
    expect(rows.length).toBeGreaterThan(1);
    expect(rows.join(' ')).toBe(made.text);
    expect(await element.evaluate((node) => getComputedStyle(node).fontSize)).toBe('14px');
    await expect.poll(async () => (await readStats(page)).textsMode).toBe('html');
    const stats = await readStats(page);
    expect(stats.texts).toBe(0);
    expect(stats.htmlTexts).toBeGreaterThan(0);

    // Zoomed out to 50 %: 6 px for size S, below the threshold
    const middle = onScreen(screen, made.x + 100, made.y + 50);
    await page.mouse.move(middle.x, middle.y);
    await zoomWheel(page, Math.round(Math.log(2) / WHEEL_ZOOM_PER_PIXEL));
    await expect(page.locator('.brick-text')).toHaveCount(0);
    await expect.poll(async () => (await readStats(page)).textsMode).toBe('gpu');
    await expect.poll(async () => (await readStats(page)).texts).toBeGreaterThan(0);
  } finally {
    await remove(page, [id]);
  }
});

test('clips a text where a later brick covers it', async ({ page }) => {
  const corner = await emptyCorner();
  const below = brick(corner.x, corner.y, 200, 100, 'Dessous');
  const above = brick(corner.x + 100, corner.y + 50, 200, 100, 'Dessus');
  const ids = await create(page, [below, above]);
  const belowId = ids.get(below.text) ?? 0;
  const aboveId = ids.get(above.text) ?? 0;

  try {
    await viewAt(page, corner.x + 150, corner.y + 75);
    const clip = (id: number): Promise<string> =>
      page
        .locator(`.brick-text[data-key="#${String(id)}"]`)
        .evaluate((node) => (node as HTMLElement).style.clipPath);

    // The brick below: its top half, and the left half of its bottom half
    await expect
      .poll(() => clip(belowId))
      .toBe('path("M 0 0 H 200 V 50 H 0 Z M 0 50 H 100 V 100 H 0 Z")');
    expect(await clip(aboveId)).toBe('');
  } finally {
    await remove(page, [belowId, aboveId]);
  }
});

test('keeps a text on its brick while dragged, and gives way to the field', async ({ page }) => {
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, 200, 100, 'Suivi');
  const ids = await create(page, [made]);
  const id = ids.get(made.text) ?? 0;

  try {
    const screen = await viewAt(page, made.x + 300, made.y + 50);
    const from = onScreen(screen, made.x + 20, made.y + 20);

    // Dragged 200 px in ten moves: the text on the brick after each, at the next frame
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();

    for (let step = 1; step <= 10; step += 1) {
      await page.mouse.move(from.x + step * 20, from.y);
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
      expect(await onBrick(page, screen, id)).toBe(true);
    }

    await page.mouse.up();
    expect((await fieldsOn(page, id))?.x).toBeCloseTo(made.x + 200, 0);

    // Opened: the field shows it, the element gone; closed, back
    const centre = onScreen(screen, made.x + 300, made.y + 50);
    await page.mouse.dblclick(centre.x, centre.y);
    await expect(page.locator('textarea.brick-text-field')).toBeFocused();
    await expect(page.locator(`.brick-text[data-key="#${String(id)}"]`)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator(`.brick-text[data-key="#${String(id)}"]`)).toHaveCount(1);
    expect(await onBrick(page, screen, id)).toBe(true);
  } finally {
    await remove(page, [id]);
  }
});
