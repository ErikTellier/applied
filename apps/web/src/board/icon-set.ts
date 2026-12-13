// The icon library's icons (docs/specs/icon-library.md, Front): Lucide's line icons as
// packages/icons holds them (their names, tags, categories and path data), loaded once, on the
// first icon to draw or the first opening of the library, so a board without icons never loads
// them; and their search, a prefix and substring match over names and tags, ranked name first.
// Apart from PixiJS and React, so it is unit tested alone.
import {
  ALIGN_CENTER,
  BORDER_NONE,
  COLOR_INK,
  ICON_SIDE,
  ORDER_TOP,
  SHAPE_ICON,
  NO_ROLE,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';

/** The type of an icon dragged from the library onto the board, its name the data. */
export const ICON_DRAG_TYPE = 'application/x-applied-icon';

/**
 * IconEntry
 *
 * Usage:  an icon of the library: its name (the brick's text), its tags, the categories it is in
 *         (indices into IconSet.categories) and its shapes as SVG path data, in Lucide's 24 × 24
 *         box, stroked 2 wide with round caps and joins.
 */
export interface IconEntry {
  n: string;
  t: string[];
  c: number[];
  d: string[];
}

/**
 * IconSet
 *
 * Usage:  the library: the version of lucide-static it was made from, its categories' titles, its
 *         icons by name order, and by name.
 */
export interface IconSet {
  version: string;
  /** Lucide's licence, shown in the library's card (ISC: its notice goes with every copy). */
  licence?: string;
  categories: string[];
  icons: IconEntry[];
  byName: Map<string, IconEntry>;
}

// The library once asked for, shared by the board's drawing and the library's card
let loading: Promise<IconSet> | undefined;

/**
 * loadIcons
 *
 * Returns: the library, loaded once (its JSON is a chunk of its own, about 175 KB compressed)
 */
export function loadIcons(): Promise<IconSet> {
  loading ??= import('@applied/icons/icons.json').then(({ default: data }) =>
    iconSetOf(data as Omit<IconSet, 'byName'>),
  );

  return loading;
}

/**
 * iconSetOf
 *
 * Args:    data: the library as icons.json holds it
 * Returns: the library, its icons found by name
 */
export function iconSetOf(data: Omit<IconSet, 'byName'>): IconSet {
  return { ...data, byName: new Map(data.icons.map((icon) => [icon.n, icon])) };
}

/** The chip of every icon, and the chip of the icons placed last. */
export const ALL = -1;
export const RECENT = -2;

/** The chip the library opens on: the icons placed last, then SUGGESTED_ICONS. */
export const SUGGESTED = -3;

/** The icons a diagram needs most, shown first (docs/specs/icon-library.md). */
export const SUGGESTED_ICONS: readonly string[] = [
  'database',
  'server',
  'cloud',
  'user',
  'users',
  'lock',
  'globe',
  'mail',
  'file-text',
  'folder',
  'settings',
  'cpu',
  'smartphone',
  'monitor',
  'credit-card',
  'shopping-cart',
  'bell',
  'message-square',
  'chart-column',
  'git-branch',
  'key-round',
  'shield',
  'box',
  'layers',
  'zap',
  'clock',
  'calendar',
  'search',
  'house',
  'map-pin',
  'truck',
  'package',
  'workflow',
  'network',
  'webhook',
  'hard-drive',
  'container',
  'router',
];

/**
 * iconsNamed
 *
 * Args:    set: the library; names: icons' names
 * Returns: the icons of those names the library holds, in that order
 */
export function iconsNamed(set: IconSet, names: readonly string[]): IconEntry[] {
  return names.flatMap((name) => {
    const icon = set.byName.get(name);
    return icon ? [icon] : [];
  });
}

/** The icons "Recent" holds at most. */
export const RECENT_COUNT = 16;

// The ranks of a match, best first: the name starts with the query, holds it, a tag starts with
// it, a tag holds it
const NAME_PREFIX = 0;
const NAME_HOLDS = 1;
const TAG_PREFIX = 2;
const TAG_HOLDS = 3;
const NO_MATCH = 4;

// How well an icon matches a query (lowercase, trimmed, not empty)
function rankOf(icon: IconEntry, query: string): number {
  if (icon.n.startsWith(query)) {
    return NAME_PREFIX;
  }

  // "hard drive" finds hard-drive
  if (icon.n.includes(query) || icon.n.replaceAll('-', ' ').includes(query)) {
    return NAME_HOLDS;
  }

  let best = NO_MATCH;

  for (const tag of icon.t) {
    const lower = tag.toLowerCase();

    if (lower.startsWith(query)) {
      return TAG_PREFIX;
    }

    if (best === NO_MATCH && lower.includes(query)) {
      best = TAG_HOLDS;
    }
  }

  return best;
}

/**
 * searchIcons
 *
 * Args:
 *   - set:      the library
 *   - query:    what the search field holds
 *   - category: a category's index, ALL or RECENT
 *   - recent:   the names placed last, the latest first
 *
 * Returns: the icons shown: those of the chip that match the query; ranked by how they match
 *          (the name starting with it, holding it, a tag starting with it, holding it), then by
 *          name; "Recent" in the order they were placed
 */
export function searchIcons(
  set: IconSet,
  query: string,
  category: number,
  recent: readonly string[],
): IconEntry[] {
  const words = query.trim().toLowerCase();
  const pool =
    category === RECENT
      ? recent.flatMap((name) => {
          const icon = set.byName.get(name);
          return icon ? [icon] : [];
        })
      : category === ALL
        ? set.icons
        : set.icons.filter((icon) => icon.c.includes(category));

  if (words === '') {
    return pool;
  }

  const ranked: { icon: IconEntry; rank: number }[] = [];

  for (const icon of pool) {
    const rank = rankOf(icon, words);

    if (rank !== NO_MATCH) {
      ranked.push({ icon, rank });
    }
  }

  // Stable: within a rank, the pool's order (by name, or the order placed for "Recent")
  ranked.sort((a, b) => a.rank - b.rank);

  return ranked.map(({ icon }) => icon);
}

/**
 * withRecent
 *
 * Args:    recent: the names placed last, the latest first; name: the one just placed
 * Returns: the list with it first, once, RECENT_COUNT at most
 */
export function withRecent(recent: readonly string[], name: string): string[] {
  return [name, ...recent.filter((other) => other !== name)].slice(0, RECENT_COUNT);
}

/**
 * iconBrick
 *
 * Args:    name: the icon's; centre: the point it is placed about, on the board
 * Returns: the icon as a brick: ICON_SIDE square about the point (its corner on a whole unit), in
 *          Ink, on top of the board
 */
export function iconBrick(name: string, centre: { x: number; y: number }): BrickFields {
  return {
    locked: false,
    role: NO_ROLE,
    image: '',
    x: Math.round(centre.x - ICON_SIDE / 2),
    y: Math.round(centre.y - ICON_SIDE / 2),
    width: ICON_SIDE,
    height: ICON_SIDE,
    fill: 0,
    color: COLOR_INK,
    border: BORDER_NONE,
    dashed: false,
    text: name,
    textSize: 1,
    align: ALIGN_CENTER,
    shape: SHAPE_ICON,
    handSized: false,
    points: '',
    order: ORDER_TOP,
    groups: [],
    angle: 0,
  };
}
