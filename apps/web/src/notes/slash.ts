// The "/" menu of a note (docs/specs/notes.md, functionality 3): a slash typed at the start of a
// line or after a space opens the blocks, the letters typed after it narrow them down, and the
// block picked takes the place of "/query". Code is told apart here too, since a slash, a "[[" or
// an "@" in code is only text.
import { syntaxTree } from '@codemirror/language';
import type { ChangeSpec, EditorState } from '@codemirror/state';

export interface SlashQuery {
  // Where the slash is
  from: number;
  // What is typed after it, up to the cursor
  query: string;
}

// Code, where a slash is a slash
const CODE = new Set(['FencedCode', 'CodeBlock', 'CodeText', 'InlineCode', 'CodeMark']);

/**
 * inCode
 *
 * Args:    state: the editor's state; pos: a position of the text; tree: its syntax tree (the
 *          state's by default)
 * Returns: whether pos is in code (a code block, inline code), looked for on both sides of pos so
 *          that the very end of a code block not closed yet counts
 * Purpose: menus, replacements and drawn spans leave code alone
 */
export function inCode(state: EditorState, pos: number, tree = syntaxTree(state)): boolean {
  return ([1, -1] as const).some((side) => {
    for (let node = tree.resolveInner(pos, side); ; node = node.parent) {
      if (CODE.has(node.name)) {
        return true;
      }
      if (node.parent === null) {
        return false;
      }
    }
  });
}

/**
 * slashQueryAt
 *
 * Args:    state: the editor's state
 * Returns: the "/query" the cursor is at the end of, out of code; null when there is none
 * Purpose: the "/" menu opens and narrows as the user types
 */
export function slashQueryAt(state: EditorState): SlashQuery | null {
  const { main } = state.selection;
  if (!main.empty) {
    return null;
  }
  const line = state.doc.lineAt(main.head);
  const before = state.sliceDoc(line.from, main.head);
  const found = /(?:^|\s)\/([\p{L}\p{N}]*(?: [\p{L}\p{N}]+)?)$/u.exec(before);
  if (found === null) {
    return null;
  }
  const query = found[1] ?? '';
  const from = main.head - query.length - 1;
  return inCode(state, from) ? null : { from, query };
}

/**
 * matchBlocks
 *
 * Args:    blocks: the blocks offered (label and keywords); query: what was typed after "/"
 * Returns: the blocks a word of whose label or one of whose keywords starts with the query, those
 *          whose label starts with it first
 * Purpose: the "/" menu's choices
 */
export function matchBlocks<T extends { label: string; keywords: readonly string[] }>(
  blocks: readonly T[],
  query: string,
): T[] {
  const wanted = query.trim().toLowerCase();
  if (wanted === '') {
    return [...blocks];
  }
  const label = (block: T): string => block.label.toLowerCase();
  const words = (block: T): string[] => [...label(block).split(' '), ...block.keywords];
  return blocks
    .filter(
      (block) =>
        label(block).startsWith(wanted) || words(block).some((word) => word.startsWith(wanted)),
    )
    .sort((a, b) => Number(label(b).startsWith(wanted)) - Number(label(a).startsWith(wanted)));
}

/**
 * slashChanges
 *
 * Args:    state: the editor's state; slash: the "/query" typed; text: the block's Markdown; caret:
 *          where the cursor goes in it
 * Returns: the changes writing the block in place of "/query" (the line alone takes it, else a new
 *          line under it; a quote under another one keeps a blank line between them) and where the
 *          cursor ends up
 * Purpose: a block picked in the "/" menu
 */
export function slashChanges(
  state: EditorState,
  slash: SlashQuery,
  text: string,
  caret: number = text.length,
): { changes: ChangeSpec[]; anchor: number } {
  const to = slash.from + 1 + slash.query.length;
  const line = state.doc.lineAt(slash.from);
  const rest = state.sliceDoc(line.from, slash.from) + state.sliceDoc(to, line.to);
  const quote = text.startsWith('>');
  if (rest.trim() === '') {
    const above = line.number > 1 ? state.doc.line(line.number - 1).text : '';
    const gap = quote && /^\s*>/.test(above) ? '\n' : '';
    return {
      changes: [{ from: line.from, to: line.to, insert: gap + text }],
      anchor: line.from + gap.length + caret,
    };
  }
  // The space before the slash goes with it
  const start =
    slash.from > line.from && state.sliceDoc(slash.from - 1, slash.from) === ' '
      ? slash.from - 1
      : slash.from;
  const removed = to - start;
  const gap = quote && /^\s*>/.test(line.text) ? '\n' : '';
  return {
    changes: [
      { from: start, to },
      { from: line.to, insert: `\n${gap}${text}` },
    ],
    anchor: line.to - removed + 1 + gap.length + caret,
  };
}
