// The formatting of a note's selected text (docs/specs/notes.md, functionality 3): marks put on or
// taken off (bold, italic, struck, highlighted, code) and links, from the keys, the bar over a
// selection and the ribbon. "==text==" highlights, as in Obsidian; its Markdown syntax is defined
// here so that the parser and the live preview know it.
import { syntaxTree } from '@codemirror/language';
import { EditorSelection, type EditorState, type StateCommand } from '@codemirror/state';
import { tags } from '@lezer/highlight';
import type { InlineContext, MarkdownConfig } from '@lezer/markdown';

type SyntaxNode = ReturnType<typeof syntaxTree>['topNode'];

const HighlightDelim = { resolve: 'Highlight', mark: 'HighlightMark' };

/** "==text==" as a Highlight node and its "==" as HighlightMark, as GFM's "~~" is parsed. */
export const Highlight: MarkdownConfig = {
  defineNodes: [
    { name: 'Highlight', style: { 'Highlight/...': tags.special(tags.content) } },
    { name: 'HighlightMark', style: tags.processingInstruction },
  ],
  parseInline: [
    {
      name: 'Highlight',
      parse(cx: InlineContext, next: number, pos: number): number {
        // "=" twice, not three times
        if (next !== 61 || cx.char(pos + 1) !== 61 || cx.char(pos + 2) === 61) {
          return -1;
        }
        const spaceBefore = /\s|^$/.test(cx.slice(pos - 1, pos));
        const spaceAfter = /\s|^$/.test(cx.slice(pos + 2, pos + 3));
        return cx.addDelimiter(HighlightDelim, pos, pos + 2, !spaceAfter, !spaceBefore);
      },
      after: 'Emphasis',
    },
  ],
};

/** The marks a selection can take, as the ribbon names them. */
export type MarkKind = 'bold' | 'italic' | 'strike' | 'highlight' | 'code';

export interface Format {
  id: MarkKind;
  label: string;
  mark: string;
  // CodeMirror's notation
  key: string;
  // As shown in a tooltip
  shortcut: string;
}

/** The marks, with their keys: the order of the bar over a selection. */
export const FORMATS: readonly Format[] = [
  { id: 'bold', label: 'Bold', mark: '**', key: 'Mod-b', shortcut: 'Ctrl+B' },
  { id: 'italic', label: 'Italic', mark: '*', key: 'Mod-i', shortcut: 'Ctrl+I' },
  {
    id: 'strike',
    label: 'Strikethrough',
    mark: '~~',
    key: 'Mod-Shift-x',
    shortcut: 'Ctrl+Shift+X',
  },
  { id: 'highlight', label: 'Highlight', mark: '==', key: 'Mod-Shift-h', shortcut: 'Ctrl+Shift+H' },
  { id: 'code', label: 'Code', mark: '`', key: 'Mod-e', shortcut: 'Ctrl+E' },
];

// The Markdown nodes each mark makes, to tell which marks the cursor stands in
const MARK_NODES: Readonly<Record<string, MarkKind>> = {
  StrongEmphasis: 'bold',
  Emphasis: 'italic',
  Strikethrough: 'strike',
  Highlight: 'highlight',
  InlineCode: 'code',
};

// How the range holds the mark: around it (outside), at its ends (inside), or not at all. A
// single "*" is not taken for the end of "**", unless it is "***"
function markAround(
  state: EditorState,
  from: number,
  to: number,
  mark: string,
): 'outside' | 'inside' | null {
  const length = mark.length;
  const single = mark === '*';
  const outside =
    state.sliceDoc(from - length, from) === mark &&
    state.sliceDoc(to, to + length) === mark &&
    (!single ||
      state.sliceDoc(from - 2, from) !== '**' ||
      state.sliceDoc(from - 3, from) === '***');
  if (outside) {
    return 'outside';
  }
  const text = state.sliceDoc(from, to);
  const inside =
    text.length > length * 2 &&
    text.startsWith(mark) &&
    text.endsWith(mark) &&
    (!single || !text.startsWith('**') || text.startsWith('***'));
  return inside ? 'inside' : null;
}

/**
 * isMarked
 *
 * Args:    state: the editor's state; mark: the Markdown mark ("**", "*", "~~", "==", "`")
 * Returns: whether the selection holds the mark, around it or at its ends
 * Purpose: the bar's button of that mark shows pressed
 */
export function isMarked(state: EditorState, mark: string): boolean {
  const { main } = state.selection;
  return !main.empty && markAround(state, main.from, main.to, mark) !== null;
}

/**
 * marksAt
 *
 * Args:    state: the editor's state
 * Returns: the marks the main selection holds: those around or at the ends of a selection, and
 *          those whose Markdown node holds its start (or the cursor)
 * Purpose: the ribbon's buttons of the marks show pressed where the cursor is
 */
export function marksAt(state: EditorState): Set<MarkKind> {
  const marks = new Set<MarkKind>();
  for (const format of FORMATS) {
    if (isMarked(state, format.mark)) {
      marks.add(format.id);
    }
  }
  const { main } = state.selection;
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(main.from, main.empty ? -1 : 1);
  while (node !== null) {
    const kind = MARK_NODES[node.name];
    // The cursor right after a closing mark is out of it
    if (kind !== undefined && (main.from < node.to || !main.empty)) {
      marks.add(kind);
    }
    node = node.parent;
  }
  return marks;
}

/**
 * wrap
 *
 * Args:    mark: the Markdown mark to put on or take off
 * Returns: a command putting the mark around each selected range, or taking it off where it is
 *          already
 * Purpose: Ctrl+B and the other marks' keys, the bar's and the ribbon's buttons
 */
export function wrap(mark: string): StateCommand {
  return ({ state, dispatch }) => {
    const length = mark.length;
    dispatch(
      state.update(
        state.changeByRange((range) => {
          const around = markAround(state, range.from, range.to, mark);
          if (around === 'outside') {
            return {
              changes: [
                { from: range.from - length, to: range.from },
                { from: range.to, to: range.to + length },
              ],
              range: EditorSelection.range(range.from - length, range.to - length),
            };
          }
          if (around === 'inside') {
            return {
              changes: [
                { from: range.from, to: range.from + length },
                { from: range.to - length, to: range.to },
              ],
              range: EditorSelection.range(range.from, range.to - length * 2),
            };
          }
          return {
            changes: [
              { from: range.from, insert: mark },
              { from: range.to, insert: mark },
            ],
            range: EditorSelection.range(range.from + length, range.to + length),
          };
        }),
        { userEvent: 'input' },
      ),
    );
    return true;
  };
}

/**
 * link
 *
 * Args:    the editor's state and dispatch, as any command
 * Returns: true: the selection was made a link
 * Purpose: the selection as "[text](|)" waiting for its URL; a selected URL becomes "[|](url)"
 *          waiting for its text (Ctrl+K, the bar's and the ribbon's Link)
 */
export const link: StateCommand = ({ state, dispatch }) => {
  const { main } = state.selection;
  const text = state.sliceDoc(main.from, main.to);
  const url = /^(https?:\/\/|mailto:)\S+$/.test(text.trim());
  const insert = url ? `[](${text.trim()})` : `[${text}]()`;
  const anchor = main.from + (url ? 1 : text.length + 3);
  dispatch(
    state.update({
      changes: { from: main.from, to: main.to, insert },
      selection: { anchor },
      userEvent: 'input',
    }),
  );
  return true;
};
