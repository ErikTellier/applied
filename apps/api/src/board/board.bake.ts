// Baking the board (docs/specs/engine-optimisation.md, Baked assets): what the seed prepares so the
// API sends it as it is. The squares sorted into chunks of 8 × 8 cells, in drawing order (chunks
// row by row, `id` order within a chunk), each chunk encoded then gzipped; and the preview atlas,
// as a game packs its sprites in one sheet: the preview tile of every chunk something lies on (a
// square may overhang a neighbour, even an empty one), its 64 level-0 tiles reduced three times,
// all laid in one image at their places, encoded as one PNG, so the page asks for it once.
import { allocate, type Squares } from '@applied/contracts/board';
import {
  BOARD_BACKGROUND,
  CELL_SIZE,
  CHUNK_CELLS,
  chunkOf,
  encodeChunk,
} from '@applied/contracts/chunk';
import { gzipSync } from 'node:zlib';
import { toPaletteImage } from './board.palette.js';
import { encodePng } from './board.png.js';
import { paintTile, reduceTiles, TILE_PX, type TilePixels } from './board.raster.js';

// Smallest rather than fastest: a chunk is compressed once, then sent many times
const GZIP_LEVEL = 9;

const CHANNELS = 4;

/**
 * ChunkOfSquares
 *
 * Usage:  a chunk and the indices of its squares in the board, in drawing order.
 */
export interface ChunkOfSquares {
  cx: number;
  cy: number;
  indices: Uint32Array<ArrayBuffer>;
}

/** The side of the preview atlas at most, in pixels: a texture every WebGL 2 GPU takes. */
export const MAX_ATLAS_PX = 4096;

/**
 * BakedChunk, BakedPreview
 *
 * Usage:  a row of board_chunk (its bytes gzipped); the row of board_preview: the atlas of the
 * preview tiles, columns × rows tiles of TILE_PX, the one at its top-left that of chunk (cx, cy).
 */
export interface BakedChunk {
  cx: number;
  cy: number;
  count: number;
  bytes: Buffer;
}

export interface BakedPreview {
  cx: number;
  cy: number;
  columns: number;
  rows: number;
  png: Buffer;
}

/**
 * sortIntoChunks
 *
 * Args:    squares: the board, in id order
 * Returns: its non-empty chunks, row by row (cy, then cx), each with its squares in id order
 * Purpose: the drawing order of the board: chunk after chunk
 */
export function sortIntoChunks(squares: Squares): ChunkOfSquares[] {
  const groups = new Map<string, { cx: number; cy: number; indices: number[] }>();

  squares.x.forEach((x, i) => {
    const { cx, cy } = chunkOf(x, squares.y[i] ?? 0);
    const key = `${String(cx)},${String(cy)}`;
    const group = groups.get(key) ?? { cx, cy, indices: [] };
    group.indices.push(i);
    groups.set(key, group);
  });

  return [...groups.values()]
    .sort((a, b) => a.cy - b.cy || a.cx - b.cx)
    .map(({ cx, cy, indices }) => ({ cx, cy, indices: Uint32Array.from(indices) }));
}

/**
 * bakeBoard
 *
 * Args:    squares: the board, in id order
 * Returns: its chunks, encoded and gzipped, and its preview atlas as PNG (null for an empty
 * board); throws when the atlas would exceed MAX_ATLAS_PX a side
 */
export function bakeBoard(squares: Squares): {
  chunks: BakedChunk[];
  preview: BakedPreview | null;
} {
  const chunks = sortIntoChunks(squares);
  const cells = cellsInDrawingOrder(squares, chunks);

  return {
    chunks: chunks.map(({ cx, cy, indices }) => ({
      cx,
      cy,
      count: indices.length,
      bytes: gzipSync(Buffer.from(encodeChunk(cx, cy, subset(squares, indices))), {
        level: GZIP_LEVEL,
      }),
    })),
    preview: previewAtlas(squares, cells, previewChunks(chunks)),
  };
}

/**
 * previewAtlas
 *
 * Args:    squares, cells: the board; places: the chunks a preview tile may show something on
 * Returns: the atlas: the rectangle of chunks spanning those places, each one's tile at its
 * place, the rest the background; null when there is no place
 */
function previewAtlas(
  squares: Squares,
  cells: Cells,
  places: { cx: number; cy: number }[],
): BakedPreview | null {
  if (places.length === 0) {
    return null;
  }

  const cx = Math.min(...places.map((place) => place.cx));
  const cy = Math.min(...places.map((place) => place.cy));
  const columns = Math.max(...places.map((place) => place.cx)) - cx + 1;
  const rows = Math.max(...places.map((place) => place.cy)) - cy + 1;
  const width = columns * TILE_PX;
  const height = rows * TILE_PX;

  if (Math.max(width, height) > MAX_ATLAS_PX) {
    throw new RangeError(
      `bakeBoard: a preview atlas of ${String(width)}×${String(height)} px exceeds ${String(MAX_ATLAS_PX)}`,
    );
  }

  const atlas = new Uint8ClampedArray(width * height * CHANNELS);

  for (const place of places) {
    const tile = previewTile(squares, cells, place.cx, place.cy);

    for (let row = 0; tile && row < TILE_PX; row++) {
      atlas.set(
        tile.subarray(row * TILE_PX * CHANNELS, (row + 1) * TILE_PX * CHANNELS),
        (((place.cy - cy) * TILE_PX + row) * width + (place.cx - cx) * TILE_PX) * CHANNELS,
      );
    }
  }

  return {
    cx,
    cy,
    columns,
    rows,
    png: encodePng(toPaletteImage(atlas, BOARD_BACKGROUND), width, height),
  };
}

/**
 * previewChunks
 *
 * Args:    chunks: the board's non-empty chunks
 * Returns: the chunks a preview tile may show something on, row by row: those and their
 * neighbours right, below and right-below, where their squares may overhang
 */
function previewChunks(chunks: ChunkOfSquares[]): { cx: number; cy: number }[] {
  const places = new Map<string, { cx: number; cy: number }>();

  for (const { cx, cy } of chunks) {
    for (const [dx, dy] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ] as const) {
      places.set(cellKey(cx + dx, cy + dy), { cx: cx + dx, cy: cy + dy });
    }
  }

  return [...places.values()].sort((a, b) => a.cy - b.cy || a.cx - b.cx);
}

/**
 * previewTile
 *
 * Args:    squares: the board; cells: its squares by cell, in drawing order; cx, cy: a chunk
 * Returns: the chunk's preview (level 3), or null when nothing lies on it
 * Purpose: each of its 64 cells painted at level 0 with every square that may reach it (its own
 * and those of the cells left and above, a square overhanging by 40 units at most), in drawing
 * order, then reduced three times
 */
function previewTile(squares: Squares, cells: Cells, cx: number, cy: number): TilePixels | null {
  let level: (TilePixels | null)[][] = Array.from({ length: CHUNK_CELLS }, (_, row) =>
    Array.from({ length: CHUNK_CELLS }, (_, column) => {
      const gx = cx * CHUNK_CELLS + column;
      const gy = cy * CHUNK_CELLS + row;
      const reaching = [
        ...(cells.byKey.get(cellKey(gx - 1, gy - 1)) ?? []),
        ...(cells.byKey.get(cellKey(gx, gy - 1)) ?? []),
        ...(cells.byKey.get(cellKey(gx - 1, gy)) ?? []),
        ...(cells.byKey.get(cellKey(gx, gy)) ?? []),
      ];

      return reaching.length === 0
        ? null
        : paintTile(
            subset(
              squares,
              Uint32Array.from(reaching).sort(
                (a, b) => (cells.rank[a] ?? 0) - (cells.rank[b] ?? 0),
              ),
            ),
            gx * CELL_SIZE,
            gy * CELL_SIZE,
          );
    }),
  );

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

  return level[0]?.[0] ?? null;
}

/**
 * Cells
 *
 * Usage:  the board's squares by cell ("gx,gy"), each list in drawing order, and each square's
 * rank in that order, to put the squares of several cells back in order.
 */
interface Cells {
  byKey: Map<string, number[]>;
  rank: Uint32Array<ArrayBuffer>;
}

// The squares of each cell, and their ranks, from the chunks in drawing order
function cellsInDrawingOrder(squares: Squares, chunks: ChunkOfSquares[]): Cells {
  const byKey = new Map<string, number[]>();
  const rank = new Uint32Array(squares.x.length);
  let next = 0;

  for (const { indices } of chunks) {
    for (const i of indices) {
      const key = cellKey(
        Math.floor((squares.x[i] ?? 0) / CELL_SIZE),
        Math.floor((squares.y[i] ?? 0) / CELL_SIZE),
      );
      const cell = byKey.get(key) ?? [];
      cell.push(i);
      byKey.set(key, cell);
      rank[i] = next;
      next += 1;
    }
  }

  return { byKey, rank };
}

function cellKey(gx: number, gy: number): string {
  return `${String(gx)},${String(gy)}`;
}

// The squares at these indices, in this order
function subset(squares: Squares, indices: Uint32Array): Squares {
  const { squares: picked } = allocate(indices.length);

  indices.forEach((index, i) => {
    picked.x[i] = squares.x[index] ?? 0;
    picked.y[i] = squares.y[index] ?? 0;
    picked.size[i] = squares.size[index] ?? 0;
    picked.color[i] = squares.color[index] ?? 0;
  });

  return picked;
}
