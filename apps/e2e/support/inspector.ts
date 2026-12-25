// The inspector and the tools as the tests drive them on the whiteboard shell
// (docs/specs/whiteboard-shell.md, items 3 to 5): the panel on the window's right, Figma-like
// (docs/specs/inspector-figma.md), its sections and its groups of icons named; a colour chosen
// through its row's swatch; the dock's tools, pressed while in use.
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
 * ask
 *
 * Args:    page; name: a setting's
 * Purpose: a setting the panel does not show yet asked for by its last field, "Add a setting", as a person
 *          does (docs/specs/one-simple-app.md, item 6)
 */
export async function ask(page: Page, name: string): Promise<void> {
  const field = inspector(page).getByRole('combobox', { name: 'Add a setting' });
  await field.fill(name);
  await field.press('Enter');
}

// How long what is in the panel already may take to be drawn, after a press on the board
const DRAWN_MS = 700;

/**
 * shown
 *
 * Args:    page; what: a part of the panel; name: the setting that shows it
 * Returns: the part, its setting asked for when the panel does not show it
 */
export async function shown(page: Page, what: Locator, name: string): Promise<Locator> {
  try {
    await what.waitFor({ timeout: DRAWN_MS });
  } catch {
    await ask(page, name);
  }

  await expect(what).toBeVisible();
  return what;
}

/**
 * section
 *
 * Args:    page; name: a section's name ("Fill", "Layout", "Path") or a group's of icons
 *          ("Stroke style", "Corners", "Route")
 * Returns: the panel's section of that name, else its group of icons of that name, asked for when it is
 *          not shown
 */
export async function section(page: Page, name: string): Promise<Locator> {
  const card = inspector(page);
  const panel = card
    .getByRole('region', { name, exact: true })
    .or(card.getByRole('group', { name, exact: true }))
    .first();

  return shown(page, panel, name);
}

/**
 * pickColour
 *
 * Args:    page; label: the colour row's name ("Fill", "Text colour", "Colour", "Stroke");
 *          entry: the colour's button's name in its picker ("Fill purple", "Colour Blue")
 * Purpose: opens the row's picker by its swatch and presses the colour, as a person does
 */
export async function pickColour(page: Page, label: string, entry: string): Promise<void> {
  const card = inspector(page);
  const swatch = card
    .getByRole('button', { name: `${label} (mixed)`, exact: true })
    .or(
      card.getByRole('button', {
        name: new RegExp(`^${label}: [0-9A-F]{6}, choose a colour$`, 'u'),
      }),
    )
    .first();

  await (
    await shown(page, swatch, label.endsWith('olour') ? `${label} code` : `${label} colour code`)
  ).click();
  await card.getByRole('button', { name: entry, exact: true }).click();
}

// The tools the ribbon named that the dock names otherwise: the Pencil is Draw, and the three
// shapes are one block of the dock, the shape chosen in the tool's bar
const DOCK_NAMES: Record<string, string> = { 'Pencil (P)': 'Draw (P)' };
const SHAPES = new Set(['Rectangle (R)', 'Ellipse (O)', 'Diamond (D)']);

/**
 * expectTool
 *
 * Args:    page; label: a tool's button's name ("Select (V)", "Draw (P)", or a shape's,
 *          "Ellipse (O)")
 * Purpose: checks the tool is the one in use: its dock button pressed; for a shape, Shape
 *          pressed in the dock and the shape pressed in the tool's bar
 */
export async function expectTool(page: Page, label: string): Promise<void> {
  if (SHAPES.has(label)) {
    await expect(dockTool(page, 'Shape (R, O, D)')).toHaveAttribute('aria-pressed', 'true');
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
 * hideWrapped
 *
 * Args:    page
 * Purpose: nothing any more, as showWrapped
 */
export const hideWrapped: (page: Page) => Promise<void> = () => Promise.resolve();

/**
 * pickPreset
 *
 * Args:    page; label: a number field's name ("Text size", "Stroke width"); name: its preset's
 *          ("XL", "Thick")
 * Purpose: opens the field's presets by its chevron and chooses one, as a person does
 */
export async function pickPreset(page: Page, label: string, name: string): Promise<void> {
  const card = inspector(page);

  const presets = card.getByRole('button', { name: `${label} presets`, exact: true });
  await (await shown(page, presets, label)).click();
  await card.getByRole('menuitemradio', { name: `${label} ${name}`, exact: true }).click();
}

// The fields whose setting has another name
const PLACED: Record<string, string> = { X: 'Position', Y: 'Position' };

/**
 * typeInto
 *
 * Args:    page; label: a number field's name ("Width", "Angle"); value: what is typed
 * Purpose: types a value into the field and applies it with Enter
 */
export async function typeInto(page: Page, label: string, value: string): Promise<void> {
  const field = inspector(page)
    .getByRole('textbox', { name: label, exact: true })
    .or(inspector(page).getByRole('textbox', { name: `${label} (mixed)`, exact: true }))
    .first();

  await (await shown(page, field, PLACED[label] ?? label)).fill(value);
  await field.press('Enter');
}
