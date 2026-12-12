// What typing turns into in a note as it goes, out of code (docs/specs/notes.md, functionality
// 3): "->" an arrow (→, ←, ↔, ⇒), ":rocket:" its emoji. Undo gives back what was typed.
import { isolateHistory } from '@codemirror/commands';
import type { EditorState, Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { emojiOf } from './emoji-shortcodes.js';
import { inCode, type SlashQuery } from './slash.js';

export interface Replacement {
  from: number;
  to: number;
  insert: string;
}

// Arrows by the character typed and the one before it
const ARROWS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  '>': { '-': '→', '=': '⇒', '←': '↔' },
  '-': { '<': '←' },
};

/**
 * typedReplacement
 *
 * Args:    state: the editor's state; from: where the text is typed; text: what is typed (not yet
 *          in the state)
 * Returns: what it turns into once typed, as a change of the text with it; null when it stays as
 *          typed
 * Purpose: the arrows and the emoji written as the user types
 */
export function typedReplacement(
  state: EditorState,
  from: number,
  text: string,
): Replacement | null {
  // In code, or in inline code not closed yet (an odd number of backticks before it)
  const line = state.doc.lineAt(from);
  const head = state.sliceDoc(line.from, from);
  if (inCode(state, from) || (head.match(/`/g)?.length ?? 0) % 2 === 1) {
    return null;
  }
  const before = state.sliceDoc(from - 1, from);
  const arrow = ARROWS[text]?.[before];
  if (arrow !== undefined) {
    return { from: from - 1, to: from + text.length, insert: arrow };
  }
  if (text === ':') {
    const found = /(?:^|[\s([{]):([a-z0-9_+-]+)$/.exec(head);
    const code = found?.[1];
    const emoji = code === undefined ? null : emojiOf(code);
    if (code !== undefined && emoji !== null) {
      return { from: from - code.length - 1, to: from + 1, insert: emoji };
    }
  }
  return null;
}

/**
 * emojiQueryAt
 *
 * Args:    state: the editor's state
 * Returns: the ":query" the cursor is at the end of, its colon at the start of a line or after a
 *          space or a bracket (not in "12:30" nor "Note:"), out of code; null when there is none
 * Purpose: the menu of the emoji opens and narrows as the user types
 */
export function emojiQueryAt(state: EditorState): SlashQuery | null {
  const { main } = state.selection;
  if (!main.empty) {
    return null;
  }
  const line = state.doc.lineAt(main.head);
  const found = /(?:^|[\s([{]):([a-z0-9_+-]{0,30})$/.exec(state.sliceDoc(line.from, main.head));
  if (found === null) {
    return null;
  }
  const query = found[1] ?? '';
  const from = main.head - query.length - 1;
  return inCode(state, from) ? null : { from, query };
}

/**
 * typingReplacements
 *
 * Args:    none
 * Returns: the extension writing the character typed as it is, then what it turns into as a change
 *          of its own
 * Purpose: undo gives back what was typed
 */
export function typingReplacements(): Extension {
  return EditorView.inputHandler.of((view, from, to, text) => {
    if (from !== to || view.state.selection.ranges.length > 1 || view.composing) {
      return false;
    }
    const replacement = typedReplacement(view.state, from, text);
    if (replacement === null) {
      return false;
    }
    view.dispatch({
      changes: { from, insert: text },
      selection: { anchor: from + text.length },
      userEvent: 'input.type',
    });
    view.dispatch({
      changes: replacement,
      selection: { anchor: replacement.from + replacement.insert.length },
      userEvent: 'input.type',
      annotations: isolateHistory.of('full'),
    });
    return true;
  });
}
