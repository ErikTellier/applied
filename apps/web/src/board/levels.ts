// What a frame draws (docs/specs/engine-optimisation.md, key functionality 1 and 2): a level of
// detail chosen by the zoom, as a game swaps a far model for an image. Zoomed out until a square
// is a fraction of a pixel, the preview tiles alone; above, the squares of the chunks on screen,
// and the tiles of those not loaded yet underneath, so the screen never shows a hole.
import { MAX_REACH, TURNED_OVERHANG } from '@applied/contracts/brick';
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import { chunkBounds } from './chunk-queue.js';
import { chunkKey } from './gpu-layout.js';
import { intersects, type Rect } from './rect.js';
import { SHADOW_REACH } from './shadows.js';

/** Below this zoom (screen pixels per board unit), the board is drawn from its tiles only. */
export const SQUARES_MIN_SCALE = 1 / 64;

/**
 * How far a chunk's bricks may reach past its right and bottom edges: the diagonal of the largest
 * brick, turned (docs/specs/rotation.md), and its shadow past it
 * (docs/specs/shadow-and-image-fill.md).
 */
export const OVERHANG = MAX_REACH + SHADOW_REACH;

/**
 * Place
 *
 * Usage:  a chunk, or the preview tile covering the same square of the board.
 */
export interface Place {
  cx: number;
  cy: number;
}

/**
 * FrameWork
 *
 * Usage:  what one frame draws: the preview tiles (under), the chunks of squares (over).
 */
export interface FrameWork {
  tiles: Place[];
  squares: Place[];
}

/**
 * frameWork
 *
 * Args:
 *   - view:   the board rectangle on screen
 *   - scale:  the view's zoom, screen pixels per board unit
 *   - board:  the board's bounds (its squares' extents), where tiles may exist
 *   - chunks: the board's non-empty chunks
 *   - loaded: the keys of the chunks whose squares are on the GPU
 *
 * Returns: the tiles and chunks to draw. Below SQUARES_MIN_SCALE, every tile the view touches.
 * Above, the loaded chunks the view touches (their squares may overhang by OVERHANG), and the
 * tiles the view touches whose own chunk is not loaded while a chunk whose squares lie on them
 * (theirs, or the left, upper or upper-left one's overhang) still is not
 */
export function frameWork(
  view: Rect,
  scale: number,
  board: Rect,
  chunks: readonly Place[],
  loaded: ReadonlySet<string>,
): FrameWork {
  const places = tilePlaces(view, board);

  if (scale < SQUARES_MIN_SCALE) {
    return { tiles: places, squares: [] };
  }

  const existing = new Set(chunks.map(({ cx, cy }) => chunkKey(cx, cy)));
  const waiting = (cx: number, cy: number): boolean =>
    existing.has(chunkKey(cx, cy)) && !loaded.has(chunkKey(cx, cy));

  return {
    tiles: places.filter(
      ({ cx, cy }) =>
        !loaded.has(chunkKey(cx, cy)) &&
        (waiting(cx, cy) || waiting(cx - 1, cy) || waiting(cx, cy - 1) || waiting(cx - 1, cy - 1)),
    ),
    squares: chunks.filter(
      ({ cx, cy }) => loaded.has(chunkKey(cx, cy)) && intersects(reach(cx, cy), view),
    ),
  };
}

// The tiles the view touches within the board's bounds, row by row
function tilePlaces(view: Rect, board: Rect): Place[] {
  const area = {
    minX: Math.max(view.minX, board.minX),
    minY: Math.max(view.minY, board.minY),
    maxX: Math.min(view.maxX, board.maxX),
    maxY: Math.min(view.maxY, board.maxY),
  };
  const places: Place[] = [];

  if (area.minX > area.maxX || area.minY > area.maxY) {
    return places;
  }

  for (
    let cy = Math.floor(area.minY / CHUNK_SIZE);
    cy <= Math.floor(area.maxY / CHUNK_SIZE);
    cy++
  ) {
    for (
      let cx = Math.floor(area.minX / CHUNK_SIZE);
      cx <= Math.floor(area.maxX / CHUNK_SIZE);
      cx++
    ) {
      places.push({ cx, cy });
    }
  }

  return places;
}

// The board rectangle a chunk's squares may cover: the chunk, widened by their overhang
function reach(cx: number, cy: number): Rect {
  const bounds = chunkBounds(cx, cy);

  return {
    // A turned brick may overhang its chunk left and up too (docs/specs/rotation.md), as any
    // brick's shadow
    minX: bounds.minX - TURNED_OVERHANG - SHADOW_REACH,
    minY: bounds.minY - TURNED_OVERHANG - SHADOW_REACH,
    maxX: bounds.maxX + OVERHANG,
    maxY: bounds.maxY + OVERHANG,
  };
}
