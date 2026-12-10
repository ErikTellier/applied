// The drawing order in the depth buffer: each brick ranked by its order
// (docs/specs/stacking-order.md); the frames in a band behind every other brick
// (docs/specs/frames.md).
import { MAX_ORDER } from '@applied/contracts/brick';
import { depthRank, FRAME_BAND, MAX_RANKS } from '../../src/board/depth.js';

describe('depthRank', () => {
  it('puts a frame behind a brick of a lower rank, and the frames among themselves by rank', () => {
    // A box ranked 0, a frame ranked 5 drawn around it: the box stays in front
    expect(depthRank(0, false)).toBeGreaterThan(depthRank(5, true));
    // A frame drawn inside another, later: in front of it, still behind every box
    expect(depthRank(6, true)).toBeGreaterThan(depthRank(5, true));
    expect(depthRank(6, true)).toBeLessThan(depthRank(0, false));
    // Both bands within the depth buffer's ranks, every order in each
    expect(depthRank(MAX_ORDER, false)).toBeLessThan(MAX_RANKS);
    expect(depthRank(MAX_ORDER, true)).toBeLessThan(FRAME_BAND);
  });
});
