// The arrows' labels as a person writes them (criteria 1 to 7 of docs/specs/arrow-text.md), with
// the real mouse and keyboard, at zoom 100 % (the labels drawn by the browser), left of the board
// where it is empty, on a straight arrow between two bricks side by side:
// - a double click on the arrow opens its field at the middle; "HTTPS" typed then Escape leaves
//   the label, the line cut around it, after a reload and on a second page;
// - Enter on the arrow selected opens its field; an emptied text removes the label;
// - a brick moved: the label stays at the middle of the new route;
// - the label dragged slides along the route, the route kept; an undo puts it back;
// - the inspector's XL sizes the label; an undo gives it back its size;
// - a width, dots and a label's size of its own typed in the inspector
//   (docs/specs/arrow-free-values.md): drawn, picked on its whole width, kept after a reload;
// - the arrow duplicated with its bricks keeps its label.
// Each test makes its own bricks and arrow, and deletes them at its end.
import { expect, test, type Locator, type Page } from '../support/test.js';
import { centreOn, distance, pixelsOf, query, rgb, savedChanges } from '../support/board-view.js';
import {
  brick,
  colourAt,
  create,
  emptyCorner,
  onScreen,
  remove,
  type Place,
  type Screen,
} from '../support/test-bricks.js';
import { pickPreset, section, typeInto } from '../support/ribbon.js';

// The arrows' ink (BRICK_BORDER_COLOR)
const INK = rgb(0x3b4250);

// How soon a second page shows a change, in ms
const OTHER_PAGE_MS = 3_000;

// The two bricks of a test, from its corner: A, and B right of it on the same line; the arrow
// between them straight, from (160, 40) to (400, 40), its middle at (280, 40)
const A = { dx: 0, dy: 0, width: 160, height: 80 };
const B = { dx: 400, dy: 0, width: 160, height: 80 };
const MIDDLE = { x: 280, y: 40 };

interface LabelRow {
  id: number;
  text: string;
  text_size: number;
  text_px: number;
  line_width: number;
  // The column `dashed` under another name, as `query` reads that one as a boolean: 2 is dotted
  dash: number;
  label_at: number;
  end_x: number;
  end_y: number;
}

// The arrows saved, in their order, with their labels
const arrows = (): Promise<LabelRow[]> =>
  query<LabelRow>(
    'SELECT id, text, text_size, text_px, line_width, dashed AS dash, label_at, end_x, end_y FROM arrow ORDER BY id',
    [],
  );

// The labels the browser draws
const labels = (page: Page): Locator => page.locator('.arrow-label');

// The page's first frame with its arrows routed drawn
const arrowsLoaded = (page: Page): Promise<unknown> =>
  page.waitForFunction(() => performance.getEntriesByName('board:arrows').length > 0);

// The centre of an element on the screen
async function centreOf(locator: Locator): Promise<Place> {
  const box = (await locator.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

// Whether the line passes at a screen point of a horizontal piece: the pixels across it, mostly ink
async function inked(page: Page, at: Place): Promise<boolean> {
  const read = await pixelsOf(page, {
    x: Math.floor(at.x),
    y: Math.floor(at.y) - 3,
    width: 1,
    height: 7,
  });
  const around = await colourAt(page, { x: at.x, y: at.y + 20 });
  const nearest = Math.min(...Array.from({ length: 7 }, (_, i) => distance(read(0, i), INK)));
  return nearest <= 0.45 * distance(around, INK);
}

// The test's bricks and the arrow between them, its text given, the page centred on them at 100 %
async function linked(
  page: Page,
  name: string,
  text = '',
): Promise<{ corner: Place; ids: number[]; screen: Screen; at: (x: number, y: number) => Place }> {
  const corner = await emptyCorner();
  const made = await create(page, [
    brick(corner.x + A.dx, corner.y + A.dy, A.width, A.height, `${name} A`),
    brick(corner.x + B.dx, corner.y + B.dy, B.width, B.height, `${name} B`),
  ]);
  const a = made.get(`${name} A`) ?? 0;
  const b = made.get(`${name} B`) ?? 0;
  const screen = await centreOn(page, corner.x + MIDDLE.x, corner.y + MIDDLE.y);
  await arrowsLoaded(page);
  await page.waitForFunction(
    (keys) =>
      keys.every(
        (key) =>
          (
            window as unknown as { __board?: { fieldsOf: (key: string) => unknown } }
          ).__board?.fieldsOf(key) !== undefined,
      ),
    [`#${String(a)}`, `#${String(b)}`],
  );
  await page.evaluate(
    ({ from, to, label }) => {
      (window as unknown as { __board?: { apply: (changes: unknown[]) => void } }).__board?.apply([
        {
          op: 'create',
          kind: 'arrow',
          ref: 'a:label',
          arrow: {
            start: { brick: `#${String(from)}`, side: 1, at: 0.5, x: 0, y: 0 },
            end: { brick: `#${String(to)}`, side: 3, at: 0.5, x: 0, y: 0 },
            width: 1,
            dashed: false,
            startHead: 0,
            endHead: 1,
            route: 0,
            bends: [],
            text: label,
            textSize: 1,
            labelAt: 0.5,
          },
        },
      ]);
    },
    { from: a, to: b, label: text },
  );
  await savedChanges(page);

  return {
    corner,
    ids: [a, b],
    screen,
    at: (x, y) => onScreen(screen, corner.x + x, corner.y + y),
  };
}

// The arrows deleted through the page, then the bricks
async function cleanUp(page: Page, ids: number[]): Promise<void> {
  const left = await arrows();

  if (left.length > 0) {
    await page.goto('/?stats');
    await arrowsLoaded(page);
    await page.evaluate(
      (gone) => {
        (window as unknown as { __board?: { apply: (changes: unknown[]) => void } }).__board?.apply(
          gone.map((id) => ({ op: 'delete', kind: 'arrow', id })),
        );
      },
      left.map((row) => row.id),
    );
    await savedChanges(page);
  }

  await remove(page, ids);
}

test('writes a label with a double click, the line cut around it, kept and shown elsewhere', async ({
  page,
}) => {
  const { corner, ids, at } = await linked(page, 'Libellé');

  try {
    const middle = at(MIDDLE.x, MIDDLE.y);
    await page.mouse.dblclick(middle.x, middle.y);
    const field = page.locator('.brick-text-field');
    await expect(field).toBeFocused();
    await page.keyboard.type('HTTPS');
    await page.keyboard.press('Escape');
    await expect(field).toHaveCount(0);
    await savedChanges(page);
    await expect.poll(async () => (await arrows())[0]?.text).toBe('HTTPS');

    // Unselected: the label at the middle, the line cut around it and whole past the gap
    await page.mouse.click(at(MIDDLE.x, -120).x, at(MIDDLE.x, -120).y);
    const label = labels(page).filter({ hasText: 'HTTPS' });
    await expect(label).toHaveCount(1);
    const centre = await centreOf(label);
    expect(Math.abs(centre.x - middle.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(centre.y - middle.y)).toBeLessThanOrEqual(1);
    const half = ((await label.boundingBox())?.width ?? 0) / 2;
    await expect.poll(() => inked(page, { x: middle.x + half + 2, y: middle.y })).toBe(false);
    expect(await inked(page, { x: middle.x + half + 14, y: middle.y })).toBe(true);

    // A second page shows it within 3 s; this one after a reload
    const other = await page.context().newPage();
    await centreOn(other, corner.x + MIDDLE.x, corner.y + MIDDLE.y);
    await expect(labels(other).filter({ hasText: 'HTTPS' })).toHaveCount(1, {
      timeout: OTHER_PAGE_MS + 2_000,
    });
    await other.close();
    await centreOn(page, corner.x + MIDDLE.x, corner.y + MIDDLE.y);
    await expect(labels(page).filter({ hasText: 'HTTPS' })).toHaveCount(1);
  } finally {
    await cleanUp(page, ids);
  }
});

test('opens the label with Enter; an emptied text removes it', async ({ page }) => {
  const { ids, at } = await linked(page, 'Entrée', 'oui');

  try {
    const label = labels(page).filter({ hasText: 'oui' });
    await expect(label).toHaveCount(1);
    // A click on the label selects its arrow
    const centre = await centreOf(label);
    await page.mouse.click(centre.x, centre.y);
    await page.keyboard.press('Enter');
    await expect(page.locator('.brick-text-field')).toBeFocused();
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Escape');
    await savedChanges(page);

    await expect.poll(async () => (await arrows())[0]?.text).toBe('');
    await expect(labels(page)).toHaveCount(0);
    // The line whole again at the middle
    const middle = at(MIDDLE.x, MIDDLE.y);
    await page.mouse.click(at(MIDDLE.x, -120).x, at(MIDDLE.x, -120).y);
    await expect.poll(() => inked(page, middle)).toBe(true);
  } finally {
    await cleanUp(page, ids);
  }
});

test('keeps the label at its place along the route as a brick moves', async ({ page }) => {
  const { ids, at } = await linked(page, 'Suivi', 'HTTPS');

  try {
    const label = labels(page).filter({ hasText: 'HTTPS' });
    await expect(label).toHaveCount(1);

    // B dragged 100 to the right: the route from 160 to 500, its middle at 330
    const inB = at(B.dx + B.width / 2, B.dy + B.height / 2);
    await page.mouse.move(inB.x, inB.y);
    await page.mouse.down();
    await page.mouse.move(inB.x + 50, inB.y, { steps: 5 });
    // At the frame of the drag
    await expect.poll(async () => (await centreOf(label)).x - at(305, 0).x).toBeCloseTo(0, 0);
    await page.mouse.move(inB.x + 100, inB.y, { steps: 5 });
    await page.mouse.up();
    await savedChanges(page);

    await expect.poll(async () => (await centreOf(label)).x - at(330, 0).x).toBeCloseTo(0, 0);
  } finally {
    await cleanUp(page, ids);
  }
});

test('slides the label along the route by a drag, the route kept, and an undo puts it back', async ({
  page,
}) => {
  const { ids, at } = await linked(page, 'Glissé', 'HTTPS');

  try {
    const label = labels(page).filter({ hasText: 'HTTPS' });
    await expect(label).toHaveCount(1);
    const before = await arrows();
    const centre = await centreOf(label);
    // Selected by a click on it, then dragged 60 units right (and off the line: it stays on it)
    await page.mouse.click(centre.x, centre.y);
    await page.mouse.move(centre.x, centre.y);
    await page.mouse.down();
    await page.mouse.move(centre.x + 30, centre.y + 25, { steps: 5 });
    await page.mouse.move(centre.x + 60, centre.y + 40, { steps: 5 });
    await page.mouse.up();
    await savedChanges(page);

    // 60 more along a route of 240: a quarter past the middle
    await expect.poll(async () => (await arrows())[0]?.label_at).toBeCloseTo(0.75, 2);
    expect((await arrows())[0]).toMatchObject({
      end_x: before[0]?.end_x,
      end_y: before[0]?.end_y,
    });
    const moved = await centreOf(label);
    expect(moved.x - at(MIDDLE.x + 60, 0).x).toBeCloseTo(0, 0);
    expect(moved.y - at(0, MIDDLE.y).y).toBeCloseTo(0, 0);

    await page.keyboard.press('Control+z');
    await savedChanges(page);
    await expect.poll(async () => (await arrows())[0]?.label_at).toBe(0.5);
  } finally {
    await cleanUp(page, ids);
  }
});

test('sizes the label from the inspector, and an undo gives its size back', async ({ page }) => {
  const { ids } = await linked(page, 'Taille', 'HTTPS');

  try {
    const label = labels(page).filter({ hasText: 'HTTPS' });
    await expect(label).toHaveCount(1);
    const small = (await label.boundingBox())?.width ?? 0;
    const centre = await centreOf(label);
    await page.mouse.click(centre.x, centre.y);
    await pickPreset(page, 'Label size', 'XL');
    await savedChanges(page);

    await expect.poll(async () => (await arrows())[0]?.text_size).toBe(3);
    await expect
      .poll(async () => (await label.boundingBox())?.width ?? 0)
      .toBeGreaterThan(small * 1.5);

    await page.keyboard.press('Control+z');
    await savedChanges(page);
    await expect.poll(async () => (await arrows())[0]?.text_size).toBe(1);
  } finally {
    await cleanUp(page, ids);
  }
});

test('sets any width, dots and any label size from the inspector, kept after a reload', async ({
  page,
}) => {
  const { corner, ids, at } = await linked(page, 'Libre', 'HTTPS');

  try {
    const label = labels(page).filter({ hasText: 'HTTPS' });
    await expect(label).toHaveCount(1);
    // The label's font size in board units (the layer scaled by the view)
    const fontSize = () => label.evaluate((element) => element.style.fontSize);
    const centre = await centreOf(label);
    await page.mouse.click(centre.x, centre.y);
    await typeInto(page, 'Stroke width', '12');
    await typeInto(page, 'Label size', '10');
    await savedChanges(page);

    // docs/specs/arrow-free-values.md: saved as typed, the label at its own size
    await expect
      .poll(async () => (await arrows())[0])
      .toMatchObject({ line_width: 24, text_px: 10, dash: 0 });
    await expect.poll(fontSize).toBe('10px');
    // Unselected: ink 5 units off the line's middle, none 12 off it
    const empty = at(MIDDLE.x, -120);
    await page.mouse.click(empty.x, empty.y);
    await expect.poll(() => inked(page, at(A.width + 40, MIDDLE.y + 5))).toBe(true);
    expect(await inked(page, at(A.width + 40, MIDDLE.y + 12))).toBe(false);

    // Picked on its width, away from its middle, then dotted
    const edge = at(A.width + 40, MIDDLE.y + 5);
    await page.mouse.click(edge.x, edge.y);
    await (await section(page, 'Stroke style')).getByRole('button', { name: 'Dotted' }).click();
    await savedChanges(page);
    await expect.poll(async () => (await arrows())[0]?.dash).toBe(2);

    await centreOn(page, corner.x + MIDDLE.x, corner.y + MIDDLE.y);
    await arrowsLoaded(page);
    await expect(label).toHaveCount(1);
    expect(await fontSize()).toBe('10px');
    const again = await centreOf(label);
    await page.mouse.click(again.x, again.y);
    await expect(
      (await section(page, 'Stroke style')).getByRole('button', { name: 'Dotted' }),
    ).toHaveAttribute('aria-pressed', 'true');
  } finally {
    await cleanUp(page, ids);
  }
});

test('duplicates the label with its arrow and bricks', async ({ page }) => {
  const { ids, at } = await linked(page, 'Copie', 'HTTPS');
  let copies: number[] = [];

  try {
    await expect(labels(page).filter({ hasText: 'HTTPS' })).toHaveCount(1);
    // A rectangle around both bricks and the arrow
    const from = at(-20, -20);
    const to = at(B.dx + B.width + 20, B.dy + B.height + 20);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.press('Control+d');
    await savedChanges(page);

    await expect
      .poll(async () => (await arrows()).map((row) => row.text))
      .toEqual(['HTTPS', 'HTTPS']);
    await expect(labels(page).filter({ hasText: 'HTTPS' })).toHaveCount(2);
    copies = (
      await query<{ id: number }>('SELECT id FROM brick WHERE id > ?1 ORDER BY id', [
        Math.max(...ids),
      ])
    ).map((row) => row.id);
  } finally {
    await cleanUp(page, [...ids, ...copies]);
  }
});
