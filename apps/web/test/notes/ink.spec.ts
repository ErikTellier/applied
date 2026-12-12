// A note's ink in its editor (docs/specs/ribbon-unified.md, items 15 and 18): a stroke follows the
// line it starts on through text added and removed above it, takes the line that replaces a
// deleted one, and is undone and redone with the text, in the order they were made.
import { history, redo, undo } from '@codemirror/commands';
import { EditorState, type Transaction, type TransactionSpec } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import type { NoteStroke } from '../../src/api/notebook.js';
import { addInk, inkExtension, inkField, inkOf, inkStep, removeInk } from '../../src/notes/ink.js';

const stroke = (anchor: number): NoteStroke => ({
  anchor,
  x: 10,
  y: 2,
  width: 40,
  height: 12,
  color: 6,
  points: 'AQEAAAAAAAD///////8=',
});

// An editor's state with its history and ink, and a way to run its commands
function editor(text: string, ink: NoteStroke[]) {
  let state = EditorState.create({ doc: text, extensions: [history(), inkExtension(ink)] });
  const dispatch = (transaction: Transaction): void => {
    state = transaction.state;
  };

  return {
    get state() {
      return state;
    },
    apply: (spec: TransactionSpec) => {
      state = state.update(spec).state;
    },
    run: (command: typeof undo) => command({ state, dispatch }),
    anchors: () => inkOf(state).map((kept) => kept.anchor),
  };
}

describe("a note's ink", () => {
  it('follows its line as text is added and removed above it', () => {
    // Lines start at 0 ("one"), 4 ("two"), 8 ("three")
    const note = editor('one\ntwo\nthree', [stroke(4), stroke(8)]);

    note.apply({ changes: { from: 0, insert: 'A new line\n' } });
    expect(note.anchors()).toEqual([15, 19]);

    // Typed at its line's start, in its line, or the line split: it stays at its line's start
    note.apply({ changes: { from: 15, insert: 'x' } });
    note.apply({ changes: { from: 17, insert: '\n' } });
    expect(note.anchors()).toEqual([15, 21]);
    expect(note.state.doc.lineAt(21).text).toBe('three');

    // Removed above it: up with its line
    note.apply({ changes: { from: 0, to: 11 } });
    expect(note.anchors()).toEqual([4, 10]);
  });

  it('takes the line that takes the place of its own, deleted', () => {
    const note = editor('one\ntwo\nthree', [stroke(4)]);

    note.apply({ changes: { from: 3, to: 7 } });
    expect(note.state.doc.toString()).toBe('one\nthree');
    expect(note.anchors()).toEqual([0]);
  });

  it('is undone and redone with the text, in the order they were made', () => {
    const note = editor('one', []);
    const [drawn] = inkOf(note.state);
    expect(drawn).toBeUndefined();

    note.apply({ changes: { from: 3, insert: ' two' }, userEvent: 'input.type' });
    note.apply(inkStep(addInk.of([{ ...stroke(0), id: 101 }])));
    note.apply({ changes: { from: 0, insert: 'zero\n' }, userEvent: 'input.type' });
    expect(note.anchors()).toEqual([5]);

    // The text typed last, then the stroke, then the text before it
    note.run(undo);
    expect(note.state.doc.toString()).toBe('one two');
    expect(note.anchors()).toEqual([0]);
    note.run(undo);
    expect(note.anchors()).toEqual([]);
    expect(note.state.doc.toString()).toBe('one two');
    note.run(redo);
    expect(note.anchors()).toEqual([0]);

    // Erased, then given back by an undo, still following its line
    note.apply(inkStep(removeInk.of([101])));
    expect(note.state.field(inkField)).toEqual([]);
    note.apply({ changes: { from: 0, insert: 'top\n' } });
    note.run(undo);
    note.run(undo);
    expect(note.state.field(inkField).map((kept) => kept.id)).toEqual([101]);
  });
});
