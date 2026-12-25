// The page tree as the tests drive it (docs/specs/whiteboard-shell.md, item 2): its folders (the
// notebook's sections) and their pages, a row's menu ("⋯", shown on hover), and + (New page:
// Whiteboard or Folder), whose new row's name is then being typed.
import { expect, type Locator, type Page } from '@playwright/test';

/**
 * tree
 *
 * Args:    page
 * Returns: the tree, the shell's left column
 */
export const tree = (page: Page): Locator => page.getByRole('navigation', { name: 'Notebook' });

/**
 * pageRows
 *
 * Args:    page
 * Returns: the tree's pages' rows, in order, the folders' left out
 */
export const pageRows = (page: Page): Locator => tree(page).locator('li.page-tree-page');

/**
 * folderRows
 *
 * Args:    page
 * Returns: the tree's folders' rows, in order
 */
export const folderRows = (page: Page): Locator => tree(page).locator('li.page-tree-folder');

/**
 * treeName
 *
 * Args:    page; name: a page's title or a folder's name, as the tree shows it
 * Returns: the row's name, a button: a click opens the page (or folds the folder), a double
 *          click renames it
 */
export const treeName = (page: Page, name: string): Locator =>
  tree(page).getByRole('button', { name, exact: true });

/**
 * openPage
 *
 * Args:    page; title: the page's, as the tree shows it
 * Returns: once the page is the current one
 */
export async function openPage(page: Page, title: string): Promise<void> {
  await treeName(page, title).click();
  await expect(
    tree(page).locator('li[aria-current="page"]').getByRole('button', { name: title, exact: true }),
  ).toBeVisible();
}

/**
 * rowMenu
 *
 * Args:    page; kind: 'page' or 'folder'; name: its title or name
 * Returns: once the row's menu ("⋯", shown when the row is hovered) is open
 */
export async function rowMenu(page: Page, kind: 'page' | 'folder', name: string): Promise<void> {
  const row = tree(page)
    .locator(kind === 'page' ? 'li.page-tree-page' : 'li.page-tree-folder')
    .filter({ has: page.getByRole('button', { name, exact: true }) })
    .first();
  await row.hover();
  await row.getByRole('button', { name: `More for ${kind} ${name}`, exact: true }).click();
  await expect(page.getByRole('menu').first()).toBeVisible();
}

/**
 * newWhiteboard
 *
 * Args:    page; title: typed as the new page's title, Enter pressed (left as made when absent)
 * Returns: once the whiteboard is made by the tree's + › Whiteboard, and its title typed
 */
export async function newWhiteboard(page: Page, title?: string): Promise<void> {
  const rows = await pageRows(page).count();
  await tree(page).getByRole('button', { name: 'New page', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Whiteboard' }).click();
  const field = tree(page).getByRole('textbox', { name: 'Page title' });
  await expect(field).toBeFocused();
  await expect(pageRows(page)).toHaveCount(rows + 1);

  if (title === undefined) {
    await page.keyboard.press('Escape');
  } else {
    await field.fill(title);
    await page.keyboard.press('Enter');
  }

  await expect(field).toHaveCount(0);
}

/**
 * newFolder
 *
 * Args:    page; name: typed as the new folder's name, Enter pressed (left as made when absent)
 * Returns: once the folder is made by the tree's + › Folder, and its name typed
 */
export async function newFolder(page: Page, name?: string): Promise<void> {
  const folders = await folderRows(page).count();
  await tree(page).getByRole('button', { name: 'New page', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Folder' }).click();
  const field = tree(page).getByRole('textbox', { name: 'Folder name' });
  await expect(field).toBeFocused();
  await expect(folderRows(page)).toHaveCount(folders + 1);

  if (name === undefined) {
    await page.keyboard.press('Escape');
  } else {
    await field.fill(name);
    await page.keyboard.press('Enter');
  }

  await expect(field).toHaveCount(0);
}

/**
 * toCheck
 *
 * Args:    page
 * Returns: what the page has to check, listed by typing "to check" in the tree's search
 *          (docs/specs/one-simple-app.md, item 8): the rows are its options, by group
 */
export async function toCheck(page: Page): Promise<Locator> {
  const field = page.getByRole('combobox', { name: 'Search the pages' });

  if ((await field.count()) === 0) {
    await tree(page)
      .getByRole('button', { name: /^Search/u })
      .click();
  }

  await field.fill('to check');
  return page.getByRole('listbox', { name: 'Results' });
}
