// The bricks as the GPU reads them (docs/specs/brick.md, Front): one instance a brick, 28 bytes
// interleaved: x, y (float32, board units from the chunk's origin), width, height (float32, board
// units), then the fill's index in BRICK_FILLS, the colour's index in BRICK_COLORS
// (docs/specs/diamond-and-colours.md), the lettering and the style (uint8, normalised by the
// shader, which holds both palettes; their bits as the chunk's: the text's size, alignment and
// free text, docs/specs/free-text.md, and frame, docs/specs/frames.md; border, dashed, shape,
// hand-sized), then the angle (float32, in turns, docs/specs/rotation.md: x, y, width and height
// stay the brick's unturned, turned about its centre), then the look (uint16, packed as
// board.look.ts holds it: a rectangle's corners, slant and points, a fill's opacity,
// docs/specs/shape-settings.md), then the brick's role on a diagram page (uint16,
// docs/specs/database-tables.md: a Database page's block is drawn by its role, not by the
// bricks' shader). Positions are kept
// relative to their
// chunk, as a game keeps them near a floating origin: small numbers keep float32's precision at
// the largest zoom, where absolute ones would jitter. One buffer a chunk, uploaded once when it
// arrives.
import {
  ANGLE_STEPS,
  SHAPE_DIAMOND,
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

/** Where an instance's angle lies, a float32 in turns (docs/specs/rotation.md). */
export const ANGLE_OFFSET = FILL_OFFSET + 4;

/** The float32 of an instance its angle is, counted from the instance's first. */
export const ANGLE_FLOAT = ANGLE_OFFSET / 4;

/** Where an instance's look lies, a uint16 (docs/specs/shape-settings.md), two bytes after it kept. */
export const LOOK_OFFSET = ANGLE_OFFSET + 4;

/** The uint16 of an instance its look is, counted from the instance's first. */
export const LOOK_SHORT = LOOK_OFFSET / 2;

/** The uint16 of an instance its role is (docs/specs/database-tables.md), after its look. */
export const ROLE_SHORT = LOOK_SHORT + 1;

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
 * Returns: its text's size (an index in TEXT_SIZES) and alignment
 */
export function letteringAt(bytes: Uint8Array, i: number): { textSize: number; align: number } {
  return letteringParts(bytes[i * INSTANCE_BYTES + LETTERING_OFFSET] ?? 0);
}

/**
 * textSizeAt
 *
 * Args:    bytes: a chunk's instances, as bytes; i: a brick of it
 * Returns: its text's size, an index in TEXT_SIZES: letteringAt without an object, for a scan
 * of every brick of a chunk
 */
export function textSizeAt(bytes: Uint8Array, i: number): number {
  return (bytes[i * INSTANCE_BYTES + LETTERING_OFFSET] ?? 0) & LETTERING_SIZE_MASK;
}

/** The bit of an instance's fill byte that marks a locked brick (docs/specs/lock.md). */
export const LOCKED_FILL_SHIFT = 6;

/** The bits of an instance's fill byte its fill's index is. */
export const FILL_INDEX_MASK = 7;

/**
 * lockedAt
 *
 * Args:    bytes: a chunk's instances, as bytes; i: a brick of it
 * Returns: whether it is locked (docs/specs/lock.md)
 */
export function lockedAt(bytes: Uint8Array, i: number): boolean {
  return (((bytes[i * INSTANCE_BYTES + FILL_OFFSET] ?? 0) >> LOCKED_FILL_SHIFT) & 1) === 1;
}

/**
 * colorAt
 *
 * Args:    bytes: a chunk's instances, as bytes; i: a brick of it
 * Returns: its colour, an index in BRICK_COLORS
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
 * Returns: its look (docs/specs/shape-settings.md), 0 for none
 */
export function lookAt(shorts: Uint16Array, i: number): number {
  return shorts[i * (INSTANCE_BYTES / 2) + LOOK_SHORT] ?? 0;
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

  chunk.cell.forEach((cell, i) => {
    const at = i * FLOATS_PER_INSTANCE;
    const fill = i * INSTANCE_BYTES + FILL_OFFSET;
    const paint = paintParts(value(chunk.fill, i));
    floats[at] = (cell % CHUNK_CELLS) * CELL_SIZE + value(chunk.x, i) * CHUNK_STEP;
    floats[at + 1] = Math.floor(cell / CHUNK_CELLS) * CELL_SIZE + value(chunk.y, i) * CHUNK_STEP;
    floats[at + 2] = value(chunk.width, i) * CHUNK_STEP;
    floats[at + 3] = value(chunk.height, i) * CHUNK_STEP;
    // The fill's byte holds the lock in bit 6, as the chunk's paint does: the shader masks it
    bytes[fill] = paint.fill | (paint.locked << LOCKED_FILL_SHIFT);
    bytes[fill + 1] = paint.color;
    bytes[fill + 2] = value(chunk.lettering, i);
    bytes[fill + 3] = value(chunk.style, i);
    // A step of ANGLE_STEPS is a power of two: the float holds it exactly
    floats[at + ANGLE_FLOAT] = value(chunk.angle, i) / ANGLE_STEPS;
  });

  // The looks, the few bricks that have one (docs/specs/shape-settings.md); the others stay 0
  const shorts = new Uint16Array(buffer);
  const { index, look } = chunk.looks;

  for (let n = 0; n < index.length; n += 1) {
    shorts[value(index, n) * (INSTANCE_BYTES / 2) + LOOK_SHORT] = value(look, n);
  }

  // The roles, the few bricks of a diagram page that have one (docs/specs/database-tables.md)
  const roles = chunk.roles;

  for (let n = 0; n < roles.index.length; n += 1) {
    shorts[value(roles.index, n) * (INSTANCE_BYTES / 2) + ROLE_SHORT] = value(roles.role, n);
  }

  return buffer;
}

// The value at i of a column, i within its length (the chunk's count): the fallback is never
// taken, hence left out of the coverage
function value(column: ArrayLike<number>, i: number): number {
  /* v8 ignore next */
  return column[i] ?? 0;
}
