// Notes as a person meets them (docs/specs/notes.md, use cases 1, 4, 6 and 7), with the real
// mouse and keyboard:
// - Add page's ▾ makes a note: its text in place of the board, the text's tools in place of the
//   board's, no Draw tab; what is typed is saved, kept after a reload;
// - the ribbon's Insert › Table writes a table into the text;
// - a save from another window first: the conflict's bar, and Take theirs shows the other text;
// - a whiteboard's card in the note opens it, and Back returns to the note;
// - a whiteboard no portal shows has its picture in its card (docs/specs/page-thumbs.md);
// - the search finds a word of the note and opens it;
// - the Pencil draws over the text, the stroke following its line as lines are added above it,
//   saved with the text and drawn again after a reload; the Eraser deletes it, Undo gives it back
//   (docs/specs/ribbon-unified.md, items 14 to 18).
// Each test puts the notebook back as it found it: one section, one page.
import { insideOrigin } from '@applied/contracts/brick';
import { expect, test, type Page } from '@playwright/test';
import { E2E } from '../servers.js';

test.setTimeout(60_000);

interface Listed {
  sections: { id: number }[];
  pages: { id: number; section: number; region: number; kind: string; title: string }[];
}

// The notebook as the API holds it
async function notebook(): Promise<Listed> {
  const response = await fetch(`${E2E.apiUrl}/v1/board`);
  const body = (await response.json()) as { notebook: Listed };
  return body.notebook;
}

// The pages and sections made by a test, deleted: the first page alone left
async function resetNotebook(): Promise<void> {
  const { sections, pages } = await notebook();

  for (const section of sections.slice(1)) {
    await fetch(`${E2E.apiUrl}/v1/sections/${String(section.id)}`, { method: 'DELETE' });
  }

  for (const entry of pages.filter((candidate) => candidate.region !== 0)) {
    await fetch(`${E2E.apiUrl}/v1/pages/${String(entry.id)}`, { method: 'DELETE' });
  }
}

// A note's text and revision, as the API holds them
async function noteOf(
  id: number,
): Promise<{ text: string; revision: number; ink: { anchor: number }[] }> {
  const response = await fetch(`${E2E.apiUrl}/v1/pages/${String(id)}/body`);
  return (await response.json()) as { text: string; revision: number; ink: { anchor: number }[] };
}

// A note made from the lists, opened; its id
async function addNote(page: Page): Promise<number> {
  await page.getByRole('button', { name: 'Add a page of a kind' }).click();
  await page.getByRole('menuitem', { name: 'Note' }).click();
  await expect(page.getByTestId('note-page')).toBeVisible();
  await expect(page).toHaveURL(/[?&]page=\d+/);
  return Number(new URL(page.url()).searchParams.get('page'));
}

const editor = (page: Page) => page.locator('.cm-content');

test.beforeEach(resetNotebook);
test.afterEach(resetNotebook);

test("writes a note, saved and kept, with the text's tools in Home", async ({ page }) => {
  await page.goto('/');
  const id = await addNote(page);

  // The same three tabs and fixed bar as a whiteboard; Home holds the text's tools
  await expect(page.getByRole('tab')).toHaveText(['File', 'Home', 'View']);
  await expect(page.getByRole('toolbar', { name: 'Always there' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Heading 1 (Ctrl+Alt+1)' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rectangle (R)' })).toHaveCount(0);

  await editor(page).click();
  await page.keyboard.type('# First law');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Energy is kept.');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await expect.poll(async () => (await noteOf(id)).text).toBe('# First law\nEnergy is kept.');

  // Home › Table: a table written at the caret
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect.poll(async () => (await noteOf(id)).text).toContain('|');

  // After a reload: the same text, the same tools
  await page.reload();
  await expect(editor(page)).toContainText('Energy is kept.');
  await expect(page.getByRole('button', { name: 'Heading 1 (Ctrl+Alt+1)' })).toBeVisible();
});

test("shows another window's save, and takes it", async ({ page }) => {
  await page.goto('/');
  const id = await addNote(page);
  await editor(page).click();
  await page.keyboard.type('Mine');
  await expect.poll(async () => (await noteOf(id)).text).toBe('Mine');

  // Another window saves first
  const { revision } = await noteOf(id);
  await fetch(`${E2E.apiUrl}/v1/pages/${String(id)}/body`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'Theirs', revision }),
  });

  await page.keyboard.type(' again');
  const bar = page.getByRole('alert').filter({ hasText: 'changed in another window' });
  await expect(bar).toBeVisible();
  await bar.getByRole('button', { name: 'Take theirs' }).click();
  await expect(bar).toHaveCount(0);
  await expect(editor(page)).toHaveText('Theirs');
});

test('opens a whiteboard from its card in a note, and comes Back to the note', async ({ page }) => {
  const [board] = (await notebook()).pages;
  await page.goto('/');
  const id = await addNote(page);
  const { revision } = await noteOf(id);
  await fetch(`${E2E.apiUrl}/v1/pages/${String(id)}/body`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: `Drawing:\n\n![${board?.title ?? ''}](page:${String(board?.id ?? 0)})\n\nAfter`,
      revision,
    }),
  });
  await page.reload();

  const card = page.locator('.cm-page-card');
  await expect(card).toBeVisible();
  await card.click();
  await expect(page.getByTestId('note-page')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Rectangle (R)' })).toBeVisible();

  await page.getByRole('button', { name: 'Back (Alt+Left)' }).click();
  await expect(page.getByTestId('note-page')).toBeVisible();
  await expect(editor(page)).toContainText('After');
});

test('shows the picture of a whiteboard no portal shows in its card', async ({ page }) => {
  // A whiteboard page made through the API, as an agent makes one: no card on any board
  const made = (await (
    await fetch(`${E2E.apiUrl}/v1/pages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ section: 1, title: 'Sketch' }),
    })
  ).json()) as { id: number; region: number };
  const origin = insideOrigin(made.region);
  const board = (await (await fetch(`${E2E.apiUrl}/v1/board`)).json()) as { version: number };
  const saved = await fetch(`${E2E.apiUrl}/v1/board/${String(board.version)}/changes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      changes: [
        {
          op: 'create',
          ref: 'box',
          brick: {
            x: origin.x + 400,
            y: origin.y + 300,
            width: 300,
            height: 160,
            fill: 2,
            border: 1,
            dashed: false,
            text: 'Pump',
            textSize: 1,
            shape: 0,
            handSized: false,
            color: 0,
            align: 0,
            points: '',
          },
        },
      ],
    }),
  });
  expect(saved.status).toBe(200);
  const { ids } = (await saved.json()) as { ids: Record<string, number> };

  // Baked a moment later: the description lists its thumbnail
  await expect
    .poll(
      async () => {
        const body = (await (await fetch(`${E2E.apiUrl}/v1/board`)).json()) as {
          pageThumbs: { region: number }[];
        };
        return body.pageThumbs.some((thumb) => thumb.region === made.region);
      },
      { timeout: 10_000 },
    )
    .toBe(true);

  // A note showing its card: the card's picture loads
  await page.goto('/');
  const id = await addNote(page);
  const { revision } = await noteOf(id);
  await fetch(`${E2E.apiUrl}/v1/pages/${String(id)}/body`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: `![Sketch](page:${String(made.id)})`, revision }),
  });
  await page.reload();
  const picture = page.locator('.cm-page-card img');
  await expect(picture).toHaveAttribute('src', new RegExp(`/inside/${String(made.region)}/`));
  await expect
    .poll(() => picture.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth))
    .toBeGreaterThan(0);

  // The box deleted, so the next pages' regions start empty
  const now = (await (await fetch(`${E2E.apiUrl}/v1/board`)).json()) as { version: number };
  await fetch(`${E2E.apiUrl}/v1/board/${String(now.version)}/changes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ changes: [{ op: 'delete', id: ids['box'] }] }),
  });
});

test('finds a word of a note and opens it', async ({ page }) => {
  await page.goto('/');
  const id = await addNote(page);
  const { revision } = await noteOf(id);
  await fetch(`${E2E.apiUrl}/v1/pages/${String(id)}/body`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'Parts\n- TIG weld, 2 mm, soudé', revision }),
  });

  // From the first page: the search finds the line, accents aside, and opens the note
  await page.goto('/');
  await page.getByRole('button', { name: 'Search (Ctrl+F)' }).click();
  await page.getByRole('combobox', { name: 'Search' }).fill('soude');
  const result = page.getByRole('option', { name: /TIG weld, 2 mm, soudé/ });
  await expect(result).toBeVisible();
  await result.click();
  await expect(page).toHaveURL(new RegExp(`[?&]page=${String(id)}`));
  await expect(editor(page)).toContainText('TIG weld');
});

test("draws over a note's text, the stroke following its line, erased and given back", async ({
  page,
}) => {
  await page.goto('/');
  const id = await addNote(page);
  await editor(page).click();
  await page.keyboard.type('First line');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Second line, underlined');
  await expect.poll(async () => (await noteOf(id)).text).toContain('underlined');

  // The Pencil from the fixed bar's Home: a line drawn under the second line
  await page.getByRole('button', { name: 'Pencil (P)' }).click();
  await expect(page.getByRole('button', { name: 'Black pen' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const second = page.locator('.cm-line', { hasText: 'Second line' });
  const line = await second.boundingBox();
  const y = (line?.y ?? 0) + (line?.height ?? 0) - 2;
  await page.mouse.move((line?.x ?? 0) + 10, y);
  await page.mouse.down();
  await page.mouse.move((line?.x ?? 0) + 160, y + 2, { steps: 10 });
  await page.mouse.up();
  await expect
    .poll(async () => (await noteOf(id)).ink.map((stroke) => stroke.anchor))
    .toEqual([11]);
  const stroke = page.locator('.cm-ink path[data-stroke]');
  await expect(stroke).toHaveCount(1);
  const strokeBefore = (await stroke.boundingBox())?.y ?? 0;

  // Select, a line added above: the stroke goes down with its line, as far
  await page.getByRole('button', { name: 'Select (V)' }).click();
  await page.locator('.cm-line').first().click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await noteOf(id)).ink.map((kept) => kept.anchor)).toEqual([12]);
  const lineMoved = ((await second.boundingBox())?.y ?? 0) - (line?.y ?? 0);
  expect(lineMoved).toBeGreaterThan(10);
  await expect
    .poll(async () => ((await stroke.boundingBox())?.y ?? 0) - strokeBefore)
    .toBeCloseTo(lineMoved, 0);

  // After a reload: drawn again on its line
  await page.reload();
  await expect(page.locator('.cm-ink path[data-stroke]')).toHaveCount(1);

  // The Eraser across it: gone; Undo gives it back
  await page.getByRole('button', { name: 'Eraser (E)' }).click();
  const box = await page.locator('.cm-ink path[data-stroke]').boundingBox();
  const x = (box?.x ?? 0) + (box?.width ?? 0) / 2;
  await page.mouse.move(x, (box?.y ?? 0) - 10);
  await page.mouse.down();
  await page.mouse.move(x, (box?.y ?? 0) + (box?.height ?? 0) + 10, { steps: 10 });
  await page.mouse.up();
  await expect.poll(async () => (await noteOf(id)).ink).toEqual([]);
  await page.getByRole('button', { name: 'Undo (Ctrl+Z)' }).click();
  await expect.poll(async () => (await noteOf(id)).ink).toHaveLength(1);
});
