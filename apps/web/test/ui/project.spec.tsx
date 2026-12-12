// @vitest-environment jsdom
// The project file's front (docs/specs/notebook.md, step 4): the title bar's project menu, shown in
// the desktop app alone, handing New, Open, Save a copy and a recent project to it; the File tab,
// its buttons disabled outside the app; the search, its results as the user types, picked by a
// click or by the arrows and Enter, the words matched marked whatever their accents, a brick by
// the line holding them; Ctrl+F going to the box.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Found } from '../../src/api/project.js';
import { CommandItems } from '../../src/ui/ribbon/ribbon.js';
import { SEARCH_WAIT_MS, SearchBox } from '../../src/ui/search-box.js';
import { TitleBar } from '../../src/ui/title-bar.js';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const RECENT = [
  { path: 'C:\\Projects\\Bike frame.applied', name: 'Bike frame', open: true },
  { path: 'C:\\Projects\\Garden.applied', name: 'Garden' },
];

describe('TitleBar, the project menu', () => {
  it('hands each command to the desktop app, a recent project with its file', () => {
    const onCommand = vi.fn();
    render(
      <TitleBar
        project="Bike frame"
        save="saved"
        ready
        desktop={{ desktop: true, recent: RECENT }}
        onCommand={onCommand}
      />,
    );

    const open = (): HTMLElement => {
      fireEvent.click(screen.getByRole('button', { name: 'Project menu' }));
      return screen.getByRole('menu', { name: 'Project' });
    };
    fireEvent.click(within(open()).getByRole('menuitem', { name: 'New project…' }));
    fireEvent.click(within(open()).getByRole('menuitem', { name: 'Open…' }));
    fireEvent.click(within(open()).getByRole('menuitem', { name: 'Save a copy…' }));
    fireEvent.click(within(open()).getByRole('menuitem', { name: 'Garden' }));

    expect(onCommand.mock.calls).toEqual([
      ['new', undefined],
      ['open', undefined],
      ['copy', undefined],
      ['recent', 'C:\\Projects\\Garden.applied'],
    ]);
    expect(screen.queryByRole('menu', { name: 'Project' })).toBeNull();
  });

  it('marks the project open, and takes another off the list by its ×, the menu still open', () => {
    const onCommand = vi.fn();
    render(
      <TitleBar
        project="Bike frame"
        save="saved"
        ready
        desktop={{ desktop: true, recent: RECENT }}
        onCommand={onCommand}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Project menu' }));
    const menu = screen.getByRole('menu', { name: 'Project' });

    const open = within(menu).getByRole('menuitem', { name: /Bike frame/ });
    expect(open.getAttribute('aria-current')).toBe('true');
    fireEvent.click(open);
    fireEvent.click(within(menu).getByRole('button', { name: 'Remove Garden from the list' }));

    expect(onCommand.mock.calls).toEqual([['forget', 'C:\\Projects\\Garden.applied']]);
    expect(screen.getByRole('menu', { name: 'Project' })).toBeTruthy();
  });

  it('has no project menu outside the desktop app', () => {
    render(
      <TitleBar
        project="Bike frame"
        save="saved"
        ready
        desktop={{ desktop: false, recent: [] }}
        onCommand={vi.fn()}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Project menu' })).toBeNull();
  });
});

describe('the File tab', () => {
  const draw = (desktop: boolean, onAction = vi.fn()) => {
    render(
      <CommandItems
        tab="File"
        library={false}
        hasSelection={false}
        desktop={desktop}
        onAction={onAction}
      />,
    );
    return onAction;
  };

  it('runs New, Open and Save a copy in the desktop app', () => {
    const onAction = draw(true);

    fireEvent.click(screen.getByRole('button', { name: 'New project' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open project' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save a copy' }));
    expect(onAction.mock.calls.map(([action]) => action as string)).toEqual([
      'newProject',
      'openProject',
      'saveCopy',
    ]);
  });

  it('shows them disabled in a browser, saying where they run', () => {
    const onAction = draw(false);
    const button = screen.getByRole('button', { name: 'Open project' });

    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.getAttribute('title')).toBe('Open project: in the desktop app');
    fireEvent.click(button);
    expect(onAction).not.toHaveBeenCalled();
  });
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
