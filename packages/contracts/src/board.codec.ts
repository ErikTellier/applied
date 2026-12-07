// The board's binary format, the body of GET /v1/board/squares (docs/specs/whiteboard-engine.md):
// a header of 12 bytes (the magic "SQRS", the version, the square count, as little-endian
// uint32), then four columns of `count` values each: x, y, size (float32, board units) and color
// (uint32, 0xRRGGBB), 16 bytes a square. The columns are typed-array views on the buffer, so a
// board of a million squares is read without a copy; their byte order is the platform's,
// little-endian on every target (x86, ARM), which the tests assert.

/** The first four bytes of a board: "SQRS" in ASCII. */
export const BOARD_MAGIC = 'SQRS';

/** The version of the format this codec reads and writes. */
export const BOARD_VERSION = 1;

/** The size of the header: magic, version, count, 4 bytes each. */
export const HEADER_BYTES = 12;

/** The size of one square across the four columns. */
export const SQUARE_BYTES = 16;

// The byte offsets of the header's fields
const VERSION_OFFSET = 4;
const COUNT_OFFSET = 8;

// The size of one value of a column
const VALUE_BYTES = 4;

/**
 * Squares
 *
 * Usage:  the squares of a board, as columns of the same length: square i is
 * (x[i], y[i], size[i], color[i]), in the order they are drawn.
 * Fields:
 *   - x, y:  the top-left corner, in board units
 *   - size:  the side, in board units
 *   - color: the fill, 0xRRGGBB
 */
export interface Squares {
  readonly x: Float32Array<ArrayBuffer>;
  readonly y: Float32Array<ArrayBuffer>;
  readonly size: Float32Array<ArrayBuffer>;
  readonly color: Uint32Array<ArrayBuffer>;
}

/**
 * allocate
 *
 * Args:    count: the number of squares, a non-negative integer
 * Returns: an encoded board of `count` squares, all zero, and its columns as views on it
 * Purpose: lets a writer fill the columns in place (the API from its rows) without building
 * them first; throws when the count is not a valid uint32
 */
export function allocate(count: number): { buffer: ArrayBuffer; squares: Squares } {
  if (!Number.isInteger(count) || count < 0 || count > 0xffff_ffff) {
    throw new RangeError(`Not a square count: ${String(count)}`);
  }

  const buffer = new ArrayBuffer(HEADER_BYTES + count * SQUARE_BYTES);
  const header = new DataView(buffer);

  for (let i = 0; i < BOARD_MAGIC.length; i++) {
    header.setUint8(i, BOARD_MAGIC.charCodeAt(i));
  }

  header.setUint32(VERSION_OFFSET, BOARD_VERSION, true);
  header.setUint32(COUNT_OFFSET, count, true);

  return { buffer, squares: columns(buffer, count) };
}

/**
 * encode
 *
 * Args:    squares: columns of the same length
 * Returns: the board in the binary format
 * Purpose: the whole board in one buffer; throws when the columns differ in length
 */
export function encode(squares: Squares): ArrayBuffer {
  const count = squares.x.length;

  if (
    squares.y.length !== count ||
    squares.size.length !== count ||
    squares.color.length !== count
  ) {
    throw new RangeError('The columns of the squares differ in length.');
  }

  const board = allocate(count);
  board.squares.x.set(squares.x);
  board.squares.y.set(squares.y);
  board.squares.size.set(squares.size);
  board.squares.color.set(squares.color);

  return board.buffer;
}

/**
 * decode
 *
 * Args:    buffer: a board in the binary format
 * Returns: its squares, as views on the buffer (not copied: the buffer must not change after)
 * Purpose: reads a board; throws when the magic, the version or the length is wrong
 */
export function decode(buffer: ArrayBuffer): Squares {
  if (buffer.byteLength < HEADER_BYTES) {
    throw new RangeError(`A board holds at least ${String(HEADER_BYTES)} bytes.`);
  }

  const header = new DataView(buffer);
  const magic = String.fromCharCode(
    ...Array.from({ length: BOARD_MAGIC.length }, (_, i) => header.getUint8(i)),
  );

  if (magic !== BOARD_MAGIC) {
    throw new RangeError(`Not a board: its magic is not ${BOARD_MAGIC}.`);
  }

  const version = header.getUint32(VERSION_OFFSET, true);

  if (version !== BOARD_VERSION) {
    throw new RangeError(`Unknown board version: ${String(version)}.`);
  }

  const count = header.getUint32(COUNT_OFFSET, true);
  const expected = HEADER_BYTES + count * SQUARE_BYTES;

  if (buffer.byteLength !== expected) {
    throw new RangeError(
      `A board of ${String(count)} squares holds ${String(expected)} bytes, not ${String(buffer.byteLength)}.`,
    );
  }

  return columns(buffer, count);
}

/**
 * columns
 *
 * Args:    buffer: a board of `count` squares; count: its square count
 * Returns: the four columns, as views on the buffer after the header
 */
function columns(buffer: ArrayBuffer, count: number): Squares {
  const column = (index: number): number => HEADER_BYTES + index * count * VALUE_BYTES;

  return {
    x: new Float32Array(buffer, column(0), count),
    y: new Float32Array(buffer, column(1), count),
    size: new Float32Array(buffer, column(2), count),
    color: new Uint32Array(buffer, column(3), count),
  };
}
