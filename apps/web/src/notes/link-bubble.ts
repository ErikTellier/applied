// A note's web link edited without its Markdown (docs/specs/notes.md, functionality 3): with the
// cursor in "[text](url)", a bubble under it opens the link, copies it, changes its text and URL,
// or takes the link away (its text stays). Page links have no bubble: they open their page.
import { syntaxTree } from '@codemirror/language';
import { StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap, showTooltip, type Tooltip, type TooltipView } from '@codemirror/view';
import { linkOf } from './page-links.js';

export interface LinkAt {
  from: number;
  to: number;
  // The text as written between the brackets, and as read
  rawText: string;
  text: string;
  url: string;
}

type SyntaxNode = ReturnType<typeof syntaxTree>['topNode'];

/**
 * linkAt
 *
 * Args:    state: the editor's state; pos: a position of the text
 * Returns: the web link pos is in, with its text as written and as read and its URL; null out of a
 *          link or in a page link
 * Purpose: the link the bubble edits
 */
export function linkAt(state: EditorState, pos: number): LinkAt | null {
  const tree = syntaxTree(state);
  for (const side of [1, -1] as const) {
    let node: SyntaxNode | null = tree.resolveInner(pos, side);
    while (node !== null && node.name !== 'Link') {
      node = node.parent;
    }
    if (node === null || pos <= node.from || pos >= node.to) {
      continue;
    }
    const marks = node.getChildren('LinkMark');
    const open = marks[0];
    const close = marks[1];
    // "[text]" with no "(url)" is not a link to edit (a callout's "[!TIP]", a reference)
    if (open === undefined || close === undefined || marks[2] === undefined) {
      return null;
    }
    const urlNode = node.getChild('URL');
    const url = urlNode === null ? '' : state.sliceDoc(urlNode.from, urlNode.to);
    if (linkOf(url) !== null) {
      return null;
    }
    const rawText = state.sliceDoc(open.to, close.from);
    return {
      from: node.from,
      to: node.to,
      rawText,
      text: rawText.replace(/\\(.)/g, '$1'),
      url,
    };
  }
  return null;
}

/**
 * webLinkMarkdown
 *
 * Args:    text: the link's text; url: its URL
 * Returns: its Markdown, the text's brackets escaped and the URL's spaces and parentheses encoded
 *          so that it stays one link
 * Purpose: a link written back from the bubble's fields
 */
export function webLinkMarkdown(text: string, url: string): string {
  return `[${text.replace(/[\\[\]]/g, '\\$&')}](${linkUrl(url)})`;
}

function linkUrl(url: string): string {
  return url.trim().replace(/\s/g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29');
}

// Opened: the cursor came into a link, or the link was just made (then its fields are shown)
const editLinkEffect = StateEffect.define();
// Closed: Escape, or the focus gone elsewhere than the text and the bubble; the cursor moving opens it again
const hideLinkEffect = StateEffect.define();

interface Bubble {
  link: LinkAt | null;
  editing: boolean;
  hidden: boolean;
  tooltip: Tooltip | null;
}

function sameLink(a: LinkAt | null, b: LinkAt | null): boolean {
  return (
    a === b ||
    (a !== null &&
      b !== null &&
      a.from === b.from &&
      a.to === b.to &&
      a.rawText === b.rawText &&
      a.url === b.url)
  );
}

const bubbleField = StateField.define<Bubble>({
  create: () => ({ link: null, editing: false, hidden: false, tooltip: null }),
  update(value, tr) {
    let { editing, hidden } = value;
    for (const effect of tr.effects) {
      if (effect.is(editLinkEffect)) {
        editing = true;
        hidden = false;
      } else if (effect.is(hideLinkEffect)) {
        hidden = true;
      }
    }
    // The cursor moved: the bubble shows again, unless closed by the same move
    if (tr.selection !== undefined && !tr.effects.some((effect) => effect.is(hideLinkEffect))) {
      hidden = false;
    }
    const { main } = tr.state.selection;
    const found = main.empty ? linkAt(tr.state, main.head) : null;
    const link = sameLink(found, value.link) ? value.link : found;
    if (link !== value.link) {
      editing = editing && tr.effects.some((effect) => effect.is(editLinkEffect));
    }
    if (link === null) {
      editing = false;
    }
    if (link === value.link && editing === value.editing && hidden === value.hidden) {
      return value;
    }
    const tooltip =
      link === null || hidden
        ? null
        : link === value.link && editing === value.editing && value.tooltip !== null
          ? value.tooltip
          : linkTooltip(link, editing);
    return { link, editing, hidden, tooltip };
  },
  provide: (field) => showTooltip.from(field, (value) => value.tooltip),
});

function linkTooltip(link: LinkAt, editing: boolean): Tooltip {
  return {
    pos: link.from,
    above: false,
    create: (view) => new LinkBubble(view, link, editing),
  };
}

function button(label: string, text: string): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = 'cm-link-bubble-button';
  element.textContent = text;
  element.setAttribute('aria-label', label);
  element.title = label;
  return element;
}

function field(label: string, value: string, placeholder: string): HTMLInputElement {
  const input = document.createElement('input');
  input.className = 'cm-link-bubble-input';
  input.value = value;
  input.placeholder = placeholder;
  input.setAttribute('aria-label', label);
  return input;
}

// Opened in a new tab, if it is a link that can be
function opensAsWeb(url: string): boolean {
  return /^(https?:|mailto:)/i.test(url);
}

class LinkBubble implements TooltipView {
  readonly dom: HTMLElement;
  private readonly view: EditorView;
  private readonly link: LinkAt;
  private readonly first: HTMLElement | null = null;

  constructor(view: EditorView, link: LinkAt, editing: boolean) {
    this.view = view;
    this.link = link;
    this.dom = document.createElement('div');
    this.dom.className = 'cm-link-bubble';
    this.dom.setAttribute('role', 'dialog');
    this.dom.setAttribute('aria-label', 'Link');
    // Leaving the bubble for elsewhere than the text closes it
    this.dom.addEventListener('focusout', () => {
      closeIfLeft(view);
    });
    if (editing) {
      this.first = this.editor();
    } else {
      this.reader();
    }
  }

  mount(): void {
    if (this.first !== null) {
      this.first.focus();
    }
  }

  // The link as it reads: its URL (opened from there), copy, edit and remove
  private reader(): void {
    const { link, view } = this;
    const url = document.createElement(opensAsWeb(link.url) ? 'a' : 'span');
    url.className = 'cm-link-bubble-url';
    url.textContent = link.url === '' ? 'No URL' : link.url;
    url.title = link.url;
    if (url instanceof HTMLAnchorElement) {
      url.href = link.url;
      url.target = '_blank';
      url.rel = 'noopener noreferrer';
    }
    const copy = button('Copy the link', 'Copy');
    const edit = button('Edit the link', 'Edit');
    const remove = button('Remove the link', 'Remove');
    // Clicks keep the cursor in the text
    this.dom.addEventListener('mousedown', (event) => {
      if (event.target instanceof HTMLButtonElement) {
        event.preventDefault();
      }
    });
    copy.addEventListener('click', () => {
      void navigator.clipboard.writeText(link.url).then(() => {
        copy.textContent = 'Copied';
      });
    });
    edit.addEventListener('click', () => {
      view.dispatch({ effects: editLinkEffect.of(null) });
    });
    remove.addEventListener('click', () => {
      unlink(view, link);
    });
    this.dom.append(url, copy, edit, remove);
  }

  // The link's text and URL in fields: Enter saves them, Escape leaves them as they were
  private editor(): HTMLElement {
    const { link, view } = this;
    const form = document.createElement('form');
    form.className = 'cm-link-bubble-form';
    const text = field('Link text', link.text, 'Text');
    const url = field('Link URL', link.url, 'Paste or type a link');
    const save = document.createElement('button');
    save.type = 'submit';
    save.className = 'cm-link-bubble-save';
    save.textContent = 'Save';
    form.append(text, url, save);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const nextUrl = url.value.trim();
      if (nextUrl === '') {
        unlink(view, link);
        return;
      }
      // The text unchanged keeps the formatting written in it
      const markdown =
        text.value === link.text
          ? `[${link.rawText === '' ? nextUrl : link.rawText}](${linkUrl(nextUrl)})`
          : webLinkMarkdown(text.value.trim() === '' ? nextUrl : text.value, nextUrl);
      view.dispatch({
        changes: { from: link.from, to: link.to, insert: markdown },
        selection: { anchor: link.from + markdown.length },
        userEvent: 'input',
      });
      view.focus();
    });
    form.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        view.dispatch({
          selection: { anchor: link.to },
          effects: hideLinkEffect.of(null),
        });
        view.focus();
      }
    });
    this.dom.append(form);
    // The field still to fill takes the focus
    return link.url === '' ? url : link.text === '' ? text : url;
  }
}

// The link taken away, its text left as written
function unlink(view: EditorView, link: LinkAt): void {
  view.dispatch({
    changes: { from: link.from, to: link.to, insert: link.rawText },
    selection: { anchor: link.from + link.rawText.length },
    userEvent: 'delete',
  });
  view.focus();
}

// The focus gone elsewhere than the text and the bubble: the bubble closes. Looked at once the
// focus has settled, which may be in the middle of an update (a field focused as it mounts, the
// bubble taken away with the focus in it)
function closeIfLeft(view: EditorView): void {
  setTimeout(() => {
    const active = document.activeElement;
    const bubble = view.state.field(bubbleField, false);
    if (
      view.dom.isConnected &&
      bubble !== undefined &&
      !bubble.hidden &&
      !(active !== null && view.dom.contains(active))
    ) {
      view.dispatch({ effects: hideLinkEffect.of(null) });
    }
  });
}

/**
 * editLink
 *
 * Args:    view: the editor
 * Returns: nothing: the bubble opens with its fields on the link the cursor is in
 * Purpose: a link just made (Ctrl+K, the bar's and the ribbon's Link) waits for its URL
 */
export function editLink(view: EditorView): void {
  view.dispatch({ effects: editLinkEffect.of(null) });
}

/**
 * closeLinkBubble
 *
 * Args:    view: the editor
 * Returns: whether a bubble was open, now closed
 * Purpose: Escape's first use while a link's bubble is open, before it picks blocks
 */
export function closeLinkBubble(view: EditorView): boolean {
  if ((view.state.field(bubbleField, false)?.tooltip ?? null) === null) {
    return false;
  }
  view.dispatch({ effects: hideLinkEffect.of(null) });
  return true;
}

/**
 * linkBubble
 *
 * Args:    none
 * Returns: the extension showing the bubble under the link the cursor is in, Escape and leaving the
 *          text closing it
 * Purpose: web links edited as in Notion
 */
export function linkBubble(): Extension {
  return [
    bubbleField,
    EditorView.domEventHandlers({
      blur(_event, view) {
        closeIfLeft(view);
        return false;
      },
    }),
    keymap.of([
      {
        // Escape closes the bubble, the cursor left where it is
        key: 'Escape',
        run: closeLinkBubble,
      },
    ]),
  ];
}
