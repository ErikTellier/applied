// The drawing order in the depth buffer: each chunk's first brick ranked after every brick of
// the chunks before it, in the board's order.
import { orderBases } from '../../src/board/depth.js';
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
