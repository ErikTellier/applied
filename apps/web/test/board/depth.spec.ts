// The drawing order in the depth buffer: each chunk's first brick ranked after every brick of
// the chunks before it, in the board's order; the frames in a band behind every other brick
// (docs/specs/frames.md).
import { depthRank, FRAME_BAND, MAX_RANKS, orderBases } from '../../src/board/depth.js';
import { chunkKey } from '../../src/board/gpu-layout.js';

describe('orderBases', () => {
  it("ranks each chunk's first brick after the bricks of the chunks before it", () => {
    const bases = orderBases(
      [
        { cx: 0, cy: 0, count: 3 },
        { cx: 1, cy: 0, count: 5 },
        { cx: 0, cy: 1, count: 2 },
      ],
      chunkKey,
    );

    expect([...bases]).toEqual([
      [chunkKey(0, 0), 0],
      [chunkKey(1, 0), 3],
      [chunkKey(0, 1), 8],
    ]);
  });
});

describe('depthRank', () => {
  it('puts a frame behind a brick of a lower rank, and the frames among themselves by rank', () => {
    // A box ranked 0, a frame ranked 5 drawn around it: the box stays in front
    expect(depthRank(0, false)).toBeGreaterThan(depthRank(5, true));
    // A frame drawn inside another, later: in front of it, still behind every box
    expect(depthRank(6, true)).toBeGreaterThan(depthRank(5, true));
    expect(depthRank(6, true)).toBeLessThan(depthRank(0, false));
    // Both bands within the depth buffer's ranks, a million bricks in each
    expect(depthRank(1_000_000, false)).toBeLessThan(MAX_RANKS);
    expect(depthRank(1_000_000, true)).toBeLessThan(FRAME_BAND);
  });
});
