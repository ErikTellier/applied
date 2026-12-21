// A variables page's inspector as a person uses it (docs/specs/variables-pages.md, items 8, 9 and
// 11, and the design page's "Check this page"), with the real mouse, on pages of the test's own:
// - Used by: a line followed by objects of two whiteboards lists both; a press on one opens that
//   page with its objects selected there;
// - Try a range on a value given: what follows it shown as the value goes through its range, a test
//   that follows it as a grid of its cases, a cross where it is false; on a test, the same grid
//   against one of its values;
// - Check this page: every test of the page run, the failing ones listed and each a way to its
//   line.
// Each test deletes the pages it made, their bricks and lines with them.
import { insideOrigin } from '@applied/contracts/brick';
import { expect, test, type Locator, type Page } from '../support/test.js';
import { E2E } from '../servers.js';
import type { Hooks } from '../support/test-bricks.js';

test.setTimeout(60_000);

// The API's answer to a request of the test's
async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${E2E.apiUrl}${path}`, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  expect(response.ok, `${method} ${path}: ${await response.clone().text()}`).toBe(true);
  return (await response.json()) as T;
}

const made: number[] = [];

// A page of the test's own: a whiteboard, or a variables page
async function own(title: string, kind?: 'variables'): Promise<{ id: number; region: number }> {
  const page = await api<{ id: number; region: number }>('POST', '/v1/pages', {
    section: 1,
    title,
    ...(kind ? { kind } : {}),
  });
  made.push(page.id);
  return page;
}

test.afterEach(async () => {
  for (const id of made.splice(0).reverse()) {
    await api('DELETE', `/v1/pages/${String(id)}`);
  }
});

interface Line {
  id: number;
  line?: string;
}

// Lines typed on a page through the API, as the field at the end of a section takes them
async function lines(home: number, texts: readonly string[]): Promise<Map<string, number>> {
  const answer = await api<{ variables: Line[] }>('POST', '/v1/variables', {
    variables: texts.map((text) => ({ home, text })),
  });
  return new Map(answer.variables.map((line) => [line.line ?? '', line.id]));
}

// Boxes side by side on a page: their ids
async function boxes(region: number, count: number): Promise<number[]> {
  const { version } = await api<{ version: number }>('GET', '/v1/board');
  const { x, y } = insideOrigin(region);
  const answer = await api<{ ids: Record<string, number> }>(
    'POST',
    `/v1/board/${String(version)}/changes`,
    {
      changes: Array.from({ length: count }, (_, at) => ({
        op: 'create',
        ref: `b${String(at)}`,
        brick: {
          x: x + 400 + at * 320,
          y: y + 400,
          width: 300,
          height: 200,
          fill: 1,
          border: 0,
          dashed: false,
          text: '',
          textSize: 1,
          shape: 0,
          handSized: false,
          color: 0,
          align: 0,
          points: '',
        },
      })),
    },
  );
  return Array.from({ length: count }, (_, at) => answer.ids[`b${String(at)}`] ?? 0);
}

async function open(page: Page, id: number): Promise<void> {
  // What is seldom used, left open by its line "More"
  await page.addInitScript(() => {
    localStorage.setItem('applied.formula-more', 'open');
  });
  // With the stats, for the page's hooks (the selection)
  await page.goto(`/?page=${String(id)}&stats`);
  // The page is loaded when one is first opened: the first time may take a while
  await expect(page.getByTestId('variables-page')).toBeVisible({ timeout: 20_000 });
}

// A line's row, its name cell pressed to select it
const row = (page: Page, name: string): Locator => page.locator(`tr[data-line="${name}"]`);
async function select(page: Page, name: string): Promise<void> {
  await row(page, name).locator('[data-column="name"]').click();
  await expect(inspector(page).getByRole('heading', { level: 2 })).toHaveText(name);
}
const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Line' });
const tryRange = (page: Page): Locator =>
  inspector(page).getByRole('region', { name: 'Try a range' });

const selected = (page: Page): Promise<string[]> =>
  page.evaluate(() => [...((window as unknown as Hooks).__selection?.selected ?? [])].sort());

test('Used by lists the objects of every page, and a press opens one with them selected', async ({
  page,
}) => {
  const sizes = await own('Sizes', 'variables');
  const { gap } = Object.fromEntries(await lines(sizes.id, ['gap = 240 px']));
  const first = await own('Screens');
  const second = await own('Cards');
  const here = await boxes(first.region, 2);
  const there = await boxes(second.region, 3);
  await api('POST', '/v1/links', {
    set: [...here, ...there].map((brick) => ({ brick, field: 'width', variable: gap })),
  });

  await open(page, sizes.id);
  await select(page, 'gap');
  const usedBy = inspector(page).getByRole('region', { name: 'Used by' });
  await expect(usedBy.getByRole('listitem')).toHaveText([
    /Screens\s*2 objects/u,
    /Cards\s*3 objects/u,
  ]);

  // The second page's objects: their page opened, they selected there
  await usedBy.getByRole('button', { name: '3 objects' }).click();
  await expect(page.getByTestId('variables-page')).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`page=${String(second.id)}\\b`, 'u'));
  await expect.poll(() => selected(page)).toEqual(there.map((id) => `#${String(id)}`).sort());

  // Back, then the first page's
  await page.goBack();
  await expect(page.getByTestId('variables-page')).toBeVisible();
  await select(page, 'gap');
  await usedBy.getByRole('button', { name: '2 objects' }).click();
  await expect(page).toHaveURL(new RegExp(`page=${String(first.id)}\\b`, 'u'));
  await expect.poll(() => selected(page)).toEqual(here.map((id) => `#${String(id)}`).sort());
});

test('Try a range on a value given shows what follows it, and on a test its cases', async ({
  page,
}) => {
  const led = await own('LED range', 'variables');
  await lines(led.id, ['Vs = 5 V', 'Vf = 2 V', 'If = 20 mA', 'R = (Vs - Vf) / If', 'Vf < Vs']);
  await open(page, led.id);

  // Vs, a value given: R follows it, drawn as Vs goes through its range
  await select(page, 'Vs');
  await expect(
    tryRange(page).getByRole('img', { name: 'R as Vs goes from 0.5 V to 50 V' }),
  ).toBeVisible();
  const show = tryRange(page).getByRole('combobox');
  await expect(show.locator('option')).toHaveText(['R', 'Check']);

  // The test that follows it: false while Vs is under Vf's 2 V, a cross on each
  await show.selectOption({ label: 'Check' });
  await expect(
    tryRange(page).getByText('Check: 2 of 50 false, the first at Vs = 0.5 V'),
  ).toBeVisible();
  const squares = tryRange(page)
    .getByRole('group', { name: 'The cases of Vs' })
    .getByRole('button');
  await expect(squares).toHaveCount(50);
  await expect(squares.filter({ has: page.locator('svg') })).toHaveCount(2);
  await squares.first().click();
  await expect(tryRange(page).getByRole('status')).toHaveText('Vs = 0.5 V: false');

  // The slider still changes Vs for true
  await expect(tryRange(page).getByRole('slider')).toBeVisible();

  // On the test itself: the same grid, against the first value it reads
  await select(page, 'Check');
  await expect(tryRange(page).getByRole('group', { name: /^The cases of / })).toBeVisible();
  await expect(tryRange(page).getByText(/^Check: \d+ of 50 false, the first at /u)).toBeVisible();
});

test('Check this page runs every test, lists the failing ones and goes to them', async ({
  page,
}) => {
  const led = await own('LED check', 'variables');
  await lines(led.id, [
    'Vs = 1.5 V',
    'Vf = 2 V',
    'If = 20 mA',
    'R = (Vs - Vf) / If',
    'Vf < Vs',
    'If < 30 mA',
    'R > 0 Ω',
  ]);
  await open(page, led.id);

  const check = page.getByRole('region', { name: 'Check this page' });
  await check.getByRole('button', { name: 'Check this page' }).click();
  await expect(check.getByText('2 of 3 tests fail:')).toBeVisible();
  const failing = check.getByRole('listitem');
  await expect(failing).toHaveCount(2);
  await expect(failing.first()).toContainText('False');

  // A failing one pressed: its line selected, its inspector shown
  const name = (await failing.nth(1).getByRole('button').textContent()) ?? '';
  await failing.nth(1).getByRole('button').click();
  await expect(inspector(page).getByRole('heading', { level: 2 })).toHaveText(name);
});
