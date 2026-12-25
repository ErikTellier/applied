// Tidy up (docs/specs/one-simple-app.md, item 30): objects thrown about put in rows and columns at one
// gap, in their reading order, what is tidy already left alone, a locked object never moved.
import { describe, expect, it } from 'vitest';
import type { AlignUnit } from '../../src/board/align.js';
import { tidyShifts } from '../../src/board/tidy.js';

type Box = readonly [number, number, number, number];

// An object of one box: its left, top, width and height
const unit = ([x, y, width, height]: Box, fixed = false): AlignUnit => ({
  keys: [`${String(x)},${String(y)}`],
  box: { minX: x, minY: y, maxX: x + width, maxY: y + height },
  fixed,
});

// The objects' lefts and tops once tidied
const tidied = (units: AlignUnit[]): [number, number][] =>
  tidyShifts(units).map(({ dx, dy }, i) => [
    (units[i]?.box.minX ?? 0) + dx,
    (units[i]?.box.minY ?? 0) + dy,
  ]);

// The same objects where they were put
const moved = (units: AlignUnit[]): AlignUnit[] =>
  tidied(units).map(([x, y], i) => {
    const { minX = 0, minY = 0, maxX = 0, maxY = 0 } = units[i]?.box ?? {};
    return unit([x, y, maxX - minX, maxY - minY], units[i]?.fixed);
  });

const still = (units: AlignUnit[]): void => {
  for (const { dx, dy } of tidyShifts(units)) {
    expect(Math.abs(dx) + Math.abs(dy)).toBe(0);
  }
};

describe('tidyShifts', () => {
  it('makes a grid of six objects thrown about, in their reading order', () => {
    const units = [
      [0, 0, 100, 60],
      [130, 12, 100, 60],
      [255, -9, 100, 60],
      [8, 95, 100, 60],
      [118, 82, 100, 60],
      [262, 90, 100, 60],
    ].map((box) => unit(box as unknown as Box));
    const places = tidied(units);
    const [xs, ys] = [0, 1].map((axis) => [...new Set(places.map((place) => place[axis as 0]))]);

    expect(xs).toHaveLength(3);
    expect(ys).toHaveLength(2);
    const [a = 0, b = 0, c = 0] = xs ?? [];
    const [top = 0, low = 0] = ys ?? [];
    // One gap, across and down
    expect(b - a - 100).toBe(low - top - 60);
    expect(c - b).toBe(b - a);
    // None goes far
    for (const { dx, dy } of tidyShifts(units)) {
      expect(Math.hypot(dx, dy)).toBeLessThan(40);
    }

    still(moved(units));
  });

  it('leaves what is tidy already', () => {
    still([unit([0, 0, 100, 60]), unit([120, 0, 100, 60]), unit([0, 80, 100, 60])]);
    // A column of several widths, on their left edges or on their middles
    still([unit([0, 0, 400, 40]), unit([0, 60, 100, 40]), unit([0, 120, 250, 40])]);
    still([unit([0, 0, 400, 40]), unit([150, 60, 100, 40]), unit([75, 120, 250, 40])]);
  });

  it('keeps a hole in a grid', () => {
    const units = [unit([0, 0, 50, 50]), unit([143, 3, 50, 50]), unit([139, 70, 50, 50])];
    const [, right, under] = tidied(units);
    expect(under?.[0]).toBe(right?.[0]);
  });

  it('spaces out rows that share no columns, under a wide title', () => {
    const units = [
      unit([0, 0, 500, 40]),
      unit([6, 60, 100, 80]),
      unit([120, 66, 100, 80]),
      unit([250, 58, 100, 80]),
    ];
    const [title, a, b, c] = tidied(units);
    expect(a?.[0]).toBe(title?.[0]);
    expect((b?.[0] ?? 0) - (a?.[0] ?? 0)).toBe((c?.[0] ?? 0) - (b?.[0] ?? 0));
    expect(new Set([a?.[1], b?.[1], c?.[1]]).size).toBe(1);
    still(moved(units));
  });

  it('takes objects one on the other apart, at the usual gap', () => {
    const places = tidied([unit([0, 0, 100, 60]), unit([40, 0, 100, 60]), unit([90, 0, 100, 60])]);
    expect(places.map(([x]) => x)).toEqual([-84, 40, 164]);
  });

  it('never moves a locked object, nor one alone', () => {
    const units = [unit([0, 0, 50, 50]), unit([300, 200, 50, 50], true), unit([70, 9, 50, 50])];
    expect(tidyShifts(units)[1]).toEqual({ dx: 0, dy: 0 });
    expect(tidyShifts(units)[2]?.dy).not.toBe(0);
    expect(tidyShifts([unit([5, 5, 50, 50]), unit([99, 99, 50, 50], true)])).toEqual([
      { dx: 0, dy: 0 },
      { dx: 0, dy: 0 },
    ]);
  });
});
