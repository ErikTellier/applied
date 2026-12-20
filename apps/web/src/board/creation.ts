// A brick drawn with the Rectangle tool (docs/specs/interface-shell.md, Key functionality 4), the
// Ellipse tool (docs/specs/ellipse.md), the Diamond tool (docs/specs/diamond-and-colours.md) or the
// Note tool (docs/specs/note.md): a press and a release within 3 px make a brick of 176 × 72 units
// (an ellipse 160 × 100, so its inscribed text holds a line or two; a diamond 200 × 120, for the
// same reason; a note 200 × 200) centred on the point; a drag beyond 3 px draws it from the press
// to the pointer, in any direction, its sides from 8 to 32 000 units. White, a thin solid border in
// Ink, an empty text of size M (a note yellow, borderless, its text of size L). Shown while dragging as
// the brick it will be; created at the release, following its text. The Text tool
// (docs/specs/free-text.md) makes a free text: a click puts its first line's top-left corner at the
// point, one line high and as wide as a short word, left-aligned, no fill and no border; a drag
// sets its width, as a resize by hand would, and it stays one line high until it is written. The
// Frame tool (docs/specs/frames.md) makes a frame: a click puts its top-left corner at the point,
// 800 × 600 units; a drag draws it as a box; white, a thin solid border in Grey, its title (its
// text) of size M, empty until written. A tool's settings (docs/specs/whiteboard-shell.md, §4,
// tool-settings.ts) may change that look and the click's size: a NewBrickStyle laid over it. On a
// page that snaps to its grid (docs/specs/page-settings.md), a drag's corners land on it, and a
// click's brick has its top-left corner on it; Ctrl frees both (docs/specs/variables-and-prefabs.md, item 5).
import {
  ALIGN_CENTER,
  ALIGN_LEFT,
  BORDER_NONE,
  BORDER_THIN,
  COLOR_INK,
  MAX_BRICK_SIDE,
  MIN_HAND_SIDE,
  MIN_TEXT_SIDE,
  ORDER_TOP,
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  SHAPE_FRAME,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
  SHAPE_TEXT,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import type { Point } from './camera.js';
import type { SnapGrid } from './page-look.js';
import { DRAG_THRESHOLD_PX, type PointerInput } from './selection.js';
import { gridSide, onGrid } from './snap.js';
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

// No setting: the tool's own look
const NO_STYLE: NewBrickStyle = {};

/**
 * NewBrickStyle
 *
 * Usage:  what a tool's settings change in the brick it draws (tool-settings.ts), each left out
 *         for the tool's own: its fill, colour, border, dash, text size, alignment and look; its
 *         size for a click; `aspect`, width over height, kept by a drag (a frame's format).
 */
export interface NewBrickStyle {
  fill?: number;
  color?: number;
  border?: number;
  dashed?: boolean;
  textSize?: number;
  align?: number;
  look?: number;
  click?: { width: number; height: number };
  aspect?: number;
}

/**
 * newBrick
 *
 * Args:
 *   - from:    the press, on the board
 *   - to:      the pointer, on the board
 *   - dragged: whether it went beyond the drag threshold
 *   - shape:   SHAPE_RECTANGLE, SHAPE_ELLIPSE, SHAPE_NOTE, SHAPE_DIAMOND, SHAPE_TEXT or SHAPE_FRAME
 *   - style:   the tool's settings, over its own look (none: the tool's own)
 * Returns: the brick to create: centred on `from` at the click's size, or spanning from `from`
 * to `to` (its sides kept from 8 to 32 000 units, grown away from the press, its height following
 * its width when the style keeps an aspect); a free text from `from`, one line high; a frame
 * clicked from its top-left corner at `from`
 */
export function newBrick(
  from: Point,
  to: Point,
  dragged: boolean,
  shape = SHAPE_RECTANGLE,
  style: NewBrickStyle = NO_STYLE,
): BrickFields {
  if (shape === SHAPE_TEXT) {
    return newFreeText(from, to, dragged, style);
  }

  const note = shape === SHAPE_NOTE;
  const frame = shape === SHAPE_FRAME;
  const look = {
    fill: style.fill ?? (note ? NOTE_FILL : NEW_FILL),
    color: style.color ?? (frame ? FRAME_COLOR : COLOR_INK),
    border: style.border ?? (note ? BORDER_NONE : BORDER_THIN),
    dashed: style.dashed ?? false,
    text: '',
    textSize: style.textSize ?? (note ? NOTE_TEXT_SIZE : NEW_TEXT_SIZE),
    align: style.align ?? (frame ? ALIGN_LEFT : ALIGN_CENTER),
    shape,
    handSized: false,
    points: '',
    // On top of the board (docs/specs/stacking-order.md)
    order: ORDER_TOP,
    // Not turned (docs/specs/rotation.md)
    angle: 0,
    ...(style.look === undefined || style.look === 0 ? {} : { look: style.look }),
  };

  if (!dragged && frame) {
    return {
      locked: false,
      image: '',
      x: from.x,
      y: from.y,
      width: style.click?.width ?? FRAME_CLICK_WIDTH,
      height: style.click?.height ?? FRAME_CLICK_HEIGHT,
      ...look,
      groups: [],
    };
  }

  if (!dragged) {
    const [width, height] = style.click
      ? [style.click.width, style.click.height]
      : shape === SHAPE_ELLIPSE
        ? [ELLIPSE_CLICK_WIDTH, ELLIPSE_CLICK_HEIGHT]
        : shape === SHAPE_DIAMOND
          ? [DIAMOND_CLICK_WIDTH, DIAMOND_CLICK_HEIGHT]
          : note
            ? [NOTE_CLICK_SIDE, NOTE_CLICK_SIDE]
            : [CLICK_WIDTH, CLICK_HEIGHT];

    return {
      locked: false,
      image: '',
      x: from.x - width / 2,
      y: from.y - height / 2,
      width,
      height,
      ...look,
      groups: [],
    };
  }

  const side = (start: number, end: number): { at: number; size: number } => {
    const size = Math.min(Math.max(Math.abs(end - start), MIN_HAND_SIDE), MAX_BRICK_SIDE);

    return { at: end < start ? start - size : start, size };
  };
  const across = side(from.x, to.x);
  // A format's aspect: the height follows the width, on the side the drag went
  const down =
    style.aspect === undefined
      ? side(from.y, to.y)
      : side(from.y, from.y + (to.y < from.y ? -1 : 1) * Math.round(across.size / style.aspect));

  return {
    locked: false,
    image: '',
    x: across.at,
    y: down.at,
    width: across.size,
    height: down.size,
    ...look,
    groups: [],
  };
}

// A free text from the press: its text's top-left corner at the press, one line high; as wide as
// a short word for a click (its width then follows its text), or as the drag for one (sized by
// hand, its width kept)
function newFreeText(from: Point, to: Point, dragged: boolean, style: NewBrickStyle): BrickFields {
  const textSize = style.textSize ?? NEW_TEXT_SIZE;
  const fontSize = textSizeOf(textSize);
  const height = Math.ceil(fontSize * LINE_HEIGHT_RATIO + 2 * FREE_TEXT_PADDING);
  const clicked = Math.ceil(2 * fontSize + 2 * FREE_TEXT_PADDING + 0.01);
  const width = dragged
    ? Math.min(Math.max(Math.abs(to.x - from.x), MIN_TEXT_SIDE), MAX_BRICK_SIDE)
    : clicked;
  // A click puts the text, its padding within, at the point; a drag spans from the press
  const left = dragged ? (to.x < from.x ? from.x - width : from.x) : from.x - FREE_TEXT_PADDING;

  return {
    locked: false,
    image: '',
    x: left,
    y: dragged ? from.y : from.y - FREE_TEXT_PADDING,
    width,
    height,
    fill: NEW_FILL,
    color: style.color ?? COLOR_INK,
    border: BORDER_NONE,
    dashed: false,
    text: '',
    textSize,
    align: style.align ?? ALIGN_LEFT,
    shape: SHAPE_TEXT,
    handSized: dragged,
    points: '',
    order: ORDER_TOP,
    groups: [],
    angle: 0,
  };
}

// A press under way: where, on the board and on the screen, and what it draws
interface Gesture {
  from: Point;
  screen: Point;
  dragged: boolean;
  shape: number;
  style: NewBrickStyle;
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
  /** The grid the bricks drawn land on, when the page snaps to it. */
  grid: SnapGrid | undefined;

  // The press and the pointer on the grid, written again at each move
  private readonly from: Point = { x: 0, y: 0 };
  private readonly to: Point = { x: 0, y: 0 };
  private gesture: Gesture | undefined;

  /** Whether a press is under way. */
  get busy(): boolean {
    return this.gesture !== undefined;
  }

  /**
   * press
   *
   * Args:    input: the left button pressed; shape: the brick's, by the tool (a rectangle when
   *          left out); style: the tool's settings (none: its own look)
   */
  press(input: PointerInput, shape = SHAPE_RECTANGLE, style: NewBrickStyle = NO_STYLE): void {
    this.gesture = { from: input.board, screen: input.screen, dragged: false, shape, style };
  }

  move(input: PointerInput): void {
    const gesture = this.gesture;

    if (!gesture) {
      return;
    }

    gesture.dragged ||= beyond(gesture.screen, input.screen);

    if (gesture.dragged) {
      this.drawing = this.drawn(gesture, input);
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

    if (dragged) {
      return this.drawn(gesture, input);
    }

    const brick = newBrick(gesture.from, input.board, false, gesture.shape, gesture.style);
    const grid = input.ctrl === true ? undefined : this.grid;

    return grid
      ? {
          ...brick,
          x: onGrid(brick.x, grid.x, grid.step),
          y: onGrid(brick.y, grid.y, grid.step),
        }
      : brick;
  }

  // The brick a drag draws from the press to the pointer, both on the page's grid when it snaps
  // to it, its sides whole steps that are at least its least side
  private drawn(gesture: Gesture, input: PointerInput): BrickFields {
    const grid = input.ctrl === true ? undefined : this.grid;

    if (!grid) {
      return newBrick(gesture.from, input.board, true, gesture.shape, gesture.style);
    }

    const { from, to } = this;
    const least = gesture.shape === SHAPE_TEXT ? MIN_TEXT_SIDE : MIN_HAND_SIDE;
    from.x = onGrid(gesture.from.x, grid.x, grid.step);
    from.y = onGrid(gesture.from.y, grid.y, grid.step);
    to.x = cornerOnGrid(input.board.x, gesture.from.x, from.x, grid.x, grid.step, least);
    to.y = cornerOnGrid(input.board.y, gesture.from.y, from.y, grid.y, grid.step, least);

    return newBrick(from, to, true, gesture.shape, gesture.style);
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

// The pointer's place on the grid, on the side of the press it went: `from` is the press on the
// grid, `pressed` where it was
function cornerOnGrid(
  at: number,
  pressed: number,
  from: number,
  origin: number,
  step: number,
  least: number,
): number {
  // Held on its side of the press, whose place on the grid may lie past it
  const side = at < pressed ? Math.min(at, from - step / 2) : Math.max(at, from);

  return gridSide(side, from, origin, step, least);
}

// Whether the pointer went beyond the drag threshold from the press, on the screen
function beyond(from: Point, to: Point): boolean {
  return Math.hypot(to.x - from.x, to.y - from.y) > DRAG_THRESHOLD_PX;
}
