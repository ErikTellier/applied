// The sliders under a box (docs/specs/plots-and-algebra.md, item 13): a value's own, and those a plot reads.
import { describe, expect, it } from 'vitest';
import type { Variable } from '../../src/api/variables.js';
import { MOST_SLIDERS, slidersOf } from '../../src/board/plot-sliders.js';

const line = (id: number, more: Partial<Variable>): Variable => ({
  id,
  name: `L${String(id)}`,
  kind: 'number',
  ord: id,
  ...more,
});
const ids = (lines: readonly Variable[]): number[] => lines.map(({ id }) => id);

describe('slidersOf', () => {
  const a = line(1, { number: 1 });
  const b = line(2, { number: 2 });
  const f = line(3, { formula: 'x -> a x', reads: [1] });
  const plot = line(4, { formula: 'plot(f, b x)', reads: [3, 2] });
  const all = [a, b, f, plot];

  it('is the value itself, and none for a formula', () => {
    expect(slidersOf(a, all)).toEqual([a]);
    expect(slidersOf(f, all)).toEqual([]);
    expect(slidersOf(undefined, all)).toEqual([]);
    expect(slidersOf(line(9, {}), all)).toEqual([]);
  });

  it('is what a plot reads, the nearest first, through its functions', () => {
    expect(ids(slidersOf(plot, all))).toEqual([2, 1]);
    const surface = line(7, { formula: 'plot3d(a x + b y)', reads: [1, 2] });
    expect(ids(slidersOf(surface, [...all, surface]))).toEqual([1, 2]);
  });

  it('ends on a loop and holds to a few', () => {
    const loop = line(5, { formula: 'plot(g)', reads: [6] });
    const g = line(6, { formula: 'x -> h(x)', reads: [5, 6] });
    expect(slidersOf(loop, [loop, g])).toEqual([]);
    const many = Array.from({ length: 9 }, (_, i) => line(20 + i, { number: i }));
    const wide = line(8, { formula: 'plot(x)', reads: ids(many) });
    expect(slidersOf(wide, [wide, ...many])).toHaveLength(MOST_SLIDERS);
  });
});
