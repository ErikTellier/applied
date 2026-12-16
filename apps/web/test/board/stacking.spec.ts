// The stacking order's commands (docs/specs/stacking-order.md, Key functionality 1–4): to the
// front and the back, past the next brick overlapped, several moved as one, the bricks in the way
// shifted when no order is free, a frame with what it holds and a child never under its frame
// (docs/specs/layouts-without-limits.md, step 2), and nothing when nothing would be seen; the place
// an arrow takes among the bricks.
import { arrowPlace, crosses, stackOrders, type Stacked } from '../../src/board/stacking.js';

// A brick of 100 × 100 at (x, 0)
const brick = (key: string, order: number, x = 0, parent?: string): Stacked => ({
  key,
  order,
  parent,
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

  it('brings a frame over a brick with what it holds', () => {
    const selected = [brick('f', 10), brick('child', 12, 0, 'f')];

    expect(stackOrders('forward', selected, [brick('b', 20, 50)], ENDS)).toEqual([
      { key: 'f', order: 21 },
      { key: 'child', order: 22 },
    ]);
    expect(stackOrders('front', selected, [brick('b', 20, 50)], ENDS)).toEqual([
      { key: 'f', order: 102 },
      { key: 'child', order: 104 },
    ]);
  });

  it('goes past a frame with those of its children it overlaps', () => {
    const around = [brick('f', 20), brick('child', 22, 50, 'f'), brick('far', 24, 900, 'f')];

    expect(stackOrders('forward', [brick('a', 10)], around, ENDS)).toEqual([
      { key: 'a', order: 23 },
    ]);
    expect(stackOrders('backward', [brick('a', 30)], around, ENDS)).toEqual([
      { key: 'a', order: 19 },
    ]);
  });

  it('never puts a child under its frame, sent to the back just over it', () => {
    const frame = brick('f', 20);
    const [a, b] = [brick('a', 22, 0, 'f'), brick('b', 24, 50, 'f')];

    expect(stackOrders('backward', [a], [frame, b], ENDS)).toEqual([]);
    expect(stackOrders('back', [b], [frame, a, brick('under', 5)], ENDS)).toEqual([
      { key: 'b', order: 21 },
    ]);
    // No order free between the frame and its lowest child: the frame makes room
    expect(
      stackOrders('back', [b], [{ ...frame, order: 21 }, a], ENDS).sort(
        (x, y) => x.order - y.order,
      ),
    ).toEqual([
      { key: 'f', order: 20 },
      { key: 'b', order: 21 },
    ]);
  });

  it('keeps the orders within their range', () => {
    expect(stackOrders('back', [brick('a', 5)], [brick('b', 2)], { top: 5, bottom: 0 })).toEqual([
      { key: 'a', order: 0 },
    ]);
  });
});

describe('arrowPlace', () => {
  it('sends an arrow under the bricks it crosses, one at a time, then back over them all', () => {
    expect(arrowPlace('backward', null, [10, 20], -1)).toBe(19);
    expect(arrowPlace('backward', 19, [10, 20], -1)).toBe(9);
    expect(arrowPlace('backward', 9, [10, 20], -1)).toBeUndefined();
    expect(arrowPlace('back', null, [10, 20], -1)).toBe(9);
    expect(arrowPlace('forward', 9, [10, 20], -1)).toBe(10);
    expect(arrowPlace('forward', 10, [10, 20], -1)).toBeNull();
    expect(arrowPlace('front', 9, [10, 20], -1)).toBeNull();
    expect(arrowPlace('front', null, [10, 20], -1)).toBeUndefined();
  });

  it('keeps it over the frame it lies in, and changes nothing where it crosses no brick', () => {
    expect(arrowPlace('back', null, [10, 20], 15)).toBe(19);
    expect(arrowPlace('back', null, [], -1)).toBeUndefined();
  });

  it('counts as crossed the bricks a route goes into, not those it ends at', () => {
    const route = [100, 50, 300, 50];
    const box = (x: number): Stacked => brick('b', 1, x);

    expect(crosses(route, 2, box(150))).toBe(true);
    expect(crosses(route, 2, box(0))).toBe(false);
    expect(crosses(route, 2, box(300))).toBe(false);
    expect(crosses(route, 2, { ...box(150), y: 60 })).toBe(false);
  });
});
