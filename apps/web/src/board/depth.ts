// The drawing order in the depth buffer (docs/specs/brick.md, Front): each brick writes its rank,
// its order (docs/specs/stacking-order.md), as its depth, the higher the nearer; a text is drawn
// just in front of its own brick, depth-tested against what the bricks wrote, so it shows where its
// brick is on top and is hidden where a later brick covers it, to the pixel, in one draw a cell.
// The depth test passes when nearer or equal (LEQUAL), which the bricks also pass, drawn in their
// order. The frames are in that one order as every brick (docs/specs/layouts-without-limits.md,
// step 2), what they hold being over them. An arrow with a place in it is drawn past its brick's
// text and under the next brick; one without, over them all. Two bricks of one order (only at the
// top of the range) are drawn as they come, the later over.

/** The ranks the depth buffer tells apart: one an order (MAX_ORDER + 1), four steps of 24 bits each. */
export const MAX_RANKS = 2 ** 22;

/** The rank of what is drawn over every brick: an arrow with no place among them, and its label. */
export const OVER_ALL = -1;

/**
 * DEPTH_GLSL
 *
 * Usage:  GLSL ES 3.00 functions giving the clip-space z of a brick of rank `rank`, of the effects
 * drawn over its body, a quarter of a rank in front of it, of its text, half a rank in front of it,
 * and of an arrow of that order, a quarter more (OVER_ALL: over every
 * brick). Each is a sum exact in float32: the first brick lies a half step short of the far end, so
 * that the last one's arrow is still within the near one.
 */
export const DEPTH_GLSL = /* glsl */ `
const float RANK_STEP = 1.0 / ${MAX_RANKS.toFixed(1)};

float brickDepth(float rank) {
  return (1.0 - 0.5 * RANK_STEP) - 2.0 * rank * RANK_STEP;
}

float effectDepth(float rank) {
  return brickDepth(rank) - 0.5 * RANK_STEP;
}

float textDepth(float rank) {
  return brickDepth(rank) - RANK_STEP;
}

float arrowDepth(float rank) {
  return rank < 0.0 ? -1.0 : brickDepth(rank) - 1.5 * RANK_STEP;
}
`;

/**
 * depthBehind
 *
 * Args:    rank: a brick's
 * Returns: the clip-space z between what lies under that brick and the brick itself: past it, the
 *          bricks of lower ranks and all that is drawn with them (docs/specs/inspector-looks.md,
 *          item 12). Exact in float32, as the shaders' own
 */
export function depthBehind(rank: number): number {
  return 1 - (0.25 + 2 * rank) / MAX_RANKS;
}
