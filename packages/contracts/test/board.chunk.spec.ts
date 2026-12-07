// A chunk's binary format (criterion 1 of docs/specs/engine-optimisation.md): each value comes
// back within half its step (1/32 unit), the colour exact, 10 bytes a square; a buffer that is
// not a chunk of this version is refused, and so is a square outside its chunk.
import { allocate, type Squares } from '../src/board.codec.js';
import {
  CELL_SIZE,
  CHUNK_HEADER_BYTES,
  CHUNK_SIZE,
  CHUNK_SQUARE_BYTES,
  CHUNK_STEP,
  CHUNK_VERSION,
  chunkOf,
  chunkSquares,
  decodeChunk,
  encodeChunk,
} from '../src/board.chunk.js';

// Squares from [x, y, size, color] rows
function squaresOf(rows: [number, number, number, number][]): Squares {
  const { squares } = allocate(rows.length);

  rows.forEach(([x, y, size, color], i) => {
    squares.x[i] = x;
    squares.y[i] = y;
    squares.size[i] = size;
    squares.color[i] = color;
  });

  return squares;
}

// Squares spread over chunk (cx, cy) from a seeded sequence, sizes 10 to 40
function spread(cx: number, cy: number, count: number): Squares {
  const { squares } = allocate(count);
  let state = 7;
  const next = (): number => {
    state = (state * 1_103_515_245 + 12_345) >>> 0;
    return state / 4_294_967_296;
  };

  for (let i = 0; i < count; i++) {
    squares.x[i] = cx * CHUNK_SIZE + next() * CHUNK_SIZE;
    squares.y[i] = cy * CHUNK_SIZE + next() * CHUNK_SIZE;
    squares.size[i] = 10 + next() * 30;
    squares.color[i] = Math.floor(next() * 0x1000000);
  }

  return squares;
}

// The largest gap between two columns
function largestGap(a: Float32Array, b: Float32Array): number {
  return a.reduce((largest, value, i) => Math.max(largest, Math.abs(value - (b[i] ?? 0))), 0);
}

// A valid chunk whose header is then changed by `change`
function corrupted(change: (header: DataView) => void): ArrayBuffer {
  const buffer = encodeChunk(0, 0, squaresOf([[1, 2, 10, 0]]));
  change(new DataView(buffer));
  return buffer;
}

describe('chunk codec', () => {
  it('gives back each square within half a step, the colour exact', () => {
    const squares = spread(-3, 2, 5_000);

    const decoded = chunkSquares(decodeChunk(encodeChunk(-3, 2, squares)));

    expect(largestGap(decoded.x, squares.x)).toBeLessThanOrEqual(CHUNK_STEP / 2 + 1e-9);
    expect(largestGap(decoded.y, squares.y)).toBeLessThanOrEqual(CHUNK_STEP / 2 + 1e-9);
    expect(largestGap(decoded.size, squares.size)).toBeLessThanOrEqual(CHUNK_STEP / 2 + 1e-9);
    expect(decoded.color).toEqual(squares.color);
  });

  it('gives back exactly the values on the 1/32 grid, in their order', () => {
    const squares = squaresOf([
      [0, 0, CHUNK_STEP, 0x000000],
      [CELL_SIZE * 3 + 12.5, CELL_SIZE * 7 + 0.03125, 40, 0xff8800],
      [CHUNK_SIZE - CHUNK_STEP, 100.25, 2047.96875, 0xffffff],
    ]);

    const decoded = chunkSquares(decodeChunk(encodeChunk(0, 0, squares)));

    expect(decoded).toEqual(squares);
  });

  it('names the cell of each square in the chunk, y × 8 + x', () => {
    const chunk = decodeChunk(
      encodeChunk(
        1,
        0,
        squaresOf([
          [CHUNK_SIZE, 0, 10, 0],
          [CHUNK_SIZE + CELL_SIZE * 2, CELL_SIZE * 5, 10, 0],
          [CHUNK_SIZE * 2 - 1, CHUNK_SIZE - 1, 10, 0],
        ]),
      ),
    );

    expect(Array.from(chunk.cell)).toEqual([0, 5 * 8 + 2, 63]);
  });

  it('keeps a square rounding onto the far edge on the last step', () => {
    const decoded = chunkSquares(
      decodeChunk(encodeChunk(0, 0, squaresOf([[CHUNK_SIZE - 0.001, 0, 10, 0]]))),
    );

    expect(decoded.x[0]).toBe(CHUNK_SIZE - CHUNK_STEP);
  });

  it('weighs 10 bytes a square after a 20-byte header, and says where it lies', () => {
    const buffer = encodeChunk(4, -1, spread(4, -1, 1_000));
    const chunk = decodeChunk(buffer);

    expect(buffer.byteLength).toBe(CHUNK_HEADER_BYTES + 1_000 * CHUNK_SQUARE_BYTES);
    expect([chunk.cx, chunk.cy, chunk.count]).toEqual([4, -1, 1_000]);
  });

  it('encodes an empty chunk', () => {
    const chunk = decodeChunk(encodeChunk(0, 0, allocate(0).squares));

    expect(chunk.count).toBe(0);
  });

  it('refuses a square outside its chunk, or of a size it cannot hold', () => {
    expect(() => encodeChunk(0, 0, squaresOf([[-1, 0, 10, 0]]))).toThrow(/outside its chunk/);
    expect(() => encodeChunk(0, 0, squaresOf([[0, CHUNK_SIZE, 10, 0]]))).toThrow(
      /outside its chunk/,
    );
    expect(() => encodeChunk(0, 0, squaresOf([[0, 0, 0, 0]]))).toThrow(/size/);
    expect(() => encodeChunk(0, 0, squaresOf([[0, 0, 2048, 0]]))).toThrow(/size/);
  });

  it('refuses a buffer too short, of another magic, version or length', () => {
    expect(() => decodeChunk(new ArrayBuffer(8))).toThrow(/at least/);
    expect(() =>
      decodeChunk(
        corrupted((header) => {
          header.setUint8(0, 0x41);
        }),
      ),
    ).toThrow(/magic/);
    expect(() =>
      decodeChunk(
        corrupted((header) => {
          header.setUint32(4, CHUNK_VERSION + 1, true);
        }),
      ),
    ).toThrow(/version/);
    expect(() =>
      decodeChunk(
        corrupted((header) => {
          header.setUint32(8, 2, true);
        }),
      ),
    ).toThrow(/holds/);
  });
});

describe('chunkOf', () => {
  it('gives the chunk of a point, 16 384 units a side', () => {
    expect(chunkOf(0, 0)).toEqual({ cx: 0, cy: 0 });
    expect(chunkOf(CHUNK_SIZE - 0.5, CHUNK_SIZE)).toEqual({ cx: 0, cy: 1 });
    expect(chunkOf(-0.5, -CHUNK_SIZE)).toEqual({ cx: -1, cy: -1 });
  });
});
