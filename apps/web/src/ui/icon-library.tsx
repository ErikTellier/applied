// The icon library's panel (docs/specs/icon-library.md, Key functionality 1 and 2; redesigned in
// docs/specs/selection-tab.md, revision 3, item 7): docked at the board's right, its full height,
// so the board stays in view and the panel stays open while icons are placed. A header (title,
// count and Lucide's credit, a close button), the search field (focused), the categories' chips
// wrapping on as many lines as they need, and the icons' grid, seven a row, under titles: the
// icons placed last, then a choice for diagrams. Only the rows in view are rendered, so the 2 000
// icons cost a few dozen buttons. Typing searches every icon as each key is pressed; the arrows
// and Enter pick with the keyboard. A click places an icon at the view's centre (or replaces the
// icon selected); a drag drops it where it is released. Only the close button and Escape close
// it. The icons placed last are kept in the browser for "Recent".
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import {
  ALL,
  ICON_DRAG_TYPE,
  iconsNamed,
  loadIcons,
  RECENT,
  searchIcons,
  SUGGESTED,
  SUGGESTED_ICONS,
  withRecent,
  type IconEntry,
  type IconSet,
} from '../board/icon-set.js';

/** The icons a row of the grid holds. */
export const GRID_COLUMNS = 7;

// A row of icons' height (a 40 px button and the 2 px gap), a title's, in pixels; the grid's
// height until it is measured (it takes what the panel leaves it)
const ROW_PX = 42;
const TITLE_PX = 30;
const GRID_START_PX = 480;

// The rows rendered past the grid's edges, in pixels, so a scroll shows no gap
const OVERSCAN_PX = 120;

// The icons of Recent shown above the suggestions
const RECENT_SHOWN = 8;

// Where the icons placed last are kept, in the browser
const RECENT_KEY = 'applied.icons.recent';

// The icons placed last, as the browser keeps them
function readRecent(): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(kept) ? kept.filter((name) => typeof name === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * rememberIcon
 *
 * Args:    name: an icon just placed
 * Purpose: kept first in "Recent", in the browser
 */
export function rememberIcon(name: string): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(withRecent(readRecent(), name)));
  } catch {
    // A browser that keeps nothing has no Recent
  }
}

/**
 * IconGlyph
 *
 * Args:    icon: an icon of the library; size: its side, in pixels; stroke: its line's width,
 *          in Lucide's 24 units (2 as Lucide draws it)
 * Returns: the icon drawn in the text's colour
 */
export function IconGlyph({
  icon,
  size,
  stroke = 2,
}: {
  icon: IconEntry;
  size: number;
  stroke?: number;
}): ReactElement {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {icon.d.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}

// A section of the grid: its title and its icons
interface Section {
  title: string;
  icons: IconEntry[];
}

// A row of the grid, where it lies: a section's title, or up to GRID_COLUMNS icons, the first
// being the index-th of every icon shown
type Row =
  | { kind: 'title'; text: string; top: number }
  | { kind: 'icons'; icons: IconEntry[]; index: number; top: number };

// The sections' rows, one under the other, and the height they take
function rowsOf(sections: readonly Section[]): { rows: Row[]; height: number } {
  const rows: Row[] = [];
  let top = 0;
  let index = 0;

  for (const section of sections) {
    rows.push({ kind: 'title', text: section.title, top });
    top += TITLE_PX;

    for (let at = 0; at < section.icons.length; at += GRID_COLUMNS) {
      rows.push({
        kind: 'icons',
        icons: section.icons.slice(at, at + GRID_COLUMNS),
        index: index + at,
        top,
      });
      top += ROW_PX;
    }

    index += section.icons.length;
  }

  return { rows, height: top };
}

/**
 * IconLibrary
 *
 * Args:
 *   - title:   the card's purpose, "Icon library" or "Replace icon"
 *   - verb:    what a pick does, "Place" or "Replace"
 *   - onPick:  an icon clicked or chosen with Enter
 *   - onClose: Escape pressed or the close button
 *   - load:    the library's loader (loadIcons; a fake in the tests)
 *
 * Returns: the panel
 */
export function IconLibrary({
  title,
  verb = 'Place',
  onPick,
  onClose,
  load = loadIcons,
}: {
  title: string;
  verb?: string;
  onPick: (name: string) => void;
  onClose: () => void;
  load?: () => Promise<IconSet>;
}): ReactElement {
  const [set, setSet] = useState<IconSet | undefined>(undefined);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState(SUGGESTED);
  const [active, setActive] = useState(0);
  const [scroll, setScroll] = useState(0);
  const [recent, setRecent] = useState(readRecent);
  const [gridPx, setGridPx] = useState(GRID_START_PX);
  const grid = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  // The grid's height, what the panel leaves it, measured as the window resizes
  useEffect(() => {
    const element = grid.current;

    if (!element || typeof ResizeObserver === 'undefined') {
      return undefined;
    }

    const observer = new ResizeObserver(() => {
      setGridPx(element.clientHeight);
    });
    observer.observe(element);

    return () => {
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    let live = true;
    void load().then((loaded) => {
      if (live) {
        setSet(loaded);
      }
    });

    return () => {
      live = false;
    };
  }, [load]);

  const searching = query.trim() !== '';
  const sections = useMemo((): Section[] => {
    if (!set) {
      return [];
    }

    if (searching) {
      const found = searchIcons(set, query, ALL, recent);
      return found.length === 0
        ? []
        : [
            {
              title: `${String(found.length)} ${found.length === 1 ? 'result' : 'results'}`,
              icons: found,
            },
          ];
    }

    if (category === SUGGESTED) {
      const placed = iconsNamed(set, recent).slice(0, RECENT_SHOWN);
      return [
        ...(placed.length > 0 ? [{ title: 'Recent', icons: placed }] : []),
        { title: 'Suggested for diagrams', icons: iconsNamed(set, SUGGESTED_ICONS) },
      ];
    }

    const icons = searchIcons(set, '', category, recent);
    const name =
      category === RECENT ? 'Recent' : category === ALL ? 'All' : set.categories[category];

    return icons.length === 0 ? [] : [{ title: name ?? '', icons }];
  }, [set, query, searching, category, recent]);

  const results = useMemo(() => sections.flatMap((section) => section.icons), [sections]);
  const { rows, height } = useMemo(() => rowsOf(sections), [sections]);
  const inView = rows.filter((row) => {
    const bottom = row.top + (row.kind === 'title' ? TITLE_PX : ROW_PX);
    return bottom >= scroll - OVERSCAN_PX && row.top <= scroll + gridPx + OVERSCAN_PX;
  });

  const toTop = (): void => {
    setActive(0);

    if (grid.current) {
      grid.current.scrollTop = 0;
    }
  };

  // The active icon kept in view as the keyboard moves it
  const moveTo = (index: number): void => {
    const next = Math.max(0, Math.min(results.length - 1, index));
    setActive(next);
    const row = rows.find(
      (candidate) =>
        candidate.kind === 'icons' &&
        next >= candidate.index &&
        next < candidate.index + candidate.icons.length,
    );
    const element = grid.current;

    if (!element || !row) {
      return;
    }

    if (row.top < element.scrollTop) {
      element.scrollTop = row.top;
    } else if (row.top + ROW_PX > element.scrollTop + gridPx) {
      element.scrollTop = row.top + ROW_PX - gridPx;
    }
  };

  const pick = (icon: IconEntry | undefined): void => {
    if (!icon) {
      return;
    }

    rememberIcon(icon.n);
    setRecent(readRecent());
    onPick(icon.n);
  };

  const chips = [
    { title: 'Suggested', value: SUGGESTED },
    { title: 'Recent', value: RECENT },
    { title: 'All', value: ALL },
    ...(set?.categories ?? []).map((name, index) => ({ title: name, value: index })),
  ];

  return (
    <div
      role="dialog"
      aria-label={title}
      className="icon-library"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div className="icon-head">
        <h2 className="icon-title">{title}</h2>
        {/* Whose icons they are: Lucide's ISC licence goes with every copy, its text in the title */}
        <span className="icon-count" title={set?.licence}>
          {set ? `${set.icons.length.toLocaleString('en-US')} icons · Lucide` : 'Loading…'}
        </span>
        <button type="button" className="icon-close" aria-label="Close" onClick={onClose}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24">
            <path d="M18 6 6 18" />
            <path d="m6 6 12 12" />
          </svg>
        </button>
      </div>
      <label className="icon-search">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24">
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.34-4.34" />
        </svg>
        <input
          // The library is opened to search it
          autoFocus
          ref={search}
          value={query}
          aria-label="Search icons"
          placeholder="Search icons: database, user, cloud…"
          onChange={(event) => {
            setQuery(event.target.value);
            toTop();
          }}
          onKeyDown={(event) => {
            const step =
              event.key === 'ArrowRight'
                ? 1
                : event.key === 'ArrowLeft'
                  ? -1
                  : event.key === 'ArrowDown'
                    ? GRID_COLUMNS
                    : event.key === 'ArrowUp'
                      ? -GRID_COLUMNS
                      : 0;

            if (step !== 0) {
              event.preventDefault();
              moveTo(active + step);
            } else if (event.key === 'Enter') {
              event.preventDefault();
              pick(results[active]);
            }
          }}
        />
        {query !== '' && (
          <button
            type="button"
            className="icon-clear"
            onMouseDown={(event) => {
              // The search field keeps the keyboard
              event.preventDefault();
            }}
            onClick={() => {
              setQuery('');
              toTop();
            }}
          >
            Clear
          </button>
        )}
      </label>
      <div className="icon-chips" role="group" aria-label="Categories">
        {chips.map((chip) => (
          <button
            key={chip.title}
            type="button"
            className="icon-chip"
            aria-pressed={!searching && category === chip.value}
            onMouseDown={(event) => {
              // The search field keeps the keyboard
              event.preventDefault();
            }}
            onClick={() => {
              setCategory(chip.value);
              setQuery('');
              toTop();
            }}
          >
            {chip.title}
          </button>
        ))}
      </div>
      <div
        ref={grid}
        className="icon-grid"
        onScroll={(event) => {
          setScroll(event.currentTarget.scrollTop);
        }}
      >
        <div style={{ position: 'relative', height }}>
          {inView.map((row) =>
            row.kind === 'title' ? (
              <div key={`title-${row.text}`} className="icon-section" style={{ top: row.top }}>
                {row.text}
              </div>
            ) : (
              <div key={row.index} className="icon-row" style={{ top: row.top }}>
                {row.icons.map((icon, column) => {
                  const index = row.index + column;
                  return (
                    <button
                      key={icon.n}
                      type="button"
                      className="icon-cell"
                      aria-label={icon.n}
                      aria-selected={index === active}
                      title={icon.n}
                      draggable
                      tabIndex={-1}
                      onClick={() => {
                        pick(icon);
                      }}
                      onDragStart={(event) => {
                        event.dataTransfer.setData(ICON_DRAG_TYPE, icon.n);
                        event.dataTransfer.effectAllowed = 'copy';
                      }}
                      onDragEnd={(event) => {
                        // Dropped on the board: placed there, kept in Recent
                        if (event.dataTransfer.dropEffect !== 'none') {
                          rememberIcon(icon.n);
                          setRecent(readRecent());
                        }

                        // A drag starts from a press the search could not keep: the keyboard
                        // given back to it
                        search.current?.focus();
                      }}
                    >
                      <IconGlyph icon={icon} size={20} stroke={1.75} />
                    </button>
                  );
                })}
              </div>
            ),
          )}
        </div>
        {set && results.length === 0 && (
          <p className="icon-empty">
            {searching
              ? `No icon matches “${query.trim()}”. Try another word, such as “storage” or “person”.`
              : 'No icon placed yet'}
          </p>
        )}
      </div>
      {/* How to use it, in one plain line */}
      <p className="icon-foot">
        {verb === 'Replace'
          ? 'Click an icon to replace the one selected.'
          : 'Click an icon to place it at the centre, or drag it onto the board.'}
      </p>
    </div>
  );
}
