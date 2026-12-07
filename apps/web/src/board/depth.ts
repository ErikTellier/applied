// The drawing order in the depth buffer (docs/specs/brick.md, Front): each brick writes its rank
// in the board's drawing order (chunk after chunk, `id` order within one) as its depth, the later
// the nearer; a text is drawn just in front of its own brick, depth-tested against what the
// bricks wrote, so it shows where its brick is on top and is hidden where a later brick covers
// it, to the pixel, in one draw a cell. The depth test passes when nearer or equal (LEQUAL),
// which the bricks also pass, drawn in their order.

/** The ranks the depth buffer tells apart: four depth steps of 24 bits a rank. */
export const MAX_RANKS = 2 ** 22;

/**
 * DEPTH_GLSL
 *
 * Usage:  GLSL ES 3.00 functions giving the clip-space z of a brick of rank `rank`, and of its
 * text, half a rank in front of it.
 */
export const DEPTH_GLSL = /* glsl */ `
const float RANK_STEP = 1.0 / ${MAX_RANKS.toFixed(1)};

float brickDepth(float rank) {
  return 1.0 - 2.0 * (rank + 1.0) * RANK_STEP;
}

float textDepth(float rank) {
  return brickDepth(rank) - RANK_STEP;
}
`;

/**
 * orderBases
 *
 * Args:    chunks: the board's chunks in drawing order, each with its count of bricks
 * Returns: the rank of each chunk's first brick, by chunk key
 */
export function orderBases(
  chunks: readonly { cx: number; cy: number; count: number }[],
  key: (cx: number, cy: number) => string,
): Map<string, number> {
  const bases = new Map<string, number>();
  let rank = 0;

  for (const { cx, cy, count } of chunks) {
    bases.set(key(cx, cy), rank);
    rank += count;
  }

  return bases;
}
