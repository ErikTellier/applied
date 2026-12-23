// Simplified and Advanced as a person meets them (docs/specs/layers-and-modes.md, items 1 to 7),
// with the real mouse and keyboard: a browser that never chose starts in Simplified, a note's
// colour is one press away there, the switch and Ctrl+Shift+A show every setting and back, the last
// line counts what is set in Advanced alone, and the mode holds after a reload.
// The other specs run in Advanced (playwright.config.ts).
import { expect, test } from '../support/test.js';
import { viewAt } from '../support/board-view.js';
import { inspector, typeInto } from '../support/inspector.js';
import { brick, create, emptyCorner, fieldsOn, onScreen, remove } from '../support/test-bricks.js';

// A person who never chose a mode
test.use({ storageState: { cookies: [], origins: [] } });

test('starts in Simplified, goes to Advanced and back, remembered', async ({ page }) => {
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, 176, 72, 'Simplified then Advanced');
  const ids = [...(await create(page, [made])).values()];
  const id = ids[0] ?? 0;

  try {
    const screen = await viewAt(page, made.x + 88, made.y + 36);
    const centre = onScreen(screen, made.x + 88, made.y + 36);
    await page.mouse.click(centre.x, centre.y);
    const panel = inspector(page);
    const layout = panel.getByRole('region', { name: 'Layout' });
    const mode = panel.getByRole('button', { name: 'Advanced mode (Ctrl+Shift+A)' });
    await expect(panel.getByRole('region', { name: 'Fill' })).toBeVisible();
    await expect(layout).toHaveCount(0);
    await expect(mode).toHaveAttribute('aria-pressed', 'false');

    // One press, one colour
    await panel.getByRole('button', { name: 'Fill purple' }).click();
    await expect.poll(async () => (await fieldsOn(page, id))?.fill).not.toBe(made.fill);

    // Advanced by the switch: an angle set there, counted back in Simplified
    await mode.click();
    await expect(layout).toBeVisible();
    await typeInto(page, 'Angle', '15');
    await page.locator('canvas').focus();
    await page.keyboard.press('Control+Shift+a');
    await expect(layout).toHaveCount(0);
    const line = panel.getByRole('button', { name: '1 advanced setting in use' });
    await expect(line).toBeVisible();

    // The line opens Advanced, which holds after a reload
    await line.click();
    await expect(layout).toBeVisible();
    await page.reload();
    await expect(panel.getByRole('region', { name: 'Text styles' })).toBeVisible();
    await expect(mode).toHaveAttribute('aria-pressed', 'true');
  } finally {
    await remove(page, ids);
  }
});

test('keeps Play, its key and its links for Advanced', async ({ page }) => {
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, 176, 72, 'No prototype here');
  const ids = [...(await create(page, [made])).values()];

  try {
    const screen = await viewAt(page, made.x + 88, made.y + 36);
    const centre = onScreen(screen, made.x + 88, made.y + 36);
    const panel = inspector(page);
    const play = page.getByRole('button', { name: 'Play (Ctrl+Alt+P)' });
    const handle = page.locator('.play-handle');
    const link = panel.getByRole('region', { name: 'Link' });

    // A plain whiteboard: the brick selected, nothing of Play
    await page.mouse.click(centre.x, centre.y);
    await expect(panel.getByRole('region', { name: 'Fill' })).toBeVisible();
    await expect(play).toHaveCount(0);
    await expect(handle).toHaveCount(0);
    await expect(link).toHaveCount(0);
    // But its key says where it is
    await page.keyboard.press('Control+Alt+P');
    await expect(page.getByText('Play is in Advanced: press Ctrl+Shift+A first.')).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.locator('canvas.play-layer')).toHaveCount(0);

    // Advanced: the button beside the switch, the handle and the Link section
    await page.keyboard.press('Control+Shift+a');
    await expect(panel.getByRole('button', { name: 'Play (Ctrl+Alt+P)' })).toBeVisible();
    await expect(play).toHaveCount(1);
    await expect(handle).toHaveCount(1);
    await expect(link).toBeVisible();

    // The inspector hidden: the button is at the end of the top bar meanwhile
    await page.keyboard.press('Control+i');
    await expect(panel).toHaveCount(0);
    await expect(play).toHaveCount(1);
    await page.keyboard.press('Control+i');

    // Back in Simplified, the handle goes at once
    await page.keyboard.press('Control+Shift+a');
    await expect(handle).toHaveCount(0);
    await expect(play).toHaveCount(0);
  } finally {
    await remove(page, ids);
  }
});
