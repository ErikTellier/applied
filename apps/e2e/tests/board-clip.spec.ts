// A frame that clips what it holds (docs/specs/layouts-without-limits.md, step 3), with the real
// mouse and keyboard at zoom 100 %: the inspector's Clip content cuts a box to its frame's outline,
// an arrow between two boxes with it; what is cut is met neither by a click nor by a marquee; a box
// dragged is drawn whole until it is dropped; an undo shows it all again; a reload keeps it cut.
// The test works left of the board, where it is empty, and deletes what it made.
import { BRICK_FILLS, SHAPE_FRAME } from '@applied/contracts/brick';
import { expect, test, type Page } from '../support/test.js';
import {
  distance,
  isBoard,
  query,
  rgb,
  savedChanges,
  TOLERANCE,
  viewAt,
} from '../support/board-view.js';
import { inspector, shown } from '../support/inspector.js';
import {
  brick,
  colourAt,
  create,
  emptyCorner,
  FILL,
  type Hooks,
  onScreen,
  type Place,
  remove,
  type Screen,
} from '../support/test-bricks.js';

// Whether the box's fill is drawn at a board point, and whether the empty board is
async function shows(page: Page, screen: Screen, at: Place): Promise<boolean> {
  const colour = await colourAt(page, onScreen(screen, at.x, at.y));
  return distance(colour, rgb(BRICK_FILLS[FILL])) <= TOLERANCE;
}

async function clear(page: Page, screen: Screen, at: Place): Promise<boolean> {
  return isBoard(await colourAt(page, onScreen(screen, at.x, at.y)));
}

async function clickAt(page: Page, screen: Screen, at: Place): Promise<void> {
  const point = onScreen(screen, at.x, at.y);
  await page.mouse.click(point.x, point.y);
}

const selected = (page: Page): Promise<string[]> =>
  page.evaluate(() => [...((window as unknown as Hooks).__selection?.selected ?? [])]);

const clipOf = async (id: number | undefined): Promise<number | undefined> =>
  (await query<{ clip: number }>('SELECT clip FROM brick WHERE id = ?1', [id]))[0]?.clip;

test('cuts what a frame holds to its outline, for the eye and for the pointer', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const at = (x: number, y: number): Place => ({ x: corner.x + x, y: corner.y + y });
  const ids = await create(page, [
    { ...brick(corner.x, corner.y, 300, 200, 'Clipping', SHAPE_FRAME), fill: 0, parent: null },
    { ...brick(corner.x + 200, corner.y + 40, 160, 80, 'Overflows'), parent: 'test-0' },
  ]);
  const frame = ids.get('Clipping');
  const child = `#${String(ids.get('Overflows'))}`;
  // On the box: past the frame's edge, and in the frame
  const past = at(340, 50);
  const within = at(230, 50);

  try {
    let screen = await viewAt(page, corner.x + 200, corner.y + 100);
    expect(await shows(page, screen, past)).toBe(true);

    // The button, beside the corners, in the panel of the frame met by its border
    await clickAt(page, screen, at(100, 1));
    const button = inspector(page).getByRole('button', { name: 'Clip content' });
    await expect(await shown(page, button, 'Clip content')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await button.click();
    await savedChanges(page);
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(await clipOf(frame)).toBe(1);
    await expect.poll(() => clear(page, screen, past)).toBe(true);
    expect(await shows(page, screen, within)).toBe(true);

    // Nothing to meet where it is cut; the box itself where it is seen
    await clickAt(page, screen, past);
    expect(await selected(page)).toEqual([]);
    await clickAt(page, screen, within);
    expect(await selected(page)).toEqual([child]);
    await page.keyboard.press('Escape');

    // A marquee round what is seen of the box holds it; one round what is cut holds nothing
    const sweep = async (from: Place, to: Place): Promise<string[]> => {
      const a = onScreen(screen, from.x, from.y);
      const b = onScreen(screen, to.x, to.y);
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move(b.x, b.y, { steps: 4 });
      await page.mouse.up();
      return selected(page);
    };
    expect(await sweep(at(420, 20), at(310, 140))).toEqual([]);
    expect(await sweep(at(320, 20), at(150, 140))).toEqual([child]);

    // Dragged, it is whole; dropped, it is cut again
    const from = onScreen(screen, within.x, within.y);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x, from.y + 30, { steps: 5 });
    await expect.poll(() => shows(page, screen, at(340, 90))).toBe(true);
    await page.mouse.up();
    await savedChanges(page);
    await expect.poll(() => clear(page, screen, at(340, 90))).toBe(true);
    expect(await shows(page, screen, at(230, 90))).toBe(true);

    // Undone twice: the drag, then the setting
    await page.keyboard.press('Control+z');
    await expect.poll(() => shows(page, screen, within)).toBe(true);
    expect(await clear(page, screen, past)).toBe(true);
    await page.keyboard.press('Control+z');
    await expect.poll(() => shows(page, screen, past)).toBe(true);
    await savedChanges(page);
    expect(await clipOf(frame)).toBe(0);
    await page.keyboard.press('Control+y');
    await expect.poll(() => clear(page, screen, past)).toBe(true);
    await savedChanges(page);

    // From the server: cut as it was
    screen = await viewAt(page, corner.x + 200, corner.y + 100);
    await expect.poll(() => shows(page, screen, within)).toBe(true);
    expect(await clear(page, screen, past)).toBe(true);
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('cuts an arrow whose both ends are in the frame, and not one that leaves it', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const at = (x: number, y: number): Place => ({ x: corner.x + x, y: corner.y + y });
  const ids = await create(page, [
    {
      ...brick(corner.x, corner.y, 200, 200, 'Arrows', SHAPE_FRAME),
      fill: 0,
      parent: null,
      clip: true,
    },
    { ...brick(corner.x + 20, corner.y + 40, 60, 40, 'From'), parent: 'test-0' },
    { ...brick(corner.x + 320, corner.y + 40, 60, 40, 'Hidden'), parent: 'test-0' },
    { ...brick(corner.x + 320, corner.y + 120, 60, 40, 'Outside'), parent: null },
    { ...brick(corner.x + 20, corner.y + 120, 60, 40, 'Leaves'), parent: 'test-0' },
  ]);

  try {
    await page.evaluate(
      (pairs) => {
        const end = (key: string, side: number) => ({ brick: key, side, at: 0.5, x: 0, y: 0 });
        (window as unknown as Hooks).__board?.apply(
          pairs.map(([from, to], i) => ({
            op: 'create',
            kind: 'arrow',
            ref: `a:clip-${String(i)}`,
            arrow: {
              start: end(from, 1),
              end: end(to, 3),
              width: 2,
              dashed: false,
              startHead: 0,
              endHead: 0,
              route: 0,
              bends: [],
              text: '',
              textSize: 1,
              labelAt: 0.5,
              color: 0,
              groups: [],
              locked: false,
            },
          })),
        );
      },
      [
        [`#${String(ids.get('From'))}`, `#${String(ids.get('Hidden'))}`],
        [`#${String(ids.get('Leaves'))}`, `#${String(ids.get('Outside'))}`],
      ] as [string, string][],
    );
    await savedChanges(page);
    const screen = await viewAt(page, corner.x + 200, corner.y + 100);

    // The first stops at the frame's edge; the second goes on
    await expect.poll(() => clear(page, screen, at(140, 60))).toBe(false);
    expect(await clear(page, screen, at(260, 60))).toBe(true);
    expect(await clear(page, screen, at(350, 60))).toBe(true);
    expect(await clear(page, screen, at(260, 140))).toBe(false);
  } finally {
    const arrows = await query<{ id: number }>('SELECT id FROM arrow ORDER BY id DESC LIMIT 2', []);
    await page.evaluate(
      (gone) => {
        (window as unknown as Hooks).__board?.apply(
          gone.map((id) => ({ op: 'delete', kind: 'arrow', id })),
        );
      },
      arrows.map(({ id }) => `a#${String(id)}`),
    );
    await savedChanges(page);
    await remove(page, [...ids.values()]);
  }
});
