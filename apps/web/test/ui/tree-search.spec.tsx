// @vitest-environment jsdom
// The tree's search (docs/specs/layers-and-modes.md, items 16 to 18): its three groups with their
// counts and what lies under each result, the words matched marked whatever their accents, a result
// picked by a press or by the arrows and Enter, the results kept after it, the search asked again
// on another page, the pages given back by Escape and the cross.
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { Notebook, NotebookPage } from '../../src/api/notebook.js';
import type { FoundInTree, TreeFound } from '../../src/api/project.js';
import { SEARCH_WAIT_MS } from '../../src/ui/found-text.js';
import { useOpenLine } from '../../src/ui/inspector/database/open-line.js';
import { TreeSearch } from '../../src/ui/shell/tree-search.js';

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

const PAGE: NotebookPage = {
  id: 1,
  section: 1,
  parent: 0,
  ord: 0,
  title: 'Checkout',
  created: '',
  region: 0,
  view: null,
};
const NOTEBOOK: Notebook = {
  sections: [{ id: 1, name: 'Shop', colour: 0, ord: 0 }],
  pages: [PAGE, { ...PAGE, id: 2, title: 'Réunion lundi' }, { ...PAGE, id: 3, title: '' }],
};
const BOX = { x: 10, y: 20, width: 100, height: 50 };
const brick = (id: number, page: number, text: string, frame?: string): FoundInTree => ({
  kind: 'brick',
  id,
  text,
  page,
  ...BOX,
  ...(frame === undefined ? {} : { frame }),
});
const FOUND: TreeFound = {
  pages: { found: [{ id: 2, title: 'Réunion lundi' }], more: false },
  here: {
    found: [
      brick(40, 1, 'Agenda\nRéunion de lancement', 'Planning'),
      brick(41, 1, 'Réunion', ''),
      { ...brick(7, 1, 'après la réunion'), kind: 'arrow' },
    ],
    more: true,
  },
  elsewhere: { found: [brick(50, 3, 'reunion client')], more: false },
};

const typed = async (words = 'reunion', found = FOUND) => {
  const calls = {
    search: vi.fn(() => Promise.resolve(found)),
    onTyped: vi.fn(),
    onPick: vi.fn(),
    onClose: vi.fn(),
    onReplace: vi.fn(() => Promise.resolve(3)),
  };
  const drawn = (page: number) => (
    <TreeSearch notebook={NOTEBOOK} page={page} asked={1} {...calls} />
  );
  const { rerender } = render(drawn(1));
  const input = screen.getByRole('combobox');
  fireEvent.change(input, { target: { value: words } });
  const wait = () =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(SEARCH_WAIT_MS + 10);
    });
  await wait();

  return {
    input,
    ...calls,
    wait,
    show: (page: number) => {
      rerender(drawn(page));
    },
  };
};
const options = (): (string | null)[] =>
  screen.getAllByRole('option').map((option) => option.textContent);

describe('TreeSearch', () => {
  it('takes the keyboard, and asks nothing until something is typed', async () => {
    const { input, search, onTyped } = await typed('  ');

    expect(document.activeElement).toBe(input);
    expect(search).not.toHaveBeenCalled();
    expect(onTyped).toHaveBeenLastCalledWith(false);
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('lists the pages, then this page, then the others, each with where it is', async () => {
    const { search, onTyped } = await typed();

    expect(search).toHaveBeenCalledExactlyOnceWith('reunion', 1, expect.anything());
    expect(onTyped).toHaveBeenLastCalledWith(true);
    expect(screen.getAllByRole('group').map((group) => group.getAttribute('aria-label'))).toEqual([
      'Pages',
      'On this page',
      'On the other pages',
    ]);
    expect(options()).toEqual([
      'Réunion lundiShop',
      'Réunion de lancementPlanning',
      'RéunionFrame',
      'après la réunion',
      'reunion clientUntitled page',
    ]);
    expect(screen.getByRole('group', { name: 'On this page' }).textContent).toContain('3+');
    expect([...document.querySelectorAll('mark')].map((mark) => mark.textContent)).toEqual([
      'Réunion',
      'Réunion',
      'Réunion',
      'réunion',
      'reunion',
    ]);
  });

  it('picks with a press, the results staying', async () => {
    const { onPick } = await typed();

    fireEvent.click(screen.getByRole('option', { name: /Planning/ }));
    expect(onPick).toHaveBeenLastCalledWith({ page: 1, object: '#40', box: BOX });
    fireEvent.click(screen.getByRole('option', { name: 'après la réunion' }));
    expect(onPick).toHaveBeenLastCalledWith({ page: 1, object: 'a#7', box: BOX });
    expect(screen.getAllByRole('option')).toHaveLength(5);
  });

  it('picks with the arrows and Enter, the keyboard staying in the field', async () => {
    const { input, onPick } = await typed();

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onPick).toHaveBeenLastCalledWith({ page: 2 });
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onPick).toHaveBeenLastCalledWith({ page: 3, object: '#50', box: BOX });
    expect(document.activeElement).toBe(input);
  });

  it('asks again on another page, and says when nothing is found', async () => {
    const nothing = { found: [], more: false };
    const { search, show, wait } = await typed('weld', {
      pages: nothing,
      here: nothing,
      elsewhere: nothing,
    });

    expect(screen.getByText('Nothing found')).toBeDefined();
    show(3);
    await wait();
    expect(search).toHaveBeenLastCalledWith('weld', 3, expect.anything());
  });

  it('closes on Escape and on the cross', async () => {
    const { input, onClose } = await typed();

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Close the search' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('says what a database text is said of, and picks its column', async () => {
    const calls = await typed('seen', {
      ...FOUND,
      here: {
        found: [
          { ...brick(60, 1, 'seen_at', 'Access'), of: 'auth.session', column: 2 },
          { ...brick(60, 1, 'When it was seen'), of: 'auth.session.seen_at', column: 2 },
        ],
        more: false,
      },
    });
    const row = screen.getByRole('option', { name: /seen_at.*auth\.session · Access/u });
    expect(screen.getByRole('option', { name: /When it was seen/u }).id).not.toMatch(/\s/u);
    fireEvent.click(row);
    expect(calls.onPick).toHaveBeenCalledWith({ page: 1, object: '#60', box: BOX, column: 2 });
  });

  it('asks for the line of a role, which has no place on the board', async () => {
    const role = { kind: 'role', id: 4, text: 'report', page: 3, of: 'role' } as FoundInTree;
    const calls = await typed('report', { ...FOUND, elsewhere: { found: [role], more: false } });
    fireEvent.click(screen.getByRole('option', { name: /^report/u }));
    expect(calls.onPick).toHaveBeenCalledWith({ page: 3, line: { kind: 'role', id: 4 } });

    // Open in the panel of its page, once: not in another's, nor again
    const opened = (page: number) =>
      renderHook(() => useOpenLine((place) => 'page' in place && place.page === page)).result
        .current[0];
    expect(opened(1)).toBeUndefined();
    expect(opened(3)).toEqual({ kind: 'role', id: 4 });
    expect(opened(3)).toBeUndefined();
  });

  it('lists the remarks by their name, and none of them while words are replaced', async () => {
    const remark = { id: 1, page: 2, title: 'Plan', x: 0, y: 0, settled: false };
    const texts = [{ id: 1, author: '', text: 'Who decides?', at: '2026-12-25T10:00:00.000Z' }];
    vi.stubGlobal('fetch', () =>
      Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ rev: 1, remarks: [{ ...remark, texts }] }),
      }),
    );
    await typed('remarks');
    expect(screen.getByRole('group', { name: 'Open remarks' }).textContent).toContain(
      'Who decides?',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Replace words' }));
    expect(screen.queryByRole('group', { name: 'Open remarks' })).toBeNull();
    vi.unstubAllGlobals();
  });
});
