// The field a brick's text is written in (docs/specs/text-editing.md, Front): one <textarea> over
// the canvas while a text is open, on the brick's text box at the view's zoom, in Inter at the
// brick's size, centred or aligned as the board places a text; the browser does the caret, the selection,
// the clipboard and the input methods. Each change of its text goes to the selection, which
// applies it; Escape, Ctrl+Enter or leaving the field close it. It follows the brick and the view
// at every frame, its styles written only when they change. On an arrow (docs/specs/arrow-text.md)
// it is the label's box, centred on its place on the route, as wide as the label's lines and the
// caret, in the line's ink. On a frame (docs/specs/frames.md) it is the title's line above the
// frame, left-aligned, one line: Enter closes it as Escape does.
import {
  BRICK_COLORS,
  BRICK_TEXT_COLOR,
  BRICK_TEXT_COLORS,
  SHAPE_FRAME,
} from '@applied/contracts/brick';
import { isArrowKey, type ArrowStore } from './arrows.js';
import { boardToScreen, type View, type Viewport } from './camera.js';
import type { Selection, SelectionEditor } from './selection.js';
import {
  LINE_HEIGHT_RATIO,
  paddingOf,
  textBoxScale,
  textSizeOf,
  titleBox,
  type Measure,
} from './text-layout.js';

// The CSS text-align of each alignment, ALIGN_CENTER to ALIGN_RIGHT (docs/specs/free-text.md)
const CSS_ALIGN = ['center', 'left', 'right'];

/**
 * TextEditor
 *
 * Usage:  `new TextEditor(host, canvas, selection, editor, labels, measure)`; update() before
 *         each frame; destroy() when the board goes.
 */
export class TextEditor {
  /** The field, while a text is open. */
  field: HTMLTextAreaElement | undefined;
  private key: string | undefined;
  private placed = '';

  constructor(
    private readonly host: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
    private readonly selection: Selection,
    private readonly bricks: Pick<SelectionEditor, 'fieldsOf' | 'arrowOf'>,
    private readonly labels: Pick<ArrowStore, 'labelOf' | 'routePoint'>,
    private readonly measure: () => Measure | undefined,
  ) {}

  /**
   * update
   *
   * Args:    view, viewport: the view now
   * Purpose: the field opened or closed as the selection's open text, and set on its brick
   */
  update(view: View, viewport: Viewport): void {
    const key = this.selection.editing;

    if (key !== this.key) {
      this.close();

      if (key !== undefined) {
        this.open(key);
      }
    }

    const field = this.field;

    if (field && key !== undefined && isArrowKey(key)) {
      this.placeLabel(field, key, view, viewport);
      return;
    }

    const fields = key === undefined ? undefined : this.bricks.fieldsOf(key);

    if (!field || !fields) {
      return;
    }

    const fontSize = textSizeOf(fields.textSize) * view.scale;
    const lineHeight = fontSize * LINE_HEIGHT_RATIO;

    if (fields.shape === SHAPE_FRAME) {
      this.placeTitle(field, fields, view, viewport, fontSize, lineHeight);
      return;
    }

    const corner = boardToScreen(view, viewport, fields);
    const padding = paddingOf(fields.shape) * view.scale;
    // The text's box, the same centre as the brick's: the brick for a rectangle, the rectangle
    // inscribed in an ellipse; the padding within
    const scale = textBoxScale(fields.shape);
    const inset = {
      x: (fields.width * view.scale * (1 - scale)) / 2 + padding,
      y: (fields.height * view.scale * (1 - scale)) / 2 + padding,
    };
    const box = {
      x: corner.x + inset.x,
      y: corner.y + inset.y,
      width: Math.max(fields.width * view.scale - 2 * inset.x, 0),
      height: Math.max(fields.height * view.scale - 2 * inset.y, 0),
    };
    const align = CSS_ALIGN[fields.align] ?? 'center';
    const state = [box.x, box.y, box.width, box.height, fontSize, align, field.value].join(' ');

    if (state === this.placed) {
      return;
    }

    this.placed = state;
    field.style.textAlign = align;
    field.style.font = `${String(fontSize)}px / ${String(lineHeight)}px Inter, sans-serif`;
    field.style.left = `${String(box.x)}px`;
    field.style.width = `${String(box.width)}px`;
    // Its lines' height, centred in the box as the board centres a text
    field.style.height = '0px';
    const height = Math.min(Math.max(field.scrollHeight, lineHeight), box.height);
    field.style.height = `${String(height)}px`;
    field.style.top = `${String(box.y + (box.height - height) / 2)}px`;
  }

  // The field on an arrow's label: centred on its place on the route, as wide as its lines (and
  // at least a character, for the caret of an empty one), as tall as its lines
  private placeLabel(
    field: HTMLTextAreaElement,
    key: string,
    view: View,
    viewport: Viewport,
  ): void {
    const arrow = this.bricks.arrowOf?.(key);
    const label = this.labels.labelOf(key);
    const centre = label ?? (arrow ? this.labels.routePoint(key, arrow.labelAt) : undefined);

    if (!arrow || !centre) {
      return;
    }

    const fontSize = textSizeOf(arrow.textSize) * view.scale;
    const lineHeight = fontSize * LINE_HEIGHT_RATIO;
    const screen = boardToScreen(view, viewport, centre);
    // Two pixels over the lines measured, so the field wraps where the label does
    const width = Math.max((label?.layout.width ?? 0) * view.scale + 2, fontSize);
    const state = [screen.x, screen.y, width, fontSize, field.value].join(' ');

    if (state === this.placed) {
      return;
    }

    this.placed = state;
    field.style.font = `${String(fontSize)}px / ${String(lineHeight)}px Inter, sans-serif`;
    field.style.width = `${String(width)}px`;
    field.style.left = `${String(screen.x - width / 2)}px`;
    field.style.height = '0px';
    const height = Math.max(field.scrollHeight, lineHeight);
    field.style.height = `${String(height)}px`;
    field.style.top = `${String(screen.y - height / 2)}px`;
  }

  // The field on a frame's title: its line above the frame, as wide as the frame, left-aligned
  private placeTitle(
    field: HTMLTextAreaElement,
    fields: { x: number; y: number; width: number; textSize: number },
    view: View,
    viewport: Viewport,
    fontSize: number,
    lineHeight: number,
  ): void {
    const title = titleBox(fields.x, fields.y, fields.width, fields.textSize);
    const corner = boardToScreen(view, viewport, title);
    const width = title.width * view.scale;
    const state = [corner.x, corner.y, width, fontSize, 'title', field.value].join(' ');

    if (state === this.placed) {
      return;
    }

    this.placed = state;
    field.style.textAlign = 'left';
    field.style.whiteSpace = 'pre';
    field.style.font = `${String(fontSize)}px / ${String(lineHeight)}px Inter, sans-serif`;
    field.style.left = `${String(corner.x)}px`;
    field.style.top = `${String(corner.y)}px`;
    field.style.width = `${String(width)}px`;
    field.style.height = `${String(lineHeight)}px`;
  }

  /** The field removed, and the canvas given the keyboard back. */
  destroy(): void {
    this.close();
  }

  // The field on the brick, its whole text selected
  private open(key: string): void {
    const arrow = isArrowKey(key);
    const fields = arrow ? this.bricks.arrowOf?.(key) : this.bricks.fieldsOf(key);

    if (!fields) {
      return;
    }

    const field = document.createElement('textarea');
    field.className = 'brick-text-field';
    field.spellcheck = false;
    field.value = fields.text;
    // A label in its line's colour, a brick's text in its colour's text shade
    // (docs/specs/diamond-and-colours.md)
    const color = (arrow ? BRICK_COLORS : BRICK_TEXT_COLORS)[fields.color] ?? BRICK_TEXT_COLOR;
    field.style.color = `#${color.toString(16).padStart(6, '0')}`;
    field.addEventListener('input', this.onInput);
    field.addEventListener('keydown', this.onKeyDown);
    field.addEventListener('blur', this.onBlur);
    field.addEventListener('wheel', this.onWheel, { passive: false });
    this.host.appendChild(field);
    this.field = field;
    this.key = key;
    this.placed = '';
    field.focus({ preventScroll: true });
    field.select();
  }

  private close(): void {
    const field = this.field;

    if (!field) {
      this.key = undefined;
      return;
    }

    this.field = undefined;
    this.key = undefined;
    field.removeEventListener('input', this.onInput);
    field.removeEventListener('keydown', this.onKeyDown);
    field.removeEventListener('blur', this.onBlur);
    field.removeEventListener('wheel', this.onWheel);
    const focused = document.activeElement === field;
    field.remove();

    if (focused) {
      this.canvas.focus({ preventScroll: true });
    }
  }

  private readonly onInput = (): void => {
    const field = this.field;

    if (!field) {
      return;
    }

    const kept = this.selection.write(field.value, this.measure());

    if (kept !== field.value) {
      field.value = kept;
    }
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    // A frame's title is one line: Enter closes it
    const title =
      event.key === 'Enter' &&
      this.key !== undefined &&
      !isArrowKey(this.key) &&
      this.bricks.fieldsOf(this.key)?.shape === SHAPE_FRAME;

    if (
      title ||
      event.key === 'Escape' ||
      (event.key === 'Enter' && (event.ctrlKey || event.metaKey))
    ) {
      event.preventDefault();
      this.canvas.focus({ preventScroll: true });
      this.selection.close();
    }
  };

  // The window or the page took the keyboard: the text is closed
  private readonly onBlur = (): void => {
    if (this.field) {
      this.selection.close();
    }
  };

  // The wheel over the field moves the view, as over the board
  private readonly onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    this.canvas.dispatchEvent(
      new WheelEvent('wheel', {
        deltaX: event.deltaX,
        deltaY: event.deltaY,
        deltaMode: event.deltaMode,
        clientX: event.clientX,
        clientY: event.clientY,
        ctrlKey: event.ctrlKey,
        shiftKey: event.shiftKey,
        metaKey: event.metaKey,
        bubbles: true,
        cancelable: true,
      }),
    );
  };
}
