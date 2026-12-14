// The page tree's rows (docs/specs/whiteboard-shell.md, §2), apart from React so they are tested
// alone: the notebook's sections become the tree's folders, its first level, each followed by its
// pages and subpages unless the folder is folded; a page's folded subpages are left out and
// counted. Where a new page goes is here too: in the current page's folder, right after the
// current page (and its subpages), at its level.
import { BRICK_COLORS } from '@applied/contracts/brick';
import type { Notebook, NotebookPage, NotebookSection } from '../../api/notebook.js';
import {
  sectionPages,
  subtreeOf,
  visiblePages,
  type ListedPage,
  type PageTarget,
} from '../../board/notebook.js';

/** How far a level of the tree is indented, in pixels (the design canvas's 14). */
export const TREE_INDENT_PX = 14;

/** A row's left padding at the first level (a folder), in pixels. */
export const TREE_PAD_PX = 4;

/** The colour names of the palette, in its order, for the folders' swatches. */
export const FOLDER_COLOUR_NAMES = [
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
 * folderColour
 *
 * Args:    colour: a palette index (a section's colour)
 * Returns: its CSS colour, the tint of the folder's icon
 */
export function folderColour(colour: number): string {
  const value = BRICK_COLORS[colour] ?? BRICK_COLORS[0];
  return `#${value.toString(16).padStart(6, '0')}`;
}

/**
 * TreeRow
 *
 * Usage:  a row of the tree: a folder (a section), folded or not, with how many pages it holds;
 * or a page, with its folder, its depth under the folder (0 to MAX_PAGE_DEPTH), its place among
 * its folder's pages, whether its chevron is open, folded or absent, and how many pages its fold
 * hides.
 */
export type TreeRow =
  | { kind: 'folder'; section: NotebookSection; folded: boolean; pages: number }
  | {
      kind: 'page';
      page: NotebookPage;
      section: number;
      depth: number;
      index: number;
      fold: 'none' | 'open' | 'folded';
      hides: number;
    };

/**
 * treeRows
 *
 * Args:    notebook; folded: the ids of the folders folded
 * Returns: the tree's rows in their order: each folder, then (unless folded) its visible pages
 */
export function treeRows(notebook: Notebook, folded: ReadonlySet<number>): TreeRow[] {
  const rows: TreeRow[] = [];

  for (const section of notebook.sections) {
    const listed = sectionPages(notebook, section.id);
    const isFolded = folded.has(section.id);
    rows.push({ kind: 'folder', section, folded: isFolded, pages: listed.length });

    if (isFolded) {
      continue;
    }

    const places = new Map(listed.map((entry, index) => [entry.page.id, index]));

    for (const entry of visiblePages(listed)) {
      const index = places.get(entry.page.id) ?? 0;
      const below = hiddenBelow(listed, index);
      const fold = below === 0 ? 'none' : entry.page.folded === true ? 'folded' : 'open';
      rows.push({
        kind: 'page',
        page: entry.page,
        section: section.id,
        depth: entry.depth,
        index,
        fold,
        hides: fold === 'folded' ? below : 0,
      });
    }
  }

  return rows;
}

// How many pages are under the one at `index` (the pages after it deeper than it)
function hiddenBelow(listed: readonly ListedPage[], index: number): number {
  const depth = listed[index]?.depth ?? 0;
  let end = index + 1;

  while (end < listed.length && (listed[end]?.depth ?? 0) > depth) {
    end += 1;
  }

  return end - index - 1;
}

/**
 * treeLevel
 *
 * Args:    row: a row of the tree
 * Returns: its level: 0 for a folder, 1 to 3 for a page
 */
export function treeLevel(row: TreeRow): number {
  return row.kind === 'folder' ? 0 : row.depth + 1;
}

/**
 * newPageFolder
 *
 * Args:    notebook; current: the id of the page shown
 * Returns: the folder a new page goes in: the current page's, else the first one
 */
export function newPageFolder(notebook: Notebook, current: number): number | undefined {
  return notebook.pages.find((page) => page.id === current)?.section ?? notebook.sections[0]?.id;
}

/**
 * newPageTarget
 *
 * Args:    notebook: with the new page in it (at its folder's end, as the API makes it);
 *          made: the new page's id; after: the page it should follow
 * Returns: where to move it (movePage's target): right after `after` and its subpages, at its
 *          depth; undefined when `after` is not in the new page's folder, or the page is already
 *          there
 */
export function newPageTarget(
  notebook: Notebook,
  made: number,
  after: number,
): PageTarget | undefined {
  const page = notebook.pages.find((candidate) => candidate.id === made);
  const anchor = notebook.pages.find((candidate) => candidate.id === after);

  if (!page || anchor?.section !== page.section || made === after) {
    return undefined;
  }

  const rest = sectionPages(notebook, page.section).filter((entry) => entry.page.id !== made);
  const subtree = subtreeOf(notebook, after).filter((id) => id !== made);
  const last = subtree[subtree.length - 1] ?? after;
  const index = rest.findIndex((entry) => entry.page.id === last) + 1;
  const depth = rest.find((entry) => entry.page.id === after)?.depth ?? 0;
  const now = sectionPages(notebook, page.section).findIndex((entry) => entry.page.id === made);
  const nowDepth = sectionPages(notebook, page.section)[now]?.depth ?? 0;

  return now === index && nowDepth === depth ? undefined : { section: page.section, index, depth };
}

/**
 * PagePath
 *
 * Usage:  the top bar's path to a page.
 * Fields:
 *   - folder: the name of the page's folder ('' when it has none)
 *   - ancestors: the pages above it, the top one first
 *   - title: the page's own title ('' when there is no such page)
 */
export interface PagePath {
  folder: string;
  ancestors: { id: number; title: string }[];
  title: string;
}

/**
 * pagePath
 *
 * Args:    notebook; id: the page shown
 * Returns: its path: its folder, every page above it (through `parent`), then its title
 * Purpose: the top bar names where a subpage sits, not only its folder. The walk stops at a page
 *          already met, so a broken parent chain cannot loop.
 */
export function pagePath(notebook: Notebook, id: number): PagePath {
  const byId = new Map(notebook.pages.map((page) => [page.id, page]));
  const page = byId.get(id);
  const folder = notebook.sections.find((section) => section.id === page?.section)?.name ?? '';
  const ancestors: { id: number; title: string }[] = [];
  const met = new Set([id]);
  let parent = page?.parent ?? 0;

  while (parent > 0 && !met.has(parent)) {
    const above = byId.get(parent);

    if (!above) {
      break;
    }

    met.add(parent);
    ancestors.unshift({ id: above.id, title: above.title });
    parent = above.parent;
  }

  return { folder, ancestors, title: page?.title ?? '' };
}
