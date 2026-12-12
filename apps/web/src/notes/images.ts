// Pictures of a note (docs/specs/notes.md, functionality 3), handled with the pointer: a click
// selects one (Delete takes it away), and a selected picture has its tools: seen large, a caption
// under it, a width dragged from its edge. Both are kept in the Markdown: the width after the name
// as in Obsidian ("![name|300](url)"), the caption as the image's title ('![name](url "Caption")').
import { syntaxTree } from '@codemirror/language';
import type { EditorState, Extension } from '@codemirror/state';
import { keymap, WidgetType, type EditorView } from '@codemirror/view';

export interface ImageParts {
  name: string;
  url: string;
  width: number | null;
  caption: string;
}

export interface ImageAt extends ImageParts {
  from: number;
  to: number;
}

type SyntaxNode = ReturnType<typeof syntaxTree>['topNode'];

// Written while a picture is being sent, then replaced by its link
const UPLOADING = /^uploading:[a-z0-9]+$/;

// The URLs a picture is shown from: the web, the project's own pictures (a path of the server),
// a picture being sent; a page link (page:7) is a page's card, drawn elsewhere
const IMAGE_URL = /^(https?:|\/|uploading:|blob:|data:image\/)/i;

/**
 * isUploading
 *
 * Args:    url: an image's URL
 * Returns: whether it stands for a picture still being sent
 * Purpose: such an image is drawn as a note saying so
 */
export function isUploading(url: string): boolean {
  return UPLOADING.test(url);
}

/**
 * isImageUrl
 *
 * Args:    url: an image's URL
 * Returns: whether the note can show a picture from it
 * Purpose: the live preview draws those images in place and leaves the rest as written
 */
export function isImageUrl(url: string): boolean {
  return IMAGE_URL.test(url);
}

/**
 * uploadingMarkdown
 *
 * Args:    name: the file's name
 * Returns: the Markdown standing in the text while the file is sent, unique so that it is found
 *          again when the file's URL comes back
 * Purpose: a picture pasted, dropped or picked shows at once where it lands
 */
export function uploadingMarkdown(name: string): string {
  const token = Math.random().toString(36).slice(2, 10);
  return `![${name.replace(/[[\]\\]/g, '\\$&')}](uploading:${token})`;
}

// The narrowest and widest an image is dragged to
const MIN_WIDTH = 60;
const MAX_WIDTH = 2000;

/**
 * splitAlt
 *
 * Args:    alt: the text between an image's brackets
 * Returns: its name and the width written after a "|" ("name|300"), null when none is
 * Purpose: an image's width kept in its Markdown
 */
export function splitAlt(alt: string): { name: string; width: number | null } {
  const found = /^(.*?)\|(\d+)$/.exec(alt);
  if (found === null) {
    return { name: alt, width: null };
  }
  return { name: found[1] ?? '', width: Number(found[2]) };
}

/**
 * imageParts
 *
 * Args:    state: the editor's state; node: an Image node of the syntax tree
 * Returns: its name, URL, width and caption; null when it is not whole
 * Purpose: an image drawn and changed in place
 */
export function imageParts(state: EditorState, node: SyntaxNode): ImageParts | null {
  const marks = node.getChildren('LinkMark');
  const open = marks[0];
  const close = marks[1];
  const url = node.getChild('URL');
  if (open === undefined || close === undefined || url === null) {
    return null;
  }
  const title = node.getChild('LinkTitle');
  const alt = state.sliceDoc(open.to, close.from).replace(/\\(.)/g, '$1');
  return {
    ...splitAlt(alt),
    url: state.sliceDoc(url.from, url.to),
    caption:
      title === null
        ? ''
        : state
            .sliceDoc(title.from + 1, title.to - 1)
            .replace(/\\(.)/g, '$1')
            .trim(),
  };
}

/**
 * imageAt
 *
 * Args:    state: the editor's state; pos: where an image starts (where its widget stands)
 * Returns: the image starting there with its parts; null when none does
 * Purpose: the image a click or a tool acts on
 */
export function imageAt(state: EditorState, pos: number): ImageAt | null {
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 1);
  while (node !== null && node.name !== 'Image') {
    node = node.parent;
  }
  if (node?.from !== pos) {
    return null;
  }
  const parts = imageParts(state, node);
  return parts === null ? null : { ...parts, from: node.from, to: node.to };
}

/**
 * imageMarkdown
 *
 * Args:    the image's parts
 * Returns: its Markdown, the name's brackets and the caption's quotes escaped
 * Purpose: an image written back once changed
 */
export function imageMarkdown({ name, url, width, caption }: ImageParts): string {
  const alt = `${name.replace(/[\\[\]]/g, '\\$&')}${width === null ? '' : `|${String(width)}`}`;
  const title = caption.trim() === '' ? '' : ` "${caption.trim().replace(/["\\]/g, '\\$&')}"`;
  return `![${alt}](${url}${title})`;
}

/**
 * selectedImage
 *
 * Args:    state: the editor's state
 * Returns: where the image exactly selected starts; null when none is
 * Purpose: a selected image is drawn with its tools
 */
export function selectedImage(state: EditorState): number | null {
  const { main } = state.selection;
  if (main.empty) {
    return null;
  }
  const image = imageAt(state, main.from);
  return image?.to === main.to ? image.from : null;
}

// The image changed in place: what was given replaced, the rest kept
function changeImage(view: EditorView, from: number, change: Partial<ImageParts>): void {
  const image = imageAt(view.state, from);
  if (image === null) {
    return;
  }
  const insert = imageMarkdown({ ...image, ...change });
  const selected = selectedImage(view.state) === from;
  view.dispatch({
    changes: { from: image.from, to: image.to, insert },
    selection: selected ? { anchor: image.from, head: image.from + insert.length } : undefined,
    userEvent: 'input',
  });
}

/**
 * showLarge
 *
 * Args:    url: the picture's URL; name: its name
 * Returns: nothing: the picture is shown over the page at its own size; a click or Escape closes it
 * Purpose: a picture seen large
 */
export function showLarge(url: string, name: string): void {
  const overlay = document.createElement('div');
  overlay.className = 'note-lightbox';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', name === '' ? 'Image' : name);
  overlay.tabIndex = -1;
  const image = document.createElement('img');
  image.src = url;
  image.alt = name;
  overlay.append(image);
  const back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const close = (): void => {
    overlay.remove();
    back?.focus();
  };
  overlay.addEventListener('click', close);
  overlay.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  });
  document.body.append(overlay);
  overlay.focus();
}

function tool(label: string, text: string): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = 'cm-md-image-tool';
  element.textContent = text;
  element.title = label;
  element.setAttribute('aria-label', label);
  return element;
}

/**
 * ImageWidget
 *
 * Args:    image: its parts; selected: whether it is selected
 * Returns: a widget drawing the picture, its caption under it, and its tools when selected; a note
 *          while its file is sent
 * Purpose: pictures drawn in place
 */
export class ImageWidget extends WidgetType {
  readonly image: ImageParts;
  readonly selected: boolean;

  constructor(image: ImageParts, selected: boolean) {
    super();
    this.image = image;
    this.selected = selected;
  }

  override eq(other: ImageWidget): boolean {
    const a = this.image;
    const b = other.image;
    return (
      other.selected === this.selected &&
      a.url === b.url &&
      a.name === b.name &&
      a.width === b.width &&
      a.caption === b.caption
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const { name, url, width, caption } = this.image;
    if (isUploading(url)) {
      const note = document.createElement('span');
      note.className = 'cm-md-uploading';
      note.textContent = `Adding ${name}…`;
      return note;
    }
    const figure = document.createElement('span');
    figure.className = this.selected ? 'cm-md-figure selected' : 'cm-md-figure';
    figure.setAttribute('role', 'figure');
    figure.setAttribute('aria-label', name === '' ? 'Image' : name);
    if (width !== null) {
      figure.style.width = `${String(width)}px`;
    }
    const image = document.createElement('img');
    image.className = 'cm-md-image';
    image.src = url;
    image.alt = name;
    image.loading = 'lazy';
    image.draggable = false;
    figure.append(image);
    const at = (): number => view.posAtDOM(figure);

    // A click selects the image, a double click shows it large
    image.addEventListener('mousedown', (event) => {
      if (event.button !== 0) {
        return;
      }
      event.preventDefault();
      const found = imageAt(view.state, at());
      if (found !== null) {
        view.focus();
        view.dispatch({ selection: { anchor: found.from, head: found.to } });
      }
    });
    image.addEventListener('dblclick', () => {
      showLarge(url, name);
    });

    if (!this.selected) {
      if (caption !== '') {
        const text = document.createElement('span');
        text.className = 'cm-md-caption';
        text.textContent = caption;
        figure.append(text);
      }
      return figure;
    }

    const tools = document.createElement('span');
    tools.className = 'cm-md-image-tools';
    const large = tool('View large', '⤢');
    const remove = tool('Delete the image', '🗑');
    tools.append(large, remove);
    tools.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });
    large.addEventListener('click', () => {
      showLarge(url, name);
    });
    remove.addEventListener('click', () => {
      const found = imageAt(view.state, at());
      if (found !== null) {
        view.dispatch({
          changes: { from: found.from, to: found.to },
          selection: { anchor: found.from },
          userEvent: 'delete',
        });
        view.focus();
      }
    });

    // The caption, typed under the image: Enter or leaving the field keeps it
    const field = document.createElement('input');
    field.className = 'cm-md-caption-input';
    field.value = caption;
    field.placeholder = 'Add a caption';
    field.setAttribute('aria-label', 'Caption');
    let from = 0;
    field.addEventListener('focus', () => {
      from = at();
    });
    const keep = (): void => {
      if (field.value.trim() !== caption) {
        changeImage(view, from, { caption: field.value });
      }
    };
    field.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === 'Escape') {
        event.preventDefault();
        if (event.key === 'Escape') {
          field.value = caption;
        }
        keep();
        // Back to the text, the cursor after the image
        const found = imageAt(view.state, from);
        view.focus();
        if (found !== null) {
          view.dispatch({ selection: { anchor: found.to } });
        }
      }
    });
    // Later: the field may lose the focus as the image is drawn anew, in an update
    field.addEventListener('blur', () => {
      setTimeout(keep);
    });

    // The width, dragged from the right edge
    const handle = document.createElement('span');
    handle.className = 'cm-md-image-resize';
    handle.setAttribute('aria-hidden', 'true');
    handle.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      handle.setPointerCapture(event.pointerId);
      const startX = event.clientX;
      const startWidth = figure.getBoundingClientRect().width;
      const widest = Math.min(MAX_WIDTH, view.contentDOM.clientWidth);
      let next = startWidth;
      const move = (moved: PointerEvent): void => {
        next = Math.round(
          Math.min(widest, Math.max(MIN_WIDTH, startWidth + moved.clientX - startX)),
        );
        figure.style.width = `${String(next)}px`;
      };
      const up = (): void => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', up);
        handle.removeEventListener('pointercancel', up);
        if (next !== Math.round(startWidth)) {
          changeImage(view, at(), { width: next });
        }
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
      handle.addEventListener('pointercancel', up);
    });

    const row = document.createElement('span');
    row.className = 'cm-md-image-row';
    row.append(field, tools);
    figure.append(row, handle);
    return figure;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

/**
 * imageKeys
 *
 * Args:    none
 * Returns: the keys of a selected image: Enter puts a new line after it, the image kept
 * Purpose: typing on from a selected picture
 */
export function imageKeys(): Extension {
  return keymap.of([
    {
      key: 'Enter',
      run: (view) => {
        const from = selectedImage(view.state);
        if (from === null) {
          return false;
        }
        view.dispatch({ selection: { anchor: view.state.selection.main.to } });
        return false;
      },
    },
  ]);
}
