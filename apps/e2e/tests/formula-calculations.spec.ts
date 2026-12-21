// The calculations written once and what is asked of them, as a person uses them (docs/specs/formulas.md,
// use cases 3, 6 and 7, steps 4 and 5; docs/specs/variables-pages.md, use case 5), with the real keyboard
// and mouse, on pages of the test's own, each read again after a reload:
// - "Machine" made a calculation on a variables page, taken in hand, placed twice on a whiteboard; an
//   input typed in a copy, the arrow between them carrying what one asks of the other, an input of the
//   arrow's own; one step undone and done again; a formula changed in it changing in its copies;
// - a copy placed as a section of a variables page, folded to its inputs and its results;
// - "=" typed in an arrow's label;
// - three tubes side by side: cases added, a value changed in one, the one in use chosen, one deleted;
// - a value with a tolerance, a formula's range and a test's answer; a value found and used.
// Each test deletes the pages it made, and their lines with them.
import { expect, test, type Locator, type Page } from '../support/test.js';
import { E2E } from '../servers.js';
import { treeName } from '../support/tree.js';

test.setTimeout(90_000);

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

let made: number[] = [];

async function newPage(title: string, kind?: 'variables'): Promise<number> {
  const { id } = await api<{ id: number }>('POST', '/v1/pages', {
    section: 1,
    title,
    ...(kind ? { kind } : {}),
  });
  made.push(id);
  return id;
}

test.afterEach(async () => {
  // The copies placed go with their boxes, which the app deletes itself with their page: left, the
  // next test would read their lines by the same names
  const boxes = (await all()).sections.flatMap(({ brick }) => (brick === undefined ? [] : [brick]));

  if (boxes.length > 0) {
    const { version } = await api<{ version: number }>('GET', '/v1/board');
    await api('POST', `/v1/board/${String(version)}/changes`, {
      changes: boxes.map((id) => ({ op: 'delete', id })),
    });
  }

  for (const id of made.reverse()) {
    await api('DELETE', `/v1/pages/${String(id)}`);
  }

  made = [];
});

interface Line {
  id: number;
  name: string;
  line?: string;
  home?: number;
  section?: number;
  source?: number;
  result?: { text?: string; error?: string };
}
interface Answer {
  variables: Line[];
  sections: { id: number; page: number; title: string; copyOf?: number; brick?: number }[];
  arrows?: { arrow: number; result: { text?: string; error?: string } }[];
  createdSections: number[];
}

const all = (): Promise<Answer> => api<Answer>('GET', '/v1/variables');

// What a line gives, by its whole name: "Cables/machines"
const gives = (name: string) => async (): Promise<string | undefined> => {
  const result = (await all()).variables.find(
    (line) => line.name === name || line.line === name,
  )?.result;
  return result?.error ?? result?.text;
};

async function openBoard(page: Page, id: number): Promise<void> {
  await page.goto(`/?page=${String(id)}&stats`);
  await expect(page.locator('canvas').first()).toBeVisible();
  await page.waitForFunction(() => '__board' in window);
  await expect(page.getByRole('complementary', { name: 'Inspector' })).toBeVisible();
}

async function openLines(page: Page, id: number): Promise<void> {
  await page.goto(`/?page=${String(id)}&stats`);
  await expect(page.getByTestId('variables-page')).toBeVisible();
}

// The whole of the app: Simplified leaves the arrows, the tolerances and the search out
async function advanced(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('applied.mode', 'advanced');
  });
}

const row = (page: Page, name: string): Locator => page.locator(`tr[data-line="${name}"]`);
const cell = (page: Page, name: string, at: number): Locator =>
  row(page, name).getByRole('gridcell').nth(at);
// What its formula gives, beside it
const gave = (page: Page, name: string): Locator => row(page, name).locator('[data-part="result"]');
// A command of a page's or a section's menu
async function menu(page: Page, button: string | RegExp, command: string): Promise<void> {
  await page.getByRole('button', { name: button }).first().click();
  await page.getByRole('menuitem', { name: command, exact: true }).click();
}

async function typeLines(field: Locator, lines: readonly string[]): Promise<void> {
  await field.click();

  for (const line of lines) {
    await field.fill(line);
    await field.press('Enter');
    await expect(field).toHaveValue('');
  }
}

// A cell changed as it is by a person
async function change(target: Locator, text: string): Promise<void> {
  await target.dblclick();
  const field = target.getByRole('combobox');
  await expect(field).toBeFocused();
  await field.fill(text);
  await field.press('Enter');
  await expect(field).toBeHidden();
}

async function at(page: Page, dx: number, dy: number): Promise<{ x: number; y: number }> {
  const box = await page.locator('canvas').first().boundingBox();
  return { x: (box?.x ?? 0) + (box?.width ?? 0) / 2 + dx, y: (box?.y ?? 0) + 260 + dy };
}

// The text of an object, as the page draws it
const drawn = (page: Page, key: string) => (): Promise<string | undefined> =>
  page.evaluate((one) => {
    const board = (
      window as unknown as {
        __board: {
          keyNow: (key: string) => string;
          fieldsOf: (key: string) => { text: string } | undefined;
          arrowOf: (key: string) => { text: string } | undefined;
        };
      }
    ).__board;
    const key = board.keyNow(one);
    return (one.startsWith('a') ? board.arrowOf(key) : board.fieldsOf(key))?.text;
  }, key);

// An arrow drawn from one point to another; its key, once it is saved
async function drawArrow(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
): Promise<string> {
  await page.keyboard.press('a');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  let key = '';
  await expect
    .poll(async () => {
      key = await page.evaluate(() => {
        const { __board: board, __selection: selection } = window as unknown as {
          __board: { arrowIdOf: (key: string) => number | undefined };
          __selection: { selected: Set<string> };
        };
        const [one] = selection.selected;
        const id = one === undefined ? undefined : board.arrowIdOf(one);
        return id === undefined ? '' : `a#${String(id)}`;
      });
      return key;
    })
    .not.toBe('');
  return key;
}

// The calculation of the factory, on a variables page
async function machine(): Promise<{ page: number; section: number }> {
  const page = await newPage('Recipes', 'variables');
  const { createdSections } = await api<Answer>('POST', '/v1/variables', {
    sections: [{ page, title: 'Machine', calculation: true }],
  });
  const section = createdSections[0] ?? 0;
  await api('POST', '/v1/variables', {
    variables: [
      { section, text: 'time = 0.5 s' },
      { section, text: 'makes = 1' },
      { section, text: 'takes = 1', perArrow: true },
      { section, text: 'out = leaving', part: 'input' },
      { section, text: 'machines = ceil(out * time / makes)' },
      { section, text: 'in = out * takes / makes', given: 'arriving', part: 'step' },
    ],
  });
  return { page, section };
}

test('a calculation is made, placed twice, and its arrow carries what one asks of the other', async ({
  page,
}) => {
  await advanced(page);
  const recipes = await newPage('Recipes', 'variables');
  const board = await newPage('Factory');
  await openLines(page, recipes);
  await typeLines(page.getByTestId('add-line').first(), [
    'time = 0.5 s',
    'makes = 1',
    'takes = 1',
    'out = 60 per min',
    'machines = ceil(out * time / makes)',
    'in = out * takes / makes',
  ]);

  // Its section named, then made a calculation
  await menu(page, /^Menu of /, 'Rename');
  await page.getByLabel('Section title').fill('Machine');
  await page.getByLabel('Section title').press('Enter');
  await expect(page.getByRole('heading', { name: 'Machine' })).toBeVisible();
  await menu(page, 'Menu of Machine', 'Make it a calculation');
  await expect(page.getByRole('button', { name: 'Place Machine', exact: true })).toBeVisible();

  // What its lines are: "out" is what leaves, "in" is given to the arrows, "takes" is each arrow's
  await change(cell(page, 'out', 1), '= leaving');
  await cell(page, 'out', 1).click();
  const part = page.getByLabel('What the line is in the calculation');
  await expect(page.getByRole('heading', { name: 'out', exact: true })).toBeVisible();
  await part.selectOption('input');
  await cell(page, 'in', 1).click();
  await expect(page.getByRole('heading', { name: 'in', exact: true })).toBeVisible();
  await part.selectOption('step');
  await page.getByLabel('Given to the arrows').selectOption('arriving');
  await cell(page, 'takes', 1).click();
  await expect(page.getByRole('heading', { name: 'takes', exact: true })).toBeVisible();
  await page.getByRole('switch', { name: 'Each arrow may have its own' }).click();
  await expect(page.getByRole('switch', { name: 'Each arrow may have its own' })).toBeChecked();

  // In hand, then the whiteboard: a press places it
  await page.getByRole('button', { name: 'Place Machine', exact: true }).click();
  await treeName(page, 'Factory').click();
  await expect(page.getByText('Machine in hand')).toBeVisible();
  await page.waitForFunction(
    () => document.querySelector('[data-testid="variables-page"]') === null,
  );
  // The inspector takes its room back, which moves the middle of the board
  await expect(page.getByRole('complementary', { name: 'Inspector' })).toBeVisible();

  for (const dx of [-220, 160]) {
    const { x, y } = await at(page, dx, 0);
    await page.mouse.click(x, y);
    await expect
      .poll(async () => (await all()).sections.filter(({ copyOf }) => copyOf !== undefined).length)
      .toBe(dx < 0 ? 1 : 2);
  }

  await page.keyboard.press('Escape');
  await expect(page.getByText('Machine in hand')).toBeHidden();

  // The second one selected: its name and what it makes
  const [, circuits] = (await all()).sections.filter(({ copyOf }) => copyOf !== undefined);
  const copy = page.getByRole('region', { name: 'This copy' });
  await copy.getByRole('textbox', { name: 'Name' }).fill('Circuits');
  await copy.getByRole('textbox', { name: 'Name' }).press('Enter');
  await expect.poll(gives('Circuits/time')).toBe('0.5 s');
  await copy.getByRole('combobox', { name: 'out' }).fill('= 180 per min');
  await copy.getByRole('combobox', { name: 'out' }).press('Enter');
  await expect.poll(gives('Circuits/machines')).toBe('2');
  await expect.poll(drawn(page, `#${String(circuits?.brick)}`)).toContain('2');

  // The first one on its block, by a double click
  const first = await at(page, -220, 0);
  await page.mouse.dblclick(first.x, first.y);
  const card = page.getByRole('group', { name: 'Calculation' });
  await expect(card).toBeVisible();
  await card.getByRole('textbox', { name: 'Name' }).fill('Cables');
  await card.getByRole('combobox', { name: 'makes' }).fill('2');
  await page.keyboard.press('Enter');
  await expect(card).toBeHidden();
  await expect.poll(gives('Cables/makes')).toBe('2');

  // An arrow from the one to the other: Circuits asks 180 a minute of Cables
  const from = await at(page, -220, 0);
  const to = await at(page, 160, 0);
  const arrow = await drawArrow(page, from, to);
  await expect.poll(drawn(page, arrow)).toContain('180');
  await expect.poll(gives('Cables/machines')).toBe('1');

  // The arrow's own input: each circuit takes three cables
  const own = page.getByRole('region', { name: 'Of this arrow' });
  await own.getByRole('textbox', { name: 'takes' }).fill('3');
  await own.getByRole('textbox', { name: 'takes' }).press('Enter');
  await expect.poll(drawn(page, arrow)).toContain('540');
  await expect.poll(gives('Cables/machines')).toBe('3');
  const aside = await at(page, 0, 250);
  await page.mouse.click(aside.x, aside.y);
  await page.keyboard.press('Control+z');
  await expect.poll(drawn(page, arrow)).toContain('180');
  await page.keyboard.press('Control+y');
  await expect.poll(drawn(page, arrow)).toContain('540');

  // The arrow deleted and given back keeps its own input; all of it read again after a reload
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect.poll(gives('Cables/machines')).toBe('0');
  await page.keyboard.press('Control+y');
  await page.keyboard.press('Control+y');
  await expect.poll(gives('Cables/machines')).toBe('3');
  await openBoard(page, board);
  await expect
    .poll(async () => (await all()).arrows?.map(({ result }) => result.text))
    .toEqual(['540 /min']);

  // Both copied with their arrow, which keeps its own input, once it is there (given back, it has
  // another id); taken back
  const again = (await all()).arrows?.[0]?.arrow ?? 0;
  await expect.poll(drawn(page, `a#${String(again)}`)).toContain('540');
  const { x, y } = await at(page, 0, 250);
  await page.mouse.click(x, y);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await expect
    .poll(async () => (await all()).arrows?.map(({ result }) => result.text))
    .toEqual(['540 /min', '540 /min']);
  await expect.poll(gives('Cables 2/machines')).toBe('3');
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await all()).arrows?.length).toBe(1);

  // The formula changed once changes in both
  await openLines(page, recipes);
  await change(cell(page, 'machines', 1), '= ceil(out * time / makes) * 2');
  await expect.poll(gives('Cables/machines')).toBe('6');
  await expect.poll(gives('Circuits/machines')).toBe('4');
  await expect(page.getByRole('heading', { name: '2 copies' })).toBeVisible();
});

test('a copy on a variables page is a section folded to its inputs and its results', async ({
  page,
}) => {
  const { page: recipes } = await machine();
  await openLines(page, recipes);
  await page.getByRole('heading', { name: 'Machine' }).hover();
  await page.getByRole('button', { name: 'Place Machine', exact: true }).click();
  await page.getByRole('button', { name: 'Place Machine here' }).click();

  const copy = page.locator('.vp-section[data-copy="true"]');
  await expect(copy).toHaveCount(1);
  await expect(copy.locator('tr[data-line]')).toHaveCount(5);
  await expect(copy.locator('tr[data-line="in"]')).toHaveCount(0);
  await expect(copy.getByRole('button', { name: 'a copy of Machine' })).toBeVisible();
  await change(copy.locator('tr[data-line="out"]').getByRole('gridcell').nth(1), '600 per min');
  await expect(copy.locator('tr[data-line="machines"] [data-part="result"]')).toHaveText('5');

  // Its formulas are the calculation's: refused here, in words
  await change(copy.locator('tr[data-line="machines"]').getByRole('gridcell').nth(1), '= 1');
  await expect(page.getByRole('alert')).toContainText('Machine');

  // Placed by one step, undone with its lines
  await page.getByRole('grid').focus();
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(copy).toHaveCount(0);
  await page.keyboard.press('Control+y');
  await expect(copy).toHaveCount(1);
  await openLines(page, recipes);
  await expect(page.locator('.vp-section[data-copy="true"]')).toHaveCount(1);
});

test('"=" typed in the label of an arrow shows what the formula gives', async ({ page }) => {
  const id = await newPage('Labels');
  await api('POST', '/v1/variables', { variables: [{ home: id, text: 'Cables = 540 per min' }] });
  await openBoard(page, id);
  const middle = await at(page, 0, 0);
  const key = await drawArrow(page, await at(page, -200, 0), await at(page, 200, 0));
  await page.mouse.dblclick(middle.x, middle.y);
  await page.keyboard.type('= Cables * 2');
  await page.keyboard.press('Enter');
  await expect.poll(drawn(page, key)).toBe('1080 /min');

  // Opened again, it is the formula that is changed
  await page.mouse.dblclick(middle.x, middle.y);
  await expect(page.getByRole('combobox', { name: 'Value or formula' })).toHaveValue(
    '= Cables * 2',
  );
  await page.keyboard.press('Control+a');
  await page.keyboard.type('by hand');
  await page.keyboard.press('Enter');
  await expect.poll(drawn(page, key)).toBe('by hand');
  await page.keyboard.press('Control+z');
  await expect.poll(drawn(page, key)).toBe('1080 /min');
  await openBoard(page, id);
  await expect.poll(drawn(page, key)).toBe('1080 /min');
});

test('three tubes side by side: a value a case, each formula in every one', async ({ page }) => {
  const id = await newPage('Tubes', 'variables');
  await openLines(page, id);
  await typeLines(page.getByTestId('add-line').first(), [
    'L = 200 mm',
    'D = 8 mm',
    'ratio = L / D',
    'ratio < 22',
  ]);
  await menu(page, 'Page menu', 'Compare cases');
  // A line's section: those beside it have the same columns
  const heads = page.getByRole('region', { name: 'Constants' }).getByRole('columnheader');
  await expect(heads).toHaveText(['Name', 'Case 1', 'Case 2', 'Note']);
  await page.getByRole('button', { name: 'Add a case' }).click();
  await expect(heads).toHaveCount(5);

  // Named by a double click
  const bar = page.getByRole('group', { name: 'Cases' });
  await bar.getByRole('button', { name: 'Case 2', exact: true }).dblclick();
  await page.getByLabel('Case name').fill('Strong');
  await page.getByLabel('Case name').press('Enter');
  await expect(heads.filter({ hasText: 'Strong' })).toBeVisible();

  await change(cell(page, 'D', 2), '10');
  await expect(cell(page, 'ratio', 1)).toHaveText('25');
  await expect(cell(page, 'ratio', 2)).toHaveText('20');
  await expect(cell(page, 'ratio', 3)).toHaveText('25');
  await expect(cell(page, 'Check', 1)).toHaveText('False');
  await expect(cell(page, 'Check', 2)).toHaveText('True');

  // A press on a case: the rest of the project reads it
  await expect.poll(gives('ratio')).toBe('25');
  await bar.getByRole('button', { name: 'Strong', exact: true }).click();
  await expect.poll(gives('ratio')).toBe('20');
  await openLines(page, id);
  await expect(bar.getByRole('button', { name: 'Strong', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(cell(page, 'D', 2)).toContainText('10');

  // One whose values are its own is deleted at the second press, and given back
  const gone = bar.getByRole('button', { name: /Strong/ }).last();
  await gone.click();
  await expect(heads).toHaveCount(5);
  await gone.click();
  await expect(heads).toHaveCount(4);
  await page.getByRole('grid').focus();
  await page.keyboard.press('Control+z');
  await expect(heads).toHaveCount(5);
  await expect.poll(gives('ratio')).toBe('20');
});

test('a tolerance gives a range and a test its answer, and a value is found and used', async ({
  page,
}) => {
  await advanced(page);
  const id = await newPage('Filter', 'variables');
  await openLines(page, id);
  await typeLines(page.getByTestId('add-line').first(), [
    'R = 10 kΩ',
    'C = 10 nF',
    'tau = R * C',
    'tau < 101 us',
  ]);
  await cell(page, 'C', 1).click();
  await expect(page.getByRole('heading', { name: 'C', exact: true })).toBeVisible();
  // What is seldom used is under one closed line
  await page.getByRole('button', { name: 'More', exact: true }).click();
  const off = page.getByLabel('± off by');
  await off.fill('5 %');
  await off.press('Enter');
  await expect(cell(page, 'C', 1)).toContainText('± 5 %');
  await expect(gave(page, 'tau')).toContainText('from 95 to 105');
  await expect(gave(page, 'Check')).toHaveText('False at worst');

  await cell(page, 'tau', 1).click();
  const find = page.getByRole('region', { name: 'Find a value' });
  await expect(find).toBeVisible();
  await find.getByLabel('What tau is to be').fill('160 us');
  await find.getByLabel('The value changed').selectOption({ label: 'C' });
  await find.getByRole('button', { name: 'Find' }).click();
  await expect(find).toContainText('C = 16 nF');
  await expect(find).toContainText('Nearest part sold: 15 nF');
  await expect.poll(gives('C')).toBe('10 nF');
  await find.getByRole('button', { name: 'Use 15 nF' }).click();
  await expect.poll(gives('C')).toBe('15 nF');
  await page.getByRole('grid').focus();
  await page.keyboard.press('Control+z');
  await expect.poll(gives('C')).toBe('10 nF');
  await openLines(page, id);
  await expect(cell(page, 'C', 1)).toContainText('± 5 %');
});
