// The ribbon as the tests drive it (docs/specs/notebook.md, Key functionality 6 and 7): its tabs,
// and the inspector drawn on its line while something is selected, each of its sections a
// drop-down whose panel holds the section's controls, one panel open at a time.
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
 * Args:    page; name: the section's name as its button says it ("Colour", "Fill (mixed)")
 * Returns: the section's panel, its button pressed first when it is not the one open
 */
export async function section(page: Page, name: string): Promise<Locator> {
  const panel = inspector(page).getByRole('group', { name, exact: true });

  if (!(await panel.isVisible())) {
    await inspector(page).getByRole('button', { name, exact: true }).click();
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
