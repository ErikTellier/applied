// The interface's shell as a person meets it (criteria 8 to 12 of docs/specs/interface-shell.md,
// its layout since docs/specs/whiteboard-shell.md), with the real mouse and keyboard, on the
// board of E2E_SQUARES bricks:
// - the page tree, the top bar, the dock, the inspector, the page's title and the zoom at the
//   design's places (whiteboard-shell.md, items 1 to 3 and 7), the board filling the rest, its
//   dots drawn;
// - a brick drawn with Rectangle by a click and by a drag, its text typed straight after the
//   release, kept after a reload and shown on a second page within 3 s;
// - the project (from its menu) and the page renamed, seen after a reload and by a second page;
// - the saving's state, at the tree's foot, while the API cannot be reached, then once it can;
// - an empty page's hint and first brick;
// - Ctrl+K finds a page and a command and runs them; Ctrl+I shows and hides the inspector,
//   remembered; the tree's + makes a whiteboard, its title being typed (whiteboard-shell.md,
//   acceptance criteria 7 and 8, items 2 and 5).
// Each test works left of the board, where it is empty, and deletes the bricks it made.
import { BOARD_BACKGROUND } from '@applied/contracts/chunk';
import { DEFAULT_PAGE_TITLE, DEFAULT_TITLE } from '@applied/contracts/title';
import { expect, test, type Page } from '@playwright/test';
import { E2E, E2E_SQUARES, seedBoard } from '../servers.js';
import {
  boardFrame,
  distance,
  query,
  rgb,
  savedChanges,
  TOLERANCE,
  viewAt,
} from '../support/board-view.js';
import {
  brick,
  colourAt,
  create,
  emptyCorner,
  fieldsOn,
  onScreen,
  remove,
  type Hooks,
} from '../support/test-bricks.js';
import { readStats } from '../support/stats.js';
import { dockTool } from '../support/commands.js';
import { folderRows, pageRows, tree } from '../support/tree.js';

// The design's values (board-grid.ts; whiteboard-shell.md, item 1: the tree 240 px wide, the top
// bar 44 px high, the inspector 280 px wide; item 7: the zoom at the board's top right)
const DOT = 0xd5d9df;
const GRID_STEP = 20;

// A brick drawn by a click, in units
const CLICK_WIDTH = 176;
const CLICK_HEIGHT = 72;

// How soon a second page shows a change, in ms
const OTHER_PAGE_MS = 3_000;
const TREE_WIDTH = 240;
const TOP_BAR_HEIGHT = 44;
const INSPECTOR_WIDTH = 280;
// How far from the board's top right corner the zoom's pill may sit, in px
const ZOOM_CORNER_PX = 40;

const savedState = (page: Page) => tree(page).locator('.page-tree-save');
const inspectorPanel = (page: Page) => page.getByRole('complementary', { name: 'Inspector' });
const palette = (page: Page) => page.getByRole('dialog', { name: 'Command palette' });

// The bricks whose text is one of these, by text
async function bricksTexted(
  texts: string[],
): Promise<Map<string, { id: number; x: number; y: number; width: number; height: number }>> {
  const rows = await query<{
    id: number;
    text: string;
    x: number;
    y: number;
    width: number;
    height: number;
  }>(
    `SELECT id, text, x, y,
            width, height
       FROM brick WHERE text IN (SELECT value FROM json_each(?1))`,
    [texts],
  );

  return new Map(rows.map(({ text, ...rest }) => [text, rest]));
}

// The first page's title put through the API
async function putPageTitle(title: string): Promise<void> {
  const response = await fetch(`${E2E.apiUrl}/v1/pages/1`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  });
  expect(response.status).toBe(200);
}

// The board's title put through the API
async function putTitle(title: string): Promise<void> {
  const response = await fetch(`${E2E.apiUrl}/v1/board/title`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  });
  expect(response.status).toBe(200);
}

test('shows the tree, the top bar, the dock, the inspector and the zoom where the design puts them, over the dots', async ({
  page,
}) => {
  const corner = await emptyCorner();
  // A point of the grid, left of the board where no brick lies
  const dot = {
    x: Math.round(corner.x / GRID_STEP) * GRID_STEP,
    y: Math.round(corner.y / GRID_STEP) * GRID_STEP,
  };
  const screen = await viewAt(page, dot.x, dot.y, { texts: false });
  const size = screen.size;

  // The board fills the window right of the tree, under the top bar, left of the inspector, to
  // the window's bottom
  const window = page.viewportSize() ?? { width: 0, height: 0 };
  expect(await page.locator('canvas').boundingBox()).toEqual(size);
  expect(size.x).toBe(TREE_WIDTH);
  expect(size.y).toBe(TOP_BAR_HEIGHT);
  expect(size.x + size.width).toBe(window.width - INSPECTOR_WIDTH);
  expect(size.y + size.height).toBe(window.height);
  // On a whole device pixel at 125, 150 and 175 % too: the canvas drawn without resampling
  expect([size.x % 4, size.y % 4]).toEqual([0, 0]);

  // The tree at the left, the project's name at its top, the saving's state at its foot; the
  // top bar over the board, the page's path in it; the inspector at the right, showing the page
  expect(await tree(page).boundingBox()).toMatchObject({ x: 0, y: 0, width: TREE_WIDTH });
  await expect(tree(page).getByRole('button', { name: `Project ${DEFAULT_TITLE}` })).toHaveText(
    /My notebook/,
  );
  await expect(savedState(page)).toHaveText('Saved');
  expect(await page.locator('.top-bar').boundingBox()).toMatchObject({
    x: TREE_WIDTH,
    y: 0,
    height: TOP_BAR_HEIGHT,
  });
  await expect(page.getByRole('navigation', { name: 'Path' })).toHaveText(
    `Notes/${DEFAULT_PAGE_TITLE}`,
  );
  expect(await inspectorPanel(page).boundingBox()).toMatchObject({
    x: window.width - INSPECTOR_WIDTH,
    width: INSPECTOR_WIDTH,
  });
  await expect(page.getByRole('button', { name: 'Inspector (Ctrl+I)' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // No ribbon, no tab (acceptance criterion 1); the dock's four blocks, Select pressed
  await expect(page.getByRole('tab')).toHaveCount(0);
  for (const name of ['Insert', 'Move and draw', "The page's tools", 'Note']) {
    await expect(page.getByRole('toolbar', { name, exact: true })).toBeVisible();
  }
  await expect(dockTool(page, 'Select (V)')).toHaveAttribute('aria-pressed', 'true');
  await expect(dockTool(page, 'Shapes (R, O, D)')).toHaveAttribute('aria-pressed', 'false');

  // The tree hidden and shown again from the top bar's button
  const hide = page.getByRole('button', { name: 'Hide the tree (Ctrl+Shift+\\)' });
  await expect(hide).toHaveAttribute('aria-pressed', 'true');
  await hide.click();
  await expect(tree(page)).toBeHidden();
  await expect(hide).toHaveAttribute('aria-pressed', 'false');
  await hide.click();
  await expect(tree(page)).toBeVisible();

  // The tree: the one folder and its one page, current; the page's title over the board
  await expect(folderRows(page)).toHaveText(['Notes']);
  await expect(pageRows(page)).toHaveText([DEFAULT_PAGE_TITLE]);
  await expect(pageRows(page)).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(DEFAULT_PAGE_TITLE);

  // The zoom's pill at the board's top right (whiteboard-shell.md, item 7)
  const pill = page.getByRole('button', { name: 'Zoom 100%, menu' });
  const zoom = await pill.boundingBox();
  const right = (zoom?.x ?? 0) + (zoom?.width ?? 0);
  expect(right).toBeLessThanOrEqual(size.x + size.width);
  expect(right).toBeGreaterThan(size.x + size.width - ZOOM_CORNER_PX);
  expect(zoom?.y ?? 0).toBeGreaterThanOrEqual(size.y);
  expect(zoom?.y ?? 0).toBeLessThan(size.y + ZOOM_CORNER_PX);
  await expect(pill).toHaveText('100%');

  // At 100%, a dot on the grid's point, the board's background half a step away
  const onDot = onScreen(screen, dot.x, dot.y);
  const between = onScreen(screen, dot.x + GRID_STEP / 2, dot.y + GRID_STEP / 2);
  expect(distance(await colourAt(page, onDot), rgb(DOT))).toBeLessThanOrEqual(TOLERANCE);
  expect(distance(await colourAt(page, between), rgb(BOARD_BACKGROUND))).toBeLessThanOrEqual(
    TOLERANCE,
  );
});

test('draws a brick by a click and by a drag, its text typed at once, on every page', async ({
  page,
  browser,
}) => {
  const corner = await emptyCorner();
  const texts = ['Brique cliquée', 'Brique glissée'];
  const screen = await viewAt(page, corner.x, corner.y, { texts: false });
  const at = (x: number, y: number) => onScreen(screen, x, y);

  // A second page on the same place
  const context = await browser.newContext({ baseURL: E2E.baseUrl, viewport: page.viewportSize() });
  const other = await context.newPage();
  await viewAt(other, corner.x, corner.y, { texts: false });

  try {
    // A click: a brick of 176 × 72 centred on it, selected, its text open at once
    const click = at(corner.x - 200, corner.y);
    await page.keyboard.press('r');
    await expect(dockTool(page, 'Shapes (R, O, D)')).toHaveAttribute('aria-pressed', 'true');
    await page.mouse.click(click.x, click.y);
    await page.keyboard.type(texts[0] ?? '');
    await expect(page.locator('textarea.brick-text-field')).toHaveValue(texts[0] ?? '');
    await expect(dockTool(page, 'Select (V)')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');

    // A drag, up and left: the rectangle dragged
    const from = at(corner.x + 300, corner.y + 120);
    const to = at(corner.x + 60, corner.y + 20);
    await page.keyboard.press('r');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.type(texts[1] ?? '');
    await page.keyboard.press('Escape');
    await savedChanges(page);

    const made = await bricksTexted(texts);
    const clicked = made.get(texts[0] ?? '');
    const dragged = made.get(texts[1] ?? '');
    expect(clicked).toMatchObject({
      x: corner.x - 200 - CLICK_WIDTH / 2,
      y: corner.y - CLICK_HEIGHT / 2,
      width: CLICK_WIDTH,
      height: CLICK_HEIGHT,
    });
    expect(dragged?.x).toBeCloseTo(corner.x + 60, -1);
    expect(dragged?.y).toBeCloseTo(corner.y + 20, -1);
    expect(dragged?.width).toBeCloseTo(240, -1);
    expect(dragged?.height).toBeCloseTo(100, -1);

    // Selected still, by its id once baked (the page's reference until then)
    await expect
      .poll(() =>
        page.evaluate(() => [...((window as unknown as Hooks).__selection?.selected ?? [])]),
      )
      .toEqual([`#${String(dragged?.id)}`]);

    // The second page shows both within 3 s
    await expect
      .poll(
        async () =>
          (await fieldsOn(other, clicked?.id ?? 0))?.text === texts[0] &&
          (await fieldsOn(other, dragged?.id ?? 0))?.text === texts[1],
        { timeout: OTHER_PAGE_MS },
      )
      .toBe(true);

    // Kept after a reload
    await viewAt(page, corner.x, corner.y);
    expect((await fieldsOn(page, clicked?.id ?? 0))?.text).toBe(texts[0]);
    expect((await fieldsOn(page, dragged?.id ?? 0))?.text).toBe(texts[1]);
  } finally {
    await context.close();
    const left = await bricksTexted(texts);
    await remove(
      page,
      [...left.values()].map((made) => made.id),
    );
  }
});

test('renames the project and the page, both shown after a reload and by a second page', async ({
  page,
  browser,
}) => {
  const project = 'Architecture du paiement';
  const title = 'Flux de paiement';
  await page.goto('/');
  const context = await browser.newContext({ baseURL: E2E.baseUrl });
  const other = await context.newPage();
  await other.goto('/');
  const heading = (on: Page) => on.getByRole('heading', { level: 1 });
  const projectName = (on: Page) => tree(on).locator('.page-tree-project-name');
  await expect(heading(other)).toHaveText(DEFAULT_PAGE_TITLE);

  try {
    // The project, from its menu at the tree's top (whiteboard-shell.md, item 2)
    await projectName(page).click();
    await page.getByRole('menuitem', { name: 'Rename project' }).click();
    const field = page.getByRole('textbox', { name: 'Project name' });
    await expect(field).toBeFocused();
    await page.keyboard.type(project);
    await page.keyboard.press('Enter');
    await expect(projectName(page)).toHaveText(project);

    // The page, in its header: the tree and the top bar's path follow
    await heading(page).getByRole('button').click();
    await expect(page.getByRole('textbox', { name: 'Page title' })).toBeFocused();
    await page.keyboard.type(title);
    await page.keyboard.press('Enter');
    await expect(heading(page)).toHaveText(title);
    await expect(pageRows(page)).toHaveText([title]);
    await expect(page.getByRole('navigation', { name: 'Path' })).toHaveText(`Notes/${title}`);
    await expect(page).toHaveTitle(`${title} – ${project}`);

    await expect(projectName(other)).toHaveText(project, { timeout: OTHER_PAGE_MS });
    await expect(heading(other)).toHaveText(title, { timeout: OTHER_PAGE_MS });

    await page.reload();
    await expect(heading(page)).toHaveText(title);
    await expect(projectName(page)).toHaveText(project);
  } finally {
    await context.close();
    await putTitle(DEFAULT_TITLE);
    await putPageTitle(DEFAULT_PAGE_TITLE);
  }
});

test('says "Offline" while the API cannot be reached, then saves the changes', async ({ page }) => {
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, 200, 80, 'Hors ligne avant');
  const ids = await create(page, [made]);
  const id = ids.get(made.text) ?? 0;

  try {
    await viewAt(page, corner.x, corner.y);
    await expect(savedState(page)).toHaveText('Saved');

    // The API out of reach: a change made meanwhile waits
    await page.route('**/v1/**', (route) => route.abort('connectionrefused'));
    await page.evaluate((key) => {
      (window as unknown as Hooks).__board?.apply([
        { op: 'update', id: key, fields: { text: 'Hors ligne après' } },
      ]);
    }, id);
    await expect(savedState(page)).toHaveText('Offline');

    // Back: the change saved
    await page.unroute('**/v1/**');
    await expect(savedState(page)).toHaveText('Saved', { timeout: 15_000 });
    const [row] = await query<{ text: string }>('SELECT text FROM brick WHERE id = ?1', [id]);
    expect(row?.text).toBe('Hors ligne après');
  } finally {
    await page.unrouteAll();
    await remove(page, [id]);
  }
});

test.describe('an empty board', () => {
  test.afterAll(() => {
    seedBoard(E2E_SQUARES);
  });

  test('shows the hint until a first brick is drawn, kept after a reload', async ({ page }) => {
    seedBoard(0);
    await page.goto('/?stats');
    await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);
    const size = await boardFrame(page);

    await expect(page.getByText(/An empty whiteboard\. Draw with the tools below/)).toBeVisible();
    await expect(dockTool(page, 'Shapes (R, O, D)')).toBeVisible();
    expect((await readStats(page)).scale).toBe(1);

    // The first brick, drawn by a click left of the hint
    await page.keyboard.press('r');
    await page.mouse.click(size.x + size.width / 4, size.y + size.height / 2);
    await page.keyboard.type('Première');
    await page.keyboard.press('Escape');
    await expect(page.getByText(/An empty whiteboard/)).toBeHidden();
    await savedChanges(page);

    const [row] = await query<{ count: number; text: string }>(
      'SELECT count(*) AS count, max(text) AS text FROM brick',
      [],
    );
    expect(row).toEqual({ count: 1, text: 'Première' });

    await page.reload();
    await expect(page.locator('canvas')).toBeVisible();
    await expect(page.getByText(/An empty whiteboard/)).toBeHidden();
    await expect.poll(async () => (await readStats(page)).total).toBe(1);
  });
});

test.describe('the shell', () => {
  // The pages a test made, deleted through the API
  const made: number[] = [];

  test.afterEach(async () => {
    for (const id of made.splice(0)) {
      await fetch(`${E2E.apiUrl}/v1/pages/${String(id)}`, { method: 'DELETE' });
    }
  });

  test('finds a page and a command with Ctrl+K, and Enter runs each', async ({ page }) => {
    const gearbox = (await (
      await fetch(`${E2E.apiUrl}/v1/pages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ section: 1, title: 'Gearbox' }),
      })
    ).json()) as { id: number };
    made.push(gearbox.id);
    await page.goto('/');
    await page.locator('canvas').focus();

    // A page, by its title: Enter opens it
    await page.keyboard.press('Control+k');
    const field = palette(page).getByRole('combobox');
    await expect(field).toBeFocused();
    await field.fill('gearb');
    await expect(
      palette(page)
        .getByRole('group', { name: 'Pages' })
        .getByRole('option', { name: /Gearbox/ }),
    ).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(palette(page)).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`[?&]page=${String(gearbox.id)}`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Gearbox');

    // A command, by its name: Enter runs it, the Hand then the tool in use
    await page.keyboard.press('Control+k');
    await field.fill('Hand');
    await expect(
      palette(page)
        .getByRole('group', { name: 'Commands' })
        .getByRole('option', { name: /^Hand/ })
        .first(),
    ).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(palette(page)).toHaveCount(0);
    await expect(dockTool(page, 'Hand (H)')).toHaveAttribute('aria-pressed', 'true');
  });

  test("shows the page's title on its card once the view is still, hidden by a pan", async ({
    page,
  }) => {
    await page.goto('/');
    const header = page.locator('.page-header');
    const canvas = page.locator('canvas');

    // Shown once the page has opened, on a card of its own: it reads over the board
    await expect(header).toHaveAttribute('data-shown', 'true');
    await expect(header).toHaveCSS('opacity', '1');
    await expect(header).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');

    // A pan hides it at once, and the pointer goes through it to the board
    const size = await canvas.boundingBox();
    await page.mouse.move((size?.x ?? 0) + 300, (size?.y ?? 0) + 200);
    await page.mouse.wheel(0, 120);
    await expect(header).toHaveAttribute('data-shown', 'false');
    await expect(header).toHaveCSS('pointer-events', 'none');
    await expect(header).toHaveCSS('opacity', '0');

    // Back once the view has been still for STILL_MS (2 s), its title renamed by a click again
    await expect(header).toHaveAttribute('data-shown', 'true', { timeout: 4000 });
    await expect(header).toHaveCSS('opacity', '1');
    await page.getByRole('heading', { level: 1 }).getByRole('button').click();
    await expect(page.getByRole('textbox', { name: 'Page title' })).toBeFocused();
    await page.keyboard.press('Escape');
  });

  test('shows and hides the inspector with Ctrl+I, remembered after a reload', async ({ page }) => {
    await page.goto('/');
    const button = page.getByRole('button', { name: 'Inspector (Ctrl+I)' });
    const canvas = page.locator('canvas');
    await expect(inspectorPanel(page)).toBeVisible();
    const narrow = (await canvas.boundingBox())?.width ?? 0;

    // Hidden: the board takes its room
    await canvas.focus();
    await page.keyboard.press('Control+i');
    await expect(inspectorPanel(page)).toHaveCount(0);
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await expect
      .poll(async () => (await canvas.boundingBox())?.width)
      .toBe(narrow + INSPECTOR_WIDTH);

    // Still hidden after a reload, then shown again by the top bar's button
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(inspectorPanel(page)).toHaveCount(0);
    await button.click();
    await expect(inspectorPanel(page)).toBeVisible();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
  });

  test("makes a whiteboard from the tree's +, its title being typed", async ({ page }) => {
    await page.goto('/');
    await tree(page).getByRole('button', { name: 'New page', exact: true }).click();

    // A whiteboard or a folder, the only kinds there are (whiteboard-1-0.md, item 2)
    const menu = page.getByRole('menu', { name: 'New page' });
    await expect(menu.getByRole('menuitem')).toHaveText([/Whiteboard/, /Folder/]);
    await menu.getByRole('menuitem', { name: /Whiteboard/ }).click();

    // Opened, its title being typed in its row, the empty board's hint shown
    const field = tree(page).getByRole('textbox', { name: 'Page title' });
    await expect(field).toBeFocused();
    await expect(pageRows(page)).toHaveCount(2);
    await expect(page.getByText(/An empty whiteboard/)).toBeVisible();
    await page.keyboard.type('Sketches');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sketches');
    await expect(tree(page).locator('li[aria-current="page"]')).toHaveText('Sketches');

    const id = Number(new URL(page.url()).searchParams.get('page'));
    made.push(id);
    const listed = (await (await fetch(`${E2E.apiUrl}/v1/board`)).json()) as {
      notebook: { pages: { id: number; title: string }[] };
    };
    expect(listed.notebook.pages.find((entry) => entry.id === id)).toMatchObject({
      title: 'Sketches',
    });
  });
});
