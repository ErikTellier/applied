// A formula being written when the page goes is there on return (docs/specs/live-layer.md, "The page goes"): reloaded or
// closed, whatever the page still waited for: its box not sent yet, on its way, answered, or saved long ago.
// The server is slowed for real, as in save-on-close.spec.ts: the test holds the file's write lock.
import { DatabaseSync } from 'node:sqlite';
import { query, savedChanges } from '../support/board-view.js';
import { brick, emptyCorner, remove } from '../support/test-bricks.js';
import { expect, test, type Page } from '../support/test.js';
import { E2E } from '../servers.js';

test.setTimeout(60_000);

interface Line {
  name: string;
  line?: string;
  home?: number;
  input?: string;
  result?: { text?: string; unfinished?: boolean };
  blocks?: { brick: number }[];
}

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

const OTHER = 'Saved beside a formula';

async function newPage(title: string, lines: readonly string[], kind?: string): Promise<number> {
  const { id } = await api<{ id: number }>('POST', '/v1/pages', { section: 1, title, kind });
  made = id;

  if (lines.length > 0) {
    await api('POST', '/v1/variables', { variables: lines.map((text) => ({ home: id, text })) });
  }

  return id;
}

test.afterEach(async ({ context }) => {
  // The boxes drawn outside of that page
  const others = await query<{ id: number }>('SELECT id FROM brick WHERE text = ?', [OTHER]);

  if (others.length > 0) {
    await remove(
      await context.newPage(),
      others.map(({ id }) => id),
    );
  }

  if (made !== undefined) {
    await api('DELETE', `/v1/pages/${String(made)}`);
    made = undefined;
  }
});

const linesOf = async (id: number): Promise<Line[]> =>
  (await api<{ variables: Line[] }>('GET', '/v1/variables')).variables.filter(
    ({ home }) => home === id,
  );

// The formulas of a page, spaces aside, each with whether it is unfinished
const formulas = (id: number) => async (): Promise<string[]> =>
  (await linesOf(id)).map(
    ({ input = '', result }) =>
      `${input.replace(/\s+/gu, '')}${result?.unfinished === true ? ' unfinished' : ''}`,
  );

// The file's write lock, taken now: every write of the server waits until the function returned is called
function holdWrites(): () => void {
  const holder = new DatabaseSync(E2E.database, { timeout: 5_000 });
  holder.exec('BEGIN IMMEDIATE');

  return () => {
    holder.exec('ROLLBACK');
    holder.close();
  };
}

const field = (page: Page) => page.getByRole('combobox', { name: 'Value or formula' });
const sending = (page: Page) =>
  page.evaluate(() => (window as unknown as { __board: { sending: number } }).__board.sending);

async function openBoard(page: Page, id: number): Promise<void> {
  await page.goto(`/?page=${String(id)}&stats`);
  await page.waitForFunction(() => '__board' in window);
  await expect(page.getByRole('complementary', { name: 'Inspector' })).toBeVisible();
}

// A free text started there, its formula typed in it
async function write(page: Page, dy: number, formula: string): Promise<void> {
  const box = await page.locator('canvas').first().boundingBox();
  await page.keyboard.press('t');
  await page.mouse.click((box?.x ?? 0) + 400, (box?.y ?? 0) + dy);
  await expect(page.locator('textarea.brick-text-field')).toBeFocused();
  await page.keyboard.type('=');
  await expect(page.locator('.block-editor')).toBeVisible();
  await page.keyboard.type(formula);
  await expect(field(page)).toHaveValue(`=${formula}`);
}

const GOING: Record<string, (page: Page) => Promise<Page>> = {
  reloaded: async (page) => {
    await page.reload();
    return page;
  },
  closed: async (page) => {
    const context = page.context();
    const closed = page.waitForEvent('close');
    await page.close({ runBeforeUnload: true });
    await closed;
    return context.newPage();
  },
};

for (const [how, go] of Object.entries(GOING)) {
  test.describe(`the page ${how}`, () => {
    // The questions of the browser before leaving: none, as all of it is sent
    let asked = 0;

    test.afterEach(() => {
      expect(asked).toBe(0);
    });

    test.beforeEach(({ page }) => {
      asked = 0;
      page.on('dialog', (dialog) => {
        asked += 1;
        void dialog.accept();
      });
    });

    test('its box on its way to the server', async ({ page }) => {
      const id = await newPage(`Box in flight ${how}`, []);
      await openBoard(page, id);
      const release = holdWrites();

      try {
        await write(page, 200, '6*7+');
        await expect.poll(() => sending(page)).toBe(1);
        await go(page);
      } finally {
        release();
      }

      await expect.poll(formulas(id)).toEqual(['=6*7+ unfinished']);
      expect((await linesOf(id))[0]?.blocks).toHaveLength(1);
    });

    test('its box written by the server, the page not told yet', async ({ page }) => {
      const id = await newPage(`Box unseen ${how}`, []);
      await openBoard(page, id);
      let written = false;
      await page.route('**/v1/board/*/changes', async (route) => {
        if (written) {
          await route.continue();
          return;
        }

        // Its answer kept from the page
        await route.fetch();
        written = true;
      });
      await write(page, 200, '6*7+');
      await expect.poll(() => written).toBe(true);
      await go(page);
      await expect.poll(formulas(id)).toEqual(['=6*7+ unfinished']);
      expect((await linesOf(id))[0]?.blocks).toHaveLength(1);
    });

    test('its box not sent yet', async ({ page }) => {
      const id = await newPage(`Box unsent ${how}`, []);
      await openBoard(page, id);
      const release = holdWrites();
      const corner = await emptyCorner();

      try {
        // Another save on its way: the formula's box waits for it
        await page.evaluate(
          (fields) => {
            (window as unknown as { __board: { apply(changes: unknown[]): void } }).__board.apply([
              { op: 'create', ref: 'other', brick: fields },
            ]);
          },
          brick(corner.x, corner.y, 140, 60, OTHER),
        );
        await expect.poll(() => sending(page)).toBe(1);
        await write(page, 200, '6*7+');
        await go(page);
      } finally {
        release();
      }

      await expect.poll(formulas(id)).toEqual(['=6*7+ unfinished']);
      expect((await linesOf(id))[0]?.blocks).toHaveLength(1);
    });

    test('its box waiting behind another save', async ({ page }) => {
      const id = await newPage(`Box waiting ${how}`, []);
      await openBoard(page, id);
      const release = holdWrites();

      try {
        await write(page, 200, '6*7');
        await expect.poll(() => sending(page)).toBe(1);
        await page.keyboard.press('Enter');
        // The first formula waits for its box; the second's box waits for the first's
        await write(page, 400, '5*5');
        await go(page);
      } finally {
        release();
      }

      await expect.poll(formulas(id)).toEqual(['=6*7', '=5*5']);
    });

    test('its box saved', async ({ page }) => {
      const id = await newPage(`Box saved ${how}`, []);
      await openBoard(page, id);
      await write(page, 200, '6*7');
      await savedChanges(page);
      await go(page);
      await expect.poll(formulas(id)).toEqual(['=6*7']);
    });

    test('its block there already, another change on its way', async ({ page }) => {
      const id = await newPage(`Block there ${how}`, []);
      await openBoard(page, id);
      await write(page, 200, '6*7');
      await page.keyboard.press('Enter');
      await expect.poll(formulas(id)).toEqual(['=6*7']);
      await savedChanges(page);
      await page.keyboard.press('F2');
      await expect(field(page)).toBeFocused();
      const corner = await emptyCorner();
      const release = holdWrites();

      try {
        await page.evaluate(
          (fields) => {
            (window as unknown as { __board: { apply(changes: unknown[]): void } }).__board.apply([
              { op: 'create', ref: 'other', brick: fields },
            ]);
          },
          brick(corner.x, corner.y, 140, 60, OTHER),
        );
        await expect.poll(() => sending(page)).toBe(1);
        await page.keyboard.press('End');
        await page.keyboard.type('+1');
        await go(page);
      } finally {
        release();
      }

      await expect.poll(formulas(id)).toEqual(['=6*7+1']);
    });

    test('a cell of a variables page, another line on its way', async ({ page }) => {
      const id = await newPage(`Cells ${how}`, ['A = 1', 'B = 2'], 'variables');
      await page.goto(`/?page=${String(id)}&stats`);
      const cell = (line: string) => page.locator(`tr[data-line="${line}"] [data-column="value"]`);
      await cell('A').click();
      const release = holdWrites();

      try {
        await page.keyboard.type('= 3*3');
        await page.keyboard.press('Enter');
        await cell('B').click();
        await page.keyboard.type('= 4*4+');
        await expect(cell('B').getByRole('combobox')).toHaveValue('= 4*4+');
        await go(page);
      } finally {
        release();
      }

      await expect.poll(formulas(id)).toEqual(['=3*3', '=4*4+ unfinished']);
    });
  });
}

const RUN = 'S = 2 m^2';

// A box whose sentence holds a formula, its text still open with the caret after it. It starts with a word of this run:
// the bricks of a page deleted stay in the file
async function sentence(page: Page, first: string): Promise<void> {
  const box = await page.locator('canvas').first().boundingBox();
  const [x, y] = [(box?.x ?? 0) + 300, (box?.y ?? 0) + 200];
  await page.keyboard.press('r');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 300, y + 100, { steps: 4 });
  await page.mouse.up();
  await page.mouse.dblclick(x + 150, y + 50);
  await expect(page.locator('.brick-text-field')).toBeFocused();
  await page.keyboard.type(`${first} `);
  await page.keyboard.press('Alt+=');
  await expect(field(page)).toBeFocused();
  await page.keyboard.type(RUN);
  await page.keyboard.press('Enter');
  await expect(page.locator('.brick-text-field')).toBeFocused();
}

test('a formula among the words changed as the page goes is kept', async ({ page }) => {
  const id = await newPage('Among the words', []);
  await openBoard(page, id);
  const first = `With${String(Date.now())}`;
  await sentence(page, first);
  await expect.poll(async () => (await linesOf(id)).length).toBe(1);
  await savedChanges(page);
  await page.keyboard.press('Alt+=');
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('= S = 4 m^2 * 2');
  await page.reload();
  await expect.poll(formulas(id)).toEqual(['=4m²*2']);
  expect((await linesOf(id))[0]?.line).toBe('S');
  // And its sentence shows it
  await expect
    .poll(() => query('SELECT id FROM brick WHERE text LIKE ?', [`${first} %= 8 m²%`]))
    .toHaveLength(1);
});

test('a new formula among the words, not ended as the page goes, stays as words', async ({
  page,
}) => {
  const id = await newPage('Words', []);
  await openBoard(page, id);
  const first = `With${String(Date.now())}`;
  await sentence(page, first);
  await page.keyboard.type(' and ');
  await page.keyboard.press('Alt+=');
  await expect(field(page)).toBeFocused();
  await page.keyboard.type('Left typed');
  await page.reload();
  await expect
    .poll(() => query('SELECT id FROM brick WHERE text LIKE ?', [`${first} %and Left typed%`]))
    .toHaveLength(1);
});
