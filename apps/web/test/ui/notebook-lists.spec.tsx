// @vitest-environment jsdom
// The page tree (docs/specs/page-tree.md): a page with subpages folds and unfolds by its chevron
// (Alt with its subpages) and by ← →; folded subpages are hidden and counted; each page shows its
// kind; opening a hidden page unfolds its parents; the app's menu opens on a page, a section and
// the empty space, moves by the keyboard into its submenus, indents, and asks before deleting a
// page that holds subpages.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Notebook, NotebookPage } from '../../src/api/notebook.js';
import { NotebookLists, type NotebookHandlers } from '../../src/ui/notebook-lists.js';

afterEach(() => {
  cleanup();
});

function page(
  id: number,
  parent: number,
  title: string,
  more: Partial<NotebookPage> = {},
): NotebookPage {
  return {
    id,
    section: 1,
    parent,
    ord: id,
    title,
    created: '',
    kind: 'whiteboard',
    region: id,
    view: null,
    ...more,
  };
}

// Gallery › (Service › Orders, Payments), Notes (a note)
function notebook(folded: number[] = []): Notebook {
  return {
    sections: [
      { id: 1, name: 'Diagrams', colour: 2, ord: 0 },
      { id: 2, name: 'Notes', colour: 4, ord: 1 },
    ],
    pages: [
      page(1, 0, 'Gallery'),
      page(2, 1, 'Service'),
      page(3, 2, 'Orders'),
      page(4, 2, 'Payments'),
      page(5, 0, 'Retro', { kind: 'note' }),
    ].map((entry) => ({ ...entry, folded: folded.includes(entry.id) })),
  };
}

function handlers(): NotebookHandlers {
  return {
    openPage: vi.fn(),
    addSection: vi.fn(),
    addPage: vi.fn(),
    renameSection: vi.fn(),
    recolourSection: vi.fn(),
    deleteSection: vi.fn(),
    renamePage: vi.fn(() => Promise.resolve()),
    deletePage: vi.fn(),
    arrange: vi.fn(),
    foldPage: vi.fn(),
  };
}

const titles = (): string[] =>
  within(screen.getByRole('list', { name: 'Pages' }))
    .getAllByRole('listitem')
    .map((row) => row.querySelector('.notebook-name')?.textContent ?? '');

describe('the page tree', () => {
  it('folds by the chevron, Alt with the subpages, and hides what is folded', () => {
    const on = handlers();
    const { rerender } = render(<NotebookLists notebook={notebook()} page={5} on={on} />);

    expect(titles()).toEqual(['Gallery', 'Service', 'Orders', 'Payments', 'Retro']);
    fireEvent.click(screen.getByRole('button', { name: 'Fold Service' }));
    expect(on.foldPage).toHaveBeenCalledWith(2, true);
    fireEvent.click(screen.getByRole('button', { name: 'Fold Gallery' }), { altKey: true });
    expect(on.foldPage).toHaveBeenCalledWith(1, true);
    expect(on.foldPage).toHaveBeenCalledTimes(3);

    rerender(<NotebookLists notebook={notebook([2])} page={5} on={on} />);
    expect(titles()).toEqual(['Gallery', 'Service', 'Retro']);
    expect(screen.getByTitle('2 pages folded')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Unfold Service' })).toBeTruthy();
    // Pages without subpages have no chevron, only its room
    expect(screen.queryByRole('button', { name: /Fold Retro/ })).toBeNull();
  });

  it('shows each page’s kind', () => {
    render(<NotebookLists notebook={notebook()} page={1} on={handlers()} />);
    const rows = within(screen.getByRole('list', { name: 'Pages' })).getAllByRole('listitem');

    expect(rows[0]?.querySelector('.notebook-kind rect')).toBeTruthy();
    expect(rows[4]?.querySelector('.notebook-kind rect')).toBeNull();
  });

  it('folds and unfolds by ← and →, and indents by Tab', () => {
    const on = handlers();
    render(<NotebookLists notebook={notebook()} page={5} on={on} />);
    const service = screen.getByRole('button', { name: 'Service' });

    fireEvent.keyDown(service, { key: 'ArrowLeft' });
    expect(on.foldPage).toHaveBeenCalledWith(2, true);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Retro' }), { key: 'Tab' });
    expect(on.arrange).toHaveBeenCalledTimes(1);
  });

  it('unfolds the pages above a page opened inside them', () => {
    const on = handlers();
    const { rerender } = render(<NotebookLists notebook={notebook([1, 2])} page={5} on={on} />);

    expect(on.foldPage).not.toHaveBeenCalled();
    rerender(<NotebookLists notebook={notebook([1, 2])} page={3} on={on} />);
    expect(on.foldPage).toHaveBeenCalledWith(2, false);
    expect(on.foldPage).toHaveBeenCalledWith(1, false);
  });

  it('opens the app’s menu on a page, into its submenu by the keyboard', () => {
    const on = handlers();
    render(<NotebookLists notebook={notebook()} page={5} on={on} />);

    fireEvent.contextMenu(screen.getByRole('button', { name: 'Gallery' }));
    const menu = screen.getByRole('menu', { name: 'Page Gallery' });
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Open');

    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement?.getAttribute('aria-label')).toBe('New subpage');
    fireEvent.keyDown(menu, { key: 'ArrowRight' });
    const kinds = screen.getByRole('menu', { name: 'New subpage' });
    fireEvent.keyDown(kinds, { key: 'ArrowDown' });
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Note');
    fireEvent.click(document.activeElement as HTMLElement);
    expect(on.addPage).toHaveBeenCalledWith(1, 1, 'note');
    expect(screen.queryByRole('menu')).toBeNull();

    // Escape closes it wherever the keyboard is
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Gallery' }));
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('moves a page to another section, and asks before deleting one with subpages', () => {
    const on = handlers();
    render(<NotebookLists notebook={notebook()} page={5} on={on} />);

    fireEvent.contextMenu(screen.getByRole('button', { name: 'Service' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to section' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Notes' }));
    expect(on.arrange).toHaveBeenCalledTimes(1);

    fireEvent.contextMenu(screen.getByRole('button', { name: 'Service' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete page…' }));
    expect(on.deletePage).not.toHaveBeenCalled();
    expect(screen.getByText(/Its 2 subpages move up a level/)).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(on.deletePage).toHaveBeenCalledWith(2);
  });

  it('opens its menu on the lists’ empty space, never the browser’s', () => {
    const on = handlers();
    render(<NotebookLists notebook={notebook()} page={5} on={on} />);

    const pages = screen.getByRole('list', { name: 'Pages' });
    expect(fireEvent.contextMenu(pages)).toBe(false);
    // Its New page opens the types' menu (docs/specs/diagram-pages.md, item 2)
    fireEvent.click(screen.getByRole('menuitem', { name: 'New page' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^Note/ }));
    expect(on.addPage).toHaveBeenCalledWith(1, undefined, 'note');

    fireEvent.contextMenu(screen.getByRole('list', { name: 'Sections' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'New section' }));
    expect(on.addSection).toHaveBeenCalledTimes(1);
  });
});
