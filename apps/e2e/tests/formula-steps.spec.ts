// What a person does right after a formula (docs/specs/plots-and-algebra.md, items 14 and 37): a double click on a plot
// just made goes inside it however late the server's answer is, and the box a next step
// makes is seen whole, and Solve answers for an equation made only written, or says why not. A chart is seen filled as it is typed. Each test has a page of its own, deleted after it.
import type { Page } from '@playwright/test';
import { expect, test } from '../support/test.js';
import { E2E } from '../servers.js';
import { boardFrame, savedChanges } from '../support/board-view.js';
import { readStats } from '../support/stats.js';

const FIELD = { name: 'Value or formula' };

let made: number | undefined;

test.beforeEach(async ({ page }) => {
  const answer = await fetch(`${E2E.apiUrl}/v1/pages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ section: 1, title: 'Steps' }),
  });
  made = ((await answer.json()) as { id: number }).id;
  await page.goto(`/?page=${String(made)}&stats`);
  await expect(page.locator('canvas').first()).toBeVisible();
  await page.waitForFunction(() => '__board' in window);
  // The board has its place between the panels once they are there
  await expect(page.getByRole('complementary', { name: 'Inspector' })).toBeVisible();
});

test.afterEach(async () => {
  await fetch(`${E2E.apiUrl}/v1/pages/${String(made)}`, { method: 'DELETE' });
});

// A rectangle drawn at a place of the board's element, and a formula typed in it
async function make(
  page: Page,
  formula: string,
  { left, top, width, height } = { left: 200, top: 120, width: 420, height: 320 },
): Promise<{ x: number; y: number }> {
  const frame = await boardFrame(page);
  await page.keyboard.press('r');
  await page.mouse.move(frame.x + left, frame.y + top);
  await page.mouse.down();
  await page.mouse.move(frame.x + left + width, frame.y + top + height, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.press('=');
  await expect(page.getByRole('combobox', FIELD)).toBeFocused();
  await page.keyboard.type(formula);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('combobox', FIELD)).toBeHidden();
  return { x: frame.x + left + width / 2, y: frame.y + top + height * 0.6 };
}

// The answers to the formulas written, held until they are let go
async function held(page: Page): Promise<() => void> {
  let answer: () => void = () => undefined;
  const answered = new Promise<void>((done) => (answer = done));
  await page.route('**/v1/blocks', async (route) => {
    const response = await route.fetch();
    await answered;
    await route.fulfill({ response });
  });
  return answer;
}

for (const [name, formula] of [
  ['plot', 'plot(sin(x))'],
  ['surface', 'plot3d(sin(x) cos(y), x = -3..3, y = -3..3)'],
] as const) {
  test(`a double click on a ${name} just made goes inside it once it is answered`, async ({
    page,
  }) => {
    const answer = await held(page);
    const { x, y } = await make(page, formula);
    await page.mouse.dblclick(x, y);
    // Its formula is not what was asked for, now or later
    await page.waitForTimeout(400);
    await expect(page.getByRole('combobox', FIELD)).toBeHidden();
    answer();
    await expect(page.getByRole('application', { name: /^(?:Plot|Surface)/u })).toBeFocused();
    await expect(page.getByRole('combobox', FIELD)).toBeHidden();
  });
}

test('a double click waiting for a plot is forgotten when something else is done', async ({
  page,
}) => {
  const answer = await held(page);
  const { x, y } = await make(page, 'plot(sin(x))');
  await page.mouse.dblclick(x, y);
  await page.keyboard.press('Escape');
  answer();
  await savedChanges(page);
  await page.waitForTimeout(400);
  await expect(page.getByRole('application', { name: /^Plot/u })).toBeHidden();
  await expect(page.getByRole('combobox', FIELD)).toBeHidden();
});

for (const [step, formula] of [
  ['Histogram', '[12.1; 11.8; 12.6; 13; 12.2; 11.8; 14.9]'],
  ['Plot', 'x -> x^2 - 4'],
] as const) {
  test(`the box of ${step} is seen whole, at the same zoom`, async ({ page }) => {
    const frame = await boardFrame(page);
    const place = { left: frame.width - 260, top: frame.height - 260, width: 200, height: 70 };
    await make(page, formula, place);
    const before = await readStats(page);
    await page
      .getByRole('toolbar', { name: 'Next steps' })
      .getByRole('button', { name: step })
      .click();
    // The box selected, as it is on the screen
    const shown = () =>
      page.evaluate(() => {
        const { __board, __selection } = window as unknown as {
          __board: {
            fieldsOf: (key: string) => Record<'x' | 'y' | 'width' | 'height', number> & {
              text: string;
            };
          };
          __selection: { selected: ReadonlySet<string> };
        };
        const [key = ''] = __selection.selected;
        return __board.fieldsOf(key);
      });
    await expect.poll(async () => (await shown()).text).not.toBe('');
    await expect.poll(async () => (await shown()).height).toBeGreaterThanOrEqual(220);

    const missing = async (): Promise<number> => {
      const box = await shown();
      const { centerX, centerY, scale } = await readStats(page);
      const left = (box.x - centerX) * scale + frame.width / 2;
      const top = (box.y - centerY) * scale + frame.height / 2;
      return Math.max(
        -left,
        -top,
        left + box.width * scale - frame.width,
        // Over the dock at the board's foot
        top + box.height * scale - (frame.height - 76),
      );
    };
    await expect.poll(missing).toBeLessThanOrEqual(0);
    expect((await readStats(page)).scale).toBe(before.scale);
  });
}

test('Solve answers for an equation made only written, or says why not', async ({ page }) => {
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  const solve = page
    .getByRole('toolbar', { name: 'Next steps' })
    .getByRole('button', { name: 'Solve' });
  await make(page, 'z^2 - 5 z + 6 = 0');
  await savedChanges(page);
  const written = inspector.getByRole('switch', { name: 'Only written' });

  if ((await written.getAttribute('aria-checked')) !== 'true') {
    const more = inspector.getByRole('button', { name: 'More' });

    if ((await more.getAttribute('aria-expanded')) !== 'true') {
      await more.click();
    }

    await written.click();
  }

  await expect(written).toBeChecked();
  await solve.click();
  await expect(inspector.getByText('z = 2 or z = 3')).toBeVisible();

  // One with a sign that has no value
  await make(page, 'vec(q) = -K grad(h)', { left: 700, top: 120, width: 320, height: 90 });
  await solve.click();
  await expect(inspector.getByText('vec is not a function')).toBeVisible();
});

test('a chart is seen as it is typed, its slices filled', async ({ page }) => {
  await page.keyboard.press('r');
  const board = await boardFrame(page);
  await page.mouse.move(board.x + 200, board.y + 120);
  await page.mouse.down();
  await page.mouse.move(board.x + 500, board.y + 340, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.type("=pie(['Red ones'; 'Blue ones']; [3; 5])");
  const slice = page.locator('.plot-preview path[stroke="none"]').first();
  await expect(slice).toBeVisible();
  expect(await slice.evaluate((path) => getComputedStyle(path).fill)).not.toBe('none');
  await page.keyboard.press('Escape');
});
