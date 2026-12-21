// Part of the board in a form the page cannot read (an app older than its server, or the
// reverse): every chunk the API sends is rewritten to a version the front does not know. The page
// says so in a banner offering a reload, rather than staying blurred, and asks for each chunk
// once, not again and again.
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
