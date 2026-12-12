// The interface's shell as a person meets it (criteria 8 to 12 of docs/specs/interface-shell.md,
// its layout since docs/specs/notebook.md),
// with the real mouse and keyboard, on the board of E2E_SQUARES bricks:
// - the title bar, the ribbon, the notebook's lists, the page's title and the zoom at the
//   design's places, sizes and colours (docs/specs/notebook.md, C1-Calm), the board filling the
//   page, its dots drawn;
// - a brick drawn with Rectangle by a click and by a drag, its text typed straight after the
//   release, kept after a reload and shown on a second page within 3 s;
// - the project and the page renamed, seen after a reload and by a second page;
// - the saving's state while the API cannot be reached, then once it can;
// - an empty page's hint and first brick.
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
import { expectTool } from '../support/ribbon.js';

// The design's values (apps/web/src/ui/tokens.css, board-grid.ts)
const SURFACE = 'rgb(255, 255, 255)';
const ACCENT_SOFT = 'rgb(232, 239, 254)';
const DOT = 0xd5d9df;
const GRID_STEP = 20;

// A brick drawn by a click, in units
const CLICK_WIDTH = 176;
const CLICK_HEIGHT = 72;

// How soon a second page shows a change, in ms
const OTHER_PAGE_MS = 3_000;

const savedState = (page: Page) => page.locator('.save-state');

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

test('shows the title bar, the ribbon, the lists and the zoom where the design puts them, over the dots', async ({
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

  // The board fills the page, right of the lists and under the ribbon, to the window's edges
  const window = page.viewportSize() ?? { width: 0, height: 0 };
  expect(await page.locator('canvas').boundingBox()).toEqual(size);
  expect(size.x + size.width).toBe(window.width);
  expect(size.y + size.height).toBe(window.height);
  expect(size.x).toBeGreaterThan(0);
  expect(size.y).toBeGreaterThan(0);
  // On a whole device pixel at 125, 150 and 175 % too: the canvas drawn without resampling
  expect([size.x % 4, size.y % 4]).toEqual([0, 0]);

  // The title bar at the top, the project's name and the saving's state in it
  expect(await page.locator('.title-bar').boundingBox()).toMatchObject({ x: 0, y: 0, height: 40 });
  await expect(page.locator('.title-bar-name')).toHaveText(DEFAULT_TITLE);
  await expect(savedState(page)).toHaveText('Saved');

  // The ribbon: Home shown, one white line, its 32 px buttons, Select pressed
  await expect(page.getByRole('tab', { name: 'Home' })).toHaveAttribute('aria-selected', 'true');
  const line = page.getByRole('tabpanel', { name: 'Home' });
  expect(await line.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(SURFACE);
  const selection = page.getByRole('button', { name: 'Select (V)' });
  await expect(selection).toHaveAttribute('aria-pressed', 'true');
  expect(await selection.boundingBox()).toMatchObject({ width: 32, height: 32 });
  expect(await selection.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(
    ACCENT_SOFT,
  );
  await expect(page.getByRole('button', { name: 'Ellipse (O)' })).not.toHaveAttribute(
    'aria-disabled',
    'true',
  );
  // The fixed bar, left of the tab's line, never wrapped, at the same place on every tab
  // (ribbon-unified.md, item 1)
  const fixed = page.getByRole('toolbar', { name: 'Always there' });
  const tools = await fixed.boundingBox();
  const lineBox = await line.boundingBox();
  expect((tools?.x ?? 0) + (tools?.width ?? 0)).toBeLessThan(lineBox?.x ?? 0);
  expect(tools?.height).toBe(44);
  const undo = await fixed.getByRole('button', { name: 'Undo (Ctrl+Z)' }).boundingBox();
  await page.getByRole('tab', { name: 'View' }).click();
  expect(await fixed.getByRole('button', { name: 'Undo (Ctrl+Z)' }).boundingBox()).toEqual(undo);
  await page.getByRole('tab', { name: 'Home' }).click();

  // The lists hidden and shown again from the fixed bar's button
  const lists = page.getByRole('button', { name: 'Hide the lists (Ctrl+Shift+H)' });
  await expect(lists).toHaveAttribute('aria-pressed', 'true');
  await lists.click();
  await expect(page.getByRole('list', { name: 'Sections' })).toBeHidden();
  await page.getByRole('button', { name: 'Show the lists (Ctrl+Shift+H)' }).click();

  // The lists: the one section and its one page, current; the page's title over the board
  await expect(page.getByRole('list', { name: 'Sections' }).getByRole('listitem')).toHaveText([
    'Notes',
  ]);
  const pages = page.getByRole('list', { name: 'Pages' }).getByRole('listitem');
  await expect(pages).toHaveText([DEFAULT_PAGE_TITLE]);
  await expect(pages).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(DEFAULT_PAGE_TITLE);

  // The zoom menu's pill 16 px from the page's right, 20 px from its bottom (zoom-menu.md)
  const pill = page.getByRole('button', { name: 'Zoom 100%, menu' });
  const zoom = await pill.boundingBox();
  expect((zoom?.x ?? 0) + (zoom?.width ?? 0)).toBeCloseTo(size.x + size.width - 16, 0);
  expect((zoom?.y ?? 0) + (zoom?.height ?? 0)).toBeCloseTo(size.y + size.height - 20, 0);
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
    await expectTool(page, 'Rectangle (R)');
    await page.mouse.click(click.x, click.y);
    await page.keyboard.type(texts[0] ?? '');
    await expect(page.locator('textarea.brick-text-field')).toHaveValue(texts[0] ?? '');
    await expectTool(page, 'Select (V)');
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
  const projectName = (on: Page) => on.locator('.title-bar-name');
  await expect(heading(other)).toHaveText(DEFAULT_PAGE_TITLE);

  try {
    // The project, in the title bar
    await projectName(page).click();
    const field = page.getByRole('textbox', { name: 'Project name' });
    await expect(field).toBeFocused();
    await page.keyboard.type(project);
    await page.keyboard.press('Enter');
    await expect(projectName(page)).toHaveText(project);

    // The page, in its header: the list follows
    await heading(page).getByRole('button').click();
    await expect(page.getByRole('textbox', { name: 'Page title' })).toBeFocused();
    await page.keyboard.type(title);
    await page.keyboard.press('Enter');
    await expect(heading(page)).toHaveText(title);
    await expect(page.getByRole('list', { name: 'Pages' }).getByRole('listitem')).toHaveText([
      title,
    ]);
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

    await expect(page.getByText(/The page is empty/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Rectangle (R)' })).toBeVisible();
    expect((await readStats(page)).scale).toBe(1);

    // The first brick, drawn by a click left of the hint
    await page.keyboard.press('r');
    await page.mouse.click(size.x + size.width / 4, size.y + size.height / 2);
    await page.keyboard.type('Première');
    await page.keyboard.press('Escape');
    await expect(page.getByText(/The page is empty/)).toBeHidden();
    await savedChanges(page);

    const [row] = await query<{ count: number; text: string }>(
      'SELECT count(*) AS count, max(text) AS text FROM brick',
      [],
    );
    expect(row).toEqual({ count: 1, text: 'Première' });

    await page.reload();
    await expect(page.locator('canvas')).toBeVisible();
    await expect(page.getByText(/The page is empty/)).toBeHidden();
    await expect.poll(async () => (await readStats(page)).total).toBe(1);
  });
});
