// The keys pressed while a field is on its way (docs/specs/one-simple-app.md, items 27 to 29), its code held back on
// purpose: none reaches the board, what is typed lands in the field in its order, Escape gives up, and a code that
// cannot be fetched gives the keys back:
// - the remark pinned by a press; the palette of Ctrl+K; the card of "/"; the icons of I; the words to write in place of others.
// Only the built front has its code in files of these names. Each test works on bricks of its own.
import { expect, test, type Page } from '../support/test.js';
import { query, savedChanges, viewAt } from '../support/board-view.js';
import { brick, create, emptyCorner, onScreen, remove } from '../support/test-bricks.js';
import { E2E } from '../servers.js';

test.setTimeout(60_000);

// A code held back until it is let go, or refused
async function held(page: Page, file: string): Promise<() => void> {
  let go = (): void => undefined;
  const gone = new Promise<void>((resolve) => {
    go = resolve;
  });
  await page.route(`**/assets/${file}-*.js`, async (route) => {
    await gone;
    await route.continue();
  });
  return go;
}

// An object of its own, chosen, which a key of the board would change
async function chosen(page: Page) {
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, 200, 100, 'Stays as it is');
  const id = (await create(page, [made])).get(made.text) ?? 0;
  const screen = await viewAt(page, corner.x + 200, corner.y + 100);
  const middle = onScreen(screen, corner.x + 100, corner.y + 50);
  await page.mouse.click(middle.x, middle.y);
  return { id, middle };
}

const field = (page: Page) => page.getByRole('textbox', { name: 'Remark' });
const tool = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const kept = (id: number) => query('SELECT text FROM brick WHERE id = ?1', [id]);

test('types in a remark what was typed before its field was there', async ({ page }) => {
  const go = await held(page, 'remark-layer');
  const { id, middle } = await chosen(page);

  try {
    // Its code is asked for as C is pressed
    const asked = page.waitForRequest(/remark-layer-.*\.js/u);
    await page.keyboard.press('c');
    await asked;
    await page.mouse.click(middle.x, middle.y);
    await page.keyboard.press('Delete');
    await page.keyboard.type('re-read itt');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Control+d');
    await expect(field(page)).toHaveCount(0);
    go();
    await expect(field(page)).toBeFocused();
    await page.keyboard.type(', please');
    await expect(field(page)).toHaveText('re-read it, please');
    await savedChanges(page);
    expect(await kept(id)).toEqual([{ text: 'Stays as it is' }]);
    expect(
      await query("SELECT count(*) AS n FROM brick WHERE text = 'Stays as it is'", []),
    ).toEqual([{ n: 1 }]);
    await expect(tool(page, 'Select (V)')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
  } finally {
    await remove(page, [id]);
  }
});

test('gives a remark up on Escape before its field is there', async ({ page }) => {
  const go = await held(page, 'remark-layer');
  const { id, middle } = await chosen(page);

  try {
    await page.keyboard.press('c');
    await page.mouse.click(middle.x, middle.y);
    await page.keyboard.type('no');
    await page.keyboard.press('Escape');
    // The keys are the board's again
    await page.keyboard.press('n');
    await expect(tool(page, 'Note (N)')).toHaveAttribute('aria-pressed', 'true');
    const come = page.waitForResponse(/remark-layer-.*\.js/u);
    go();
    await come;
    await page.waitForTimeout(300);
    await expect(field(page)).toHaveCount(0);
  } finally {
    await remove(page, [id]);
  }
});

test('gives the keys back when the code of the remarks cannot be fetched', async ({ page }) => {
  await page.route('**/assets/remark-layer-*.js', (route) => route.abort());
  const { id, middle } = await chosen(page);

  try {
    const failed = page.waitForEvent('requestfailed');
    await page.keyboard.press('c');
    await page.mouse.click(middle.x, middle.y);
    await failed;
    // A key may still be kept until the next failure, a second or two later
    await expect(async () => {
      await page.keyboard.press('n');
      await expect(tool(page, 'Note (N)')).toHaveAttribute('aria-pressed', 'true', {
        timeout: 200,
      });
    }).toPass({ timeout: 8_000 });
    await page.keyboard.press('v');

    // The code there again, a remark is pinned as ever
    await page.unroute('**/assets/remark-layer-*.js');
    await expect(async () => {
      await page.keyboard.press('Escape');
      await page.keyboard.press('c');
      await page.mouse.click(middle.x, middle.y);
      await expect(field(page)).toBeFocused({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await page.keyboard.press('Escape');
  } finally {
    await remove(page, [id]);
  }
});

for (const { name, file, keys, into } of [
  { name: 'the palette', file: 'command-list', keys: 'Control+k', into: '.palette-field input' },
  { name: 'the search', file: 'tree-search', keys: 'Control+f', into: '.tree-search-field input' },
  { name: 'everything else', file: 'everything', keys: '/', into: '.everything input' },
  { name: 'the icons', file: 'inspector-panel', keys: 'i', into: '.insert-search input' },
]) {
  test(`types in ${name} what was typed before its field was there`, async ({ page }) => {
    const go = await held(page, file);
    const { id } = await chosen(page);

    try {
      await page.keyboard.press(keys);
      await page.keyboard.press('Delete');
      await page.keyboard.type('note');
      await expect(page.locator(into)).toHaveCount(0);
      go();
      await expect(page.locator(into)).toBeFocused();
      await page.keyboard.type('s');
      await expect(page.locator(into)).toHaveValue('notes');
      await page.keyboard.press('Escape');
      await savedChanges(page);
      expect(await kept(id)).toEqual([{ text: 'Stays as it is' }]);
    } finally {
      await remove(page, [id]);
    }
  });
}

test('closes the palette when its code cannot be fetched', async ({ page }) => {
  await page.route('**/assets/command-list-*.js', (route) => route.abort());
  const { id } = await chosen(page);

  try {
    await page.keyboard.press('Control+k');
    await expect(async () => {
      await page.keyboard.press('n');
      await expect(tool(page, 'Note (N)')).toHaveAttribute('aria-pressed', 'true', {
        timeout: 200,
      });
    }).toPass({ timeout: 5_000 });
  } finally {
    await remove(page, [id]);
  }
});

test('types in the words to write what was typed before their field was there', async ({
  page,
}) => {
  const go = await held(page, 'replace-panel');
  await page.goto(E2E.baseUrl);
  await page.keyboard.press('Control+f');
  await page.getByRole('button', { name: 'Replace words' }).click();
  await page.keyboard.type('new words');
  go();
  await expect(page.locator('.replace-field')).toBeFocused();
  await expect(page.locator('.replace-field')).toHaveValue('new words');
});
