// Formulas in a note's text (docs/specs/notes.md, functionality 3), drawn by KaTeX off the
// cursor: "$x^2$" in a line, and "$$ … $$" as a block of its own (on one line or several). "$5 and
// $10" stays text: the dollars of a formula hold it tight, with no space inside them.
import { StateField, type EditorState, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type Katex from 'katex';
import { editingBlock, focusChanged } from './editor-focus.js';
import { inCode } from './slash.js';

export interface MathSpan {
  from: number;
  to: number;
  tex: string;
}

// "$…$": no space just inside, no dollar or word right outside, no digit after it
export const INLINE_MATH = /(?<![\\$\w])\$(?=[^\s$])((?:\\.|[^$\n\\])+?)(?<=[^\s\\])\$(?![\w$])/g;

// In a link or an image, drawn as the link it is
function inLink(tree: ReturnType<typeof syntaxTree>, pos: number): boolean {
  for (let node = tree.resolveInner(pos, 1); ; node = node.parent) {
    if (node.name === 'Link' || node.name === 'Image' || node.name === 'Autolink') {
      return true;
    }
    if (node.parent === null) {
      return false;
    }
  }
}

// A tree that reaches pos when it can: syntaxTree alone may stop short of it (a state only parses
// so far when it is made, and the rest comes later), and a fence it has not reached yet would
// pass for text
function treeUpTo(state: EditorState, pos: number): ReturnType<typeof syntaxTree> {
  return ensureSyntaxTree(state, pos, 50) ?? syntaxTree(state);
}

/**
 * mathBlocks
 *
 * Args:    state: the editor's state
 * Returns: the blocks "$$ … $$", from a line starting with $$ to the first line ending with it, out
 *          of code
 * Purpose: the blocks drawn in place and the lines inline formulas leave alone
 */
export function mathBlocks(state: EditorState): MathSpan[] {
  const blocks: MathSpan[] = [];
  const { doc } = state;
  // Asked for once, the first time it is needed: parsing to each "$$" in turn starts over each
  // time, too much on a long page full of them
  let tree: ReturnType<typeof syntaxTree> | null = null;
  for (let number = 1; number <= doc.lines; number += 1) {
    const line = doc.line(number);
    const text = line.text.trim();
    if (
      !text.startsWith('$$') ||
      inCode(state, line.from + line.text.indexOf('$$'), (tree ??= treeUpTo(state, doc.length)))
    ) {
      continue;
    }
    // On one line: "$$ x $$"
    if (text.length > 4 && text.endsWith('$$')) {
      blocks.push({ from: line.from, to: line.to, tex: text.slice(2, -2).trim() });
      continue;
    }
    for (let last = number + 1; last <= doc.lines; last += 1) {
      const end = doc.line(last);
      if (end.text.trim().endsWith('$$')) {
        const inner = doc.sliceString(line.from, end.to).trim();
        blocks.push({ from: line.from, to: end.to, tex: inner.slice(2, -2).trim() });
        number = last;
        break;
      }
    }
  }
  return blocks;
}

/**
 * inlineMath
 *
 * Args:    state: the editor's state; from, to: the range looked at; blocks: the math blocks (found
 *          when not given)
 * Returns: the inline formulas of its lines, out of code, links and blocks
 * Purpose: the formulas the live preview draws
 */
export function inlineMath(
  state: EditorState,
  from = 0,
  to = state.doc.length,
  blocks: readonly MathSpan[] = mathBlocks(state),
): MathSpan[] {
  const found: MathSpan[] = [];
  const first = state.doc.lineAt(from).number;
  const last = state.doc.lineAt(to).number;
  const tree = treeUpTo(state, state.doc.line(last).to);
  for (let number = first; number <= last; number += 1) {
    const line = state.doc.line(number);
    if (blocks.some((block) => block.from <= line.from && line.to <= block.to)) {
      continue;
    }
    for (const match of line.text.matchAll(INLINE_MATH)) {
      const start = line.from + match.index;
      if (!inCode(state, start + 1, tree) && !inLink(tree, start + 1)) {
        found.push({ from: start, to: start + match[0].length, tex: match[1] ?? '' });
      }
    }
  }
  return found;
}

/**
 * drawnMathBlocks
 *
 * Args:    state: the editor's state
 * Returns: the math blocks to draw: those not empty nor being edited
 * Purpose: a block shows as written while the cursor is in it
 */
export function drawnMathBlocks(state: EditorState): MathSpan[] {
  return mathBlocks(state).filter(
    (block) => block.tex !== '' && !editingBlock(state, block.from, block.to),
  );
}

let loading: Promise<typeof Katex> | null = null;

// KaTeX is loaded the first time a note has a formula to draw; its styles come with the editor's
// (notes.css), so that a formula is never drawn unstyled
async function renderMath(element: HTMLElement, tex: string, block: boolean): Promise<void> {
  loading ??= import('katex').then((katex) => katex.default);
  const katex = await loading;
  katex.render(tex, element, { displayMode: block, throwOnError: false, output: 'htmlAndMathml' });
}

/**
 * MathWidget
 *
 * Args:    tex: the formula; block: whether it is a block of its own (display mode)
 * Returns: a widget drawing it with KaTeX; a click puts the cursor in it
 * Purpose: the formulas drawn in place
 */
export class MathWidget extends WidgetType {
  readonly tex: string;
  readonly block: boolean;

  constructor(tex: string, block: boolean) {
    super();
    this.tex = tex;
    this.block = block;
  }

  override eq(other: MathWidget): boolean {
    return other.tex === this.tex && other.block === this.block;
  }

  toDOM(view: EditorView): HTMLElement {
    const host = document.createElement(this.block ? 'div' : 'span');
    host.className = this.block ? 'cm-math cm-math-block' : 'cm-math';
    host.setAttribute('role', 'math');
    host.setAttribute('aria-label', this.tex);
    host.title = 'Click to edit the formula';
    host.textContent = this.tex;
    host.addEventListener('mousedown', (event) => {
      event.preventDefault();
      // Within the formula, after its opening dollars
      const at = view.posAtDOM(host) + (this.block ? 2 : 1);
      view.dispatch({ selection: { anchor: Math.min(at, view.state.doc.length) } });
      view.focus();
    });
    void renderMath(host, this.tex, this.block).catch(() => {
      host.classList.add('failed');
    });
    return host;
  }

  override get estimatedHeight(): number {
    return this.block ? 48 : -1;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

function decorations(state: EditorState): DecorationSet {
  const ranges: Range<Decoration>[] = drawnMathBlocks(state).map((block) =>
    Decoration.replace({ widget: new MathWidget(block.tex, true), block: true }).range(
      block.from,
      block.to,
    ),
  );
  return Decoration.set(ranges, true);
}

// Blocks in place of their lines come from the state, as CodeMirror asks
const mathBlockField = StateField.define<DecorationSet>({
  create: decorations,
  update(value, transaction) {
    return transaction.docChanged ||
      transaction.selection !== undefined ||
      focusChanged(transaction) ||
      syntaxTree(transaction.startState) !== syntaxTree(transaction.state)
      ? decorations(transaction.state)
      : value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/**
 * mathExtensions
 *
 * Args:    none
 * Returns: the extension drawing the math blocks in place of their lines
 * Purpose: the blocks come from the state, as CodeMirror asks of block decorations
 */
export function mathExtensions(): Extension {
  return mathBlockField;
}
