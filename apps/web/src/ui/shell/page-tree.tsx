// The page tree, the shell's left column (docs/specs/whiteboard-shell.md, §1 and §2): one tree,
// the notebook's sections as its folders (their colour the tint of their icon), each with its
// pages and subpages under it. At its top the project's name (its menu, project-menu.tsx), the
// search (Ctrl+K) and + (New page: Whiteboard, the other kinds greyed "Later", and Folder); at its
// foot the saving's state. A new whiteboard goes in the current page's folder, right after the
// current page, its title ready to type in its row.
//
// The rows keep what the lists did (docs/specs/page-tree.md, notebook-lists.tsx): a click opens a
// page (a folder folds or unfolds), a double click or F2 renames in place, the chevron folds (Alt
// with the subpages too), ← and → fold and unfold, ↑ and ↓ move, Tab and Shift+Tab indent and
// outdent, Delete deletes (asking first when a page holds subpages, and always for a folder); a
// right-click or the row's "⋯" opens the lists' menu (list-menu.tsx); the row's + makes a
// whiteboard inside it. A drag arranges: a folder among the folders, a page among the pages of
// any folder (its subpages with it), as deep as the pointer is far right, or onto a folder's row
// (first in it). A folder or a page held under a dragged page unfolds after a moment.
//
// A page's fold is kept in the project (its `folded`); a folder's lives in this component, for
// the session only: the sections have no field for it, and the spec changes no data.
import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import { DEFAULT_PAGE_TITLE, MAX_TITLE_LENGTH } from '@applied/contracts/title';
import type { Notebook, NotebookOrder, NotebookPage } from '../../api/notebook.js';
import type { ProjectCommand, ProjectInfo } from '../../api/project.js';
import {
  ancestorsOf,
  indentPage,
  movePage,
  moveSection,
  moveToSection,
  outdentPage,
  sectionPages,
  subtreeOf,
  MAX_PAGE_DEPTH,
  PAGE_DRAG_TYPE,
} from '../../board/notebook.js';
import type { SaveState } from '../../board/shell-store.js';
import {
  AddIcon,
  DeleteIcon,
  FoldIcon,
  IndentIcon,
  MoveToIcon,
  OpenPageIcon,
  OutdentIcon,
  RenameIcon,
  UnfoldIcon,
  ViewPageIcon,
} from '../icons.js';
import { ListMenu, type MenuEntry } from '../list-menu.js';
import { PageTypeIcon } from '../page-type-icons.js';
import {
  FOLDER_COLOUR_NAMES,
  TREE_INDENT_PX,
  TREE_PAD_PX,
  folderColour,
  newPageFolder,
  newPageTarget,
  treeLevel,
  treeRows,
  type TreeRow,
} from './page-tree-rows.js';
import { ProjectMenu } from './project-menu.js';
import {
  BoardKindIcon,
  DatabaseKindIcon,
  FolderIcon,
  NewFolderIcon,
  NoteKindMenuIcon,
  TreeFoldIcon,
  TreeMoreIcon,
  TreePlusIcon,
  TreeSearchIcon,
} from './tree-icons.js';
import './page-tree.css';

// How long a dragged page is held over a folded row before it unfolds, in ms
const UNFOLD_HOLD_MS = 600;

/** What the saving's state says at the tree's foot (as the title bar said it). */
export const SAVE_WORDS: Record<SaveState, string> = {
  saved: 'Saved',
  saving: 'Saving…',
  offline: 'Offline',
  failed: 'Changes not saved',
};

/**
 * PageTreeHandlers
 *
 * Usage:  what the tree asks of the notebook: the engine's NotebookActions, the same as the
 * lists' NotebookHandlers (notebook-lists.tsx), so `engine.notebook` is given as it is.
 */
export interface PageTreeHandlers {
  openPage: (id: number) => void;
  addSection: () => void;
  addPage: (section: number, parent?: number, type?: string) => void;
  renameSection: (id: number, name: string) => void;
  recolourSection: (id: number, colour: number) => void;
  deleteSection: (id: number) => void;
  renamePage: (id: number, title: string) => Promise<void>;
  deletePage: (id: number) => void;
  arrange: (order: NotebookOrder) => void;
  foldPage: (id: number, folded: boolean) => void;
  /** A view of a Database page's model (docs/specs/database-model-pages.md, item 2). */
  addView?: (main: number) => void;
}

/**
 * PageTreeProps
 *
 * Usage:  what the tree takes: the notebook and the page shown, what it asks of the notebook
 * (`on`), the saving's state, the project (its name, whether the board is shown, the desktop
 * app's project, a new name saved, a project command handed to the desktop app, the agents'
 * panel opened or closed and whether it is open), and the search opened (Ctrl+K's field).
 */
export interface PageTreeProps {
  notebook: Notebook;
  page: number;
  on: PageTreeHandlers;
  save: SaveState;
  project: string;
  ready?: boolean;
  desktop?: ProjectInfo | undefined;
  onRenameProject?: ((name: string) => Promise<void>) | undefined;
  onCommand?: ((command: ProjectCommand, path?: string) => void) | undefined;
  agentsOpen?: boolean;
  onAgents?: (() => void) | undefined;
  onSearch: () => void;
}

// The main page a view shows the model of (docs/specs/database-model-pages.md), else undefined
const mainOf = (page: NotebookPage): number | undefined => {
  const model = page.settings?.['model'];
  return typeof model === 'number' ? model : undefined;
};

// What is being dragged, and where a drop would put it: a folder among the others, or a page
// among a folder's pages (counted without it), `into` when it is held over the folder's row
interface Dragged {
  kind: 'folder' | 'page';
  id: number;
}
type DropAt =
  | { kind: 'folder'; index: number }
  | { kind: 'page'; section: number; index: number; depth: number; into: boolean };

// The menu open: on a folder, a page, or the tree's empty space, at a point of the window; a
// deletion asked about first
interface OpenMenu {
  kind: 'folder' | 'page' | 'space';
  id: number;
  x: number;
  y: number;
  confirming: boolean;
}

// What was asked for and is awaited from the API: a page (moved after `after` once made) or a
// folder, found as the one not known before; its name is then ready to type
type Awaited =
  | { kind: 'page'; known: ReadonlySet<number>; after?: number }
  | { kind: 'folder'; known: ReadonlySet<number> };

/**
 * PageTree
 *
 * Args:    see PageTreeProps
 * Returns: the left column: the header, the tree, the saving's state
 */
export function PageTree({
  notebook,
  page,
  on,
  save,
  project,
  ready = true,
  desktop,
  onRenameProject,
  onCommand,
  agentsOpen = false,
  onAgents,
  onSearch,
}: PageTreeProps): ReactElement {
  const [foldedFolders, setFoldedFolders] = useState<ReadonlySet<number>>(() => new Set());
  const [renaming, setRenaming] = useState<{ kind: 'folder' | 'page'; id: number }>();
  const [menu, setMenu] = useState<OpenMenu>();
  const [newMenu, setNewMenu] = useState<{ x: number; y: number }>();
  const [dragged, setDragged] = useState<Dragged>();
  const [dropAt, setDropAt] = useState<DropAt>();
  // The folded row a dragged page is held over, unfolded after UNFOLD_HOLD_MS
  const holding = useRef<{ key: string; timer: number } | undefined>(undefined);
  // The page shown last: one newly shown unfolds the folder and the pages it is under
  const [shownLast, setShownLast] = useState(page);
  const unfoldedFor = useRef(page);
  // What was asked of the API and awaited, then the page made that goes after another
  const [awaited, setAwaited] = useState<Awaited>();
  const [placing, setPlacing] = useState<{ made: number; after: number }>();
  const placed = useRef<number | undefined>(undefined);
  const rows = treeRows(notebook, foldedFolders);
  const moving = new Set(dragged?.kind === 'page' ? subtreeOf(notebook, dragged.id) : []);
  const otherSections = notebook.sections.filter(
    (section) => dragged?.kind !== 'folder' || section.id !== dragged.id,
  );
  const above = new Set(ancestorsOf(notebook, page).map((entry) => entry.id));
  const currentFolder = notebook.pages.find((entry) => entry.id === page)?.section;

  // A folder folded or unfolded, for the session
  const foldFolder = (id: number, folded: boolean): void => {
    setFoldedFolders((was) => {
      if (was.has(id) === folded) {
        return was;
      }

      const next = new Set(was);

      if (folded) {
        next.add(id);
      } else {
        next.delete(id);
      }

      return next;
    });
  };

  // The page shown changed: its folder unfolds at once (page-tree.md, use case 5), during the
  // render as React advises for state that follows a prop
  if (shownLast !== page) {
    setShownLast(page);
    const shown = notebook.pages.find((entry) => entry.id === page);

    if (shown && foldedFolders.has(shown.section)) {
      foldFolder(shown.section, false);
    }
  }

  // ... and the pages above it, folded in the project, are asked to unfold
  useEffect(() => {
    if (unfoldedFor.current === page) {
      return;
    }

    unfoldedFor.current = page;

    for (const parent of ancestorsOf(notebook, page)) {
      if (parent.folded === true) {
        on.foldPage(parent.id, false);
      }
    }
  }, [page, notebook, on]);

  // What was asked for has come: its name ready to type, a page then put after the one it follows
  if (awaited) {
    const made =
      awaited.kind === 'folder'
        ? notebook.sections.find((section) => !awaited.known.has(section.id))?.id
        : notebook.pages.find((entry) => !awaited.known.has(entry.id))?.id;

    if (made !== undefined) {
      setAwaited(undefined);
      setRenaming({ kind: awaited.kind, id: made });

      if (awaited.kind === 'page' && awaited.after !== undefined) {
        setPlacing({ made, after: awaited.after });
      }
    }
  }

  useEffect(() => {
    if (!placing || placed.current === placing.made) {
      return;
    }

    placed.current = placing.made;
    const target = newPageTarget(notebook, placing.made, placing.after);
    const order = target ? movePage(notebook, placing.made, target) : undefined;

    if (order) {
      on.arrange(order);
    }
  }, [placing, notebook, on]);

  // A whiteboard made in a folder, under a page or after one; its title then ready to type
  const addWhiteboard = (section: number, place: { parent?: number; after?: number }): void => {
    setAwaited({
      kind: 'page',
      known: new Set(notebook.pages.map((entry) => entry.id)),
      ...(place.after === undefined ? {} : { after: place.after }),
    });
    foldFolder(section, false);

    if (place.parent !== undefined) {
      on.foldPage(place.parent, false);
    }

    on.addPage(section, place.parent, 'whiteboard');
  };

  // The header's + and N: a whiteboard in the current page's folder, right after it
  const newWhiteboard = (): void => {
    const section = newPageFolder(notebook, page);

    if (section !== undefined) {
      addWhiteboard(section, currentFolder === section ? { after: page } : {});
    }
  };

  const newFolder = (): void => {
    setAwaited({
      kind: 'folder',
      known: new Set(notebook.sections.map((section) => section.id)),
    });
    on.addSection();
  };

  const stopHolding = (): void => {
    if (holding.current) {
      window.clearTimeout(holding.current.timer);
      holding.current = undefined;
    }
  };

  // A folded row held under a dragged page: unfolded after a moment
  const hold = (key: string, unfold: () => void): void => {
    if (holding.current?.key === key) {
      return;
    }

    stopHolding();
    holding.current = {
      key,
      timer: window.setTimeout(() => {
        holding.current = undefined;
        unfold();
      }, UNFOLD_HOLD_MS),
    };
  };

  const endDrag = (): void => {
    stopHolding();
    setDragged(undefined);
    setDropAt(undefined);
  };

  const arrange = (order: NotebookOrder | undefined): void => {
    if (order) {
      on.arrange(order);
    }
  };

  // A page and its subpages folded or unfolded, those of its subpages too when `deep`
  const foldPage = (id: number, folded: boolean, deep: boolean): void => {
    const owner = notebook.pages.find((entry) => entry.id === id);
    const listed = owner ? sectionPages(notebook, owner.section) : [];

    for (const each of deep ? subtreeOf(notebook, id) : [id]) {
      const index = listed.findIndex((entry) => entry.page.id === each);
      const next = listed[index + 1];

      if (next && next.depth > (listed[index]?.depth ?? 0)) {
        on.foldPage(each, folded);
      }
    }
  };

  // Deleting a page: at once, or asked first when it holds subpages or views
  const askDelete = (id: number, x: number, y: number): void => {
    if (notebook.pages.length <= 1) {
      return;
    }

    if (
      notebook.pages.some((other) => other.parent === id) ||
      notebook.pages.some((other) => mainOf(other) === id)
    ) {
      setMenu({ kind: 'page', id, x, y, confirming: true });
    } else {
      on.deletePage(id);
    }
  };

  // The tree's names, in order: ↑ and ↓ move among them
  const names = (from: HTMLElement): HTMLElement[] =>
    Array.from(
      from.closest('.page-tree-list')?.querySelectorAll<HTMLElement>('.page-tree-name') ?? [],
    );

  // The keys of a focused row (page-tree.md, Key functionality 5)
  const rowKeys = (event: KeyboardEvent<HTMLElement>, row: TreeRow): void => {
    const list = names(event.currentTarget);
    const at = list.indexOf(event.currentTarget);
    const focusRow = (match: (other: TreeRow) => boolean): void => {
      const index = rows.findIndex(match);
      list[index]?.focus();
    };

    switch (event.key) {
      case 'ArrowDown':
        list[at + 1]?.focus();
        break;
      case 'ArrowUp':
        list[at - 1]?.focus();
        break;
      case 'ArrowRight':
        if (row.kind === 'folder' ? row.folded : row.fold === 'folded') {
          if (row.kind === 'folder') {
            foldFolder(row.section.id, false);
          } else {
            on.foldPage(row.page.id, false);
          }
        } else if (row.kind === 'folder' ? row.pages > 0 : row.fold === 'open') {
          list[at + 1]?.focus();
        }

        break;
      case 'ArrowLeft':
        if (row.kind === 'folder') {
          foldFolder(row.section.id, true);
        } else if (row.fold === 'open') {
          on.foldPage(row.page.id, true);
        } else if (row.page.parent !== 0 && row.depth > 0) {
          focusRow((other) => other.kind === 'page' && other.page.id === row.page.parent);
        } else {
          focusRow((other) => other.kind === 'folder' && other.section.id === row.section);
        }

        break;
      case 'Tab':
        if (row.kind !== 'page') {
          return;
        }

        arrange(
          event.shiftKey ? outdentPage(notebook, row.page.id) : indentPage(notebook, row.page.id),
        );
        break;
      case 'Delete': {
        const box = event.currentTarget.getBoundingClientRect();

        if (row.kind === 'page') {
          askDelete(row.page.id, box.left, box.bottom);
        } else if (notebook.sections.length > 1) {
          setMenu({
            kind: 'folder',
            id: row.section.id,
            x: box.left,
            y: box.bottom,
            confirming: true,
          });
        }

        break;
      }
      case 'ContextMenu': {
        const box = event.currentTarget.getBoundingClientRect();
        setMenu({
          kind: row.kind,
          id: row.kind === 'folder' ? row.section.id : row.page.id,
          x: box.left,
          y: box.bottom,
          confirming: false,
        });
        break;
      }
      default:
        return;
    }

    event.preventDefault();
  };

  // The pages of a folder a dragged page would go among (without it and its subpages)
  const restOf = (section: number): number[] =>
    sectionPages(notebook, section)
      .map((entry) => entry.page.id)
      .filter((id) => !moving.has(id));

  const drop = (event: DragEvent): void => {
    event.preventDefault();

    if (dragged && dropAt) {
      if (dragged.kind === 'folder' && dropAt.kind === 'folder') {
        arrange(moveSection(notebook, dragged.id, dropAt.index));
      } else if (dragged.kind === 'page' && dropAt.kind === 'page') {
        arrange(
          movePage(notebook, dragged.id, {
            section: dropAt.section,
            index: dropAt.index,
            depth: dropAt.depth,
          }),
        );
      }
    }

    endDrag();
  };

  // Over a folder's row: a folder goes before or after it, a page into it (first)
  const overFolder = (
    event: DragEvent<HTMLElement>,
    row: Extract<TreeRow, { kind: 'folder' }>,
  ): void => {
    if (!dragged) {
      return;
    }

    event.preventDefault();

    if (dragged.kind === 'page') {
      setDropAt({ kind: 'page', section: row.section.id, index: 0, depth: 0, into: true });

      if (row.folded) {
        hold(`folder-${String(row.section.id)}`, () => {
          foldFolder(row.section.id, false);
        });
      } else {
        stopHolding();
      }

      return;
    }

    if (row.section.id === dragged.id) {
      return;
    }

    const box = event.currentTarget.getBoundingClientRect();
    const after = event.clientY > box.top + box.height / 2;
    const at = otherSections.findIndex((section) => section.id === row.section.id);
    setDropAt({ kind: 'folder', index: at + (after ? 1 : 0) });
  };

  // Over a page's row: a page goes before or after it, as deep as the pointer is far right
  const overPage = (
    event: DragEvent<HTMLElement>,
    row: Extract<TreeRow, { kind: 'page' }>,
  ): void => {
    if (dragged?.kind !== 'page' || moving.has(row.page.id)) {
      return;
    }

    event.preventDefault();
    const box = event.currentTarget.getBoundingClientRect();
    const after = event.clientY > box.top + box.height / 2;
    const rest = restOf(row.section);
    const hidden = row.fold === 'folded' ? subtreeOf(notebook, row.page.id) : [row.page.id];
    const last = hidden.filter((other) => !moving.has(other)).pop() ?? row.page.id;
    const at = after ? rest.indexOf(last) : rest.indexOf(row.page.id);

    if (row.fold === 'folded') {
      hold(`page-${String(row.page.id)}`, () => {
        on.foldPage(row.page.id, false);
      });
    } else {
      stopHolding();
    }

    const depth = Math.max(
      0,
      Math.min(
        MAX_PAGE_DEPTH,
        Math.floor((event.clientX - box.left - TREE_PAD_PX - TREE_INDENT_PX) / TREE_INDENT_PX),
      ),
    );
    setDropAt({
      kind: 'page',
      section: row.section,
      index: at + (after ? 1 : 0),
      depth,
      into: false,
    });
  };

  // The line showing where a drop would put what is dragged, at a level of the tree
  const marker = (key: string, level: number): ReactElement => (
    <li
      key={key}
      aria-hidden="true"
      className="page-tree-drop"
      style={{ marginLeft: TREE_PAD_PX + TREE_INDENT_PX * level }}
    />
  );

  const closeMenu = (): void => {
    setMenu(undefined);
  };
  // An item that closes the menu, then does what it says
  const item = (
    label: string,
    icon: ReactElement | undefined,
    onPick: () => void,
    more: Partial<Extract<MenuEntry, { kind: 'item' }>> = {},
  ): MenuEntry => ({
    kind: 'item',
    label,
    icon,
    ...more,
    onPick: () => {
      closeMenu();
      onPick();
    },
  });
  const separator: MenuEntry = { kind: 'separator' };

  const folderMenu = (open: OpenMenu): { label: string; entries: MenuEntry[] } | undefined => {
    const section = notebook.sections.find((candidate) => candidate.id === open.id);

    if (!section) {
      return undefined;
    }

    const label = `Folder ${section.name}`;

    if (open.confirming) {
      return {
        label,
        entries: [
          {
            kind: 'element',
            key: 'question',
            element: (
              <p className="notebook-confirm">
                Delete “{section.name}” and its {String(sectionPages(notebook, section.id).length)}{' '}
                pages?
              </p>
            ),
          },
          item(
            'Delete',
            <DeleteIcon />,
            () => {
              on.deleteSection(section.id);
            },
            { danger: true },
          ),
          item('Cancel', undefined, () => undefined),
        ],
      };
    }

    return {
      label,
      entries: [
        item('New page', <AddIcon />, () => {
          addWhiteboard(section.id, {});
        }),
        item(
          'Rename',
          <RenameIcon />,
          () => {
            setRenaming({ kind: 'folder', id: section.id });
          },
          { shortcut: 'F2', keys: 'F2' },
        ),
        {
          kind: 'element',
          key: 'colours',
          element: (
            <div className="notebook-swatches" role="group" aria-label="Colour">
              {FOLDER_COLOUR_NAMES.map((name, colour) => (
                <button
                  key={name}
                  type="button"
                  role="menuitemradio"
                  aria-checked={section.colour === colour}
                  aria-label={`Colour ${name}`}
                  className="notebook-swatch"
                  style={{ background: folderColour(colour) }}
                  onClick={() => {
                    on.recolourSection(section.id, colour);
                    closeMenu();
                  }}
                />
              ))}
            </div>
          ),
        },
        separator,
        {
          kind: 'item',
          label: 'Delete folder…',
          icon: <DeleteIcon />,
          shortcut: 'Del',
          keys: 'Delete',
          danger: true,
          disabled: notebook.sections.length <= 1,
          onPick: () => {
            setMenu({ ...open, confirming: true });
          },
        },
      ],
    };
  };

  const pageMenu = (open: OpenMenu): { label: string; entries: MenuEntry[] } | undefined => {
    const target = notebook.pages.find((candidate) => candidate.id === open.id);

    if (!target) {
      return undefined;
    }

    const name = target.title === '' ? DEFAULT_PAGE_TITLE : target.title;
    const label = `Page ${name}`;
    const views = notebook.pages.filter((other) => mainOf(other) === target.id).length;
    // The views go with the main page: they are not among the subpages moving up a level
    const subpages = notebook.pages.filter(
      (other) => other.parent === target.id && mainOf(other) !== target.id,
    ).length;

    if (open.confirming) {
      return {
        label,
        entries: [
          {
            kind: 'element',
            key: 'question',
            element:
              views > 0 ? (
                <p className="notebook-confirm">
                  Delete “{name}” and its {String(views)} {views === 1 ? 'view' : 'views'}? Ctrl+Z
                  brings them back.
                </p>
              ) : (
                <p className="notebook-confirm">
                  Delete “{name}”? Its {String(subpages)}{' '}
                  {subpages === 1 ? 'subpage moves' : 'subpages move'} up a level. Ctrl+Z brings it
                  back.
                </p>
              ),
          },
          item(
            'Delete',
            <DeleteIcon />,
            () => {
              on.deletePage(target.id);
            },
            { danger: true },
          ),
          item('Cancel', undefined, () => undefined),
        ],
      };
    }

    const row = rows.find((other) => other.kind === 'page' && other.page.id === target.id);
    const depth = row?.kind === 'page' ? row.depth : 0;
    const others = notebook.sections.filter((section) => section.id !== target.section);
    const entries: MenuEntry[] = [
      item(
        'Open',
        <OpenPageIcon />,
        () => {
          on.openPage(target.id);
        },
        { shortcut: 'Enter', keys: 'Enter' },
      ),
      separator,
      item(
        'New subpage',
        <AddIcon />,
        () => {
          addWhiteboard(target.section, { parent: target.id });
        },
        { disabled: depth >= MAX_PAGE_DEPTH },
      ),
      // A Database page's view (database-model-pages.md, item 2): of its main page
      ...(target.diagram === 'database' && on.addView
        ? [
            item('New view', <ViewPageIcon />, () => {
              on.addView?.(mainOf(target) ?? target.id);
            }),
          ]
        : []),
      item(
        'Rename',
        <RenameIcon />,
        () => {
          setRenaming({ kind: 'page', id: target.id });
        },
        { shortcut: 'F2', keys: 'F2' },
      ),
      separator,
      {
        kind: 'item',
        label: 'Move to folder',
        icon: <MoveToIcon />,
        disabled: others.length === 0,
        submenu: others.map((section) =>
          item(section.name, <FolderIcon color={folderColour(section.colour)} />, () => {
            arrange(moveToSection(notebook, target.id, section.id));
          }),
        ),
      },
      item(
        'Indent',
        <IndentIcon />,
        () => {
          arrange(indentPage(notebook, target.id));
        },
        { shortcut: 'Tab', keys: 'Tab', disabled: indentPage(notebook, target.id) === undefined },
      ),
      item(
        'Outdent',
        <OutdentIcon />,
        () => {
          arrange(outdentPage(notebook, target.id));
        },
        {
          shortcut: 'Shift+Tab',
          keys: 'Shift+Tab',
          disabled: outdentPage(notebook, target.id) === undefined,
        },
      ),
    ];

    if (row?.kind === 'page' && row.fold !== 'none') {
      entries.push(
        separator,
        item(
          'Fold all subpages',
          <FoldIcon />,
          () => {
            foldPage(target.id, true, true);
          },
          { shortcut: 'Alt+click' },
        ),
        item('Unfold all subpages', <UnfoldIcon />, () => {
          foldPage(target.id, false, true);
        }),
      );
    }

    entries.push(separator, {
      kind: 'item',
      label: subpages > 0 || views > 0 ? 'Delete page…' : 'Delete page',
      icon: <DeleteIcon />,
      shortcut: 'Del',
      keys: 'Delete',
      danger: true,
      disabled: notebook.pages.length <= 1,
      onPick: () => {
        closeMenu();
        askDelete(target.id, open.x, open.y);
      },
    });

    return { label, entries };
  };

  const spaceMenu = (): { label: string; entries: MenuEntry[] } => ({
    label: 'Pages',
    entries: [
      item('New whiteboard', <BoardKindIcon />, newWhiteboard, { shortcut: 'N' }),
      item('New folder', <NewFolderIcon />, newFolder),
      separator,
      item('Fold all folders', <FoldIcon />, () => {
        setFoldedFolders(new Set(notebook.sections.map((section) => section.id)));
      }),
      item(
        'Unfold all folders',
        <UnfoldIcon />,
        () => {
          setFoldedFolders(new Set());
        },
        { disabled: foldedFolders.size === 0 },
      ),
    ],
  });

  const opened =
    menu === undefined
      ? undefined
      : menu.kind === 'folder'
        ? folderMenu(menu)
        : menu.kind === 'page'
          ? pageMenu(menu)
          : spaceMenu();

  // The + menu: a whiteboard, the other kinds later, a folder (the canvas's New page menu)
  const newEntries: MenuEntry[] = [
    {
      kind: 'item',
      label: 'Whiteboard',
      icon: <BoardKindIcon />,
      shortcut: 'N',
      keys: 'N',
      onPick: () => {
        setNewMenu(undefined);
        newWhiteboard();
      },
    },
    {
      kind: 'item',
      label: 'Note page',
      icon: <NoteKindMenuIcon />,
      shortcut: 'Later',
      disabled: true,
    },
    {
      kind: 'item',
      label: 'Database',
      icon: <DatabaseKindIcon />,
      shortcut: 'Later',
      disabled: true,
    },
    separator,
    {
      kind: 'item',
      label: 'Folder',
      icon: <NewFolderIcon />,
      onPick: () => {
        setNewMenu(undefined);
        newFolder();
      },
    },
  ];

  // The rows, with the drop's line where it would go
  const items: ReactElement[] = [];
  const restIndex = new Map<number, number>();
  const restLength = new Map<number, number>();

  if (dropAt?.kind === 'page' && !dropAt.into) {
    const rest = restOf(dropAt.section);
    rest.forEach((id, index) => restIndex.set(id, index));
    restLength.set(dropAt.section, rest.length);
  }

  // The line at a folder's end, when a page would go last in it
  const endOfFolder = (section: number): void => {
    if (
      dropAt?.kind === 'page' &&
      !dropAt.into &&
      dropAt.section === section &&
      dropAt.index === restLength.get(section)
    ) {
      items.push(marker(`end-${String(section)}`, dropAt.depth + 1));
    }
  };

  let folderOfRows: number | undefined;

  for (const row of rows) {
    if (row.kind === 'folder') {
      if (folderOfRows !== undefined) {
        endOfFolder(folderOfRows);
      }

      folderOfRows = row.section.id;
      const at = otherSections.findIndex((section) => section.id === row.section.id);

      if (dropAt?.kind === 'folder' && dropAt.index === at) {
        items.push(marker(`before-folder-${String(row.section.id)}`, 0));
      }
    } else if (
      dropAt?.kind === 'page' &&
      !dropAt.into &&
      dropAt.section === row.section &&
      restIndex.get(row.page.id) === dropAt.index
    ) {
      items.push(marker(`before-page-${String(row.page.id)}`, dropAt.depth + 1));
    }

    items.push(
      <Row
        key={
          row.kind === 'folder' ? `folder-${String(row.section.id)}` : `page-${String(row.page.id)}`
        }
        row={row}
        current={row.kind === 'page' && row.page.id === page}
        holdsCurrent={
          row.kind === 'folder'
            ? row.folded && row.section.id === currentFolder
            : row.fold === 'folded' && above.has(row.page.id)
        }
        target={
          row.kind === 'folder' &&
          dropAt?.kind === 'page' &&
          dropAt.into &&
          dropAt.section === row.section.id
        }
        dragging={row.kind === 'page' && moving.has(row.page.id)}
        renaming={
          renaming?.kind === row.kind &&
          renaming.id === (row.kind === 'folder' ? row.section.id : row.page.id)
        }
        viewOf={row.kind === 'page' ? viewOfTitle(notebook, row.page) : undefined}
        onOpen={() => {
          if (row.kind === 'folder') {
            foldFolder(row.section.id, !row.folded);
          } else {
            on.openPage(row.page.id);
          }
        }}
        onFold={(deep) => {
          if (row.kind === 'folder') {
            foldFolder(row.section.id, !row.folded);
          } else {
            foldPage(row.page.id, row.fold === 'open', deep);
          }
        }}
        onKeys={(event) => {
          rowKeys(event, row);
        }}
        onStartRename={() => {
          setRenaming({
            kind: row.kind,
            id: row.kind === 'folder' ? row.section.id : row.page.id,
          });
        }}
        onRename={(name) => {
          setRenaming(undefined);

          if (name === undefined) {
            return;
          }

          if (row.kind === 'folder') {
            on.renameSection(row.section.id, name);
          } else {
            on.renamePage(row.page.id, name).catch(() => undefined);
          }
        }}
        onMenu={(x, y) => {
          setMenu({
            kind: row.kind,
            id: row.kind === 'folder' ? row.section.id : row.page.id,
            x,
            y,
            confirming: false,
          });
        }}
        onAdd={
          row.kind === 'folder'
            ? () => {
                addWhiteboard(row.section.id, {});
              }
            : row.depth < MAX_PAGE_DEPTH
              ? () => {
                  addWhiteboard(row.section, { parent: row.page.id });
                }
              : undefined
        }
        onDragStart={(event) => {
          if (row.kind === 'folder') {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', row.section.name);
            setDragged({ kind: 'folder', id: row.section.id });
            return;
          }

          // Moved within the tree, or copied out as a card or a link to the page
          event.dataTransfer.effectAllowed = 'copyMove';
          event.dataTransfer.setData('text/plain', row.page.title);
          event.dataTransfer.setData(PAGE_DRAG_TYPE, String(row.page.id));
          setDragged({ kind: 'page', id: row.page.id });
        }}
        onDragOver={(event) => {
          if (row.kind === 'folder') {
            overFolder(event, row);
          } else {
            overPage(event, row);
          }
        }}
        onDragEnd={endDrag}
      />,
    );
  }

  if (folderOfRows !== undefined) {
    endOfFolder(folderOfRows);
  }

  if (dropAt?.kind === 'folder' && dropAt.index === otherSections.length) {
    items.push(marker('folders-end', 0));
  }

  return (
    <nav
      className="page-tree"
      aria-label="Notebook"
      onContextMenu={(event) => {
        // A name being edited keeps the browser's menu (paste); nothing else in the tree does
        if (!(event.target instanceof HTMLInputElement)) {
          event.preventDefault();
        }
      }}
      onKeyDown={(event) => {
        // N, with the tree focused: a new whiteboard (the board's N, the note tool, is not asked)
        if (
          (event.key === 'n' || event.key === 'N') &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey &&
          !(event.target instanceof HTMLInputElement)
        ) {
          event.preventDefault();
          event.stopPropagation();
          newWhiteboard();
        }
      }}
    >
      <div className="page-tree-header">
        <ProjectMenu
          project={project}
          ready={ready}
          desktop={desktop}
          onRename={onRenameProject}
          onCommand={onCommand}
          agentsOpen={agentsOpen}
          onAgents={onAgents}
        />
        <button
          type="button"
          className="page-tree-action"
          aria-label="Search"
          title="Search or run a command (Ctrl+K)"
          aria-keyshortcuts="Control+K"
          onClick={onSearch}
        >
          <TreeSearchIcon />
        </button>
        <button
          type="button"
          className="page-tree-action"
          aria-label="New page"
          title="New page (N)"
          aria-haspopup="menu"
          aria-expanded={newMenu !== undefined}
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            setNewMenu(newMenu ? undefined : { x: box.left, y: box.bottom + 4 });
          }}
        >
          <TreePlusIcon />
        </button>
      </div>
      <div
        className="page-tree-scroll"
        onContextMenu={(event) => {
          event.preventDefault();
          setMenu({ kind: 'space', id: 0, x: event.clientX, y: event.clientY, confirming: false });
        }}
      >
        <ul
          className="page-tree-list"
          aria-label="Pages"
          onDragOver={(event) => {
            if (!dragged || event.target !== event.currentTarget) {
              return;
            }

            // Below the last row: at the end
            event.preventDefault();
            const last = notebook.sections[notebook.sections.length - 1];

            if (dragged.kind === 'folder') {
              setDropAt({ kind: 'folder', index: otherSections.length });
            } else if (last && !foldedFolders.has(last.id)) {
              setDropAt({
                kind: 'page',
                section: last.id,
                index: restOf(last.id).length,
                depth: 0,
                into: false,
              });
            }
          }}
          onDrop={drop}
        >
          {items}
        </ul>
      </div>
      <p className="page-tree-save" aria-live="polite" data-state={save}>
        <span className="page-tree-dot" aria-hidden="true" />
        {SAVE_WORDS[save]}
      </p>
      {newMenu && (
        <ListMenu
          x={newMenu.x}
          y={newMenu.y}
          label="New page"
          entries={newEntries}
          onClose={() => {
            setNewMenu(undefined);
          }}
        />
      )}
      {menu && opened && (
        <ListMenu
          x={menu.x}
          y={menu.y}
          label={opened.label}
          entries={opened.entries}
          onClose={closeMenu}
        />
      )}
    </nav>
  );
}

// A view's main page's title, for its mark's tooltip
function viewOfTitle(notebook: Notebook, entry: NotebookPage): string | undefined {
  const main = mainOf(entry);
  const page = main === undefined ? undefined : notebook.pages.find((one) => one.id === main);
  return page ? page.title || DEFAULT_PAGE_TITLE : undefined;
}

// A row of the tree, a folder's or a page's
function Row({
  row,
  current,
  holdsCurrent,
  target,
  dragging,
  renaming,
  viewOf,
  onOpen,
  onFold,
  onKeys,
  onStartRename,
  onRename,
  onMenu,
  onAdd,
  onDragStart,
  onDragOver,
  onDragEnd,
}: {
  row: TreeRow;
  current: boolean;
  holdsCurrent: boolean;
  target: boolean;
  dragging: boolean;
  renaming: boolean;
  viewOf: string | undefined;
  onOpen: () => void;
  onFold: (deep: boolean) => void;
  onKeys: (event: KeyboardEvent<HTMLElement>) => void;
  onStartRename: () => void;
  onRename: (name: string | undefined) => void;
  onMenu: (x: number, y: number) => void;
  onAdd: (() => void) | undefined;
  onDragStart: (event: DragEvent<HTMLElement>) => void;
  onDragOver: (event: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
}): ReactElement {
  const folder = row.kind === 'folder';
  const name = folder
    ? row.section.name
    : row.page.title === ''
      ? DEFAULT_PAGE_TITLE
      : row.page.title;
  const fold = folder ? (row.pages === 0 ? 'none' : row.folded ? 'folded' : 'open') : row.fold;
  const classes = ['page-tree-row', folder ? 'page-tree-folder' : 'page-tree-page'];

  if (dragging) {
    classes.push('page-tree-dragging');
  }

  if (holdsCurrent) {
    classes.push('page-tree-holds-current');
  }

  if (target) {
    classes.push('page-tree-target');
  }

  return (
    <li
      className={classes.join(' ')}
      aria-current={current ? 'page' : undefined}
      aria-level={treeLevel(row) + 1}
      aria-expanded={fold === 'none' ? undefined : fold === 'open'}
      style={{ paddingLeft: TREE_PAD_PX + TREE_INDENT_PX * treeLevel(row) }}
      draggable={!renaming}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onMenu(event.clientX, event.clientY);
      }}
    >
      {/* The chevron, or its room kept so the names line up (docs/specs/page-tree.md) */}
      {fold === 'none' ? (
        <span className="page-tree-fold" aria-hidden="true" />
      ) : (
        <button
          type="button"
          className={fold === 'open' ? 'page-tree-fold page-tree-fold-open' : 'page-tree-fold'}
          aria-label={`${fold === 'open' ? 'Fold' : 'Unfold'} ${name}`}
          tabIndex={-1}
          onClick={(event) => {
            onFold(event.altKey);
          }}
        >
          <TreeFoldIcon />
        </button>
      )}
      {row.kind === 'folder' ? (
        <span className="page-tree-kind" aria-hidden="true">
          <FolderIcon color={folderColour(row.section.colour)} />
        </span>
      ) : (
        <span
          className="page-tree-kind"
          aria-hidden={viewOf === undefined ? 'true' : undefined}
          title={viewOf === undefined ? undefined : `View of ${viewOf}`}
          data-testid={viewOf === undefined ? undefined : 'view-mark'}
        >
          <PageTypeIcon
            id={row.page.kind === 'diagram' ? (row.page.diagram ?? 'whiteboard') : row.page.kind}
            size={14}
          />
          {viewOf !== undefined && <ViewPageIcon />}
        </span>
      )}
      {renaming ? (
        <RenameField
          value={folder ? row.section.name : row.page.title}
          label={folder ? 'Folder name' : 'Page title'}
          onDone={onRename}
        />
      ) : (
        <button
          type="button"
          className="page-tree-name"
          onClick={onOpen}
          onPointerEnter={(event) => {
            // A name cut by the column's width shows whole in its tooltip
            const button = event.currentTarget;
            button.title = button.scrollWidth > button.clientWidth ? name : '';
          }}
          onDoubleClick={onStartRename}
          onKeyDown={(event) => {
            if (event.key === 'F2') {
              event.preventDefault();
              onStartRename();
              return;
            }

            onKeys(event);
          }}
        >
          {name}
        </button>
      )}
      {row.kind === 'page' && row.hides > 0 && (
        <span className="page-tree-hides" title={`${String(row.hides)} pages folded`}>
          {row.hides}
        </span>
      )}
      <span className="page-tree-row-actions">
        <button
          type="button"
          className="page-tree-row-action"
          aria-label={`More for ${folder ? 'folder' : 'page'} ${name}`}
          aria-haspopup="menu"
          tabIndex={-1}
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            onMenu(box.left, box.bottom);
          }}
        >
          <TreeMoreIcon />
        </button>
        {onAdd && (
          <button
            type="button"
            className="page-tree-row-action"
            aria-label={`New whiteboard in ${name}`}
            title="New whiteboard inside"
            tabIndex={-1}
            onClick={onAdd}
          >
            <TreePlusIcon size={13} />
          </button>
        )}
      </span>
    </li>
  );
}

// A name edited in place: Enter or leaving keeps it, Escape gives back the one before
function RenameField({
  value,
  label,
  onDone,
}: {
  value: string;
  label: string;
  onDone: (value: string | undefined) => void;
}): ReactElement {
  const [draft, setDraft] = useState(value);
  // Escape or Enter ends it once: the blur that follows changes nothing
  const [done, setDone] = useState(false);
  const finish = (kept: string | undefined): void => {
    if (!done) {
      setDone(true);
      onDone(kept);
    }
  };

  return (
    <input
      className="page-tree-rename"
      aria-label={label}
      value={draft}
      maxLength={MAX_TITLE_LENGTH}
      // The field replaces the name the person asked to rename: it takes the keyboard
      autoFocus
      onFocus={(event) => {
        event.currentTarget.select();
      }}
      onChange={(event) => {
        setDraft(event.currentTarget.value);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          finish(draft);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          finish(undefined);
        }

        // The tree's own keys (N) are not for the field
        event.stopPropagation();
      }}
      onBlur={() => {
        finish(draft);
      }}
    />
  );
}
