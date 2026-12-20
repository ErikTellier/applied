// The arrows a frame holds (docs/specs/frames.md, Key functionality 4): those whose ends both follow.
import { frameArrows } from '../../src/board/frame-contents.js';

describe('frameArrows', () => {
  it('takes the arrows whose ends both follow: on a brick inside, on the frame, or free inside', () => {
    const at = (brick: string | null, x = 0, y = 0) => ({ brick, x, y });
    const held = frameArrows({ x: 0, y: 0, width: 800, height: 600 }, new Set(['f', 'a', 'b']), [
      { key: 'ab', start: at('a'), end: at('b') },
      { key: 'a-free', start: at('a'), end: at(null, 300, 300) },
      { key: 'free-free', start: at(null, 10, 10), end: at(null, 700, 500) },
      { key: 'a-frame', start: at('a'), end: at('f') },
      { key: 'a-out', start: at('a'), end: at('out') },
      { key: 'a-far', start: at('a'), end: at(null, 900, 300) },
    ]);

    expect(held).toEqual(['ab', 'a-free', 'free-free', 'a-frame']);
  });
});
