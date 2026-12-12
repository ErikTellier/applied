// The notebook's arrangement (docs/specs/notebook.md), apart from the page and the API so it is
// tested alone: a section's pages listed with their depth, a page moved with its subpages (a
// drag in the lists), a section moved, and the notebook changed locally as the API's answers say,
// so the lists follow at once and the next description confirms them. A page's parent is the
// nearest page before it one level up: depths and parents say the same thing, and moving works
// on depths. The page tree's folds, and Indent, Outdent and Move to section, are here too
// (docs/specs/page-tree.md).
import type {
  DeletedPage,
  DeletedSection,
  Notebook,
  NotebookOrder,
  NotebookPage,
  NotebookSection,
} from '../api/notebook.js';
import { DEFAULT_SECTION_NAME } from '@applied/contracts/title';

/** The deepest a page is indented: under a page under a page, three levels as OneNote's. */
export const MAX_PAGE_DEPTH = 2;

/**
 * The drag's data type of a page of the lists, its id the value: dropped on a whiteboard it makes
 * the page's card there, on a note a link to it (docs/specs/ribbon-unified.md, item 12).
 */
export const PAGE_DRAG_TYPE = 'application/x-applied-page';

/** A page as a section lists it: the page and how deep it is indented (0 to MAX_PAGE_DEPTH). */
export interface ListedPage {
  page: NotebookPage;
  depth: number;
}

/**
 * sectionPages
 *
 * Args:    notebook; section: a section's id
 * Returns: its pages in their order, each with its depth (a parent missing or after it counts
 *          as none)
 */
export function sectionPages(notebook: Notebook, section: number): ListedPage[] {
  const depths = new Map<number, number>();
  const listed: ListedPage[] = [];

  for (const page of notebook.pages) {
    if (page.section !== section) {
      continue;
    }

    const above = depths.get(page.parent);
    const depth = above === undefined ? 0 : Math.min(above + 1, MAX_PAGE_DEPTH);
    depths.set(page.id, depth);
    listed.push({ page, depth });
  }

  return listed;
}

/**
 * orderOf
 *
 * Args:    notebook
 * Returns: its arrangement, as PUT /v1/notebook/order takes it
 */
export function orderOf(notebook: Notebook): NotebookOrder {
  return {
    sections: notebook.sections.map((section) => section.id),
    pages: notebook.sections.flatMap((section) =>
      sectionPages(notebook, section.id).map(({ page, depth }) => ({
        id: page.id,
        section: section.id,
        parent: depth === 0 ? 0 : page.parent,
      })),
    ),
  };
}

// Parents from depths: each page's is the nearest page before it one level up
function parented(
  listed: { id: number; depth: number }[],
  section: number,
): NotebookOrder['pages'] {
  const last: number[] = [];

  return listed.map(({ id, depth }) => {
    const level = Math.min(depth, last.length, MAX_PAGE_DEPTH);
    last.length = level;
    last.push(id);
    return { id, section, parent: level === 0 ? 0 : (last[level - 1] ?? 0) };
  });
}

/**
 * subtreeOf
 *
 * Args:    notebook; id: a page's
 * Returns: the page and its subpages (the pages after it deeper than it), in their order
 */
export function subtreeOf(notebook: Notebook, id: number): number[] {
  const page = notebook.pages.find((candidate) => candidate.id === id);

  if (!page) {
    return [];
  }

  const listed = sectionPages(notebook, page.section);
  const start = listed.findIndex((entry) => entry.page.id === id);
  const depth = listed[start]?.depth ?? 0;
  let end = start + 1;

  while (end < listed.length && (listed[end]?.depth ?? 0) > depth) {
    end += 1;
  }

  return listed.slice(start, end).map((entry) => entry.page.id);
}

/**
 * PageTarget
 *
 * Usage:  where a page is dropped: its section, the place among that section's pages counted
 * without the page and its subpages (0, first), and the depth asked for (clamped to what the page
 * before allows).
 */
export interface PageTarget {
  section: number;
  index: number;
  depth: number;
}

/**
 * movePage
 *
 * Args:    notebook; id: the page dragged; target: where it goes
 * Returns: the arrangement with the page and its subpages there, their depths shifted as the
 *          page's; undefined when nothing changes or the page is unknown
 */
export function movePage(
  notebook: Notebook,
  id: number,
  target: PageTarget,
): NotebookOrder | undefined {
  const page = notebook.pages.find((candidate) => candidate.id === id);

  if (!page || !notebook.sections.some((section) => section.id === target.section)) {
    return undefined;
  }

  const moved = new Set(subtreeOf(notebook, id));
  const from = sectionPages(notebook, page.section).filter((entry) => moved.has(entry.page.id));
  const baseDepth = from[0]?.depth ?? 0;
  const rest = sectionPages(notebook, target.section).filter((entry) => !moved.has(entry.page.id));
  const index = Math.max(0, Math.min(target.index, rest.length));
  const before = rest[index - 1];
  const depth = Math.max(0, Math.min(target.depth, before ? before.depth + 1 : 0, MAX_PAGE_DEPTH));
  const shifted = from.map((entry) => ({
    id: entry.page.id,
    depth: Math.min(entry.depth - baseDepth + depth, MAX_PAGE_DEPTH),
  }));
  const placed = [
    ...rest.slice(0, index).map((entry) => ({ id: entry.page.id, depth: entry.depth })),
    ...shifted,
    ...rest.slice(index).map((entry) => ({ id: entry.page.id, depth: entry.depth })),
  ];
  const order = orderOf(notebook);
  const pages = notebook.sections.flatMap((section) => {
    if (section.id === target.section) {
      return parented(placed, section.id);
    }

    return parented(
      sectionPages(notebook, section.id)
        .filter((entry) => !moved.has(entry.page.id))
        .map((entry) => ({ id: entry.page.id, depth: entry.depth })),
      section.id,
    );
  });
  const next = { sections: order.sections, pages };

  return JSON.stringify(next) === JSON.stringify(order) ? undefined : next;
}

/**
 * moveSection
 *
 * Args:    notebook; id: the section dragged; index: its place among the others (0, first)
 * Returns: the arrangement with the section there; undefined when nothing changes
 */
export function moveSection(
  notebook: Notebook,
  id: number,
  index: number,
): NotebookOrder | undefined {
  const order = orderOf(notebook);
  const rest = order.sections.filter((section) => section !== id);

  if (rest.length === order.sections.length) {
    return undefined;
  }

  const at = Math.max(0, Math.min(index, rest.length));
  const sections = [...rest.slice(0, at), id, ...rest.slice(at)];

  return sections.every((section, i) => section === order.sections[i])
    ? undefined
    : { sections, pages: order.pages };
}

/**
 * arranged
 *
 * Args:    notebook; order: an arrangement of it
 * Returns: the notebook arranged so, as the API will have written it
 */
export function arranged(notebook: Notebook, order: NotebookOrder): Notebook {
  const sections = new Map(notebook.sections.map((section) => [section.id, section]));
  const pages = new Map(notebook.pages.map((page) => [page.id, page]));

  return {
    sections: order.sections.flatMap((id, ord) => {
      const section = sections.get(id);
      return section ? [{ ...section, ord }] : [];
    }),
    pages: order.pages.flatMap(({ id, section, parent }, ord) => {
      const page = pages.get(id);
      return page ? [{ ...page, section, parent, ord }] : [];
    }),
  };
}

/**
 * withPage, withoutPage, withSection, withoutSection
 *
 * Args:    notebook; a page or section as the API answered it (made, changed or given back), or
 *          one deleted
 * Returns: the notebook with it in its place, or without it (a deleted page's subpages moved up)
 */
export function withPage(notebook: Notebook, page: NotebookPage): Notebook {
  const known = notebook.pages.some((candidate) => candidate.id === page.id);
  const pages = known
    ? notebook.pages.map((candidate) => (candidate.id === page.id ? page : candidate))
    : [...notebook.pages, page];

  return { ...notebook, pages: sortPages(notebook.sections, pages) };
}

export function withoutPage(notebook: Notebook, page: DeletedPage | NotebookPage): Notebook {
  return {
    ...notebook,
    pages: notebook.pages
      .filter((candidate) => candidate.id !== page.id)
      .map((candidate) =>
        candidate.parent === page.id ? { ...candidate, parent: page.parent } : candidate,
      ),
  };
}

export function withSection(
  notebook: Notebook,
  section: NotebookSection,
  pages: NotebookPage[] = [],
): Notebook {
  const known = notebook.sections.some((candidate) => candidate.id === section.id);
  const sections = known
    ? notebook.sections.map((candidate) => (candidate.id === section.id ? section : candidate))
    : [...notebook.sections, section].sort((a, b) => a.ord - b.ord);
  const given = new Set(pages.map((page) => page.id));

  return {
    sections,
    pages: sortPages(sections, [...notebook.pages.filter((page) => !given.has(page.id)), ...pages]),
  };
}

export function withoutSection(notebook: Notebook, section: DeletedSection): Notebook {
  return {
    sections: notebook.sections.filter((candidate) => candidate.id !== section.id),
    pages: notebook.pages.filter((page) => page.section !== section.id),
  };
}

// Pages by their section's place, then their own
function sortPages(sections: NotebookSection[], pages: NotebookPage[]): NotebookPage[] {
  const place = new Map(sections.map((section, index) => [section.id, index]));

  return [...pages].sort(
    (a, b) =>
      (place.get(a.section) ?? 0) - (place.get(b.section) ?? 0) || a.ord - b.ord || a.id - b.id,
  );
}

/**
 * pageNear
 *
 * Args:    notebook; id: a page about to go
 * Returns: the page to show instead: the one before it in its section, else the one after, else
 *          the first of the notebook's other pages
 */
export function pageNear(notebook: Notebook, id: number): NotebookPage | undefined {
  const page = notebook.pages.find((candidate) => candidate.id === id);
  const listed = page ? sectionPages(notebook, page.section) : [];
  const at = listed.findIndex((entry) => entry.page.id === id);
  const gone = new Set(subtreeOf(notebook, id).slice(0, 1));

  return (
    listed[at - 1]?.page ??
    listed.slice(at + 1).find((entry) => !gone.has(entry.page.id))?.page ??
    notebook.pages.find((candidate) => candidate.id !== id)
  );
}

/**
 * boardNotebook
 *
 * Args:    title: the board's
 * Returns: the notebook of a board described by an API older than the notebook: one section, one
 *          page on the board
 */
export function boardNotebook(title: string): Notebook {
  return {
    sections: [{ id: 1, name: DEFAULT_SECTION_NAME, colour: 2, ord: 0 }],
    pages: [boardPage(title)],
  };
}

/**
 * boardPage
 *
 * Args:    title: the board's
 * Returns: the page of the board itself (region 0), in the first section
 */
export function boardPage(title: string): NotebookPage {
  return {
    id: 1,
    section: 1,
    parent: 0,
    ord: 0,
    title,
    created: '',
    kind: 'whiteboard',
    region: 0,
    view: null,
  };
}

/**
 * placeOf
 *
 * Args:    notebook; id: a page's
 * Returns: its place among its section's pages (0, first); -1 when it is not there
 */
export function placeOf(notebook: Notebook, id: number): number {
  const page = notebook.pages.find((candidate) => candidate.id === id);

  return page
    ? sectionPages(notebook, page.section).findIndex((entry) => entry.page.id === id)
    : -1;
}

/**
 * restoredPage
 *
 * Args:    notebook; page: a page deleted, as the API answered it; place: where it was among its
 *          section's pages
 * Returns: the notebook with it back there, under its parent if that page is still there, its
 *          subpages under it again
 */
export function restoredPage(notebook: Notebook, page: DeletedPage, place: number): Notebook {
  const listed = sectionPages(notebook, page.section);
  const at = Math.max(0, Math.min(place, listed.length));
  const parent = notebook.pages.some((candidate) => candidate.id === page.parent) ? page.parent : 0;
  const children = new Set(page.children);
  const row: NotebookPage = {
    id: page.id,
    section: page.section,
    parent: page.parent,
    ord: page.ord,
    title: page.title,
    created: page.created,
    kind: page.kind,
    region: page.region,
    view: page.view,
  };
  const pages = [
    ...listed.slice(0, at).map((entry) => entry.page),
    { ...row, parent },
    ...listed.slice(at).map((entry) => entry.page),
  ].map((candidate, ord) => ({
    ...candidate,
    ord,
    parent: children.has(candidate.id) ? page.id : candidate.parent,
  }));

  return {
    ...notebook,
    pages: sortPages(notebook.sections, [
      ...notebook.pages.filter((candidate) => candidate.section !== page.section),
      ...pages,
    ]),
  };
}

/**
 * restoredSection
 *
 * Args:    notebook; section: a section deleted, with its pages; place: where it was
 * Returns: the notebook with it and its pages back there
 */
export function restoredSection(
  notebook: Notebook,
  section: DeletedSection,
  place: number,
): Notebook {
  const { pages, ...row } = section;
  const at = Math.max(0, Math.min(place, notebook.sections.length));
  const sections = [...notebook.sections.slice(0, at), row, ...notebook.sections.slice(at)].map(
    (candidate, ord) => ({ ...candidate, ord }),
  );

  return { sections, pages: sortPages(sections, [...notebook.pages, ...pages]) };
}

/**
 * hasSubpages
 *
 * Args:    listed: a section's pages with their depths; index: one of them
 * Returns: whether the page there has subpages (the next page is deeper)
 */
export function hasSubpages(listed: readonly ListedPage[], index: number): boolean {
  const depth = listed[index]?.depth;
  const next = listed[index + 1]?.depth;

  return depth !== undefined && next !== undefined && next > depth;
}

/**
 * visiblePages
 *
 * Args:    listed: a section's pages with their depths, in order
 * Returns: those the pages list shows (docs/specs/page-tree.md): the subpages of a folded page
 *          left out, however deep
 */
export function visiblePages(listed: readonly ListedPage[]): ListedPage[] {
  const shown: ListedPage[] = [];
  // The depth past which pages are hidden, under a folded page
  let hiddenPast = Number.POSITIVE_INFINITY;

  for (const entry of listed) {
    if (entry.depth > hiddenPast) {
      continue;
    }

    shown.push(entry);
    hiddenPast = entry.page.folded === true ? entry.depth : Number.POSITIVE_INFINITY;
  }

  return shown;
}

/**
 * ancestorsOf
 *
 * Args:    notebook; id: a page's
 * Returns: the pages it is under, its parent first
 */
export function ancestorsOf(notebook: Notebook, id: number): NotebookPage[] {
  const byId = new Map(notebook.pages.map((page) => [page.id, page]));
  const found: NotebookPage[] = [];
  let parent = byId.get(id)?.parent ?? 0;

  // At most MAX_PAGE_DEPTH levels; the bound also stops a loop in a broken notebook
  while (parent !== 0 && found.length <= MAX_PAGE_DEPTH) {
    const page = byId.get(parent);

    if (!page) {
      break;
    }

    found.push(page);
    parent = page.parent;
  }

  return found;
}

/**
 * indentPage
 *
 * Args:    notebook; id: a page's
 * Returns: the arrangement with the page (and its subpages) one level deeper, under the page
 *          above it at its level; undefined when it cannot go deeper
 */
export function indentPage(notebook: Notebook, id: number): NotebookOrder | undefined {
  const page = notebook.pages.find((candidate) => candidate.id === id);

  if (!page) {
    return undefined;
  }

  const listed = sectionPages(notebook, page.section);
  const index = listed.findIndex((entry) => entry.page.id === id);
  const depth = listed[index]?.depth ?? 0;

  return movePage(notebook, id, { section: page.section, index, depth: depth + 1 });
}

/**
 * outdentPage
 *
 * Args:    notebook; id: a page's
 * Returns: the arrangement with the page (and its subpages) one level up, right after its
 *          parent's other subpages, so the pages after it keep their parent; undefined at the top
 */
export function outdentPage(notebook: Notebook, id: number): NotebookOrder | undefined {
  const page = notebook.pages.find((candidate) => candidate.id === id);

  if (!page || page.parent === 0) {
    return undefined;
  }

  const moved = new Set(subtreeOf(notebook, id));
  const rest = sectionPages(notebook, page.section).filter((entry) => !moved.has(entry.page.id));
  const parentTree = subtreeOf(notebook, page.parent).filter((other) => !moved.has(other));
  const last = parentTree[parentTree.length - 1];
  const index = rest.findIndex((entry) => entry.page.id === last) + 1;
  const parentDepth = rest.find((entry) => entry.page.id === page.parent)?.depth ?? 0;

  return movePage(notebook, id, { section: page.section, index, depth: parentDepth });
}

/**
 * moveToSection
 *
 * Args:    notebook; id: a page's; section: another section's
 * Returns: the arrangement with the page (and its subpages) at the end of that section, at the top
 *          level
 */
export function moveToSection(
  notebook: Notebook,
  id: number,
  section: number,
): NotebookOrder | undefined {
  return movePage(notebook, id, { section, index: Number.MAX_SAFE_INTEGER, depth: 0 });
}
