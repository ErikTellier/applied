// The bricks as the GPU reads them (docs/specs/brick.md, Front): one instance a brick, 32 bytes
// interleaved: x, y (float32, board units from the chunk's origin), width, height (float32, board
// units), then the fill's index in BRICK_FILLS, the line's colour's index in BRICK_COLORS
// (docs/specs/diamond-and-colours.md; a border's own where it has one, the text's being read apart,
// docs/specs/stroke-colour.md), the lettering and the style (uint8, normalised by the
// shader, which holds both palettes; their bits as the chunk's: the text's size, alignment and
// free text, docs/specs/free-text.md, and frame, docs/specs/frames.md; border, dashed, shape,
// hand-sized), then the angle (float32, in turns, docs/specs/rotation.md: x, y, width and height
// stay the brick's unturned, turned about its centre; a uint16 of ANGLE_STEPS a turn, as the
// chunk holds it, then the border's width in half units, its preset's or its own, and a byte kept
// for the text's size, docs/specs/free-values.md), then the look (uint32, packed as
// board.look.ts holds it: a rectangle's corners, slant and points, a fill's opacity,
// docs/specs/shape-settings.md, its figure in bits 27 to 30, docs/specs/more-shapes.md), then the
// shadow (uint32, packed as board.brick.ts holds it, docs/specs/shadow-and-image-fill.md: read by
// the shadows' pass alone, board-shadows.ts). The border's width takes at most 5 bits of its byte;
// the three others are marks: a locked brick (docs/specs/lock.md), a box filled with a picture and
// a note with a shadow of its own (docs/specs/shadow-and-image-fill.md). The
// fill and the colour take their whole bytes, 0 to 255 (docs/specs/free-values.md). Positions are
// kept relative to their chunk, as a game keeps them near a floating origin: small numbers keep float32's precision at
// the largest zoom, where absolute ones would jitter. One buffer a chunk, uploaded once when it
// arrives.
import {
  ANGLE_STEPS,
  borderHalves,
  hasImageFill,
  NO_SHADOW,
  SHAPE_DIAMOND,
  textSizeCode,
  SHAPE_ELLIPSE,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { hasOutline, holdsLook } from '@applied/contracts/look';
import { parseStyle } from '@applied/contracts/style-more';
import {
  CELL_SIZE,
  CHUNK_CELLS,
  CHUNK_STEP,
  LETTERING_SIZE_MASK,
  letteringParts,
  letteringShape,
  NO_IMAGE_INDEX,
  paintParts,
  type Chunk,
} from '@applied/contracts/chunk';
import { drawnStyled } from './styled-bricks.js';
import { effectsOf, softened } from './effect-kinds.js';

/** The bytes of one instance. */
export const INSTANCE_BYTES = 32;

/** Where an instance's fill, colour and style start, after its four float32. */
export const FILL_OFFSET = 16;

/** Where an instance's line's colour lies, after its fill: a border's own, or its brick's
 * (docs/specs/stroke-colour.md). */
export const COLOR_OFFSET = FILL_OFFSET + 1;

/** Where an instance's lettering lies: its text's size, alignment and free-text flag. */
export const LETTERING_OFFSET = FILL_OFFSET + 2;

/** Where an instance's style lies, the last of its four bytes. */
export const STYLE_OFFSET = FILL_OFFSET + 3;

/**
 * Where an instance's angle lies (docs/specs/rotation.md): a uint16 of ANGLE_STEPS a turn, as the
 * chunk holds it, so the two bytes after it hold the free sizes (docs/specs/free-values.md).
 */
export const ANGLE_OFFSET = FILL_OFFSET + 4;

/** The uint16 of an instance its angle is, counted from the instance's first. */
export const ANGLE_SHORT = ANGLE_OFFSET / 2;

/**
 * Where an instance's border width lies, in half units: its preset's or its own
 * (docs/specs/free-values.md).
 */
export const BORDER_OFFSET = ANGLE_OFFSET + 2;

/**
 * Where an instance's own text size lies, in board units, 0 for its preset's
 * (docs/specs/free-values.md): the byte after the border's width.
 */
export const TEXT_PX_OFFSET = ANGLE_OFFSET + 3;

/**
 * angleAt
 *
 * Args:    shorts: a chunk's instances, as uint16; i: a brick of it
 * Returns: its angle, in turns (docs/specs/rotation.md)
 */
export function angleAt(shorts: Uint16Array, i: number): number {
  return (shorts[i * (INSTANCE_BYTES / 2) + ANGLE_SHORT] ?? 0) / ANGLE_STEPS;
}

/**
 * angleStep
 *
 * Args:    angle: an angle in turns
 * Returns: its uint16 of ANGLE_STEPS a turn, as an instance holds it
 */
export function angleStep(angle: number): number {
  return ((Math.round(angle * ANGLE_STEPS) % ANGLE_STEPS) + ANGLE_STEPS) % ANGLE_STEPS;
}

/**
 * borderHalvesAt
 *
 * Args:    bytes: a chunk's instances, as bytes; i: a brick of it
 * Returns: its border's width in half units (docs/specs/free-values.md)
 */
export function borderHalvesAt(bytes: Uint8Array, i: number): number {
  return (bytes[i * INSTANCE_BYTES + BORDER_OFFSET] ?? 0) & BORDER_HALVES_MASK;
}

/**
 * Where an instance's look lies, a uint32 (docs/specs/shape-settings.md, free-values.md): its bit
 * 31 marks a look of free values, its bits 27 to 30 a figure (docs/specs/more-shapes.md).
 */
export const LOOK_OFFSET = ANGLE_OFFSET + 4;

/** The first uint16 of an instance's look, counted from the instance's first. */
export const LOOK_SHORT = LOOK_OFFSET / 2;

/**
 * Where an instance's shadow lies, a uint32 packed as board.brick.ts packs it
 * (docs/specs/shadow-and-image-fill.md), 0 for none: the last four bytes.
 */
export const SHADOW_OFFSET = LOOK_OFFSET + 4;

// The uint32 of an instance its shadow is, counted from the instance's first
const SHADOW_WORD = SHADOW_OFFSET / 4;

/**
 * shadowAt
 *
 * Args:    words: a chunk's instances, as uint32; i: a brick of it
 * Returns: its shadow, packed (docs/specs/figma-like-pocs.md), 0 for none
 */
export function shadowAt(words: Uint32Array, i: number): number {
  return words[i * (INSTANCE_BYTES / 4) + SHADOW_WORD] ?? 0;
}

// The frame flag's bit in the lettering (docs/specs/frames.md)
const FRAME_BIT = 0b1000000;

// The float32 an instance takes
const FLOATS_PER_INSTANCE = INSTANCE_BYTES / 4;

/**
 * shapeAt
 *
 * Args:    bytes: a chunk's instances, as bytes; i: a brick of it
 * Returns: its shape (SHAPE_RECTANGLE to SHAPE_FRAME): SHAPE_TEXT or SHAPE_FRAME when its
 * lettering says so, else read from its style's bits 5–6
 */
export function shapeAt(bytes: Uint8Array, i: number): number {
  return letteringShape(
    bytes[i * INSTANCE_BYTES + LETTERING_OFFSET] ?? 0,
    bytes[i * INSTANCE_BYTES + STYLE_OFFSET] ?? 0,
  );
}

/**
 * frameAt
 *
 * Args:    bytes: a chunk's instances, as bytes; i: a brick of it
 * Returns: whether it is a frame (docs/specs/frames.md): shapeAt without the style, for a scan
 */
export function frameAt(bytes: Uint8Array, i: number): boolean {
  return ((bytes[i * INSTANCE_BYTES + LETTERING_OFFSET] ?? 0) & FRAME_BIT) !== 0;
}

/**
 * letteringAt
 *
 * Args:    bytes: a chunk's instances, as bytes; i: a brick of it
 * Returns: its text's size code (textSizeCode: its preset's index, or its own size,
 *          docs/specs/free-values.md) and alignment
 */
export function letteringAt(bytes: Uint8Array, i: number): { textSize: number; align: number } {
  const { textSize, align } = letteringParts(bytes[i * INSTANCE_BYTES + LETTERING_OFFSET] ?? 0);

  return {
    textSize: textSizeCode(textSize, bytes[i * INSTANCE_BYTES + TEXT_PX_OFFSET] ?? 0),
    align,
  };
}

/**
 * textBandAt
 *
 * Args:    bytes: a chunk's instances, as bytes; i: a brick of it
 * Returns: the preset its text is drawn with on the screen (textBand), an index in TEXT_SIZES:
 *          the lettering's, which holds the band of a size of its own; for a scan of every brick
 *          of a chunk
 */
export function textBandAt(bytes: Uint8Array, i: number): number {
  return (bytes[i * INSTANCE_BYTES + LETTERING_OFFSET] ?? 0) & LETTERING_SIZE_MASK;
}

/** The bit of an instance's border byte that marks a locked brick (docs/specs/lock.md), and the
 * bits that hold the width in half units (0 to MAX_BORDER_HALVES): the look's last bits hold a
 * figure (docs/specs/more-shapes.md). */
export const LOCKED_FLAG = 0x80;
export const BORDER_HALVES_MASK = 0x1f;

/**
 * The border byte's marks of docs/specs/shadow-and-image-fill.md, so the bricks' shader knows in
 * one test what it leaves to another pass: a box filled with a picture, drawn whole by the
 * pictures' layer (board-images.ts), or with a style past its columns, drawn by the styled layer
 * (board-styled.ts, docs/specs/inspector-looks.md), and a note whose own shadow replaces the fixed one.
 */
export const PICTURE_FLAG = 0x40;
export const OWN_SHADOW_FLAG = 0x20;

/**
 * fillFlags
 *
 * Args:    shape: a brick's; pictured: whether it has a picture; shadow: its shadow, packed; styled:
 *          whether its style draws it apart (drawnStyled)
 * Returns: the marks of its border byte, PICTURE_FLAG and OWN_SHADOW_FLAG, 0 for most bricks
 */
export function fillFlags(
  shape: number,
  pictured: boolean,
  shadow: number,
  styled = false,
): number {
  return (
    ((pictured && hasImageFill(shape)) || styled ? PICTURE_FLAG : 0) |
    (shape === SHAPE_NOTE && shadow !== NO_SHADOW ? OWN_SHADOW_FLAG : 0)
  );
}

/**
 * effectFlags
 *
 * Args:    shape: a brick's; pictured: whether it has a picture; styleMore: its look's settings
 * Returns: PICTURE_FLAG for a body softened by a layer blur (docs/specs/inspector-looks.md, item
 *          11), which the effects' layer draws whole (board-effects.ts); OWN_SHADOW_FLAG for a note
 *          with a shadow among its effects; 0 for most bricks
 */
export function effectFlags(
  shape: number,
  pictured: boolean,
  styleMore: string | undefined,
): number {
  return (
    (softened(shape, pictured, styleMore) > 0 ? PICTURE_FLAG : 0) |
    (shape === SHAPE_NOTE && effectsOf(styleMore).drops.length > 0 ? OWN_SHADOW_FLAG : 0)
  );
}

/**
 * lockedAt
 *
 * Args:    bytes: a chunk's instances, as bytes; i: a brick of it
 * Returns: whether it is locked (docs/specs/lock.md)
 */
export function lockedAt(bytes: Uint8Array, i: number): boolean {
  return ((bytes[i * INSTANCE_BYTES + BORDER_OFFSET] ?? 0) & LOCKED_FLAG) !== 0;
}

/**
 * lineColorOf
 *
 * Args:    fields: a brick
 * Returns: the colour its line is drawn in: its border's own, or its one colour
 *          (docs/specs/stroke-colour.md)
 */
export function lineColorOf(fields: Pick<BrickFields, 'color' | 'strokeColor'>): number {
  return fields.strokeColor ?? fields.color;
}

/**
 * lineColorAt
 *
 * Args:    bytes: a chunk's instances, as bytes; i: a brick of it
 * Returns: the colour its line is drawn in: an index in BRICK_COLORS, or one of the board's own
 *          colours; its text's too, but for the bricks whose border has its own (textColorAt)
 */
export function lineColorAt(bytes: Uint8Array, i: number): number {
  return bytes[i * INSTANCE_BYTES + COLOR_OFFSET] ?? 0;
}

/**
 * holds
 *
 * Args:    x, y: a board point; left, top, width, height: a brick's box; shape: its shape; look: its
 *          look (docs/specs/shape-settings.md), 0 for none
 * Returns: whether the brick holds the point: its box, edges included, or for an ellipse or a
 * diamond the shape inscribed in it, or a rectangle's outline when its look sets one (a pill, a
 * parallelogram, a hexagon), its outline (and so its border, drawn inside) included. A
 * frame holds its whole box here; the hit test finds it only on its title or its border
 * (frameHolds, hit-test.ts)
 */
export function holds(
  x: number,
  y: number,
  left: number,
  top: number,
  width: number,
  height: number,
  shape: number,
  look = 0,
): boolean {
  if (x < left || x > left + width || y < top || y > top + height) {
    return false;
  }

  if (shape === SHAPE_RECTANGLE && hasOutline(look)) {
    return holdsLook({ x: left, y: top, width, height }, look, { x, y });
  }

  if (shape !== SHAPE_ELLIPSE && shape !== SHAPE_DIAMOND) {
    return true;
  }

  const dx = (x - left - width / 2) / (width / 2);
  const dy = (y - top - height / 2) / (height / 2);

  return shape === SHAPE_DIAMOND ? Math.abs(dx) + Math.abs(dy) <= 1 : dx * dx + dy * dy <= 1;
}

// The rich flag's bit in the style (docs/specs/rich-text.md)
const RICH_BIT = 0b1000;

/**
 * richAt
 *
 * Args:    bytes: a chunk's instances, as bytes; i: a brick of it
 * Returns: whether its text is rich, read as Markdown line by line (docs/specs/rich-text.md)
 */
export function richAt(bytes: Uint8Array, i: number): boolean {
  return ((bytes[i * INSTANCE_BYTES + STYLE_OFFSET] ?? 0) & RICH_BIT) !== 0;
}

/**
 * lookAt
 *
 * Args:    shorts: a chunk's instances, as uint16; i: a brick of it
 * Returns: its look (docs/specs/shape-settings.md, free-values.md), 0 for none
 */
export function lookAt(shorts: Uint16Array, i: number): number {
  const at = i * (INSTANCE_BYTES / 2) + LOOK_SHORT;
  return ((shorts[at] ?? 0) | ((shorts[at + 1] ?? 0) << 16)) >>> 0;
}

/**
 * lookHalves
 *
 * Args:    look: a packed look
 * Returns: the two uint16 an instance holds it in
 */
export function lookHalves(look: number): [number, number] {
  return [look & 0xffff, look >>> 16];
}

/**
 * chunkKey
 *
 * Args:    cx, cy: a chunk
 * Returns: its key in the maps of the front
 */
export function chunkKey(cx: number, cy: number): string {
  return `${String(cx)},${String(cy)}`;
}

/**
 * toGpuLayout
 *
 * Args:    chunk: a decoded chunk
 * Returns: its instances, INSTANCE_BYTES each, in its order, positions from the chunk's origin
 * Purpose: done in the worker, so the main thread only copies bytes to the GPU
 */
export function toGpuLayout(chunk: Chunk): ArrayBuffer {
  const buffer = new ArrayBuffer(chunk.count * INSTANCE_BYTES);
  const floats = new Float32Array(buffer);
  const bytes = new Uint8Array(buffer);
  const shorts = new Uint16Array(buffer);

  chunk.cell.forEach((cell, i) => {
    const at = i * FLOATS_PER_INSTANCE;
    const fill = i * INSTANCE_BYTES + FILL_OFFSET;
    const paint = paintParts(value(chunk.fill, i));
    floats[at] = (cell % CHUNK_CELLS) * CELL_SIZE + value(chunk.x, i) * CHUNK_STEP;
    floats[at + 1] = Math.floor(cell / CHUNK_CELLS) * CELL_SIZE + value(chunk.y, i) * CHUNK_STEP;
    floats[at + 2] = value(chunk.width, i) * CHUNK_STEP;
    floats[at + 3] = value(chunk.height, i) * CHUNK_STEP;
    // The theme's fill and colour; a board's own are set below
    bytes[fill] = paint.fill;
    bytes[fill + 1] = paint.color;
    bytes[fill + 2] = value(chunk.lettering, i);
    bytes[fill + 3] = value(chunk.style, i);
    shorts[i * (INSTANCE_BYTES / 2) + ANGLE_SHORT] = value(chunk.angle, i);
    // The border's preset width, a width of its own set below (docs/specs/free-values.md); the lock
    bytes[i * INSTANCE_BYTES + BORDER_OFFSET] =
      borderHalves(value(chunk.style, i) & 3) | (paint.locked === 1 ? LOCKED_FLAG : 0);
  });

  // The borders of their own width and the texts of their own size, the few bricks that have one
  // (docs/specs/free-values.md)
  const { index: sized, pair: sizes } = chunk.sizes;

  for (let n = 0; n < sized.length; n += 1) {
    const at = value(sized, n) * INSTANCE_BYTES;
    // A width of 0 is the preset's, already written; the lock kept; the text's own size, or 0
    const now = bytes[at + BORDER_OFFSET] ?? 0;
    bytes[at + BORDER_OFFSET] =
      (value(sizes, n * 2) || now & BORDER_HALVES_MASK) | (now & LOCKED_FLAG);
    bytes[at + TEXT_PX_OFFSET] = value(sizes, n * 2 + 1);
  }

  // The bricks too large for the chunk's uint16 sides (docs/specs/layouts-without-limits.md)
  const { index: large, width, height } = chunk.large;

  for (let n = 0; n < large.length; n += 1) {
    const at = value(large, n) * FLOATS_PER_INSTANCE;
    floats[at + 2] = value(width, n);
    floats[at + 3] = value(height, n);
  }

  // The looks, the few bricks that have one (docs/specs/shape-settings.md); the others stay 0
  const { index, look } = chunk.looks;

  for (let n = 0; n < index.length; n += 1) {
    const at = value(index, n) * (INSTANCE_BYTES / 2) + LOOK_SHORT;
    const packed = value(look, n);
    shorts[at] = packed & 0xffff;
    shorts[at + 1] = packed >>> 16;
  }

  // The bricks painted in the board's own colours (docs/specs/free-values.md)
  const { index: painted, pair } = chunk.paints;

  for (let n = 0; n < painted.length; n += 1) {
    const at = value(painted, n) * INSTANCE_BYTES + FILL_OFFSET;
    bytes[at] = value(pair, n * 2);
    bytes[at + 1] = value(pair, n * 2 + 1);
  }

  // The borders of a colour of their own (docs/specs/stroke-colour.md): the shader reads that
  // byte for the line alone, so it holds the line's; the text's is kept apart (chunk-load.ts)
  const { index: outlined, color: strokeColors } = chunk.strokeColors;

  for (let n = 0; n < outlined.length; n += 1) {
    bytes[value(outlined, n) * INSTANCE_BYTES + COLOR_OFFSET] = value(strokeColors, n);
  }

  // The boxes filled with a picture (docs/specs/shadow-and-image-fill.md): none to look for in a
  // chunk with no picture at all
  if (chunk.imageHashes.length > 0) {
    chunk.imageIndex.forEach((image, i) => {
      if (image !== NO_IMAGE_INDEX) {
        mark(bytes, i, fillFlags(shapeAt(bytes, i), true, NO_SHADOW));
      }
    });
  }

  // The bricks whose style draws them apart (docs/specs/inspector-looks.md)
  chunk.parents.style.forEach((style, n) => {
    const i = value(chunk.parents.index, n);

    if (style !== '' && drawnStyled(shapeAt(bytes, i), lookAt(shorts, i), parseStyle(style))) {
      mark(bytes, i, PICTURE_FLAG);
    }
  });

  // The shadows, among the few bricks with a POC's value (docs/specs/figma-like-pocs.md)
  const { index: extra, shadow } = chunk.extras;
  const words = new Uint32Array(buffer);

  for (let n = 0; n < extra.length; n += 1) {
    const i = value(extra, n);
    words[i * (INSTANCE_BYTES / 4) + SHADOW_WORD] = value(shadow, n);
    mark(bytes, i, fillFlags(shapeAt(bytes, i), false, value(shadow, n)));
  }

  // The bodies softened by their look, the notes with a shadow in it (docs/specs/inspector-looks.md)
  const { index: styled, style } = chunk.parents;

  for (let n = 0; n < styled.length; n += 1) {
    if (style[n]) {
      const i = value(styled, n);
      const pictured = (chunk.imageIndex[i] ?? NO_IMAGE_INDEX) !== NO_IMAGE_INDEX;
      mark(bytes, i, effectFlags(shapeAt(bytes, i), pictured, style[n]));
    }
  }

  return buffer;
}

// A brick's marks added to its border byte
function mark(bytes: Uint8Array, i: number, flags: number): void {
  const at = i * INSTANCE_BYTES + BORDER_OFFSET;
  bytes[at] = value(bytes, at) | flags;
}

// The value at i of a column, i within its length (the chunk's count): the fallback is never
// taken, hence left out of the coverage
function value(column: ArrayLike<number>, i: number): number {
  /* v8 ignore next */
  return column[i] ?? 0;
}
