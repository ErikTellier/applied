// Code blocks of a note (docs/specs/notes.md, functionality 3): coloured by their language (```ts,
// ```sql, …, each language loaded when a block first uses it), with a button picking the language
// and one copying the code. A ```mermaid block is only code here: a note shows real whiteboards
// rather than diagrams written as text (the spec's Out of scope).
import { HighlightStyle, syntaxHighlighting, syntaxTree } from '@codemirror/language';
import { StateField, type EditorState, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { languageName, openLanguageMenu } from './code-language.js';
import { focusChanged } from './editor-focus.js';

// Classes of the code's tokens, coloured in notes.css; the Markdown's own marks are left to the
// live preview
const codeStyle = HighlightStyle.define([
  {
    tag: [tags.keyword, tags.modifier, tags.controlKeyword, tags.operatorKeyword],
    class: 'cm-tok-keyword',
  },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], class: 'cm-tok-string' },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], class: 'cm-tok-comment' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], class: 'cm-tok-literal' },
  { tag: [tags.typeName, tags.className, tags.namespace], class: 'cm-tok-type' },
  {
    tag: [tags.function(tags.variableName), tags.function(tags.propertyName)],
    class: 'cm-tok-function',
  },
  { tag: [tags.propertyName, tags.attributeName], class: 'cm-tok-property' },
  { tag: [tags.definition(tags.variableName)], class: 'cm-tok-definition' },
  { tag: [tags.meta, tags.annotation], class: 'cm-tok-meta' },
]);

export interface CodeBlock {
  from: number;
  to: number;
  // As written after the opening fence, lower case; empty for none
  language: string;
  // Between the fences
  code: string;
  // Where the code starts and ends, for the cursor
  codeFrom: number;
  codeTo: number;
}

/**
 * codeBlocks
 *
 * Args:    state: the editor's state
 * Returns: the fenced code blocks, in order, with their language (lower case, empty for none),
 *          their code and where it lies
 * Purpose: the blocks' bars, their language picker and their tests
 */
export function codeBlocks(state: EditorState): CodeBlock[] {
  const blocks: CodeBlock[] = [];
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name !== 'FencedCode') {
        return node.name === 'Document' ||
          node.name === 'Blockquote' ||
          node.name.endsWith('List') ||
          node.name === 'ListItem'
          ? undefined
          : false;
      }
      const info = node.node.getChild('CodeInfo');
      const text = node.node.getChild('CodeText');
      const first = state.doc.lineAt(node.from);
      const last = state.doc.lineAt(node.to);
      const closed = last.number > first.number && /^\s*(`{3,}|~{3,})\s*$/.test(last.text);
      const codeFrom = Math.min(first.to + 1, node.to);
      const codeTo = closed ? Math.max(codeFrom, last.from - 1) : node.to;
      blocks.push({
        from: node.from,
        to: node.to,
        language: info === null ? '' : state.sliceDoc(info.from, info.to).trim().toLowerCase(),
        code: text === null ? '' : state.sliceDoc(codeFrom, codeTo),
        codeFrom,
        codeTo,
      });
      return false;
    },
  });
  return blocks;
}

// The block's language, a button picking another, and a button copying its code, at the top
// right of the block
class CopyWidget extends WidgetType {
  readonly code: string;
  readonly language: string;

  constructor(code: string, language: string) {
    super();
    this.code = code;
    this.language = language;
  }

  override eq(other: CopyWidget): boolean {
    return other.code === this.code && other.language === this.language;
  }

  toDOM(view: EditorView): HTMLElement {
    const bar = document.createElement('span');
    bar.className = 'cm-code-bar';
    const language = document.createElement('button');
    language.type = 'button';
    language.className = this.language === '' ? 'cm-code-language none' : 'cm-code-language';
    language.textContent = languageName(this.language);
    language.title = 'Change the language';
    language.setAttribute('aria-label', `Language: ${languageName(this.language)}`);
    language.setAttribute('aria-haspopup', 'listbox');
    language.addEventListener('mousedown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      // The block whose first line ends where the bar stands
      openLanguageMenu(view, language, () => {
        const at = view.posAtDOM(bar);
        return (
          codeBlocks(view.state).find((block) => view.state.doc.lineAt(block.from).to === at) ??
          null
        );
      });
    });
    bar.append(language);
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'cm-code-copy';
    copy.textContent = 'Copy';
    copy.setAttribute('aria-label', 'Copy the code');
    copy.addEventListener('mousedown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      navigator.clipboard.writeText(this.code).then(
        () => {
          copy.textContent = 'Copied';
          window.setTimeout(() => {
            copy.textContent = 'Copy';
          }, 1500);
        },
        () => {
          copy.textContent = 'Not copied';
        },
      );
    });
    bar.append(copy);
    return bar;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

function decorations(state: EditorState): DecorationSet {
  const ranges: Range<Decoration>[] = codeBlocks(state).map((block) =>
    Decoration.widget({ widget: new CopyWidget(block.code, block.language), side: 1 }).range(
      state.doc.lineAt(block.from).to,
    ),
  );
  return Decoration.set(ranges, true);
}

// From the state, as the other blocks drawn in place are
const codeBlockField = StateField.define<DecorationSet>({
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
 * codeBlockExtensions
 *
 * Args:    none
 * Returns: the extension colouring the code's tokens and drawing each block's bar
 * Purpose: code blocks read as code
 */
export function codeBlockExtensions(): Extension {
  return [syntaxHighlighting(codeStyle), codeBlockField];
}
