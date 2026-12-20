// A box's corners one by one as they are drawn (docs/specs/inspector-looks.md, item 4): shrunk
// together when two do not fit along a side, each round over its own square, for the bricks of four
// sides alone. The server's side (crates/applied-contracts/src/corners.rs) tests the same cases.
import { SHAPE_ELLIPSE, SHAPE_FRAME, SHAPE_RECTANGLE } from '../src/board.brick.js';
import { cornersHold, cornersIn, isPlainBox } from '../src/board.corners.js';
import { NO_LOOK, packFreeLook } from '../src/board.look.js';

describe('corners', () => {
  it('shrinks them together when two do not fit along a side', () => {
    expect(cornersIn(100, 50, [8, 0, 20, 4])).toEqual([8, 0, 20, 4]);
    expect(cornersIn(100, 50, [40, 0, 0, 60])).toEqual([20, 0, 0, 30]);
  });

  it('rounds each by its own radius', () => {
    const corners = [20, 0, 10, 0] as const;

    expect(cornersHold(100, 50, corners, 3, 3)).toBe(false);
    expect(cornersHold(100, 50, corners, 99, 1)).toBe(true);
    expect(cornersHold(100, 50, corners, 99, 49)).toBe(false);
    expect(cornersHold(100, 50, corners, 0, 50)).toBe(true);
    // One past the middle of a side is round over its whole square
    expect(cornersHold(100, 50, [50, 0, 0, 0], 10, 10)).toBe(false);
    expect(cornersHold(100, 50, [0, 0, 0, 0], 101, 10)).toBe(false);
  });

  it('are those of the boxes of four sides', () => {
    const leaned = packFreeLook({ radius: 8, slant: 20, points: 0, opacity: 100 });

    expect(isPlainBox(SHAPE_RECTANGLE, NO_LOOK)).toBe(true);
    expect(isPlainBox(SHAPE_FRAME, leaned)).toBe(true);
    expect(isPlainBox(SHAPE_RECTANGLE, leaned)).toBe(false);
    expect(isPlainBox(SHAPE_ELLIPSE, NO_LOOK)).toBe(false);
  });
});
