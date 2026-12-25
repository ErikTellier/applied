// The e2e specs' dock helper: a tool's button by its name, so a spec does not depend on where it
// sits in the dock (docs/specs/whiteboard-shell.md, Technical requirements).
import type { Locator, Page } from '@playwright/test';

// The tools behind the dock's plus, which is pressed while one of them is in use
// (docs/specs/one-simple-app.md, item 4)
const PLUS = 'Everything else (/)';
const BEHIND = new Set(['Frame (F)', 'Draw (P)', 'Hand (H)']);

/**
 * dockTool
 *
 * Args:    page; label: a tool's button's name in the dock ("Select (V)", "Arrow (A)"), or of one behind its plus ("Frame (F)")
 * Returns: the button, its aria-pressed saying whether its tool is the one in use
 */
export const dockTool = (page: Page, label: string): Locator =>
  page
    .getByRole('toolbar')
    .getByRole('button', { name: BEHIND.has(label) ? PLUS : label, exact: true });
