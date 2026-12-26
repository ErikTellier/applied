// Text that links (docs/specs/one-simple-app.md, items 23 to 26), with the real mouse and keyboard at zoom 100 %:
// - "[] " and "1. " typed make lists that Enter goes on with; a press on a square ticks it without opening the
//   text, one step of the history;
// - "@" lists what is called so and puts a link that says the page's name as it is now, a renaming included; a press
//   goes there and Back comes back; once the page is deleted it is struck through;
// - a web address typed is a link, one pasted over words makes them one, and Ctrl with a press opens it;
// - "Copy the link" of an object pasted in a text leads to it, on the same page too.
// Each test works on bricks of its own, created left of the board, deleted at its end.
import { splitRuns, withoutRuns, writeLink } from '@applied/contracts/rich-text';
import { expect, test, type Page } from '../support/test.js';
import { query, savedChanges, viewAt } from '../support/board-view.js';
import { brick, create, emptyCorner, onScreen, remove } from '../support/test-bricks.js';
import { E2E } from '../servers.js';

test.setTimeout(60_000);

async function api<T>(method: string, path: string, body: unknown = {}): Promise<T> {
  const response = await fetch(`${E2E.apiUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  expect(response.ok, `${method} ${path}: ${await response.clone().text()}`).toBe(true);
  return (await response.json()) as T;
}

async function textOf(id: number): Promise<string> {
  const [row] = await query<{ text: string }>('SELECT text FROM brick WHERE id = ?1', [id]);
  return row?.text ?? '';
}

const field = (page: Page) => page.locator('.brick-text-field');
const drawn = (page: Page, id: number) => page.locator(`.brick-text[data-key="#${String(id)}"]`);

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

// The middle of a brick on the screen, the page shown on the point given
async function middleOf(page: Page, of: Box, at: Box = of): Promise<{ x: number; y: number }> {
  const screen = await viewAt(page, at.x + at.width / 2, at.y + at.height / 2);
  return onScreen(screen, of.x + of.width / 2, of.y + of.height / 2);
}

// The middle of what the text of a brick shows of a selector
async function part(page: Page, id: number, selector: string): Promise<{ x: number; y: number }> {
  const box = await drawn(page, id).locator(selector).first().boundingBox();
  expect(box, selector).not.toBeNull();
  return { x: (box?.x ?? 0) + (box?.width ?? 0) / 2, y: (box?.y ?? 0) + (box?.height ?? 0) / 2 };
}

test('writes checkboxes and numbers, and ticks one with a press, one step back', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, 260, 180, 'Checks');
  const numbers = '1. One\n2. https://example.com/two\n';
  const id = (await create(page, [made])).get(made.text) ?? 0;

  try {
    const middle = await middleOf(page, made);
    await page.mouse.dblclick(middle.x, middle.y);
    await expect(field(page)).toBeFocused();
    await page.keyboard.type('[] Ask');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Weigh');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('1. One');
    await page.keyboard.press('Enter');
    await page.keyboard.type('https://example.com/two');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await savedChanges(page);
    expect(withoutRuns(await textOf(id))).toBe(`- [ ] Ask\n- [ ] Weigh\n${numbers}`);

    await expect(drawn(page, id).locator('.text-check')).toHaveCount(2);
    await expect(drawn(page, id).locator('.text-link')).toHaveText('example.com/two');
    const square = await part(page, id, '.text-check >> nth=1');
    await page.mouse.move(square.x, square.y);
    await expect(page.locator('canvas').first()).toHaveCSS('cursor', 'pointer');
    await page.mouse.click(square.x, square.y);
    await expect(drawn(page, id).locator('.text-check-done')).toHaveCount(1);
    await expect(field(page)).toHaveCount(0);
    await savedChanges(page);
    expect(withoutRuns(await textOf(id))).toBe(`- [ ] Ask\n- [x] Weigh\n${numbers}`);

    await page.keyboard.press('Control+z');
    await expect(drawn(page, id).locator('.text-check-done')).toHaveCount(0);
    await savedChanges(page);
    expect(withoutRuns(await textOf(id))).toBe(`- [ ] Ask\n- [ ] Weigh\n${numbers}`);
  } finally {
    await remove(page, [id]);
  }
});

test('links to a page with "@", whose new name it takes, goes there and back', async ({ page }) => {
  const linked = await api<{ id: number }>('POST', '/v1/pages', {
    section: 1,
    title: 'Zebra plan',
  });
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, 320, 80, 'Links');
  const id = (await create(page, [made])).get(made.text) ?? 0;
  let there = true;

  try {
    const middle = await middleOf(page, made);
    const home = page.url();
    await page.mouse.dblclick(middle.x, middle.y);
    await expect(field(page)).toBeFocused();
    await page.keyboard.type('See @zeb');
    const list = page.getByRole('listbox', { name: 'Link to' });
    await expect(list.getByRole('option')).toHaveText([/Zebra plan/u]);
    // Escape takes the list away, not the text
    await page.keyboard.press('Escape');
    await expect(list).toHaveCount(0);
    await expect(field(page)).toBeFocused();
    await page.keyboard.type(' @zebra');
    await expect(list.getByRole('option')).toHaveCount(1);
    await page.keyboard.press('Enter');
    // Typed on at once: nothing of it is lost
    await page.keyboard.type('now');
    await expect(field(page).locator('.text-link')).toHaveText('Zebra plan');
    await page.keyboard.press('Escape');
    await savedChanges(page);
    const text = await textOf(id);
    expect(withoutRuns(text)).toBe('See @zeb Zebra plan now');
    expect(splitRuns(text)[1]).toMatchObject({ id: linked.id, link: { kind: 'page' } });

    // Renamed elsewhere: the page open here shows it
    await api('PATCH', `/v1/pages/${String(linked.id)}`, { title: 'Zebra crossing' });
    await expect(drawn(page, id).locator('.text-link')).toHaveText('Zebra crossing');

    const link = await part(page, id, '.text-link');
    await page.mouse.click(link.x, link.y);
    await expect(page).toHaveURL(new RegExp(`page=${String(linked.id)}(&|$)`, 'u'));
    await page.goBack();
    await expect(drawn(page, id)).toBeVisible();
    expect(new URL(page.url()).searchParams.get('page')).not.toBe(String(linked.id));
    expect(home).not.toBe('');

    await api('DELETE', `/v1/pages/${String(linked.id)}`);
    there = false;
    await expect(drawn(page, id).locator('.text-link-gone')).toHaveText('Zebra crossing');
  } finally {
    if (there) {
      await api('DELETE', `/v1/pages/${String(linked.id)}`);
    }

    await remove(page, [id]);
  }
});

test('goes to the page of a value pressed, and back', async ({ page }) => {
  const home = await api<{ id: number }>('POST', '/v1/pages', {
    section: 1,
    title: 'Weights',
    kind: 'variables',
  });
  const { created } = await api<{ created: number[] }>('POST', '/v1/variables', {
    variables: [{ name: 'Zebra mass', kind: 'number', input: '3 kg', home: home.id }],
  });
  const corner = await emptyCorner();
  const made = {
    ...brick(
      corner.x,
      corner.y,
      320,
      80,
      writeLink({ kind: 'value' }, created[0] ?? 0, 'Zebra mass = 3 kg'),
    ),
    rich: true,
  };
  const id = (await create(page, [made])).get(made.text) ?? 0;

  try {
    await middleOf(page, made);
    await expect(drawn(page, id).locator('.text-link')).toHaveText('Zebra mass = 3 kg');
    const link = await part(page, id, '.text-link');
    await page.mouse.click(link.x, link.y);
    await expect(page).toHaveURL(new RegExp(`page=${String(home.id)}(&|$)`, 'u'));
    await page.goBack();
    await expect(drawn(page, id)).toBeVisible();
  } finally {
    await api('DELETE', `/v1/pages/${String(home.id)}`);
    await remove(page, [id]);
  }
});

test('makes links of web addresses, and opens one with Ctrl', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await context.route('https://example.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: 'the shop' }),
  );
  const corner = await emptyCorner();
  const made = brick(corner.x, corner.y, 320, 120, 'Addresses');
  const id = (await create(page, [made])).get(made.text) ?? 0;

  try {
    const middle = await middleOf(page, made);
    await page.mouse.dblclick(middle.x, middle.y);
    await expect(field(page)).toBeFocused();
    await page.keyboard.type('shop');
    await page.keyboard.press('Control+a');
    await page.evaluate(() => navigator.clipboard.writeText('https://example.com/shop'));
    await page.keyboard.press('Control+v');
    await expect(field(page).locator('.text-link')).toHaveText('shop');
    await page.keyboard.type(' or https://example.com/typed, then https://example.com/last');
    await page.keyboard.press('Escape');
    await savedChanges(page);
    const links = splitRuns(await textOf(id)).flatMap((one) =>
      typeof one === 'string' ? [] : [[one.text, one.link?.url]],
    );
    expect(links).toEqual([
      ['shop', 'https://example.com/shop'],
      ['https://example.com/typed', 'https://example.com/typed'],
      ['https://example.com/last', 'https://example.com/last'],
    ]);
    await expect(drawn(page, id).locator('.text-link').nth(1)).toHaveText('example.com/typed');

    // A plain press only chooses the object
    const link = await part(page, id, '.text-link');
    await page.mouse.click(link.x, link.y);
    expect(context.pages()).toHaveLength(1);
    const opened = context.waitForEvent('page');
    await page.keyboard.down('Control');
    await page.mouse.click(link.x, link.y);
    await page.keyboard.up('Control');
    const other = await opened;
    await expect(other).toHaveURL('https://example.com/shop');
    await other.close();
  } finally {
    await remove(page, [id]);
  }
});

test('copies the link of an object, which leads to it from a text', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const corner = await emptyCorner();
  const far = brick(corner.x, corner.y, 200, 80, 'The far judge');
  const near = brick(corner.x, corner.y + 4_000, 300, 80, 'Near');
  const ids = await create(page, [far, near]);
  const [judge, id] = [ids.get(far.text) ?? 0, ids.get(near.text) ?? 0];

  try {
    const from = await middleOf(page, far);
    await page.mouse.click(from.x, from.y, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Copy the link' }).click();
    const address = await page.evaluate(() => navigator.clipboard.readText());
    expect(new URL(address).searchParams.get('object')).toBe(String(judge));

    const at = await middleOf(page, near);
    await page.mouse.dblclick(at.x, at.y);
    await expect(field(page)).toBeFocused();
    await page.keyboard.press('Control+v');
    await expect(field(page).locator('.text-link')).toHaveText('The far judge');
    await page.keyboard.press('Escape');
    await savedChanges(page);
    expect(splitRuns(await textOf(id))[0]).toMatchObject({ id: judge, link: { kind: 'object' } });

    const link = await part(page, id, '.text-link');
    await page.mouse.click(link.x, link.y);
    await expect(drawn(page, judge)).toBeVisible();
    await page.goBack();
    await expect(drawn(page, id)).toBeVisible();
  } finally {
    await remove(page, [judge, id]);
  }
});
