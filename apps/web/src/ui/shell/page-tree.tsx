// The page tree, the shell's left column (docs/specs/whiteboard-shell.md, §1 and §2; its look,
// docs/specs/page-tree-figma.md): one tree,
// the notebook's sections as its folders (their colour's swatch before their name), each with its
// pages and subpages under it. At its top the project's name (its menu, project-menu.tsx), the
// saving's state under it and the button that hides the tree; then the title "Pages" with the
// search and + (New page: Whiteboard and Folder). The search (Ctrl+F) puts its field in the title's
// place and its results in the pages' (tree-search.tsx; docs/specs/layers-and-modes.md, items 10
// to 18). A new whiteboard goes in the current page's folder, right after the
// current page, its title ready to type in its row.
//
// The rows keep what the lists did (docs/specs/page-tree.md, notebook-lists.tsx): a click opens a
// page (a folder folds or unfolds), a double click or F2 renames in place, the chevron folds (Alt
// with the subpages too), ← and → fold and unfold, ↑ and ↓ move, Tab and Shift+Tab indent and
// outdent, Delete deletes (asking first when a page holds subpages, and always for a folder); a
// right-click or the row's "⋯" opens the lists' menu (list-menu.tsx); the row's + makes a
// whiteboard inside it. A drag arranges: a folder among the folders, a page among the pages of
// any folder (its subpages with it), as deep as the pointer is far right, or onto a folder's row
// (first in it). A folder or a page held under a dragged page unfolds after a moment. Folders nest
// in folders and pages under pages without limit (docs/specs/page-tree-nesting.md): a folder is
// dropped before another (the upper half of its row) or into it (the lower half), never into
// itself or one of its own folders, and a folder's menu makes a folder inside it.
//
// A page's fold is kept in the project (its `folded`); a folder's lives in this component, for
// the session only: the sections have no field for it, and the spec changes no data.
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { DEFAULT_PAGE_TITLE, MAX_TITLE_LENGTH } from '@applied/contracts/title';
import type { Notebook, NotebookOrder, PageKind } from '../../api/notebook.js';
import type { ReplaceAsk } from '../../api/replace.js';
import type { NewPageOptions } from '../../board/board-engine.js';
import { isVariablesPage, usesWords, variablesPages } from '../../board/variables-home.js';
import type { ProjectCommand, ProjectInfo } from '../../api/project.js';
import {
  ancestorsOf,
  indentPage,
  canDeleteSection,
  movePage,
  moveSection,
  moveToSection,
  outdentPage,
  parentOf,
  sectionAncestors,
  sectionChildren,
  sectionPages,
  sectionSubtree,
  subtreeOf,
  PAGE_DRAG_TYPE,
  pageDragType,
} from '../../board/notebook.js';
import type { SaveState } from '../../board/shell-store.js';
import {
  AddIcon,
  DeleteIcon,
  FoldIcon,
  IndentIcon,
  ListsIcon,
  MoveToIcon,
  OpenPageIcon,
  OutdentIcon,
  RenameIcon,
  UnfoldIcon,
} from '../icons.js';
import type { Pick } from '../found-text.js';
import { loadedOnce } from '../loaded.js';
import { ListMenu, type MenuEntry } from '../list-menu.js';
import { PageIcon } from '../page-icon.js';
import {
  FOLDER_COLOUR_NAMES,
  TREE_INDENT_PX,
  TREE_PAD_PX,
  guideLines,
  levelIndent,
  folderColour,
  newPageFolder,
  treeLevel,
  treeRows,
  type TreeRow,
} from './page-tree-rows.js';
import { ProjectMenu } from './project-menu.js';
import {
  BoardKindIcon,
  FolderIcon,
  VariablesKindIcon,
  DatabaseKindIcon,
  NewFolderIcon,
  TreeFoldIcon,
  TreeMoreIcon,
  TreePlusIcon,
  TreeSearchIcon,
} from './tree-icons.js';
import './page-tree.css';

/** The search, outside the first script: fetched once the board is shown (board-page.tsx). */
export const treeSearch = loadedOnce(
  () => import('./tree-search.js').then((module) => module.TreeSearch),
  // The title's room, kept until then
  <div className="page-tree-title" />,
  {
    into: '.tree-search-field input',
    close: ({ onClose }) => {
      onClose();
    },
  },
);

// How long a dragged page is held over a folded row before it unfolds, in ms
const UNFOLD_HOLD_MS = 600;

/** What the saving's state says under the project's name. */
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
  addSection: (parent?: number) => void;
  addPage: (section: number, parent?: number, options?: NewPageOptions) => void;
  /** A variables page's lines moved to another; whether they all went. */
  moveLines?: (from: number, to: number) => Promise<boolean>;
  renameSection: (id: number, name: string) => void;
  recolourSection: (id: number, colour: number) => void;
  deleteSection: (id: number) => void;
  renamePage: (id: number, title: string) => Promise<void>;
  deletePage: (id: number) => void;
  arrange: (order: NotebookOrder) => void;
  foldPage: (id: number, folded: boolean) => void;
  replace: (ask: ReplaceAsk) => Promise<number>;
}

/**
 * PageTreeProps
 *
 * Usage:  what the tree takes: the notebook and the page shown, what it asks of the notebook
 * (`on`), the saving's state, the project (its name, whether the board is shown, the desktop
 * app's project, a new name saved, a project command handed to the desktop app, the agents'
 * panel opened or closed and whether it is open), the tree hidden (`onHide`), and the search: how
 * many times it was asked for since it was closed (`searching`, 0 while it is), `onSearch` to open
 * it, `onSearchClose`, and `onPick` for a result picked.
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
  onHide: () => void;
  searching?: number;
  onSearch: () => void;
  onSearchClose: () => void;
  onPick: (pick: Pick) => void;
  /** The page's layers, under the pages (docs/specs/layers-and-modes.md, item 20). */
  layers?: ReactNode;
}

// What is being dragged, and where a drop would put it: a folder among a folder's folders (counted
// without it; `into` when held over the folder's row, `before` the row the line is drawn above),
// or a page among a folder's pages (counted without it), `into` when it is held over the folder's
// row
interface Dragged {
  kind: 'folder' | 'page';
  id: number;
}
type DropAt =
  | { kind: 'folder'; parent: number; index: number; into: boolean; before?: number }
  | { kind: 'page'; section: number; index: number; depth: number; into: boolean };

// The menu open: on a folder, a page, or the tree's empty space, at a point of the window; a
// deletion asked about first
interface OpenMenu {
  kind: 'folder' | 'page' | 'space';
  id: number;
  x: number;
  y: number;
  confirming: boolean;
  // A variables page's lines in use: what the question says (docs/specs/variables-pages.md, 18)
  uses?: string;
}

// What was asked for and is awaited from the API: a page or a folder, found as the one not known
// before; its name is then ready to type
interface Awaited {
  kind: 'page' | 'folder';
  known: ReadonlySet<number>;
}

/**
 * PageTree
 *
 * Args:    see PageTreeProps
 * Returns: the left column: the header, then the pages or the search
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
  onHide,
  searching = 0,
  onSearch,
  onSearchClose,
  onPick,
  layers,
}: PageTreeProps): ReactElement {
  const [foldedFolders, setFoldedFolders] = useState<ReadonlySet<number>>(() => new Set());
  // Whether the search has words: its results then take the pages' place
  const [typed, setTyped] = useState(false);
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
  // What was asked of the API and awaited
  const [awaited, setAwaited] = useState<Awaited>();
  const rows = treeRows(notebook, foldedFolders);
  const moving = new Set(dragged?.kind === 'page' ? subtreeOf(notebook, dragged.id) : []);
  const movingFolders = new Set(
    dragged?.kind === 'folder' ? sectionSubtree(notebook, dragged.id) : [],
  );
  const above = new Set(ancestorsOf(notebook, page).map((entry) => entry.id));
  // The guide lines under the pages' icons, row by row (docs/specs/page-tree-sections.md,
  // revision 2)
  const guides = guideLines(rows);
  const currentFolder = notebook.pages.find((entry) => entry.id === page)?.section;
  // The current page's folder and the folders it lies in
  const currentFolders = new Set(
    currentFolder === undefined
      ? []
      : [currentFolder, ...sectionAncestors(notebook, currentFolder).map((entry) => entry.id)],
  );
  // Each folder's level in the tree, for the drop's line
  const folderLevels = new Map(
    rows.flatMap((row) => (row.kind === 'folder' ? [[row.section.id, row.level] as const] : [])),
  );
  // A folder's folders a dragged folder would go among (without it)
  const folderSiblings = (parent: number): number[] =>
    sectionChildren(notebook, parent)
      .map((section) => section.id)
      .filter((id) => id !== dragged?.id);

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

    if (shown) {
      for (const id of [
        shown.section,
        ...sectionAncestors(notebook, shown.section).map((entry) => entry.id),
      ]) {
        if (foldedFolders.has(id)) {
          foldFolder(id, false);
        }
      }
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

  // What was asked for has come: its name ready to type (a page made after another was put there
  // by the engine, in the step of its making: one undo takes it away)
  if (awaited) {
    const made =
      awaited.kind === 'folder'
        ? notebook.sections.find((section) => !awaited.known.has(section.id))?.id
        : notebook.pages.find((entry) => !awaited.known.has(entry.id))?.id;

    if (made !== undefined) {
      setAwaited(undefined);
      setRenaming({ kind: awaited.kind, id: made });
    }
  }

  // A whiteboard (or a page of another kind) made in a folder, under a page or after one; its title then
  // ready to type
  const addWhiteboard = (
    section: number,
    place: { parent?: number; after?: number },
    kind?: PageKind,
  ): void => {
    setAwaited({ kind: 'page', known: new Set(notebook.pages.map((entry) => entry.id)) });
    foldFolder(section, false);

    if (place.parent !== undefined) {
      on.foldPage(place.parent, false);
    }

    // Put after `after` by the engine, in the step of its making
    const options = {
      ...(kind ? { kind } : {}),
      ...(place.after === undefined ? {} : { after: place.after }),
    };

    if (Object.keys(options).length > 0) {
      on.addPage(section, place.parent, options);
    } else {
      on.addPage(section, place.parent);
    }
  };

  // The header's + and N: a whiteboard in the current page's folder, right after it; the same for a
  // variables page (docs/specs/variables-pages.md, item 1) and a database page
  // (docs/specs/database-diagram.md, item 1)
  const newPage = (kind?: PageKind): void => {
    const section = newPageFolder(notebook, page);

    if (section !== undefined) {
      addWhiteboard(section, currentFolder === section ? { after: page } : {}, kind);
    }
  };
  const newWhiteboard = (): void => {
    newPage();
  };
  const newVariables = (): void => {
    newPage('variables');
  };
  const newDatabase = (): void => {
    newPage('database');
  };

  const newFolder = (parent?: number): void => {
    setAwaited({
      kind: 'folder',
      known: new Set(notebook.sections.map((section) => section.id)),
    });

    if (parent === undefined) {
      on.addSection();
    } else {
      foldFolder(parent, false);
      on.addSection(parent);
    }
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

  // Deleting a page: at once, or asked first when it holds subpages, or when it is a variables page
  // whose lines objects or formulas use (docs/specs/variables-pages.md, item 18)
  const askDelete = (id: number, x: number, y: number): void => {
    if (notebook.pages.length <= 1) {
      return;
    }

    const parent = notebook.pages.some((other) => other.parent === id);
    const doomed = notebook.pages.find((candidate) => candidate.id === id);

    if (isVariablesPage(doomed)) {
      void import('../../api/line-lookups.js')
        .then((code) => code.fetchPageUses(id))
        .then(
          (uses) => {
            const words = usesWords(uses);

            if (words !== undefined || parent) {
              setMenu({
                kind: 'page',
                id,
                x,
                y,
                confirming: true,
                ...(words ? { uses: words } : {}),
              });
            } else {
              on.deletePage(id);
            }
          },
          () => {
            setMenu({ kind: 'page', id, x, y, confirming: true });
          },
        );
      return;
    }

    if (parent) {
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
        } else if (row.kind === 'folder' ? !row.empty : row.fold === 'open') {
          list[at + 1]?.focus();
        }

        break;
      case 'ArrowLeft':
        if (row.kind === 'folder') {
          const holder = parentOf(row.section);

          if (!row.folded && !row.empty) {
            foldFolder(row.section.id, true);
          } else if (holder !== 0) {
            focusRow((other) => other.kind === 'folder' && other.section.id === holder);
          }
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
        } else if (canDeleteSection(notebook, row.section.id)) {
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
        arrange(moveSection(notebook, dragged.id, { parent: dropAt.parent, index: dropAt.index }));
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

  // Over a folder's row: a folder goes before it (the upper half) or into it, last (the lower
  // half); a page into it (first)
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

    // Never into itself or one of its own folders
    if (movingFolders.has(row.section.id)) {
      setDropAt(undefined);
      return;
    }

    const box = event.currentTarget.getBoundingClientRect();

    if (event.clientY > box.top + box.height / 2) {
      setDropAt({
        kind: 'folder',
        parent: row.section.id,
        index: folderSiblings(row.section.id).length,
        into: true,
      });

      if (row.folded) {
        hold(`folder-${String(row.section.id)}`, () => {
          foldFolder(row.section.id, false);
        });
      }

      return;
    }

    stopHolding();
    const holder = parentOf(row.section);
    setDropAt({
      kind: 'folder',
      parent: holder,
      index: folderSiblings(holder).indexOf(row.section.id),
      into: false,
      before: row.section.id,
    });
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

    // The pointer's level, less the folder's: the depth asked under the folder
    const pointerLevel = Math.floor((event.clientX - box.left - TREE_PAD_PX) / TREE_INDENT_PX);
    const depth = Math.max(0, pointerLevel - (row.level - row.depth));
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
      style={{ marginLeft: levelIndent(level) }}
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
    const inside = new Set(sectionSubtree(notebook, section.id));
    const pages = notebook.pages.filter((entry) => inside.has(entry.section)).length;
    const folders = inside.size - 1;

    if (open.confirming) {
      return {
        label,
        entries: [
          {
            kind: 'element',
            key: 'question',
            element: (
              <p className="notebook-confirm">
                Delete “{section.name}”
                {folders > 0
                  ? `, its ${String(folders)} ${folders === 1 ? 'folder' : 'folders'}`
                  : ''}{' '}
                and its {String(pages)} {pages === 1 ? 'page' : 'pages'}?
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
        // A page of each kind made in this folder, as the header's + offers them
        item('New whiteboard', <BoardKindIcon />, () => {
          addWhiteboard(section.id, {});
        }),
        item('New variables page', <VariablesKindIcon />, () => {
          addWhiteboard(section.id, {}, 'variables');
        }),
        item('New database page', <DatabaseKindIcon />, () => {
          addWhiteboard(section.id, {}, 'database');
        }),
        item('New folder', <NewFolderIcon />, () => {
          newFolder(section.id);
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
          disabled: !canDeleteSection(notebook, section.id),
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
    const subpages = notebook.pages.filter((other) => other.parent === target.id).length;

    if (open.confirming) {
      return {
        label,
        entries: [
          {
            kind: 'element',
            key: 'question',
            element: (
              <p className="notebook-confirm">
                Delete “{name}”?
                {open.uses !== undefined &&
                  ` ${open.uses} They keep their last values; the formulas say what is gone.`}
                {subpages > 0 &&
                  ` Its ${String(subpages)} ${subpages === 1 ? 'subpage moves' : 'subpages move'} up a level.`}{' '}
                Ctrl+Z brings it back.
              </p>
            ),
          },
          // Its lines kept elsewhere first, when they are in use
          ...(open.uses !== undefined && on.moveLines
            ? variablesPages(notebook)
                .filter((other) => other.id !== target.id)
                .map((other) =>
                  item(
                    `Move its lines to “${other.title === '' ? DEFAULT_PAGE_TITLE : other.title}”, then delete`,
                    <VariablesKindIcon />,
                    () => {
                      void on.moveLines?.(target.id, other.id).then((moved) => {
                        if (moved) {
                          on.deletePage(target.id);
                        }
                      });
                    },
                  ),
                )
            : []),
          item(
            open.uses === undefined ? 'Delete' : 'Delete all the same',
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
      item('New subpage', <AddIcon />, () => {
        addWhiteboard(target.section, { parent: target.id });
      }),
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
      label: subpages > 0 ? 'Delete page…' : 'Delete page',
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
      item('New variables page', <VariablesKindIcon />, newVariables),
      item('New database page', <DatabaseKindIcon />, newDatabase),
      item('New folder', <NewFolderIcon />, () => {
        newFolder();
      }),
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

  // The + menu: a page of each kind or a folder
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
      label: 'Variables',
      icon: <VariablesKindIcon />,
      onPick: () => {
        setNewMenu(undefined);
        newVariables();
      },
    },
    {
      kind: 'item',
      label: 'Database',
      icon: <DatabaseKindIcon />,
      onPick: () => {
        setNewMenu(undefined);
        newDatabase();
      },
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
  // Where each top-level folder's rows start among the items: they are grouped by folder, so
  // that its pinned rows leave the top with it (docs/specs/page-tree-sections.md, revision 2)
  const starts: { at: number; folder: number }[] = [];
  // Where the branch of each page right in such a folder starts, and where one ends on a folder: an open
  // page stays at the top while its own subpages pass, then leaves with the last of them
  const branches = new Map<number, number | undefined>();
  const restIndex = new Map<number, number>();
  // A page going last in its folder: the line after the folder's last row (its folders' too)
  let endAfter = -1;
  let endLevel = 0;

  if (dropAt?.kind === 'page' && !dropAt.into) {
    const rest = restOf(dropAt.section);
    rest.forEach((id, index) => restIndex.set(id, index));

    if (dropAt.index === rest.length) {
      const inside = new Set(sectionSubtree(notebook, dropAt.section));
      rows.forEach((row, at) => {
        if (inside.has(row.kind === 'folder' ? row.section.id : row.section)) {
          endAfter = at;
        }
      });
      endLevel = (folderLevels.get(dropAt.section) ?? 0) + 1 + dropAt.depth;
    }
  }

  for (const [place, row] of rows.entries()) {
    if (row.kind === 'folder' && row.level === 0) {
      starts.push({ at: items.length, folder: row.section.id });
    }

    if (treeLevel(row) === 1) {
      branches.set(items.length, row.kind === 'page' ? row.page.id : undefined);
    }

    if (row.kind === 'folder') {
      if (dropAt?.kind === 'folder' && !dropAt.into && dropAt.before === row.section.id) {
        items.push(marker(`before-folder-${String(row.section.id)}`, row.level));
      }
    } else if (
      dropAt?.kind === 'page' &&
      !dropAt.into &&
      dropAt.section === row.section &&
      restIndex.get(row.page.id) === dropAt.index
    ) {
      items.push(
        marker(`before-page-${String(row.page.id)}`, row.level - row.depth + dropAt.depth),
      );
    }

    items.push(
      <Row
        key={
          row.kind === 'folder' ? `folder-${String(row.section.id)}` : `page-${String(row.page.id)}`
        }
        row={row}
        current={row.kind === 'page' && row.page.id === page}
        guides={guides[place] ?? []}
        holdsCurrent={
          row.kind === 'folder'
            ? row.folded && currentFolders.has(row.section.id)
            : row.fold === 'folded' && above.has(row.page.id)
        }
        target={
          row.kind === 'folder' &&
          dropAt?.into === true &&
          (dropAt.kind === 'page' ? dropAt.section : dropAt.parent) === row.section.id
        }
        dragging={row.kind === 'page' ? moving.has(row.page.id) : movingFolders.has(row.section.id)}
        renaming={
          renaming?.kind === row.kind &&
          renaming.id === (row.kind === 'folder' ? row.section.id : row.page.id)
        }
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

          // Given up, a page's title is written as it was: the keyboard then goes where it goes after one
          if (row.kind === 'page') {
            on.renamePage(row.page.id, name ?? row.page.title).catch(() => undefined);
          } else if (name !== undefined) {
            on.renameSection(row.section.id, name);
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
            : () => {
                addWhiteboard(row.section, { parent: row.page.id });
              }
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
          // Named in the types too, so the board draws its card under the pointer
          event.dataTransfer.setData(pageDragType(row.page.id), '');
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

    if (place === endAfter) {
      items.push(marker('folder-end', endLevel));
    }
  }

  // A folder's items, each page right in it with its branch: wrapped whether it is open or not, so that
  // folding one keeps its row, and the keyboard on it
  const inBranches = (from: number, to: number): ReactElement[] => {
    const all: ReactElement[] = [];
    let at = from;

    while (at < to) {
      const page = branches.get(at);
      let end = at + 1;

      while (page !== undefined && end < to && !branches.has(end)) {
        end += 1;
      }

      const part = items.slice(at, end);
      at = end;

      if (page === undefined) {
        all.push(...part);
      } else {
        all.push(
          <li key={`branch-${String(page)}`} role="none" className="page-tree-branch">
            <ul role="none" className="page-tree-block-rows">
              {part}
            </ul>
          </li>,
        );
      }
    }

    return all;
  };

  const blocks = [
    ...items.slice(0, starts[0]?.at ?? items.length),
    ...starts.map((start, at) => (
      <li key={`block-${String(start.folder)}`} role="none" className="page-tree-block">
        <ul role="none" className="page-tree-block-rows">
          {inBranches(start.at, starts[at + 1]?.at ?? items.length)}
        </ul>
      </li>
    )),
  ];

  if (dropAt?.kind === 'folder' && !dropAt.into && dropAt.before === undefined) {
    blocks.push(marker('folders-end', 0));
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
        <div className="page-tree-heading">
          <ProjectMenu
            project={project}
            ready={ready}
            desktop={desktop}
            onRename={onRenameProject}
            onCommand={onCommand}
            agentsOpen={agentsOpen}
            onAgents={onAgents}
          />
          <p className="page-tree-save" aria-live="polite" data-state={save}>
            <span className="page-tree-dot" aria-hidden="true" />
            {SAVE_WORDS[save]}
          </p>
        </div>
        <button
          type="button"
          className="page-tree-action"
          aria-label="Hide the tree (Ctrl+Shift+\)"
          title="Hide the tree (Ctrl+Shift+\)"
          onClick={onHide}
        >
          <ListsIcon />
        </button>
      </div>
      {searching > 0 ? (
        <treeSearch.Slot
          notebook={notebook}
          page={page}
          asked={searching}
          onTyped={setTyped}
          onPick={onPick}
          onReplace={on.replace}
          onClose={() => {
            setTyped(false);
            onSearchClose();
          }}
        />
      ) : (
        <div className="page-tree-title">
          <h2 className="page-tree-title-name">Pages</h2>
          <button
            type="button"
            className="page-tree-action"
            aria-label="Search"
            title="Search (Ctrl+F)"
            aria-keyshortcuts="Control+F"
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
      )}
      <div
        className="page-tree-scroll"
        // The pages as they were, scroll and all, once the search is closed
        hidden={searching > 0 && typed}
        onContextMenu={(event) => {
          event.preventDefault();
          setMenu({ kind: 'space', id: 0, x: event.clientX, y: event.clientY, confirming: false });
        }}
      >
        <ul
          className="page-tree-list"
          aria-label="Pages"
          onDragOver={(event) => {
            // Between two folders, in a block's padding: the drop stays where its line is
            if (
              dropAt &&
              event.target instanceof Element &&
              event.target.classList.contains('page-tree-block')
            ) {
              event.preventDefault();
              return;
            }

            if (!dragged || event.target !== event.currentTarget) {
              return;
            }

            // Below the last row: a folder last at the first level, a page last in the last
            // row's folder (none when that row is a folded folder)
            event.preventDefault();
            const last = rows[rows.length - 1];
            const section =
              last?.kind === 'page'
                ? last.section
                : last && !last.folded
                  ? last.section.id
                  : undefined;

            if (dragged.kind === 'folder') {
              setDropAt({
                kind: 'folder',
                parent: 0,
                index: folderSiblings(0).length,
                into: false,
              });
            } else if (section !== undefined) {
              setDropAt({
                kind: 'page',
                section,
                index: restOf(section).length,
                depth: 0,
                into: false,
              });
            }
          }}
          onDrop={drop}
        >
          {blocks}
        </ul>
      </div>
      {/* The page's layers (docs/specs/layers-and-modes.md, item 20) */}
      {!(searching > 0 && typed) && layers}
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

// A row of the tree, a folder's or a page's
function Row({
  row,
  current,
  guides,
  holdsCurrent,
  target,
  dragging,
  renaming,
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
  guides: readonly number[];
  holdsCurrent: boolean;
  target: boolean;
  dragging: boolean;
  renaming: boolean;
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
  const fold = folder ? (row.empty ? 'none' : row.folded ? 'folded' : 'open') : row.fold;
  const classes = ['page-tree-row', folder ? 'page-tree-folder' : 'page-tree-page'];
  if (dragging) {
    classes.push('page-tree-dragging');
  }

  if (holdsCurrent) {
    classes.push('page-tree-holds-current');
  }

  const style: CSSProperties = { paddingLeft: levelIndent(treeLevel(row)) };

  // A top-level folder, and a page right in it while its subpages show, stay at the top of the tree as it
  // scrolls (docs/specs/page-tree-sections.md, revision 2). A page with nothing under it scrolls as any
  // row: pinned, the next one slid over it and cut its name
  if (row.kind === 'folder' ? row.level === 0 : row.level === 1 && row.fold === 'open') {
    classes.push('page-tree-pinned');
  }

  // The chevron after the name (item 2), or nothing when there is nothing to fold
  const chevron =
    fold === 'none' ? null : (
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
    );

  if (target) {
    classes.push('page-tree-target');
  }

  return (
    <li
      className={classes.join(' ')}
      aria-current={current ? 'page' : undefined}
      aria-level={treeLevel(row) + 1}
      aria-expanded={fold === 'none' ? undefined : fold === 'open'}
      style={style}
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
      {/* The guide lines under its parent pages' icons */}
      {guides.map((left) => (
        <span key={left} aria-hidden="true" className="page-tree-guide" style={{ left }} />
      ))}
      {/* A folder, at any level, by its colour; a page by its icon */}
      {row.kind === 'folder' ? (
        <span
          className="page-tree-swatch"
          aria-hidden="true"
          style={{ background: folderColour(row.section.colour) }}
        />
      ) : (
        <span className="page-tree-kind" aria-hidden="true">
          <PageIcon size={16} kind={row.page.kind} />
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
      {row.kind === 'folder' && row.folded && (
        <span className="page-tree-count" title={`${String(row.pages)} pages`}>
          {row.pages}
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
            <TreePlusIcon size={14} />
          </button>
        )}
      </span>
      {chevron}
    </li>
  );
}

/**
 * RenameField
 *
 * Args:    value: the name; label: the field's, for a screen reader; most: how long it may be;
 *          onDone: the name kept, undefined when it stays as it was
 * Returns: a name edited in place: Enter or leaving keeps it, Escape gives back the one before
 */
export function RenameField({
  value,
  label,
  onDone,
  most = MAX_TITLE_LENGTH,
}: {
  value: string;
  label: string;
  most?: number;
  onDone: (value: string | undefined) => void;
}): ReactElement {
  const [draft, setDraft] = useState(value);
  // Escape or Enter ends it once: the blur that follows, even within onDone, changes nothing
  const done = useRef(false);
  const finish = (kept: string | undefined): void => {
    if (!done.current) {
      done.current = true;
      onDone(kept);
    }
  };

  return (
    <input
      className="page-tree-rename"
      aria-label={label}
      value={draft}
      maxLength={most}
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
