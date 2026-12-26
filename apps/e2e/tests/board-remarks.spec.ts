// The remarks (docs/specs/one-simple-app.md, items 27 to 29), with the real mouse and keyboard at zoom 100 %:
// - C and a press pin one on an object, whose thread is written, edited, settled and found again by the search; its pin
//   follows the object, is not on a copy, goes with it when it is deleted and comes back with an undo;
// - one on an empty place stays there;
// - an agent reads the open ones, answers one, which shows on the open board within 2 s, its thread open or not, its link
//   leading there; in read only it only lists; its answer is a step the person undoes;
// - on a screen it leaves the buttons of the bar above, and the bar of what is chosen leaves it; none in a Play; C is a
//   letter where something is written;
// - on a table of a database page as on any object.
// Each test works on bricks of its own, created left of the board, deleted at its end with their remarks.
import type { Locator } from '@playwright/test';
import { expect, test, type Page } from '../support/test.js';
import { SHAPE_FRAME } from '@applied/contracts/brick';
import { call, reset } from '../support/agents.js';
import { boardFrame, query, savedChanges, viewAt } from '../support/board-view.js';
import {
  brick,
  create,
  emptyCorner,
  onScreen,
  remove,
  type Place,
} from '../support/test-bricks.js';
import { E2E } from '../servers.js';

test.setTimeout(60_000);

type Box = Place & { width: number; height: number };

async function boxOf(of: Locator): Promise<Box> {
  const box = await of.boundingBox();

  if (!box) {
    throw new Error('It is not shown');
  }

  return box;
}

const pins = (page: Page) => page.getByRole('button', { name: /^Remark: / });
const thread = (page: Page) => page.getByRole('dialog', { name: 'Remark', exact: true });

// Where a pin is, from its corner on the board
async function placeOf(page: Page): Promise<Place> {
  const box = await pins(page).boundingBox();
  return { x: Math.round(box?.x ?? -1), y: Math.round(box?.y ?? -1) };
}

async function agents(mode: 'off' | 'read' | 'write'): Promise<void> {
  await fetch(`${E2E.apiUrl}/v1/agents`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode }),
  });
}

// Every remark deleted: those of a test, the agents' too, which a test stopped half way leaves
async function forget(): Promise<void> {
  const texts = await query<{ id: number }>('SELECT id FROM remark_text', []);

  for (const { id } of texts) {
    await fetch(`${E2E.apiUrl}/v1/remark-texts/${String(id)}`, { method: 'DELETE' });
  }
}

async function pinOn(page: Page, at: Place, text: string): Promise<void> {
  await page.keyboard.press('c');
  await page.mouse.click(at.x, at.y);
  await expect(page.getByRole('textbox', { name: 'Remark' })).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await expect(thread(page)).toContainText(text);
}

test.afterEach(async () => {
  await forget();
  await agents('off');
});

test('pins a remark on an object, which it follows, leaves and comes back with', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, 200, 100, 'Judge one square');
  const id = (await create(page, [made])).get(made.text) ?? 0;

  try {
    const screen = await viewAt(page, corner.x + 200, corner.y + 100);
    const middle = onScreen(screen, corner.x + 100, corner.y + 50);
    await page.mouse.move(middle.x, middle.y);
    await pinOn(page, middle, 'Who judges a blurred photo?');
    await expect(thread(page)).toContainText('You');
    await expect(pins(page)).toHaveCount(1);
    const from = await placeOf(page);
    const topRight = onScreen(screen, corner.x + 200, corner.y);
    expect(Math.abs(from.x + 10 - topRight.x)).toBeLessThanOrEqual(1);

    // One's own text written again, then a word more, by a press elsewhere
    await thread(page).getByRole('article').hover();
    await thread(page).getByRole('button', { name: 'Edit' }).click();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Who judges it?');
    await page.keyboard.press('Enter');
    await expect(thread(page).getByRole('article')).toContainText('Who judges it?');
    // Nothing to scroll sideways
    const texts = thread(page).locator('.remark-texts');
    expect(await texts.evaluate((list) => list.scrollWidth - list.clientWidth)).toBe(0);
    await page.keyboard.type('Nobody yet');
    const empty = onScreen(screen, corner.x + 20, corner.y + 300);
    await page.mouse.click(empty.x, empty.y);
    await expect(thread(page)).toHaveCount(0);
    await expect
      .poll(() => query('SELECT text FROM remark_text ORDER BY id', []))
      .toEqual([{ text: 'Who judges it?' }, { text: 'Nobody yet' }]);

    // It follows its object
    await page.mouse.move(middle.x, middle.y);
    await page.mouse.down();
    await page.mouse.move(middle.x + 60, middle.y + 45, { steps: 6 });
    await page.mouse.up();
    await savedChanges(page);
    const moved = await placeOf(page);
    expect(moved.x - from.x).toBeGreaterThan(40);
    expect(moved.y - from.y).toBeGreaterThan(30);

    // A copy has none; the object deleted takes its own, which an undo brings back
    await page.keyboard.press('Control+d');
    await savedChanges(page);
    await expect(pins(page)).toHaveCount(1);
    expect(await query('SELECT brick FROM remark_pin', [])).toEqual([{ brick: id }]);
    await page.keyboard.press('Delete');
    await page.mouse.click(middle.x + 60, middle.y + 45);
    await page.keyboard.press('Delete');
    await expect(pins(page)).toHaveCount(0);
    await savedChanges(page);
    await page.keyboard.press('Control+z');
    await expect(pins(page)).toHaveCount(1);
    expect(await placeOf(page)).toEqual(moved);

    // Settled, it is hidden; the search of the project gives it back
    await pins(page).click();
    await thread(page).getByRole('button', { name: 'Settled' }).click();
    await expect(pins(page)).toHaveCount(0);
    await page.keyboard.press('Control+f');
    await page.getByRole('combobox', { name: /^Search the pages/ }).fill('remarks');
    const group = page.getByRole('group', { name: 'Settled remarks' });
    await expect(group).not.toContainText(/\d/u);
    // Words are never replaced in a remark
    const replace = page.getByRole('button', { name: 'Replace words' });
    await replace.click();
    await expect(page.getByText('Left out: remarks')).toBeVisible();
    await expect(page.getByRole('group', { name: 'Settled remarks' })).toHaveCount(0);
    await replace.click();
    await group.getByRole('option', { name: /Who judges it/ }).click();
    await expect(thread(page)).toContainText('Nobody yet');
    await thread(page).getByRole('button', { name: 'Open again' }).click();
    await thread(page).press('Escape');
    await expect(pins(page)).toHaveCount(1);
  } finally {
    const left = await query<{ id: number }>('SELECT id FROM brick WHERE text = ?1', [made.text]);
    await remove(page, [id, ...left.map((one) => one.id)]);
  }
});

test('pins one on an empty place, where it stays, and none when nothing is written', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const beside = brick(corner.x + 60, corner.y, 200, 100, 'Beside the remark');
  const id = (await create(page, [beside])).get(beside.text) ?? 0;

  try {
    const screen = await viewAt(page, corner.x, corner.y);
    const place = onScreen(screen, corner.x, corner.y + 50);
    await page.keyboard.press('c');
    await page.mouse.click(place.x, place.y);
    await expect(page.getByRole('dialog', { name: 'New remark' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await query('SELECT id FROM remark_pin', [])).toEqual([]);

    await pinOn(page, place, 'A window here');
    await page.reload();
    await expect(pins(page)).toHaveCount(1);
    const [row] = await query<{ brick: number | null; x: number }>(
      'SELECT brick, x FROM remark_pin',
      [],
    );
    expect(row?.brick).toBeNull();
    expect(Math.abs((row?.x ?? 0) - corner.x)).toBeLessThanOrEqual(1);
  } finally {
    await remove(page, [id]);
  }
});

test('shows the answer of an agent within 2 s, with its name and its link', async ({ page }) => {
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, 200, 100, 'Repair orders');
  const id = (await create(page, [made])).get(made.text) ?? 0;

  try {
    const screen = await viewAt(page, corner.x + 200, corner.y + 100);
    await pinOn(page, onScreen(screen, corner.x + 100, corner.y + 50), 'Who repairs?');
    await agents('read');
    const { value } = await call('list_remarks', {});
    const [listed] = value['remarks'] as { remark: number; on: unknown }[];
    expect(listed?.on).toEqual({ brick: id, name: 'Repair orders' });
    const answer = {
      remark: listed?.remark,
      text: `Nobody yet, see @[object ${String(id)}]`,
      agent: 'Claude',
    };
    expect((await call('answer_remark', answer)).error).toBe(true);

    await agents('write');
    expect((await call('answer_remark', answer)).error).toBe(false);
    await expect(thread(page)).toContainText('Claude', { timeout: 2_000 });
    await expect(thread(page).locator('.text-link')).toHaveText('Repair orders');
    // What an agent wrote is not the person's to change
    await expect(thread(page).getByRole('button', { name: 'Edit' })).toHaveCount(1);

    const undone = await fetch(`${E2E.apiUrl}/v1/agents/undo`, { method: 'POST' });
    expect(undone.ok).toBe(true);
    await expect(thread(page)).not.toContainText('Claude', { timeout: 2_000 });

    // Its thread closed, the pin says it
    await page.keyboard.press('Escape');
    await expect(thread(page)).toHaveCount(0);
    expect((await call('answer_remark', answer)).error).toBe(false);
    await expect(page.getByRole('button', { name: /\(Claude answered\)$/ })).toBeVisible({
      timeout: 2_000,
    });
  } finally {
    await remove(page, [id]);
  }
});

const crosses = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test('leaves the bars of a screen and of what is chosen, and a Play', async ({ page }) => {
  const corner = await emptyCorner();
  const phone = { ...brick(corner.x, corner.y, 390, 844, 'Remarked', SHAPE_FRAME), clip: true };
  const top = { ...brick(corner.x, corner.y, 390, 90, 'Its header'), parent: 'test-0' };
  const ids = [...(await create(page, [phone, top])).values()];

  try {
    const screen = await viewAt(page, corner.x + 195, corner.y + 200);
    const header = onScreen(screen, corner.x + 195, corner.y + 70);
    await pinOn(page, header, 'Too high?');
    const bar = page.getByRole('toolbar', { name: 'Remarked', exact: true });
    const play = await boxOf(bar.getByRole('button').first());
    expect(crosses(await boxOf(pins(page)), play)).toBe(false);
    await page.keyboard.press('Escape');

    await page.mouse.click(header.x, header.y);
    const pin = await boxOf(pins(page));

    // The panel closed, what is chosen has its bar beside it
    if ((await page.getByRole('toolbar', { name: 'This object' }).count()) === 0) {
      await page.keyboard.press('Control+i');
    }

    const chosen = page.getByRole('toolbar', { name: 'This object' });
    await expect(chosen).toBeVisible();
    expect(crosses(await boxOf(chosen), pin)).toBe(false);

    // A letter where something is written
    await page.mouse.dblclick(header.x, header.y);
    await page.keyboard.type(' c');
    await expect(page.getByRole('dialog', { name: /remark/iu })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await savedChanges(page);
    const [written] = await query<{ text: string }>('SELECT text FROM brick WHERE id = ?1', [
      ids[1],
    ]);
    expect(written?.text).toContain('c');

    await bar.getByRole('button', { name: /^Play here/ }).click();
    await expect(page.locator('canvas.play-layer')).toBeVisible();
    await expect(pins(page)).toHaveCount(0);
  } finally {
    await remove(page, ids);
  }
});

test('pins one on a table of a database page', async ({ page }) => {
  await agents('write');

  try {
    const made = await call('create_page', { title: 'Remarked data', kind: 'database' });
    const id = made.value['page'];
    const drawn = await call('edit_database', {
      page: id,
      changes: [
        { op: 'add_table', name: 'orders', columns: [{ name: 'id', type: 'uuid', key: true }] },
      ],
    });
    expect(drawn.error, JSON.stringify(drawn.value)).toBe(false);
    await page.goto(`/?stats&page=${String(id)}`);
    await expect(page.getByRole('button', { name: 'Arrange', exact: true })).toBeVisible();
    await page.locator('canvas').focus();
    await page.keyboard.press('Shift+Digit1');
    const frame = await boardFrame(page);
    await pinOn(
      page,
      { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 },
      'Which orders?',
    );
    const [row] = await query<{ brick: number | null }>('SELECT brick FROM remark_pin', []);
    expect(row?.brick).not.toBeNull();
  } finally {
    await forget();
    await reset();
  }
});
