// Callouts and toggles of a note (docs/specs/notes.md, functionality 3), written as GitHub and
// Obsidian do: a quote whose first line is "> [!TIP] Title". "-" or "+" after the type makes it
// fold ("-" folded, "+" open), saved in the text; [!TOGGLE] is a plain toggle, without colour.
// Their colours are the board's soft fills (notes.css).
import { syntaxTree } from '@codemirror/language';
import {
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Range,
} from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';

/** The callouts' types, as written in their marker, lower case. */
export const CALLOUT_TYPES = ['note', 'tip', 'important', 'warning', 'caution', 'toggle'] as const;
export type CalloutType = (typeof CALLOUT_TYPES)[number];

const LABELS: Record<CalloutType, string> = {
  note: 'Note',
  tip: 'Tip',
  important: 'Important',
  warning: 'Warning',
  caution: 'Caution',
  toggle: '',
};

const ICONS: Record<CalloutType, string> = {
  note: 'ℹ️',
  tip: '💡',
  important: '📌',
  warning: '⚠️',
  caution: '⛔',
  toggle: '',
};

export interface Callout {
  from: number;
  to: number;
  // An unknown type reads as a note
  type: CalloutType;
  // "-" folded, "+" open, null for a callout that does not fold
  fold: '-' | '+' | null;
  // "> [!TIP]-", and the space after it: drawn as the callout's head off the cursor
  markerFrom: number;
  markerTo: number;
  // Where the fold sign is, to flip it
  foldAt: number | null;
  // The end of the first line: what follows is the body
  headTo: number;
}

const HEAD = /^(\s*>\s*)\[!(\w+)\]([+-])?( ?)/;

/**
 * calloutsOf
 *
 * Args:    state: the editor's state
 * Returns: the callouts of the note, in order: their type (an unknown one read as a note), their
 *          fold, where their marker, fold sign and first line lie
 * Purpose: the callouts drawn and folded
 */
export function calloutsOf(state: EditorState): Callout[] {
  const callouts: Callout[] = [];
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name !== 'Blockquote') {
        return node.name === 'Document' || node.name.endsWith('List') || node.name === 'ListItem'
          ? undefined
          : false;
      }
      const line = state.doc.lineAt(node.from);
      const head = HEAD.exec(line.text);
      if (head === null) {
        return false;
      }
      const lead = head[1]?.length ?? 0;
      const name = (head[2] ?? '').toLowerCase();
      const fold = head[3] === '-' || head[3] === '+' ? head[3] : null;
      callouts.push({
        from: node.from,
        to: node.to,
        type: (CALLOUT_TYPES as readonly string[]).includes(name) ? (name as CalloutType) : 'note',
        fold,
        markerFrom: line.from + lead,
        markerTo: line.from + head[0].length,
        foldAt: fold === null ? null : line.from + lead + 3 + name.length,
        headTo: line.to,
      });
      return false;
    },
  });
  return callouts;
}

// The callout's head in place of "> [!TIP]-": a chevron when it folds, its icon and kind
class HeadWidget extends WidgetType {
  readonly type: CalloutType;
  readonly fold: '-' | '+' | null;
  readonly titled: boolean;

  constructor(type: CalloutType, fold: '-' | '+' | null, titled: boolean) {
    super();
    this.type = type;
    this.fold = fold;
    this.titled = titled;
  }

  override eq(other: HeadWidget): boolean {
    return other.type === this.type && other.fold === this.fold && other.titled === this.titled;
  }

  toDOM(view: EditorView): HTMLElement {
    const head = document.createElement('span');
    head.className = 'cm-callout-head';
    if (this.fold !== null) {
      const chevron = document.createElement('span');
      chevron.className = this.fold === '-' ? 'cm-callout-chevron' : 'cm-callout-chevron open';
      chevron.setAttribute('role', 'button');
      chevron.setAttribute('aria-expanded', String(this.fold === '+'));
      chevron.setAttribute('aria-label', this.fold === '-' ? 'Unfold' : 'Fold');
      chevron.textContent = '▸';
      chevron.addEventListener('mousedown', (event) => {
        event.preventDefault();
        // Its line: the hidden "> " before it may take the position
        const line = view.state.doc.lineAt(view.posAtDOM(head)).number;
        const callout = calloutsOf(view.state).find(
          (item) => view.state.doc.lineAt(item.from).number === line,
        );
        if (callout === undefined || callout.foldAt === null) {
          return;
        }
        const folding = callout.fold === '+';
        const { head: cursor } = view.state.selection.main;
        // Folded with the cursor in its body: the cursor goes to the end of the title
        const out = folding && cursor > callout.headTo && cursor <= callout.to;
        view.dispatch({
          changes: { from: callout.foldAt, to: callout.foldAt + 1, insert: folding ? '-' : '+' },
          ...(out ? { selection: { anchor: callout.headTo } } : {}),
          userEvent: 'input',
        });
      });
      head.append(chevron);
    }
    if (this.type !== 'toggle') {
      const icon = document.createElement('span');
      icon.className = 'cm-callout-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = ICONS[this.type];
      head.append(icon);
      // The kind as a title when none is written
      if (!this.titled) {
        const label = document.createElement('span');
        label.className = 'cm-callout-label';
        label.textContent = LABELS[this.type];
        head.append(label);
      }
    }
    return head;
  }

  // The chevron handles its own clicks; the editor leaves the head alone
  override ignoreEvent(): boolean {
    return true;
  }
}

// The editor has the focus: only then does the cursor show what it is on as written
const setFocused = StateEffect.define<boolean>();

const focused = StateField.define<boolean>({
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

function decorations(state: EditorState): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  const { ranges: selection } = state.selection;
  const hasFocus = state.field(focused, false) ?? false;
  const touches = (from: number, to: number): boolean =>
    hasFocus && selection.some((range) => range.to >= from && range.from <= to);
  for (const callout of calloutsOf(state)) {
    const first = state.doc.lineAt(callout.from).number;
    const last = state.doc.lineAt(callout.to).number;
    const folded = callout.fold === '-' && !touches(callout.headTo + 1, callout.to);
    for (let number = first; number <= (folded ? first : last); number += 1) {
      const classes = [`cm-callout cm-callout-${callout.type}`];
      if (number === first) {
        classes.push('cm-callout-first');
      }
      if (number === last || folded) {
        classes.push('cm-callout-last');
      }
      ranges.push(Decoration.line({ class: classes.join(' ') }).range(state.doc.line(number).from));
    }
    if (!touches(callout.from, callout.headTo)) {
      const titled = state.sliceDoc(callout.markerTo, callout.headTo).trim() !== '';
      ranges.push(
        Decoration.replace({
          widget: new HeadWidget(callout.type, callout.fold, titled),
        }).range(callout.markerFrom, callout.markerTo),
      );
    }
    // Folded: the body out of sight, unless the cursor is in it
    if (folded && callout.to > callout.headTo) {
      ranges.push(Decoration.replace({}).range(callout.headTo, callout.to));
    }
  }
  return Decoration.set(ranges, true);
}

// From the state: the body of a folded callout spans lines, which a plugin cannot hide
const calloutField = StateField.define<DecorationSet>({
  create: decorations,
  update(value, transaction) {
    return transaction.docChanged ||
      transaction.selection !== undefined ||
      transaction.effects.some((effect) => effect.is(setFocused)) ||
      syntaxTree(transaction.startState) !== syntaxTree(transaction.state)
      ? decorations(transaction.state)
      : value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/**
 * callouts
 *
 * Args:    none
 * Returns: the extension drawing the callouts: their lines tinted, their head in place of ">
 *          [!TIP]" off the cursor, a folded one's body hidden
 * Purpose: callouts read as boxes, as in Notion
 */
export function callouts(): Extension {
  return [
    focused,
    EditorView.focusChangeEffect.of((_state, focusing) => setFocused.of(focusing)),
    calloutField,
  ];
}
