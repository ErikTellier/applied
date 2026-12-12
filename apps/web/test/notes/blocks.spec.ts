// The blocks of a note (docs/specs/notes.md, functionality 3): found at a line, moved, dropped,
// copied, deleted and turned into another kind as wholes.
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorState, type TransactionSpec } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import {
  blockAt,
  deleteBlock,
  duplicateBlock,
  moveBlock,
  moveBlockTo,
  turnInto,
  type BlockKind,
} from '../../src/notes/blocks.js';
import { parsedState } from '../../src/notes/parsed-state.js';

// The cursor where "|" is written
function stateOf(text: string): EditorState {
  const at = Math.max(0, text.indexOf('|'));
  const doc = text.replace('|', '');
  const state = EditorState.create({
    doc,
    selection: { anchor: at },
    extensions: markdown({ base: markdownLanguage }),
  });
  return parsedState(state);
}

// The text once changed, the cursor shown with "|"; unchanged when nothing applies
function applied(state: EditorState, spec: TransactionSpec | null): string {
  const next = spec === null ? state : state.update(spec).state;
  const head = next.selection.main.head;
  const doc = next.doc.toString();
  return `${doc.slice(0, head)}|${doc.slice(head)}`;
}

const at = (text: string): [EditorState, number] => {
  const state = stateOf(text);
  return [state, state.selection.main.head];
};

describe('blockAt', () => {
  it('takes a list item with its sub-items, anything else whole', () => {
    const state = stateOf('# Title\n\n- one\n  - one.a\n- two\n\n```\ncode\n```');
    const text = (pos: number): string => {
      const block = blockAt(state, pos);
      return `${block.kind}: ${state.sliceDoc(block.from, block.to)}`;
    };
    expect(text(2)).toBe('ATXHeading1: # Title');
    expect(text(state.doc.toString().indexOf('one'))).toBe('ListItem: - one\n  - one.a');
    expect(text(state.doc.toString().indexOf('one.a'))).toBe('ListItem:   - one.a');
    expect(text(state.doc.toString().indexOf('code'))).toBe('FencedCode: ```\ncode\n```');
    expect(text(8)).toBe('Blank: ');
  });
});

describe('moveBlock', () => {
  it('swaps a block with the one above or below, blank lines kept', () => {
    const [up, second] = at('First\n\nSec|ond');
    expect(applied(up, moveBlock(up, second, -1))).toBe('Sec|ond\n\nFirst');
    const [down, pos] = at('- o|ne\n  - one.a\n- two');
    expect(applied(down, moveBlock(down, pos, 1))).toBe('- two\n- o|ne\n  - one.a');
  });

  it('does nothing at the edge of the page or out of a list item', () => {
    const [top, pos] = at('Fi|rst\n\nSecond');
    expect(moveBlock(top, pos, -1)).toBeNull();
    const [child, inner] = at('- one\n  - in|ner');
    expect(moveBlock(child, inner, -1)).toBeNull();
  });
});

describe('moveBlockTo', () => {
  it('puts a block before or after another one', () => {
    const state = stateOf('A\n\nB\n\nC');
    const a = blockAt(state, 0);
    const c = blockAt(state, 6);
    // A blank line kept between blocks, none left twice
    expect(applied(state, moveBlockTo(state, a, c, 'after'))).toBe('B\n\nC\n\n|A');
    expect(applied(state, moveBlockTo(state, c, a, 'before'))).toBe('|C\n\nA\n\nB');
    expect(moveBlockTo(state, a, a, 'after')).toBeNull();
  });

  it('keeps the items of a list together', () => {
    const list = stateOf('- one\n- two\n- three');
    const one = blockAt(list, 2);
    const three = blockAt(list, list.doc.length - 1);
    expect(applied(list, moveBlockTo(list, one, three, 'after'))).toBe('- two\n- three\n|- one');
  });
});

describe('duplicateBlock and deleteBlock', () => {
  it('copies a block under it, a list item right under', () => {
    const [text, pos] = at('Para|graph\nEnd');
    expect(applied(text, duplicateBlock(text, pos))).toBe('Paragraph\nEnd\n\nPara|graph\nEnd');
    const [list, inList] = at('- i|tem');
    expect(applied(list, duplicateBlock(list, inList))).toBe('- item\n- i|tem');
  });

  it('deletes a block with its line break', () => {
    const [state, pos] = at('A\n\n- o|ne\n- two');
    expect(applied(state, deleteBlock(state, pos))).toBe('A\n\n|- two');
    // With one of the blank lines around it
    const [middle, inMiddle] = at('A\n\nB|\n\nC');
    expect(applied(middle, deleteBlock(middle, inMiddle))).toBe('A\n\n|C');
    const [last, inLast] = at('A\n\nB|');
    expect(applied(last, deleteBlock(last, inLast))).toBe('A|');
  });
});

describe('turnInto', () => {
  const turned = (text: string, kind: BlockKind): string => {
    const [state, pos] = at(text);
    const next = state.update(turnInto(state, pos, kind) ?? {}).state;
    return next.doc.toString();
  };

  it('replaces the mark of the first line', () => {
    expect(turned('Some |text', 'h2')).toBe('## Some text');
    expect(turned('## Ti|tle', 'todo')).toBe('- [ ] Title');
    expect(turned('- [x] Do|ne', 'paragraph')).toBe('Done');
    expect(turned('  - nest|ed', 'numbered')).toBe('  1. nested');
  });

  it('quotes every line, and puts fences around code or takes them off', () => {
    expect(turned('One\nT|wo', 'quote')).toBe('> One\n> Two');
    expect(turned('let |a = 1;', 'code')).toBe('```\nlet a = 1;\n```');
    expect(turned('```ts\nlet |a = 1;\n```', 'paragraph')).toBe('let a = 1;');
  });
});
