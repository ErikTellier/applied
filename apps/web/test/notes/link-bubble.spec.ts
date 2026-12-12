// The link bubble of a note (docs/specs/notes.md, functionality 3): the web link at the cursor
// found, page links left to their page, and a link written back.
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { linkAt, webLinkMarkdown } from '../../src/notes/link-bubble.js';
import { parsedState } from '../../src/notes/parsed-state.js';

function state(doc: string): EditorState {
  const created = EditorState.create({ doc, extensions: markdown({ base: markdownLanguage }) });
  return parsedState(created);
}

describe('linkAt', () => {
  const doc =
    'See [the **docs**](https://e.dev/a) and [a page](page:12)' + ' or [!TIP] or [empty]()';

  it('finds the web link the cursor is in, its text as written and as read', () => {
    const at = doc.indexOf('docs');
    expect(linkAt(state(doc), at)).toEqual({
      from: 4,
      to: 35,
      rawText: 'the **docs**',
      text: 'the **docs**',
      url: 'https://e.dev/a',
    });
    expect(linkAt(state(String.raw`[a \[b\]](x)`), 2)?.text).toBe('a [b]');
  });

  it('leaves page links, bracketed text, and the edges of a link', () => {
    const at = (text: string): number => doc.indexOf(text);
    expect(linkAt(state(doc), at('a page'))).toBeNull();
    expect(linkAt(state(doc), at('!TIP'))).toBeNull();
    expect(linkAt(state(doc), 4)).toBeNull();
    expect(linkAt(state(doc), 35)).toBeNull();
    expect(linkAt(state(doc), at('empty'))).toMatchObject({ text: 'empty', url: '' });
  });
});

describe('webLinkMarkdown', () => {
  it('escapes brackets in the text and keeps the URL one link', () => {
    expect(webLinkMarkdown('a [b]', ' https://e.dev/a b(c) ')).toBe(
      String.raw`[a \[b\]](https://e.dev/a%20b%28c%29)`,
    );
  });
});
