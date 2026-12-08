// Baking the board (criterion 3 of docs/specs/engine-optimisation.md, on bricks since
// docs/specs/brick.md): each brick in the chunk of its top-left corner, in id order, chunks row
// by row; each chunk's preview tile is its level-0 tiles reduced three times and joined 2 × 2, a
// brick overhanging from a neighbour included, all laid in one atlas.
import { allocateBricks } from '@applied/contracts/brick';
import {
  BOARD_BACKGROUND,
  CELL_SIZE,
  CHUNK_CELLS,
  CHUNK_SIZE,
  chunkBricks,
  decodeChunk,
  PREVIEW_TILE_PX,
} from '@applied/contracts/chunk';
import { gunzipSync } from 'node:zlib';
import { PNG } from 'pngjs';
import {
  bakeBoard,
  bakePreview,
  MAX_ATLAS_PX,
  patchPreview,
  sortIntoChunks,
  type BakedPreview,
} from '../../src/board/board.bake.js';
import { paintTile, reduceTiles, TILE_PX, type TilePixels } from '../../src/board/board.raster.js';
import { bricksOf } from './bricks.harness.js';

// The pixels of chunk (cx, cy)'s tile in a baked preview atlas
function tileOf(preview: BakedPreview | null, cx: number, cy: number): Uint8ClampedArray {
  const atlas = PNG.sync.read(preview?.png ?? Buffer.alloc(0));
  const left = (cx - (preview?.cx ?? 0)) * PREVIEW_TILE_PX;
  const top = (cy - (preview?.cy ?? 0)) * PREVIEW_TILE_PX;
  const tile = new Uint8ClampedArray(PREVIEW_TILE_PX * PREVIEW_TILE_PX * 4);

  for (let row = 0; row < PREVIEW_TILE_PX; row++) {
    const start = ((top + row) * atlas.width + left) * 4;
    tile.set(atlas.data.subarray(start, start + PREVIEW_TILE_PX * 4), row * PREVIEW_TILE_PX * 4);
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
const EMPTY = onBackground(new Uint8ClampedArray(PREVIEW_TILE_PX * PREVIEW_TILE_PX * 4));

// The RGBA of a pixel
function pixel(tile: Uint8ClampedArray, x: number, y: number): number[] {
  const at = (y * PREVIEW_TILE_PX + x) * 4;

  return Array.from(tile.subarray(at, at + 4));
}

describe('sortIntoChunks', () => {
  it('puts each brick in the chunk of its top-left corner, chunks row by row, ids in order', () => {
    const chunks = sortIntoChunks(
      bricksOf([
        [CHUNK_SIZE + 5, 0, 40, 40],
        [5, CHUNK_SIZE + 5, 40, 40],
        [5, 5, 40, 40],
        [CHUNK_SIZE - 1, 5, 240, 40],
        [-5, 5, 40, 40],
        [CHUNK_SIZE + 6, 1, 40, 40],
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
    expect(sortIntoChunks(allocateBricks(0))).toEqual([]);
  });
});

describe('bakeBoard', () => {
  it('encodes each chunk, gzipped, its bricks in drawing order, texts included', () => {
    const bricks = bricksOf([
      [CHUNK_SIZE + 5, 0, 176, 72, 1, 'Client web'],
      [5, 5, 40, 40, 2],
      [CHUNK_SIZE + 6, 1, 40, 40, 3, 'API'],
    ]);

    const { chunks } = bakeBoard(bricks);

    expect(chunks.map(({ cx, cy, count }) => [cx, cy, count])).toEqual([
      [0, 0, 1],
      [1, 0, 2],
    ]);
    const second = chunkBricks(
      decodeChunk(new Uint8Array(gunzipSync(chunks[1]?.bytes ?? Buffer.alloc(0))).buffer),
    );
    expect(Array.from(second.fill)).toEqual([1, 3]);
    expect(Array.from(second.width)).toEqual([176, 40]);
    expect(second.text).toEqual(['Client web', 'API']);
  });

  it("makes a chunk's preview its level-0 tiles reduced three times, joined 2 × 2", () => {
    // Bricks in two cells of chunk (0, 0): (0, 0) and (3, 5)
    const bricks = bricksOf([
      [100, 200, 240, 120, 6],
      [3 * CELL_SIZE + 500, 5 * CELL_SIZE + 700, 176, 72, 3],
      [110, 210, 80, 40, 2],
    ]);
    const level0 = Array.from({ length: CHUNK_CELLS }, (_, gy) =>
      Array.from({ length: CHUNK_CELLS }, (_, gx) =>
        paintTile(bricks, gx * CELL_SIZE, gy * CELL_SIZE),
      ),
    );
    let level: (TilePixels | null)[][] = level0;

    while (level.length > 2) {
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

    // The four reduced tiles joined, the empty ones transparent
    const joined = new Uint8ClampedArray(PREVIEW_TILE_PX * PREVIEW_TILE_PX * 4);
    level.forEach((row, ty) => {
      row.forEach((tile, tx) => {
        for (let y = 0; tile && y < TILE_PX; y++) {
          joined.set(
            tile.subarray(y * TILE_PX * 4, (y + 1) * TILE_PX * 4),
            ((ty * TILE_PX + y) * PREVIEW_TILE_PX + tx * TILE_PX) * 4,
          );
        }
      });
    });

    const { preview } = bakeBoard(bricks);

    // The chunk alone: no brick reaches a neighbour
    expect(preview).toMatchObject({ cx: 0, cy: 0, columns: 1, rows: 1 });
    // A few colours: the palette keeps them exactly
    expect(tileOf(preview, 0, 0)).toEqual(onBackground(joined));
  });

  it('lays the atlas from the top-left chunk something lies on', () => {
    const bricks = bricksOf([[2 * CHUNK_SIZE + 100, CHUNK_SIZE + 100, 240, 120, 6]]);

    const { preview } = bakeBoard(bricks);

    expect(preview).toMatchObject({ cx: 2, cy: 1, columns: 1, rows: 1 });
    expect(PNG.sync.read(preview?.png ?? Buffer.alloc(0)).width).toBe(PREVIEW_TILE_PX);
    expect(tileOf(preview, 2, 1)).not.toEqual(EMPTY);
  });

  it('refuses an atlas wider than MAX_ATLAS_PX', () => {
    const columns = MAX_ATLAS_PX / PREVIEW_TILE_PX;
    const bricks = bricksOf([
      [100, 100, 40, 40, 6],
      [columns * CHUNK_SIZE + 100, 100, 40, 40, 6],
    ]);

    expect(() => bakeBoard(bricks)).toThrow(RangeError);
  });

  it('paints the overhang of a brick on the empty chunk it reaches', () => {
    // Starts 8 units left of chunk (1, 0), 40 units wide: its right part lies on chunk (1, 0)
    const bricks = bricksOf([[CHUNK_SIZE - 8, 4_000, 40, 40, 6]]);

    const { chunks, preview } = bakeBoard(bricks);
    const right = tileOf(preview, 1, 0);

    expect(chunks.map(({ cx, cy }) => [cx, cy])).toEqual([[0, 0]]);
    // In a preview tile a pixel is 64 units: the 32 overhanging units cover a quarter of pixel
    // (0, 62), pink (more red than green) over the background; the next one is the background
    const [red = 0, green = 0] = pixel(right, 0, 62);
    expect(red).toBeGreaterThan(green);
    expect(pixel(right, 1, 62)).toEqual([...UNDER, 255]);
  });

  it("paints a neighbour's brick under the chunk's own, in drawing order", () => {
    // A brick of chunk (0, 0) overhanging into chunk (1, 0), under one of chunk (1, 0)
    const bricks = bricksOf([
      [CHUNK_SIZE, 4_000, 40, 40, 3],
      [CHUNK_SIZE - 8, 4_000, 40, 40, 6],
    ]);

    const { preview } = bakeBoard(bricks);
    const right = tileOf(preview, 1, 0);

    // Chunk (0, 0) is drawn first, so the green brick of chunk (1, 0) covers the pink overhang
    const [red = 0, green = 0] = pixel(right, 0, 62);
    expect(green).toBeGreaterThan(red);
  });

  it('bakes no chunk for an empty board, and a preview of the background at chunk (0, 0)', () => {
    const { chunks, preview } = bakeBoard(allocateBricks(0));

    expect(chunks).toEqual([]);
    expect(preview).toMatchObject({ cx: 0, cy: 0, columns: 1, rows: 1 });
    expect(PNG.sync.read(Buffer.from(preview?.png ?? [])).width).toBe(PREVIEW_TILE_PX);
  });
});

describe('patchPreview', () => {
  // A brick in each of chunks (0, 0), (1, 0), (0, 1) and (1, 1), the first overhanging (1, 0)
  const rows: [number, number, number, number, number][] = [
    [CHUNK_SIZE - 8, 4_000, 40, 40, 6],
    [CHUNK_SIZE + 3_000, 9_000, 900, 300, 3],
    [5_000, CHUNK_SIZE + 7_000, 600, 600, 2],
    [CHUNK_SIZE + 12_000, CHUNK_SIZE + 2_000, 2_000, 400, 4],
  ];
  const all = [
    { cx: 0, cy: 0 },
    { cx: 1, cy: 0 },
    { cx: 0, cy: 1 },
    { cx: 1, cy: 1 },
  ];

  // Whether two atlases show the same pixels, their palettes and compression aside
  const samePixels = (a: BakedPreview | null, b: BakedPreview | null): boolean => {
    const [left, right] = [
      PNG.sync.read(a?.png ?? Buffer.alloc(0)),
      PNG.sync.read(b?.png ?? Buffer.alloc(0)),
    ];
    return (
      left.width === right.width && left.height === right.height && left.data.equals(right.data)
    );
  };

  it('paints the tiles given again, as a whole bake of the bricks now', () => {
    const before = bakePreview(bricksOf(rows));
    // The first brick moved within its chunk, the second given another fill
    const now = bricksOf([
      [CHUNK_SIZE - 3_000, 6_000, 40, 40, 6],
      [CHUNK_SIZE + 3_000, 9_000, 900, 300, 7],
      ...rows.slice(2),
    ]);

    const patched = before && patchPreview(before, now, all);

    expect(patched).not.toBeNull();
    expect(samePixels(patched, bakePreview(now))).toBe(true);
  });

  it('paints a tile left empty with the background', () => {
    const before = bakePreview(bricksOf(rows));
    const now = bricksOf([rows[0], rows[2], rows[3]].filter((row) => row !== undefined));

    const patched = before && patchPreview(before, now, [{ cx: 1, cy: 0 }]);

    // The overhang of the first brick stays: only the second brick's pixels go
    expect(samePixels(patched, bakePreview(now))).toBe(true);
    expect(tileOf(patched, 1, 0)).not.toEqual(tileOf(before, 1, 0));
  });

  it('gives null when a tile with something on it falls outside the atlas', () => {
    const before = bakePreview(bricksOf(rows));
    const now = bricksOf([...rows, [2 * CHUNK_SIZE + 100, 100, 200, 200, 5]]);

    expect(before && patchPreview(before, now, [{ cx: 2, cy: 0 }])).toBeNull();
  });

  it('leaves out an empty tile outside the atlas', () => {
    const before = bakePreview(bricksOf(rows));

    const patched = before && patchPreview(before, bricksOf(rows), [{ cx: 5, cy: 5 }]);

    expect(samePixels(patched, before)).toBe(true);
  });
});
