// Making a page of any type (docs/specs/diagram-pages.md, item 2): the New page menu, opened by
// Add page ▾ and the lists' "New page" and "New subpage", and the window its last line opens.
// The menu is for speed: Whiteboard and Note, the types used lately in the project, then a
// submenu per family. The window is for a type one does not know yet: the families in a rail, a
// card with a picture for each type, and what the type brings. Types not built yet are listed,
// greyed, with "Soon".
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import type { NotebookPage } from '../api/notebook.js';
import { PAGE_FAMILIES, PAGE_TYPES, type PageFamily, type PageType } from '../diagrams/types.js';
import type { MenuEntry } from './list-menu.js';
import { PageTypeIcon, PageTypePicture } from './page-type-icons.js';

// How many types "Used lately" lists
const RECENT_TYPES = 2;

/**
 * recentTypes
 *
 * Args:    pages: the project's
 * Returns: the types of diagram made last in the project, the last first, at most RECENT_TYPES,
 *          for the menu's "Used lately" (Whiteboard and Note are always at its top)
 */
export function recentTypes(pages: readonly NotebookPage[]): PageType[] {
  const recent: PageType[] = [];
  const diagrams = pages
    .filter((page) => page.kind === 'diagram')
    .sort((a, b) => (a.created < b.created ? 1 : a.created > b.created ? -1 : b.id - a.id));

  for (const page of diagrams) {
    const type = PAGE_TYPES.find((candidate) => candidate.id === page.diagram);

    if (type?.ready && !recent.includes(type)) {
      recent.push(type);
    }

    if (recent.length === RECENT_TYPES) {
      break;
    }
  }

  return recent;
}

/**
 * newPageEntries
 *
 * Args:    pages: the project's (for "Used lately"); make: makes a page of a type's id;
 *          more: opens the window
 * Returns: the New page menu's lines: Whiteboard, Note, the types used lately, a submenu per
 *          family of diagrams, and the line opening the window
 */
export function newPageEntries(
  pages: readonly NotebookPage[],
  make: (type: string) => void,
  more: () => void,
): MenuEntry[] {
  const line = (type: PageType): MenuEntry => ({
    kind: 'item',
    label: type.ready ? type.name : `${type.name} (soon)`,
    icon: <PageTypeIcon id={type.id} />,
    disabled: !type.ready,
    onPick: () => {
      make(type.id);
    },
  });
  const entries: MenuEntry[] = PAGE_TYPES.filter((type) => type.family === 'Pages').map(line);
  const recent = recentTypes(pages);

  if (recent.length > 0) {
    entries.push({ kind: 'separator' }, ...recent.map(line));
  }

  entries.push({ kind: 'separator' });

  for (const family of PAGE_FAMILIES) {
    if (family === 'Pages') {
      continue;
    }

    const types = PAGE_TYPES.filter((type) => type.family === family);
    entries.push({
      kind: 'item',
      label: family,
      icon: <span className={`page-family-swatch page-family-${family.toLowerCase()}`} />,
      submenu: types.map(line),
    });
  }

  entries.push(
    { kind: 'separator' },
    { kind: 'item', label: 'Every type, with pictures…', onPick: more },
  );

  return entries;
}

/**
 * NewPageWindow
 *
 * Args:    start: the type chosen when it opens (the page shown's); onCreate: makes a page of
 *          the type chosen; onClose: closed without making one (Cancel, Escape, the backdrop)
 * Returns: the window: a search and the families at the left, the family's cards at the right,
 *          the chosen type's description, Cancel and Create page
 */
export function NewPageWindow({
  start,
  onCreate,
  onClose,
}: {
  start: string;
  onCreate: (type: string) => void;
  onClose: () => void;
}): ReactElement {
  const first = PAGE_TYPES.find((type) => type.id === start) ?? PAGE_TYPES[0];
  const [family, setFamily] = useState<PageFamily | 'All'>(first?.family ?? 'All');
  const [chosen, setChosen] = useState(first?.id ?? 'whiteboard');
  const [search, setSearch] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const shown = useMemo(() => {
    const words = search.trim().toLowerCase();

    return PAGE_TYPES.filter((type) =>
      words === ''
        ? family === 'All' || type.family === family
        : `${type.name} ${type.line} ${type.family}`.toLowerCase().includes(words),
    );
  }, [family, search]);
  const type = PAGE_TYPES.find((candidate) => candidate.id === chosen);
  const create = (id: string): void => {
    if (PAGE_TYPES.find((candidate) => candidate.id === id)?.ready) {
      onCreate(id);
    }
  };

  useEffect(() => {
    searchRef.current?.focus();
  }, []);

  // The arrows move the choice through the cards shown, Enter makes it, Escape closes
  const onKey = (event: KeyboardEvent): void => {
    const at = shown.findIndex((candidate) => candidate.id === chosen);

    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      create(chosen);
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      const next = shown[Math.min(shown.length - 1, at + 1)];

      if (next) {
        setChosen(next.id);
      }
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      const previous = shown[Math.max(0, at - 1)];

      if (previous) {
        setChosen(previous.id);
      }
    }
  };

  return (
    <div
      className="new-page-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="new-page-window"
        role="dialog"
        aria-modal="true"
        aria-label="New page"
        onKeyDown={onKey}
      >
        <div className="new-page-rail">
          <h2>New page</h2>
          <input
            ref={searchRef}
            className="new-page-search"
            type="search"
            placeholder="Search"
            aria-label="Search the types of page"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
            }}
          />
          {(['All', ...PAGE_FAMILIES] as const).map((name) => (
            <button
              key={name}
              type="button"
              className="new-page-family"
              aria-pressed={search === '' && family === name}
              onClick={() => {
                setSearch('');
                setFamily(name);
              }}
            >
              <span className={`page-family-swatch page-family-${name.toLowerCase()}`} />
              <span className="new-page-family-name">{name}</span>
              <span className="new-page-count">
                {name === 'All'
                  ? PAGE_TYPES.length
                  : PAGE_TYPES.filter((candidate) => candidate.family === name).length}
              </span>
            </button>
          ))}
        </div>
        <div className="new-page-main">
          <h3>{search === '' ? family : `Types with "${search.trim()}"`}</h3>
          <div className="new-page-cards" role="listbox" aria-label="Types of page">
            {shown.map((candidate) => (
              <button
                key={candidate.id}
                type="button"
                role="option"
                aria-selected={candidate.id === chosen}
                aria-disabled={!candidate.ready}
                className="new-page-card"
                onClick={() => {
                  setChosen(candidate.id);
                }}
                onDoubleClick={() => {
                  create(candidate.id);
                }}
              >
                <PageTypePicture id={candidate.id} />
                <span className="new-page-card-name">
                  {candidate.name}
                  {!candidate.ready && <span className="new-page-soon">Soon</span>}
                </span>
                <span className="new-page-card-line">{candidate.line}</span>
              </button>
            ))}
            {shown.length === 0 && <p className="new-page-none">No type of page has that name.</p>}
          </div>
          {type && (
            <p className="new-page-about">
              <b>{type.name}.</b> {type.about}
            </p>
          )}
          <div className="new-page-buttons">
            <button type="button" className="new-page-cancel" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="new-page-create"
              disabled={!type?.ready}
              onClick={() => {
                create(chosen);
              }}
            >
              Create page
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
