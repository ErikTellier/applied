// @vitest-environment jsdom
// The inspector's fields of a text's looks and of the pins (docs/specs/inspector-looks.md, items 13
// to 20): shown in Advanced alone, each named and reached by the keyboard, "Mixed" over objects that
// differ, and counted by Simplified's line.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { PINS } from '@applied/contracts/layout-more';
import type { StyleMore } from '@applied/contracts/style-more';
import type { LetteringState } from '../../src/board/inspector-state.js';
import { PinsRow, pressed } from '../../src/ui/inspector/pins.js';
import { TextLooks } from '../../src/ui/inspector/text-looks.js';

afterEach(() => {
  cleanup();
});

const PLAIN: LetteringState = { spacing: 0, case: 'typed', vertical: 'middle', lines: 0 };

// What each press asked of a style that had a shadow of its own already
function drawn(lettering: LetteringState = PLAIN) {
  const styles: StyleMore[] = [];
  render(
    <TextLooks
      lettering={lettering}
      onStyle={(change) => {
        styles.push((change as (style: StyleMore) => { style: StyleMore })({ lines: 4 }).style);
      }}
    />,
  );
  return styles;
}

const type = (name: string, value: string): void => {
  const field = screen.getByRole('textbox', { name: new RegExp(`^${name}`) });
  fireEvent.change(field, { target: { value } });
  fireEvent.keyDown(field, { key: 'Enter' });
};

describe('TextLooks', () => {
  it('sets each look and leaves the others as each text has them', () => {
    const styles = drawn();
    type('Letter spacing', '6');
    fireEvent.click(screen.getByRole('button', { name: 'Upper case' }));
    fireEvent.click(screen.getByRole('button', { name: 'Align top' }));
    type('Lines at most', '2');

    expect(styles).toEqual([
      { lines: 4, spacing: 6 },
      { lines: 4, case: 'upper' },
      { lines: 4, vertical: 'top' },
      { lines: 2 },
    ]);
  });

  it('writes nothing for what every text starts with', () => {
    const styles = drawn({ spacing: 6, case: 'upper', vertical: 'bottom', lines: 4 });
    type('Letter spacing', '0');
    fireEvent.click(screen.getByRole('button', { name: 'As typed' }));
    fireEvent.click(screen.getByRole('button', { name: 'Align middle' }));
    type('Lines at most', '0');

    expect(styles.map((style) => JSON.stringify(style))).toEqual([
      '{"lines":4}',
      '{"lines":4}',
      '{"lines":4}',
      '{}',
    ]);
  });

  it('presses none of the choices and reads Mixed over texts that differ', () => {
    drawn({ spacing: 'mixed', case: 'mixed', vertical: 'mixed', lines: 'mixed' });
    const value = (name: string): string | null => {
      const field = screen.getByRole<HTMLInputElement>('textbox', { name: new RegExp(`^${name}`) });
      return field.value || field.placeholder;
    };

    expect([value('Letter spacing'), value('Lines at most')]).toEqual(['Mixed', 'Mixed']);
    expect(
      screen.getAllByRole('button').filter((one) => one.getAttribute('aria-pressed') === 'true'),
    ).toEqual([]);
  });
});

describe('PinsRow', () => {
  it('names its four edges, presses those followed, and pins another', () => {
    const edit = vi.fn();
    render(<PinsRow across="end" down="start" edit={edit} />);
    const edges = within(screen.getByRole('group', { name: 'Pins' })).getAllByRole('button');

    expect(
      edges.map((edge) => [edge.getAttribute('aria-label'), edge.getAttribute('aria-pressed')]),
    ).toEqual([
      ['Pin left', 'false'],
      ['Pin right', 'true'],
      ['Pin top', 'true'],
      ['Pin bottom', 'false'],
    ]);
    // A button of the page's: the keyboard reaches it and presses it
    expect(edges.every((edge) => edge.tabIndex === 0)).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Pin left' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pin top' }));
    expect(edit.mock.calls).toEqual([
      ['pinAcross', PINS.indexOf('both')],
      ['pinDown', PINS.indexOf('centre')],
    ]);
  });

  it('says what is followed in words, the centre and the scale among them', () => {
    const edit = vi.fn();
    render(<PinsRow across="mixed" down="both" edit={edit} />);
    const across = screen.getByRole('button', { name: /Pin across/ });

    expect(across.textContent).toContain('Mixed');
    expect(screen.getByRole('button', { name: /Pin up and down/ }).textContent).toContain(
      'Top and bottom',
    );
    fireEvent.click(across);
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Scale' }));
    expect(edit).toHaveBeenCalledWith('pinAcross', PINS.indexOf('scaled'));
  });

  it('goes from an edge to both and back', () => {
    expect(pressed('start', true)).toBe('both');
    expect(pressed('both', true)).toBe('start');
    expect(pressed('both', false)).toBe('end');
    expect(pressed('start', false)).toBe('centre');
    expect(pressed('centre', true)).toBe('end');
    expect(pressed('mixed', false)).toBe('start');
  });
});
