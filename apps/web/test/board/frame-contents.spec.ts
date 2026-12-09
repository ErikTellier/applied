// What lies inside a frame (docs/specs/frames.md, Key functionality 4): the bricks wholly within
// its box and drawn over it, frames nested in it with theirs, the arrows whose ends both follow.
import { SHAPE_FRAME } from '@applied/contracts/brick';
import { frameContents, type FrameBrick } from '../../src/board/frame-contents.js';

// A brick or a frame: key, rank, box
const brick = (
  key: string,
  rank: number,
  x: number,
  y: number,
  width = 100,
  height = 50,
  shape = 0,
): FrameBrick => ({ key, rank, x, y, width, height, shape });

const frame = brick('f', 5, 0, 0, 800, 600, SHAPE_FRAME);

describe('frameContents', () => {
  it('takes the bricks wholly inside, whatever their ranks, and not those half out', () => {
    const contents = frameContents(
      frame,
      [
        frame,
        brick('a', 1, 100, 100),
        brick('b', 9, 700, 550),
        brick('half', 2, 750, 100),
        brick('out', 3, 900, 100),
        // Its edge on the frame's: still inside
        brick('edge', 4, 0, 0, 800, 40),
      ],
      [],
    );

    expect(contents.bricks).toEqual(['a', 'b', 'edge']);
  });

  it('takes a frame nested inside when drawn over it, with its own contents; not one under it', () => {
    const contents = frameContents(
      frame,
      [
        brick('later', 8, 50, 50, 300, 300, SHAPE_FRAME),
        brick('earlier', 2, 400, 50, 300, 300, SHAPE_FRAME),
        brick('in-later', 1, 60, 60),
        brick('in-earlier', 3, 420, 60),
      ],
      [],
    );

    expect(contents.bricks).toEqual(['later', 'in-later', 'in-earlier']);
  });

  it('takes the arrows whose ends both follow: on a brick inside, on the frame, or free inside', () => {
    const at = (brick: string | null, x = 0, y = 0) => ({ brick, x, y });
    const contents = frameContents(
      frame,
      [brick('a', 1, 100, 100), brick('b', 2, 400, 100), brick('out', 3, 900, 100)],
      [
        { key: 'ab', start: at('a'), end: at('b') },
        { key: 'a-free', start: at('a'), end: at(null, 300, 300) },
        { key: 'free-free', start: at(null, 10, 10), end: at(null, 700, 500) },
        { key: 'a-frame', start: at('a'), end: at('f') },
        { key: 'a-out', start: at('a'), end: at('out') },
        { key: 'a-far', start: at('a'), end: at(null, 900, 300) },
      ],
    );

    expect(contents.arrows).toEqual(['ab', 'a-free', 'free-free', 'a-frame']);
  });
});
