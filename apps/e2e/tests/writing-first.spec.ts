// Writing first (docs/specs/one-simple-app.md, items 9 to 12), with the real keyboard and mouse:
// - acceptance scenario 1: five linked boxes, a note, a value and two tables joined, in at most 5 clicks;
// - a line left empty leaves nothing; a click elsewhere keeps the text; a click with something chosen only
//   unchooses; Tab on a box chosen writes the next; nothing lands on another object;
// - ten lines pasted are ten boxes, taken away by one Ctrl+Z.
import type { Page } from '@playwright/test';
import { E2E } from '../servers.js';
import { reset } from '../support/agents.js';
import { boardFrame, query, savedChanges } from '../support/board-view.js';
import { expect, test } from '../support/test.js';
import { tree } from '../support/tree.js';

test.beforeEach(reset);
test.afterEach(reset);

interface Row {
  id: number;
  text: string;
  shape: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

// The two pages of the scenario, empty: what they hold is looked for by region
async function newPage(title: string, kind: string): Promise<{ id: number; region: number }> {
  const board = (await (await fetch(`${E2E.apiUrl}/v1/board`)).json()) as {
    notebook: { sections: { id: number }[] };
  };
  const response = await fetch(`${E2E.apiUrl}/v1/pages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ section: board.notebook.sections[0]?.id, title, kind }),
  });

  return (await response.json()) as { id: number; region: number };
}

// The bricks made after this one
const bricksAfter = (last: number): Promise<Row[]> =>
  query<Row & Record<string, string | number>>(
    'SELECT id, text, shape, x, y, width, height FROM brick WHERE id > ?1 ORDER BY id',
    [last],
  );

async function lastBrick(): Promise<number> {
  const [row] = await query<{ last: number }>('SELECT coalesce(max(id), 0) AS last FROM brick', []);
  return row?.last ?? 0;
}

const line = (page: Page) => page.getByRole('textbox', { name: 'Write', exact: true });

async function openPage(page: Page, id: number): Promise<{ x: number; y: number }> {
  await page.goto(`/?stats&page=${String(id)}`);
  await expect(page.getByText(/^An empty/)).toBeVisible();
  await page.waitForLoadState('networkidle');
  const frame = await boardFrame(page);
  return { x: frame.x + 200, y: frame.y + 200 };
}

const overlap = (rows: Row[]): boolean =>
  rows.some((a, at) =>
    rows
      .slice(at + 1)
      .some(
        (b) =>
          a.x < b.x + b.width &&
          b.x < a.x + a.width &&
          a.y < b.y + b.height &&
          b.y < a.y + a.height,
      ),
  );

test('a project put down in at most five clicks', async ({ page }) => {
  const system = await newPage('The system', 'whiteboard');
  const data = await newPage('The data', 'database');
  const before = await lastBrick();
  const [arrowsBefore] = await query<{ count: number }>('SELECT count(*) AS count FROM arrow', []);
  const at = await openPage(page, system.id);
  let clicks = 0;
  const click = async (x: number, y: number): Promise<void> => {
    clicks += 1;
    await page.mouse.click(x, y);
  };

  await click(at.x, at.y);
  await expect(line(page)).toBeFocused();

  for (const text of ['Shop', 'Orders', 'Payments', 'Stock']) {
    await page.keyboard.type(text);
    await page.keyboard.press('Tab');
  }

  await page.keyboard.type('Delivery');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Who pays the refunds?');
  await page.keyboard.press('Enter');
  await page.keyboard.type('VAT = 20 %');
  await page.keyboard.press('Escape');
  await expect(line(page)).toBeHidden();
  await savedChanges(page);

  const made = await bricksAfter(before);
  expect(made).toHaveLength(7);
  expect(made.map(({ text }) => text).slice(0, 6)).toEqual([
    'Shop',
    'Orders',
    'Payments',
    'Stock',
    'Delivery',
    'Who pays the refunds?',
  ]);
  expect(made[5]?.shape).not.toBe(made[4]?.shape);
  expect(made[6]?.text).toContain('VAT');
  expect(overlap(made)).toBe(false);
  const [arrows] = await query<{ count: number }>('SELECT count(*) AS count FROM arrow', []);
  expect((arrows?.count ?? 0) - (arrowsBefore?.count ?? 0)).toBeGreaterThanOrEqual(4);

  clicks += 1;
  await tree(page).getByText('The data', { exact: true }).click();
  await expect(page.getByText(/^An empty database/)).toBeVisible();
  await click(at.x, at.y);
  await expect(line(page)).toBeFocused();

  for (const text of ['customers', 'id', 'email']) {
    await page.keyboard.type(text);
    await page.keyboard.press('Enter');
  }

  await page.keyboard.press('Tab');

  for (const text of ['orders', 'id', 'customer_id']) {
    await page.keyboard.type(text);
    await page.keyboard.press('Enter');
  }

  await page.keyboard.press('Escape');

  const stored = async (): Promise<{ names: string[]; relations: number }> => {
    const response = await fetch(`${E2E.apiUrl}/v1/pages/${String(data.id)}/database`);
    const { tables, relations } = (await response.json()) as {
      tables: { definition: string }[];
      relations: unknown[];
    };
    return {
      names: tables.map(({ definition }) => {
        const def = JSON.parse(definition) as { name: string; columns: { name: string }[] };
        return `${def.name}: ${def.columns.map(({ name }) => name).join(', ')}`;
      }),
      relations: relations.length,
    };
  };
  await expect
    .poll(stored)
    .toEqual({ names: ['customers: id, email', 'orders: id, customer_id'], relations: 1 });
  expect(clicks).toBeLessThanOrEqual(5);
});

test('a line is opened, left, and kept as one expects', async ({ page }) => {
  const system = await newPage('The system', 'whiteboard');
  const before = await lastBrick();
  const at = await openPage(page, system.id);

  // Left empty: nothing, and nothing to undo
  await page.mouse.click(at.x, at.y);
  await expect(line(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(line(page)).toBeHidden();
  await expect(page.getByText(/^An empty whiteboard/)).toBeVisible();

  // The letters of the tools are letters there; a click elsewhere keeps them and opens a line there
  await page.mouse.click(at.x, at.y);
  await page.keyboard.type('rot');
  await page.mouse.click(at.x + 300, at.y + 200);
  await expect(line(page)).toBeFocused();
  await expect(line(page)).toHaveValue('');
  await page.keyboard.press('Escape');
  await savedChanges(page);
  expect((await bricksAfter(before)).map(({ text }) => text)).toEqual(['rot']);

  // Something chosen: a click beside it only unchooses
  await page.mouse.click(at.x, at.y);
  await expect(line(page)).toBeHidden();
  await page.mouse.click(at.x + 300, at.y + 200);
  await expect(line(page)).toBeHidden();

  // Tab on a box chosen: the next one, linked
  await page.mouse.click(at.x, at.y);
  await page.keyboard.press('Tab');
  await expect(line(page)).toBeFocused();
  await page.keyboard.type('next');
  await page.keyboard.press('Escape');
  await savedChanges(page);
  const made = await bricksAfter(before);
  expect(made.map(({ text }) => text)).toEqual(['rot', 'next']);
  expect(overlap(made)).toBe(false);
});

test('ten lines pasted are ten boxes, taken away at once', async ({ page }) => {
  const system = await newPage('The system', 'whiteboard');
  const before = await lastBrick();
  await openPage(page, system.id);
  await page.locator('canvas').focus();
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData(
      'text/plain',
      Array.from({ length: 10 }, (_, i) => `- Part ${String(i)}`).join('\n'),
    );
    document.activeElement?.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  });
  await savedChanges(page);
  const made = await bricksAfter(before);
  expect(made.map(({ text }) => text)).toEqual(
    Array.from({ length: 10 }, (_, i) => `Part ${String(i)}`),
  );
  expect(overlap(made)).toBe(false);

  // Copied, then pasted in a line just opened: the boxes, not their text. Ctrl+A there is the board's too
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Escape');
  const frame = await boardFrame(page);
  const aside = { x: frame.x + 150, y: frame.y + 150 };
  await page.mouse.click(aside.x, aside.y);
  await expect(line(page)).toBeFocused();
  await page.keyboard.press('Control+v');
  await expect(line(page)).toBeHidden();
  await savedChanges(page);
  expect(await bricksAfter(before)).toHaveLength(20);
  await page.keyboard.press('Control+z');
  await page.mouse.click(aside.x, aside.y);
  await expect(line(page)).toBeFocused();
  await page.keyboard.press('Control+a');
  await expect(line(page)).toBeHidden();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { __selection?: { selected: Set<string> } }).__selection?.selected
            .size,
      ),
    )
    .toBe(10);

  await page.keyboard.press('Control+z');
  await expect(page.getByText(/^An empty whiteboard/)).toBeVisible();
  await savedChanges(page);
  expect(await bricksAfter(before)).toHaveLength(0);
});
