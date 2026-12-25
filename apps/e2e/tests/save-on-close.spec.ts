// What is made just before the page goes is there on return (docs/specs/live-layer.md, "The page goes"): reloaded,
// closed or left while a change is on its way to the server and others wait behind it.
// The server is slowed for real, as a busy disk slows it: the test holds the file's write lock from a connection of
// its own, so the change in flight waits in SQLite, and is written once the lock is let go. A request held by
// Playwright instead would never reach the server, which is not what happens to a person.
import { DatabaseSync } from 'node:sqlite';
import { SHAPE_GRID } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { GRID_MARK } from '@applied/contracts/grid';
import { query, savedChanges, viewAt } from '../support/board-view.js';
import { brick, create, emptyCorner, fieldsOn, onScreen, remove } from '../support/test-bricks.js';
import { expect, test, type Page } from '../support/test.js';
import { E2E } from '../servers.js';

interface Editor {
  apply(changes: unknown[]): void;
  pending: number;
  sending: number;
}

// The file's write lock, taken now: every write of the server waits until the function returned is called
function holdWrites(): () => void {
  const holder = new DatabaseSync(E2E.database, { timeout: 5_000 });
  holder.exec('BEGIN IMMEDIATE');

  return () => {
    holder.exec('ROLLBACK');
    holder.close();
  };
}

const rowsOf = (text: string) =>
  query<{ id: number; text: string; x: number }>(
    'SELECT id, text, x FROM brick WHERE text LIKE ? ORDER BY text, id',
    [`${text}%`],
  );

// One brick made, its request in flight and held; then it is moved, and the others are made behind it
async function workBehindASave(page: Page, name: string, made: BrickFields[]): Promise<void> {
  const [first, ...others] = made;
  await page.evaluate((fields) => {
    const editor = (window as unknown as { __board: Editor }).__board;
    editor.apply([{ op: 'create', ref: 'first', brick: fields }]);
  }, first);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __board: Editor }).__board.sending))
    .toBe(1);
  await page.evaluate(
    ({ x, waiting }) => {
      const editor = (window as unknown as { __board: Editor }).__board;
      editor.apply([{ op: 'update', id: 'first', fields: { x } }]);
      editor.apply(
        waiting.map((fields, i) => ({ op: 'create', ref: `behind-${String(i)}`, brick: fields })),
      );
    },
    { x: (first?.x ?? 0) + 40, waiting: others },
  );
  expect(await rowsOf(name), 'nothing is written yet').toEqual([]);
}

const GOING: Record<string, (page: Page) => Promise<Page>> = {
  reloaded: async (page) => {
    await page.reload();
    return page;
  },
  closed: async (page) => {
    const context = page.context();
    // As a person closes a tab: the page is told it goes, which Playwright's plain close() skips
    const closed = page.waitForEvent('close');
    await page.close({ runBeforeUnload: true });
    await closed;
    return context.newPage();
  },
  // Another project opened in the app takes the window to another address: the page goes the same way
  left: async (page) => {
    await page.goto('about:blank');
    return page;
  },
};

for (const [how, go] of Object.entries(GOING)) {
  test(`keeps what waits behind a slow save, the page ${how}`, async ({ page }) => {
    const name = `Kept ${how}`;
    const corner = await emptyCorner();
    const made = [0, 1, 2].map((i) =>
      brick(corner.x + i * 200, corner.y, 140, 60, `${name} ${String(i + 1)}`),
    );
    await page.goto('/?stats');
    await page.waitForFunction(() => '__board' in window);
    // Pressed once, as any page a person works in: the browser would ask before leaving from then on
    await page.mouse.click(700, 500);
    const asked: string[] = [];
    page.on('dialog', (dialog) => {
      asked.push(dialog.type());
      void dialog.accept();
    });
    const release = holdWrites();
    let back = page;

    try {
      try {
        await workBehindASave(page, name, made);
        back = await go(page);
      } finally {
        release();
      }

      expect(asked, 'nothing is asked: all of it is sent').toEqual([]);
      // Each once, the first where it was moved to
      await expect
        .poll(async () => (await rowsOf(name)).map(({ text, x }) => ({ text, x })))
        .toEqual(made.map(({ text, x }, i) => ({ text, x: i === 0 ? x + 40 : x })));
      await back.goto('/?stats');
      await back.waitForFunction(() => '__board' in window);
      await savedChanges(back);
      expect(await rowsOf(name)).toHaveLength(3);
    } finally {
      await remove(
        back,
        (await rowsOf(name)).map(({ id }) => id),
      );
    }
  });
}

test('keeps a change made just before the page is closed', async ({ page }) => {
  const name = 'Kept at once';
  const corner = await emptyCorner();
  await page.goto('/?stats');
  await page.waitForFunction(() => '__board' in window);
  const made = brick(corner.x, corner.y, 140, 60, name);
  let back = page;

  try {
    // Changed and left in the same turn, sooner than the queue sends (SEND_EVERY_MS)
    await page.evaluate((fields) => {
      (window as unknown as { __board: Editor }).__board.apply([
        { op: 'create', ref: 'once', brick: fields },
      ]);
      window.location.assign('about:blank');
    }, made);
    await expect.poll(async () => (await rowsOf(name)).length).toBe(1);
    back = await page.context().newPage();
  } finally {
    await remove(
      back,
      (await rowsOf(name)).map(({ id }) => id),
    );
  }
});

test('asks before the page goes when what waits is too large for its last request', async ({
  page,
}) => {
  const name = 'Large';
  const corner = await emptyCorner();
  await page.goto('/?stats');
  await page.waitForFunction(() => '__board' in window);
  await page.mouse.click(700, 500);
  const made = Array.from({ length: 100 }, (_, i) =>
    brick(corner.x + i * 20, corner.y, 140, 60, `${name} ${String(i)} ${'word '.repeat(60)}`),
  );
  const release = holdWrites();

  try {
    try {
      await workBehindASave(page, name, made);
      const asked = page.waitForEvent('dialog');
      await page.close({ runBeforeUnload: true });
      const dialog = await asked;
      expect(dialog.type()).toBe('beforeunload');
      await dialog.dismiss();
    } finally {
      release();
    }

    // The person stays: it is saved as ever, and nothing is asked any more
    await savedChanges(page);
    expect(await rowsOf(name)).toHaveLength(made.length);
    const closed = page.waitForEvent('close');
    await page.close({ runBeforeUnload: true });
    await closed;
  } finally {
    await remove(
      page.isClosed() ? await page.context().newPage() : page,
      (await rowsOf(name)).map(({ id }) => id),
    );
  }
});

for (const [how, go] of Object.entries(GOING)) {
  test(`keeps the cell of a small table being written, the page ${how}`, async ({ page }) => {
    const corner = await emptyCorner();
    const text = (cell: string): string => `${GRID_MARK}100 100\nPart\t${cell}\nCamera\t`;
    const ids = await create(page, [brick(corner.x, corner.y, 200, 70, text(''), SHAPE_GRID)]);
    let back = page;

    try {
      const screen = await viewAt(page, corner.x + 100, corner.y + 35);
      const at = onScreen(screen, corner.x + 150, corner.y + 17);
      page.on('dialog', (dialog) => void dialog.accept());
      await page.mouse.dblclick(at.x, at.y);
      await expect(page.locator('.grid-field')).toBeFocused();
      await page.keyboard.type('410 euros');
      back = await go(page);
      const id = [...ids.values()][0];
      await expect
        .poll(() => query('SELECT text FROM brick WHERE id = ?', [id]))
        .toEqual([{ text: text('410 euros') }]);
    } finally {
      await remove(back, [...ids.values()]);
    }
  });
}

test("keeps a box's text still being typed when the page is closed", async ({ page }) => {
  const corner = await emptyCorner();
  await page.goto('/?stats');
  await page.waitForFunction(() => '__board' in window);
  await page.evaluate(
    (fields) => {
      (window as unknown as { __board: Editor }).__board.apply([
        { op: 'create', ref: 'typed', brick: fields },
      ]);
    },
    brick(corner.x, corner.y, 200, 60, 'Typed'),
  );
  await savedChanges(page);
  const [made] = await rowsOf('Typed');
  let release: (() => void) | undefined;

  try {
    const screen = await viewAt(page, corner.x + 100, corner.y + 30);
    const middle = onScreen(screen, corner.x + 100, corner.y + 30);
    await page.mouse.dblclick(middle.x, middle.y);
    await expect(page.locator('.brick-text-field')).toBeFocused();
    await page.keyboard.press('End');
    // The first words on their way and held, the others behind, the field still open
    release = holdWrites();
    await page.keyboard.type(' and');
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __board: Editor }).__board.sending))
      .toBe(1);
    await page.keyboard.type(' still typed');
    const closed = page.waitForEvent('close');
    await page.close({ runBeforeUnload: true });
    await closed;
    release();
    release = undefined;
    await expect
      .poll(async () => (await rowsOf('Typed')).map(({ text }) => text))
      .toEqual(['Typed and still typed']);
  } finally {
    release?.();
    await remove(await page.context().newPage(), made ? [made.id] : []);
  }
});

test('loses nothing of two windows on a project, one closed while the other writes', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const made = [0, 1, 2].map((i) =>
    brick(corner.x + i * 200, corner.y, 140, 60, `Closing ${String(i + 1)}`),
  );
  const other = await page.context().newPage();

  for (const one of [page, other]) {
    await one.goto('/?stats');
    await one.waitForFunction(() => '__board' in window);
  }

  // A box both windows change: the last one to change it is the one that stays
  await page.evaluate(
    (fields) => {
      (window as unknown as { __board: Editor }).__board.apply([
        { op: 'create', ref: 'shared', brick: fields },
      ]);
    },
    brick(corner.x, corner.y + 200, 140, 60, 'Shared'),
  );
  await savedChanges(page);
  const [shared] = await rowsOf('Shared');
  const id = shared?.id ?? 0;
  await expect.poll(async () => (await fieldsOn(other, id))?.x).toBe(corner.x);
  const release = holdWrites();
  const written = 12;

  try {
    try {
      await workBehindASave(page, 'Closing', made);
      await page.evaluate(
        ({ of, x }) => {
          (window as unknown as { __board: Editor }).__board.apply([
            { op: 'update', id: of, fields: { x } },
          ]);
        },
        { of: id, x: corner.x + 11 },
      );
      // The other window writes on, a box every 60 ms, before, while and after the first one closes
      const writing = other.evaluate(
        async ({ box, count }) => {
          const editor = (window as unknown as { __board: Editor }).__board;

          for (let i = 0; i < count; i++) {
            editor.apply([
              {
                op: 'create',
                ref: `other-${String(i)}`,
                brick: { ...box, x: box.x + i * 20, text: `Other ${String(i)}` },
              },
            ]);
            await new Promise((resolve) => setTimeout(resolve, 60));
          }
        },
        { box: brick(corner.x, corner.y + 400, 100, 40, ''), count: written },
      );
      const closed = page.waitForEvent('close');
      await page.close({ runBeforeUnload: true });
      await closed;
      await writing;
    } finally {
      release();
    }

    await savedChanges(other);
    await expect
      .poll(async () => (await rowsOf('Closing')).map(({ x }) => x))
      .toEqual(made.map(({ x }, i) => (i === 0 ? x + 40 : x)));
    expect(await rowsOf('Other')).toHaveLength(written);
    expect((await rowsOf('Shared')).map(({ x }) => x)).toEqual([corner.x + 11]);

    // Changed since by the window that stays: nothing of the closed one comes back over it
    await other.evaluate(
      ({ of, x }) => {
        (window as unknown as { __board: Editor }).__board.apply([
          { op: 'update', id: of, fields: { x } },
        ]);
      },
      { of: id, x: corner.x + 22 },
    );
    await savedChanges(other);
    expect((await rowsOf('Shared')).map(({ x }) => x)).toEqual([corner.x + 22]);
  } finally {
    const rows = [
      ...(await rowsOf('Closing')),
      ...(await rowsOf('Other')),
      ...(await rowsOf('Shared')),
    ];
    await remove(
      other,
      rows.map((row) => row.id),
    );
  }
});

test('creates a brick once when the answer to its request is lost', async ({ page }) => {
  const corner = await emptyCorner();
  await page.goto('/?stats');
  await page.waitForFunction(() => '__board' in window);
  let lost = 0;
  await page.route('**/v1/board/*/changes', async (route) => {
    if (lost > 0) {
      await route.continue();
      return;
    }

    // Written by the server, then the connection cut
    lost += 1;
    await route.fetch();
    await route.abort('connectionreset');
  });

  try {
    await page.evaluate(
      (fields) => {
        (window as unknown as { __board: Editor }).__board.apply([
          { op: 'create', ref: 'lost', brick: fields },
        ]);
      },
      brick(corner.x, corner.y, 140, 60, 'Answer lost'),
    );
    await savedChanges(page);
    expect(lost).toBe(1);
    expect(await rowsOf('Answer lost')).toHaveLength(1);
  } finally {
    await remove(
      page,
      (await rowsOf('Answer lost')).map(({ id }) => id),
    );
  }
});
