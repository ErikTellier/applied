// Whether a note's editor has the focus, kept in its state: blocks drawn in place of their text
// (formulas, code blocks' tools) show as written only while the cursor is in them and the editor
// has the focus, as the lines of the live preview do (docs/specs/notes.md, functionality 3).
import { StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

const setFocused = StateEffect.define<boolean>();

const focusedField = StateField.define<boolean>({
  create: () => false,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setFocused)) {
        return effect.value;
      }
    }
    return value;
  },
});

/**
 * trackFocus
 *
 * Args:    none
 * Returns: the extension keeping the focus in the editor's state
 * Purpose: the blocks drawn in place know when the editor has the focus
 */
export function trackFocus(): Extension {
  return [
    focusedField,
    EditorView.focusChangeEffect.of((_state, focusing) => setFocused.of(focusing)),
  ];
}

/**
 * focusChanged
 *
 * Args:    transaction: a transaction of the editor
 * Returns: whether the focus came or went in it
 * Purpose: the blocks drawn in place are drawn again when it does
 */
export function focusChanged(transaction: { effects: readonly StateEffect<unknown>[] }): boolean {
  return transaction.effects.some((effect) => effect.is(setFocused));
}

/**
 * editingBlock
 *
 * Args:    state: the editor's state; from, to: a block of the text
 * Returns: whether the block shows as written: the editor focused (or the focus not tracked) and
 *          the cursor in it
 * Purpose: a formula or a block is drawn only when it is not being edited
 */
export function editingBlock(state: EditorState, from: number, to: number): boolean {
  const focused = state.field(focusedField, false) ?? true;
  return focused && state.selection.ranges.some((range) => range.to >= from && range.from <= to);
}
