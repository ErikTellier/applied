// The keys pressed while a field is on its way (docs/specs/one-simple-app.md, items 27 to 29), its code held back on
// purpose: none reaches the board, what is typed lands in the field in its order, Escape gives up, and a code that
// cannot be fetched gives the keys back:
// - the remark pinned by a press; the palette of Ctrl+K; the card of "/"; the icons of I; the words to write in place of others;
// - the text of a box, a cell of a small table and the line written on the empty board, whose code comes as the board starts.
// A key pressed as soon as the field has the keyboard is the field's own, however late the busy page writes what was kept.
// Only the built front has its code in files of these names. Each test works on bricks of its own.
import { expect, test, type Page } from '../support/test.js';
import { query, savedChanges, viewAt } from '../support/board-view.js';
import { GRID_MARK } from '@applied/contracts/grid';
import { SHAPE_GRID } from '@applied/contracts/brick';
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

// A page so busy that what it puts off, as the writing of what was kept, is done long after the field has the keyboard
async function busy(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const later = window.setTimeout.bind(window);
    window.setTimeout = ((done: () => void, ms?: number) =>
      later(done, ms ?? 4_000)) as typeof window.setTimeout;
  });
}

// Soon enough that nothing put off by a busy page is done
const SOON = { timeout: 2_000 };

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

// A remark another file left would have their code fetched as the page opens
test.beforeEach(async () => {
  for (const { id } of await query<{ id: number }>('SELECT id FROM remark_text', [])) {
    await fetch(`${E2E.apiUrl}/v1/remark-texts/${String(id)}`, { method: 'DELETE' });
  }
});

test('sends a remark on the Enter pressed as soon as its field is there', async ({ page }) => {
  await busy(page);
  const go = await held(page, 'remark-layer');
  const { id, middle } = await chosen(page);

  try {
    await page.keyboard.press('c');
    await page.mouse.click(middle.x, middle.y);
    await page.keyboard.type('Which ');
    go();
    await expect(field(page)).toBeFocused();
    await page.keyboard.type('one?');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('article')).toContainText('Which one?', SOON);
    expect(await query('SELECT text FROM remark_text', [])).toEqual([{ text: 'Which one?' }]);
  } finally {
    await remove(page, [id]);
  }
});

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
    await busy(page);
    const go = await held(page, file);
    // The panel closed, as a person first finds it: it is the icons' own code that is waited for
    await page.addInitScript(() => {
      localStorage.setItem('applied.panel', 'hidden');
    });
    const { id } = await chosen(page);

    try {
      await page.keyboard.press(keys);
      await page.keyboard.press('Delete');
      await page.keyboard.type('note');
      await expect(page.locator(into)).toHaveCount(0);
      go();
      await expect(page.locator(into)).toBeFocused();
      await page.keyboard.type('s');
      await expect(page.locator(into)).toHaveValue('notes', SOON);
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
  await busy(page);
  const go = await held(page, 'replace-panel');
  await page.goto(E2E.baseUrl);
  await page.keyboard.press('Control+f');
  await page.getByRole('button', { name: 'Replace words' }).click();
  await page.keyboard.type('new ');
  go();
  await expect(page.locator('.replace-field')).toBeFocused();
  await page.keyboard.type('words');
  await expect(page.locator('.replace-field')).toHaveValue('new words', SOON);
});

// The code that comes as the board starts: nothing waits for it, so the page is opened again with it held back
for (const { name, file, shape, text, into, typed, whole, stored } of [
  {
    name: "a box's text",
    file: 'text-editor',
    shape: 0,
    text: 'Held',
    into: '.brick-text-field',
    // Its text is chosen whole as it opens: what is typed takes its place
    typed: 'vend',
    whole: 'vend',
    stored: 'vend',
  },
  {
    name: "a table's cell",
    file: 'grid-desk',
    shape: SHAPE_GRID,
    text: `${GRID_MARK}100 100\nHeld\t\n\t`,
    into: '.grid-field',
    typed: ' vend',
    whole: 'Held vend',
    stored: `${GRID_MARK}100 100\nHeld vend\t\n\t`,
  },
]) {
  test(`types in ${name} what was typed before its field was there`, async ({ page }) => {
    const corner = await emptyCorner();
    const id = [
      ...(await create(page, [brick(corner.x, corner.y, 200, 70, text, shape)])).values(),
    ][0];
    await busy(page);
    const go = await held(page, file);

    try {
      const screen = await viewAt(page, corner.x + 100, corner.y + 35);
      const at = onScreen(screen, corner.x + 40, corner.y + 17);

      // Escape gives up: the keys are the board's again, and nothing opens
      await page.mouse.dblclick(at.x, at.y);
      await page.keyboard.type('no');
      await page.keyboard.press('Escape');
      await page.keyboard.press('n');
      await expect(tool(page, 'Note (N)')).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('v');

      // "v", "n" and "e" would each be a tool, and Delete would take the object away
      await page.mouse.dblclick(at.x, at.y);
      await page.keyboard.press('Delete');
      await page.keyboard.type(typed.slice(0, -2));
      await expect(page.locator(into)).toHaveCount(0);
      go();
      await expect(page.locator(into)).toBeFocused();
      await page.keyboard.type(typed.slice(-2));
      await expect(page.locator(into)).toHaveValue(whole, SOON);
      await page.keyboard.press('Escape');
      await expect(tool(page, 'Select (V)')).toHaveAttribute('aria-pressed', 'true');
      await savedChanges(page);
      expect(await kept(id ?? 0)).toEqual([{ text: stored }]);
    } finally {
      await remove(page, [id ?? 0]);
    }
  });
}

test('gives the keys back when the code of a cell cannot be fetched', async ({ page }) => {
  const corner = await emptyCorner();
  const text = `${GRID_MARK}100 100\nHeld\t\n\t`;
  const ids = await create(page, [brick(corner.x, corner.y, 200, 70, text, SHAPE_GRID)]);
  await page.route('**/assets/grid-desk-*.js', (route) => route.abort());

  try {
    const screen = await viewAt(page, corner.x + 100, corner.y + 35);
    const at = onScreen(screen, corner.x + 40, corner.y + 17);
    await page.mouse.dblclick(at.x, at.y);
    // A key may still be kept until the next failure
    await expect(async () => {
      await page.keyboard.press('n');
      await expect(tool(page, 'Note (N)')).toHaveAttribute('aria-pressed', 'true', {
        timeout: 200,
      });
    }).toPass({ timeout: 9_000 });
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('opens the line of the empty board pressed before its code was there', async ({ page }) => {
  const corner = await emptyCorner();
  await busy(page);
  const go = await held(page, 'writing-line');
  const screen = await viewAt(page, corner.x, corner.y, { texts: false });
  const at = onScreen(screen, corner.x, corner.y);
  const made = () => query<{ id: number }>("SELECT id FROM brick WHERE text = 'Never lost'", []);

  try {
    await page.mouse.click(at.x, at.y);
    await page.keyboard.type('Never');
    await expect(page.locator('.writing-line')).toHaveCount(0);
    go();
    await expect(page.locator('.writing-line input')).toBeFocused();
    await page.keyboard.type(' lost');
    await expect(page.locator('.writing-line input')).toHaveValue('Never lost', SOON);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await savedChanges(page);
    expect(await made()).toHaveLength(1);
  } finally {
    await remove(
      page,
      (await made()).map(({ id }) => id),
    );
  }
});
