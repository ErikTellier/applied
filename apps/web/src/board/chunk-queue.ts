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
 *   - view:     the board rectangle on screen, or several: the view's and those of the frames'
 *               insides drawn in it (docs/specs/insides.md), which lie far out on the board
 *
 * Returns: the chunks to ask for now, in order: as many as MAX_IN_FLIGHT leaves room for, those
 * a view touches first, then by the distance from their centre to the nearest view's
 */
export function nextChunks<T extends { cx: number; cy: number }>(
  pending: readonly T[],
  inFlight: number,
  view: Rect | readonly Rect[],
): T[] {
  const views: readonly Rect[] = Array.isArray(view) ? view : [view as Rect];
  // Measured as before the insides for one view; for several, plain loops: the queue may hold
  // hundreds of chunks after a bake, ranked every frame, so nothing is made a chunk but its rank
  const ranked = pending.map((chunk) => {
    const bounds = chunkBounds(chunk.cx, chunk.cy);
    const midX = (bounds.minX + bounds.maxX) / 2;
    const midY = (bounds.minY + bounds.maxY) / 2;
    let visible = false;
    let distance = Infinity;

    for (const rect of views) {
      visible ||= intersects(bounds, rect);
      distance = Math.min(
        distance,
        Math.hypot(midX - (rect.minX + rect.maxX) / 2, midY - (rect.minY + rect.maxY) / 2),
      );
    }

    return { chunk, visible, distance };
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
