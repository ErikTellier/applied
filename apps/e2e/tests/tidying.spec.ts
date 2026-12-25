// Tidying (docs/specs/one-simple-app.md, items 30 to 33), with the real mouse and keyboard at zoom 100 %:
// - "Tidy up" puts four boxes thrown about in rows and columns, an arrow following, a locked one left, in one step;
// - E rubs out the pencil strokes the pointer goes over, whole, and not the box under them, in one step;
// - words are replaced on two pages from the tree's search, each page undone from its own history;
// - Ctrl+/ lists the shortcuts.
// Each test works on objects of its own, created left of the board, deleted at its end.
import { insideOrigin, SHAPE_STROKE } from '@applied/contracts/brick';
import { query, savedChanges, viewAt } from '../support/board-view.js';
import { brick, create, emptyCorner, onScreen, remove } from '../support/test-bricks.js';
import { expect, test } from '../support/test.js';
import { E2E } from '../servers.js';

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${E2E.apiUrl}${path}`, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  expect(response.ok, `${method} ${path}`).toBe(true);
  return (await response.json()) as T;
}

test('puts four boxes in rows and columns from the menu, in one step', async ({ page }) => {
  const corner = await emptyCorner();
  const made = [
    [0, 0],
    [190, 14],
    [9, 120],
    [170, 107],
  ].map(([x = 0, y = 0], i) =>
    brick(corner.x + x, corner.y + y, 140, 60, `Tidied ${String(i + 1)}`),
  );
  const ids = [...(await create(page, made)).values()];
  const places = async () =>
    query<{ x: number; y: number }>(
      `SELECT x, y FROM brick WHERE id IN (${ids.join(',')}) ORDER BY id`,
      [],
    );

  try {
    const screen = await viewAt(page, corner.x + 160, corner.y + 90);
    const from = onScreen(screen, corner.x - 30, corner.y - 30);
    const to = onScreen(screen, corner.x + 360, corner.y + 210);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 5 });
    await page.mouse.up();
    const inside = onScreen(screen, corner.x + 70, corner.y + 50);
    await page.mouse.click(inside.x, inside.y, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Tidy up' }).click();
    // Its code is fetched first
    await expect(page.locator('[data-stat="history"]')).toHaveText('1 / 0');
    await savedChanges(page);

    const [a, b, c, d] = await places();
    expect([a?.y, c?.y]).toEqual([b?.y, d?.y]);
    expect([a?.x, b?.x]).toEqual([c?.x, d?.x]);
    expect((b?.x ?? 0) - (a?.x ?? 0) - 140).toBe((c?.y ?? 0) - (a?.y ?? 0) - 60);

    await page.keyboard.press('Control+z');
    await savedChanges(page);
    expect(await places()).toEqual(made.map(({ x, y }) => ({ x, y })));
  } finally {
    await remove(page, ids);
  }
});

test('rubs out whole strokes with E, and nothing else', async ({ page }) => {
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, 300, 200, 'Under the strokes');
  const id = [...(await create(page, [made])).values()][0] ?? 0;
  const strokes = () =>
    query<{ id: number }>(
      'SELECT id FROM brick WHERE shape = ?1 AND x BETWEEN ?2 AND ?2 + 400 AND y BETWEEN ?3 AND ?3 + 300',
      [SHAPE_STROKE, corner.x - 20, corner.y - 20],
    );

  try {
    const screen = await viewAt(page, corner.x + 150, corner.y + 100);
    const drag = async (points: [number, number][]): Promise<void> => {
      for (const [i, [x, y]] of points.entries()) {
        const at = onScreen(screen, corner.x + x, corner.y + y);
        await page.mouse.move(at.x, at.y, { steps: i === 0 ? 1 : 6 });

        if (i === 0) {
          await page.mouse.down();
        }
      }

      await page.mouse.up();
    };

    await page.keyboard.press('p');
    for (const y of [40, 100, 160]) {
      await drag([
        [40, y],
        [260, y],
      ]);
    }
    await savedChanges(page);
    expect(await strokes()).toHaveLength(3);

    await page.keyboard.press('e');
    await drag([
      [120, 20],
      [120, 130],
    ]);
    await savedChanges(page);
    expect(await strokes()).toHaveLength(1);
    expect(await query('SELECT id FROM brick WHERE id = ?1', [id])).toHaveLength(1);

    await page.keyboard.press('Control+z');
    await savedChanges(page);
    expect(await strokes()).toHaveLength(3);
  } finally {
    await page.keyboard.press('Escape');
    await remove(page, [id, ...(await strokes()).map((one) => one.id)]);
  }
});

test('replaces words on two pages, each undone on its own', async ({ page }) => {
  const other = await api<{ id: number; region: number }>('POST', '/v1/pages', {
    section: 1,
    title: 'Replaced elsewhere',
  });
  const corner = await emptyCorner();
  const far = insideOrigin(other.region);
  const made = [
    brick(corner.x, corner.y, 200, 60, 'A zyxwheel here'),
    brick(far.x + 100, far.y + 100, 200, 60, 'Zyxwheel, there'),
  ];
  const ids = [...(await create(page, made)).values()];
  const texts = async (): Promise<string[]> =>
    (
      await query<{ text: string }>(
        `SELECT text FROM brick WHERE id IN (${ids.join(',')}) ORDER BY id`,
        [],
      )
    ).map(({ text }) => text);

  try {
    await viewAt(page, corner.x + 100, corner.y + 30);
    await page.keyboard.press('Control+f');
    await page.getByRole('combobox', { name: 'Search the pages' }).fill('zyxwheel');
    await page.getByRole('button', { name: 'Replace words' }).click();
    await page.getByRole('textbox', { name: 'Replace with' }).fill('rotor');
    await expect(page.getByText('1 place in 1 object')).toBeVisible();
    await page.getByRole('button', { name: 'All pages' }).click();
    await expect(page.getByText('2 places in 2 objects, on 2 pages')).toBeVisible();
    expect(await texts()).toEqual(['A zyxwheel here', 'Zyxwheel, there']);

    await page.getByRole('textbox', { name: 'Replace with' }).press('Enter');
    await expect(page.getByText('Replaced 2 times')).toBeVisible();
    expect(await texts()).toEqual(['A rotor here', 'Rotor, there']);

    await page.getByRole('button', { name: 'Close the search' }).click();
    await page.locator('canvas').first().focus();
    await page.keyboard.press('Control+z');
    await expect.poll(texts).toEqual(['A zyxwheel here', 'Rotor, there']);

    // The other page has a step of its own
    await page.getByRole('button', { name: 'Replaced elsewhere', exact: true }).click();
    await expect(page.locator('[data-stat="history"]')).toHaveText('1 / 0');
    await page.locator('canvas').first().focus();
    await page.keyboard.press('Control+z');
    await expect.poll(texts).toEqual(['A zyxwheel here', 'Zyxwheel, there']);
  } finally {
    // The other goes with its page
    await remove(page, ids.slice(0, 1));
    await api('DELETE', `/v1/pages/${String(other.id)}`);
  }
});

test('lists the shortcuts with Ctrl+/', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('canvas').first()).toBeVisible();
  // Its code comes with the project's menu's, once the board is shown
  const list = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(async () => {
    await page.keyboard.press('Control+/');
    await expect(list).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await expect(list.getByText('Eraser')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
});
