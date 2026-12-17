// The remarks as a person and an agent meet them (docs/specs/variables-and-prefabs.md, step 7, use
// case 13), with the real mouse and keyboard and an MCP client played by the test through /mcp:
// - a remark left on a box by Ctrl+Alt+M shows a mark on it, of one size, which opens its card;
// - ten remarks on a screen are read by an agent with the objects they are on, each answered and
//   marked done: their marks go within the poll;
// - after a reload, the page's inspector lists them under Done, a press flies to one and opens its
//   card with the agent's answer; Shift+M hides and shows the marks;
// - Play shows no remark and its keys do nothing to them there; closed, the marks, the card open and
//   the text being written are back as they were (items 34, 35 and 44).
// Works left of the board, where it is empty, and deletes what it made.
import { SHAPE_FRAME } from '@applied/contracts/brick';
import { expect, test, type Page } from '@playwright/test';
import { E2E } from '../servers.js';
import { query, savedChanges, viewAt } from '../support/board-view.js';
import { inspector } from '../support/inspector.js';
import { brick, create, emptyCorner, onScreen, remove } from '../support/test-bricks.js';

test.setTimeout(90_000);

interface Called {
  error: boolean;
  value: Record<string, unknown>;
}

interface ReadRemark {
  id: number;
  on: { brick?: number };
  text: string;
  by: string;
  done: boolean;
}

async function authorization(): Promise<string> {
  const state = (await (await fetch(`${E2E.apiUrl}/v1/agents`)).json()) as {
    setup: { config: string };
  };
  const server = (
    JSON.parse(state.setup.config) as {
      mcpServers: { applied: { headers: { Authorization: string } } };
    }
  ).mcpServers.applied;

  return server.headers.Authorization;
}

async function call(name: string, args: Record<string, unknown>): Promise<Called> {
  const response = await fetch(`${E2E.apiUrl}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: await authorization() },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  const body = (await response.json()) as {
    result: { isError?: boolean; content: { text: string }[] };
  };
  const text = body.result.content[0]?.text ?? '';
  const error = body.result.isError === true;

  return {
    error,
    value: error ? { message: text } : (JSON.parse(text) as Record<string, unknown>),
  };
}

async function agents(mode: 'off' | 'write'): Promise<void> {
  await fetch(`${E2E.apiUrl}/v1/agents`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode }),
  });
}

// A remark written by the person, through the page's own route
async function remark(on: number, text: string): Promise<void> {
  const response = await fetch(`${E2E.apiUrl}/v1/pages/1/remarks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ brick: on, text }),
  });
  expect(response.ok).toBe(true);
}

// The remarks of the first page deleted, with their answers
async function clearRemarks(): Promise<void> {
  const rows = await query<{ id: number }>('SELECT id FROM remark WHERE answers IS NULL', []);

  for (const row of rows) {
    await fetch(`${E2E.apiUrl}/v1/remarks/${String(row.id)}`, { method: 'DELETE' });
  }
}

const marks = (page: Page) => page.locator('.remark-mark');

test.beforeEach(clearRemarks);
test.afterEach(async () => {
  await agents('off');
  await clearRemarks();
});

test('ten remarks on a screen are read, answered and done by an agent, after a reload too', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const ids = await create(page, [
    brick(corner.x, corner.y, 160, 60, 'Book'),
    brick(corner.x, corner.y + 120, 160, 60, 'Total'),
    brick(corner.x, corner.y + 240, 160, 60, 'Back'),
  ]);
  const book = ids.get('Book') ?? 0;
  const total = ids.get('Total') ?? 0;
  const back = ids.get('Back') ?? 0;

  try {
    const screen = await viewAt(page, corner.x + 200, corner.y + 150);
    await page.addStyleTag({ content: '.stats { pointer-events: none; opacity: 0; }' });

    // Book selected, Ctrl+Alt+M: the remark written in its card, its mark on the box's corner
    const onBook = onScreen(screen, corner.x + 80, corner.y + 30);
    await page.mouse.click(onBook.x, onBook.y);
    await page.keyboard.press('Control+Alt+M');
    const draft = page.getByRole('dialog', { name: 'New remark' });
    await expect(draft).toBeVisible();
    await draft
      .getByRole('textbox', { name: 'Remark' })
      .fill('Opens the dates, disabled when empty');
    await draft.getByRole('textbox', { name: 'Remark' }).press('Enter');
    await expect(page.getByRole('dialog', { name: 'Remark' })).toContainText(
      'Opens the dates, disabled when empty',
    );
    await expect(page.getByRole('dialog', { name: 'Remark' })).toContainText('You');
    await page
      .getByRole('dialog', { name: 'Remark' })
      .getByRole('button', { name: 'Close' })
      .click();
    await expect(marks(page)).toHaveCount(1);
    const corner1 = onScreen(screen, corner.x + 160, corner.y);
    const box = await marks(page).first().boundingBox();
    expect(box).not.toBeNull();
    expect(Math.abs((box?.x ?? 0) - corner1.x)).toBeLessThan(4);
    expect(Math.abs((box?.y ?? 0) + (box?.height ?? 0) - corner1.y)).toBeLessThan(4);
    expect(box?.width).toBe(22);

    // Nine more, on the three boxes
    for (const [i, on] of [book, total, total, total, back, back, back, book, total].entries()) {
      await remark(on, `Remark ${String(i + 2)}`);
    }

    await expect(marks(page)).toHaveCount(10, { timeout: 5_000 });

    // The agent reads them with the objects they are on, answers each and marks it done
    await agents('write');
    const read = await call('read_whiteboard', {
      page: 1,
      x: corner.x - 10,
      y: corner.y - 10,
      width: 200,
      height: 320,
    });
    expect(read.error).toBe(false);
    const listed = read.value['remarks'] as ReadRemark[];
    expect(listed).toHaveLength(10);
    expect(listed.filter((one) => one.on.brick === total)).toHaveLength(4);
    expect(listed.every((one) => one.by === 'person' && !one.done)).toBe(true);

    for (const one of listed) {
      const answered = await call('answer_remark', {
        remark: one.id,
        text: `Done: ${one.text}`,
        author: 'Claude',
      });
      expect(answered.error).toBe(false);
      expect((await call('finish_remark', { remark: one.id })).error).toBe(false);
    }

    // Their marks go within the poll
    await expect(marks(page)).toHaveCount(0, { timeout: 5_000 });

    // Read again after a reload: the page's list says them done, a press opens the answer
    await page.reload();
    await expect(inspector(page)).toBeVisible();
    const list = inspector(page).getByRole('region', { name: 'Remarks' });
    const done = list.getByRole('button', { name: /Done \(10\)/u });
    await expect(done).toBeVisible({ timeout: 10_000 });
    await expect(marks(page)).toHaveCount(0);
    await done.click();
    await list.getByRole('button', { name: /Opens the dates/u }).click();
    const card = page.getByRole('dialog', { name: 'Remark' });
    await expect(card).toContainText('Done: Opens the dates, disabled when empty');
    await expect(card).toContainText('Claude');
    await card.getByRole('button', { name: 'Open again' }).click();
    await expect(marks(page)).toHaveCount(1);

    // Shift+M hides every mark and shows them again
    await page.locator('canvas').focus();
    await page.keyboard.press('Shift+M');
    await expect(marks(page)).toHaveCount(0);
    await page.keyboard.press('Shift+M');
    await expect(marks(page)).toHaveCount(1);
  } finally {
    await remove(page, [book, total, back]);
    await savedChanges(page);
  }
});

test('a remark goes with its box when deleted, comes back with Ctrl+Z, and is copied with it', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const ids = await create(page, [brick(corner.x, corner.y, 160, 60, 'Card')]);
  const card = ids.get('Card') ?? 0;

  try {
    await remark(card, 'Corners of 12');
    const screen = await viewAt(page, corner.x + 200, corner.y + 150);
    await page.addStyleTag({ content: '.stats { pointer-events: none; opacity: 0; }' });
    await expect(marks(page)).toHaveCount(1);

    // Deleted: its mark goes; undone: it comes back on the box re-created
    const onCard = onScreen(screen, corner.x + 80, corner.y + 30);
    await page.mouse.click(onCard.x, onCard.y);
    await page.keyboard.press('Delete');
    await expect(marks(page)).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await savedChanges(page);
    await expect(marks(page)).toHaveCount(1, { timeout: 5_000 });

    // Duplicated: the copy has its own
    await page.mouse.click(onCard.x, onCard.y);
    await page.keyboard.press('Control+d');
    await savedChanges(page);
    await expect(marks(page)).toHaveCount(2, { timeout: 5_000 });
    const rows = await query<{ n: number }>(
      "SELECT count(*) AS n FROM remark WHERE text = 'Corners of 12' AND gone = 0",
      [],
    );
    expect(rows[0]?.n).toBe(2);
  } finally {
    const made = await query<{ id: number }>("SELECT id FROM brick WHERE text = 'Card'", []);
    await remove(
      page,
      made.map((row) => row.id),
    );
  }
});

test('Play shows no remark, its keys leave them alone, and they come back as they were', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const phone = { ...brick(corner.x, corner.y, 300, 400, 'Remark phone', SHAPE_FRAME), fill: 0 };
  const ids = await create(page, [phone]);
  const id = ids.get('Remark phone') ?? 0;
  const layer = page.locator('canvas.play-layer');
  const drafts = page.getByRole('dialog', { name: 'New remark' });
  const cards = page.getByRole('dialog', { name: 'Remark', exact: true });
  // Play started by its button, the remarks' keys pressed on its layer, then on the board under
  // it, which has the keyboard once a link led to another page
  const played = async (): Promise<void> => {
    await page.getByRole('button', { name: /^Play/u }).click();
    await expect(layer).toBeVisible();

    for (const under of [false, true]) {
      if (under) {
        await page.locator('canvas:not(.play-layer)').first().focus();
      }

      await page.keyboard.press('Shift+M');
      await page.keyboard.press('Control+Alt+M');
      await expect(marks(page)).toHaveCount(0);
      await expect(drafts).toBeHidden();
      await expect(cards).toBeHidden();
    }

    // The interface shown again from under Play's layer brings no remark back on it
    await page.keyboard.press('Control+Backslash');
    await expect(page.getByRole('button', { name: /^Play/u })).toBeVisible();
    await expect(marks(page)).toHaveCount(0);
    await layer.focus();
    await page.keyboard.press('Escape');
    await expect(layer).toHaveCount(0);
  };

  try {
    await remark(id, 'Scrolls');
    await viewAt(page, corner.x + 150, corner.y + 200);
    await page.addStyleTag({ content: '.stats { pointer-events: none; opacity: 0; }' });
    await expect(marks(page)).toHaveCount(1);

    // Shown before: shown after, no remark started
    await played();
    await expect(marks(page)).toHaveCount(1);
    await expect(drafts).toBeHidden();

    // Hidden before: hidden after
    await page.keyboard.press('Shift+M');
    await expect(marks(page)).toHaveCount(0);
    await played();
    await expect(drafts).toBeHidden();
    await expect(marks(page)).toHaveCount(0);
    await page.keyboard.press('Shift+M');
    await expect(marks(page)).toHaveCount(1);

    // A card open before: open after
    await marks(page).first().click();
    await expect(cards).toBeVisible();
    await played();
    await expect(cards).toBeVisible();
    await cards.getByRole('button', { name: 'Close' }).click();

    // A remark half written before: its text kept
    await page.keyboard.press('Control+Alt+M');
    await drafts.getByRole('textbox', { name: 'Remark' }).fill('Half wri');
    await played();
    await expect(drafts.getByRole('textbox', { name: 'Remark' })).toHaveValue('Half wri');
    await drafts.getByRole('button', { name: 'Cancel' }).click();
  } finally {
    await remove(page, [id]);
  }
});
