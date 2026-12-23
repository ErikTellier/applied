// What a person does right after a formula (docs/specs/plots-and-algebra.md, items 14 and 37): a double click on a plot
// just made goes inside it however late the server's answer is. Each test has a page of its own, deleted after it.
import type { Page } from '@playwright/test';
import { expect, test } from '../support/test.js';
import { E2E } from '../servers.js';
import { boardFrame, savedChanges } from '../support/board-view.js';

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
