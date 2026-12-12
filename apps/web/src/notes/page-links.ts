// Links from a note to the other pages of its project (docs/specs/notes.md, functionality 4): a
// link is written [title](page:<id>) and shown with the page's current title, so that renaming a
// page never leaves a stale name in the notes that link to it; ![title](page:<id>) on a line of
// its own is the page's card. "[[" lists the pages to link to, "![[" the whiteboards to show.
import { StateEffect, StateField, type EditorState } from '@codemirror/state';
import { inCode, type SlashQuery } from './slash.js';

/** A page's kind, as the notebook knows it. */
export type PageKind = 'whiteboard' | 'note';

/** A page a note links to: its id, its title and its kind. */
export interface LinkTarget {
  id: number;
  title: string;
  kind: PageKind;
}

const LINK_URL = /^page:(\d{1,15})$/i;

/**
 * linkOf
 *
 * Args:    url: a link's URL, as written between its parentheses
 * Returns: the id of the page it points to; null when it is not a page link
 * Purpose: page links are drawn with their page's title and open it
 */
export function linkOf(url: string): number | null {
  const found = LINK_URL.exec(url);
  return found?.[1] === undefined ? null : Number(found[1]);
}

/**
 * linkMarkdown
 *
 * Args:    id: the page's id; title: its title; embed: its card rather than a link
 * Returns: the Markdown of the link ("[title](page:7)") or of the card ("![title](page:7)"), the
 *          title's brackets escaped and "Untitled" for an empty one
 * Purpose: what "[[", "![[" and the "/" menu write
 */
export function linkMarkdown(id: number, title: string, embed = false): string {
  const text = (title.trim() === '' ? 'Untitled' : title.trim()).replace(/[[\]\\]/g, '\\$&');
  return `${embed ? '!' : ''}[${text}](page:${String(id)})`;
}

/** "[[query" (or "![[query", to show a page's card) the cursor is at the end of. */
export interface LinkQuery extends SlashQuery {
  embed: boolean;
}

/**
 * linkQueryAt
 *
 * Args:    state: the editor's state
 * Returns: the "[[query" or "![[query" the cursor is at the end of, out of code; its from is where
 *          it starts; null when there is none
 * Purpose: the menu of the pages opens and narrows as the user types
 */
export function linkQueryAt(state: EditorState): LinkQuery | null {
  const { main } = state.selection;
  if (!main.empty) {
    return null;
  }
  const line = state.doc.lineAt(main.head);
  const before = state.sliceDoc(line.from, main.head);
  const found = /(!?)\[\[([^[\]]{0,60})$/.exec(before);
  if (found === null) {
    return null;
  }
  const embed = found[1] === '!';
  const query = found[2] ?? '';
  const from = main.head - query.length - (embed ? 3 : 2);
  return inCode(state, from) ? null : { from, query, embed };
}

/**
 * matchPages
 *
 * Args:    pages: the project's pages; query: what was typed after "[["; limit: the most kept
 * Returns: the pages whose title holds the query, those whose title starts with it first, then
 *          by title
 * Purpose: the menu of the pages to link to
 */
export function matchPages<T extends LinkTarget>(
  pages: readonly T[],
  query: string,
  limit = 8,
): T[] {
  const wanted = query.trim().toLowerCase();
  const title = (page: T): string => (page.title === '' ? 'untitled' : page.title.toLowerCase());
  return pages
    .filter((page) => title(page).includes(wanted))
    .sort(
      (a, b) =>
        Number(title(b).startsWith(wanted)) - Number(title(a).startsWith(wanted)) ||
        title(a).localeCompare(title(b)),
    )
    .slice(0, limit);
}

/** The project's pages as the editor knows them, by id, for the titles of the links. */
export type KnownPages = ReadonlyMap<number, LinkTarget>;

/** Gives the editor the project's pages as they are now. */
export const setKnownPages = StateEffect.define<KnownPages>();

/** The project's pages as the editor last heard of them. */
export const knownPages = StateField.define<KnownPages>({
  create: () => new Map(),
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setKnownPages)) {
        return effect.value;
      }
    }
    return value;
  },
});

/**
 * plainLine
 *
 * Args:    line: a line of Markdown; pages: the pages known, for the titles of page links
 * Returns: the line as read: links as their text (a page link as the page's title), list, heading
 *          and quote marks and emphasis dropped
 * Purpose: a note's line shown as plain text (a card's excerpt, a search's result)
 */
export function plainLine(line: string, pages: KnownPages): string {
  return line
    .replace(/\[((?:\\.|[^\]\\])*)\]\(([^)\s]*)\)/g, (_, text: string, url: string) => {
      const id = linkOf(url);
      const page = id === null ? undefined : pages.get(id);
      return page === undefined
        ? text.replace(/\\(.)/g, '$1')
        : page.title === ''
          ? 'Untitled'
          : page.title;
    })
    .replace(/^\s*(?:(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?|#{1,6}\s+|>\s*)/, '')
    .replace(/(\*\*|__|~~|==|`)/g, '')
    .trim();
}
