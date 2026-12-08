// @vitest-environment jsdom
// The title card (docs/specs/interface-shell.md, criteria 1 and 5): the title, pressed, becomes
// a field all selected: Enter or leaving it saves it trimmed, Escape or an empty title gives back
// the one before; the saving's state said, in red once changes were given up.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { SaveState } from '../../src/board/shell-store.js';
import { SAVE_LABELS, TitleCard } from '../../src/ui/title-card.js';

afterEach(() => {
  cleanup();
});

function bar(save: SaveState = 'saved') {
  const onRename = vi.fn(() => Promise.resolve());
  render(<TitleCard title="Architecture" onRename={onRename} save={save} ready />);

  const open = (): HTMLInputElement => {
    fireEvent.click(screen.getByRole('button', { name: 'Architecture' }));
    return screen.getByRole('textbox', { name: 'Titre du tableau' });
  };

  return { onRename, open };
}

describe('TitleCard, the title', () => {
  it('opens a field holding the title, all of it selected', () => {
    const { open } = bar();
    const field = open();

    expect(field.value).toBe('Architecture');
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 'Architecture'.length]);
  });

  it('saves the title trimmed with Enter, or when the field is left', () => {
    const { onRename, open } = bar();

    fireEvent.change(open(), { target: { value: '  Flux de commande ' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });

    expect(onRename).toHaveBeenCalledWith('Flux de commande');
    expect(screen.queryByRole('textbox')).toBeNull();

    fireEvent.change(open(), { target: { value: 'Paiement' } });
    fireEvent.blur(screen.getByRole('textbox'));

    expect(onRename).toHaveBeenLastCalledWith('Paiement');
  });

  it('gives back the title with Escape, or for an empty or unchanged one', () => {
    const { onRename, open } = bar();

    fireEvent.change(open(), { target: { value: 'Autre' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
    fireEvent.change(open(), { target: { value: '   ' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    open();
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });

    expect(onRename).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Architecture' })).toBeDefined();
  });
});

describe('TitleCard, the rest', () => {
  it('says the saving’s state, in red once given up', () => {
    bar('failed');

    const state = screen.getByText(SAVE_LABELS.failed);

    expect(state.className).toContain('save-state-failed');
    expect(state.getAttribute('aria-live')).toBe('polite');
  });

  it('holds nothing but the logo, the title and the state', () => {
    bar();

    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Architecture',
    ]);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Architecture');
  });
});
