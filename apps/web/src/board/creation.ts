// A brick drawn with the Rectangle tool (docs/specs/interface-shell.md, Key functionality 4), the
// Ellipse tool (docs/specs/ellipse.md), the Diamond tool (docs/specs/diamond-and-colours.md) or the
// Note tool (docs/specs/note.md): a press and a release within 3 px make a brick of 176 × 72 units
// (an ellipse 160 × 100, so its inscribed text holds a line or two; a diamond 200 × 120, for the
// same reason; a note 200 × 200) centred on the point; a drag beyond 3 px draws it from the press
// to the pointer, in any direction, its sides from 40 to 2 047 units. White, a thin solid border in
// Ink, an empty text of size M (a note yellow, borderless, its text of size L). Shown while dragging as
// the brick it will be; created at the release, following its text. The Text tool
// (docs/specs/free-text.md) makes a free text: a click puts its first line's top-left corner at the
// point, one line high and as wide as a short word, left-aligned, no fill and no border; a drag
// sets its width, as a resize by hand would, and it stays one line high until it is written. The
// Frame tool (docs/specs/frames.md) makes a frame: a click puts its top-left corner at the point,
// 800 × 600 units; a drag draws it as a box; white, a thin solid border in Grey, its title (its
// text) of size M, empty until written.
import {
  ALIGN_CENTER,
  ALIGN_LEFT,
  BORDER_NONE,
  BORDER_THIN,
  COLOR_INK,
  MAX_BRICK_SIDE,
  MIN_BRICK_SIDE,
  MIN_TEXT_SIDE,
  ORDER_TOP,
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  SHAPE_FRAME,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
  SHAPE_TEXT,
  NO_ROLE,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import type { Point } from './camera.js';
import { DRAG_THRESHOLD_PX, type PointerInput } from './selection.js';
import { FREE_TEXT_PADDING, LINE_HEIGHT_RATIO, textSizeOf } from './text-layout.js';

/** A brick made by a click: its width and height, in board units (the design's). */
export const CLICK_WIDTH = 176;
export const CLICK_HEIGHT = 72;

/** An ellipse made by a click: its width and height, in board units. */
export const ELLIPSE_CLICK_WIDTH = 160;
export const ELLIPSE_CLICK_HEIGHT = 100;

/** A diamond made by a click: its width and height, in board units. */
export const DIAMOND_CLICK_WIDTH = 200;
export const DIAMOND_CLICK_HEIGHT = 120;

/** A note made by a click: its side, in board units (docs/specs/note.md). */
export const NOTE_CLICK_SIDE = 200;

/** A frame made by a click: its width and height, in board units (docs/specs/frames.md). */
export const FRAME_CLICK_WIDTH = 800;
export const FRAME_CLICK_HEIGHT = 600;

/** A new frame's border colour: Grey (BRICK_COLORS[1]). */
export const FRAME_COLOR = 1;

/** A new brick's fill (white), border and text size (M). */
const NEW_FILL = 0;
const NEW_TEXT_SIZE = 1;

/** A new note's fill (yellow, BRICK_FILLS[4]) and text size (L); it has no border. */
export const NOTE_FILL = 4;
const NOTE_TEXT_SIZE = 2;

/**
 * newBrick
 *
 * Args:
 *   - from:    the press, on the board
 *   - to:      the pointer, on the board
 *   - dragged: whether it went beyond the drag threshold
 *   - shape:   SHAPE_RECTANGLE, SHAPE_ELLIPSE, SHAPE_NOTE, SHAPE_DIAMOND, SHAPE_TEXT or SHAPE_FRAME
 * Returns: the brick to create: centred on `from` at the click's size, or spanning from `from`
 * to `to` (its sides kept from 40 to 2 047 units, grown away from the press); a free text from
 * `from`, one line high; a frame clicked from its top-left corner at `from`
 */
export function newBrick(
  from: Point,
  to: Point,
  dragged: boolean,
  shape = SHAPE_RECTANGLE,
): BrickFields {
  if (shape === SHAPE_TEXT) {
    return newFreeText(from, to, dragged);
  }

  const note = shape === SHAPE_NOTE;
  const frame = shape === SHAPE_FRAME;
  const style = {
    fill: note ? NOTE_FILL : NEW_FILL,
    color: frame ? FRAME_COLOR : COLOR_INK,
    border: note ? BORDER_NONE : BORDER_THIN,
    dashed: false,
    text: '',
    textSize: note ? NOTE_TEXT_SIZE : NEW_TEXT_SIZE,
    align: frame ? ALIGN_LEFT : ALIGN_CENTER,
    shape,
    handSized: false,
    points: '',
    // On top of the board (docs/specs/stacking-order.md)
    order: ORDER_TOP,
    // Not turned (docs/specs/rotation.md)
    angle: 0,
  };

  if (!dragged && frame) {
    return {
      locked: false,
      role: NO_ROLE,
      image: '',
      x: from.x,
      y: from.y,
      width: FRAME_CLICK_WIDTH,
      height: FRAME_CLICK_HEIGHT,
      ...style,
      groups: [],
    };
  }

  if (!dragged) {
    const [width, height] =
      shape === SHAPE_ELLIPSE
        ? [ELLIPSE_CLICK_WIDTH, ELLIPSE_CLICK_HEIGHT]
        : shape === SHAPE_DIAMOND
          ? [DIAMOND_CLICK_WIDTH, DIAMOND_CLICK_HEIGHT]
          : note
            ? [NOTE_CLICK_SIDE, NOTE_CLICK_SIDE]
            : [CLICK_WIDTH, CLICK_HEIGHT];

    return {
      locked: false,
      role: NO_ROLE,
      image: '',
      x: from.x - width / 2,
      y: from.y - height / 2,
      width,
      height,
      ...style,
      groups: [],
    };
  }

  const side = (start: number, end: number): { at: number; size: number } => {
    const size = Math.min(Math.max(Math.abs(end - start), MIN_BRICK_SIDE), MAX_BRICK_SIDE);

    return { at: end < start ? start - size : start, size };
  };
  const across = side(from.x, to.x);
  const down = side(from.y, to.y);

  return {
    locked: false,
    role: NO_ROLE,
    image: '',
    x: across.at,
    y: down.at,
    width: across.size,
    height: down.size,
    ...style,
    groups: [],
  };
}

// A free text from the press: its text's top-left corner at the press, one line high; as wide as
// a short word for a click (its width then follows its text), or as the drag for one (sized by
// hand, its width kept)
function newFreeText(from: Point, to: Point, dragged: boolean): BrickFields {
  const fontSize = textSizeOf(NEW_TEXT_SIZE);
  const height = Math.ceil(fontSize * LINE_HEIGHT_RATIO + 2 * FREE_TEXT_PADDING);
  const clicked = Math.ceil(2 * fontSize + 2 * FREE_TEXT_PADDING + 0.01);
  const width = dragged
    ? Math.min(Math.max(Math.abs(to.x - from.x), MIN_TEXT_SIDE), MAX_BRICK_SIDE)
    : clicked;
  // A click puts the text, its padding within, at the point; a drag spans from the press
  const left = dragged ? (to.x < from.x ? from.x - width : from.x) : from.x - FREE_TEXT_PADDING;

  return {
    locked: false,
    role: NO_ROLE,
    image: '',
    x: left,
    y: dragged ? from.y : from.y - FREE_TEXT_PADDING,
    width,
    height,
    fill: NEW_FILL,
    color: COLOR_INK,
    border: BORDER_NONE,
    dashed: false,
    text: '',
    textSize: NEW_TEXT_SIZE,
    align: ALIGN_LEFT,
    shape: SHAPE_TEXT,
    handSized: dragged,
    points: '',
    order: ORDER_TOP,
    groups: [],
    angle: 0,
  };
}

/**
 * Creation
 *
 * Usage:  press(), move(), release() the left button with the Rectangle or the Ellipse tool;
 *         `drawing` is the brick shown while dragging; `onChange` is called whenever it changes.
 */
export class Creation {
  /** The brick being drawn, while dragging. */
  drawing: BrickFields | undefined;
  /** Called when the brick drawn changed, for a frame to be drawn. */
  onChange: () => void = () => undefined;

  private gesture: { from: Point; screen: Point; dragged: boolean; shape: number } | undefined;

  /** Whether a press is under way. */
  get busy(): boolean {
    return this.gesture !== undefined;
  }

  /**
   * press
   *
   * Args:    input: the left button pressed; shape: the brick's, by the tool (a rectangle when
   *          left out)
   */
  press(input: PointerInput, shape = SHAPE_RECTANGLE): void {
    this.gesture = { from: input.board, screen: input.screen, dragged: false, shape };
  }

  move(input: PointerInput): void {
    const gesture = this.gesture;

    if (!gesture) {
      return;
    }

    gesture.dragged ||= beyond(gesture.screen, input.screen);

    if (gesture.dragged) {
      this.drawing = newBrick(gesture.from, input.board, true, gesture.shape);
      this.onChange();
    }
  }

  /**
   * release
   *
   * Args:    input: the left button released
   * Returns: the brick to create, undefined when no press was under way
   */
  release(input: PointerInput): BrickFields | undefined {
    const gesture = this.gesture;

    if (!gesture) {
      return undefined;
    }

    const dragged = gesture.dragged || beyond(gesture.screen, input.screen);
    this.cancel();

    return newBrick(gesture.from, input.board, dragged, gesture.shape);
  }

  /** The brick being drawn dropped (Escape, another tool). */
  cancel(): void {
    this.gesture = undefined;

    if (this.drawing) {
      this.drawing = undefined;
      this.onChange();
    }
  }
}

// Whether the pointer went beyond the drag threshold from the press, on the screen
function beyond(from: Point, to: Point): boolean {
  return Math.hypot(to.x - from.x, to.y - from.y) > DRAG_THRESHOLD_PX;
}
