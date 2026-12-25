// The remarks (docs/specs/one-simple-app.md, items 27 to 29), with the real mouse and keyboard at zoom 100 %:
// - C and a press pin one on an object, whose thread is written, edited, settled and found again by the search; its pin
//   follows the object, is not on a copy, goes with it when it is deleted and comes back with an undo;
// - one on an empty place stays there;
// - an agent reads the open ones, answers one, which shows on the open board within 2 s, its link leading there; in read
//   only it only lists; its answer is a step the person undoes.
// Each test works on bricks of its own, created left of the board, deleted at its end with their remarks.
import { expect, test, type Page } from '../support/test.js';
import { call } from '../support/agents.js';
import { query, savedChanges, viewAt } from '../support/board-view.js';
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

// Every remark deleted: those of a test
async function forget(): Promise<void> {
  const texts = await query<{ id: number }>("SELECT id FROM remark_text WHERE author = ''", []);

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
  } finally {
    await remove(page, [id]);
  }
});
