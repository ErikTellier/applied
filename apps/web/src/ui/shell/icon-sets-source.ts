// The icon sets as the inspector's Insert mode reads them (docs/specs/icon-sets.md, Technical
// requirements, `icon-set.ts`): one small module standing between the UI and board/icon-set.ts,
// passing the sets' API through (loadIconSet, setOfName, installedCloudProviders, searchIcons)
// with the looser shapes the Insert mode and its tests use, so a fake set in a test needs only the
// fields the panel reads.
import {
  installedCloudProviders as installedProviders,
  loadIconSet as loadSet,
  searchIcons as searchSet,
  setOfName as setOf,
  type IconEntry,
  type IconSet,
  type IconSetId as SetId,
} from '../../board/icon-set.js';

/** A set of icons the library holds: Lucide's, the logos, and each cloud provider's. */
export type IconSetId = SetId;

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
export interface SetIcon extends Omit<IconEntry, 'd' | 't' | 'kind'> {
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
export interface AnyIconSet extends Omit<IconSet, 'id' | 'icons' | 'byName'> {
  icons: SetIcon[];
  byName: Map<string, SetIcon>;
}

/** The cloud providers, in the order of their buttons, with the names the buttons show. */
export const CLOUD_PROVIDERS: readonly { id: CloudSetId; title: string }[] = [
  { id: 'cloud-aws', title: 'AWS' },
  { id: 'cloud-azure', title: 'Azure' },
  { id: 'cloud-gcp', title: 'Google Cloud' },
  { id: 'cloud-k8s', title: 'Kubernetes' },
];

/**
 * loadIconSet
 *
 * Args:    id: a set
 * Returns: the set, loaded once; null for a set not installed
 */
export function loadIconSet(id: IconSetId): Promise<AnyIconSet | null> {
  return loadSet(id);
}

/**
 * setOfName
 *
 * Args:    name: an icon's name, the brick's text
 * Returns: the set it belongs to, found from its prefix
 */
export function setOfName(name: string): IconSetId {
  return setOf(name);
}

/**
 * installedCloudProviders
 *
 * Returns: the cloud providers whose pack is in the repo, as their sets
 */
export function installedCloudProviders(): readonly CloudSetId[] {
  return installedProviders().map((provider) => `cloud-${provider}` as const);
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
  // The panel's sets are board/icon-set.ts's, loaded by loadIconSet; a test's fake has their shape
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
