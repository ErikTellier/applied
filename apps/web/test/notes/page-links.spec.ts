// The links between pages in a note (docs/specs/notes.md, functionality 4): page: URLs read and
// written, the "[[" query, the pages matched and a line read as plain text.
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import {
  linkMarkdown,
  linkOf,
  linkQueryAt,
  matchPages,
  plainLine,
  type LinkTarget,
} from '../../src/notes/page-links.js';
import { parsedState } from '../../src/notes/parsed-state.js';

const ID = 42;

// The cursor where "|" is written
function stateOf(text: string): EditorState {
  const at = text.indexOf('|');
  const doc = text.replace('|', '');
  const state = EditorState.create({
    doc,
    selection: { anchor: at },
    extensions: markdown({ base: markdownLanguage }),
  });
  return parsedState(state);
}

function target(id: number, title: string): LinkTarget {
  return { id, title, kind: 'note' };
}

describe('page links', () => {
  it('reads the page of a page link, and nothing else', () => {
    expect(linkOf(`page:${String(ID)}`)).toBe(ID);
    expect(linkOf('https://example.com')).toBeNull();
    expect(linkOf('card:12')).toBeNull();
    expect(linkOf('page:abc')).toBeNull();
  });

  it('writes a link with the title as its text, or a card', () => {
    expect(linkMarkdown(ID, 'Setup')).toBe('[Setup](page:42)');
    expect(linkMarkdown(ID, '  ')).toBe('[Untitled](page:42)');
    expect(linkMarkdown(ID, 'Array [x]')).toBe('[Array \\[x\\]](page:42)');
    expect(linkMarkdown(ID, 'Plan', true)).toBe('![Plan](page:42)');
  });
});

describe('linkQueryAt', () => {
  it('finds "[[" and what follows it up to the cursor', () => {
    expect(linkQueryAt(stateOf('[[|'))).toEqual({ from: 0, query: '', embed: false });
    expect(linkQueryAt(stateOf('See [[set up|'))).toEqual({
      from: 4,
      query: 'set up',
      embed: false,
    });
    // "![[" shows a page's card
    expect(linkQueryAt(stateOf('![[sch|'))).toEqual({ from: 0, query: 'sch', embed: true });
  });

  it('leaves single brackets, closed links and code alone', () => {
    expect(linkQueryAt(stateOf('[x|'))).toBeNull();
    expect(linkQueryAt(stateOf('[[a]]|'))).toBeNull();
    expect(linkQueryAt(stateOf('`[[|`'))).toBeNull();
    expect(linkQueryAt(stateOf('```\n[[|\n```'))).toBeNull();
  });
});

describe('matchPages', () => {
  const pages = [
    target(1, 'Deploy'),
    target(2, 'Setup'),
    target(4, 'Database setup'),
    target(5, ''),
  ];
  const titles = (query: string, limit?: number): string[] =>
    matchPages(pages, query, limit).map((page) => page.title);

  it('keeps the pages whose title holds the query, those starting with it first', () => {
    expect(titles('set')).toEqual(['Setup', 'Database setup']);
    expect(titles('')).toEqual(['Database setup', 'Deploy', 'Setup', '']);
    expect(titles('untit')).toEqual(['']);
  });

  it('keeps a few at most', () => {
    expect(titles('', 2)).toEqual(['Database setup', 'Deploy']);
  });
});

describe('plainLine', () => {
  const known = new Map([[ID, target(ID, 'Setup guide')]]);

  it('reads links as their text, a page link as the page title', () => {
    expect(plainLine('- [ ] Follow [the setup](page:42) **first**', known)).toBe(
      'Follow Setup guide first',
    );
    expect(plainLine('## See [docs](https://example.com)', known)).toBe('See docs');
    expect(plainLine('> [Gone](page:43)', known)).toBe('Gone');
  });
});
