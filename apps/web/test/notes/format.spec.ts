// The marks of a note's text (docs/specs/notes.md, functionality 3): put on and taken off, told
// under the cursor, and links made from a selection.
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { syntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState, type StateCommand } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { Highlight, isMarked, link, marksAt, wrap } from '../../src/notes/format.js';
import { parsedState } from '../../src/notes/parsed-state.js';

// The selection between "[" and "]", or the cursor at "|"
function stateOf(text: string): EditorState {
  const cursor = text.indexOf('|');
  const doc = text.replace(/[[\]|]/g, '');
  const selection =
    cursor >= 0
      ? EditorSelection.cursor(cursor)
      : EditorSelection.range(text.indexOf('['), text.indexOf(']') - 1);
  return EditorState.create({
    doc,
    selection,
    extensions: markdown({ base: markdownLanguage, extensions: [Highlight] }),
  });
}

// The text after the command, the selection shown with "[" and "]" (or "|" when empty)
function run(command: StateCommand, text: string): string {
  let state = stateOf(text);
  command({
    state,
    dispatch: (transaction) => {
      state = transaction.state;
    },
  });
  const { from, to } = state.selection.main;
  const doc = state.doc.toString();
  return from === to
    ? `${doc.slice(0, from)}|${doc.slice(from)}`
    : `${doc.slice(0, from)}[${doc.slice(from, to)}]${doc.slice(to)}`;
}

describe('wrap', () => {
  it('puts a mark around the selection, and takes it off again', () => {
    expect(run(wrap('**'), 'Make [this] bold')).toBe('Make **[this]** bold');
    expect(run(wrap('**'), 'Make **[this]** bold')).toBe('Make [this] bold');
    expect(run(wrap('=='), 'A [key] word')).toBe('A ==[key]== word');
  });

  it('takes off a mark selected with the text', () => {
    expect(run(wrap('~~'), 'An [~~old~~] idea')).toBe('An [old] idea');
  });

  it('does not take the end of "**" for an italic mark', () => {
    expect(run(wrap('*'), 'Make **[this]** bold')).toBe('Make ***[this]*** bold');
    expect(run(wrap('*'), 'Make ***[this]*** both')).toBe('Make **[this]** both');
  });
});

describe('isMarked', () => {
  it('says which marks the selection holds', () => {
    const state = stateOf('Make **[this]** bold');
    expect(isMarked(state, '**')).toBe(true);
    expect(isMarked(state, '*')).toBe(false);
    expect(isMarked(stateOf('Plain [text]'), '**')).toBe(false);
  });
});

describe('marksAt', () => {
  const marks = (text: string): string[] => [...marksAt(parsedState(stateOf(text)))].sort();

  it('tells the marks the cursor stands in, for the ribbon', () => {
    expect(marks('Some **bo|ld** and *it*')).toEqual(['bold']);
    expect(marks('A ==~~bo|th~~== here')).toEqual(['highlight', 'strike']);
    expect(marks('Plain| text')).toEqual([]);
    expect(marks('In `co|de`')).toEqual(['code']);
  });

  it('tells the marks around or in a selection', () => {
    expect(marks('Some **[bold]** text')).toEqual(['bold']);
    expect(marks('Some [*italic*] text')).toEqual(['italic']);
  });
});

describe('link', () => {
  it('waits for the URL of the selected text', () => {
    expect(run(link, 'Read [the docs] now')).toBe('Read [the docs](|) now');
  });

  it('waits for the text of a selected URL', () => {
    expect(run(link, 'See [https://example.com]')).toBe('See [|](https://example.com)');
  });
});

describe('Highlight', () => {
  it('parses "==text==", not "===" or a lone "=="', () => {
    const names = (doc: string): string[] => {
      const state = EditorState.create({
        doc,
        extensions: markdown({ base: markdownLanguage, extensions: [Highlight] }),
      });
      const found: string[] = [];
      syntaxTree(parsedState(state)).iterate({
        enter(node) {
          if (node.name.startsWith('Highlight')) {
            found.push(`${node.name} ${doc.slice(node.from, node.to)}`);
          }
        },
      });
      return found;
    };
    expect(names('A ==key== word')).toEqual([
      'Highlight ==key==',
      'HighlightMark ==',
      'HighlightMark ==',
    ]);
    expect(names('a == b and c === d')).toEqual([]);
  });
});
