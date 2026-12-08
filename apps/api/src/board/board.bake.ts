// Baking the board (docs/specs/engine-optimisation.md, Baked assets; docs/specs/brick.md for the
// bricks): what the seed prepares so the API sends it as it is. The bricks sorted into chunks of
// 16 × 16 cells, in drawing order (chunks row by row, `id` order within a chunk), each chunk
// encoded then gzipped; and the preview atlas, as a game packs its sprites in one sheet: the
// preview tile of every chunk something lies on (a brick may overhang a neighbour, even an empty
// one), its 256 level-0 tiles reduced three times to 2 × 2 and joined (PREVIEW_TILE_PX, 64 units a
// pixel), all laid in one image at their places, encoded as one PNG, so the page asks for it
// once.
import { allocateBricks, type Bricks } from '@applied/contracts/brick';
import {
  BOARD_BACKGROUND,
  CELL_SIZE,
  CHUNK_CELLS,
  chunkOf,
  encodeChunk,
  PREVIEW_TILE_PX,
} from '@applied/contracts/chunk';
import { gzipSync } from 'node:zlib';
import { toGivenPalette, toPaletteImage } from './board.palette.js';
import { decodePng, encodePng, FAST } from './board.png.js';
import { paintTile, reduceTiles, TILE_PX, type TilePixels } from './board.raster.js';

// Smallest rather than fastest: a chunk is compressed once, then sent many times
const GZIP_LEVEL = 9;

const CHANNELS = 4;

/**
 * ChunkOfBricks
 *
 * Usage:  a chunk and the indices of its bricks in the board, in drawing order.
 */
export interface ChunkOfBricks {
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
 * preview tiles, columns × rows tiles of PREVIEW_TILE_PX, the one at its top-left that of chunk (cx, cy).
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
 * Args:    bricks: the board, in id order
 * Returns: its non-empty chunks, row by row (cy, then cx), each with its bricks in id order
 * Purpose: the drawing order of the board: chunk after chunk
 */
export function sortIntoChunks(bricks: Bricks): ChunkOfBricks[] {
  const groups = new Map<string, { cx: number; cy: number; indices: number[] }>();

  bricks.x.forEach((x, i) => {
    const { cx, cy } = chunkOf(x, bricks.y[i] ?? 0);
    const key = `${String(cx)},${String(cy)}`;
    const group = groups.get(key) ?? { cx, cy, indices: [] };
    group.indices.push(i);
    groups.set(key, group);
  });

  return [...groups.values()]
    .sort((a, b) => a.cy - b.cy || a.cx - b.cx)
    .map(({ cx, cy, indices }) => ({ cx, cy, indices: Uint32Array.from(indices) }));
}

// The place of an empty board's preview
const EMPTY_PLACE = { cx: 0, cy: 0 };

/**
 * bakeBoard
 *
 * Args:    bricks: the board, in id order
 * Returns: its chunks, encoded and gzipped, and its preview atlas as PNG (for an empty board,
 * chunk (0, 0)'s tile, the background alone); throws when the atlas would exceed MAX_ATLAS_PX a
 * side
 */
export function bakeBoard(bricks: Bricks): {
  chunks: BakedChunk[];
  preview: BakedPreview | null;
} {
  const chunks = sortIntoChunks(bricks);
  const cells = cellsInDrawingOrder(bricks, chunks);

  return {
    // The seed writes the bricks with ids 1, 2, 3… in their order
    chunks: chunks.map(({ cx, cy, indices }) =>
      bakeChunk(
        cx,
        cy,
        subset(bricks, indices),
        indices.map((i) => i + 1),
      ),
    ),
    // An empty board's preview: chunk (0, 0)'s tile, the background alone
    preview: previewAtlas(
      bricks,
      cells,
      bricks.x.length > 0 ? previewChunks(bricks) : [EMPTY_PLACE],
    ),
  };
}

/**
 * bakeChunk
 *
 * Args:    cx, cy: a chunk; bricks: its bricks, in id order (one at least); ids: theirs
 * Returns: the chunk encoded and gzipped, as the seed bakes it
 * Purpose: the seed's bake and the bakes of the changes (board.rebake.ts) give the same bytes
 */
export function bakeChunk(
  cx: number,
  cy: number,
  bricks: Bricks,
  ids: ArrayLike<number>,
): BakedChunk {
  return {
    cx,
    cy,
    count: bricks.x.length,
    bytes: gzipSync(Buffer.from(encodeChunk(cx, cy, bricks, ids)), { level: GZIP_LEVEL }),
  };
}

/**
 * bakePreview
 *
 * Args:    bricks: the board, in id order (only their places, sizes and fills are read)
 * Returns: its preview atlas, as bakeBoard's; null for an empty board
 */
export function bakePreview(bricks: Bricks): BakedPreview | null {
  return previewAtlas(
    bricks,
    cellsInDrawingOrder(bricks, sortIntoChunks(bricks)),
    previewChunks(bricks),
  );
}

/**
 * patchPreview
 *
 * Args:
 *   - preview: the atlas as baked last
 *   - bricks:  in id order, every brick of the chunks given and of those left of, above, and
 *              above-left of them (only their places, sizes and fills are read)
 *   - places:  the chunks whose tile to paint again
 *
 * Returns: the atlas with those tiles painted again, as bakePreview paints them, its other tiles
 * as they were, the colours it lacks added to its palette while there is room (then the nearest
 * stands for them); null when a tile with something on it falls outside the atlas (the board
 * grew: the whole preview is baked again)
 * Purpose: a bake of the preview after a few changes, in a fraction of a second on a million
 * bricks
 */
export function patchPreview(
  preview: BakedPreview,
  bricks: Bricks,
  places: { cx: number; cy: number }[],
): BakedPreview | null {
  const cells = cellsInDrawingOrder(bricks, sortIntoChunks(bricks));
  const { image, width, height } = decodePng(preview.png);
  let palette = image.palette;
  const { indices } = image;
  const empty = new Uint8ClampedArray(PREVIEW_TILE_PX * PREVIEW_TILE_PX * CHANNELS);

  for (const place of places) {
    const tile = previewTile(bricks, cells, place.cx, place.cy);
    const column = place.cx - preview.cx;
    const row = place.cy - preview.cy;

    if (column < 0 || column >= preview.columns || row < 0 || row >= preview.rows) {
      if (tile) {
        return null;
      }

      continue;
    }

    const painted = toGivenPalette(tile ?? empty, BOARD_BACKGROUND, palette);
    palette = painted.palette;

    for (let y = 0; y < PREVIEW_TILE_PX; y++) {
      indices.set(
        painted.indices.subarray(y * PREVIEW_TILE_PX, (y + 1) * PREVIEW_TILE_PX),
        (row * PREVIEW_TILE_PX + y) * width + column * PREVIEW_TILE_PX,
      );
    }
  }

  return { ...preview, png: encodePng({ palette, indices }, width, height, FAST) };
}

/**
 * previewAtlas
 *
 * Args:    bricks, cells: the board; places: the chunks a preview tile may show something on
 * Returns: the atlas: the rectangle of chunks spanning those places, each one's tile at its
 * place, the rest the background; null when there is no place
 */
function previewAtlas(
  bricks: Bricks,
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
  const width = columns * PREVIEW_TILE_PX;
  const height = rows * PREVIEW_TILE_PX;

  if (Math.max(width, height) > MAX_ATLAS_PX) {
    throw new RangeError(
      `bakeBoard: a preview atlas of ${String(width)}×${String(height)} px exceeds ${String(MAX_ATLAS_PX)}`,
    );
  }

  const atlas = new Uint8ClampedArray(width * height * CHANNELS);

  for (const place of places) {
    const tile = previewTile(bricks, cells, place.cx, place.cy);

    for (let row = 0; tile && row < PREVIEW_TILE_PX; row++) {
      atlas.set(
        tile.subarray(row * PREVIEW_TILE_PX * CHANNELS, (row + 1) * PREVIEW_TILE_PX * CHANNELS),
        (((place.cy - cy) * PREVIEW_TILE_PX + row) * width + (place.cx - cx) * PREVIEW_TILE_PX) *
          CHANNELS,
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
 * Args:    bricks: the board
 * Returns: the chunks a preview tile shows something on, row by row: those every brick's
 * rectangle meets (a brick may overhang into the chunks right of it and below it)
 */
function previewChunks(bricks: Bricks): { cx: number; cy: number }[] {
  const places = new Map<string, { cx: number; cy: number }>();

  bricks.x.forEach((x, i) => {
    const y = bricks.y[i] ?? 0;
    const first = chunkOf(x, y);
    const last = chunkOf(x + (bricks.width[i] ?? 0), y + (bricks.height[i] ?? 0));

    for (let cy = first.cy; cy <= last.cy; cy++) {
      for (let cx = first.cx; cx <= last.cx; cx++) {
        places.set(cellKey(cx, cy), { cx, cy });
      }
    }
  });

  return [...places.values()].sort((a, b) => a.cy - b.cy || a.cx - b.cx);
}

/**
 * previewTile
 *
 * Args:    bricks: the board; cells: its bricks by cell, in drawing order; cx, cy: a chunk
 * Returns: the chunk's preview (PREVIEW_TILE_PX a side), or null when nothing lies on it
 * Purpose: each of its 256 cells painted at level 0 with every brick that may reach it (its own
 * and those of the cells left and above, a brick being narrower than a cell), in drawing
 * order, reduced until PREVIEW_TILE_PX / TILE_PX tiles a side are left, then joined
 */
function previewTile(bricks: Bricks, cells: Cells, cx: number, cy: number): TilePixels | null {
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
              bricks,
              Uint32Array.from(reaching).sort(
                (a, b) => (cells.rank[a] ?? 0) - (cells.rank[b] ?? 0),
              ),
            ),
            gx * CELL_SIZE,
            gy * CELL_SIZE,
          );
    }),
  );

  while (level.length > TILES_A_PREVIEW) {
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

  return joinTiles(level);
}

// The level-0 tiles a side a chunk's preview is made of, once reduced
const TILES_A_PREVIEW = PREVIEW_TILE_PX / TILE_PX;

// Tiles of TILE_PX, rows of columns, joined into one; null when all are empty (the empty ones
// left transparent, as a reduced tile leaves an empty quarter)
function joinTiles(tiles: (TilePixels | null)[][]): TilePixels | null {
  if (tiles.every((row) => row.every((tile) => tile === null))) {
    return null;
  }

  const side = tiles.length * TILE_PX;
  const joined: TilePixels = new Uint8ClampedArray(side * side * CHANNELS);

  tiles.forEach((row, ty) => {
    row.forEach((tile, tx) => {
      for (let y = 0; tile && y < TILE_PX; y++) {
        joined.set(
          tile.subarray(y * TILE_PX * CHANNELS, (y + 1) * TILE_PX * CHANNELS),
          ((ty * TILE_PX + y) * side + tx * TILE_PX) * CHANNELS,
        );
      }
    });
  });

  return joined;
}

/**
 * Cells
 *
 * Usage:  the board's bricks by cell ("gx,gy"), each list in drawing order, and each brick's
 * rank in that order, to put the bricks of several cells back in order.
 */
interface Cells {
  byKey: Map<string, number[]>;
  rank: Uint32Array<ArrayBuffer>;
}

// The bricks of each cell, and their ranks, from the chunks in drawing order
function cellsInDrawingOrder(bricks: Bricks, chunks: ChunkOfBricks[]): Cells {
  const byKey = new Map<string, number[]>();
  const rank = new Uint32Array(bricks.x.length);
  let next = 0;

  for (const { indices } of chunks) {
    for (const i of indices) {
      const key = cellKey(
        Math.floor((bricks.x[i] ?? 0) / CELL_SIZE),
        Math.floor((bricks.y[i] ?? 0) / CELL_SIZE),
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

// The bricks at these indices, in this order
function subset(bricks: Bricks, indices: Uint32Array): Bricks {
  const picked = allocateBricks(indices.length);

  indices.forEach((index, i) => {
    picked.x[i] = bricks.x[index] ?? 0;
    picked.y[i] = bricks.y[index] ?? 0;
    picked.width[i] = bricks.width[index] ?? 0;
    picked.height[i] = bricks.height[index] ?? 0;
    picked.fill[i] = bricks.fill[index] ?? 0;
    picked.border[i] = bricks.border[index] ?? 0;
    picked.dashed[i] = bricks.dashed[index] ?? 0;
    picked.textSize[i] = bricks.textSize[index] ?? 0;
    picked.text[i] = bricks.text[index] ?? '';
  });

  return picked;
}
