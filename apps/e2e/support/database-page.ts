// A Database page as the tests meet it on the whiteboard shell (docs/specs/whiteboard-shell.md,
// item 10): no dock and no inspector, a line saying the kind comes back with its own rework, but
// the board, its keys and the Database side panel still at work. The specs wait for that line
// where they waited for the ribbon's Database tools.
import { expect, type Page } from '@playwright/test';

/**
 * LATER
 *
 * Usage:  the reason a database test is skipped when it needs a ribbon command no key, no side
 *         panel and no tree menu reaches any more
 */
export const LATER =
  'The database comes back on the new shell (docs/specs/whiteboard-shell.md, item 10)';

/**
 * expectDatabaseShown
 *
 * Args:    page: opening a Database page
 * Returns: once its board is drawn and takes keys: the line of the kinds that come back later
 *          shows only then
 */
export async function expectDatabaseShown(page: Page): Promise<void> {
  await expect(
    page.getByRole('note').filter({ hasText: 'This kind of page comes back with its own rework.' }),
  ).toBeVisible();
}
