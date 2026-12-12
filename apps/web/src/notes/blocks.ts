// The blocks of a note's Markdown (docs/specs/notes.md, functionality 3), moved, copied and turned
// into another kind as wholes, as in Notion: a paragraph, a heading, a list item with its
// sub-items, a code block, a table, a quote or a callout. The gutter's handle, its menu and the
// keys use them.
import { syntaxTree } from '@codemirror/language';
import type { EditorState, StateCommand, TransactionSpec } from '@codemirror/state';

export interface TextBlock {
  // From the start of its first line to the end of its last
  from: number;
  to: number;
  // The Markdown node it is (ListItem, Paragraph, FencedCode, …), "Blank" for an empty line
  kind: string;
}

/**
 * blockAt
 *
 * Args:    state: the editor's state; pos: a position of the text
 * Returns: the block holding the line at pos: a list item with its own items, anything else whole
 *          under the document, an empty line as "Blank"
 * Purpose: what a block's handle and keys act on
 */
export function blockAt(state: EditorState, pos: number): TextBlock {
  const line = state.doc.lineAt(pos);
  if (line.text.trim() === '') {
    return { from: line.from, to: line.to, kind: 'Blank' };
  }
  const indent = /^\s*/.exec(line.text)?.[0].length ?? 0;
  let node = syntaxTree(state).resolveInner(line.from + indent, 1);
  while (node.parent !== null && node.name !== 'ListItem' && node.parent.name !== 'Document') {
    node = node.parent;
  }
  if (node.name === 'Document') {
    return { from: line.from, to: line.to, kind: 'Paragraph' };
  }
  const end =
    node.to > node.from && state.doc.lineAt(node.to).from === node.to ? node.to - 1 : node.to;
  return {
    from: Math.min(line.from, state.doc.lineAt(node.from).from),
    to: Math.max(line.to, state.doc.lineAt(end).to),
    kind: node.name,
  };
}

/**
 * neighbour
 *
 * Args:    state: the editor's state; block: a block; direction: -1 above, 1 below
 * Returns: the next block that way, blank lines skipped; null at the edge of the note or when the
 *          next one holds this one (a list item's parent)
 * Purpose: blocks moved and picked one after another
 */
export function neighbour(
  state: EditorState,
  block: TextBlock,
  direction: -1 | 1,
): TextBlock | null {
  let number = state.doc.lineAt(direction < 0 ? block.from : block.to).number + direction;
  while (number >= 1 && number <= state.doc.lines && state.doc.line(number).text.trim() === '') {
    number += direction;
  }
  if (number < 1 || number > state.doc.lines) {
    return null;
  }
  const next = blockAt(state, state.doc.line(number).from);
  return next.from <= block.from && next.to >= block.to ? null : next;
}

/**
 * moveBlock
 *
 * Args:    state: the editor's state; pos: a position in the block; direction: -1 up, 1 down
 * Returns: the transaction swapping the block with its neighbour, the blank lines between them kept
 *          and the cursor moved with it; null at an edge
 * Purpose: Alt+arrows, Ctrl+Shift+arrows and the handle's Move up and Move down
 */
export function moveBlock(
  state: EditorState,
  pos: number,
  direction: -1 | 1,
): TransactionSpec | null {
  const block = blockAt(state, pos);
  const other = block.kind === 'Blank' ? null : neighbour(state, block, direction);
  if (other === null) {
    return null;
  }
  const [first, second] = direction < 0 ? [other, block] : [block, other];
  const gap = state.sliceDoc(first.to, second.from);
  const text = (range: TextBlock): string => state.sliceDoc(range.from, range.to);
  const insert = text(second) + gap + text(first);
  const offset = pos - block.from;
  const anchor =
    direction < 0 ? first.from + offset : first.from + text(second).length + gap.length + offset;
  return {
    changes: { from: first.from, to: second.to, insert },
    selection: { anchor },
    scrollIntoView: true,
    userEvent: 'move.block',
  };
}

// What leaves with a block: its line break, and one of the blank lines around it when there is
// one on each side (or it starts or ends the page), so that no gap is left twice as wide
function cut(state: EditorState, block: TextBlock): { from: number; to: number } {
  const { doc } = state;
  const first = doc.lineAt(block.from).number;
  const last = doc.lineAt(block.to).number;
  const blank = (number: number): boolean =>
    number >= 1 && number <= doc.lines && doc.line(number).text.trim() === '';
  if (last < doc.lines) {
    const withBlank = blank(last + 1) && (first === 1 || blank(first - 1)) && last + 2 <= doc.lines;
    return { from: block.from, to: doc.line(withBlank ? last + 2 : last + 1).from };
  }
  if (first === 1) {
    return { from: block.from, to: block.to };
  }
  return { from: doc.line(blank(first - 1) && first > 2 ? first - 2 : first - 1).to, to: block.to };
}

// Between two blocks: a blank line, unless both are items of a list
function separator(block: TextBlock, other: TextBlock): string {
  return block.kind === 'ListItem' && other.kind === 'ListItem' ? '\n' : '\n\n';
}

/**
 * moveBlockTo
 *
 * Args:    state: the editor's state; block: the block moved; target: the block it lands by; side:
 *          before or after it
 * Returns: the transaction moving it there, the gaps around kept even; null onto or into itself
 * Purpose: a block dragged by its handle
 */
export function moveBlockTo(
  state: EditorState,
  block: TextBlock,
  target: TextBlock,
  side: 'before' | 'after',
): TransactionSpec | null {
  const at = side === 'before' ? target.from : target.to;
  // Onto itself, or into itself
  if (block.kind === 'Blank' || (at >= block.from && at <= block.to)) {
    return null;
  }
  const text = state.sliceDoc(block.from, block.to);
  const gap = separator(block, target);
  const insert = side === 'before' ? text + gap : gap + text;
  const changes = state.changes([cut(state, block), { from: at, insert }]);
  // Where the block starts once moved
  const start = changes.mapPos(at, -1) + (side === 'before' ? 0 : gap.length);
  return {
    changes,
    selection: { anchor: start },
    scrollIntoView: true,
    userEvent: 'move.block',
  };
}

/**
 * duplicateBlock
 *
 * Args:    state: the editor's state; pos: a position in the block
 * Returns: the transaction putting a copy of the block under it (a list item right under, anything
 *          else after a blank line); null on an empty line
 * Purpose: Ctrl+D and the handle's Duplicate
 */
export function duplicateBlock(state: EditorState, pos: number): TransactionSpec | null {
  const block = blockAt(state, pos);
  if (block.kind === 'Blank') {
    return null;
  }
  const text = state.sliceDoc(block.from, block.to);
  const gap = block.kind === 'ListItem' ? '\n' : '\n\n';
  return {
    changes: { from: block.to, insert: gap + text },
    selection: { anchor: block.to + gap.length + (pos - block.from) },
    scrollIntoView: true,
    userEvent: 'input.copy',
  };
}

/**
 * deleteBlock
 *
 * Args:    state: the editor's state; pos: a position in the block
 * Returns: the transaction taking the block away with its line break and one of the blank lines
 *          around it
 * Purpose: the handle's Delete
 */
export function deleteBlock(state: EditorState, pos: number): TransactionSpec {
  const range = cut(state, blockAt(state, pos));
  return { changes: range, selection: { anchor: range.from }, userEvent: 'delete.block' };
}

export type BlockKind =
  'paragraph' | 'h1' | 'h2' | 'h3' | 'bullet' | 'numbered' | 'todo' | 'quote' | 'code';

export const BLOCK_KINDS: readonly { kind: BlockKind; label: string }[] = [
  { kind: 'paragraph', label: 'Text' },
  { kind: 'h1', label: 'Heading 1' },
  { kind: 'h2', label: 'Heading 2' },
  { kind: 'h3', label: 'Heading 3' },
  { kind: 'bullet', label: 'Bulleted list' },
  { kind: 'numbered', label: 'Numbered list' },
  { kind: 'todo', label: 'To-do list' },
  { kind: 'quote', label: 'Quote' },
  { kind: 'code', label: 'Code block' },
];

const PREFIXES: Record<Exclude<BlockKind, 'code'>, string> = {
  paragraph: '',
  h1: '# ',
  h2: '## ',
  h3: '### ',
  bullet: '- ',
  numbered: '1. ',
  todo: '- [ ] ',
  quote: '> ',
};

// The mark a line starts with: heading, task, bullet, number or quote
const LINE_MARK = /^(\s*)(#{1,6}\s+|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+|>\s?)?/;

/**
 * turnInto
 *
 * Args:    state: the editor's state; pos: a position in the block; kind: the kind to turn it into
 * Returns: the transaction rewriting the block as that kind (its first line's mark replaced, every
 *          line's for a quote, fences put on or taken off for code); null on an empty line
 * Purpose: the handle's "Turn into"
 */
export function turnInto(state: EditorState, pos: number, kind: BlockKind): TransactionSpec | null {
  const block = blockAt(state, pos);
  if (block.kind === 'Blank') {
    return null;
  }
  let lines = state.sliceDoc(block.from, block.to).split('\n');
  if (block.kind === 'FencedCode' && lines.length >= 2) {
    const closed = /^\s*(`{3,}|~{3,})\s*$/.test(lines.at(-1) ?? '');
    lines = lines.slice(1, closed ? -1 : undefined);
  }
  if (lines.length === 0) {
    lines = [''];
  }
  const unmarked = lines.map((line) => line.replace(LINE_MARK, '$1'));
  let text: string;
  if (kind === 'code') {
    text = ['```', ...unmarked, '```'].join('\n');
  } else if (kind === 'quote') {
    text = unmarked.map((line) => `> ${line}`).join('\n');
  } else {
    const [first = '', ...rest] = unmarked;
    const indent = /^\s*/.exec(first)?.[0] ?? '';
    text = [`${indent}${PREFIXES[kind]}${first.slice(indent.length)}`, ...rest].join('\n');
  }
  return {
    changes: { from: block.from, to: block.to, insert: text },
    selection: { anchor: block.from + Math.min(text.length, text.split('\n')[0]?.length ?? 0) },
    userEvent: 'input',
  };
}

/**
 * blockCommand
 *
 * Args:    make: a change of the block at a position, as moveBlock or duplicateBlock
 * Returns: the same as a command on the cursor's block, false when it changes nothing
 * Purpose: the blocks' changes bound to keys
 */
export function blockCommand(
  make: (state: EditorState, pos: number) => TransactionSpec | null,
): StateCommand {
  return ({ state, dispatch }) => {
    const spec = make(state, state.selection.main.head);
    if (spec === null) {
      return false;
    }
    dispatch(state.update(spec));
    return true;
  };
}
