// The field a brick's text is written in (docs/specs/text-editing.md, Front): one <textarea> over
// the canvas while a text is open, on the brick's text box at the view's zoom, in the brick's font
// and line height (docs/specs/typography.md) at its size, centred or aligned as the board places a text; the browser does the caret, the selection,
// the clipboard and the input methods. Each change of its text goes to the selection, which
// applies it; Escape, Ctrl+Enter or leaving the field close it. It follows the brick and the view
// at every frame, its styles written only when they change. On an arrow (docs/specs/arrow-text.md)
// it is the label's box, centred on its place on the route, as wide as the label's lines and the
// caret, in the line's ink. On a frame (docs/specs/frames.md) it is the title's line above the
// frame, left-aligned, one line: Enter closes it as Escape does. A rich text
// (docs/specs/rich-text.md) is written as its Markdown: a layer under the field draws the same
// text with its markers dimmed, the field's own letters transparent over it, so the caret, the
// selection, the input methods and the undo stay the browser's. Its keys toggle a style on the
// lines the caret covers, and Enter continues a list; a style applied or a marker typed makes the
// brick rich. Its look's letter spacing, capitals and place are the browser's over the text as typed
// (docs/specs/inspector-looks.md, items 13 to 17), which shows whole whatever its lines at most.
// A block that calculates, or a text where "=" is typed first, is not written here: the field gives way
// to the block's own editor (docs/specs/formulas.md, items 18 to 20); `'=` writes a text that starts so.
// Alt+= puts a formula where the caret is (docs/specs/formulas-for-people.md, item 35): the text is then written in a
// field that can hold one (run-field.ts), as one that has some already is. "@" opens the list of what a text may lead
// to, and a web address typed or pasted is a link (docs/specs/one-simple-app.md, items 24 to 26; typed-links.ts).
import {
  isRichMarker,
  RUN_END,
  RUN_MARK,
  splitRuns,
  withoutRuns,
} from '@applied/contracts/rich-text';
import { parseStyle } from '@applied/contracts/style-more';
import { SHAPE_CARD, SHAPE_FRAME, textSizeCode } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { isArrowKey, labelLineRatio, type ArrowStore } from './arrows.js';
import type { BlockDesk } from './blocks.js';
import { boardToScreen, type View, type Viewport } from './camera.js';
import { TILE_LINE, TILE_NAME_SIZE, TILE_PAD, tileLayout, tileStep } from './card-tile.js';
import {
  coveredStyles,
  enterInList,
  isNumbered,
  markerSpans,
  toggleCovered,
  typedList,
  type LineStyle,
  type TextSelection,
} from './rich-edits.js';
import { boardPaints, COLOR_ROW, TEXT_ROW } from './palette-glsl.js';
import type { RunField, TextField } from './run-field.js';
import type { Selection, SelectionEditor } from './selection.js';

import { faceFont, faceOf } from './text-faces.js';
import {
  LINE_HEIGHT_RATIO,
  lineRatio,
  layoutText,
  paddingOf,
  textSharesOf,
  textSizeOf,
  titleBox,
  type Measure,
} from './text-layout.js';
import { placedDown } from './text-looks.js';
import { addressAt, askedAt, pastedLink, TypedLinks } from './typed-links.js';

// The title a box's text starts with, its line whole; "" for none
const titleLine = (text: string): string => /^\u{E001}[^\n]*\n/u.exec(text)?.[0] ?? '';

// The code of the texts with formulas, fetched as the first text opens
type RunCode = typeof import('./run-field.js');
let runCode: RunCode | undefined;

async function loadRuns(): Promise<RunCode> {
  if (!runCode) {
    // With what a formula's editor opens with, so that Alt+= waits for nothing
    const [code] = await Promise.all([import('./run-field.js'), import('./among-words.js')]);
    runCode = code;
  }

  return runCode;
}

// Whether a field may hold formulas
const holdsRuns = (field: TextField): field is RunField => 'rectAt' in field;

// Alt+=, whatever the key "=" is with: AltGr is a letter's
const formulaKey = (event: KeyboardEvent): boolean =>
  event.altKey && !event.ctrlKey && !event.metaKey && (event.key === '=' || event.code === 'Equal');

// The CSS text-align of each alignment, ALIGN_CENTER to ALIGN_RIGHT (docs/specs/free-text.md)
const CSS_ALIGN = ['center', 'left', 'right'];

// The CSS text-transform of each case: what is typed stays as typed
const CSS_CASES = { upper: 'uppercase', lower: 'lowercase', title: 'capitalize' } as const;

// What the layer of a rich text takes from the field
const MIRRORED = [
  'font',
  'textAlign',
  'left',
  'top',
  'width',
  'height',
  'whiteSpace',
  'letterSpacing',
  'textTransform',
];

/**
 * styleKey
 *
 * Args:    event: a key pressed in the field
 * Returns: the line style it toggles (docs/specs/rich-text.md, Key functionality 4): Ctrl+B bold,
 *          Ctrl+I italic, Ctrl+U underlined, Ctrl+E mono, Ctrl+Alt+1 title, Ctrl+Shift+8 bullet,
 *          Ctrl+Shift+9 checkbox, Ctrl+Shift+7 number,
 *          Ctrl+Shift+X struck through; undefined for another key. The digits are read by their place on the keyboard, so a layout whose
 *          digits need Shift still has them
 */
export function styleKey(
  event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>,
): LineStyle | undefined {
  if (!event.ctrlKey && !event.metaKey) {
    return undefined;
  }

  if (event.altKey && !event.shiftKey && event.code === 'Digit1') {
    return 'title';
  }

  const list = event.shiftKey && !event.altKey ? LIST_KEYS[event.code] : undefined;

  if (list) {
    return list;
  }

  const key = event.key.toLowerCase();

  if (event.shiftKey && !event.altKey && key === 'x') {
    return 'strike';
  }

  return event.altKey || event.shiftKey ? undefined : STYLE_KEYS[key];
}

// The digits that make a line one of a list with Ctrl+Shift
const LIST_KEYS: Readonly<Partial<Record<string, LineStyle>>> = {
  Digit7: 'number',
  Digit8: 'bullet',
  Digit9: 'check',
};

// The letters that toggle a line's style with Ctrl
const STYLE_KEYS: Readonly<Partial<Record<string, LineStyle>>> = {
  b: 'bold',
  i: 'italic',
  u: 'underline',
  e: 'mono',
};

// How long a formula that starts there is, in the text
const runLength = (text: string, at: number): number => text.indexOf(RUN_END, at) + 1 - at;

// How many lines start with a marker (a title, a bullet, a divider) or a list's number
const markedLines = (text: string): number =>
  text.split('\n').filter((line) => isRichMarker(line) || isNumbered(line)).length;

/**
 * TextEditor
 *
 * Usage:  `new TextEditor(host, canvas, selection, editor, labels, measure)`; update() before
 *         each frame; destroy() when the board goes.
 */
export class TextEditor {
  /** The field, while a text is open. */
  field: TextField | undefined;
  private key: string | undefined;
  private placed = '';
  // A rich text's layer under the field, its markers dimmed; the text it shows
  private mirror: HTMLDivElement | undefined;
  private mirrored = '';
  // The text as last written, to tell a marker typed from one already there
  private last = '';
  // What an arrow's label was as it opened
  private opened = '';
  // The next write makes the brick rich: a style was applied
  private styling = false;
  // A formula of the text is being typed over it: the keyboard is there, and the text stays open
  private among = false;
  // What is typed between Alt+= and the formula's editor, whose code may be on its way
  private ahead: { typed: string; ended: boolean } | undefined;

  /** The list "@" opens, given what it lists by the board. */
  readonly links = new TypedLinks();

  /** Told when the caret or the selection moves in the field: the Lines row follows it. */
  onCaret: (() => void) | undefined;

  // The text's padding in its box, and the text and the box it was worked out for
  private padding = 0;
  private paddedFor = '';

  constructor(
    private readonly host: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
    private readonly selection: Selection,
    private readonly bricks: Pick<SelectionEditor, 'fieldsOf' | 'arrowOf'>,
    private readonly labels: Pick<ArrowStore, 'labelOf' | 'routePoint'>,
    private readonly measure: () => Measure | undefined,
    private readonly blocks: () => BlockDesk | undefined = () => undefined,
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

    const fontSize = textSizeOf(textSizeCode(fields.textSize, fields.textPx)) * view.scale;
    const face = faceOf(false, false, false, fields.font ?? 0);
    const titled = fields.shape === SHAPE_FRAME;
    // A frame's title, one line, takes no line height of its own
    const lineHeight = fontSize * (titled ? LINE_HEIGHT_RATIO : lineRatio(fields.lineHeight ?? 0));

    if (fields.shape === SHAPE_CARD) {
      this.placeCardName(field, fields, view, viewport);
    } else if (titled) {
      this.placeTitle(field, fields, view, viewport, fontSize, lineHeight, face);
      return;
    }

    const corner = boardToScreen(view, viewport, fields);
    const padding = this.paddingIn(fields, field.value) * view.scale;
    // The text's box: the brick for a rectangle, the rectangle inscribed in an ellipse, the same
    // centre; a figure's own (docs/specs/more-shapes.md); the padding within
    const { across, down, lower } = textSharesOf(fields.shape, fields.look ?? 0);
    const inset = {
      x: (fields.width * view.scale * (1 - across)) / 2 + padding,
      y: (fields.height * view.scale * (1 - down)) / 2 + padding,
    };
    const box = {
      x: corner.x + inset.x,
      y: corner.y + inset.y + lower * fields.height * view.scale,
      width: Math.max(fields.width * view.scale - 2 * inset.x, 0),
      height: Math.max(fields.height * view.scale - 2 * inset.y, 0),
    };
    const align = CSS_ALIGN[fields.align] ?? 'center';
    const rich = fields.rich === true;
    const style = parseStyle(fields.styleMore);
    const state = [
      fields.styleMore ?? '',
      box.x,
      box.y,
      box.width,
      box.height,
      fontSize,
      lineHeight,
      face,
      align,
      rich,
      field.value,
    ].join(' ');

    if (state === this.placed) {
      this.follow(field);
      return;
    }

    this.placed = state;
    // A text of checkboxes alone starts them together, as the board does; a field aligns every line alike
    const checks = align === 'left' ? 0 : this.checksWidth(field.value, face) * fontSize;
    const free = checks === 0 ? 0 : Math.max(box.width - checks - 1, 0);
    const shift = align === 'center' ? free / 2 : free;
    box.x += shift;
    box.width -= shift;
    field.style.textAlign = checks === 0 ? align : 'left';
    field.style.font = `${faceFont(face, fontSize, lineHeight)}, sans-serif`;
    field.style.left = `${String(box.x)}px`;
    // The space the browser adds after a line's last letter too: room for it, as the board leaves it
    // out, so that the lines wrap and stand where they will be drawn
    const spacing = ((style.spacing ?? 0) / 100) * fontSize;
    field.style.letterSpacing = spacing === 0 ? '' : `${String(spacing)}px`;
    field.style.textTransform = style.case === undefined ? '' : CSS_CASES[style.case];
    field.style.width = `${String(Math.max(box.width + spacing, 0))}px`;

    if (holdsRuns(field)) {
      field.fit(fontSize, box.width);
    }

    // Its lines' height, placed in the box as the board places a text; one the board cuts at its lines
    // at most is written whole, from the box's top down past its edge
    field.style.height = '0px';
    const whole = Math.max(field.scrollHeight, lineHeight);
    const height = style.lines === undefined ? Math.min(whole, box.height) : whole;
    field.style.height = `${String(height)}px`;
    const left = Math.max(box.height - height, 0);
    field.style.top = `${String(
      box.y + left / 2 + placedDown(style.vertical, box.height, height),
    )}px`;
    this.mirrorField(field, rich);

    if (this.mirror && holdsRuns(field)) {
      runCode?.sizeRuns(this.mirror, fontSize, box.width, false);
    }
  }

  // How wide the lines of a text of checkboxes alone are as they are written, for a size of 1; 0 for another text
  private checksWidth(text: string, face: number): number {
    const lines = text.split('\n');
    const measure = this.measure();
    return measure && lines.every((line) => /^- \[[ x]\] /u.test(line))
      ? Math.max(...lines.map((line) => measure(withoutRuns(line), face)))
      : 0;
  }

  // The space the board keeps around the text as it is written, less where it would be cut
  // (docs/specs/layouts-without-limits.md, item 4); laid out again only when it may have changed
  private paddingIn(fields: BrickFields, text: string): number {
    const measure = this.measure();

    if (!measure) {
      return paddingOf(fields.shape);
    }

    const size = textSizeCode(fields.textSize, fields.textPx);
    const rich = fields.rich === true;
    const look = fields.look ?? 0;
    const font = fields.font ?? 0;
    const line = fields.lineHeight ?? 0;
    const { width, height, shape, align, styleMore = '' } = fields;
    const style = parseStyle(styleMore);
    const of = [width, height, shape, size, rich, look, font, line, styleMore, text].join(' ');

    if (of !== this.paddedFor) {
      this.paddedFor = of;
      this.padding =
        layoutText(text, size, width, height, measure, shape, align, rich, look, font, line, style)
          .padding ?? paddingOf(shape);
    }

    return this.padding;
  }

  // The rich text's layer set on the field: the same box, font and text, its markers dimmed, the
  // field's letters transparent over it; gone for a plain text
  private mirrorField(field: TextField, rich: boolean): void {
    if (!rich) {
      if (this.mirror) {
        this.mirror.remove();
        this.mirror = undefined;
        this.mirrored = '';
        field.style.removeProperty('-webkit-text-fill-color');
        field.classList.remove('brick-text-rich');
      }

      return;
    }

    let mirror = this.mirror;

    if (!mirror) {
      mirror = document.createElement('div');
      mirror.className = 'brick-text-mirror';
      mirror.setAttribute('aria-hidden', 'true');
      mirror.style.color = field.style.color;
      this.host.insertBefore(mirror, field);
      this.mirror = mirror;
      field.style.setProperty('-webkit-text-fill-color', 'transparent');
      // Its selection translucent, so the layer's letters show through it
      field.classList.add('brick-text-rich');
    }

    for (const property of MIRRORED) {
      mirror.style.setProperty(
        property.replace(/[A-Z]/gu, (c) => `-${c.toLowerCase()}`),
        field.style.getPropertyValue(property.replace(/[A-Z]/gu, (c) => `-${c.toLowerCase()}`)),
      );
    }

    if (this.mirrored !== field.value) {
      this.mirrored = field.value;
      const parts: Node[] = [];
      const words = (text: string): Node[] =>
        text.includes(RUN_MARK) && runCode
          ? runCode.runNodes(text)
          : [document.createTextNode(text)];

      field.value.split('\n').forEach((line, i) => {
        if (i > 0) {
          parts.push(document.createTextNode('\n'));
        }

        let at = 0;

        for (const [start, end] of markerSpans(line)) {
          if (start > at) {
            parts.push(...words(line.slice(at, start)));
          }

          const marker = document.createElement('span');
          marker.className = 'brick-text-marker';
          marker.textContent = line.slice(start, end);
          parts.push(marker);
          at = end;
        }

        parts.push(...words(line.slice(at)));
      });

      // A last empty line still takes its height, as the field gives it one
      parts.push(document.createTextNode('\u200b'));
      mirror.replaceChildren(...parts);
    }

    this.follow(field);
  }

  // The layer scrolled as the field is
  private follow(field: TextField): void {
    if (this.mirror && this.mirror.scrollTop !== field.scrollTop) {
      this.mirror.scrollTop = field.scrollTop;
    }
  }

  /**
   * covered
   *
   * Returns: the styles of the lines the caret or the selection covers in the open text, or
   *          undefined when no brick's text is open
   * Purpose: the inspector's Lines row while a text is written (docs/specs/rich-text.md)
   */
  covered(): Record<LineStyle, boolean> | undefined {
    const field = this.field;

    if (!field || this.key === undefined || isArrowKey(this.key)) {
      return undefined;
    }

    return coveredStyles({
      text: field.value,
      start: field.selectionStart,
      end: field.selectionEnd,
    });
  }

  /**
   * applyStyle
   *
   * Args:    style: a line style
   * Returns: whether a brick's text was open to take it
   * Purpose: the style toggled on the lines the caret covers, the brick made rich: the keys, and
   *          the inspector's Lines row while a text is written
   */
  applyStyle(style: LineStyle): boolean {
    const field = this.field;

    if (!field || this.key === undefined || isArrowKey(this.key)) {
      return false;
    }

    this.replace(
      field,
      toggleCovered(
        { text: field.value, start: field.selectionStart, end: field.selectionEnd },
        style,
      ),
    );
    return true;
  }

  // The field's text replaced as one edit the browser can undo, the selection set, and the text
  // written with the brick made rich
  private replace(field: TextField, next: TextSelection): void {
    field.focus({ preventScroll: true });
    this.styling = true;

    if (holdsRuns(field)) {
      field.value = next.text;
      this.onInput();
      this.styling = false;
      field.setSelectionRange(next.start, next.end);
      return;
    }

    field.setSelectionRange(0, field.value.length);
    // An edit the field's own undo takes back; set by hand where the browser has no such command
    // execCommand is deprecated, yet the only way to edit a field the browser's own undo takes back
    /* eslint-disable @typescript-eslint/no-deprecated */
    const inserted =
      typeof document.execCommand === 'function' &&
      document.execCommand('insertText', false, next.text);
    /* eslint-enable @typescript-eslint/no-deprecated */

    if (!inserted || field.value !== next.text) {
      field.value = next.text;
      this.onInput();
    }

    this.styling = false;
    field.setSelectionRange(next.start, next.end);
  }

  // The field on an arrow's label: centred on its place on the route, as wide as its lines (and
  // at least a character, for the caret of an empty one), as tall as its lines
  private placeLabel(field: TextField, key: string, view: View, viewport: Viewport): void {
    const arrow = this.bricks.arrowOf?.(key);
    const label = this.labels.labelOf(key);
    const centre = label ?? (arrow ? this.labels.routePoint(key, arrow.labelAt) : undefined);

    if (!arrow || !centre) {
      return;
    }

    const fontSize = textSizeOf(textSizeCode(arrow.textSize, arrow.textPx)) * view.scale;
    const lineHeight = fontSize * labelLineRatio(arrow.lineHeight);
    const screen = boardToScreen(view, viewport, centre);
    // Two pixels over the lines measured, so the field wraps where the label does
    const width = Math.max((label?.layout.width ?? 0) * view.scale + 2, fontSize);
    const state = [screen.x, screen.y, width, fontSize, lineHeight, field.value].join(' ');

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

  // The field on a page card's name (docs/specs/page-cards-names.md): one line where the tile
  // writes the name's first, in the name's size
  private placeCardName(
    field: TextField,
    fields: { x: number; y: number; width: number; height: number },
    view: View,
    viewport: Viewport,
  ): void {
    const layout = tileLayout(fields.width, fields.height, tileStep(view.scale));
    const size = layout.name?.size ?? TILE_NAME_SIZE;
    const left = layout.name?.x ?? TILE_PAD;
    const line = size * TILE_LINE;
    const corner = boardToScreen(view, viewport, {
      x: fields.x + left,
      y: fields.y + (layout.name?.y ?? TILE_PAD),
    });
    const width = Math.max(fields.width - 2 * left, 1) * view.scale;
    const fontSize = size * view.scale;
    const lineHeight = line * view.scale;
    const state = [corner.x, corner.y, width, fontSize, 'card', field.value].join(' ');

    if (state === this.placed) {
      return;
    }

    this.placed = state;
    field.style.textAlign = 'left';
    field.style.whiteSpace = 'pre';
    field.style.font = `600 ${String(fontSize)}px / ${String(lineHeight)}px Inter, sans-serif`;
    field.style.left = `${String(corner.x)}px`;
    field.style.top = `${String(corner.y)}px`;
    field.style.width = `${String(width)}px`;
    field.style.height = `${String(lineHeight)}px`;
  }

  // The field on a frame's title: its line above the frame, as wide as the frame, left-aligned
  private placeTitle(
    field: TextField,
    fields: { x: number; y: number; width: number; textSize: number; textPx?: number },
    view: View,
    viewport: Viewport,
    fontSize: number,
    lineHeight: number,
    face: number,
  ): void {
    const title = titleBox(
      fields.x,
      fields.y,
      fields.width,
      textSizeCode(fields.textSize, fields.textPx),
    );
    const corner = boardToScreen(view, viewport, title);
    const width = title.width * view.scale;
    const state = [corner.x, corner.y, width, fontSize, face, 'title', field.value].join(' ');

    if (state === this.placed) {
      return;
    }

    this.placed = state;
    field.style.textAlign = 'left';
    field.style.whiteSpace = 'pre';
    field.style.font = `${faceFont(face, fontSize, lineHeight)}, sans-serif`;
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

    const blocks = this.blocks();

    if (blocks?.open(key)) {
      this.key = key;
      return;
    }

    void blocks?.prepare();
    const runs = !arrow && fields.text.includes(RUN_MARK);

    if (runs && !runCode) {
      // Asked again at the frame that follows its code
      void loadRuns().then(() => blocks?.host.refresh());
      return;
    }

    if (!arrow) {
      void loadRuns();
    }

    const field =
      (runs ? runCode?.makeRunField() : undefined) ?? document.createElement('textarea');
    // An arrow that shows a formula is changed by it, not by what it gives
    field.value = (arrow ? this.blocks()?.labelInput(key) : undefined) ?? fields.text;
    this.opened = field.value;
    // A label in its line's colour, a brick's text in its colour's text shade
    // (docs/specs/diamond-and-colours.md), a colour of the board's own as it is (free-values.md)
    field.style.color = boardPaints.css(arrow ? COLOR_ROW : TEXT_ROW, fields.color);
    this.key = key;
    this.last = field.value;
    this.listen(field);
    field.focus({ preventScroll: true });
    // The content alone: its title stays (docs/specs/formulas-for-people.md, item 47)
    const title = titleLine(field.value);
    field.setSelectionRange(title.length, field.value.length);
    // "=" pressed on the object selected: as if it was typed here
    const starts = blocks?.startsWith(key);

    if (starts !== undefined) {
      field.value = title + starts;
      field.setSelectionRange(field.value.length, field.value.length);
      this.onInput();
    }
  }

  // A field put on the page as the one the text is written in
  private listen(field: TextField): void {
    field.className = 'brick-text-field';
    field.spellcheck = false;
    field.addEventListener('input', this.onInput);
    field.addEventListener('keydown', this.onKeyDown);
    field.addEventListener('blur', this.onBlur);
    field.addEventListener('wheel', this.onWheel, { passive: false });

    if (holdsRuns(field)) {
      field.onRun = (start, end) => {
        this.ahead = { typed: '', ended: false };
        this.formula(field, start, end);
      };
      field.onPasted = (data) => this.pasteLink(data);
    } else {
      field.addEventListener('paste', this.onPaste);
    }

    document.addEventListener('selectionchange', this.onSelectionChange);
    this.host.addEventListener('pointerdown', this.onAway, { capture: true });
    this.host.appendChild(field);
    this.field = field;
    this.placed = '';
  }

  // The field listened to no more, and gone with its layer
  private unlisten(field: TextField): void {
    field.removeEventListener('input', this.onInput);
    field.removeEventListener('keydown', this.onKeyDown);
    field.removeEventListener('blur', this.onBlur);
    field.removeEventListener('wheel', this.onWheel);
    document.removeEventListener('selectionchange', this.onSelectionChange);
    this.host.removeEventListener('pointerdown', this.onAway, { capture: true });
    field.remove();
    this.mirror?.remove();
    this.mirror = undefined;
    this.mirrored = '';
  }

  // The text written from now on in a field that can hold formulas, as it was and where its caret was
  private async holdRuns(): Promise<RunField | undefined> {
    const was = this.field;
    const code = runCode ?? (await loadRuns());
    const field = this.field;

    // Closed, or another text opened, since it was asked
    if (!field || field !== was) {
      return undefined;
    }

    if (holdsRuns(field)) {
      return field;
    }

    const next = code.makeRunField();
    const { value, selectionStart, selectionEnd } = field;
    next.value = value;
    next.style.color = field.style.color;
    this.unlisten(field);
    this.listen(next);
    next.focus({ preventScroll: true });
    next.setSelectionRange(selectionStart, selectionEnd);
    return next;
  }

  // Alt+=: the formula the caret is on or beside opened again, or a new one in place of what is selected
  private async formulaAtCaret(): Promise<void> {
    this.ahead = { typed: '', ended: false };
    const field = await this.holdRuns().catch(() => undefined);

    if (!field) {
      this.ahead = undefined;
      return;
    }

    const { selectionStart: start, selectionEnd: end } = field;
    let at = 0;

    for (const part of splitRuns(field.value)) {
      const next = at + (typeof part === 'string' ? part.length : runLength(field.value, at));

      if (typeof part !== 'string' && !part.link && at <= start && end <= next) {
        this.formula(field, at, next);
        return;
      }

      at = next;
    }

    this.formula(field, start, end);
  }

  // The editor of a formula open over the text, which it is put in once it is ended
  private formula(field: RunField, start: number, end: number): void {
    const blocks = this.blocks();
    const key = this.key;

    if (!blocks || key === undefined || this.among) {
      this.ahead = undefined;
      return;
    }

    const { ahead } = this;
    const whole = field.value;
    const [run] = splitRuns(whole.slice(start, end));
    const known = run !== undefined && typeof run !== 'string';
    this.among = true;
    void blocks.openAmong(key, {
      ...(known ? { of: run.id } : { typed: whole.slice(start, end) }),
      opened: () => {
        // The text closed since: what was typed is ended
        if (this.field !== field) {
          return ahead && { ...ahead, ended: true };
        }

        const kept = this.ahead;
        this.ahead = undefined;
        return kept;
      },
      place: () => {
        const box = this.host.getBoundingClientRect();
        const at = field.isConnected ? field.rectAt(start) : undefined;
        return at && { x: at.left - box.left, y: at.bottom - box.top, top: at.top - box.top };
      },
      ended: () => {
        this.among = false;
        this.ahead = undefined;

        if (this.field === field) {
          field.focus({ preventScroll: true });
          field.setSelectionRange(known ? end : start, end);
        }
      },
      put: (text) => {
        const at = start + text.length;

        if (this.field === field && field.value === whole) {
          this.replace(field, {
            text: whole.slice(0, start) + text + whole.slice(end),
            start: at,
            end: at,
          });
          return;
        }

        // The text closed since: written as it is now, where the caret was
        const now = blocks.host.fieldsOf(key)?.text;

        if (now !== undefined) {
          const there = now === whole ? end : Math.min(start, now.length);
          const first = now === whole ? start : there;
          blocks.host.write(key, now.slice(0, first) + text + now.slice(there), true);
        }
      },
    });
  }

  private close(): void {
    const field = this.field;

    if (!field) {
      this.key = undefined;
      this.blocks()?.close();
      return;
    }

    this.drop();
  }

  // The field taken off the page; kept: whether a formula typed in an arrow's label is, as it is not when
  // the blocks' editor goes on with it
  private drop(kept = true): void {
    const field = this.field;

    if (!field) {
      return;
    }

    // An arrow's value, or the formula typed in its label: the blocks' to keep
    const key = this.key;
    const blocks = this.blocks();

    if (kept && key !== undefined && isArrowKey(key) && blocks?.carries(key, field.value)) {
      blocks.label(key, field.value, this.opened);
    } else if (kept && key !== undefined && field.value !== this.opened) {
      void blocks?.readTitle(key, field.value);
    }

    this.field = undefined;
    this.key = undefined;
    this.early = undefined;
    this.links.close();
    const focused = document.activeElement === field;
    this.unlisten(field);
    this.among = false;
    this.ahead = undefined;
    // A formula still typed over it is kept
    blocks?.closeAmong();

    if (focused) {
      this.canvas.focus({ preventScroll: true });
    }
  }

  private readonly onInput = (): void => {
    const field = this.field;

    if (!field) {
      return;
    }

    if (!holdsRuns(field) && this.calculates(field)) {
      return;
    }

    // Kept once it is closed (drop): the server writes what the arrow shows
    if (
      this.key !== undefined &&
      isArrowKey(this.key) &&
      this.blocks()?.carries(this.key, field.value)
    ) {
      return;
    }

    // A style applied, or a marker typed at a line's start, makes a brick's text rich; a marker
    // that was there before does not (docs/specs/rich-text.md, Key functionality 3)
    const brick = this.key !== undefined && !isArrowKey(this.key);

    if (brick && !this.styling && this.key !== undefined && this.mayHold(this.key)) {
      const selection = { text: field.value, start: field.selectionStart, end: field.selectionEnd };
      const listed = typedList(selection, this.last, this.bricks.fieldsOf(this.key)?.rich === true);

      if (listed) {
        this.replace(field, listed);
        return;
      }

      this.typedLinks(field, selection);
    }

    const rich = brick && (this.styling || markedLines(field.value) > markedLines(this.last));
    const kept = this.selection.write(field.value, this.measure(), rich);
    this.last = kept;

    if (kept !== field.value) {
      field.value = kept;
    }
  };

  // What is typed leads somewhere: "@" opens the list, or it follows the letters typed after; a space or a line
  // after a web address makes it a link
  private typedLinks(field: TextField, { text, start }: TextSelection): void {
    const asked = askedAt(text, start);

    if (asked === undefined) {
      this.links.close();
    } else if (this.links.at === asked || (text[start - 1] === '@' && text !== this.last)) {
      this.links.at = asked;
      void this.ask(field);
    }

    const typed = /\s/u.test(text[start - 1] ?? '') && text.length > this.last.length;
    const address = typed ? addressAt(text, start - 1) : undefined;

    if (address) {
      void this.put(address.start, address.end, address.link);
    }
  }

  // The list shown at the "@" for what is typed after it, its field one that can hold a link
  private async ask(was: TextField): Promise<void> {
    const field = await this.holdRuns().catch(() => undefined);
    const at = this.links.at;
    const asked = field && askedAt(field.value, field.selectionStart);

    if (!field || at === undefined || asked !== at) {
      if (this.field === was || this.field === field) {
        this.links.close();
      }

      return;
    }

    this.links.show(
      this.host,
      field.value.slice(at + 1, field.selectionStart),
      field.rectAt(at),
      (link) => {
        void this.put(at, field.selectionStart, `${link} `);
      },
    );
  }

  // A part of the text, as it stood, written over with a link
  private async put(start: number, end: number, link: string): Promise<void> {
    const part = this.field?.value.slice(start, end);
    const field = await this.holdRuns().catch(() => undefined);

    if (!field || field.value.slice(start, end) !== part) {
      return;
    }

    const caret = field.selectionStart;
    // The caret keeps its letter; in what is written over, it goes on after the link
    const at = caret < start ? caret : start + link.length + Math.max(caret - end, 0);
    this.replace(field, {
      text: field.value.slice(0, start) + link + field.value.slice(end),
      start: at,
      end: at,
    });
  }

  // What is pasted is one web address: a link, over the words chosen when there are some
  private pasteLink(data: DataTransfer | null): boolean {
    const field = this.field;

    if (!field || this.key === undefined || isArrowKey(this.key) || !this.mayHold(this.key)) {
      return false;
    }

    const { selectionStart: start, selectionEnd: end } = field;
    const link = pastedLink(data, field.value.slice(start, end));

    if (link === undefined) {
      return false;
    }

    void (typeof link === 'string' ? Promise.resolve(link) : link).then((written) =>
      this.put(start, end, written),
    );
    return true;
  }

  // The text about to close: a web address just typed at the caret is a link too
  private endAddress(): void {
    const field = this.field;

    if (!field || this.key === undefined || isArrowKey(this.key) || !this.mayHold(this.key)) {
      return;
    }

    const { value, selectionStart: caret } = field;
    const address = value === this.opened ? undefined : addressAt(value, caret);

    if (address && field.selectionEnd === caret) {
      const text = value.slice(0, address.start) + address.link + value.slice(address.end);
      this.last = this.selection.write(text, this.measure(), true);
      field.value = this.last;
      this.opened = this.last;
    }
  }

  // A press out of the text closes it
  private readonly onAway = (event: PointerEvent): void => {
    if (event.target instanceof Node && this.field?.contains(event.target) !== true) {
      this.endAddress();
    }
  };

  // A formula typed before the blocks' code came: whether Enter ended it since, and F2 opened it again
  private early: { ended: boolean; again: boolean } | undefined;

  // "=" typed first: the block's editor takes the text, the field gone; `'=` is a text's "="
  private calculates(field: TextField): boolean {
    const key = this.key;

    if (key === undefined) {
      return false;
    }

    const title = titleLine(field.value);
    const content = field.value.slice(title.length);
    const before = this.last.slice(titleLine(this.last).length);

    if (!isArrowKey(key) && content.startsWith("'=") && !before.startsWith("'=")) {
      field.value = title + content.slice(1);
      field.setSelectionRange(title.length + 1, title.length + 1);
      return false;
    }

    const blocks = this.blocks();

    if (!blocks || !content.startsWith('=') || before.startsWith('=')) {
      return false;
    }

    // Typed faster than the editor's code came: a text until then, taken as it stands at that time
    if (!blocks.ready) {
      // Waited for already: an arrow's label comes here at each letter, and the one waiting takes
      // what is typed by then
      if (this.early) {
        return isArrowKey(key);
      }

      const was = this.last;
      const early = { ended: false, again: false };
      this.early = early;
      void blocks.prepare().then(() => {
        if (this.early === early) {
          this.early = undefined;
        }

        const typed = field.value.slice(titleLine(field.value).length);

        if (blocks.ready && this.field === field && typed.startsWith('=')) {
          // An arrow's label is not written while a formula is typed in it
          if (!isArrowKey(key)) {
            this.selection.write(was, this.measure());
          }

          this.calculate(key, typed);

          if (early.ended) {
            blocks.finish();
          }

          if (early.again) {
            this.selection.open(key);
          }
        }
      });
      return isArrowKey(key);
    }

    return this.calculate(key, content);
  }

  // The block's editor opened on what is typed, in place of the field
  private calculate(key: string, typed: string): boolean {
    if (!this.blocks()?.open(key, typed)) {
      return false;
    }

    // The text stays open for the selection, so that the brick is held and a press elsewhere closes it
    this.drop(false);
    this.key = key;
    return true;
  }

  // A key typed before the formula's editor is there is the formula's
  private typedAhead(event: KeyboardEvent): boolean {
    const { ahead } = this;

    // AltGr, which types "{" or "|" on many keyboards, says Ctrl and Alt too
    const types = event.getModifierState('AltGraph');

    if (!ahead || (!types && (event.ctrlKey || event.metaKey || event.altKey))) {
      return false;
    }

    if (event.key === 'Escape') {
      this.ahead = undefined;
    } else if (event.key === 'Enter') {
      ahead.ended = true;
    } else if (event.key === 'Backspace') {
      ahead.typed = ahead.typed.slice(0, -1);
    } else if (event.key.length === 1 && !ahead.ended) {
      ahead.typed += event.key;
    }

    event.preventDefault();
    event.stopPropagation();
    return true;
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (this.typedAhead(event)) {
      return;
    }

    if (!event.isComposing && !event.ctrlKey && !event.metaKey && this.links.key(event)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }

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
      this.endAddress();
      this.canvas.focus({ preventScroll: true });
      this.selection.close();
      return;
    }

    const field = this.field;

    // A formula typed faster than the blocks' code came: ended, then opened again, once it is there
    const { early } = this;

    if (
      early &&
      field?.value.slice(titleLine(field.value).length).startsWith('=') === true &&
      (event.key === 'Enter' || (early.ended && event.key === 'F2'))
    ) {
      event.preventDefault();
      early.ended = true;
      early.again = event.key === 'F2';
      return;
    }

    if (!field || this.key === undefined || isArrowKey(this.key)) {
      return;
    }

    if (formulaKey(event) && this.mayHold(this.key)) {
      event.preventDefault();
      void this.formulaAtCaret();
      return;
    }

    const style = styleKey(event);

    if (style) {
      event.preventDefault();
      this.applyStyle(style);
      return;
    }

    // Enter on a bullet of a rich text continues the list, or ends it on an empty bullet
    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.altKey &&
      this.bricks.fieldsOf(this.key)?.rich === true
    ) {
      const next = enterInList({
        text: field.value,
        start: field.selectionStart,
        end: field.selectionEnd,
      });

      if (next) {
        // The list goes on by itself, so no line is typed after a web address: it is a link here too
        const address = addressAt(field.value, field.selectionStart);
        event.preventDefault();
        this.replace(field, next);

        if (address) {
          void this.put(address.start, address.end, address.link);
        }
      }
    }
  };

  // Whether formulas may be put among the words of an object: not in a title nor a name of one line
  private mayHold(key: string): boolean {
    const shape = this.bricks.fieldsOf(key)?.shape;
    return shape !== undefined && shape !== SHAPE_FRAME && shape !== SHAPE_CARD;
  }

  // A text copied with its formulas: they are put with it
  private readonly onPaste = (event: ClipboardEvent): void => {
    if (this.pasteLink(event.clipboardData)) {
      event.preventDefault();
      return;
    }

    const text = runCode?.pasted(event.clipboardData) ?? '';

    if (!text.includes(RUN_MARK) || this.key === undefined || !this.mayHold(this.key)) {
      return;
    }

    event.preventDefault();
    void this.holdRuns().then((field) => {
      if (field) {
        const { value, selectionStart: start, selectionEnd: end } = field;
        const at = start + text.length;
        this.replace(field, {
          text: value.slice(0, start) + text + value.slice(end),
          start: at,
          end: at,
        });
      }
    });
  };

  // The caret moved in the field: whoever follows it told
  private readonly onSelectionChange = (): void => {
    if (this.field && document.activeElement === this.field) {
      this.onCaret?.();
    }
  };

  // The window or the page took the keyboard: the text is closed
  private readonly onBlur = (): void => {
    if (this.field && !this.among) {
      this.endAddress();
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
