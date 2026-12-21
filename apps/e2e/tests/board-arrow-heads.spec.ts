// Arrow heads and curves as a person uses them (docs/specs/arrow-heads-and-curves.md, criteria 1
// to 6), with the real mouse and keyboard, at zoom 100 %, on bricks at an empty corner:
// - an arrow turned Curved from the inspector: saved, drawn as a curve (no longer through the
//   elbow's vertical piece), kept after a reload, seen by a second page; Straight: one line;
// - the curve's pill dragged: the point saved, the curve through it; a brick moved, the point kept;
// - a hollow triangle and a crow's foot chosen in the pickers: the triangle's inside the board's
//   colour, the prongs drawn; the heads swapped; each change undone.
// Each test makes its own bricks and arrow, and deletes them at its end.
import {
  HEAD_ARROW,
  HEAD_MANY,
  HEAD_NONE,
  HEAD_TRIANGLE,
  ROUTE_CURVED,
  ROUTE_ELBOW,
  ROUTE_STRAIGHT,
} from '@applied/contracts/arrow';
import { BOARD_BACKGROUND } from '@applied/contracts/chunk';
import { expect, test, type Page } from '../support/test.js';
import {
  centreOn,
  distance,
  pixelsOf,
  query,
  rgb,
  savedChanges,
  TOLERANCE,
} from '../support/board-view.js';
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
import { section } from '../support/ribbon.js';

// The arrows' ink (BRICK_BORDER_COLOR), the selection's colour
const INK = rgb(0x3b4250);
const SELECTED = rgb(0x2563eb);

// How soon a second page shows a change, in ms
const OTHER_PAGE_MS = 3_000;

// The two bricks of a test, from its corner: A, and B right of it and below
const A = { dx: 0, dy: 0, width: 160, height: 80 };
const B = { dx: 400, dy: 200, width: 160, height: 80 };

interface ArrowRow {
  id: number;
  start_brick: number | null;
  start_side: number;
  end_brick: number | null;
  end_side: number;
  end_x: number;
  end_y: number;
  start_head: number;
  end_head: number;
  route: number;
  bends: number[];
}

// The arrows saved, in their order
const arrows = (): Promise<ArrowRow[]> =>
  query<ArrowRow>(
    `SELECT id, start_brick, start_side,
            end_brick, end_side, end_x, end_y, start_head, end_head, route, bends
     FROM arrow ORDER BY id`,
    [],
  );

// Whether the arrows' line passes at a screen point, in the ink or another colour: the pixel
// nearest to it, across the line (a column for a horizontal piece, a row for a vertical one), mostly ink
async function inked(page: Page, at: Place, vertical: boolean, colour = INK): Promise<boolean> {
  const span = 7;
  const read = await pixelsOf(
    page,
    vertical
      ? { x: Math.floor(at.x) - 3, y: Math.floor(at.y), width: span, height: 1 }
      : { x: Math.floor(at.x), y: Math.floor(at.y) - 3, width: 1, height: span },
  );
  const around = await colourAt(page, {
    x: at.x + (vertical ? 20 : 0),
    y: at.y + (vertical ? 0 : 20),
  });
  const pixels = Array.from({ length: span }, (_, i) => (vertical ? read(i, 0) : read(0, i)));
  const nearest = Math.min(...pixels.map((pixel) => distance(pixel, colour)));

  return nearest <= 0.45 * distance(around, colour);
}

// The page's first frame with its arrows routed (ARROWS_MARK) drawn
const arrowsLoaded = (page: Page): Promise<unknown> =>
  page.waitForFunction(() => performance.getEntriesByName('board:arrows').length > 0);

// Every arrow deleted through the page, then the bricks
async function cleanUp(page: Page, ids: number[]): Promise<void> {
  const left = await arrows();

  if (left.length > 0) {
    await page.goto('/?stats');
    // The page's arrows loaded first: a delete of an arrow it does not hold yet would be dropped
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

// The test's two bricks made at an empty corner, the page centred on them at 100 %
async function twoBricks(
  page: Page,
  name: string,
): Promise<{ corner: Place; a: number; b: number; screen: Screen }> {
  const corner = await emptyCorner();
  const made = [
    brick(corner.x + A.dx, corner.y + A.dy, A.width, A.height, `${name} A`),
    brick(corner.x + B.dx, corner.y + B.dy, B.width, B.height, `${name} B`),
  ];
  const ids = await create(page, made);
  const screen = await centreOn(page, corner.x + 280, corner.y + 140);
  await arrowsLoaded(page);
  const a = ids.get(`${name} A`) ?? 0;
  const b = ids.get(`${name} B`) ?? 0;
  // Both bricks held by the page (their chunk baked or their changes polled): an arrow's end on
  // a brick the page does not hold is made free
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

  return { corner, a, b, screen };
}

// How many keys the page's selection holds
const selectedCount = (page: Page): Promise<number | undefined> =>
  page.evaluate(
    () =>
      (window as unknown as { __selection?: { selected: Set<string> } }).__selection?.selected.size,
  );

// An arrow from A's right side to B's left side, made through the page and saved
async function linked(page: Page, a: number, b: number, route = ROUTE_ELBOW): Promise<void> {
  await page.evaluate(
    ({ from, to, endHead, route }) => {
      (window as unknown as { __board?: { apply: (changes: unknown[]) => void } }).__board?.apply([
        {
          op: 'create',
          kind: 'arrow',
          ref: 'a:test',
          arrow: {
            start: { brick: `#${String(from)}`, side: 1, at: 0.5, x: 0, y: 0 },
            end: { brick: `#${String(to)}`, side: 3, at: 0.5, x: 0, y: 0 },
            width: 1,
            dashed: false,
            startHead: 0,
            endHead,
            route,
            bends: [],
          },
        },
      ]);
    },
    { from: a, to: b, endHead: HEAD_ARROW, route },
  );
  await savedChanges(page);
}

// The one arrow saved
const saved = async (): Promise<ArrowRow | undefined> => (await arrows())[0];

// The arrow selected by a click on its line at a screen point, its inspector shown
async function selectAt(page: Page, line: Place): Promise<void> {
  await page.mouse.click(line.x, line.y);
  await expect.poll(() => selectedCount(page)).toBe(1);
  await expect(page.getByRole('complementary', { name: 'Inspector' })).toBeVisible();
}

test('turns an arrow curved and straight from the inspector, kept and shown on a second page', async ({
  page,
}) => {
  const { corner, a, b, screen } = await twoBricks(page, 'Courbe');
  const at = (x: number, y: number) => onScreen(screen, corner.x + x, corner.y + y);

  try {
    await linked(page, a, b);
    // The elbow's vertical piece passes at x = 280; the S of a curve, between the anchors at
    // (160, 40) and (400, 240), passes through their middle (280, 140) but not there
    const elbowOnly = at(280, 60);
    await expect.poll(() => inked(page, elbowOnly, true)).toBe(true);

    await selectAt(page, at(283, 140));
    await (await section(page, 'Route')).getByRole('button', { name: 'Curved' }).click();
    await expect.poll(async () => (await saved())?.route).toBe(ROUTE_CURVED);
    await expect(
      (await section(page, 'Route')).getByRole('button', { name: 'Curved' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await savedChanges(page);

    const away = at(280, -120);
    await page.mouse.click(away.x, away.y);
    await expect.poll(() => inked(page, elbowOnly, true)).toBe(false);
    expect(await inked(page, at(280, 140), false)).toBe(true);

    // A second page shows it within 3 s
    const other = await page.context().newPage();
    await other.goto('/?stats');
    await expect
      .poll(
        () =>
          other.evaluate(() => {
            const board = (
              window as unknown as {
                __board?: { arrows: { all: Iterable<{ fields: { route: number } | null }> } };
              }
            ).__board;
            return board ? [...board.arrows.all].map((entry) => entry.fields?.route) : [];
          }),
        { timeout: OTHER_PAGE_MS + 2_000 },
      )
      .toEqual([ROUTE_CURVED]);
    await other.close();

    // Reloaded: still a curve
    const reloaded = await centreOn(page, corner.x + 280, corner.y + 140);
    const again = (x: number, y: number) => onScreen(reloaded, corner.x + x, corner.y + y);
    await expect.poll(() => inked(page, again(280, 140), false)).toBe(true);
    expect(await inked(page, again(280, 60), true)).toBe(false);

    // Straight: one line from anchor to anchor, through (220, 90); undone (this page's history,
    // since the reload), curved again
    await selectAt(page, again(283, 140));
    await (await section(page, 'Route')).getByRole('button', { name: 'Straight' }).click();
    await expect.poll(async () => (await saved())?.route).toBe(ROUTE_STRAIGHT);
    expect(await inked(page, again(220, 90), false, SELECTED)).toBe(true);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await saved())?.route).toBe(ROUTE_CURVED);
  } finally {
    await cleanUp(page, [a, b]);
  }
});

test('shapes a curve by its pill, the point kept as a brick moves', async ({ page }) => {
  const { corner, a, b, screen } = await twoBricks(page, 'Point');
  const at = (x: number, y: number) => onScreen(screen, corner.x + x, corner.y + y);

  try {
    await linked(page, a, b, ROUTE_CURVED);
    const middle = at(280, 140);
    await selectAt(page, { x: middle.x + 2, y: middle.y });

    // The pill at the curve's middle dragged up: the curve through the pointer at each frame
    const to = at(300, 20);
    await page.mouse.move(middle.x, middle.y);
    await page.mouse.down();
    await page.mouse.move(middle.x + 10, middle.y - 30, { steps: 3 });
    await page.mouse.move(to.x, to.y, { steps: 6 });
    await expect.poll(() => inked(page, to, false, SELECTED)).toBe(true);
    await page.mouse.up();
    await savedChanges(page);
    await expect
      .poll(async () => ((await saved())?.bends ?? []).map(Math.round))
      .toEqual([corner.x + 300, corner.y + 20].map(Math.round));

    // B dragged down 100 px: the point stays where it is
    await page.mouse.click(at(280, -120).x, at(280, -120).y);
    const bMiddle = at(B.dx + B.width / 2, B.dy + B.height / 2);
    await page.mouse.move(bMiddle.x, bMiddle.y);
    await page.mouse.down();
    await page.mouse.move(bMiddle.x, bMiddle.y + 100, { steps: 8 });
    await page.mouse.up();
    await savedChanges(page);
    await expect
      .poll(async () => ((await saved())?.bends ?? []).map(Math.round))
      .toEqual([corner.x + 300, corner.y + 20].map(Math.round));
    await page.mouse.click(at(280, -120).x, at(280, -120).y);
    await expect.poll(() => inked(page, to, false)).toBe(true);
  } finally {
    await cleanUp(page, [a, b]);
  }
});

test('chooses a hollow triangle and a crow’s foot in the pickers, swaps them, undoes each', async ({
  page,
}) => {
  const { corner, a, b, screen } = await twoBricks(page, 'Têtes');
  const at = (x: number, y: number) => onScreen(screen, corner.x + x, corner.y + y);

  try {
    await linked(page, a, b);
    await selectAt(page, at(283, 140));

    // The end's picker: Arrow shown, Triangle chosen
    const ends = await section(page, 'Ends');
    await ends.getByRole('button', { name: 'End head: Arrow' }).click();
    await ends
      .getByRole('group', { name: 'End heads' })
      .getByRole('button', { name: 'Triangle' })
      .click();
    await expect.poll(async () => (await saved())?.end_head).toBe(HEAD_TRIANGLE);

    // The start's picker: Many chosen
    await ends.getByRole('button', { name: 'Start head: None' }).click();
    await ends
      .getByRole('group', { name: 'Start heads' })
      .getByRole('button', { name: 'Many', exact: true })
      .click();
    await expect.poll(async () => (await saved())?.start_head).toBe(HEAD_MANY);

    // Unselected, in the ink: the triangle's inside is the board, its outline drawn; the crow's
    // foot's upper prong reaches A's side 8 units above the line
    await page.mouse.click(at(280, -120).x, at(280, -120).y);
    await page.waitForTimeout(200);
    const board = rgb(BOARD_BACKGROUND);
    await expect
      .poll(async () => distance(await colourAt(page, at(B.dx - 10, B.dy + B.height / 2)), board))
      .toBeLessThanOrEqual(TOLERANCE);
    expect(await inked(page, at(B.dx - 15, B.dy + B.height / 2), true)).toBe(true);
    expect(await inked(page, at(A.width + 1.5, A.height / 2 - 8), false)).toBe(true);

    // Swapped: the crow's foot at the end, the triangle at the start; undone, back
    await selectAt(page, at(283, 140));
    await (await section(page, 'Ends')).getByRole('button', { name: 'Swap heads' }).click();
    await expect
      .poll(async () => {
        const row = await saved();
        return [row?.start_head, row?.end_head];
      })
      .toEqual([HEAD_TRIANGLE, HEAD_MANY]);
    await page.keyboard.press('Control+z');
    await expect
      .poll(async () => {
        const row = await saved();
        return [row?.start_head, row?.end_head];
      })
      .toEqual([HEAD_MANY, HEAD_TRIANGLE]);
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await expect
      .poll(async () => {
        const row = await saved();
        return [row?.start_head, row?.end_head];
      })
      .toEqual([HEAD_NONE, HEAD_ARROW]);
  } finally {
    await cleanUp(page, [a, b]);
  }
});
