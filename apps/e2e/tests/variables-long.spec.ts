// A long variables page (docs/specs/variables-pages.md, "Long pages" and "Performance, to be
// measured"): 1 000 lines in four sections, made through the API. The page opened from the tree
// draws its first rows within 200 ms, from the press on its name to the first frame painted with
// them, the first time (its code loaded while the whiteboard was idle) and again. Only the rows in view are in the
// document, and the keyboard, a scroll to the end and the inspector still reach every line.
import { expect, test, type Page } from '../support/test.js';
import { E2E } from '../servers.js';

test.setTimeout(90_000);

const SECTIONS = 4;
const PER_SECTION = 250;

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

let made: number | undefined;

test.afterEach(async () => {
  if (made !== undefined) {
    await api('DELETE', `/v1/pages/${String(made)}`);
    made = undefined;
  }
});

// The page and its 1 000 lines: in each section a value, then formulas each reading the one
// before, a note now and then, and a test at the end
async function makeLongPage(title: string): Promise<number> {
  const { id } = await api<{ id: number }>('POST', '/v1/pages', {
    section: 1,
    title,
    kind: 'variables',
  });
  made = id;
  const { createdSections } = await api<{ createdSections: number[] }>('POST', '/v1/variables', {
    variables: [],
    sections: Array.from({ length: SECTIONS }, (_, at) => ({
      page: id,
      title: `Part ${String(at + 1)}`,
    })),
  });
  const lines = createdSections.flatMap((section, part) =>
    Array.from({ length: PER_SECTION }, (_, at) => {
      const name = `p${String(part)}_${String(at)}`;
      const text =
        at === 0
          ? `${name} = ${String(part + 1)} mm`
          : at === PER_SECTION - 1
            ? `p${String(part)}_${String(at - 1)} > 0 mm`
            : `${name} = p${String(part)}_${String(at - 1)} + 1 mm`;
      return { section, text, ...(at % 7 === 0 ? { note: `Note of line ${String(at)}` } : {}) };
    }),
  );
  await api('POST', '/v1/variables', { variables: lines });
  return id;
}

// The time from a press on the page's name in the tree to the first frame painted with its rows
async function timeOpening(page: Page, title: string): Promise<number> {
  await page.evaluate(() => {
    const times: { pressed?: number; drawn?: number } = {};
    (window as unknown as { opening: typeof times }).opening = times;
    document.addEventListener(
      'pointerdown',
      () => {
        times.pressed = performance.now();
      },
      { capture: true, once: true },
    );
    const observer = new MutationObserver(() => {
      if (times.pressed !== undefined && document.querySelector('tr[data-line]')) {
        observer.disconnect();
        // The frame that paints them, then the moment after its paint
        requestAnimationFrame(() => {
          const channel = new MessageChannel();
          channel.port1.onmessage = () => {
            times.drawn = performance.now();
          };
          channel.port2.postMessage(undefined);
        });
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
  await page.locator('.page-tree-name', { hasText: title }).click();
  await page.waitForFunction(
    () => (window as unknown as { opening: { drawn?: number } }).opening.drawn !== undefined,
  );
  return page.evaluate(() => {
    const times = (window as unknown as { opening: { pressed: number; drawn: number } }).opening;
    return times.drawn - times.pressed;
  });
}

test('a page of 1 000 lines opens within 200 ms, with only the rows in view', async ({
  page,
}, info) => {
  const title = 'Long page of 1000';
  const id = await makeLongPage(title);

  // From a whiteboard, the page opened by its name, once the whiteboard is idle (the page's code
  // loaded meanwhile, as a project with a variables page does)
  await page.goto('/');
  await expect(page.getByTestId('board-host')).toBeVisible();
  await page.waitForFunction(() =>
    performance
      .getEntriesByType('resource')
      .some((entry) => entry.name.includes('variables-page') && entry.name.endsWith('.js')),
  );
  await expect(page.locator('.page-tree-name', { hasText: title })).toBeVisible();
  const first = await timeOpening(page, title);
  await expect(page.getByTestId('variables-page')).toBeVisible();

  // Then again, from the whiteboard
  await page.goBack();
  await expect(page.getByTestId('variables-page')).toBeHidden();
  const again = await timeOpening(page, title);
  info.annotations.push({
    type: 'timing',
    description: `1 000 lines opened in ${first.toFixed(0)} ms the first time, ${again.toFixed(0)} ms again`,
  });
  // eslint-disable-next-line no-console -- the figure the spec asks for, read in the run's output
  console.log(`1 000 lines: ${first.toFixed(1)} ms the first time, ${again.toFixed(1)} ms again`);
  expect(first).toBeLessThan(200);
  expect(again).toBeLessThan(200);

  // The four sections are there, but only some rows
  await expect(page.getByRole('region', { name: /^Part \d$/ })).toHaveCount(SECTIONS);
  const drawn = await page.locator('tr[data-line]').count();
  expect(drawn).toBeGreaterThan(5);
  expect(drawn).toBeLessThan(120);
  await expect(page.locator('tr[data-line="p0_1"] [data-part="result"]')).toHaveText('2 mm');

  // The keyboard goes down past the rows first drawn, the cursor's row in view
  await page.locator('tr[data-line="p0_0"] [data-column="name"]').click();
  for (let at = 0; at < 60; at += 1) {
    await page.keyboard.press('ArrowDown');
  }

  const sixty = page.locator('tr[data-line="p0_60"]');
  await expect(sixty).toBeInViewport();
  await expect(sixty).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.vp-inspector')).toContainText('p0_60');
  await expect(sixty.locator('[data-part="result"]')).toHaveText('61 mm');

  // Scrolled to the end, the last section's last lines are drawn, the first ones are not
  await page.getByRole('grid').evaluate((grid) => {
    grid.scrollTop = grid.scrollHeight;
  });
  await expect(
    page.getByRole('region', { name: 'Part 4' }).locator('tr[data-line]').last(),
  ).toBeInViewport();
  await expect(page.locator('tr[data-line="p3_247"]')).toBeVisible();
  await expect(page.locator('tr[data-line="p0_2"]')).toHaveCount(0);
  expect(await page.locator('tr[data-line]').count()).toBeLessThan(120);

  // A value changed far down is kept, and what reads it follows
  await page.locator('tr[data-line="p3_247"] [data-column="value"]').click();
  await page.keyboard.press('Enter');
  const field = page.locator('tr[data-line="p3_247"] [data-column="value"]').getByRole('combobox');
  await field.fill('= p3_246 + 1000 mm');
  await field.press('Enter');
  // Answered: kept, or refused with its reason (said in the notice, which stays in sight)
  const result = page.locator('tr[data-line="p3_247"] [data-part="result"]');
  await expect(page.getByRole('alert').or(result.filter({ hasText: /1[.,\s]?25/ }))).toBeVisible({
    timeout: 15_000,
  });
  expect(await page.getByRole('alert').allTextContents()).toEqual([]);
  await expect(result).toHaveText(/1[.,\s]?25/);

  await page.goto(`/?page=${String(id)}`);
  await expect(page.getByTestId('variables-page')).toBeVisible();
  expect(await page.locator('tr[data-line]').count()).toBeLessThan(120);
});

test('the poll of a page nothing changes is answered 304, and a change is sent by what differs', async ({
  page,
}) => {
  const id = await makeLongPage('Lines kept');
  await page.goto(`/?page=${String(id)}`);
  await expect(page.locator('tr[data-id]').first()).toBeVisible();
  const polled = (): Promise<number> =>
    page.waitForResponse('**/v1/board').then((response) => response.status());

  // The thumbnails and the bakes of the pages made may still change the description at first, and one may
  // come after a poll that found nothing: settled after three in a row
  await expect
    .poll(async () => [await polled(), await polled(), await polled()], { timeout: 30_000 })
    .toEqual([304, 304, 304]);

  // Changed by another page: the two lines' worth of text, not the thousand
  const { variables } = await api<{ variables: { id: number; line: string }[] }>(
    'GET',
    '/v1/variables',
  );
  const end = variables.find(({ line }) => line === 'p0_248')?.id;
  const changed = page.waitForResponse(
    (response) => response.url().endsWith('/v1/board') && response.status() === 200,
  );
  await api('POST', '/v1/variables', { variables: [{ id: end, input: '2 mm' }] });
  const body = (await (await changed).json()) as {
    variables?: unknown;
    variablesChanged: { id: number }[];
  };
  expect(body.variables).toBeUndefined();
  expect(body.variablesChanged.map((line) => line.id)).toContain(end);
  expect(body.variablesChanged.length).toBeLessThan(5);
});
