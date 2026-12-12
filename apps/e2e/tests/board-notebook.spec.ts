// The notebook's sections and pages as a person meets them (docs/specs/notebook.md, step 2), with
// the real mouse and keyboard:
// - Add section opens its first page, Add page and Ctrl+Alt+N (a subpage) open the page made, the
//   address says `?page=`; each page keeps its own bricks;
// - a section renamed by a double click and recoloured from its menu, a page dragged under
//   another, the whole reopened identical after a reload;
// - a page deleted from its menu, then Ctrl+Z gives it back with its bricks; a section deleted
//   after its confirmation, then given back the same way;
// - Back (its button, Alt+Left, the browser's) returns to the page left, where the view was, and
//   Forward goes again;
// - the search (step 4) finds a brick's text on another page, its accents aside, opens that page,
//   flies to it and selects it;
//   the File tab's project commands are disabled outside the desktop app;
// - the page tree (docs/specs/page-tree.md): a page folded by its chevron is folded after a
//   reload, a page hidden in it opened by the search unfolds it, and the right-click's New
//   subpage › Note makes a note under a page.
// Each test puts the notebook back as it found it: one section, one page.
import { INSIDE_ORIGIN, insideAt, insideOrigin } from '@applied/contracts/brick';
import { DEFAULT_PAGE_TITLE, DEFAULT_SECTION_NAME } from '@applied/contracts/title';
import { expect, test, type Page } from '@playwright/test';
import { E2E } from '../servers.js';
import { query } from '../support/board-view.js';
import type { Hooks } from '../support/test-bricks.js';

test.setTimeout(60_000);

interface Listed {
  sections: { id: number; name: string; colour: number }[];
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

const sectionsList = (page: Page) => page.getByRole('list', { name: 'Sections' });
const pagesList = (page: Page) => page.getByRole('list', { name: 'Pages' });
const heading = (page: Page) => page.getByRole('heading', { level: 1 });

// A rectangle drawn at the middle of the page shown
async function drawRectangle(page: Page): Promise<void> {
  const host = await page.getByTestId('board-host').boundingBox();

  if (!host) {
    throw new Error('No board');
  }

  const x = host.x + host.width / 2;
  const y = host.y + host.height / 2;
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

test('adds sections and pages, each its own bricks, renamed, arranged, the same after a reload', async ({
  page,
}) => {
  await page.goto('/');
  await expect(heading(page)).toHaveText(DEFAULT_PAGE_TITLE);

  // A page added: opened, the address naming it, empty
  await page.getByRole('button', { name: '+ Add page' }).click();
  await expect(pagesList(page).getByRole('listitem')).toHaveCount(2);
  await expect(pagesList(page).locator('[aria-current="page"]')).toHaveText(DEFAULT_PAGE_TITLE);
  await expect(page).toHaveURL(/[?&]page=\d+/);
  await expect(page.getByText(/The page is empty/)).toBeVisible();
  const second = (await notebook()).pages[1];
  expect(second?.region).toBeGreaterThan(0);

  // Renamed in its header, a brick drawn on it: stored in its region
  await heading(page).getByRole('button').click();
  await page.keyboard.type('Welds');
  await page.keyboard.press('Enter');
  await drawRectangle(page);
  await expect.poll(() => bricksIn(second?.region ?? 0)).toBe(1);

  // A subpage under it
  await page.keyboard.press('Control+Alt+n');
  await expect(pagesList(page).getByRole('listitem')).toHaveCount(3);
  await expect(pagesList(page).locator('[aria-level="2"]')).toHaveCount(1);

  // A section added: its first page opened, listed alone
  await page.getByRole('button', { name: '+ Add section' }).click();
  await expect(sectionsList(page).getByRole('listitem')).toHaveCount(2);
  await expect(pagesList(page).getByRole('listitem')).toHaveCount(1);

  // Renamed by a double click, recoloured from its menu
  await sectionsList(page).getByRole('button', { name: 'Section 2', exact: true }).dblclick();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Plans');
  await page.keyboard.press('Enter');
  await sectionsList(page).getByRole('button', { name: 'More for section Plans' }).click();
  await page.getByRole('menuitemradio', { name: 'Colour Red' }).click();

  // Back to the first section; the first page dragged under "Welds"'s subpage's level
  await sectionsList(page).getByRole('button', { name: DEFAULT_SECTION_NAME, exact: true }).click();
  await expect(heading(page)).toHaveText(DEFAULT_PAGE_TITLE);
  const rows = pagesList(page).getByRole('listitem');
  await rows.nth(0).dragTo(rows.nth(2), { targetPosition: { x: 60, y: 30 } });
  await expect(rows).toHaveText(['Welds', DEFAULT_PAGE_TITLE, DEFAULT_PAGE_TITLE]);

  const before = await notebook();
  expect(before.sections.map((section) => [section.name, section.colour])).toEqual([
    [DEFAULT_SECTION_NAME, 2],
    ['Plans', 6],
  ]);

  await page.reload();
  await expect(rows).toHaveText(['Welds', DEFAULT_PAGE_TITLE, DEFAULT_PAGE_TITLE]);
  await expect(sectionsList(page).getByRole('listitem')).toHaveText([
    DEFAULT_SECTION_NAME,
    'Plans',
  ]);
  expect(await notebook()).toEqual(before);
});

test('deletes a page and a section, and gives them back with Ctrl+Z', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ Add page' }).click();
  await heading(page).getByRole('button').click();
  await page.keyboard.type('Doomed');
  await page.keyboard.press('Enter');
  await drawRectangle(page);
  const doomed = (await notebook()).pages.find((entry) => entry.title === 'Doomed');
  await expect.poll(() => bricksIn(doomed?.region ?? 0)).toBe(1);

  // Deleted from its menu: the page before it shown
  await pagesList(page)
    .getByRole('button', { name: 'Doomed', exact: true })
    .click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete page' }).click();
  await expect(pagesList(page).getByRole('listitem')).toHaveCount(1);
  await expect(heading(page)).toHaveText(DEFAULT_PAGE_TITLE);
  await expect.poll(async () => (await notebook()).pages.length).toBe(1);

  // Ctrl+Z: back, opened, its brick with it
  await page.keyboard.press('Control+z');
  await expect(heading(page)).toHaveText('Doomed');
  await expect.poll(async () => (await notebook()).pages.length).toBe(2);
  expect(await bricksIn(doomed?.region ?? 0)).toBe(1);
  await expect(page.getByText(/The page is empty/)).toBeHidden();

  // A section deleted only once confirmed, then given back
  await page.getByRole('button', { name: '+ Add section' }).click();
  await expect(sectionsList(page).getByRole('listitem')).toHaveCount(2);
  await sectionsList(page)
    .getByRole('button', { name: 'Section 2', exact: true })
    .click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete section…' }).click();
  await expect(page.getByText(/Delete “Section 2” and its 1 pages\?/)).toBeVisible();
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
  await expect(sectionsList(page).getByRole('listitem')).toHaveCount(1);
  await expect.poll(async () => (await notebook()).sections.length).toBe(1);

  await page.keyboard.press('Control+z');
  await expect(sectionsList(page).getByRole('listitem')).toHaveCount(2);
  await expect.poll(async () => (await notebook()).sections.length).toBe(2);
});

test('goes Back to the page left, where its view was, and Forward again', async ({ page }) => {
  await page.goto('/');
  // Back and Forward in the title bar, leading nowhere yet (ribbon-tools.md)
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
  await page.getByRole('button', { name: '+ Add page' }).click();
  await expect(heading(page)).toHaveText(DEFAULT_PAGE_TITLE);
  await expect(pagesList(page).locator('[aria-current="page"]')).toHaveText(DEFAULT_PAGE_TITLE);
  // Both pages are untitled: the page added is the one whose address is shown
  await expect(page).toHaveURL(/[?&]page=\d+/);
  const added = page.url();

  // Back, its button: the first page, its view as left
  await expect(back).toBeEnabled();
  await back.click();
  await expect(page).not.toHaveURL(added);
  await expect(pagesList(page).getByRole('listitem').first()).toHaveAttribute(
    'aria-current',
    'page',
  );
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

test('folds a page, kept after a reload, unfolded by opening a page in it; New subpage from the right-click', async ({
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
  await expect(pagesList(page).getByRole('listitem')).toHaveText([
    DEFAULT_PAGE_TITLE,
    'Welds',
    'Seams',
  ]);

  // Folded by its chevron, the same after a reload
  await page.getByRole('button', { name: 'Fold Welds' }).click();
  await expect(pagesList(page).getByRole('listitem')).toHaveText([DEFAULT_PAGE_TITLE, /Welds/]);
  await expect.poll(folded).toBe(true);
  await page.reload();
  await expect(pagesList(page).getByRole('listitem')).toHaveText([DEFAULT_PAGE_TITLE, /Welds/]);

  // Seams opened by the search: Welds unfolds, Seams shown and highlighted
  await page.getByRole('button', { name: 'Search (Ctrl+F)' }).click();
  await page.getByRole('combobox', { name: 'Search' }).fill('Seams');
  await page.getByRole('option', { name: /Seams/ }).first().click();
  await expect(heading(page)).toHaveText('Seams');
  await expect(pagesList(page).locator('[aria-current="page"]')).toHaveText('Seams');
  await expect.poll(folded).toBe(false);

  // The right-click's New subpage › Note: a note under Welds, opened
  await pagesList(page).getByRole('button', { name: 'Welds', exact: true }).click({
    button: 'right',
  });
  await page.getByRole('menuitem', { name: 'New subpage' }).click();
  await page.getByRole('menuitem', { name: 'Note' }).click();
  await expect
    .poll(async () =>
      (await notebook()).pages
        .filter((entry) => entry.parent === welds.id)
        .map((entry) => (entry as { kind?: string }).kind),
    )
    .toEqual(['whiteboard', 'note']);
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
  // The title row's button opens the box (selection-tab.md, revision 3, item 5)
  await page.getByRole('button', { name: 'Search (Ctrl+F)' }).click();
  const search = page.getByRole('combobox', { name: 'Search' });
  await expect(search).toBeFocused();
  await search.fill('tig weld, 2 mm, soude');
  const result = page.getByRole('option', { name: /TIG weld, 2 mm, soudé/ });
  await expect(result).toContainText('Welds');
  await result.click();
  await expect(page).toHaveURL(new RegExp(`[?&]page=${String(made.id)}`));
  await expect(heading(page)).toHaveText('Welds');
  await expect
    .poll(() =>
      page.evaluate(() => [...((window as unknown as Hooks).__selection?.selected ?? [])]),
    )
    .toEqual([`#${String(ids['note'])}`]);
});

test('offers nothing of File in a browser; the search is a button, its box shown by Ctrl+F', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('tab', { name: 'File' })).toBeVisible();
  // The search is a button in the title row, its box shown by Ctrl+F and closed by Escape
  // (selection-tab.md, revision 3, item 5)
  await expect(page.getByRole('combobox', { name: 'Search' })).toHaveCount(0);
  await page.locator('canvas').focus();
  await page.keyboard.press('Control+f');
  await expect(page.getByRole('combobox', { name: 'Search' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('combobox', { name: 'Search' })).toHaveCount(0);

  // Outside the desktop app, the project's commands are there but disabled
  await page.getByRole('tab', { name: 'File' }).click();
  await expect(page.getByRole('button', { name: 'Open project' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await expect(page.getByRole('button', { name: 'Project menu' })).toHaveCount(0);
});
