// A chunk of the board, as the seed bakes it and GET /v1/board/:version/chunks/:cx/:cy sends it
// (docs/specs/engine-optimisation.md, Baked assets): the squares whose origin lies in one chunk of
// 8 × 8 cells (16 384 board units a side), in drawing order, 10 bytes a square.
//
// A header of 20 bytes (the magic "SQC1", the version, the count as uint32, the chunk's cx and cy
// as int32, all little-endian), then six columns of `count` values: x, y, size (uint16), cell,
// then red, green, blue (uint8). A square's position is quantised to 1/32 unit from the chunk's
// origin, 19 bits a side: its 3 high bits name the cell (`cell` = cellY × 8 + cellX), its 16 low
// bits are `x` or `y`. The size is in 1/32 unit too. The uint16 columns come first, so they stay
// aligned; the columns are views on the buffer, never copied.
import { allocate, type Squares } from './board.codec.js';

/** The first four bytes of a chunk: "SQC1" in ASCII. */
export const CHUNK_MAGIC = 'SQC1';

/** The version of the format this codec reads and writes. */
export const CHUNK_VERSION = 1;

/** The size of a chunk's header. */
export const CHUNK_HEADER_BYTES = 20;

/** The size of one square across the six columns. */
export const CHUNK_SQUARE_BYTES = 10;

/** The side of a cell, in board units. */
export const CELL_SIZE = 2048;

/** The cells a chunk holds a side. */
export const CHUNK_CELLS = 8;

/** The side of a chunk, in board units. */
export const CHUNK_SIZE = CELL_SIZE * CHUNK_CELLS;

/** The step of the positions and sizes, in board units. */
export const CHUNK_STEP = 1 / 32;

/**
 * The colour of the board under its squares (0xRRGGBB): the front clears to it, the preview
 * tiles are painted on it, so they need no transparency.
 */
export const BOARD_BACKGROUND = 0xf8f9fa;

// Steps a chunk holds a side
const CHUNK_STEPS = CHUNK_SIZE / CHUNK_STEP;
const CELL_BITS = 16;
const CELL_MASK = 0xffff;
const MAX_SIZE_STEPS = 0xffff;

// The byte offsets of the header's fields
const VERSION_OFFSET = 4;
const COUNT_OFFSET = 8;
const CX_OFFSET = 12;
const CY_OFFSET = 16;

/**
 * Chunk
 *
 * Usage:  a decoded chunk: its place and its columns, views on the encoded buffer. Square i lies
 * at chunk origin + cell origin + (x[i], y[i]) × CHUNK_STEP, of side size[i] × CHUNK_STEP.
 */
export interface Chunk {
  readonly cx: number;
  readonly cy: number;
  readonly count: number;
  readonly x: Uint16Array<ArrayBuffer>;
  readonly y: Uint16Array<ArrayBuffer>;
  readonly size: Uint16Array<ArrayBuffer>;
  readonly cell: Uint8Array<ArrayBuffer>;
  readonly red: Uint8Array<ArrayBuffer>;
  readonly green: Uint8Array<ArrayBuffer>;
  readonly blue: Uint8Array<ArrayBuffer>;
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
 * encodeChunk
 *
 * Args:
 *   - cx, cy:  the chunk
 *   - squares: its squares, in drawing order, each with its origin in the chunk
 *
 * Returns: the chunk in its binary format, each value rounded to the nearest 1/32 unit
 * Purpose: the seed's baking; throws when a square lies outside the chunk or its size is not
 * within 1/32 to 2 047.97 units
 */
export function encodeChunk(cx: number, cy: number, squares: Squares): ArrayBuffer {
  const count = squares.x.length;
  const buffer = new ArrayBuffer(CHUNK_HEADER_BYTES + count * CHUNK_SQUARE_BYTES);
  const header = new DataView(buffer);

  for (let i = 0; i < CHUNK_MAGIC.length; i++) {
    header.setUint8(i, CHUNK_MAGIC.charCodeAt(i));
  }

  header.setUint32(VERSION_OFFSET, CHUNK_VERSION, true);
  header.setUint32(COUNT_OFFSET, count, true);
  header.setInt32(CX_OFFSET, cx, true);
  header.setInt32(CY_OFFSET, cy, true);

  const chunk = columns(buffer, cx, cy, count);
  const originX = cx * CHUNK_SIZE;
  const originY = cy * CHUNK_SIZE;

  for (let i = 0; i < count; i++) {
    const x = steps(at(squares.x, i), originX, i);
    const y = steps(at(squares.y, i), originY, i);
    const size = Math.round(at(squares.size, i) / CHUNK_STEP);

    if (size < 1 || size > MAX_SIZE_STEPS) {
      throw new RangeError(`Square ${String(i)}: size ${String(squares.size[i])} out of range.`);
    }

    const color = at(squares.color, i);
    chunk.x[i] = x & CELL_MASK;
    chunk.y[i] = y & CELL_MASK;
    chunk.cell[i] = (y >>> CELL_BITS) * CHUNK_CELLS + (x >>> CELL_BITS);
    chunk.size[i] = size;
    chunk.red[i] = (color >>> 16) & 0xff;
    chunk.green[i] = (color >>> 8) & 0xff;
    chunk.blue[i] = color & 0xff;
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
  if (buffer.byteLength < CHUNK_HEADER_BYTES) {
    throw new RangeError(`A chunk holds at least ${String(CHUNK_HEADER_BYTES)} bytes.`);
  }

  const header = new DataView(buffer);
  const magic = String.fromCharCode(
    ...Array.from({ length: CHUNK_MAGIC.length }, (_, i) => header.getUint8(i)),
  );

  if (magic !== CHUNK_MAGIC) {
    throw new RangeError(`Not a chunk: its magic is not ${CHUNK_MAGIC}.`);
  }

  const version = header.getUint32(VERSION_OFFSET, true);

  if (version !== CHUNK_VERSION) {
    throw new RangeError(`Unknown chunk version: ${String(version)}.`);
  }

  const count = header.getUint32(COUNT_OFFSET, true);
  const expected = CHUNK_HEADER_BYTES + count * CHUNK_SQUARE_BYTES;

  if (buffer.byteLength !== expected) {
    throw new RangeError(
      `A chunk of ${String(count)} squares holds ${String(expected)} bytes, not ${String(buffer.byteLength)}.`,
    );
  }

  return columns(buffer, header.getInt32(CX_OFFSET, true), header.getInt32(CY_OFFSET, true), count);
}

/**
 * chunkSquares
 *
 * Args:    chunk: a decoded chunk
 * Returns: its squares in board units, as the board's columns
 * Purpose: a chunk read back as values, for the API's checks and the tests (the front builds its
 * GPU layout itself)
 */
export function chunkSquares(chunk: Chunk): Squares {
  const { squares } = allocate(chunk.count);
  const originX = chunk.cx * CHUNK_SIZE;
  const originY = chunk.cy * CHUNK_SIZE;

  for (let i = 0; i < chunk.count; i++) {
    const cell = at(chunk.cell, i);
    squares.x[i] = originX + (cell % CHUNK_CELLS) * CELL_SIZE + at(chunk.x, i) * CHUNK_STEP;
    squares.y[i] =
      originY + Math.floor(cell / CHUNK_CELLS) * CELL_SIZE + at(chunk.y, i) * CHUNK_STEP;
    squares.size[i] = at(chunk.size, i) * CHUNK_STEP;
    squares.color[i] = (at(chunk.red, i) << 16) | (at(chunk.green, i) << 8) | at(chunk.blue, i);
  }

  return squares;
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
    throw new RangeError(`Square ${String(index)}: ${String(value)} lies outside its chunk.`);
  }

  return Math.min(Math.round(exact), CHUNK_STEPS - 1);
}

// The six columns, as views on the buffer after the header: the uint16 ones first, aligned
function columns(buffer: ArrayBuffer, cx: number, cy: number, count: number): Chunk {
  const wide = (index: number): number => CHUNK_HEADER_BYTES + index * count * 2;
  const narrow = (index: number): number => wide(3) + index * count;

  return {
    cx,
    cy,
    count,
    x: new Uint16Array(buffer, wide(0), count),
    y: new Uint16Array(buffer, wide(1), count),
    size: new Uint16Array(buffer, wide(2), count),
    cell: new Uint8Array(buffer, narrow(0), count),
    red: new Uint8Array(buffer, narrow(1), count),
    green: new Uint8Array(buffer, narrow(2), count),
    blue: new Uint8Array(buffer, narrow(3), count),
  };
}
