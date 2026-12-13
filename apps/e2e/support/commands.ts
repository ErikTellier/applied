// Commands as the tests run them (docs/specs/whiteboard-shell.md, Technical requirements): through
// Ctrl+K's palette, by the command's name, so a spec does not depend on where a button sits in
// the dock, a bar or a menu.
import { expect, type Locator, type Page } from '@playwright/test';

/**
 * runCommand
 *
 * Args:    page; name: the command's name as the palette lists it, without its keys ("Zoom to
 *          fit", "Rectangle", "Undo")
 * Returns: once the palette ran it and closed
 * Purpose: one way to reach every command, whatever its place in the shell
 */
export async function runCommand(page: Page, name: string): Promise<void> {
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await expect(palette).toBeVisible();
  await palette.getByRole('combobox').fill(name);
  const commands = palette.getByRole('group', { name: 'Commands' });
  await commands
    .getByRole('option', { name: new RegExp(`^${escaped(name)}\\b`, 'u') })
    .first()
    .click();
  await expect(palette).toBeHidden();
}

/**
 * dockTool
 *
 * Args:    page; label: a tool's button's name in the dock ("Select (V)", "Arrow (A)")
 * Returns: the button, its aria-pressed saying whether its tool is the one in use
 */
export const dockTool = (page: Page, label: string): Locator =>
  page.getByRole('toolbar').getByRole('button', { name: label, exact: true });

// A name as a regular expression's literal text
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
