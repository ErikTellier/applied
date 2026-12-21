// The `test` every end-to-end spec runs with: Playwright's, plus a board opened once in each
// worker's browser before its first test. Opening the board compiles about twenty WebGL programs,
// and the browser links each one while the page's thread waits: half a second alone, but many
// seconds when the six workers' browsers start at once on a busy machine, a thread so stalled
// that a test's first opening, held to an assertion's 5 s, failed. The browser keeps the programs
// it linked for all its pages, so after this opening every test's opens the board warm. A failed
// test restarts its worker, with a new browser, cold again: the next test is warmed in turn,
// rather than failing as well.
import { test as base } from '@playwright/test';
import { E2E } from '../servers.js';
import { readStats } from './stats.js';

export { expect, type Browser, type Locator, type Page } from '@playwright/test';

// How long the first opening of the board in a worker's browser may take: every worker's browser
// starts beside it, each compiling its programs, while the stands' servers answer them all
const WARM_UP_MS = 60_000;

/**
 * test
 *
 * Usage:  as Playwright's `test`, imported from here by every spec.
 * Purpose: the worker's browser has opened the board and drawn its bricks once before the
 *          worker's first test starts, so that test's first opening is not the browser's
 */
export const test = base.extend<object, { warmBrowser: undefined }>({
  warmBrowser: [
    async ({ browser }, use) => {
      const context = await browser.newContext({ baseURL: E2E.baseUrl });

      try {
        const page = await context.newPage();
        await page.goto('/?stats');
        await base
          .expect(async () => {
            const stats = await readStats(page);
            base.expect(stats.chunks > 0 && stats.loadedChunks === stats.chunks).toBe(true);
            base.expect(stats.drawn).toBeGreaterThan(0);
            base.expect(stats.texts + stats.htmlTexts).toBeGreaterThan(0);
          })
          .toPass({ timeout: WARM_UP_MS });
      } catch {
        // A board a failed test left with no bricks or no text drawn at its fit: the worker's
        // tests still run, their first opening cold, and say what they find
      } finally {
        await context.close();
      }

      await use(undefined);
    },
    { scope: 'worker', auto: true, timeout: WARM_UP_MS + 10_000 },
  ],
});
