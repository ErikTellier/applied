// The e2e specs' dock helper: a tool's button by its name, so a spec does not depend on where it
// sits in the dock (docs/specs/whiteboard-shell.md, Technical requirements).
import type { Locator, Page } from '@playwright/test';

/**
 * dockTool
 *
 * Args:    page; label: a tool's button's name in the dock ("Select (V)", "Arrow (A)")
 * Returns: the button, its aria-pressed saying whether its tool is the one in use
 */
export const dockTool = (page: Page, label: string): Locator =>
  page.getByRole('toolbar').getByRole('button', { name: label, exact: true });
