// Baking the board (criterion 3 of docs/specs/engine-optimisation.md): each square in the chunk of
// its origin, in id order, chunks row by row; each chunk's preview tile is its level-0 tiles
// reduced three times, a square overhanging from a neighbour included, all laid in one atlas.
import { allocate, type Squares } from '@applied/contracts/board';
import {
  BOARD_BACKGROUND,
  CELL_SIZE,
  CHUNK_SIZE,
  chunkSquares,
  decodeChunk,
} from '@applied/contracts/chunk';
import { gunzipSync } from 'node:zlib';
import { PNG } from 'pngjs';
import {
  bakeBoard,
  MAX_ATLAS_PX,
  sortIntoChunks,
  type BakedPreview,
} from '../../src/board/board.bake.js';
import { paintTile, reduceTiles, TILE_PX, type TilePixels } from '../../src/board/board.raster.js';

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

// The pixels of chunk (cx, cy)'s tile in a baked preview atlas
function tileOf(preview: BakedPreview | null, cx: number, cy: number): Uint8ClampedArray {
  const atlas = PNG.sync.read(preview?.png ?? Buffer.alloc(0));
  const left = (cx - (preview?.cx ?? 0)) * TILE_PX;
  const top = (cy - (preview?.cy ?? 0)) * TILE_PX;
  const tile = new Uint8ClampedArray(TILE_PX * TILE_PX * 4);

  for (let row = 0; row < TILE_PX; row++) {
    const start = ((top + row) * atlas.width + left) * 4;
    tile.set(atlas.data.subarray(start, start + TILE_PX * 4), row * TILE_PX * 4);
  }

  return tile;
}

// The board's background, as [red, green, blue]
const UNDER = [
  (BOARD_BACKGROUND >> 16) & 0xff,
  (BOARD_BACKGROUND >> 8) & 0xff,
  BOARD_BACKGROUND & 0xff,
];

// RGBA pixels painted on the board's background, opaque: what a baked tile holds
function onBackground(pixels: Uint8ClampedArray | null | undefined): Uint8ClampedArray {
  const painted = new Uint8ClampedArray(pixels?.length ?? 0);

  for (let i = 0; i < painted.length; i += 4) {
    const alpha = (pixels?.[i + 3] ?? 0) / 255;

    for (let c = 0; c < 3; c++) {
      painted[i + c] = Math.round((pixels?.[i + c] ?? 0) * alpha + (UNDER[c] ?? 0) * (1 - alpha));
    }

    painted[i + 3] = 255;
  }

  return painted;
}

// A tile of the background alone
const EMPTY = onBackground(new Uint8ClampedArray(TILE_PX * TILE_PX * 4));

// The RGBA of a pixel
function pixel(tile: Uint8ClampedArray, x: number, y: number): number[] {
  const at = (y * TILE_PX + x) * 4;

  return Array.from(tile.subarray(at, at + 4));
}

describe('sortIntoChunks', () => {
  it('puts each square in the chunk of its origin, chunks row by row, ids in order', () => {
    const chunks = sortIntoChunks(
      squaresOf([
        [CHUNK_SIZE + 5, 0, 10, 0],
        [5, CHUNK_SIZE + 5, 10, 0],
        [5, 5, 10, 0],
        [CHUNK_SIZE - 1, 5, 40, 0],
        [-5, 5, 10, 0],
        [CHUNK_SIZE + 6, 1, 10, 0],
      ]),
    );

    expect(chunks.map(({ cx, cy, indices }) => [cx, cy, Array.from(indices)])).toEqual([
      [-1, 0, [4]],
      [0, 0, [2, 3]],
      [1, 0, [0, 5]],
      [0, 1, [1]],
    ]);
  });

  it('gives no chunk for an empty board', () => {
    expect(sortIntoChunks(allocate(0).squares)).toEqual([]);
  });
});

describe('bakeBoard', () => {
  it('encodes each chunk, gzipped, its squares in drawing order', () => {
    const squares = squaresOf([
      [CHUNK_SIZE + 5, 0, 10, 0x111111],
      [5, 5, 10, 0x222222],
      [CHUNK_SIZE + 6, 1, 10, 0x333333],
    ]);

    const { chunks } = bakeBoard(squares);

    expect(chunks.map(({ cx, cy, count }) => [cx, cy, count])).toEqual([
      [0, 0, 1],
      [1, 0, 2],
    ]);
    const second = chunkSquares(
      decodeChunk(new Uint8Array(gunzipSync(chunks[1]?.bytes ?? Buffer.alloc(0))).buffer),
    );
    expect(Array.from(second.color)).toEqual([0x111111, 0x333333]);
  });

  it("makes a chunk's preview its level-0 tiles reduced three times", () => {
    // Squares in two cells of chunk (0, 0): (0, 0) and (3, 5)
    const squares = squaresOf([
      [100, 200, 40, 0xff0000],
      [3 * CELL_SIZE + 500, 5 * CELL_SIZE + 700, 25, 0x00ff00],
      [110, 210, 20, 0x0000ff],
    ]);
    const level0 = Array.from({ length: 8 }, (_, gy) =>
      Array.from({ length: 8 }, (_, gx) => paintTile(squares, gx * CELL_SIZE, gy * CELL_SIZE)),
    );
    let level: (TilePixels | null)[][] = level0;

    while (level.length > 1) {
      const above = level;
      level = Array.from({ length: above.length / 2 }, (_, row) =>
        Array.from({ length: above.length / 2 }, (_, column) =>
          reduceTiles([
            above[row * 2]?.[column * 2] ?? null,
            above[row * 2]?.[column * 2 + 1] ?? null,
            above[row * 2 + 1]?.[column * 2] ?? null,
            above[row * 2 + 1]?.[column * 2 + 1] ?? null,
          ]),
        ),
      );
    }

    const { preview } = bakeBoard(squares);

    // The chunk and its neighbours right and below, where its squares may overhang
    expect(preview).toMatchObject({ cx: 0, cy: 0, columns: 2, rows: 2 });
    // A few colours: the palette keeps them exactly
    expect(tileOf(preview, 0, 0)).toEqual(onBackground(level[0]?.[0]));
    expect(tileOf(preview, 1, 1)).toEqual(EMPTY);
  });

  it('lays the atlas from the top-left chunk something lies on', () => {
    const squares = squaresOf([[2 * CHUNK_SIZE + 100, CHUNK_SIZE + 100, 40, 0xff0000]]);

    const { preview } = bakeBoard(squares);

    expect(preview).toMatchObject({ cx: 2, cy: 1, columns: 2, rows: 2 });
    expect(PNG.sync.read(preview?.png ?? Buffer.alloc(0)).width).toBe(2 * TILE_PX);
    expect(tileOf(preview, 2, 1)).not.toEqual(EMPTY);
  });

  it('refuses an atlas wider than MAX_ATLAS_PX', () => {
    const columns = MAX_ATLAS_PX / TILE_PX;
    const squares = squaresOf([
      [100, 100, 40, 0xff0000],
      [columns * CHUNK_SIZE + 100, 100, 40, 0xff0000],
    ]);

    expect(() => bakeBoard(squares)).toThrow(RangeError);
  });

  it('paints the overhang of a square on the empty chunk it reaches', () => {
    // Starts 8 units left of chunk (1, 0), 40 units wide: its right part lies on chunk (1, 0)
    const squares = squaresOf([[CHUNK_SIZE - 8, 4_000, 40, 0xff0000]]);

    const { chunks, preview } = bakeBoard(squares);
    const right = tileOf(preview, 1, 0);

    expect(chunks.map(({ cx, cy }) => [cx, cy])).toEqual([[0, 0]]);
    // At level 3 a pixel is 64 units: the 32 overhanging units cover a quarter of pixel
    // (0, 62), red over the background; the next one is the background alone
    const [red = 0, green = 0] = pixel(right, 0, 62);
    expect(red).toBeGreaterThan(green);
    expect(pixel(right, 1, 62)).toEqual([...UNDER, 255]);
  });

  it("paints a neighbour's square under the chunk's own, in drawing order", () => {
    // A square of chunk (0, 0) overhanging into chunk (1, 0), under one of chunk (1, 0)
    const squares = squaresOf([
      [CHUNK_SIZE, 4_000, 40, 0x00ff00],
      [CHUNK_SIZE - 8, 4_000, 40, 0xff0000],
    ]);

    const { preview } = bakeBoard(squares);
    const right = tileOf(preview, 1, 0);

    // Chunk (0, 0) is drawn first, so the green square of chunk (1, 0) covers the red overhang
    const [red = 0, green = 0] = pixel(right, 0, 62);
    expect(green).toBeGreaterThan(red);
  });

  it('bakes nothing for an empty board', () => {
    expect(bakeBoard(allocate(0).squares)).toEqual({ chunks: [], preview: null });
  });
});
