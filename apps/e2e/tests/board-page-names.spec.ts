// The cards' names (docs/specs/page-cards-names.md), with the real mouse, on two pages of the test's own,
// a whiteboard and a page of variables, whose cards lie left of the board's bricks:
// - at 100 %, 41 % and 25 % of zoom, each card shows its name: ink on the card's fill;
// - the description says what the whiteboard holds itself;
// - a double click on the name writes over it, and one elsewhere on the card opens its page.
// The test deletes its cards and its pages.
import { insideOrigin, SHAPE_CARD } from '@applied/contracts/brick';
import { expect, test, type Page } from '../support/test.js';
import { E2E } from '../servers.js';
import {
  pixelsOf,
  query,
  savedChanges,
  settledStats,
  viewAt,
  WHEEL_ZOOM_PER_PIXEL,
  zoomWheel,
} from '../support/board-view.js';
import { readStats } from '../support/stats.js';
import {
  brick,
  create,
  emptyCorner,
  onScreen,
  remove,
  type Place,
  type Screen,
} from '../support/test-bricks.js';

test.setTimeout(90_000);

const CARD = { width: 290, height: 116 };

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

// The dark pixels of a card on the screen: its name's, as its fill, its icon and its border are light
async function ink(
  page: Page,
  size: Screen['size'],
  corner: Place,
  scale: number,
): Promise<number> {
  const { x, y } = onScreen({ view: await readStats(page), size }, corner.x, corner.y);
  const [width, height] = [CARD.width * scale, CARD.height * scale].map(
    (side) => Math.floor(side) - 6,
  );
  const clip = { x: Math.ceil(x) + 3, y: Math.ceil(y) + 3, width: width ?? 0, height: height ?? 0 };
  const pixel = await pixelsOf(page, clip);
  let dark = 0;

  for (let at = 0; at < clip.width * clip.height; at += 1) {
    const [red = 255, green = 255, blue = 255] = pixel(
      at % clip.width,
      Math.floor(at / clip.width),
    );
    dark += red + green + blue < 400 ? 1 : 0;
  }

  return dark;
}

test('names its pages at every zoom, and is renamed or opened by a double click', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const pages = await Promise.all(
    [{ title: 'Airframe' }, { title: 'Numbers', kind: 'variables' }].map((body) =>
      api<{ id: number; region: number }>('POST', '/v1/pages', { section: 1, ...body }),
    ),
  );
  const [board, numbers] = pages;

  if (!board || !numbers) {
    throw new Error('no page');
  }

  const inside = insideOrigin(board.region);
  const places = [corner, { x: corner.x, y: corner.y + 140 }];
  const ids = await create(page, [
    ...[board, numbers].map(({ region }, at) => ({
      ...brick(
        corner.x,
        corner.y + 140 * at,
        CARD.width,
        CARD.height,
        ['Airframe', 'Numbers'][at] ?? '',
      ),
      shape: SHAPE_CARD,
      inside: region,
      handSized: true,
    })),
    brick(inside.x, inside.y, 100, 60, 'Wing'),
    brick(inside.x + 200, inside.y, 100, 60, 'Tail'),
  ]);

  try {
    // The page's own objects, once baked
    await expect
      .poll(
        async () =>
          (
            await api<{ portals: { inside: number; own: number }[] }>('GET', '/v1/board')
          ).portals.find((portal) => portal.inside === board.region)?.own,
        { timeout: 20_000 },
      )
      .toBe(2);

    const screen = await viewAt(page, corner.x + 145, corner.y + 130, { texts: false });

    for (const to of [1, 0.41, 0.25]) {
      // Out about the middle of the two cards, which stay on the screen
      const before = await readStats(page);

      if (to !== before.scale) {
        const middle = onScreen(screen, corner.x + 145, corner.y + 130);
        await page.mouse.move(middle.x, middle.y);
        await zoomWheel(page, Math.round(Math.log(before.scale / to) / WHEEL_ZOOM_PER_PIXEL));
        await settledStats(page, before);
      }

      const { scale } = await readStats(page);
      expect(scale).toBeCloseTo(to, 1);

      for (const place of places) {
        await expect.poll(() => ink(page, screen.size, place, scale)).toBeGreaterThan(40);
      }
    }

    // On the name, the name; below it, the page
    const near = await viewAt(page, corner.x + 145, corner.y + 130, { texts: false });
    const name = onScreen(near, corner.x + 50, corner.y + 33);
    await page.mouse.dblclick(name.x, name.y);
    await expect(page.locator('textarea.brick-text-field')).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Hull');
    await page.keyboard.press('Escape');
    await savedChanges(page);
    await expect
      .poll(() => query<{ title: string }>('SELECT title FROM page WHERE id = ?1', [board.id]))
      .toEqual([{ title: 'Hull' }]);

    const below = onScreen(near, corner.x + 230, corner.y + 140 + 90);
    await page.mouse.dblclick(below.x, below.y);
    await expect(page).toHaveURL(new RegExp(`[?&]page=${String(numbers.id)}`));
  } finally {
    await page.goto('/?stats');
    await remove(page, [...ids.values()]);

    for (const { id } of pages) {
      await api('DELETE', `/v1/pages/${String(id)}`);
    }
  }
});
