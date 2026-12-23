// Part of the board in a form the page cannot read (an app older than its server, or the
// reverse): every chunk the API sends is rewritten to a version the front does not know. The page
// says so in a banner offering a reload, rather than staying blurred, and asks for each chunk
// once, not again and again. A chunk the API has no more (baked over since) is asked for again once the
// board is read again, not at every frame, and comes by itself.
import { expect, test } from '../support/test.js';

// The chunks' URLs, as the workers fetch them
const CHUNK_URL = /\/v1\/board\/\d+\/chunks\//;

// How long the page is watched for a chunk asked again, in ms (several of its frames and polls)
const WATCH_MS = 3_000;

test('says when a chunk cannot be read, offers a reload, and does not ask for it again', async ({
  page,
}) => {
  const asked = new Map<string, number>();
  // The context's route sees the workers' requests too
  await page.context().route(CHUNK_URL, async (route) => {
    const url = route.request().url();
    asked.set(url, (asked.get(url) ?? 0) + 1);
    const response = await route.fetch();
    const body = await response.body();
    // The version, after the magic "BRK1": one this front does not know
    body.writeUInt32LE(99, 4);
    await route.fulfill({ response, body });
  });

  await page.goto('/');
  const banner = page.getByRole('alert');
  await expect(banner).toContainText('Part of the board could not be read.');
  await expect(banner.getByRole('button', { name: 'Reload' })).toBeVisible();

  expect(asked.size).toBeGreaterThan(0);
  await page.waitForTimeout(WATCH_MS);
  // Each chunk once: a chunk's URL holds its revision, so asking it again repeats its URL. A
  // chunk first asked meanwhile is not one asked again: the worker's board, shared with the
  // other specs, may be baked during the watch and give a chunk a new revision
  for (const [url, times] of asked) {
    expect(times, url).toBe(1);
  }
});

test('asks for a chunk that failed again only once the board is read, and shows it then', async ({
  page,
}) => {
  const asked: number[] = [];
  let read = 0;
  let gone = true;
  page.on('request', (request) => {
    read += new URL(request.url()).pathname === '/v1/board' ? 1 : 0;
  });
  await page.context().route(CHUNK_URL, async (route) => {
    if (gone) {
      asked.push(performance.now());
      await route.fulfill({ status: 404, json: { message: 'baked over' } });
    } else {
      await route.continue();
    }
  });

  await page.goto('/?stats');
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  const before = read;
  asked.length = 0;
  await page.waitForTimeout(2 * WATCH_MS);
  // Each of the chunks in view once a reading, one reading more being on its way
  const chunks = await page.evaluate(async () => {
    const board = (await (await fetch('/v1/board')).json()) as { chunks: unknown[] };
    return board.chunks.length;
  });
  expect(read).toBeGreaterThan(before);
  expect(asked.length).toBeLessThanOrEqual((read - before + 1) * chunks);
  expect(asked.length).toBeGreaterThan(0);

  const loaded = async (): Promise<number> =>
    Number(await page.locator('[data-stat="chunks"]').getAttribute('data-value'));
  expect(await loaded()).toBe(0);
  gone = false;
  await expect.poll(loaded).toBeGreaterThan(0);
});
