// Rotation as a person uses it (docs/specs/rotation.md, Tests and benchmark), with the real mouse
// and keyboard, at zoom 100 %: the handle above a box turns it a quarter (its fill where its turned
// corners lie, not where its unturned sides were), saved and read again after a reload; Shift goes
// by 15°; the inspector's Angle field and its quarter turns; two boxes turned together about their
// centre; Ctrl+Z puts them back. The test works left of the board, where it is empty, and deletes
// what it made.
import { expect, test, type Page } from '../support/test.js';
import { inspector, shown } from '../support/inspector.js';
import { query, savedChanges, viewAt } from '../support/board-view.js';
import {
  brick,
  create,
  emptyCorner,
  filled,
  onScreen,
  remove,
  type Place,
  type Screen,
} from '../support/test-bricks.js';
import { hideWrapped, section } from '../support/ribbon.js';

interface Row {
  text: string;
  x: number;
  y: number;
  angle: number;
}

// The boxes saved holding these texts
async function saved(texts: readonly string[]): Promise<Row[]> {
  return query<Row>(
    `SELECT text, x, y, angle FROM brick WHERE text IN (SELECT value FROM json_each(?1))
      ORDER BY text`,
    [texts],
  );
}

// The rotation handle of a box selected alone, on the screen: above its own top middle, by half its
// height and 56 px (clear of the quick-connect handle), turned with it
function handleOf(
  screen: Screen,
  box: { x: number; y: number; width: number; height: number },
  angle: number,
): Place {
  const centre = onScreen(screen, box.x + box.width / 2, box.y + box.height / 2);
  const reach = (box.height / 2) * screen.view.scale + 56;
  const turn = angle * 2 * Math.PI;
  return { x: centre.x + reach * Math.sin(turn), y: centre.y - reach * Math.cos(turn) };
}

// A drag of the real mouse from one screen point to another, Shift held or not
async function drag(page: Page, from: Place, to: Place, shift = false): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();

  if (shift) {
    await page.keyboard.down('Shift');
  }

  await page.mouse.move(to.x, to.y, { steps: 8 });

  if (shift) {
    await page.keyboard.up('Shift');
  }

  await page.mouse.up();
}

// Whether the board shows the box's fill at a board point: one probe of the size of a pixel
async function fillAt(page: Page, screen: Screen, x: number, y: number): Promise<boolean> {
  return filled(page, screen, brick(x - 0.5, y - 0.5, 1, 1, ''));
}

const TEXTS = ['Turned', 'Other'];

test('turns a box by its handle, by steps, by the Angle row, with another, and back', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const a = brick(corner.x, corner.y, 200, 100, 'Turned');
  const b = brick(corner.x + 400, corner.y, 100, 100, 'Other');
  const ids = await create(page, [a, b]);

  try {
    let screen = await viewAt(page, corner.x + 250, corner.y + 50);
    const centre = onScreen(screen, corner.x + 100, corner.y + 50);

    // A selected: its handle dragged to its right turns it a quarter, clockwise
    await page.mouse.click(centre.x, centre.y);
    await drag(page, handleOf(screen, a, 0), { x: centre.x + 150, y: centre.y });
    await savedChanges(page);
    expect((await saved(['Turned']))[0]).toMatchObject({ x: corner.x, y: corner.y, angle: 0.25 });

    // Drawn turned: filled 80 units below its centre (its turned height is 200), not 80 right of
    // it (its turned width is 100); the same after a reload
    for (const reload of [false, true]) {
      if (reload) {
        await page.reload();
        screen = await viewAt(page, corner.x + 250, corner.y + 50);
      }

      expect(await fillAt(page, screen, corner.x + 100, corner.y + 50 + 80)).toBe(true);
      expect(await fillAt(page, screen, corner.x + 100 + 80, corner.y + 50)).toBe(false);
    }

    // Shift: the handle dragged towards 50° stops at 45°
    await page.mouse.click(centre.x, centre.y);
    const at50 = (50 / 360) * 2 * Math.PI;
    await drag(
      page,
      handleOf(screen, a, 0.25),
      { x: centre.x + 150 * Math.sin(at50), y: centre.y - 150 * Math.cos(at50) },
      true,
    );
    await savedChanges(page);
    expect((await saved(['Turned']))[0]?.angle).toBe(0.125);

    // The Angle field: 30 typed; the right quarter turn adds 90°
    const layout = await section(page, 'Layout');
    const field = layout.getByRole('textbox', { name: 'Angle', exact: true });
    await expect(await shown(page, field, 'Angle')).toHaveValue('45°');
    await field.fill('30');
    await field.press('Enter');
    await savedChanges(page);
    expect((await saved(['Turned']))[0]?.angle).toBeCloseTo(30 / 360, 4);
    await layout.getByRole('button', { name: 'Turn a quarter right' }).click();
    await savedChanges(page);
    expect((await saved(['Turned']))[0]?.angle).toBeCloseTo(120 / 360, 4);
    await expect(field).toHaveValue('120°');

    // Straightened, then both turned a quarter right about their common centre (250, 50 from
    // the corner): Other's centre (450, 50) goes to (250, 250)
    await field.fill('0');
    await field.press('Enter');
    await savedChanges(page);
    // The line's wrapped items hidden again, so the click reaches the board under them
    await hideWrapped(page);
    await page.keyboard.down('Shift');
    const other = onScreen(screen, corner.x + 450, corner.y + 50);
    await page.mouse.click(other.x, other.y);
    await page.keyboard.up('Shift');
    await (
      await shown(
        page,
        inspector(page).getByRole('button', { name: 'Turn a quarter right' }),
        'Angle',
      )
    ).click();
    await savedChanges(page);
    const both = await saved(TEXTS);
    expect(both.map((row) => [row.text, row.x - corner.x, row.y - corner.y, row.angle])).toEqual([
      ['Other', 200, 200, 0.25],
      ['Turned', 150, -150, 0.25],
    ]);

    // Ctrl+Z puts them back where they were
    await page.mouse.move(10, 10);
    await page.keyboard.press('Control+z');
    await savedChanges(page);
    expect(
      (await saved(TEXTS)).map((row) => [row.text, row.x - corner.x, row.y - corner.y, row.angle]),
    ).toEqual([
      ['Other', 400, 0, 0],
      ['Turned', 0, 0, 0],
    ]);
  } finally {
    await remove(page, [...ids.values()]);
  }
});
