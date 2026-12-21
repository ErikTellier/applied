// The board's engine asleep under a variables page (docs/specs/variables-pages.md, "No engine on
// this page"), as a person goes from a whiteboard to a variables page and back in the same window:
// - while the variables page shows, the board draws no frame, even as the board changes;
// - a colour line the boxes follow changed meanwhile, and a box recoloured by an agent, are drawn at
//   the first frame once the whiteboard shows again, with its view and its selection as they were.
// The test deletes the pages, bricks and variables it made.
import { INSIDE_ORIGIN, insideOrigin } from '@applied/contracts/brick';
import { expect, test, type Page } from '../support/test.js';
import { E2E } from '../servers.js';
import { boardFrame, distance, pixelsOf, query, rgb } from '../support/board-view.js';
import { section } from '../support/inspector.js';
import { readStats } from '../support/stats.js';
import { colourAt, onScreen, type Hooks } from '../support/test-bricks.js';
import { openPage } from '../support/tree.js';

test.setTimeout(60_000);

const VIOLET = 0x7c3aed;
const GREEN = 0x16a34a;
const ORANGE = 0xf97316;
// A colour drawn on the canvas, within the smoothing of its edges and the screen's rounding
const NEAR = 12;
// Longer than the poll (SYNC_EVERY_MS, 2 s): what the board learns meanwhile asks for frames
const ASLEEP_MS = 2_500;
// What a screenshot of the board may take under a full run's load
const SLOW_MS = 15_000;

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
  notebook: { pages: { id: number; region: number }[] };
  variables?: { id: number; name: string; colour?: number }[];
}

const described = (): Promise<Listed> => api<Listed>('GET', '/v1/board');

async function reset(): Promise<void> {
  const { version, notebook, variables = [] } = await described();

  for (const entry of notebook.pages.filter((candidate) => candidate.region !== 0)) {
    await api('DELETE', `/v1/pages/${String(entry.id)}`);
  }

  const drawn = await query<{ id: number }>('SELECT id FROM brick WHERE x >= ?1', [INSIDE_ORIGIN]);

  if (drawn.length > 0) {
    await api('POST', `/v1/board/${String(version)}/changes`, {
      changes: drawn.map(({ id }) => ({ op: 'delete', id })),
    });
  }

  const left = (await described()).variables ?? variables;

  if (left.length > 0) {
    await api('POST', '/v1/variables', { delete: left.map((variable) => variable.id) });
  }
}

test.beforeEach(reset);
test.afterEach(reset);

// Three boxes of 300 side by side on a page, filled with a paint
async function boxes(region: number, fill: number): Promise<void> {
  const { version } = await described();
  const { x, y } = insideOrigin(region);
  const changes = [0, 1, 2].map((at) => ({
    op: 'create',
    ref: `v${String(at)}`,
    brick: {
      x: x + 400 + at * 320,
      y: y + 400,
      width: 300,
      height: 300,
      fill,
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

// The board's frames drawn, and whether it sleeps, as the stats overlay says (every 250 ms)
async function boardFrames(page: Page): Promise<{ frames: number; asleep: boolean }> {
  const row = page.locator('[data-stat="board-frames"]');
  return {
    frames: Number(await row.getAttribute('data-value')),
    asleep: (await row.getAttribute('data-asleep')) === '1',
  };
}

const near = (colour: number[], wanted: number): boolean => distance(colour, rgb(wanted)) <= NEAR;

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

// The change reaches the board as a live brick, or in its chunk when the server bakes it before the
// board's poll: either may come first, and both are drawn at the wake
test('sleeps under a variables page, and draws what changed meanwhile at its first frame', async ({
  page,
}) => {
  // A whiteboard whose boxes follow the colour line Brand/Main of a variables page
  const board = await api<{ id: number; region: number }>('POST', '/v1/pages', {
    section: 1,
    title: 'Screens',
  });
  const tokens = await api<{ id: number }>('POST', '/v1/pages', {
    section: 1,
    title: 'Tokens',
    kind: 'variables',
  });
  const made = await api<{ variables: { id: number; name: string; colour: number }[] }>(
    'POST',
    '/v1/variables',
    { variables: [{ home: tokens.id, name: 'Brand/Main', kind: 'colour', value: '#7C3AED' }] },
  );
  const brand = made.variables.find((variable) => variable.name.endsWith('Main'));
  expect(brand).toBeDefined();
  await boxes(board.region, brand?.colour ?? 0);
  const [left] = await query<{ id: number }>('SELECT id FROM brick WHERE x >= ?1 ORDER BY x', [
    insideOrigin(board.region).x,
  ]);
  expect(left).toBeDefined();

  await page.goto(`/?page=${String(board.id)}&stats`);
  await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);
  await section(page, 'Background');
  await expect.poll(async () => near(await middle(page), VIOLET), { timeout: SLOW_MS }).toBe(true);

  // The middle box selected, the view noted
  const frame = await boardFrame(page);
  await page.mouse.click(frame.x + frame.width / 2, frame.y + frame.height / 2);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Hooks).__selection?.selected.size))
    .toBe(1);
  const screen = { view: await readStats(page), size: frame };
  const leftAt = onScreen(
    screen,
    insideOrigin(board.region).x + 550,
    insideOrigin(board.region).y + 550,
  );
  expect(near(await colourAt(page, leftAt), VIOLET)).toBe(true);

  // The variables page shown: the engine falls asleep, no frame drawn
  await openPage(page, 'Tokens');
  await expect(page.getByTestId('variables-page')).toBeVisible();
  await expect.poll(async () => (await boardFrames(page)).asleep).toBe(true);
  const before = (await boardFrames(page)).frames;

  // Meanwhile the line changes, and an agent recolours the left box: the board learns both by its
  // poll, and still draws nothing
  const chunksAsked: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/chunks/')) {
      chunksAsked.push(request.url());
    }
  });
  await api('POST', '/v1/variables', { variables: [{ id: brand?.id, value: '#16A34A' }] });
  const { version } = await described();
  await api('POST', `/v1/board/${String(version)}/changes`, {
    changes: [{ op: 'update', id: left?.id, fields: { fill: '#F97316' } }],
  });
  // Baked by the server, then loaded by the page: once, however many polls go by before the wake
  await expect
    .poll(async () => (await api<{ live: unknown[] }>('GET', '/v1/board')).live.length, {
      timeout: 20_000,
    })
    .toBe(0);
  await expect.poll(() => chunksAsked.length, { timeout: 10_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(2 * ASLEEP_MS);
  expect(chunksAsked, 'each chunk asked for once a revision').toEqual([...new Set(chunksAsked)]);
  expect(await boardFrames(page)).toEqual({ frames: before, asleep: true });

  // The whiteboard shown again: at its first frame, the boxes in the line's new colour and the
  // left one in the agent's, the view and the selection as they were
  await openPage(page, 'Screens');
  await expect
    .poll(async () => (await boardFrames(page)).frames, { timeout: SLOW_MS })
    .toBeGreaterThan(before);
  expect((await boardFrames(page)).asleep).toBe(false);
  expect(near(await middle(page), GREEN)).toBe(true);
  expect(near(await colourAt(page, leftAt), ORANGE)).toBe(true);
  const after = await readStats(page);
  expect([after.centerX, after.centerY, after.scale]).toEqual([
    screen.view.centerX,
    screen.view.centerY,
    screen.view.scale,
  ]);
  expect(await page.evaluate(() => (window as unknown as Hooks).__selection?.selected.size)).toBe(
    1,
  );
});
