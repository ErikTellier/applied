// The kinds of a note's lines (docs/specs/notes.md, functionality 3): each line of the selection
// made a heading, an item of a list or a task, from the keyboard as in Google Docs and Notion and
// from the ribbon's tools; a task's box ticked with Ctrl+Enter; a URL pasted on words making them
// a link.
import { EditorSelection, type EditorState, type StateCommand } from '@codemirror/state';
import { blockPick, keepPicked } from './block-select.js';
import type { BlockKind } from './blocks.js';

/** The kinds a line takes from the keys and the ribbon: a block's kinds but quotes and code. */
export type LineKind = Exclude<BlockKind, 'quote' | 'code'>;

const MARK = /^(\s*)(#{1,6}\s+|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)?/;

function kindOf(text: string): LineKind {
  const mark = MARK.exec(text)?.[2] ?? '';
  if (/^#\s/.test(mark)) {
    return 'h1';
  }
  if (/^##\s/.test(mark)) {
    return 'h2';
  }
  if (mark.startsWith('###')) {
    return 'h3';
  }
  if (/\[[ xX]\]/.test(mark)) {
    return 'todo';
  }
  if (/^\d/.test(mark)) {
    return 'numbered';
  }
  return mark === '' ? 'paragraph' : 'bullet';
}

// The lines a selection covers, blank ones left out
function linesOf(state: EditorState): { from: number; to: number; text: string }[] {
  const seen = new Set<number>();
  const lines: { from: number; to: number; text: string }[] = [];
  for (const range of state.selection.ranges) {
    const end =
      range.to > range.from && state.doc.lineAt(range.to).from === range.to
        ? range.to - 1
        : range.to;
    for (
      let number = state.doc.lineAt(range.from).number;
      number <= state.doc.lineAt(end).number;
      number += 1
    ) {
      const line = state.doc.line(number);
      if (!seen.has(number) && line.text.trim() !== '') {
        seen.add(number);
        lines.push(line);
      }
    }
  }
  return lines;
}

/**
 * lineKindAt
 *
 * Args:    state: the editor's state
 * Returns: the kind of the line holding the cursor
 * Purpose: the ribbon's tool of that kind shows pressed
 */
export function lineKindAt(state: EditorState): LineKind {
  return kindOf(state.doc.lineAt(state.selection.main.head).text);
}

/**
 * setLineKind
 *
 * Args:    kind: the kind to give the lines
 * Returns: a command making the selection's lines this kind, or text when they all are already;
 *          numbers follow one another, blocks picked stay picked
 * Purpose: Ctrl+Alt+1…3, Ctrl+Shift+0, 7, 8, 9 and the ribbon's tools of the text
 */
export function setLineKind(kind: LineKind): StateCommand {
  return ({ state, dispatch }) => {
    const lines = linesOf(state);
    if (lines.length === 0) {
      const line = state.doc.lineAt(state.selection.main.head);
      lines.push(line);
    }
    const target = lines.every((line) => kindOf(line.text) === kind) ? 'paragraph' : kind;
    let number = 0;
    const changes = lines.map((line) => {
      const [whole = '', indent = ''] = MARK.exec(line.text) ?? [];
      number += 1;
      const prefix = {
        paragraph: '',
        h1: '# ',
        h2: '## ',
        h3: '### ',
        bullet: '- ',
        numbered: `${String(number)}. `,
        todo: '- [ ] ',
      }[target];
      // A heading has no indent
      const lead = target.startsWith('h') ? '' : indent;
      return { from: line.from, to: line.from + whole.length, insert: lead + prefix };
    });
    const spec = { changes, userEvent: 'input', scrollIntoView: true };
    const picked = state.field(blockPick, false) === true;
    const changeSet = state.changes(changes);
    const { main } = state.selection;
    const selection = EditorSelection.range(
      changeSet.mapPos(main.anchor, main.anchor === main.from ? -1 : 1),
      changeSet.mapPos(main.head, main.head === main.from && !main.empty ? -1 : 1),
    );
    dispatch(state.update(picked ? keepPicked({ ...spec, selection }) : { ...spec, selection }));
    return true;
  };
}

/**
 * toggleTask
 *
 * Args:    the editor's state and dispatch, as any command
 * Returns: true
 * Purpose: Ctrl+Enter: each line's box ticked or unticked; a line without one gets one
 */
export const toggleTask: StateCommand = ({ state, dispatch }) => {
  const lines = linesOf(state);
  if (lines.length === 0) {
    lines.push(state.doc.lineAt(state.selection.main.head));
  }
  const changes = lines.map((line) => {
    const box = /^(\s*[-*+]\s+)\[([ xX])\]/.exec(line.text);
    if (box) {
      const at = line.from + (box[1]?.length ?? 0) + 1;
      return { from: at, to: at + 1, insert: box[2] === ' ' ? 'x' : ' ' };
    }
    const item = /^(\s*)([-*+]\s+|\d+[.)]\s+)?/.exec(line.text);
    const indent = item?.[1] ?? '';
    const mark = item?.[2] ?? '';
    return {
      from: line.from + indent.length,
      to: line.from + indent.length + mark.length,
      insert: '- [ ] ',
    };
  });
  dispatch(state.update({ changes, userEvent: 'input' }));
  return true;
};

const URL = /^(https?:\/\/|mailto:)\S+$/;

/**
 * pasteLink
 *
 * Args:    state: the editor's state; pasted: the clipboard's plain text
 * Returns: the transaction making the selected words a link to the URL pasted; null for anything
 *          else (no words selected, several lines, a link already, not a URL)
 * Purpose: a URL pasted on words links them, as in Notion
 */
export function pasteLink(
  state: EditorState,
  pasted: string,
): ReturnType<EditorState['update']> | null {
  const url = pasted.trim();
  const { ranges } = state.selection;
  if (!URL.test(url) || ranges.some((range) => range.empty)) {
    return null;
  }
  const texts = ranges.map((range) => state.sliceDoc(range.from, range.to));
  if (
    texts.some(
      (text) => text.includes('\n') || URL.test(text.trim()) || /^\[.*\]\(.*\)$/.test(text),
    )
  ) {
    return null;
  }
  return state.update(
    state.changeByRange((range) => {
      const insert = `[${state.sliceDoc(range.from, range.to)}](${url})`;
      return {
        changes: { from: range.from, to: range.to, insert },
        range: EditorSelection.cursor(range.from + insert.length),
      };
    }),
    { userEvent: 'input.paste' },
  );
}
