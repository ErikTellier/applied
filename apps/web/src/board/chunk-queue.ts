// Which chunks to ask for next (docs/specs/engine-optimisation.md, Front): a few at a time, those
// on screen first, the nearest to the view's centre first, as a game streams the world around
// its camera. Every chunk is loaded in the end: a million squares fit in memory.
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import { intersects, type Rect } from './rect.js';

/** The chunks loading at once, at most: two a worker, one fetched while the other decodes. */
export const MAX_IN_FLIGHT = 8;

/**
 * nextChunks
 *
 * Args:
 *   - pending:  the chunks neither loaded nor loading
 *   - inFlight: how many are loading
 *   - view:     the board rectangle on screen
 *
 * Returns: the chunks to ask for now, in order: as many as MAX_IN_FLIGHT leaves room for, those
 * the view touches first, then by the distance from their centre to the view's
 */
export function nextChunks<T extends { cx: number; cy: number }>(
  pending: readonly T[],
  inFlight: number,
  view: Rect,
): T[] {
  const centerX = (view.minX + view.maxX) / 2;
  const centerY = (view.minY + view.maxY) / 2;
  const ranked = pending.map((chunk) => {
    const bounds = chunkBounds(chunk.cx, chunk.cy);

    return {
      chunk,
      visible: intersects(bounds, view),
      distance: Math.hypot(
        (bounds.minX + bounds.maxX) / 2 - centerX,
        (bounds.minY + bounds.maxY) / 2 - centerY,
      ),
    };
  });

  return ranked
    .sort((a, b) => Number(b.visible) - Number(a.visible) || a.distance - b.distance)
    .slice(0, Math.max(MAX_IN_FLIGHT - inFlight, 0))
    .map(({ chunk }) => chunk);
}

/**
 * chunkBounds
 *
 * Args:    cx, cy: a chunk
 * Returns: the board rectangle it covers
 */
export function chunkBounds(cx: number, cy: number): Rect {
  return {
    minX: cx * CHUNK_SIZE,
    minY: cy * CHUNK_SIZE,
    maxX: (cx + 1) * CHUNK_SIZE,
    maxY: (cy + 1) * CHUNK_SIZE,
  };
}
