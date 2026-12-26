// The zoom menu as a person uses it (criteria 1 to 7 of docs/specs/zoom-menu.md, at the board's
// top right as docs/specs/whiteboard-shell.md, item 7, places it), with the real mouse and
// keyboard, on the board of E2E_SQUARES bricks:
// - the percent at its place; the menu opened, − and + keeping it open, a percent typed, Escape and
//   a press on the board closing it;
// - a brick selected, the view moved away, "Zoom to selection" bringing it to the middle;
// - Ctrl+0 back to 100%, Ctrl+\ hiding the top bar, the dock, the page tree and the inspector
//   and showing them again.
// The view is read from the stats overlay (`?stats`), which refreshes every 250 ms.
import { expect, test, type Page } from '../support/test.js';
import { dragView, viewAt, zoomWheel } from '../support/board-view.js';
import { brick, create, emptyCorner, onScreen, remove } from '../support/test-bricks.js';
import { readStats } from '../support/stats.js';

// The zoom read from the stats, in percent, rounded as the pill shows it
async function percent(page: Page): Promise<number> {
  return Math.round((await readStats(page)).scale * 100);
}

const pill = (page: Page) => page.getByRole('button', { name: /^Zoom \d+%, menu$/ });

test('opens the menu from the pill: − and + keep it open, a percent typed sets the zoom', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const screen = await viewAt(page, corner.x, corner.y, { texts: false });

  // At its place, the end of the top bar (one-simple-app.md, item 2), reading the zoom
  const box = await pill(page).boundingBox();
  const right = screen.size.x + screen.size.width - (box?.x ?? 0) - (box?.width ?? 0);
  expect(right).toBeGreaterThanOrEqual(0);
  expect(right).toBeLessThan(60);
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(screen.size.y);
  await expect(pill(page)).toHaveText('100%');

  await pill(page).click();
  const menu = page.getByRole('menu', { name: 'Zoom' });
  await expect(menu).toBeVisible();
  await expect(pill(page)).toHaveAttribute('aria-expanded', 'true');

  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect.poll(() => percent(page)).toBe(125);
  await expect(pill(page)).toHaveText('125%');
  await page.getByRole('button', { name: 'Zoom out' }).click();
  await expect.poll(() => percent(page)).toBe(100);
  await expect(menu).toBeVisible();

  const field = page.getByRole('textbox', { name: 'Zoom percentage' });
  // Reached by the keyboard (the menu's focus on "Hand", Up twice: +, then the field), all its
  // text selected, so what is typed replaces the percent
  await page.getByRole('menuitemcheckbox', { name: /Hand/ }).focus();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(field).toBeFocused();
  await page.keyboard.type('250');
  await page.keyboard.press('Enter');
  await expect.poll(() => percent(page)).toBe(250);
  await expect(field).toHaveValue('250%');
  await expect(menu).toBeVisible();

  // Escape closes it, the focus back on the pill
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(pill(page)).toBeFocused();

  // A press on the board closes it too
  await pill(page).click();
  await expect(menu).toBeVisible();
  await page.mouse.click(screen.size.x + screen.size.width / 2, screen.size.height / 3);
  await expect(menu).toBeHidden();

  // "Zoom to fit" from the menu: the whole board, the menu closed
  await pill(page).click();
  await page.getByRole('menuitem', { name: /Zoom to fit/ }).click();
  await expect(menu).toBeHidden();
  await expect.poll(() => percent(page)).toBeLessThan(250);
});

test('brings the selected brick to the middle with "Zoom to selection"', async ({ page }) => {
  const corner = await emptyCorner();
  const shown = brick(corner.x, corner.y, 200, 100, 'Zoom sélection');
  const ids = await create(page, [shown]);
  const id = ids.get(shown.text) ?? 0;

  try {
    const screen = await viewAt(page, corner.x + 100, corner.y + 50, { texts: false });

    // Nothing selected: the item is inert
    await pill(page).click();
    await expect(page.getByRole('menuitem', { name: /Zoom to selection/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await page.keyboard.press('Escape');

    // Selected, then the view moved 600 px away
    const middle = onScreen(screen, shown.x + 100, shown.y + 50);
    await page.mouse.click(middle.x, middle.y);
    const centre = {
      x: screen.size.x + screen.size.width / 2,
      y: screen.size.y + screen.size.height / 2,
    };
    await dragView(page, centre, { x: centre.x - 600, y: centre.y - 300 });
    await expect.poll(async () => (await readStats(page)).centerX).toBeGreaterThan(shown.x + 400);

    await pill(page).click();
    await page.getByRole('menuitem', { name: /Zoom to selection/ }).click();
    await expect(page.getByRole('menu')).toBeHidden();

    // Centred on the brick, as large as it fits with 48 px around, at most 400 %
    const fit = Math.min(
      (screen.size.width - 96) / shown.width,
      (screen.size.height - 96) / shown.height,
      4,
    );
    await expect
      .poll(async () => {
        const stats = await readStats(page);
        return [
          Math.round(stats.centerX),
          Math.round(stats.centerY),
          Math.round(stats.scale * 100),
        ];
      })
      .toEqual([shown.x + 100, shown.y + 50, Math.round(fit * 100)]);

    // Shift+2 does the same once the view moved again
    await dragView(page, centre, { x: centre.x + 300, y: centre.y });
    await page.keyboard.press('Shift+Digit2');
    await expect.poll(async () => Math.round((await readStats(page)).centerX)).toBe(shown.x + 100);
  } finally {
    await remove(page, [id]);
  }
});

test('comes back to 100 % with Ctrl+0, hides and shows the interface with Ctrl+\\', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const screen = await viewAt(page, corner.x, corner.y, { texts: false });

  await page.mouse.move(
    screen.size.x + screen.size.width / 2,
    screen.size.y + screen.size.height / 2,
  );
  await zoomWheel(page, -400);
  await expect.poll(() => percent(page)).toBeGreaterThan(100);
  await page.keyboard.press('Control+Digit0');
  await expect.poll(() => percent(page)).toBe(100);

  const shell = [
    page.locator('.top-bar'),
    page.getByRole('toolbar', { name: 'Tools' }),
    page.getByRole('navigation', { name: 'Notebook' }),
    page.getByRole('complementary', { name: 'Inspector' }),
  ];
  for (const part of shell) {
    await expect(part).toBeVisible();
  }
  await page.keyboard.press('Control+Backslash');
  for (const part of shell) {
    await expect(part).toBeHidden();
  }
  await expect(pill(page)).toBeVisible();

  // The menu says it, and shows them again
  await pill(page).click();
  await page.getByRole('menuitem', { name: /Show interface/ }).click();
  for (const part of shell) {
    await expect(part).toBeVisible();
  }
});
