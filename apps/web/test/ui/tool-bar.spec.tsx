// @vitest-environment jsdom
// The tool bar (docs/specs/interface-shell.md, criterion 1): three cards in the design's order,
// each button named with its shortcut, its letter shown and hidden from screen readers, the
// active tool pressed, the tools to come disabled with "Coming soon", one button in the
// Tab order, the arrows moving between all of them across the cards.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SOON, ToolBar } from '../../src/ui/tool-bar.js';

afterEach(() => {
  cleanup();
});

const NAMES = [
  'Add',
  'Select (V)',
  'Rectangle (R)',
  'Ellipse (O)',
  'Diamond (D)',
  'Elbow arrow (A)',
  'Line (L)',
  'Pencil (P)',
  'Text (T)',
  'Icon library (I)',
  'Frame (F)',
  'Note (N)',
];

describe('ToolBar', () => {
  it('shows three cards in the design order, each button named', () => {
    const { container } = render(<ToolBar tool="select" onTool={vi.fn()} />);

    const groups = [...container.querySelectorAll('.tool-group')].map((group) =>
      [...group.querySelectorAll('button')].map((button) => button.getAttribute('aria-label')),
    );

    expect(groups).toEqual([NAMES.slice(0, 1), NAMES.slice(1, 9), NAMES.slice(9)]);
    // One separator, after Selection
    expect(
      container
        .querySelector('.tool-separator')
        ?.previousElementSibling?.getAttribute('aria-label'),
    ).toBe('Select (V)');
  });

  it('shows each shortcut letter, hidden from screen readers; none for Ajouter', () => {
    render(<ToolBar tool="select" onTool={vi.fn()} />);

    const letter = (name: string) =>
      screen.getByRole('button', { name }).querySelector('.tool-letter');

    expect(letter('Add')).toBeNull();
    expect(letter('Rectangle (R)')?.textContent).toBe('R');
    expect(letter('Rectangle (R)')?.getAttribute('aria-hidden')).toBe('true');
    expect(letter('Note (N)')?.textContent).toBe('N');
  });

  it('presses the active tool, disables the ones to come', () => {
    render(<ToolBar tool="rectangle" onTool={vi.fn()} />);

    const buttons = screen.getAllByRole('button');

    expect(buttons.map((button) => button.getAttribute('aria-pressed'))).toEqual([
      null,
      'false',
      'true',
      'false',
      'false',
      'false',
      'false',
      'false',
      'false',
      'false',
      'false',
      'false',
    ]);
    expect(
      buttons
        .filter((button) => button.getAttribute('aria-disabled') === 'true')
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(
      NAMES.filter(
        (name) =>
          ![
            'Select (V)',
            'Rectangle (R)',
            'Ellipse (O)',
            'Diamond (D)',
            'Elbow arrow (A)',
            'Line (L)',
            'Text (T)',
            'Frame (F)',
            'Note (N)',
            'Pencil (P)',
            'Icon library (I)',
          ].includes(name),
      ),
    );
    expect(screen.getByRole('button', { name: 'Add' }).title).toBe(SOON);
  });

  it('opens and closes the icon library, pressed while it is open (icon-library.md)', () => {
    const onLibrary = vi.fn();
    const { rerender } = render(<ToolBar tool="select" onTool={vi.fn()} onLibrary={onLibrary} />);
    const button = screen.getByRole('button', { name: 'Icon library (I)' });
    expect(button.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(button);
    expect(onLibrary).toHaveBeenCalledOnce();

    rerender(<ToolBar tool="select" onTool={vi.fn()} library onLibrary={onLibrary} />);
    expect(button.getAttribute('aria-pressed')).toBe('true');
  });

  it('presses no button while the Hand, which has none, is active', () => {
    render(<ToolBar tool="hand" onTool={vi.fn()} />);

    expect(screen.getAllByRole('button').filter((button) => button.ariaPressed === 'true')).toEqual(
      [],
    );
  });

  it('chooses a working tool, nothing for one to come', () => {
    const onTool = vi.fn();
    render(<ToolBar tool="select" onTool={onTool} />);

    fireEvent.click(screen.getByRole('button', { name: 'Rectangle (R)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ellipse (O)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Diamond (D)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    expect(onTool.mock.calls).toEqual([['rectangle'], ['ellipse'], ['diamond']]);
  });

  it('keeps one button in the Tab order, the arrows, Home and End moving across the cards', () => {
    render(<ToolBar tool="select" onTool={vi.fn()} />);
    const buttons = screen.getAllByRole('button');
    const nav = screen.getByRole('navigation', { name: 'Tools' });

    // Selection first in the Tab order
    expect(buttons.filter((button) => button.tabIndex === 0)).toEqual([buttons[1]]);

    buttons[1]?.focus();
    fireEvent.keyDown(nav, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(buttons[0]);
    expect(buttons[0]?.tabIndex).toBe(0);

    fireEvent.keyDown(nav, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(buttons[11]);

    fireEvent.keyDown(nav, { key: 'Home' });
    fireEvent.keyDown(nav, { key: 'ArrowRight' });
    fireEvent.keyDown(nav, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(buttons[2]);

    fireEvent.keyDown(nav, { key: 'End' });
    expect(document.activeElement).toBe(buttons[11]);
  });
});
