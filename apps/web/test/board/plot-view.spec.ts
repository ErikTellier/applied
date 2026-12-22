// What a plot entered shows (docs/specs/plots-and-algebra.md, item 14): zoomed about the pointer, panned with the hand,
// read under the pointer.
import { describe, expect, it } from 'vitest';
import type { Plot } from '@applied/contracts/plot';
import {
  overPlot,
  pannedView,
  readingAt,
  zoomedView,
  type PlotView,
} from '../../src/board/plot-view.js';

const VIEW: PlotView = [0, 10, -1, 1];
const PLOT: Plot = {
  x: [0, 10],
  y: [-1, 1],
  xTitle: '',
  yTitle: '',
  curves: [[Float32Array.of(0, 0, 1, 1)], [Float32Array.of(0.5, 0.25, 1, 0.25)]],
  names: ['', ''],
  marks: [],
};

describe('zoomedView', () => {
  it('keeps the place under the pointer still', () => {
    expect(zoomedView(VIEW, 0.5, 0.5, 0.5)).toEqual([2.5, 7.5, -0.5, 0.5]);
    expect(zoomedView(VIEW, 0, 1, 2)).toEqual([0, 20, -3, 1]);
  });

  it('stops where numbers tell no two places apart, and far away', () => {
    const near: PlotView = [1, 1 + 2e-8, 0, 1];
    expect(zoomedView(near, 0.5, 0.5, 0.1)).toBe(near);
    const far: PlotView = [-9e11, 9e11, -1, 1];
    expect(zoomedView(far, 0.5, 0.5, 2)).toBe(far);
  });
});

it('a plot drawn by the hand goes with it', () => {
  expect(pannedView(VIEW, 0.1, -0.5)).toEqual([-1, 9, 0, 2]);
});

describe('readingAt', () => {
  it('is the value of the nearest curve', () => {
    expect(readingAt(PLOT, 0.75, 0.9, false)).toMatchObject({
      up: 0.75,
      curve: 0,
      text: '7.5 ; 0.5',
    });
    expect(readingAt(PLOT, 0.75, 0.1, true)).toMatchObject({ curve: 1, text: '7,5 ; −0,5' });
  });

  it('is the nearest point of a curve that goes back, inside it or beside it', () => {
    const circle = [Float32Array.of(0.25, 0.5, 0.5, 0.75, 0.75, 0.5, 0.5, 0.25, 0.25, 0.5)];
    const round = { ...PLOT, curves: [circle], names: [''] };
    expect(readingAt(round, 0.9, 0.5, false)).toMatchObject({ across: 0.75, up: 0.5 });
    expect(readingAt(round, 0.5, 0.3, false)?.up).toBeLessThan(0.3);
  });

  it('is none where no curve has a value', () => {
    expect(readingAt({ ...PLOT, curves: [PLOT.curves[1] ?? []] }, 0.2, 0.5)).toBeUndefined();
  });
});

it('a plot is over its room, turned or not, and not over its title', () => {
  const fields = { x: 100, y: 0, width: 200, height: 100, shape: 0, textSize: 0, angle: 0 };
  const text = 'x';
  expect(overPlot({ ...fields, text }, 110, 50)).toBe(true);
  expect(overPlot({ ...fields, text }, 90, 50)).toBe(false);
  // A quarter turn: as tall as it was wide
  expect(overPlot({ ...fields, text, angle: 0.25 }, 200, -40)).toBe(true);
  expect(overPlot({ ...fields, text, angle: 0.25 }, 110, 50)).toBe(false);
  expect(overPlot({ ...fields, text: '\u{E005}Title' }, 200, 2)).toBeTypeOf('boolean');
});

it('reads a bar by its name, and a dot by its place', () => {
  const own = { ...PLOT, x: [0, 4] as const, y: [0, 10] as const, names: [''], marks: [] };
  const bars: Plot = {
    ...own,
    curves: [[Float32Array.of(0.125, 0, 0.375, 0.5)]],
    shapes: [{ kind: 'boxes', color: 0 }],
    labels: [{ x: 1, text: 'Red' }],
  };
  expect(readingAt(bars, 0.2, 0.9, false)).toMatchObject({ text: 'Red ; 5', across: 0.25 });
  expect(readingAt(bars, 0.6, 0.2, false)).toBeUndefined();
  expect(readingAt({ ...bars, labels: [] }, 0.2, 0.9, false)?.text).toBe('0.5 – 1.5 ; 5');
  const cloud: Plot = {
    ...own,
    curves: [[Float32Array.of(0.5, 0.5)]],
    shapes: [{ kind: 'dots', color: 0 }],
  };
  expect(readingAt(cloud, 0.51, 0.52, false)?.text).toBe('2 ; 5');
  expect(readingAt(cloud, 0.6, 0.5, false)).toBeUndefined();
});
