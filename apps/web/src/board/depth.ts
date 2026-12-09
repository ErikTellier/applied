// The drawing order in the depth buffer (docs/specs/brick.md, Front): each brick writes its rank
// in the board's drawing order (chunk after chunk, `id` order within one) as its depth, the later
// the nearer; a text is drawn just in front of its own brick, depth-tested against what the
// bricks wrote, so it shows where its brick is on top and is hidden where a later brick covers
// it, to the pixel, in one draw a cell. The depth test passes when nearer or equal (LEQUAL),
// which the bricks also pass, drawn in their order. A frame (docs/specs/frames.md) is drawn behind
// every brick that is not one, whatever their ids: the frames' ranks take the far half of the
// depth range (FRAME_BAND), the other bricks' the near half, each in their order, so one draw call
// with no sort keeps both. A frame's title still lies half a rank in front of its frame.

/** The ranks the depth buffer tells apart: four depth steps of 24 bits a rank. */
export const MAX_RANKS = 2 ** 22;

/**
 * The ranks the frames' band holds, the far half of the depth range: the bricks that are not frames
 * are ranked past it, a board holding up to this many bricks (two million) in either band.
 */
export const FRAME_BAND = MAX_RANKS / 2;

/**
 * depthRank
 *
 * Args:    rank: a brick's rank in the board's drawing order; frame: whether it is a frame
 * Returns: the rank its depth is written at: a frame's in the far band, another brick's past it
 * Purpose: the order the bricks are seen in, for the hit test and the texts' depths, as the
 * shader draws them
 */
export function depthRank(rank: number, frame: boolean): number {
  return frame ? rank : rank + FRAME_BAND;
}

/**
 * DEPTH_GLSL
 *
 * Usage:  GLSL ES 3.00 functions giving the clip-space z of a brick of depth rank `rank`
 * (depthRank), and of its text, half a rank in front of it; and a rank put in its band.
 */
export const DEPTH_GLSL = /* glsl */ `
const float RANK_STEP = 1.0 / ${MAX_RANKS.toFixed(1)};

float depthRank(float rank, bool frame) {
  return frame ? rank : rank + ${FRAME_BAND.toFixed(1)};
}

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
