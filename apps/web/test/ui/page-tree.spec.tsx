// @vitest-environment jsdom
// The shell's page tree (docs/specs/whiteboard-shell.md, §2): its rows built from the sections
// (folders) and pages, in order, with their depths and folds; where a new page goes (the current
// page's folder, right after it); the tree drawn, a folder folded by its name, + making a
// whiteboard whose title is then ready to type, or a folder; the folder's menu; and the
// project's menu (rename in place, the desktop's commands, Agents, About).
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Notebook, NotebookPage } from '../../src/api/notebook.js';
import { movePage, withPage } from '../../src/board/notebook.js';
import { PageTree, type PageTreeHandlers } from '../../src/ui/shell/page-tree.js';
import {
  TREE_INDENT_PX,
  TREE_PAD_PX,
  guideLines,
  levelIndent,
  newPageFolder,
  newPageTarget,
  pagePath,
  treeRows,
  type TreeRow,
} from '../../src/ui/shell/page-tree-rows.js';
import { loadProjectMenu, ProjectMenu } from '../../src/ui/shell/project-menu.js';

afterEach(() => {
  cleanup();
});

// The tree's search and its hiding, not looked at here
const SEARCH = { onHide: vi.fn(), onSearch: vi.fn(), onSearchClose: vi.fn(), onPick: vi.fn() };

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
    region: id,
    view: null,
    ...more,
  };
}

// Diagrams: Gallery › (Service › Orders, Payments), Retro; Notes: Meeting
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
      page(5, 0, 'Retro'),
      page(6, 0, 'Meeting', { section: 2 }),
    ].map((entry) => ({ ...entry, folded: folded.includes(entry.id) })),
  };
}

// The same, with Cloud (3) in Diagrams and AWS (4) in Cloud, Lambda (7) in AWS
function nested(): Notebook {
  const base = notebook();

  return {
    sections: [
      { id: 1, name: 'Diagrams', colour: 2, ord: 0, parent: 0 },
      { id: 3, name: 'Cloud', colour: 2, ord: 1, parent: 1 },
      { id: 4, name: 'AWS', colour: 5, ord: 2, parent: 3 },
      { id: 2, name: 'Notes', colour: 4, ord: 3, parent: 0 },
    ],
    pages: [...base.pages, page(7, 0, 'Lambda', { section: 4 })],
  };
}

const label = (row: TreeRow): string =>
  row.kind === 'folder'
    ? `${row.section.name}/`
    : `${'  '.repeat(row.depth)}${row.page.title}${row.fold === 'none' ? '' : `:${row.fold}`}`;

function handlers(): PageTreeHandlers {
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
    replace: vi.fn(() => Promise.resolve(0)),
  };
}

const names = (): string[] =>
  within(screen.getByRole('list', { name: 'Pages' }))
    .getAllByRole('listitem')
    .map((row) => row.querySelector('.page-tree-name')?.textContent ?? '');

describe('the tree’s rows', () => {
  it('lists each folder, then its pages with their depths', () => {
    expect(treeRows(notebook(), new Set()).map(label)).toEqual([
      'Diagrams/',
      'Gallery:open',
      '  Service:open',
      '    Orders',
      '    Payments',
      'Retro',
      'Notes/',
      'Meeting',
    ]);
  });

  it('leaves out a folded folder’s pages and a folded page’s subpages, counted', () => {
    const rows = treeRows(notebook([1]), new Set([2]));

    expect(rows.map(label)).toEqual(['Diagrams/', 'Gallery:folded', 'Retro', 'Notes/']);
    const gallery = rows[1];
    expect(gallery?.kind === 'page' ? gallery.hides : -1).toBe(3);
    const notes = rows[3];
    expect(notes?.kind === 'folder' ? [notes.folded, notes.pages] : []).toEqual([true, 1]);
  });

  it('gives each page its place among its folder’s pages', () => {
    const places = treeRows(notebook(), new Set()).flatMap((row) =>
      row.kind === 'page' ? [row.index] : [],
    );

    expect(places).toEqual([0, 1, 2, 3, 4, 0]);
  });
});

describe('the tree in sections (docs/specs/page-tree-sections.md)', () => {
  it('starts a folder’s pages one level in, each subpage level further', () => {
    expect(levelIndent(0)).toBe(TREE_PAD_PX);
    expect(levelIndent(1)).toBe(TREE_PAD_PX + TREE_INDENT_PX);
    expect(levelIndent(3)).toBe(TREE_PAD_PX + 3 * TREE_INDENT_PX);
  });

  it('draws a guide under each parent page’s icon, at every depth, and none under a folder', () => {
    const rows = treeRows(notebook(), new Set());
    const guides = guideLines(rows);

    expect(rows.map((row, at) => [label(row).trim(), guides[at]])).toEqual([
      ['Diagrams/', []],
      ['Gallery:open', []],
      ['Service:open', [levelIndent(1) + 7]],
      ['Orders', [levelIndent(1) + 7, levelIndent(2) + 7]],
      ['Payments', [levelIndent(1) + 7, levelIndent(2) + 7]],
      ['Retro', []],
      ['Notes/', []],
      ['Meeting', []],
    ]);
  });
});

describe('folders in folders (docs/specs/page-tree-nesting.md)', () => {
  it('lists a folder’s folders before its pages, each a level further in, at any depth', () => {
    const rows = treeRows(nested(), new Set());

    expect(rows.map((row) => [label(row).trim(), row.level])).toEqual([
      ['Diagrams/', 0],
      ['Cloud/', 1],
      ['AWS/', 2],
      ['Lambda', 3],
      ['Gallery:open', 1],
      ['Service:open', 2],
      ['Orders', 3],
      ['Payments', 3],
      ['Retro', 1],
      ['Notes/', 0],
      ['Meeting', 1],
    ]);
    const diagrams = rows[0];
    expect(diagrams?.kind === 'folder' && diagrams.pages).toBe(6);
  });

  it('hides a folded folder’s folders and pages, however deep', () => {
    const rows = treeRows(nested(), new Set([3]));

    expect(rows.map((row) => label(row).trim()).slice(0, 3)).toEqual([
      'Diagrams/',
      'Cloud/',
      'Gallery:open',
    ]);
  });

  it('opens a folder’s menu with New folder, which makes one inside it', () => {
    const on = handlers();
    render(
      <PageTree notebook={nested()} page={1} on={on} save="saved" project="Shop" {...SEARCH} />,
    );

    fireEvent.contextMenu(screen.getByRole('button', { name: 'Cloud' }));
    const menu = screen.getByRole('menu', { name: 'Folder Cloud' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'New folder' }));
    expect(on.addSection).toHaveBeenCalledWith(3);

    // Deleting it asks first, counting its folders and its pages
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Cloud' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete folder…' }));
    expect(screen.getByText(/its 1 folder and its 1 page\?/)).toBeTruthy();
  });
});

describe('the path to a page', () => {
  it('names its folder, every page above it, the top one first, then the page', () => {
    expect(pagePath(notebook(), 3)).toEqual({
      folders: ['Diagrams'],
      ancestors: [
        { id: 1, title: 'Gallery' },
        { id: 2, title: 'Service' },
      ],
      title: 'Orders',
    });
    expect(pagePath(notebook(), 6)).toEqual({
      folders: ['Notes'],
      ancestors: [],
      title: 'Meeting',
    });
    expect(pagePath(notebook(), 99)).toEqual({ folders: [], ancestors: [], title: '' });
    expect(pagePath(nested(), 7).folders).toEqual(['Diagrams', 'Cloud', 'AWS']);
  });

  it('stops at a page already met, so a broken parent chain cannot loop', () => {
    const looped = notebook();
    looped.pages = looped.pages.map((entry) => (entry.id === 1 ? { ...entry, parent: 3 } : entry));

    expect(pagePath(looped, 3).ancestors.map((entry) => entry.id)).toEqual([1, 2]);
  });
});

describe('where a new page goes', () => {
  it('in the current page’s folder, else the first', () => {
    expect(newPageFolder(notebook(), 6)).toBe(2);
    expect(newPageFolder(notebook(), 99)).toBe(1);
  });

  it('right after the current page and its subpages, at its level', () => {
    // Made at the folder's end, as the API makes it
    const made = withPage(notebook(), page(7, 0, 'Untitled', { ord: 99 }));

    const afterService = newPageTarget(made, 7, 2);
    expect(afterService).toEqual({ section: 1, index: 4, depth: 1 });
    const order = afterService ? movePage(made, 7, afterService) : undefined;
    const pages = order?.pages.filter((entry) => entry.section === 1);
    expect(pages?.map((entry) => entry.id)).toEqual([1, 2, 3, 4, 7, 5]);
    // Under Service's parent, beside it
    expect(pages?.find((entry) => entry.id === 7)?.parent).toBe(1);

    expect(newPageTarget(made, 7, 5)).toBeUndefined();
    expect(newPageTarget(made, 7, 6)).toBeUndefined();
  });
});

describe('the page tree', () => {
  it('shows the folders and their pages, the current one marked, and folds a folder', () => {
    render(
      <PageTree
        notebook={notebook()}
        page={3}
        on={handlers()}
        save="saved"
        project="Shop"
        {...SEARCH}
      />,
    );

    expect(names()).toEqual([
      'Diagrams',
      'Gallery',
      'Service',
      'Orders',
      'Payments',
      'Retro',
      'Notes',
      'Meeting',
    ]);
    expect(screen.getByRole('button', { name: 'Orders' }).closest('li')?.ariaCurrent).toBe('page');
    expect(screen.getByText('Saved')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Notes' }));
    expect(names()).not.toContain('Meeting');
    fireEvent.keyDown(screen.getByRole('button', { name: 'Notes' }), { key: 'ArrowRight' });
    expect(names()).toContain('Meeting');
  });

  it('keeps a drop where its line is between two folders, in a block’s padding', () => {
    const on = handlers();
    render(
      <PageTree notebook={notebook()} page={3} on={on} save="saved" project="Shop" {...SEARCH} />,
    );
    const rowOf = (name: string): Element => {
      const row = screen.getByRole('button', { name }).closest('li');

      if (!row) {
        throw new Error(`no row ${name}`);
      }

      return row;
    };
    const block = rowOf('Gallery').closest('.page-tree-block');

    if (!block) {
      throw new Error('no block');
    }

    // Nothing dragged: the padding takes no drop (fireEvent gives false once it is accepted)
    expect(fireEvent.dragOver(block)).toBe(true);

    fireEvent.dragStart(rowOf('Notes'), { dataTransfer: { setData: vi.fn() } });
    fireEvent.dragOver(rowOf('Diagrams'));
    expect(block.querySelectorAll('.page-tree-drop')).toHaveLength(1);
    expect(fireEvent.dragOver(block)).toBe(false);
    expect(block.querySelectorAll('.page-tree-drop')).toHaveLength(1);
    fireEvent.drop(block);
    expect(on.arrange).toHaveBeenCalledOnce();
  });

  it('makes a database page from +', () => {
    const on = handlers();
    render(
      <PageTree notebook={notebook()} page={2} on={on} save="saved" project="Shop" {...SEARCH} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'New page' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Database' }));
    expect(on.addPage).toHaveBeenCalledWith(1, undefined, { kind: 'database', after: 2 });
  });

  it('makes a whiteboard after the current page from +, its title then ready to type', () => {
    const on = handlers();
    const before = notebook();
    const { rerender } = render(
      <PageTree notebook={before} page={2} on={on} save="saved" project="Shop" {...SEARCH} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'New page' }));
    const menu = screen.getByRole('menu', { name: 'New page' });
    expect(within(menu).queryByRole('menuitem', { name: 'Note page' })).toBeNull();
    expect(within(menu).getByRole('menuitem', { name: 'Database' })).toBeTruthy();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Whiteboard' }));
    // Put after Service by the engine, in the step of its making: no move of its own to undo
    expect(on.addPage).toHaveBeenCalledWith(1, undefined, { after: 2 });

    // The API's page comes: its title being typed
    const after = withPage(before, page(7, 0, 'Untitled', { ord: 99 }));
    rerender(
      <PageTree notebook={after} page={7} on={on} save="saved" project="Shop" {...SEARCH} />,
    );
    expect(on.arrange).not.toHaveBeenCalled();
    const field = screen.getByRole('textbox', { name: 'Page title' });
    fireEvent.change(field, { target: { value: 'Checkout' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(on.renamePage).toHaveBeenCalledWith(7, 'Checkout');
  });

  it('opens a folder’s menu: a new page, rename, colours, delete asked first', () => {
    const on = handlers();
    render(
      <PageTree notebook={notebook()} page={1} on={on} save="saving" project="Shop" {...SEARCH} />,
    );

    fireEvent.contextMenu(screen.getByRole('button', { name: 'Notes' }));
    const menu = screen.getByRole('menu', { name: 'Folder Notes' });
    expect(within(menu).getByRole('menuitemradio', { name: 'Colour Amber' })).toBeTruthy();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Delete folder…' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(on.deleteSection).toHaveBeenCalledWith(2);

    fireEvent.click(screen.getByRole('button', { name: 'New whiteboard in Notes' }));
    expect(on.addPage).toHaveBeenCalledWith(2, undefined);
  });
});

describe('the project’s menu', () => {
  // As the page does once the board is shown
  beforeAll(loadProjectMenu);

  it('renames in place, and greys the desktop’s commands in a browser', () => {
    const onRename = vi.fn(() => Promise.resolve());
    const onAgents = vi.fn();
    render(<ProjectMenu project="Shop" onRename={onRename} onAgents={onAgents} />);

    fireEvent.click(screen.getByRole('button', { name: 'Project Shop' }));
    const menu = screen.getByRole('menu', { name: 'Project' });
    expect(within(menu).getByRole('menuitem', { name: 'New project…' })).toHaveProperty(
      'disabled',
      true,
    );
    expect(within(menu).getByRole('menuitem', { name: 'Save a copy…' })).toHaveProperty(
      'disabled',
      true,
    );
    expect(within(menu).getByRole('menuitem', { name: 'Open the example' })).toHaveProperty(
      'disabled',
      true,
    );
    // The variables are pages of the tree: the menu has no entry for them
    expect(within(menu).queryByRole('menuitem', { name: 'Variables' })).toBeNull();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Agents' }));
    expect(onAgents).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Project Shop' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename project' }));
    const field = screen.getByRole('textbox', { name: 'Project name' });
    fireEvent.change(field, { target: { value: 'Shop 2' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onRename).toHaveBeenCalledWith('Shop 2');
  });

  it('offers the desktop app’s commands, its recent projects and its update', () => {
    const onCommand = vi.fn();
    render(
      <ProjectMenu
        project="Shop"
        desktop={{
          desktop: true,
          recent: [
            { path: 'a.applied', name: 'Shop', open: true },
            { path: 'b.applied', name: 'Studies' },
          ],
          version: '0.3.0',
          update: { state: 'ready', version: '0.3.1' },
        }}
        onCommand={onCommand}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Project Shop' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Recent' }));
    const recent = screen.getByRole('menu', { name: 'Recent' });
    expect(within(recent).getByRole('menuitem', { name: 'Shop' })).toHaveProperty('disabled', true);
    fireEvent.click(within(recent).getByRole('menuitem', { name: 'Studies' }));
    expect(onCommand).toHaveBeenCalledWith('recent', 'b.applied');

    fireEvent.click(screen.getByRole('button', { name: 'Project Shop' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Open the example' }));
    expect(onCommand).toHaveBeenCalledWith('example', undefined);

    fireEvent.click(screen.getByRole('button', { name: 'Project Shop' }));
    expect(screen.getByRole('menuitem', { name: 'Applied 0.3.0: Update ready' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Restart to update to 0.3.1' }));
    expect(onCommand).toHaveBeenCalledWith('update', undefined);
  });
});
