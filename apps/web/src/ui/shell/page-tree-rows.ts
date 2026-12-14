// The page tree's rows (docs/specs/whiteboard-shell.md, §2), apart from React so they are tested
// alone: the notebook's sections become the tree's folders, each followed by the folders inside
// it, then its pages and subpages, unless the folder is folded (docs/specs/page-tree-nesting.md:
// folders in folders and pages under pages without limit); a page's folded subpages are left out
// and counted. Where a new page goes is here too: in the current page's folder, right after the
// current page (and its subpages), at its level.
import { BRICK_COLORS } from '@applied/contracts/brick';
import type { Notebook, NotebookPage, NotebookSection } from '../../api/notebook.js';
import {
  parentOf,
  sectionAncestors,
  sectionPages,
  subtreeOf,
  visiblePages,
  type ListedPage,
  type PageTarget,
} from '../../board/notebook.js';

/** How far a level of pages is indented, in pixels (docs/specs/page-tree-sections.md: 18). */
export const TREE_INDENT_PX = 18;

/** The left padding of a section's title and of its first level of pages, in pixels. */
export const TREE_PAD_PX = 8;

// Half a page's icon (16 px) less half the branch line (2 px): the line runs under the icon's middle
const BRANCH_LINE_OFFSET_PX = 7;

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
 * Usage:  a row of the tree, at its level (treeLevel): a folder (a section), folded or not, with
 * how many pages it holds with its folders' and whether it holds nothing at all; or a page, with
 * its folder, its depth under the folder (0, at its top), its place among its folder's pages,
 * whether its chevron is open, folded or absent, and how many pages its fold hides.
 */
export type TreeRow =
  | {
      kind: 'folder';
      section: NotebookSection;
      level: number;
      folded: boolean;
      pages: number;
      empty: boolean;
    }
  | {
      kind: 'page';
      page: NotebookPage;
      section: number;
      depth: number;
      level: number;
      index: number;
      fold: 'none' | 'open' | 'folded';
      hides: number;
    };

/**
 * treeRows
 *
 * Args:    notebook; folded: the ids of the folders folded
 * Returns: the tree's rows in their order: each folder, then (unless folded) the folders inside
 *          it, then its visible pages
 */
export function treeRows(notebook: Notebook, folded: ReadonlySet<number>): TreeRow[] {
  const rows: TreeRow[] = [];
  const known = new Set(notebook.sections.map((section) => section.id));
  const children = new Map<number, NotebookSection[]>();
  const own = new Map<number, number>();

  for (const section of notebook.sections) {
    // A folder whose parent is gone, or itself, shows at the first level
    const parent = parentOf(section);
    const holder = parent !== section.id && known.has(parent) ? parent : 0;
    children.set(holder, [...(children.get(holder) ?? []), section]);
  }

  for (const page of notebook.pages) {
    own.set(page.section, (own.get(page.section) ?? 0) + 1);
  }

  // The pages a folder holds with its folders'; a folder met again (a loop) counts none
  const counted = new Set<number>();
  const total = (id: number): number => {
    if (counted.has(id)) {
      return 0;
    }

    counted.add(id);
    return (children.get(id) ?? []).reduce((sum, child) => sum + total(child.id), own.get(id) ?? 0);
  };
  const met = new Set<number>();
  const walk = (section: NotebookSection, level: number): void => {
    if (met.has(section.id)) {
      return;
    }

    met.add(section.id);
    counted.clear();
    const inner = children.get(section.id) ?? [];
    const listed = sectionPages(notebook, section.id);
    const isFolded = folded.has(section.id);
    rows.push({
      kind: 'folder',
      section,
      level,
      folded: isFolded,
      pages: total(section.id),
      empty: inner.length === 0 && listed.length === 0,
    });

    if (isFolded) {
      return;
    }

    for (const child of inner) {
      walk(child, level + 1);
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
        level: level + 1 + entry.depth,
        index,
        fold,
        hides: fold === 'folded' ? below : 0,
      });
    }
  };

  for (const section of children.get(0) ?? []) {
    walk(section, 0);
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
 * Returns: its level: 0 for a folder of the first level, one more for each folder or page it
 *          lies in or under
 */
export function treeLevel(row: TreeRow): number {
  return row.level;
}

/**
 * levelIndent
 *
 * Args:    level: a row's level, as treeLevel gives it (0 for a section's title, 1 and more below)
 * Returns: its left padding, in pixels
 * Purpose: a folder is a section's title, so its pages start at its own padding, not one level in:
 *          a page under the folder at the padding, each subpage level TREE_INDENT_PX further
 */
export function levelIndent(level: number): number {
  return TREE_PAD_PX + TREE_INDENT_PX * Math.max(0, level - 1);
}

/**
 * branchLines
 *
 * Args:    rows: the tree's rows, in order (treeRows); branch: the ids of the page shown and of
 *          the pages above it
 * Returns: for each row, where the open page's branch line runs on it, in pixels from the row's
 *          left edge; undefined for a row without one
 * Purpose: the line goes down from each page of the branch to the next one, without a gap: under
 *          a parent's icon, on every row from the one after the parent to its child on the
 *          branch. A page right under its folder has no parent page, so no line leads to it.
 */
export function branchLines(
  rows: readonly TreeRow[],
  branch: ReadonlySet<number>,
): (number | undefined)[] {
  const lines: (number | undefined)[] = rows.map(() => undefined);

  rows.forEach((row, at) => {
    if (row.kind === 'folder' || row.depth === 0 || !branch.has(row.page.id)) {
      return;
    }

    const left = levelIndent(row.level - 1) + BRANCH_LINE_OFFSET_PX;

    // Up to its parent: the rows between are the parent's other subpages, listed before it
    for (let above = at; above >= 0; above -= 1) {
      const passed = rows[above];

      if (!passed || passed.kind === 'folder' || passed.level < row.level) {
        break;
      }

      lines[above] = left;
    }
  });

  return lines;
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
 *   - folders: the names of the folders it lies in, its section first, its own folder last (none
 *     when it has none)
 *   - ancestors: the pages above it, the top one first
 *   - title: the page's own title ('' when there is no such page)
 */
export interface PagePath {
  folders: string[];
  ancestors: { id: number; title: string }[];
  title: string;
}

/**
 * pagePath
 *
 * Args:    notebook; id: the page shown
 * Returns: its path: its folders, every page above it (through `parent`), then its title
 * Purpose: the top bar names where a subpage sits, not only its folder. The walk stops at a page
 *          already met, so a broken parent chain cannot loop.
 */
export function pagePath(notebook: Notebook, id: number): PagePath {
  const byId = new Map(notebook.pages.map((page) => [page.id, page]));
  const page = byId.get(id);
  const folder = notebook.sections.find((section) => section.id === page?.section);
  const folders = folder
    ? [...sectionAncestors(notebook, folder.id).map((section) => section.name), folder.name]
    : [];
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

  return { folders, ancestors, title: page?.title ?? '' };
}
