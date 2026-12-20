// The project's variables and the colours always in sight, as a person uses them
// (docs/specs/variables-and-prefabs.md, step 2, use cases 1, 2 and 7), with the real mouse and
// keyboard, on a page of the test's own, each read again after a reload:
// - a brand's colour changes: the page's Colours section lists the variable with its count; its
//   picker given another colour, every box drawn in it turns, no brick written;
// - a screen recoloured: the selection's colours listed; its orange dragged to a red in the picker,
//   the boxes follow while it is dragged, kept once it is let go, one step undone with Ctrl+Z;
// - a dark page: Dark set in the page's panel, what uses a variable is drawn in its dark value;
// - the pipette takes a variable, not its value (step 1, item 8): the one of the object pressed, even
//   where another has the same value, and the one a swatch of the interface stands for, on a Dark
//   page too; what took it then follows it.
// Each test deletes the page it made with its bricks and the variables it made.
import { INSIDE_ORIGIN, insideOrigin } from '@applied/contracts/brick';
import { expect, test, type Page } from '@playwright/test';
import { E2E } from '../servers.js';
import { boardFrame, distance, pixelsOf, query, rgb, savedChanges } from '../support/board-view.js';
import { inspector, section } from '../support/inspector.js';
import { readStats } from '../support/stats.js';
import { onScreen, type Hooks, type Place } from '../support/test-bricks.js';

test.setTimeout(60_000);

const TITLE = 'Variables';
const VIOLET = 0x7c3aed;
const GREEN = 0x16a34a;
const ORANGE = 0xf97316;
const NIGHT = 0x1e1b4b;
// A colour drawn on the canvas, within the smoothing of its edges and the screen's rounding
const NEAR = 12;

// The API's answer to a request of the test's
async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${E2E.apiUrl}${path}`, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  expect(response.ok, `${method} ${path}`).toBe(true);
  return (await response.json()) as T;
}

interface Listed {
  version: number;
  notebook: { pages: { id: number; region: number; dark?: boolean }[] };
  variables?: { id: number; name: string; colour?: number }[];
}

// Three boxes of 300 px side by side on a page, filled with a paint, or with one each
async function boxes(region: number, fill: number | string | (number | string)[]): Promise<void> {
  const { version } = await api<Listed>('GET', '/v1/board');
  const { x, y } = insideOrigin(region);
  const changes = [0, 1, 2].map((at) => ({
    op: 'create',
    ref: `v${String(at)}`,
    brick: {
      x: x + 400 + at * 320,
      y: y + 400,
      width: 300,
      height: 300,
      fill: Array.isArray(fill) ? fill[at] : fill,
      border: 0,
      dashed: false,
      text: '',
      textSize: 1,
      shape: 0,
      handSized: false,
      color: 0,
      align: 0,
      points: '',
    },
  }));
  await api('POST', `/v1/board/${String(version)}/changes`, { changes });
}

// A page of the test's own, made through the API (opened once its bricks are drawn)
async function makeOwn(): Promise<{ id: number; region: number }> {
  return api<{ id: number; region: number }>('POST', '/v1/pages', { section: 1, title: TITLE });
}

async function open(page: Page, id: number): Promise<void> {
  await page.goto(`/?page=${String(id)}&stats`);
  await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);
  await section(page, 'Background');
}

// The colour in the middle of the board's frame: the middle box's
async function middle(page: Page): Promise<number[]> {
  const frame = await boardFrame(page);
  const pixel = await pixelsOf(page, {
    x: Math.round(frame.x + frame.width / 2) - 5,
    y: Math.round(frame.y + frame.height / 2) - 5,
    width: 10,
    height: 10,
  });
  return pixel(5, 5);
}

const near = (colour: number[], wanted: number): boolean => distance(colour, rgb(wanted)) <= NEAR;

async function reset(): Promise<void> {
  const { version, notebook, variables = [] } = await api<Listed>('GET', '/v1/board');

  for (const entry of notebook.pages) {
    if (entry.region === 0) {
      await api('PATCH', `/v1/pages/${String(entry.id)}`, { dark: false });
    } else {
      await api('DELETE', `/v1/pages/${String(entry.id)}`);
    }
  }

  const drawn = await query<{ id: number }>('SELECT id FROM brick WHERE x >= ?1', [INSIDE_ORIGIN]);

  if (drawn.length > 0) {
    await api('POST', `/v1/board/${String(version)}/changes`, {
      changes: drawn.map(({ id }) => ({ op: 'delete', id })),
    });
  }

  if (variables.length > 0) {
    await api('POST', '/v1/variables', { delete: variables.map((variable) => variable.id) });
  }
}

test.beforeEach(reset);
test.afterEach(reset);

test('changes a brand’s colour everywhere it is used, kept after a reload', async ({ page }) => {
  const { id, region } = await makeOwn();
  const made = await api<{ variables: { name: string; colour: number }[] }>(
    'POST',
    '/v1/variables',
    { variables: [{ name: 'Brand', kind: 'colour', value: '#7C3AED' }] },
  );
  const brand = made.variables.find((variable) => variable.name === 'Brand');
  expect(brand).toBeDefined();
  await boxes(region, brand?.colour ?? 0);
  await open(page, id);
  await expect.poll(async () => near(await middle(page), VIOLET)).toBe(true);

  // The page's Colours: the variable first, used three times
  const colours = await section(page, 'Colours');
  await colours.getByRole('button', { name: 'Brand, used 3 times' }).click();
  const hex = inspector(page).getByRole('textbox', { name: 'Hex' });
  await hex.fill('#16A34A');
  await hex.press('Enter');
  await expect.poll(async () => near(await middle(page), GREEN)).toBe(true);

  // No brick written: their paint is the variable's colour, whose value changed
  const fills = await query<{ fill: number; rgba: number }>(
    'SELECT brick.fill AS fill, colour.rgba AS rgba FROM brick JOIN colour ON colour.id = brick.fill WHERE x >= ?1',
    [insideOrigin(region).x],
  );
  expect(fills).toHaveLength(3);
  expect(fills.every((brick) => brick.fill === brand?.colour && brick.rgba === 0x16a34aff)).toBe(
    true,
  );

  await open(page, id);
  await expect.poll(async () => near(await middle(page), GREEN)).toBe(true);
});

test('undoes a variable’s new colour with the keyboard still in the picker, and redoes it', async ({
  page,
}) => {
  const { id, region } = await makeOwn();
  const made = await api<{ variables: { name: string; colour: number }[] }>(
    'POST',
    '/v1/variables',
    { variables: [{ name: 'Brand', kind: 'colour', value: '#7C3AED' }] },
  );
  const brand = made.variables.find((variable) => variable.name === 'Brand');
  await boxes(region, brand?.colour ?? 0);
  await open(page, id);
  await expect.poll(async () => near(await middle(page), VIOLET)).toBe(true);

  const colours = await section(page, 'Colours');
  await colours.getByRole('button', { name: 'Brand, used 3 times' }).click();
  const hex = inspector(page).getByRole('textbox', { name: 'Hex' });
  await hex.fill('#16A34A');
  await hex.press('Enter');
  await expect.poll(async () => near(await middle(page), GREEN)).toBe(true);

  // The keyboard is still in the field: its text is applied, so the undo is the board's
  await expect(hex).toBeFocused();
  await page.keyboard.press('Control+z');
  await expect.poll(async () => near(await middle(page), VIOLET)).toBe(true);
  await page.keyboard.press('Control+y');
  await expect.poll(async () => near(await middle(page), GREEN)).toBe(true);

  // Dragged in the picker's square, the keyboard left where the drag put it
  const square = inspector(page).getByRole('slider', { name: 'Saturation and brightness' });
  const box = await square.boundingBox();
  const { x, y, width, height } = box ?? { x: 0, y: 0, width: 0, height: 0 };
  const value = async (): Promise<number | undefined> =>
    (
      await query<{ rgba: number }>('SELECT rgba FROM colour WHERE id = ?1', [brand?.colour ?? 0])
    )[0]?.rgba;
  await page.mouse.move(x + width * 0.5, y + height * 0.5);
  await page.mouse.down();
  await page.mouse.move(x + width * 0.1, y + height * 0.1, { steps: 4 });
  await page.mouse.up();
  await expect.poll(value).not.toBe(0x16a34aff);
  await page.keyboard.press('Control+z');
  await expect.poll(value).toBe(0x16a34aff);
  await expect.poll(async () => near(await middle(page), GREEN)).toBe(true);

  // While a text is being typed, the undo is the field's: the board keeps its colour
  await hex.fill('#00');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(500);
  expect(near(await middle(page), GREEN)).toBe(true);
});

test('recolours a selection live while its picker is dragged, in one step', async ({ page }) => {
  const { id, region } = await makeOwn();
  await boxes(region, '#F97316');
  await open(page, id);
  await expect.poll(async () => near(await middle(page), ORANGE)).toBe(true);

  // All selected: the orange is the selection's colour, held by its three boxes
  await page.locator('canvas').focus();
  await page.keyboard.press('Control+a');
  const colours = await section(page, 'Colours');
  await colours.getByRole('button', { name: 'F97316, used 3 times' }).click();

  // Dragged in the picker's square to a deep red: the boxes follow before it is let go
  const square = inspector(page).getByRole('slider', { name: 'Saturation and brightness' });
  const box = await square.boundingBox();
  expect(box).not.toBeNull();
  const { x, y, width, height } = box ?? { x: 0, y: 0, width: 0, height: 0 };
  await page.mouse.move(x + width * 0.9, y + height * 0.1);
  await page.mouse.down();
  await page.mouse.move(x + width * 0.95, y + height * 0.3, { steps: 4 });
  await expect.poll(async () => near(await middle(page), ORANGE)).toBe(false);
  await page.mouse.up();
  await savedChanges(page);

  // Kept as drawn once let go: the colour of the square's last point
  const stored = (): Promise<{ rgba: number }[]> =>
    query<{ rgba: number }>(
      'SELECT DISTINCT colour.rgba AS rgba FROM brick JOIN colour ON colour.id = brick.fill WHERE x >= ?1',
      [insideOrigin(region).x],
    );
  // The drag's own colour, nearly clear, is held until the one let go is numbered: waited for
  await expect.poll(async () => (await stored()).map((one) => one.rgba & 0xff)).toEqual([0xff]);
  const kept = await stored();
  expect(kept[0]?.rgba).not.toBe(0xf97316ff);
  const final = rgb((kept[0]?.rgba ?? 0) >>> 8);
  await expect.poll(async () => distance(await middle(page), final) <= NEAR).toBe(true);

  // One step: Ctrl+Z gives the orange back
  await page.keyboard.press('Escape');
  await page.locator('canvas').focus();
  await page.keyboard.press('Control+z');
  await savedChanges(page);
  await expect.poll(async () => (await stored()).map((one) => one.rgba)).toEqual([0xf97316ff]);

  await open(page, id);
  await expect.poll(async () => near(await middle(page), ORANGE)).toBe(true);
});

test('draws a dark page in its variables’ dark values, kept after a reload', async ({ page }) => {
  const { id, region } = await makeOwn();
  const made = await api<{ variables: { name: string; colour: number }[] }>(
    'POST',
    '/v1/variables',
    { variables: [{ name: 'Surface', kind: 'colour', value: '#7C3AED', dark: '#1E1B4B' }] },
  );
  const surface = made.variables.find((variable) => variable.name === 'Surface');
  await boxes(region, surface?.colour ?? 0);
  await open(page, id);
  await expect.poll(async () => near(await middle(page), VIOLET)).toBe(true);

  await (await section(page, 'Background')).getByRole('switch', { name: 'Dark' }).click();
  await expect.poll(async () => near(await middle(page), NIGHT)).toBe(true);
  await expect
    .poll(async () => {
      const { notebook } = await api<Listed>('GET', '/v1/board');
      return notebook.pages.find((entry) => entry.id === id)?.dark;
    })
    .toBe(true);

  await open(page, id);
  await expect.poll(async () => near(await middle(page), NIGHT)).toBe(true);
});

// The middle of one of the page's boxes on the screen
async function boxAt(page: Page, region: number, at: number): Promise<Place> {
  const { x, y } = insideOrigin(region);
  const screen = { view: await readStats(page), size: await boardFrame(page) };
  return onScreen(screen, x + 400 + at * 320 + 150, y + 550);
}

// The paints of the page's boxes as saved, from the left
async function fillsOf(region: number): Promise<number[]> {
  const rows = await query<{ fill: number }>('SELECT fill FROM brick WHERE x >= ?1 ORDER BY x', [
    insideOrigin(region).x,
  ]);
  return rows.map((row) => row.fill);
}

// Two variables of the same value, and one with a dark value
async function threeVariables(): Promise<Map<string, number>> {
  const made = await api<{ variables: { name: string; colour: number }[] }>(
    'POST',
    '/v1/variables',
    {
      variables: [
        { name: 'Brand', kind: 'colour', value: '#7C3AED' },
        { name: 'Accent', kind: 'colour', value: '#7C3AED' },
        { name: 'Surface', kind: 'colour', value: '#F97316', dark: '#1E1B4B' },
      ],
    },
  );
  return new Map(made.variables.map(({ name, colour }) => [name, colour]));
}

// The middle box selected, the picker of its fill opened and its pipette pressed
async function pipette(page: Page, region: number): Promise<void> {
  const middleBox = await boxAt(page, region, 1);
  await page.mouse.click(middleBox.x, middleBox.y);
  const card = inspector(page);
  await card.getByRole('button', { name: /^Fill: [0-9A-F]{6}, choose a colour$/u }).click();
  await card.getByRole('button', { name: 'Any fill' }).click();
  await card.getByRole('button', { name: 'Pick a colour in the window' }).click();
}

test('takes the variable of the object under the pipette, then follows it', async ({ page }) => {
  const { id, region } = await makeOwn();
  const colours = await threeVariables();
  const accent = colours.get('Accent') ?? 0;
  await boxes(region, [accent, 3, '#16A34A']);
  // Tall enough for the whole picker, whatever number of colours the board holds by now
  await page.setViewportSize({ width: 1680, height: 1400 });
  await open(page, id);
  await page.addStyleTag({ content: '.stats { pointer-events: none; opacity: 0; }' });

  // Accent's box pressed: Accent, though Brand is first and has the same value
  await pipette(page, region);
  const left = await boxAt(page, region, 0);
  await page.mouse.move(left.x, left.y);
  await expect(page.getByTestId('pipette-preview')).toHaveText('Accent');
  await page.mouse.click(left.x, left.y);
  await expect(page.getByTestId('pipette-layer')).toHaveCount(0);
  await savedChanges(page);
  expect((await fillsOf(region))[1]).toBe(accent);

  // The picker stays open on what was taken, until Escape
  await expect(inspector(page).getByRole('group', { name: 'Fill picker' })).toBeVisible();

  // Linked: Accent changed, the box that took it turns
  const listed = await api<Listed>('GET', '/v1/board');
  const variable = listed.variables?.find((one) => one.name === 'Accent');
  await api('POST', '/v1/variables', { variables: [{ id: variable?.id, value: '#16A34A' }] });
  await expect.poll(async () => near(await middle(page), GREEN)).toBe(true);

  // From the selection's Colours: its colour takes the variable's place too
  await page.keyboard.press('Escape');
  const right = await boxAt(page, region, 2);
  await page.mouse.click(right.x, right.y);
  const used = await section(page, 'Colours');
  await used.getByRole('button', { name: /^16A34A, used/u }).click();
  await inspector(page).getByRole('button', { name: 'Pick a colour in the window' }).click();
  await page.mouse.click(left.x, left.y);
  await savedChanges(page);
  expect(await fillsOf(region)).toEqual([accent, accent, accent]);

  // A swatch of the picker, which lies over the board: it is what is seen, not the board under it
  await page.keyboard.press('Escape');
  await page.locator('canvas').focus();
  await page.keyboard.press('Escape');
  await pipette(page, region);
  const swatch = await inspector(page)
    .getByRole('button', { name: 'Fill Surface', exact: true })
    .boundingBox();
  const host = await boardFrame(page);
  expect(swatch).not.toBeNull();
  const { x, y, width, height } = swatch ?? { x: 0, y: 0, width: 0, height: 0 };
  expect(x + width).toBeLessThan(host.x + host.width);
  expect(y).toBeGreaterThan(host.y);
  await page.mouse.click(x + width / 2, y + height / 2);
  await savedChanges(page);
  expect((await fillsOf(region))[1]).toBe(colours.get('Surface'));
});

test('takes a variable with the pipette on a dark page, by what is seen there', async ({
  page,
}) => {
  const { id, region } = await makeOwn();
  const colours = await threeVariables();
  await boxes(region, [colours.get('Surface') ?? 0, 3, '#1E1B4B']);
  await api('PATCH', `/v1/pages/${String(id)}`, { dark: true });
  await open(page, id);
  await page.addStyleTag({ content: '.stats { pointer-events: none; opacity: 0; }' });

  // A plain box of the colour Surface is drawn in on this page: Surface, known by its dark value
  await pipette(page, region);
  const right = await boxAt(page, region, 2);
  // Clear of the picker, which lies over the box's top right
  await page.mouse.move(right.x - 130, right.y + 120);
  await expect(page.getByTestId('pipette-preview')).toHaveText('Surface');
  await page.mouse.click(right.x - 130, right.y + 120);
  await savedChanges(page);
  expect((await fillsOf(region))[1]).toBe(colours.get('Surface'));
  await expect.poll(async () => near(await middle(page), NIGHT)).toBe(true);
});
