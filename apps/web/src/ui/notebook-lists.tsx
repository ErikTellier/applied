// The notebook's two lists (docs/specs/notebook.md, Key functionality 6 and use case 2): the
// sections, each with its colour bar, then the pages of the section shown, indented by parent.
// Text only, the current ones highlighted, as OneNote's. A click opens; a double click (or F2)
// renames in place; the context menu (or the row's "…") renames, recolours, adds a subpage or
// deletes (a section after a confirmation); a drag arranges: a section among the sections, a page
// among the pages (its subpages with it), indented by how far right it is dropped, or onto
// another section to move it there. "Add section" and "Add page" sit under each list. Each list
// is widened or narrowed by its right edge (column-edge.tsx).
//
// The pages list is a tree (docs/specs/page-tree.md): a page with subpages has a chevron that
// folds or unfolds them (Alt with its subpages too, ← and → from the keyboard), kept in the
// project; each page shows its kind's icon; opening a page hidden in a folded one unfolds its
// parents, and a dragged page held over a folded one unfolds it. A right-click anywhere in the
// lists opens the app's menu (list-menu.tsx), never the browser's: on a page, a section, or the
// lists' empty space.
import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
} from 'react';
import { BRICK_COLORS } from '@applied/contracts/brick';
import { DEFAULT_PAGE_TITLE, MAX_TITLE_LENGTH } from '@applied/contracts/title';
import type { Notebook, NotebookOrder, NotebookPage, PageKind } from '../api/notebook.js';
import {
  ancestorsOf,
  hasSubpages,
  indentPage,
  movePage,
  moveSection,
  moveToSection,
  outdentPage,
  sectionPages,
  subtreeOf,
  visiblePages,
  MAX_PAGE_DEPTH,
  PAGE_DRAG_TYPE,
} from '../board/notebook.js';
import { ColumnEdge, useListWidths } from './column-edge.js';
import {
  AddIcon,
  ChevronIcon,
  DeleteIcon,
  FoldIcon,
  IndentIcon,
  MoreIcon,
  MoveToIcon,
  OpenPageIcon,
  OutdentIcon,
  RenameIcon,
  TreeChevronIcon,
  UnfoldIcon,
  ViewPageIcon,
} from './icons.js';
import { ListMenu, type MenuEntry } from './list-menu.js';
import { NewPageWindow, newPageEntries } from './new-page.js';
import { PageTypeIcon } from './page-type-icons.js';

/** How far a page is indented a level, in pixels. */
export const PAGE_INDENT_PX = 18;

// A page's row's left padding at depth 0
const PAGE_PAD_PX = 8;

// How long a dragged page is held over a folded one before it unfolds, in ms
const UNFOLD_HOLD_MS = 600;

/** The colour names of the palette, in its order, for the sections' swatches. */
export const SECTION_COLOUR_NAMES = [
  'Ink',
  'Grey',
  'Blue',
  'Green',
  'Amber',
  'Orange',
  'Red',
  'Violet',
] as const;

/**
 * cssColour
 *
 * Args:    colour: a palette index
 * Returns: its CSS colour
 */
export function cssColour(colour: number): string {
  const value = BRICK_COLORS[colour] ?? BRICK_COLORS[0];
  return `#${value.toString(16).padStart(6, '0')}`;
}

/**
 * NotebookHandlers
 *
 * Usage:  what the lists ask of the notebook (the engine's NotebookActions).
 */
export interface NotebookHandlers {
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

// The main page a view shows the model of (docs/specs/database-model-pages.md), else undefined
const mainOf = (page: NotebookPage): number | undefined => {
  const model = page.settings?.['model'];
  return typeof model === 'number' ? model : undefined;
};

// What is being dragged, and where a drop would put it
interface Dragged {
  kind: 'section' | 'page';
  id: number;
}
type DropAt =
  | { kind: 'section'; index: number }
  | { kind: 'page'; index: number; depth: number }
  | { kind: 'into'; section: number };

// The menu open: on a section, a page, or a list's empty space, at a point of the window; a
// deletion asked about first
interface OpenMenu {
  kind: 'section' | 'page' | 'sections' | 'pages';
  id: number;
  x: number;
  y: number;
  confirming: boolean;
}

/**
 * NotebookLists
 *
 * Args:    notebook: what to list; page: the id of the page shown; on: what the lists ask for
 * Returns: the two lists
 */
export function NotebookLists({
  notebook,
  page,
  on,
}: {
  notebook: Notebook;
  page: number;
  on: NotebookHandlers;
}): ReactElement {
  const current = notebook.pages.find((candidate) => candidate.id === page);
  const [renaming, setRenaming] = useState<{ kind: 'section' | 'page'; id: number }>();
  const [menu, setMenu] = useState<OpenMenu>();
  // The folded page a dragged one is held over, unfolded after UNFOLD_HOLD_MS
  const holding = useRef<{ id: number; timer: number } | undefined>(undefined);
  // The page shown last: one newly shown unfolds the pages it is under (use case 5)
  const shownLast = useRef(page);
  // Add page's ▾: where its menu of kinds opens (docs/specs/notes.md)
  const [kindMenu, setKindMenu] = useState<{ x: number; y: number }>();
  // The New page window, opened by the menu's last line, and where its page goes
  // (docs/specs/diagram-pages.md, item 2)
  const [typeWindow, setTypeWindow] = useState<{ section: number; parent?: number }>();
  const [dragged, setDragged] = useState<Dragged>();
  const [dropAt, setDropAt] = useState<DropAt>();
  const [widths, resize] = useListWidths();
  const shown = current?.section ?? notebook.sections[0]?.id ?? 0;
  // The window opens on the type of the page shown
  const startType =
    current?.kind === 'diagram'
      ? (current.diagram ?? 'whiteboard')
      : (current?.kind ?? 'whiteboard');
  const listed = sectionPages(notebook, shown);
  // A view's main page's title, for its mark's tooltip
  const viewOfTitle = (entry: NotebookPage): string | undefined => {
    const main = mainOf(entry);
    const page = main === undefined ? undefined : notebook.pages.find((one) => one.id === main);
    return page ? page.title || DEFAULT_PAGE_TITLE : undefined;
  };
  const visible = visiblePages(listed);
  const moving = new Set(dragged?.kind === 'page' ? subtreeOf(notebook, dragged.id) : []);
  const rest = listed.filter((entry) => !moving.has(entry.page.id));
  const otherSections = notebook.sections.filter(
    (section) => dragged?.kind !== 'section' || section.id !== dragged.id,
  );

  // A section opened: its first page shown
  const openSection = (id: number): void => {
    const first = sectionPages(notebook, id)[0];

    if (first) {
      on.openPage(first.page.id);
    }
  };

  const openMenu = (kind: OpenMenu['kind'], id: number, x: number, y: number): void => {
    setMenu({ kind, id, x, y, confirming: false });
  };

  useEffect(() => {
    if (shownLast.current === page) {
      return;
    }

    shownLast.current = page;

    for (const above of ancestorsOf(notebook, page)) {
      if (above.folded === true) {
        on.foldPage(above.id, false);
      }
    }
  }, [page, notebook, on]);

  const stopHolding = (): void => {
    if (holding.current) {
      window.clearTimeout(holding.current.timer);
      holding.current = undefined;
    }
  };

  const endDrag = (): void => {
    stopHolding();
    setDragged(undefined);
    setDropAt(undefined);
  };

  // A page and its subpages folded or unfolded, those of its subpages too when `deep`
  const fold = (id: number, folded: boolean, deep: boolean): void => {
    const tree = deep ? subtreeOf(notebook, id) : [id];

    for (const each of tree) {
      const index = listed.findIndex((entry) => entry.page.id === each);

      if (hasSubpages(listed, index)) {
        on.foldPage(each, folded);
      }
    }
  };

  // Every page with subpages of the section shown folded or unfolded
  const foldAll = (folded: boolean): void => {
    listed.forEach((entry, index) => {
      if (hasSubpages(listed, index)) {
        on.foldPage(entry.page.id, folded);
      }
    });
  };

  // Deleting a page: at once, or asked first when it holds subpages (they move up a level)
  const askDelete = (id: number, x: number, y: number): void => {
    if (notebook.pages.length <= 1) {
      return;
    }

    // A main page's views go with it (database-model-pages.md, item 21): asked first too
    if (
      notebook.pages.some((other) => other.parent === id) ||
      notebook.pages.some((other) => mainOf(other) === id)
    ) {
      setMenu({ kind: 'page', id, x, y, confirming: true });
    } else {
      on.deletePage(id);
    }
  };

  // The keys of a focused page's row (Key functionality 5)
  const pageKeys = (event: KeyboardEvent<HTMLElement>, id: number): void => {
    const index = listed.findIndex((entry) => entry.page.id === id);
    const entry = listed[index];

    if (!entry) {
      return;
    }

    const rows = Array.from(
      event.currentTarget
        .closest('.notebook-pages')
        ?.querySelectorAll<HTMLElement>('.notebook-page .notebook-name') ?? [],
    );
    const at = rows.indexOf(event.currentTarget);
    const arrange = (order: NotebookOrder | undefined): void => {
      if (order) {
        on.arrange(order);
      }
    };

    switch (event.key) {
      case 'ArrowDown':
        rows[at + 1]?.focus();
        break;
      case 'ArrowUp':
        rows[at - 1]?.focus();
        break;
      case 'ArrowRight':
        if (hasSubpages(listed, index) && entry.page.folded === true) {
          on.foldPage(id, false);
        } else if (hasSubpages(listed, index)) {
          rows[at + 1]?.focus();
        }

        break;
      case 'ArrowLeft':
        if (hasSubpages(listed, index) && entry.page.folded !== true) {
          on.foldPage(id, true);
        } else if (entry.page.parent !== 0) {
          const parentRow = visible.findIndex((other) => other.page.id === entry.page.parent);
          rows[parentRow]?.focus();
        }

        break;
      case 'Tab':
        arrange(event.shiftKey ? outdentPage(notebook, id) : indentPage(notebook, id));
        break;
      case 'Delete': {
        const box = event.currentTarget.getBoundingClientRect();
        askDelete(id, box.left, box.bottom);
        break;
      }
      default:
        return;
    }

    event.preventDefault();
  };

  const drop = (event: DragEvent): void => {
    event.preventDefault();

    if (dragged && dropAt) {
      let order: NotebookOrder | undefined;

      if (dragged.kind === 'section' && dropAt.kind === 'section') {
        order = moveSection(notebook, dragged.id, dropAt.index);
      } else if (dragged.kind === 'page' && dropAt.kind === 'page') {
        order = movePage(notebook, dragged.id, {
          section: shown,
          index: dropAt.index,
          depth: dropAt.depth,
        });
      } else if (dragged.kind === 'page' && dropAt.kind === 'into') {
        order = movePage(notebook, dragged.id, {
          section: dropAt.section,
          index: Number.MAX_SAFE_INTEGER,
          depth: 0,
        });
      }

      if (order) {
        on.arrange(order);
      }
    }

    endDrag();
  };

  // Over a section's row: a section goes before or after it, a page into it
  const overSection = (event: DragEvent<HTMLElement>, id: number): void => {
    if (!dragged) {
      return;
    }

    event.preventDefault();

    if (dragged.kind === 'page') {
      setDropAt(id === shown ? undefined : { kind: 'into', section: id });
      return;
    }

    if (id === dragged.id) {
      return;
    }

    const box = event.currentTarget.getBoundingClientRect();
    const after = event.clientY > box.top + box.height / 2;
    const at = otherSections.findIndex((section) => section.id === id);
    setDropAt({ kind: 'section', index: at + (after ? 1 : 0) });
  };

  // Over a page's row: a page goes before or after it, as deep as the pointer is far right
  const overPage = (event: DragEvent<HTMLElement>, id: number): void => {
    if (dragged?.kind !== 'page' || moving.has(id)) {
      return;
    }

    event.preventDefault();
    const box = event.currentTarget.getBoundingClientRect();
    const after = event.clientY > box.top + box.height / 2;
    const over = notebook.pages.find((candidate) => candidate.id === id);
    const hidden = over?.folded === true ? subtreeOf(notebook, id) : [id];
    const last = hidden.filter((other) => !moving.has(other)).pop() ?? id;
    const at = after
      ? rest.findIndex((entry) => entry.page.id === last)
      : rest.findIndex((entry) => entry.page.id === id);

    if (over?.folded === true && hidden.length > 1 && holding.current?.id !== id) {
      stopHolding();
      holding.current = {
        id,
        timer: window.setTimeout(() => {
          holding.current = undefined;
          on.foldPage(id, false);
        }, UNFOLD_HOLD_MS),
      };
    } else if (over?.folded !== true) {
      stopHolding();
    }

    const depth = Math.max(
      0,
      Math.min(
        MAX_PAGE_DEPTH,
        Math.floor((event.clientX - box.left - PAGE_PAD_PX) / PAGE_INDENT_PX),
      ),
    );
    setDropAt({ kind: 'page', index: at + (after ? 1 : 0), depth });
  };

  // The line showing where a drop would put what is dragged
  const marker = (kind: 'section' | 'page', index: number): ReactElement | null => {
    if (dropAt?.kind !== kind || dropAt.index !== index) {
      return null;
    }

    const depth = dropAt.kind === 'page' ? dropAt.depth : 0;

    return (
      <li
        aria-hidden="true"
        className="notebook-drop"
        style={{ marginLeft: kind === 'page' ? PAGE_PAD_PX + PAGE_INDENT_PX * depth : 8 }}
      />
    );
  };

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
  // The New page menu's lines for a page made in a section, under a parent or not: each line
  // closes the menu it is in, then makes the page or opens the window
  const kinds = (section: number, parent?: number, close: () => void = closeMenu): MenuEntry[] =>
    newPageEntries(
      notebook.pages,
      (type) => {
        close();
        on.addPage(section, parent, type);
      },
      () => {
        close();
        setTypeWindow(parent === undefined ? { section } : { section, parent });
      },
    );
  const menuEntries = (open: OpenMenu): { label: string; entries: MenuEntry[] } | undefined => {
    if (open.kind === 'sections') {
      return { label: 'Sections', entries: [item('New section', <AddIcon />, on.addSection)] };
    }

    if (open.kind === 'pages') {
      const anyFold = listed.some((_, index) => hasSubpages(listed, index));

      return {
        label: 'Pages',
        entries: [
          {
            kind: 'item',
            label: 'New page',
            icon: <AddIcon />,
            submenu: kinds(shown),
          },
          separator,
          item(
            'Fold all',
            <FoldIcon />,
            () => {
              foldAll(true);
            },
            { disabled: !anyFold },
          ),
          item(
            'Unfold all',
            <UnfoldIcon />,
            () => {
              foldAll(false);
            },
            { disabled: !anyFold },
          ),
        ],
      };
    }

    if (open.kind === 'section') {
      const section = notebook.sections.find((candidate) => candidate.id === open.id);

      if (!section) {
        return undefined;
      }

      const label = `Section ${section.name}`;

      if (open.confirming) {
        return {
          label,
          entries: [
            {
              kind: 'element',
              key: 'question',
              element: (
                <p className="notebook-confirm">
                  Delete “{section.name}” and its{' '}
                  {String(sectionPages(notebook, section.id).length)} pages?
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
          item('Open', <OpenPageIcon />, () => {
            openSection(section.id);
          }),
          {
            kind: 'item',
            label: 'New page',
            icon: <AddIcon />,
            submenu: kinds(section.id),
          },
          item(
            'Rename',
            <RenameIcon />,
            () => {
              setRenaming({ kind: 'section', id: section.id });
            },
            { shortcut: 'F2', keys: 'F2' },
          ),
          {
            kind: 'element',
            key: 'colours',
            element: (
              <div className="notebook-swatches" role="group" aria-label="Colour">
                {SECTION_COLOUR_NAMES.map((name, colour) => (
                  <button
                    key={name}
                    type="button"
                    role="menuitemradio"
                    aria-checked={section.colour === colour}
                    aria-label={`Colour ${name}`}
                    className="notebook-swatch"
                    style={{ background: cssColour(colour) }}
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
            label: 'Delete section…',
            icon: <DeleteIcon />,
            danger: true,
            disabled: notebook.sections.length <= 1,
            onPick: () => {
              setMenu({ ...open, confirming: true });
            },
          },
        ],
      };
    }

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

    const index = listed.findIndex((entry) => entry.page.id === target.id);
    const depth = listed[index]?.depth ?? 0;
    const others = notebook.sections.filter((section) => section.id !== target.section);
    const arrange = (order: NotebookOrder | undefined): void => {
      if (order) {
        on.arrange(order);
      }
    };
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
      {
        kind: 'item',
        label: 'New subpage',
        icon: <AddIcon />,
        disabled: depth >= MAX_PAGE_DEPTH,
        submenu: kinds(target.section, target.id),
      },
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
        label: 'Move to section',
        icon: <MoveToIcon />,
        disabled: others.length === 0,
        submenu: others.map((section) =>
          item(
            section.name,
            <span className="list-menu-bar" style={{ background: cssColour(section.colour) }} />,
            () => {
              arrange(moveToSection(notebook, target.id, section.id));
            },
          ),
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

    if (hasSubpages(listed, index)) {
      entries.push(
        separator,
        item(
          'Fold all subpages',
          <FoldIcon />,
          () => {
            fold(target.id, true, true);
          },
          { shortcut: 'Alt+click' },
        ),
        item('Unfold all subpages', <UnfoldIcon />, () => {
          fold(target.id, false, true);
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
  const opened = menu ? menuEntries(menu) : undefined;
  // A right-click on a list's empty space: its menu, never the browser's
  const spaceMenu =
    (kind: 'sections' | 'pages') =>
    (event: MouseEvent<HTMLElement>): void => {
      event.preventDefault();
      openMenu(kind, 0, event.clientX, event.clientY);
    };

  return (
    <nav
      className="notebook-lists"
      aria-label="Notebook"
      onContextMenu={(event) => {
        // A name being edited keeps the browser's menu (paste); nothing else in the lists does
        if (!(event.target instanceof HTMLInputElement)) {
          event.preventDefault();
        }
      }}
    >
      <div
        className="notebook-column notebook-sections-column"
        style={{ width: widths.sections }}
        onContextMenu={spaceMenu('sections')}
      >
        <ColumnEdge
          list="sections"
          label="Resize the sections"
          width={widths.sections}
          onResize={resize}
        />
        <ul
          className="notebook-sections"
          aria-label="Sections"
          onDragOver={(event) => {
            if (dragged?.kind === 'section') {
              event.preventDefault();

              // Below the last row: at the end
              if (event.target === event.currentTarget) {
                setDropAt({ kind: 'section', index: otherSections.length });
              }
            }
          }}
          onDrop={drop}
        >
          {notebook.sections.map((section) => (
            <SectionRow
              key={section.id}
              before={marker(
                'section',
                otherSections.findIndex((other) => other.id === section.id),
              )}
              name={section.name}
              colour={cssColour(section.colour)}
              current={section.id === shown}
              target={dropAt?.kind === 'into' && dropAt.section === section.id}
              renaming={renaming?.kind === 'section' && renaming.id === section.id}
              onOpen={() => {
                openSection(section.id);
              }}
              onRename={(name) => {
                setRenaming(undefined);

                if (name !== undefined) {
                  on.renameSection(section.id, name);
                }
              }}
              onStartRename={() => {
                setRenaming({ kind: 'section', id: section.id });
              }}
              onMenu={(x, y) => {
                openMenu('section', section.id, x, y);
              }}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', section.name);
                setDragged({ kind: 'section', id: section.id });
              }}
              onDragOver={(event) => {
                overSection(event, section.id);
              }}
              onDragEnd={endDrag}
            />
          ))}
          {marker('section', otherSections.length)}
        </ul>
        <button type="button" className="notebook-add" onClick={on.addSection}>
          + Add section
        </button>
      </div>
      <div
        className="notebook-column notebook-pages-column"
        style={{ width: widths.pages }}
        onContextMenu={spaceMenu('pages')}
      >
        <ColumnEdge list="pages" label="Resize the pages" width={widths.pages} onResize={resize} />
        <ul
          className="notebook-pages"
          aria-label="Pages"
          onDragOver={(event) => {
            if (dragged?.kind === 'page') {
              event.preventDefault();

              // Below the last row: at the end
              if (event.target === event.currentTarget) {
                setDropAt({ kind: 'page', index: rest.length, depth: 0 });
              }
            }
          }}
          onDrop={drop}
        >
          {visible.map(({ page: entry, depth }) => {
            const index = listed.findIndex((other) => other.page.id === entry.id);
            const parent = hasSubpages(listed, index);
            const folded = parent && entry.folded === true;
            const hides = folded ? subtreeOf(notebook, entry.id).length - 1 : 0;

            return (
              <PageRow
                key={entry.id}
                before={marker(
                  'page',
                  rest.findIndex((other) => other.page.id === entry.id),
                )}
                title={entry.title}
                kind={entry.kind}
                diagram={entry.diagram ?? undefined}
                viewOf={viewOfTitle(entry)}
                depth={depth}
                fold={parent ? (folded ? 'folded' : 'open') : 'none'}
                hides={hides}
                holdsCurrent={
                  folded && ancestorsOf(notebook, page).some((above) => above.id === entry.id)
                }
                onFold={(deep) => {
                  fold(entry.id, !folded, deep);
                }}
                onKeys={(event) => {
                  pageKeys(event, entry.id);
                }}
                current={entry.id === page}
                dragging={moving.has(entry.id)}
                renaming={renaming?.kind === 'page' && renaming.id === entry.id}
                onOpen={() => {
                  on.openPage(entry.id);
                }}
                onRename={(title) => {
                  setRenaming(undefined);

                  if (title !== undefined) {
                    on.renamePage(entry.id, title).catch(() => undefined);
                  }
                }}
                onStartRename={() => {
                  setRenaming({ kind: 'page', id: entry.id });
                }}
                onMenu={(x, y) => {
                  openMenu('page', entry.id, x, y);
                }}
                onDragStart={(event) => {
                  // Moved within the lists, or copied out as a card or a link to the page
                  event.dataTransfer.effectAllowed = 'copyMove';
                  event.dataTransfer.setData('text/plain', entry.title);
                  event.dataTransfer.setData(PAGE_DRAG_TYPE, String(entry.id));
                  setDragged({ kind: 'page', id: entry.id });
                }}
                onDragOver={(event) => {
                  overPage(event, entry.id);
                }}
                onDragEnd={endDrag}
              />
            );
          })}
          {marker('page', rest.length)}
        </ul>
        {/* Add page makes a page of the kind shown; its ▾ asks which (docs/specs/notes.md) */}
        <div className="notebook-add-row">
          <button
            type="button"
            className="notebook-add"
            onClick={() => {
              on.addPage(shown);
            }}
          >
            + Add page
          </button>
          <button
            type="button"
            className="notebook-add notebook-add-kind"
            aria-label="Add a page of a kind"
            title="New page: every type"
            aria-haspopup="menu"
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              // Above the button: the menu is kept inside the window
              setKindMenu({ x: box.left, y: box.top - 290 });
            }}
          >
            <ChevronIcon up />
          </button>
        </div>
      </div>
      {kindMenu && (
        <ListMenu
          x={kindMenu.x}
          y={kindMenu.y}
          label="New page"
          onClose={() => {
            setKindMenu(undefined);
          }}
          entries={kinds(shown, undefined, () => {
            setKindMenu(undefined);
          })}
        />
      )}
      {typeWindow && (
        <NewPageWindow
          start={startType}
          onCreate={(type) => {
            setTypeWindow(undefined);
            on.addPage(typeWindow.section, typeWindow.parent, type);
          }}
          onClose={() => {
            setTypeWindow(undefined);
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

// What a row of either list takes
interface RowProps {
  before: ReactElement | null;
  current: boolean;
  renaming: boolean;
  onOpen: () => void;
  onRename: (name: string | undefined) => void;
  onStartRename: () => void;
  onMenu: (x: number, y: number) => void;
  onDragStart: (event: DragEvent<HTMLElement>) => void;
  onDragOver: (event: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
}

function SectionRow({
  name,
  colour,
  target,
  ...row
}: RowProps & { name: string; colour: string; target: boolean }): ReactElement {
  return (
    <>
      {row.before}
      <li
        className={target ? 'notebook-section notebook-target' : 'notebook-section'}
        aria-current={row.current ? 'true' : undefined}
        draggable={!row.renaming}
        onDragStart={row.onDragStart}
        onDragOver={row.onDragOver}
        onDragEnd={row.onDragEnd}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          row.onMenu(event.clientX, event.clientY);
        }}
      >
        <span aria-hidden="true" className="notebook-section-bar" style={{ background: colour }} />
        {row.renaming ? (
          <RenameField value={name} label="Section name" onDone={row.onRename} />
        ) : (
          <RowButton label={name} onOpen={row.onOpen} onStartRename={row.onStartRename} />
        )}
        <MoreButton label={`More for section ${name}`} onMenu={row.onMenu} />
      </li>
    </>
  );
}

function PageRow({
  title,
  kind,
  diagram,
  viewOf,
  depth,
  dragging,
  fold,
  hides,
  holdsCurrent,
  onFold,
  onKeys,
  ...row
}: RowProps & {
  title: string;
  kind: PageKind;
  diagram?: string | undefined;
  /** For a view of a model, its main page's title (database-model-pages.md, item 3). */
  viewOf?: string | undefined;
  depth: number;
  dragging: boolean;
  fold: 'none' | 'open' | 'folded';
  hides: number;
  holdsCurrent: boolean;
  onFold: (deep: boolean) => void;
  onKeys: (event: KeyboardEvent<HTMLElement>) => void;
}): ReactElement {
  const shown = title === '' ? DEFAULT_PAGE_TITLE : title;
  const classes = ['notebook-page'];

  if (dragging) {
    classes.push('notebook-dragging');
  }

  if (holdsCurrent) {
    classes.push('notebook-holds-current');
  }

  return (
    <>
      {row.before}
      <li
        className={classes.join(' ')}
        aria-current={row.current ? 'page' : undefined}
        aria-level={depth + 1}
        aria-expanded={fold === 'none' ? undefined : fold === 'open'}
        style={{ paddingLeft: PAGE_PAD_PX + PAGE_INDENT_PX * depth }}
        draggable={!row.renaming}
        onDragStart={row.onDragStart}
        onDragOver={row.onDragOver}
        onDragEnd={row.onDragEnd}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          row.onMenu(event.clientX, event.clientY);
        }}
      >
        {/* The chevron, or its room kept so the titles line up (docs/specs/page-tree.md) */}
        {fold === 'none' ? (
          <span className="notebook-fold" aria-hidden="true" />
        ) : (
          <button
            type="button"
            className={fold === 'open' ? 'notebook-fold notebook-fold-open' : 'notebook-fold'}
            aria-label={`${fold === 'open' ? 'Fold' : 'Unfold'} ${shown}`}
            tabIndex={-1}
            onClick={(event) => {
              onFold(event.altKey);
            }}
          >
            <TreeChevronIcon />
          </button>
        )}
        <span
          className="notebook-kind"
          aria-hidden={viewOf === undefined ? 'true' : undefined}
          title={viewOf === undefined ? undefined : `View of ${viewOf}`}
          data-testid={viewOf === undefined ? undefined : 'view-mark'}
        >
          <PageTypeIcon id={kind === 'diagram' ? (diagram ?? 'whiteboard') : kind} />
          {viewOf !== undefined && <ViewPageIcon />}
        </span>
        {row.renaming ? (
          <RenameField value={title} label="Page title" onDone={row.onRename} />
        ) : (
          <RowButton
            label={shown}
            onOpen={row.onOpen}
            onStartRename={row.onStartRename}
            onKeys={onKeys}
          />
        )}
        {hides > 0 && (
          <span className="notebook-hides" title={`${String(hides)} pages folded`}>
            {hides}
          </span>
        )}
        <MoreButton label={`More for page ${shown}`} onMenu={row.onMenu} />
      </li>
    </>
  );
}

// A row's name: a click opens, a double click (or F2) renames; a name cut by the list's width shows
// whole in its tooltip
function RowButton({
  label,
  onOpen,
  onStartRename,
  onKeys,
}: {
  label: string;
  onOpen: () => void;
  onStartRename: () => void;
  onKeys?: (event: KeyboardEvent<HTMLElement>) => void;
}): ReactElement {
  return (
    <button
      type="button"
      className="notebook-name"
      onClick={onOpen}
      onPointerEnter={(event) => {
        const name = event.currentTarget;
        name.title = name.scrollWidth > name.clientWidth ? label : '';
      }}
      onDoubleClick={onStartRename}
      onKeyDown={(event) => {
        if (event.key === 'F2') {
          event.preventDefault();
          onStartRename();
          return;
        }

        onKeys?.(event);
      }}
    >
      {label}
    </button>
  );
}

// The row's "…", shown on hover and focus: the same menu as the context menu, under it
function MoreButton({
  label,
  onMenu,
}: {
  label: string;
  onMenu: (x: number, y: number) => void;
}): ReactElement {
  return (
    <button
      type="button"
      className="notebook-more"
      aria-label={label}
      aria-haspopup="menu"
      onClick={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        onMenu(box.left, box.bottom);
      }}
    >
      <MoreIcon />
    </button>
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
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      finish(draft);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      finish(undefined);
    }
  };

  return (
    <input
      className="notebook-rename"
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
      onKeyDown={onKeyDown}
      onBlur={() => {
        finish(draft);
      }}
    />
  );
}
