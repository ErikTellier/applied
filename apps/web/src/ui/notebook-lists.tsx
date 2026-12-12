// The notebook's two lists (docs/specs/notebook.md, Key functionality 6 and use case 2): the
// sections, each with its colour bar, then the pages of the section shown, indented by parent.
// Text only, the current ones highlighted, as OneNote's. A click opens; a double click (or F2)
// renames in place; the context menu (or the row's "…") renames, recolours, adds a subpage or
// deletes (a section after a confirmation); a drag arranges: a section among the sections, a page
// among the pages (its subpages with it), indented by how far right it is dropped, or onto
// another section to move it there. "Add section" and "Add page" sit under each list. Each list
// is widened or narrowed by its right edge (column-edge.tsx).
import { useState, type DragEvent, type KeyboardEvent, type ReactElement } from 'react';
import { BRICK_COLORS } from '@applied/contracts/brick';
import { DEFAULT_PAGE_TITLE, MAX_TITLE_LENGTH } from '@applied/contracts/title';
import type { Notebook, NotebookOrder, PageKind } from '../api/notebook.js';
import {
  movePage,
  moveSection,
  sectionPages,
  subtreeOf,
  MAX_PAGE_DEPTH,
} from '../board/notebook.js';
import { ColumnEdge, useListWidths } from './column-edge.js';
import { ChevronIcon, MoreIcon, NoteKindIcon } from './icons.js';

/** How far a page is indented a level, in pixels. */
export const PAGE_INDENT_PX = 18;

// A page's row's left padding at depth 0
const PAGE_PAD_PX = 12;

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
  addPage: (section: number, parent?: number, kind?: PageKind) => void;
  renameSection: (id: number, name: string) => void;
  recolourSection: (id: number, colour: number) => void;
  deleteSection: (id: number) => void;
  renamePage: (id: number, title: string) => Promise<void>;
  deletePage: (id: number) => void;
  arrange: (order: NotebookOrder) => void;
}

// What is being dragged, and where a drop would put it
interface Dragged {
  kind: 'section' | 'page';
  id: number;
}
type DropAt =
  | { kind: 'section'; index: number }
  | { kind: 'page'; index: number; depth: number }
  | { kind: 'into'; section: number };

// The menu open: on a section or a page, at a point of the window
interface OpenMenu {
  kind: 'section' | 'page';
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
  // Add page's ▾: where its menu of kinds opens (docs/specs/notes.md)
  const [kindMenu, setKindMenu] = useState<{ x: number; y: number }>();
  const [dragged, setDragged] = useState<Dragged>();
  const [dropAt, setDropAt] = useState<DropAt>();
  const [widths, resize] = useListWidths();
  const shown = current?.section ?? notebook.sections[0]?.id ?? 0;
  const listed = sectionPages(notebook, shown);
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

  const openMenu = (kind: 'section' | 'page', id: number, x: number, y: number): void => {
    setMenu({ kind, id, x, y, confirming: false });
  };

  const endDrag = (): void => {
    setDragged(undefined);
    setDropAt(undefined);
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
    const at = rest.findIndex((entry) => entry.page.id === id);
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

  const menuSection =
    menu?.kind === 'section' ? notebook.sections.find((s) => s.id === menu.id) : undefined;
  const menuPage = menu?.kind === 'page' ? notebook.pages.find((p) => p.id === menu.id) : undefined;
  const menuPageDepth = listed.find((entry) => entry.page.id === menuPage?.id)?.depth ?? 0;

  return (
    <nav className="notebook-lists" aria-label="Notebook">
      <div className="notebook-column notebook-sections-column" style={{ width: widths.sections }}>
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
      <div className="notebook-column notebook-pages-column" style={{ width: widths.pages }}>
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
          {listed.map(({ page: entry, depth }) => (
            <PageRow
              key={entry.id}
              before={marker(
                'page',
                rest.findIndex((other) => other.page.id === entry.id),
              )}
              title={entry.title}
              note={entry.kind === 'note'}
              depth={depth}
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
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', entry.title);
                setDragged({ kind: 'page', id: entry.id });
              }}
              onDragOver={(event) => {
                overPage(event, entry.id);
              }}
              onDragEnd={endDrag}
            />
          ))}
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
            title="Add a whiteboard or a note"
            aria-haspopup="menu"
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              setKindMenu({ x: box.left, y: box.top - 80 });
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
          label="Add a page"
          onClose={() => {
            setKindMenu(undefined);
          }}
        >
          <MenuItem
            label="Whiteboard"
            onPick={() => {
              setKindMenu(undefined);
              on.addPage(shown, undefined, 'whiteboard');
            }}
          />
          <MenuItem
            label="Note"
            onPick={() => {
              setKindMenu(undefined);
              on.addPage(shown, undefined, 'note');
            }}
          />
        </ListMenu>
      )}
      {menu && menuSection && (
        <ListMenu
          x={menu.x}
          y={menu.y}
          label={`Section ${menuSection.name}`}
          onClose={() => {
            setMenu(undefined);
          }}
        >
          {menu.confirming ? (
            <>
              <p className="notebook-confirm">
                Delete “{menuSection.name}” and its{' '}
                {String(sectionPages(notebook, menuSection.id).length)} pages?
              </p>
              <MenuItem
                label="Delete"
                danger
                onPick={() => {
                  setMenu(undefined);
                  on.deleteSection(menuSection.id);
                }}
              />
              <MenuItem
                label="Cancel"
                onPick={() => {
                  setMenu(undefined);
                }}
              />
            </>
          ) : (
            <>
              <MenuItem
                label="Rename"
                onPick={() => {
                  setMenu(undefined);
                  setRenaming({ kind: 'section', id: menuSection.id });
                }}
              />
              <div className="notebook-swatches" role="group" aria-label="Colour">
                {SECTION_COLOUR_NAMES.map((name, colour) => (
                  <button
                    key={name}
                    type="button"
                    role="menuitemradio"
                    aria-checked={menuSection.colour === colour}
                    aria-label={`Colour ${name}`}
                    className="notebook-swatch"
                    style={{ background: cssColour(colour) }}
                    onClick={() => {
                      on.recolourSection(menuSection.id, colour);
                      setMenu(undefined);
                    }}
                  />
                ))}
              </div>
              <MenuItem
                label="Delete section…"
                danger
                disabled={notebook.sections.length <= 1}
                onPick={() => {
                  setMenu({ ...menu, confirming: true });
                }}
              />
            </>
          )}
        </ListMenu>
      )}
      {menu && menuPage && (
        <ListMenu
          x={menu.x}
          y={menu.y}
          label={`Page ${menuPage.title === '' ? DEFAULT_PAGE_TITLE : menuPage.title}`}
          onClose={() => {
            setMenu(undefined);
          }}
        >
          <MenuItem
            label="Rename"
            onPick={() => {
              setMenu(undefined);
              setRenaming({ kind: 'page', id: menuPage.id });
            }}
          />
          <MenuItem
            label="Add subpage"
            disabled={menuPageDepth >= MAX_PAGE_DEPTH}
            onPick={() => {
              setMenu(undefined);
              on.addPage(menuPage.section, menuPage.id);
            }}
          />
          <MenuItem
            label="Delete page"
            danger
            disabled={notebook.pages.length <= 1}
            onPick={() => {
              setMenu(undefined);
              on.deletePage(menuPage.id);
            }}
          />
        </ListMenu>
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
  note,
  depth,
  dragging,
  ...row
}: RowProps & { title: string; note: boolean; depth: number; dragging: boolean }): ReactElement {
  const shown = title === '' ? DEFAULT_PAGE_TITLE : title;

  return (
    <>
      {row.before}
      <li
        className={dragging ? 'notebook-page notebook-dragging' : 'notebook-page'}
        aria-current={row.current ? 'page' : undefined}
        aria-level={depth + 1}
        style={{ paddingLeft: PAGE_PAD_PX + PAGE_INDENT_PX * depth }}
        draggable={!row.renaming}
        onDragStart={row.onDragStart}
        onDragOver={row.onDragOver}
        onDragEnd={row.onDragEnd}
        onContextMenu={(event) => {
          event.preventDefault();
          row.onMenu(event.clientX, event.clientY);
        }}
      >
        {/* A note's small grey mark: the lists say which pages are text */}
        {note && (
          <span className="notebook-kind" aria-hidden="true">
            <NoteKindIcon />
          </span>
        )}
        {row.renaming ? (
          <RenameField value={title} label="Page title" onDone={row.onRename} />
        ) : (
          <RowButton label={shown} onOpen={row.onOpen} onStartRename={row.onStartRename} />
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
}: {
  label: string;
  onOpen: () => void;
  onStartRename: () => void;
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
        }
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

// The lists' menu: at the pointer, closed by Escape or a press outside it
function ListMenu({
  x,
  y,
  label,
  onClose,
  children,
}: {
  x: number;
  y: number;
  label: string;
  onClose: () => void;
  children: ReactElement | ReactElement[];
}): ReactElement {
  return (
    <>
      <div
        className="notebook-menu-backdrop"
        onPointerDown={onClose}
        onContextMenu={(event) => {
          event.preventDefault();
          onClose();
        }}
      />
      <div
        className="notebook-menu"
        role="menu"
        aria-label={label}
        style={{ left: x, top: y }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            onClose();
          }
        }}
      >
        {children}
      </div>
    </>
  );
}

function MenuItem({
  label,
  onPick,
  disabled = false,
  danger = false,
}: {
  label: string;
  onPick: () => void;
  disabled?: boolean;
  danger?: boolean;
}): ReactElement {
  return (
    <button
      type="button"
      role="menuitem"
      className={danger ? 'notebook-menu-item notebook-menu-danger' : 'notebook-menu-item'}
      disabled={disabled}
      onClick={onPick}
    >
      {label}
    </button>
  );
}
