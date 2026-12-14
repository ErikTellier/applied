// The bricks as the GPU reads them (docs/specs/brick.md, Front): one instance a brick, 28 bytes
// interleaved: x, y (float32, board units from the chunk's origin), width, height (float32, board
// units), then the fill's index in BRICK_FILLS, the colour's index in BRICK_COLORS
// (docs/specs/diamond-and-colours.md), the lettering and the style (uint8, normalised by the
// shader, which holds both palettes; their bits as the chunk's: the text's size, alignment and
// free text, docs/specs/free-text.md, and frame, docs/specs/frames.md; border, dashed, shape,
// hand-sized), then the angle (float32, in turns, docs/specs/rotation.md: x, y, width and height
// stay the brick's unturned, turned about its centre; a uint16 of ANGLE_STEPS a turn, as the
// chunk holds it, then the border's width in half units, its preset's or its own, and a byte kept
// for the text's size, docs/specs/free-values.md), then the look (uint16, packed as
// board.look.ts holds it: a rectangle's corners, slant and points, a fill's opacity,
// docs/specs/shape-settings.md), then the flags (uint8: bit 0 a locked brick, docs/specs/lock.md)
// and a byte kept at 0. The fill and the colour take their whole bytes, 0 to 255
// (docs/specs/free-values.md). Positions are kept relative to their
// chunk, as a game keeps them near a floating origin: small numbers keep float32's precision at
// the largest zoom, where absolute ones would jitter. One buffer a chunk, uploaded once when it
// arrives.
import {
  ANGLE_STEPS,
  borderHalves,
  SHAPE_DIAMOND,
  textSizeCode,
  SHAPE_ELLIPSE,
  SHAPE_RECTANGLE,
} from '@applied/contracts/brick';
import { hasOutline, holdsLook } from '@applied/contracts/look';
import {
  CELL_SIZE,
  CHUNK_CELLS,
  CHUNK_STEP,
  LETTERING_SIZE_MASK,
  letteringParts,
  letteringShape,
  paintParts,
  type Chunk,
} from '@applied/contracts/chunk';

/** The bytes of one instance. */
export const INSTANCE_BYTES = 28;

/** Where an instance's fill, colour and style start, after its four float32. */
export const FILL_OFFSET = 16;

/** Where an instance's colour lies, after its fill. */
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
  return bytes[i * INSTANCE_BYTES + BORDER_OFFSET] ?? 0;
}

/**
 * Where an instance's look lies, a uint32 (docs/specs/shape-settings.md, free-values.md): its bit
 * 31 marks a look of free values, its bit 30 is the lock's (FLAGS_OFFSET).
 */
export const LOOK_OFFSET = ANGLE_OFFSET + 4;

/** The first uint16 of an instance's look, counted from the instance's first. */
export const LOOK_SHORT = LOOK_OFFSET / 2;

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

/** Where an instance's flags lie: the look's last byte (docs/specs/free-values.md). */
export const FLAGS_OFFSET = LOOK_OFFSET + 3;

/** The bit of an instance's flags that marks a locked brick (docs/specs/lock.md): the look's 30. */
export const LOCKED_FLAG = 0x40;

// The lock's bit in the look's upper half, left out when the look is read
const LOCKED_HALF = LOCKED_FLAG << 8;

/**
 * lockedAt
 *
 * Args:    bytes: a chunk's instances, as bytes; i: a brick of it
 * Returns: whether it is locked (docs/specs/lock.md)
 */
export function lockedAt(bytes: Uint8Array, i: number): boolean {
  return ((bytes[i * INSTANCE_BYTES + FLAGS_OFFSET] ?? 0) & LOCKED_FLAG) !== 0;
}

/**
 * colorAt
 *
 * Args:    bytes: a chunk's instances, as bytes; i: a brick of it
 * Returns: its colour: an index in BRICK_COLORS, or one of the board's own colours
 */
export function colorAt(bytes: Uint8Array, i: number): number {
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
 * Returns: its look (docs/specs/shape-settings.md, free-values.md), 0 for none, its lock left out
 */
export function lookAt(shorts: Uint16Array, i: number): number {
  const at = i * (INSTANCE_BYTES / 2) + LOOK_SHORT;
  return ((shorts[at] ?? 0) | (((shorts[at + 1] ?? 0) & ~LOCKED_HALF) << 16)) >>> 0;
}

/**
 * lookHalves
 *
 * Args:    look: a packed look; locked: whether its brick is locked
 * Returns: the two uint16 an instance holds them in, the lock in the second's bit 14
 */
export function lookHalves(look: number, locked: boolean): [number, number] {
  return [look & 0xffff, ((look >>> 16) & ~LOCKED_HALF) | (locked ? LOCKED_HALF : 0)];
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
    // The theme's fill and colour; a board's own are set below. The lock goes in the flags
    bytes[fill] = paint.fill;
    bytes[fill + 1] = paint.color;
    bytes[i * INSTANCE_BYTES + FLAGS_OFFSET] = paint.locked === 1 ? LOCKED_FLAG : 0;
    bytes[fill + 2] = value(chunk.lettering, i);
    bytes[fill + 3] = value(chunk.style, i);
    shorts[i * (INSTANCE_BYTES / 2) + ANGLE_SHORT] = value(chunk.angle, i);
    // The border's preset width; a width of its own is set below (docs/specs/free-values.md)
    bytes[i * INSTANCE_BYTES + BORDER_OFFSET] = borderHalves(value(chunk.style, i) & 3);
  });

  // The borders of their own width and the texts of their own size, the few bricks that have one
  // (docs/specs/free-values.md)
  const { index: sized, pair: sizes } = chunk.sizes;

  for (let n = 0; n < sized.length; n += 1) {
    const at = value(sized, n) * INSTANCE_BYTES;
    // A width of 0 is the preset's, already written; the text's own size, or 0
    bytes[at + BORDER_OFFSET] = value(sizes, n * 2) || (bytes[at + BORDER_OFFSET] ?? 0);
    bytes[at + TEXT_PX_OFFSET] = value(sizes, n * 2 + 1);
  }

  // The looks, the few bricks that have one (docs/specs/shape-settings.md); the others stay 0
  const { index, look } = chunk.looks;

  for (let n = 0; n < index.length; n += 1) {
    const at = value(index, n) * (INSTANCE_BYTES / 2) + LOOK_SHORT;
    const packed = value(look, n);
    shorts[at] = packed & 0xffff;
    // The upper half keeps the lock, set above
    shorts[at + 1] = ((packed >>> 16) & ~LOCKED_HALF) | ((shorts[at + 1] ?? 0) & LOCKED_HALF);
  }

  // The bricks painted in the board's own colours (docs/specs/free-values.md)
  const { index: painted, pair } = chunk.paints;

  for (let n = 0; n < painted.length; n += 1) {
    const at = value(painted, n) * INSTANCE_BYTES + FILL_OFFSET;
    bytes[at] = value(pair, n * 2);
    bytes[at + 1] = value(pair, n * 2 + 1);
  }

  return buffer;
}

// The value at i of a column, i within its length (the chunk's count): the fallback is never
// taken, hence left out of the coverage
function value(column: ArrayLike<number>, i: number): number {
  /* v8 ignore next */
  return column[i] ?? 0;
}
