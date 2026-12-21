// The notebook's folders (its sections) and pages as a person meets them in the page tree
// (docs/specs/notebook.md, step 2; docs/specs/whiteboard-shell.md, item 2), with the real mouse
// and keyboard:
// - the tree's + makes a whiteboard, opened, its title typed in its row, and Ctrl+Alt+N a subpage;
//   + › Folder makes a folder with its first page; the address says `?page=`; each page keeps its
//   own bricks;
// - a folder renamed as it is made and recoloured from its menu, a page dragged under another,
//   the whole reopened identical after a reload;
// - a page deleted from its menu, then Ctrl+Z gives it back with its bricks; a folder deleted
//   after its confirmation, then given back the same way;
// - Back (the top bar's button, Alt+Left, the browser's) returns to the page left, where the view
//   was, and Forward goes again;
// - Ctrl+K (whiteboard-shell.md, item 8) finds a brick's text on another page, its accents aside,
//   opens that page, flies to it and selects it; the project menu's commands are disabled outside the desktop app;
// - the page tree (docs/specs/page-tree.md): a page folded by its chevron is folded after a
//   reload, a page hidden in it opened by Ctrl+K unfolds it, and the right-click's New subpage
//   makes a whiteboard under a page; the top bar's path names the page above a subpage, and
//   opens it;
// - folders in folders (docs/specs/page-tree-nesting.md): a folder made in a folder from its menu,
//   pages five levels deep, the same after a reload, the folder deleted then given back whole;
// - the tree scrolled, no page's row slides over another's, but an open page's over its subpages'.
// Each test puts the notebook back as it found it: one folder, one page.
import { INSIDE_ORIGIN, insideAt, insideOrigin } from '@applied/contracts/brick';
import { DEFAULT_PAGE_TITLE, DEFAULT_SECTION_NAME } from '@applied/contracts/title';
import { expect, test, type Page } from '../support/test.js';
import { E2E } from '../servers.js';
import { query } from '../support/board-view.js';
import type { Hooks } from '../support/test-bricks.js';
import {
  folderRows,
  newFolder,
  newWhiteboard,
  pageRows,
  rowMenu,
  tree,
  treeName,
} from '../support/tree.js';

test.setTimeout(60_000);

interface Listed {
  sections: { id: number; name: string; colour: number; parent?: number }[];
  pages: { id: number; section: number; parent: number; title: string; region: number }[];
}

// The notebook as the API holds it
async function notebook(): Promise<Listed> {
  const response = await fetch(`${E2E.apiUrl}/v1/board`);
  const body = (await response.json()) as { notebook: Listed };
  return body.notebook;
}

// The notebook put back as the tests found it: the first section and page alone, named as made
async function resetNotebook(): Promise<void> {
  const { sections, pages } = await notebook();
  const [first] = sections;

  for (const section of sections.slice(1)) {
    await fetch(`${E2E.apiUrl}/v1/sections/${String(section.id)}`, { method: 'DELETE' });
  }

  for (const entry of pages.filter((candidate) => candidate.region !== 0)) {
    await fetch(`${E2E.apiUrl}/v1/pages/${String(entry.id)}`, { method: 'DELETE' });
  }

  if (first) {
    await fetch(`${E2E.apiUrl}/v1/sections/${String(first.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: DEFAULT_SECTION_NAME, colour: 2 }),
    });
  }

  // The bricks drawn on the pages made, deleted through the API as the page would
  const drawn = await query<{ id: number }>('SELECT id FROM brick WHERE x >= ?1', [INSIDE_ORIGIN]);

  if (drawn.length > 0) {
    const board = (await (await fetch(`${E2E.apiUrl}/v1/board`)).json()) as { version: number };
    const response = await fetch(`${E2E.apiUrl}/v1/board/${String(board.version)}/changes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ changes: drawn.map(({ id }) => ({ op: 'delete', id })) }),
    });
    expect(response.status).toBe(200);
  }
}

const currentRow = (page: Page) => tree(page).locator('li[aria-current="page"]');
const palette = (page: Page) => page.getByRole('dialog', { name: 'Command palette' });
const paletteField = (page: Page) =>
  palette(page).getByRole('combobox', { name: 'Search pages, texts and commands' });

// A rectangle drawn at the middle of the page shown
async function drawRectangle(page: Page): Promise<void> {
  const host = await page.getByTestId('board-host').boundingBox();

  if (!host) {
    throw new Error('No board');
  }

  const x = host.x + host.width / 2;
  const y = host.y + host.height / 2;
  // The keyboard to the board: a title typed in the tree's row leaves it in the tree
  await page.locator('canvas').focus();
  await page.keyboard.press('r');
  await page.mouse.move(x - 80, y - 40);
  await page.mouse.down();
  await page.mouse.move(x + 80, y + 40, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.press('Escape');
}

// How many bricks a page's region holds in the store
async function bricksIn(region: number): Promise<number> {
  const rows = await query<{ x: number; y: number }>('SELECT x, y FROM brick WHERE x >= ?1', [
    INSIDE_ORIGIN,
  ]);
  return rows.filter(({ x, y }) => insideAt(x, y) === region).length;
}

test.beforeEach(resetNotebook);
test.afterEach(resetNotebook);

test('adds folders and pages, each its own bricks, renamed, arranged, the same after a reload', async ({
  page,
}) => {
  await page.goto('/');
  await expect(currentRow(page)).toHaveText(DEFAULT_PAGE_TITLE);

  // A whiteboard made by the tree's +: opened, its title typed in its row, the address naming
  // it, empty
  await newWhiteboard(page, 'Welds');
  await expect(pageRows(page)).toHaveCount(2);
  await expect(currentRow(page)).toHaveText('Welds');
  await expect(page).toHaveURL(/[?&]page=\d+/);
  await expect(page.getByText(/An empty whiteboard/)).toBeVisible();
  const second = (await notebook()).pages[1];
  expect(second?.region).toBeGreaterThan(0);

  // A brick drawn on it: stored in its region
  await drawRectangle(page);
  await expect.poll(() => bricksIn(second?.region ?? 0)).toBe(1);

  // A subpage under it (the folder is the tree's first level, its pages the second)
  await page.keyboard.press('Control+Alt+n');
  await expect(pageRows(page)).toHaveCount(3);
  await expect(tree(page).locator('li[aria-level="3"]')).toHaveCount(1);

  // A folder made, named as it is made: its first page opened
  await newFolder(page, 'Plans');
  await expect(folderRows(page)).toHaveCount(2);
  await expect(pageRows(page)).toHaveCount(4);
  await expect(currentRow(page)).toHaveText(DEFAULT_PAGE_TITLE);

  // Recoloured from its menu
  await rowMenu(page, 'folder', 'Plans');
  await page.getByRole('menuitemradio', { name: 'Colour Red' }).click();

  // The first page dragged under "Welds", after its subpage: on the subpage's icon, the middle of
  // its level (a level is 16 px from 8, page-tree-rows.ts)
  const rows = pageRows(page);
  await rows.nth(0).dragTo(rows.nth(2), { targetPosition: { x: 48, y: 20 } });
  await expect(rows).toHaveText([
    'Welds',
    DEFAULT_PAGE_TITLE,
    DEFAULT_PAGE_TITLE,
    DEFAULT_PAGE_TITLE,
  ]);
  await expect(tree(page).locator('li[aria-level="3"]')).toHaveCount(2);

  // The tree shows the move before it is saved
  await expect
    .poll(async () => (await notebook()).pages.find(({ region }) => region === 0)?.parent)
    .toBe(second?.id);
  const before = await notebook();
  expect(before.sections.map((section) => [section.name, section.colour])).toEqual([
    [DEFAULT_SECTION_NAME, 2],
    ['Plans', 6],
  ]);

  await page.reload();
  await expect(rows).toHaveText([
    'Welds',
    DEFAULT_PAGE_TITLE,
    DEFAULT_PAGE_TITLE,
    DEFAULT_PAGE_TITLE,
  ]);
  await expect(folderRows(page).locator('.page-tree-name')).toHaveText([
    DEFAULT_SECTION_NAME,
    'Plans',
  ]);
  expect(await notebook()).toEqual(before);
});

test('deletes a page and a folder, and gives them back with Ctrl+Z', async ({ page }) => {
  await page.goto('/');
  await newWhiteboard(page, 'Doomed');
  await drawRectangle(page);
  const doomed = (await notebook()).pages.find((entry) => entry.title === 'Doomed');
  await expect.poll(() => bricksIn(doomed?.region ?? 0)).toBe(1);

  // Deleted from its menu: the page before it shown
  await treeName(page, 'Doomed').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete page' }).click();
  await expect(pageRows(page)).toHaveCount(1);
  await expect(currentRow(page)).toHaveText(DEFAULT_PAGE_TITLE);
  await expect.poll(async () => (await notebook()).pages.length).toBe(1);

  // Ctrl+Z: back, opened, its brick with it
  await page.keyboard.press('Control+z');
  await expect(currentRow(page)).toHaveText('Doomed');
  await expect.poll(async () => (await notebook()).pages.length).toBe(2);
  expect(await bricksIn(doomed?.region ?? 0)).toBe(1);
  await expect(page.getByText(/The page is empty/)).toBeHidden();

  // A folder deleted only once confirmed, then given back
  await newFolder(page);
  await expect(folderRows(page)).toHaveCount(2);
  await treeName(page, 'Section 2').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete folder…' }).click();
  await expect(page.getByText(/Delete “Section 2” and its 1 page\?/)).toBeVisible();
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
  await expect(folderRows(page)).toHaveCount(1);
  await expect.poll(async () => (await notebook()).sections.length).toBe(1);

  await page.keyboard.press('Control+z');
  await expect(folderRows(page)).toHaveCount(2);
  await expect.poll(async () => (await notebook()).sections.length).toBe(2);
});

test('goes Back to the page left, where its view was, and Forward again', async ({ page }) => {
  await page.goto('/');
  // Back and Forward in the top bar, leading nowhere yet (whiteboard-shell.md, item 1)
  const back = page.getByRole('button', { name: 'Back (Alt+Left)' });
  const forward = page.getByRole('button', { name: 'Forward (Alt+Right)' });
  await expect(back).toBeDisabled();
  await expect(forward).toBeDisabled();
  const zoom = page.getByRole('button', { name: /^Zoom \d+%, menu$/ });

  // The first page zoomed to 200 %, then a page added
  await page.getByTestId('board-host').click({ position: { x: 300, y: 300 } });
  await page.keyboard.press('Control+0');
  await page.keyboard.press('Control+=');
  const zoomed = await zoom.getAttribute('aria-label');
  await newWhiteboard(page);
  await expect(currentRow(page)).toHaveText(DEFAULT_PAGE_TITLE);
  await expect(pageRows(page).nth(1)).toHaveAttribute('aria-current', 'page');
  // Both pages are untitled: the page added is the one whose address is shown
  await expect(page).toHaveURL(/[?&]page=\d+/);
  const added = page.url();

  // Back, its button: the first page, its view as left
  await expect(back).toBeEnabled();
  await back.click();
  await expect(page).not.toHaveURL(added);
  await expect(pageRows(page).first()).toHaveAttribute('aria-current', 'page');
  await expect(zoom).toHaveAttribute('aria-label', zoomed ?? '');

  // Forward, its button, then Alt+Left, Alt+Right and Alt+Left, then the browser's Forward and Back
  await expect(forward).toBeEnabled();
  await forward.click();
  await expect(page).toHaveURL(added);
  await expect(forward).toBeDisabled();
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(page).not.toHaveURL(added);
  await page.keyboard.press('Alt+ArrowRight');
  await expect(page).toHaveURL(added);
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(page).not.toHaveURL(added);
  await page.goForward();
  await expect(page).toHaveURL(added);
  await page.goBack();
  await expect(page).not.toHaveURL(added);
  await expect(zoom).toHaveAttribute('aria-label', zoomed ?? '');
});

test('never says that a page with bricks is empty, coming from an empty one', async ({ page }) => {
  const hint = page.getByText(/An empty whiteboard/);
  await page.goto('/');
  await newWhiteboard(page, 'Blank');
  await expect(hint).toBeVisible();

  // The next description never comes: the page shown says what it holds by itself
  await page.route('**/v1/board', (route) => route.abort());
  await pageRows(page).first().click();
  await expect(pageRows(page).first()).toHaveAttribute('aria-current', 'page');
  await expect(hint).toBeHidden({ timeout: 300 });
  await pageRows(page).nth(1).click();
  await expect(hint).toBeVisible({ timeout: 300 });
});

test('folds a page, kept after a reload, unfolded by opening a page in it; its path in the top bar; New subpage from the right-click', async ({
  page,
}) => {
  const make = async (body: object): Promise<{ id: number }> =>
    (await (
      await fetch(`${E2E.apiUrl}/v1/pages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
    ).json()) as { id: number };
  const welds = await make({ section: 1, title: 'Welds' });
  await make({ section: 1, title: 'Seams', parent: welds.id });
  const folded = async (): Promise<boolean | undefined> =>
    (
      (await notebook()).pages.find((entry) => entry.id === welds.id) as
        { folded?: boolean } | undefined
    )?.folded;

  await page.goto('/');
  await expect(pageRows(page)).toHaveText([DEFAULT_PAGE_TITLE, 'Welds', 'Seams']);

  // Folded by its chevron, the same after a reload
  await tree(page).getByRole('button', { name: 'Fold Welds' }).click();
  await expect(pageRows(page)).toHaveText([DEFAULT_PAGE_TITLE, /Welds/]);
  await expect.poll(folded).toBe(true);
  await page.reload();
  await expect(pageRows(page)).toHaveText([DEFAULT_PAGE_TITLE, /Welds/]);

  // Seams opened by Ctrl+K's Pages: Welds unfolds, Seams shown and highlighted
  await page.locator('canvas').focus();
  await page.keyboard.press('Control+k');
  await paletteField(page).fill('Seams');
  await palette(page)
    .getByRole('group', { name: 'Pages' })
    .getByRole('option', { name: /Seams/ })
    .click();
  await expect(currentRow(page)).toHaveText('Seams');
  await expect(currentRow(page)).toHaveText('Seams');
  await expect.poll(folded).toBe(false);

  // The top bar's path: the folder, the page above, then Seams; the page above opens from it
  const path = page.getByRole('navigation', { name: 'Path' });
  await expect(path).toHaveText(`${DEFAULT_SECTION_NAME}/Welds/Seams`);
  await path.getByRole('button', { name: 'Welds' }).click();
  await expect(currentRow(page)).toHaveText('Welds');
  await expect(path).toHaveText(`${DEFAULT_SECTION_NAME}/Welds`);

  // The right-click's New subpage: a whiteboard under Welds, its title being typed
  await treeName(page, 'Welds').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'New subpage' }).click();
  await expect(tree(page).getByRole('textbox', { name: 'Page title' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect
    .poll(async () => (await notebook()).pages.filter((entry) => entry.parent === welds.id))
    .toHaveLength(2);
});

test('finds a text on another page, opens it and flies to it', async ({ page }) => {
  // A page made through the API, a note on it
  const made = (await (
    await fetch(`${E2E.apiUrl}/v1/pages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ section: 1, title: 'Welds' }),
    })
  ).json()) as { id: number; region: number };
  const origin = insideOrigin(made.region);
  const board = (await (await fetch(`${E2E.apiUrl}/v1/board`)).json()) as { version: number };
  const saved = await fetch(`${E2E.apiUrl}/v1/board/${String(board.version)}/changes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      changes: [
        {
          op: 'create',
          ref: 'note',
          brick: {
            x: origin.x + 400,
            y: origin.y + 300,
            width: 200,
            height: 80,
            fill: 3,
            border: 1,
            dashed: false,
            text: 'TIG weld, 2 mm, soudé',
            textSize: 1,
            shape: 0,
            handSized: false,
            color: 0,
            align: 0,
            points: '',
          },
        },
      ],
    }),
  });
  expect(saved.status).toBe(200);
  const { ids } = (await saved.json()) as { ids: Record<string, number> };

  // With the stats overlay, whose hooks show the selection
  await page.goto('/?stats');
  // Ctrl+K's field, its texts found on other pages (whiteboard-shell.md, item 8)
  await page.locator('canvas').focus();
  await page.keyboard.press('Control+k');
  const search = paletteField(page);
  await expect(search).toBeFocused();
  await search.fill('tig weld, 2 mm, soude');
  const result = palette(page)
    .getByRole('group', { name: 'On other pages' })
    .getByRole('option', { name: /TIG weld, 2 mm, soudé/ });
  await expect(result).toContainText('Welds');
  await result.click();
  const there = async (): Promise<void> => {
    await expect(page).toHaveURL(new RegExp(`[?&]page=${String(made.id)}`));
    await expect(currentRow(page)).toHaveText('Welds');
    await expect
      .poll(() =>
        page.evaluate(() => [...((window as unknown as Hooks).__selection?.selected ?? [])]),
      )
      .toEqual([`#${String(ids['note'])}`]);
  };
  await there();

  // The same from the tree's search (docs/specs/layers-and-modes.md, items 16 to 18): Ctrl+F on the
  // first page, the note under "On the other pages", then, its page shown, "On this page"
  await treeName(page, DEFAULT_PAGE_TITLE).click();
  await expect(currentRow(page)).toHaveText(DEFAULT_PAGE_TITLE);
  await page.keyboard.press('Control+f');
  const field = tree(page).getByRole('combobox');
  await expect(field).toBeFocused();
  await field.fill('tig weld, 2 mm, soude');
  const found = (group: string) =>
    tree(page)
      .getByRole('group', { name: group })
      .getByRole('option', { name: /TIG weld, 2 mm, soudé/ });
  await expect(found('On the other pages')).toContainText('Welds');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`[?&]page=${String(made.id)}`));
  await expect(found('On this page')).toBeVisible();
  await expect(field).toBeFocused();

  // Escape gives the pages back, the note still selected
  await page.keyboard.press('Escape');
  await expect(field).toHaveCount(0);
  await there();
});

test("disables the project menu's commands in a browser", async ({ page }) => {
  await page.goto('/');

  // Outside the desktop app, the project menu's commands (the File tab's, item 2) are there but
  // disabled
  await tree(page)
    .getByRole('button', { name: /^Project / })
    .click();
  const menu = page.getByRole('menu', { name: 'Project' });
  await expect(menu).toBeVisible();
  for (const name of ['New project…', 'Open…', 'Save a copy…', 'Recent', 'Open the example']) {
    await expect(menu.getByRole('menuitem', { name })).toBeDisabled();
  }
  await expect(menu.getByRole('menuitem', { name: 'Agents' })).toBeEnabled();
});

test('nests a folder in a folder and pages five levels deep, kept after a reload; deleted and given back whole', async ({
  page,
}) => {
  await page.goto('/');
  await expect(currentRow(page)).toHaveText(DEFAULT_PAGE_TITLE);

  // A folder inside the first one, from its menu (docs/specs/page-tree-nesting.md, item 4):
  // named as it is made, its first page opened
  await rowMenu(page, 'folder', DEFAULT_SECTION_NAME);
  await page.getByRole('menuitem', { name: 'New folder' }).click();
  const field = tree(page).getByRole('textbox', { name: 'Folder name' });
  await expect(field).toBeFocused();
  await field.fill('Cloud');
  await page.keyboard.press('Enter');
  await expect(folderRows(page)).toHaveCount(2);
  await expect(
    tree(page).locator('li.page-tree-folder[aria-level="2"] .page-tree-name'),
  ).toHaveText(['Cloud']);
  await expect(pageRows(page)).toHaveCount(2);

  // Four subpages, each under the one before: five levels in Cloud (item 3)
  for (let level = 1; level < 5; level += 1) {
    await page.locator('canvas').focus();
    await page.keyboard.press('Control+Alt+n');
    await expect(pageRows(page)).toHaveCount(2 + level);
  }

  // The section (level 1), Cloud (2), its pages from 3 to 7
  await expect(tree(page).locator('li[aria-level="7"]')).toHaveCount(1);

  // The path names the folders: the section first, Cloud shown or folded into "…" (item 7)
  const path = page.getByRole('navigation', { name: 'Path' });
  await expect(path.locator('.top-bar-folder').first()).toHaveText(DEFAULT_SECTION_NAME);
  const more = path.getByRole('button', { name: 'Show the hidden pages' });

  if ((await more.count()) > 0) {
    await more.click();
    await expect(page.getByRole('menuitem', { name: 'Cloud' })).toBeDisabled();
    await page.keyboard.press('Escape');
  } else {
    await expect(path).toContainText('Cloud');
  }

  // The same after a reload
  await page.reload();
  await expect(folderRows(page)).toHaveCount(2);
  await expect(tree(page).locator('li[aria-level="7"]')).toHaveCount(1);
  const [first, cloud] = (await notebook()).sections;
  expect(cloud?.parent).toBe(first?.id);

  // Cloud deleted with its five pages once confirmed, then given back whole by Ctrl+Z (item 6)
  await rowMenu(page, 'folder', 'Cloud');
  await page.getByRole('menuitem', { name: 'Delete folder…' }).click();
  await expect(page.getByText(/Delete “Cloud” and its 5 pages\?/)).toBeVisible();
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
  await expect(folderRows(page)).toHaveCount(1);
  await expect.poll(async () => (await notebook()).pages.length).toBe(1);

  await page.keyboard.press('Control+z');
  await expect(folderRows(page)).toHaveCount(2);
  await expect.poll(async () => (await notebook()).pages.length).toBe(6);
  await expect(tree(page).locator('li[aria-level="7"]')).toHaveCount(1);
});

test('scrolls the tree without a page over another, but an open page over its own subpages', async ({
  page,
}) => {
  const [section] = (await notebook()).sections;
  const add = async (title: string, parent?: number): Promise<number> => {
    const response = await fetch(`${E2E.apiUrl}/v1/pages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ section: section?.id, title, ...(parent ? { parent } : {}) }),
    });
    return ((await response.json()) as { id: number }).id;
  };

  await add('Alone 1');
  await add('Alone 2');
  const open = await add('Open');

  for (let i = 1; i <= 4; i += 1) {
    await add(`Under ${String(i)}`, open);
  }

  for (let i = 3; i <= 40; i += 1) {
    await add(`Alone ${String(i)}`);
  }

  await page.goto('/');
  await expect(pageRows(page)).toHaveCount(46);

  // Every scroll of the first rows, a pixel at a time: which row lies over which, and where Open is
  const seen = await tree(page)
    .locator('.page-tree-scroll')
    .evaluate((scroll) => {
      const over = new Set<string>();
      const held: number[] = [];
      const top = scroll.getBoundingClientRect().top;

      for (let y = 0; y < 400; y += 1) {
        scroll.scrollTop = y;
        const rows = [...scroll.querySelectorAll('li.page-tree-page')].map((row) => ({
          name: row.querySelector('.page-tree-name')?.textContent ?? '',
          at: Math.round(row.getBoundingClientRect().top - top),
        }));

        for (const [i, one] of rows.entries()) {
          for (const other of rows.slice(i + 1)) {
            if (Math.abs(one.at - other.at) < 27) {
              over.add(`${one.name} / ${other.name}`);
            }
          }

          if (one.name === 'Open' && one.at === 28) {
            held.push(y);
          }
        }
      }

      return { over: [...over].sort(), held: held.length };
    });

  expect(seen.over).toEqual([
    'Open / Under 1',
    'Open / Under 2',
    'Open / Under 3',
    'Open / Under 4',
  ]);
  // Under its folder's title while its four subpages pass
  expect(seen.held).toBeGreaterThan(4 * 27);
});
