// For the tests of the notes: an editor's state with its whole syntax tree. A state keeps the tree
// it had when it was made, cut short when its 20 ms of parsing run out (under load) or past 3000
// characters; ensureSyntaxTree parses the rest, but syntaxTree only sees it in the next state.
import { ensureSyntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';

/**
 * parsedState
 *
 * Args:    state: an editor's state
 * Returns: the same state, its whole text parsed
 * Purpose: the tests read a tree that does not depend on the machine's load
 */
export function parsedState(state: EditorState): EditorState {
  ensureSyntaxTree(state, state.doc.length, 5000);
  return state.update({}).state;
}
