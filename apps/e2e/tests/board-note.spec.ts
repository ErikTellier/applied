// Notes as a person meets them (criteria 1, 2, 8 and 10 of docs/specs/note.md), with the real mouse
// and keyboard, on the board of E2E_SQUARES bricks at zoom 100 %:
// - N and a click make a yellow, borderless note of 200 × 200 centred there, its text of size L
//   typed at once, the tool back to Select; it is saved as a note, kept after a reload and shown
//   by a second page;
// - it is drawn with square corners and a shadow below it, outside its box, where a click does not
//   select it;
// - a long sentence keeps its width and grows it downward.
// Each test works left of the board, where it is empty, and deletes what it made.
import { BRICK_FILLS, SHAPE_NOTE } from '@applied/contracts/brick';
import { expect, test } from '../support/test.js';
import { E2E } from '../servers.js';
import {
  distance,
  isBoard,
  query,
  rgb,
  savedChanges,
  TOLERANCE,
  viewAt,
} from '../support/board-view.js';
import {
  colourAt,
  emptyCorner,
  fieldsOn,
  onScreen,
  remove,
  rowAt,
  type Hooks,
} from '../support/test-bricks.js';
import { dockTool } from '../support/commands.js';

// How soon a second page shows a change, in ms
const OTHER_PAGE_MS = 3_000;

// A note's fill (BRICK_FILLS[4], yellow) and text size (L)
const NOTE_FILL = 4;
const NOTE_TEXT_SIZE = 2;

interface Row {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  fill: number;
  border: number;
  text_size: number;
  shape: number;
  hand_sized: number;
  text: string;
}

// The bricks saved holding these texts
const savedOf = (texts: readonly string[]): Promise<Row[]> =>
  query<Row>(
    `SELECT id, x, y, width, height, fill, border, text_size, shape, hand_sized, text
       FROM brick WHERE text IN (SELECT value FROM json_each(?1)) ORDER BY id`,
    [texts],
  );

const selected = (page: import('@playwright/test').Page): Promise<string[]> =>
  page.evaluate(() => [...((window as unknown as Hooks).__selection?.selected ?? [])]);

test('drops a yellow note with N, drawn with its shadow, kept after a reload and on a second page', async ({
  page,
  browser,
}) => {
  const corner = await emptyCorner();
  const text = 'Rappeler le client';
  const screen = await viewAt(page, corner.x, corner.y, { texts: false });
  const at = (x: number, y: number) => onScreen(screen, x, y);
  const context = await browser.newContext({ baseURL: E2E.baseUrl, viewport: page.viewportSize() });
  const other = await context.newPage();
  await viewAt(other, corner.x, corner.y, { texts: false });

  try {
    // A click: a note of 200 × 200 centred on it, its text open at once, Select back
    await page.keyboard.press('n');
    await expect(dockTool(page, 'Note (N)')).toHaveAttribute('aria-pressed', 'true');
    const click = at(corner.x, corner.y);
    await page.mouse.click(click.x, click.y);
    await page.keyboard.type(text);
    await expect(dockTool(page, 'Select (V)')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await savedChanges(page);

    const [note] = await savedOf([text]);
    expect(note).toMatchObject({
      x: corner.x - 100,
      y: corner.y - 100,
      width: 200,
      height: 200,
      fill: NOTE_FILL,
      border: 0,
      text_size: NOTE_TEXT_SIZE,
      shape: SHAPE_NOTE,
      hand_sized: 0,
    });

    // Its fill to its square corner, no border; below it the shadow, darker than the board; above
    // it and beside its top, the board
    await page.mouse.move(5, 5);
    const left = corner.x - 100;
    const top = corner.y - 100;
    const fill = rgb(BRICK_FILLS[NOTE_FILL]);
    expect(distance(await colourAt(page, at(left + 2, top + 2)), fill)).toBeLessThanOrEqual(
      TOLERANCE,
    );
    expect(distance(await colourAt(page, at(left + 100, top + 1)), fill)).toBeLessThanOrEqual(
      TOLERANCE,
    );
    expect(isBoard(await colourAt(page, at(left + 100, top - 6)))).toBe(true);
    // The brightest pixel of a row (the grid's dots are darker): just below the note, the shadow
    // darkens the board by some levels; far below, the board as it is
    const brightest = async (y: number): Promise<number> => {
      const from = at(left + 60, y);
      const row = await rowAt(page, from.x, from.y, 80);
      return Math.max(
        ...row.map((colour: number[]) => (colour[0] ?? 0) + (colour[1] ?? 0) + (colour[2] ?? 0)),
      );
    };
    const board = await brightest(top + 200 + 60);
    expect(await brightest(top + 200 + 4)).toBeLessThan(board - 3 * 6);
    expect(await brightest(top + 200 + 30)).toBeGreaterThan(board - 3 * 2);

    // A click on the shadow selects nothing; on the note, the note
    const below = at(left + 100, top + 200 + 6);
    await page.mouse.click(below.x, below.y);
    expect(await selected(page)).toEqual([]);
    const centre = at(corner.x, corner.y);
    await page.mouse.click(centre.x, centre.y);
    // The note, by its id or the page's reference while it is not baked yet
    expect(await selected(page)).toHaveLength(1);
    // The inspector names its kind
    await expect(
      page.getByRole('complementary', { name: 'Inspector' }).locator('.shell-insp-kind'),
    ).toHaveText('Note');

    // The second page shows it as a note within 3 s
    await expect
      .poll(async () => (await fieldsOn(other, note?.id ?? 0))?.shape, { timeout: OTHER_PAGE_MS })
      .toBe(SHAPE_NOTE);

    // Kept after a reload
    await viewAt(page, corner.x, corner.y);
    expect(await fieldsOn(page, note?.id ?? 0)).toMatchObject({
      shape: SHAPE_NOTE,
      fill: NOTE_FILL,
      handSized: false,
      text,
    });
  } finally {
    await context.close();
    await remove(
      page,
      (await savedOf([text])).map((row) => row.id),
    );
  }
});

test('keeps a note’s width as its text grows, and grows it downward', async ({ page }) => {
  const corner = await emptyCorner();
  const text =
    'Rappeler le client mardi pour les remboursements, le nouveau contrat et la facture de mars, ' +
    'puis envoyer le compte rendu à toute l’équipe avant la réunion de jeudi matin';
  const screen = await viewAt(page, corner.x, corner.y, { texts: false });
  const at = (x: number, y: number) => onScreen(screen, x, y);

  try {
    await page.keyboard.press('n');
    const click = at(corner.x, corner.y - 150);
    await page.mouse.click(click.x, click.y);
    await page.keyboard.type(text);
    await page.keyboard.press('Escape');
    await savedChanges(page);

    const [note] = await savedOf([text]);
    expect(note).toMatchObject({ x: corner.x - 100, y: corner.y - 250, width: 200 });
    expect(note?.height).toBeGreaterThan(200);
  } finally {
    await remove(
      page,
      (await savedOf([text])).map((row) => row.id),
    );
  }
});
