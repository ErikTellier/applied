// The notebook's arrangement (docs/specs/notebook.md), apart from the page and the API so it is
// tested alone: a section's pages listed with their depth, a page moved with its subpages (a
// drag in the lists), a section moved, and the notebook changed locally as the API's answers say,
// so the lists follow at once and the next description confirms them. A page's parent is the
// nearest page before it one level up: depths and parents say the same thing, and moving works
// on depths. The page tree's folds, and Indent, Outdent and Move to section, are here too
// (docs/specs/page-tree.md). Folders nest in folders and pages under pages without limit
// (docs/specs/page-tree-nesting.md): the sections keep one order, each folder after its parent,
// and every walk up a chain of parents stops at one already met, so a broken chain cannot loop.
import type {
  DeletedPage,
  DeletedSection,
  Notebook,
  NotebookOrder,
  NotebookPage,
  NotebookSection,
} from '../api/notebook.js';
import { DEFAULT_SECTION_NAME } from '@applied/contracts/title';

/**
 * The drag's data type of a page of the lists, its id the value: dropped on a whiteboard it makes
 * the page's card there (docs/specs/ribbon-unified.md, item 12).
 */
export const PAGE_DRAG_TYPE = 'application/x-applied-page';

// The type that names the dragged page in the drag's types, which a drag over the board can read
// (its data it can read only at the drop): PAGE_DRAG_TYPE, a dash and the page's id
const PAGE_ID_TYPE = `${PAGE_DRAG_TYPE}-`;

/**
 * pageDragType
 *
 * Args:    id: a page's
 * Returns: the drag's type that names it, set beside PAGE_DRAG_TYPE, so the board can draw the
 *          page's card under the pointer while it is dragged (docs/specs/page-cards-tile.md)
 */
export function pageDragType(id: number): string {
  return `${PAGE_ID_TYPE}${String(id)}`;
}

/**
 * draggedPage
 *
 * Args:    types: a drag's types
 * Returns: the page it carries, named by pageDragType; undefined for a drag of no page
 */
export function draggedPage(types: readonly string[]): number | undefined {
  for (const type of types) {
    if (type.startsWith(PAGE_ID_TYPE)) {
      const id = Number(type.slice(PAGE_ID_TYPE.length));
      return Number.isInteger(id) && id > 0 ? id : undefined;
    }
  }

  return undefined;
}

/** A page as a section lists it: the page and how deep it is indented (0, at the top). */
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
    const depth = above === undefined ? 0 : above + 1;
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
    sections: notebook.sections.map((section) => ({ id: section.id, parent: parentOf(section) })),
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
    const level = Math.min(depth, last.length);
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
  const depth = Math.max(0, Math.min(target.depth, before ? before.depth + 1 : 0));
  const shifted = from.map((entry) => ({
    id: entry.page.id,
    depth: entry.depth - baseDepth + depth,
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
 * parentOf
 *
 * Args:    section
 * Returns: the folder it lies in: 0 for the first level (an older description gives none)
 */
export function parentOf(section: NotebookSection): number {
  return section.parent ?? 0;
}

/**
 * sectionChildren
 *
 * Args:    notebook; parent: a folder's id, 0 for the first level
 * Returns: the folders lying right in it, in their order
 */
export function sectionChildren(notebook: Notebook, parent: number): NotebookSection[] {
  return notebook.sections.filter(
    (section) => parentOf(section) === parent && section.id !== parent,
  );
}

/**
 * sectionSubtree
 *
 * Args:    notebook; id: a folder's
 * Returns: the folder and every folder inside it, at any depth, in the sections' order (none when
 *          it is unknown)
 */
export function sectionSubtree(notebook: Notebook, id: number): number[] {
  if (!notebook.sections.some((section) => section.id === id)) {
    return [];
  }

  const inside = new Set([id]);
  let grew = true;

  while (grew) {
    grew = false;

    for (const section of notebook.sections) {
      if (!inside.has(section.id) && inside.has(parentOf(section))) {
        inside.add(section.id);
        grew = true;
      }
    }
  }

  return notebook.sections.filter((section) => inside.has(section.id)).map((section) => section.id);
}

/**
 * sectionAncestors
 *
 * Args:    notebook; id: a folder's
 * Returns: the folders it lies in, the first level first
 */
export function sectionAncestors(notebook: Notebook, id: number): NotebookSection[] {
  const byId = new Map(notebook.sections.map((section) => [section.id, section]));
  const found: NotebookSection[] = [];
  const met = new Set([id]);
  const own = byId.get(id);
  let parent = own ? parentOf(own) : 0;

  while (parent !== 0 && !met.has(parent)) {
    const section = byId.get(parent);

    if (!section) {
      break;
    }

    met.add(parent);
    found.unshift(section);
    parent = parentOf(section);
  }

  return found;
}

/**
 * canDeleteSection
 *
 * Args:    notebook; id: a folder's
 * Returns: whether it may be deleted: a folder inside another always, one of the first level
 *          unless it is the last
 */
export function canDeleteSection(notebook: Notebook, id: number): boolean {
  const section = notebook.sections.find((candidate) => candidate.id === id);

  return (
    section !== undefined && (parentOf(section) !== 0 || sectionChildren(notebook, 0).length > 1)
  );
}

// The sections in the one order the project keeps: each folder followed by the folders inside it,
// at any depth, folders of the same parent in the order given. A folder no chain reaches (a loop)
// goes last, at the first level.
function preorder(sections: { id: number; parent: number }[]): { id: number; parent: number }[] {
  const known = new Set(sections.map((section) => section.id));
  const out: { id: number; parent: number }[] = [];
  const placed = new Set<number>();
  const visit = (parent: number): void => {
    for (const section of sections) {
      if (section.parent === parent && !placed.has(section.id)) {
        placed.add(section.id);
        out.push(section);
        visit(section.id);
      }
    }
  };
  const root = (section: { id: number; parent: number }): void => {
    placed.add(section.id);
    out.push({ id: section.id, parent: 0 });
    visit(section.id);
  };

  for (const section of sections) {
    if ((section.parent === 0 || !known.has(section.parent)) && !placed.has(section.id)) {
      root(section);
    }
  }

  for (const section of sections) {
    if (!placed.has(section.id)) {
      root(section);
    }
  }

  return out;
}

/**
 * SectionTarget
 *
 * Usage:  where a folder is dropped: the folder it goes in (0, the first level) and its place
 * among that folder's folders counted without it (0, first).
 */
export interface SectionTarget {
  parent: number;
  index: number;
}

/**
 * moveSection
 *
 * Args:    notebook; id: the folder dragged; target: where it goes
 * Returns: the arrangement with the folder there, its folders and pages with it; undefined when
 *          nothing changes, or when it would go into itself or one of its own folders
 */
export function moveSection(
  notebook: Notebook,
  id: number,
  target: SectionTarget,
): NotebookOrder | undefined {
  const order = orderOf(notebook);
  const parent = target.parent;

  if (
    !order.sections.some((section) => section.id === id) ||
    sectionSubtree(notebook, id).includes(parent) ||
    (parent !== 0 && !order.sections.some((section) => section.id === parent))
  ) {
    return undefined;
  }

  const rest = order.sections.filter((section) => section.id !== id);
  const siblings = rest.filter((section) => section.parent === parent);
  const before = siblings[Math.max(0, Math.min(target.index, siblings.length))];
  const at = before ? rest.indexOf(before) : rest.length;
  const sections = preorder([...rest.slice(0, at), { id, parent }, ...rest.slice(at)]);
  const same = sections.every(
    (section, i) =>
      section.id === order.sections[i]?.id && section.parent === order.sections[i].parent,
  );

  // The pages follow their folders' new order
  return same
    ? undefined
    : { sections, pages: orderOf(arranged(notebook, { sections, pages: order.pages })).pages };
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
    sections: order.sections.flatMap(({ id, parent }, ord) => {
      const section = sections.get(id);
      return section ? [{ ...section, parent, ord }] : [];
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
    : placedSection(notebook, section);
  const given = new Set(pages.map((page) => page.id));

  return {
    sections,
    pages: sortPages(sections, [...notebook.pages.filter((page) => !given.has(page.id)), ...pages]),
  };
}

export function withoutSection(notebook: Notebook, section: DeletedSection): Notebook {
  const gone = new Set([section.id, ...sectionSubtree(notebook, section.id)]);

  return {
    sections: notebook.sections.filter((candidate) => !gone.has(candidate.id)),
    pages: notebook.pages.filter((page) => !gone.has(page.section)),
  };
}

// A new section put where the API puts it: after its parent's last folder (at the end for the
// first level), every section numbered again
function placedSection(notebook: Notebook, section: NotebookSection): NotebookSection[] {
  const parent = parentOf(section);
  const inside = new Set(parent === 0 ? [] : sectionSubtree(notebook, parent));
  let at = notebook.sections.length;

  if (inside.size > 0) {
    let last = -1;
    notebook.sections.forEach((candidate, index) => {
      if (inside.has(candidate.id)) {
        last = index;
      }
    });
    at = last + 1;
  }

  return [...notebook.sections.slice(0, at), section, ...notebook.sections.slice(at)].map(
    (candidate, ord) => ({ ...candidate, ord }),
  );
}

/**
 * deletedSectionOf
 *
 * Args:    notebook; id: a folder's; met: the folders already taken (a broken chain's loop)
 * Returns: the folder as its deletion takes it away: its pages, and the folders inside it, each
 *          the same way; undefined when it is unknown
 */
export function deletedSectionOf(
  notebook: Notebook,
  id: number,
  met = new Set<number>(),
): DeletedSection | undefined {
  const section = notebook.sections.find((candidate) => candidate.id === id);

  if (!section || met.has(id)) {
    return undefined;
  }

  met.add(id);
  const sections = sectionChildren(notebook, id).flatMap((child) => {
    const inner = deletedSectionOf(notebook, child.id, met);
    return inner ? [inner] : [];
  });

  return { ...section, pages: notebook.pages.filter((page) => page.section === id), sections };
}

// A deleted folder's folders and pages, flat: the folder first, then the folders inside it
function flattened(section: DeletedSection): {
  sections: NotebookSection[];
  pages: NotebookPage[];
} {
  const { pages, sections = [], ...row } = section;
  const inner = sections.map(flattened);

  return {
    sections: [row, ...inner.flatMap((each) => each.sections)],
    pages: [...pages, ...inner.flatMap((each) => each.pages)],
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
 * Args:    notebook; section: a section deleted, with its pages and its folders; place: where it
 *          was in the sections' one order
 * Returns: the notebook with it, its folders and their pages back there
 */
export function restoredSection(
  notebook: Notebook,
  section: DeletedSection,
  place: number,
): Notebook {
  const { sections: rows, pages } = flattened(section);
  const at = Math.max(0, Math.min(place, notebook.sections.length));
  const sections = [...notebook.sections.slice(0, at), ...rows, ...notebook.sections.slice(at)].map(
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

  const met = new Set([id]);

  // A page already met ends the walk: a broken notebook's loop
  while (parent !== 0 && !met.has(parent)) {
    const page = byId.get(parent);

    if (!page) {
      break;
    }

    met.add(parent);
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
