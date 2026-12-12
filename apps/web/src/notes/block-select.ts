// Blocks of a note picked whole, as in Notion (docs/specs/notes.md, functionality 3): Escape picks
// the block at the cursor, Shift and the arrows add the blocks above or below, then Ctrl+D,
// Ctrl+Shift+arrows, the keys of the line kinds, Delete or a copy act on all of them.
import {
  EditorSelection,
  StateEffect,
  StateField,
  type EditorState,
  type StateCommand,
  type TransactionSpec,
} from '@codemirror/state';
import { blockAt, neighbour, type TextBlock } from './blocks.js';

const picking = StateEffect.define<boolean>();

// Whether the selection is blocks picked with Escape; any other move of the selection ends it
export const blockPick = StateField.define<boolean>({
  create: () => false,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(picking)) {
        return effect.value;
      }
    }
    return transaction.selection !== undefined || transaction.docChanged ? false : value;
  },
});

/**
 * spanOf
 *
 * Args:    state: the editor's state; from, to: a range of the text
 * Returns: the span from the block holding from to the block holding to (a range ending at the
 *          start of a line stops on the line before)
 * Purpose: the blocks a selection picks
 */
export function spanOf(state: EditorState, from: number, to: number): TextBlock {
  const first = blockAt(state, from);
  // A selection ending at the start of a line stops on the line before
  const end = to > from && state.doc.lineAt(to).from === to ? to - 1 : to;
  const last = blockAt(state, Math.max(from, end));
  return { from: first.from, to: Math.max(first.to, last.to), kind: 'Span' };
}

function picked(span: TextBlock, extra: TransactionSpec = {}): TransactionSpec {
  return {
    ...extra,
    selection: EditorSelection.range(span.from, span.to),
    effects: picking.of(true),
    scrollIntoView: true,
  };
}

/**
 * pickBlock
 *
 * Args:    the editor's state and dispatch, as any command
 * Returns: whether blocks were picked: false when they are already, for Escape to do what it does
 *          elsewhere
 * Purpose: Escape picks the blocks the selection touches
 */
export const pickBlock: StateCommand = ({ state, dispatch }) => {
  if (state.field(blockPick, false) === true) {
    return false;
  }
  const { main } = state.selection;
  const span = spanOf(state, main.from, main.to);
  if (span.from === span.to) {
    return false;
  }
  dispatch(state.update(picked(span)));
  return true;
};

/**
 * extendPick
 *
 * Args:    direction: -1 above, 1 below
 * Returns: a command adding the next block that way to the blocks picked; false when none are
 *          picked
 * Purpose: Shift and the arrows while blocks are picked
 */
export function extendPick(direction: -1 | 1): StateCommand {
  return ({ state, dispatch }) => {
    if (state.field(blockPick, false) !== true) {
      return false;
    }
    const span = spanOf(state, state.selection.main.from, state.selection.main.to);
    const edge = blockAt(state, direction < 0 ? span.from : span.to);
    const next = neighbour(state, edge, direction);
    if (next === null) {
      return true;
    }
    const grown = direction < 0 ? { ...span, from: next.from } : { ...span, to: next.to };
    dispatch(state.update(picked(grown)));
    return true;
  };
}

/**
 * duplicatePicked
 *
 * Args:    the editor's state and dispatch, as any command
 * Returns: whether blocks were picked and copied
 * Purpose: Ctrl+D on blocks picked: their copy under them, picked in turn
 */
export const duplicatePicked: StateCommand = ({ state, dispatch }) => {
  if (state.field(blockPick, false) !== true) {
    return false;
  }
  const span = spanOf(state, state.selection.main.from, state.selection.main.to);
  const text = state.sliceDoc(span.from, span.to);
  const gap = blockAt(state, span.from).kind === 'ListItem' ? '\n' : '\n\n';
  const start = span.to + gap.length;
  dispatch(
    state.update({
      changes: { from: span.to, insert: gap + text },
      selection: EditorSelection.range(start, start + text.length),
      effects: picking.of(true),
      scrollIntoView: true,
      userEvent: 'input.copy',
    }),
  );
  return true;
};

/**
 * movePicked
 *
 * Args:    direction: -1 up, 1 down
 * Returns: a command swapping the blocks picked with the block that way, still picked; false when
 *          none are picked
 * Purpose: Ctrl+Shift+arrows and Alt+arrows on blocks picked
 */
export function movePicked(direction: -1 | 1): StateCommand {
  return ({ state, dispatch }) => {
    if (state.field(blockPick, false) !== true) {
      return false;
    }
    const span = spanOf(state, state.selection.main.from, state.selection.main.to);
    const other = neighbour(state, blockAt(state, direction < 0 ? span.from : span.to), direction);
    if (other === null) {
      return true;
    }
    const [first, second] = direction < 0 ? [other, span] : [span, other];
    const gap = state.sliceDoc(first.to, second.from);
    const text = (range: TextBlock): string => state.sliceDoc(range.from, range.to);
    const from = direction < 0 ? first.from : first.from + text(second).length + gap.length;
    dispatch(
      state.update({
        changes: { from: first.from, to: second.to, insert: text(second) + gap + text(first) },
        selection: EditorSelection.range(from, from + text(span).length),
        effects: picking.of(true),
        scrollIntoView: true,
        userEvent: 'move.block',
      }),
    );
    return true;
  };
}

/**
 * keepPicked
 *
 * Args:    spec: a change made to blocks picked
 * Returns: the same change, the blocks staying picked
 * Purpose: a change of kind leaves the blocks picked
 */
export function keepPicked(spec: TransactionSpec): TransactionSpec {
  return { ...spec, effects: picking.of(true) };
}
