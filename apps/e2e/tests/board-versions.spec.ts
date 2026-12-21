// The project's versions as a person uses them (docs/specs/variables-and-prefabs.md, use case 12 and
// items 39 to 41), with the real menu, mouse and keyboard, on the board of E2E_SQUARES bricks:
// - "Before the redesign" saved from the project's menu; the screens redrawn (three old ones
//   deleted, a new one drawn, as an agent would); the version opened from the list of versions
//   (its name, day and size), read only under its bar; two of the old screens selected there,
//   copied, and pasted in today's project, where they are saved, and still there after a reload;
// - going back to a version from the list: today's state saved as a version first, the page loaded
//   again on the project as it was.
// Each test works left of the board, where it is empty, and deletes the bricks and versions it
// made; going back puts the board as it was when the test began.
import { expect, test, type Page } from '../support/test.js';
import { E2E } from '../servers.js';
import { query, savedChanges, viewAt } from '../support/board-view.js';
import {
  brick,
  create,
  emptyCorner,
  onScreen,
  remove,
  type Hooks,
} from '../support/test-bricks.js';

interface Version {
  id: number;
  name: string;
  made: string;
  size: number;
  by: string;
}

interface Row {
  id: number;
  text: string;
}

// The selection's own call, as the page's hooks give it
interface Selecting {
  __selection?: { selectOnly: (keys: string[]) => void };
}

// The project's versions, as the server lists them
async function versions(): Promise<Version[]> {
  const response = await fetch(`${E2E.apiUrl}/v1/versions`);
  expect(response.ok).toBe(true);
  return ((await response.json()) as { versions: Version[] }).versions;
}

// The versions made by a test deleted, with their files
async function forget(names: (name: string) => boolean): Promise<void> {
  for (const version of await versions()) {
    if (names(version.name)) {
      await fetch(`${E2E.apiUrl}/v1/versions/${String(version.id)}`, { method: 'DELETE' });
    }
  }
}

// The bricks saved holding these texts
async function savedOf(texts: readonly string[]): Promise<Row[]> {
  return query<Row>(
    'SELECT id, text FROM brick WHERE text IN (SELECT value FROM json_each(?1)) ORDER BY text, id',
    [texts],
  );
}

// The project's menu opened, then one of its lines
async function projectMenu(page: Page, line: string): Promise<void> {
  await page
    .getByRole('button', { name: /^Project / })
    .first()
    .click();
  await page.getByRole('menu', { name: 'Project' }).getByRole('menuitem', { name: line }).click();
}

test('saves a version, and takes two old screens back from it after a redesign', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const name = `Before the redesign ${String(Date.now())}`;
  const corner = await emptyCorner();
  const old = ['Old screen A', 'Old screen B', 'Old screen C'].map((text) => `${text} ${name}`);
  const redrawn = `Redrawn screen ${name}`;
  const made = await create(page, [
    brick(corner.x, corner.y, 120, 60, old[0] ?? ''),
    brick(corner.x + 160, corner.y, 120, 60, old[1] ?? ''),
    brick(corner.x + 320, corner.y, 120, 60, old[2] ?? ''),
  ]);
  const oldIds = old.map((text) => made.get(text) ?? 0);

  try {
    // Saved from the project's menu, with its name
    await page.goto('/');
    await projectMenu(page, 'Save a version…');
    const saving = page.getByRole('dialog', { name: 'Save a version' });
    await saving.getByRole('textbox', { name: 'Version name' }).fill(name);
    await saving.getByRole('textbox', { name: 'Version name' }).press('Enter');
    await expect(saving).toHaveCount(0);
    const saved = (await versions()).find((version) => version.name === name);
    expect(saved?.by).toBe('person');
    expect(saved?.size).toBeGreaterThan(0);
    const id = saved?.id ?? 0;

    // The screens redrawn: the old ones gone, a new one in their place
    await remove(page, oldIds);
    await create(page, [brick(corner.x, corner.y + 200, 200, 120, redrawn)]);
    expect(await savedOf(old)).toHaveLength(0);

    // The list of versions: its name, day and size; opened, read only under its bar
    await page.goto('/');
    await projectMenu(page, 'Versions…');
    const list = page.getByRole('dialog', { name: 'Versions' });
    const row = list.getByRole('listitem').filter({ hasText: name });
    await expect(row).toContainText(/\d{4}/);
    await expect(row).toContainText(/\d+(\.\d)? (KB|MB)/);
    await row.getByRole('link', { name: 'Open' }).click();
    await expect(page).toHaveURL(new RegExp(`\\?version=${String(id)}$`));
    const bar = page.getByRole('status', { name: 'Version shown' });
    await expect(bar).toContainText(name);
    await expect(bar).toContainText('read only');

    // Two of the old screens selected in the version and copied
    await page.goto(`/?version=${String(id)}&stats`);
    await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);
    const taken = [oldIds[0] ?? 0, oldIds[1] ?? 0].map((one) => `#${String(one)}`);
    await expect
      .poll(() =>
        page.evaluate(
          (keys) => keys.every((key) => (window as unknown as Hooks).__board?.fieldsOf(key)),
          taken,
        ),
      )
      .toBe(true);
    await page.evaluate((keys) => {
      (window as unknown as Selecting).__selection?.selectOnly(keys);
    }, taken);
    await page.locator('canvas').focus();
    await page.keyboard.press('Control+c');

    // Back to today's project from the bar, and pasted there under the pointer
    await page
      .getByRole('status', { name: 'Version shown' })
      .getByRole('link', { name: 'Today’s project' })
      .click();
    await expect(page).not.toHaveURL(/version=/);
    const screen = await viewAt(page, corner.x + 140, corner.y + 400, { texts: false });
    const point = onScreen(screen, corner.x + 140, corner.y + 400);
    await page.mouse.move(point.x, point.y);
    await page.keyboard.press('Control+v');
    await savedChanges(page);
    const back = await savedOf(old);
    expect(back.map((one) => one.text)).toEqual([old[0], old[1]]);
    expect(back.every((one) => !oldIds.includes(one.id))).toBe(true);
    expect(await savedOf([redrawn])).toHaveLength(1);

    // Read again after a reload: the two screens taken back are there, the third is not
    await page.reload();
    await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);
    const keys = back.map((one) => `#${String(one.id)}`);
    await expect
      .poll(() =>
        page.evaluate(
          (wanted) =>
            wanted.filter((key) => (window as unknown as Hooks).__board?.fieldsOf(key)).length,
          keys,
        ),
      )
      .toBe(2);
    expect(await savedOf(old)).toHaveLength(2);
  } finally {
    await remove(page, [...(await savedOf([...old, redrawn])).map((one) => one.id), ...oldIds]);
    await forget((one) => one.includes(name));
  }
});

test('goes back to a version from the list, today’s state saved as a version first', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const name = `Going back ${String(Date.now())}`;
  const corner = await emptyCorner();
  const after = `Made after ${name}`;

  try {
    await page.goto('/');
    await projectMenu(page, 'Save a version…');
    const saving = page.getByRole('dialog', { name: 'Save a version' });
    await saving.getByRole('textbox', { name: 'Version name' }).fill(name);
    await saving.getByRole('button', { name: 'Save' }).click();
    await expect(saving).toHaveCount(0);
    await create(page, [brick(corner.x, corner.y, 120, 60, after)]);
    expect(await savedOf([after])).toHaveLength(1);

    // Gone back to after a confirmation in its row: the page loads the project as it was
    await page.goto('/');
    await projectMenu(page, 'Versions…');
    const row = page
      .getByRole('dialog', { name: 'Versions' })
      .getByRole('listitem')
      .filter({ hasText: name })
      .first();
    await row.getByRole('button', { name: 'Go back to it…' }).click();
    await expect(row).toContainText('saved as a version first');
    await row.getByRole('button', { name: 'Go back', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Versions' })).toHaveCount(0);
    await expect.poll(() => savedOf([after]).then((rows) => rows.length)).toBe(0);

    // Nothing lost: today's state of then is a version of its own, which holds the box
    const kept = (await versions()).find(
      (version) => version.name === `Before going back to “${name}”`,
    );
    expect(kept).toBeDefined();
    const theirs = await fetch(
      `${E2E.apiUrl}/v1/versions/${String(kept?.id ?? 0)}/view/search?q=${encodeURIComponent(after)}`,
    );
    const found = (await theirs.json()) as { bricks: { text: string }[] };
    expect(found.bricks.map((one) => one.text)).toEqual([after]);

    // Read again after a reload
    await page.reload();
    await page.waitForFunction(() => document.querySelector('canvas') !== null);
    expect(await savedOf([after])).toHaveLength(0);
  } finally {
    await remove(
      page,
      (await savedOf([after])).map((one) => one.id),
    );
    await forget((one) => one.includes(name));
  }
});
