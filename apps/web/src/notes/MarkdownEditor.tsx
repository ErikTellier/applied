// The editor of a note (docs/specs/notes.md, functionality 3 to 5), taken over from workbench's
// notes: a CodeMirror 6 Markdown editor in live preview, with the "/" menu, the "[[" menu of the
// project's pages, the "@" menu of dates and the ":" menu of emoji, a gutter beside each line (a
// + adding a block, a handle moving it or opening its menu), a bar of marks over a selection, and
// pictures pasted, dropped or picked. It keeps its own text and undo; its owner hears each change
// (onChange) and drives it from the ribbon through NoteCommands (onReady). Ctrl+F is left to the
// project's search; the find bar of the note opens with Ctrl+H. Its styles and KaTeX's are
// imported here, so that they land in the editor's own chunk, loaded when a note first opens.
import type { NoteStroke } from '../api/notebook.js';
import { inkExtension, inkField, inkOf } from './ink.js';
import { inkView, setInkTool, type InkTool } from './ink-view.js';
import 'katex/dist/katex.min.css';
import './notes.css';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  redo,
  undo,
} from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { languages } from '@codemirror/language-data';
import {
  EditorState,
  Prec,
  type ChangeDesc,
  type ChangeSpec,
  type StateCommand,
  type TransactionSpec,
} from '@codemirror/state';
import { drawSelection, EditorView, keymap, placeholder } from '@codemirror/view';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { foundIn } from '@applied/contracts/fold';
import { blockPick, duplicatePicked, extendPick, movePicked, pickBlock } from './block-select.js';
import {
  BLOCK_KINDS,
  blockAt,
  blockCommand,
  deleteBlock,
  duplicateBlock,
  moveBlock,
  moveBlockTo,
  turnInto,
  type BlockKind,
  type TextBlock,
} from './blocks.js';
import { callouts } from './callouts.js';
import { codeBlockExtensions } from './code-blocks.js';
import { dateChoices, dateQueryAt, dayKey } from './dates.js';
import { trackFocus } from './editor-focus.js';
import { matchShortcodes } from './emoji-shortcodes.js';
import { findReplace } from './find-bar.js';
import { FORMATS, Highlight, isMarked, link, marksAt, wrap, type MarkKind } from './format.js';
import { selectedImage, uploadingMarkdown } from './images.js';
import { lineKindAt, pasteLink, setLineKind, toggleTask, type LineKind } from './line-kinds.js';
import { closeLinkBubble, editLink, linkBubble } from './link-bubble.js';
import { livePreview, setPageCards, type PageCard } from './live-preview.js';
import { mathExtensions } from './math.js';
import { PAGE_DRAG_TYPE } from '../board/notebook.js';
import {
  knownPages,
  linkMarkdown,
  linkQueryAt,
  matchPages,
  setKnownPages,
  type LinkTarget,
  type PageKind,
} from './page-links.js';
import { htmlToMarkdown, looksRich, tsvToMarkdown } from './paste.js';
import { inCode, matchBlocks, slashChanges, slashQueryAt, type SlashQuery } from './slash.js';
import { emojiQueryAt, typingReplacements } from './typing.js';

export type { MarkKind } from './format.js';
export type { PageCard } from './live-preview.js';
export type { PageKind } from './page-links.js';

/** The kinds of line the ribbon's tools of the text give. */
export type NoteLineKind = 'paragraph' | 'h1' | 'h2' | 'h3' | 'bullet' | 'numbered' | 'task';

/** The blocks the ribbon's Insert tab adds. */
export type NoteBlock =
  'table' | 'code' | 'math' | 'callout' | 'divider' | 'date' | 'image' | 'whiteboard' | 'pageLink';

/** What is under the cursor, for the ribbon's buttons to show pressed. */
export interface NoteActive {
  marks: ReadonlySet<MarkKind>;
  lineKind: NoteLineKind;
}

/** What the ribbon asks of the editor (docs/specs/notes.md, functionality 5). */
export interface NoteCommands {
  undo: () => void;
  redo: () => void;
  /** The blocks picked, else the block at the cursor, copied under them (as Ctrl+D). */
  duplicate: () => void;
  mark: (kind: MarkKind) => void;
  link: () => void;
  lineKind: (kind: NoteLineKind) => void;
  insert: (block: NoteBlock) => void;
  focus: () => void;
  /** Selects the first place the words are found (accents and case ignored) and scrolls to it. */
  reveal: (words: string) => boolean;
  active: () => NoteActive;
}

/** A page of the project, as the editor lists and links it. */
export interface NotePage {
  id: number;
  title: string;
  kind: PageKind;
}

export interface MarkdownEditorProps {
  /** The text the editor starts with; later changes of it are not read (the editor owns it). */
  text: string;
  /** The ink drawn over the text as saved (docs/specs/ribbon-unified.md); read when made. */
  ink?: readonly NoteStroke[];
  /** What a press does on the note: select, draw or erase, and the Pencil's settings. */
  inkTool?: InkTool | undefined;
  /** The text or its ink changed: both as they are now. */
  onChange: (text: string, ink: NoteStroke[]) => void;
  /** The commands of the editor once it is made, for the ribbon. */
  onReady?: (commands: NoteCommands) => void;
  /** What is under the cursor, each time it may have changed. */
  onActiveChange?: (active: NoteActive) => void;
  /** The project's pages: listed by "[[" and "![[", and the current titles of the links. */
  pages: readonly NotePage[];
  onOpenPage: (id: number) => void;
  /** A page's card as a line "![title](page:<id>)" shows it. */
  pageCard: (id: number) => PageCard | undefined;
  /** Sends a picture; gives the URL written in "![name](url)". */
  uploadImage: (file: File) => Promise<string>;
  placeholder?: string;
  /** Shown only: nothing changes the text; read when the editor is made. */
  readOnly?: boolean;
}

// The menus at the cursor, by what opens them: "[[", "/", "@" and ":"
type PopupKind = 'pages' | 'blocks' | 'dates' | 'emoji';

const POPUP_KINDS: readonly PopupKind[] = ['pages', 'blocks', 'dates', 'emoji'];

const POPUP_QUERIES: Record<
  PopupKind,
  (state: EditorState) => (SlashQuery & { embed?: boolean }) | null
> = {
  pages: linkQueryAt,
  blocks: slashQueryAt,
  dates: dateQueryAt,
  emoji: emojiQueryAt,
};

// Letters typed after its mark when a menu opens: none, but two after ":", common in text
const POPUP_OPENS_AT: Record<PopupKind, number> = { pages: 0, blocks: 0, dates: 0, emoji: 2 };

const POPUP_LABELS: Record<PopupKind, string> = {
  pages: 'Pages to link',
  blocks: 'Blocks',
  dates: 'Dates',
  emoji: 'Emoji',
};

// What a menu at the cursor offers: blocks after "/", pages after "[["
interface Choice {
  key: string;
  label: string;
  icon: ReactNode;
  pick: () => void;
}

// The line kinds as the ribbon names them, and as the editor does
const LINE_KINDS: Record<NoteLineKind, LineKind> = {
  paragraph: 'paragraph',
  h1: 'h1',
  h2: 'h2',
  h3: 'h3',
  bullet: 'bullet',
  numbered: 'numbered',
  task: 'todo',
};

// Enter on a quote line holding only its mark leaves the quote (or the callout), as on an empty
// list item; the editor's own Enter would add one more empty quote line
const leaveQuote: StateCommand = ({ state, dispatch }) => {
  const { main } = state.selection;
  const line = state.doc.lineAt(main.head);
  if (!main.empty || main.head !== line.to || !/^\s*>\s*$/.test(line.text)) {
    return false;
  }
  dispatch(
    state.update({
      changes: { from: line.from, to: line.to },
      selection: { anchor: line.from },
      userEvent: 'input',
    }),
  );
  return true;
};

const FORMAT_ICONS: Record<MarkKind, ReactElement> = {
  bold: <b>B</b>,
  italic: <i>I</i>,
  strike: <s>S</s>,
  highlight: <span className="note-format-highlight">H</span>,
  code: <span className="note-format-code">{'</>'}</span>,
};

// The kind of line a key turns the lines into, by where the key is (a French keyboard has no
// digits without Shift): Ctrl+Alt (or Ctrl+Shift) 1 to 3 for headings, 0 for text, Ctrl+Shift 7,
// 8 and 9 for a numbered list, a bulleted list and tasks. Ctrl+Alt is AltGr on Windows: a key
// that writes a character with it (# or ~ on a French keyboard) is left to write it
const DIGIT_KEYS: Partial<Record<string, LineKind>> = {
  Digit0: 'paragraph',
  Digit1: 'h1',
  Digit2: 'h2',
  Digit3: 'h3',
  Digit7: 'numbered',
  Digit8: 'bullet',
  Digit9: 'todo',
};

function lineKindKey(event: KeyboardEvent): LineKind | null {
  const kind = DIGIT_KEYS[event.code];
  if (kind === undefined || !(event.ctrlKey || event.metaKey)) {
    return null;
  }
  const heading = kind === 'paragraph' || kind.startsWith('h');
  if (event.shiftKey && !event.altKey) {
    return kind;
  }
  if (event.altKey && !event.shiftKey && heading) {
    // Written by AltGr: a character that is neither the digit nor the key's own
    const written = event.key.length === 1 && !/[0-9&é"'(àç_è-]/.test(event.key);
    return written ? null : kind;
  }
  return null;
}

// Markdown pasted where the cursor is: lines of their own (a list, a table) stay apart from the
// text around them, so that they read as blocks of their own
function pasteBlock(view: EditorView, text: string): void {
  const { state } = view;
  const { from, to } = state.selection.main;
  const line = state.doc.lineAt(from);
  let insert = text;
  if (text.includes('\n')) {
    const before = state.sliceDoc(line.from, from);
    const after = state.sliceDoc(to, state.doc.lineAt(to).to);
    const above = line.number > 1 ? state.doc.line(line.number - 1).text : '';
    if (before.trim() !== '') {
      insert = `\n\n${insert}`;
    } else if (above.trim() !== '') {
      insert = `\n${insert}`;
    }
    // The cursor after it on a line of its own, not left at the end of the block (in a table,
    // its grid would take it)
    insert = after.trim() !== '' ? `${insert}\n\n` : `${insert}\n`;
  }
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
    scrollIntoView: true,
    userEvent: 'input.paste',
  });
}

// The pictures among files pasted, dropped or picked: the only files a note takes
function picturesOf(files: Iterable<File>): File[] {
  return [...files].filter((file) => file.type.startsWith('image/'));
}

interface Block {
  label: string;
  // Other words "/" finds it by
  keywords: readonly string[];
  icon: ReactNode;
  text: string;
  caret?: number;
  // Asks for pictures to add there
  upload?: boolean;
  // Opens the menu that follows its text (the pages after "[[" or "![[")
  opens?: boolean;
  // Written where the "/" was, in the line, rather than on a line of its own
  inline?: boolean;
}

const TABLE = [
  '| Column | Column | Column |',
  '| --- | --- | --- |',
  '|  |  |  |',
  '|  |  |  |',
].join('\n');

// Blocks the + beside a line adds under it, "/" in the text, and the ribbon's Insert tab
const BLOCKS = {
  h1: { label: 'Heading 1', keywords: ['h1', 'title'], icon: 'H1', text: '# ' },
  h2: { label: 'Heading 2', keywords: ['h2', 'subtitle'], icon: 'H2', text: '## ' },
  h3: { label: 'Heading 3', keywords: ['h3'], icon: 'H3', text: '### ' },
  bullet: { label: 'Bulleted list', keywords: ['ul', 'bullet'], icon: '•', text: '- ' },
  numbered: { label: 'Numbered list', keywords: ['ol', 'ordered'], icon: '1.', text: '1. ' },
  task: {
    label: 'To-do list',
    keywords: ['todo', 'task', 'checkbox'],
    icon: '☐',
    text: '- [ ] ',
  },
  quote: { label: 'Quote', keywords: ['blockquote'], icon: '❝', text: '> ' },
  callout: {
    label: 'Callout',
    keywords: ['note', 'tip', 'warning', 'important', 'caution', 'info'],
    icon: '💡',
    text: '> [!TIP] ',
  },
  toggle: {
    label: 'Toggle',
    keywords: ['fold', 'collapse', 'details', 'expand'],
    icon: '▸',
    text: '> [!TOGGLE]+ ',
  },
  code: {
    label: 'Code block',
    keywords: ['pre', 'snippet'],
    icon: '</>',
    text: '```\n\n```',
    caret: 4,
  },
  math: {
    label: 'Formula',
    keywords: ['math', 'equation', 'latex', 'katex'],
    icon: '∑',
    text: '$$\n\n$$',
    caret: 3,
  },
  table: { label: 'Table', keywords: ['grid'], icon: '▦', text: TABLE, caret: 2 },
  divider: { label: 'Divider', keywords: ['hr', 'line', 'separator'], icon: '—', text: '---\n' },
  image: {
    label: 'Picture',
    keywords: ['image', 'photo', 'upload'],
    icon: '🖼',
    text: '',
    upload: true,
  },
  whiteboard: {
    label: 'Whiteboard',
    keywords: ['board', 'card', 'embed', 'drawing'],
    icon: '◫',
    text: '![[',
    opens: true,
  },
  pageLink: {
    label: 'Page link',
    keywords: ['link', 'page', 'mention'],
    icon: '↗',
    text: '[[',
    opens: true,
    inline: true,
  },
  date: {
    label: 'Date',
    keywords: ['today', 'day', 'when'],
    icon: '@',
    text: '@',
    opens: true,
    inline: true,
  },
} satisfies Record<string, Block>;

const BLOCK_LIST: readonly Block[] = Object.values(BLOCKS);

const KIND_ICONS: Record<BlockKind, string> = {
  paragraph: 'T',
  h1: 'H1',
  h2: 'H2',
  h3: 'H3',
  bullet: '•',
  numbered: '1.',
  todo: '☐',
  quote: '❝',
  code: '</>',
};

interface BlockAction {
  label: string;
  icon: ReactNode;
  make: (state: EditorState, pos: number) => TransactionSpec | null;
}

// The menu of a block's handle: move it, copy it, delete it, or turn it into another kind
const BLOCK_ACTIONS: readonly BlockAction[] = [
  { label: 'Duplicate', icon: '⧉', make: duplicateBlock },
  { label: 'Move up', icon: '↑', make: (state, pos) => moveBlock(state, pos, -1) },
  { label: 'Move down', icon: '↓', make: (state, pos) => moveBlock(state, pos, 1) },
  { label: 'Delete', icon: '✕', make: deleteBlock },
  ...BLOCK_KINDS.map(({ kind, label }) => ({
    label: `Turn into ${label.toLowerCase()}`,
    icon: KIND_ICONS[kind],
    make: (state: EditorState, pos: number) => turnInto(state, pos, kind),
  })),
];

// How long the + and the handle stay once the pointer left the text
const HIDE_DELAY_MS = 400;

const theme = EditorView.theme({
  '&': { fontSize: 'var(--text-lg)' },
  '&.cm-focused': { outline: 'none' },
  // The note's own font: CodeMirror's is monospace
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: 'inherit' },
  '.cm-content': {
    padding: '0',
    fontFamily: 'inherit',
    lineHeight: '1.65',
    caretColor: 'var(--color-accent)',
  },
  '.cm-line': { padding: '0' },
  '.cm-cursor': { borderLeftColor: 'var(--color-accent)', borderLeftWidth: '1.5px' },
  '.cm-placeholder': { color: 'var(--note-placeholder)' },
});

// The Markdown of a picture sent: its name, its brackets escaped
function pictureMarkdown(name: string, url: string): string {
  return `![${name.replace(/[[\]\\]/g, '\\$&')}](${url})`;
}

/**
 * MarkdownEditor
 *
 * Args:    the props above: the starting text, the change callback, the ribbon's hooks, the
 *          project's pages and their cards, the picture upload, a placeholder and read only
 * Returns: the note's editor, its gutter, its menus and its bar of marks
 * Purpose: the column of a note (docs/specs/notes.md, functionality 3 to 5); made once per note,
 *          the owner keying it by the page
 */
export function MarkdownEditor({
  text,
  ink = [],
  inkTool,
  onChange,
  onReady,
  onActiveChange,
  pages,
  onOpenPage,
  pageCard,
  uploadImage,
  placeholder: placeholderText = 'Type / for blocks',
  readOnly = false,
}: MarkdownEditorProps): ReactElement {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // Ctrl+Shift+V pressed: the paste to come is plain text
  const plainPaste = useRef(false);
  // Latest callbacks, read by the editor created once
  const callbacks = useRef({ onChange, onReady, onActiveChange, onOpenPage, uploadImage });
  useLayoutEffect(() => {
    callbacks.current = { onChange, onReady, onActiveChange, onOpenPage, uploadImage };
  });
  // The pages as last given, read by the menus
  const pagesRef = useRef(pages);
  useLayoutEffect(() => {
    pagesRef.current = pages;
  });
  // The menu at the cursor while open: what was typed after "/", "[[", "@" or ":", the choices it
  // leaves, the one Enter picks
  const [popup, setPopup] = useState<{
    kind: PopupKind;
    at: SlashQuery & { embed?: boolean };
    choices: Choice[];
    active: number;
  } | null>(null);
  const popupRef = useRef(popup);
  function showPopup(next: typeof popup): void {
    popupRef.current = next;
    setPopup(next);
  }
  // Read by the editor's update listener and keys, created once
  const handlers = useRef<{
    follow: (state: EditorState, typed: boolean, changes: ChangeDesc | null) => void;
    key: (key: string) => boolean;
    upload: (files: readonly File[], pos: number) => void;
    select: (view: EditorView) => void;
    dragging: () => boolean;
    dragOver: (view: EditorView, x: number, y: number) => void;
    dropBlock: (view: EditorView) => void;
  } | null>(null);
  const popupMenuRef = useRef<HTMLDivElement>(null);
  // The bar of marks over a selection: where the selection starts, the marks it holds
  const [bar, setBar] = useState<{ from: number; marked: ReadonlySet<MarkKind> } | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  // The line under the pointer, for the +: its top within the editor, and where it ends
  const [hover, setHover] = useState<{ top: number; lineFrom: number; lineEnd: number } | null>(
    null,
  );
  // Hiding the + and the handle once the pointer left, a moment later
  const hideTimer = useRef<number | null>(null);
  function cancelHide(): void {
    if (hideTimer.current !== null) {
      window.clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
  }
  useEffect(() => cancelHide, []);
  // Whether the + or the handle has its menu open, read by the delayed hiding
  const menusOpen = useRef(false);
  // The block menu of the handle beside a line, at that line's start
  const [actionsAt, setActionsAt] = useState<number | null>(null);
  // The block dragged by its handle, and where it would land
  const dragged = useRef<TextBlock | null>(null);
  const [dropAt, setDropAt] = useState<{
    top: number;
    target: TextBlock;
    side: 'before' | 'after';
  } | null>(null);
  const [menuAt, setMenuAt] = useState<number | null>(null);
  useLayoutEffect(() => {
    menusOpen.current = menuAt !== null || actionsAt !== null;
  });

  useEffect(() => {
    const host = hostRef.current;
    if (host === null) {
      return;
    }
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: text,
        extensions: [
          // Read only: no cursor, and no change of the text by any way (tasks, tables, pills…)
          readOnly
            ? [
                EditorState.readOnly.of(true),
                EditorView.editable.of(false),
                EditorState.transactionFilter.of((transaction) =>
                  transaction.docChanged ? [] : transaction,
                ),
              ]
            : [],
          history(),
          // The ink over the text, undone and redone with it
          inkExtension(ink),
          inkView(),
          // Several cursors (Alt+click, Ctrl+Alt+arrows), drawn by the editor
          EditorState.allowMultipleSelections.of(true),
          drawSelection(),
          EditorView.clickAddsSelectionRange.of((event) => event.altKey),
          blockPick,
          // Before the editor's own keys while a menu is open at the cursor
          Prec.highest(
            keymap.of(
              ['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].map((key) => ({
                key,
                run: () => handlers.current?.key(key) ?? false,
              })),
            ),
          ),
          Prec.highest(
            keymap.of([
              { key: 'Enter', run: leaveQuote },
              // Blocks picked whole with Escape, then grown with Shift and the arrows; a link's
              // bubble open is closed first
              { key: 'Escape', run: (target) => closeLinkBubble(target) || pickBlock(target) },
              { key: 'Shift-ArrowUp', run: extendPick(-1) },
              { key: 'Shift-ArrowDown', run: extendPick(1) },
              { key: 'Mod-Shift-ArrowUp', run: movePicked(-1) },
              { key: 'Mod-Shift-ArrowDown', run: movePicked(1) },
              { key: 'Alt-ArrowUp', run: movePicked(-1) },
              { key: 'Alt-ArrowDown', run: movePicked(1) },
              { key: 'Mod-d', run: duplicatePicked },
              // Blocks as wholes, as in Notion
              {
                key: 'Mod-Shift-ArrowUp',
                run: blockCommand((state, pos) => moveBlock(state, pos, -1)),
              },
              {
                key: 'Mod-Shift-ArrowDown',
                run: blockCommand((state, pos) => moveBlock(state, pos, 1)),
              },
              { key: 'Alt-ArrowUp', run: blockCommand((state, pos) => moveBlock(state, pos, -1)) },
              { key: 'Alt-ArrowDown', run: blockCommand((state, pos) => moveBlock(state, pos, 1)) },
              { key: 'Mod-d', run: blockCommand(duplicateBlock) },
              // The box of the line ticked
              { key: 'Mod-Enter', run: toggleTask },
              // Words selected made a link; with nothing selected, Ctrl+K is left to the page
              {
                key: 'Mod-k',
                run: (target) => (target.state.selection.main.empty ? false : link(target)),
              },
              // Pasted as plain text: the paste that follows is left to the browser
              {
                key: 'Mod-Shift-v',
                run: () => {
                  plainPaste.current = true;
                  // Gone if no paste follows (nothing to paste)
                  window.setTimeout(() => {
                    plainPaste.current = false;
                  }, 1000);
                  return false;
                },
              },
            ]),
          ),
          keymap.of([
            ...FORMATS.map((format) => ({ key: format.key, run: wrap(format.mark) })),
            indentWithTab,
            ...defaultKeymap,
            ...historyKeymap,
          ]),
          // Code blocks parsed in their own language, loaded when first used
          markdown({ base: markdownLanguage, codeLanguages: languages, extensions: [Highlight] }),
          livePreview(),
          codeBlockExtensions(),
          mathExtensions(),
          trackFocus(),
          callouts(),
          findReplace(),
          linkBubble(),
          typingReplacements(),
          EditorView.lineWrapping,
          placeholder(placeholderText),
          EditorView.contentAttributes.of({ 'aria-label': 'Note text' }),
          theme,
          EditorView.domEventHandlers({
            keydown(event, target) {
              const kind = lineKindKey(event);
              if (kind === null || target.state.readOnly) {
                return false;
              }
              event.preventDefault();
              return setLineKind(kind)(target);
            },
            // A click on a page's link or card opens the page
            mousedown(event) {
              const element = event.target instanceof Element ? event.target : null;
              const page = element?.closest<HTMLElement>('.cm-page-link, .cm-page-card');
              const id = page?.dataset['pageId'];
              if (
                event.button !== 0 ||
                id === undefined ||
                page?.classList.contains('missing') === true
              ) {
                return false;
              }
              event.preventDefault();
              callbacks.current.onOpenPage(Number(id));
              return true;
            },
            // Pictures pasted or dropped are sent, then shown where they landed
            paste(event, target) {
              const pictures = picturesOf(event.clipboardData?.files ?? []);
              if (pictures.length > 0) {
                event.preventDefault();
                handlers.current?.upload(pictures, target.state.selection.main.head);
                return true;
              }
              // Ctrl+Shift+V, or into code: the text as it is
              const plain = plainPaste.current;
              plainPaste.current = false;
              const data = event.clipboardData;
              if (
                plain ||
                data === null ||
                inCode(target.state, target.state.selection.main.from)
              ) {
                return false;
              }
              // A URL on words selected: the words become a link to it
              const linked = pasteLink(target.state, data.getData('text/plain'));
              if (linked !== null) {
                event.preventDefault();
                target.dispatch(linked);
                return true;
              }
              const html = data.getData('text/html');
              // Cells of a spreadsheet (which copies them as a table too), else formatted text
              const pasted = /<table/i.test(html)
                ? (tsvToMarkdown(data.getData('text/plain')) ?? htmlToMarkdown(html))
                : looksRich(html)
                  ? htmlToMarkdown(html)
                  : null;
              if (pasted === null || pasted === '') {
                return false;
              }
              event.preventDefault();
              pasteBlock(target, pasted);
              return true;
            },
            // A block dragged by its handle: where it would land shows as a line
            dragover(event, target) {
              const current = handlers.current;
              if (current?.dragging() !== true) {
                return false;
              }
              event.preventDefault();
              current.dragOver(target, event.clientX, event.clientY);
              return true;
            },
            drop(event, target) {
              if (handlers.current?.dragging() === true) {
                event.preventDefault();
                handlers.current.dropBlock(target);
                return true;
              }
              // A page of the lists: a link to it where it lands, as "[[" writes it
              // (docs/specs/ribbon-unified.md, item 12)
              const page = Number(event.dataTransfer?.getData(PAGE_DRAG_TYPE) ?? '');
              if (Number.isInteger(page) && page > 0) {
                event.preventDefault();
                const pos =
                  target.posAtCoords({ x: event.clientX, y: event.clientY }) ??
                  target.state.selection.main.head;
                const title = target.state.field(knownPages).get(page)?.title ?? '';
                // Apart from a word it would touch
                const before = pos > 0 ? target.state.sliceDoc(pos - 1, pos) : '';
                const link = `${/\S/.test(before) ? ' ' : ''}${linkMarkdown(page, title)}`;
                target.dispatch({
                  changes: { from: pos, insert: link },
                  selection: { anchor: pos + link.length },
                  userEvent: 'input.drop',
                });
                target.focus();
                return true;
              }
              const pictures = picturesOf(event.dataTransfer?.files ?? []);
              if (pictures.length === 0) {
                return false;
              }
              event.preventDefault();
              const pos = target.posAtCoords({ x: event.clientX, y: event.clientY });
              handlers.current?.upload(pictures, pos ?? target.state.selection.main.head);
              return true;
            },
          }),
          EditorView.updateListener.of((update) => {
            if (
              update.docChanged ||
              update.startState.field(inkField) !== update.state.field(inkField)
            ) {
              callbacks.current.onChange(update.state.doc.toString(), inkOf(update.state));
            }
            if (update.docChanged || update.selectionSet || update.focusChanged) {
              handlers.current?.select(update.view);
            }
            if (update.docChanged || update.selectionSet) {
              const typed = update.transactions.some((tr) => tr.isUserEvent('input.type'));
              handlers.current?.follow(update.state, typed, update.changes);
              callbacks.current.onActiveChange?.(activeOf(update.state));
            }
          }),
        ],
      }),
    });
    viewRef.current = view;
    callbacks.current.onReady?.(commandsOf(viewRef, () => handlers.current, fileRef));
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Created once per note: the owner gives each note its own editor
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The tool the ribbon chose, given to the ink: by its parts, as the owner makes it anew each
  // render
  const toolName = inkTool?.tool ?? 'select';
  const toolColor = inkTool?.color ?? 0;
  const toolWidth = inkTool?.width ?? 1;
  const toolKind = inkTool?.kind ?? 0;
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: setInkTool.of({
        tool: toolName,
        color: toolColor,
        width: toolWidth,
        kind: toolKind,
      }),
    });
  }, [toolName, toolColor, toolWidth, toolKind]);

  // The links drawn with the current titles of their pages, the cards with their pages' faces
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: [
        setKnownPages.of(new Map(pages.map((page) => [page.id, page]))),
        setPageCards.of(pageCard),
      ],
    });
  }, [pages, pageCard]);

  function trackPointer(clientX: number, clientY: number): void {
    const view = viewRef.current;
    const host = hostRef.current;
    if (view === null || host === null) {
      return;
    }
    if (menuAt !== null || actionsAt !== null) {
      // A menu stays with its line while open; one left without its gutter cannot be seen
      // (nor closed): it is closed, so that the gutter follows the pointer again
      if (hover !== null) {
        return;
      }
      setMenuAt(null);
      setActionsAt(null);
    }
    const pos = view.posAtCoords({ x: clientX, y: clientY }, false);
    const line = view.state.doc.lineAt(pos);
    const block = view.lineBlockAt(line.from);
    setHover({
      top: block.top + view.documentTop - host.getBoundingClientRect().top,
      lineFrom: line.from,
      lineEnd: line.to,
    });
  }

  // A change made from the handle's menu, on the block at that line
  function onBlock(make: (state: EditorState, pos: number) => TransactionSpec | null): void {
    const view = viewRef.current;
    if (view === null || actionsAt === null) {
      return;
    }
    const spec = make(view.state, actionsAt);
    setActionsAt(null);
    setHover(null);
    if (spec !== null) {
      view.dispatch(spec);
    }
    view.focus();
  }

  function dragOver(view: EditorView, x: number, y: number): void {
    const host = hostRef.current;
    const pos = view.posAtCoords({ x, y });
    if (host === null || pos === null) {
      return;
    }
    const target = blockAt(view.state, pos);
    const top = view.coordsAtPos(target.from)?.top ?? y;
    const bottom = view.coordsAtPos(target.to)?.bottom ?? y;
    const side = y < (top + bottom) / 2 ? 'before' : 'after';
    const box = host.getBoundingClientRect();
    setDropAt({ top: (side === 'before' ? top : bottom) - box.top, target, side });
  }

  function dropBlock(view: EditorView): void {
    const block = dragged.current;
    dragged.current = null;
    if (block !== null && dropAt !== null) {
      const spec = moveBlockTo(view.state, block, dropAt.target, dropAt.side);
      if (spec !== null) {
        view.dispatch(spec);
        view.focus();
      }
    }
    setDropAt(null);
  }

  // Opens a menu on a "/", "[[", "@" or ":" just typed, narrows it as letters follow, and closes it
  // once the cursor leaves what was typed or nothing matches. Where it was typed moves with the
  // text changed before it (a picture sent meanwhile replacing its stand-in)
  function followPopup(state: EditorState, typed: boolean, changes: ChangeDesc | null): void {
    const open = popupRef.current;
    const openFrom = open === null ? null : (changes?.mapPos(open.at.from) ?? open.at.from);
    const kind =
      open?.kind ??
      (!typed
        ? null
        : (POPUP_KINDS.find(
            (item) => POPUP_QUERIES[item](state)?.query.length === POPUP_OPENS_AT[item],
          ) ?? null));
    const at = kind === null ? null : POPUP_QUERIES[kind](state);
    const choices =
      kind === null ||
      at === null ||
      (openFrom === null ? at.query.length !== POPUP_OPENS_AT[kind] : at.from !== openFrom)
        ? []
        : choicesOf(kind, at);
    if (kind === null || at === null || choices.length === 0) {
      if (open !== null) {
        showPopup(null);
      }
      return;
    }
    showPopup({ kind, at, choices, active: open?.at.query === at.query ? open.active : 0 });
  }

  function choicesOf(kind: PopupKind, at: SlashQuery & { embed?: boolean }): Choice[] {
    switch (kind) {
      case 'pages':
        return pageChoices(at.query, at.embed === true);
      case 'dates':
        return dayChoices(at.query);
      case 'emoji':
        return emojiChoices(at.query);
      case 'blocks':
        return blockChoices(at.query);
    }
  }

  function blockChoices(query: string): Choice[] {
    return matchBlocks(BLOCK_LIST, query).map((block) => ({
      key: block.label,
      label: block.label,
      icon: block.icon,
      pick: () => {
        const view = viewRef.current;
        const open = popupRef.current;
        if (view === null || open === null) {
          return;
        }
        if (block.inline === true) {
          const to = open.at.from + 1 + open.at.query.length;
          replaceWith(
            [{ from: open.at.from, to, insert: block.text }],
            open.at.from + block.text.length,
          );
        } else {
          const { changes, anchor } = slashChanges(view.state, open.at, block.text, block.caret);
          replaceWith(changes, anchor);
        }
        if (block.upload === true) {
          fileRef.current?.click();
        }
        if (block.opens === true) {
          followPopup(view.state, true, null);
        }
      },
    }));
  }

  // The ":query" replaced by the emoji picked
  function emojiChoices(query: string): Choice[] {
    return matchShortcodes(query).map(({ code, emoji }) => ({
      key: code,
      label: `:${code}:`,
      icon: emoji,
      pick: () => {
        const open = popupRef.current;
        if (open !== null) {
          const to = open.at.from + 1 + open.at.query.length;
          replaceWith([{ from: open.at.from, to, insert: emoji }], open.at.from + emoji.length);
        }
      },
    }));
  }

  // The "@query" replaced by the day picked, written in full
  function dayChoices(query: string): Choice[] {
    return dateChoices(query).map((choice) => ({
      key: `${choice.label}-${choice.date}`,
      label: `${choice.label} · ${choice.date}`,
      icon: '@',
      pick: () => {
        const open = popupRef.current;
        if (open !== null) {
          const to = open.at.from + 1 + open.at.query.length;
          const insert = `@${choice.date}`;
          replaceWith([{ from: open.at.from, to, insert }], open.at.from + insert.length);
        }
      },
    }));
  }

  // Each picture stands in the text while it is sent, then its Markdown takes its place; one
  // that could not be sent leaves nothing
  function upload(files: readonly File[], pos: number): void {
    const view = viewRef.current;
    const send = callbacks.current.uploadImage;
    if (view === null || files.length === 0) {
      return;
    }
    const waiting = files.map((file) => uploadingMarkdown(file.name));
    const insert = waiting.join('\n');
    view.dispatch({
      changes: { from: pos, insert },
      selection: { anchor: pos + insert.length },
      scrollIntoView: true,
      userEvent: 'input.paste',
    });
    const swap = (stand: string, written: string): void => {
      const current = viewRef.current;
      const at = current?.state.doc.toString().indexOf(stand) ?? -1;
      if (current !== null && at >= 0) {
        current.dispatch({ changes: { from: at, to: at + stand.length, insert: written } });
      }
    };
    files.forEach((file, index) => {
      const stand = waiting[index] ?? '';
      send(file).then(
        (url) => {
          swap(stand, pictureMarkdown(file.name, url));
        },
        () => {
          swap(stand, '');
        },
      );
    });
  }

  // The pages a "[[query" names; after "![[", the whiteboards whose card to show. None named:
  // the menu says so rather than leave "![[" with nothing under it; picked, the hint takes the
  // "![[" away when the project has no whiteboard at all, and only closes the menu otherwise
  function pageChoices(query: string, embed: boolean): Choice[] {
    const all = embed
      ? pagesRef.current.filter((page) => page.kind === 'whiteboard')
      : pagesRef.current;
    const found = matchPages<LinkTarget>(all, query, 10);
    if (found.length === 0) {
      const none = all.length === 0;
      return [
        {
          key: 'none',
          label: none
            ? embed
              ? 'No whiteboard in this project yet'
              : 'No other page in this project yet'
            : embed
              ? 'No whiteboard of that name'
              : 'No page of that name',
          icon: embed ? '◫' : '¶',
          pick: () => {
            if (none) {
              dropTyped();
            } else {
              showPopup(null);
            }
          },
        },
      ];
    }
    return found.map((page) => ({
      key: String(page.id),
      label: page.title === '' ? 'Untitled' : page.title,
      icon: page.kind === 'whiteboard' ? '◫' : '¶',
      pick: () => {
        linkTo(page);
      },
    }));
  }

  // The "[[query" (or "![[query") typed taken away, the menu closed
  function dropTyped(): void {
    const at = popupRef.current?.at ?? null;
    if (at === null) {
      showPopup(null);
      return;
    }
    const typed = `${at.embed === true ? '!' : ''}[[${at.query}`;
    replaceWith([{ from: at.from, to: at.from + typed.length }], at.from);
  }

  // The "[[query" replaced by a link to the page picked ("![[query" by its card)
  function linkTo(page: LinkTarget): void {
    const view = viewRef.current;
    const at = popupRef.current?.at ?? null;
    if (view === null || at === null) {
      return;
    }
    const embed = at.embed === true;
    const typed = `${embed ? '!' : ''}[[${at.query}`;
    const written = linkMarkdown(page.id, page.title, embed);
    replaceWith(
      [{ from: at.from, to: at.from + typed.length, insert: written }],
      at.from + written.length,
    );
  }

  // What was typed after "/", "[[", "@" or ":" replaced, the cursor put at anchor
  function replaceWith(changes: ChangeSpec, anchor: number): void {
    const view = viewRef.current;
    if (view === null) {
      return;
    }
    showPopup(null);
    view.dispatch({ changes, selection: { anchor }, scrollIntoView: true, userEvent: 'input' });
    view.focus();
  }

  function popupKey(key: string): boolean {
    const open = popupRef.current;
    if (open === null) {
      return false;
    }
    if (key === 'Escape') {
      showPopup(null);
    } else if (key === 'ArrowDown' || key === 'ArrowUp') {
      const step = key === 'ArrowDown' ? 1 : -1;
      const count = open.choices.length;
      showPopup({ ...open, active: (open.active + step + count) % count });
    } else {
      open.choices[open.active]?.pick();
    }
    return true;
  }

  // The bar shows over a selection of text while the editor has the focus and no menu is open
  // (a selected picture has tools of its own)
  function followSelection(view: EditorView): void {
    const { main } = view.state.selection;
    if (
      !view.hasFocus ||
      main.empty ||
      popupRef.current !== null ||
      selectedImage(view.state) !== null
    ) {
      setBar(null);
      return;
    }
    setBar({
      from: main.from,
      marked: new Set(
        FORMATS.filter((format) => isMarked(view.state, format.mark)).map((format) => format.id),
      ),
    });
  }

  function runOnSelection(command: StateCommand): void {
    const view = viewRef.current;
    if (view !== null) {
      command(view);
      view.focus();
    }
  }

  useLayoutEffect(() => {
    handlers.current = {
      follow: followPopup,
      key: popupKey,
      upload,
      select: followSelection,
      dragging: () => dragged.current !== null,
      dragOver,
      dropBlock,
    };
  });

  // The bar over the selection's start, within the editor
  const barFrom = bar?.from ?? null;
  useLayoutEffect(() => {
    const view = viewRef.current;
    const host = hostRef.current?.parentElement;
    const element = barRef.current;
    const coords = barFrom === null || view === null ? null : view.coordsAtPos(barFrom);
    if (coords === null || host === null || host === undefined || element === null) {
      return;
    }
    const box = host.getBoundingClientRect();
    element.style.top = `${String(coords.top - box.top - element.offsetHeight - 6)}px`;
    element.style.left = `${String(Math.max(0, coords.left - box.left - 8))}px`;
  }, [barFrom]);

  // The menu under what was typed, within the editor
  const popupFrom = popup?.at.from ?? null;
  useLayoutEffect(() => {
    const view = viewRef.current;
    const host = hostRef.current?.parentElement;
    const menu = popupMenuRef.current;
    const coords = popupFrom === null || view === null ? null : view.coordsAtPos(popupFrom);
    if (coords === null || host === null || host === undefined || menu === null) {
      return;
    }
    const box = host.getBoundingClientRect();
    menu.style.top = `${String(coords.bottom - box.top + 4)}px`;
    menu.style.left = `${String(coords.left - box.left)}px`;
  }, [popupFrom]);

  // The block picked from the + beside a line, added under that line
  function addBlock(block: Block): void {
    const view = viewRef.current;
    if (view === null || menuAt === null) {
      return;
    }
    setMenuAt(null);
    insertBlockAt(view, block, menuAt, () => handlers.current, fileRef);
  }

  return (
    <div
      className="note-editor"
      onMouseMove={(event) => {
        cancelHide();
        trackPointer(event.clientX, event.clientY);
      }}
      // A moment before the + and the handle go: the pointer may be on its way to them
      onMouseLeave={() => {
        cancelHide();
        hideTimer.current = window.setTimeout(() => {
          // As things are when it fires: a menu opened meanwhile keeps the gutter
          if (!menusOpen.current) {
            setHover(null);
          }
        }, HIDE_DELAY_MS);
      }}
    >
      {hover !== null && !readOnly && (
        <div className="note-gutter" style={{ top: hover.top }}>
          <button
            type="button"
            className="note-add-block note-block-handle"
            aria-label="Block actions"
            aria-expanded={actionsAt !== null}
            title="Click for the block's actions, drag to move it"
            // No preventDefault on mousedown here: it would keep the drag from starting
            draggable
            onClick={() => {
              setMenuAt(null);
              setActionsAt(actionsAt === null ? hover.lineFrom : null);
            }}
            onDragStart={(event) => {
              const view = viewRef.current;
              if (view === null) {
                return;
              }
              dragged.current = blockAt(view.state, hover.lineFrom);
              setActionsAt(null);
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('text/plain', '');
            }}
            onDragEnd={() => {
              dragged.current = null;
              setDropAt(null);
            }}
          >
            <span aria-hidden="true">⋮⋮</span>
          </button>
          <button
            type="button"
            className="note-add-block"
            aria-label="Add a block"
            aria-expanded={menuAt !== null}
            onMouseDown={(event) => {
              event.preventDefault();
            }}
            onClick={() => {
              setMenuAt(menuAt === null ? hover.lineEnd : null);
            }}
          >
            <span aria-hidden="true">+</span>
          </button>
          {actionsAt !== null && (
            <BlockMenu
              label="Block actions"
              items={BLOCK_ACTIONS}
              onPick={(action) => {
                onBlock(action.make);
              }}
              onClose={() => {
                setActionsAt(null);
                setHover(null);
              }}
            />
          )}
          {menuAt !== null && (
            <BlockMenu
              label="Blocks"
              items={BLOCK_LIST}
              onPick={addBlock}
              onClose={() => {
                setMenuAt(null);
                setHover(null);
              }}
            />
          )}
        </div>
      )}
      <div ref={hostRef} />
      {dropAt !== null && (
        <div className="note-drop-line" style={{ top: dropAt.top }} aria-hidden="true" />
      )}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        className="note-file-input"
        aria-label="Pictures to add"
        onChange={(event) => {
          const view = viewRef.current;
          const files = picturesOf(event.target.files ?? []);
          event.target.value = '';
          if (view !== null) {
            upload(files, view.state.selection.main.head);
            view.focus();
          }
        }}
      />
      {bar !== null && popup === null && !readOnly && (
        <div
          ref={barRef}
          className="note-format-bar"
          role="toolbar"
          aria-label="Formatting"
          // The selection stays
          onMouseDown={(event) => {
            event.preventDefault();
          }}
        >
          {FORMATS.map((format) => (
            <button
              key={format.id}
              type="button"
              className="note-format-button"
              aria-label={format.label}
              aria-pressed={bar.marked.has(format.id)}
              title={`${format.label} (${format.shortcut})`}
              onClick={() => {
                runOnSelection(wrap(format.mark));
              }}
            >
              {FORMAT_ICONS[format.id]}
            </button>
          ))}
          <span className="note-format-gap" aria-hidden="true" />
          <button
            type="button"
            className="note-format-button"
            aria-label="Link"
            title="Link (Ctrl+K)"
            onClick={() => {
              runOnSelection(link);
              if (viewRef.current !== null) {
                editLink(viewRef.current);
              }
            }}
          >
            <span aria-hidden="true">🔗</span>
          </button>
        </div>
      )}
      {popup !== null && (
        <div
          className="note-block-menu"
          role="menu"
          aria-label={POPUP_LABELS[popup.kind]}
          ref={popupMenuRef}
          // The text keeps the focus, to go on typing
          onMouseDown={(event) => {
            event.preventDefault();
          }}
        >
          <BlockList
            blocks={popup.choices}
            active={popup.active}
            onActive={(active) => {
              showPopup({ ...popup, active });
            }}
            onPick={(choice) => {
              choice.pick();
            }}
          />
        </div>
      )}
    </div>
  );
}

export default MarkdownEditor;

// What the ribbon's buttons show pressed: the marks and the kind of line at the cursor
function activeOf(state: EditorState): NoteActive {
  const kind = lineKindAt(state);
  return { marks: marksAt(state), lineKind: kind === 'todo' ? 'task' : kind };
}

// The handlers the editor's insertions reach: the menus' following, for a block that opens one
interface Followers {
  follow: (state: EditorState, typed: boolean, changes: ChangeDesc | null) => void;
}

// A block added under the line holding pos (an empty line takes it), a blank line kept between
// two quotes; a block written in the line goes at pos itself. A picture asks for its files, a link or a card opens its menu
function insertBlockAt(
  view: EditorView,
  block: Block,
  pos: number,
  followers: () => Followers | null,
  fileRef: { readonly current: HTMLInputElement | null },
): void {
  const line = view.state.doc.lineAt(pos);
  if (block.inline === true) {
    view.dispatch({
      changes: { from: pos, insert: block.text },
      selection: { anchor: pos + block.text.length },
      scrollIntoView: true,
      userEvent: 'input',
    });
  } else {
    const empty = line.text.trim() === '';
    const from = empty ? line.from : line.to;
    // A quote or a callout under another one keeps a blank line between them, or Markdown would
    // join them into one (as the "/" menu does)
    const above = empty
      ? line.number > 1
        ? view.state.doc.line(line.number - 1).text
        : ''
      : line.text;
    const gap = block.text.startsWith('>') && /^\s*>/.test(above) ? '\n' : '';
    const insert = empty ? gap + block.text : `\n${gap}${block.text}`;
    const start = (empty ? from : from + 1) + gap.length;
    view.dispatch({
      changes: { from, to: empty ? line.to : from, insert },
      selection: { anchor: start + (block.caret ?? block.text.length) },
      scrollIntoView: true,
      userEvent: 'input',
    });
  }
  view.focus();
  if (block.upload === true) {
    fileRef.current?.click();
  }
  if (block.opens === true) {
    followers()?.follow(view.state, true, null);
  }
}

// The commands the ribbon calls, on the editor as it is when each is called
function commandsOf(
  viewRef: { readonly current: EditorView | null },
  followers: () => Followers | null,
  fileRef: { readonly current: HTMLInputElement | null },
): NoteCommands {
  const run = (command: (view: EditorView) => unknown): void => {
    const view = viewRef.current;
    if (view !== null) {
      command(view);
      view.focus();
    }
  };
  const blocks: Record<NoteBlock, Block> = {
    table: BLOCKS.table,
    code: BLOCKS.code,
    math: BLOCKS.math,
    callout: BLOCKS.callout,
    divider: BLOCKS.divider,
    image: BLOCKS.image,
    whiteboard: BLOCKS.whiteboard,
    pageLink: BLOCKS.pageLink,
    // The ribbon writes today, read when it is called; "@" typed offers the other days
    date: BLOCKS.date,
  };
  return {
    undo: () => {
      run(undo);
    },
    redo: () => {
      run(redo);
    },
    duplicate: () => {
      run((view) => duplicatePicked(view) || blockCommand(duplicateBlock)(view));
    },
    mark: (kind) => {
      const format = FORMATS.find((item) => item.id === kind);
      if (format !== undefined) {
        run(wrap(format.mark));
      }
    },
    link: () => {
      run((view) => {
        link(view);
        editLink(view);
      });
    },
    lineKind: (kind) => {
      run(setLineKind(LINE_KINDS[kind]));
    },
    insert: (kind) => {
      const view = viewRef.current;
      if (view === null) {
        return;
      }
      const block =
        kind === 'date'
          ? { ...blocks.date, text: `@${dayKey(new Date())} `, opens: false }
          : blocks[kind];
      insertBlockAt(view, block, view.state.selection.main.head, followers, fileRef);
    },
    focus: () => {
      viewRef.current?.focus();
    },
    reveal: (words) => {
      const view = viewRef.current;
      const found = view === null ? undefined : foundIn(view.state.doc.toString(), words);
      if (view === null || found === undefined) {
        return false;
      }
      const [from, to] = found;
      view.dispatch({
        selection: { anchor: from, head: to },
        effects: EditorView.scrollIntoView(from, { y: 'center' }),
      });
      view.focus();
      return true;
    },
    active: () => {
      const view = viewRef.current;
      return view === null
        ? { marks: new Set<MarkKind>(), lineKind: 'paragraph' }
        : activeOf(view.state);
    },
  };
}

function BlockList<T extends { label: string; icon: ReactNode }>({
  blocks,
  active,
  onActive,
  onPick,
}: {
  blocks: readonly T[];
  active: number;
  onActive: (index: number) => void;
  onPick: (block: T) => void;
}): ReactElement {
  return (
    <>
      {blocks.map((block, index) => (
        <button
          key={`${String(index)}:${block.label}`}
          type="button"
          role="menuitem"
          className={index === active ? 'note-block active' : 'note-block'}
          onMouseEnter={() => {
            onActive(index);
          }}
          onClick={() => {
            onPick(block);
          }}
        >
          <span className="note-block-icon" aria-hidden="true">
            {block.icon}
          </span>
          {block.label}
        </button>
      ))}
    </>
  );
}

function BlockMenu<T extends { label: string; icon: ReactNode }>({
  label,
  items,
  onPick,
  onClose,
}: {
  label: string;
  items: readonly T[];
  onPick: (item: T) => void;
  onClose: () => void;
}): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    // The arrows work at once, the page staying where it is
    ref.current?.focus({ preventScroll: true });
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target instanceof Node ? event.target : null;
      if (ref.current?.parentElement?.contains(target) !== true) {
        onClose();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      className="note-block-menu"
      role="menu"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          const step = event.key === 'ArrowDown' ? 1 : -1;
          setActive((active + step + items.length) % items.length);
        } else if (event.key === 'Enter') {
          event.preventDefault();
          const item = items[active];
          if (item !== undefined) {
            onPick(item);
          }
        } else if (event.key === 'Escape') {
          onClose();
        }
      }}
    >
      <BlockList blocks={items} active={active} onActive={setActive} onPick={onPick} />
    </div>
  );
}
