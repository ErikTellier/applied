// The pictures of a note (docs/specs/notes.md, functionality 3): their name, width, caption and
// URL read from and written to their Markdown.
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorSelection, EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { imageAt, imageMarkdown, selectedImage, splitAlt } from '../../src/notes/images.js';
import { parsedState } from '../../src/notes/parsed-state.js';

function state(doc: string, selection = EditorSelection.single(0)): EditorState {
  const created = EditorState.create({
    doc,
    selection,
    extensions: markdown({ base: markdownLanguage }),
  });
  return parsedState(created);
}

describe('images', () => {
  it('reads the width after the name, as Obsidian writes it', () => {
    expect(splitAlt('shot.png|300')).toEqual({ name: 'shot.png', width: 300 });
    expect(splitAlt('a|b')).toEqual({ name: 'a|b', width: null });
  });

  it('reads an image: name, width and caption', () => {
    const doc = String.raw`Text ![a \[b\]|240](/api/page-files/1 "A \"red\" box") end`;
    expect(imageAt(state(doc), 5)).toEqual({
      from: 5,
      to: doc.length - 4,
      name: 'a [b]',
      url: '/api/page-files/1',
      width: 240,
      caption: 'A "red" box',
    });
    expect(imageAt(state(doc), 6)).toBeNull();
  });

  it('writes an image back, escaped', () => {
    expect(
      imageMarkdown({
        name: 'a [b]',
        url: 'https://e.dev/x.png',
        width: 240,
        caption: ' A "red" box ',
      }),
    ).toBe(String.raw`![a \[b\]|240](https://e.dev/x.png "A \"red\" box")`);
    expect(imageMarkdown({ name: 'x', url: 'u', width: null, caption: '' })).toBe('![x](u)');
  });

  it('tells an image selected as a whole from a selection of text', () => {
    const doc = 'Text ![x](u) end';
    expect(selectedImage(state(doc, EditorSelection.single(5, 12)))).toBe(5);
    expect(selectedImage(state(doc, EditorSelection.single(4, 12)))).toBeNull();
    expect(selectedImage(state(doc, EditorSelection.single(6)))).toBeNull();
  });
});
