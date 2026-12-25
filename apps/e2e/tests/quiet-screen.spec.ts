// The quiet screen as a person first finds it (docs/specs/one-simple-app.md, items 1 to 8), with the real mouse
// and keyboard: the panel closed, one bar at the top, six tools, the bar beside what is chosen on each kind of
// page; a colour tried and given back with nothing sent; the panel opened, a setting added by its name, the panel
// remembered; what is to check listed by the search.
// The other specs run with the panel open (playwright.config.ts).
import { SHAPE_FRAME } from '@applied/contracts/brick';
import type { Page } from '@playwright/test';
import { E2E } from '../servers.js';
import { call, reset } from '../support/agents.js';
import { boardFrame, query, savedChanges, viewAt } from '../support/board-view.js';
import { ask, inspector } from '../support/inspector.js';
import { readStats } from '../support/stats.js';
import { brick, create, emptyCorner, fieldsOn, onScreen, remove } from '../support/test-bricks.js';
import { expect, test } from '../support/test.js';
import { tree } from '../support/tree.js';

// A person who opens the app for the first time
test.use({ storageState: { cookies: [], origins: [] } });

const bar = (page: Page) => page.getByRole('toolbar', { name: 'This object' });
const dock = (page: Page) => page.getByRole('toolbar', { name: 'Tools' });

test('shows one bar at the top, six tools, and nothing else', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('canvas').first()).toBeVisible();
  await expect(inspector(page)).toHaveCount(0);
  await expect(bar(page)).toHaveCount(0);
  await expect(dock(page).getByRole('button')).toHaveCount(6);

  for (const gone of [/^Advanced/u, /^Play/u, /^Forward/u, /^Redo/u, /to check/iu]) {
    await expect(page.getByRole('button', { name: gone })).toHaveCount(0);
  }

  // The others behind the plus, found by a word, and still on their keys
  await page.locator('canvas').first().focus();
  await page.keyboard.press('/');
  const others = page.getByRole('dialog', { name: 'Everything else' });
  await expect(others.getByRole('button', { name: 'Frame', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(others).toHaveCount(0);
  await page.keyboard.press('f');
  await expect(dock(page).getByRole('button', { name: 'Everything else (/)' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('tries a colour from the bar beside the object, then sets it in one step', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, 176, 72, 'Tried then set');
  const ids = [...(await create(page, [made])).values()];
  const id = ids[0] ?? 0;
  const fill = async () => (await fieldsOn(page, id))?.fill;

  try {
    const screen = await viewAt(page, made.x + 88, made.y + 36);
    const centre = onScreen(screen, made.x + 88, made.y + 36);
    await page.mouse.click(centre.x, centre.y);
    await expect(bar(page).getByRole('button')).toHaveCount(6);
    await bar(page).getByRole('button', { name: 'Fill' }).click();

    const sent: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().includes('/changes')) {
        sent.push(request.url());
      }
    });
    const purple = page.getByRole('button', { name: 'Fill purple' });
    await purple.hover();
    await expect.poll(fill).not.toBe(made.fill);
    await page.mouse.move(centre.x + 400, centre.y - 200);
    await expect.poll(fill).toBe(made.fill);
    // Past the time a change waits before it is sent
    await page.waitForTimeout(1_000);
    expect(sent).toEqual([]);

    await purple.click();
    await expect.poll(fill).not.toBe(made.fill);
    await expect.poll(() => sent.length).toBe(1);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+z');
    await expect.poll(fill).toBe(made.fill);
  } finally {
    await remove(page, ids);
  }
});

test('opens the panel by its key, adds a setting by a word, and keeps the panel', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, 176, 72, 'One more setting');
  const ids = [...(await create(page, [made])).values()];

  try {
    const screen = await viewAt(page, made.x + 88, made.y + 36);
    const centre = onScreen(screen, made.x + 88, made.y + 36);
    await page.mouse.click(centre.x, centre.y);
    await bar(page).getByRole('button', { name: 'All its settings (Ctrl+I)' }).click();
    const panel = inspector(page);
    await expect(panel.getByRole('region', { name: 'Fill' })).toBeVisible();
    await expect(bar(page)).toHaveCount(0);

    // Not one everyone uses: shown once asked, by another word for it, the keyboard in it
    const angle = panel.getByRole('textbox', { name: 'Angle', exact: true });
    await expect(angle).toHaveCount(0);
    await ask(page, 'rotate');
    await expect(angle).toBeFocused();
    await page.keyboard.type('15');
    await page.keyboard.press('Enter');

    // Set, it is shown from then on; the panel is open again after a reload
    await savedChanges(page);
    await viewAt(page, made.x + 88, made.y + 36);
    await expect(panel).toBeVisible();
    // Measured once the panel has taken its place: the board is narrower then
    const again = { view: await readStats(page), size: await boardFrame(page) };
    const there = onScreen(again, made.x + 88, made.y + 36);
    await page.mouse.click(there.x, there.y);
    await expect(angle).toHaveValue(/15/u);
    await page.keyboard.press('Control+i');
    await expect(panel).toHaveCount(0);
    await page.reload();
    await expect(page.locator('canvas').first()).toBeVisible();
    await expect(panel).toHaveCount(0);
  } finally {
    await remove(page, ids);
  }
});

test('keeps the setting asked for while the object just drawn is being saved', async ({ page }) => {
  const corner = await emptyCorner();
  const screen = await viewAt(page, corner.x, corner.y, { texts: false });
  const from = onScreen(screen, corner.x - 60, corner.y - 40);
  const made = () => query<{ id: number }>("SELECT id FROM brick WHERE text = 'Just drawn'", []);
  let save = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    save = resolve;
  });

  try {
    await page.keyboard.press('Control+i');
    await expect(inspector(page)).toBeVisible();
    await page.route('**/changes', async (route) => {
      await held;
      await route.continue();
    });
    await page.locator('canvas').first().focus();
    await page.keyboard.press('r');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 120, from.y + 80, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.type('Just drawn');
    await page.keyboard.press('Escape');
    const angle = inspector(page).getByRole('textbox', { name: 'Angle', exact: true });
    await expect(inspector(page).getByRole('region', { name: 'Fill' })).toBeVisible();
    await ask(page, 'rotate');
    await expect(angle).toBeFocused();
    save();
    await savedChanges(page);
    expect(await made()).toHaveLength(1);
    // Its id is the board's own once it is read again from there
    await expect
      .poll(() =>
        page.evaluate(() => (window as unknown as { __board: { live: number } }).__board.live),
      )
      .toBe(0);
    await expect(angle).toBeVisible();
  } finally {
    await remove(
      page,
      (await made()).map(({ id }) => id),
    );
  }
});

test('finds a setting of what is chosen by Ctrl+K, the panel opened on it', async ({ page }) => {
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, 176, 72, 'By its name');
  const ids = [...(await create(page, [made])).values()];

  try {
    const screen = await viewAt(page, made.x + 88, made.y + 36);
    const centre = onScreen(screen, made.x + 88, made.y + 36);
    await page.mouse.click(centre.x, centre.y);
    await expect(bar(page)).toBeInViewport();
    await page.keyboard.press('Control+k');
    await page.keyboard.type('rotate');
    const found = page.getByRole('group', { name: 'Settings' }).getByRole('option');
    await expect(found).toHaveText('Angle');
    await page.keyboard.press('Enter');
    await expect(inspector(page).getByRole('textbox', { name: 'Angle' })).toBeFocused();
  } finally {
    await remove(page, ids);
  }
});

test('keeps the bar of a screen chosen and its own apart, one under the other', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const phone = (y: number, text: string) => ({
    ...brick(corner.x, y, 390, 844, text, SHAPE_FRAME),
    clip: true,
    parent: null,
  });
  // The second right under the first, where the first's bar would go
  const ids = [
    ...(
      await create(page, [phone(corner.y, 'Above'), phone(corner.y + 844 + 80, 'Below')])
    ).values(),
  ];

  try {
    const screen = await viewAt(page, corner.x + 195, corner.y + 100);
    const name = onScreen(screen, corner.x + 20, corner.y - 12);
    await page.mouse.click(name.x, name.y);

    // At its top, then down to its end, where the other's bar is
    for (const down of [0, 744]) {
      await page.mouse.wheel(0, down);
      await page.waitForTimeout(500);
      await expect(bar(page)).toBeInViewport();
      await expect(page.locator('.screen-bar')).toHaveCount(down === 0 ? 1 : 2);
      const own = await bar(page).boundingBox();

      for (const other of await page.locator('.screen-bar').all()) {
        const box = await other.boundingBox();
        const apart =
          !own ||
          !box ||
          box.y + box.height <= own.y ||
          own.y + own.height <= box.y ||
          box.x + box.width <= own.x ||
          own.x + own.width <= box.x;
        expect(apart).toBe(true);
      }
    }

    // Playing, or a line being written: no bar of the object
    await page.keyboard.press('Control+Alt+p');
    await expect(page.locator('canvas.play-layer')).toBeVisible();
    await expect(bar(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(bar(page)).toBeInViewport();
  } finally {
    await remove(page, ids);
  }
});

test.describe('the other kinds of page', () => {
  test.beforeEach(reset);
  test.afterEach(reset);

  test('a database page has its tools, its bar, and what is to check in the search', async ({
    page,
  }) => {
    await fetch(`${E2E.apiUrl}/v1/agents`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'write' }),
    });
    const id = Number(
      (await call('create_page', { title: 'Shop', kind: 'database' })).value['page'],
    );
    const columns = [{ name: 'id', type: 'uuid', key: true }, { name: 'label' }];
    await call('edit_database', {
      page: id,
      changes: [{ op: 'add_table', name: 'keys', columns }],
    });
    await page.goto(`/?page=${String(id)}`);
    await expect(dock(page).getByRole('button', { name: 'Table (T)' })).toBeVisible();
    await expect(dock(page).getByRole('button')).toHaveCount(6);

    await page.keyboard.press('Control+f');
    await page.keyboard.type('to check');
    await tree(page)
      .getByRole('option', { name: /^keys\.label.*no type/u })
      .click();
    await expect(bar(page).getByRole('button', { name: /^Primary key/u })).toBeVisible();
  });

  test('a variables page has no tools, and its bar beside the line', async ({ page }) => {
    const made = (await (
      await fetch(`${E2E.apiUrl}/v1/pages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ section: 1, title: 'Numbers', kind: 'variables' }),
      })
    ).json()) as { id: number };
    await fetch(`${E2E.apiUrl}/v1/variables`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ variables: [{ home: made.id, text: 'm = 3 kg' }] }),
    });
    await page.goto(`/?page=${String(made.id)}`);
    await page.locator('tr[data-line="m"]').getByText('m', { exact: true }).click();
    await expect(dock(page)).toHaveCount(0);
    await expect(inspector(page)).toHaveCount(0);
    await expect(bar(page)).toBeInViewport();
    // On its line, over nothing written; the cell says where the keyboard is, not the page
    const row = await page.locator('tr[data-line="m"]').boundingBox();
    const at = await bar(page).boundingBox();
    const unit = await page.locator('tr[data-line="m"]').getByText('kg').boundingBox();
    expect(Math.abs((at?.y ?? 0) + 21 - (row?.y ?? 0) - (row?.height ?? 0) / 2)).toBeLessThan(2);
    expect(at?.x ?? 0).toBeGreaterThan((unit?.x ?? 0) + (unit?.width ?? 0));
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('.vp-page')).toHaveCSS('outline-style', 'none');
    await bar(page).getByRole('button', { name: 'Compare cases' }).click();
    await expect(page.locator('tr[data-line="m"]').getByRole('gridcell')).not.toHaveCount(1);
  });
});
