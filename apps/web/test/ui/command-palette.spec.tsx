// @vitest-environment jsdom
// Ctrl+K (docs/specs/whiteboard-shell.md, item 8): the field takes the keyboard; the pages and the
// commands show as the user types, the texts once the search answers, in their groups; the arrows
// move over the entries (a greyed command skipped), Enter runs or opens the current one after
// closing, a click as well, Escape and the veil close.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Notebook } from '../../src/api/notebook.js';
import type { Found } from '../../src/api/project.js';
import { SEARCH_WAIT_MS } from '../../src/ui/search-box.js';
import { CommandPalette, type PaletteCommand } from '../../src/ui/shell/command-palette.js';

beforeAll(() => {
  // jsdom does not scroll
  Element.prototype.scrollIntoView = () => undefined;
});

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const NOTEBOOK: Notebook = {
  sections: [{ id: 1, name: 'Shop', colour: 0, ord: 0 }],
  pages: [
    {
      id: 10,
      section: 1,
      parent: 0,
      ord: 0,
      title: 'Checkout flow',
      created: '',
      kind: 'whiteboard',
      region: 0,
      view: null,
    },
  ],
};

const FOUND: Found = {
  pages: [],
  bricks: [{ id: 4, text: 'Check the card', x: 1, y: 2, width: 3, height: 4, page: 10 }],
};

function shown(commands: PaletteCommand[]) {
  const calls = {
    onOpenPage: vi.fn(),
    onPick: vi.fn(),
    onClose: vi.fn(),
    search: vi.fn(() => Promise.resolve(FOUND)),
  };
  render(
    <CommandPalette
      notebook={NOTEBOOK}
      page={10}
      commands={commands}
      pageTitle={() => 'Checkout flow'}
      {...calls}
    />,
  );
  return calls;
}

const field = (): HTMLElement =>
  screen.getByRole('combobox', { name: 'Search pages, texts and commands' });

const current = (): string | null => screen.getByRole('option', { selected: true }).textContent;

describe('CommandPalette', () => {
  it('lists the commands while nothing is typed, the arrows skipping a greyed one', () => {
    const fit = vi.fn();
    const calls = shown([
      { id: 'fit', label: 'Zoom to fit', keys: 'Shift+1', run: fit },
      { id: 'sel', label: 'Zoom to selection', run: vi.fn(), enabled: false },
      { id: 'img', label: 'Insert an image', run: vi.fn() },
    ]);

    expect(document.activeElement).toBe(field());
    expect(current()).toBe('Zoom to fitShift+1');
    fireEvent.keyDown(field(), { key: 'ArrowDown' });
    expect(current()).toBe('Insert an image');
    fireEvent.keyDown(field(), { key: 'ArrowUp' });
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(calls.onClose).toHaveBeenCalled();
    expect(fit).toHaveBeenCalled();
  });

  it('finds a page and a text, in their groups, and opens them', async () => {
    const calls = shown([{ id: 'check', label: 'Check spelling', run: vi.fn() }]);
    fireEvent.change(field(), { target: { value: 'check' } });

    // The pages and the commands at once
    expect(screen.getAllByRole('group').map((group) => group.getAttribute('aria-label'))).toEqual([
      'Pages',
      'Commands',
    ]);

    // The texts once the search answered
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SEARCH_WAIT_MS);
    });
    expect(calls.search).toHaveBeenCalledWith('check', expect.anything(), 10);
    expect(screen.getAllByRole('group').map((group) => group.getAttribute('aria-label'))).toEqual([
      'Pages',
      'On this page',
      'Commands',
    ]);

    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(calls.onOpenPage).toHaveBeenCalledWith(10);

    fireEvent.click(
      within(screen.getByRole('group', { name: 'On this page' })).getByRole('option'),
    );
    expect(calls.onPick).toHaveBeenCalledWith({
      page: 10,
      brick: 4,
      box: { x: 1, y: 2, width: 3, height: 4 },
    });
  });

  it('closes on Escape and on the veil, running nothing', () => {
    const run = vi.fn();
    const calls = shown([{ id: 'a', label: 'A', run }]);

    fireEvent.keyDown(field(), { key: 'Escape' });
    expect(calls.onClose).toHaveBeenCalledTimes(1);
    const veil = document.querySelector('.palette-veil');
    expect(veil).not.toBeNull();

    if (veil) {
      fireEvent.pointerDown(veil);
    }

    expect(calls.onClose).toHaveBeenCalledTimes(2);
    expect(run).not.toHaveBeenCalled();
  });

  it('says when nothing is found', () => {
    shown([{ id: 'a', label: 'Zoom', run: vi.fn() }]);
    fireEvent.change(field(), { target: { value: 'qqq' } });
    expect(screen.getByText('Nothing found')).toBeTruthy();
  });
});
