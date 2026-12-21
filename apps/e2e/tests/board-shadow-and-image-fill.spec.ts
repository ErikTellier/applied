// A shadow and a picture as a fill, as a person sets them (docs/specs/shadow-and-image-fill.md), at
// zoom 100 % left of the board, where it is empty:
// - + in the inspector's Effects gives the Medium one, drawn below the box and not above it; its
//   offset typed moves it; saved, drawn again after a reload; taken away, the board is back, and
//   Ctrl+Z gives it back;
// - "Picture…" under the Fill's colours fills a box, cover by default: its edges cropped, its
//   border over it; Contain shows it whole on the fill's colour; − gives the colour back;
// - a box that shows nothing hides no shadow under it;
// - one picture dropped on a box fills it rather than landing as a picture.
// Each test deletes what it made.
import { BRICK_FILLS, packShadow, SHAPE_ELLIPSE, unpackShadow } from '@applied/contracts/brick';
import { packFreeLook } from '@applied/contracts/look';
import { expect, test, type Locator, type Page } from '../support/test.js';
import {
  distance,
  isBoard,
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
  rowAt,
} from '../support/test-bricks.js';

const RED = [220, 40, 40];
const BLUE = [40, 80, 220];

interface Row {
  shadow: number;
  image: string | null;
  image_fit: number;
}

// The part of the page's editing API the tests use
interface Editing {
  __board: { apply: (changes: object[]) => void; renamed: (key: string) => string | undefined };
}

const saved = async (id: number): Promise<Row | undefined> =>
  (await query<Row>('SELECT shadow, image, image_fit FROM brick WHERE id = ?1', [id]))[0];

const inspectorOf = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });

// The bytes of a PNG of 400 × 200 made in the page, its left half red and its right half blue
function halves(page: Page): Promise<number[]> {
  return page.evaluate(
    async ([red, blue]) => {
      const canvas = document.createElement('canvas');
      canvas.width = 400;
      canvas.height = 200;
      const g = canvas.getContext('2d');

      if (!g) {
        throw new Error('No 2D context');
      }

      g.fillStyle = `rgb(${(red ?? []).join(',')})`;
      g.fillRect(0, 0, 200, 200);
      g.fillStyle = `rgb(${(blue ?? []).join(',')})`;
      g.fillRect(200, 0, 200, 200);
      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, 'image/png');
      });

      return [...new Uint8Array((await blob?.arrayBuffer()) ?? new ArrayBuffer(0))];
    },
    [RED, BLUE],
  );
}

test('gives its shadow to a box baked while the server numbers the colour', async ({ page }) => {
  const corner = await emptyCorner();
  const text = 'Ombre attendue';

  try {
    const screen = await viewAt(page, corner.x, corner.y, { texts: false });
    const centre = onScreen(screen, corner.x, corner.y);
    // The colour answered once the box, created here, is baked: it is then known by another key
    await page.route('**/v1/board/colours', async (route) => {
      await page.waitForFunction(
        () => (window as unknown as Editing).__board.renamed('late') !== undefined,
      );
      await route.continue();
    });
    await page.evaluate(
      (fields) => {
        (window as unknown as Editing).__board.apply([
          { op: 'create', ref: 'late', brick: fields },
        ]);
      },
      brick(corner.x - 80, corner.y - 40, 160, 80, text),
    );
    await page.mouse.click(centre.x, centre.y);
    const shadow = inspectorOf(page).getByRole('region', { name: 'Effects' });
    const opacity = shadow.getByRole('textbox', { name: 'Shadow colour opacity' });
    const add = shadow.getByRole('button', { name: 'Add an effect' });
    await add.click();
    await expect(opacity).toBeVisible({ timeout: 15_000 });
    // An opacity the board may not know yet, for the server to have a colour to number
    const percent = String(21 + Math.floor(Math.random() * 78));
    await opacity.fill(percent);
    await opacity.press('Enter');
    await expect(opacity).toHaveValue(`${percent} %`, { timeout: 15_000 });
  } finally {
    await page.unroute('**/v1/board/colours');
    const rows = await query<{ id: number }>('SELECT id FROM brick WHERE text = ?1', [text]);
    await remove(
      page,
      rows.map((row) => row.id),
    );
  }
});

test('gives a box a shadow, moves it, keeps it after a reload, takes it away and back', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const text = 'Ombre portée';
  const ids = await create(page, [brick(corner.x - 80, corner.y - 40, 160, 80, text)]);
  const id = ids.get(text) ?? 0;

  try {
    const screen = await viewAt(page, corner.x, corner.y, { texts: false });
    const centre = onScreen(screen, corner.x, corner.y);
    const shadow = inspectorOf(page).getByRole('region', { name: 'Effects' });

    // The brightest pixel of 60 at a height (the grid's dots are darker), as the sum of its channels
    const brightest = async (y: number): Promise<number> => {
      const from = onScreen(screen, corner.x - 30, corner.y + y);
      const row = await rowAt(page, from.x, from.y, 60);
      return Math.max(...row.map(([r = 0, g = 0, b = 0]) => r + g + b));
    };
    const board = await brightest(40 + 60);

    await page.mouse.click(centre.x, centre.y);
    await shadow.getByRole('button', { name: 'Add an effect' }).click();
    await expect(shadow.getByRole('button', { name: 'Drop shadow: 0, 4, 12' })).toBeVisible();
    await savedChanges(page);
    expect(unpackShadow((await saved(id))?.shadow ?? 0)).toMatchObject({ x: 0, y: 4, blur: 12 });

    // Deselected, as before each measure (the selection's size is written below the box): darker
    // below the box, hardly above it
    await pressBoardCorner(page);
    await expect.poll(() => brightest(40 + 4)).toBeLessThan(board - 3 * 8);
    expect(await brightest(-40 - 12)).toBeGreaterThan(board - 3 * 4);

    // Its offset typed: 40 units down, where the board was
    await page.mouse.click(centre.x, centre.y);
    const offset = shadow.getByRole('textbox', { name: 'Shadow Y' });
    await offset.fill('40');
    await offset.press('Enter');
    await pressBoardCorner(page);
    await expect.poll(() => brightest(40 + 30)).toBeLessThan(board - 3 * 8);
    await savedChanges(page);
    expect(unpackShadow((await saved(id))?.shadow ?? 0).y).toBe(40);

    // Read again: drawn from its chunk
    await viewAt(page, corner.x, corner.y, { texts: false });
    await expect.poll(() => brightest(40 + 30)).toBeLessThan(board - 3 * 8);

    // Taken away, then given back by Ctrl+Z
    await page.mouse.click(centre.x, centre.y);
    await shadow.getByRole('button', { name: 'Remove Drop shadow' }).click();
    await pressBoardCorner(page);
    await expect.poll(() => brightest(40 + 30)).toBeGreaterThan(board - 3 * 2);
    await page.keyboard.press('Control+z');
    await pressBoardCorner(page);
    await expect.poll(() => brightest(40 + 30)).toBeLessThan(board - 3 * 8);
    await savedChanges(page);
  } finally {
    await remove(page, [id]);
  }
});

test('shows a shadow through a box that shows nothing', async ({ page }) => {
  const corner = await emptyCorner();
  const [text, clear] = ['Ombre vue', 'Vide'];
  const shadow = packShadow({ x: 0, y: 40, blur: 4, color: 0 });
  // Its fill at 0 % and no border, as a frame that only arranges its bricks, over the shadow
  const look = packFreeLook({ radius: 8, slant: 0, points: 0, opacity: 0 });
  const ids = await create(page, [
    { ...brick(corner.x - 80, corner.y - 40, 160, 80, text), shadow },
    { ...brick(corner.x - 100, corner.y + 42, 200, 80, clear), look, border: 0 },
  ]);

  try {
    const screen = await viewAt(page, corner.x, corner.y, { texts: false });
    const under = onScreen(screen, corner.x - 60, corner.y + 60);
    const beside = onScreen(screen, corner.x - 95, corner.y + 110);
    await expect
      .poll(async () => distance(await colourAt(page, under), await colourAt(page, beside)))
      .toBeGreaterThan(100);
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('fills a box with a picture, covering it then contained, and gives its colour back', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const text = 'Avatar';
  // A square ellipse: a picture twice as wide as high is cropped by a quarter on each side
  const ids = await create(page, [
    brick(corner.x - 100, corner.y - 100, 200, 200, text, SHAPE_ELLIPSE),
  ]);
  const id = ids.get(text) ?? 0;

  try {
    const screen = await viewAt(page, corner.x, corner.y, { texts: false });
    const at = (x: number, y: number) => onScreen(screen, corner.x + x, corner.y + y);
    const near = async (x: number, y: number, colour: number[]): Promise<number> =>
      distance(await colourAt(page, at(x, y)), colour);
    const fillColour = rgb(BRICK_FILLS[FILL]);
    const centre = at(0, 0);
    await page.mouse.click(centre.x, centre.y);
    const fill = inspectorOf(page).getByRole('region', { name: 'Fill' });

    // From the menu of the fill's swatch, the file chosen
    await fill.getByRole('button', { name: /choose a colour/ }).click();
    const choosing = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Picture…' }).click();
    await (
      await choosing
    ).setFiles({
      name: 'halves.png',
      mimeType: 'image/png',
      buffer: Buffer.from(await halves(page)),
    });
    await expect(fill.getByRole('button', { name: 'Picture: Cover' })).toBeVisible();
    await savedChanges(page);
    expect((await saved(id))?.image).toMatch(/^[0-9a-f]{64}$/);

    // Covering it to its outline: red and blue high above the middle; the board past the ellipse
    await expect.poll(() => near(-30, -80, RED)).toBeLessThan(40);
    expect(await near(30, -80, BLUE)).toBeLessThan(40);
    expect(isBoard(await colourAt(page, at(-92, -92)))).toBe(true);

    // Contained: 200 × 100 in the middle, the fill's colour above it
    await fill.getByRole('button', { name: 'Picture: Cover' }).click();
    await page.getByRole('menuitemradio', { name: 'Contain' }).click();
    await expect.poll(() => near(-30, -80, fillColour)).toBeLessThan(24);
    expect(await near(-60, 30, RED)).toBeLessThan(40);
    await savedChanges(page);
    expect((await saved(id))?.image_fit).toBe(1);

    // Drawn again from its chunk after a reload
    await viewAt(page, corner.x, corner.y, { texts: false });
    await expect.poll(() => near(-60, 30, RED)).toBeLessThan(40);
    expect(await near(-30, -80, fillColour)).toBeLessThan(24);

    // Taken away, the highest of the box's fills (docs/specs/inspector-looks.md, item 3): its colour back
    await page.mouse.click(centre.x, centre.y);
    await fill.getByRole('button', { name: 'Remove fill 1' }).click();
    await expect.poll(() => near(-60, 30, fillColour)).toBeLessThan(24);
    await savedChanges(page);
    expect(await saved(id)).toMatchObject({ image: null, image_fit: 0 });
  } finally {
    await remove(page, [id]);
  }
});

test('fills the box a picture is dropped on', async ({ page }) => {
  const corner = await emptyCorner();
  const text = 'Déposer ici';
  const ids = await create(page, [brick(corner.x - 100, corner.y - 50, 200, 100, text)]);
  const id = ids.get(text) ?? 0;

  try {
    const screen = await viewAt(page, corner.x, corner.y, { texts: false });
    const [before] = await query<{ n: number }>('SELECT count(*) AS n FROM brick', []);
    const point = onScreen(screen, corner.x + 40, corner.y + 20);
    const bytes = await halves(page);
    await page.evaluate(
      ({ bytes, point }) => {
        const files = new DataTransfer();
        files.items.add(new File([new Uint8Array(bytes)], 'halves.png', { type: 'image/png' }));
        const at = { clientX: point.x, clientY: point.y, bubbles: true, cancelable: true };
        const board = document.querySelector('canvas');
        board?.dispatchEvent(new DragEvent('dragover', { ...at, dataTransfer: files }));
        board?.dispatchEvent(new DragEvent('drop', { ...at, dataTransfer: files }));
      },
      { bytes, point },
    );

    await expect.poll(async () => (await saved(id))?.image ?? '').toMatch(/^[0-9a-f]{64}$/);
    const left = onScreen(screen, corner.x - 70, corner.y + 30);
    await expect.poll(async () => distance(await colourAt(page, left), RED)).toBeLessThan(40);
    // No picture of its own was made
    expect((await query<{ n: number }>('SELECT count(*) AS n FROM brick', []))[0]?.n).toBe(
      before?.n,
    );
  } finally {
    await remove(page, [id]);
  }
});
