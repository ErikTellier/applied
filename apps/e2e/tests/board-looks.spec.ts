// Shape settings as a person uses them (docs/specs/shape-settings.md, Tests), with the real mouse
// at zoom 100 %: a rectangle turned into an input/output parallelogram by its preset and given a
// fill opacity in the inspector, saved, drawn leaning (the board seen beside its slant) and met
// only inside its outline, kept after a reload; an ellipse resized down to a 16 × 16 dot by its
// corner handle and an arrow drawn from it with the A tool. The test works left of the board,
// where it is empty, and deletes what it made.
import { SHAPE_ELLIPSE, SHAPE_RECTANGLE } from '@applied/contracts/brick';
import { DEFAULT_LOOK, packLook } from '@applied/contracts/look';
import { expect, test, type Page } from '@playwright/test';
import { isBoard, pixelsOf, query, savedChanges, viewAt } from '../support/board-view.js';
import { brick, create, emptyCorner, onScreen, remove } from '../support/test-bricks.js';
import { section } from '../support/ribbon.js';

interface Hooks {
  __board?: { apply: (changes: unknown[]) => void };
  __selection?: { selected: Set<string> };
}

interface Row {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  look: number;
}

// How far out from a corner the resize handle is grabbed, in CSS pixels (board-selection.spec.ts)
const HANDLE_PX = 4.75;

// A brick saved, by id
async function saved(id: number): Promise<Row | undefined> {
  const [row] = await query<Row>('SELECT id, x, y, width, height, look FROM brick WHERE id = ?1', [
    id,
  ]);
  return row;
}

// The arrows saved whose start lies on one of these bricks
const arrowsFrom = (ids: number[]): Promise<{ id: number }[]> =>
  query('SELECT id FROM arrow WHERE start_brick IN (SELECT value FROM json_each(?1))', [ids]);

// The keys the page has selected
const selectedKeys = (page: Page): Promise<string[]> =>
  page.evaluate(() => [...((window as unknown as Hooks).__selection?.selected ?? [])]);

// Every arrow from these bricks deleted through the page, then the bricks
async function cleanUp(page: Page, ids: number[]): Promise<void> {
  const left = await arrowsFrom(ids);

  if (left.length > 0) {
    await page.goto('/?stats');
    await page.waitForFunction(() => performance.getEntriesByName('board:arrows').length > 0);
    await page.evaluate(
      (gone) => {
        (window as unknown as Hooks).__board?.apply(
          gone.map((id) => ({ op: 'delete', kind: 'arrow', id })),
        );
      },
      left.map((row) => row.id),
    );
    await savedChanges(page);
  }

  await remove(page, ids);
}

test('leans a rectangle into an input/output, sees through its fill, and meets it on its outline', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const box = brick(corner.x, corner.y, 200, 100, 'Read the order');
  const ids = await create(page, [box]);
  const id = ids.get(box.text) ?? 0;

  try {
    const screen = await viewAt(page, corner.x + 100, corner.y + 50);
    const at = (x: number, y: number) => onScreen(screen, x, y);

    // Selected, then the Input / output preset and an opacity of 50 %
    const inside = at(corner.x + 100, corner.y + 50);
    await page.mouse.click(inside.x, inside.y);
    await (
      await section(page, 'Outline')
    )
      .getByRole('button', { name: 'Input / output', exact: true })
      .click();
    await (
      await section(page, 'Opacity')
    )
      .getByRole('group', { name: 'Fill opacity' })
      .getByRole('button', { name: '50 %', exact: true })
      .click();
    await savedChanges(page);
    expect((await saved(id))?.look).toBe(packLook({ ...DEFAULT_LOOK, slant: 1, opacity: 2 }));

    // Drawn leaning: its top's left end is the board (the slant is 15 units in at the top), its
    // middle is not
    await page.keyboard.press('Escape');
    const topLeft = at(corner.x + 4, corner.y + 4);
    const pixels = await pixelsOf(page, { x: topLeft.x, y: topLeft.y, width: 100, height: 50 });
    expect(isBoard(pixels(0, 0))).toBe(true);
    expect(isBoard(pixels(96, 46))).toBe(false);

    // A click beside the slant meets nothing; one inside meets it
    await page.mouse.click(topLeft.x, topLeft.y);
    expect(await selectedKeys(page)).toEqual([]);
    await page.mouse.click(inside.x, inside.y);
    expect(await selectedKeys(page)).toHaveLength(1);

    // After a reload, the inspector shows its slant and its opacity
    await viewAt(page, corner.x + 100, corner.y + 50);
    await page.mouse.click(inside.x, inside.y);
    await expect(
      (await section(page, 'Outline'))
        .getByRole('group', { name: 'Slant' })
        .getByRole('button', { name: '15', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(
      (await section(page, 'Outline')).getByRole('button', { name: 'Input / output', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(
      (await section(page, 'Opacity'))
        .getByRole('group', { name: 'Fill opacity' })
        .getByRole('button', { name: '50 %', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
  } finally {
    await remove(page, [id]);
  }
});

test('resizes an ellipse down to a 16 × 16 dot and draws an arrow from it', async ({ page }) => {
  const corner = await emptyCorner();
  const dot = { ...brick(corner.x, corner.y, 80, 80, 'Start'), shape: SHAPE_ELLIPSE };
  const target = {
    ...brick(corner.x + 300, corner.y, 120, 80, 'First state'),
    shape: SHAPE_RECTANGLE,
  };
  const ids = await create(page, [dot, target]);
  const dotId = ids.get(dot.text) ?? 0;

  try {
    const screen = await viewAt(page, corner.x + 200, corner.y + 40);
    const at = (x: number, y: number) => onScreen(screen, x, y);

    // Selected, then its bottom-right handle dragged up and left past its least side
    const inside = at(corner.x + 40, corner.y + 40);
    await page.mouse.click(inside.x, inside.y);
    const handle = at(corner.x + 80, corner.y + 80);
    await page.mouse.move(handle.x + HANDLE_PX, handle.y + HANDLE_PX);
    await page.mouse.down();
    await page.mouse.move(handle.x + HANDLE_PX - 70, handle.y + HANDLE_PX - 70, { steps: 8 });
    await page.mouse.move(handle.x + HANDLE_PX - 64, handle.y + HANDLE_PX - 64, { steps: 2 });
    await page.mouse.up();
    await savedChanges(page);
    // Within the half unit the pointer's pixels round to
    const small = await saved(dotId);
    expect(small?.x).toBe(corner.x);
    expect(small?.y).toBe(corner.y);
    expect(small?.width ?? 0).toBeCloseTo(16, 0);
    expect(small?.height ?? 0).toBeCloseTo(16, 0);

    // An arrow from the dot's centre to the state, with the A tool
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => performance.getEntriesByName('board:arrows').length > 0);
    const from = at(corner.x + 8, corner.y + 8);
    const to = at(corner.x + 304, corner.y + 40);
    await page.keyboard.press('a');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 10 });
    await page.mouse.up();
    await savedChanges(page);
    expect(await arrowsFrom([dotId])).toHaveLength(1);
  } finally {
    await cleanUp(page, [...ids.values()]);
  }
});
