// The list "@" opens in a text (docs/specs/one-simple-app.md, item 24): the pages, the named objects and the values of
// the project, those the tree's search finds as one types, the pages alone before a letter. The keyboard stays in the
// text: the editor hands its keys over (`key`), and a press on a row does not take it. Plain elements, made when "@"
// is typed: nothing of it is there before.
import type { LinkedKind } from '../api/links.js';
import { type FoundInTree, searchTree } from '../api/project.js';
import { boardVariables } from './variables.js';
import './link-list.css';

/**
 * LinkPages
 *
 * Usage:  what the list and the links need of the board: the page shown, the pages of the project, and the
 *         object whose text is written, which is not offered to itself.
 */
export interface LinkPages {
  page: () => number;
  pages: () => readonly { id: number; title: string }[];
  written: () => number | undefined;
}

/**
 * LinkChoice
 *
 * Usage:  a row of the list: what it leads to, its name, and what is said beside it, its page or what it is worth.
 */
export interface LinkChoice {
  kind: LinkedKind;
  id: number;
  name: string;
  where: string;
}

// The rows at most, and how long after a key the search is asked, in milliseconds
const MOST = 8;
const WAIT_MS = 60;

const ICONS: Record<LinkedKind, string> = {
  page: 'M4 2.5h5.5l3 3v8H4zM9.5 2.5v3h3',
  object: 'M2.5 4h11v8h-11z',
  value: 'M3.5 6h9M3.5 10h9',
};

const firstLine = (text: string): string =>
  text
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line !== '') ?? '';

/**
 * choicesOf
 *
 * Args:    words: as typed after "@"; pages: the project's; found: the objects the search found, those of the page
 *          shown first; values: the project's, by name
 * Returns: the rows of the list, the pages, the values then the objects, those with a word that starts so first
 */
export function choicesOf(
  words: string,
  pages: readonly { id: number; title: string }[],
  found: readonly Pick<FoundInTree, 'kind' | 'id' | 'text' | 'page'>[],
  values: readonly { id: number; name: string; worth: string }[],
): LinkChoice[] {
  const wanted = words.trim().toLowerCase();
  const title = new Map(pages.map((page) => [page.id, page.title]));
  const holds = (name: string): boolean => name.toLowerCase().includes(wanted);
  const rows: LinkChoice[] = [
    ...pages
      .filter((page) => holds(page.title))
      .map(({ id, title: name }) => ({ kind: 'page' as const, id, name, where: 'Page' })),
    ...(wanted === ''
      ? []
      : values
          .filter(({ name }) => holds(name))
          .map(({ id, name, worth }) => ({ kind: 'value' as const, id, name, where: worth }))),
    ...found
      .filter(({ kind, text }) => kind === 'brick' && firstLine(text) !== '')
      .map(({ id, text, page }) => ({
        kind: 'object' as const,
        id,
        name: firstLine(text),
        where: title.get(page) ?? '',
      })),
  ];
  const starts = ({ name }: LinkChoice): number =>
    ` ${name.toLowerCase()}`.includes(` ${wanted}`) ? 0 : 1;

  return rows.sort((a, b) => starts(a) - starts(b)).slice(0, MOST);
}

// The values as the list shows them, by the name they are read by
const valuesNow = (): { id: number; name: string; worth: string }[] =>
  boardVariables.all().flatMap((variable) => {
    const name = variable.title ?? variable.line ?? variable.name;
    // One on no page leads nowhere
    return name === '' || variable.home === undefined
      ? []
      : [{ id: variable.id, name, worth: variable.result?.text ?? '' }];
  });

/**
 * LinkList
 *
 * Usage:  `new LinkList(host, pages, pick)`; ask(words, place) at each letter typed after "@"; key(event) for each key;
 *         close(). `empty` tells whether it has nothing to show for the words asked.
 */
export class LinkList {
  empty = false;
  private readonly list = document.createElement('ul');
  private rows: LinkChoice[] = [];
  private at = 0;
  private asked: AbortController | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private words: string | undefined;

  constructor(
    private readonly host: HTMLElement,
    private readonly pages: LinkPages,
    private readonly pick: (choice: LinkChoice) => void,
  ) {
    this.list.className = 'link-list';
    this.list.setAttribute('role', 'listbox');
    this.list.setAttribute('aria-label', 'Link to');
    this.list.hidden = true;

    // The text keeps the keyboard, and the board does not hear the press
    for (const type of ['pointerdown', 'mousedown'] as const) {
      this.list.addEventListener(type, (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
    }

    this.list.addEventListener('click', (event) => {
      const row = event.target instanceof Element ? event.target.closest('li') : null;
      const choice = row && this.rows[[...this.list.children].indexOf(row)];

      if (choice) {
        this.pick(choice);
      }
    });
    host.append(this.list);
  }

  /**
   * ask
   *
   * Args:    words: what is typed after "@"; place: where the "@" is on the window
   * Purpose: the rows for these words: the pages and the values at once, the objects once found
   */
  ask(words: string, place: DOMRect): void {
    const box = this.host.getBoundingClientRect();
    this.list.style.left = `${String(Math.max(Math.min(place.left - box.left, box.width - 288), 8))}px`;
    const below = place.bottom - box.top + 6;
    const over = below + 264 > box.height && place.top - box.top > 270;
    this.list.style.top = over ? 'auto' : `${String(below)}px`;
    this.list.style.bottom = over ? `${String(box.bottom - place.top + 6)}px` : 'auto';

    if (words === this.words) {
      return;
    }

    this.words = words;
    this.asked?.abort();
    clearTimeout(this.timer);
    this.show(choicesOf(words, this.pages.pages(), [], valuesNow()));

    if (words.trim() === '') {
      this.empty = this.rows.length === 0;
      return;
    }

    const asked = new AbortController();
    this.asked = asked;
    this.empty = false;
    this.timer = setTimeout(() => {
      void searchTree(words.trim(), this.pages.page(), asked.signal).then(
        ({ here, elsewhere }) => {
          if (!asked.signal.aborted) {
            const written = this.pages.written();
            const found = [...here.found, ...elsewhere.found].filter(({ id }) => id !== written);
            this.show(choicesOf(words, this.pages.pages(), found, valuesNow()));
            this.empty = this.rows.length === 0;
          }
        },
        // Overtaken by the next letter, or the server gone: what is known stays
        () => undefined,
      );
    }, WAIT_MS);
  }

  /**
   * key
   *
   * Args:    event: a key pressed in the text
   * Returns: whether it was the list's: the arrows, Enter or Tab on a row
   */
  key(event: Pick<KeyboardEvent, 'key'>): boolean {
    const row = this.rows[this.at];

    if (!row) {
      return false;
    }

    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        this.at =
          (this.at + (event.key === 'ArrowDown' ? 1 : -1) + this.rows.length) % this.rows.length;
        this.mark();
        return true;
      case 'Enter':
      case 'Tab':
        this.pick(row);
        return true;
      default:
        return false;
    }
  }

  /** The list gone. */
  close(): void {
    this.asked?.abort();
    clearTimeout(this.timer);
    this.list.remove();
  }

  private show(rows: LinkChoice[]): void {
    this.rows = rows;
    this.at = 0;
    this.list.hidden = rows.length === 0;
    this.list.replaceChildren(
      ...rows.map(({ kind, name, where }) => {
        const row = document.createElement('li');
        row.className = 'link-list-row';
        row.setAttribute('role', 'option');
        const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        icon.setAttribute('viewBox', '0 0 16 16');
        icon.setAttribute('aria-hidden', 'true');
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', ICONS[kind]);
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', 'currentColor');
        path.setAttribute('stroke-width', '1.3');
        path.setAttribute('stroke-linejoin', 'round');
        icon.append(path);
        const said = document.createElement('span');
        said.className = 'link-list-name';
        said.textContent = name;
        const beside = document.createElement('span');
        beside.className = 'link-list-where';
        beside.textContent = where;
        row.append(icon, said, beside);
        return row;
      }),
    );
    this.mark();
  }

  private mark(): void {
    for (const [i, row] of [...this.list.children].entries()) {
      row.setAttribute('aria-selected', String(i === this.at));

      if (i === this.at) {
        row.scrollIntoView({ block: 'nearest' });
      }
    }
  }
}
