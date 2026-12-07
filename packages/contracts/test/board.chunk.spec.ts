// A chunk's binary format (criterion 1 of docs/specs/brick.md): each value comes back within half
// its step (1/32 unit), fill, style and text exact, 15 bytes a brick and its text; a buffer that
// is not a chunk of this version is refused, and so is a brick outside its chunk or its limits.
import { allocateBricks, type Bricks } from '../src/board.brick.js';
import {
  CELL_SIZE,
  CHUNK_BRICK_BYTES,
  CHUNK_CELLS,
  CHUNK_HEADER_BYTES,
  CHUNK_SIZE,
  CHUNK_STEP,
  CHUNK_VERSION,
  chunkBricks,
  chunkOf,
  chunkTexts,
  decodeChunk,
  encodeChunk,
  styleOf,
  styleParts,
} from '../src/board.chunk.js';

// A brick: [x, y, width, height, fill, border, dashed, textSize, text]
type Row = [number, number, number, number, number, number, number, number, string];

// Bricks from rows
function bricksOf(rows: Row[]): Bricks {
  const bricks = allocateBricks(rows.length);

  rows.forEach(([x, y, width, height, fill, border, dashed, textSize, text], i) => {
    bricks.x[i] = x;
    bricks.y[i] = y;
    bricks.width[i] = width;
    bricks.height[i] = height;
    bricks.fill[i] = fill;
    bricks.border[i] = border;
    bricks.dashed[i] = dashed;
    bricks.textSize[i] = textSize;
    bricks.text[i] = text;
  });

  return bricks;
}

// Bricks spread over chunk (cx, cy) from a seeded sequence, every style and some texts
function spread(cx: number, cy: number, count: number): Bricks {
  const bricks = allocateBricks(count);
  let state = 7;
  const next = (): number => {
    state = (state * 1_103_515_245 + 12_345) >>> 0;
    return state / 4_294_967_296;
  };

  for (let i = 0; i < count; i++) {
    bricks.x[i] = cx * CHUNK_SIZE + next() * CHUNK_SIZE;
    bricks.y[i] = cy * CHUNK_SIZE + next() * CHUNK_SIZE;
    bricks.width[i] = 40 + next() * 2_000;
    bricks.height[i] = 40 + next() * 2_000;
    bricks.fill[i] = i % 8;
    bricks.border[i] = i % 3;
    bricks.dashed[i] = i % 2;
    bricks.textSize[i] = i % 4;
    bricks.text[i] = i % 5 === 0 ? '' : `Brique ${String(i)} — été`;
  }

  return bricks;
}

// The largest gap between two columns
function largestGap(a: Float32Array, b: Float32Array): number {
  return a.reduce((largest, value, i) => Math.max(largest, Math.abs(value - (b[i] ?? 0))), 0);
}

const ONE: Row = [1, 2, 40, 40, 0, 0, 0, 0, 'ab'];

// A valid chunk whose header is then changed by `change`
function corrupted(change: (header: DataView) => void): ArrayBuffer {
  const buffer = encodeChunk(0, 0, bricksOf([ONE]));
  change(new DataView(buffer));
  return buffer;
}

describe('chunk codec', () => {
  it('gives back each brick within half a step, fill, style and text exact', () => {
    const bricks = spread(-3, 2, 5_000);

    const chunk = decodeChunk(encodeChunk(-3, 2, bricks));
    const decoded = chunkBricks(chunk);

    for (const column of ['x', 'y', 'width', 'height'] as const) {
      expect(largestGap(decoded[column], bricks[column])).toBeLessThanOrEqual(
        CHUNK_STEP / 2 + 1e-9,
      );
    }

    expect(decoded.fill).toEqual(bricks.fill);
    expect(decoded.border).toEqual(bricks.border);
    expect(decoded.dashed).toEqual(bricks.dashed);
    expect(decoded.textSize).toEqual(bricks.textSize);
    expect(decoded.text).toEqual(bricks.text);
    expect(chunkTexts(chunk)).toEqual(bricks.text);
  });

  it('gives back exactly the values on the 1/32 grid, in their order', () => {
    const bricks = bricksOf([
      [0, 0, 40, 40, 0, 0, 0, 0, ''],
      [CELL_SIZE * 3 + 12.5, CELL_SIZE * 7 + 0.03125, 176, 72, 2, 1, 0, 1, 'API passerelle'],
      [CHUNK_SIZE - CHUNK_STEP, 100.25, 2047, 2046.96875, 7, 2, 1, 3, 'Ça marche ✓'],
    ]);

    const decoded = chunkBricks(decodeChunk(encodeChunk(0, 0, bricks)));

    expect(decoded).toEqual(bricks);
  });

  it('names the cell of each brick in the chunk, y × 16 + x', () => {
    const chunk = decodeChunk(
      encodeChunk(
        1,
        0,
        bricksOf([
          [CHUNK_SIZE, 0, 40, 40, 0, 0, 0, 0, ''],
          [CHUNK_SIZE + CELL_SIZE * 2, CELL_SIZE * 5, 40, 40, 0, 0, 0, 0, ''],
          [CHUNK_SIZE * 2 - 1, CHUNK_SIZE - 1, 40, 40, 0, 0, 0, 0, ''],
        ]),
      ),
    );

    expect(Array.from(chunk.cell)).toEqual([0, 5 * CHUNK_CELLS + 2, 255]);
  });

  it('keeps a brick rounding onto the far edge on the last step', () => {
    const decoded = chunkBricks(
      decodeChunk(encodeChunk(0, 0, bricksOf([[CHUNK_SIZE - 0.001, 0, 40, 40, 0, 0, 0, 0, '']]))),
    );

    expect(decoded.x[0]).toBe(CHUNK_SIZE - CHUNK_STEP);
  });

  it('weighs 15 bytes a brick and its text after a 20-byte header, and says where it lies', () => {
    const bricks = bricksOf([ONE, [3, 4, 50, 60, 1, 1, 1, 1, 'été']]);
    bricks.x.forEach((x, i) => {
      bricks.x[i] = x + 4 * CHUNK_SIZE;
      bricks.y[i] = (bricks.y[i] ?? 0) - CHUNK_SIZE;
    });
    const buffer = encodeChunk(4, -1, bricks);
    const chunk = decodeChunk(buffer);

    // 'ab' is 2 bytes, 'été' 5; the offsets hold one more than the bricks
    expect(buffer.byteLength).toBe(CHUNK_HEADER_BYTES + 2 * CHUNK_BRICK_BYTES + 4 + 7);
    expect([chunk.cx, chunk.cy, chunk.count]).toEqual([4, -1, 2]);
    expect(Array.from(chunk.textOffsets)).toEqual([0, 2, 7]);
  });

  it('encodes an empty chunk', () => {
    const chunk = decodeChunk(encodeChunk(0, 0, allocateBricks(0)));

    expect(chunk.count).toBe(0);
  });

  it('refuses a brick outside its chunk', () => {
    expect(() => encodeChunk(0, 0, bricksOf([[-1, 0, 40, 40, 0, 0, 0, 0, '']]))).toThrow(
      /outside its chunk/,
    );
    expect(() => encodeChunk(0, 0, bricksOf([[0, CHUNK_SIZE, 40, 40, 0, 0, 0, 0, '']]))).toThrow(
      /outside its chunk/,
    );
  });

  it("refuses a brick beyond a brick's limits", () => {
    const refused: [Row, RegExp][] = [
      [[0, 0, 39, 40, 0, 0, 0, 0, ''], /side/],
      [[0, 0, 40, 2048, 0, 0, 0, 0, ''], /side/],
      [[0, 0, 40, 40, 8, 0, 0, 0, ''], /fill/],
      [[0, 0, 40, 40, 0, 3, 0, 0, ''], /border/],
      [[0, 0, 40, 40, 0, 0, 2, 0, ''], /dash/],
      [[0, 0, 40, 40, 0, 0, 0, 4, ''], /text size/],
      [[0, 0, 40, 40, 0, 0, 0, 0, 'é'.repeat(501)], /longer/],
    ];

    for (const [row, message] of refused) {
      expect(() => encodeChunk(0, 0, bricksOf([row]))).toThrow(message);
    }

    expect(() =>
      encodeChunk(0, 0, bricksOf([[0, 0, 40, 40, 0, 0, 0, 0, '✓'.repeat(500)]])),
    ).not.toThrow();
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
    ).toThrow(/holds at least/);
    expect(() =>
      decodeChunk(
        corrupted((header) => {
          // The last offset, the texts' length: one byte more than there is
          header.setUint32(CHUNK_HEADER_BYTES + 8 + 4, 3, true);
        }),
      ),
    ).toThrow(/holds 42 bytes/);
  });
});

describe('style', () => {
  it('packs the border, the dash and the text size in one byte, and back', () => {
    for (const parts of [
      { border: 0, dashed: 0, textSize: 0 },
      { border: 2, dashed: 1, textSize: 3 },
      { border: 1, dashed: 0, textSize: 2 },
    ]) {
      expect(styleParts(styleOf(parts.border, parts.dashed, parts.textSize))).toEqual(parts);
    }

    expect(styleOf(2, 1, 3)).toBe(0b11110);
  });
});

describe('chunkOf', () => {
  it('gives the chunk of a point, 16 384 units a side', () => {
    expect(chunkOf(0, 0)).toEqual({ cx: 0, cy: 0 });
    expect(chunkOf(CHUNK_SIZE - 0.5, CHUNK_SIZE)).toEqual({ cx: 0, cy: 1 });
    expect(chunkOf(-0.5, -CHUNK_SIZE)).toEqual({ cx: -1, cy: -1 });
  });
});
