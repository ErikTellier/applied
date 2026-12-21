// The looks of a text and the pins as a person uses them (docs/specs/inspector-looks.md, items 13 to
// 18), left of the board where it is empty, with the real mouse at 100 %:
// - a child pinned right, by the inspector's square, follows its frame's edge as it is dragged wider,
//   one undo giving both back, and a reload keeping them;
// - a text cut at two lines ends in "…", keeps what was typed, whole in its editor;
// - the browser and the GPU draw the letters' spacing, the capitals, the place from top to bottom,
//   the cut and the two rules the same, at the zoom where either draws them.
import { SHAPE_FRAME } from '@applied/contracts/brick';
import { expect, test, type Page } from '../support/test.js';
import { query, savedChanges, viewAt, zoomTo } from '../support/board-view.js';
import { inspector, typeInto } from '../support/inspector.js';
import { brick, create, emptyCorner, onScreen, remove } from '../support/test-bricks.js';
import { card, expectSame, HEIGHT, inksAt, WIDTH } from '../support/text-inks.js';

interface Row {
  x: number;
  width: number;
  text: string;
  styleMore: string;
  layoutMore: string;
}

const saved = async (id: number | undefined): Promise<Row | undefined> =>
  (
    await query<Row>(
      'SELECT x, width, text, style_more AS styleMore, layout_more AS layoutMore FROM brick WHERE id = ?1',
      [id],
    )
  )[0];

async function advanced(page: Page): Promise<void> {
  const button = page.getByRole('button', { name: 'Advanced', exact: true });

  if ((await button.count()) > 0 && (await button.getAttribute('aria-pressed')) !== 'true') {
    await button.click();
  }
}

test('keeps a child pinned right at its frame’s edge as the frame is dragged wider', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const ids = await create(page, [
    { ...brick(corner.x, corner.y, 300, 200, 'Pinning', SHAPE_FRAME), fill: 0, parent: null },
    { ...brick(corner.x + 180, corner.y + 40, 100, 60, 'Pinned right'), parent: 'test-0' },
    { ...brick(corner.x + 20, corner.y + 40, 100, 60, 'Left there'), parent: 'test-0' },
  ]);
  const [frame, child, other] = ['Pinning', 'Pinned right', 'Left there'].map((name) =>
    ids.get(name),
  );

  try {
    const screen = await viewAt(page, corner.x + 250, corner.y + 100);
    const at = (x: number, y: number) => onScreen(screen, corner.x + x, corner.y + y);
    const inside = at(190, 50);
    await page.mouse.click(inside.x, inside.y);
    await advanced(page);

    // From left to both, then the left let go: the right alone
    const square = inspector(page).getByRole('group', { name: 'Pins', exact: true });
    await square.getByRole('button', { name: 'Pin right', exact: true }).click();
    await square.getByRole('button', { name: 'Pin left', exact: true }).focus();
    await page.keyboard.press('Enter');
    await savedChanges(page);
    expect((await saved(child))?.layoutMore).toBe('pins:end,start');

    // The frame's right edge dragged 160 px further
    await page.keyboard.press('Escape');
    const title = at(60, 1);
    await page.mouse.click(title.x, title.y);
    const edge = at(300, 150);
    await page.mouse.move(edge.x + 2, edge.y);
    await page.mouse.down();
    await page.mouse.move(edge.x + 82, edge.y, { steps: 5 });
    await page.mouse.move(edge.x + 162, edge.y, { steps: 5 });
    await page.mouse.up();
    await savedChanges(page);

    const wide = (await saved(frame))?.width ?? 0;
    expect(wide).toBeGreaterThan(440);
    expect((await saved(child))?.x).toBeCloseTo(corner.x + wide - 120, 1);
    expect((await saved(other))?.x).toBe(corner.x + 20);

    // One step
    await page.keyboard.press('Control+z');
    await savedChanges(page);
    expect((await saved(frame))?.width).toBe(300);
    expect((await saved(child))?.x).toBe(corner.x + 180);
    await page.keyboard.press('Control+y');
    await savedChanges(page);

    // From the server
    const again = await viewAt(page, corner.x + 250, corner.y + 100);
    const there = onScreen(again, corner.x + wide - 110, corner.y + 50);
    await page.mouse.click(there.x, there.y);
    await expect(
      inspector(page).getByRole('button', { name: 'Pin right', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('cuts a text at two lines, whole in its editor', async ({ page }) => {
  const corner = await emptyCorner();
  const text = 'A simple walk between pastures and ridges, with a night at the hut';
  const ids = await create(page, [
    { ...brick(corner.x, corner.y, 160, 160, text), handSized: true },
  ]);
  const id = ids.get(text);

  try {
    const screen = await viewAt(page, corner.x + 80, corner.y + 80);
    const middle = onScreen(screen, corner.x + 80, corner.y + 80);
    const lines = page.locator(`.brick-text[data-key="#${String(id)}"] > div`);
    expect(await lines.count()).toBeGreaterThan(2);

    await page.mouse.click(middle.x, middle.y);
    await advanced(page);
    await typeInto(page, 'Lines at most', '2');
    await expect(lines).toHaveCount(2);
    expect((await lines.allTextContents())[1]).toMatch(/…$/u);
    await savedChanges(page);
    expect(await saved(id)).toMatchObject({ text, styleMore: 'lines:2' });

    // The editor shows it all; closed, it is cut again
    await page.mouse.dblclick(middle.x, middle.y);
    const editor = page.locator('textarea, [contenteditable="true"]').last();
    await expect(editor).toBeFocused();
    expect(
      await editor.evaluate((node) =>
        node instanceof HTMLTextAreaElement ? node.value : node.textContent,
      ),
    ).toBe(text);
    await page.keyboard.press('Escape');

    await viewAt(page, corner.x + 80, corner.y + 80);
    await expect(lines).toHaveCount(2);
    expect((await lines.allTextContents())[1]).toMatch(/…$/u);
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('draws each look the same in HTML and on the GPU at the switch', async ({ page }) => {
  const corner = await emptyCorner();
  const long = 'a walk between pastures and ridges with a night at the hut';
  const made = [
    card(0, 0, 'Spaced Service Hxg', { styleMore: 'spacing:12' }),
    card(0, 0, 'Tight Service Hxg', { styleMore: 'spacing:-5' }),
    card(0, 0, 'Capitals Service Hxg', { styleMore: 'case:upper' }),
    card(0, 0, 'title service hxg', { styleMore: 'case:title' }),
    card(0, 0, 'At the top Hxg', { styleMore: 'valign:top' }),
    card(0, 0, 'At the bottom Hxg', { styleMore: 'valign:bottom' }),
    card(0, 0, long, { styleMore: 'lines:1' }),
    card(0, 0, '__Underlined Hxg__', { rich: true }),
    card(0, 0, '~~Struck through Hxg~~', { rich: true }),
    card(0, 0, '__Both spaced Hxg__', { rich: true, styleMore: 'spacing:12 case:upper' }),
  ].map((one, i) => ({
    ...one,
    x: corner.x + (i % 2) * (WIDTH + 10),
    y: corner.y + Math.floor(i / 2) * (HEIGHT + 10),
  }));
  const ids = await create(page, made);

  try {
    await viewAt(page, corner.x + WIDTH, corner.y + 200);
    const html = await inksAt(page, made, 'html');
    await zoomTo(page, 40);
    const gpu = await inksAt(page, made, 'gpu');
    // Capitals have more of the stems the GPU keeps dark when small (24 % measured), and a rule
    // thinner than a pixel is spread over two there (34 % with capitals above it)
    const letters = made.length - 3;
    expectSame(made.slice(0, letters), html, gpu, [0.28]);
    expectSame(made.slice(letters), html.slice(letters), gpu.slice(letters), [0.38]);
  } finally {
    await remove(page, [...ids.values()]);
  }
});
