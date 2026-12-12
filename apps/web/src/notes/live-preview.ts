// The live preview of a note (docs/specs/notes.md, functionality 3): Markdown written in place.
// Headings, emphasis, links, lists and tasks look as they will read, their marks hidden; the lines
// holding the cursor show their marks, faint, to be edited. Page links show their page's current
// title, a line "![title](page:7)" the page's card (functionality 4), pictures, dates and formulas
// are drawn in place. Only the lines in view are decorated, so a long note types as fast as a
// short one.
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import {
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Range,
} from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { openDatePicker } from './date-picker.js';
import { dateLabel, daysFrom, inlineDates } from './dates.js';
import { imageKeys, imageParts, ImageWidget, isImageUrl, selectedImage } from './images.js';
import { inlineMath, MathWidget } from './math.js';
import { knownPages, linkOf, type LinkTarget, type PageKind } from './page-links.js';
import { markdownTables } from './tables.js';

type Tree = ReturnType<typeof syntaxTree>;
type SyntaxNode = Tree['topNode'];
type SyntaxNodeRef = Parameters<Parameters<Tree['iterate']>[0]['enter']>[0];

/** What a page's card in a note shows: its title, its kind, a whiteboard's thumbnail or a note's first lines. */
export interface PageCard {
  title: string;
  kind: PageKind;
  thumb?: string;
  excerpt?: string;
}

/** Where the editor reads the cards of the pages from: given by the note's page, it knows them. */
export type PageCards = (id: number) => PageCard | undefined;

/** Gives the editor the cards of the pages as they are now. */
export const setPageCards = StateEffect.define<PageCards>();

/** The cards of the pages as the editor last heard of them. */
export const pageCards = StateField.define<PageCards>({
  create: () => () => undefined,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setPageCards)) {
        return effect.value;
      }
    }
    return value;
  },
});

/** What the live preview draws over a stretch of the text. */
export type Preview =
  // A class on the whole line: headings, code blocks, quotes, tables
  | { kind: 'line'; from: number; className: string }
  // A class on a stretch of text: emphasis, inline code, links
  | { kind: 'mark'; from: number; to: number; className: string }
  | { kind: 'hide'; from: number; to: number }
  | { kind: 'bullet'; from: number; to: number }
  | { kind: 'task'; from: number; to: number; checked: boolean }
  | { kind: 'rule'; from: number; to: number }
  // A link to a page, drawn with the page's current title; text is the link's own
  | { kind: 'page'; from: number; to: number; id: number; text: string }
  // A page's card, "![title](page:7)": a whiteboard's thumbnail or a note's first lines
  | { kind: 'card'; from: number; to: number; id: number; text: string }
  // A formula written "$x^2$", drawn
  | { kind: 'math'; from: number; to: number; tex: string }
  // A date written "@2026-11-15", as a pill
  | { kind: 'date'; from: number; to: number; date: string }
  // An image shown in place (or the file being sent, as a note)
  | {
      kind: 'image';
      from: number;
      to: number;
      url: string;
      text: string;
      width: number | null;
      caption: string;
      selected: boolean;
    };

// Marks hidden off the cursor's lines, faint on them
const MARKS = new Set([
  'HeaderMark',
  'EmphasisMark',
  'StrikethroughMark',
  'HighlightMark',
  'LinkMark',
  'URL',
  'LinkTitle',
  'QuoteMark',
]);

const STYLES: Partial<Record<string, string>> = {
  Emphasis: 'cm-md-em',
  StrongEmphasis: 'cm-md-strong',
  Strikethrough: 'cm-md-strike',
  Highlight: 'cm-md-highlight',
  InlineCode: 'cm-md-code',
  Link: 'cm-md-link',
  Autolink: 'cm-md-link',
};

/**
 * previewOf
 *
 * Args:    state: the editor's state; active: the numbers of the lines shown as written; from, to:
 *          the range drawn; selected: where the image selected as a whole starts
 * Returns: what to draw over the range: line classes, marks, hidden marks, widgets
 * Purpose: the decorations of the live preview, tested without a view
 */
export function previewOf(
  state: EditorState,
  active: ReadonlySet<number>,
  from = 0,
  to = state.doc.length,
  // The image selected as a whole (its start), drawn with its tools
  selected: number | null = null,
): Preview[] {
  const { doc } = state;
  const out: Preview[] = [];
  const isActive = (pos: number): boolean => active.has(doc.lineAt(pos).number);
  // A class on every line of a block, within from..to
  const lines = (node: SyntaxNodeRef, className: string, ends = false): void => {
    const first = doc.lineAt(Math.max(node.from, from)).number;
    const last = doc.lineAt(Math.min(node.to, to)).number;
    const top = doc.lineAt(node.from).number;
    const bottom = doc.lineAt(node.to).number;
    for (let number = first; number <= last; number += 1) {
      const line = doc.line(number);
      out.push({ kind: 'line', from: line.from, className });
      if (ends && number === top) {
        out.push({ kind: 'line', from: line.from, className: `${className}-start` });
      }
      if (ends && number === bottom) {
        out.push({ kind: 'line', from: line.from, className: `${className}-end` });
      }
    }
  };
  // The mark, and the space after it when there is one
  const withSpace = (node: SyntaxNodeRef): number =>
    doc.sliceString(node.to, node.to + 1) === ' ' ? node.to + 1 : node.to;

  syntaxTree(state).iterate({
    from,
    to,
    enter(node) {
      const { name } = node;
      const heading = /^ATXHeading(\d)$/.exec(name);
      if (heading !== null) {
        out.push({
          kind: 'line',
          from: doc.lineAt(node.from).from,
          className: `cm-md-h${heading[1] ?? '1'}`,
        });
        return;
      }
      // "[text]" alone (as in a callout's "[!TIP]") is no link: left as written
      if (
        name === 'Link' &&
        node.node.getChild('URL') === null &&
        node.node.getChild('LinkLabel') === null
      ) {
        return false;
      }
      const style = STYLES[name];
      if (style !== undefined) {
        out.push({ kind: 'mark', from: node.from, to: node.to, className: style });
      }
      switch (name) {
        case 'FencedCode':
          lines(node, 'cm-md-codeblock', true);
          return;
        case 'Blockquote':
          lines(node, 'cm-md-quote');
          return;
        case 'Table':
          lines(node, 'cm-md-table');
          return false;
        case 'CodeMark':
        case 'CodeInfo':
          if (node.node.parent?.name === 'FencedCode') {
            out.push({ kind: 'mark', from: node.from, to: node.to, className: 'cm-md-fence' });
          } else if (isActive(node.from)) {
            out.push({ kind: 'mark', from: node.from, to: node.to, className: 'cm-md-mark' });
          } else {
            out.push({ kind: 'hide', from: node.from, to: node.to });
          }
          return;
        case 'HorizontalRule':
          if (!isActive(node.from)) {
            out.push({ kind: 'rule', from: node.from, to: node.to });
          }
          return;
        case 'Link': {
          const link = isActive(node.from) ? null : linkParts(state, node);
          const id = link === null ? null : linkOf(link.url);
          if (link !== null && id !== null) {
            out.push({ kind: 'page', from: node.from, to: node.to, id, text: link.text });
          } else {
            linkPreview(node, isActive(node.from), out);
          }
          return false;
        }
        case 'Image': {
          const image = isActive(node.from) ? null : linkParts(state, node);
          const id = image === null ? null : linkOf(image.url);
          if (image !== null && id !== null) {
            out.push({ kind: 'card', from: node.from, to: node.to, id, text: image.text });
            return false;
          }
          const parts = image === null ? null : imageParts(state, node.node);
          if (parts !== null && isImageUrl(parts.url)) {
            out.push({
              kind: 'image',
              from: node.from,
              to: node.to,
              url: parts.url,
              text: parts.name,
              width: parts.width,
              caption: parts.caption,
              selected: node.from === selected,
            });
            return false;
          }
          return;
        }
        case 'ListMark':
          listMark(state, node, isActive(node.from), out);
          return;
        case 'Task':
          taskPreview(state, node, isActive(node.from), out);
          return;
        default:
      }
      // An address written bare in the text (not that of a link or an image) reads as a link
      if (
        name === 'URL' &&
        node.node.parent?.name !== 'Link' &&
        node.node.parent?.name !== 'Image'
      ) {
        out.push({ kind: 'mark', from: node.from, to: node.to, className: 'cm-md-link' });
        return;
      }
      if (MARKS.has(name)) {
        if (isActive(node.from)) {
          out.push({ kind: 'mark', from: node.from, to: node.to, className: 'cm-md-mark' });
        } else {
          const spaced = name === 'HeaderMark' || name === 'QuoteMark';
          out.push({ kind: 'hide', from: node.from, to: spaced ? withSpace(node) : node.to });
        }
      }
      return;
    },
  });
  for (const date of inlineDates(state, from, to)) {
    if (!isActive(date.from)) {
      out.push({ kind: 'date', ...date });
    }
  }
  for (const math of inlineMath(state, from, to)) {
    if (!isActive(math.from)) {
      out.push({ kind: 'math', ...math });
    }
  }
  return out;
}

// The text and URL of [text](url) or ![text](url)
function linkParts(state: EditorState, node: SyntaxNodeRef): { text: string; url: string } | null {
  const url = node.node.getChild('URL');
  const marks = node.node.getChildren('LinkMark');
  const open = marks[0];
  const close = marks[1];
  if (url === null || open === undefined || close === undefined) {
    return null;
  }
  return {
    text: state.doc.sliceString(open.to, close.from).replace(/\\(.)/g, '$1'),
    url: state.doc.sliceString(url.from, url.to),
  };
}

// [text](url): the text alone, as a link, off the cursor's lines
function linkPreview(node: SyntaxNodeRef, active: boolean, out: Preview[]): void {
  const marks: { from: number; to: number }[] = [];
  const cursor = node.node.cursor();
  if (cursor.firstChild()) {
    do {
      if (cursor.name === 'LinkMark' || cursor.name === 'URL' || cursor.name === 'LinkTitle') {
        marks.push({ from: cursor.from, to: cursor.to });
      }
    } while (cursor.nextSibling());
  }
  const open = marks[0];
  const close = marks[1];
  if (open === undefined || close === undefined) {
    return;
  }
  if (active) {
    for (const mark of marks) {
      out.push({ kind: 'mark', from: mark.from, to: mark.to, className: 'cm-md-mark' });
    }
    return;
  }
  out.push({ kind: 'hide', from: open.from, to: open.to });
  out.push({ kind: 'hide', from: close.from, to: node.to });
}

// "-" of a bullet list as a dot; the mark of a task item hidden, the box standing for it
function listMark(state: EditorState, node: SyntaxNodeRef, active: boolean, out: Preview[]): void {
  const item = node.node.parent;
  const isTask = item?.getChild('Task') !== null && item?.getChild('Task') !== undefined;
  if (active) {
    out.push({ kind: 'mark', from: node.from, to: node.to, className: 'cm-md-mark' });
    return;
  }
  if (isTask) {
    const end = state.doc.sliceString(node.to, node.to + 1) === ' ' ? node.to + 1 : node.to;
    out.push({ kind: 'hide', from: node.from, to: end });
  } else if (item?.parent?.name === 'BulletList') {
    out.push({ kind: 'bullet', from: node.from, to: node.to });
  }
}

function taskPreview(
  state: EditorState,
  node: SyntaxNodeRef,
  active: boolean,
  out: Preview[],
): void {
  const marker = node.node.getChild('TaskMarker');
  if (marker === null) {
    return;
  }
  const checked = /x/i.test(state.doc.sliceString(marker.from, marker.to));
  if (active) {
    out.push({ kind: 'mark', from: marker.from, to: marker.to, className: 'cm-md-mark' });
  } else {
    out.push({ kind: 'task', from: marker.from, to: marker.to, checked });
  }
  // The text after the box and its space
  const text = state.doc.sliceString(marker.to, marker.to + 1) === ' ' ? marker.to + 1 : marker.to;
  if (checked && text < node.to) {
    out.push({ kind: 'mark', from: text, to: node.to, className: 'cm-md-done' });
  }
}

class BulletWidget extends WidgetType {
  override eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const dot = document.createElement('span');
    dot.className = 'cm-md-bullet';
    dot.textContent = '•';
    return dot;
  }
}

class RuleWidget extends WidgetType {
  override eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const rule = document.createElement('span');
    rule.className = 'cm-md-rule';
    return rule;
  }
}

// The box of a task: a click ticks it in the text
class TaskWidget extends WidgetType {
  readonly checked: boolean;

  constructor(checked: boolean) {
    super();
    this.checked = checked;
  }

  override eq(other: TaskWidget): boolean {
    return other.checked === this.checked;
  }

  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('span');
    box.className = this.checked ? 'cm-md-task checked' : 'cm-md-task';
    box.setAttribute('role', 'checkbox');
    box.setAttribute('aria-checked', String(this.checked));
    box.setAttribute('aria-label', 'Done');
    box.addEventListener('mousedown', (event) => {
      event.preventDefault();
      const pos = view.posAtDOM(box);
      // "[ ]" or "[x]": the middle character
      view.dispatch({ changes: { from: pos + 1, to: pos + 2, insert: this.checked ? ' ' : 'x' } });
    });
    return box;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

// A date as a pill: near days by name, today's and past ones set apart; a click opens a picker
// of another day
class DateWidget extends WidgetType {
  readonly date: string;
  readonly label: string;

  constructor(date: string) {
    super();
    this.date = date;
    this.label = dateLabel(date);
  }

  override eq(other: DateWidget): boolean {
    return other.date === this.date && other.label === this.label;
  }

  toDOM(view: EditorView): HTMLElement {
    const pill = document.createElement('button');
    pill.type = 'button';
    const days = daysFrom(this.date);
    pill.className = `cm-date${days === 0 ? ' today' : days < 0 ? ' past' : ''}`;
    pill.dataset['date'] = this.date;
    pill.title = this.date;
    pill.textContent = this.label;
    pill.setAttribute('aria-label', `Date: ${this.label}`);
    pill.setAttribute('aria-haspopup', 'dialog');
    pill.addEventListener('mousedown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      openDatePicker(view, pill, this.date);
    });
    return pill;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

// A link to a page: its icon and current title; a click opens it (see MarkdownEditor)
class PageLinkWidget extends WidgetType {
  readonly id: number;
  readonly text: string;
  readonly page: LinkTarget | undefined;

  constructor(id: number, text: string, page: LinkTarget | undefined) {
    super();
    this.id = id;
    this.text = text;
    this.page = page;
  }

  override eq(other: PageLinkWidget): boolean {
    return (
      other.id === this.id &&
      other.text === this.text &&
      other.page?.title === this.page?.title &&
      other.page?.kind === this.page?.kind
    );
  }

  toDOM(): HTMLElement {
    const { page } = this;
    const link = document.createElement('span');
    link.className = page === undefined ? 'cm-page-link missing' : 'cm-page-link';
    link.dataset['pageId'] = String(this.id);
    link.setAttribute('role', 'link');
    link.title = page === undefined ? 'This page no longer exists' : 'Open the page';
    const icon = document.createElement('span');
    icon.className = 'cm-page-link-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = page?.kind === 'whiteboard' ? '▦' : '↗';
    const label = document.createElement('span');
    label.textContent =
      page === undefined ? this.text : page.title === '' ? 'Untitled' : page.title;
    link.append(icon, label);
    return link;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

// A page's card in place of "![title](page:7)": a whiteboard's thumbnail and title, a note's
// title and first lines; a click opens the page (see MarkdownEditor)
class PageCardWidget extends WidgetType {
  readonly id: number;
  readonly text: string;
  readonly card: PageCard | undefined;

  constructor(id: number, text: string, card: PageCard | undefined) {
    super();
    this.id = id;
    this.text = text;
    this.card = card;
  }

  override eq(other: PageCardWidget): boolean {
    const a = this.card;
    const b = other.card;
    return (
      other.id === this.id &&
      other.text === this.text &&
      a?.title === b?.title &&
      a?.kind === b?.kind &&
      a?.thumb === b?.thumb &&
      a?.excerpt === b?.excerpt
    );
  }

  toDOM(): HTMLElement {
    const { card } = this;
    const host = document.createElement('span');
    host.className = `cm-page-card ${card === undefined ? 'missing' : card.kind}`;
    host.dataset['pageId'] = String(this.id);
    host.setAttribute('role', 'link');
    const title = card === undefined ? this.text : card.title === '' ? 'Untitled' : card.title;
    host.setAttribute('aria-label', card === undefined ? `${title} (missing)` : `Open ${title}`);
    host.title = card === undefined ? 'This page no longer exists' : 'Open the page';
    const face = document.createElement('span');
    face.className = 'cm-page-card-face';
    if (card?.kind === 'whiteboard' && card.thumb !== undefined && card.thumb !== '') {
      const image = document.createElement('img');
      image.src = card.thumb;
      image.alt = '';
      image.draggable = false;
      image.loading = 'lazy';
      face.append(image);
    } else if (card?.kind === 'note') {
      face.classList.add('excerpt');
      face.textContent = card.excerpt ?? '';
    } else {
      face.classList.add('empty');
    }
    const label = document.createElement('span');
    label.className = 'cm-page-card-title';
    label.textContent = title;
    host.append(face, label);
    return host;
  }

  override get estimatedHeight(): number {
    return 200;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

const bullet = Decoration.replace({ widget: new BulletWidget() });
const rule = Decoration.replace({ widget: new RuleWidget() });
const hidden = Decoration.replace({});

function decorations(view: EditorView): DecorationSet {
  const { state } = view;
  const active = new Set<number>();
  // An image selected as a whole stays drawn, with its tools
  const selected = selectedImage(state);
  if (view.hasFocus && selected === null) {
    for (const range of state.selection.ranges) {
      const first = state.doc.lineAt(range.from).number;
      const last = state.doc.lineAt(range.to).number;
      for (let number = first; number <= last; number += 1) {
        active.add(number);
      }
    }
  }
  const pages = state.field(knownPages, false);
  const cards = state.field(pageCards, false);
  const ranges: Range<Decoration>[] = [];
  for (const visible of view.visibleRanges) {
    for (const item of previewOf(state, active, visible.from, visible.to, selected)) {
      switch (item.kind) {
        case 'line':
          ranges.push(Decoration.line({ class: item.className }).range(item.from));
          break;
        case 'mark':
          if (item.from < item.to) {
            ranges.push(Decoration.mark({ class: item.className }).range(item.from, item.to));
          }
          break;
        case 'hide':
          if (item.from < item.to) {
            ranges.push(hidden.range(item.from, item.to));
          }
          break;
        case 'bullet':
          ranges.push(bullet.range(item.from, item.to));
          break;
        case 'rule':
          ranges.push(rule.range(item.from, item.to));
          break;
        case 'task':
          ranges.push(
            Decoration.replace({ widget: new TaskWidget(item.checked) }).range(item.from, item.to),
          );
          break;
        case 'math':
          ranges.push(
            Decoration.replace({ widget: new MathWidget(item.tex, false) }).range(
              item.from,
              item.to,
            ),
          );
          break;
        case 'date':
          ranges.push(
            Decoration.replace({ widget: new DateWidget(item.date) }).range(item.from, item.to),
          );
          break;
        case 'image':
          ranges.push(
            Decoration.replace({
              widget: new ImageWidget(
                { name: item.text, url: item.url, width: item.width, caption: item.caption },
                item.selected,
              ),
            }).range(item.from, item.to),
          );
          break;
        case 'card':
          ranges.push(
            Decoration.replace({
              widget: new PageCardWidget(item.id, item.text, cards?.(item.id)),
            }).range(item.from, item.to),
          );
          break;
        case 'page':
          ranges.push(
            Decoration.replace({
              widget: new PageLinkWidget(item.id, item.text, pages?.get(item.id)),
            }).range(item.from, item.to),
          );
          break;
      }
    }
  }
  return Decoration.set(ranges, true);
}

const livePreviewPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = decorations(view);
    }

    update(update: ViewUpdate): void {
      if (
        update.docChanged ||
        update.viewportChanged ||
        update.selectionSet ||
        update.focusChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state) ||
        update.startState.field(knownPages, false) !== update.state.field(knownPages, false) ||
        update.startState.field(pageCards, false) !== update.state.field(pageCards, false)
      ) {
        this.decorations = decorations(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

// Ctrl+click on a link opens it in a new tab
const openLinks = EditorView.domEventHandlers({
  mousedown(event, view) {
    if (!(event.ctrlKey || event.metaKey)) {
      return false;
    }
    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
    if (pos === null) {
      return false;
    }
    let node: SyntaxNode | null = syntaxTree(view.state).resolveInner(pos, 1);
    while (node !== null && node.name !== 'Link' && node.name !== 'Autolink') {
      node = node.parent;
    }
    const url = node?.getChild('URL');
    if (url === null || url === undefined) {
      return false;
    }
    const href = view.state.doc.sliceString(url.from, url.to);
    if (!/^(https?:|mailto:)/i.test(href)) {
      return false;
    }
    event.preventDefault();
    window.open(href, '_blank', 'noopener');
    return true;
  },
});

/**
 * livePreview
 *
 * Args:    none
 * Returns: the extension of the live preview: the pages and cards known, the decorations,
 *          Ctrl+click on a web link, the images' keys and the tables
 * Purpose: a note reads as it will be read while it is written
 */
export function livePreview(): Extension {
  return [knownPages, pageCards, livePreviewPlugin, openLinks, imageKeys(), markdownTables()];
}

/** A heading of the note: its level, its text without its marks, where it starts. */
export interface Heading {
  level: number;
  text: string;
  // Where the heading starts
  from: number;
}

/**
 * headingsOf
 *
 * Args:    state: the editor's state
 * Returns: the note's headings in order, their marks left out
 * Purpose: an outline of the note
 */
export function headingsOf(state: EditorState): Heading[] {
  const tree = ensureSyntaxTree(state, state.doc.length, 100) ?? syntaxTree(state);
  const headings: Heading[] = [];
  tree.iterate({
    enter(node) {
      const heading = /^ATXHeading(\d)$/.exec(node.name);
      if (heading === null) {
        return node.name === 'Document' || node.name === 'Blockquote' ? undefined : false;
      }
      const text = state.doc
        .sliceString(node.from, node.to)
        .replace(/^#+\s*/, '')
        .replace(/\s+#+\s*$/, '')
        .trim();
      headings.push({ level: Number(heading[1]), text, from: node.from });
      return false;
    },
  });
  return headings;
}
