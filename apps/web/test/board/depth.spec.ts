// The drawing order in the depth buffer: each order its own rank, frames as every brick
// (docs/specs/layouts-without-limits.md, step 2); between two of them room for the lower's text and
// for an arrow sent among the bricks, in float32 as the GPU computes it.
import { MAX_ORDER } from '@applied/contracts/brick';
import { MAX_RANKS, OVER_ALL } from '../../src/board/depth.js';

// The shader's functions (DEPTH_GLSL), each step rounded to float32
const STEP = Math.fround(1 / MAX_RANKS);
const brickDepth = (rank: number): number =>
  Math.fround(Math.fround(1 - 0.5 * STEP) - Math.fround(2 * rank * STEP));
const textDepth = (rank: number): number => Math.fround(brickDepth(rank) - STEP);
const arrowDepth = (rank: number): number =>
  rank < 0 ? -1 : Math.fround(brickDepth(rank) - 1.5 * STEP);

describe('the depths of the drawing order', () => {
  it('has a rank for every order', () => {
    expect(MAX_ORDER).toBeLessThan(MAX_RANKS);
  });

  it('puts a brick’s text over it, an arrow of its order over both, and the next brick over them', () => {
    for (const rank of [0, 1, 2 ** 20, 2 ** 21 - 1, 2 ** 21, MAX_ORDER - 1]) {
      expect(textDepth(rank)).toBeLessThan(brickDepth(rank));
      expect(arrowDepth(rank)).toBeLessThan(textDepth(rank));
      expect(brickDepth(rank + 1)).toBeLessThan(arrowDepth(rank));
    }
  });

  it('keeps all of them within the screen’s depths, an arrow with no place over every brick', () => {
    expect(brickDepth(0)).toBeLessThanOrEqual(1);
    expect(arrowDepth(MAX_ORDER)).toBeGreaterThanOrEqual(-1);
    expect(arrowDepth(OVER_ALL)).toBeLessThanOrEqual(arrowDepth(MAX_ORDER));
  });
});
