// The brick (docs/specs/brick.md): a rectangle, an ellipse (docs/specs/ellipse.md), a note
// (docs/specs/note.md) or a diamond (docs/specs/diamond-and-colours.md) with a fill, a colour, a
// border and a text, the unit of a board. The bricks of a board are held as columns of the same length, brick i being the i-th
// value of each, in drawing order: the seed generates them so, the bake and the chunks read them
// so, and a million of them fit in a few typed arrays.

/**
 * The fills a brick may have, 0xRRGGBB, by index: white, grey, blue, green, yellow, orange, pink,
 * violet (the "La brique" board of the design).
 */
export const BRICK_FILLS = [
  0xffffff, 0xeceef1, 0xdce8ff, 0xddf3e4, 0xfff1c2, 0xffe6d1, 0xfde0e6, 0xece3ff,
] as const;

/**
 * The colours a brick or an arrow may have (docs/specs/diamond-and-colours.md), 0xRRGGBB, by
 * index: Ink, Grey, Blue, Green, Amber, Orange, Red, Violet. A brick's border and an arrow's line
 * and heads take the colour; a text takes its darker shade, in BRICK_TEXT_COLORS, so it reads on
 * the colour's own fill. Ink, 0, is the look every brick and arrow had before.
 */
export const BRICK_COLORS = [
  0x3b4250, 0x868e9c, 0x3366d6, 0x2f9e5b, 0xd19a1a, 0xe8590c, 0xe03131, 0x7048e8,
] as const;

/** The texts' shades of BRICK_COLORS, by the same index. */
export const BRICK_TEXT_COLORS = [
  0x1d2128, 0x5c6370, 0x2b57b8, 0x237a46, 0x8f6610, 0xb8460a, 0xb32525, 0x5a38c2,
] as const;

/** The default colour, Ink. */
export const COLOR_INK = 0;

/** The colour of a border in Ink, 0xRRGGBB. */
export const BRICK_BORDER_COLOR = BRICK_COLORS[COLOR_INK];

/** The colour of a text in Ink, 0xRRGGBB. */
export const BRICK_TEXT_COLOR = BRICK_TEXT_COLORS[COLOR_INK];

/** The borders, by value: none, thin, thick; their widths, in board units. */
export const BORDER_NONE = 0;
export const BORDER_THIN = 1;
export const BORDER_THICK = 2;
export const BORDER_WIDTHS = [0, 1.5, 3] as const;

/**
 * The shapes a brick may have, by value: a rectangle, or the ellipse inscribed in the brick's box.
 * The box stays the brick's place and size whatever its shape.
 */
export const SHAPE_RECTANGLE = 0;
export const SHAPE_ELLIPSE = 1;
/** A note: a square-cornered slip with a shadow below it (docs/specs/note.md). */
export const SHAPE_NOTE = 2;
/** The diamond whose corners are the middles of the box's sides (docs/specs/diamond-and-colours.md). */
export const SHAPE_DIAMOND = 3;

/** The highest shape a brick may have. */
export const MAX_SHAPE = SHAPE_DIAMOND;

/** The text sizes, by value: S, M, L, XL; their font sizes, in board units. */
export const TEXT_SIZES = [12, 14, 18, 24] as const;

/** The smallest and the largest side of a brick, in board units. */
export const MIN_BRICK_SIDE = 40;
export const MAX_BRICK_SIDE = 2047;

/** The longest text of a brick, in characters (code points). */
export const MAX_TEXT_LENGTH = 500;

/**
 * Bricks
 *
 * Usage:  the bricks of a board or a chunk, as columns of the same length, in drawing order.
 * Fields:
 *   - x, y:          the top-left corner, in board units
 *   - width, height: the size, in board units (MIN_BRICK_SIDE to MAX_BRICK_SIDE)
 *   - fill:          the index of the fill in BRICK_FILLS
 *   - color:         the index of the colour in BRICK_COLORS (its border and its text)
 *   - border:        BORDER_NONE, BORDER_THIN or BORDER_THICK
 *   - dashed:        1 for a dashed border, 0 for a solid one
 *   - textSize:      the index of the text's size in TEXT_SIZES
 *   - shape:         SHAPE_RECTANGLE, SHAPE_ELLIPSE, SHAPE_NOTE or SHAPE_DIAMOND
 *   - handSized:     1 for a brick resized by hand, which no longer fits its text; 0 otherwise
 *   - text:          the text, MAX_TEXT_LENGTH characters at most
 */
export interface Bricks {
  readonly x: Float32Array<ArrayBuffer>;
  readonly y: Float32Array<ArrayBuffer>;
  readonly width: Float32Array<ArrayBuffer>;
  readonly height: Float32Array<ArrayBuffer>;
  readonly fill: Uint8Array<ArrayBuffer>;
  readonly color: Uint8Array<ArrayBuffer>;
  readonly border: Uint8Array<ArrayBuffer>;
  readonly dashed: Uint8Array<ArrayBuffer>;
  readonly textSize: Uint8Array<ArrayBuffer>;
  readonly shape: Uint8Array<ArrayBuffer>;
  readonly handSized: Uint8Array<ArrayBuffer>;
  readonly text: string[];
}

/**
 * allocateBricks
 *
 * Args:    count: the number of bricks, a non-negative integer
 * Returns: `count` bricks, every value zero and every text empty, for a writer to fill in place
 * Purpose: throws when the count is not a non-negative integer
 */
export function allocateBricks(count: number): Bricks {
  if (!Number.isInteger(count) || count < 0) {
    throw new RangeError(`Not a brick count: ${String(count)}`);
  }

  return {
    x: new Float32Array(count),
    y: new Float32Array(count),
    width: new Float32Array(count),
    height: new Float32Array(count),
    fill: new Uint8Array(count),
    color: new Uint8Array(count),
    border: new Uint8Array(count),
    dashed: new Uint8Array(count),
    textSize: new Uint8Array(count),
    shape: new Uint8Array(count),
    handSized: new Uint8Array(count),
    text: Array.from({ length: count }, () => ''),
  };
}
