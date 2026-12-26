// A chunk of the board, as the seed bakes it and GET /v1/board/:version/chunks/:cx/:cy sends it
// (docs/specs/brick.md, Baked assets): the bricks whose top-left corner lies in one chunk of
// 16 × 16 cells (32 768 board units a side), in drawing order, 20 bytes a brick and its text.
//
// A header of 20 bytes (the magic "BRK1", the version, the count as uint32, the chunk's cx and cy
// as int32, all little-endian), then the columns of `count` values: the ids (uint32, each the
// difference from the one before, the first from 0: the bricks are in id order, so the
// differences are small and gzip well; docs/specs/live-layer.md), x, y, width, height (uint16),
// the texts' offsets (uint32, count + 1 of them: text i is the bytes from offset i to offset
// i + 1), cell, paint, style, lettering (uint8), then the texts, one block of UTF-8. `paint` (the column
// `fill`) holds the fill (bits 0–2) and the colour (bits 3–5, docs/specs/diamond-and-colours.md). A brick's corner is
// quantised to 1/32 unit from the chunk's origin, 20 bits a side: its 4 high bits name the cell
// (`cell` = cellY × 16 + cellX), its 16 low bits are `x` or `y`. The size is in 1/32 unit too.
// `style` holds the border (bits 0–1), dashed (bit 2), the text's size (bits 3–4) and the shape
// (bits 5–6, docs/specs/ellipse.md), and whether the brick was sized by hand (bit 7,
// docs/specs/note.md). `lettering` holds the text's size (bits 0–2), its alignment (bits 3–4) and
// whether the brick is a free text (bit 5) or a frame (bit 6, docs/specs/frames.md), whose style
// then holds a rectangle (docs/specs/free-text.md); versions 3 to 6 had no lettering, the size in
// style's bits 3–4, and version 7 no frame. The
// wider columns come first, so each stays aligned; the columns are views on the buffer, never copied.
// From version 9 (docs/specs/pencil.md) the lettering's bit 7 marks a brick drawn apart from the
// boxes, whose style's shape bits then hold its shape less SHAPE_STROKE (a stroke: 0), and the
// texts are followed by the strokes' points: zero to three bytes so the next column starts on a
// multiple of 4, the points' offsets (uint32, count + 1 of them, as the texts'), then their bytes
// (board.stroke.ts), none for a brick that is not a stroke.
// From version 10 (docs/specs/stacking-order.md) the bricks are in drawing order, by their order
// then their id: the ids are stored as they are (uint32), and the points are followed by zero to
// three bytes, then the orders (uint32, one a brick, 0 to MAX_ORDER).
// From version 11 (docs/specs/groups.md) the orders are followed by the bricks' groups: their
// offsets (uint32, count + 1 of them: brick i's groups are the ids from offset i to offset i + 1),
// then the groups' ids (uint32), from the outermost to the innermost, none for a brick in no group.
// From version 12 (docs/specs/rotation.md) the groups are followed by the bricks' angles (uint16,
// one a brick, in 1/ANGLE_STEPS of a turn).
// From version 14 (docs/specs/images.md) the angles are followed by zero to two bytes, so the next
// column starts on a multiple of 4, then the chunk's images: their count (uint32), their hashes
// (32 bytes each, the SHA-256 of the picture), their average colours (uint32, 0xRRGGBB), then one
// index into them a brick (uint16, NO_IMAGE_INDEX for a brick that is not an image).
// From version 15 (docs/specs/insides.md) the image indexes are followed by zero to three bytes, so
// the next column starts on a multiple of 4, then the frames' insides: their count (uint32), the
// index in the chunk of each frame that has one (uint32), its inside's id (uint32) and its scale
// (float32), one column after the other; a brick with no inside is not listed, so a chunk without
// one pays four bytes.
// From version 16 (docs/specs/container-layout.md) the insides are followed by the frames' layouts:
// their count (uint32), the index in the chunk of each frame that has one (uint32), then its layout,
// packed (uint32, board.layout.ts); a brick with no layout is not listed.
// From version 17 (docs/specs/shape-settings.md) the layouts are followed by the bricks' looks:
// their count (uint32), the index in the chunk of each brick whose look is not 0 (uint32), then its
// look, packed (uint16, board.look.ts), then zero or two bytes so the chunk ends on a multiple of 4;
// a brick with today's look is not listed. From version 18 (docs/specs/free-values.md) the looks are
// followed by the bricks painted in a board's own colours: their count (uint32), the index in the
// chunk of each brick whose fill or colour is FIRST_BOARD_COLOR or more (uint32), then its fill and
// its colour (uint8 each), then zero or two bytes so the chunk ends on a multiple of 4; such a
// brick's paint byte holds 0 in their place. From version 19 a look is a uint32. From version 20
// the paints are followed by the bricks of free sizes, laid out as the paints: the index of each
// brick whose border has a width of its own or whose text a size of its own, then that width in
// half units and that size's code (uint8 each, 0 for the preset's); such a brick's style
// holds the preset nearest its width, its lettering the preset of its size's band. From version 21
// (docs/specs/figma-like-pocs.md, the Storage) the sizes are followed by the bricks' extras: their
// count (uint32), the index of each brick with a font, a line height, a sizing, an image fit, a
// shadow or a dotted border (uint32), then four uint8 columns, its font, its line height, its
// sizing and its fit (bit 0 the image's fit, bit 1 a dotted border, whose style then says dashed),
// then its shadow (uint32); a brick with none is not listed. From version 21 an image index applies
// to any shape: a rectangle, an ellipse or a diamond filled with a picture has one too. From version
// 22 (docs/specs/stroke-colour.md) the extras are followed by the borders' own colours: their count
// (uint32), the index of each brick whose border has one (uint32), then that colour (uint8), then
// zero to three bytes so the chunk ends on a multiple of 4; its paint keeps its text's colour. From
// version 23 (docs/specs/layouts-without-limits.md) those colours are followed by the bricks with a
// side past MAX_USUAL_SIDE: their count (uint32), the index of each (uint32), their widths, then their
// heights (float32); such a brick's uint16 sides hold what they can, 65535 at most. The
// style's bit 3, written 0 from version 7 to the first
// chunks of version 17, marks a rich text (docs/specs/rich-text.md): a chunk written before reads
// as plain texts, so the version did not change. Before version 7 that bit was the text size's,
// and the style is read with bits 3–4 cleared.
import {
  ALIGN_CENTER,
  allocateBricks,
  BORDER_WIDTHS,
  isBorderWidth,
  isTextPx,
  DASH_DOTTED,
  hasImageFill,
  hasStrokeColor,
  NO_STROKE_COLOR,
  isLineHeight,
  isShadow,
  isSizing,
  MAX_FONT,
  MAX_IMAGE_FIT,
  MAX_ALIGN,
  FIRST_BOARD_COLOR,
  MAX_PAINT,
  type Bricks,
  MAX_BRICK_SIDE,
  MAX_USUAL_SIDE,
  MAX_GROUP_DEPTH,
  MAX_GROUP_ID,
  MAX_INSIDE_ID,
  MAX_INSIDE_SCALE,
  MIN_INSIDE_SCALE,
  NO_GROUPS,
  MAX_ORDER,
  MAX_SHAPE,
  ORDER_STEP,
  MAX_TEXT_LENGTH,
  MIN_STROKE_SIDE,
  NO_IMAGE,
  SHAPE_CARD,
  SHAPE_FRAME,
  SHAPE_IMAGE,
  SHAPE_STROKE,
  SHAPE_TABLE,
  SHAPE_GRID,
  isDatabaseBlock,
  SHAPE_TEXT,
  TEXT_SIZES,
} from './board.brick.js';
import { MAX_GRID_LENGTH } from './board.grid.js';
import { isLayout, NO_LAYOUT } from './board.layout.js';
import { isLook, lookRule, NO_LOOK } from './board.look.js';
import { hasRichText } from './board.rich-text.js';

/** The first four bytes of a chunk: "BRK1" in ASCII. */
export const CHUNK_MAGIC = 'BRK1';

/** The version of the format this codec reads and writes. */
export const CHUNK_VERSION = 24;

/**
 * The version before the stored parents (docs/specs/layouts-without-limits.md, step 2): none after
 * the large bricks, read as bricks in no frame.
 */
export const CHUNK_VERSION_BEFORE_PARENTS = 23;

/**
 * The version before the large bricks (docs/specs/layouts-without-limits.md): none after the
 * borders' colours, read as bricks of MAX_USUAL_SIDE at most.
 */
export const CHUNK_VERSION_BEFORE_LARGE = 22;

/**
 * The version before the borders' own colours (docs/specs/stroke-colour.md): none after the extras,
 * read as borders that follow their bricks' colour.
 */
export const CHUNK_VERSION_BEFORE_STROKE_COLORS = 21;

/**
 * The version before the extras (docs/specs/figma-like-pocs.md): no extras after the sizes, read
 * as bricks of today's font, line height, sizing, fit and shadow, none dotted.
 */
export const CHUNK_VERSION_BEFORE_EXTRAS = 20;

/**
 * The version before the free sizes (docs/specs/free-values.md): no sizes after the paints, read
 * as bricks of the presets' border widths.
 */
export const CHUNK_VERSION_BEFORE_SIZES = 19;

/**
 * The version before the looks of 32 bits (docs/specs/free-values.md): its looks uint16, read
 * widened; from version 19 a look is a uint32, a look of free values needing its bit 31.
 */
export const CHUNK_VERSION_BEFORE_WIDE_LOOKS = 18;

/**
 * The version before the board's own colours (docs/specs/free-values.md): no paints after the
 * looks, read as bricks of the theme's fills and colours.
 */
export const CHUNK_VERSION_BEFORE_PAINTS = 17;

/**
 * The version before the looks (docs/specs/shape-settings.md): no looks after the layouts, read as
 * bricks of today's look.
 */
export const CHUNK_VERSION_BEFORE_LOOKS = 16;

/**
 * The version before the layouts (docs/specs/container-layout.md): no layouts after the insides,
 * read as frames with none.
 */
export const CHUNK_VERSION_BEFORE_LAYOUTS = 15;

/**
 * The version before the insides (docs/specs/insides.md): no insides after the image indexes,
 * read as frames with none.
 */
export const CHUNK_VERSION_BEFORE_INSIDES = 14;

/**
 * The version before the images (docs/specs/images.md): no image table after the angles, read as
 * bricks that are not images.
 */
export const CHUNK_VERSION_BEFORE_IMAGES = 13;

/** A brick's image index when it is not an image. */
export const NO_IMAGE_INDEX = 0xffff;

/** The bytes of an image's hash in a chunk. */
export const IMAGE_HASH_BYTES = 32;

/**
 * The version before the locks (docs/specs/lock.md): the same layout, its paint's bit 6 always 0,
 * so it is read as bricks unlocked.
 */
export const CHUNK_VERSION_BEFORE_LOCKS = 12;

/**
 * The version before the angles (docs/specs/rotation.md): no angles after the groups, read as
 * bricks not turned.
 */
export const CHUNK_VERSION_BEFORE_ANGLES = 11;

/**
 * The version before the groups (docs/specs/groups.md): no groups after the orders, read as
 * bricks in no group.
 */
export const CHUNK_VERSION_BEFORE_GROUPS = 10;

/**
 * The version before the stacking order (docs/specs/stacking-order.md): the ids stored as their
 * differences, in increasing order, and no order column; read with the bricks' orders as their
 * places in the chunk, ORDER_STEP apart.
 */
export const CHUNK_VERSION_BEFORE_ORDER = 9;

/**
 * The version before the strokes (docs/specs/pencil.md): no points after the texts, the
 * lettering's bit 7 always 0, so it is read as version 9 of no stroke.
 */
export const CHUNK_VERSION_BEFORE_STROKES = 8;

/**
 * The version before the frames (docs/specs/frames.md): the same layout, its lettering bit 6
 * always 0, so it is read as version 8 of no frame.
 */
export const CHUNK_VERSION_BEFORE_FRAMES = 7;

/**
 * The version before the lettering column (docs/specs/free-text.md): 19 bytes a brick, the text's
 * size in style's bits 3–4, read as version 7 of centred texts and no free text.
 */
export const CHUNK_VERSION_BEFORE_LETTERING = 6;

/**
 * The version before the colours (docs/specs/diamond-and-colours.md): the same layout, its paint
 * bits 3–5 always 0, so it is read as version 6 of bricks in Ink.
 */
export const CHUNK_VERSION_BEFORE_COLORS = 5;

/**
 * The version before the bricks sized by hand (docs/specs/note.md): the same layout, its bit 7
 * always 0, so it is read as version 5 of bricks that follow their text.
 */
export const CHUNK_VERSION_BEFORE_HAND_SIZED = 4;

/**
 * The version before the shapes (docs/specs/ellipse.md): the same layout, its shape bits always 0,
 * so it is read as version 5 of rectangles alone. The chunks baked before are read so until baked
 * again, with no conversion.
 */
export const CHUNK_VERSION_BEFORE_SHAPES = 3;

/** The size of a chunk's header. */
export const CHUNK_HEADER_BYTES = 20;

/** The size of one brick across the columns, its text aside. */
export const CHUNK_BRICK_BYTES = 20;

/** One brick's bytes in the versions before the lettering column. */
export const CHUNK_BRICK_BYTES_BEFORE_LETTERING = 19;

/** The side of a cell, in board units. */
export const CELL_SIZE = 2048;

/** The cells a chunk holds a side: 256 cells, so `cell` fits in a byte. */
export const CHUNK_CELLS = 16;

/** The side of a chunk, in board units. */
export const CHUNK_SIZE = CELL_SIZE * CHUNK_CELLS;

/** The step of the positions and sizes, in board units. */
export const CHUNK_STEP = 1 / 32;

/**
 * The colour of the board under its bricks (0xRRGGBB): the front clears to it, the preview
 * tiles are painted on it, so they need no transparency.
 */
export const BOARD_BACKGROUND = 0xf8f9fa;

// Steps a chunk holds a side
const CHUNK_STEPS = CHUNK_SIZE / CHUNK_STEP;
const CELL_BITS = 16;
const CELL_MASK = 0xffff;

// The bits of `paint` (the column `fill`)
const FILL_MASK = 0b111;
const COLOR_SHIFT = 3;
const COLOR_MASK = 0b111;
const LOCKED_BIT = 6;

// The bits of `style`
const BORDER_MASK = 0b11;
const DASHED_BIT = 2;
const TEXT_SIZE_SHIFT = 3;
const TEXT_SIZE_MASK = 0b11;
const SHAPE_SHIFT = 5;
const SHAPE_MASK = 0b11;
const HAND_SIZED_BIT = 7;
const RICH_BIT = 3;

// The bits of `lettering`
export const LETTERING_SIZE_MASK = 0b111;
const ALIGN_SHIFT = 3;
const ALIGN_MASK = 0b11;
// The alignment no text has, which says a brick is a grid (its columns have their own): the board's
// shaders, which do not read it, draw its box as a rectangle's
const GRID_ALIGN = 0b11;
const FREE_TEXT_BIT = 5;
const FRAME_BIT = 6;
const APART_BIT = 7;

// The byte offsets of the header's fields
const VERSION_OFFSET = 4;
const COUNT_OFFSET = 8;
const CX_OFFSET = 12;
const CY_OFFSET = 16;

const encoder = new TextEncoder();
// A text's own first character may be U+FEFF, which a decoder drops unless told
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/**
 * Chunk
 *
 * Usage:  a decoded chunk: its place and its columns, views on the encoded buffer (but `id`
 * before version 10, the bricks' ids added up from their differences, and `order` before it).
 * Its bricks are in drawing order: by order, then by id (docs/specs/stacking-order.md). Brick i lies
 * at chunk origin + cell origin + (x[i], y[i]) × CHUNK_STEP, of size (width[i], height[i]) ×
 * CHUNK_STEP; its text is textBytes from textOffsets[i] to textOffsets[i + 1], its points
 * pointBytes from pointOffsets[i] to pointOffsets[i + 1]. `lettering` is a view on the buffer from
 * version 7, and built from style for the versions before; the points are views from version 9,
 * and empty before.
 */
export interface Chunk {
  readonly cx: number;
  readonly cy: number;
  readonly count: number;
  readonly id: Uint32Array<ArrayBuffer>;
  readonly x: Uint16Array<ArrayBuffer>;
  readonly y: Uint16Array<ArrayBuffer>;
  readonly width: Uint16Array<ArrayBuffer>;
  readonly height: Uint16Array<ArrayBuffer>;
  readonly textOffsets: Uint32Array<ArrayBuffer>;
  readonly cell: Uint8Array<ArrayBuffer>;
  readonly fill: Uint8Array<ArrayBuffer>;
  readonly style: Uint8Array<ArrayBuffer>;
  readonly lettering: Uint8Array<ArrayBuffer>;
  readonly textBytes: Uint8Array<ArrayBuffer>;
  readonly pointOffsets: Uint32Array<ArrayBuffer>;
  readonly pointBytes: Uint8Array<ArrayBuffer>;
  readonly order: Uint32Array<ArrayBuffer>;
  readonly groupOffsets: Uint32Array<ArrayBuffer>;
  readonly groupIds: Uint32Array<ArrayBuffer>;
  readonly angle: Uint16Array<ArrayBuffer>;
  /** The chunk's images' hashes, IMAGE_HASH_BYTES each (docs/specs/images.md). */
  readonly imageHashes: Uint8Array<ArrayBuffer>;
  /** The chunk's images' average colours, 0xRRGGBB, one an image. */
  readonly imageAverages: Uint32Array<ArrayBuffer>;
  /** Each brick's index into the images, NO_IMAGE_INDEX for none. */
  readonly imageIndex: Uint16Array<ArrayBuffer>;
  /**
   * The frames that have an inside (docs/specs/insides.md): the brick's index in the chunk, its
   * inside's id and its scale, one entry each, empty for a chunk with none.
   */
  readonly insides: ChunkInsides;
  /**
   * The frames that have a layout (docs/specs/container-layout.md): the brick's index in the chunk
   * and its layout, packed, one entry each, empty for a chunk with none.
   */
  readonly layouts: ChunkLayouts;
  /**
   * The bricks whose look is not 0 (docs/specs/shape-settings.md): the brick's index in the chunk
   * and its look, packed, one entry each, empty for a chunk with none.
   */
  readonly looks: ChunkLooks;
  /**
   * The bricks painted in a board's own colours (docs/specs/free-values.md): the brick's index in
   * the chunk, and its fill and colour (two bytes a brick), empty for a chunk with none.
   */
  readonly paints: ChunkPaints;
  /**
   * The bricks of free sizes (docs/specs/free-values.md): the brick's index in the chunk, and its
   * border's own width in half units and its text's own size's code, each 0 for its
   * preset's (two bytes a brick), empty for a chunk with none. Laid out as the paints.
   */
  readonly sizes: ChunkPaints;
  /**
   * The bricks with extras (docs/specs/figma-like-pocs.md): the brick's index in the chunk, its
   * font, line height, sizing, fit (bit 0 the image's, bit 1 a dotted border) and shadow, empty
   * for a chunk with none.
   */
  readonly extras: ChunkExtras;
  /**
   * The bricks whose border has a colour of its own (docs/specs/stroke-colour.md): the brick's
   * index in the chunk and that colour, empty for a chunk with none.
   */
  readonly strokeColors: ChunkStrokeColors;
  /**
   * The bricks with a side past MAX_USUAL_SIDE (docs/specs/layouts-without-limits.md): the brick's
   * index in the chunk, and its width and height in board units, empty for a chunk with none.
   */
  readonly large: ChunkLarge;
  /**
   * The bricks with a parent, the frames that clip, the bricks with layout settings past the packed
   * ones (docs/specs/layouts-without-limits.md, steps 2 to 4), those hidden and those named
   * (docs/specs/layers-and-modes.md): the brick's index in the chunk, its frame's id (0 for none),
   * the PLACING bits, the settings, the name and the look's settings (docs/specs/inspector-looks.md),
   * '' for none, empty for a chunk with none.
   */
  readonly parents: ChunkParents;
}

/**
 * ChunkParents
 *
 * Usage:  the frames holding a chunk's bricks, as columns of the same length, by increasing index.
 */
export interface ChunkParents {
  readonly index: Uint32Array<ArrayBuffer>;
  readonly id: Uint32Array<ArrayBuffer>;
  readonly placing: Uint8Array<ArrayBuffer>;
  readonly more: readonly string[];
  readonly name: readonly string[];
  readonly style: readonly string[];
  readonly definition: readonly string[];
}

/**
 * ChunkParents' placing bits: a child its frame's layout leaves where it is; a frame that clips; a
 * brick with layout settings past the packed ones, kept after the parents (board.layout-more.ts); a
 * brick hidden; one with a name, kept after its settings; one whose look says more than its columns,
 * kept after its name (board.style-more.ts); a table, an enum or a group with its definition, kept
 * last, its length on four bytes (docs/specs/database-diagram.md). A chunk without one is byte for
 * byte what it was before that bit, so the version did not change.
 */
export const PLACING_ABSOLUTE = 1;
export const PLACING_CLIP = 2;
export const PLACING_MORE = 4;
export const PLACING_HIDDEN = 8;
export const PLACING_NAMED = 16;
export const PLACING_STYLED = 32;
export const PLACING_DEFINED = 64;

/**
 * ChunkLarge
 *
 * Usage:  the sizes of a chunk's large bricks, as three columns of the same length.
 */
export interface ChunkLarge {
  readonly index: Uint32Array<ArrayBuffer>;
  readonly width: Float32Array<ArrayBuffer>;
  readonly height: Float32Array<ArrayBuffer>;
}

/**
 * ChunkStrokeColors
 *
 * Usage:  the borders' own colours of a chunk's bricks, as two columns of the same length.
 */
export interface ChunkStrokeColors {
  readonly index: Uint32Array<ArrayBuffer>;
  readonly color: Uint8Array<ArrayBuffer>;
}

/**
 * ChunkExtras
 *
 * Usage:  the extras of a chunk's bricks (version 21): their indexes, then one value each a
 *         column, in the same order.
 */
export interface ChunkExtras {
  readonly index: Uint32Array<ArrayBuffer>;
  readonly font: Uint8Array<ArrayBuffer>;
  readonly lineHeight: Uint8Array<ArrayBuffer>;
  readonly sizing: Uint8Array<ArrayBuffer>;
  readonly fit: Uint8Array<ArrayBuffer>;
  readonly shadow: Uint32Array<ArrayBuffer>;
}

/** The bit of an extra's fit that marks a dotted border, its bit 0 the image's fit. */
export const DOTTED_FIT_BIT = 1;

/**
 * ChunkPaints
 *
 * Usage:  the fills and colours of a chunk's bricks painted in a board's own colours: the bricks'
 *         indexes, and their fill and colour, two bytes each, in the same order.
 */
export interface ChunkPaints {
  readonly index: Uint32Array<ArrayBuffer>;
  readonly pair: Uint8Array<ArrayBuffer>;
}

/**
 * ChunkLooks
 *
 * Usage:  the looks of a chunk's bricks, as two columns of the same length.
 */
export interface ChunkLooks {
  readonly index: Uint32Array<ArrayBuffer>;
  readonly look: Uint32Array<ArrayBuffer>;
}

/**
 * ChunkLayouts
 *
 * Usage:  the layouts of a chunk's frames, as two columns of the same length.
 */
export interface ChunkLayouts {
  readonly index: Uint32Array<ArrayBuffer>;
  readonly layout: Uint32Array<ArrayBuffer>;
}

/**
 * ChunkInsides
 *
 * Usage:  the insides of a chunk's frames, as three columns of the same length.
 */
export interface ChunkInsides {
  readonly index: Uint32Array<ArrayBuffer>;
  readonly id: Uint32Array<ArrayBuffer>;
  readonly scale: Float32Array<ArrayBuffer>;
}

/**
 * chunkOf
 *
 * Args:    x, y: a board point
 * Returns: the chunk holding it
 */
export function chunkOf(x: number, y: number): { cx: number; cy: number } {
  return { cx: Math.floor(x / CHUNK_SIZE), cy: Math.floor(y / CHUNK_SIZE) };
}

/**
 * paintOf, paintParts
 *
 * Usage:  a brick's fill and colour packed in one byte, the chunk's `fill` column, and back; bit
 *         6 marks a locked brick (docs/specs/lock.md).
 */
export function paintOf(fill: number, color: number, locked = 0): number {
  return (fill & FILL_MASK) | ((color & COLOR_MASK) << COLOR_SHIFT) | ((locked & 1) << LOCKED_BIT);
}

export function paintParts(paint: number): { fill: number; color: number; locked: number } {
  return {
    fill: paint & FILL_MASK,
    color: (paint >>> COLOR_SHIFT) & COLOR_MASK,
    locked: (paint >>> LOCKED_BIT) & 1,
  };
}

/**
 * styleOf, styleParts
 *
 * Usage:  a brick's border, dashed, text size, shape, hand-sized flag and rich flag packed in one
 * byte, and back. The rich flag (docs/specs/rich-text.md) is bit 3, the text size's low bit before
 * version 7: a chunk of a version before the lettering column has its style read with the size's
 * bits cleared, so it holds no rich text; from version 7 the text size is the lettering's and
 * styleParts' textSize is not read.
 */
export function styleOf(
  border: number,
  dashed: number,
  textSize: number,
  shape = 0,
  handSized = 0,
  rich = 0,
): number {
  return (
    (border & BORDER_MASK) |
    ((dashed & 1) << DASHED_BIT) |
    ((textSize & TEXT_SIZE_MASK) << TEXT_SIZE_SHIFT) |
    ((rich & 1) << RICH_BIT) |
    ((shape & SHAPE_MASK) << SHAPE_SHIFT) |
    ((handSized & 1) << HAND_SIZED_BIT)
  );
}

export function styleParts(style: number): {
  border: number;
  dashed: number;
  textSize: number;
  shape: number;
  handSized: number;
  rich: number;
} {
  return {
    border: style & BORDER_MASK,
    dashed: (style >>> DASHED_BIT) & 1,
    textSize: (style >>> TEXT_SIZE_SHIFT) & TEXT_SIZE_MASK,
    shape: (style >>> SHAPE_SHIFT) & SHAPE_MASK,
    handSized: (style >>> HAND_SIZED_BIT) & 1,
    rich: (style >>> RICH_BIT) & 1,
  };
}

/**
 * letteringOf, letteringParts
 *
 * Usage:  a brick's text size, alignment, free-text flag and frame flag (docs/specs/frames.md)
 * packed in one byte, the chunk's `lettering` column (and the GPU instance's spare byte), and back;
 * `apart` marks a brick drawn apart from the boxes, a stroke (docs/specs/pencil.md).
 */
export function letteringOf(
  textSize: number,
  align: number,
  free: number,
  frame = 0,
  apart = 0,
): number {
  return (
    (textSize & LETTERING_SIZE_MASK) |
    ((align & ALIGN_MASK) << ALIGN_SHIFT) |
    ((free & 1) << FREE_TEXT_BIT) |
    ((frame & 1) << FRAME_BIT) |
    ((apart & 1) << APART_BIT)
  );
}

export function letteringParts(lettering: number): {
  textSize: number;
  align: number;
  free: number;
  frame: number;
  apart: number;
} {
  const align = (lettering >>> ALIGN_SHIFT) & ALIGN_MASK;

  return {
    textSize: lettering & LETTERING_SIZE_MASK,
    align: align === GRID_ALIGN ? ALIGN_CENTER : align,
    free: (lettering >>> FREE_TEXT_BIT) & 1,
    frame: (lettering >>> FRAME_BIT) & 1,
    apart: (lettering >>> APART_BIT) & 1,
  };
}

/**
 * shapeBytes
 *
 * Args:    shape: a brick's
 * Returns: the shape's part of its lettering (the free text's, the frame's and the apart flags)
 *          and of its style (its two shape bits), as a chunk and the GPU instance hold them
 */
export function shapeBytes(shape: number): {
  free: number;
  frame: number;
  apart: number;
  bits: number;
} {
  // A grid is a rectangle; its lettering's alignment says what it is (shapeAlign)
  if (shape === SHAPE_GRID) {
    return { free: 0, frame: 0, apart: 0, bits: 0 };
  }

  // A table and an enum are both free and apart, a pair no other brick has; their style bits 0 and 2
  // are those the shader draws no picture nor card for
  if (isDatabaseBlock(shape)) {
    return { free: 1, frame: 0, apart: 1, bits: (shape - SHAPE_TABLE) << 1 };
  }

  if (shape >= SHAPE_STROKE) {
    return { free: 0, frame: 0, apart: 1, bits: shape - SHAPE_STROKE };
  }

  return {
    free: shape === SHAPE_TEXT ? 1 : 0,
    frame: shape === SHAPE_FRAME ? 1 : 0,
    apart: 0,
    bits: shape === SHAPE_TEXT || shape === SHAPE_FRAME ? 0 : shape,
  };
}

/**
 * shapeAlign
 *
 * Args:    shape, align: a brick's
 * Returns: the alignment its lettering holds: its own, or for a grid the one that says it is a grid
 */
export function shapeAlign(shape: number, align: number): number {
  return shape === SHAPE_GRID ? GRID_ALIGN : align;
}

/**
 * letteringShape
 *
 * Args:    lettering, style: a brick's two bytes, as a chunk or the GPU instance holds them
 * Returns: its shape: SHAPE_TEXT or SHAPE_FRAME when its lettering says so, SHAPE_STROKE and up
 * for a brick drawn apart, else the style's
 */
export function letteringShape(lettering: number, style: number): number {
  if (((lettering >>> ALIGN_SHIFT) & ALIGN_MASK) === GRID_ALIGN) {
    return SHAPE_GRID;
  }

  if (((lettering >>> APART_BIT) & 1) !== 0) {
    if (((lettering >>> FREE_TEXT_BIT) & 1) !== 0) {
      return SHAPE_TABLE + ((style >>> (SHAPE_SHIFT + 1)) & 1);
    }

    return SHAPE_STROKE + ((style >>> SHAPE_SHIFT) & SHAPE_MASK);
  }

  if (((lettering >>> FREE_TEXT_BIT) & 1) !== 0) {
    return SHAPE_TEXT;
  }

  if (((lettering >>> FRAME_BIT) & 1) !== 0) {
    return SHAPE_FRAME;
  }

  return (style >>> SHAPE_SHIFT) & SHAPE_MASK;
}

// The longest text of a brick: a grid's holds its cells
const mostOf = (shape: number): number =>
  shape === SHAPE_GRID ? MAX_GRID_LENGTH : MAX_TEXT_LENGTH;

/**
 * encodeChunk
 *
 * Args:
 *   - cx, cy: the chunk
 *   - bricks: its bricks, in drawing order, each with its top-left corner in the chunk
 *   - ids:    their ids; the bricks by order (bricks.order), then by id
 *
 * Returns: the chunk in its binary format, positions and sizes rounded to the nearest 1/32 unit
 * Purpose: the bakes; throws when a brick lies outside the chunk or breaks a brick's limits
 * (size, fill, border, text size, text length, order), or when they are out of drawing order
 */
export function encodeChunk(
  cx: number,
  cy: number,
  bricks: Bricks,
  ids: ArrayLike<number>,
): ArrayBuffer {
  const count = bricks.x.length;

  if (ids.length !== count) {
    throw new RangeError(`${String(ids.length)} ids for ${String(count)} bricks.`);
  }

  const texts = bricks.text.map((text, i) => {
    // Code points, as the server counts them (a Rust char)
    // eslint-disable-next-line @typescript-eslint/no-misused-spread -- code points are what is counted
    if (text.length > MAX_TEXT_LENGTH && [...text].length > mostOf(at(bricks.shape, i))) {
      throw new RangeError(
        `Brick ${String(i)}: a text longer than ${String(mostOf(at(bricks.shape, i)))}.`,
      );
    }

    return encoder.encode(text);
  });
  const textLength = texts.reduce((sum, bytes) => sum + bytes.length, 0);
  const pointLength = bricks.points.reduce((sum, bytes) => sum + bytes.length, 0);
  const pointsAt = pointOffsetsAt(count, textLength);
  const orderAt = orderOffsetAt(pointsAt, count, pointLength);
  const groupLength = bricks.groups.reduce((sum, groups, i) => {
    if (
      groups.length > MAX_GROUP_DEPTH ||
      groups.some((id) => !Number.isInteger(id) || id < 1 || id > MAX_GROUP_ID)
    ) {
      throw new RangeError(`Brick ${String(i)}: no such groups ${groups.join(', ')}.`);
    }

    return sum + groups.length;
  }, 0);
  // The chunk's images, each once, in the order the bricks name them
  const images = new Map<string, number>();

  bricks.image.forEach((hash, i) => {
    const shape = at(bricks.shape, i);
    const image = shape === SHAPE_IMAGE;
    const held = hash !== NO_IMAGE;

    // An image has a picture; a box's shape may (docs/specs/shadow-and-image-fill.md)
    if (
      (image && !held) ||
      (held && !image && !hasImageFill(shape)) ||
      (held && !/^[0-9a-f]{64}$/.test(hash))
    ) {
      throw new RangeError(`Brick ${String(i)}: no such image ${hash}.`);
    }

    if (held && !images.has(hash)) {
      images.set(hash, at(bricks.imageAverage, i));
    }
  });

  if (images.size >= NO_IMAGE_INDEX) {
    throw new RangeError(`A chunk of ${String(images.size)} images.`);
  }

  // The cards with an inside, their page's region, in the chunk's order
  // (docs/specs/page-cards-tile.md)
  const insides: number[] = [];

  for (let i = 0; i < count; i++) {
    const inside = at(bricks.inside, i);

    if (inside === 0) {
      continue;
    }

    const scale = at(bricks.insideScale, i);

    if (
      at(bricks.shape, i) !== SHAPE_CARD ||
      !Number.isInteger(inside) ||
      inside < 0 ||
      inside > MAX_INSIDE_ID ||
      !(scale >= MIN_INSIDE_SCALE && scale <= MAX_INSIDE_SCALE)
    ) {
      throw new RangeError(`Brick ${String(i)}: no such inside ${String(inside)}.`);
    }

    insides.push(i);
  }

  // The frames with a layout, in the chunk's order
  const layouts: number[] = [];

  for (let i = 0; i < count; i++) {
    const layout = at(bricks.layout, i);

    if (layout === NO_LAYOUT) {
      continue;
    }

    if (at(bricks.shape, i) !== SHAPE_FRAME || !isLayout(layout)) {
      throw new RangeError(`Brick ${String(i)}: no such layout ${String(layout)}.`);
    }

    layouts.push(i);
  }

  // The bricks with a look, in the chunk's order
  const looks: number[] = [];

  for (let i = 0; i < count; i++) {
    const look = at(bricks.look, i);

    if (look === NO_LOOK) {
      continue;
    }

    if (!isLook(look) || lookRule(at(bricks.shape, i), look) !== undefined) {
      throw new RangeError(`Brick ${String(i)}: no such look ${String(look)}.`);
    }

    looks.push(i);
  }

  // The bricks painted in a board's own colours, in the chunk's order
  const paints: number[] = [];

  for (let i = 0; i < count; i++) {
    if (at(bricks.fill, i) >= FIRST_BOARD_COLOR || at(bricks.color, i) >= FIRST_BOARD_COLOR) {
      paints.push(i);
    }
  }

  // The bricks of free sizes, in the chunk's order (docs/specs/free-values.md)
  const sizes: number[] = [];

  for (let i = 0; i < count; i++) {
    const width = at(bricks.borderWidth, i);
    const px = at(bricks.textPx, i);

    if (!isBorderWidth(at(bricks.border, i), width)) {
      throw new RangeError(`Brick ${String(i)}: no such border width.`);
    }

    if (!isTextPx(px)) {
      throw new RangeError(`Brick ${String(i)}: no such text size.`);
    }

    if (width !== 0 || px !== 0) {
      sizes.push(i);
    }
  }

  // The bricks with extras, in the chunk's order (docs/specs/figma-like-pocs.md)
  const extras: number[] = [];

  for (let i = 0; i < count; i++) {
    const font = at(bricks.font, i);
    const lineHeight = at(bricks.lineHeight, i);
    const sizing = at(bricks.sizing, i);
    const fit = at(bricks.imageFit, i);
    const shadow = at(bricks.shadow, i);

    if (
      font > MAX_FONT ||
      !isLineHeight(lineHeight) ||
      !isSizing(sizing) ||
      fit > MAX_IMAGE_FIT ||
      (fit !== 0 && !hasImageFill(at(bricks.shape, i))) ||
      !isShadow(shadow)
    ) {
      throw new RangeError(`Brick ${String(i)}: no such font, line height, sizing, fit or shadow.`);
    }

    if (
      font !== 0 ||
      lineHeight !== 0 ||
      sizing !== 0 ||
      fit !== 0 ||
      shadow !== 0 ||
      at(bricks.dashed, i) === DASH_DOTTED
    ) {
      extras.push(i);
    }
  }

  // The bricks whose border has a colour of its own, in the chunk's order
  // (docs/specs/stroke-colour.md)
  const strokeColors: number[] = [];

  for (let i = 0; i < count; i++) {
    const color = at(bricks.strokeColor, i);

    if (color === NO_STROKE_COLOR) {
      continue;
    }

    if (!hasStrokeColor(at(bricks.shape, i))) {
      throw new RangeError(`Brick ${String(i)}: no colour of its own for its border.`);
    }

    strokeColors.push(i);
  }

  // The bricks too large for their uint16 sides, in the chunk's order
  // (docs/specs/layouts-without-limits.md)
  const large: number[] = [];

  for (let i = 0; i < count; i++) {
    if (Math.max(at(bricks.width, i), at(bricks.height, i)) > MAX_USUAL_SIDE) {
      large.push(i);
    }
  }

  // The bricks a frame holds, the frames that clip, the layouts' settings past the packed ones
  // (docs/specs/layouts-without-limits.md), the bricks hidden and the named ones
  // (docs/specs/layers-and-modes.md), in the chunk's order
  const parents: number[] = [];
  const mores: { bytes: Uint8Array; size: 2 | 4 }[] = [];
  let moreLength = 0;

  for (let i = 0; i < count; i++) {
    const more = bricks.layoutMore[i] ?? '';
    const name = bricks.name[i] ?? '';
    const style = bricks.styleMore[i] ?? '';
    const definition = bricks.definitions.get(i) ?? '';

    if (
      at(bricks.parent, i) !== 0 ||
      at(bricks.clip, i) !== 0 ||
      at(bricks.hidden, i) !== 0 ||
      more !== '' ||
      name !== '' ||
      style !== '' ||
      definition !== ''
    ) {
      parents.push(i);
    }

    for (const [text, size] of [
      [more, 2],
      [name, 2],
      [style, 2],
      [definition, 4],
    ] as const) {
      if (text !== '') {
        const bytes = new TextEncoder().encode(text);
        mores.push({ bytes, size });
        moreLength += size + bytes.length;
      }
    }
  }

  const tableAt = imageTableAt(orderAt, count, groupLength);
  const insidesAt = insideTableAt(imagesEnd(tableAt, count, images.size));
  const layoutsAt = insidesEnd(insidesAt, insides.length);
  const looksAt = layoutsEnd(layoutsAt, layouts.length);
  const paintsAt = looksEnd(looksAt, looks.length, true);
  const sizesAt = paintsEnd(paintsAt, paints.length);
  const extrasAt = paintsEnd(sizesAt, sizes.length);
  const strokeColorsAt = extrasEnd(extrasAt, extras.length);
  const largeAt = strokeColorsEnd(strokeColorsAt, strokeColors.length);
  const parentsAt = largeEnd(largeAt, large.length);
  const moresAt = parentsEnd(parentsAt, parents.length);
  const buffer = new ArrayBuffer(Math.ceil((moresAt + moreLength) / 4) * 4);
  const header = new DataView(buffer);

  for (let i = 0; i < CHUNK_MAGIC.length; i++) {
    header.setUint8(i, CHUNK_MAGIC.charCodeAt(i));
  }

  header.setUint32(VERSION_OFFSET, CHUNK_VERSION, true);
  header.setUint32(COUNT_OFFSET, count, true);
  header.setInt32(CX_OFFSET, cx, true);
  header.setInt32(CY_OFFSET, cy, true);
  // The images' count first: the columns after it are placed by it
  header.setUint32(tableAt, images.size, true);
  header.setUint32(insidesAt, insides.length, true);
  header.setUint32(layoutsAt, layouts.length, true);
  header.setUint32(looksAt, looks.length, true);
  header.setUint32(paintsAt, paints.length, true);
  header.setUint32(sizesAt, sizes.length, true);
  header.setUint32(extrasAt, extras.length, true);
  header.setUint32(strokeColorsAt, strokeColors.length, true);
  header.setUint32(largeAt, large.length, true);
  header.setUint32(parentsAt, parents.length, true);

  const chunk = columns(buffer, cx, cy, count, textLength, CHUNK_VERSION, pointLength, groupLength);
  const idColumn = new Uint32Array(buffer, CHUNK_HEADER_BYTES, count);
  const originX = cx * CHUNK_SIZE;
  const originY = cy * CHUNK_SIZE;
  let offset = 0;
  let lastId = 0;
  let lastOrder = -1;

  for (let i = 0; i < count; i++) {
    const id = at(ids, i);
    const order = at(bricks.order, i);

    if (!Number.isInteger(order) || order < 0 || order > MAX_ORDER) {
      throw new RangeError(`Brick ${String(i)}: no such order ${String(order)}.`);
    }

    // In drawing order: by order, then by id
    if (
      !Number.isInteger(id) ||
      id < 1 ||
      id > 0xffffffff ||
      order < lastOrder ||
      (order === lastOrder && id <= lastId)
    ) {
      throw new RangeError(
        `Brick ${String(i)}: id ${String(id)} of order ${String(order)} does not follow id ${String(lastId)} of order ${String(lastOrder)}.`,
      );
    }

    idColumn[i] = id;
    chunk.order[i] = order;
    // A u16 column: every value it holds is an angle's step
    chunk.angle[i] = at(bricks.angle, i);
    lastId = id;
    lastOrder = order;
    const x = steps(at(bricks.x, i), originX, i);
    const y = steps(at(bricks.y, i), originY, i);
    const fill = at(bricks.fill, i);
    const color = at(bricks.color, i);
    const border = at(bricks.border, i);
    const dashed = at(bricks.dashed, i);
    const textSize = at(bricks.textSize, i);
    const align = at(bricks.align, i);
    const shape = at(bricks.shape, i);
    const handSized = at(bricks.handSized, i);
    const locked = at(bricks.locked, i);
    const rich = at(bricks.rich, i);

    if (
      fill > MAX_PAINT ||
      color > MAX_PAINT ||
      border >= BORDER_WIDTHS.length ||
      dashed > DASH_DOTTED
    ) {
      throw new RangeError(`Brick ${String(i)}: no such fill, colour, border or dash.`);
    }

    if (textSize >= TEXT_SIZES.length || align > MAX_ALIGN) {
      throw new RangeError(`Brick ${String(i)}: no such text size or alignment.`);
    }

    if (shape > MAX_SHAPE || handSized > 1 || locked > 1) {
      throw new RangeError(`Brick ${String(i)}: no such shape or hand-sized flag.`);
    }

    // A rich text is a text's: a stroke, an image and an icon have none (docs/specs/rich-text.md)
    if (rich > 1 || (rich === 1 && !hasRichText(shape))) {
      throw new RangeError(`Brick ${String(i)}: no such rich flag.`);
    }

    chunk.x[i] = x & CELL_MASK;
    chunk.y[i] = y & CELL_MASK;
    chunk.cell[i] = (y >>> CELL_BITS) * CHUNK_CELLS + (x >>> CELL_BITS);
    chunk.width[i] = side(at(bricks.width, i), i);
    chunk.height[i] = side(at(bricks.height, i), i);
    chunk.fill[i] =
      fill >= FIRST_BOARD_COLOR || color >= FIRST_BOARD_COLOR
        ? paintOf(0, 0, locked)
        : paintOf(fill, color, locked);
    // A free text's or a frame's style holds a rectangle (the shape's two bits are full): its
    // lettering says what it is; a stroke's says it is drawn apart
    const { free, frame, apart, bits } = shapeBytes(shape);
    // A dotted border is dashed in the style, its dots in the extras
    chunk.style[i] = styleOf(border, dashed === 0 ? 0 : 1, 0, bits, handSized, rich);
    chunk.lettering[i] = letteringOf(textSize, shapeAlign(shape, align), free, frame, apart);
    chunk.textOffsets[i] = offset;
    // i is within the texts (the loop's bound): the fallback is never taken
    /* v8 ignore next */
    const text = texts[i] ?? new Uint8Array(0);
    chunk.textBytes.set(text, offset);
    offset += text.length;
  }

  chunk.textOffsets[count] = offset;
  let pointOffset = 0;

  bricks.points.forEach((points, i) => {
    chunk.pointOffsets[i] = pointOffset;
    chunk.pointBytes.set(points, pointOffset);
    pointOffset += points.length;
  });
  chunk.pointOffsets[count] = pointOffset;
  let groupOffset = 0;

  bricks.groups.forEach((groups, i) => {
    chunk.groupOffsets[i] = groupOffset;
    chunk.groupIds.set(groups, groupOffset);
    groupOffset += groups.length;
  });
  chunk.groupOffsets[count] = groupOffset;
  const indexes = new Map<string, number>();
  let index = 0;

  for (const [hash, average] of images) {
    for (let b = 0; b < IMAGE_HASH_BYTES; b++) {
      chunk.imageHashes[index * IMAGE_HASH_BYTES + b] = parseInt(hash.slice(b * 2, b * 2 + 2), 16);
    }

    chunk.imageAverages[index] = average & 0xffffff;
    indexes.set(hash, index);
    index += 1;
  }

  bricks.image.forEach((hash, i) => {
    chunk.imageIndex[i] = indexes.get(hash) ?? NO_IMAGE_INDEX;
  });
  insides.forEach((i, n) => {
    chunk.insides.index[n] = i;
    chunk.insides.id[n] = at(bricks.inside, i);
    chunk.insides.scale[n] = at(bricks.insideScale, i);
  });
  layouts.forEach((i, n) => {
    chunk.layouts.index[n] = i;
    chunk.layouts.layout[n] = at(bricks.layout, i);
  });
  looks.forEach((i, n) => {
    chunk.looks.index[n] = i;
    chunk.looks.look[n] = at(bricks.look, i);
  });
  paints.forEach((i, n) => {
    chunk.paints.index[n] = i;
    chunk.paints.pair[n * 2] = at(bricks.fill, i);
    chunk.paints.pair[n * 2 + 1] = at(bricks.color, i);
  });
  sizes.forEach((i, n) => {
    chunk.sizes.index[n] = i;
    chunk.sizes.pair[n * 2] = at(bricks.borderWidth, i);
    chunk.sizes.pair[n * 2 + 1] = at(bricks.textPx, i);
  });
  extras.forEach((i, n) => {
    chunk.extras.index[n] = i;
    chunk.extras.font[n] = at(bricks.font, i);
    chunk.extras.lineHeight[n] = at(bricks.lineHeight, i);
    chunk.extras.sizing[n] = at(bricks.sizing, i);
    chunk.extras.fit[n] =
      at(bricks.imageFit, i) | (at(bricks.dashed, i) === DASH_DOTTED ? 1 << DOTTED_FIT_BIT : 0);
    chunk.extras.shadow[n] = at(bricks.shadow, i);
  });
  strokeColors.forEach((i, n) => {
    chunk.strokeColors.index[n] = i;
    chunk.strokeColors.color[n] = at(bricks.strokeColor, i);
  });
  large.forEach((i, n) => {
    chunk.large.index[n] = i;
    chunk.large.width[n] = Math.round(at(bricks.width, i) / CHUNK_STEP) * CHUNK_STEP;
    chunk.large.height[n] = Math.round(at(bricks.height, i) / CHUNK_STEP) * CHUNK_STEP;
  });
  parents.forEach((i, n) => {
    chunk.parents.index[n] = i;
    chunk.parents.id[n] = at(bricks.parent, i);
    chunk.parents.placing[n] =
      (at(bricks.parent, i) !== 0 && at(bricks.absolute, i) !== 0 ? PLACING_ABSOLUTE : 0) |
      (at(bricks.clip, i) !== 0 ? PLACING_CLIP : 0) |
      (bricks.layoutMore[i] ? PLACING_MORE : 0) |
      (at(bricks.hidden, i) !== 0 ? PLACING_HIDDEN : 0) |
      (bricks.name[i] ? PLACING_NAMED : 0) |
      (bricks.styleMore[i] ? PLACING_STYLED : 0) |
      (bricks.definitions.has(i) ? PLACING_DEFINED : 0);
  });
  let moreAt = moresAt;

  for (const { bytes, size } of mores) {
    if (size === 4) {
      header.setUint32(moreAt, bytes.length, true);
    } else {
      header.setUint16(moreAt, bytes.length, true);
    }

    new Uint8Array(buffer, moreAt + size, bytes.length).set(bytes);
    moreAt += size + bytes.length;
  }

  return buffer;
}

/**
 * decodeChunk
 *
 * Args:    buffer: a chunk in its binary format
 * Returns: its place and columns, as views on the buffer (not copied)
 * Purpose: reads a chunk; throws when the magic, the version or the length is wrong
 */
export function decodeChunk(buffer: ArrayBuffer): Chunk {
  if (buffer.byteLength < CHUNK_HEADER_BYTES + 4) {
    throw new RangeError(`A chunk holds at least ${String(CHUNK_HEADER_BYTES + 4)} bytes.`);
  }

  const header = new DataView(buffer);
  const magic = String.fromCharCode(
    ...Array.from({ length: CHUNK_MAGIC.length }, (_, i) => header.getUint8(i)),
  );

  if (magic !== CHUNK_MAGIC) {
    throw new RangeError(`Not a chunk: its magic is not ${CHUNK_MAGIC}.`);
  }

  const version = header.getUint32(VERSION_OFFSET, true);

  const parented = version === CHUNK_VERSION;
  const enlarged = parented || version === CHUNK_VERSION_BEFORE_PARENTS;
  const outlined = enlarged || version === CHUNK_VERSION_BEFORE_LARGE;
  const extended = outlined || version === CHUNK_VERSION_BEFORE_STROKE_COLORS;
  const sized = extended || version === CHUNK_VERSION_BEFORE_EXTRAS;
  const wideLooks = sized || version === CHUNK_VERSION_BEFORE_SIZES;
  const painted = wideLooks || version === CHUNK_VERSION_BEFORE_WIDE_LOOKS;
  const looked = painted || version === CHUNK_VERSION_BEFORE_PAINTS;
  const layouted = looked || version === CHUNK_VERSION_BEFORE_LOOKS;
  const insided = layouted || version === CHUNK_VERSION_BEFORE_LAYOUTS;
  const imaged = insided || version === CHUNK_VERSION_BEFORE_INSIDES;
  const angled =
    imaged || version === CHUNK_VERSION_BEFORE_IMAGES || version === CHUNK_VERSION_BEFORE_LOCKS;
  const grouped = angled || version === CHUNK_VERSION_BEFORE_ANGLES;
  const ordered = grouped || version === CHUNK_VERSION_BEFORE_GROUPS;
  const pointed = ordered || version === CHUNK_VERSION_BEFORE_ORDER;
  const lettered =
    pointed || version === CHUNK_VERSION_BEFORE_STROKES || version === CHUNK_VERSION_BEFORE_FRAMES;

  if (
    !lettered &&
    version !== CHUNK_VERSION_BEFORE_LETTERING &&
    version !== CHUNK_VERSION_BEFORE_COLORS &&
    version !== CHUNK_VERSION_BEFORE_HAND_SIZED &&
    version !== CHUNK_VERSION_BEFORE_SHAPES
  ) {
    throw new RangeError(`Unknown chunk version: ${String(version)}.`);
  }

  const count = header.getUint32(COUNT_OFFSET, true);
  const brickBytes = lettered ? CHUNK_BRICK_BYTES : CHUNK_BRICK_BYTES_BEFORE_LETTERING;
  const fixed = CHUNK_HEADER_BYTES + count * brickBytes + 4;

  if (buffer.byteLength < fixed) {
    throw new RangeError(
      `A chunk of ${String(count)} bricks holds at least ${String(fixed)} bytes, not ${String(buffer.byteLength)}.`,
    );
  }

  const textLength = header.getUint32(textOffsetsAt(count) + count * 4, true);
  let pointLength = -1;
  let groupLength = 0;
  let length = fixed + textLength;

  if (pointed) {
    const pointsAt = pointOffsetsAt(count, textLength);

    if (buffer.byteLength < pointsAt + (count + 1) * 4) {
      throw new RangeError(`A chunk of ${String(count)} bricks lacks its points' offsets.`);
    }

    pointLength = header.getUint32(pointsAt + count * 4, true);
    length = pointsAt + (count + 1) * 4 + pointLength;

    if (ordered) {
      length = orderOffsetAt(pointsAt, count, pointLength) + count * 4;
    }

    if (grouped) {
      if (buffer.byteLength < length + (count + 1) * 4) {
        throw new RangeError(`A chunk of ${String(count)} bricks lacks its groups' offsets.`);
      }

      groupLength = header.getUint32(length + count * 4, true);
      length += (count + 1 + groupLength) * 4;
    }

    if (angled) {
      length += count * 2;
    }

    if (imaged) {
      const tableAt = Math.ceil(length / 4) * 4;

      if (buffer.byteLength < tableAt + 4) {
        throw new RangeError(`A chunk of ${String(count)} bricks lacks its images.`);
      }

      length = imagesEnd(tableAt, count, header.getUint32(tableAt, true));
    }

    if (insided) {
      const insidesAt = insideTableAt(length);

      if (buffer.byteLength < insidesAt + 4) {
        throw new RangeError(`A chunk of ${String(count)} bricks lacks its insides.`);
      }

      length = insidesEnd(insidesAt, header.getUint32(insidesAt, true));
    }

    if (layouted) {
      if (buffer.byteLength < length + 4) {
        throw new RangeError(`A chunk of ${String(count)} bricks lacks its layouts.`);
      }

      length = layoutsEnd(length, header.getUint32(length, true));
    }

    if (looked) {
      if (buffer.byteLength < length + 4) {
        throw new RangeError(`A chunk of ${String(count)} bricks lacks its looks.`);
      }

      length = looksEnd(length, header.getUint32(length, true), wideLooks);
    }

    if (painted) {
      if (buffer.byteLength < length + 4) {
        throw new RangeError(`A chunk of ${String(count)} bricks lacks its paints.`);
      }

      length = paintsEnd(length, header.getUint32(length, true));
    }

    if (sized) {
      if (buffer.byteLength < length + 4) {
        throw new RangeError(`A chunk of ${String(count)} bricks lacks its sizes.`);
      }

      length = paintsEnd(length, header.getUint32(length, true));
    }

    if (extended) {
      if (buffer.byteLength < length + 4) {
        throw new RangeError(`A chunk of ${String(count)} bricks lacks its extras.`);
      }

      length = extrasEnd(length, header.getUint32(length, true));
    }

    if (outlined) {
      if (buffer.byteLength < length + 4) {
        throw new RangeError(`A chunk of ${String(count)} bricks lacks its borders' colours.`);
      }

      length = strokeColorsEnd(length, header.getUint32(length, true));
    }

    if (enlarged) {
      if (buffer.byteLength < length + 4) {
        throw new RangeError(`A chunk of ${String(count)} bricks lacks its large bricks.`);
      }

      length = largeEnd(length, header.getUint32(length, true));
    }

    if (parented) {
      if (buffer.byteLength < length + 4) {
        throw new RangeError(`A chunk of ${String(count)} bricks lacks its parents.`);
      }

      const parentsAt = length;
      const parents = header.getUint32(parentsAt, true);
      length = parentsEnd(parentsAt, parents);

      if (buffer.byteLength > length) {
        length = moresEnd(header, parentsAt, parents);
      }
    }
  }

  if (buffer.byteLength !== length) {
    throw new RangeError(
      `A chunk of ${String(count)} bricks holds ${String(length)} bytes, not ${String(buffer.byteLength)}.`,
    );
  }

  return columns(
    buffer,
    header.getInt32(CX_OFFSET, true),
    header.getInt32(CY_OFFSET, true),
    count,
    textLength,
    version,
    pointLength,
    groupLength,
  );
}

/**
 * chunkBricks
 *
 * Args:    chunk: a decoded chunk
 * Returns: its bricks in board units, as columns, their texts decoded
 * Purpose: a chunk read back as values, for the API's checks and the tests (the front builds its
 * GPU layout itself)
 */
export function chunkBricks(chunk: Chunk): Bricks {
  const bricks = allocateBricks(chunk.count);
  const originX = chunk.cx * CHUNK_SIZE;
  const originY = chunk.cy * CHUNK_SIZE;

  for (let i = 0; i < chunk.count; i++) {
    const cell = at(chunk.cell, i);
    const { border, dashed, handSized, rich } = styleParts(at(chunk.style, i));
    const { textSize, align } = letteringParts(at(chunk.lettering, i));
    bricks.x[i] = originX + (cell % CHUNK_CELLS) * CELL_SIZE + at(chunk.x, i) * CHUNK_STEP;
    bricks.y[i] =
      originY + Math.floor(cell / CHUNK_CELLS) * CELL_SIZE + at(chunk.y, i) * CHUNK_STEP;
    bricks.width[i] = at(chunk.width, i) * CHUNK_STEP;
    bricks.height[i] = at(chunk.height, i) * CHUNK_STEP;
    const { fill, color, locked } = paintParts(at(chunk.fill, i));
    bricks.fill[i] = fill;
    bricks.color[i] = color;
    bricks.locked[i] = locked;
    bricks.border[i] = border;
    bricks.dashed[i] = dashed;
    bricks.textSize[i] = textSize;
    bricks.align[i] = align;
    bricks.shape[i] = letteringShape(at(chunk.lettering, i), at(chunk.style, i));
    bricks.handSized[i] = handSized;
    bricks.rich[i] = rich;
    bricks.order[i] = at(chunk.order, i);
    bricks.groups[i] = chunkGroups(chunk, i);
    bricks.angle[i] = at(chunk.angle, i);
    const image = at(chunk.imageIndex, i);

    if (image !== NO_IMAGE_INDEX) {
      bricks.image[i] = chunkImageHash(chunk, image);
      bricks.imageAverage[i] = at(chunk.imageAverages, image);
    }
  }

  for (let n = 0; n < chunk.insides.index.length; n++) {
    const i = at(chunk.insides.index, n);
    bricks.inside[i] = at(chunk.insides.id, n);
    bricks.insideScale[i] = at(chunk.insides.scale, n);
  }

  for (let n = 0; n < chunk.layouts.index.length; n++) {
    bricks.layout[at(chunk.layouts.index, n)] = at(chunk.layouts.layout, n);
  }

  for (let n = 0; n < chunk.looks.index.length; n++) {
    bricks.look[at(chunk.looks.index, n)] = at(chunk.looks.look, n);
  }

  for (let n = 0; n < chunk.paints.index.length; n++) {
    const i = at(chunk.paints.index, n);
    bricks.fill[i] = at(chunk.paints.pair, n * 2);
    bricks.color[i] = at(chunk.paints.pair, n * 2 + 1);
  }

  for (let n = 0; n < chunk.sizes.index.length; n++) {
    bricks.borderWidth[at(chunk.sizes.index, n)] = at(chunk.sizes.pair, n * 2);
    bricks.textPx[at(chunk.sizes.index, n)] = at(chunk.sizes.pair, n * 2 + 1);
  }

  for (let n = 0; n < chunk.extras.index.length; n++) {
    const i = at(chunk.extras.index, n);
    const fit = at(chunk.extras.fit, n);
    bricks.font[i] = at(chunk.extras.font, n);
    bricks.lineHeight[i] = at(chunk.extras.lineHeight, n);
    bricks.sizing[i] = at(chunk.extras.sizing, n);
    bricks.imageFit[i] = fit & 1;
    bricks.shadow[i] = at(chunk.extras.shadow, n);

    if ((fit >>> DOTTED_FIT_BIT) & 1) {
      bricks.dashed[i] = DASH_DOTTED;
    }
  }

  for (let n = 0; n < chunk.strokeColors.index.length; n++) {
    bricks.strokeColor[at(chunk.strokeColors.index, n)] = at(chunk.strokeColors.color, n);
  }

  for (let n = 0; n < chunk.large.index.length; n++) {
    const i = at(chunk.large.index, n);
    bricks.width[i] = at(chunk.large.width, n);
    bricks.height[i] = at(chunk.large.height, n);
  }

  for (let n = 0; n < chunk.parents.index.length; n++) {
    const i = at(chunk.parents.index, n);
    bricks.parent[i] = at(chunk.parents.id, n);
    const placing = at(chunk.parents.placing, n);
    bricks.absolute[i] = (placing & PLACING_ABSOLUTE) !== 0 ? 1 : 0;
    bricks.clip[i] = (placing & PLACING_CLIP) !== 0 ? 1 : 0;
    bricks.layoutMore[i] = chunk.parents.more[n] ?? '';
    bricks.hidden[i] = (placing & PLACING_HIDDEN) !== 0 ? 1 : 0;
    bricks.name[i] = chunk.parents.name[n] ?? '';
    bricks.styleMore[i] = chunk.parents.style[n] ?? '';

    if ((placing & PLACING_DEFINED) !== 0) {
      bricks.definitions.set(i, chunk.parents.definition[n] ?? '');
    }
  }

  chunkTexts(chunk).forEach((text, i) => {
    bricks.text[i] = text;
  });

  for (let i = 0; i < chunk.count; i++) {
    const start = at(chunk.pointOffsets, i);
    const end = at(chunk.pointOffsets, i + 1);

    if (end > start) {
      bricks.points[i] = chunk.pointBytes.slice(start, end);
    }
  }

  return bricks;
}

/**
 * chunkGroups
 *
 * Args:    chunk: a decoded chunk; i: one of its bricks
 * Returns: the ids of the groups holding it, from the outermost to the innermost (docs/specs/groups.md)
 */
export function chunkGroups(chunk: Pick<Chunk, 'groupOffsets' | 'groupIds'>, i: number): number[] {
  const start = at(chunk.groupOffsets, i);
  const end = at(chunk.groupOffsets, i + 1);
  return end > start ? Array.from(chunk.groupIds.subarray(start, end)) : (NO_GROUPS as number[]);
}

/**
 * chunkImageHash
 *
 * Args:    chunk: a decoded chunk; index: one of its images
 * Returns: that image's hash, as 64 lowercase hexadecimal digits (docs/specs/images.md)
 */
export function chunkImageHash(chunk: Pick<Chunk, 'imageHashes'>, index: number): string {
  let hash = '';

  for (let b = 0; b < IMAGE_HASH_BYTES; b++) {
    hash += at(chunk.imageHashes, index * IMAGE_HASH_BYTES + b)
      .toString(16)
      .padStart(2, '0');
  }

  return hash;
}

/**
 * chunkTexts
 *
 * Args:    chunk: a decoded chunk
 * Returns: its bricks' texts, in its order (an empty string for a brick without one)
 */
export function chunkTexts(chunk: Chunk): string[] {
  return Array.from({ length: chunk.count }, (_, i) =>
    decoder.decode(
      chunk.textBytes.subarray(at(chunk.textOffsets, i), at(chunk.textOffsets, i + 1)),
    ),
  );
}

// The value at i of a column, i within its length (the loops' bound): the fallback is never
// taken, hence left out of the coverage
function at(column: ArrayLike<number>, i: number): number {
  /* v8 ignore next */
  return column[i] ?? 0;
}

// A coordinate in steps from the chunk's origin, rounded; throws when outside the chunk. A value
// that rounds up onto the far edge is kept on the last step, within 1/32 unit
function steps(value: number, origin: number, index: number): number {
  const exact = (value - origin) / CHUNK_STEP;

  if (!(exact >= 0 && exact < CHUNK_STEPS)) {
    throw new RangeError(`Brick ${String(index)}: ${String(value)} lies outside its chunk.`);
  }

  return Math.min(Math.round(exact), CHUNK_STEPS - 1);
}

// A width or a height in steps, rounded, held to a uint16 for a large brick, whose own sizes are
// listed apart; throws when not within a brick's limits (a stroke's smallest: the changes hold a
// free text to its own)
function side(value: number, index: number): number {
  if (!(value >= MIN_STROKE_SIDE && value <= MAX_BRICK_SIDE)) {
    throw new RangeError(`Brick ${String(index)}: a side of ${String(value)} is out of range.`);
  }

  return Math.min(Math.round(value / CHUNK_STEP), CELL_MASK);
}

// Where the texts' offsets start: after the header, the ids and the four uint16 columns,
// 4-aligned
function textOffsetsAt(count: number): number {
  return CHUNK_HEADER_BYTES + count * 12;
}

// Where the points' offsets start (version 9): after the texts, on the next multiple of 4
function pointOffsetsAt(count: number, textLength: number): number {
  const textsEnd = CHUNK_HEADER_BYTES + count * CHUNK_BRICK_BYTES + 4 + textLength;
  return Math.ceil(textsEnd / 4) * 4;
}

// Where the image table starts (version 14): after the angles, on the next multiple of 4
function imageTableAt(orderAt: number, count: number, groupLength: number): number {
  return Math.ceil((orderAt + (count * 2 + 1 + groupLength) * 4 + count * 2) / 4) * 4;
}

// Where a chunk of version 14 ends: its image count, hashes, averages and the bricks' indexes
function imagesEnd(tableAt: number, count: number, images: number): number {
  return tableAt + 4 + images * (IMAGE_HASH_BYTES + 4) + count * 2;
}

// Where the insides start (version 15): after the image indexes, on the next multiple of 4
function insideTableAt(imagesEnd: number): number {
  return Math.ceil(imagesEnd / 4) * 4;
}

// Where a chunk of version 15 ends: its insides' count, then their indexes, ids and scales
function insidesEnd(insidesAt: number, insides: number): number {
  return insidesAt + 4 + insides * 12;
}

// Where a chunk of version 16 ends: its layouts' count, then their indexes and layouts; they
// start where the insides end, already on a multiple of 4
function layoutsEnd(layoutsAt: number, layouts: number): number {
  return layoutsAt + 4 + layouts * 8;
}

// Where the looks end: their count, their indexes (uint32), their looks (uint32 from version 19;
// before, uint16 then two bytes when the looks are odd in number), so they end on a multiple of 4;
// they start where the layouts end, already on a multiple of 4
function looksEnd(looksAt: number, looks: number, wide: boolean): number {
  return wide ? looksAt + 4 + looks * 8 : Math.ceil((looksAt + 4 + looks * 6) / 4) * 4;
}

// Where a chunk of version 18 ends: its paints' count, their indexes (uint32), their fills and
// colours (uint8 each), then two bytes when the paints are odd in number, so the chunk ends on a
// multiple of 4; they start where the looks end, already on a multiple of 4
function paintsEnd(paintsAt: number, paints: number): number {
  return Math.ceil((paintsAt + 4 + paints * 6) / 4) * 4;
}

// Where a chunk of version 21 ends: its extras' count, their indexes (uint32), four uint8 columns
// and their shadows (uint32), twelve bytes a brick, so it ends on a multiple of 4; they start
// where the sizes end, already on a multiple of 4
function extrasEnd(extrasAt: number, extras: number): number {
  return extrasAt + 4 + extras * 12;
}

// Where a chunk of version 22 ends: its borders' own colours' count, their indexes (uint32), their
// colours (uint8), then up to three bytes, so it ends on a multiple of 4; they start where the
// extras end, already on one
function strokeColorsEnd(strokeColorsAt: number, strokeColors: number): number {
  return Math.ceil((strokeColorsAt + 4 + strokeColors * 5) / 4) * 4;
}

// Where a chunk of version 23 ends: its large bricks' count, then their indexes (uint32), widths and
// heights (float32); they start where the borders' colours end, already on a multiple of 4
function largeEnd(largeAt: number, large: number): number {
  return largeAt + 4 + large * 12;
}

// Where a chunk of version 24 ends: its children's count, their indexes and their parents' ids
// (uint32), whether each is absolute (uint8), then up to three bytes, so it ends on a multiple of 4
function parentsEnd(parentsAt: number, parents: number): number {
  return Math.ceil((parentsAt + 4 + parents * 9) / 4) * 4;
}

// Where a chunk of version 24 with layout settings past the packed ones or names ends: after the
// parents, for each flagged PLACING_MORE, PLACING_NAMED, PLACING_STYLED then PLACING_DEFINED in their
// order, the text's length (uint16, a definition's uint32) and its bytes, then up to three bytes, so it ends on a multiple of 4; the buffer's end and
// one when it lacks some
function moresEnd(view: DataView, parentsAt: number, parents: number): number {
  let end = parentsEnd(parentsAt, parents);

  for (let n = 0; n < parents; n++) {
    const placing = view.getUint8(parentsAt + 4 + parents * 8 + n);

    for (const bit of [PLACING_MORE, PLACING_NAMED, PLACING_STYLED, PLACING_DEFINED]) {
      if ((placing & bit) === 0) {
        continue;
      }

      const size = bit === PLACING_DEFINED ? 4 : 2;

      if (end + size > view.byteLength) {
        return view.byteLength + 1;
      }

      end += size + (size === 4 ? view.getUint32(end, true) : view.getUint16(end, true));
    }
  }

  return Math.ceil(end / 4) * 4;
}

// Where the orders start (version 10): after the points, on the next multiple of 4
function orderOffsetAt(pointsAt: number, count: number, pointLength: number): number {
  return Math.ceil((pointsAt + (count + 1) * 4 + pointLength) / 4) * 4;
}

// The columns, as views on the buffer after the header: the ids (their differences before version
// 10, added up), then the uint16 ones, then the uint32 offsets, all aligned, then the uint8 ones
// and the texts, the points, and the orders (version 10; before it, the places in the chunk). A
// chunk before the lettering column has its lettering built from its style: the size, centred. A
// chunk before the points (pointLength -1) has none
function columns(
  buffer: ArrayBuffer,
  cx: number,
  cy: number,
  count: number,
  textLength: number,
  version: number,
  pointLength = -1,
  groupLength = 0,
): Chunk {
  const lettered = version >= CHUNK_VERSION_BEFORE_FRAMES;
  const stored = new Uint32Array(buffer, CHUNK_HEADER_BYTES, count);
  let id = stored;

  if (version < CHUNK_VERSION_BEFORE_GROUPS) {
    id = new Uint32Array(count);
    let sum = 0;

    for (let i = 0; i < count; i++) {
      sum += at(stored, i);
      id[i] = sum;
    }
  }

  const wide = (index: number): number => CHUNK_HEADER_BYTES + count * 4 + index * count * 2;
  const offsets = textOffsetsAt(count);
  const narrow = (index: number): number => offsets + (count + 1) * 4 + index * count;

  let style = new Uint8Array(buffer, narrow(2), count);
  const orderAt = orderOffsetAt(pointOffsetsAt(count, textLength), count, pointLength);
  let lettering: Uint8Array<ArrayBuffer>;

  if (lettered) {
    lettering = new Uint8Array(buffer, narrow(3), count);
  } else {
    lettering = new Uint8Array(count);
    // The size moved to the lettering, its bits cleared from a copy of the style: its bit 3 is
    // the rich flag now (docs/specs/rich-text.md), and these texts are plain
    const stored = style;
    style = new Uint8Array(count);

    for (let i = 0; i < count; i++) {
      lettering[i] = letteringOf(styleParts(at(stored, i)).textSize, ALIGN_CENTER, 0);
      style[i] = at(stored, i) & ~(TEXT_SIZE_MASK << TEXT_SIZE_SHIFT);
    }
  }

  return {
    cx,
    cy,
    count,
    id,
    x: new Uint16Array(buffer, wide(0), count),
    y: new Uint16Array(buffer, wide(1), count),
    width: new Uint16Array(buffer, wide(2), count),
    height: new Uint16Array(buffer, wide(3), count),
    textOffsets: new Uint32Array(buffer, offsets, count + 1),
    cell: new Uint8Array(buffer, narrow(0), count),
    fill: new Uint8Array(buffer, narrow(1), count),
    style,
    lettering,
    textBytes: new Uint8Array(buffer, narrow(lettered ? 4 : 3), textLength),
    ...pointColumns(buffer, count, textLength, pointLength),
    order:
      version >= CHUNK_VERSION_BEFORE_GROUPS
        ? new Uint32Array(buffer, orderAt, count)
        : Uint32Array.from({ length: count }, (_, i) => i * ORDER_STEP),
    groupOffsets:
      version >= CHUNK_VERSION_BEFORE_ANGLES
        ? new Uint32Array(buffer, orderAt + count * 4, count + 1)
        : new Uint32Array(count + 1),
    groupIds:
      version >= CHUNK_VERSION_BEFORE_ANGLES
        ? new Uint32Array(buffer, orderAt + (count * 2 + 1) * 4, groupLength)
        : new Uint32Array(0),
    angle:
      version >= CHUNK_VERSION_BEFORE_LOCKS
        ? new Uint16Array(buffer, orderAt + (count * 2 + 1 + groupLength) * 4, count)
        : new Uint16Array(count),
    ...imageColumns(buffer, version, orderAt, count, groupLength),
    insides: insideColumns(buffer, version, orderAt, count, groupLength),
    layouts: layoutColumns(buffer, version, orderAt, count, groupLength),
    looks: lookColumns(buffer, version, orderAt, count, groupLength),
    paints: paintColumns(buffer, version, orderAt, count, groupLength),
    sizes: sizeColumns(buffer, version, orderAt, count, groupLength),
    extras: extraColumns(buffer, version, orderAt, count, groupLength),
    strokeColors: strokeColorColumns(buffer, version, orderAt, count, groupLength),
    large: largeColumns(buffer, version, orderAt, count, groupLength),
    parents: parentColumns(buffer, version, orderAt, count, groupLength),
  };
}

// The insides of a chunk of version 15, views on its buffer; none before
function insideColumns(
  buffer: ArrayBuffer,
  version: number,
  orderAt: number,
  count: number,
  groupLength: number,
): ChunkInsides {
  if (version < CHUNK_VERSION_BEFORE_LAYOUTS) {
    return { index: new Uint32Array(0), id: new Uint32Array(0), scale: new Float32Array(0) };
  }

  const tableAt = imageTableAt(orderAt, count, groupLength);
  const view = new DataView(buffer);
  const insidesAt = insideTableAt(imagesEnd(tableAt, count, view.getUint32(tableAt, true)));
  const insides = view.getUint32(insidesAt, true);

  return {
    index: new Uint32Array(buffer, insidesAt + 4, insides),
    id: new Uint32Array(buffer, insidesAt + 4 + insides * 4, insides),
    scale: new Float32Array(buffer, insidesAt + 4 + insides * 8, insides),
  };
}

// The layouts of a chunk of version 16, views on its buffer; none before
function layoutColumns(
  buffer: ArrayBuffer,
  version: number,
  orderAt: number,
  count: number,
  groupLength: number,
): ChunkLayouts {
  if (version < CHUNK_VERSION_BEFORE_LOOKS) {
    return { index: new Uint32Array(0), layout: new Uint32Array(0) };
  }

  const tableAt = imageTableAt(orderAt, count, groupLength);
  const view = new DataView(buffer);
  const insidesAt = insideTableAt(imagesEnd(tableAt, count, view.getUint32(tableAt, true)));
  const layoutsAt = insidesEnd(insidesAt, view.getUint32(insidesAt, true));
  const layouts = view.getUint32(layoutsAt, true);

  return {
    index: new Uint32Array(buffer, layoutsAt + 4, layouts),
    layout: new Uint32Array(buffer, layoutsAt + 4 + layouts * 4, layouts),
  };
}

// The looks of a chunk of version 17, views on its buffer; none before
function lookColumns(
  buffer: ArrayBuffer,
  version: number,
  orderAt: number,
  count: number,
  groupLength: number,
): ChunkLooks {
  if (version < CHUNK_VERSION_BEFORE_PAINTS) {
    return { index: new Uint32Array(0), look: new Uint32Array(0) };
  }

  const tableAt = imageTableAt(orderAt, count, groupLength);
  const view = new DataView(buffer);
  const insidesAt = insideTableAt(imagesEnd(tableAt, count, view.getUint32(tableAt, true)));
  const layoutsAt = insidesEnd(insidesAt, view.getUint32(insidesAt, true));
  const looksAt = layoutsEnd(layoutsAt, view.getUint32(layoutsAt, true));
  const looks = view.getUint32(looksAt, true);

  return {
    index: new Uint32Array(buffer, looksAt + 4, looks),
    look:
      version >= CHUNK_VERSION_BEFORE_SIZES
        ? new Uint32Array(buffer, looksAt + 4 + looks * 4, looks)
        : Uint32Array.from(new Uint16Array(buffer, looksAt + 4 + looks * 4, looks)),
  };
}

// The paints of a chunk of version 18, views on its buffer; none before
function paintColumns(
  buffer: ArrayBuffer,
  version: number,
  orderAt: number,
  count: number,
  groupLength: number,
): ChunkPaints {
  if (version < CHUNK_VERSION_BEFORE_WIDE_LOOKS) {
    return { index: new Uint32Array(0), pair: new Uint8Array(0) };
  }

  const tableAt = imageTableAt(orderAt, count, groupLength);
  const view = new DataView(buffer);
  const insidesAt = insideTableAt(imagesEnd(tableAt, count, view.getUint32(tableAt, true)));
  const layoutsAt = insidesEnd(insidesAt, view.getUint32(insidesAt, true));
  const looksAt = layoutsEnd(layoutsAt, view.getUint32(layoutsAt, true));
  const paintsAt = looksEnd(
    looksAt,
    view.getUint32(looksAt, true),
    version !== CHUNK_VERSION_BEFORE_WIDE_LOOKS,
  );
  const paints = view.getUint32(paintsAt, true);

  return {
    index: new Uint32Array(buffer, paintsAt + 4, paints),
    pair: new Uint8Array(buffer, paintsAt + 4 + paints * 4, paints * 2),
  };
}

// The free sizes of a chunk of version 20, views on its buffer; none before
function sizeColumns(
  buffer: ArrayBuffer,
  version: number,
  orderAt: number,
  count: number,
  groupLength: number,
): ChunkPaints {
  if (version < CHUNK_VERSION_BEFORE_EXTRAS) {
    return { index: new Uint32Array(0), pair: new Uint8Array(0) };
  }

  const paints = paintColumns(buffer, version, orderAt, count, groupLength);
  const paintsAt = paints.index.byteOffset - 4;
  const sizesAt = paintsEnd(paintsAt, paints.index.length);
  const sizes = new DataView(buffer).getUint32(sizesAt, true);

  return {
    index: new Uint32Array(buffer, sizesAt + 4, sizes),
    pair: new Uint8Array(buffer, sizesAt + 4 + sizes * 4, sizes * 2),
  };
}

// The extras of a chunk of version 21, views on its buffer; none before
function extraColumns(
  buffer: ArrayBuffer,
  version: number,
  orderAt: number,
  count: number,
  groupLength: number,
): ChunkExtras {
  if (version < CHUNK_VERSION_BEFORE_STROKE_COLORS) {
    return {
      index: new Uint32Array(0),
      font: new Uint8Array(0),
      lineHeight: new Uint8Array(0),
      sizing: new Uint8Array(0),
      fit: new Uint8Array(0),
      shadow: new Uint32Array(0),
    };
  }

  const sizes = sizeColumns(buffer, version, orderAt, count, groupLength);
  const extrasAt = paintsEnd(sizes.index.byteOffset - 4, sizes.index.length);
  const extras = new DataView(buffer).getUint32(extrasAt, true);
  const columnAt = extrasAt + 4 + extras * 4;

  return {
    index: new Uint32Array(buffer, extrasAt + 4, extras),
    font: new Uint8Array(buffer, columnAt, extras),
    lineHeight: new Uint8Array(buffer, columnAt + extras, extras),
    sizing: new Uint8Array(buffer, columnAt + extras * 2, extras),
    fit: new Uint8Array(buffer, columnAt + extras * 3, extras),
    shadow: new Uint32Array(buffer, columnAt + extras * 4, extras),
  };
}

// The borders' own colours of a chunk of version 22, views on its buffer; none before
function strokeColorColumns(
  buffer: ArrayBuffer,
  version: number,
  orderAt: number,
  count: number,
  groupLength: number,
): ChunkStrokeColors {
  if (version < CHUNK_VERSION_BEFORE_LARGE) {
    return { index: new Uint32Array(0), color: new Uint8Array(0) };
  }

  const extras = extraColumns(buffer, version, orderAt, count, groupLength);
  const colorsAt = extrasEnd(extras.index.byteOffset - 4, extras.index.length);
  const colors = new DataView(buffer).getUint32(colorsAt, true);

  return {
    index: new Uint32Array(buffer, colorsAt + 4, colors),
    color: new Uint8Array(buffer, colorsAt + 4 + colors * 4, colors),
  };
}

// The large bricks' sizes of a chunk of version 23, views on its buffer; none before
function largeColumns(
  buffer: ArrayBuffer,
  version: number,
  orderAt: number,
  count: number,
  groupLength: number,
): ChunkLarge {
  if (version < CHUNK_VERSION_BEFORE_PARENTS) {
    return { index: new Uint32Array(0), width: new Float32Array(0), height: new Float32Array(0) };
  }

  const colors = strokeColorColumns(buffer, version, orderAt, count, groupLength);
  const largeAt = strokeColorsEnd(colors.index.byteOffset - 4, colors.index.length);
  const large = new DataView(buffer).getUint32(largeAt, true);

  return {
    index: new Uint32Array(buffer, largeAt + 4, large),
    width: new Float32Array(buffer, largeAt + 4 + large * 4, large),
    height: new Float32Array(buffer, largeAt + 4 + large * 8, large),
  };
}

// The parents of a chunk of version 24, views on its buffer; none before
function parentColumns(
  buffer: ArrayBuffer,
  version: number,
  orderAt: number,
  count: number,
  groupLength: number,
): ChunkParents {
  if (version < CHUNK_VERSION) {
    return {
      index: new Uint32Array(0),
      id: new Uint32Array(0),
      placing: new Uint8Array(0),
      more: [],
      name: [],
      style: [],
      definition: [],
    };
  }

  const large = largeColumns(buffer, version, orderAt, count, groupLength);
  const parentsAt = largeEnd(large.index.byteOffset - 4, large.index.length);
  const view = new DataView(buffer);
  const parents = view.getUint32(parentsAt, true);
  const placing = new Uint8Array(buffer, parentsAt + 4 + parents * 8, parents);
  const more = new Array<string>(parents).fill('');
  const name = new Array<string>(parents).fill('');
  const style = new Array<string>(parents).fill('');
  const definition = new Array<string>(parents).fill('');
  let textAt = parentsEnd(parentsAt, parents);

  // Nothing yet while a chunk is being written: its flags are still 0
  placing.forEach((bits, n) => {
    for (const [bit, texts] of [
      [PLACING_MORE, more],
      [PLACING_NAMED, name],
      [PLACING_STYLED, style],
      [PLACING_DEFINED, definition],
    ] as const) {
      if ((bits & bit) !== 0) {
        const wide = bit === PLACING_DEFINED;
        const from = textAt + (wide ? 4 : 2);
        textAt = from + (wide ? view.getUint32(textAt, true) : view.getUint16(textAt, true));
        texts[n] = new TextDecoder('utf-8', { ignoreBOM: true }).decode(
          new Uint8Array(buffer, from, textAt - from),
        );
      }
    }
  });

  return {
    index: new Uint32Array(buffer, parentsAt + 4, parents),
    id: new Uint32Array(buffer, parentsAt + 4 + parents * 4, parents),
    placing,
    more,
    name,
    style,
    definition,
  };
}

// The image columns of a chunk of version 14 and on, views on its buffer; none before, every brick's
// index NO_IMAGE_INDEX
function imageColumns(
  buffer: ArrayBuffer,
  version: number,
  orderAt: number,
  count: number,
  groupLength: number,
): Pick<Chunk, 'imageHashes' | 'imageAverages' | 'imageIndex'> {
  if (version < CHUNK_VERSION_BEFORE_INSIDES) {
    return {
      imageHashes: new Uint8Array(0),
      imageAverages: new Uint32Array(0),
      imageIndex: new Uint16Array(count).fill(NO_IMAGE_INDEX),
    };
  }

  const tableAt = imageTableAt(orderAt, count, groupLength);
  const images = new DataView(buffer).getUint32(tableAt, true);
  const hashesAt = tableAt + 4;
  const averagesAt = hashesAt + images * IMAGE_HASH_BYTES;

  return {
    imageHashes: new Uint8Array(buffer, hashesAt, images * IMAGE_HASH_BYTES),
    imageAverages: new Uint32Array(buffer, averagesAt, images),
    imageIndex: new Uint16Array(buffer, averagesAt + images * 4, count),
  };
}

// The points' columns of a chunk of version 9, views on its buffer; empty ones before
function pointColumns(
  buffer: ArrayBuffer,
  count: number,
  textLength: number,
  pointLength: number,
): { pointOffsets: Uint32Array<ArrayBuffer>; pointBytes: Uint8Array<ArrayBuffer> } {
  if (pointLength < 0) {
    return { pointOffsets: new Uint32Array(count + 1), pointBytes: new Uint8Array(0) };
  }

  const at = pointOffsetsAt(count, textLength);

  return {
    pointOffsets: new Uint32Array(buffer, at, count + 1),
    pointBytes: new Uint8Array(buffer, at + (count + 1) * 4, pointLength),
  };
}
