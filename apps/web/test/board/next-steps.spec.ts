// The steps a result offers (docs/specs/plots-and-algebra.md, item 37): by its kind, and only what is calculated.
import { describe, expect, it } from 'vitest';
import type { LineResult } from '../../src/api/lines.js';
import { nextSteps } from '../../src/board/next-steps.js';

const formulas = (result: Partial<LineResult>): string[] =>
  nextSteps({ result: { text: '', ...result } }).map(({ formula }) => formula('A'));

describe('nextSteps', () => {
  it('sums up a list, its spread only from two values', () => {
    const list = { count: 3, values: [4, 1, 3], tests: false };
    expect(formulas({ list })).toEqual(['= mean(A)', '= sum(A)', '= median(A)', '= stdev(A)']);
    expect(formulas({ list: { ...list, count: 1 } })).not.toContain('= stdev(A)');
    expect(formulas({ list: { ...list, count: 0 } })).toEqual([]);
    expect(formulas({ list: { ...list, tests: true } })).toEqual([]);
  });

  it('draws and derives a function of one letter, four times at most, and gives its table', () => {
    expect(formulas({ function: { letters: ['x'], order: 0 } })).toEqual([
      '= plot(A)',
      "= A'",
      '= A([0..5])',
    ]);
    expect(formulas({ function: { letters: ['x'], order: 4 } })).toEqual([
      '= plot(A)',
      '= A([0..5])',
    ]);
    expect(formulas({ function: { letters: ['x', 'y'], order: 0 } })).toEqual([]);
  });

  it('offers nothing under a number, a fault, or no result', () => {
    expect(formulas({ value: 3 })).toEqual([]);
    expect(formulas({ error: 'No', list: { count: 2, values: [1, 2], tests: false } })).toEqual([]);
    expect(nextSteps(undefined)).toEqual([]);
  });
});
