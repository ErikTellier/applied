// The inspector's Insert mode (docs/specs/icon-sets.md, Key functionality 1 to 3; the design
// canvas's page "3 · Insert"): the icon library inside the inspector, not a panel of its own, so
// the board keeps its width and the library stays open while icons are placed one after another.
// A header (back, "Insert", the tab's count, close), the tabs Icons · Logos · Cloud, the search
// field (focused), the cloud's providers, then the grid: "Recent" (the icons placed last, from any
// set), "Suggested for diagrams" (Icons only), then every category under its title, one after the
// other, and "Other" for the icons in none. There are no category chips: a chip always had to be
// on, so the tab never showed everything and the chips of a big set (AWS's thirty) took the room
// of the grid; the titles say where an icon belongs and the scroll goes through all of them. A
// search filters the whole tab into one "Results" section. Only the rows in view are rendered, so
// thousands of icons cost a few dozen buttons. The arrows and Enter pick with the
// keyboard; a click places an icon at the view's centre (or replaces the icon selected); a drag
// drops it where it is released. The sets come through icon-sets-source.ts, which loads each one
// the first time its tab is opened; a set not installed shows its empty state.
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { ALL, ICON_DRAG_TYPE, SUGGESTED_ICONS, withRecent } from '../../board/icon-set.js';
import {
  CLOUD_PROVIDERS,
  installedCloudProviders,
  kindOf,
  loadIconSet,
  searchIcons,
  setOfName,
  type AnyIconSet,
  type CloudSetId,
  type IconSetId,
  type SetIcon,
} from './icon-sets-source.js';
import { PrefabsTab, type PrefabsTabProps } from './prefabs-tab.js';
import './insert-panel.css';

/** The Insert mode's tabs, in their order. */
export type InsertTab = 'icons' | 'logos' | 'cloud' | 'prefabs';

const ALL_TABS: readonly { id: InsertTab; title: string; placeholder: string }[] = [
  { id: 'icons', title: 'Icons', placeholder: 'Search icons' },
  { id: 'logos', title: 'Logos', placeholder: 'Search logos' },
  { id: 'cloud', title: 'Cloud', placeholder: 'Search cloud services' },
  { id: 'prefabs', title: 'Prefabs', placeholder: 'Search prefabs' },
];

/** The icons a row of Lucide's grid holds, and a row of the logos' and cloud's tiles. */
export const CELL_COLUMNS = 6;
export const TILE_COLUMNS = 4;

// A row's height (the button and the gap under it), a title's, in pixels; the grid's height until
// it is measured (it takes what the inspector leaves it)
const CELL_ROW_PX = 42;
const TILE_ROW_PX = 66;
const TITLE_PX = 30;
const GRID_START_PX = 420;

// The rows rendered past the grid's edges, in pixels, so a scroll shows no gap
const OVERSCAN_PX = 120;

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

// An icon just placed, kept first in "Recent", in the browser
function rememberIcon(name: string): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(withRecent(readRecent(), name)));
  } catch {
    // A browser that keeps nothing has no Recent
  }
}

/**
 * SetGlyph
 *
 * Args:    icon: an icon of any set; size: its side, in pixels
 * Returns: the icon as its set draws it: Lucide's strokes in the text's colour, a logo's mark
 *          filled in its brand colour, a cloud icon's own picture
 */
export function SetGlyph({ icon, size }: { icon: SetIcon; size: number }): ReactElement {
  const kind = kindOf(icon);
  const paths = icon.d === undefined ? [] : typeof icon.d === 'string' ? [icon.d] : icon.d;

  if (kind === 'image') {
    return (
      <img
        alt=""
        width={size}
        height={size}
        draggable={false}
        src={`data:image/svg+xml,${encodeURIComponent(icon.svg ?? '')}`}
      />
    );
  }

  if (kind === 'fill') {
    return (
      <svg
        aria-hidden="true"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill={icon.hex === undefined ? 'currentColor' : `#${icon.hex}`}
      >
        {paths.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </svg>
    );
  }

  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}

// How a section's icons are laid: square cells (Lucide's, and Recent) or tiles with a title
type Layout = 'cell' | 'tile';

// A section of the grid: its title, the count at its right, its icons and how they are laid
interface Section {
  title: string;
  count?: string;
  icons: SetIcon[];
  layout: Layout;
}

// A row of the grid, where it lies: a section's title, or a row of icons, the first being the
// index-th of every icon shown
type Row =
  | { kind: 'title'; text: string; count: string | undefined; top: number }
  | { kind: 'icons'; icons: SetIcon[]; index: number; top: number; layout: Layout };

const rowPx = (layout: Layout): number => (layout === 'cell' ? CELL_ROW_PX : TILE_ROW_PX);

// The sections' rows, one under the other, and the height they take
function rowsOf(sections: readonly Section[]): { rows: Row[]; height: number } {
  const rows: Row[] = [];
  let top = 0;
  let index = 0;

  for (const section of sections) {
    rows.push({ kind: 'title', text: section.title, count: section.count, top });
    top += TITLE_PX;
    const columns = section.layout === 'cell' ? CELL_COLUMNS : TILE_COLUMNS;

    for (let at = 0; at < section.icons.length; at += columns) {
      rows.push({
        kind: 'icons',
        icons: section.icons.slice(at, at + columns),
        index: index + at,
        top,
        layout: section.layout,
      });
      top += rowPx(section.layout);
    }

    index += section.icons.length;
  }

  return { rows, height: top };
}

// A number as the panel writes it, "2,181"
const counted = (count: number): string => count.toLocaleString('en-US');

/**
 * InsertPanelProps
 *
 * Usage:  the Insert mode's props:
 *   - mode:      'add' places a pick, 'replace' gives the icon selected its name
 *   - onPick:    an icon clicked or chosen with Enter, its name
 *   - onBack:    ←, × or Escape: the inspector back to the selection
 *   - load:      a set's loader (icon-sets-source's; a fake in the tests)
 *   - installed: the cloud providers installed (icon-sets-source's; a fake in the tests)
 *   - prefabs:   the project's prefabs and how to place one; without it, no Prefabs tab
 */
export interface InsertPanelProps {
  mode: 'add' | 'replace';
  onPick: (name: string) => void;
  onBack: () => void;
  load?: (id: IconSetId) => Promise<AnyIconSet | null>;
  installed?: readonly CloudSetId[];
  prefabs?: Omit<PrefabsTabProps, 'query'>;
}

/**
 * InsertPanel
 *
 * Args:    see InsertPanelProps
 * Returns: the Insert mode's contents, to go inside the inspector's aside
 */
export function InsertPanel({
  mode,
  onPick,
  onBack,
  load = loadIconSet,
  installed = installedCloudProviders(),
  prefabs,
}: InsertPanelProps): ReactElement {
  // Prefabs are placed, never given to an icon: their tab is only in 'add' mode
  const TABS = ALL_TABS.filter((one) => one.id !== 'prefabs' || (prefabs && mode === 'add'));
  const [tab, setTab] = useState<InsertTab>('icons');
  const [provider, setProvider] = useState<CloudSetId>(
    () => installed[0] ?? CLOUD_PROVIDERS[0]?.id ?? 'cloud-aws',
  );
  // Each set asked for: undefined while it loads, null when it is not installed
  const [sets, setSets] = useState<Partial<Record<IconSetId, AnyIconSet | null>>>({});
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [scroll, setScroll] = useState(0);
  const [recent, setRecent] = useState(readRecent);
  const [gridPx, setGridPx] = useState(GRID_START_PX);
  const grid = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const asked = useRef(new Set<IconSetId>());

  const setId: IconSetId = tab === 'logos' ? 'logos' : tab === 'cloud' ? provider : 'icons';
  const set = sets[setId];
  const searching = query.trim() !== '';

  // The sets wanted: the tab's, and those of the icons placed last, each asked for once
  useEffect(() => {
    const wanted = new Set<IconSetId>([setId, ...recent.map(setOfName)]);

    for (const id of wanted) {
      if (asked.current.has(id)) {
        continue;
      }

      asked.current.add(id);
      void load(id).then(
        (loaded) => {
          setSets((was) => ({ ...was, [id]: loaded }));
        },
        () => {
          setSets((was) => ({ ...was, [id]: null }));
        },
      );
    }
  }, [setId, recent, load]);

  // The grid's height, what the inspector leaves it, measured as the window resizes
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

  const recentIcons = useMemo(
    () =>
      recent.flatMap((name) => {
        const icon = sets[setOfName(name)]?.byName.get(name);
        return icon ? [icon] : [];
      }),
    [recent, sets],
  );

  const sections = useMemo((): Section[] => {
    if (!set) {
      return [];
    }

    const layout: Layout = tab === 'icons' ? 'cell' : 'tile';
    const total = counted(set.icons.length);
    const placed: Section[] =
      searching || recentIcons.length === 0
        ? []
        : [{ title: 'Recent', icons: recentIcons.slice(0, CELL_COLUMNS), layout: 'cell' }];

    if (searching) {
      const found = searchIcons(set, query, ALL, recent);
      return found.length === 0
        ? []
        : [
            {
              title: 'Results',
              count: `${counted(found.length)} of ${total}`,
              icons: found,
              layout,
            },
          ];
    }

    const suggested =
      tab === 'icons'
        ? SUGGESTED_ICONS.flatMap((name) => {
            const icon = set.byName.get(name);
            return icon ? [icon] : [];
          })
        : [];

    // Each category's icons, in one pass over the set (an icon in two categories is in both),
    // and the icons in none, which most logos are (only the common marks have a category)
    const byCategory: SetIcon[][] = set.categories.map(() => []);
    const other: SetIcon[] = [];

    for (const icon of set.icons) {
      const within = icon.c.filter((index) => byCategory[index] !== undefined);

      if (within.length === 0) {
        other.push(icon);
      }

      for (const index of within) {
        byCategory[index]?.push(icon);
      }
    }

    const categories = [
      ...set.categories.map((title, index) => ({ title, icons: byCategory[index] ?? [] })),
      { title: set.categories.length === 0 ? 'All' : 'Other', icons: other },
    ];

    return [
      ...placed,
      ...(suggested.length === 0
        ? []
        : [{ title: 'Suggested for diagrams', icons: suggested, layout }]),
      ...categories
        .filter((category) => category.icons.length > 0)
        .map((category) => ({
          title: category.title,
          count: counted(category.icons.length),
          icons: category.icons,
          layout,
        })),
    ];
  }, [set, tab, query, searching, recent, recentIcons]);

  const results = useMemo(() => sections.flatMap((section) => section.icons), [sections]);
  const { rows, height } = useMemo(() => rowsOf(sections), [sections]);
  const iconRows = useMemo(
    () => rows.filter((row): row is Extract<Row, { kind: 'icons' }> => row.kind === 'icons'),
    [rows],
  );
  const inView = rows.filter((row) => {
    const bottom = row.top + (row.kind === 'title' ? TITLE_PX : rowPx(row.layout));
    return bottom >= scroll - OVERSCAN_PX && row.top <= scroll + gridPx + OVERSCAN_PX;
  });

  const toTop = (): void => {
    setActive(0);

    if (grid.current) {
      grid.current.scrollTop = 0;
    }
  };

  // Another tab or provider: its own search, from the top, the search focused
  const show = (nextTab: InsertTab, nextProvider = provider): void => {
    setTab(nextTab);
    setProvider(nextProvider);
    setQuery('');
    toTop();
    search.current?.focus();
  };

  // The active icon moved to another, kept in view
  const moveTo = (index: number): void => {
    const next = Math.max(0, Math.min(results.length - 1, index));
    setActive(next);
    const row = iconRows.find(
      (candidate) => next >= candidate.index && next < candidate.index + candidate.icons.length,
    );
    const element = grid.current;

    if (!element || !row) {
      return;
    }

    if (row.top < element.scrollTop) {
      element.scrollTop = row.top;
    } else if (row.top + rowPx(row.layout) > element.scrollTop + gridPx) {
      element.scrollTop = row.top + rowPx(row.layout) - gridPx;
    }
  };

  // Up or down a row: the same column in the row above or below, or its last icon if shorter,
  // so the step holds across Recent's row and the tiles' narrower rows
  const moveRow = (step: number): void => {
    const at = iconRows.findIndex(
      (row) => active >= row.index && active < row.index + row.icons.length,
    );
    const from = iconRows[at];
    const to = iconRows[at + step];

    if (!from || !to) {
      return;
    }

    moveTo(to.index + Math.min(active - from.index, to.icons.length - 1));
  };

  const pick = (icon: SetIcon | undefined): void => {
    if (!icon) {
      return;
    }

    rememberIcon(icon.n);
    setRecent(readRecent());
    onPick(icon.n);
  };

  const shownTab = TABS.find((one) => one.id === tab) ?? TABS[0];
  const providerTitle = CLOUD_PROVIDERS.find((one) => one.id === provider)?.title ?? '';
  const unit = tab === 'icons' ? 'icons' : tab === 'logos' ? 'logos' : 'services';
  const credit =
    tab === 'icons'
      ? 'Lucide, ISC licence'
      : tab === 'logos'
        ? 'Simple Icons, CC0; marks stay their owners’ trademarks'
        : `${providerTitle} icons, under the provider’s terms`;
  // A press on a tab or a provider keeps the keyboard in the search field
  const keepSearch = (event: { preventDefault: () => void }): void => {
    event.preventDefault();
  };

  return (
    <div
      role="region"
      aria-label={mode === 'replace' ? 'Replace icon' : 'Insert'}
      className="shell-insert"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onBack();
        }
      }}
    >
      <div className="shell-insp-head">
        <button
          type="button"
          className="insert-icon-button"
          aria-label="Back to the selection"
          title="Back to the selection"
          onClick={onBack}
        >
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24">
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
        </button>
        <h2 className="shell-insp-name">{mode === 'replace' ? 'Replace icon' : 'Insert'}</h2>
        {/* The tab's count; its set's licence in the title (ISC: its notice goes with every copy) */}
        <span className="icon-count" title={set?.licence}>
          {tab === 'prefabs'
            ? prefabs?.list
              ? `${counted(prefabs.list.prefabs.length)} prefabs`
              : 'Loading…'
            : set === undefined
              ? 'Loading…'
              : set === null
                ? ''
                : `${counted(set.icons.length)} ${unit}`}
        </span>
        <button
          type="button"
          className="insert-icon-button"
          aria-label="Close (Esc)"
          title="Close (Esc)"
          onClick={onBack}
        >
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
      <div className="insert-tabs" role="tablist" aria-label="Icon sets">
        {TABS.map((one) => (
          <button
            key={one.id}
            type="button"
            role="tab"
            aria-selected={one.id === tab}
            className="insert-tab"
            onMouseDown={keepSearch}
            onClick={() => {
              if (one.id !== tab) {
                show(one.id);
              }
            }}
          >
            {one.title}
          </button>
        ))}
      </div>
      <label className="insert-search">
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          // Insert is opened to search it
          autoFocus
          ref={search}
          value={query}
          aria-label={shownTab?.placeholder ?? 'Search icons'}
          placeholder={shownTab?.placeholder ?? 'Search icons'}
          onChange={(event) => {
            setQuery(event.target.value);
            toTop();
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
              event.preventDefault();
              moveTo(active + (event.key === 'ArrowRight' ? 1 : -1));
            } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              moveRow(event.key === 'ArrowDown' ? 1 : -1);
            } else if (event.key === 'Enter') {
              event.preventDefault();
              pick(results[active]);
            }
          }}
        />
      </label>
      {tab === 'cloud' && (
        <div className="insert-providers" role="group" aria-label="Providers">
          {CLOUD_PROVIDERS.map((one) => (
            <button
              key={one.id}
              type="button"
              className="insert-provider"
              aria-pressed={one.id === provider}
              onMouseDown={keepSearch}
              onClick={() => {
                if (one.id !== provider) {
                  show('cloud', one.id);
                }
              }}
            >
              {one.title}
              {!installed.includes(one.id) && <span className="insert-missing">Not installed</span>}
            </button>
          ))}
        </div>
      )}
      {tab === 'prefabs' && prefabs ? (
        <div className="icon-grid" role="tabpanel" aria-label="Prefabs">
          <PrefabsTab {...prefabs} query={query} />
        </div>
      ) : (
        <div
          ref={grid}
          className="icon-grid"
          role="tabpanel"
          aria-label={shownTab?.title}
          onScroll={(event) => {
            setScroll(event.currentTarget.scrollTop);
          }}
        >
          <div style={{ position: 'relative', height }}>
            {inView.map((row) =>
              row.kind === 'title' ? (
                <div key={`title-${row.text}`} className="icon-section" style={{ top: row.top }}>
                  <span>{row.text}</span>
                  {row.count !== undefined && (
                    <span className="icon-section-count">{row.count}</span>
                  )}
                </div>
              ) : (
                <div
                  key={row.index}
                  className={row.layout === 'cell' ? 'icon-row' : 'icon-row icon-row-tiles'}
                  style={{ top: row.top }}
                >
                  {row.icons.map((icon, column) => {
                    const index = row.index + column;
                    const name = icon.title ?? icon.n;
                    return (
                      <button
                        key={icon.n}
                        type="button"
                        className={row.layout === 'cell' ? 'icon-cell' : 'icon-cell icon-tile'}
                        aria-label={name}
                        aria-selected={index === active}
                        data-icon={icon.n}
                        title={name}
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
                        {row.layout === 'cell' ? (
                          <SetGlyph icon={icon} size={18} />
                        ) : (
                          <>
                            <span className="icon-tile-mark">
                              <SetGlyph icon={icon} size={22} />
                            </span>
                            <span className="icon-tile-title">{name}</span>
                          </>
                        )}
                      </button>
                    );
                  })}
                </div>
              ),
            )}
          </div>
          {set === null && (
            <p className="icon-empty">
              {tab === 'cloud'
                ? `Cloud icons for ${providerTitle} aren’t installed yet.`
                : tab === 'logos'
                  ? 'Logos aren’t installed yet.'
                  : 'Icons aren’t installed.'}
            </p>
          )}
          {set && results.length === 0 && (
            <p className="icon-empty">
              {searching
                ? `No icon matches “${query.trim()}”. Try another word, such as “storage” or “person”.`
                : 'Nothing in this set yet.'}
            </p>
          )}
        </div>
      )}
      {/* How to use it, in one plain line, and whose icons they are */}
      <p className="insert-foot">
        {mode === 'replace'
          ? 'Click: replaces the selected icon.'
          : tab === 'prefabs'
            ? 'Click, then click on the board. Drag: dropped where released.'
            : 'Click: placed at the centre. Drag: dropped where released.'}{' '}
        {tab !== 'prefabs' && (
          <span className="insert-credit" title={set?.licence}>
            {credit}
          </span>
        )}
      </p>
    </div>
  );
}
