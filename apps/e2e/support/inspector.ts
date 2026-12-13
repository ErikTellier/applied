// The inspector and the tools as the tests drive them on the whiteboard shell
// (docs/specs/whiteboard-shell.md, items 3 to 5): the panel on the window's right, its groups
// named as the ribbon's selection tab named them, all open but "Text colour" and "Layout", which
// stay drop-downs; the dock's tools, pressed while in use. The names are the ones the specs used
// with the ribbon, so a test reads the same whichever shell it ran on.
import { expect, type Locator, type Page } from '@playwright/test';
import { dockTool } from './commands.js';

/**
 * inspector
 *
 * Args:    page
 * Returns: the inspector panel (shown on a whiteboard page, the selection's settings in it while
 *          something is selected, the page's facts otherwise)
 */
export const inspector = (page: Page): Locator =>
  page.getByRole('complementary', { name: 'Inspector' });

/**
 * section
 *
 * Args:    page; name: a setting's group's name ("Fill", "Fill (mixed)", "Opacity", "All fills")
 * Returns: the panel's group of that name, its drop-down opened first when it is one ("Text
 *          colour", "Layout")
 */
export async function section(page: Page, name: string): Promise<Locator> {
  const panel = inspector(page).getByRole('group', { name, exact: true }).first();

  if (!(await panel.isVisible())) {
    const button = inspector(page).getByRole('button', { name, exact: true });

    if (await button.isVisible()) {
      await button.click();
    }
  }

  await expect(panel).toBeVisible();
  return panel;
}

/**
 * showTab
 *
 * Args:    page; name: a tab's name, once the ribbon's
 * Purpose: nothing any more: the shell has no tabs, every setting is in the panel, the dock or a
 *          bar. Kept so a spec not yet moved still runs.
 */
export const showTab: (page: Page, name: string) => Promise<void> = () => Promise.resolve();

// The tools the ribbon named that the dock names otherwise: the Pencil is Draw, and the three
// shapes are one block of the dock, the shape chosen in the tool's bar
const DOCK_NAMES: Record<string, string> = { 'Pencil (P)': 'Draw (P)' };
const SHAPES = new Set(['Rectangle (R)', 'Ellipse (O)', 'Diamond (D)']);

/**
 * expectTool
 *
 * Args:    page; label: a tool's button's name ("Select (V)", "Draw (P)", or a shape's,
 *          "Ellipse (O)")
 * Purpose: checks the tool is the one in use: its dock button pressed; for a shape, Shapes
 *          pressed in the dock and the shape pressed in the tool's bar
 */
export async function expectTool(page: Page, label: string): Promise<void> {
  if (SHAPES.has(label)) {
    await expect(dockTool(page, 'Shapes (R, O, D)')).toHaveAttribute('aria-pressed', 'true');
    await expect(
      page.getByRole('toolbar', { name: 'Shape', exact: true }).getByRole('button', {
        name: label,
        exact: true,
      }),
    ).toHaveAttribute('aria-pressed', 'true');
    return;
  }

  await expect(dockTool(page, DOCK_NAMES[label] ?? label)).toHaveAttribute('aria-pressed', 'true');
}

/**
 * showWrapped
 *
 * Args:    page
 * Purpose: nothing any more: the panel shows every group, none hidden behind "…". Kept so a spec
 *          not yet moved still runs.
 */
export const showWrapped: (page: Page) => Promise<void> = () => Promise.resolve();

/**
 * hideWrapped
 *
 * Args:    page
 * Purpose: nothing any more, as showWrapped
 */
export const hideWrapped: (page: Page) => Promise<void> = () => Promise.resolve();
