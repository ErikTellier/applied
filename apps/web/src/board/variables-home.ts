// The variables page a project uses (docs/specs/variables-pages.md, items 15 and 16): the Variables
// entries open the one last used, and "Make it a variable" puts a colour there unless another is
// chosen. The last used is kept in the browser, by project, as a comfort: when that page is gone, the
// first variables page of the tree takes its place, and a project with none has none.
import type { Notebook, NotebookPage } from '../api/notebook.js';

// The key of the last variables page used, by project
const LAST_KEY = 'applied:variables-page:';

/**
 * isVariablesPage
 *
 * Args:    page: a page of the notebook
 * Returns: whether it is a page of variables
 */
export function isVariablesPage(page: Pick<NotebookPage, 'kind'> | undefined): boolean {
  return page?.kind === 'variables';
}

/**
 * variablesPages
 *
 * Args:    notebook: the project's sections and pages
 * Returns: its variables pages, in the order of the tree (folder by folder, then their order)
 */
export function variablesPages(notebook: Notebook): NotebookPage[] {
  const folderAt = new Map(notebook.sections.map((section, at) => [section.id, at]));

  return notebook.pages
    .filter(isVariablesPage)
    .map((page, at) => ({ page, at }))
    .sort(
      (one, other) =>
        (folderAt.get(one.page.section) ?? 0) - (folderAt.get(other.page.section) ?? 0) ||
        one.at - other.at,
    )
    .map(({ page }) => page);
}

/**
 * lastVariablesPage
 *
 * Args:    notebook: the project's; kept: the id last kept, if any
 * Returns: the variables page last used when it is still one, else the tree's first; undefined
 *          for a project without any
 */
export function lastVariablesPage(
  notebook: Notebook,
  kept: number | undefined,
): NotebookPage | undefined {
  const pages = variablesPages(notebook);
  return pages.find((page) => page.id === kept) ?? pages[0];
}

/**
 * keptVariablesPage, keepVariablesPage
 *
 * Args:    project: the project's name, which keys what is kept; id: a variables page opened
 * Returns: the id kept for the project, undefined for none; nothing, the page kept
 * Purpose: storage that fails (private browsing, a full quota) only forgets the comfort
 */
export function keptVariablesPage(project: string): number | undefined {
  try {
    const kept = Number(window.localStorage.getItem(LAST_KEY + project));
    return Number.isInteger(kept) && kept > 0 ? kept : undefined;
  } catch {
    return undefined;
  }
}

export function keepVariablesPage(project: string, id: number): void {
  try {
    window.localStorage.setItem(LAST_KEY + project, String(id));
  } catch {
    // Not kept: the first variables page is offered instead
  }
}

/**
 * usesWords
 *
 * Args:    uses: how many objects follow a page's lines and how many formulas read them
 * Returns: what the question before its deletion says; undefined when nothing uses them
 */
export function usesWords(uses: { objects: number; formulas: number }): string | undefined {
  const parts = [
    uses.objects > 0 ? `${String(uses.objects)} ${uses.objects === 1 ? 'object' : 'objects'}` : '',
    uses.formulas > 0
      ? `${String(uses.formulas)} ${uses.formulas === 1 ? 'formula' : 'formulas'} of other pages`
      : '',
  ].filter((part) => part !== '');

  if (parts.length === 0) {
    return undefined;
  }

  return `${parts.join(' and ')} ${uses.objects + uses.formulas === 1 ? 'uses' : 'use'} its lines.`;
}

// A line asked for: on another page, selected once that page is shown; on the one shown, at once
const pending: { line?: number | undefined } = {};
const askers = new Set<() => void>();

/**
 * askLine
 *
 * Args:    id: a line of a variables page about to be opened
 * Purpose: that page opens with it selected (askedLine), or is told when it is shown already (onLineAsked)
 */
export function askLine(id: number): void {
  pending.line = id;

  for (const told of askers) {
    told();
  }
}

/** The page shown told of a line asked for; it takes it when the line is its own. */
export function onLineAsked(told: () => void): () => void {
  askers.add(told);
  return () => {
    askers.delete(told);
  };
}

/** The line asked for, taken once: whichever it is, or only one that is `mine`. */
export function askedLine(mine: (id: number) => boolean = () => true): number | undefined {
  const { line } = pending;

  if (line === undefined || !mine(line)) {
    return undefined;
  }

  pending.line = undefined;
  return line;
}
