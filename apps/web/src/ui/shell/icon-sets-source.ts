// The icon sets as the inspector's Insert mode reads them (docs/specs/icon-sets.md, Technical
// requirements, `icon-set.ts`): one small module standing between the UI and board/icon-set.ts,
// written against the sets' API (loadIconSet, setOfName, installedCloudProviders, the entries'
// title, hex, svg and kind) so the UI does not change when that API lands. Until then it serves
// Lucide's icons from loadIcons() and says every other set is not installed, so the Logos and
// Cloud tabs show their empty states. Switching it to the real API is this file's change alone.
import {
  loadIcons,
  searchIcons as searchSet,
  type IconEntry,
  type IconSet,
} from '../../board/icon-set.js';

/** A set of icons the library holds: Lucide's, the logos, and each cloud provider's. */
export type IconSetId = 'icons' | 'logos' | 'cloud-aws' | 'cloud-azure' | 'cloud-gcp' | 'cloud-k8s';

/** A cloud provider's set. */
export type CloudSetId = Extract<IconSetId, `cloud-${string}`>;

/** How an icon is drawn: Lucide's strokes, a logo's filled mark, a cloud icon's own picture. */
export type IconKind = 'stroke' | 'fill' | 'image';

/**
 * SetIcon
 *
 * Usage:  an icon of any set: Lucide's fields, plus a logo's or a cloud icon's title (the name
 *         shown under its tile), its brand colour (hex, without #), its picture (svg, already
 *         cleaned of scripts and external references) and how it is drawn.
 */
export interface SetIcon extends Omit<IconEntry, 'd' | 't'> {
  t?: string[];
  d?: string[] | string;
  title?: string;
  hex?: string;
  svg?: string;
  kind?: IconKind;
}

/**
 * AnyIconSet
 *
 * Usage:  a set as the Insert mode shows it: its version, licence, categories and icons.
 */
export interface AnyIconSet extends Omit<IconSet, 'icons' | 'byName'> {
  icons: SetIcon[];
  byName: Map<string, SetIcon>;
}

/** The cloud providers, in the order of their chips, with the names the chips show. */
export const CLOUD_PROVIDERS: readonly { id: CloudSetId; title: string }[] = [
  { id: 'cloud-aws', title: 'AWS' },
  { id: 'cloud-azure', title: 'Azure' },
  { id: 'cloud-gcp', title: 'Google Cloud' },
  { id: 'cloud-k8s', title: 'Kubernetes' },
];

// The names' prefixes of the sets other than Lucide's (docs/specs/icon-sets.md, Names)
const PREFIXES: readonly [string, IconSetId][] = [
  ['logo-', 'logos'],
  ['aws-', 'cloud-aws'],
  ['azure-', 'cloud-azure'],
  ['gcp-', 'cloud-gcp'],
  ['k8s-', 'cloud-k8s'],
];

/**
 * loadIconSet
 *
 * Args:    id: a set
 * Returns: the set, loaded once; null for a set not installed (today, every one but Lucide's)
 */
export function loadIconSet(id: IconSetId): Promise<AnyIconSet | null> {
  return id === 'icons' ? loadIcons() : Promise.resolve(null);
}

/**
 * setOfName
 *
 * Args:    name: an icon's name, the brick's text
 * Returns: the set it belongs to, found from its prefix
 */
export function setOfName(name: string): IconSetId {
  return PREFIXES.find(([prefix]) => name.startsWith(prefix))?.[1] ?? 'icons';
}

/**
 * installedCloudProviders
 *
 * Returns: the cloud providers whose pack is in the repo (none yet)
 */
export function installedCloudProviders(): readonly CloudSetId[] {
  return [];
}

/**
 * searchIcons
 *
 * Args:    set: any set; query, category, recent: as board/icon-set.ts's searchIcons takes them
 * Returns: the set's icons shown for them, ranked as Lucide's are
 */
export function searchIcons(
  set: AnyIconSet,
  query: string,
  category: number,
  recent: readonly string[],
): SetIcon[] {
  // Only Lucide's set loads until the sets' API lands; its searchIcons then searches every set
  return searchSet(set as unknown as IconSet, query, category, recent);
}

/**
 * kindOf
 *
 * Args:    icon: an icon of any set
 * Returns: how it is drawn: its own kind, else a picture if it has one, a filled mark if it has a
 *          colour, Lucide's strokes otherwise
 */
export function kindOf(icon: SetIcon): IconKind {
  return (
    icon.kind ?? (icon.svg !== undefined ? 'image' : icon.hex !== undefined ? 'fill' : 'stroke')
  );
}
