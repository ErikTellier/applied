// The ribbon as the tests drive it (docs/specs/notebook.md, Key functionality 6 and 7;
// docs/specs/selection-tab.md): its tabs, and the inspector drawn on its line while something is
// selected, its daily settings open on the line, the others in a drop-down (its own, or More),
// one panel open at a time.
import { expect, type Locator, type Page } from '@playwright/test';

/**
 * inspector
 *
 * Args:    page
 * Returns: the inspector, the selection's tab's content
 */
export const inspector = (page: Page): Locator =>
  page.getByRole('complementary', { name: 'Inspector' });

/**
 * section
 *
 * Args:    page; name: a setting's group's name ("Fill", "Fill (mixed)", "Opacity", "All fills")
 * Returns: the group: on the line, or in the drop-down of that name, the ribbon's "…" opened
 *          first when the line's width left it out of sight
 */
export async function section(page: Page, name: string): Promise<Locator> {
  const panel = inspector(page).getByRole('group', { name, exact: true });
  const button = inspector(page).getByRole('button', { name, exact: true });

  if (!(await panel.isVisible()) && !(await button.isVisible())) {
    await showWrapped(page);
  }

  if (!(await panel.isVisible())) {
    await button.click();
  }

  await expect(panel).toBeVisible();
  return panel;
}

/**
 * showTab
 *
 * Args:    page; name: a tab's name ("Home", "View", or the selection's, "Shape")
 * Purpose: the tab shown, its line holding its commands
 */
export async function showTab(page: Page, name: string): Promise<void> {
  const tab = page.getByRole('tab', { name, exact: true });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

/**
 * expectTool
 *
 * Args:    page; label: a tool's button's name ("Select (V)")
 * Purpose: checks the tool is the one active, on the Home tab, without leaving the tab shown (the
 *          selection's tab shown again after when it was)
 */
export async function expectTool(page: Page, label: string): Promise<void> {
  const selected = page.getByRole('tab', { selected: true });
  const shown = (await selected.textContent()) ?? 'Home';
  const home = shown === 'Home';

  if (!home) {
    await showTab(page, 'Home');
  }

  await expect(page.getByRole('button', { name: label })).toHaveAttribute('aria-pressed', 'true');

  if (!home) {
    await showTab(page, shown);
  }
}

/**
 * showWrapped
 *
 * Args:    page
 * Returns: once the line's items out of sight are shown, "…" pressed when it is not
 */
export async function showWrapped(page: Page): Promise<void> {
  const more = page.getByRole('button', { name: 'More commands' });

  if ((await more.count()) > 0 && (await more.getAttribute('aria-expanded')) !== 'true') {
    await more.click();
  }
}

/**
 * hideWrapped
 *
 * Args:    page
 * Returns: once the line's items out of sight are hidden again, so the board under them takes
 *          clicks
 */
export async function hideWrapped(page: Page): Promise<void> {
  const more = page.getByRole('button', { name: 'More commands' });

  if ((await more.count()) > 0 && (await more.getAttribute('aria-expanded')) === 'true') {
    await more.click();
  }
}
