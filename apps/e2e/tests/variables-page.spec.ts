// A variables page as a person uses it (docs/specs/variables-pages.md, use cases 2 to 6, 12), with
// the real keyboard and mouse, on a page of the test's own, each read again after a reload:
// - lines typed in the field at the end of a section: values with their units, a formula, a test
//   alone; the field stays for the next one; the formula's result and the test shown;
// - the keyboard as in a spreadsheet: a value changed with Enter, what follows it calculated, given
//   up with Escape, undone with Ctrl+Z; Tab to the note;
// - lines copied as text and pasted back in another section;
// - sections: one added and renamed, a line dragged into it;
// - a colour line shows its two swatches.
// Each test deletes the page it made, and its lines with it.
import { expect, test, type Locator, type Page } from '../support/test.js';
import { E2E } from '../servers.js';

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

let made: number | undefined;

// A variables page of the test's own, opened
async function openOwn(page: Page, title: string): Promise<number> {
  const { id } = await api<{ id: number }>('POST', '/v1/pages', {
    section: 1,
    title,
    kind: 'variables',
  });
  made = id;
  await open(page, id);
  return id;
}

async function open(page: Page, id: number): Promise<void> {
  await page.goto(`/?page=${String(id)}`);
  await expect(page.getByTestId('variables-page')).toBeVisible();
}

test.afterEach(async () => {
  if (made !== undefined) {
    await api('DELETE', `/v1/pages/${String(made)}`);
    made = undefined;
  }
});

// A line's row, by its name
const row = (page: Page, name: string): Locator => page.locator(`tr[data-line="${name}"]`);
// A cell of a line; "result" is what its formula gives, beside it
const cell = (page: Page, name: string, column: string): Locator =>
  row(page, name).locator(
    column === 'result' ? '[data-part="result"]' : `[data-column="${column}"]`,
  );

// Lines typed one after the other in a field at the end of a section
async function typeLines(field: Locator, lines: readonly string[]): Promise<void> {
  await field.click();

  for (const line of lines) {
    await field.fill(line);
    await field.press('Enter');
    await expect(field).toHaveValue('');
  }
}

// The LED of use case 1
const LED = ['Vs = 5 V', 'Vf = 2 V', 'If = 20 mA', 'R = (Vs - Vf) / If', 'Vf < Vs'];

test('lines typed in the field are calculated, and read again after a reload', async ({ page }) => {
  const id = await openOwn(page, 'LED');
  const field = page.getByTestId('add-line').first();
  await typeLines(field, LED);

  // The field kept the keyboard for the next line
  await expect(field).toBeFocused();
  await expect(cell(page, 'R', 'result')).toHaveText('150 Ω');
  await expect(
    cell(page, 'R', 'value').getByRole('img', { name: '(Vs minus Vf) over If' }),
  ).toBeVisible();
  await expect(cell(page, 'Vs', 'value')).toHaveText('5V');
  await expect(cell(page, 'Check', 'result')).toHaveText('True');

  await open(page, id);
  await expect(cell(page, 'R', 'result')).toHaveText('150 Ω');
  await expect(cell(page, 'Check', 'result')).toHaveText('True');
});

test('the keyboard changes a value as in a spreadsheet, and Ctrl+Z undoes it', async ({ page }) => {
  const id = await openOwn(page, 'LED keys');
  await typeLines(page.getByTestId('add-line').first(), LED);

  // Enter changes the cell, what follows is calculated
  await cell(page, 'Vs', 'value').click();
  await page.keyboard.press('Enter');
  const editing = cell(page, 'Vs', 'value').getByRole('combobox');
  await expect(editing).toBeFocused();
  await editing.fill('1.5 V');
  await editing.press('Enter');
  await expect(cell(page, 'R', 'result')).toHaveText('-25 Ω');
  await expect(cell(page, 'Check', 'result')).toHaveText('False');

  // Enter went to the line below; a character typed starts the cell over; Escape gives it up
  await page.keyboard.press('9');
  await expect(cell(page, 'Vf', 'value').getByRole('combobox')).toHaveValue('9');
  await page.keyboard.press('Escape');
  await expect(cell(page, 'Vf', 'value')).toHaveText('2V');

  // Tab goes to the note, which keeps what is typed
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Red LED');
  await page.keyboard.press('Enter');
  await expect(cell(page, 'Vf', 'note')).toHaveText('Red LED');

  // Undone, the note goes; undone again, the value is back
  await page.keyboard.press('Control+Z');
  await expect(cell(page, 'Vf', 'note')).toHaveText('');
  await page.keyboard.press('Control+Z');
  await expect(cell(page, 'R', 'result')).toHaveText('150 Ω');
  await expect(cell(page, 'Check', 'result')).toHaveText('True');

  await open(page, id);
  await expect(cell(page, 'R', 'result')).toHaveText('150 Ω');
  await expect(cell(page, 'Vs', 'value')).toHaveText('5V');
});

test('sections are added, renamed, and a line dragged into another', async ({ page }) => {
  const id = await openOwn(page, 'Arm');
  await typeLines(page.getByTestId('add-line').first(), ['L = 300 mm', 'F = 20 N']);

  await page.getByRole('button', { name: 'Add a section' }).click();
  const title = page.getByRole('textbox', { name: 'Section title' });
  await expect(title).toBeFocused();
  await title.fill('Loads');
  await title.press('Enter');
  const loads = page.getByRole('region', { name: 'Loads' });
  await expect(loads).toBeVisible();

  // F dragged by its grip into Loads
  await row(page, 'F').hover();
  await row(page, 'F').locator('.vp-grip').dragTo(loads.locator('.vp-add-row'));
  await expect(loads.locator('tr[data-line="F"]')).toBeVisible();

  // A name with a "/", which would be read as a section's, is refused in words, and the line keeps its own
  await cell(page, 'F', 'name').click();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+A');
  await page.keyboard.type('in/out');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('variables-page')).toContainText('A name without "/"');
  await expect(loads.locator('tr[data-line="F"]')).toBeVisible();

  // A formula of the first section reads it, by its name
  await typeLines(page.getByTestId('add-line').first(), ['M = F * L']);
  await expect(cell(page, 'M', 'result')).toHaveText('6 J');

  await open(page, id);
  await expect(
    page.getByRole('region', { name: 'Loads' }).locator('tr[data-line="F"]'),
  ).toBeVisible();
  await expect(cell(page, 'M', 'result')).toHaveText('6 J');
});

test('lines copied are text a person reads, and paste back into a section', async ({ page }) => {
  const id = await openOwn(page, 'Filter');
  await typeLines(page.getByTestId('add-line').first(), ['Rf = 10 kΩ', 'C = 10 nF']);

  // Both selected with Shift, copied
  await cell(page, 'Rf', 'name').click();
  await page.keyboard.press('Shift+ArrowDown');
  const copied = await page.getByRole('grid').evaluate((grid) => {
    const data = new DataTransfer();
    grid.dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true }));
    return data.getData('text/plain');
  });
  expect(copied).toBe('Rf\t10 kΩ\nC\t10 nF');

  // Pasted into a new section, the formula after them reads the copies there
  await page.getByRole('button', { name: 'Add a section' }).click();
  const title = page.getByRole('textbox', { name: 'Section title' });
  await title.fill('Second');
  await title.press('Enter');
  const second = page.getByRole('region', { name: 'Second' });
  await typeLines(second.getByTestId('add-line').first(), [
    'fc = 1 / (2 * pi * Second.Rf * Second.C)',
  ]);
  await second.locator('tr[data-line="fc"] [data-column="name"]').click();
  await page.getByRole('grid').evaluate((grid, text) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    grid.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
  }, copied);
  await expect(second.locator('tr[data-line="C"]')).toBeVisible();
  await expect(second.locator('tr[data-line="fc"] [data-part="result"]')).toHaveText(
    /^1\.59\d* kHz$/,
  );

  await open(page, id);
  await expect(
    page.getByRole('region', { name: 'Second' }).locator('tr[data-line="Rf"]'),
  ).toBeVisible();
});

test('lines pasted in the last line of a section are added there, one each', async ({ page }) => {
  await openOwn(page, 'Motor');
  await typeLines(page.getByTestId('add-line').first(), ['Mass = 85 g']);
  await page.getByRole('button', { name: 'Add a section' }).click();
  const title = page.getByRole('textbox', { name: 'Section title' });
  await title.fill('Second');
  await title.press('Enter');
  const second = page.getByRole('region', { name: 'Second' });

  // A line of the first section selected, then the field of the second pasted in
  await cell(page, 'Mass', 'name').click();
  const field = second.getByTestId('add-line').first();
  await field.click();
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/plain', 'Propeller = 85 g\nArm = 40 g');
    document.activeElement?.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  });
  await expect(second.locator('tr[data-line="Propeller"]')).toBeVisible();
  await expect(second.locator('tr[data-line="Arm"]')).toBeVisible();
});

test('a colour line shows its light and dark values', async ({ page }) => {
  const id = await openOwn(page, 'Brand');
  await api('POST', '/v1/variables', {
    variables: [
      { home: id, name: 'Brand/Main', kind: 'colour', value: '#FF6B3D', dark: '#FF7A4F' },
    ],
  });
  await open(page, id);
  const value = cell(page, 'Main', 'value');
  await expect(value.locator('.vp-swatch')).toHaveCount(2);
  await expect(value).toContainText('#FF6B3D');
  await expect(value).toContainText('#FF7A4F');
});

test('lines typed fast one after the other are all kept, in order', async ({ page }) => {
  const id = await openOwn(page, 'Fast');
  // The server slowed, so that each line is typed before the one before is answered
  await page.route('**/v1/variables', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    await route.continue();
  });
  const field = page.getByTestId('add-line').first();
  await field.click();

  for (const line of ['a = 2 mm', 'b = a * 3', 'c = b + 1 mm']) {
    await page.keyboard.type(line);
    await page.keyboard.press('Enter');
    // Taken at once: the field empty for the next one, the line shown on its way
    await expect(field).toHaveValue('');
  }

  await expect(page.locator('.vp-adding').first()).toContainText('Adding…');
  await expect(page.locator('tr[data-line]')).toHaveCount(3);
  expect(
    await page
      .locator('tr[data-line]')
      .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-line'))),
  ).toEqual(['a', 'b', 'c']);
  await expect(page.locator('.vp-adding')).toHaveCount(0);
  await expect(cell(page, 'c', 'result')).toHaveText('7 mm');
  await expect(page.getByTestId('add-line').first()).toBeFocused();

  // A line refused is said, and given back in the field, nothing lost
  await page.keyboard.type('a = 5 mm');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toContainText('"a = 5 mm" was not added');
  await expect(page.getByTestId('add-line').first()).toHaveValue('a = 5 mm');

  await page.unroute('**/v1/variables');
  await open(page, id);
  await expect(page.locator('tr[data-line]')).toHaveCount(3);
  await expect(cell(page, 'c', 'result')).toHaveText('7 mm');
});
