// The icon library's sets (docs/specs/icon-library.md, docs/specs/icon-sets.md, Front): Lucide's
// line icons, the tech logos and each cloud provider's icons, as packages/icons holds them (names,
// titles, tags, categories, path data or SVG), each its own chunk, loaded once, on the first icon
// of the set to draw or the first opening of its tab, so a board without icons of a set never
// loads it. A name says its set by its prefix ('logo-', 'aws-'…), so a brick needs nothing more
// than its text. The search is a prefix and substring match over names, titles and tags, ranked
// name first. Apart from PixiJS and React, so it is unit tested alone.
import {
  ALIGN_CENTER,
  BORDER_NONE,
  COLOR_INK,
  ICON_SIDE,
  ORDER_TOP,
  SHAPE_ICON,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';

/** The type of an icon dragged from the library onto the board, its name the data. */
export const ICON_DRAG_TYPE = 'application/x-applied-icon';

/**
 * IconSetId
 *
 * Usage:  a set of the library: Lucide's icons, the logos, or a cloud provider's icons.
 */
export type IconSetId = 'icons' | 'logos' | 'cloud-aws' | 'cloud-azure' | 'cloud-gcp' | 'cloud-k8s';

/** A cloud provider whose icons the library may hold. */
export type CloudProvider = 'aws' | 'azure' | 'gcp' | 'k8s';

/** The cloud providers, in the Cloud tab's order: their set, their names' prefix, their title. */
export const CLOUD_PROVIDERS: readonly {
  id: CloudProvider;
  set: IconSetId;
  prefix: string;
  title: string;
}[] = [
  { id: 'aws', set: 'cloud-aws', prefix: 'aws-', title: 'AWS' },
  { id: 'azure', set: 'cloud-azure', prefix: 'azure-', title: 'Azure' },
  { id: 'gcp', set: 'cloud-gcp', prefix: 'gcp-', title: 'Google Cloud' },
  { id: 'k8s', set: 'cloud-k8s', prefix: 'k8s-', title: 'Kubernetes' },
];

/** The prefix of a logo's name. */
export const LOGO_PREFIX = 'logo-';

/**
 * IconKind
 *
 * Usage:  how an icon's cell is drawn: 'stroke', Lucide's paths stroked in white (always tinted by
 *         its brick's colour); 'fill', a logo's path filled in its brand colour; 'image', a cloud
 *         icon's SVG in its own colours.
 */
export type IconKind = 'stroke' | 'fill' | 'image';

/**
 * IconEntry
 *
 * Usage:  an icon of the library: its name (the brick's text), its tags (Lucide's; none for the
 *         others), the categories it is in (indices into IconSet.categories), its shapes as SVG
 *         path data in a 24 × 24 box (Lucide's strokes, a logo's one filled path; none for a cloud
 *         icon), and for a logo or a cloud icon its title, a logo's brand colour (hex, no '#'), a
 *         cloud icon's SVG (cleaned by packages/icons). `kind` is derived from what it holds.
 */
export interface IconEntry {
  n: string;
  t: string[];
  c: number[];
  d: string[];
  title?: string;
  hex?: string;
  svg?: string;
  kind: IconKind;
}

/**
 * IconSource
 *
 * Usage:  an icon as a set's JSON holds it (a logo's path data is one string, a cloud icon has no
 *         tags nor paths, no kind is written); iconSetOf makes it an IconEntry.
 */
export interface IconSource {
  n: string;
  t?: string[];
  c: number[];
  d?: string[] | string;
  title?: string;
  hex?: string;
  svg?: string;
  kind?: IconKind;
}

/**
 * IconSetData
 *
 * Usage:  a set as its JSON holds it (icons.json, logos.json, cloud-<provider>.json).
 */
export interface IconSetData {
  version: string;
  /** The provider's name, for a cloud pack. */
  title?: string;
  /** Where a cloud pack was taken from. */
  source?: string;
  licence?: string;
  categories: string[];
  icons: IconSource[];
}

/**
 * IconSet
 *
 * Usage:  a set of the library: which, the version it was made from, its title and source (a
 *         cloud pack's), its licence or terms (shown in the tab's foot; every set but Lucide's
 *         ends with a line saying the marks stay their owners' trademarks), its categories'
 *         titles, its icons in order (Lucide's by name, the others by title), and by name.
 */
export interface IconSet {
  id: IconSetId;
  version: string;
  title?: string;
  source?: string;
  licence?: string;
  categories: string[];
  icons: IconEntry[];
  byName: Map<string, IconEntry>;
}

/**
 * setOfName
 *
 * Args:    name: an icon's (a brick's text)
 * Returns: the set it belongs to, by its prefix: 'logo-' the logos; 'aws-', 'azure-', 'gcp-',
 *          'k8s-' a cloud provider's; any other Lucide's
 * Purpose: called for each icon drawn, each frame: compares prefixes, allocates nothing
 */
export function setOfName(name: string): IconSetId {
  if (name.startsWith(LOGO_PREFIX)) {
    return 'logos';
  }

  for (const provider of CLOUD_PROVIDERS) {
    if (name.startsWith(provider.prefix)) {
      return provider.set;
    }
  }

  return 'icons';
}

// The sets' JSON beside Lucide's, each a chunk; a cloud pack not built is simply absent. Found by
// path rather than by the package's name, as a glob must be, and typed unknown, so TypeScript
// never reads the large files
const SET_FILES = import.meta.glob<{ default: unknown }>([
  '../../../../packages/icons/logos.json',
  '../../../../packages/icons/cloud-*.json',
]);

// The file of a set, among SET_FILES
function fileOf(id: IconSetId): (() => Promise<{ default: unknown }>) | undefined {
  return SET_FILES[`../../../../packages/icons/${id}.json`];
}

/**
 * installedCloudProviders
 *
 * Returns: the cloud providers whose pack is built, in the Cloud tab's order (the others are
 *          "Not installed")
 */
export function installedCloudProviders(): CloudProvider[] {
  return CLOUD_PROVIDERS.filter((provider) => fileOf(provider.set) !== undefined).map(
    (provider) => provider.id,
  );
}

// The sets once asked for, shared by the board's drawing and the library
const loadingSets = new Map<IconSetId, Promise<IconSet | null>>();

/**
 * loadIconSet
 *
 * Args:    id: a set
 * Returns: the set, loaded once (each set is a chunk of its own); null for a cloud provider whose
 *          pack is not built
 */
export function loadIconSet(id: IconSetId): Promise<IconSet | null> {
  let loading = loadingSets.get(id);

  if (!loading) {
    if (id === 'icons') {
      loading = import('@applied/icons/icons.json').then(({ default: data }) =>
        iconSetOf(data as IconSetData, 'icons'),
      );
    } else {
      const file = fileOf(id);
      loading = file
        ? file().then(({ default: data }) => iconSetOf(data as IconSetData, id))
        : Promise.resolve(null);
    }

    loadingSets.set(id, loading);
    // A load that failed is asked again next time
    loading.catch(() => {
      loadingSets.delete(id);
    });
  }

  return loading;
}

/**
 * loadIcons
 *
 * Returns: Lucide's icons, loaded once (their JSON is a chunk of its own, about 175 KB compressed)
 */
export async function loadIcons(): Promise<IconSet> {
  const set = await loadIconSet('icons');

  if (!set) {
    throw new Error("Lucide's icons are missing");
  }

  return set;
}

/**
 * iconSetOf
 *
 * Args:    data: a set as its JSON holds it; id: which set (Lucide's by default)
 * Returns: the set, its icons made entries (a logo's path in a list, their kind derived) and
 *          found by name
 */
export function iconSetOf(data: IconSetData, id: IconSetId = 'icons'): IconSet {
  const icons = data.icons.map(entryOf);

  return { ...data, id, icons, byName: new Map(icons.map((icon) => [icon.n, icon])) };
}

// An icon of a set's JSON as an entry: an SVG drawn as an image, a coloured path filled, the rest
// stroked
function entryOf(source: IconSource): IconEntry {
  const d = source.d === undefined ? [] : typeof source.d === 'string' ? [source.d] : source.d;
  const kind: IconKind =
    source.svg !== undefined ? 'image' : source.hex !== undefined ? 'fill' : 'stroke';

  return { ...source, t: source.t ?? [], d, kind };
}

/**
 * iconTitle
 *
 * Args:    icon: an icon of the library
 * Returns: what the library shows under it or in its tooltip: its title, else its name
 */
export function iconTitle(icon: IconEntry): string {
  return icon.title ?? icon.n;
}

/**
 * iconTinted
 *
 * Args:    icon: the icon a brick names, undefined when its set does not hold it; color: the
 *          brick's colour
 * Returns: whether it is drawn in its brick's colour (its cell's coverage tinted): Lucide's icons
 *          and unknown names always; a logo or a cloud icon only in a colour other than Ink, as
 *          in Ink it keeps its own colours
 */
export function iconTinted(icon: IconEntry | undefined, color: number): boolean {
  return icon === undefined || icon.kind === 'stroke' || color !== COLOR_INK;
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

// How well an icon matches a query (lowercase, trimmed, not empty): a logo's or a cloud icon's
// name without its set's prefix, and its title, count as its name
function rankOf(icon: IconEntry, query: string): number {
  const name = icon.kind === 'stroke' ? icon.n : icon.n.slice(icon.n.indexOf('-') + 1);
  const title = icon.title?.toLowerCase() ?? '';

  if (name.startsWith(query) || title.startsWith(query)) {
    return NAME_PREFIX;
  }

  // "hard drive" finds hard-drive
  if (name.includes(query) || name.replaceAll('-', ' ').includes(query) || title.includes(query)) {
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
 *   - set:      a set of the library (any)
 *   - query:    what the search field holds, matched against names, titles and Lucide's tags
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
