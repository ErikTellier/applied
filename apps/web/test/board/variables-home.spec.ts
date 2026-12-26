// @vitest-environment jsdom
// The variables page a project uses (src/board/variables-home.ts): the last used while it is one,
// else the tree's first, none for a project without any; and what the question before deleting a
// page in use says.
import { afterEach, describe, expect, it } from 'vitest';

import type { Notebook, NotebookPage } from '../../src/api/notebook.js';
import {
  askedLine,
  askLine,
  keepVariablesPage,
  keptVariablesPage,
  lastVariablesPage,
  onLineAsked,
  usesWords,
  variablesPages,
} from '../../src/board/variables-home.js';

// A page of a folder, a whiteboard unless told
function page(id: number, section: number, kind?: NotebookPage['kind']): NotebookPage {
  return {
    id,
    section,
    parent: 0,
    ord: id,
    title: `Page ${String(id)}`,
    created: '',
    region: id,
    view: null,
    ...(kind ? { kind } : {}),
  };
}

// Two folders, the second listed first in the tree
const notebook: Notebook = {
  sections: [
    { id: 2, name: 'Design', colour: 1, ord: 0, parent: 0 },
    { id: 1, name: 'Notes', colour: 2, ord: 1, parent: 0 },
  ] as Notebook['sections'],
  pages: [page(1, 1), page(4, 1, 'variables'), page(5, 2), page(6, 2, 'variables')],
};

afterEach(() => {
  window.localStorage.clear();
});

describe('the variables page used', () => {
  it('lists the variables pages in the order of the tree', () => {
    expect(variablesPages(notebook).map((one) => one.id)).toEqual([6, 4]);
  });

  it('opens the last used while it is a variables page, else the first of the tree', () => {
    expect(lastVariablesPage(notebook, 4)?.id).toBe(4);
    expect(lastVariablesPage(notebook, 5)?.id).toBe(6);
    expect(lastVariablesPage(notebook, 99)?.id).toBe(6);
    expect(lastVariablesPage(notebook, undefined)?.id).toBe(6);
    expect(lastVariablesPage({ ...notebook, pages: [page(1, 1)] }, 1)).toBeUndefined();
  });

  it('keeps the last used by project', () => {
    expect(keptVariablesPage('Drone')).toBeUndefined();
    keepVariablesPage('Drone', 4);
    keepVariablesPage('Shop', 6);
    expect(keptVariablesPage('Drone')).toBe(4);
    expect(keptVariablesPage('Shop')).toBe(6);
  });

  it('says what uses a page, nothing when nothing does', () => {
    expect(usesWords({ objects: 0, formulas: 0 })).toBeUndefined();
    expect(usesWords({ objects: 1, formulas: 0 })).toBe('1 object uses its lines.');
    expect(usesWords({ objects: 3, formulas: 2 })).toBe(
      '3 objects and 2 formulas of other pages use its lines.',
    );
  });

  it('tells the page shown of a line asked for, which leaves one that is not its own', () => {
    const taken: (number | undefined)[] = [];
    const stop = onLineAsked(() => {
      taken.push(askedLine((id) => id === 7));
    });
    askLine(7);
    askLine(8);
    stop();
    expect(taken).toEqual([7, undefined]);
    // The next page opened takes it, once
    expect([askedLine(), askedLine()]).toEqual([8, undefined]);
  });
});
