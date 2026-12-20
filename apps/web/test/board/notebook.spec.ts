// The notebook's arrangement (docs/specs/notebook.md, Key functionality 2 and 3): the pages of a
// section with their depths, a page moved with its subpages (into another section, under another
// page, at any depth), a section moved (into another, never into itself), the notebook arranged as
// the API writes it, a page or a section deleted and given back where it was (a folder with its
// folders: docs/specs/page-tree-nesting.md), and the page shown instead of one gone.
// The page tree (docs/specs/page-tree.md): folds, a page's parents, Indent, Outdent and Move to
// section.
import type { Notebook, NotebookPage } from '../../src/api/notebook.js';
import {
  ancestorsOf,
  arranged,
  hasSubpages,
  indentPage,
  moveToSection,
  outdentPage,
  visiblePages,
  boardNotebook,
  deletedSectionOf,
  movePage,
  moveSection,
  orderOf,
  pageNear,
  placeOf,
  restoredPage,
  restoredSection,
  sectionPages,
  subtreeOf,
  withoutPage,
  withoutSection,
} from '../../src/board/notebook.js';

function page(id: number, section: number, parent: number, ord: number): NotebookPage {
  return {
    id,
    section,
    parent,
    ord,
    title: `P${String(id)}`,
    created: '',
    region: id,
    view: null,
  };
}

// Section 1: 1, 2 (under 1), 3 (under 2), 4; section 2: 5
const NOTEBOOK: Notebook = {
  sections: [
    { id: 1, name: 'A', colour: 2, ord: 0 },
    { id: 2, name: 'B', colour: 3, ord: 1 },
  ],
  pages: [page(1, 1, 0, 0), page(2, 1, 1, 1), page(3, 1, 2, 2), page(4, 1, 0, 3), page(5, 2, 0, 0)],
};

const listing = (notebook: Notebook, section: number): string[] =>
  sectionPages(notebook, section).map(
    (entry) => `${'-'.repeat(entry.depth)}${String(entry.page.id)}`,
  );

describe('the notebook', () => {
  it('lists a section’s pages with their depths, and a page’s subtree', () => {
    expect(listing(NOTEBOOK, 1)).toEqual(['1', '-2', '--3', '4']);
    expect(subtreeOf(NOTEBOOK, 2)).toEqual([2, 3]);
    expect(subtreeOf(NOTEBOOK, 1)).toEqual([1, 2, 3]);
    expect(orderOf(NOTEBOOK)).toEqual({
      sections: [
        { id: 1, parent: 0 },
        { id: 2, parent: 0 },
      ],
      pages: [
        { id: 1, section: 1, parent: 0 },
        { id: 2, section: 1, parent: 1 },
        { id: 3, section: 1, parent: 2 },
        { id: 4, section: 1, parent: 0 },
        { id: 5, section: 2, parent: 0 },
      ],
    });
  });

  it('moves a page with its subpages, its depth bounded by the page before it', () => {
    // 2 and 3 after 4, at the top level
    const after = movePage(NOTEBOOK, 2, { section: 1, index: 2, depth: 0 });
    expect(after && listing(arranged(NOTEBOOK, after), 1)).toEqual(['1', '4', '2', '-3']);

    // Asked deeper than the page before allows: one under it
    const under = movePage(NOTEBOOK, 4, { section: 1, index: 0, depth: 2 });
    expect(under && listing(arranged(NOTEBOOK, under), 1)).toEqual(['4', '1', '-2', '--3']);

    // Into another section: its subpages follow, one under the page before
    const moved = movePage(NOTEBOOK, 2, { section: 2, index: 1, depth: 2 });
    expect(moved && listing(arranged(NOTEBOOK, moved), 2)).toEqual(['5', '-2', '--3']);
    expect(moved && listing(arranged(NOTEBOOK, moved), 1)).toEqual(['1', '4']);

    // As deep as wanted: four levels, under the page before
    const deep = movePage(NOTEBOOK, 4, { section: 1, index: 3, depth: 3 });
    expect(deep && listing(arranged(NOTEBOOK, deep), 1)).toEqual(['1', '-2', '--3', '---4']);

    // Where it is already: nothing
    expect(movePage(NOTEBOOK, 2, { section: 1, index: 1, depth: 1 })).toBeUndefined();
    expect(movePage(NOTEBOOK, 9, { section: 1, index: 0, depth: 0 })).toBeUndefined();
  });

  it('moves a section, into another too, never into itself; nothing when it stays', () => {
    const top = { parent: 0, index: 0 };
    expect(moveSection(NOTEBOOK, 2, top)?.sections).toEqual([
      { id: 2, parent: 0 },
      { id: 1, parent: 0 },
    ]);
    expect(moveSection(NOTEBOOK, 1, top)).toBeUndefined();
    expect(moveSection(NOTEBOOK, 9, top)).toBeUndefined();

    // B into A: listed right after it, its page after A's
    const into = moveSection(NOTEBOOK, 2, { parent: 1, index: 0 });
    expect(into?.sections).toEqual([
      { id: 1, parent: 0 },
      { id: 2, parent: 1 },
    ]);

    // A into B, once B lies in A: refused
    const nested = arranged(NOTEBOOK, into ?? orderOf(NOTEBOOK));
    expect(moveSection(nested, 1, { parent: 2, index: 0 })).toBeUndefined();
    expect(moveSection(nested, 1, { parent: 1, index: 0 })).toBeUndefined();
  });

  it('deletes a page, its subpages moving up, and gives it back where it was', () => {
    const place = placeOf(NOTEBOOK, 2);
    const gone = { ...page(2, 1, 1, 1), children: [3] };
    const without = withoutPage(NOTEBOOK, gone);
    expect(listing(without, 1)).toEqual(['1', '-3', '4']);

    const back = restoredPage(without, gone, place);
    expect(listing(back, 1)).toEqual(['1', '-2', '--3', '4']);
  });

  it('deletes a section with its pages and gives them back in its place', () => {
    const gone = { id: 1, name: 'A', colour: 2, ord: 0, pages: NOTEBOOK.pages.slice(0, 4) };
    const without = withoutSection(NOTEBOOK, gone);
    expect(without.sections.map((section) => section.id)).toEqual([2]);
    expect(without.pages.map((entry) => entry.id)).toEqual([5]);

    const back = restoredSection(without, gone, 0);
    expect(back.sections.map((section) => section.id)).toEqual([1, 2]);
    expect(listing(back, 1)).toEqual(['1', '-2', '--3', '4']);
  });

  it('deletes a folder with the folders inside it and gives everything back', () => {
    // C (3) inside A (1), with page 6
    const nested: Notebook = {
      sections: [
        { id: 1, name: 'A', colour: 2, ord: 0, parent: 0 },
        { id: 3, name: 'C', colour: 2, ord: 1, parent: 1 },
        { id: 2, name: 'B', colour: 3, ord: 2, parent: 0 },
      ],
      pages: [...NOTEBOOK.pages, page(6, 3, 0, 0)],
    };
    const gone = deletedSectionOf(nested, 1);
    expect(gone?.sections?.map((section) => section.id)).toEqual([3]);
    expect(gone?.sections?.[0]?.pages.map((entry) => entry.id)).toEqual([6]);

    const without = gone ? withoutSection(nested, gone) : nested;
    expect(without.sections.map((section) => section.id)).toEqual([2]);
    expect(without.pages.map((entry) => entry.id)).toEqual([5]);

    const back = gone ? restoredSection(without, gone, 0) : without;
    expect(back.sections.map((section) => [section.id, section.parent])).toEqual([
      [1, 0],
      [3, 1],
      [2, 0],
    ]);
    expect(listing(back, 3)).toEqual(['6']);
  });

  it('shows the page before one gone, else the one after, else another section’s', () => {
    expect(pageNear(NOTEBOOK, 4)?.id).toBe(3);
    expect(pageNear(NOTEBOOK, 1)?.id).toBe(2);
    expect(pageNear(NOTEBOOK, 5)?.id).toBe(1);
  });

  it('gives an older API’s board one section and one page', () => {
    const notebook = boardNotebook('Plan');
    expect(notebook.sections).toHaveLength(1);
    expect(notebook.pages[0]).toMatchObject({ title: 'Plan', region: 0, section: 1 });
  });

  it('hides the subpages of a folded page, however deep', () => {
    const folded = (ids: number[]): Notebook => ({
      ...NOTEBOOK,
      pages: NOTEBOOK.pages.map((entry) => ({ ...entry, folded: ids.includes(entry.id) })),
    });
    const shown = (notebook: Notebook): string[] =>
      visiblePages(sectionPages(notebook, 1)).map(
        (entry) => `${'-'.repeat(entry.depth)}${String(entry.page.id)}`,
      );

    expect(shown(NOTEBOOK)).toEqual(['1', '-2', '--3', '4']);
    expect(shown(folded([1]))).toEqual(['1', '4']);
    expect(shown(folded([2]))).toEqual(['1', '-2', '4']);
    expect(shown(folded([3]))).toEqual(['1', '-2', '--3', '4']);
    expect(hasSubpages(sectionPages(NOTEBOOK, 1), 0)).toBe(true);
    expect(hasSubpages(sectionPages(NOTEBOOK, 1), 2)).toBe(false);
    expect(hasSubpages(sectionPages(NOTEBOOK, 1), 3)).toBe(false);
  });

  it('finds the pages a page is under, its parent first', () => {
    expect(ancestorsOf(NOTEBOOK, 3).map((entry) => entry.id)).toEqual([2, 1]);
    expect(ancestorsOf(NOTEBOOK, 4)).toEqual([]);
  });

  it('indents and outdents a page with its subpages, the pages after it keeping their parent', () => {
    const after = (order: ReturnType<typeof indentPage>, section = 1): string[] =>
      listing(arranged(NOTEBOOK, order ?? orderOf(NOTEBOOK)), section);

    expect(after(indentPage(NOTEBOOK, 4))).toEqual(['1', '-2', '--3', '-4']);
    expect(indentPage(NOTEBOOK, 1)).toBeUndefined();
    expect(after(outdentPage(NOTEBOOK, 3))).toEqual(['1', '-2', '-3', '4']);
    expect(after(outdentPage(NOTEBOOK, 2))).toEqual(['1', '2', '-3', '4']);
    expect(outdentPage(NOTEBOOK, 1)).toBeUndefined();
    expect(after(moveToSection(NOTEBOOK, 2, 2))).toEqual(['1', '4']);
    expect(after(moveToSection(NOTEBOOK, 2, 2), 2)).toEqual(['5', '2', '-3']);
  });
});
