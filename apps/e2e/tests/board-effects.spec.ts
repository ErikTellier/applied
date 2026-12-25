// The effects of a box (docs/specs/inspector-looks.md, items 9 to 12, 19 and 20), at zoom 100 % left of
// the board, where it is empty:
// - several drop shadows with their spread, an inner shadow under the border, a body softened with its
//   text's place kept, each the same just made and drawn again from its chunk after a reload;
// - a background blurred through a see-through fill, sharp beside the box;
// - the inspector's list: an effect added, its kind changed, hidden, moved, saved as its text; carried
//   by a copy; one undo a press; "Mixed" for two boxes that differ, which + replaces.
// Each test deletes what it made.
import { ask } from '../support/inspector.js';
import { BRICK_COLORS, BRICK_FILLS } from '@applied/contracts/brick';
import { packFreeLook } from '@applied/contracts/look';
import { expect, test, type Locator, type Page } from '../support/test.js';
import {
  distance,
  isBoard,
  pixelsOf,
  pressBoardCorner,
  query,
  rgb,
  savedChanges,
  viewAt,
} from '../support/board-view.js';
import {
  brick,
  colourAt,
  create,
  emptyCorner,
  FILL,
  onScreen,
  remove,
} from '../support/test-bricks.js';

// Two of the theme's colours, far from each other and from the fills
const ONE = 5;
const TWO = 3;
const colour = (paint: typeof ONE | typeof TWO): number[] => rgb(BRICK_COLORS[paint]);

const styleOf = async (id: number): Promise<string | undefined> =>
  (await query<{ style_more: string }>('SELECT style_more FROM brick WHERE id = ?1', [id]))[0]
    ?.style_more;

const inspectorOf = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });

test('draws shadows with their spread, inner ones and a softened body, live then baked', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const at = { x: corner.x - 300, y: corner.y - 40 };
  const made = [
    // 20 all around in one colour, then the other 10 around over it
    {
      ...brick(at.x, at.y, 120, 80, 'Deux ombres'),
      styleMore: `effects:d,0,0,0,20,${String(ONE)},100;d,0,0,0,10,${String(TWO)},100`,
    },
    // Sharp, 12 in from every side
    {
      ...brick(at.x + 200, at.y, 120, 80, 'Dedans'),
      styleMore: `effects:i,0,0,0,12,${String(ONE)},100`,
    },
    // Its border coloured, for its glow to show on the board
    { ...brick(at.x + 400, at.y, 120, 80, 'Doux'), color: ONE, styleMore: 'effects:l,16' },
    // Hidden, all of them: the box alone
    {
      ...brick(at.x + 200, at.y + 160, 120, 80, 'Rien'),
      styleMore: `effects:-d,0,0,0,20,${String(ONE)},100;-l,16`,
    },
  ];
  const ids = await create(page, made);

  try {
    // One picture of the four boxes, every colour read in it: a picture each took the test near its limit
    const looks = async (screen: Awaited<ReturnType<typeof viewAt>>): Promise<void> => {
      const fill = rgb(BRICK_FILLS[FILL]);
      const floor = ({ x, y }: { x: number; y: number }) => ({
        x: Math.floor(x),
        y: Math.floor(y),
      });
      const from = floor(onScreen(screen, at.x - 30, at.y));

      await expect(async () => {
        const pixel = await pixelsOf(page, { ...from, width: 480, height: 220 });
        const seen = (x: number, y: number): number[] => {
          const point = floor(onScreen(screen, at.x + x, at.y + y));
          return pixel(point.x - from.x, point.y - from.y);
        };

        expect(distance(seen(-15, 40), colour(ONE))).toBeLessThan(20);
        expect(distance(seen(-5, 40), colour(TWO))).toBeLessThan(20);
        expect(distance(seen(135, 40), colour(ONE))).toBeLessThan(20);
        expect(isBoard(seen(-26, 40))).toBe(true);

        expect(distance(seen(206, 40), colour(ONE))).toBeLessThan(20);
        expect(distance(seen(218, 20), fill)).toBeLessThan(20);
        expect(isBoard(seen(194, 40))).toBe(true);

        // Past its edge, between the board and its own colours, warmer than either the board or a dot of
        // its grid; its middle as it was
        const [red = 0, , blue = 0] = seen(396, 40);
        expect(red - blue).toBeGreaterThan(20);
        expect(distance(seen(430, 20), fill)).toBeLessThan(20);

        expect(isBoard(seen(190, 200))).toBe(true);
        expect(distance(seen(206, 180), fill)).toBeLessThan(20);
      }).toPass({ timeout: 10_000 });
    };
    const screen = await viewAt(page, corner.x, corner.y, { texts: false });
    await looks(screen);

    // Just changed, so drawn by the live layer, then from its chunk baked again
    await page.evaluate(
      (changes) => {
        (window as unknown as { __board: { apply: (changes: object[]) => void } }).__board.apply(
          changes,
        );
      },
      made.map((fields) => ({
        op: 'update',
        id: ids.get(fields.text),
        fields: { height: 81 },
      })),
    );
    await looks(screen);
    await savedChanges(page);
    await looks(await viewAt(page, corner.x, corner.y, { texts: false }));
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('blurs what lies behind a see-through box, within it alone', async ({ page }) => {
  const corner = await emptyCorner();
  const look = packFreeLook({ radius: 8, slant: 0, points: 0, opacity: 0 });
  // Two boxes side by side, their common edge in the middle, and the glass over it
  const ids = await create(page, [
    { ...brick(corner.x - 200, corner.y - 100, 200, 200, 'Gauche'), fill: 1, border: 0, look: 0 },
    { ...brick(corner.x, corner.y - 100, 200, 200, 'Droite'), fill: 5, border: 0, look: 0 },
    {
      ...brick(corner.x - 60, corner.y - 60, 120, 120, 'Verre'),
      look,
      border: 0,
      styleMore: 'effects:b,24',
    },
  ]);

  try {
    const screen = await viewAt(page, corner.x, corner.y, { texts: false });
    const seen = (x: number, y: number) =>
      colourAt(page, onScreen(screen, corner.x + x, corner.y + y));
    const [left, right] = [await seen(-150, 40), await seen(150, 40)];
    const apart = distance(left, right);
    expect(apart).toBeGreaterThan(20);
    // Beside the edge, each is a share of both
    await expect.poll(async () => distance(await seen(-3, 40), left)).toBeGreaterThan(apart / 4);
    expect(distance(await seen(3, 40), right)).toBeGreaterThan(apart / 4);
    expect(distance(await seen(-3, 40), right)).toBeGreaterThan(apart / 4);
    // Out of the glass, as sharp as ever
    expect(distance(await seen(-3, 80), left)).toBeLessThan(4);
    expect(distance(await seen(3, 80), right)).toBeLessThan(4);
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('lists the effects: added, changed, hidden, moved, copied, undone', async ({ page }) => {
  const corner = await emptyCorner();
  const [text, other] = ['Effets', 'Sans effet'];
  const ids = await create(page, [
    brick(corner.x - 80, corner.y - 40, 160, 80, text),
    brick(corner.x - 80, corner.y + 120, 160, 80, other),
  ]);
  const id = ids.get(text) ?? 0;
  const made = (): Promise<{ id: number }[]> =>
    query<{ id: number }>('SELECT id FROM brick WHERE text IN (?1, ?2) ORDER BY id', [text, other]);

  try {
    const screen = await viewAt(page, corner.x, corner.y, { texts: false });
    const centre = onScreen(screen, corner.x, corner.y);
    const effects = inspectorOf(page).getByRole('region', { name: 'Effects' });
    const button = (name: string | RegExp): Locator =>
      effects.getByRole('button', { name, exact: true });
    const kind = async (name: RegExp, to: string): Promise<void> => {
      await button(name).click();
      await page.getByRole('menuitemradio', { name: to, exact: true }).click();
    };
    await page.mouse.click(centre.x, centre.y);

    // A background blur, by its name in "Add a setting", then a layer blur over it
    await ask(page, 'Background blur');
    await button('Add an effect').click();
    await kind(/^Drop shadow:/, 'Layer blur');
    await savedChanges(page);
    expect(await styleOf(id)).toBe('effects:b,8;l,8');

    // Its blur typed, the other hidden, then moved under it by the keyboard
    const blur = effects.getByRole('textbox', { name: 'Blur' });
    await blur.fill('90');
    await blur.press('Enter');
    await button('Hide Background blur').click();
    await savedChanges(page);
    expect(await styleOf(id)).toBe('effects:-b,8;l,64');
    await button('Move Layer blur').press('ArrowDown');
    await savedChanges(page);
    expect(await styleOf(id)).toBe('effects:l,64;-b,8');

    // One press, one undo
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await savedChanges(page);
    expect(await styleOf(id)).toBe('effects:b,8;l,64');

    // Carried by a duplicate
    const before = new Set((await made()).map((row) => row.id));
    await page.keyboard.press('Control+d');
    await savedChanges(page);
    const copy = (await made()).find((row) => !before.has(row.id));
    expect(await styleOf(copy?.id ?? 0)).toBe('effects:b,8;l,64');
    await page.keyboard.press('Control+z');
    await savedChanges(page);

    // Two boxes that differ: Mixed, + gives both one shadow, held in their column
    await pressBoardCorner(page);
    await page.mouse.click(centre.x, centre.y);
    const below = onScreen(screen, corner.x, corner.y + 160);
    await page.keyboard.down('Shift');
    await page.mouse.click(below.x, below.y);
    await page.keyboard.up('Shift');
    await expect(effects.getByText(/^Mixed/)).toBeVisible();
    await button('Add an effect').click();
    await expect(effects.getByRole('listitem')).toHaveCount(1);
    await savedChanges(page);
    const rows = await query<{ shadow: number; style_more: string }>(
      'SELECT shadow, style_more FROM brick WHERE id IN (?1, ?2)',
      [id, ids.get(other) ?? 0],
    );
    expect(rows.map((row) => row.style_more)).toEqual(['', '']);
    expect(rows[0]?.shadow).toBeGreaterThan(0);
    expect(rows[1]?.shadow).toBe(rows[0]?.shadow);
  } finally {
    await remove(
      page,
      (await made()).map((row) => row.id),
    );
  }
});
