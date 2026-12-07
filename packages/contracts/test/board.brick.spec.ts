// The brick's columns (docs/specs/brick.md, Key functionality 1): allocated empty, of the count
// asked.
import { allocateBricks } from '../src/board.brick.js';

describe('allocateBricks', () => {
  it('gives columns of the count asked, every value zero and every text empty', () => {
    const bricks = allocateBricks(3);

    expect(Array.from(bricks.width)).toEqual([0, 0, 0]);
    expect(Array.from(bricks.textSize)).toEqual([0, 0, 0]);
    expect(bricks.text).toEqual(['', '', '']);
  });

  it('refuses a count that is not a non-negative integer', () => {
    expect(() => allocateBricks(-1)).toThrow(/count/);
    expect(() => allocateBricks(1.5)).toThrow(/count/);
  });
});
