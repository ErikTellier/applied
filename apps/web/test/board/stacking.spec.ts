// The stacking order's commands (docs/specs/stacking-order.md, Key functionality 1–4): to the
// front and the back, past the next brick overlapped, several moved as one, the bricks in the way
// shifted when no order is free, frames among frames, and nothing when nothing would be seen.
import { stackOrders, type Stacked } from '../../src/board/stacking.js';

// A brick of 100 × 100 at (x, 0)
const brick = (key: string, order: number, x = 0, frame = false): Stacked => ({
  key,
  order,
  frame,
  x,
  y: 0,
  width: 100,
  height: 100,
});

const ENDS = { top: 100, bottom: 10 };

describe('stackOrders', () => {
  it('brings forward past the next brick overlapped, a press at a time, then nothing', () => {
    // Three cards: a (10) under b (20) under c (30)
    const [a, b, c] = [brick('a', 10), brick('b', 20, 50), brick('c', 30, 60)];

    expect(stackOrders('forward', [a], [b, c], ENDS)).toEqual([{ key: 'a', order: 21 }]);
    expect(stackOrders('forward', [{ ...a, order: 21 }], [b, c], ENDS)).toEqual([
      { key: 'a', order: 31 },
    ]);
    expect(stackOrders('forward', [{ ...a, order: 31 }], [b, c], ENDS)).toEqual([]);
  });

  it('goes past the bricks it overlaps only, not those elsewhere', () => {
    // b at 20 lies elsewhere; c at 30 overlaps a
    const [a, b, c] = [brick('a', 10), brick('b', 20, 500), brick('c', 30, 50)];

    expect(stackOrders('forward', [a], [b, c], ENDS)).toEqual([{ key: 'a', order: 31 }]);
    expect(stackOrders('backward', [c], [a, b], ENDS)).toEqual([{ key: 'c', order: 9 }]);
  });

  it('shifts the bricks in the way by one when no order is free', () => {
    // a and d selected, past b (20); c at 21 and e at 22 in the way, f at 25 not
    const selected = [brick('a', 10), brick('d', 12)];
    const around = [brick('b', 20), brick('c', 21), brick('e', 22), brick('f', 25)];

    expect(stackOrders('forward', selected, around, ENDS)).toEqual([
      { key: 'a', order: 21 },
      { key: 'd', order: 22 },
      { key: 'c', order: 23 },
      { key: 'e', order: 24 },
    ]);
  });

  it('brings several to the front and sends them to the back keeping their order', () => {
    const selected = [brick('b', 40), brick('a', 30)];
    const around = [brick('c', 50)];

    expect(stackOrders('front', selected, around, ENDS)).toEqual([
      { key: 'a', order: 102 },
      { key: 'b', order: 104 },
    ]);
    expect(stackOrders('back', [brick('a', 60), brick('b', 70)], [brick('c', 50)], ENDS)).toEqual([
      { key: 'a', order: 6 },
      { key: 'b', order: 8 },
    ]);
  });

  it('orders the frames among the frames alone', () => {
    // A frame under a box: nothing to bring forward among the frames
    expect(stackOrders('forward', [brick('f', 10, 0, true)], [brick('b', 20)], ENDS)).toEqual([]);
    // Over another frame it overlaps
    expect(
      stackOrders('front', [brick('f', 10, 0, true)], [brick('g', 20, 50, true)], ENDS),
    ).toEqual([{ key: 'f', order: 102 }]);
  });

  it('keeps the orders within their range', () => {
    expect(stackOrders('back', [brick('a', 5)], [brick('b', 2)], { top: 5, bottom: 0 })).toEqual([
      { key: 'a', order: 0 },
    ]);
  });
});
