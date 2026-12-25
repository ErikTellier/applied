// The bar above a drawn screen (docs/specs/one-simple-app.md, items 14 to 19), with the real mouse: a
// screen played in its own box, started again, on the whole display and back; its five files, each read
// for its size and its content, the page that plays opened from the disk with no network. The tests
// work left of the board, where it is empty, and delete what they made.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { inflateSync } from 'node:zlib';
import { BRICK_FILLS, SHAPE_FRAME } from '@applied/contracts/brick';
import { expect, test, type Page } from '../support/test.js';
import { boardFrame, distance, query, rgb, TOLERANCE, viewAt } from '../support/board-view.js';
import { playPress, playShown, playShows } from '../support/play.js';
import { brick, colourAt, create, emptyCorner, onScreen, remove } from '../support/test-bricks.js';
import { E2E } from '../servers.js';

const PHONE = { width: 390, height: 844 };
const TEST_MS = 90_000;
const HOME_FILL = 5;
const NEXT_FILL = 6;

interface Made {
  ids: Map<string, number>;
  home: { x: number; y: number };
  id: (text: string) => number | undefined;
}

// Two phones side by side, the first's button leading to the second and the second's back
async function twoScreens(page: Page, name: string): Promise<Made> {
  const home = await emptyCorner();
  const phone = (x: number, text: string, fill: number): ReturnType<typeof brick> => ({
    ...brick(x, home.y, PHONE.width, PHONE.height, text, SHAPE_FRAME),
    fill,
    clip: true,
    parent: null,
  });
  const button = (x: number, text: string, parent: string): ReturnType<typeof brick> => ({
    ...brick(x + 95, home.y + 400, 200, 56, text),
    fill: 0,
    parent,
  });
  const ids = await create(page, [
    phone(home.x, `${name} home`, HOME_FILL),
    button(home.x, `${name} go`, 'test-0'),
    phone(home.x + 600, `${name} next`, NEXT_FILL),
    button(home.x + 600, `${name} back`, 'test-2'),
  ]);
  const id = (text: string): number | undefined => ids.get(`${name} ${text}`);

  for (const [from, press] of [
    ['go', { action: 'screen', target: id('next') }],
    ['back', { action: 'back' }],
  ] as const) {
    const answer = await fetch(`${E2E.apiUrl}/v1/bricks/${String(id(from))}/links`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ press }),
    });
    expect(answer.status).toBe(200);
  }

  return { ids, home, id };
}

const isFill = (colour: readonly number[], fill: number): boolean =>
  distance([...colour], rgb(BRICK_FILLS[fill] ?? 0)) <= TOLERANCE;

// A PNG's sides, from its first chunk
function sides(png: Uint8Array): [number, number] {
  expect(Buffer.from(png.subarray(1, 4)).toString()).toBe('PNG');
  const view = new DataView(png.buffer, png.byteOffset);
  return [view.getUint32(16), view.getUint32(20)];
}

test('plays in its own box, starts again, fills the display and comes back', async ({ page }) => {
  test.setTimeout(TEST_MS);
  const { ids, home, id } = await twoScreens(page, 'Bar');
  const layer = page.locator('canvas.play-layer');
  const shows = async (name: string): Promise<void> => {
    await expect.poll(() => playShows(page, id(name))).toBe(true);
  };
  const version = async (): Promise<unknown> =>
    ((await (await fetch(`${E2E.apiUrl}/v1/board`)).json()) as { version: unknown }).version;

  try {
    // Both screens' tops in sight
    const screen = await viewAt(page, home.x + 300, home.y + 300);
    const bar = page.getByRole('toolbar', { name: 'Bar home', exact: true });
    const other = page.getByRole('toolbar', { name: 'Bar next', exact: true });
    const before = await version();
    const corner = onScreen(screen, home.x, home.y);
    const above = await bar.boundingBox();
    expect(Math.abs((above?.x ?? 0) - corner.x)).toBeLessThan(2);
    expect((above?.y ?? 0) + (above?.height ?? 0)).toBeLessThanOrEqual(corner.y);

    // At rest its Play alone; the rest under the pointer
    await page.mouse.move(corner.x + 490, corner.y + 200);
    await expect(bar.getByRole('button')).toHaveCount(1);
    await page.mouse.move(corner.x + 40, corner.y + 200);
    await expect(bar.getByRole('button', { name: 'Full screen' })).toBeVisible();
    await expect(bar.getByRole('button', { name: 'Start again' })).toHaveCount(0);

    // In its own box, the screen beside it as it is
    await bar.getByRole('button', { name: /^Play here/ }).click();
    await shows('home');
    await playPress(page, home.x + 195, home.y + 428);
    await shows('next');
    const inside = { x: corner.x + 30, y: corner.y + 200 };
    expect(isFill(await colourAt(page, inside), NEXT_FILL)).toBe(true);
    const box = await layer.boundingBox();
    expect(Math.abs((box?.x ?? 0) - corner.x)).toBeLessThan(2);
    expect(Math.abs((box?.width ?? 0) - PHONE.width)).toBeLessThan(2);
    await expect(other).toBeVisible();

    // Start again, there now that something was pressed
    await bar.getByRole('button', { name: 'Start again' }).click();
    await shows('home');
    await expect(bar.getByRole('button', { name: 'Start again' })).toHaveCount(0);
    await playPress(page, home.x + 195, home.y + 428);
    await shows('next');

    // The whole display, at the same place; Escape comes back to the board, still playing
    await bar.getByRole('button', { name: 'Full screen' }).click();
    await expect(page.locator('.play-full canvas.play-layer')).toBeVisible();
    await shows('next');
    const { height } = await page.evaluate(() => ({ height: window.innerHeight }));
    await expect
      .poll(async () => ((await playShown(page))?.scale ?? 0) * PHONE.height)
      .toBeGreaterThan(height - 2);
    await playPress(page, home.x + 600 + 195, home.y + 428);
    await shows('home');
    await page.keyboard.press('Escape');
    await expect(page.locator('.play-full')).toHaveCount(0);
    await expect(layer).toBeVisible();
    await shows('home');

    // A press outside puts the drawing back; nothing was saved
    await page.mouse.click(corner.x + 490, corner.y + 200);
    await expect(layer).toHaveCount(0);
    expect(isFill(await colourAt(page, inside), HOME_FILL)).toBe(true);
    expect(await version()).toEqual(before);
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('gives its picture, a page to print, a page that plays and every screen', async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(TEST_MS);
  const { ids, home, id } = await twoScreens(page, 'File');
  const bar = page.getByRole('toolbar', { name: 'File home', exact: true });

  try {
    const screen = await viewAt(page, home.x + 300, home.y + 300);
    const over = onScreen(screen, home.x + 40, home.y + 200);
    const get = async (item: string): Promise<{ name: string; path: string; bytes: Buffer }> => {
      await page.mouse.move(over.x, over.y);
      await bar.getByRole('button', { name: 'Download' }).click();
      const coming = page.waitForEvent('download');
      await page.getByRole('menuitem', { name: item, exact: true }).click();
      const download = await coming;
      const name = download.suggestedFilename();
      const path = testInfo.outputPath(name);
      await download.saveAs(path);
      return { name, path, bytes: await readFile(path) };
    };

    const once = await get('Picture');
    expect(once.name).toBe('file-home.png');
    expect(sides(once.bytes)).toEqual([PHONE.width, PHONE.height]);
    const twice = await get('Picture, twice as sharp');
    expect(twice.name).toBe('file-home@2x.png');
    expect(sides(twice.bytes)).toEqual([PHONE.width * 2, PHONE.height * 2]);
    // The board's own colours: the screen's fill, and the button's
    const colours = await page.evaluate(
      async (data) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = [image.width, image.height];
        const context = canvas.getContext('2d');
        context?.drawImage(image, 0, 0);
        return [
          [60, 400],
          [210, 830],
        ].map(([x = 0, y = 0]) => [...(context?.getImageData(x, y, 1, 1).data ?? [])].slice(0, 3));
      },
      twice.bytes.toString('base64'),
    );
    expect(isFill(colours[0] ?? [], HOME_FILL)).toBe(true);
    expect(isFill(colours[1] ?? [], 0)).toBe(true);

    const pdf = await get('Page to print');
    const written = pdf.bytes.toString('latin1');
    expect(pdf.name).toBe('file-home.pdf');
    expect(written.startsWith('%PDF-1.')).toBe(true);
    expect(written).toContain('/MediaBox [0 0 292.5 633]');
    const length = Number(/\/FlateDecode \/Length (\d+)/.exec(written)?.[1]);
    const from = written.lastIndexOf('stream\n', written.lastIndexOf('endstream') - 1) + 7;
    const pixels = inflateSync(pdf.bytes.subarray(from, from + length));
    expect(pixels.length).toBe(PHONE.width * 2 * PHONE.height * 2 * 3);
    const at = (400 * PHONE.width * 2 + 60) * 3;
    expect(isFill([...pixels.subarray(at, at + 3)], HOME_FILL)).toBe(true);

    // Every screen of the page, stored as pictures twice as sharp
    const zip = await get('Every screen');
    expect(zip.name).toMatch(/\.zip$/);
    const view = new DataView(zip.bytes.buffer, zip.bytes.byteOffset, zip.bytes.length);
    let entry = view.getUint32(zip.bytes.length - 6, true);
    const held = new Map<string, Uint8Array>();
    for (let left = view.getUint16(zip.bytes.length - 12, true); left > 0; left -= 1) {
      const size = view.getUint32(entry + 24, true);
      const called = view.getUint16(entry + 28, true);
      const local = view.getUint32(entry + 42, true);
      const start = local + 30 + view.getUint16(local + 26, true);
      held.set(
        zip.bytes.subarray(entry + 46, entry + 46 + called).toString(),
        zip.bytes.subarray(start, start + size),
      );
      entry += 46 + called;
    }
    expect([...held.keys()]).toEqual(expect.arrayContaining(['file-home.png', 'file-next.png']));
    expect(sides(held.get('file-next.png') ?? new Uint8Array())).toEqual([780, 1688]);

    // From the disk, with no network: forward, and back
    const html = await get('Page that plays');
    expect(html.name).toBe('file-home.html');
    const file = await context.newPage();
    const asked: string[] = [];
    file.on('request', (request) => {
      if (!/^(?:file|data):/.test(request.url())) asked.push(request.url());
    });
    await file.goto(pathToFileURL(html.path).href);
    const shown = file.locator('.pane');
    await expect(shown).toHaveAttribute('data-screen', 'File home');
    const pane = (await shown.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
    const press = { x: pane.x + pane.width / 2, y: pane.y + (pane.height * 428) / PHONE.height };
    const spot = { x: pane.x + pane.width * 0.1, y: pane.y + pane.height * 0.25 };
    expect(isFill(await colourAt(file, spot), HOME_FILL)).toBe(true);
    await file.mouse.click(press.x, press.y);
    await expect(shown).toHaveAttribute('data-screen', 'File next');
    await expect.poll(async () => isFill(await colourAt(file, spot), NEXT_FILL)).toBe(true);
    await file.mouse.click(press.x, press.y);
    await expect(shown).toHaveAttribute('data-screen', 'File home');
    expect(asked).toEqual([]);
    await file.close();
  } finally {
    await remove(page, [...ids.values()]);
  }

  expect(await query('SELECT id FROM brick WHERE id = ?1', [id('home') ?? 0])).toEqual([]);
});

test('opens a copied link on its screen, and duplicates it', async ({ page, context }) => {
  test.setTimeout(TEST_MS);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const { ids, home, id } = await twoScreens(page, 'Link');
  const bar = page.getByRole('toolbar', { name: 'Link home', exact: true });
  const made = [...ids.values()];

  try {
    const screen = await viewAt(page, home.x + 300, home.y + 300);
    const over = onScreen(screen, home.x + 40, home.y + 200);
    const choose = async (item: string): Promise<void> => {
      await page.mouse.move(over.x, over.y);
      await bar.first().getByRole('button', { name: 'More' }).click();
      await page.getByRole('menuitem', { name: item, exact: true }).click();
    };
    await choose('Copy the link');
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain(`object=${String(id('home'))}`);
    const address = await page.evaluate(() => navigator.clipboard.readText());

    await choose('Duplicate');
    const copies = (): Promise<{ id: number }[]> =>
      query<{ id: number }>('SELECT id FROM brick WHERE text LIKE ?1', ['Link %']);
    // The screen and its button
    await expect.poll(async () => (await copies()).length).toBe(6);
    made.splice(0, made.length, ...(await copies()).map((row) => row.id));

    // Opened elsewhere: the screen in the middle of the board, chosen
    const elsewhere = await context.newPage();
    await elsewhere.goto(address);
    const there = elsewhere.getByRole('toolbar', { name: 'Link home', exact: true }).first();
    await expect(there.getByRole('button', { name: 'More' })).toBeVisible();
    const frame = await boardFrame(elsewhere);
    await expect
      .poll(async () => {
        const place = await there.boundingBox();
        return place ? Math.abs(place.x + place.width / 2 - (frame.x + frame.width / 2)) : 1_000;
      })
      .toBeLessThan(frame.width / 4);
    expect(elsewhere.url()).not.toContain('object=');
    await elsewhere.close();
  } finally {
    await remove(page, made);
  }
});
