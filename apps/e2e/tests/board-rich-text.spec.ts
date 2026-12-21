// Rich text as a person writes it (docs/specs/rich-text.md, Validation: e2e), with the real mouse
// and keyboard at zoom 100 %: "- " typed at a line's start makes a bullet and the brick rich,
// Enter continues the list, the text saved as its Markdown and drawn with its marks after a
// reload; Ctrl+B on a line makes it bold, its markers dimmed in the field; the inspector's Lines
// row makes every line a bullet (a title is the Text style menu's H1, inspector-figma.md); the
// text copied from the field is its Markdown. Each test works on
// a brick of its own, created left of the board, deleted at its end.
import { expect, test, type Page } from '../support/test.js';
import { savedChanges, query, viewAt } from '../support/board-view.js';
import { brick, create, emptyCorner, onScreen, remove } from '../support/test-bricks.js';
import { section } from '../support/ribbon.js';

interface Row {
  text: string;
  rich: number;
  height: number;
}

// A brick saved, by id
async function saved(id: number): Promise<Row | undefined> {
  const [row] = await query<Row>('SELECT text, rich, height FROM brick WHERE id = ?1', [id]);
  return row;
}

// The field over the brick, while its text is open
const field = (page: Page) => page.locator('textarea.brick-text-field');

// A brick's text drawn by the browser
const drawn = (page: Page, id: number) => page.locator(`.brick-text[data-key="#${String(id)}"]`);

test('makes a list from "- " typed, continues it on Enter, and keeps it after a reload', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, 240, 80, 'Steps');
  const ids = await create(page, [made]);
  const id = ids.get(made.text) ?? 0;

  try {
    const screen = await viewAt(page, made.x + made.width / 2, made.y + made.height / 2);
    const middle = onScreen(screen, made.x + made.width / 2, made.y + made.height / 2);

    await page.mouse.dblclick(middle.x, middle.y);
    await expect(field(page)).toBeFocused();
    await page.keyboard.type('- Pick');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Pack');
    // Enter on an empty bullet ends the list
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Ship');
    expect(await field(page).inputValue()).toBe('- Pick\n- Pack\nShip');
    // The markers dimmed in the layer under the field
    await expect(page.locator('.brick-text-mirror .brick-text-marker').first()).toHaveText('- ');
    await page.keyboard.press('Escape');
    await savedChanges(page);

    expect(await saved(id)).toMatchObject({ text: '- Pick\n- Pack\nShip', rich: 1 });

    // Drawn with its marks, not its markers, after a reload
    await viewAt(page, made.x + made.width / 2, made.y + made.height / 2);
    await expect(drawn(page, id)).toHaveText(/• Pick\s*• Pack\s*Ship/u);
  } finally {
    await remove(page, [id]);
  }
});

test('makes a line bold with Ctrl+B, every line a bullet from the inspector, and copies Markdown', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, 240, 80, 'Order');
  const ids = await create(page, [made]);
  const id = ids.get(made.text) ?? 0;

  try {
    const screen = await viewAt(page, made.x + made.width / 2, made.y + made.height / 2);
    const middle = onScreen(screen, made.x + made.width / 2, made.y + made.height / 2);

    await page.mouse.dblclick(middle.x, middle.y);
    await expect(field(page)).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.press('Control+b');
    expect(await field(page).inputValue()).toBe('**Order**');
    // The caret kept at the end of the line's text
    expect(
      await field(page).evaluate((element: HTMLTextAreaElement) => element.selectionStart),
    ).toBe(7);

    // Copied from the field: the Markdown, as plain text
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+c');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('**Order**');
    await page.keyboard.press('Escape');
    await savedChanges(page);
    expect(await saved(id)).toMatchObject({ text: '**Order**', rich: 1 });

    // Selected, not written: the Lines row makes every line a bullet; no Title in it
    await page.mouse.click(middle.x, middle.y);
    const lines = await section(page, 'Lines');
    await expect(lines.getByRole('button', { name: 'Bold' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(lines.getByRole('button', { name: 'Title' })).toHaveCount(0);
    await lines.getByRole('button', { name: 'Bullets' }).click();
    await savedChanges(page);
    expect((await saved(id))?.text).toBe('- **Order**');
    await expect(lines.getByRole('button', { name: 'Bullets' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  } finally {
    await remove(page, [id]);
  }
});
