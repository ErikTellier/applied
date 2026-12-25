// The links typed or pasted in a text being written (docs/specs/one-simple-app.md, items 24 to 26), apart from its field
// (text-editor.ts): where an "@" asks for the list and what for, where a web address was just typed, what an address
// pasted becomes, and the list itself, whose code is fetched with the first "@".
import { splitRuns, webAddress, writeLink } from '@applied/contracts/rich-text';
import { linkedBy, readTarget } from '../api/links.js';
import type { LinkChoice, LinkList, LinkPages } from './link-list.js';

/** What a text is on the clipboard for this app, its formulas and its links with it. */
export const TEXT_TYPE = 'application/x-applied-text';

// The most letters after "@" that still ask for something
const MOST_ASKED = 40;

/**
 * askedAt
 *
 * Args:    text: a text being written; caret: where its caret is
 * Returns: where the "@" is that the words before the caret follow, when it starts a word and they are on its line;
 *          undefined for none
 */
export function askedAt(text: string, caret: number): number | undefined {
  const match = /(?:^|[\s(])@([^\n@\u{E000}-\u{F8FF}]*)$/u.exec(text.slice(0, caret));
  const words = match?.[1];

  return words === undefined || words.length > MOST_ASKED || words.startsWith(' ')
    ? undefined
    : caret - words.length - 1;
}

/**
 * addressAt
 *
 * Args:    text: a text being written; end: where a word of it ends
 * Returns: the web address the word is, without what ends its sentence: where it is, and the link it makes; undefined
 *          when it is none
 */
export function addressAt(
  text: string,
  end: number,
): { start: number; end: number; link: string } | undefined {
  const word = /[^\s\u{E000}-\u{F8FF}(]*$/u.exec(text.slice(0, end))?.[0] ?? '';
  const url = webAddress(word.replace(/[.,;:!?)'"*_]+$/u, ''));
  const start = end - word.length;

  return url === undefined
    ? undefined
    : { start, end: start + url.length, link: writeLink({ kind: 'web', url }, 0, url) };
}

/**
 * pastedLink
 *
 * Args:    data: the clipboard's; chosen: the words it is pasted over
 * Returns: the link it makes when it is one web address: to a page or an object of this project by its id, once the
 *          server has said its name, else to the address, showing the words chosen; undefined for any other paste
 */
export function pastedLink(
  data: DataTransfer | null,
  chosen: string,
): string | Promise<string> | undefined {
  const url = webAddress((data?.getData('text/plain') ?? '').trim());

  if (url === undefined || (data?.getData(TEXT_TYPE) ?? '') !== '') {
    return undefined;
  }

  const words = chosen.trim();
  const plain = words !== '' && !words.includes('\n') && splitRuns(words).length === 1;
  const web = writeLink({ kind: 'web', url }, 0, plain ? words : url);
  const own = linkedBy(url);

  return own
    ? readTarget(own.kind, own.id).then(
        (target) => (target ? writeLink({ kind: own.kind }, own.id, target.text) : web),
        () => web,
      )
    : web;
}

/**
 * TypedLinks
 *
 * Usage:  the list of a text being written: `pages` is given by the board; `at` is where its "@" is; show(), key() and
 *         close().
 */
export class TypedLinks {
  /** What the list needs of the board; no list without it. */
  pages: LinkPages | undefined;
  /** Where the "@" that opened it is in the text, while it is open. */
  at: number | undefined;
  private list: LinkList | undefined;
  // What was last asked, while the list's code is on its way
  private asked: [words: string, place: DOMRect] = ['', new DOMRect()];

  /**
   * show
   *
   * Args:    host: the element the field is in; words: what follows the "@"; place: where the "@" is on the window;
   *          put: called with the link picked, as a text holds it
   */
  show(host: HTMLElement, words: string, place: DOMRect, put: (link: string) => void): void {
    const { at, pages } = this;

    if (!pages) {
      return;
    }

    if (this.list) {
      // Several words that name nothing are only words
      if (this.list.empty && words.includes(' ')) {
        this.close();
      } else {
        this.list.ask(words, place);
      }

      return;
    }

    this.asked = [words, place];
    void import('./link-list.js').then(({ LinkList: List }) => {
      if (this.at === at && at !== undefined && !this.list) {
        this.list = new List(host, pages, (choice) => {
          this.close();
          put(linkTo(choice));
        });
        this.list.ask(...this.asked);
      }
    });
  }

  /**
   * key
   *
   * Args:    event: a key pressed in the text
   * Returns: whether the list took it: its arrows, Enter and Tab on a row, Escape
   */
  key(event: Pick<KeyboardEvent, 'key'>): boolean {
    if (!this.list) {
      return false;
    }

    if (event.key === 'Escape') {
      this.close();
      return true;
    }

    return this.list.key(event);
  }

  /** The list gone, until another "@". */
  close(): void {
    this.at = undefined;
    this.list?.close();
    this.list = undefined;
  }
}

// The link to what was picked, put at once: what is typed next must not wait for the server, which writes its words
// again when they are others by then
function linkTo({ kind, id, name, where }: LinkChoice): string {
  return writeLink({ kind }, id, kind === 'value' && where !== '' ? `${name} = ${where}` : name);
}
