// The kinds of a note's lines (docs/specs/notes.md, functionality 3): headings, lists and tasks
// set from the keys and the ribbon, boxes ticked, URLs pasted on words.
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorSelection, EditorState, type StateCommand } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import {
  blockPick,
  duplicatePicked,
  extendPick,
  movePicked,
  pickBlock,
} from '../../src/notes/block-select.js';
import { lineKindAt, pasteLink, setLineKind, toggleTask } from '../../src/notes/line-kinds.js';
import { parsedState } from '../../src/notes/parsed-state.js';

function stateOf(doc: string, from: number, to = from): EditorState {
  return parsedState(
    EditorState.create({
      doc,
      selection: EditorSelection.range(from, to),
      extensions: [markdown({ base: markdownLanguage }), blockPick],
    }),
  );
}

function run(state: EditorState, command: StateCommand): EditorState {
  let next = state;
  command({
    state,
    dispatch: (transaction) => {
      next = transaction.state;
    },
  });
  return next;
}

describe('line kinds', () => {
  it('turns the lines selected into a kind, or back into text', () => {
    const state = stateOf('one\n- two\n\n3. three', 0, 18);
    const numbered = run(state, setLineKind('numbered'));
    expect(numbered.doc.toString()).toBe('1. one\n2. two\n\n3. three');
    expect(run(numbered, setLineKind('numbered')).doc.toString()).toBe('one\ntwo\n\nthree');
    expect(run(stateOf('  - item', 4), setLineKind('h2')).doc.toString()).toBe('## item');
  });

  it('ticks a box, or adds one', () => {
    expect(run(stateOf('- [ ] buy', 3), toggleTask).doc.toString()).toBe('- [x] buy');
    expect(run(stateOf('- [x] buy', 3), toggleTask).doc.toString()).toBe('- [ ] buy');
    expect(run(stateOf('  - buy', 3), toggleTask).doc.toString()).toBe('  - [ ] buy');
    expect(run(stateOf('buy', 1), toggleTask).doc.toString()).toBe('- [ ] buy');
  });

  it('makes words a link to a URL pasted on them', () => {
    const state = stateOf('see the docs here', 8, 12);
    expect(pasteLink(state, 'https://example.com')?.state.doc.toString()).toBe(
      'see the [docs](https://example.com) here',
    );
    expect(pasteLink(state, 'not a url')).toBeNull();
    expect(pasteLink(stateOf('docs', 2), 'https://example.com')).toBeNull();
  });
});

describe('blocks picked', () => {
  const doc = 'First\n\nSecond\n\n- a\n- b';
  it('picks the block, grows, duplicates and moves the pick', () => {
    const picked = run(stateOf(doc, 2), pickBlock);
    expect(picked.field(blockPick)).toBe(true);
    expect(picked.sliceDoc(picked.selection.main.from, picked.selection.main.to)).toBe('First');
    const grown = run(picked, extendPick(1));
    expect(grown.sliceDoc(grown.selection.main.from, grown.selection.main.to)).toBe(
      'First\n\nSecond',
    );
    expect(run(grown, duplicatePicked).doc.toString()).toBe(
      'First\n\nSecond\n\nFirst\n\nSecond\n\n- a\n- b',
    );
    expect(run(grown, movePicked(1)).doc.toString()).toBe('- a\n\nFirst\n\nSecond\n- b');
    // Moving the cursor ends the pick
    const moved = grown.update({ selection: { anchor: 0 } }).state;
    expect(moved.field(blockPick)).toBe(false);
  });
});

describe('lineKindAt', () => {
  it("tells the kind of the cursor's line, for the ribbon", () => {
    const doc = '# Title\n- item\n2. two\n- [x] done\ntext';
    const kindAt = (text: string): string => lineKindAt(stateOf(doc, doc.indexOf(text)));
    expect(kindAt('Title')).toBe('h1');
    expect(kindAt('item')).toBe('bullet');
    expect(kindAt('two')).toBe('numbered');
    expect(kindAt('done')).toBe('todo');
    expect(kindAt('text')).toBe('paragraph');
  });
});
