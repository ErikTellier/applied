// Surfaces on a whiteboard (docs/specs/plots-and-algebra.md, items 15b and 15c), as a person makes them: `plot3d` typed is
// previewed then drawn, with its code fetched for it alone; entered, it is turned by a drag and by the arrow keys, and the
// wheel changes its range; what it was left with is kept, undone in one step and there after a reload; two surfaces have
// their colours; and all of it comes back when the graphics context is lost. Each test deletes the page it made.
import { PLOT_MARK } from '@applied/contracts/rich-text';
import { turnOf } from '@applied/contracts/surface';
import type { Page } from '@playwright/test';
import { expect, test } from '../support/test.js';
import { E2E } from '../servers.js';
import { pixelsOf, savedChanges } from '../support/board-view.js';

const SURFACE_CODE = /\/assets\/(?:surfaces|surface-[a-z]+|board-surfaces)-/u;
const FORMULA = '= plot3d(sin(x) cos(y), x = -3..3, y = -3..3)';
const BLOCK = { left: 60, top: 100, width: 420, height: 320 };

type View = readonly (number | null)[] | undefined;

let made: number | undefined;

test.beforeEach(async ({ page }) => {
  const answer = await fetch(`${E2E.apiUrl}/v1/pages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ section: 1, title: 'Surfaces' }),
  });
  made = ((await answer.json()) as { id: number }).id;
  await open(page);
});

test.afterEach(async () => {
  await fetch(`${E2E.apiUrl}/v1/pages/${String(made)}`, { method: 'DELETE' });
});

async function open(page: Page): Promise<void> {
  await page.goto(`/?page=${String(made)}&stats`);
  await expect(page.locator('canvas').first()).toBeVisible();
  await page.waitForFunction(() => '__board' in window);
}

// Where the board's corner is in the window
async function corner(page: Page): Promise<{ x: number; y: number }> {
  const board = await page.locator('canvas').first().boundingBox();
  return { x: board?.x ?? 0, y: board?.y ?? 0 };
}

// A rectangle drawn at BLOCK, and the formula typed in it, its editor left open
async function type(page: Page, formula: string): Promise<void> {
  const { x, y } = await corner(page);
  await page.keyboard.press('r');
  await page.mouse.move(x + BLOCK.left, y + BLOCK.top);
  await page.mouse.down();
  await page.mouse.move(x + BLOCK.left + BLOCK.width, y + BLOCK.top + BLOCK.height, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.press('=');
  await expect(page.getByRole('combobox', { name: 'Value or formula' })).toBeFocused();
  await page.keyboard.type(formula);
  await expect(page.getByRole('img', { name: 'Its surface' })).toBeVisible();
}

async function make(page: Page, formula: string): Promise<void> {
  await type(page, formula);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await savedChanges(page);
  await expect.poll(() => painted(page, 'blue')).toBeGreaterThan(2000);
}

// How many points of the block are of a surface's colour
async function painted(page: Page, colour: 'blue' | 'orange'): Promise<number> {
  const { x, y } = await corner(page);
  const { left, top, width, height } = BLOCK;
  const read = await pixelsOf(page, { x: x + left, y: y + top, width, height });
  let found = 0;

  for (let i = 0; i < width * height; i++) {
    const [red = 0, , blue = 0] = read(i % width, Math.floor(i / width));
    found += (colour === 'blue' ? blue - red : red - blue) > 100 ? 1 : 0;
  }

  return found;
}

// What the block's picture is, to tell whether it changed
async function picture(page: Page): Promise<string> {
  const { x, y } = await corner(page);
  const { left, top, width, height } = BLOCK;
  // Inside its sides, where the marks of the selection are not
  const read = await pixelsOf(page, {
    x: x + left + 20,
    y: y + top + 30,
    width: width - 40,
    height: height - 50,
  });
  let said = '';

  for (let i = 0; i < 400; i++) {
    said += read((i % 20) * 18, Math.floor(i / 20) * 13)
      .slice(0, 3)
      .join();
  }

  return said;
}

const entry = (page: Page) => page.getByRole('application', { name: /^Surface:/u });
const reset = (page: Page) => page.getByRole('button', { name: 'Reset the view' });

async function middle(page: Page): Promise<{ x: number; y: number }> {
  const { x, y } = await corner(page);
  return { x: x + BLOCK.left + BLOCK.width / 2, y: y + BLOCK.top + BLOCK.height * 0.6 };
}

async function enter(page: Page): Promise<void> {
  const { x, y } = await middle(page);
  await page.mouse.dblclick(x, y);
  await expect(entry(page)).toBeFocused();
}

async function leave(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(entry(page)).toBeHidden();
}

async function drag(page: Page, across: number, down: number): Promise<void> {
  const { x, y } = await middle(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + across, y + down, { steps: 5 });
  await page.mouse.up();
}

// The view kept with the last plot3d the server has
async function kept(): Promise<View> {
  const answer = await fetch(`${E2E.apiUrl}/v1/variables`);
  const { variables } = (await answer.json()) as {
    variables: { formula?: string; view?: number[] }[];
  };
  return variables.filter(({ formula }) => formula?.startsWith('plot3d')).at(-1)?.view;
}

// How the board's own block is turned: the last plot3d's
async function drawnTurn(page: Page): Promise<number[]> {
  const answer = await fetch(`${E2E.apiUrl}/v1/variables`);
  const { variables } = (await answer.json()) as {
    variables: { formula?: string; blocks?: { brick: number }[] }[];
  };
  const line = variables.filter(({ formula }) => formula?.startsWith('plot3d')).at(-1);
  const text = await page.evaluate(
    (key) =>
      (
        window as unknown as {
          __board: { fieldsOf: (key: string) => { text: string } | undefined };
        }
      ).__board.fieldsOf(key)?.text ?? '',
    `#${String(line?.blocks?.[0]?.brick)}`,
  );
  return turnOf(text.slice(text.indexOf(PLOT_MARK) + 1));
}

test('a surface is typed, previewed and drawn, its code fetched for it alone', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (request) => {
    if (SURFACE_CODE.test(request.url())) {
      asked.push(request.url());
    }
  });
  const { x, y } = await corner(page);
  await page.keyboard.press('r');
  await page.mouse.move(x + 600, y + 160);
  await page.mouse.down();
  await page.mouse.move(x + 760, y + 260, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.press('=');
  await page.keyboard.type('= plot(sin(x))');
  await expect(page.getByRole('img', { name: 'Its curve' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  expect(asked).toEqual([]);

  await make(page, FORMULA);
  expect(asked).not.toEqual([]);
});

test('entered, it turns under the hand, and is left as it was turned', async ({ page }) => {
  await make(page, FORMULA);
  const first = await picture(page);
  await enter(page);
  await expect(reset(page)).toBeHidden();
  // The place under the pointer is read
  const { x, y } = await middle(page);
  await page.mouse.move(x + 3, y);
  await expect(page.locator('.surface-value')).toHaveText(/^x = .+, y = .+, z = .+$/u);

  await drag(page, 110, -20);
  await expect(reset(page)).toBeVisible();
  // Nothing is written while it is entered
  expect(await kept()).toBeUndefined();
  await page.keyboard.press('ArrowRight');
  await leave(page);
  await expect.poll(kept).toHaveLength(6);
  const turned = await kept();
  expect(turned?.slice(0, 4)).toEqual([null, null, null, null]);
  await savedChanges(page);
  await page.keyboard.press('Escape');
  await expect.poll(() => picture(page)).not.toBe(first);

  // There again after a reload
  await open(page);
  await expect.poll(() => painted(page, 'blue')).toBeGreaterThan(2000);
  expect(await kept()).toEqual(turned);
  const [turn = 0, tilt = 0] = await drawnTurn(page);
  expect(turn).toBeCloseTo(Number(turned?.[4]), 2);
  expect(tilt).toBeCloseTo(Number(turned?.[5]), 2);
});

test('one step undoes a visit, whatever was done in it', async ({ page }) => {
  await make(page, FORMULA);
  await page.keyboard.press('Escape');
  const first = await picture(page);
  await enter(page);
  await drag(page, 60, 0);
  await drag(page, -140, 30);
  await page.mouse.wheel(0, 200);
  await leave(page);
  await expect.poll(kept).toHaveLength(6);
  await savedChanges(page);
  await page.keyboard.press('Control+z');
  await expect.poll(kept).toBeUndefined();
  await page.keyboard.press('Escape');
  await expect.poll(() => picture(page)).toBe(first);
});

test('the wheel changes its range, and it is worked out again; then it goes back', async ({
  page,
}) => {
  await make(page, FORMULA);
  await enter(page);
  const { x, y } = await middle(page);
  await page.mouse.move(x, y);
  const tried = page.waitForResponse('**/v1/variables/trial');
  await page.mouse.wheel(0, 400);
  expect((await tried).ok()).toBe(true);
  await expect(reset(page)).toBeVisible();
  await leave(page);
  await expect.poll(kept).toBeDefined();
  const [left, right] = (await kept()) ?? [];
  expect(Number(right) - Number(left)).toBeGreaterThan(7);
  // The board was not zoomed
  await expect(page.getByText('100%').first()).toBeVisible();

  await enter(page);
  await reset(page).click();
  await expect.poll(kept).toBeUndefined();
  await expect(reset(page)).toBeHidden();
  // Still entered: its ring is there, and it turns again
  await expect(entry(page)).toBeVisible();
  await drag(page, 80, 0);
  await expect(reset(page)).toBeVisible();
  await leave(page);
  await expect.poll(kept).toHaveLength(6);
});

test('two surfaces have their colours, and both come back with a lost context', async ({
  page,
}) => {
  await make(page, '= plot3d(sin(x) cos(y), (x + y) / 7, x = -3..3, y = -3..3)');
  await expect.poll(() => painted(page, 'orange')).toBeGreaterThan(2000);
  await page.evaluate(async () => {
    const lost = document
      .querySelector('canvas')
      ?.getContext('webgl2')
      ?.getExtension('WEBGL_lose_context');

    if (!lost) {
      throw new Error('The context cannot be lost here');
    }

    lost.loseContext();
    await new Promise((later) => setTimeout(later, 200));
    lost.restoreContext();
  });
  await expect.poll(() => painted(page, 'orange')).toBeGreaterThan(2000);
  expect(await painted(page, 'blue')).toBeGreaterThan(2000);
});

test('what cannot be drawn is refused in words', async ({ page }) => {
  await type(page, FORMULA);
  await page.keyboard.press('Control+a');
  await page.keyboard.type('= plot3d(x + y, x = 0 m..1 m, y = 0 s..1 s)');
  await expect(page.getByRole('img', { name: 'Its surface' })).toBeHidden();
  await expect(page.locator('.block-result')).toHaveText('m and s cannot be added');
});
