// The icon library's card (docs/specs/icon-library.md, Key functionality 1 and 2; the design's
// artboard "7. Icon library"): above the tool bar, a search field (focused), the chips (All,
// Recent, the categories) and the icons' grid, eight a row, scrolled; only the rows in view are
// rendered, so the 2 000 icons cost a few dozen buttons. Typing filters as each key is pressed;
// the arrows and Enter pick with the keyboard; Escape closes. A click picks an icon (placed at the
// view's centre, or replacing the icon selected); a drag takes it onto the board, where it is
// dropped, the card left open. The icons placed last are kept in the browser for "Recent".
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import {
  ALL,
  ICON_DRAG_TYPE,
  loadIcons,
  RECENT,
  searchIcons,
  withRecent,
  type IconEntry,
  type IconSet,
} from '../board/icon-set.js';

/** The icons a row of the grid holds. */
export const GRID_COLUMNS = 8;

// A row's height, in pixels (a 48 px button and the 4 px gap), and the rows the grid shows
const ROW_PX = 52;
const ROWS_SHOWN = 5;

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
 * Args:    icon: an icon of the library; size: its side, in pixels
 * Returns: the icon drawn as Lucide draws it, in the text's colour
 */
export function IconGlyph({ icon, size }: { icon: IconEntry; size: number }): ReactElement {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {icon.d.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}

/**
 * IconLibrary
 *
 * Args:
 *   - title:   the card's purpose, "Icon library" or "Replace icon"
 *   - onPick:  an icon clicked or chosen with Enter
 *   - onClose: Escape pressed in the card
 *   - load:    the library's loader (loadIcons; a fake in the tests)
 *
 * Returns: the card
 */
export function IconLibrary({
  title,
  onPick,
  onClose,
  load = loadIcons,
}: {
  title: string;
  onPick: (name: string) => void;
  onClose: () => void;
  load?: () => Promise<IconSet>;
}): ReactElement {
  const [set, setSet] = useState<IconSet | undefined>(undefined);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState(ALL);
  const [active, setActive] = useState(0);
  const [hovered, setHovered] = useState<IconEntry | undefined>(undefined);
  const [scroll, setScroll] = useState(0);
  const [recent, setRecent] = useState(readRecent);
  const grid = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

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

  const results = useMemo(
    () => (set ? searchIcons(set, query, category, recent) : []),
    [set, query, category, recent],
  );
  const shown = hovered ?? results[active];
  const rows = Math.ceil(results.length / GRID_COLUMNS);
  const first = Math.max(0, Math.floor(scroll / ROW_PX) - 1);
  const last = Math.min(rows, first + ROWS_SHOWN + 3);

  // The active icon kept in view as the keyboard moves it
  const moveTo = (index: number): void => {
    const next = Math.max(0, Math.min(results.length - 1, index));
    setActive(next);
    const row = Math.floor(next / GRID_COLUMNS);
    const element = grid.current;

    if (!element) {
      return;
    }

    if (row * ROW_PX < element.scrollTop) {
      element.scrollTop = row * ROW_PX;
    } else if ((row + 1) * ROW_PX > element.scrollTop + ROWS_SHOWN * ROW_PX) {
      element.scrollTop = (row + 1) * ROW_PX - ROWS_SHOWN * ROW_PX;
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
    { title: 'All', value: ALL },
    { title: 'Recent', value: RECENT },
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
      <label className="icon-search">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20">
          <circle cx="9" cy="9" r="5.5" />
          <path d="M13 13l4 4" />
        </svg>
        <input
          // The library is opened to search it
          autoFocus
          ref={search}
          value={query}
          aria-label="Search icons"
          placeholder="Search icons"
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            setHovered(undefined);

            if (grid.current) {
              grid.current.scrollTop = 0;
            }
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
              setHovered(undefined);
              moveTo(active + step);
            } else if (event.key === 'Enter') {
              event.preventDefault();
              pick(results[active]);
            }
          }}
        />
        <span className="icon-count">{set ? `${String(results.length)} icons` : 'Loading…'}</span>
      </label>
      <div className="icon-chips" role="group" aria-label="Categories">
        {chips.map((chip) => (
          <button
            key={chip.title}
            type="button"
            className="icon-chip"
            aria-pressed={category === chip.value}
            onMouseDown={(event) => {
              // The search field keeps the keyboard
              event.preventDefault();
            }}
            onClick={() => {
              setCategory(chip.value);
              setActive(0);

              if (grid.current) {
                grid.current.scrollTop = 0;
              }
            }}
          >
            {chip.title}
          </button>
        ))}
      </div>
      <div
        ref={grid}
        className="icon-grid"
        style={{ height: ROWS_SHOWN * ROW_PX }}
        onScroll={(event) => {
          setScroll(event.currentTarget.scrollTop);
        }}
        onMouseLeave={() => {
          setHovered(undefined);
        }}
      >
        <div style={{ position: 'relative', height: rows * ROW_PX }}>
          {Array.from({ length: Math.max(0, last - first) }, (_, k) => {
            const row = first + k;
            return (
              <div key={row} className="icon-row" style={{ top: row * ROW_PX }}>
                {results.slice(row * GRID_COLUMNS, (row + 1) * GRID_COLUMNS).map((icon, column) => {
                  const index = row * GRID_COLUMNS + column;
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
                      onMouseEnter={() => {
                        setHovered(icon);
                      }}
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
                      <IconGlyph icon={icon} size={22} />
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
        {set && results.length === 0 && (
          <p className="icon-empty">
            {category === RECENT && query === '' ? 'No icon placed yet' : 'No icon found'}
          </p>
        )}
      </div>
      <div className="icon-foot">
        <span className="icon-info">
          {shown ? [shown.n, shown.t.slice(0, 6).join(', ')].filter(Boolean).join(' · ') : ' '}
        </span>
        {/* Whose icons they are: Lucide's ISC licence goes with every copy, its text in the title */}
        <span className="icon-credit" title={set?.licence}>
          Lucide · ISC licence
        </span>
      </div>
    </div>
  );
}
