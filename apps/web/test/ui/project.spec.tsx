// @vitest-environment jsdom
// The project file's front (docs/specs/notebook.md, step 4): the title bar's project menu, shown in
// the desktop app alone, handing New, Open, Save a copy and a recent project to it; the File tab,
// its buttons disabled outside the app; the search, its results as the user types, picked by a
// click or by the arrows and Enter, the words matched marked whatever their accents, a brick by
// the line holding them; Ctrl+F going to the box.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Found } from '../../src/api/project.js';
import { SEARCH_WAIT_MS, SearchBox } from '../../src/ui/search-box.js';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('SearchBox', () => {
  const FOUND: Found = {
    pages: [{ id: 3, title: 'Welds' }],
    bricks: [
      { id: 40, text: 'TIG weld\nsecond line', x: 10, y: 20, width: 100, height: 50, page: 2 },
    ],
  };

  const typed = async (words: string) => {
    vi.useFakeTimers();
    const search = vi.fn(() => Promise.resolve(FOUND));
    const onPick = vi.fn();
    render(
      <SearchBox
        pageTitle={(id) => (id === 2 ? 'Geometry' : '')}
        onPick={onPick}
        search={search}
      />,
    );
    const input = screen.getByRole('combobox', { name: 'Search' });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: words } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SEARCH_WAIT_MS + 10);
    });
    return { input, search, onPick };
  };

  it('lists the pages and the bricks found, a brick with its page', async () => {
    const { search } = await typed('weld');

    expect(search).toHaveBeenCalledTimes(1);
    const options = screen.getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual(['WeldsPage', 'TIG weldGeometry']);
  });

  it('picks a brick with a click: its page and its box', async () => {
    const { onPick } = await typed('weld');

    fireEvent.click(screen.getByRole('option', { name: /TIG weld/ }));
    expect(onPick).toHaveBeenCalledWith({
      page: 2,
      brick: 40,
      box: { x: 10, y: 20, width: 100, height: 50 },
    });
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('picks with the arrows and Enter', async () => {
    const { input, onPick } = await typed('weld');

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onPick).toHaveBeenCalledWith({ page: 3 });
  });

  it('marks the words matched, accents aside, and shows a brick by the line holding them', async () => {
    vi.useFakeTimers();
    render(
      <SearchBox
        pageTitle={() => 'Notes'}
        onPick={vi.fn()}
        search={() =>
          Promise.resolve({
            pages: [{ id: 5, title: 'La Réunion' }],
            bricks: [
              { id: 7, text: 'Agenda\nRéunion lundi', x: 0, y: 0, width: 10, height: 10, page: 5 },
            ],
          })
        }
      />,
    );
    const input = screen.getByRole('combobox', { name: 'Search' });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'reunion' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SEARCH_WAIT_MS + 10);
    });

    const marks = [...document.querySelectorAll('mark')].map((mark) => mark.textContent);
    expect(marks).toEqual(['Réunion', 'Réunion']);
    expect(screen.getAllByRole('option')[1]?.textContent).toBe('Réunion lundiNotes');
  });

  it('goes to the box on Ctrl+F', () => {
    render(<SearchBox pageTitle={() => ''} onPick={vi.fn()} search={vi.fn()} />);
    const event = new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, cancelable: true });
    window.dispatchEvent(event);

    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Search' }));
    expect(event.defaultPrevented).toBe(true);
  });
});
