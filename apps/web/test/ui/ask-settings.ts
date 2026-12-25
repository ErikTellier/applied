// The panel's "Add a setting" as a person uses it, for the tests of what is not shown at first
// (docs/specs/one-simple-app.md, item 6).
import { fireEvent, screen, within } from '@testing-library/react';

// jsdom has no layout, nothing to scroll
Element.prototype.scrollIntoView = () => undefined;

const labels = (): string[] =>
  [...document.querySelectorAll('button, input, textarea, select')].map(
    (one) => one.getAttribute('aria-label') ?? one.textContent,
  );
const field = (): HTMLElement => screen.getByRole('combobox', { name: 'Add a setting' });

/**
 * ask
 *
 * Args:    name: a setting's
 * Purpose: it typed in the field, then Enter
 */
export function ask(name: string): void {
  fireEvent.focus(field());
  fireEvent.change(field(), { target: { value: name } });
  fireEvent.keyDown(field(), { key: 'Enter' });
}

/**
 * askAll
 *
 * Returns: every control seen while each setting offered without a word is taken, one after the other,
 *          until none is left
 */
export function askAll(): Set<string> {
  const seen = new Set(labels());

  // A locked object has none
  if (!screen.queryByRole('combobox', { name: 'Add a setting' })) {
    return seen;
  }

  for (let left = 200; left > 0; left -= 1) {
    fireEvent.focus(field());
    const offered = within(screen.getByRole('listbox', { name: 'Settings' })).queryAllByRole(
      'option',
    );

    if (offered.length === 0) {
      fireEvent.blur(field());
      break;
    }

    fireEvent.keyDown(field(), { key: 'Enter' });
    labels().forEach((one) => seen.add(one));
  }

  return seen;
}
